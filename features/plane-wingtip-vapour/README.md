# Wingtip vapour, sea spray, and rear gunners who stay aboard

**Status:** built 2026-12-14, in `viewer-4x`. Works on WebGL and WebGPU.

## Wingtip vapour

A thin, bright white line streams from each wingtip while a plane pulls
hard, as in combat-flight footage. Built on the existing ribbon trails
(`smoke-ribbon.js` `WINGTIP`, beside `CONTRAIL`):

- `vehicle-wrecks.js` `stepWingtips` reads each flown aircraft's load
  every tick. The load is how fast its velocity turns, plus gravity, in g,
  smoothed over 0.15 s. Jumps of 40 g or more (respawn, teleport) are
  ignored.
- Past 1.8 g (`onset`) and above 35 m/s, a line starts at each tip and
  follows it. A point's strength is the load's share up to 3.5 g (`full`) at
  the moment it is laid, so the line swells and thins with the stick. A
  line ends 0.4 s after the load drops.
- The tips are the mean of the mesh vertices within 3 % of the span's
  ends, found once per plane: ±6.2 m on the Zero, ±8.8 m on the Val.
- Each point lives 3.5 s and is drawn 0.45 m wide, spreading to 0.8 m.
  Brightness fades slowly (`fadePow` 0.5) and does not thin as it
  spreads. A point's strength starts at 60 %, so the first point is
  visible; a harder pull only brightens it. The second version (2.2 s,
  0.22 m, 25 % at onset) still read as nothing in real flying: a
  one-second-old point was all but gone.
- Real arrow-key pulls in a Zero reach about 6 g straight and 8.8 g
  banked, so the trigger fires in ordinary dogfighting.
- Measured with the stick forced in a Zero at 80 m/s: a full pull holds
  about 6 g and peaks near 10; a gentle turn sits at 2-4 g. The first
  version's 3.5 g onset was rarely reached.
- The ribbons' smoke fades a strip seen edge-on (`EDGE`, 0.12-0.45). From
  the chase camera, right behind the plane, the lines run straight away
  from the eye and were wiped out: the owner saw none. The wingtip set has
  its own `edge` (0.01-0.06), so the lines converge behind the plane and
  stay, and its head is faded over one point, not four, so the line
  starts at the tip.
- **Why the owner still saw nothing (third report):** the lines started
  and their alpha was full, but they were drawn with the smoke's streak
  picture: faint strands and billows (alpha 0.2-0.4) made so smoke never
  reads as a straight line. Across a ribbon a few pixels wide that
  averaged to a faint grey smear, invisible against the sky. The contrail
  survives it only because it spreads to metres wide. The wingtip set now
  draws with its own texture (`line: true`, `lineTexture`): a solid white
  core with soft edges, even along the length. With contrails off, a real
  arrow-key banked pull showed crisp white lines curling off both tips.
- **Less uniform (fourth pass):** the solid line read as too thick and
  ruled. Now:
  - it starts 0.18 m wide at the tip and spreads to 0.75 m, thinning as
    it does;
  - the breakup mask swells and pinches the width every few metres
    (`widthVary` 0.9) and lets patches part as the line ages;
  - a `wave` setting bends it with smooth wind waves (0.9 m across,
    14 m apart, growing over 1.8 s, drifting), from noise shared by
    neighbouring points so it curves rather than zigzags;
  - the line texture's core wobbles and its strength varies along the
    trail.
- **Still missing on the plain link (fifth pass, 2026-12-14):** three
  causes, all fixed:
  - the load was worked out from one frame's change in velocity, which only
    moves on physics steps. At 120 Hz, or with frame pacing, a frame either
    saw no change or a whole step's worth, so the estimate swung between
    about 0 g and past the 40 g cut that discards spikes. It is now
    measured over at least 50 ms and smoothed over 0.15 s;
  - from the chase camera, about 60 m back looking along the trail, a
    0.2 m line was 2 px wide. `minAngle` (0.006 rad) keeps every line at
    least that wide on screen, whatever the distance;
  - the breakup's gaps start closed (`gap0` 0), so a fresh line is unbroken.

  The main cause, found last, was the texture. The line texture had a
  narrow core, about a third of its height, with clear margins. The
  ribbon is only ~4 px wide on screen, so its height is always sampled
  from a small mip, which averaged the core with those margins. The alpha
  that reached the screen was ~0.15-0.3, not the ~0.9 the vertices carry,
  and a white line at 0.3 vanished against the haze. The proof: drawn
  opaque (alpha test 0.01) the whole line showed, curling off the tip.
  Translucent, only old, side-on stretches showed. Now:
  - `lineTexture` is solid across nearly all of its height, soft only at
    the rim. The swell, pinch and wave stay in the geometry
    (`breakup.widthVary`, `wave`);
  - `color` is above 1 (1.5), so the line is still white after tone
    mapping, where 0.95 came out the haze's own grey.

- **Both tips, and a lighter line (sixth pass, 2026-12-14):** only one
  wing's line ever showed. The cause was a renderer bug: the second
  identical ribbon in a frame never uploaded its vertices
  (`features/webgpu-renderer`, patch #23). With that fixed, both tips draw
  in left and right turns. The line was also too thick and solid:
  - `width0` is 0.1 m, `width1` 0.55 m, and `minAngle` 0.0038 (~2.5 px);
  - `fadePow` is 1.1, so it dissolves along its length;
  - the breakup parts the older line into wisps (`gap1` 0.42,
    `widthVary` 1.1);
  - `color` is 1.12 (1.5 read as paint), and the texture's strength varies
    more along it;
  - the weight is 0.4 + 0.6 x share: faint in a gentle pull, bold in a hard
    one.
- **One wing or both, quieter, and no vanishing lines (seventh pass,
  2026-12-14).** The owner asked why both lines always showed together,
  found them too dominant, saw the line leave some planes from the wrong
  spot, and saw lines vanish mid-air on other planes.
  - **Each wing has its own load.** A wing rolling down meets the air at a
    steeper angle and lifts more than the one rolling up. Each tip's speed
    up or down through the air, relative to the hull, scales its share of the
    load above 1 g (`WINGTIP.roll` 5 per radian: a wing rolling down at a
    tenth of the airspeed carries 1.5x). Each tip's onset also wanders by up
    to 12 % from slow noise (`humid`), standing in for the air's dampness.
    A marginal or rolling pull now shows one line, and a hard pull shows
    both. With 24 bots on Midway: 8 samples with one line, 24 with both,
    and both whenever the load was 5-6 g.
  - **Each line starts and ends on its own** (`stepWingtips`,
    `endWingtip`). A line whose pooled trail was handed to someone else is
    dropped, not followed (`gen`).
  - **Toned down:** life 2.6 s (was 3.5), width 0.07 to 0.4 m (was 0.1 to
    0.55), `alpha` 0.7, `color` 1.05, `minAngle` 0.003, and a line's
    strength at its onset is 25 % (`weight0`, was 40 %).
  - **Where a line leaves the wing:** the mean of the tip's vertices in the
    aft third of its chord, where a tip vortex rolls off, not the middle of
    the tip. Hidden meshes (other LODs, the cockpit) are skipped. Which way
    is aft comes from the plane's flight the first time it flies fast. Zero:
    (±6.1, 0.1, 0.1). Corsair: (±5.4, 0.3, -1.5).
  - **Why lines vanished:** the pool held 32 trails and, when full, took the
    oldest one, even one still being drawn, and wiped it off the sky. With
    a dozen planes pulling, two lines each, and ended lines still fading,
    32 ran out. The pool is now 96, and when full it takes the oldest ended
    trail first. `maxPoints` is 340 (was 200), so a fast plane's line is no
    longer cut short at its old end. The ribbons were never culled by the
    camera (`frustumCulled = false`), and a line that ends stays until it
    has faded.
  - Not checked by eye after this pass: the camera could not be aimed at a
    pulling plane in the pane. The numbers above come from `__wingtips()`.
- From the cockpit looking forward the lines are behind you: they show
  from the chase view or looking back.
- `?wingtips=0` turns it off.

## Sea spray

Mist whipped off the sea behind a plane flying low and fast
(`vehicle-motion-smoke.js` `SEA_SPRAY`, `battle-smoke.js` `SMOKE.seaSpray`):

- None above 14 m over the water, full at 3 m. None under 25 m/s, full at
  70 m/s.
- Only over open water, where the terrain under the plane is below the
  sea.
- Puffs are scattered across 70 % of the span, from the tail to 4 m
  behind it. They are carried after the plane at 30 % of its speed and
  lifted, so the spray streams out as a sheet.
- Uses the page's instanced smoke puffs, so it adds no draw calls.
  Holding a plane at 4 m over the sea on Wake, the pane measured
  40-43 fps with it on or off.
- `?seaspray=0` turns it off.

## Rear gunners who bailed out mid-flight

The bots' paradrop rule (`bot-mount.js` `urgencyChange`, `PARA_DROP`)
makes a gunless passenger jump when he is within 200 m of his objective.
"Gunless" was read from the seat's AI weapon table alone. The SBD's,
SBD-T's and Il-2's rear gunner seats carry an empty table
(`vehicle-ai.json` `SBD_PCO1`, `SBD-T_PCO1`, `Ilyushin_PCO1`), so their
gunners bailed out near every objective with nothing wrong.

`gunlessSeat(m)` now also asks whether the seat has a gun group, driven
or manned. Riders still jump when the plane has no pilot or is below 25 %
health. Test: `tests/test_rider_bailout.py`.

Not verified in a live round: a bot gunner flying a whole sortie.
