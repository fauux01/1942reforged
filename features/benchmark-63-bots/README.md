# The 63-bot benchmark, and what it found

The owner, 2026-12-03: players' main complaint is performance: gaming PCs struggle to reach 30 fps in a 63-bot match, so that match became the benchmark.

This folder is that test: one fixed 63-bot scenario that runs the same way on
every machine. It also records the profile it gave and the fixes made from it,
largest payoff first. Every number here is from the owner's Mac (Apple M1 Max). The runs are
headless Chrome on the Metal GPU at 1920x1080, DPR 1, with vsync and the frame
cap off.

## The short version

- **Before -> after, the same fight in interleaved pairs (median of 3):
  34.5 -> 55.5 fps.**
  - Frame time 28.3 -> 17.0 ms.
  - 1% low 19.2 -> 26.1 fps.
  - Main-thread JavaScript 27.5 -> 16.5 ms a frame. The draw's share went
    from 18.9 to 9.6 ms.
  - Draw calls 1,373 -> 840. Triangles 1.68 M -> 1.03 M.
  - The page with the changes won every pair, by 19-24 fps.
  - On a quiet machine alone, "before" ran 36.5 fps (3 runs, 36.2..36.8) and
    "after" 54.6 fps.
- **The limit was the main thread, not the GPU.** 26 ms of JavaScript a frame
  held the page under 40 fps whatever the graphics card.
- **The biggest cost was a reflection of a sea that Berlin does not have.**
  `water-reflection.js` drew the whole scene a second time every frame, about
  600 draw calls, for a sea the camera never saw. It now draws the reflection
  only while the sea is on screen (a GPU occlusion query): 8.8 ms a frame.
- **Second: bodies that had been baked were still drawn and walked.** A body
  at rest is baked into its cell's batch (`rest-batch.js`). Its own rig, about
  140 nodes with the kit gear, stayed in the scene. It skipped the cull, so its
  transparent gear was drawn as well. A body baked whole is now hidden: 1.6 ms.
- **Third: rigs nobody draws were still updated.** A dead man waiting to respawn, or a man drawn in his seat by the seat, sits under a hidden group. three.js still updates the matrices of every node under it, about 17 rigs of 140-170 nodes each. They now skip that, as a rig hidden itself already did: 0.6 ms, near the noise.
- What is left, in order of cost, is under "What is left".

## Running it

In a browser (the panel shows the result, and Copy report includes it):

    http://localhost:5274/map.html?map=berlin&mode=CoOp&team=1&botSkill=0.5&mute=1&bench=1

From the command line, headless on this machine's GPU (3 runs, median):

    node tools/bf1942-models/bench_63.mjs
    node tools/bf1942-models/bench_63.mjs --runs 1 --profile          # + CPU self time by file and function
    node tools/bf1942-models/bench_63.mjs --runs 1 --ab               # + the A/B run of the switches
    node tools/bf1942-models/bench_63.mjs --params "watergate=0" --label before

What `?bench` does (`viewer-4x/bench-scenario.js`):

- **Bots.** `?bench` defaults the bot count to 63 (map.html `BOT_COUNT`;
  `?botCount=` still wins).
- **Start.** It accepts the briefing and leaves the spawn screen for the free
  camera, as a player does who closes it without choosing. The bots start when
  the match is joined. The player has no body, so nothing shoots him and
  nothing moves the camera.
- **Camera.** It holds the level's benchmark pose: `POSES` in
  bench-scenario.js, or `?benchcam=x,y,z,yaw,pitch`. Berlin's pose is the
  level's own before-spawn camera at street level, looking up the street the
  two sides fight along.
- **Timing.** It warms up for `?benchwarm=` seconds (60), then measures for
  `?benchsecs=` seconds (30). `bench.js` `startScenario` does both.
- **Seed.** `?seed=N` seeds `Math.random` and the AI worker's dice (map.html
  head). The bench runner passes `seed=1`. A fight is still not
  frame-for-frame repeatable: worker timing differs between runs.
- **Sound.** `?mute=1` now runs the audio context into a zero gain instead of
  suspending it. A suspended context never advances its clock, so the
  parameter changes the page schedules pile up and the sound engine is not
  measured as it runs for a player. `?mutemode=suspend` gives the old
  behaviour.

What it reports (`bench.js` `scenarioResult`, logged once as `[bench] {...}`,
on `window.__benchResult`):

| Field | Meaning |
|---|---|
| `fps` | frames / measured seconds |
| `frameMs` | median, p90, p99, max of the frame-to-frame interval |
| `low1Fps` | 1000 / the mean of the slowest 1 % of frame intervals |
| `jsMs` | the main thread's own work a frame (median, mean, p90, p99) |
| `hitches40` | frames over 40 ms |
| `draws`, `tris` | `renderer.info` a frame, every pass (mean, max) |
| `gpuMs` | GPU time a frame, where the timer query extension exists |
| `parts` | mean ms a frame of the page's perf parts: `ai` (the bots' referee), `world` (players, guns, bodies), `visuals` (bot bodies, corpses, animation and skinning), `fxTicks` (effects), `sim`, `draw`, `p:present`, `p:hud` |
| `drawsBy` | draw calls by kind (`draw-count.js`) |
| `counts`, `corpses`, `bots`, `gpu`, `browser`, `canvas`, `audio` | the scene and the machine |

The owner's five places time goes, in these fields:

| The owner's category | Field |
|---|---|
| bots and AI | `parts.ai` |
| animation and skinning | `parts.visuals` (`updateBotVisuals`: clips, gait, merge sync, corpses). The GPU's skinning is in `gpuMs`. |
| physics | `parts.world` (players, guns, bodies' physics), within `parts.sim` |
| rendering | `parts.draw`, `draws`, `tris`, `gpuMs` |
| effects | `parts.fxTicks` |

**Compare machines by frame ms and `jsMs`, not fps.** In a normal browser
window, vsync caps fps at the display's rate, so 55 fps on a 60 Hz screen and
on a 144 Hz screen mean different things. The runner lifts the cap; a
player's browser does not.

`--profile` adds the main thread's CPU self time by file and by function, over
the measured window (DevTools `Profiler`, 1 ms sampling). `--cpuprofile <file>`
saves the raw profile for DevTools' Performance panel. A profiled run is a
little slower; don't compare its frame times with unprofiled runs.

`--ab` runs the page's own A/B after the scenario (`bench.js` `startAB`), in
the same fight. Each switch is flipped off and on in alternating windows, five
pairs. `savesMs` is the median of the pairs' "off minus on" frame time.
"nothing switched" is the noise floor.

## Before

Three runs on a quiet machine. "Before" is today's page with the new
switches off and the old muting, so the same scenario runs on both sides:

    node tools/bf1942-models/bench_63.mjs --label before --params "watergate=0&resthide=0&hiddenrigs=0&mutemode=suspend"

| Run | fps | frame ms (p99) | 1% low fps | JS ms (p90) | draws | tris | draw ms |
|---|---|---|---|---|---|---|---|
| 1 | 36.51 | 26.6 (46.9) | 19.84 | 25.8 (30.3) | 1,419 | 1.75 M | 17.1 |
| 2 | 36.24 | 27.0 (46.4) | 21.02 | 26.1 (29.7) | 1,354 | 1.63 M | 18.0 |
| 3 | 36.79 | 26.3 (44.9) | 20.57 | 25.6 (29.9) | 1,329 | 1.78 M | 17.6 |
| **median** | **36.51** | **26.6** | **20.57** | **25.8** | **1,354** | **1.75 M** | **17.6** |

The first baseline earlier the same day, with `watergate=0` only, was
35.58 fps, frame 27.4 ms, 1% low 18.0 fps, 1,475 draws. A small part of that
difference is the tracer fix, which has no switch.

Where the main thread went (CPU profile, before):

- **The draw: 56 % of the main thread.** `WebGLRenderer.render`. Of that:
  - the second scene pass for the water reflection (the "other camera" draws,
    581-649 a frame);
  - `projectObject` (the scene walk) 13 %;
  - `updateMatrixWorld` 12 %;
  - `setProgram` 8 %;
  - `WebGLObjects.update` 8 %;
  - the shadow pass 7 %.
- **The bots' bodies, `updateBotVisuals`, 11 %.** Half of it was the full
  per-bone matrix pass of rigs not drawn merged.
- **The sound engine, about 8 %.**
- **The simulation, 24 %:** `world.js` step 6 %, the soldiers' tick 3 %, the
  bots' AI 1 ms a frame.

## What was changed

Each change has its own switch, so it can be measured and, if it ever looks
wrong, turned off with no new build.

| Change | File | Switch | Saves (A/B, ms a frame) |
|---|---|---|---|
| The sea's reflection drawn only while the sea is seen | `water-reflection.js` | `?watergate=0` | 8.8 (7.1..10.6); draws 1,138 -> 674 |
| A body baked whole is hidden, its rig frozen | `bot-visuals.js` `REST_HIDE`, `rest-batch.js` `bakedCount` | `?resthide=0` | 1.6 (1.0..3.1) |
| A rig under a hidden group skips the matrix pass | `bot-visuals.js` `HIDDEN_RIGS` | `?hiddenrigs=0` | 0.6 (-0.8..2.3), near the noise |
| The tracers' view height read from a ResizeObserver, not `clientHeight` each frame (a forced layout, 1.7 % of the frame) | `map.html` | none | not measured alone |

### The water reflection gate

`water-reflection.js` renders the scene from below the water plane into a
texture each frame, for the sea's surface shader. On Berlin the "sea" is a
plane under the streets that the camera never sees, so the pass drew about 600
calls a frame for nothing. Now:

- The water mesh's `onBeforeRender` / `onAfterRender` wrap its own draw, for
  the page's camera only, in a WebGL2 occlusion query
  (`ANY_SAMPLES_PASSED_CONSERVATIVE`). At most 4 queries are in flight, and
  results are read back asynchronously.
- The reflection is drawn when the last answer said some of the sea passed the
  depth test.
- With no answer for 30 frames (no query support, or a context that never
  answers), the reflection is drawn, as before.
- If the water mesh was not drawn at all for 2 frames (out of view, culled),
  the reflection is not drawn.
- When the sea comes into view, the first frame shows the surface without its
  reflection, then the reflection returns. Its uniform `uReflectOn` is 0 for
  that frame.

### Baked bodies out of the scene's walks

A body at rest is baked into its cell's batch (`rest-batch.js`, the bot
performance plan's round 10). Its own rig stayed in the scene, visible, so:

- three.js walked its 130-145 nodes twice a frame;
- `restCull` was skipped, so it was never culled;
- its transparent kit gear, which cannot be baked, was drawn on top.

Now a body whose meshes were all baked (`wholeBaked`) is hidden, and its rig is
frozen (`__restFrozen`). A body with some parts left unbaked keeps the
frustum and range cull. An anchored body, or any body while the batch is not
being drawn, is shown as before. When a body is unbatched, it is shown again.

### Hidden rigs out of the matrix pass

`lodMatrices` (bot-visuals.js) already skipped the per-frame matrix pass for a
rig that was hidden itself, and brought it up to date before anyone read its
bones (`freshMatrices`, the hit test). A rig whose own flag is on, but whose
bot group above it is hidden, was not skipped. three.js updates every child
whatever its visibility. Those are:

- a dead man waiting to respawn (his body is a separate corpse);
- a man in a vehicle, whom the seat draws (`syncSeated`).

At the moment probed, 35 rigs took the full pass, 5,300 nodes. About half of
them were under a hidden group. They now take the same path as a hidden rig.
The frame the group is shown again, the pass runs in full before the draw. The code that reads a live man's bones directly
(`bot-rounds.js`, the drawn weapon's muzzle and held round) checks that his
group is visible first and refreshes the parents' matrices itself. The hit
test goes through `freshMatrices`.

## After

A three-run "after" set was disturbed: another browser tab started using
130-150 % CPU halfway through. In runs 2 and 3 even the parts these changes
do not touch (the AI, the world step) doubled. So the comparison was run again
as interleaved pairs, before then after, three times. Any load then falls on
both sides alike.

| Pair | before fps | after fps | before frame ms | after frame ms | before 1% low | after 1% low | before JS ms | after JS ms | draws before / after |
|---|---|---|---|---|---|---|---|---|---|
| 1 (machine busy) | 26.22 | 50.80 | 36.2 | 19.1 | 12.41 | 23.51 | 34.6 | 17.7 | 1,373 / 840 |
| 2 | 38.91 | 58.62 | 25.0 | 15.9 | 21.79 | 26.98 | 24.1 | 15.3 | 1,355 / 791 |
| 3 | 34.45 | 55.45 | 28.3 | 17.0 | 19.22 | 26.08 | 27.5 | 16.5 | 1,428 / 842 |
| **median** | **34.45** | **55.45** | **28.3** | **17.0** | **19.22** | **26.08** | **27.5** | **16.5** | **1,373 / 840** |

Two undisturbed single "after" runs agree: 54.58 fps (before the other
load started) and 53.32 fps (the A/B run's own scenario).

In parts, the draw went from 17.6 to 9.6 ms a frame, and triangles from
1.75 M to 1.03 M. The bots' AI, the world step and the bodies are unchanged
within noise: 0.6-0.9, 1.0-1.4 and 2.2-2.5 ms.

The A/B run after the changes, in one fight (`--ab`, ms a frame saved by each
switch; "nothing switched" is the noise):

| Switch | saves ms (spread) | draws on / off |
|---|---|---|
| nothing switched | 0.1 (-0.2..0.5) | 720 / 739 |
| rest batch (existing) | 5.8 (3.2..7.9) | 828 / 1,674 |
| soldier merge (existing) | 4.1 (2.6..5.8) | 929 / 1,509 |
| water reflection gate | 8.6 (7.1..10.9) | 861 / 1,429 |
| batched bodies hidden | 1.5 (0.7..4.2) | 805 / 827 |
| hidden rigs skipped | 0.6 (-0.8..2.3) | 655 / 688 |

**For the owner's players:** the 63-bot complaint comes from the main
thread, not the GPU. Before, 26 ms of JavaScript a frame capped the page near
37 fps on this Mac, whatever the graphics card. A slower desktop CPU is
proportionally worse. About 9 ms of that is gone. The largest piece was a
second full scene pass that only levels with a visible sea need.

## What is left

From the last profile (after the fixes), the main thread's ~17-20 ms a frame:

- **The draw, about 10 ms.** It grows with the draw calls (~700-800 a frame):
  `setProgram`, `WebGLObjects.update` and the uniform uploads, plus the scene
  walk and the shadow pass.
  - Soldiers within 15 m are drawn part by part: 30-33 meshes each, 25-28 of
    them kit gear.
  - Bodies with transparent gear are not baked whole (`rest-batch.js` bakes
    opaque meshes only).
  - The effects are about 70 draws, the scenery merges about 157.
  - The next large step is drawing near soldiers merged as well, or drawing
    gear with an atlas. Both change how close men look, so that is the
    owner's call.
- **The simulation, about 5 ms** (`world.js` step, the soldiers' tick). The
  bots' AI is under 1 ms.
- **The bots' bodies, about 2.5 ms** (`updateBotVisuals`: animation, gait,
  merge sync).
- **The sound engine, about 6-8 % of the main thread** (`engine-audio.js`
  `update`/`evaluate`, each vehicle's engine every frame). Running it at a
  lower rate would change how it sounds, so it is the owner's call.
- **The minimap's `getBoundingClientRect`, 1.9 %.** It forces a layout every
  frame. Left alone; it belongs to the HUD's layout.

The level's own 5,200 nodes are already out of the matrix pass
(`level-statics.js` `freezeStatics`). Its ~2,000 merged members are walked but
not drawn (`static-batch.js` moves them to layer 28, on purpose, because the
culls own their `visible`).

## Checks

- **The sea.** On Wake, with the sea in view, the gate reports it seen and
  draws the reflection. A screenshot with the gate on and one with it off
  differ only where the water animates: mean 4.6/255 over the sea, 0.2 over
  the sky.
- **The bodies.** A body is hidden only when every visible mesh of it was
  baked, so what is hidden is a duplicate of what the batch draws.
- **Tests.** `scripts/verify.sh --skip-e2e`:
  - The four installed-game failures known before this work: audit_sides
    Armoury, bot_names 64x64, the Custom Game dialog version, the
    crosshair colour.
  - The run then stops in `test_effects`. The local install has no
    `Kasserine_Pass.rfa`, and `extract_map.py` calls `sys.exit` inside the
    test's `setUpClass`.
  - The 52 test files this work's files reach were run without it: 968
    tests. Nine failed, none in a file this work touched:
    - `flock` is not installed;
    - the `three` package is missing for the old `viewer/` harness;
    - the level-art tree is not here;
    - `extract_tooltips.py` is not in the pipeline recipe;
    - a fog shader chunk check fails. No shader was edited here.

## See also

- [bot-performance-plan](../bot-performance-plan/README.md): the rounds
  before this one (soldier merge, rest batch, static batch), whose A/B switches
  the benchmark measures.
- [bot-fight-performance](../bot-fight-performance/README.md): the 16-bot pass.

## Not done

- **Merging each kit gear item's meshes per material at load.** A near man
  draws 30-33 meshes, 25-28 of them gear. But most gear glbs are one or two
  meshes on one material, and the holstered pistols' extra meshes use
  different materials. A merge would save about 20 draws a frame of ~700, for
  a load-time change to every worn item. Not worth the risk now.
- **Anything that changes the look.** Nothing here changes what is drawn,
  except the one frame when the sea comes into view without its reflection.

## Midway, and two costs every level pays (2026-12-18)

The owner: Midway with 63 bots struggles to reach 30 fps, on gaming PCs as
well, and other levels too. Fixes had to help every level.

Profiled with `bench_63.mjs --map midway --profile` (WebGPU, headless,
this Mac), then split into frames (each `mainLoop` run) to see what the slow
ones held:

- **The minimap's capture rings read pixels back from the GPU.**
  `map-sprites.js` `tintedSprite` tints each ring frame once and caches it.
  But a ring has a frame for every step of its progress (Objective000..100),
  so a fight misses the cache a few times a second. Each miss called
  `getImageData` on a GPU-backed canvas, a synchronous readback. These misses
  were 790 of the 1,174 ms spent in frames over 40 ms, including the worst
  frame (708 ms), and 2.6 % of the main thread. The tint is now worked out on a
  `willReadFrequently` (CPU) canvas and copied once to the canvas that is drawn.
  Same pixels.
- **The door index was rebuilt nearly every frame.** Every move of a carried
  or parked hull (`hull-bodies.js`: a held craft presented on a moving ship,
  a parked body moving, a hull placed) called `forgetEntryPoints`. That threw
  away the list of every door on the level, and the next spawn-point query
  (`berthNow` -> `spawnSeat`) walked the whole scene again (~13,000 nodes)
  and surveyed every vehicle: about 4.5 % of the main thread on Midway. The
  list holds the door nodes, and the queries read each one where it stands, so
  a move does not stale it. Those sites now call `forgetNearEntry`, which drops
  only the door on offer, as before. The list is still dropped when a hull's
  pad goes live or dark, a deployable is built or removed, the room changes it,
  or the level changes.
- A Midway pose for the benchmark: `POSES.midway` (bench-scenario.js), 3 m over
  the airfield, with the fleet off the shore.

Before -> after, interleaved pairs at the Midway pose, 1512x945 at DPR 2, 63
bots, 40 s warm-up, 30 s measured. The "before" copy was the same tree with
only these edits undone:

| Pair | fps | p99 frame ms | 1% low fps | frames over 40 ms |
|---|---|---|---|---|
| 1 | 117.5 -> 123.1 | 15.5 -> 13.1 | 47.7 -> 63.1 | 1 -> 0 |
| 2 | 108.2 -> 116.4 | 17.4 -> 15.4 | 37.7 -> 45.5 | 1 -> 1 |
| 3 | 112.2 -> 138.3 | 16.8 -> 12.1 | 40.1 -> 68.2 | 2 -> 1 |

The new version won every pair, and the gain is mostly in the slow frames.

Open:
- **This benchmark does not reproduce "under 30".** Its free camera, with no
  soldier, no viewmodel and the sound muted, runs at 55-75 fps at the
  default camera and over 100 at the airfield pose, on the same Mac where the
  owner sees under 30 in play. The next step is the diagnostics report
  (`?diag=1`, Copy report) taken during a slow stretch of real play: it says
  which parts and which draws take the frame.
- `gpuMs` is null on WebGPU (no timer query), so GPU-bound frames at high
  resolutions are not measured here.
- Measured, not changed: about 3,700 of the ~4,200 matrix updates a frame are
  under hidden nodes (mostly boats held on ships, ~1 %). The spawn finder
  reads door matrices directly, so skipping them needs that changed first.
  The per-frame buffer uploads are 33 calls and ~230 KB, not worth chasing.
