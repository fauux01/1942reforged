# Bot performance plan (next 5-hour session)

The owner, 2026-11-19: a request to plan a full bot optimisation, considering a WebAssembly rewrite, with a clear frame-rate gain as the goal of the next five-hour session.

## Where we stand (measured 2026-11-19, the owner's M1 Max, Brave, 60 Hz screen, live site)

| Anzio | CPU per frame | fps |
|---|---:|---|
| no bots | ~6 ms | 60 (after the pacer fix, `features/playtest-diagnostics`) |
| 64 bots, near-original AI (`?doctrine=sai&brain=0`) | 15.1 ms | 43.5 avg (flips 30/60) |
| 64 bots, default (commander, fireteams, tactical brain) | 18-23 ms | steady 30 |

- **Resolution barely matters** (6400 x 3600 vs 2574 x 1976 with 64 bots), so this is the CPU.
- **On a 60 Hz screen the pacer can only hold 60 (16.7 ms) or 30.** A steady 60 needs the CPU at about **13 ms p75** or less.
- **Older split** of a 64-bot Berlin fight (`features/bot-fight-performance`, `?perf=1`): draw 17.5 ms, sim 12.2 (AI 5.8), bodies 3.2, about 2,570 draw calls, of which about 1,100 were soldiers (view plus shadow).

## Goal

- **The main goal:** 64 bots on Anzio and Berlin hold a steady 60 fps on the M1 Max (CPU p75 at or under 13 ms), on the default doctrine, without the bots behaving worse.
- **Stretch:** 100 bots at or above 45 fps.

## Decision on WebAssembly: no rewrite

- **Not a rewrite.** The codebase is about 19,000 lines of bot code (32 files) plus the world, physics and render code, all JavaScript. A port would take the whole session and more for an uncertain 1.5-3x on maths-heavy parts only.
- **It would not help most of the cost.** Skeletons, draw submission and the WebGL calls stay on the JS side either way.
- **No toolchain here:** no cargo, rustc, wasm-pack, emcc or asc on this Mac.
- **When it would earn a place:** only if Phase 0's profile shows one pure-maths function above about 2 ms a frame that JS tuning cannot fix (candidates: `nav-search.js` A*, `world-collider.js` `cast` terrain march and statics DDA). AssemblyScript (`npm i -D assemblyscript`) is the lightest path, for one module only.

## Phases, in order, each with a stop point

### Phase 0: measure (45 min)

1. **AI and sim alone, headless:** `sim/run.mjs` already runs whole matches with no renderer and a fixed seed (`sim/rng.mjs`). It imports `viewer/`; point it at `viewer-4x` the way `server/three-hook.mjs` does with `SIM_TREE`, or add a `--tree` option. Profile `node --cpu-prof sim/run.mjs --map anzio --maps viewer-4x/maps/mods/xpack1 --models viewer-4x/models --bots 32 --time 120 --seed 1` (32 a side is 64 bots). Run it with the default doctrine and with the near-original one, and record ms per tick by module.
2. **The full frame, in the page:** Anzio, `?shots&perf=1&botCount=64&diag=1`. Step frames with `__renderOnce(1688,1068,1/60)`, read `__perfFrames` (phases `p:input`, `p:cameras`, `p:present`, `p:drawAll`, `p:warm`, `p:hud`) and `__renderer.info.render.calls`, with the view at a fixed spot (`__teleport`).
3. **Write it down:** a short baseline table in this README. That is the benchmark, and every later change is measured against it with the same command.
4. If the benchmark session card from 2026-11-19 is started instead, it covers this phase.

**Stop point:** the top five costs by ms are known. Pick the next phase by the biggest one.

### Phase 1: quick wins, measured one by one (about 1.5 h)

- **Soldiers in the shadow map:** a live bot past about 40-60 m casts no shadow (corpses already stop at 45 m, `CORPSE_SHADOW_RANGE`). This halves soldier draw calls at range.
- **Skeletons at range:** pose far bots' bones every 2nd or 3rd frame (or at the 30 Hz tick), and skip bots out of view and out of the shadow camera.
- **Merge range:** `BOT_MERGE.range` (15 m) could drop to 10 m, since merged bots cost one call. Check the look.
- **Think rates:** perception and line of sight at about 10 Hz, tactical plan and cover search at about 5 Hz, staggered across bots so the cost spreads evenly over ticks. Keep the decisions the same.
- **Hot loops:** no allocation in `bot-sense`, `bot-route` or `nav-search` (typed arrays and a binary heap for the open list), and a spatial grid so a bot only tests nearby enemies.
- **The additions:** cost each one with its own switch (`doctrine=fireteam` vs `commander`, `brain=0`). The default costs 3-8 ms more than the near-original AI. Keep only what pays for itself on a scorecard: time stuck per bot, flags taken, kills and deaths per minute, from `sim/` traces. Bridge sticking goes on that scorecard.

**Stop point:** CPU p75 at or under 13 ms at 64 bots means a steady 60, and the work is published. If not, go to Phase 2.

### Phase 2: the simulation on another core (about 2 h, the big step)

- **The idea:** a single-player match becomes a room hosted in a Web Worker. The worker runs the room code (`server/room*.mjs`, the referee, the world step) and the page is a client, reusing `netcode-client.js`, `net-room.js` and their prediction and interpolation, over a `MessagePort` instead of a WebSocket. The main thread is left with input, prediction, animation and drawing. Single-player and multiplayer would then share one path.
- **First 20 minutes, feasibility:**
  - Node-only imports sit in `server/glb-tree.mjs`, `level-table.mjs`, `level-load.mjs`, `level-descriptor.mjs`, `server.mjs` and `three-hook.mjs` (fs, http, zlib, child_process). The level loading needs a fetch-based twin, and the WebSocket server needs a MessagePort transport.
  - `three` in the worker comes from `vendor/three.module.js` through an import map, or a direct path.
- **Stop point:** if the room cannot load a level in a worker inside the first hour, park it and go back to Phase 1's list.

### Phase 3: only if a single function remains

WebAssembly for one hot function (see the decision above).

## Guard rails

- After every change:
  - `./scripts/verify.sh --skip-e2e` from `ww2-game/bfstats`;
  - a behaviour check with the same seed in `sim/` (tickets and captures within noise);
  - a muted, brief in-page test.
- Publish to 1942reforged.com only on the owner's go-ahead (`tools/bf1942-models/deploy`: `npm run build`, then `npm run deploy`). Nothing committed or pushed.
- Bot rules stay generic, never per map.

## Round 1 results (2026-11-19)

### Measured first

**The AI, headless.** `sim/run.mjs --viewer viewer-4x` (the runner already takes the tree; `--sense-every N` added for comparisons), Anzio, 32 a side, 120 game seconds, `--cpu-prof`. The default doctrine (commander) cost 14.1 ms a 30 Hz tick in a fight, the near-original (`sai`) about 7 ms in the opening. Self time:
- `static-index.js` 17.6 %, its `cast` 10.6 %. Callers: `bot-sense.js` `lineClear` under `_retestHull` 6.4 %, `_rays` 5.4 %, `bot.js` `_lineClear` 1.8 %.
- three.js 9.1 %. `bot-units.js` `computeUnitInfo`'s `Box3.setFromObject` 4.1 %, and the hulls' `applyTransform` 2 %.
- `nav-search.js` 7.2 % (`findLocalPath` under `extendRoute` 4.6 %).
- `bot-route.js` `bodyClear` look-ahead sweeps 3.5 %.

**The frame, in the page.** Anzio, 64 bots, `?shots`, 1688 x 1068 CSS at dpr 2, frames stepped with `__renderOnce` and synced with a 1-pixel `readPixels`, in a hidden pane, so absolute times run high:
- The main scene is drawn once a frame; the other perspective renders are one late effect and the sights' focus blur.
- A frame drew about 575 calls in the main pass: about 410 static scenery, 77 bots (51 near parts and 26 merged), 26 vehicles, 23 terrain, 27 trees.
- The sun's shadow map added about 460 calls, every frame.

### Changes

1. **Sensing paced** (`bot-perception.js` `SENSE_PACING.every = 2`, `bot.js`). A bot senses every second tick, staggered by its number, with the time since its last pass. `?senseevery=1` on map.html restores the old rate.
2. **Hull box kept for 0.5 s** (`bot-units.js` `computeUnitInfo`, `EXTENTS_FOR_S`). It only sizes a target.
3. **The sun's shadow map every second frame** (`gfx-lab.js` `GFX.shadowEvery = 2`, `?gfxshadowevery=1` for the old rate). A skipped frame keeps the square and the lookup matrix the map was drawn with, and a camera jump of 20 m or more redraws at once. Three's per-light `needsUpdate` replaces `autoUpdate`, so the map is drawn at most once a frame.

### Results

**Headless AI**, the same 4 seeds (4-7), 4 runs in parallel: 57.2 / 63.7 / 60.6 / 61.6 s at the old sensing rate, against 43.7 / 49.1 / 45.1 / 47.2 s paced. That is about 24 % less simulation time.
- Captures stayed the same or better: 5 against 4 in total.
- Kills: 82 against 89 over seeds 4-7, and 153 against 175 over seeds 1-7. Each seed's own spread is up to 3x, so no change in the fights can be told from the noise.

**In the page**, 64 bots, twice each:

| | p50 frame | p75 frame | draw calls |
|---|---:|---:|---:|
| old (`gfxshadowevery=1&senseevery=1`) | 34.1, 34.8 ms | 39.6, 38.2 ms | 1,282, 1,199 |
| new | 26.5, 24.9 ms | 30.4, 27.8 ms | 789, 811 |

That is about 25 % less frame time and 35 % fewer draw calls. Draw calls cost CPU in every browser, more in Direct3D on Windows than in Metal, so the second half helps there too.

**Not checked by eye:** the shadow cadence. A moving shadow trails by one frame at most.

### Next (round 2)

- **Static scenery** is now the largest draw-call group (about 410 in the main pass, and most of the shadow pass). Merging statics that share a material (three's `BatchedMesh`, or a merge by material per cell at load) would cut it the most, on every platform.
- **The simulation in a Worker** (Phase 2 above) for the remaining AI cost.
- **Pathfinding:** `nav-search.js`'s open list and `findLocalPath`.

## Round 2 (2026-11-19): the owner saw no change

After round 1 the owner's Brave on Anzio with 64 bots still read about 18 ms CPU a frame, paced 30. The 60 Hz screen's 60 fps needs under about 16.7 ms.

**Split with `?perf=1`** (64 bots, `__perfFrames`, 200 frames): draw 7.4 ms (p75 8.1), sim 5.2 (with AI on alternate frames, 2.2 average, 4.1 p75), bodies 1.8, present 1.1.

**What the draw phase spent.** The JS Self-Profiling API showed `updateMatrixWorld` and its helpers at about 15 % of the frame. Counting `Object3D.updateMatrix`: 15,810 calls a frame, from 17,311 scene nodes.
- About 9,000 were the hulls the bots drive. Each was recomputed whole by `local-look.js` `restoreTickPose`, by `applyVehicleInterp`, and again by the renderer's walk, and its `applyTransform` adds one more on tick frames.
- About 6,500 were the bots' bones and parts.
- The renderer's walk ran three times a frame: the world's pass, the late effects' pass (`hideLateFx`) and the cockpit glass's pass, each over the whole scene.

**Changes:**
- `local-look.js` `applyVehicleInterp`: a hull it has just updated whole is skipped by the renderer's non-forced walk that frame (`skipRendererWalk`, a per-frame stamp; the wrapper is reinstalled when the statics' freeze or thaw replaces the method). The drawn result is the same.
- `map.html`: the late effects' and the cockpit glass's passes render with `scene.matrixWorldAutoUpdate = false`, because the world's pass already walked the graph that frame.

**Result** (same battle, 200 frames, averages, p75 in brackets):

| | before | after |
|---|---:|---:|
| `updateMatrix` calls a frame | 15,810 | 6,969 |
| draw | 7.4 ms (8.1) | 5.75 ms (6.3) |
| sim | 5.2 (5.9) | 5.0 (6.0) |
| bodies | 1.8 | 1.5 |

A frame here now sums to about 13.7 ms against about 16.3. Not yet measured on the owner's machine.

## Round 3 (2026-11-19): the skeletons

The owner after round 2: 45 fps average (was a steady 30), the pacer flipping 30/60, with the CPU at 17.5-18 ms.

**What a 64-bot frame's ~6,100 bot matrix updates were** (counted on `Object3D.updateMatrix`): bones 3,036, other nodes 1,729 (the weapon's, the kit's and the helpers' groups), shown meshes 782, and about 590 in hidden branches.

**Change:** a man drawn merged (bot-merge.js, past 15 m) is drawn off his bones alone, his parts off the camera's layer. So his rig's matrix pass (`bot-visuals.js` `lodMatrices`) now updates only the bones and the nodes that carry them (`boneTreeOf`, parents first, `updateBoneTree`). It leaves the rest stale for `freshMatrices`, which `capsulesOf` already calls before a hit test. The muzzle clones and flashes read the weapon node with `updateWorldMatrix(true, false)`, which refreshes its ancestors, so nothing is drawn from a stale part.

**Result:** 6,969 matrix updates a frame down to 5,841, with 20 merged bots in that run (27 before). Small, about 0.3 ms.

**Where the frame stands:**
- Tick frames are the heavier kind: draw 6.2, sim p75 8.2, bodies 1.4, about 16 ms.
- AI frames are about 12-13 ms.
- The next levers: the static scenery's draw calls (about 410 a frame) and the world tick (soldier and hull physics).

## Round 4 (2026-11-19): the scenery's draws

**What the static draws were** (Anzio, 64 bots, spawned in the town, counted on `renderBufferDirect` by pass):
- The sun's shadow pass drew every static caster one by one: about 250 draws on each shadow frame (`GFX.shadowEvery` 2, so every other frame).
- In the main pass, most unmerged scenery is house pieces that each have a texture of their own. Their only match is the same piece on another copy of the house, and with 96 m cells the copies seldom shared a cell.
- Materials with more than one user were left out (a trench's, shared x12).

**Changes** (`static-batch.js`):
- **Shadow merge.** The shadow pass draws depth only, so every solid static caster in a cell is now one position-only mesh on the shadow-only layer, whatever its material. The members and the colour merges stop casting by themselves (`userData.shadowMerged`, read by `gfx-lab.js` `casts`). Alpha-cut cards still cast one by one, since their holes are in the texture. A piece that is hidden or knocked down leaves the merge. A piece given a new material (a damage state) casts by itself again. `?shadowmerge=0` turns it off.
- **Shared materials** are merged like any other. The meshes sharing one also share its shade.
- **Cells** are 384 m instead of 96 m: 33 fewer main-pass draws in a frame.
- **A guard:** a node with the interpolation's walk wrapper (`local-look.js` `skipRendererWalk`) no longer counts as frozen. A merge rebuilt after the bots' hulls start moving had taken 292 hull parts in as scenery. A fresh load builds before that, so the live site was not affected.
- The test is `tests/test_static_batch.py`.

**Result** (draws a frame, same spawn):

| | before | after |
|---|---:|---:|
| non-shadow frame | 498 | 455 |
| shadow frame | 730 | 599 |
| static shadow casters | ~250 | 5 merges |

A pixel diff with the shadow merge on and off showed 168 pixels changed, fewer than two runs with it off differ by (13,928, from the bots moving).

**What it did not buy:** the draw phase's CPU time moved only about 0.2-0.4 ms in the test pane. Profiling the renderer's share of a frame (about 6 ms here):
- `renderObjects` about 3 ms, half of it in `setProgram`'s per-draw uniform upload.
- `projectObject`, the renderer's walk over about 4,150 visible nodes, about 1.9 ms.
- The shadow pass about 1.1 ms.
- Leaving the merged pieces out of the walk saved nothing measurable (only 586 nodes).

**The next levers:**
- The 64 bots' tick (`bot-referee`, `bot.js` `tick`): about 14 % of the frame.
- `updateBotVisuals`: about 9 %.
- The hulls: about 100 draws a frame.

## Round 5 (2026-11-19): the frame's small costs and its garbage

A 64-bot Anzio frame profiled whole (JS Self-Profiling, 15 s). The steady-state costs fixed here, each a few percent of the frame:
- **Ambient and area sound volumes** were set every frame (`page-audio.js`). Three's `setVolume` schedules a ramp on the audio thread on every call: 2.5 % of the frame, muted or not. `holdVolume` skips a value the gain already heads for.
- **The warm-up trickle's scene walk** (`warm-trickle.js`, every 45 frames) read every key of every material for textures: about 7 ms in that one frame, a dropped frame three times every two seconds at 60 fps. It now keeps each material's texture keys and reads a material whole every 8th walk.
- **The stretched-corpse check** (`bot-visuals.js` `corpseStretched`, four times a second a body) walked each bone's parents up to date. It reads the bones' world matrices as the last draw left them.
- **A merged hull's change check** (`vehicle-detail.js` `stale`, every frame) asked each part's ancestors whether they are shown, and walked the live tree. It now keeps each node's answer for the pass, and reads the nodes kept at the merge plus their child counts.
- **Seated bodies** (`seat-body.js` `step`) ran a third whole-rig matrix pass for the spine's position after the arm pass had already brought every bone up to date.

**The garbage.** The page allocated about 1.4 MB a frame (86 MB/s), with a collection about every 20 frames and the spikes that go with them. Node's sampling heap profiler, with collected objects included (`HeapProfiler.startSampling`), on the headless 64-bot Anzio match showed where:

| | before | after |
|---|---:|---:|
| `#sweepTriangle` + `#sweepBorder` (collider) | 16.5 % | 8.5 % |
| `avoidBodies` + `predictObstacles` (bot routing) | 18.8 % | 14.0 % |
| `sense` (bot-sense) | 6.9 % | 5.1 % |
| total over the match | 25.3 GB | 19.3 GB |

- **The collider's sphere sweep** made four closures a triangle test, so every call allocated their context. The face test (`overFaceAt`) is a plain function now, and the border's corners and edges are methods sharing the call's sphere through fields.
- **The avoid list:** each soldier's circle is built once a tick and shared by every bot (`SOLDIER_TICK`, as `HULL_TICK` does for hulls). The list goes into reused arrays, and a body certainly out of reach is left before the exact test's arrays and `Math.hypot`.
- **Sensing:** the position of every player for every bot every pass goes into a scratch array (`playerPositionInto`). A player certainly past the band is left before `Math.hypot`. `lineClear` reads its skipped owners in place, where it built two lists a cast.

Every one of these keeps the arithmetic exactly: the "certainly out" tests have a margin far over rounding and fall through to the exact test. The seeded 64-bot match (`sim/run.mjs`, seed 3, 60 s) wrote a byte-identical trace (235,193 lines) before and after. It ran in 31.7 s against 34.9 s.

**Tried and left out:**
- A per-triangle box for the collider's ray reject: 4 % faster on a dense synthetic town. V8 already does well with the three-way `Math.min`/`max`, so it was not worth 6 floats a triangle.
- Stopping the bots' idle animation actions: every bot plays its whole clip set at weight 0, about 6,000 actions a frame, but stopping them saved 0.1 ms of the mixers' 0.8 ms.
- The hulls' twice-a-frame matrix pass (`local-look.js`): 12 of the 14 interpolated hulls really move.
- The parked-hull merges' 6 % of a profile: a one-off while the level's hulls come to rest after the start.

## Round 6 (2026-11-19): the two frames between ticks

The owner after round 5, on the live site: the frame rate rose and fell constantly and almost never held 60; testers on gaming PCs also struggled to pass 30.

**Why it flips.** On a 60 Hz screen the pacer (`frame-pacing.js`) holds 60 or 30, nothing between, by the 75th percentile of the frames' cost. Every 5 s a held 30 tries 60 for 1.2 s and falls back when it does not fit: the rise and drop the owner sees. Below that, it is the cost of the frames themselves.

**What the frames were.** At 60 fps the world ticks on every other frame, and the AI pass was deferred to the frame between ticks. Measured in the test pane (Anzio, 64 bots, 1688 x 1068 at dpr 2, `__renderOnce` at 1/60 s), per kind of frame:

| | whole frame | sim (with AI) | AI | bodies | draw |
|---|---:|---:|---:|---:|---:|
| the frame between ticks | ~18.3 ms | 9.4 | 5.2 | 2.1 | 7.4 |
| the tick frame | ~12.3 ms | 3.6 | 0 | 1.9 | 7.3 |

The pair fitted two 60 fps frames between them, but the AI frame alone did not, and the 75th percentile is the AI frame: so the pacer held 30. The sun's shadow map (every second frame, `frame % 2`) locked onto one kind for good, half the time the heavier.

**Changes:**
1. **The AI pass split over the two frames** (`bot-referee.js` `passBegin`, `passBots(share, budgetMs)`, `passEnd`; `map.html` `simulate`, `aiSplitShare`, `aiSplitBudget`). The tick frame thinks for a share of the bots right after its step; the next frame for the rest before its own step. Every bot still thinks once between two ticks, on the tick it read, so nothing a bot decides changes. The share evens the two out (`tick + s*ai = other + (1-s)*ai`, from running means of each kind's cost without AI), and each part's time budget is what its own frame has left of 16.7 ms. `referee.tick` runs the three parts at once: the headless runner and a 30 fps display, unchanged. `?aisplit=0` keeps the old deferral (`__aiSplit(on)` under `?shots`).
2. **The sun's shadow on the lighter kind of frame** (`gfx-lab.js`, `page.lightFrame` from `frameBalance`), and never more than `shadowEvery` frames apart. With no frames between ticks (30 fps) it keeps the plain count.
3. **Live bots cast no sun shadow past 50 m** (`bot-visuals.js` `BOT_SHADOW_RANGE`, `bot-merge.js` `setCasts`), as corpses already did past 45 m. They cast out to the edge of the sun's 120 m square, each part a skinned draw with its skeleton uploaded. Re-asserted every 30th frame per man, since the lighting pass flags a new mesh to cast a second after it appears. `?botshadow=` sets the range (0 keeps every man casting).
4. **Hulls that would not visibly move between ticks are held at the tick's pose** (`local-look.js` `hullHoldsStill`): a step under 0.0015 rad of the view at the hull's distance (about 1.5 px), never the player's own hull, never one with a correction blending. Its pose is written when a tick moves it and its matrices worked out then, where the in-between drawing cost two whole matrix passes over the hull every frame (that pass and `restoreTickPose`). A fast plane far off still jumps visibly and keeps the in-between drawing. `?hullstill=0` draws every hull between ticks.
5. **`?sbcell=`** sets the static merge cell (round 4's 384 m), for the A/B the handoff asked for.

**Checked:**
- **The bots' behaviour:** the seeded headless match (`sim/run.mjs`, Anzio, 64 bots, seed 3, 60 s, commander doctrine) wrote a byte-identical trace (235,193 lines) before and after the split, and again after the budget change.
- **Where the frame goes** (JS Self-Profiling, 400 samples over 300 frames, shares, since the pane's throttling moved absolute times by 10x between runs): three.js 46 % of the frame. Of it the main pass (`draw3d`) 22 %, the lighting lab (shadow pass) 7 %, the hulls' matrix passes (`local-look.js` wrapper) 5 %. The AI's own modules under 20 % together.
- **Draws:** the shadow pass's bot draws about 102 to about 33 a shadow frame, the shadow pass about 290 to about 180 (different moments of the same battle). Matrix updates a frame 8,526 to 7,724 with four hulls moving (`?hullstill=0` against the new default).
- **The split's balance** in the pane: inconclusive. Its throttling changes between and within runs by more than the effect; one clean pair of blocks showed the heavier frame of each pair at 1.3x the lighter against 1.7x without the split, and the next round showed both near 1.2-1.3. It is the owner's screen that settles it (links below).

**Not checked:** any of it by eye on the owner's machine (shadow pop at 50 m, distant hulls at 30 Hz), and Windows.

**For the owner's A/B** (localhost, `?diag=1` for the panel; same spot and stance each time): the default; `&aisplit=0`; `&botshadow=0`; `&hullstill=0`; all three old at once; `&pace=0` (no pacing, to see the raw rate); `&sbcell=96`.

## Round 7 (2026-11-19): measuring on the player's machine

The owner after round 6: little or no gain, a laggy start, a short spell at 40 to 50 fps, then 30 after a minute, and the same 30 at 2574x1976 and at 6400x3600 fullscreen. Their two readouts: at 2574x1976, CPU 18.2 ms and GPU 17.7 ms; at 6400x3600, CPU 22.9 ms and GPU 33.2 ms. Both over the 16.7 ms a 60 fps frame has, at either size; the pacer shows 30 for anything between 17 and 33 ms, which is why fullscreen looked no worse.

**What the test pane cannot settle.** Its throttling moved frame times 10x between runs again (230 ms frames), and on this Mac the WebGL timer query does not time one pass on its own (per-pass queries in one frame came back as a running total). Only the player's own browser can say what each part costs. Hence the benchmark below.

**Counts over a five-minute match** (pane, Anzio, 64 bots; counts, not times, so the throttling does not matter): scene objects held at 16-17.5k, draw calls 600-950, triangles 450-725k, heap 400-760 MB swinging with the collector. Nothing piles up. Geometries uploaded went 400 to 870 and textures 524 to 740 as new things came into view, then levelled. The frame draws the world once (about 400 draws), the sun's shadow every second frame (about 375 draws), the arms (8) and about 20 full-screen passes (light shafts, occlusion, fog, the bloom chain, the eye's adaptation, the grade); no second draw of the world.

**Fixed: a shader compile on every blast.** `shock-waves.js` made two new `ShaderMaterial`s per blast and disposed them after; when the last went, three.js released the compiled program, and the next blast compiled and linked both again. Measured 43 program links in 50 s of a busy match, about 2.4 ms each on this Mac and far more on Windows' shader compiler: a hitch per blast. The materials are now kept and reused (at most `SHOCK_WAVES.max` of each). After it, no program was created in 40 s of the same busy phase. The rocket trails' two programs that turned up are first-use compiles; `smoke-ribbon.js` already pools.

**Added: the diagnostics panel reads more, and benchmarks** (`?diag=1`):
- a line of the frame's parts (running means): the world's step, the bots' AI and bodies within it, the presentation, the draw. The per-part timings (`map.html` `PERF_ON`) now run under `?diag=1` too, not only `?perf=1`;
- a line of draws, triangles, scene objects and heap;
- in Copy report, `parts`, `world` and `history`: one row every 30 s (fps, CPU, GPU, pacing, the counts), the last half hour, so a rate that falls after a while shows what moved with it;
- **Run benchmark** (`bench.js`): the frame cap lifted (`frame-pacing.js` `suspend`), then 6.5 s per phase: everything on; the sun's shadow not redrawn; no post effects; half resolution; the bots not drawn; the bots' AI off; all of those off; everything on again. Per phase the frame rate the screen got, the JavaScript's time per frame (median, 90th percentile, worst), its parts and the hitches over 40 ms. Everything is put back after (checked in the pane: pixel ratio, bot visibility, effects, shadow cadence, AI, pacing).

**The pane's run of it** (driven by hand, so its rates mean nothing; the relative times do): JS per frame 16.4 ms everything on, 13.6 with the AI off (the AI's 5.5 ms the biggest single part), 14.2 without the shadow redraw, 14.2 without the post effects, 9.6 with all of them off.

**Next:** the owner's benchmark on the M1 Max, and a tester's on Windows, decide where round 8 goes.

### Round 7, the owner's benchmark (M1 Max, Brave, 120 Hz, 3076x2076)

| phase | fps uncapped | JS ms median (p90/max) | sim | ai | bodies | draw |
|---|---:|---:|---:|---:|---:|---:|
| everything on | 47.6 | 18.8 (27.3/54.6) | 8.1 | 3.1 | 2.2 | 8.2 |
| no shadow redraw | 56.2 | 16.4 (21.3/27.5) | 7.8 | 2.8 | 2.5 | 6.6 |
| no post effects | 33.3 | 17.7 (26.9/102.5) | 8.3 | 3.2 | 2.5 | 8.1 |
| half resolution | 49 | 18 (25.6/85.5) | 8.9 | 3.9 | 2.5 | 7.9 |
| bots not drawn | 54.8 | 16 (22/84.6) | 7.9 | 2.7 | 2.8 | 6.2 |
| bot AI off | 65.5 | 14.1 (17.8/34) | 3.8 | 0 | 2.2 | 8.7 |
| all of those off | 91.6 | 9.8 (12.1/72.2) | 3.4 | 0 | 2.2 | 4.9 |
| everything on again | 50.8 | 18.4 (23/33.3) | 8.3 | 3.6 | 2.5 | 7.9 |

The main thread's JavaScript is the limit, not the GPU: half the resolution changed nothing. The "no post effects" row is spoilt by every material recompiling when the effects go off. Uncapped the page ran 48-50 fps where the pacer held 30, because the frames swing from 19 to 27 ms. With the AI off the median is 14.1 ms but the 90th percentile still 17.8 ms: the AI alone off the main thread does not make a steady 60.

### The worker: what was found

The owner chose to move the simulation into a Worker. Found on the way:
- **The room server runs no bots.** `server/` is the LAN game's room: humans only, no referee, no bot fire. A single-player match as a room means the bots, their fire and everything the page does around them built into it.
- **The headless match is the nearer base** (`sim/match.mjs`, `stage.mjs`): the page's own world, referee, rounds, damage, capture and real vehicles, stepped in the page frame's order with the human taken out. What it lacks is the page's presentation half, which reads `level.world` and the bot objects directly in hundreds of places.
- **Where the AI's time goes** (node `--cpu-prof`, the headless match, Anzio, 64 bots, 120 s; every bot thinking every pass, so heavier than the page): line-of-sight casts against the statics (`static-index.js` `cast` and the collider) about 21 %, path search (`nav-search.js`, `bot-route.js`) about 20 %, the rest spread over sensing, decision, aim and fire.
- **Done: the modules load in a Worker.** Workers have no import map, and 151 files imported `three` by its bare name. They now import `./vendor/three.module.js` (`../three.module.js` in `vendor/*/`), the same URL the page's import map gives, so one instance. World, bot, referee, collider, static index, nav grid, damage, round, behaviours, vehicles and armour all import in a module Worker. The headless match's trace is byte-identical before and after (77,989 lines, 20 s, seed 3), and the page plays.

### Round 7: the sun's shadow pass, measured and cut

The owner asked for the shadows cached. Counting the shadow pass's draws by what drew them (Anzio, 64 bots, at the spawn, `renderBufferDirect` during `shadowMap.render`) changed the plan: all the statics together were 13 draws (round 4's per-cell depth merges), so a static cache would have saved about 30. The pass was about 411 draws: about 193 of the men (128 skinned body parts and 65 of gear: hip packs, helmets, faces, backpacks, weapons), about 190 of hulls' parts and the level's groups (a Priest 67, an M3A1 41, an M3 Grant 28, the stationary guns), trees about 19.

Fixed:
1. **Parts culled as too small to see cast anyway** (`vehicle-detail.js` `VEHICLE_DETAIL.layer`). The cull put them on layer 27, which is gfx-lab.js `SHADOW_ONLY_LAYER`: the shadow pass turns it on, so every culled part of every hull and every seated body was drawn into the sun's map. Now layer 23 (free). In one sample 322 of 568 shadow draws were layer-27-only objects, 206 of them hull parts; at the spawn the same-moment A/B was 426 against 411.
2. **A hull hidden at its first merge was never merged** (`vehicle-detail.js` `merge`). A pad's hull waiting to spawn, or a level's hulls before the round shows them, found nothing to merge and was marked "never again" (`still = -1e9`), then drew part by part all round, in the view and in the shadow. Now a hull whose mergeable parts were only hidden or on another layer tries again after `stillFrames * 4`. On Anzio the ones still unmerged after it are past the view distance or moving.
3. **Seated men cast whole at any range** (`bot-visuals.js` `syncSeated`). The round-6 range never reached the bots in a hull (they leave the foot loop early). Now a seated man casts his body alone within `BOT_SHADOW_RANGE` and nothing past it; most of his shadow falls inside the hull's.
4. **Past 15 m a man on foot casts his body alone** (`BOT_SHADOW_DETAIL`, `?botshadowdetail=`): his largest skinned mesh, not the face, hands, helmet, packs and weapon, which lie inside its outline or are a line a pixel wide. A merged man (bot-merge.js, past 15 m) is one draw already.

Measured (draws per shadow redraw, pane, counts not times): at the spawn 411-426 before, 243 after (the men 193 to 38); in a crowd (13 men within 50 m) 215 before, 149 after, and 83 at another moment of the same spot. What is left: hulls with bots in them (moving, so not merged, part by part), the stationary guns (`spawners`, about 21), the player's own shadow body (about 19 at 2 m), trees.

Not checked: by eye on the owner's screen (a man's shadow past 15 m without his rifle's line; a gunner's shadow out of an open hull), or times on the owner's machine (the benchmark's "everything on" against round 7's first run).

Next for the shadow, if the benchmark still shows it: a moving hull's parts merged per articulated node in the hull's own space (a tank's dozens of parts to its few moving nodes), or its far rung (`.simple.glb`) as its shadow past some range.

### Round 7, the owner's second benchmark (after the shadow cuts)

| phase | fps uncapped | JS ms median (p90/max) | sim | ai | bodies | draw |
|---|---:|---:|---:|---:|---:|---:|
| everything on | 46.1 | 18.9 (26.3/84.1) | 9.6 | 3.9 | 3.1 | 7.6 |
| no shadow redraw | 54.4 | 16.5 (21.4/43.1) | 7.2 | 2.6 | 2.6 | 7 |
| no post effects | 53.4 | 16.6 (23.1/51.9) | 7.2 | 2.7 | 2.4 | 7.7 |
| half resolution | 43.1 | 21.8 (28.2/41.2) | 9.6 | 3.7 | 3.3 | 9.2 |
| bots not drawn | 54.3 | 16.3 (22.1/29.5) | 8 | 2.5 | 3.1 | 5.8 |
| bot AI off | 56.8 | 15.8 (20.7/34.1) | 4.8 | 0 | 2.8 | 9.2 |
| all of those off | 82.9 | 10.8 (13.8/21.9) | 4 | 0 | 2.6 | 4.9 |
| everything on again | 46.1 | 19.4 (26/52.2) | 8.4 | 2.9 | 3.3 | 9 |

No gain shows from the shadow cuts: everything on 18.9 ms against 18.8, and the shadow redraw still about 2.4 ms of the median. A phase's numbers move by 1-3 ms with the battle under it (half resolution came out slower than full), so a change under about 1 ms cannot be read off one run. In the pane one shadow redraw cost 1.77 ms, of which the 238 draws were 0.66 ms; the rest is three's walk and set-up. Of the 4,359 objects a pass walks, 646 are bones with nothing on them: not worth pruning.

The report's 30 s history says more: during play, unpaced stretches ran 55-58 fps (`paced: null`), and the pacer held 30-43 because a quarter of the frames ran long. The pacer was built for the owner's 120 Hz screen, where uneven frames read as hitches (frame-pacing.js header); it stays.

Where the median frame goes (owner's machine): draw 7.6, AI 3.9, bot animation and effects 3.1, the world's step 2.6, presentation 1.5. Next: the AI in a Worker (the largest part that can leave the main thread).

## Round 8 (2026-11-20): the GPU, measured part by part

After the AI moved to its worker (features/bot-ai-worker; the owner's benchmark: the page's AI 1.6 to 0.4 ms, JavaScript a frame 14.0 to 12.7 ms, the 90th percentile 16.3 to 13.8), the next suspect was the GPU: the report's `gpuMs` read 14 to 15 ms at the owner's 2600 x 2352 canvas.

**The benchmark measures the GPU now** (`bench.js`): each phase's median and 90th-percentile GPU time a frame (the page's `EXT_disjoint_timer_query_webgl2`, map.html `gpuTimer`), and four more phases, each one part of the post chain off alone: the occlusion pass (`GFX.apply`), the fog volume (`GFX.vol.on`), the bloom (`postFx.bloomOn`), the eye's adaptation (`GFX.eyes.on`). Twelve phases, about 80 s. Under `?shots` the page exposes `__gfxSettings` and `__postFxChain` for such A/Bs.

**Measured in the test pane** (Anzio, 64 bots, a 2048 x 1536 canvas; alternating on and off a few times per effect, about 600 frames each): GPU a frame 10.4 ms with everything on; the bloom 4.9 of it, the fog volume 2.6, the occlusion 0.8, the eye's adaptation 0.7; the sun's shadow redraw 0.2, the bots drawn 0.9; all of the post chain 7.2.

**But the timer does not measure work here.** The bloom's cost did not move with its size or its depth: one level instead of four, or a chain starting at an eighth of the frame instead of half, cost the same 4.5 ms. Only the bright pass alone was cheap. One more pass into a 64 x 48 target "cost" 3.4 ms, a second 1.5 ms. And 3 ms of busy CPU after the post chain added 0.7 ms to the measured time with the bloom on, none with it off. On this Mac (Brave, ANGLE on Metal) the timer counts the wait between the GPU's batches as GPU time, and every extra render pass makes more of them. The frame rate agrees: in the pane's benchmark the bloom off gained 83 to 87 fps, about 0.5 ms a frame, not 4.9. So the report's `gpuMs` overstates the GPU's load, as round 7 found for a single pass, and the half-resolution phase (no gain on the owner's machine either) says the same: **the GPU is not the limit; the main thread is.** The phases' frame rates on the owner's machine are the numbers to read, not their GPU column.

The bloom's chain is now sized by `fx.bloomShift` and run `fx.bloomLevels` deep (runtime settings, the defaults as before, half and four).

Where the main thread's frame goes now (the owner's worker run, everything on, 12.7 ms): the draw 6.7 (three's walk over about 4,000 visible nodes, its 550-680 draws and their uniform uploads, the shadow pass every second frame), the world's step 3.3 with the AI's 0.4, the bots' animation 1.7, the presentation 1.2.

**Next:** the owner's run of this benchmark (the per-effect frame rates on the M1 Max); then the draw's CPU side, by draw count: the hulls part by part (about 100 draws), the men near the camera (about 6 each), the shadow pass's 240.

### Round 8, the owner's benchmark with the effect phases

| phase | fps uncapped | JS ms median (p90/max) | sim | ai | bodies | draw | gpu |
|---|---:|---:|---:|---:|---:|---:|---:|
| everything on | 70.2 | 13.4 (14.4/18.9) | 3.6 | 0.5 | 1.7 | 7 | 12.8 |
| no shadow redraw | 74.6 | 12.3 (14.3/22) | 3.6 | 0.5 | 1.7 | 6.1 | 12.1 |
| no post effects | 73.6 | 12.6 (14.4/47.9) | 3.7 | 0.5 | 1.8 | 6.5 | 5.4 |
| no occlusion pass | 67.2 | 13.9 (15.7/27.3) | 4.6 | 0.6 | 2.2 | 7.2 | 11.8 |
| no fog volume | 67.2 | 14 (15.1/35.2) | 4.6 | 0.6 | 2.3 | 7 | 12.1 |
| no bloom | 65.2 | 14.5 (16/26.5) | 4.8 | 0.6 | 2.3 | 7.2 | 12.9 |
| no eye adaptation | 65.1 | 14.5 (16.3/25.8) | 4.9 | 0.6 | 2.3 | 7.2 | 13 |
| half resolution | 70.6 | 13 (14.9/51.4) | 4.6 | 0.6 | 2.2 | 6.5 | 9.6 |
| bots not drawn | 73.5 | 12.4 (14.6/20.3) | 4.8 | 0.6 | 2.3 | 5.4 | 12.8 |
| bot AI off | 72.7 | 13 (14.1/28.9) | 3.9 | 0 | 2.3 | 7.4 | 12.7 |
| all of those off | 102.9 | 8.8 (10/15.1) | 3.1 | 0 | 2.1 | 4.2 | 2.3 |
| everything on again | 65 | 14.4 (15.8/23.4) | 5.2 | 0.6 | 2.6 | 6.9 | 13.1 |

The match grew busier through the run (the sim 3.6 to 5.2 ms), so the two "everything on" rows bracket the rest. None of the post chain's parts alone moves the frame rate on the owner's machine (its GPU column hardly moves either: the bloom off 12.9 against 12.8; the pane's 4.9 ms was its timer). The gains are the bots' drawing (about 1.6 ms of the draw), the shadow redraw (about 1 ms), the whole post chain (under 1 ms of JavaScript). The last 10 s ran 59 fps paced to 60, the worst 5 % 53.9.

### Round 8: the corpses, merged

Counting draws by owner (pane, Anzio, 64 bots): men drawn on their parts at 96 m and 204 m, 14 draws each, with only 2 men inside the 15 m merge range. They were corpses: a dead man's body lies at least `CORPSE_MIN_SECONDS` (60 s), culled only out of view or past the draw range, and drawn on all its parts (bot-merge.js merges the living only). A minute of fighting leaves tens of them; 14 draws each in the view, and their shadows within 45 m.

Fixed (bot-visuals.js `CORPSE_MERGE`, `?corpsemerge=0` turns it off): a corpse past `BOT_MERGE.range` is drawn merged, with the merge the man had alive (the corpse keeps his visual record, so nothing is built at the death; a part the death hides, the weapon, rebuilds it once), its matrix pass on the bones alone, its shadow the merged mesh's. The corpses are stepped inside the merge's frame window now (`botMerge.begin` / `end` around them and the living). Measured: three corpses at 72 to 445 m, 1 draw each against 6 to 14.

The rest of the shadow redraw (pane, per redraw: about 57 of the level's own nodes, hulls and fixed guns part by part; 42 of men near the camera, standing in a crowd; 16 static merges; 12 the player's own body) is left as it is: the cuts left (the men's shadow detail nearer than 15 m, a redraw every third frame with `?gfxshadowevery=3`) save tenths of a millisecond and show.

Next: the owner's benchmark again, late in a fight (corpses lying), against `?corpsemerge=0`.

### Round 8: the owner's two runs late in a fight, and Berlin logged

The owner's benchmark two minutes into Anzio, with and without the corpse merge: each run's own first and last "everything on" rows differ by 4 and 8 fps, more than the change could show, and the second run looked at something GPU-heavy (half resolution 58 to 70 fps there, nothing in the first). Both settled at 46 fps paced to 40: JavaScript a frame 15 to 18 ms median late in the fight, against 13 to 14 early.

**Berlin, logged every 10 s for 200 s** (test pane, 64 bots, `__perfFrames` now exposed under `?diag&shots`): JavaScript a frame 11.5 ms at 10 s, 14 to 15 ms from 60 s on, then level (nothing leaks). The draw 5.1 to 7.0-7.5 ms, the bots' bodies 2.0 to 2.6-3.0. Corpses 8 to 40-52 (they lie 60 s); scene objects 13,500 to 19,000: the corpses about 3,600 nodes, the rounds' pools ("bot rounds") 1,200, the effects 600 (most of both pools invisible). The whole matrix walk is 1.06 ms for 18,400 nodes, 0.06 us a node, so the extra nodes are about 0.3 ms of it.

Per frame late in Berlin: the effects 50 to 86 draws in the main pass (bullet decals 17, stone chips 15, sprites 14: each particle its own mesh and material, its fade being its own), the kits on the ground 17 (12 of them shadows), the corpses' leftovers 17 main and 10 shadow.

Fixed:
- **Gore stumps cast no shadow** (gore.js, gfx-lab.js `casts`: `userData.noCast`). The caps on a severed limb are added after the corpse's merge and its shadow switch, and the lighting pass flagged them to cast at any range: about 10 shadow draws late in Berlin, for shadows inside the body's own.
- **Corpses at rest are not stepped** (bot-visuals.js `CORPSE_STILL`, `?corpsestill=0`, `__corpseStill` with `?shots`): dead at least `CORPSE_REST_SECONDS` (6), the ragdoll asleep, not falling or flying, the clip's last frame holds as nothing writes the bones again. The ground check that keeps a body off the air still runs. Measured, 36 corpses lying, alternated: the bodies 2.65 to 2.46 ms, the frame 13.57 to 13.33.

Not done: the effects' decals and chips drawn instanced (one draw per material, the fade an instance attribute): about 30 draws late in a fight, perhaps 0.3 to 0.5 ms on the owner's machine.

### Round 8: the owner's Berlin benchmark, and 60 held in a heavy fight

The owner's run, two minutes into Berlin: the last 10 s at 47.8 fps paced to 40 (worst 5 % 40), the CPU frame 16.7 ms; the two "everything on" phases 66.4 and 57.7 fps at 14.1 and 16.1 ms of JavaScript, their 90th percentiles 15.5 and 17.8. The phases swung 5 fps either way with the fight (no post effects and half resolution came out slower than everything on), so in a fight this busy a one-run phase cannot show anything under about a millisecond. Everything off together still ran 93 fps at 9.8 ms: the cost is spread, not in one part.

The owner chose, of three ways on (fewer draws, the world's step in a worker, the pacing), the pacing now.

**The pacer holds 60 on the median** (frame-pacing.js `HOLD_QUANTILE`, `holdPreferred`; map.html `?pacehold=0` for the old rule): at the preferred beat (60 fps) or slower, the beat is held, or taken, while the median frame (CPU, the screen's arrivals) fits it with `MARGIN_MS` to spare; the 75th percentile still decides everywhere else. A frame over the beat slips a refresh (8.3 ms at 120 Hz). Simulated (a 120 Hz screen, frames with a median of 15 ms and a slow quarter of 17-19): the old rule 40 fps, every frame at 25 ms; the new 48.7 fps, half the gaps 16.7 ms and half 25. Light frames (11-14 ms) stay at 60 and too-heavy ones (median 18.5) at 40 under both. On the page it loads and paces as before (the briefing at 120). Not judged by eye: whether an uneven 49 reads better than a steady 40 is the owner's call (`?pacehold=0` against the default).

**Published 2026-11-20** at the owner's word (a request to publish the newest version): 1942reforged.com, Worker version c3554ded, 158 files changed. Everything since round 6 went with it: the AI split over two frames, the shadow-pass fixes, the shock waves' pooled materials, the diagnostics and benchmark, the AI worker on by default, the corpse merge and rest, the gore stumps' shadows and the pacer's hold at 60. Checked live: the worker modules served, the worker ready in 3.1 s on Anzio with 64 bots and answering every tick.

**Fixed and published the same night (version f32f723c): a slab across the sky.** The owner's Berlin screenshots showed a huge flat shape over the street, flickering, with its shadow. Cause: the corpse merge. bot-merge.js binds a rigid part (helmet, pack, weapon) to its bone with the inverse of the bone's matrix at the build, and caches the shape for every man of the same parts. A corpse's merge is built again after the death (the weapon hidden), and gore shrinks a severed limb's bone to a thousandth (gore.js, ragdoll.js `_shrink`): a decapitated man's helmet was bound with an inverse 1,000 times the man, and the next man in that kit to reuse the shape drew his helmet a thousandfold. Caught in the pane: 30 s into Berlin, two merged meshes with a `Bip01_Head` inverse at scale 1,000. Fix (bot-merge.js `wholeScale`): a new shape is refused while a rigid part's bone is off the man's own scale by more than 10 %; such a body stays on its parts, and a shape cached from a whole body is still reused (a cut bone then collapses its part, as it should). Checked: 80 s of Berlin, 43-47 corpses, about 50 gore stumps (necks among them), no inverse over scale 3, the living still merged (59 builds, none refused).

## Round 9 (2026-11-20): the draw calls by what they draw

The owner's heavy Berlin view drew up to 1,143 calls a frame, the test pane's 500-700; the draw was the largest part of the frame (8-12 ms). Which part of the scene makes them can only be read on the player's screen, so the `?diag=1` report now counts them (`draw-count.js`): each call three makes (`renderBufferDirect`) by the kind of object, in the world's pass and in the sun's shadow pass apart (`shadow: ...`), another camera's calls (`other camera`: the arms, a scope) and the post chain's full-screen passes (`post`) on their own; a frame's mean over the last 120 frames. The kinds: soldiers on their parts, soldiers merged, corpses (bot-visuals.js tags a corpse's group `userData.corpse`), vehicles (a `PlayerControlObject` root, the hull merges), scenery (the static merges and the rest of the level), effects, kits, gore. The panel shows the eight largest (`draws by:`), the report all of them (`drawsBy`), and each 30 s history row too. Under `?diag` only.

First reading (pane, Berlin, 64 bots, two minutes in, 23 corpses), calls a frame: scenery 228, shadow: vehicles 89, effects 75, vehicles 46, post 28, shadow: scenery 25, soldiers 23, shadow: kits 14. The shadow is redrawn every second frame, so the vehicles are about 180 calls a shadow redraw: the largest share of the shadow pass, ahead of the scenery's merges.


The owner's own reading (M1 Max, Berlin, late in the fight), calls a frame: scenery 218 and shadow 22; vehicles 136 (176 at one minute) and shadow 70 (100); corpses 80 and shadow 31; effects 75 (115); gore 55 and shadow 20; soldiers merged 51 and shadow 16; soldiers 49 and shadow 4; kits 26 (45) and shadow 8 (17); post 28. JS 14-18 ms a frame, paced at 40.

### Round 9: the sun's shadow, three small cuts

- **Gore and kits on the ground cast none** (`gfx-lab.js` `casts`): anything under the `gore` group (`gore.js`) or the `kit drops` group (`kit-drops-page.js`). Small, flat on the ground; 20 and 8-17 of the owner's shadow draws.
- **Corpses cast within 20 m only** (`bot-visuals.js` `CORPSE_SHADOW_RANGE`, was 45): 31 shadow draws in the owner's reading.
- Read in the pane afterwards: no `shadow: gore` or `shadow: kits` row at all.

### Round 9: driven hulls merged

A parked hull was already one mesh a material (`vehicle-detail.js`, the parked merge), but the first frame it moved it went back to its parts: a driven T-34 drew 43 meshes and 41 more in the shadow. 32 of the 43 are road wheels of 24-26 vertices, each on its own spinning, sprung node, so no geometry is shared to instance.

Now a driven hull is merged too (`?livemerge=0` off): one mesh a material, hung on the hull's root so its motion carries it, its vertices in the root's frame. Each frame the parts' poses against the root are worked out from the nodes' own position, turn and scale, and only a part whose pose changed is written again (a wheel's spin, a turret's turn, a spring), with only that range uploaded. The parked merge's checks drop it: a part hidden or shown (damage, the wreck swap), another material, a node hung on the hull. The player's own hull is never merged (dropped the frame they get in), nor one drawn by its far rung; a hull at rest again goes over to the parked merge, whose nodes leave the matrix walk. The merge is not raycast; its parts still are.

Checked in the pane, Berlin, 64 bots:
- The merged vertices against the parts' own world positions after a render: within 2.3e-7 m on every group of three tanks.
- The same frame drawn merged and on its parts from 9 m: the tank covered 16,000-33,000 pixels; the two pictures differed by 8 in a million of its light (edge pixels only).
- Four driven hulls merged: 144 part draws drawn as 18 meshes, and 142 shadow casters as 17. A driven tank is about 10-14 draws in each pass; what is left is mostly its belts, whose materials scroll apart (`track-scroll.js`) and cannot share a mesh.
- The merges that broke: a wreck swapped out ("grown"), and the player getting in.
- A hull whose root is itself a mesh (a manned gun's) threw at first: the root mesh is left to draw itself, and a merge is built whole before the scene is touched, so one that fails leaves the hull as it was and waits.

Not yet measured on the owner's machine. `tests/test_static_batch.py` ran nothing (its harness did not copy the vendored three where `static-batch.js` imports it); it does now, 7 tests.

### Round 9: the owner's A/B of the driven-hull merge (Berlin, M1 Max)

Vehicle calls (the view and the sun's shadow) a frame: 57 merged against 238 unmerged at a minute in, 138 against 176 at the report. On this machine a call is about 9-10 us of the main thread (draw 8-9.6 ms over 874-911 calls), so 0.4-1.8 ms; the two runs' fights differed by more than that (gore 79 against 51, corpses 80 against 54), and each run's own "everything on" and "everything on again" differ by about 5 fps. No cost of the per-frame update shows ("sim" and "draw" alike). With the hulls merged, gore (79), corpses (80, 22 in the shadow) and the merged soldiers (66, most of them far corpses) were the largest of the bots' calls.

## Round 10 (2026-11-20): what lies at rest, and the men's shadows

### What the calls were

Read off one frame's calls object by object in the pane (Berlin, 64 bots):
- **Corpses** (`corpses` in `drawsBy`): a body within 15 m on its parts, about ten calls (face, eyes, mouth, both halves of the body, hands, helmet, packs). A body past 15 m is drawn merged (bot-merge.js) and counted as `soldiers merged`, one call each, plus the stumps on the bodies.
- **Gore**: a severed part is two to four skinned meshes (the body's primitives that carry its bones, each the whole body's geometry with the other bones shrunk to a point) and its stump; parts out of view were already not drawn (`cullPieces`). The pools, drops, mist and chunks are one instanced call each.

### Bodies and parts at rest batched (`rest-batch.js`, `?restbatch=0` off)

A body at rest (bot-visuals.js: its ragdoll asleep, not falling or thrown, 6 s dead) and a severed part asleep a second are baked: each mesh skinned once on the CPU into world space, exactly as the shader would place it, its collapsed triangles (a cut bone's, the rest of a part's body) dropped, and appended to a buffer per material.
- Two tiers, as a living man is drawn. Its full-resolution meshes go in 8 m cells, drawn while the cell is within 15 m of the camera, one call a material a cell. Its bot-merge.js mesh (one material, its kit's atlas) goes in 32 m cells, drawn everywhere else, one call an atlas a cell; a body drawn near has its triangles blanked in the atlas buffer. A part has no atlas and draws on its own materials either way.
- Appending copies only the new body; taking one out blanks its triangles, and a buffer is packed again once half of it is blank.
- A body that moves again (a ragdoll woken, a fall, any change to its nodes: a gore cut, a stump, a helmet knocked off) comes out and draws on its parts; it is checked every frame for the first three and four times a second for the last.
- The sun's shadow: a cell's casting bodies again as positions alone, one depth-only mesh a 32 m cell on the shadow-only layer, casting within 20 m.
- At most one bake a frame for the bodies and one for the parts: 0.6-1.8 ms a bake on the mean, 5-7 ms the most (a kit's first bot-merge mesh).

Checked in the pane: a body seen from 3 m drawn batched and on its parts, over its 16,600 pixels, differed by 0.14 % of its light (21 edge pixels by more than 10 %). A far body's atlas tier has the same outline as its parts, the atlas's textures as a far living man's. Forty seconds into a fight 19 bodies were 12 calls far off (they were one call each, and about ten for each within 15 m); every body taken out was one that expired (`corpse gone`, `piece gone`) or fell, none churned.

### Lifetimes

The owner: bodies and parts could be shown for less time. A body now lies at least 45 s (`CORPSE_MIN_SECONDS`, was 60), a severed part 40 s (`GORE.pieceSeconds`, was 60). The pools stay 120 s: one call for all of them.

### The men's shadows: a torso floating above the ground

The owner: a live bot's shadow showed only its torso. Between 15 and 50 m a man on his parts, and any man in a seat, cast only his largest skinned mesh (round 7, `BOT_SHADOW_DETAIL`): the body is two primitives, `RussBody`/`RussBody_1` (`GerBody`/`GerBody_1`), one per material, and the largest is the jacket. Now that mode casts every primitive of that mesh and the head's largest. Read off the shadow pass: a seated man cast `GerBody` alone, now `GerBody`, `GerBody_1` and `Ger1Face_1`. A merged man (most men past 15 m) cast whole already.

### Round 10, the owner's benchmark (Berlin, M1 Max, a 60 Hz screen this time)

"Everything on" 59.8 fps, JS 14.0 ms (the round 9 run: 54.8, 16.0); "everything on again" 59.4, 15.4 (49.9, 17.7). Draws at the report 664 (911). Gore 16 (79), body shadows 0.6 (22), merged soldiers 34 (66), corpses on their parts 20 (80), the new `at rest` 49 (69 at a minute): the bodies and parts about 120 calls where they were about 250. The report's own 30 fps: on a 60 Hz screen the pacer holds 60 or 30, and the median frame at the end was 17.1 ms, just over 16.7 (on the 120 Hz screen it would have held 40). Left: kits on the ground 31-45, effects 30-100.

## Round 11 (2026-11-20): kits at rest, and particles out of view

- **Kits on the ground batched** (kit-drops-page.js): a kit lying still (`KIT_LIE_STILL`, `yawSpeed` 0) is baked into rest-batch.js the moment it is laid down, and taken out when it is picked up or its 30 s are up. What has no atlas (a kit, a severed part) now goes in the large 32 m cells, which share more calls; the 8 m cells hold only the bodies' full-resolution tier. In the pane: kits 3-4 calls a frame.
- **What the effects' calls were**: one frame's effect calls object by object (pane, Berlin, 64 bots, 40 s in): the effect pool draws every particle as its own four-vertex mesh, a call each, with three's frustum test off. Of 55 effect calls a frame, 30 were particles out of the camera's view (bots' muzzle smoke behind the camera, ricochet chips and bullet holes), 8 under 2 px, 16 on screen.
- **Particles out of view not drawn** (effects.js `EFFECT_FRUSTUM_CULL`, `?fxcull=0` off): the frustum test is on for every pooled sprite and mesh particle. A particle's world matrix is brought up to date by its group's own walk before three's test reads it, in the world's pass and the late effects pass alike. In the pane, over 30 frames: every particle in view drawn, none out of view; effects 28 calls a frame where they were 95.
- Left in the effects: the particles on screen are still a call each (a sprite batcher would make them a call a material, at the cost of per-vertex alpha and its own sort order against the other see-through things; not done).

### Round 11, the owner's benchmark (Berlin, M1 Max, 120 Hz)

Not comparable with the round 10 run: every phase was 2.5-3 ms slower, the ones no change touched too ("all of those off" JS 11.6 ms against 9.2, the world's step 7.0 against 4.9, heap 725 MB against 496). Kits 7-26 calls (31-45 before). Effects 41-109 (30-100): on screen or not, the report could not say. Two runs of the phases are two fights; a change worth 0.5-2 ms cannot be read off them.

## Round 12 (2026-11-20): an A/B run that a fight's swing cannot hide

The diagnostics panel's **A/B run** (bench.js `startAB`, about 90 s, stand still; two minutes with round 14's two candidates): each change the page can switch at run time is switched off and on in alternate windows of 0.4 s settling and 1.4 s measured, five pairs, the order inside a pair alternating (on/off, off/on) so a fight that grows or calms weighs on both alike. A change's saving is the median of its five pairs' differences (off minus on, the JavaScript's median frame), with their spread, and its draw time, calls and frame rate both ways. The first candidate switches nothing: its spread is the run's noise. The rows go into the copied report (`ab`).

The switches (map.html `toggles`): `rest batch` (rest-batch.js `drawn`: every baked body, part and kit back on its own parts, the batch hidden, nothing unbaked), `particle culling` (effects.js `EFFECT_CULL`), `driven hull merge` (vehicle-detail.js `VEHICLE_DETAIL.live`), `soldier merge` (bot-merge.js `BOT_MERGE.on`).

First run, in the pane (throttled, Berlin, 64 bots, 30 s in):

| change | saves ms (spread) | calls on / off |
|---|---|---|
| nothing switched | -0.1 (-0.6..0.4) | 410 / 405 |
| rest batch | 1.9 (1.5..2.4) | 404 / 782 |
| particle culling | 0.0 (-0.5..0.5) | 415 / 451 |
| driven hull merge | -0.1 (-0.5..0.3) | 405 / 496 |
| soldier merge | 0.3 (-0.4..1.2) | 466 / 500 |

The noise is within half a millisecond; the rest batch's 1.9 ms is well past it. The owner's machine decides the rest.

### Round 12, the owner's A/B run (Berlin, M1 Max, 120 Hz)

| change | saves ms (spread) | calls on / off |
|---|---|---|
| nothing switched | -0.6 (-1.8..1.6) | 699 / 678 |
| rest batch | 2.3 (0.5..2.6) | 686 / 1003 |
| particle culling | 0.6 (-0.2..1.2) | 680 / 732 |
| driven hull merge | -0.1 (-1.1..1.9) | 788 / 878 |
| soldier merge | 2.6 (2.4..4.6) | 911 / 1300 |

What it says: a call that draws a skinned man costs this machine several microseconds of the draw (the rest batch 317 calls for 1.3 ms of draw, the soldier merge 389 for 2.5 ms); a hull's plain mesh almost nothing (90 calls, no saving measurable). The calls worth taking are the men's, the bodies' and the severed parts'. The noise on this machine is about +-1.7 ms a pair: a change under 1 ms wants more pairs. The world's step was 10.6 ms of a heavy fight's frame (AI 1.8, bodies 4.9, the rest not split), and bodies on their parts up to 251 calls a frame.

## Round 13 (2026-11-20): bodies batched as soon as they lie still, and the world's step in parts

- **Why the bodies waited** (bot-visuals.js `corpseStates`, in the report as `corpses`): every body was baked at exactly 6.0 s dead (median and slowest tenth). Ragdolls are asleep well before; the wait was `CORPSE_REST_SECONDS`, and a burst of deaths was a field of bodies on their parts for those six seconds.
- **Now** a ragdoll body is batched once asleep and `CORPSE_BATCH_DOLL_SECONDS` (2) dead, a body on its clip from `CORPSE_SETTLE_SECONDS` (4, its fall is over: the page already stops stepping one out of view then), either only once two looks a quarter second apart find nothing about it moved (`restSig`). In the pane: baked at 4.5 s (all clip deaths, none near enough for a ragdoll), none taken out again for moving.
- **The world's step in parts** (`?diag`; the report's `parts`): `world` (world.js `step`) and inside it `players` (soldiers, driven hulls, the combat area), `supply`, `guns` (rounds in flight), `bodyWorld` (hull bodies and contacts), `damage`, `onTick`; and beside it `visuals` (the bots' drawn bodies), `fxTicks` (gore, tracers, sparks, smoke and the rest ticked after them; `bodies` is `visuals` + `fxTicks` as before) and `afterSim` (capture, round, recorder, the room's send). world.js times itself only when the page gives it `perf`; the headless runner never does. In the pane (Berlin, 64 bots, 40 s in): sim 6.1 = ai 0.9 + world 1.3 (players 0.8, guns 0.2, bodyWorld 0.2) + visuals 2.4 + fxTicks 0.9 + afterSim 0.5.

### Round 13, the owner's runs (Berlin, M1 Max, 120 Hz)

Bodies baked at a median 3.6-4.1 s (6.0 before); bodies on their parts 7-33 calls a frame (81-251). A/B (noise -1.0, -1.9..0.9): rest batch 1.4 (0.6..2.6), soldier merge 1.6 (0.8..2.9), particle culling 0.1, driven hull merge 0.1. `sim` 6.3-7.8 ms: visuals 2.4-3.6, world 1.5 (players 1.0-1.3, guns, bodies and damage near nothing), ai 1.1-1.2, fxTicks 0.7-0.8, afterSim 0.5. The benchmark's "no shadow redraw": JS 19.6 -> 16.6 ms, 45 -> 55 fps. And 10-16 of 24-30 bodies lying counted as in flight or falling.

## Round 14 (2026-11-20): the bodies that never landed, and the shadow's cost

- **A ragdoll body counted as thrown for good** (bot-visuals.js `killBot`): a man killed by a blast was marked in flight (`thrown.flying`) whenever his soldier had a knockback, and only a body on its death clip ever cleared it (`followThrow`); a ragdoll steps its ragdoll and never read it. So every blast-killed ragdoll body was "in flight" all its life: never batched, stepped whenever in view. The ragdoll carries the throw itself; its body is no longer marked. The report's `corpses` splits `moving` into `flying`, `falling` and `movingUnseen`.
- **What a shadow redraw costs** (pane, Berlin, 64 bots): 1.5 ms for 114 calls; the calls themselves about 0.55 ms (vehicles 24 at 4.5 us, the men's skinned 15 at 4-8 us, the scenery's merges 5), the rest three's own walk of the scene graph (6,150 nodes shown) and its tests. Hiding the level's tree for a redraw took it to 0.7 ms (0.15 ms of that tree's own calls), the bots' to 0.9; hiding the groups that never cast (effects, rounds, kits, gore) changed nothing.
- **Two candidates in the A/B run**, not made the page's own: `shadow every 3rd frame` (gfx-lab.js `GFX.shadowEvery` 3, the page's 2) and `soldier shadows 30 m` (bot-visuals.js `BOT_SHADOW.range`, 50). For a candidate "on" is the change made. In the pane neither moved the median frame past the noise (0.1 and 0.2 ms; rest batch 2.1, soldier merge 1.3, noise 0.0 (-0.2..0.3)); no body counted as moving there (106 baked, all at 4.5 s).
- **The A/B rows also give `savesMeanMs`**, the saving off the windows' mean frame: a cost that lands on some frames only (a shadow redrawn every other frame) moves the mean more than the median.
- Not done: a caster list for the shadow pass in place of three's walk of the whole scene (0.3-0.6 ms a frame in the pane, more delicate than the rest).

### Round 14, the owner's A/B run (Berlin, M1 Max, 120 Hz)

Noise 0.0 (-2.8..0.9). Rest batch 1.3 (0.7..3.6), mean 1.2; soldier merge 1.0, mean 0.7; shadow every 3rd frame 0.2, mean 0.5; soldier shadows 30 m -0.4, mean -0.1; particle culling 0.0, mean -0.4; driven hull merge 0.3, mean -0.1. No body counted as moving (0 of 42; 10-16 before): the ragdoll fix holds. Bodies baked at a median 3.1 s; 6 ragdolls still awake. Frame 18-20 ms, paced to 40; draw 8.5, sim 7.2 (visuals 3.1, world 1.9, ai 1.0, fxTicks 0.8).

## Round 15 (2026-11-20): what measured nothing taken out; the trees out of the walk; the bots' frame in parts

- **Taken out** (the owner: remove the ones that cannot be measured or are not worth it): the driven hull merge (vehicle-detail.js, round 9: nothing in three of the owner's runs, and every frame rewrote the turning parts' vertices); the two shadow candidates (every third frame: 0.5 ms for moving shadows updated 13 times a second at the paced 40; soldier shadows 30 m: nothing), with `BOT_SHADOW` a constant again. Particle culling left the A/B run but stays on (effects.js `EFFECT_CULL`): a flag, never a cost, and the GPU no longer draws particles behind the camera, which the A/B's JavaScript cannot see.
- **The trees of what is baked whole hidden** (rest-batch.js `showTree`, `?resttrees=0` off, the A/B's `batched trees hidden`): a body's group, a part's, a kit's, once every part it gave was baked, so no pass walks its bones and nodes. Shown again when it leaves the batch, when the batch is not drawn, and always where something of it could not be baked. Bodies out of view were already hidden by their cull, so the walk shrank less than hoped (5,911 nodes shown with 27 bodies batched, 6,149 before); the pane's A/B: 0.0, mean 0.3. The owner's run decides whether it stays.
- **Awake ragdolls stepped out of view** (bot-visuals.js `stepCorpses`): a ragdoll's clock ran only while it was stepped, and a body out of view after 4 s was not: it stayed awake where it was, held its ragdoll slot (a death near the player then fell on its clip) and was never batched (6 of the owner's 42). An awake ragdoll is now stepped until it sleeps (6 s at the most). In the pane: 27 of 28 batched, none awake.
- **The bots' frame in parts** (`?diag`, the report's `visualsParts`): the bodies lying (`corpses`), then each man's placing, his merge and shadow switch, his gait and state, his animation step (the mixer, the hips' twist) and what follows it (his matrices, aim bend, flinch, canopy). In the pane (visuals 1.6 ms): step 0.61, corpses 0.25, post 0.13, place 0.11, mergeShadow 0.08, gait 0.05; the rest is the dead and seated men's paths, not timed apart.

### Round 15, the owner's A/B run (Berlin, M1 Max, 120 Hz)

Noise -0.2 (-0.4..0.7), the quietest run yet. Rest batch 2.0 (1.5..2.7), mean 1.8; soldier merge 1.0 (0..2.3), mean 1.6; batched trees hidden 0.1 (-1.0..1.8), mean 0.2. Bodies: 38 of 41 batched, none awake, none moving, baked at a median 3.1 s. `sim` 6.4 ms: visuals 2.3 (step 0.9, corpses 0.5, place 0.2, gait 0.2, post 0.2, mergeShadow 0.1), fxTicks 1.7, world 1.3 (players 1.1), ai 0.8, afterSim 0.3. Draw 7.1 ms, present 1.4; the frame 19.1 ms, paced to 40.

## Round 16 (2026-11-20): the hiding of batched trees taken out

Nothing measurable in the owner's run nor in the pane: taken out of rest-batch.js, its three callers and the A/B run (the owner's rule: what does not measure goes). The A/B run is now the noise, the rest batch and the soldier merge, about a minute.

### Published (2026-11-20, the owner's request): version fe578201

Rounds 10-16 live on 1942reforged.com (`npm run build && npm run deploy` in `tools/bf1942-models/deploy`): the rest batch (bodies, severed parts and kits at rest), bodies batched once they lie still, the whole-body shadows of seated and unmerged men, the ragdoll fixes, particle culling, the diagnostics' breakdowns and the A/B run; the driven hull merge and the batched-tree hiding gone. 14 files uploaded; rest-batch.js, vehicle-detail.js, bot-visuals.js and map.html read back from the live site byte for byte. A live Berlin round with 64 bots ran 35 s with no error, the batch drawing (`at rest` in `draws by`).

## Far men in a wrong, shiny coat (2026-12-09)

Reported: US Marines sometimes drawn with a metallic-looking texture, right again up close. The merged far men (`bot-merge.js`, past 15 m) paint one atlas from the parts' pictures and keep it. Two ways it went stale: a picture still loading drew nothing into the atlas, and a level skin (`level-skin.js`) hands the material another `map` after the merge, which `intact` did not notice. Now a man whose pictures have not arrived is drawn unmerged and tried again 3 s later, and a part whose `map` changed since the merge rebuilds it. Not seen in the game by Claude; the owner checks. `?botmerge=0` turns the merge off, to tell whether it is the cause.
