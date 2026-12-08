#!/usr/bin/env python3
"""Bake the owner's FPS test yard into a viewer tree as a playable level.

    python3 bake_test_yard.py                    # the 4x tree, viewer-4x
    python3 bake_test_yard.py --tree ./viewer

The owner, 2026-11-29: a test yard built in Blender (`test-yard/`, copied from
the owner's `test-base` folder): a 1.3 x 2.5 km site with an FPS course (curbs,
stairs, slopes, cover, crawl tunnels, a two-storey building, jump gaps, beams,
an empty pool), a shooting range out to 2 km, a tank proving ground and an
airfield. Its render glb, its separate static collision glb, and marker nodes
for spawns, firing points and aircraft parking (features/test-yard).

BF1942 levels come out of the game's archives through the exporter; this one
is not in any archive, so the bake writes the level's two files directly, in
the exporter's own shapes:

- `maps/testyard/scene.glb`: the owner's meshes (`testyard_m1`); the owner's
  collision mesh as the level's static collision (`testyard_hardsurface`, a
  name the drivable-deck rule takes, so tanks ride its ramps and ridges as on
  a bridge); four vehicles, the two flag bases and their cloths, and the sky,
  copied out of Kursk's bake (Germans against Soviets: a Panzer IV, a T-34, a
  Bf 109 and a Yak-9).
- `maps/testyard/scene.json`: Kursk's level report with this level's own
  world, view, flags, spawns, vehicle pads, tickets and bot areas.
- `maps/testyard/terrain/heightmap.png`: a ground lattice under every surface
  of the collision mesh (the lowest surface at each point less 0.1 m), so the
  pool keeps its depth and the yard's own floors are what is stood on.
- `maps/testyard/minimap/minimap.png`: the yard from above, shaded by height.

The yard is moved into the engine's world square (x 0..4096, z -4096..0,
heights 0 and up) by `OFFSET`. Not listed in `maps.json`: the page loads it
from `maps-test.json` when the URL names it (`map.html?map=TestYard`).
Re-run after the owner changes the yard, then `optimise_mesh.py` over the
scene (it writes the `.gz`).
"""

from __future__ import annotations

import argparse
import copy
import io
import json
import math
import shutil
import struct
from pathlib import Path

import numpy as np
from PIL import Image

from bf42.glbopt import TextureStore, _rgba_key
from graft_ads_glb import accessor_bytes, append_accessor, read_glb, write_glb

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "test-yard"
LEVEL = "TestYard"
DIR = "testyard"
DONOR = "kursk"

#: The owner's glTF frame (y up, forward -z, metres, ground top 0) into the
#: level's: x 100..1400, z -2600..-100, ground at 10 m.
OFFSET = (400.0, 10.0, -300.0)
WORLD = 4096.0
DIM = 1024
SPACING = WORLD / DIM
HEIGHT_UNITS = 153.6
#: The defence material of every collision face: 15, "Paved road" (concrete
#: footsteps, a road's friction).
MATERIAL = 15

#: The flags, in the owner's frame: name, display name, team (0 neutral),
#: capturable, radius, the points around it where soldiers spawn (x, z, yaw
#: degrees; BF1942 yaw, 0 facing -z here), and the Kursk flag it is drawn as.
FLAGS = [
    {"name": "SovietBase_Cpoint", "display": "Soviet base", "team": 2, "takeable": False,
     "at": (0.0, 44.0), "spawns": [(0.0, 24.0, 0), (-4.0, 30.0, 0), (4.0, 30.0, 0), (-8.0, 36.0, 0)],
     "from": "AlliesBase_2_Cpoint", "area": "RussianBase"},
    {"name": "AxisBase_Cpoint", "display": "German base", "team": 1, "takeable": False,
     "at": (96.0, -70.0), "spawns": [(60.0, -80.0, 0), (64.0, -74.0, 0), (70.0, -80.0, 0), (76.0, -74.0, 0)],
     "from": "AxisBase_1_Cpoint", "area": "GermanBase"},
    {"name": "Course_Cpoint", "display": "Test course", "team": 0, "takeable": True,
     "at": (-40.0, 0.0), "spawns": [(-44.0, 6.0, 90), (-44.0, -6.0, 90)],
     "from": "openbase_lumbermill_Cpoint", "area": "SawMill"},
    {"name": "SovietAirfield_Cpoint", "display": "Soviet airfield", "team": 2, "takeable": False,
     "at": (620.0, -205.0), "spawns": [(612.0, -200.0, 0), (628.0, -200.0, 0)],
     "from": "AlliesBase_2_Cpoint", "area": "RussianBase"},
    {"name": "AxisAirfield_Cpoint", "display": "German airfield", "team": 1, "takeable": False,
     "at": (510.0, -205.0), "spawns": [(502.0, -200.0, 0), (518.0, -200.0, 0)],
     "from": "AxisBase_1_Cpoint", "area": "GermanBase"},
]
#: The vehicles, in the owner's frame: Kursk's node by its spawner name and
#: template, where it stands (x, z, yaw degrees), its team and its flag.
VEHICLES = [
    {"template": "T34", "at": (24.0, 52.0, 0), "team": 2, "flag": "SovietBase_Cpoint"},
    {"template": "PanzerIV", "at": (96.0, -90.0, 0), "team": 1, "flag": "AxisBase_Cpoint"},
    {"template": "Yak9", "at": (725.0, -180.0, 0), "team": 2, "flag": "SovietAirfield_Cpoint"},
    {"template": "BF109", "at": (695.0, -180.0, 0), "team": 1, "flag": "AxisAirfield_Cpoint"},
]


def owner_to_world(x: float, y: float, z: float) -> list[float]:
    return [x + OFFSET[0], y + OFFSET[1], z + OFFSET[2]]


def yaw_quat(deg: float) -> list[float]:
    """A turn about +y by `deg` (BF1942's yaw is about the up axis)."""
    h = math.radians(deg) / 2
    return [0.0, math.sin(h), 0.0, math.cos(h)]


# -- the owner's collision mesh as triangles ----------------------------------------


def node_matrix(node: dict) -> np.ndarray:
    if "matrix" in node:
        return np.array(node["matrix"], dtype=float).reshape(4, 4).T
    t = node.get("translation", [0, 0, 0])
    x, y, z, w = node.get("rotation", [0, 0, 0, 1])
    s = node.get("scale", [1, 1, 1])
    r = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    m = np.eye(4)
    m[:3, :3] = r * np.array(s)
    m[:3, 3] = t
    return m


def collision_triangles(doc: dict, binary: bytes) -> np.ndarray:
    """Every triangle of the collision glb in the owner's frame, (n, 3, 3)."""
    out = []

    def walk(i, parent):
        node = doc["nodes"][i]
        m = parent @ node_matrix(node)
        if "mesh" in node:
            for p in doc["meshes"][node["mesh"]]["primitives"]:
                pos = np.frombuffer(accessor_bytes(doc, binary, p["attributes"]["POSITION"]), dtype="<f4").reshape(-1, 3)
                pos = (np.c_[pos, np.ones(len(pos))] @ m.T)[:, :3]
                if "indices" in p:
                    acc = doc["accessors"][p["indices"]]
                    dt = {5121: "<u1", 5123: "<u2", 5125: "<u4"}[acc["componentType"]]
                    idx = np.frombuffer(accessor_bytes(doc, binary, p["indices"]), dtype=dt).astype(np.int64)
                else:
                    idx = np.arange(len(pos))
                out.append(pos[idx.reshape(-1, 3)])
        for c in node.get("children", []):
            walk(c, m)

    for r in doc["scenes"][doc.get("scene", 0)]["nodes"]:
        walk(r, np.eye(4))
    return np.concatenate(out)


def raster_heights(tris: np.ndarray, xs: np.ndarray, zs: np.ndarray, pick: str) -> np.ndarray:
    """At each grid point (xs by zs, owner's frame), the lowest (`pick`
    'min') or highest ('max') surface of `tris` above or below it; NaN where
    none covers it."""
    if xs[1] < xs[0]:
        return raster_heights(tris, xs[::-1], zs, pick)[:, ::-1]
    if zs[1] < zs[0]:
        return raster_heights(tris, xs, zs[::-1], pick)[::-1, :]
    fill = np.inf if pick == "min" else -np.inf
    grid = np.full((len(zs), len(xs)), fill)
    x0, dx = xs[0], xs[1] - xs[0]
    z0, dz = zs[0], zs[1] - zs[0]
    for a, b, c in tris:
        ax, az, bx, bz, cx, cz = a[0], a[2], b[0], b[2], c[0], c[2]
        det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz)
        if abs(det) < 1e-9:
            continue  # a wall: no area from above
        lo_x, hi_x = min(ax, bx, cx), max(ax, bx, cx)
        lo_z, hi_z = min(az, bz, cz), max(az, bz, cz)
        i0 = max(0, int(math.ceil((lo_x - x0) / dx)))
        i1 = min(len(xs) - 1, int(math.floor((hi_x - x0) / dx)))
        j0 = max(0, int(math.ceil((lo_z - z0) / dz)))
        j1 = min(len(zs) - 1, int(math.floor((hi_z - z0) / dz)))
        if i0 > i1 or j0 > j1:
            continue
        px = xs[i0:i1 + 1][None, :]
        pz = zs[j0:j1 + 1][:, None]
        l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / det
        l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / det
        l3 = 1 - l1 - l2
        inside = (l1 >= -1e-6) & (l2 >= -1e-6) & (l3 >= -1e-6)
        if not inside.any():
            continue
        h = l1 * a[1] + l2 * b[1] + l3 * c[1]
        view = grid[j0:j1 + 1, i0:i1 + 1]
        if pick == "min":
            np.minimum(view, np.where(inside, h, np.inf), out=view)
        else:
            np.maximum(view, np.where(inside, h, -np.inf), out=view)
    grid[~np.isfinite(grid)] = np.nan
    return grid


def ground_at(tris: np.ndarray, x: float, z: float, below: float = 4.0) -> float:
    """The highest surface at (x, z) under `below` m (owner's frame): where a
    soldier or a vehicle stands, not a roof."""
    best = None
    for a, b, c in tris:
        ax, az, bx, bz, cx, cz = a[0], a[2], b[0], b[2], c[0], c[2]
        det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz)
        if abs(det) < 1e-9:
            continue
        l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det
        l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det
        l3 = 1 - l1 - l2
        if l1 < 0 or l2 < 0 or l3 < 0:
            continue
        h = l1 * a[1] + l2 * b[1] + l3 * c[1]
        if h <= below and (best is None or h > best):
            best = h
    if best is None:
        raise SystemExit(f"no ground at ({x}, {z}) in the owner's frame")
    return float(best)


def clear_above(tris: np.ndarray, x: float, z: float, y: float, height: float = 2.0, r: float = 0.6) -> bool:
    """No collision surface within `r` of (x, z) from `y` + 0.1 up `height`."""
    lo, hi = y + 0.1, y + height
    near = tris[(tris[:, :, 0].min(1) < x + r) & (tris[:, :, 0].max(1) > x - r)
                & (tris[:, :, 2].min(1) < z + r) & (tris[:, :, 2].max(1) > z - r)]
    return not any(t[:, 1].max() > lo and t[:, 1].min() < hi for t in near)


# -- copying from one glb into another ------------------------------------------------


class Copier:
    """Copies nodes (meshes, materials, textures, samplers, images) from one
    glb into the level's, each source item once. An image already in the
    shared store (`uri`) keeps its path (both levels sit two folders down
    from the tree's root); an embedded one goes into the store as lossless
    WebP (`bf42/glbopt.py`), as `optimise_mesh.py` would put it."""

    def __init__(self, src, src_bin, dst, dst_bin, store: TextureStore, up="../../"):
        self.src, self.src_bin, self.dst, self.dst_bin = src, src_bin, dst, dst_bin
        self.store, self.up = store, up
        self.maps = {k: {} for k in ("node", "mesh", "material", "texture", "image", "sampler", "accessor")}
        self.pending = []

    def accessor(self, i, target):
        if i not in self.maps["accessor"]:
            self.maps["accessor"][i] = append_accessor(self.dst, self.dst_bin, self.src["accessors"][i],
                                                       accessor_bytes(self.src, self.src_bin, i), target)
        return self.maps["accessor"][i]

    def image(self, i):
        if i not in self.maps["image"]:
            img = self.src["images"][i]
            if "uri" in img:
                out = copy.deepcopy(img)
            else:
                view = self.src["bufferViews"][img["bufferView"]]
                start = view.get("byteOffset", 0)
                decoded = Image.open(io.BytesIO(bytes(self.src_bin[start:start + view["byteLength"]])))
                decoded.load()
                rgba, key = _rgba_key(decoded)
                _, written = self.store.put(rgba, key)
                if not written:
                    self.store.check(key, rgba)
                out = {"uri": self.up + "textures/" + self.store.relative(key), "mimeType": "image/webp",
                       "name": img.get("name", "")}
            self.dst["images"].append(out)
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
                tex.setdefault("extensions", {})["EXT_texture_webp"] = {"source": self.image(tex.pop("source"))}
            if "sampler" in tex:
                tex["sampler"] = self.sampler(tex["sampler"])
            self.dst["textures"].append(tex)
            self.maps["texture"][i] = len(self.dst["textures"]) - 1
        return self.maps["texture"][i]

    def material(self, i):
        if i not in self.maps["material"]:
            mat = copy.deepcopy(self.src["materials"][i])
            pbr = mat.get("pbrMetallicRoughness", {})
            for holder, key in ((pbr, "baseColorTexture"), (pbr, "metallicRoughnessTexture"), (mat, "normalTexture"),
                                (mat, "occlusionTexture"), (mat, "emissiveTexture")):
                if key in holder:
                    holder[key]["index"] = self.texture(holder[key]["index"])
            self.dst["materials"].append(mat)
            self.maps["material"][i] = len(self.dst["materials"]) - 1
        return self.maps["material"][i]

    def mesh(self, i, prim_extras=None):
        key = (i, json.dumps(prim_extras, sort_keys=True) if prim_extras else None)
        if key not in self.maps["mesh"]:
            src = self.src["meshes"][i]
            prims = []
            for p in src["primitives"]:
                prim = {"attributes": {k: self.accessor(v, 34962) for k, v in p["attributes"].items()},
                        "mode": p.get("mode", 4)}
                if "indices" in p:
                    prim["indices"] = self.accessor(p["indices"], 34963)
                if "material" in p:
                    prim["material"] = self.material(p["material"])
                extras = prim_extras if prim_extras is not None else p.get("extras")
                if extras is not None:
                    prim["extras"] = copy.deepcopy(extras)
                prims.append(prim)
            mesh = {"name": src.get("name", ""), "primitives": prims}
            if "extras" in src:
                mesh["extras"] = copy.deepcopy(src["extras"])
            self.dst["meshes"].append(mesh)
            self.maps["mesh"][key] = len(self.dst["meshes"]) - 1
        return self.maps["mesh"][key]

    def node(self, i, skip=lambda n: False):
        """Node `i` and its children (those `skip` leaves), as new nodes."""
        src = self.src["nodes"][i]
        node = {k: copy.deepcopy(v) for k, v in src.items()
                if k in ("name", "translation", "rotation", "scale", "matrix", "extras")}
        if "mesh" in src:
            node["mesh"] = self.mesh(src["mesh"])
        if "camera" in src:
            raise SystemExit(f"{src.get('name')}: cameras are not copied")
        kids = [self.node(c, skip) for c in src.get("children", []) if not skip(self.src["nodes"][c])]
        if kids:
            node["children"] = kids
        self.dst["nodes"].append(node)
        self.maps["node"][i] = len(self.dst["nodes"]) - 1
        if "skin" in src:
            # Its skin once its joints are copied (`skins`).
            self.pending.append((self.maps["node"][i], src["skin"]))
        return self.maps["node"][i]

    def skins(self):
        """The skins of copied nodes, their joints mapped (a flag's cloth)."""
        done = {}
        for at, k in self.pending:
            if k not in done:
                skin = copy.deepcopy(self.src["skins"][k])
                skin["joints"] = [self.maps["node"][j] for j in skin["joints"]]
                if "skeleton" in skin:
                    skin["skeleton"] = self.maps["node"][skin["skeleton"]]
                if "inverseBindMatrices" in skin:
                    skin["inverseBindMatrices"] = self.accessor(skin["inverseBindMatrices"], None)
                self.dst.setdefault("skins", []).append(skin)
                done[k] = len(self.dst["skins"]) - 1
            self.dst["nodes"][at]["skin"] = done[k]
        self.pending = []

    def animations(self):
        """The source's clips, cut to the channels on copied nodes."""
        for anim in self.src.get("animations", []):
            channels, samplers, seen = [], [], {}
            for ch in anim["channels"]:
                target = self.maps["node"].get(ch["target"]["node"])
                if target is None:
                    continue
                s = ch["sampler"]
                if s not in seen:
                    sm = anim["samplers"][s]
                    samplers.append({"input": self.accessor(sm["input"], None),
                                     "output": self.accessor(sm["output"], None),
                                     "interpolation": sm.get("interpolation", "LINEAR")})
                    seen[s] = len(samplers) - 1
                channels.append({"sampler": seen[s], "target": {"node": target, "path": ch["target"]["path"]}})
            if channels:
                self.dst.setdefault("animations", []).append(
                    {"name": anim.get("name", ""), "channels": channels, "samplers": samplers})


# -- the level ------------------------------------------------------------------------------


def find(doc: dict, pred) -> int:
    for i, n in enumerate(doc["nodes"]):
        if pred(n):
            return i
    raise SystemExit("node not found")


def kursk_ground(tree: Path):
    """Kursk's terrain height at (x, z), from its heightmap, for each copied
    vehicle's height over its ground."""
    scene = json.loads((tree / "maps" / DONOR / "scene.json").read_text())
    spec = scene["heightmap"]
    img = np.asarray(Image.open(tree / "maps" / DONOR / spec["image"]).convert("RGBA")).astype(np.int64)
    raw = (img[:, :, 0] << 8) | img[:, :, 1]
    h = raw / 65535 * spec["heightUnits"]
    s = spec["spacing"]

    def at(x, z):
        u, v = x / s, -z / s
        i, j = int(u), int(v)
        fu, fv = u - i, v - j
        q = lambda a, b: h[min(b, h.shape[0] - 1), min(a, h.shape[1] - 1)]
        return ((1 - fu) * (1 - fv) * q(i, j) + fu * (1 - fv) * q(i + 1, j)
                + (1 - fu) * fv * q(i, j + 1) + fu * fv * q(i + 1, j + 1))
    return at


def bake(tree: Path) -> Path:
    out = tree / "maps" / DIR
    out.mkdir(parents=True, exist_ok=True)
    store = TextureStore(tree)
    render, render_bin = read_glb(SOURCE / "fps_testyard.glb")
    col, col_bin = read_glb(SOURCE / "fps_testyard_collision.glb")
    donor, donor_bin = read_glb(tree / "maps" / DONOR / "scene.glb")
    donor_scene = json.loads((tree / "maps" / DONOR / "scene.json").read_text())
    tris = collision_triangles(col, bytes(col_bin))

    doc = {"asset": {"version": "2.0", "generator": "bfstats bake_test_yard.py"}, "scene": 0,
           "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "materials": [], "textures": [],
           "images": [], "samplers": [], "accessors": [], "bufferViews": [], "buffers": [],
           "extras": {"level": LEVEL}}
    binary = bytearray()
    roots = doc["scenes"][0]["nodes"]

    # The owner's meshes and collision, one placed object each.
    own = Copier(render, bytes(render_bin), doc, binary, store)
    markers = {n.get("name"): n for n in render["nodes"] if "mesh" not in n and not n.get("children")}
    kids = [own.node(r) for r in render["scenes"][render.get("scene", 0)]["nodes"]
            if render["nodes"][r].get("name") not in markers]
    doc["nodes"].append({"name": "testyard_m1", "children": kids,
                         "extras": {"templateKind": "SimpleObject", "geometry": "testyard_m1", "control": "vehicle"}})
    yard = len(doc["nodes"]) - 1
    hit = Copier(col, bytes(col_bin), doc, binary, store)
    col_kids = []
    for r in col["scenes"][col.get("scene", 0)]["nodes"]:
        n = col["nodes"][r]
        node = {"name": "testyard_hardsurface collision 1",
                "mesh": hit.mesh(n["mesh"], {"collision": True, "defenseMaterial": MATERIAL, "collisionFlags": [0]}),
                "extras": {"collision": True, "collisionLayer": 1, "collisionRole": "detailed",
                           "sourceTemplate": "testyard_hardsurface", "sourceGeometry": "testyard_hardsurface"}}
        for k in ("translation", "rotation", "scale", "matrix"):
            if k in n:
                node[k] = n[k]
        # Only POSITION: a collision primitive carries nothing else.
        mesh = doc["meshes"][node["mesh"]]
        for p in mesh["primitives"]:
            p["attributes"] = {"POSITION": p["attributes"]["POSITION"]}
        doc["nodes"].append(node)
        col_kids.append(len(doc["nodes"]) - 1)
    doc["nodes"].append({"name": "testyard_hardsurface", "children": col_kids,
                         "extras": {"templateKind": "SimpleObject", "geometry": "testyard_hardsurface",
                                    "control": "vehicle"}})
    deck = len(doc["nodes"]) - 1
    doc["nodes"].append({"name": "testyard", "translation": list(OFFSET), "children": [yard, deck]})
    roots.append(len(doc["nodes"]) - 1)

    # From Kursk: the sky, the vehicles, the flag bases and their cloths.
    kc = Copier(donor, bytes(donor_bin), doc, binary, store)
    roots.append(kc.node(find(donor, lambda n: n.get("extras", {}).get("kind") == "sky")))
    ground = kursk_ground(tree)
    sp_root = find(donor, lambda n: n.get("extras", {}).get("kind") == "spawners")
    by_template = {}
    for c in donor["nodes"][sp_root]["children"]:
        by_template.setdefault(donor["nodes"][c]["extras"]["control"], c)
    flag_at = {f["name"]: f for f in FLAGS}
    spawner_kids, object_spawns = [], []
    for os_id, v in enumerate(VEHICLES, start=1):
        src_i = by_template[v["template"]]
        src = donor["nodes"][src_i]
        lift = src["translation"][1] - ground(src["translation"][0], src["translation"][2])
        x, z, yaw = v["at"]
        y = ground_at(tris, x, z)
        i = kc.node(src_i)
        node = doc["nodes"][i]
        node["translation"] = owner_to_world(x, y + lift, z)
        node["rotation"] = yaw_quat(yaw)
        node["extras"]["modes"] = ["Conquest"]
        spawner_kids.append(i)
        flag = flag_at[v["flag"]]
        object_spawns.append({
            "spawner": node["extras"].get("spawner", {}).get("name", "spawner"), "vehicle": v["template"],
            "team": v["team"], "position": node["translation"], "rotation": [float(yaw), 0.0, 0.0],
            "controlPointIndex": FLAGS.index(flag), "controlPointName": flag["name"],
            "minSpawnDelay": 30.0, "maxSpawnDelay": 30.0, "spawnDelayAtStart": 0.0, "timeToLive": 45.0,
            "distance": 40.0, "damageWhenLost": 10.0, "osId": os_id, "templates": {str(v["team"]): v["template"]}})
    doc["nodes"].append({"name": "spawners", "children": spawner_kids, "extras": {"kind": "spawners"}})
    roots.append(len(doc["nodes"]) - 1)

    cp_root = find(donor, lambda n: n.get("extras", {}).get("kind") == "controlPoints")
    donor_cps = {donor["nodes"][c]["name"]: c for c in donor["nodes"][cp_root]["children"]}
    cloth_roots = [r for r in donor["scenes"][0]["nodes"]
                   if donor["nodes"][r].get("extras", {}).get("kind") in ("flagCloth", "flagClothAlt")]
    cp_kids, control_points, soldier_spawns, areas = [], [], [], []
    donor_points = {p["name"]: p for p in donor_scene["controlPoints"]}
    donor_areas = {a["name"]: a for a in donor_scene["ai"]["strategicAreas"]}
    spawn_id = 1
    for index, f in enumerate(FLAGS):
        x, z = f["at"]
        y = ground_at(tris, x, z)
        at = owner_to_world(x, y, z)
        src_cp = donor["nodes"][donor_cps[f["from"]]]
        i = kc.node(donor_cps[f["from"]])
        doc["nodes"][i]["name"] = f["name"]
        doc["nodes"][i]["translation"] = at
        doc["nodes"][i]["extras"]["modes"] = ["Conquest"]
        cp_kids.append(i)
        # Its cloths, moved with it.
        for r in cloth_roots:
            cn = donor["nodes"][r]
            if not cn.get("name", "").startswith(f["from"] + " "):
                continue
            j = kc.node(r)
            d = [cn.get("translation", [0, 0, 0])[k] - src_cp["translation"][k] for k in range(3)]
            doc["nodes"][j]["translation"] = [at[k] + d[k] for k in range(3)]
            doc["nodes"][j]["name"] = cn["name"].replace(f["from"], f["name"])
            roots.append(j)
        base = copy.deepcopy(donor_points[f["from"]])
        group = index + 1
        base.update({"name": f["name"], "position": at, "team": f["team"], "displayName": f["display"],
                     "spawnGroupId": group, "objectSpawnerId": group,
                     "unableToChangeTeam": not f["takeable"]})
        if f["takeable"]:
            base.update({"radius": 15.0, "timeToGetControl": 10.0, "timeToLoseControl": 10.0})
        control_points.append(base)
        for n, (sx, sz, syaw) in enumerate(f["spawns"], start=1):
            sy = ground_at(tris, sx, sz)
            if not clear_above(tris, sx, sz, sy):
                raise SystemExit(f"spawn ({sx}, {sz}) is under something")
            soldier_spawns.append({"name": f"{f['name']}_spawn_{n}", "position": owner_to_world(sx, sy + 0.05, sz),
                                   "rotation": [float(syaw), 0.0, 0.0], "group": group, "spawnId": spawn_id,
                                   "team": f["team"], "paratrooper": False})
            spawn_id += 1
        area = copy.deepcopy(donor_areas[f["area"]])
        r = 12.0
        area.update({"name": f["name"].replace("_Cpoint", ""), "min": [at[0] - r, at[2] - r],
                     "max": [at[0] + r, at[2] + r],
                     "orderPositions": {k: [at[0] + 6.0, at[2] - 6.0] for k in ("Tank", "Infantry", "Car")},
                     "side": f["team"], "neighbours": []})
        if f["takeable"]:
            area["flags"] = ["ControlPoint"]
            area["takeable"] = {}
        else:
            area["takeable"] = {str(3 - f["team"]): False}
        areas.append(area)
    names = [a["name"] for a in areas]
    # Each base and airfield next to the course, the course next to all.
    for a in areas:
        a["neighbours"] = [n for n in names if n != a["name"]] if a["name"] == "Course" else ["Course"]
    doc["nodes"].append({"name": "controlPoints", "children": cp_kids, "extras": {"kind": "controlPoints"}})
    roots.append(len(doc["nodes"]) - 1)
    kc.animations()
    kc.skins()

    for key in ("animations", "skins"):
        if key in doc and not doc[key]:
            del doc[key]
    used = set()
    for t in doc["textures"]:
        if "EXT_texture_webp" in t.get("extensions", {}):
            used.add("EXT_texture_webp")
    for m in doc["materials"]:
        used |= set(m.get("extensions", {}))
    doc["extensionsUsed"] = sorted(used)
    if "EXT_texture_webp" in used:
        doc["extensionsRequired"] = ["EXT_texture_webp"]
    for key in ("images", "textures", "samplers", "materials"):
        if not doc[key]:
            del doc[key]
    doc["buffers"] = [{"byteLength": len(binary)}]
    write_glb(out / "scene.glb", doc, binary)

    # The ground lattice: under every surface, by 0.1 m, and no higher than a
    # neighbour's (the lattice is drawn between samples).
    (out / "terrain").mkdir(exist_ok=True)
    xs_w = np.arange(DIM + 1) * SPACING
    zs_w = -np.arange(DIM + 1) * SPACING
    # The floor: the lowest face that looks up (the ground slab's top, the
    # pool's floor, a tunnel's floor), so a hull settles on its springs and
    # a wheel finds the ground where it is (2026-11-30: under the slab's
    # bottom, 0.7 m down, a parked tank floated at its bake height with its
    # springs at full stretch and its road wheels hung out of its tracks).
    e1, e2 = tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]
    ny = e1[:, 2] * e2[:, 0] - e1[:, 0] * e2[:, 2]
    area = np.linalg.norm(np.cross(e1, e2), axis=1)
    up = tris[ny > 0.3 * np.maximum(area, 1e-12)]
    low = raster_heights(up, xs_w - OFFSET[0], zs_w - OFFSET[2], "min")
    # Past the yard's edge, the yard's own floor (the most common one), so
    # the ground does not drop away at the edge.
    base_y = float(np.nanmedian(low))
    low = np.where(np.isnan(low), base_y, low) - 0.02
    padded = np.pad(low, 1, mode="edge")
    low = np.min([padded[1 + dj:1 + dj + low.shape[0], 1 + di:1 + di + low.shape[1]]
                  for dj in (-1, 0, 1) for di in (-1, 0, 1)], axis=0)
    heights = np.clip(low + OFFSET[1], 0, HEIGHT_UNITS)
    raw = np.round(heights[:DIM, :DIM] / HEIGHT_UNITS * 65535).astype(np.uint32)
    rgba = np.zeros((DIM, DIM, 4), dtype=np.uint8)
    rgba[:, :, 0] = raw >> 8
    rgba[:, :, 1] = raw & 255
    rgba[:, :, 3] = 255
    Image.fromarray(rgba, "RGBA").save(out / "terrain" / "heightmap.png")

    # The minimap: the yard's top surfaces, shaded by height, 8 m a pixel.
    (out / "minimap").mkdir(exist_ok=True)
    px = 512
    step = WORLD / px
    # Row 0 is the world's far edge, z = -WORLD (`worldToImage`: v = z / WORLD + 1).
    top = raster_heights(tris, (np.arange(px) + 0.5) * step - OFFSET[0],
                         (np.arange(px) + 0.5) * step - WORLD - OFFSET[2], "max")
    img = np.zeros((px, px, 3), dtype=np.uint8)
    img[:] = (52, 58, 44)
    have = ~np.isnan(top)
    shade = np.clip((np.nan_to_num(top) + 2.0) / 5.0, 0, 1)
    for k, (lo, hi) in enumerate(((88, 200), (92, 200), (80, 190))):
        img[:, :, k] = np.where(have, (lo + (hi - lo) * shade).astype(np.uint8), img[:, :, k])
    Image.fromarray(img, "RGB").save(out / "minimap" / "minimap.png")

    # The sky's pictures and the envmap, Kursk's.
    if (out / "sky").exists():
        shutil.rmtree(out / "sky")
    shutil.copytree(tree / "maps" / DONOR / "sky", out / "sky")

    # The level's report: Kursk's, with this level's own world.
    scene = copy.deepcopy(donor_scene)
    lo_x, hi_x = float(tris[:, :, 0].min()) + OFFSET[0], float(tris[:, :, 0].max()) + OFFSET[0]
    lo_z, hi_z = float(tris[:, :, 2].min()) + OFFSET[2], float(tris[:, :, 2].max()) + OFFSET[2]
    soviet = next(p for p in soldier_spawns if p["team"] == 2)["position"]
    camera = [soviet[0], soviet[1] + 1.7, soviet[2]]
    combat = {"min": [lo_x, 0.0, hi_z], "max": [hi_x, 0.0, lo_z]}
    tickets = {"mode": "Conquest", "team1": 200, "team2": 200, "lossPerMin": {"team1": 5, "team2": 5}}
    scene.update({
        "level": LEVEL, "worldSize": WORLD, "waterLevel": 0.0,
        "fogStart": 600.0, "fogEnd": 3000.0, "drawDistance": 3000.0,
        "camera": camera, "cameras": {"1": camera, "2": camera}, "combatArea": combat,
        "terrain": {"tiles": 0, "triangles": 0, "missingTiles": [], "detail": False, "defaultTiles": 0,
                    "materials": None},
        "objects": {"placed": 2, "skipped": [], "spawners": len(VEHICLES), "controlPoints": len(FLAGS),
                    "soldierSpawns": len(soldier_spawns), "parts": len(doc["nodes"]),
                    "triangles": int(len(tris)), "texturesResolved": len(doc.get("images", [])),
                    "texturesMissing": [], "unresolvedTemplates": [], "missingMeshes": [], "lightmaps": 0,
                    "collision": {"parts": 1, "triangles": int(len(tris)), "materials": [MATERIAL],
                                  "fromOtherLod": []}},
        "water": {**scene["water"], "level": 0.0},
        "gameplayMode": "Conquest", "controlPoints": control_points, "soldierSpawns": soldier_spawns,
        "vehicleSoldierSpawns": [], "objectSpawns": object_spawns, "tickets": tickets,
        "modes": {"Conquest": {"gameTypes": ["Conquest"], "controlPoints": control_points,
                               "soldierSpawns": soldier_spawns, "objectSpawns": object_spawns,
                               "vehicleSoldierSpawns": [], "tickets": tickets, "combatArea": combat}},
        "gameTypes": {"Conquest": {"mode": "Conquest", "tickets": tickets}},
        "briefing": {**scene["briefing"],
                     "objectives": "The owner's test yard: an FPS course, a shooting range out to 2 km, "
                                   "a tank proving ground and an airfield. Germans against Soviets."},
        "minimap": {"image": "minimap/minimap.png", "worldToImage": [1 / WORLD, 0.0, 0.0, 0.0, 1 / WORLD, 1.0],
                    "pixels": [px, px], "source": "bake_test_yard.py"},
        "heightmap": {"image": "terrain/heightmap.png", "dim": DIM, "spacing": SPACING, "heightUnits": HEIGHT_UNITS},
        "terrainShade": None, "terrainDetail": None,
        "sounds": {"ambient": scene["sounds"].get("ambient"), "areas": [], "vehicles": scene["sounds"].get("vehicles", []),
                   "flags": []},
        # Kursk's kits, Germans against Soviets (`kit-loadout.js` `levelLoadouts`).
        "kitsLike": DONOR,
        "testYard": {"source": "tools/bf1942-models/test-yard", "offset": list(OFFSET),
                     "markers": {k: owner_to_world(*v["translation"]) for k, v in markers.items()
                                 if "translation" in v}},
    })
    ai = scene["ai"]
    ai["settings"]["worldMapSize"] = [WORLD, WORLD]
    ai["strategicAreas"] = areas
    ai["landingZones"] = []
    ai["vehicleGroups"] = {}
    (out / "scene.json").write_text(json.dumps(scene, indent=1) + "\n")

    # The row the page reads for it: not `maps.json`, which every list reads.
    rows_path = tree / "maps" / "maps-test.json"
    rows = json.loads(rows_path.read_text()) if rows_path.exists() else []
    rows = [r for r in rows if r.get("name") != LEVEL]
    rows.append({"name": LEVEL, "mod": "bf1942", "glb": f"{DIR}/scene.glb", "report": f"{DIR}/scene.json",
                 "worldSize": WORLD, "tiles": 0, "objects": 2,
                 "loading": {"title": "TEST YARD", "background": "_shared/load/eastern2.webp",
                             "music": "_shared/music/vehicle4.mp3", "theme": "vanilla"}})
    rows_path.write_text(json.dumps(rows, indent=1) + "\n")
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--tree", type=Path, default=HERE / "viewer-4x")
    args = ap.parse_args()
    out = bake(args.tree.resolve())
    print("wrote", out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
