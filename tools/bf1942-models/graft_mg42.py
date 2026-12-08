#!/usr/bin/env python3
"""Build the owner's carried MG 42 (`MG42LMG`) into a viewer tree.

    python3 graft_mg42.py                    # the 4x tree, viewer-4x
    python3 graft_mg42.py --tree ./viewer

The owner, 2026-11-26: "try to add this modified mg42 as an inventory slot
instead, I added a tripod thing to it so now we can use it non-stationary".
The source is `weapon-models/mg42-lmg.glb`: the game's own `RiM42_m1` (the
stationary MG 42's body, in the game's weapon frame) with a bipod the owner
made in Blender (`Bipod attachment`, a saddle and two hinged legs).

BF1942 has no carried MG 42, so the new weapon borrows the Bren LMG's
handling, which is the nearest the game has to it (a pistol-grip LMG held
level, `features/mg42-lmg`):

1. `models/MG42LMG.glb`, the third-person weapon (drops, pickups, the pose
   recipes), from `BrenLMG.glb`.
2. `models/viewmodels/BritishSoldier__MG42LMG.fp.glb`, the first-person rig,
   from the Bren's rig (its arms, clips and camera), paired to every soldier
   the Bren's rig is paired to.
3. `models/poses/<Soldier>__MG42LMG.pose.glb` for the German soldiers, from
   their Bren poses; the gait clips are the Bren's (`gaits.json`).

In each, the Bren's meshes give way to the MG 42 at `OFFSET` in the Bren's
frame (its pistol grip on the Bren's, so the right hand holds it where it held
the Bren), the bipod's legs are folded back along the barrel, and a node on
the left leg (`MG42LMG left hand`) is where `mg42-hold.js` puts the left hand.
The magazine, trigger and cocking handle the Bren animates lose their meshes.
The owner's second model (2026-11-26, `mg42_reload_ready.glb`) cut the drum
out of the body into its own node, `Magazine`; it comes across as
`MG42LMGDrum` (extras `mg42Drum`), a child of the gun, which `mg42-hold.js`
moves through the reload with the left hand on it. The first model, drum and
all in one mesh, is kept as `weapon-models/mg42-lmg-v1.glb`.

Also: the weapon's sound (the stationary MG 42's loop) in
`models/sounds/weapons.json`, the index and pair entries, and the gait map.
Idempotent; re-run it after the viewmodel, pose or sound extractors rewrite
their files, then run `optimise_mesh.py` over what it wrote.
"""

from __future__ import annotations

import argparse
import copy
import json
import math
import shutil
import struct
from pathlib import Path

from graft_ads_glb import accessor_bytes, append_accessor, extras_of, read_glb, write_glb

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "weapon-models" / "mg42-lmg.glb"

NAME = "MG42LMG"
DONOR = "BrenLMG"
FP_DONOR = f"BritishSoldier__{DONOR}"
POSE_SOLDIERS = ("GermanSoldier", "GermanDesertSoldier")

#: The MG 42's game frame inside the Bren's (m): its pistol grip (under the
#: receiver, z -0.02..0.06, top near y -0.02) onto the Bren's (z 0.16..0.28,
#: top near y -0.04). Tuned in the page (`mg42-hold.js` `?mg42tune=1`).
OFFSET = [0.0, -0.02, 0.20]
#: Third person only (the pose files, every body that holds it: the bots, his
#: own body in the chase view, the Kit Inspector): the Bren's third-person
#: hand closes lower and further back than the first-person one, so with
#: `OFFSET` the fingers curled round the air under the grip (the owner,
#: 2026-11-30: "the hands kinda hold the air and is a bit offset"). 3 cm down
#: and 2 cm back puts the grip in the fist, the forefinger on the trigger.
#: Set by eye in the Kit Inspector.
POSE_OFFSET = [OFFSET[0], OFFSET[1] - 0.03, OFFSET[2] + 0.02]
#: The barrel's end (the jacket's tip, bore height) and the ejection port, in
#: the MG 42's frame: the Bren's flash and shell bundles move there.
MUZZLE_AT = [0.0, 0.067, -0.88]
EJECT_AT = [0.0, 0.0, -0.10]
#: The legs folded back along the barrel: a quarter turn about the pivots' x
#: (the bipod is turned half round about y, so the legs' +y comes to point
#: down the gun towards the stock).
FOLD = [-math.sin(math.pi / 4), 0.0, 0.0, math.cos(math.pi / 4)]
#: The left hand's place on the folded left leg, in the leg pivot's frame (the
#: leg runs 0..0.427 along its y, scaled 0.706 by the bipod).
LEFT_HAND_ON_LEG = [0.0, 0.30, 0.0]
#: The owner's textures that are the game's own, pixel for pixel: the tree's
#: shared store already holds them (the 4x tree its upscale, under the
#: original's hash), so the new files point at the store, as `MG42.glb` does,
#: and embed nothing (`optimise_mesh.py` refuses a copy whose pixels differ
#: from the store's under the same name).
SHARED_IMAGES = {"texture/mg42_r": "textures/4d/4d3f50f37e054686456cd814dfabd237.webp"}

#: The carried gun's own numbers over the Bren's (`weaponStats`, and the
#: `fireArms` block on the weapon node). The stationary MG 42's round, rate
#: (15 a second, 900 a minute: the engine fires on its 30 Hz tick, so the real
#: gun's 1200 cannot be had; the next step up is 1800) and heat (the owner,
#: 2026-11-26: "let it overheat like the stationary mg42": 0.04 a round, 25
#: rounds from cold, 0.4 a second off, 2 s locked out); a 50-round drum (the
#: Gurttrommel 34's belt) and three in all, the loaded one and two spare (the
#: owner: "only have in total 3 mags"); a wilder gun than the Bren on its
#: feet.
STATS = {
    "roundOfFire": 15.0,
    "projectile": "MG42_Projectile",
    "soundScript": "Objects/Stationary_Weapons/MG42/Sounds/mg42.ssc",
    "magazine": {"size": 50, "magazines": 3, "type": 0, "reloadTime": 4.3},
    "heat": {"heatAddWhenFire": 0.04, "coolDownPerSec": 0.4, "timeDelayOnOverheat": 2.0},
    "deviation": {"min": 1.0, "fire": [4.5, 0.35, 0.05], "mod": [1.1, 0.85, 0.1],
                  "turn": [0.0, 0.0, 0.0, 0.0], "speed": [2.6, 0.2, 0.2, 0.1],
                  "misc": [2.5, 2.5, 0.1]},
    "recoil": {"up": [0.42, 0.5], "leftRight": [-0.3, 0.3], "hasForce": True, "goBack": True},
}
FIRE_ARMS = {"roundOfFire": 15.0, "magSize": 50, "numOfMag": 3, "reloadTime": 4.3,
             "heatAddWhenFire": 0.04, "coolDownPerSec": 0.4, "timeDelayOnOverheat": 2.0}
#: The first-person rig, hands and gun together, moved right and down from the
#: Bren's (`view.center1pHands`, m): the drum hangs left of the receiver, in
#: the middle of the view where the Bren had only its thin magazine.
VIEW_SHIFT = [0.035, -0.025, 0.0]
#: The first-person clips whose arms hold still through the drum change: the
#: Bren's reload swings its gun low and away to show the magazine on top,
#: which hides the MG 42's drum; `mg42-hold.js` turns the held gun's side to
#: the eye instead and moves the left hand itself.
HELD_CLIPS = ("reload", "proneReload")
#: The fire clips' camera shake (`clips.<family>.cameraShake`, the engine's
#: `setCameraShake*` block, `fire-shake.js`): the Bren's seven to ten times
#: over standing and crouched (the owner, 2026-11-26: "more wiggle effect on
#: the camera when shooting ... this should feel insane to hold ... less
#: shaking when you are prone of course ... this is a wild horse"), about
#: twice the Bren's prone, on its bipod. Degrees and metres, at the Bren's
#: rates.
FIRE_SHAKE = {
    "fire": {"pitch": [0.35, 900.0], "yaw": [0.3, 700.0], "roll": [1.5, 800.0], "upDown": [0.01, 1700.0],
             "leftRight": [0.025, 2000.0], "inOut": [0.07, 2000.0]},
    "proneFire": {"pitch": [0.1, 900.0], "yaw": [0.08, 700.0], "roll": [0.4, 800.0], "upDown": [0.0, 0.0],
                  "leftRight": [0.008, 2000.0], "inOut": [0.03, 2000.0]},
}


def load(path: Path):
    return json.loads(path.read_text())


def save(path: Path, data) -> None:
    text = path.read_text() if path.exists() else ""
    second = text.split("\n", 2)[1] if "\n" in text else ""
    indent = (len(second) - len(second.lstrip(" "))) or None
    path.write_text(json.dumps(data, indent=indent) + ("\n" if text.endswith("\n") or not text else ""))


# -- copying the owner's parts into a donor glb --------------------------------


class Importer:
    """Copies meshes (with their materials, textures, samplers and images) from
    the source glb into one target glb, each source item once."""

    def __init__(self, src: dict, src_bin: bytes, dst: dict, dst_bin: bytearray, up: str = "../"):
        self.src, self.src_bin, self.dst, self.dst_bin = src, src_bin, dst, dst_bin
        #: From the written glb's folder up to the tree's root.
        self.up = up
        self.maps: dict[str, dict[int, int]] = {k: {} for k in ("mesh", "material", "texture", "image", "sampler")}
        for key in ("meshes", "materials", "textures", "images", "samplers", "accessors", "bufferViews"):
            dst.setdefault(key, [])

    def _blob(self, payload: bytes) -> int:
        while len(self.dst_bin) % 4:
            self.dst_bin.append(0)
        self.dst["bufferViews"].append({"buffer": 0, "byteOffset": len(self.dst_bin), "byteLength": len(payload)})
        self.dst_bin.extend(payload)
        return len(self.dst["bufferViews"]) - 1

    def image(self, i: int) -> int:
        if i not in self.maps["image"]:
            img = self.src["images"][i]
            shared = SHARED_IMAGES.get(img.get("name", ""))
            if shared:
                self.dst["images"].append({"uri": self.up + shared, "mimeType": "image/webp",
                                           "name": img["name"] + ".dds"})
                self.maps["image"][i] = len(self.dst["images"]) - 1
                return self.maps["image"][i]
            view = self.src["bufferViews"][img["bufferView"]]
            start = view.get("byteOffset", 0)
            payload = bytes(self.src_bin[start:start + view["byteLength"]])
            out = {"bufferView": self._blob(payload), "mimeType": img["mimeType"], "name": img.get("name", "")}
            self.dst["images"].append(out)
            self.maps["image"][i] = len(self.dst["images"]) - 1
        return self.maps["image"][i]

    def sampler(self, i: int) -> int:
        if i not in self.maps["sampler"]:
            self.dst["samplers"].append(copy.deepcopy(self.src["samplers"][i]))
            self.maps["sampler"][i] = len(self.dst["samplers"]) - 1
        return self.maps["sampler"][i]

    def texture(self, i: int) -> int:
        if i not in self.maps["texture"]:
            tex = copy.deepcopy(self.src["textures"][i])
            webp = tex.get("extensions", {}).get("EXT_texture_webp")
            if webp:
                webp["source"] = self.image(webp["source"])
            if "source" in tex:
                tex["source"] = self.image(tex["source"])
            if "sampler" in tex:
                tex["sampler"] = self.sampler(tex["sampler"])
            self.dst["textures"].append(tex)
            self.maps["texture"][i] = len(self.dst["textures"]) - 1
        return self.maps["texture"][i]

    def material(self, i: int) -> int:
        if i not in self.maps["material"]:
            mat = copy.deepcopy(self.src["materials"][i])
            pbr = mat.get("pbrMetallicRoughness", {})
            if "baseColorTexture" in pbr:
                pbr["baseColorTexture"]["index"] = self.texture(pbr["baseColorTexture"]["index"])
            # The game's own gun metal (`RiM42_m1_Material0` in MG42.glb).
            mat["extras"] = {"envmap": True}
            mat.pop("extensions", None)
            self.dst["materials"].append(mat)
            self.maps["material"][i] = len(self.dst["materials"]) - 1
        return self.maps["material"][i]

    def mesh(self, i: int) -> int:
        if i not in self.maps["mesh"]:
            src = self.src["meshes"][i]
            prims = []
            for p in src["primitives"]:
                attrs = {}
                for key, index in p["attributes"].items():
                    if key not in ("POSITION", "NORMAL", "TEXCOORD_0"):
                        continue
                    attrs[key] = append_accessor(self.dst, self.dst_bin, self.src["accessors"][index],
                                                 accessor_bytes(self.src, self.src_bin, index), 34962)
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

    def subtree(self, i: int) -> int:
        """The source node `i` and its children, folded legs and all."""
        src = self.src["nodes"][i]
        node = {k: copy.deepcopy(v) for k, v in src.items() if k in ("name", "translation", "rotation", "scale")}
        if "mesh" in src:
            node["mesh"] = self.mesh(src["mesh"])
        if src.get("name", "").endswith("| pivot"):
            node["rotation"] = list(FOLD)
            node["extras"] = {"mg42Leg": "left" if src["name"].startswith("Left") else "right",
                              "spread": src.get("rotation")}
        kids = [self.subtree(c) for c in src.get("children", [])]
        if src.get("name") == "Left leg | pivot":
            self.dst["nodes"].append({"name": f"{NAME} left hand", "translation": list(LEFT_HAND_ON_LEG),
                                      "extras": {"mg42Hold": "leftHand"}})
            kids.append(len(self.dst["nodes"]) - 1)
        if kids:
            node["children"] = kids
        self.dst["nodes"].append(node)
        return len(self.dst["nodes"]) - 1


def node_named(doc: dict, name: str) -> int | None:
    for i, n in enumerate(doc["nodes"]):
        if n.get("name") == name:
            return i
    return None


def source_parts(src: dict) -> tuple[int, int, int | None]:
    """The owner's gun body node, its bipod node and its drum node (None in
    the first model, whose drum was part of the body)."""
    body = node_named(src, "MG42")
    bipod = node_named(src, "Bipod attachment")
    if body is None or bipod is None:
        raise SystemExit(f"{SOURCE}: no MG42 / Bipod attachment node")
    return body, bipod, node_named(src, "Magazine")


def rename(value, old: str, new: str):
    """Every `old` in names and extras becomes `new`, except an upper-body
    state (`Ub_StandAimBrenLMG`): the gait clips stay the Bren's."""
    if isinstance(value, str):
        return value.replace(old, new)
    if isinstance(value, list):
        return [rename(v, old, new) for v in value]
    if isinstance(value, dict):
        return {k: (v if k == "state" else rename(v, old, new)) for k, v in value.items()}
    return value


def graft_doc(dst: dict, dst_bin: bytearray, src: dict, src_bin: bytes, up: str = "../",
              offset: list[float] = OFFSET) -> None:
    """The Bren's gun in `dst` becomes the MG 42 (`graft_*` callers add the rest)."""
    if node_named(dst, f"{NAME}Complex") is not None:
        raise SystemExit("already grafted")
    complex_i = node_named(dst, f"{DONOR}Complex")
    if complex_i is None:
        raise SystemExit(f"no {DONOR}Complex node")
    imp = Importer(src, src_bin, dst, dst_bin, up)
    body_i, bipod_i, drum_i = source_parts(src)
    complex_node = dst["nodes"][complex_i]
    complex_node["mesh"] = imp.mesh(src["nodes"][body_i]["mesh"])
    complex_node["translation"] = list(offset)
    extras = complex_node.setdefault("extras", {})
    extras.pop("skeleton", None)
    extras["geometry"] = NAME
    complex_node.setdefault("children", [])
    # The Bren's animated parts (magazine, cocking handle, trigger) go: no mesh.
    for child in list(complex_node["children"]):
        n = dst["nodes"][child]
        n.pop("mesh", None)
    complex_node["children"].append(imp.subtree(bipod_i))
    if drum_i is not None:
        drum = imp.subtree(drum_i)
        dst["nodes"][drum]["name"] = f"{NAME}Drum"
        dst["nodes"][drum]["extras"] = {"mg42Drum": True}
        complex_node["children"].append(drum)
    # Its flash and its shell, to the MG 42's barrel end and port.
    for name, at in (("e_MuzzThomp", MUZZLE_AT), ("e_shell9mm", EJECT_AT)):
        i = node_named(dst, name)
        if i is not None:
            dst["nodes"][i]["translation"] = [at[k] + offset[k] for k in range(3)]
    # Names and extras: every `BrenLMG` becomes `MG42LMG`.
    for n in dst["nodes"]:
        if "name" in n:
            n["name"] = n["name"].replace(DONOR, NAME)
        if "extras" in n:
            n["extras"] = rename(n["extras"], DONOR, NAME)
            # The Bren's bone file is the Bren's: no `MG42LMG.ske` exists.
            n["extras"].pop("skeleton", None)
            fa = n["extras"].get("fireArms")
            if isinstance(fa, dict):
                fa.update(FIRE_ARMS)
                fa.setdefault("projectile", {})["template"] = STATS["projectile"]
    for m in dst.get("meshes", []):
        if "name" in m:
            m["name"] = m["name"].replace(DONOR, NAME)


def _first_keys(doc: dict, binary: bytearray, anim: dict) -> dict:
    """`(node, path)` -> the packed first key of each of `anim`'s tracks."""
    keys = {}
    for ch in anim["channels"]:
        acc = doc["accessors"][anim["samplers"][ch["sampler"]]["output"]]
        n = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[acc["type"]]
        view = doc["bufferViews"][acc["bufferView"]]
        start = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
        keys[(ch["target"]["node"], ch["target"]["path"])] = bytes(binary[start:start + 4 * n])
    return keys


def hold_first_frame(doc: dict, binary: bytearray, names=HELD_CLIPS, pose: str = "idle") -> None:
    """Each named clip holds the aim pose for its whole length: every track's
    keys are overwritten in place with the first key of the same track in
    `pose` (the stand-aim clip the reload leaves from and returns to, so the
    gun does not hop as it starts and ends), or its own first key where
    `pose` has none. Same times, same span, so the clip's state machine runs
    as before. The clips' own tracks only; one shared with another clip would
    be refused."""
    other = {s["output"] for a in doc.get("animations", []) if a.get("name") not in names
             for s in a["samplers"]}
    aim = next((a for a in doc.get("animations", []) if a.get("name") == pose), None)
    aim_keys = _first_keys(doc, binary, aim) if aim else {}
    for anim in doc.get("animations", []):
        if anim.get("name") not in names:
            continue
        targets = {c["sampler"]: (c["target"]["node"], c["target"]["path"]) for c in anim["channels"]}
        for si, sampler in enumerate(anim["samplers"]):
            index = sampler["output"]
            if index in other:
                raise SystemExit(f"{anim['name']}: track {index} is shared with another clip")
            acc = doc["accessors"][index]
            if acc["componentType"] != 5126 or sampler.get("interpolation", "LINEAR") == "CUBICSPLINE":
                raise SystemExit(f"{anim['name']}: track {index} is not plain float keys")
            n = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[acc["type"]]
            view = doc["bufferViews"][acc["bufferView"]]
            start = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
            stride = view.get("byteStride", 4 * n)
            first = aim_keys.get(targets.get(si)) or bytes(binary[start:start + 4 * n])
            for k in range(0, acc["count"]):
                at = start + k * stride
                binary[at:at + 4 * n] = first
            values = struct.unpack(f"<{n}f", bytes(first))
            acc["min"] = list(values)
            acc["max"] = list(values)


def graft_fp(tree: Path, src: dict, src_bin: bytes) -> Path:
    vm = tree / "models" / "viewmodels"
    dst, dst_bin = read_glb(vm / f"{FP_DONOR}.fp.glb")
    graft_doc(dst, dst_bin, src, src_bin, "../../")
    hold_first_frame(dst, dst_bin)
    ex = extras_of(dst)
    ex["weapon"] = NAME
    ex["boundParts"] = []
    ex["mg42"] = {"source": "weapon-models/mg42-lmg.glb", "donor": FP_DONOR, "offset": OFFSET}
    for family, clip in (ex.get("clips") or {}).items():
        clip.pop("weaponClip", None)
        clip.pop("weaponSpeed", None)
        shake = FIRE_SHAKE.get(family)
        if shake and clip.get("cameraShake"):
            for block in clip["cameraShake"]:
                block.update(copy.deepcopy(shake))
    ws = ex.get("weaponStats") or {}
    ws.update(copy.deepcopy(STATS))
    ex["weaponStats"] = ws
    view = ex.get("view") or {}
    if isinstance(view.get("center1pHands"), list):
        view["center1pHands"] = [round(a + b, 4) for a, b in zip(view["center1pHands"], VIEW_SHIFT)]
    out = vm / f"BritishSoldier__{NAME}.fp.glb"
    write_glb(out, dst, dst_bin)
    index = load(vm / "index.json")
    rig = f"BritishSoldier__{NAME}"
    if rig not in index["rigs"]:
        index["rigs"].append(rig)
    for key, pair in list(index["pairs"].items()):
        if key.endswith(f"__{DONOR}") and pair.get("rig") == FP_DONOR:
            index["pairs"][key.replace(DONOR, NAME)] = {**copy.deepcopy(pair), "rig": rig}
    save(vm / "index.json", index)
    return out


def graft_3p(tree: Path, src: dict, src_bin: bytes) -> Path:
    models = tree / "models"
    dst, dst_bin = read_glb(models / f"{DONOR}.glb")
    graft_doc(dst, dst_bin, src, src_bin)
    # The bots read the gun's numbers off this file's own `weapon` block
    # (`bot-barrels.js` `botWeaponData`): left as the Bren's, they fired 9 a
    # second from 30-round magazines (found 2026-11-30, features/mg42-lmg).
    # Its heat stays the weapon node's `fireArms` words (`fireArmsHeat`,
    # the fallback the bots already ran on).
    ex = extras_of(dst)
    if isinstance(ex.get("weapon"), dict):
        ex["weapon"].update({k: copy.deepcopy(v) for k, v in STATS.items() if k != "heat"})
    out = models / f"{NAME}.glb"
    write_glb(out, dst, dst_bin)
    return out


def graft_poses(tree: Path, src: dict, src_bin: bytes) -> list[Path]:
    poses = tree / "models" / "poses"
    written = []
    index = load(poses / "index.json")
    for soldier in POSE_SOLDIERS:
        donor = poses / f"{soldier}__{DONOR}.pose.glb"
        if not donor.exists():
            continue
        dst, dst_bin = read_glb(donor)
        graft_doc(dst, dst_bin, src, src_bin, "../../", POSE_OFFSET)
        out = poses / f"{soldier}__{NAME}.pose.glb"
        write_glb(out, dst, dst_bin)
        written.append(out)
        if f"{soldier}__{NAME}" not in index["glb"]:
            index["glb"].append(f"{soldier}__{NAME}")
    save(poses / "index.json", index)
    gaits_path = poses / "gaits" / "gaits.json"
    gaits = load(gaits_path)
    gaits.setdefault("weaponGrip", {})[NAME] = gaits.get("weaponGrip", {}).get(DONOR, DONOR)
    save(gaits_path, gaits)
    # The expansion packs: a level reads its own pack's `gaits.json` whole
    # (`foot-body.js` `footGaits`, the first tree that has one), so the gun
    # needs its grip there too. Secret Weapons lists the Bren's clips; Road to
    # Rome does not, so the MG 42 gets a grip of its own naming the Bren's clip
    # file, which a pack without it fetches from vanilla's tree
    # (`footBundle`). The Bren's own entries are left as they are.
    for mod_gaits in sorted((tree / "models" / "mods").glob("*/poses/gaits/gaits.json")):
        g = load(mod_gaits)
        grips = g.setdefault("grips", {})
        if DONOR in grips:
            g.setdefault("weaponGrip", {})[NAME] = g.get("weaponGrip", {}).get(DONOR, DONOR)
        else:
            grips[NAME] = f"gaits/{DONOR}.gait.glb"
            g.setdefault("weaponGrip", {})[NAME] = NAME
        save(mod_gaits, g)
    return written


def graft_sound(tree: Path) -> None:
    """The stationary MG 42's loop for the carried one, the Bren's entry shape."""
    sounds = tree / "models" / "sounds"
    loop = tree / "maps" / "_shared" / "sounds" / "MG42_fire.mp3"
    if not loop.exists():
        print(f"no {loop}: the weapon keeps no sound entry")
        return
    shutil.copyfile(loop, sounds / f"{NAME}.mp3")
    manifest = load(sounds / "weapons.json")
    entry = copy.deepcopy(manifest["weapons"][DONOR])
    entry["file"] = f"{NAME}.mp3"
    entry["wav"] = "MG42_fire.wav"
    entry["script"] = STATS["soundScript"]
    for layer in entry.get("layers", []):
        layer["file"] = f"{NAME}.mp3"
    manifest["weapons"][NAME] = entry
    save(sounds / "weapons.json", manifest)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--tree", type=Path, default=HERE / "viewer-4x")
    args = ap.parse_args()
    tree = args.tree.resolve()
    src, src_bin = read_glb(SOURCE)
    for out in [graft_3p(tree, src, bytes(src_bin)), graft_fp(tree, src, bytes(src_bin)),
                *graft_poses(tree, src, bytes(src_bin))]:
        print("wrote", out.relative_to(tree))
    graft_sound(tree)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
