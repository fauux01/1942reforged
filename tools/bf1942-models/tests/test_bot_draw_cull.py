"""viewer-4x bots drawn by what the player sees (features/performance-60fps):
the ranges that thin a man out follow the view's zoom, and a seated body
nobody sees is put on his seat without stepping his pose.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parent.parent / "viewer-4x"
SCRIPT = """
import * as THREE from './vendor/three.module.js';
import { zoomScale2 } from './bot-visuals.js';
import { createSeatBodies } from './seat-body.js';
const seats = createSeatBodies({ pose: async () => null, parent: new THREE.Group() });
let mixed = 0;
const anchor = new THREE.Object3D(); anchor.position.set(5, 2, -3); anchor.updateMatrixWorld(true);
const sb = { anchor, scene: new THREE.Group(), mixer: { update() { mixed++; } }, spine: null, ik: [] };
seats.step(sb, 0.1, 1, { ik: false, animate: false });
const still = { mixed, at: sb.scene.position.toArray() };
seats.step(sb, 0.1, 1, { ik: false });
console.log(JSON.stringify({ unzoomed: zoomScale2({ fov: 57 }), wide: zoomScale2({ fov: 95 }),
  scope4x: zoomScale2({ fov: 2 * Math.atan(Math.tan(57 * Math.PI / 360) / 4) * 180 / Math.PI }),
  none: zoomScale2(null), still, mixedAfter: mixed }));
"""


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class BotDrawCull(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        out = subprocess.run(["node", "--input-type=module", "-e", SCRIPT], cwd=VIEWER,
                             capture_output=True, text=True, check=True).stdout
        cls.r = json.loads(out.strip().splitlines()[-1])

    def test_ranges_shrink_with_zoom_and_never_grow(self):
        self.assertEqual(self.r["unzoomed"], 1)
        self.assertEqual(self.r["wide"], 1)
        self.assertEqual(self.r["none"], 1)
        # Through 4x a man 200 m off is thinned out as one 50 m off.
        self.assertAlmostEqual(self.r["scope4x"], 1 / 16, places=6)

    def test_an_unseen_seated_body_rides_his_seat_without_stepping_his_pose(self):
        self.assertEqual(self.r["still"]["mixed"], 0)
        self.assertEqual(self.r["still"]["at"], [5, 2, -3])
        self.assertEqual(self.r["mixedAfter"], 1)


if __name__ == "__main__":
    unittest.main()
