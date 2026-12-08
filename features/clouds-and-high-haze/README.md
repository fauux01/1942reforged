# High haze and volumetric clouds (first step)

**Status:** built 2026-11-30 in the 4x tree, checked in Kursk (from the
ground, and flying under, inside and over the layer). Off on every level
until set in the sun tuner. Published 2026-11-30 (see the end). Local mod, not retail.

The owner, 2026-11-30: "Add a new suntuner mechanic: some more of that
ground fog, but just for clouds ... just a bit of high altitude haze and fog
with texture like the ground fog. Maybe we should experiment with clouds
tho? ... I remember [War Thunder's] clouds ran pretty smoothly on low spec
computers too ... My dream is to get volumetric clouds so maybe we should
start the work already?"

## What it is

A layer of air high over the map (`gfx-lab.js` `GFX.clouds`), drawn inside
the fog's own pass (`post-fx.js` `GFX_VOL`): the same reduced-resolution
march, the same depth-aware blur and upsample, the same composite
(frame x e^-tau + light). So it costs nothing where the fog is off, and the
clouds meet the ground fog, the shafts and the distance fog the way those
already meet each other.

- **High haze** (`haze`): a smooth haze filling the layer, its depth along
  each ray the layer profile's integral, as the ground fog's (`clRho`,
  `clF`): no march, any distance.
- **Clouds** (`coverage`, `density`, `size`, `detail`): a march of `steps`
  samples (24 by default) through the stretch of each ray inside the layer,
  out to `far` m and thinning over its last half. The density is a drifting
  three-octave value noise cut by the coverage, cut harder toward the
  layer's top (flat-ish bellies, rounded heads), each octave faded to its
  average where it is smaller than a few texels (no far flicker, as the
  ground fog's billows). Each sample is lit by the sky (brighter toward the
  top) and by the sun through one look toward it (`shade`: dark bellies),
  with a little light back in the thick of it (`soften`). It drifts with
  `wind` m/s toward `windDir`.
- Seen from under the layer it lies behind the ground fog and the shafts; from
  inside or above it in front of them, so a plane over it sees a deck with
  the ground through its gaps.

## The sun tuner (`?suntune=1`)

A HIGH HAZE AND CLOUDS section under the ground fog: haze density, cloud
coverage and density, the layer's bottom, top and soft edge (m above the
level's base), cloud size, wispy edges, brightness, shaded bellies, light
inside, drift and its bearing, reach, samples, and a tint. Saved in the
level's row as the rest (`clouds`), and in what Copy hands over. `?clouds=0`
takes it away.

A start that read well on Kursk: haze 0.0004, coverage 0.45, density 0.03,
brightness 0.6, the defaults for the rest (bottom 220, top 520, size 420).
Thicker haze (0.002) washes the clouds out into one bright veil.

## Cost

Measured on this Mac at 1280x720 (GPU time, median of 20 frames, Kursk):
fog pass without the layer 11.0 ms in all; with it +0.4 ms at 12 samples,
+0.9 ms at 24, +1.9 ms at 48. Only pixels whose ray crosses the layer march.

## Next, toward the owner's volumetric clouds

- The far edge: seen from above the deck ends in a line at the reach; a
  curved layer (following the earth) or a fade by angle would hide it.
- Better light: a second look toward the sun, a silver lining toward it,
  ambient by height from the sky's own colours.
- Shapes: a 3D noise texture (Worley and Perlin, as the usual cloud
  renderers) in place of the hashed noise, for cauliflower heads, and a
  coverage map so weather can place cloud banks.
- Shadows on the ground: the layer's density along the sun, read by the
  terrain's light.
- Temporal reprojection (a quarter of the pixels a frame), which is how the
  large games keep clouds cheap.

**Published 2026-11-30** (Worker version b88c2246): 16 changed files read back from 1942reforged.com byte for byte.
