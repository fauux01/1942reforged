# Bomber flyover (local mod)

The game's intro has a shot from a Berlin street up at a loose box of four
B-17s crossing the sky between the facades, low, for the picture. The owner
asked for that over the map: formations coming over now and then at
different heights, the planes in each a little off their slots and each
moving on its own (no copy-paste look), with their engines, and under it the
distant rumble of a city being shelled. Background props, like the aircraft
that crossed the sky in the old Medal of Honor games: nothing can hit them,
and they are on no map. Code: `viewer/bomber-flyover.js`, wired in
`viewer/map.html` (`bombers`), the flak's smoke in `viewer/battle-smoke.js`
(`flak`).

## The aircraft

Vanilla has no Soviet bomber (the owner's first choice): its one Soviet
aircraft is the Yak-9, a fighter. The intro's planes are B-17s (four engines,
the owner's higher-resolution frame), which bombed Berlin by day, so it is the
B-17: `models/B17.glb`, the template's own paint (olive drab; the desert
paint is only in the North African levels' variants, `B17.El_Alamein.glb` and
the rest).

Its wheels and gear, the static propellers (the blurred discs stay), muzzle
effects, the bombs on the rack and the collision hulls are left out; the
rest is merged once by material into 11 geometries, each one InstancedMesh
for every bomber in the sky (up to 40): 11 draws however many fly. Each
plane is a matrix a frame.

## A wave

| | |
|---|---|
| when | the first 15..25 s after the level is up, then one every 35..60 s (play test 4: "too long of a pause between the waves"; was 25..40 and 80..150) |
| a wave | 3..5 formations in the sky at once, each set off 0..2.5 s after the one before (so the whole wave is within about 120 m along its course and inside the 400 m haze together), each at its own height, at least 25 m off every other |
| across | the formations spread evenly up to 90 m either side of the wave's line (plus or minus 25 m), the line within 60 m of the camera, so most of the wave is over the street the player is in |
| a formation | 4..6 planes in a staggered box (`SLOTS`, in spans of 32 m), each 0.25 span and 3 m off its slot |
| height | 80..240 m over the ground under its pass |
| course | from the north, down Berlin's long north-south street where the sky is easiest to see, give or take 6 deg (bearing clockwise from north; north is -Z on these maps, east +X), from 1,700 m out to 1,700 m beyond |
| speed | 45..55 m/s (slow, for the picture) |

Play test 2 ("there should be more formations at the same time, just at
different heights", "from north to south instead as that is the most busy
street"): the first cut flew one or two formations a wave from the west,
the second 9..20 s behind, so one was ever in sight. Measured: two waves
held still overhead drew 38 bombers in 8 formations, layered by height (the
lower bigger and darker, the higher paler in the haze).

Each plane on its own: a bob of 0.5..1.5 m (two sines), a roll of 2..5 deg
plus a dip into its own sideways drift of 1.5..4 m, a pitch of 0.5..1.2 deg
and a yaw of 0.4..1 deg, every rate and phase its own.

Berlin's haze runs 0..400 m (the view distance at its 400 % default) and the
camera draws to 420 m, so a formation comes out of the haze, crosses and goes
back into it. At full strength the haze made a bomber 150 m up a pale ghost;
the intro's are dark shapes against the sky, so the bombers take 45 % of it
(`haze`, mixed after the page's own fog chunk).

## Sound

All the game's own, from the shared sounds:

- **engines**: `veaB17run` on the first three planes of a formation and
  `b17hiprop` on its lead (a wave of five is about twenty loops), each a
  looping voice through a low-pass for the air (16 kHz at the plane, 450 Hz
  floor, `exp(-d / 650)`), an inverse-law panner (70 m reference), doppler
  from the closing speed (clamped 0.85..1.18), faded over the path's first and
  last 8 s; placed a block at a time (`audio-krate.js`). Measured on a pass
  overhead at 120 m: the pitch from 1.18 coming in to 0.97 overhead to 0.87
  going, the mix from -38 dB (the level's bed) to -20 dB overhead;
- **flak** (play test 3, "flak explosions around the bombers... as it would
  IRL"): the game's own flak shell burst, `e_FlakBig`, the AA guns' round:
  a white flash (`e_MuzzAssult_o`) and a yellow one (`e_fire4`), 0.2 s each,
  growing to 10 m, and a black burst cloud (`e_flak2`, 10..11 m, 1.5..1.8 s),
  played silent through the page's effect player; then a black cloud of the
  page's own that hangs 6..9 s (`battle-smoke.js` `flak`). Its sound is the
  script's own, `shellimpact2` at half pitch, and `flaksmall` for the crack
  past 180 m, both placed at the burst and late by the distance over
  343 m/s (a burst 200 m up is heard 0.6 s after its flash), dulled by it.
  As a battery fires: while a formation is within 1,100 m, a salvo of 3..4
  shells every 1.4..3.2 s at one formation, the bursts within 0.7 s of each
  other, led ahead of its lead (-40..160 m along its course), 130 m either
  side, and -40..+20 m off its height (fuzes short more often than long);
- **the city** (play tests 6 and 7: "did you add distant bombs exploding
  around the map... as a bombed city ambience?", "make the bombing sounds
  constant, there would also be artillery shelling all day"), all far off,
  not placed, panned (half the time to the front's side, one per level), and
  through the listener, so the room, the street and a deafening act on it:
  - far blasts (`explfar`, `expldst`, `explnrmfar1`, `explnrmdst1`,
    `explrevdist2/3`, `explrev1/3/5/7`): one every 0.7..2.2 s, 40 % of them
    a salvo of 2..5, pitched down (0.72..0.95), low-passed at 350..1,400 Hz,
    at 0.3..0.7: their tails overlap into a rumble that never stops (the first
    cut, every 2.5..9 s at 0.16..0.45 under 850 Hz, went unheard under the
    guns);
  - an artillery barrage, 3..7 shells over 2..5 s, every 10..25 s;
  - a shell coming in (`Shellwhine`) and its burst 1.2..2.2 s later, every
    40..90 s;
  - other streets' fighting, a distant gun every 3..8 s (`mgdist1..20`,
    `rifle-distance1`, `BFMGdist`, `AVMGdist`, `CAMGdist`, `SFMGdist1/2`,
    `Handgranade_dist`), low-passed at 1.5..4.5 kHz;
  - each bomber wave's bombs: 8..16 hits rolling across the horizon over
    4..9 s, 20..35 s after the wave set off.

  Measured: 39 of them in 20 s; with no shot fired and no bot on the level,
  the mix at -20 dB (median; -27 at its quietest) where the street's own bed
  was -38.

**A bug the flak exposed** (play test 5, "MG42 and other mounted machine
guns even on vehicles have no muzzle flash anymore"): the effect player pools
a sprite's mesh by its shared material, not its template, and writes a
sprite's colour only when its spec has a colour ramp. `e_FlakBig`'s flash ends
its life at black on `e_MuzzAssult_o`, the same texture and blend as a mounted
gun's `em_1P_MuzzHeavy`, which has no ramp; a gun flash handed a mesh the
flak left black drew at `#010101`, additive, so not at all. A pooled sprite
now puts back its template's own colour when its spec has none
(`viewer/effects.js`, `material.userData.baseColor`). Measured on the MG42:
the flash particle 1 m from the eye at `#ffffff` in 60 frames of a one-second
burst, drawn.

## Switches and checks

`?bombers=0` turns it off; `?bombers=1` runs it on any level (by default
Berlin only). With `?shots`, `window.__bombers.stats()` gives what is in the
air (planes, voices, their pitch, the lead's place) and the counts, and
`window.__bombers.launch(alt)` sends a formation now at `alt` m (no argument:
a wave). `window.__flakAt([x, y, z])` hangs a flak cloud, and
`window.__playEffect('e_FlakBig', [x, y, z])` plays the game's burst.

Not done: a Soviet bomber (none in the three vanilla packs); escorts.

## Out of the haze, not out of the clip (2026-11-23, not published)

The owner: "They kinda just appear too close to the map ... come into view
from a very sharp edge." The camera's far plane is the level's view distance
(Berlin's fog, about 400 m), the formations start 1.7 km out, and they carry
only 45 % of the haze (`FLYOVER.haze`), so they were cut in at the far plane
still crisp. Now the haze on them rises to all of it from 55 % to 96 % of the
far plane (`FLYOVER.hazeIn`, a shared `bfFar` uniform set each frame from
`page.camera.far`): at the clip they are the colour of the haze wall and come
out of it as the terrain does. Checked: the shader compiles on Berlin and a
launched wave flies; not looked at by eye in a visible pane.
