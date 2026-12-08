# Plane fire, sliding wrecks and air streaks

Local mod for the 4x viewer (`tools/bf1942-models/viewer-4x`). The owner asked
for three changes on 2026-11-18:

> when a plane is on fire, the flames go forwards, not backwards, it looks very wrong.

> when I crash a plane even in high speed the wreck is completely static ... just don't be static.

> could you try to add air streaks for each bullet fired from a fighter plane? ... the white
> streaks can disappear after 0.5-1 sec ... should be broken up a bit like the volumetric
> ground fog

## 1. Flames that trail the plane (`effects.js` `advance`)

A burning plane's bundle (`e_Bf109Fire`, `e_StukaFire`) is an attached run with no
`attach.velocity`. Its emitters add the emitter's speed to each particle
(`addEmitterSpeed`), so the run works out its own velocity from how far its anchor
moved since the last frame.

The world steps at 30 Hz but the page draws at the screen's rate. On a frame where
the plane's node had not moved, the run read a speed of zero. On the next frame it
read one step's move divided by one frame's time, roughly twice the real speed. The
flames then took up to twice the plane's speed and ran out ahead of the nose.

The fix: the run keeps `stillFor`, the time since its anchor last moved. When the
anchor moves, it divides the move by that whole span. If the anchor stays still, the
last velocity is kept for up to 0.25 s, then set to zero.

Measured on a burning Bf109 at 99 m/s:
- The run's velocity was (-55.7, 9.6, -81.5), against the plane's (-55.8, 9.1, -81.6).
- Particles leave 3-4 m ahead of the hull origin (the engine cowl) and fall behind with
  age: 0 m at 0.2 s, -13 m at 0.8 s, -35 m at 1.5 s.

## 2. Wrecks that slide (`vehicle-wrecks.js`, `WRECK_SLIDE`)

An aircraft that dies on the ground, or a falling one that comes down, now keeps its
horizontal speed if it is at least `minSpeed` (8 m/s) and not over water.

While it slides:
- **Slowing down:** friction of 5 m/s² plus a drag of `0.12 * speed`.
- **Spin:** it turns about the vertical at up to 2.4 rad/s, in a random direction,
  and the turn dies away with the speed.
- **Ground:** it follows the ground at the height it landed with.
- **Slopes:** uphill costs speed and downhill gives it back (energy, `gravity`
  9.81 m/s²), never faster than it landed.
- **Stopping:** it stops at a wall ahead (a collider cast of 3 m), at a bank steeper
  than `maxGrade` (0.5 m per m), at the water's edge, below 0.5 m/s, or after 6 s.

When it stops, its hull is published at the new place (`hull-bodies.js`
`republishHull`). Then it sinks (`sinkStart`) or freezes with the scenery, as before.
While it slides, `userData.fallingWreck` keeps the scenery freeze off it.

A Spitfire killed 12 m over the Battle of Britain airfield at 70 m/s landed at about
45 m/s and slid 114 m in 5 s on the flat. Before the `maxGrade` cut, one that came
down in a valley climbed a 42-degree bank by 31 m.

## 3. Air streaks behind aircraft rounds (`round-streaks.js`, `smoke-ribbon.js` `ROUND_STREAK`)

Every round from an aircraft gun (`ballistics.js` `aircraftRoundLaw`) gets a white
ribbon. It is drawn with the same camera-facing ribbon as the rocket smoke, with its
own settings:

- **Start and length:** it starts once the round is 14 m out, so it does not open
  across the pilot's windscreen. It follows the round for 0.4 s (about 300 m) and is
  then left to fade.
- **Width and life:** each point lives 0.75 s (plus or minus 30%). It is 0.07 m wide
  where it is laid and spreads to 0.75 m.
- **Breakup:** two octaves of 1D value noise along the trail (an 8 m cell), drifting
  with age, multiply each point's opacity. They pass through a smoothstep cut that
  rises with age (`gap0` 0.28 to `gap1` 0.66), so the streak comes in patches that
  part as it dies. A third noise varies the width by plus or minus 60%.
- **Pooling:** trails go back to a pool (`pool: true`), with at most 72 at once. A
  round holds its trail's `gen`, so a trail that was evicted and reused is never
  pushed by the wrong round.
- **Ending:** a hit ends the streak at the surface. The round's clock or a scene
  `clear()` ends it where it is.

`?roundstreak=0` turns it off.

Measured after a half-second Spitfire burst: 8 trails of 91-100 points, peak opacity
0.38-0.50, with about half of each trail's points lit.

## Not done

- No tuning against IL-2 footage; the numbers are a first pass for the owner to judge
  in flight.
- The streak is unlit white (`MeshBasicMaterial`), so at night it shows as it does by day.
