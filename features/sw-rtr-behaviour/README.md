# Secret Weapons and Road to Rome: behaviour audit

Status: built 2026-10-11 on branch `claude/swrtr-behaviour-audit`. The owner
reported five defects in a replay of a SW + RtR round
(`replays/sw-rtr-user.ndjson`); this folder is the adversary pass over what
those two packs *do*, as opposed to how they look: each SW/RtR-specific
behaviour was enumerated, run through a node harness or the headless sim, and
either fixed with a test or proved faithful with the engine's own words. The
ledger rows are `SWB-1` to `SWB-11` in
[bf1942-engine-reference](../bf1942-engine-reference/ledger.md).

## What was wrong, and what is built

| Behaviour | Was | Now | Where |
|---|---|---|---|
| The SW jetpack trooper | walked: the `ActiveKitPart` was never read (SWB-1, SWB-2) | thrust, lift, heat, the fuel bar, the flight pose, the flame, the burst report, the fall damping (SWB-3) | `viewer/rocket-pack.js`, `rocket-flame.js`, `soldier.js` `#stepRocketPack`, `replay-bodies.js` `updateFlames` |
| The same trooper in a replay | an upright figure gliding | the rocketeering pose family, the flame while the pose says the pack burns, the report on the rising edge | `replay-bodies.js`, `replay-recording.js` |
| Knife and bayonet stab (RtR bayonets, SW commando and elite knives) | the right button toggled a zoom | a stab: the `altfire` viewmodel clip, the child FireArms' report (SWB-4) | `viewer/hand-alt-fire.js`, `hand-weapon.js`, `extract_viewmodel.py` `altfire` family |
| A mod's replay and bots drawing a vanilla vehicle | 404 on the mod's tree, no hull | the mod's tree first, vanilla's behind it, for models, weapons, cockpits, viewmodels | `viewer/pose-bases.js` `modelUrls`/`fetchFirst`, `replay-assets.js`, `arms-rig.js`, `vehicle-base.js` |
| Raid on Agheila's SAS `Willy` | the replay drew vanilla's jeep, the level bake the SAS one | a model of its own, `Willy.Raid_on_Agheila.glb`, and a pipeline step (`level_variants`) so a re-extract does not drop it (SWB-5) | `extract_level_variants.py`, `mod_pipeline.py` |
| The Natter (SW's rocket glider) at level load | flipped off its launch ramp by the terrain-only settle and destroyed unattributed at t = 2 s, every respawn, on Hellendoorn (SWB-7) | stays where the level put it | `viewer/vehicle-bodies.js` `standsOnAStatic`, `hull-bodies.js`, `level-terrain.js`, `static-index.js` `skipRoots` |
| Raid on Agheila's own vehicles (Greyhound, M4A1, MunitionsPanzer, Krupp, RocketPlatform, Flettner) | no hull in `collision-meshes.json`: the load settle threw each 11-62 m and on its side, destroyed unattributed at t = 10 s and every respawn | the extractor also reads each own level's own `Objects/` vehicles (SWB-8) | `extract_collision_meshes.py` |
| Essen's Allied bots at the start | all six at the world origin until the first respawn (the carried paratroop group was handed to them, down) | a flag with every carrier down is not handed (SWB-9) | `viewer/bot.js` `spawnBots` |
| A pad's other-side vehicle at load (Kharkov, Kursk: Katyusha beside Wespe) | the deck settle ran both in one world; a Katyusha ended on its side | settled apart, as the terrain settle does (SWB-10) | `viewer/hull-bodies.js` |
| A thrown commando or elite knife in a replay | `CommandoKnifeThrow.glb` 404: never drawn | named by its weapon and drawn by its trail bundle (SWB-11) | `viewer/replay-props.js` |

## The Flettner's rotors (2026-10-11, PHY-30)

Was an open item here ("the engine's law for an input-less `Engine` is
unread, so no spin is invented"). It is read, and built.

| | Was | Now |
|---|---|---|
| The rotor turned | never: the two rotor `Engine`s bind no input, so the rig exporter left them out and the page had nothing to turn | `revs * 20` degrees a tick (24, 2 rev/s) about the rotor's own Z, from the engine's own gearbox revs |
| The disc showed | when the pedal's `throttle > 0.5`, so a pilot at low collective flew with blades | from the sixth tick after a player boards, until he leaves or the hull goes critical (revs 1.2 from `T1` 1: the span `0/0/150` is pinned) |
| Empty or critical | blades (when the pedal was low) | blades, revs forced to 0, stopped |
| The 0.07 propellers' swap | at `throttle > 0.07` | at `|revs| > 0.07^2` (LOD-5) |

Files: `viewer/engine-spin.js`, `vehicle-base.js` (`advanceEngineLods`,
`applyRig`), `aircraft.js` (`engineRevsOf`, `presentKinematic`),
`vectored-engines.js` (`engineGeometry`), `bf42/con.py` `physics()`,
`patch_engine_limits.py`. Tests: `tests/test_flight.py`
(`test_an_engine_that_binds_no_input_turns_its_rotor_on_its_own_revs` and its
two neighbours, the real glb), `tests/test_con.py`,
`tests/test_patch_engine_limits.py`.

Checked on `sw-rtr-user.ndjson` in the page (headless, `?shots`): the
Flettner 2833 from 45 s to 166 s shows the disc with both rotors at revs 1.2
and the disc turning (the recorded engine's revs are 0.68 to 0.85, which the
pedal-keyed swap also showed, but nothing turned), the empty 3044 shows blades
at revs 0 until its pilot boards at 173 s, and 2833 is back to blades at 169 s
after the pilot leaves at 166.9 s. The other recordings under
`viewer/replays/` carry no helicopter.

Assets: `models/mods/xpack2/Flettner.glb`, `Flettner.Raid_on_Agheila.glb`,
`WasserfallRocket.glb` (+ `.gz`) and `maps/mods/xpack2/raid_on_agheila/scene.glb`
(+ `.gz`) carry the two new `extras.physics` words (`patch_engine_limits.py
--mod xpack2`; a fresh extract gives the same bytes). FH, FHSW and EoD have the
same shape in their Flettner, Fa 223, Ka-52 and PACV and are not in this
tree's extraction scope.

### Every propeller, the ships and the model browser (2026-10-11, second pass)

The rotor law is the tail of `PhysicsEngine::updatePhysics`, which every
engine runs, so the first pass's open items are closed the same way:

| | Was | Now |
|---|---|---|
| A plane's or helicopter's propeller | `advancePropeller`'s invented 720 to 2160 degrees/s on the pedal, swapped at `throttle > 0.07` | `revs*20` / `revs*400` degrees a tick from the gearbox revs the note reads (live: `integrate`; replay: the recorded `g` rows through `presentEngines`, SND-26), disc past `0.07^2` |
| A boarded plane, pedal at rest | blades turning at 720 degrees/s | revs 0, blades still (a recorded Spitfire's idle rows read 0.00 to 0.02); a blip of throttle and it is a disc |
| Mosquito and BF110 gear hatches (48 in the three trees) | swung about the prop shaft with the propeller | never turn: the tail reaches only the Engine's first LodObject |
| A ship's screws | the pedal's `state.throttle`, faster than the thrust | her gearbox's `revs` (`Ship.engineRevsOf`; a replay's `presentEngines`) |
| The model browser's Engine switch | baked `spin` clips and a bare swap; absent for a model with no clip, so the Flettner could not be run | the same law on the switch (`model-clips.js` `advanceLods`): the revs follow the throttle lever, or the pinned bound for an input-less Engine; the baked clip no longer plays for a model with engine pairs |
| Does a gunner's seat start the root's engines | open | no: PHY-31. `getInputId` against `getPcoId`; the viewer's `holder(rootId)` is that rule |

Files: `viewer/engine-spin.js` (the law and the pair helpers),
`vehicle-base.js` (`advanceEngineLods`, `presentEngines` hook), `aircraft.js`
(`presentEngines`), `ship.js`, `model-clips.js`, `model-crew.js`, `index.html`.
Tests: `tests/test_flight.py` (`test_a_bound_engines_propeller_turns_on_the_gearbox_revs`),
`tests/test_ship.py` (`ShipScrewTests`), `tests/test_model_clips.py`.

## Checked and faithful (no change)

- The kill feed prints raw template names, as the game does; the lexicon is a
  superset of what the SW/RtR templates need.
- Raid on Agheila ships only `Heightmap.raw` and `MaterialMap.raw`: no
  pathfinding data, so bots there use the generic grid. Nothing to extract.

## Open

- Raid on Agheila's `Centre_Base` sits on a stepped structure 7 m over the
  terrain with no path to it from the baked nav: mounted bots fail the route
  every tick (19 636 in 90 s). The level ships no pathfinding maps; the page's
  painted map is the stand-in, so what the retail bots did there is unknown.
- Kharkov's first Katyusha still rests 31 degrees off level on its pad (SWB-10).
- `test_extract_vehicle_sounds` `[XPack2]` fails in this worktree: the
  published `_shared/vehicle-sounds.json` was rewritten at 09:25 by another
  agent's re-extraction and differs from this branch's extractor on the
  `Sherman_T34` gun rows. Not touched by this branch.
- `vehicle-sounds.json` has no row for the level-own Greyhound, M4A1, Krupp,
  MunitionsPanzer and RocketPlatform by design (the level's `scene.json`
  carries them); not re-checked in play.
- The Wasserfall guided missile: documented gap
  (`features/flyable-vehicles/helicopters.md`).
- Browser verification of the replay of the recording and of play-mode
  jetpack and stab was prepared (`rprobe.cjs`, `steps1.json` in the session
  scratchpad) but not run: the shared Chromium lock was never free. Everything
  above is verified by node harnesses and the headless sim.
- HUD `Recover/ShowRecover` = 3 feeding the pack's fuel bar is read from the
  layout; no retail capture of it was compared (SWB-6 is `inferred`).

## Sample audit: the stab variants (2026-10-11)

`sounds/weapons.json` of xpack1 and xpack2 named `K98BayonetStabFireArm.1-.5.mp3`,
`No4BayonetStabFireArm.1-.5.mp3`, `CommandoKnifeStab.1-.2.mp3` and
`EliteKnifeStab.1-.2.mp3` (the `randomPlay` loads of the stab patch) that were
not on disk. The extractor wrote them; the install did not. A named run of
`extract_weapon_sounds.py` replaced `weapons.json` with only the named entries,
so the tree's manifest was merged by hand and only the base mp3 copied. A
named run now merges into the manifest already at `--out`, so
`--out <tree>/sounds <Name>...` is a safe narrow install, and
`tests/test_weapon_sounds_on_disk.py` fails when any sample a tree's manifest
names (vanilla, xpack1, xpack2) is missing. Files: xpack1
`K98BayonetStabFireArm.{1..5}.mp3`, `No4BayonetStabFireArm.{1..5}.mp3`; xpack2
`CommandoKnifeStab.{1,2}.mp3`, `EliteKnifeStab.{1,2}.mp3`, all under
`models/mods/<mod>/sounds/`.

## Assets the publisher sends

Relative to `tools/bf1942-models/viewer/`:

- `models/mods/xpack2/Willy.Raid_on_Agheila.glb` (+ `.gz`, `.report.json`),
  `Willy.wreck.Raid_on_Agheila.glb` (+ `.gz`, `.report.json`),
  `models/mods/xpack2/models.json`.
- `models/mods/xpack2/sounds/weapons.json` and the mp3s
  `GermanElite_RocketPack.mp3`, `GermanElite_RocketPack.r1.0.mp3`,
  `jetpack-idle.mp3`, `CommandoKnifeStab.mp3`, `EliteKnifeStab.mp3`.
- `models/mods/xpack1/sounds/weapons.json` and `K98BayonetStabFireArm.mp3`,
  `No4BayonetStabFireArm.mp3`, `SoMeWa2.mp3`.
- `maps/mods/xpack2/_shared/collision-meshes.json` (+16 meshes in the
  second pass, +26 in the first: the Raid on Agheila vehicles and Battle of
  Britain's Ju88A and radar towers; nothing existing changed),
  `maps/mods/xpack1/_shared/collision-meshes.json` (+16, Battle of Britain's),
  `maps/_shared/collision-meshes.json` (vanilla, +19: Battle of Britain's
  Ju88A, radar towers and factory, Liberation of Caen's Pak40 and raft). The
  recipe is unchanged (`extract_collision_meshes.py --mod <M> --out <shared>`).
- `maps/mods/xpack2/_shared/loadouts.json`, `_shared/effects.glb` (+ `.gz`),
  `effects.report.json`, `effects.sounds.json`.
- Eight viewmodel glbs carrying `altfire` clips (+ `.gz`, `.report.json`):
  xpack1 `{British,French,US}Soldier__No4Bayonet`,
  `{German,Italian}Soldier__K98Bayonet`; xpack2
  `BritishCommandoSoldier__CommandoKnife`,
  `BritishCommandoSoldier__EliteKnife`, `GermanEliteSoldier__EliteKnife`.

A re-extract of xpack2's `models.json` drops the Willy variant unless the
`level_variants` step runs after it (it is in the recipe, after `models`).

## The stab in the page (2026-10-12)

Found on FHSW's Battle of Foy with `2Us_AssaultGarand`, whose slot 1 is the
bayonet Garand `M1GarandBay`: the right button drew no thrust, and the left
emptied the clip in two clicks. The same two faults were in RtR's bayonets and
SW's knives since the stab landed the day before; the item above that says the
browser check "was prepared but not run" is why nobody saw them. What the
game's files say is ledger SWB-12.

- **The rifle fired the stab's barrels.** `gun-groups.js` `collectGroups`
  walked a FireArms' whole subtree for its muzzles, flashes and round, and a
  bayonet's stab is a FireArms under the rifle's. The rifle took the child's
  `addFireArmsPosition`s as its own and a pull fires every barrel (BOMB-1): six
  rounds a click on the Garand, two on RtR's K98. `traverseOwn` stops at a
  nested FireArms.
- **The thrust was started and faded out in the same frame.**
  `hand-fire.js` `stepAltFire` played `altfire`, and `updateViewmodelAnimation`
  ran `wantViewmodelClip` straight after, which knew the fire family, the
  reload, the bolt, the raise and the fidgets and answered `idle`. `altRunning`
  keeps the swing until its one-shot has run out, then the arms drop to loco;
  it is not the fire family, so a bolt rifle does not work its bolt after a
  stab.
- **The first stab was silent.** Its report goes through `playWorldShot`,
  which drops a round whose samples are not decoded yet (right for a bot's
  first shot). `playWorldShot.prime` decodes it as the weapon is raised.
- **The touch AIM button** held a zoom on these weapons; it now spends its
  press on the stab as the right mouse button does.

Checked in the page (`map.html?mod=fhsw&map=battle_of_foy&shots=1`, slot 1,
one headless Chromium): before, a left click took the magazine from 8 to 2 and
a right click left `idle` on the arms with no sample started; after, a left
click is one round (8 to 7), a right click plays `altfire`
(`1PBayonetStabCommonBay.baf`), starts one of `knf1..3`, sends five rounds out
of `BayonetM1Garand` and bills the magazine nothing.

The guards: `tests/test_gunfire_layers.py` (a child FireArms keeps its own
barrels, through the real `collectGroups`), `tests/test_viewmodel_anim.py`
(the swing is kept and released), and `audit_behaviour.mjs`, which now fails a
kit weapon collected with more barrels than its template declares
(`kit.barrels`) and presses the right button on every weapon with an
alternate fire (`kit.alt-fire`): its swing must own the arms, a round must
leave, and the magazine and the primary must not move.

Open: `setWeaponLink 3` on the bayonet rifles (the engine's use is unread;
the two Garands keep separate magazines here). The third-person body and the
bots do not stab. A prone stab plays the standing clip: the rigs bake no
`Ub_LieAltFire<W>` family.

## The jet pack's idle flames (viewer-4x, 2026-11-12)

The owner's screenshot showed two yellow flame cones under the pack while he
stood still, and he asked which key flies it.

- **The key:** Space, held (`c_PIAction`, the jump; SWB-1). The pack burns
  while the fuel bar lasts: about 0.44 s of a held Space (SWB-2). It cannot
  burn while crouched, prone, climbing or swimming.
- **The idle flames:** `soldier-dress.js` `dress()` hung the whole
  `GermanElite_RocketPack.kit.glb` on the wearer. That includes the part's
  baked effect emitters: two `Em_RocketPack_mesh` nodes, mesh
  `e_JetFire_m1`, additive. They are particle templates, but were drawn as
  geometry for every wearer, all the time.
  - Now every node of a worn part with `userData.effect` is hidden, as
    `gun-groups.js` hides a hull's.
  - The burning flame is `rocket-flame.js`'s `e_RocketPack`, played only
    while the pack burns.
- **Checked on Essen (5274), sixth class, chase view:**
  - Standing still: no flame.
  - Space held: burning, 3.15 m up in 0.35 s, with the flame and smoke
    effect under him.

## The jets' exhaust (viewer-4x, 2026-11-12)

The owner: "make every jet in secret weapons have like jet flames and smoke
behind them like I remember the original game, I'm sure it's there somewhere
right?"

- **Where retail has it:** the exhaust is not on the models. Each jet authors
  it as an armour effect at its full hit points, so it runs from spawn, and
  again at its lower tiers:

  | Jet | Max HP | Exhaust tiers |
  |---|---|---|
  | AW52 | 160 | `e_JetBeam` at 160, 125, 85 |
  | Ho 229 | 60 | `e_JetBeamho229` at 60, 40, 25 |
  | Goblin | 40 | `e_jetbeamgoblin` at 40, 30 |
  | Natter | 15 | `e_jetbeamgoblin` at 15, 7 |

  - Each bundle is mesh particles of `e_JetFire_m1`: two emitters for the
    AW52 and the Ho 229, one for the Goblin and the Natter.
  - Each emitter: `intensity 11` times `speed / intensityAtSpeed 10` (EMT-1),
    a 1 s life, size 1 to 0.5, and `alphaOverTime` 0 to 0.2.
  - There is no smoke at full health. The smoke comes with the damage tiers:
    `em_PlaneDamage` and `em_StukaDamage` from 40 HP on the Ho 229, for
    example.
- **What was wrong:** the page already played every tier (`vehicle-wrecks.js`
  `playTier`), but nothing showed.
  - `e_JetFire_m1.rs` is `transparent true`, `blendSrc sourceAlpha`,
    `blendDest one`, `alphaTestRef 0.7`.
  - The effect player cut it at 0.7 everywhere, and the particle's alpha
    never rises past 0.2, so every texel was dropped.
  - DL-12: within a transparent material's `alphaLodDistance` (100 m) its
    alpha reference is 0. The game blends the flame there, a fifth of it per
    particle, and the stacked particles glow.
- **The fix:** `effects.js` `#draw`. A mesh particle with an `alphaOverTime`
  ramp, on an additive material that carries an `.rs` alpha test, has its
  test set to 0 within 100 m of the camera, and to its own test past that.
  - A mesh with no ramp keeps its cut as before. That includes every muzzle
    flash's core.
  - It also changes the faded additive meshes in all three libraries: the
    bomb shockwaves (`shockwave_m1`), the water rings and bases, the SG44/AA
    and Flak P muzzle meshes, and the rocket pack's flame. Within 100 m these
    now blend out softly instead of vanishing at the test.
- **Found on the way, and fixed:** `static-settle.js` `markRideSurface`
  treated any hull standing tilted on a static as a plane on a launch ramp
  (features/sw-launch-rail).
  - Peenemunde's two Goblins sit 7 degrees nose up on a flat hangar floor.
    They were put on a "rail" along it, which held them to the floor (placed
    400 m up, the Goblin snapped back) and skipped their hangar collisions.
  - Now the floor must slope too. `rampSlope` takes the greatest rise over
    run between two resting points at least 0.5 m apart, which must exceed
    tan 4 degrees.
  - On Peenemunde only the two Natters get a ramp now.
- **Checked on 5274:**
  - Kbely, Ho 229 parked: a soft orange glow in both nozzles.
  - Ho 229 flown at 145 m/s, chase view: two orange flames behind the
    nozzles.
  - Peenemunde: all six jets run their exhaust tier at full HP (AW52, Ho 229,
    two Goblins, two Natters).
  - AW52 in flight: a glow in both nozzles, fainter against the day sky.
  - Goblin in flight: a glow at the tail.
  - Natter boarded: rides its ramp up at 15/15.
  - The spawn rate in flight could not be timed. The pane ran at 1.5 fps on
    Peenemunde.

### Still no flame in the owner's rounds, two more causes (2026-11-12)

The owner flew a Ho 229 on Kbely and a Natter on Peenemunde, with bots, and
saw no flame on either. Both causes are in how a damage tier is started,
not in how it is drawn:

- **Played before the library had loaded:**
  - A full-health tier is picked once, on the level's first tick.
  - `EffectPlayer.play` answers a bundle it does not have yet with a
    sound-only handle (`run: null`) and never tries again.
  - With 64 bots the first tick came before `effects.glb` had arrived, so
    the jets had a handle each and no run.
  - Without bots the library won the race, which is why the first check
    passed.
  - Fix: `vehicle-wrecks.js` `showDamageTier` keeps a tier picked with no
    library as `visual.pendingTier`, and `stepWrecks` plays it on its first
    step after the library is there.
- **Out of range at the start, dropped for good:**
  - `play` skipped any emitter farther than its `lodDistance` from the
    camera at the moment of the call. The jet beams have `lodDistance 500`.
  - Peenemunde's AW52 and Goblins stand 650 to 720 m from the spawn the
    deploy picked, so their exhaust never ran, even when flown.
  - Fix: `effects.js`. A looping emitter of a bundle hung on an object is
    kept when it starts far away, and `advance` holds it, neither stepping
    nor spawning, while the camera is past its `lodDistance`.
  - A far one-shot is still dropped, so it does not go off late when the
    player arrives. Unattached plays are unchanged.
- **Checked on 5274, 64 bots:**
  - Kbely: both Ho 229s run their exhaust. One flown in chase view shows two
    orange flames behind the nozzles.
  - Peenemunde: all six jets hold a run.
  - Walking up to the AW52, 650 m from spawn, its nozzles start spawning (18
    particles within 15 m).
  - Natter_1 boarded: off its ramp at 15/15, flying out over the sea with a
    flame at its tail.
  - Natter (the first one), boarded and left with nobody on the stick:
    launched and flew 318 m, then hit the ground at about 12 s, as an
    unflown plane does.

### Engine off, jet smoke, and the rifle grenade's reach (2026-11-12)

The owner: "check if a jet plane is off, it shouldnt show the flame like this.
Check all jets for this bug. Also I think we can add a smoke for jets even if
it wasn't in the original game, it's ok. Maybe take the smoke effect you get
from bazookas? Also the grenade launcher on the rifle ... can you make this
grenade go double the distance? It's too weak atm"

- **The engine gate (house rule):**
  - Retail burns the beam on every jet from spawn, empty or not.
  - Now it burns only while someone holds the jet's root seat
    (`page.vehicles.driverOf`). This covers every SW jet: all their exhaust
    tiers are `e_JetBeam*`, matched by `vehicle-wrecks.js` `JET_EXHAUST`.
  - `playTier` hands the effect player `attach.active`. `effects.js`
    `advance` holds an attached run's looping emitters while it answers no,
    and what they already put out burns down on its own 1 s life.
- **Jet smoke (owner's request, not retail):**
  - It is the bazooka's streaked smoke trail (`smoke-ribbon.js`), as a
    second set, `JET_SMOKE`: lighter (alpha 0.38), wider (to 5 m) and
    longer, with a point every 1.5 m and a 4 s life.
  - One trail per nozzle, which is an empty node at each emitter of the jet's
    beam bundle.
  - Started when the engine starts and ended when it stops, the jet dies or
    its tier changes.
  - A trail follows its nozzle every frame (`start(at, { follow })`).
  - A jump of more than 100 m in one frame (a teleport or a respawn) drops
    the trail's old points rather than drawing across the gap.
  - Points are laid only as the jet moves, so a jet standing with its engine
    on lays none.
  - `?jetsmoke=0` takes it away.
- **The rifle grenade:**
  - `K98RifleGrenade` is the German Elite engineer's slot 4, on Kbely, Essen,
    Hellendoorn, Eagle's Nest and Raid on Agheila.
  - Its round leaves at `velocity 32` and bursts when its
    `timeToLive 1.5` runs out (`hasOnTimeEffect`).
  - Measured on Kbely's runway at 20 degrees up, retail's round burst after
    1.47 s, 44.0 m out and 2.6 m off the ground. That is the drag-free
    distance, so the round has no drag here, and the arc scales exactly:
    speed and life both times k make every point of it k squared as far.
  - `weapon-tuning.js` multiplies both by the square root of two, for the
    player's `K98RifleGrenade` and the bots' `K98RifleGrenadeAI`. It does
    this to the glb JSON as it is read: a GLTFLoader plugin registered by
    `shareTextures`, and `botWeaponData`'s own JSON read.
  - Measured the same way: 45.3 m/s, life 2.12 s, burst 89.1 m out and
    2.6 m off the ground. That is 2.02 times retail's distance.
  - `?weapontune=0` restores retail.
  - The first measurements fired along the line where Kbely's two Ho 229s
    and hangars stand. Those shots were stopped by them, so they were redone
    toward -x on open runway.
- **Checked on 5274 (no bots):**
  - Peenemunde: six exhaust runs and no particles while every jet is empty.
  - Ho 229 boarded and flown: its run is active and two smoke trails stream
    behind it.
  - Kbely: entering a Ho 229 activates its run and two smoke trails, and the
    other Ho 229 stays dark. Getting out stops both, with 0 trails left.
  - The pane ran at 2 fps throughout. The beam's 0.1 s looping clock spawns
    little at that rate, so the flame's look was judged from the earlier
    60 fps screenshots.
