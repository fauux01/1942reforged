"""OPTIONS > ACCESSIBILITY's rules (viewer-4x/ui/accessibility.js,
ui/sound-markers.js; features/multiplayer-options-credits-design).

- A stored settings record is cleaned: unknown keys go, a value off its
  steps falls back to the default.
- The run and crouch latch (`createLatch`): Hold follows the key; Toggle
  turns on at one press and off at the next; a release does nothing; the
  latch lets go when the soldier is gone.
- A sound marker's bearing: 0 ahead, a quarter turn to the right, none out
  of range or on top of the camera, whichever way the camera looks.
- The HUD's CSS carries the chosen colours and sizes.
"""

from __future__ import annotations

import json
import math
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = """
const [a, m] = await Promise.all([import(process.argv[1]), import(process.argv[2])]);
const out = {};
out.clean = a.cleanAccess({ teamColours: 'nope', textSize: 111, hudSize: 120, cameraShake: 50, viewBob: 'yes', aimToggle: true, extra: 1 });
const run = (toggle, seq, live = seq.map(() => true)) => { const l = a.createLatch(); return seq.map((h, i) => l.read(h, toggle, live[i])); };
out.hold = run(false, [false, true, true, false]);
out.toggle = run(true, [false, true, true, false, false, true, false]);
out.letGo = run(true, [true, false, false, false], [true, true, false, true]);
// A camera at the origin turned `yaw` (three's rotation about y): its
// matrix's third column is (sin, 0, cos), and it looks down the other way.
const cam = yaw => ({ position: { x: 0, y: 0, z: 0 }, matrixWorld: { elements: [0, 0, 0, 0, 0, 0, 0, 0, Math.sin(yaw), 0, Math.cos(yaw), 0, 0, 0, 0, 1] } });
const ahead = yaw => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
const right = yaw => ({ x: Math.cos(yaw), z: -Math.sin(yaw) });
out.bearing = [0, 1.1, -2.4].map(yaw => {
  const f = ahead(yaw), r = right(yaw);
  return {
    ahead: m.bearingOf(cam(yaw), { x: f.x * 30, y: 0, z: f.z * 30 })?.angle,
    right: m.bearingOf(cam(yaw), { x: r.x * 30, y: 0, z: r.z * 30 })?.angle,
    behind: m.bearingOf(cam(yaw), { x: -f.x * 30, y: 0, z: -f.z * 30 })?.angle,
  };
});
out.far = m.bearingOf(cam(0), { x: 0, y: 0, z: -200 });
out.onTop = m.bearingOf(cam(0), { x: 0.5, y: 0, z: 0 });
out.css = a.accessCss({ ...a.ACCESS_DEFAULTS, teamColours: 'blueOrange', textSize: 130, hudSize: 80 });
console.log(JSON.stringify(out));
"""


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class AccessibilityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        ui = ROOT / "viewer-4x" / "ui"
        run = subprocess.run(["node", "--input-type=module", "-e", SCRIPT,
                              (ui / "accessibility.js").as_uri(), (ui / "sound-markers.js").as_uri()],
                             capture_output=True, text=True, timeout=60)
        if run.returncode != 0:
            raise AssertionError(run.stderr[-1500:])
        cls.out = json.loads(run.stdout.strip().splitlines()[-1])

    def test_a_stored_record_is_cleaned(self) -> None:
        c = self.out["clean"]
        self.assertEqual(c["teamColours"], "standard")
        self.assertEqual(c["textSize"], 100)
        self.assertEqual(c["hudSize"], 120)
        self.assertEqual(c["cameraShake"], 50)
        self.assertTrue(c["viewBob"])
        self.assertTrue(c["aimToggle"])
        self.assertNotIn("extra", c)

    def test_hold_follows_the_key_and_toggle_latches(self) -> None:
        self.assertEqual(self.out["hold"], [False, True, True, False])
        self.assertEqual(self.out["toggle"], [False, True, True, True, True, False, False])
        self.assertEqual(self.out["letGo"], [True, True, False, False])

    def test_a_marker_points_where_the_shot_was(self) -> None:
        for b in self.out["bearing"]:
            self.assertAlmostEqual(b["ahead"], 0, places=6)
            self.assertAlmostEqual(b["right"], math.pi / 2, places=6)
            self.assertAlmostEqual(abs(b["behind"]), math.pi, places=6)
        self.assertIsNone(self.out["far"])
        self.assertIsNone(self.out["onTop"])

    def test_the_hud_css_carries_the_choices(self) -> None:
        css = self.out["css"]
        for part in ("--hm-axis: #f2a33c", "--hm-allies: #5ea8ff", "--hm-text: 1.3", "--hm-size: 0.8"):
            self.assertIn(part, css)


if __name__ == "__main__":
    unittest.main()
