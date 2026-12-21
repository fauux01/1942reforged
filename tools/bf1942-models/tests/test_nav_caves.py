"""`viewer-4x/nav-caves.js`: the bots' way through a level's caves, under the map's one height a cell
(features/gavutu-tanambogo, "Bots").

A synthetic cave: a hall at the origin, two tunnels out to two portals. The module imports nothing, so it is copied
into a temp dir with a small node script that prints what it plans.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

MODULE = Path(__file__).resolve().parents[1] / "viewer-4x" / "nav-caves.js"
SCRIPT = r"""
import { buildCaveRoutes } from './nav-caves.mjs';
const caves = [{ name: 'test', flag: 'Hall', halls: [[0, 10, 0, 6]],
  lines: [[[0, 10, 0], [10, 10, 0], [20, 11, 0], [30, 12, 0]], [[0, 10, 0], [0, 10, -15], [0, 9, -30]]],
  mouths: [{ name: 'east', face: [30, 12, 0], out: [36, 12, 0] }, { name: 'north', face: [0, 9, -30], out: [0, 9, -36] }] }];
const C = buildCaveRoutes(caves);
const r = p => p && p.map(q => q.map(v => Math.round(v)));
console.log(JSON.stringify({
  none: buildCaveRoutes([]),
  insideTunnel: C.inside([20, 11.5, 0.8]), insideHall: C.inside([2, 10.3, 2]),
  overHill: C.inside([20, 30, 0]), farOff: C.inside([200, 10, 0]),
  goalHall: !!C.goalIn([1, 40, 1]), goalOut: !!C.goalIn([40, 12, 0]),
  entryEast: C.entry([60, 12, 0], [0, 40, 0])?.name, entryNorth: C.entry([0, 9, -70], [0, 40, 0])?.name,
  inFromEast: r(C.plan([36, 12, 0], [0, 40, 0], C.entry([60, 12, 0], [0, 40, 0]))),
  outNorth: r(C.plan([0, 10, 0], [5, 9, -90])),
}));
"""


class NavCaves(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            shutil.copyfile(MODULE, work / "nav-caves.mjs")
            (work / "run.mjs").write_text(SCRIPT)
            proc = subprocess.run(["node", str(work / "run.mjs")], capture_output=True, text=True, timeout=60)
        if proc.returncode != 0:
            raise AssertionError(proc.stderr)
        cls.out = json.loads(proc.stdout)

    def test_a_level_without_caves_has_no_router(self):
        self.assertIsNone(self.out["none"])

    def test_inside_is_the_tunnel_floor_and_the_hall_not_the_hill_over_them(self):
        self.assertTrue(self.out["insideTunnel"])
        self.assertTrue(self.out["insideHall"])
        self.assertFalse(self.out["overHill"])
        self.assertFalse(self.out["farOff"])

    def test_an_order_point_over_the_hall_is_a_goal_in_it(self):
        self.assertTrue(self.out["goalHall"])
        self.assertFalse(self.out["goalOut"])

    def test_the_portal_to_go_in_by_is_the_nearer_walk(self):
        self.assertEqual(self.out["entryEast"], "east")
        self.assertEqual(self.out["entryNorth"], "north")

    def test_in_by_a_portal_down_the_tunnel_to_the_hall(self):
        self.assertEqual(self.out["inFromEast"], [[36, 12, 0], [30, 12, 0], [20, 11, 0], [10, 10, 0], [0, 10, 0]])

    def test_out_by_the_portal_nearest_the_goal_onto_its_apron(self):
        self.assertEqual(self.out["outNorth"], [[0, 10, 0], [0, 10, -15], [0, 9, -30], [0, 9, -36]])


if __name__ == "__main__":
    unittest.main()
