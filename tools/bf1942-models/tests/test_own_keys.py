"""`viewer-4x/own-keys.js`: the keys this version adds, listed in OPTIONS > CONTROLS.

The options screen runs in the front end, which does not load the sights'
modules, so `own-keys.js` copies each key's code. This fails when a copy and
the module that listens for the key disagree, and checks how the keys read.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"


def read(name: str) -> str:
    return (VIEWER / name).read_text(encoding="utf-8")


class OwnKeyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        script = """
          const m = await import(process.argv[1]);
          const rows = await import(process.argv[2]);
          console.log(JSON.stringify({
            codes: m.OWN_CODES,
            text: m.OWN_KEYS.map(k => [k.tab, k.label, m.ownKeyText(k, r => r === 'CONTROLS_INFANTRY_WALK' ? 'L Shift' : null)]),
            rows: m.OWN_KEYS.filter(k => k.row).map(k => [k.row, k.row in rows.CONTROL_ROWS]),
          }));
        """
        out = subprocess.run(["node", "--input-type=module", "-e", script,
                              (VIEWER / "own-keys.js").as_uri(), (VIEWER / "controls-rows.js").as_uri()],
                             capture_output=True, text=True, timeout=60, check=False)
        if out.returncode != 0:
            raise AssertionError(out.stderr)
        cls.out = json.loads(out.stdout)

    def test_each_copy_matches_the_module_that_listens(self) -> None:
        c = self.out["codes"]
        self.assertIn(f"key: '{c['tankSight']}'", read("tank-sight.js"))
        self.assertIn(f"ammoKey: '{c['tankAmmo']}'", read("tank-sight.js"))
        self.assertIn(f"rangeUp: '{c['launcherRangeUp']}', rangeDown: '{c['launcherRangeDown']}'",
                      read("launcher-sight.js"))
        self.assertRegex(read("command-wheel.js"), rf"key: '{c['commandWheel']}'")
        self.assertIn(f"e.code !== '{c['hideHud']}'", read("map.html"))
        self.assertIn(f"held.has('{c['parachuteAlt']}')", read("local-player.js"))
        self.assertIn(f"e.code === '{c['spawnScreen']}'", read("page-input.js"))
        self.assertIn(f"call: '{c['binocularCall']}'", read("binocular-keys.js"))

    def test_the_rows_read_as_keys(self) -> None:
        text = {label: shown for _, label, shown in self.out["text"]}
        self.assertEqual("H", text["Hide the HUD"])
        self.assertEqual("Z", text["Tank gun sight"])
        self.assertEqual("X", text["Switch shell (AP / HE)"])
        self.assertEqual("Q", text["Command wheel (hold)"])
        self.assertEqual("UP ARROW / DOWN ARROW", text["Bazooka sight range up / down (aiming)"])
        self.assertEqual("NUM 9", text["Open parachute (also)"])
        self.assertEqual("F", text["Call artillery (binoculars in hand)"])
        self.assertEqual("E E E", text["Take a friendly bot's seat (at its door)"])
        self.assertEqual("ENTER, 1-9", text["Spawn screen: spawn / pick a point"])
        # Hold breath is whatever key the profile binds to WALK.
        self.assertEqual("L Shift", text["Hold breath (aiming a scope)"])

    def test_a_profile_row_names_a_real_row(self) -> None:
        self.assertTrue(all(ok for _, ok in self.out["rows"]))

    def test_every_row_sits_on_a_tab_the_screen_has(self) -> None:
        tabs = set(re.findall(r"\['(\w+)', '[^']+'\]", read("ui/options-modern.js").split("CONTROL_TABS = ")[1].split(";")[0]))
        self.assertTrue({tab for tab, _, _ in self.out["text"]} <= tabs)


if __name__ == "__main__":
    unittest.main()
