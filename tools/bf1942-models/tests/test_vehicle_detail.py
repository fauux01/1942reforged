"""A moving vehicle's merged parts are drawn where it is (viewer-4x/vehicle-detail.js)."""
import json
import subprocess
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent


class VehicleDetailTest(unittest.TestCase):
    def test_a_hull_that_drove_off_is_still_drawn(self):
        run = subprocess.run(["node", str(HERE / "vehicle_detail_harness.mjs")],
                             capture_output=True, text=True, timeout=60)
        self.assertEqual(run.returncode, 0, run.stderr)
        got = json.loads(run.stdout.strip().splitlines()[-1])
        self.assertEqual(got["rigid"], 1, got)
        self.assertGreater(got["hidden"], 1, got)
        self.assertEqual(got["drawn"], got["merged"], got)
        # One shadow under her for the four wheels; a wheel lost and each casts its own again.
        self.assertEqual(got["shadow"], {"meshes": 1, "casts": True, "alone": 0, "at": [1.5, -1, 1],
                                         "afterLoss": [0, 4]}, got)


if __name__ == "__main__":
    unittest.main()
