"""The host menu of a LAN room (server/room.mjs `#onHost`,
features/multiplayer-options-credits-design).

The first player in is the host; when he leaves the longest-present player
is. Only the host can lock the room (a newcomer is refused `room_locked`),
remove a player (told `kicked`), end the round now, restart it, or close the
room (everyone told `room_ended`, the code free again).
`room_host_harness.mjs` drives a real room with scripted players on Berlin.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "room_host_harness.mjs"
VIEWER = Path(__file__).resolve().parent.parent / "viewer-4x"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
@unittest.skipUnless((VIEWER / "maps" / "berlin" / "scene.glb").exists(), "the levels are not exported here")
class RoomHostTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=240)
        if run.returncode != 0:
            raise AssertionError(run.stderr[-2000:])
        cls.out = json.loads(run.stdout.strip().splitlines()[-1])

    def test_the_first_player_in_is_the_host(self) -> None:
        h = self.out["hello"]
        self.assertEqual(h["aHost"], h["aSlot"])
        self.assertEqual(h["bHost"], h["aSlot"])
        self.assertFalse(h["locked"])
        self.assertEqual(self.out["list"]["host"], "Ann")

    def test_only_the_host_is_obeyed(self) -> None:
        self.assertFalse(self.out["lockByGuest"])
        self.assertEqual(self.out["kickByGuest"], 3)

    def test_a_locked_room_refuses_newcomers(self) -> None:
        lock = self.out["locked"]
        self.assertTrue(lock["room"])
        self.assertTrue(lock["row"])
        self.assertEqual(lock["refused"], "room_locked")
        self.assertIsNotNone(lock["afterUnlock"])

    def test_a_removed_player_is_told_and_leaves(self) -> None:
        k = self.out["kick"]
        self.assertEqual(k["code"], "kicked")
        self.assertEqual(k["closed"], "kicked")
        self.assertTrue(k["leaveRow"])
        self.assertTrue(k["hostStays"])

    def test_the_host_ends_and_restarts_the_round(self) -> None:
        self.assertEqual(self.out["endRound"], {"status": "endGame", "row": True})
        r = self.out["restart"]
        self.assertTrue(r["row"])
        self.assertEqual(r["status"], "playing")
        self.assertEqual(r["midRound"], 1)

    def test_the_host_is_handed_on_when_he_leaves(self) -> None:
        h = self.out["handOn"]
        self.assertEqual(h["hostSlot"], h["bSlot"])
        self.assertEqual(h["row"], h["bSlot"])

    def test_the_host_closes_the_room_for_everyone(self) -> None:
        self.assertEqual(self.out["close"], {"b": "room_ended", "e": "room_ended", "free": True})


if __name__ == "__main__":
    unittest.main()
