"""A man on a moving deck stands on her collision where her node is now.

On Midway the deck under a man on the Fletcher was published once a frame,
after the frame had drawn her part way between ticks: each tick he stood on a
deck a varying share of a tick behind, and bounced 1-8 cm. `carryOnHull` now
asks the world (`deckMoved`, hull-bodies.js `republishHull`) to republish the
deck before he steps on it, whenever she has moved since the last publish.
`hull_ride_publish_harness.mjs` carries two men over two ticks.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "hull_ride_publish_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class HullRidePublishTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60)
        if run.returncode != 0:
            raise AssertionError(run.stderr)
        cls.out = json.loads(run.stdout)

    def test_two_men_on_a_deck_that_did_not_move_between_them_publish_it_once(self) -> None:
        self.assertEqual(self.out["sameTick"], 1)
        self.assertEqual(self.out["calls"], [[9, 4]])

    def test_a_deck_moved_between_two_men_is_published_again_for_the_second(self) -> None:
        self.assertEqual(self.out["between"]["publishes"], 2)
        self.assertAlmostEqual(self.out["between"]["last"], self.out["between"]["ship"], places=9)

    def test_he_is_carried_and_keeps_the_deck_he_rides(self) -> None:
        self.assertAlmostEqual(self.out["carried"], -2811.2, places=6)
        self.assertEqual(self.out["owner"], 4)


if __name__ == "__main__":
    unittest.main()
