#!/usr/bin/env python3
"""Pack the owner's explosion flipbooks into the blast effects' second sheet.

Local mod (features/blast-effects). The owner, 2026-12-04, sent two rendered
explosion flipbooks (`Explosion01-flipbooks.zip`, `Explosion02-flipbooks.zip`,
CC0 by their account; each a 1024 x 1024 sheet of 5 x 5 frames, as a TGA and
a half-float EXR), from Unity Labs' free VFX assets:
https://unity3d.com/files/labs/downloads/vfx/assets01/Explosion01/Explosion01-flipbooks.zip
https://unity3d.com/files/labs/downloads/vfx/assets01/Explosion02/Explosion02-flipbooks.zip This reads the EXRs (HDR: smoke sits under 0.3, the fire
runs to several hundred) and writes `viewer-4x/ui/assets/fx/blast-flip.webp`:

- 3072 x 3072, 8 x 8 cells of 384 px. Explosion01 is cells 0-24, Explosion02HD
  (the same fuel ball rendered at 2048, sent 2026-12-17, CC0 by the owner's
  account) cells 32-56. Each source frame (204.8 px and 409.6 px) is resampled
  to 368 px in the middle of its cell, so an 8 px gutter keeps filtering and
  mipmaps off the neighbouring frame (the source cells are not whole pixels).
- R: density (the render's alpha).
- G: fire temperature, log-encoded: 0 at an emission of 0.3 or less (smoke),
  1 at 600. blast-fx.js runs it through the same black-body ramp as its other
  fire, so the colour follows the game and not the renderer that made it.
- B: smoke shade, the render's lit smoke value over 0.3 (1 is a sunlit top).
  The shader multiplies it by the level's light, so the smoke darkens at night.
- G and B are filled outward past the cloud's edge (nearest value) so the
  bilinear filter does not pull black or grey into the rim, and thin smoke
  (density under 0.85) takes the values of the denser cloud inside it, so the
  edges are not drawn as a light outline.

Lossless WebP: lossy would smear one channel into the others.

    python3 tools/bf1942-models/make_blast_flipbook.py --src DIR [--preview out.png]

DIR holds Explosion01_5x5.exr and Explosion02HD_5x5.exr (unzipped).

Source: Unity Labs' free VFX flipbooks (CC0),
https://unity.com/blog/engine-platform/free-vfx-image-sequences-flipbooks
"""
from __future__ import annotations

import argparse
import struct
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent / "viewer-4x" / "ui" / "assets" / "fx" / "blast-flip.webp"
SHEETS = ("Explosion01_5x5.exr", "Explosion02HD_5x5.exr")
FIRST_CELL = (0, 32)
GRID = 8
CELL = 384
FRAME = 368
# Density below EDGE takes the core's heat and shade; above CORE its own (`channels`).
EDGE, CORE = 0.1, 0.85
SMOKE_TOP = 0.3     # the brightest lit smoke; emission above it is fire
FIRE_TOP = 600.0


def read_exr(path: Path) -> np.ndarray:
    """An uncompressed scanline half-float EXR as (h, w, RGBA) float32.

    These files declare their channel list 18 bytes short (55 for 73), which
    stock readers refuse (Blender among them); the list is walked to its
    terminator instead of trusted."""
    d = path.read_bytes()
    assert d[:4] == b"\x76\x2f\x31\x01", "not an EXR"
    i = 8
    attrs: dict[str, tuple[str, bytes]] = {}
    while d[i] != 0:
        n = d.index(b"\0", i); name = d[i:n].decode(); i = n + 1
        n = d.index(b"\0", i); typ = d[i:n].decode(); i = n + 1
        size = struct.unpack_from("<i", d, i)[0]; i += 4
        if typ == "chlist":
            j = i
            while d[j] != 0:
                j = d.index(b"\0", j) + 1 + 16
            size = j + 1 - i
        attrs[name] = (typ, d[i:i + size]); i += size
    i += 1
    names = []
    cl = attrs["channels"][1]
    j = 0
    while cl[j] != 0:
        n = cl.index(b"\0", j); names.append(cl[j:n].decode()); j = n + 1 + 16
    pixel_type = struct.unpack_from("<i", cl, cl.index(b"\0") + 1)[0]
    assert pixel_type == 1, "half float only"
    assert attrs["compression"][1][0] == 0, "uncompressed only"
    x0, y0, x1, y1 = struct.unpack("<4i", attrs["dataWindow"][1])
    w, h = x1 - x0 + 1, y1 - y0 + 1
    offsets = np.frombuffer(d, np.uint64, h, i)
    out = np.zeros((h, w, 4), np.float32)
    slot = {"R": 0, "G": 1, "B": 2, "A": 3}
    for o in offsets:
        y = struct.unpack_from("<i", d, int(o))[0]
        row = np.frombuffer(d, np.float16, w * len(names), int(o) + 8).reshape(len(names), w)
        for k, nm in enumerate(names):
            out[y - y0, :, slot[nm]] = row[k]
    return out


def smoke_top(sheet: np.ndarray) -> float:
    """The sheet's lit-smoke level: the 99.5th percentile of blue among smoke pixels."""
    a = np.clip(sheet[..., 3], 0, 1)
    rgb = np.maximum(sheet[..., :3], 0) / np.maximum(a, 1e-3)[..., None]
    smoke = (rgb.max(-1) < 0.6) & (a > 0.3)
    return max(float(np.percentile(rgb[..., 2][smoke], 99.5)), 0.02)


def channels(rgba: np.ndarray, top: float) -> np.ndarray:
    """Premultiplied HDR RGBA -> density, temperature, shade (float, 0..1)."""
    a = np.clip(rgba[..., 3], 0, 1)
    rgb = np.maximum(rgba[..., :3], 0) / np.maximum(a, 1e-3)[..., None]
    e = rgb.max(-1)
    heat = np.clip(np.log2(np.maximum(e, SMOKE_TOP) / SMOKE_TOP) / np.log2(FIRE_TOP / SMOKE_TOP), 0, 1)
    # The smoke's own light, from the blue channel: an ember lights its
    # neighbourhood orange and leaves blue alone, so blue is the sunlit part.
    # Normalised per sheet (`smoke_top`), so it does not jump between frames.
    shade = np.clip(rgb[..., 2] / top, 0, 1)
    shade = np.where(e > SMOKE_TOP, np.minimum(shade, 0.15), shade)
    # Where there is almost nothing, the values are noise: fill them from the
    # nearest pixel that has some cloud, so the edge filters cleanly.
    from scipy import ndimage   # here, so the EXR reader imports without it
    solid = a > 0.02
    if solid.any():
        idx = ndimage.distance_transform_edt(~solid, return_distances=False, return_indices=True)
        heat = heat[idx[0], idx[1]]
        shade = shade[idx[0], idx[1]]
    # Thin smoke takes the colour of the cloud just inside it. Un-premultiplied,
    # the render's thin edges came out three times brighter than the cloud's
    # middle (shade 0.37-0.47 against 0.14) and warm, which drew a light rim
    # round every card, cut-out like (the owner, 2026-12-17). The core's values
    # are carried out to the edge and blended back in as the density rises.
    core = a > CORE
    if core.any():
        idx = ndimage.distance_transform_edt(~core, return_distances=False, return_indices=True)
        w = np.clip((a - EDGE) / (CORE - EDGE), 0, 1)
        w = w * w * (3 - 2 * w)
        heat = heat[idx[0], idx[1]] * (1 - w) + heat * w
        shade = shade[idx[0], idx[1]] * (1 - w) + shade * w
    return np.stack([a, heat, shade], -1)


def frames(sheet: np.ndarray, n: int = 5):
    h, w = sheet.shape[:2]
    for k in range(n * n):
        r, c = divmod(k, n)
        ys, ye = round(r * h / n), round((r + 1) * h / n)
        xs, xe = round(c * w / n), round((c + 1) * w / n)
        yield k, sheet[ys:ye, xs:xe]


def resize(ch: np.ndarray, size: int) -> np.ndarray:
    out = []
    for i in range(ch.shape[2]):
        im = Image.fromarray(ch[..., i].astype(np.float32), mode="F")
        out.append(np.asarray(im.resize((size, size), Image.LANCZOS)))
    return np.clip(np.stack(out, -1), 0, 1)


def build(src: Path) -> np.ndarray:
    atlas = np.zeros((GRID * CELL, GRID * CELL, 3), np.float32)
    pad = (CELL - FRAME) // 2
    for name, first in zip(SHEETS, FIRST_CELL):
        sheet = read_exr(src / name)
        top = smoke_top(sheet)
        for k, fr in frames(sheet):
            ch = resize(channels(fr, top), FRAME)
            cell = first + k
            r, c = divmod(cell, GRID)
            y, x = r * CELL + pad, c * CELL + pad
            # The fill reaches into the gutter, density does not.
            block = np.pad(ch, ((pad, pad), (pad, pad), (0, 0)), mode="edge")
            block[..., 0] = np.pad(ch[..., 0], pad)
            atlas[r * CELL:(r + 1) * CELL, c * CELL:(c + 1) * CELL] = block
    return atlas


def preview(atlas: np.ndarray, path: Path) -> None:
    """Decode as the shader does, over grey, for a look."""
    d, h, s = atlas[..., 0], atlas[..., 1], atlas[..., 2]
    ramp = np.stack([
        np.clip((h - 0.05) / 0.35, 0, 1), np.clip((h - 0.3) / 0.45, 0, 1), np.clip((h - 0.7) / 0.3, 0, 1),
    ], -1) * (0.2 + 2.4 * h * h)[..., None]
    smoke = (0.04 + 0.5 * s)[..., None] * np.ones(3)
    col = ramp * 1.6 + smoke
    bg = np.full_like(col, 0.35)
    out = bg * (1 - d[..., None]) + col * d[..., None]
    img = (np.clip(out, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)
    Image.fromarray(img).resize((1024, 1024)).save(path)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--preview", type=Path)
    args = ap.parse_args()
    atlas = build(args.src)
    img = (np.clip(atlas, 0, 1) * 255 + 0.5).astype(np.uint8)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(img, "RGB").save(args.out, "WEBP", lossless=True, method=6)
    print(f"{args.out} {args.out.stat().st_size // 1024} KB")
    if args.preview:
        preview(atlas, args.preview)


if __name__ == "__main__":
    main()
