#!/usr/bin/env python3
"""Bake the blast atlas for viewer-4x's tiered explosions (features/blast-effects).

Everything here is procedural (numpy noise, no source art), so the atlas can be
rebuilt at any size. One 1024 x 1024 image, a 4 x 4 grid of 256 px cells. The
channels are data, not colour. The shader (viewer-4x/blast-fx.js) colours them:

  R  density (the cell's coverage, 0..1)
  G  temperature for fire cells (0 cold soot, 1 white-hot), the light on the
     top for smoke and debris (0 underside, 1 sunlit top)
  B  an erosion field: a cell is eaten away where B is under a threshold the
     shader raises over a particle's life, so a puff thins out in ragged holes
     instead of fading as a flat card

  cells 0-7   fireball flipbook, eight frames from the first burst to a cooled,
              sooty cloud
  cells 8-11  smoke puffs, four shapes
  cells 12-13 flame tongues, two shapes (wreck and ground fires)
  cell 14     a round glow (flash, sparks, embers)
  cell 15     dirt clods and stones (thrown debris)

Run: python3 tools/bf1942-models/make_blast_atlas.py [--out PATH] [--preview PATH]
The default out is viewer-4x/ui/assets/fx/blast-atlas.webp, lossless (the
channels are data: a lossy WebP's chroma subsampling would smear G and B).
"""
import argparse
import os

import numpy as np
from PIL import Image
from scipy import ndimage

CELL = 256
GRID = 4
HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_OUT = os.path.join(HERE, 'viewer-4x', 'ui', 'assets', 'fx', 'blast-atlas.webp')

rng = np.random.default_rng(1942)


def fbm(size, octaves=5, base=4, persistence=0.55, seed=None):
    """Fractal value noise in 0..1, `size` px square."""
    r = np.random.default_rng(seed) if seed is not None else rng
    out = np.zeros((size, size), np.float64)
    amp, total = 1.0, 0.0
    for o in range(octaves):
        n = base * (2 ** o)
        grid = r.random((n + 3, n + 3))
        layer = ndimage.zoom(grid, size / n, order=3)[:size, :size]
        out += amp * layer
        total += amp
        amp *= persistence
    out /= total
    out = (out - out.min()) / (out.max() - out.min() + 1e-9)
    return out


def coords():
    y, x = np.mgrid[0:CELL, 0:CELL].astype(np.float64)
    x = (x + 0.5) / CELL * 2 - 1
    y = (y + 0.5) / CELL * 2 - 1
    return x, y


def smoothstep(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def sample(field, x, y):
    """Bilinear sample of a square field at cell coords in -1..1 (clamped)."""
    n = field.shape[0]
    px = np.clip((x * 0.5 + 0.5) * (n - 1), 0, n - 1)
    py = np.clip((y * 0.5 + 0.5) * (n - 1), 0, n - 1)
    return ndimage.map_coordinates(field, [py, px], order=1, mode='nearest')


# A large noise field the fireball frames all sample from, so the frames are
# one cloud seen at eight moments rather than eight unrelated clouds.
BIG = 1024
N_BALL = fbm(BIG, octaves=6, base=6, seed=11)
N_BALL2 = fbm(BIG, octaves=5, base=10, seed=12)
N_HEAT = fbm(BIG, octaves=4, base=5, seed=13)


def blobs(n, spread, size, seed):
    """`n` soft lumps around the centre: a cauliflower, not a disc."""
    r = np.random.default_rng(seed)
    x, y = coords()
    acc = np.zeros_like(x)
    for _ in range(n):
        a = r.random() * np.pi * 2
        d = spread * np.sqrt(r.random())
        cx, cy = np.cos(a) * d, np.sin(a) * d * 0.9
        s = size * (0.6 + 0.7 * r.random())
        acc = np.maximum(acc, np.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (s * s)))
    return acc


def fireball_frame(t, lumps):
    x, y = coords()
    # The cloud grows fast at first, then barely (an explosion's ease-out),
    # and its noise swells with it: the same lumps, rolling outward.
    grow = 0.55 + 0.45 * (1 - (1 - t) ** 2.2)
    sx, sy = x / grow, y / grow
    r = np.sqrt(sx * sx + sy * sy)
    n1 = sample(N_BALL, sx * (0.55 + 0.25 * t), sy * (0.55 + 0.25 * t) - t * 0.25)
    n2 = sample(N_BALL2, sx * 0.9 + 0.1 * t, sy * 0.9 + t * 0.3)
    shape = np.maximum(lumps, smoothstep(0.85, 0.2, r))
    n3 = sample(N_BALL2, sx * 2.2 - t * 0.2, sy * 2.2 + t * 0.5)
    edge = shape * (0.5 + 0.6 * n1 + 0.25 * n3) - 0.25 * (r ** 2)
    # Torn up more as it ages: holes open between the lumps.
    density = smoothstep(0.18 + 0.12 * t, 0.42 + 0.1 * t, edge) * (0.75 + 0.35 * n2)
    density *= smoothstep(1.0, 0.86, np.sqrt(x * x + y * y))
    # White-hot in the middle of a young ball, a thin orange skin as it
    # cools, gone to soot by the last frames (G is temperature).
    heat_noise = sample(N_HEAT, sx * 0.8, sy * 0.8 + t * 0.4)
    core = smoothstep(0.95, 0.0, r) ** (0.8 + 1.6 * t)
    temp = core * (1.15 - 1.05 * t ** 0.8) * (0.55 + 0.75 * heat_noise)
    temp = np.clip(temp, 0, 1)
    erosion = 0.5 * n2 + 0.5 * sample(N_BALL, sx * 1.6 + 0.3, sy * 1.6 - 0.2)
    return density, temp, erosion


def smoke_puff(seed):
    x, y = coords()
    lumps = blobs(9, 0.5, 0.42, seed)
    n = fbm(CELL, octaves=4, base=5, seed=seed + 100)
    n2 = fbm(CELL, octaves=4, base=7, seed=seed + 200)
    r = np.sqrt(x * x + y * y)
    d = lumps * (0.55 + 0.6 * n) - 0.2 * r
    density = smoothstep(0.12, 0.6, d) * smoothstep(1.0, 0.8, r)
    # Top-lit: the density's own slope, the bright side up, and the lumps'
    # tops brighter than their bellies.
    blurred = ndimage.gaussian_filter(density, 6)
    gy = np.gradient(blurred, axis=0)
    shade = 0.5 + gy * 22 - y * 0.3 + (n2 - 0.5) * 0.25
    shade = np.clip(shade, 0, 1)
    erosion = 0.6 * n2 + 0.4 * n
    return density, shade, erosion


def flame(seed):
    x, y = coords()
    n = fbm(CELL, octaves=4, base=3, seed=seed)
    n2 = fbm(CELL, octaves=4, base=5, seed=seed + 1)
    # Up is -y in the image (row 0 at the top).
    up = (1 - y) * 0.5            # 0 at the bottom, 1 at the top
    sway = (n - 0.5) * 0.5 * up
    width = 0.5 * (1 - up) ** 0.6 * (0.6 + 0.6 * smoothstep(0.0, 0.25, up))
    lateral = np.abs(x - sway) / np.maximum(width, 1e-3)
    density = smoothstep(1.0, 0.3, lateral) * smoothstep(0.0, 0.18, up)
    density *= smoothstep(0.2, 0.55, n2 + 0.45 * (1 - up))
    temp = np.clip((1 - up) ** 0.7 * smoothstep(1.0, 0.0, lateral) * 1.1, 0, 1)
    erosion = n2
    return density, temp, erosion


def glow():
    x, y = coords()
    r = np.sqrt(x * x + y * y)
    density = np.exp(-r * r * 7) * smoothstep(1.0, 0.7, r)
    return density, np.ones_like(r), np.ones_like(r)


def debris():
    x, y = coords()
    alpha = np.zeros_like(x)
    shade = np.zeros_like(x)
    r = np.random.default_rng(77)
    n = fbm(CELL, octaves=4, base=16, seed=78)
    for _ in range(26):
        cx, cy = (r.random() * 1.4 - 0.7), (r.random() * 1.4 - 0.7)
        s = 0.04 + 0.12 * r.random() ** 2
        k = r.integers(5, 9)
        ang = np.sort(r.random(k) * np.pi * 2)
        rad = s * (0.6 + 0.6 * r.random(k))
        # A rough polygon: the point's angle picks its rim radius.
        a = np.arctan2(y - cy, x - cx) % (np.pi * 2)
        idx = np.searchsorted(ang, a) % k
        rim = rad[idx]
        d = np.sqrt((x - cx) ** 2 + (y - cy) ** 2)
        inside = smoothstep(rim * 1.05, rim * 0.85, d * (0.85 + 0.3 * n))
        light = 0.35 + 0.55 * r.random() - (y - cy) / (s + 1e-3) * 0.25
        alpha = np.maximum(alpha, inside)
        shade = np.where(inside > 0.5, np.clip(light, 0, 1), shade)
    return alpha, shade, np.ones_like(x)


def cell_image(r, g, b):
    rgb = np.stack([r, g, b], axis=-1)
    return (np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)


def build():
    atlas = np.zeros((CELL * GRID, CELL * GRID, 3), np.uint8)
    cells = []
    lumps = blobs(12, 0.42, 0.38, 5)
    for f in range(8):
        cells.append(fireball_frame(f / 7, lumps))
    for s in range(4):
        cells.append(smoke_puff(300 + s * 17))
    cells.append(flame(500))
    cells.append(flame(530))
    cells.append(glow())
    cells.append(debris())
    for i, (r, g, b) in enumerate(cells):
        cx, cy = i % GRID, i // GRID
        atlas[cy * CELL:(cy + 1) * CELL, cx * CELL:(cx + 1) * CELL] = cell_image(r, g, b)
    return atlas


def preview(atlas):
    """What the shader makes of it, over a mid grey: for looking, not shipping."""
    a = atlas.astype(np.float64) / 255
    dens, g = a[..., 0], a[..., 1]
    ramp = np.stack([np.clip(g * 3.0, 0, 1), np.clip(g * 2.2 - 0.6, 0, 1), np.clip(g * 3 - 2, 0, 1)], -1)
    soot = np.stack([0.12 + 0.3 * g] * 3, -1)
    out = np.full(a.shape, 0.45)
    fire = np.zeros(a.shape[:2], bool)
    fire[:CELL * 2, :] = True
    fire[CELL * 3:, CELL * 0:CELL * 3] = True
    col = np.where(fire[..., None], soot * (1 - g[..., None]) + ramp * 1.4, soot * 0.4 + 0.5 * g[..., None])
    out = out * (1 - dens[..., None]) + col * dens[..., None]
    return (np.clip(out, 0, 1) * 255).astype(np.uint8)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=DEFAULT_OUT)
    ap.add_argument('--preview', default=None)
    args = ap.parse_args()
    atlas = build()
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    img = Image.fromarray(atlas, 'RGB')
    if args.out.endswith('.webp'):
        img.save(args.out, lossless=True, method=6)
    else:
        img.save(args.out, optimize=True)
    print(f'{args.out}: {os.path.getsize(args.out) // 1024} KB')
    if args.preview:
        Image.fromarray(preview(atlas), 'RGB').save(args.preview)
        print(f'preview: {args.preview}')


if __name__ == '__main__':
    main()
