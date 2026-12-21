"""`gavutu/terrain_shape.py`: Gavutu's hills made hills at the bake (features/gavutu-tanambogo, "Hills"), and
`bake_gavutu.merge_holes`, both islands' caves in one raster. Synthetic ground: a cone island in a sea."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(HERE / "gavutu"), str(HERE)]
import terrain_shape as ts  # noqa: E402

WATER = 40.0


def cone(peak=30.0, radius=150.0, at=(1000.0, 1000.0)):
    """The whole 2 m lattice (south-up rows): sea, and a round hill `peak` m over it at colour-map `at`."""
    n = int(ts.WORLD / ts.SP)
    J, I = np.mgrid[0:n, 0:n]
    d = np.hypot(I * ts.SP - at[0], (ts.WORLD - J * ts.SP) - at[1])
    return WATER - 3.0 + (peak + 3.0) * np.clip(1 - d / radius, 0, 1) ** 1.3


class Riser(unittest.TestCase):
    def test_squeezes_the_band_and_keeps_its_ends(self):
        t = np.linspace(0, 1, 401)
        out = ts.riser(t, np.full_like(t, 0.5), 0.1)
        self.assertTrue(np.all(np.diff(out) >= -1e-12), "a riser never folds the ground over")
        np.testing.assert_allclose(out[t <= 0.4], t[t <= 0.4])
        np.testing.assert_allclose(out[t >= 0.6], t[t >= 0.6])
        band = (t > 0.4) & (t < 0.6)
        steep = np.diff(out)[band[1:]].max() / (t[1] - t[0])
        self.assertGreater(steep, 5.0, "the face takes the band's height in a tenth of its run")


class Erode(unittest.TestCase):
    def test_rain_cuts_the_hill_only_and_never_below_its_floor(self):
        h = cone()
        hills = (h > WATER + 2).astype(float)
        floor = ts.keep_floor(h, WATER)
        out = ts.erode(h, hills, WATER, droplets=20_000, floor=floor)
        cut = h - out
        self.assertGreater(cut.max(), 0.3, "the rain moved some ground")
        self.assertTrue(np.all(out >= np.minimum(floor, h) - 1e-6), "nothing cut below the floor")
        sea = h < WATER - 1
        np.testing.assert_allclose(out[sea], h[sea], err_msg="the sea bed is left alone")


class Trail(unittest.TestCase):
    def test_a_trail_reaches_the_top_at_a_walkable_grade(self):
        h = cone(peak=40.0, radius=80.0)                # 0.5 and steeper: twice the trail's grade at its foot
        foot, top = (1000.0 - 75.0, 1000.0), (1000.0, 1000.0)
        pts = ts.route(h, foot, top, margin=50.0)
        self.assertGreater(len(pts), 4)
        np.testing.assert_allclose(pts[0], foot, atol=2.1)
        np.testing.assert_allclose(pts[-1], top, atol=2.1)
        cut = ts.trail(h, pts)
        z = ts.sample(cut, pts[:, 0], pts[:, 1])
        seg = np.hypot(*np.diff(pts, axis=0).T)
        grade = np.abs(np.diff(z)) / np.maximum(seg, 1e-6)
        self.assertLess(np.percentile(grade, 95), 0.58, "walkable: under 30 degrees, but where its legs cross")
        self.assertGreater(seg.sum(), 75.0 * 1.25, "steeper than the trail's grade: it winds")


class Cliffs(unittest.TestCase):
    def test_rock_stands_on_faces_only_off_the_trail_and_the_mouth(self):
        import cliffs
        h = cone(peak=40.0, radius=45.0)
        line = np.stack([np.full(60, 1000.0), np.linspace(1060.0, 1000.0, 60)], -1)        # up the south side
        mouth = (1030.0, ts.WORLD - 1000.0, np.array([1.0, 0.0]), -3.0, 20.0, 3.6)         # its trench, on the east
        out = cliffs.place(h, np.ones_like(h), WATER, [line], boxes=[mouth])
        walls = [s for s in out if "boulder" not in s["name"]]
        self.assertGreater(len(walls), 5)
        for s in out:
            x, row = s["x"], ts.WORLD - s["z"]
            self.assertLess(np.hypot(x - 1000.0, row - 1000.0), 60.0, "on the hill, or fallen to its foot")
            self.assertGreaterEqual(np.hypot(line[:, 0] - x, line[:, 1] - row).min(), cliffs.TRAIL_CLEAR)
            self.assertFalse(1027.0 < x < 1050.0 and abs(row - 1000.0) < 3.6, "nothing in the mouth")


class Leaks(unittest.TestCase):
    def test_a_missing_triangle_is_seen_and_a_whole_cave_is_not(self):
        import caves
        lo, step = np.array([-6.0, -6.0, -6.0]), 0.5
        G = np.stack(np.meshgrid(*[lo[0] + np.arange(25) * step] * 3, indexing="ij"), -1)
        V, T, _ = caves.surface_nets(np.linalg.norm(G, axis=-1) - 4.0, lo, step)           # a round room in the rock
        ground = lambda x, z: np.full(np.shape(x), 10.0)                                   # noqa: E731
        spec = {"x0": -8.0, "zn0": -8.0, "res": 0.5, "w": 32, "h": 32, "rows": []}
        eye = [[0.0, 0.0, 0.0]]
        self.assertEqual(len(caves.leaks(V[T], ground, spec, eye)), 0)
        self.assertGreater(len(caves.leaks(V[T][5:], ground, spec, eye, rays=20_000)), 0)
        turned = V[T].copy()
        turned[5] = turned[5][::-1]
        self.assertGreater(len(caves.leaks(turned, ground, spec, eye, rays=20_000)), 0, "a face turned away is a hole too")


class DockLadders(unittest.TestCase):
    def test_each_hangs_on_its_face_from_under_the_sea_to_the_deck(self):
        import bake_gavutu as bg
        import make_objects as mo
        wharf = mo.lever_wharf(W=14.0)
        self.assertEqual(len(wharf.ladders), 4)
        for (x, y, _), high, _, yaw in wharf.ladders:
            self.assertAlmostEqual(y + high / 2, 1.2)                    # the deck
            self.assertAlmostEqual(y - high / 2, -0.8)                   # under a swimmer's origin (0.2 m down), not level with it
            self.assertAlmostEqual(abs(x), 7.12)                         # just off the slab's edge
            self.assertGreater(np.sin(np.radians(yaw)) * x, 0, "its climber hangs over the sea, not in the slab")
        mole = bg.mole_line([(1000.0, 1000.0), (1066.0, 1000.0)])        # due east: its sides face north and south
        self.assertGreater(len(mole.ladders), 2)
        for (x, y, z), high, _, yaw in mole.ladders:
            off = z - (1000.0 - bg.WORLD)
            self.assertAlmostEqual(abs(off), 2.17, places=2)
            self.assertGreater(np.cos(np.radians(yaw)) * off, 0, "its climber hangs over the sea, not in the mole")


class Solid(unittest.TestCase):
    def test_every_cliff_and_stone_is_closed_drawn_and_solid(self):
        """No open back to see or walk into: each edge is shared, and the faces look outward."""
        import cliffs
        import make_objects as mo
        stone = mo.Mesh("t")
        stone.rock("cliff", (0, 0, 0), (1.2, 0.9, 1.1), np.random.default_rng(1))
        for m in [*cliffs.build(), stone]:
            drawn = np.concatenate([np.array(P)[np.array(I)] for P, _, _, I in m.parts.values()])
            solid = np.concatenate([np.array(P)[np.array(I)] for P, I in m.coll.values()])
            for what, t in (("drawn", drawn), ("solid", solid)):
                _, at = np.unique(t.reshape(-1, 3).round(5), axis=0, return_inverse=True)
                at = at.reshape(-1, 3)
                edges = np.sort(np.concatenate([at[:, [0, 1]], at[:, [1, 2]], at[:, [2, 0]]]), axis=1)
                self.assertFalse((np.unique(edges, axis=0, return_counts=True)[1] % 2).any(), f"{m.name} {what}: a hole")
                self.assertGreater(np.einsum("ij,ij->i", t[:, 0], np.cross(t[:, 1], t[:, 2])).sum(), 0, f"{m.name} {what}: inside out")


class Flicker(unittest.TestCase):
    def test_no_two_materials_share_a_plane_on_any_building(self):
        """Two faces of one plane, looking the same way, over the same spot: the pair flickers."""
        import make_objects as mo
        for m in mo.build_meshes():
            if not m.name.startswith(("gav_house", "gav_wireless", "gav_workshop", "gav_power")):
                continue
            planes = {}
            for key, (P, _, _, I) in m.parts.items():
                for q in np.array(P)[np.array(I)]:
                    n = np.cross(q[1] - q[0], q[2] - q[0])
                    size = np.linalg.norm(n)
                    if size > 0.004:
                        n = n / size
                        planes.setdefault((*(np.round(n, 2) + 0.0), round(float(n @ q[0]) / 0.004)), []).append((key.split("~")[0], q, n))
            for group in planes.values():
                for i, (mat, a, n) in enumerate(group):
                    for other, b, _ in group[:i]:
                        if other == mat:
                            continue
                        a_, b_ = (q.mean(0) + (q - q.mean(0)) * 0.97 for q in (a, b))
                        axes = [np.cross(n, q[(e + 1) % 3] - q[e]) for q in (a_, b_) for e in range(3)]
                        apart = any((a_ @ x).max() <= (b_ @ x).min() or (b_ @ x).max() <= (a_ @ x).min() for x in axes)
                        self.assertTrue(apart, f"{m.name}: {mat} and {other} at {a.mean(0).round(2)}")


class Drum(unittest.TestCase):
    def test_wears_the_barrel_photo_once_round_and_faces_out(self):
        import make_objects as mo
        m = mo.Mesh("t")
        m.drum((0, 0, 0))
        for P, N, UV, I in m.parts.values():
            P, N, UV = np.array(P), np.array(N), np.array(UV)
            for a, b, c in I:
                self.assertGreater(np.dot(np.cross(P[b] - P[a], P[c] - P[a]), N[a]), 0)
        side = next(v for k, v in m.parts.items() if k.startswith("drum"))
        self.assertAlmostEqual(np.ptp(np.array(side[2])[:, 0]), 0.5)        # one of the stored texture's two photos


class Lockers(unittest.TestCase):
    def test_every_house_locker_has_wall_behind_its_whole_open_back(self):
        import caves
        import make_objects as mo
        from bake_gavutu import FRONT_NZ, INTERIORS
        houses = {"gav_house_long": mo.house("a", L=20.0, W=7.0, veranda=2.5, doors=(-5.0, 5.0)),
                  "gav_house_medium": mo.house("b", L=12.0, W=7.0, veranda=2.0, doors=(0.0,)),
                  "gav_house_small": mo.house("c", L=6.0, W=4.5, veranda=0.0, stumps=0.6, wall_h=2.5, doors=(0.0,)),
                  "gav_house_square": mo.hip_house()}
        for name, (floor, _, rows) in INTERIORS.items():
            for item, _, x, z, facing, _ in rows:
                if item not in ("mediclocker", "mililocker_m1"):
                    continue
                tris = np.concatenate([np.array(P)[np.array(I)] for P, _, _, I in houses[name].parts.values()])
                back = np.array([facing[0], 0.0, facing[1]]) * (-1.0 if item in FRONT_NZ else 1.0)
                side = np.array([back[2], 0.0, -back[0]])
                at = [np.array([x, floor + y, z]) + back * 0.36 + side * u for u in (-0.8, -0.4, 0, 0.4, 0.8)
                      for y in (0.3, 1.0, 1.5, 2.1)]
                self.assertLess(caves.first_hit(tris, at, [back] * len(at)).max(), 0.06, f"{item} in {name}")


class FirstHit(unittest.TestCase):
    def test_measures_to_the_rock_facing_it(self):
        import caves
        wall = np.array([[[-50, -50, 3.0], [50, -50, 3.0], [0, 50, 3.0]]])[:, ::-1]
        d = caves.first_hit(wall, [[0.1, 0.0, 0.0], [0.1, 0.0, 6.0]], [[0, 0, 1.0], [0, 0, -1.0]])
        self.assertAlmostEqual(d[0], 3.0)
        self.assertEqual(d[1], np.inf, "its back is not rock")


class MergeHoles(unittest.TestCase):
    def test_two_rasters_on_one_grid(self):
        sys.path.insert(0, str(HERE))
        from bake_gavutu import merge_holes
        a = {"x0": 100.0, "zn0": 50.0, "res": 0.5, "w": 4, "h": 3, "roof": 1.5, "rows": [[0, 1, 3, 2], [2, 0, 4, 1]]}
        b = {"x0": 98.5, "zn0": 60.0, "res": 0.5, "w": 2, "h": 2, "roof": 1.5, "rows": [[1, 0, 2, 2]]}
        m = merge_holes([a, b])
        self.assertEqual((m["x0"], m["zn0"], m["w"], m["h"]), (98.5, 50.0, 7, 22))
        self.assertIn([0, 4, 6, 2], m["rows"])
        self.assertIn([2, 3, 7, 1], m["rows"])
        self.assertIn([21, 0, 2, 2], m["rows"])
        self.assertIs(merge_holes([a]), a)
        self.assertIsNone(merge_holes([]))


class Backdrop(unittest.TestCase):
    def test_the_far_land_is_outside_the_square_drawn_far_to_near_and_faces_up(self):
        import backdrop
        # land everywhere: what is left out is the square's doing
        P, tris, dist = backdrop.rings(lambda lat, lon: np.full(np.shape(lat), 200.0), {"nw": (0, 0), "se": (-0.0185, 0.0185)})
        self.assertGreaterEqual(np.maximum(abs(P[:, 0] - 1024), abs(P[:, 2] + 1024)).min(), 1024)
        inner = dist[tris].min(1)
        self.assertTrue((np.diff(inner) <= 0.1).all(), "a nearer ridge is drawn over a farther one")
        n = np.cross(P[tris[:, 1]] - P[tris[:, 0]], P[tris[:, 2]] - P[tris[:, 0]])
        self.assertGreater(n[:, 1].min(), 0)
        self.assertLess(P[dist > 60_000][:, 1].max(), 40.0, "60 km out, 200 m of land is under the horizon")
        doc, data = backdrop.gltf((0, 1, 0))
        self.assertEqual((doc["nodes"][0]["extras"]["kind"], doc["buffers"][0]["byteLength"]), ("backdrop", len(data)))


class NightLamps(unittest.TestCase):
    def test_each_lamp_hangs_a_light_under_its_own_shade(self):
        import bake_gavutu as bg
        import make_objects as mo
        lamps = {m.name: m for m in mo.lamps()}
        self.assertEqual(set(lamps), {"gav_lamp_pendant", "gav_lamp_reflector", "gav_lamp_pole", "gav_lamp_cave"})
        for m in lamps.values():
            (c, spec), = m.lights
            doc, _ = m.gltf()
            node = next(n for n in doc["nodes"] if "lampLight" in n.get("extras", {}))
            self.assertEqual(node["translation"], list(c))
            self.assertTrue(4.0 <= spec["range"] <= 16.0 and 0 < spec["power"] <= 8.0, m.name)
            self.assertIn("gav_lamp_glow", [mt["name"] for mt in doc["materials"]], "the viewer lights the bulb by this name")
            glow = np.array(m.parts["lamp_glow"][0])
            self.assertLess(np.linalg.norm(glow.mean(0) - c), 0.12, f"{m.name}: its light sits in its bulb")
            # a small fitting: the shade the shadow camera's near plane (0.45 m) skips, the drop or the arm behind it
            below = np.array([p for k, v in m.parts.items() for p in v[0]])
            self.assertLess(np.linalg.norm(below - c, axis=1).max(), 1.1 if m.name != "gav_lamp_pole" else 1.6)
        self.assertLessEqual(set(v[0] for v in bg.LAMPS_IN.values()), set(lamps))
        houses = {m.name: m for m in mo.build_meshes()}
        for name, (_, floor, spots) in bg.LAMPS_IN.items():
            for lx, lz, top in spots:
                gap = _over(houses[name], lx, lz, floor + top) - (floor + top)
                self.assertTrue(-0.02 < gap < 0.12, f"{name} lamp at ({lx}, {lz}) hangs {gap:.2f} m under the roof")


def _over(m, x, z, y0):
    """The lowest surface of mesh `m` over (x, z) from height `y0 - 0.05` up."""
    best = np.inf
    for v, _, _, f in m.parts.values():
        v, f = np.asarray(v, float), np.asarray(f, int)
        a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
        d = (b[:, 2] - c[:, 2]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 2] - c[:, 2])
        ok = np.abs(d) > 1e-9
        d = np.where(ok, d, 1)
        w1 = ((b[:, 2] - c[:, 2]) * (x - c[:, 0]) + (c[:, 0] - b[:, 0]) * (z - c[:, 2])) / d
        w2 = ((c[:, 2] - a[:, 2]) * (x - c[:, 0]) + (a[:, 0] - c[:, 0]) * (z - c[:, 2])) / d
        w3 = 1 - w1 - w2
        y = (w1 * a[:, 1] + w2 * b[:, 1] + w3 * c[:, 1])[ok & (w1 >= -1e-6) & (w2 >= -1e-6) & (w3 >= -1e-6)]
        y = y[y > y0 - 0.05]
        if len(y):
            best = min(best, y.min())
    return best


if __name__ == "__main__":
    unittest.main()
