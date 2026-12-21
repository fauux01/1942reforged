#!/usr/bin/env python3
"""Make Gavutu-Tanambogo's editable templates from public elevation data.

    python3 gavutu/make_templates.py --crop ~/Claude/Tanambogo-Gavutu/satellite_crop.webp

Run once. After that the two files it writes are the level's source and the
owner edits them by hand (features/gavutu-tanambogo):

- `gavutu/heightmap16.png`: 512 x 512, 16-bit grey, NORTH UP, 4 m a pixel,
  the engine's own height units: 0 = 0 m, 65535 = 153.6 m. Sea level is
  WATER_LEVEL (40 m, grey 17067). Pixel (col c, row r) is the lattice point at
  x = 4c m east of the west edge, 4r m south of the north edge.
- `gavutu/colormap_classes.png` (and `colormap.png` until the recon photo
  replaces it, `recon_colormap.py`): 2048 x 2048 RGB, NORTH UP, 1 m a pixel, flat class
  colours (land, beach, reef flat, shallows, deep). It covers the same 2048 m
  square, so 4 x 4 colour pixels sit on each heightmap pixel.
- `gavutu/georef.json`: where the square sits on the Earth, and how it was made.

Sources (all free, no account):
- Land: FABDEM V1-2 bare earth, tile S10E160 (1 arc-second, about 30 m;
  Copernicus with forests and buildings removed, CC BY-NC-SA 4.0), from the
  University of Bristol's data site; Copernicus GLO-30 DSM (public AWS bucket
  `copernicus-dem-30m`) registers the crop. Both fetched to ~/.cache.
- Reefs: no public bathymetry resolves them (GEBCO is 15 arc-seconds, about
  460 m), so the depths are classified from the owner's satellite crop's
  colours. The crop is used to align and classify only; none of its pixels
  are written out (it is Google imagery).
"""

from __future__ import annotations

import argparse
import json
import math
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as nd

HERE = Path(__file__).resolve().parent
DEM_URL = ("https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_S10_00_E160_00_DEM/"
           "Copernicus_DSM_COG_10_S10_00_E160_00_DEM.tif")
DEM_CACHE = Path.home() / ".cache" / "bfstats-gavutu" / "Copernicus_DSM_COG_10_S10_00_E160_00_DEM.tif"
DEM_LAT0, DEM_LON0, DEM_N = -9.0, 160.0, 3600      # tile's NW corner; 3600 px a degree

WORLD, DIM, COLOR_PX = 2048.0, 512, 2048
GUIDE_SCALE = 4      # the guides' pixels a metre: the colour map's 8192 px
SPACING = WORLD / DIM
HEIGHT_UNITS = 153.6
WATER_LEVEL = 40.0

# The land's heights: FABDEM, Copernicus with forests and buildings removed
# (bare earth, same 1 arc-second grid). Copernicus measures the treetops
# (Gavutu 46.4 m, Tanambogo 16.5 m); FABDEM's ground is 34.6 m and 11.1 m.
# The 1942 Marine maps' Hill 148 and Hill 121 (45.1 m, 36.9 m) are far above
# today's ground and are not used (2026-12-18): today first, 1942 as an edit.
# Each island's summit is held at its FABDEM cell maximum; set a value to
# override one (metres above the sea).
PEAKS = {"Gavutu": 34.6, "Tanambogo": 15.0}
# The shape is the treetop surface's (Copernicus), lowered to these peaks.
# FABDEM's forest removal moved Tanambogo's summit from the south-west, where
# the post-battle photo shows the hill, to an 11 m rise on the north shore over
# the RAAF quarters; its heights set the peaks, not the shape (2026-12-18).
# Tanambogo 15 m: its treetops (17 m) less a thin canopy on a coral hill.
SHAPE_FROM_TREETOPS = True
HILL_DOMES: dict = {}   # colour-map px centre, metres, radius: a hand-made hill (none)
FABDEM_URL = "https://data.bris.ac.uk/datasets/s5hqmjcdj8yo2ibzi9b4ew3sn/S10E160-N00E170_FABDEM_V1-2.zip"
FABDEM_TILE = "S10E160_FABDEM_V1-2.tif"
FABDEM_CACHE = Path.home() / ".cache" / "bfstats-gavutu" / "fabdem" / FABDEM_TILE

# The crop's metres a pixel, measured: Google Earth's ruler gives 1078.23 m
# from Tanambogo's north-west tip to Gavutu's south tip; the same two points
# are 887.6 crop pixels apart (located through the islands' centroids, the
# same imagery). The 1942 photo's scale bar then agrees within 0.5 %.
CROP_M_PER_PX = 1078.23 / 887.6
SHORE = 1.5          # m above sea at the top of the beach
BEACH_EDGE = 0.15    # m above sea at the waterline
HILL_FOOT = 0.35     # share of the DSM's rise that is flat shelf: the hill starts above it
HILL_POWER = 1.3     # the hill's profile above its foot (1 straight, >1 rounder top)
# Both left empty (2026-12-18): moving Tanambogo's hill 22 m south to clear the
# RAAF quarters was undone. The photo was off, not the hill: the owner's trace
# of the 1942 shore sat 27 m south of the terrain's (`recon_colormap.py`).
HILL_SHIFT_M: dict = {}                             # (east, north) metres, per island
FLATS: list = []                                    # colour-map px boxes kept at shelf height
FLAT_FEATHER_M = 12.0
MAX_LAND_SLOPE = 0.75   # rise over run on land, about 37 degrees ("precipitous")
HILL_RAMP_M = 25.0   # m inland over which the hills rise from the beach
BEACH_M = 15.0       # m inland over which the beach rises
SEABED_RUN = 8.0     # the seabed falls at most 1 m in this many off the shore
CAUSEWAY_TODAY = -1.0   # m: the sunken causeway's crown (estimate; raise for 1942)
CAUSEWAY_M = 12.0       # m: its crown's width
MAX_SEA_SLOPE = 0.6  # rise over run, anywhere under the water (about 31 degrees)
REEF_FLAT = -1.0     # m: the pale reef flat, wadeable, under water at mid-tide
NEAR_DEEP = -10.0    # m: the darkest water next to the reef
REEF_REACH = 450.0   # m off the islands' land past which the crop's colours are ignored
FAR_DEEP = -30.0     # m: open water 250 m and more off the reef

# Flat placeholder colours (the class map the owner paints over).
COLORS = {"land": (62, 92, 44), "beach": (196, 184, 140), "reef": (170, 190, 170),
          "shallow": (90, 150, 150), "deep": (40, 70, 90)}


def dem() -> np.ndarray:
    if not DEM_CACHE.exists():
        DEM_CACHE.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["curl", "-sSfo", str(DEM_CACHE), DEM_URL], check=True)
    return np.asarray(Image.open(DEM_CACHE), dtype=np.float64)


def bare_earth() -> np.ndarray:
    """FABDEM V1-2 (University of Bristol, CC BY-NC-SA 4.0), no account: a
    22 MB zip of 1-degree tiles, one of them read."""
    if not FABDEM_CACHE.exists():
        FABDEM_CACHE.parent.mkdir(parents=True, exist_ok=True)
        zip_path = FABDEM_CACHE.parent / "block.zip"
        subprocess.run(["curl", "-sSfLo", str(zip_path), FABDEM_URL], check=True)
        subprocess.run(["unzip", "-o", "-q", str(zip_path), FABDEM_TILE, "-d", str(FABDEM_CACHE.parent)], check=True)
    b = np.asarray(Image.open(FABDEM_CACHE), dtype=np.float64)
    assert b.shape == dem().shape, "FABDEM and Copernicus share the grid"
    return b


def land_mask(rgb: np.ndarray) -> np.ndarray:
    """The crop's forest: dark, saturated green. Label text over or beside it
    is land where the land closes round it."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    land = (g > r + 15) & (g > b + 8) & (r + g + b < 220)
    land = nd.binary_opening(land, iterations=2)
    land = nd.binary_closing(land, iterations=8)
    land |= text_mask(rgb) & nd.binary_closing(land, iterations=25)
    land = nd.binary_fill_holes(land)
    lab, n = nd.label(land)
    sizes = nd.sum(land, lab, range(1, n + 1))
    return np.isin(lab, 1 + np.nonzero(sizes > 300)[0])


def text_mask(rgb: np.ndarray) -> np.ndarray:
    """The map's white labels and their dark outline."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    grey = (np.abs(r - g) < 14) & (np.abs(g - b) < 14)
    return nd.binary_dilation(grey & (r > 105), iterations=3)


def components(mask: np.ndarray, n: int):
    lab, _ = nd.label(mask)
    sizes = np.bincount(lab.ravel())
    sizes[0] = 0
    keep = np.argsort(sizes)[::-1][:n]
    return lab, [(k, sizes[k], nd.center_of_mass(lab == k)) for k in keep]


def write_heightmap_shoreline(rel: np.ndarray, out: Path) -> None:
    """`guide_heightmap.png`: the heightmap in grey at the colour map's size
    (8192 px, north up), contrast stretched so it reads (sea floor black to
    0 m mid grey, land mid grey to white at the top), the shoreline in red."""
    big = COLOR_PX * GUIDE_SCALE
    r = nd.zoom(rel.astype(np.float32), big / DIM, order=3)
    grey = np.where(r > 0, 110 + 145 * np.clip(r / max(r.max(), 1), 0, 1),
                    100 * np.clip(1 + r / max(-r.min(), 1), 0, 1))
    img = np.repeat(grey.round().astype(np.uint8)[..., None], 3, -1)
    land = r > 0
    shore = nd.binary_dilation(land & ~nd.binary_erosion(land), iterations=2)
    img[shore] = (255, 0, 0)
    Image.fromarray(img).save(out / "guide_heightmap.png")


def write_guides(rel: np.ndarray, out: Path) -> None:
    """Two Photoshop guides in the colour map's frame (2048 px, 1 m, north up):
    `guide_relief.png`, the terrain shaded with the coastline and contours, and
    `guide_lines.png`, the same lines alone on transparency, to lay over the
    photo while warping it onto the terrain."""
    r = nd.zoom(rel, COLOR_PX / DIM, order=3)
    gy, gx = np.gradient(r)
    shade = np.clip(0.55 + (gx * -0.7 + gy * 0.7) / np.sqrt(1 + gx * gx + gy * gy) * 0.9, 0, 1)
    land = r > 0
    base = np.where(land[..., None], np.array([200, 190, 160]) * (0.35 + 0.65 * shade[..., None]),
                    np.array([40, 80, 110]) + np.array([90, 110, 90]) * np.clip(1 + r / 10, 0, 1)[..., None])
    lines = np.zeros((COLOR_PX, COLOR_PX, 4), np.uint8)
    g = np.zeros((COLOR_PX, COLOR_PX), bool)                  # a 100 m grid from the north-west corner
    g[::100, :] = g[:, ::100] = True
    lines[g] = (0, 200, 255, 90)
    for lv in range(5, 50, 5):                                 # contours every 5 m
        e = (r > lv) & ~nd.binary_erosion(r > lv)
        lines[e] = (255, 200, 0, 255) if lv % 10 else (255, 120, 0, 255)
    e = nd.binary_dilation(land & ~nd.binary_erosion(land), iterations=1)
    lines[e] = (255, 0, 0, 255)                                # the coastline (sea level)
    a = lines[..., 3:] / 255.0
    relief = base * (1 - a) + lines[..., :3] * a
    # At the colour map's own size (8192 px, `recon_colormap.py --scale 4`), so
    # the layers sit on it 1:1 in Photoshop.
    big = COLOR_PX * GUIDE_SCALE
    Image.fromarray(relief.round().astype(np.uint8)).resize((big, big), Image.BILINEAR).save(out / "guide_relief.png")
    Image.fromarray(lines, "RGBA").resize((big, big), Image.NEAREST).save(out / "guide_lines.png")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--crop", type=Path, required=True, help="the owner's satellite crop")
    ap.add_argument("--out", type=Path, default=HERE)
    args = ap.parse_args()

    rgb = np.asarray(Image.open(args.crop).convert("RGB"), dtype=np.float64)
    land_img = land_mask(rgb)
    z = dem()

    # -- registration: crop pixel -> metres, from the two big islands' centroids
    m_lat = 111_320.0 / DEM_N                                  # metres per DEM row
    lat_c = -9.115
    m_lon = 111_320.0 * math.cos(math.radians(lat_c)) / DEM_N  # metres per DEM column
    win = (slice(380, 440), slice(645, 700))
    _, dem_c = components(z[win] > 2.5, 2)
    # DEM centroids in metres (east, north) from the tile's NW corner.
    dem_pts = {}
    for _, size, (cy, cx) in dem_c:
        name = "Gavutu" if size > 90 else "Tanambogo"
        dem_pts[name] = np.array([(cx + win[1].start) * m_lon, -(cy + win[0].start) * m_lat])
    # The two big components: Tanambogo (north) and Gavutu, each with its
    # half of the causeway.
    lab, comps = components(land_img, 2)
    (k1, _, c1), (k2, _, c2) = comps
    tan_k, gav_k = (k1, k2) if c1[0] < c2[0] else (k2, k1)
    img_pts = {}
    for name, k in (("Tanambogo", tan_k), ("Gavutu", gav_k)):
        cy, cx = nd.center_of_mass(lab == k)
        img_pts[name] = np.array([cx, cy])
    # Similarity transform (no rotation expected; it is measured, not assumed).
    a_img = img_pts["Gavutu"] - img_pts["Tanambogo"]
    a_dem = dem_pts["Gavutu"] - dem_pts["Tanambogo"]
    a_img_m = np.array([a_img[0], -a_img[1]])            # image y runs south
    scale = np.linalg.norm(a_dem) / np.linalg.norm(a_img_m)
    rot = math.degrees(math.atan2(a_dem[1], a_dem[0]) - math.atan2(a_img_m[1], a_img_m[0]))
    print(f"crop scale from the DEM {scale:.3f} m/px, rotation {rot:+.1f} deg (expect ~0)")
    if abs(rot) > 6:
        raise SystemExit("rotation too large: the land mask is wrong")
    # The scale itself from Google Earth's own ruler, which is orthorectified:
    # the DEM's 30 m cells spread the islands' centroids 5 % apart.
    scale = CROP_M_PER_PX
    print(f"crop scale used {scale:.4f} m/px (Google Earth measurement)")

    def img_to_dem_m(px, py):
        mid_img = (img_pts["Gavutu"] + img_pts["Tanambogo"]) / 2
        mid_dem = (dem_pts["Gavutu"] + dem_pts["Tanambogo"]) / 2
        return mid_dem[0] + (px - mid_img[0]) * scale, mid_dem[1] - (py - mid_img[1]) * scale

    # The world square: the crop's centre at the world's centre.
    h_img, w_img = land_img.shape
    cx_m, cy_m = img_to_dem_m(w_img / 2, h_img / 2)
    west, north = cx_m - WORLD / 2, cy_m + WORLD / 2          # world (0, north edge) in DEM metres

    # -- the classes on the 1 m colour grid, north up
    e = west + np.arange(COLOR_PX) + 0.5
    n = north - (np.arange(COLOR_PX) + 0.5)
    mid_img = (img_pts["Gavutu"] + img_pts["Tanambogo"]) / 2
    mid_dem = (dem_pts["Gavutu"] + dem_pts["Tanambogo"]) / 2
    px = mid_img[0] + (e[None, :] - mid_dem[0]) / scale
    py = mid_img[1] - (n[:, None] - mid_dem[1]) / scale
    px, py = np.broadcast_to(px, (COLOR_PX, COLOR_PX)), np.broadcast_to(py, (COLOR_PX, COLOR_PX))
    inside = (px >= 0) & (px <= w_img - 1) & (py >= 0) & (py <= h_img - 1)
    land = nd.map_coordinates(land_img.astype(float), [py, px], order=1, cval=0) > 0.5
    # The three islands only (Ghaome lies 300 m north-east of the causeway).
    lab_w, _ = nd.label(land)
    keep = set()
    for k in range(1, lab_w.max() + 1):
        cy, cx = nd.center_of_mass(lab_w == k)
        if np.hypot(cx - COLOR_PX / 2, cy - COLOR_PX / 2) < 700:
            keep.add(k)
    land = np.isin(lab_w, list(keep))
    # Water: how pale it is (green channel), the labels painted out by their surroundings.
    text = text_mask(rgb) & ~land_img
    g = rgb[..., 1].copy()
    idx = nd.distance_transform_edt(text, return_distances=False, return_indices=True)
    g = g[tuple(idx)]
    g = nd.gaussian_filter(g, 2)
    green = nd.map_coordinates(g, [py, px], order=1, cval=80)
    green[~inside] = 80
    pale = np.clip((green - 100) / 50, 0, 1)                   # 0 deep .. 1 reef flat / sand
    # Only these three islands' reefs: the crop's corners hold the
    # neighbouring Florida Islands' reef edges, left out of the level.
    near = nd.distance_transform_edt(~land)                    # metres (1 m pixels)
    pale *= np.clip((REEF_REACH - near) / 100, 0, 1)
    reefish = pale > 0.35
    off_reef = nd.distance_transform_edt(~(reefish | land))    # metres to the nearest reef or land
    depth = NEAR_DEEP + (REEF_FLAT - NEAR_DEEP) * pale ** 0.7
    depth = np.where(pale < 0.05, NEAR_DEEP + (FAR_DEEP - NEAR_DEEP) * np.clip(off_reef / 250, 0, 1), depth)
    depth = nd.gaussian_filter(depth, 3)

    # -- land: the bare earth, bicubic, each island held to its summit
    ground = z if SHAPE_FROM_TREETOPS else bare_earth()
    def dem_at(em, nm):
        return nd.map_coordinates(ground, [-nm / m_lat, em / m_lon], order=3, mode="nearest")
    hx = west + np.arange(DIM) * SPACING
    hz = north - np.arange(DIM) * SPACING
    E, N = np.meshgrid(hx, hz)
    dsm = np.maximum(dem_at(E, N), 0)
    dsm = nd.gaussian_filter(dsm, 1.0)
    # The coastline as a signed distance, metres: + inland, - out to sea,
    # from the 1 m land mask, read at the lattice points.
    inland1 = nd.distance_transform_edt(land) - 0.5
    seaward1 = nd.distance_transform_edt(~land) - 0.5
    s = np.where(land, inland1, -seaward1)[::4, ::4]
    land4 = s > 0
    # The hills rise from the beach's top over HILL_RAMP_M, smoothed, so a hill
    # scaled to its 1942 height (Tanambogo x 2.3) is no cliff above the sand.
    ramp = np.clip(s / HILL_RAMP_M, 0, 1)
    ramp = ramp * ramp * (3 - 2 * ramp)
    bump = nd.gaussian_filter(np.maximum(dsm - SHORE, 0) * ramp, 2.5) * (s > 0)
    # Which island each land sample belongs to: the nearer DEM centroid.
    island = np.where(np.hypot(E - dem_pts["Gavutu"][0], N - dem_pts["Gavutu"][1])
                      < np.hypot(E - dem_pts["Tanambogo"][0], N - dem_pts["Tanambogo"][1]), "Gavutu", "Tanambogo")
    # Ghaome (north-east, a 2-3 m DSM trace) keeps the DSM as it is.
    gh_e, gh_n = 679.4 * m_lon, -394.3 * m_lat
    ghaome = np.hypot(E - gh_e, N - gh_n) < 120
    report = {}
    for name, peak in PEAKS.items():
        sel = land4 & (island == name) & ~ghaome
        top = bump[sel].max()
        k = (peak - SHORE) / top
        # "A small, flat affair dominated by a low, precipitous central hill
        # of coral" (Zimmerman, 1949): the DSM's 30 m cells smear that into
        # a cone reaching the shore, so the low ground is pressed flat (the
        # shelf) and the hill rises steeply from it where the DSM puts it. Checked
        # against the 1942 photo: Tanambogo's RAAF quarters stand on the flat
        # by the north shore.
        u = np.clip((bump[sel] / top - HILL_FOOT) / (1 - HILL_FOOT), 0, 1)
        hill = np.zeros_like(bump)
        hill[sel] = (peak - SHORE) * u ** HILL_POWER
        # Where the DSM's 30 m cells put the hill is the weakest fact here:
        # a hill the photos place elsewhere is moved (whole lattice samples).
        de, dn = HILL_SHIFT_M.get(name, (0, 0))
        hill = np.roll(hill, (int(round(-dn / SPACING)), int(round(de / SPACING))), axis=(0, 1))
        bump[sel] = (nd.gaussian_filter(hill, 1.0) * ramp)[sel]     # back off the shores it was moved towards
        if name in HILL_DOMES:
            (cx, cy), top_m, radius = HILL_DOMES[name]
            r = np.hypot(E - (west + cx), N - (north - cy)) / radius
            dome = (top_m - SHORE) * np.clip(1 - r * r, 0, 1) ** 2
            bump[sel] = (dome * ramp)[sel]
        report[name] = {"dsmPeak": round(float(dsm[sel].max()), 1), "peakUsed": round(peak, 1),
                        "scale": round(float(k), 2)}
    # Ground the 1942 photos show flat: the hill pressed down to the shelf
    # there, fading back over FLAT_FEATHER_M.
    flat = np.zeros((COLOR_PX, COLOR_PX), bool)
    for x0, y0, x1, y1 in FLATS:
        flat[y0:y1, x0:x1] = True
    keep = np.clip(nd.distance_transform_edt(~flat) / FLAT_FEATHER_M, 0, 1)[::4, ::4]
    bump *= keep * keep * (3 - 2 * keep)
    # No land slope over MAX_LAND_SLOPE: the hill is lowered (never the shelf
    # raised) where it meets the flats or the shore faster than that.
    cross = np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]], bool)
    for _ in range(40):
        bump = np.minimum(bump, nd.grey_erosion(bump, footprint=cross) + SPACING * MAX_LAND_SLOPE)
    for name, peak in PEAKS.items():                # back to the summit, exactly
        sel = land4 & (island == name) & ~ghaome
        bump[sel] *= (peak - SHORE) / bump[sel].max()
    # The beach: sand from the waterline rising to SHORE over BEACH_M inland,
    # the seabed falling at most 1 in SEABED_RUN out from it, so a swimmer can
    # always walk out (2026-12-18: the first cut put land 1 m up and the sea
    # 10 m down one 4 m step apart, cliffs no one could climb).
    t = np.clip(s / BEACH_M, 0, 1)
    beach = BEACH_EDGE + (SHORE - BEACH_EDGE) * t * t * (3 - 2 * t)
    sea = np.maximum(nd.zoom(depth, DIM / COLOR_PX, order=1), np.minimum(s / SEABED_RUN, -0.05))
    rel = np.where(land4, beach + bump, sea)
    # The causeway as it is today: broken and under water, a line of rubble
    # from Tanambogo's tail to Gavutu's north point. Colour gives no depth
    # (the rubble reads dark, as deep water would), so its crown sits at
    # CAUSEWAY_TODAY, an estimate. For 1942 raise it above the sea.
    lab4, _ = nd.label(land4)
    near_t = lab4 == lab4[np.unravel_index(np.argmin(np.where(island == "Tanambogo", -bump, 0)), bump.shape)]
    near_g = lab4 == lab4[np.unravel_index(np.argmin(np.where(island == "Gavutu", -bump, 0)), bump.shape)]
    pt, pg = np.argwhere(near_t), np.argwhere(near_g)
    d2 = ((pt[:, None, :] - pg[None, :, :]) ** 2).sum(-1)
    i, j = np.unravel_index(d2.argmin(), d2.shape)
    a, b = pt[i].astype(float), pg[j].astype(float)
    rr, cc = np.mgrid[:DIM, :DIM]
    t = np.clip(((rr - a[0]) * (b[0] - a[0]) + (cc - a[1]) * (b[1] - a[1])) / ((b - a) ** 2).sum(), 0, 1)
    off = np.hypot(rr - a[0] - t * (b[0] - a[0]), cc - a[1] - t * (b[1] - a[1])) * SPACING
    crown = CAUSEWAY_TODAY - np.clip(off - CAUSEWAY_M / 2, 0, None) * MAX_SEA_SLOPE
    rel = np.where(~land4, np.maximum(rel, crown), rel)
    print(f"causeway: {np.hypot(*(b - a)) * SPACING:.0f} m under water, crown {CAUSEWAY_TODAY} m")
    # Under the water no slope steeper than MAX_SEA_SLOPE: a reef's edge
    # becomes a steep bank, not a wall (the water's shore shading reads it).
    for _ in range(12):
        lifted = nd.grey_erosion(-rel, size=(3, 3))
        rel = np.where(rel < 0, np.maximum(rel, -lifted - SPACING * MAX_SEA_SLOPE), rel)
    heights = np.clip(WATER_LEVEL + rel, 0, HEIGHT_UNITS)
    raw = np.round(heights / HEIGHT_UNITS * 65535).astype(np.uint16)
    args.out.mkdir(parents=True, exist_ok=True)
    Image.fromarray(raw).save(args.out / "heightmap16.png")
    assert np.array_equal(np.asarray(Image.open(args.out / "heightmap16.png")), raw)

    # -- the colour template: flat classes
    rel1 = nd.zoom(rel, COLOR_PX / DIM, order=1)
    col = np.empty((COLOR_PX, COLOR_PX, 3), np.uint8)
    col[:] = COLORS["deep"]
    col[rel1 > -4] = COLORS["shallow"]
    col[rel1 > -1.2] = COLORS["reef"]
    col[(rel1 > -0.2) | (nd.binary_dilation(land, iterations=3) & ~land)] = COLORS["beach"]
    col[land] = COLORS["land"]
    Image.fromarray(col).save(args.out / "colormap_classes.png")
    write_guides(rel, args.out)
    write_heightmap_shoreline(rel, args.out)
    # The bake reads colormap.png: the recon photo once `recon_colormap.py`
    # has warped it in, these flat classes until then.
    if not (args.out / "colormap.png").exists():
        Image.fromarray(col).save(args.out / "colormap.png")

    def lat_lon(em, nm):
        return round(DEM_LAT0 + nm / m_lat / DEM_N, 6), round(DEM_LON0 + em / m_lon / DEM_N, 6)
    meta = {
        "world": WORLD, "heightmap": {"file": "heightmap16.png", "pixels": DIM, "metresPerPixel": SPACING,
                                      "heightUnits": HEIGHT_UNITS, "northUp": True},
        "colormap": {"file": "colormap.png", "pixels": COLOR_PX, "metresPerPixel": WORLD / COLOR_PX,
                     "northUp": True, "classes": COLORS},
        "waterLevel": WATER_LEVEL, "corners": {"nw": lat_lon(west, north), "se": lat_lon(west + WORLD, north - WORLD)},
        "cropRegistration": {"metresPerPixel": round(scale, 4), "rotationDeg": round(rot, 2)},
        "islands": report,
        "sources": {"land": "FABDEM V1-2 bare earth (S10E160, Univ. of Bristol, CC BY-NC-SA 4.0) on Copernicus GLO-30 (ESA / Airbus); Copernicus also registers the crop",
                    "reefs": "classified from a satellite crop's colours; not measured"},
    }
    (args.out / "georef.json").write_text(json.dumps(meta, indent=1) + "\n")
    print(json.dumps(meta, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
