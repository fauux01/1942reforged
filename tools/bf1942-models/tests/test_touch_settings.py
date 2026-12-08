"""OPTIONS > CONTROLS on a phone (viewer-4x/ui/touch-settings.js,
features/multiplayer-options-credits-design, "Phone screens in game").

A stored record is cleaned (a value off its steps falls back), and the touch
look's move is the speed times the drag, its vertical turned over when
inverted.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = """
const t = await import(process.argv[1]);
const out = {};
out.clean = t.cleanTouch({ lookSpeed: 130, invertLook: 'yes', buttonSize: 'large', clawButtons: false, extra: 1 });
out.defaults = t.cleanTouch(null);
out.plain = t.touchLook(10, 4);
Object.assign(t.touch, { lookSpeed: 150, invertLook: true });
out.fast = t.touchLook(10, 4);
console.log(JSON.stringify(out));
"""


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class TouchSettingsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", "--input-type=module", "-e", SCRIPT,
                              (ROOT / "viewer-4x" / "ui" / "touch-settings.js").as_uri()],
                             capture_output=True, text=True, timeout=60)
        if run.returncode != 0:
            raise AssertionError(run.stderr[-1500:])
        cls.out = json.loads(run.stdout.strip().splitlines()[-1])

    def test_a_stored_record_is_cleaned(self) -> None:
        self.assertEqual(self.out["clean"], {"lookSpeed": 100, "invertLook": False, "buttonSize": "large",
                                             "clawButtons": False, "vibrateOnHit": False})
        self.assertEqual(self.out["defaults"]["buttonSize"], "medium")

    def test_look_speed_and_invert(self) -> None:
        self.assertEqual(self.out["plain"], [10, 4])
        self.assertEqual(self.out["fast"], [15, -6])


if __name__ == "__main__":
    unittest.main()
