#!/usr/bin/env python3
"""Build the M3 Grease Gun (`M3GreaseGun`) into a viewer tree.

    python3 graft_m3greasegun.py               # the 4x tree, viewer-4x
    python3 graft_m3greasegun.py --tree ./viewer

The owner asked, 2026-12-08, for the M3 as a medic's choice for the US side
on some maps (features/m3-grease-gun). The source is
`weapon-models/m3greasegun.glb` (built by `build_m3_grease_gun.py` from the
owner's Blender file), modelled in the StG 44's weapon frame (barrel down -z,
up +y, metres) with the StG 44's node names: `Sg44Complex` (the body),
`sg44Magasin` (the box, detachable), `sg44trigger`, `sg44Stock`,
`sg44DustCover`, `sg44Bolt`, the flash bundle `e_MuzzSG44`, the shell bundle
`e_Shell792mm` and `REF_*` empties.

It is held, fired and reloaded as the Thompson is: the same .45 ACP round
and a straight box that comes out downwards, and the Thompson's rigs are
already paired to the US soldier and his allies. So the gun takes the
Thompson's place in the Thompson's own files:

1. `models/M3GreaseGun.glb`, the third-person weapon, from `Thompson.glb`.
2. `models/viewmodels/BritishSoldier__M3GreaseGun.fp.glb`, the first-person
   rig, from `BritishSoldier__Thompson`, paired to every soldier that rig is
   paired to and to the US Marine (his sleeves and skin).
3. `models/poses/<Soldier>__M3GreaseGun.pose.glb` for every soldier with a
   Thompson pose; the gaits are the Thompson's (`gaits.json` `weaponGrip`).

In each the Thompson's meshes give way to the M3's, which sits `OFFSET` into
the Thompson's frame (its trigger on the Thompson's, so the right index
finger lies on it and the left hand holds the magazine well). The clips'
magazine tracks become motions on the M3's box; the cocking knob
(`ThompsonFlerp`) loses its mesh; the stock, dust cover, bolt and trigger
stand still (the source's own stock and cover clips are not played: nothing
in the page plays a weapon file's clips).

Also the numbers (`STATS`), the Thompson's sound entry, the index and pair
entries and the gait map. Idempotent (it starts from the Thompson's files
each time); run `optimise_mesh.py --mesh-root viewer-4x` over what it wrote.
"""

from __future__ import annotations

import argparse
import copy
import math
from pathlib import Path

from bf42.glbopt import TextureStore
from graft_ads_glb import extras_of, read_glb, write_glb
from graft_mg42 import load, node_named, save
from graft_ppsh41 import Importer, qconj, qmul, retarget_tracks

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "weapon-models" / "m3greasegun.glb"

NAME = "M3GreaseGun"
DONOR = "Thompson"
FP_DONOR = f"BritishSoldier__{DONOR}"
FP_RIG = f"BritishSoldier__{NAME}"

#: The source's parts (StG 44 names) and the Thompson node each takes; one
#: with none becomes a new child of the body, named `M3GreaseGun<suffix>`.
PARTS = {"sg44Magasin": "ThompsonMagasin", "sg44trigger": None, "sg44Stock": None,
         "sg44DustCover": None, "sg44Bolt": None}
PART_NAMES = {"sg44Magasin": "Magasin", "sg44trigger": "Trigger", "sg44Stock": "Stock",
              "sg44DustCover": "DustCover", "sg44Bolt": "Bolt"}
#: Where the source's frame sits in the Thompson's (m): its trigger
#: (0, 0.0144, 0.07) onto the Thompson rig's right index finger, measured on
#: the idle clip (2026-12-08). Its magazine well then sits where the
#: Thompson's left hand holds.
OFFSET = (0.0, 0.041, -0.1136)
#: The first person's place, from `OFFSET` 2.5 cm lower and 3 cm further
#: out: the receiver's flat back end sat at the eye's height and filled the
#: hip view (the owner, 2026-12-08: "both are off slightly"). The ADS finds
#: its sights in the body, so this does not move the aim.
OFFSET_FP = (0.0, 0.016, -0.1436)
#: The third person's (the pose files), from `OFFSET` 12 cm back and 3.5 cm
#: down: the stock's butt (z 0.382) on the front of the right shoulder
#: standing (9.5 cm ahead of the joint and 5 cm under it, measured on
#: `stand` with the hold pass run, 2026-12-08). With the Thompson's place it
#: hung 22 cm off the shoulder at the collar. Crouched and prone share it,
#: so it is not pushed further: there the clips hold the gun lower and
#: further back, and the butt would sink into the chest.
OFFSET_POSE = (0.0, 0.006, 0.0064)
#: The hands (`ppsh-hold.js`, nodes on the body). The right: the Thompson's
#: clip holds its palm 3 cm behind the M3's grip, so it moves forward onto
#: it (`gripShift`, plus the gun's own move from `OFFSET`, which the hand
#: follows), and its index finger curls back onto the trigger (radians on
#: `Bip01 R Finger1`). The left: on the magazine housing's left side, the
#: fingers round its front, as the M3 was held (the owner's reference photo,
#: 2026-12-08), upright as the MP40's hand stands on its magazine
#: (`M3_HANDS`).
RIGHT_FIX = (-0.005, 0.025, -0.03)
RIGHT_INDEX = [0.0, -0.2, 0.45]
LEFT_HOLD = (-0.031, -0.01, -0.13)
#: The hands' turns, from the MP40's clips (`BritishSoldier__MP40.fp.glb`
#: `idle` and `USSoldier__Mp40.pose.glb` `stand`, at 0 s), whose left hand
#: stands upright on its magazine, the knuckles one above the other, and
#: whose right closes on a slim pistol grip (the owner, 2026-12-08: "he
#: should hold with his left hand vertical like almost holding the magazine
#: right? ... maybe the right hand is gripping too low on the pistol grip?
#: ... not all his hands are gripping"). `hand`: the left hand bone's turn
#: in the gun's frame (xyzw); `left`: its fingers' own turns; `right`: the
#: right middle, ring and little fingers' own turns, each closed a further
#: 0.15 rad about its z onto the M3's grip, which is slimmer than the MP40's
#: (0.3 took them into it). The index finger stays the Thompson's, curled by
#: `RIGHT_INDEX`. `RIGHT_FIX` lifts the hand 2 cm, its little finger off
#: the grip's foot and its web up under the frame.
M3_HANDS = {
    "fp": {
        "hand": [-0.6255, -0.4811, 0.3344, -0.5153],
        "left": {
            "Bip01 L Finger0": [-0.5593, -0.0478, 0.4439, 0.6985],
            "Bip01 L Finger01": [0, 0, -0.4187, 0.9081],
            "Bip01 L Finger02": [0, 0, -0.3746, 0.9272],
            "Bip01 L Finger1": [0.0034, 0.0095, 0.6858, 0.7277],
            "Bip01 L Finger11": [0, 0, 0.7518, 0.6593],
            "Bip01 L Finger12": [0, 0, 0.1045, 0.9945],
            "Bip01 L Finger2": [-0.0363, -0.0235, 0.7338, 0.678],
            "Bip01 L Finger21": [0, 0, 0.5736, 0.8191],
            "Bip01 L Finger22": [0, 0, 0.3255, 0.9455],
            "Bip01 L Finger3": [-0.084, -0.0938, 0.7173, 0.6853],
            "Bip01 L Finger31": [0, 0, 0.5556, 0.8315],
            "Bip01 L Finger32": [0, 0, 0.3048, 0.9524],
            "Bip01 L Finger4": [-0.1608, -0.0704, 0.6474, 0.7417],
            "Bip01 L Finger41": [0, 0, 0.3746, 0.9272],
            "Bip01 L Finger42": [0, 0, 0.5188, 0.8549],
        },
        "right": {
            "Bip01 R Finger2": [-0.0137, 0.0865, 0.6767, 0.7311],
            "Bip01 R Finger21": [0.0, 0.0, 0.5849, 0.8111],
            "Bip01 R Finger22": [0.0, 0.0, 0.4893, 0.8721],
            "Bip01 R Finger3": [0.0078, 0.0895, 0.7265, 0.6813],
            "Bip01 R Finger31": [0.0, 0.0, 0.549, 0.8358],
            "Bip01 R Finger32": [0.0, 0.0, 0.3428, 0.9395],
            "Bip01 R Finger4": [0.0639, 0.0586, 0.7436, 0.663],
            "Bip01 R Finger41": [0.0, 0.0, 0.3753, 0.9269],
            "Bip01 R Finger42": [0.0, 0.0, 0.4586, 0.8886],
        },
    },
    "pose": {
        "hand": [-0.622, -0.4489, 0.3151, -0.5589],
        "left": {
            "Bip01 L Finger0": [-0.2797, -0.0802, 0.4353, 0.852],
            "Bip01 L Finger01": [0, 0, -0.2164, 0.9763],
            "Bip01 L Finger02": [0, 0, -0.4695, 0.8829],
            "Bip01 L Finger1": [-0.0247, -0.0958, 0.71, 0.6972],
            "Bip01 L Finger11": [0, 0, 0.4226, 0.9063],
            "Bip01 L Finger12": [0, 0, 0.3786, 0.9255],
            "Bip01 L Finger2": [0.0158, 0.0149, 0.74, 0.6722],
            "Bip01 L Finger21": [0, 0, 0.4067, 0.9136],
            "Bip01 L Finger22": [0, 0, 0.309, 0.9511],
            "Bip01 L Finger3": [-0.0581, -0.0527, 0.735, 0.6735],
            "Bip01 L Finger31": [0, 0, 0.3867, 0.9222],
            "Bip01 L Finger32": [0, 0, 0.284, 0.9588],
            "Bip01 L Finger4": [-0.1537, -0.0092, 0.634, 0.7579],
            "Bip01 L Finger41": [0, 0, 0.2882, 0.9576],
            "Bip01 L Finger42": [0, 0, 0.4226, 0.9063],
        },
        "right": {
            "Bip01 R Finger2": [-0.0122, 0.1385, 0.7149, 0.6852],
            "Bip01 R Finger21": [0.0, 0.0, 0.6232, 0.7821],
            "Bip01 R Finger22": [0.0, 0.0, 0.4893, 0.8721],
            "Bip01 R Finger3": [0.0213, 0.1062, 0.7072, 0.6986],
            "Bip01 R Finger31": [0.0, 0.0, 0.549, 0.8358],
            "Bip01 R Finger32": [0.0, 0.0, 0.3428, 0.9395],
            "Bip01 R Finger4": [0.0975, 0.112, 0.7072, 0.6913],
            "Bip01 R Finger41": [0.0, 0.0, 0.3753, 0.9269],
            "Bip01 R Finger42": [0.0, 0.0, 0.4586, 0.8886],
        },
    },
}
#: The first-person reload: over the magazine change (0.1 to 3.0 s of the
#: Thompson's clip) the left hand works the M3's magazine, not the
#: Thompson's 19 cm further back (the shift is computed from the two
#: magazines' rests); then, where the Thompson's clip pulls its cocking knob,
#: it goes back to the housing (the M3 fires from an open bolt and has no
#: knob; reaching its ejection port took the palm into the receiver).
RELOAD_MAG = {"from": 0.1, "to": 3.0, "ramp": 0.2}
RELOAD_BACK = {"from": 2.8, "to": 5.0, "ramp": 0.3, "hold": True}
#: The casings' throw, as `graft_m1carbine.py` `EJECT_TURN` turns the shell
#: bundle about its emitter's spawn point: the Thompson's emitter throws to
#: the gun's left; turned -135 degrees about the length it throws up and to
#: the right, then 30 degrees about the vertical, forward, away from the eye
#: (the owner, 2026-12-08: "should be away from the camera towards the
#: right"): about 0.9 m/s right, 0.9 up, 0.3 forward.
EJECT_ROLL = -135.0
EJECT_YAW = 30.0
#: The Thompson's shell emitter's place in its bundle (`Em_shell9mm1P`).
SHELL_CHILD = (0.0, 0.01, 0.265)

#: The US Marine: his sleeves over the British ones on the shared rig, and
#: the skin `graft_m1carbine.py` wrote for him.
MARINE = "USMarineSoldier"
MARINE_PAIR = {"textures": {"texture/britt1_sleeve_T.dds": "texture/Marine_sleeves.dds"},
               "skin": f"soldiers/{MARINE}.skin.glb"}

#: The gun's numbers over the Thompson's (INVENTION, from the real gun where
#: the engine allows):
#:  - 450 a minute, 7.5 a second (the page's 30 Hz tick fires every fourth);
#:  - the 30-round box, five in all, as the Thompson's;
#:  - the Thompson's reload, 4.8 s (its clip is the one that plays);
#:  - the Thompson's round (.45 ACP); the flight is `ballistics.js`'s `m3`
#:    row;
#:  - a little steadier and softer than the Thompson: the slow rate.
STATS = {
    "roundOfFire": 7.5,
    "magazine": {"size": 30, "magazines": 5, "type": 0, "reloadTime": 4.8},
    "deviation": {"min": 0.4, "fire": [1.8, 0.3, 0.06], "mod": [1.2, 1.05, 0.9],
                  "turn": [0.0, 0.0, 0.0, 0.0], "speed": [0.8, 0.2, 0.2, 0.1],
                  "misc": [2.5, 2.5, 0.1]},
    "recoil": {"up": [0.18, 0.22], "leftRight": [-0.09, 0.09], "hasForce": True, "goBack": True},
}
FIRE_ARMS = {"roundOfFire": 7.5, "magSize": 30, "numOfMag": 5, "reloadTime": 4.8}


class M3Importer(Importer):
    """The PPSh's importer, with the M3's names."""

    def material(self, i):
        fresh = i not in self.maps["material"]
        out = super().material(i)
        if fresh:
            mat = self.dst["materials"][out]
            src = self.src["materials"][i]
            mat["name"] = "m3greasegun_" + "".join(c if c.isalnum() else "_" for c in src.get("name", "")).strip("_").lower()
        return out

    def mesh(self, i):
        fresh = i not in self.maps["mesh"]
        out = super().mesh(i)
        if fresh:
            self.dst["meshes"][out]["name"] = "m3greasegun_" + self.src["meshes"][i].get("name", "")
        return out


def owner_parts(src: dict) -> dict:
    out = {}
    for name in ("Sg44Complex", *PARTS):
        i = node_named(src, name)
        if i is None:
            raise SystemExit(f"{SOURCE}: no {name} node")
        out[name] = src["nodes"][i]
    out["refs"] = {n["name"][4:]: n.get("translation", [0, 0, 0]) for n in src["nodes"]
                   if n.get("name", "").startswith("REF_")}
    for ref in ("Muzzle_exit", "Shell_ejection"):
        if ref not in out["refs"]:
            raise SystemExit(f"{SOURCE}: no REF_{ref}")
    return out


def rename(value):
    """`Thompson` -> `M3GreaseGun` in names and extras, but the upper-body
    states and the bone file (the gaits and bones stay the Thompson's)."""
    if isinstance(value, str):
        return value.replace(DONOR, NAME)
    if isinstance(value, list):
        return [rename(v) for v in value]
    if isinstance(value, dict):
        return {k: (v if k in ("state", "skeleton") else rename(v)) for k, v in value.items()}
    return value


def shifted(at, by=OFFSET):
    return [at[k] + by[k] for k in range(3)]


def _qaxis(axis, deg):
    a = math.radians(deg) / 2
    return tuple([c * math.sin(a) for c in axis] + [math.cos(a)])


def _rotate(q, v):
    p = qmul(qmul(q, (v[0], v[1], v[2], 0.0)), qconj(q))
    return p[:3]


def eject_turn(doc: dict, port_at) -> None:
    """`EJECT_ROLL` then `EJECT_YAW` on the shell bundle (`e_shell9mm`), about
    the point its emitter spawns at, which stays on the port."""
    i = node_named(doc, "e_shell9mm")
    if i is None:
        return
    q = qmul(_qaxis((0.0, 1.0, 0.0), EJECT_YAW), _qaxis((0.0, 0.0, 1.0), EJECT_ROLL))
    o = _rotate(q, SHELL_CHILD)
    doc["nodes"][i]["translation"] = [port_at[k] - o[k] for k in range(3)]
    doc["nodes"][i]["rotation"] = list(q)


def hold_nodes(doc: dict, offset, view: str, left_extras: dict | None = None) -> None:
    """The hand nodes (`ppsh-hold.js`) on the body; `view` is `fp` or `pose`
    (`M3_HANDS`)."""
    body = doc["nodes"][node_named(doc, f"{NAME}Complex")]
    shift = [offset[k] - OFFSET[k] + RIGHT_FIX[k] for k in range(3)]
    hands = M3_HANDS[view]
    for node in ({"name": f"{NAME} left hand", "translation": list(LEFT_HOLD),
                  "extras": {"ppshHold": "leftHand", "hand": list(hands["hand"]),
                             "fingers": copy.deepcopy(hands["left"]), **(left_extras or {})}},
                 {"name": f"{NAME} right hand",
                  "extras": {"ppshHold": "rightHand", "gripShift": [round(v, 4) for v in shift],
                             "index": list(RIGHT_INDEX), "fingers": copy.deepcopy(hands["right"])}}):
        doc["nodes"].append(node)
        body.setdefault("children", []).append(len(doc["nodes"]) - 1)


def graft_doc(dst: dict, dst_bin: bytearray, src: dict, src_bin: bytes, tree: Path, up: str,
              offset=OFFSET) -> int:
    """The Thompson in `dst` becomes the M3. Returns the clip tracks moved
    onto the M3's magazine."""
    if node_named(dst, f"{NAME}Complex") is not None:
        raise SystemExit("already grafted")
    complex_i = node_named(dst, f"{DONOR}Complex")
    if complex_i is None:
        raise SystemExit(f"no {DONOR}Complex node")
    owner = owner_parts(src)
    imp = M3Importer(src, src_bin, dst, dst_bin, TextureStore(tree), up)
    body = dst["nodes"][complex_i]
    body["mesh"] = imp.mesh(owner["Sg44Complex"]["mesh"])
    body["translation"] = list(offset)
    body.setdefault("children", [])
    flerp = node_named(dst, "ThompsonFlerp")
    if flerp is not None:
        dst["nodes"][flerp].pop("mesh", None)
    rests, owner_of = {}, {}
    for part, target in PARTS.items():
        if target is None:
            dst["nodes"].append({"name": f"{NAME}{PART_NAMES[part]}"})
            body["children"].append(len(dst["nodes"]) - 1)
            node = dst["nodes"][-1]
        else:
            i = node_named(dst, target)
            if i is None:
                raise SystemExit(f"no {target} node")
            node = dst["nodes"][i]
            rests[target] = (node.get("translation", [0.0, 0.0, 0.0]), node.get("rotation", [0.0, 0.0, 0.0, 1.0]))
            owner_of[target] = owner[part]
        node["mesh"] = imp.mesh(owner[part]["mesh"])
        node["translation"] = list(owner[part].get("translation", [0.0, 0.0, 0.0]))
        node["rotation"] = list(owner[part].get("rotation", [0.0, 0.0, 0.0, 1.0]))
        node.pop("scale", None)
    moved = retarget_tracks(dst, dst_bin, rests, owner_of, None) if dst.get("animations") else 0
    # The flash and the shell to the M3's muzzle and port (they hang beside
    # the body, so its offset is added).
    muzzle = node_named(dst, "e_MuzzThomp")
    if muzzle is not None:
        dst["nodes"][muzzle]["translation"] = shifted(owner["refs"]["Muzzle_exit"], offset)
    eject_turn(dst, shifted(owner["refs"]["Shell_ejection"], offset))
    body.setdefault("extras", {})["m3Refs"] = owner["refs"]
    body["extras"]["geometry"] = DONOR  # renamed below
    for n in dst["nodes"]:
        if "name" in n:
            n["name"] = rename(n["name"])
        if "extras" in n:
            n["extras"] = rename(n["extras"])
    return moved


def set_fire_arms(doc: dict) -> None:
    for n in doc["nodes"]:
        fa = n.get("extras", {}).get("fireArms")
        if isinstance(fa, dict):
            fa.update(FIRE_ARMS)


def graft_fp(tree: Path, src: dict, src_bin: bytes) -> Path:
    vm = tree / "models" / "viewmodels"
    dst, dst_bin = read_glb(vm / f"{FP_DONOR}.fp.glb")
    thompson_mag = dst["nodes"][node_named(dst, "ThompsonMagasin")].get("translation", [0.0, 0.0, 0.0])
    moved = graft_doc(dst, dst_bin, src, src_bin, tree, "../../", OFFSET_FP)
    if moved < 2:
        raise SystemExit(f"{FP_DONOR}: only {moved} magazine tracks found")
    set_fire_arms(dst)
    # The reload's hand onto the M3's magazine: from the Thompson's magazine
    # (in the M3's frame) to the M3's, both at rest.
    m3_mag = owner_parts(src)["sg44Magasin"].get("translation", [0.0, 0.0, 0.0])
    mag_shift = [round(m3_mag[k] - (thompson_mag[k] - OFFSET_FP[k]), 4) for k in range(3)]
    hold_nodes(dst, OFFSET_FP, "fp", {"reloadReach": [{**RELOAD_MAG, "offset": mag_shift}, dict(RELOAD_BACK)]})
    ex = extras_of(dst)
    ex["weapon"] = NAME
    ex["m3greasegun"] = {"source": "weapon-models/m3greasegun.glb", "donor": FP_DONOR, "tracks": moved,
                         "offset": list(OFFSET_FP), "reloadMagShift": mag_shift}
    for clip in (ex.get("clips") or {}).values():
        # The Thompson's weapon clip names its own magazine's path; the
        # tracks in the file are what play, and they are the M3's now.
        clip.pop("weaponClip", None)
        clip.pop("weaponSpeed", None)
    ws = ex.get("weaponStats") or {}
    ws.update(copy.deepcopy(STATS))
    ex["weaponStats"] = ws
    out = vm / f"{FP_RIG}.fp.glb"
    write_glb(out, dst, dst_bin)
    index = load(vm / "index.json")
    if FP_RIG not in index["rigs"]:
        index["rigs"].append(FP_RIG)
    for key, pair in list(index["pairs"].items()):
        if key.endswith(f"__{DONOR}") and pair.get("rig") == FP_DONOR:
            index["pairs"][key[:-len(DONOR)] + NAME] = {**copy.deepcopy(pair), "rig": FP_RIG}
    if (vm / MARINE_PAIR["skin"]).exists():
        index["pairs"][f"{MARINE}__{NAME}"] = {"rig": FP_RIG, **copy.deepcopy(MARINE_PAIR)}
    else:
        print(f"no {MARINE_PAIR['skin']} (run graft_m1carbine.py): the Marine gets no M3 pair")
    save(vm / "index.json", index)
    return out


def graft_3p(tree: Path, src: dict, src_bin: bytes) -> Path:
    models = tree / "models"
    dst, dst_bin = read_glb(models / f"{DONOR}.glb")
    graft_doc(dst, dst_bin, src, src_bin, tree, "../")
    set_fire_arms(dst)
    # The bots read the gun's numbers off this file's `weapon` block.
    ex = extras_of(dst)
    ex["root"] = NAME
    if isinstance(ex.get("weapon"), dict):
        ex["weapon"].update(copy.deepcopy(STATS))
    out = models / f"{NAME}.glb"
    write_glb(out, dst, dst_bin)
    return out


def graft_poses(tree: Path, src: dict, src_bin: bytes) -> list[Path]:
    poses = tree / "models" / "poses"
    written = []
    index = load(poses / "index.json")
    for donor in sorted(poses.glob(f"*__{DONOR}.pose.glb")):
        soldier = donor.name.split("__")[0]
        dst, dst_bin = read_glb(donor)
        graft_doc(dst, dst_bin, src, src_bin, tree, "../../", OFFSET_POSE)
        hold_nodes(dst, OFFSET_POSE, "pose")
        set_fire_arms(dst)
        extras_of(dst)["weapon"] = NAME
        out = poses / f"{soldier}__{NAME}.pose.glb"
        write_glb(out, dst, dst_bin)
        written.append(out)
        if f"{soldier}__{NAME}" not in index["glb"]:
            index["glb"].append(f"{soldier}__{NAME}")
    save(poses / "index.json", index)
    # Walking and running carry it as the Thompson is carried, in vanilla
    # and in each pack (a level reads its own pack's `gaits.json` whole).
    for gaits_path in [poses / "gaits" / "gaits.json",
                       *sorted((tree / "models" / "mods").glob("*/poses/gaits/gaits.json"))]:
        g = load(gaits_path)
        grips = g.setdefault("weaponGrip", {})
        grips[NAME] = grips.get(DONOR, DONOR)
        save(gaits_path, g)
    return written


def graft_sound(tree: Path) -> None:
    """The Thompson's samples: the same .45 report, each round its own
    one-shot, so the slower rate spaces them out."""
    sounds = tree / "models" / "sounds"
    manifest = load(sounds / "weapons.json")
    if DONOR not in manifest["weapons"]:
        print(f"no {DONOR} sound entry: the weapon keeps no sound entry")
        return
    manifest["weapons"][NAME] = copy.deepcopy(manifest["weapons"][DONOR])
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
