"""Textures for Gavutu-Tanambogo's own objects (2026-12-19).

The owner's seamless photos (SOURCE) go on the make_objects materials. Three
things keep a wall or deck from reading as one tile stamped over and over:

1. A second layer, baked in. Each texture the page gets is 2 x 2 tiles of the
   photo multiplied by a grunge layer (the owner's `grunge.jpg`, shifted and
   turned per image) and by soft periodic blotches. Both layers wrap, so
   the result is still seamless, and it repeats every 2 tiles with the four
   tiles inside it different.
2. Variants. VARIANTS looks per texture (IMAGES layers, each in more than one tint), and every
   part of an object (a board, a post, a wall) draws one at random.
3. A random UV offset per part, so boards side by side never line up; the
   pieces of one wall share theirs (make_objects `Mesh.wall`), so a wall
   stays continuous around its windows.

Which photo goes where is SPEC; an object picks one of a material's options
by its name, so neighbouring houses are painted differently. The textures
land in the viewer's shared store (`viewer-4x/textures`, by their pixels),
and the materials point at them, as `bake_gavutu.stone_textured` does.

The photos stay outside the repository (their licences are the owner's
business); `GAVUTU_TEXTURES` points elsewhere. Without them every material
keeps its flat colour, as before.
"""
from __future__ import annotations

import os
import zlib
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image

SOURCE = Path(os.environ.get("GAVUTU_TEXTURES", "/Users/espen/Claude/Tanambogo-Gavutu/seamless-textures"))
TREE = Path(__file__).resolve().parent.parent / "viewer-4x"
PACIFIC_STONE = TREE / "textures/e0/e0805d863f3aa2ff6339e3275950ac36.jpg"   # stn_Eur_pac_S
AFRICA_STONE = TREE / "textures/7f/7f866555153192173c6c038db4fd586d.jpg"   # Stones_Africa_L_m1: cracked, bedded
EURO_STONE = TREE / "textures/e1/e17c73eddcebae58790e3e9d87c9644f.jpg"     # Stones_Euro_L_m1: pitted
MOSS_STONE = TREE / "textures/0a/0a70842a65fb1b3f699ce2b9e8e84b4d.jpg"     # Stones_Russia_L_m1: lichen
# Stones of the game's own, mixed (2026-12-20): the first one's relief, the second's pits, to a colour with stains of
# another, sRGB. Limestone as the photos of the caves show it: grey, ochre where the soil has run down it.
MIXES = {"limestone": (AFRICA_STONE, EURO_STONE, (0.60, 0.585, 0.52), (0.52, 0.42, 0.29)),
         "ledge": (MOSS_STONE, AFRICA_STONE, (0.37, 0.40, 0.21), (0.47, 0.43, 0.31))}
VARIANTS = 4           # looks per texture: IMAGES second layers, each in VARIANTS // IMAGES tints
IMAGES = 2             # the store keeps textures lossless, ~330 KB each: two layers per photo, not four
TILE_PX = 256           # one photo tile; a stored texture is 2 x 2 of them
TILE = {"cliff": 512, "cliff_top": 512}                # a face fills the view

# material -> options, each (photo, (u m, v m) one tile covers, grunge strength,
# recolour to the material's COLOURS, top faces turned 90 degrees).
# Side faces map u along the ground and v up; top faces x, z (or z, x turned).
# GRAIN materials (a photo whose grain runs up it) turn instead so the grain
# runs along each part's longest side: up a stilt, along a beam or a board.
SPEC = {
    "wood":     [("101-dark-raw-wood-texture-seamless-hr.jpg", (1.2, 1.2), 0.30, False, False)],   # beams, posts, stilts (owner)
    "plank":    [("planks1.jpg", (2.0, 2.0), 0.35, False, False)],
    "paint":    [("WoodPlanksPainted.jpg", (1.8, 1.7), 0.45, False, False),
                 ("painted-walls-planks-blue.jpg", (1.6, 1.6), 0.40, False, False),
                 ("painted-wood-plank-texture-seamless.jpg", (1.6, 1.45), 0.40, False, False)],
    "iron":     [("roof-metal2.jpg", (1.6, 1.6), 0.35, False, True),     # grooves down a roof's slope
                 ("roof-metal1.jpg", (2.4, 1.6), 0.25, False, True)],
    "rust":     [("rusted-iron.jpeg", (1.5, 1.5), 0.25, False, False),
                 ("corten-steel-pbr-texture-seamless.jpg", (1.2, 1.2), 0.25, False, False)],
    "steel":    [("grunge.jpg", (2.5, 2.5), 0.30, True, False)],
    "concrete": [("concrete2.jpg", (3.0, 3.0), 0.40, False, False),
                 ("concrete1.jpg", (3.0, 3.0), 0.40, False, False)],
    "seawall":  [("concrete3-dirty.jpg", (4.0, 4.0), 0.25, False, False)],   # the dock, the slips, the causeway: weathered
    "deck":     [("bridge1.jpg", (1.8, 1.8), 0.30, False, True)],            # outdoor decks, boards across
    "drum":     [("Barrels.jpg", (1.88, 0.88), 0.15, False, False)],         # once round an oil drum (Mesh.drum)
    "stone":    [(PACIFIC_STONE, (3.0, 3.0), 0.30, False, False)],
    "cliff":    [("limestone", (4.2, 4.2), 0.25, False, False)],
    "cliff_top": [("ledge", (3.6, 3.6), 0.20, False, False)],
    "rope":     [("Thatched.jpg", (0.6, 0.6), 0.20, True, False)],
    "thatch":   [("thatched-roof-texture-seamless.jpg", (1.8, 1.8), 0.30, False, False)],
    "char":     [("burned-planks.jpg", (1.6, 1.2), 0.30, False, False)],
    "ash":      [("concrete.avif", (2.5, 2.5), 0.30, True, False)],
}


GRAIN = {"wood"}
# Per material, on top of the brightness match: the silver roof photos blew out in full sun (2026-12-19).
BRIGHT = {"iron": 0.7, "seawall": 1.35}                # and the dock is pale concrete on every photo of it (2026-12-20)


def option(mat: str, name: str) -> int:
    """Which of `mat`'s photos object `name` wears: fixed by its name."""
    return zlib.crc32(f"{name}:{mat}".encode()) % len(SPEC[mat])


def available(mat: str) -> bool:
    if mat not in SPEC:
        return False
    there = lambda p: p.exists() if isinstance(p, Path) else all(q.exists() for q in MIXES[p][:2]) if p in MIXES else (SOURCE / p).exists()  # noqa: E731
    return all(there(p) for p, *_ in SPEC[mat])


def uv(mat: str, opt: int, p, n, offset=(0.0, 0.0), long=1) -> np.ndarray:
    """A point's UV in stored textures (2 tiles each), box-projected by its face
    normal; `long` is the part's longest axis (0 x, 1 y, 2 z)."""
    _, (tu, tv), _, _, turn = SPEC[mat][opt]
    a = int(np.argmax(np.abs(n)))
    if mat in GRAIN:                                     # v along the part's length, u across it
        if long == a:                                    # an end grain face
            long = 1 if a != 1 else 2
        across = 3 - a - long
        u, v = p[across], p[long]
    elif a == 1:
        u, v = (p[2], p[0]) if turn else (p[0], p[2])
    else:
        u, v = (p[2] if a == 0 else p[0]), p[1]
    return np.array([u / (2 * tu) + offset[0], -v / (2 * tv) + offset[1]])


def _wrap_noise(n: int, rng, scales=(1, 2, 3)) -> np.ndarray:
    """Soft blotches that wrap at the edges: a few whole-period waves."""
    y, x = np.mgrid[0:n, 0:n] / n
    out = np.zeros((n, n))
    for k in scales:
        for _ in range(3):
            fx, fy = rng.integers(-k, k + 1, 2)
            out += np.cos(2 * np.pi * (fx * x + fy * y) + rng.uniform(0, 2 * np.pi)) / k
    return (out - out.min()) / (np.ptp(out) or 1.0)


@lru_cache(maxsize=None)
def _photo(src, px=TILE_PX) -> np.ndarray:
    if src in MIXES:
        a, b, colour, stain = MIXES[src]
        lum = [_photo(q, px).mean(-1) for q in (a, b)]
        relief = (lum[0] / lum[0].mean()) ** 1.15 * (0.6 + 0.4 * lum[1] / lum[1].mean())
        t = np.clip(_wrap_noise(px, np.random.default_rng(7)) * 2.2 - 1.0, 0, 1)[..., None] * 0.75
        return np.clip(relief[..., None] * (np.array(colour) * (1 - t) + np.array(stain) * t), 0, 1).astype(np.float32)
    path = src if isinstance(src, Path) else SOURCE / src
    im = Image.open(path).convert("RGB").resize((px, px), Image.LANCZOS)
    return np.asarray(im, np.float32) / 255.0


@lru_cache(maxsize=None)
def _grunge(px=TILE_PX) -> np.ndarray:
    im = Image.open(SOURCE / "grunge.jpg").convert("L").resize((2 * px, 2 * px), Image.LANCZOS)
    g = np.asarray(im, np.float32) / 255.0
    return g / g.mean()


def _lum_linear(rgb) -> float:
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    return float((lin * [0.2126, 0.7152, 0.0722]).sum(-1).mean())


@lru_cache(maxsize=None)
def texture(mat: str, opt: int, k: int) -> tuple[str, list[float]]:
    """(store uri from a level's folder, baseColorFactor) of variant k."""
    from bf42.glbopt import TextureStore, _rgba_key        # the bake puts tools/bf1942-models on the path
    from make_objects import COLOURS
    src, _, strength, recolour, _ = SPEC[mat][opt]
    rng = np.random.default_rng(zlib.crc32(f"{mat}:{opt}:{k % IMAGES}".encode()))
    px = TILE.get(mat, TILE_PX)
    base = np.tile(_photo(src, px), (2, 2, 1))
    g = np.rot90(np.roll(_grunge(px), tuple(rng.integers(0, 2 * px, 2)), (0, 1)), int(rng.integers(4)))
    blot = _wrap_noise(2 * px, rng)
    layer = (1.0 - strength + strength * g) * (0.82 + 0.3 * blot)
    img = np.clip(base * layer[..., None], 0, 1)
    image, key = _rgba_key(Image.fromarray((img * 255 + 0.5).astype(np.uint8)))
    store = TextureStore(TREE)
    store.put(image, key)
    target = np.array(COLOURS[mat])
    lin = np.where(img <= 0.04045, img / 12.92, ((img + 0.055) / 1.055) ** 2.4).reshape(-1, 3).mean(0)
    if recolour:                                         # the photo's grain, the material's colour
        tint = target / np.maximum(lin, 1e-3)
    else:                                                # the photo's colour, no brighter than the flat colour was (less a little:
        # a photo's highlights blow out under the page's 2x light where a flat colour does not)
        tint = np.full(3, min(1.0, float(target @ [0.2126, 0.7152, 0.0722]) * 0.7 / _lum_linear(img)))
    rng = np.random.default_rng(zlib.crc32(f"{mat}:{opt}:{k}:tint".encode()))
    tint = tint * BRIGHT.get(mat, 1.0) * (1.0 + rng.uniform(-0.07, 0.07)) * (1.0 + rng.uniform(-0.03, 0.03, 3))
    return f"../../textures/{store.relative(key)}", [*np.clip(tint, 0, 1).round(4).tolist(), 1.0]
