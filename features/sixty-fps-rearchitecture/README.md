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

## Why the bench says 55-60 and play says 30 (2026-12-22, Gavutu)

**The benches measured the easy first minute.** The cost of a frame grows through a match. Gavutu day, 63 bots, a spawned player kept in the fight (`--play`), full-screen Retina, M1 Max, three separate matches:

| minute of the match | fps | JS a frame |
|---|---|---|
| first 30 s | 54-59 | 15-17 ms |
| 2 | 44-49 | 19-21 ms |
| 3-5 | 32-46 | 20-27 ms |

Ruled out as the cause: resolution (half the pixel ratio changed the frame by under 0.3 ms), vsync, sound, Brave against Chrome (headless), a visible window, bot skill, a stale site, thermal throttling (no warning, and a fixed calculation timed every 10 s stayed flat). Two benches at once cost about 8 fps, not 25.

It is more work, not a slower machine: the parts that do the same thing every frame stay flat (HUD, cameras, `afterSim`), the parts that follow the fight grow. Means a frame, first 40 s against the last 50 s of one five-minute match:

| part | early | late |
|---|---|---|
| draw | 8.4 | 10.9 |
| world step (`w:players`, the men's own ticks, is 1.3 -> 2.4 of it) | 1.9 | 3.5 |
| bot visuals | 1.35 | 2.2 |
| present | 1.5 | 2.2 |
| AI on the page | 0.8 | 1.3 |

Men in vehicles fell from 31 to 11 meanwhile: more men on foot, each a walking body, an animated rig and a draw, is the likely driver (not proven).

**So judge a change on minutes 2-5, not the first**: `bench_63.mjs --play --size 1728x1000 --dpr 2 --secs 240`, or a pair switched inside one late fight. Separate matches differ by up to 10 fps at the same minute.

### What is left with nothing on screen

Switched off in a fight of 17.5-21 ms a frame, three tries each:

| off | saves |
|---|---|
| the whole scene | 7-8 ms (about 11 ms stays) |
| sun shadow redraw | 0.6-1.2 ms |
| soldiers | 0-4 ms, not resolved by three tries |
| effects | 0.3-2.4 ms, not resolved |
| half the pixel ratio, grass | nothing measurable |

Of about 36,000 scene objects late in the match, 14,300 are the soldiers' (about 225 a man). A man past 7-15 m is one draw, but with every part's full geometry and his full skeleton (`bot-merge.js`).

### The budget at 60

The world and the AI tick at 30 Hz, so their share of a frame falls as fps rises. The late column at 60 fps is about 20.7 ms; a frame has about 15 to spend, and p90 is about 5 ms over the median. Estimates, not measurements:

| build | a late frame | fits? |
|---|---|---|
| lower graphics settings | ~19-20 ms | no |
| crowd soldiers alone (item 2) | ~16-18 ms | no |
| world step in a worker alone | ~18 ms | no |
| both of those | ~13-15 ms | the median, barely |
| drawing on its own thread (item 1) | ~12 ms drawing beside ~9 ms game | yes; the largest and riskiest job |

- Order: crowd soldiers first. It helps alone, and it takes 14,000 objects out of what a drawing thread would have to mirror.
- Crowd soldiers need hit capsules without the drawn rig: `capsulesOf` (bot-visuals.js) reads the bones, so a far man without them could not be shot.
- `features/perf-2026-12-22` put a simulation thread at 2 ms at best, from a world step of 2.2 ms. Late in a match it is 3.5-5.
- Shared memory between threads needs cross-origin isolation headers, which neither the site nor the local server sends today.

Seen on the way, not looked into: the page error `Bindings._update: binding should be available: NodeSampledTexture false CanvasTexture`, twice in a five-minute match.

## Crowd soldiers built: 1.1 ms (2026-12-22)

Item 2 is in ([crowd-soldiers](../crowd-soldiers/README.md)). It takes a late frame from 20.3 to 19.2 ms (1.08 ±0.22), not the 3-5 ms the budget table above assumed. So that table's "both of those" row no longer reaches 60: with the measured saving it is about 16-17 ms. Drawing on its own thread (item 1) is the one build left whose estimate fits.

## Drawing thread prototyped: a third off a late frame (2026-12-22)

Item 1 has a working prototype ([drawing-thread](../drawing-thread/README.md)). Inside one late fight the page went from 48 to about 70 fps uncapped, with the worker held to about today's drawing cost. p90 is still over 16.7 ms. The graphics card is busy about 10 ms a frame with the full picture, so it has room. **Built, and on a real screen it gained nothing worth having (2026-12-22): 45 fps against 44-49.** Only the calls to the card moved; three.js still runs on the page's thread. Resolution matters in an empty level (90 to 114 fps at half), not in a 63-bot fight. **Moving three.js itself into the worker was tried on real pictures before building it: 6-8 % more than the `drawthread=1` build, 14-24 % at best, p90 no better, so not built.** three's calls are about 7 of 19 ms; the game's own work on the page is the other 12. The measurements are in that README.

## Fewer milliseconds on the page itself (2026-12-22)

Pass mark, written before building: the whole bundle is worth shipping as "faster" only at 4 ms a frame or 25 % more frames against the normal game, on a real screen, late in 63-bot fights, day and night. Under that the smaller number is reported as it is.

**Result: 6 fps by day, 5 by night, under the mark.** Three changes, on without a switch in the link:

- **The kept lists and what comes with them, without the drawing thread** (`vendor/three.webgpu.js` patches #35, #36; `?flat=0` off). They were built for [drawing-thread](../drawing-thread/README.md) and only came on with it. Off in a replay, where they have not been tried. The model browser and the kits page load the same file and get them too: checked with `?flatcheck=1`, no differences.
- **One shadow for a moving vehicle's wheels** (`vehicle-detail.js` `wheelShadow`; `?wheelshadow=0` off). Two Shermans near the player were 79 of a frame's 634 draws, each wheel's pictures drawn alone in the sun's pass. Not timed by itself.
- **Falling bodies ask for the ground less** (`ragdoll.js`, [ragdoll-deaths](../ragdoll-deaths/README.md)). Not in the numbers below.

The first change switched on and off inside the same late fight, 14 places a fight and four stretches a place, visible window, 63 bots; "off" stops most of the lists' upkeep as well:

| Fights | Off | On | Saved a frame |
|---|---|---|---|
| Day, 5 | 47.7 fps (43-53) | 54.0 fps (49-60) | 2.1-2.8 ms |
| Night, 6 | 53.3 fps (43-63) | 58.0 fps (43-75) | 1.5-2.5 ms in four, nothing in two |

p90 stays over 16.7 ms in ten of the eleven. The two night fights with no gain read 83-93 % busy on the graphics card, but a fight at 79-91 % still gained 1.5 ms. One of them, the same start (seed 32) run three times, gave -0.05, 0.2 and 2.07 ms, so the scene itself is an unlikely cause; other programs on the Mac are likelier, not proven. In one the drawing took 1.9 ms less and the frame no less. The card's own passes were 6.6 ms a picture by night and 7.9 by day.

**Match against match says nothing here.** The same map and settings gave 41 to 57 fps in ten matches, lists on or off. That spread hid this gain in the drawing thread's single matches, and may have hidden others. Only a switch flipped inside one fight tells.

What makes a slow moment (120 rounds, heaviest fifth against calmest third, 27 against 18 ms): simulation +4.9 ms, half of it the world's step, which comes round more often a frame the slower the game is; drawing +2.1; no single thing.

Sized and left alone: pictures in texture arrays (78 of 117 static merges on screen differ by picture alone; about 0.5 ms), leaving parked ships out of the matrix walk (about 0.3 ms), collision (0.9 ms in all), memory clean-up (0.6 % of the time).

