# Seat takeover, plane respawns, first-person rigs, start spawns

Local copy (branch `local-mods`), owner's play-test reports of 2026-11-04.

## Taking a bot's seat

In the game a player who presses a seat key (`c_PIMenuSelect1..9`) for a seat
a bot holds takes it. The page answered the engine's miss (somebody sits
there: nothing happens) for bots too. `map.html` `yieldSeatToPlayer`: the bot
moves to another free seat of the hull; with none, he steps out, the player
takes the seat, and the bot takes the one the player left (the swap). A seat
another human holds still refuses. `local-player.js` `switchSeat` asks it.
Checked live on Berlin: the player driving a Panzer IV pressed the MG seat a
bot held; the player is on the MG, the bot drives.

## Respawned planes invisible, gear up

Two bugs, both on El Alamein's planes:

- `hull-bodies.js` `syncVehicleSpawnOwnership` hides a hull its pad does not
  stand (a wreck, a pad at a flag its side lost) and, when the pad stands it
  again, turned its collision and body back on but never the node: the plane
  stood on its pad invisible until someone got in. Now the node is shown
  again. Every pad-spawned hull had the same bug.
- A plane shot down with a bot at the stick: `wreckVehicle` stops the drive's
  coast, then taking the dead pilot out (`leave`) puts the drive back on the
  coasting list, and `enter` on the respawned hull reused that drive, gear up:
  the plane sat on its belly and took damage until it was left and parked.
  `vehicle-wrecks.js` `respawnVehicle` now stops that coast and drops the hull's
  last flight (`vehicles.forgetFlight`), and puts every turned part back at its
  rest (`rest-pose.js` `resetToRest`).

The engine doctrine's El Alamein trace (seed 3, 90 s) moves with this, at
t 58 s, by 1 cm: a soldier walking past the Spitfire that respawned meets its
parts at rest. With `resetToRest` off it is byte-identical; nothing in the
bots changed.

Checked live: a Spitfire shot down at 160 m with its bot pilot came back on its
pad visible, gear input 0 (down), 100 / 100 hit points after 4 s on the ground;
a parked one destroyed came back visible.

## First-person rigs (the DP)

Berlin's `GermanSoldier` / `RussianSoldier` had no first-person rig for any of
their 22 weapons (`audit_mod.py --audit kits`: 43 `kit-weapon-no-rig`): the
DP drew no hands, sleeve or reload. `mod_pipeline.py run --mod bf1942 --levels
Berlin --only-steps viewmodels` built the DP's rig (`GermanSoldier__DP.fp.glb`,
17 clips with reload, prone reload and deploy) and the painted rows for the
rest (64 pairs on 25 rigs). The kit audit is clean; `audit_viewmodel_motion.py
--mod bf1942`: 25 rigs, 0 findings; every rig has a reload clip. Not
published to the volume yet.

Trap: the step's "removed 1 per-pair rigs a painted row now serves" deleted
`GermanSoldier__MP40.fp.glb` and its report, which git tracks as a test
fixture (`tests/test_verify_mutations.py`); restored with `git checkout`.

## Start spawns

The owner: in the game each side has two spawn points at the start; here the
player had one (bots spawn at all). Measured: El Alamein's Conquest layer has
two groups no control point claims, 9 (Axis) and 10 (Allies), by the
airfields, and the page already offered them in Conquest (`spawn-flags.js`,
the Guadalcanal rule); its SinglePlayer layer (the page's CoOp) has neither
group (the Allied base group holds four airfield points, the Axis one none).
Berlin's layers have one group per control point and nothing else; the
vanilla `Objects.rfa` gives spawn points to ships only (no APC).

The owner's call (2026-11-04, "airfields as own spawns"): `spawnFlags` offers
an unclaimed side group another mode layer of the level authors when the
active layer has no group of that number (INVENTION). El Alamein CoOp now
lists `AxisSpawnPoint_airfield_bernt_1` (Axis, 4 points) and
`alliesSpawnPoint_airfield_knut_1` (Allies, 4) after the bases, a ring each by
the airfield; the bots spawn there too (the referee offers every flag of the
side). Berlin is unchanged: no layer has a second start group for either side.
