"""Big files on 1942reforged.com (features/split-large-assets): a repeated buffer
view kept once in a glb, and a shipped file over the per-asset limit sent up in
parts that the site's Worker joins again, byte for byte."""
from __future__ import annotations

import gzip
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
TOOLS = HERE.parent
sys.path.insert(0, str(TOOLS))

import deploy_list  # noqa: E402
from bf42 import glbdedupe, glbopt  # noqa: E402


def glb_with_repeats() -> bytes:
    """Three meshes: two share an index list and a UV grid byte for byte, the
    third has its own of each."""
    idx = struct.pack("<6H", 0, 1, 2, 2, 1, 3)
    uv = struct.pack("<8f", 0, 0, 1, 0, 0, 1, 1, 1)
    other_uv = struct.pack("<8f", 0, 0, 2, 0, 0, 2, 2, 2)
    pos = [struct.pack("<12f", *(k + i for i in range(12))) for k in range(3)]
    blob = bytearray()
    views, accessors, meshes = [], [], []

    def view(data: bytes, target: int) -> int:
        blob.extend(b"\0" * (-len(blob) % 4))
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data), "target": target})
        blob.extend(data)
        return len(views) - 1

    for k in range(3):
        p = view(pos[k], 34962)
        accessors.append({"bufferView": p, "componentType": 5126, "count": 4, "type": "VEC3"})
        t = view(uv if k < 2 else other_uv, 34962)
        accessors.append({"bufferView": t, "componentType": 5126, "count": 4, "type": "VEC2"})
        i = view(idx if k < 2 else idx[::-1], 34963)
        accessors.append({"bufferView": i, "componentType": 5123, "count": 6, "type": "SCALAR"})
        a = 3 * k
        meshes.append({"name": f"tile{k}", "primitives": [
            {"attributes": {"POSITION": a, "TEXCOORD_0": a + 1}, "indices": a + 2}]})
    doc = {"asset": {"version": "2.0"}, "buffers": [{"byteLength": len(blob)}], "bufferViews": views,
           "accessors": accessors, "meshes": meshes,
           "nodes": [{"mesh": k} for k in range(3)], "scenes": [{"nodes": [0, 1, 2]}], "scene": 0}
    return glbopt.write_glb(doc, bytes(blob))


def accessor_bytes(data: bytes) -> list[bytes]:
    doc, blob = glbopt.read_glb(data)
    out = []
    for a in doc["accessors"]:
        v = doc["bufferViews"][a["bufferView"]]
        out.append(blob[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]])
    return out


class DedupeTests(unittest.TestCase):
    def test_repeated_views_are_kept_once_and_every_accessor_reads_the_same(self) -> None:
        before = glb_with_repeats()
        after, saved = glbdedupe.dedupe_views(before)
        self.assertGreater(saved, 0)
        self.assertEqual(len(glbopt.read_glb(after)[0]["bufferViews"]), 7)  # 9 views, 2 repeats
        self.assertEqual(accessor_bytes(before), accessor_bytes(after))

    def test_a_deduped_glb_is_left_alone(self) -> None:
        once, _ = glbdedupe.dedupe_views(glb_with_repeats())
        again, saved = glbdedupe.dedupe_views(once)
        self.assertEqual((again, saved), (once, 0))

    def test_the_page_copies_shared_arrays_apart(self) -> None:
        """The 4x page's loaders undo the sharing after a load (writers edit in place)."""
        source = (TOOLS / "viewer-4x" / "shared-textures.js").read_text()
        self.assertIn("export function unshareBuffers", source)
        self.assertIn("afterRoot", source)


class SplitTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)

    def test_parts_are_under_the_size_and_join_to_the_file(self) -> None:
        source = self.tmp / "big.bin"
        source.write_bytes(os.urandom(100_003))
        parts = deploy_list.split_file(source, self.tmp / "site", "maps/x/big.bin", 30_000)
        self.assertEqual(parts, [f"maps/x/big.bin.part{i}" for i in range(4)])
        sizes = [(self.tmp / "site" / p).stat().st_size for p in parts]
        self.assertTrue(all(s <= 30_000 for s in sizes))
        joined = b"".join((self.tmp / "site" / p).read_bytes() for p in parts)
        self.assertEqual(joined, source.read_bytes())

    def test_the_worker_streams_the_parts_back_as_the_file(self) -> None:
        if not shutil.which("node"):
            self.skipTest("node is not installed")
        site = self.tmp / "site"
        glb = os.urandom(70_000)
        gz = self.tmp / "scene.glb.gz"
        gz.write_bytes(gzip.compress(glb))
        webp = self.tmp / "t.webp"
        webp.write_bytes(os.urandom(50_000))
        split = {
            "maps/x/scene.glb": {"parts": deploy_list.split_file(gz, site, "maps/x/scene.glb.gz", 20_000),
                                 "bytes": gz.stat().st_size, "type": "model/gltf-binary", "encoding": "gzip"},
            "textures/t.webp": {"parts": deploy_list.split_file(webp, site, "textures/t.webp", 20_000),
                                "bytes": webp.stat().st_size, "type": "image/webp", "encoding": None},
        }
        (self.tmp / "split.json").write_text(json.dumps(split))
        (self.tmp / "aliases.json").write_text(json.dumps({"maps/y/scene.glb": "maps/x/scene.glb"}))
        out = subprocess.run(["node", str(HERE / "worker_split_harness.mjs"), str(site),
                              str(self.tmp / "aliases.json"), str(self.tmp / "split.json"),
                              "maps/x/scene.glb", "maps/y/scene.glb", "textures/t.webp"],
                             capture_output=True, text=True, check=True).stdout
        rows = [json.loads(line) for line in out.splitlines()]
        want = [hashlib.sha256(glb).hexdigest()] * 2 + [hashlib.sha256(webp.read_bytes()).hexdigest()]
        self.assertEqual([r["sha256"] for r in rows], want)
        self.assertEqual([r["status"] for r in rows], [200, 200, 200])
        self.assertEqual([r["encoding"] for r in rows], ["gzip", "gzip", None])
        self.assertEqual(rows[0]["length"], gz.stat().st_size)


if __name__ == "__main__":
    unittest.main()
