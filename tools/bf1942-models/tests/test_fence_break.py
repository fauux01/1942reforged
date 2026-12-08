"""The wooden fence that breaks (viewer-4x/fence-break.js, features/breakable-fences).
`fence_break_harness.mjs` drives it in node on a made-up level."""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "fence_break_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class FenceBreakTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60)
        if run.returncode != 0:
            raise AssertionError(run.stderr)
        cls.r = json.loads(run.stdout)

    def test_it_finds_the_fence_and_hooks_the_collider(self) -> None:
        self.assertEqual(self.r["found"], 3)
        self.assertTrue(self.r["hookSet"])
        self.assertFalse(self.r["otherOwner"])

    def test_a_slow_hull_is_stopped_and_a_fast_one_goes_through(self) -> None:
        self.assertFalse(self.r["slow"])
        self.assertTrue(self.r["slowStanding"])
        self.assertTrue(self.r["fast"])
        self.assertEqual(self.r["afterFast"], {"fenceOut": True, "lodOut": True, "disabled": True, "pieces": 2})
        self.assertTrue(self.r["leftover"])

    def test_the_pieces_come_to_rest_on_the_ground(self) -> None:
        self.assertEqual(self.r["pieceMeshes"], 2)
        self.assertGreater(self.r["restMinY"], -0.05)
        self.assertLess(self.r["restMaxBottom"], 0.05)

    def test_a_new_round_stands_it_again(self) -> None:
        self.assertEqual(self.r["reset"], {"fenceBack": True, "lodBack": True, "enabled": True, "pieces": 0})

    def test_props_go_by_the_hulls_mass(self) -> None:
        self.assertEqual(self.r["kinds"], {"fences": 1, "props": 2})
        self.assertTrue(self.r["jeepBarrel"])
        self.assertFalse(self.r["jeepPole"])
        self.assertTrue(self.r["poleStandsForJeep"])
        self.assertTrue(self.r["tankPole"])

    def test_a_blast_throws_a_barrel_not_a_pole(self) -> None:
        self.assertTrue(self.r["blastPole"])
        self.assertTrue(self.r["blastBarrel"])

    def test_a_toppled_pole_lies_down_drawn_without_its_collision(self) -> None:
        self.assertEqual(self.r["poleMeshes"], 1)
        self.assertLess(self.r["poleLies"], 1.0)
        self.assertGreater(self.r["poleAboveGround"], -0.6)

    def test_a_pole_goes_over_at_its_foot_not_thrown(self) -> None:
        x0, x1, z0, z1 = self.r["poleSpan"]
        self.assertGreater(x0, 299.0)
        self.assertLess(x0, 300.6)
        self.assertGreater(x1, 306.0)
        self.assertLess(x1, 308.5)
        self.assertLess(max(abs(z0), abs(z1)), 0.5)

    def test_rounds_by_kind_and_blasts_by_reach(self) -> None:
        self.assertTrue(self.r["mgBeforeLast"])
        self.assertTrue(self.r["missStanding"])
        self.assertTrue(self.r["mgLast"])
        self.assertTrue(self.r["heavyOnce"])
        self.assertTrue(self.r["blastFar"])
        self.assertTrue(self.r["blastNear"])


if __name__ == "__main__":
    unittest.main()
