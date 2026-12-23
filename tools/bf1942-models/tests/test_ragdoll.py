"""Men dropped as ragdolls come to rest on the ground, asking the collider little (viewer-4x/ragdoll.js)."""
import json
import subprocess
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent


class RagdollTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        run = subprocess.run(["node", str(HERE / "ragdoll_harness.mjs")], capture_output=True, text=True, timeout=60)
        assert run.returncode == 0, run.stderr
        cls.got = json.loads(run.stdout.strip().splitlines()[-1])

    def test_they_lie_on_the_ground_and_through_nothing(self):
        for name, r in self.got.items():
            with self.subTest(name):
                self.assertGreaterEqual(r["deepest"], -0.02, r)
                self.assertLess(r["slept"], 6.2, r)
                self.assertLess(r["jump"], 0.1, r)
        for name, floor in (("flat", 0), ("wall", 0), ("edge", -2)):
            for hz in (60, 30):
                with self.subTest(name, hz=hz):
                    self.assertAlmostEqual(self.got[f"{name}{hz}"]["pelvis"][1], floor + 0.14, delta=0.04)

    def test_a_joint_does_not_ask_for_the_ground_every_step(self):
        # 15 joints, two steps a frame, a ground and a wall each: 60 before.
        for name, r in self.got.items():
            with self.subTest(name):
                self.assertLess(r["casts"], 32, r)


if __name__ == "__main__":
    unittest.main()
