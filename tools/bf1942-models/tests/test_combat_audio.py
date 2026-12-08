"""The combat audio's laws (viewer-4x/combat-audio.js, features/combat-audio).

Gunfire and explosions far off are made from their near sounds: the direct
sound falls with distance, the reflected share and an explosion's rumble
rise while their absolute level never does, the hand-over from the game's
own patch is equal power and complete at its edges, and the distance tables
(the EQ chains, the attack) move one way. `combat_audio_harness.mjs` drives
the module in node; the spectra against the reference recordings are an
offline render in the browser (README, "Measured").
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "combat_audio_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class CombatAudioTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60)
        if run.returncode != 0:
            raise AssertionError(run.stderr)
        cls.out = json.loads(run.stdout)

    def test_the_direct_sound_falls_and_the_reflections_never_rise(self) -> None:
        for kind in ("gun", "blast"):
            row = self.out[kind]
            self.assertTrue(row["directFalls"], kind)
            self.assertTrue(row["shareRises"], kind)
            self.assertTrue(row["wetNeverRises"], kind)
            self.assertAlmostEqual(row["halfAtTwiceNear"], row["atNear"] / 2, places=5)

    def test_the_rumble_never_rises(self) -> None:
        self.assertTrue(self.out["rumbleNeverRises"])

    def test_the_hand_over_is_equal_power_and_complete(self) -> None:
        self.assertLess(self.out["handover"]["equalPowerWorst"], 1e-9)
        self.assertTrue(self.out["handover"]["completeAtEdges"])

    def test_the_distance_tables_move_one_way(self) -> None:
        self.assertEqual(self.out["tableAt"], {"moves": True, "inRange": True})
        for key, ok in self.out["bands"].items():
            self.assertTrue(ok, key)


if __name__ == "__main__":
    unittest.main()
