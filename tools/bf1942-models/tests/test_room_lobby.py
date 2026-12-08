"""A LAN room's lobby (server/room.mjs `lobby`, `#onLobby`, `#onChat`,
features/multiplayer-options-credits-design).

CREATE GAME's join makes the room in its lobby: the round is frozen (no
bleed, no clock) and nobody deploys until the host starts the battle. In the
lobby players say they are ready and switch side (half the room each at
most), and the room chat goes to everyone else. A room joined by a bare link
plays at once, as before. `room_lobby_harness.mjs` drives a real room with
scripted players on Berlin.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "room_lobby_harness.mjs"
VIEWER = Path(__file__).resolve().parent.parent / "viewer-4x"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
@unittest.skipUnless((VIEWER / "maps" / "berlin" / "scene.glb").exists(), "the levels are not exported here")
class RoomLobbyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=240)
        if run.returncode != 0:
            raise AssertionError(run.stderr[-2000:])
        cls.out = json.loads(run.stdout.strip().splitlines()[-1])

    def test_only_create_game_makes_a_lobby(self) -> None:
        self.assertEqual(self.out["plain"], {"lobby": False, "list": False})
        lobby = self.out["lobby"]
        self.assertTrue(lobby["a"])
        self.assertTrue(lobby["b"])
        self.assertTrue(lobby["list"])
        self.assertEqual(lobby["ready"], [])

    def test_the_lobby_is_frozen_and_nobody_deploys(self) -> None:
        f = self.out["frozen"]
        self.assertTrue(f["plainMoved"], "the control room should have bled in the same minute")
        self.assertTrue(f["same"])
        self.assertEqual(f["status"], "playing")
        self.assertTrue(f["refused"])

    def test_ready_and_its_undo(self) -> None:
        self.assertEqual(self.out["ready"]["set"], [2])
        self.assertEqual(self.out["ready"]["row"], [[2, True], [3, True], [3, False]])

    def test_a_side_switch_and_its_cap(self) -> None:
        t = self.out["team"]
        self.assertNotEqual(t["from"], t["to"])
        self.assertEqual(t["world"], t["to"])
        self.assertTrue(t["row"])
        self.assertEqual(self.out["cap"]["axis"], 8)

    def test_chat_goes_to_the_others_trimmed_and_held_back(self) -> None:
        c = self.out["chat"]
        self.assertEqual(c["a"], [[2, "tanks or planes first?"]])
        self.assertFalse(c["echo"])

    def test_only_the_host_starts_the_battle(self) -> None:
        self.assertTrue(self.out["guestStart"])
        s = self.out["start"]
        self.assertFalse(s["lobby"])
        self.assertEqual(s["ready"], 0)
        self.assertTrue(s["row"])
        self.assertTrue(s["restart"])
        self.assertFalse(s["list"])
        self.assertEqual(self.out["after"]["ready"], 0)

    def test_an_empty_room_closes_unless_somebody_is_back(self) -> None:
        self.assertEqual(self.out["empty"], {"gone": True, "back": True, "backPlayers": 1})


if __name__ == "__main__":
    unittest.main()
