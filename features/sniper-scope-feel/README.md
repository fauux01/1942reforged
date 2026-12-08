# The sniper scope: eye, sway, kick and glass

Status: built 2026-11-15 in the 4x tree (`tools/bf1942-models/viewer-4x`), not
committed. Local mod, not retail: the original scope is the HUD's blackout
picture over a camera that zooms in a few frames.

The owner, 2026-11-15: "Let's work a bit with the sniper mechanic, I think we
can modernise this a bit more", with five ideas: a fixed focus, scope
movement with its parts lagging by different amounts (and a third, black
eye-shadow circle, from a gradient with sharpish edges), a shake on firing,
blur and distortion at the edges, and a slower scope-in, the face coming to
the scope.

## What it does

Only for a weapon with a sniper sight (`zoom.scope` and `zoom.sniperSight`:
the K98, No.4, Springfield...; not the binoculars). `?scopefx=0` turns all of
it off.

| Part | How | Tuning (`scope-feel.js` `SCOPE_FEEL`) |
|---|---|---|
| Face to the scope | `hand-fire.js` asks `scopeShare`: the field of view narrows over `inTime` (0.34 s) on a smoothstep, evenly in its logarithm, instead of the 0.7/0.3 per-frame ease. The rifle is drawn until 60 % of the way and the scope from then on, never both. Over the rest, the eye shadow's hole opens from 35 % of the window to past its edge, as an eye coming up to an eyepiece sees the picture grow | `inTime`, `outTime`, `hideRifleAt`, `shadow.from` |
| Three layers that trail the aim | The tube (`sniper_wide.png`), the reticle, and a black eye shadow (a soft round hole, the owner's gradient, at rest 1.3 times the window so the tube's own worn edge shows) are DOM beside the HUD's canvas, just under it, moved by transforms; whatever covers the HUD (the Escape menu, the spawn screen) covers them. Each is left behind by a turn and eases back at `rate`. What moves them, most to least (the owner): walking, a fast turn, hardly a slow one. A turn's share rises from nothing at `aimCurve.slow` (0.6 screen heights a second) to all of it at `fast` (4.5). The walk (the soldier's speed, whole from 1.8 m/s, which a scoped walk reaches) is a bob in step with his feet plus a slow wander: the eye shadow swings up to about 0.4 screen heights and can black out much of the scope, the tube and the reticle a little. The aim (camera, rounds) never moves: at rest all three are centred on it | `aimCurve`, `walk`, `ring`, `reticle`, `shadow`: `rate`, `gain`, `max`, `walk` |
| Blur in motion | The reticle smears (a CSS blur) by the turn's speed and the walk; the whole view softens through the post chain while he walks (`walk.blur`) and through a fast turn | `reticle.smear`, `walkSmear`, `walk.blur` |
| Kick | A shot jolts all three up and a little to a side, the eye shadow most; the game's own camera shake (CS-11) stays | `kick` |
| Fixed focus | `post-fx.js` `scopeFocus`: a quarter-size pass off the world's depth (before the first-person pass clears it): soft nearer than 35 m, sharp from 95 m. The composite takes the frame's pre-blurred copies by it | `focus.near`, `focus.far` |
| Old glass | In the composite, centred on the tube as drawn: the frame read 5 % further out at the window's edge (barrel stretch), red and blue a hair apart there, the edge soft | `lens.distort`, `lens.chroma`, `lens.edge` |

The HUD's own scope picture is not drawn while the layers are up
(`optic-overlay.js` `SCOPE_LAYER`). The focus and the glass need the post
chain (ENHANCED GRAPHICS); without it the layers, the scope-in and the kick
still work.

## Checked (2026-11-15, Berlin, German scout, K98)

- Scope-in: the view went 22.1, 7.3, 5.7 degrees over the frames (the hidden
  test pane's slow timers made each frame long, so not timed).
- Focus: a wall a few metres off is soft; a building at 95 m is sharp, with a
  near ledge in the same view soft (screenshots).
- Sway: a turn right left the tube 0.022 screen heights to the left, the
  reticle less, the eye shadow most (a sign error, a turn right pushing them
  right, was fixed).
- Kick: one shot put the tube 0.07 and the eye shadow 0.26 screen heights up.
  Then the game's own bolt-cycle un-zoom took the scope off.
- No script errors.

Then the owner's notes (2026-11-15): the rifle and the scope were both drawn
for part of the scope-in; the scope showed over the Escape menu; walking
should shake and blur it most; the eye shadow should be bigger and move far
more. Fixed and checked: the scope-in went rifle at 45.6, 25.6 and 14.5
degrees, then the scope alone from 5.8, and back the same way, never both;
Escape hid the scope; a scoped strafe (2.0 m/s) counted as a full walk, swung
the eye shadow up to 0.39 / 0.32 screen heights and the tube 0.044, and
blurred the view and the reticle (screenshots).

Not checked by hand: how it all feels with a real mouse at full frame rate,
the scope-in's timing, the reticle smear, a window much narrower than 16:9.

## The focus blur off, and the zoom toward the scope (2026-11-15)

The owner: "disable the depth of field blur when focusing in, it takes too
much cpu power to be worth it. Also the zoom in to scope mode needs
adjusting, can you make it zoom in toward the scope of the sniper, right now
it zooms in to the middle of the screen."

**Focus off.** `SCOPE_FEEL.focus.on` is false: no `near`/`far` reach the
post chain, so `post-fx.js` `scopeFocus` skips its quarter-resolution depth
pass and nothing is softened by distance. The rest of the lens stays: the
edge's softness, stretch and fringe, and the walk's blur. `?scopedof=1` puts
the focus back. The iron sights' own focus (`ads-focus.js`, rear sight soft
and edges blurred) is a separate effect and is unchanged; `?adsfocus=0`
turns it off.

**The zoom toward the scope: tried and taken out the same day.** The first
version magnified the world and the rifle about the scope's point on screen,
using three's `setViewOffset`. That call also sets the camera's `aspect` to
`fullWidth / fullHeight`, and the 2 x 2 window it was given made it 1. The
world and the arms drew squashed to 1:1 and stayed so, because the arms'
camera copies the world's aspect every frame. The owner: "the fps arms and
weapons looks stretched now". It is gone, and no view offset is left in the
page. A reload restores the aspect in a running page.

**The scope-in now** (the owner: "do the same animation as no4 rifle without
scope ... then fade to black, then fade out to black revealing the sniper
scope"). `SCOPE_FEEL.inTime` is 0.45 s:

| Share of the scope-in | What happens |
|---|---|
| 0 to `fadeAt` (0.45) | The rifle comes up to the eye exactly as the plain No4 does: `ads.js` `applyAds` and its ease. The sight line is the scope's own axis (`seedScopeSights`: the `No4Scope`/`K98Scope` mesh's middle, front to back, in the grip's frame). The view narrows to the iron sights' zoom, `raiseFov` 0.4 rad, the No4's and the K98's. |
| `fadeAt` to `hideRifleAt` (0.7) | A black layer fades in over the view, under the HUD. |
| At `hideRifleAt` | The rifle goes, and the scope's own zoom (0.1 rad) is taken behind the black. |
| `hideRifleAt` to 1 | The black lifts off the scope picture. The eye shadow no longer opens from a small circle; the black is the reveal. |

Coming out runs the same way back in `outTime`.

- `hw.ads` stays false for a sniper, so the spread and recoil are the
  scope's as before. The iron sights' focus blur is not drawn for it
  (`hw.adsFocus` nulled).
- The Gewehr43_zf4 has no separate scope mesh, so it keeps the iron-sight
  finder's line.
- `?scoperaise=0` drops the raise and keeps the fade.
- Checked: the page loads, the camera's aspect equals the window's, and no
  view offset is set. The raise and the fade were not looked at in a page:
  the owner tests them.

## No lens stretch (2026-11-15)

The owner, on the scope-in: "perfect". But the stretching at the screen's top,
bottom and sides "doesn't look good, just remove it".

`SCOPE_FEEL.lens.distort` is 0. The barrel stretch sampled the frame from
further out toward the window's edge, so near the screen's edges it read past
the frame and smeared its last rows and columns into streaks. The colour fringe
(`chroma`, at most 0.4 % of the frame inside the window) and the soft edge
stay.

## Dying scoped (2026-11-16)

The owner: "when I die while in sniper scoped mode, the kill cam still show the
sniper scope overlay".

- **Cause.** `hand-fire.js` steps the scope (`hw.scopeIn`) and the world's
  field of view only while the soldier lives. At death both froze: the scope
  layer (`scope-feel.js`) kept drawing from the frozen `scopeIn`, and the kill
  cam kept the scope's 5.7 degree zoom.
- **Fix.** The scope layer takes `dead` from the page (`localPlayer.soldierDead`).
  While dead it hides the scope and the scope-in black and sets `scopeIn` back
  to 0, so the next life starts at the hip. `local-player.js` puts the on-foot
  lens back (`useLens('foot')`) when the body dies, so the kill cam is not
  zoomed.
- Not checked in game (it needs a scoped death); the owner's to try.

## Picture-in-picture scope (2026-11-16)

The owner asked for "a realistic picture-in-picture (PiP) sniper scope for the
No4 sniper ... make it so we can remove it if it's too process heavy or ugly",
and supplied `No4Sniper-ads.glb` with an `ADS_Anchor` Empty and a lens.

**What the GLB gives** (`viewer-4x/models/pip/No4Sniper-ads.glb`, read by
`pip-scope.js` `parseAdsGlb`, JSON and binary only, no textures decoded):
- **`ADS_Anchor`:** at (0, 0.0991, 0.0166) in the rifle's frame, with no
  turn. It sits on the scope's axis, 3.8 cm behind the rear lens.
- **Rear lens:** the `ScopeLens` primitive of `No4_Scope_m1`, a 13-point disc
  of radius 14.4 mm at scope-local z 0.1389, facing +Z (toward the eye). Its
  UVs are leftover atlas coordinates, unusable, so the lens is mapped from its
  positions. The housing is the shipped one less those 13 points: the shipped
  scope draws the glass with the scope texture.
- **Not usable as a model:** the GLB carries none of the game's `extras` (bound
  bones, fire-arms data, effect kinds), so it does not replace
  `models/No4Sniper.glb`. The game keeps its rig and hangs the lens and the
  anchor on the rig's own `No4Scope` node. The first-person rigs mirror X, and
  both parts are on the centre line, so this changes nothing. The lens sits
  0.3 mm in front of the old glass.

**How it draws** (`pip-scope.js`):
- **Scope camera.** It sits at the main camera's eye, along its aim, with
  view = 2·atan(tan(eyepiece half-angle) / 4) = 10.8°. The eyepiece
  half-angle is atan(lens radius / eye relief) = 20.8°, so the lens shows 4x
  against the main view.
- **Its own pass.** It renders into a 768² half-float target with depth, with
  no shadow-map update, before the late effects are taken out
  (`map.html`, after `gfxLab.tick`). It runs only while the scope is up.
- **Fog.** The ground fog and light shafts are laid over it with the main
  view's own fog pass, generalised (`post-fx.js` `volumePass(camera, into)`,
  `fx.fogInto`), at half the target's size. Without that the lens was crisp
  in thick fog.
- **Lens shader.** It samples the target in the view's frame, so the picture
  is upright and unmirrored, and lays the nation's reticle sheet
  (`reticle_<nation>.png`) over it. The sheet's clear window maps to the lens
  rim, and its aim point is the lens centre, which is the shot's line.
  - An exit-pupil shadow opens from the middle over the scope-in, and the
    tube's edge darkens.
  - The frame's own grading, bloom and eye adaptation then run over the lens.
- **Eye at the anchor.** `ads.js` `applyAds` takes `pipSights` (eye =
  anchor, line = anchor's facing). It drops the iron-sight tune and the 0.12
  m eye clamp and puts the anchor at the eye (`?pipeye=` m further back).
- **Near pass** (`hand-weapon.js`): it eases to the world's field of view
  and a 1 cm near plane by `adsShare`, so the lens 3.8 cm off is not clipped
  and the rifle and the world agree on what 4x is.
- **Everything else** (`hand-fire.js`):
  - The world FOV stays normal and the rifle stays drawn.
  - `scope-feel.js` draws none of its overlay or black.
  - Look speed while scoped is 1/4 instead of the weapon's `zoomFov` 0.1
    (`local-look.js`).
  - Shooting, recoil, the bolt's un-zoom, reload and switching are
    untouched.

**Switches:**
- `?pipscope=0`: the old full-screen scope.
- `?pipzoom=` (4): magnification.
- `?pipres=` (768): target size.
- `?pipaa=` (0): MSAA samples.
- `?pipfog=0`: no fog in the lens.
- `?pipeye=` (0): eye distance behind the anchor, m.
- Only `PIP.weapons` (`No4Sniper`: the British and Soviet snipers) uses it.
  The K98 and Gewehr scopes keep the old scope. A rifle whose GLB has not
  loaded yet falls back to the old scope too.

**Tested** in the page (Stalingrad, Soviet scout, 1280x720, no bots, muted):
- **Draws.** The lens shows the magnified view with the PU reticle centred
  (screen centre within 4 px). The rifle, arms and housing stay drawn, and
  the old overlay and black stay off.
- **Fog matches.** A building 70 m out ghosts in the fog equally in the lens
  and at the hip.
- **Scope-in.** The exit pupil opens partway in (screenshot at `scopeIn`
  0.48).
- **Shooting.** A shot fires; the bolt drops the scope (lens hidden) and the
  world FOV stays 57.3.
- **Reload.** It drops the scope, and the magazine goes 4 to 5.
- **Switching.** The pistol turns PiP off; back to the No4, it is on again.
- **Fallback.** `?pipscope=0` gives the old scope at 5.7 degrees.
- No console errors.

**Frame cost** (same spot and view; the display holds rAF to 120 Hz):

| Mode | FPS | Mean frame | CPU | GPU | Draws |
| --- | --- | --- | --- | --- | --- |
| Hip | 108-111 | 9.0-9.3 ms | 3.8-5.0 ms | 8.7-10.0 ms | 658 |
| Old scope | 120 (capped) | 8.33 ms | 4.4-4.8 ms | 8.2-9.5 ms | 486 |
| PiP | 104.5-104.8 | 9.55 ms | 5.9-6.0 ms | 9.7-11.8 ms | 733 |

The PiP pass is 1.1-1.2 ms of CPU. The old scope is cheaper than the hip
(5.7 degrees culls most of the level); PiP costs about 1-2 ms more than the
hip.

**Optical, not painted on the glass** (the owner, testing it: "it's important
it feels like a scope, optical, a bit like the old system ... when you shoot,
the projected zoomed in camera is too connected to the sniper motion, it's
optical so it's more flowy"). The first cut mapped the picture from the lens's
own middle, so a kick or a sway dragged the whole picture with the rifle. Now
(`pip-scope.js` `OPTIC`):
- **The picture** is focused at infinity: the lens samples it by the
  fragment's direction from the eye (view tangents over the eyepiece's
  tangent), so it holds on the aim and the lens moves over it like a window.
  The scope's view is rendered 25 % wider than the lens (`PIP.margin`), so a
  kick never runs off its edge.
- **The reticle** sits where the rifle points, a beat late: it is sprung
  toward the lens's middle (rate 10, at most half a lens off).
- **The eye's shadow** (the exit pupil) trails the lens further and slower
  (gain 2.2, rate 3.2) and a shot throws it up and to a side. The dark
  crescent swims on a kick or a turn and settles, as the old scope's `shadow`
  layer did.
- **A kick near the eye.** The fire clip carries the glass back almost to
  the eye, and the first cut's reading blew up there (a reticle 44 lenses
  off). Now it is clamped to 1.5 lenses and skipped within 1.5 cm.
- **Measured over a shot:** the shadow jumps 0.4 of the lens, drifts back by
  about half a second, and the reticle swings about 0.1 and settles. The
  bolt then takes the scope down as before.

**Not checked:**
- Mouse look and viewmodel sway by hand (the pane has no pointer lock).
- Dying while scoped (the lens hides on `dead()`, untested).
- Other maps and the British side.
- The eyepiece fills about 80 % of the screen height at the GLB's 3.8 cm eye
  relief: `?pipeye=0.03` to try more.

### The old scope's three layers in the lens (2026-11-16)

The owner: "remember the original there are 3 elements: sniper rectile,
sniper internal scope png mask circle thingy and lastly a gradient circle map
with black borders ... the most sensitive gradient moves a lot, enough to
block the whole view of the rectile and view. also the original mechanic the
rectile goes out of focus if you move too much".

- **The same springs, not new ones.** `scope-feel.js` runs its own motion
  step (`stepMotion`, split out of `frame`) while the PiP scope is up. That
  step is the view's turn through `aimCurve`, the walk's bob and wander, and
  a shot's `kick`, with each layer's `rate`, `gain`, `max` and `walk`. It
  draws none of its DOM layers and publishes the offsets as `SCOPE_MOTION`, in
  the lens's units: one lens radius is the old picture's window radius, +y up.
- **The turn's yardstick.** The turn is measured against the scope's zoom
  (`zoom.fov`, 5.7 degrees), as the old zoomed view measured it. The main
  camera stays at 57 degrees with PiP, so measuring against it would have
  made every layer ten times calmer.
- **The lens draws all three** (`pip-scope.js` `LENS_FRAG`):
  - **The tube's mask** (`sniper_wide.png`): its worn window over the glass,
    where the lens is plus the ring's spring.
  - **The reticle:** on the lagged lens (`OPTIC`) plus its spring. It is
    blurred by the old smear (turn speed and walk, 10 taps), and the view is
    softened a little the same way (`OPTIC.viewBlur`).
  - **The eye shadow:** the old gradient, a black field with a soft hole of
    radius `SCOPE_FEEL.shadow.hole` (1.3) and `feather` (0.2), opening over
    the scope-in, plus the lens lag and its spring. At its `max` (1.6 screen
    heights, about 2.6 lens radii) it covers the whole lens.
  - The first cut's own shot jolt (`OPTIC.kick`) is gone: the old `kick`
    does it.
- **Measured** (Stalingrad, scoped, muted):
  - **Flick:** 4 degrees in 6 frames throws the shadow 2.0 lens radii and
    the lens goes black (screenshot); it is back within about half a second.
  - **Reticle:** it trails 0.1 and the ring 0.15; the reticle blurs (smear
    0.008 lens radii) and the view softens (0.29).
  - **Walk at 3.1 m/s:** the shadow swims in a figure-eight 0.2-0.4 lens
    radii off, and the reticle stays smeared.
  - No console errors.

### Calmer shadow, faster look, closer eye (2026-11-16)

The owner: "maybe that gradient most sensitive is just a bit too sensitive
when moving the mouse, maybe half the sensitivity? and can you increase the
mouse sensitivity when scoped in? And can you zoom in a bit more of the first
person view, not the actual optics. I just wanna get a bit closer to the
scope."

- **Shadow:** with PiP, the eye shadow takes half its turn gain
  (`SCOPE_FEEL.pipTurn.shadow` 0.5, so 5 becomes 2.5). The walk, a shot's
  jolt and the old full-screen scope are unchanged.
  - A hard flick still reaches its `max` and blacks out the lens.
  - The halving was not measurable with scripted turns (too uneven); it is
    the multiplier in `stepMotion`.
- **Look speed:** while scoped it is `PIP.look` 0.4 of the hip's, up from
  0.25 (1/magnification). `?piplook=` sets it.
- **Closer to the eyepiece:** the first-person view eases to `PIP.view` 0.8
  of the hip's field as the eye comes up (57.3 to 45.8 degrees, measured),
  so the eyepiece is bigger on screen. The scope's own field (10.8 degrees
  across the lens) and its 4x against the hip view are unchanged.
  `?pipview=` sets it (1 for none).

### The remodelled eyepiece (2026-11-16)

The owner remodelled the eyepiece's outer rim in Blender (48 points where
there were 12; `no4sniper-ads-2.glb`, now `viewer-4x/models/pip/No4Sniper-ads.glb`).
The anchor and the lens are as before. The inner lip and the lens disc are
still 12-sided.

- **The housing comes from the GLB.** `parseAdsGlb` now also reads the scope
  mesh's other primitive (positions, normals, UVs, index). `attach` puts it in
  place of the rig's `No4Scope` geometry and keeps the rig's own material and
  texture. The rig's scope is the shipped one exactly (not mirrored, same
  winding: checked against `models/No4Sniper.glb` and the British rig), so
  the GLB's frame is the rig's. Only rifles with PiP get it; `?pipscope=0`
  keeps the shipped scope.
- **The lens is the glass now.** The new housing has no glass, so the lens is
  drawn at the hip too, as dark glass (`uLive` 0), and the scope's view only
  while it is up.
- **A round window from any disc.** The glass goes black past the disc's
  inscribed circle (`uRimIn` = cos(pi / sides), sides counted off the disc's
  rim), so the 12-sided disc reads as a circle. A finer disc in a later GLB
  just widens it.
- **Checked** (Stalingrad, muted):
  - The housing loads (373 points).
  - At the hip, the eyepiece is round with dark glass.
  - Scoped, the rim is a smooth circle and the window round.
  - No console errors.

### The lens as glass (2026-11-16)

The owner: "can you make the ScopeLens material glossy or metallic and use the
ingame reflection map that is in the og files to make reflections? or
whatever you think is best to make the ScopeLens material feel more like
optics/glass".

- **The reflection map is the level's own cube.** The engine binds that cube
  (`levelEnvCube`, level-sky.js) for every `envmap true` surface: canopies,
  windows, painted metal (envmap.js, read out of the retail client). The lens
  samples it the same way, with the camera-space reflection vector and the
  cube as it is, so it matches the game's other glass.
- **The look** (`pip-scope.js` `glassReflect`, tuned in `GLASS`):
  - The surface is convex: the normal bends out from the middle, so the
    sky's reflection curves.
  - Fresnel is 6 % head-on and rises toward grazing angles, lifted by
    `GLASS.strength` 1.6 so it reads.
  - A coated lens's faint purple-blue tint (`GLASS.coat`).
  - The sun's glint off the outer element, and a smaller, dimmer one off a
    concave inner element.
  - Behind the glass, the tube's dark inside.
- **World-space reflection** (the owner: "that tiny skybox on that material
  is completely static, even when moving around in the level, turning,
  rotating ... it's like painted on the scope"). The engine's camera-space
  vector works on a canopy, which moves against the camera, but the rifle
  rides with the camera, so that vector never changed. The reflection now
  goes to the world's frame (the transpose of the near pass's view rotation)
  and samples the cube as the wet ground does (weather.js, `-x, y, -z`).
  Checked on El Alamein: the reflected sky changes as he turns (deep blue
  over a dark band one way, pale sky over the bright desert horizon 115
  degrees round).
- **Scoped**, only a faint sky reflection shows toward the rim. The sun
  glints are left out there: with the sun behind him they showed as two bright
  blots over the view (screenshot).
- **Checked** (Stalingrad, muted):
  - At the hip, the glass shows the sky and horizon curved, with the inner
    glint.
  - Scoped, the view is clean.
  - No console errors.

**Two surfaces, soft and coated** (the owner: "should the image be flipped
and movements inverted in this reflection? ... too sharp of an image on this
optics or ... showing too much of the skybox ... optics surface reflection are
a bit more complex and abstract no?"). The first glass was a crisp, fisheye
copy of the whole sky at about 10 %. Now (`pip-scope.js` `glassReflect`):
- **Front element:** gently convex (the normal bends 0.22, down from 0.45):
  an upright, shrunk image, 2 % head-on as a coated lens is, rising by
  Fresnel.
- **Inner element:** concave toward the eye, which turns the same sky upside
  down, smaller, fainter and softer. That is the "flipped" picture, and both
  are there in real optics.
- **Soft:** both are read off the cube's mipmaps (bias 3 and 5), not sharp.
- **Only what is bright:** the sky less a floor, so the ground and the
  horizon's detail drop out of dark glass.
- **The coating drifts with the angle:** a thin film's cosine bands, purple
  head-on toward green and amber as it turns away.
- **The sun's glint** off each surface (the inner one inverted with it).
- `GLASS.strength` 2.4, `coat` [0.85, 0.8, 1.0].

Checked on El Alamein at two headings: dark glass with a soft warm sheen and a
small glint one way, a faint band of sky the other. No crisp skybox; no
console errors.

## PiP for the K98 and the Gewehr 43 (2026-11-16)

The owner made ADS GLBs for the other two scoped rifles, the same way as the
No4's: an `ADS_Anchor` at the eye, and the rear lens as its own `ScopeLens`
material. They are in `viewer-4x/models/pip/`, which is git-ignored and served
locally (the production volume does not have them):

- `K98Sniper-ads.glb` (from `k98-sniper-ads.glb`): the German and Japanese
  scouts, and the Axis scout in both expansions.
  - Like the No4's: a 12-sided lens of 14.4 mm on `K98Scope`, and the
    scope's other primitive (373 points, the shipped one 312) as its housing.
  - The eye is 4.9 cm behind the lens.
- `Gewehr43_zf4-ads.glb` (from `gewehr43-ads.glb`): Secret Weapons' Gewehr
  43 with the ZF4.
  - The scope is modelled into the rifle's body, so the lens (93 points,
    11.6 mm) is a primitive of `Gewehr43_zf4SniperComplex`.
  - The body's other two primitives (206 and 1314 points, the shipped ones
    182 and 1138) are the housing.

Changes in `pip-scope.js`:

- **`PIP.weapons` and `PIP.glb`:** both rifles added.
- **The housing is every other primitive of the lens's mesh, in order.**
  - In the rig, a node of several primitives is a three.js group whose
    meshes are named for the mesh (`gewehr43_main_m1`, `_1`), beside the
    child nodes (trigger, load, clip). Those named meshes are swapped in
    order.
  - The swap only happens when the counts match; otherwise the rig's own
    meshes are kept, with a console warning.
- **`PIP.eyeFor`, a per-rifle eye distance (m) on top of `?pipeye=`.**
  - It is used by the eye (`ads.js`) and by the lens's apparent angle, so the
    picture still fills the glass.
  - The Gewehr 43's ZF4 has a deep eyecup, 2.1 cm behind the lens, and its
    anchor sat 1.6 cm behind that, so the cup filled the whole view (black at
    night). It gets 0.02.
  - That makes 3.6 cm from the eye to the back of the eyepiece, against the
    No4's 3.3 and the K98's 4.5. Moving the anchor back about 2 cm in Blender
    would do the same, and then the entry can go.

Checked (muted, 1600x900):

- **K98Sniper, Stalingrad, German:** the housing was swapped. Scoped, it
  showed the German reticle on the lens with the world around the scope; the
  scope's view took 1.5 ms.
- **Gewehr43_zf4, Telemark (Secret Weapons), German:**
  - Before the fix, the housing swap was refused, because the five meshes
    under the node (two primitives and three child nodes) did not match the
    GLB's two primitives.
  - After it, both primitives were swapped.
  - Without the eye offset the eyecup blacked out the screen. With it there
    is a ring of eyecup, the world around it, and the whole reticle; the
    scope's view took 2.7 ms.
- Not checked: daylight on the Gewehr 43, and a shot or bolt cycle while
  scoped with either rifle.

## Holding the breath (2026-11-23, not published)

The owner: "hold breath on sniper mechanic, super still when you lie down.
There must be a limit to how long you can hold your breath, when you hold it
too long, hit the limit the player will breathe heavy, shaking the scope more
than normal."

`viewer-4x/scope-breath.js` (`BREATH`). Scoped in (`isSniperScope`, scope-in
past 0.6, first person), the aim itself drifts with his breathing, a slow
figure of eight and a wander: 0.004 rad either way standing, 0.0024 crouched,
0.0006 prone, 1.8 times that walking. It turns the soldier's real look
(`world-soldier-tick.js` through `BREATH_HOOK`, after the tick's own look), so
the rounds go where the reticle is; the scope-feel layers are untouched.

Shift (`c_PIWalk`, the run key, which does nothing down the sights) holds
his breath: the drift settles to a tenth over 0.35 s, for up to 6 s of air.
Run out and he gasps for 4 s: the drift 2.6 times the normal and quicker, and
no holding again until his air is back to half (it refills a quarter a
second). The local player only; not in a multiplayer room (`?room=`), whose
server would not see the drift. `BREATH.on = false` turns it off.

Checked: in game (Berlin, scout, K98 scoped, standing), the look moved 0.003
rad in pitch over 3 s with no input. In Node (`createScopeBreath`), the
pitch's range over 6 s: 0.0062 standing, 0.0011 prone; holding, the air ran
out at 6 s into a gasp whose range was 0.010; unscoped, the offset eased back
to 0. Not played by hand; no breathing sound yet.

### The held breath's sounds (2026-11-23)

The owner's recordings (`~/Claude/sniper-sounds`, copied to
`viewer-4x/maps/_shared/sounds/sniper/`): "make the heartbeat loop when holding
down the breathe". `scope-breath-audio.js` `createBreathSounds`, run from the
breath's tick (`map.html` `BREATH_HOOK.look`): as the hold starts,
`hold-breath.mp3` once and `heart-beat-loop.mp3` looped (fading in over
0.25 s); as it ends (Shift let go, or the air runs out into the gasp), the
heartbeat fades out (0.3 s) and `breathe-out.mp3` plays once. Non-positional,
through the page's listener at the master volume (`BREATH_SOUND` levels).

Checked (Berlin, scout, K98 scoped, muted pane): the three files serve; Shift
down set the breath held, Shift up released it, no errors. A muted page keeps
its audio context suspended, so nothing was heard in the test.

## Key hint (2026-12-07)

The owner: "can you add a key hint for the sniper scope too? I think it's
holding down shift to hold breath". `viewer-4x/scope-hint.js` shows "RMB
SCOPE | <walk key> HOLD BREATH" over the weapon bar for 5 s as a scoped rifle
(`isSniperScope`) comes to hand, and again the first time it is scoped in.
The breath key is the player's own WALK binding (`controls.rowLabels`), so a
rebind shows. It is the bazooka's hint (`key-hint.js`). Checked in the
browser on El Alamein's scout; see `features/base-artillery-batteries`.
