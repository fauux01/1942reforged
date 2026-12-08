"""`viewer-4x/binocular-keys.js` and `key-hint.js`: the binoculars' keys and hint.

Which hand weapon counts as binoculars in hand (a `magType 2` group, on foot,
alive), and the hint's caps and words.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"


class BinocularKeysTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        script = """
          const b = await import(process.argv[1]);
          const h = await import(process.argv[2]);
          const binos = { group: { stats: { magType: 2 } } };
          const rifle = { group: { stats: { magType: 0 } } };
          const at = page => !!b.binocularsInHand(page);
          console.log(JSON.stringify({
            onFoot: at({ handWeapon: binos }),
            rifle: at({ handWeapon: rifle }),
            none: at({ handWeapon: null }),
            dead: at({ handWeapon: binos, dead: true }),
            seated: at({ handWeapon: binos, inSeat: true }),
            call: b.BINOCULAR_KEYS.call,
            html: h.keyHintHtml([[['LMB'], 'SPOT ENEMY'], [['F'], 'CALL ARTILLERY']]),
          }));
        """
        out = subprocess.run(["node", "--input-type=module", "-e", script,
                              (VIEWER / "binocular-keys.js").as_uri(), (VIEWER / "key-hint.js").as_uri()],
                             capture_output=True, text=True, timeout=60, check=False)
        if out.returncode != 0:
            raise AssertionError(out.stderr)
        cls.out = json.loads(out.stdout)

    def test_only_a_marker_weapon_on_foot_and_alive(self) -> None:
        self.assertTrue(self.out["onFoot"])
        for case in ("rifle", "none", "dead", "seated"):
            self.assertFalse(self.out[case], case)

    def test_the_call_is_f(self) -> None:
        self.assertEqual("KeyF", self.out["call"])

    def test_the_hint_parts_each_key_from_its_word(self) -> None:
        html = self.out["html"]
        self.assertEqual(1, html.count('opacity:.35">|</span>'))
        self.assertIn(">LMB</span><span>SPOT ENEMY</span>", html)
        self.assertIn(">F</span><span>CALL ARTILLERY</span>", html)


if __name__ == "__main__":
    unittest.main()
