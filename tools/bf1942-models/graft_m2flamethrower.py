#!/usr/bin/env python3
"""Build the M2-2 flamethrower (`M2Flamethrower`) into a viewer tree.

    python3 graft_m2flamethrower.py               # the 4x tree, viewer-4x
    python3 graft_m2flamethrower.py --tree ./viewer

The owner asked, 2026-12-08, for the M2 flamethrower: the tanks on the back,
the hose and the gun (features/m2-flamethrower). The sources are the two
files `build_m2_flamethrower.py` exports from the owner's
`M2_game_backpack.blend` (made from Lorenzo Dragotto's model, CC BY 4.0):

- `weapon-models/m2flamethrower.glb`, the gun ("handpiece") in the StG 44's
  weapon frame (barrel down -z, up +y, metres): `Sg44Complex` and the empties
  `REF_Muzzle_exit`, `REF_Hose_inlet`, `REF_Grip_rear` (the right index, at
  (0, 0, 0.07) as the M3's trigger) and `REF_Grip_front`;
- `weapon-models/m2flamethrower-tanks.glb`, the tank group, y up, his back
  towards -z, origin on the harness's middle, `REF_Hose_outlet`, and the
  hose beside them, skinned to eight loose bones (`m2-hose.js` lays them on
  a hanging curve to the gun each frame).

The gun is held as the Thompson is (as the M3 is: `graft_m3greasegun.py`),
so it takes the Thompson's place in the Thompson's own files: the 3P weapon,
the first-person rig and the pose files. The Thompson's magazine and cocking
knob lose their meshes and its shell bundle goes (no casings); the muzzle
bundle moves to the nozzle. The tanks (with the hose) are copied to
`models/gear/` (worn: `kit-gear-data.js` `m2Tanks`).

Idempotent (it starts from the Thompson's files each time); run
`optimise_mesh.py --mesh-root viewer-4x` over what it wrote.
"""

from __future__ import annotations

import argparse
import copy
import re
import shutil
from pathlib import Path

from bf42.glbopt import TextureStore
from graft_ads_glb import extras_of, read_glb, write_glb
from graft_mg42 import load, node_named, save
from graft_ppsh41 import Importer

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "weapon-models" / "m2flamethrower.glb"
GEAR = {"m2flamethrower-tanks.glb": "US_m2_flamethrower_tanks.kit.glb"}

NAME = "M2Flamethrower"
DONOR = "Thompson"
FP_DONOR = f"BritishSoldier__{DONOR}"
FP_RIG = f"BritishSoldier__{NAME}"

#: Where the source's frame sits in the Thompson's (m): as the M3's (its
#: trigger at the same point of the same frame), the rear grip's top under
#: the Thompson rig's right index finger.
OFFSET = (0.0, 0.041, -0.1136)
#: First person: the M3's (2.5 cm lower, 3 cm out).
OFFSET_FP = (0.0, 0.016, -0.1436)
#: Third person: the M3's (no stock to set on the shoulder; a start for the
#: owner's hand tuner, `?handtune=1`).
OFFSET_POSE = (0.0, 0.006, 0.0064)
#: The hands (`ppsh-hold.js`, nodes on the body). The right on the rear
#: (valve) grip as the M3's on its pistol grip; the left round the front
#: (igniter) grip, upright as the M3's left hand on its magazine housing, its
#: palm on the grip's left side (the grip's middle is `REF_Grip_front`).
RIGHT_FIX = (-0.005, 0.025, -0.03)
RIGHT_INDEX = [0.0, -0.2, 0.45]
LEFT_PALM_OUT = (-0.025, 0.01, 0.0)
#: Third person: the gun carried at the hip, as the M2 was fired (the owner
#: asked for it on 2026-12-09, with wartime photos of gunners). The clip's
#: shouldered Thompson is moved in its own frame about the right palm
#: (`ppsh-hold.js` `carry`): 30 cm down, 12 cm back, 10 cm to its right,
#: the nozzle 8 degrees up and turned 12 degrees in, to point ahead of him.
CARRY_POSE = {"shift": [0.1, -0.3, 0.12], "turn": [8, -12, 0]}


class M2Importer(Importer):
    """The PPSh's importer, with the M2's names."""

    def material(self, i):
        fresh = i not in self.maps["material"]
        out = super().material(i)
        if fresh:
            src = self.src["materials"][i]
            self.dst["materials"][out]["name"] = "m2flamethrower_" + "".join(
                c if c.isalnum() else "_" for c in src.get("name", "")).strip("_").lower()
        return out

    def mesh(self, i):
        fresh = i not in self.maps["mesh"]
        out = super().mesh(i)
        if fresh:
            self.dst["meshes"][out]["name"] = "m2flamethrower_" + self.src["meshes"][i].get("name", "")
        return out


def owner_parts(src: dict) -> dict:
    i = node_named(src, "Sg44Complex")
    if i is None:
        raise SystemExit(f"{SOURCE}: no Sg44Complex node")
    refs = {n["name"][4:]: n.get("translation", [0, 0, 0]) for n in src["nodes"] if n.get("name", "").startswith("REF_")}
    for ref in ("Muzzle_exit", "Hose_inlet", "Grip_front"):
        if ref not in refs:
            raise SystemExit(f"{SOURCE}: no REF_{ref}")
    hose = next((n["extras"]["m2Hose"] for n in src["nodes"] if "m2Hose" in n.get("extras", {})), {})
    return {"body": src["nodes"][i], "refs": refs, "hose": hose}


def rename(value):
    """`Thompson` -> `M2Flamethrower` in names and extras, but the upper-body
    states and the bone file (the gaits and bones stay the Thompson's)."""
    if isinstance(value, str):
        return value.replace(DONOR, NAME)
    if isinstance(value, list):
        return [rename(v) for v in value]
    if isinstance(value, dict):
        return {k: (v if k in ("state", "skeleton") else rename(v)) for k, v in value.items()}
    return value


def shifted(at, by=OFFSET):
    return [round(at[k] + by[k], 4) for k in range(3)]


def unlink(doc: dict, name: str) -> None:
    """Take a node out of the scene (its parent's children)."""
    i = node_named(doc, name)
    for n in doc["nodes"]:
        if i in n.get("children", []):
            n["children"].remove(i)


def hold_nodes(doc: dict, offset, refs: dict, view: str) -> None:
    """The hand nodes (`ppsh-hold.js`) on the body; the M3's hand turns
    (`graft_m3greasegun.M3_HANDS`), the left on the front grip."""
    from graft_m3greasegun import M3_HANDS
    body = doc["nodes"][node_named(doc, f"{NAME}Complex")]
    shift = [round(offset[k] - OFFSET[k] + RIGHT_FIX[k], 4) for k in range(3)]
    hands = M3_HANDS[view]
    left_at = [round(refs["Grip_front"][k] + LEFT_PALM_OUT[k], 4) for k in range(3)]
    for node in ({"name": f"{NAME} left hand", "translation": left_at,
                  "extras": {"ppshHold": "leftHand", "hand": list(hands["hand"]),
                             "fingers": copy.deepcopy(hands["left"])}},
                 {"name": f"{NAME} right hand",
                  "extras": {"ppshHold": "rightHand", "gripShift": shift,
                             "index": list(RIGHT_INDEX), "fingers": copy.deepcopy(hands["right"]),
                             **({"carry": copy.deepcopy(CARRY_POSE)} if view == "pose" else {})}}):
        doc["nodes"].append(node)
        body.setdefault("children", []).append(len(doc["nodes"]) - 1)


def graft_doc(dst: dict, dst_bin: bytearray, src: dict, src_bin: bytes, tree: Path, up: str,
              offset=OFFSET) -> None:
    """The Thompson in `dst` becomes the M2."""
    if node_named(dst, f"{NAME}Complex") is not None:
        raise SystemExit("already grafted")
    complex_i = node_named(dst, f"{DONOR}Complex")
    if complex_i is None:
        raise SystemExit(f"no {DONOR}Complex node")
    owner = owner_parts(src)
    imp = M2Importer(src, src_bin, dst, dst_bin, TextureStore(tree), up)
    body = dst["nodes"][complex_i]
    body["mesh"] = imp.mesh(owner["body"]["mesh"])
    body["translation"] = list(offset)
    for part in ("ThompsonMagasin", "ThompsonFlerp"):
        i = node_named(dst, part)
        if i is not None:
            dst["nodes"][i].pop("mesh", None)
    unlink(dst, "e_shell9mm")
    muzzle = node_named(dst, "e_MuzzThomp")
    if muzzle is not None:
        dst["nodes"][muzzle]["translation"] = shifted(owner["refs"]["Muzzle_exit"], offset)
    # The gel's round: its body (the source's `M2Gel`) and its trail sprite
    # (the Thompson muzzle glow's quad, `e_fire4`), beside the muzzle as the
    # Bazooka's are (`gun-groups.js` finds them by their extras). The body
    # goes in every file with a FireArms node: the Kit Inspector fires the
    # pose file's, and without a body there it flew as a bullet's tracer. The
    # trail only where the glow is (the weapon files): the page draws the
    # stream itself and the trail is only for `?m2flame=0`.
    gel = node_named(src, "M2Gel")
    glow = node_named(dst, "em_MuzzThomp_glow")
    weapon = next((i for i, n in enumerate(dst["nodes"]) if "fireArms" in n.get("extras", {})), None)
    if gel is None:
        raise SystemExit(f"{SOURCE}: no M2Gel")
    added = [] if weapon is None else [{"name": f"{DONOR} projectile", "mesh": imp.mesh(src["nodes"][gel]["mesh"]),
                                        "extras": {"templateKind": "Projectile",
                                                   "projectileMesh": {"template": PROJECTILE["template"], "geometry": "M2Gel"}}}]
    if weapon is not None and glow is not None:
        added.append({"name": f"{DONOR} trail", "mesh": dst["nodes"][glow]["mesh"],
                      "extras": {"templateKind": "SpriteParticle", "projectileTrail": copy.deepcopy(PROJECTILE["trail"])}})
    for node in added:
        dst["nodes"].append(node)
        dst["nodes"][weapon].setdefault("children", []).append(len(dst["nodes"]) - 1)
    # `m2-hose.js` and the stream read the gun's points off the body (its own
    # frame: add the body's translation for the weapon's).
    body.setdefault("extras", {})["m2Refs"] = {**owner["refs"], **owner["hose"]}
    for n in dst["nodes"]:
        if "name" in n:
            n["name"] = rename(n["name"])
        if "extras" in n:
            n["extras"] = rename(n["extras"])


#: The gun's numbers (`STATS` for the `weapon` block, `FIRE_ARMS` for the
#: fireArms node). The real M2-2 (TM 3-376A, 1944): about 4 US gallons of
#: thickened fuel, 8 to 9 seconds of fire in all, in bursts of a second or
#: two; five ignition cartridges a load; thickened fuel carried 40 to 50
#: yards, a narrow rod of burning gel that took seconds to arrive at long
#: range and kept burning where it landed. In the game (INVENTION, held to
#: that):
#:  - the fuel is rounds: 10 gel blobs a second, 80 a load (8 s), one load in
#:    the gun and one more (`magazines` 2: a refill), an 8 s refill;
#:  - each blob is a heavy round (`kind` shell, drawn: the bots fly it as
#:    they fly a rocket, `bot-rounds.js`): 42 m/s under 0.9 of the world's
#:    gravity, gone after 1.3 s, so it leaves fast and is lobbed, about 20 m
#:    flat from the hip and 45-odd metres held up 10 degrees;
#:  - a blob's hit is the Thompson round's (material 216), falling off from
#:    20 m; where one lands the gel burns on (`flameGel`, a ground fire
#:    `size` m across for `seconds`, `map.html` `onImpact`), which hurts
#:    whoever stands in it (`fireContacts`);
#:  - one tank and no reload: 80 blobs at 10 a second, the M2-2's 4 gallons
#:    at half a gallon a second, about 8 s of fire (TM 3-376A; 7 to 10 s in
#:    the sources). `numOfMag 1` is the loaded tank and no spare, so it never
#:    reloads, and an ammo box tops that tank up (`fire-state.js`
#:    `reloadAmmo`). No heat: the tank is the limit;
#:  - the page draws the stream itself (flame-stream.js, blast-fx.js
#:    `flameJet`): the blob and this trail, fire puffs off every blob in the
#:    Thompson muzzle glow's sprite (`e_fire4`), are drawn only under
#:    `?m2flame=0`.
GEL = {"size": 1.4, "seconds": 15.0}
PROJECTILE = {
    "template": "M2GelProjectile", "kind": "shell",
    "trail": {"texture": "e_fire4", "timeToLive": 0.6, "size": 0.5,
              "sizeOverTime": [[0.0, 0.5], [40.0, 1.3], [100.0, 2.4]],
              "colorOverTime": [[0.0, 255.0, 230.0, 160.0, 255.0], [25.0, 255.0, 150.0, 50.0, 230.0],
                                [60.0, 140.0, 70.0, 30.0, 150.0], [100.0, 40.0, 36.0, 32.0, 0.0]]},
    "timeToLive": 1.3, "gravity": 0.9, "material": 216,
    "damage": {"minDamage": 0.4, "distToStartLoseDamage": 20.0, "distToMinDamage": 45.0,
               "hasCollisionEffect": True, "dieAfterColl": True},
    "flameGel": GEL,
}
HEAT_KEYS = ("heatAddWhenFire", "coolDownPerSec", "timeDelayOnOverheat")
STATS = {
    "roundOfFire": 10.0, "velocity": 42.0, "projectile": "M2GelProjectile",
    "magazine": {"size": 80, "magazines": 1, "type": 0, "reloadTime": 8.0},
    "deviation": {"min": 0.6, "fire": [0.6, 0.2, 0.05], "mod": [1.2, 1.05, 0.9],
                  "turn": [0.0, 0.0, 0.0, 0.0], "speed": [0.8, 0.2, 0.2, 0.1], "misc": [2.5, 2.5, 0.1]},
    # A hose, not a gun: the push of the stream lifts the nozzle and keeps
    # it lifted (no `goBack`), about 1.3 a second of the engine's look units
    # (`recoil.js`; the BAR climbs 1.8), with a little side to side. The
    # gunner holds it down with the mouse.
    "recoil": {"up": [0.16, 0.2], "leftRight": [-0.12, 0.12], "hasForce": True, "goBack": False},
}
FIRE_ARMS = {"roundOfFire": 10.0, "magSize": 80, "numOfMag": 1, "reloadTime": 8.0, "velocity": 42.0,
             "projectile": PROJECTILE}


def set_fire_arms(doc: dict) -> None:
    for n in doc["nodes"]:
        fa = n.get("extras", {}).get("fireArms")
        if isinstance(fa, dict):
            fa.update(copy.deepcopy(FIRE_ARMS))
            for k in ("tracer", *HEAT_KEYS):  # no bright rounds (the trail is the gel's), no heat
                fa.pop(k, None)


RUMBLE = [{"timeToShake": 0.0, "pitch": [0.35, 9.0], "yaw": [0.25, 6.5], "roll": [0.5, 4.0],
           "upDown": [0.004, 11.0], "leftRight": [0.003, 7.5], "inOut": [0.006, 13.0],
           "fadeIn": 4.0, "fadeOut": 0.0, "minFactor": 0.0}]


def hold_fire(doc: dict, clips: dict) -> None:
    """`fire` / `proneFire` play the aim pose (`idle` / `prone`) under the rumble."""
    anims = doc.get("animations", [])
    by_name = {a.get("name"): a for a in anims}
    for fire, aim in (("fire", "idle"), ("proneFire", "prone")):
        if fire not in clips or aim not in clips or fire not in by_name or aim not in by_name:
            continue
        a = by_name[aim]
        by_name[fire]["channels"] = copy.deepcopy(a["channels"])
        by_name[fire]["samplers"] = copy.deepcopy(a["samplers"])
        keep = {k: clips[fire][k] for k in ("morphFactor", "returnTo") if k in clips[fire]}
        clips[fire] = {**copy.deepcopy(clips[aim]), **keep, "loop": True, "cameraShake": copy.deepcopy(RUMBLE)}
        clips[fire].pop("fidgetState", None)


def graft_fp(tree: Path, src: dict, src_bin: bytes) -> Path:
    vm = tree / "models" / "viewmodels"
    dst, dst_bin = read_glb(vm / f"{FP_DONOR}.fp.glb")
    graft_doc(dst, dst_bin, src, src_bin, tree, "../../", OFFSET_FP)
    set_fire_arms(dst)
    hold_nodes(dst, OFFSET_FP, owner_parts(src)["refs"], "fp")
    ex = extras_of(dst)
    ex["weapon"] = NAME
    ex["m2flamethrower"] = {"source": "weapon-models/m2flamethrower.glb", "donor": FP_DONOR, "offset": list(OFFSET_FP)}
    clips = ex.get("clips") or {}
    # The Thompson's idle fidgets tip the gun down to look it over: on the M2
    # they read as the nozzle dropping and jolting at random. None.
    for k in [k for k in clips if re.fullmatch(r"idle\d+", k)]:
        del clips[k]
    # Firing holds the aim (the Thompson's fire loop kicked ten times a
    # second, a machine gun's chatter), with a slow heavy rumble on the view
    # in place of its buzz: `fire-shake.js`, degrees and metres at
    # `amplitude * sin(rate * t)`, rates in radians a second.
    hold_fire(dst, clips)
    for clip in clips.values():
        clip.pop("weaponClip", None)
        clip.pop("weaponSpeed", None)
    ws = ex.get("weaponStats") or {}
    ws.update(copy.deepcopy(STATS))
    # No zoom: a hose has no sights, and the Thompson's zoom put the M2 up to
    # the eye (ads.js `adsWanted` needs `zoom.fov`). The owner, 2026-12-09.
    ws.pop("zoom", None)
    ex["weaponStats"] = ws
    out = vm / f"{FP_RIG}.fp.glb"
    write_glb(out, dst, dst_bin)
    from graft_m3greasegun import MARINE, MARINE_PAIR
    index = load(vm / "index.json")
    if FP_RIG not in index["rigs"]:
        index["rigs"].append(FP_RIG)
    for key, pair in list(index["pairs"].items()):
        if key.endswith(f"__{DONOR}") and pair.get("rig") == FP_DONOR:
            index["pairs"][key[:-len(DONOR)] + NAME] = {**copy.deepcopy(pair), "rig": FP_RIG}
    if (vm / MARINE_PAIR["skin"]).exists():
        index["pairs"][f"{MARINE}__{NAME}"] = {"rig": FP_RIG, **copy.deepcopy(MARINE_PAIR)}
    save(vm / "index.json", index)
    return out


def graft_3p(tree: Path, src: dict, src_bin: bytes) -> Path:
    models = tree / "models"
    dst, dst_bin = read_glb(models / f"{DONOR}.glb")
    graft_doc(dst, dst_bin, src, src_bin, tree, "../")
    set_fire_arms(dst)
    ex = extras_of(dst)
    ex["root"] = NAME
    if isinstance(ex.get("weapon"), dict):
        ex["weapon"].update(copy.deepcopy(STATS))
        ex["weapon"].pop("zoom", None)
    out = models / f"{NAME}.glb"
    write_glb(out, dst, dst_bin)
    return out


def graft_poses(tree: Path, src: dict, src_bin: bytes) -> list[Path]:
    poses = tree / "models" / "poses"
    written = []
    index = load(poses / "index.json")
    refs = owner_parts(src)["refs"]
    for donor in sorted(poses.glob(f"*__{DONOR}.pose.glb")):
        soldier = donor.name.split("__")[0]
        dst, dst_bin = read_glb(donor)
        graft_doc(dst, dst_bin, src, src_bin, tree, "../../", OFFSET_POSE)
        hold_nodes(dst, OFFSET_POSE, refs, "pose")
        set_fire_arms(dst)
        extras_of(dst)["weapon"] = NAME
        out = poses / f"{soldier}__{NAME}.pose.glb"
        write_glb(out, dst, dst_bin)
        written.append(out)
        if f"{soldier}__{NAME}" not in index["glb"]:
            index["glb"].append(f"{soldier}__{NAME}")
    save(poses / "index.json", index)
    for gaits_path in [poses / "gaits" / "gaits.json",
                       *sorted((tree / "models" / "mods").glob("*/poses/gaits/gaits.json"))]:
        g = load(gaits_path)
        grips = g.setdefault("weaponGrip", {})
        grips[NAME] = grips.get(DONOR, DONOR)
        save(gaits_path, g)
    return written


def copy_gear(tree: Path) -> list[Path]:
    out = []
    for src, dst in GEAR.items():
        target = tree / "models" / "gear" / dst
        shutil.copyfile(HERE / "weapon-models" / src, target)
        out.append(target)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--tree", type=Path, default=HERE / "viewer-4x")
    args = ap.parse_args()
    tree = args.tree.resolve()
    src, src_bin = read_glb(SOURCE)
    for out in [graft_3p(tree, src, bytes(src_bin)), graft_fp(tree, src, bytes(src_bin)),
                *graft_poses(tree, src, bytes(src_bin)), *copy_gear(tree)]:
        print("wrote", out.relative_to(tree))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
