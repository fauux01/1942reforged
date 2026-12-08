# Infantry bots and bridges (2026-11-23, fixed, not published)

The owner: "the current bot build struggles to cross any river, they start
crossing it, jump, turn around and keep going back and forth, none can cross
rivers other than vehicles. The infantry can't, no matter the map." Shown on
Liberation of Caen's small stone bridge north of the Canadian base
(`stonebridge_sml_M1` at 984, -714).

## Result

On the owner's link (`map=Liberation_of_Caen&team=1&mode=Conquest&botCount=63
&botSkill=0.5&tickets=2`, the AI worker on, the default), two minutes after
deploying: **12 of the 12 Canadians who reached the deck crossed it** (past
z -735, the far end). Before the fixes below, 2 of 18; the rest turned at
z -690 and came back, over and over.

## The cause: a bridge's deck read as a building's upper floor

`nav-floors.js` reads every floor of the buildings round the flags (the
fireteams' window posts). `upstairs(p)` was "a floor more than `storey` (2 m)
over the terrain". The terrain under a bridge is the river bed: on Caen the
deck is 8 m over it from z -690, where the bank drops into the river. So a man
halfway over the water was "upstairs", and the soldier brain
(`soldier-brain.js` `climbDown`, "upstairs in a building: down its stairs
first") walked him down the "stairs" to the nearest street floor: the bank
he came from. Back on the bank he was not upstairs, came on again, and
turned at the same line. The floor graph is built round every map's flags, so
every bridge near a flag did the same: the owner's "no matter the map".

Fix: `upstairs` is true only for a high floor under a ceiling (`ceiling` m,
a room) or over a cell the bots' map shuts (a roof on a building's
footprint). A deck under open sky over open cells is not a storey. Per floor,
memoised. `FLOORS_DECK.on = false` (an export of `nav-floors.js`) puts the old
test back for an A/B.

How it was found: the bots' brain runs in the AI worker (`ai-brain.js`), whose
page mirror carries only `waypoints: {tactical, kind, assault}` and an empty
`_brain`, so a trace of `__botCtl` on the page sees nothing. `?aiworker=0`
keeps the AI on the page, with the same failure and the real state: the turning
men carried `_brain.exit`, and their yaw went round a full turn in 1.4 s at
z -690 with the route's steer point straight ahead.

## Two smaller faults fixed on the way

- **Level sweeps took a rising deck for a wall** (`bot-route.js`
  `wallAhead`): `bodyClear`, `jumpAhead`, the shut-cell escape and `bot-aim.js`
  `fleeHeading` swept a sphere level and hit the deck's ramp (ny 0.97) 1.4-4.5 m
  on: no point ahead read clear, and the knee test saw a "low wall" (the
  jumps). A hit on ground a soldier can stand on (`ny >= MAX_GROUND_SLOPE`) is
  stepped onto and the sweep goes on; steeper is a wall as before.
  `WALL_AHEAD.slopes = false` for an A/B. The jumps on the bridge went from 2-12
  a man to 0.
- **The look-ahead never looked past friends** (`bot-route.js` `lookAhead`):
  in a crowd, `predictObstacles` plants every still friend within ~15 m as a
  2 m circle. With a Sexton on the deck's mouth that walled the 11 m deck.
  The route search already squeezes past the men's own side on its last try
  (`extendRoute`), but the look-ahead traced every route point against the
  circles, saw none, and counted every tick as obstructed. Now, when no point
  is clear, it looks again without the `p:` (soldier) circles; hulls stay.
  `LOOK_PAST_FRIENDS.on = false` for an A/B.

## Counting crossings

A tracer on `__bots()` every 200 ms: a soldier on foot in the box x 970-998,
z -684..-760 with y over 33 (on the deck, not in the river) has reached the
bridge; one whose lowest z passes -735 has crossed. Deploy first: the bots are
held until the player deploys (`__deploy.selectAny(); __deploy.spawn()` after
the class screen's button).

## Not done

- Checked on Caen only. The floors fix is general (any deck over lower ground
  near a flag); another map's bridge has not been watched.
- The tool tests (`tests/test_bot_route.py`) run against `viewer/`, not
  `viewer-4x/`, where this was changed.
- Not published.
