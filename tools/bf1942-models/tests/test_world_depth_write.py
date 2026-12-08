"""Rule DL-8 on the world (viewer-4x level-shading.js `bindDynamicShading`).

A blended material writes depth unless its `.rs` says `depthWrite false`
(the level's `depthWriteOff`). three's glTF loader clears depth writes for
every `alphaMode BLEND` material, and only the cockpit got them back: a
plane's canopy then drew without depth, so the post-processing fog read the
far ground behind it and hazed the canopy's metal frame like the distance
(the owner's Bf 109 and Bf 110, 2026-11-18). Additive surfaces, fading seals
and alpha-tested cards keep their own rules; a scene without the list keeps
the loader's choice. The El Alamein swap brings Road to Rome's Bf 110 prop
blur exception with it (level-swaps.js).
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HARNESS = ROOT / "tests" / "world_depth_write_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class WorldDepthWriteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=120, cwd=ROOT)
        if run.returncode != 0:
            raise AssertionError(run.stderr[-2000:])
        cls.out = json.loads(run.stdout.strip().splitlines()[-1])

    def test_a_canopy_writes_depth_and_a_listed_blur_does_not(self) -> None:
        listed = self.out["listed"]
        self.assertTrue(listed["canopy"])
        self.assertFalse(listed["blur"])
        self.assertTrue(listed["opaque"])

    def test_the_other_kinds_keep_their_own_rules(self) -> None:
        listed = self.out["listed"]
        self.assertFalse(listed["additive"])
        self.assertFalse(listed["card"])
        self.assertFalse(listed["seal"])

    def test_a_scene_without_the_list_keeps_the_loaders_choice(self) -> None:
        self.assertFalse(self.out["noList"])

    def test_the_bf110_swap_carries_its_prop_blur_exception(self) -> None:
        self.assertEqual(self.out["swapped"], 1)
        self.assertEqual(self.out["swapTemplate"], "BF110")
        self.assertIn("rh_bf110_prop_blur_m1_material4", self.out["swapList"])
        self.assertIn("bf109_blurprp_m1_material0", self.out["swapList"])


if __name__ == "__main__":
    unittest.main()
