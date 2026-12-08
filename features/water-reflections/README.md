# Real reflections in the sea

**Status:** built 2026-11-30 in the 4x tree, checked on Coral Sea (swimming
by the Hornet, and from its deck). Published 2026-11-30 (see the end). Local mod, not retail:
BF1942's water reflects the level's sky cube only.

The owner, 2026-11-30: "wonder if you can try to improve the water shader?
test on Coral Sea, I kinda wanna try to see if it's possible to get actual
reflections?"

## How

The moving sea (`water-look.js`, features/water-look) reflected the sky cube,
blurred, by a fresnel term: ships, islands, planes and the sky's clouds were
not in it. Now a planar reflection (`viewer-4x/water-reflection.js`):

- Once a frame, before the world's pass (`map.html`, beside the scope's own
  view, `pipScope.render`), the scene is drawn from the camera mirrored in the
  water's plane (eye, aim and up mirrored in y = the level's water height) into
  a half-size target (`WATER_REFLECT.scale` 0.5 a side: a quarter of the
  pixels), half-float, linear. The water itself is left out; the sky box and
  the cloud sheet, hung round the eye each frame, are moved round the mirrored
  eye for it; the shadows are not drawn again (the sun's map is the world's).
- That camera's near plane is turned to lie on the water (Lengyel's oblique
  clipping, as three's Reflector does), so nothing under the sea is drawn into
  the reflection and no material of the world needs a clipping plane.
- The sea's shader projects each of its points through the mirrored camera
  (`uReflectVP`), bends the look-up by the waves' slope (`distort` 0.045,
  less far off), fades it at the target's edges, and uses it in place of the
  sky cube, under the fresnel it already had: strong at a low look, little
  from above, as real water.
- Only while the eye is over the sea and under 1200 m (`maxHeight`); the
  mirrored view's far plane is at most 3000 m.

`?waterreflect=0` turns it off; `?waterreflectscale=0.35` a smaller target.
`window.__waterReflect()` (`?shots=1`) answers the settings and the last
frame's `stats` (drawn, CPU ms, size).

## Checked

Coral Sea, swimming 160 m off the Hornet, eye 1.6 m over the sea: the
carrier's dark hull in the water under it, broken by the waves, where the sea
before showed only the sky; from its deck the sea under the horizon likewise.
No shader errors. Cost on this Mac (2560x1440 frame, 1280x720 reflection):
1.0-1.7 ms of CPU for the extra draw; GPU time within the noise of the timer
(14-15 ms a frame either way) on this open-sea view.

## Not done / open

- Every object in view is drawn twice: a level crowded with islands and
  statics costs more CPU than Coral Sea's open water. A cheaper set (no
  grass, no small statics) or every other frame would bring it down.
- No setting in the game's options yet (a VIDEO switch would suit it).
- The effects drawn after the fog (smoke, fire) are in the reflection as the
  world draws them; the ground fog and the shafts (post passes) are not.

**Published 2026-11-30** (Worker version b88c2246): 16 changed files read back from 1942reforged.com byte for byte.

**The VIDEO setting (2026-11-30).** The owner: "do &waterreflectscale=0.3 as
standard ... or add a new graphics settings where you can choose reflection
quality incl. off option". OPTIONS > VIDEO > WATER REFLECTIONS: Off, Low (a
0.3-size view, the default) and High (0.5), kept with the other video
settings (`video-settings.js` `waterReflections`, applied live by
`video-apply.js` through `setWaterReflections`). `?waterreflect=0` and
`?waterreflectscale=` still win. Checked on Coral Sea: Low draws 768x432 for a
2560x1440 frame, 1.1 ms of CPU.
