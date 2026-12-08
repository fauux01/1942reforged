"""A round flies through a material-90 face; nothing else does.

Retail drops a hit on a collision face of material 90 when the moving side is a
projectile (`ResponsePhysics::checkObjectVsObject` 0x08259690 and the point
body's `isSolidMaterial` 0x08257010; ledger COL-23, collision-response.md
section 10). Vanilla authors it on window panes (the Pacific farmhouses), on a
battleship's and a carrier's deck-edge walls and on crates. The level bake
keeps those faces as `defenseMaterial 90` primitives, and the page used to stop
a round on them: sparks in an empty window (features/round-see-through-faces).
`round_holes_harness.mjs` drives `WorldCollider.cast` in `viewer-4x` as
`projectile-flight.js` does.
"""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent


class RoundHolesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        out = subprocess.run(["node", str(HERE / "round_holes_harness.mjs")], capture_output=True,
                             text=True, check=True, timeout=120)
        cls.r = json.loads(out.stdout.strip().splitlines()[-1])

    def test_a_round_flies_through_a_pane(self):
        self.assertIsNone(self.r["roundThroughPane"])

    def test_a_round_still_stops_on_a_solid_material(self):
        self.assertEqual(self.r["roundOnPlanks"]["material"], 82)

    def test_anything_but_a_round_meets_the_pane(self):
        self.assertEqual(self.r["probeOnPane"]["material"], 90)

    def test_the_switch_restores_the_old_rule(self):
        self.assertEqual(self.r["switchedOff"]["material"], 90)

    def test_a_moved_hull_keeps_the_rule(self):
        self.assertIsNone(self.r["movedRoundThroughPane"])
        self.assertEqual(self.r["movedRoundOnPlanks"]["material"], 82)
        self.assertEqual(self.r["movedProbeOnPane"]["material"], 90)


if __name__ == "__main__":
    unittest.main()
