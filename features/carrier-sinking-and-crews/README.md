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
| A body lying on a hull's deck rides it: each frame the deck node's move since the last is put on the body, and on an awake ragdoll's joints. A body on a moving deck is not baked into a rest batch. A jump of more than 5 m in one frame by the deck's own origin (a hull put back on its pad) ends the ride. Bots' bodies and the player's own. | `deck-ride.js`, `ragdoll.js` `carry`, `bot-visuals.js` `stepCorpses`, `player-corpse.js` |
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

## Riding a moving deck, round two (2026-12-18)

Reported from Midway after the first round: the dead fell off a ship about 10 s after they
died; a man standing on a turning carrier shook and his sights sat off centre; the planes
parked on deck flickered in shadow; a take-off from a carrier under way fought the ship; the
landing craft stopped being drawn as the match went on; both destroyers sailed out of the
combat area and were lost.

| Fault | Cause | Fix |
|---|---|---|
| The dead left behind | The ride's jump test read the frame's move matrix, whose translation holds the turn about the world's origin. A ship 4 km out turning 0.07 deg in a frame read as a 5 m jump. | The deck's own origin's move is tested (`deck-ride.js`). `tests/test_deck_ride.py`. |
| A man on deck shook | He was carried at the start of his tick only; the deck still moved after it (her captain's tick, the float and contact passes), by a varying share of a tick. And the carrier swapped between drawn-between-ticks and held-at-its-tick (`hullHoldsStill`) as his distance to her middle crossed the line. | A second carry at the end of the world tick (`finishHullRides`); the deck under him is never held still. On the turning deck the view is drawn turned only as far as the deck is (`_deckTurn`, soldier-view.js). |
| Sights off centre | The weapon's sway and the sights' misalignment read the eye's world speed: the ship's 6-15 m/s was a strafe. | The sway measures the view's turn and the eye's movement in the deck's frame (`viewmodel-sway.js` `deck`). |
| Parked planes' shadows flickered | Held craft are frozen nodes, so the shadow cache drew them with the level's statics, every 2 s or coarse step: their shadows lagged the deck and jumped. | A craft held on a driven ship casts with what moves (`sun-shadow-tsl.js`). |
| A take-off fought the ship | Once let go, the plane's wheels and friction knew no moving deck. | A plane let go on a ship's deck rides it as a man does (`hull-bodies.js` `carryOffDeck`); its speed is the deck-relative one, and the ship's is added once it is 3 m above or below its parked height. |
| Landing craft not drawn | A vehicle under the spawners was culled by the centre it had when the level was indexed, its pad. A boat sailed toward the island vanished once its ship was out of range, and stayed hidden when someone climbed in. | Vehicles are culled by where they are (`level-statics.js` `vehicleInRange`). |
| Destroyers lost off the map | Only a carrier's captain sailed a course of his own. | A warship's captain takes station 350-900 m off the nearest flag his side does not hold (an island, or an enemy ship's spawn flag), in open water and 200 m inside the combat area, or the terrain where the level declares no rectangle, as Midway does (`carrier-helm.js` `WARSHIP_HELM`, INVENTION). Every map's sea hull that is not a carrier or a landing craft takes it, submarines included. `tests/test_warship_helm.py`. |

Checked on Midway with 24 bots, on the Fletcher at 10-15 m/s:
- Standing still, the camera's place on the deck held to the millimetre across and along
  her in one run, and his body's height on the deck to 3 mm tick by tick.
- Before the fix of the jump test the player's own body rode her 17 s and then stayed in the
  sea, the console naming a 5.07 m jump in an 8 ms frame.
- Both destroyers turned in for the islands once crewed.

The deck's collision, a tick and a frame behind (traced the same day):
- A driven ship's collision was published once a frame by `stepVehicleBodies`, from her
  node, after `localLook.present` had drawn the node part way between ticks. The deck a man
  stood on was posed a varying share of a tick behind, so on a deck whose pose changed between
  ticks his body's height on her changed 1-8 cm from tick to tick, and the drawn eye with it, up to 0.3 m
  across in one run. Now the publish reads the drive's tick state (`hull-bodies.js`
  `tickPoseOf`).
- Her captain moves her in his own tick, before the men on her deck step, so the
  collision still trailed her node by exactly one tick (0.318 m at 9.5 m/s). `carryOnHull`
  now asks the world to republish the deck he rides (`world.deckMoved`, `republishHull`)
  before he steps, whenever she has moved since the last publish (not once a tick: a man
  ticked before her captain would publish her old pose for everyone after him). About
  0.03 ms a publish on Midway's ships. `tests/test_hull_ride_publish.py`.
- Checked on the Fletcher at 8.5-8.8 m/s, at three places along her: her published pose and
  her node agree to 0.1 mm at his step, and his body and the drawn eye hold still on her deck
  to 0.1 mm, tick by tick and frame by frame.
- Turning: her captain sent 700 m abeam, she turned 16 deg and rolled 0.67 deg in 20 s at
  9.5 m/s. His body and the drawn eye held on her deck to 0.1 mm, and the view's heading
  against hers did not move (mouse still). With `world.deckMoved` switched off, in a turn
  of only 0.04 deg and 0.01 deg of roll, his body still jumped 1.9 cm a tick and the eye
  1.4 cm a frame. No run had her heaving or pitching.

Open:
- (Traced and fixed, below: "The deck's collision, a tick and a frame behind".)
- Not checked in the page: a take-off from the Enterprise under way (no bot took her helm in
  three runs), the drawn view on a turning deck, and the parked planes' shadows by eye.
  Taking off, the plane's airspeed lacks the ship's speed until it leaves the deck.
- The captained LCVP drawn nowhere (the owner's screenshot) was not reproduced. Every driven
  boat was drawn in the run checked; a driven hull leaves the spawners and is made visible
  when it does (vehicle-base.js), so the culling fix covers boats parked or sailing unmanned,
  not that case.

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
