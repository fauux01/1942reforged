#!/usr/bin/env python3
"""Starter grass and scatter maps for every level (features/grass-density-map,
"Every level painted").

    python3 tools/bf1942-models/grass/paint_levels.py              # every level but the published ones
    python3 tools/bf1942-models/grass/paint_levels.py berlin xpack1/anzio

Writes `maps/<level>/terrain/grass.png` and `scatter.png` (an expansion's
under `maps/mods/xpackN/<level>/`), the same channels and orientation as
Bocage's and Iwo Jima's (see `make_grass_maps.py`), and copies both into the
level's painting references (`out/paint-refs/<level>/`) so they stack over
the other layers. They are WORK FILES for the owner to paint over, not the
answer: every level's `LEVELS` line in `grass.js` says `live: false`.

What every level gets, from what the level already says about its ground:

- grass by the material map's ground type (`SHARE`: grass full, dirt and
  rock some, roads, beaches and water none), scaled by the level's climate
  (`CLIMATES`) and by how green its colour tiles are against the level's own
  range (on a winter level by how warm, heather and dead grass, not snow),
  thinning past the climate's slope and gone on cliffs;
- nothing on roads (the material map's road types, and the roads and
  tracks found in the colour tiles, `colour_roads`; padded), in water (under
  the water line + 0.3 m, or the water type, padded 1 m), on beaches (wet
  sand), inside buildings, or round the bases: every flag cleared
  (`FLAG_CLEAR` m, a main base's wider), every vehicle and gun spawn
  (`SPAWN_CLEAR` m);
- scatter red (rocks) where grass gives out on slopes, a few anywhere, and
  a band along the buildings' walls; on a bombed level (`rubble` at least
  `RUBBLE_MODELS`) that band is RUBBLE, its own map `rubble.png` (grey, how
  much) for the rubble pieces, (`rubble`, strongest on Berlin
  and Stalingrad), never out in the road past `RUBBLE_ROAD_M` m from a wall;
  blue flowers on the green levels only; none of it in water, roads or bases.
- detail: a road's verge (taller, flowers, stones pushed off it), under the
  trees (taller grass, stones), the banks (grass thins to the water's edge,
  greener and taller just above it), field edges where two ground types meet
  (stones, flowers), trampled shorter grass round every clearing, and scatter
  GREEN as a plan for shrubs (the game does not draw them yet).

Bocage and Iwo Jima are published and painted by `make_grass_maps.py`; this
skips them unless named.
"""

from __future__ import annotations

import json
import re
import shutil
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parent))
import make_grass_maps as mg  # noqa: E402
import make_paint_refs as pr  # noqa: E402

PUBLISHED = {"bocage", "iwo_jima"}

#: Climate of each level (by its folder name), and what a climate means.
#: `amount` scales all grass; `share` overrides `SHARE` per ground type;
#: `slope` (degrees) where grass starts thinning and where it is gone;
#: `height`, `dry` the green and blue channels' base; `verge` more grass in
#: the strip beside a road (desert: what rain runs off a track grows);
#: `lush` taller, greener grass on a bank just above the water; `shrubs`
#: the shrub plan's strength (scatter green); `flowers`, `rocks`
#: (base, steep), `rubble` the band along walls; `look` the tuner preset the
#: level's `LEVELS` line starts from.
CLIMATES = {
    "green": dict(verge=0.15, lush=1.0, shrubs=1.0, amount=1.0, share={}, slope=(26, 36), height=0.5, dry=0.25, flowers=0.35,
                  rocks=(0.05, 0.7), rubble=0.25, look="meadow"),
    "dry": dict(verge=0.25, lush=0.8, shrubs=0.8, amount=0.8, share={"dry dirt": 0.45}, slope=(24, 34), height=0.45, dry=0.5, flowers=0.12,
                rocks=(0.08, 0.8), rubble=0.3, look="scrub"),
    "tropical": dict(verge=0.1, lush=1.0, shrubs=1.0, amount=1.0, share={"dry sand": 0.15}, slope=(28, 38), height=0.55, dry=0.15, flowers=0.12,
                     rocks=(0.04, 0.6), rubble=0.25, look="lush"),
    "desert": dict(verge=0.6, lush=0.0, shrubs=0.3, amount=0.5, share={"dry sand": 0.4, "rock": 0.45, "dry dirt": 0.5}, slope=(20, 30), height=0.4,
                   dry=0.7, flowers=0.0, rocks=(0.14, 0.9), rubble=0.35, look="desert"),
    "winter": dict(verge=0.0, lush=0.0, shrubs=0.4, amount=0.55, share={"frozen": 0.7}, slope=(22, 32), height=0.4, dry=0.75, flowers=0.0,
                   rocks=(0.08, 0.6), rubble=0.3, look="winter"),
    "urban": dict(verge=0.2, lush=0.3, shrubs=0.5, amount=0.35, share={"gravel": 0.1}, slope=(24, 34), height=0.4, dry=0.55, flowers=0.03,
                  rocks=(0.03, 0.5), rubble=1.0, look="scrub"),
}
CLIMATE_OF = {
    "aberdeen": "desert", "battleaxe": "desert", "el_alamein": "desert", "gazala": "desert",
    "tobruk": "desert", "raid_on_agheila": "desert",
    "coral_sea": "tropical", "guadalcanal": "tropical", "invasion_of_the_philippines": "tropical",
    "midway": "tropical", "wake": "tropical",
    "battle_of_the_bulge": "winter", "eagles_nest": "winter", "hellendoorn": "winter", "telemark": "winter",
    "berlin": "urban", "stalingrad": "urban",
    "husky": "dry", "salerno": "dry", "cassino": "dry", "gothic_line": "dry", "anzio": "dry",
    "santo_croce": "dry", "kursk": "dry",
}
#: Rubble on a level whose climate is not urban but whose towns are bombed.
RUBBLE_OF = {"liberation_of_caen": 0.7, "essen": 0.7, "market_garden": 0.45, "cassino": 0.6, "kharkov": 0.8}
#: A level with this much rubble or more gets `rubble.png`, the rubble
#: pieces' own map (`rubble.json`: brick, concrete, beams); below it the band
#: along the walls is only a few more stones.
RUBBLE_MODELS = 0.45

#: Grass share by ground-type label keyword (first match wins); "road" and
#: "water" are bare.
SHARE = [("road", 0.0), ("water", 0.0), ("wet sand", 0.0), ("juicy grass", 1.0), ("dry grass", 0.9),
         ("frozen", 0.6), ("reserved", 0.65), ("wet dirt", 0.4), ("dry dirt", 0.35), ("mud", 0.3),
         ("gravel", 0.25), ("rock", 0.4), ("dry sand", 0.2)]
BARE_PAD_M = 2.0           # roads and beaches, grown this far
WATER_PAD_M = 1.0
BUILDING_PAD_M = 1.0
SPAWN_CLEAR = (7.0, 11.0)  # metres: none inside, full again outside
FLAG_CLEAR = (10.0, 16.0)
BASE_CLEAR = (22.0, 32.0)  # a main base's flag (one the other side cannot take)
ROAD_SCORE = 2.2          # a colour road: this many deviations lighter and less green
ROAD_MIN_M = 45.0          # and at least this long
WARM = (0.02, 0.12)        # winter: grass where the colour is this much redder than blue (heather, not snow)
VERGE_M = (4.0, 8.0)       # a road's verge: full to here past the bare strip, gone by here
TREE_M = (2.0, 7.0)        # under a tree: taller grass, stones, shrubs; gone by here
BANK_M = (0.3, 1.2)        # grass thins to nothing at the water's edge, height above it
LUSH_M = (2.0, 6.0)        # a lush bank, up to this far above the water
EDGE_M = 3.0               # where two ground types meet: a field's edge
TRAMPLE_M = 15.0           # shorter grass this far past a clearing (feet, tyres)
RUBBLE_M = (4.0, 2.0)      # the band along a wall: grown, blurred
RUBBLE_ROAD_M = 2.5        # rubble on a road only this close to a wall
#: On a level with rubble pieces: the band along walls (grown, softened, m),
#: wider than the stones' band; a thin spread (`RUBBLE_SPREAD` of full) of
#: debris within `RUBBLE_NEAR_M` of any wall; the stones, times
#: `ROCKS_BOMBED`.
RUBBLE_WIDE_M = (6.0, 3.0)
RUBBLE_NEAR_M = (12.0, 26.0)
RUBBLE_SPREAD = 0.8
ROCKS_BOMBED = 0.3
#: Nothing within `OBJECT_PAD_M` of a placed object's footprint.
OBJECT_PAD_M = 0.4
#: A placed mesh this close to the ground at every corner is a pavement.
FLUSH_M = 0.12
#: Debris on a road past `RUBBLE_ROAD_M` from a wall: this share, fading
#: out over these metres from the wall.
RUBBLE_ROAD = 0.45
RUBBLE_ROAD_FADE_M = (4.0, 8.0)
#: Placed ruins and rubble mounds, which the debris band hugs like walls;
#: every placed object but trees and the level's own furniture.
RUINS = re.compile(r"ruin|rubble", re.I)
NOT_RUINS = re.compile(r"^(?!.*(ruin|rubble))(?:" + mg.BUILDINGS.pattern + ")", re.I)
OBJECTS = re.compile(r"^(?!" + pr.SKIP.pattern[1:] + r")(?!.*(" + pr.TREES.pattern + r"))", re.I)


def grow(mask: np.ndarray, metres: float, px: float) -> np.ndarray:
    n = 2 * int(round(metres * px)) + 1
    if n <= 1:
        return mask
    return np.asarray(Image.fromarray(mask.astype(np.uint8) * 255, "L").filter(ImageFilter.MaxFilter(n))) > 0


def distance_to(points, size: int, px: float, world: float, reach: float) -> np.ndarray:
    near = np.full((size, size), 1e9, np.float32)
    r_px = int(np.ceil(reach * px)) + 1
    for x, z in points:
        c, r = x * px, (z + world) * px
        r0, r1 = int(max(0, r - r_px)), int(min(size, r + r_px + 1))
        c0, c1 = int(max(0, c - r_px)), int(min(size, c + r_px + 1))
        if r0 >= r1 or c0 >= c1:
            continue
        yy, xx = np.mgrid[r0:r1, c0:c1]
        dist = np.hypot(xx - c, yy - r) / px
        near[r0:r1, c0:c1] = np.minimum(near[r0:r1, c0:c1], dist)
    return near


def blur(a: np.ndarray, metres: float, px: float) -> np.ndarray:
    from scipy.ndimage import gaussian_filter
    return gaussian_filter(a.astype(np.float32), metres * px)


def colour_roads(col: np.ndarray, covered: np.ndarray, px: float) -> np.ndarray:
    """Roads and tracks the material map does not name, from the colour
    tiles: thin lines lighter and less green than the ground round them
    (`ROAD_SCORE` deviations), kept only as long shapes (`ROAD_MIN_M`), so a
    pale patch in a field is not taken for one. Not for snow, where a track
    is grey in white (a winter level grows only on warm ground instead)."""
    from scipy.ndimage import find_objects, gaussian_filter as gf, label
    lum = gf(col.mean(axis=-1), 1.0 * px)
    ch = gf(col[..., 1] / (col.sum(axis=-1) + 1e-3), 1.0 * px)
    lr, cr = lum - gf(lum, 8 * px), ch - gf(ch, 8 * px)
    score = lr / (np.sqrt(gf(lr ** 2, 24 * px)) + 1e-4) - cr / (np.sqrt(gf(cr ** 2, 24 * px)) + 1e-5)
    road = gf(((score > ROAD_SCORE) & covered).astype(np.float32), 1.5 * px) > 0.35
    lab, k = label(road)
    keep = np.zeros(k + 1, bool)
    for i, sl in enumerate(find_objects(lab), 1):
        if max(sl[0].stop - sl[0].start, sl[1].stop - sl[1].start) >= ROAD_MIN_M * px:
            keep[i] = True
    return keep[lab]


def ground_footprint(d: Path, pattern: re.Pattern, hgt: np.ndarray, world: float, px: float,
                     size: int, near_m: float = 1.0, flush_m: float = None) -> np.ndarray:
    """Where a placed object meets the ground: every triangle of its meshes
    whose lowest corner is within `near_m` m of the ground and which rises
    more than `FLUSH_M` above it, drawn from above.
    A mesh's box would cover a block's streets and yards; a roof or a
    bridge's deck is not on the ground."""
    j, b = mg.read_glb_json(d / "scene.glb")
    off = 20 + struct.unpack("<I", b[12:16])[0] + 8
    nodes, meshes, accs, views = j["nodes"], j["meshes"], j["accessors"], j["bufferViews"]

    def arr(k, dtype, width):
        a = accs[k]
        v = views[a["bufferView"]]
        start = off + v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(b, dtype, a["count"] * width, start).reshape(-1, width)

    cache = {}
    img = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(img)

    def walk(i, parent, top):
        nd = nodes[i]
        m = parent @ mg.node_matrix(nd)
        if "mesh" in nd and pattern.search(top):
            for k, prim in enumerate(meshes[nd["mesh"]]["primitives"]):
                if (nd["mesh"], k) not in cache:
                    cache[nd["mesh"], k] = (arr(prim["attributes"]["POSITION"], "<f4", 3).astype(np.float64),
                                            arr(prim["indices"], "<u2", 1).reshape(-1, 3))
                pos, tri = cache[nd["mesh"], k]
                w = pos @ m[:3, :3].T + m[:3, 3]
                col = np.clip((w[:, 0] * px).astype(int), 0, size - 1)
                row = np.clip(((w[:, 2] + world) * px).astype(int), 0, size - 1)
                up = (w[:, 1] - hgt[row, col])[tri]
                # On the ground and rising out of it: a wall's foot, a mound,
                # a kerb. A pavement lying flush (every corner within `FLUSH_M`)
                # is the ground itself; what lies on it shows.
                low = (up.min(axis=1) < near_m) & (up.max(axis=1) > (FLUSH_M if flush_m is None else flush_m))
                for t in tri[low]:
                    draw.polygon([(w[q, 0] * px, (w[q, 2] + world) * px) for q in t], fill=255, outline=255)
        for c in nd.get("children", []):
            walk(c, m, top)

    for i in j["scenes"][j.get("scene", 0)]["nodes"]:
        walk(i, np.eye(4), nodes[i].get("name", ""))
    return np.asarray(img) > 0


def paint(name: str) -> dict:
    d = pr.level_dir(name)
    key = name.split("/")[-1]
    clim_name = CLIMATE_OF.get(key, "green")
    C = CLIMATES[clim_name]
    scene = json.loads((d / "scene.json").read_text())
    world = float(scene["worldSize"])
    size = int(round(world))
    px = size / world
    hgt, slope = mg.heights_1m(d, scene, size)
    sea = float(scene.get("waterLevel") or 0.0)
    above = hgt - sea

    # Ground types.
    spec = scene["terrain"]["materials"]
    ids = np.asarray(Image.open(d / spec["image"]))[..., 0]
    ids = np.asarray(Image.fromarray(np.flipud(ids)).resize((size, size), Image.NEAREST))
    labels = {int(k): v.strip().lower() for k, v in spec.get("labels", {}).items()}
    share = np.full(256, 0.5, np.float32)
    road_ids, water_ids, beach_ids, rock_ids = [], [], [], []
    for k, label in labels.items():
        for kw, v in SHARE:
            if kw in label:
                share[k] = v
                break
        for kw, v in C["share"].items():
            if kw in label:
                share[k] = v
        if "road" in label:
            road_ids.append(k)
        if "water" in label:
            water_ids.append(k)
        if "wet sand" in label:
            beach_ids.append(k)
        if re.search(r"\brock\b", label):
            rock_ids.append(k)
    col = mg.colour_tiles(d, world, size)
    covered = col.max(axis=-1) > 0
    winter = clim_name == "winter"
    road = np.isin(ids, road_ids)
    found = np.zeros_like(road) if winter else colour_roads(col, covered, px)
    road = road | found
    water = (above < 0.3) | np.isin(ids, water_ids)
    water = grow(water, WATER_PAD_M, px)
    bare = grow(road | np.isin(ids, beach_ids), BARE_PAD_M, px)

    # How green the colour tiles are, against this level's own range.
    s = col.sum(axis=-1) + 1e-3
    chroma = blur(col[..., 1] / s, 2.0, px)
    land = ~water
    sample = chroma[covered & land]
    if sample.size > 1000:
        lo, hi = np.percentile(sample, [25, 90])
        green = mg.smoothstep(lo, max(hi, lo + 1e-3), chroma)
        green[~covered] = 0.5
    else:
        green = np.full((size, size), 0.5, np.float32)

    # Buildings, and the band along their walls.
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    # A building by its box; a ruin or a rubble mound by its own shape seen
    # from above (a mound's box covers the street round it: Berlin's
    # `rubble03` is about 300 m2 of box). The band hugs both.
    hulls = mg.building_hulls(d, NOT_RUINS)
    for hl in hulls:
        if len(hl) >= 3:
            draw.polygon([(x * px, (z + world) * px) for x, z in hl], fill=255)
    ruins = ground_footprint(d, RUINS, hgt, world, px, size, near_m=1e9, flush_m=-1e9)
    walls = (np.asarray(mask) > 0) | ruins
    building = grow(walls, BUILDING_PAD_M, px)
    # Every other placed object (sandbags, wrecks, crates, fences, ruins'
    # bits): nothing under it. A stone inside a mound's mesh is lit by the
    # mound's own shadow at nearly its depth, and speckles (the owner,
    # 2026-12-05: "some weird shadow/lighting bug with the rock in Berlin").
    objects = grow(ground_footprint(d, OBJECTS, hgt, world, px, size), OBJECT_PAD_M, px) | grow(walls, OBJECT_PAD_M, px)

    # Clearings: flags (main bases wider), vehicle and gun spawns.
    cps = scene.get("controlPoints") or []
    base_pts = [(p["position"][0], p["position"][2]) for p in cps if p.get("unableToChangeTeam")]
    flag_pts = [(p["position"][0], p["position"][2]) for p in cps if not p.get("unableToChangeTeam")]
    spawn_pts = [(e["position"][0], e["position"][2]) for e in scene.get("objectSpawns") or []]
    clear = np.ones((size, size), np.float32)
    for pts, (c_in, c_out) in ((base_pts, BASE_CLEAR), (flag_pts, FLAG_CLEAR), (spawn_pts, SPAWN_CLEAR)):
        if pts:
            clear *= mg.smoothstep(c_in, c_out, distance_to(pts, size, px, world, c_out))
    cleared = clear < 0.5
    trample = np.ones((size, size), np.float32)
    for pts, (c_in, c_out) in ((base_pts, BASE_CLEAR), (flag_pts, FLAG_CLEAR), (spawn_pts, SPAWN_CLEAR)):
        if pts:
            trample *= mg.smoothstep(c_out, c_out + TRAMPLE_M, distance_to(pts, size, px, world, c_out + TRAMPLE_M))

    # Detail: verges, trees, banks, field edges.
    from scipy.ndimage import distance_transform_edt as edt
    road_d = edt(~road) / px if road.any() else np.full((size, size), 1e9, np.float32)
    verge = mg.smoothstep(BARE_PAD_M, BARE_PAD_M + 1.0, road_d) * (1.0 - mg.smoothstep(*VERGE_M, road_d))
    tree_pts = mg.placed_points(d, mg.TREES)
    if tree_pts:
        tm = Image.new("L", (size, size), 0)
        td = ImageDraw.Draw(tm)
        for x, z in tree_pts:
            td.ellipse([x * px - px, (z + world) * px - px, x * px + px, (z + world) * px + px], fill=255)
        under = 1.0 - mg.smoothstep(*TREE_M, edt(np.asarray(tm) == 0) / px)
    else:
        under = np.zeros((size, size), np.float32)
    bank = mg.smoothstep(*BANK_M, above)
    lush = C["lush"] * bank * (1.0 - mg.smoothstep(*LUSH_M, above))
    seam = np.zeros((size, size), bool)
    seam[1:, :] |= ids[1:, :] != ids[:-1, :]
    seam[:, 1:] |= ids[:, 1:] != ids[:, :-1]
    seam &= ~np.isin(ids, road_ids)
    edge = np.clip(blur(grow(seam, EDGE_M * 0.5, px).astype(np.float32), EDGE_M * 0.5, px) * 1.5, 0.0, 1.0)

    # Grass.
    s0, s1 = C["slope"]
    flat = 1.0 - mg.smoothstep(s0, s1, slope)
    made = blur(share[ids], 2.0, px)
    if winter:
        warm = (col[..., 0] - col[..., 2]) / (col.mean(axis=-1) + 0.05)
        warm = mg.smoothstep(*WARM, blur(warm, 1.5, px))
        warm[~covered] = 0.3
        g = C["amount"] * made * (0.15 + 1.1 * warm) * flat * clear
    else:
        g = C["amount"] * made * (0.55 + 0.6 * green) * flat * clear
    g = g * bank * (1.0 + C["verge"] * verge) * (1.0 + 0.15 * under + 0.2 * lush)
    for i, (wl, depth) in enumerate(mg.NOISE):
        g *= 1.0 - depth * mg.value_noise(size, world, wl, 1942 + i)
    g[water | bare | building | objects] = 0.0
    n1 = mg.value_noise(size, world, 41.0, 4242)
    n2 = mg.value_noise(size, world, 67.0, 4343)
    h = C["height"] - 0.14 * mg.smoothstep(8.0, s1, slope) + 0.12 * green + 0.08 * (n1 - 0.5) * 2.0
    h = h + 0.10 * verge + 0.12 * under + 0.18 * lush
    h = np.clip(h * (0.7 + 0.3 * trample), 0.22, 0.8)
    b = np.clip(C["dry"] + 0.3 * (n2 - 0.5) * 2.0 - 0.25 * green - 0.2 * lush + 0.08 * verge, 0.0, 0.9)

    # Scatter: rocks, rubble along walls, flowers.
    n3 = mg.value_noise(size, world, 23.0, 4444)
    n4 = mg.value_noise(size, world, 13.0, 4545)
    steep = mg.smoothstep(s0, s1 + 4, slope) * (1.0 - 0.75 * mg.smoothstep(46.0, 60.0, slope))
    rocky = blur(np.isin(ids, rock_ids).astype(np.float32), 3.0, px)
    r = C["rocks"][0] + C["rocks"][1] * steep + 0.2 * rocky + 0.12 * verge + 0.1 * under + 0.25 * edge
    r = r * (0.6 + 0.8 * n4)
    rubble = RUBBLE_OF.get(key, C["rubble"])
    pieces = rubble >= RUBBLE_MODELS
    grown, soft_m = RUBBLE_WIDE_M if pieces else RUBBLE_M
    band = blur(grow(walls, grown, px).astype(np.float32), soft_m, px)
    band = band * (1.0 - walls) * (0.45 + 0.9 * n4) * (0.6 + 0.6 * n3)
    near_wall = grow(walls, RUBBLE_ROAD_M, px)
    band[road & ~near_wall] = 0.0
    if pieces:
        # A bombed town: the debris is bricks, concrete and wood, not
        # stones (the owner: "Should be more debris, less rocks in Berlin").
        # A thin spread of it anywhere within `RUBBLE_NEAR_M` of a wall, off
        # the roads; stones a third of what they were, none in the band.
        wall_d = edt(~walls) / px if walls.any() else np.full((size, size), 1e9, np.float32)
        near = (1.0 - mg.smoothstep(*RUBBLE_NEAR_M, wall_d)) * mg.smoothstep(0.1, 0.5, n3)
        rb = rubble * np.clip(np.maximum(band, RUBBLE_SPREAD * near), 0.0, 1.0)
        # The streets: thinner, and only near the walls (the owner, first
        # "not in the middle of the road", then "way more density"): full
        # to `RUBBLE_ROAD_M`, `RUBBLE_ROAD` of it out to `RUBBLE_ROAD_FADE_M`,
        # none further out.
        on_road = bare & ~near_wall
        fade = RUBBLE_ROAD * (1.0 - mg.smoothstep(*RUBBLE_ROAD_FADE_M, wall_d))
        rb[on_road] *= fade[on_road]
        r = r * ROCKS_BOMBED
    else:
        r = np.maximum(r, rubble * band)
        rb = None
    off = water | walls | cleared | (bare & ~near_wall) | objects
    r[off] = 0.0
    if rb is not None:
        rb[water | walls | cleared | objects] = 0.0
    f = C["flowers"] * (mg.smoothstep(0.6, 0.85, n3) + 1.2 * verge * mg.smoothstep(0.4, 0.7, n2) + 0.6 * edge)
    f = f * np.clip(g * 1.4, 0.0, 1.0)
    f[off | building] = 0.0
    # Shrubs (scatter green): a plan for a shrub grid the game does not
    # draw yet. Field edges, verges, under the trees, the banks; in a bombed
    # town, weeds up the walls.
    sh = 0.6 * edge + 0.5 * verge * mg.smoothstep(0.5, 0.8, n3) + 0.7 * under + 0.4 * lush + 0.3 * band
    sh = C["shrubs"] * sh * (0.5 + 0.8 * n4) * flat
    sh[off | building | (bare & ~near_wall)] = 0.0

    to8 = lambda a: (np.clip(a, 0, 1) * 255).round().astype(np.uint8)
    terrain = d / "terrain"
    terrain.mkdir(exist_ok=True)
    Image.fromarray(np.dstack([to8(g), to8(h), to8(b)]), "RGB").save(terrain / "grass.png", optimize=True)
    Image.fromarray(np.dstack([to8(r), to8(sh), to8(f)]), "RGB").save(
        terrain / "scatter.png", optimize=True)
    ref = pr.OUT / name
    rubble_png = terrain / "rubble.png"
    if rb is not None:
        Image.fromarray(to8(rb), "L").save(rubble_png, optimize=True)
    else:
        rubble_png.unlink(missing_ok=True)
    if ref.exists():
        if rb is not None:
            shutil.copyfile(rubble_png, ref / "rubble.png")
        shutil.copyfile(terrain / "grass.png", ref / "grass.png")
        shutil.copyfile(terrain / "scatter.png", ref / "scatter.png")
        (ref / "grass-blank.png").unlink(missing_ok=True)
    return {
        "level": name, "key": key, "climate": clim_name, "look": C["look"],
        "grass": round(float(g[land].mean()), 3), "foundRoads": round(float((found & land).mean()), 3), "bare": round(float((bare & land).mean()), 3),
        "rocks": round(float(r[land].mean()), 3), "rubble": rubble, "flowers": round(float(f[land].mean()), 4),
        "buildings": len(hulls), "clearings": len(base_pts) + len(flag_pts) + len(spawn_pts),
        "inWater": int(((g > 0) | (r > 0) | (f > 0) | (sh > 0))[above < 0.3].sum()),
        "shrubs": round(float(sh[land].mean()), 3), "pieces": bool(pieces), "trees": len(tree_pts),
    }


def main(argv: list[str]) -> int:
    names = argv or [n for n in pr.levels() if n.split("/")[-1] not in PUBLISHED]
    for n in names:
        r = paint(n)
        print(f"{n:30s} {r['climate']:8s} grass {r['grass']:.3f}  bare {r['bare']:.3f}  rocks {r['rocks']:.3f}"
              f" (colour roads {r['foundRoads']:.3f})  rubble {r['rubble']}{' +pieces' if r['pieces'] else ''}  flowers {r['flowers']:.4f}  {r['buildings']} buildings,"
              f" {r['clearings']} clearings, {r['trees']} trees, shrubs {r['shrubs']:.3f}, in water {r['inWater']}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
