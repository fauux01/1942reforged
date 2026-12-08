"""A dropped player's held slot (server/room.mjs `hold`, `heldBy`,
`resume`; features/multiplayer-options-credits-design, connection lost).

A joined player whose socket goes without a leave, or who goes silent,
keeps his slot, side, kit, score and soldier for RESUME_MS (30 s), and the
others hear he is away. His page comes back with the word its HELLO gave
it and takes the same slot again (its input count starting over). Too late,
or after a real leave, the slot is gone and the word is an ordinary join.
`room_resume_harness.mjs` drives a real room with scripted players.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HARNESS = ROOT / "tests" / "room_resume_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
@unittest.skipUnless((ROOT / "viewer-4x" / "maps" / "berlin" / "scene.glb").exists(), "the levels are not exported here")
class RoomResumeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=240, cwd=ROOT)
        if run.returncode != 0:
            raise AssertionError(run.stderr[-2000:])
        cls.out = json.loads(run.stdout.strip().splitlines()[-1])

    def test_the_hello_gives_the_player_his_word(self) -> None:
        self.assertEqual(self.out["hello"], {"token": True, "resumeMs": 30000, "notInOthers": True})

    def test_a_dropped_socket_holds_the_slot(self) -> None:
        self.assertEqual(self.out["held"], {"inRoom": True, "away": True, "row": True, "count": 2})

    def test_the_word_takes_the_same_slot_back(self) -> None:
        b = self.out["back"]
        for key in ("slot", "team", "snapshot", "row", "sameToken", "inputTaken"):
            self.assertTrue(b[key], key)
        self.assertEqual(b["players"], 2)
        self.assertTrue(self.out["reuse"]["newSlot"])

    def test_too_late_the_slot_is_gone(self) -> None:
        self.assertEqual(self.out["expired"], {"gone": True, "leaveRow": True, "freshJoin": True})

    def test_a_leave_holds_nothing_and_silence_is_held(self) -> None:
        self.assertTrue(self.out["leave"]["gone"])
        self.assertEqual(self.out["silent"], {"held": True, "closed": "silent timeout"})


if __name__ == "__main__":
    unittest.main()
