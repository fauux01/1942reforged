"""`viewer-4x/static-batch.js`: the level's statics merged into fewer draws,
and the shadow pass's depth-only merge (features/bot-performance-plan,
round 4).

Like `test_ground.py`, this stands the vendored three.js up as a package and
copies the module in under its own name, then runs `node harness.mjs`.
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
HARNESS = Path(__file__).resolve().parent / "static_batch_harness.mjs"
MODULES = {
    "static-batch.js": VIEWER / "static-batch.js",
    "node_modules/three/three.module.js": VIEWER / "vendor" / "three.module.js",
    # The module imports its own vendored copy by path.
    "vendor/three.module.js": VIEWER / "vendor" / "three.module.js",
}
THREE_PACKAGE = json.dumps({
    "name": "three", "version": "0.0.0", "type": "module",
    "main": "three.module.js", "exports": "./three.module.js",
})
CUBE = 36  # a BoxGeometry's index count
DEFAULT, MEMBER, SHADOW_ONLY = 1, 1 << 28, 1 << 27


def run_harness() -> dict:
    if shutil.which("node") is None:
        raise unittest.SkipTest("node is not installed")
    for source in MODULES.values():
        if not source.exists():
            raise unittest.SkipTest(f"{source.name} is not in the tree")
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        for name, source in MODULES.items():
            target = work / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
        (work / "node_modules" / "three" / "package.json").write_text(THREE_PACKAGE)
        (work / "package.json").write_text('{"type":"module"}\n')
        shutil.copyfile(HARNESS, work / "harness.mjs")
        proc = subprocess.run(["node", str(work / "harness.mjs")],
                              capture_output=True, text=True, timeout=120)
    if proc.returncode != 0:
        raise AssertionError(f"harness failed:\n{proc.stderr}")
    return json.loads(proc.stdout)


class StaticBatchTests(unittest.TestCase):
    out: dict

    @classmethod
    def setUpClass(cls) -> None:
        cls.out = run_harness()

    def test_a_shared_material_is_merged(self) -> None:
        self.assertEqual(len(self.out["colour"]), 1)
        self.assertEqual(self.out["colour"][0]["count"], 3 * CUBE)
        for piece in self.out["trench"]:
            self.assertEqual(piece["layer"], MEMBER)

    def test_a_moving_hull_is_left_alone(self) -> None:
        for part in self.out["hull"]:
            self.assertEqual(part["layer"], DEFAULT)
            self.assertTrue(part["cast"])
            self.assertFalse(part["merged"])

    def test_every_solid_caster_shares_one_depth_mesh(self) -> None:
        self.assertEqual(len(self.out["depth"]), 1)
        depth = self.out["depth"][0]
        self.assertEqual(depth["count"], 4 * CUBE)   # three trench pieces and the house
        self.assertEqual(depth["layer"], SHADOW_ONLY)
        self.assertTrue(depth["cast"])
        self.assertEqual(depth["attributes"], ["position"])
        self.assertFalse(self.out["colour"][0]["cast"])
        self.assertFalse(self.out["house"]["cast"])
        self.assertEqual(self.out["house"]["layer"], DEFAULT)

    def test_an_alpha_cut_card_casts_by_itself(self) -> None:
        self.assertTrue(self.out["card"]["cast"])
        self.assertFalse(self.out["card"]["merged"])

    def test_a_hidden_piece_leaves_both_merges(self) -> None:
        self.assertEqual(self.out["afterHide"], {"colour": 2 * CUBE, "depth": 3 * CUBE})

    def test_a_new_material_takes_the_piece_out(self) -> None:
        after = self.out["afterSwap"]
        self.assertEqual(after["colour"], CUBE)
        self.assertEqual(after["depth"], 2 * CUBE)
        self.assertEqual(after["piece"], {"layer": DEFAULT, "cast": True, "merged": False})

    def test_the_original_material_back_rejoins(self) -> None:
        after = self.out["afterRestore"]
        self.assertEqual((after["colour"], after["depth"]), (2 * CUBE, 3 * CUBE))
        self.assertNotEqual(after["layer"], DEFAULT)

    def test_one_picture_is_one_material_whatever_the_texture_object(self) -> None:
        self.assertEqual(self.out["keys"], {"samePicture": True, "otherPicture": False})

    def test_a_large_level_is_asked_by_turns(self) -> None:
        turns = self.out["turns"]
        # An LOD's rung and a touched piece in the frame they change, the rest within four.
        self.assertEqual((turns["start"], turns["rung"], turns["touched"]), (0, 0, 0))
        self.assertGreater(turns["oneFrame"], 0)
        self.assertEqual((turns["fourFrames"], turns["drawn"]), (0, 5))

    def test_dispose_gives_every_piece_back(self) -> None:
        for piece in self.out["afterDispose"]:
            self.assertEqual(piece["layer"], DEFAULT)
            self.assertTrue(piece["cast"])
            self.assertFalse(piece["merged"])

    def test_a_merge_of_tree_depth_copies_casts_no_shadow(self):
        # Merged, they lost the mark that keeps them out of the sun's pass, which has no cut-out for them: every
        # leaf's card fell on the ground as a solid black square (2026-12-22).
        self.assertEqual({"flag": False, "rule": False}, self.out["treeDepth"]["leaves"])
        self.assertEqual({"flag": True, "rule": True}, self.out["treeDepth"]["fence"])


if __name__ == "__main__":
    unittest.main()
