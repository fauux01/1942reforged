"""`viewer-4x/bot-crowd.js` (features/crowd-soldiers): a far man drawn from the crowd's shared buffers stands exactly
where three's own skinning puts him, blends from his last pose to his newest, and shares one draw with his kit."""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "bot_crowd_harness.mjs"


class BotCrowdTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        out = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60)
        if out.returncode:
            raise AssertionError(out.stderr)
        cls.r = json.loads(out.stdout.strip().splitlines()[-1])

    def test_waits_for_its_shader(self) -> None:
        self.assertFalse(self.r["early"])
        self.assertTrue(self.r["ready"])

    def test_drawn_where_he_is_skinned(self) -> None:
        for off in self.r["first"]:
            self.assertLess(off, 1e-3)

    def test_one_draw_a_kit(self) -> None:
        self.assertEqual(self.r["together"], {"meshes": 1, "men": 2})
        self.assertTrue(self.r["hidden"])

    def test_blends_from_the_last_pose_to_the_newest(self) -> None:
        self.assertGreater(self.r["moved"], 0.1)
        self.assertLess(self.r["atOld"], 1e-3)
        self.assertLess(self.r["atNew"], 1e-3)

    def test_no_stale_pose_when_he_comes_back_into_view(self) -> None:
        self.assertLess(self.r["back"], 1e-3)


if __name__ == "__main__":
    unittest.main()
