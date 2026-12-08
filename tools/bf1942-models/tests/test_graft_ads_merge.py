"""`graft_ads_glb.py --merge NODE=INTO` (features/ads-model-edits).

The owner's BAR 1918 edit added two pieces beside the gun's body. They are
folded into the body's primitive of the same material, in the body's own
space, before the body is grafted, so the base needs no new node and keeps
its own materials (its 4x textures). Checked on two small synthetic glbs: a
body of one triangle and a piece of one triangle offset and turned a
quarter about Y, beside it under the same parent.
"""

from __future__ import annotations

import json
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from graft_ads_glb import read_glb, write_glb, accessor_bytes, node_index  # noqa: E402


def make_glb(path: Path, nodes: list, meshes: list, material_names: list) -> None:
    """Each mesh: list of (positions, uvs, material index)."""
    doc = {"asset": {"version": "2.0"}, "scenes": [{"nodes": [0]}], "scene": 0, "nodes": nodes,
           "meshes": [], "accessors": [], "bufferViews": [], "buffers": [{"byteLength": 0}],
           "materials": [{"name": n} for n in material_names]}
    binary = bytearray()

    def add(values, kind, comp, target):
        while len(binary) % 4:
            binary.append(0)
        fmt = {5126: "f", 5123: "H"}[comp]
        flat = [x for v in values for x in (v if isinstance(v, tuple) else (v,))]
        payload = struct.pack(f"<{len(flat)}{fmt}", *flat)
        doc["bufferViews"].append({"buffer": 0, "byteOffset": len(binary), "byteLength": len(payload), "target": target})
        binary.extend(payload)
        acc = {"bufferView": len(doc["bufferViews"]) - 1, "componentType": comp, "count": len(values), "type": kind}
        if kind == "VEC3":
            acc["min"] = [min(v[i] for v in values) for i in range(3)]
            acc["max"] = [max(v[i] for v in values) for i in range(3)]
        doc["accessors"].append(acc)
        return len(doc["accessors"]) - 1

    for prims in meshes:
        out = []
        for pos, uv, mat in prims:
            out.append({"attributes": {"POSITION": add(pos, "VEC3", 5126, 34962),
                                       "NORMAL": add([(0.0, 0.0, 1.0)] * len(pos), "VEC3", 5126, 34962),
                                       "TEXCOORD_0": add(uv, "VEC2", 5126, 34962)},
                        "indices": add(list(range(len(pos))), "SCALAR", 5123, 34963), "material": mat})
        doc["meshes"].append({"primitives": out})
    write_glb(path, doc, binary)


TRI = [(0.0, 0.0, 0.0), (1.0, 0.0, 0.0), (0.0, 1.0, 0.0)]
UV = [(0.0, 0.0), (1.0, 0.0), (0.0, 1.0)]


class GraftMergeTests(unittest.TestCase):
    def test_a_piece_is_folded_into_the_body_in_the_bodys_space(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            # Base: Gun > Body (one triangle), its own material named "Base".
            make_glb(tmp / "base.glb",
                     [{"name": "Gun", "children": [1]}, {"name": "Body", "mesh": 0, "translation": [0, 0, 5]}],
                     [[(TRI, UV, 0)]], ["Base"])
            # ADS: Gun > Body (translated) and Piece (translated, a quarter turn about Y).
            q = 0.5 ** 0.5
            make_glb(tmp / "ads.glb",
                     [{"name": "Gun", "children": [1, 2]}, {"name": "Body", "mesh": 0, "translation": [0, 0, 5]},
                      {"name": "Piece", "mesh": 1, "translation": [2, 0, 5], "rotation": [0, q, 0, q]}],
                     [[(TRI, UV, 0)], [(TRI, UV, 0)]], ["Other"])
            run = subprocess.run([sys.executable, str(ROOT / "graft_ads_glb.py"), str(tmp / "base.glb"), str(tmp / "ads.glb"),
                                  str(tmp / "out.glb"), "--merge", "Piece=Body", "--mesh", "Body"],
                                 capture_output=True, text=True)
            self.assertEqual(run.returncode, 0, run.stderr)
            doc, binary = read_glb(tmp / "out.glb")
            prim = doc["meshes"][doc["nodes"][node_index(doc, "Body")]["mesh"]]["primitives"][0]
            raw = accessor_bytes(doc, binary, prim["attributes"]["POSITION"])
            pts = [struct.unpack_from("<3f", raw, i * 12) for i in range(len(raw) // 12)]
            self.assertEqual(len(pts), 6)
            # The piece in the body's space: offset (2, 0, 0), x turned to -z.
            want = [(2.0, 0.0, 0.0), (2.0, 0.0, -1.0), (2.0, 1.0, 0.0)]
            for got, w in zip(pts[3:], want):
                for a, b in zip(got, w):
                    self.assertAlmostEqual(a, b, places=5)
            raw_i = accessor_bytes(doc, binary, prim["indices"])
            self.assertEqual(list(struct.unpack(f"<{len(raw_i) // 2}H", raw_i)), [0, 1, 2, 3, 4, 5])
            # The base's own material is kept.
            self.assertEqual(doc["materials"][prim["material"]]["name"], "Base")


if __name__ == "__main__":
    unittest.main()
