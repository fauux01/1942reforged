"""`viewer-4x/bot-mount.js` `gunlessSeat`: which riders of a flying plane count
as passengers, who jump over their objective (`PARA_DROP`).

The SBD's, SBD-T's and Il-2's rear gunner seats carry an empty AI weapon table
(`vehicle-ai.json` `SBD_PCO1`, `Ilyushin_PCO1`), so the table alone made their
gunners bail out mid-flight with nothing wrong. A seat with a gun group is a
gunner's, whatever its table says.
"""
import json
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"

SCRIPT = """
import { gunlessSeat } from './bot-mount.js';
console.log(JSON.stringify([
  gunlessSeat({ weapons: [], groups: [], manned: [] }),
  gunlessSeat({ weapons: [], groups: [{}], manned: [] }),
  gunlessSeat({ weapons: [], groups: [], manned: [{}] }),
  gunlessSeat({ weapons: [{ name: 'MG42Air' }] }),
  gunlessSeat({}),
]));
"""


class GunlessSeatTest(unittest.TestCase):
    def test_only_a_seat_with_no_gun_at_all_is_a_passengers(self) -> None:
        out = subprocess.run(["node", "--input-type=module", "-e", SCRIPT], cwd=VIEWER,
                             capture_output=True, text=True, check=True).stdout
        # passenger; table-less gunner (driven group); table-less gunner (manned group); gunner by table; no data.
        self.assertEqual(json.loads(out), [True, False, False, False, True])


if __name__ == "__main__":
    unittest.main()
