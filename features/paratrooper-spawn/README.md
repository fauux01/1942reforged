# The paratrooper spawn, and the canopy's glide

Status: built in viewer-4x on 2026-12-05 and checked on Market Garden at
localhost:5274. Nothing is committed or deployed.

The owner, after playing retail Market Garden: "there is a spawn point in the
air that starts you in a parachute! need to be implemented. Also the parachute
in the OG game def feel different, like it doesn't travel that far forwards as
our does."

## 1. The spawn was exported all along

Market Garden's Allied group 10 is twelve points, `ParashutSpawnPoint_1` to
`_12`. They stand 100 to 180 m up, over grid D3 on the retail map, and all
carry `setSpawnAsParaTroper 1`.
`viewer-4x/maps/market_garden/scene.json` already has them in `soldierSpawns`
with `paratrooper: true`, so the exporter needed no change and no layer was
patched. No control point claims group 10. `spawn-flags.js` `spawnFlags`
already turned the group into a standalone Allied flag, so the deploy screen
offered it as "Parashutspawnpoint 1".

What was missing was the spawn itself. `pickSpawn` falls back to the
paratrooper points when a flag has nothing else. Then `Soldier.spawn()`
ended in `settle()`, the 600 m probe that puts the feet on the ground. So a
player who picked the air spawn was stood on the grass under it.

Retail: `GameServer::spawnPlayer` (`0x0814c990`) gives a paratrooper point's
soldier the chute straight after `BFSpawnPoint::spawn` (ledger SPAWN-26).

## 2. What the page does now

- `world-players.js` `spawnPlayer`: a point with `paratrooper` set, for a
  human, calls `Soldier.paradrop` instead of `Soldier.spawn`.
- `soldier.js` `paradrop(x, y, z, yaw)`: `bailOut` at the point, at rest,
  then `Parachute.openAtSpawn()`, and the body's drag goes to the canopy's.
  It does not call `settle()`.
- `parachute.js` `openAtSpawn()`: a fresh state opened through `#toOpen`. The
  opening sound, the opening clip and the weapon hidden for its 3.15 s are
  the same as for an ordinary opening with 9.
- `parachute.js`, the canopy's close test: `|vy| <= 2.0` closes the chute
  (PARA-5), and a spawn opens at rest. Without a guard the canopy closed on
  its first tick. The mid-air close is now armed only once the descent has
  passed 2 m/s in this opening. **This is a viewer latch, not a read.** The
  server binary is not on this machine, so what keeps retail's canopy open
  from rest was not read. A bail-out opens below -8 m/s, so it is armed from
  its first tick and behaves as before.
- `spawn-flags.js`: a standalone group made only of paratrooper points is
  labelled "Paradrop". Retail prints no name on any spawn ring, so this
  label only appears in the page's picker.

## 3. The glide: the canopy flies the box drag

Before this change the open canopy still stepped the old point body: sphere
drag at the play-tuned radius 1.8 (PARA-6). That gives the radius-free
`30 : 14.73 = 2.037 : 1` glide of PARA-2: 6.03 m/s down and 12.28 forward.
On a 140 m drop that carries a man about 285 m.

The soldier is a `PhysicsNode` (PHY-34), so his drag is the box law (PHY-4,
PHY-22). Its areas, 1.14 m^2 on the horizontal rows and 0.50 on the vertical
row, were fitted on 2026-10-22 from retail air data: the lab server's canopy,
free-fall and bail-out windows, and 98 human free falls
(`soldier-locomotion.js` `SOLDIER_DRAG_AREAS`, `udp-sidecar/review-2026-10-21.md`).
Horizontal and vertical flow meet different areas, so the glide is no longer
radius-free:

```
|v| vh = 30 m / (24 * 1.14)      |v| vy = 14.73 m / (24 * 0.50)
vh : vy = 0.893 : 1               vy = 9.568 m/s, vh = 8.547 m/s
```

The lab's retail canopies settle at about 8.98 down and 8.02 forward, and its
bots at about 9.1 and 8.2. The ratio matches retail to three figures. The
speed is about 5 % fast, which comes from the fit and was not tuned here.

`walking-body.js`: the canopy now goes through `#updateNode` like every
other tick of the soldier. It uses the box drag at the shipped `drag 24`
with one Euler step. Only a swimmer still steps the point body.
`soldier.js` hands it the raw 24 in place of `effectiveParachuteDrag`'s
sphere-scaled 121.5.

Free fall's forward cap, `FREE_FALL_TRACK_SPEED`, is defined as the canopy's
terminal glide (section 11 of viewer-parachute). It follows the new canopy and
drops from 12.28 to 8.55 m/s (`canopyTerminal().glide`). It is still a viewer
number, because PARA-9 is open.

The old `viewer/` is unchanged. Its tests (`tests/test_parachute.py`, which
copies `viewer/` modules) still pin 6.03 / 12.28 and still describe that
viewer.

## 4. How it was checked

- **Node**, viewer-4x modules on a flat 2 km heightfield
  (`paradrop(…, 140, …)` and then `step` at 30 Hz). At spawn the events are
  `sound:open` and `state:open`. The descent is 9.38 m/s at 2 s and 9.57 from
  4 s on. The weapon is hidden until the 3.15 s clip ends. He touches down at
  15.2 s, **129 m** forward of the point, which used to be about 285 m.
- **In the game**, `map.html?map=market_garden&mute=1&shots`, Allies.
  - The deploy screen listed "Deploy at Parashutspawnpoint 1" (the run
    before the label change).
  - Deploying there put the soldier in the air under the canopy. The first
    read, about a second in, was y 135 and falling at 7.9 m/s. The group's
    points stand at 100 to 180 m (its ring, the average, at 147.5), and
    which point he drew was not logged. The next reads, 1.5 s apart, were
    -9.49, -9.564 and -9.568 m/s.
  - He landed at y 34.36 on the ground, with 30 of 30 HP (PARA-10).
  - `__renderer.info.programs` had no failed program. No GLSL was touched.
- **A bail-out** in node (200 m, 60 m/s forward, 9 at 2.5 s): it opens and
  settles at 9.57 down and 8.55 forward, then lands.
- **`./scripts/verify.sh --skip-e2e`** exited 1 partway through the tool
  tests. The selector took 488 test files for 1314 files changed since
  `origin/main`, most of them other sessions' work. Four tests failed, all
  outside this change: `test_audit_sides` (armoury), `test_bot_names`
  (installed name files), the Custom Game version, and `test_controls`'
  crosshair default. `viewer-4x/` is untracked and the parachute tests copy
  the old `viewer/`, so no automated test covers these edits.

## 5. Not done, and open

- **Bots** that draw a paratrooper point are still stood on the ground under
  it. The air start is the human's only, because a bot under a spawned canopy
  was never tried. A bot that bails out (`bot-referee.js` calls
  `Soldier.bailOut`) flies the same `Soldier`, so its canopy now glides
  0.89 : 1 too.
- **The first-person rig in the first 3.15 s.** `chute.hidesWeapon` is true
  through the opening clip (node check), but `spawnAtFlag` calls
  `drawWeapon()` right after the spawn, and whether the page's rig stays
  hidden was not looked at.
- **The built tree is mixed.** `out/deploy-4x/site/` shares files with
  `viewer-4x/` by hard link. `parachute.js` is still linked and carries the
  new code; the other four edited files were replaced, so the built copies
  are the old ones. Run `npm run build` before serving or deploying it.
- **LAN / room server**: the room's authority places its own copy of the
  player on the point (`server/room-control.mjs`) and does not open a chute,
  and the canopy is not replicated (viewer-parachute section 7). The `served`
  branch of `spawnPlayer` is unchanged.
- **The close latch** (section 2) stands in for whatever keeps retail's
  canopy open from rest. Reading `BFSoldier::handleUpdate`'s two close sites
  (`0x08272f3b`, `0x08273129`) on a machine with the binary would settle it.
- **The spawn's starting speed**: retail's paratrooper branch was not read for
  a velocity, so the page starts him at rest.
- **The canopy's 5 % speed excess** over the lab's canopies. It would take a
  joint refit of the three areas, which would also move free fall and the
  bail-outs.
- Only vanilla Market Garden has live paratrooper points that reach a player
  in the three packs (first-person-soldier.md section 2.5). Coral Sea's one
  point is in a layer that places no soldier spawns. Liberation of Caen's six
  sit on `ParaTrooperSpawnObject`, which this change did not look at.

## Ledger rows to integrate

The ledger was not edited: `~/ghidra-annotated` is not on this machine, so
`ledger-index.json` could not be regenerated, and `test_ledger_index` would
fail if the two were out of step.

- **PARA-2**: add that the radius-free 2.037 : 1 is the sphere law's glide.
  The soldier's node drags by the box law (PHY-34), so the glide follows the
  areas: 0.893 : 1 with the fitted 1.14 / 0.50, which matches the lab's
  retail canopies (8.02 / 8.98).
- **PARA-6**: the drag radius no longer enters viewer-4x's canopy. Only the
  old `viewer/` still flies it.
- **SPAWN-26**: built in viewer-4x for a human on 2026-12-05
  (`world-players.js` `spawnPlayer`, `soldier.js` `paradrop`). Open: what keeps
  the canopy open from rest against the `|vy| <= 2.0` close.
