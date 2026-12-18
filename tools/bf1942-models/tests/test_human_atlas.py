"""human_atlas.py: a recording's on-foot time, fire and deaths land on the right cells (features/human-play-atlas)."""

import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import human_atlas  # noqa: E402

ROWS = [
    {"k": "e", "t": 0.0, "e": "setLevel", "level": "bf1942/levels/berlin/"},
    {"k": "e", "t": 0.0, "e": "gameStatus", "status": 1},
    {"k": "o", "t": 0.0, "id": 10, "tmpl": "RussianSoldier"},
    {"k": "o", "t": 0.0, "id": 11, "tmpl": "GermanSoldier"},
    {"k": "o", "t": 0.0, "id": 12, "tmpl": "T34"},
    # the recorder (pid 0, side 2) on foot as 10; pid 1 an enemy; pid 2 a friend in a tank
    {"k": "p", "t": 0.0, "p": [[0, 2, 10, 10, 0, 0], [1, 1, 11, 11, 0, 0], [2, 2, 12, 12, 0, 0]]},
    {"k": "s", "t": 0.0, "o": [[10, 101.0, 0, 201.0, 0, 0, 0, 1], [11, 50.0, 0, 50.0, 0, 0, 0, 1], [12, 300.0, 0, 300.0, 0, 0, 0, 1]]},
    {"k": "f", "t": 0.2, "id": 10, "pid": 0, "local": 1, "w": "DP"},
    {"k": "f", "t": 0.3, "id": 10, "pid": 0, "local": 1, "w": "DP"},
    # he stands still for a second (no `s` rows), then the clock runs on another object's sample
    {"k": "s", "t": 1.0, "o": [[11, 51.0, 0, 50.0, 0, 0, 0, 1]]},
    {"k": "e", "t": 1.0, "e": "score", "kind": 5, "pid": 0},
    {"k": "s", "t": 2.0, "o": [[11, 52.0, 0, 50.0, 0, 0, 0, 1]]},
]


class HumanAtlasTests(unittest.TestCase):
    def test_a_still_man_is_counted_and_only_his_side_on_foot(self):
        with tempfile.TemporaryDirectory() as d:
            rec = os.path.join(d, 'r.ndjson')
            with open(rec, 'w') as f:
                f.write('\n'.join(json.dumps(r) for r in ROWS))
            out = os.path.join(d, 'atlas', 'berlin.json')
            human_atlas.build('berlin', [rec], out)
            atlas = json.load(open(out))
            self.assertEqual(json.load(open(os.path.join(d, 'atlas', 'index.json')))['levels'], ['berlin'])
            self.assertEqual(list(atlas['sides']), ['2'])
            side = atlas['sides']['2']
            # (101, 201) in the page frame is (101, -201): cell (25, -51). He stood there from
            # t 0 until his death at t 1, sampled at 10 Hz, though no `s` row moved him.
            walk = {(i, j): v for i, j, v in side['walk']}
            self.assertEqual(set(walk), {(25, -51)})
            self.assertAlmostEqual(walk[(25, -51)], 1.0, delta=0.15)
            # two shots within one half second are one half second of fire
            self.assertEqual(side['fight'], [[25, -51, 0.5]])
            self.assertEqual(side['death'], [[25, -51, 1.0]])

    def test_bot_habits_reads_still_time_kills_and_lives(self):
        rows = [{"k": "match", "tickHz": 30, "traceEvery": 10},
                {"k": "ev", "t": 0.0, "type": "respawn", "bot": "b", "side": 2}]
        # 0..2 s still, 2..4 s walking 3 m a second
        for i in range(13):
            t = i / 3
            x = 0.0 if t <= 2 else 3.0 * (t - 2)
            rows.append({"k": "tick", "t": t, "bot": "b", "side": 2, "alive": True, "veh": None, "pos": [x, 0, 0]})
        rows += [{"k": "ev", "t": 4.0, "type": "kill", "killer": "b", "killerSide": 2, "victim": "e", "victimSide": 1, "dist": 22.0},
                 {"k": "ev", "t": 5.0, "type": "kill", "killer": "e", "killerSide": 1, "victim": "b", "victimSide": 2, "dist": 9.0}]
        with tempfile.TemporaryDirectory() as d:
            trace = os.path.join(d, 'trace.jsonl')
            with open(trace, 'w') as f:
                f.write('\n'.join(json.dumps(r) for r in rows))
            h = human_atlas.bot_habits(trace, 2)
        self.assertEqual(h['kills'], [22.0])
        self.assertEqual(h['lives'], [5.0])
        self.assertAlmostEqual(h['stillShare'], 0.5, delta=0.01)


if __name__ == '__main__':
    unittest.main()
