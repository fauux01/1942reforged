# Sticky explosives

Local mod. The engineer's explosives pack sticks to any vehicle it lands on
(cars, tanks, boats, planes) and rides with it. Fire from a seat with no gun
of its own (a jeep's driver) works the plunger. So the old trick works: pack
the jeep, drive it into the enemy, and set it off with yourself in it.

## Why it did not work

The pack is a fuse round with a contact body (`contact-response.js`
`FuseRoundBody`). It came to rest on the jeep in world space and stayed there
when the jeep drove off. The engine's stick-to-object path already existed,
but only for rounds whose template declares `isSticky` (FHSW's sticky
bombs); vanilla's `ExpPackProjectile` does not. And a driver has no hand
weapon, so the plunger could not be reached from the seat.

## What changed

- `contact-response.js`: `FuseRoundBody` takes `stickTo(owner)`, the
  objects a round that is not `isSticky` still sticks to.
- `round-launch.js`: a round whose template matches `exppack` gets
  `stickTo` = "is this collision owner part of a `PlayerControlObject`"
  (the same test `kit-drops-page.js` uses). Walls, buildings and the ground
  are unchanged: the pack still falls off them.
- The stuck round follows its object through the existing `followStuck`
  (`projectile-flight.js`), so it turns and moves with the hull.
- `demolitions.js` `detonateSeated`, exported through `hand-weapon.js`:
  the packs without the hand's clip. `local-player.js` calls it on a Fire
  press from a seat whose vehicle has no driven or manned gun.

A seat with a gun keeps its gun on Fire: in a tank, bail out and use the
plunger as before.

## How it was checked

In the Browser pane, El Alamein, Engineer, the Kubelwagen beside the German
base: the pack thrown on the bonnet lay at 1.24 m; driven 2.5 s, it moved
19 m with the jeep at the same height and showed on the bonnet. Fire from
the driver's seat set it off: the driver died (30 to 0 hp) and the jeep
burned out. `tests/test_sticky_explosives.py`: the round sticks to an owner
`stickTo` accepts and falls off one it refuses.

## Open

- Bots do not use the trick.
- Not checked against the network server: a real server's packs follow its
  own rules.
