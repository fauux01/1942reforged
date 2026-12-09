"""viewer-4x graphics presets (features/graphics-presets): Classic is retail
High with every addition of ours off, the other presets keep the retail rows,
and the new rows (surface detail, dynamic light, frame pacing) survive a save.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parent.parent / "viewer-4x"
SCRIPT = """
import { PRESETS, RETAIL, PERFORMANCE, performanceOf, applyPreset, normalizeVideo, DEFAULT_VIDEO } from './video-settings.js';
const classic = applyPreset(DEFAULT_VIDEO, PERFORMANCE.classic);
const kept = normalizeVideo({ ...DEFAULT_VIDEO, detail: 0, dynamicLight: false, paceFrames: true });
const oldOn = normalizeVideo({ framePacing: true });
console.log(JSON.stringify({ PRESETS, RETAIL, PERFORMANCE, classic, classicOf: performanceOf(classic),
  levels: [1, 2, 3].map(l => performanceOf(applyPreset(DEFAULT_VIDEO, l))), kept, oldOn, DEFAULT_VIDEO }));
"""


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class GraphicsPresets(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        out = subprocess.run(["node", "--input-type=module", "-e", SCRIPT], cwd=VIEWER,
                             capture_output=True, text=True, check=True).stdout
        cls.r = json.loads(out)

    def test_classic_is_retail_high_with_extras_off(self):
        c = self.r["classic"]
        for k, v in self.r["RETAIL"]["3"].items():
            self.assertEqual(c[k], v, k)
        self.assertEqual((c["enhanced"], c["dynamicLight"], c["grass"], c["detail"], c["motionBlur"], c["waterReflections"]),
                         (False, False, 0, 0, 0, 0))
        self.assertEqual(self.r["classicOf"], self.r["PERFORMANCE"]["classic"])

    def test_presets_keep_retail_rows_and_read_back(self):
        for level in ("1", "2", "3"):
            for k, v in self.r["RETAIL"][level].items():
                self.assertEqual(self.r["PRESETS"][level][k], v, (level, k))
        self.assertEqual(self.r["levels"], [1, 2, 3])

    def test_new_rows_survive_a_save(self):
        k = self.r["kept"]
        self.assertEqual((k["detail"], k["dynamicLight"], k["paceFrames"]), (0, False, True))

    def test_frame_pacing_is_off_by_default_and_an_old_stored_on_is_ignored(self):
        # features/performance-60fps: the old key held true for every saved profile.
        self.assertFalse(self.r["DEFAULT_VIDEO"]["paceFrames"])
        self.assertFalse(self.r["oldOn"]["paceFrames"])


if __name__ == "__main__":
    unittest.main()
