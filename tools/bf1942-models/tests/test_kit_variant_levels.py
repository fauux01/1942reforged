"""A class's second kit only on the levels it is meant for.

`kit-swaps.js` gives a variant a `levels` list (the M3 Grease Gun, the US
medics' second gun, on eight maps: features/m3-grease-gun), and
`kit-variants.js` `levelVariants` keeps a kit row's variants to those the
level (its folder name, bare or under a mod's path) is in. A variant with no
list stays on every level (the MG 42, the M1 Carbine).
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
import { botVariantKit, levelVariants, pickVariant, variantKit } from './kit-variants.js';
const loadouts = { kits: {
  US_Medic: { variants: [{ id: 'm3', kit: 'US_Medic__m3', botShare: 1, levels: ['bocage', 'gothic_line'] }] },
  US_Medic__m3: {},
  German_Assault: { variants: [{ id: 'mg42', kit: 'German_Assault__mg42', botShare: 1 }] },
  German_Assault__mg42: {},
} };
pickVariant('medic', 'm3');
console.log(JSON.stringify({
  onMap: levelVariants(loadouts.kits.US_Medic, 'bocage').map(v => v.id),
  modPath: levelVariants(loadouts.kits.US_Medic, 'mods/xpack2/Gothic_Line').map(v => v.id),
  offMap: levelVariants(loadouts.kits.US_Medic, 'omaha_beach').map(v => v.id),
  everywhere: levelVariants(loadouts.kits.German_Assault, 'omaha_beach').map(v => v.id),
  pickedOn: variantKit(loadouts, 'US_Medic', 'medic', 'bocage'),
  pickedOff: variantKit(loadouts, 'US_Medic', 'medic', 'omaha_beach'),
  botOn: botVariantKit(loadouts, 'US_Medic', () => 0, null, 'bocage'),
  botOff: botVariantKit(loadouts, 'US_Medic', () => 0, null, 'omaha_beach'),
}));
"""


class KitVariantLevelTests(unittest.TestCase):
    def test_a_variant_with_levels_is_only_on_those_levels(self) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            shutil.copyfile(VIEWER / "kit-variants.js", work / "kit-variants.js")
            (work / "package.json").write_text('{"type":"module"}\n')
            (work / "run.mjs").write_text(SCRIPT)
            proc = subprocess.run(["node", str(work / "run.mjs")], capture_output=True, text=True, timeout=60)
        self.assertEqual(0, proc.returncode, proc.stderr)
        got = json.loads(proc.stdout)
        self.assertEqual(["m3"], got["onMap"])
        self.assertEqual(["m3"], got["modPath"])
        self.assertEqual([], got["offMap"])
        self.assertEqual(["mg42"], got["everywhere"])
        self.assertEqual("US_Medic__m3", got["pickedOn"])
        self.assertEqual("US_Medic", got["pickedOff"])
        self.assertEqual("US_Medic__m3", got["botOn"])
        self.assertEqual("US_Medic", got["botOff"])


if __name__ == "__main__":
    unittest.main()
