# The Spitfire's reflector gunsight, collimated

Status: **built** 2026-11-20, local; not yet published. `viewer-4x/reflector-sight.js`,
ticked by `map.html` before the draw. `?reflectorsight=0` turns it off.

## What the owner asked

Retail's Spitfire cockpit borrows the Yak-9's sight: one small pane on the
`1P_Spitfire` mesh (`1P_spitfire_m1_Material4`, `texture/Yak9_crosshair_I.tga`,
12 vertices, 12 cm across, leaning back toward the pilot, from 1.11 m to 1.23 m
up) with a reticle painted on it. The owner made the Spitfire its own (only the
Spitfire: the Yak-9 keeps its sight):

- `maps/_shared/hud/optics/spitfire_sight_glass.png` (256 px): the pane's metal
  trim, its middle clear;
- `maps/_shared/hud/optics/spitfire_sight_reticle.png` (940 px): the GM2's ring
  and cross, glowing, the sight's centre at the picture's centre (the ring's
  radius 158 px);

and asked for it to behave as the real one does: a reflector sight throws its
reticle onto the 45-degree glass through a collimating lens, so it stands at
infinity; move the head and it holds still against the sky; it dims as the eye
leaves the lens's axis; it is light (no shadow, the same colour at night) and
glows.

## How

- The pane takes the trim (its material cloned, the old map's `flipY` and wrap).
- A second mesh on the pane's own geometry draws the reticle with a shader:
  for each point of the glass, the eye's line of sight through it, its angle
  off the sight's axis as tangents, and the reticle looked up there. The axis
  runs from the seat's eye (the hull's `Camera` node, `SpitfireCamera`, at
  `[0, 1.17, 1.099]` in the cockpit's frame, 72 cm behind the pane's middle)
  through the pane's middle, fixed in the aeroplane's frame. The cockpit's head
  motion (cockpit-motion.js: the lead into a turn, the roll lag, the sway, the
  sink) therefore never moves the reticle against the world, only against the
  glass, and it is seen only through the glass.
- Its size: the ring's radius is `ringOfGlass` (0.62) of the pane's half height
  as the seat's eye sees it (4.79 degrees): about 3 degrees, a ring about 105
  mils across, near the real GM2's 100.
- It dims as the eye leaves the axis, fully bright within `eyeFull` (3.5 cm),
  gone at `eyeGone` (16 cm), and fades under the trim (`edge`, 9 % of the pane
  from each side).
- Light, not a surface: added onto the frame, unlit and unfogged, never casting
  (`noCast`, and a ShaderMaterial without fog casts none, gfx-lab.js `casts`),
  at `gain` 2.4 past white so the bloom glows it.
- It rides the cockpit glass's late pass (level-shading.js
  `COCKPIT_GLASS_LAYER`, map.html `drawCockpitGlass`) as the pane's child, on
  its layer. Drawn on the pane's own surface, it computes its position as three
  does and sits a polygon offset toward the eye: with its own matrix product,
  half the pane lost the depth test to the glass under it.

## Checked

Battle of Britain, a Spitfire on the ground, the pilot's seat (`mute=1`):
fitted on entry (the interior arrives with the cockpit's graft; looked for
twice a second until it is there); the camera on the axis (0.000 m off it, its
look 0.14 degrees from it); a white map in place of the reticle filled the
whole pane; the reticle centred on the glass, ring and cross whole, glowing.
No console errors.

Not yet seen in flight on the owner's machine, nor at night.

## Retuned after the owner's first flight (2026-11-20)

The owner: the reticle was too big in the glass, too bright, and did not dim in
hard turns (the player camera was tilted and rotated somewhat).

- Size: `ringOfGlass` 0.62 -> 0.38. The ring is now about 1.8 degrees in
  radius, well inside the pane with the cross arms clear of the trim.
- Brightness: `gain` 2.4 -> 1.25, just past white, so the bloom still lifts it
  without the orange blow-out.
- Dimming: the eye's range is tighter (`eyeFull` 1.2 cm, `eyeGone` 8 cm; the
  head's sink and sway in a turn reach 6-7 cm, cockpit-motion.js), and it now
  also dims as the view turns off the sight's axis (`lookFull` 1.5 to
  `lookGone` 11 degrees). The cockpit's lead into a turn reaches 9 degrees and
  its roll lag 15, so a hard turn dims it most of the way and a level run keeps
  it full. The look direction is the camera's own, read in `onBeforeRender`.

Checked on Battle of Britain in a Spitfire on the ground: fitted, the smaller
ring centred in the glass, no shader or console errors. The in-flight dimming
is for the owner to judge.

## Published

Version 959261c4 on 1942reforged.com (2026-11-20), retuned, with play fixes 6 and 7. reflector-sight.js, map.html and both PNGs read back from the live site byte for byte.

## The Yak-9's sight flashed on entry (2026-11-20)

The owner saw the old painted sight for a split second on getting in. The
cockpit glb is retail's and carries the Yak-9's crosshair texture on the pane;
the trim was put on only once the interior had been grafted and shown, and the
page looked for it twice a second.

Fix: `fitSightGlass` (reflector-sight.js) puts the trim on the pane inside
map.html's `prepareCockpit`, on the detached interior before it is grafted,
compiled or shown (and before the walk-up prewarm grafts it), awaiting the
trim's texture. The reticle is now looked for every few frames, and found by
the pane's trim marker as well as by retail's texture name. The glb itself is
left as the export writes it: the texture is shared with the Yak-9 through the
shared texture store, and a re-export would put retail's picture back.

Checked on Battle of Britain: at the graft the pane already wears
`spitfire_sight_glass.png`; the reticle fitted within ten frames and draws.

Published as version 89f3581e (2026-11-20, the owner: publish the fix); reflector-sight.js and map.html read back byte for byte.

## The Bf 109's Revi, the gun line and the tuner (2026-11-21)

The owner made the Bf 109's sight (`maps/_shared/hud/optics/bf109_sight_reticle.png`,
the ring and cross with its glow; delivered 512 x 513, its last row cropped so
the picture's centre is the sight's) and asked for the Spitfire's system on
it, and for a way to adjust the sight and the head per plane: in BF1942 the
109's head sits so high that the sight aims into the airframe.

- `reflector-sight.js` now fits a list of planes (`REFLECTOR_SIGHTS`): the
  Spitfire as before, and the Bf 109 by its pane's picture
  (`texture/bf109_crosshair_H`, a yellow ring on a clear picture on
  `1p_bf109_m1_Material2`), whose painted ring is replaced by clear glass with
  a faint tint before the cockpit is first drawn, as the Spitfire's trim is.
  The ring is 158 of the picture's 512 px (`ringRadiusShare` 0.309).
- The 109's axis runs along the aeroplane's nose (`axis: 'bore'`) through the
  pane's middle, and the pilot's head is moved onto that line
  (`headOnAxis`): 4.7 cm down from the retail Camera node (eye at 1.250 m,
  pane middle at 1.203 m, 0.50 m ahead). The reticle then stands over the
  cowling, against the sky, centred in the glass.
- The head offset is the seat view's (`vehicle-camera.js` `eyePose`, in the
  hull's frame, not in the nose cam).
- The Spitfire is unchanged: its axis is still from its eye through the pane,
  which is already along the nose (0.002 off), and its head is not moved.
- The tuner, `?sighttune=1`: a panel while in a fitted cockpit; Shift +
  arrows move the head up, down, left and right, Shift + , / . back and
  forward, Alt + arrows aim the sight, [ / ] size, ; / ' brightness, H the
  head on the sight line or the retail seat, Backspace resets the plane, O
  copies the plane's row; Ctrl fine. The keys it takes never reach the game
  (plain arrows still fly). Saved in this browser per plane; a copied row goes
  into `TUNED` to make it everyone's default.

Checked in El Alamein: the 109's pane takes the clear glass and the reticle,
the head moves onto the line and the ring stands centred over the cowling;
the Spitfire's numbers are as before (pane 4.79 degrees, head 0); the
tuner's keys moved the head, aim and size, the game saw no arrow key, and
Backspace reset. Not seen in flight on the owner's screen.

The tuner's markers (2026-11-21, the owner: a red dot to help align the sight with the screen centre or the point of impact): a red
dot where the rounds go, the middle of the seat's guns on the trigger
(`c_PIFire`; the bombs left out) carried 200, 400 or 600 m along the nose (G
steps it), and a faint ring at the screen's middle. In the 109 the dot at
400 m fell in the middle of the reticle, the ring below it on the panel.

The view's tilt (2026-11-21, the owner: tilt the camera up and down only, not sideways): `viewUp`, degrees, per plane, - / = in the tuner (a
slider too). It turns the seat view about the eye's own sideways axis before
the neck turns (`vehicle-camera.js` `eyePose`, `headPitch`), not in the nose
cam. The sight's dimming takes the tilt back out of the look, so a tilted seat
does not dim the reticle. Checked in the 109: +2 degrees took the view from
5.0 to 3.0 degrees below the horizon and moved the shot dot down the screen;
keys sent through the page reached the tuner only.

## Where the 109's rounds really go (2026-11-21)

The owner: the red dot did not mark where the rounds went (his tracers met
below it). It had carried the guns' middle straight along the nose. The real
launch, read off rounds fired through the page's own path (`__fireOnce`, a
`?shots` hook in `test-hooks-vehicles.js`): the 109's two wing guns sit 2.41 m
either side and point 3.55 degrees below the nose and 1 degree in (crossing
about 140 m out), at 755 m/s plus the plane's speed.

- The dot now flies each muzzle's round as the page does (`barrelLaunch`,
  the gun's muzzle velocity with the plane's speed on top, drag and gravity,
  `stepBallistic`) to the chosen range. Checked: at 400 m the fired rounds'
  middle was 3.88 degrees below the camera's level line and the dot 3.75.
- The 109's sight is now harmonised with its guns (`axis: 'guns'`): from the
  pane's middle to the rounds' middle at 300 m (4.36 degrees below the nose),
  the head on that line, which moves it only 0.9 cm: the retail eye was
  nearly on the guns' line already. The reticle and the dot then coincide,
  on the cowling's top: from the retail seat the line the rounds fly is
  behind the cowling. That is the "aims into the airframe" of retail, and no
  head or sight setting alone uncovers it. Open: the owner's call between
  turning the guns up onto the sight line (as real ones were harmonised) and
  a higher seat with the view tilted down.

## The 109's guns harmonised with its sight (2026-11-21)

The owner settled the 109 with the tuner (now the default, `TUNED.bf109`:
head 2 cm down and 9 cm back, view tilted up 6.6 degrees, the sight 3.45
degrees above the retail guns' line, so 0.92 below the nose, size 1.37) and
asked for the guns to be aimed up onto it, so that it shoots where the sight
and the nose cam point.

- `turnGuns`: each trigger muzzle is turned from its retail turn (kept on
  `userData.retailQuat`) so its round crosses the sight's line 300 m out: the
  round flown as the page flies it with the plane at 120 m/s, the aim
  corrected by the miss twice. Everything that fires from the muzzle follows
  (`barrelLaunch`). Redone whenever the sight's line moves (the tuner's aim),
  so the guns follow the sight; the sight's own line is always worked out
  from the retail guns.
- The nose cam (C) is tilted (`vehicle-camera.js` `nosePitch`) so its middle,
  where its crosshair is, falls on the rounds 300 m out.

Checked in the 109 at 120 m/s, rounds fired through the page: their middle
0.22 m off the sight's line at 150 m, 0.16 m at 300 m, 0.04 m at 500 m (0.03
degrees at 300 m); the guns now point 0.4 degrees below the nose, not 3.55.
The tuner's dot at 400 m sat in the reticle's middle in the cockpit and 0.5 px
from the screen's middle in the nose cam. Not checked: a LAN room, where the
server's rounds are its own.

The owner's rows, made the defaults (2026-11-21): the 109 `headUp 0.01,
headForward -0.09, viewUp 4, aimUp 3.55, size 1.37` (the sight along the
nose; the guns follow it), the Spitfire `headUp 0.02, viewUp -0.4, aimUp
-0.4, size 0.5`.

Published as version d15ab708 (2026-11-21, the owner: "Publish now"): the 10 changed files and both horn samples read back from the live site byte for byte.

## WebGPU: the reticle z-fought the glass (2026-12-14)

Owner's report: the fighters' gun sight flickering on the WebGPU renderer.
The reticle lies on the pane's own surface, which writes depth. On WebGL
it sits a hair toward the eye through `polygonOffset`. three r169's WebGPU
renderer ignores `polygonOffset` entirely, so the reticle lost the depth
test to the glass on some frames.

In a Zero at 80 m/s, the reticle's brightness dropped to the bare
background (154, against 200-216) on some frames. `reflector-sight-tsl.js`
now lifts its vertices 4 mm toward the eye in the vertex stage. Over 90
frames after the fix the lowest reading was 204. The 204-220 ripple left is
the propeller disc behind it.

