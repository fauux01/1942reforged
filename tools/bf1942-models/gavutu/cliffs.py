"""Limestone cliffs and boulders for Gavutu-Tanambogo's hills (2026-12-20), and where they stand.

The ground is one height a sample, seen from above: on a face its colour map smears and its edge is a ramp. So the
faces `terrain_shape.cut_cliffs` leaves are dressed in rock. `build()` gives a small library of pieces, each a signed
distance field (beds of limestone, each broken into blocks along its joints, undercut where two beds meet, weathered
with noise) meshed by the caves' surface nets; `place()` reads the finished ground and stands them along every face.

A piece's frame: x along the face, y up from its foot, +z out of the hill. Every piece is closed, back and underside
too: the ground falls away behind many of them, and an open back showed a hollow rock one could walk into.
"""
from __future__ import annotations

import math

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

import terrain_shape as ts
from caves import surface_nets
from make_objects import Mesh

VOXEL, COLL_VOXEL = 0.42, 0.85      # m: the drawn rock, the rock bodies and rounds meet
FOOT = 1.2                          # m of every piece under its foot, for ground that falls away
# name: (length, height, depth), metres
WALLS = {"gav_cliff_1": (10.0, 8.0, 5.0), "gav_cliff_2": (9.0, 7.0, 5.0), "gav_cliff_3": (11.0, 6.0, 5.0),
         "gav_cliff_4": (7.0, 9.0, 5.0), "gav_ledge_1": (9.0, 3.4, 4.5), "gav_ledge_2": (7.0, 2.8, 4.0)}
BOULDERS = {"gav_boulder_1": (3.2, 2.2, 2.6), "gav_boulder_2": (2.2, 1.6, 1.9), "gav_boulder_3": (1.5, 1.0, 1.3)}


def _grid(lo, hi, step):
    n = np.ceil((np.array(hi) - lo) / step).astype(int) + 1
    return np.stack(np.meshgrid(*(lo[d] + np.arange(n[d]) * step for d in range(3)), indexing="ij"), -1)


def _noise(P, cell, seed):
    """Smooth noise in metres, the same whatever grid asks: sampled from one coarse lattice."""
    g = np.random.default_rng(seed).uniform(-1, 1, (24, 24, 24))
    return ndimage.map_coordinates(g, [P[..., d] / cell + 12.0 for d in range(3)], order=2, mode="wrap")


def wall_field(P, size, seed):
    """Negative inside the rock. Beds 0.9-1.9 m thick, each cut into blocks 1.3-3 m long standing out by their own
    amount, with a groove at each bed and joint; the ends and the top ragged."""
    L, H, D = size
    rng = np.random.default_rng(seed)
    x = P[..., 0] + 0.45 * _noise(P, 3.0, seed + 1)
    y = P[..., 1] + 0.35 * _noise(P, 4.0, seed + 2) + 0.06 * P[..., 0] * rng.uniform(-1, 1)      # the beds dip a little
    z = P[..., 2]
    beds = np.concatenate([[-FOOT - 2], np.cumsum(rng.uniform(0.9, 1.9, 16)) - FOOT])
    k = np.clip(np.searchsorted(beds, y.ravel()) - 1, 0, len(beds) - 2).reshape(y.shape)
    out = np.zeros(y.shape)
    groove = np.minimum(y - beds[k], beds[k + 1] - y)
    for b in range(len(beds) - 1):
        m = k == b
        if not m.any():
            continue
        joints = np.cumsum(rng.uniform(1.3, 3.0, 14)) - L / 2 - 3.0
        j = np.clip(np.searchsorted(joints, x[m]), 1, len(joints) - 1)
        step = rng.uniform(-0.75, 0.35, len(joints)) + rng.uniform(-0.3, 0.3)
        out[m] = step[j]
        groove[m] = np.minimum(groove[m], np.minimum(x[m] - joints[j - 1], joints[j] - x[m]) * 0.8)
    end = np.clip((np.abs(P[..., 0]) / (L / 2) - 0.45) / 0.55, 0, 1.4)         # the face turns back into the hill at its ends
    front = (out - 0.5 * np.exp(-np.maximum(groove, 0) / 0.16) + 0.28 * _noise(P, 1.4, seed + 3)
             - 0.65 * D * end ** 2 - 0.10 * np.maximum(P[..., 1], 0))            # and leans back a little
    top = H * (1 - 0.35 * end ** 2) + 0.7 * _noise(P * [1, 0, 1], 2.6, seed + 4) + 0.5 * out - 0.15 * np.maximum(z + D, 0)
    f = np.maximum(z - front, (P[..., 1] - top) * 0.8)
    back = -(z + D) + 0.5 * out + 0.3 * _noise(P, 1.4, seed + 5) - 0.3 * np.exp(-np.maximum(groove, 0) / 0.16)
    return np.maximum.reduce([f, np.abs(P[..., 0]) - L / 2, back, -(P[..., 1] + FOOT)])


def boulder_field(P, size, seed):
    """A block off the face: a few planes, their edges worn."""
    rng = np.random.default_rng(seed)
    q = (P - [0, size[1] * 0.35, 0]) / (np.array(size) / 2)
    a = np.arange(14) * 2.39996                                                # evenly round (a spiral), then shaken
    c = 1 - 2 * (np.arange(14) + 0.5) / 14
    n = np.stack([np.cos(a) * np.sqrt(1 - c * c), c, np.sin(a) * np.sqrt(1 - c * c)], -1) + rng.normal(size=(14, 3)) * 0.22
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    d = np.stack([q @ v - rng.uniform(0.72, 0.98) for v in n], -1)
    s = np.log(np.exp(d * 20).sum(-1)) / 20                                     # a soft maximum: worn edges
    return (s + 0.07 * _noise(P, 0.7, seed + 1)) * min(size) / 2


def _surface(field, size, seed, step, boulder, swell=0.0):
    """The rock's closed skin, `swell` m fatter."""
    L, H, D = size
    lo = np.array([-L / 2 - 2 * step, -FOOT - 2 * step, -D - 1.2 - 2 * step]) if not boulder else -np.array(size) * 0.9
    hi = np.array([L / 2 + 2 * step, H + 2.2, 2.2]) if not boulder else np.array(size) * 1.1
    F = ndimage.gaussian_filter(field(_grid(lo, hi, step), size, seed), 0.55)         # its jumps at a joint eased: no pinholes
    return surface_nets(swell - F, lo, step)                                               # the air is the side it faces


def piece(name, size, seed) -> Mesh:
    m = Mesh(name)
    boulder = name in BOULDERS
    field = boulder_field if boulder else wall_field
    step = min(VOXEL, min(size) / 6)
    V, T, N = _surface(field, size, seed, step, boulder)
    P, n = V[T].reshape(-1, 3), N[T].reshape(-1, 3)
    flat = np.cross(P[1::3] - P[0::3], P[2::3] - P[0::3])
    flat /= np.maximum(np.linalg.norm(flat, axis=1, keepdims=True), 1e-9)
    n = 0.45 * n + 0.55 * np.repeat(flat, 3, axis=0)                              # broken stone: not polished, not faceted
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    tri = np.arange(len(P)).reshape(-1, 3)
    smooth_up = N[T].mean(axis=1)[:, 1]
    green = (smooth_up > 0.72) & ~np.bool_(boulder)                                # soil and moss lie on the ledges
    for mat, sel in (("cliff", ~green), ("cliff_top", green)):
        if sel.any():
            t = tri[sel].ravel()
            m.tris(mat, P[t], np.arange(len(t)).reshape(-1, 3).tolist(), normals=n[t], collide=False)
    cv, ct, _ = _surface(field, size, seed, min(COLL_VOXEL, min(size) / 3.5), boulder, swell=0.12)     # never inside what is drawn
    used, inv = np.unique(ct, return_inverse=True)
    m.tris("cliff", cv[used], inv.reshape(-1, 3).tolist(), visible=False)
    return m


def build() -> list[Mesh]:
    return [piece(n, s, 300 + 10 * k) for k, (n, s) in enumerate({**WALLS, **BOULDERS}.items())]


# ---- where they stand ----
FACE_DEG = 38.0          # a slope this steep is a face
SPACING = 4.4            # m between two pieces on a face (a piece is 7-11 m long: they overlap)
TRAIL_CLEAR = 3.4        # m from a trail's middle line to any rock


def place(h, hills, water, trails=(), boxes=(), circles=(), caves=None, portals=(), seed=1288):
    """The pieces for the finished ground `h` (south-up 2 m lattice): dicts {name, x, z, y, yaw, scale, r}, engine
    metres. `trails` are colour-map polylines, `boxes` (x, z, unit d, from, to, half width) the cave mouths' trenches,
    `circles` (x, z, r) what is built, `caves` rows of engine (x, z) over the tunnels and their ceiling's height there,
    `portals` the cave mouths (bake_gavutu.dig_portals), each framed in rock first."""
    rng = np.random.default_rng(seed)
    soft = ndimage.gaussian_filter(h, 1.2)
    gz, gx = np.gradient(soft, ts.SP)
    slope = ts.slope_deg(h)
    sample = lambda x, z: float(ts.sample(h, [x], [ts.WORLD - z])[0])              # noqa: E731
    under = cKDTree(caves[:, :2]) if caves is not None else None
    line = cKDTree(np.array([(x, ts.WORLD - r) for pts in trails for x, r in pts])) if len(trails) else None

    def free(pts, pad=0.0):
        for x, z in pts:
            if line is not None and line.query((x, z))[0] < TRAIL_CLEAR + pad:
                return False
            if any((x - a) ** 2 + (z - b) ** 2 < (r + pad) ** 2 for a, b, r in circles):
                return False
            for a, b, d, t0, t1, half in boxes:
                t, s = (x - a) * d[0] + (z - b) * d[1], abs((x - a) * d[1] - (z - b) * d[0])
                if t0 - pad < t < t1 + pad and s < half + pad:
                    return False
        return True

    jj, ii = np.nonzero((slope > FACE_DEG) & (hills > 0.25) & (h > water + 1.2))
    order = np.argsort(-slope[jj, ii] + rng.uniform(0, 8, len(jj)))
    taken, out = [], []
    for p in portals:                                    # a wall either side of the trench, a ledge over the face
        P, d, half, dug = np.array([p["x"], p["z"]]), np.asarray(p["d"]), p["half"], p["dug"]
        side = np.array([d[1], -d[0]])
        yaw = math.atan2(d[0], -d[1])
        for sgn in (-1, 1):
            name = list(WALLS)[int(rng.integers(4))]
            L, H, D = WALLS[name]
            for wide in (1.1, 0.8, 0.55):                # narrower where something stands beside it
                c = P + d * (dug + 0.6) + side * sgn * (half + L * wide / 2 - 0.3)
                if any(math.hypot(*(c - (a, b))) < r + L * wide * 0.4 for a, b, r in circles):
                    continue
                high = max(2.5, sample(*(c - d * (dug + 2.0))) - p["y"] + 0.6)
                out.append({"name": name, "x": float(c[0]), "z": float(c[1]), "y": p["y"] - 0.3, "yaw": yaw,
                            "scale": [wide, high / H, max(0.8, (dug + 3.0) / D)], "r": L * wide * 0.4})
                taken += [(c - d * t) for t in (0.0, dug / 2, dug + 2.0)]
                break
        c = P + d * 0.5
        out.append({"name": "gav_ledge_1", "x": float(c[0]), "z": float(c[1]), "y": sample(*(P - d * 0.8)) - 0.1, "yaw": yaw,
                    "scale": [2.4 * half / 9.0 + 0.2, 0.6, 1.0], "r": half})
    for k in order:
        j, i = jj[k], ii[k]
        x, z = i * ts.SP, j * ts.SP
        if any((x - a) ** 2 + (z - b) ** 2 < SPACING ** 2 for a, b in taken):
            continue
        down = -np.array([gx[j, i], gz[j, i]])
        down /= np.linalg.norm(down)
        # the face's foot and brow: where the ground along its fall line eases under 24 degrees
        walk = lambda sgn: next((t for t in np.arange(1.0, 14.0, 1.0) if abs(                     # noqa: E731
            sample(x + sgn * down[0] * (t + 1), z + sgn * down[1] * (t + 1)) - sample(x + sgn * down[0] * t, z + sgn * down[1] * t)) < 0.45), 14.0)
        f, b = walk(1), walk(-1)
        foot, brow = np.array([x, z]) + down * f, np.array([x, z]) - down * b
        y0, y1 = sample(*foot), sample(*brow)
        rise, run = y1 - y0, f + b
        if rise < 1.6 or y0 < water + 0.3:
            continue
        pool = [n for n in WALLS if n.startswith("gav_ledge") == (rise < 3.6)]
        name = pool[int(rng.integers(len(pool)))]
        L, H, D = WALLS[name]
        high = min(rise, 11.0)
        s = np.array([rng.uniform(0.85, 1.2), (high + rng.uniform(0.1, 0.9)) / H, max(0.8, min(1.7, (min(run, 7.5) + 1.2) / D))])
        # Its face at the foot where the face is short; on a long one half way up, over the ground there.
        c = foot - down * max(0.0, run - 7.5) * 0.5
        side = np.array([-down[1], down[0]])
        half = L * s[0] / 2
        marks = [c + side * half * u - down * D * s[2] * v for u in (-1, -0.5, 0, 0.5, 1) for v in (0, 0.5, 1)]
        if not free(marks):
            continue
        base = min(sample(*(c + side * half * u + down * v)) for u in (-0.9, -0.45, 0, 0.45, 0.9) for v in (0, 1.0))   # none hangs over its foot
        s[1] += max(0.0, y0 - base) / H                                              # still to the brow
        if under is not None:                                                        # its root clear of a tunnel's roof
            near = [k for ks in under.query_ball_point(marks, 1.5) for k in ks]
            if near and caves[near, 2].max() > base - FOOT * s[1] - 0.7:
                continue
        taken.append((x, z))
        out.append({"name": name, "x": float(c[0]), "z": float(c[1]), "y": base - 0.2,
                    # the piece's +z onto the fall line; glTF's z is engine's turned about
                    "yaw": math.atan2(down[0], -down[1]) + float(rng.uniform(-0.2, 0.2)), "scale": s.tolist(), "r": half * 0.75})
        for _ in range(int(rng.integers(0, 4))):                                    # blocks fallen from it
            p = c + down * rng.uniform(1.2, 6.0) + side * rng.uniform(-half, half)
            if not free([p], 1.2) or sample(*p) < water + 0.2:
                continue
            kn = list(BOULDERS)[int(rng.choice(3, p=[0.25, 0.35, 0.4]))]
            ks = float(rng.uniform(0.7, 1.25))
            out.append({"name": kn, "x": float(p[0]), "z": float(p[1]), "y": sample(*p), "yaw": float(rng.uniform(0, 6.28)),
                        "scale": [ks, ks, ks], "r": BOULDERS[kn][0] * ks * 0.6})
    return out
