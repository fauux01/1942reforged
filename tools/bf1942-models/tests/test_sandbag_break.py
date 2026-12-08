"""The sandbag walls that lose bags (viewer-4x/sandbag-break.js, features/breakable-sandbags).
`sandbag_break_harness.mjs` drives it in node on a made-up level with a real
collision index and the owner's own per-bag files."""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "sandbag_break_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class SandbagBreakTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=120)
        if run.returncode != 0:
            raise AssertionError(run.stderr)
        cls.r = json.loads(run.stdout)

    def test_the_owners_files_make_kits_with_nothing_floating(self) -> None:
        expect = {"sandbagi_m1": 137, "sandbagl_m1": 126, "sandbagu_m1": 149,
                  "sandbag_2m_m1": 22, "sandbag_2m_xp2_m1": 22}
        for t, bags in expect.items():
            k = self.r["kits"][t]
            self.assertEqual(k["bags"], bags, t)
            self.assertEqual(k["floating"], 0, t)
            self.assertLess(k["chunks"], bags, t)

    def test_small_arms_do_nothing(self) -> None:
        self.assertEqual(self.r["found"], 1)
        self.assertTrue(self.r["kitLoaded"])
        self.assertTrue(self.r["rifleUntouched"])

    def test_a_jeep_is_stopped_and_takes_more_bags_the_faster_it_hits(self) -> None:
        self.assertFalse(self.r["jeepSlow"])
        self.assertFalse(self.r["jeepFast"])
        self.assertTrue(1 <= self.r["jeepTook"] <= 4)
        self.assertFalse(self.r["jeepAgain"])
        self.assertEqual(self.r["jeepTookAgain"], self.r["jeepTook"])
        # Flat out it takes several, and the bags they held, and is still stopped.
        self.assertFalse(self.r["jeepFull"])
        self.assertGreaterEqual(self.r["jeepFullTook"], 5)

    def test_a_damaged_wall_turns_over_and_what_stands_stays_solid(self) -> None:
        self.assertEqual(self.r["turned"], {"wallOut": True, "lodOut": True, "mesh": True, "aiSolid": True})
        self.assertTrue(self.r["bakedBeforeTick"])
        self.assertEqual(self.r["afterTick"], {"bakedOff": True, "chunks": 12})
        self.assertTrue(self.r["standingHit"]["chunk"])
        # A round meets the chunk on its near face, as it does the baked hull.
        self.assertLess(self.r["standingHit"]["z"], 49.9)

    def test_a_slow_hull_on_a_whole_wall_is_stopped_wherever_it_touches(self) -> None:
        self.assertFalse(self.r["slowLip"])
        self.assertTrue(self.r["lipUntouched"])

    def test_heavy_fire_wears_a_bag_and_what_it_held_comes_down(self) -> None:
        self.assertEqual(self.r["heavyRounds"], 10)
        self.assertTrue(self.r["loneFell"])
        self.assertTrue(self.r["handMgScuffs"])

    def test_a_new_round_stands_it_again(self) -> None:
        self.assertEqual(self.r["resetBack"], {"wall": True, "lod": True, "baked": True, "chunksOff": True, "hp": True})

    def test_a_grenade_takes_a_few_a_bomb_the_lot_and_the_gun(self) -> None:
        self.assertTrue(2 <= self.r["grenade"] <= 8)
        self.assertEqual(self.r["gunAfterGrenade"], 0)
        self.assertEqual(self.r["bomb"], {"gone": 22, "of": 22, "dust": True})
        self.assertTrue(self.r["gunWrecked"])
        self.assertTrue(self.r["aiGone"])
        self.assertTrue(self.r["bombThrough"])

    def test_a_tank_ploughs_through(self) -> None:
        self.assertTrue(self.r["tank"])
        self.assertGreater(self.r["tankTook"], 4)
        self.assertTrue(self.r["tankLeftover"])

    def test_an_ap_shot_goes_through_and_he_does_not(self) -> None:
        self.assertTrue(self.r["heNotPassed"])
        self.assertTrue(self.r["apPassed"])
        self.assertGreater(self.r["apTook"], 0)
        self.assertLess(self.r["apTook"], 8)

    def test_through_the_rounds_own_sweep_ap_goes_on_and_he_stops(self) -> None:
        self.assertEqual(self.r["sweepHe"]["owner"], 0)
        self.assertAlmostEqual(self.r["sweepHe"]["z"], 49.82, places=1)
        self.assertEqual(self.r["sweepAp"]["owner"], self.r["targetOwner"])
        self.assertAlmostEqual(self.r["sweepAp"]["z"], 52.75, places=1)
        self.assertGreater(self.r["sweepApTook"], 0)

    def test_near_walls_are_the_owners_model_far_ones_baked(self) -> None:
        r = self.r
        self.assertEqual(r["nearFar"], {"baked": True, "lod": True, "instances": 0})
        self.assertEqual(r["nearClose"], {"baked": False, "lod": False, "instances": 1})
        # Inside the gap it stays as it was: no flicker on the line.
        self.assertEqual(r["nearInGap"], {"baked": False, "lod": False, "instances": 1})
        self.assertEqual(r["nearLeft"], {"baked": True, "lod": True, "instances": 0})
        self.assertEqual(r["nearBack"], {"baked": False, "lod": False, "instances": 1})
        self.assertEqual(r["nearHit"], {"baked": False, "lod": False, "instances": 0, "own": True})
        self.assertEqual(r["nearReset"], {"baked": False, "lod": False, "instances": 1, "own": False})
        self.assertEqual(r["nearStat"], 1)

    def test_fallen_bags_lie_on_the_ground(self) -> None:
        self.assertGreater(self.r["bagsLying"], 0)
        self.assertGreater(self.r["bagLowMin"], -0.05)
        self.assertLess(self.r["bagLowMax"], 0.05)


if __name__ == "__main__":
    unittest.main()
