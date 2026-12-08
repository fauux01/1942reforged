# Combat audio by distance (local mod)

The owner, 2026-11-17: "I'm still not happy with the distant audio system",
asking for a real-time system that turns the existing close gunfire and
explosion sounds into believable distant ones (frequency-dependent
attenuation, transient shaping, direct vs reflected, outdoor reflections,
convolution, delay, occlusion), smooth from 20 m to 2 km, tunable live, not
a second system beside the old one. He supplied two recordings of real
distant gunfire in `/Users/espen/Claude/example-distant-gun-noises`:
`417690__superphat__rapid-fire-sub-machine-gun-distant.wav` (free to use)
and a Maxim recording (for comparison only, not used in the game).

## What it replaced

- `distant-fire.js` (retired, a copy in the session scratchpad): past 60..130
  m it played slices cut out of the game's own distant recordings (`mgdist1..19`,
  `explfar`, `expldst`, `explrevdist*`) and the owner's reference recordings,
  in four fixed bands with one shared 0.55 s tail.
- The game patches' own far layers: a weapon's `.ssc` (`world-fire.js`), a
  hull's guns (`vehicle-audio.js`) and an explosion bundle (`effect-audio.js`)
  hand their far field over by distance (below); their near field is untouched.

## How it works (`viewer-4x/combat-audio.js`)

Per remote round the weapon's own near sample (`weapons.json` `file`, the
report the shooter hears), per blast the near explosion (`Handgranade`,
`aniexpl2`, `explgas` by radius; a tank cannon `srmfire`):

- **Distance EQ** (`GUN_BANDS`, `BLAST_BANDS`): five shared chains each
  (high-pass, low shelf at 260 Hz, mid peak, high shelf at 3.5 kHz,
  low-pass) at 0, 120, 350, 800, 1600 m (blasts 0, 150, 400, 900, 1800 m).
  A voice feeds the two chains around its distance, crossfaded on log
  distance, so the timbre moves continuously. Gun chains thin the bottom,
  bring the 1 kHz body forward and take the highs off; blast chains keep the
  lows and take mids and highs.
- **Transient** (`TRANSIENT`): a voice's gain opens from a floor over 0 ms
  (near) to 35 ms (1.6 km); an explosion splits at 220 Hz per blast and only
  its highs are softened.
- **Reflections, apart from the direct sound**: each distance chain feeds a
  shared echo network (8 taps: delay, darkening low-pass, gain, pan) and a
  shared convolution tail at its own distance's share, so a reflection is
  as dulled as the distance it came. Tap times and the tail come from the
  level's environment (`ENVIRONMENTS`: open, desert, urban, forest;
  `LEVEL_ENVIRONMENTS` by level folder), blended toward urban as walls close
  round the listener; the first taps are the nearest walls the listener's
  own probe found (`audio-environment.js`, 2d / 343 m/s). The tail is made
  here: sparse first reflections, then thin diffuse noise, highs dying first,
  the two ears sharing 75 % (the stereo reference correlates 0.8), rebuilt
  only when the environment or the decay changes.
- **Direct to reverberant** (`drr`): the reflected share `0.3 (d/25)^g`,
  `g` held under the direct sound's fall (`spreading.far * 0.9`), so the
  reflections' absolute level never rises with distance, only their share.
- **Level** (`spreading`): 1/d from the patch's DirectSound minimum distance
  (6 m) to a knee (110 m guns, 160 m blasts), then `(knee/d)^0.55` (blasts
  0.6) for an audible battlefield.
- **Explosion rumble**: a 6 s low rolling noise made once, per blast an
  envelope (attack 0.02..0.35 s, decay 0.8..4.2 s by distance and size)
  into a low-passed bus and the tail; its share grows under the blast's fall.
  Nothing is pitched down; no doppler.
- **Space**: stereo pan from the listener's right, narrower far off; a source
  behind sounds 15 % farther (head shadow).
- **Occlusion**: one ray from the ear toward the source (the level collider:
  buildings and terrain), cached per shooter (or a 15 m cell) for 0.3 s,
  at most 6 rays a frame, smoothed. A blocked voice loses 60 % of its direct
  sound and sounds 2.4 times farther; its reflections go round the wall
  through their own chain (`occWet`).
- **Arrival** at 343 m/s, as the source's start time. A round more than
  0.15 s away is a list entry, not nodes (`pending`, at most 600; the
  farthest go first), made a voice by the frame update as it arrives and
  placed for the listener's position then. A context that stopped drops
  the rounds whose moment passed instead of playing them at once.
- **Voices**: a gunshot is 5 nodes (6 while occluded), a blast 9 plus 4 for
  its rumble; at most 56 shots and 10 blasts; past that the quietest goes
  (faded in 6 ms) or the new one is dropped if it is the quietest. A
  shooter's rounds closer than 40 ms are one (an MG42 cycles at 50 ms).
- **Suspension**: a voice asked for while the context is not running is
  dropped and counted (`suspended`), never queued.

### The hand-over

`patchWeight(position, kind)` and `combatWeightAt` are an equal-power
crossfade: guns 16..40 m (`world-fire.js`'s patch, gated off below 0.02),
a hull's guns 70..150 m (`vehicle-audio.js` `weaponWeight`), explosions
60..160 m (`effect-audio.js` `weight`, for bundles named `*expl*` and not
`*collision*`). The local player's own gun and anything not an explosion are
unchanged. `?combataudio=0` turns the new layer off (the patches then play
their far layers again).

## The live panel (`viewer-4x/combat-audio-panel.js`)

`?audiodebug` opens it with the page, F7 toggles it. Sliders write
`COMBAT_AUDIO.tune` (simulated listener distance, distance attenuation,
filter cutoff, transient softening, direct/reflected mix, echo strength,
reflection delay, environmental decay, occlusion strength, explosion
bass/rumble, propagation delay; double-click resets one), an environment
override, an A/B button (the same sample dry at the processed version's
level: the chains' pink-weighted power from `getFrequencyResponse` plus the
reflected energy), test buttons (MG, SMG, rifle, cannon, grenade, explosion
ahead of the listener at the simulated distance, else 300 m), an automatic
firefight, the reference recording (`maps/_shared/sounds/combatref_smg_distant.mp3`,
the free one), and a readout (voices, on the way, started/dropped/stolen/
deferred, suspended, rays, context, sample rate, latency, JS ms a voice,
environment, the last voice's distance, chains, levels, attack and delay).
The tables are data at the top of `combat-audio.js`.

## Measured (offline renders in the browser, `OfflineAudioContext`)

The references, octave levels 40 Hz..10 kHz against the 315 Hz octave:
superphat `-34 -28 -16 0 +5 +3 -6 -21 -33`, Maxim `-16 -12 -7 0 -1 -6 -15
-28 -49`; their tails fall 20 dB in 0.4 s (SMG) and 0.8..1 s (Maxim). The
game's MG42 near sample: `+9 +1 -2 0 -5 -4 -2 -3 -14` (a close-miked thump).

One Bren round, El Alamein's desert environment:

| distance | octaves vs 315 Hz (40 Hz..10 kHz) | peak | to -20 dB | reflected vs direct | L/R corr. |
|---|---|---|---|---|---|
| 20 m | 3 -3 2 0 -3 -3 -7 -11 -20 | -12 dB | 0.07 s | -7 dB | 0.73 |
| 200 m | -1 -5 1 0 -1 -2 -9 -16 -27 | -30 dB | 0.45 s | -3 dB | 0.63 |
| 600 m | -20 -16 -4 0 1 -2 -14 -26 -44 | -35 dB | 0.63 s | +3 dB | 0.39 |
| 1200 m | -31 -16 -4 0 1 -3 -17 -34 -58 | -40 dB | 0.75 s | +7 dB | 0.32 |

The references' mean is `-25 -20 -11 0 2 -1 -10 -24 -41`: at 600 m within
5 dB in every octave but 160 Hz (7 dB). A 10-round burst (0.1 s) at 200,
900 and 1500 m keeps each round 5..13 dB over the tail building behind it.
An explosion (`explgas`): centroid 232 Hz at 80 m, 120 Hz at 1.2 km; the
direct, reflected and rumble levels all fall from 80 to 2000 m; it takes
1.4..1.9 s to fall 30 dB. Load: 10 s of a firefight (56 shot voices and 10
blasts with rumble at once, the shared network) rendered in 0.71 s, 7 % of
one core; 0.37 ms of JavaScript a voice.

`tests/test_combat_audio.py` (`combat_audio_harness.mjs`) pins the laws:
the direct sound falls, the reflected share and the rumble rise while their
absolute levels never do, the hand-over is equal power and complete at its
edges, the tables move one way.

## Checked in the page (El Alamein, muted)

`?mute=1` keeps every context suspended, so the muted page runs the path to
the voice and counts it `suspended`: a scripted round, a blast and a cannon
resolved their samples (the weapon's from `weapons.json`, the shared ones)
and reached it; the panel opens with `?audiodebug`, its MG test fired 12
rounds; the hand-over weights at 20 / 30 / 60 m are 0.99 / 0.56 / 0 for the
patch. No console errors from the new code.

## Not checked

- Heard: nothing here was listened to (the test pages are muted); the
  tuning is the measurements above. The owner's ear decides, with the panel.
- A full match unmuted (bots, many sources, the context's own load).
- Safari and Firefox (the nodes used are all standard: BiquadFilter, Delay,
  Convolver, StereoPanner, Gain, BufferSource).
- LAN: the room server plays no sound; a guest's page plays remote rounds
  through the same `playWorldShot`.
