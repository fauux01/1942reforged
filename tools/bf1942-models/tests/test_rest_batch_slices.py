"""`viewer-4x/rest-batch.js` `begin`: a body at rest baked a slice at a time (a corpse's bake spread over frames,
features/webgpu-renderer round 6) ends as `add` would, and changes nothing until its last slice."""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "rest_batch_slices_harness.mjs"


class RestBatchSliceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        out = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60, check=True)
        cls.r = json.loads(out.stdout.strip().splitlines()[-1])

    def test_sliced_bake_matches_one_go(self) -> None:
        self.assertTrue(self.r["added"])
        self.assertIs(self.r["result"], True)
        self.assertGreater(self.r["slices"], 2)
        self.assertEqual(self.r["slicedVerts"], self.r["wholeVerts"])
        self.assertGreater(self.r["wholeVerts"], 0)
        self.assertTrue(self.r["layerMoved"])

    def test_nothing_changes_before_the_last_slice(self) -> None:
        self.assertFalse(self.r["inBatchEarly"])
        self.assertEqual(self.r["cancelled"], {"owners": 0, "verts": 0, "after": False})


if __name__ == "__main__":
    unittest.main()
