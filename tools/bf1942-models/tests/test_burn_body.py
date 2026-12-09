"""A burning man carries fires on his chest and hips (viewer-4x/burn-body.js,
features/m2-flamethrower). The baked soldiers name their bones the glTF way,
`Bip01_Spine2`, and a lookup by the game's `Bip01 Spine2` alone lit none: he
turned black and died with no flame on him."""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parent.parent / "viewer-4x"

SCRIPT = r"""
const { createBurnBody, CHAR } = await import(process.argv[1] + '/burn-body.js');
const lit = [];
const bones = new Map(['Bip01_Spine2', 'Bip01_Pelvis'].map(n => [n, { name: n }]));
const scene = { userData: {}, isScene: true, parent: null,
  traverse() {}, getObjectByName: n => bones.get(n) };
const body = createBurnBody({ fx: { burn: node => { lit.push(node.name); return { kill() {} }; } } });
body.char(scene);
console.log(JSON.stringify({ lit, want: CHAR.fires.length }));
"""


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class BurnBodyTests(unittest.TestCase):
    def test_fires_find_the_baked_bone_names(self):
        out = subprocess.run(["node", "--input-type=module", "-e", SCRIPT, str(VIEWER)],
                             capture_output=True, text=True, check=True)
        got = json.loads(out.stdout)
        self.assertEqual(got["lit"], ["Bip01_Spine2", "Bip01_Pelvis"])
        self.assertEqual(len(got["lit"]), got["want"])


if __name__ == "__main__":
    unittest.main()
