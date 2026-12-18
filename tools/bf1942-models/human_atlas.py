#!/usr/bin/env python3
"""Where real players go: a level's human atlas from shared round recordings.

    python3 human_atlas.py build berlin rec1.ndjson rec2.ndjson [--out viewer-4x/human-atlas/berlin.json]
    python3 human_atlas.py fetch berlin --dir ~/.cache/bfstats-recordings     # every public recording of the level
    python3 human_atlas.py compare viewer-4x/human-atlas/berlin.json sim/out/<run>/trace.jsonl [...]

A recording (bf42plus or the server recorder, `features/round-replay-capture`)
is ndjson: `o` an object first seen, `s` positions on change, `d` an object
gone, `p` each player's seat, `f` a shot, `e` events (scores, game status).
The atlas keeps only aggregates on a 4 m grid, per side, in the page's frame
(x, -z: a recording's z is the page's negated):

- `walk`: seconds an on-foot soldier of the side stood in the cell, resampled
  at 10 Hz (`s` rows come only when a man moves, so counting rows would lose
  everyone who holds still).
- `fight`: seconds in which he fired from the cell (one per half second).
- `death`: deaths in the cell.

Only the recording player's own side is counted. A client is sent its own
side everywhere and the other within view distance + 20 m (round-replay-capture
section 19), so the other side's time is wherever the recorder happened to be.
No names, player ids or tracks are kept. Used by `doctrine-commander.js`
(features/human-play-atlas).
"""

import argparse
import json
import math
import os
import sys
import urllib.request
from collections import defaultdict

CELL = 4.0
HZ = 10
SOLDIER = lambda tmpl: isinstance(tmpl, str) and tmpl.endswith('Soldier')
SCORE_KILL, SCORE_DEATH, SCORE_DEATH_NO_MSG = 3, 4, 5
PLAYING = 1


def page_xz(x, z):
    return x, -z


def read_rows(path):
    with open(path) as f:
        for line in f:
            try:
                yield json.loads(line)
            except ValueError:
                continue


def recorder_side(path):
    """The recording player's side: the team of the player whose shots carry `local`."""
    team, local = {}, None
    for o in read_rows(path):
        if o['k'] == 'p':
            for row in o['p']:
                team[row[0]] = row[1]
        elif o['k'] == 'f' and o.get('local') and local is None:
            local = o.get('pid')
        if local is not None and local in team:
            return team[local]
    return team.get(local)


def accumulate(path, level, side, grid):
    """Add one recording's on-foot time, fire and deaths of `side` to `grid`."""
    tmpl, pos, team = {}, {}, {}
    ctl = {}                 # pid -> the object he controls
    on_level = playing = False
    next_t = None
    fired = {}
    seconds = 0.0

    def foot(pid):
        o = ctl.get(pid)
        return o if o is not None and SOLDIER(tmpl.get(o)) and o in pos else None

    for o in read_rows(path):
        k, t = o['k'], o.get('t', 0.0)
        if k == 'e':
            e = o.get('e')
            if e == 'setLevel':
                on_level = o.get('level', '').rstrip('/').split('/')[-1].lower() == level
            elif e == 'gameStatus':
                playing = o.get('status') == PLAYING
            elif e == 'score' and on_level and playing:
                pid, kind = o.get('pid'), o.get('kind')
                if kind in (SCORE_DEATH, SCORE_DEATH_NO_MSG) and team.get(pid) == side:
                    s = foot(pid)
                    if s is not None:
                        grid['death'][cell_of(*pos[s])] += 1
                    ctl.pop(pid, None)
            continue
        if k == 'o':
            tmpl[o['id']] = o.get('tmpl')
        elif k == 's':
            for row in o['o']:
                pos[row[0]] = page_xz(row[1], row[3])
        elif k == 'd':
            pos.pop(o['id'], None)
        elif k == 'p':
            for row in o['p']:
                team[row[0]] = row[1]
                ctl[row[0]] = row[2]
        elif k == 'f' and on_level and playing:
            pid = o.get('pid')
            if team.get(pid) == side and SOLDIER(tmpl.get(o.get('id'))) and o.get('id') in pos:
                bucket = int(t * 2)
                if fired.get(pid) != bucket:
                    fired[pid] = bucket
                    grid['fight'][cell_of(*pos[o['id']])] += 0.5
        if not (on_level and playing):
            next_t = None
            continue
        if next_t is None:
            next_t = t
        while next_t <= t:
            for pid, s in list(ctl.items()):
                if team.get(pid) == side and SOLDIER(tmpl.get(s)) and s in pos:
                    grid['walk'][cell_of(*pos[s])] += 1 / HZ
            seconds += 1 / HZ
            next_t += 1 / HZ
    return seconds


def cell_of(x, z):
    return (math.floor(x / CELL), math.floor(z / CELL))


def pack(layer):
    """Sparse cells as [[i, j, value], ...], i and j the cell's column and row (x / 4, z / 4)."""
    return [[i, j, round(v, 1)] for (i, j), v in sorted(layer.items()) if v >= 0.05]


def build(level, paths, out):
    sides = {}
    sources = []
    for path in paths:
        side = recorder_side(path)
        if side not in (1, 2):
            print(f'{path}: no recording player found, skipped', file=sys.stderr)
            continue
        grid = sides.setdefault(side, {'walk': defaultdict(float), 'fight': defaultdict(float),
                                       'death': defaultdict(float), 'seconds': 0.0})
        played = accumulate(path, level, side, grid)
        grid['seconds'] += played
        sources.append({'file': os.path.basename(path), 'side': side, 'minutes': round(played / 60, 1)})
        print(f'{path}: side {side}, {played / 60:.1f} min of play', file=sys.stderr)
    atlas = {
        'level': level, 'cell': CELL, 'frame': 'page (x, -z of a recording)',
        'note': 'Aggregated from shared round recordings: features/human-play-atlas. Only each recording player\'s own side.',
        'sources': sources,
        'sides': {str(s): {'roundSeconds': round(g['seconds'], 1),
                           'walk': pack(g['walk']), 'fight': pack(g['fight']), 'death': pack(g['death'])}
                  for s, g in sorted(sides.items())},
    }
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, 'w') as f:
        json.dump(atlas, f, separators=(',', ':'))
    # The page asks the index first, so a level with no atlas costs no 404.
    index_path = os.path.join(os.path.dirname(os.path.abspath(out)), 'index.json')
    index = json.load(open(index_path)) if os.path.exists(index_path) else {'levels': []}
    index['levels'] = sorted(set(index['levels']) | {level})
    with open(index_path, 'w') as f:
        json.dump(index, f)
    print(f'wrote {out}: sides {sorted(sides)}', file=sys.stderr)


def fetch(level, folder):
    os.makedirs(folder, exist_ok=True)
    page, got = 1, []
    while True:
        with urllib.request.urlopen(f'https://bfstats.io/stats/recordings?pageSize=24&page={page}&sort=recent') as r:
            d = json.load(r)
        for item in d['items']:
            if item.get('level') == level and item.get('source') == 'client' and item.get('durationSeconds', 0) > 300:
                dest = os.path.join(folder, item['slug'] + '.ndjson')
                if not os.path.exists(dest):
                    urllib.request.urlretrieve('https://bfstats.io' + item['recordingUrl'], dest)
                got.append(dest)
        if page >= d.get('totalPages', 1):
            break
        page += 1
    print('\n'.join(got))


# --- comparing bots with the atlas ------------------------------------------------------------

def bot_layers(trace):
    """A runner trace's on-foot bot time per side on the atlas grid, from its `tick` rows."""
    walk = {1: defaultdict(float), 2: defaultdict(float)}
    dt = None
    for o in read_rows(trace):
        if o['k'] == 'match':
            dt = o.get('traceEvery', 1) / o.get('tickHz', 30)
        elif o['k'] == 'tick' and o.get('alive') and not o.get('veh') and o.get('side') in walk:
            p = o['pos']
            walk[o['side']][cell_of(p[0], p[2])] += dt or 1 / 30
    return walk


def share_by_region(layer, regions):
    """Each region's share of the layer's total; `regions` maps a name to a test on (x, z)."""
    total = sum(layer.values()) or 1
    out = {}
    for name, test in regions.items():
        out[name] = sum(v for (i, j), v in layer.items() if test((i + 0.5) * CELL, (j + 0.5) * CELL)) / total
    return out


def overlap(a, b):
    """Histogram intersection of two normalised layers: 1 the same spread, 0 nowhere alike."""
    ta, tb = sum(a.values()) or 1, sum(b.values()) or 1
    return sum(min(a.get(c, 0) / ta, b.get(c, 0) / tb) for c in set(a) | set(b))


def coarse(layer, n=4):
    """Cells summed into blocks of n x n (16 m): two rounds never share a 4 m cell by chance."""
    out = defaultdict(float)
    for (i, j), v in layer.items():
        out[(i // n, j // n)] += v
    return out


def compare(atlas_path, traces):
    atlas = json.load(open(atlas_path))
    rows = []
    for side, layers in atlas['sides'].items():
        human = {(i, j): v for i, j, v in layers['walk']}
        for trace in traces:
            bots = bot_layers(trace)[int(side)]
            rows.append({'trace': trace, 'side': int(side),
                         'overlap16m': round(overlap(coarse(human), coarse(bots)), 3),
                         'overlap4m': round(overlap(human, bots), 3)})
    print(json.dumps(rows, indent=1))


# --- habits: what players and bots do, side by side (features/bot-imperfections) ---------------

SCORE_SPAWNED = 7
STILL = 0.5     # m moved in a second, under which a man counts as holding still


def quartiles(xs):
    xs = sorted(xs)
    if not xs:
        return None
    q = lambda f: round(xs[min(len(xs) - 1, int(f * len(xs)))], 1)
    return {'n': len(xs), 'q1': q(0.25), 'median': q(0.5), 'q3': q(0.75)}


def human_habits(path, level):
    """The recording side's on-foot habits: still share, kill distances, life lengths."""
    side = recorder_side(path)
    tmpl, pos, team, ctl = {}, {}, {}, {}
    on_level = playing = False
    last, next_t = {}, None
    still = moving = 0
    kills, lives, born = [], [], {}
    foot = lambda pid: ctl.get(pid) if SOLDIER(tmpl.get(ctl.get(pid))) and ctl.get(pid) in pos else None
    for o in read_rows(path):
        k, t = o['k'], o.get('t', 0.0)
        if k == 'e':
            e = o.get('e')
            if e == 'setLevel':
                on_level = o.get('level', '').rstrip('/').split('/')[-1].lower() == level
            elif e == 'gameStatus':
                playing = o.get('status') == PLAYING
            elif e == 'score' and on_level and playing and team.get(o.get('pid')) == side:
                pid, kind = o.get('pid'), o.get('kind')
                if kind == SCORE_SPAWNED:
                    born[pid] = t
                elif kind in (SCORE_DEATH, SCORE_DEATH_NO_MSG):
                    if pid in born:
                        lives.append(t - born.pop(pid))
                    last.pop(pid, None)
                elif kind == SCORE_KILL:
                    a, v = foot(pid), ctl.get(o.get('victim'))
                    if a is not None and v in pos:
                        kills.append(math.dist(pos[a], pos[v]))
            continue
        if k == 'o':
            tmpl[o['id']] = o.get('tmpl')
        elif k == 's':
            for row in o['o']:
                pos[row[0]] = page_xz(row[1], row[3])
        elif k == 'd':
            pos.pop(o['id'], None)
        elif k == 'p':
            for row in o['p']:
                team[row[0]] = row[1]
                ctl[row[0]] = row[2]
        if not (on_level and playing):
            next_t = None
            continue
        next_t = t if next_t is None else next_t
        while next_t <= t:
            for pid in list(ctl):
                s = foot(pid) if team.get(pid) == side else None
                if s is None:
                    last.pop(pid, None)
                    continue
                if pid in last:
                    if math.dist(last[pid], pos[s]) < STILL:
                        still += 1
                    else:
                        moving += 1
                last[pid] = pos[s]
            next_t += 1.0
    return {'side': side, 'stillShare': still / max(1, still + moving), 'kills': kills, 'lives': lives}


def bot_habits(trace, side):
    """The same three of one side's bots in a runner trace."""
    last, veh, born = {}, {}, {}
    still = moving = 0
    kills, lives = [], []
    for o in read_rows(trace):
        if o['k'] == 'tick' and o.get('side') == side:
            b = o['bot']
            veh[b] = o.get('veh')
            if not o.get('alive') or o.get('veh'):
                last.pop(b, None)
                continue
            p = (o['pos'][0], o['pos'][2])
            t0 = last.get(b)
            if t0 is None:
                last[b] = (o['t'], p)
            elif o['t'] - t0[0] >= 1.0:
                if math.dist(t0[1], p) / (o['t'] - t0[0]) < STILL:
                    still += 1
                else:
                    moving += 1
                last[b] = (o['t'], p)
        elif o['k'] == 'ev' and o.get('type') == 'respawn' and o.get('side') == side:
            born[o['bot']] = o['t']
        elif o['k'] == 'ev' and o.get('type') == 'kill':
            if o.get('killerSide') == side and not veh.get(o.get('killer')) and o.get('dist') is not None:
                kills.append(o['dist'])
            if o.get('victimSide') == side and o.get('victim') in born:
                lives.append(o['t'] - born.pop(o['victim']))
    return {'stillShare': still / max(1, still + moving), 'kills': kills, 'lives': lives}


def habits(level, recordings, traces, side):
    def summary(name, rows):
        return {'source': name, 'stillShare': round(sum(r['stillShare'] for r in rows) / max(1, len(rows)), 3),
                'killDistance': quartiles([x for r in rows for x in r['kills']]),
                'lifeSeconds': quartiles([x for r in rows for x in r['lives']])}
    humans = [h for h in (human_habits(p, level) for p in recordings) if h['side'] == side]
    out = [summary('humans', humans)] if humans else []
    groups = defaultdict(list)
    for t in traces:
        # Traces grouped by their folder's name before `-s<seed>` (e.g. `off-s3` -> `off`).
        groups[os.path.basename(os.path.dirname(os.path.abspath(t))).rsplit('-s', 1)[0]].append(bot_habits(t, side))
    out += [summary(name, rows) for name, rows in sorted(groups.items())]
    print(json.dumps(out, indent=1))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    b = sub.add_parser('build'); b.add_argument('level'); b.add_argument('files', nargs='+'); b.add_argument('--out')
    h = sub.add_parser('habits', help='players against bots: still share, kill distance, life length')
    h.add_argument('level'); h.add_argument('--recordings', nargs='*', default=[]); h.add_argument('--traces', nargs='*', default=[])
    h.add_argument('--side', type=int, default=2)
    f = sub.add_parser('fetch'); f.add_argument('level'); f.add_argument('--dir', default=os.path.expanduser('~/.cache/bfstats-recordings'))
    c = sub.add_parser('compare'); c.add_argument('atlas'); c.add_argument('traces', nargs='+')
    a = ap.parse_args()
    if a.cmd == 'build':
        out = a.out or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'viewer-4x', 'human-atlas', a.level + '.json')
        build(a.level.lower(), a.files, out)
    elif a.cmd == 'fetch':
        fetch(a.level.lower(), a.dir)
    elif a.cmd == 'habits':
        habits(a.level.lower(), a.recordings, a.traces, a.side)
    else:
        compare(a.atlas, a.traces)


if __name__ == '__main__':
    main()
