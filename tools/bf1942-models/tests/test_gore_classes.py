"""`viewer-4x/gore.js`: which law a killing round answers to, and what it takes.

A hull's or an emplacement's gun (`heavy`) always takes the limb it hit and a
limb or two off a torso hit; a hand rifle or MG takes a hit limb half the
time and nothing off the torso. The carried MG 42 (`MG42LMG`,
features/mg42-lmg) is the stationary MG 42's gun on a bipod, and the owner
(2026-11-27) wanted it to take limbs off as that one does.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"

SCRIPT = """
const THREE_URL = process.argv[2];
const { installModuleHooks } = await import(process.argv[3]);
installModuleHooks(process.argv[4]);
const g = await import(process.argv[1]);
const seq = vals => { let i = 0; return () => vals[i++ % vals.length]; };
const cls = w => g.woundClass({ weapon: w });
const sever = (weapon, part, heavy = false) => {
  const c = g.woundClass({ weapon, heavy });
  // Draws above the half-chance: what a rifle's arm hit would keep.
  return g.severFor({ ratio: 0.5, splash: false, part, cls: c, rand: seq([0.9, 0.2, 0.7, 0.4]) });
};
console.log(JSON.stringify({
  classes: Object.fromEntries(['MG42LMG', 'mg42lmg', 'MG42', 'K98', 'Thompson', 'WalterP38', 'BrenLMG'].map(w => [w, cls(w)])),
  stationary: g.woundClass({ weapon: 'MG42', heavy: true }),
  lmgArm: sever('MG42LMG', 'lforearm'),
  stationaryArm: sever('MG42', 'lforearm', true),
  rifleArm: sever('K98', 'lforearm'),
  lmgTorso: sever('MG42LMG', 'torso').length,
  stationaryTorso: sever('MG42', 'torso', true).length,
  rifleTorso: sever('K98', 'torso').length,
  lmgHead: sever('MG42LMG', 'head'),
}));
"""


class GoreClassTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        env_mod = (VIEWER.parent / "sim" / "env.mjs").as_uri()
        out = subprocess.run(["node", "--input-type=module", "-e", SCRIPT, (VIEWER / "gore.js").as_uri(),
                              "", env_mod, str(VIEWER)],
                             capture_output=True, text=True, timeout=60, check=False)
        if out.returncode != 0:
            raise AssertionError(out.stderr)
        cls.out = json.loads(out.stdout.strip().splitlines()[-1])

    def test_the_carried_mg42_is_heavy_like_the_stationary_one(self) -> None:
        self.assertEqual("heavy", self.out["classes"]["MG42LMG"])
        self.assertEqual("heavy", self.out["classes"]["mg42lmg"])
        self.assertEqual("heavy", self.out["stationary"])

    def test_other_hand_weapons_keep_their_class(self) -> None:
        c = self.out["classes"]
        self.assertEqual("rifle", c["K98"])
        self.assertEqual("rifle", c["BrenLMG"])
        self.assertEqual("pistol", c["WalterP38"])
        self.assertIsNone(c["Thompson"])

    def test_the_carried_mg42_takes_what_the_stationary_one_does(self) -> None:
        self.assertEqual(["lforearm"], self.out["lmgArm"])
        self.assertEqual(self.out["stationaryArm"], self.out["lmgArm"])
        self.assertEqual(self.out["stationaryTorso"], self.out["lmgTorso"])
        self.assertGreaterEqual(self.out["lmgTorso"], 1)
        self.assertEqual(["head"], self.out["lmgHead"])

    def test_a_rifle_still_takes_less(self) -> None:
        self.assertEqual([], self.out["rifleArm"])
        self.assertEqual(0, self.out["rifleTorso"])


if __name__ == "__main__":
    unittest.main()
