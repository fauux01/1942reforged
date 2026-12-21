#!/usr/bin/env python3
"""Warp the 17 April 1942 reconnaissance photo onto the level as its colour map.

    python3 gavutu/recon_colormap.py --photo ~/Claude/Tanambogo-Gavutu/recon_1942-04-17.jpg

The photo is turned about 11 degrees off north and slightly oblique. It is
fitted to the level's square with an affine map (rotation, scale, shear) by
least squares from four island tips matched by eye between the photo and
`colormap_classes.png` (the coastlines registered to the DEM by
`make_templates.py`), and checked by drawing that coastline over the warped
photo: within about 10-20 m round all three islands and along the causeway
(1942's shore is not today's). A homography over eight eye-picked points
fitted worse (63 m rms); the mid-coast points are ambiguous on an oblique
photo, so only tips are used.

Then a rubber sheet for the camera's angle and lens: a thin-plate spline
moves the photo locally so its causeway and Tanambogo's north shore sit on
the heightmap's (`FIXES`: where the photo shows a feature after the affine
-> where the terrain has it, in colour-map pixels), held still at `PINS`
where it already matches. What matters is the photo on the terrain, so the
paths and buildings painted on it land where they stand. Writes `colormap.png` (what the bake reads): the
photo within REACH metres of the three islands' land, feathered into the flat
class colours beyond it, so the photo's corners (the neighbouring Florida
Islands) stay out. The photo's typed labels stay on the ground: a guide for
placing buildings, not a finished texture.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as nd
from scipy.interpolate import RBFInterpolator

HERE = Path(__file__).resolve().parent
PX = 2048          # the fit's grid: pixels a side, 1 m each, north up
WORLD_M = 2048.0   # the level's side, metres
REACH = 420.0      # m from land within which the photo is used
FEATHER = 80.0     # m over which it fades into the class colours

# Every colour-map pixel below was picked when the crop's scale was
# REF_SCALE m a pixel; the world frame scales about its centre with the crop's
# scale (`georef.json`), so they are moved with it at run time.
REF_SCALE = 1.2753

# (photo x, photo y) -> (colour-map x, colour-map y), both in pixels.
POINTS = [
    ((1025, 1467), (1000, 1447)),   # Gavutu, south tip
    ((150, 400), (507, 543)),       # Tanambogo, west tip
    ((850, 192), (1057, 400)),      # Ghaome, south-west tip
    ((983, 8), (1186, 264)),        # Ghaome, north-east tip
]

# Colour-map pixels: the photo's feature after the affine -> the terrain's.
FIXES = [
    ((912, 700), (900, 700)),       # causeway, north third
    ((960, 800), (946, 800)),       # causeway, south third
    ((985, 850), (970, 852)),       # causeway, Gavutu landing
    # Tanambogo: the owner traced the island's 1942 shore on the photo; warped,
    # it sat 27 m south of the terrain's coast, the same area and shape (the
    # first fixes here had pinned the reef's dark edge as the north shore).
    # The best fit moves the photo 27 m north over the island, the tail kept.
    ((537, 568), (537, 537)),
    ((600, 532), (600, 495)),
    ((687, 518), (684, 474)),
    ((782, 539), (768, 495)),
    ((542, 669), (537, 642)),
    ((628, 633), (621, 600)),
    ((717, 617), (705, 579)),
    ((807, 617), (789, 579)),
    ((608, 733), (600, 705)),
    ((696, 715), (684, 684)),
    ((783, 696), (768, 663)),
    ((886, 685), (873, 684)),       # the east tail, as it was
    ((938, 757), (925, 757)),
]
# Colour-map pixels where the affine already matches the terrain.
PINS = [(1000, 1447), (1057, 400), (1186, 264), (907, 1143), (1214, 1186),
        (0, 0), (2047, 0), (0, 2047), (2047, 2047)]


def affine(src: np.ndarray, dst: np.ndarray) -> np.ndarray:
    """The 3 x 3 matrix of the least-squares affine map src -> dst."""
    x = np.linalg.lstsq(np.c_[src, np.ones(len(src))], dst, rcond=None)[0]
    m = np.eye(3)
    m[:2] = x.T
    return m


def apply(h: np.ndarray, pts: np.ndarray) -> np.ndarray:
    p = np.c_[pts, np.ones(len(pts))] @ h.T
    return p[:, :2] / p[:, 2:]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--photo", type=Path, required=True)
    ap.add_argument("--scale", type=int, default=4,
                    help="pixels a metre (4: 8192 px, 0.25 m, the 4x tree's ground density)")
    args = ap.parse_args()
    photo = np.asarray(Image.open(args.photo).convert("RGB"), dtype=np.float64)
    classes = np.asarray(Image.open(HERE / "colormap_classes.png").convert("RGB"), dtype=np.float64)

    k = json.loads((HERE / "georef.json").read_text())["cropRegistration"]["metresPerPixel"] / REF_SCALE
    frame = lambda pts: [tuple(PX / 2 + k * (np.asarray(p, float) - PX / 2)) for p in pts]
    fixes = list(zip(frame([f for f, _ in FIXES]), frame([t for _, t in FIXES])))
    pins = frame(PINS)
    src = np.array([s for s, _ in POINTS], float)
    dst = np.array(frame([d for _, d in POINTS]), float)
    h = affine(src, dst)
    err = np.hypot(*(apply(h, src) - dst).T)
    print(f"affine fit: rms {np.sqrt((err ** 2).mean()):.1f} m, worst {err.max():.1f} m")
    assert err.max() < 25, "a control point is off by more than 25 m: check POINTS"

    # The rubber sheet: at each terrain point, where the affine-warped photo
    # holds what belongs there. Solved on a coarse grid, then interpolated.
    at = np.array([t for _, t in fixes] + pins, float)
    shift = np.array([[f[0] - t[0], f[1] - t[1]] for f, t in fixes] + [[0.0, 0.0]] * len(pins))
    rbf = RBFInterpolator(at, shift, kernel="thin_plate_spline")
    assert np.abs(rbf(at) - shift).max() < 0.5, "the rubber sheet must pass through its points"
    step = 32
    g = np.arange(0, PX + step, step, dtype=np.float64)
    gx, gy = np.meshgrid(g, g)
    d = rbf(np.c_[gx.ravel(), gy.ravel()]).reshape(len(g), len(g), 2)
    print(f"rubber sheet: largest move {np.hypot(d[..., 0], d[..., 1]).max():.1f} m")
    yy, xx = np.mgrid[0:PX, 0:PX].astype(np.float64) + 0.5
    ix, iy = xx / step, yy / step
    sx = xx + nd.map_coordinates(d[..., 0], [iy, ix], order=1)
    sy = yy + nd.map_coordinates(d[..., 1], [iy, ix], order=1)
    # Each colour-map pixel's place in the photo (the inverse affine).
    inv = np.linalg.inv(h)
    p = np.stack([sx.ravel(), sy.ravel(), np.ones(PX * PX)])
    q = inv @ p
    px, py = (q[0] / q[2]).reshape(PX, PX), (q[1] / q[2]).reshape(PX, PX)
    inside = (px >= 0) & (px <= photo.shape[1] - 1) & (py >= 0) & (py <= photo.shape[0] - 1)

    land = (np.abs(classes - (62, 92, 44)).sum(-1) < 6)
    near = nd.distance_transform_edt(~land)
    w = np.clip((REACH - near) / FEATHER, 0, 1) * inside
    # And away from the photo's own edge, by the same feather.
    w *= np.clip(nd.distance_transform_edt(inside) / 30.0, 0, 1)
    # The fit is solved on the 1 m grid; the picture is drawn at `--scale`
    # times that, each output pixel sampled from the photo itself (bicubic)
    # through the 1 m maps interpolated, never an enlargement of a 1 m image.
    n = PX * args.scale
    out = np.empty((n, n, 3), np.uint8)
    band = 512
    for r0 in range(0, n, band):
        yy, xx = np.mgrid[r0:r0 + band, 0:n].astype(np.float32)
        at_1m = [(yy + 0.5) / args.scale - 0.5, (xx + 0.5) / args.scale - 0.5]
        bx = nd.map_coordinates(px, at_1m, order=1, mode="nearest")
        by = nd.map_coordinates(py, at_1m, order=1, mode="nearest")
        bw = nd.map_coordinates(w, at_1m, order=1, mode="nearest")[..., None]
        pic = np.stack([nd.map_coordinates(photo[..., c], [by, bx], order=3, cval=0) for c in range(3)], -1)
        cls = np.stack([nd.map_coordinates(classes[..., c], at_1m, order=1, mode="nearest") for c in range(3)], -1)
        out[r0:r0 + band] = np.clip(pic * bw + cls * (1 - bw), 0, 255).round().astype(np.uint8)
    Image.fromarray(out).save(HERE / "colormap.png")
    print(f"wrote {HERE / 'colormap.png'}: {n} x {n} px, {WORLD_M / n:g} m a pixel")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
