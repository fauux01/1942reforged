"""`viewer-4x/slung-weapon.js`: the kit's primary slung on the back.

A third-person body is built per (soldier, item in hand) pose, so a man who
raised his knife lost his rifle until he raised it again (features/
slung-primary). The module hangs a copy of the primary's weapon node under
`Bip01 Spine2` while anything else is in hand. These run it under node on a
spine built at the Biped's real axes and a weapon modelled along -Z, and
assert where the copy lands (behind him, to his right, muzzle up), that it
carries none of the carried MG 42's hold marks (which pulled his left hand to
his back and spread the bipod on a prone man), and when it goes on and off.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VIEWER = ROOT / "viewer-4x"
HARNESS = Path(__file__).resolve().parent / "slung_weapon_harness.mjs"
MODULES = ("slung-weapon.js", "skeleton-hit.js", "soldier-dress.js", "kit-graft.js",
           "kit-variants.js", "kit-extras.js", "kit-gear-data.js", "kit-skin.js", "level-skin.js", "m2-hose.js",
           "vendor/three.module.js")


def run_harness() -> dict:
    if shutil.which("node") is None:
        raise unittest.SkipTest("node is not installed")
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        for module in MODULES:
            target = work / module
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(VIEWER / module, target)
        (work / "package.json").write_text('{"type":"module"}\n')
        shutil.copyfile(HARNESS, work / "harness.mjs")
        proc = subprocess.run(["node", str(work / "harness.mjs")],
                              capture_output=True, text=True, timeout=60)
    if proc.returncode != 0:
        raise AssertionError(f"harness failed:\n{proc.stderr}")
    return json.loads(proc.stdout)


class SlungWeaponTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.out = run_harness()

    def test_slung_only_while_another_item_is_in_hand(self) -> None:
        wanted = self.out["wanted"]
        self.assertTrue(wanted["knife"])
        self.assertTrue(wanted["pistol"])
        self.assertTrue(wanted["binoculars"])
        self.assertFalse(wanted["same"])
        self.assertFalse(wanted["sameCase"])
        self.assertFalse(wanted["noPrimary"])
        self.assertFalse(wanted["medpackPrimary"])

    def test_with_no_pack_across_the_middle_of_his_back(self) -> None:
        hung = self.out["hung"]
        self.assertEqual("Bip01_Spine2", hung["parent"])
        self.assertEqual("MG42LMG slung", hung["name"])
        self.assertEqual("MG42LMG", hung["mark"])
        x, y, z = hung["centre"]
        # The man faces +Z with his right toward -X. On his back, not off to
        # the side beside his arm (the owner: "kinda floating").
        self.assertLess(z, -0.1, "behind his back")
        self.assertLess(abs(x), 0.08, "across the middle of his back")
        self.assertTrue(1.0 < y < 1.4, y)
        # Diagonal: muzzle up over his right shoulder, stock toward his left
        # hip; the gun's top against his back.
        mx, my, mz = hung["muzzle"]
        self.assertGreater(my, 0.6)
        self.assertLess(mx, -0.3)
        self.assertAlmostEqual(0, mz, places=2)
        self.assertGreater(hung["top"][2], 0.9)
        # Between his belt and his head (Spine2 is 1.35 m up here).
        self.assertGreater(y - hung["size"][1] / 2, 1.35 + self.out["sling"]["waist"] - 0.07)

    def test_every_length_stays_between_belt_and_head(self) -> None:
        import math
        sling = self.out["sling"]
        spots = self.out["spots"]
        lengths = {"bare094": 0.94, "bare122": 1.22, "bare154": 1.54,
                   "beside110": 1.1, "beside122": 1.22, "tube154": 1.54}
        for name, length in lengths.items():
            spot = spots[name]
            reach = length / 2 * math.cos(spot["tilt"])
            # The foot never below his belt: below it, a leaning torso swung
            # it out behind his legs (the owner: the bazooka "floating").
            self.assertGreaterEqual(spot["at"][0] - reach, sling["waist"] - 1e-6, name)
            # An upright item may rise over his head; nothing else.
            if not spot.get("beside") and not spot.get("upright"):
                self.assertLessEqual(spot["at"][0] + reach, sling["crown"] + 1e-6, name)
        # A short gun keeps the plain diagonal; longer ones lean further.
        self.assertAlmostEqual(sling["bare"]["lean"], spots["bare094"]["tilt"])
        self.assertAlmostEqual(sling["bare"]["lean"], self.out["leanShort"])
        self.assertGreater(spots["bare122"]["tilt"], spots["bare094"]["tilt"])
        # A tube stands upright up his back, as it does beside a pack: laid
        # diagonally it leaned 50 degrees, its ends half a metre past his sides.
        self.assertTrue(spots["bare154"].get("upright"))
        self.assertAlmostEqual(sling["beside"]["lean"], spots["bare154"]["tilt"])

    def test_with_a_pack_everything_stands_beside_it(self) -> None:
        # The tubes too: laid over the pack one touched it in the middle
        # alone, its ends 0.15 to 0.3 m off his shoulder and hip.
        spots = self.out["spots"]
        for name in ("beside110", "beside122", "tube154"):
            self.assertTrue(spots[name].get("beside"), name)
            self.assertAlmostEqual(-0.25, spots[name]["at"][2], places=6)

    def test_with_a_pack_upright_beside_it_and_back_without(self) -> None:
        x, _, z = self.out["packed"]["centre"]
        self.assertLess(x, -0.2, "to the right of the pack")
        self.assertLess(z, -0.1)
        mx, my, _ = self.out["packed"]["muzzle"]
        self.assertGreater(my, 0.95, "nearly upright")
        self.assertLess(abs(self.out["unpacked"]["centre"][0]), 0.08)

    def test_the_copy_carries_no_hold_marks_and_no_flash(self) -> None:
        hung = self.out["hung"]
        self.assertEqual([], hung["marks"])
        self.assertFalse(hung["flash"])
        self.assertTrue(hung["knifeKept"])
        self.assertTrue(hung["slungOf"])

    def test_put_away_with_the_weapon_in_hand(self) -> None:
        self.assertEqual({"hidden": False, "back": True}, self.out["shown"])

    def test_one_copy_at_a_time_and_off_again(self) -> None:
        self.assertEqual(1, self.out["rehangCount"])
        self.assertIsNone(self.out["afterUnsling"])

    def test_both_spellings_of_the_bone(self) -> None:
        self.assertEqual("Bip01 Spine2", self.out["spacedParent"])
        self.assertIsNone(self.out["noBone"])

    def test_from_the_pose_cache_and_only_on_the_current_body(self) -> None:
        a = self.out["async"]
        self.assertTrue(a["hung"])
        self.assertEqual("Bip01_Spine2", a["parent"])
        self.assertEqual(["GermanDesertSoldier|MG42LMG"], a["asked"])
        self.assertTrue(a["kept"], "a second item keeps the copy it has")
        self.assertIsNone(a["stale"])
        self.assertIsNone(a["offWhenHeld"])
        self.assertTrue(a["sourceIntact"], "the cached pose keeps its own flash")


if __name__ == "__main__":
    unittest.main()
