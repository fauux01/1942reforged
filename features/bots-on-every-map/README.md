# Bots on every map (2026-11-23, not published)

The owner, 2026-11-23: "Add bots for all maps in the single player mode. i'll
sleep now so just make all of them, do your best, even the hard ones."

After Liberation of Caen (features/patch-1-6-content, "Bots on Caen") four
levels in the menu still said NO BOTS, all for the same reason: no
single-player scripts, no `AI.con`. Each now has its AI data written in the
engine's own commands under `tools/bf1942-models/level-ai/<level>/`, read by
`bf42/ai_level.py` when the archive has none, and patched into the level's
`scene.json` (`patch_scene.py --layer ai`).

| Level | Kind | What its AI does |
|---|---|---|
| Aberdeen | desert, tanks, 2 capturable bases, 5 flags | expand / centre / push / base / home, by flags held |
| Raid on Agheila (Secret Weapons) | desert ridge with tunnels, locked bases, 5 flags | expand / centre / push |
| Invasion of the Philippines | US holds 6 flags, Japan lands from a destroyer | Japan: beachhead / inland / final assault; US: hold / counter-attack / last stand |
| Coral Sea | 2 carriers, no flags | strike / guard, each side's patrol line forward over the sea |

`play/menu-screen.js` `BOTS_WITHOUT_SP` now lists all five no-script levels,
so none says NO BOTS. Bot names: `SinglePlayer/Skirmish.con` in each folder
(German/British, German/American, Japanese/American), rebuilt into
`maps/_shared/bot-names.json` and `maps/mods/xpack2/_shared/bot-names.json`.

## How it was measured

The headless runner (`sim/run.mjs --viewer viewer-4x --doctrine commander`,
the page's default doctrine; `garrison` and `sai` order differently and `sai`
gave no orders at all on Wake either), 8 bots a side, then the page itself
with the AI worker on for a smoke check. The test pane is hidden and runs the
game at a tenth of real time (1 s of game a 10 s), so timings from it mislead.

10-minute matches, commander doctrine, seed 3 unless said:

| Level | Before (no AI) | After |
|---|---|---|
| Aberdeen | no orders; most bots in tanks, 86 m in 3 min | orders for 26 of 32; tanks drive 500-600 m to the outposts; West or South outpost taken in 1-2 min |
| Raid on Agheila | (as Aberdeen) | West Tunnel taken at 244 s; 23 kills |
| Philippines | Japan's boats steer for a flag and sit aground; no kills, no captures | East Harbor taken by a landing at 485 s and retaken by the US (seed 1, 15 min) |
| Coral Sea | Japan never boards; US planes crash | the patrols meet over the middle: dogfights, an SBD attacking the Hiryu's deck |
| Caen | (published) | unchanged in kind; slow for Canada at 8 a side (see below) |

## What was learnt on the way

- **`aiStrategicArea.create <name> <corner> <position> <radius>`.** The
  second point is the area's centre, not the far corner: the box is the
  corner mirrored through it (`strategic-layer.js` `areaGeometry`). Caen's
  first version (and the first drafts here) gave two corners, which put every
  area's centre on its far corner, 15-150 m off. Ground orders mostly use the
  explicit `setOrderPosition`s, so it hardly showed; an air order flies to the
  centre. All five are corrected (`gen_land_ai.py` and the hand-written ones).
  Caen A/B, 4 seeds each, 10 min, 8 a side: Canada took South River in 1 of 4
  runs with the old boxes and 0 of 4 with the corrected ones; every run ended
  with Canada bleeding (6-75 tickets old, 10-11 new). Both are weak at 8 a side:
  Canada starts with its base only and drives 500 m. The page test at 24 bots
  took the river at 340 s.
- **Landing craft on a level with no search maps order as a `Boat`.**
  `hull-navs.js` `waterNav` builds a water map only from an
  `AIPathFinding.con` row, so a Daihatsu had no map, typed `Boat`, and got no
  beach order. Adding Wake's `LandingCraft` row (and a finer one) made the
  map, but the craft moored at the destroyer were then off it and never
  offered to a crew. So the Philippines keeps no search map: the boats steer
  for the flag and run aground where their line meets the coast, and the beach
  zones are squares 170 m either way of each flag, so the bail
  (`BBChangeLandingCraft`: aground inside any zone) puts the men ashore
  wherever they ground. A Wake-style landing (approach point, straight run at
  the beach) would need the craft on a landing-craft map: open.
- **A side needs an area of its own to route from.** Japan's sea round its
  destroyer is an area of its own (`JapaneseFleet`, side 1), as Wake's sea
  areas are.
- **No flag, no attack.** With no control point the SAI only guards its own
  areas, and an air guard flies to the area's centre. On Coral Sea each side's
  area is therefore its patrol line, forward of its carrier (Japan's 620 m
  from the Hornet, the US's 640 m from the Hiryu): the patrols cross 270 m
  apart and every pilot is within the 900 m radio range of `air-tasking.js`.
  Areas on the islands drew the Japanese to circle empty islands; areas on the
  carriers kept every plane over its own deck.

## Not done

- **Philippines:** Japan has two Daihatsus and a destroyer; most of its men
  stay on the deck (they cannot walk ashore) and the match is mostly a ticket
  bleed. A ferry (boats going back for more men) is not in the engine's AI.
- **Coral Sea:** only three planes a side; the men on the decks have nothing
  to do but man what the carrier offers. No plane was shot down in 15 min.
- **Agheila:** the Germans reach the ridge by its east ramp and fight the
  Allies there; MG nests near their base trap a man who mans the gun (the
  nest's narrow way out), a general emplacement issue, not this map's.
- Not checked by eye in a visible pane; not published.

## Coral Sea's planes come back in 10 s (2026-11-23, not published)

The owner: "increase the spawn rates of the airplanes on coral sea, when one
has taken off and is away from the spawn point, spawn another one, say after
10 seconds of it leaving the spawn point. both sides, both planes on the
carrier."

The carriers' deck spawners (Hiryu: Zero, Aichi Val; Hornet: Corsair, SBD)
hold one aircraft each, replaced only once it is wrecked or abandoned. On the
levels in `spawned-craft.js` `DECK_PLANE_RESPAWN` (`coral_sea` only) each deck
aircraft now gets the landing boats' law: 4 of them per spawner (clones split
off at load, `detachSpawnedCraft`, which `level-load.js` now tells the level),
and the pad (`level-statics.js` `buildHeldPads`, `deployables.js` `SpawnerPad`)
stands the next one 10 s after the last has left its radius. Four planes a
pad can be out at once; a wrecked one frees its slot.

Checked in the page (Coral Sea, `aiworker=0`): the load split 24 craft from
the two carriers (16 before: 4 aircraft and 4 boats, 4 slots each now for
both); a bot seated in the Hornet's Corsair rolled off the pad at 68.5 s game
time, the pad's delay ran 10 -> 0, and a second Corsair stood on the pad at
78.7 s, the pad then waiting on it.

## Coral Sea's bots spawn on the flight deck (2026-11-23, not published)

The owner: "make sure enough bots spawn at the carrier deck, I think that's
the middle spawn point". Each carrier is one spawn flag with three groups:
the bridge (seats the helm), the boat davits (seats a Daihatsu or LCVP) and
the flight deck by the planes (seats a plane); every point seats its player
(`setAIEnterOnSpawn`), and a bot draws at random from the points whose seat
is free. With 32 bots, 30 s after deploy: 24 stood at the boat davits, 1 on
the flight deck, 5 in planes, 2 dead.

`spawn-flags.js`, on a `DECK_PLANE_RESPAWN` level (Coral Sea): the boat
points are not offered to a bot (`onlyForHuman`; the level has no beach), and
the aircraft points stand a bot on the deck while no plane is free
(`standIfNoSeat`, read by `spawnPool`), so he takes the next one its pad
stands up. A human's choices are unchanged.

The same check after: 27 on the flight deck, 5 in planes, none dead; 40 s
later 9 in planes, the Val, Corsair and SBD pads each with a second plane up
and taken.
