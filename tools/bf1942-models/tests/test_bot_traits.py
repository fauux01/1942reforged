"""bot-traits.js: each bot's own temperament (features/bot-imperfections).

The same player id rolls the same man; over a side every multiplier averages
about 1, so the side is no easier or harder, only less alike; and with the
layer off every bot is NEUTRAL, the bots as they were.
"""

import json
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / 'viewer-4x'

SCRIPT = """
const T = await import(process.argv[1]);
const rolls = Array.from({ length: 4000 }, (_, i) => T.rollTraits('bot_' + i));
const mean = k => rolls.reduce((s, r) => s + r[k], 0) / rolls.length;
const kinds = {};
for (const r of rolls) kinds[r.archetype] = (kinds[r.archetype] ?? 0) + 1;
console.log(JSON.stringify({
  same: JSON.stringify(T.rollTraits('bot_7')) === JSON.stringify(T.rollTraits('bot_7')),
  means: Object.fromEntries(['react', 'aim', 'lag', 'spot', 'hunt', 'patience'].map(k => [k, mean(k)])),
  kinds,
  off: T.traitsOf({ playerId: 'bot_7', world: { extras: { humanlike: false } } }) === T.NEUTRAL,
  on: T.traitsOf({ playerId: 'bot_7', world: { extras: {} } }).archetype,
}));
"""


class BotTraitsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        out = subprocess.run(['node', '--input-type=module', '-e', SCRIPT, (VIEWER / 'bot-traits.js').as_uri()],
                             capture_output=True, text=True, check=True).stdout
        cls.r = json.loads(out)

    def test_the_same_id_rolls_the_same_man(self):
        self.assertTrue(self.r['same'])

    def test_the_side_averages_out(self):
        for k, v in self.r['means'].items():
            self.assertAlmostEqual(v, 1.0, delta=0.08, msg=k)

    def test_every_archetype_turns_up(self):
        self.assertEqual(set(self.r['kinds']), {'regular', 'aggressive', 'cautious', 'camper'})

    def test_off_is_the_old_bot(self):
        self.assertTrue(self.r['off'])
        self.assertNotEqual(self.r['on'], 'neutral')


if __name__ == '__main__':
    unittest.main()
