# The Natter's launch ramp as a rail (viewer-4x, 2026-11-12)

The owner: "in secret weapons: the rocket planes on rails bounce and explode
when you enter them, so the rail system must be implemented too".

## What was wrong

Secret Weapons' Natter stands on a 37 m launch ramp (`natter_ramp_m1`, 9 to
12 degrees nose up) at Peenemunde and Hellendoorn, on four hidden sled
springs. Retail has no rail word: the springs meet the ramp's faces as any
static floor (COL-6).

Boarding it on the page went like this:
- The drive's wheel pass read the terrain 1.3 to 2.3 m below the sled, so the
  plane fell 0.8 m.
- It landed on the ramp's walls, the hull solver threw it, and the crash damage
  took its 15 hit points in two seconds.

The ramp's collision is a beam about 0.7 m wide, with a guide rail beside it.
The sled's runners stand 1 m apart: on the page one runner hung over the
terrain and the other sat on the guide.

Making the whole ramp a floor fixed the deck heights, but not the runners.
`static-settle.js` `markRideSurface` now marks a static under a tilted hull
`rideSurfaceRamp`, and `static-index.js` and `drivable-mask.js` then take
every face of it with normal y 0.85 or more, at any height, as floor. The
deck heights read right along all 36 m, but the runners still miss the beam.

## The rail (`launch-rail.js`, INVENTION)

- **The rail's start:** `markRideSurface` writes the hull's parked pose on the
  hull node as `userData.launchRamp`, without three.js, since `static-settle`
  also runs in node.
- **The line:** the first tick it is flown, the rail is read off the
  collider's deck heights along the nose's heading, from the parked origin up
  to where the deck ends. Measured: 36.4 m and 35.9 m on the two Peenemunde
  ramps.
- **Each tick:** after `vehicle.integrate` (`world-vehicle-tick.js`, all three
  sites), `holdOnLaunchRail` puts the origin back on the line.
  - It keeps the parked attitude and only the velocity along the line.
  - The start is a stop: it never slides back past it.
  - Thrust and gravity both act along the line.
- **Contacts:** `body-world.js` skips the hull's contacts with the static world
  while `vehicle.onLaunchRail` is set.
- **The end:** past the rail's end it is let go and flies.
- `?launchrail=0` turns it off.

The Natter's engine has a fixed throttle (min = max = 80), so it fires the
moment someone is in it.

## Checked on 5274 (Peenemunde)

| Natter | Result |
|---|---|
| 1 | Boarded, 15/15 hit points throughout. Off the ramp's end in under 2 s; 5 s after boarding it was 145 m downrange at 101 m, flying. |
| 2 | The same along its own ramp: 15/15, off the end at 2.8 s, climbing. |

## A tilted hull on a flat floor is not on a ramp (2026-11-12)

Peenemunde's Goblins sit 7 degrees nose up on a flat hangar floor and were
given rails. The ramp test now also asks that the static tops under the hull
rise along it, steeper than tan 4 degrees (`static-settle.js` `rampSlope`).
Only the Natters keep a ramp. See features/sw-rtr-behaviour, "The jets'
exhaust".

## Open

- Hellendoorn's Natters were not loaded. They use the same rule.
- Bots never board the Natter.
- The room server (`server/`) runs `world-vehicle-tick.js`, so it holds the
  rail too, but this was not run.
