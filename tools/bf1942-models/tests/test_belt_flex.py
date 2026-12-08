"""Tank belts that ride their road wheels (viewer-4x/belt-flex.js,
features/play-fixes-2026-11-29 section 8). `belt_flex_harness.mjs` drives
`beltWeights` in node."""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "belt_flex_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class BeltFlexTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60)
        if run.returncode != 0:
            raise AssertionError(run.stderr)
        cls.w = json.loads(run.stdout)

    def test_the_bottom_run_follows_the_wheels_either_side(self) -> None:
        self.assertEqual(self.w[0], {"a": 0, "b": 1, "wa": 0.5, "wb": 0.5})
        self.assertEqual(self.w[1], {"a": 1, "b": 2, "wa": 0.75, "wb": 0.25})

    def test_the_top_run_stays(self) -> None:
        self.assertEqual(self.w[2]["wa"] + self.w[2]["wb"], 0)

    def test_it_fades_over_the_axles_and_past_the_end_wheels(self) -> None:
        self.assertAlmostEqual(self.w[3]["wa"] + self.w[3]["wb"], 0.5, places=2)
        self.assertAlmostEqual(self.w[4]["wa"], 0.5, places=2)
        self.assertEqual(self.w[5]["wa"] + self.w[5]["wb"], 0)


if __name__ == "__main__":
    unittest.main()
