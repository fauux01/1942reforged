"""The modern HUD's chat bar (viewer-4x: chat-input.js `tabSwitches`,
comms.js, ui/hud-modern.js; features/multiplayer-options-credits-design,
in-battle chat).

Under the modern HUD, Tab flips the typed line between All and Team and types
nothing. The game's own line (no `tabSwitches`) keeps dropping Tab, as
`test_chat_input.py` checks for the base tree.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = """
const { ChatInput } = await import(process.argv[1]);
const line = new ChatInput({ send: () => {} });
line.open(false);
line.keydown({ code: 'Tab', key: 'Tab' });
const retail = line.team;
line.tabSwitches = true;
line.keydown({ code: 'Tab', key: 'Tab' });
const once = line.team;
line.insert('a');
line.keydown({ code: 'Tab', key: 'Tab' });
console.log(JSON.stringify({ retail, once, twice: line.team, text: line.text, open: line.isOpen }));
"""


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class ChatBarTests(unittest.TestCase):
    def test_tab_switches_all_and_team_only_under_the_modern_hud(self) -> None:
        url = (ROOT / "viewer-4x" / "chat-input.js").as_uri()
        run = subprocess.run(["node", "--input-type=module", "-e", SCRIPT, url],
                             capture_output=True, text=True, timeout=60)
        self.assertEqual(run.returncode, 0, run.stderr[-1000:])
        self.assertEqual(json.loads(run.stdout.strip().splitlines()[-1]),
                         {"retail": False, "once": True, "twice": False, "text": "a", "open": True})


if __name__ == "__main__":
    unittest.main()
