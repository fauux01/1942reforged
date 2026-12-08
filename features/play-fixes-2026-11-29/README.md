# Play fixes, 2026-11-29

The owner's list of 2026-11-29: machine-gun lag against walls, a smoke puff behind flying planes, a motion blur option, one crosshair colour for vehicles too, H in three steps, the carried MG 42's tracers and the tracers' colour, tracers skipping off water, and the tank tracks.

Status: built in `tools/bf1942-models/viewer-4x`, checked in the browser as each section says, published 2026-11-29 (see "Published"). Not committed.

## 1. Machine-gun lag against walls, sandbags and ground

The owner: "machine gun against walls and sandbags, sometimes ground too will make lag spikes, probably because of all the spark particles at once ... I like the sparks, is there a way to make them cheaper?"

**What was measured** (El Alamein, a Bren burst into a wall):
- **The sparks are cheap.** About 600 live sparks, and three metal hits a frame, left the median frame where it was (5.4 ms).
- **The combat light's flashes compile nothing.** They live in 8 fixed slots (`combat-light.js`).
- **The spike was shader compiles.** The first burst into a new surface compiled 10 to 12 programs mid-fight: the bullet hole's decal (`Decal_stone`, `Decal_metal`), the ricochet's glint and sparks (`Richo_glintlong`, `e_richoGitt_I`, `E_richoMetal_I`) and the muzzle effects. The worst frame was 43 to 51 ms. The second burst compiled none and had no spike.

**Why the warm-up missed them.** Each was a second copy of a program the level's warm-up (`level-warmup.js`) had compiled already, and it differed in one of three ways:
- **The fog defines.** The late pass adds `GF_ADDITIVE`/`GF_PREMULT` the first time it draws an effect (`tagLateFog`), and the ground fog that triggers this comes on a few frames into the level.
- **The render target.** The late pass draws into the frame's target, not the canvas the warm-up compiled against.
- **The lighting binding.** A particle material cloned on a pool miss lost its `|gfx` binding (`Material.clone` keeps no `customProgramCacheKey`). It was drawn once unbound and once bound, so it compiled twice.

**What changed:**
- `map.html` `warmLateFx`: in the late pass itself, once a level and again when the ground fog comes on, every late root (the effect pool included, hidden particles too) is bound and compiled with the late pass's own target and defines. It runs on the first frame of the level. `?latewarm=0` turns it off.
- `gfx-lab.js` `bindGfxMaterial`, called from the effects' `onMaterial` hook: a particle's material takes its lighting binding when it is made, so it compiles once.
- `impact-sparks.js`: the spark streaks upload only the live slots each frame, not the whole 4,000-slot buffer (256 KB of matrices).

**Second pass, the same day.** Three more causes were found and fixed:
- **The page's own pools** (the spark streaks and dust, `impact-sparks.js`; the tracer mesh, `tracers.js`; the battle smoke) were built on their first use, so they compiled on the first impact of a match. Each now has `prewarm()`, called once a level by `warmLateFx`, which builds the pool and compiles it, bound as play binds it.
- **The effect pool itself** (`effects.warm`, one particle of each kind in the library) was built by the level's warm-up only if the library had loaded by then, and it loads beside the level. `warmLateFx` builds it once the library is in, and compiles the effects again.
- **The fog defines:** `tagLateFog` now tags the late effects whether the ground fog is on or not. The defines act only inside the fog chunk's `groundFogB.y` branch, so nothing draws differently, but an effect no longer gets a second program when the fog comes on mid-fight.

**Checked:** the first burst of a fresh El Alamein match now compiles one program, the first-person muzzle flash (once per weapon, not per surface hit), and no program failed to compile.

## 2. The smoke puff behind a flying plane

The owner: "at some point when you get close to a flying aircraft in the sky, there's a puff of smoke behind them, I suspect a bug in the script where when you start the engine on ground there's a puff of smoke from the engine."

`vehicle-motion-smoke.js` coughs the engine-start smoke when a hull's engine goes from off to running. A hull is looked at only within range of the camera. A plane first seen there, or seen again after leaving the range, had no remembered state, so a plane already flying read as one just started and coughed.

**Fix:**
- A hull coming into range takes the engine's state as it finds it.
- A plane moving faster than 25 m/s never coughs: a new crew in a coasting plane is not an engine start.

**Not checked in a page:** the case needs a plane flying in from out of range. The ground start is unchanged.

## 3. Motion blur (OPTIONS > VIDEO > Motion blur)

The owner: "Add motion blur option in settings in main menu, including to your camera when you move for cinematic gaming?"

`post-fx.js` `MOTION_BLUR` and `fx.motionBlur` add the camera's motion blur.
- **How it works:** each pixel's world point is rebuilt from the depth, projected with last frame's camera, and the frame is smeared along that line in 10 samples. The pass reads the depth, so it writes to the scratch frame and copies back.
- **Where it runs:** after the world, its fog and its effects; before the cockpit glass, the first-person weapon and the HUD.
- **What stays sharp:** your weapon and the cockpit always.
  - In a vehicle, nothing within 8 m is blurred and the blur is full from 25 m (the hull and the cockpit move with the eye).
  - On foot, the fade is 0.6 m to 2 m.
- **Cuts:** a change of view, seat or life, any jump over 12 m or 1.2 rad in a frame, and a change of zoom over 2 % (a scope, a sight, the aim's field of view) draws that frame sharp.
- **Levels:** Off (default), Low (half a frame's motion, at most 3 % of the screen) and High (a whole frame's, at most 6 %).
- **The setting:** `video-settings.js` `motionBlur` 0 to 2, applied live by `video-apply.js`, with a row in `ui/options-modern.js`. It needs Enhanced graphics, since the pass reads that chain's depth. `?motionblur=0|1|2` overrides it, and `__postFxChain.motionStats` counts frames, blurred frames and cuts.

**Checked on El Alamein, High:** no program failed to compile. Edge sharpness read straight off the frame was 9.1 while still and 4 to 6.5 while turning a quarter radian a frame.

**Off on local hosts (2026-12-03).** The owner: "please turn off motion blur on localhost from now on". `MOTION_BLUR.override` is 0 on localhost, 127.x, [::1], the private LAN ranges and `*.local`, whatever the saved setting says. On those hosts the row does nothing, and `?motionblur=1|2` still turns the blur on. The public site keeps the setting.

## 4. One crosshair colour for every crosshair

The owner: "Crosshairs option: change color, so vehicles need the same crosshairs as weapons yk? Right now the cross hair in infantry is yellow, while in aircraft's it's just white."

The pilot's crosshair in the cockpit view, and every seat whose gun uses the layout's picture crosshair (`CHTIcon`, `hk.png`, white with alpha), drew that picture as a plain image. Retail tints it with the crosshair colour (its `colorVars` are `CrossHair/CrossHairRed/Green/Blue`).

**What changed** (built by a helper on a cheaper model; checked here):
- `vehicle-hud.js` and `map.css`: the picture is now a mask, filled with `--ch-ink`, the crosshair colour.
- `ui/options-modern.js`: OPTIONS > GAME > Crosshair colour, with Yellow (the default), White, Green, Cyan, Red, Orange and a custom colour.
- `controls.js` `chooseCrossHairColor`: saved in the controls profile (`viewer.controls.profile`, `crossHairColor`), where the level reads it.

**Checked:** in the Spitfire's cockpit view the picture is masked and drawn in the crosshair colour, not white. Picking red in the menu saved 255/0/0, and yellow put it back.

## 5. H in three steps

The owner: "right now it hides everything, but kill/assist etc messages you did in the top middle, this should also be hidden. BUT, make pressing H two times now. First H press hides everything but the crosshair, one more press H hides crosshairs too. If pressed again everything becomes visible as normal."

`map.html` `setCinematic` takes a level from 0 to 2:
- **1:** everything is hidden but the crosshairs. That leaves `#crosshair` and the painter's crosshair group with its sights and hit marks.
- **2:** the crosshairs are hidden too, as H alone did before.

At 2 the tank and launcher sights' overlays (`#tank-sight`, `#launcher-sight`) go as well. Also hidden now: the points line at the top middle, the patient's bar, the seat prompt, the hints, and the tank and launcher sights' notes. The sights' notes now carry the class `bf-hud-note`. `?cinematic=1` starts at 2.

**Checked:** pressed three times, the crosshair, HUD, points line and minimap went visible / hidden but cross / all hidden / visible.

## 6. Tracers: the carried MG 42, the colour

**The carried MG 42.** The owner: "Make sure the new handheld mg-42 have tracers like the stationary mg42." It drew a tracer every third round, through the page's hand-weapon streak (`tracers.js`). The stationary gun's data asks for one every second round (`fireArms.tracer.interval 2`). `tracers.js` now gives `MG42LMG` the stationary gun's interval (`TRACERS.mg42`). Its streaks were checked in flight (Berlin). At close range they finish within a frame, so they are easy to miss.

**The colour.** The owner: "Can you make sure all tracers are kinda more redish yellow than yellow?"
- `tracer-tint.js` holds one tint, and every tracer path takes it:
  - the game's own streak (`TLight_m1` with `tracklight_s`, yellow about 227/198/65), multiplied by 1.0/0.68/0.42 to about 227/135/27, orange-red (`round-launch.js` `tracerClone`). No texture is changed;
  - the page's streak (`tracers.js`, hand weapons, bots and ricochets), from 2.6/1.5/0.9 to 2.8/1.2/0.42;
  - the fallback stand-in (`round-visuals.js`), from `0xffd9a0` to `0xffa45e`.
- `?tracertint=0` keeps the old colours.

**Period colours by nation** (a helper's web research, 2026-11-29). The evidence is thinner than often claimed: the manuals give tip and band markings, not the burning colour.

| Nation | Calibre | Burning colour | Confidence |
|---|---|---|---|
| US | .30-06, .50 BMG | red | high (.30), medium-high (.50) |
| Britain | .303 | mostly white; red in G Mk II (mostly Canadian) | medium |
| Germany | 7.92 mm | late war orange or white; red or green only in early-1930s loads | low-medium |
| USSR | 7.62 mm, 12.7 mm | conflicting: white and red marks listed for WWII; the green is mostly postwar | low |
| Japan | 7.7 mm, 20 mm | red | low-medium (7.7), medium (20 mm) |

"Allied red, German or Soviet green" holds for the US only. One orange-red is used for all for now. Per nation can follow if the owner wants it: `tracer-tint.js` is the one place to add it.

## 7. Tracers skip off water

The owner: "Make all tracers bounce on water on certain degrees, make them shoot off at slightly random directions."

`tracers.js` `WATER_SKIP` and `ricochetChance`:
- **The angle:** a round meeting water glances off only when it skims it, under 10 degrees from the surface. The chance is about 75 % at 2 degrees, 50 % at 5, 25 % at 8 and none from 10 up.
- **The way it leaves:** scattered across its line (0.6) and low (0.05).
- **Where it applies:** the page's streaks (`bounce`) and the rounds' impacts (`impact-sparks.js` `hit`) alike. The collider already reported water hits (`kind 'water'`).
- **Cosmetic only:** the damage is unchanged.

**Checked:** 200 hits at 2 degrees threw 147 ricochet streaks; 200 at 20 degrees threw none.

## 7b. Sand off sandbags glowing

The owner: "the sand from the sandbags are lighting up or are ignoring lighting rules of the map? Sometimes it's very bright!"

A round into a sandbag plays `e_richoSandbag`, whose dust puff (`e_muzs1_I`) the data blends additively (SrcAlpha/One). The effects player marked every additive sprite as light (`BF_GFX_EMIT`), drawn whole whatever the scene's lighting, and the bloom took it: on Berlin four puffs drew a white glow. `effects.js` `DUST_SPRITE` (`^e_(muzs|smoke)`, dust, dirt) keeps those sprites lit like the world round them. Sparks, flames, flashes and fireballs stay light.

**Checked on Berlin:** the same four puffs now draw as a dim, grey-sand haze. The ricochet spark still shines.

## 8. The tanks' tracks

The owner: "the tank track wheels go through the tank tracks, see if their suspensions for each tire works for tanks. See that the cogwheels also work at the ends of the tank tracks. Also make each tank have realistic top speed, acceleration and turn speeds."

**The cogwheels: built.** `tracked-vehicle.js` `#gatherIdlers`:
- **What was wrong:** the wheels on a track that no spring carries stood still. These are the drive sprocket and the idler at its ends and the return rollers along the top: the Sherman's `ShermanWheelL1`/`L2`/`L4`, the Tiger's two `TigerWheelL2`. All are `SimpleObject`s under the belt's `AnimatedBundle`.
- **What changed:** each now turns with the nearest driven road wheel on its own track, by their radii, so every rim runs at the belt's speed. A wheel authored turned round turns the other way about its own axle.

**Checked on the Sherman and the Panzer IV:** driving forward, every end wheel and roller turns the same way as the road wheels. The Tiger's turned-round end wheels were not driven. Per frame at speed: the sprocket and idler 1.1 rad, the road wheel 1.4, the top roller 3.1.

**The wheels through the belt: fixed in the page** (`belt-flex.js`, done here at the owner's word, 2026-11-29).
- **The suspension works per wheel.** `#applyWheels` lifts each road wheel by its own spring's compression, and `wheel-snap.js` lifts a parked one onto the ground. The belt was a rigid mesh, so a lifted wheel rose through it.
- **What retail does:** it skins each belt to its road wheels. Bone k takes the translation of the k-th `useAsBone` child, its rotation discarded (ledger TANK-19), and the belt's `.skn` ties each bottom-run vertex to one bone.
- **Why not the `.skn`:** it describes a denser bottom run than the exported mesh. On the Sherman it has 422 vertices against the export's 289, and only 120 meet one. So re-exporting from it would need the exporter to take another level of detail, and every vehicle and level re-baked.
- **What was built instead,** in the page alone with no re-export. `belt-flex.js` builds each belt's weights from its own shape:
  - every vertex of the bottom run follows the road wheels either side of it (the bundle's `Spring` children, each a `useAsBone` in the data), by how far along it lies;
  - it follows fully up to the wheels' axles, fading to nothing at 0.6 of a wheel's radius above them;
  - past the end road wheels it fades out over 0.6 m toward the sprocket and the idler.
  It moves only the vertical, as the springs do, only within 150 m of the camera, and only while a wheel is off its rest.
- **Shared rest:** each wheel's authored rest is kept on its node (`userData.wheelRest`) and shared with `wheel-snap.js`. `?beltflex=0` keeps the belts rigid.

**Checked on El Alamein:**
- 39 belts were found.
- On each Sherman belt the weights move exactly 120 of its 289 vertices, the same bottom run the retail skin binds.
- Driving the Sherman, its springs lifted the road wheels 8 to 19 cm and the belt's bottom run moved up to 16 cm with them.
- `tests/test_belt_flex.py` (3 tests) pins the weights.
- Not looked at from the side at close range: the camera views available were behind or far off.

**Realistic speeds: not changed; for the owner to decide.** A helper read the game's figures and the real tanks':
- **Top speed comes from the Engine's `differential` alone.** The game's tanks run 47 to 54 km/h (`ground-engine.js`: about 3.72 x `differential` m/s).
- **Real road speeds:** Sherman 35 to 48, Panzer IV 38, Tiger 38, T-34 48 to 55, Chi-ha 38, M10 40 to 48, Priest 39, Sexton 39, Wespe 40.
- **Off-road** they were slower still: 12 to 32 km/h.
- **The Kettenkrad** runs 113 km/h in the game; it is a car (`c_ETCar`), and the real one did 70 to 80.
- **Turning:** every tank turns on the spot in the game (Sherman 62, Panzer IV 60, Tiger 76 deg/s, measured by the bots). Of the real ones only the Tiger (regenerative steering) could pivot.
- **Acceleration:** no real 0 to 30 km/h times were found.

The drive law is the engine's own, replayed against the real game, and the bots' driving is tuned to it. So real figures would come in behind a switch, after the owner says which way to go.

## The local copy against the live site (2026-11-29)

The owner saw the slung primary missing on `localhost:5274`. Every code file of the local build was compared with 1942reforged.com: 537 the same, and the 18 that differ (plus `tracer-tint.js`) are exactly this batch's. In the browser locally (Berlin, German assault with his P38 in hand), `Sg44 slung` was on his back and visible in the chase view.

## Published

Version ebbbf28d on 1942reforged.com (2026-11-29, the owner: "Yes, publish"), with every section above. 23 files uploaded, all read back from the live site byte for byte. The live page then loaded Wake with all 103 shader programs compiled and the ocean drawn.
