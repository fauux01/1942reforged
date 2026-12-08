# The owner's play-test fixes, 2026-11-22

The owner's list, after a week on another account, in `viewer-4x`.

## 1. A tank's turret swung to the front when the last bot got out

When the last crewman left, the hull was parked (`vehicle-instance.js` `#park`), and the drive posed every rigged part from its own surfaces (`applyRig`). A bot aims through the seat's `TurretRig`, which the drive's surfaces never hold, so the turret snapped to rest. A human's aim reaches the surfaces, which is why it held for him.

- `#park` keeps every turret rig's nodes where they stand across `applyRig`.
- A new crew's rig used to start at angle 0 and swung the turret to the front on entry, whoever got in. `TurretRig` now takes up the angle the turret stands at (`TurretAxis.takeUpPose`):
  - It reads the node against its authored rest, about its own axis only.
  - A node another axis has also turned starts at rest, as before.
  - A respawned hull's parts are back at rest, so it starts at 0.

**Checked** on El Alamein's Sherman with the yaw at 60:
- A bot leaving last: -60 held.
- A bot getting back in: -60.
- The human getting in as driver: the rig read 60 and 5 (pitch clipped from 6), and -60 held when he got out.

## 2. The tank's turret dial without its circle

The modern HUD's turret card drew retail's round plate behind the hull and barrel, which never sat centred in it. The plate is hidden (`ui/theme.css` `.hm-dial-plate`).

## 3. The C-47: bots that would not fly it, passengers who never jumped, the wing that killed you

**Bots in it did nothing.** The AI worker threw on a mount it had no seat for, and never answered again, so every bot on the map stood still.
- Each pass replays the events that went ahead of it first, then the seats. A bot that spawned straight into a seat (Telemark's C-47 is a spawn point) mounted on null.
- `ai-brain.js` `replayEvents`: a mount with no seat yet waits for the pass's mounts, with that bot's later events.
- `map.html`: a pass that fails is over (`s.pending` cleared), so one bad pass can no longer stop the bots for the round.
- With the AI on the page, a bot took the C-47 and flew it to the Axis base at about 90 m.

**Passengers who never jumped.** `bot-mount.js` kept every flying rider aboard ("the viewer's soldier has no parachute"). It has one now:
- A rider of a gunless seat jumps over his order's point or area (`PARA_DROP`: within 200 m of the point, at least 40 m up).
- Any rider jumps from a plane with nobody at the stick, or under a quarter of its hit points.
- `bot-referee.js` `leaveVehicle` bails him out of a flying plane with its speed and through its airframe (`Soldier.bailOut`). Before, he was stood on whatever `spawn`'s floor probe found under the door: the plane.
- A bot in free fall opens his chute after 1.2 s (`world-soldier-tick.js`, players marked `bot`).

**The wing.** Two things killed a man leaving a plane:
- The run-over law (`runOverTick`), which takes aircraft since 2026-11-13, ran over every man still inside the box of the plane he had just left: every paratrooper out of a piloted C-47 died at the door. A hull's run-over now skips a man passing through it.
- The pass-through lasted 1.5 s. A pilotless plane that slows and sinks with the man outlasts that, and the C-47's door stands him 3 m off the fuselage, inside the wing. It is 5 s now (`bail-out.js`, shared by the player's bail and the bots').

**Checked** on Telemark: the human flew the C-47 at 260 m towards the Axis base with two bots in the passenger seats.
- They jumped over the objective with their hit points whole, opened their chutes 1.2 s later, and came down.
- The same with the AI in the worker, with no worker errors.

## 4. The ambient occlusion over the sea

The water draws without depth, so the occlusion read the seabed's depth under it and laid that over the water's picture. `post-fx.js` `GFX_AO`: a point below the sea's level, seen from above it, takes neither the occlusion nor a blast's shadow, faded over the last 0.6 m. The page hands it the level (`postFx.waterLevel`).

**Checked** on Omaha's shoreline: 4,722 pixels of sea were brighter with the fix (5.4 levels on average). Two frames with it were identical.

## 5. White wakes behind boats

`boat-wakes.js` (new). Retail has no wake effect (its library has a raft's and the sinkings).

- One flat strip on the sea behind each moving ship-kind hull's stern: up to 40 points, one every 2.5 m, two vertices each, living 9 s.
- The CPU adds a point and moves the strip's head (two vertices) each frame.
- The spread, the fade and the foam (a hash noise fixed to the water) are the shader's.
- One draw a moving hull, no texture.
- The fog chunks are three's, so the lighting's fog and sun shadow reach it like the sea.
- `?wakes=0` turns it off. `__boatWakeConfig` holds the numbers.
- The stern is the drawn hull's box: not its hidden LOD rungs or effect points (an LCVP's `Em_WaterBackSmallFoam` stands 11 m behind it).

**Checked** on Omaha with the owner's LCVP and the bots' boats: trails laid from 5.9 m behind the stern back 110 m. Not checked by eye at the final tuning: the pane's views kept the boats behind the ship.

## 6. Landing craft full of men

**The cost.** On Omaha a seated bot's body ran its arm IK and a whole-rig matrix pass twice a frame: in `step`, then again in `repin` after the hulls moved. That was 11 % of the frame with the boats full.
- `step` no longer pins the arms; `repin`, which every drawn seat gets that frame, does.
- Past 50 m from the camera (`SEAT_IK_RANGE`), `repin` only moves the body onto its seat, and the seat clip's own grip stands.
- Measured: `place` 10.7 % to 2.2 % of the frame, `syncSeated` 6.7 % to 2.4 %.
- `engine-audio.js` `#ramp` asks the target it set before reading the AudioParam's value (2 % of a frame there).

**Deaths in a vehicle (the owner: "you kinda just slump over").**
- A man shot in his seat already slumped (`dieInVehicle`), but every hit still threw gore. `gore.js` `wound` now throws nothing for a seated man.
- A hull's destruction unseated its crew and then killed them on foot: ragdolls, severed limbs and blood over the water. The referee now marks that death `inHull`, and `bot-visuals.js` `killBot` leaves no body: the crew goes with the wreck.
- Checked: a full LCVP destroyed on Omaha killed all six, with no corpse and no gore.

**Not settled.** The 10 to 15 fps the owner saw shooting at full boats could not be measured here. The hidden test pane slows down several times over once it idles between frames, and a burst at a full boat cost 1.5 ms a frame, with one 171 ms frame on the first hits.

## 7. The heal, repair and reload icons while it happens

The owner, with `icon_heal`, `icon_repair` and `icon_reload` from the game's files:
- heal while a medic heals you or a medic box does;
- repair while an engineer fixes your vehicle, or it stands on a repair station, the planes on carriers and airfields too;
- reload while a station resupplies your vehicle's ammo, the planes too.

Retail's layout has the three slots (`hud-layout.json`): `ShowHealIcon` at (720, 302), `ShowRepairIcon` at (720, 372), `ShowReloadIcon` at (720, 442). The page set the heal and reload ones only near a depot, on foot (`soldier-view.js`), and the repair one never.

`supply-icons.js` (new), ticked once a frame after the mine warning, sets them from what happens:
- **Heal:** the player's soldier's hit points rose on the same Armor (a medic's pack, a medic box, a depot), or a depot's cycle healed him on foot.
- **Repair:** the hull he sits in gained hit points (an engineer's pack, a repair station, an airfield's or a carrier's depot), or a depot's cycle repaired it.
- **Reload:** a depot's cycle gave him or his hull ammo (the world's `supplyResult.gaveAmmo`).
- Each holds 1 s past the last one, so the depots' 0.5 s cycle reads as one steady icon.
- A respawn (a new Armor) or a change of vehicle only starts the count.
- Retail's own on-foot proximity icons are kept.
- The retail HUD and the modern HUD both draw the variables.
- `?supplyicons=0` turns it off. `__supplyIcons()` reads the state.

**Checked on El Alamein:**

| Case | Result |
|---|---|
| A heal on foot | Heal icon (seen on the screen), gone 1.5 s later |
| A Sherman damaged to 60 % and given 5 hit points | Repair icon |
| The Sherman on the ground-vehicle station at (1684, -736) | 4 hit points every 0.5 s, repair and reload icons up |
| A Spitfire on the airfield's depot at (1503, -806) | 72 to 92 hit points in 3 s, repair and reload icons (seen on the screen) |

## Published

Version bc752ac9 on 1942reforged.com (2026-11-22, the owner: "Yes, publish"), with sections 1 to 7. 18 files uploaded; the 18 changed code files read back from the live site byte for byte.

## 8. Island levels: open sea past the edge, not the island again

The owner: "can you make exceptions of these maps and not have the terrain repeat on all corners? it looks weird to see Midway island copied in every direction" (Wake, Midway, Iwo Jima, Guadalcanal, "and maybe some other").

The engine repeats every level's terrain past the heightmap's edge, and the collider wraps with it (TERR-6, `features/terrain-edge-wrap`). The page keeps that on land levels. On an island level it now draws open sea out there, and the ground it meets there is the border's sea floor, so a plane flying out does not hit an island it cannot see.

**Which levels:** decided from the level's own data, not a list. A level whose heightmap border lies all but wholly under the sea (99 % of its border samples more than 0.5 m under `waterLevel`) is an island (`heightfield.js` `markIsland`).

| Border under the sea | Levels |
|---|---|
| 100 % | Wake, Midway, Iwo Jima, Guadalcanal, Coral Sea, Invasion of the Philippines, Baytown (Road to Rome) |
| 93 % (next highest) | Tobruk |
| 88 % | Berlin |

**What changes:**
- `heightfield.js`: `clampOutside` clamps a point past the edge to the border's samples instead of wrapping. The AI worker's copy carries the flag, since its own properties are packed whole.
- `level-terrain.js` `buildCollider` marks the level.
- `level-edge.js` `setup` builds no copies for an island.

**Not changed:** the LAN room server and the headless runner build their own heightfield and still wrap. Multiplayer is off on the public site.

**Checked:**
- Midway: flagged, no terrain copies; the sea floor past the edge read the border's depth at 600 m and 1,450 m out; from the sea outside the map, the water runs on to the horizon.
- El Alamein: not flagged, its 8 copies built as before.

## 9. Four more fighter gunsights

The owner sent reflector-sight reticles for the Yak-9, the P-51, the F4U and the Zero (256 px), to fit "like we added realistic gunsights bf 109 and spitfire".

Each is a row in `REFLECTOR_SIGHTS` (`reflector-sight.js`), on the same system as the Bf 109 and Spitfire: the reticle is drawn on the cockpit's own sight glass, the retail crosshair pane found by its texture, and the guns converge at 300 m.

| Plane | Hull match | Retail pane texture | Reticle |
|---|---|---|---|
| Yak-9 | `/yak9/i` | `yak9_crosshair` | `maps/_shared/hud/optics/yak9_sight_reticle.png` |
| P-51 | `/mustang/i` | `must_sikte` | `p51_sight_reticle.png` |
| F4U | `/corsair/i` | `sbd-6_crosshair` | `f4u_sight_reticle.png` |
| Zero | `/zero/i` | `ju87_1p_crosshair` | `zero_sight_reticle.png` |

The hull pattern is not anchored: the first-person cockpit's nodes are named `1P_Yak9` and so on.

`TUNED` rows put the head on the sight's axis (it moved 4 to 22 mm) and scale each reticle so its ring is about 1.1 degrees across, as on the Bf 109: Yak-9 1.35, P-51 0.7, F4U 1, Zero 1.65. `?sighttune=1` opens the tuner.

**Checked:** each sight fitted in its cockpit (`__reflectorSight()`): the Corsair and the Zero on Midway, the Yak-9 on Kursk, the Mustang on Bocage. The Mustang's ring and pip were also checked on the screen.

## 10. Health and sprint icons

The owner sent `health.svg` (a cross) and `sprint.svg` (a double arrow) to sit by the modern HUD's health and sprint bars, "instead of them just being lines".

- `ui/hud-modern.js`: both SVGs inlined with their own paths and view boxes. Each bar is now a `.hm-vital` row, with the icon in front.
- `ui/theme.css`: the cross is the HUD's accent green, and turns red at low health. The arrows are the HUD's text colour, and turn red while winded. The sprint row still shows only while stamina is not full.

**Checked on El Alamein:** the cross by the health bar on spawn. The arrows appeared after a sprint and hid again once stamina refilled. Both seen on the screen.

## Published (2)

Version f0c8ee7c on 1942reforged.com (2026-11-22, the owner: "Yes, publish"), with sections 8 to 10. 11 files uploaded (the island change's four modules, the reflector sights, the HUD markup and theme, and the four reticles). All 11 read back from the live site byte for byte.

## 11. The owner's sight sizes, and breath back in a seat

**Sight sizes.** The owner tuned the four new sights in `?sighttune=1` and sent the rows. `TUNED` in `reflector-sight.js` now has: Yak-9 2.5, P-51 1.01, F4U 1.58, Zero 2.5 (all `headOnAxis`, no offsets).

**Stamina in a vehicle.** The owner: "sprint should replenish when inside a vehicle normally, right now it's on pause until you exit the vehicle". The stamina's `update` ran only in the on-foot branch of `sampleInput` (`local-player.js`). A seat takes that branch's place, and `onFoot` stays set while he rides, so the value stood still until he got out. A seated player now gets his breath back at the standing-still rate (`regenStill`, 14 a second).

New test hook under `?shots`: `__stamina()` returns the local player's stamina.

**Checked on El Alamein:** sprinted to 80, got into the Sherman: 82 after a frame, 96 after a second, full by 1.5 s.

## Published (3)

Version 16e282f5 on 1942reforged.com (2026-11-22, the owner: "Yes, publish"), with section 11 and the match bonus (`features/match-bonus`). 10 files uploaded, all read back from the live site byte for byte.

## 12. The medic's bag stays in his hands

The owner: "There's something wrong with the medic bag when you hold down the lmb to heal people or yourself. The bag disappears out of frame at the bottom."

The held pack played its fire clip, `1PFireMedPack`. That clip swings the arms and the bag's grip about 0.3 m down and back, below this camera's frame (the idle pose already sits at the bottom edge). A held trigger kept it there. In `hand-fire.js` the medic pack now plays its report (the `Medkit` loop) and heals without the clip, so the bag stays as it is held. The engineer's pack is unchanged.

**Checked:** with the trigger held, the bag stayed in view and he healed himself from 20 to 21.5 in a second.

## 13. The depot's sound for every give

The owner: "if there is not a medic use sound, please add it, same with repair sound and rearm sound, I remember there being a looping sound effect for all 3."

- **Medic and engineer packs:** both already had their own loops (`Medkit`, 1.5 s, and `repair`, 2 s, each the `.ssc`'s `fireLoop`). They follow the trigger. The page fetches `MedPack.mp3` when the pack comes into the hands.
- **The depot:** its give sound (`Ammorefill`, 1 s) played only for the soldier's own kit ammunition.
  - `supply-icons.js` now plays it for every give the depot makes: a heal, a repair or ammunition, on foot or in a hull (`supplyResult.healed` / `gaveAmmo`).
  - The sample doesn't stack on itself, so the half-second gives make one steady loop.
  - `__supplyIcons().gives` counts them.

**Checked:** at El Alamein's medic locker, a wounded man got 6 gives in 3 s (15 to 28 hit points).

## 14. The sniper scope: smoke, and a sharper picture

**Smoke.** The owner: "the smoke from bombs and whatnot isn't visible, so you can use the scope to see through smoke", and later "it shows ground fog and distance fog, I mean specifically smoke after explosions".

The scope drew the world and the smoke in one pass, then laid the ground fog over both. It read the fog's distance off the depth of whatever stood behind the cloud, since smoke writes no depth. So on a foggy level a cloud took the fog of the wall behind it and faded, while the men in front of that wall stayed sharp. The main view stopped doing this on 2026-11-21 (post-fx.js `GROUND_FOG_FX`). The scope now draws the same way:
1. the world without the late effects;
2. its fog;
3. a copy back over the world's own depth;
4. the effects, which fog themselves to their own distance (`pip-scope.js`, map.html `hideLate` / `drawLate`).

`?piplate=0` restores the old single pass.

**Checked on Berlin:** a smoke screen 30 m off with a building behind it, seen through the scope. The old pass showed a thin grey wash with the building through it; the new one shows the cloud dense and white, as the main view has it.

**Resolution.** The owner: "can you also increase the sniper scope resolution?"
- The scope's view was 768 x 768 on any screen.
- Only the middle third of the lens's radius shows through the eyepiece, so that was about half a texel to a screen pixel.
- It is now sized from the lens on the screen, a texel to a pixel across the lens and its margin, and re-sized when the lens moves a fifth away.
- Limits: at least 768, at most 1536 (four times the old pixels; `?pipmax=` raises it to 2048).
- A texel to a pixel on a 1300-pixel-high frame would be ~3000: the whole frame's work again while scoped.
- `?pipres=` still fixes the size. `__pipScope.stats` shows `lensPx` and `size`.

## 15. No lingering cloud from a dying plane

The owner: "don't let planes emit that big long lasting smoke bomb effect when they die, it looks silly with flying smoke balls staying for so long".

A hull's death leaves battle-smoke's `hull` cloud: 22 puffs of 3 to 13 m that live 25 to 35 s. In the air those were balls hanging in the sky. `vehicle-wrecks.js` now tells `hullBurst` when the hull is a plane (its instance's or its last flight's kind is `air`), and the page skips the cloud then. The sparks, the plane's own death effect and the ground wreck's plume stay.

**Checked:** a Spitfire destroyed at 250 m added no puffs; a Sherman's death still added its 22.

## 16. A shell's smoke in flight like the bazooka's

The owner: "re examine the smoke effect of canon shells from tanks and artillery. We remade the bazooka smoke a while ago, that looks pretty good", and "I mean the smoke going behind a shell traveling in the air".

- **Before:** every vanilla tank and the Priest and Wespe fly their shells with `e_PanzShootTrail`, 23 round puffs a second (`e_muzs2_I`, 0.6 m, half a second to a second): a string of beads.
- **Shells now:** they draw the bazooka's streaked ribbon (`smoke-ribbon.js` `SHELL_TRAIL`) instead of the bundle. A shell has no motor, so the ribbon is thinner (0.14 m spreading to 1.6 m), lighter (0.4) and shorter-lived (2.2 s), laid every 1.5 m.
- **The Katyusha's rockets** (`e_KatyushaFume`, the same smoke-and-fire pair as the bazooka's `e_rocketFume`) now get the rocket's ribbon too.
- `?shelltrail=0` restores the puffs.

The shot keeps which set it draws in (`ribbonSet`; `gunfire.js` `shellTrails`).

**Checked:** a Sherman's shell from the chase view left a soft streak along its path.

## 17. A kill pays 2

The owner: "I think a kill should always be 2 points, an assist is fine being 1, but both giving 1 point is imbalanced."

`round-state.js` `KILL_POINTS = 2`: the round pays it for a kill in every mode and level. `scoreTable` still reads the level's file as it is (vanilla's `ScoreManagerSettings.con` says 1).

## Published (4)

Version 80806f8c on 1942reforged.com (2026-11-22, the owner: "Yes, publish"), with sections 12 to 17 and the match bonus's heal and repair assists. 11 files uploaded, all read back from the live site byte for byte.

## 18. The packs' sound only on someone, and the patient's bar (2026-11-23)

**The sound.** The owner: "the medic kit and wrench repair when healing people and repairing should hear that sound, not when you just press the button in the air".
- The packs' loops (`Medkit`, `repair`) started with every round the trigger fired.
- Now `useMedPack` and `useRepairPack` (`hand-fire.js`) return what the round did. The loop plays only on a round that healed or repaired something (the holder's own self-heal counts), and is released on one that reached nobody.
- The wrench still swings in the air.

**The bar.** The owner: "check the original code or logic if there was some hud showing the person we healed health bar or vehicle we repaired showed vehicle health go up when we repaired it. Add it".
- Retail has none. Its HUD layout binds no variable for it, only the holder's own heal, repair and reload icons. The game's only reading of a friend's health is the name tag's percentage, which the page already draws.
- `ui/support-target.js` adds the modern HUD's own: a small panel under the crosshair, below the seat prompt's pill, which an engineer at a hull has up. It holds the pack's icon (the owner's health cross, a wrench), the man's name or the hull's (`PanzerIV` reads "Panzer IV"), and a bar with its percentage, filling as the pack works.
- It shows only while rounds land on someone, holds 1.5 s after the last, and turns its percentage to the accent colour at full.
- A medic's round can heal several men at once; the bar shows the one worst off.
- `?supportbar=0` takes it away. `__supportTarget()` reads it.

**Checked on El Alamein:**
- The medic pack pressed with nobody wounded showed nothing.
- On a friendly bot wounded to 15 of 30, it showed "Charles Farley" at 61 % and rising.
- The wrench on a damaged Sherman showed "Sherman" at 38 % and rising, under "Enter Sherman".
- The sound gating was not heard: the test pages run muted, and the gating was read in the code.

## Published (5)

Version 853041fc on 1942reforged.com (2026-11-23, the owner: "Yes, publish"), with section 18. 5 files uploaded, all read back from the live site byte for byte.

## Island levels: the sea past the edge is open sea in the water and shadows too (2026-11-24)

The owner, on Coral Sea after the terrain copies were taken off island levels:
"The wave shaders and shadows (baked?) seem to still be there, there should
just be open seas outside of the main terrain for the island levels." The
islands' shallows and sand, and a dark shadow patch, still showed out at sea
in the map's repeating pattern.

Two things still repeated the map past its square on an island level
(`heightfield.clampOutside`, `level-terrain.js` `terrain.island`):

- **The water's depth map** (`RepeatWrapping`; both the level's water in
  `level-sky.js` and the water look in `water-look.js`, its eight taps through
  a new `seaDepthAt`): an island level's lookups outside [0, 1] read the
  deepest sea now, through the shared uniform `uIslandSea`
  (`level-sky.js` `setIslandSea`, set by `level-load.js` beside the edge's own
  `island`).
- **The traced terrain shadow** (gfx-lab.js `gfxTerrainAt`, one map-sized
  texture every lit surface reads wrapped; and post-fx.js's ground fog): on an
  island level (`TERR.w`, set from `clampOutside` when the shadow is traced)
  outside the square there is no ground: no shadow, flat.

Checked: Coral Sea and Wake set both (`TERR.w` 1, `uIslandSea` 1), Omaha Beach
(a land level with sea) neither; no shader errors. Not looked at from the air
in the test pane (the soldier's spawn snaps to the surface); for the owner.

**The ocean went missing on the live game (version 9e44e282), fixed in
68524b95 the same hour.** The script that sent `water-look.js`'s depth lookups
through `seaDepthAt` also rewrote the lookup inside `seaDepthAt` itself, so the
helper called itself; GLSL allows no recursion, the water's program failed to
compile, and the sea was not drawn at all (the owner: "you deleted the ocean").
The helper reads `texture2D( tDepth, uv ).r` again. Checked before the
republish: all 91 compiled programs runnable (`renderer.info.programs`
diagnostics), the sea drawn beyond the Hornet's deck.
