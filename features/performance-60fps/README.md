# Why 64-bot matches sat at 30 fps

**Status:** measured and fixed 2026-12-09 in `viewer-4x`. Published 2026-12-09 (see the end).

Players reported 30 fps or less in 64-bot matches (`?botCount=64`) on
gaming PCs, 30-40 fps on some levels with no bots, and the island levels as
the worst. Earlier performance rounds had each found small savings. This
pass measured the frame, found a whole-game cause the earlier rounds could
not see, fixed it and the island-specific cost, and ranks what is left.

## The short version

- **The whole-game cause was the frame pacer** (`frame-pacing.js`, on by
  default as OPTIONS > VIDEO > FRAME PACING). It holds frames to a whole number
  of screen refreshes. On a 60 Hz screen a frame that costs 16.5 ms instead of
  16 ms is held to every second refresh, so the game drops straight from 60 to
  30 fps. On Wake with 64 bots it held **30 fps** where the same scene drawn
  unpaced ran **54**. On 120-240 Hz screens it cost 15-35 % at every load,
  even with no bots: on a 144 Hz screen, 7.5 ms frames were held at 72 fps
  where unpaced they ran 87.
- **Why earlier rounds missed it:** every measuring tool ran unpaced. `?shots`,
  which every harness and test page uses, turns pacing off
  (`map.html`, `params.get('pace') ?? (params.has('shots') ? 'off' : 'auto')`),
  and the in-game benchmark suspends the pacer for its run (`bench.js`
  `pacer.suspend(true)`). So every number taken was the unpaced frame rate,
  and every saving taken there was a millisecond or two of a frame the pacer
  then rounded to 30 anyway. Players got the paced rate.
- **Fix:** the pacer holds a beat only when it costs (almost) no frames. If the
  beat is more than 1.2 times the interval the frames would arrive at unpaced
  (the mean cost, or one refresh, whichever is longer), it draws every callback
  instead, until the beat comes back under 1.08 times that. The OPTIONS
  switch and `?pace=` are unchanged.
  - **Wake, 64 bots, 1920x1080, 60 Hz, players' default: 32.6 fps before,
    48.7-52.8 after.**
  - Where frames already fit the beat, nothing changes: Wake with 32 bots
    went from 56.3 to 58.9 fps (both paced at 60), and El Alamein with 64
    bots from 59.6 to 59.3.
- **Second fix, the island cost:** the sea's planar reflection
  (`water-reflection.js`) draws the world a second time whenever the sea is
  in view, which on an island level is most of the time. On Wake with 64
  bots and the sea in view it cost 5.5-5.9 ms of CPU a frame: **44-45 fps,
  against 59 with it off**. It is now drawn every second frame (the sea
  keeps the last one, projected through the camera it was drawn from), and
  the world's pass skips its own walk of the scene on a frame the
  reflection just walked it. **Same view after: 53.2 fps** (48.4 drawing it
  every frame, 56.6 with it off).
  - **Looks trade:** moving things in the reflection lag by one frame.
    Under the waves' distortion this was not visible here.
    `?waterreflectevery=1` draws it every frame.
- **Third fix, a GPU cost for 4K players:** the post chain's 4x MSAA
  half-float target was dropped only for a pixel ratio of 1.75 or more. A 4K
  monitor at 100-150 % Windows scaling kept it. On this Mac it took Wake from
  60 fps to 34 at 3840x2160 with no bots. Screens of 7 MP and up now go
  without it, as retina ones already did. 2560x1440 and 3440x1440 keep it.
  `?postaa=1` brings it back.
  - **Looks trade:** at 4K, edges lose MSAA. The chain's own edge handling and
    the pixel density carry them, as on a retina Mac.
- **What is left is CPU on the main thread.** It is ranked below. At 64 bots
  on Wake a frame costs about 15.5-18 ms of main thread, so this Mac lands
  around 50 fps, not 60. The next steps are structural: fewer scene nodes per
  bot, or the simulation moved to a worker
  ([bot-performance-plan](../bot-performance-plan/README.md), Phase 2).

## How it was measured

- **Machine:** Apple M1 Max, the Claude desktop app's built-in Chromium.
- **Screen and view:** a 60 Hz screen. The viewport was emulated at
  1920x1080 (and 2560x1440 or 3840x2160 where stated) with `?dpr=1`, like a
  PC monitor.
- **Page:** muted, `map.html?...&shots=1&nopreserve&noaudio&sound=off&perf=1`.
  `&pace=auto` gives the players' pacing, because `?shots` alone turns it off.
- **Run:** deployed with "Choose your class", then `__deploy.spawn()`. 12 s to
  settle, then 10 s measured.
- **Part timings:** `__perfFrames`, the page's own `?perf=1` timers.
- **CPU profiles:** the JS Self-Profiling API (`new Profiler`). It needs the
  page served with `Document-Policy: js-profiling`, so a copy of
  `serve_viewer.py` with that header ran on port 5275.

The python `http.server` on 5274 sends no cache headers, so after an edit the
browser kept running the old module. Every before/after here was taken on a
server that sends `no-cache` (`serve_viewer.py`).

## Ranked: what the frame costs

The frame budget is 16.7 ms. Wake, 64 bots, 1920x1080, players' default
settings, before the fix.

| # | Cause | Cost | Fixed? |
|---|---|---|---|
| 1 | Frame pacer rounding a 16-18 ms frame up to 33.3 ms (60 Hz screen); 15-35 % lost on high-refresh screens at any load | 15-17 ms of every frame (30 fps against 49-54) | **Yes** |
| 2 | Drawing the world (the CPU side of `renderer.render`: the scene walk, culling, ~650-950 draw calls, the 4096 sun shadow map) | 9.5-10.5 ms at 64 bots, 6-7 ms with none | Not this pass |
| 3 | The world tick (bots, soldiers, vehicles, body world) at 30 Hz | 5-7 ms of a frame (10-14 ms a tick) on Wake; about 3 ms (6 a tick) on El Alamein | Not this pass |
| 2b | Island levels, sea in view: the water reflection draws the world again | 5.5-5.9 ms (44-45 fps against 59) | **Yes**, to about 1 ms (53.2 fps) |
| 4 | MSAA 4x half-float target at 4K-class sizes with a pixel ratio under 1.75 (GPU) | 60 -> 34 fps at 3840x2160 here | **Yes** |
| 5 | Allocation | 55-110 MB/s (El Alamein 64 bots 54-58, Wake 89-105) | Not this pass |

### 1. The frame pacer (fixed)

Live, Wake with 64 bots at 60 Hz:

| | fps | median frame gap | pacing |
|---|---|---|---|
| Before (pace auto) | 32.6 | 32.4 ms | held at 30 |
| `?pace=0` (no pacing) | 54.3 | 17.8 ms | off |
| After (pace auto) | 48.7-52.8 | 18.1-19.5 ms | loose: draws every callback |

At 30 fps every frame carries a whole 30 Hz world tick, so its cost went up
(CPU 16.4-17.2 ms paced against 14.4-15.6 unpaced). Its tries at 60 then
failed, and it waited longer each time (`probeWait` had reached 20 s).

High-refresh screens could not be tested here, so `frame-pacing.js` was run
under node against a simulated screen (scratch model). Each drawn frame
blocks the thread for its cost, which is base + per-tick cost ± noise, and the
next callback is the first refresh after that.

Simulated drawn fps:

| Load (mean frame) | Screen | Old pacer | New pacer | Unpaced |
|---|---|---|---|---|
| no bots (7.5 ms) | 120 Hz | 99.1 | 105.3 | 105.3 |
| no bots (7.5 ms) | 144 Hz | 72.7 | 87.1 | 87.3 |
| no bots (7.5 ms) | 240 Hz | 81.4 | 112.3 | 112.6 |
| 32 bots (~13 ms) | 120 Hz | 40.4 | 52.4 | 52.4 |
| 32 bots (~13 ms) | 144 Hz | 48.4 | 56.9 | 57.1 |
| 64 bots (~16.5 ms) | 144 Hz | 36.7 | 47.9 | 48.3 |
| 64 bots (~16.5 ms) | 165 Hz | 41.4 | 51.2 | 51.5 |
| 64 bots (~19 ms) | 120 Hz | 31.0 | 41.5 | 43.2 |

The model is stricter than Chrome at 60 Hz: it shows 30 for 16.5 ms frames
either way, where Chrome on this Mac delivered 49-54. The live table above is
the 60 Hz answer.

This is likely behind the "30-40 fps with no bots" reports too. A no-bot
frame here costs 6-8 ms of CPU. If a player's machine costs 12-17 ms (ANGLE
on D3D11 may well cost more per draw call than Metal, but that is not
measured), the old pacer held it at 30-40 on 60 and 120 Hz screens. A
player's `__framePacing()` output, or the OPTIONS > VIDEO performance panel,
from a Windows machine would confirm it.

The new rule keeps the even beat only where it costs at most about 8-20 %
of the frames.

**What this gives up, for the owner to judge:**
- Under load on a high-refresh screen, pacing is now in effect off. The
  frames arrive as unevenly as unpaced ones: in the simulation the spread of
  frame gaps is 4-6 ms, where the old beat held it to 1-2 ms.
- The pacer was built because uneven 30-40 fps frames felt like hitches on a
  120 Hz screen.
- The OPTIONS switch can no longer bring back the old even-but-slower beat.
  `?pace=40` (a fixed rate) still can.

The direction follows the choice made on 2026-11-20: hold 60 and let a frame
slip, rather than a steady 40.

`tests/test_frame_hitches.py` `test_pacing_never_costs_frames` holds it: a
144 Hz screen with 7 ms frames. The old pacer drew 73.8 fps there against
94.6 unpaced, and the test failed on it. The test needs the paced rate to be
within 3 % of unpaced.

### 2. Drawing the world

Wake, 64 bots, one `renderer.render(scene)` costs 5-10.7 ms of CPU (it varies
with the view). Of that:

- **The scene walk** (`updateMatrixWorld`, about 26,000 nodes): 1.6-2.0 ms.
  The bots' rigs are 14,850 of those nodes (about 232 per bot) and the level
  12,000.
  - *Tried and reverted:* composing a node's matrix only when it moved. Right
    after a frame the walk did no composes and no multiplies, and still took
    1.7 ms. The cost is visiting the nodes, not the math.
- **Culling and lists** (`projectObject`): about 1.3 ms.
- **Draw calls** (`renderObjects` and `setProgram`): about 2-3 ms for 650-950
  draws.
- **The sun's 4096 shadow map:** 144 draws, about 0.7 ms of CPU
  (`shadowMap.autoUpdate` off for the comparison).
- **The post chain:** cheap on the CPU (under 0.3 ms for ~22 passes), all but
  three of them at half size or less.
- **The late-effects pass:** 0.15 ms. It hides the world first.
- **The water reflection:** see "The island cost" below. It is gated to while
  the sea is in view (an occlusion query on the sea's own draw). The deploy
  view on Wake looks inland, so the runs in the tables above do not include
  it.

### 2b. The island cost: the sea's reflection (fixed)

Wake, 64 bots, 1920x1080, players' default, the soldier on the beach facing
the sea (`__mouseLook` until `__waterReflect().stats.seaSeen`):

| | fps | `draw` part | median frame gap |
|---|---|---|---|
| Before: reflection every frame, its own walk and the world's | 44.0-44.8 | 13.5 ms | 22.4 ms |
| Reflection off | 56.6-58.8 | 8.5-9.2 ms | 16.9 ms |
| One walk, reflection every frame (`?waterreflectevery=1`) | 48.4 | 12.1 ms | 20.2 ms |
| After: one walk, reflection every second frame | 53.2 | 10.2 ms | 17.9-18.7 ms |

Taken apart:
- **The reflection pass:** 5.9 ms of CPU.
- **Its walk of the scene's 26,000 nodes:** 1.8 ms of that 5.9. The world's
  pass walked them again right after, and nothing between the two passes moves
  anything (`underwater.tick`, the late-effects hides and `mgFeel.beforeWorld`
  only set visibility and clip planes).
- **The bots in the reflection:** 0.8 ms.
- **Bots kept:** they stay in the reflection; a soldier at the waterline
  should be reflected.

The skipped walk is the world pass's, not the reflection's, so nothing is
drawn from a matrix older than this frame's.

### 3. The world tick

- **Wake, 64 bots:** `sim` was 5-7 ms a frame against about 3 on El Alamein.
  - The extra is vehicles and bodies: `w:players` 1.2-1.9 ms, `w:bodyWorld`
    about 1 ms, `vehicleTick` 0.8 ms, the aircraft integrators.
  - The AI was 0.8-1.4 ms a frame.
  - The island maps carry more live vehicles (landing craft, carriers,
    parked aircraft), and that is the "islands feel worse" part.
- **`body-contact.js` `probe`:** 3.4 ms a frame in one profile, but timed
  directly over 60 s it was 0.2-1.4 ms a tick. A burst at the start (craft
  waking as bots board), not a steady cost. Each of a part's vertices is
  tested against every face of the other part, so a grid over the face layer
  would cut the bursts if they ever matter.

### 4. MSAA at 4K (fixed)

Wake, no bots, `?pace=0`:

| Size | MSAA | fps | CPU |
|---|---|---|---|
| 3840x2160 | on (`postaa=1`) | 34.3 | 9.6 ms |
| 3840x2160 | off | 60 (vsync) | 7 ms |
| 2560x1440 | on | 60 (vsync) | 7 ms |

A 1440p monitor keeps MSAA: at that size it is not the limit here.

### 5. Allocation

- **Rate:** 55-110 MB/s of JS heap growth (Wake more than El Alamein).
  `usedJSHeapSize` was sampled every 20 ms and the rises summed, so this is a
  floor.
- **What it costs:** that is several minor collections a second, each a
  millisecond or two. It is a source of single-frame hitches rather than of
  the average.
- Not traced to its makers this pass.

### Smaller things found

- **`smoke-ribbon.js` `streakTexture`:** builds a 512x128 texture pixel by
  pixel the first time any contrail or rocket trail starts, which freezes the
  main thread for about 0.4 s in the middle of a match. It is built once and
  then cached. Building it during the load, or as a smaller texture, would
  remove the hitch.
- **El Alamein's first 20 s:** three's `WebGLGeometries.update` showed 4.6 ms
  a frame there. The buffer uploads in steady play were 206 KB a frame, so
  this was the warm trickle (`warm-trickle.js`) uploading the level after the
  deploy, not a steady cost.

## Are the overlay's `cpu` and `gpu` numbers trustworthy?

- **`cpu`:** yes. It is the frame callback's own time (`mainLoop`), and it
  agrees with the profiler and the part timers within a millisecond.
  - The parts split differently from the profiler (`sim` 5.1 / `draw` 9.3
    against the profiler's `simulate` 7.6 / `draw` 6.3), because the
    profiler's `simulate` includes the body world that the part timers count
    under `world`.
- **`gpu`:** no, not on this Mac. It read 20-33 ms on frames shown at 52-60
  fps, and 31-50 ms at 4K while the frame rate showed the GPU keeping up. That
  matches the earlier note that ANGLE's Metal timer reads high
  (`frame-pacing.js`, the 2026-11-19 entry). Read it only for differences on
  one machine, never as a frame cost.
  - Not checked: whether the timer queries themselves cost anything
    (`?gputimer=0`).

## What changed

- `tools/bf1942-models/viewer-4x/frame-pacing.js`:
  - `LOOSE_ENTER` / `LOOSE_LEAVE` and the `loose` state: a beat that would
    cost frames is not held.
  - `stats().mode` reads `loose` while it applies.
  - The FPS readout shows no "paced" target then.
- `tools/bf1942-models/viewer-4x/map.html`:
  - post-chain MSAA off for screens of 7 MP or more (`bigScreen`), as for
    retina (checked: `?dpr=1.5` on this 3200x1800 screen gives a 2880x1620
    target with 0 samples);
  - the world's pass skips its scene walk on a frame the water reflection
    drew.
- `tools/bf1942-models/viewer-4x/water-reflection.js`: `WATER_REFLECT.every`
  (2), `?waterreflectevery=`.
- `tools/bf1942-models/tests/frame_hitch_harness.mjs` and
  `tests/test_frame_hitches.py`: `test_pacing_never_costs_frames`.

## Left, and why

- **The world's draw on the CPU (2).** The next real step is fewer nodes:
  - a bot's rig is about 232 scene nodes;
  - static props could be merged into the static batches;
  - draw calls are 650-950.
  Each is a rework of its own module, not a switch.
- **The tick (3).** Moving the simulation into a worker
  ([bot-performance-plan](../bot-performance-plan/README.md), Phase 2) is the
  structural fix. It would take 5-7 ms off Wake's main thread at 64 bots.
- **Allocation (5) and the contrail texture hitch:** small, listed above.
- **The reflection could be cheaper still:** it could leave out the bots
  (0.8 ms) or the small statics. Both are looks choices, so they belong on
  the VIDEO setting.
- **Not measured here:**
  - a Windows PC, a real 120-240 Hz screen and a discrete GPU;
  - Midway, Guadalcanal and Iwo Jima: only Wake was run for the islands;
  - Berlin: El Alamein was the inland level.
  The high-refresh numbers come from the simulation above.
- **Measurement tooling should measure what players get.** `?shots` turns
  pacing off and the benchmark suspends it; adding `&pace=auto` to a
  harness URL measures the players' path.

## Frame pacing off by default (2026-12-09)

Asked after this pass: frame pacing should not be on by default for anyone,
since it usually costs frames. OPTIONS > VIDEO > FRAME PACING now defaults to
off.

- **The stored key is new.** Settings are saved as a whole object, so the old
  `framePacing` key held `true` for every player who had ever saved a video
  setting, and a new default would not have reached them.
- **What it is now:** `paceFrames`, default `false` (`video-settings.js`).
  The old key is not read.
- **The cost:** a player who had turned pacing on on purpose has to turn it on
  again.
- **The row's text** now says what the pacer does since the fix: even frame
  gaps only where they cost no frames.
- **`?pace=` in the address still wins.**
- **Test:** `tests/test_graphics_presets.py`
  `test_frame_pacing_is_off_by_default_and_an_old_stored_on_is_ignored`.

**Published 2026-12-09** (Worker version 05d1fd0c): the six changed files
(`frame-pacing.js`, `water-reflection.js`, `video-settings.js`,
`video-apply.js`, `ui/options-modern.js`, `map.html`) were read back from
1942reforged.com byte for byte.

## What each element costs (2026-12-09, after the fixes)

Wake, 64 bots, 2560x1440, pixel ratio 1, `?pace=0`, M1 Max. Each element was
switched off and on in the same match, two rounds of 2.5 s windows each, and
the frame-time difference averaged. Noise is about ±1 ms, so anything under
that reads as "no measurable cost".

| Element | Frame time it costs | Where |
|---|---|---|
| **Bots, all in** (64 against 0 bots) | **12-14 ms** | the main thread |
| - their simulation: soldier physics (`w:players`) 2.0, the world step they drive (bodies, vehicles, rounds) 3.1, AI decisions 1.5 | 7 ms | CPU |
| - drawing them (`bot-renderers` hidden) | 5.1 ms frame, 3.9 ms CPU | CPU |
| - posing them (animation, `bodies`) | 1.6 ms | CPU |
| Water reflection, sea in view (after the fix) | 2.8 ms (48.4 fps against 55.8) | CPU |
| All post-processing | 2.3 ms (43 fps against 47.6) | GPU (no CPU saving) |
| - of which bloom | 0.5 ms | GPU |
| Sun shadows (drawn every second frame) | 0.2 ms | both |
| Ambient occlusion, volumetric fog and shafts, height fog | under the noise | GPU |
| Grass, dynamic light, tracers | under the noise | |
| Explosions: two tank shells a second, or two bombs a second, in front of the camera | under the noise (frame 22.9-23.2 ms against 23-24.8 without) | |

What the bots consist of, 64 of them:

| | Total | Per bot |
|---|---|---|
| Scene nodes | 13,785 | 215 |
| Meshes | 3,984 | 62 |
| Skinned meshes | 744 | 11.6 |
| Bones | 4,777 | 75 |
| Draw calls | 204 | 3.2 |

Most bots are far away and already batched (`bot-merge`, "far"). The cost is
walking, culling and skinning all those nodes, not the draw calls. The AI's
own thinking is the smallest part, 1.5 ms of the 12-14.

Not measured:
- **Sound:** every run was muted.
- **The GPU on a gaming card:** this Mac's GPU timer cannot be trusted, so
  the GPU rows above are frame-rate differences.

## Bots drawn by what the player sees (2026-12-09)

Asked for: do not draw bots that cannot be seen (behind the camera, behind
buildings and hills, far off), without making them look wrong through a
scope, and keep the shadows of close men behind the player.

**What the bots' draw actually was.** Most bots on foot were already culled
(the view, a 600 m draw range, merged into one draw past 15 m, posed every
fourth frame out of sight). The cost was elsewhere. On Wake with 64 bots,
24 of the 106 groups under `bot-renderers` held 3,471 of the 3,476 nodes
drawn: the **seated men** in boats, landing craft and parked planes. Each one
had about 145 nodes and 35 meshes, and each was drawn and walked every frame
at any range (out to 979 m) and behind the camera. Seated bodies had no
cull at all.

### What changed

1. **Seated men are culled like men on foot** (`bot-visuals.js`
   `wrapSeatDraw`, `seatInSight`; `seat-body.js` `step(..., { animate })`).
   - A seated body's parts now sit under one `seat-draw` group. That group is
     hidden and left out of the matrix walk when the man is out of the view
     or past the draw range. A 5 m sphere gives the margin a fast hull needs.
   - `seat.scene.visible` still means "drawn in his seat" to the hit test and
     the spectator.
   - While he is out of sight he is moved onto his seat every frame, but his
     pose steps only every fourth frame.
   - His hit capsules are brought up to date before every hit test. Checked
     live: on all 23 hidden seated men, the capsules matched the drawn pose's
     to 0 m.
   - `?seatcull=0` turns it off.
2. **The thinning ranges follow zoom** (`zoomScale2`). Merging, small parts,
   half-rate posing, the MG 42 hand and shadow detail all go by
   `distance x tan(fov/2) / tan(57 deg / 2)`. A man 200 m off through a 4x
   sight is treated as 50 m off, so he is drawn on his parts and posed every
   frame. A wider field of view never stretches the ranges.
3. **Close men behind the camera keep their shadow** (`shadowOnlyRig`). A man
   on foot outside the view but within 15 m is drawn into the sun's shadow
   map only (`SHADOW_ONLY_LAYER`), and only while sun shadows are on. Before,
   the view's cull took his shadow with him. This is a fix to the look, and
   it costs a little. `?botbehindshadow=0` turns it off.

### Numbers

Wake, 64 bots, 1920x1080 at 60 Hz, `?pace=0`. Seat cull on against off,
alternating 3 s windows, 4 rounds each:

| | Seat cull off | Seat cull on |
|---|---|---|
| Bot nodes drawn | about 2,600 | about 200 |
| CPU per frame | 15.6 ms | 13.4 ms |
| Draw (main thread) | 8.5 ms | 6.9 ms |

Both runs sat at 60 fps, the screen's cap, so the gain shows as headroom.
Afterwards, drawing every remaining bot cost 0.6-0.9 ms a frame (whole
`bot-renderers` hidden against shown).

### Occlusion (behind buildings and hills): measured, not built

- **How much is blocked:** from soldiers' eye height at 17 spots on land,
  looking four ways, 3.2 of the 3.8 bots in a view were fully blocked
  (terrain alone, 1.7). The blockers were huts, sandbags and the ground.
- **What it would save:** after the seat cull, all bot drawing costs
  0.6-0.9 ms.
- **What it would cost:** a sight ray costs 0.018 ms, so testing the
  in-view bots costs about 0.3 ms a frame.
- **The risk:** collision meshes do not match what is seen. Windows, fences,
  camouflage nets and foliage stop a ray where the player can see through.
- **Decision:** not built. Worth revisiting only if bot drawing grows again.

### Hits do not depend on drawing

A bot nobody sees still moves, thinks, fights and is hit on his real body.
Hits use capsules read from his bones, brought up to date on demand
(`capsulesOf` and `freshMatrices`). Undrawn men skip only the draw, the
matrix walk and most of their pose steps, never the simulation.

Tests: `tests/test_bot_draw_cull.py`.

## Second round: layout reads, garbage, hidden rigs (2026-12-09, not deployed yet)

Profiled in headless Chrome (Wake, 64 bots, the page's own JS Profiler and
the DevTools heap sampler), then the same match run against the live files.

### What changed

- **Collision garbage halved.** `body-contact.js` `probe` called the face
  test with eighteen numbers for every face of every probed vertex. Not
  inlined, V8 boxed each one: 90 MB/s of the match's 158 MB/s of
  allocation. The test's first two rejections (end in front of the plane,
  start not in front) now run inline, so most faces never make the call.
  Same results (`test_body_contact`, `test_contact_response`). Allocation is
  now 78 MB/s, which means fewer and shorter collector pauses: the stutters,
  not the average.
- **No layout read per frame.** The minimap's rect (`modern-hud.js`), the
  HUD's scale (`ui/hud-modern.js`), the name tags' stage size
  (`nametag-layer.js`) and the vehicle panel's canvas height
  (`vehicle-detail.js`) were read from the DOM every frame after the HUD
  had written to it, which made the browser lay the page out again. They are
  kept until the window is resized (a zero size is never kept).
- **Dead and seated bots skip their matrix walk.** The `lodMatrices` skip
  was only installed for a man who had been alive on foot; a bot who spawned
  straight into a seat, or died, walked his hidden rig every frame. Bot
  matrix walk 0.95 -> 0.33 ms.
- **Contrail texture built at load, twice as fast.** `smoke-ribbon.js`
  `streakTexture` was built on the first shot (a 50 ms hitch); now at
  setup, in 22 ms, byte for byte the same picture.
- `bot-merge.js` records how long building a far bot's one-draw mesh takes
  (`__botMerge().buildMs`, `buildMax`): about 220 ms over a match, most of it
  the first build of each kit (up to 75 ms), the rest taken from the cache.

### Numbers

Four alternating 20 s runs, live files against these (headless, capped near
60 fps, so CPU busy time is the measure): busy 22.9 / 22.8 ms before,
22.7 / 22.3 ms after; draw 14.4 / 13.4 -> 13.1 / 12.2 ms. The average moves
1-2 %, inside the noise of a 64-bot fight; the gain is in fewer collector
pauses and layout passes, which show as hitches more than as fps.

### What is left, biggest first

- **Draw walk:** three.js visits ~4,800 visible level nodes a frame
  (`projectObject` 10 %), most already drawn merged on layer 28. Hanging
  merged subtrees off the scene would remove most of it, but every system
  that finds statics by walking the level (spawners, vehicle roots, damage)
  would need to know.
- **Vegetation draws:** about 200 per-tree draws on Wake (leaf meshes and
  their depth copies, which the static batch skips).
- **Bot simulation:** the far-bot merge sync and the per-bot animation are
  ~18 % of the frame with 64 bots.
