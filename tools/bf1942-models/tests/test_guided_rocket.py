"""`viewer-4x/guided-rocket.js`: the Wasserfall's rocket, a round its firer flies.

The launcher's pull stands a `WasserfallRocket` from the pool the level
parked for it (`level-statics.js` `roundSpawnEntries`, `round-spawners.js`
`standVehicle`), seats the human in it off the rail at the launcher's 45 m/s,
lets it through what it was stood overlapping until it is clear
(`world-collider.js` `passThrough`), and puts him back in the launcher seat
on alt fire (`destroyVehicleWhenNoAmmo`), on E (`destroyOnExit`) and when it
is shot down (features/wasserfall-guided-rocket). Runs
`guided_rocket_harness.mjs` under node against a made-up page.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "guided_rocket_harness.mjs"


class GuidedRocketTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        result = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True,
                                timeout=120, check=False)
        if result.returncode != 0:
            raise AssertionError(result.stderr)
        cls.out = json.loads(result.stdout)

    def test_the_launcher_parks_a_magazine_of_rockets(self) -> None:
        self.assertEqual(self.out["entries"], [["WasserfallRocket", 1]])

    def test_a_body_passes_only_what_it_was_let_through(self) -> None:
        p = self.out["pass"]
        self.assertEqual(p["before"], [3, 4, 5])
        self.assertEqual(p["born"], [4, 5])
        self.assertEqual(p["during"], [3])
        self.assertEqual(p["after"], [3, 4, 5])

    def test_a_bot_or_a_room_fires_the_plain_shell(self) -> None:
        self.assertFalse(self.out["botPull"])
        self.assertFalse(self.out["roomPull"])

    def test_the_pull_stands_the_rocket_at_the_muzzle(self) -> None:
        self.assertTrue(self.out["pull"])
        self.assertEqual(self.out["standing"], [1, 0])
        self.assertEqual(self.out["stoodAt"], [0, 1, 0])
        # Through its launcher (owner 0) and what it was stood in (42).
        self.assertEqual(self.out["passes"], [[1, [0, 42]]])

    def test_he_flies_it_off_the_rail_at_the_launchers_velocity(self) -> None:
        self.assertEqual(self.out["seatBefore"], "Wasserfall")
        self.assertEqual(self.out["seatAfter"], "rocketA")
        self.assertEqual(self.out["drive"]["position"], [0, 1, 0])
        self.assertEqual(self.out["drive"]["velocity"], [0, 0, -45])
        self.assertEqual(self.out["drive"]["spin"], [0, 0, 0])
        self.assertEqual(self.out["flight"]["warheadAmmo"], 1)
        self.assertFalse(self.out["pullWhileFlying"])

    def test_the_spent_warhead_returns_him_and_destroys_the_rocket(self) -> None:
        d = self.out["detonate"]
        self.assertEqual((d["seat"], d["seatId"]), ("Wasserfall", "seat0"))
        self.assertEqual(d["rocketHit"], [[1e10, 7]])
        self.assertTrue(d["destroyed"])
        # The warhead's rounds still flying are credited to him; the launcher's
        # and the other rocket's guns are not stamped.
        self.assertEqual(d["firers"], [None, 7, None])
        self.assertEqual(self.out["freed"], [0, 0])
        self.assertEqual(self.out["passEnded"], [1, None])

    def test_e_returns_him_and_destroys_the_rocket(self) -> None:
        e = self.out["exit"]
        self.assertTrue(e["took"])
        self.assertEqual(e["seat"], "Wasserfall")
        self.assertTrue(e["destroyed"])
        self.assertFalse(self.out["exitAgain"])

    def test_shot_down_he_is_spared_into_the_launcher(self) -> None:
        c = self.out["crash"]
        self.assertFalse(c["other"])
        self.assertTrue(c["spared"])
        self.assertEqual(c["seat"], "Wasserfall")


if __name__ == "__main__":
    unittest.main()
