#!/usr/bin/env python3
"""Bake the looping flame flipbook the aftermath fires play (blast-fx.js
MODE_FLAME): 16 frames, 4 x 4 cells of 256 px, R = density, G = heat.
Value noise that wraps in y, scrolled a whole number of its periods over the
loop, so the last frame runs into the first. Run from anywhere:
    python3 tools/bf1942-models/make_flame_flipbook.py
"""
import numpy as np
from PIL import Image
from pathlib import Path

CELL, N, GRID = 256, 16, 4
OUT = Path(__file__).parent / 'viewer-4x/ui/assets/fx/blast-flame-flip.webp'
rng = np.random.default_rng(1942)


def lattice(gx, gy):
    return rng.random((gy, gx + 2))


def smooth(t):
    return t * t * (3 - 2 * t)


def vnoise(u, y, gx, gy, lat):
    """Value noise: x clamped, y wrapping with period 1."""
    px, py = u * gx, (y % 1.0) * gy
    x0, y0 = np.floor(px).astype(int), np.floor(py).astype(int)
    fx, fy = smooth(px - x0), smooth(py - y0)
    x1, y1 = x0 + 1, (y0 + 1) % gy
    y0 = y0 % gy
    a = lat[y0, x0] * (1 - fx) + lat[y0, x1] * fx
    b = lat[y1, x0] * (1 - fx) + lat[y1, x1] * fx
    return a * (1 - fy) + b * fy


def fbm(u, y, gx, gy, lats, speeds, s):
    tot, amp, norm = 0, 1.0, 0
    for i, lat in enumerate(lats):
        k = 2 ** i
        tot += amp * vnoise(u, y * 1.0 - s * speeds[i], gx * k, gy * k, lat)
        norm += amp
        amp *= 0.5
    return tot / norm


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


SP = [1, 2, 4, 8]
LAT_LO = [lattice(2 * 2 ** i, 2 * 2 ** i) for i in range(2)]
LAT_1 = [lattice(3 * 2 ** i, 3 * 2 ** i) for i in range(4)]
LAT_2 = [lattice(6 * 2 ** i, 6 * 2 ** i) for i in range(3)]


def tongue(seed_shift, s, yy, x):
    u = x * 0.5 + 0.5
    n_lo = fbm(u, yy, 2, 2, LAT_LO, SP[:2], s)
    n1 = fbm(u, yy, 3, 3, LAT_1, SP, s)
    n2 = fbm(u, yy, 6, 6, LAT_2, [2, 4, 8], s)
    return n_lo, n1, n2


def frame(f):
    s = f / N
    ys = np.linspace(1, 0, CELL)[:, None] * np.ones((1, CELL))   # 1 top .. 0 base
    xs = np.linspace(-1, 1, CELL)[None, :] * np.ones((CELL, 1))
    n_lo, n1, n2 = tongue(0.0, s, ys, xs)
    sway = (n_lo - 0.5) * 0.9 * ys ** 1.2
    xx = xs - sway + (n1 - 0.5) * 1.2 * ys ** 0.8
    w = 0.12 + 0.5 * (1 - ys ** 1.1) ** 0.85
    edge = np.abs(xx) / w
    v = (1 - edge) + (n2 - 0.5) * 0.9 + (n1 - 0.5) * 0.5 * ys
    top = 1 - sstep(0.45, 0.97, ys + (n1 - 0.5) * 0.55)
    base = sstep(0.0, 0.05, ys + 0.02)
    dens = sstep(0.05, 0.6, v) * top * base
    heat = np.clip((v - 0.2) * 1.5, 0, 1) * (1 - 0.65 * ys) + 0.25 * (1 - sstep(0, 0.35, ys))
    heat = np.clip(heat, 0, 1) * (dens > 0.01)
    # keep the border of the cell empty, mip levels must not bleed into a neighbour
    m = np.ones((CELL, CELL))
    m[:3, :] = m[-3:, :] = 0
    m[:, :3] = m[:, -3:] = 0
    return dens * m, heat * m


sheet = np.zeros((CELL * GRID, CELL * GRID, 3), np.uint8)
for f in range(N):
    d, h = frame(f)
    r, c = divmod(f, GRID)
    sheet[r * CELL:(r + 1) * CELL, c * CELL:(c + 1) * CELL, 0] = (d * 255).astype(np.uint8)
    sheet[r * CELL:(r + 1) * CELL, c * CELL:(c + 1) * CELL, 1] = (h * 255).astype(np.uint8)
Image.fromarray(sheet).save(OUT, quality=92, method=6)
print('wrote', OUT, OUT.stat().st_size, 'bytes')
# a colour preview for a human to judge the frames
pv = np.zeros_like(sheet)
d, h = sheet[..., 0] / 255.0, sheet[..., 1] / 255.0
pv[..., 0] = np.clip(d * (0.4 + 1.6 * h) * 255, 0, 255)
pv[..., 1] = np.clip(d * h * 1.4 * 255, 0, 255)
pv[..., 2] = np.clip(d * h ** 3 * 255, 0, 255)
Image.fromarray(pv).save('/private/tmp/claude-502/s/653392173638/scratchpad/flame_preview.png')
