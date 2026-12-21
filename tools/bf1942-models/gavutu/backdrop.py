"""The land past Gavutu's map square: the Florida Islands, Tulagi, Savo, Guadalcanal and the rest of the horizon.

Copernicus GLO-30 heights on rings round the map's middle, each ring 4.5 % further out than the last and 0.5 degrees a
step, so a cell covers about the same angle near and far: coarse land, its detail spent where it shows. Only land
cells are kept, and the far ones sink with the Earth's curve. `bake_gavutu.py` puts it in the level's glb as one node
(`extras.kind` "backdrop") that the viewer draws behind everything (viewer-4x/level-sky.js).

The four 1-degree tiles are not in the repository. To rebuild backdrop.npz, with them in a folder (the public bucket
copernicus-dem-30m, Copernicus_DSM_COG_10_S10_00_E160_00_DEM and so on, saved as S10_00_E160.tif):
    python3 gavutu/backdrop.py <folder>"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
WORLD, SEA = 2048.0, 40.0
STEPS, RATIO, NEAR, FAR = 720, 1.045, 1060.0, 110_000.0
EARTH = 6_371_000 * 7 / 6                                # the radius as light bends over it


def rings(height, corners) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(vertices in the level's glTF metres, triangles far to near, distances) for `height(lat, lon)`."""
    (north, west), (south, east) = corners["nw"], corners["se"]
    r = NEAR * RATIO ** np.arange(int(math.log(FAR / NEAR) / math.log(RATIO)) + 1)
    a = np.arange(STEPS) * 2 * math.pi / STEPS
    def at(R, A):
        x, row = WORLD / 2 + R * np.sin(A), WORLD / 2 - R * np.cos(A)
        return x, row, height(north + (south - north) * row / WORLD, west + (east - west) * x / WORLD)
    R, A = np.meshgrid(r, a, indexing="ij")
    x, row, h = at(R, A)
    # a far cell is a kilometre deep: the ridge inside it, not whatever its corner hits
    sub = np.stack([at(R * RATIO ** dr, A + da * 2 * math.pi / STEPS)[2] for dr in (-0.4, -0.2, 0, 0.2, 0.4) for da in (-0.3, 0, 0.3)])
    h = np.where(h > 0.5, np.maximum(h, 0.7 * sub.max(0) + 0.3 * sub.mean(0)), 0.0)
    past = np.maximum(abs(x - WORLD / 2), abs(row - WORLD / 2)) - WORLD / 2
    h = h * np.clip(past / 350, 0, 1)                    # land the square cuts through runs down to a shore at its edge
    y = SEA + h - R ** 2 / (2 * EARTH)
    n = len(r)
    i, j = np.mgrid[0:n - 1, 0:STEPS]
    k = (j + 1) % STEPS
    quad = np.stack([i * STEPS + j, i * STEPS + k, (i + 1) * STEPS + k, (i + 1) * STEPS + j], -1)[::-1].reshape(-1, 4)
    out = (past > 0).ravel()
    quad = quad[(h.ravel()[quad] > 1.0).any(1) & out[quad].all(1)]
    tris = np.stack([quad[:, [0, 1, 2]], quad[:, [0, 2, 3]]], 1).reshape(-1, 3)
    used, inv = np.unique(tris, return_inverse=True)
    P = np.stack([x, y, row - WORLD], -1).reshape(-1, 3)[used]
    return P.astype("f4"), inv.reshape(-1, 3).astype("u4"), R.ravel()[used]


def colours(P, tris, dist, sun, dim=(1.0, 1.0, 1.0)) -> np.ndarray:
    """Linear RGB and, in alpha, the coast: 0 at sea, over a half on land, so the viewer cuts the shore at a half."""
    fn = np.cross(P[tris[:, 1]] - P[tris[:, 0]], P[tris[:, 2]] - P[tris[:, 0]])
    n = np.zeros_like(P)
    for c in range(3):
        np.add.at(n, tris[:, c], fn)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    n = n * [2.0, 1.0, 2.0]                              # the canopy's slopes read stronger than a 30 m cell holds them
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    light = 0.45 + 0.75 * np.clip(n @ (np.asarray(sun) / np.linalg.norm(sun)), 0, 1)
    h = P[:, 1] + dist ** 2 / (2 * EARTH) - SEA
    patch = np.random.default_rng(7).uniform(0.85, 1.15, len(P))
    forest, shore = np.array([0.045, 0.085, 0.028]), np.array([0.20, 0.19, 0.11])
    beach = np.clip(1 - h / 4.0, 0, 1)[:, None] * 0.6
    rgb = (forest * (1 - beach) + shore * beach) * (light * patch)[:, None] * np.asarray(dim)
    coast = np.where(h > 0.5, np.clip(0.55 + h / 20, 0, 1), 0)
    return np.column_stack([rgb, coast]).astype("f4")


def gltf(sun, dim=(1.0, 1.0, 1.0)) -> tuple[dict, bytes]:
    """The stored land as a one-node glTF document and its buffer, its colours lit from `sun` (toward it)."""
    P, tris, dist = load()
    parts = [P.tobytes(), colours(P, tris, dist, sun, dim).tobytes(), tris.astype("<u4").tobytes()]
    off = np.cumsum([0] + [len(p) for p in parts])
    view = lambda k, target: {"buffer": 0, "byteOffset": int(off[k]), "byteLength": len(parts[k]), "target": target}  # noqa: E731
    return {
        "asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}],
        "nodes": [{"name": "backdrop", "mesh": 0, "extras": {"kind": "backdrop", "reach": float(dist.max()), "centre": [WORLD / 2, -WORLD / 2]}}],
        "materials": [{"name": "backdrop", "pbrMetallicRoughness": {"metallicFactor": 0.0, "roughnessFactor": 1.0}}],
        "meshes": [{"name": "backdrop", "primitives": [{"attributes": {"POSITION": 0, "COLOR_0": 1}, "indices": 2, "material": 0}]}],
        "accessors": [{"bufferView": 0, "componentType": 5126, "count": len(P), "type": "VEC3", "min": P.min(0).tolist(), "max": P.max(0).tolist()},
                      {"bufferView": 1, "componentType": 5126, "count": len(P), "type": "VEC4"},
                      {"bufferView": 2, "componentType": 5125, "count": int(tris.size), "type": "SCALAR"}],
        "bufferViews": [view(0, 34962), view(1, 34962), view(2, 34963)],
        "buffers": [{"byteLength": int(off[-1])}]}, b"".join(parts)


def load() -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    d = np.load(HERE / "backdrop.npz")
    return d["P"], d["tris"], d["dist"]


if __name__ == "__main__":
    from PIL import Image
    from scipy.ndimage import map_coordinates
    Image.MAX_IMAGE_PIXELS = None
    folder = Path(sys.argv[1])
    dem = np.vstack([np.hstack([np.array(Image.open(folder / f"{ns}_{ew}.tif")) for ew in ("E159", "E160")]) for ns in ("S09_00", "S10_00")])
    # the tiles' north-west corner is 8 S 159 E, 3600 cells a degree
    height = lambda lat, lon: map_coordinates(dem, [(-8 - lat) * 3600, (lon - 159) * 3600], order=1, mode="constant", cval=0.0)  # noqa: E731
    P, tris, dist = rings(height, json.loads((HERE / "georef.json").read_text())["corners"])
    np.savez_compressed(HERE / "backdrop.npz", P=P, tris=tris, dist=dist.astype("f4"))
    print(f"{len(tris)} triangles, {len(P)} vertices, nearest {dist.min():.0f} m, highest {(P[:, 1] + dist ** 2 / (2 * EARTH)).max() - SEA:.0f} m")
