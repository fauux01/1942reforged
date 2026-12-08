#!/usr/bin/env python3
"""The grass's maps (features/grass-density-map).

    python3 tools/bf1942-models/grass/make_grass_maps.py            # cards + Bocage's starter map
    python3 tools/bf1942-models/grass/make_grass_maps.py --cards    # the atlas only

1. `cards.png`: `cards_raw.png` (Blender's render, `make_grass_blender.py`)
   with its colour bled out into the clear pixels, so a mip or a filtered
   edge never mixes in the black of the clear background (the white rims the
   first gear textures had). Alpha is left as rendered.

2. A level's STARTER grass map, `maps/<level>/terrain/grass.png`: 8-bit RGB,
   each channel on its own (viewer-4x/grass.js reads them one at a time):
   red how much grass (white full, black none, grey sparser), green how tall
   (128 as made, black a third, white 2.5 times), blue how dry (black the
   level's green, white straw). The starter map's green and blue come from
   the level's field edges, roads, trees, buildings and open ground
   (`paint_height_dry`). One pixel a metre
   (2048 x 2048 on a 2048 m level), in the in-game map's orientation: it lies
   pixel for pixel on `maps/<level>/minimap/minimap.png` (row 0 is the map's
   top edge, z = -worldSize; column 0 is x = 0). That is upside down against
   the level's own `heightmap.png`, `materials.png` and `shade.png` (row 0 at
   z = 0); the page flips it on load.

   Made from what the level already says about its ground:
   - the material map (`terrain/materials.png`): each material's share
     (`WEIGHTS`, by label: juicy grass full, dry grass most, roads, mud,
     sand and rock none), blurred a few metres so a field's edge thins out;
   - a slow noise over it (`NOISE`), so a field has denser and thinner parts;
   - nothing under the water line (+0.3 m) or within `BUILDING_PAD` m of a
     building's walls (grass through a barn's floor), read off `scene.glb`.

3. The level's starter SCATTER map, `maps/<level>/terrain/scatter.png`, the
   same size and orientation: red rocks (field edges, verges, the wild
   hills), green kept for shrubs (none yet), blue flowers (meadow patches,
   verges), none on roads, water or buildings (`paint_scatter`). And
   `stone.jpg`, the rocks' texture, from `stone_raw.png`
   (`make_scatter_blender.py`).

   A level whose material map is one ground all over (Iwo Jima) is painted
   from its colour tiles, height above the sea and slope instead, with no
   grass past its profile's slope (`COLOUR_LEVELS`, `make_from_colour`).

   The owner paints over these: they are a starting point, not the answer.
   `grass-guide.png` beside this script is the minimap with the starter
   map laid over it in green, to paint against.
"""

from __future__ import annotations

import argparse
import json
import re
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
VIEWER = HERE.parent / "viewer-4x"
SHARED = VIEWER / "maps" / "_shared" / "grass"

#: Grass share by terrain material label (`scene.json` terrain.materials.labels).
WEIGHTS = {
    "juicy grass": 1.0,
    "dry grass": 0.85,
    "grass": 1.0,
}
#: A placed template whose footprint keeps grass out: a building, by name.
BUILDINGS = re.compile(
    r"barn|house|church|lumbermill|windmill|hospital|barack|airrep|landrep|supplyde|repport|farm|ruin|rubble",
    re.I)
BUILDING_PAD = 0.75
#: The starter map's green (height) and blue (dryness), 0..1 (green 0.5 is
#: the tuft as made). Each is a sum of soft masks made from what the level
#: says (`paint_height_dry`), so every change is gradual:
#:   field edges   taller where one field's ground meets another's
#:                 (the hedgerow lines on the in-game map)
#:   road verges   taller and drier a few metres off a dirt road
#:   wild ground   taller (and patchily dry) far from any field, road or
#:                 building: the rolling hills round the edge of the map
#:   tree bases    taller round a tree, where no one mows
#:   buildings     taller in the uncut skirt round a building
#:   dry grass     the level's own "dry grass" ground a little straw-coloured
#:   noise         slow, so no stretch is uniform
HEIGHT = {"base": 0.5, "edge": 0.26, "verge": 0.2, "wild": 0.24, "tree": 0.2,
          "skirt": 0.14, "noise": 0.07, "lo": 0.3, "hi": 0.88}
DRY = {"dry_ground": 0.22, "verge": 0.18, "wild": 0.35, "noise": 0.15, "hi": 0.7}
#: A placed template that is a tree, by name.
TREES = re.compile(r"birtch|asp\d|_asp|tree|oak|pine|elm|poplar", re.I)
#: The starter scatter map (`scatter.png`, `paint_scatter`): red rocks, blue
#: flowers, each a sum of the same soft masks and two more noises.
ROCKS = {"base": 0.1, "edge": 0.6, "verge": 0.3, "wild": 0.6, "tree": 0.25}
FLOWERS = {"patch": 0.85, "verge": 0.45, "wild": 0.2}
#: The noise: wavelengths (m) and depth (how far it pulls the density down).
NOISE = ((96.0, 0.22), (31.0, 0.14), (9.0, 0.08))


def bleed(img: Image.Image, passes: int = 24) -> Image.Image:
    """Clear pixels take the mean colour of their coloured neighbours, a ring
    at a time; alpha untouched."""
    a = np.asarray(img.convert("RGBA")).astype(np.float32)
    rgb, alpha = a[..., :3].copy(), a[..., 3]
    known = alpha > 8
    for _ in range(passes):
        if known.all():
            break
        acc = np.zeros_like(rgb)
        cnt = np.zeros(known.shape, np.float32)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)):
            k = np.roll(np.roll(known, dy, 0), dx, 1)
            c = np.roll(np.roll(rgb, dy, 0), dx, 1)
            acc += c * k[..., None]
            cnt += k
        grow = (~known) & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][:, None]
        known = known | grow
    # Whatever is still unknown (far from any blade) takes the mean tone.
    if (~known).any():
        rgb[~known] = rgb[known].mean(axis=0)
    out = np.dstack([rgb, alpha]).clip(0, 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def finish_stone() -> Path:
    """`stone.jpg` from Blender's `stone_raw.png` (`make_scatter_blender.py`)."""
    out = SHARED / "stone.jpg"
    Image.open(HERE / "stone_raw.png").convert("RGB").save(out, quality=82, optimize=True)
    return out


def finish_rubble() -> Path:
    """`rubble.jpg` from Blender's `rubble_raw.png` (`make_rubble_blender.py`)."""
    out = SHARED / "rubble.jpg"
    Image.open(HERE / "rubble_raw.png").convert("RGB").save(out, quality=85, optimize=True)
    print("wrote", out.relative_to(VIEWER))
    return out


def finish_cards() -> Path:
    out = SHARED / "cards.png"
    SHARED.mkdir(parents=True, exist_ok=True)
    bleed(Image.open(HERE / "cards_raw.png")).save(out, optimize=True)
    print("wrote", out.relative_to(VIEWER))
    return out


def read_glb_json(path: Path) -> tuple[dict, bytes]:
    b = path.read_bytes()
    n = struct.unpack("<I", b[12:16])[0]
    return json.loads(b[20:20 + n]), b


def node_matrix(nd: dict) -> np.ndarray:
    if "matrix" in nd:
        return np.array(nd["matrix"], dtype=np.float64).reshape(4, 4).T
    t = nd.get("translation", [0, 0, 0])
    x, y, z, w = nd.get("rotation", [0, 0, 0, 1])
    s = nd.get("scale", [1, 1, 1])
    r = np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])
    m = np.eye(4)
    m[:3, :3] = r * np.array(s)[None, :]
    m[:3, 3] = t
    return m


def hull(points: list[tuple[float, float]]) -> list[tuple[float, float]]:
    pts = sorted(set(points))
    if len(pts) < 3:
        return pts
    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def building_hulls(level_dir: Path, pattern: re.Pattern = BUILDINGS) -> list[list[tuple[float, float]]]:
    """The (x, z) outline of every mesh under a building's placed node."""
    j, _ = read_glb_json(level_dir / "scene.glb")
    nodes, meshes, accs = j["nodes"], j["meshes"], j["accessors"]
    out = []

    def walk(i, parent, top_name):
        nd = nodes[i]
        m = parent @ node_matrix(nd)
        if "mesh" in nd and pattern.search(top_name):
            for prim in meshes[nd["mesh"]]["primitives"]:
                acc = accs[prim["attributes"]["POSITION"]]
                lo, hi = acc.get("min"), acc.get("max")
                if not lo or not hi:
                    continue
                corners = np.array([[x, y, z, 1] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])])
                w = (m @ corners.T).T
                if w[:, 1].max() - w[:, 1].min() < 1.0:
                    continue    # a flat decal or a floor patch
                out.append(hull([(float(p[0]), float(p[2])) for p in w]))
        for c in nd.get("children", []):
            walk(c, m, top_name)

    for i in j["scenes"][j.get("scene", 0)]["nodes"]:
        walk(i, np.eye(4), nodes[i].get("name", ""))
    return out


def placed_points(level_dir: Path, pattern: re.Pattern) -> list[tuple[float, float]]:
    """The (x, z) of every top-level placed object whose name matches."""
    j, _ = read_glb_json(level_dir / "scene.glb")
    out = []
    for i in j["scenes"][j.get("scene", 0)]["nodes"]:
        nd = j["nodes"][i]
        if pattern.search(nd.get("name", "")):
            m = node_matrix(nd)
            out.append((float(m[0, 3]), float(m[2, 3])))
    return out


def soft(mask: np.ndarray, grow_m: float, blur_m: float) -> np.ndarray:
    """A 0/1 mask at one pixel a metre, grown by `grow_m` and blurred by
    `blur_m`: 1 on and near it, falling off smoothly to 0."""
    img = Image.fromarray((mask > 0).astype(np.uint8) * 255, "L")
    if grow_m >= 1:
        img = img.filter(ImageFilter.MaxFilter(2 * int(round(grow_m)) + 1))
    if blur_m > 0:
        img = img.filter(ImageFilter.GaussianBlur(blur_m))
    return np.asarray(img).astype(np.float32) / 255.0


def smoothstep(e0: float, e1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def paint_height_dry(level_dir: Path, ids_map: np.ndarray, labels: dict[int, str],
                     building: np.ndarray, world: float, size: int) -> tuple[np.ndarray, np.ndarray, dict]:
    """Green (height) and blue (dryness), 0..1, in the minimap's orientation.
    `ids_map` is the material ids already flipped and at one pixel a metre."""
    by_label = {v: k for k, v in labels.items()}
    road_ids = [k for k, v in labels.items() if "road" in v]
    dry_ids = [k for k, v in labels.items() if v == "dry grass"]
    bare_ids = [k for k, v in labels.items() if WEIGHTS.get(v, 0.0) == 0.0]
    # Field edges: where the ground changes, between two kinds of ground.
    edge = np.zeros(ids_map.shape, bool)
    edge[:, 1:] |= ids_map[:, 1:] != ids_map[:, :-1]
    edge[1:, :] |= ids_map[1:, :] != ids_map[:-1, :]
    road = np.isin(ids_map, road_ids)
    masks = {
        "edge": soft(edge, 3, 2.5),
        "verge": soft(road, 5, 2.0),
        "skirt": soft(building, 6, 3.0),
        "dry_ground": soft(np.isin(ids_map, dry_ids), 0, 3.0),
    }
    trees = np.zeros(ids_map.shape, bool)
    px = size / world
    pts = placed_points(level_dir, TREES)
    for x, z in pts:
        c, r = int(x * px), int((z + world) * px)
        if 0 <= r < size and 0 <= c < size:
            trees[r, c] = True
    masks["tree"] = soft(trees, 4, 2.5)
    # Wild: outside the patchwork of fields, roads and farms, the open
    # ground round it (a field's own middle is still the patchwork).
    structure = edge | road | np.isin(ids_map, bare_ids) | (building > 0)
    near = soft(structure, 70, 30.0)
    masks["wild"] = 1.0 - smoothstep(0.15, 0.75, near)
    n1 = value_noise(size, world, 41.0, 4242)
    n2 = value_noise(size, world, 67.0, 4343)
    h = HEIGHT["base"] + HEIGHT["noise"] * (n1 - 0.5) * 2.0
    for k in ("edge", "verge", "wild", "tree", "skirt"):
        h = h + HEIGHT[k] * masks[k]
    h = np.clip(h, HEIGHT["lo"], HEIGHT["hi"])
    b = DRY["dry_ground"] * masks["dry_ground"] + DRY["verge"] * masks["verge"]
    b = b + DRY["wild"] * masks["wild"] * smoothstep(0.45, 0.75, n2) + DRY["noise"] * smoothstep(0.55, 0.9, n1)
    b = np.clip(b, 0.0, DRY["hi"])
    info = {"trees": len(pts), **{k: float(v.mean()) for k, v in masks.items()}}
    masks["road"] = road
    masks["n1"], masks["n2"] = n1, n2
    return h.astype(np.float32), b.astype(np.float32), info, masks


def paint_scatter(masks: dict, grass: np.ndarray, keep_out: np.ndarray, world: float, size: int) -> np.ndarray:
    """`scatter.png`, 0..1 a channel, in the minimap's orientation: red rocks,
    green kept for shrubs (none yet), blue flowers (the page's share a cell
    is the value times `ROCK_SHARE` / `FLOWER_SHARE` in grass.js)."""
    n3 = value_noise(size, world, 23.0, 4444)
    n4 = value_noise(size, world, 13.0, 4545)
    # Rocks: along the hedgerow lines and verges (cleared off the fields and
    # piled there), in loose patches on the wild hills, a few anywhere.
    r = ROCKS["base"] + ROCKS["edge"] * masks["edge"] + ROCKS["verge"] * masks["verge"]
    r = r + ROCKS["wild"] * masks["wild"] * smoothstep(0.4, 0.8, n3)
    r = r + ROCKS["tree"] * masks["tree"]
    r = r * (0.6 + 0.8 * n4)
    # Flowers: meadow patches where the grass is thick, the verges, and a
    # thin spread over the wild ground; only where grass grows.
    f = FLOWERS["patch"] * smoothstep(0.62, 0.86, n3) * smoothstep(0.35, 0.7, n4)
    f = f + FLOWERS["verge"] * masks["verge"] * smoothstep(0.4, 0.7, masks["n2"])
    f = f + FLOWERS["wild"] * masks["wild"]
    f = f * np.clip(grass * 1.4, 0.0, 1.0)
    r[keep_out] = 0.0
    f[keep_out] = 0.0
    return np.dstack([np.clip(r, 0, 1), np.zeros_like(r), np.clip(f, 0, 1)])


def value_noise(size: int, metres: float, wavelength: float, seed: int) -> np.ndarray:
    """Smooth noise in 0..1, `size` px over `metres`, cells `wavelength` m."""
    rng = np.random.default_rng(seed)
    cells = max(2, int(round(metres / wavelength)) + 2)
    grid = Image.fromarray((rng.random((cells, cells)) * 255).astype(np.uint8), "L")
    span = int(round(size * cells / (metres / wavelength)))
    big = grid.resize((span, span), Image.BICUBIC)
    return np.asarray(big.crop((0, 0, size, size))).astype(np.float32) / 255.0


def make_density(level: str) -> Path:
    level_dir = VIEWER / "maps" / level
    scene = json.loads((level_dir / "scene.json").read_text())
    world = float(scene["worldSize"])
    size = int(round(world))      # one pixel a metre
    spec = scene["terrain"]["materials"]
    ids = np.asarray(Image.open(level_dir / spec["image"]))[..., 0]
    labels = {int(k): v.strip().lower() for k, v in spec.get("labels", {}).items()}
    share = np.zeros(256, np.float32)
    for k, label in labels.items():
        share[k] = WEIGHTS.get(label, 0.0)
    base = share[ids]                                    # row 0 at z = 0
    base = np.flipud(base)                               # row 0 at z = -world (the minimap's)
    img = Image.fromarray((base * 255).astype(np.uint8), "L").resize((size, size), Image.NEAREST)
    img = img.filter(ImageFilter.GaussianBlur(2.5))
    d = np.asarray(img).astype(np.float32) / 255.0
    for i, (wl, depth) in enumerate(NOISE):
        d *= 1.0 - depth * value_noise(size, world, wl, 1942 + i)
    # Water: the heightmap (row 0 at z = 0), its 4 m samples up to 1 m.
    hm = scene["heightmap"]
    raw = np.asarray(Image.open(level_dir / hm["image"]).convert("RGBA")).astype(np.float32)
    heights = (raw[..., 0] * 256 + raw[..., 1]) / 65535.0 * hm["heightUnits"]
    heights = np.flipud(heights)
    hgt = np.asarray(Image.fromarray(heights.astype(np.float32), "F").resize((size, size), Image.BILINEAR))
    sea = scene.get("waterLevel")
    if sea is not None:
        d[hgt < float(sea) + 0.3] = 0.0
    # Buildings, padded.
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    hulls = building_hulls(level_dir)
    px = size / world
    for h in hulls:
        if len(h) >= 3:
            draw.polygon([(x * px, (z + world) * px) for x, z in h], fill=255)
    if BUILDING_PAD > 0:
        mask = mask.filter(ImageFilter.MaxFilter(2 * int(round(BUILDING_PAD * px)) + 1))
    building = np.asarray(mask)
    d[building > 0] = 0.0
    ids_map = np.asarray(Image.fromarray(np.flipud(ids)).resize((size, size), Image.NEAREST))
    h, b, info, masks = paint_height_dry(level_dir, ids_map, labels, building, world, size)
    out = level_dir / "terrain" / "grass.png"
    to8 = lambda a: (np.clip(a, 0, 1) * 255).round().astype(np.uint8)
    Image.fromarray(np.dstack([to8(d), to8(h), to8(b)]), "RGB").save(out, optimize=True)
    print("wrote", out.relative_to(VIEWER), f"{len(hulls)} building outlines, {info['trees']} trees")
    # Rocks and flowers: none on a road (and a metre off it), under water or
    # in a building's footprint.
    road = np.asarray(Image.fromarray(masks["road"].astype(np.uint8) * 255, "L").filter(ImageFilter.MaxFilter(3))) > 0
    water = hgt < float(sea) + 0.3 if sea is not None else np.zeros(road.shape, bool)
    sc = paint_scatter(masks, d, road | water | (building > 0), world, size)
    sc_out = level_dir / "terrain" / "scatter.png"
    Image.fromarray(to8(sc), "RGB").save(sc_out, optimize=True)
    print("wrote", sc_out.relative_to(VIEWER), f"rocks mean {sc[..., 0].mean():.3f}, flowers mean {sc[..., 2].mean():.3f}")
    guide(level_dir, out)
    return out


#: Levels whose ground is one material all over (Iwo Jima's is 93 % "wet
#: sand"), so the material map says nothing about where grass grows. Their
#: maps are painted from the ground's own colour (the level's `TxCCxRR`
#: colour tiles), its height above the sea and its slope instead
#: (`make_from_colour`). Every value 0..1 unless it says otherwise.
#:   buildings  more templates that keep grass out (bunkers), besides BUILDINGS
#:   chroma     green's share of the colour, r+g+b, where grass starts and is
#:              full (the lighting baked into the tiles cancels out)
#:   base       grass on land that is not green at all; chroma adds `gain`
#:   shore      m above the water where the bare beach gives way to grass
#:   slope      degrees where grass starts to thin and where none is left
#:              (soil doesn't hold past about 35: scree and rock, and a far
#:              card's flat bottom floats on the downhill side)
#:   height     green: `base`, shorter by `slope` on a slope, taller by
#:              `green` where the ground is greenest, `noise`
#:   dry        blue: `base`, `noise`, less by `green`
#:   rocks      red: `slope` peaks over [from, full, thin, none] degrees;
#:              `bare` on the bare ash, `skirt` round a bunker
#:   flowers    blue of the scatter map: a battlefield in 1945, nearly none
#:   ground     the material map still marks the made ground (Iwo Jima: "dry
#:              dirt" is every road, the airstrip and the base yards): a
#:              label (substring, lower case) and its share of grass; a 0
#:              keeps out grass, rocks and flowers, `pad` m round it
#:   ground_rocks  rocks added on a label (the "rock" slopes)
#:   clear      m round every vehicle or gun spawn and control point flag:
#:              [no grass, grass full again, no rocks or flowers] (a gun
#:              nest, a parked plane, a flag in a clearing)
COLOUR_LEVELS = {
    "iwo_jima": {
        "buildings": re.compile(r"bunker|pacfac", re.I),
        "chroma": (0.334, 0.347), "base": 0.35, "gain": 0.65,
        "shore": (2.5, 9.0), "slope": (24.0, 34.0),
        "height": {"base": 0.42, "slope": 0.14, "green": 0.12, "noise": 0.08, "lo": 0.25, "hi": 0.7},
        "dry": {"base": 0.42, "noise": 0.3, "green": 0.25, "hi": 0.8},
        "rocks": {"slope": (24.0, 32.0, 46.0, 60.0), "steep": 0.9, "bare": 0.18, "skirt": 0.35, "base": 0.05},
        "flowers": 0.04,
        "ground": {"dry dirt": 0.0, "dry sand": 0.0, "rock": 0.35, "gravel": 1.0, "dry grass": 1.25},
        "pad": 1.5,
        "ground_rocks": {"rock": 0.3},
        "clear": (3.0, 7.0, 7.0),
    },
}


def colour_tiles(level_dir: Path, world: float, size: int, flip: bool = True) -> np.ndarray:
    """The level's ground colour at one pixel a metre in the minimap's
    orientation (row 0 at z = -world), 0..1 RGB, black where no tile lies.
    Each `TxCCxRR` patch covers its mesh's x, z bounds; its image is upside
    down against the minimap (checked against the minimap and the bunkers)."""
    j, _ = read_glb_json(level_dir / "scene.glb")
    uri = {im.get("name"): im.get("uri") for im in j["images"]}
    out = Image.new("RGB", (size, size))
    px = size / world
    for nd in j["nodes"]:
        name = nd.get("name") or ""
        if not re.fullmatch(r"Tx\d\dx\d\d", name) or "mesh" not in nd or name not in uri:
            continue
        acc = j["accessors"][j["meshes"][nd["mesh"]]["primitives"][0]["attributes"]["POSITION"]]
        x0, z0 = acc["min"][0], acc["min"][2]
        w = int(round((acc["max"][0] - x0) * px))
        tile = Image.open((level_dir / uri[name]).resolve()).convert("RGB")
        tile = tile.resize((w, w), Image.BOX)
        if flip:
            tile = tile.transpose(Image.FLIP_TOP_BOTTOM)
        out.paste(tile, (int(round(x0 * px)), int(round((z0 + world) * px))))
    return np.asarray(out).astype(np.float32) / 255.0


def heights_1m(level_dir: Path, scene: dict, size: int) -> tuple[np.ndarray, np.ndarray]:
    """Height (m) and slope (degrees) at one pixel a metre, minimap orientation."""
    hm = scene["heightmap"]
    raw = np.asarray(Image.open(level_dir / hm["image"]).convert("RGBA")).astype(np.float32)
    h = np.flipud((raw[..., 0] * 256 + raw[..., 1]) / 65535.0 * hm["heightUnits"])
    gz, gx = np.gradient(h, float(hm["spacing"]))
    slope = np.degrees(np.arctan(np.hypot(gx, gz)))
    up = lambda a: np.asarray(Image.fromarray(a.astype(np.float32), "F").resize((size, size), Image.BILINEAR))
    return up(h), up(slope)


def make_from_colour(level: str) -> Path:
    """grass.png and scatter.png for a `COLOUR_LEVELS` level."""
    prof = COLOUR_LEVELS[level]
    level_dir = VIEWER / "maps" / level
    scene = json.loads((level_dir / "scene.json").read_text())
    world = float(scene["worldSize"])
    size = int(round(world))
    px = size / world
    hgt, slope = heights_1m(level_dir, scene, size)
    sea = float(scene.get("waterLevel") or 0.0)
    col = np.asarray(Image.fromarray((colour_tiles(level_dir, world, size) * 255).astype(np.uint8))
                     .filter(ImageFilter.GaussianBlur(2.0))).astype(np.float32) + 1.0
    chroma = col[..., 1] / col.sum(axis=-1)
    green = smoothstep(*prof["chroma"], chroma)
    above = hgt - sea
    shore = smoothstep(*prof["shore"], above)
    flat = 1.0 - smoothstep(*prof["slope"], slope)
    # The made ground, from the material map (4 m a texel, so softened).
    spec = scene["terrain"]["materials"]
    ids = np.asarray(Image.open(level_dir / spec["image"]))[..., 0]
    ids = np.asarray(Image.fromarray(np.flipud(ids)).resize((size, size), Image.NEAREST))
    labels = {int(k): v.strip().lower() for k, v in spec.get("labels", {}).items()}
    share = np.ones(256, np.float32)
    rock_add = np.zeros(256, np.float32)
    for k, label in labels.items():
        for name, v in prof["ground"].items():
            if name in label:
                share[k] = v
        for name, v in prof.get("ground_rocks", {}).items():
            if name in label:
                rock_add[k] = v
    bare = share[ids] <= 0.0
    bare = np.asarray(Image.fromarray(bare.astype(np.uint8) * 255, "L")
                      .filter(ImageFilter.MaxFilter(2 * int(round(prof["pad"] * px)) + 1))) > 0
    made = np.asarray(Image.fromarray((np.clip(share[ids], 0, 2) * 100).astype(np.uint8), "L")
                      .filter(ImageFilter.GaussianBlur(2.0))).astype(np.float32) / 100.0
    rocky = np.asarray(Image.fromarray((rock_add[ids] * 255).astype(np.uint8), "L")
                       .filter(ImageFilter.GaussianBlur(3.0))).astype(np.float32) / 255.0
    d = (prof["base"] + prof["gain"] * green) * shore * flat * made
    d[bare] = 0.0
    # Clearings: every spawn (guns, vehicles, planes) and flag.
    spots = [e["position"] for e in scene.get("objectSpawns", [])] + \
            [c["position"] for c in scene.get("controlPoints", [])]
    near = np.full((size, size), 1e9, np.float32)
    yy, xx = np.mgrid[0:size, 0:size]
    for x, _, z in spots:
        c, r = x * px, (z + world) * px
        r0, r1 = int(max(0, r - 12)), int(min(size, r + 13))
        c0, c1 = int(max(0, c - 12)), int(min(size, c + 13))
        if r0 >= r1 or c0 >= c1:
            continue
        dist = np.hypot(xx[r0:r1, c0:c1] - c, yy[r0:r1, c0:c1] - r) / px
        near[r0:r1, c0:c1] = np.minimum(near[r0:r1, c0:c1], dist)
    c_in, c_out, c_scatter = prof["clear"]
    d *= smoothstep(c_in, c_out, near)
    cleared = near < c_scatter
    for i, (wl, depth) in enumerate(NOISE):
        d *= 1.0 - depth * value_noise(size, world, wl, 1942 + i)
    water = above < 0.3
    d[water] = 0.0
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    pattern = re.compile(BUILDINGS.pattern + "|" + prof["buildings"].pattern, re.I)
    hulls = building_hulls(level_dir, pattern)
    for hl in hulls:
        if len(hl) >= 3:
            draw.polygon([(x * px, (z + world) * px) for x, z in hl], fill=255)
    mask = mask.filter(ImageFilter.MaxFilter(2 * int(round(BUILDING_PAD * px)) + 1))
    building = np.asarray(mask) > 0
    d[building] = 0.0
    n1 = value_noise(size, world, 41.0, 4242)
    n2 = value_noise(size, world, 67.0, 4343)
    H = prof["height"]
    h = H["base"] - H["slope"] * smoothstep(8.0, prof["slope"][1], slope) + H["green"] * green
    h = np.clip(h + H["noise"] * (n1 - 0.5) * 2.0, H["lo"], H["hi"])
    D = prof["dry"]
    b = np.clip(D["base"] + D["noise"] * (n2 - 0.5) * 2.0 - D["green"] * green, 0.0, D["hi"])
    out = level_dir / "terrain" / "grass.png"
    to8 = lambda a: (np.clip(a, 0, 1) * 255).round().astype(np.uint8)
    Image.fromarray(np.dstack([to8(d), to8(h), to8(b)]), "RGB").save(out, optimize=True)
    land = ~water
    print("wrote", out.relative_to(VIEWER), f"{len(hulls)} building outlines;",
          f"land {land.mean():.3f}, grass mean on land {d[land].mean():.3f}, bare (roads, strip, yards) {bare[land].mean():.3f}, {len(spots)} clearings")
    # Rocks: where the grass gives out on the slopes, thinner again on the
    # cliffs (a stone sunk to its lowest ground sample is nearly buried
    # there), some on the bare ash and round the bunkers.
    R = prof["rocks"]
    s0, s1, s2, s3 = R["slope"]
    steep = smoothstep(s0, s1, slope) * (1.0 - 0.75 * smoothstep(s2, s3, slope))
    n3 = value_noise(size, world, 23.0, 4444)
    n4 = value_noise(size, world, 13.0, 4545)
    r = R["base"] + R["steep"] * steep + R["bare"] * (1.0 - green) * shore
    r = r + R["skirt"] * soft(building, 6, 3.0) + rocky
    r = r * (0.6 + 0.8 * n4)
    f = prof["flowers"] * smoothstep(0.6, 0.85, n3) * np.clip(d * 1.4, 0.0, 1.0)
    r[water | building | bare | cleared] = 0.0
    f[water | building | bare | cleared] = 0.0
    sc = np.dstack([np.clip(r, 0, 1), np.zeros_like(r), np.clip(f, 0, 1)])
    sc_out = level_dir / "terrain" / "scatter.png"
    Image.fromarray(to8(sc), "RGB").save(sc_out, optimize=True)
    print("wrote", sc_out.relative_to(VIEWER), f"rocks mean on land {r[land].mean():.3f}")
    guide(level_dir, out)
    return out


def guide(level_dir: Path, density: Path) -> None:
    mini = level_dir / "minimap" / "minimap.png"
    if not mini.exists():
        return
    d = Image.open(density).convert("RGB").getchannel("R")
    base = Image.open(mini).convert("RGB").resize(d.size, Image.BICUBIC)
    green = Image.new("RGB", d.size, (40, 255, 40))
    out = Image.composite(green, base, d.point(lambda v: int(v * 0.55)))
    path = HERE / f"{level_dir.name}-grass-guide.png"
    out.save(path, optimize=True)
    print("wrote", path)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--cards", action="store_true", help="the atlas only")
    ap.add_argument("--level", default="bocage")
    ap.add_argument("--rubble", action="store_true", help="the rubble atlas only")
    args = ap.parse_args()
    if args.rubble:
        finish_rubble()
        return 0
    if args.cards or args.level == "bocage":
        finish_cards()
        finish_stone()
    if args.cards:
        return 0
    if args.level in COLOUR_LEVELS:
        make_from_colour(args.level)
    else:
        make_density(args.level)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
