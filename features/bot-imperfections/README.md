# Bot imperfections: human hands, temperaments and memory

Status: built 2026-12-18, on by default in `viewer-4x` (local mod). `?humanlike=0` on the
page, or `HUMANLIKE=0` in the headless runner, turns all of it off: every bot is then the
bot from before.

The owner wanted the bots to act more like human players without copying any one player's
movements. Retail gives every bot the same personality (`StandardWeights`, bot-decision.js)
and the same reaction and aim. Here each bot is a person with his own hands and temper, and
the side remembers a little more. Everything here is INVENTION, labelled so in the code.

## What each bot gets (`viewer-4x/bot-traits.js`)

A bot rolls one archetype, plus about +-25 % of personal spread, keyed on his player id. He
keeps the same temperament through his respawns. Over a side every multiplier averages
about 1 (`tests/test_bot_traits.py`), so the side gets no easier or harder, only less alike.

| Archetype | Share | Reacts | Aim wander | Spots still men | Chases | Patience | Reloads early under |
|---|---|---|---|---|---|---|---|
| regular | 40 % | x1 | x1 | x1 | x1 | x1 | 30 % of a magazine |
| aggressive | 25 % | faster | more | worse | 1.7x as long | 0.6x | 10 % (runs dry in fights) |
| cautious | 20 % | slower | less | better | 0.6x | 1.3x | 50 % |
| camper | 15 % | about x1 | less | better | 0.3x | 1.6x | 45 % |

## The imperfections

- **Timing.** The pause before he fires on a new target (`TACTICAL.reactMin..reactMax`), and
  the moment before he notices one, scale with his `react`. This is in `soldier-brain.js`
  `chooseTarget` and `bot-decision.js`.
- **Aim.** The first swipe's error and the lag of his tracking scale with `aim` and `lag`.
  After the swipe his hold now wanders and settles: a slow sway of `AIM_DRIFT.amp` rad
  (0.012, about 0.6 m at 50 m) that dies away over about two seconds. This is in
  `bot-plans.js` `execMouseTurretAimAt`.
- **Spotting.** A man past 25 m who moves under 0.6 m/s is noticed on each look with chance
  `(25 / d) ^ 1.5 x spot`; otherwise the next look at his band tries again. At 100 m that is
  about one look in eight. This is in `bot-sense.js` `_overlooks` (`STILL_SPOT`). The
  engine's band and frustum law is left alone.
- **Ammo.** He tops up in a lull, 2.5 s after his last shot with nobody in sight, once he is
  under his `reloadAt`. The rounds left in the old magazine go with it. Down to 3 rounds
  against a man past 60 m, he reloads rather than shoot them. An aggressive bot's low
  `reloadAt` leaves him reloading mid-fight. This is in `bot-referee.js` `reloadsEarly`
  (`RELOAD_LULL`).
- **Peeking at posts.** At a window post, how long he ducks under fire and how long he holds
  the post scale with `patience`.
- **Stops and corner peeks** (`soldier-brain.js` `pauses`, `STOP`). They apply on the move with
  nobody in sight, on the run in to a flag and on the hunt.
  - **Corner stop:** the way to a known enemy, or the nearest enemy flag, within 70 m is
    blocked where he stands but open from 1.6 m to one side. He stops crouched, eyes on the
    corner, for 2-4.5 s x patience. He steps out to that side to look (0.45-0.8 s) and back,
    every 0.9-2.2 s. There are no two corner stops within 8 s.
  - **Look stop:** every 14-28 s / patience, with an enemy or an enemy flag within 120 m, he
    crouches 1.2-3 s x patience and looks round. Not on a push, the run in, or within 20 s of
    a spawn.
  - **No stops at all** while leaving the spawn area or capturing.
- **Settling at firing spots** (`soldier-brain.js` `settles`, `SETTLE`; the atlas's `fight`
  layer through `human-atlas.js` `humanUseOf(.., 'fight')` and `humanFightSpot`).
  - **Where:** in a 16 m block where the side's players fired a lot (the top quarter of the
    level's fight ground), each look (every 0.5 s) settles him with chance 0.2.
  - **The spot:** he walks to the 4 m cell within 12 m that players fired from most, if it is
    open and walkable.
  - **How long:** 12-35 s x patience, crouched. A camper lies prone, and a cautious man half the
    time. He fights from the spot what comes in range (the `settle` mode), then moves on. The
    next settle waits 20-40 s / patience.
  - **When:** on the walk (on a push too), holding an area, and on the run in to a flag at
    0.4x as long (`runIn`). Not on the flag he is taking, nor on the hunt.
  - **Which sides:** only a side the level's atlas covers. On Berlin that is the Soviets; the
    Axis have no recordings yet.

## Memory

- **Where the enemy went.** While a target is in sight, his pace is tracked. Once sight is
  lost, the hunt goes 3 s of that pace ahead (at most 18 m, on walkable ground), not to the
  spot where he vanished. How long a bot hunts scales with `hunt`. This is in
  `soldier-brain.js` (`seenMoving`, `guessWhereHeWent`, `GUESS`).
- **Deaths on a route.** The commander already raised a lane's cost for the side's deaths
  along it (`_dangerAt`, 15 m, half-life 90 s). With this layer on, only massacres count: 3
  or more deaths within 15 m of each other inside 60 s (`massacreMin`, `massacreWindow`).
  One man shot on a street is no reason to leave it, but a street where a group was cut down
  is avoided until the danger decays. Lane failures (a team wiped out) still count as
  before. This is in `doctrine-commander.js` `_markMassacre`.
- **Vehicles and flags that mattered:** not built.

## Measured (Berlin, 2026-12-18)

The headless runner ran Berlin with the commander, 24 a side, for 300 s on seeds 1..5, with
the layer off and on. `human_atlas.py habits` reads the same measures from the two Berlin
recordings (Soviet side only) and from the runner's traces.

| | Off | On | Real players |
|---|---|---|---|
| Flags taken, 5 matches (Soviet) | 14 (7) | 25 (13) | |
| Kills, 5 matches | 1092 | 1029 | |
| Route failures, median | 127 | 136 | |
| Soviet life, median s | 22.3 | 29.3 | 40.0 |
| Axis life, median s | 27.1 | 31.6 | |
| Soviet time holding still | 14.8 % | 15.5 % | 25 % |
| Soviet kill distance, median / q3 m | 9.1 / 17.0 | 9.8 / 16.1 | 13.5 / 33.7 |

Each imperfection fired in every match. Per 5-minute match, with 48 bots, the counts were:

- about 120-340 still men overlooked;
- about 240-310 hunts sent ahead;
- 6-10 early reloads.

The reload held back to save the last rounds against a far man never fired: Berlin's fights
are close.

What moved: lives got longer, toward the players', and more flags changed hands. The bots
got a little less deadly, but routes failed no more often.

What did not move: the bots still hold still far less than players do (15 % against 25 %),
and they fight closer (players' q3 is 34 m against 16 m).

### Stops and corner peeks (same day, seeds 1..5)

| | On, before stops | With stops | Real players |
|---|---|---|---|
| Flags taken, 5 matches | 25 | 22 | |
| Kills, 5 matches | 1029 | 1014 | |
| Route failures, median | 136 | 181 | |
| Soviet life, median s | 29.3 | 28.8 | 40.0 |
| Soviet time holding still | 15.5 % | 13.5 % | 25 % |

Per match there were 41-72 corner stops, 35-64 peeks and 4-13 look stops. Flags, kills and
lives are unchanged within the spread between seeds. Route failures range from 62 to 271
between seeds of one arm, so their median is noise at five seeds.

Still time did not rise. A peek is a sidestep, which counts as moving. About 50 stops of
about 3 s are around 1 % of 48 bots' 300 s. The first version barely stopped at all: a bot
counted as hurrying for 20 s after every spawn and on every push, and on Berlin that covers
most of a short life.

The gap to players' 25 % lies elsewhere. Their still time is spent where they settle: holding
a doorway at a flag, or lying at a firing spot for a minute. Longer settles at the spots where
players fight (the atlas's `fight` layer) are the lever for that, not more stops on the walk.

### Settling at firing spots (same day, seeds 1..5; Soviets, the side the atlas covers)

| | With stops | Full settles | Settles, 0.4x on the run in (kept) | Real players |
|---|---|---|---|---|
| Soviet flags taken, 5 matches | 11 | 6 | 10 | |
| All flags taken | 22 | 15 | 19 | |
| Soviet kills, 5 matches | 388 | 472 | 478 | |
| Axis kills, 5 matches | 626 | 577 | 581 | |
| Soviet time holding still | 13.5 % | 20.4 % | 17.6 % | 25 % |
| Soviet life, median s | 28.8 | 26.5 | 27.9 | 40.0 |
| Soviet kill distance, q3 m | 18.2 | 16.9 | 19.0 | 33.7 |
| Overlap with players' ground, 16 m | 0.248 | 0.266 | 0.288 | |

There were 21-43 settles per match.

- **Players' habits.** Settling moved the Soviets toward players: more still time, more kills,
  and their ground closer to the players'.
- **Flags.** Full spells on the run in cost half their flags, since attackers sat down on the
  way. At 0.4x the flags are back within the spread between seeds.
- **What is still short.** Life length (28 s against players' 40 s) and kill distance (19 m
  against 34 m at the far quarter).
- **First tries.** Settling first fired almost never (one settle in two minutes). Bots spend
  little time walking freely: most of it is the run in to a flag, window posts and holding an
  area. Settling had to reach those modes to matter.

## Open

- **Holding still:** settling brings the Soviets to 17.6 % against players' 25 %. The Axis need
  Axis recordings to settle at all.
- **Peeks:** a corner peek only looks. Firing from the peek happens when the bot sees the enemy
  and its fight logic takes over.
- **Vehicles and flags that mattered:** the side remembers a tank that got kills or a flag
  fought over all round, and goes back to it.
- **Matches:** temperaments are keyed on the bot's id alone. Salt them with a match seed if
  rounds start to feel alike.
- **Data:** more recordings, and the Axis side, before any of this is tuned to players.
