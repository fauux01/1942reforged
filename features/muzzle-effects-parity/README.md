# Muzzle flashes and spent casings from the game's own effect bundles

Owner report (2026-09-26): a retail screenshot of a US M3A1 halftrack gunner on
Wake firing the ring-mounted Browning from third person shows a small
orange/yellow glow puff past the barrel tip, about the size of the gunner's
head, and a little stream of dark brass casings dropping beside the receiver.
The viewer drew a fireball several metres across and no casings, and the flash
on most vehicles "appears to be one we made up".

## The retail mechanism

Nothing about a muzzle is hard-coded. A gun's flash and casings are ordinary
`EffectBundle`s hung on the `FireArms` template in `Objects.rfa`:

```
ObjectTemplate.create FireArms Browning            (Stationary_Weapons/Browning)
ObjectTemplate.addTemplate e_MuzzHeavy
ObjectTemplate.startoneffects 1
ObjectTemplate.setPosition 0/0.1/0.8
ObjectTemplate.addTemplate e_Shell1250mm
ObjectTemplate.startoneffects 1
ObjectTemplate.setPosition 0/0.12/0.16
```

Plane guns name theirs with `ObjectTemplate.visibleBarrelTemplate e_MuzzHeavy`,
stood up under every `addFireArmsPosition` barrel. Both bundles live in
`Objects/Effects/<name>/effects.con`:

```
e_MuzzHeavy     = em_MuzzHeavy + em_1P_MuzzHeavy + em_MuzzHeavy_glow
em_MuzzHeavy       Emitter  timeToLive 0.1, intensity 10, startRotation U(0,180)±,
                            addChild 1, showInThirdPerson 1, lodDistance 500
  fx_MuzzHeavy     Particle geometry MuzzHeavy_m1, timeToLive 0.07,
                            sizeOverTime 0/0.12|100/9.4   (no size, no sizeModifier)
em_MuzzHeavy_glow  Emitter  timeToLive 0.1, relativePositionInDof 0.2,
                            addEmitterSpeed 1, showInThirdPerson 1
  fx_MuzzHeavy_glow Sprite  texture e_fire4, size 0.43, timeToLive N(0.07, 0.07),
                            BMOne, colorRGBAOverTime 255/255/128/255 -> 255/128/0/65
em_1P_MuzzHeavy    Emitter  showInFirstPerson 1  ->  FX_1P_MuzzHeavy sprite 0.4 m

e_shell1250mm   = Em_shell1250mm (placed 0/0.01/-0.264, yaw -10, pitch -5)
                  loadSoundScript ../common/Sounds/shells.ssc
Em_shell1250mm     Emitter  timeToLive 0.1, intensity 10, startRotation 150,
                            positionalSpeedInRight U(0.9,1.1), InUp U(0,0.4)±,
                            InDof U(0,0.5)±, addEmitterSpeed 1, lodDistance 45,
                            showInThirdPerson 1
  Fx_shell1250mm   Particle geometry shell1250mmHI_m1 (8.5 cm), timeToLive 1,
                            size 1.7 (no sizeModifier), gravityModifier 0.5
```

So each round is one flash mesh, one glow sprite and one casing: `intensity 10`
over `timeToLive 0.1` spawns exactly once (EMT-1/2). The flash lives 0.07 s, so
at 10 rounds a second it is lit 70% of the time.

**The size rule is IMP-5** (ledger, verified in `Particle::handleUpdate`): a
mesh particle with no `sizeModifier` draws at its authored size, whatever its
`size` and `sizeOverTime` say. `fx_MuzzHeavy` declares neither `size` nor
`sizeModifier`, only the 0.12 -> 9.4 ramp, so retail draws the 0.63 x 0.63 x
1.76 m `MuzzHeavy_m1` at scale 1, and its `.rs` (`blendDest one` and
`alphaTestRef 0.7`) keeps only the texture's hard core (alpha > 0.7 is 12.5% of
`MuzzHeavy_o` against 19.8% above 0.1). Seen from behind the gunner that is the
star end of the mesh, about 0.3 m of flame, plus the orange glow, whose
`size 0.43` is a half-extent (ledger SPR-7): an 0.86 m quad of a soft 16 px
`e_fire4` whose bright core is about a third of that. Head sized. The casing's `size 1.7` is inert for the same reason: it is 8.5 cm.

### What the viewer did instead

`gun-cycle.js` strobed the emitter nodes the bake parks under each bundle node,
and replayed `sizeOverTime` as node scale for every emitter, mesh or not,
capped at 3. `em_MuzzHeavy` reaches 2.3 in the first 60 Hz frame, so the
halftrack's flash was a 1.9 m star and 5 m of flame. Mesh particles never
moved, so the casing emitter was a mesh parked at the ejection port for 1 s
and no casing ever fell. The exporter also dropped the additive meshes'
`alphaTestRef` ("keeping MASK would kill the flash's soft falloff").

## Survey

`FireArms` + `HandFireArms` templates and the bundles they carry
(`tools/bf1942-models`, a `Counter` over `build_library`):

| | FireArms | with effects | references | distinct bundles |
|---|---|---|---|---|
| bf1942 | 100 | 68 (18 hand, 8 stationary, 17 air, 13 land, 12 sea) | 110 (96 addTemplate, 14 visibleBarrelTemplate) | 16 |
| XPack1 | 119 | 83 | 129 (113 + 16) | 16 |
| XPack2 | 131 | 85 | 133 (115 + 18) | 19 |

Vanilla bundles by use: `e_MuzzHeavy` 25 (every .50/.30 MG, plane guns),
`e_MuzzDefGun` 15 (naval and AT guns), `e_MuzzAAgunB` 9, `e_MuzzGun` 8
(rifles), `e_MuzzSG44` 7, `e_Shell792mm` 7, `e_shell9mm` 7, `e_shell1250mm` 7,
`e_MuzzPanz` 7 (tank guns), `e_Shell792D` 4, `e_MuzzB17` 4 (coaxials, B17
turrets), `e_MuzzThomp` 3, `e_rocketFumeBack` 2, `e_shellM1Garand` 2,
`e_MuzzPriest` 2, `e_MuzzSexton` 1. XPack2 adds `e_MuzzShotgun`,
`e_shell_Shotgun` and `e_MuzzFlakP`.

Mesh flashes whose ramp the viewer replayed but IMP-5 ignores: `em_MuzzHeavy`
and `Em_MuzzB17_flash` (both `0.12 -> 9.4`). The one mesh flash that really
scales is `Em_MuzzAAgunB_mesh` (`size 2`, `sizeModifier 4/4/4`, ramp 0.1 -> 1):
the flak gun's flash grows from 0.8 to 8 times `muzzSG44_m1`.

## The fix

- **Exporter** (`bf42/effects.py effect_names_for_firearms`,
  `extract_effects.py`): every bundle a FireArms carries goes into
  `_shared/effects.glb` with its full emitter specs, and the effect library
  bake carries an additive shader's `alphaTestRef` as `extras.alphaTest`
  (`Assembler.additive_alpha_test`, on only for this bake, so the model and
  level trees are byte-identical and need no re-bake). Nothing else changed:
  the weapon, vehicle and level glbs already hang a node named for each bundle
  at its authored placement.
- **Viewer** (`round-launch.js playMuzzleBundles`, `gun-groups.js`): each
  shot plays the gun's bundles through the particle runtime
  (`effects.js`/`effects-core.js`, the same one that plays impacts) attached
  to that node, with the firer's view (`flashView`) choosing the first- or
  third-person emitters. The parked emitters under a played bundle stay dark.
  IMP-5, CRD sampling, the emitter clock, gravity, the casing's thrown
  velocity and `lodDistance` all come from the existing runtime.
- `addChild 1` (EMT-7, inferred) is honoured: such particles ride the anchor
  (`effects.js #follow`), so a flash stays on a moving barrel.
- `effects.js` honours `extras.alphaTest` on additive mesh particles.
- Cost: a muzzle play is `pooled` (no handle returned); its run, emitter
  slots and clocks go back to `runPool`, and particle records to
  `recordPool` (`spawnParticleInto`). A held trigger allocates nothing per
  round on this path; `tests/test_muzzle_bundles.py` checks the pools reach a
  steady state.
- Fallback: with no library (the model browser) or a gun in no scene at all,
  the baked emitters are still strobed, but with IMP-5's rule: a mesh never
  replays `sizeOverTime`.

Who gets it: every group `GunFire` collects in a scene, which is the local
player's seat guns (first and third person), the weapon in his hands (since
2026-10-12, below), bot- and remote-crewed hulls, bots' held weapons
(`bot-rounds.js`), and replays (`replay.js`).

## Verified

Wake, `?mod=bf1942`, headless Playwright (Vulkan), before = base commit
`847813b8`, after = this branch, both against the re-extracted library.
Scratchpad images `flash_compare_m3a1left.jpg` (halftrack gunner, 2x crops),
`flash_compare_m3a1.jpg`, `flash_compare_shermanmain.jpg`,
`flash_compare_shermancoaxF.jpg`. The halftrack flash went from roughly four
head-widths of flame to about one head, orange-yellow; casings leave the
receiver to the gun's left and fall.

### Merged with main's sprite fixes (fd3ca777, efcc599c)

`fd3ca777` settled SPR-7..9: sprite `size` is a half-extent (the player draws
sprites at `2 x size`), colour ramps are gamma-space, sprites fall at -9.82.
The muzzle path now goes through that same player, so all three apply to the
glow and the tank flares; the parked fallback in `gun-cycle.js` also draws a
sprite at `2 x size x sizeOverTime` (a mesh stays at its authored size,
IMP-5). `dece98ff`'s derived attach velocity is kept, written into the run's
own array so a pooled muzzle run still allocates nothing. `efcc599c` (retail
LOD chains) shrinks the effect library (vanilla 2,555,528 -> 2,007,540 B); it
was re-extracted with both changes and republished.

## Open

- **Casing sound.** Built 2026-10-12, below ("The casing bundle's own
  sound").
- **`startoneffects`** (1 on the flash, 0 on the coaxial's casings) was not
  traced; every bundle is played on every shot.
- **The coaxial's flash** is authored inside the mantlet: `e_MuzzB17` sits
  1 m ahead of `Coaxial_browning` and `Em_MuzzB17_flash` is
  `relativePositionInDof -1`. The viewer follows the data.
- **Casing roll direction.** `startRotation 150` rolls the emitter frame
  (EMT-3); the casings go to the gun's left. The sign of the roll was not
  checked against a capture.

## The weapon in the player's hands (2026-10-12)

Reported from FHSW's M1 Garand on Battle_Of_Foy: the ejected casing "hovers
above the gun for the period of time it would animate, before disappearing.
In retail it flies out of the gun."

That was the fallback above. `playMuzzleBundles` played a bundle only when its
node hung in the player's own scene, and the first-person rig draws in a scene
of its own (`arms-rig.js`), so every bundle on it was refused and the parked
emitters were lit instead: `Em_Shell792mm`'s baked mesh, shown at the eject
port for the particle's one second of life.

What the game does is ledger EMT-12. An emitter under a first-person soldier
is handed the weapon's field of view, and the client gives that angle to the
mesh of every particle it spawns, so a casing is drawn in the pass that draws
the rifle, from its own place in the world. A sprite takes no angle and is
drawn with the world.

Built: `EffectPlayer` keeps one particle group per scene (`#worldOf`). A run
played from a node in another scene parents its mesh particles there, on that
node's layers, with pools of their own; its sprites stay in the world. The
group rides the camera from the simulation to the draw, because the page puts
the weapon's shake on the drawn view alone and the rig hangs off the camera
as drawn: without that the flash sat 5 cm under the muzzle on the frame of
the kick. No page wiring: the replay's first-person rig gets the same.

The flash changed with it. The parked `em_1P_MuzzGun` drew at the mesh's
authored size; as a particle it draws at its `size 0.2` (`sizeModifier 1/1/1`,
EMT-8), a small star on the muzzle where there was a ball of flame 350 px
across.

Checked on FHSW Battle_Of_Foy, Allied assault, headless Chromium (Vulkan),
one shot, the casing sampled every frame:

| | drawn as | 0.25 s | 0.5 s | 0.95 s |
|---|---|---|---|---|
| before | the baked emitter node, 1.01 s | 0.265 m from the port | 0.265 m | 0.265 m |
| after | a particle, 0.98 s | 0.62 m | 1.03 m | 3.03 m, 2.8 m down |

No program is linked on the first shot (40 before and after): the near
pass's lights and fog are the world's, so the pools the level warmed compile
to the same programs. `tests/test_muzzle_bundles.py` pins the scene, the
layers, the flight, the separate pools and the camera carry.

Shared by every hand weapon whose rig carries a casing bundle: 22 / 20 / 22 /
56 / 153 weapon names in the rigs of bf1942 / XPack1 / XPack2 / FH / FHSW.
All 31 bundle names FHSW's rigs use are in its effect library (8 / 8 / 10 /
13 in the other four), so no tree needed re-extracting.

A casing has no collision here or in the data (`Fx_Shell792mm` is a bare
Particle), so it falls through the ground: faithful, see "Checked against
the game" below. FHSW rolls the emitter frame
through 300 degrees (`startRotation CRD_UNIFORM/-75/225/0`), so its casings
leave in any direction; that is the data.

## The casing bundle's own sound (2026-10-12)

Every `e_shell*` bundle binds `Common/Sounds/shells.ssc`, and the muzzle
plays were `silent`. The game sounds it: `FireArms::Fire` sends each child
bundle message 0 once a round and a bundle whose `timeToLive` is negative
triggers every patch of its own script on it. Read in the client this time
(ledger SND-34: the child loop at `0x0053dcc7`, `EffectBundle::handleMessage`
`0x00568f70`, the trigger `0x00572800`), since the server builds no sound.
The script is one patch of twelve `patron*.wav` loads at `volume 0.8`,
`randomPlay`, behind `Volume <- Time` at 0.07 s, full to 5 m and gone at
10 m, a 3D voice at the bundle. Nothing in the path tests the camera, so the
shooter hears his own.

Census, the weapons of each mod chain with a sounding child bundle: 26 / 30 /
32 / 153 / 393 in bf1942 / XPack1 / XPack2 / FH / FHSW (16 / 20 / 21 / 117 /
299 of them hand weapons), every one a direct `addTemplate` child with
`timeToLive -1` binding `shells.ssc` and nothing else. No flash bundle loads
a script and no weapon that carries a casing bundle is `asynchronyFire`.

Built: `playMuzzleBundles` calls `EffectPlayer.triggerSound(name, node,
bundle)` for each bundle it would play, library or not, and
`EffectAudio.play` takes the bundle's record as `owner`. The bundle is one
object with one patch and one clock, which every trigger zeroes (SND-33), so
an owner's play triggers the pooled slot its last one took. With a slot a
round the pool's three clocks ran out between their turns and an MG42 at
twenty rounds a second ticked through its burst; on one clock it ticks once,
0.07 s after the last round, and a Browning at ten a second after every
round. An owner with no slot yet waits for the pool to grow instead of
setting a neighbour's clock back. The scratch a play needs is kept on the
bundle's record: a held trigger allocates nothing.

Measured on FHSW Battle_Of_Foy, the M1 Garand in the player's hands, headless
Chromium, every `AudioBufferSourceNode.start` logged, seven rounds 0.2 s
apart:

| | bundle ticks | where | the Fire patch's own casings |
|---|---|---|---|
| before | 0 | | 5, once, 0.8 s after the last round |
| after | 7, one a round on the first frame past the gate | 1.02 m from the ear, gain 0.8 | 5, once, 0.8 s after the last round |

`tests/test_effect_audio.mjs` (ten and twenty rounds a second, two guns, the
10 m ramp) and `tests/test_muzzle_bundles.py` (one trigger a round, at the
bundle, one owner, nothing allocated, with no library and on the
first-person rig).

Open: the pool is three patches of `shells.ssc` for every gun within 10 m of
the ear; a fourth takes the one triggered longest ago. A bot's or a replayed
soldier's gun goes through the same `playMuzzleBundles`, pinned under node
and not measured in the page (twelve bots on Foy fired nothing in the twenty
seconds watched). Whether a bundle also ticks once when its weapon is created
was not read (SND-34).

## Checked against the game (2026-10-12)

Three things the first-person change left to settle.

**The small flash is retail's.** `~/bf1942-sniper-reload.mp4` on this PC is a
retail No4Sniper fired from the hip (t = 4.34 s). Its flash is the same
`e_MuzzGun` FHSW's Garand binds, and `em_1P_MuzzGun` shows for two 60 fps
frames as a star about 70 px across at 1280x720, two to three times the
width of the front sight it sits on. The page draws about 80 px on the
Garand. The ball of flame it drew before, some 350 px, was the parked
emitter at the mesh's authored size, where the data says `size 0.2` with
`sizeModifier 1/1/1` (ledger EMT-8, IMP-5).

**A sprite from a first-person bundle belongs to the world pass.** This was
an inference from the server's two `setFieldOfView` implementers. In the
client the interface id's cell has four references in the whole image: the
soldier walk, the emitter's spawn, and the `queryInterface` of the two mesh
classes. Nothing else can answer the query, and a sprite template's later
particles take a path that never reads the emitter's angle (EMT-12). The
data is built around it: every first-person-only emitter on a vanilla hand
weapon is a mesh, and the first-person sprite `em_1P_MuzzHeavy` is on
vehicle guns, which are not under the soldier. So the back-blast and a
silenced gun's smoke stay as they are.

**A casing does not land.** No mesh particle under any FireArms' bundles
asks for collision in the five mods (17 / 17 / 20 / 24 / 31 templates in
bf1942 / XPack1 / XPack2 / FH / FHSW), and collision is opt-in and off by
default (EMT-13, COL-16). It falls for its second under half gravity and is
removed, about 0.3 s after passing ground level from a standing shoulder.
From the weapon in the player's hands the game draws it after clearing the
depth buffer (VIEW-9), so the ground would not hide it there either; that
last step is inferred, with no capture of it. Nothing built.
`tests/test_casing_particles.py` fails when an installed mod gives a gun a
mesh particle that does ask.

"Slow gated foley is silent under sustained fire" (the note on FH's cloth
loads in `features/hand-weapon-sound-edges`) follows from SND-33's clock and
nothing read here contradicts it.

## A salvo lights the gun's own flash once (2026-10-21)

Owner report: on FHSWEurope's Ulsnes the Norwegian shotgun (`Hagle`, a
level-local HandFireArms) "flashes and has no sound". The silence is
`features/hand-weapon-sound-edges` (2026-10-21). The flash was this page's.

`Hagle` declares nine `addFireArmsPosition` pellets with
`setBlastAmmoCount 1`, so a pull fires all nine (BOMB-13), and hangs
`e_MuzzSG44` off the HandFireArms itself, not off a barrel.
`gunfire.js` `fireShot` called `fireBarrel` per barrel and `fireBarrel` lit
the muzzle each time, and a bundle with no barrel of its own (`bundle.muzzle`
null) played on every one: nine additive `em_1P_MuzzSG44` flashes in one
place, a white disc about 90 px across at 960x600 in front of the gun, and
nine `triggerSound`s of the bundle's script for one round. `FireArms::Fire`
sends its children message 0 once, after the barrel loop (ledger SND-34);
only the per-barrel list (`visibleBarrelTemplate`) is lit per barrel.

`round-launch.js` `lightMuzzle(guns, group, muzzle, pullFlash)` now lights a
bundle or emitter with no barrel only when `pullFlash` is set, and
`fireShot` sets it for the first barrel of the pull alone. A barrel-bound
bundle still lights with its barrel, and `GunFire.flash` (a bot's round) is
unchanged. Affected: every non-`asynchronyFire` FireArms with more than one
barrel and a flash or casing bundle on the FireArms itself, the shotguns of
FH, FHSW and FHSWEurope above all.

Measured on the page (Ulsnes, team 2 anti-tank row, one pull, `__effects()`):
nine bundle runs before, one after. `tests/test_gunfire_layers.py`
`test_a_salvo_plays_the_guns_own_bundle_once` pins it: nine rounds, the
gun's bundle played and sounded once, two barrel-bound bundles once each.

Not changed: SND-34 also says the children loop is skipped altogether under
`asynchronyFire`. The page still lights an unbound flash on each barrel of
such a gun (one barrel a pull, so one flash), which is unread against the
picture the game draws.

## Casings from planes and from the player in the chase view (2026-11-13, viewer-4x)

The owner: "see if there is empty bullet shells ejecting from weapons of bots
and the player in 3rd person ... Would be cool to see empty shells from machine
guns on planes too actually from both wings."

- **Bots already throw them.** A bot's round fires from a hidden clone of its
  weapon on the drawn body's hand (`bot-rounds.js` `groupFor`, `view
  'third'`). Checked on El Alamein with 16 bots, the player stood by the Axis
  base for 25 s: one bot's MP40 played `e_shell9mm` 8 times and another's
  K98 `e_Shell792D` once, all from the clone, with particles spawned.
- **The player in the chase view had none.** His rounds leave the
  first-person rig (`hand-weapon.js`), which is not drawn in the chase view,
  so its flash and casings spawned nothing (4 plays, 0 particles); the body he
  is drawn with holds only the weapon's meshes. Now each shot in the chase view
  also lights the bot path's clone on that body's weapon node
  (`bot-rounds.js` `flashBody`, `map.html` `flashBodyGun`, called from
  `hand-fire.js` `onShot`), flying no round. The clone's glb is asked for on
  the first shot and used from the next. Checked: the BAR's `e_MuzzSG44` and
  `e_Shell792mm` play at the body's hand and the casings fall from it.
- **Planes.** Retail ships the plane guns' ejector, `e_shellAir`
  (`Objects/Effects/e_shellAir`: `Em_ShellAir`, intensity 20 over 0.1 s after
  a 0.1-0.2 s delay, `Fx_ShellAir` = `shellAirLw_m1`, 1 s, gravity x3,
  `addEmitterSpeed 1`), and leaves it off: every plane gun that names it says
  `rem ObjectTemplate.addTemplate em_ShellAir` (SpitfireGuns, StukaGuns,
  SBD-TGuns, Aichival-TGuns; XPack1 BF110Guns, MosquitoGuns; XPack2 C47Guns,
  GoblinGuns, HO229Guns). So the exporter now puts it in the effect library
  (`bf42/effects.py` `UNPLAYED_BUNDLES`, `extract_effects.py`), and on a plane
  (`vehicle-instance.js` passes `airframe`) every bullet gun with no casing
  bundle of its own gets `e_shellAir` under each barrel (`gun-groups.js`),
  played by the barrel that fires. Checked with a Spitfire at 260 m and
  80 m/s: casings leave both wing guns (x 1497.4 and 1502.6, the two
  muzzles), carry the plane's speed, fall away and are gone after a second;
  each is about 7 x 24 cm.
- **The libraries.** `viewer-4x/maps/_shared/effects.glb` and both packs'
  were re-extracted: the same bundles as before plus `e_shellAir` (vanilla
  151 -> 152 names; Secret Weapons' one missing texture, `aw52_fus_metal2`,
  as before). The texture store refused the vanilla library's textures (an
  existing store file does not match its own name), so all three keep their
  textures embedded (2.2 / 2.8 / 4.8 MB) with fresh `.gz` copies. Nothing is
  published.
- **Test hooks:** `__playEffect(name, [x, y, z])`, `__effectsTimeScale(s)`
  (0 freezes every effect), `__effectPlayer()`.

### The plane casings fall behind, from the wing (2026-11-13)

The owner: "make the casings fall backwards more when the plane is in motion?
they fall straight down now ... the casings, at least on the spitfire start
falling directly out of the side of the barrel, realistically most if not all
fighter planes of that era had their casing ejections around the middle of the
wings."

- **Drag.** `Fx_ShellAir` declares none, so with the plane's whole speed
  (`addEmitterSpeed 1`) a casing kept pace and dropped straight down under the
  wing. `effects.js` `PARTICLE_TUNES` gives it `dragRate: 3` (1/s), turned at
  load into the `drag` word the mesh drag law reads for its own radius
  (0.0705 m, so drag 192). It slows toward still air: at 100 m/s a casing is
  about 25 m behind the guns after half a second and 70 m at the end of its
  1 s life, falling at about 10 m/s.
- **The chute.** `gun-groups.js` `casingChute` hangs the bundle on a node
  0.8 m behind and 0.12 m under each muzzle (with the emitter's own 0.34 m,
  about 1.1 m behind it), turned over so the emitter's up throws the casings
  down out of the wing's underside. On the Spitfire that is plane-local
  (+-2.62, 0.09, -1.0) against muzzles at (+-2.6, 0.21, -1.8): mid-chord.
- **Checked** at 300 m and 100 m/s: a casing 0.42 s old was 18 m behind and
  5 m below the guns, slowed from 69 to 27 m/s; frozen from the chase camera,
  two streams leave from under the wings and trail back and down. One offset
  for every plane: no gun's real chute position is in the data.

## Sparks and light on the gun, in the chase view and on bots (2026-11-13)

The owner: "be sure all guns have only one muzzle flash/spark ... in 3rd
person sometimes I feel the sparks are a different placement vs 1st person
view. so make sure the sparks are actually tied to the gun".

- **What was wrong.** In the chase view the human's round still leaves the
  hidden first-person rig.
  - Its sparks (`map.html` `handMuzzle`) were projected off the camera, so
    they hung in front of the chase camera. The combat light took the rig's
    muzzle node.
  - The visible flash came off the body's gun, through `bot-rounds.js`
    `flashBody`'s hidden clone. So the flash was in one place and the sparks
    and light in another.
  - The rig's own flash also plays, in the viewmodel scene's particles.
    That scene is not drawn in the chase view, so it is never seen.
  - Bots' sparks and light were a stride down their aim from the eye, not at
    their gun.
- **Fixed.**
  - `bot-rounds.js` `bodyMuzzle` (the human in the chase view) and
    `botMuzzle` (a drawn bot) return the gun clone's flash bundle (`e_Muzz*`)
    placed on the body's weapon. The clone's `muzzle 1` node is at the gun's
    origin, 0.6 m back along a Bren, so it is not used.
  - `map.html` `groupMuzzle` uses `bodyMuzzle` in the chase view, and the
    bots' shot uses `botMuzzle` for its sparks and light, keeping the old
    eye-ray point where the bot is not drawn.
  - `combat-light.js` takes the page's `muzzleOf` (`groupMuzzle`) before a
    group's own node.
- **Checked** on El Alamein:
  - **Chase view, Bren:** the sparks start at (1500.20, 25.47, -501.19),
    against the flash at (1500.18, 25.47, -501.19). Before, they were 0.6 m
    apart.
  - **Bots** (No4Sniper, K98Sniper, Bren): the point is 1.25 to 1.55 m up
    and 1.12 to 1.19 m out from the feet. A bot in a plane gets none and
    falls back.
  - Hooks `__shotMuzzle()` and `__botMuzzle(id)` report these points.
- **One flash.** Each round lights one flash in the world scene: the body
  clone's. A bot's is its own clone's.
