# Battle audio (local mod)

The owner asked for audio that depends on where the player stands: echo and
reverb, guns that sound bigger indoors than in the open street, sound off the
walls, and a muffled mix with ringing ears after a blast or a gun fired right
beside him. Retail plays every voice dry and positional (DirectSound3D), and
its hearing never changes. Code: `viewer/audio-environment.js`, wired in
`viewer/map.html` (`audioEnv`, `deafenNear`) and `viewer/world-fire.js`
(`shade`).

## The chain

The whole mix (three's `AudioListener` gain, so the radio, voices, engines and
guns all go through it) is re-routed before the page's limiter:

```
listener.gain -> muffle (lowpass) -> dry gain ---------------------> limiter
                       \-> highpass 160 Hz -> room send   -> room reverb   -> limiter
                                           -> street send -> street reverb -> limiter
                                           -> 4 echo taps (delay, panner)  -> limiter
ringing (3920 + 4080 Hz sines, beating) -> ring gain ----------------------> limiter
```

The reverbs are generated impulse responses: a small room's (0.9 s, dark) and a
street's (2.1 s, with slaps that flutter between the facades).

## Where the ear is (`probe`, every 0.25 s)

Twelve rays round the camera (45 m) and one straight up, with the level's own
collider:

| reading | rule | room send | street send | echoes |
|---|---|---|---|---|
| indoors | a ceiling within 9 m and at least 60% of the rays meeting a wall within 12 m | 0.42 | 0.06 | half level |
| boxed in | no ceiling, but at least 83% of the rays meeting a wall within 8 m | 0.29 | 0.12 | half level |
| under a roof | a ceiling, the walls open | 0.17 | by enclosure | full |
| street or open | no ceiling | 0 | 0.05 in the open up to 0.32 with walls close all round (`enclosure`) | full |

"Boxed in" is there because most of Berlin's houses have no roof in their
collision mesh: casting down over a 600 m square around the centre, 230 of
3,721 columns hit anything but the ground. Where a room's ceiling does
collide, it is found (measured: two ground-floor rooms at (1672.5, -1765) and
(1682.5, -1765) read indoors, enclosure 0.91 and 0.98; the street at
(1800, -1868) reads open, 0.57).

The echoes: the nearest wall in each quarter round the camera's facing gives
one tap, delayed by the way there and back (2d / 343 m/s, nothing past
0.26 s), quieter the farther the wall, panned to its side. Measured on a test
street with walls 6 m to either side: two taps at 35 ms, left and right. In a
3 m room: four taps at 18 to 28 ms.

## Each gunshot (`shade`)

A shot the world-fire buses play (every soldier's and gun's report) gets its
own lowpass. The air takes the highs off with distance (20 kHz at the ear,
about 6.8 kHz at 280 m, never under 2.5 kHz), and a shot with a wall between
it and the ear drops to 0.7 to 2.1 kHz and to 55% of its level.

## Deafened (`deafen`)

`amount` 0..1: the muffle shuts to `20000 * (1 - a)^3.2` Hz (never below
260 Hz), the mix drops by up to 45%, and the ears ring. It holds for
0.4 + 2.2a seconds and opens again slowly. Measured at 0.9: 260 Hz and 60%
level with the ringing until 1.5 s, 3.7 kHz at 3 s, 11.7 kHz at 5 s, 18.9 kHz
at 11 s. A new hit only ever makes it deeper.

What deafens the human (not while dead or in a vehicle):

- a blast within twice its splash radius + 6 m, by how close it is;
- a hull blowing up within 28 m;
- a tank's or an emplacement's cannon fired within 16 m (scale 0.55);
- a bot's rifle or machine gun fired within 4 m (0.2, an MG 0.3).

## Play test 2: the sound cut out, suppression, a truer ringing

**The cut-out.** Measured on an offline context: 64 samples that are not
numbers fed into a lowpass biquad make it put out nothing else for good
(every sample after them NaN), while a convolver recovers once its tail has
passed and Chrome's compressor within the block. The muffle is such a
biquad across the whole mix, so one glitch from any voice silenced the page
for the rest of the session. Now:

- the mix passes a guard first, an AudioWorklet (`bf-audio-guard`) that
  zeroes any sample that is not finite or past +/-64 and counts them
  (measured: 128 bad samples injected, none out, the tone under them
  unchanged);
- bad samples still coming after a second mean a voice's own filter upstream
  holds them: the world-fire buses' shade filters are built again
  (`WorldFire.resetFilters`), every two seconds it lasts;
- the limiter's output is read every quarter second; anything not a number
  there and the chain and a fresh limiter are built again;
- a context that was running and stops (the system took the device, the
  machine slept) resumes on the next key or click.

Each says so in the console (`audio guard: ...`, `audio environment: ...`),
and `__audioEnv().health` counts them (`caught`, `episodes`, `repairs`,
`lastIssue`). What sent the first bad sample is not known yet: the console
line is the lead if it happens again.

**Suppression** (`viewer/suppression.js`, drawn by `post-fx.js`
`suppress`): the screen's edges sink toward black and a little grey, and the
corners blur (a 24-tap golden-angle spiral whose radius grows to 1.4 % of the
screen's height at the edge), the middle left sharp and the HUD untouched.
Measured at 0.9: the corner 45 % darker, the top edge 15 %, the middle as it
was. What drives it:

- whatever deafens him, at 0.95 of the same amount;
- a bot's round whose line passes within 3 m of the camera (and not within
  2.5 m of its own muzzle), up to 0.3 a round by `(1 - d/3)^2`, stacking;
- it rises in about 60 ms, holds 0.35 s, and falls with a 1.7 s time
  constant; nothing while he is dead or in a vehicle; none with `?fx=0`.

**The ringing**, as people describe it after a gun or a blast: one pure tone,
not the two beating sines of the first cut (a 160 Hz warble):

| part | what |
|---|---|
| tone | a sine at a pitch of its own each time it starts afresh, 3.4..4.6 kHz; a bang while it still rings keeps the tone |
| waver | 7 cents at 0.27 Hz, so it is not a test tone |
| breath | white noise through a bandpass at the tone (Q 24), under it |
| air | a hiss around 7.2 kHz at the bang, gone in 0.25..0.7 s |
| envelope | in over 120 ms, holds 0.3..1.3 s, fades with a 0.9..3.4 s time constant (by how hard he was hit); peak 0.042 at a blast at the ear |
| sag | the tone sinks up to 3.5 % as it fades |
| ear | louder in the ear toward the bang (pan up to 0.6; measured 3.1 times the level in the near ear) |

`RING` in `audio-environment.js` holds every number. `__deafen(a, [x, y, z])`
(with `?shots`) rings it from a place, and `__suppression()` gives the
suppression's level and counts.

## Play test 3: it still cut out, and came back after a while

Hunted on the play page with the context running and its output sent
nowhere (`ctx.setSinkId({ type: 'none' })`, nothing audible), meters on the
mix's entry, after the guard, after the muffle and after the limiter, read
four times a second:

- four minutes of a 64-bot fight at 49 fps (89 rounds past the player): no
  stage went silent, the guard caught nothing, no underruns
  (`ctx.playbackStats`);
- 60 gunshots a second for 20 s from 3..120 m: the same;
- panners at the ear, with a linear law whose reference is its maximum, a
  zero cone, a source 1e30 m off: no sample that is not a number (Chrome 152).

What did reproduce it, by its own numbers, was the deafening: a blast at
the ear took the whole mix to 260 Hz and 55 % for 2.6 s and gave it back
over about 8 s, which to a man who did not see the shell land is the sound
cutting out and coming back. The splash reach also grew without a cap
(`splashRadius * 2 + 6`, a bomb's well past 50 m). Now (`DEAF`):

| | was | now |
|---|---|---|
| floor | 260 Hz | 700 Hz |
| the mix down by | 45 % | 30 % |
| held | 0.4..2.6 s | 0.3..1.5 s |
| back, time constant | 0.8..3.2 s | 0.6..1.8 s |
| a blast's reach | splash x 2 + 6 m | the same, at most 36 m |

Measured on the page, a full deafen: the output at 0.07..0.2 RMS through the
hold (never near silence), the muffle back at 1.7 kHz at 1.6 s, 5.4 kHz at
2.0 s, 8.4 kHz at 2.4 s.

And for anything else:

- **the guard tells at once**: its first bad block is posted straight away
  and the gunshot filters are rebuilt then (was: after a second, so a
  poisoned filter upstream had the guard zero the whole mix that long).
  Measured: one slot's filter fed 64 such samples was replaced within
  250 ms, the output never dropped, no cut-out reported;
- **a cut-out detector**: sound coming in (RMS over 0.01 at the entry) and
  next to none going out (under 0.0015 after the limiter) for 0.75 s on the
  audio clock is reported once, with why: deafened (by what and how far,
  e.g. "a blast 9 m away"), bad samples, or "cause unknown" with the levels,
  the muffle and the limiter's reduction. It and the limiter check run on
  their own 250 ms timer, not the game's frame. Measured: a forced cut
  (the guard's output taken off) reported after 0.75..1 s;
- everything the mix catches is said in the game's own console (`Audio:
  ...`) as well as the browser's.

Fixed on the way: the guard, once loaded, took the entry off every node it
fed (`entry.disconnect()`), the detector's input meter among them; it now
takes off only the edge to the muffle.

`window.__audioNodes()` (with `?shots`) hands over the live nodes for a check
like these.

## Play test 4: in the thick of it, it cut out and back all the time

The owner: always under a lot of fire, "cuts out and back all the time", and
a video in another tab played on through it. It was the audio thread running
out of time: every 128-sample block (2.7 ms) has to be worked out before its
deadline, and each one that is not is a gap.

How it was caught: the play page with its output on the real device behind
a zero gain (nothing audible, the device's clock real), the player kept
alive, trigger held, put every 10 s beside the densest cluster of live bots
(12..22 within 25 m), 60 s, `ctx.playbackStats` underruns counted. Earlier
hunts sent the output nowhere (`setSinkId({ type: 'none' })`) or stood in an
open street, and saw none.

| run (the same crowd test) | missed blocks / min | sound lost | fps |
|---|---|---|---|
| everything as it was | 37 | 197 ms | 48 |
| the guard off (`?audioguard=0`) | 22 | 117 ms | 55 |
| this module off altogether (`?audioenv=0`) | 20 | 107 ms | 50 |
| the fix off (`?audiokrate=0`), a second run | 64 | 341 ms | 45 |
| **the fix on** | **1** | **5 ms** | **60** |

So the environment chain added some, but the load was the panners
(`viewer/audio-krate.js`). three.js moves the listener every frame with a
one-frame `linearRampToValueAtTime` on its position and orientation, and
every `PositionalAudio` the same way; `engine-audio.js` moved its gunshot
and engine panners so too. A parameter under a ramp is sample-accurate: the
panner works out distance, azimuth and gains for every sample instead of
once a block, and a listener under a ramp puts every panner on the page in
that mode. A crowd fight runs 40..75 voices at once (measured: 105 buffer
sources and 65 panners made a second, all equal-power). Now the listener,
three's positional sounds and the engine's panners write their place with
`setValueAtTime` once a frame, and only when it moved 2 cm or turned about
0.1 deg (`KRATE`). The frame rate rose too: the main thread no longer
schedules nine ramps a frame per sound.

Also from this round:

- the deafening's own cut-out reading and the guard as in play test 3;
- a dip watch, ten times a second: the output 12 dB under its own recent
  ratio to the input for 150 ms or more is counted, and said at most every
  5 s with what the chain was doing; and the audio thread's missed blocks
  (`playbackStats`) are said in the game's console ("the audio thread missed
  N blocks"), so a recurrence names itself;
- switches for an A/B: `?audioenv=0` (none of this module), `?audioguard=0`
  (no guard worklet), `?audiokrate=0` (the old ramps).

## Play test 5: it came back after 5..10 minutes, then often

The owner, after a long session with 64 bots: "it did take 5-10 minutes for
the audio to first start cutting, then it starting cutting a lot after the
first time". With the first two changes below in, "after a while it start
glitching out still, but now it makes a weird glitch noise instead of total
silence... a sharp ugly sound".

**The cause: the audio thread was more than half full.** Its real-time
thread (priority 97R in `ps -M` on macOS) read off the renderer's own
counters, once the page's 64-bot match was a minute in: 50..60 % of a core
on a clean page, from the first minute on. The mix's own chain was little of
it (reverbs, echoes and the guard all taken out: about 6 points). The rest
was the graph's size. Every layer of every sound patch (an engine's, a
gun's, a pooled effect's: `engine-audio.js` `Voice`) had its gain wired to
its panner, and each panner to its patch's bus, from the moment the patch
was built: 788 voices on 106 panners a minute in, 1,341 nine minutes in,
nearly all of them silent. Chrome works through every node on the graph
every 128-sample block whether anything reaches it or not. Measured on a
bare context: 1,000 gains with nothing playing into them, into 100 panners,
held 21 % of a core (the same at gain 0 and with no automation on them);
unwired, 0.5 %. A real-time thread on macOS that keeps overrunning the time
it asked for is demoted, and then it loses to the game's own threads: fine
for minutes, then breaking up again and again.

Now (`EngineAudio#wire`, `#unwireIfIdle`) a voice's gain is put on the
graph by the play that starts it, and taken off when its last play ends (or
is stolen, or the patch is silenced); its group's panner goes on with its
first sounding voice and off with its last. The patch's bus stays wired
(`world-fire.js` splices its shade filter in after it). Measured in the
same match, a minute in: 51 of 788 voices and 34 of 106 panners on the graph
at a time. The audio thread's share of a core, `?audiowire=0` putting the
old wiring back for the A/B:

| where | every voice wired (`?audiowire=0`) | wired while it sounds |
|---|---|---|
| the spawn flag, the match going on round him | 50..60 % | 16..29 % |
| the play test 4 crowd (14..32 bots within 25 m, trigger held, 60 s) | 47..55 % | 34..42 % |

No missed blocks, cut-outs or dips in either crowd minute in the app's
pane, and the output meter read sound all through (0.15..0.24 RMS).

Also changed on the way, each a smaller share of the same load:

- **The output buffer** (`viewer/audio-krate.js` `AUDIO_LATENCY`,
  `installAudioContext`, called from `page-audio.js` before the listener is
  made). three.js makes its context with the default `interactive` hint,
  which Chrome gives as the smallest buffer the device takes: 5.3 ms on this
  Mac, so any stall of the audio thread past that is a gap. The hint is
  20 ms now: 21.3 ms measured, 16 ms more between a shot and its sound.
  `?audiolatency=<seconds>` sets it, `?audiolatency=interactive` puts the
  old one back.
- **Targets set again every frame** (`viewer/engine-audio.js` `#ramp`). A
  value under `setTargetAtTime` only closes on its target, so every voice
  set the same target each frame: 8,000 automation events a second nine
  minutes in. Now a target is set only when it moves by more than 0.3 % of
  the last (`RETARGET`; 5 cents of pitch, 0.03 dB).
- `bomber-flyover.js` and `destructible.js` make their panners through
  `configureDs3dPanner`, as every other module does (`test_ds3d_pan.mjs`).

Ruled out: no sound plays on after it ends (the live sources steady at
100..180); nothing writes to a finished source; the page's memory rises and
falls with collection and does not climb.

How it was measured, for next time: the play page with its output on the
real device behind a zero gain spliced after the limiter (nothing audible,
the device's clock real), the browser pane in view (a hidden pane draws at
1 fps and proves nothing), and the renderer's threads read with `ps -M -p
<pid>`: the 97R thread's user and system time over an interval. Holding
JavaScript references to every node made (to count them) keeps finished
sources alive and inflates both the count and the load: count with weak
references, or not at all.

If it comes back, the game's console (tilde, `~`) says why: "the audio
thread missed N blocks" is the load, anything else names its cause (play
tests 3 and 4).

## Doppler

Engines already have it (`engine-audio.js` pitches each vehicle's loop by its
closing speed). Gunshots carry no travel delay or doppler: a round's report is
a few hundred milliseconds, and retail plays it at once.

## Name tags, and the cinematic mode (H)

H was the name tags' key; it is now the cinematic mode's (`viewer/map.html`
`setCinematic`, the owner: "hide whole HUD, all of it. make it cinematic...
keep the crosshair only"). On: the HUD painter (`viewer/hud.js`
`onlyGroups`) paints its `crosshair` group alone (the cross's hit marks and
a scope's picture; the cross itself is the DOM `#crosshair`) and none of its
overlays (the capture rings), and the page's own layers over the view are
hidden: the name tags, the minimap, the console readout (the FPS lines with
it), the comms canvas (the F1..F8 radio bar, its menus, the chat) and the
scout view. The weapon in hand, the lens flare and every effect stay: they
are the picture. `?cinematic=1` starts in it; `?tags=0` still starts the
name tags off. The name tags' remembered setting (`localStorage`
`bf42-nametags`) is dropped and cleared: with H gone to the cinematic mode
there was no key left to turn them back on.

## Test hooks (with `?shots`)

`window.__audioEnv()` gives the reading (`indoor`, `boxed`, `roofed`,
`enclosure`, `walls`), the mix (`cutoff`, `dry`, `room`, `street`, `ring`,
`tone`, `pan`, `echoes`) and its `health`; `window.__deafen(a)` deafens; `window.__setNametags(on)`;
`window.__setCinematic(on)`. A muted
page (`?mute=1`) keeps its AudioContext suspended, so the mix values do not
move there: check the curves on an `OfflineAudioContext` with
`createAudioEnvironment` and a fake `listener`, `limiter`, `camera` and
`collider`, as this note's numbers were.

Fixed during the build: `AUDIO_ENV` first had two `open` keys (the open-air
send and the muffle's clear cutoff); the second won, and the street reverb
went out at gains of thousands. The cutoff is `clear` now.

Not done: sound that travels through a doorway (only a straight ray decides
"through a wall"), per-voice reverb (every voice shares the listener's room,
so a shot outside heard from inside rings like the room), and the human's
own hand guns deafening him.

## Suppression, heavier and by distance (viewer-4x, 2026-11-09)

Local mod (`suppression.js`, `post-fx.js`). The owner: higher blur, further toward
the middle, heavy black vignette, by where you stand and how close it lands.

- **The look.** The blur's radius tops out at 5 % of the screen's height (was
  1.4 %) and its inner edge moves in as suppression grows, leaving the very middle
  clear. Past 2 % it takes 40 taps, each pixel's spiral turned by interleaved
  gradient noise; below that the 24 taps as before, so aiming costs the same.
  The vignette closes in the same way and goes to 96 % black (was 62 %).
- **Rounds.** Passing within 7 m counts (was 3 m), `0.35 * (1 - d/7)^1.5` a round,
  stacking. A single round at 1 m is 0.27, at 5 m 0.05; twelve rounds of a spray
  reach 1.0 inside 3 m, 0.54 at 5 m, 0.08 at 6.5 m.
- **Blasts.** The deafening's own distance law, at full weight: a shell at 5 m
  0.75, at 15 m 0.32, a vehicle at 20 m 0.19, a grenade at 3 m 0.85.
- **Where you stand.** A blast with something solid between it and the player's
  eye counts 0.45 (`wallBetween`, one ray per blast). Rounds need no such test:
  one that stops short never passes him.
- A gun fired beside the player, which rings the ears, goes in at half (`deafenNear`).

It holds 0.5 s and falls with a 2 s time constant (0.35 and 1.7 before). Checked on
Berlin: the shader compiles, 86 fps at full effect in the pane. The numbers above
are `createSuppression` run by itself; no real spray or shell was timed.


### The blur, made cheap (viewer-4x, 2026-11-09)

The owner: under 20 fps in a battle. The wide blur read the frame 41 times for
nearly every pixel at full resolution. `post-fx.js` `blurScene` now shrinks the
frame with the bloom's dual filter (a half, a quarter, an eighth, a sixteenth, and
back up to a quarter), only while the suppression shows, and the composite mixes
three of those copies by how far out the pixel is and how bad it is: 4 reads a
pixel, not 41. While suppressed, the aiming edge blur uses the same copies; not
suppressed, it is still its own 24-tap spiral.

Berlin, no bots, standing still, a 5120 x 2880 drawing buffer, level held at 1:
17 fps before (42-55 with it off), 54.3 now (54.7 with it off). Compared by
screenshot against the old blur at levels 0.55 and 1.

## Distant fire (viewer-4x, 2026-11-09)

Local mod (`distant-fire.js`, `?distantfire=0` takes it away). The owner, with the
longer view: a gunner seen clearly and not heard; wanted the far rumble of Squad or
Arma. A hand weapon's patch ends its far layer at 120..150 m (`Volume <- Distance`:
StG 44 70..120, MP40 and Thompson 10..150), K98 at 380 m and well under hearing.

The game ships far recordings the page was not playing: `Weapon_SG_dist`,
`Weapon_DPMG_dist`, `Weapon_bar_dist`, `Weapon_thomson_dist`, `Weapon_Type99_dist`,
`EXPLDistance` (extracted to `maps/_shared/sounds/`), with the already extracted
`rifle-distance1`, `explfar`, `explnrmfar1`, `explrevdist2/3` and `Handgranade_dist`.

Each round or blast (`playWorldShot`; a hull's gun; `guns.onImpact`; `hullBurst`)
adds one voice past 50..110 m, fading in to full by 110..200 m, then falling as
`(120 / d)^0.8`, out to 700 m (pistol), 1.2 to 1.8 km (small arms, grenades), 3 km
(cannon) and 3.5 km (shell), the last tenth fading.

- It arrives at 343 m/s: 300 m 0.87 s, 600 m 1.75 s, 1200 m 3.5 s (at most 4 s).
- Four bands by distance (`DISTANT.bands`), see the second pass below.
- A blast is the broad recording, a low boom under it and a long tail; a cannon
  the first two, a little higher.

The cost is bounded: the filters and the tail are shared, a voice is three nodes, a
shooter starts one per 0.085 s at most, 30 sound at once. Berlin with 64 bots gave
about 12 far rounds a second. Checked muted, by the voices started, their waits and
their gains; nobody has heard it yet, and the levels are first guesses.

### Distant fire, second pass: measured against a real recording

The owner: the first version sounded artificial, above all at middle range, and
sent a real recording of distant gunfire. Nothing here can listen, so both were
measured (band energy, centroid, stereo correlation, decay; the first version's
chain simulated with the game's samples).

| | centroid | 5-10 kHz | 20-160 Hz | stereo corr. |
|---|---|---|---|---|
| The recording | 1671 Hz | -10.6 dB | -15, -11 dB | 0.10 |
| First version, 300 m | 994 Hz | -30.5 dB | -12, -13 dB | 1.00 |
| First version, 600 m | 527 Hz | -45.8 dB | -7, -9 dB | 1.00 |
| Now, 300 m | 1803 Hz | -11.4 dB | -16, -13 dB | 0.30 |
| Now, 600 m | 1524 Hz | -13.6 dB | -15, -13 dB | 0.08 |

So the lowpass, the bass shelf and the two feedback echoes went. Each band is now
a 50 Hz highpass, +4 dB shelf at 220 Hz, +5 dB at 380 Hz, -2.5 dB at 1 kHz and an
air shelf of 0, -1, -3 and -6 dB (a 9 kHz lowpass in the last), and a level of dry
(1, 0.7, 0.45, 0.3) against a send (0.4, 0.7, 0.95, 1.2) into one diffuse tail: 2.2 s
to -60 dB, a different noise in each ear, darkening as it dies (`makeTail`, one
stereo convolver, its input mono so the tail comes from all round). The band edges
are 220, 520 and 850 m. The MP40 and MP18 take `rifle-distance1`, as retail's
scripts name; the Thompson's own recording is band-limited.

The real module rendered offline, the StG 44: correlation 0.31 / 0.11 / 0 / 0.01 at
150 / 300 / 600 / 1000 m, -40 dB about 1.4 s after the peak. Still not heard by
anyone here. Reference only: the owner's recording is not in the game.

### Supersonic cracks (viewer-4x, 2026-11-09)

Local mod (`distant-fire.js` `crack`, hooked where a bot's round suppresses the
player, so the same rounds in `map.html`; `?distantfire=0` takes it away too). The
game files only have whizzes (`bulletair`, retail's passing round, which still
plays), so the crack is synthesised as what a shock wave is: an N-wave about 1 ms
long, the ground's copy 3 to 6 ms behind it, a little hiss of torn air (`makeCrack`).

The timing is the Mach cone's. With the real muzzle speed and drag of
`ballistics.js` (v = v0 e^(-k s)) and a Mach angle m (sin m = 343 / v), what reaches
an ear `b` m off the line was shed `b tan m` before the closest point and travels
`b / cos m`. It comes from where it was shed, and arrives before the report.

| Round, range, miss | Crack | Report |
|---|---|---|
| K98, 300 m, 3 m | 0.440 s | 0.875 s |
| K98, 100 m, 1 m | 0.138 s | 0.292 s |
| K98, 500 m, 20 m | 0.814 s | 1.459 s |
| StG 44, 200 m, 2 m | 0.334 s | 0.583 s |
| DP, 150 m, 5 m | 0.200 s | 0.438 s |
| MP40, 30 m, 2 m | 0.079 s | 0.088 s |

No crack: a round under Mach 1.06 where it passes (the Thompson, an MP40 at 200 m),
one stopped short of the shedding point, behind the muzzle or within 8 m of it, or
over 60 m off the line. Overpressure goes as `(3 / b)^0.75`, N length as `b^0.25`,
and SMGs and pistols are quieter. At most 14 at once. A bot's round only; the
guns on hulls and planes do not crack (no line reaches this hook). Not heard by
anyone here.

### Distant fire, third pass: booms, not metal

The owner: "someone hitting metal against metal ... a pickaxe against stone", too
weak; make it boom. Partial prominence (the strongest narrow partial over its
third-octave neighbours, 500 Hz to 9 kHz) over every candidate recording:

| Recording | Prominence | Spectral centre |
|---|---|---|
| `Weapon_DPMG_dist` (every MG and hull gun, until now) | 15.9 dB at 8.4 kHz | 3132 Hz |
| `EXPLDistance` (every blast, until now) | 10.7 dB at 926 Hz, 1 s long | 687 Hz |
| The owner's real recording | 4.2 dB | 1674 Hz |
| `mgdist1..19` | 2.0 to 5.6 dB | 275 to 1090 Hz |

So a round is now one shot cut from an `mgdist` recording (`cutShots`, by onset at
load: 169 of them), with its pitch by the gun (MG 0.92, rifle 1, SMG 1.1, pistol
1.22) and only the low ten recordings past 520 m. Blasts are `explmed` or `expldst`,
`explfar` or `explnrmfar1` under it, and `explrevdist*`. The tone lost its mid cut,
the tail is darker (5.5 to 1.1 kHz), `DISTANT.level` went from 0.9 to 1.25.

The crack lost its second N-wave (two copies a few ms apart ring like a struck
plate, a comb), its N is 2.4 to 4.6 ms, most of it is noise, and it is half as loud.

Rendered from the real module, one K98 shot: peak 0.51 / 0.27 / 0.12 / 0.05 at 150 /
300 / 600 / 1000 m (0.22 / 0.08 / 0.04 / 0.03 before), 60 to 77 % of the energy under
600 Hz. Which of the DP sample, the blast or the crack was the metal he heard is
not known; each was changed. `?distantfire=0` takes all of it away to tell.

### Distant fire, fourth pass: weight

The owner: no longer metal, but "drumming"; wanted booming, force. A cut shot is
about 70 ms of crack. Under each one now goes a low blast recording (`expldst`,
`explfar`, `explnrmfar1`) pitched up to the size of the gun (`thump`, `KIND_THUMP`).
A K98 at 300 m, rendered: RMS 0.0256 (0.0108 before), peak 0.46 (0.27), 67 % of the
energy under 200 Hz, 20 dB down after about 0.37 s. `maxVoices` went to 44.

### Far gunfire without the room (viewer-4x, 2026-11-09)

The owner: "it sounds like you're inside a big building". Two causes, both fixed in
`distant-fire.js`: the layer's own diffuse tail (2.2 s, sent up to 1.0), now 0.55 s
at up to 0.1, and the whole mix's street reverb and wall echoes
(`audio-environment.js`), which far voices now skip (they join after the mix's dry
gain, `pageAudio.farNodes`, keeping their own deafness low-pass). 60% of shots come
from the owner's reference recording of distant fire (`mgdistref.mp3`), each with
up to 0.6 s of its own natural decay.

### Far gunfire, third round (viewer-4x, 2026-11-09)

The owner: "the audio sounds stranger than ever". Each far shot is now one isolated
shot from the owner's recording of real distant gunfire (`mgdistref.mp3`, a cut of
0.2 s or longer, up to 0.85 s, fading over its last 30%). The synthesised low thump
is dropped once that recording has loaded, and the bass and body boosts are gone, so
the only shaping left is the air's loss of treble with distance.

### Three stages (viewer-4x, 2026-11-09)

The owner: near is the game's own sound, medium is the reference recording, and far
should sound like a battle heard from a long way off (his second recording, of which
100 s from 0:20 is `mgdistfar.mp3`: almost nothing over 2 kHz). Past 600 m a shot is
drawn from that recording, with the share rising to all of them at 900 m.

## Play test 6: harsh bursts now and then (2026-11-23, not published)

The owner: "a very harsh audio bug sometimes, like the machine have some
digital glitchy farts, super loud", checked against other tabs' audio. Not
reproduced here (the test pane is muted and hidden). Two changes against the
two ways a burst at full level can happen:

- **A missed block** (the audio thread overrun, play test 5): the output
  buffer's hint is 40 ms (`audio-krate.js` `AUDIO_LATENCY`, was 20 ms:
  about 43 ms, twice the slack, 21 ms more latency). `?audiolatency=0.02`
  puts the old one back for an A/B.
- **A filter gone unstable but finite**: the guard zeroed only samples past
  +-64, so a voice putting out +-30 passed and the limiter made it
  full-scale noise. The guard's line is +-16 now (`audio-environment.js`
  `SANE`); what it catches still rebuilds the voices' filters and says so.

If it comes back: open the game's console (`~`) straight after. "the audio
thread missed N blocks" is the load; "audio guard: ..." is a bad voice.
