# The simulated sea (WebGPU, the default)

The owner, 2026-12-14: the sea looked like a still noise filter, oil paint
rather than reflective water, and it has to look good from the air for
pilots; could WebGPU and the open web-ocean project
(github.com/noniv/web-ocean, MIT) do better without costing the frame rate?

## What it is

`tools/bf1942-models/viewer-4x/ocean-fft.js`. It adapts web-ocean's wave
simulation:
- a wind-sea (JONSWAP, Donelan-Banner spreading) plus swell spectrum;
- Tessendorf time evolution;
- radix-2 inverse FFTs in compute shaders;
- box-filtered mips of the slopes' first and second moments.

It is cut to 3 scales of 256 x 256: 512 m (swell), 64 m (chop) and 8.5 m
(ripples). web-ocean uses 6. It writes three three.js `DataArrayTexture`s
(displacement, slopes and folding, slope moments), one layer a scale, with
its own compute passes on three's GPU device. map.html makes it and steps it
before each frame, at most 30 times a second. Credit is in the file header
and on the Credits screen.

`water-look-tsl.js` uses it when `?ocean=fft` is on, otherwise nothing
changes:
- **Vertex:** the two largest scales lift and push the rings, at half their
  height (`OCEAN_FFT.lift`), since hulls and swimmers sit on a flat sea.
- **Normal:** the true `(-dh/dx, 1, -dh/dz)` from all three scales. This
  replaces the 8 hand-placed waves and the tiling ripple texture. The mottle
  and the slow patches that read as oil paint from the air are dropped.
- **Sun glitter:** web-ocean's. It is the share of the pixel's facets tilted
  to mirror the sun, from the slopes' Gaussian spread. The spread comes from
  the moments' mips, plus ripples too fine to resolve, plus the slope's change
  across the pixel. Near, it gives sparkles; from the air, one broad road of
  light, with no aliasing at any distance. Strength `OCEAN_FFT.glint` (8).
- **Fresnel:** taken off a part-smoothed normal, so the far sea stays a
  bright mirror.
- **Whitecaps:** where the surface folds (Jacobian under ~0.45), broken up by
  noise.
- **Kept:** depth colour, shore foam, boat wakes, the mirrored world.

## The reef edge (2026-12-14, second pass)

The owner, from the air over Wake: the sea looked cartoonish where it gets
deep, flat colour with smooth blobs and little variation.
- **Waves over the shallows.** The first pass faded every simulated scale out
  in shallow water, which left the lagoon a flat, glassy sheet. Only the swell
  scale fades there now. The chop keeps 55% and the ripples 85%.
- **The blobs.** They were in the old water too. They are the map's reef: its
  depth data is flat ledges and steep drops, and both the shallow read and the
  wide blurred read drew each ledge as a smooth-edged blob. On the simulated
  sea every depth read is jittered by about 21 m and 8 m (still noise off the
  ripple field), so the ledge edges come out ragged, like coral and sand. The
  shore foam still reads the true depth and stays on the beach.
- **Floor colour (third pass).** The owner, again: the reef still read as
  large blobs of one colour, unlike the rest of the sea. Each of the map's
  flat shelves is one depth, so it got one colour.
  - The water colour now varies with a sand, weed and coral pattern at about
    70, 18, 7 and 3 m, as much as the water lets the floor show (fading with
    depth and at the waterline).
  - The jitter is now coarser (about 32 and 12 m), so the edges are soft and
    ragged, not jagged.
  - The first try varied the depth by ±40% instead. It did nothing visible,
    because a shelf's depth sits far from the colour ramp.
- **Tried and dropped:** fading the seabed out over a deeper span (to ~9 m).
  It showed more of the coarse sand through the water, which made the blobs
  stronger.

## The shallows as good as the open sea (fourth pass)

The owner: the open sea looks real, but the water round the island is
uniform, repetitive, and blended in three or four solid colours. Why the two
differed:
- **The open sea never reads the depth map.** Its whole look is its surface:
  reflections, glitter, waves.
- **Round the island the colour was all depth.** The depth map is 2048 px
  (1 m a pixel) but 8-bit, so it holds 0.2 m steps over flat reef shelves.
  Read raw under 5 m, it drew terraces. The water there was also so clear
  that the moving surface hardly showed over the plain sand.

Changed, on the simulated sea only:
- **Blurred depth.** The blurred depth now reaches in to 1.5 m, not 5 m, so
  the terraces become gradients. The second pass's jitter is gone; it made
  the edges jagged.
- **Waves.** Chop and ripples run at full strength over any depth, and the
  swell keeps 30% over the reef.
- **Caustics.** The floor brightens where the chop and ripples bunch the
  surface into lenses (the sum of jxx and jzz), and the pattern moves with
  the waves.
- **More water colour.** Past the first metre the water keeps at least 70%
  of its own colour, so waves, caustics and sky show instead of the plain
  sand under them.
- **Kept:** the floor colour pattern (sand, weed and coral) from the third
  pass.

## No visible repeat (fifth pass)

The owner saw a repeating, grid-like pattern over the lagoon. There were two
causes:
- The floor pattern sampled one tiling texture at axis-aligned scales.
- The caustics come straight from the 64 m and 8.5 m simulation tiles.

Now:
- Each floor scale (about 110, 29 and 11 m) is turned to its own angle and
  warped ±20 m by a wide, slow field. The finest scale is gone.
- A ~190 m field fades the caustics in and out, so the 64 m tile never
  repeats in a row.

## Foam rim out at sea (sixth pass)

The owner saw a broken white rim of foam out in deep water, along the line
where the reef drops off.
- **Cause:** the depth map is the level's raw heightmap (`bf42/terrain.py`
  `depth_map`). On Wake, the heightmap has a ridge 1-3 m wide at the water
  surface all along the drop-off, but the drawn terrain doesn't: a ray there
  hits the seabed 4-37 m down. The shore foam drew that invisible ridge.
- **Fix:** in `water-look-tsl.js`, any ridge under 5 m wide is filled to the
  depth on either side before anything reads it. Along each of four axes the
  shader takes the shallower of the two reads 5 m away, then keeps the
  deepest of those four results. The cost is 8 extra depth reads. A beach
  keeps its depth, because across it one side is land.
- **Scope:** the fix applies to both water paths, not only `?ocean=fft`.
- **Not checked:** the collider reads the same heightmap, so a boat may still
  touch the ridge.

## Measured (M-series Mac, Wake)

- **The simulation:** about 1.0 ms of GPU per step; at 30 a second, ~0.5 ms
  a frame.
- **The whole frame:** a sea-heavy view from 300 m cost the same with either
  water (10.4 ms against 10.3 ms for 20 renders, averaged), so the new shader
  costs nothing extra.

## Found on the way

- **r169 and array textures:** r169 cannot read an array texture's layer in
  the vertex stage. It reads vertex textures with a `textureLoad`-based filter
  on a plain 2D texture and drops the layer, and `.level()` drops it in every
  stage. So the vertex stage reads 2D copies of the two largest scales
  (`dispV`), copied from the array each step. The fragment stage reads the
  array layers with implicit derivatives, which r169 handles.
- **Crest tint:** the body's lighter crests are tuned to WAVES' half metre.
  The simulated swell is up to 1.8 m, so the shading takes a third of its
  height. At full height every crest saturated into a hard-edged pale patch.

## Not done

- **Foam history:** no foam map kept between frames (web-ocean's whitecaps
  decay and drift downwind).
- **Glitter sampling point:** the textures are read at the pixel's displaced
  x, z, not the point it came from. The error is under a metre.
- **Switched on (2026-12-14):** the default under WebGPU, at the owner's
  word. `?ocean=0` or `?water=retail` turns it off; `?ocean=fft` still
  works. Not yet looked at on the cold, desert and river theatres, and the
  diagonal seam in the owner's top-down screenshot has not been chased.
