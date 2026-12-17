# Carrier sinking and carrier crews

Status: built (local mod, 2026-12-17). Tested in the browser on Coral Sea with 63 bots and on Midway. Nothing published or deployed.

## What was wrong

- **The sink.** A carrier faded out about 10 s after it died and then vanished. The fade is
  `vehicle-wrecks.js` `fadeNode`, which turns off `depthWrite`; that caused the
  "flipped normals" look. Then `clearWreck` hid the hull and turned off its collision, so the
  men and planes on deck dropped into the sea from where the deck had been. The carrier never
  sank because `body-float.js` treated a missing `sinkingSpeedMod` as 0. The engine's
  `FloatingBundleTemplate` ctor sets it to 1.0 (ships research README section 1, ctor
  `0x08240880`). Retail carrier and destroyer floaters never set the field: `Enterprise_Floater`
  sets only `setHullHeight` and the lifts. A model-glb scan finds 472 FloatingBundles without the
  field, including the main floaters of every carrier and destroyer, and 320 that set it
  (Daihatsu 5, LCVP 1 or 7, Elco80Raft 0, and so on).
- **The crews.** Coral Sea's Hornet and Hiryu have no engines, so `bot-units.js` classified the
  whole hull as a `seat` and dropped it, AA batteries included. The deck bots waited for planes
  or boarded landing craft. Nothing else gave a carrier's helm or guns any pull.
- **Repair.** Bots' MedicState listed only soldiers, so an engineer's wrench (RepairPack:
  every armour class 2, Infantry 0) healed nobody.

## What was built

| Piece | Where |
|---|---|
| `sinkingSpeedMod` defaults to 1, the engine's value | `body-float.js` `sinkRate`, `floatNodesOf` |
| A scripted carrier sink. Over 130 s the hull pitches 36 degrees about its stern: the bow climbs, the stern goes under, and the drop (`s^3.5`) takes even the bow tip 4 m below the water. It runs while the hull is critical or destroyed and rights itself if the hull is repaired above critical. | `carrier-sink.js` (`CARRIER_SINK`, `CarrierSink`), `hull-bodies.js` `stepSinkingHulls` (a carrier steps world ticks; a driven carrier's drive is pinned to the pose) |
| The wreck is held, neither faded nor cleared, while any corner of a sinking hull is above the water, up to 240 s | `vehicle-wrecks.js` `stillSinking`, `hull-bodies.js` `hullStillAfloat` |
| A fixed warship's guns are crew seats (kind `ship`, flags `carrier` and `naval`). A gun the survey has no object for sits at its door. | `bot-units.js`, `ai-mirror.js` `MOUNT_FIXED` |
| Crew floors in BBChange: a drivable carrier's helm and a warship's AA gun score at least 150 (a landing craft in its davit scores about 120). The floor falls off with the walk, so each man takes the nearest gun. A man inside her hull is weighed out to the deck's length, presses Use within 35 m along the deck (the Hornet's galleries are 19 m under the rail), and the soldier brain hands him to Change. | `carrier-helm.js` (`CARRIER_CREW`, `crewFloor`, `crewPostAboard`), `bot-mount.js`, `soldier-brain.js` |
| A bot captain patrols: legs inside a 450 m station round the carrier's home. Each leg is open water by the nav grid (`freeLevel` 4) the whole way, at least 700 m from an enemy flag and 200 m inside the combat area, at 6 m/s. He picks a new leg when a leg ends, after 120 s, or when the water closes within 260 m ahead. | `carrier-helm.js` `carrierPatrol`, `bot.js`, `bot-plans.js` `steerBoat` speed override |
| A body lying on a hull's deck rides it: each frame the deck node's move since the last is put on the body, and on an awake ragdoll's joints. A body on a moving deck is not baked into a rest batch. A jump of more than 5 m in one frame (a hull put back on its pad) ends the ride. Bots' bodies and the player's own. | `deck-ride.js`, `ragdoll.js` `carry`, `bot-visuals.js` `stepCorpses`, `player-corpse.js` |
| Engineers repair their side's damaged hulls. The hulls join MedicState's friends (engine path) and the brain's patients (below 0.8). The plan walks to the hull's nearest point and holds the wrench. Each round repairs the nearest wounded hull in reach by 0.15, the player's `repairFactor`. A man inside a ship below the water line counts as dry for the medic's water gate. | `hull-repair.js`, `bot-decision.js` `urgencySpecial`, `bot-plans.js` `planSpecial` and `healPlanDone`, `bot-referee.js` `repairHull`, `soldier-brain.js` `damagedHull` |

## How it was checked

- A node check of the sink curve on a stand-in hull: the bow deck rises from 57 to 73 m by
  60 s and then falls; the stern sinks; the pitch reaches 36 degrees at 130 s; the highest
  corner ends 4 m under the water; the matrix determinant stays 1.
- On the real Hornet, `__setSink` stepped the curve, and a natural death held the wreck while
  it was afloat.
- Coral Sea, 63 bots, AI worker on and off:
  - All four Hiryu AA batteries were manned, and two of the Hornet's four.
  - With both carriers at 700 of 1200 hp, the Hiryu's engineers repaired it (700, 727, 752 in
    27 s). The Hornet's engineers took its AA guns first, since Change outscores Special.
- Midway Conquest: bots took both helms (Enterprise, Shokaku), and the carriers moved off station.
- Midway SinglePlayer (the menu's bot game; Coral Sea has no SinglePlayer layer exported): both
  helms and 6 of 8 AA batteries manned within 40 s, both carriers moving. Four bots killed on
  the Enterprise's deck still lay about 50 m from its centre at deck height after it had
  sailed 97 m, and the player's own body lay on the deck with them. A node self-check moves
  a body with a deck that slides and turns (error 4e-14 m), and ends the ride on a 50 m jump.
- A node self-check of the leg picker (an island and an enemy flag on a 2 km map): 0 bad legs
  out of 200. Also `nearestOnHull`, `damagedHulls` and `repairRound`.
- `tests/test_body_float.py` passes.

## Open

- Coral Sea's carriers are static in retail: no engine, so nobody can drive them. Moving them
  would need an engine grafted from Enterprise or Shokaku. Decided 2026-12-17: they stay
  static, as retail has them. Driven carriers are Midway's.
- The Hornet's two batteries behind the island stay empty more often than not. The deck walk
  around the island fails.
- A driven carrier sinking, and the pad respawn after it is under water (Min/MaxSpawnDelay
  300 s), were not watched end to end.
- The default fix also lets destroyers and other main floaters sink by the retail law. They
  sink slowly, at about 0.1 m/s.
