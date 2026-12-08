# Lighting passes (local mod)

What the retail renderer never drew, on top of the level's baked light, for
the play page (`viewer/post-fx.js`, wired in `viewer/map.html` `draw3d`).
Sized for 64 bots.

| part | what |
|---|---|
| post chain | the frame and the first-person arms drawn into a half-float target (MSAA when the page's antialias is on), then composited to the screen |
| bloom | only what is brighter than the grade's `bloomThreshold` (sky glow, fire, muzzle flashes and blasts that add past 1 in the half-float buffer); a bright pass at half resolution, a dual-filter blur four levels down and three up |
| tone map | three's Neutral by default (`?tonemap=agx`, `aces`, `none`) |
| grade | exposure, saturation, contrast, warmth, lift, gain, vignette; one preset a level from its name (`gradeFor`): `urban` (Berlin), `desert`, `temperate`, `winter`, `neutral` |
| height fog | three's fog chunks patched at the chain's creation, so every built-in material with fog takes it: the level's distance fog plus a fog that thickens toward the ground (the grade's `fog.density` at the median height of the level's flags, falling off over `fog.falloff` m) with a slow drifting smoke in it (`fog.smoke`), at most `fog.max` of the view. The sky and the water keep their own fog. |

`?fx=0` draws as before; `?fx=nobloom`, `?fx=nofog` drop a part. With
`?perf=1` the chain is `window.__postFx` (`active`, `grade` live-editable) and
the readout's `draws` counts every pass of the frame (three's counters no
longer reset on each render call).

Measured (Berlin, 64 bots, this machine, vsync 60): the frame's draw 6.9 ms
with the chain off, 6.9..7.4 ms on, 59..60 fps either way.

Tuned on Berlin's streets: the first grade (exposure 1.02, contrast 1.12,
vignette 0.35) was too dark indoors and in the street's shade; the urban
preset is now exposure 1.14, contrast 1.05, saturation 0.92, vignette 0.22,
the street haze capped at 45 %.

Next, in the order the owner was offered: ragdoll deaths (done, `features/ragdoll-deaths`); ambient occlusion
and soldier shadows behind a quality setting; impact debris, then chunks out
of walls.

## The site's bar off the play page

`map.html` hides the site's bar (the tabs, OPEN RECORDING, the search) by
default, as a match and a replay already did (`shell-playing`, map.css): the
game owns the whole window. `?nav=1` keeps it. A level or a recording the
page cannot open still brings it back to leave by. A recording can still be
dropped anywhere on the page.
