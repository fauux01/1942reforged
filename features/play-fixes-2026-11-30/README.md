# Play fixes, 2026-11-30

The owner, after the PPSh-41 and test yard publish: the sandbag hit still
glows ("the super light sandbag hit effect, looks like a glow ... It might be
more clear for you if you shoot it multiple times"); the centre kill line
"Carl Morrow [Colt] Player" is the old UI ("this font isn't part of the new
UI"); the tank on the test yard has its wheels through its tracks; then the
same on every tank on the live site.

Status: built in `tools/bf1942-models/viewer-4x`, checked in the browser as
each section says. Published 2026-11-30 (see "Published"). Not committed.

## 1. The sandbag hit's glow

**What it was.** A round into a sandbag plays `e_richoSandbag`: a spark
(`e_richo3_I`), a sand spray (`E_richoMetal_I`, about 21 a hit), sand grains
(`Richo_sandcorn_m1` meshes) and two dust emitters on `e_muzs1_I`: `_WSmoke`
blended SrcAlpha/One and `_smoke` SrcAlpha/DestAlpha (the frame's alpha is 1,
so that adds too). The fix of 2026-11-29 (`features/play-fixes-2026-11-29`,
7b) made the dust lit like the world instead of light, but the puffs still
added onto the frame. Six hits on Berlin (`__playEffect`, frozen): a white
ball about a metre across. Hiding the sprites one kind at a time: the ball
went only with the `e_muzs1_I` puffs (24 of them).

**What changed** (`effects.js`): a dust sprite (`DUST_SPRITE`, the textures
`e_muzs*`, `e_smoke*` and anything named dust or dirt) whose data adds
(destination One or DestAlpha) is blended over the frame instead
(SrcAlpha/OneMinusSrcAlpha). Stacked puffs thicken as a haze instead of
summing to white. Sparks, flashes, flames and fireballs keep their blend.
The same rule takes the muzzle smoke puffs that use those textures.
`?dustadd=1` keeps the data's blend.

**Checked on Berlin** (six hits, frozen): no white ball; a light tan sand
spray at the hit, and 0.4 s later a faint haze.

## 2. The centre kill message in the new UI

**What it was.** The line "Carl Morrow [Colt] Player" is the centre kill
message (`comms.js`, retail's `0x006A88E0`: the local player's own death,
`killer [weapon] victim`). When the modern HUD was built, the message log
moved into it but this line was left to the retail canvas, in the game's
bitmap font.

**What changed:**
- `comms.js`: `onKill` keeps the line's parts with it; `comms.centreKill()`
  gives the modern HUD the line while it lasts; under the modern HUD the
  canvas no longer paints it.
- `modern-hud.js`: the model's `killed`.
- `ui/hud-modern.js`, `ui/theme.css`: `.hm-killed`, centred over the
  crosshair (stage y 400 of 1080), drawn as a kill feed row (killer and
  victim in their side's colour, the weapon as a chip) on the HUD's dark
  panel. The feed's light "you" tint was tried first: over Berlin's white fog
  the light text on it was all but gone.
- `?classicui=1` keeps the retail line.

**Checked on Berlin** (`__comms.onKill`, the local player killed by "Carl
Morrow" with the Colt): the row above the crosshair in the new type, no
bitmap line.

## 3. The tank's wheels through its tracks on the test yard

Fixed in `bake_test_yard.py`: the yard's ground lattice now follows its
floor. See `features/test-yard`, "The ground lattice". Only the test yard's
heightmap changed; no other level and no track code.

## 4. Road wheels through the tracks, every tank (2026-11-30, second round)

The owner, on the live site (Berlin, a parked Panzer IV): "the tank tracks
are definitely still messed up ... the wheels are spinning, but they go
through the tracks like in the test track".

**What it was.** `belt-flex.js` (2026-11-29) bends a belt's bottom run by
each road wheel's change from its rest. But the rest itself is wrong: a
wheel's authored rest is its spring at full length, unloaded. Measured on
Berlin's parked Panzer IV, in the belt's frame: the road wheels' bottoms at
-0.768, the belt's bottom run -0.575 to -0.501; in the world the ground at
38.40, the belt's underside 38.51, the wheels' bottoms 38.31. So the belt was
on the ground and the wheels hung 19 cm through it, 9 cm into the ground,
and the belt only ever moved with them. A parked hull is drawn as the level
placed it, never pressed down on its springs. Driving, the springs lift the
wheels 8 to 19 cm, still under the run. The test yard's tank was the same
once its ground was fixed (section 3).

**What changed** (`belt-flex.js`): each belt measures once, from its own
vertices, how far its road wheels must rise to rest on the inside of its
bottom run, `beltSeat`: under each wheel, the run's lowest point and its
inside the highest point within 8 cm of that (`seatThick`, so the guide
horns between the wheels, 12 cm up on the T-34, are not taken for it); less
the wheel's bottom; the median over the wheels, a dummy of another size left
out, never below 0. Every road wheel is drawn at least that high, and the
belt bends only for the lift past it. Only the picture: springs, contacts
and the hull stay where the physics put them. `?beltseat=0` turns it off.

Seats measured: Panzer IV 0.27, T-34 and T-34-85 0.15, Sherman, M10 and
Priest 0.19 to 0.20, Wespe 0.23, M3A1 0.17, Hanomag 0.09 to 0.12, Tiger 0.08.

**Checked** (side views rendered from beside each hull): Berlin's Panzer IV,
the test yard's T-34, El Alamein's Sherman: every road wheel on the inside of
the bottom run, the run on the ground. The first measure took the T-34's
guide horn for the run (seat 0.27, its wheels floating over the belt);
fixed with `seatThick`. `tests/test_belt_seat.py` (4 tests) pins the
measure; `tests/test_belt_flex.py` still passes.

## Tests

`./scripts/verify.sh --skip-e2e`: only the known failures (`test_audit_sides`,
`test_bot_names` 64x64, the Custom Game dialog's version,
`CrossHairColorTests`) and the stop at "no level archive for
bf1942/Kasserine_Pass". The modules after that stop that read these files,
run by hand (`tests/`, `PYTHONPATH=..`): `test_casing_particles`,
`test_chat_bar`, `test_chat_input`, `test_effect_objects`,
`test_effect_runtime`, `test_heartbeat`, `test_muzzle_bundles`,
`test_radio_chat`, `test_vehicle_kill_credit`, `test_deploy_list`,
`test_features_catalogue`: all pass.

## Published (2026-11-30)

The owner: "Publish". `npm run build && npm run deploy` from
`tools/bf1942-models/deploy`: 6 files sent (`comms.js`, `effects.js`,
`modern-hud.js`, `ui/hud-modern.js`, `ui/theme.css`,
`maps/testyard/terrain/heightmap.png`; 15,032 already there), Worker version
`687c9c39-585c-4c98-b0bb-0c73fec9d26d`. All six read back from
1942reforged.com byte for byte.

## Published (2026-11-30, second round)

`npm run build && npm run deploy`: 7 files sent (`belt-flex.js`,
`soldier-dress.js`, `kit-extras.js`, the two canister glbs and their two
textures; 15,036 already there), Worker version
`53eacde0-209d-4a97-89b8-68b46f3f09bf`. All seven read back from
1942reforged.com byte for byte. The gas mask canister (features/gas-mask-canister)
went up in the same publish.
