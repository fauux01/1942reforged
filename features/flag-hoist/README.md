# Flags lowered and raised on their poles: the page's own addition

Status: **built** 2026-11-20; published with features/play-fixes-2026-11-20. `flag-hoist.js`, ticked
by `map.html` after the capture rings. `?flaghoist=0` turns it off.

## What the owner asked

"In later BF games the flag you capture actually gets hoisted down
automatically when you stand within the capture zone ... you see the enemy flag
or the neutral flag go down, and your flag goes up. Don't need anything fancy
with animation, just linearly go down the pole to a suitable point." Unsure of
the exact rules, the owner suggested a two-stage process (an enemy flag down to
neutral first, then yours up) and asked for the best solution.

## What retail does

Nothing on the pole. When a point changes hands the cloth swaps in one step
(`ObjectTemplate.setTeamGeometry`, `flag-cloth-teams.js`); a neutral point is a
bare pole. The only progress a player sees is the white flag that rises beneath
the minimap while he stands in a point's radius (HUD-15). The 2026-09 study
(`bf1942-3d-models/spawn-points.md`) already found no raise or lower in the
data. So this is an addition, like the capture rings
(`features/capture-progress-rings`), and labelled as one.

## The rules

Retail's own capture law already has the owner's two stages
(`control-point-law.js`, ledger AI-100): enemies in a held point's radius run
its lose timer down; when it is spent the point goes neutral (`lostControl`);
the get timer then fills for the side standing in it until the point is theirs
(`gotControl`). With nobody in the radius the timers recover. The flag rides
that law:

| the point | the pole |
|---|---|
| held, nothing happening | the holder's cloth at the top |
| being run down (lose timer) | the holder's cloth at the timer's share of the pole: down while the enemy stays, back up when they leave or die |
| neutral | a bare pole, as retail draws a neutral point |
| being taken (get timer) | the taker's cloth at the timer's share: up while they hold the radius, back down to the bare pole if they leave or die |

- "Down" is the hoist at `FLAG_HOIST.lowShare` (0.35) of its height, at least
  `lowMin` (2.6 m): on the 8.2 m vanilla poles 2.9 m, the cloth's foot about a
  metre off the ground. Not the ground, as the owner asked.
- One cloth is never swapped for another part-way up: the one shown goes all
  the way down first, then the other rises.
- The flag moves at most `speed` (0.4) of its travel a second, so a jump in the
  numbers (a LAN room's correction from the server, a replay's seek) is a slide.
  The law's own timers (10 s on most vanilla points) move it at 0.1 a second.
- Only the drawing moves. The point's team, the minimap, the HUD, the tickets
  and anything sent to a server stay the law's.

## Where the numbers come from

The capture rings' own (`capture-rings.js` `ringFor`), so the pole, the ring
and the HUD bar always agree:

| play | source |
|---|---|
| solo with bots | the law itself (`bot-referee.js` `captureTick`) |
| a LAN room or a real server | the rings' estimate over the server's positions, put right by the server's word when a point changes hands |
| a replay | a server recording's own timers, else the estimate over the recording's positions |

## How it moves the flag

A control point's cloths hang from an anchor node on the pole (`kind:
flagAnchor`, `<point>_flag`, at 8.2 m on the vanilla poles) through the
point's joints, and every per-team cloth is skinned to those joints
(`flag-cloth-teams.js`). Moving the anchor's height carries the joints and
whichever cloth is shown, waving: the `FlagBlow` clip drives the joints, not
the anchor (checked: a hand-set anchor height held over ten frames). The shown
cloth is chosen with `showTeamCloth`, the call `capture.js` makes on a change
of hands; when the point changes hands this puts back the one it is still
lowering. A level baked before the per-team cloths (one cloth a point,
repainted in the atlas) only lowers and raises the holder's cloth.

## Checked

Wake, Conquest, solo, no bots, as the Japanese side (`mute=1`):

- On the US-held Airfield: the US cloth came down 8.20 -> 2.87 m over 10 s in
  step with the lose timer (0.80, 0.60, 0.40, 0.20, 0.00 at 2 s steps), then
  the Japanese cloth rose 2.87 -> 8.20 m over the next 10 s with the get timer,
  and the point was taken. Afterwards the Japanese cloth was the one shown, the
  US one hidden.
- On South Base, left after 4 s (the cloth at 61 %): the law reset the point at
  once and the cloth slid back to the top in about a second.
- North Base by eye: the US flag halfway down under "NEUTRALIZING North Base",
  then the Japanese flag rising under "CAPTURING North Base 22%".
- No console errors.

Not run in a LAN room or a replay; both read the same numbers the rings have
been checked against there (`features/capture-progress-rings`).

## Open

- A neutral point is a bare pole, as in retail. The owner pictured a white
  flag there; the game ships no white cloth, so that would be a new asset or a
  plain sheet.
