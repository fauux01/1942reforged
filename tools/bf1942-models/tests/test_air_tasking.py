"""The air war's local mod (viewer-4x/air-tasking.js, features/bot-air-war).

Pilots are told of their side's fresh sightings (fighters take aircraft
first, bombers hulls), bombs on a ground target are a level run released
where they land on it, and a bot pilot waits on the ground for the men
walking to his plane, at most `crewWaitMax` s. `air_tasking_harness.mjs`
drives the module in node.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "air_tasking_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class AirTaskingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60)
        if run.returncode != 0:
            raise AssertionError(run.stderr)
        cls.out = json.loads(run.stdout)

    def test_the_bomb_leaves_where_it_lands_on_the_target(self) -> None:
        run = self.out["run"]
        self.assertGreater(run["fired"], 0)
        tol = self.out["tolerance"]
        self.assertLessEqual(abs(run["first"] - run["expected"]), tol + 2)
        self.assertLessEqual(abs(run["last"] - run["expected"]), tol + 2)
        self.assertIsNotNone(run["broke"])            # goes round after the pass
        self.assertGreater(run["broke"], 0)            # once the target is behind

    def test_a_bot_updated_seldom_still_lets_go_in_time(self) -> None:
        coarse = self.out["coarse"]
        self.assertGreater(coarse["fired"], 0)
        self.assertLessEqual(abs(coarse["first"] - coarse["expected"]), coarse["step"])

    def test_a_moving_target_is_led(self) -> None:
        moving = self.out["moving"]
        self.assertIsNotNone(moving["landsAt"])
        self.assertLessEqual(abs(moving["landsAt"] - moving["targetThen"]), 6)

    def test_an_unlined_run_does_not_bomb_and_goes_round(self) -> None:
        self.assertEqual(self.out["offset"]["fired"], 0)
        self.assertTrue(self.out["offset"]["broke"])

    def test_the_radio_orders_fighters_and_bombers(self) -> None:
        self.assertEqual(self.out["fighter"], ["air:plane", "hull:tank"])
        self.assertEqual(self.out["bomber"], ["hull:tank", "man:man"])
        self.assertIsNone(self.out["bomberAgain"])
        self.assertIsNone(self.out["seeing"])
        self.assertEqual(self.out["radioedRecord"], {"seen": False, "lost": True, "radioed": True})

    def test_the_pilot_waits_only_for_men_walking_to_him_on_the_ground(self) -> None:
        wait = self.out["wait"]
        self.assertTrue(wait["walking"])
        self.assertFalse(wait["late"])
        self.assertFalse(wait["airborne"])
        self.assertFalse(wait["nobody"])


if __name__ == "__main__":
    unittest.main()
