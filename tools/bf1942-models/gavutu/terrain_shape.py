"""Gavutu-Tanambogo's hills made hills (2026-12-19): the ground at 2 m, cliffs, rain, and the trails up.

The owner's heightmap (`heightmap16.png`, 4 m a pixel) came from 30 m elevation data, so the hills were smooth
grass mounds: Hill 148 a 34.6 m blob with no face steeper than 43 degrees. The 1942 photos show a steep hill with
rock faces, its summit bare and built on; 148 ft is 45 m. This module takes the owner's map as the ground's large
shape and adds what 30 m data cannot hold, at the bake, deterministically (every bake gives the same ground):

1. `upsample`: the 512 x 4 m lattice to 1024 x 2 m (a cubic through the samples).
2. `shape_hills`: each hill in `HILLS` raised to its height along a profile steeper toward the top, and, in the
   sectors that have them, cut into cliff bands: the height warped by noise and terraced, each band a bench and a
   near-vertical riser (limestone weathers in beds; Gavutu's and Tanambogo's caves are in it).
3. `erode`: rain. Droplets run downhill from random points on the hills (H. Beyer's particle erosion, 2015, as in
   most terrain tools): they pick up soil where they speed up and drop it where they slow down, cutting gullies
   down the faces, rounding the bench edges, and spreading fans at the foot. Compiled with numba.
4. `roughen`: small ridged noise on the slopes, the scree and boulder scale the 2 m grid can hold.
5. `trail`: a path up the hill, found by a search whose cost climbs with the grade (so it switchbacks up a
   steep face, as men cut them) and avoids the cliff bands, then cut into the slope: flat across, a gentle grade
   along, a bank on the uphill side.

Everything stays off the lowland (under each hill's `keep` height) and off the sea, so the shore, the roads, the
causeway and every structure's ground are the owner's map as before.
"""

from __future__ import annotations

import heapq
import math

import numpy as np
from numba import njit
from scipy import ndimage

SP = 2.0                     # m, the fine lattice
WORLD = 2048.0

# Hills in colour-map metres (x east, row south). `peak` the summit over the sea after shaping; `keep` the height
# over the sea under which nothing changes; `reach` how far from the summit the hill is shaped; `cliffs` the
# compass bearings (from the summit) of the rock faces, their half width in degrees, and how hard (0..1).
HILLS = [
    {"name": "Hill 148", "x": 1072, "row": 1288, "peak": 45.0, "keep": 5.0, "reach": 190.0,
     "cliffs": [(295.0, 60.0, 1.0), (15.0, 40.0, 0.9), (210.0, 45.0, 1.0), (115.0, 25.0, 0.6)],
     "risers": [(0.34, 0.19), (0.74, 0.17)]},
    {"name": "Tanambogo", "x": 616, "row": 588, "peak": 19.0, "keep": 2.5, "reach": 130.0,
     "cliffs": [(265.0, 60.0, 1.0), (345.0, 40.0, 0.9), (130.0, 45.0, 0.9)],
     "risers": [(0.52, 0.30)]},
]
TRAIL_GRADE = 0.30           # rise over run the trails keep under (17 degrees)
TRAIL_WIDTH = 2.6            # m, flat across


def ix_of(x: float) -> float:
    return x / SP


def iz_of(row: float) -> float:
    return (WORLD - row) / SP


def upsample(h: np.ndarray, factor: int = 2) -> np.ndarray:
    """The lattice at `factor` times the samples: sample k of the new one is k / factor of the old."""
    n = h.shape[0] * factor
    k = np.arange(n) / factor
    J, I = np.meshgrid(k, k, indexing="ij")
    return ndimage.map_coordinates(h, [J, I], order=3, mode="nearest")


def value_noise(shape, cell: float, seed: int) -> np.ndarray:
    """Smooth noise in [-1, 1], features `cell` samples across."""
    rng = np.random.default_rng(seed)
    gy, gx = int(shape[0] / cell) + 3, int(shape[1] / cell) + 3
    g = rng.uniform(-1, 1, (gy, gx))
    J, I = np.mgrid[0:shape[0], 0:shape[1]] / cell
    return ndimage.map_coordinates(g, [J + 1, I + 1], order=3, mode="wrap")


def fbm(shape, cell: float, seed: int, octaves: int = 4, ridged: bool = False) -> np.ndarray:
    out, amp, tot = np.zeros(shape), 1.0, 0.0
    for o in range(octaves):
        n = value_noise(shape, cell / 2 ** o, seed + 17 * o)
        out += amp * ((1 - np.abs(n)) * 2 - 1 if ridged else n)
        tot += amp
        amp *= 0.5
    return out / tot


def _window(h, hill, pad=8.0):
    """The hill's box on the lattice: (slice z, slice x), and the summit's sample."""
    cz, cx = iz_of(hill["row"]), ix_of(hill["x"])
    r = (hill["reach"] + pad) / SP
    j0, j1 = max(0, int(cz - r)), min(h.shape[0], int(cz + r) + 1)
    i0, i1 = max(0, int(cx - r)), min(h.shape[1], int(cx + r) + 1)
    return (slice(j0, j1), slice(i0, i1)), (cz - j0, cx - i0)


def cliff_weight(J, I, cz, cx, cliffs) -> np.ndarray:
    """0..1: how much of a cliff each sample's bearing from the summit has."""
    bearing = np.degrees(np.arctan2(I - cx, J - cz)) % 360.0      # J runs north (engine z up), I east
    w = np.zeros(J.shape)
    for b, half, k in cliffs:
        d = np.abs((bearing - b + 180.0) % 360.0 - 180.0)
        w = np.maximum(w, k * np.clip(1.0 - (d / half) ** 2, 0.0, 1.0))
    return w


def riser(t: np.ndarray, at: np.ndarray, half: float, face: float = 0.1) -> np.ndarray:
    """One cliff in a hill's 0..1 height `t`: the band `at` +- `half` squeezed into a short steep face, with a
    gentler run below (its foot) and above (its brow), the band's two ends unmoved. `face` is the share of the
    band's run the face takes."""
    u = np.clip((t - (at - half)) / (2 * half), 0.0, 1.0)
    lo, hi = 0.5 - face / 2, 0.5 + face / 2
    g = np.interp(u, [0.0, lo, hi, 1.0], [0.0, 0.3 * lo, 1.0 - 0.3 * (1 - hi), 1.0])
    inside = (t > at - half) & (t < at + half)
    return np.where(inside, at - half + 2 * half * g, t)


def _hill_frame(h, hill, water):
    """The hill's window, its 0..1 height there (from `keep` to `peak`), and how far each sample is in it (0..1)."""
    (sz, sx), (cz, cx) = _window(h, hill)
    H = h[sz, sx]
    J, I = np.mgrid[0:H.shape[0], 0:H.shape[1]].astype(float)
    dist = np.hypot(J - cz, I - cx) * SP
    a = H - water
    near = np.clip((hill["reach"] - dist) / 40.0, 0.0, 1.0)        # fades out toward the reach
    on = np.clip((a - hill["keep"]) / 4.0, 0, 1) * near
    return (sz, sx), (cz, cx), (J, I), H, a, on


def shape_hills(h: np.ndarray, water: float) -> tuple[np.ndarray, np.ndarray]:
    """Each hill raised to its peak along a steeper profile. Returns the ground and a 0..1 map of the hills (for
    the erosion, the roughening and the rock colour)."""
    h = h.copy()
    hills = np.zeros(h.shape)
    for hill in HILLS:
        (sz, sx), (cz, cx), _, H, a, on = _hill_frame(h, hill, water)
        top = float(a[int(round(cz)) - 3:int(round(cz)) + 4, int(round(cx)) - 3:int(round(cx)) + 4].max())
        keep = hill["keep"]
        t = np.clip((a - keep) / (top - keep), 0.0, 1.0)
        # its slope at the foot that of the owner's ground (no shelf where it starts), 2-3 times steeper at the
        # crown, and the summit at `peak`
        slope0 = (top - keep) / (hill["peak"] - keep)
        prof = slope0 * t + (1 - slope0) * t ** 4
        shaped = water + keep + (hill["peak"] - keep) * prof
        h[sz, sx] = H + on * (shaped - H)
        hills[sz, sx] = np.maximum(hills[sz, sx], on)
    return h, hills


def cut_cliffs(h: np.ndarray, water: float, seed: int = 148) -> np.ndarray:
    """The rock faces, after the rain (fresh limestone stands, the soil between is washed): in each cliff sector one
    or two faces, each the hill's height between two contours squeezed into a few metres of run, the contour it
    sits at wandering with noise so a face is not a ring, and broken along its length."""
    h = h.copy()
    for k, hill in enumerate(HILLS):
        (sz, sx), (cz, cx), (J, I), H, a, on = _hill_frame(h, hill, water)
        keep, span = hill["keep"], hill["peak"] - hill["keep"]
        t = np.clip((a - keep) / span, 0.0, 1.0)
        w = cliff_weight(J, I, cz, cx, hill["cliffs"]) * on
        w *= np.clip((value_noise(H.shape, 18.0, seed + k) + 0.55) / 0.35, 0, 1)    # broken into faces
        tc = t.copy()
        for r, (at, half) in enumerate(hill.get("risers", [(0.42, 0.14), (0.74, 0.11)])):
            tc = riser(tc, at + 0.07 * value_noise(H.shape, 22.0, seed + 31 * k + r), half)
        h[sz, sx] = H + w * (tc - t) * span
    return h


@njit(cache=True)
def _erode(H, spawn_j, spawn_i, n, seed, radius, inertia, capacity, min_slope, erode_s, deposit_s, evaporate,
           gravity, max_steps, keep):
    np.random.seed(seed)
    ny, nx = H.shape
    # the brush: every sample within `radius`, weighted by how near
    offs = []
    for dj in range(-radius, radius + 1):
        for di in range(-radius, radius + 1):
            d = math.sqrt(dj * dj + di * di)
            if d <= radius:
                offs.append((dj, di, radius - d))
    m = len(offs)
    bj = np.empty(m, np.int64)
    bi = np.empty(m, np.int64)
    bw = np.empty(m)
    tot = 0.0
    for k in range(m):
        bj[k], bi[k], bw[k] = offs[k][0], offs[k][1], offs[k][2]
        tot += offs[k][2]
    bw /= tot
    for _ in range(n):
        k = np.random.randint(0, len(spawn_j))
        y = spawn_j[k] + np.random.random()
        x = spawn_i[k] + np.random.random()
        dx, dy, speed, water, sed = 0.0, 0.0, 1.0, 1.0, 0.0
        for step in range(max_steps):
            j0, i0 = int(y), int(x)
            if j0 < 1 or i0 < 1 or j0 >= ny - 2 or i0 >= nx - 2:
                break
            v, u = y - j0, x - i0
            h00, h01, h10, h11 = H[j0, i0], H[j0, i0 + 1], H[j0 + 1, i0], H[j0 + 1, i0 + 1]
            gx = (h01 - h00) * (1 - v) + (h11 - h10) * v
            gy = (h10 - h00) * (1 - u) + (h11 - h01) * u
            h0 = h00 * (1 - u) * (1 - v) + h01 * u * (1 - v) + h10 * (1 - u) * v + h11 * u * v
            dx = dx * inertia - gx * (1 - inertia)
            dy = dy * inertia - gy * (1 - inertia)
            L = math.sqrt(dx * dx + dy * dy)
            if L < 1e-9:
                break
            dx /= L
            dy /= L
            x += dx
            y += dy
            j1, i1 = int(y), int(x)
            if j1 < 1 or i1 < 1 or j1 >= ny - 2 or i1 >= nx - 2:
                break
            v1, u1 = y - j1, x - i1
            h1 = (H[j1, i1] * (1 - u1) * (1 - v1) + H[j1, i1 + 1] * u1 * (1 - v1)
                  + H[j1 + 1, i1] * (1 - u1) * v1 + H[j1 + 1, i1 + 1] * u1 * v1)
            dh = h1 - h0
            cap = max(-dh * speed * water * capacity, min_slope)
            if sed > cap or dh > 0:
                amt = min(dh, sed) if dh > 0 else (sed - cap) * deposit_s
                sed -= amt
                H[j0, i0] += amt * (1 - u) * (1 - v)
                H[j0, i0 + 1] += amt * u * (1 - v)
                H[j0 + 1, i0] += amt * (1 - u) * v
                H[j0 + 1, i0 + 1] += amt * u * v
            else:
                amt = min((cap - sed) * erode_s, -dh)
                for q in range(m):
                    jj, ii = j0 + bj[q], i0 + bi[q]
                    if jj < 0 or ii < 0 or jj >= ny or ii >= nx:
                        continue
                    if H[jj, ii] <= keep[jj, ii]:
                        continue
                    d = min(amt * bw[q], H[jj, ii] - keep[jj, ii])
                    H[jj, ii] -= d
                    sed += d
            speed = math.sqrt(max(0.0, speed * speed + dh * gravity))
            water *= 1 - evaporate
            if water < 0.01:
                break
    return H


def erode(h: np.ndarray, hills: np.ndarray, water: float, droplets: int = 80_000, seed: int = 1942,
          floor: np.ndarray | None = None, vs: float = 0.005) -> np.ndarray:
    """Rain on the hills. The droplet law is tuned for gentle unit slopes (a few thousandths a step), so heights
    are worked at `vs` per metre: a 2 m step down a 30 degree face is then 0.006. The capacity
    (0.5) is a tenth of the usual: the usual takes metres off every slope (sheet wash), this cuts gullies. Nothing is cut below `floor`."""
    if floor is None:
        floor = keep_floor(h, water)
    keep = np.where(hills > 0.05, np.minimum(floor, h), h) * vs        # off the hills: never lowered
    jj, ii = np.nonzero((hills > 0.3) & (h > water + 3.0))
    out = _erode(h * vs, jj.astype(np.int64), ii.astype(np.int64), droplets, seed, 2, 0.05, 0.5, 0.0005, 0.3,
                 0.3, 0.01, 4.0, 120, keep)
    out /= vs
    # cut only on the hills; the fans they shed kept for 24 m round their foot, never into the sea
    foot = np.clip(ndimage.gaussian_filter(ndimage.maximum_filter(hills, size=int(24 / SP)), 4.0) * 1.5, 0, 1)
    d = out - h
    d = np.where(d < 0, d * np.clip(hills, 0, 1), d * foot * (h > water + 1.0))
    return h + d


def keep_floor(h: np.ndarray, water: float, depth: float = 4.5) -> np.ndarray:
    """How low the rain may cut: `depth` m into the shaped hill, and never to the sea."""
    return np.maximum(h - depth, water + 0.6)


def roughen(h: np.ndarray, hills: np.ndarray, water: float, seed: int = 41) -> np.ndarray:
    """Scree and outcrops on the slopes: ridged noise, more where it is steep, none on the flat or the lowland."""
    gz, gx = np.gradient(h, SP)
    slope = np.hypot(gx, gz)
    amp = np.clip((slope - 0.2) / 0.6, 0, 1) * 0.6 + 0.2
    n = fbm(h.shape, 6.0, seed, 3, ridged=True)
    return h + hills * amp * n * (h > water + 1.0)


@njit(cache=True)
def _route(H, cost_extra, j0, i0, j1, i1, grade, sp):
    ny, nx = H.shape
    INF = 1e30
    dist = np.full((ny, nx), INF)
    prev = np.full((ny, nx), -1, np.int64)
    dist[j0, i0] = 0.0
    heap = [(0.0, j0 * nx + i0)]
    dj = np.array([-1, -1, -1, 0, 0, 1, 1, 1, -2, -2, -1, -1, 1, 1, 2, 2])
    di = np.array([-1, 0, 1, -1, 1, -1, 0, 1, -1, 1, -2, 2, -2, 2, -1, 1])
    target = j1 * nx + i1
    while heap:
        d, k = heapq.heappop(heap)
        if k == target:
            break
        j, i = k // nx, k % nx
        if d > dist[j, i]:
            continue
        for q in range(16):
            a, b = j + dj[q], i + di[q]
            if a < 0 or b < 0 or a >= ny or b >= nx:
                continue
            run = math.sqrt(float(dj[q] * dj[q] + di[q] * di[q])) * sp
            g = abs(H[a, b] - H[j, i]) / run
            over = max(0.0, g - grade)
            c = run * (1.0 + 60.0 * over * over + 400.0 * max(0.0, g - grade - 0.25)) + run * cost_extra[a, b]
            nd = d + c
            if nd < dist[a, b]:
                dist[a, b] = nd
                prev[a, b] = k
                heapq.heappush(heap, (nd, a * nx + b))
    path = []
    k = target
    while k >= 0:
        path.append(k)
        if k == j0 * nx + i0:
            break
        k = prev[k // nx, k % nx]
    return path


def route(h: np.ndarray, start, end, avoid: np.ndarray | None = None, margin: float = 60.0) -> np.ndarray:
    """A walkable line from `start` to `end` (colour-map x, row): the least-cost path, where cost grows with the
    grade past TRAIL_GRADE (so it zigzags up a steep face), plus `avoid` (0..1, e.g. cliffs). Colour-map points."""
    (x0, r0), (x1, r1) = start, end
    xs, rs = (min(x0, x1) - margin, max(x0, x1) + margin), (min(r0, r1) - margin, max(r0, r1) + margin)
    i0, i1 = int(max(0, ix_of(xs[0]))), int(min(h.shape[1] - 1, ix_of(xs[1])))
    j0, j1 = int(max(0, iz_of(rs[1]))), int(min(h.shape[0] - 1, iz_of(rs[0])))
    H = h[j0:j1 + 1, i0:i1 + 1]
    extra = np.zeros(H.shape) if avoid is None else 30.0 * avoid[j0:j1 + 1, i0:i1 + 1]
    a = (int(round(iz_of(r0))) - j0, int(round(ix_of(x0))) - i0)
    b = (int(round(iz_of(r1))) - j0, int(round(ix_of(x1))) - i0)
    ks = _route(H, extra, a[0], a[1], b[0], b[1], TRAIL_GRADE, SP)
    nx = H.shape[1]
    pts = np.array([((k % nx + i0) * SP, WORLD - (k // nx + j0) * SP) for k in reversed(ks)], float)
    for _ in range(3):                                            # corner cutting, ends kept
        a_, b_ = pts[:-1], pts[1:]
        mid = np.stack([0.75 * a_ + 0.25 * b_, 0.25 * a_ + 0.75 * b_], 1).reshape(-1, 2)
        pts = np.concatenate([pts[:1], mid[1:-1], pts[-1:]])
    return pts


def sample(h: np.ndarray, x, row) -> np.ndarray:
    return ndimage.map_coordinates(h, [np.asarray(iz_of(np.asarray(row, float))), np.asarray(ix_of(np.asarray(x, float)))],
                                   order=1, mode="nearest")


def trail(h: np.ndarray, pts: np.ndarray, width: float = TRAIL_WIDTH, bank: float = 3.0) -> np.ndarray:
    """Cut the path `pts` (colour-map metres) into the ground: its profile the ground's along it, smoothed and
    held under TRAIL_GRADE, flat across `width`, blended to the slope over `bank` metres either side."""
    seg = np.hypot(*np.diff(pts, axis=0).T)
    s = np.concatenate([[0], np.cumsum(seg)])
    n = max(2, int(s[-1] / 0.5))
    S = np.linspace(0, s[-1], n)
    P = np.stack([np.interp(S, s, pts[:, 0]), np.interp(S, s, pts[:, 1])], -1)
    prof = ndimage.gaussian_filter1d(sample(h, P[:, 0], P[:, 1]), 6.0, mode="nearest")
    step = S[1] - S[0]
    for _ in range(4):                                            # the grade held both ways
        for k in range(1, n):
            prof[k] = min(max(prof[k], prof[k - 1] - TRAIL_GRADE * step), prof[k - 1] + TRAIL_GRADE * step)
        for k in range(n - 2, -1, -1):
            prof[k] = min(max(prof[k], prof[k + 1] - TRAIL_GRADE * step), prof[k + 1] + TRAIL_GRADE * step)
    h = h.copy()
    reach = width / 2 + bank
    lo, hi = P.min(axis=0) - reach - 2, P.max(axis=0) + reach + 2
    i0, i1 = int(max(0, ix_of(lo[0]))), int(min(h.shape[1] - 1, ix_of(hi[0]) + 1))
    j0, j1 = int(max(0, iz_of(hi[1]))), int(min(h.shape[0] - 1, iz_of(lo[1]) + 1))
    J, I = np.mgrid[j0:j1 + 1, i0:i1 + 1]
    X, R = I * SP, WORLD - J * SP
    best = np.full(X.shape, np.inf)
    target = np.zeros(X.shape)
    for k in range(0, n, 2):                                      # nearest path point (every metre)
        d = np.hypot(X - P[k, 0], R - P[k, 1])
        m = d < best
        best[m], target[m] = d[m], prof[k]
    w = np.clip((reach - best) / bank, 0, 1)
    w = w * w * (3 - 2 * w)
    win = h[j0:j1 + 1, i0:i1 + 1]
    h[j0:j1 + 1, i0:i1 + 1] = win + w * (target - win)
    return h


def slope_deg(h: np.ndarray) -> np.ndarray:
    gz, gx = np.gradient(h, SP)
    return np.degrees(np.arctan(np.hypot(gx, gz)))


def rock_amount(h: np.ndarray, hills: np.ndarray, water: float) -> np.ndarray:
    """0..1 bare rock: the steep faces (from 30 degrees, all rock by 42), on the hills, over the sea."""
    s = slope_deg(h)
    r = np.clip((s - 30.0) / 12.0, 0, 1) * (h > water + 0.8) * np.clip(hills * 2, 0, 1)
    return ndimage.gaussian_filter(r, 0.8)


# The trails up Hill 148 (colour-map x, row): from the painted track on its west flank, and from the road on its
# east side round under the reservoir, each to the summit's crown.
TRAILS = [((990, 1190), (1066, 1282)), ((1168, 1250), (1066, 1304))]
TRAIL_ROUND = [(1086, 1292, 18.0)]      # x, row, m: what a trail goes round (the reservoir and the pad levelled for it)


def cave_guard(shape, systems, corridor: float = 10.0):
    """Where a cave system runs (a straight line between its nodes, `corridor` m either side, for the routes' wander):
    the ground there may rise but never fall. The mouths are dug into the cliffs (bake_gavutu.dig_portals)."""
    J, I = np.mgrid[0:shape[0], 0:shape[1]]
    X, R = I * SP, WORLD - J * SP
    over = np.zeros(shape, bool)
    for system in systems:
        nodes = system["nodes"]
        for a, b in system["tunnels"]:
            (ax, ar), (bx, br) = nodes[a][:2], nodes[b][:2]
            ab = np.array([bx - ax, br - ar], float)
            t = np.clip(((X - ax) * ab[0] + (R - ar) * ab[1]) / (ab @ ab), 0, 1)
            over |= np.hypot(X - ax - t * ab[0], R - ar - t * ab[1]) < corridor
        for v in nodes.values():
            if v[3] == "hall":
                over |= np.hypot(X - v[0], R - v[1]) < max(v[4], v[5]) / 2 + corridor
    return over


def refine(h4: np.ndarray, water: float, systems=(), trails=TRAILS, droplets: int = 220_000):
    """The owner's 4 m ground (south-up rows) to the 2 m one: upsampled, the hills shaped, rained on, roughened,
    and the trails cut. Returns (ground, hills 0..1, trail polylines)."""
    h = upsample(h4)
    base = h.copy()
    over = cave_guard(h.shape, systems)
    h, hills = shape_hills(h, water)
    hills = ndimage.gaussian_filter(hills, 4.0)         # the rain and the scree fade in: no ring at the foot
    # The tunnels' roof (`over`): the rain cuts no deeper there than the owner's ground (the caves were laid under
    # it), and a wandering floor elsewhere, so no gully has a flat bottom.
    floor = keep_floor(h, water) + 2.0 * value_noise(h.shape, 9.0, 77)
    floor = np.where(over, np.minimum(h, np.maximum(floor, base)), floor)
    h = erode(h, hills, water, droplets=droplets, floor=floor)
    h = cut_cliffs(h, water)
    h = roughen(h, hills, water)
    rock = np.clip((slope_deg(h) - 34.0) / 14.0, 0, 1) * hills
    J, I = np.mgrid[0:h.shape[0], 0:h.shape[1]]
    avoid = ndimage.gaussian_filter(rock, 2.0)
    for x, r, reach in TRAIL_ROUND:
        avoid = np.maximum(avoid, 4.0 * (np.hypot(I * SP - x, WORLD - J * SP - r) < reach))
    lines = []
    for a, b in trails:
        pts = route(h, a, b, avoid=avoid)
        assert len(pts) > 4, f"no way found from {a} to {b}"
        h = trail(h, pts)
        lines.append(pts)
    return h, hills, lines
