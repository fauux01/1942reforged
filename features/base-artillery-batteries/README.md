# Base artillery batteries: binocular marks, and guns that fire on them

**Status:** research and proposal, 2026-12-07; the binoculars' keys and the
key hints were built the same day ("Built 2026-12-07" below). The batteries
are not built. The owner
asked three things: can a player spot enemies with binoculars the way our bots
do, does retail's binocular artillery spotting work end to end here, and how
could it grow into BF2-style automatic base artillery that the enemy can
destroy. Engine facts come from `artillery-spotting` (ledger SPOT-1..SPOT-17).
This page adds what the browser game does today and a design.

Paths below are under `tools/bf1942-models/viewer-4x/` unless they start with
`features/`.

## Answers in short

1. **Spotting enemies: built, but dead for the player.** The minimap and
   name-tag spotting exists, and bots use it. A human's binocular pull on foot
   does nothing at all today: no spotting and no marker. Two separate paths
   are broken (below). It is a small fix.
2. **Retail artillery spotting: built, but switched off for a player on
   foot.** On 2026-11-13 the owner asked that binoculars "spot enemy targets
   instead of requesting artillery". That change turned off the marker and,
   because of a wiring bug, the spotting too. The gunner's side works: the
   view through a marker, the HUD and the bars. With the switch flipped back
   in the browser, the whole retail flow ran.
3. **Tested** on localhost:5274, El Alamein, 2026-12-07 (below). How to test it
   yourself is in "Try it yourself".

## Built 2026-12-07 (evening): long calls, high arcs, the AT25 grounded

The owner: "I keep pressing F and nothing happens when in zoomed in view";
"make the artillery be able to go higher up with the barrel so we can do high
trajectory to hit behind mountains"; "the stationary gun is placed slightly
above the ground".

- **F at long range.** F worked zoomed and unzoomed. The miss was the ray:
  the collider walks the ground only 64 lattice cells along a ray, which
  suits a round's single frame of travel but not a glass laid on a hill a
  kilometre off. Such a call marked a house further along the line, or
  nothing at all. `map-spotter.js` `castFrom` now walks the ground the whole
  ray, 2 m a step (`groundAlong`). Checked: a level look west from the
  British base marks the ridge 783 m out, on the ground.
- **65 degrees of elevation** (`turret-rig.js` `HIGH_ANGLE`, an INVENTION).
  The Priest, Wespe and Defgun now elevate to 65 degrees. Retail gives the
  Priest and Wespe 40 and the Defgun 30; the Priest's real mount stopped at
  35; a towed M2A1 goes to 64. Their elevation rulers span it
  (`HIGH_ANGLE_BARS`).
- **The high arc and the charge.** At charge 1 a 65 degree shell lands
  2.5-3 km out, off these maps, so elevation alone cannot lob onto a point
  behind a nearby ridge. So:
  - The lay checks whether the low arc's path clears the ground
    (`artillery-lay.js` `clearsGround`).
  - If a hill is in the way, it takes the high arc. At full charge if that
    lands, else at the steepest elevation (from 64 degrees down to 45) whose
    reduced charge (`chargeFor`, down to 80 m/s, `minSpeed`) clears.
  - The crew loads that charge (`group.chargeSpeed`, read by `tankRoundLaw`),
    and it goes back to full when the view closes.
  - The bars then read `HIGH ARC  CHARGE 45%`, or `HILL IN THE WAY` when
    nothing clears.
  - Real howitzers fire a set of charges; this one is continuous, which is
    the invention.
- **Checked:** Priest, mark 600 m south behind a rise. The low arc was
  blocked, so it lobbed at 45% charge (89 m/s), climbed to 388 m and landed
  3.3 m from the mark.
  - Not looked at: the barrel's model at 65 degrees inside the Priest's
    casemate.
- **The AT25 on the ground, beside the sandbags.** The Browning's pad is
  inside its sandbag ring and 1.45 m up (the mount's height). Dropping the gun
  straight down put it in the sandbag wall with its wheels 0.64 m under the
  sand (its pivot is 0.64 m over its lowest point). `level-swaps.js` `move`
  (read by `loadPadVariants`) now sets it 8 m west and 4 m south of the pad,
  pivot at 60.64: the wheels are at 60.00 on ground at 60.00-60.27, the
  nearest sandbag is about 1 m off its side, and the line west is open.
- **Tests:** `tests/test_artillery_lay.py` adds the charge solver, the high
  arc out of reach at charge 1, and the ridge check.

## Built 2026-12-07 (later): the lay, the request ring, real shells

The owner: "I pressed F while looking at a building, then I walked into a
Priest ... lined up the yellow markers, and shot, but it landed far away";
"it should mark the exact spot and even show up on the map as a red circle
... As a request"; "the artillery vehicles should also have realistic shell
physics. Incl. the stationary canons we see in road to roam"; "Road to Rome
cannons should also have artillery support view right?"; "place one at the
base somewhere of the brits".

**Why the shot missed.** The yellow marks only showed where the gun pointed.
Nothing on the bars said where it had to point, so there was nothing to line
up against.

- **Red notches** (`map-spotter.js` `artBars`, `artillery-lay.js`). A red
  notch on each ruler shows the lay that puts this gun's shell on the
  marker's point. Put the yellow marks on the red ones and fire. Under the
  traverse ruler: `TARGET 1098 M`, or `OUT OF RANGE`, `TURN LEFT/RIGHT`
  (past the traverse) or `PAST ELEVATION`.
  - One function turns a world direction into bar units for both the
    yellow marks and the red notches, so the two cannot drift apart.
  - The solver steps the flight the way `projectile-flight.js` does:
    gravity, then the `k|v|v` drag, the first-tick lift, at 60 fps. It takes
    the low arc.
  - `round-launch.js` `shellLaunch` describes the shell for it, now real
    shells too.
- **Request ring** (`map-spotter.js` `drawRequests`). Every live marker of
  your side shows as a pulsing red ring on its point, on the minimap and the
  full map. Everyone on the side sees it, not only gunners. In a room it is
  page-local, as the markers are.
- **Real shells** (`ballistics.js` `TANK_GUNS`). These rows have
  `sight: false`, so no tank sight comes up; they are laid on the bars.
  - **Priest** (105 mm M2A1, charge 1, 198 m/s), **Wespe** (leFH 18, charge
    1, 200 m/s), **Defgun** (INFERRED: a 15 cm coastal gun at 250 m/s),
    **AT25** (25 mm Hotchkiss, 918 m/s). The Pak 40 already had its row.
  - **Charge 1 is a choice.** Real howitzers pick a charge for the range.
    At full charge (470 m/s) a 2 km map is near-flat fire. At charge 1 the
    shell arcs and reaches about 3.3 km at the Priest's 40 degrees.
  - The howitzers' shells live 40 s (`ttl: 40`). Tank shells live 10 s, and
    a 200 m/s shell needs 16 s to reach 2.5 km. The lay also stops at a
    shell's lifetime, so a point it would die short of reads OUT OF RANGE.
  - **A direct hit on armour is now priced by the plate** (`armour.js`), as
    the tank guns' HE already is. A 105 mm HE (25 mm) on a Tiger's front is
    "stopped", 4-8 % of its hit points, instead of retail's table figure.
    Thin plate (tops, half-tracks) is "through". The blast's radius and
    damage are unchanged, and soldiers are untouched.
  - Bots keep retail's range for these guns (no `ai:`). Their aim takes
    gravity but not the drag; at the 300 m they see on El Alamein that is
    about a metre.
  - The Katyusha stays retail: rockets get no lay.
- **Road to Rome's guns take markers** (`LOCAL_ART_SEATS`, an INVENTION).
  The Pak 40 and AT25 have no `artPos` in retail: Road to Rome's only one,
  on the M11-39, is commented out. They get bars over their own limits:
  26 degrees either side, 20 up, 12 down. While a teammate's marker is live,
  right mouse views it in place of the Pak 40's sight, as in a Priest.
  Husky's Defguns were already artillery seats.
- **An AT25 on El Alamein's British base** (`level-swaps.js`). It replaces
  the Browning at (1659, -765), filed under AlliesBase, which faces the
  Axis. The model came across with `port_vehicle.py AT25 --from-mod xpack1
  --effect e_ScrapAT25=e_ScrapMetal`. `?at25=0` keeps the Browning.
- **Checked** on localhost, El Alamein, muted:
  - F from a British scout drew the red ring on the minimap.
  - AT25 at 800 m: laid on the notches, the shell passed within 0.02 m
    sideways and was within one frame's travel of the mark when it hit.
  - Priest at 1.1 km (lay 7.43 degrees): the shell came down on the ground
    29 m short. The Priest's own random spread (retail's) put three shots
    at 7.02, 7.42 and 7.76 degrees, averaging 7.40, so the lay is right and
    a single shot scatters about that much.
  - The full map put the ring on a mark 900 m off.
  - Priest at 40 degrees: the live law reads `ttl: 40`. That shell left the
    2 km map 1.3 km out, so no landing past 1.7 km could be watched here.
  - Not checked: the Wespe, the Defgun and the Pak 40 in play; a marker a
    real enemy stands on; a landing past 1.7 km.
- **Tests:** `tests/test_artillery_lay.py`.
- **Also fixed: the loading music ignored sound off.** `progress.js` played
  it through `?sound=off` and through OPTIONS > SOUND off. Now `?sound=off`
  (and `?shots&noaudio`) build no music, and sound off (or volume 0) mutes
  it. Sound coming back on restores what the loading screen's own speaker
  toggle held.

## Built 2026-12-07: the binoculars' keys, and key hints

The owner: "fix it, there should come up when we use the binoculars the
different buttons for spotting, calling artillery etc, ... just like when you
aim the allied bazooka", and then "a key hint for the sniper scope too".
This settles decision 1 below: each action has its own key.

| Key, binoculars in hand on foot | What it does |
|---|---|
| Left mouse | Spots the enemy along the line (`spotting.js` `humanLooks`): up to 4 men within 16 degrees and 900 m, on your side's minimap and name tags for 15 s, with a radio call |
| Right mouse | Zooms, as before (`altFireOnce`, `page-input.js` `footAltPress`) |
| F | Calls artillery: retail's marker (30 m above the eye, looking at the point, 120 s), "You called for artillery!" and team radio 59, for any `artPos` gunner of your side |

- **The fix.** `map-spotter.js` `mark(group, { call })`: the local player's
  pull on foot now calls `page.spotPull()` from the marker path itself, where
  a `magType 2` pull really arrives (`gun-cycle.js` `onMark`). The dead
  `onShot` hook is gone. `call: true` places retail's marker.
- **F** is `binocular-keys.js` (`BINOCULAR_KEYS.call`). In the shipped
  controls F is free on foot (`controls-defaults.js`). It is listed in
  OPTIONS > CONTROLS through `own-keys.js` (`binocularCall`).
- **The hints** use `key-hint.js`, which was lifted out of the bazooka's
  (`launcher-sight.js` now uses it too). A hint shows over the weapon bar for
  5 s each time the weapon comes to hand. Binoculars: "LMB SPOT ENEMY | RMB
  ZOOM | F CALL ARTILLERY". A scoped rifle (`scope-hint.js`, `isSniperScope`):
  "RMB SCOPE | <walk key> HOLD BREATH", shown again the first time it is
  scoped in. The breath key is read from the player's own WALK binding, so a
  rebind shows ("LEFT SHIFT" by default).
- **Tests:** `tests/test_binocular_keys.py` (which hand weapon counts, the
  key, the hint's parts) and `tests/test_own_keys.py` (the F row).
- **Checked** on localhost, El Alamein, scout: the binocular hint came up on
  slot 5 and the scope hint on slot 3, each going away when the other weapon
  came to hand. A left click ran one spot sweep (none before the fix; no
  enemy was in view, so none was marked). F placed one marker (owner local,
  120 s). Not checked: an enemy actually marked by the player's pull with bots
  loaded, and an `artPos` gunner using an F marker in this build (the gunner
  side was checked the same morning, section 2).
- Bots still only spot (`soldier-brain.js` `glass`). In a room, spots and
  markers are still page-local.

## 1. Player spotting with binoculars

### What exists

`spotting.js` is a local mod (features/bot-fireteams). It is not retail:
SPOT-14 and RADIO-8 say retail bots never spot and never send radio.

- A **bot sniper** raises his binoculars now and then (`soldier-brain.js:760`
  `glass`, called at :372, :429 and :449). At `spotAt` he calls `bot.onSpot()`
  (`soldier-brain.js:778`), which is `spotting.botLooks` (`map.html:2700`,
  `spotting.js:131`). He sweeps a 90-degree cone out to 400 m, marks up to 4
  men for 15 s (`SPOT`, `spotting.js:10-23`), tells up to 6 of his side's bots
  within 120 m, and radios "armour/unit/plane/infantry spotted".
- A spotted man shows on his side's minimap and full map in his side's
  colour, or as his hull's own icon if he is in one (`map-surfaces.js:450`
  `drawSpotted`, drawn at :667). He also carries a name tag at any range while
  the mark lasts (`nametag-layer.js:276`).
- The **human** path is `spotting.humanLooks` (`spotting.js:140`): a
  16-degree line out to 900 m, up to 4 men, at most one pull per 0.8 s.
  `map.html:4938` `spotPull` calls it with the camera's eye and direction.

### Why a player's pull does nothing

- **The spotting is wired to a hook that never fires for binoculars.**
  `map-spotter.js:272-275` calls `page.spotPull()` from `guns.onShot` when the
  weapon is a marker weapon. A `magType 2` weapon never reaches `onShot`:
  `gun-cycle.js:155-162` calls `guns.onMark` and then `continue`s before
  `fireShot` (SPOT-1, no round). So `humanLooks` cannot run.
- **The marker is turned off on foot.** `map-spotter.js:228` returns before
  placing anything when the firer is the local player,
  `BINOCULAR_SPOTS_ONLY.on` is set (`map-spotter.js:46-53`) and he is not in a
  seat.

Proof in the browser: a scout with the Binoculars in hand. With the flag on,
neither a trigger press nor a real click changed anything: `__spotting.stats`
stayed at 0 sweeps and the marker list stayed empty. With the flag off
(`(await import('./map-spotter.js')).BINOCULAR_SPOTS_ONLY.on = false`), one
pull placed a marker (eye 30 m above the scout, target 102 m ahead on the
ground, 118.6 s left), and `humanLooks` was still never called (0 calls,
counted with a wrapper). The 2026-11-13 change is recorded in
`features/wishlist-2026-11-13/README.md:46` as "Parses; not pulled in the
browser". The `spotPull`-on-`onShot` hook was probably dead before that too.

**The fix (not made):** call `page.spotPull()` from `mark()` itself, the
`onMark` path at `map-spotter.js:221-266`, for the local player, before the
`BINOCULAR_SPOTS_ONLY` return. Then delete the dead `chainOnShot` at :272-275.
That takes about five lines and one harness test in `tests/spotter_harness.mjs`.

### What is still missing for "like the bots"

- **Telling bots.** A player's spot tells nearby bots through the same
  `mark()` (`spotting.js:104`), so nothing else is needed.
- **Multiplayer.** `spotting.js` is page-local: `marks` is a `Map` in the
  page, and no netcode file sends it. In a room, other players never see your
  spots.
- **The comment at `map-spotter.js:50-52` is wrong.** It says "A bot's
  binoculars still mark for its side's artillery". Bot `glass` only calls
  `botLooks` (spotting, no marker) and never fires the weapon
  (`soldier-brain.js:773`, `isFiring = false`). SPOT-14 says vanilla bots
  cannot pick the Binoculars at all. Only a Desert Combat bot holding
  alt-fire on a hull with `AltCallArtillary` could place a marker
  (artillery-spotting "Open").

## 2. Retail artillery spotting, end to end

The build is described in `features/artillery-spotting/README.md`. In short,
for the local player:

| Step | Retail | Here today |
|---|---|---|
| Scout pulls Binoculars (`magType 2`) | Marker 30 m above his eye, looking at the hit, lives 120 s; radio 59 "artillery support" | **Off on foot** (`BINOCULAR_SPOTS_ONLY`). On in a seat with a marker weapon (DC's `CallArtillary` / `AltCallArtillary`) |
| Gunner in an `artPos` seat sees it | Blinking scout icon, minimap wedge, "<name> called for artillery" | Built (`map-spotter.js`, `spotter.js` `ScoutSelector`) |
| Gunner looks through it | Right mouse toggles view mode 17; the wheel steps markers | Built |
| Firing data | Traverse and elevation bars with last-shot ghosts, a bearing dial | Built 2026-11-21 |
| Shells land | The gunner aims and fires by hand; the view eases toward his shell | Built (SPOT-11) |
| Bots | Take no part. Bot gunners pick their own targets | Same: `bot-fire.js:79` and :595 (850 m `getEnemyObjects` pass), `bot-perception.js:320-340`. No bot reads a marker |
| Network | Markers are ghosted to every client | **Not built**: markers are page-local (artillery-spotting "Open") |

Retail's "firing data" means the gunner sees the target through the scout's
eye and corrects by hand. Nothing in retail computes elevation for him, and
nothing fires by itself.

### Checked 2026-12-07 (localhost:5274, El Alamein, `?shots=1&dev=1`, low frame rate in the pane)

- Scout kit, team 2, Binoculars (slot 5). Flag on: nothing happens (above).
  Flag off: one marker, owner local, team 2.
- `__enterOwner(973)` (a Priest), `__switchSeat(1)` put the player in
  `Priest_Gunner_PCO1`. The gate was open, the scout icon blinked (frame 2) and
  one minimap wedge showed. `__spotter.toggle()` (alt-fire) gave the view
  through the marker: "Scout: Player", 108 s left, and the traverse and
  elevation bars filled in. Main fire while looking moved the look-at off its
  rest point and back to it, as SPOT-11 has it. The shell's own trace was not
  caught at the pane's 4 fps, so the 10-10 check is still the record that the
  shell is followed.
- A hand-placed team-1 marker opened the gate but could not be viewed by the
  team-2 gunner. That is not a bug: it is SPOT-9's two team tests (the gate
  uses the owner's current team, and the pick uses the team stored on the
  marker).

### Try it yourself

1. Start the game:

   ```bash
   python3 tools/bf1942-models/serve_viewer.py 5274 tools/bf1942-models/viewer-4x
   ```

   Then open `http://localhost:5274/map.html?map=el_alamein&shots=1&dev=1`.
   `shots=1` exposes the `__` hooks.
2. (Before 2026-12-07 this needed a console line; F does it now.)
3. Choose **Scout**, then DEPLOY.
4. Press **5** for the Binoculars; the key hint comes up. Right mouse
   zooms, left click spots, and **F** with the view on a point on the
   ground calls artillery. The log reads "You called for artillery!" and the
   radio plays.
5. Walk to the Priest or Wespe at your base. Press **E**, then **F2** for the
   gunner seat. In the console, `__enterOwner(973)` then `__switchSeat(1)`
   does the same. `__vehicles()` lists the Priests and Wespes with their
   owners.
6. The scout icon blinks, the minimap shows a yellow wedge, and the log reads
   "Player called for artillery".
7. **Right mouse** looks through the marker. **Mouse wheel** steps between
   markers. Aim with the mouse against the bars at the top and left, and
   **left mouse** fires. The view swings to follow the shell. Right mouse
   again leaves.

With one person you are both the scout and the gunner, so the marker has to
be placed before you get in. In a room the marker would not reach anyone
else.

## 3. Proposal: automatic base batteries (no code yet)

The goal is BF2's commander artillery, made from BF1942 parts. A few static
guns in each main base fire by themselves at targets marked with binoculars.
The enemy can find them and destroy them, and they come back after a while.

### Which objects to reuse

- **The gun.** A real `artPos` template that already has a gun, a camera with
  `CVMExternTrace`, `dirBar` scales and a large-bore projectile. In vanilla
  that means `Defgun` (the fixed coastal gun) or a parked SPG hull: `Priest`,
  `Wespe` or `Sexton` (SPOT-15, the seat list in artillery-spotting
  section 9). DC Final has `Howitzer_155_Battery`, which is the right look, but
  it is DC-only (vanilla-only scope, CLAUDE.md). **Recommendation:** an
  unmanned, immobile Priest (Allies) and Wespe (Axis) per base. Each is
  already in El Alamein, the hull, wreck, damage tiers and sounds already
  exist, and a player can still get in and fire it by hand (step 5 above).
- **Placing and respawning.** Use an `ObjectSpawner` pad
  (`features/vehicle-spawner-pads`), like any base vehicle. It brings respawn
  time, team and the wreck clean-up. New pads are a scene-layer extra per
  level, placed by a small table such as `_shared/base-batteries.json` beside
  `vehicle-spotting.json`. Level bakes are not touched (`features/level-bake-layers`).
- **The marker.** Keep retail's `ScoutCameras` list (`spotter.js:118`
  `place`). The batteries read the same list the gunners do.

### How marks reach the guns

1. A scout places a marker. This needs decision 1 below, because today's
   flag forbids it.
2. A new `battery.js` controller reads `ScoutCameras.list` once per tick.
   For each side, it takes the newest marker of that side that is live and was
   placed by a soldier, not by a battery.
3. Each idle battery of that side within range takes it. The range is the
   round's reach from `ballistics.js`, about the Priest's own.
   `bot-aim.js:638` `firingDirection` (with gravity) solves the high or low
   arc. The gun's own rotational bundles turn to it with the seat's turn rates,
   so the barrel visibly lays.
4. It fires through the gun's existing group (`guns.fireShot`). Damage,
   craters, sounds and kill credit then come from the existing round path. Kill
   credit goes to the scout who marked (the same idea as `spotterOf`,
   `spotting.js:146`, and `match-bonus.js`).

### Rate and accuracy limits (numbers are the owner's call)

- **Per marker:** a salvo of N rounds (suggested 3 per gun), then stop. A new
  marker is needed for more.
- **Per side:** a cooldown between salvoes. The repo has two precedents for a
  re-mark limit: vanilla Binoculars re-mark at will (`magSize -1`, 120 s
  life), and FHSW's `Land_Spotter` has `reloadtime 120` with a 180 s life
  (artillery-spotting section 9). A side-wide 60-120 s cooldown is in that
  range.
- **Delay:** a few seconds between the mark and the first round, so a target
  can run. Flight time adds to it.
- **Spread:** each round aims at the marked point plus a random offset, for
  example a 20-30 m circle, narrowing on later rounds. Draws use the page's
  seeded random (`__seedRandom`) so a test can repeat them.
- **Friendly safety:** none in BF1942 terms. Friendly fire follows the
  server's setting, so a scout can call it on a contested flag.

### How they are destroyed and come back

- Each battery is the hull's own `Armor`. Satchels, tanks, bombers and
  artillery already damage it (`damage-parity`, `destructible-buildings`).
  At 0 hit points it is a wreck (`plane-wrecks-and-streaks`, `__wrecks`), and
  it is no longer in `battery.js`.
- The pad respawns it after its `timeToSpawn`, for example 180-300 s.
- **Visibility:** an enemy should be able to find it. The battery could show
  on the enemy minimap for a few seconds after each salvo, like a muzzle flash
  being heard. That is a design choice.

### Bots

- **Using it:** bot snipers already raise binoculars (`glass`). Having them
  place a scout marker on the best target in their sweep is a few lines in
  `spotting.js` `botLooks`. Limit it to armour or groups of 3 or more, so
  that the batteries are not run by bots alone.
- **Fighting it:** teach the attack logic that a live enemy battery is an
  objective. Whether bomber and tank target scoring already counts an unmanned static hull was not checked; if not,
  this is a weight in `bot-perception.js` / `bot-fire.js`. Engineers with
  satchels would need a goal in `bot-doctrines`.
- **Bot gunners in the batteries:** none. The batteries are unmanned.

### Multiplayer and replay

- **Rooms:** the room server is authoritative for damage (`server/authority.mjs`).
  `battery.js` must run there, not in a page. Markers are page-local today, so
  a prerequisite is a **mark event on the room wire**, client to server, like
  retail's `ReqScoutCameraEvent` the other way, and the list sent to every
  client. The rounds would then be server rounds (`net-server-rounds.js`),
  which already exist for other guns.
- **Offline replays** (`round-recorder.js`) record rounds leaving guns
  (`guns.onFired`), so a battery's shells are recorded if they go through
  `fireShot`. The markers are not recorded. Recording `ScoutCameras`
  placements would draw them in `replay-spotting.js` the way a retail file's
  are.
- **Retail recordings** (the sidecar) will never contain a battery. It is our
  own mechanic, so it must be off when a page joins a real server.

### Rough size

`battery.js` (pure: picking the marker, aiming, rate) plus its harness test.
The page glue in `map-spotter.js`, the pad table and placements for each
vanilla level with an SPG (El Alamein, Gazala, Tobruk, Kursk, Battleaxe, and
others to check). The bot marker in `botLooks`, the room event and the server
port. For offline play, that is about two days. The room half comes after.

## Decisions for the owner

1. **Decided 2026-12-07: separate keys** (left mouse spots, F calls
   artillery; "Built 2026-12-07"). Kept for the record: **what the
   binoculars' pull does.** Today's flag (2026-11-13) says spot
   only, and the batteries need a marker. The options are:
   - (a) one pull does both: spot the men on the line and place the marker;
   - (b) left click spots and right click marks for artillery. The Binoculars
     carry a second projectile and `altFireOnce 1` (artillery-spotting
     section 1, unread);
   - (c) a flag per game mode or server.
   Recommendation: (b). The right mouse zooms the Binoculars today, so the zoom would need another key.
2. **Done 2026-12-07:** the dead spotting pull is fixed.
3. **Which gun stands in the base:** an unmanned Priest and Wespe (vanilla,
   recommended), the coastal `Defgun`, or new art.
4. **How many per base, and on which maps.** One or two per main base, only
   on maps with a main base out of reach?
5. **The numbers:** salvo size, side cooldown, delay, spread circle, respawn
   time. Suggested values are above.
6. **Can the enemy see a battery** on the minimap after it fires, or must they
   find it by sound?
7. **Bot scouts:** may they call the batteries, and on what targets?
8. **Rooms:** offline first, with the network event as a second step, or
   both together?

## Built 2026-12-07 (night): full traverse, the shell cam

- **Stationary guns turn all the way round** (the owner: "make the stationary
  canon so they can rotate around so it can fire anywhere on the map").
  INVENTION: `turret-rig.js` `FREE_TRAVERSE` makes the traverse bundles free
  (`Pak40Mount`, `AT25Frame`, `DefgunTurret`; retail 26, 26 and 90 degrees
  either side). On a free gun the traverse ruler rides on the gun
  (`map-spotter.js` `freeX`): the yellow mark stays in the middle and the red
  notch is the turn still to make, `TURN LEFT/RIGHT` past the ruler's ends.
  Checked muted: the AT25 turned to 90, 180 and -120 degrees off its rest, and
  turned onto a mark behind it, the notch sat at 128.09 on the gun's 128.
  Not changed: `seatYawLimits` (a bot weighing the seat before it gets in)
  still reads the retail 26 degrees. The carriage does not turn with the
  frame, so the trails can show through the shield at the back.
- **The shell cam** (the owner: "instead of a stationary camera tracking the
  shell, make the camera follow the shell as it travels"). In the artillery
  view the camera rides 9 m behind and 2.5 m over the gunner's latest shell,
  looking 40 m along its flight (the replay's shell rig, `replay-roundcam.js`
  `RIGS.shell`, opened out), holds on where it lands for 2.5 s, then eases
  back to the marker. `?shellcam=0` keeps retail's fixed camera. Checked
  muted on an AT25 shot: the camera stayed 9 m behind the shell over 1.4 km,
  then went back to the marker's eye.

## Built 2026-12-07 (late): the gun's own view replaces the rulers

The owner, on the spotter view with its two rulers: "I'm still very confused
what all this means ... it should rotate with the gun no? ... make it more
understandable. Why is there a red mark and a yellow mark to follow?"

- **What the old screen meant.** It was retail's: the camera sat where the
  scout stood, and two rulers (left/right at the top, up/down at the left)
  showed where the gun pointed (yellow) and, our mod, where it had to point
  (red). The faded yellow mark was the last shot.
- **What replaces it (`map-spotter.js` `AIM_VIEW`).** The camera stands up
  and behind where the shell would land right now, along the gun's bearing,
  so it swings as the gun turns and runs out as it rises. A yellow crosshair
  and dashed arc are that landing (`artillery-lay.js` `impactOf`: the shell's
  own flight, drag, charge and life, onto the ground). The scout's mark is a
  red ring on the ground. Words at the top: the target's and the shot's
  range, then `TURN LEFT/RIGHT n DEGREES`, `SHORT/LONG n M: RAISE/LOWER THE
  BARREL`, `LEFT/RIGHT n M: TURN ...`, `ON TARGET - FIRE`, and the old
  `HILL IN THE WAY` / `OUT OF RANGE` / `REDUCED CHARGE n%`. No binocular
  frame. The Priest's, Wespe's and Defgun's right button opens it with no
  mark; the Pak 40's and AT25's only with one (their right button is their
  own sight). `?artview=retail` keeps the rulers; replays keep them always.
- **A bug it found.** `group.maxRange` (the viewer's 1,500 m recycling guard)
  deleted every shell after 1,500 m of path: long artillery shots vanished in
  mid-air. A real-flight shell now carries its own cap, its speed times its
  life (`round-launch.js`, `projectile-flight.js`).
- **Checked, muted:** a Priest laid by the words alone onto a mark 1,692 m
  out (five corrections to `ON TARGET`, predicted 0.5 m off the mark), fired:
  it came down on the ground 3.5 m from the mark. Right button with no mark
  opened the view (`SHOT LANDS 1771 M`). Not checked: the Wespe and Defgun in
  this view; the Pak 40/AT25 sight with no mark.

## Built 2026-12-07 (later still): first person, dials, handwheels, observer

The owner, on the overhead view: "I also wonder if it's too modern ... it's so
easy to see the enemy when you have a god eye view while in aim mode now",
then "we can have those markings on where the game estimates you should place
the barrel to hit the target of the scout? in first person view". The
overhead camera, its crosshair and rings, and `artillery-lay.js` `impactOf`
are gone again; the 1,500 m range-guard fix stays.

- **The view stays the gunner's** (`map-spotter.js` `AIM_VIEW`): the right
  button keeps the seat's own first-person camera and puts up the gun's
  dials. Across the top the traverse, a compass scale centred on the barrel;
  up the left the elevation, -5 to 65 degrees. Yellow is the barrel, red the
  firing data for the scout's mark (the lay, with its reduced charge and high
  arc over a hill), each scale with its words: `TURN LEFT 2.0`, `RAISE 13.2`,
  green `ON BEARING` / `ON ELEVATION`, then `LAID ON TARGET - FIRE`. At the
  foot the firing data in numbers (bearing, elevation, range, charge), the
  warnings, the observer's call and the keys.
- **The handwheels**: the arrow keys turn and elevate the gun, 2 and 1
  degree a second, Shift six times faster; the mouse lays it as before. They
  are taken only while the view is open (captured before the page's own keys).
- **The observer**: when the shell is gone, its last place against the mark,
  along the line from the gun, comes back as a forward observer sent it:
  `OBSERVER: DROP 30, LEFT 20`, to the nearest 10 m, or `ON TARGET - FIRE FOR
  EFFECT` within 15 m. Up for 25 s.
- **The shell cam** stays, stepping outside the gun for the flight and back.
- **Checked, muted:** a Priest laid with the arrow keys alone onto a mark
  1,692 m out (the dials read 358.1 / 13.06 against 357.97 / 13.10), fired:
  `ON TARGET - FIRE FOR EFFECT`. Raised 0.7 degree and fired: `DROP 30, LEFT
  20` (the left is the gun's spread). Firing shifts the laid gun about a
  degree, so it is re-laid between shots. Not checked: the high-arc text in
  this view, the Wespe and Defgun, and the Pak 40/AT25 sight with no mark.

## Built 2026-12-07 (night): the stationary guns' ready rack

The owner: "we need realistic reload speed on these, it can do too rapid
firing now ... have like 10 shells ... then a longer reload to get 10 new".
`weapon-tuning.js` `WEAPON_TUNING.rack` rewrites the guns' FireArms as the glb
is read (player, bots and HUD alike): a magazine of 10, a 30 s `reloadTime`
to bring up the next 10 (fire-state.js swaps it in when the last is empty),
and a crew's rate: Pak 40 one shot per 5 s, AT25 per 4 s, Defgun per 10 s
(retail: 2.9 s, 2.9 s and 5 s from a 500-round magazine). INVENTION: rates
from the guns' recorded practical rates, the restock a guess. `?weapontune=0`
keeps retail's. Test: `tests/test_weapon_tuning.py`. Not checked in the
browser (the owner tests it). The Priest and Wespe are untouched.

## Built 2026-12-07 (night): 65 degrees, long flights, charges

The Pak 40 and AT25 now elevate to 65 degrees (turret-rig.js `HIGH_ANGLE`) and
every artillery shell lives 120 s (`ttl: 120` in ballistics.js) so a lob is not
deleted before it lands; the 1500 m `group.maxRange` guard is per shot now
(`full * ttl`). A miss over max(300 m, half the range) gets the observer's
"LOST - NO OBSERVATION".

At full speed a 65 degree shell lands kilometres off a BF1942 map (the owner:
"overshoots the map by many km"). So the guns fire charges, as real howitzers
did: 70, 100, 130, 160 m/s, then the gun's full speed (map-spotter.js
`CHARGES`; `minSpeed: 60` in ballistics.js). With a mark, the lay takes the
lowest charge whose low arc lands and clears the ground, then the high arcs;
with no mark, charge 3. `[` and `]` pick one by hand (past either end is auto
again). The dials show `CHG n/5 AUTO`. Loaded only while the view is open; the
gun's own sight keeps the full charge. INVENTION: the charge speeds, chosen for
0.5 / 1 / 1.6 / 2.4 km reach. Not checked in the browser (the owner tests it).

Later the same night: the gun's view sits inside the sniper scope's round
window (optic-overlay.js `drawOpticArt(ctx, 'sniper')`, the picture without
the reticle), off while the shell cam rides. The panel is cut to TARGET (range
and the mark's seconds), CHARGE (`n of 5`, its m/s, AUTO) and a STATUS only
when out of range, behind a hill or laid; bearing and elevation stay on the
scales, the scout's name is gone.

The shell cam, reworked the same night (the owner: "hide the UI when tracking
the cannon shell ... closer to the shell ... smoke/air trail ... vibration and
blur edges, some vignetting"; "a shell model only this cam sees, that is
solid"): 3.5 m behind and 0.7 m over the shell (`SHELL_CAM`), a shiver of
layered sines that grows with its speed, the page's HUD and sights off while it
rides (map.html `setCinematic(2, { quiet })`, the player's own H level put back
after), an edge veil that darkens and blurs (`rideFx`, a `backdrop-filter`
masked to the edges), smoke puffs dropped every 1.2 m that swell and fade over
1.6 s (`trailStep`), and a solid 105 mm round drawn over the real one while it
flies (`rideShellModel`). Not checked in the browser.
The gun's view also narrows to a 20 degree field of view while it is open, like
a sight (`AIM_VIEW.fov`); the shell ride widens it back, and closing the view
restores the seat's own.
