# The Wasserfall's guided rocket

Secret Weapons' Wasserfall launcher fires `WasserfallRocket`, which is not a
plain round but a flyable `PlayerControlObject`. In retail, the man who fires
the launcher is put inside the rocket. He steers it, sets it off with alt fire,
and finds himself back at the launcher. Until this work our page fired it as a
plain shell. It was item 7 of
[loading-tips-audit](../loading-tips-audit/README.md) section 5, and was left
out in that note's section 17.

Status (2026-11-27): built in the 4x page, tested in the browser on
Peenemünde, and published to 1942reforged.com (version `63dc66c5`). Not
committed. The old tree's copy on mesh.bfstats.io is not updated (section 5).

## 1. What the engine does

These were read from the Linux server, lnxded.

- **The pull.** `FireArms::fireBarrel` (0x0828aba0) checks what kind of
  object the projectile template is, gated at 0x0828b205.
  - A `PlayerControlObject` (the branch at 0x0828b61d) is not launched as a
    round. The game server spawns the template at the muzzle (`GameServer`
    vtable +0x50, `spawnObject`).
  - It notes the launcher on the firing player (`BFPlayer+0x6c`, with the time
    at `+0x98`).
  - It then enters him into the new object (vtable +0x6c, `enterVehicle`).
  - The launcher's `velocity 45` is the rocket's speed as it leaves the rail.
- **Leaving.** `exitVehicle` (vtable +0x70) puts a player who has a launcher
  noted at `+0x6c` back into that launcher, not on foot. (Ledger CA-7 calls
  `BFPlayer+0x6c` an entry-point index that `exitVehicle` restores; the two
  readings name the same field differently and were not reconciled.)
- **Shot down or crashed.** Ledger CAM-4 settles this. When `_giveDamage`
  leaves a hull at 0.001 hit points or less, it first calls
  `exitAndPlaceCameraIfApplicable` for each occupant, which puts him out
  through `exitVehicle`. It kills only a man still in the hull after that
  call. So the rocket's pilot is put out, which returns him to the launcher,
  and he lives. AI-76's crew death does not reach him.
- **`destroyOnExit 1`.** This is the rocket's template byte `+0x191`, read in
  `PlayerControlObject::exit` (0x08317f2d). As he leaves, the object takes
  `giveDamage(obj, 1e10)`.
- **`destroyVehicleWhenNoAmmo 1`.** This is the warhead's FireArms byte
  `+0x1ed`, read in `fireFinished` (0x0828853d). It does the same damage once
  the magazine is spent.
  - The warhead is `WasserFallGuns`: alt fire, 25 barrels, `magSize 1`, and
    `numOfMag 1`.
  - Its round is `WasserFallProjectile`, at 400 m/s with a 1.5 s life.
- **`delayToUse 1`.** This is on the warhead too, but nothing acts on it.
  Only its console handler reads it, in both binaries (the note in
  `tests/test_weapon_words.py`). So the warhead is live as soon as he is in
  the rocket, and the word is neither exported nor used.

### What was not read

- **CAM-4's camera.** The same call parks the soldier's camera 15 m behind
  the dead rocket for 5 s (`cameraDelayTime 5`, `cameraDelayDistance 15`),
  but only when his vehicle after the exit is his soldier. Back in the
  launcher it is not, so whether a rocket pilot ever sees that shot was not
  read. The page does not draw it.
- **The bunker.** How the engine keeps the rocket off its own launcher and out
  of the bunker it stands in was not read either (see section 3).

## 2. What was built

**The exporter**
- `bf42/con.py` reads two words:
  - `destroyOnExit` (the PCO);
  - `destroyVehicleWhenNoAmmo` (the FireArms).
- `bf42/assemble.py` writes `destroyOnExit` to `physics` and
  `destroyVehicleWhenNoAmmo` to `fireArms`.
- Both words have left the unread-word tables (`tests/test_con_words.py`,
  `tests/test_weapon_words.py`).
- A projectile whose template is a `PlayerControlObject` is marked
  `projectile.vehicle: true`.

**The assets**
- **Reach.** Across bf1942, xpack1 and xpack2, only the WasserfallRocket
  writes `destroyOnExit` and `destroyVehicleWhenNoAmmo`, and only the
  Wasserfall's FireArms fires a `PlayerControlObject` (a scan of every `.con`
  in the three packs' archives). So these files are the whole reach.
- **Models.** The Wasserfall (plain, `.Hellendoorn`, `.Telemark`) and the
  `WasserfallRocket` (plain, `.simple`, `.wreck`, `.cockpit`) were
  re-extracted into `viewer/models/mods/xpack2`. `viewer-4x/models/mods` links
  to that folder, so there is one copy.
  - Each changed only by the new words (checked with a glb diff). The rocket
    files were extracted a second time after `delayToUse` left the exporter.
  - Each was run through `optimise_mesh.py`.
- **Level bakes.** Three Secret Weapons levels have the launcher baked in:
  Peenemünde, Essen and Mimoyecques. A sweep of all nine bakes in both trees
  found no others.
  - Their `scene.glb` got `projectile.vehicle: true` on the launcher, in both
    trees.
  - Their `.gz` and `.br` files were rebuilt.
  - A glb diff shows that one field and nothing else.

**The page (viewer-4x)**
- **The pool.** `level-statics.js` `roundSpawnEntries` counts a vehicle round's
  template, a magazine's worth. The level then parks rocket nodes from the
  models tree, as it does for a round's ObjectSpawner, and grows the pool when
  every node is out.
- **Standing a rocket.** `round-spawners.js` `standVehicle(template, matrix)`
  stands a pooled node through the wreck side's respawn. The node goes back to
  the pool once its wreck is gone.
- **The launch hook.** In `round-launch.js` `fireRound`, a `projectile.vehicle`
  round asks `guns.onVehicleRound`. When that hook takes the round, nothing
  flies. A bot's pull, a room's and a replay's are not taken, and fly the plain
  shell as before.
- **`guided-rocket.js` (new), the pull.** On the local player's pull, it
  stands the rocket at the muzzle (`barrelLaunch`).
- **The next frame.** It seats him in the rocket's root seat, sets the drive's
  pose, and sends it at the launcher's velocity along the barrel. It also
  resets the warhead's FireState, since a pooled node is reused.
- **Each frame after that.** When the warhead's magazine is empty, it puts him
  back in the launcher seat and then gives the rocket `1e10` damage.
- **E.** `vehicleEntry.exitSeat` is wrapped. In the rocket, E puts him back in
  the launcher and destroys the rocket (`destroyOnExit`).
- **Shot down or crashed.** `vehicle-wrecks.js` `killOccupantInWreck` asks
  `spareGuidedCrew` first, and he is returned to the launcher instead of dying
  (CAM-4, section 1).
- **Credit.** His own rocket's blast is credited to him: the lethal damage
  names him as the attacker. The warhead's rounds fly on for up to 1.5 s after
  he has left the seat, and a hit is credited to whoever `firerOf` finds when
  it lands (`vehicle-hits.js` `roundFirer`). So before he leaves, the rocket's
  gun groups are stamped with him as their `firer`.
- **`world-collider.js` `passThrough(owner, others)`** is described in
  section 3.
- **Test hook.** With `?shots`, `window.__guidedRocket()` shows the flight
  state and a log.

## 3. A local measure: off the rail

The first launches died on their first tick. The page's static-hit damage (a
local mod: a plane that strikes something standing pays for it) charged the
rocket about 97 hit points against its 10.

- **What it struck.** The rocket stands 1 m above the launcher's FireArms,
  inside the launch ring and the `Wasserfall_Bunker_M1` pit.
- **What a logged probe showed.** The climb itself was right: 1.47 m a tick,
  straight up. The only candidate triangles were the launcher's and the
  bunker's.
- **The fix.** While the rocket stands, it passes through every static it was
  stood overlapping, plus its launcher (`ownersNear` within its cull radius).
  This lasts until it is both hulls' cull radii from the launcher, or gone.
  Only the bodies' static probe reads the list.
- **Whether retail matches.** How retail does this was not read (see
  section 1).

## 4. How it was checked

**In the browser.** Peenemünde, Axis, `&mute=1`.
- **Launch.** The pull seats him in `WasserfallRocket`, set off at 45 m/s.
  With no throttle input:
  - 0.25 s in, it is at 41 m/s, and about 38 m/s at 0.5 to 0.75 s;
  - the drive's throttle reads 0.3, 0.6, 0.8 and 0.9 over the first second,
    then 1.0;
  - the speed climbs from there, to 85 m/s at 4 s, still climbing.
  The engine is pinned (minimum and maximum rotation both 3000, PHY-30). The
  dip and the throttle's rise look like the gearbox spooling up from rest;
  that was not checked against the server.
- **Alt fire.** The warhead's round goes, and he is back in the launcher seat,
  alive. The rocket is destroyed and its wreck falls. The launcher is on its
  20 s reload.
- **Second launch after the reload.** It works.
  - The pool grew by one node, because the first wreck was still falling.
  - E mid-flight returned him to the launcher with the rocket destroyed.
  - Both nodes went back to the pool once their wrecks were gone.
- **The shot-down path.** It is the path the first, colliding launches took,
  and it returned him to the launcher.

**In node.** `tests/test_guided_rocket.py` (8 tests, through
`tests/guided_rocket_harness.mjs`) covers:
- the pool count;
- the pass-through filter;
- a bot or a room firing the plain shell;
- where the rocket stands;
- the drive's pose and velocity;
- detonation, E and the shot-down path;
- the node freed after its wreck.

## 5. Open

- **CAM-4's camera (section 1).** Not drawn.
- **The pass-through (section 3).** The engine's own rule for it.
- **The launch dip (section 4).** Whether retail also loses speed in the
  first second.
- **The launcher gone or taken mid-flight.** Neither case was read in retail.
  - If the launcher is destroyed while he flies, detonating or E destroys the
    rocket with him still in it, and he dies with it.
  - If a bot takes the launcher seat, the return is refused and he is left on
    foot where he stood before he entered the launcher.
- **Bots** never fly the rocket; their pull fires the plain shell.
- **Rooms and replays** fire the plain shell too. The rocket and the seat swap
  are not replicated.
- **The fragments.** That the warhead's 25 barrels fire one round (BOMB-5's
  partial salvo, `magSize 1`) was not compared with retail.
- **Published (2026-11-27).** The owner said yes. `npm run build` and
  `npm run deploy` sent 64 changed files (version `63dc66c5`). Every shipped
  file changed that day, 90 of them, was fetched back from 1942reforged.com
  and compared by sha256: 89 match, and the 90th is `_headers`, Cloudflare's
  rules file, which is not served.
  - That covers the page code, the Wasserfall and WasserfallRocket models (the
    4x tree reaches them through its `models/mods` link), and the four
    patched Secret Weapons bakes in `viewer-4x/maps`.
- **Not published: the old tree on mesh.bfstats.io.** `viewer/maps`'
  Peenemünde, Essen, Mimoyecques and Raid on Agheila bakes, and the models as
  that site serves them, wait for `scripts/publish-mesh-delta.py textures
  models maps --hash`. That needs `kubectl`, which this machine does not
  have.

## 6. Ledger rows to integrate

These are verified reads that are not yet in the ledger. Add each with the next
free ID of its prefix (the last ones in use are FA-24 and SEAT-36), and
regenerate the index with `annotate.py` as the `bf1942-knowledge` skill says.

| Proposed | Claim | Proof |
|---|---|---|
| FA-25 | A FireArms whose projectile template is a `PlayerControlObject` launches no round. The game server spawns the template at the muzzle, notes the launcher and the time on the firing player, and enters him into it. The FireArms' `velocity` is its speed off the barrel | `FireArms::fireBarrel` 0x0828aba0, the branch at 0x0828b61d, gated at 0x0828b205 against `[0x86d3c44]`; `GameServer` vtable 0x0871b0e0 +0x50 `spawnObject`, +0x6c `enterVehicle`; `BFPlayer+0x6c` (launcher), `+0x98` (time) |
| SEAT-37 | `exitVehicle` from such an object puts the player back into the launcher noted at `BFPlayer+0x6c`, not on foot | `GameServer` vtable +0x70 `exitVehicle` (re-reads `+0x6c`); see CA-7 for the same field |
| SEAT-38 | `destroyOnExit 1` (PCO template `+0x191`): the object takes `giveDamage(obj, 1e10)` as its occupant leaves | `PlayerControlObject::exit`, the read at 0x08317f2d |
| FA-26 | `destroyVehicleWhenNoAmmo 1` (FireArms template `+0x1ed`): once a round's cycle ends with the magazine empty, the gun's hull takes `giveDamage(hull, 1e10)` | `FireArms::fireFinished`, the read at 0x0828853d |

