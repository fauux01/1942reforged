# A stable 60 fps with 63 bots: rebuild the hot paths, don't polish them

**Start here (next session).** Written 2026-12-12 at the end of a long performance session.

The owner still sees **about 30 fps on Berlin with 63 bots**. Testers on fast gaming PCs report the same. Many rounds of trimming the existing system (performance-60fps, bot-performance-plan, webgpu-renderer) each gained a little. None moved the game from 30 to 60.

The owner's direction: **think outside the box. Change the architecture of the hot paths instead of optimising the current system further.**

Nothing from this session is committed. Its changes sit in the working tree; webgpu-renderer/README.md lists them.

## Step 0: measure on the owner's machine before building anything

The headless bench on this Mac gives about 55-60 fps uncapped, while the owner sees 30. Exactly 30 smells of a cap, not of load. Rule these out first. Each check costs minutes:
- **Chrome's Energy Saver** (Settings > Performance) caps pages at 30 fps on battery or low power. So does macOS Low Power Mode.
- **The display.** On a 60 Hz screen, a frame of 17 ms shows for 33 ms. The game then alternates 60/30 or sits at 30.
- **Frame pacing** (OPTIONS > VIDEO > FRAME PACING, `?pace=`). It is off by default since 2026-12-09, but a saved setting can turn it on.
- **The in-game benchmark** on the owner's machine (bench.js; it has a phase run and an A/B run). It gives JS ms, GPU ms and per-part costs on real hardware. It is the only number that counts, because headless numbers have repeatedly differed from what the owner sees.
- Is the GPU the bottleneck there? Run `?renderscale` / half resolution. If halving the pixels doubles the fps, it is the GPU, and none of the CPU plans below help.

## What a frame costs today (measured, this Mac, headless, Berlin, 63 bots)

| | WebGL | WebGPU |
|---|---|---|
| Main-thread JS a frame, median / p90 | 15-16 / 20 ms | 16-19 / 22 ms |
| of which simulation (bot bodies 3, world 1, AI on page 0.6, fx 0.4) | 5.4 | 5.4 |
| of which drawing (three.js walk, matrices, draw calls) | 7.5-9 | 10-12 |
| of which presenting | 1.4 | 1.3 |
| Everything heavy switched off (no shadow redraw, no post, no bots drawn, AI off, half res) | 7.7 | 11 |

Measured inside one fight (`bench_63.mjs --ab`), WebGL, ms a frame:

| Part | Cost |
|---|---|
| Drawing the bots | 2.8 |
| Post chain (22 full-screen `render()` calls) | 2.3 |
| Bot bodies on the page | 1.7 |
| Sun shadow redraw (+2.6 on the frames it runs) | 1.3 |

- Per bot today: about 215 scene nodes, 75 bones, 62 meshes, 11.6 skinned meshes (performance-60fps).
- The level: about 7,000-9,000 materials (129 distinct shaders) and about 4,800 nodes walked by three.js every frame.
- **The core problem:** a frame is simulation + rendering added together, all on one thread, and the rendering is three.js walking a big scene graph object by object. Each cut so far shaved 0.5-2 ms of a 16-20 ms frame.

## Outside the box: the changes worth building, biggest first

Each one replaces a subsystem rather than tuning it. Build each behind a URL flag (as `?renderer=webgpu` was), prove it with `bench_63.mjs --ab` / interleaved runs and the owner's in-game bench, then switch.

### 1. Rendering and simulation in parallel (two threads, not one)
- Today `frame = simulate + draw + present`, one after the other on the main thread.
- Move the renderer into a worker with `OffscreenCanvas`, or move the whole world simulation into one. The AI already runs in `ai-worker.js`, so the pattern exists.
- The main thread renders frame N while the worker simulates N+1. The frame then costs `max(sim, draw)` instead of the sum: about 9 ms instead of 15 on this Mac.
- The game already interpolates hulls between ticks (`local-look.js` `present`), so drawing from a snapshot is native to it.
- Risk: everything that reads three.js objects during simulation (hit tests on bones: `capsulesOf`, `freshMatrices`). Those need the bone data in the simulation's own form.

### 2. Soldiers as GPU-instanced, GPU-animated crowds
- Replace the per-bot three.js rigs (215 nodes, skinned meshes, `bot-merge.js`, `rest-batch.js`, LOD layers, merge atlases) for everyone past close range.
- Bake every animation clip into a texture of bone matrices per frame.
- Draw all soldiers of a kit in **one instanced draw**. Each instance carries position, rotation, clip, time and tint. The vertex shader skins from the animation texture.
- CPU cost per bot becomes writing about 8 floats. That is the standard crowd technique, and modern shooters with many soldiers do this.
- It removes, at once:
  - bots drawn (2.8 ms) and most of the bodies' 3 ms;
  - the merge build spikes;
  - the corpse batching spikes (a corpse is just an instance on its last frame);
  - all of `bot-merge` / `rest-batch` / `detailLod`.
- Keep the full rig only for the 3-6 nearest men, and hit tests stay on the simulation's capsules.

### 3. The static level drawn without the scene graph
- The level never moves, yet three.js walks about 4,800 nodes, tests frustums and updates matrices every frame for it.
- On WebGPU: **render bundles**. Record the level's draws once and replay them each frame for almost no CPU. three r169 doesn't use them, so this is a small custom pass for the level, beside three.js.
- Or `BatchedMesh` / multi-draw with one draw per material group and GPU culling.
- On WebGL: the same grouping into a few big batches per 64 m cell, culled per cell rather than per object (`static-batch.js` already groups; the step is to take the members out of the scene graph entirely).
- This is the one place where WebGPU can be **much faster** than WebGL, not just equal.

### 4. A post chain of 2-3 passes instead of 22
- Each full-screen pass is a `render()` call with its JS overhead: 2.3 ms in total.
- Fold fog, height fog, volumetric fog, eye adaptation and colour grading into one combined shader (one compute pass on WebGPU), and keep bloom's down/up chain separate.
- Same picture, a tenth of the calls.

### 5. Simulation at a fixed 30 Hz, interpolated
- BF1942 ran its network and simulation tick at about 30 Hz.
- Run bot bodies, AI and world physics at 30 Hz, on alternate halves of frames or in the worker (item 1), and interpolate what is drawn.
- That halves the simulation's average cost at 60 fps. It also makes the cost even: no "tick frame" heavier than the "other frame".

### 6. Shadows that cost the same every frame
- The sun shadow redraws every other frame at full cost, so every other frame is 2.6 ms heavier. That alone tips frames over 16.7 ms.
- Use static casters baked once into the shadow map (the level doesn't move), with only dynamic casters (men, vehicles) drawn into it each frame, at a fraction of the cost.

## Order and expected gain (to be proven)

| Step | Expected main-thread saving | Risk |
|---|---|---|
| 0. Check the 30 cap on the owner's machine | possibly all of it | none |
| 4. Post chain folded | about 2 ms | low: look must match pixel for pixel |
| 6. Static shadow + dynamic casters | about 1.5-2.5 ms, and even frames | medium |
| 2. Instanced GPU crowds | about 4-5 ms, and the bot spikes gone | high: big change, needs care with kits and gore |
| 3. Level without the scene graph (render bundles) | about 3-4 ms | medium |
| 1. Render/sim on two threads | frame = max instead of sum | high: touches everything |
| 5. 30 Hz simulation | about half of sim (2.5 ms) | medium |

The target is a main-thread p99 under about 14 ms on the owner's machine, not the median: every frame over 16.7 ms costs a whole refresh at 60 Hz.

## What not to spend the next session on
- More micro-cuts in three.js internals (patches #16-#18 took weeks of tokens for a few ms).
- Fewer bots, lower detail or lower resolution as the fix. The owner wants the same look.
- Trusting headless numbers alone: confirm on the owner's machine.

## Tools
- `node tools/bf1942-models/bench_63.mjs --runs 1 --warm 20 --secs 15 --params "renderer=webgl"`
  - `--ab`: each part switched off and on inside one fight, including `part: shadows | effects | botsHidden | botAi`;
  - `--phases`: the phase run;
  - `--profile --cpuprofile <file>`.
- `?benchtrace` in `--params`: the per-frame trace, and every timed part of frames over 18 ms (bench.js).
- Fixed this session: lag spikes from `bot-merge.js` (a pixel read-back, then WebGPU shader builds per bone count). Remaining spikes: first-time shader builds on WebGPU, and corpse batching (webgpu-renderer/README.md, round 4).
