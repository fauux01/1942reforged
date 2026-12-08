"""OPTIONS > VIDEO's SURFACE DETAIL row (`level-shading.js`).

The row is the switch for the page's own surface work: the engine's specular
term, the terrain grain's relief and the crevice shading in its alpha. It has
to reach all three live, clamp a bad stored value, and stand down when a URL
knob names one of them (a `?` link has to reproduce exactly what it says).
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "surface_detail_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class SurfaceDetailTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True,
                             timeout=120)
        if run.returncode != 0:
            raise AssertionError(run.stderr[-2000:])
        cls.out = json.loads(run.stdout.strip().splitlines()[-1])

    def test_the_row_is_a_switch(self):
        self.assertTrue(self.out["did"])
        self.assertEqual(self.out["off"], {"specular": 0, "relief": 0, "cavity": 0})

    def test_low_and_high_move_all_three(self):
        self.assertEqual(self.out["low"], {"specular": 0.7, "relief": 0.8, "cavity": 0.35})
        self.assertEqual(self.out["high"], {"specular": 1, "relief": 1.5, "cavity": 0.6})

    def test_a_stored_value_outside_the_row_clamps(self):
        self.assertEqual(self.out["clampedHigh"], self.out["high"])
        self.assertEqual(self.out["clampedOff"], self.out["off"])


if __name__ == "__main__":
    unittest.main()
