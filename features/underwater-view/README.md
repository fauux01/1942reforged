# Underwater view

The owner, 2026-12-05: "would it be possible to make a underwater shader
somehow? when I swim in 1st person view I can see underwater like this". Then:
"should be low visibility, like foggy with shorter view distance because many
of the times the underwater ground is kinda ugly".

Retail draws nothing for a camera below the water plane. This view is a local
invention.

## What it draws

- **Murk by distance.** Each pixel's distance through the water comes from the
  frame's depth. The water's colour takes over with distance, red first, then
  green. The look comes from the theatre (`water-look.js` `waterLookFor`):
  | Theatre | Density per metre | Approx. view |
  |---|---|---|
  | Tropical | 0.075 | 40 m |
  | Desert | 0.085 | 35 m |
  | Cold | 0.11 | 30 m |
  | River | 0.16 | 20 m |

  The ground near the swimmer (5 to 10 m) still reads. Everything goes darker
  the deeper the eye is.
- **The surface from below.** Inside Snell's window (48.6 degrees from straight
  up), the sky and the shore show through, dimmed and rippled. Outside it, the
  surface mirrors the water. There is a bright ring at the window's edge.
- **Moving light** (caustics) on the ground near the surface, and a slight
  waver of the whole frame.
- **A colour filter** over the whole frame in the final composite, so the
  first-person weapon is tinted too.

## How

`viewer-4x/underwater.js` decides once a frame (`tick`, before the world's
draw in `map.html`) whether the camera is under the water level, by 4 cm or
more. While it is, and the depth pass runs, it hides the water mesh, whose
shading is meant to be seen from above.

`post-fx.js` draws the rest:
- `GFX_APPLY` has the `underwater()` term: the murk, the surface and the light.
  `finishFrame` now also runs under the water when occlusion, fog and the eye
  are all off.
- `COMPOSITE` has `uwFilter`/`uwFlat`.

Above the water it costs nothing. Under it, it costs at most one fullscreen
pass. Omaha Beach held 120 FPS in the test, with 0 failed programs.

Without ENHANCED GRAPHICS (no depth pass), the composite alone draws a flat
murk and the water mesh stays visible. With the post chain off entirely
(`?fx=0`), nothing is drawn under the water, as before.

## Under the waves (2026-12-05, second pass)

The owner's first swim showed nothing new. A swimmer's eye rides 25 cm over
the flat water level, but the moving sea's three longest waves lift its drawn
surface by up to 0.8 m on a cold sea (`water-look.js`), so a passing crest put
the eye under the drawn water while the check, made against the flat level,
still said "above". `water-look.js` `waveLiftAt` now gives the drawn surface's
height at the eye: the same waves, faded in the shallows by the sea bed's depth
(`bedHeight` from the heightfield). The view is under whenever the eye is
below that surface. Swimming in deep water off Omaha, the look now switches on
as each crest passes over the eye, and off again in the trough.

## Switches

- `?underwater=0` turns it off.
- `?underwaterdensity=<x>` scales the fog's density, for tuning.

## Status

Built and checked on Omaha Beach looking down, level and up.
Published 2026-12-05 ("publish both"), deploy 4f1322f4: the five changed
files match the live site by sha256. Not committed.
