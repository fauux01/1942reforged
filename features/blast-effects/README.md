# Blast effects (local mod, viewer-4x)

The owner, 2026-12-04: a request to remake the explosions, which felt anticlimactic, with strengths by source (grenade, vehicle, tank, aircraft bomb, tank and naval shells), fires left around the blast and smoke rising from exploded vehicles.

Code: `viewer-4x/blast-fx.js` (the drawing), `viewer-4x/blast-tiers.js` (the
tier table, the classifier, the switch; no imports),
`viewer-4x/blast-volume.js` (the near fireball as a volume),
`viewer-4x/blast-flame.js` (near flames as volumes), `viewer-4x/blast-fog.js`
(the game's fog on all three), the atlas
`viewer-4x/ui/assets/fx/blast-atlas.webp` baked by
`tools/bf1942-models/make_blast_atlas.py`, and the explosion flipbooks
`viewer-4x/ui/assets/fx/blast-flip.webp` packed by
`tools/bf1942-models/make_blast_flipbook.py`. Wired in `map.html` (`blastFx`,
`guns.onImpact`, `hullBurst`, `wreckFire`), `round-impact.js` (the retail
skip), `vehicle-wrecks.js` (the wreck's fire), `battle-smoke.js` (a `shade` for
its hanging cloud) and `combat-light.js` (a `fire` light). Test:
`tools/bf1942-models/tests/test_blast_tiers.py`.

`?blastfx=0` turns it all off: retail's bundles play whole again and the other
layers (light, hanging cloud, shock wave) go back to sizing by splash radius.

## What was there

Every blast already had: retail's bundle (its `e_explani06` fireball, an
`e_fire4` glow, pale `e_smoke5` / `e_muzs*` clouds, dirt sprites), the light
(combat-light.js), battle-smoke.js's hanging cloud, shock-waves.js's ring on
big ones, impact-sparks.js's shrapnel, the view's shake and the lens mud.
Looked at from 40-70 m on Bocage, a grenade was a beige blob, a 1000 lb bomb a
white glow the size of a house with a faint ring, and both looked alike apart
from size: the glow and the hanging cloud are lit near white (the level's light
is about 1.0 by day, and the cloud's shade was 1), and the bloom spread them.
Every hull blew up the same way and its wreck stood cold.

## The tiers

`classifyBlast(record)` names a blast from what `guns.onImpact` already has, in
this order: the projectile's template (now on the record, `projectile`), its
splash damage material (`material2`), the splash radius last. The radius alone
cannot do it: a hand grenade's splash is 15 m, the same as a Priest's, a
Katyusha's and the Yamato's 15 cm gun, and a Tiger's is 10 m.

| Tier | Vanilla rounds (template, material2, radius) |
|---|---|
| grenade | Grenade{Axis,Allies}Projectile 205/15, SMineProjectile 205/10, LandmineProjectile 232/4 |
| rocket | BazookaProjectile 200/4 |
| tankShell | Tiger, Sherman, PanzerIV, T34, T34-85, Chi-ha 206-207/10, M10 207/15, Pak40 134/10 |
| artillery | Priest, Sexton, Wespe 201/15, KatyushaRocket 201/15, ExpPackProjectile 204/12 |
| shipShell | Fletcher, Hatsuzuki 208/10, YamatoMedium 208/15, YamatoFat and POW 209/20, Defgun 208/12; torpedoes, depth charge and floating mine (drawn as water) |
| bomb | DiveBomberBomb, FighterBomb 202/20 |
| heavyBomb | HeavyBomberBomb 204/30 |
| flak | Flak38, AA_Allies, Carrier_AA, and the Yamato's and POW's AA rounds 199 |
| none | SmokeGrenadeProjectile, rounds with no splash |

Hulls (`vehicleTier`, by the drive's `rootKind`, else the template's name):
`vehicleLight` (jeeps, cars), `vehicleTank` (tanks, half-tracks),
`vehicleShip`, `vehiclePlane` (in the air: no ground layers, no hanging cloud,
as the owner asked on 2026-11-22), `gunMount` (a mounted gun: the AA guns,
field and coast guns), and none for a stationary machine gun.

Mounted guns (2026-12-04). They were `vehicleTank`, so a dead MG-42 nest
blew up like a tank, left three ground fires and burned for a minute: the
owner, far too many flames to be realistic, likely from the static machine guns. Retail's objects.con: `Stationary_mg42` and `Stationary_browning`
carry no explosion, no armour effect and no wreck; the Flak 38 and the
allied AA gun throw their scrap and `e_ExplGas` and are gone at once
(`timetoliveafterdeath 0`). So a stationary MG (kind `gun`, or a name
starting `Stationary`, and an MG's name) gets nothing: map.html `hullBurst`
returns before its sparks, smoke, deafening and blast, and no fire starts.
Any other mounted gun gets `gunMount`, a small burst of scrap and gas, with
no ground fires and no burn. Checked on Berlin: `Stationary_mg42_2` killed
by `__roundHit` spawned no particle and no fire.

Nor does a dead stationary MG hurt the men round it any more (the owner:
"No, remove it"). vehicle-hits.js `hullDeathBlast` gave every hull's death
retail's 8 m (up to 80 % of a man's hit points); the MGs' objects.con has no
`explosionRadius`. vehicle-wrecks.js passes what the hull was, and map.html
skips the blast for a hull whose tier is none. (The Flak 38's and AA gun's
con have no `explosionRadius` either; they still hurt, unasked.)

Each tier (`TIERS` in blast-tiers.js) sets the size and count of each layer:

| Tier | Fireball (m) | Dirt up (m/s) | Dust ring (m) | Smoke column (m, life s) | Ground fires |
|---|---|---|---|---|---|
| grenade | 3.2 x3 | 7 | 5 | 1.5-5, 5-7 | none |
| rocket | 3.6 x3 | 7 | 5 | 1.5-5, 5-7 | none |
| tankShell | 5 x4 | 12 | 8 | 2.5-8, 7-10 | 1 in 4 |
| artillery | 7 x5 | 15 | 11 | 3.5-11, 9-13 | 2, mostly |
| shipShell | 9 x6 | 21 | 15 | 5-15, 11-16 | 3 |
| bomb | 11 x7 | 18 | 16 | 6-16, 12-17 | 3 |
| heavyBomb | 16 x9 | 24 | 22 | 8-22, 14-20 | 5 |
| vehicleTank | 8 x7 | metal | 10 | 4-13, 10-14 | 3, and the wreck burns |
| gunMount | 4.5 x3 | metal | none | 2-5, 3-5 | none, no burn |

## The layers

All are camera-facing quads from one atlas (4 x 4 cells of 256 px):

- **Flash**: one white-hot card, 0.1-0.25 s.
- **Fireball**: 2-9 sprites of an eight-frame flipbook (cells 0-7), offset and
  staggered, rising as they cool. The cell's G channel is temperature; the
  shader maps it through a black-body ramp and cools it with age, so a ball
  goes white-yellow, orange, red, then to soot that covers what is behind it.
- **Light**: combat-light.js's `blast` or `big`, scaled by tier (it was `big`
  for any splash of 9 m or more, so a grenade lit like a tank shell).
- **Sparks**: glow sprites stretched along their screen-space velocity, on
  ballistic arcs that end where they land (the landing time is solved at
  spawn).
- **Dirt column**: brown smoke-cell sprites thrown up in a cone (off the wall
  for a blast on a wall), falling back under gravity and eroding.
- **Clods**: debris-cell sprites (grey metal for a hull) on arcs to the ground.
- **Dust ring**: puffs launched outward along the ground with strong drag, so
  they roll out to the tier's reach and stop.
- **Smoke column**: dark puffs born over the first seconds at the crater and
  rising on buoyancy, drifting on the level's wind (ambient-particles.js), lit
  orange from below for a moment. Born staggered, so the column stays rooted
  to its crater instead of lifting off as one cloud.
- **Ground fires**: artillery and up leave 1-5 small fires round the crater
  (not on water), each 4-25 s of flame, a little smoke and embers.
- **Water**: a blast at the water's surface draws a white spray column and no
  fire. **Air** (4 m or more over the ground, or a plane dying in flight):
  fireball, sparks and a puff, nothing on the ground.

Retail's bundle still plays, less the emitters `RETAIL_SKIP` names (the
explosion bundles' `*_flash`, `*_Cloud`, `*_Smoke`: the glow and the pale
clouds); its flipbook fireball, dirt, sparks, stones and shock-wave meshes
stay. battle-smoke.js's hanging cloud is kept, sized by the tier
(`linger`) instead of the radius, and drawn dust grey (`shade` 0.28) instead
of near white. shock-waves.js's ring runs for the tiers that set `shock`.

## Near, middle, far (second pass, 2026-12-04)

The owner, the same day, after the first pass: the flames were not yet good enough, and suggested mixing methods by distance: volumetric close to the camera, 2D sprite emitters further out, and plain 2D sprite animation furthest away.
They sent two rendered explosion flipbooks (`Explosion01-flipbooks.zip`,
`Explosion02-flipbooks.zip`, CC0 by their account) and three projects to
look at.

**Source of the two sheets** (the owner, 2026-12-04), Unity Labs' free VFX
assets, CC0 by the owner's account:

- https://unity3d.com/files/labs/downloads/vfx/assets01/Explosion01/Explosion01-flipbooks.zip
- https://unity3d.com/files/labs/downloads/vfx/assets01/Explosion02/Explosion02-flipbooks.zip

**The projects.**

- `dgreenheck/threejs-fire-pro` (MIT): a real fluid simulation on the GPU,
  raymarched. It needs WebGPU, three r185 and compute shaders; this game is
  WebGL2 on three r169, and one effect takes the GPU a fast machine has. Not
  in the game; usable offline, to render sheets.
- `richardmonette/three-vdb-loader` (MIT code): plays OpenVDB / NanoVDB
  sequences as 3D textures, raymarched, in WebGL2. It would run here, but
  every blast on screen needs its own 3D texture streaming its own frames,
  and its demo fire ("oil fire", 74 x 91 x 79, 192 frames, 31 MB) states no
  source for its data. Not used.
- `@wolffo/three-fire` (MIT, threefire.netlify.app): a box raymarched
  through noise, GLSL, cheap. The right shape for flames close up: used as
  a technique (blast-flame.js, below), written for this page, not copied.

**What it does now.** Each blast picks its form once, when it goes off:

- **Card** (any distance): the main fireball is one of the owner's two
  rendered explosions (`MODE_FLIP` in blast-fx.js), a dirty HE burst for
  shells and grenades, a round fuel ball for vehicles and bombs, plus one to
  three smaller ones round it for the big tiers. 25 frames crossfaded over
  the card's life (2.2 s for a grenade to 4.5 s for a heavy bomb), mirrored
  for half, rolled a little, upright.
- **Volume** (blast-volume.js), where it pays: a sphere raymarched in its
  fragment shader, 32 steps through a 64^3 noise texture, growing, rising
  and billowing, hot in its core and cooling to dark smoke lit on its top.
  It replaces the main card of a tank shell or bigger.
- The other layers (flash, sparks, dirt, ring, column, ground fires) are the
  same for both.

**The sheet.** `tools/bf1942-models/make_blast_flipbook.py` reads the EXRs
(half float, HDR: smoke under 0.3, fire to 600; their channel list is
declared 18 bytes short, which Blender's reader refuses, so it walks the list
itself) and writes `viewer-4x/ui/assets/fx/blast-flip.webp`, 2048 x 2048,
8 x 8 cells of 256 px with an 8 px gutter (the source's 204.8 px cells are
not whole pixels and would bleed into each other under mipmaps). Channels: R
density, G temperature (log of the emission), B the smoke's own light (from
the blue channel, which an ember's orange light leaves alone, normalised per
sheet). The shader runs G through the same black-body ramp as the rest of the
fire and lights B with the level's light, so a near volume and a far card
are the same colours, and the smoke darkens at night. Lossless WebP, 1.5 MB.
The source zips are not in the repo; the script names what it reads.

**What a volume costs, and the rule.** In the pane, at 2048 x 1536, one GPU
timer query around the whole frame with the volumes shown and hidden: a tank
shell at 55 m (5 % of the screen) added about 1 ms, a bomb at 55 m (26 %)
about 2 ms, and two bombs at 30 m filling the screen 13.5 ms on a 14 ms
frame. The cost is the screen it covers, not the distance. So a ball is a
volume only while it covers 1.5 % to 20 % of the screen, at most two at once
and 30 % of the screen between them (`BLAST_FX.volume`); nearer or bigger
ones are cards, which cost almost nothing. The pane's GPU readings move by
3 to 6 ms between runs, so the allowed cases measured 0 to 2 ms and no finer.

`?blastflip=0` brings back the procedural fireball; `?blastvol=0` makes every
blast a card.

Warm-up: the volume's two materials (outside, depth-tested; inside, its far
side untested) are made with each slot and compiled at the level's warm-up
through visible stand-ins (`prewarm`; three's `compile` walks only what is
visible, and the slots are hidden until used). The camera walking into a ball
swaps the material and compiles nothing. The atlas, the flip sheet and the
noise are uploaded when they load (`initTexture`), not at the first blast.
Checked on a fresh Bocage load: the first volume and the walk into it added
no program and no texture.

**Tuned on Berlin** (2026-12-04; the owner: Bocage is overexposed in
general, so its look is no guide). On Berlin's street the volume showed a
sparkle in its hot phase and red flakes as it cooled: the noise had a third,
finer octave and a hard rim, and the ramp's cool end is a pure red. Now two
octaves at a lower frequency, a soft rim, the embers fading under the smoke
(`smoothstep(0.12, 0.45, heat)`), and smoke as light as the sheet's.

**Fog** (the owner, 2026-12-04: distant fires should take both ground fog and distance fog). The cards, the volume and the flames had
a distance fog of their own (the scene fog's near and far) and no ground fog
or height fog. They now run the game's own fog chunk (post-fx.js
`installHeightFog`: distance, height and, for late effects, the ground fog
between the eye and the point) through `blast-fog.js`. They write
premultiplied colour, which the chunk takes as such under `GF_PREMULT` (the
ground fog's light weighted by the cover) and `BF_FOG_ONE` 2 (the distance
fog's colour weighted by the cover, and no sun shadow: this is light, not a
lit surface): (colour, cover) comes out as colour x what the fog lets
through + the fog's light x cover. The volume and the flame take it at their
centre; the cards per vertex. Checked on Berlin: a blast at 100 m is muted
and its smoke goes into the haze as the buildings at that range do; a heavy
bomb at 250 m, seen over the roofs, is a dim dome in the same haze as the
level's own smoke plumes, not gone.

## Near flames (third pass, 2026-12-04)

The owner: the flames were not yet good enough. A burning
wreck's or ground fire's tongues are cards; from a few metres they read as
flat. The nearest four fires within 70 m (`BLAST_FX.flames`) were drawn as
volumes instead (blast-flame.js; since the sixth pass, every fire, below): an upright box, raymarched in 28 steps
through the shared noise texture scrolling upward, licked sideways more the
higher it goes, coloured by the same black-body ramp, mostly light with a
little soot near the tips. A fire burns for up to 80 s while the camera
moves, so its form is not picked once: its volume fades in and its tongues
out (and back) over about half a second as it enters or leaves the nearest
four (`s.vol` in `stepSources`), so nothing pops. The embers, smoke column
and light are the same either way.

How it got its shape, all on Berlin, 2026-12-04, from the owner's notes:

- One tapering column, then a field of thin tongues: a small flame scaled up on a big vehicle fire. The size of everything inside it (eddies,
  billows) is now fixed in metres, so a bigger fire has more of them, not
  bigger ones; the far sprite tongues follow the same rule (their number
  grows with the fire's size, their height with its square root).
- "Pulsating strength instead of a bonfire ... gasoline burning is more
  violent upwards", with a photograph of a burning tank: orange billows over
  and past the hull, black smoke out of their tops. It is now a mass, wide
  at the foot and spreading as it climbs, nearly opaque through its radius,
  orange more than yellow (its heat is capped below white), cooling into
  soot at the top. It surges: a gust throws it up and it falls back, about
  three times a second, out of step from one part of it to the next. (The
  first try changed 35 times a second, a flicker: the noise has 64 cells to
  a unit, so its time rate is cells over 64.)
- "Too big and animating too fast ... still looks like a campfire, like the
  shape of the flame. Scale it down", and "explosions are more important
  than flames after the vehicle is dead": the one mass (2 x radius, 5 x
  height) read as a campfire cone. It is now three plumes, placed from the
  fire's seed: a strong one near the middle and two weaker ones off it, each
  a narrow column that tapers to a point, rising and falling on its own
  slow clock (about one heave in three seconds, out of step with the
  others), all leaning down the wind. The fire is 1.3 x the tier's `flames`
  in radius and 3 x in height (a tank's about 1.8 m by 4 m at full
  strength), a ground fire's 0.9 x and 2 x; the noise moves at a third of
  its old rate. The sprite tongues shrank with it.
- "Why does the flames go sideways now? ... shouldnt they always go
  upwards?" (2026-12-04, a burning Hanomag on Berlin): the plumes leaned
  0.18 x the wind a metre, which in Berlin's breeze laid them over by about
  40 degrees. They now stand straight up; the smoke over them still drifts.
  A wreck's flame starts 0.6 m over its origin (`offsetY`), inside the hull,
  where it had started lower. And a dying hull's ground fires land beside
  it: `vehicleLight` 2.2 to 2.6 m out, `vehicleTank` 3 to 3.8 m (`out` in
  the tier's `ground`); spread from the middle, some had burned under the
  half-track's belly and licked out between its wheels.
- "Like an overlay ... the same shape no matter what part of the vehicle
  blocks the view": the volume was depth-tested at its box's face only, so
  the fire behind and inside the hull drew over it. Every ray now stops at
  the world's depth (blast-fog.js `sceneRayLimit`). post-fx.js `lateDepth`
  gives it: with MSAA, the frame's own depth texture (three resolves into it
  after each pass, and it is bound to nothing being drawn); without, one
  blit of the frame's depth into a texture of its own (reading the attached
  one would be a feedback loop), only while a flame or fireball is drawn.
  Off the frame's target (the scope's picture) there is none, and they draw
  as before. The fireball volume takes it too. Checked both ways: with and
  without MSAA (`?postaa=1`) a fence inside the fire's box cuts it, and the
  turret and gun stand dark against the flames behind them.

Cost: a burning PanzerIV filling about a third of the pane (2560 x 1600)
with three ground fires round it first cost 20 to 28 ms of GPU (timer
queries, flames shown and hidden). Now 20 steps (the mass is nearly opaque,
so rays stop early), the surge read once a ray, the noise in two octaves
plus one fetch, and no fetch where even the noise at its most could not
reach: about 2.5 ms in the same view (three pairs: -0.6, +5.7, +2.4 ms; the
pane moves 3 to 6 ms between runs). The three-plume flame, smaller, is below
what the pane can tell apart: a tank fire and three ground fires, close,
gave -7.4, +5.0 and -4.5 ms (flames shown minus hidden).

Warm-up. The first volume and the first flame each compiled a program at
their first use, a hitch. Two causes: three's `compile` skips invisible
meshes (fixed by visible stand-ins, as for the volume), and the late pass's
ground-fog defines (`tagLateFog`) were not on the pools when map.html's
warm-up compiled them, so the variant compiled there was never the one drawn.
The pools are now tagged before they are compiled (map.html, the late-pool
warm). That fix covers every pooled late effect, not only these. Checked
again on Berlin after the fog change (which changes every blast program):
the six blast programs (cards' two passes, volume and flame inside and out)
were compiled at the warm-up; the first tank shell as a volume, the first
two flames and walking into a flame and a ball added none (the two programs
that did appear were a soldier kit's, streaming).

Every fire a volume (2026-12-04). The tongues past the nearest four were a
still picture growing and shrinking (the owner: drop the first flames; the new one was starting to look good). Now the nearest 16
fires within 450 m, as far as a fire is drawn at all, are volumes, and no
tongues are drawn (a seventeenth fire has its smoke, embers and light but
no flame). A far fire is a few pixels of volume. Checked on Berlin: six
fires from 15 to 215 m, all six volumes, the far ones small plumes in the
haze; flames shown minus hidden -3.4, -6.4, -2.6 ms, within the pane's noise.

`?blastflame=0` keeps every fire as tongues.

## Burning wrecks

`wreckVehicle` (vehicle-wrecks.js) starts a fire on the wreck's node
(`page.wreckFire`, blast-fx.js `burn`): flames (the volume above; tongues,
cells 12-13, only under `?blastflame=0`), a thick column of black smoke rising and leaning on the wind,
embers, and a `fire` light re-lit seven times a second (low power, 13 m, so
it does not outbid muzzle flashes for combat-light's eight slots). It follows
the node, so a sliding or sinking wreck takes its fire along; under the water
it goes out. A plane shot down in the air burns only once it is down
(`landWreck`), and modestly (`PLANE_WRECK_BURN`).

Retail takes a wreck away 10 s after its death unless its template says
otherwise (after-death.js; the Tiger, Willys, Kubelwagen, Fletcher, B-17
and Bf 109 checked carry no `timeToLiveAfterDeath`, so 10 s). The fire is not cut
off with it at once: `clearWreck` calls the fire's `stop()`, and its spilt
fuel burns down on the ground where the wreck lay, for up to 6 s more
(`BURN_AFTER`). It was 18 s, and at the height of the hull's origin (0.6 to
1.4 m above the street on Berlin's tanks): the owner saw flames floating in the air after a wreck went. `orphan` now drops the fire to the ground under
it (the level's ground height, if it is within 3 m below; otherwise 0.7 m
below the origin). The owner then saw it vanish as soon as the wreck despawned: it dropped in one frame and shrank as it went. Now
it eases down to the ground over about a second and keeps its size, its
strength fading from what it was to nothing over the 6 s (`dropTo`,
`kFade` in `stepSources`). Checked on Berlin with a PanzerIV wrecked by
`__roundHit`: at its despawn (wreck age 9.6 s, hidden) the flames settled
on the street and burned down there.

## Fire hurts (2026-12-04)

Not retail: BF1942's fires are effects only. The owner asked for it: flames should hurt bots and players, perhaps half of what barbed wire does.
Wire bills 5 HP on the touch and 5 more each second a man stays in it
(OBS-6); a fire bills 2.5 the same way (map.html `FIRE_DAMAGE`,
`fireContacts`, after the wire's billing each frame, on the world's ticks so
it keeps game time). A man burns when his feet are within 0.8 of the
flame's drawn radius of the fire's middle and his 1.7 m overlaps its height,
while it burns at a fifth of its strength or more (blast-fx.js `burningAt`,
the sizes `stepSources` draws, wherever the camera is). Every fire counts:
wrecks', the ground fires blasts leave, and a wreck's fuel burning down
after it is gone. A soldier has 30 HP, so standing in a fire kills in about
12 s, wire in about 6.

- On foot only: a man in a seat is his hull's to hurt.
- A bot goes through `referee.applyDamage` (his grunt, death, kit drop, kill
  feed); the human's drop and death go through the watch a fall's do. As for
  wire, the kill goes to whoever last hit him, and the fire raises no
  incoming-fire event.
- Only in the page's own game: in a room each page draws its own fires,
  which no other page sees, so none bills there.
- The bots do not know fire is there: they walk through it as their route
  takes them.

Checked on Berlin with two bots: a fire lit at the human's feet took
2.5 HP at once and 2.5 a game second after (the red wash showed); one lit
at a bot's feet took 2.5 and the bot walked on out of it.

## Cost

Every particle is written once, at birth, into a ring of 8192 instance slots
(six vec4 attributes); only the slots written that frame are uploaded
(`addUpdateRange`). The vertex shader works out position (closed-form drag
toward the wind plus gravity or buoyancy), size, alpha, flipbook frame and
stretch from the particle's age. Per frame the CPU sets a handful of uniforms
and runs the fire sources (at most 48, each a few emissions a second). Two
draws: smoke, dirt and clods premultiplied, then fire and glows on top. A
heavy bomb is about 200 particles, a tank shell 80, a burning wreck about 60
alive at a time; a dead slot costs only its four vertices, which the shader
moves off screen. Beyond 150 m a blast throws 60 % of its clods, sparks, dirt
and puffs, beyond 350 m 35 % (the fireball is whole at any range).

Bench (`node tools/bf1942-models/bench_63.mjs --map <level> --runs 1 --ab`,
the `blast fx` switch in map.html's bench toggles):

Kursk, 2026-12-04, one run, 1920 x 1080, the 63-bot scenario: the switch
measures 0 ms (spread -0.6 to 0.8 ms; the `nothing switched` control is
0.3 ms), 70.8 fps on and off, 452 / 432 draw calls on / off (the `nothing
switched` pairs themselves differ by 3, and by tens between rows, so the 20
is mostly the fight's own variation; the layer itself is two draws). Whole
run: 55.6 fps, 14.6 ms frame, fx tick 0.12 ms. The fight was light (7 kills
in the measured round) and the bench records no blast count, so this is the
cost of the layer with few blasts in it, not of a barrage.

Spawn cost, timed in the page (20 blasts each, Bocage): a grenade or tank
shell 0.035 ms of CPU, a heavy bomb 0.08 ms, a tank's death 0.04 ms. With
the ring full (8192 slots live, 48 fires) nothing broke; the oldest slots are
overwritten. The GPU cost of a full ring (fill rate of large smoke cards at
1080p) is not measured: the pane runs at dpr 2 and a few fps, which says
nothing about it. Measure it with a barrage scenario if it ever shows.

Second pass, the same day, Kursk `--ab` with the flipbooks and the volumes:
the switch measures -0.2 ms (spread -5.5 to 0.2 ms; `nothing switched` 0.4,
spread -0.6 to 1.7), 64.8 / 64.5 fps on / off, 506 / 503 draw calls. One
pair cost 5.5 ms with it on: a volume in front of the bench's camera, or the
fight's own noise; one run cannot say which. Whole run 57.8 fps, 15 ms frame,
fx tick 0.14 ms. As before, a light fight, not a barrage.

## Hooks (`?shots=1`)

- `__blastTier(tier, metres, side)`: a blast of that tier through the whole
  impact path (light, cloud, shake, lens), on the ground ahead.
- `__blastOnly(tier, metres, side, env)`: blast-fx.js's layers alone.
- `__burnAt([x, y, z], tier, seconds)`: a wreck fire on a bare point.
- `__groundFire([x, y, z], size, seconds)`.
- `__blastFx()`: particles spawned, slots, fires burning.
- `__blastConfig`: `BLAST_FX` and `TIERS`, live.

## Assets that would make it better

The procedural atlas is good enough at play distance; close up it shows that
its fireball is one noise cloud scaled through eight frames, and its smoke is
four still shapes. These would lift it, and none can be made well from noise:

1. **Fireball flipbook**: done with the owner's two sheets (second pass). More
   variants help (a ground burst throwing dirt, an air burst), and the EXR is
   what made the split into heat and smoke possible: send an EXR or another
   HDR format with any new sheet, not only the TGA or PNG. The two sheets'
   source is recorded above (Unity Labs' VFX assets).
2. **Smoke flipbook**: a billowing puff from small to large over 8 x 8 frames,
   2048 x 2048, greyscale plus alpha. Ideally with a matching normal-map sheet
   (same layout, RGB normals) so it can be lit by the sun and by the fire.
3. **Dirt and debris burst**: a column of thrown earth, 4 x 4 or 8 x 8 frames,
   1024 or 2048 px, RGBA.
4. **Fire loop**: a looping flame, 8 x 8 frames, 1024 x 2048 (taller than
   wide), RGBA, for wrecks and ground fires.
5. **Scorch decal**: a blackened crater mark seen from above, 512 x 512 RGBA,
   two or three variants (not drawn today; it needs a ground-hugging decal).
6. **Sounds** (WAV, 48 kHz, mono, 16- or 24-bit): a close and a distant
   version for each tier (grenade, tank shell, artillery, naval shell, bomb,
   heavy bomb, vehicle with a secondary cook-off), a 10-20 s seamless loop of
   a burning vehicle (crackle, pops), and debris falling back (a few
   one-shots). The game's own blast sounds stay as they are now.

Sources that license sheets for game use: the free JangaFX EmberGen sample
packs, Unity's and Unreal's free VFX sample content (check each licence for
redistribution on the web), or a sheet rendered in EmberGen or Blender's
Mantaflow from a scene we own. Give any of them the same 4 x 4-in-1024 layout
and channel meaning, or send them as they are and the loader can take a
second sheet.

## Open

- The volume drawn at half resolution and composited: it would let a ball
  that fills the screen be a volume too, at a quarter of the cost.
- The coverage rule is applied when a blast goes off. A player who walks or
  zooms into a live volume gets the full-screen case (13.5 ms in the pane)
  until it ends, 2 to 4 s; half resolution would cover that too.
- The near flames' cost on a slower GPU; below the pane's noise here for a
  close tank fire. Half resolution would cut it.
- The fog chunk now runs per fragment of every card (it was a smoothstep);
  not measured on a heavy barrage.
- Our own sheets from Blender 5.2 (installed): a fire loop, a smoke puff, a
  dirt burst, more explosion variants, rendered from scenes we own.

- The column and the ring are billboards: seen from straight above they read
  as discs.
- No soft particles (no depth fade against the ground): a big dust ring cuts
  a visible line where it meets a slope.
- No scorch marks on the ground.
- Not tuned on a night level; the smoke takes the level's light as
  battle-smoke.js does, so it should follow.

## Published (2026-12-04)

The owner: "nice publish the changes". `npm run build && npm run deploy` from
`tools/bf1942-models/deploy`: 655 files sent (the blast scripts, `armour.js`,
`map.html`, `vehicle-wrecks.js` and the 4x textures rebuilt by the colour fix;
14,544 already there), Worker version `2a058efe-43b1-453b-946b-239a8bea8857`.
The six scripts and a sample of the textures read back from 1942reforged.com
byte for byte. The build takes the whole tree, so anything else changed and
not yet published went up with it (`post-fx.js`, for one).

## The flame volume at half speed (2026-12-14)

The owner: the new flame animation was far too fast. Both of its clocks are
halved, in `blast-flame.js` (WebGL) and `blast-volume-tsl.js` (WebGPU) alike:
the billows now rise at about 1.3 m/s (noise scroll `uTime * 0.045`, was
0.09), and each plume heaves about every two seconds (`uTime * 0.01`, was
0.02). Shapes, sizes, colours and the sprite tongues far off are unchanged.
That volume is off by default (`?blastflame=1`), so this changed nothing
in play. What a burning wreck or ground fire really draws is the tongues
(`blast-fx.js` MODE_FLAME), and those are halved too, in both renderers:
the flame flipbook loops 1.3 times a second (was 2.6), the size flicker runs
at 8.5 and 14.5 rad/s (was 17 and 29), each tongue lives 1.6-3.2 s (was
0.8-1.6) and the white-hot glow at the foot 0.24-0.44 s rising at 0.3-0.7
m/s (was 0.12-0.22 s at 0.6-1.4 m/s). The emission rates are halved with
them (tongues 5 / 8 a second, glow 6 / 9), so the fire is as dense as
before. Checked in the pane under WebGPU on a burning Kubelwagen on El
Alamein: the same full fire.

## WebGPU pass: sharper fireball, new flipbooks, fragments, draped shock (2026-12-17)

Asked for: the explosions were built under WebGL limits; the volume looked
blurry and low resolution, the flipbook had a light rim, ground fires looked
thin, the ground shockwave stuck out of hillsides like a halo, and blasts
should throw fragments that kick up dust.

- **Volume fireball (WebGPU)** — `blast-volume-tsl.js` samples a 96^3
  tiling noise (`blast-noise.js`: Perlin-Worley billows in R, Worley detail
  in G, built in `blast-noise-worker.js` in about 0.9 s), eroded at the edge
  instead of a soft fade, self-shadowed from above and shaded by slope, and
  lit by the combat flashes near it (`combat-light.js` `flashAt`). Every
  look value is live in `VOLUME_LOOK`. Where a volume is the ball, the extra
  flipbook cards are no longer drawn on WebGPU (they read as dark discs in
  front of it). GPU cost measured by `onSubmittedWorkDone` around a frame:
  2.2 ms at 60 m, 5 ms at 22 m filling the view (the cover rule still caps it).
- **Flipbook rim** — the bright rim was baked into the sheet (smoke shade of
  thin edges about 3x the core's). `make_blast_flipbook.py` now gives density
  under 0.85 the nearest dense pixel's heat and shade, blended in.
- **Explosion02HD** — eight more CC0 flipbooks from Unity Labs (https://unity.com/blog/engine-platform/free-vfx-image-sequences-flipbooks; credited on the CREDITS screen). Explosion01 and
  02 were the same as before; Explosion00 is a smaller, lopsided burst, and the
  `-light` / `-nofire` variants and FireBall04 add nothing the sheet lacks.
  Explosion02HD (the fuel ball at 2048) replaces Explosion02; the sheet is now
  3072^2, cells of 384 (2.5 MB).
- **Ground fires** — Flame03-hollow replaces the noise tongues:
  `make_flame03_flipbook.py` packs its 80 frames (16 x 5 in the source; the
  file name says 16x4) as `blast-flame03.webp`, 8 x 10 cells, R density, G
  heat. Played at 40 frames a second with no size pulse, cards 1.4x bigger,
  blocking 60 % of what is behind them; the smoke above a fire is twice as
  thick and near black (shade 0.12, alpha 0.92).
- **Fragments** — `BLAST_FX.shrapnel`: 4 per metre of the tier's fire (at most
  48) fly out low at 420 m/s; each ray (`level.collider.cast`) that meets the
  ground, a prop or the sea puts a small puff there when the fragment arrives,
  a spark on a prop, and a third are drawn as streaks in flight. No damage.
  `?shrapnel=0` turns them off.
- **Shock on slopes** — the ground skirt (`shock-waves.js`) is draped: every
  column of its cylinder takes the ground height under it each frame, so it
  rolls over a hill instead of sticking out. The dust ring's puffs take the
  slope towards their reach as a vertical speed.

Checked in the pane under WebGPU on El Alamein (tank shell at 22 m and 60 m, a
burning wreck at 14 m, a shock at 40 m whose skirt spans 3.5 m of ground
height). Not checked on a real hill or under WebGL.

## Heat shimmer and shock fronts bending light (WebGPU, 2026-12-17)

Asked for: could WebGPU bend light over flames and at a blast's shock wave.
`heat-warp-tsl.js`, run from `gpu-post.js` `warp()` right after the motion
blur (over the world and the late effects, before the arms and cockpit glass):

- No extra scene. Each frame the page passes the fires burning
  (`blast-fx.js` `heat()`: position, size, strength) and the air fronts still
  racing out (`shock-waves.js` `fronts()`); the nearest 6 of each within
  160 m are projected to the screen, and one quad reads the world through
  offsets worked out from them into `blurRT`, copied back into the target.
- Heat: a column over each fire (1.6 x its size wide, 5 x tall), rising
  ripples, strength `HEAT_WARP.heat` (0.015 uv per uv of column height).
- Shock: a thin ring at the front (12 % of its radius wide), shaped like a
  lens, pushing out ahead and pulling in behind, `HEAT_WARP.shock` (0.15).
- Nothing bends where the world is nearer the eye than the fire or the front.
  The depth target reads 0 where nothing wrote depth (the sky box draws with
  depth writes off), so 0 and 1 both count as the far plane; before that fix
  the gate hid every bend against the sky.
- Nothing drawn and no cost when no fire or front is in range. `?warp=0` turns
  it off; `HEAT_WARP` is live from the console (`await import('/heat-warp-tsl.js')`),
  `debugDepth: true` paints the distance it reads.

Checked in the pane on El Alamein: a wreck fire at 14 m and a bomb's front at
40 m both bend what is behind them, and the gate holds against the ground in
front of the front. GPU cost not measured (the pane's frame times varied by
15 ms either way). WebGL has none of this.

## Finer shimmer, flames and smoke left sharp (2026-12-18)

The owner found the heat shimmer too large and too wavy, and saw it bend the
flames and the smoke themselves, which made the fire look unreal.

- The shimmer's push was scaled with the column's height on screen, and its
  ripples with the column: a near fire's air rolled in waves metres long.
  Now the push is fixed on screen (`HEAT_WARP.heat` 0.0022 uv, about 2 px at
  1080 lines) and the ripples are fixed in screen pixels (`ripples` 110 across
  the screen's height, square pixels), rising and broken up across. A column
  small on screen (far off) shimmers less.
- The warp ran after `drawLateFx`, so it bent the late effects too. It now
  runs before them (map.html): the flames, the battle smoke and the plumes are
  drawn over the bent world and stay sharp. The fences and wire drawn in the
  same late pass are not bent either.
- Checked on Midway's airfield with a burning point 12 m ahead (`__burnAt`):
  with the push raised to 0.012 for the check, the palms behind the fire broke
  up while the flame and smoke edges stayed sharp; no console errors.

## The shock front as a thin shell, farther out; more dust on the ground (2026-12-18)

The owner sent photos of real blasts: the front shows as a hairline arc well
outside the smoke, not a band, and a blast on the ground throws up a wide
dust curtain.

- `heat-warp-tsl.js`: the shock's bend is a thin rim (`shockWidth` 0.02 of the
  radius, never under `shockMinWidth` 0.0025 uv on screen) with a push of
  about 6 px (`shock` 0.006). It was 12 % of the radius wide and pushed 8 % of
  the screen, which read as a lens rolling out.
- `shock-waves.js`: the front races to 7 splash radii in 0.6 s (was 2.4 in
  0.3 s). Its sphere is drawn only at the limb, as a hairline
  (`pow(rim, 10)` on a 96x48 sphere, `airOpacity` 1). That is the arc in
  the photos. Checked on Midway's airfield with a `heavyBomb` frozen
  mid-flight: a clear thin dome stands around the fireball.
- The ground skirt is thicker, taller and longer-lived (`groundOpacity` 0.9,
  `groundHeight` 1, `groundTime` 1.8 s) and scaled by `dust`: 1 on the
  ground, 0.2 at `groundGap` (now 8 m) up.
- Open: the dust still reads as a low band, not the photos' rolling
  curtain. That needs a dust volume, not this skirt.
