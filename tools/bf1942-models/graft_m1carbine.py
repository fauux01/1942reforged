#!/usr/bin/env python3
"""Build the owner's M1 Carbine (`M1Carbine`) into a viewer tree.

    python3 graft_m1carbine.py                 # the 4x tree, viewer-4x
    python3 graft_m1carbine.py --tree ./viewer

The owner, 2026-12-04: "can you add this into an American class that makes
sense? Use a switch weapon toggle like the German assault class (MG-42 or
STG-44 choice)" (features/m1-carbine). The source is
`weapon-models/m1carbine.glb` (`M1Carbine.glb`), modelled in the StG 44's own
weapon frame (barrel down -z, up +y, metres) and with the StG 44's node names:
`Sg44Complex` (the body), `sg44Magasin` (the 15-round box, detachable, with
its socket in the body), `sg44trigger`, the flash bundle `e_MuzzSG44` at the
muzzle and the shell bundle `e_Shell792mm` at the port, plus `REF_*` empties
(magazine socket and removed place, muzzle exit, shell ejection, trigger
pivot).

So the gun takes the StG 44's place in the StG 44's own files, part for part,
and holds, reloads and walks as the StG 44 does (its box comes out downwards
as the carbine's does):

1. `models/M1Carbine.glb`, the third-person weapon (drops, pickups, the bots'
   numbers), from `Sg44.glb`.
2. `models/viewmodels/BritishSoldier__M1Carbine.fp.glb`, the first-person
   rig, from the StG 44's, paired to every soldier the StG 44's rig is paired
   to, and to the US Marine (`MARINE_PAIR`: his sleeves, a skin file of his
   own written here).
3. `models/poses/<Soldier>__M1Carbine.pose.glb` for every soldier with a
   StG 44 pose, and for the US Marine, whose StG 44 pose the game never
   ships: `extract_pose.py USMarineSoldier Sg44` makes it first.

In each, the StG 44's meshes give way to the owner's; the clips' tracks on
the magazine and the trigger become motions on the owner's parts (each key's
change from the StG 44's rest, put on at the owner's rest). Every `Sg44` in a
node name becomes `M1Carbine` (`sg44Magasin` -> `M1CarbineMagasin`); the
StG 44's upper-body states and clip paths stay, so the gaits are the StG 44's
(`gaits.json` `weaponGrip`).

The gun's numbers are `STATS` (semi-automatic, `fireOnce`), its sound the M1
Garand's report (`graft_sound`), its round `ballistics.js`'s `m1carbine` row.
Idempotent (it starts from the StG 44's files each time); re-run it after the
viewmodel, pose or sound extractors rewrite their files, then run
`optimise_mesh.py --mesh-root viewer-4x` over what it wrote.
"""

from __future__ import annotations

import argparse
import copy
import math
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

from bf42.glbopt import TextureStore
from graft_ads_glb import accessor_bytes, append_accessor, extras_of, read_glb, write_glb
from graft_mg42 import load, node_named, save
from graft_ppsh41 import Importer, qconj, qmul, qnorm

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "weapon-models" / "m1carbine.glb"

NAME = "M1Carbine"
DONOR = "Sg44"
FP_DONOR = f"BritishSoldier__{DONOR}"
FP_RIG = f"BritishSoldier__{NAME}"

#: The owner's parts, by the StG 44's names (each its own node in both).
PARTS = ("sg44Magasin", "sg44trigger")
#: The bundles the owner placed for the carbine (muzzle, port).
BUNDLES = ("e_MuzzSG44", "e_Shell792mm", "Em_Shell792mm")

#: The US Marine (`USMarine_Engineer` carries the carbine's switch too): the
#: StG 44's rig, his sleeves over the British ones. His own rigs are not
#: twins of the shared ones, so no skin of his exists; `marine_skin` writes
#: one from the US soldier's, his sleeve texture for the US one.
MARINE = "USMarineSoldier"
MARINE_SLEEVE = "texture/Marine_sleeves.dds"
MARINE_PAIR = {"textures": {"texture/britt1_sleeve_T.dds": MARINE_SLEEVE},
               "skin": f"soldiers/{MARINE}.skin.glb"}

#: The gun's numbers over the StG 44's (`weaponStats`, and the `fireArms`
#: block on the weapon node). INVENTION, from the real gun where the engine
#: allows:
#:  - semi-automatic (`fireOnce`, as the M1 Garand): a round a pull, at most
#:    6 a second (the page fires on a 30 Hz tick: a round every fifth);
#:  - the 15-round box, five in all, the loaded one and four spare: 75 rounds
#:    (the No. 4 the US engineer carried had 5 x 10, the Garand 4 x 8);
#:  - the StG 44's reload clip and time, 3.8 s (its box comes out downwards);
#:  - the StG 44's round (`sg44Projectile`, an intermediate round as the
#:    .30 Carbine is); its flight is `ballistics.js`'s `m1carbine` row,
#:    607 m/s;
#:  - steadier than the StG 44 (a light semi-automatic rifle) and kicking
#:    about half the Garand's .30-06.
STATS = {
    "roundOfFire": 6.0,
    "fireOnce": True,
    "magazine": {"size": 15, "magazines": 5, "type": 0, "reloadTime": 3.8},
    "deviation": {"min": 0.4, "fire": [2.0, 0.3, 0.07], "mod": [1.0, 0.75, 0.55],
                  "turn": [0.2, 0.15, 0.15, 0.1], "speed": [1.5, 0.3, 0.3, 0.15],
                  "misc": [2.0, 2.0, 0.1]},
    "recoil": {"up": [0.55, 0.65], "leftRight": [-0.15, 0.15], "hasForce": True, "goBack": True},
    "soundScript": "Sounds/M1Carbine.ssc",
}
FIRE_ARMS = {"roundOfFire": 6.0, "magSize": 15, "numOfMag": 5, "reloadTime": 3.8}
#: The first-person fire clips as a one-shot per round (`graft_fp`).
FIRE_ONE_SHOT = {"loop": False, "morphFactor": 10000.0}


def rename(name: str) -> str:
    return name.replace("sg44Magasin", f"{NAME}Magasin").replace("sg44trigger", f"{NAME}trigger") \
               .replace(DONOR, NAME)


class CarbineImporter(Importer):
    """The PPSh's importer, with the carbine's names on what it copies."""

    def material(self, i):
        fresh = i not in self.maps["material"]
        out = super().material(i)
        if fresh:
            mat = self.dst["materials"][out]
            src = self.src["materials"][i]
            mat["name"] = "m1carbine_" + "".join(c if c.isalnum() else "_" for c in src.get("name", "")).strip("_").lower()
            # The owner's normal and occlusion-roughness-metal maps, which the
            # PPSh's importer leaves pointing into the source file.
            if "normalTexture" in src:
                mat["normalTexture"]["index"] = self.texture(src["normalTexture"]["index"])
            pbr = src.get("pbrMetallicRoughness", {})
            if "metallicRoughnessTexture" in pbr:
                mat["pbrMetallicRoughness"]["metallicRoughnessTexture"]["index"] = \
                    self.texture(pbr["metallicRoughnessTexture"]["index"])
        return out

    def mesh(self, i):
        fresh = i not in self.maps["mesh"]
        out = super().mesh(i)
        if fresh:
            m = self.dst["meshes"][out]
            m["name"] = self.src["meshes"][i].get("name", "").replace("sg44", "m1carbine")
        return out


def owner_parts(src: dict) -> dict:
    out = {}
    for name in ("Sg44Complex", *PARTS, *BUNDLES):
        i = node_named(src, name)
        if i is None:
            raise SystemExit(f"{SOURCE}: no {name} node")
        out[name] = src["nodes"][i]
    out["refs"] = {n["name"][4:]: n.get("translation", [0, 0, 0]) for n in src["nodes"]
                   if n.get("name", "").startswith("REF_")} or dict(REFS_V1)
    return out


# The owner's `REF_*` empties as the first model had them. The second
# (`M1Carbine_sights_fixed_v2.glb`, 2026-12-04: the sights repaired, the body
# otherwise the same) ships without them, and nothing about where they mark moved.
REFS_V1 = {
    "Magazine_removed": [0, -0.08396, -0.0198],
    "Magazine_socket": [0, 0.02604, -0.0198],
    "Muzzle_exit": [0, 0.055, -0.5],
    "Shell_ejection": [0.018, 0.061, -0.015],
    "Trigger_pivot": [0, 0.011, 0.068],
}


def _floats(doc, binary, index):
    acc = doc["accessors"][index]
    n = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[acc["type"]]
    raw = accessor_bytes(doc, binary, index)
    return [struct.unpack_from(f"<{n}f", raw, k * 4 * n) for k in range(acc["count"])], n


def retarget_tracks(doc: dict, binary: bytearray, rests: dict, owner: dict) -> int:
    """Every clip's track on a StG 44 part, as a motion on the owner's part:
    `new = owner_rest + (key - sg44_rest)` for places, `new = (key *
    sg44_rest^-1) * owner_rest` for turns, each a new accessor (a track may be
    shared between clips). Returns the number of tracks rewritten."""
    done, count = {}, 0
    for anim in doc.get("animations", []):
        for ch in anim["channels"]:
            name = doc["nodes"][ch["target"]["node"]].get("name")
            path = ch["target"]["path"]
            if name not in rests or path not in ("translation", "rotation"):
                continue
            sampler = anim["samplers"][ch["sampler"]]
            key = (sampler["output"], name, path)
            if key in done:
                sampler["output"] = done[key]
                continue
            values, n = _floats(doc, binary, sampler["output"])
            rest_t, rest_r = rests[name]
            own_t = owner[name].get("translation", [0.0, 0.0, 0.0])
            own_r = owner[name].get("rotation", [0.0, 0.0, 0.0, 1.0])
            out = []
            for v in values:
                if path == "translation":
                    out.append(tuple(own_t[k] + v[k] - rest_t[k] for k in range(3)))
                else:
                    out.append(qnorm(qmul(qmul(v, qconj(rest_r)), own_r)))
            payload = b"".join(struct.pack(f"<{n}f", *o) for o in out)
            acc = dict(doc["accessors"][sampler["output"]])
            acc["min"] = [min(o[k] for o in out) for k in range(n)]
            acc["max"] = [max(o[k] for o in out) for k in range(n)]
            new = append_accessor(doc, binary, acc, payload, None)
            done[key] = sampler["output"] = new
            count += 1
    return count


def graft_doc(dst: dict, dst_bin: bytearray, src: dict, src_bin: bytes, tree: Path, up: str) -> int:
    """The StG 44 in `dst` becomes the M1 Carbine. Returns the clip tracks
    moved onto the owner's parts."""
    if node_named(dst, f"{NAME}Complex") is not None:
        raise SystemExit("already grafted")
    complex_i = node_named(dst, f"{DONOR}Complex")
    if complex_i is None:
        raise SystemExit(f"no {DONOR}Complex node")
    owner = owner_parts(src)
    imp = CarbineImporter(src, src_bin, dst, dst_bin, TextureStore(tree), up)
    complex_node = dst["nodes"][complex_i]
    complex_node["mesh"] = imp.mesh(owner["Sg44Complex"]["mesh"])
    rests, owner_of = {}, {}
    for part in PARTS:
        i = node_named(dst, part)
        if i is None:
            raise SystemExit(f"no {part} node")
        node = dst["nodes"][i]
        rests[part] = (node.get("translation", [0.0, 0.0, 0.0]), node.get("rotation", [0.0, 0.0, 0.0, 1.0]))
        owner_of[part] = owner[part]
        node["mesh"] = imp.mesh(owner[part]["mesh"])
        node["translation"] = list(owner[part].get("translation", [0.0, 0.0, 0.0]))
        node["rotation"] = list(owner[part].get("rotation", [0.0, 0.0, 0.0, 1.0]))
        node.pop("scale", None)
    moved = retarget_tracks(dst, dst_bin, rests, owner_of) if dst.get("animations") else 0
    # The flash and the shell, at the owner's muzzle and port.
    for name in BUNDLES:
        i = node_named(dst, name)
        if i is None:
            continue
        for key in ("translation", "rotation"):
            if key in owner[name]:
                dst["nodes"][i][key] = list(owner[name][key])
    eject_right(dst, owner)
    complex_node.setdefault("extras", {})["m1carbineRefs"] = owner["refs"]
    complex_node["extras"]["geometry"] = NAME
    for n in dst["nodes"]:
        if "name" in n:
            n["name"] = rename(n["name"])
        ex = n.get("extras")
        if isinstance(ex, dict):
            if ex.get("geometry") in (DONOR, "sg44Magasin", "sg44trigger"):
                ex["geometry"] = rename(ex["geometry"])
            # The StG 44's bone file stays the StG 44's: no `M1Carbine.ske`.
    return moved


#: The casings' throw, degrees about the gun's length (z), the shell bundle
#: turned about its emitter's spawn point so the casing still starts at the
#: ejection port. The StG 44's `Em_Shell792mm`, which the carbine borrows,
#: throws 0.8 to 1.5 m/s along its frame's right and 0.4 to 0.9 m/s up after
#: a `startRotation` of 150 degrees, and so (`effects-core.js`
#: `spawnParticle`, 2,000 draws) leaves at 1.3 m/s straight to the gun's
#: left. The carbine ejects up and to the right (the owner, 2026-12-04: "I
#: also think the cartridges fly the wrong way no? right now they fly to the
#: left, should it be right?"). Turned -135 degrees the mean throw is 0.93 m/s
#: right, 0.91 up and 0.22 back: 44 degrees above the right. Only the
#: carbine's own bundle node turns; the shared emitter, and every other gun
#: that uses it, is unchanged (features/muzzle-effects-parity, "Casing roll
#: direction", is still open for them).
EJECT_TURN = -135.0


def eject_right(doc: dict, owner: dict) -> None:
    """`EJECT_TURN` on the shell bundle node (`e_Shell792mm`), about the point
    its emitter (`Em_Shell792mm`, the bundle's child) spawns at."""
    i = node_named(doc, "e_Shell792mm")
    em = node_named(doc, "Em_Shell792mm")
    if i is None or em is None:
        return
    node = doc["nodes"][i]
    t = list(node.get("translation", [0.0, 0.0, 0.0]))
    o = doc["nodes"][em].get("translation", [0.0, 0.0, 0.0])
    a = math.radians(EJECT_TURN)
    c, s = math.cos(a), math.sin(a)
    # t' + R o = t + o, R about z: only x and y move.
    node["translation"] = [t[0] + o[0] - (c * o[0] - s * o[1]),
                           t[1] + o[1] - (s * o[0] + c * o[1]), t[2]]
    node["rotation"] = [0.0, 0.0, math.sin(a / 2), math.cos(a / 2)]


#: The left hand's fingers closed further about the handguard, radians about
#: each finger bone's own z (the Biped's curl), at the knuckle and at each of
#: the two joints past it. The StG 44's clips wrap the left hand round its
#: fore-end, 8 to 12 cm tall; the carbine's handguard is 5 cm tall and 4 cm
#: wide, so with the StG 44's curl the fingers stood 4.7 cm off its right side
#: and 2.8 cm over its top (measured in the idle, 2026-12-04; the owner: "I
#: think the hand need to be adjusted to better hold the gun"). The reloads
#: are left alone: there the hand holds the box. The thumb (`Finger0`) too.
LEFT_CURL = {"knuckle": 0.2, "joint": 0.12}
CURL_SKIP = ("reload", "proneReload")
#: Where the left palm is put in first person (`ppsh-hold.js`, which finds
#: the node by its `ppshHold: 'leftHand'` mark, whatever the gun), in the
#: gun's frame (m): the idle's own palm (0, 0.020, -0.125), 1.5 cm lower, so
#: the fingers wrap the handguard's top edge (y 0.069) and not over it. The
#: gap it opens under the wood is hidden by the gun from the eye.
LEFT_HOLD = (0.0, 0.005, -0.125)
#: The reload's cocking reach, moved onto the carbine's handle
#: (`ppsh-hold.js` `reloadReach`). The StG 44's clip takes the left hand over
#: the receiver to its own handle on the gun's left (palm 5 cm left of the
#: centreline, 8 cm up) from 1.9 to 2.75 s and drags it 23 cm back; the
#: carbine's operating handle is on the right, at x 0.021, y 0.063, z -0.020
#: (the model's rightmost point), and runs back about 7 cm. So the palm goes
#: 5.5 cm to the right, over the top onto the handle (a right-handed man
#: reaching across with his left, as the carbine and the Garand were cocked
#: with the right hand kept on the wrist), and stops 6 cm back (the owner,
#: 2026-12-04: "He also cocks the gun with his left hand on top here ... idk
#: where the cocking mechanism is on this weapon? the right side?").
RELOAD_REACH = {"from": 1.9, "to": 2.7, "ramp": 0.12, "offset": [0.055, 0.0, 0.0], "maxBack": 0.06}
#: The third-person left hand (`ppsh-hold.js` `holdShift`): the StG 44's
#: palm, wherever the stance's or the gait's clip puts it, moved in the
#: gun's frame (m). Measured on the US soldier standing still: the StG's
#: hand, made for a deeper receiver, stands its finger joints 1-3 cm off the
#: handguard's right side (x 0.019) and its fingertips about 2 cm over its
#: top (y 0.069). So 1.5 cm down and 0.8 cm to the left: the thumb's tip
#: lies along the left side, the fingers close on the right (the owner,
#: 2026-12-04: "make sure he's holding the gun correctly in 3rd person view").
HOLD_SHIFT_3P = [-0.008, -0.015, 0.0]
#: The third-person right hand (`ppsh-hold.js` `holdRight`): the StG 44's
#: hand closes on a pistol grip under the receiver, its fist 4 to 8 cm under
#: the carbine's wood and its index finger under the trigger (the owner,
#: 2026-12-04: "can you fix the right hand placement where he's gripping the
#: wood correctly and the trigger finger is actually on the trigger?"). The
#: carbine's grip is the wrist behind its trigger guard, 3.6 cm wide, whose
#: front face slopes down and back (from y 0.012 at z 0.10 to y -0.037 at
#: z 0.16). So the hand is raised 2.8 cm onto it and turned 12 degrees about
#: the gun's x (the little finger back), and its index finger lifted 0.2 rad
#: about its own y onto the blade (x 0, y -0.012..0.012, z 0.057..0.076):
#: its last joint at (0.002, 0.004, 0.071) standing. The gun stays where the
#: clip has it; the arm reaches. The forearm does not turn with the hand, so
#: each degree of turn bends the wrist about a degree more: a 40 degree turn
#: closed the hand along the slope but bent the wrist 71 degrees (the clip's
#: 20), a claw ("that hand looks a bit crazy"); 12 keeps it at 28 (the clip's
#: 23) standing.
RIGHT_GRIP_3P = {"gripTurn": [-12.0, 0.0, 0.0], "gripShift": [0.0, 0.028, 0.0], "index": [0.0, -0.2, 0.0]}


def curl_left_fingers(doc: dict, binary: bytearray, curl: dict = LEFT_CURL) -> int:
    """`LEFT_CURL` on every clip's left finger tracks (`Bip01 L Finger1`..`4`
    and their two joints) but the reloads'. Returns the tracks rewritten."""
    import re
    names = [n.get("name", "") for n in doc["nodes"]]
    done, count = {}, 0
    for anim in doc.get("animations", []):
        if anim.get("name") in CURL_SKIP:
            continue
        for ch in anim["channels"]:
            m = re.fullmatch(r"Bip01 L Finger([1-4])([12]?)", names[ch["target"]["node"]])
            if not m or ch["target"]["path"] != "rotation":
                continue
            angle = curl["joint"] if m.group(2) else curl["knuckle"]
            if not angle:
                continue
            sampler = anim["samplers"][ch["sampler"]]
            if sampler["output"] in done:
                sampler["output"] = done[sampler["output"]]
                continue
            values, n = _floats(doc, binary, sampler["output"])
            turn = (0.0, 0.0, math.sin(angle / 2), math.cos(angle / 2))
            out = [qnorm(qmul(v, turn)) for v in values]
            payload = b"".join(struct.pack("<4f", *o) for o in out)
            acc = dict(doc["accessors"][sampler["output"]])
            acc["min"] = [min(o[k] for o in out) for k in range(4)]
            acc["max"] = [max(o[k] for o in out) for k in range(4)]
            new = append_accessor(doc, binary, acc, payload, None)
            done[sampler["output"]] = new
            sampler["output"] = new
            count += 1
    return count


#: One kick per round. The StG 44's 1P fire clips (`1PFireSg44`,
#: `1PLieFireSg44`) are a full-auto shudder: eight keys, 38 ms apart, rest and
#: kick in turn, three kicks a pass, the right hand's squeeze on key 3. On a
#: gun that fires once per pull a pass read as a buzz of three 10 cm jolts.
#: The carbine's clip is the rest, key 3 (the arms' kick with the squeeze) at
#: the StG 44's own 38 ms, and the rest again by 140 ms, inside the 167 ms
#: between the carbine's rounds.
KICK_KEY = 3
KICK_TIMES = (0.0, 0.0379, 0.14)


def one_kick(doc: dict, binary: bytearray, clips=("fire", "proneFire")) -> int:
    """Cut each of `clips` to a single kick (`KICK_KEY`, `KICK_TIMES`).
    Returns the tracks rewritten."""
    count = 0
    inputs: dict[int, int] = {}

    def times(n: int) -> int:
        if n not in inputs:
            ts = KICK_TIMES if n == 3 else (KICK_TIMES[0], KICK_TIMES[-1])
            acc = {"componentType": 5126, "count": n, "type": "SCALAR", "min": [ts[0]], "max": [ts[-1]]}
            inputs[n] = append_accessor(doc, binary, acc, b"".join(struct.pack("<f", t) for t in ts), None)
        return inputs[n]

    for anim in doc.get("animations", []):
        if anim.get("name") not in clips:
            continue
        done: dict[int, int] = {}
        for sampler in anim["samplers"]:
            keys = doc["accessors"][sampler["input"]]["count"]
            if keys <= KICK_KEY:
                # A held track: its own value over the shorter clip.
                if keys == 2:
                    sampler["input"] = times(2)
                continue
            if sampler["output"] not in done:
                values, n = _floats(doc, binary, sampler["output"])
                out = [values[0], values[KICK_KEY], values[0]]
                acc = dict(doc["accessors"][sampler["output"]])
                acc["count"] = 3
                acc["min"] = [min(o[k] for o in out) for k in range(n)]
                acc["max"] = [max(o[k] for o in out) for k in range(n)]
                done[sampler["output"]] = append_accessor(
                    doc, binary, acc, b"".join(struct.pack(f"<{n}f", *o) for o in out), None)
                count += 1
            sampler["output"] = done[sampler["output"]]
            sampler["input"] = times(3)
    return count


def set_fire_arms(doc: dict) -> None:
    for n in doc["nodes"]:
        fa = n.get("extras", {}).get("fireArms")
        if isinstance(fa, dict):
            fa.update(FIRE_ARMS)


def graft_fp(tree: Path, src: dict, src_bin: bytes) -> Path:
    vm = tree / "models" / "viewmodels"
    dst, dst_bin = read_glb(vm / f"{FP_DONOR}.fp.glb")
    moved = graft_doc(dst, dst_bin, src, src_bin, tree, "../../")
    if moved < 2:
        raise SystemExit(f"{FP_DONOR}: only {moved} magazine tracks found")
    set_fire_arms(dst)
    curled = curl_left_fingers(dst, dst_bin)
    kicked = one_kick(dst, dst_bin)
    complex_i = node_named(dst, f"{NAME}Complex")
    dst["nodes"].append({"name": f"{NAME} left hand", "translation": list(LEFT_HOLD),
                         "extras": {"ppshHold": "leftHand", "reloadReach": RELOAD_REACH}})
    dst["nodes"][complex_i].setdefault("children", []).append(len(dst["nodes"]) - 1)
    ex = extras_of(dst)
    ex["weapon"] = NAME
    ex["m1carbine"] = {"source": "weapon-models/m1carbine.glb", "donor": FP_DONOR, "tracks": moved,
                       "leftCurl": {**LEFT_CURL, "tracks": curled}, "kickTracks": kicked}
    for clip in (ex.get("clips") or {}).values():
        # The StG 44's weapon clip names its own magazine's path; the tracks
        # in the file are what play, and they are the carbine's now.
        clip.pop("weaponClip", None)
        clip.pop("weaponSpeed", None)
    # The kick, once per round. The StG 44's fire state loops while the
    # trigger is held, at morph factor 4 (a 0.25 s blend in): on a gun that
    # fires once per pull the clip barely weighed in before the release
    # stopped it, and no shot showed a kick (the owner, 2026-12-04: "there's
    # no recoil animation"). Played once per round and snapped in, as the
    # M1 Garand's fire state is (PlayOnce, morph 10000, `_POSE_`), the
    # StG 44's own 7-frame kick runs whole on each shot (`hand-fire.js`
    # restarts a one-shot fire clip per round).
    for name in ("fire", "proneFire"):
        clip = (ex.get("clips") or {}).get(name)
        if clip:
            clip.update(FIRE_ONE_SHOT, frames=len(KICK_TIMES), duration=KICK_TIMES[-1])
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
    if marine_skin(vm):
        index["pairs"][f"{MARINE}__{NAME}"] = {"rig": FP_RIG, **copy.deepcopy(MARINE_PAIR)}
    save(vm / "index.json", index)
    return out


def marine_skin(vm: Path) -> bool:
    """`soldiers/USMarineSoldier.skin.glb`: the US soldier's skin with the
    Marine's sleeve texture (read off his own rig) for the US one."""
    us, us_bin = read_glb(vm / "soldiers" / "USSoldier.skin.glb")
    marine_rig, _ = read_glb(vm / f"{MARINE}__M1Garand.fp.glb")
    sleeve = next((img for img in marine_rig.get("images", []) if img.get("name") == MARINE_SLEEVE), None)
    if sleeve is None or "uri" not in sleeve:
        print(f"{MARINE}__M1Garand: no {MARINE_SLEEVE}: the Marine gets no carbine pair")
        return False
    # The rig sits one folder up from the skin: its `../../textures/` is
    # `../../../textures/` from `soldiers/`.
    uri = "../" + sleeve["uri"]
    for key in ("materials", "images"):
        for item in us[key]:
            if item.get("name") == "texture/Ame1_sleeve_T.dds":
                item["name"] = MARINE_SLEEVE
                if key == "images":
                    item["uri"] = uri
    skin = us["extras"]["soldierSkin"]
    skin["soldier"] = MARINE
    skin["textures"] = [MARINE_SLEEVE if t == "texture/Ame1_sleeve_T.dds" else t for t in skin["textures"]]
    us["nodes"][0]["name"] = us["meshes"][0]["name"] = f"{MARINE} skin"
    write_glb(vm / "soldiers" / f"{MARINE}.skin.glb", us, us_bin)
    return True


def graft_3p(tree: Path, src: dict, src_bin: bytes) -> Path:
    models = tree / "models"
    dst, dst_bin = read_glb(models / f"{DONOR}.glb")
    graft_doc(dst, dst_bin, src, src_bin, tree, "../")
    set_fire_arms(dst)
    # The bots read the gun's numbers off this file's own `weapon` block
    # (`bot-barrels.js` `botWeaponData`).
    ex = extras_of(dst)
    ex["root"] = NAME
    if isinstance(ex.get("weapon"), dict):
        ex["weapon"].update(copy.deepcopy(STATS))
    out = models / f"{NAME}.glb"
    write_glb(out, dst, dst_bin)
    return out


def marine_donor(poses: Path) -> Path | None:
    """The US Marine's StG 44 pose, which the game never ships: made by the
    pose extractor into a scratch folder (its textures still inside it; the
    graft's `optimise_mesh.py` pass moves them to the store)."""
    out = Path(tempfile.mkdtemp(prefix="m1carbine-marine-"))
    run = subprocess.run([sys.executable, str(HERE / "extract_pose.py"), MARINE, DONOR, "--out", str(out)],
                         cwd=HERE, capture_output=True, text=True)
    donor = out / f"{MARINE}__{DONOR}.pose.glb"
    if run.returncode or not donor.exists():
        print(f"extract_pose.py {MARINE} {DONOR} failed: the Marine gets no carbine pose\n{run.stderr[-800:]}")
        return None
    return donor


def share_images(doc: dict, binary: bytearray, poses: Path, soldier: str,
                 donor: str = DONOR, skip: str = NAME) -> bytearray:
    """A freshly extracted pose's embedded images, by name, for the store
    copies this soldier's and the StG 44's shipped poses already use (the
    extractor's own decode of a texture is not always the tree's byte for
    byte, and `optimise_mesh.py` refuses a key that holds other pixels).
    Returns the binary without the images' bytes."""
    uris = {}
    for path in sorted(poses.glob(f"{soldier}__*.pose.glb")) + sorted(poses.glob(f"*__{donor}.pose.glb")):
        if skip in path.name:
            continue
        other, _ = read_glb(path)
        for img in other.get("images", []):
            if "uri" in img and img.get("name"):
                uris.setdefault(img["name"], img["uri"])
    for img in doc.get("images", []):
        if "bufferView" in img and img.get("name") in uris:
            img.pop("bufferView")
            img.pop("mimeType", None)
            img["uri"] = uris[img["name"]]
            img["mimeType"] = "image/webp"
    for tex in doc.get("textures", []):
        src = tex.get("source")
        if src is not None and doc["images"][src].get("uri", "").endswith(".webp"):
            tex.setdefault("extensions", {})["EXT_texture_webp"] = {"source": tex.pop("source")}
    if any("EXT_texture_webp" in t.get("extensions", {}) for t in doc.get("textures", [])):
        for key in ("extensionsUsed", "extensionsRequired"):
            if "EXT_texture_webp" not in doc.setdefault(key, []):
                doc[key].append("EXT_texture_webp")
    # Only the views still referenced, packed again.
    used = sorted({a["bufferView"] for a in doc.get("accessors", []) if "bufferView" in a}
                  | {i["bufferView"] for i in doc.get("images", []) if "bufferView" in i})
    packed, remap = bytearray(), {}
    views = []
    for old in used:
        v = doc["bufferViews"][old]
        start = v.get("byteOffset", 0)
        while len(packed) % 4:
            packed.append(0)
        nv = {**v, "byteOffset": len(packed)}
        packed.extend(binary[start:start + v["byteLength"]])
        remap[old] = len(views)
        views.append(nv)
    doc["bufferViews"] = views
    for a in doc.get("accessors", []):
        if "bufferView" in a:
            a["bufferView"] = remap[a["bufferView"]]
    for i in doc.get("images", []):
        if "bufferView" in i:
            i["bufferView"] = remap[i["bufferView"]]
    doc["buffers"] = [{"byteLength": len(packed)}]
    return packed


def graft_poses(tree: Path, src: dict, src_bin: bytes) -> list[Path]:
    poses = tree / "models" / "poses"
    written = []
    index = load(poses / "index.json")
    donors = {p.name.split("__")[0]: p for p in sorted(poses.glob(f"*__{DONOR}.pose.glb"))}
    if MARINE not in donors:
        made = marine_donor(poses)
        if made is not None:
            donors[MARINE] = made
    for soldier, donor in sorted(donors.items()):
        dst, dst_bin = read_glb(donor)
        if donor.parent != poses:
            dst_bin = share_images(dst, dst_bin, poses, soldier)
        graft_doc(dst, dst_bin, src, src_bin, tree, "../../")
        set_fire_arms(dst)
        ex = extras_of(dst)
        ex["weapon"] = NAME
        complex_i = node_named(dst, f"{NAME}Complex")
        if not any((n.get("extras") or {}).get("ppshHold") for n in dst["nodes"]):
            for hold in ({"name": f"{NAME} left hand",
                          "extras": {"ppshHold": "leftHand", "holdShift": HOLD_SHIFT_3P}},
                         {"name": f"{NAME} right hand",
                          "extras": {"ppshHold": "rightHand", **RIGHT_GRIP_3P}}):
                dst["nodes"].append(hold)
                dst["nodes"][complex_i].setdefault("children", []).append(len(dst["nodes"]) - 1)
        out = poses / f"{soldier}__{NAME}.pose.glb"
        write_glb(out, dst, dst_bin)
        written.append(out)
        if f"{soldier}__{NAME}" not in index["glb"]:
            index["glb"].append(f"{soldier}__{NAME}")
    if donors.get(MARINE) and donors[MARINE].parent != poses:
        shutil.rmtree(donors[MARINE].parent, ignore_errors=True)
    save(poses / "index.json", index)
    # Walking and running carry it as the StG 44 is carried, in vanilla and
    # in each pack (a level reads its own pack's `gaits.json` whole).
    for gaits_path in [poses / "gaits" / "gaits.json",
                       *sorted((tree / "models" / "mods").glob("*/poses/gaits/gaits.json"))]:
        g = load(gaits_path)
        weapon_grip = g.setdefault("weaponGrip", {})
        if gaits_path.is_relative_to(poses) or DONOR in g.get("grips", {}):
            weapon_grip[NAME] = weapon_grip.get(DONOR, DONOR)
        else:
            # A pack that lists no StG 44 clips: a grip of the carbine's own
            # naming the StG 44's clip file, fetched from vanilla's tree.
            g.setdefault("grips", {})[NAME] = f"gaits/{DONOR}.gait.glb"
            weapon_grip[NAME] = NAME
        save(gaits_path, g)
    return written


def graft_sound(tree: Path) -> None:
    """The M1 Garand's report and casings for the carbine, a little quieter: a
    lighter round from a shorter barrel, still a rifle's crack, a round a
    pull. Not its ping: the Garand's `eject` slot is its empty en-bloc clip
    flying out, and the carbine feeds from a box (the owner, 2026-12-04: "the
    M1 garand have that PLING noise ... the M1 carbine didn't right?"). Nor its
    reload, the clip pushed down into the well and the bolt slammed: the
    carbine's is the StG 44's, a box out and a box in, as its clip shows."""
    sounds = tree / "models" / "sounds"
    manifest = load(sounds / "weapons.json")
    weapons = manifest["weapons"]
    if "M1Garand" not in weapons or DONOR not in weapons:
        print("no M1Garand or Sg44 sound entry: the weapon keeps no sound entry")
        return
    entry = copy.deepcopy(weapons["M1Garand"])
    entry.pop("eject", None)
    if "reload" in weapons[DONOR]:
        entry["reload"] = copy.deepcopy(weapons[DONOR]["reload"])
    else:
        entry.pop("reload", None)
    entry["script"] = "Objects/HandWeapons/M1Carbine/Sounds/M1Carbine.ssc"
    entry["volume"] = round(entry.get("volume", 1.0) * 0.8, 3)
    for layer in entry.get("layers", []):
        if layer.get("file") == entry["file"] or layer.get("file", "").startswith("M1Garand_Fire"):
            layer["volume"] = round(layer.get("volume", 1.0) * 0.8, 3)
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
