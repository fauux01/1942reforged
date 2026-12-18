"""A body lying on a moving deck rides it (viewer-4x/deck-ride.js).

On Midway the dead fell off the ships once they turned: the ride's jump test
read the frame's move matrix, whose translation holds the turn about the
world's origin, and a ship 4 km out turning 0.07 deg in a frame read as a 5 m
jump. `deck_ride_harness.mjs` sails a ship there for 20 s.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "deck_ride_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class DeckRideTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60)
        if run.returncode != 0:
            raise AssertionError(run.stderr)
        cls.out = json.loads(run.stdout)

    def test_a_turning_ship_far_out_keeps_its_dead(self) -> None:
        self.assertTrue(self.out["turning"]["rode"])
        self.assertLess(self.out["turning"]["error"], 1e-3)

    def test_a_hull_put_back_on_its_pad_ends_the_ride(self) -> None:
        self.assertFalse(self.out["jumped"])


if __name__ == "__main__":
    unittest.main()
