"""Secret Weapons' shotgun as the engineers' second kit (features/sw-shotgun).

`kit-swaps.js` `variants` makes `<base>__shotgun` from the British and US
engineers' kits, the shotgun in the rifle's slot. A class has two choices,
never three: the US engineer's second kit is the shotgun on some maps and the
M1 Carbine on the others (`levels`, apart); the British engineer's is the
shotgun everywhere. xpack2's AI row is filled only where a tree lacks one,
selected by the replaced rifle's key.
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
import { applyKitSwaps } from './kit-swaps.js';
import { levelVariants } from './kit-variants.js';
const eng = (nation, rifle = 'No4') => ({ nation, class: 'Engineer', items: [rifle, 'Colt', 'Detonator'],
  weapons: [{ slot: 2, weapon: 'Colt', icon: 'c' }, { slot: 3, weapon: rifle, icon: 'n' }, { slot: 11, weapon: 'Detonator', icon: null }],
  weaponIcons: ['c', 'n'] });
const vanilla = applyKitSwaps({ kits: { GB_Engineer: eng('British'), US_Engineer: eng('US'),
  USMarine_Engineer: eng('US Marines', 'M1Garand'), German_Engineer: eng('German'), Canadian_Engineer: eng('Canadian') },
  aiWeapons: { No4: { weaponActivate: 'PIMenuSelect3' }, M1Garand: { weaponActivate: 'PIMenuSelect3' } } });
const xp2 = applyKitSwaps({ kits: { US_Engineer: eng('US') }, aiWeapons: { No4: {}, Shotgun: { weaponActivate: 'PIMenuSelect3', mine: 1 } } });
const ids = (kit, level) => levelVariants(vanilla.kits[kit], level).map(v => v.id);
console.log(JSON.stringify({
  kits: Object.keys(vanilla.kits).filter(k => k.endsWith('__shotgun')).sort(),
  slot: vanilla.kits.US_Engineer__shotgun.weapons.find(w => w.weapon === 'Shotgun')?.slot ?? null,
  garandLeft: vanilla.kits.US_Engineer__shotgun.items.includes('M1Garand'),
  gbRifle: vanilla.kits.GB_Engineer__shotgun.weapons.find(w => w.slot === 3)?.weapon,
  levels: {
    omaha: ids('US_Engineer', 'omaha_beach'), bocage: ids('US_Engineer', 'bocage'),
    guadalcanal: ids('USMarine_Engineer', 'guadalcanal'), midway: ids('USMarine_Engineer', 'midway'),
    elAlamein: ids('GB_Engineer', 'el_alamein'),
  },
  ai: vanilla.aiWeapons.Shotgun?.weaponActivate ?? null,
  xp2Own: xp2.aiWeapons.Shotgun.mine ?? null,
}));
"""


class ShotgunVariantTests(unittest.TestCase):
    def test_two_choices_per_map(self) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            for name in ("kit-swaps.js", "kit-variants.js"):
                shutil.copyfile(VIEWER / name, work / name)
            (work / "ballistics.js").write_text("export const TANK_GUNS = { on: false };\n")
            (work / "package.json").write_text('{"type":"module"}\n')
            (work / "run.mjs").write_text(SCRIPT)
            proc = subprocess.run(["node", str(work / "run.mjs")], capture_output=True, text=True, timeout=60)
        self.assertEqual(0, proc.returncode, proc.stderr)
        got = json.loads(proc.stdout)
        self.assertEqual(["GB_Engineer__shotgun", "USMarine_Engineer__shotgun", "US_Engineer__shotgun"], got["kits"])
        self.assertEqual(3, got["slot"])
        self.assertFalse(got["garandLeft"])
        self.assertEqual("Shotgun", got["gbRifle"])
        self.assertEqual({"omaha": ["carbine"], "bocage": ["shotgun"], "guadalcanal": ["shotgun"],
                          "midway": ["carbine"], "elAlamein": ["shotgun"]}, got["levels"])
        self.assertEqual("PIMenuSelect3", got["ai"])
        self.assertEqual(1, got["xp2Own"])


if __name__ == "__main__":
    unittest.main()
