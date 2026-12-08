"""The bots' respawn waves on every way the page reaches the referee.

Retail stands a dead player up on the first `serverSpawnTime` boundary (15 s)
at least `serverSpawnDelay` (5 s) after his death (`spawn-timer.js`). The
bots' wave clock moved only in `referee.tick`; the page reaches the referee
through `bodyBefore` (its AI worker) or `passBegin` (its split pass), so on
the page a dead bot never stood up again and the battle emptied out within a
couple of minutes (the owner, 2026-11-27). `bot_respawn_waves_harness.mjs`
kills a bot on a synthetic match and drives each path.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "bot_respawn_waves_harness.mjs"


class RespawnWaveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        out = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=300, check=False)
        if out.returncode != 0:
            raise AssertionError(out.stderr)
        cls.out = json.loads(out.stdout.strip().splitlines()[-1])

    def check(self, path: str) -> None:
        r = self.out[path]
        self.assertTrue(r["before"], f"{path}: the bot was not alive before the kill")
        self.assertIsNotNone(r["back"], f"{path}: the bot never stood up again")
        # The first 15 s boundary at least 5 s after the death.
        self.assertGreaterEqual(r["waited"], 5)
        self.assertLessEqual(r["waited"], 20 + 1e-6)
        self.assertAlmostEqual(r["back"] % 15, 0, delta=0.05)

    def test_the_headless_runners_tick(self) -> None:
        self.check("tick")

    def test_the_pages_ai_worker_path(self) -> None:
        self.check("bodyBefore")

    def test_the_pages_split_pass(self) -> None:
        self.check("passBegin")


if __name__ == "__main__":
    unittest.main()
