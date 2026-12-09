"""Two periodic hitches in `viewer-4x` (features/shader-recompile-stutter).

A player on a fast Windows PC reported the game "stutters like every 10
seconds". Two causes were measured on Berlin with 32 bots:

* shader programs thrown away and compiled again as materials came and went
  (a kit helmet's every couple of seconds): `program-keeper.js` now pins each
  program once, so it is compiled once per page;
* the frame pacer stepping up to the screen's rate on the CPU's cost alone and
  back down when the GPU could not keep up, every three seconds forever:
  `frame-pacing.js` now blocks a step that failed for 10 s, doubling to 60.

The harness runs both modules under node with a stand-in program list and a
simulated 120 Hz screen whose GPU cannot exceed 60 frames a second.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VIEWER = ROOT / "viewer-4x"
HARNESS = Path(__file__).resolve().parent / "frame_hitch_harness.mjs"
MODULES = ("frame-pacing.js", "program-keeper.js")


def run_harness() -> dict:
    if shutil.which("node") is None:
        raise unittest.SkipTest("node is not installed")
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        for module in MODULES:
            shutil.copyfile(VIEWER / module, work / module)
        (work / "package.json").write_text('{"type":"module"}\n')
        shutil.copyfile(HARNESS, work / "harness.mjs")
        proc = subprocess.run(["node", str(work / "harness.mjs")],
                              capture_output=True, text=True, timeout=60)
    if proc.returncode != 0:
        raise AssertionError(f"harness failed:\n{proc.stderr}")
    return json.loads(proc.stdout)


class FrameHitchTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.out = run_harness()

    def test_a_helmet_made_ten_times_is_compiled_once(self) -> None:
        self.assertEqual(10, self.out["bareCompiles"], "three.js alone recompiles each time")
        keeper = self.out["keeper"]
        self.assertEqual(1, keeper["compiles"])
        self.assertEqual(1, keeper["live"])
        self.assertEqual(1, keeper["stats"]["pinned"])

    def test_the_keeper_stops_at_its_cap(self) -> None:
        capped = self.out["keeperCapped"]
        self.assertEqual(3, capped["pinned"])
        self.assertTrue(capped["capped"])
        self.assertEqual(3, self.out["capAt"])

    def test_a_gpu_limited_beat_stops_flipping(self) -> None:
        limited = self.out["limited"]
        # Every 3 s for two minutes was some 80 changes; the backoff leaves a
        # handful, and none to speak of in the last half minute.
        self.assertLessEqual(limited["changes"], 16, limited["first"])
        self.assertLessEqual(limited["last30"], 2, limited)

    def test_a_machine_that_keeps_up_runs_at_the_screens_rate(self) -> None:
        free = self.out["free"]
        self.assertAlmostEqual(1000 / 120, free["final"], places=1)
        self.assertLessEqual(free["changes"], 3)

    def test_pacing_never_costs_frames(self) -> None:
        # features/performance-60fps: the old pacer drew 73.8 here against 94.6 unpaced.
        loose = self.out["loose"]
        self.assertGreaterEqual(loose["paced"], loose["unpaced"] * 0.97, loose)


if __name__ == "__main__":
    unittest.main()
