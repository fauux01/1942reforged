#!/usr/bin/env python3
"""Third-person poses for the local mod's added items (`viewer-4x/kit-swaps.js`).

    python3 graft_item_poses.py [--tree viewer-4x]

Battlefield Vietnam's shovel, TT-33, bounding mine and smoke grenade came in
with first-person rigs and a `models/<item>.glb`, but no `poses/<soldier>__<item>.pose.glb`.
The third-person body (`foot-body.js` `ensureFootBody`) and the bots' bodies
only change when that file exists, so raising one of them left the body
holding the last weapon and playing no draw (features/soldier-motion-blending).

Each item takes the pose of the vanilla item it stands in for (`STAND_INS`),
copied for every soldier that has one: the donor's welded `<donor>Complex`
loses its meshes and gets the item's own `Complex` meshes and parts, in the
same template frame (every template is authored with its grip at the origin).
The gait clips follow the donor's (`gaits.json` `weaponGrip`), as
`graft_panzerfaust.py` does. Run `optimise_mesh.py` over the written poses
afterwards for their `.glb.gz`.
"""

from __future__ import annotations

import argparse
import copy
from pathlib import Path

from graft_ads_glb import accessor_bytes, append_accessor, extras_of, read_glb, write_glb
from graft_mg42 import load, save

HERE = Path(__file__).resolve().parent

#: Item -> the vanilla item whose pose it is drawn in.
STAND_INS = {
    "NVAShovel": "KnifeAllies",
    "TT33": "Colt",
    "BoundingMine": "Landmine",
    "SMine": "Landmine",
    "SmokeGrenade": "GrenadeAllies",
}


class Copier:
    """Meshes from an item glb into a pose glb, each source item once."""

    def __init__(self, src, src_bin, dst, dst_bin):
        self.src, self.src_bin, self.dst, self.dst_bin = src, src_bin, dst, dst_bin
        self.maps = {k: {} for k in ("meshes", "materials", "textures", "images", "samplers")}
        for key in ("meshes", "materials", "textures", "images", "samplers", "accessors", "bufferViews"):
            dst.setdefault(key, [])

    def _put(self, kind, i, make):
        if i not in self.maps[kind]:
            self.dst[kind].append(make(copy.deepcopy(self.src[kind][i])))
            self.maps[kind][i] = len(self.dst[kind]) - 1
        return self.maps[kind][i]

    def image(self, i):
        def make(img):
            if "uri" not in img:
                raise SystemExit("an embedded image: run optimise_mesh.py over the item first")
            img["uri"] = "../" + img["uri"]   # models/ -> models/poses/
            return img
        return self._put("images", i, make)

    def texture(self, i):
        def make(tex):
            webp = tex.get("extensions", {}).get("EXT_texture_webp")
            if webp:
                webp["source"] = self.image(webp["source"])
            if "source" in tex:
                tex["source"] = self.image(tex["source"])
            if "sampler" in tex:
                tex["sampler"] = self._put("samplers", tex["sampler"], lambda s: s)
            return tex
        return self._put("textures", i, make)

    def material(self, i):
        def make(mat):
            pbr = mat.get("pbrMetallicRoughness", {})
            for slot in ("baseColorTexture", "metallicRoughnessTexture"):
                if slot in pbr:
                    pbr[slot]["index"] = self.texture(pbr[slot]["index"])
            for slot in ("normalTexture", "occlusionTexture", "emissiveTexture"):
                if slot in mat:
                    mat[slot]["index"] = self.texture(mat[slot]["index"])
            return mat
        return self._put("materials", i, make)

    def mesh(self, i):
        def make(mesh):
            for p in mesh["primitives"]:
                p["attributes"] = {k: append_accessor(self.dst, self.dst_bin, self.src["accessors"][a],
                                                      accessor_bytes(self.src, self.src_bin, a), 34962)
                                   for k, a in p["attributes"].items()}
                if "indices" in p:
                    p["indices"] = append_accessor(self.dst, self.dst_bin, self.src["accessors"][p["indices"]],
                                                   accessor_bytes(self.src, self.src_bin, p["indices"]), 34963)
                if "material" in p:
                    p["material"] = self.material(p["material"])
            return mesh
        return self._put("meshes", i, make)

    def node(self, i):
        """A copy of source node `i` and its subtree; the new node's index."""
        node = copy.deepcopy(self.src["nodes"][i])
        if "mesh" in node:
            node["mesh"] = self.mesh(node["mesh"])
        node["children"] = [self.node(c) for c in node.get("children", [])]
        if not node["children"]:
            node.pop("children")
        self.dst["nodes"].append(node)
        return len(self.dst["nodes"]) - 1


def named(doc, name):
    return next((i for i, n in enumerate(doc["nodes"]) if n.get("name") == name), None)


def complex_of(doc):
    return next((i for i, n in enumerate(doc["nodes"]) if str(n.get("name", "")).endswith("Complex")
                 and "mesh" in n), None)


def graft(donor_path: Path, item: str, donor: str, src, src_bin):
    dst, dst_bin = read_glb(donor_path)
    at = named(dst, f"{donor}Complex")
    if at is None:
        raise SystemExit(f"{donor_path.name}: no {donor}Complex")
    own = src["nodes"][complex_of(src)]
    cp = Copier(src, src_bin, dst, dst_bin)
    target = dst["nodes"][at]
    target["mesh"] = cp.mesh(own["mesh"])
    target["children"] = [cp.node(c) for c in own.get("children", [])]
    if not target["children"]:
        target.pop("children")
    for n in dst["nodes"]:
        if donor in str(n.get("name", "")):
            n["name"] = n["name"].replace(donor, item)
        ex = n.get("extras")
        if isinstance(ex, dict) and ex.get("weapon") == donor:
            ex["weapon"] = item
    extras_of(dst)["weapon"] = item
    used = set(dst.get("extensionsUsed", [])) | set(src.get("extensionsUsed", []))
    dst["extensionsUsed"] = sorted(used)
    return dst, dst_bin


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--tree", type=Path, default=HERE / "viewer-4x")
    tree = ap.parse_args().tree.resolve()
    poses = tree / "models" / "poses"
    index = load(poses / "index.json")
    for item, donor in STAND_INS.items():
        src, src_bin = read_glb(tree / "models" / f"{item}.glb")
        for donor_path in sorted(poses.glob(f"*__{donor}.pose.glb")):
            soldier = donor_path.name.split("__")[0]
            doc, binary = graft(donor_path, item, donor, src, bytes(src_bin))
            out = poses / f"{soldier}__{item}.pose.glb"
            write_glb(out, doc, binary)
            if f"{soldier}__{item}" not in index["glb"]:
                index["glb"].append(f"{soldier}__{item}")
            print("wrote", out.relative_to(tree), out.stat().st_size)
    save(poses / "index.json", index)
    for gaits_path in [poses / "gaits" / "gaits.json",
                       *sorted((tree / "models" / "mods").glob("*/poses/gaits/gaits.json"))]:
        g = load(gaits_path)
        grips = g.setdefault("weaponGrip", {})
        for item, donor in STAND_INS.items():
            grips[item] = grips.get(donor, donor)
        save(gaits_path, g)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
