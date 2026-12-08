"""The road wheels' seat on their belt (viewer-4x/belt-flex.js `beltSeat`,
features/play-fixes-2026-11-30 section 4): a parked tank's road wheels drawn
at their springs' full length hung through the belt. `belt_seat_harness.mjs`
drives `beltSeat` in node."""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "belt_seat_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class BeltSeatTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60)
        if run.returncode != 0:
            raise AssertionError(run.stderr)
        cls.s = json.loads(run.stdout)

    def test_the_wheels_rise_onto_the_inside_of_the_run(self) -> None:
        self.assertAlmostEqual(self.s["panzer"], 0.266, places=3)

    def test_a_guide_horn_is_not_the_run(self) -> None:
        self.assertAlmostEqual(self.s["horn"], 0.266, places=3)

    def test_wheels_already_on_the_run_are_left(self) -> None:
        self.assertEqual(self.s["seated"], 0)
        self.assertEqual(self.s["empty"], 0)

    def test_a_dummy_of_another_size_is_left_out(self) -> None:
        self.assertAlmostEqual(self.s["dummy"], 0.266, places=3)


if __name__ == "__main__":
    unittest.main()
