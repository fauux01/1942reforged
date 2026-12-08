# Combat light, tracers and the air over a burning city (local mod)

The owner's play test asked for gunfire and blasts that light the scene,
tracer rounds to watch fly, and ash and sparks drifting over Berlin. Three
modules in `viewer/`, all cosmetic: nothing here changes a round's flight
or damage, and nothing runs in the headless match or goes over the wire.

## Flash light (`combat-light.js`)

| part | what |
|---|---|
| how | every fogged material (the level's lightmapped and fixed-function ones, the soldiers, the hulls, the terrain) adds the flashes in its fog chunk, before the fog: the lit colour times `1 + light`. The light falls off over its radius (squared) and turns by a normal the fragment builds from its own position's derivatives, half wrapped. A three.js light reaches none of the level's `MeshBasicMaterial`s, which is why it is done in the chunk |
| slots | 8 at once, the brightest at the eye first (power over distance); the positions and colours are one shared `Float32Array` and the count a shared plain object, so every program reads them without a per-material upload |
| kinds | rifle (7 m, 0.06 s), MG (8 m, 0.05 s), cannon (26 m, 0.16 s), blast (22 m, 0.45 s), big blast (36 m, 0.6 s, a splash radius of 9 m or more); a hard flash, an exponential fall and a flicker |
| sources | every gun group's round (`guns.onShot`, chained, re-chained if a later plain assignment replaces it): the hand weapon, tanks, emplaced guns, aircraft; the bots' hitscan rifles at their round's start (`env.onShot`); every splash (`guns.onImpact`) |

`?flash=0` leaves the shaders as they were. No shadows: a point light's
shadow is a six-face depth render of the scene per light per frame, which a
fight's worth of flashes cannot pay for.

## Tracers (`tracers.js`)

Retail draws a tracer only where a gun's `fireArms.tracer` asks for one
(vehicle and emplaced guns, `projectile-flight.js`); soldiers' rounds fly
unseen, and the page's bots fire hitscan rounds nothing draws. Now every 3rd
round of a machine gun, every 2nd of an SMG or assault rifle and every round
of a bolt or semi-automatic rifle (raised from 5th and 4th, the owner: more) draws a streak from the muzzle to where it
stopped (a body, the ground or a wall, else 600 m), at 0.55 of its muzzle
speed so the eye can follow it, glowing past 1 so the bloom takes it. The
counts are per shooter and weapon. Pistols, packs, knives and charges draw
none. One instanced draw for all of them, at least 1.6 px wide.

## Ash and embers (`ambient-particles.js`)

On the levels the post chain grades `urban` (Berlin, Stalingrad, Kharkov,
Aachen, Caen...): 4000 grey ash flakes falling and turning and 260 embers
rising, glowing and flickering, in a box that wraps around the camera, all
carried by a wind the page makes (the levels carry none: a heading from the
level's name, a speed that gusts). Two draws, moved in the vertex shader.
`?ash=0` turns it off.

## Sparks, ricochets and shrapnel (`impact-sparks.js`)

A round that strikes the world or a hull throws white-hot sparks that cool
to orange and fall: armour and metal every time (14..26 sparks, the owner:
"especially tanks and metal objects", with a small flash of light), stone
45 %, the ground 15 %, wood 10 %, water never; stone and ground a puff of
dust too.

**Ricochets by angle** (tracers.js `ricochetChance`): never square on, most
often skimming, by surface: `f * clamp((0.75 - cos) / 0.65)^1.4` with `cos`
= |round . normal| and `f` armour 0.9, metal 0.85, ground 0.75, stone 0.6,
water 0.45, wood 0.2. So a round 3 deg off the ground glances 75 % of the
time, at 17 deg 45 %, at 30 deg 20 %, past about 45 deg never. A glance is a
glowing streak along the reflected way, scattered a little and slower, and
may glance once more. A tracer round glances itself where it lands
(tracers.js, the cast it already makes: what it struck and its face); an
untraced round glances at its impact (the human's and the hulls' through
`guns.onImpact`, the round's own `dir` at the hit, round-impact.js; the
bots' hitscan rounds cast against the world once a round within 220 m).
The human's tracers leave the glance to the round's impact, so nothing
glances twice.

**Shrapnel.** A blast (every splash, `guns.onImpact`) throws 46 fragments
(scaled by its radius), thin hot streaks every way but straight down, out to
30 m, each cast against the world so a wall or a floor stops it; where one
strikes it sparks and puffs a little dust. At the blast, 40 sparks and a ring
of dust. A hull blowing up (vehicle-wrecks.js `wreckVehicle`, `hullBurst`)
throws 130 fragments out to 95 m, 110 sparks, 34 dust puffs and a big flash.
Measured: a Panzer IV and a T34 destroyed with `__damageVehicle` threw 130
fragments and 110 sparks each.

Two point draws (sparks, dust, each point its own size through an `aSize`
attribute); the fragments are tracers.js streaks (up to 1024 on the page).

**Off the struck face** (play test 4). A shell on a tank's side or a wall
burst in a sphere from its point: half the fragments went into the hull or
the wall and "struck" at once, and the dust ring hung in the air. Now a
blast carries the face it struck (`guns.onImpact`'s `normal` and `family`):
fragments leave its side only (one aimed into it is mirrored off it), the
sparks and the dust come off it (a ring on the ground, a cone off a wall,
little dust and more sparks off armour), and a burst with no face (a shell
at the end of its life) takes the ground just under it, or raises no dust at
all. A fragment's strike puffs a hand-sized wisp, a round's half a metre,
grey-brown and darker than the haze: the first cut's dust was one 1.5 m
size for everything, light grey, and every fragment that landed left a
white ball.

## Smoke sprites in squares (play test 4)

Every effect sprite blended at src ONE (effects.js: a burning hull's smoke
at One/InvSrcAlpha, additive fire at One/One) relies on its clear texels
being black, adding nothing. The fog chunk mixed every texel toward the fog
colour, the clear ones too, and the post chain's height fog made that grey
enough to see: the whole quad of each puff. Such a sprite now carries
`BF_FOG_ONE` and is fogged by its blend (combat-light.js): an additive one's
light fades into the fog, a premultiplied one's fog is weighted by its own
alpha.

## Smoke that stays, hot barrels, muzzle sparks (`battle-smoke.js`)

The owner asked for the fog of war. Every blast leaves its smoke hanging
where it burst for 20..30 s: 12 puffs (scaled by the splash radius, 22 for
a hull blowing up, 25..35 s), pushed out from the blast and slowing, then
drifting on the air's wind (ambient-particles.js `wind`, run on every level
now) and rising slowly, each growing from 2 to 9 m, in fast, a long hold, a
slow thinning. Camera-facing quads in one instanced draw (a point sprite's
size cap is under a 10 m cloud), toned to the level's haze but darker, faded
at the eye and into the fog. Up to 700 puffs.

A gun run hot smokes out of its barrel: past half its heat a wisp rate that
grows with it, a heavy darker plume in its overheat lockout. Every gun group
the page fires (`guns.onShot`: an emplaced MG42, a hull's, the human's hand
weapon at a point before his eye) and every bot's hand weapon near the
camera, read off their own `FireState`.

A machine gun's round throws a fan of spark streaks out of the muzzle 30 %
of the time, an SMG's 15 % (map.html `MUZZLE_SPARKS`, impact-sparks.js
`muzzle`): a dozen or so at 6..18 m/s for 0.08..0.24 s in a narrow cone,
their streaks at 0.45 of a blast's (10..35 cm, thinner), gone within a metre
or two. The first cut flew two dozen at up to 44 m/s for half a second with
2 m streaks: too big and too far (play test 8). A blast's and a fragment's
sparks keep their size.

**Sparks are streaks** (impact-sparks.js `SPARK_STREAK`). Drawn as round
points they read wrong, there being no motion blur (play test 7): every
spark (an impact's, a fragment's, a muzzle's) is now a thin ribbon facing
the eye from where it was 45 ms ago to where it is, 4 cm to 2.6 m long, at
least 1.1 px wide, bright at its head, gold cooling to deep orange, in one
instanced draw.

## Rounds through walls (bot-referee.js `lineOfSight`)

The death cam showed bots killing the human through walls. A bot's round
met his capsules and then asked `lineOfSight`, which sampled the surface
height at most ten points along the line: on a 100 m shot a wall half a
metre thick fell between two samples most of the time. It is now the
world's own ray (`collider.cast`), stopping 0.2 m short of the body
(`LOS_SKIN`); the heightfield sampling stays for a collider without one.

## Also in this round

- **The stationary MG42 flashing chrome.** Its barrel (`mg42_r.dds`) has
  the level's `envmap` reflection, masked by the texture's alpha (224..255
  here: at most 12 % mirror). The page's mask was `diffuseColor.a`, the
  alpha times the material's opacity, and a destroyed hull's wreck fades
  its opacity out (`vehicle-wrecks.js` `fadeNode`): the fading gun turned to
  a mirror. The mask is now the texel's alpha alone (`level-shading.js`).
  Not reproduced live (the fade runs near the end of a wreck's life); the
  owner saw it again (play test 4), so the mask is now the map sampled
  again in the shader (`bfEnvMask`), the engine's own SELECTARG1(TEXTURE):
  nothing that touches the material's alpha or opacity (a fade, a tint a
  pass lays on, vertex colours) can reach it. `mg42_r.dds` has no texel
  under alpha 160, so the most it can reflect is 37 %. A gun drawn with no
  texture (a download that failed) is flat white-grey, not a mirror.
- **First-person idle to run.** The arms' clips cross-faded with three's
  `crossFadeFrom`, which fades the old clip from 1 and the new from 0
  whatever they stood at, so a change inside a fade (idle, walk, run in the
  first second; a stop mid-stride) jumped. `arms-rig.js` `blendInto` fades
  every weighted clip out over its share of the time and the new one in from
  the weight it has. The fade times are the rigs' own `morphFactor`s (idle
  1.4 s, walk and run 2 s).

Not verified by eye in a live round: the browser pane was hidden through the
check (the page drew about one frame a second), so the frame cost of a full
fight with flashes, tracers and the air is the owner's to read with
`&perf=1`. Checked: 49 of 51 fogged programs carry the flash (the other two
are the water's own shader, unlit by it), a blast lights a doorway and the
street outside orange, tracer counts per weapon (5 MG rounds: 1 tracer,
2 rifle rounds: 2, a medic's pack: none).

## No flash off a blade (2026-11-13)

The owner: "using the knife emits light". The knife's stab is a FireArms like
any gun. Its round is a `bullet` (`KnifeProjectile`, 50 m/s, 0.07 s), so
`flashKindOf` lit it as a rifle shot. A round whose template names a knife,
a bayonet, a stab or a melee now gives no flash. That covers the vanilla
knives, Secret Weapons' thrown `CommandoKnifeThrowProjectile` and the
bayonets. Bots never flashed a blade, because `isFirearm` (`tracers.js`)
already skips them.

Checked on El Alamein as the British assault:
- Holding the knife with the trigger down for 1.5 s lit no combat light.
- The Bren lit one.
- `flashKindOf` gives no flash for both knives, `rifle` for the Colt and
  `mg` for the Bren.

## Ash and embers in the sun tuner (2026-11-16)

The owner: "integrate this effect together with the &suntune=1 ... I wanna add
this effect to a couple of different other maps", and embers ("tinders") that
"glow in different colors and disappear at various times randomly as the
flame dies midair, and sometimes it goes through the terrain ... keep it
simple", both with "drop rates, wind, gust etc just like snow and rain".

- **The tuner's ASH AND EMBERS section** (`ambient-particles.js`
  `mountAirPanel`, under WEATHER). It has Ash and Embers buttons and these
  sliders:
  - Ash: rate, size and fall.
  - Embers: rate, size, rise and life.
  - Its own wind: speed, direction and gusts.
- **Saved per level.** The settings are `AIR`, saved in the level's row as
  `air` beside `weather`: a change saves it, Copy hands it over, and "Level's
  light" puts the built row's back. A level without a row gets its own air
  (`setAir`): Berlin's ash and embers at their old amounts (4000 flakes, 260
  embers: rates 0.33 and 0.09), every other level none. With the lab off
  (`?gfx=0`) the level's own air still runs. `?ash=0` still turns it all off.
- **The embers, rewritten.**
  - Each one glows for part of its life (up to `emberLife` s, spread to
    half), then dies in the air at a random point between a third of the way
    and the end. It cools toward red as it dies and comes back somewhere else
    in the box.
  - Colours run deep red to orange to yellow by ember, with a flicker.
  - Some rise hard, some drift, a few sink.
  - They light nothing; the glow is the bloom's (values past 1). Nothing
    collides, so some pass through the ground.
- **One wind on every level.** The wind the smoke and the plumes drift on is
  this section's on every level. Its direction defaults to the level's old
  heading from its name, now measured as the weather's is (toward, degrees
  from +Z toward +X).
- Checked: Berlin loads muted with both on at the old amounts and the section
  filled in, with no errors. The look is the owner's to judge.
