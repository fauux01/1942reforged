# The human play atlas: where real players go

Status: built 2026-12-18. The atlas is extracted, loaded and measured. Leaning the bots' lanes
on it was tested on Berlin and made them worse, so that part is off (`COMMAND.humanLanes`).

The owner asked how to make the bots act like human players. The idea was to learn from
the round recordings players share on bfstats.io. The bots must not copy any one player's
track, or every round on a level would look the same. So the recordings become
tendencies on a grid (how much players walked, fought and died on each piece of ground), and
the bots' own planning reads those as weights.

## The data

Shared recordings: `https://bfstats.io/stats/recordings` (public, paged by 24). On
2026-12-18 there were 102 recordings, 19 GB in all, 24 of them in the public feed. Each is the
ndjson of `features/round-replay-capture`:

- positions 10 times a second (`s`, written only when something moves);
- seats (`p`), every shot (`f`), and scores with kills and deaths (`e` `score`, kinds 3..5);
- flags (`cp`), vehicle entries, kits and chat.

A client recording is complete for its own side and sees the other side only within view
distance + 20 m (round-replay-capture section 19). The atlas therefore counts only the
recording player's own side.

Berlin has two client recordings of real rounds, `94xeqjf6q7` (40 min, 81 players over the
round) and `gbajxxr2ad` (55 min). Both were recorded by Soviet players, so Berlin's atlas
has the Soviet side only: 95 minutes of play, 15.1 hours of on-foot time, 1,834 cells.

## The atlas (`tools/bf1942-models/human_atlas.py`)

```bash
python3 tools/bf1942-models/human_atlas.py fetch berlin                 # every public client recording of the level, to ~/.cache/bfstats-recordings
python3 tools/bf1942-models/human_atlas.py build berlin <recordings...>  # -> viewer-4x/human-atlas/berlin.json and index.json
python3 tools/bf1942-models/human_atlas.py compare viewer-4x/human-atlas/berlin.json <runner trace.jsonl>...
```

- The grid has 4 m cells in the page's frame. A recording's z is the page's negated
  (Soviet_HQ at z 1960.99 in a recording, -1960.99 on the page).
- `walk`: seconds an on-foot soldier of the side stood in the cell. A soldier counts as on foot
  when the object the player controls is a `*Soldier`. Time is resampled at 10 Hz from each
  man's last position, so a man holding still counts. Only time while the round is being
  played (`gameStatus` 1) on the right level is kept.
- `fight`: seconds he fired from the cell (one per half second); `death`: his deaths there.
- No names, player ids or tracks are kept. The recordings stay outside the repository.
- `tests/test_human_atlas.py` checks the resampling, the side filter, the frame and the layers
  on a synthetic recording.

The page loads `human-atlas/<level>.json` beside the level when `index.json` lists it
(`human-atlas.js` `loadHumanAtlas`, from `level-load.js`), as `extras.humanAtlas`. It goes to
the AI worker with the rest of the level's `extras`. `?humanatlas=0` leaves it out. The
headless runner reads the same file (`sim/level.mjs`; `HUMAN_ATLAS=0` leaves it out). The
commander sees it as `view.humanAtlas`.

## The test: lanes leaning on the atlas (Berlin)

What was tried (`doctrine-commander.js` `_pickLane`, `_humanLaneUse`):

- **Human use of each lane:** the mean of the atlas's 16 m blocks over the lane's own points
  (past the shared way out of the base, away from the other lanes). On Berlin the Soviet lanes
  differ clearly, from 0.06 to 0.62.
- **The weight:** a lane's cost was lowered by `humanLaneWeight` x that use.
- **The roll:** a team's first pick of a lane was rolled among the lanes within 1 of the
  cheapest that have not failed. A repick, or a team that was wiped out, takes the cheapest.

The headless runner ran Berlin with the commander, 24 a side, for 300 s on seeds 1..5. There
were four arms. "Overlap" is how closely the Soviet bots' on-foot time matches the atlas over
16 m blocks: 1 means the same spread, 0 means nowhere alike.

| Arm | Soviet captures (5 seeds) | Overlap, mean | Route failures, median |
|---|---|---|---|
| none (today's bots) | 11 | 0.290 | 158 |
| human weight only | 9 | 0.244 | 231 |
| roll only | 9 | 0.255 | 197 |
| both | 10 | 0.255 | 251 |

An earlier version (the weight 2 against the lanes' best, the roll also after a wipe) was
worse: on seeds 1..3 captures fell from 13 to 7 and route failures doubled.

Every arm left the bots further from the humans and took fewer flags. So `humanLanes` is
off, and `_pickLane` is again exactly what it was.

## Why, and what to try next

- **The comparison is not like for like.** The human rounds run 40 and 55 minutes, and most
  of their time is in the long fight south of Brunnenstrasse, between Bernauer and Mitte. A
  5-minute bot match never gets there. Build the atlas from the same stretch of the round as
  the bot run (a `--minutes` cut), or run the bots for a whole round, before judging a change.
- **Lane choice is not where the bots differ most.** The overlap is about 0.29 whatever lane
  they take. Bots and players differ more in where they stop and fight than in which street
  they take out of the base.
  - The `fight` layer, which counts where players shoot from, is the next lever: weight the
    commander's posts (`_postFor`) and holds by it.
  - Then the pacing: how long a player stays in one place, and stance under fire.
- **More data.** Two recordings from one side are too few. The Axis side has none at all.
  `fetch` picks up every new public recording, and the server recorder
  (`features/server-replay-recorder`) on a community server would record both sides whole.
