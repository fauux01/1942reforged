"""The procedural first-person muzzle flash's dice and kick spring.

Driven under node through the real `viewer/muzzle-roll.js` by
`tests/muzzle_fx_harness.mjs`. See `features/muzzle-fx`.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "muzzle_fx_harness.mjs"
# watches: viewer-4x/muzzle-roll.js

_RESULT: dict | None = None


def result() -> dict:
    global _RESULT
    if _RESULT is None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        proc = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=120)
        if proc.returncode != 0:
            raise AssertionError(f"harness failed:\n{proc.stderr}")
        _RESULT = json.loads(proc.stdout.strip().splitlines()[-1])
    return _RESULT


class RollTests(unittest.TestCase):
    def test_every_roll_is_finite_and_inside_its_preset(self) -> None:
        for kind, r in result()["kinds"].items():
            with self.subTest(kind):
                self.assertEqual(0, r["bad"])
                self.assertEqual(0, r["outside"])

    def test_shots_do_not_repeat(self) -> None:
        for kind, r in result()["kinds"].items():
            with self.subTest(kind):
                self.assertGreater(r["distinct"], 500)

    def test_overrides_pick_by_weapon_name(self) -> None:
        o = result()["overrides"]
        self.assertTrue(o["bolt"])
        self.assertIsNone(o["none"])


class KickTests(unittest.TestCase):
    def test_the_spring_kicks_back_and_settles_at_any_frame_rate(self) -> None:
        for fps, s in result()["spring"].items():
            with self.subTest(fps):
                self.assertGreater(s["peak"], 0.2 * s["shot"])
                self.assertLess(s["peak"], 3 * s["shot"])
                self.assertLess(s["rest"], 1e-3)

    def test_aiming_down_the_sights_passes_on_a_share(self) -> None:
        self.assertLess(result()["adsShare"], 0.5)


if __name__ == "__main__":
    unittest.main()
