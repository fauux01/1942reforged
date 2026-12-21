"""Gavutu's cave systems (2026-12-18): natural limestone caves enlarged by hand,
as the Japanese defenders' were, under the hills as they stand. No ground is
cut or collapsed. Each system is a signed distance field of rock-floored
tunnels and lumpy chambers (structures.py CAVE_SYSTEMS), roughened with noise
and joined with a smooth union, turned into one mesh by surface nets. The mesh
is kept where it is under the ground. Where the cave breaks the surface is a
mouth: the bake writes those texels as holes (scene.json `terrainHoles`, the
viewer's terrain-holes.js), so the terrain there is neither drawn nor stood
on. The rest of the cave's footprint is a roof: ground for whoever is on top
of the hill, none for whoever is in the tunnel under it.

`build(system, h, height_fn)` -> dict with the mesh, the raster and the halls.
Engine metres throughout: x east, z north (z = 2048 - colour-map row), y up.
"""
from __future__ import annotations

import math

import numpy as np
from numba import njit, prange
from scipy import ndimage

VOXEL = 0.6          # m, the field's grid
MASK_RES = 0.5       # m, the hole raster's texel
ROOF = 1.5           # m: the hill over a tunnel is ground only to a body this far under its surface or higher
GRASS_COVER = 4.0    # m of rock over the ceiling below which grass (and its detail bumps) is cleared
TUNNEL = (1.1, 1.05, 1.6)   # half width, centre over the floor, half height: 2.2 m wide at the shoulder, 2.65 m clear
                            # (hand-dug Japanese tunnels were a man's width and stooping height; this is a
                            # soldier's with his rifle, the narrowest the game's movement goes through cleanly)
HOOD = 14.0          # m: how far back from a portal the tunnel may reach the ground


def smin(a, b, k=1.2):
    """Polynomial smooth minimum: a union that fillets where two shapes meet."""
    hh = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b * (1 - hh) + a * hh - k * hh * (1 - hh)


def tunnel_sdf(P, a, b):
    """A flat-floored tube from floor point a to floor point b (x, y, z)."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    rx, cy, ry = TUNNEL
    ab = b - a
    ab_h = np.array([ab[0], 0.0, ab[2]])
    t = np.clip(((P[..., 0] - a[0]) * ab_h[0] + (P[..., 2] - a[2]) * ab_h[2]) / (ab_h @ ab_h), 0.0, 1.0)
    cx = a[0] + t * ab[0]
    cz = a[2] + t * ab[2]
    floor = a[1] + t * ab[1]
    dx, dz = P[..., 0] - cx, P[..., 2] - cz
    dy = (P[..., 1] - (floor + cy)) * (rx / ry)
    d = np.sqrt(dx * dx + dy * dy + dz * dz) - rx
    return np.maximum(d, floor - P[..., 1])


def chamber_sdf(P, c, size):
    """A domed chamber: an ellipsoid over a flat floor at c's y; size (x, z, height)."""
    sx, sz, sh = size
    ry = sh * 0.7
    q = np.stack([(P[..., 0] - c[0]) / (sx / 2), (P[..., 1] - (c[1] + sh - ry)) / ry, (P[..., 2] - c[2]) / (sz / 2)], -1)
    k = np.linalg.norm(q, axis=-1)
    d = (k - 1.0) * min(sx / 2, ry, sz / 2)
    return np.maximum(d, c[1] - P[..., 1])


def noise3(shape, cell, rng):
    """Smooth value noise on the grid, -1..1, features `cell` voxels across."""
    coarse = rng.uniform(-1, 1, [max(2, int(math.ceil(n / cell)) + 2) for n in shape])
    out = ndimage.zoom(coarse, [s / (c - 2) for s, c in zip(shape, coarse.shape)], order=3)
    return out[:shape[0], :shape[1], :shape[2]]


def surface_nets(F, origin, step):
    """The F = 0 surface of a grid field: one vertex a sign-changing cell, at the
    mean of its edge crossings; one quad a sign-changing edge. Returns vertices
    (world), triangles facing the negative side (the cave's air), and normals."""
    inside = F < 0
    nx, ny, nz = F.shape
    acc = np.zeros((nx - 1, ny - 1, nz - 1, 3))
    cnt = np.zeros((nx - 1, ny - 1, nz - 1))
    corners = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    for c0 in corners:
        for axis in range(3):
            if c0[axis]:
                continue
            c1 = list(c0)
            c1[axis] = 1
            s0 = F[c0[0]:nx - 1 + c0[0], c0[1]:ny - 1 + c0[1], c0[2]:nz - 1 + c0[2]]
            s1 = F[c1[0]:nx - 1 + c1[0], c1[1]:ny - 1 + c1[1], c1[2]:nz - 1 + c1[2]]
            cross = (s0 < 0) != (s1 < 0)
            t = np.where(cross, s0 / np.where(cross, s0 - s1, 1.0), 0.0)
            pos = np.array(c0, float)[None, None, None, :] + 0.0
            pos = np.broadcast_to(pos, acc.shape).copy()
            pos[..., axis] += t
            acc += pos * cross[..., None]
            cnt += cross
    has = cnt > 0
    idx = -np.ones(cnt.shape, np.int64)
    idx[has] = np.arange(int(has.sum()))
    ci, cj, ck = np.nonzero(has)
    local = acc[has] / cnt[has][:, None]
    verts = (np.stack([ci, cj, ck], -1) + local) * step + origin
    quads = []
    for axis in range(3):
        a1, a2 = [x for x in range(3) if x != axis]
        sl0 = [slice(0, n - 1) if d == axis else slice(1, n - 1) for d, n in enumerate(F.shape)]
        sl1 = [slice(1, n) if d == axis else slice(1, n - 1) for d, n in enumerate(F.shape)]
        e = inside[tuple(sl0)] != inside[tuple(sl1)]
        flip = inside[tuple(sl0)][e] ^ (axis == 1)
        pts = np.stack(np.nonzero(e), -1)
        base = [pts[:, d] + (1 if d != axis else 0) for d in range(3)]   # the edge's lower corner, as a point index
        def cell(o1, o2):
            q = [base[d].copy() for d in range(3)]
            q[a1] = q[a1] - o1
            q[a2] = q[a2] - o2
            return idx[q[0], q[1], q[2]]
        v = np.stack([cell(1, 1), cell(0, 1), cell(0, 0), cell(1, 0)], -1)
        v[flip] = v[flip][:, ::-1]
        quads.append(v)
    Q = np.concatenate(quads)
    Q = Q[(Q >= 0).all(axis=1)]
    T = np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]])
    g = np.stack(np.gradient(F, step), -1)
    gi = np.clip(np.round((verts - origin) / step).astype(int), 0, np.array(F.shape) - 1)
    N = -g[gi[:, 0], gi[:, 1], gi[:, 2]]
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-6)
    # Wound to face the air by the edge's own sign, never by a triangle's normal: on a tight fold that is wrong for
    # a few, and each of those is a hole you see the sky through (2026-12-20).
    return verts, T, N


STRAIGHT = 8.0       # m of straight bore behind a portal, to meet the portal piece square


def chaikin(pts: np.ndarray, rounds: int = 2) -> np.ndarray:
    """Corner cutting: a polyline's corners rounded, its ends kept."""
    for _ in range(rounds):
        a, b = pts[:-1], pts[1:]
        mid = np.stack([0.75 * a + 0.25 * b, 0.25 * a + 0.75 * b], 1).reshape(-1, pts.shape[1])
        pts = np.concatenate([pts[:1], mid[1:-1], pts[-1:]])
    return pts


def route(A, B, rng, straight_b: float = 0.0) -> np.ndarray:
    """A tunnel's floor line from A to B (x, floor y, z): it winds, a bend
    every 9-14 m either side of the straight line, and rises and dips a
    little on the way (dug galleries follow the rock and turn to stop blast
    and fire carrying down them); the last `straight_b` m into B straight
    and level, where B is a portal."""
    A, B = np.asarray(A, float), np.asarray(B, float)
    end = B
    if straight_b:
        u = np.array([B[0] - A[0], 0.0, B[2] - A[2]])
        u /= np.linalg.norm(u)
        end = B - u * straight_b
    run = np.array([end[0] - A[0], 0.0, end[2] - A[2]])
    L = float(np.linalg.norm(run))
    u = run / L
    side = np.array([u[2], 0.0, -u[0]])
    k = max(1, int(round(L / rng.uniform(9.0, 14.0))))
    amp = min(4.0, 0.2 * L)
    ctrl = [A]
    sign = rng.choice([-1.0, 1.0])
    for i in range(1, k + 1):
        t = i / (k + 1)
        c = A + (end - A) * t + side * sign * amp * rng.uniform(0.5, 1.0)
        c[1] += rng.uniform(-0.6, 0.6)
        ctrl.append(c)
        sign = -sign
    ctrl.append(end)
    line = chaikin(np.array(ctrl))
    if straight_b:
        line = np.concatenate([line, [B]])
    return line


def build(system: dict, height_fn, water_level: float, seed: int = 148, cuts=()) -> dict:
    """The cave system's mesh pieces, hole raster, halls and mouths. `height_fn`
    takes engine x, z arrays and gives the ground's height. `cuts` are extra
    holes, each a box (x, z, unit d, ax0, ax1, half width) a portal piece fills."""
    W = 2048.0
    # a mouth's floor is set into the slope it opens on: a quarter metre under the ground there
    nodes = {k: (x, (water_level + fy) if fy is not None else float(height_fn(np.array([x]), np.array([W - row]))[0]) - 0.25,
                 W - row) for k, (x, row, fy, *_rest) in system["nodes"].items()}
    shapes = []
    for k, (x, row, fy, kind, *size) in system["nodes"].items():
        if kind == "hall":
            shapes.append(("hall", nodes[k], size))
    rrng = np.random.default_rng(seed + 1)
    lines = []
    for a, b in system["tunnels"]:
        if system["nodes"][a][3] == "mouth":
            a, b = b, a
        line = route(nodes[a], nodes[b], rrng, STRAIGHT if system["nodes"][b][3] == "mouth" else 0.0)
        lines.append(line)
        for p, q in zip(line[:-1], line[1:]):
            if math.hypot(q[0] - p[0], q[2] - p[2]) > 0.05:
                shapes.append(("tunnel", tuple(p), tuple(q)))
    # A mouth is a portal, dug into the hill until it has a roof (bake_gavutu.dig_portals): the tunnel runs
    # on 4 m past it (cut off there below), so it ends square at the portal's face rather than closing round.
    portals = []
    for a, b in system["tunnels"]:
        for inner, mouth in ((a, b), (b, a)):
            if system["nodes"][mouth][3] != "mouth":
                continue
            M, I = np.array(nodes[mouth]), np.array(nodes[inner])
            d = np.array([M[0] - I[0], 0.0, M[2] - I[2]])
            d /= np.linalg.norm(d)
            portals.append((M, d))
            shapes.append(("tunnel", tuple(M), tuple(M + d * 4.0)))
    pts = np.array(list(nodes.values()) + [M + d * 4.0 for M, d in portals] + [p for ln in lines for p in ln]
                   + [(cx + d[0] * ax1, water_level + 1.0, cz + d[1] * ax1) for cx, cz, d, _, ax1, _ in cuts])
    lo = pts.min(axis=0) - [12, 3, 12]
    hi = pts.max(axis=0) + [12, 14, 12]
    lo[1] = max(lo[1], water_level + 0.5)
    shape = np.ceil((hi - lo) / VOXEL).astype(int) + 1
    X, Y, Z = np.meshgrid(*(lo[d] + np.arange(shape[d]) * VOXEL for d in range(3)), indexing="ij")
    P = np.stack([X, Y, Z], -1)
    F = np.full(X.shape, 1e3)
    for s in shapes:
        if s[0] == "hall":
            F = smin(F, chamber_sdf(P, (s[1][0], s[1][1], s[1][2]), s[2]))
            continue
        a, b = np.asarray(s[1]), np.asarray(s[2])         # a segment touches only the voxels round it
        m = TUNNEL[0] + 2.5
        i0 = np.floor((np.minimum(a, b) - lo - [m, 1.5, m]) / VOXEL).astype(int).clip(0)
        i1 = np.ceil((np.maximum(a, b) - lo + [m, 2 * TUNNEL[2] + TUNNEL[1] + 2.0, m]) / VOXEL).astype(int) + 1
        box = tuple(slice(i0[k], i1[k]) for k in range(3))
        F[box] = smin(F[box], tunnel_sdf(P[box], a, b))
    # floors: the lowest floor any shape gives a column, so the noise leaves them flat to walk
    rng = np.random.default_rng(seed)
    n = 0.3 * noise3(F.shape, 5.0, rng) + 0.1 * noise3(F.shape, 1.8, rng)
    n = np.clip(n, -0.45, 0.2)                           # it may hollow out more, but close in no more than 0.2 m
    for M, d in portals:                                 # a clean bore its first metres, to meet the portal's arch
        n = n * np.clip((np.hypot(X - M[0], Z - M[2]) - 2.0) / 6.0, 0, 1)
    floor_y = np.full(X.shape[::2], np.inf)
    for s in shapes:
        if s[0] == "hall":
            c, (sx, sz, _) = s[1], s[2]
            inside = ((X[:, 0, :] - c[0]) / (sx / 2)) ** 2 + ((Z[:, 0, :] - c[2]) / (sz / 2)) ** 2 < 1.2
            floor_y = np.where(inside, np.minimum(floor_y, c[1]), floor_y)
        else:
            a, b = np.asarray(s[1]), np.asarray(s[2])
            ab = b - a
            t = np.clip(((X[:, 0, :] - a[0]) * ab[0] + (Z[:, 0, :] - a[2]) * ab[2]) / (ab[0] ** 2 + ab[2] ** 2), 0, 1)
            near = np.hypot(X[:, 0, :] - a[0] - t * ab[0], Z[:, 0, :] - a[2] - t * ab[2]) < TUNNEL[0] + 1.0
            floor_y = np.where(near, np.minimum(floor_y, a[1] + t * ab[1]), floor_y)
    above = Y - floor_y[:, None, :]
    F = np.where(np.isfinite(above), F + n * np.clip((above - 0.25) / 0.8, 0, 1), F + n)
    F = np.maximum(F, np.where(np.isfinite(floor_y[:, None, :]), floor_y[:, None, :] - Y, -1.0))

    def portal_frame(V):
        """Per vertex: past a portal (cut away), and near one (where the tube may stand in the dug face)."""
        past = np.zeros(len(V), bool)
        near = np.zeros(len(V), bool)
        for M, d in portals:
            rel = V - M
            ax = rel[:, 0] * d[0] + rel[:, 2] * d[2]
            lat = np.abs(rel[:, 0] * d[2] - rel[:, 2] * d[0])
            close = (ax > -HOOD) & (ax < 6.0) & (lat < TUNNEL[0] + 2.5)
            past |= close & (ax > -1.2)                  # the portal piece's lining carries the bore's first 2.4 m
            near |= close & (ax <= 0.02)
        return past, near

    verts, T, N = surface_nets(F, lo, VOXEL)
    ground_v = height_fn(verts[:, 0], verts[:, 2])
    past, near = portal_frame(verts)
    keep = ((verts[T, 1] < ground_v[T] + 0.35).any(axis=1) | near[T].all(axis=1)) & ~past[T].any(axis=1)
    T = T[keep]

    # the hole raster: a mouth where the ground's own surface is in the cave's air; a roof over the rest
    x0, zmin = math.floor((lo[0] - 2) / MASK_RES) * MASK_RES, math.floor((lo[2] - 2) / MASK_RES) * MASK_RES   # on the grid: systems merge
    w = int(math.ceil((hi[0] - lo[0] + 4) / MASK_RES))
    hgt = int(math.ceil((hi[2] - lo[2] + 4) / MASK_RES))
    MX, MZ = np.meshgrid(x0 + (np.arange(w) + 0.5) * MASK_RES, zmin + (np.arange(hgt) + 0.5) * MASK_RES)
    G = height_fn(MX.ravel(), MZ.ravel()).reshape(MX.shape)
    coords = lambda x, y, z: np.stack([(x - lo[0]) / VOXEL, (y - lo[1]) / VOXEL, (z - lo[2]) / VOXEL])  # noqa: E731
    # headroom: along every tunnel's line, and 0.4 m either side of it, how high the air goes over the floor
    head = []
    for ln in lines:
        for p_, q_ in zip(ln[:-1], ln[1:]):
            L_ = math.hypot(q_[0] - p_[0], q_[2] - p_[2])
            if L_ < 0.05:
                continue
            u_ = np.array([q_[0] - p_[0], 0.0, q_[2] - p_[2]]) / L_
            for t in np.arange(0.0, L_, 0.5):
                c = p_ + (q_ - p_) * t / L_
                for off in (-0.4, 0.0, 0.4):
                    x_, z_ = c[0] + u_[2] * off, c[2] - u_[0] * off
                    ys = c[1] + np.arange(0.3, 4.0, 0.05)
                    f = ndimage.map_coordinates(F, coords(np.full_like(ys, x_), ys, np.full_like(ys, z_)), order=1,
                                                mode="nearest")
                    solid = np.nonzero(f > 0)[0]
                    head.append((ys[solid[0]] - c[1]) if len(solid) else 4.0)
    headroom = float(min(head))
    assert headroom >= 2.2, f"a tunnel's roof comes down to {headroom:.2f} m over its floor"
    at_ground = ndimage.map_coordinates(F, coords(MX, G, MZ), order=1, mode="nearest", cval=1e3)
    column = np.full(MX.shape, 1e3)
    for y in np.arange(lo[1], hi[1], VOXEL):
        column = np.minimum(column, ndimage.map_coordinates(F, coords(MX, np.full(MX.shape, y), MZ), order=1,
                                                            mode="nearest"))
    mpast, _ = portal_frame(np.stack([MX.ravel(), G.ravel(), MZ.ravel()], -1))
    hole = (at_ground < 0) & ~mpast.reshape(MX.shape)
    hole = ndimage.binary_opening(hole, iterations=1)
    roof = (column < 0.3) & ~hole
    roof = ndimage.binary_dilation(roof, iterations=2) & ~hole
    # cover: the rock between the ceiling and the ground over each roof texel
    ceil = np.full(MX.shape, -np.inf)
    for y in np.arange(lo[1], hi[1], VOXEL):
        inn = ndimage.map_coordinates(F, coords(MX, np.full(MX.shape, y), MZ), order=1, mode="nearest") < 0
        ceil = np.where(inn & (y < G), y, ceil)
    cover = G - ceil
    # rows run from engine z high (north) to low? The viewer's raster runs from -z = zn0 up: three's -z is engine z.
    data = np.zeros(MX.shape, np.uint8)
    data[roof] = 1
    breach = ndimage.binary_opening(hole, iterations=1).sum()   # the ground broken through where no portal is
    assert breach <= 40, f"a tunnel breaks the ground in {breach} texels: route it deeper"
    for cx, cz, d, ax0, ax1, half in cuts:
        ax = (MX - cx) * d[0] + (MZ - cz) * d[1]
        lat = np.abs((MX - cx) * d[1] - (MZ - cz) * d[0])
        hole |= (ax >= ax0) & (ax <= ax1) & (lat <= half)
    roof &= ~hole
    data[roof] = 1
    data[hole] = 2
    data[0, :] = data[-1, :] = 0
    data[:, 0] = data[:, -1] = 0
    rows = []
    for j in range(hgt):
        r = data[j]
        k = 0
        while k < w:
            if r[k]:
                e = k
                while e < w and r[e] == r[k]:
                    e += 1
                rows.append([j, k, e, int(r[k])])
                k = e
            else:
                k += 1
    spec = {"x0": float(x0), "zn0": float(zmin), "res": MASK_RES, "w": w, "h": hgt, "roof": ROOF, "rows": rows}

    # mouths: each connected hole, its centre and its edge
    lab, nlab = ndimage.label(hole)
    mouths = []
    for m in range(1, nlab + 1):
        jj, ii = np.nonzero(lab == m)
        if len(jj) < 12:
            continue
        edge = (lab == m) & ~ndimage.binary_erosion(lab == m)
        ej, ei = np.nonzero(edge)
        mouths.append({"x": float(MX[jj, ii].mean()), "z": float(MZ[jj, ii].mean()),
                       "edge": np.stack([MX[ej, ei], G[ej, ei], MZ[ej, ei]], -1)})
    thin = (cover < GRASS_COVER) & (data == 1) | (data == 2)
    halls = {k: nodes[k] for k, v in system["nodes"].items() if v[3] == "hall"}
    floors_ok = float(verts[np.unique(T), 1].min()) - water_level
    lowcover = float(np.nanmin(np.where((data == 1) & np.isfinite(cover), cover, np.inf)))
    return {"verts": verts, "tris": T, "normals": N, "portals": portals,
            "spec": spec, "mouths": mouths, "halls": halls, "lines": lines,
            "grid": (MX, MZ, thin), "bounds": (lo, hi), "lowest_over_sea": floors_ok, "least_cover": lowcover, "headroom": headroom,
            "footprint": (MX[data > 0], MZ[data > 0]), "ceiling": ceil[data > 0]}


@njit(parallel=True, cache=True)
def _first_hit(O, D, A, E1, E2, start, cells, lo, cell, nx, nz):
    """Distance along each ray to the first triangle facing it (inf: none), walking a grid of columns."""
    out = np.full(len(O), np.inf)
    for r in prange(len(O)):
        o, d = O[r], D[r]
        best, t = np.inf, 0.0
        last = -1
        while t < min(best, 90.0):
            i = int((o[0] + d[0] * t - lo[0]) // cell)
            k = int((o[2] + d[2] * t - lo[1]) // cell)
            t += cell * 0.2
            if i < 0 or k < 0 or i >= nx or k >= nz or i * nz + k == last:
                continue
            last = i * nz + k
            for q in range(start[last], start[last + 1]):
                f = cells[q]
                e1, e2 = E1[f], E2[f]
                px, py, pz = d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]
                det = e1[0] * px + e1[1] * py + e1[2] * pz
                if det < 1e-12:                          # its back, or edge on: not drawn
                    continue
                s0, s1, s2 = o[0] - A[f, 0], o[1] - A[f, 1], o[2] - A[f, 2]
                u = (s0 * px + s1 * py + s2 * pz) / det
                if u < -1e-6 or u > 1 + 1e-6:
                    continue
                qx, qy, qz = s1 * e1[2] - s2 * e1[1], s2 * e1[0] - s0 * e1[2], s0 * e1[1] - s1 * e1[0]
                v = (d[0] * qx + d[1] * qy + d[2] * qz) / det
                if v < -1e-6 or u + v > 1 + 1e-6:
                    continue
                w = (e2[0] * qx + e2[1] * qy + e2[2] * qz) / det
                if 1e-4 < w < best:
                    best = w
        out[r] = best
    return out


def _columns(tris, cell: float = 2.0):
    """The triangles (n, 3, 3) filed by the 2 m columns they stand in, as `_first_hit` walks them."""
    lo = tris[..., [0, 2]].min(axis=(0, 1)) - 1.0
    nx, nz = (np.ceil((tris[..., [0, 2]].max(axis=(0, 1)) + 1.0 - lo) / cell)).astype(int)
    a = ((tris[..., [0, 2]].min(axis=1) - lo - 0.45) // cell).astype(int).clip(0)
    b = ((tris[..., [0, 2]].max(axis=1) - lo + 0.45) // cell).astype(int)
    f, c = [], []
    for i in range(int((b - a)[:, 0].max()) + 1):
        for k in range(int((b - a)[:, 1].max()) + 1):
            on = np.nonzero((a[:, 0] + i <= np.minimum(b[:, 0], nx - 1)) & (a[:, 1] + k <= np.minimum(b[:, 1], nz - 1)))[0]
            f.append(on)
            c.append((a[on, 0] + i) * nz + a[on, 1] + k)
    f, c = np.concatenate(f), np.concatenate(c)
    order = np.argsort(c, kind="stable")
    return np.searchsorted(c[order], np.arange(nx * nz + 1)), f[order], lo, cell, nx, nz


def first_hit(tris, O, D) -> np.ndarray:
    """Metres from each point along its unit direction to the first triangle facing it (inf: none)."""
    tris, O, D = (np.ascontiguousarray(v, float) for v in (tris, O, D))
    return _first_hit(O, D, tris[:, 0], tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0], *_columns(tris))


def leaks(tris, ground, spec, eyes, rays: int = 6000, seed: int = 5) -> np.ndarray:
    """Where the world's underside shows: rays from every eye that meet no rock facing them and then run on under the
    ground. `tris` (n, 3, 3) is all the drawn rock and `eyes` points a man can look from, both engine x, y, z;
    `spec` the hole raster. Gives rows (eye, direction)."""
    tris = np.asarray(tris, float)
    D = np.random.default_rng(seed).normal(size=(len(eyes) * rays, 3))
    D /= np.linalg.norm(D, axis=1, keepdims=True)
    O = np.repeat(np.asarray(eyes, float), rays, axis=0)
    hit = first_hit(tris, O, D)
    O, D = O[~np.isfinite(hit)], D[~np.isfinite(hit)]
    holes = np.zeros((spec["h"], spec["w"]), bool)
    for j, i0, i1, v in spec["rows"]:
        holes[j, i0:i1] = v == 2
    live, bad, was = np.ones(len(O), bool), np.zeros(len(O), bool), None
    for t in np.arange(0.0, 90.0, 0.2):                  # out through a hole, or down onto the ground: a fair view
        X = O + D * t
        over = X[:, 1] > ground(X[:, 0], X[:, 2])
        j, i = ((X[:, 2] - spec["zn0"]) // spec["res"]).astype(int), ((X[:, 0] - spec["x0"]) // spec["res"]).astype(int)
        inside = (j >= 0) & (i >= 0) & (j < spec["h"]) & (i < spec["w"])
        open_ = np.zeros(len(O), bool)
        open_[inside] = holes[j[inside], i[inside]]
        if was is not None:
            live &= ~(was & ~over & ~open_)              # met the ground from above
            bad |= live & ~was & over & ~open_           # came up through it from below
            live &= ~bad
        was = over
    bad |= live & ~was                                   # never came out at all
    return np.concatenate([O[bad], D[bad]], axis=1)
