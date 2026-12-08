#!/usr/bin/env python3
"""Reference layers for painting a level's grass and scatter maps
(features/grass-density-map, "Painting references").

    python3 tools/bf1942-models/grass/make_paint_refs.py            # every level
    python3 tools/bf1942-models/grass/make_paint_refs.py berlin xpack1/anzio

Writes `tools/bf1942-models/out/paint-refs/<level>/` (an expansion's levels
under `xpack1/`, `xpack2/`), every image at one pixel a metre and the same
way up as the level's `grass.png` and `scatter.png` and its minimap (row 0
the map's top edge, z = -worldSize; column 0 x = 0), so each lies pixel for
pixel on the map being painted (Photoshop: File > Scripts > Load Files into
Stack):

- `colour.jpg`        the ground as the level paints it (its `TxCCxRR` colour
                      tiles; the minimap where no tile lies)
- `ground-types.png`  the material map, one flat colour a ground type
                      (`legend.txt` names them, with their share of the land)
- `slope-bands.png`   green flat (< 24 degrees), yellow 24-34 (grass thins),
                      red > 34 (no grass: rock and scree), black under water
- `slope.png`         the slope in grey, 0 black to 60 degrees white
- `height.png`        the height, 16-bit grey over the level's own range, and
- `water.png`         white under the water line
- `objects.png`       over transparency: buildings red, other placed objects
                      orange, trees and bushes green dots, vehicle and gun
                      spawns yellow, flags cyan rings at their capture radius,
                      the play area (`combatArea`) a white outline
- `minimap.png`       the in-game map, placed where it lies by its own
                      `worldToImage` (on most levels the whole world; on
                      Berlin only the play area), black outside it
- `grass.png`, `scatter.png`  the level's painted maps where it has them, else
                      `grass-blank.png`: no grass, height as made (RGB 0,128,0)
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
import make_grass_maps as mg  # noqa: E402

VIEWER = mg.VIEWER
OUT = VIEWER.parent / "out" / "paint-refs"
TREES = re.compile(r"birtch|asp\d|_asp|tree|oak|pine|elm|poplar|palm|bush|spruce|fir\b|birch|willow|cypress|shrub", re.I)
SKIP = re.compile(r"^(Tx\d\dx\d\d|Fill\d\dx\d\d|sky|water|spawners|controlPoints|soldierSpawns|lens)", re.I)
BUILDINGS = re.compile(mg.BUILDINGS.pattern + r"|bunker|pacfac|factory|hangar|tower|bridge|wall|station|shop|bank|church|hall|garage|warehouse|block|apartment", re.I)

#: Ground types by what their label says: a colour for each, the first match.
TYPE_COLOURS = [
    ("road", (200, 40, 40)), ("dirt", (190, 110, 60)), ("mud", (120, 80, 50)),
    ("dry grass", (190, 200, 70)), ("grass", (60, 170, 60)), ("forest", (20, 110, 40)),
    ("field", (150, 190, 60)), ("sand", (240, 210, 120)), ("gravel", (150, 150, 150)),
    ("rock", (200, 60, 200)), ("stone", (170, 90, 200)), ("cobble", (120, 120, 170)),
    ("asphalt", (70, 70, 80)), ("concrete", (210, 210, 220)), ("snow", (245, 250, 255)),
    ("ice", (170, 220, 255)), ("water", (40, 100, 220)), ("swamp", (60, 120, 110)),
    ("outside", (0, 0, 0)), ("reserved", (0, 0, 0)),
]
SPARE = [(255, 150, 0), (0, 200, 200), (255, 0, 120), (120, 255, 120), (120, 120, 255), (255, 255, 0)]


def levels() -> list[str]:
    out = []
    for d in sorted((VIEWER / "maps").iterdir()):
        if (d / "scene.json").exists() and d.name != "testyard":
            out.append(d.name)
    for mod in ("xpack1", "xpack2"):
        for d in sorted((VIEWER / "maps" / "mods" / mod).iterdir()):
            if (d / "scene.json").exists():
                out.append(f"{mod}/{d.name}")
    return out


def level_dir(name: str) -> Path:
    return VIEWER / "maps" / ("mods/" + name if "/" in name else name)


def type_colour(label: str, spare: list) -> tuple[int, int, int]:
    low = label.lower()
    for key, colour in TYPE_COLOURS:
        if key in low:
            return colour
    return spare.pop(0) if spare else (255, 255, 255)


def relief_match(colour: np.ndarray, hgt: np.ndarray, covered: np.ndarray) -> float:
    """How well the laid tiles follow the terrain: a correlation of the
    colour's fine detail with the height's fine detail (ridges, banks,
    craters), over where tiles lie. It picked the right way on Iwo Jima,
    where the bunkers settle it; the minimap was too coarse to."""
    c = colour.mean(axis=-1)
    a = (c - gaussian_filter(c, 12))[covered]
    b = (hgt - gaussian_filter(hgt, 12))[covered]
    return abs(float(np.corrcoef(a, b)[0, 1])) if a.size > 100 else float("nan")


def export(name: str) -> dict:
    d = level_dir(name)
    scene = json.loads((d / "scene.json").read_text())
    world = float(scene["worldSize"])
    size = int(round(world))
    px = size / world
    out = OUT / name
    out.mkdir(parents=True, exist_ok=True)
    report = {"level": name, "worldSize": world}

    # Minimap, and the colour tiles over it.
    mini_path = d / "minimap" / "minimap.png"
    mini = np.zeros((size, size, 3), np.float32)
    on_map = np.zeros((size, size), bool)
    if mini_path.exists():
        src = Image.open(mini_path).convert("RGB")
        W, H = src.size
        a0, a1, a2, b0, b1, b2 = (scene.get("minimap") or {}).get("worldToImage") or [1 / world, 0, 0, 0, 1 / world, 1]
        # Output pixel (X, Y) is x = X / px, z = Y / px - world; the
        # minimap's u = a0 x + a1 z + a2, v = b0 x + b1 z + b2.
        data = (W * a0 / px, W * a1 / px, W * (a2 - a1 * world), H * b0 / px, H * b1 / px, H * (b2 - b1 * world))
        mini = np.asarray(src.transform((size, size), Image.AFFINE, data, Image.BICUBIC)).astype(np.float32) / 255.0
        cover = Image.new("L", (W, H), 255).transform((size, size), Image.AFFINE, data, Image.NEAREST)
        on_map = np.asarray(cover) > 0
    if mini_path.exists():
        Image.fromarray((mini * 255).astype(np.uint8)).save(out / "minimap.png", optimize=True)
    # Height, water, slope.
    hgt, slope = mg.heights_1m(d, scene, size)
    sea = scene.get("waterLevel")
    water = hgt < float(sea) if sea is not None else np.zeros(hgt.shape, bool)
    # Each tile's image is upside down against the world (checked on Iwo
    # Jima); both ways are scored against the terrain and the better kept.
    colour = mg.colour_tiles(d, world, size)
    covered = colour.max(axis=-1) > 0
    report["tileCover"] = round(float(covered.mean()), 3)
    report["reliefMatch"] = None
    if covered.sum() > 1000:
        other = mg.colour_tiles(d, world, size, flip=False)
        m1, m0 = relief_match(colour, hgt, covered), relief_match(other, hgt, covered)
        report["reliefMatch"] = {"flipped": round(m1, 3), "unflipped": round(m0, 3)}
        if m0 > m1 + 0.03:
            colour = other
            report["tilesUnflipped"] = True
    colour[~covered] = mini[~covered]
    Image.fromarray((colour * 255).astype(np.uint8)).save(out / "colour.jpg", quality=90, optimize=True)

    lo, hi = float(hgt.min()), float(hgt.max())
    h16 = ((hgt - lo) / max(hi - lo, 1e-6) * 65535).astype(np.uint16)
    Image.fromarray(h16).save(out / "height.png", optimize=True)
    Image.fromarray((water * 255).astype(np.uint8), "L").save(out / "water.png", optimize=True)
    Image.fromarray((np.clip(slope / 60.0, 0, 1) * 255).astype(np.uint8), "L").save(out / "slope.png", optimize=True)
    bands = np.zeros((size, size), np.uint8)              # 0 water, 1 flat, 2 thin, 3 steep
    bands[slope < 24] = 1
    bands[(slope >= 24) & (slope < 34)] = 2
    bands[slope >= 34] = 3
    bands[water] = 0
    img = Image.fromarray(bands, "P")
    img.putpalette([0, 0, 0, 70, 160, 70, 230, 200, 40, 210, 50, 40] + [0] * (256 * 3 - 12))
    img.save(out / "slope-bands.png", optimize=True)
    land = ~water
    report["height"] = [round(lo, 1), round(hi, 1)]
    report["waterLevel"] = sea
    report["steepShare"] = round(float((slope[land] >= 34).mean()), 3) if land.any() else 0.0

    # Ground types.
    spec = scene.get("terrain", {}).get("materials")
    legend = [f"{name}: ground types (ground-types.png), share of the land above water", ""]
    if spec:
        ids = np.asarray(Image.open(d / spec["image"]))[..., 0]
        ids = np.asarray(Image.fromarray(np.flipud(ids)).resize((size, size), Image.NEAREST))
        labels = {int(k): v.strip() for k, v in spec.get("labels", {}).items()}
        spare = list(SPARE)
        palette = [0] * (256 * 3)
        rows = []
        for k in sorted(set(np.unique(ids).tolist()) | set(labels)):
            label = labels.get(k, f"material {k}")
            c = type_colour(label, spare)
            palette[k * 3:k * 3 + 3] = c
            share = float((ids[land] == k).mean()) if land.any() else 0.0
            if (ids == k).any():
                rows.append((share, k, label, c))
        img = Image.fromarray(ids.astype(np.uint8), "P")
        img.putpalette(palette)
        img.save(out / "ground-types.png", optimize=True)
        for share, k, label, c in sorted(rows, reverse=True):
            legend.append(f"  {k:3d}  {label:32s} {share * 100:5.1f} %   rgb{c}")
        report["groundTypes"] = {label: round(share, 3) for share, k, label, c in rows}
    else:
        legend.append("  (no material map)")
    legend += ["", "slope-bands.png: green under 24 degrees, yellow 24-34 (grass thins), red over 34 (none), black water",
               f"height.png: 16-bit, black {lo:.1f} m to white {hi:.1f} m; water line {sea} m",
               "objects.png: buildings red, other objects orange, trees and bushes green, spawns yellow, flags cyan"]
    (out / "legend.txt").write_text("\n".join(legend) + "\n")

    # Objects.
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    others = re.compile(r"^(?!" + SKIP.pattern[1:] + r")(?!.*(" + TREES.pattern + r"))(?!.*(" + BUILDINGS.pattern + r"))", re.I)
    for hl in mg.building_hulls(d, others):
        if len(hl) >= 3:
            draw.polygon([(x * px, (z + world) * px) for x, z in hl], fill=(255, 150, 30, 200))
    hulls = mg.building_hulls(d, BUILDINGS)
    for hl in hulls:
        if len(hl) >= 3:
            draw.polygon([(x * px, (z + world) * px) for x, z in hl], fill=(230, 30, 30, 230))
    trees = mg.placed_points(d, TREES)
    for x, z in trees:
        c, r = x * px, (z + world) * px
        draw.ellipse((c - 2, r - 2, c + 2, r + 2), fill=(40, 220, 60, 230))
    for e in scene.get("objectSpawns", []):
        x, _, z = e["position"]
        c, r = x * px, (z + world) * px
        draw.rectangle((c - 3, r - 3, c + 3, r + 3), fill=(255, 230, 0, 255))
    for cp in scene.get("controlPoints", []):
        x, _, z = cp["position"]
        c, r = x * px, (z + world) * px
        rad = float(cp.get("radius") or 10.0) * px
        draw.ellipse((c - rad, r - rad, c + rad, r + rad), outline=(0, 230, 255, 255), width=2)
    ca = scene.get("combatArea")
    if ca:
        xs = sorted((ca["min"][0] * px, ca["max"][0] * px))
        zs = sorted(((ca["min"][2] + world) * px, (ca["max"][2] + world) * px))
        draw.rectangle((xs[0], zs[0], xs[1], zs[1]), outline=(255, 255, 255, 255), width=3)
    layer.save(out / "objects.png", optimize=True)
    report["buildings"] = len(hulls)
    report["trees"] = len(trees)

    # The level's painted maps, or a blank to start from.
    for f in ("grass.png", "scatter.png"):
        src = d / "terrain" / f
        if src.exists():
            (out / f).write_bytes(src.read_bytes())
    if not (d / "terrain" / "grass.png").exists():
        blank = np.zeros((size, size, 3), np.uint8)
        blank[..., 1] = 128
        Image.fromarray(blank).save(out / "grass-blank.png", optimize=True)
    (out / "level.json").write_text(json.dumps(report, indent=1) + "\n")
    return report


def main(argv: list[str]) -> int:
    names = argv or levels()
    for n in names:
        r = export(n)
        print(f"{n:32s} {int(r['worldSize']):5d} m  tiles {r['tileCover'] * 100:5.1f} %  relief {r['reliefMatch']}{' UNFLIPPED' if r.get('tilesUnflipped') else ''}"
              f"  steep {r['steepShare'] * 100:4.1f} %  {r['buildings']} buildings, {r['trees']} trees")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
