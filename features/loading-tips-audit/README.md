# Loading tips audit: what the game's tips promise, and what we build

Status: research done 2026-11-27. Built in the 4x tree
(`tools/bf1942-models/viewer-4x`) and published to 1942reforged.com on
2026-11-27 (version `63dc66c5`, see wasserfall-guided-rocket section 5). Not
committed. The wrong notes listed in section 5 are corrected and published
too (section 18, version `08ba6e85`):

- the parachute canopy fix (section 4);
- section 5's items 1 to 6, 8 and 10 (sections 8 to 14 and 16);
- item 9 is answered by research, with nothing to build (section 15);
- item 7, the Wasserfall, is built in its own folder, [wasserfall-guided-rocket](../wasserfall-guided-rocket/README.md) (section 17).

The owner asked, after the carried MG 42 (`features/mg42-lmg`), whether the
base game's smaller mechanics are all in. Two examples: an engineer removing
mines with his wrench, and medic packs that run down and recharge. Also, why
the parachute looks so strange as it opens in the external view.

## 1. Where retail keeps its tips

Retail BF1942 shows **no tips on its loading screen**. `menu/LoadMenu` in
`Mods/bf1942/Archives/menu.rfa` uses only the briefing, objectives,
debriefing and confirmation strings (`BRIEFING_*`, `DEBRIEFING_*`,
`MULTIPLAYER_BRIEFING_*`, `INFO_MESSAGE_LOADING`). The XPack menus add only
loading pictures (`Menu/Texture/Load/*.tga`).

The game's own help text is the **in-game tooltip pop-ups**: the `TOOLTIP_*`
entries of `lexiconAll.dat` in `Mods/bf1942`, `Mods/XPack1` and
`Mods/XPack2`. Their keys name when they appear: near a vehicle, a flag, a
control point or a depot (`TOOLTIP_CLOSE_TO_*`), on low tickets, at the
respawn screen, and one per kit and vehicle. When exactly the engine raises
each one was not read. `c_PIToolTip` ("TOGGLE TOOLTIP") switches them, and
`GENERAL_OPTIONS_TOOLTIP` is the option. There are 63 distinct texts, after leaving out the picture labels
(`_1`..`_5`) and the on/off strings.

`lexiconAll.dat` format: u32 row count, u32 column count (9: the key and eight
languages, English first), then null-terminated UTF-16LE strings, row after
row. The parser used here is in section 7.

Our loading screen shows our own field manual instead
(`viewer-4x/ui/field-notes.js`, `features/modern-front-end` "The loading
screen's field manual"). It holds the owner's 154 general notes plus 42 map
notes and the five basics in `ui/map-copy.js` `TIPS`, written from the EA
manual, period guides and player lore.

Both lists are checked in section 6.

## 2. The medic pack and the wrench run down and recharge (retail)

The owner's memory is right. Both packs carry a budget that drains as they
are used and regrows by itself.

**The data** (`Objects/HandWeapons/MedPack/Objects.con`,
`RepairPack/Objects.con`):

| | MedPack | RepairPack |
|---|---|---|
| `magType` | 1 ("rem ** Magtype == 1 is healing type") | 1 |
| `magSize` x `numOfMag` | 1800 x 1 | 3000 x 1 |
| `roundOfFire` | 10 | 10 |
| `reloadtime` | 1.5 ("rem *** Recover time") | 1.1 |
| `setHudAmmoType` | `ATIconAndHeatBar` | `ATIconAndReloadBar` |

**The engine.** Read on 2026-11-27 from the client `BF1942.exe` in
`Game Files/`. The template offsets are lnxded's plus 0xd8: `magSize`
+0x300, `magType` +0x308, `reloadtime` +0x314, `roundOfFire` +0x318. The
server half is GUN-16's lnxded read of `HandFireArms::enable`.

- **Regrowth while held.** `FireArms::handleUpdate` (client 0x7eec00,
  called each update, two vtables) adds `int(reloadtime)` to a `magType 1`
  magazine every update and clamps it at `magSize` (0x7ef456..0x7ef4a4).
  `_ftol` truncates, so that is **1 unit per update for both packs**. Nothing
  skips it while firing; the one early exit (0x7eedcf) is an update-flag
  pass (bit 4 of the second argument).
- **Regrowth while put away.** A holstered item is not updated (KITDROP-9).
  `HandFireArms::enable` (client 0x8032ef..0x803381, lnxded per GUN-16) pays
  what it missed on the raise: `int(30 x reloadtime x seconds away)`,
  clamped. So the catch-up assumes 30 updates a second, and it is
  **not truncated per tick**: 45 units a second for the MedPack and 33 for
  the wrench, against 30 a second while held. That asymmetry is as read.
- **The drain.** `FireArms::Fire` on a `magType 1` item (client 0x7f04b8)
  returns at once if the magazine is 0 or less. Otherwise it takes
  `int(roundOfFire)` units, which is **10**, clamps at 0 and returns
  (no projectile).
- **The gate.** `BFSoldier::handleMessage` (client 0x7e3dba..0x7e3e37, the
  fire message) calls `useMedPack` (client 0x7e2a30) or `useRepairPack`
  (0x7e2310) only while the pack holds **more than `int(reloadtime)` = 1
  unit**. `useMedPack` returns 1 only after a heal (both of its true exits,
  0x7e3020 and 0x7e315c, follow the heal's event-log stamp, SUP-21) and 0
  otherwise (0x7e3166). On a 1 the message goes on to the pack, whose `Fire`
  spends the 10 under its own rate gate (GUN-13). On a 0 it takes the
  generic path; whether that also reaches `Fire` was not read.
- **So the heal itself is not paced by the pack's `roundOfFire`.** The
  soldier heals on every fire message that finds more than 1 unit, before
  the pack's rate gate is consulted. How often a held trigger posts that
  message was not read. That also leaves `features/viewer-healing-packs`'s
  "2.5 HP/s at the packs' `roundOfFire` of 10/s" unpinned.

**What that may mean in play.** These are estimates, not readings. Take 30
updates a second, and assume the pack's 10 Fires a second set the drain. A
full MedPack then loses about 100 - 30 = 70 units a second while healing. It
lasts about 26 s of continuous healing, the wrench about 43 s. Empty, it
regrows 30 a second, so a full refill takes 60 s (wrench 100 s). An empty
pack is **throttled, not locked**: it needs 2 units to heal, and each heal
that reaches `Fire` spends 10. Its heal rate then follows the regrowth. Build
item 1 (section 5) has to pin the fire message's cadence first.

SUP-21's lab run saw `beginMedPack` pairs 0.05 to 0.07 s apart. That fits a
heal every second update, the throttled regime.

**Retail's HUD shows it.** The pack's bar in the ammo panel
(`ATIconAndHeatBar` for the MedPack, `ATIconAndReloadBar` for the wrench) is
how the player sees it run down.

**Ours (viewer-4x).** `hand-fire.js` (the healing-pack branch, about line
909) spends **1** round per use, whether or not anyone was healed, and
nothing regrows. With 1800 rounds at 10 a second that is three minutes of
holding the button, and an ammo box refills it. **In practice it is
infinite.** The bar is unfed: `features/viewer-healing-packs` "Non-goals".
The bots' heals (`bot-referee.js`) carry no budget at all.

This corrects `features/viewer-healing-packs`, which says one unit is spent
per round (dated note added there).

## 3. The wrench removes mines, crouched (retail)

Retail's engineer tooltip: "You can also deactivate landmines using your
wrench." The data and the engine agree, with one condition the tooltip
leaves out.

- `Objects/Soldiers/Common/CommonSoldierData.inc` writes
  `disarmMinesDistance 2.0` beside `repairDistance 2.0`.
- `useRepairPack` (client 0x7e2310) first reads the soldier's pose with
  HUD-4's formula (`flags & 0x20 ? 1 : (flags & 0x40) >> 5`) and sets a
  flag **only for 1, crouching**. Prone and standing do not count
  (0x7e2338..0x7e2362).
- It sweeps the larger of `repairDistance` (+0x364) and
  `disarmMinesDistance` (+0x368) with the same object query as the repair
  (0x7e239a).
- **Crouched**, each candidate whose template is one of two the soldier
  template names (+0x310, +0x324: the mine's and the explosive pack's
  projectile templates, by the item check that follows) is taken. It must be
  within its radius plus `disarmMinesDistance` (0x7e2460).
  - The engineer's item in slot 4 or 5 whose projectile template matches is
    given **one round back**, through `FireArms::reloadAmmo(1)` (client
    0x7f2760, SUP-8's function, so a full pouch takes nothing).
  - The mine is despawned without exploding (0x7d15c0: the projectile's
    reset, flags 0x1800).
  - `useRepairPack` returns at once, so it is **one mine per wrench round**.
- **Crouched, the wrench repairs nothing**: a candidate that is not a mine or
  pack is skipped. **Standing**, it takes the repair branch (0x7e2520) and
  never disarms.
- No team test was seen in the disarm branch, so it lifts enemy mines and
  his own. Not proven absent: the branch was read for its calls, not
  instruction by instruction.

So both field notes are right: "Defuse the danger: crouch beside a landmine
and use the engineer's wrench to remove it", and "Engineers can recover
planted mines and explosive packs with the wrench when inventory space is
available". It covers demolition packs too.

**Ours.** Missing. `hand-fire.js` `useRepairPack` walks damaged hulls only.
Nothing removes a placed mine or pack except its own explosion.

## 4. The parachute's opening: the crown was skinned to the wrong bone

The owner: "When the parachute first opens, ours looks very strange next to
the real game: a big cone, stretched at the top. Does the opening animation
just need to play much faster?"

**The timing is retail's.** `animations/MiscAnimationsTweaking.con` writes
`set3pAnimationSpeed OpenParachute 0.40`, over the state file's 1.0. So the
canopy opens over 2.5 s (ANIM-1: the period is 1 / speed). Playing it faster
would be wrong.

**The cause is the bake.** The canopy (`animations/Parachute.skn` on
`Parachute.ske`, six bones in a vertical chain, the clips pure Y translation)
is a stack of flat rings, one per bone:

| Ring | Rest height | Radius | Skinned to (`.skn`) | Our old bake |
|---|---|---|---|---|
| harness | 0 | 0.1 | Bone01 | Bone01 |
| lines' foot | 0.84 | 0.34 | Bone02 | Bone02 |
| skirt | 9.59 | 4.16 | Bone03 | Bone03 |
| | 11.42 | 3.93 | Bone04 | Bone04 |
| | 12.86 | 2.66 | Bone05 | Bone05 |
| **crown** | **13.49** | **0.44** | **Bone06** | **Bone02** |

`ParachuteOpen.baf` starts with every bone collapsed near the soldier
(`Bone03` 0.7 m over `Bone02`, against 8.58 at rest) and pushes the rings up
over the pass. The crown rode `Bone02`, which hardly moves, so it hung 13 m up
from the first frame over rings still bunched at the soldier. That is the tall
cone with its point stretched to the top, and it only looked right once the
pass ended.

**Why the bake did that.** `skin.recover_bind` fits an affine map to a
bone's vertices. That is singular when they lie in one plane, and every ring
does. The three wide rings pass on rounding noise; the small crown does not.
With no bind for `Bone06`, `pose.remap_influences` hands its 12 vertices to
the anchor, `Bone02`.

**Fixed:**

- `bf42/pose.py` `chain_missing_binds`: a skin bone the skeleton knows, with
  no bind and a parent that has one, takes the parent's bind times its own
  `.ske` rest local.
- `extract_pose.py` `build_skinned_part(chain_binds=True)`, from
  `export_canopy` only. The soldier bakes keep the anchor fallback, which
  their face bones need (`remap_influences`' docstring).
- Re-baked the canopy in every tree that carries one, each with its `.gz`,
  through `optimise_mesh.py`:
  - `viewer-4x/models/poses/gaits/` (`--mesh-root viewer-4x`);
  - `viewer/models/poses/gaits/`, and `viewer/models/mods/xpack1/` and
    `xpack2/` `poses/gaits/` (`--mesh-root viewer`). The 4x deploy staging
    takes its xpack1 canopy from the last of these.

  The same two textures; 6 joints where there were 5; the crown is on
  `Bone06`. The body clips (`parachute.gait.glb`) and the `gaits.json`
  manifests came out the same and were not touched. The old files are in
  this session's scratch.

**A second, smaller seam, also fixed.** The soldier's `Lb_ParachuteOpen` is
2.0 s (speed 0.5, untweaked), and the page switched the canopy to `idle` when
the soldier's state moved on. That cut the canopy's 2.5 s open at 80% and
popped it to its rest shape. In retail the canopy runs its own state machine
(`OpenParachute ... addTransitionWhenDone IdleParachute`).
`soldier-body.js` `canopyNext` now holds `open` until its action has
finished. `foot-body.js` (the player's canopy) and `bot-visuals.js`
`syncCanopy` (bots and replays) both use it.

**Checked** in the page (`map.html?mod=bf1942&map=wake&shots&mute=1`):

- Bailed out 300 m up with `__bailOut`, pulled the chute with `__setDeploy`
  in the chase view, and read the canopy's posed vertices off its skinned
  mesh (`getVertexPosition`, then world space) every 0.1 s. Heights above the
  feet, averaged over each ring:

  | s after the pull | skirt (y 9.59) | `Bone05` ring (12.86) | crown (13.49) |
  |---|---|---|---|
  | 0.31 | 3.73 | 4.93 | 4.98 |
  | 0.92 | 5.67 | 8.33 | 8.44 |
  | 2.04 | 7.10 | 10.41 | 10.53 |
  | 3.87 | 9.02 | 11.79 | 11.90 |

  The crown stays 0.05 to 0.11 m over the ring below it from the first open
  frame. The page ran at 4 to 7 fps in the pane, so the pass took longer in
  wall time than its 2.5 s.
- The old glb, by its offline dump: the crown's 24 vertices were weighted to
  `Bone02`, bound 12.5 m below them. They would have sat about 12.5 m above
  `Bone02` (about 14 m above the feet) from the first frame. The old glb was
  not loaded in the page.
- Screenshots in the chase and front views show the lines and the man. Both
  cameras look down from above the canopy, so neither shows its side profile.
- The owner should look at a jump in the external view.
- `tests/test_pose.py` `ChainMissingBindsTests` (3 cases). `test_pose` and
  `test_parachute_assets` pass (68 tests).

**Open:**

- `extract_pose.align_clip_roots` applies the soldier's 180-degree clip-world
  yaw to the canopy's root too (`Bone01`'s x is -0.022 in the `.baf` and
  0.021 baked). The canopy is round, so it does not show. Left alone.
- Nothing is published. Publishing is the owner's call. There are two paths:
  - the 4x game: `cd tools/bf1942-models/deploy && npm run build && npm run
    deploy`;
  - the mesh assets: `scripts/publish-mesh-delta.py` for the three
    `viewer/models` canopies.
- Editing `foot-body.js`, `bot-visuals.js`, `soldier-body.js` and the 4x
  canopy broke their hard links into `out/deploy-4x/site`. That staging keeps
  the old files until the next build.
- `canopyNext` was checked in node (6 cases: deploy, the man gliding at
  2.0 s, the open done, idle, an early landing, free fall).

## 5. Which missing mechanics to build

Ranked by how sure retail is and how cheap the build is. Rows are the section 6
numbers (T = 6a tooltips, N = 6b notes). None is built; the owner chooses.

| # | Mechanic | Evidence | Size | Rows |
|---|---|---|---|---|
| 1 | **Pack budgets.** 10 spent per heal or repair, 1 regrown per update, paid on the raise for time holstered, heal only above 1 unit, and the pack's bar fed in the ammo panel. Bots the same | Section 2 (client read) | S | T6, T7, N54 |
| 2 | **Wrench disarm.** Crouched: lift the nearest mine or explosive pack in reach, one per round, one back into the matching item if it has room; repair nothing while crouched | Section 3 (client read) | S-M | T7, N57, N58 |
| 3 | **Nine live mines or packs per weapon.** The tenth placement recycles the oldest (projectile pool, FA-2) | Ledger FA-2 | S | N71 |
| 4 | **Submarine HUD and launch.** DEPTH and OXYGEN bars (the drain is simulated), the periscope view, and a torpedo fired under water that never starts its run (read in code, not play-tested) | Tooltip text; `soldier-hud.js:380`, `world-collider.js:714` | M | T21, N126-N129 |
| 5 | **Ships keep their side.** `dontClearTeamOnExit` on 12 ships and the naval `teamOnVehicle`: an empty enemy destroyer or carrier cannot be taken. The exporter does not carry the words yet | SEAT-27 | M (export + page) | N132 |
| 6 | **M4A1 rear mortar.** Range set by holding alt fire; and its heat may lock it for good after about 34 shots (read, not tested) | Tooltip text; `fire-state.js:69` | S-M | T63 |
| 7 | **Wasserfall guided from its base.** The firer rides the rocket (a pilotable PCO in retail) | Tooltip text | L | T56 |
| 8 | **Retail's tooltip pop-ups.** The 63 texts, near flags, vehicles and depots, toggled by `c_PIToolTip` | Section 1; when each fires is unread | M | all of 6a |
| 9 | **Natter fuel and forced bail-out.** Retail's mechanism was not found in the templates; research first | Tooltip text only | research | T55 |
| 10 | **Reinforcement waves off LAN.** Bots and single player respawn on a flat 8 s; retail runs a 15 s wave grid | N12 | S | N12 |

Smaller, and research before building: a seat gun's reload while nobody holds
it (N122, N143; retail unproven), own-hull hits (N106, COL-24), where retail
spawns the PT boat raft (T34).

**Our notes that are wrong for retail** (text fixes in `ui/field-notes.js`, no
code):

- N36: the scout's camera lasts 120 s, not 60, and outlives the scout.
- N49: the medic's heal has no team gate; enemies in reach are healed too.
- N68: packs do no extra damage at the rear (splash measured to the hull's
  origin).
- N79: tracks are not a weak point (wheel material takes no damage).
- N86: no wall fragments.
- N2, N8: bleed starts when the enemy's held `areaValue` passes 99, not at
  half the flags or "until the first objective".
- T11, T62, T63 (retail's own text): the APC and the two mobile spawns rearm
  vehicles within **20 m**, not 10, and the vehicle depot is their own side's.

## 6. Every tip, checked

Graded 2026-11-27 by reading viewer-4x code (with `file:line`), the ledger
and the extracted retail `.con` data. Three read-only passes, then checked
against each other: one disagreement (N90, the APC's vehicle depot) was
settled from `Objects/Vehicles/Land/{Hanomag,m3a1}/Objects.con`.

- Retail tooltips (63): 53 implemented, 9 partial, 1 n/a (an RtR armoured
  car our XPack1 tree does not carry).
- Our notes (196): 119 implemented, 11 partial, 8 missing, 58 advice or lore
  with nothing to build.
- "Implemented" means the code path exists and reads retail's numbers. Most
  rows were not play-tested.

### 6a. Retail's own help text (`TOOLTIP_*`, 63 texts)

`retail` is whether the text's claim holds in retail's data and engine; `ours` is viewer-4x. Every row also shares one gap: retail shows these as in-game pop-ups, and ours has no tooltip system.

| # | Mod | Key | Heading | Kind | Retail | Ours | Evidence |
|---|---|---|---|---|---|---|---|
| 1 | bf1942 | `TOOLTIP_ENTER_GAME` | Welcome to Battlefield 1942. | mechanic | yes | **implemented** | Shared ticket pool; deaths and control-point bleed cost tickets: round-state.js:21-42, BLEED_WEIGHT round-state.js:87; ticket HUD soldier-hud.js:401. |
| 2 | bf1942 | `TOOLTIP_INTERFACE` | MAIN INTERFACE | mechanic | yes | **implemented** | (1) grey empty hulls map-vehicle-marks.js:9-14; (2) depot icons supply-icons.js:1-15; (3) clips/rounds soldier-hud.js:62-65; (4) stance icon soldier-hud.js:451. |
| 3 | bf1942 | `TOOLTIP_SOLDIER_SCOUT` | SCOUT | mechanic | yes | **implemented** | Binocular marker for artPos seats spotter.js:1-16, map-spotter.js:153; lives 120 s (vehicle-spotting.json markerWeapons); one at a time, old removed spotter.js:16. |
| 4 | bf1942 | `TOOLTIP_SOLDIER_ASSAULT` | ASSAULT | mechanic | yes | **implemented** | Stance devMod [stand, crouch, prone] cuts deviation: deviation.js:9-38, STANCE_INDEX deviation.js:78. |
| 5 | bf1942 | `TOOLTIP_SOLDIER_AT` | ANTI-TANK | mechanic | yes | **implemented** | Per-part armour materials plus angleMod direct-hit law (DMG-3): vehicle-hits.js:286-290. |
| 6 | bf1942 | `TOOLTIP_SOLDIER_MEDIC` | MEDIC | mechanic | yes | **partial** | Heals all within 10 m (no team gate); budget never regrows, hand-fire.js ~909 (settled); MEDIC minimap icon support-calls.js:28. |
| 7 | bf1942 | `TOOLTIP_SOLDIER_ENGINEER` | ENGINEER | mechanic | yes | **partial** | Repair hand-fire.js:452-458 built; mines, packs, alt-fire detonator demolitions.js:23-34 built; wrench disarm missing (settled); wrench icon support-calls.js:28. |
| 8 | bf1942 | `TOOLTIP_HEAVY_TANK` | HEAVY TANK | mechanic | yes | **implemented** | Driver cannon and coax come from tank data; generic TrackedVehicle tracked-vehicle.js:276 and gun groups gunfire.js:59,178. |
| 9 | bf1942 | `TOOLTIP_LIGHT_TANK` | LIGHT TANK | mechanic | yes | **implemented** | Driver cannon/coax plus cupola MG second seat from data; TrackedVehicle tracked-vehicle.js:276, seats VehicleOccupancy seats.js:32, gunfire.js:178. |
| 10 | bf1942 | `TOOLTIP_ARTILLERY` | ARTILLERY | mechanic | yes | **implemented** | Artillery indirect fire through scout camera: artPos seats in maps/_shared/vehicle-spotting.json; view map-spotter.js:153-192. |
| 11 | bf1942 | `TOOLTIP_APC` | APC | mechanic | partly | **implemented** | Retail data: passenger depot 1.4 m, vehicle depot 20 m (not 10). Hull-borne depots level-load.js:299-310; radius supply.js:127; rearm world-fields.js:168. |
| 12 | bf1942 | `TOOLTIP_SCOUTCAR` | SCOUT CAR | advice | n/a | **implemented** | Role text; Willys/Kubelwagen driven by GroundVehicle wheeled-vehicle.js:85 with two data seats. |
| 13 | bf1942 | `TOOLTIP_FIGHTER` | FIGHTER | advice | n/a | **implemented** | Role text; fighters flown by Aircraft aircraft.js:961. |
| 14 | bf1942 | `TOOLTIP_DIVE_BOMBER` | DIVE BOMBER | mechanic | yes | **implemented** | Two-seat dive bombers with rear gunner from data (SBD, Stuka, Aichi): Aircraft aircraft.js:961, seats.js:32. |
| 15 | bf1942 | `TOOLTIP_BOMBER` | BOMBER | mechanic | yes | **implemented** | B17 three seats, two gun positions, bomb rack from data; Aircraft aircraft.js:961; bomb salvo bomb-release.js:90-110. |
| 16 | bf1942 | `TOOLTIP_AAGUN` | AA GUN | mechanic | yes | **implemented** | Flak proximity fuse has no team test proximity-fuse.js:96-98; friendly hits cost 100% by default friendly-fire.js:16-30. |
| 17 | bf1942 | `TOOLTIP_STATMAG` | STATIONARY MG | mechanic | yes | **implemented** | Gun heat and overheat lockout fire-state.js:69, 125-131, 222-249; Overheat HUD bar soldier-hud.js:108. |
| 18 | bf1942 | `TOOLTIP_DESTROYER` | DESTROYER | mechanic | yes | **implemented** | Minimap sonar sonar.js:1-5, map-sonar.js:1-10; depth charges proximity-fuse.js:92, loaded-rounds.js:8; stern LCVPs spawned-craft.js:15-20. |
| 19 | bf1942 | `TOOLTIP_BATTLESHIP` | BATTLESHIP | mechanic | yes | **implemented** | Battleship guns/AA from data; scout-spotted shore fire via artPos seats (vehicle-spotting.json); stern LCVPs spawned-craft.js:15-20. |
| 20 | bf1942 | `TOOLTIP_CARRIER` | AIRCRAFT CARRIER | mechanic | yes | **implemented** | Deck fighters/dive bombers and LCVPs split off as vehicles: spawned-craft.js:15-20; deck respawn spawn-flags.js:140-145. |
| 21 | bf1942 | `TOOLTIP_SUBMARINE` | SUBMARINE | mechanic | yes | **partial** | Dive physics body-float.js:100-112 and oxygen drain vehicle-damage.js:161-306 built; sonar detection built; DEPTH and OXYGEN HUD bars missing (soldier-hud.js:385). |
| 22 | bf1942 | `TOOLTIP_LCVP` | LCVP | mechanic | yes | **implemented** | LCVP/Daihatsu spawned from ships as troop carriers spawned-craft.js:15-20; landing-craft nav bot-units.js:133. |
| 23 | bf1942 | `TOOLTIP_COMMUNICATION` | COMMUNICATION | mechanic | yes | **implemented** | F1..F8 radio menus radio.js:1-12, comms.js:191-215; new UI retires the F-keys for a Q wheel by default (map.html:4632). |
| 24 | bf1942 | `TOOLTIP_CLOSE_TO_VEHICLE` | CLOSE TO VEHICLE | mechanic | yes | **partial** | Retail tooltip pop-up not built; ours shows its own local-mod "[E] Enter" prompt instead (entry-prompt.js:1-7). |
| 25 | bf1942 | `TOOLTIP_CLOSE_TO_FLAG` | CLOSE TO FLAG | mechanic | yes | **partial** | Retail tooltip pop-up not built; capture HUD flag near a flag (capture.js:22-47). |
| 26 | bf1942 | `TOOLTIP_CLOSE_TO_CONTROLPOINT` | CLOSE TO CONTROLPOINT | mechanic | yes | **implemented** | 79 of 105 vanilla flags get in 10 s; an owned flag first drains 10 s. Law control-point-law.js:62-110; grey neutral cpbar map-surfaces.js:757-758. |
| 27 | bf1942 | `TOOLTIP_CLOSE_TO_HEAL` | HEALING | mechanic | yes | **implemented** | Medical locker SupplyDepot heals each 0.5 s cycle: supply.js:20-33, 137-144. |
| 28 | bf1942 | `TOOLTIP_CLOSE_TO_REPAIR` | REPAIR | mechanic | yes | **implemented** | Repair pads' addVehicleType rows repair hulls each cycle: supply.js:20-28, 159-172. |
| 29 | bf1942 | `TOOLTIP_CLOSE_TO_RELOAD` | RELOAD | mechanic | yes | **implemented** | Ammo depot leaky bucket each cycle supply.js:146-158; reload icon supply-icons.js:1-15. |
| 30 | bf1942 | `TOOLTIP_TICKETLOW` | TICKET LOW | mechanic | yes | **implemented** | Server win rule on tickets (ROUND-1..9) round-state.js:44-51; victory margin round-state.js:175. |
| 31 | bf1942 | `TOOLTIP_RESPAWN` | RESPAWN INTERFACE | mechanic | yes | **implemented** | Spawn screen: kit column, spawn rings, DONE button deploy-screen.js:1-6, 33, 503; grey empty vehicles map-vehicle-marks.js:14. |
| 32 | bf1942 | `TOOLTIP_DEFGUN` | DEFGUN | mechanic | yes | **implemented** | Defgun is an artPos seat for scout spotting (vehicle-spotting.json seats[0]); map-spotter.js:153. |
| 33 | bf1942 | `TOOLTIP_PTBOAT` | PATROL BOAT | advice | n/a | **implemented** | Role text; Elco80 PT boat (side gunner, torpedoes, mines) on 1 level; Ship ship.js:274. |
| 34 | bf1942 | `TOOLTIP_PTRAFT` | RAFT | mechanic | yes | **partial** | Leak law built: Elco80Raft takes 0.5 HP/s in water (vehicle-damage.js:355-358). No level or ship spawns it; retail placement not found. |
| 35 | bf1942 | `TOOLTIP_COMMANDORAFT` | Commando Raft | advice | n/a | **implemented** | SW Raft with a Browning placed on Peenemunde and Telemark; Ship ship.js:274. |
| 36 | bf1942 | `TOOLTIP_ANTI_TANK_GUN` | ANTI-TANK GUN | mechanic | yes | **implemented** | Limited traverse from rig min/max turret-rig.js:88, seatYawLimits turret-rig.js:152-163; gun-shield armour from data. |
| 37 | bf1942 | `TOOLTIP_KETTENKRAD` | KETTENKRAD | mechanic | yes | **implemented** | KettenKrad with rear MG42 seat on Liberation of Caen; GroundVehicle wheeled-vehicle.js:85; gunfire.js:178. |
| 38 | XPack1 | `TOOLTIP_MOSQUITO` | Mosquito | mechanic | yes | **implemented** | Mosquito bomb rack and guns (RtR data, 5 levels); Aircraft aircraft.js:961; bomb-release.js:90-110. |
| 39 | XPack1 | `TOOLTIP_BF110` | BF-110 | mechanic | yes | **implemented** | BF110 rear MG42_Air seat plus bomb rack (RtR data, 5 levels); Aircraft aircraft.js:961. |
| 40 | XPack1 | `TOOLTIP_ARMORED_CAR` | Armored Car | mechanic | unknown | **n/a** | No RtR armoured-car template in our XPack1 tree (tooltip probably orphaned); SW Greyhound (cannon, coax, Browning) exists on Raid on Agheila. |
| 41 | XPack1 | `TOOLTIP_M11-39` | CA M-11/39 | mechanic | yes | **implemented** | M11-39 cannon and two MGs (RtR data, 6 levels); TrackedVehicle tracked-vehicle.js:276; gunfire.js:178. |
| 42 | XPack1 | `TOOLTIP_STURMGESCHUTZ` | Sturmgeschutz | mechanic | yes | **implemented** | StuG barrel with limited traverse turret-rig.js:152-163; MG42 second seat (RtR data); gunfire.js:178. |
| 43 | XPack1 | `TOOLTIP_M3GMC` | M3-GMC | mechanic | yes | **implemented** | M3GMC barrel, limited-traverse Browning seat, passenger (RtR data); turret-rig.js:152-163. |
| 44 | XPack2 | `TOOLTIP_AW52` | Armstrong Whitworth - 52 (AW-52) | mechanic | yes | **implemented** | AW52 jet bomber with bombs and rockets (SW data, 3 levels); Aircraft aircraft.js:961. |
| 45 | XPack2 | `TOOLTIP_HO229` | Horten HO229 | mechanic | yes | **implemented** | Ho229 guns and rockets (SW data, 3 levels); Aircraft aircraft.js:961. |
| 46 | XPack2 | `TOOLTIP_T95` | T-28/T-95 Super Heavy Tank | mechanic | yes | **implemented** | T95 restricted barrel turret-rig.js:152-163; roof Browning passenger seat (SW data); gunfire.js:178. |
| 47 | XPack2 | `TOOLTIP_STURMTIGER` | Sturmtiger City Destroyer | lore | n/a | **implemented** | SturmTiger with its gun barrel placed on 6 SW levels; TrackedVehicle tracked-vehicle.js:276. |
| 48 | XPack2 | `TOOLTIP_FLAKPANZER` | Flakpanzer | mechanic | yes | **implemented** | FlakPanzer flak barrel group and MG42 (SW data, 5 levels); flak proximity fuse proximity-fuse.js:96. |
| 49 | XPack2 | `TOOLTIP_T34CALLIOPE` | Sherman with T-34 Calliope | mechanic | yes | **implemented** | Calliope bundle is its own seat with limited travel (SW Sherman_T34 data); turret-rig.js:152-163. |
| 50 | XPack2 | `TOOLTIP_C47` | C-47 Cargo Plane | mechanic | yes | **implemented** | C47 carried spawns on Essen, Mimoyecques, Telemark: spawn-flags.js:145-185, hull-bodies.js:220; door Browning; parachute.js. |
| 51 | XPack2 | `TOOLTIP_LVT4` | LVT-4 Water Buffalo | mechanic | yes | **implemented** | LVT4 land drive plus c_ETShip water half amphibious.js:1-30; Browning seats (SW data). |
| 52 | XPack2 | `TOOLTIP_HD42` | XA42 Motorcycle | mechanic | yes | **implemented** | HD_XA42 sidecar HDBrowning seat (SW data, 8 levels); GroundVehicle wheeled-vehicle.js:85; sidecar wheel restored (PHY-24). |
| 53 | XPack2 | `TOOLTIP_R75` | R-75 | mechanic | yes | **implemented** | R75 sidecar MG42 seat (SW data, 8 levels); GroundVehicle wheeled-vehicle.js:85. |
| 54 | XPack2 | `TOOLTIP_SCHWIMMWAGEN` | Schwimmwagen | mechanic | yes | **implemented** | Schwimmwagen water engine and floaters amphibious.js:1-30; passenger MG42 (SW data). |
| 55 | XPack2 | `TOOLTIP_NATTER` | Natter Rocket Airplane | mechanic | partly | **partial** | Full thrust confirmed (throttle min=max=80; rail launch-rail.js:8). Retail Natter templates show no fuel word. Ours has no fuel or forced bail. |
| 56 | XPack2 | `TOOLTIP_WASSERFALL` | Wasserfall Surface to Air Missile | mechanic | yes | **partial** | Base aims and fires WasserfallRocket as a plain shell; nothing seats the firer in a vehicle round (round-launch.js, round-spawners.js:1-40). |
| 57 | XPack2 | `TOOLTIP_ROCKETPACK` | German Jet Pack | mechanic | yes | **implemented** | Jet-pack thrust and heat rocket-pack.js:1-30; fuel bar Recover/ShowRecover=3 soldier-hud.js:478-479. |
| 58 | XPack2 | `TOOLTIP_GOBLIN` | Goblin | advice | n/a | **implemented** | Goblin jet with guns (SW data, 4 levels); Aircraft aircraft.js:961. |
| 59 | XPack2 | `TOOLTIP_HELICOPTER` | HELICOPTER | mechanic | yes | **implemented** | Flettner helicopter: vectored rotor law aircraft.js:646-648, 1045; MG and rocket launcher (SW data). |
| 60 | XPack2 | `TOOLTIP_ROCKETPLATFORM` | ROCKET PLATFORM | mechanic | yes | **implemented** | RocketPlatform free yaw and 6-rocket magazine (SW data, Raid on Agheila); salvo law bomb-release.js:90-110. |
| 61 | XPack2 | `TOOLTIP_SASWILLY` | SAS WILLY | mechanic | yes | **implemented** | Raid on Agheila Willy variant with M1919A4 passenger seat (Willy.Raid_on_Agheila.report.json); gunfire.js:178. |
| 62 | XPack2 | `TOOLTIP_MUNITIONSPANZER` | MUNITIONS PANZER | mechanic | partly | **implemented** | Retail depot radius 20 m, not 10. Mobile spawn spawn-flags.js:145; hull depots level-load.js:299-310; mine launcher uses hand-mine projectile spec. |
| 63 | XPack2 | `TOOLTIP_M4A1` | M4A1 | mechanic | partly | **partial** | Retail depot 20 m. Spawn, resupply, MG built; mortar fixed 75 m/s, no alt-fire charge (hand-weapon.js:564 only); no-cooldown heat likely locks it (fire-state.js:69,131). |

### 6b. Our loading-screen field notes (196)

Titles only; the bodies are in `viewer-4x/ui/field-notes.js` in this order (general notes 1-154, then the map notes). `retail` grades the note's claim against the game, since many are player lore.

| # | Scope | Title | Kind | Retail | Ours | Evidence |
|---|---|---|---|---|---|---|
| 1 | Flags and tickets | Flags win wars. | mechanic | yes | **implemented** | Held points enable their spawn groups and add areaValue to the enemy's bleed. round-state.js:830, spawn-flags.js:373 |
| 2 | Flags and tickets | Hold the majority. | mechanic | partly | **implemented** | Bleed starts when the enemy's summed areaValue is over 99, not at "more than half the flags". round-state.js:87, :830 |
| 3 | Flags and tickets | A white flag isn't yours. | mechanic | yes | **implemented** | An owned point is lost to neutral (lostControl, team 0), then a separate get timer takes it. control-point-law.js:73-82 |
| 4 | Flags and tickets | Find the hidden defender. | mechanic | yes | **implemented** | A neutral point with both sides inside never moves; owner presence holds only where loseControlWhenEnemyClose 0 (26 of 367 flags). control-point-law.js:73-78 |
| 5 | Flags and tickets | Contest the position. | mechanic | partly | **implemented** | Only on points whose template sets disableIfEnemyInsideRadius / disableWhenLosingControl (SPAWN-22). control-point-law.js:88-93 |
| 6 | Flags and tickets | Read the red slash. | mechanic | partly | **implemented** | Fixed bases use their own baseflag_conp icon on the minimap (MMAP-4); a "red prohibition" look not confirmed. map-surfaces.js:280-290 |
| 7 | Flags and tickets | Defend the last flag. | mechanic | yes | **implemented** | A side with nothing to spawn on bleeds at the end-of-round rate (TKT-8). round-state.js:89, :797, :830 |
| 8 | Flags and tickets | Attack before time runs out. | mechanic | partly | **implemented** | Attackers bleed because defenders hold over 99 areaValue; stops when weight drops under 99, not always at first flag. round-state.js:38-42 |
| 9 | Flags and tickets | Watch the map. | advice | n/a | **n/a** | Follows from the capture law (an enemy must be in the radius). |
| 10 | Flags and tickets | Capture the equipment. | mechanic | partly | **implemented** | gotControl hands the point's pads the taker's team and setActive(1); first spawn follows pad delays. control-point-law.js:88-93, level-statics.js:782 |
| 11 | Flags and tickets | Choose your reinforcements. | mechanic | yes | **implemented** | Deploy screen picks a spawn group. deploy-screen.js, spawn-flags.js:373 |
| 12 | Flags and tickets | Reinforcements arrive in waves. | mechanic | yes | **partial** | Retail: 15 s wave grid after a 5 s delay. Ours: waves in LAN only (spawn-timer.js:45, net-room.js:20); bots flat 8 s (bot-referee.js:61) |
| 13 | Flags and tickets | Steal a new profession. | mechanic | yes | **implemented** | pickupKit drops your kit then takes theirs; G is c_PIDrop. kit-drops.js:56, kit-drops-page.js:20 |
| 14 | Flags and tickets | Read the grid. | mechanic | yes | **implemented** | Map art is lettered on a grid; readout in the minimap corner. map-surfaces.js:198-201 |
| 15 | Infantry | Get down. | mechanic | yes | **implemented** | setDevMod [stand, crouch, prone] scales deviation; prone also lowers the hit capsules. deviation.js:9-38, :78 |
| 16 | Infantry | Control your fire. | mechanic | yes | **implemented** | Each shot raises deviation, which decays between shots. deviation.js:4-45 |
| 17 | Infantry | Aim for the head. | mechanic | yes | **implemented** | Head capsule material 40 (K98 50 head / 20 chest / 10 limb). skeleton-hit.js:29, round-impact.js:28 |
| 18 | Infantry | Stay off the skyline. | advice | n/a | **n/a** | Tactics. |
| 19 | Infantry | Move between shots. | advice | n/a | **n/a** | Tactics (moving adds to the shooter's deviation, not the target's). |
| 20 | Infantry | Get closer before firing. | mechanic | yes | **implemented** | Pistols lose half from 20 to 40 m, SMGs half from 40 to 80 m; rifles and MGs keep full damage. projectile-damage.js:11-18 |
| 21 | Infantry | A pistol is still a weapon. | advice | n/a | **n/a** | Tactics. |
| 22 | Infantry | Look before you climb. | advice | n/a | **n/a** | Tactics. |
| 23 | Infantry | Control the throw. | mechanic | yes | **implemented** | Alt-fire held charges throw heat +0.03 per tick (GUN-19); fire throws full. throw-charge.js:1-40, hand-fire.js:520 |
| 24 | Infantry | Drop, don't throw. | mechanic | partly | **implemented** | No separate drop; a quick alt-fire tap throws at low heat, landing close. throw-charge.js:7-9 |
| 25 | Infantry | Get some air. | mechanic | partly | **implemented** | addRootSpeed (default 1) adds the thrower's velocity to the round (FA-23); jump helps only that way. round-launch.js:280-286 |
| 26 | Infantry | Clear the room. | advice | n/a | **n/a** | Tactics. |
| 27 | Infantry | Keep the scope up. | mechanic | unknown | **missing** | Retail unZoomBetweenFireTime 3 s unzooms after every shot; no held-fire exception read. Ours: fixed 0.5 s local scopeHold. hand-fire.js:656-667 |
| 28 | Infantry | The wire won't stop you. | mechanic | yes | **implemented** | Soldier walks through, slowed 0.4, 5 HP on touch then 5/s (OBS-4..6). obstacle.js:35, world-soldier-tick.js:165-172 |
| 29 | Infantry | Crouch and advance. | mechanic | yes | **implemented** | Crouched gait exists. local-player.js:846, soldier-locomotion.js |
| 30 | Infantry | Everyone can parachute. | mechanic | yes | **implemented** | Any BFSoldier falling faster than 8 m/s, 10 m above terrain, gets the chute. parachute.js:21-37 |
| 31 | Infantry | Walk, don't sprint. | mechanic | yes | **partial** | Retail LeftShift = c_PIWalk (slow gait). Ours: stamina mod (on by default) makes Shift run. local-player.js:24, :843, stamina.js:25 |
| 32 | Infantry | Fight from cover. | advice | n/a | **n/a** | Tactics. |
| 33 | Scouts and artillery | Eyes for the artillery. | mechanic | yes | **implemented** | magType 2 Binoculars place a scout marker (SPOT-1). spotter.js, map-spotter.js |
| 34 | Scouts and artillery | Mark the target. | mechanic | yes | **implemented** | Fire casts 10 km and places the marker 30 m above the eye (SPOT-2). spotter.js markerPose, map-spotter.js mark |
| 35 | Scouts and artillery | See through their eyes. | mechanic | yes | **implemented** | Alt-fire toggles marker view, artPos seats only (SPOT-6..8). spotter.js ScoutSelector.toggle |
| 36 | Scouts and artillery | A temporary advantage. | mechanic | no | **n/a** | BinocularsProjectile lives 120 s (not 60) on its own timer, not tied to the scout's life. Ours matches retail: spotter.js ScoutCameras |
| 37 | Scouts and artillery | One camera at a time. | mechanic | yes | **implemented** | One marker per weapon; re-mark removes the old after 0.2 s (SPOT-3). spotter.js ScoutCameras.place |
| 38 | Scouts and artillery | Choose your view. | mechanic | yes | **implemented** | Next/previous item (wheel) step the marker list (SPOT-9). spotter.js ScoutSelector.step, page-input.js |
| 39 | Scouts and artillery | Spot the battlefield. | advice | n/a | **n/a** | Tactics (marker always sits 30 m over the spotter's eye). |
| 40 | Scouts and artillery | Don't keep remarking. | mechanic | yes | **implemented** | A replaced marker leaves the list and ends a gunner's view on it (SPOT-12). spotter.js markerRemoved |
| 41 | Scouts and artillery | No line of sight required. | advice | n/a | **n/a** | Tactics. |
| 42 | Scouts and artillery | Lead the shells. | advice | n/a | **n/a** | Tactics. |
| 43 | Scouts and artillery | Call for fire. | mechanic | partly | **implemented** | Radio 13 "Artillery ready" is a voice call only; markers come from the scout. radio.js:45, command-wheel.js:69 |
| 44 | Scouts and artillery | Keep your distance. | advice | n/a | **n/a** | Tactics. |
| 45 | Scouts and artillery | The fleet has guns too. | mechanic | yes | **implemented** | artPos seats include PrinceOW, Yamato and the rear guns Fletcher_Back_Canons_PCO / HatsuzukiRearPCO. maps/_shared/vehicle-spotting.json, spotter.js artSeat |
| 46 | Medics and support | Keep the squad alive. | mechanic | yes | **implemented** | Medic pack heals in 10 m. hand-fire.js:415 |
| 47 | Medics and support | Heal yourself. | mechanic | yes | **implemented** | Self branch at selfHealFactor (lower). hand-fire.js:441-446 |
| 48 | Medics and support | The wounded come first. | mechanic | partly | **implemented** | Sweep runs then self branch in the same round; no priority, both healed each tick. hand-fire.js:425-446 |
| 49 | Medics and support | One kit, several soldiers. | mechanic | partly | **implemented** | Radius heal has no team gate: enemies in 10 m are healed too. hand-fire.js:425-438 |
| 50 | Medics and support | Read their condition. | mechanic | yes | **implemented** | Medic sees teammate [Name] (NN%) (HUD-21). nametags.js:131-146 |
| 51 | Medics and support | The medical cabinet. | mechanic | yes | **implemented** | mediclockerRepairpoint: setHealth 4 HP/s, workOnSoldiers, radius 2. supply.js |
| 52 | Medics and support | Medical supplies aren't restricted. | mechanic | yes | **implemented** | Vanilla lockers are team 0, which serves both sides (SUP-5/16). supply.js:36 |
| 53 | Medics and support | The Medic can fight. | advice | n/a | **n/a** | Tactics. |
| 54 | Medics and support | The kit recharges. | mechanic | yes | **partial** | Retail budget drains and regrows; ours never regrows, 1 per use. hand-fire.js:917 |
| 55 | Medics and support | Travel in an APC. | mechanic | yes | **implemented** | M3A1 depot heals 4 HP/s; seated men served by their own hull's depot (SUP-20). world-fields.js:75-91 |
| 56 | Engineers and explosives | The wrench fixes everything. | mechanic | yes | **implemented** | Wrench repairs nearest wounded armour of AI-rated classes. hand-fire.js:470 |
| 57 | Engineers and explosives | Defuse the danger. | mechanic | yes | **missing** | Retail: crouched wrench disarms mines/packs. Ours: no disarm in hand-fire.js useRepairPack |
| 58 | Engineers and explosives | Recycle the explosives. | mechanic | yes | **missing** | Retail returns the item if kit has room. Ours: no disarm/recover |
| 59 | Engineers and explosives | One mine is enough. | mechanic | yes | **implemented** | Mine splash 30 x damageMod 100 vs Tiger splash mat 50 = 3000 at centre, radius 4; Tiger 125 HP. projectile-damage.js:346 |
| 60 | Engineers and explosives | Infantry can pass. | mechanic | yes | **implemented** | Proximity fuse skips soldiers (PROX-2). proximity-fuse.js:100-109 |
| 61 | Engineers and explosives | Mine the bottleneck. | advice | n/a | **n/a** | Tactics. |
| 62 | Engineers and explosives | Hide beyond the crest. | advice | n/a | **n/a** | Tactics. |
| 63 | Engineers and explosives | Use natural camouflage. | advice | n/a | **n/a** | Tactics. |
| 64 | Engineers and explosives | Watch for friendly warnings. | mechanic | unknown | **implemented** | Retail ShowMineIcon setter not read. Ours: own rule, icon within 10 m of own side's mine. mine-warning.js |
| 65 | Engineers and explosives | Spacing matters. | advice | n/a | **n/a** | Tactics. |
| 66 | Engineers and explosives | Mine the exits. | advice | n/a | **n/a** | Tactics. |
| 67 | Engineers and explosives | The plunger comes last. | mechanic | yes | **implemented** | Alt-fire swaps pack/detonator, fire on detonator sets off packs. demolitions.js:22-44 |
| 68 | Engineers and explosives | The rear is vulnerable. | mechanic | no | **n/a** | Pack damage is splash measured to the hull origin, with no facing term. Ours matches retail: vehicle-hits.js:240 splashTargets |
| 69 | Engineers and explosives | Trap the objective. | advice | n/a | **n/a** | Tactics. |
| 70 | Engineers and explosives | Mines and TNT work together. | advice | n/a | **n/a** | Tactics. |
| 71 | Engineers and explosives | Nine in the field. | mechanic | yes | **missing** | Retail pool 2 x 4 + 1 = 9 rounds per weapon, wraps (FA-2). No pool cap found in 4x demolitions.js / round-launch.js |
| 72 | Engineers and explosives | The clock is ticking. | mechanic | yes | **implemented** | ExpPack TTL 240 s, landmine 360 s, hasOnTimeEffect 1 = they blow. projectile-damage.js:183 burstsAtEndOfLife |
| 73 | Engineers and explosives | Repair between attacks. | advice | n/a | **n/a** | Tactics. |
| 74 | Engineers and explosives | The Engineer has range. | advice | n/a | **n/a** | Tactics. |
| 75 | Engineers and explosives | A vehicle makes a delivery system. | mechanic | unknown | **missing** | Vanilla ExpPack is not isSticky; how a resting pack rides a moving hull is not read. Ours: only isSticky rounds follow a hull. projectile-flight.js:429-440 |
| 76 | Armor | Protect your rear. | mechanic | yes | **implemented** | Projectile layer col1: Tiger front plate mat 54, sides 53/51, rear 51; Sherman front 52, rear 50 (lower mat = more damage). round-impact.js:28, :104 |
| 77 | Armor | Hit them square. | mechanic | yes | **implemented** | Angle term sin(abs(cos) pi/2), tanks have angleMod 0. round-impact.js:31 |
| 78 | Armor | Aim below the turret. | mechanic | partly | **implemented** | Tiger and M10 turrets mostly mat 54, hulls mostly 51, but the hull front plate is also 54. round-impact.js:28; rounds hit col1 (hull-bodies.js:1678) |
| 79 | Armor | Watch the tracks. | mechanic | no | **n/a** | No track plate in Tiger/M10 col1; wheels are mat 37, which has no damageMod cell. Ours matches retail (same tables) |
| 80 | Armor | No secret fuel tank. | mechanic | yes | **implemented** | Tiger col1 rear is plain mat 51 like most of the hull; no separate fuel-tank part. round-impact.js:28 |
| 81 | Armor | Smoke tells a story. | mechanic | partly | **implemented** | Tiger: e_PanzDamage smoke under 50 HP, e_PanzFire under 12 (critical, burns 1.5 HP/s). effect-objects.js:161, vehicle-damage.js:128 |
| 82 | Armor | Two weapons, one tank. | mechanic | yes | **implemented** | Tiger/Sherman coax MG on c_PIAltFire (glb data). local-player.js:787 |
| 83 | Armor | Bullets won't stop a Tiger. | mechanic | yes | **implemented** | Rifle/MG materials have 0 damageMod vs tank groups 50-54. gunfire.js:141-148 |
| 84 | Armor | Light armor is different. | mechanic | yes | **implemented** | Hanomag/M3A1/Wespe/Priest have group 46/45 plates: MG42 x0.35, BAR x0.1. gunfire.js:141-148 |
| 85 | Armor | Get under the barrel. | mechanic | yes | **implemented** | Turret pitch clipped to setMinRotation/MaxRotation. turret-rig.js:382-404 |
| 86 | Armor | Hit the wall. | mechanic | no | **n/a** | No fragment system; splash is radius-only whatever wall it hits. Ours matches retail: projectile-damage.js:346 |
| 87 | Armor | Direct hits matter. | mechanic | yes | **implemented** | Tank HE splash has no damageMod cell vs ground armour (DMG-2). projectile-damage.js:346 |
| 88 | Armor | Flak against armor. | mechanic | yes | **implemented** | AA shell mat 228 has cells vs 50-54 (1.5 to 0.2). gunfire.js:141-148 |
| 89 | Armor | The repair platform. | mechanic | yes | **implemented** | repairpoint: 4 HP/s per vehicle type plus vehicle ammo type 0. supply.js:21-29 |
| 90 | Armor | Mobile ammunition. | mechanic | yes | **implemented** | Hanomag/M3A1 carry a 2nd depot: radius 20, own team, workOnVehicles 1, vehicle ammo (addAmmoType 0); no repair. Hull depots read from data: level-load.js:299-310 |
| 91 | Armor | Park beside the supplies. | mechanic | yes | **implemented** | AmmoboxVehicleSupplyDepot: radius 15, vehicle ammo type 0, workOnVehicles 1. supply.js, world-fields.js |
| 92 | Armor | Keep the tank moving. | advice | n/a | **n/a** | Tactics. |
| 93 | Armor | Drive with a wider view. | mechanic | yes | **implemented** | External chase camera on the camera key (C). chase-camera.js |
| 94 | Armor | Ignore the wire. | mechanic | yes | **implemented** | Vehicle meets wire with no response, no damage (OBS-3). wheeled-vehicle.js:912 |
| 95 | Armor | Deny the respawn. | mechanic | yes | **implemented** | Pad respawns only after its vehicle dies or is abandoned (SPAWN-13). vehicle-wrecks.js:1334 stepAbandoned |
| 96 | Armor | Finish the wreck. | mechanic | yes | **implemented** | Wreck frees the pad, which redraws its spawn delay. level-statics.js:1041, vehicle-wrecks.js:1302 |
| 97 | Aircraft | Use the nose camera. | mechanic | yes | **implemented** | F9-F12 are c_PICameraMode1..4; F9 again in cockpit goes to nose cam. seat-camera.js:185-200, page-input.js:468 |
| 98 | Aircraft | See the whole aircraft. | mechanic | yes | **implemented** | CVMChase/FrontChase law ported. chase-camera.js:9, seat-camera.js:209 |
| 99 | Aircraft | Landing isn't always necessary. | mechanic | yes | **implemented** | Depot reach is a 3-D sphere, no grounded gate for rearm (airfield pads ~20 m). supply.js:205-212; local mod adds landed-only repair supply.js:52 |
| 100 | Aircraft | Aim for the engines. | mechanic | unknown | **partial** | Damage keyed by struck face's material (SM-7); weaker engine faces unverified. Ours prices att/def materials: armour-damage.js:22 |
| 101 | Aircraft | Lead your target. | mechanic | yes | **implemented** | MG rounds are flying projectiles with muzzle speeds. ballistics.js:172, projectile-flight.js |
| 102 | Aircraft | Mind the gun spacing. | mechanic | yes | **implemented** | Each addFireArmsPosition fires from its own barrel offset. round-launch.js:311, gun-groups.js:71 |
| 103 | Aircraft | Rudder for precision. | advice | n/a | **n/a** | Rudder is c_PIYaw (A/D) in air map: controls-defaults.js:10 |
| 104 | Aircraft | Save the bombs. | advice | n/a | **n/a** | Rests on material damage tables, ported: armour-damage.js:22 |
| 105 | Aircraft | Bomb along the deck. | advice | n/a | **n/a** | Tactics. |
| 106 | Aircraft | Don't follow your bombs. | mechanic | yes | **partial** | Retail rounds meet firer's own hull (COL-24). Ours: splash hits own plane (vehicle-hits.js:451) but cast skips firer's hull (projectile-flight.js:317-326) |
| 107 | Aircraft | Use the rear gunner. | mechanic | yes | **implemented** | Stuka/SBD/B17 have gunner PCOs (StukaRearGunControl, SBD_PCO1, B17_PCO1/2) in models/*.report.json |
| 108 | Aircraft | Keep the gunner steady. | advice | n/a | **n/a** | Tactics. |
| 109 | Aircraft | Fly toward friendly flak. | advice | n/a | **n/a** | Tactics. |
| 110 | Aircraft | Stay unpredictable. | advice | n/a | **n/a** | Tactics. |
| 111 | Aircraft | The sky isn't equally safe. | advice | n/a | **n/a** | Tactics. |
| 112 | Aircraft | Eject before opening. | mechanic | yes | **implemented** | Free fall then chute on key (vy<-8, >10 m over terrain). parachute.js:20-45, 464-473 |
| 113 | Aircraft | An airborne pickup. | mechanic | yes | **implemented** | Entry finder is geometric (3 m), no speed/altitude gate (SEAT-26/32). vehicle-entry.js:114-122 |
| 114 | Aircraft | Torpedoes belong in water. | mechanic | yes | **implemented** | Aerial torpedo (SBD-T) enters water, floats to running depth, runs straight. torpedo-run.js:1-24, projectile-flight.js:528 |
| 115 | Aircraft | Don't turn with a Spitfire. | lore | n/a | **n/a** | Pilot folklore; no rule. |
| 116 | Naval | Lower the ramp. | mechanic | yes | **implemented** | LCVP/Daihatsu ramps are RotationalBundles on c_PIPitch. world-vehicle-tick.js:303, bot-plans.js:884-887 |
| 117 | Naval | Keep them protected. | advice | n/a | **n/a** | Tactics. |
| 118 | Naval | Bring the whole squad. | mechanic | yes | **implemented** | LCVP has 6 PCOs: driver, Lcvp_GunnerPCO, PassangerPCO3-6. models/Lcvp.report.json seats |
| 119 | Naval | Launch the boat. | mechanic | yes | **implemented** | Held spawner pins craft to ship; released when throttle >= 0.1. hull-bodies.js:805-836 |
| 120 | Naval | The silent approach. | mechanic | yes | **implemented** | Hull coasts under box drag after throttle cut. ship.js (box drag, SHIPLAW), amphibious.js:32 |
| 121 | Naval | Use both batteries. | mechanic | yes | **implemented** | Fletcher has root + Fletcher_Back_Canons_PCO + deck Browning seats. models/Fletcher.report.json |
| 122 | Naval | Switch during reload. | mechanic | unknown | **missing** | Retail reload counts in FireArms::handleUpdate (FA-21), likely holder-independent, unproven. Ours steps reload only for held seat: world-vehicle-tick.js:373,392 |
| 123 | Naval | Take care of the ship. | mechanic | yes | **implemented** | Wrench heals nearest damaged hull incl. ships. hand-fire.js:470-500 |
| 124 | Naval | Depth charges away. | mechanic | yes | **implemented** | Fletcher stern depth-charge racks fire; underwater proximity fuse vs mass>=50000. proximity-fuse.js:91, loaded-rounds.js:8 |
| 125 | Naval | Listen for sonar. | mechanic | yes | **implemented** | SONAR-1..7: sonarPos seat senses hulls at/below level within radius. sonar.js, map-sonar.js:1-31 |
| 126 | Naval | Stay near the surface. | mechanic | yes | **partial** | Dive is float trim on c_PIPitch (SHIP-7) built; no periscope view: soldier-hud.js:380-385 |
| 127 | Naval | Depth has a price. | mechanic | yes | **partial** | Oxygen drain and crush depth (PHY-3) built: vehicle-damage.js:290; no underwater visibility effect found |
| 128 | Naval | Torpedoes fire forward. | mechanic | yes | **partial** | Torpedo unsteered (torpedo-run.js:20-24), but submerged sub launch never meets water plane (world-collider.js:714-717): no TorpedoRun |
| 129 | Naval | Watch your depth. | mechanic | unknown | **partial** | Sub torpedo has floaters (Gato.glb parts), but TorpedoRun starts only on water entry from above: projectile-flight.js:528-540, world-collider.js:714 |
| 130 | Naval | Aim ahead of the ship. | advice | n/a | **n/a** | Tactics. |
| 131 | Naval | Get aboard. | mechanic | yes | **implemented** | Ships carry ladder objects (Fletcher 6). models/Fletcher.report.json ladders; ladder-climb.js |
| 132 | Naval | The fleet isn't yours. | mechanic | yes | **missing** | Retail: dontClearTeamOnExit on 12 ships + naval teamOnVehicle (SEAT-27). Ours: stamp code round-spawners.js:355 never fed; no scene.json has the word |
| 133 | Naval | But their aircraft are. | mechanic | yes | **implemented** | Empty hull is team 0, anyone may enter (SEAT-26/27). vehicle-instance.js:56 mayEnterHull |
| 134 | Naval | Watch the shallow water. | mechanic | partly | **implemented** | Hulls beach on the bed; permanence situational. ship.js:905 (#beachedTick) |
| 135 | Naval | The ship is a spawn point. | mechanic | yes | **implemented** | Deck soldier spawns ride their ship (vehicleSoldierSpawns). hull-bodies.js:582-588 |
| 136 | Veteran lore | Slide, don't fall. | mechanic | partly | **implemented** | Fall damage scales /cos(angle)/^3, so glancing slope landings cost less; stance not in formula (HP-14). fall-damage.js:10-20 |
| 137 | Veteran lore | Face the mountain. | mechanic | partly | **implemented** | Facing irrelevant; only impact-velocity angle to surface matters (HP-14). fall-damage.js:15 |
| 138 | Veteran lore | The parachute shortcut. | mechanic | yes | **implemented** | Free-fall/chute entered from any fall: vy<-8 and >10 m above terrain. parachute.js:31-45 |
| 139 | Veteran lore | Healing through walls. | mechanic | yes | **implemented** | Med pack is a pure distance sweep, no line-of-sight test. hand-fire.js:398-431 |
| 140 | Veteran lore | The tank trap. | mechanic | yes | **implemented** | Landmine 3 m proximity fuse needs heavier target moving >=2.5 m/s (PROX-4/8). proximity-fuse.js:85 |
| 141 | Veteran lore | Sabotage the runway. | mechanic | yes | **implemented** | Same mine fuse; plane rolling >=2.5 m/s within 3 m sets it off. proximity-fuse.js:85 |
| 142 | Veteran lore | The hidden passenger. | mechanic | yes | **implemented** | Man on a moving hull is carried in its frame; vehicles are collider statics owners. world-soldier-tick.js:25-69, projectile-flight.js:326 |
| 143 | Veteran lore | The ship-gun trick. | mechanic | unknown | **missing** | Same as 122; ours has no pass stepping unheld guns (world.js:167 WeakMap, world-vehicle-tick.js:373) |
| 144 | Veteran lore | The endless barrage. | mechanic | yes | **implemented** | Ammo box restocks grenades every 0.5 s cycle (3 m sphere). supply.js:21-33 |
| 145 | Veteran lore | The mine within a mine. | mechanic | partly | **partial** | Retail icon_mine HUD slot exists, setter unread. Ours: local rule, icon when within 10 m of own-side mine. mine-warning.js:1-25 |
| 146 | Veteran lore | Repair on the move. | mechanic | yes | **implemented** | useRepairPack has no stance/move gate. hand-fire.js:452-470 |
| 147 | Veteran lore | The airborne mechanic. | mechanic | yes | **partial** | Riding a hull + wrench work in principle; riding a flying wing untested. world-soldier-tick.js:59, hand-fire.js:470 |
| 148 | Veteran lore | The aircraft hitchhiker. | mechanic | yes | **implemented** | Same as 113: no speed gate on entry. vehicle-entry.js:114-122 |
| 149 | Veteran lore | The disappearing vehicle. | mechanic | yes | **implemented** | Spawner TimeToLive/Distance/damageWhenLost abandon clock (SPAWN-13). round-spawners.js:28, level-statics.js:825 |
| 150 | Veteran lore | The off-center cannon. | mechanic | yes | **implemented** | Round leaves from the barrel's FireArms position, not the eye. round-launch.js:311 |
| 151 | Veteran lore | Fire on reload. | mechanic | yes | **implemented** | Held trigger pulls each tick and fires the tick reload ends (FA-21/GUN-18). fire-state.js:242-247 |
| 152 | Veteran lore | Look out of the corner of your eye. | lore | n/a | **n/a** | Render artifact. Ours LOD cull uses radial distance (mesh-cull.js:13), so off-center trick likely absent. |
| 153 | Veteran lore | Even the radio has secrets. | mechanic | yes | **implemented** | Local shouts heard by all within 70 m incl. enemies; chat to own team. radio.js:18-24, 57-59 |
| 154 | Veteran lore | The underwater blind spot. | mechanic | yes | **implemented** | Gun elevation clamps (minRotation) leave a blind zone. turret-rig.js:84 |
| 155 | map:stalingrad | Control the city. | mechanic | yes | **implemented** | Bleed when enemy areaValue sum >99; Stalingrad city CPs 50 each. round-state.js:21-42, maps/stalingrad/scene.json |
| 156 | map:stalingrad | The back entrance. | advice | n/a | **implemented** | Stalingrad has 6 ladder_10m + 6 repport_ladder04 (scene.glb); ladder-climb.js |
| 157 | map:stalingrad | Look above the battlefield. | advice | n/a | **n/a** | Level geometry. |
| 158 | map:stalingrad | Shell the windows. | advice | n/a | **n/a** | Tactics. |
| 159 | map:stalingrad | Supplies below your feet. | mechanic | yes | **implemented** | Ammobox depot is a 3-m 3-D sphere, so reachable from below. supply.js:212; stalingrad scene.glb radius 3.0 |
| 160 | map:stalingrad | A gap in the wall. | advice | n/a | **n/a** | Level collision geometry. |
| 161 | map:berlin | Capture from cover. | mechanic | yes | **implemented** | Capture radius is 3-D (Berlin CPs 9-10 m). control-point-law.js:65, 194 |
| 162 | map:berlin | Stop the armored advance. | advice | n/a | **n/a** | Tactics. |
| 163 | map:berlin | Fight between the ruins. | advice | n/a | **n/a** | Tactics. |
| 164 | map:bocage | The windmill watches. | advice | n/a | **implemented** | Bocage has euwindmill_stone (+collision) in scene.glb. |
| 165 | map:bocage | Take the river. | advice | n/a | **n/a** | Swimming exists: swim.js. |
| 166 | map:bocage | Remember the barn. | advice | n/a | **implemented** | Stationary_mg42 at 759.6/43.4/-981.9, ~9 m up beside French_Barn at 749/34/-988 (bocage scene.json/glb). |
| 167 | map:market_garden | Under the bridge. | mechanic | yes | **implemented** | MG bridge CPs radius 50 m, 3-D test. control-point-law.js:65 |
| 168 | map:market_garden | Own the rooftops. | mechanic | yes | **implemented** | Same 50 m 3-D radius reaches rooftops. control-point-law.js:194 |
| 169 | map:market_garden | The church sees everything. | advice | n/a | **implemented** | eu_church + eu_churchInterior present in market_garden scene.glb. |
| 170 | map:market_garden | Check the walkways. | advice | n/a | **n/a** | Level geometry. |
| 171 | map:omaha_beach | The beach must fall. | mechanic | yes | **implemented** | Axis start at 100 areaValue (>99) so Allies bleed until a 50-pt CP falls. round-state.js:21-42; omaha scene.json |
| 172 | map:omaha_beach | A flag that cannot be taken. | mechanic | yes | **implemented** | the_beach onlyTakeableByTeam 2; second team inside freezes capture. control-point-law.js:110-117 |
| 173 | map:omaha_beach | The destroyer's second gun. | mechanic | yes | **implemented** | Fletcher_Back_Canons_PCO has artPos (SPOT-6). maps/_shared/vehicle-spotting.json; spotter.js |
| 174 | map:omaha_beach | Silence the bunkers. | advice | n/a | **n/a** | Tactics (spotting built: spotter.js). |
| 175 | map:wake | Take the water route. | advice | n/a | **implemented** | Wake: hatsuzuki carries Daihatsu landing craft (held spawner). hull-bodies.js:805 |
| 176 | map:wake | The guns turn inland. | mechanic | yes | **implemented** | Defgun seat has artPos/turret; 9 on Wake. vehicle-spotting.json; wake scene.json |
| 177 | map:wake | Hide mines beyond the rise. | advice | n/a | **n/a** | Tactics. |
| 178 | map:iwo_jima | The guns have inland targets. | mechanic | yes | **implemented** | Defgun (5 on Iwo) is an artPos seat. vehicle-spotting.json |
| 179 | map:iwo_jima | Watch the landing zones. | advice | n/a | **n/a** | Tactics. |
| 180 | map:iwo_jima | The beach is protected. | mechanic | yes | **implemented** | sandBase_Cpoint onlyTakeableByTeam 2. control-point-law.js:117; iwo_jima scene.json |
| 181 | map:kursk | Rocket artillery needs eyes. | mechanic | yes | **implemented** | Katyusha_PCO1 artPos; 2 at Kursk lumbermill. vehicle-spotting.json; spotter.js |
| 182 | map:kursk | The lumbermill matters. | advice | n/a | **n/a** | Tactics; Katyushas spawn at openbase_lumbermill_Cpoint (kursk scene.json). |
| 183 | map:kursk | Green hides danger. | advice | n/a | **n/a** | Tactics. |
| 184 | map:el_alamein | Parachute for armor. | mechanic | yes | **implemented** | Outpost pads pick the holder's template (SPAWN-2/12). level-statics.js:681; el_alamein outposts each spawn a tank |
| 185 | map:el_alamein | Mine the mountain pass. | advice | n/a | **n/a** | Tactics. |
| 186 | map:gazala | Capture without exposure. | mechanic | yes | **implemented** | Gazala CPs radius 50 m, 3-D test. control-point-law.js:65 |
| 187 | map:gazala | The mountain offers cover. | advice | n/a | **n/a** | Tactics. |
| 188 | map:gazala | The Gazala mystery pit. | lore | n/a | **n/a** | Community terrain-glitch report; Gazala heightmap near G1 not checked. |
| 189 | map:kharkov | The river is a route. | mechanic | yes | **implemented** | Kharkov CPs radius 50 m, 3-D test. control-point-law.js:65 |
| 190 | map:kharkov | Mine the grass. | advice | n/a | **n/a** | Tactics. |
| 191 | map:tobruk | Attack from behind. | advice | n/a | **n/a** | Tactics. |
| 192 | map:tobruk | An unexpected return. | mechanic | yes | **implemented** | Allies bleed only while Axis holds >99 (6x18=108), so retaking one flag stops it. round-state.js:21-42 |
| 193 | map:battleaxe | The guns can reach. | advice | n/a | **n/a** | Wespe spawns at controlpoint_axis_base (battleaxe scene.json). |
| 194 | map:battleaxe | Let them come to you. | advice | n/a | **n/a** | Tactics. |
| 195 | map:guadalcanal | Close the village roads. | advice | n/a | **n/a** | Tactics; Village CP openbase4_Cpoint exists. |
| 196 | map:guadalcanal | The fleet can be challenged. | advice | n/a | **n/a** | Priest/Wespe on Guadalcanal; ship damage via tables. |

## 7. Ledger rows to integrate

Not written into the ledger: the client reads above have no lnxded
re-reading yet, and the ledger index must be regenerated with a row.
Proposed:

- **GUN-?** A `magType 1` item regrows `int(reloadtime)` units per update
  while enabled (client `FireArms::handleUpdate` 0x7eec00, block 0x7ef456),
  and `Fire` spends `int(roundOfFire)` (0x7f04b8). Status: read (client).
- **SUP-?** `BFSoldier::handleMessage` calls `useMedPack` / `useRepairPack`
  only while the held pack holds more than `int(reloadtime)` (client
  0x7e3dba..0x7e3e37). Status: read (client).
- **SUP-?** `useRepairPack` disarms instead of repairing while the soldier
  crouches (HUD-4 stance 1). It removes the nearest qualifying mine or pack
  within its radius plus `disarmMinesDistance` and gives one round back to
  the matching item through `FireArms::reloadAmmo(1)` (client 0x7e2310,
  0x7f2760, 0x7d15c0). Status: read (client).
- **PARA-?** `OpenParachute` is 2.5 s by `set3pAnimationSpeed 0.40`, the
  soldier's `Lb_ParachuteOpen` 2.0 s; the canopy goes to `IdleParachute` on
  its own clip's end. Status: data.

The lexicon parser (scratch, not committed):

```python
import struct
def lexicon(path):
    d = open(path, "rb").read()
    rows, cols = struct.unpack_from("<II", d, 0)
    parts = d[8:].decode("utf-16le").split("\x00")
    return {parts[i * cols]: parts[i * cols + 1] for i in range(rows + 1)}
```

## 8. Built: the packs' budget (2026-11-27)

The owner: "start from the first and work your way down the list". Item 1 of
section 5, in the 4x tree (`tools/bf1942-models/viewer-4x`). Not published.

- **`pack-budget.js`** (new): the rules of section 2. `packWords` (a
  `magType 1` magazine: `regrow` and `gate` are `int(reloadtime)`, the
  holstered rate `30 x reloadtime`), `packStep`, `packCanUse` and
  `packSpend` (`int(roundOfFire)`, clamped).
- **`kit-ammo.js`**: an `AmmoEntry` for a pack carries its words and a
  clock. `KitAmmo.stepPacks(dt, held)` grows the held pack one unit an
  update and makes a holstered one owed, paid in whole units on its first
  held step, which is the raise.
- **`hand-fire.js`**: `footFire` steps the kit's packs every frame. The pack
  branch spends nothing on a round that reached nobody, `int(roundOfFire)`
  (10) on one that healed or repaired. At or under 1 unit it heals nothing and
  spends the last unit, as the pack's own `Fire` would.
- **`bot-referee.js`**: a bot's pack magazine gets the same words. It grows
  in `magazineTick`, is skipped by `magazineShot`, and is billed in
  `fireRound`'s heal branch. `applyHeal` now returns what it healed.
- **`soldier-hud.js`**: retail's two pack bars (types 4 and 6) bind
  `Ammo/PrimaryAmmo` over `Ammo/MaxPrimaryAmmo`; both are fed now, and the
  layout prints no number for either type.
- **`modern-hud.js`**: the new HUD shows a pack as its share ("51%"), the bar
  under it, and Ready, Recharging or Empty.

**Not changed:** the heal's cadence. It stays at the pack's `roundOfFire`, 10
a second (section 2: the trigger's fire message cadence is unread). At that
cadence an empty pack regrows 3 units between rounds, which clears the 1-unit
floor, so **the heal never slows when the pack is empty**. The bar runs down
in about 26 s of continuous healing and refills, but the healing rate is
unchanged. If retail heals on every 30 Hz update, as SUP-21's 0.05 to 0.07 s
heal spacing suggests, a full pack would heal three times as fast as ours and
an empty one would slow down. That needs the server lab's `medpack_status`
log to settle.

**Checked:**

- `tests/test_pack_budget.py` (6 cases over `tests/pack_budget_harness.mjs`):
  - 30 units a second held, capped at 1800;
  - 450 paid on the raise after 10 s holstered, 330 for the wrench;
  - the 1-unit floor, the spend of 10;
  - a full MedPack hits the floor after 25.6 s of continuous healing.
- The suites over the touched modules pass (504 tests), except
  `test_viewmodel_muzzle`'s fog-shader assertion, which none of this touches.
- In the page (`map.html?mod=bf1942&map=wake&shots&mute=1`, medic):
  - Hurt to 15 of 30 hit points and holding the pack: 1800, 1786, 1779,
    1772, 1765 as each 0.15 self-heal landed. It regrew after release.
  - Set to 100 and holstered for 3 s: raised at 103, and 179 a second later.
    Held regrowth alone gives about 12 in that second at the pane's 4 to 14
    fps, so the raise paid what was owed.
  - The new HUD read "51%" with its bar at 912 of 1800.
- **Not checked:** a bot medic in the page. This page had no bots; the bot
  path was only syntax-checked.

## 9. Built: the crouched wrench lifts mines and packs (2026-11-27)

Item 2 of section 5, the rules of section 3, in the 4x tree. Not published.

- **`hand-fire.js`**: `useRepairPack` takes `disarmMine` while the soldier's
  stance is `crouch`, and repairs nothing there.
  - `disarmMine` walks the live rounds of the `Landmine` and `ExpPack`
    weapons (`DISARMABLE`; the weapon named as `mine-warning.js` names it,
    hidden meshes included). It takes the nearest within its bounding radius
    plus `disarmRadius`, lifts it, and puts one round back in the kit item of
    that name if it has room.
  - The lift counts as a repair, so the wrench spends its 10 (section 8).
  - Prone and standing repair as before.
- **`projectile-flight.js`** `liftRound`, **`gunfire.js`** `liftProjectile`:
  a round off the world with no blast and no end effect (the projectile's
  reset). The plunger's count follows, since it counts live rounds.
- **`kit-loadout.js`**: the wrench carries `disarmRadius`, the holder's
  `disarmMinesDistance` (vanilla 2.0) when the manifest has it.

**Checked** in the page (engineer, Wake, `__keys` holding left Ctrl):

- Two mines laid (Landmine 4 to 2).
- Standing with the wrench: both stayed, and the wrench stayed at 3000.
- Crouched: one mine lifted per burst. The wrench went 3000 to 2996 (10
  spent, 6 regrown), and the Landmine came back to 3. The second mine, 1.83 m
  away, came up on the next crouched burst.

**Not done:**

- Bots never disarm. The engine's AI was not read for it.
- In a LAN room the lift is local; the room does not hear of it.
- The ExpPack path shares the code but was not tried in the page.

## 10. Built: nine mines or packs down per weapon (2026-11-27)

Item 3 of section 5, in the 4x tree. Not published. Ledger FA-2: the
`ExpPack` and `Landmine` each make a pool of `2 x magSize + 1` (nine) rounds
once, and `createProjectile` wraps, so the tenth placement takes the oldest
still lying out.

- **`round-launch.js`** `poolRound`: before a round of a weapon named
  `ExpPack` or `Landmine` joins the live list, the same firer's oldest of
  that weapon is lifted, unexploded (`liftProjectile`), while nine are out.
  It keys on the round group's `firer` and the weapon's name, so a re-raised
  item or a new rig still counts as one weapon. It holds for bots and remote
  players, since every live round passes through here.

**Checked** in the page (engineer, Wake, the pouch topped up with
`__setAmmo`): nine mines down, aged 3.0 to 16.7 s. The tenth went down and
the 16.7 s one was gone; nine stayed live.

**Open:** in retail the reused round is the same object, so its owner's
plunger and its mine-warning slot carry over. Here it is a removal plus a new
round, which looks the same.

## 11. Built: the submarine dives, breathes, shows its depth, and fires dived (2026-11-27)

Item 4 of section 5, in the 4x tree. Not published. Testing it showed the
problem was bigger than the checkers' read: **no submarine dived at all**. On
Guadalcanal the Gato sat at y 63.81 at 18 m/s with either arrow held.

**The dive (SHIP-7, ships research `VERDICT.md` 2.1).** `GatoFloater` and
`Sub7C_Floater` carry a `c_PIPitch` axis, 0 to 50, `maxSpeed 2`,
`acceleration 1`, and no `automaticReset`. In the engine that angle is a held
dive-depth setpoint in metres: the float law's `t = clamp(depth -
setpoint)`, and the boat settles at `setpoint + 0.5` m. The page had the
axis but:

- servoed it back to the surface on release, because `holdsAngle` took
  RotationalBundles only;
- never handed it to the float law: `float.angle` was always 0.

Fixed:

- **`vehicle-base.js`** `holdsAngle`: a `FloatingBundle`'s key axis
  integrates and holds, as a RotationalBundle's does.
- **`ship.js`** `floatSetpoint`: a floater's held angle, through `axisAngle`,
  as the law's `-setpoint` (the engine writes `node+0xa0 = -angle[1]`).
- **`ship-law.js`**: the float pass reads it. `Ship.bodyForces`, the beached
  path, does too.

**The crew's air.** The damage pass measured a driven hull's depth from the
body world's water part, which the ship law leaves unposed, so a driven
submarine's depth read 0 and retail's `submarineData` air and crush rules
(PHY-3) never ran.

- **`world-damage.js`**: a driven hull's depth is its drive's own
  `underWater()` (the keel, PHY-3's number). The sea under it comes from its
  `bedHeight`; a parked hull's from `seaUnder`.

**The depth meter.**

- **`vehicle-hud.js`** feeds retail's own `menu/InGame` variables:
  - `Submarine/ShowDepthHud`, for a hull whose `submarineData` suffocates
    its crew (Gato and Sub7C);
  - `Submarine/Depth`, `MaxDepth` (crush, 40 m), `PeriscopeDepth` (the depth
    the crew still breathes at, 19.5 m), `WaterDepth` and `Oxygen`.
- **`modern-hud.js`**, **`ui/hud-modern.js`**, **`ui/theme.css`**: the
  vehicle card shows Depth (metres, "air" while breathing, the sea under the
  hull) and Oxygen bars, red past crush depth or under 25 % air.
- The classic layout does not draw them. Retail's depth and oxygen panels
  (`panel_djup*`, `panel_syre*`, the depth numbers) sit behind fade and
  timeout action nodes in `menu/InGame` that `extract_hud_layout.py` does not
  flatten.

**A torpedo fired dived.** `cast` meets the sea plane from above only, so a
torpedo leaving a dived tube never started its `TorpedoRun` and fell as a
plain round. **`projectile-flight.js`**: a round whose first step is under
the surface starts its run there (`startTorpedo`, shared with the
water-entry path).

**Checked** in the page (Guadalcanal, the Gato, `__enterOwner`, W and the up
arrow through `__keys`):

- Surfaced: keel 6.8 m, sea 65 m, oxygen 1.0.
- 8 s on the dive key: she went to 9.1 m and held.
- More: down past 27 m at about 0.3 m/s. Oxygen held at 1.0 to 19.7 m, then
  ran 0.996, 0.987 ... 0.937 by 27 m.
- A torpedo fired at 23 m under left at y 40.7, started its run and rose to
  its running depth at the surface, at about 20 m/s.

**Not built:** the periscope view. Retail's overlay (`Submarine/ShowPeriscope`,
`periscope.tga`, its scale) is in `menu/InGame`, but what sets
`ShowPeriscope` was not read.

## 12. Built: warships and submarines keep their side (2026-11-27)

Item 5 of section 5. Not published. Ledger SEAT-27: a `teamOnVehicle`
spawner stamps its team on the hull it places, with nobody aboard, and nothing
clears it. A hull whose template says `dontClearTeamOnExit` keeps its last
crew's side when the last man leaves. Either way only that side boards it
(SEAT-26). In vanilla:

- `dontClearTeamOnExit 1`: Enterprise, Fletcher, Fletcher2, Gato, Hatsuzuki,
  Hatsuzuki2, PrinceOW, Shokaku, Sub7C, Yamato. None in XPack1 or XPack2.
- `teamOnVehicle 1`: the `ObjectSpawnTemplates.con` of 11 vanilla level
  archives.

The page had the stamp (`vehicle-instance.js` `stampTeam`, used by round
spawners only), but neither word reached it: `con.py` did not parse the
first, and the pad export did not write the second. So an empty enemy
destroyer, carrier or submarine was anyone's.

- **Exporter:**
  - `bf42/con.py` parses `dontClearTeamOnExit` (`ObjectTemplate`,
    physics extras).
  - `extract_map.py` `_object_spawn_report` writes `teamOnVehicle` and the
    vehicle template's `dontClearTeamOnExit` on each pad's `objectSpawns`
    row. `scene_layers.py` `layer_spawns` hands it the library.
  - So it is the `spawns` layer, and no re-bake of the hull nodes.
- **Data:** `patch_scene.py --layer spawns --mod bf1942 --all --out
  viewer-4x/maps`.
  - Battle of Britain, Coral Sea, Guadalcanal, Invasion of the Philippines,
    Iwo Jima, Midway, Omaha Beach and Wake changed. The other 12 levels came
    out unchanged.
  - Berlin's `scene.json` fails the tool's own round-trip check; that is
    pre-existing, and it was left alone.
  - The changed files differ from the backups only by the two new keys
    (checked on Guadalcanal, Midway and Omaha Beach).
- **Page:**
  - `level-statics.js` `stampPadHull`: each hull a pad stands up is stamped
    with the pad's team when its row says `teamOnVehicle`, else cleared, and
    is marked `keepsTeam` from `dontClearTeamOnExit`.
  - `vehicle-instance.js` `leave`: the last one out of a stamped or
    `keepsTeam` hull leaves it his side's.
  - `level-load.js` hands the statics the registry.

**Checked** on Guadalcanal as the US side:

- The empty Japanese Sub7C refused us.
- Our Gato took us.
- An empty Japanese Chi-ha (no stamp) still took us, so the refusal is the
  stamp.

**Publish note:** the eight `scene.json` files are mesh assets
(`publish-mesh-delta.py maps`), as well as part of the 4x deploy.

## 13. Built: the M4A1's mortar range on alt fire (2026-11-27)

Item 6 of section 5. Not published. Retail's tooltip: "The velocity of the
mortar shot can be controlled by holding down the alternate fire button for
varying lengths of time." The weapon is Raid on Agheila's own
`M4A1MortarFirearm` (`Objects/m4a1/Weapons.con` in the level archive):
`velocity 75`, `velocityDependentOnHeat 1`, `heatAddWhenFire 0.03`. That is
the grenade's charge law (GUN-14, GUN-19), and it runs in
`FireArms::handleUpdate`, so it applies to a seat's gun. It is the only
vehicle FireArms in the three packs that says it.

- **Exporter:** `bf42/assemble.py` writes `velocityDependentOnHeat` on a
  placed gun's `fireArms`, as `extract_viewmodel.py` already did for hand
  weapons. Without it the page read the 0.03 a shot as overheat that never
  cools (`fire-state.js` `hasHeat`) and would lock the mortar after about
  34 rounds.
- **Data:** a scratch re-bake of Raid on Agheila differs from the live
  `scene.glb` in far more than this word: 5986 nodes against 5806, and 882
  meshes against 855. The live bake (12 November) predates other exporter
  changes. So the live glb was patched with exactly the key the fixed
  exporter writes, on its one `M4A1MortarFirearm` node, and its `.gz` and
  `.br` rewritten (`optimise_mesh.py`). A full re-bake of the level is still
  owed, and it brings those other changes with it.
- **Page:** `world-vehicle-tick.js` `chargedShot`. For a seat gun with the
  word:
  - alt fire charges a `ThrowCharge` (0.03 a tick, to 1);
  - letting go fires one round at `velocity x heat`;
  - the fire button fires at the full velocity.

**Checked** in the page (Raid on Agheila, the M4A1's mortar seat,
`__setSeatFire`): a short alt-fire charge launched at 20.2 m/s, the fire
button at 75.0 m/s.

## 14. Built: retail's help pop-ups (2026-11-27)

Item 8 of section 5, in the 4x tree. Not published.

- **`extract_tooltips.py`** (new) writes `tooltips.json` into a mod's HUD
  pack:
  - `texts`: every `TOOLTIP_*` text with its heading, English, from the
    mod chain's lexicon. `/` line breaks become newlines; the picture labels
    and the on/off strings are left out.
  - `labels`: the on/off strings.
  - `vehicles`: template to tooltip, from each `PlayerControlObject`'s
    `setToolTipType TT<name>`, read from the chain's `Objects.rfa` and level
    archives, so Raid on Agheila's M4A1 and Munitionspanzer are in.
  - The enum is matched to its key by spelling; `TTATGun` maps to
    `ANTI_TANK_GUN` and `TTStationaryMG` to `STATMAG` (`ENUM_ALIASES`).
    Every type in the three packs matched.
  - Written: vanilla 37 texts and 139 hull templates, XPack1 43 and 158,
    XPack2 57 and 195. `extract_hud_mods.py` runs it as a pack step, and the
    two mod `pack.json` files list `tooltips.json`.
- **`help-tooltips.js`** (new), wired in `map.html`, styled in `map.css`:
  - One card at a time, right side, 9 s each, every text once a session.
  - The moments: the respawn screen opening; the first life (Enter Game,
    the Interface text); a life with a kit not yet seen; a seat in a hull
    with a tooltip; a depot serving him (the heal, repair and reload icons);
    a flag's icon.
  - What raises each one in retail, and when, was not read; this is the
    page's rule from the keys' names. Low tickets is not raised: its
    threshold is unknown.
- **`page-input.js`**: `c_PIToolTip`, T in every shipped control map,
  toggles them on and off. The card says "TOOLTIPS ARE ON/OFF" for a moment,
  and the choice is kept per viewer.

**Checked:**

- In the page (Wake): the class screen showed RESPAWN INTERFACE. Spawning
  queued Enter Game, Interface and the Assault kit's. Taking a Willy queued
  `TOOLTIP_SCOUTCAR` (`setToolTipType TTScoutCar`).
- In node: the queue shows each once and in order, never repeats, and the
  toggle clears it; `Willy_2` resolves to the Willy's.
- **Not checked:** the T key in the page. A synthetic keydown is refused
  without pointer lock, as the crouch key was in section 9.

**Publish note:** the three `tooltips.json` and two `pack.json` are mesh
assets.

## 15. Researched: the Natter has no fuel (2026-11-27)

Item 9 of section 5. Nothing to build. Retail's tooltip: "the limited fuel
supply and lack of landing gear means the pilot has to bail when the fuel runs
out". The data has no fuel:

- The hull (`Objects/Vehicles/Air/Natter/Objects.con`): 15 hit points,
  `criticalDamage 5`, `hpLostWhileCriticalDamage 1.5`. It is not critical
  from the start, so it does not burn down by itself.
- The engine (`Physics.con` `NatterEngine`): `c_ETPlane`, throttle on
  `c_PIThrottle` with `setAutomaticReset 1`. Nothing ends its thrust.
- The spawners (Peenemunde, Hellendoorn): `TimeToLive 120` with `Distance
  50` or 200. That is the abandoned-hull clock (SPAWN-13), which runs only
  with nobody aboard.
- No wheels, so a landing is a crash, and that is the "has to bail".

Ours flies it at full thrust with no wheels, as the data says (the 6a
checker's row T55). The tooltip text is the only source for a fuel limit.

## 16. Built: the bots come back in waves (2026-11-27)

Item 10 of section 5, in the 4x tree. Not published. Retail's server stands a
dead player up on the first boundary of its `serverSpawnTime` grid (15 s) at
least `serverSpawnDelay` (5 s) after his death. The LAN room already counted
that (`spawn-timer.js` `timeToSpawn`). The page's own bots used a flat 8 s.

- **`bot-referee.js`:**
  - `referee.matchClock` runs in `referee.tick`.
  - A death stamps `bot._diedAt`, in the damage path or, for a death no round
    brought, the first frame `respawnTick` sees it.
  - `respawnTick` holds the bot until `timeToSpawn` says his wave is due.
  - The first spawn keeps its stagger.
  - `env.spawnWaves === false` keeps the flat delay.
- So men who die seconds apart come back together, as in retail.

**Checked:**

- In node: down at 0.5 s, up at 15 s; down at 11 s (eligible at 16), up at
  30 s.
- The referee's suites pass (19 tests).
- **Not checked** in a page with bots.
- The headless sim (`sim/*.mjs`) imports the old `viewer/` referee and is
  unchanged.

**Not built, a question for the owner:** a single-player human still
respawns as soon as he presses DEPLOY. Making him wait for the wave, as a LAN
room does, changes the pace of a single-player game, so it is left to the
owner.

### Fixed: bots never came back on the page (2026-11-27)

The owner, after playing Stalingrad: "After maybe 1-2 min of gameplay everyone
kinda just stand around and doesn't move, some few shooting, but very little
movement".

- **The cause.** The waves above ran on a clock of their own,
  `referee.matchClock`, which only `referee.tick` advanced. The page never
  calls `tick`:
  - its AI worker reaches the referee through `bodyBefore`;
  - its split pass reaches it through `passBegin`.

  So on the page the clock stayed at 0, and a dead bot waited for a wave
  boundary that never came. Every death was permanent. Corpses fade after
  45 s, so within a minute or two the field had emptied, and the bots left
  standing had little to fight.
- **Why the checks missed it.** The headless runner, which this section's
  test used, goes through `tick`.
- **The fix.** The waves now run on `referee.clock`, which both ways into a
  pass advance once. `matchClock` is gone.
- **Checked:**
  - `tests/test_bot_respawn_waves.py` kills a bot on a synthetic match and
    drives each of `tick`, `bodyBefore` and `passBegin`. Each brings him back
    after 20 s (died 10.03 s, eligible 15.03, wave at 30).
  - `sim/ai-split-check.mjs --two`, the worker's protocol in one process, on
    Stalingrad with 16 a side for 180 s: 14 to 16 alive a side throughout.
- **Published** the same day (version `01c50029`); the four changed files match the live site by sha256.
- **Not checked live.** The browser pane was hidden, so the page did not run.
  Whether the bots still standing in the owner's screenshots also had a
  second cause is not settled.

## 17. The Wasserfall guided from its base (built separately)

Item 7 of section 5. Retail's launcher (`Wasserfall`,
`WasserfallFireArmsBundle`) fires `projectileTemplate WasserfallRocket`, which
is a `PlayerControlObject`: a flyable air vehicle with its own guns
(`WasserFallGuns`, alt fire, `DestroyVehicleWhenNoAmmo 1`) and
`destroyOnExit 1`. So the firer is put into the rocket and steers it until he
sets it off. How the server hands him the seat was not read, and the Linux
server binary the ledger's reads use is not on this machine. Ours fires it as
a plain round. It needs that read first, then a flyable round. It is a
separate piece of work.

Built since (2026-11-27): the read and the flyable rocket are in
[wasserfall-guided-rocket](../wasserfall-guided-rocket/README.md).

## 18. Corrected: the notes that were wrong for retail (2026-11-27)

The owner: "Yes, fix them". These are section 5's "notes that are wrong for
retail". Text only; nothing in the game changed. Published the same day
(version `08ba6e85`); the four changed files match the live site by sha256.

**`viewer-4x/ui/field-notes.js`, eight notes:**

| Note | Was | Now |
|---|---|---|
| N2 Hold the majority. | more than half the flags drains the enemy | the flags' summed weight over 99 does; on most maps nearly every flag |
| N8 Attack before time runs out. | attackers bleed until their first capture | they bleed until the defenders' weight is 99 or less, which can take more than one capture |
| N36 A temporary advantage. | 60 s, while the scout lives | 120 s, outlives the scout, one at a time |
| N49 One kit, several soldiers. | friendly soldiers in a small radius | everyone within 10 m, enemies too |
| N68, now "No soft rear." | packs hurt more at the rear | same damage on any side; the blast is measured to the vehicle's centre point |
| N79, now "Tracks are not a weak point." | Tiger and M10 tracks are weak | tracks and wheels take no damage |
| N86, now "Walls throw no fragments." | shells throw fragments off concrete | no fragments; the blast radius only |
| N90 Mobile ammunition. | APCs rearm tanks and artillery nearby | APCs and mobile spawns rearm their own side's vehicles within 20 m |

**Retail's own pop-ups.** `TOOLTIP_APC`, `TOOLTIP_MUNITIONSPANZER` and
`TOOLTIP_M4A1` say "within a 10 meter radius". The vehicle depot on the
Hanomag, the Munitionspanzer and the M4A1 is 20 m (`extras.supply.radius`
20.0 in each model). `extract_tooltips.py` `CORRECTIONS` now says 20.
- If retail's wording ever differs, the extraction stops rather than skip the
  correction.
- The three packs' `tooltips.json` were regenerated. Each changed only in
  those texts.
- Tested by `tests/test_extract_tooltips.py` (4 tests).

