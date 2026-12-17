# The moving sea (viewer-4x)

The owner, 2026-11-09: the water shader needed work, with waves and more texture motion, with Wake as the
test bed. All of it is `tools/bf1942-models/viewer-4x/water-look.js`, wired in
`level-sky.js` `setupWater`. `?water=retail` puts the old flat water back.

- **Mesh:** a disc of rings that follows the camera, tight at the eye. The
  three longest waves move its vertices (under a metre, fading out by 700 m and
  in water under 7 m). Hulls and swimmers still sit on the flat water level.
- **Surface:** the slopes of all eight waves, then three drifting layers of a
  generated tiling ripple texture, with slow patches of wind across the sea.
- **Colour:** per theatre (`LOOKS`, matched by level name: tropical, cold,
  desert, river), from the depth map. The depth is blurred and wandered for
  the colour, because the map's coarse patches drew stair-steps along reefs.
- **Light:** Fresnel sky reflection, a sun glitter broken up by the finest
  ripples, rare whitecaps, and foam bands along the shore.

Tuning: `WAVES` (direction, wavelength, height) and `LOOKS` at the top of the
file.

## The same round

- The roof fires, ash and embers, and the ground fog are Berlin's only
  (`post-fx.js` `isBerlin`). Other levels keep their colour grade, retail
  distance haze, and the smoke a blast leaves.
- `ads.js` tuner (`?adstune=1`): `L` copies every gun's numbers, and the panel
  lists the guns not tuned yet.
- `ragdoll.js`, `gore.js`: a body's throw is capped, and a body whose joints
  leave the pelvis by more than 3.5 m is removed with a `[ragdoll]` console
  warning. The owner saw "infinite long strings" off a landing boat shot from a
  Zero. Not reproduced: a boat destroyed with men aboard, each man wounded, a
  blast on them, and the boat's damage tiers all left bones in place. The
  guard is a safeguard, not a confirmed fix; a recurrence with no warning means
  the cause is not a ragdoll.

## First fixes (2026-11-09)

The owner's play test on Wake showed three faults, all in `water-look.js`:

- **Brown stepped band at the reef:** the water stayed see-through to about 6.6 m
  on the raw depth map, so dark seabed and the map's blocky edge showed. It is
  now opaque by about 3 m, on the softened depth.
- **Large black and white dots on the horizon:** a bad (NaN or infinite) pixel
  at the far edge, spread by the bloom. The water now replaces such a pixel, and
  `post-fx.js` `BRIGHT` drops any before the blur chain.
- **Checker in deep water from the air:** the eight sines beat into a lattice.
  Each wave's phase now wanders on slow noise, and the long waves' slopes fade
  with distance.

## The strings off the landing boats, found (2026-11-09)

The earlier `ragdoll.js` guard was not the cause. A seated bot's body group is hidden,
so its matrix goes stale. Dismembering a body past ragdoll range (`gore.js`
`clipBody`) refreshed only the bones it asked for, and severed limbs mixed new and
stale matrices: measured up to 1,503 m between bones of one limb, after the fix
1 m or less. `gore.js` `death` now updates the corpse's group first.

## Boats, wrecks and the rest (2026-11-09)

- `vehicle-wrecks.js` `stepAbandonedCraft`: a ship's landing boats have no pad record,
  so one left on a beach never expired and its ship launched no more. They now run
  the same abandon clock, measured from where the boat started. A boat returns at its
  original place, which is off if its ship has since moved.
- `world-vehicle-tick.js` `sinkToward`: a dead plane's vertical speed eases to the
  30 m/s sink at 14 m/s squared. It was set outright, flinging a climbing plane down.
- `body-world.js` `onStatic`: a plane closing on a static at 10 m/s or more is billed
  0.05 x closing squared. Nothing used to charge for it.
- `tree-foliage.js` `TREE_RANGE` 2.5: real trees 2.5 times farther out.
- `parachute.js` `FREE_FALL_MAX_SPEED` 44 m/s (was about 56).
- `gore.js` / `bot-visuals.js`: a stretched limb or body is removed with a `[gore]` or
  `[corpse]` console warning, for any path the fix above misses.

## Boats launched from the ship, and spotted arrows (2026-11-09)

- `spawned-craft.js`, `level-statics.js`: a ship's landing boats now use the held-craft
  spawner law: four per spawner, held at the ship until a helmsman opens the throttle,
  and a new one stands there 5 to 10 s after the last has left.
- `spotting.js` `headingOf`: a spotted unit's map arrow follows its movement, else its
  vehicle's nose. Someone in a vehicle had no yaw, so the arrow never turned.

## Boats at the davits, planes' wheels and crosshair (2026-11-09)

- ~~`hull-bodies.js`: a held landing boat waits on the water (water level + 1 m), not
  2 m up where the davit was baked.~~ Reverted 2026-12-14: a held boat hangs in its
  davit as baked again (features/bot-boats-and-beaching section 4).
- `ship.js` `#boatStaysUp`: a launched boat leans at most 0.3 rad, and one stuck
  against a hull with its throttle open for 2 s is shoved 7 m/s sideways. Boats from
  the destroyer ran into the carrier and stood on end.
- `aircraft-ground-law.js`: with every gear raised (`law.gearUp`) the wheel springs
  hold nothing up, so a low, fast plane meets the ground with its hull.
- `vehicle-hud.js`: a pilot's crosshair only in the no-cockpit first-person view.

## Slow first minutes (2026-11-10)

The owner: Wake's frame rate is very bad for the first five minutes, and most maps
struggle for the first two to five. Profiled with 64 bots on a fixed 30 Hz clock (CPU
per frame; the GPU and the audio, muted, not counted):

| at 16 s | before | after |
|---|---|---|
| physics (`bodyWorld.tick`) | 9.3 ms | 1.7 ms |
| bot movement (`_execInfantryMoveTo`) | 7.5 ms | 4.3 ms |
| collision sweeps a frame | ~6,600 | ~160 |
| frame, mean / slowest tenth | 33 / 56 ms | 26 / 29 ms (first fix only) |

- `bot-route.js` `escapeShutCell`: a bot standing in a cell the nav map shuts (a ship's
  deck over the water) searched the 441 cells round him for a way out, two sweeps a
  step. Finding none, it cached nothing and searched again every tick. A failed search
  now waits 2 s, and none sweeps more than 600 times. This cost fell away by itself as
  bots left the ships, which is why the start was the slow part.
- `body-statics.js`: a warship over 40 m at rest (under 0.3 m/s) and touching nothing
  skips the static check. Wake's carrier, held by a bot at her helm, cost 35 ms a
  check.

Still the largest early costs: the bots' AI (about 10 ms a frame at 64 bots) and the
draw (about 5 ms of CPU, 520 draw calls, 0.74 M triangles).

## Wheels, propellers, Wake's light and the torpedo (2026-11-10)

The owner: jeep and plane tyres sink into the ground at their spawns, propellers show
the running blur without turning until you enter and leave, Wake feels dark, the
torpedo hangs too low on the plane, runs too fast and passes through boats.

- `wheel-snap.js` (new, `?wheelsnap=0` turns it off): the suspension settles a
  vehicle about 0.39 m on its springs, but the wheel meshes (the `Spring` nodes)
  stayed at their authored height, so they drew into the ground. Within 150 m of the
  camera each wheel is lifted along world up until its bottom meets the ground, at most
  0.35 m. Jeeps and planes at rest now read 0.000-0.002 m from the ground.
- `engine-spin.js` `restPropellers`: a craft left with its engine off showed the blurred
  disc, which does not spin. Leaving a craft on the ground, and every respawn, now
  shows the still blades.
- `post-fx.js` grade `tropical` for the Pacific levels (Wake, Midway, Coral Sea,
  Guadalcanal, Iwo Jima, Philippines, Truk): exposure 1.27, a touch warmer and more
  saturated, no fog. Wake's sun is at 80% and its terrain carries only baked shade,
  so the neutral grade read dark.
- `loaded-rounds.js`: a round under a muzzle placed straight below the rack (bombs,
  torpedoes) now hangs at the rack. The SBD's torpedo sat 0.25 m into the ground; its
  bottom is now 0.35 m above it.
- `torpedo-run.js`: top speed 25 m/s (`TORPEDO_TOP_SPEED`, was over 40) and, after
  0.4 s in the water, a hard hold at 0.9 m under the surface (`TORPEDO_RUN_DEPTH`;
  the floats alone let it settle at 2 m, under a landing craft's keel).
- `projectile-flight.js`: a running torpedo whose sweep finds nothing (or only water)
  sweeps again 0.25 m under the surface, so a shallow hull is struck. Casts through
  Wake's Daihatsus, Hatsuzuki and Shokaku hit the hull at 0.25 and 0.9 m.

## The shore flickering in flight (2026-11-10)

The owner: the shore foam "kinda flickers slightly", and the very light blue
shallows have a rendering fault where the sea meets the 3D terrain, mostly visible from the air.

**Measured.** I flew the camera along Wake's east shore at 150 m (x 1640,
heading west, pitched 0.42 rad down) and counted pixels whose change between
frames is not what the frames either side of them predict:
`|f(t) - (f(t-1) + f(t+1)) / 2|`, summed over RGB, above 24. Rendered at
320x200.

| 5 cm a frame (motion under a pixel: only flicker counts) | jumps a frame | mean |
|---|---|---|
| before (`?waterstable=0&detailbias=-1.5`) | 190 | 0.98 |
| after | 134 | 0.80 |
| the same, water hidden | 81 | 0.97 |

At 1.5 m a frame (a plane's pace) the counts fell from 6,550 to 5,960.

**Changed.**
- `water-look.js` (`WATER_STABLE`; `?waterstable=0` draws it as before):
  - The disc follows the camera, so its vertices slide over the sea. The
    fragment now reads the sea's depth at its own place instead of
    interpolating it between those vertices; a ring 300 m out is 19 m
    across.
  - The vertex waves lift only water deeper than about 1.5 m (full at 9 m),
    and only within 120 to 380 m of the camera, where the rings are fine.
  - Each ripple layer eases to its mean as its features fall under a pixel
    (`fwidth` of the world position). The foam's cut is widened by the
    `fwidth` of its own noise. The sun's glint widens and dims with the
    pixel's footprint.
- `level-shading.js`: the terrain detail's mip bias is 0 (was the engine's
  -1.5, TERR-14; `?detailbias=` sets it).
  - At -1.5 the 4x detail grain was read three times finer than a pixel and
    shimmered. It shows through the shallows, where the water is 10 %
    opaque.
  - Whole frame, 1.5 m a frame, water hidden: 8,018 jumps a frame at -1.5,
    7,128 at 0.

**Not changed.**
- Most of what is left with the water hidden is the island and its palms
  moving across the screen.
- Depth precision is not a cause: near 0.5 m and far 2,100 m give 5 mm at
  200 m and 2 cm at 400 m.

## A pale line round the reef (2026-11-11)

The owner, flying over Wake: a strange light trail ran around the rim of the map's terrain. It is the reef's outer rim. Wake's
shelf sits 4-6 m down and drops to 45 m within one heightmap step, and along
the drop the seabed rises to a crest 2-3 m under the surface. The shader took
any water that shallow for a beach: the colour used the pixel's own depth
there instead of the softened one, which drew a thin turquoise-white line
along the crest, and the shore foam (under about 2.4 m) strung dots along it.
Found by switching terms off in the page: the line stayed with foam, glitter,
waves and see-through all off, and was in the body colour alone.

Now shore treatment needs land near: `shoreSide` is 1 only where the depth
map has dry ground within 70 m (sixteen unwandered taps at 30 and 70 m), and
both the exact-depth colour and the shore foam are scaled by it. Beaches keep
their foam and their waterline colour; a crest out at sea is coloured by the
softened depth and gets none. Under `WATER_STABLE` (`?waterstable=0` restores
the old shader).

## Grazing views calmer (2026-12-14, WebGPU)

From a plane low over the sea the middle distance read as streaky wood
grain and shimmered frame to frame. There a pixel spans many ripples, and
at full strength each one swung the near-mirror reflection between bright
and dark. In `water-look-tsl.js`:

- the ripple normal is scaled down as the view grazes the surface, to
  0.22x at a sight line flat to the sea and full strength from a 0.4 slope
  up;
- the domain warp that twists the two big ripple layers went from 0.22
  to 0.12. At the old value it bent them into the swirls.

Measured holding a Corsair 8 m over open sea in the chase view:
pixels that flash bright and back in consecutive frames fell from 5.2 to
1.1 per 10,000 across the lower two thirds of the screen.


## The shore flickering from a seat (2026-12-17)

Still flickered from aircraft: the opaque shore foam at the waterline showed
the sea/sand depth-test flips, made worse by the seats' 0.1 m near plane. The
foam now fades in over the first 0.6 m of depth and the far water's alpha
floor at the line is gone. Numbers in `features/play-fixes-2026-12-17`.
