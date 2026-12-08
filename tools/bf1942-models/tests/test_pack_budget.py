"""`viewer-4x/pack-budget.js`: the medic pack's and the wrench's budget.

Retail's packs drain as they heal and grow back by themselves (a `magType 1`
magazine, read from the client exe in features/loading-tips-audit, section 2;
GUN-16 for the server's raise). The page spent one unit a use and never grew
any back, so its packs never ran down. The module touches no DOM, so this
copies it, `kit-ammo.js` and their imports into a temp dir and runs the
harness under node, as `test_kit_ammo.py` does.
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
HARNESS = Path(__file__).resolve().parent / "pack_budget_harness.mjs"
MODULES = ("pack-budget.js", "kit-ammo.js", "fire-state.js", "deviation.js")


def run_harness() -> dict:
    if shutil.which("node") is None:
        raise unittest.SkipTest("node is not installed")
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        for module in MODULES:
            shutil.copyfile(VIEWER / module, work / module)
        (work / "package.json").write_text('{"type":"module"}\n')
        shutil.copyfile(HARNESS, work / "harness.mjs")
        proc = subprocess.run(["node", str(work / "harness.mjs")],
                              capture_output=True, text=True, timeout=60)
    if proc.returncode != 0:
        raise AssertionError(f"harness failed:\n{proc.stderr}")
    return json.loads(proc.stdout)


class PackBudgetTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.out = run_harness()

    def test_only_a_magtype_1_magazine_is_a_pack(self) -> None:
        words = self.out["words"]
        self.assertEqual({"size": 1800, "regrow": 1, "gate": 1, "owedPerSecond": 45},
                         words["medpack"])
        self.assertEqual(1, words["repair"]["regrow"])
        self.assertIsNone(words["thompson"])

    def test_held_it_grows_one_an_update_up_to_the_magazine(self) -> None:
        self.assertEqual(30, self.out["heldSecondFromEmpty"])
        self.assertEqual(1800, self.out["capped"])

    def test_put_away_it_is_owed_and_paid_on_the_raise(self) -> None:
        self.assertEqual(100, self.out["awayTenSeconds"])
        self.assertEqual(550, self.out["raisedAfterTen"])
        self.assertEqual(330, self.out["wrenchRaisedAfterTen"])

    def test_a_use_needs_more_than_one_unit_and_spends_ten(self) -> None:
        self.assertEqual([False, False, True], self.out["canUse"])
        self.assertEqual([0, 0, 0, 15], self.out["spend"])
        self.assertTrue(self.out["notAPackCanUse"])

    def test_the_kit_grows_the_held_pack_and_owes_the_holstered(self) -> None:
        self.assertEqual(0, self.out["kitWhileHolstered"])
        self.assertEqual(91, self.out["kitAfterRaise"])
        self.assertEqual(3, self.out["kitGunUntouched"])

    def test_a_full_medpack_runs_down_in_about_26_seconds_of_healing(self) -> None:
        self.assertAlmostEqual(25.6, self.out["continuous"]["firstEmpty"], delta=0.5)


if __name__ == "__main__":
    unittest.main()
