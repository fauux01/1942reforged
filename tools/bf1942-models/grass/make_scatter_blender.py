"""Model the rocks and the flower, and make the stone texture, in Blender
(features/grass-density-map, "Flowers and rocks").

    /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/bf1942-models/grass/make_scatter_blender.py

Writes, under `viewer-4x/maps/_shared/grass/`:

- `rocks.json`: `VARIANTS` low stones, each an icosphere (42 vertices, 80
  triangles) pushed about by a noise texture, squashed and flat underneath,
  about a metre across before the page scales it. Per vertex: `position` (m, y
  up, the stone's foot at the origin) and `variant` (which stone). One
  instanced draw holds all of them; the page leaves the vertices of the two
  stones a cell did not pick out before it does any other work. Facets are lit
  from the screen-space normal, so no normals are written.
- `flower.json`: one flower, unit sized: a stem (one thin triangle, 0 at the
  foot to 1 at the top) and a head (a centre and a star of ten rim points,
  long and short in turn (five round lobes), cupped up). Per vertex: `position` and `part` (0 the
  stem, 1 the head's centre, 2 a long petal tip, 3 a short one between). The
  page puts the head on the stem's top, turns it toward the eye a little and
  colours it by kind (daisy, buttercup, poppy, cornflower).
- `stone_raw.png` (beside this script; `make_grass_maps.py` writes the
  page's `stone.jpg` from it): 256 x 256, grey stone with darker pits, pale grains and a few
  lichen blotches, tiling. The page multiplies it by the light and leans it
  a little toward the ground's colour.
"""

import json
import math
import random
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "viewer-4x" / "maps" / "_shared" / "grass"
OUT.mkdir(parents=True, exist_ok=True)

VARIANTS = 3
STONE_SIZE = 256


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_rock(seed):
    """One stone: an icosphere, displaced, squashed, its underside flattened."""
    rng = random.Random(seed)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.5)
    ob = bpy.context.active_object
    tex = bpy.data.textures.new(f"rock{seed}", type="CLOUDS")
    tex.noise_scale = rng.uniform(0.35, 0.6)
    tex.noise_depth = 2
    mod = ob.modifiers.new("displace", "DISPLACE")
    mod.texture = tex
    mod.strength = rng.uniform(0.28, 0.4)
    mod.mid_level = 0.5
    mod.texture_coords = "LOCAL"
    # A different patch of the noise for each stone.
    ob.location = (seed * 3.7, 0.0, 0.0)
    bpy.context.view_layer.update()
    bpy.ops.object.modifier_apply(modifier="displace")
    ob.location = (0.0, 0.0, 0.0)
    me = ob.data
    pts = np.array([v.co[:] for v in me.vertices])          # Blender z up
    pts -= pts.mean(axis=0)
    # Squashed: wider than tall, and not round from above either.
    pts *= np.array([rng.uniform(1.0, 1.25), rng.uniform(0.8, 1.0), rng.uniform(0.5, 0.7)])
    # Flat underneath: whatever is under a fifth of the height comes up to it.
    lo, hi = pts[:, 2].min(), pts[:, 2].max()
    floor = lo + 0.2 * (hi - lo)
    pts[:, 2] = np.maximum(pts[:, 2], floor) - floor
    # About a metre across.
    span = max(np.ptp(pts[:, 0]), np.ptp(pts[:, 1]))
    pts /= span
    tris = []
    for poly in me.polygons:
        vs = list(poly.vertices)
        for k in range(1, len(vs) - 1):
            tris.append((vs[0], vs[k], vs[k + 1]))
    bpy.data.objects.remove(ob)
    # y up for the page: (x, z, -y).
    y_up = np.stack([pts[:, 0], pts[:, 2], -pts[:, 1]], axis=1)
    return y_up, tris


def write_rocks():
    position, variant, index = [], [], []
    for v in range(VARIANTS):
        pts, tris = make_rock(11 + v * 7)
        base = len(variant)
        for p in pts:
            position.extend(round(float(c), 4) for c in p)
            variant.append(v)
        for a, b, c in tris:
            index.extend((base + a, base + b, base + c))
    (OUT / "rocks.json").write_text(json.dumps({
        "position": position, "variant": variant, "index": index,
    }, separators=(",", ":")))
    print(f"rocks.json: {len(variant)} vertices, {len(index) // 3} triangles")


def write_flower():
    position, part, index = [], [], []
    # The stem: a thin triangle, foot to top.
    position += [-0.012, 0.0, 0.0, 0.012, 0.0, 0.0, 0.0, 1.0, 0.0]
    part += [0, 0, 0]
    index += [0, 1, 2]
    # The head, a unit star round its centre, cupped up (the shader scales it).
    centre = 3
    position += [0.0, 0.0, 0.0]
    part += [1]
    rim = 10
    for k in range(rim):
        a = 2 * math.pi * k / rim
        long = k % 2 == 0
        r = 1.0 if long else 0.68
        position += [round(math.cos(a) * r, 4), round(0.3 * r, 4), round(math.sin(a) * r, 4)]
        part += [2 if long else 3]
    for k in range(rim):
        index += [centre, centre + 1 + k, centre + 1 + (k + 1) % rim]
    (OUT / "flower.json").write_text(json.dumps({
        "position": position, "part": part, "index": index,
    }, separators=(",", ":")))
    print(f"flower.json: {len(part)} vertices, {len(index) // 3} triangles")


def tiling_noise(rng, size, cells):
    """Value noise that tiles: a random grid of `cells`, wrapped, smoothed."""
    grid = rng.random((cells, cells))
    x = np.arange(size) * cells / size
    i0 = np.floor(x).astype(int)
    f = x - i0
    f = f * f * (3 - 2 * f)
    i1 = (i0 + 1) % cells
    i0 %= cells
    a = grid[np.ix_(i0, i0)] * (1 - f)[None, :] + grid[np.ix_(i0, i1)] * f[None, :]
    b = grid[np.ix_(i1, i0)] * (1 - f)[None, :] + grid[np.ix_(i1, i1)] * f[None, :]
    return a * (1 - f)[:, None] + b * f[:, None]


def write_stone():
    rng = np.random.default_rng(1942)
    n = STONE_SIZE
    base = sum(tiling_noise(rng, n, c) * w for c, w in ((4, 0.5), (8, 0.25), (16, 0.15), (32, 0.1)))
    base = (base - base.min()) / np.ptp(base)
    grit = rng.random((n, n))
    pits = tiling_noise(rng, n, 24)
    lichen = tiling_noise(rng, n, 10) * 0.5 + tiling_noise(rng, n, 22) * 0.3 + tiling_noise(rng, n, 44) * 0.2
    grey = 0.46 + 0.22 * (base - 0.5) + 0.035 * (grit - 0.5)
    grey -= 0.12 * np.clip((0.3 - pits) / 0.3, 0, 1)                 # dark pits
    grey += 0.10 * (grit > 0.985)                                    # pale grains
    rgb = np.stack([grey * 1.02, grey, grey * 0.96], axis=-1)
    # Lichen: pale yellow-green and grey-white blotches.
    lm = np.clip((lichen - 0.6) / 0.14, 0, 1)[..., None]
    lichen_col = np.where((tiling_noise(rng, n, 5) > 0.5)[..., None],
                          np.array([0.58, 0.58, 0.44]), np.array([0.6, 0.6, 0.57]))
    rgb = rgb * (1 - lm * 0.5) + lichen_col * (lm * 0.5)
    rgb = np.clip(rgb, 0, 1)
    img = bpy.data.images.new("stone", n, n, alpha=False)
    rgba = np.concatenate([rgb, np.ones((n, n, 1))], axis=-1)
    img.pixels.foreach_set(rgba[::-1].astype(np.float32).ravel())
    # Blender writes its JPEGs near lossless whatever the quality asked; the
    # raw picture stays here and `make_grass_maps.py` writes the page's JPEG.
    img.filepath_raw = str(HERE / "stone_raw.png")
    img.file_format = "PNG"
    img.save()
    print("stone_raw.png written")


clear_scene()
write_rocks()
write_flower()
write_stone()
