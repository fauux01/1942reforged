#!/usr/bin/env python3
"""Bake Gavutu-Tanambogo, the first hand-made level, into a viewer tree.

    python3 bake_gavutu.py                       # the 4x tree, viewer-4x
    python3 bake_gavutu.py --tree ./viewer

The level's source is two north-up images the owner edits by hand, made once
from public elevation data by `gavutu/make_templates.py`
(features/gavutu-tanambogo):

- `gavutu/heightmap16.png`: 512 x 512 16-bit grey, 4 m a pixel, engine height
  units (0 = 0 m, 65535 = 153.6 m), the sea at WATER_LEVEL.
- `gavutu/colormap.png`: 2048 x 2048 RGB, 1 m a pixel, the ground's colour
  (the 1942 recon photo warped on by `gavutu/recon_colormap.py`, or the
  owner's repaint of it).

Like `bake_test_yard.py`, it writes the level's files in the exporter's own
shapes, with the exporter's own code for the ground (`bf42.terrain`): 64 Tx
tiles of 256 m cut from the colour map, the water plane over the whole world,
`terrain/heightmap.png`, `water/depth.png`. From Guadalcanal's bake (US against
Japan in the Solomons): the sky, the water's pictures, the two base flags and
their cloths, the kits (`kitsLike`), the AI settings. No objects, no vehicles.

Re-run after editing either image, then `optimise_mesh.py --mesh-root
viewer-4x viewer-4x/maps/gavutu/scene.glb` for the `.gz` and `.br`.
"""

from __future__ import annotations

import argparse
import copy
import io
import json
import math
import shutil
import tempfile
from pathlib import Path

import numpy as np
from bf42.ai_level import authored_ai_files, load_level_ai  # noqa: E402
from scipy import ndimage as nd
from scipy import ndimage
from scipy.spatial import cKDTree
from PIL import Image

import sys
sys.path.insert(0, str(Path(__file__).resolve().parent / "grass"))
import make_grass_maps as mg  # noqa: E402
sys.path.insert(0, str(Path(__file__).resolve().parent / "gavutu"))
from plantation import PLANTATION  # noqa: E402
from structures import (ALAM, BOMB_RUNS, BREAKWATERS, CAVE_SYSTEMS, SHELL_HITS, CAUSEWAY, CAUSEWAY_BRIDGE, DRESSING, FENCES,  # noqa: E402
                        FILLS, FLAGS, FOUNDATIONS, GAV, GUAD, GUNS, MOLES, NIGHT_FLAGS, NIGHT_VEHICLES, PHIL, PILES, POLES, QUAYS, RUNS,
                        SHIPS, STATICS, VEHICLES, CARRIER, MG, WRECKS)
import make_objects as mo  # noqa: E402
import caves as cave_kit  # noqa: E402
import terrain_shape  # noqa: E402
import cliffs as cliff_kit  # noqa: E402
import backdrop  # noqa: E402
from bake_test_yard import Copier, find
from bf42 import gltf
from bf42.glbopt import TextureStore
from bf42.level import Heightmap, TerrainInfo
from bf42.terrain import depth_map, heightmap_png, tile_mesh, water_mesh
from graft_ads_glb import read_glb, write_glb

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "gavutu"
LEVEL = "Gavutu"
DIR = "gavutu"
DONOR = "guadalcanal"
# The sky, fog, sun and lens flare come from Coral Sea (the owner, 2026-12-18);
# its tuned look in gfx-lab.js `sunByLevel` is shared as `gavutu`.
SKY_DONOR = "coral_sea"
SKY_KEYS = ("fogColor", "fogStart", "fogEnd", "drawDistance", "lighting", "sunDirection", "sky", "skybox",
            "lensFlare", "envmap", "envmapTexture")
GRASS_HEIGHT = 0.55       # green channel's base, Guadalcanal's tropical recipe (paint_levels.py CLIMATES)
GRASS_DRY = 0.15
GRASS_AMOUNT = 0.85       # its `0.55 + 0.6 * green` at middling green

WORLD, DIM, PATCH = 2048.0, 1024, 256.0          # baked at 2 m (terrain_shape.py); the owner's map is 4 m
SOURCE_DIM = 512
SPACING = WORLD / DIM
Y_SCALE = 0.6                      # heightUnits 153.6, every vanilla level's
HEIGHT_UNITS = 256.0 * Y_SCALE
# Trees, from `gavutu/trees_mask.png` (white where they grow, 8192 px north
# up like the colour map): retail tropical templates placed as the level's own
# objects, so they draw, swap to cards and collide as Guadalcanal's palms do.
# A lone dot is a palm; inside a patch wider than FOREST_M it is forest,
# palms mixed with the denser jungle trees.
TREE_SPACING_M = 6.5          # least distance between two trunks
TREES_PER_M2 = 1 / 38.0       # at full white
FOREST_M = 5.0
PALMS = {"Pacific_Palm_1_M1": 3, "Pacific_Palm_2_M1": 4, "Pacific_Palm_3_M1": 2, "Pacific_Palm_large_1_M1": 3,
         "Pacific_Palm_large_2_M1": 2, "PALMHIGH_M1": 1, "Palmshort_m1": 1}          # from Guadalcanal
JUNGLE = {"Jungle_tree11_M1": 2, "Jungle_tree11b_M1": 2, "Jungle_tree15_M1": 2, "Jungle_tree15c_M1": 2,
          "Jungle_tree10_M1": 1}                                                    # from Philippines
JUNGLE_DONOR = "invasion_of_the_philippines"
FOREST_JUNGLE_SHARE = 0.55
# Ghaome has palms only (the owner's photos): colour-map metres, x east and
# rows south from the north edge, round its land.
PALMS_ONLY = [(1000, 1250, 250, 470)]
# The coconut plantation (gavutu/plantation.py): the tall Guadalcanal palms, a
# bunch of nuts at the top of each trunk and some fallen round it. The natural
# trees and bushes within GROVE_CLEAR_M of a planted palm go.
GROVE = {"Pacific_Palm_1_M1": 3, "Pacific_Palm_2_M1": 3, "Pacific_Palm_large_1_M1": 2, "PALMHIGH_M1": 1}
GROVE_CLEAR_M = 4.5
# Top of each palm's trunk in its own frame (the mean of its highest 3% of
# trunk vertices, fronds left out). The trunk runs on up inside the crown: the
# bunch hangs 1.8 m under it, where the fronds spring (checked in game). shortcut: measured
# once from Guadalcanal's glb; re-measure if those templates are re-extracted.
TRUNK_TOP = {"Pacific_Palm_1_M1": (-1.24, 8.31, -0.86), "Pacific_Palm_2_M1": (-0.90, 8.54, 1.02),
             "Pacific_Palm_large_1_M1": (-0.55, 13.26, 1.80), "PALMHIGH_M1": (-1.80, 9.36, -0.96)}
# Bushes, scattered thin through `gavutu/grass_mask.png`: Guadalcanal's jungle plants.
BUSHES = {"Jungle_plant1_M1": 3, "Jungle_plant2_M1": 2, "Jungle_plant3_M1": 3, "Jungle_plant3b_M1": 1,
          "Jungle_plant3c_M1": 1, "Jungle_plant5_M1": 1, "Jungle_plant6_M1": 1}
BUSH_SPACING_M = 12.0
BUSHES_PER_M2 = 1 / 400.0
# Boulder clusters in the grass (`grass_mask.png`, so none on the beaches or roads): Guadalcanal's stone pile (9 m across,
# 4 m tall as placed) at a third to a half its size, each with one or two
# smaller piles beside it, so they stand clear of the grass.
ROCK = "Stones_Pacif_L_m1"
ROCKS_PER_M2 = 1 / 1500.0
ROCK_SPACING_M = 30.0
ROCK_SCALE = (0.30, 0.50)
ROCK_SATELLITE_SCALE = (0.15, 0.28)
WATER_LEVEL = 40.0
WATER_CLARITY = 4.5    # m: the reef seen through the lagoon's clear water (water-look-tsl.js `uClarity`)

# The flags' poles and cloths, and their rows' rules, from Iwo Jima: an
# island held by Japan, taken from the sea (structures.py FLAGS).
FLAG_DONOR = "iwo_jima"
FLAG_FROM = {1: "BigBASE_Cpoint", 2: "BigBASE_Cpoint", 0: "sandBase_Cpoint"}
# `--night`: the evening of 7 August 1942. Gavutu is the Marines' by 1800
# (its flags US, and open to the night counterattacks out of the caves);
# Company B lands on Tanambogo at dusk from the boats, by the light of a
# burning fuel dump. Telemark's night (Secret Weapons): its sky, fog and light;
# gfx-lab.js `gavutu_night` tunes it.
NIGHT = False
OPENING_VIEW = [1121.0, 43.2, -1076.0, 2.3667, -0.07]
OPENING_VIEW_NIGHT = [985.0, 43.0, -1208.0, -2.5116, -0.04]
# A flag on a building's roof (key: the building, placed within 4 m of the flag's spot; the ridge point in its own
# frame, lx, lz, height): its spawns on the ground round it. Capture is measured in 3D, so the ground beside the walls
# takes it. Heights from make_objects: workshop and power station 15 deg gables, the small house a 24 deg one.
_T15, _T24 = math.tan(math.radians(15.0)), math.tan(math.radians(24.0))
ROOF_FLAGS = {"gav_wharf": ("gav_workshop", 0.0, 0.0, 0.15 + 4.5 + 6.0 * _T15),
              "gav_hill148": ("gav_house_small", -0.05, 0.0, 0.6 + 2.5 + 2.3 * _T24 + 0.1),
              "tan_causeway": ("gav_power_station", 0.0, 4.0, 0.15 + 4.0 + 4.5 * _T15)}
FLAG_AT_SPOT = {"tan_hill"}   # stood where given, not moved to flatter ground: Tanambogo's crown is over its cave
FLAG_RADIUS = 25.0       # the Iwo Jima donor's; cut down per flag so a cave flag and a hill flag never share ground
NIGHT_TEAMS = {"gav_caves": 2, "gav_village": 2, "gav_wharf": 2, "gav_hill148": 2}
NIGHT_DONOR = "mods/xpack2/telemark"
NIGHT_KEYS = ("fogColor", "fogStart", "fogEnd", "lighting", "sunDirection")
SPAWNS_PER_BASE = 4
# The night's Conquest is even (2026-12-21, "japanese bleed tickets like crazy"): the donor's weights were 25 for a held
# flag and 0 for a neutral one for good, so the Marines' four held flags (100) passed the engine's 99 from the first
# second (round-state.js BLEED_WEIGHT) and Japan bled 30 a minute, four times that on a 64-slot server, whatever it took.
# Every flag weighs 20 now: four of eight (80) bleed nobody, five (100) bleed the other side, at the same rate for both.
NIGHT_AREA_VALUE = 20.0
NIGHT_BLEED = 10
# The night's soldiers keep out of the sea (2026-12-21): the infantry search map's wading depth (Infantry1 1.5 m).
NIGHT_WADE = 0.4
# The bots' vehicle map (Tank0) widens every blocked cell by its brush, 3 m from the donor: water both sides of the 5 m
# causeway bridge then shut it, and with it any route between the islands. 2 m opens wharf -> causeway -> RAAF store.
TANK_BRUSH = 2.0
FIRES = 5
MAX_SLOPE_DEG = 20.0


def load_heights() -> np.ndarray:
    """heightmap16.png, north up, as metres with row 0 at engine z = 0 (south)."""
    img = Image.open(SOURCE / "heightmap16.png")
    raw = np.asarray(img).astype(np.int64)
    if raw.shape != (SOURCE_DIM, SOURCE_DIM) or raw.max() > 65535:
        raise SystemExit(f"heightmap16.png must be {SOURCE_DIM} x {SOURCE_DIM} 16-bit grey, got {img.mode} {raw.shape}")
    return np.flipud(raw)


def pick_spot(h: np.ndarray, near: tuple[float, float], reach: int = 25, avoid=()) -> tuple[int, int]:
    """The flattest sample within 100 m of `near` (north-up pixels) whose
    whole ring of spawns stands on dry ground, nearest first, as (ix, iz) on
    the south-up lattice; none within any `avoid` circle (engine x, z, r)."""
    col, row = near
    iz0, ix0 = DIM - 1 - int(round(row)), int(round(col))
    gz, gx = np.gradient(h, SPACING)
    slope = np.degrees(np.arctan(np.hypot(gx, gz)))
    best = None
    for iz in range(iz0 - reach, iz0 + reach + 1):
        for ix in range(ix0 - reach, ix0 + reach + 1):
            x, z = ix * SPACING, iz * SPACING
            ring = [height_at(h, x + 6 * math.cos(a), z + 6 * math.sin(a)) - WATER_LEVEL
                    for a in np.linspace(0, 2 * math.pi, SPAWNS_PER_BASE, endpoint=False)]
            if any(math.hypot(x - ax, z - az) < r + 3.0 for ax, az, r in avoid):
                continue
            if min(ring) >= 0.8 and slope[iz, ix] < MAX_SLOPE_DEG:
                score = slope[iz, ix] + 0.5 * math.hypot(ix - ix0, iz - iz0)
                if best is None or score < best[0]:
                    best = (score, ix, iz)
    if best is None:
        raise SystemExit(f"no dry flat ground near {near}")
    return best[1], best[2]


def plant(mask: np.ndarray, h: np.ndarray, pick, per_m2: float, spacing: float, seed: int,
          taken: list | None = None, keep_off: float | None = None) -> list[tuple[str, float, float, float, float, float]]:
    """Spots from a painted mask (north up, any square size): darts thrown at
    `per_m2` x the mask's grey, each kept if nothing in this pass stands within
    `spacing` m, no spot in `taken` within `keep_off` (half the spacing if
    not given), and the ground is dry.
    `pick(rng, x, row, forest)` names the template (forest: metres inside the
    mask's white). Returns (template, x, y, z, yaw, scale) in engine metres
    (x east, z north), the same every bake."""
    rng = np.random.default_rng(seed)
    m = nd.zoom(mask.astype(np.float32) / 255, 2048 / mask.shape[0], order=1) if mask.shape[0] != 2048 \
        else mask.astype(np.float32) / 255                                  # 1 m a pixel, north up
    forest = nd.distance_transform_edt(m > 0.5)
    ys, xs = np.nonzero(m > 0.05)
    tries = rng.random(len(ys)) < m[ys, xs] * per_m2 * 4                    # 4x the darts, thinned by spacing
    order = rng.permutation(np.nonzero(tries)[0])
    grid: dict = {}
    near: dict = {}
    half = keep_off or spacing / 2
    for t in taken or ():
        near.setdefault((int(t[1] // half), int(t[3] // half)), []).append((t[1], t[3]))
    def clear(cells, size, x, z):
        cx, cz = int(x // size), int(z // size)
        return not any((x - ox) ** 2 + (z - oz) ** 2 < size * size
                       for dx in (-1, 0, 1) for dz in (-1, 0, 1) for ox, oz in cells.get((cx + dx, cz + dz), ()))
    kept = []
    for k in order:
        x = xs[k] + rng.random()
        row = ys[k] + rng.random()
        z = WORLD - row                                                      # engine z: north from the south edge
        if height_at(h, x, z) < WATER_LEVEL + 0.4 or not clear(grid, spacing, x, z) or not clear(near, half, x, z):
            continue
        grid.setdefault((int(x // spacing), int(z // spacing)), []).append((x, z))
        kept.append((pick(rng, x, row, forest[ys[k], xs[k]]), x, height_at(h, x, z), z,
                     float(rng.random() * 2 * math.pi), float(rng.uniform(0.85, 1.15))))
    return kept


def weighted(rng, table: dict) -> str:
    names, w = list(table), np.array(list(table.values()), float)
    return names[rng.choice(len(names), p=w / w.sum())]


def pick_tree(rng, x: float, row: float, forest: float) -> str:
    palms_only = any(x0 <= x <= x1 and r0 <= row <= r1 for x0, x1, r0, r1 in PALMS_ONLY)
    if not palms_only and forest > FOREST_M and rng.random() < FOREST_JUNGLE_SHARE:
        return weighted(rng, JUNGLE)
    return weighted(rng, PALMS)


def subtree_bounds(src: dict, i: int) -> tuple[list, list]:
    """Local bounds of node `i`'s drawn meshes (not its collision), children's
    translations applied: enough for footprints, which turn only about y."""
    lo, hi = [1e9] * 3, [-1e9] * 3
    def walk(j, off):
        n = src["nodes"][j]
        if "mesh" in n and not n.get("extras", {}).get("collision"):
            for prim in src["meshes"][n["mesh"]]["primitives"]:
                a = src["accessors"][prim["attributes"]["POSITION"]]
                for k in range(3):
                    lo[k] = min(lo[k], a["min"][k] + off[k])
                    hi[k] = max(hi[k], a["max"][k] + off[k])
        for c in n.get("children", []):
            t = src["nodes"][c].get("translation", [0, 0, 0])
            walk(c, [off[k] + t[k] for k in range(3)])
    walk(i, [0.0, 0.0, 0.0])
    return lo, hi


def onto_dry(h: np.ndarray, x: float, z: float, what: str, reach: float = 45.0) -> tuple[float, float]:
    """(x, z), or the nearest point within `reach` m at least 0.5 m above the
    sea: the 1942 map's shore is not today's everywhere."""
    if height_at(h, x, z) > WATER_LEVEL + 0.5:
        return x, z
    for r in np.arange(1.0, reach + 1, 1.0):
        for a in np.linspace(0, 2 * math.pi, int(8 * r), endpoint=False):
            px, pz = x + r * math.cos(a), z + r * math.sin(a)
            if height_at(h, px, pz) > WATER_LEVEL + 0.5:
                print(f"  {what}: in the water today, moved {r:.0f} m onto land")
                return float(px), float(pz)
    raise SystemExit(f"{what} is more than {reach} m from dry land")


def donor_water(tree: Path, level: str) -> float:
    return json.loads((tree / "maps" / level / "scene.json").read_text())["waterLevel"]


# A carrier's deck aircraft (the bake's carrier carries one of each kind it spawns): `drop` those, then a second
# `plane` where the dropped one stood. The day's Enterprise: two SBDs, no Corsair (owner, 2026-12-21).
DECK_ONLY = {"enterprise": {"bundle": "EnterpriseComplex", "plane": "SBD", "drop": {"Corsair"}}}


def in_subtree(nodes: list, root: int, name: str) -> int:
    """The first node named `name` in node `root`'s subtree."""
    stack = [root]
    while stack:
        k = stack.pop()
        if nodes[k].get("name") == name:
            return k
        stack.extend(nodes[k].get("children", []))
    raise SystemExit(f"no {name} under node {root}")


def height_at(h: np.ndarray, x: float, z: float) -> float:
    """Bilinear lattice height at engine (x, z)."""
    u, v = x / SPACING, z / SPACING
    i, j = int(u), int(v)
    fu, fv = u - i, v - j
    q = lambda a, b: h[min(b, DIM - 1), min(a, DIM - 1)]
    return float((1 - fu) * (1 - fv) * q(i, j) + fu * (1 - fv) * q(i + 1, j)
                 + (1 - fu) * fv * q(i, j + 1) + fu * fv * q(i + 1, j + 1))


def ground_glb(heightmap: Heightmap, info: TerrainInfo, colormap: np.ndarray, water_color) -> bytes:
    """The terrain tiles and the water plane, written by the exporter's code."""
    b = gltf.GlbBuilder(generator="bfstats bake_gavutu.py")
    roots = []
    per = int(WORLD / PATCH)
    px = colormap.shape[0] // per
    south_up = np.flipud(colormap)          # Tx image row 0 is the tile's south edge
    for row in range(per):
        for col in range(per):
            name = f"Tx{col:02d}x{row:02d}"
            prim = tile_mesh(heightmap, info, col, row, PATCH)
            tile = south_up[row * px:(row + 1) * px, col * px:(col + 1) * px]
            buf = io.BytesIO()
            Image.fromarray(tile).save(buf, "PNG")
            prim.material = b.add_material(name, texture=b.add_image_png(buf.getvalue(), name), double_sided=False)
            roots.append(b.add_node(gltf.Node(name=name, mesh=b.add_mesh(name, [prim]), extras={"kind": "terrain"})))
    water = water_mesh(info, [], bounds=(0.0, 0.0, WORLD, WORLD))
    r, g, bl = water_color
    water.material = b.add_material("water", base_color=(r, g, bl, 0.65), blend=True, double_sided=True)
    roots.append(b.add_node(gltf.Node(name="water", mesh=b.add_mesh("water", [water]), extras={"kind": "water"})))
    return b.build(roots)


def quat_y(a: float) -> list[float]:
    """A turn of `a` radians about +y (three.js: counter-clockwise from above)."""
    return [0.0, math.sin(a / 2), 0.0, math.cos(a / 2)]


def quat_mul(a: list, b: list) -> list[float]:
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]


def to_local(cx: float, cz: float, yaw: float, X, Z):
    """Engine (X, Z) into a placed object's frame (lx, lz); `yaw` as `put` turns it."""
    dx, dz = X - cx, Z - cz
    return dx * math.cos(yaw) + dz * math.sin(yaw), dx * math.sin(yaw) - dz * math.cos(yaw)


def stamp(h: np.ndarray, cx: float, cz: float, yaw: float, base: float, pad: tuple, modes=None) -> None:
    """One ground stamp (make_objects.Mesh.pad) of an object at (cx, cz), its
    origin at height `base`, into the lattice `h` (metres, south up)."""
    x0, x1, z0, z1, y0, y1, mode, blend = pad
    if modes and mode not in modes:
        return
    reach = math.hypot(max(abs(x0), abs(x1)), max(abs(z0), abs(z1))) + blend + SPACING
    i0, i1 = max(0, int((cx - reach) / SPACING)), min(DIM - 1, int((cx + reach) / SPACING) + 1)
    j0, j1 = max(0, int((cz - reach) / SPACING)), min(DIM - 1, int((cz + reach) / SPACING) + 1)
    J, I = np.mgrid[j0:j1 + 1, i0:i1 + 1]
    lx, lz = to_local(cx, cz, yaw, I * SPACING, J * SPACING)
    d = np.hypot(np.maximum(np.maximum(x0 - lx, lx - x1), 0), np.maximum(np.maximum(z0 - lz, lz - z1), 0))
    w = np.clip(1 - d / blend, 0, 1) if blend > 0 else (d == 0).astype(float)
    w = w * w * (3 - 2 * w)
    t = base + y0 + (y1 - y0) * np.clip((lz - z0) / ((z1 - z0) or 1), 0, 1)
    cur = h[j0:j1 + 1, i0:i1 + 1]
    new = cur + w * (t - cur)
    if mode == "cut":
        new = np.minimum(cur, new)
    elif mode == "fill":
        new = np.maximum(cur, new)
    h[j0:j1 + 1, i0:i1 + 1] = new


def polyline_sections(pts, step):
    """Engine-metre (start x, start z, bearing, length) pieces of `step` m laid
    along a colour-map polyline; the last of each leg is as long as is left."""
    out = []
    for (ax, ar), (bx, br) in zip(pts, pts[1:]):
        az, bz = WORLD - ar, WORLD - br
        run = math.hypot(bx - ax, bz - az)
        bearing = math.degrees(math.atan2(bx - ax, bz - az))
        for k in range(math.ceil(run / step - 1e-6)):
            f = k * step / run
            out.append((ax + f * (bx - ax), az + f * (bz - az), bearing, min(step, run - k * step)))
    return out


def line_frame(X, Z, pts):
    """Per lattice point: distance to an engine-metre polyline, signed offset
    (+ on the left of its travel), and the arc length of the nearest point."""
    best, side, arc, acc = np.full(X.shape, 1e9), np.zeros(X.shape), np.zeros(X.shape), 0.0
    for a, b in zip(pts, pts[1:]):
        ab = b - a
        L = float(np.hypot(*ab))
        t = np.clip(((X - a[0]) * ab[0] + (Z - a[1]) * ab[1]) / (L * L), 0, 1)
        d = np.hypot(X - a[0] - t * ab[0], Z - a[1] - t * ab[1])
        nearer = d < best
        best = np.where(nearer, d, best)
        side = np.where(nearer, ((Z - a[1]) * ab[0] - (X - a[0]) * ab[1]) / L, side)
        arc = np.where(nearer, acc + t * L, arc)
        acc += L
    return best, side, arc, acc


def _engine(line):
    return np.array([(x, WORLD - r) for x, r in line], float)


def narrow_spit(h: np.ndarray) -> None:
    """The causeway's sand spit cut down to a 14 m bank: today's spit is the
    1942 fill spread by seventy years of sea, and read too wide (the owner,
    2026-12-19). Its ends on the two islands are left alone."""
    pts = _engine(CAUSEWAY)
    J, I = np.mgrid[0:DIM, 0:DIM]
    d, _, arc, total = line_frame(I * SPACING, J * SPACING, pts)
    a0, a1 = np.hypot(*(pts[1] - pts[0])) + 12.0, total - 20.0
    # the bank shelves off to a sand flat 0.8 m under the sea and no deeper; the cut fades in over 15 m at each
    # end and from 45 to 60 m out, so nothing is left standing as a wall
    fade = np.clip((arc - a0) / 15.0, 0, 1) * np.clip((a1 - arc) / 15.0, 0, 1) * np.clip((60.0 - d) / 15.0, 0, 1)
    cap = np.maximum(WATER_LEVEL + 1.27 - np.maximum(0.0, d - 5.0) * 0.45, WATER_LEVEL - 0.8)
    h[:] = np.minimum(h, cap + (1.0 - fade) * 50.0)


def deepen_basin(h: np.ndarray) -> None:
    """The water off the quays dredged to 3 m: the sand bars that came up to
    the surface in the berths go (the owner, 2026-12-19)."""
    J, I = np.mgrid[0:DIM, 0:DIM]
    for line in QUAYS:
        d, side, arc, total = line_frame(I * SPACING, J * SPACING, _engine(line))
        w = np.clip((40.0 - d) / 15.0, 0, 1) * (side > 2.0) * (arc > 1.0) * (arc < total - 1.0) * (h < WATER_LEVEL + 0.3)
        # right off the face, any bank goes under too, dry or not (the sand by the pier, owner 2026-12-19)
        w = np.maximum(w, np.clip((22.0 - d) / 8.0, 0, 1) * (side > 0.5) * (arc > 3.0) * (arc < total - 3.0))
        h[:] = np.minimum(h, h * (1 - w) + (WATER_LEVEL - 3.0) * w)


QUAY_DECK, QUAY_BACK, QUAY_FOOT, QUAY_WALL = 1.2, 5.0, -5.0, 0.9
# Retail statics set into a slope whose hill is cut back round them (`locate`), so their doors can be reached
DUG_OUT = {"bunker1_M1"}


def offset_line(pts: np.ndarray, d: float) -> np.ndarray:
    """A polyline (glTF x, z) moved `d` m to its right, mitred at each bend."""
    seg = np.diff(pts, axis=0)
    seg /= np.linalg.norm(seg, axis=1, keepdims=True)
    right = np.stack([-seg[:, 1], seg[:, 0]], axis=1)
    n = np.vstack([right[:1], right[:-1] + right[1:], right[-1:]])
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    cos = np.ones(len(pts))
    cos[1:-1] = np.einsum("ij,ij->i", n[1:-1], right[:-1])
    return pts + n * (d / np.maximum(cos, 0.35))[:, None]


def quay_line(line) -> "mo.Mesh":
    """The concrete quay along a colour-map polyline with the sea on its left,
    as one mesh: wall face, coping, deck slab and back skirt laid on mitred
    offsets, so the bends meet without overlaps or wedges. Flush deck (no kerb),
    so the wharf, jetty and slips join it level; bollards every 12 m."""
    m = mo.Mesh("gav_quay_line")
    g = np.array([(x, r - WORLD) for x, r in line], float)        # glTF x, z
    # the land is on the right in glTF's x-z (its z is the map's row), so offsets go right
    top, foot = WATER_LEVEL + QUAY_DECK, WATER_LEVEL + QUAY_FOOT
    lines = {d: offset_line(g, d) for d in (0.0, QUAY_WALL, QUAY_BACK)}
    def strip(mat, a, ya, b, yb):
        for i in range(len(g) - 1):
            pts = [(a[i][0], ya, a[i][1]), (a[i + 1][0], ya, a[i + 1][1]),
                   (b[i + 1][0], yb, b[i + 1][1]), (b[i][0], yb, b[i][1])]
            m.tris(mat, pts, [(0, 1, 2), (0, 2, 3), (0, 2, 1), (0, 3, 2)])
    f, w, b = lines[0.0], lines[QUAY_WALL], lines[QUAY_BACK]
    strip("seawall", f, foot, f, top)                     # the face
    strip("stone", f, top, w, top)                         # coping, its own colour
    strip("seawall", w, top, b, top)                      # the deck
    strip("seawall", b, top, b, top - 1.6)                # the back skirt
    strip("seawall", w, foot, w, top - 0.3)               # the wall's back, under the deck
    for end in (0, -1):                                    # end caps
        pts = [(f[end][0], foot, f[end][1]), (f[end][0], top, f[end][1]), (b[end][0], top, b[end][1]),
               (b[end][0], top - 1.6, b[end][1]), (w[end][0], top - 1.6, w[end][1]), (w[end][0], foot, w[end][1])]
        m.tris("seawall", pts, [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 5), (0, 2, 1), (0, 3, 2), (0, 4, 3), (0, 5, 4)])
    run, gap = 0.0, 12.0
    for i in range(len(g) - 1):
        a, c = g[i], g[i + 1]
        L = float(np.linalg.norm(c - a))
        u = (c - a) / L
        r = np.array([-u[1], u[0]])
        t = (gap - run % gap) % gap or (2.0 if i == 0 else 0.0)
        while t < L - 1.5:
            if t > 1.5:
                p = a + u * t + r * 0.6
                m.cyl("steel", (p[0], top, p[1]), 0.22, 0.5, sides=8)
                q = a + u * t - r * 0.15
                m.box("wood", (q[0], top - 1.4, q[1]), (0.3, 3.0, 0.3), collide=False)
            t += gap
        ts = np.arange((6.0 - run) % gap, L - 1.5, gap)     # ladders up out of the sea, midway between two fenders,
        run += L
        for t in ts[ts > 1.5]:
            x, z = a + u * t
            m.sea_ladder(x, QUAY_DECK, z, math.degrees(math.atan2(-r[0], -r[1])), sea=WATER_LEVEL)
    return m


def mole_line(line, W=4.0) -> "mo.Mesh":
    """A straight concrete mole from the beach out (structures.py MOLES): a walled block with a stone coping, bollards
    along it, ladders up both sides where there is sea to climb out of."""
    m = mo.Mesh("gav_mole")
    (ax, ar), (bx, br) = line
    a, c = np.array([ax, ar - WORLD]), np.array([bx, br - WORLD])
    L = float(np.linalg.norm(c - a))
    u = (c - a) / L
    yaw = math.degrees(math.atan2(u[0], u[1]))
    at = lambda lx, y, lz: np.array([a[0], WATER_LEVEL + y, a[1]]) + mo.R(yaw) @ np.array([lx, 0.0, lz])    # noqa: E731
    m.box("seawall", at(0, (QUAY_DECK + QUAY_FOOT) / 2, L / 2), (W, QUAY_DECK - QUAY_FOOT, L), mo.R(yaw))
    for side in (-1, 1):
        m.box("stone", at(side * (W / 2 - 0.2), QUAY_DECK + 0.02, L / 2), (0.5, 0.14, L + 0.06), mo.R(yaw))
    for k, t in enumerate(np.arange(22.0, L - 6.0, 11.0)):
        p = at(0.0, 0.0, t)
        side = 1 if k % 2 else -1
        q = at(side * (W / 2 - 0.45), QUAY_DECK + 0.08, t)
        m.cyl("steel", q, 0.2, 0.45, sides=8)
        e = at(side * (W / 2 + 0.05), 0.0, t + 4.0)
        m.sea_ladder(e[0], QUAY_DECK + 0.09, e[2], yaw + side * 90.0, sea=WATER_LEVEL)
    return m


def causeway_stones(runs, h) -> "mo.Mesh":
    """The causeway's sides: rough stone laid down both slopes of the fill, from the road's edge into the sea, on the
    ground as it is. No deck: the road is the fill's own coral and dirt."""
    m = mo.Mesh("gav_causeway_stones")
    ground = lattice_heights(h)
    road = _engine(CAUSEWAY)
    rng = np.random.default_rng(19)
    for run in runs:
        for (ax, az), (bx, bz) in zip(run, run[1:]):
            L = math.hypot(bx - ax, bz - az)
            if L < 0.5:
                continue
            ux, uz = (bx - ax) / L, (bz - az) / L
            for side in (-1, 1):
                for off, size, step in ((3.9, 0.75, 0.75), (4.8, 1.05, 0.95), (5.9, 1.25, 1.15), (7.1, 1.4, 1.5)):
                    for t in np.arange(rng.uniform(0, step) - 1.5, L + 1.5, step):
                        d, s = side * (off + rng.uniform(-0.25, 0.25)), size * rng.uniform(0.75, 1.3)
                        x, z = ax + ux * (t + rng.uniform(-0.2, 0.2)) - uz * d, az + uz * t + ux * d
                        y = float(ground(np.array([x]), np.array([z]))[0])
                        # on the islands the road runs out onto the ground: only its edging there, and not where it ends
                        if y < WATER_LEVEL - 2.5 or y > WATER_LEVEL + 1.45 or (off > 4.5 and y > WATER_LEVEL + 1.23):
                            continue
                        if line_frame(np.array(x), np.array(z), road)[0] < 3.6:   # on another leg's road (a turn's inside)
                            continue
                        # no collision: the bots' car map widens every collider by 4 m, and rocks 3.9 m out shut the 7 m road
                        m.rock("cliff", (x, y + (0.02 if off < 4 else 0.12) * s, -z), (s, s * 0.75, s * rng.uniform(0.8, 1.2)), rng,
                               collide=False)
    return m


def lattice_heights(h: np.ndarray):
    """`height_at` over arrays of engine x, z."""
    def fn(x, z):
        u, v = np.asarray(x, float) / SPACING, np.asarray(z, float) / SPACING
        i, j = np.floor(u).astype(int), np.floor(v).astype(int)
        fu, fv = u - i, v - j
        q = lambda a, c: h[np.clip(c, 0, DIM - 1), np.clip(a, 0, DIM - 1)]   # noqa: E731
        return ((1 - fu) * (1 - fv) * q(i, j) + fu * (1 - fv) * q(i + 1, j)
                + (1 - fu) * fv * q(i, j + 1) + fu * fv * q(i + 1, j + 1))
    return fn


PORTAL_COVER = 6.0   # m of hill over a portal's floor: dug in until a 2.65 m tunnel has 3 m of rock over it
TRENCH_HALF = 2.6    # m: half the hole a portal's trench is cut in, wall top to wall top
LIP = 0.9            # m the piece's rim laps over the ground round the hole
APRON = 12.0         # m of level ground in front of a trench's mouth
STONE = "../../textures/e0/e0805d863f3aa2ff6339e3275950ac36.jpg"   # stn_Eur_pac_S, the Pacific boulders' own


def dig_portals(h: np.ndarray, system: dict) -> tuple[dict, list]:
    """Each mouth of a cave system as the Japanese dug theirs: a trench cut
    level into the slope from where the mouth meets the ground, on into the
    hill until there is a roof's worth of rock over it, and the tunnel's portal
    there in a steep face. The ground is left as it is: the trench is a hole
    in it that portal_piece fills. Gives the system with its mouths moved to
    their portals, and the portals."""
    hf = lattice_heights(h)
    g = lambda x, z: float(hf(np.array([x]), np.array([z]))[0])   # noqa: E731
    nodes, portals = dict(system["nodes"]), []
    for a, b in system["tunnels"]:
        for inner, mouth in ((a, b), (b, a)):
            if system["nodes"][mouth][3] != "mouth":
                continue
            I = np.array([system["nodes"][inner][0], WORLD - system["nodes"][inner][1]], float)
            M = np.array([system["nodes"][mouth][0], WORLD - system["nodes"][mouth][1]], float)
            def trench(M):
                """How far in from M, toward the room, the hill stands PORTAL_COVER over M's floor."""
                run = float(np.linalg.norm(M - I))
                d, fy, s, far = (M - I) / run, g(*M) - 0.3, 0.0, run - 10.0    # the tunnel keeps its straight 8 m
                while s < far and g(*(M - d * s)) - fy < PORTAL_COVER:
                    s += 0.5
                return s if s < far else 1e3
            # Dug where the slope is steepest near the mark, up to 24 m in and 30 degrees round the room: the
            # shortest trench (2026-12-20, the steeper hills)
            R, at = math.hypot(*(M - I)), math.atan2(*(M - I))
            spots = [(abs(turn), in_, I + (R - in_) * np.array([math.sin(at + math.radians(turn)), math.cos(at + math.radians(turn))]))
                     for turn in range(-30, 31, 5) for in_ in np.arange(0.0, max(1.0, min(24.0, R - 14.0)), 1.0)]
            M = min(spots, key=lambda c: trench(c[2]) + 0.15 * c[1] + 0.1 * c[0])[2]
            d, fy, s = (M - I) / np.linalg.norm(M - I), g(*M) - 0.3, trench(M)
            assert s <= 12.0, f"{mouth}: no roof within 12 m of the slope (dug {s:.1f}): move its mark to a steeper face"
            P = M - d * s
            # the ground in front levelled to the floor (filled where the slope falls away: the spoil's
            # terrace), so a man runs straight in, widening out from the trench's mouth
            reach = s + 26.0
            i0, i1 = max(0, int((P[0] - reach) / SPACING)), min(DIM - 1, int((P[0] + reach) / SPACING) + 1)
            j0, j1 = max(0, int((P[1] - reach) / SPACING)), min(DIM - 1, int((P[1] + reach) / SPACING) + 1)
            J, Ii = np.mgrid[j0:j1 + 1, i0:i1 + 1]
            X, Z = Ii * SPACING - P[0], J * SPACING - P[1]
            ax, lat = X * d[0] + Z * d[1], np.abs(X * d[1] - Z * d[0])
            half = TRENCH_HALF + 1.5 + 0.35 * np.maximum(0, ax - s)
            out = np.hypot(np.maximum(np.maximum(3.0 * (s - 1.0 - ax), ax - (s + APRON)), 0), np.maximum(lat - half, 0))
            w = np.clip(1 - out / 8.0, 0, 1)                # fades over 8 m to the sides and out, under 3 m into the hill
            w = w * w * (3 - 2 * w)
            target = fy - 0.03 - 0.02 * np.maximum(0, ax - s)
            cur = h[j0:j1 + 1, i0:i1 + 1]
            h[j0:j1 + 1, i0:i1 + 1] = cur + w * (target - cur)
            nodes[mouth] = (float(P[0]), WORLD - float(P[1]), fy - WATER_LEVEL, "mouth")
            portals.append({"name": mouth, "x": float(P[0]), "z": float(P[1]), "y": fy, "d": d, "dug": s})
            print(f"  portal {mouth} at ({P[0]:.1f}, {P[1]:.1f}) facing ({d[0]:.2f}, {d[1]:.2f}): dug {s:.1f} m into the slope, floor {fy - WATER_LEVEL:.1f} m over the sea")
    return {**system, "nodes": nodes}, portals


ROCK_MID, ROCK_HALF = (-0.18, -2.38), 4.9         # Stones_Pacif_L_m1 at scale 1: its middle off its origin, its reach


def portal_rocks(h: np.ndarray, portal: dict, rng) -> list:
    """Two of the level's stone piles (Stones_Pacif_L_m1) either side of a
    portal's apron, on its levelled ground: the spoil tipped from the dig."""
    P, d, s = np.array([portal["x"], portal["z"]]), portal["d"], portal["dug"]
    side = np.array([d[1], -d[0]])
    out = []
    for sgn in (-1, 1):
        k = rng.uniform(0.28, 0.38)
        c = P + d * (s + rng.uniform(5.0, 8.0)) + side * sgn * (TRENCH_HALF + 4.5 + ROCK_HALF * k * 0.5)
        yaw = float(rng.uniform(0, 2 * math.pi))
        ox, oz = ROCK_MID[0] * k, ROCK_MID[1] * k
        ex, ez = ox * math.cos(yaw) + oz * math.sin(yaw), ox * math.sin(yaw) - oz * math.cos(yaw)
        out.append((ROCK, float(c[0] - ex), float(height_at(h, *c) + 0.05), float(c[1] - ez), yaw, float(k)))
    return out


def portal_cut(p: dict) -> tuple:
    """The hole (caves.build `cuts`) a portal's piece fills: from just behind its face out past the trench."""
    return (p["x"], p["z"], p["d"], -0.8, p["dug"] + 1.5, TRENCH_HALF + 0.3)


def portal_piece(m: "mo.Mesh", ground, p: dict, rng) -> None:
    """A portal as dug: one body of rock, sculpted as the cliffs are, with the trench and the tunnel's arch cut out of
    it. It stands a little over the ground on every side of the hole and runs down into it, so the one closed skin
    has no seam to see under. `ground` gives the ground's height at engine x, z arrays."""
    P, d, fy, s = np.array([p["x"], p["z"]]), p["d"], p["y"], p["dug"]
    side = np.array([d[1], -d[0]])
    step, seed = 0.3, int(rng.integers(1 << 30))
    noise = lambda Q, cell, k: cliff_kit._noise(Q, cell, seed + k)              # noqa: E731
    out_w, back, end = TRENCH_HALF + 2.0, -4.0, s + 3.3  # the block's half width, its back and its front
    plan = cliff_kit._grid([-out_w - 0.6, 0.0, back - 0.6], [out_w + 0.6, 0.0, end + 0.6], step)
    lat, ax = plan[:, 0, :, 0], plan[:, 0, :, 2]
    g = ground((P[0] + d[0] * ax + side[0] * lat).ravel(), (P[1] + d[1] * ax + side[1] * lat).ravel()).reshape(lat.shape) - fy
    g = ndimage.maximum_filter(g, 5)                     # over the ground at its steepest too
    Q = cliff_kit._grid([-out_w - 0.6, -1.5, back - 0.6], [out_w + 0.6, float(g.max()) + 2.4, end + 0.6], step)
    x, y, a = Q[..., 0], Q[..., 1], Q[..., 2]
    # the block: up to over the ground round the hole, down into it at its edges
    edge = np.maximum(np.maximum(np.abs(lat) - (TRENCH_HALF + 0.7), -2.2 - ax), 0)
    top = (np.maximum(g, 0) + 0.55 - 1.1 * edge)[:, None, :] + 0.45 * noise(Q * [1, 0, 1], 1.7, 1)
    rock = np.maximum(np.maximum(y - top, np.abs(x) - out_w), np.maximum(back - a, a - end))
    # its faces bedded: shelves every metre and a half, broken by waves
    beds = 0.22 * np.abs(np.sin(math.pi * (y + 0.5 * noise(Q, 4.0, 2)) / 1.5)) + 0.35 * noise(Q, 1.5, 3) + 0.15 * noise(Q, 0.7, 4)
    floor = 0.05 + 0.05 * noise(Q * [1, 0, 1], 0.9, 5) - 0.4 * np.clip((a - s - 2.2) / 0.7, 0, 1)   # under the ground, out past the hole
    tall = np.maximum(g[lat.shape[0] // 2, np.argmin(np.abs(ax[0]))], 4.0)
    trench = np.maximum(np.abs(x) - np.minimum(1.45 + 0.85 * np.clip(y / tall, 0, 1.2) ** 0.8 + beds, TRENCH_HALF), 0.15 + 0.09 * y + beds - a)   # the face leans back
    rx, cy, ry = cave_kit.TUNNEL
    bore = np.hypot(x, (y - cy) * rx / ry) - (rx - 0.05 + 0.25 * np.clip((a + 0.8) / 1.2, 0, 1) * (1 + noise(Q, 0.9, 6)))   # its lip worn
    F = np.maximum(rock, -np.maximum(np.minimum(trench, np.maximum(bore, a - 1.5)), floor - y))
    V, T, N = cave_kit.surface_nets(-F, Q[0, 0, 0], step)
    c = V[T].mean(axis=1)
    gc = ndimage.map_coordinates(g, [(c[:, 0] - lat[0, 0]) / step, (c[:, 2] - ax[0, 0]) / step], order=1, mode="nearest")
    hole = (np.abs(c[:, 0]) < TRENCH_HALF + 0.8) & (c[:, 2] > -1.4)
    T = T[~((c[:, 2] < -2.6) & (np.abs(c[:, 0]) < rx + 0.6) & (c[:, 1] < 3.2) | (c[:, 1] < -0.9) | (c[:, 1] < gc - 1.6) & ~hole
            & (np.hypot(c[:, 0], c[:, 1] - cy) > ry + 0.4))]
    G = np.stack([P[0] + d[0] * V[:, 2] + side[0] * V[:, 0], fy + V[:, 1], -(P[1] + d[1] * V[:, 2] + side[1] * V[:, 0])], -1)
    GN = np.stack([d[0] * N[:, 2] + side[0] * N[:, 0], N[:, 1], -(d[1] * N[:, 2] + side[1] * N[:, 0])], -1)
    T = T[:, ::-1]                                       # (across, up, out) is a mirrored frame
    up, c = N[T].mean(axis=1)[:, 1], V[T].mean(axis=1)
    dirt = (c[:, 1] < 0.45) & (up > 0.6)                 # trodden earth, up the toe of the walls as far as it lies
    moss = ~dirt & (up > 0.72) & (c[:, 1] > 2.0)
    m.look = m._look()                                   # one texture offset for the whole piece
    for mat, sel in (("cave_floor", dirt), ("cliff_top", moss), ("cliff", ~dirt & ~moss)):
        used, inv = np.unique(T[sel], return_inverse=True)
        if len(used):
            m.tris(mat, G[used], inv.reshape(-1, 3), normals=GN[used])
    m.look = None


def paint_portals(colormap: np.ndarray, h: np.ndarray, portals: list, trail_m: np.ndarray, rock_m: np.ndarray) -> None:
    """The ground at the cave mouths, as dug: trodden earth fanning out of each trench and thinning into the grass,
    its edge broken by noise; the steep banks beside it bare rock. Added to the amounts the grass keeps off."""
    n = colormap.shape[0]
    k = n / WORLD
    hs = lattice_heights(h)
    for q, p in enumerate(portals):
        R = p["dug"] + 24.0
        j0, j1, i0, i1 = (int(v * k) for v in (WORLD - p["z"] - R, WORLD - p["z"] + R, p["x"] - R, p["x"] + R))
        J, I = np.mgrid[j0:j1, i0:i1]
        X, Z = (I + 0.5) / k, WORLD - (J + 0.5) / k
        a = (X - p["x"]) * p["d"][0] + (Z - p["z"]) * p["d"][1] - p["dug"]
        lat = np.abs((X - p["x"]) * p["d"][1] - (Z - p["z"]) * p["d"][0])
        rough = terrain_shape.value_noise(J.shape, 2.6 * k, 500 + q) + 0.5 * terrain_shape.value_noise(J.shape, 0.7 * k, 600 + q)
        out = np.hypot(np.maximum(lat - 1.2, 0) / (2.2 + 0.10 * np.maximum(a, 0)), np.maximum(a, 0) / 13.0)
        earth = np.clip(1.15 - out + 0.4 * rough, 0, 1) * np.clip((a + p["dug"] + 2.0) / 2.0, 0, 1) * (a < 22.0)
        earth = earth * earth * (3 - 2 * earth)
        x, z = X.ravel(), Z.ravel()
        slope = np.hypot(hs(x + 1, z) - hs(x - 1, z), hs(x, z + 1) - hs(x, z - 1)).reshape(J.shape) / 2
        bank = np.clip((slope - 0.55 + 0.15 * rough) / 0.35, 0, 1) * np.clip((R - np.hypot(X - p["x"], Z - p["z"])) / 8.0, 0, 1)
        win = colormap[j0:j1, i0:i1].astype(float)
        win += (bank * 0.9)[..., None] * (np.array([140, 130, 108.0]) * (1 + 0.16 * rough)[..., None] - win)
        win += (earth * 0.9)[..., None] * (np.array([126, 104, 76.0]) * (1 + 0.10 * rough)[..., None] - win)
        colormap[j0:j1, i0:i1] = np.clip(win, 0, 255).astype(np.uint8)
        trail_m[j0:j1, i0:i1] = np.maximum(trail_m[j0:j1, i0:i1], earth)
        rock_m[j0:j1, i0:i1] = np.maximum(rock_m[j0:j1, i0:i1], bank)


BULGE, BOCAGE = "battle_of_the_bulge", "bocage"
FENCE, GAZALA = "eu_fence_m1", "gazala"          # Gazala's thin rail fence, 15.75 m a panel
# Interiors (2026-12-19), in a building's own frame: x across (-x its back wall,
# +x its open front and doors), z along it, metres off its middle on its floor.
# Rows: (template, donor, x, z, facing (local direction of the template's +z), lift over the floor).
_X, _NX, _Z, _NZ = (1, 0), (-1, 0), (0, 1), (0, -1)
MATS = [("Pacifbed_M1", GUAD, -2.2, z, _X, 0.0) for z in np.arange(-9.0, 7.1, 1.75)]
# The lockers' models have no back (their front, the doors and the heal point, is -z): each stands back to a blank wall.
INTERIORS = {
    "gav_house_long": (1.0, 9.85, MATS + [         # barracks: sleeping mats down the back wall
        ("militable_m1", GUAD, 1.6, 0.0, _Z, 0.0),
        ("milichair_m1", GUAD, 1.0, -1.15, _Z, 0.0), ("milichair_m1", GUAD, 2.2, -1.15, _Z, 0.0),
        ("milichair_m1", GUAD, 1.0, 1.15, _NZ, 0.0), ("milichair_m1", GUAD, 2.2, 1.15, _NZ, 0.0),
        ("mililocker_m1", GUAD, 1.4, -9.47, _Z, 0.0), ("mililocker_m1", GUAD, 1.4, 9.47, _NZ, 0.0),
        ("Ammobox", GUAD, 2.6, -7.6, _X, 0.0), ("mediclocker", GUAD, -1.75, 9.47, _Z, 0.0)]),
    "gav_house_medium": (1.0, 5.85, [              # an office and store
        ("militable_m1", GUAD, -1.8, -3.0, _Z, 0.0),
        ("milichair_m1", GUAD, -2.4, -1.85, _NZ, 0.0), ("milichair_m1", GUAD, -1.2, -1.85, _NZ, 0.0),
        ("mililocker_m1", GUAD, -2.97, 0.0, _X, 0.0),          # the back wall between two windows
        ("Military_boxW3_M1", GUAD, -2.6, 4.9, _X, 0.0), ("Military_boxW3_M1", GUAD, -2.6, 4.9, _X, 0.65),
        ("Military_boxW3_M1", GUAD, -2.6, 4.1, _X, 0.0),
        ("mediclocker", GUAD, 1.8, -5.47, _NZ, 0.0),
        ("Patable_M1", GUAD, 1.0, 3.4, _Z, 0.0), ("Pajar1_M1", GUAD, 2.6, 5.2, _Z, 0.0)]),
    "gav_house_small": (0.6, 2.85, [
        ("Pacifbed_M1", GUAD, -1.2, -0.2, _Z, 0.0), ("mediclocker", GUAD, -0.8, 2.47, _Z, 0.0),
        ("Military_boxW3_M1", GUAD, 1.2, -2.2, _X, 0.0), ("Pajar1_M1", GUAD, 1.6, 2.3, _Z, 0.0)]),
    "gav_wireless_hut": (0.6, 2.35, [
        ("militable_m1", GUAD, -0.8, 0.0, _X, 0.0), ("milichair_m1", GUAD, 0.4, 0.0, _NX, 0.0)]),
    # The big square house by the slips as a command post (2026-12-20): a conference table off the door lane (z -0.65..0.65,
    # both doors), two desks, lockers on the blank stretches of wall (windows at z +-3.6 front and back, x 0 and +-3.6
    # on the ends), the stores in two corners. Inner wall faces at +-6.85.
    "gav_house_square": (1.0, 6.85, [
        ("militable_m1", GUAD, -1.2, -3.2, _Z, 0.0), ("militable_m1", GUAD, 1.2, -3.2, _Z, 0.0),
        *[("milichair_m1", GUAD, x, z, d, 0.0) for x in (-1.8, -0.6, 0.6, 1.8) for z, d in ((-4.35, _Z), (-2.05, _NZ))],
        ("militable_m1", GUAD, -3.6, 4.2, _Z, 0.0), ("milichair_m1", GUAD, -4.2, 3.05, _Z, 0.0), ("milichair_m1", GUAD, -3.0, 3.05, _Z, 0.0),
        ("militable_m1", GUAD, 3.6, 4.2, _Z, 0.0), ("milichair_m1", GUAD, 3.0, 3.05, _Z, 0.0), ("milichair_m1", GUAD, 4.2, 3.05, _Z, 0.0),
        ("mililocker_m1", GUAD, -6.47, 1.9, _X, 0.0), ("mililocker_m1", GUAD, -6.47, 5.6, _X, 0.0),
        ("mililocker_m1", GUAD, 6.47, 1.9, _NX, 0.0), ("mililocker_m1", GUAD, 6.47, -1.9, _NX, 0.0),
        ("mililocker_m1", GUAD, 1.8, 6.47, _NZ, 0.0), ("mililocker_m1", GUAD, -1.8, 6.47, _NZ, 0.0),
        ("mediclocker", GUAD, -5.6, 6.47, _Z, 0.0),
        ("Military_boxW3_M1", GUAD, 5.9, -5.9, _X, 0.0), ("Military_boxW3_M1", GUAD, 5.9, -5.9, _X, 0.65),
        ("Military_boxW3_M1", GUAD, 5.9, -5.1, _X, 0.0), ("Ammobox", GUAD, 5.6, 6.0, _NZ, 0.0),
        ("Patable_M1", GUAD, -5.8, -5.6, _Z, 0.0), ("Pajar1_M1", GUAD, -5.9, -4.3, _Z, 0.0)]),
    "gav_workshop": (0.15, None, [                 # the engine shops: stores and ammo by the far wall
        *[("Military_boxW3_M1", GUAD, x, -9.3, _X, lift) for x in (-3.8, -3.0, -2.2) for lift in (0.0, 0.65)],
        # stores at the far wall, the front half kept clear for the carrier and the jeep parked in it, out of the 10 m
        # door
        ("cabledrm_m1", GUAD, 4.6, -4.0, _X, 0.0), ("militable_m1", GUAD, 1.0, -8.3, _X, 0.0),
        ("Ammobox", GUAD, 4.4, -9.0, _Z, 0.0), ("Ammobox", GUAD, 5.4, -9.0, _Z, 0.0),
        ("planeeng_M1", ALAM, 0.5, -6.0, _X, 0.0)]),   # a flying-boat engine in for overhaul
    # Nothing in the front half (2026-12-21): the bots' car map widens a crate by 4 m, and the stacks and an engine
    # that stood beside the parked pair shut the store across its middle, so a bot drove the jeep deeper in, not out.
}
# The map hung inside (Papaint_M1, the Pacific farms' wall hanging: a screen
# painting over a map), on an end wall left of its window, 1.5 m up.
PAINTING = ("Papaint_M1", GUAD)
# Models whose front is -z (doors, a chair's seat edge): the rows give the way their +z points, so these turn 180.
FRONT_NZ = {"mililocker_m1", "milichair_m1"}
# The night's lamps by building (bake_gavutu.py --night): (lamp, floor over the origin, its hanging point over the floor,
# spots in the building's frame). Ruins get none; their wiring went with the roof.
LAMPS_IN = {          # lamp, floor, [(x, z, mount over the floor: the roof or truss over that spot, so nothing hangs in air)]
    "gav_house_long": ("gav_lamp_pendant", 1.0, [(0.3, -5.0, 4.52), (0.3, 5.0, 4.52)]),
    "gav_house_medium": ("gav_lamp_pendant", 1.0, [(0.0, 0.0, 4.38)]),
    "gav_house_small": ("gav_lamp_pendant", 0.6, [(0.0, 0.0, 3.48)]),
    "gav_wireless_hut": ("gav_lamp_pendant", 0.6, [(0.0, 0.0, 3.37)]),
    "gav_house_square": ("gav_lamp_pendant", 1.0, [(0.0, -3.2, 3.34), (0.0, 4.2, 3.34)]),
    "gav_workshop": ("gav_lamp_reflector", 0.15, [(0.0, -6.0, 6.09), (0.0, 0.0, 4.58), (0.0, 6.0, 6.09)]),
    "gav_power_station": ("gav_lamp_reflector", 0.15, [(1.5, -3.0, 4.08), (1.5, 3.0, 4.08)]),
    "gav_boathouse": ("gav_lamp_reflector", 1.0, [(0.0, 7.0, 5.44)]),
}
POLE_R = 0.14          # telepole_M1's radius at 5.6 m, about: the bracket's strap sits on its face
HALL_STORES = ["Ammobox", "Military_boxW3_M1", "cabledrm_m1", "Military_boxW3_M1", "militable_m1",
               "Pacifbed_M1", "Ammobox", "Military_boxW3_M1"]


def _qrot(q, v):
    u, w = np.array(q[:3], float), q[3]
    v = np.asarray(v, float)
    return v + 2 * np.cross(u, np.cross(u, v) + w * v)


def free_spot(h, x, z, placed, over_caves, what, gap=3.5):
    """The nearest spot to (x, z) clear of everything built (`placed` circles),
    off the caves' roofs and holes, dry and level enough for a vehicle."""
    for r in np.arange(0.0, 40.0, 2.0):
        for a in np.linspace(0, 2 * math.pi, max(1, int(r * 1.5)), endpoint=False):
            cx, cz = x + r * math.cos(a), z + r * math.sin(a)
            y = height_at(h, cx, cz)
            if y < WATER_LEVEL + 0.8:
                continue
            if max(abs(height_at(h, cx + dx, cz + dz) - y) for dx, dz in ((3, 0), (-3, 0), (0, 3), (0, -3))) > 0.9:
                continue
            if any(math.hypot(cx - px, cz - pz) < pr + gap for px, pz, pr in placed):
                continue
            if any(t.query_ball_point((cx, cz), 6.0, return_length=True) for t in over_caves):
                continue
            return cx, cz
    raise SystemExit(f"{what}: no open level ground within 40 m")


def cave_routes(h, caves, systems, portals) -> list:
    """The bots' way through the caves (viewer-4x/nav-caves.js), in the viewer's frame (x, y, -z): each tunnel's
    floor line, each hall (its floor's centre and a radius), each portal's face and the open ground past its trench.
    The bots' map holds one height a cell, the hill's; under it these are all they have (2026-12-19)."""
    out = []
    for system, cave in zip(systems, caves):
        v = lambda p: [round(float(p[0]), 2), round(float(p[1]), 2), round(-float(p[2]), 2)]
        flag = next((f[1] for f in FLAGS if f[0] == system.get("flag")), None)
        halls = [[*v(cave["halls"][k]), round(min(system["nodes"][k][4], system["nodes"][k][5]) / 2 - 1.0, 2)]
                 for k in cave["halls"]]
        lines = [[v(q) for q in line] for line in cave["lines"]]
        ends = [ln[i] for ln in lines for i in (0, -1)]
        mouths = []
        for pt in portals:
            face = min(ends, key=lambda e: math.hypot(e[0] - pt["x"], e[2] + pt["z"]))
            if math.hypot(face[0] - pt["x"], face[2] + pt["z"]) > 3.0:
                continue                                 # another system's portal
            ox, oz = pt["x"] + pt["d"][0] * (pt["dug"] + 3.0), pt["z"] + pt["d"][1] * (pt["dug"] + 3.0)
            mouths.append({"name": pt["name"], "face": face, "out": v((ox, height_at(h, ox, oz), oz))})
        out.append({"name": system["name"], "flag": flag, "halls": halls, "lines": lines, "mouths": mouths})
    return out


def dress(h, placed_items, source, caves, systems, portals) -> str:
    """The level's dressing: retail props in the buildings, at the flags, round
    the MG posts, along the fences, in the cave halls and at the portals. Adds
    to `placed_items`; says how many went where."""
    count = {}
    def put(name, level, x, z, bearing, floor, clear=0.0, centre_y=None, scale=None, tag="other", tilt=None,
            origin_y=None):
        src, _, i = source(name, level)
        own = src["nodes"][i].get("rotation")
        if own and abs(own[0]) + abs(own[2]) < 0.01:   # only where the donor placed it, not how the model sits
            own = None
        lo, hi = subtree_bounds(src, i)
        corners = np.array([[a, b, c] for a in (lo[0], hi[0]) for b in (lo[1], hi[1]) for c in (lo[2], hi[2])])
        if own:
            corners = np.array([_qrot(own, c) for c in corners])
        sy = scale[1] if scale else 1.0
        y0, y1 = corners[:, 1].min() * sy, corners[:, 1].max() * sy
        y = centre_y - (y0 + y1) / 2 if centre_y is not None else floor - y0
        if origin_y is not None:
            y = origin_y
        placed_items.append({"name": name, "level": level, "x": float(x), "z": float(z),
                             "yaw": math.radians(180.0 - bearing), "y": float(y), "scale": scale, "tilt": tilt,
                             "own": own, "clear": (float(x), float(z), clear)})
        count[tag] = count.get(tag, 0) + 1
    def ground(x, z, r=0.8):
        return min(height_at(h, x + dx, z + dz) for dx, dz in ((0, 0), (r, 0), (-r, 0), (0, r), (0, -r)))
    def slope(x, z, bearing, r=0.7):
        """(pitch, roll) that lay a template turned to `bearing` on the ground's slope there."""
        yaw = math.radians(180.0 - bearing)
        at = lambda lx, lz: height_at(h, x + lx * math.cos(yaw) + lz * math.sin(yaw), z + lx * math.sin(yaw) - lz * math.cos(yaw))  # noqa: E731
        return (-math.atan2(at(0, r) - at(0, -r), 2 * r), math.atan2(at(r, 0) - at(-r, 0), 2 * r))
    mask = np.asarray(Image.open(SOURCE / "grass_mask.png").convert("L"))
    causeway_pts = _engine(CAUSEWAY)
    mk = mask.shape[0] / WORLD
    def off_road(x, z, what):
        """The nearest grassy spot: off the roads and beaches (the grass mask's bare ground)."""
        for r in np.arange(0.0, 16.0, 1.0):
            for a in np.linspace(0, 2 * math.pi, max(1, int(r * 2)), endpoint=False):
                cx, cz = x + r * math.cos(a), z + r * math.sin(a)
                if (mask[int((WORLD - cz) * mk), int(cx * mk)] >= 160 and height_at(h, cx, cz) > WATER_LEVEL + 0.5
                        and line_frame(np.array(cx), np.array(cz), causeway_pts)[0] > 6.0):
                    return cx, cz
        print(f"  {what}: no grass within 16 m, left where it is")
        return x, z
    # in the buildings
    for it in [it for it in placed_items if it["name"] in INTERIORS]:
        f, end, rows = INTERIORS[it["name"]]
        c, s_ = math.cos(it["yaw"]), math.sin(it["yaw"])
        w = lambda lx, lz: (it["x"] + lx * c + lz * s_, it["z"] + lx * s_ - lz * c)      # noqa: E731
        bear = lambda d: math.degrees(math.atan2(d[0] * c + d[1] * s_, d[0] * s_ - d[1] * c))   # noqa: E731
        floor = it["y"] + f
        for name, level, lx, lz, facing, lift in rows:
            put(name, level, *w(lx, lz), bear(facing) + (180.0 if name in FRONT_NZ else 0.0), floor + lift, tag="interiors")
        if end:                                          # the hanging, both ways round: whichever faces the room shows
            for k, d in ((0.03, _X), (0.045, _NX)):
                put(*PAINTING, *w(-2.0 if it["name"] != "gav_house_small" else 0.0, -end + k), bear(d), 0.0,
                    centre_y=floor + 1.5, tag="maps")
    # the night's electric lamps (2026-12-21): pendants in the houses, dish reflectors in the sheds, in each building's
    # own frame (x across, z along, metres off its middle), each hung from the roof or truss over it
    if NIGHT:
        for it in placed_items[:]:
            if it["name"] not in LAMPS_IN:
                continue
            lamp, floor, spots = LAMPS_IN[it["name"]]
            c, s_ = math.cos(it["yaw"]), math.sin(it["yaw"])
            for lx, lz, top in spots:
                put(lamp, GAV, it["x"] + lx * c + lz * s_, it["z"] + lx * s_ - lz * c, 0.0, 0.0,
                    origin_y=it["y"] + floor + top, tag="lamps")
    # on the ground: the flags' supply points, crates, sandbags
    for name, level, x, row, bearing, *lay in DRESSING:
        x, z = onto_dry(h, x, WORLD - row, f"{name} at ({x}, {row})")
        if not name.startswith("sandbag"):
            x, z = off_road(x, z, f"{name} at ({x:.0f}, {row})")
        if name == "crates":                             # two side by side, one on top, laid on the slope
            b = math.radians(bearing)
            ax, az = math.cos(b), -math.sin(b)           # across the boxes
            tilt = slope(x, z, bearing)
            for off, lift in ((-0.34, 0.0), (0.34, 0.0), (0.0, 0.64)):
                put("Military_boxW3_M1", level, x + ax * off, z + az * off, bearing, height_at(h, x + ax * off, z + az * off) - 0.04 + lift,
                    clear=1.5, tag="ground", tilt=tilt)
            continue
        if lay == ["slope"]:                             # on a crown: on its own middle, tilted with the ground, not sunk to the low side
            put(name, level, x, z, bearing, height_at(h, x, z) - 0.12, clear=1.5, tag="ground", tilt=slope(x, z, bearing))
            continue
        put(name, level, x, z, bearing, ground(x, z, 2.0 if name.startswith("sandbag") else 0.8) - 0.05, clear=1.5, tag="ground",
            tilt=None if name.startswith("sandbag") else slope(x, z, bearing))
    # Each gun as retail sets one (Berlin, Caen): the MG42 on its tripod with a
    # sandbag wall under its barrel and two cheeks folded back; the AA gun in
    # the middle of a U of sandbags turned as the gun is. A gun's yaw is the
    # bearing its barrel points; its walls turn with it (the template's yaw + 180).
    for kind, _t, gx, row, bearing, _b in GUNS:
        gx, gz = onto_dry(h, gx, WORLD - row, f"{kind} at ({gx}, {row})")
        b = math.radians(bearing)
        fx, fz = math.sin(b), math.cos(b)
        if kind == "AAGunSpawner":
            put("sandbagu_m1", PHIL, gx, gz, bearing + 180.0, ground(gx, gz, 3.0) - 0.1, clear=5.5, tag="aa pits")
            continue
        if kind == "AntiTankGunSpawner":                 # stands in the open, as on El Alamein
            continue
        for along, lat, turn in ((0.3, 0.0, 0.0), (-0.45, -1.55, -60.0), (-0.45, 1.55, 60.0)):
            x, z = gx + fx * along + fz * lat, gz + fz * along - fx * lat
            put("sandbag_2m_m1", BULGE, x, z, bearing + 180.0 + turn, ground(x, z, 1.1) - 0.08, clear=1.5, tag="mg nests")
    # fences: Gazala's rail fence, panels cut to the line and laid on its slope; none through a building
    src, _, i = source(FENCE, GAZALA)
    lo, hi = subtree_bounds(src, i)
    panel = hi[0] - lo[0]
    buildings = [it["clear"] for it in placed_items if it["level"] == GAV]
    for line in FENCES:
        for sx, sz, bearing, length in polyline_sections(line, panel / 2):
            if length < panel / 2 - 0.01:                # a line's short last piece: squashed posts, left out
                continue
            b = math.radians(bearing)
            pts = [(sx + math.sin(b) * length * f, sz + math.cos(b) * length * f) for f in np.linspace(0, 1, 6)]
            if any(math.hypot(px - bx, pz - bz) < br * 0.8 for px, pz in pts for bx, bz, br in buildings):
                continue
            mx, mz = sx + math.sin(b) * length / 2, sz + math.cos(b) * length / 2
            ya, yb = height_at(h, *pts[0]), height_at(h, *pts[-1])
            # the template's +x runs back along the line (bearing - 90 turns +z to the left of it)
            mx -= math.sin(b) * (hi[0] + lo[0]) / 2 * length / panel
            mz -= math.cos(b) * (hi[0] + lo[0]) / 2 * length / panel
            put(FENCE, GAZALA, mx, mz, bearing - 90.0, 0.0, origin_y=(ya + yb) / 2 - 0.05,
                tilt=(0.0, math.atan2(ya - yb, length)), clear=1.0, scale=[length / panel, 1.0, 1.0], tag="fences")
    # pole lines, 4 m off the line's left, each moved off any road it lands on. A pole slides along its line (up to
    # 9 m) off anything already standing there, a building's or a crate's own outline and 1 m round it, and none
    # stands within 10 m of another: two lines from one junction each put a pole there (owner, 2026-12-19)
    def occupied(x, z, margin=1.0):
        for it in placed_items:
            if it["name"] == "telepole_M1" or math.hypot(it["x"] - x, it["z"] - z) > 40.0:
                continue
            src, _, i = source(it["name"], it["level"])
            lo, hi = subtree_bounds(src, i)
            kx, kz = (it["scale"][0], it["scale"][2]) if it["scale"] else (1.0, 1.0)
            lx, lz = to_local(it["x"], it["z"], it["yaw"], x, z)
            apron = 8.0 if it["name"] in ("gav_workshop", "gav_power_station") else 0.0   # a store's door is driven out of
            if lo[0] * kx - margin < lx < hi[0] * kx + margin and lo[2] * kz - margin < lz < hi[2] * kz + margin + apron:
                return True
        return False
    poles = []
    for line in POLES:
        for sx, sz, bearing, length in polyline_sections(line, 30.0):
            b = math.radians(bearing)
            for slide in (0.0, 3.0, -3.0, 6.0, -6.0, 9.0, -9.0):
                x, z = sx - math.cos(b) * 4.0 + math.sin(b) * slide, sz + math.sin(b) * 4.0 + math.cos(b) * slide
                if height_at(h, x, z) < WATER_LEVEL + 0.3:
                    break
                x, z = off_road(x, z, f"pole at ({x:.0f}, {z:.0f})")
                if not occupied(x, z) and all(math.hypot(x - px, z - pz) >= 10.0 for px, pz in poles):
                    poles.append((x, z))
                    put("telepole_M1", BOCAGE, x, z, bearing, ground(x, z, 0.3) - 0.3, clear=1.0, tag="poles")
                    if NIGHT and len(poles) % 2:         # every other pole a lamp, its arm out over the line it follows
                        dx, dz = math.cos(b), -math.sin(b)
                        put("gav_lamp_pole", GAV, x + dx * POLE_R, z + dz * POLE_R, math.degrees(math.atan2(dx, dz)), 0.0,
                            origin_y=ground(x, z, 0.3) + 5.6, tag="lamps")
                    break
    # the cave halls' stores round their walls, clear of the tunnels coming in
    for system, cave in zip(systems, caves):
        for key, (hx, hy, hz) in cave["halls"].items():
            sx, sz = system["nodes"][key][4], system["nodes"][key][5]
            ins = []
            for ln in cave["lines"]:
                for end_, step in ((ln[0], ln), (ln[-1], ln[::-1])):
                    if math.hypot(end_[0] - hx, end_[2] - hz) < 0.5:
                        far = next((p for p in step if ((p[0] - hx) / (sx / 2)) ** 2 + ((p[2] - hz) / (sz / 2)) ** 2 > 1.0),
                                   step[-1])
                        ins.append(math.atan2(far[2] - hz, far[0] - hx))
            # the lockers first: no back to them, so each where the rock is flattest, its whole back in it
            apart = lambda a, others, deg: all(abs((a - t + math.pi) % (2 * math.pi) - math.pi) >= math.radians(deg) for t in others)   # noqa: E731
            rock = cave["verts"][cave["tris"]]
            used = []
            for name in ("mediclocker", "mediclocker", "mililocker_m1"):
                src, _, i = source(name, GUAD)
                lo, hi = subtree_bounds(src, i)
                half = max(-lo[0], hi[0])
                best = None
                for a in np.linspace(0, 2 * math.pi, 120, endpoint=False):
                    if not apart(a, ins, 34) or not apart(a, used, 45):
                        continue
                    n = np.array([math.cos(a), 0.0, math.sin(a)])
                    O = np.array([[hx - n[2] * u * half, hy + y, hz + n[0] * u * half] for u in (-1, -0.5, 0, 0.5, 1)
                                  for y in (0.25, 0.9, 1.5, hi[1])])
                    wall = cave_kit.first_hit(rock, O, np.repeat(n[None], len(O), 0))
                    if best is None or np.ptp(wall) < best[0]:
                        best = (float(np.ptp(wall)), a, float(wall.max()))
                if best is None or best[0] > 0.6:        # no flat rock left between the tunnels: none, rather than its back showing
                    assert used, f"{key}: no place for a medical locker"
                    continue
                spread, a, deep = best
                print(f"  {name} in {key}: its back in the rock, {spread:.2f} m between the wall's nearest and furthest")
                r = deep + 0.02 - hi[2]
                used.append(a)
                put(name, GUAD, hx + r * math.cos(a), hz + r * math.sin(a), math.degrees(math.atan2(math.cos(a), math.sin(a))),
                    hy, tag="cave halls")
            k = 0
            for a in np.linspace(0, 2 * math.pi, 24, endpoint=False):
                if not apart(a, ins, 24) or not apart(a, used, 22):
                    continue
                name = HALL_STORES[k % len(HALL_STORES)]
                k += 1
                r = 0.6
                x, z = hx + r * sx / 2 * math.cos(a), hz + r * sz / 2 * math.sin(a)
                face = math.degrees(math.atan2(hx - x, hz - z))
                put(name, GUAD, x, z, face, hy, tag="cave halls")
    # cave lamps: one in each hall and one every 14 m along the tunnels, each hung from the rock overhead
    if NIGHT:
        for cave in caves:
            rock = cave["verts"][cave["tris"]]
            spots = [np.array(c, float) for c in cave["halls"].values()]
            for ln in cave["lines"]:
                pts = np.array(ln, float)
                run = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
                for at in np.arange(7.0, run[-1] - 4.0, 14.0):
                    q = pts[np.searchsorted(run, at)]
                    if all(np.linalg.norm(q - o) > 6.0 for o in spots):
                        spots.append(q)
            up = cave_kit.first_hit(rock, np.array([o + [0, 1.0, 0] for o in spots]), np.repeat([[0.0, 1.0, 0.0]], len(spots), 0))
            for o, d in zip(spots, up):
                # a bare bulb lights the rock over it too, unshadowed, 1.2 m round (its `up`): none where the hill's
                # surface is that near, or it would show through on the slope above
                if np.isfinite(d) and d < 6.0 and height_at(h, o[0], o[2]) - (o[1] + 1.0 + d) > 1.6:
                    put("gav_lamp_cave", GAV, o[0], o[2], 0.0, 0.0, origin_y=o[1] + 1.0 + d - 0.03, tag="cave lamps")
    # at each portal's apron, either side, well off the way in
    for p in portals:
        P, d, s = np.array([p["x"], p["z"]]), np.array(p["d"]), p["dug"]
        side = np.array([d[1], -d[0]])
        b = math.degrees(math.atan2(d[0], d[1]))
        for name, ax, lat, turn in (("Military_boxW3_M1", 7.0, 5.6, 90.0), ("Military_boxW3_M1", 7.8, 5.7, 80.0),
                                    ("Ammobox", 9.0, 5.4, 0.0), ("sandbag_2m_m1", 8.0, -5.6, 0.0),
                                    ("cabledrm_m1", 10.5, -6.0, 30.0)):
            x, z = P + d * (s + ax) + side * lat
            put(name, BULGE if name.startswith("sandbag") else GUAD, x, z, b + turn, ground(x, z) - 0.05,
                clear=1.2, tag="portals")
    return ", ".join(f"{v} {k}" for k, v in count.items())


def cave_leaks(rock: "mo.Mesh", cave: dict, portals: list, ground) -> np.ndarray:
    """caves.leaks from along every tunnel and hall, standing and prone, and from in front of every portal."""
    tris = np.concatenate([np.array(P)[np.array(I)] for P, _, _, I in rock.parts.values()]) * [1, 1, -1]
    tris = tris[:, ::-1]                                 # z flipped: the winding turns
    eyes = [c + [0, up, 0] for ln in cave["lines"] for c in ln[::2] for up in (0.5, 1.6)]
    eyes += [np.array(c) + [x, 1.6, z] for c in cave["halls"].values() for x in (-2, 0, 2) for z in (-2, 0, 2)]
    for p in portals:
        eyes += [[p["x"] + p["d"][0] * a, p["y"] + up, p["z"] + p["d"][1] * a]
                 for a in (-3.0, -1.0, 0.8, p["dug"] + 1, p["dug"] + 4) for up in (0.5, 1.6) for _ in range(6)]
    return cave_kit.leaks(tris, ground, cave["spec"], eyes)


def stone_textured(doc: dict) -> dict:
    """A make_objects glb's rock and floor in the Pacific boulders' texture,
    over the box-projected UVs every Mesh carries."""
    doc.setdefault("images", []).append({"uri": STONE, "mimeType": "image/jpeg"})
    doc.setdefault("samplers", []).append({"wrapS": 10497, "wrapT": 10497})
    doc.setdefault("textures", []).append({"sampler": len(doc["samplers"]) - 1, "source": len(doc["images"]) - 1})
    tint = {"gav_lime": [0.95, 0.92, 0.85, 1.0], "gav_cave_floor": [1.0, 0.86, 0.66, 1.0]}
    for mat in doc["materials"]:
        if mat["name"] in tint:
            mat["pbrMetallicRoughness"]["baseColorFactor"] = tint[mat["name"]]
            mat["pbrMetallicRoughness"]["baseColorTexture"] = {"index": len(doc["textures"]) - 1}
    return doc


def cave_mesh(cave: dict, seed: int, ground=None, portals=()) -> "mo.Mesh":
    """A cave system's rock (caves.build) as an object, its floor a dirt colour.
    Its portals are dressed apart, with the level's own boulders (portal_rocks)."""
    m = mo.Mesh("gav_caves")
    rng = np.random.default_rng(seed)
    def add(V, T, N, split):
        G = np.array([(x, y, -z) for x, y, z in V])             # glTF
        GN = np.stack([N[:, 0], N[:, 1], -N[:, 2]], -1)
        T = T[:, ::-1]                                           # z flipped: the winding turns
        up = GN[T].mean(axis=1)[:, 1] > 0.7
        for mat, sel in ((("cave_floor", up), ("lime", ~up)) if split else (("lime", up | ~up),)):
            tt = T[sel]
            used = np.unique(tt)
            remap = -np.ones(len(G), int)
            remap[used] = np.arange(len(used))
            m.tris(mat, G[used], remap[tt], normals=GN[used])
    add(cave["verts"], cave["tris"], cave["normals"], True)
    for p in portals:
        portal_piece(m, ground, p, rng)
    return m




def paint_causeway(colormap: np.ndarray, trail_m: np.ndarray, rock_m: np.ndarray) -> None:
    """The causeway in the colour map (in memory; the owner's file is left alone): a road of coral and trodden dirt,
    two wheel tracks in it, turning to bare stone toward its sides and down them into the sea."""
    k = colormap.shape[0] / WORLD                        # pixels a metre
    pts = np.array(CAUSEWAY, float)
    x0, r0 = pts.min(axis=0) - 14
    x1, r1 = pts.max(axis=0) + 14
    win_at = np.s_[int(r0 * k):int(r1 * k), int(x0 * k):int(x1 * k)]
    R_, X_ = np.mgrid[win_at]
    d = line_frame((X_ + 0.5) / k, (R_ + 0.5) / k, pts)[0]
    broad, fine = (terrain_shape.value_noise(d.shape, c * k, 700 + c_) for c_, c in enumerate((3.0, 0.5)))
    stony = np.clip((d - 2.2 + 0.9 * broad) / 1.6, 0, 1)
    tracks = np.exp(-((d - 0.85) / 0.35) ** 2) * (1 - stony)
    coral, dirt, stone = np.array([172, 156, 124.0]), np.array([128, 106, 78.0]), np.array([138, 132, 118.0])
    col = coral + (np.clip(0.35 + 0.4 * broad, 0, 1) + 0.5 * tracks).clip(0, 1)[..., None] * (dirt - coral)
    col = col + stony[..., None] * (stone - col)
    col = col * (1 + 0.10 * broad + (0.08 + 0.14 * stony) * fine)[..., None]
    alpha = np.clip((9.5 + 1.5 * broad - d) / 3.0, 0, 1)[..., None] * 0.92
    win = colormap[win_at].astype(float)
    colormap[win_at] = np.clip(win * (1 - alpha) + col * alpha, 0, 255).astype(np.uint8)
    on = alpha[..., 0]
    rock_m[win_at] = np.maximum(rock_m[win_at], stony * on)
    trail_m[win_at] = np.maximum(trail_m[win_at], (1 - stony) * on)


def merge_holes(specs: list, most: int = 2048):
    """The cave systems' hole rasters as one (the viewer draws and collides one, terrain-holes.js): their union's
    box, each system's rows moved into it. Every raster sits on the same 0.5 m grid (caves.py), so nothing moves."""
    if len(specs) <= 1:
        return specs[0] if specs else None
    res = specs[0]["res"]
    assert all(s["res"] == res for s in specs)
    x0, z0 = min(s["x0"] for s in specs), min(s["zn0"] for s in specs)
    shift = [(round((s["x0"] - x0) / res), round((s["zn0"] - z0) / res)) for s in specs]
    assert all(abs(dx * res + x0 - s["x0"]) < 1e-6 and abs(dz * res + z0 - s["zn0"]) < 1e-6 for (dx, dz), s in zip(shift, specs))
    w = max(dx + s["w"] for (dx, _), s in zip(shift, specs))
    hgt = max(dz + s["h"] for (_, dz), s in zip(shift, specs))
    assert w <= most and hgt <= most, f"the caves' raster is {w} x {hgt}, over {most}"
    rows = sorted(([j + dz, i0 + dx, i1 + dx, v] for (dx, dz), s in zip(shift, specs) for j, i0, i1, v in s["rows"]))
    return {**specs[0], "x0": x0, "zn0": z0, "w": w, "h": hgt, "rows": rows}


def paint_hills(colormap: np.ndarray, h: np.ndarray, hills: np.ndarray, trails) -> tuple[np.ndarray, np.ndarray]:
    """The hills' bare rock and the trails in the colour map (in memory). Rock is weathered limestone, grey over
    ochre, banded with its beds and streaked down its faces; a trail is trodden earth. Returns the two amounts
    (0..1) at the colour map's size, for the grass to keep off them."""
    n = colormap.shape[0]
    k = n / WORLD
    up = lambda a: ndimage.zoom(a, n / a.shape[0], order=1)[::-1]          # south-up lattice to north-up pixels  # noqa: E731
    rock = np.clip(up(terrain_shape.rock_amount(h, hills, WATER_LEVEL)) * 1.3, 0, 1)
    hn = up(h)
    beds = 0.5 + 0.5 * np.sin(hn * 2.1 + 2.0 * terrain_shape.value_noise((n, n), 40.0 * k, 9))
    streak = terrain_shape.value_noise((n, n), 6.0 * k, 11)
    light, dark = np.array([176, 168, 148.0]), np.array([104, 96, 80.0])
    tone = (0.55 + 0.25 * beds + 0.2 * streak)[..., None]
    stone = dark + (light - dark) * np.clip(tone, 0, 1)
    J, I = np.mgrid[0:n, 0:n]
    X, R = (I + 0.5) / k, (J + 0.5) / k
    path = np.zeros((n, n))
    for pts in trails:
        lo, hi = pts.min(axis=0) - 6, pts.max(axis=0) + 6
        box = (X >= lo[0]) & (X <= hi[0]) & (R >= lo[1]) & (R <= hi[1])
        d = cKDTree(pts).query(np.stack([X[box], R[box]], -1))[0]
        path[box] = np.maximum(path[box], np.clip((terrain_shape.TRAIL_WIDTH / 2 + 0.8 - d) / 1.2, 0, 1))
    earth = np.array([132, 108, 78.0])
    c = colormap.astype(float)
    # The slopes between: soil washed into the gullies and bare on the steep, the ribs dry and pale (2026-12-20)
    rib = np.clip(up(h - ndimage.gaussian_filter(h, 3.0)) / 0.5, -1, 1)
    on = np.clip(up(hills) * 1.5, 0, 1)
    steep = np.clip((up(ndimage.gaussian_filter(terrain_shape.slope_deg(h), 1.0)) - 20.0) / 16.0, 0, 1)
    soil = on * np.clip(0.55 * steep + 0.45 * np.maximum(-rib, 0) + 0.15 * streak, 0, 0.75)
    c = c * (1 + 0.22 * on * rib)[..., None]
    c = c + soil[..., None] * (np.array([112, 98, 66.0]) - c)
    c = c + rock[..., None] * 0.9 * (stone - c)
    c = c + path[..., None] * 0.85 * (earth - c)
    colormap[:] = np.clip(c, 0, 255).astype(np.uint8)
    return rock, path


def bake(tree: Path) -> Path:
    out = tree / "maps" / DIR
    out.mkdir(parents=True, exist_ok=True)
    store = TextureStore(tree)
    # The owner's 4 m ground made the 2 m one: the hills steepened, rained on, cliffed and roughened, the trails
    # up Hill 148 cut (gavutu/terrain_shape.py), before anything is set on it.
    assert SPACING == terrain_shape.SP
    h, hills, trails = terrain_shape.refine(load_heights() / 65535.0 * HEIGHT_UNITS, WATER_LEVEL, CAVE_SYSTEMS)
    colormap = np.array(Image.open(SOURCE / "colormap.png").convert("RGB"))
    if colormap.shape[0] != colormap.shape[1] or colormap.shape[0] % int(WORLD / PATCH):
        raise SystemExit("colormap.png must be square, a multiple of 8 pixels a side")
    rock_m, trail_m = paint_hills(colormap, h, hills, trails)
    # Used as painted: the water shader colours the sea over it (the owner, 2026-12-18).

    # Self-checks: an island level (the border under the sea), the packing exact.
    border = np.concatenate([h[0], h[-1], h[:, 0], h[:, -1]])
    assert (border < WATER_LEVEL - 0.5).all(), "the border must be under the sea (an island level)"

    donor_dir = tree / "maps" / DONOR
    donor, donor_bin = read_glb(donor_dir / "scene.glb")
    donor_scene = json.loads((donor_dir / "scene.json").read_text())
    doc = {"asset": {"version": "2.0", "generator": "bfstats bake_gavutu.py"}, "scene": 0,
           "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "materials": [], "textures": [],
           "images": [], "samplers": [], "accessors": [], "bufferViews": [], "buffers": [],
           "extras": {"level": LEVEL}}
    binary = bytearray()
    roots = doc["scenes"][0]["nodes"]

    # ---- where every structure goes, and the ground stamped under it -------
    meshes = {m.name: m for m in mo.build_meshes()}
    glbs: dict = {}                     # source key -> (gltf, bin bytes)
    def source(name, level):
        """(gltf, bin, node index) of template `name` from `level`."""
        if level == GAV:
            if name not in glbs:
                glbs[name] = meshes[name].gltf()
            src, blob = glbs[name]
            return src, blob, 0
        if level not in glbs:
            path = tree / (level + ".glb") if level.startswith("models/") else tree / "maps" / level / "scene.glb"
            g, b = read_glb(path)
            glbs[level] = (g, bytes(b))
        src, blob = glbs[level]
        if level.startswith("models/"):
            return src, blob, next(k for k, n in enumerate(src["nodes"]) if n.get("name") == name)
        return src, blob, find(src, lambda n: n.get("name") == name and "translation" in n)

    placed_items = []                   # dicts: name, level, x, z, yaw, y, scale, extra rotation
    footprints = []                     # stamped but drawn by a line mesh: kept clear all the same
    def locate(name, level, cx, cz, bearing, how, scale=None, place=True):
        src, _, i = source(name, level)
        lo, hi = subtree_bounds(src, i)
        yaw = math.radians(180.0 - bearing)              # the template's +z onto the bearing
        if how in ("ground", "base"):
            cx, cz = onto_dry(h, cx, cz, f"{name} at ({cx:.0f}, {WORLD - cz:.0f})")
        elif how in ("shore", "wreck"):                  # walk out to today's waterline
            cx, cz = onto_dry(h, cx, cz, f"{name} at ({cx:.0f}, {WORLD - cz:.0f})")
            for _ in range(400):
                if height_at(h, cx, cz) < WATER_LEVEL + 0.2:
                    break
                cx, cz = cx + 0.5 * math.sin(math.radians(bearing)), cz + 0.5 * math.cos(math.radians(bearing))
        mid = [(hi[0] + lo[0]) / 2, (hi[2] + lo[2]) / 2]
        half = [(hi[0] - lo[0]) / 2, (hi[2] - lo[2]) / 2]
        at = lambda lx, lz: (cx + lx * math.cos(yaw) + lz * math.sin(yaw), cz - (-lx * math.sin(yaw) + lz * math.cos(yaw)))
        ground = [height_at(h, *at(mid[0] + dx * half[0], mid[1] + dz * half[1])) for dx in (-1, 0, 1) for dz in (-1, 0, 1)]
        tilt = None
        if how == "water":
            y = WATER_LEVEL + src["nodes"][i]["translation"][1] - donor_water(tree, level)
        elif how in ("shore", "sea"):
            y = WATER_LEVEL
        elif how == "wreck":                             # beached, listing, half full of sea
            y, tilt = WATER_LEVEL - 0.55, (math.radians(-2.5), math.radians(9.0))
        elif how == "base":
            y = float(np.median(ground))
        else:
            if min(ground) < WATER_LEVEL:
                print(f"  {name} at ({cx:.0f}, {WORLD - cz:.0f}) stands partly in the water")
            y = min(ground) - lo[1]
        item = {"name": name, "level": level, "x": cx, "z": cz, "yaw": yaw, "y": y, "scale": scale, "tilt": tilt, "box": (lo, hi),
                "clear": (*at(*mid), math.hypot(*half) * (scale[0] if scale else 1) + 1.0)}
        if level == GAV:
            for pad in meshes[name].pads:
                if scale:
                    pad = (pad[0] * scale[0], pad[1] * scale[0], pad[2] * scale[2], pad[3] * scale[2], *pad[4:])
                stamp(h, cx, cz, yaw, y, pad)
        (placed_items if place else footprints).append(item)
        return item

    # 1. On the water's edge, at sea level: the quay, the causeway, jetties, slips.
    for line in QUAYS:
        for k, (sx, sz, bearing, length) in enumerate(polyline_sections(line, 4.0)):
            # local x runs along the line, +z (the sea) on its left: the bearing of +z is the leg's less 90
            yaw = math.radians(180.0 - (bearing - 90.0))
            ox, oz = sx, sz                      # the module's x = 0 end on the line
            locate("gav_quay", GAV, ox, oz, bearing - 90.0, "sea",          # its ground stamps only
                   scale=[length / 4.0, 1.0, 1.0] if length < 3.99 else None, place=False)
    for k, (fx, frow, fb, x0, x1, z0, z1, over) in enumerate(FILLS):
        if k == 1:
            deepen_basin(h)
        stamp(h, fx, WORLD - frow, math.radians(180.0 - fb), WATER_LEVEL, (x0, x1, z0, z1, over, over, "fill", 9.0))
    bridge = (CAUSEWAY_BRIDGE[0], WORLD - CAUSEWAY_BRIDGE[1])
    sections = polyline_sections(CAUSEWAY, 20.0)
    gap = min(range(len(sections)), key=lambda k: math.hypot(
        sections[k][0] + 10 * math.sin(math.radians(sections[k][2])) - bridge[0],
        sections[k][1] + 10 * math.cos(math.radians(sections[k][2])) - bridge[1]))
    causeway_bridge = None
    for k, (sx, sz, bearing, length) in enumerate(sections):
        if k == gap:
            causeway_bridge = locate("gav_causeway_bridge", GAV, sx, sz, bearing, "sea")
        else:                                            # its fill only: its stones are laid on the finished ground
            locate("gav_causeway", GAV, sx, sz, bearing, "sea", scale=[1.0, 1.0, length / 20.0] if length < 19.99 else None,
                   place=False)
    bx, bz, bb, _ = sections[gap]
    b_end = (bx + 20 * math.sin(math.radians(bb)), bz + 20 * math.cos(math.radians(bb)))
    last = (CAUSEWAY[-1][0], WORLD - CAUSEWAY[-1][1])
    causeway_runs = [[(x, z) for x, z, _, _ in sections[:gap]] + [(bx, bz)],
                     [b_end] + [(x, z) for x, z, _, _ in sections[gap + 1:]] + [last]]
    for a, b in RUNS:
        for sx, sz, bearing, length in polyline_sections([a, b], 20.0):
            locate("gav_jetty_span", GAV, sx, sz, bearing, "sea",
                   scale=[1.0, 1.0, length / 20.0] if length < 19.99 else None)
    for name, level, cx, row, bearing, how in STATICS:
        if how in ("shore", "sea", "water"):
            locate(name, level, cx, WORLD - row, bearing, how)
    narrow_spit(h)
    for line in BREAKWATERS:                             # 27-29: the rubble past the two moles
        for sx, sz, bearing, length in polyline_sections(line, 20.0):
            locate("gav_breakwater", GAV, sx, sz, bearing, "sea", scale=[1.0, 1.0, length / 20.0] if length < 19.99 else None)
    for x, row, bearing in FOUNDATIONS:
        locate("gav_foundation", GAV, x, WORLD - row, bearing, "sea")
    for x, row, bearing in PILES:                        # old pile lines, moved to the nearest shallows all their posts stand in
        b = math.radians(bearing)
        def shallow(px, pz):                             # every post in the shallows, none under the causeway or a quay
            posts = [(px + math.sin(b) * k * 5.0, pz + math.cos(b) * k * 5.0) for k in range(8)]
            return (all(0.6 < WATER_LEVEL - height_at(h, *p) < 4.0 for p in posts)
                    and all(line_frame(np.array(p[0]), np.array(p[1]), line)[0] > gap
                            for p in posts for line, gap in [(_engine(CAUSEWAY), 9.0)] + [(_engine(q), 14.0) for q in QUAYS]
                            + [(_engine(q), 6.0) for q in MOLES + BREAKWATERS]))
        spot = next(((x + r * math.cos(a), WORLD - row + r * math.sin(a)) for r in np.arange(0.0, 45.0, 3.0)
                     for a in np.linspace(0, 2 * math.pi, max(1, int(r)), endpoint=False)
                     if shallow(x + r * math.cos(a), WORLD - row + r * math.sin(a))), None)
        if spot:
            locate("gav_mooring_posts", GAV, *spot, bearing, "sea")
        else:
            print(f"  piles at ({x}, {row}): no shallows within 45 m, left out")
    # the channel under the causeway's bridge, cut after the fill either side
    stamp(h, causeway_bridge["x"], causeway_bridge["z"], causeway_bridge["yaw"], WATER_LEVEL,
          (-6.0, 6.0, 3.0, 17.0, -1.6, -1.6, "cut", 3.0))
    # ...and its two ends set back on the fill, flush under the deck (1.3 m): over a bank sloping into the channel the
    # deck's end stood 0.4-2 m off the ground, the band the bots' map paints as a wall, and shut the causeway to them
    # (2026-12-19)
    for z0, z1 in ((-3.0, 3.0), (17.0, 23.0)):
        stamp(h, causeway_bridge["x"], causeway_bridge["z"], causeway_bridge["yaw"], WATER_LEVEL,
              (-3.5, 3.5, z0, z1, 1.2, 1.2, "set", 2.0))
    # 2. On land, on the ground as it now is: buildings stand on a pad at their median ground.
    for name, level, cx, row, bearing, how in STATICS:
        if how == "base":
            locate(name, level, cx, WORLD - row, bearing, how)
    # ...and each house's own ground filled back up to its pad: a neighbour's pad, stamped after it, blended down the
    # ground at its steps' foot and left them 0.4 m off it (the RAAF quarters, 2026-12-20). Fill only raises.
    for it in placed_items:
        if it["name"].startswith("gav_house"):
            for pad in meshes[it["name"]].pads:
                if pad[6] == "set":
                    stamp(h, it["x"], it["z"], it["yaw"], it["y"], (*pad[:6], "fill", 1.5))
    # 3. Retail stand-ins and the wreck, on the finished ground.
    for name, level, cx, row, bearing, how in STATICS:
        if how in ("ground", "wreck"):
            locate(name, level, cx, WORLD - row, bearing, how)

    # Each cave mouth dug into its hill to a portal under a roof of rock.
    systems, portals, own = [], [], []
    for system in CAVE_SYSTEMS:
        dug, ps = dig_portals(h, system)
        systems.append(dug)
        portals += ps
        own.append(ps)                                   # a system's box is its own portals' only

    own_portals = own
    # Ground cut back to a dugout's foot, 1 m round it. Last: a mouth's apron had buried the bunker again (2026-12-20)
    for it in placed_items:
        if it["name"] in DUG_OUT:
            lo, hi = it["box"]
            stamp(h, it["x"], it["z"], it["yaw"], it["y"], (lo[0] - 1.0, hi[0] + 1.0, lo[2] - 1.0, hi[2] + 1.0, lo[1], lo[1], "set", 3.0))

    # The stamped ground becomes the level's: every later step reads it.
    raw = np.clip(np.round(h / HEIGHT_UNITS * 65535), 0, 65535).astype(np.int64)
    h = raw / 65535.0 * HEIGHT_UNITS
    assert (np.concatenate([h[0], h[-1], h[:, 0], h[:, -1]]) < WATER_LEVEL - 0.5).all()
    for k, t in enumerate(trails):                       # still a walk once everything is stamped on the ground
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(t, axis=0).T))])
        at = np.arange(0.0, s[-1], 1.0)
        tx, tr = np.interp(at, s, t[:, 0]), np.interp(at, s, t[:, 1])
        grade = np.abs(np.diff(lattice_heights(h)(tx, WORLD - tr)))
        worst = int(grade.argmax())
        print(f"  trail {k}: {s[-1]:.0f} m, steepest {grade.max():.2f} at ({tx[worst]:.0f}, {tr[worst]:.0f})")
        assert grade.max() < 0.8, f"trail {k} is broken at ({tx[worst]:.0f}, {tr[worst]:.0f}): a step of {grade.max():.2f} in a metre"
    paint_causeway(colormap, trail_m, rock_m)
    paint_portals(colormap, h, portals, trail_m, rock_m)
    # Caves under the hills as they stand (gavutu/caves.py): their mouths holes in the ground, nothing cut.
    caves = [cave_kit.build(system, lattice_heights(h), WATER_LEVEL, cuts=[portal_cut(p) for p in ps])
             for system, ps in zip(systems, own)]
    for system, cave in zip(CAVE_SYSTEMS, caves):
        assert cave["lowest_over_sea"] > 1.0, f"{system['name']}: a floor {cave['lowest_over_sea']:.2f} m over the sea"
        print(f"  cave {system['name']}: {len(cave['tris'])} triangles, {len(cave['mouths'])} mouths, "
              f"floor {cave['lowest_over_sea']:.1f} m over the sea at lowest, {cave['least_cover']:.1f} m of rock at least, "
              f"{cave['headroom']:.2f} m headroom at least")
    # The hills' faces dressed in rock (gavutu/cliffs.py), off the trails, the mouths, the tunnels and what is built.
    stones = cliff_kit.place(
        h, hills, WATER_LEVEL, trails, caves=np.concatenate([np.stack([*c["footprint"], c["ceiling"]], -1) for c in caves]),
        portals=[{**p, "half": TRENCH_HALF} for p in portals],
        boxes=[(p["x"], p["z"], p["d"], -2.5, p["dug"] + APRON, TRENCH_HALF + 1.0) for p in portals],
        circles=[it["clear"] for it in placed_items]
        + [(f[2], WORLD - f[3], 8.0) for f in FLAGS] + [(g[2], WORLD - g[3], 5.0) for g in GUNS])
    for s in stones:
        placed_items.append({"name": s["name"], "level": GAV, **{k: s[k] for k in ("x", "y", "z", "yaw", "scale")},
                             "tilt": None, "clear": (s["x"], s["z"], s["r"])})
    print(f"  cliffs: {sum('boulder' not in s['name'] for s in stones)} pieces, {sum('boulder' in s['name'] for s in stones)} boulders, "
          f"{sum(meshes[s['name']].triangles() for s in stones)} triangles")
    heightmap = Heightmap(dim=DIM, spacing=SPACING, y_scale=Y_SCALE, samples=[int(v) for v in raw.ravel()])
    info = TerrainInfo(world_size=WORLD, y_scale=Y_SCALE, water_level=WATER_LEVEL)

    # The ground and the sea, through the exporter's builder, then into the
    # level's glb (the tiles' pictures into the shared texture store).
    with tempfile.TemporaryDirectory() as tmp:
        g_path = Path(tmp) / "ground.glb"
        g_path.write_bytes(ground_glb(heightmap, info, colormap, donor_scene["water"]["color"]))
        ground, ground_bin = read_glb(g_path)
    gc = Copier(ground, bytes(ground_bin), doc, binary, store)
    for r in ground["scenes"][0]["nodes"]:
        roots.append(gc.node(r))

    for built in (causeway_stones(causeway_runs, h), *map(quay_line, QUAYS), *map(mole_line, MOLES)):     # each one piece: no joints to show
        roots.append(Copier(*built.gltf(), doc, binary, store).node(0))
    for k, cave in enumerate(caves):
        rock = cave_mesh(cave, 148 + k, lattice_heights(h), own_portals[k])
        seen = cave_leaks(rock, cave, own_portals[k], lattice_heights(h))
        assert not len(seen), f"{CAVE_SYSTEMS[k]['name']}: {len(seen)} views out under the ground, the first from and toward {seen[:6].round(2).tolist()}"
        cm, cb = rock.gltf()
        cm = stone_textured(cm)
        roots.append(Copier(cm, cb, doc, binary, store).node(0))
    kc = Copier(donor, bytes(donor_bin), doc, binary, store)
    sky_scene, sky_bin = read_glb(tree / "maps" / (NIGHT_DONOR if NIGHT else SKY_DONOR) / "scene.glb")
    sc = Copier(sky_scene, bytes(sky_bin), doc, binary, store)
    roots.append(sc.node(find(sky_scene, lambda n: n.get("extras", {}).get("kind") == "sky")))
    # the land past the map (gavutu/backdrop.py), lit from the west-north-west like the level
    roots.append(Copier(*backdrop.gltf((-0.85, 0.5, -0.35), (0.16, 0.14, 0.85) if NIGHT else (1.0, 1.0, 1.0)), doc, binary, store).node(0))
    # the seaplane wrecks (structures.py WRECKS), on the water as they were modelled: no collider, nothing to steer round
    for name, x, row, bearing in WRECKS:
        ws, wb = read_glb(HERE / "gavutu" / "wrecks" / f"{name}.glb")
        j = Copier(ws, bytes(wb), doc, binary, store).node(0)
        doc["nodes"][j].update({"translation": [float(x), WATER_LEVEL, -(WORLD - row)], "rotation": quat_y(math.radians(-bearing))})
        roots.append(j)

    # ---- the flags (structures.py FLAGS), Iwo Jima's: every land flag Japan's
    flag_scene, flag_bin = read_glb(tree / "maps" / FLAG_DONOR / "scene.glb")
    flag_copiers = []
    flag_json = json.loads((tree / "maps" / FLAG_DONOR / "scene.json").read_text())
    cp_root = find(flag_scene, lambda n: n.get("extras", {}).get("kind") == "controlPoints")
    donor_cps = {}
    for c in flag_scene["nodes"][cp_root]["children"]:
        donor_cps.setdefault(flag_scene["nodes"][c]["name"], c)
    cloth_roots = [r for r in flag_scene["scenes"][0]["nodes"]
                   if flag_scene["nodes"][r].get("extras", {}).get("kind") in ("flagCloth", "flagClothAlt")]
    donor_points = {p["name"]: p for p in flag_json["controlPoints"]}
    donor_areas = {a["name"]: a for a in donor_scene["ai"]["strategicAreas"]}
    cp_kids, control_points, soldier_spawns, areas = [], [], [], []
    cave_pts = []                                        # every place a soldier stands inside a cave
    for system, cave in zip(CAVE_SYSTEMS, caves):
        cave_pts += [list(c) for ln in cave["lines"] for c in ln]
        for k, c in cave["halls"].items():
            hx, hz = system["nodes"][k][4] / 2, system["nodes"][k][5] / 2
            cave_pts += [[c[0] + dx, c[1], c[2] + dz] for dx in (-hx, 0, hx) for dz in (-hz, 0, hz)]
    cave_pts = np.array(cave_pts, float)
    spawn_id = 1
    for index, (key, display, fx, frow, team, only) in enumerate(FLAGS):
        if NIGHT and key in NIGHT_TEAMS:
            team, only = NIGHT_TEAMS[key], None
        src_name = FLAG_FROM[team]
        hall = next((cave["halls"][system["hall"]] for system, cave in zip(CAVE_SYSTEMS, caves)
                     if system["flag"] == key), None)
        roof = next((it for it in placed_items if key in ROOF_FLAGS and it["name"] == ROOF_FLAGS[key][0]
                     and math.hypot(it["x"] - fx, it["z"] - (WORLD - frow)) < 4.0), None)
        if hall:                                         # on the hall's floor, under the hill
            x, z = hall[0], hall[2]
            at = [x, hall[1], -z]
        elif roof:
            _, lx, lz, up = ROOF_FLAGS[key]
            c_, s_ = math.cos(roof["yaw"]), math.sin(roof["yaw"])
            x, z = roof["x"] + lx * c_ + lz * s_, roof["z"] + lx * s_ - lz * c_
            at = [x, roof["y"] + up, -z]
        elif key in FLAG_AT_SPOT:
            x, z = float(fx), float(WORLD - frow)
            at = [x, height_at(h, x, z), -z]
        else:
            ix, iz = pick_spot(h, (fx / SPACING, frow / SPACING), reach=round(32 / SPACING),
                               avoid=[it["clear"] for it in placed_items if "box" in it])   # the buildings
            x, z = ix * SPACING, iz * SPACING
            at = [x, height_at(h, x, z), -z]
        src_cp = flag_scene["nodes"][donor_cps[src_name]]
        fc = Copier(flag_scene, bytes(flag_bin), doc, binary, store)   # its own: the cloth's bones are this pole's
        flag_copiers.append(fc)
        i = fc.node(donor_cps[src_name])
        doc["nodes"][i].update({"name": key, "translation": at})
        doc["nodes"][i]["extras"]["modes"] = ["Conquest"]
        cp_kids.append(i)
        under = set()                                    # the cloths skinned to this pole's own bones
        stack = [donor_cps[src_name]]
        while stack:
            k = stack.pop()
            under.add(k)
            stack += flag_scene["nodes"][k].get("children", [])
        for r in cloth_roots:
            cn = flag_scene["nodes"][r]
            if "skin" in cn and not set(flag_scene["skins"][cn["skin"]]["joints"]) <= under:
                continue
            j = fc.node(r)
            d = [cn.get("translation", [0, 0, 0])[k] - src_cp["translation"][k] for k in range(3)]
            doc["nodes"][j]["translation"] = [at[k] + d[k] for k in range(3)]
            doc["nodes"][j]["name"] = cn["name"].replace(src_name, key)
            sub = [j]                                    # the page finds a point's cloths by extras.point
            while sub:                                   # (flag-cloth-teams.js); the donor's name hid the US cloth
                k = sub.pop()
                if doc["nodes"][k].get("extras", {}).get("point") == src_name:
                    doc["nodes"][k]["extras"]["point"] = key
                sub += doc["nodes"][k].get("children", [])
            roots.append(j)
        group = index + 1
        point = copy.deepcopy(donor_points[src_name])
        # The capture sphere: a hall's flag only from inside its cave (a margin short of the nearest open ground), a
        # flag in the open never from a tunnel or a hall
        here = np.array([at[0], at[1], -at[2]])
        if hall:
            gx, gz = np.meshgrid(np.arange(x - 20, x + 20.1, 1.0), np.arange(z - 20, z + 20.1, 1.0))
            ground_pts = np.stack([gx.ravel(), [height_at(h, a, b) for a, b in zip(gx.ravel(), gz.ravel())], gz.ravel()], -1)
            radius = min(8.0, float(np.linalg.norm(ground_pts - here, axis=1).min()) - 2.0)
        else:
            radius = min(FLAG_RADIUS, float(np.linalg.norm(cave_pts - here, axis=1).min()) - 2.0)
        assert radius >= 4.0, f"{key}: a capture radius of {radius:.1f} m"
        print(f"  flag {key}: radius {radius:.1f} m")
        if NIGHT:                                        # an even Conquest: see NIGHT_AREA_VALUE
            point["areaValue"] = NIGHT_AREA_VALUE
        point.update({"name": key, "position": at, "team": team, "displayName": display, "radius": round(radius, 1),
                      "spawnGroupId": group, "objectSpawnerId": -1, "unableToChangeTeam": False,
                      "onlyTakeableByTeam": only})
        control_points.append(point)
        angles = [2 * math.pi * n / SPAWNS_PER_BASE for n in range(SPAWNS_PER_BASE)]
        ring = 3.5 if hall else math.hypot(*(np.array(roof["box"][1]) - roof["box"][0])[[0, 2]]) / 2 + 3.0 if roof else 6.0
        if roof:                                         # past the walls, on the dry side of the seawall
            dry = [a for a in np.linspace(0, 2 * math.pi, 36, endpoint=False)
                   if height_at(h, x + ring * math.cos(a), z + ring * math.sin(a)) > WATER_LEVEL + 0.8]
            angles = [dry[k * len(dry) // SPAWNS_PER_BASE] for k in range(SPAWNS_PER_BASE)]
        for n, a in enumerate(angles):
            sx, sz = x + ring * math.cos(a), z + ring * math.sin(a)
            sy = at[1] if hall else height_at(h, sx, sz)
            assert sy > WATER_LEVEL + 0.6, f"{key} spawn {n} is at the water's edge ({sy - WATER_LEVEL:.1f} m)"
            soldier_spawns.append({"name": f"{key}_spawn_{n + 1}", "position": [sx, sy + 0.05, -sz],
                                   "rotation": [90.0 - math.degrees(a), 0.0, 0.0], "group": group,
                                   "spawnId": spawn_id, "team": team, "paratrooper": False})
            spawn_id += 1
        area = copy.deepcopy(donor_areas["AxisBase"])
        area.update({"name": display, "min": [at[0] - 20, at[2] - 20], "max": [at[0] + 20, at[2] + 20],
                     "orderPositions": {k: [at[0] + 6.0, at[2] - 6.0] for k in ("Tank", "Infantry", "Car")},
                     "side": team, "neighbours": [f[1] for f in FLAGS if f[0] != key],
                     "takeable": {"1": True, "2": True}})
        areas.append(area)
    doc["nodes"].append({"name": "controlPoints", "children": cp_kids, "extras": {"kind": "controlPoints"}})
    roots.append(len(doc["nodes"]) - 1)
    doc["nodes"].append({"name": "spawners", "children": [], "extras": {"kind": "spawners"}})
    roots.append(len(doc["nodes"]) - 1)
    spawners = len(doc["nodes"]) - 1

    # ---- the trees, bushes and rocks (on the stamped ground)
    jungle_dir = tree / "maps" / JUNGLE_DONOR
    jd, jd_bin = read_glb(jungle_dir / "scene.glb")
    jc = Copier(jd, bytes(jd_bin), doc, binary, store)
    def first(src, name):
        return find(src, lambda n: n.get("name") == name and "translation" in n)
    sources = ({name: (kc, first(donor, name)) for name in PALMS | BUSHES | {ROCK: 1}}
               | {name: (jc, first(jd, name)) for name in JUNGLE})
    trees = plant(np.asarray(Image.open(SOURCE / "trees_mask.png").convert("L")), h, pick_tree,
                  TREES_PER_M2, TREE_SPACING_M, 1942)
    bushes = plant(np.asarray(Image.open(SOURCE / "grass_mask.png").convert("L")), h,
                   lambda rng, *_: weighted(rng, BUSHES), BUSHES_PER_M2, BUSH_SPACING_M, 1943, taken=trees)
    piles = plant(np.asarray(Image.open(SOURCE / "grass_mask.png").convert("L")), h, lambda rng, *_: ROCK, ROCKS_PER_M2, ROCK_SPACING_M, 1944, taken=trees + bushes,
                  keep_off=4.0)
    rng = np.random.default_rng(1945)
    grass_m = np.asarray(Image.open(SOURCE / "grass_mask.png").convert("L").resize((int(WORLD), int(WORLD)), Image.BOX))
    rocks = []
    for _, x, y, z, yaw, _k in piles:
        rocks.append((ROCK, x, y, z, yaw, float(rng.uniform(*ROCK_SCALE))))
        for _ in range(int(rng.integers(1, 3))):
            a, r = rng.uniform(0, 2 * math.pi), rng.uniform(2.5, 4.0)
            sx, sz = x + r * math.cos(a), z + r * math.sin(a)
            if height_at(h, sx, sz) > WATER_LEVEL + 0.4 and grass_m[min(2047, int(WORLD - sz)), min(2047, int(sx))] > 128:
                rocks.append((ROCK, sx, height_at(h, sx, sz), sz, float(rng.uniform(0, 2 * math.pi)),
                              float(rng.uniform(*ROCK_SATELLITE_SCALE))))
    # the plantation, row on row where the owner dotted it; the bush cleared round each palm
    grng = np.random.default_rng(1908)
    grove = [(weighted(grng, GROVE), x, height_at(h, x, WORLD - row), WORLD - row, float(grng.uniform(0, 2 * math.pi)),
              float(grng.uniform(0.95, 1.1))) for x, row in PLANTATION if height_at(h, x, WORLD - row) > WATER_LEVEL + 0.4]
    near_grove = cKDTree(np.array([(g[1], g[3]) for g in grove]))
    wild = len(trees) + len(bushes) + len(piles)
    trees, bushes = ([t for t in group if near_grove.query((t[1], t[3]))[0] >= GROVE_CLEAR_M] for group in (trees, bushes))
    on_trail = cKDTree(np.concatenate([np.stack([t[:, 0], WORLD - t[:, 1]], -1) for t in trails]))
    rocks = [r for r in rocks if near_grove.query((r[1], r[3]))[0] >= 3.0
             and on_trail.query((r[1], r[3]))[0] >= 1.8 + r[5] * (ROCK_HALF + math.hypot(*ROCK_MID))]   # a pile's whole reach
    kb = rock_m.shape[0] / WORLD                         # nothing grows on a rock face nor on a trail
    def bare(it):
        r, c = min(rock_m.shape[0] - 1, int((WORLD - it[3]) * kb)), min(rock_m.shape[0] - 1, int(it[1] * kb))
        return max(rock_m[r, c], trail_m[r, c]) > 0.3
    trees, bushes = ([t for t in group if not bare(t)] for group in (trees, bushes))
    print(f"  plantation: {len(grove)} palms, {wild - len(trees) - len(bushes) - len(piles)} wild trees and bushes cleared")
    grove_at = {(g[1], g[3]) for g in grove}
    trees = trees + grove
    spots = trees + bushes + rocks

    # ---- the dressing (2026-12-19): interiors, supply points, MG nests, fences, cave stores
    dressed = dress(h, placed_items, source, caves, CAVE_SYSTEMS, portals)
    print(f"  dressing: {dressed}")

    # ---- the structures, copied in where `locate` put them
    copiers: dict = {}
    for it in placed_items:
        key = it["name"] if it["level"] == GAV else it["level"]
        if key not in copiers:
            src, blob, _ = source(it["name"], it["level"])
            copiers[key] = Copier(src, blob, doc, binary, store)
        src, _, i = source(it["name"], it["level"])
        j = copiers[key].node(i)
        q = quat_y(it["yaw"])
        if it.get("own"):                                # a retail interior piece keeps its authored turn
            q = quat_mul(q, it["own"])
        if it["tilt"]:
            pitch, roll = it["tilt"]
            q = quat_mul(q, quat_mul([math.sin(pitch / 2), 0, 0, math.cos(pitch / 2)],
                                     [0, 0, math.sin(roll / 2), math.cos(roll / 2)]))
        n = doc["nodes"][j]
        n.update({"translation": [it["x"], it["y"], -it["z"]], "rotation": q})
        n.pop("scale", None)
        if it["scale"]:
            n["scale"] = it["scale"]
        n.get("extras", {}).pop("control", None)        # a wreck, not a vehicle
        roots.append(j)
    placed = [it["clear"] for it in placed_items + footprints]
    for a, b in MOLES:                                   # no palm through a mole's deck
        for k in np.linspace(0, 1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / 2) + 2):
            placed.append((a[0] + (b[0] - a[0]) * k, WORLD - (a[1] + (b[1] - a[1]) * k), 3.5))
    for p in portals:                                    # nothing grows in a portal's trench or on its face
        for t in np.arange(-8.0, p["dug"] + APRON + 2.0, 3.0):
            placed.append((p["x"] + p["d"][0] * t, p["z"] + p["d"][1] * t, TRENCH_HALF + 5.0))

    # ---- the guns, each held by its nearest held flag
    jp_flags = [k for k, cp in enumerate(control_points) if cp["team"] in (1, 2)]   # a held flag, either side
    gun_spawns = []
    over_caves = [cKDTree(np.stack(c["footprint"], -1)) for c in caves]
    donor_rows = {o["spawner"]: o for o in donor_scene["objectSpawns"]}
    for os_id, (kind, templates, gx, row, bearing, _base) in enumerate(GUNS + VEHICLES, start=1):
        shed = _base == "shed"                           # parked in a store, where it is: its floor is the padded ground
        gx, gz = (gx, WORLD - row) if shed else onto_dry(h, gx, WORLD - row, f"{kind} at ({gx}, {row})")
        vehicle = os_id > len(GUNS) and kind in donor_rows
        if vehicle and not shed:                         # a vehicle: on open, level ground off anything built
            gx, gz = free_spot(h, gx, gz, placed, over_caves, f"{kind} at ({gx:.0f}, {row})")
        # a gun: its nearest held flag; a vehicle: its nearest flag of any side, a neutral one spawning nothing until
        # someone takes it (deployables.js followPadPoint)
        base = min(range(len(control_points)) if vehicle else jp_flags,
                   key=lambda k: math.hypot(control_points[k]["position"][0] - gx, -control_points[k]["position"][2] - gz))
        cp = control_points[base]
        if vehicle:                                      # filed under its flag by the flag's spawner id (setOSId)
            print(f"  {kind} at ({gx:.0f}, {WORLD - gz:.0f}): {cp['name']} (team {cp['team']})")
            cp["objectSpawnerId"] = os_id = 100 + base
        # a gun's osId matches no flag, so it follows none and stays its side's all round (deployables.js padControlPoint)
        gun_spawns.append({"spawner": kind, "vehicle": templates.get(str(cp["team"]), templates["2"]), "team": cp["team"],
                           "position": [gx, height_at(h, gx, gz), -gz], "rotation": [float(bearing), 0.0, 0.0],
                           "controlPointIndex": base, "controlPointName": cp["name"],
                           "minSpawnDelay": 40.0, "maxSpawnDelay": 80.0, "spawnDelayAtStart": 0.0,
                           "timeToLive": 45.0, "distance": 40.0, "damageWhenLost": 10.0, "osId": os_id,
                           "templates": templates})
        if vehicle:                                      # Guadalcanal's own timings for its vehicles
            gun_spawns[-1].update({k: donor_rows[kind][k] for k in ("minSpawnDelay", "maxSpawnDelay", "spawnDelayAtStart",
                                                                   "timeToLive", "distance", "damageWhenLost")
                                   if k in donor_rows[kind]})
        placed.append((gx, gz, 6.0 if vehicle else 4.0))
    # ---- the US ships and landing craft (Guadalcanal's destroyers, the Philippines' LCVP)
    ship_spawns, ship_soldiers = [], []
    def moved(row, x, z, bearing, donor_water_level):
        """A donor's spawn row turned and moved: (new row, delta bearing, old pos)."""
        old = row["position"]
        r = copy.deepcopy(row)
        delta = bearing - row["rotation"][0]
        r["position"] = [x, WATER_LEVEL + old[1] - donor_water_level, -z]
        r["rotation"] = [float(bearing), *row["rotation"][1:]]
        return r, delta, old
    def turn(p, old, new, delta):
        """Point p (three.js) of a thing at `old`, carried with it to `new`, turned `delta` deg clockwise."""
        dx, dz = p[0] - old[0], -(p[2] - old[2])
        c, s = math.cos(math.radians(delta)), math.sin(math.radians(delta))
        ex, ez = dx * c + dz * s, -dx * s + dz * c
        return [new[0] + ex, new[1] + (p[1] - old[1]), new[2] - ez]
    # The night has no ships (owner, 2026-12-21): the Marines already hold Gavutu and start from its flags.
    for template, sx, srow, bearing, *own in ([] if NIGHT else SHIPS + [CARRIER]):
        src_scene = json.loads((tree / "maps" / own[0] / "scene.json").read_text()) if own else donor_scene
        row = next(o for o in src_scene["objectSpawns"] if o["vehicle"] == template)
        r, delta, old = moved(row, sx, WORLD - srow, bearing, src_scene["waterLevel"])
        if own:
            r["_donor"] = own[0]                         # its pad from its own level, not the first that has one
        ship_spawns.append(r)
        for v in src_scene["vehicleSoldierSpawns"]:
            if v["vehicle"] == template:
                nv = copy.deepcopy(v)
                nv["position"] = turn(v["position"], old, r["position"], delta)
                nv["rotation"] = [v["rotation"][0] + delta, *v["rotation"][1:]]
                ship_soldiers.append(nv)
    # No landing craft of their own: each Fletcher carries its boats (the viewer splits them off its hull).
    # Each pad's own baked node under `spawners` (pad-nodes.js `bakedPadNode`),
    # a retail level's, matched on `extras.control`.
    pad_donors = ("iwo_jima", "invasion_of_the_philippines", "wake", DONOR)
    for g in gun_spawns + ship_spawns:
        own = g.pop("_donor", None)
        for level in (own,) if own else pad_donors:
            if level not in glbs:
                g_, b_ = read_glb(tree / "maps" / level / "scene.glb")
                glbs[level] = (g_, bytes(b_))
            src, blob = glbs[level]
            root = next(n for n in src["nodes"] if n.get("name") == "spawners")
            i = next((c for c in root["children"]
                      if str(src["nodes"][c].get("extras", {}).get("control", "")).lower() == g["vehicle"].lower()), None)
            if i is not None:
                break
        else:                                            # a ported template (the AT25): its model glb's root is the pad node
            level = f"models/{g['vehicle']}"
            if level not in glbs:
                path = tree / "models" / f"{g['vehicle']}.glb"
                if not path.exists():
                    raise SystemExit(f"no retail level places a {g['vehicle']}, and {path} is missing")
                src, blob = read_glb(path)
                for img in src.get("images", []):        # one folder down there, two here
                    if img.get("uri", "").startswith("../"):
                        img["uri"] = "../" + img["uri"]
                glbs[level] = (src, bytes(blob))
            src, blob = glbs[level]
            i = src["scenes"][0]["nodes"][0]
            src["nodes"][i].setdefault("extras", {}).setdefault(
                "spawner", {"name": g["spawner"], "minSpawnDelay": g["minSpawnDelay"], "maxSpawnDelay": g["maxSpawnDelay"]})
        if level not in copiers:                         # shared: no pad carries a skin (checked 2026-12-18)
            copiers[level] = Copier(src, blob, doc, binary, store)
        deck = DECK_ONLY.get(g["vehicle"].lower())
        j = copiers[level].node(i, skip=(lambda n: n.get("extras", {}).get("templateKind") == "PlayerControlObject"
                                         and n.get("extras", {}).get("control") in deck["drop"]) if deck else (lambda n: False))
        if deck:                                         # a second deck aircraft, where the dropped one stood
            ci = in_subtree(src["nodes"], i, deck["bundle"])
            cx = src["nodes"][ci]["children"]
            plane = next(c for c in cx if src["nodes"][c].get("extras", {}).get("control") == deck["plane"])
            gone = next(c for c in cx if src["nodes"][c].get("extras", {}).get("control") in deck["drop"])
            k = copiers[level].node(plane)
            at = list(src["nodes"][gone]["translation"])
            at[1] = src["nodes"][plane]["translation"][1]          # on its own wheels
            doc["nodes"][k]["translation"] = at
            bundle = in_subtree(doc["nodes"], j, deck["bundle"])
            doc["nodes"][bundle]["children"].append(k)
        node = doc["nodes"][j]
        node.setdefault("extras", {})["modes"] = ["Conquest"]   # the donor's pad may be a CTF-only one
        if g in gun_spawns:
            if g["spawner"] in ("MachinegunSpawner", "AAGunSpawner", "AntiTankGunSpawner"):   # its feet on the ground (the MG42's are 1.42 m down)
                lift = max(0.0, -subtree_bounds(src, i)[0][1])
                # the MG42's mount sunk half a metre: its gun just over the 0.9 m sandbag wall (owner, 2026-12-19)
                g["position"][1] += min(lift, 0.9) if g["spawner"] == "MachinegunSpawner" else lift
            node.update({"translation": g["position"], "rotation": quat_y(math.radians(-g["rotation"][0]))})
        else:                                            # turned from where the donor had it
            donor_row = next(o for o in (donor_scene["objectSpawns"] if level == DONOR else
                             json.loads((tree / "maps" / level / "scene.json").read_text())["objectSpawns"])
                             if o["vehicle"].lower() == g["vehicle"].lower())
            delta = g["rotation"][0] - donor_row["rotation"][0]
            node.update({"translation": g["position"],
                         "rotation": quat_mul(quat_y(math.radians(-delta)), node.get("rotation", [0, 0, 0, 1]))})
        doc["nodes"][spawners]["children"].append(j)
    for k, g in enumerate(ship_spawns, start=len(gun_spawns) + 1):
        g["osId"] = k

    clear = lambda x, z: not any((x - px) ** 2 + (z - pz) ** 2 < r * r for px, pz, r in placed)
    # ---- the bombing before the landing: craters (craters.js lays them in game)
    crng = np.random.default_rng(1946)
    flags_at = [(p["position"][0], -p["position"][2]) for p in control_points]
    land = [(x, z) for _, x, _, z, _, _ in trees]                       # where shells could land: under the palms
    over_caves = [cKDTree(np.stack(c["footprint"], -1)) for c in caves]
    def crater_ok(x, z, r):
        return (height_at(h, x, z) > WATER_LEVEL + 0.6 + r * 0.1
                and not any(t.query_ball_point((x, z), r + 8.0, return_length=True) for t in over_caves)
                and not any((x - px) ** 2 + (z - pz) ** 2 < (pr + r + 2) ** 2 for px, pz, pr in placed)
                and all(math.hypot(x - fx, z - fz) > 14 for fx, fz in flags_at))
    craters = []
    for (ax, ar), (bx, br), n in BOMB_RUNS:
        for k in range(n):
            t = (k + crng.uniform(-0.3, 0.3)) / max(1, n - 1)
            x = ax + (bx - ax) * t + crng.normal(0, 4)
            z = WORLD - (ar + (br - ar) * t + crng.normal(0, 4))
            tier = "heavyBomb" if crng.random() < 0.15 else "bomb"
            if crater_ok(x, z, 8):
                craters.append((x, z, tier))
    tries = 0
    while sum(1 for c in craters if c[2] in ("shipShell", "artillery")) < SHELL_HITS and tries < 2000:
        tries += 1
        pool = [p for p in land if (p[0] < 900) == (tries % 2 == 0)] or land   # both islands shelled
        x, z = pool[int(crng.integers(len(pool)))]
        x, z = x + crng.normal(0, 15), z + crng.normal(0, 15)
        tier = "shipShell" if crng.random() < 0.6 else "artillery"
        if crater_ok(x, z, 5):
            craters.append((x, z, tier))
    # Five bomb craters still burning (2026-12-21): a wreck's fire and smoke in each (map.html `levelFires`, the
    # burning tank's e_PanzFire and e_PanzDamage), clear of the flags and as far apart as the craters allow.
    fires, pool = [], [(x, z) for x, z, t in craters if t in ("bomb", "heavyBomb")
                       and all(math.hypot(x - fx, z - fz) > 35 for fx, fz in flags_at)]
    while len(fires) < FIRES and pool:
        pick = max(pool, key=lambda c: min((math.hypot(c[0] - f[0], c[1] - f[1]) for f in fires), default=c[0]))
        fires.append(pick)
        pool.remove(pick)
    print("  fires in the craters at", [(round(x), round(WORLD - z)) for x, z in fires])
    # Palms near a crater burnt bare; some of those snapped, a few thrown down.
    def burnt_kind(x, z, rng):
        near = any((x - cx) ** 2 + (z - cz) ** 2 < 32 ** 2 for cx, cz, _ in craters)
        if rng.random() >= (0.6 if near else 0.06):
            return None
        roll = rng.random()
        return "fallen" if roll < 0.15 else "snapped" if roll < 0.6 else "bare"
    brng = np.random.default_rng(1947)
    burnt_meshes: dict = {}
    def burnt_mesh(m):
        """Mesh `m` (a palm, copied) without its fronds, its bark charred."""
        if m not in burnt_meshes:
            mesh = copy.deepcopy(doc["meshes"][m])
            prims = []
            for p in mesh["primitives"]:
                mat = doc["materials"][p["material"]]
                if mat.get("name", "").startswith("branch"):
                    continue
                burnt = copy.deepcopy(mat)
                burnt["name"] = mat.get("name", "") + " burnt"
                pbr = burnt.setdefault("pbrMetallicRoughness", {})
                pbr["baseColorFactor"] = [0.30, 0.26, 0.23, 1.0]
                doc["materials"].append(burnt)
                prims.append({**p, "material": len(doc["materials"]) - 1})
            mesh["primitives"] = prims
            mesh["name"] = mesh.get("name", "palm") + " burnt"
            doc["meshes"].append(mesh)
            burnt_meshes[m] = len(doc["meshes"]) - 1
        return burnt_meshes[m]
    before = len(spots)
    trees, bushes, rocks = ([t for t in group if clear(t[1], t[3])] for group in (trees, bushes, rocks))
    prng = np.random.default_rng(1148)
    rocks += [r for p in portals for r in portal_rocks(h, p, prng)]
    spots = trees + bushes + rocks
    print(f"{len(placed_items)} structures, {len(GUNS)} guns, {len(ship_spawns)} ships, {len(VEHICLES)} vehicles; "
          f"{before - len(spots)} trees, bushes and rocks cleared from them")
    burnt_count = {"bare": 0, "snapped": 0, "fallen": 0}
    nuts = []
    for name, x, y, z, yaw, k in spots:
        copier, i = sources[name]
        j = copier.node(i)
        q, scl = [0.0, math.sin(yaw / 2), 0.0, math.cos(yaw / 2)], [k, k, k]
        kind = burnt_kind(x, z, brng) if name in PALMS else None
        if kind:
            burnt_count[kind] += 1
            doc["nodes"][j]["mesh"] = burnt_mesh(doc["nodes"][j]["mesh"])
            lean = {"bare": brng.uniform(0, 6), "snapped": brng.uniform(3, 14), "fallen": brng.uniform(82, 88)}[kind]
            q = quat_mul(q, [math.sin(math.radians(lean) / 2), 0, 0, math.cos(math.radians(lean) / 2)])
            if kind == "snapped":
                scl = [k, k * float(brng.uniform(0.25, 0.55)), k]
            elif kind == "fallen":
                y += 0.25 * k
        doc["nodes"][j].update({"translation": [x, y, -z], "rotation": q, "scale": scl})
        roots.append(j)
        if (x, z) in grove_at:
            if not kind:                                 # the bunch at the top of the trunk, turned with the palm
                ox, oy, oz = TRUNK_TOP[name]
                c, s_ = math.cos(yaw), math.sin(yaw)
                nuts.append(("gav_coconuts", [x + (ox * c + oz * s_) * k, y + (oy - 1.8) * k, -z + (-ox * s_ + oz * c) * k],
                             q, [k, k, k]))
            for _ in range(int(brng.integers(0, 3))):    # windfalls in the grass round it
                a, r = brng.uniform(0, 2 * math.pi), brng.uniform(1.0, 3.5)
                fx, fz = x + r * math.cos(a), z + r * math.sin(a)
                if height_at(h, fx, fz) > WATER_LEVEL + 0.3:
                    b = float(brng.uniform(0, 2 * math.pi))
                    nuts.append(("gav_coconuts_fallen", [fx, height_at(h, fx, fz) - 0.02, -fz],
                                 [0.0, math.sin(b / 2), 0.0, math.cos(b / 2)], None))
    for name, t, q, scl in nuts:
        if name not in copiers:
            src, blob, _ = source(name, GAV)
            copiers[name] = Copier(src, blob, doc, binary, store)
        j = copiers[name].node(source(name, GAV)[2])
        doc["nodes"][j].update({"translation": t, "rotation": q})
        if scl:
            doc["nodes"][j]["scale"] = scl
        roots.append(j)
    print(f"  coconuts: {sum(1 for n in nuts if n[0] == 'gav_coconuts')} bunches, "
          f"{sum(1 for n in nuts if n[0] != 'gav_coconuts')} fallen")
    print(f"{len(craters)} craters; burnt palms: {burnt_count}")
    kinds = {}
    for name, *_ in spots:
        kinds[name] = kinds.get(name, 0) + 1
    print(f"{len(trees)} trees, {len(bushes)} bushes, {len(rocks)} rocks in {len(piles)} clusters:", ", ".join(f"{v} {n}" for n, v in sorted(kinds.items(), key=lambda t: -t[1])))
    for extra in [*copiers.values(), jc, kc, sc, *flag_copiers]:
        extra.animations()
        extra.skins()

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
    for im in doc.get("images", []):                     # a model's, a mod level's: each its own depth; this level's is maps/<dir>/
        uri = im.get("uri", "")
        if "textures/" in uri and uri.startswith("../"):
            im["uri"] = "../../" + uri[uri.index("textures/"):]
    doc["buffers"] = [{"byteLength": len(binary)}]
    write_glb(out / "scene.glb", doc, binary)

    # The collider's lattice, the water's depth.
    (out / "terrain").mkdir(exist_ok=True)
    (out / "terrain" / "heightmap.png").write_bytes(heightmap_png(heightmap))
    # The grass map (grass.js), Guadalcanal's tropical recipe
    # (grass/paint_levels.py) over the owner's grass mask: red how much,
    # patchy; green the height, blue how dry, both varied by the same noise.
    gm = Image.open(SOURCE / "grass_mask.png").convert("L").resize((int(WORLD), int(WORLD)), Image.BOX)
    gz = Image.new("L", gm.size, 0)
    size = int(WORLD)
    amount = np.asarray(gm, np.float32) / 255 * GRASS_AMOUNT
    bare_ground = np.maximum(rock_m, trail_m)                        # no grass on a rock face nor a trail
    if bare_ground.shape != amount.shape:
        bare_ground = ndimage.zoom(bare_ground, amount.shape[0] / bare_ground.shape[0], order=1)
    amount *= np.clip(1.0 - 1.6 * bare_ground, 0, 1)
    for cave in caves:                                   # no grass (nor its detail bumps) over a mouth or thin rock
        MX, MZ, thin = cave["grid"]
        thin = ndimage.binary_dilation(thin, iterations=6)
        cols, rows_ = np.clip(MX[thin].astype(int), 0, size - 1), np.clip((WORLD - MZ[thin]).astype(int), 0, size - 1)
        amount[rows_, cols] = 0.0
    trenches = [[(p["x"] - p["d"][0] * 6, WORLD - p["z"] + p["d"][1] * 6),
                 (p["x"] + p["d"][0] * (p["dug"] + 4), WORLD - p["z"] - p["d"][1] * (p["dug"] + 4))] for p in portals]
    for line, reach in [(CAUSEWAY, 8.0)] + [(q, 8.0) for q in QUAYS] + [(q, 4.0) for q in MOLES] + [(t, TRENCH_HALF + 4.0) for t in trenches]:   # decks flush with the ground: no bumps under them
        pts = np.array(line, float)
        (x0, r0), (x1, r1) = pts.min(axis=0) - reach - 1, pts.max(axis=0) + reach + 1
        rr, xx = np.mgrid[int(r0):int(r1) + 1, int(x0):int(x1) + 1] + 0.5
        dist = np.full(xx.shape, 1e9)
        for a, b in zip(pts, pts[1:]):
            ab = b - a
            t = np.clip(((xx - a[0]) * ab[0] + (rr - a[1]) * ab[1]) / (ab @ ab), 0, 1)
            dist = np.minimum(dist, np.hypot(xx - a[0] - t * ab[0], rr - a[1] - t * ab[1]))
        win = amount[int(r0):int(r1) + 1, int(x0):int(x1) + 1]
        win[dist < reach] = 0.0
    for it in placed_items:                              # nothing grows through a floor: each structure's footprint, and 0.5 m round it
        src, _, i = source(it["name"], it["level"])
        lo, hi = subtree_bounds(src, i)
        kx, kz = (it["scale"][0], it["scale"][2]) if it["scale"] else (1.0, 1.0)
        x0_, x1_, z0_, z1_ = lo[0] * kx - 0.5, hi[0] * kx + 0.5, lo[2] * kz - 0.5, hi[2] * kz + 0.5
        r = math.hypot(max(-x0_, x1_), max(-z0_, z1_))
        c0, c1 = int(max(0, it["x"] - r)), int(min(size - 1, it["x"] + r))
        r0, r1 = int(max(0, WORLD - it["z"] - r)), int(min(size - 1, WORLD - it["z"] + r))
        rr, cc = np.mgrid[r0:r1 + 1, c0:c1 + 1] + 0.5
        lx, lz = to_local(it["x"], it["z"], it["yaw"], cc, WORLD - rr)
        win = amount[r0:r1 + 1, c0:c1 + 1]
        win[(lx > x0_) & (lx < x1_) & (lz > z0_) & (lz < z1_)] = 0.0
    bare_grass = amount <= 0.0
    for i, (wl, depth_) in enumerate(mg.NOISE):
        amount *= 1.0 - depth_ * mg.value_noise(size, WORLD, wl, 1942 + i)
    tall = np.clip(GRASS_HEIGHT + 0.08 * (mg.value_noise(size, WORLD, 41.0, 4242) - 0.5) * 2, 0.22, 0.8)
    dry_ = np.clip(GRASS_DRY + 0.3 * (mg.value_noise(size, WORLD, 67.0, 4343) - 0.5) * 2 - 0.125, 0.0, 0.9)
    to8 = lambda a: Image.fromarray(np.clip(a * 255, 0, 255).round().astype(np.uint8))
    Image.merge("RGB", (to8(amount), to8(tall), to8(dry_))).save(out / "terrain" / "grass.png")
    # Flowers and rocks (grass.js `scatter`): small stones and a few flowers,
    # only in the grass.
    bare = bare_grass                                    # where the grass was cleared: no stones nor flowers either
    rocks = to8(np.asarray(gm, np.float32) / 255 * 0.45 * (0.6 + 0.8 * mg.value_noise(size, WORLD, 13.0, 4545)) * ~bare)
    flowers = Image.fromarray((np.asarray(gm, np.uint16) * 10 // 255 * ~bare).astype(np.uint8))
    Image.merge("RGB", (rocks, gz, flowers)).save(out / "terrain" / "scatter.png")
    back = np.asarray(Image.open(out / "terrain" / "heightmap.png").convert("RGB")).astype(np.int64)
    assert np.array_equal((back[:, :, 0] << 8) | back[:, :, 1], raw), "heightmap.png does not round-trip"
    water_dir = out / "water"
    if water_dir.exists():
        shutil.rmtree(water_dir)
    shutil.copytree(donor_dir / "water", water_dir)
    dim, rgba, max_depth = depth_map(heightmap, WATER_LEVEL)
    Image.frombytes("RGBA", (dim, dim), rgba).save(water_dir / "depth.png")

    # The minimap: the colour map, north up, shaded by the ground's slope.
    (out / "minimap").mkdir(exist_ok=True)
    px = 512
    small = np.asarray(Image.fromarray(colormap).resize((px, px), Image.BILINEAR)).astype(float)
    north_up = np.flipud(h)
    gz, gx = np.gradient(north_up, SPACING)
    light = np.clip(1.0 + 0.6 * (gx - gz) / np.hypot(1, np.hypot(gx, gz)), 0.55, 1.35)
    light = np.asarray(Image.fromarray((light * 100).astype(np.uint8)).resize((px, px), Image.BILINEAR)) / 100.0
    Image.fromarray(np.clip(small * light[..., None], 0, 255).astype(np.uint8)).save(out / "minimap" / "minimap.png")
    if (SOURCE / "minimap.png").exists():                # the owner's own painted minimap wins (2026-12-19)
        Image.open(SOURCE / "minimap.png").convert("RGB").save(out / "minimap" / "minimap.png")

    if (out / "sky").exists():
        shutil.rmtree(out / "sky")
    shutil.copytree(tree / "maps" / (NIGHT_DONOR if NIGHT else SKY_DONOR) / "sky", out / "sky")
    # The ground's close-up grain: Guadalcanal's retail detail map, tiled over the colour map.
    shutil.copyfile(donor_dir / donor_scene["terrainDetail"]["image"], out / "terrain" / "detail.jpg")

    scene = copy.deepcopy(donor_scene)
    us = next((p for p in ship_soldiers if "driver" not in p["name"]), None) or next(p for p in soldier_spawns if p["team"] == 2)
    us = us["position"]
    jp = next(p for p in soldier_spawns if p["team"] == 1)["position"]
    camera = [us[0], us[1] + 1.7, us[2]]
    combat = {"min": [0.0, 0.0, -WORLD], "max": [WORLD, 0.0, 0.0]}
    tickets = copy.deepcopy(json.loads((tree / "maps" / FLAG_DONOR / "scene.json").read_text())["tickets"])
    if NIGHT:                                            # both sides bleed alike (Iwo Jima's are an assault's, Japan 30 a minute)
        tickets["lossPerMin"] = {"team1": NIGHT_BLEED, "team2": NIGHT_BLEED}
    object_spawns = gun_spawns + ship_spawns
    tiles = int(WORLD / PATCH) ** 2
    scene.update({
        "level": LEVEL, "worldSize": WORLD, "waterLevel": WATER_LEVEL,
        "fogStart": 250.0, "fogEnd": 1400.0, "drawDistance": 1500.0,
        "camera": camera, "cameras": {"1": [jp[0], jp[1] + 1.7, jp[2]], "2": camera}, "combatArea": combat,
        "terrain": {"tiles": tiles, "triangles": tiles * round(PATCH / SPACING) ** 2 * 2, "missingTiles": [], "detail": True,
                    "defaultTiles": 0, "materials": None},
        "objects": {"placed": len(spots) + len(placed_items), "skipped": [], "spawners": len(object_spawns), "controlPoints": len(FLAGS),
                    "soldierSpawns": len(soldier_spawns), "parts": len(doc["nodes"]), "triangles": 0,
                    "texturesResolved": len(doc.get("images", [])), "texturesMissing": [],
                    "unresolvedTemplates": [], "missingMeshes": [], "lightmaps": 0,
                    "collision": {"parts": 0, "triangles": 0, "materials": [], "fromOtherLod": []}},
        "water": {**scene["water"], "level": WATER_LEVEL, "worldSize": WORLD, "maxDepth": max_depth,
                  "clarity": WATER_CLARITY},
        "craters": [{"x": round(x, 2), "z": round(-z, 2), "tier": t} for x, z, t in craters],
        "fires": [{"x": round(x, 2), "z": round(-z, 2)} for x, z in fires],
        "terrainHoles": merge_holes([c["spec"] for c in caves]),
        "gameplayMode": "Conquest", "controlPoints": control_points, "soldierSpawns": soldier_spawns,
        "vehicleSoldierSpawns": ship_soldiers, "objectSpawns": object_spawns, "tickets": tickets,
        "modes": {"Conquest": {"gameTypes": ["Conquest"], "controlPoints": control_points,
                               "soldierSpawns": soldier_spawns, "objectSpawns": object_spawns,
                               "vehicleSoldierSpawns": ship_soldiers, "tickets": tickets, "combatArea": combat}},
        "gameTypes": {"Conquest": {"mode": "Conquest", "tickets": tickets}},
        "briefing": {**scene["briefing"],
                     "objectives": "Gavutu and Tanambogo, Solomon Islands, 7-8 August 1942, at full scale. The "
                                   "Japanese hold both islands and Gaomi, joined by the causeway. The US comes from "
                                   "the sea: two destroyers and their landing craft, and the carrier Enterprise with two "
                                   "Dauntless dive bombers. Take the slipway beach, then "
                                   "every Japanese flag."},
        "minimap": {"image": "minimap/minimap.png", "worldToImage": [1 / WORLD, 0.0, 0.0, 0.0, 1 / WORLD, 1.0],
                    "pixels": [px, px], "source": "bake_gavutu.py"},
        "heightmap": {"image": "terrain/heightmap.png", "dim": DIM, "spacing": SPACING, "heightUnits": HEIGHT_UNITS},
        "terrainShade": None, "terrainDetail": {**donor_scene["terrainDetail"], "image": "terrain/detail.jpg"},
        "sounds": {"ambient": scene["sounds"].get("ambient"), "areas": [], "vehicles": [], "flags": []},
        "kitsLike": DONOR,
        "handMade": {"source": "tools/bf1942-models/gavutu", "georef": json.loads((SOURCE / "georef.json").read_text())},
        "caves": cave_routes(h, caves, CAVE_SYSTEMS, portals),
    })
    ai = scene["ai"]
    ai["settings"]["worldMapSize"] = [WORLD, WORLD]
    ai["strategicAreas"] = areas
    ai["landingZones"] = []
    ai["vehicleGroups"] = {}
    for m in ai["searchMaps"]:
        if m["name"].lower().startswith("tank"):
            m["brush"] = TANK_BRUSH
    if NIGHT:
        for m in ai["searchMaps"]:
            if m["name"].lower().startswith("infantry"):
                m["waterDepth"] = NIGHT_WADE
    if not NIGHT:                                        # the day's own AI: Japan holds, the US lands (level-ai/gavutu)
        own = load_level_ai(authored_ai_files("gavutu")).to_json()
        ai.update({k: own[k] for k in ("strategicAreas", "landingZones", "conditions", "prerequisites", "strategies",
                                       "sideStrategies")})
    sky_level = json.loads((tree / "maps" / (NIGHT_DONOR if NIGHT else SKY_DONOR) / "scene.json").read_text())
    scene.update({k: copy.deepcopy(sky_level[k]) for k in SKY_KEYS})
    if NIGHT:
        night = json.loads((tree / "maps" / NIGHT_DONOR / "scene.json").read_text())
        scene.update({k: copy.deepcopy(night[k]) for k in NIGHT_KEYS})
        scene["lensFlare"] = None
        for k in ("color", "deepColor", "shallowColor"):
            scene["water"][k] = [round(v * 0.3, 3) for v in scene["water"][k]]
        scene["briefing"]["objectives"] = (
            "Gavutu and Tanambogo, evening of 7 August 1942. The Marines hold Gavutu; the Japanese still hold "
            "Tanambogo across the causeway, and their men in Gavutu's caves have not given up. The US goes in "
            "from Gavutu by the light of a burning fuel dump. Take Tanambogo; hold Gavutu through the night.")
    # The opening view, both sides alike (the owner's two pictures, 2026-12-22): x, y, z, yaw, pitch
    # (free-camera.js reads the yaw and pitch). Day: on the mole by the two wrecks; night: the causeway's bridge.
    view = OPENING_VIEW_NIGHT if NIGHT else OPENING_VIEW
    scene["camera"] = view
    scene["cameras"] = {"1": view, "2": view}
    (out / "scene.json").write_text(json.dumps(scene, indent=1) + "\n")

    # Listed in the singleplayer menu (the owner, 2026-12-22): its row in maps.json and in the menu's own list.
    title = "GAVUTU-TANAMBOGO: NIGHT" if NIGHT else "GAVUTU-TANAMBOGO"
    menu_path = tree / "maps" / "_shared" / "hud" / "menu" / "menu-levels.json"
    menu = json.loads(menu_path.read_text())
    menu["levels"] = [r for r in menu["levels"] if r.get("dir") != DIR] + [{
        "dir": DIR, "level": LEVEL, "title": title, "titleSource": "bake_gavutu.py", "loadingTitle": title,
        "singlePlayer": True, "singlePlayerSides": {"axis": True, "allied": True},
        "axis": {"skin": "JapaneseSoldier", "nation": "jp", "flag": "icon_flag_jp", "nationSource": "bake_gavutu.py"},
        "allied": {"skin": "USMarineSoldier", "nation": "us", "flag": "icon_flag_us", "nationSource": "bake_gavutu.py"},
        "thumbnail": f"thumbnails/{DIR}.png"}]
    menu_path.write_text(json.dumps(menu, indent=1) + "\n")
    rows_path = tree / "maps" / "maps.json"
    rows = json.loads(rows_path.read_text()) if rows_path.exists() else []
    rows = [r for r in rows if r.get("name") != LEVEL]
    rows.append({"name": LEVEL, "mod": "bf1942", "glb": f"{DIR}/scene.glb", "report": f"{DIR}/scene.json",
                 "worldSize": WORLD, "tiles": tiles, "objects": len(spots),
                 "loading": {"title": "GAVUTU-TANAMBOGO: NIGHT" if NIGHT else "GAVUTU-TANAMBOGO", "background": f"_shared/load/{DIR}.webp",
                             "music": "_shared/music/vehicle4.mp3", "theme": "vanilla"}})
    rows_path.write_text(json.dumps(rows, indent=1) + "\n")
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--tree", type=Path, default=HERE / "viewer-4x")
    ap.add_argument("--night", action="store_true", help="bake gavutu_night: the evening of 7 August")
    args = ap.parse_args()
    if args.night:
        global LEVEL, DIR, NIGHT, FLAGS, VEHICLES, GUNS
        LEVEL, DIR, NIGHT = "Gavutu_Night", "gavutu_night", True
        FLAGS, VEHICLES = NIGHT_FLAGS, NIGHT_VEHICLES
        # No aircraft at night, so no AA: each post a machine gun in its sandbag nest (owner, 2026-12-21)
        GUNS = [("MachinegunSpawner", MG, *g[2:]) if g[0] == "AAGunSpawner" else g for g in GUNS]
    out = bake(args.tree.resolve())
    print("wrote", out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
