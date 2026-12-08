#!/usr/bin/env python3
"""Split the owner's German field gear into kit parts the page can hang.

    python3 split_field_gear.py                # the 4x tree, viewer-4x

The owner, 2026-11-30: two Blender files of gear for the German classes
(features/german-field-gear), kept as given in `kit-models/`:

- `german_field_gear.glb`: bayonet frog with its knife, binocular case,
  bread bag, canteen with cup, entrenching tool, map case, mess tin, and the
  Panzerschreck rocket back frame with five rockets;
- `mg42_soldier_props.glb`: the MG 42's spare barrel and its twin drum
  carrier with two drums.

Each item is one root group in its file, laid out side by side; each becomes
`models/gear/<name>.kit.glb`, the group's place taken off so the part's
origin is the group's pivot. The pieces the page hides while they are in use
carry a mark in their extras (`kit-extras.js`): the knife (`gearHide:
'knife'`), each drum (`gearCount: 'drums'`, `gearIndex`), each rocket
(`gearCount: 'rockets'`). Textures go to the shared store (`optimise_mesh.py`
afterwards).

2026-12-03, the other nations (features/german-field-gear, "Seventh pass"):
the owner's per-nation sets, one item per file, kept as given in
`kit-models/<nation>/` with each set's `CLASS_GUIDE.md`. `WHOLE` names
each file's part (`<Nation>_<item>`: the British and Japanese files share
item names); the file's root is the part, its origin where it hangs. The
Soviet files carry a plain "paint me" grey and no texture: `PAINT` gives
each of their pieces a stand-in colour until the owner paints them.
"""

from __future__ import annotations

import argparse
import copy
import io
import json
from pathlib import Path

from PIL import Image

from bf42.glbopt import TextureStore, _rgba_key
from graft_ads_glb import accessor_bytes, append_accessor, read_glb, write_glb

HERE = Path(__file__).resolve().parent
#: The owner's repainted textures, by the source image's name (`<name>.jpg`).
TEXTURES = HERE / "kit-models" / "textures"
SOURCES = {
    "german_field_gear.glb": {
        "bayonet_holder": "German_bayonet_frog",
        "binocular_case": "German_binocular_case",
        "bread_bag": "German_bread_bag",
        "canteen_cup": "German_canteen",
        "entrenching_tool": "German_entrenching_tool",
        "map_case": "German_map_case",
        "mess_tin": "German_mess_tin",
        "panzerschreck_carrier": "German_rocket_frame",
    },
    "mg42_soldier_props.glb": {
        "MG42_SpareBarrel": "German_mg42_spare_barrel",
        "MG42_TwinDrumCarrier": "German_mg42_drum_carrier",
    },
}
#: Whole files, one item each (2026-12-03): the source under `kit-models/`
#: -> the part's name under `models/gear/`.
WHOLE = {
    **{f"usa/{n}.glb": f"US_{n.removeprefix('us_')}" for n in (
        "us_bar_belt_section", "us_bazooka_bag", "us_canteen", "us_cs34_tool_kit", "us_jungle_first_aid",
        "us_m1928_haversack", "us_m1936_musette", "us_scout_radio", "us_t_handle_shovel")},
    "usa/usmc_p41_pack.glb": "USMC_p41_pack",
    **{f"britain/{n}.glb": f"British_{n.removeprefix('british_')}" for n in (
        "bren_magazine_wallet", "bren_spare_barrel_bag", "british_engineer_satchel", "british_entrenching_tool",
        "british_groundsheet_roll", "british_mess_tins", "british_pick_mattock", "british_respirator_bag",
        "british_water_bottle", "british_wire_cutters", "piat_bomb_carrier")},
    **{f"soviet/{n}.glb": f"Soviet_{n.removeprefix('rkka_')}" for n in (
        "rkka_at_crew_wallet", "rkka_drum_pouches", "rkka_flask", "rkka_greatcoat_roll", "rkka_mess_pot",
        "rkka_rifle_pouch", "rkka_sapper_bag", "rkka_scout_optics", "rkka_short_spade", "rkka_veshmeshok")},
    **{f"japan/{n}.glb": f"Japanese_{n.removeprefix('ija_')}" for n in (
        "ija_cartridge_pouches", "ija_compass_case", "ija_crew_satchel", "ija_engineer_rope", "ija_field_pack",
        "ija_hango_mess_tin", "ija_haversack", "ija_lmg_magazine_bag", "ija_short_spade", "ija_water_bottle")},
}
#: Stand-in colours (sRGB 0..255) for the Soviet set's unpainted pieces, by
#: node name: RKKA khaki canvas and web, the grey-brown greatcoat, painted
#: steel. Written as each piece's own material.
_KHAKI, _WEB = (118, 106, 72), (104, 94, 64)
PAINT = {
    "AT_Rifle_Crew_Ammo_Wallet": _KHAKI,
    "PPSh_Pouch_Left": _KHAKI, "PPSh_Pouch_Right": _KHAKI,
    "Cloth_Cover": (126, 114, 80), "Flask_Removable": (70, 78, 58),
    "Lashed_Greatcoat_Roll": (98, 90, 78),
    "Round_Army_Kotelok": (74, 82, 60),
    "Twin_Rifle_Cartridge_Pouch": _WEB,
    "Sapper_Tool_Bag": _KHAKI,
    "Scout_Field_Glass_Case": (92, 70, 48),
    "MPL_Style_Spade_Removable": (88, 84, 74), "Web_Carrier": _WEB,
    "Veshmeshok_Drawstring_Pack": _KHAKI,
}
#: The marks on the pieces the page hides in use, by node name.
MARKS = {
    "Knife_Removable": {"gearHide": "knife"},
    # The Soviet spade leaves its carrier while it is the melee in his hand
    # (`kit-swaps.js`: the shovel for the knife).
    "MPL_Style_Spade_Removable": {"gearHide": "shovel"},
    # The PIAT carrier's three bombs go as the anti-tank's spare rounds do.
    **{f"PIAT_Bomb_{i + 1}_Removable": {"gearCount": "piatBombs", "gearIndex": i} for i in range(3)},
    "Drum_Left": {"gearCount": "drums", "gearIndex": 0},
    "Drum_Right": {"gearCount": "drums", "gearIndex": 1},
    **{f"Rocket_0{i + 1}": {"gearCount": "rockets", "gearIndex": i} for i in range(5)},
}


class Copier:
    def __init__(self, src, src_bin, dst, dst_bin, store):
        self.src, self.src_bin, self.dst, self.dst_bin, self.store = src, src_bin, dst, dst_bin, store
        self.maps = {k: {} for k in ("mesh", "material", "texture", "image", "sampler")}

    def image(self, i):
        if i not in self.maps["image"]:
            img = self.src["images"][i]
            # The owner's repainted texture, where there is one (2026-11-30:
            # more bleed past the seams; the first had white rims there),
            # over the one baked into the source file.
            over = TEXTURES / f"{img.get('name', '')}.jpg"
            if img.get("name") and over.exists():
                decoded = Image.open(over)
            else:
                view = self.src["bufferViews"][img["bufferView"]]
                start = view.get("byteOffset", 0)
                decoded = Image.open(io.BytesIO(bytes(self.src_bin[start:start + view["byteLength"]])))
            decoded.load()
            rgba, key = _rgba_key(decoded)
            # A texture the game ships (the knife's `knife_axis_o`) is already
            # in the 4x store, as its upscale under the original's name
            # (features/bf1942-4x-textures): the part uses that.
            self.store.put(rgba, key)
            self.dst["images"].append({"uri": "../../textures/" + self.store.relative(key),
                                       "mimeType": "image/webp", "name": img.get("name", "")})
            self.maps["image"][i] = len(self.dst["images"]) - 1
        return self.maps["image"][i]

    def texture(self, i):
        if i not in self.maps["texture"]:
            tex = copy.deepcopy(self.src["textures"][i])
            source = tex.pop("source", None)
            ext = tex.pop("extensions", {}).get("EXT_texture_webp", {}).get("source")
            tex["extensions"] = {"EXT_texture_webp": {"source": self.image(ext if ext is not None else source)}}
            if "sampler" in tex:
                if tex["sampler"] not in self.maps["sampler"]:
                    self.dst["samplers"].append(copy.deepcopy(self.src["samplers"][tex["sampler"]]))
                    self.maps["sampler"][tex["sampler"]] = len(self.dst["samplers"]) - 1
                tex["sampler"] = self.maps["sampler"][tex["sampler"]]
            self.dst["textures"].append(tex)
            self.maps["texture"][i] = len(self.dst["textures"]) - 1
        return self.maps["texture"][i]

    def material(self, i):
        if i not in self.maps["material"]:
            mat = copy.deepcopy(self.src["materials"][i])
            pbr = mat.get("pbrMetallicRoughness", {})
            if "baseColorTexture" in pbr:
                pbr["baseColorTexture"]["index"] = self.texture(pbr["baseColorTexture"]["index"])
            for key in ("normalTexture", "occlusionTexture", "emissiveTexture"):
                mat.pop(key, None)
            pbr.pop("metallicRoughnessTexture", None)
            mat["name"] = "".join(c if c.isalnum() else "_" for c in mat.get("name", "")).strip("_")
            self.dst["materials"].append(mat)
            self.maps["material"][i] = len(self.dst["materials"]) - 1
        return self.maps["material"][i]

    def painted(self, rgb):
        """A plain material of `rgb` (sRGB 0..255), once per colour."""
        key = ("paint", tuple(rgb))
        if key not in self.maps["material"]:
            lin = [round(((c / 255 + 0.055) / 1.055) ** 2.4 if c / 255 > 0.04045 else c / 255 / 12.92, 4) for c in rgb]
            self.dst["materials"].append({"name": "paint_%02x%02x%02x" % tuple(rgb),
                                          "pbrMetallicRoughness": {"baseColorFactor": [*lin, 1.0],
                                                                   "metallicFactor": 0.0, "roughnessFactor": 0.9}})
            self.maps["material"][key] = len(self.dst["materials"]) - 1
        return self.maps["material"][key]

    def mesh(self, i, paint=None):
        has_diffuse = any(
            "material" in p and "baseColorTexture" in self.src["materials"][p["material"]].get("pbrMetallicRoughness", {})
            for p in self.src["meshes"][i]["primitives"]
        )
        if paint is not None and not has_diffuse:
            # A painted piece gets its own copy of the mesh with that colour.
            src = self.src["meshes"][i]
            prims = []
            for p in src["primitives"]:
                attrs = {k: append_accessor(self.dst, self.dst_bin, self.src["accessors"][v],
                                            accessor_bytes(self.src, self.src_bin, v), 34962)
                         for k, v in p["attributes"].items() if k in ("POSITION", "NORMAL", "TEXCOORD_0")}
                prim = {"attributes": attrs, "mode": p.get("mode", 4), "material": self.painted(paint)}
                if "indices" in p:
                    prim["indices"] = append_accessor(self.dst, self.dst_bin, self.src["accessors"][p["indices"]],
                                                      accessor_bytes(self.src, self.src_bin, p["indices"]), 34963)
                prims.append(prim)
            self.dst["meshes"].append({"name": src.get("name", ""), "primitives": prims})
            return len(self.dst["meshes"]) - 1
        if i not in self.maps["mesh"]:
            src = self.src["meshes"][i]
            prims = []
            for p in src["primitives"]:
                attrs = {k: append_accessor(self.dst, self.dst_bin, self.src["accessors"][v],
                                            accessor_bytes(self.src, self.src_bin, v), 34962)
                         for k, v in p["attributes"].items() if k in ("POSITION", "NORMAL", "TEXCOORD_0")}
                prim = {"attributes": attrs, "mode": p.get("mode", 4)}
                if "indices" in p:
                    prim["indices"] = append_accessor(self.dst, self.dst_bin, self.src["accessors"][p["indices"]],
                                                      accessor_bytes(self.src, self.src_bin, p["indices"]), 34963)
                if "material" in p:
                    prim["material"] = self.material(p["material"])
                prims.append(prim)
            self.dst["meshes"].append({"name": src.get("name", ""), "primitives": prims})
            self.maps["mesh"][i] = len(self.dst["meshes"]) - 1
        return self.maps["mesh"][i]

    def node(self, i, root=False):
        src = self.src["nodes"][i]
        node = {k: copy.deepcopy(v) for k, v in src.items() if k in ("name", "translation", "rotation", "scale")}
        if root:
            node.pop("translation", None)
        if "mesh" in src:
            node["mesh"] = self.mesh(src["mesh"], PAINT.get(src.get("name")))
        mark = MARKS.get(src.get("name"))
        if mark:
            node["extras"] = dict(mark)
        kids = [self.node(c) for c in src.get("children", [])]
        if kids:
            node["children"] = kids
        self.dst["nodes"].append(node)
        return len(self.dst["nodes"]) - 1


def split(tree: Path) -> list[Path]:
    store = TextureStore(tree)
    out_dir = tree / "models" / "gear"
    out_dir.mkdir(parents=True, exist_ok=True)
    written = []
    for file, groups in SOURCES.items():
        src, src_bin = read_glb(HERE / "kit-models" / file)
        by_name = {n.get("name"): i for i, n in enumerate(src["nodes"])}
        for group, name in groups.items():
            doc = {"asset": {"version": "2.0", "generator": "bfstats split_field_gear.py"}, "scene": 0,
                   "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "materials": [], "textures": [],
                   "images": [], "samplers": [], "accessors": [], "bufferViews": [], "buffers": [{"byteLength": 0}],
                   "extensionsUsed": ["EXT_texture_webp"], "extensionsRequired": ["EXT_texture_webp"]}
            binary = bytearray()
            root = Copier(src, bytes(src_bin), doc, binary, store).node(by_name[group], root=True)
            doc["nodes"][root]["name"] = name
            doc["nodes"][root].setdefault("extras", {})["templateKind"] = "KitPart"
            doc["scenes"][0]["nodes"].append(root)
            for key in ("samplers",):
                if not doc[key]:
                    del doc[key]
            out = out_dir / f"{name}.kit.glb"
            write_glb(out, doc, binary)
            written.append(out)
    for file, name in WHOLE.items():
        src, src_bin = read_glb(HERE / "kit-models" / file)
        doc = {"asset": {"version": "2.0", "generator": "bfstats split_field_gear.py"}, "scene": 0,
               "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "materials": [], "textures": [],
               "images": [], "samplers": [], "accessors": [], "bufferViews": [], "buffers": [{"byteLength": 0}],
               "extensionsUsed": ["EXT_texture_webp"], "extensionsRequired": ["EXT_texture_webp"]}
        binary = bytearray()
        copier = Copier(src, bytes(src_bin), doc, binary, store)
        roots = [copier.node(i, root=True) for i in src["scenes"][src.get("scene", 0)]["nodes"]]
        if len(roots) == 1:
            root = roots[0]
        else:
            doc["nodes"].append({"children": roots})
            root = len(doc["nodes"]) - 1
        doc["nodes"][root]["name"] = name
        doc["nodes"][root].setdefault("extras", {})["templateKind"] = "KitPart"
        doc["scenes"][0]["nodes"].append(root)
        for key in ("samplers", "textures", "images"):
            if not doc[key]:
                del doc[key]
        if "images" not in doc:
            del doc["extensionsUsed"], doc["extensionsRequired"]
        out = out_dir / f"{name}.kit.glb"
        write_glb(out, doc, binary)
        written.append(out)
    return written


#: Parts skinned to the soldier's own Biped bones (`kit-extras.js`
#: `skinOnto`), kept whole: the owner's file name -> the part. The owner,
#: 2026-11-30: the MG 42 gunner's ammunition belt (modelled by Codex in
#: Blender on our skeleton, textured by the owner), "hopefully map to the in
#: game bones so it can warp correctly instead of being attached to only one
#: point". The file carries a pose file's three clips; the part needs none.
RIGGED = {
    "mg42_ammo_belt_ribbon_rigged.glb": "German_mg42_ammo_belt",
}


def copy_rigged(src_path: Path, out: Path) -> Path:
    """`src_path` without its clips: the skinned mesh, its skeleton, its
    material and texture, the buffer packed again with only what they use."""
    src, src_bin = read_glb(src_path)
    doc = copy.deepcopy(src)
    doc.pop("animations", None)
    used = set()
    for mesh in doc["meshes"]:
        for prim in mesh["primitives"]:
            used.update(prim["attributes"].values())
            if "indices" in prim:
                used.add(prim["indices"])
    for skin in doc.get("skins", []):
        if "inverseBindMatrices" in skin:
            used.add(skin["inverseBindMatrices"])
    binary = bytearray()
    doc["bufferViews"], doc["accessors"] = [], []
    remap = {}
    for i in sorted(used):
        acc = src["accessors"][i]
        target = src["bufferViews"][acc["bufferView"]].get("target")
        remap[i] = append_accessor(doc, binary, acc, accessor_bytes(src, src_bin, i), target)
    for mesh in doc["meshes"]:
        for prim in mesh["primitives"]:
            prim["attributes"] = {k: remap[v] for k, v in prim["attributes"].items()}
            if "indices" in prim:
                prim["indices"] = remap[prim["indices"]]
    for skin in doc.get("skins", []):
        if "inverseBindMatrices" in skin:
            skin["inverseBindMatrices"] = remap[skin["inverseBindMatrices"]]
    for img in doc.get("images", []):
        view = src["bufferViews"][img["bufferView"]]
        start = view.get("byteOffset", 0)
        while len(binary) % 4:
            binary.append(0)
        doc["bufferViews"].append({"buffer": 0, "byteOffset": len(binary), "byteLength": view["byteLength"]})
        binary.extend(src_bin[start:start + view["byteLength"]])
        img["bufferView"] = len(doc["bufferViews"]) - 1
    doc["buffers"] = [{"byteLength": len(binary)}]
    for n in doc["nodes"]:
        if "skin" in n:
            n.setdefault("extras", {})["templateKind"] = "KitPart"
            n["extras"]["skinnedKit"] = True
    doc["asset"] = {"version": "2.0", "generator": "bfstats split_field_gear.py (rigged part)"}
    write_glb(out, doc, binary)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--tree", type=Path, default=HERE / "viewer-4x")
    args = ap.parse_args()
    for out in split(args.tree.resolve()):
        print("wrote", out.relative_to(args.tree.resolve()))
    for file, name in RIGGED.items():
        out = copy_rigged(HERE / "kit-models" / file, args.tree.resolve() / "models" / "gear" / f"{name}.kit.glb")
        print("wrote", out.relative_to(args.tree.resolve()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
