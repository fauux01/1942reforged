"""The shotgun's buckshot and slugs (viewer-4x/shotgun-shells.js, features/sw-shotgun).

Buckshot is nine balls spread as a 2-D normal of 7 mrad about one deviation
point, so about 86 % land inside 2.8 cm a metre of pattern; a slug is one
round. Both loads get their own attacker material, copied from the retail
pellet's with the soldier rows (head 40, chest 41, limbs 42) replaced.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"

SCRIPT = """
import { SHELLS, pelletTurns, ensureShellMaterials } from './shotgun-shells.js';
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const buck = SHELLS.kinds.buck, slug = SHELLS.kinds.slug;
let inside = 0, n = 0, max = 0;
for (let i = 0; i < 2000; i++) {
  for (const [p, y] of pelletTurns(buck, 0, rand)) {
    const r = Math.hypot(p, y); n++; if (r <= 0.014) inside++; max = Math.max(max, r);
  }
}
const one = pelletTurns(slug, 50, rand);
const guns = { materials: { 259: { damage: 5, attGroup: 259, defGroup: 259 } },
  modifiers: { 259: { 40: 3, 41: 1.8, 42: 1, 7: 0.5 } } };
ensureShellMaterials(guns);
console.log(JSON.stringify({
  pellets: pelletTurns(buck, 0, rand).length, inside: inside / n, max,
  slug: one.length, slugReach: Math.max(Math.abs(one[0][0]), Math.abs(one[0][1])),
  buckChest: guns.materials[9001].damage * guns.modifiers[9001]['41'],
  slugChest: guns.materials[9002].damage * guns.modifiers[9002]['41'],
  slugHead: guns.materials[9002].damage * guns.modifiers[9002]['40'],
  kept: guns.modifiers[9001]['7'], retail: guns.modifiers[259]['41'],
}));
"""


class ShotgunShellTests(unittest.TestCase):
    def test_pattern_and_damage(self) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            shutil.copyfile(VIEWER / "shotgun-shells.js", work / "shotgun-shells.js")
            (work / "vendor").mkdir()
            (work / "vendor" / "three.module.js").write_text(
                "export class Euler { constructor(){} set(){ return this; } }\n"
                "export class Object3D {}\n")
            (work / "package.json").write_text('{"type":"module"}\n')
            (work / "run.mjs").write_text(SCRIPT)
            proc = subprocess.run(["node", str(work / "run.mjs")], capture_output=True, text=True, timeout=60)
        self.assertEqual(0, proc.returncode, proc.stderr)
        got = json.loads(proc.stdout)
        self.assertEqual(9, got["pellets"])
        self.assertAlmostEqual(0.86, got["inside"], delta=0.03)
        self.assertLessEqual(got["max"], 0.021 + 1e-9)
        self.assertEqual(1, got["slug"])
        # The slug's cone: 60 % of the weapon's, in hundredths of a radian.
        self.assertLessEqual(got["slugReach"], 0.3 + 1e-9)
        self.assertEqual(5, got["buckChest"])
        self.assertGreater(got["slugChest"], 30)
        self.assertGreaterEqual(got["slugHead"], 40)
        self.assertEqual(0.5, got["kept"])
        self.assertEqual(1.8, got["retail"])


if __name__ == "__main__":
    unittest.main()
