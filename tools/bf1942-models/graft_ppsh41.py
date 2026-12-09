#!/usr/bin/env python3
"""Build the owner's PPSh-41 (`PPSh41`) into a viewer tree.

    python3 graft_ppsh41.py                    # the 4x tree, viewer-4x
    python3 graft_ppsh41.py --tree ./viewer

The owner, 2026-11-29: a PPSh-41 to stand in for the MP18 the Soviet kits
carry in vanilla BF1942 (features/ppsh41). The source is
`weapon-models/ppsh41.glb` (`PPSh41_refined_v6.glb`), modelled in the MP18's
own weapon frame (barrel down -z, up +y, metres) and with the MP18's node
names: `Mp18Complex` (the body), `Mp18Mag` (the drum, detachable),
`Mp18Plupp` (the bolt handle), `Mp18Trigger`, the flash bundle
`e_MuzzThomp` at the muzzle and the shell bundle `e_shell9mm` at the port,
plus `REF_*` empties (ADS eye, front post, rear notch, both hands, magazine
socket, shell ejection, bolt and trigger pivots).

So the gun takes the MP18's place in the MP18's own files, part for part:

1. `models/PPSh41.glb`, the third-person weapon (drops, pickups, the pose
   recipes), from `Mp18.glb`.
2. `models/viewmodels/BritishSoldier__PPSh41.fp.glb`, the first-person rig,
   from the Thompson's (`BritishSoldier__Thompson`: its arms, clips and
   camera; the owner: "probably use like thompson or stg 44 arms instead",
   its magazine comes out downwards as the drum does), paired to every
   soldier the Thompson's rig is paired to and to the Russian, with his
   sleeves and skin. The gun's numbers are the MP18's under `STATS`.
3. `models/poses/<Soldier>__PPSh41.pose.glb` for the Russian soldier, from
   its MP18 pose; the gait clips are the MP18's (`gaits.json`).

In each, the donor's meshes give way to the owner's at the owner's places
(`MP18`, `THOMPSON`). The first-person clips move the Thompson's magazine;
its tracks are kept as motions (each key's change from the magazine's rest)
and put on the drum at its own rest. The drum also drops 5 cm out of its
socket as the magazine leaves (`DRUM_DROP`), so it clears the receiver.

Also: the weapon's numbers (`STATS`, `FIRE_ARMS`), its sound entry (the
MP18's samples) in `models/sounds/weapons.json`, the index and pair entries,
and the gait map. Idempotent (it starts from the MP18's files each time);
re-run it after the viewmodel, pose or sound extractors rewrite their files,
then run `optimise_mesh.py` over what it wrote.
"""

from __future__ import annotations

import argparse
import copy
import io
import json
import math
import struct
from pathlib import Path

from PIL import Image

from bf42.glbopt import TextureStore, _rgba_key
from graft_ads_glb import accessor_bytes, append_accessor, extras_of, read_glb, write_glb
from graft_mg42 import load, node_named, save

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "weapon-models" / "ppsh41.glb"

NAME = "PPSh41"
FP_DONOR = "BritishSoldier__Thompson"
FP_RIG = f"BritishSoldier__{NAME}"
#: The MP18's rig, for the gun's own numbers over the Thompson's.
FP_STATS = "GermanSoldier__MP18"
#: The Russian's pair (the Thompson's rig has none): his sleeves and skin.
RUSSIAN_PAIR = {"textures": {"texture/britt1_sleeve_T.dds": "texture/Ryss1_sleeve_T.dds"},
                "skin": "soldiers/RussianSoldier.skin.glb"}
POSE_SOLDIERS = ("RussianSoldier",)

#: The owner's parts (named for the MP18's).
PARTS = ("Mp18Mag", "Mp18Plupp", "Mp18Trigger")

#: Each donor gun: the names it goes by (each becomes `PPSh41`), its body
#: node, which of its part nodes each owner's part takes (an owner's part
#: with none is added as a new child of the body), its part nodes that lose
#: their mesh, and where the owner's MP18 frame sits in its frame (m).
#:
#: The MP18's files (third person, the Russian's pose): part for part.
MP18 = {"names": ("Mp18", "MP18"), "complex": "Mp18Complex",
        "parts": {p: p for p in PARTS}, "drop": (), "offset": (0.0, 0.0, 0.0)}
#: The first person (the owner, 2026-11-29: "probably use like thompson or
#: stg 44 arms instead ... the magazine reload is downwards, while the mp18
#: is sideways which would be wrong"): the Thompson's rig, whose left hand
#: works under the gun and whose magazine comes out downwards. Its magazine
#: track carries the drum; its cocking knob (`ThompsonFlerp`) loses its mesh
#: and the PPSh's bolt handle and trigger stand still. `offset` puts the
#: right palm on the PPSh's trigger (z 0.127) and keeps the gun in the near
#: pass's narrow view (`fov1p` 0.47 rad): set in the page, 2026-11-29. Any
#: lower or further forward and the gun leaves the bottom of the frame.
THOMPSON = {"names": ("Thompson",), "complex": "ThompsonComplex",
            "parts": {"Mp18Mag": "ThompsonMagasin"}, "drop": ("ThompsonFlerp",),
            "offset": (0.0, -0.01, -0.07)}
#: Third person (the Russian's pose files: the bots, his own body in the
#: chase view, the Kit Inspector): held as the M1 Carbine is held, on the
#: StG 44's clips with their own hands (2026-12-08, after four passes that
#: rewrote every finger of the Thompson's hold by hand and broke the low-poly
#: hands). The pose keeps the Russian's body and the MP18's file, takes the
#: StG 44's three hold clips (`stand`, `crouch`, `lie`) and its grip, and the
#: gun is moved in that grip so its trigger blade (centre (0, -0.005, 0.126))
#: lands where the carbine's (0, 0, 0.067) does. The hands are then the
#: carbine's: the same `holdShift` and right-hand nudge (`graft_m1carbine.py`).
POSE_HOLD_DONOR = "Sg44"
MP18_POSE = {**MP18, "offset": (0.0, 0.005, -0.059)}
#: Where the left palm holds the gun (`ppsh-hold.js`), in the owner's frame:
#: under the front of the barrel jacket, where the Thompson's own hand sits
#: about 7 cm too low. The owner's `REF_Left_hand` is on the drum, which hangs
#: below the frame at the hip: a hand there cannot be seen (tried,
#: 2026-11-29). Kept in the notes and in the body's `ppsh41Refs`.
LEFT_HOLD = (0.0, 0.005, -0.15)
#: The third person's hands: the M1 Carbine's (`graft_m1carbine.py`
#: `HOLD_SHIFT_3P`, `RIGHT_GRIP_3P`), on the same StG 44 clips.
#: The left hand, tuned in the hand tuner (2026-12-08): the clip's palm
#: moved 4.5 cm forward and 3.3 cm down, onto the drum's front under the
#: jacket, the hand turned 43 degrees about the gun's x, and its fingers.
HOLD_SHIFT_3P = [0.003, -0.033, -0.045]
LEFT_TURN_3P = [43.0, 0.0, 0.0]
LEFT_FINGERS_3P = {
    "Bip01 L Finger0": [-0.5957, 0.1484, 0.2956, 0.732],
    "Bip01 L Finger01": [0, 0, -0.2079, 0.9782],
    "Bip01 L Finger02": [0, 0, 0.2036, 0.979],
    "Bip01 L Finger1": [-0.0171, -0.0974, 0.6531, 0.7508],
    "Bip01 L Finger11": [0, 0, 0.2164, 0.9763],
    "Bip01 L Finger12": [0, 0, 0.3786, 0.9255],
    "Bip01 L Finger2": [0.0156, 0.0152, 0.7282, 0.685],
    "Bip01 L Finger21": [0, 0, 0.2588, 0.9659],
    "Bip01 L Finger22": [0, 0, 0.2923, 0.9563],
    "Bip01 L Finger3": [-0.0538, -0.0571, 0.6799, 0.7291],
    "Bip01 L Finger31": [0, 0, 0.3132, 0.9497],
    "Bip01 L Finger32": [0, 0, 0.2079, 0.9781],
    "Bip01 L Finger4": [-0.1506, -0.0318, 0.515, 0.8433],
    "Bip01 L Finger41": [0, 0, 0.3256, 0.9455],
    "Bip01 L Finger42": [0, 0, 0.4462, 0.8949]
}
#: The right hand, tuned in the Kit Inspector's hand tuner (`?handtune=1`,
#: 2026-12-08) from the carbine's: 1.8 cm lower on the wrist, the elbow
#: swung down and back, the fingers re-curled round the wood. The index
#: finger's lift is in its `Finger1` turn, so no separate `index`.
RIGHT_GRIP_3P = {"gripShift": [0.002, 0.01, -0.003], "gripTurn": [-12, 0, 0], "elbow": [0.19, -0.3, 0.3], "fingers": {
    "Bip01 R Finger0": [0.4494, 0.1042, 0.3751, 0.804],
    "Bip01 R Finger01": [0, 0, -0.2923, 0.9563],
    "Bip01 R Finger02": [0, 0, -0.3007, 0.9537],
    "Bip01 R Finger1": [-0.0312, -0.0077, 0.1056, 0.9939],
    "Bip01 R Finger11": [0, 0, 0.2419, 0.9703],
    "Bip01 R Finger12": [0, 0, 0.4694, 0.883],
    "Bip01 R Finger2": [-0.0068, 0.1389, 0.7408, 0.6572],
    "Bip01 R Finger21": [0, 0, 0.6528, 0.7576],
    "Bip01 R Finger22": [0, 0, 0.5225, 0.8526],
    "Bip01 R Finger3": [0.0317, 0.1036, 0.7732, 0.6249],
    "Bip01 R Finger31": [0, 0, 0.6293, 0.7772],
    "Bip01 R Finger32": [0, 0, 0.4344, 0.9007],
    "Bip01 R Finger4": [0.1133, 0.096, 0.8037, 0.5763],
    "Bip01 R Finger41": [0, 0, 0.5113, 0.8594],
    "Bip01 R Finger42": [0, 0, 0.5878, 0.809]}}
#: How far the drum drops out of its socket (grip frame, m) once the MP18's
#: magazine has moved `DRUM_DROP_OVER` m from its seat: down and a little
#: forward, the way a PPSh drum comes off.
DRUM_DROP = (0.0, -0.05, -0.01)
DRUM_DROP_OVER = 0.03

#: The gun's numbers over the MP18's (`weaponStats`, and the `fireArms` block
#: on the weapon node). INVENTION, from the real gun where the engine allows:
#:  - rate: 15 a second, 900 a minute. The page fires on a 30 Hz tick
#:    (`fire-timer.js`): 15 to 29 all give a round every second tick, 30 gives
#:    1800, so 900 is the nearest to the real 900-1000;
#:  - the 71-round drum (the owner's model carries a drum, not the 35-round
#:    box), three in all, the loaded one and two spare: 213 rounds, the
#:    MP18's 160 (32 x 5) and a bit;
#:  - the Thompson's reload time, 4.8 s (its first-person clip, 4.76 s, is
#:    the one that plays);
#:  - the MP18's round (`Mp40Projectile`, its damage row); the flight is
#:    `ballistics.js`'s `ppsh` row, 488 m/s, the 7.62x25 Tokarev;
#:  - a lighter kick a round than the MP18's and less spread added a round,
#:    as it fires 15 where the MP18 fires 9.
STATS = {
    "roundOfFire": 15.0,
    "magazine": {"size": 71, "magazines": 3, "type": 0, "reloadTime": 4.8},
    "deviation": {"min": 0.45, "fire": [2.2, 0.25, 0.06], "mod": [1.2, 1.05, 0.9],
                  "turn": [0.0, 0.0, 0.0, 0.0], "speed": [0.8, 0.2, 0.2, 0.1],
                  "misc": [2.5, 2.5, 0.1]},
    "recoil": {"up": [0.15, 0.19], "leftRight": [-0.12, 0.12], "hasForce": True, "goBack": True},
}
FIRE_ARMS = {"roundOfFire": 15.0, "magSize": 71, "numOfMag": 3, "reloadTime": 4.8}
#: The first-person rig, hands and gun together, moved up from the MP18's
#: (`view.center1pHands`, m): the MP18's clips carry the gun low, its
#: magazine and the left hand on it out to the side in view; the PPSh's drum,
#: and the hand on it, hang under the gun, below the frame's edge.
VIEW_SHIFT = [0.0, 0.0, 0.0]


# -- small maths ----------------------------------------------------------------


def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw,
            aw * bw - ax * bx - ay * by - az * bz)


def qconj(q):
    return (-q[0], -q[1], -q[2], q[3])


def qnorm(q):
    n = math.sqrt(sum(c * c for c in q)) or 1.0
    return tuple(c / n for c in q)


# -- copying the owner's meshes ---------------------------------------------------


class Importer:
    """Copies meshes (with their materials, textures, samplers and images)
    from the owner's glb into one target glb, each source item once."""

    def __init__(self, src, src_bin, dst, dst_bin, store=None, up="../"):
        self.src, self.src_bin, self.dst, self.dst_bin = src, src_bin, dst, dst_bin
        #: The tree's shared texture store and the way up to it from the
        #: written glb's folder: the owner's images go there as lossless WebP
        #: (`bf42/glbopt.py`), as `optimise_mesh.py` would put them, which it
        #: cannot do itself in a file whose other textures are already there.
        self.store, self.up = store, up
        self.maps = {k: {} for k in ("mesh", "material", "texture", "image", "sampler")}
        for key in ("meshes", "materials", "textures", "images", "samplers", "accessors", "bufferViews"):
            dst.setdefault(key, [])

    def _blob(self, payload: bytes) -> int:
        while len(self.dst_bin) % 4:
            self.dst_bin.append(0)
        self.dst["bufferViews"].append({"buffer": 0, "byteOffset": len(self.dst_bin), "byteLength": len(payload)})
        self.dst_bin.extend(payload)
        return len(self.dst["bufferViews"]) - 1

    def image(self, i):
        if i not in self.maps["image"]:
            img = self.src["images"][i]
            view = self.src["bufferViews"][img["bufferView"]]
            start = view.get("byteOffset", 0)
            payload = bytes(self.src_bin[start:start + view["byteLength"]])
            if self.store is not None:
                decoded = Image.open(io.BytesIO(payload))
                decoded.load()
                rgba, key = _rgba_key(decoded)
                _, written = self.store.put(rgba, key)
                if not written:
                    self.store.check(key, rgba)
                self.dst["images"].append({"uri": self.up + "textures/" + self.store.relative(key),
                                           "mimeType": "image/webp", "name": img.get("name", "")})
            else:
                self.dst["images"].append({"bufferView": self._blob(payload), "mimeType": img["mimeType"],
                                           "name": img.get("name", "")})
            self.maps["image"][i] = len(self.dst["images"]) - 1
        return self.maps["image"][i]

    def sampler(self, i):
        if i not in self.maps["sampler"]:
            self.dst["samplers"].append(copy.deepcopy(self.src["samplers"][i]))
            self.maps["sampler"][i] = len(self.dst["samplers"]) - 1
        return self.maps["sampler"][i]

    def texture(self, i):
        if i not in self.maps["texture"]:
            tex = copy.deepcopy(self.src["textures"][i])
            webp = tex.get("extensions", {}).get("EXT_texture_webp")
            if webp:
                webp["source"] = self.image(webp["source"])
            if "source" in tex:
                tex["source"] = self.image(tex["source"])
                if self.store is not None:
                    tex.setdefault("extensions", {})["EXT_texture_webp"] = {"source": tex.pop("source")}
            if "sampler" in tex:
                tex["sampler"] = self.sampler(tex["sampler"])
            self.dst["textures"].append(tex)
            self.maps["texture"][i] = len(self.dst["textures"]) - 1
        return self.maps["texture"][i]

    def material(self, i):
        if i not in self.maps["material"]:
            mat = copy.deepcopy(self.src["materials"][i])
            pbr = mat.get("pbrMetallicRoughness", {})
            for slot in ("baseColorTexture", "metallicRoughnessTexture"):
                if slot in pbr:
                    pbr[slot]["index"] = self.texture(pbr[slot]["index"])
            for slot in ("normalTexture", "occlusionTexture"):
                if slot in mat:
                    mat[slot]["index"] = self.texture(mat[slot]["index"])
            # The game's own gun metal takes the level's envmap (`mp18_main_m1`).
            mat["extras"] = {"envmap": True}
            mat.pop("extensions", None)
            # The names carry `|` and a dash; the page's tables key on plain ones.
            mat["name"] = "ppsh41_" + "".join(c if c.isalnum() else "_" for c in mat.get("name", "")).strip("_").lower()
            self.dst["materials"].append(mat)
            self.maps["material"][i] = len(self.dst["materials"]) - 1
        return self.maps["material"][i]

    def mesh(self, i):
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
            # `mp18_main_m1` -> `ppsh41_main_m1`: not the MP18's mesh by name.
            self.dst["meshes"].append({"name": src.get("name", "").replace("mp18", "ppsh41"), "primitives": prims})
            self.maps["mesh"][i] = len(self.dst["meshes"]) - 1
        return self.maps["mesh"][i]


def owner_parts(src: dict) -> dict:
    """The owner's body and part nodes, the bundles and the reference empties."""
    out = {}
    for name in ("Mp18Complex", *PARTS, "e_MuzzThomp", "e_shell9mm"):
        i = node_named(src, name)
        if i is None:
            raise SystemExit(f"{SOURCE}: no {name} node")
        out[name] = src["nodes"][i]
    out["refs"] = {n["name"][4:]: n.get("translation", [0, 0, 0]) for n in src["nodes"]
                   if n.get("name", "").startswith("REF_")}
    return out


# -- the first-person clips ---------------------------------------------------------


def _floats(doc, binary, index):
    acc = doc["accessors"][index]
    n = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[acc["type"]]
    raw = accessor_bytes(doc, binary, index)
    return [struct.unpack_from(f"<{n}f", raw, k * 4 * n) for k in range(acc["count"])], n


def retarget_tracks(doc: dict, binary: bytearray, rests: dict, owner: dict, drum: str) -> int:
    """Every clip's track on an MP18 part, as a motion on the PPSh's part:
    `new = owner_rest + (key - mp18_rest)` for places, `new = (key *
    mp18_rest^-1) * owner_rest` for turns, each written as a new accessor (a
    track may be shared between clips). The drum also drops out of its
    socket as the MP18's magazine leaves its seat (`DRUM_DROP`). Returns the
    number of tracks rewritten."""
    done = {}
    count = 0
    for anim in doc.get("animations", []):
        # The magazine's places in this clip, for the drum's drop on its turns too.
        for ch in anim["channels"]:
            node = doc["nodes"][ch["target"]["node"]]
            name = node.get("name")
            if name not in rests:
                continue
            path = ch["target"]["path"]
            if path not in ("translation", "rotation"):
                continue
            sampler = anim["samplers"][ch["sampler"]]
            key = (sampler["output"], name, path)
            if key in done:
                sampler["output"] = done[key]
                continue
            values, n = _floats(doc, binary, sampler["output"])
            rest_t, rest_r = rests[name]
            own = owner[name]
            own_t = own.get("translation", [0.0, 0.0, 0.0])
            own_r = own.get("rotation", [0.0, 0.0, 0.0, 1.0])
            out = []
            for v in values:
                if path == "translation":
                    d = [v[k] - rest_t[k] for k in range(3)]
                    w = [own_t[k] + d[k] for k in range(3)]
                    if name == drum:
                        s = min(1.0, math.sqrt(sum(c * c for c in d)) / DRUM_DROP_OVER)
                        w = [w[k] + s * DRUM_DROP[k] for k in range(3)]
                    out.append(tuple(w))
                else:
                    out.append(qnorm(qmul(qmul(v, qconj(rest_r)), own_r)))
            payload = b"".join(struct.pack(f"<{n}f", *o) for o in out)
            src = dict(doc["accessors"][sampler["output"]])
            src["min"] = [min(o[k] for o in out) for k in range(n)]
            src["max"] = [max(o[k] for o in out) for k in range(n)]
            new = append_accessor(doc, binary, src, payload, None)
            done[key] = new
            sampler["output"] = new
            count += 1
    return count


# -- one donor file -------------------------------------------------------------------


def rename(value, names=MP18["names"]):
    """Every MP18 name in names and extras becomes `PPSh41`, except an
    upper-body state (`Ub_StandAimMp18`, the gait clips stay the MP18's) and
    the bone file (`animations/Mp18.ske`: the parts are the MP18's bones)."""
    if isinstance(value, str):
        for d in names:
            value = value.replace(d, NAME)
        return value
    if isinstance(value, list):
        return [rename(v, names) for v in value]
    if isinstance(value, dict):
        return {k: (v if k in ("state", "skeleton") else rename(v, names)) for k, v in value.items()}
    return value


def graft_doc(dst: dict, dst_bin: bytearray, src: dict, src_bin: bytes, tree: Path, up: str,
              donor: dict = MP18) -> int:
    """The donor's gun in `dst` (`MP18`, `THOMPSON`) becomes the PPSh-41.
    Returns the number of clip tracks moved onto the PPSh's parts."""
    if node_named(dst, f"{NAME}Complex") is not None:
        raise SystemExit("already grafted")
    complex_i = node_named(dst, donor["complex"])
    if complex_i is None:
        raise SystemExit(f"no {donor['complex']} node")
    owner = owner_parts(src)
    offset = donor["offset"]
    imp = Importer(src, src_bin, dst, dst_bin, TextureStore(tree), up)
    complex_node = dst["nodes"][complex_i]
    complex_node["mesh"] = imp.mesh(owner["Mp18Complex"]["mesh"])
    if any(offset):
        complex_node["translation"] = list(offset)
    complex_node.setdefault("children", [])
    for name in donor["drop"]:
        i = node_named(dst, name)
        if i is not None:
            dst["nodes"][i].pop("mesh", None)
    rests, owner_of, placed = {}, {}, {}
    for part in PARTS:
        target = donor["parts"].get(part)
        if target is None:
            dst["nodes"].append({"name": part})
            complex_node["children"].append(len(dst["nodes"]) - 1)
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
        placed[part] = node
    drum = donor["parts"].get("Mp18Mag")
    moved = retarget_tracks(dst, dst_bin, rests, owner_of, drum) if dst.get("animations") else 0
    # The left hand's place (`LEFT_HOLD`, `ppsh-hold.js`), on the body.
    dst["nodes"].append({"name": f"{NAME} left hand", "translation": list(LEFT_HOLD),
                         "extras": {"ppshHold": "leftHand"}})
    complex_node["children"].append(len(dst["nodes"]) - 1)
    # The flash and the shell, to the owner's muzzle and port (beside the
    # body, so the body's offset is added).
    for name in ("e_MuzzThomp", "e_shell9mm"):
        i = node_named(dst, name)
        if i is not None:
            at = owner[name].get("translation", [0.0, 0.0, 0.0])
            dst["nodes"][i]["translation"] = [at[k] + offset[k] for k in range(3)]
    # The owner's reference points ride with the gun (the ADS tuner, notes).
    complex_node.setdefault("extras", {})["ppsh41Refs"] = owner["refs"]
    complex_node["extras"]["geometry"] = NAME
    for n in dst["nodes"]:
        if "name" in n:
            n["name"] = rename(n["name"], donor["names"])
            # The owner's parts are named for the MP18's.
            n["name"] = rename(n["name"])
        if "extras" in n:
            n["extras"] = rename(n["extras"], donor["names"])
    return moved


def fire_arms_of(doc: dict) -> dict | None:
    for n in doc["nodes"]:
        fa = n.get("extras", {}).get("fireArms")
        if isinstance(fa, dict):
            return fa
    return None


def set_fire_arms(doc: dict, base: dict | None) -> None:
    """Every weapon node's `fireArms`: the MP18's (`base`, its round and its
    projectile) under `FIRE_ARMS`."""
    for n in doc["nodes"]:
        fa = n.get("extras", {}).get("fireArms")
        if isinstance(fa, dict):
            if base is not None and fa is not base:
                fa.clear()
                fa.update(copy.deepcopy(base))
            fa.update(FIRE_ARMS)


def graft_fp(tree: Path, src: dict, src_bin: bytes) -> Path:
    vm = tree / "models" / "viewmodels"
    stats_doc, _ = read_glb(vm / f"{FP_STATS}.fp.glb")
    dst, dst_bin = read_glb(vm / f"{FP_DONOR}.fp.glb")
    moved = graft_doc(dst, dst_bin, src, src_bin, tree, "../../", THOMPSON)
    if moved < 2:
        raise SystemExit(f"{FP_DONOR}: only {moved} magazine tracks found")
    set_fire_arms(dst, fire_arms_of(stats_doc))
    ex = extras_of(dst)
    ex["weapon"] = NAME
    ex["ppsh41"] = {"source": "weapon-models/ppsh41.glb", "donor": FP_DONOR, "tracks": moved,
                    "offset": list(THOMPSON["offset"])}
    for clip in (ex.get("clips") or {}).values():
        # The Thompson's weapon clip names its own magazine's path; the tracks
        # in the file are what play, and they are the PPSh's now.
        clip.pop("weaponClip", None)
        clip.pop("weaponSpeed", None)
    # The MP18's numbers (its round, sound, cross, ammo bar) under `STATS`;
    # the Thompson's camera and zoom places, which go with its arms.
    own = ex.get("weaponStats") or {}
    ws = copy.deepcopy(extras_of(stats_doc).get("weaponStats") or {})
    for key in ("view", "zoom"):
        if key in own:
            ws[key] = own[key]
    ws.update(copy.deepcopy(STATS))
    ex["weaponStats"] = ws
    view = ex.get("view") or {}
    if isinstance(view.get("center1pHands"), list):
        view["center1pHands"] = [round(a + b, 4) for a, b in zip(view["center1pHands"], VIEW_SHIFT)]
    out = vm / f"{FP_RIG}.fp.glb"
    write_glb(out, dst, dst_bin)
    index = load(vm / "index.json")
    # An earlier build's rig and pairs (the MP18's rig, 2026-11-29) go.
    index["rigs"] = [r for r in index["rigs"] if not r.endswith(f"__{NAME}") or r == FP_RIG]
    index["pairs"] = {k: v for k, v in index["pairs"].items() if not k.endswith(f"__{NAME}")}
    if FP_RIG not in index["rigs"]:
        index["rigs"].append(FP_RIG)
    for key, pair in list(index["pairs"].items()):
        if key.endswith("__Thompson") and pair.get("rig") == FP_DONOR:
            index["pairs"][key[:-len("Thompson")] + NAME] = {**copy.deepcopy(pair), "rig": FP_RIG}
    index["pairs"][f"RussianSoldier__{NAME}"] = {"rig": FP_RIG, **copy.deepcopy(RUSSIAN_PAIR)}
    save(vm / "index.json", index)
    return out


def graft_3p(tree: Path, src: dict, src_bin: bytes) -> Path:
    models = tree / "models"
    dst, dst_bin = read_glb(models / "Mp18.glb")
    graft_doc(dst, dst_bin, src, src_bin, tree, "../")
    set_fire_arms(dst, None)
    # The bots read the gun's numbers off this file's own `weapon` block
    # (`bot-barrels.js` `botWeaponData`): the rate and the drum, not the MP18's.
    ex = extras_of(dst)
    if isinstance(ex.get("weapon"), dict):
        ex["weapon"].update(copy.deepcopy(STATS))
    if isinstance(ex.get("fireArms"), dict):
        ex["fireArms"].update(FIRE_ARMS)
    out = models / f"{NAME}.glb"
    write_glb(out, dst, dst_bin)
    return out


def donor_hold(dst: dict, dst_bin: bytearray, poses: Path, soldier: str) -> int:
    """The StG 44's hold on `dst` (a pose file of the MP18): its clips'
    tracks over the MP18's, track for track by bone and path, and its grip
    node's place in the right hand over the MP18's. Returns the tracks moved."""
    src, src_bin = read_glb(poses / f"{soldier}__{POSE_HOLD_DONOR}.pose.glb")
    names = lambda doc: [n.get("name") for n in doc["nodes"]]
    src_names, dst_names = names(src), names(dst)
    moved = 0
    for anim in dst.get("animations", []):
        other = next((a for a in src.get("animations", []) if a.get("name") == anim.get("name")), None)
        if other is None:
            continue
        by_target = {(src_names[c["target"]["node"]], c["target"]["path"]): other["samplers"][c["sampler"]]
                     for c in other["channels"]}
        for ch in anim["channels"]:
            key = (dst_names[ch["target"]["node"]], ch["target"]["path"])
            got = by_target.get(key)
            if got is None:
                continue
            sampler = anim["samplers"][ch["sampler"]]
            # A sampler of its own (the MP18's may be shared between channels).
            anim["samplers"].append({
                "input": append_accessor(dst, dst_bin, src["accessors"][got["input"]],
                                         accessor_bytes(src, src_bin, got["input"]), None),
                "output": append_accessor(dst, dst_bin, src["accessors"][got["output"]],
                                          accessor_bytes(src, src_bin, got["output"]), None),
                "interpolation": got.get("interpolation", sampler.get("interpolation", "LINEAR")),
            })
            ch["sampler"] = len(anim["samplers"]) - 1
            moved += 1
    grip_src = src["nodes"][node_named(src, f"{POSE_HOLD_DONOR} grip")]
    grip_dst = dst["nodes"][node_named(dst, "Mp18 grip")]
    for key in ("translation", "rotation"):
        if key in grip_src:
            grip_dst[key] = list(grip_src[key])
    # The walk and run too: the Kit Inspector plays the gaits the pose file
    # names (`gaitAssets`), and these still named the MP18's, which carry the
    # gun pointed down at the hip. The game takes them from `gaits.json`
    # `weaponGrip`, set to the StG 44's below.
    ex, ex_src = extras_of(dst), extras_of(src)
    for key in ("gaitAssets", "gaits", "upperClip", "weaponAttach", "weaponTemplate"):
        if key in ex_src:
            ex[key] = copy.deepcopy(ex_src[key])
    ex["weapon"] = NAME
    return moved


def pose_hands(dst: dict) -> None:
    """The carbine's hand holds on a pose file (`ppsh-hold.js`)."""
    body = node_named(dst, f"{NAME}Complex")
    left = dst["nodes"][node_named(dst, f"{NAME} left hand")]
    left.pop("translation", None)
    left["extras"].update({"holdShift": list(HOLD_SHIFT_3P), "handTurn": list(LEFT_TURN_3P),
                           "fingers": copy.deepcopy(LEFT_FINGERS_3P)})
    dst["nodes"].append({"name": f"{NAME} right hand",
                         "extras": {"ppshHold": "rightHand", **copy.deepcopy(RIGHT_GRIP_3P)}})
    dst["nodes"][body].setdefault("children", []).append(len(dst["nodes"]) - 1)


def graft_poses(tree: Path, src: dict, src_bin: bytes) -> list[Path]:
    poses = tree / "models" / "poses"
    written = []
    index = load(poses / "index.json")
    for soldier in POSE_SOLDIERS:
        donor = poses / f"{soldier}__Mp18.pose.glb"
        if not donor.exists():
            continue
        dst, dst_bin = read_glb(donor)
        moved = donor_hold(dst, dst_bin, poses, soldier)
        if not moved:
            raise SystemExit(f"{POSE_HOLD_DONOR}: no hold tracks for {soldier}")
        graft_doc(dst, dst_bin, src, src_bin, tree, "../../", MP18_POSE)
        pose_hands(dst)
        set_fire_arms(dst, None)
        out = poses / f"{soldier}__{NAME}.pose.glb"
        write_glb(out, dst, dst_bin)
        written.append(out)
        if f"{soldier}__{NAME}" not in index["glb"]:
            index["glb"].append(f"{soldier}__{NAME}")
    save(poses / "index.json", index)
    gaits_path = poses / "gaits" / "gaits.json"
    gaits = load(gaits_path)
    # Walking and running carry it as the StG 44 is carried (its hold).
    grips = gaits.setdefault("weaponGrip", {})
    grips[NAME] = grips.get(POSE_HOLD_DONOR, POSE_HOLD_DONOR)
    save(gaits_path, gaits)
    return written


def graft_sound(tree: Path) -> None:
    """The MP18's samples for the PPSh-41: the same 9 mm-class report, each
    round its own one-shot, so the faster rate stacks them closer."""
    sounds = tree / "models" / "sounds"
    manifest = load(sounds / "weapons.json")
    if "Mp18" not in manifest["weapons"]:
        print("no Mp18 sound entry: the weapon keeps no sound entry")
        return
    manifest["weapons"][NAME] = copy.deepcopy(manifest["weapons"]["Mp18"])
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
