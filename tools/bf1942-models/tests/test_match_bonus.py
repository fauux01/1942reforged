"""The match's bonus points (viewer-4x/match-bonus.js, features/match-bonus).

The owner's set: an assist for a quarter of a man's health in the last ten
seconds, the spotter's assist, long shots at 200 / 500 / 1000 m, streaks in
one life, quick kills, headshots, revenge, the saviour, the dogfight ace, the
tank buster, the driver's assist, the bomb run, the medic's full heal and
the engineer's full repair, and the match's distances. A team kill pays none of it, and the
round pays a bonus on the player's own score, never his side's.
`match_bonus_harness.mjs` drives the module in node.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "match_bonus_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class MatchBonusTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60)
        if run.returncode != 0:
            raise AssertionError(run.stderr)
        cls.out = json.loads(run.stdout)

    def test_an_assist_is_a_quarter_of_his_health_in_ten_seconds(self) -> None:
        self.assertEqual(self.out["assist"], [["a", "ASSIST", 1]])
        self.assertEqual(self.out["assistOld"], [])

    def test_the_spotter_gets_his_assist_unless_he_made_the_kill(self) -> None:
        self.assertEqual(self.out["spot"]["other"], [["s", "SPOT ASSIST", 1]])
        self.assertEqual(self.out["spot"]["self"], [])

    def test_long_shots_pay_by_distance_and_not_from_a_plane(self) -> None:
        shots = self.out["longShot"]
        self.assertEqual(shots["far"], [["k", "LONG SHOT 540 m", 2]])
        self.assertEqual(shots["mile"], [["k", "LONG SHOT 1200 m", 3]])
        self.assertEqual(shots["near"], [])
        self.assertEqual(shots["air"], [])

    def test_a_streak_is_one_life(self) -> None:
        self.assertEqual(self.out["streak"], [["k", "5 KILL STREAK", 2]])

    def test_quick_kills(self) -> None:
        self.assertEqual(self.out["multi"], [["k", "DOUBLE KILL", 1], ["k", "TRIPLE KILL", 2]])

    def test_headshot_revenge_saviour_and_the_parachute(self) -> None:
        self.assertEqual(self.out["skill"], [
            ["k", "HEADSHOT", 1], ["v", "REVENGE", 1], ["k", "REVENGE", 1], ["k", "SAVIOUR", 1]])
        self.assertEqual(self.out["bailOut"], [["k", "BAIL-OUT KILL", 2]])

    def test_hulls_count_once(self) -> None:
        self.assertEqual(self.out["ace"], [["k", "DOGFIGHT ACE", 3]])
        self.assertEqual(self.out["tankBuster"]["tank"], [["k", "TANK BUSTER", 2]])
        self.assertEqual(self.out["tankBuster"]["jeep"], [])

    def test_the_driver_and_the_bomb_run(self) -> None:
        self.assertEqual(self.out["driver"], [["d", "DRIVER ASSIST", 1]])
        self.assertEqual(self.out["bomb"], [["k", "BOMB RUN", 2]])

    def test_one_point_a_full_heal_or_repair(self) -> None:
        self.assertEqual(self.out["support"], [["m", "HEAL ASSIST", 1], ["n", "REPAIR ASSIST", 1]])

    def test_the_match_distances_once_and_no_teleports(self) -> None:
        self.assertEqual(self.out["travel"], [["d", "ROAD WARRIOR 5 km", 1], ["r", "MARATHON 3 km", 1]])

    def test_a_team_kill_pays_nothing(self) -> None:
        self.assertEqual(self.out["friendly"], [])

    def test_the_round_pays_the_player_not_his_side(self) -> None:
        r = self.out["round"]
        self.assertTrue(r["paid"])
        self.assertEqual(r["bonus"], 2)
        self.assertEqual(r["score"] - r["team"], 2)
        self.assertIn(["k", "bonus", 2, "LONG SHOT 540 m"], r["seen"])
        self.assertFalse(r["afterEnd"])
        self.assertEqual(r["scoreAfter"], r["score"])


if __name__ == "__main__":
    unittest.main()
