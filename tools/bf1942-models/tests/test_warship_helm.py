"""A warship's bot captain takes station off the islands (viewer-4x/carrier-helm.js).

On Midway both destroyers sailed out of the combat area and were lost there:
a carrier's captain had a patrol of his own, a destroyer's followed the stock
plan wherever it led. `WARSHIP_HELM` puts her in open water between
`standOff` and `stationRadius` of the nearest flag her side does not hold,
inside the combat area. `warship_helm_harness.mjs` drives it in node.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "warship_helm_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class WarshipHelmTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60)
        if run.returncode != 0:
            raise AssertionError(run.stderr)
        cls.out = json.loads(run.stdout)

    def test_she_takes_station_off_the_enemy_flag(self) -> None:
        self.assertGreaterEqual(self.out["nearest"], 350)
        self.assertLessEqual(self.out["farthest"], 900)

    def test_she_stays_inside_the_combat_area(self) -> None:
        self.assertEqual(self.out["outside"], 0)
        self.assertLessEqual(self.out["edgeNearest"], 900)

    def test_a_level_with_no_rectangle_is_bounded_by_its_terrain(self) -> None:
        self.assertEqual(self.out["offTerrain"], 0)

    def test_only_a_warship_helm_takes_station(self) -> None:
        self.assertTrue(self.out["warship"])
        self.assertFalse(self.out["boat"])
        self.assertFalse(self.out["carrierIsWarship"])
        self.assertTrue(self.out["carrier"])


if __name__ == "__main__":
    unittest.main()
