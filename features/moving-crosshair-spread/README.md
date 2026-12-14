# Moving crosshair spread

Local mod, 2026-12-14.

## The question

The hip-fire cross should open wider on a sprint and wider still in the air,
and close again as the soldier slows or lands. Walking keeps today's spread,
and standing still stays tightest. The rounds must follow the same state, so
the cross never lies. The owner also asked for the cross's centre dot to go:
the four lines alone.

## Why it is not in `deviation.js`

`deviation.js` is the engine's `HandFireArms::updateDeviation`, decompiled
(DEV-10, DEV-12, DEV-15). Its speed channel is binary on the throttle, so a
walk and a run fill it alike, and its misc channel raises once on the
take-off tick, not while airborne. Sprint does not exist in retail; Shift
running is the local stamina mod (`stamina.js`). So this is a separate share
on top, and the verified engine model stays untouched.

**Air spread is on top of the engine's own jump bloom.** The engine's misc
channel already throws the cone open on take-off; the `air` share multiplies
that, so the gap at the top of a jump reads about 8x the standing gap. It
also widens the aimed (ADS) cone in the air, because `spreadOf` is the one
number for both. That is intended: a shot from mid-jump should not be
accurate.

## What was built

- `viewer-4x/move-spread.js` (no imports): `MOVE_SPREAD` (`sprint` 0.8,
  `air` 1.8 extra share; opens at rate 10/s, closes at 4/s),
  `moveSpreadTarget(input, soldier, sprintOn)` and `easeMoveSpread`.
  Airborne means not grounded, not swimming and not on a ladder. Sprint
  means standing and moving with the stamina run on (`input.walk` false).
- `hand-fire.js` `footFire`: eases `hw.moveSpread` each frame, beside the
  deviation update.
- `ads.js` `spreadOf`: the result times `1 + hw.moveSpread`. `spreadOf` is
  the one number both the cross (`vehicle-hud.js`) and the rounds
  (`hand-weapon.js` `spreadDeg`) read, so the bullets follow the cross.
- The cross's lines keep their length: `CROSSHAIR_FACTORS` radius and size
  are both 5 per degree, so only the gap moves.
- `map.css`: the rule that showed the centre point (`.ch-centre .ch-dot`)
  is gone. The class is still set from the server's
  `serverCrossHairCenterPoint`, but nothing draws it now. The CHTIcon
  fallback dot is a different style and is unchanged. This is a local
  departure from retail: XHIT-11 records the 1x1 centre point as on by
  default. Removed at the owner's request (2026-12-14).

## How it was checked

`tests/test_move_spread.py` runs `tests/move_spread_harness.mjs`: still,
walk, crouch and `?sprint=0` add nothing; sprint and air add their shares;
the ease opens and closes.

In the Browser pane, El Alamein, Kar98k from the hip, gap in CSS px:

| State | WebGL | WebGPU |
|---|---|---|
| Still | 7.21 | 7.21 |
| Walking | 14.84 | 14.84 |
| Sprinting | 26.72 | 26.72 |
| Walking again | 14.94 | 14.87 |
| Still again | 7.21 | 7.21 |
| Jump (peak) | 58.3 | 59.7 |
| Landed | 7.21 | 7.21 |

Screenshots of the four states are in the session notes folder
(`shots-tracers-crosshair`).
