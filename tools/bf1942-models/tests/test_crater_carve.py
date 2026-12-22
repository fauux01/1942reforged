"""viewer-4x/crater-carve.js and tracers.js `isFirearm`, driven by crater_carve_harness.mjs."""
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "crater_carve_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class CraterCarveTest(unittest.TestCase):
    def test_harness(self):
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)


if __name__ == "__main__":
    unittest.main()
