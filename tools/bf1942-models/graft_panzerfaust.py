#!/usr/bin/env python3
"""Build the Panzerfaust (`Panzerfaust`) into a viewer tree.

    python3 graft_panzerfaust.py               # the 4x tree, viewer-4x
    python3 graft_panzerfaust.py --tree ./viewer

The owner asked on 2026-12-14 for a Panzerfaust in the German assault
kit, in place of his grenades (features/panzerfaust). The model is the
owner's `Panzerfaust.glb` ("WW2 German Panzerfaust" by Tactical_Beard on
Sketchfab, CC BY 4.0), built on the game's own `Bazooka.glb`: its
`BazookaComplex`, `BazookaTrigger` and `BazookaRocket` carry the
Panzerfaust's tube, trigger lever and warhead, and `Bazooka projectile`
the flying round. Copied to `weapon-models/panzerfaust.glb`.

The Panzerfaust is held as the bazooka is, so it takes the bazooka's place
in copies of the bazooka's own files: the 3P weapon, the first-person rig
and every pose file, renamed so `weapon-graft.js` (the owner's M1 on every
`BazookaComplex`) never touches them. The owner's parts face the wrong way
for the game's frame (the warhead at +z, where the bazooka's back end is;
the game's barrel runs down -z) and are about 1.4x a real one's size (a
21 cm warhead, the real one 14.9 cm), so every part is turned half a turn
about Y and scaled to `SCALE` before it is placed (`PLACE`).

One shot (the real one was a throwaway tube): one round, no spare, and the
soldier raises his next weapon once it is fired (`changeWeaponWhenNoAmmo`)
and cannot raise the empty tube again (`cantSelectWhenNoAmmo`) until an
ammo box gives him another.

Idempotent (it starts from the bazooka's files each time); run
`optimise_mesh.py --mesh-root viewer-4x` over what it wrote.
"""

from __future__ import annotations

import argparse
import copy
import struct
from pathlib import Path

from bf42.glbopt import TextureStore
from graft_ads_glb import accessor_bytes, append_accessor, extras_of, read_glb, write_glb
from graft_mg42 import load, node_named, save
from graft_ppsh41 import Importer

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "weapon-models" / "panzerfaust.glb"

NAME = "Panzerfaust"
DONOR = "Bazooka"
FP_DONOR = f"BritishSoldier__{DONOR}"
FP_RIG = f"BritishSoldier__{NAME}"

#: The owner's model to a real Panzerfaust 60's size: its warhead 0.214 m
#: across to the real 0.149 m, its tube 72 mm to about 50 mm, 1.55 m long
#: to about 1.08 m (the real one 1.04 m).
SCALE = 0.7
#: The tube's axis in the owner's file (y, m), and where it goes in the
#: bazooka's frame: at the height of the bazooka's grips' tops, so the hands
#: the bazooka's clips put there close on the tube.
AXIS_Y = 0.1
PLACE = (0.0, 0.0, 0.0)

PARTS = ("Complex", "Trigger", "Rocket")

#: Where the hands close on the tube (`ppsh-hold.js`, features/panzerfaust,
#: "Hands"). The bazooka's clips leave the left hand on the warhead; these
#: move each clip palm in the gun's frame (x right, y up, z back, m) and turn
#: it about the palm (degrees), first person (`fp`) and third (`pose`). The
#: shape is the hand tuner's Copy (`?handtune=1`), so its output pastes in.
HANDS = {
    # First person: the hands as a rifleman's on his Kar98k (the first-person
    # `k98` rig, idle, measured in the pane) instead of the bazooka's, whose
    # hands are shaped for its two upright pistol grips (the owner: "holding
    # a small rifle ... should be holding it like a tube"). The left palm up
    # under the tube behind the warhead (`pos`, `hand`), the right wrapped
    # round it at the firing lever, index along the top (the clip's right
    # palm is at (0.034, -0.004, 0.02)). The tube stays at `PLACE` (ADS).
    "fp": {"left": {"pos": [0.0, -0.035, -0.25], "hand": [0.1339, 0.3535, -0.1995, 0.9041], "elbow": None,
                    "fingers": {
                        "Bip01 L Finger0": [-0.6491, 0.2119, 0.4082, 0.606], "Bip01 L Finger01": [0, 0, -0.0828, 0.9966],
                        "Bip01 L Finger02": [0, 0, 0.061, 0.9981], "Bip01 L Finger1": [-0.0888, -0.0205, 0.6981, 0.7102],
                        "Bip01 L Finger11": [0, 0, 0.4067, 0.9136], "Bip01 L Finger12": [0, 0, 0.2882, 0.9576],
                        "Bip01 L Finger2": [-0.0071, 0.0081, 0.7007, 0.7134], "Bip01 L Finger21": [0, 0, 0.4344, 0.9007],
                        "Bip01 L Finger22": [0, 0, 0.3048, 0.9524], "Bip01 L Finger3": [-0.0187, -0.0793, 0.7402, 0.6674],
                        "Bip01 L Finger31": [0, 0, 0.4344, 0.9007], "Bip01 L Finger32": [0, 0, 0.2672, 0.9636],
                        "Bip01 L Finger4": [-0.0637, -0.0815, 0.7324, 0.673], "Bip01 L Finger41": [0, 0, 0.3746, 0.9272],
                        "Bip01 L Finger42": [0, 0, 0.3543, 0.9351]}},
           "right": {"gripShift": [-0.004, 0.014, -0.12], "gripTurn": [0, 0, 0], "hand": [-0.5784, 0.557, 0.456, 0.3837],
                     "index": None, "elbow": None,
                     "fingers": {
                         "Bip01 R Finger0": [0.3629, -0.0142, 0.4783, 0.7996], "Bip01 R Finger01": [0, 0, -0.4618, 0.887],
                         "Bip01 R Finger02": [0, 0, -0.2672, 0.9636], "Bip01 R Finger1": [-0.0378, 0.0274, 0.021, 0.9987],
                         "Bip01 R Finger11": [0, 0, 0.3543, 0.9351], "Bip01 R Finger12": [0, 0, 0.4848, 0.8746],
                         "Bip01 R Finger2": [-0.0201, 0.0852, 0.62, 0.7797], "Bip01 R Finger21": [0, 0, 0.5225, 0.8526],
                         "Bip01 R Finger22": [0, 0, 0.4226, 0.9063], "Bip01 R Finger3": [0.0011, 0.0898, 0.6734, 0.7338],
                         "Bip01 R Finger31": [0, 0, 0.4848, 0.8746], "Bip01 R Finger32": [0, 0, 0.2714, 0.9625],
                         "Bip01 R Finger4": [0.0593, 0.0632, 0.6918, 0.7169], "Bip01 R Finger41": [0, 0, 0.3048, 0.9524],
                         "Bip01 R Finger42": [0, 0, 0.3907, 0.9205]}}},
    # Third person, the tube on the shoulder (`FIX_POSE`), the hands as a
    # rifleman's on his Kar98k (`German__k98` pose, standing, measured in the
    # Kit Inspector): the left palm up under the tube behind the warhead,
    # the right wrapped round it at the firing lever, its index along it.
    # `pos` is the left palm's place on the tube; `hand` each hand's turn in
    # the gun's frame (xyzw). The clip's right palm is at (0.032, -0.004, 0.019).
    "pose": {"left": {"pos": [-0.027, 0.072, 0.05], "hand": [0.0657, 0.2823, -0.2476, 0.9245], "elbow": None,
                      "fingers": {
                          "Bip01 L Finger0": [-0.5643, 0.1812, 0.3935, 0.7028], "Bip01 L Finger01": [0, 0, -0.2164, 0.9763],
                          "Bip01 L Finger02": [0, 0, 0.1951, 0.9808], "Bip01 L Finger1": [-0.0374, -0.0696, 0.6491, 0.7566],
                          "Bip01 L Finger11": [0, 0, 0.2164, 0.9763], "Bip01 L Finger12": [0, 0, 0.2882, 0.9576],
                          "Bip01 L Finger2": [0.0152, 0.0156, 0.71, 0.7039], "Bip01 L Finger21": [0, 0, 0.2334, 0.9724],
                          "Bip01 L Finger22": [0, 0, 0.3461, 0.9382], "Bip01 L Finger3": [-0.0545, -0.0564, 0.6894, 0.7201],
                          "Bip01 L Finger31": [0, 0, 0.3867, 0.9222], "Bip01 L Finger32": [0, 0, 0.2546, 0.967],
                          "Bip01 L Finger4": [-0.1537, -0.0092, 0.634, 0.7579], "Bip01 L Finger41": [0, 0, 0.4656, 0.885],
                          "Bip01 L Finger42": [0, 0, 0.1694, 0.9856]}},
             "right": {"gripShift": [0.003, 0.104, 0.151], "gripTurn": [0, 0, 0], "hand": [0.5784, -0.557, -0.456, -0.3837],
                       "index": None, "elbow": None,
                       "fingers": {
                           "Bip01 R Finger0": [0.4494, 0.1042, 0.3751, 0.804], "Bip01 R Finger01": [0, 0, -0.2923, 0.9563],
                           "Bip01 R Finger02": [0, 0, -0.3007, 0.9537], "Bip01 R Finger1": [-0.0429, 0.0447, 0.0211, 0.9979],
                           "Bip01 R Finger11": [0, 0, 0.2588, 0.9659], "Bip01 R Finger12": [0, 0, 0.4848, 0.8746],
                           "Bip01 R Finger2": [-0.0225, 0.1372, 0.6616, 0.7368], "Bip01 R Finger21": [0, 0, 0.5628, 0.8266],
                           "Bip01 R Finger22": [0, 0, 0.4226, 0.9063], "Bip01 R Finger3": [0.0133, 0.1075, 0.6529, 0.7496],
                           "Bip01 R Finger31": [0, 0, 0.4848, 0.8746], "Bip01 R Finger32": [0, 0, 0.2714, 0.9625],
                           "Bip01 R Finger4": [0.0888, 0.119, 0.6534, 0.7423], "Bip01 R Finger41": [0, 0, 0.3048, 0.9524],
                           "Bip01 R Finger42": [0, 0, 0.3907, 0.9205]}}},
}


def hold_nodes(doc: dict, view: str) -> None:
    """The hand nodes `ppsh-hold.js` reads, on the tube (`HANDS[view]`)."""
    body = doc["nodes"][node_named(doc, f"{NAME}Complex")]
    for side, hold in (("left", "leftHand"), ("right", "rightHand")):
        spec = {k: copy.deepcopy(v) for k, v in HANDS[view][side].items() if v is not None}
        node = {"name": f"{NAME} {side} hand"}
        if "pos" in spec:
            node["translation"] = spec.pop("pos")
        node["extras"] = {"ppshHold": hold, **spec}
        doc["nodes"].append(node)
        body.setdefault("children", []).append(len(doc["nodes"]) - 1)


def mat4_trs(t=(0, 0, 0), r=(0, 0, 0, 1), s=1.0):
    x, y, z, w = r
    m = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    return [[m[i][0] * s, m[i][1] * s, m[i][2] * s, t[i]] for i in range(3)] + [[0, 0, 0, 1]]


def mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def inverse_rigid(m):
    """The inverse of a rotation and translation (no scale)."""
    r = [[m[j][i] for j in range(3)] for i in range(3)]
    t = [-sum(r[i][k] * m[k][3] for k in range(3)) for i in range(3)]
    return [r[i] + [t[i]] for i in range(3)] + [[0, 0, 0, 1]]


def node_matrix(node):
    return mat4_trs(node.get("translation", (0, 0, 0)), node.get("rotation", (0, 0, 0, 1)))


#: The owner's frame to the game's: half a turn about Y (x, z -> -x, -z),
#: scaled about the tube's axis, then placed.
FIX = mat4_trs((PLACE[0], PLACE[1] - AXIS_Y * SCALE, PLACE[2]), (0, 1, 0, 0), SCALE)
#: Third person: over the right shoulder, as it was fired (the owner's
#: reference pictures, 2026-12-15). The bazooka's own tube axis in these
#: clips is 0.10 m over the grips, level with the head and 0.12 m to its
#: right (measured in the Kit Inspector), so the tube goes up there, and
#: 0.30 m back, which puts the sight leaf a few cm in front of the eye and
#: the back end 0.4 m behind the head. First person keeps `PLACE`: the ADS
#: steps (`ads.js` `LAUNCHER_ADS`) are tuned against it.
PLACE_POSE = (0.0, 0.10, 0.30)
FIX_POSE = mat4_trs((PLACE_POSE[0], PLACE_POSE[1] - AXIS_Y * SCALE, PLACE_POSE[2]), (0, 1, 0, 0), SCALE)


def apply(m, p, w=1.0):
    return [m[i][0] * p[0] + m[i][1] * p[1] + m[i][2] * p[2] + m[i][3] * w for i in range(3)]


class PanzerfaustImporter(Importer):
    """The PPSh's importer, with the Panzerfaust's names, and each mesh's
    positions and normals carried through `self.matrix` (set per mesh)."""

    matrix = None

    def material(self, i):
        fresh = i not in self.maps["material"]
        out = super().material(i)
        if fresh:
            src = self.src["materials"][i]
            self.dst["materials"][out]["name"] = "panzerfaust_" + "".join(
                c if c.isalnum() else "_" for c in src.get("name", "")).strip("_").lower()
        return out

    def placed_mesh(self, i, matrix, name):
        """Mesh `i` with its vertices through `matrix` (a fresh copy each call:
        the same source mesh goes to more than one place)."""
        src = self.src["meshes"][i]
        prims = []
        for p in src["primitives"]:
            attrs = {}
            for key, index in p["attributes"].items():
                if key not in ("POSITION", "NORMAL", "TEXCOORD_0"):
                    continue
                acc = self.src["accessors"][index]
                raw = accessor_bytes(self.src, self.src_bin, index)
                if key in ("POSITION", "NORMAL"):
                    pts = [struct.unpack_from("<3f", raw, k * 12) for k in range(acc["count"])]
                    if key == "POSITION":
                        pts = [apply(matrix, q) for q in pts]
                    else:
                        pts = [apply(matrix, q, 0.0) for q in pts]
                        pts = [[c / (sum(v * v for v in q) ** 0.5 or 1) for c in q] for q in pts]
                    raw = b"".join(struct.pack("<3f", *q) for q in pts)
                    acc = dict(acc)
                    if key == "POSITION":
                        acc["min"] = [min(q[k] for q in pts) for k in range(3)]
                        acc["max"] = [max(q[k] for q in pts) for k in range(3)]
                    else:
                        acc.pop("min", None)
                        acc.pop("max", None)
                attrs[key] = append_accessor(self.dst, self.dst_bin, acc, raw, 34962)
            prim = {"attributes": attrs, "mode": p.get("mode", 4)}
            if "indices" in p:
                prim["indices"] = append_accessor(self.dst, self.dst_bin, self.src["accessors"][p["indices"]],
                                                  accessor_bytes(self.src, self.src_bin, p["indices"]), 34963)
            if "material" in p:
                prim["material"] = self.material(p["material"])
            prims.append(prim)
        self.dst["meshes"].append({"name": name, "primitives": prims})
        return len(self.dst["meshes"]) - 1


def rename(value):
    """`Bazooka` -> `Panzerfaust` in names and extras, but not in the
    animation states, the bone file, clip paths or sound scripts (the
    bazooka's clips are the Panzerfaust's; its sound is the Panzerschreck's,
    `graft_sound`)."""
    if isinstance(value, str):
        return value.replace(DONOR, NAME)
    if isinstance(value, list):
        return [rename(v) for v in value]
    if isinstance(value, dict):
        return {k: (v if k in KEEP_KEYS else rename(v)) for k, v in value.items()}
    return value


KEEP_KEYS = {"state", "skeleton", "upperClip", "lowerClip", "weaponClip", "fidgetState", "returnTo",
             "upperState", "lowerState", "soundScript", "clip", "gaits", "gaitAssets", "stanceClips",
             "gaitClips", "boundBone", "bone"}


def owner_world(src: dict, part: str):
    """The owner's part's mesh and its node's matrix in the weapon's frame."""
    i = node_named(src, f"{DONOR}{part}")
    if i is None:
        raise SystemExit(f"{SOURCE}: no {DONOR}{part} node")
    node = src["nodes"][i]
    return node["mesh"], (node_matrix(node) if part != "Complex" else mat4_trs())


def graft_doc(dst: dict, dst_bin: bytearray, src: dict, src_bin: bytes, tree: Path, up: str, fix=FIX) -> None:
    """The bazooka in `dst` becomes the Panzerfaust."""
    if node_named(dst, f"{NAME}Complex") is not None:
        raise SystemExit("already grafted")
    if node_named(dst, f"{DONOR}Complex") is None:
        raise SystemExit(f"no {DONOR}Complex node")
    imp = PanzerfaustImporter(src, src_bin, dst, dst_bin, TextureStore(tree), up)
    for part in PARTS:
        mesh, world = owner_world(src, part)
        node = dst["nodes"][node_named(dst, f"{DONOR}{part}")]
        # Into the donor node's own frame: inverse(node) * FIX * owner's place.
        local = mul(inverse_rigid(node_matrix(node)) if part != "Complex" else mat4_trs(), mul(fix, world))
        node["mesh"] = imp.placed_mesh(mesh, local, f"panzerfaust_{part.lower()}")
    # The flying round, turned to fly nose first (-z, `projectile-flight.js`).
    proj_src = node_named(src, f"{DONOR} projectile")
    proj_dst = node_named(dst, f"{DONOR} projectile")
    if proj_src is not None and proj_dst is not None:
        dst["nodes"][proj_dst]["mesh"] = imp.placed_mesh(
            src["nodes"][proj_src]["mesh"], mat4_trs((0, 0, 0), (0, 1, 0, 0), SCALE), "panzerfaust_projectile")
    # The back-blast at the tube's back end, the muzzle at its front (the
    # owner's two points, through the same turn).
    for name in ("e_rocketFumeBack", f"{DONOR} muzzle 1"):
        s, d = node_named(src, name), node_named(dst, name)
        if s is not None and d is not None and "translation" in src["nodes"][s]:
            dst["nodes"][d]["translation"] = [round(v, 4) for v in apply(fix, src["nodes"][s]["translation"])]
    for n in dst["nodes"]:
        if "name" in n:
            n["name"] = rename(n["name"])
        if "extras" in n:
            n["extras"] = rename(n["extras"])


#: One shot. The real Panzerfaust 60 (TM-E 30-451, 1945): a 3 kg hollow
#: charge, 149 mm across, thrown at 45 m/s; its sight's holes were for 30,
#: 60 and 80 m (the range steps, `ads.js` `LAUNCHER_ADS.steps`). The page
#: flies it under `ballistics.js` `TANK_GUNS` at those numbers; the round's
#: damage and material are the bazooka's (as the owner asked).
MAGAZINE = {"size": 1, "magazines": 1, "type": 0, "reloadTime": 5.6,
            "changeWeaponWhenNoAmmo": True, "cantSelectWhenNoAmmo": True}
FIRE_ARMS = {"magSize": 1, "numOfMag": 1, "velocity": 45.0}


def set_fire_arms(doc: dict) -> None:
    for n in doc["nodes"]:
        fa = n.get("extras", {}).get("fireArms")
        if isinstance(fa, dict):
            fa.update(copy.deepcopy(FIRE_ARMS))
            fa.pop("autoReload", None)
            if isinstance(fa.get("projectile"), dict):
                fa["projectile"]["template"] = "PanzerfaustProjectile"


def set_stats(ws: dict) -> None:
    mag = {**ws.get("magazine", {}), **copy.deepcopy(MAGAZINE)}
    mag.pop("autoReload", None)
    ws["magazine"] = mag
    ws["velocity"] = FIRE_ARMS["velocity"]
    ws["projectile"] = "PanzerfaustProjectile"
    ws.setdefault("hud", {})["icon"] = "Ammo/Icon_bazooka_64x32.tga"


def graft_fp(tree: Path, src: dict, src_bin: bytes) -> Path:
    vm = tree / "models" / "viewmodels"
    dst, dst_bin = read_glb(vm / f"{FP_DONOR}.fp.glb")
    graft_doc(dst, dst_bin, src, src_bin, tree, "../../")
    hold_nodes(dst, "fp")
    set_fire_arms(dst)
    ex = extras_of(dst)
    ex["weapon"] = NAME
    ex["panzerfaust"] = {"source": "weapon-models/panzerfaust.glb", "donor": FP_DONOR, "scale": SCALE}
    clips = ex.get("clips") or {}
    # No reload: the clips stay (an ammo box's new tube comes up with the
    # deploy), the weapon's own reload track goes with the rocket it moved.
    for clip in clips.values():
        clip.pop("weaponClip", None)
        clip.pop("weaponSpeed", None)
    ws = ex.get("weaponStats") or {}
    set_stats(ws)
    ex["weaponStats"] = ws
    out = vm / f"{FP_RIG}.fp.glb"
    write_glb(out, dst, dst_bin)
    index = load(vm / "index.json")
    if FP_RIG not in index["rigs"]:
        index["rigs"].append(FP_RIG)
    for key, pair in list(index["pairs"].items()):
        if key.endswith(f"__{DONOR}") and pair.get("rig") == FP_DONOR:
            index["pairs"][key[:-len(DONOR)] + NAME] = {**copy.deepcopy(pair), "rig": FP_RIG}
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
        set_stats(ex["weapon"])
    ex["attribution"] = copy.deepcopy(src.get("asset", {}).get("extras", {}))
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
        graft_doc(dst, dst_bin, src, src_bin, tree, "../../", FIX_POSE)
        hold_nodes(dst, "pose")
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


#: Whose fire sound it makes: the Panzerschreck's (asked for on 2026-12-14,
#: "just use the axis bazooka sound"). The engine keys a weapon's sounds by
#: its template name (`models/sounds/weapons.json`), so a new name is silent
#: until it has an entry.
SOUND_DONOR = "Panzershreck"


def graft_sound(tree: Path) -> list[Path]:
    written = []
    for path in [tree / "models" / "sounds" / "weapons.json",
                 *sorted((tree / "models" / "mods").glob("*/sounds/weapons.json"))]:
        manifest = load(path)
        if SOUND_DONOR not in manifest.get("weapons", {}):
            continue
        manifest["weapons"][NAME] = copy.deepcopy(manifest["weapons"][SOUND_DONOR])
        save(path, manifest)
        written.append(path)
    return written


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--tree", type=Path, default=HERE / "viewer-4x")
    args = ap.parse_args()
    tree = args.tree.resolve()
    src, src_bin = read_glb(SOURCE)
    for out in [graft_3p(tree, src, bytes(src_bin)), graft_fp(tree, src, bytes(src_bin)),
                *graft_poses(tree, src, bytes(src_bin)), *graft_sound(tree)]:
        print("wrote", out.relative_to(tree), out.stat().st_size)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
