# Bot boats: carriers, landing craft crews, beached hulls

**Status:** built 2026-11-21, not published. Three defects the owner reported
on Midway, found and fixed in one pass:

1. Both carriers sailed off the map with a bot at the helm.
2. Landing craft crews sometimes never got out, for the whole match.
3. A beached landing craft lay level, bow buried in the sand, stern in the air.

## 1. Carriers sailing for the map corner

"both carriers on both sides will literally just drive out of the map".

**Cause.** A bot that takes a carrier's helm (`Enterprise`, `Shokaku`) gets
the strategic AI's move order into the island's `Base` area. Midway's AI file
gives that area a `Boat` order position of (0, 0); the point is open sea, so
it passes the boat map's test and stands. Both carriers' AI templates declare
`setMaxSpeed 0` (`maps/_shared/vehicle-ai.json`, the same in both expansion
packs), so the engine's `speedControl` wants a speed of 0 and the hull holds
its station. The page passed `m.hullMaxSpeed || m.maxSpeed || null` to the
helm (`bot-plans.js` `steerBoat`): `||` turned the 0 into null, "speed
unknown", and `boatControl`'s fallback for an unknown speed is full ahead.
Both carriers steamed for (0, 0), the map's corner, and out of the combat
area.

**Fix.** `bot-units.js` keeps the template's own word (`aiMaxSpeed`, null when
it declares none; mirrored to the AI worker, `ai-mirror.js` `MOUNT_FIXED`),
`steerBoat` passes a declared 0 as 0, and `boatControl`
(`bot-vehicle-air.js`) treats `maxSpeed === 0` as the engine does: the
throttle only takes off the speed the hull has. Hulls that declare no speed
(`Fletcher2`, `FletcherStatic`) keep the old fallback.

**Checked.** Midway, 16 bots, worker on: before, the Enterprise moved about
1 km in a minute with `bot_8` at the helm. After, with a bot at each
carrier's helm, both stayed within 0.5 m of their start for over a minute.

## 2. Landing craft crews that never got out

"sometimes the bots refuse to disembark from the landing crafts, they sat in
their boat stranded for the whole match".

**Cause.** `bot-referee.js` lets a bot that thinks every pass re-choose its
behaviour only every other pass (`_skipDecide`), by `(pass + slot) % 2`. With
the page's time budget on, the pass order is rotated by `37 x pass` places;
with an even number of living bots that rotation cancels the pass in the
parity, so each bot's `pass + slot` kept one parity on every pass and half
the bots skipped every decision while they had a MoveTo plan. Such a bot
never rebuilt its plan for a new order and never chose another behaviour. On
Midway several US LCVPs circled, for minutes, an approach point in 2 to 4 m of
water that their beach order had already replaced, and a crew that did reach
the beach never chose the Change behaviour that gets them out. It depended on
the number of bots alive and each bot's place in the list, hence "only
sometimes". It applies to every bot with a MoveTo plan, not only boats.

**Fix.** The skip alternates by the bot's own count of passes
(`bot._decideFlip`), seeded by its first slot so the bots still split between
the two halves.

**Checked.** Midway, 24 bots: before, five LCVPs circled off the US beach for
over two minutes. After, every craft of the first wave beached and every crew
got out within about 2.5 minutes, the US craft included.

## 3. The floating stern

"the back of the boat is kinda floating in the air when it's landed ... too
steep angle terrain?"

**Cause.** The page's beaching model (`ship.js`) pushes a hull out of the bed
at its origin and only removes spin into the bed, so a hull keeps the
attitude it came ashore with. A craft that runs up a sloping beach stays
level. The last man out parks and freezes the hull as it is
(`vehicle-instance.js` `#park`). Measured on Midway before the fix: Daihatsus
level on the beach with the bow box up to 1.5 m in the sand and the stern 1.4
to 2.1 m over the sand and up to 0.7 m over the water.

**Fix (INVENTION).** `Ship.restOnBed` turns a beached hull about her beam
until each end, the lowest underside point in the bow's and the stern's
quarter of the length, lies on what holds it: the bed, or the water at the
depth that end floats at (`_restDraft`, read off the hull as it lay afloat
before anyone drove it). Below 2 m/s a beached tick turns her by at most
0.02 rad and lowers her by at most 5 cm; `restAtPark`, called from `#park`,
settles a hull on the bed outright, lifts any keel left in the sand and stops
her motion, because a parked hull is not stepped again.

**Checked.** Midway after the fix: the beached Daihatsus lie pitched about 8
degrees up the beach with the stern 0.0 to 0.2 m over the sand and in the
water; one in the shallows floats level. Craft under way are unchanged (the
settle runs only on the bed).

## Test hooks added

- `__craftHulls(re)`: each driven landing craft's pitch, roll and the gap
  under bow and stern, to the bed and
  to the water. The page bag now carries `vehicles` for it.
- `__botVehicles()` rows carry `touchingLand`, `tipped`, `onOwnMap` and
  `vehicleId` (the bail's inputs, `doctrine-landing.js` `craftBailReason`).

## Open

- Seen on Midway only. Wake, Guadalcanal and the expansion packs' landings
  use the same code and were not watched in the browser.
- The bow's measured gap uses the mesh box, which takes in the lowered ramp;
  the hull's col0 underside is what the settle uses.
- Whether retail ever lets a bot take a carrier's helm at all was not read;
  with `maxSpeed 0` it would hold station there too.
