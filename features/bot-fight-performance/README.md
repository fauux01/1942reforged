# Why a 16-bot fight is laggy, and what was cut

Dylan's report (2026-09-26): the browser BF1942 is very laggy with 12 or more
bots, worst when the bots are fighting at close quarters, and the real game is
neither choppy nor as heavy on the CPU. This pass measured where a frame goes
with sixteen bots in a close fight, cut what was waste, and names the limits
that remain. Every number here is from this machine (Iris Xe, Chromium on the
system GL, 1280x800, DPR 1) unless it says headless.

*Added 2026-09-29: [twelve-bot-performance-sweep](../twelve-bot-performance-sweep/README.md)
worked the same complaint the same day, twelve bots on Bocage, with its own
probe harness and fixes, and leaves a GPU context loss open.*

## The short version

- **On the owner's own conditions the frame was CPU-bound on the main thread
  at 25 ms** (39 fps, p95 46-50 ms, 145 of 783 frames over 33 ms), sixteen bots
  on foot in two lines 30 m apart on El Alamein. It is 18.8 ms after this pass
  (53 fps, p95 25 ms, 23 of 1,066 frames over 33 ms) with idle time appearing
  in the profile again.
- **Half of it was the bots' AI and bodies, half the draw.** Of the 25 ms:
  the bots' referee 9 ms (every bot's sensing, decision and path search, run
  at 60 Hz), the sixteen soldier bodies 3.7 ms, the level and bodies draw
  8.7 ms, presentation 1.5 ms.
- **The engine does neither of the two things that cost most.** Its AI is a
  time budget shared by all bots (ledger AI-6: `AIMain::action` hands
  `BotManager::action` a slice of the tick, split between plan execution,
  decisions, pathfinding and sensing), so more bots means each senses less
  often, not more work; ours ran every bot's full pass every display frame,
  twice per world tick. And its renderer draws a soldier as one skinned body
  with one skeleton; ours drew each bot as eight skinned primitives with eight
  separate skeletons, so 123 skeleton composes and 123 bone-texture uploads a
  frame for sixteen men.
- **Seven changes, all measured, all behaviour-preserving** except that a
  route's widening searches are now spread over ticks (below): the referee
  runs once per world tick; one cloned skeleton per source skin; bot bodies
  culled by a sphere; 8 m collision cells; the hull box memoised per pass; a
  round's capsule test gated by a sphere; one path widening per tick.
- **What remains is structural**: a JavaScript sim of sixteen soldiers at 60
  body ticks a second (1.5 ms a frame), a three.js scene of 9,000 objects
  walked twice a frame (4 ms), four skins per soldier in the exported rigs,
  and an AI that still gives every bot a full pass every tick. Those are the
  limits section.

## How it was measured

Two harnesses, both new, both in `tools/bf1942-models/tests/perf/`:

- `simphase.mjs` runs a match on the headless runner (`sim/match.mjs`, the
  page's own AI, bodies and vehicles with no renderer) and times each phase of
  the 30 Hz tick: the referee (sensing, decision, plan execution per bot), the
  world step (soldier bodies, guns, the body world), the vehicle bodies, the
  collider's casts. `--stage <flag>` pins every bot on foot and lays the sides
  out in two lines `--gap` metres apart every `--restage` seconds: the "bots in
  a battle in close proximity" case. `--viewer <dir>` loads another checkout's
  modules against this one's assets, which is how the before/after pairs below
  were taken on identical level data.
- `botfight.cjs` drives `map.html` through the `?shots` hooks: the same staged
  fight in the browser, stepped frames headless with a CPU profile, or
  `--headed --realtime 20` for the player's own conditions (a window on the
  system GL, the page's own loop, frame intervals off `requestAnimationFrame`,
  per-thread CPU from `/proc`). Three runs: `fight`, `noai` (the same bodies
  with every bot's tick emptied) and `base` (no bots).

The headless CPU profile is not the player's frame: under Vulkan ANGLE the GPU
process pegs a core and the renderer stalls in `uniformMatrix4fv` (38 % of the
profile) waiting on it, 50-67 ms a frame. It is right about *shares* of the
JavaScript and useless about milliseconds, which is why every frame time above
is headed.

## Where the frame went (before)

Headed, El Alamein, sixteen bots on foot, two lines 30 m apart across
EastOpenBase, camera 48 m behind one line, 20 s.

| | fight | no AI | no bots |
|---|---|---|---|
| frame mean | 25.0 ms | 16.9 ms (vsync) | 17.8 ms (vsync) |
| p95 / p99 | 50.1 / 83.4 ms | 16.8 / 33.3 ms | 20.5 / 22.5 ms |
| frames over 33 ms | 230 / 802 | 10 / 1,185 | 1 / 1,124 |
| draws | 264 | 247 | 87 |
| skinned meshes / skeletons / bone textures | 131 / 131 / 123 | 123 / 123 / 123 | 2 / 2 / 2 |
| GPU process | 29 % of a core | 44 % | 11 % |

Inclusive time per frame from the fight's profile, the main thread 98 % busy:

| phase | ms / frame | what |
|---|---|---|
| `simulate` | 14.1 | the sim half |
| `referee.tick` | 9.1 | every bot's pass, at 60 Hz |
| `findLocalPath` | 2.9 | the local A* (spikes: one tick ran 428,000 node expansions, 350 ms) |
| `lineClear` | 1.9 | sense rays and the fire plan's line to its target |
| `world.step` | 3.7 | sixteen soldier bodies at 60 body ticks a second |
| `cast` + `sweepSphere` | 3.9 | the collision broadphase under both of the above |
| `draw` | 8.7 | `renderer.render` |
| `updateMatrixWorld` | 2.8 | 2,400 bone and mesh nodes recomposed a frame |
| `projectObject` | 2.3 | 9,000 scene objects visited a frame |
| `uploadTexture` | 0.8 | 123 bone textures a frame |
| `updateBotVisuals` | 1.2 | mixers, morphs, the interpolated pose |
| `presentWorld` | 1.5 | |

The same fight in the headless runner (30 Hz ticks, no renderer, `simphase`),
which is where the sim's own scaling shows:

| level, bots | ms / tick before | p95 / max | ms / tick after | p95 / max |
|---|---|---|---|---|
| El Alamein, 16 on foot (seeds 1-3) | 2.64, 3.01, 2.58 | 4.7-5.6 / 25-29 | 1.42, 1.29, 1.47 | 2.6-3.3 / 16-20 |
| El Alamein, 24 on foot | 4.28 | 8.9 / 31 | | |
| Berlin, 16 on foot (seeds 1-3) | 8.58, 9.46, 8.40 | 12-14 / 26-34 | 2.57, 3.15, 3.11 | 4.9-8.5 / 17-51 |
| Berlin, 16 on foot, seed 3, 70 s | 12.90 | 14.7 / **348.7** | 4.15 | 9.9 / 33.0 |
| El Alamein, 16, natural match (14 mounted) | 7.52 | 12.5 / 66 | 7.48 | 11.1 / 54 |

Berlin was the case to worry about: 6.8 of its 12.9 ms were the soldier bodies,
because the collision grid's 32 m cells held 411 triangles on average and 1,813
in the fullest, and every probe a body casts (a metre or two, several a body
tick) and every sense ray walked the whole cell: 1,444 candidate triangles a
query, 42 us a cast. The natural El Alamein match does not move because it is
75 % mounted and its cost is the vehicle AI (below, "what is left").

## What was changed

1. **The bots' referee runs once per world tick, not once per frame**
   (`map.html` `simulate`). Each pass reads the tick just run and writes the
   input word the next tick consumes -- the headless runner's own order
   (`sim/match.mjs`), so the sim is unchanged; the second pass a 60 Hz frame
   used to run only wrote a word the first pass's replaced, at the full price
   of every bot's sensing, decision and path search. At 60 fps the pass lands
   on the frame between two ticks, predicted from the clock's alpha, so a
   tick frame does not carry both the bodies and the AI; at or under 30 fps it
   runs right after the step. The pass is given the sim time it covers
   (`owed / 30`), so the referee's clock stays sim time whatever the frame
   rate. The human's fire edge, which the bots hear, is latched every frame
   and drained by the next pass. Referee: 9.1 ms a frame to 2.9.
2. **One cloned skeleton per source skin** (`vendor/utils/SkeletonUtils.js`
   `clone`). Upstream clones a `Skeleton` for every `SkinnedMesh`, so a rig
   whose primitives share a glTF skin came out with one skeleton per
   primitive: 123 skeletons for sixteen bots, each composed and uploaded as
   its own bone texture every frame. Meshes that shared a skeleton in the
   source now share the clone; every clone site benefits (bots, remote
   players, seats, the local third-person body, the arms, replays). 123
   skeletons to 67. The floor is the rigs themselves: each soldier pose glb
   carries four skins over different joint subsets (body, hands, face, the
   weapon), so four per body until the exporter merges them.
3. **Bot bodies are frustum-culled by a sphere** (`bot-visuals.js`
   `updateBotVisuals`). Every skinned mesh of a rig is `frustumCulled = false`
   (a posed body leaves its bind-pose sphere), so every bot on the level was
   composed, uploaded and drawn wherever the camera looked. A 3.5 m sphere
   1 m over the feet, tested against last frame's frustum, hides the rig's
   scene; the body stays animated and `capsulesOf` keeps reading it, so a
   round meets a culled bot exactly as it did, and a corpse's rig is shown
   again before it joins the corpse list.
4. **8 m collision cells** (`static-index.js` `CELL_SIZE`, was 32). The same
   triangle tests in a different order: a query walks a sixteenth of the
   candidates, and the DDA's step guard is sized from the grid instead of a
   fixed 256 (at 8 m a 1,500 m diagonal round crosses 375 cells and a fixed
   cap ended it short of a real hit). Berlin: 59 triangles a cell mean, casts
   42 us to 6.5, the soldier bodies 6.8 ms a tick to 1.1.

   Correction (2026-09-27): not the same tests for `cast`. Its per-triangle
   box reject (01cf327a) is the ray's box over the cell being walked, and the
   dedupe stamp was set before it, so a triangle listed in two cells was
   struck off in the first cell whenever the ray's stretch there passed clear
   of its box, and was then never tested in the cell where the ray meets it.
   At 8 m that is common. Old and new walk run on every cast of the same
   matches (`simphase`, seeds 1-5, 250 s each):

   | fight | casts that answered wrong | `lineClear` that said clear through a wall |
   |---|---|---|
   | Berlin, 16 on foot | 1 in 38 (4,384 no hit, 7,486 a farther surface) | 1 in 48, ~1,050 a minute (sensing, the fire trigger, decisions) |
   | El Alamein, 16 on foot | 1 in 558 | 1 in 2,057 |
   | El Alamein, natural match | 1 in 275, nearly all against a driven hull | none |

   In the vehicle match those casts are the moved-owner pass: a line check
   to an enemy vehicle skips that vehicle anyway, but rounds stepping down
   onto a driven hull went through it. The stamp is now set after the box
   (`test_collision.py`, the multi-cell tests). Same walk time on the same
   casts (-0.4 % Berlin, -1.8 % the vehicle match); 3-5 % more candidates
   and 1-6 % more narrowphase tests a query.

   The hull probe's candidate list (`collectInBox`) had the other half of
   it: no dedupe at all, so a triangle spanning cells was listed once a
   cell, 21-32 % of a Berlin hull's list and 20 % of El Alamein's, and
   every vertex probe tested each copy again. It lists each triangle once
   now: the same matches (identical outcomes, seeds 1-5), 29 % fewer
   narrowphase tests in Berlin's vehicle match and 4 % in El Alamein's. No
   list came near its 8,192 slots (the longest was 293), so no triangle was
   ever crowded out of one.
5. **The hull box memoised per referee pass** (`bot-units.js` `unitInfo`).
   `Box3.setFromObject` over a hull's whole tree, per bot, per target, per
   frame; it feeds only the fire plan's precision. The runner already memoised
   it per tick (`sim/stage.mjs`); the page did not, and it was 15 % of a
   vehicle match's sim in the runner's own profile even memoised.
6. **A round tests a body's capsules only after a sphere says it can reach
   him** (`bot-referee.js` `resolveShot`, `withinReach`). The capsules read
   the drawn rig's bones through a full `updateMatrixWorld`; every round
   built every living body's capsules, most for targets it was flying away
   from. The sphere is 2.5 m about the body centre, a superset of every
   capsule in any pose, and accepts a shooter standing inside it.
7. **One path widening per tick** (`bot-route.js` `extendRoute`). A leg the
   local search could not close was searched again up to six times in the
   same tick, in wider boxes with larger node budgets: up to 428,000 node
   expansions in one 30 Hz tick, the 350 ms stall on Berlin. The widening is
   carried on the route (`r.widen`) and one search runs a tick, so the bot
   waits at most six ticks longer for a leg that needs the widest box. This
   is the one change that alters a seeded match's trace: routes resolve a few
   ticks later, and everything after a chaotic fight differs.

   Correction (2026-09-27): "at most six ticks longer" held only for a route
   that already had points to follow. A route whose first leg needed a
   widening had no point yet, `execInfantryMoveTo` failed it in the same tick,
   and the retry started again from the narrow box. A first leg that only the
   third widening closes was never found: a hull held its throttle at 0, and
   no path failure was counted, so `_pathFailures` never widened the next
   box. A route with a widening pending now stands until the widenings run
   out (`test_bot_route.py` `LegWideningTests`).

## After

Headed, same level data, same camera, same staging, same machine, minutes
apart (`botfight.cjs --headed --realtime 20`; before served from a pristine
worktree on another port):

| | fight before | fight after | no AI before | no AI after |
|---|---|---|---|---|
| frame mean | 25.0 ms | **18.8 ms** | 16.9 | 18.0 |
| p50 | 16.7 | 18.3 | 16.7 | 18.1 |
| p95 / p99 | 50.1 / 83.4 | **24.9 / 37.2** | 16.8 / 33.3 | 19.8 / 20.3 |
| max | 100 | 51 | 83 | 30 |
| frames over 33 ms | 230 / 802 (29 %) | **23 / 1,066 (2 %)** | 10 / 1,185 | 0 / 1,110 |
| skeletons / bone textures | 131 / 123 | 83 / 71 | 123 / 123 | 67 / 67 |
| skinned meshes drawn | 121 of 131 | 105 of 152 | 121 of 123 | 76 of 123 |
| main thread idle | 0 % | 12.7 % | | |

Per frame after: `simulate` 5.4 ms (referee 2.9, `world.step` 1.5,
`findLocalPath` 0.4, `cast` + `sweepSphere` 1.0), `draw` 9.4, `presentWorld`
1.4. The p50 moved up because the frame no longer alternates between a cheap
frame and a 30 ms one; the p95 and the count over 33 ms are the "laggy".

Pixel and behaviour checks: 159 unit tests over the collider, the bodies, the
bots and the seeded match pass (`test_collision`, `test_body_statics`,
`test_pose_compose`, `test_world`, `test_bot_ai`, `test_sim_match`); a seeded
match still replays byte for byte for its seed. The bots fight in every run
above (13-15 of 16 alive at the end of 20 s, kills logged), take flags and
respawn. `test_sim_vehicles`' `test_the_tank_pair_both_reach_north_outpost`
pins one seeded capture line (`144.67 North_outpost 0->1 bot_0`); it fails on
pristine HEAD already (no samples at all there) and differently with this pass
(the Sherman takes the outpost at 191 s instead of the PanzerIV at 144 s):
change 7 moves the tick a route resolves on, and that recipe's outcome is a
chaotic function of it. The other failures in the full suite
(`test_verify_mutations`, `test_meme`) are on pristine HEAD too and read the
catalogue and the menu art, which this pass does not touch.

## What is left, and why the real game is still cheaper

- **The AI still gives every bot a full pass every tick.** Referee cost is
  linear in bots times the enemies each can see: 24 bots on foot cost 1.7x
  sixteen in the runner. The engine's AI is a time budget (AI-6): with more
  bots each one senses and decides less often, and the budget, not the bot
  count, bounds the cost. A budget here would be a round-robin over the
  bots' sense passes (a bot re-tests its memory every other tick, say) and
  would change the trace; it is the next lever, and a design decision.
- **Sensing rays are the engine's, unbudgeted.** A remembered enemy inside
  the near frustum is re-tested every pass with up to ten rays when blocked
  (`clamp(round(30 r / d), 1, 10)`), and a close fight is where every enemy
  is remembered and close. `lineClear` is still 0.7 ms a frame after this
  pass.
- **Vehicle fights are the next profile.** A natural El Alamein match is 75 %
  mounted and its sim is 7.5 ms a tick in the runner, unchanged here:
  `chooseVehicleTarget` scores every enemy for every mounted bot every pass
  (`decisionMaking` 2.1 ms a tick), `urgencyChange` walks every candidate
  seat, `coverCandidates` walks every cover on the level. The page's copy is
  now no worse than the runner's (change 5); it is not better.
- **Sixteen soldier bodies at 60 body ticks a second** are 1.5 ms a frame:
  two body ticks a world tick each, several collision probes a body tick.
  That is the engine's own rule, in JavaScript.
- **The draw is three.js walking 9,000 objects twice a frame** (matrix walk
  and `projectObject`, 4 ms) plus 400 draws with a material each, and the
  earlier passes' open items still stand: instancing the level's repeated
  statics, sharing materials in `bindDynamicShading`
  (`features/mesh-viewer-performance`). The bots add 2,400 bone and mesh
  nodes to the walk; a rig with one skin instead of four would take a
  quarter of the skeleton work off it, and that is the exporter's.
- **Audio is bounded, not measured for pacing.** The bots' rounds play out of
  `WorldFire`'s pooled slots (three a weapon, dropped past the cap), not a
  panner a shot; the foley one-shots are skipped past 40 m. The headed runs
  hold 300-600 HRTF panners created over a whole run, none in the top threads.
- **The fifth of the frame that is the level** (17 ms base at vsync, `draw` 8
  ms of the after frame with the bots in view) was measured in the earlier
  passes and is unchanged here.

## 64 bots in viewer-4x: the lag spikes (2026-11-10)

The owner: constant lag spikes, though the counter read 30 to 50 fps. Measured on Berlin with 64 bots at skill 0.5, muted, in the page's own
loop through `__renderOnce` (CPU per frame; the GPU and audio not counted), with
the JS self-profiler (`serve_viewer.py` sends `Document-Policy: js-profiling`).

| 1,000 frames | before | after |
|---|---|---|
| median frame | 19 ms | 20 ms |
| 99th percentile | 253 ms | 32 ms |
| slowest | 386 ms | 74 ms |
| frames over 55 ms | 15 | 1 |
| draw (`perf=1`) | 15.3 ms | 7.9 ms |
| GPU textures | 1,008 | 546 |

- **The spikes were first uploads of the same pictures.** GLTFLoader decodes a
  picture per glb. Each soldier grip (`GermanSoldier_holding_MP40`, ...) and each
  level's copy of a vehicle brought its own ImageBitmap of the same
  `textures/<hash>.webp`, and three.js uploaded each one the first frame it was
  drawn. The German body's 4x 2048 px picture was on the GPU twelve times, at
  250 to 385 ms a time. `shared-textures.js` shares a picture's three.js `Source`
  by URL across the four GLTFLoaders (`map.html`, `vehicle-base.js`,
  `foot-body.js`, `seat-pose.js`). Each glb keeps its own Texture, and
  `WebGLTextures` keeps one GPU texture per source and settings.
- **`warm-trickle.js`** carries the level's warm-up (`level-warmup.js`) on
  through the round. Every 45 frames it walks the scene:
  - textures whose pixels have arrived but are not on the GPU yet go up,
    within 4 ms a frame;
  - meshes in view with a material that has no program yet are compiled one
    by one with `compileAsync`, at most 12 a walk.

  Compiling a whole top-level group (all the bots) cost 130 to 250 ms a walk:
  never do that. `?warmtrickle=0` turns it off.
- **AI budget 6 ms** (`aiBudgetMs`, was 12; `?aibudget=` sets it). Before the
  change, every bot on Berlin was inside the 120 m every-pass band and the AI
  took 9.6 ms of a 33 ms frame. A bot whose turn is pushed back runs his last
  input for at most 0.4 s (`AI_MAX_STALE`).
- **Frame pacing** (`frame-pacing.js`, `?fps=auto|30|60|off`): frames are drawn
  every k-th refresh of the screen, k the fewest refreshes the 90th-percentile
  frame cost fits with 2.5 ms to spare, never under 24 fps.
  - The beat steps down at once and back up only after three seconds of fitting.
  - The refresh is the slowest common rate that divides the vsync time stamps'
    gaps. A quartile of the gaps read 120 Hz as 30 Hz whenever no callback
    was ever skipped.
  - Simulated on a 120 Hz screen with 20-30 ms frames: unpaced, the gaps
    alternate 25/33 ms (and the 30 Hz ticks 0/1/2 a frame); paced, every gap is
    33.3 ms. `?shots` runs unpaced unless it asks.
  - **Second pass, the same day.** The owner: the counter read 90 fps but the game still felt slow.
    - The FPS readout (`console-commands.js`) ran its own animation callback,
      so it counted the screen's refreshes, and pacing skips most of them.
      It now shows the frames drawn (`drawnFps`), with a second line:
      `cpu <ms>  gpu <ms>  <screen> Hz  paced <target>`. The GPU time comes
      from `EXT_disjoint_timer_query_webgl2`: one query open at a time, read
      when ready; `?gputimer=0` turns it off.
    - The beat was sized off the 90th percentile and went down to 24 fps. It
      now uses the 75th percentile of the frame's cost, CPU or GPU, whichever
      is higher, with 1.5 ms to spare, and never goes below 30 fps. A run of
      20/9 ms frames on 120 Hz holds 40 fps (25 ms) where the first version
      held 30.
    - The switch is `?pace=` (`auto`, a rate, `0`/`off`). `?fps=0` was
      already the readout's off switch.
    - Wake at the owner's window size (2000x1293 CSS px) at pixel ratio 2,
      64 bots: the GPU takes 19 ms a frame; at ratio 1.5, 14 ms; at 1, 6 ms.
      OPTIONS > VIDEO > RENDER SCALE sets it.
    - This pane throttles its animation callbacks to 1 a second when it is
      not on screen, so no frame rate measured in it is the player's. The
      readout on the owner's own screen is the measurement.
  - **Third pass.** The owner's readout on Wake (64 bots, flying the SBD):
    `FPS 30, cpu 25.5, gpu 10.2 ms, 120 Hz, paced 30`. The page is CPU-bound.
    - In this pane's measurement, a 30 fps frame on Wake is about 9 ms of
      world tick (bodies, the bots' flight models and drivers), 6.5 ms of AI,
      2 ms of bot animation and 5.5 ms of draw (586 calls).
    - The world ticks at 30 Hz whatever the frame rate. At 30 fps every frame
      carries a whole tick and the bots' whole pass; at 60 they fall on
      alternate frames (the AI's deferral in `simulate`). So the cost measured
      at a slow beat never showed that a faster one would fit.
    - Pacing now tries the next faster beat now and then (`PROBE_EVERY_MS`
      5 s, doubling to 40 s after each try that failed; each try lasts
      1.2 s) and keeps it if frames fit with 1.5 ms to spare. It gives way
      only after frames overrun for 0.5 s.
    - On a cost model of Wake (7.5 ms a frame, 9 ms a tick, 6.5 ms an AI
      pass) at 120 Hz it holds 40 fps with even 25 ms gaps, where it held 30.
      Unpaced, the same frames come at 48 fps but uneven (8/17/25 ms).
    - 60 fps on Wake needs about 15 ms or less in every frame. The levers, in
      order of size:
      - move the AI and the world tick into a worker, onto another core;
      - fewer draw calls (instancing the repeated statics, fewer pieces a
        bot);
      - time-slicing the route search (`ensureRoute`, about 5 % of a frame).
- `?perf=1` keeps the last 600 frames unaveraged in `window.__perfFrames`,
  each frame with its wall time between frames.

What is left: the frame is still about 20 ms of CPU at 64 bots. Roughly half
of the draw is the bots, at 15 to 20 draw calls a man, and a bot's four skins
each have their own skeleton.

## Toward 60 fps on Wake (2026-11-10, viewer-4x)

The owner: "Yes, go for 60" (the plan was to move the bots' AI and the world
tick into a worker).

**Why not the worker, yet.**
- The room server (`server/`) runs the World headless, but its rooms run no
  bots.
- The single-player page reads the live world straight from the
  presentation everywhere: bot visuals, gore, vehicles, effects, the HUD, the
  replay recorder.
- So a worker means rebuilding single player as a client of a local room: the
  bots drawn as remote players, the local player predicted, every
  presentation path fed from snapshots. That is weeks of work, and every
  feature built since would have to be re-checked against it.

**What the frame is at a 60 fps cadence** (`__renderOnce(..., 1/60)`, 240
frames, Wake, 64 bots). The 30 Hz tick and the AI pass already fall on
alternate frames.

| frame | p50 | p75 | sim | ai | bodies | draw | rest |
|---|---|---|---|---|---|---|---|
| tick frame, before | 17.6 | 18.4 | 8.6 | 0 | 2.2 | 5.7 | 1.5 |
| AI frame, before | 17.0 | 17.7 | 8.5 | 6.0 | 1.3 | 5.8 | 1.7 |
| tick frame, after | 16.5 | 17.7 | 8.0 | 0 | 2.3 | 5.7 | 0.9 |
| AI frame, after | 15.8 | 16.5 | 7.8 | 5.1 | 1.5 | 5.7 | 1.4 |

60 fps needs every frame at 15 ms or less, so the page holds 40 fps
(`frame-pacing.js`).

**The draw is the wall: about 12.7 us a draw call** (474 to 512 calls).
- The JS self-profile puts 35 % of a tick frame in three.js's
  `WebGLBindingStates.needsUpdate`. That loop, replayed alone over every
  draw, is 0.34 ms, so the time is the WebGL calls beside it: the renderer
  waiting on Chrome's GPU process.
- Giving every static the same material took the draw from 6.0 to 5.0 ms.
  Material switches are a sixth of it; the rest is per call.
- No static in view shares both geometry and material with another: every
  placed static has its own material copy (2,257 materials among 21
  programs, about 33 uniforms each). Instancing therefore finds nothing.
- Of the bots' 216 calls, 117 repeat a geometry and material, but those are
  skinned meshes on separate skeletons.

**Changed this pass.**
- `level-edge.js`: an edge copy wholly past the linear fog's far edge is not
  drawn. On Wake about 28 of 73 edge calls were fog-coloured terrain past
  1800 m.
- `bot-visuals.js` `detailLod`: past 30 m (27 m coming back), a bot's rigid
  parts of 64 triangles or fewer are moved off the camera's layer (layer 30),
  not hidden, because the reload and grip code toggle those parts'
  `visible`. They are listed again at each change of range.
- `bot-visuals.js`: a bot in sight past 40 m is animated every other frame
  while frames come faster than 45 a second, so his pose still changes 30
  times a second.
- `bot-referee.js` `botLodEvery`: every pass within 80 m (was 120), every
  second within 220 m (was 300), every third within 450 m (was 500).

**What 60 at 64 bots would take** (all structural):
- Share the statics' materials, then instance or merge them per cell. This
  needs the per-instance shading terms (`bindDynamicShading`, the lightmaps)
  carried as instance attributes or an atlas.
- Draw a bot in fewer calls (one skin and one skeleton per man, from the
  exporter).
- Or move the renderer, not the sim, off the main thread (OffscreenCanvas),
  which means mirroring the scene's transforms every frame.

## 60 fps: fewer draws (2026-11-10, viewer-4x, second pass)

The owner: 40 fps at most, usually 30; the target is 60 fps with 64 bots.

**What the draw costs.**
- Rendering Berlin's view with the camera turned to the sky still costs
  3.1 to 3.4 ms. That is three's walk over about 5,000 visible nodes and
  2,600 meshes it frustum-tests, plus the frustumCulled-off meshes (the
  bots' skins).
- On top of that each draw is about 4.6 us.
- A mesh hidden only by its material's `visible` still pays the frustum test
  and the geometry check. A mesh on a layer the camera does not draw pays
  neither.
- `THREE.BatchedMesh` was tried for the statics and was slower (draw 8.5 ms
  against 7.6 ms without). Chrome's WebGL on Metal runs a multi-draw as
  separate draws, and the batch's per-instance culling runs in JS.

**`static-batch.js` (`?staticbatch=0` turns it off).**
- 90 frames after a level root appears, every frozen, opaque, single-user
  static material group is merged per 96 m cell into one world-space mesh.
  The group key is the picture, lightmap, shade, program key, material
  diffuse and attribute set.
  - Berlin: 932 meshes in 253 merges.
  - Wake: 1,753 in 254.
- Each member stays in the scene on layer 28, so the culls, LOD rungs and
  damage states still set its `visible`, and the collider still reads it.
  Before each render the level's LODs are updated, each member's drawn state
  (its own and its ancestors' `visible`) is read, and a merge whose members
  changed rebuilds its index from the members that are drawn.
  Since 2026-12-22 a member is read when its LOD or tree changes, and by turns
  over four frames otherwise (`features/perf-2026-12-22`, item 13).
- A member given another material later is dropped from its merge and drawn
  by itself.
- The replay's raycaster now takes every layer.
- From three fixed views over Berlin, the render with merging and without
  differ by a mean of 0.001 to 0.002 per channel, and no pixel by more than
  60. Each view draws 34 to 133 fewer calls.

**`bot-merge.js` (`?botmerge=0` turns it off).**
- Past 15 m a bot is one skinned mesh: every visible part's geometry in bind
  space, on one skeleton of the man's own bones (a rigid part skinned whole
  to its bone), sampling a 1024 px atlas of the parts' pictures at a quarter
  of the 4x art. The shader does the UV wrap and uses `textureGrad` for the
  mip.
  - A part that cannot be merged (see-through, cut out) keeps its own draw.
  - A hidden or re-materialed part sends the man back to his parts until he
    is merged again.
- The parts sit on layer 29. After his bones are posed, the merged man's rig
  is taken out of the frame's walk (`rig.scene.visible = false`, the matrices
  committed first). The death path turns it back on itself, and the merge's
  `end()` puts the parts back on the camera's layer the same frame.
- A bot at 23 m, under a 10 degree field of view, rendered merged and as his
  parts: the same pixel count to one pixel, and a mean difference of 0.007.

**AI budget:** 4.5 ms while the frames are paced at 50 a second or faster (6
otherwise; `?aibudget=` still overrides).

**Measured** (`__renderOnce(.., 1/60)` cadence, 240 frames, 64 bots, Berlin).
`sim` here includes `ai`:

| frame | p50 | p75 | sim | ai | bodies | draw |
|---|---|---|---|---|---|---|
| AI frame, before | 17.3 | 18.4 | 7.5 | 6.5 | 0.8 | 8.1 |
| tick frame, before | 15.3 | 16.3 | 5.3 | 0 | 2.6 | 8.1 |
| AI frame, after | 12.5 | 13.3 | 5.1 | 3.9 | 1.0 | 6.0 |
| tick frame, after | 12.0 | 12.5 | 4.1 | 0 | 2.3 | 6.0 |

Both are under the 15.2 ms the 60 fps beat asks for.

Wake has not been measured cleanly here.
- Its view changes the count a great deal: 476 calls at the carrier, 1,491
  over the island.
- Its bots in vehicles think every pass, outside the budget, so its AI stays
  near 6 ms.
- In this pane the back-to-back renders are GPU-bound at 1280x800 x2.

The owner's readout on their own screen is the measurement for Wake.

## 60 fps: the GPU was the wall on a retina screen (2026-11-10, third pass)

The owner, after the draw-call pass: about 30 fps on average.

- Muted or not, frames cost about 12 ms of CPU in this pane's measurements.
- Driving the page's own loop (`window.__mainLoop` under `?shots`) at a
  simulated 120 Hz, Berlin held 55 fps, paced 60.
- The difference was the screen. The owner's window is about 2000x1293 CSS
  pixels at a pixel ratio of 2 (10.3 Mpx); this pane's is a third of that.

GPU time a frame at the owner's size, Berlin, 64 bots
(`EXT_disjoint_timer_query_webgl2` around `__renderOnce`):

| setting | ratio 2 | ratio 1 |
|---|---|---|
| post chain on, its target 4x MSAA (as shipped) | 17.6 ms | 8.6 ms |
| post chain off (`?fx=0`) | 3.7 ms | 1.7 ms |
| post chain on, no MSAA (`?aa=0`) | 6.1 ms | 2.5 ms |
| after this change (defaults) | 5.3 ms | |

The post chain's scene target (`post-fx.js` `sceneRT`) was a 4x-multisampled
half-float target at the full drawing-buffer size. On Apple's GPUs an
off-screen MSAA target has every sample stored and resolved: about 330 MB a
frame at 10 Mpx, 14 ms. The canvas's own MSAA was nearly free.

`map.html` now:
- gives the chain's target no MSAA when the pixel ratio is 1.75 or more
  (`?postaa=1` keeps it);
- gives the canvas none while the chain is on, since only the chain's
  composite reaches it.

A screen at ratio 1 keeps the target's MSAA. OPTIONS > VIDEO's antialias
switch still decides both where it applies.

## The AI in a worker? Measured first (2026-11-11, viewer-4x)

The owner said yes to trying the bots' AI on another core. Measured before
building it, and it would not have paid:

- **What a worker could take on its own.** The headless runner
  (`tests/perf/simphase.mjs`, Wake, 32 a side, natural match) puts the AI at
  6.9 ms a 30 Hz tick in Node on this Mac. A CPU profile of the pass:
  - Route search (everything in `nav-search.js`) is 7 % of it.
  - The collider's casts are 1 %.
  - The rest is decision code reading the live world: vehicle choice
    (`urgencyChange` 12 %), target scoring (`scoreVehicleTargets` 11 %,
    `scoreOne` per bot per target), obstacle prediction (9 %), body avoidance
    (7 %), sensing (6 %), cover (4 %).
  - Nothing is recomputed that a cache would save: `unitInfo`'s hull box is
    already memoised per pass, and the nav-map builds are first-use only.
  - The only self-contained piece, route search, is about 0.5 ms a tick. The
    rest needs the whole world mirrored into the worker, which is the rebuild
    the 2026-11-10 section turned down.
- **What a 60 fps frame costs now.** Harness (`__renderOnce(..., 1/60)`,
  Wake, 64 bots, 240 frames after 20 s of battle). The AI pass and the world
  tick already fall on alternate frames:

  | frame | p50 | p75 | sim | ai | bodies | draw |
  |---|---|---|---|---|---|---|
  | tick, on foot | 8.0 | 8.6 | 3.4 | 0 | 1.4 | 2.9 |
  | AI, on foot | 8.3 | 9.1 | 5.7 | 5.4 | 0.1 | 2.9 |
  | tick, flying at 260 m | 10.0 | 10.7 | 2.6 | 0 | 0.4 | 4.5 |
  | AI, flying at 260 m | 11.1 | 12.7 | 5.2 | 3.9 | 1.1 | 3.6 |

  Every row fits 16.7 ms with room to spare. Taking the AI off the main thread
  would cut only the AI frames, and those are not the slow ones.
  **Correction (same day):** the on-foot rows were taken from the player's
  spawn, which on The Airfield is inside a hut. That view draws about 250
  calls, against the 1,100-1,500 of a view across the island. See "Draw calls
  on the owner's screen" below.
- **What is still unexplained.** The owner's readout says cpu 21-27 ms at 30
  to 40 fps. That is not the frame measured here. These runs were muted, in a
  hidden pane, at 1280x720. Still to look at, with the owner's own readout
  under `&perf=1` (the readout then shows the frame's parts): sound (64 bots
  firing), the real window and pixel ratio, and the Mac's power state.

## Draw calls on the owner's screen (2026-11-11, viewer-4x)

The owner's readout under `&perf=1`, Wake, 64 bots, on foot at The Airfield,
paced 30:

| | cpu | sim | ai | bodies | draw | draws |
|---|---|---|---|---|---|---|
| sound | 27.2 | 10.3 | 4.4 | 2.3 | 11.0 | 2209 |
| muted | 26.7 | 12.3 | 4.1 | 2.3 | 10.4 | 2253 |

Sound costs nothing measurable. The draw is the outlier: 2,200 calls a frame.

**Where they went.** Each call was tagged by what it draws (a wrapper on
`renderer.renderBufferDirect`), standing in the open at The Airfield and
looking across the island: 1,611 calls.
- **Vehicles: 637.**
  - A placed hull is dozens of meshes: a Sherman 75, the Shokaku 111.
  - 419 of the 637 were hulls 400 m or more away.
  - 434 were parts of 64 triangles or fewer: bolts, hatches, track links,
    under a pixel at that range.
- **Far tree cards: 394.** Every tree past its swap distance is one
  billboard quad with a material of its own. The material is per tree so its
  opacity can fade in the blend band. 197 materials over 10 card shapes.
- The statics' merges (95), the unmerged statics (about 300: barbed wire,
  near trees, small props) and the terrain edge took the rest.

**Changed.**
- `vehicle-detail.js` (new): a vehicle mesh whose bounding sphere spans fewer
  than 3 CSS pixels on screen goes to layer 27, off the camera. It comes back
  at 3.9 px. (First 1.5 px; 3 took another 40-100 calls off a view and
  changed at most 4 pixels of 3.7 million.)
  - It covers the spawners' hulls and hulls moved off their pads (`spawner`
    / `heldSpawner` on a child of the level's root).
  - A quarter of the parts are checked each frame, with a rescan every 120
    frames.
  - `visible` is never touched: the damage, wreck and seat code own it.
  - `?vehicledetail=0` draws every part again.
- `tree-foliage.js` `TREE_BATCH`: one `InstancedMesh` per tree kind under
  the level's root.
  - It draws every tree that shows only its solid card. A tree in the blend
    band keeps its own card.
  - The card shader takes `instanceMatrix` into its camera transform.
  - The batch is frustum-tested on the drawn cards' union, and drawn at
    `renderOrder` -0.5 (after the sea, before other see-through things).
  - `?treebatch=0` draws one card per tree again.
- `window.__drawSavings(on)` (`?shots`) switches both at run time.

**Measured** (harness, 1280x720, the same frame drawn with both on and off;
the second number is the pixels that differ by more than 15 levels):

| view | calls off | calls on | pixels differing |
|---|---|---|---|
| Airfield, facing west | 1,510 | 896 | 0 |
| Airfield north, facing south | 1,174 | 738 | 21 |
| Airfield north, facing west | 1,145 | 610 | 0 |
| Airfield west, facing south | 1,056 | 629 | 5 |
| Airfield south, facing west | 1,337 | 762 | 0 |

Draw time at three of those views (median of 120 frames): 6.5 -> 4.3, 5.3
-> 3.8 and 5.8 -> 3.7 ms. The whole frame went from about 9.7 to 7.4 ms. The
owner's screen draws about twice as slowly as this harness, so this should be
3 to 4 ms off each of their frames.

What is left in a view across the island: about 300 unmerged statics
(see-through ones such as barbed wire, alpha-blended near tree parts) and
the near vehicles' parts.

**The owner's readout after this** (Wake, 64 bots, on foot, full screen):
cpu 18.9 ms (was 27.2), draw 8.2 ms (was 11.0), 1,447 calls (was 2,209),
paced 40 (was 30). In a 533x332 window: 1,354 calls, draw 7.9 ms. So the
draw's cost is per call, not per pixel, and the window size changes nothing.

**What is left, and the levers** (harness, views across The Airfield):
- **Huts and bunkers, 150-200 calls.** Each lightmapped object has its own
  1024x1024 lightmap (40 on Wake, 245 meshes). A merge keys on the lightmap,
  so no two huts ever merge, and one hut's 20 meshes use about 12 textures.
  A lightmap atlas per merge cell would let them merge. Packing 1024 maps
  costs memory (a 4096 atlas is about 85 MB with mips).
- **Vehicles, 100-400 calls.** The near rung is all the bake has. Each
  hull's `DistCompareSelector2` LOD node holds only its complex mesh
  (`lodSherman` -> `ShermanComplex`): the engine's far rungs were not
  exported. Baking them is an exporter change and a re-bake of every level.
- **See-through statics, about 50.** Barbed wire (alpha-blended) stays one
  call a mesh.

## Parked hulls merged, the frames balanced (2026-11-11, viewer-4x)

The owner: still about 30 fps; the target is 60, without hurting the game.

**Measured in the real loop.** `__mainLoop` was driven against a simulated
120 Hz display (`__run120` in the session's harness): each callback gets the
next vsync after the real time, so `frame-pacing.js` picks its beat from the
frames' real cost. This is the owner's path. `__renderOnce` runs the same
frame without the pacer and agrees with it when the scene is the same.
- Earlier "the frame fits 60" numbers came from quiet moments: the player
  was offshore or in a hut, with the fight elsewhere.
- In a fight the frame is two to four times that.

**Changed.**
- `vehicle-detail.js`: a hull whose root and every part have stood still
  for 60 frames is drawn as one mesh per material, merged in world space
  (`static-batch.js` `mergeMeshes`, now exported with `materialKey` and
  `attributeKey`). Its parts go to layer 26.
  - The merge is dropped the frame the root moves, a part turns (turret,
    propeller, wheel), is shown or hidden, or gets another material.
  - A hull that keeps breaking for anything but moving waits 2^n x 60
    frames before the next try (manned guns, the ships' AA).
  - At most two merges a frame.
  - Environment-mapped parts merge too: the reflection goes through
    `normalMatrix` / `modelViewMatrix`, which hold for world-space vertices.
  - About 30 of Wake's 72 hull nodes stand merged at a time.
  - Getting into a merged Corsair broke its merge on the next frame.
  - `?hullmerge=0` turns this off and keeps the small-part cull.
- `vehicle-detail.js`: the seated bots' bodies (`seatBody`, marked in
  `bot-visuals.js` `syncSeated`) get the same small-part cull.
  - A landing craft's six men were about 100 draws at any range.
- `map.html` `frameBalance`: a running mean of what a frame with a world
  tick costs, and one without.
  - The far bots' half-rate pose step goes on the lighter kind
    (`botBodies.frameHeavy`). Each bot's own count used to decide, and the
    counts ran together.
  - At 60 fps the AI budget is what is left of the frame after the other
    work on frames without a tick, clamped to 2.5-4.5 ms (it was a flat 4.5
    at 60 and 6 below). A bot past it repeats his last input and still
    thinks within 0.4 s (`AI_MAX_STALE`).

**Results** (Wake, 64 bots, the pacer at a simulated 120 Hz, harness at
1280x720):

| moment | before today's draw work | now |
|---|---|---|
| Airfield, facing south, mid-round | 30 fps | 60 fps (59.8; frames p50 13.8 ms, p75 15.3) |
| Airfield, facing west, across the island | 37 fps (p50 20.6 ms) | 50 fps (p50 15.7 ms, 60/40) |
| Round start: landing waves, everyone converging | 26 fps (p50 34 ms) | 29 fps (p50 28 ms) |

Draw calls in a view across the island: 1,450-1,850 before, 700-880 now.

**What is left: the round's opening minute.** Measured at 30 fps, so each
frame carries a whole tick: AI 7.9 ms, bot bodies 4.0, the world step 4.1,
bookkeeping 1.5, draw 10.1 (877 calls). 60 fps needs the AI, the bodies
and the step on alternate frames and the draw on both, so about 7 ms has to
go. Levers, by size:
- The draw is paid on every frame: the lightmap atlas for the huts, and the
  engine's far vehicle rungs, which the exporter drops (see above).
- Bot bodies: about 60 us a bot a frame.
- The AI at 2.5-4.5 ms. Going lower makes the men slower to react.

## Stuck at 30: the pacer, the double pass and the garbage (2026-11-11, viewer-4x)

The owner, minutes into a round: still at 30 fps, suggesting a deeper cause. There was: three things, none of them
the bots' count.

1. **The pacer never tried 60** (`frame-pacing.js`). A held beat tried one
   refresh faster at a time: 30 -> 40 at 120 Hz. At 40 fps the 30 Hz tick
   and the AI pass still land on the same frame half the time, so 40 cost
   what 30 did and failed. Each failure doubled the wait, to 40 s, and 60,
   where the two fall on alternate frames, was never reached.
   - `createFramePacing(param, { preferMs })` now tries the page's preferred
     beat first (`1000 / 60` from `map.html`). Only if that fails does it
     try one refresh faster next time, and only a round of both failing
     doubles the wait.
2. **three.js's double pass** (`map.html`, before the renderer).
   - three draws a see-through, double-sided material twice, back faces then
     front (`WebGLRenderer` `renderObject`), and sets `material.needsUpdate
     = true` before each pass. So each such draw rebuilt its program key (a
     parameters object and a long string) twice a frame.
   - On Wake that was 78 materials (tree cards, fronds, barbed wire,
     canopies): 156 key rebuilds and 78 extra draws a frame, and 3.35 MB of
     garbage a frame. The collector ran every five frames, and every phase
     read slower for it.
   - `Material.prototype.forceSinglePass` is now always true, so they draw
     once, as the engine does.
   - At most 0.12 % of pixels changed (overlapping fronds shade slightly
     differently). `?twopass=1` restores three's two passes.
   - Garbage after this: 0.66 MB a frame mid-round.
3. **Garbage from the sim and the bots.** Found with V8's sampling heap
   profiler on the headless match, including collected objects (the
   wrapper that turns it on is in the session notes). The match made about
   8.7 MB a tick. Changed:
   - `crash-damage.js` `contactMaterialValues`: one frozen answer per
     material pair per table set, where every probe vertex in contact got a
     new object.
   - `bot-pilot.js` `friendlyHulls`: the hull grouping is built once per
     candidate list (the referee hands every bot the same list each tick),
     the enemy crews once per team. Only a hull with an enemy aboard asks
     the bot what it knows.
   - `bot-route.js`: a hull's avoid circles once a tick (`HULL_TICK`), and
     `subSpheres2d` once per box.
   - `fast-hypot.js`: `Math.hypot` for two to four arguments is the square
     root of the sum of squares. V8's boxes its arguments and is several
     times slower. `?fasthypot=0` keeps V8's.
   - The headless match went from 11.8 to 8.9 GB over the run, and from 11.5
     to 10.1 ms a tick.
   - Late in a round the page's garbage went from 1.95 to 1.36 MB a frame.
   - Still allocating: `probePart` (every double handed to the
     non-inlined `cast` is boxed), `urgencyChange`, `sense`,
     `chooseVehicleTarget` and iterator `next`. These are the next pieces.

Also:
- `ANIM_HALF_RANGE` 40 -> 15 m: past 15 m a man's pose steps at the tick
  rate while frames come faster than 45 fps, and his position still moves
  every frame.
- `?perf=1` times each frame phase into `__perfFrames` as `p:input`,
  `p:cameras`, `p:present`, `p:drawAll`, `p:warm` and `p:hud`.

**Result** (Wake, 64 bots, the real loop at a simulated 120 Hz, about 90 s
into the round):

| view | before this pass | after |
|---|---|---|
| Across the island (west) | 30 fps, frames p50 27.6 ms | 54 fps; the pacer climbs 30 -> 40 -> 60 in 6 s and holds 60 |
| Airfield, south | 40 fps | 59.6 fps (p50 13.7 ms, p75 14.8) |

At a 60 fps cadence, tick frames are 11.7 ms and AI frames 13.2 ms there.
The split varies with the fight: a round's opening landings and a dense
melee still go over at times, and the pacer drops to 40 until they pass.

## Profiled in the browser: merges rebuilt, matrices, tiers (2026-11-11)

`serve_viewer.py` already sends `Document-Policy: js-profiling`, so the page
can sample itself (`new Profiler({ sampleInterval: 1 })`) over real
`__renderOnce` frames. Wake, 64 bots, about two and a half minutes into a
round, at a 60 fps cadence. The heaviest self times:

- `bot-merge.js` `build`, 9.5 %.
  - Every respawn and every weapon change rebuilt the man's merged mesh:
    every vertex copied, and a new atlas painted for a new texture set.
  - About 30 ms each, five builds in two seconds: a hitch a respawn.
  - Now the merged geometry, its bone inverses and the recipe that finds
    each bone are kept per set of parts (`shapes`, keyed by the parts'
    geometry and texture ids). The next man of the same parts binds his own
    bones to the shared geometry.
  - `dropMerge` no longer disposes a shared geometry.
- three's `updateMatrixWorld` plus `multiplyMatrices`, about 16 %. About
  4,700 nodes were recomposed every render. Two groups never move:
  - `level-edge.js`: the terrain edge copies (521 nodes) are placed once and
    now leave the walk (`updateMatrixWorld` a no-op on each copy's group).
  - `vehicle-detail.js`: a merged parked hull's root leaves the walk while
    merged (`FROZEN`).
    - Whether it moves is read off its nodes' own position, turn and scale
      (`trsSum`), the values the physics, turrets and propellers write.
    - A node hung on it since (a damage tier's fire) breaks the merge
      (`grown`).
    - Unmerging restores the walk and brings the tree up to date at once.
- `vehicle-damage.js` `activeTier`, 6.3 %. Every Armored object asked every
  update, and the tier change was compared through two key strings. The last
  answer is kept per hit-point value, and an unchanged tier is the same
  object.

The pacer and the AI at 60:
- `frame-pacing.js` `MARGIN_MS` 1.5 -> 0.75. The 75th percentile already
  leaves a quarter of frames over it; a fight at 15.2-15.9 ms a frame was
  held at 40.
- The AI's budget at 60 fps is capped at 4 ms (was 4.5).

**Where a heavy fight still is.** Wake, about three minutes in, the battle
at the airfield; at a 60 fps cadence each kind of frame is about 20 ms:

| | tick frame | AI frame |
|---|---|---|
| world step | 5.9 | - |
| AI | - | 7.4 (budget 6 while paced at 30) |
| bot bodies | 2.3 | 2.4 |
| rest of the sim | 2.5 | 1.1 |
| draw (about 810 calls) | 7.1 | 7.0 |
| present | 1.7 | 1.6 |

The garbage collector still runs about 13 times in 120 frames (1.25 MB a
frame). The page held 40 fps there, and 30 in a heavier one; mid-round
between fights it holds 60. What is left is structural:
- the world's tick (soldier and hull bodies, about 6 ms);
- the draw at about 800 calls (the huts' lightmap atlas; the vehicles' far
  rungs, which the exporter drops);
- the bots' per-frame bodies;
- the remaining garbage from the AI (`urgencyChange`, `sense`,
  `chooseVehicleTarget`).

Once during this pass the post chain drew solid black for some frames: a
NaN pixel spread by the bloom (`post-fx.js` zeroes a NaN pixel, and the
bloom carries a NaN everywhere). It followed a stalled test script with the
camera at sea level, and could not be made to happen again at the same
spot.

## Vehicles' far rungs (2026-11-11, viewer-4x)

The engine's vehicle LodObject (`lodSherman`, a `DistCompareSelector2`)
chooses among `ShermanComplex`, `ShermanSimple` (one mesh, `Sherman_Hull_L1`)
and `ShermanWreck`, with `addLodDistance 135`. The exporter only ever kept the
complex rung (`select_lod_alternative` by role).

- **Exporter:**
  - `bf42/con.py` `MODEL_CONFIGURATIONS` gains `"simple"`, and
    `extract_models.py --configuration simple` writes `<Name>.simple.glb`.
    A template with no `*Simple` alternative is skipped rather than written
    as its complex model again.
  - `bf42/assemble.py` writes a LodObject's `lodDistances`,
    `lodComparisons` and `lodAlternatives` into its node's extras.
  - `tests/test_con.py` expects the third configuration.
- **The 4x tree:** 52 far rungs for the vanilla vehicles, mostly one mesh of
  100-300 triangles.
  - Exported to a scratch tree and optimised there, so no 4x texture could be
    overwritten.
  - Copied into `viewer-4x/models` with a `simple` variant on each entry of
    its `models.json`, plus the 36 textures the 4x store lacked.
  - Neither `viewer/` nor production carries them.
- **The page** (`vehicle-detail.js` far pass):
  - Each hull loads its far rung on first sight. Collision hulls and effect
    bodies are dropped from it: as exported they were 26 draws.
  - Past the template's distance times `farScale` (2.5), the near parts go to
    layer 25 and the rung shows. It turns back inside 92 % of that.
  - A zoomed view (a scope) sees farther before it swaps.
  - Never for a wreck, a falling hull or the local player's own, nor for a
    hull whose rung is more than `farMaxSize` (40 m) long: carriers,
    destroyers and battleships.
  - `?farlod=0` turns it off.
- **First pass, and the owner's report:** at the engine's own distances, in
  one view across Wake, vehicle draws fell from 272 to 135 and the frame from
  714 to 577 calls. The owner saw no frame rate gained: the frame is held by
  the world tick and the AI, not those draws. The carrier's far rung
  looked odd and too obvious. Hence the 2.5 and the
  size limit, which leave far fewer swaps in a view.
- The landing craft's map icon had no size and drew at its 64 px, four
  times over: `hud-feed.js` `LOCAL_MINIMAP` gives it 20 map pixels.

## Corpses and severed limbs off the frame (2026-11-17)

The owner: about 30 fps on Berlin with 64 bots whatever the render scale; with
no bots, 6 ms of CPU a frame. Measured with `?perf=1` a minute into the fight
(the page in an 800 px pane): about 33 ms a frame, of which draw 17.5 ms,
sim 12.2 (the AI 5.8 of it), bodies 3.2, at 2570 draw calls.

Where the calls went, one frame, by `renderBufferDirect`: the soldiers about
1100 (the view and the sun's shadow map about equally), the statics about 600,
gore about 180. Live soldiers were already culled to the view and merged past
15 m; what was not:

- **Corpses.** A dead bot lies a minute (`CORPSE_MIN_SECONDS`, the owner's),
  so a 64-bot fight keeps 30 to 60 of them. Each was nine or ten meshes with
  frustum culling off (skinned), drawn in the view and in the shadow map
  wherever it lay, and its clip or ragdoll stepped every frame.
  `bot-visuals.js` `stepCorpses` now culls each corpse by a sphere about where
  it lies, as a live bot is (out of the view or past the fog: not drawn); once
  it has fallen (`CORPSE_SETTLE_SECONDS`, 4 s) a corpse out of view is not
  stepped either, its pose held; past `CORPSE_SHADOW_RANGE` (45 m) it casts no
  shadow. A body in a seat goes with its hull as before. `?corpsecull=0` (or
  `__corpseCull.on = false` with `?shots`) turns it off.
- **Severed limbs** (`gore.js` pieces): the body's skinned meshes with culling
  off, drawn twice wherever they lay. `cullPieces`: out of view, not drawn;
  past 30 m, no shadow.
- The shadow switches remember only a cast that was on, so a mesh the lighting
  pass (`gfx-lab.js` `flagCasters`) flags a second late is never left dark.

A/B in one fight, the switch flipped every 5 s (Berlin, 64 bots, 31 to 42
corpses):

| | off | on |
|---|---|---|
| draw calls | 2060 to 2590 | 1430 to 1650 |
| draw, ms | 13.0 to 17.1 | 9.2 to 11.8 |
| sim, ms | 9.4 to 14.2 | 7.9 to 11.7 |
| frame, ms | 25.4 to 34.8 | 20.6 to 26.6 |

Checked: every corpse in the view was drawn; the three bodies in view not
drawn were living bots seated in a hull, drawn in their seats.

What is left: the AI (about 6 ms, already on its own budget,
`map.html` `aiBudgetMs`, and thinking less often far away, `botLodEvery`), the
soldiers' world tick, and the statics in the shadow map (about 470 calls for
the 120 m shadow). A smaller AI budget or a shorter shadow reach would change
how bots react or how far shadows reach, so neither was touched.

### A smaller AI budget, tried (2026-11-17)

The owner asked to try it. `__aiBudget = ms` (with `?shots`) now overrides
`map.html` `aiBudgetMs` live, for an A/B in one fight. Berlin, 64 bots, a
minute in, the corpse culling on, 6 / 4 / 3 ms twice over, 5 s each:

| budget | AI ms a frame | frame ms | decisions put off a second |
|---|---|---|---|
| 6 (kept) | 4.3 to 4.7 | 23.7 to 26.1 | about 115 |
| 4 | 3.6 to 3.7 | 22.9 to 24.3 | 460 to 520 |
| 3 | 2.7 to 3.6 | 22.5 to 25.4 | 650 to 750 |

The AI averages under its 6 ms cap, so a lower cap saves about a
millisecond, inside the fight's own frame-to-frame noise, while four to six
times as many decisions are put off (a bot replays his last input, up to
`AI_MAX_STALE`, 0.4 s). Not worth it: the default stays 6 ms. The next real
cut would be inside the AI itself (what a bot's think costs), not its budget.

## A merged hull casts its shadow from its first frame (2026-12-14)

Walking up to a parked plane, its shadow blinked out for a moment. Near
a plane the page grafts the plane's cockpit interior into it (the
`1P_<plane>` meshes). That changes the hull, so `vehicle-detail.js`
drops its merge and merges it again. `static-batch.js` `mergeMeshes` left
the new merged meshes at three's default, `castShadow` false. WebGPU's
sun shadow only flags casters in its scan about once a second, so
the plane cast nothing until that scan. `vehicle-detail.js` now gives
each hull merge the `castShadow` and `receiveShadow` of its parts (level
statics set theirs in `static-batch.js` and are unchanged). Over a first approach
to Wake's Corsair (7 re-merges), no frame had a merged mesh without its
shadow, where before 3 did until the next scan.


## Gavutu, 63 bots: trees, unmerged buildings and a load-time freeze (2026-12-21, viewer-4x)

Reported: the game had dropped to 30 fps or lower, about 20 in heavy
action. Test bed: Gavutu (day and night), 63 bots, WebGPU.

**How measured.** `tools/bf1942-models/bench_63.mjs` (headless Chrome on
the real GPU, vsync off, 1920x1080, the page's own `?bench=1` CoOp
scenario, 45 s warm, 20 s measured), plus CPU profiles (`--cpuprofile`)
and per-category draw counts from a wrap of the renderer's
`_handleObjectFunction` / `_renderObjectDirect`. Apple M1 Max.

### Where the frame went (before)

26.4 fps, JS 34.3 ms a frame (p90 39.5), draw 24.4 ms, 2,035 draws,
3.2 M triangles, 1 % low 6 fps. The main pass alone had about 1,960 draws:

- **Trees, about 960.** `TREE_RANGE` 6 times `billboardDistanceScale()`
  (4.5 here) put a 50 m palm's card swap at 225 m and its fade band at
  112-225 m. About 340 trees sat inside the band in a normal view, and a
  tree in the band draws its whole geometry (trunk, branches, leaves, the
  leaves' depth copy, each a cloned material) plus its card.
- **Gavutu's own buildings (`gav_*`), unmerged.** Their materials named the
  same picture through separate `Texture` objects, and carried `_1`, `_2`
  name suffixes, so `static-batch.js` `materialKey` saw every copy as its
  own material.
- **Static merges, 323**, because Gavutu's island straddles the 384 m cell
  edges, so each material was split four ways.

The GPU was never the limit on the day map, even at DPR 2: every frame
waited on the main thread, at about 10 µs of three r169 script per draw.

### What was changed

| change | where | toggle | main-pass draws |
|---|---|---|---|
| before | | | ~1,960 |
| `materialKey` keys a texture by its picture and sampling (`textureKey`), not the `Texture` object, and drops a `_N` name suffix | `static-batch.js` | `?staticbatch=0` | ~1,575 |
| a tree's leaf sprites and their depth children may merge (they carry `treeCenter`/`treeOffset`, which `mergeMeshes` now moves to world space); a member whose mesh swaps material (the band's fade clone) leaves its merge for those frames and rejoins after, where it used to leave for good | `static-batch.js`, `tree-foliage.js` | | 864 |
| merge cell 384 m to 2048 m (3 % more triangles drawn, frustum culls coarser) | `static-batch.js` | `?sbcell=384` | ~607 |
| the fade band's clones point back at their own material (`bfBandOf`), so a fading tree merges by its real material; the band is 0.4 of its width at the scaled range (10 m for a 50 m tree at scale 4.5, unchanged at scale 1) | `tree-foliage.js` | `?treerange=` | ~485 |
| the hull nav maps (land `Tank0`, `Boat2`, `LandingCraft3`) built during the load, not on the first bot to board | `bot-units.js` `warmDriverMaps` | | (1 % low) |
| auto-exposure's histogram split into a 48x1 pass (one bin a pixel) and a 1x1 pass that reads 48 texels; the 1x1 pass used to do all 48 x 256 texture reads on one GPU thread | `gpu-post.js` `adaptEye` | `?gfxeyes=0` turns exposure off | (GPU) |

The swap distance (`TREE_RANGE` 6, an owner decision of 2026-12-14) is
unchanged: only the width of the band where a tree is drawn twice shrank.

**The freeze.** A profile showed one ~500 ms frame: `buildNavMap`, called
through `referee.enterVehicle` -> `units.enter` -> `mountRecord` ->
`units.vehicleNav`, the first time any bot boarded a land vehicle. The AI
worker warms its own copies (`brain.warm()`), but the page's referee builds
its own on first use. Gavutu has no land vehicle at round start (they spawn
later), so the warm-up keys on the level's Tank search map, not on the
hulls standing. All three maps now log during the load (Tank0, Boat2, LandingCraft3:
about 1.5 s more loading on a quiet machine, while the loading screen is up
anyway; Gavutu's ships carry no typed map, so the water maps were lazy too).

### Tried and dropped

- **WebGPU render bundles** (`BundleGroup`) over the static merges: the
  main pass measured 9.3-9.4 ms with and without, at about 90 fewer direct
  draws. Reverted.
- **Baking far cards in the page** for kinds the manifest lacks: every
  Gavutu species already ships a strip (`_shared/trees.json`); the cost was
  the band, not missing cards. Removed.
- **Skipping frozen subtrees in the scene walk**: of 8,489 nodes walked,
  about 940 could be skipped, ~0.25 ms. Not done.

### After

A Brave renderer was using 35-60 % CPU throughout (load average 3.4 to
8.8), so single runs swung by up to 50 % from one minute to the next.
Only pairs run back to back mean anything. The load during the before
numbers was not recorded.

| | fps | frame ms (p99) | 1 % low | JS ms | draw ms | draws |
|---|---|---|---|---|---|---|
| Gavutu day, before | 26.4 | 37.9 mean (p99 not recorded) | 6 | 34.3 | 24.4 | 2,035 |
| Gavutu day, after (2 runs, load 6.3) | 45.0 / 50.8 | 22.4 / 20.4 (35.7) | 26.6 / 23.7 | 21.2 / 19.1 | 12.9 / 11.8 | ~570 |
| Gavutu night, after (2 runs, load 3.5) | 71.8 / 66.4 | 13.7 / 14.7 (34) | 25.7 / 25.1 | 12.7 / 13.8 | 8.0 / 8.8 | ~230 |

Paired, back to back:

- Night, batching off (`?staticbatch=0`) then on: 60.2 -> 76.0 fps,
  751 -> 233 draws, same view, same picture (the bright yellow canopy of
  the broadleaf tree at night is the same with batching off: older than
  this work).
- Night, exposure on against `?gfxeyes=0`: before the exposure fix one
  pair, 43.6 against 53.5 fps. After it, five pairs: 45.8/52.7,
  71.5/71.9, 78.8/67.7, 61.4/58.5, 59.3/74.9. The spread is the
  machine, not the setting, so the fix's effect is not proven here. It
  stays because 12,500 dependent reads on one GPU thread is a real
  cost on any GPU, and the exposure it computes is the same (same
  brightness in shots before and after).

The 1 % low: 6 fps before; 24-27 in the final runs, 9-14 in a busier
minute with the same code. What the nav fix provably did is move the
~500 ms build into the load (the load log shows all three maps), not a
particular 1 % figure.

Night runs above 60 (66-79 fps) only in the quieter minutes; with the
other load up, the same code ran at about 46-59.

**The day map is not at 60.** It is CPU-bound on the main thread at
about 20 ms a frame; the GPU is idle part of it (DPR 2, four times the
pixels, measured the same frame time, 21.9 against 21.3 ms). Where the
~20 ms goes, from the profiles:

| | ms | why it stays |
|---|---|---|
| main pass draws, ~485 | ~5 | three r169's `_renderObjectDirect` costs ~10 µs of script per draw on this machine, whatever the mesh; bundles did not cut it |
| scene walk (`_projectObject`) | ~2.3 | 8,500 nodes; skipping frozen subtrees saves 0.25 |
| simulation (world step at the 30 Hz tick 2.3, bot visuals 1.4, before-step 0.8, AI on the page 1) | ~5.4 | 63 bodies, their rigs and the referee; the AI's thinking is already in a worker |
| sun shadow update | 1.2 | casters and the static/dynamic cache |
| present, minimap, nametags, late effects | ~2.2 | |
| static-batch `sync` | ~0.65 | a visibility check per member per frame |
| vehicle detail, other | ~1 | |

Night has the same per-draw cost but a third of the draws, because
fog shortens the view, and that is why it clears 60.

**Cuts not tried, with estimates:**

- Merge the Fletcher destroyers', the LCVPs' and the fixed guns' parts in the
  hull's own space: ~120 draws, ~0.6 ms (Fletcher plus Fletcher2 were 0.6 ms
  for 83 draws). Merging *driven* hulls measured no saving and was removed in round 15
  (`vehicle-detail.js`), so this needs a merge kept in hull space that moves
  as one mesh, a new mechanism.
- Halve `sync`: check members by cell, not one by one, ~0.3 ms.
- The remaining frames over 33 ms (p99 ~35 ms) were not traced after the
  nav-map fix. One `--cpuprofile` run over the frames past 40 ms would
  say what they are.

Even all of these together (~1 ms) leave the day map near 19 ms, about
52 fps: ~485 draws at ~10 µs is ~5 ms, plus the walk 2.3, the sim 5.4,
the shadow 1.2 and present and the rest ~4. Reaching 60 there needs one
of: the per-draw cost lower (a local patch of the `_renderObjectDirect`
hot path, as the vendored build already carries 23; or a newer three.js),
fewer draws again (the hull merges above, or bots merged further), or the
simulation lighter. None of these was tried here.

**GPU timings.** `?gputime=1` turns on three's WebGPU timestamp queries
(`trackTimestamp`). On this M1 Max the per-pass numbers are not usable as
costs: a 1x1 pass reading 48 texels reported 4.6 ms, so the begin stamp
takes in queued earlier work (the tiled GPU overlaps passes), and the
passes summed to more than the frame. They did point at the exposure
pass, which the paired bench then confirmed. Use them to rank passes, and
use bench pairs to measure.
