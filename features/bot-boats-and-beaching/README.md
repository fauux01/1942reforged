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

## 4. Landing craft in the davits, the draft and the deck bots (2026-12-14)

Asked: sit the craft lower without the waves flooding the low deck; a craft at its
ship should hang in the davit, not wait on or under the water and drop when driven;
deck bots should take a craft (or wait by the davits for the next one) instead of
jumping in to swim; a bot helm should wait for a crew; a beached craft should lie on
the slope.

**The davit.** The 2026-11-09 offset that stood a held craft at water + 1 m is gone
(`hull-bodies.js`): it hangs where the level bakes it, and falls when its throttle
lets it go, as before. `respawnVehicleBody` re-held a respawned craft only after it
had already refloated it on the sea; it now checks the hold first, so a new craft
appears in the davit, not on the water under it.

**The far copy doubled the floats.** `vehicle-detail.js` adds a far-distance clone of
the whole template under the hull, and it kept the template's physics, control and
`templateKind` data. `floatNodesOf` then found 8 floats on an LCVP, not 4, so it rode
0.6 m high. The clone now drops that data. With the real floats the LCVP's root
floats at -1.45 (was -0.87) and the Daihatsu at 0.99 (was 1.29). That was most of the
"floating" look.

**Draft and the dry deck** (`landing-craft-draft.js`, INVENTION, `?craftDraft=0`
off). Each craft's floats get a lift scale that sinks it `deeper` m more (LCVP 0,
Daihatsu 0.25). Each craft's footprint is measured from its vertices within 0.35 m of
the waterline (not the rudder or prop) and inset 0.3 m, and the sea
(`water-look-tsl.js` `dryAt`) is cut out inside the 8 footprints nearest the camera
of craft that are afloat, so a wave never shows inside the hold.

**Deck bots** (`craft-davits.js`, INVENTION; `tests/test_craft_davits.py`).
- A man on foot on a deck over open water (`onShipDeck`) weighs a craft still in its
  davit out to 150 m, and times 3 (`bot-mount.js`), but only one such craft at a
  time: the one with the most aboard and a free seat (`boardingCraft`), so the crew
  gathers in it.
- With none in reach, his order becomes the deck beside the nearest davit he has seen
  a craft in (`deckOrder`, in `bot-referee.js` over whatever the strategic AI
  ordered), where he waits, free to board.
- Midway's craft carry spawns that seat a bot in the nearest door, so each craft got a
  lone helm. `crewSeat` (bot-units.js `spawnSeat`) now gives a man spawned at a held
  craft a seat of the craft his ship's crew is filling.
- A bot helm in a held craft holds the throttle (`holdForCrew`, `bot-plans.js`
  `steerBoat`) until 4 are aboard or every seat is taken, at most 40 s, and goes
  with whoever is aboard once nobody new has boarded for 10 s (`idle`): no waiting
  for men to die and respawn to fill a craft.
- Any held craft within 30 m (`near`) is a deck man's to board, not only the one
  the crew gathers in, and a deck man within Use's reach (12.4 m) of a free seat of
  a friendly held craft presses Use for it (`boardFromDeck`, from `deckOrder`). Men
  stood on the pier beside an empty craft: their walk to a craft hanging off the
  edge below the rail stalled short of the door.

**The beached stern.** `Ship.restOnBed` holds an end no lower than the draft
`_restDraft`, which was read off the pose the craft had when first driven. A craft
boarded in its davit read the 3 m it hung over the water as its draft, and beached,
its stern stood up to 3 m over the sand. The draft is now the floats' closed form
(`equilibriumRootY`), whatever the pose.

**Seen on Midway.**
- Held craft at 20.5-28 m (water 20). A released Daihatsu settled at 20.80 and an
  LCVP at 18.57, against 18.55 from the float law.
- 24 bots: craft left with 1-2 aboard, because only one or two bots spawn per ship
  in the wait. 64 bots: craft left their davits with 3, 4, 3 and 5 aboard.
- With the AI on the page, a deck bot walked to the shared craft (Change 7.6).

- Singleplayer Midway (`&mode=SinglePlayer`), 24 bots, after the second pass: craft
  left with 4, 3 and 2 aboard, after 2-13 s; no swimmers; over 75 s nobody stood
  within 12 m of a held craft without boarding. One earlier worker run had two men
  beside an LCVP for 34 s; a Use press made for one from the page seated him at
  once, and the next run did not repeat it, so the cause in the worker is not found.

**Only measured, not seen.**
- The beached stern after the draft fix.
- The waterline footprint fix to the LCVP stern's pale strip.
- With the AI worker on, the page's `__botCtl` carries only the digest, so
  `deckWait` cannot be read there.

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

## Landing craft see-through at a distance (2026-12-18)

The owner saw a beached LCVP with its near wall missing (the floor and the far
wall's ribs seen through it, riding high), and men standing in the sea with no
boat, on Midway in third person.

- Cause, for the see-through boat: past the far-rung swap (`vehicle-detail.js`,
  100 m x `farScale` 2.5, farther when zoomed) the page drew retail's simple
  alternative. `LcvpSimple` is `Lcvp_Hull_m1` and `DaihatsuSimple`
  `Daihatsu_m1`: the bare hull, with no ramp. Retail does the same past 100 m
  (vanilla `Objects/Vehicles/Sea/Lcvp/Objects.con`). From the bow, that open
  hull is the picture the owner sent. Of vanilla's LodObjects only these two,
  Gato and Sub7C have a simple alternative that is one of their own near parts,
  and the two subs are over `farMaxSize` anyway.
- Fix: `farIsOwnPart` keeps such a hull on its near model at every distance,
  about 10 draws an LCVP and 14 a Daihatsu. On Midway with 24 bots, after the
  change: 0 of 32 LCVPs and 0 of 32 Daihatsus on the far rung, and every tank
  and plane still on it.
- Ruled out along the way: the cockpit interior swap (entering, seat switches,
  death and the chase view all give the exterior back; a fleet watcher over
  every in-play boat found none stuck inside), the nose cam's hull hide
  (aircraft only), and bots in undrawn boats.
- Not reproduced: the men in the sea with no boat. It may be the same far rung
  seen from the bow at the waterline. It is not confirmed.
