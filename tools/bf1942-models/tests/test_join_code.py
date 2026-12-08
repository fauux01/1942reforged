"""JOIN BY CODE's rules (viewer-4x/ui/join-code.js,
features/multiplayer-options-credits-design).

A code is checked against the room server's list: only a room that is there
can be joined (the server would make a fresh room for an unknown code), and
a locked or full one says so. Codes match whatever their case, the exact
spelling first. `join_code_harness.mjs` runs the module's own functions.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HARNESS = ROOT / "tests" / "join_code_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class JoinCodeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60, cwd=ROOT)
        if run.returncode != 0:
            raise AssertionError(run.stderr[-2000:])
        cls.out = json.loads(run.stdout.strip().splitlines()[-1])

    def test_each_state(self) -> None:
        o = self.out
        self.assertEqual([o["empty"], o["short"], o["bad"], o["offline"]], ["empty", "bad", "bad", "offline"])
        self.assertEqual([o["missing"], o["locked"], o["full"], o["found"]], ["missing", "locked", "full", "found"])

    def test_codes_match_whatever_the_case(self) -> None:
        self.assertEqual(self.out["anyCase"], "lan")
        self.assertEqual(self.out["exactFirst"], "AB1")
        self.assertEqual(self.out["trimmed"], "BERLIN42")


if __name__ == "__main__":
    unittest.main()
