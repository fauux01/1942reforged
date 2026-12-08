"""The map vote at a LAN round's end (server/room-vote.mjs,
features/multiplayer-options-credits-design).

A round's end offers the map being played and three others; the most votes
win, a tie or no votes keep the map. Another map is not built in place: the
room says `nextMap`, closes its sockets with `next_map` and frees its code,
and the first page back makes the room again on that level.
`room_vote_harness.mjs` checks the rules and drives a real room (two scripted
players on Berlin and El Alamein).
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "room_vote_harness.mjs"
VIEWER = Path(__file__).resolve().parent.parent / "viewer-4x"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
@unittest.skipUnless((VIEWER / "maps" / "el_alamein" / "scene.glb").exists(), "the levels are not exported here")
class RoomVoteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=240)
        if run.returncode != 0:
            raise AssertionError(run.stderr[-2000:])
        cls.out = json.loads(run.stdout.strip().splitlines()[-1])

    def test_the_options_start_with_the_map_being_played(self) -> None:
        o = self.out["options"]
        self.assertEqual(o["first"], "berlin")
        self.assertEqual(o["count"], 4)
        self.assertTrue(o["unique"])
        self.assertTrue(o["noTest"])
        self.assertEqual(self.out["onlyOne"], 1)

    def test_the_most_votes_win_and_a_tie_keeps_the_map(self) -> None:
        w = self.out["winner"]
        self.assertEqual(w["none"], 0)
        self.assertEqual(w["clear"], 1)
        self.assertEqual(w["tieWithCurrent"], 0)
        self.assertEqual(w["tieOthers"], 1)
        self.assertEqual(self.out["tally"], [1, 0, 2, 0])

    def test_a_room_that_votes_another_map_moves_there(self) -> None:
        r = self.out["room"]
        self.assertTrue(r["mapVote"])
        self.assertEqual(r["options"][0], "berlin")
        self.assertEqual(r["lastTally"], [0, 2])
        self.assertEqual(r["nextMap"], "el_alamein")
        self.assertFalse(r["restartRow"])
        self.assertEqual(r["closedCode"], "next_map")
        self.assertTrue(r["codeFree"])
        self.assertEqual(r["remadeOn"], "el_alamein")

    def test_no_votes_restart_the_same_map(self) -> None:
        n = self.out["noVotes"]
        self.assertTrue(n["restarted"])
        self.assertFalse(n["nextMap"])
        self.assertTrue(n["stays"])


if __name__ == "__main__":
    unittest.main()
