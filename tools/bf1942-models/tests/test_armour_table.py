"""The armour table's reach (viewer-4x/armour.js, features/tank-sight "Armour").

A law-carrying round on a hull the table names is priced by its plate; on one
it does not name, by retail's table. A half-track left out was dearer to kill
with a bazooka than a Panzer IV (the owner, 2026-12-04: "WAY more health than
tanks! I'm slamming like 4 rockets from the bazooka into this thing").
"""
from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"

SCRIPT = r"""
import * as THREE from './vendor/three.module.js';
import { ARMOUR, armourHit } from './armour.js';
const heat = { type: 'heat', pen: 100 };          // the bazooka's (ballistics.js)
const out = { names: Object.keys(ARMOUR.tanks), side: {} };
for (const template of Object.keys(ARMOUR.tanks)) {
  const node = new THREE.Group();
  node.updateWorldMatrix(true, true);
  // Square on the left side, at the hull's middle, a rocket at 83 m/s.
  const hit = { x: 1, y: 1, z: 0, nx: 1, ny: 0, nz: 0 };
  const r = armourHit(heat, new THREE.Vector3(-83, 0, 0), hit, { node, template, max: 100 });
  out.side[template] = r && { result: r.result, mm: r.mm, damage: r.damage };
}
console.log(JSON.stringify(out));
"""


@unittest.skipUnless(shutil.which("node"), "node not installed")
class ArmourTableTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", "--input-type=module", "-e", SCRIPT], cwd=VIEWER,
                             capture_output=True, text=True, timeout=60)
        if run.returncode != 0:
            raise AssertionError(run.stderr)
        cls.r = json.loads(run.stdout.strip().splitlines()[-1])

    def test_the_light_armour_is_in_the_table(self) -> None:
        # Every vanilla tracked hull with armour: the tanks and the
        # half-tracks and self-propelled guns beside them.
        for name in ("Sherman", "PanzerIV", "Tiger", "T34", "T34-85", "Chi-ha", "M10",
                     "Hanomag", "M3A1", "Ho-Ha", "Wespe", "Priest"):
            self.assertIn(name, self.r["names"])

    def test_a_bazooka_through_a_half_tracks_side_costs_what_a_tanks_does(self) -> None:
        side = self.r["side"]
        for name in ("Hanomag", "M3A1", "PanzerIV"):
            self.assertEqual(side[name]["result"], "through", name)
            # Through 0.5 + 0.4 x spare + -0.1..0.3 of 100: 70 at the least.
            self.assertGreaterEqual(side[name]["damage"], 70, name)
        self.assertLess(side["Hanomag"]["mm"], side["PanzerIV"]["mm"])


if __name__ == "__main__":
    unittest.main()
