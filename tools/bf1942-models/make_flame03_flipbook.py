#!/usr/bin/env python3
"""Pack the owner's rendered flame loop into the aftermath fires' flipbook.

Local mod (features/blast-effects, 2026-12-17). The owner found the ground
fires after a blast "not very good" and sent `Flame03-hollow-flipbooks.zip`
(CC0 by their account): 80 frames of a looping flame, 16 x 5 cells of
128 x 204.8 in a 2048 x 1024 sheet (the file names say 16x4; the picture has
five rows), as an HDR emission EXR and a temperature
EXR (no alpha: the fire is its own light). This replaces the procedural loop
`make_flame_flipbook.py` baked (16 frames of value noise).

Output: `viewer-4x/ui/assets/fx/blast-flame03.webp`, 2048 x 2560, 8 x 10 square
cells of 256 px, frame k in cell k (row 0 at the top), the flame resampled to
150 x 240 in the middle of its cell, so a gutter keeps the mipmaps off its
neighbours. The channels are blast-fx.js MODE_FLAME's:
- R: density, 1 - exp(-4 x emission), so the faint licks fade out softly.
- G: heat, the temperature over 1.3 (its 99.5th percentile is 1.4, its peak 3).
Lossless WebP.

    python3 tools/bf1942-models/make_flame03_flipbook.py --src DIR

DIR holds Flame03-hollow_16x4.exr and Flame03-hollow-temperature_16x4.exr.

Source: Unity Labs' free VFX flipbooks (CC0),
https://unity.com/blog/engine-platform/free-vfx-image-sequences-flipbooks
"""
from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image

from make_blast_flipbook import read_exr

OUT = Path(__file__).resolve().parent / "viewer-4x" / "ui" / "assets" / "fx" / "blast-flame03.webp"
SRC_COLS, SRC_ROWS = 16, 5
COLS, ROWS, CELL = 8, 10, 256
FW, FH = 150, 240


def resize(ch: np.ndarray, w: int, h: int) -> np.ndarray:
    return np.asarray(Image.fromarray(ch.astype(np.float32), mode="F").resize((w, h), Image.LANCZOS))


def build(src: Path) -> np.ndarray:
    emit = read_exr(src / "Flame03-hollow_16x4.exr")
    temp = read_exr(src / "Flame03-hollow-temperature_16x4.exr")
    h, w = emit.shape[:2]
    dens = 1 - np.exp(-4.0 * np.maximum(emit[..., :3].max(-1), 0))
    heat = np.clip(temp[..., 0] / 1.3, 0, 1)
    atlas = np.zeros((ROWS * CELL, COLS * CELL, 3), np.float32)
    x0, y0 = (CELL - FW) // 2, (CELL - FH) // 2
    for k in range(SRC_COLS * SRC_ROWS):
        r, c = divmod(k, SRC_COLS)
        sl = np.s_[round(r * h / SRC_ROWS):round((r + 1) * h / SRC_ROWS), round(c * w / SRC_COLS):round((c + 1) * w / SRC_COLS)]
        d, t = np.clip(resize(dens[sl], FW, FH), 0, 1), np.clip(resize(heat[sl], FW, FH), 0, 1)
        ar, ac = divmod(k, COLS)
        y, x = ar * CELL + y0, ac * CELL + x0
        atlas[y:y + FH, x:x + FW, 0] = d
        atlas[y:y + FH, x:x + FW, 1] = t
    return atlas


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    atlas = build(args.src)
    img = (np.clip(atlas, 0, 1) * 255 + 0.5).astype(np.uint8)
    Image.fromarray(img, "RGB").save(args.out, "WEBP", lossless=True, method=6)
    print(f"{args.out} {args.out.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
