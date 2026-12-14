"""The moving crosshair spread (viewer-4x/move-spread.js,
features/moving-crosshair-spread). `move_spread_harness.mjs` asserts it in node."""

from __future__ import annotations

import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "move_spread_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class MoveSpreadTests(unittest.TestCase):
    def test_the_node_harness_passes(self) -> None:
        if not (HARNESS.parent.parent / "viewer-4x" / "move-spread.js").exists():
            raise unittest.SkipTest("viewer-4x/move-spread.js is not in the tree")
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60)
        self.assertEqual(0, run.returncode, run.stderr)


if __name__ == "__main__":
    unittest.main()
