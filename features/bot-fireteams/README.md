# Bot fireteams: smarter infantry (local mod)

The page's default doctrine in this local copy (`?doctrine=fireteam`;
`?doctrine=garrison` is the old default, `?doctrine=sai` the engine's). An
INVENTION on top of the garrison: the engine's SAI still picks strategy and
targets, one bot still guards each held flag.

| file | what |
|---|---|
| `viewer/doctrine-fireteam.js` | the play: teams, flanking, wedge, bounding, armour escort (`FIRETEAM` knobs) |
| `viewer/bot-decision.js` | `TACTICAL`: fear (cover weight by health and incoming fire, courage after 8 s), friendly hulls as cover |
| `viewer/bot-plans.js` | `SUPPRESS`: short bursts at a target that has just gone behind cover |

Every order the play hands out carries `tactical: true`; the bot-level
changes read only that flag, so the 'sai' and 'garrison' doctrines are
unchanged (a seeded `sai` trace is byte for byte the same).

## What the play does

- **Teams of 3..5**, drawn once from the command's seeded random. A leader on
  foot or at the wheel of a ground hull; gunners and passengers never lead.
- **Own approach**: a leader on foot whose goal is over 120 m away first walks
  to a flanking point 55 % of the way and 35 % of the distance off to his
  team's side (30..110 m, walkable, tried narrower then the other side). Given
  up after 20 s without getting 5 m closer. Hulls drive their own route.
- **Wedge** slots behind and beside the leader, not one file.
- **Bounding** with a ground enemy within 110 m of the leader: half the team
  holds and fires, half moves 25 m on, swapping every 6 s. Aircraft are not
  contact.
- **Armour escort**: a team led by a tank or APC walks behind it; the hull
  holds while a man is more than 18 m behind (20 s at most); every other man
  near a free seat rides.
- **Fear**: TakeCover weight x1.5, up to x3 near death, x1.5 again under fire;
  after 8 s in cover with nothing landing near him a bot's weight drops to
  x0.6 and he moves on. A friendly ground hull within 20 m is a cover object.
- **Suppression**: a target last seen under 4 s ago draws 0.6 s bursts every
  1.5 s (guns with 20+ rounds only).

## Measured (El Alamein, 16 a side, 600 s, headless runner)

| seed | doctrine | captures | kills | tickets lost |
|---|---|---:|---:|---:|
| 1 | fireteam | 4 | 29 | 58 |
| 1 | garrison | 8 | 32 | 108 |
| 2 | fireteam | 5 | 23 | 89 |
| 2 | garrison | 6 | 32 | 76 |

In the page (64 bots, 90 s trails) the infantry spreads over several routes
and spends ~7 % of its samples in TakeCover where the garrison's spent none.

## Round two (Berlin)

- **Jeeps and trucks** (a `ground` hull, not a `tank`) with an enemy on the
  ground within 100 m: everyone aboard gets out (`WPLeave`) and stays out of
  vehicles for 25 s (`noMount` on the order; bot-mount.js `urgencyChange`).
  Only a tank can lead a team; a jeep driver drives his own order.
- **Defence**: a held flag with 2+ ground enemies within 120 m draws the
  nearest foot teams within 450 m (one per 4 enemies, at most 2, at most 40 %
  of the side's teams), who hold within 14 m of the flag (no vehicles) until
  it has been quiet for 20 s.
- **Tanks lead**: a foot team whose leader is within 70 m of a friendly
  bot-driven tank that is moving roughly its way falls in behind it (leader
  11 m back, wedge behind him; at most 2 teams a tank). A tank waits for its
  own team only when a man is 40 m behind, 6 s at most, then not for 10 s.
- **Bounding** starts at 80 m; the moving half follows the team's real route
  (a fixed 25 m step went into city blocks), the holding half holds.
- Follower slots past a wall (not walkable in a straight line from the leader)
  fall back to the leader; a follower within 8 m of his slot is in it.

Berlin, 16 a side, 600 s, headless:

| seed | doctrine | captures | kills | route failures |
|---|---|---:|---:|---:|
| 1 | fireteam | 0 | 91 | 1366 |
| 1 | garrison | 3 | 213 | 362 |
| 2 | fireteam | 1 | 85 | 774 |
| 2 | garrison | 1 | 197 | 173 |

The fireteams die less than half as often and take fewer flags. Route
failures are mostly the SAI's own `WPMoveTo` from the Allied base, which the
garrison also hits; the fireteams spend longer near it. In the page (48 bots,
90 s) the bots spent 27 % of samples firing and 30 % in cover.

## Round three (Berlin, owner's play test)

What the owner saw, and what changed:

- **Soviets never left spawn.** Two causes. (1) Every bot plants standing
  friends as path obstacles; a crowd in the Soviet base's way out walled it
  shut (4323 failed route ticks in 150 s against garrison's 1272). A tactical
  bot whose widest search fails now searches once more past his own side's
  soldiers (bot-route.js `extendRoute`): 533. (2) Followers walked off to the
  parked tanks (`Change` was the top behaviour in the base): a man in
  formation no longer mounts of his own accord (`noMount` on `WPFollow`).
- **Lone runners, no group push.** Bounding is gone. A team stops at its rally
  line (half the way to its goal, 35..85 m short; a fixed 85 m sat in the
  Soviet spawn on Berlin, whose first flag is 107 m out) and the goal's push
  goes when two teams wait, or six men, or 25 s, or the goal is quiet: every
  team on it assaults for 60 s with fear 0.7 ("Follow me!", "Go!",
  "Attacking!"), then regroups and goes again.
- **Overrun teams.** Two men lost in 20 s with an enemy within 70 m: the team
  holds for 20 s, its leader radios "Requesting reinforcements!", and the
  nearest free team within 300 m answers "Roger that!" and comes for 40 s.
  Defending a flag radios "Defending!". The radio is the page's own
  (`comms.receive`, the F-key path); the runner has none.
- **Team kills.** A tactical bot holds fire while a friend is within 1.2 m of
  his line of fire, and, with an explosive (grenade, rocket, main gun), within
  8 m of where it lands (bot-plans.js `friendInLine`). The tank gunner's
  approach-fire path had no check; with it, seed 1 went from 7 team kills to
  0. The page's "X is no more" lines are deaths it could name no killer for
  (or a man's own blast), not team kills: a team kill prints "killed a
  teammate".
- **Heads flicking left and right.** The perf round's "re-decide every other
  pass" rebuilt a cover plan every other tick, alternating its move and its
  look: decisions are now skipped only while a bot is walking (MoveTo). And a
  tactical move that cannot get closer (within 5 m for 1.5 s, or at all for
  3 s) is over, instead of steering 12 degrees each way every tick.
- **Grenades on infantry.** A tactical bot with a grenade throws it at
  infantry 7..22 m off, 80 % of the time at one he cannot see and 30 % at one
  he can, once every 12 s, never with a friend within 8 m of the landing.
- **Suppression** never fired: a bot's `ammo` is -1 (unlimited); the test
  now reads the magazine (`rounds`).

Berlin, 16 a side, 600 s, headless, after all of it: seed 1 2 captures, 123
kills, 0 team kills; seed 2 0 captures, 115 kills, 0 team kills (garrison:
213 and 197 kills, 1..3 captures). Taking positions inside buildings was not
attempted (whether Berlin's nav maps reach indoors was not checked).

## Round four (still stuck at spawn; seeing through walls)

The Soviets spent 90 % of their time in their spawn on Berlin (z < -1930) and
0 % past the corridor to the first flag; the garrison's spent 35 % past it.
What held them, and what changed:

- A team losing men at its own door held there (`pinned`): no pinned hold
  within 80 m of the side's own uncapturable flag, and 10 s, not 20.
- Flank points went into city blocks: flank only to goals over 200 m off.
- Followers followed a leader stuck in the spawn: a leader who has not got
  5 m closer in 10 s leads nobody, his men go for the goal.
- Tanks waited for their infantry in the spawn: they do not wait now
  (`escortWaits: false`).
- Pushes: four men or two teams or 12 s at the rally line.
- Fear 1.2 (was 1.5), 0.5 in an assault (was 0.7).
- Cover only from enemies seen now and rounds landing near (not heard, not
  remembered behind a wall); moving, the prone threshold sees half the
  attacker strength unless under fire, and none in an assault.
- Friend berth: 2 m off the line for an automatic, 3 m for a rocket or a
  shell, and no friend within 4 m of the shooter for those.

Berlin, 16 a side, 600 s, seeds 1..4:

| | garrison | fireteam |
|---|---|---|
| Soviet samples past the corridor | 29 / 35 / 13 / 25 % | 1 / 33 / 19 / 39 % |
| Soviet captures | 2 / 1 / 0 / 2 | 0 / 1 / 1 / 1 |
| team kills | 14 / 4 / 12 / 31 | 4 / 0 / 2 / 2 |
| prone share near the spawn | 8..33 % | 13..23 % |

Seeds swing widely on this map; one run is not a measurement.

## Round five: the commander (`doctrine-commander.js`, the page's default)

The owner played ten minutes of Berlin and the Soviets never left their spawn.
What was really happening (24 a side, headless, traced):

- **The Axis camped the Soviet door.** With no Soviet flag it can take (the
  base is uncapturable), the engine SAI's attack order for the Axis is the
  `RussianBaseExit` area: the Axis armour parked across the one street out
  of the Soviet spawn. On one seed a Hanomag's MG42 gunner made 117 of 160
  Soviet deaths, another made 77, a Panzer IV 27. Rifles do little to a
  gunner behind a halftrack's shield.
- **The Soviets queued into it** one team after another down the same
  street, stood to duel at range (Fire 7.5 beats MoveTo 1.5), lay down in
  the spawn under fire, and their own tank, held at its stage point, corked
  the street.

The commander, one per side, over the fireteams:

- **Objective**: the enemy flag nearest the side's own flags, weighted by its
  area value. One whose waves keep failing is set aside only if another is
  about as near (Berlin's next flags are through the same street).
- **No objective** (all enemy flags uncapturable): the side **defends**: two
  in three teams hold the front flag, the rest the next, the tanks at the
  front flag. No more parking on the enemy's spawn.
- **Lanes**: up to three separate ways from the side's front flag to the
  objective on the infantry map (1 m BFS, a 3 m band closed round each lane
  for the next); teams spread over them by danger, load and failures.
- **Waves**: teams stage 30 % along their lane and go together when half the
  assault force (at least five) is staged, the first staged team has waited
  30 s, or 45 s have passed. A wave below 35 % of its strength, or 90 s old,
  without the flag, failed: its lanes are marked and it regroups.
- **Danger map**: the side's deaths, half-life 90 s, weigh the lanes.
- **Priority target**: an enemy with 4+ kills on the side in 90 s; tanks
  within 300 m go to 40 m of him. Every tactical bot's target score is
  multiplied by 1 + 0.75 a recent kill of his (to x4).
- **Tanks lead**: they go for the objective (or the priority target), never
  hold in a street.

Bot level (tactical orders only):

- In an assault a target past 25 m weighs 0.3: men advance and shoot what is
  close. Within 45 m of their own base flag, fear 0.3: out first.
- 0.2..0.5 s to bring the gun onto a new target before the trigger.
- A move wedged for 3 s backs off and sidesteps for 1 s and plans afresh,
  three times, then stops.
- Friend check on the ground plane, as a cone: 1.2 / 2 / 3 m plus 2 / 3.5 /
  4.5 degrees for a rifle / an automatic / an explosive; 2 m round the
  shooter for an explosive; 8 m round an explosive's landing.

Berlin, 24 a side, 600 s:

| seed | Soviet samples past the corridor | first capture | kills Axis / Soviet | team kills |
|---|---:|---:|---|---:|
| 1 | 58 % | 88 s | 28 / 45 | 0 |
| 2 | 56 % | 133 s | 89 / 121 | 3 |
| 3 | 40 % | 125 s | 85 / 79 | 2 |

(The garrison, 16 a side: 13..35 %, team kills 4..31.) El Alamein, 24 a side,
600 s, seed 1: commander 4 captures, 35 kills, 0 team kills; garrison 6, 49,
1. Not done: aircraft attack runs, gunner/driver coordination, positions
inside buildings.

## Round six: shooting, standing up, real second routes

The owner: bots lay next to an enemy and did not shoot him, lay down too
much, took no other route, and many still sat in the spawn. Measured with a
trigger counter (bot-plans.js `TRIGGER_STATS`, Berlin, 24 a side, 180 s):
tactical bots in Fire tried to shoot a target with no line to it 17383 times
against 5641 shots fired; the friend check blocked 2993 more.

- **Blind targets**: a target with no line for `BLIND_GIVE_UP` (2.5) s is
  given up (the engine's feedback veto) and the plan ends, unless it is
  within a grenade's throw (7..25 m) with a grenade in hand and no friend
  near it: then the next plan throws (`_forceGrenade`). No-line tries fell
  to ~3000-5000; shots fired stayed ~5000-6000.
- **Friend check**: right at the muzzle only a man straight in front blocks
  (0.5 m, widening 0.35 m a metre to the full clearance), so a prone group
  shoots past the men beside it. The reaction delay applies at most every
  2 s, so a flickering target choice cannot hold the trigger.
- **Prone**: the engine lets a bot change pose only 10 s after the last
  change (`POSE_CHANGE_GATE`), except to go prone: every dive for cover
  left him down for ten seconds, crawling if he moved. Tactical bots: 2 s
  (`TACTICAL_POSE_GATE`), and on the move they stand unless under fire and
  below half health. Prone near the spawn fell from 20..27 % to 6..9 %.
- **Routes**: Berlin's Soviet base has exactly one way out on the bots' map
  (with an 8 m band closed round the first route, no second exists to any
  Axis flag). Lanes now share the first 80 m and split after it: east and
  west of the block to Brunnenstrasse (140 m, 148 m); `laneLoadPenalty` 3
  spreads the teams. Staging at 15 % of the lane, before the street.

Berlin, 24 a side, 600 s:

| seed | kills Axis / Soviet | first capture | Soviet past corridor | prone | east / west | team kills |
|---|---|---:|---:|---:|---|---:|
| 1 | 56 / 71 | 228 s | 50 % | 6 % | 72 / 28 % | 3 |
| 2 | 65 / 111 | 291 s | 33 % | 8 % | 84 / 16 % | 0 |
| 3 | 74 / 130 | 165 s | 45 % | 9 % | 80 / 20 % | 0 |

Not done: positions inside buildings. The bots' map is one ground layer
(no stairs or floors), and whether its cells reach into Berlin's ground
floors was not checked.

## Round seven: close-range shooting, gunners on tanks, sliding floors

- **Men side by side not shooting.** The blind give-up used the engine's
  20 s feedback veto, which lifts only for a man moving: two soldiers who
  had once lost sight of each other then stood together and never fired.
  The give-up now vetoes for `BLIND_VETO` (4) s. Within `FRIEND_CLOSE`
  (10) m of the target only a friend `FRIEND_CLOSE_BERTH` (0.6) m off the
  line holds the shot.
- **Gunners on tanks unkillable.** A half-body seat (a man in a hatch: the
  tanks' MGs) had no hit capsules and no body (`seatedBodyAt` and
  `capsulesOf` returned null): every round passed through him. He now has
  his upper body's capsules (bot-visuals.js `LOWER_BODY` left out); the
  rounds' line test still stops one that would pass through the hull.
- **The player sliding on floors** (and every bot): `#contactLaw` runs the
  friction only when the handler runs, |v|^2 >= 0.1 (0.32 m/s); below it
  there is no normal and no budget, so the last few tenths of a metre a
  second never went on a static mesh (the terrain's push-out hid it
  outdoors). A soldier asking to go nowhere, grounded or on ground with a
  normal over 0.7, now settles (walking-body.js `SETTLE_*`). Headless, on
  Berlin's raised platform: 1.09 m slid in 3 s at a steady 0.13 m/s before,
  stopped dead after. A man wedged on a seam at a platform's edge can still
  hold a speed with no travel.
  This one changes every soldier, the engine's bots too: the seeded `sai`
  trace is identical with this file reverted, and differs with it.
- **Cover in the streets**: wall feet of the infantry map within 14 m are
  cover objects for tactical bots (`WALL_COVER`); in the sample the level's
  own cover objects still won the choice. **Strafing**: a man on his feet
  firing at someone past 8 m sidesteps one way then the other every
  1.2..2 s (`STRAFE`).

Berlin, 24 a side, 600 s: seed 1 61 / 60 kills, capture at 180 s, 42 % past
the corridor, 0 team kills; seed 2 62 / 102, 144 s, 60 %, 0; seed 3 96 / 70,
185 s, 39 %, 1; prone 5..8 %.

## Round eight: the bots' map opened from the geometry (`viewer/nav-open.js`)

The owner was right: Berlin has routes the bots never took (behind the Soviet
spawn, between buildings, over rubble). The bots' map is the level's baked
`Infantry1` search map, the one BF1942's own bots used, and it paints all of
those shut. For the commander and the fireteams (`env.openNav`, default on
for those doctrines) the referee now opens, inside the flags' box + 120 m,
every blocked cell where a ray down from 40 m meets ground no more than
1.1 m over the map's height (a step, rubble, a low wall), with 1.75 m of
headroom and no wall within 0.35 m at 1 m up. Berlin: 100992 of 123984
blocked cells opened in ~0.25 s (its buildings are mostly roofless ruins:
walls stay shut, the floors inside them open). Cells under barbed wire (the
wire meshes' boxes + 1 m) are shut.

- The engine's strategic routes run on the engine's paint
  (`nav.strategicBlocked`; on the opened map its floods failed every long
  route: 220000 route failures a match), and a tactical goal under 45 m is
  routed by the local search alone, on the opened map.
- Lanes split 12 m from the start (was 80), up to 4, up to 2x the shortest:
  with a 6 m band the Soviet spawn now has 3 separate routes to each of the
  near flags (114 / 130 / 223 m to Brunnenstrasse; 4 to Bernauer).
- A tactical man jumps a step 0.45..1.2 m high 1.2 m ahead of him on his
  route (`JUMP`).
- A tactical man's look that flips hard from one side to the other between
  ticks is damped to a quarter (the gun swinging 10 degrees each way).

Berlin, 24 a side, 600 s: kills Axis / Soviet 31 / 113, 63 / 84, 27 / 61;
the Soviets take Brunnenstrasse every seed; Soviet samples out of the base
by 20 m column: east of the main streets (x 1840) 3 / 20 / 18 %, west
(x 1780) 12 / 5 / 7 %; route failures 59..73; team kills 0..2.

Not done then: upper floors (one layer per cell), bots fleeing a grenade at
their feet.

## Round nine: walls on the opened map, the spawn pocket, grenade fear

The owner: most bots walked into a wall and stood there all match, both
teams, on the alternative routes; most of the map stayed empty.

- The cell test alone opened the floors of Berlin's roofless ruins, and a
  thin wall between two open cells was invisible to it: the bots planned
  through it. `nav-open.js` now also tests every step between two open
  cells where one was opened: the soldier's sphere (0.3 m) swept at his
  chest from one centre to the other, floors no more than 1.1 m apart. A
  barred step shuts the opened cell(s). Then the flood from the engine's
  free ground shuts every opened pocket it does not reach. Berlin: 3513
  cells opened (of 82000 candidates), still 2 separate routes from the
  Soviet spawn to each Axis flag (184 / 354 m to Mitte, 117 / 241 m to
  Brunnenstrasse, 261 / 416 m to Bernauer).
- The worst stuck spot was the Soviet spawn at (1791, -1962): under an
  overhang the map paints shut, a wall 0.5 m to the east between it and
  every free cell, open to the west. The shut-cell escape walked to the
  nearest free cell, through that wall, for the whole match (half of all
  stuck time). It now searches the cells within 10 m, stepping only where
  the soldier's sweep at hip and chest is clear, to the nearest free cell,
  and walks that path (`ESCAPE`, bot-route.js).
- The route's look-ahead (the farthest of the next ten points the map
  traces clear to) slipped past thin walls on the opened map: next to the
  spawn it picked a point 19 m on through the wall in front of the man,
  who walked into it. A tactical man on foot now steers only at a point
  his sphere sweeps clear to at the hip and the chest (`bodyClear`); the
  front point stays allowed.
- Grenade fear: a tactical bot's grenade warns the enemies on tactical
  orders within 9 m of where it lands (75 %); they stand and run from it
  for 2.2 s, whatever their plan was (`GRENADE_FEAR`, bot-referee.js;
  `fleeGrenade`, bot-aim.js).

Berlin, 24 a side, 600 s, seeds 1 / 2 / 3: share of walking time stuck
(under 0.5 m in 3 s) 15 / 14 / 14 % (23 / 26 / 27 % before this round; the
garrison doctrine 23 %); 10 m squares walked 221 / 223 / 213 (197..215
before, garrison 195); the Soviets take Brunnenstrasse every seed (106 /
367 / 179 s); kills Axis / Soviet 124 / 85, 97 / 91, 51 / 118. The
simulation runs ~7 % slower (the sweeps). The engine doctrine's trace (El
Alamein, seed 3, 90 s, `walking-body.js` stashed) is byte-identical.

## Round ten: the crowd at the Soviet spawn, every grenade feared

The owner (a recording, two screenshots): the Soviets stay in their base,
confused; nobody runs from the grenades he throws at his own side; most of
the map is still empty.

- Grenade fear only ever fired for a bot's grenade. Now the referee scans
  the page's live rounds every third pass (`scanGrenades`): a round that
  rests and runs a fuse of at most 10 s (both grenades: 3 s) warns every
  man on a tactical order within 9 m of it, either side, once per man and
  grenade, 85 % of the time; he runs for up to 2.5 s. 12 warnings in the
  first minutes of a live Berlin match. The simulator flies no rounds:
  `warnOfGrenade` still warns there.
- No waves (`continuous`): the waves held every team at a staging point by
  the base for up to 45 s and called them all back to it on a failed
  wave. Each team now pushes up its own lane; a team wiped out (its new
  leader back at the base) marks its lane failed and takes the best lane
  again; 8 team wipes on one objective set it aside if there is another.
- A second objective: every third team goes for the next flag when it is
  within 2x the first's score (Berlin: Mitte beside Brunnenstrasse).
- Flanking teams: every other team prefers the longest lane.
- Lanes: the band closed round each lane is 4 m (was 8), lanes up to 3.2x
  the shortest (was 2.0). The commander had one lane to each flag; now 2
  to Brunnenstrasse (139 / 147 m), 3 to Mitte (271 / 299 / 375 m), 2 to
  Bernauer (283 / 419 m).
- Medics on tactical orders stop only for a friend under 60 % (they topped
  up men at 64..90 %, 0.3 hp a second, and healed each other in a ring at
  the spawn's exit); the lower fear near the base reaches 80 m (was 45).

Berlin, 24 a side, 600 s, seeds 1 / 2 / 3: stuck 16 / 19 / 17 %; 10 m
squares walked 218 / 204 / 210 (unchanged); Soviet samples within 60 m of
their spawn 33 / 39 / 34 % (35 / 56 / 31 before); Brunnenstrasse falls at
127 / 114 / 157 s (106 / 367 / 179). In the simulator 153 of 158 Soviet
lives leave the 60 m round the spawn, median 16 s; live, by 100 s, 6 of
24 were within 60 m and 21 within 100 m, in a firefight with the Axis
line 30..50 m ahead (Brunnenstrasse is 110 m from the spawn).

Not done: the map is still mostly empty. One flag falls a match, so the
front stays between the Soviet spawn and Brunnenstrasse / Mitte and the
north of the map is never reached; the Axis only holds its flags
(`_holdFront`). Next: an Axis that counterattacks and patrols, and a
Soviet attack that carries on past the first flag.

## Round eleven: the soldier brain

The owner: both sides stand still instead of pushing, on every map; make
moving forward a base rule, not a Berlin patch; and rewrite the bot
behaviour rather than patching the engine's.

Why the patches gave little: the engine's bots pick one of eight behaviours
a tick and each takes the whole soldier (Fire stands him still, TakeCover
puts him down, a firing man's pose is prone for ten seconds). Every rule of
the commander and the fireteams sat on top of that and lost to it.

`soldier-brain.js` (new) runs every man on foot on a tactical order (the
commander's and the fireteams') and writes his inputs itself each tick:
advance (his route, the gun on a known enemy), bound (an enemy in sight
within 80 m: a run of 2.5..4 s to the nearest cover toward his goal,
shooting on the move, then 1.8..3.2 s crouched shooting from it, half a
team in each phase by id), rush (an assault order within 35 m of its
point), close (under 14 m: shoots, stepping side to side), hold (crouched
on a hold, in cover toward the threat; a wide hold is worked through),
scout (in a wide order area with nothing to fight: a fresh spot every 12 s
leaning to the nearest enemy flag), hunt (at an assault point, or holding,
with nobody in sight: after the enemy he saw last, within 150 m and 30 s).
A move that gives up (`execInfantryMoveTo` after its back-offs) short of
its point takes a 12..25 m detour and tries again. It reuses the engine's
parts: target choice, aim, trigger (friend check, blind give-up,
suppression, grenades), the legs (routes, body checks, escape, jumps).
Medics with a wounded friend and nothing within 30 m, men boarding,
leaving or posted, and every bot not on a tactical order keep the
engine's behaviours; `?brain=0` on the page turns it off.

Also in this round, for every map and side:
- Fire and movement outside the brain too (`fireAndMove`, bot-plans.js),
  and a man advancing keeps his feet while he fights (bot.js `_poseOf`).
- A side holding fewer flags than the enemy defends with one team.
- A side with nothing to capture (`_holdFront`) pushes two of three teams
  to a line 45 % of the way to the nearest enemy flag (no nearer than 70 m
  to an enemy spawn) as an assault; the third holds the flag.
- Grenade flight takes the first heading off straight-away with 3 m of
  room for the body.
- An order's `point` is [x, z]: the first `fireAndMove` read it as
  [x, y, z] and never moved anyone.

Berlin, 24 a side, 600 s, seeds 1 / 2 / 3, before the brain (the round's
other rules in) -> with it: standing still (under 0.5 m in 3 s, every man
on foot) Axis 43 / 45 / 34 % -> 27 / 23 / 24 %, Soviets 36 / 33 / 30 % ->
18 / 18 / 16 %; stuck while walking 14 / 18 / 16 % -> 9 / 7 / 9 %; kills
in the match ~160..220 -> 251 / 313 / 254; 10 m squares walked 214 / 236 /
217 -> 220 / 247 / 255; one capture a match either way; redeploys 26..50
-> 73..128. El Alamein, seed 1: standing still 12 / 16 % (the commander
before) and 19 / 15 % (garrison) -> 12 / 22 %; captures 6 and 5 -> 4;
stuck 9 % -> 10 %. The engine doctrine's trace is byte-identical.

Not done: Berlin still sees one capture a match; redeploys (the page's
no-progress net) are up; vehicles keep the engine's behaviours.

## Round twelve: parts, wire, spawns

The owner, after round eleven ("way better"): men walk into barbed wire and
die; they linger at the spawn; half the force stays on a captured flag;
classes should play their parts; spawn near the fight; take the vehicles
at the base.

- Barbed wire is a wall (`bot-wire.js`, new): the 1 m cells under every
  triangle the static index files as an `Obstacle`'s. The move a tactical
  man writes is checked last (bot-aim.js `writeInput`): the part that would
  take him within 0.7 m of wire 1 m on is dropped (he slides along it); a
  man inside walks out to the nearest clear metre. Berlin has two wire
  pieces (110 cells, at the Soviet spawn and its exit street), El Alamein
  77 (5153 cells). Time spent in wire, El Alamein: 0.04 % -> 0.00 %.
- Parts (`soldier-brain.js` `roleOf`, from the kit's name): medics heal the
  most hurt friend under 75 % within 35 m when no enemy is within 20 m,
  crouched (flat under fire), never themselves; a man under half health
  goes to a medic within 40 m and gets down by him; snipers shoot from
  where they are out to 250 m (prone past 50 m) and back off from a man
  inside 35 m; AT soldiers shoot infantry past 15 m with the side arm;
  machine gunners (Assault kits with an automatic) stay 1.6x longer on the
  trigger, keep a hidden man under fire 9 s, prone past 30 m. In formation
  a medic walks 8 m farther back, a sniper 20 m (doctrine-fireteam.js
  `_follow`, the role from the referee through the doctrine's view).
- The first 20 s after a spawn a man runs for the front and fights only
  what is within 30 m (the rest on the move).
- Defence: 20 % of the teams at most (was 40), one team a flag (was two),
  12 s after it goes quiet (was 20).
- Spawns (bot-referee.js `frontSpawnFlag`, the tactical doctrines): 25 % of
  the time a flag with a free seat at one of its points, 60 % of the rest
  the flag nearest an enemy or neutral flag, else any.
- Tanks pointing at the sky: not reproduced (a minute of the two Soviet
  tanks' pitch axes in a live match, every sample level).

Berlin, 600 s, seeds 1 / 2 / 3: standing still Axis 30 / 34 / 33 %,
Soviets 24 / 27 / 15 %; stuck while walking 6 / 7 / 6 %; Soviet samples
within 60 m of their spawn 52 / 29 / 23 % (35 / 54 / 63 % in round eleven).
El Alamein, seed 1: standing still 13 / 16 %, captures 5, 10 m squares
walked 3799 (3284 in round eleven).

## Round thirteen: snipers on their own, medics with the men, tanks forward

The owner: medics and snipers sat in a corner of the Soviet side and would
not come up; medics carry machine guns and belong with the infantry;
snipers are lone wolves on wild flanking routes, always flat when they
have a line, moving when they have none from there; tanks too far back;
movement a little choppy.

- Snipers (`soldier-brain.js` 'vantage'): a vantage point 80..170 m from
  the enemy they watch (their last sighting in the last 60 s, else the
  nearest enemy flag), swung 0.5..1.9 rad off their own side's line to it,
  walkable, with a clear line from a prone eye to it preferred; there, flat,
  the gun on it. A target in sight is always shot flat; flat with the line
  to him blocked for 3 s, or 15 s at the vantage with nobody in sight, he
  finds another. Snipers no longer lead a fireteam (doctrine-fireteam.js).
- Medics trail their slot by 2 m (was 8) and fight with the team; they heal
  friends under 60 % (was 75 %) when no enemy is within 35 m (was 20), and
  leave a patient they get no nearer to in 4 s for 15 s.
- A tactical tank driver's cover weight is 0.3 of the engine's
  (`TACTICAL.hullFear`).
- A defending side's pushing teams stop 100 m short of an enemy spawn (was
  70: the Axis line sat in the street out of the Soviet spawn and pinned
  the Soviets in on one seed).
- Smoothness: measured live, 106 fps, at most one world tick a frame, the
  bodies blended between ticks; the bots think every tick within 120 m of
  the camera (was 80), every other within 300 m (was 200); a stance is kept
  1.5 s (was 1.0).

Berlin, 600 s, seeds 1 / 2 / 3: standing still Axis 26 / 27 / 28 %, Soviets
22 / 18 / 21 %; Soviet samples within 60 m of their spawn 32 / 27 / 26 %;
Brunnenstrasse falls at 84 / 131 / 83 s; captures 3 / 1 / 1; 10 m squares
walked 256 / 260 / 268; Soviet tanks' mean distance to Brunnenstrasse 35 /
31 / 54 m, the men on foot's 51 / 46 / 42 m. El Alamein: standing still
10 / 16 %, captures 6, squares walked 4470.

## Round fourteen: rides, climb, aim at aircraft, weapon changes

- Rides: the brain had no boarding of its own (the engine's Change ran only
  in the decision loop it replaces), and every follower carried `noMount`:
  on El Alamein whole sides walked. A man 200 m or more from his order's
  point with a free ground seat (not a fixed gun) within 40 m goes back to
  the engine's behaviours, whose Change boards him (`soldier-brain.js`
  `rideNear`); a follower far (`rideFrom` 200 m) from the team's goal no
  longer carries `noMount`.
- More vehicles with more bots: past 64 players (a full retail server) the
  pad delays shrink in proportion, to 35 % at most (`deployables.js`
  `calcSpawnDelay`, `CROWD_PLAYERS`); at 64 or fewer the engine's draw.
- Wheeled hulls (a `GroundVehicle` drive: Willys, Kubelwagen) driven on a
  tactical doctrine take no step steeper than 17 degrees up or 30 down in
  the local search (`bot-route.js` `climbOf`, `nav-search.js` `climb`); with
  no route inside that, the engine's search. The jeeps route on Tank0, a
  tank's slope.
- Aim at aircraft (the tactical doctrines): a gunner leads a plane with his
  estimate of its velocity (0.6 s lag) and his aim point wanders round it by
  6.5 % of its speed in metres (`bot-plans.js` `airAim`). A Spitfire at full
  speed was tracked like a laser.
- Weapon changes: the brain's choosers (the target's weapon, a grenade, the
  AT man's side arm, the medic's pack) go through one switch: 0.6 s before
  the new weapon fires, kept 2 s (`soldier-brain.js` `wantWeapon`). The slot
  flicked between weapons tick to tick, and a grenade left the hand the tick
  it was picked.


## Round fifteen: out of the spawn, every way round, into the buildings

The owner (Berlin, up to 256 bots): the Soviets ran in circles round their
spawn and most never left it at 128 a side; they only ever took two or
three streets and never turned off the main one; nobody used the windows of
the buildings in the middle of the map; El Alamein's bots wandered and
climbed dunes.

What the traces showed (Berlin, 128 a side, 150 s, headless):

- **Running in circles.** A follower's goal was a wedge slot in his
  leader's frame, swung by the leader's heading every pass and snapped onto
  the leader himself behind a wall; a stalled leader sent his men to his own
  waypoint by the base, where they arrived and crouched. A Soviet's goal
  jumped to his far side 1.4 times a minute (10 more jumps sideways); 67 of
  192 Soviet lives that lasted 40 s never got 60 m from where they spawned;
  the median life took 34.5 s to.
- **A clinic in the base.** Medics healed anyone under 60 % within 35 m and
  the wounded walked back to the nearest medic: a third of the Soviets
  lingering in the base were medics at work there. Snipers lay down and
  shot from wherever they first saw an enemy, the spawn too.
- **Only the main street.** The lanes were found one after another, each
  closing a band round itself for the next; every route that shares the
  street out of the base with the shortest lane and splits later was shut
  with it, and was never found.

What changed:

- **Lanes by the man** (`doctrine-commander.js` `_laneAdvance`): every man
  of an attacking team walks the team's lane by his own progress, which
  only goes forward in his life, to the waypoint past the one he is at, a
  few metres to his side of it (`laneSpread`); his order is shared by every
  man on the same waypoint and side, so it re-plans nobody. Infantry no
  longer tags along behind a passing tank (`_tankFor` is off).
- **Lanes every way round** (`findLanes`): two Dijkstra searches over the
  ground (one from each end), costed by slope (`laneCost`: 1 + 3 a metre of
  rise, as the engine's own step cost, + 25 a metre past a 0.3 rise), and
  each lane the cheapest way through a via point round the objective: in
  front of it, either side, behind (`flankAngles` x `flankRadii`). Kept when
  not over 2.6x the shortest, not out and back on itself, and 40 % of it
  away from the lanes kept. Berlin, Soviet base: 6 lanes to Brunnenstrasse
  and Mitte, 4 to Bernauer, one of them out of the back of the base through
  the ground floors opened below. 20..30 ms each. Built and left off (tried,
  and slower on Berlin in five seeded runs: first flag at 106..205 s against
  73..108 s): via points round the start too (`exitAngles`, a lane out of
  every way out of the base for every objective), a team at its base
  weighing its lane again every 20 s (`repickEvery`), and a cap on the
  flanking teams' pull to the longest lane (`flankPullMax`, `flankLongMax`).
- **Several objectives**: up to `objectivesMax` enemy flags at once, one per
  `teamsPerObjective` teams, each team drawn by 1 / score.
- **The defending side's push line** spreads across the front
  (`frontSlots` x `frontSpread` m) instead of one 10 m circle.
- **Leaving the spawn** (`soldier-brain.js` `EGRESS`): until a man is 45 m
  from where he spawned (60 s at most) he neither heals nor walks to a medic,
  and a sniper does not settle there, and only an enemy within 45 m stops
  him to fight (he shoots the rest on the move); a wounded man never walks
  back to a medic farther from his goal than he is. (A first version fought
  nothing past 30 m while leaving: at 128 a side the Soviets ran past the
  Axis line at the street mouth and died five to one.)
- **Ground floors** (`nav-open.js` `interiors`): the probe goes on down
  through a roof to a floor at street level; the flood from the street still
  shuts a room no door reaches. Berlin: 4446 cells opened (3513 before).
- **Every storey** (`nav-floors.js`, new): every floor of every building
  within 160 m of a flag, read by rays down through each surface; floors of
  neighbouring cells linked within 0.95 m of rise with the soldier's sweep
  clear; what links to the street is reachable. Window posts: a reachable
  floor indoors with a clear view out at the eye over a sill (or on an upper
  floor), 3.5 m apart, each with its path from the street. Berlin: 3402
  upper-floor cells reachable, 207 posts (193 upstairs, up to 12 m), 0.8 s.
- **Posts** (`soldier-brain.js` 'post', `_postFor`): a holding team mans
  the windows round its flag that see 35 m out toward the enemy; every
  fourth attacking team, for its first 120 s on an objective, takes windows
  40..130 m from it that see it, on its own side and not in its own base;
  snipers take them 60..180 m out. The man walks to the door, steers up the
  path (the body climbs the stairs), and at the window crouches with the gun
  out, standing to shoot. He walks the path (`POST.pace`) and a point counts
  as passed once he is nearer the next: at a run he overshot the landings
  and went on up the next flight. A post must see what it is there for (an
  overwatch post the flag or the ground either side of it, a defender's the
  ground toward the enemy) and is never in the side's own base. A post he
  cannot climb to in 5 s (10 s to the door) is left for 60 s. Climbing men
  think every pass on the page.
- **Contact reports**: a team that sees twice its own men in enemies within
  70 m (at least 4) calls them in ("Enemy infantry spotted", "Requesting
  reinforcements"), every 30 s at most, and the nearest free teams within
  250 m, one per four enemies up to two, answer ("Roger") and go to its
  leader as an assault; an answering team goes straight to the caller (its
  wedge on him had the same circles).

Berlin, 24 a side, 240 s, seeds 1..4: the Soviets take Brunnenstrasse every
seed (73 / 108 / 97 / 101 s; 110 s before this round, seed 1, 180 s) and are
ahead on tickets at the end in three; kills Axis / Soviet 63 / 57, 70 / 63,
93 / 49, 67 / 65; a Soviet life's median time to 60 m from where it spawned
14..15.5 s (28.5 s before). El Alamein, 64 a side: 11..12 s, no life over
40 s that stayed, 4 captures in 240..300 s. Berlin, 128 a side: before,
67 of 192 Soviet lives over 40 s never left the spawn and the median took
34.5 s; after, 34 of 227 and 25 s, and on seed 1 at 180 s the Soviets are
ahead (tickets 108 / 176, kills Axis / Soviet 118 / 204; 0 captures). An
earlier step of this round (leaving the spawn fighting nothing past 30 m,
no contact reports) lost the same seed 337 / 127 at the mouth of the street
out of the Soviet base. Not
done: the windows are taken but rarely (1..5 posts reached a match on
Berlin, few shots from them); Berlin at 128 a side still has one street
out of the Soviet base on the bots' map, where most of the dying is.

Tests: `tests.test_bot_ai`, `test_doctrine`, `test_strategic`, `test_landing`,
`test_sim_match` pass (127). The whole `verify.sh --skip-e2e` selection on
the owner's machine ran 3586 tests with 28 failures, none in the bot code:
levels not exported there (Wake, Bocage, Gazala), the `three` package
missing for the node harnesses, git commits the regression corpus names.

## Round sixteen: the windows

The owner: use the windows much more. Measured with the brain's counters
(`soldier-brain.js` `BRAIN_STATS.post*`), Berlin, 24 a side, 240 s: a whole
match handed out 8 posts, 3 were reached, 3 failed at the door, and the men
there saw an enemy on 0 of 11653 ticks. What held each step:

- **Handed out.** A post had to see the flag; Berlin's flags stand in
  streets and squares the windows round them mostly do not see (6 of 159
  posts 40..130 m from Brunnenstrasse, none for Bernauer). Now a post is
  taken for the ground it covers: each post keeps its `sight` (points along
  each view at the eye every 8 m as far as it is clear, and from an upper
  floor where rays pitched 8, 18 and 32 degrees down meet the street), and a
  zone is a set of 6 m cells: for a defender the enemy's lanes in from its
  flag (last 120 m) and rings round the flag; for an attack's overwatch the
  rings round the objective and its own lanes' last 90 m. The post covering
  the most of it (to 12 points), less a point every 25 m to walk, is his.
  Two defending teams in three now hold from windows (one pushes), round the
  front flag and the next; a threatened flag's defenders (`_defendOrders`)
  take windows within 55 m of it first; every third attacking team gives
  overwatch for its first 150 s on an objective.
- **Seen.** Only what a man at the window can see counts: the level's view
  distance (Berlin's fog: 55 m; `viewDistance` on the command's view), not
  the 150 m a window looks down a street. At the window his gun sweeps four
  points of the ground the post covers, one every 1.6 s (`postLooks`,
  `POST.scanEvery`): past 27 m a bot's eyes take in a 60 then a 30 degree
  cone a pass (bot-sense.js `FRUSTUM_FOV`), and staring at one spot he saw
  an enemy in front of him, in the clear, within his view distance, on 30
  of 441 ticks. He watches standing (crouched, his eye was under most
  sills), ducks 1.5 s in 5.5, and stays down under fire with nothing to
  shoot at.
- **The door.** Progress to it is walking (2 m in 12 s), not getting nearer:
  a route round a block takes him farther from it a while, a crowd holds
  him. Within 15 m and stalled on the route, he steers straight at it for 4 s.
- **The stairs.** A step or stair more than 0.35 m over his feet within
  1.8 m: he jumps it. A man already in a building (sent from one window to
  another) walks the floors from where he stands (`pathFrom`), not from the
  street door eight metres under his feet.
- **No calls from the base.** A team within 80 m of its own base flag does
  not call for help: at 128 a side a Soviet team still in the spawn saw the
  Axis line at the mouth of the street out of it (twice its numbers within
  70 m) and called, the answering teams walked back into the base to it and
  called in their turn; 101 of 215 Soviet lives over 40 s never left (34 of
  227 before the round).
- **Help is for the enemy's work.** Every death now reaches the doctrines
  with its cause (`botDied(id, { cause, attackerId })`, bot-referee.js):
  `enemy`, `friendly` (a team kill), `world` (barbed wire, which the page
  hands in as `environment` even when it names the last enemy to hit the man;
  a fall, drowning or a damage field, which take the hit points straight off
  the armour and reached no doctrine before: the referee now tells it at the
  respawn tick), or `self`. Only the enemy's kills count toward a team being
  pinned and calling for reinforcements; the lanes' danger map keeps the
  enemy's and the world's (a lane through wire is a bad lane), not a
  friend's. A medic no longer goes to a wounded man within 1.5 m of wire.
  Measured (24..32 a side, 240 s): the world and friends killed 1..7 of a
  side's men a match, the enemy 9..85; teams were pinned 0..2 times, and the
  calls (16..20 a match) are the contact reports, which count enemies seen.
  The headless runner has no wire damage (the page applies it), so a wire
  death is not in these numbers.

Berlin after the round, 240 s: 24 a side seed 4, Brunnenstrasse at 61 s,
Soviets ahead (234 / 180), kills 53 / 58; 128 a side seed 1, Brunnenstrasse
at 95 s (the first capture at 128 a side in any run), Soviets ahead (139 /
107), 26 of 204 Soviet lives over 40 s never left the spawn; seed 2, no
capture, Axis ahead (147 / 64), 23 of 180. Each side keeps 6..8 men in
windows on average at 24 a side; 33..53 men reached a window a match and
the door and the stairs failed 1..3 and 1..13 times.

## Round seventeen: the owner's play test of sixteen

The owner, Berlin, 256 bots on the page (about 10 fps): the Soviets never
got out of their spawn and were down to 6 tickets; the Germans stood at the
Soviet door; the Soviets never took the two T-34s at their spawn and the
Germans drove them off; Germans went into the houses and up to the second
floor, but many jumped out of the windows.

- **Nobody at the enemy's door.** A man's hunt (after the enemy he saw last,
  150 m) is never within 80 m of an enemy base (`BRAIN.baseKeep`,
  `nearEnemyBase`), and a team within 90 m of one does not call for help
  (`enemyBaseKeep`): the hunts and the answers to calls took the Germans to
  the door of the Soviet spawn and held it shut. (The push line already
  stopped 100 m short of an enemy base.)
- **The side's tanks are crewed** (`_crewTanks`): each free driver's seat of
  a tank the side may take goes to the nearest man on foot within 60 m not
  at a window, a `WPBoard` he keeps till he is in or the seat is taken. The
  lanes' `noMount` (any lane point within 200 m of the objective) had kept
  every Soviet out of them.
- **Down the stairs, not out of the window** (`climbDown`, nav-floors.js
  `exitPath`): a man on an upper floor who has to go anywhere walks the
  floors down to the nearest street floor before any route of the map's.
  The map has one floor a cell: his route ran from the nearest street cell,
  which was under the window.
  The first way down was a search of its own from the man, capped at 20000
  floors: in Berlin's joined-up buildings it ran out before the street and
  he went out of the window anyway. It follows the build's flood now
  (`toStreet`, the shortest way down from every reachable floor), and a man
  between two stair treads is found on the floor of the cell beside his.
  (Most drops of 2.5 m in half a second the runner saw were men coming down
  a 42 degree staircase at a walk, not windows.)

## Round eighteen: tanks that fight, a side that pushes, no lanes through windows

The owner (Berlin, 256 bots): the Soviets pinned at the mouth of their
spawn again and took no flag; a third of them queued at a building behind
their spawn, far from any fighting; tanks of both sides stopped and looked
at men in the street without shooting them.

- **Lanes 3 m wide, doors not windows.** The lane out of the back of the
  Soviet base ran through a one-cell gap and through a ground-floor window
  the chest sweep took for a door (its sill is under the chest); its points
  failed the route search hundreds of times a match. A lane cell now needs
  its four neighbours walkable (`laneClearance`), and a step into or inside
  a building is swept at the knee (0.45 m) and the head (1.6 m) as well as
  the chest (nav-open.js `doorKnee`, `doorHead`; the floors' links the same,
  nav-floors.js `kneeHeight`, `headHeight`). Berlin: 4312 cells opened
  (4446), 176 window posts (207), Soviet lanes 2 / 5 / 3 to Mitte /
  Brunnenstrasse / Bernauer, none out of the back of the base.
- **Tanks shoot infantry.** A tank driver with a man in his sights pulled the
  trigger on 37 of 740 samples: the engine's precision for a soldier (0.4 m
  of the turret's predicted miss) held 93 % of the trigger ticks, and the
  MG's table (12 on infantry against the gun's 10) took the gun off men on
  foot. A tactical tank's precision on a man on foot is 4 m for a shell and
  2.5 m for a burst (bot-plans.js `TANK_SPLASH`), and past 12 m it fires the
  main gun at him (bot-perception.js `TANK_FIRE`). Berlin, 24 a side, 240 s:
  trigger ticks fired 0..8 -> 441..2368.
- **Tanks keep moving.** A defending side's tank patrols five points across
  its push line, 20 m apart; an attacking side's circles its objective 14 m
  out; the next point every 20 s or once within 8 m (`_tankMove`). A tank
  after the priority target closes to 15 m (was 40). They sat in a 20 m hold
  at the flag, still for 64 % of their samples.
- **A side losing tickets pushes.** A side with fewer capturable flags than
  the enemy (`bleeding`; Berlin's Soviets always) marks its lane orders
  `push`: past 50 m an enemy is shot on the move, nearer it bounds with runs
  1.6x as long and halts half as long (soldier-brain.js `PUSH`), and it is
  never pinned (it still calls for help).
- **Double tickets on the page.** A match of hundreds of bots spends a
  retail round's tickets in minutes: the page's round starts each side on
  twice its tickets (`?tickets=` sets the multiplier, `?tickets=1` the
  level's own count; round-state.js `ticketScale`, also on a restart). The
  bleed keeps its rate; the room server's rounds and the runner are as
  before.

## Round nineteen: out of taken bases, tanks apart and hunted, grenades thrown

The owner (Berlin, 256 bots, double tickets): better, but the Soviets sat
in a base they had taken; early on they ran along the right-hand wall of
the street out of their spawn; they were still slow out of it; tanks drove
into each other; tanks lived too long; bots threw grenades only at vehicles.

- **No overwatch for a side losing tickets**, and otherwise every fourth
  team for 60 s (was every third for 150 s): the overwatch teams settled
  into the windows of the base just taken, facing the next flag.
- **Lanes down the middle**: a lane cell 1 / 2 / 3 cells (on the 3 m-wide
  map) from a wall costs 3 / 1.5 / 0.6 more (`laneWallCost`). Berlin's
  Soviet lanes: 2 / 3 / 3 to Mitte / Brunnenstrasse / Bernauer.
- **Leaving the spawn at full rate** on the page: a man still leaving it
  (soldier-brain.js `egress`) thinks every pass, as a man on the stairs
  does, whatever his distance from the camera (fed one input for four to
  eight passes in the crush, he walked into the man ahead).
- **Tanks keep apart** (`_tankSpacing`): a tank within 14 m of a friendly
  tank nearer its own goal waits 3 s for it to go first.
- **Tanks are hunted** (`_tankHunters`): each enemy tank within 150 m of the
  side's anti-tank men draws the nearest three (not in a seat or a window)
  to 35 m of it on their side, as an assault; the target choice puts the
  rocket on it. 14..26 hunts a side in 240 s at 24 a side.
- **Grenades are thrown.** The chooser started its cooldown the tick it
  picked the grenade, so the next tick wanted the gun again and the grenade
  went back unthrown; and the trigger wanted a straight line to the target,
  which the cover a grenade is for breaks. A picked grenade now stays
  wanted till it is thrown (3 s at most, `NADE`), and a tactical man throws
  an indirect weapon lined up on its arc with no straight line, if no
  friend is near where it lands. The chooser: 6..25 m (was 7..22), 60 % at
  a man in sight (40 %), every 6 s (8). The headless runner flies no hand
  rounds, so grenade kills show only on the page.

## Round twenty: 256 bots, and tanks off the corners

The owner: about 10 fps at 256 bots on Berlin; tanks stuck on corners and
slow to the front.

Measured on the page (`?perf=1` adds the frame's parts to the FPS readout;
`?mute=1` keeps every AudioContext suspended): 13 fps, a frame of the
world's ticks 58 ms (the bots' AI 39 of it), the bots' drawn bodies 6, the
draw 16.5 (3018 calls, 671k triangles). The headless runner's CPU profile at
128 a side (60 s of Berlin): `cellOpen` 24.6 % of all of it, the local A*
with it a third; the bodies' avoidance 7 %; the collider's rays 11 %.

- **The search's obstacles painted once** (nav-search.js `obstacleMask`):
  the local A* asked every obstacle planted round a man at every cell it
  expanded; now they are painted into a mask of the search box by
  `cellOpen`'s own test and the inner loop reads it. `traceClear` (the route
  smoothing and the look-ahead) tests only the obstacles that reach its
  line's box. The planted-obstacle check in `predictObstacles` is a set, not
  a scan for every body of its nested loop. Each is the same answer: a
  seeded trace (Berlin, 24 a side, 60 s, seed 5) is byte for byte the one
  before. Runner, 128 a side, paired runs on a loaded machine: 17..20 % less
  CPU. (A grid of the soldiers for `avoidBodies` was tried and cost more
  than the scan of 256 it saved: out.)
- **The AI's time budget on the page** (bot-referee.js, `env.aiBudgetMs`,
  `?aibudget=` ms, default 12, `off` for none): past it a bot on foot that
  thought within 0.4 s (0.15 s leaving his spawn) runs his last input
  again, as a far one does; men on the stairs never wait; the order turns
  each pass. The distance law alone left most of Berlin's 256 in its first
  bands. The runner has no viewer and keeps the engine's order and rate.
- **No bots past the fog** (bot-visuals.js): the draw range is the fog's far
  edge + 5 m (600 m before), where a man is the fog's colour against it.
- **Tanks off the corners** (bot-route.js `HULL_STUCK`): a tactical tank on
  a move that has not moved 2 m in 3 s backs off 1.5 s, turning one way,
  and re-plans. Berlin, 24 a side, 240 s: 46 back-offs.

## Round twenty-one: dead-end spawns, prone targets, run-overs, still kits

The owner (256 bots, now 21..29 fps): bots stuck far back in the Soviet
base; bots strafing in front of a prone player and never hitting him; hulls
that drive through men unharmed; kits on the ground that turn.

- **Dead-end spawns** (bot-referee.js `leaveDeadEndSpawn`): a man stood up
  on a point he cannot walk off (a shut cell of the bots' map and no way
  down the floors) is moved on to the flag's next point, at most 6 times, at
  the start, on every respawn and on the stuck net's redeploy. Berlin's
  Soviet point 2_1 stands on a ledge 4.4 m over the street: its men stood
  till the stuck net redeployed them to point 2_2, where they piled up.
  Berlin, 64 a side, 180 s: 46..50 such moves.
- **Prone and crouched targets** (bot-plans.js `AIM_UP`): a tactical bot
  aims at a man's height by his stance, 1.0 / 0.7 / 0.25 m over his feet
  standing / crouched / prone (the engine's 1 m for the rest and for the
  engine's own doctrine), for the aim, the trigger's line and the friend
  check. They shot over a prone man's back.
- **Run-overs** (bot-referee.js `runOverTick`, `RUN_OVER_LAW`): a driven
  tank or ground hull coming at a man on foot inside its box (+0.35 m) faster
  than 2 m/s takes `(v - 2) / 5` of his hit points (0.15..1.5), once every
  0.75 s per hull and man, from its driver, friend or foe; the human on his
  own armour. The speed is the drive's own state (the seat's scene node is
  not moved every tick, and differencing it read crawling hulls at 20..120
  m/s). A tactical driver brakes then crawls while a man of his own side is
  within 7 m of his path, forward or back (bot-route.js
  `hullYieldToFriends`, run at the input write). The engine's soldier branch
  (crash-damage.js `soldierCollisionDamage`, 8 m/s off the top) is still
  wired to nothing.
- **Kits lie still** (kit-drops-page.js `KIT_LIE_STILL`): every drop on the
  page has `yawSpeed` 0; the rules module keeps the engine's turn.
- **Smooth bot movement** (map.html, before `updateBotVisuals`): the bots
  blend their last two tick poses by the frame's alpha, which
  `localLook.present` set only after they were drawn, so they drew at the
  last frame's: at 60 fps on 30 Hz ticks a running man stepped back half a
  tick on every other frame (the owner: "on a different frame rate"). The
  alpha is now set from the world step before. Measured after: a running bot
  advances an even 10 cm a frame. A bot in sight also steps his animation
  every frame however far (bot-visuals.js; beyond 150 m it was every second
  frame); one out of sight still every fourth.
- **Hands** (bot-referee.js `BOT_HANDS`, `handsReady`): a bot fires only
  the item in his hands. A change of item (a plan's weapon, the medic's
  pack, a grenade) takes 0.6 s before its trigger is taken, and on the page
  not before his drawn body holds it (`env.handsHold` -> bot-visuals.js
  `holds`: the swap done, or tried and fallen back). Any change of
  `weaponIndex` now names the drawn item (`heldWeapon`); `bot-decision.js`
  changed it without, so a medic drawn with his pack fired his DP, and a man
  drawn with his rifle threw a grenade out of it (the owner's play test). A
  stab or a throw already under way runs out. The engine's own raise gate is
  4 ticks (hand-fire.js `RAISE_TICKS`). Measured (Berlin, 48 bots, 30 s):
  270 rounds (106 heals, 43 DP, 5 grenades), every one from the item drawn.
- **No knife at range; depots rearm the bots** (bot-fire.js `scoreTargets`
  `usableRange`, bot-plans.js `MELEE_REACH`, soldier-brain.js `resupply`,
  bot-referee.js `refillBot`). The engine's `BBFire` takes a target's range
  from every weapon the man carries, a dry rifle's 300 m included, so a bot
  whose guns had run dry scored a man 100 m off with his knife and stood in
  the street stabbing the air (the owner's play test). On a tactical order
  only a weapon that can fire lends a target its range, and the fire plan
  draws no knife for a man out of its reach. A man whose every gun is dry
  (knife, thrown weapons and a medic's pack aside) goes to the nearest supply
  depot of his side within 400 m and waits in it, down; the depots now rearm
  bots (`setPlayerSupply` with `refillBot`: a spare magazine a cycle per
  weapon, up to the kit's own), which the page never wired.
- **A respawned body over its own corpse** (bot-visuals.js `wasDead`): the
  referee respawns a bot after the world's step, so on that frame his tick
  poses still held where he died and his new body stood up in the idle over
  the corpse for a frame. Both poses now go to where he is on the frame he
  is back.

## Falls and blast flights (viewer-4x, 2026-11-09)

Bots already ran the engine's fall bill (`world-soldier-tick.js`, HP-14), but three
things let them walk away. All local mods.

- **A blast's flight cost nothing.** `F` is the last contact's height, so a bot a
  shell threw 6.6-9 m up off flat ground landed with `F` about 0 (measured).
- **A fall down a facade came in slow.** One 8 m drop landed at 11.7 m/s against
  about 15 free-fall, which billed 10 HP.
- **A fall death was not a death to the game.** The hit points came straight off
  the armour, with no `onDeath`: no corpse, kill line or ticket.

`walking-body.js` keeps the top of the time in the air (`airTop`, `apexHeight` on
the landing record). `fall-damage.js` `thrownLanding` bills a bot from that top, at
no less than the free-fall speed of that height; canopies and water keep their own
law. The referee takes a bot's landing (`world.onBotLanding`) through
`referee.applyDamage` with `environment: true`. `vehicle-hits.js` leaves
`body.thrownBy` when a blast pushes a bot, so a landing that finishes him is that
round's kill. The human's landings are still retail's.

Driven through the real `soldierTick` on Berlin: drops of 5 / 6 / 8 / 10 m leave
25.9 / 19.5 / dead / dead of 30 HP. Thrown straight up with no blast damage:
apex 2.9 m 28.9, 4.2 m 28.5, 5.8 m 21.1, 7.6 m dead. A dead one gets a corpse.
Credit to the shooter was wired but not seen on a real shell's kill line.

## Bots spawn in at the start (viewer-4x, 2026-11-09)

The earlier start delay left every bot standing at spawn and then set them walking
1..6 s apart. The owner wanted them to take a second or two to appear, and not all
at once. Local mod.

At `referee.spawn` a bot on a page with `env.botsHeld` is downed with no death told
(`_firstSpawn`): no corpse, no ticket, nothing the game's alive checks count, and
drawn by nobody. `respawnTick` holds him while `botsHeld` (`map.html`: the player
has not joined, in a local match), then puts him on a random
`BOT_START_STAGGER` (1..4 s) and spawns him through the ordinary respawn, on the
flag he was dealt. The hold no longer depends on the deploy screen being up, so
the briefing counts too; it does not apply to pilot mode, a replay or a room.

Berlin, 64 bots: 0 in the world through the deploy screen, the first at 1.1 s after
joining, the last at 4.5 s, 18 / 20 / 16 / 10 a second, and 56 of 64 had walked more
than a metre 1.5 s later.

## Scouts spot, everyone else shouts (viewer-4x, 2026-11-09)

The owner: the radio was the same few phrases for ever. Local mods.

**The radio.** `botRadio` is off: the fireteams' calls go nowhere. A bot's radio is
now a sniper's spotting call, heard only by his own side (`spotting.js`). The
human's own F-keys are unchanged.

**Spotting.** A sniper at a vantage or a window post, with no man on him, takes
out his binoculars (`soldier-brain.js` `glass`: first after 4..14 s of being set,
then every 16..34 s, 6..12 s if he saw nobody; up 3.2 s, spots after 1.6 s; drawn
holding them through `bot-visuals.js` `drawnWeaponOf`). He names up to 4 enemies
in a 90 degree half-cone, 400 m, with a line to the head or the middle. They are on
his side's minimap, in their own side's colour, and wear a name tag at any range
for `SPOT.seconds` (15), and up to 6 of his side's bots within 120 m of each are
told (`bot.onShotFired`). At most one radio call per 6 s, by what was seen
(`Infantry`, `Armor`, `Airplanes`, `Unit`). The other side's calls and marks never
reach the player. The human spots by pulling the binoculars' trigger
(`map-spotter.js` `spotPull`, 16 degrees, 900 m), which still places the marker.

**Shouts** (`bot-shouts.js`). The game's voice lines measure apart: radio lines are
band-limited (under -70 dB above 8 kHz), shouts are not. `Grenade*`, `Incoming*`,
`charge*`, `GetOutOfHere` were extracted to `maps/_shared/voices/<nation>/` for all
five nations. A man shouts on a change of mind (`MODE_SHOUT`), throwing a grenade,
warned of one, or badly hurt, in his side's language, from his mouth, out to 170 m.
12..26 s per man, 1.3 s between any two, and the last 7 lines are not repeated.

**The player's minimap mark** is `minimap_icon_ring_32x32`, turned with him, under
the side's own arrow (`map-surfaces.js` `drawPlayer`). The ring's arrow is in its
alpha, so it stays with the heading.

Berlin, 64 bots: 47 shouts in the first 76 s of a match; enemy snipers spotting 11
men put nothing on the player's map or radio; a forced spot gave a radio line, map
arrows and tags. Snipers take a while to reach their posts, so spotting starts
about a minute in. Not heard here (`mute=1`).
