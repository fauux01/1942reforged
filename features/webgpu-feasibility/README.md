# WebGPU feasibility: would `WebGPURenderer` make the game faster, and what would the port cost?

The owner, 2026-12-04, after a tester said the game would run smoother on
gaming PCs: is WebGPU better, and how big a job is converting the whole
project? This folder measures it before anyone commits to a port. Nothing in
the live game was changed.

Every number here is from the owner's Mac: Apple M1 Max, Chrome 158, headless
on the Metal GPU, vsync and the frame cap off. Windows (Direct3D 12 under
WebGPU, Direct3D 11 under WebGL) was not measured. The results could differ
there, so read "Open" before treating them as universal.

## The short answer

- **Recommendation: not now.**
  - The frame is CPU-bound.
  - Draw submission, the part WebGPU makes cheaper, is about 2 ms of a 14 ms
    frame.
  - At the game's draw counts (about 450-850 a frame), WebGPU's lower cost per
    draw only just pays for its higher fixed cost. The measured saving is
    0-0.6 ms, inside the spread between runs.
  - WebGPU also read more GPU time on the same view: 2.2 ms against 1.25 ms.
    The two renderers are timed differently, so this is indicative only.
  - The port is about 3,400 lines of GLSL plus 42 shader patches, rewritten in
    TSL. Estimate: 2-4 months, most of it checking the look by eye.
- **What would help instead** is on the WebGL side, and it helps any renderer:
  - fewer scene nodes for three.js to walk;
  - shared static materials with instancing;
  - one skin per bot.

  See "What to do instead".
- **On the three levels tried, the upgrade from r169 to current three.js is
  small:**
  - one crash (`audio-krate.js`);
  - one shader that fails to compile (`sky-fade.js`, cube-sky levels only);
  - one sky that turns the other way (Berlin's yaw).

  It is a few days' work, and worth doing on its own merits sooner or later.

## 1. Where the frame goes today

`node tools/bf1942-models/bench_63.mjs --map kursk --runs 1` (63 bots, warm
60 s, measure 30 s). Single runs, so each number is one sample.

| run | fps | frame ms | p99 ms | 1% low fps | JS ms | draws | draw part ms |
|---|---|---|---|---|---|---|---|
| 1920x1080 | 65.1 | 13.6 | 41.0 | 9.7 | 13.0 | 489 | 7.30 |
| 960x540 (a quarter of the pixels) | 77.4 | 11.9 | 32.9 | 17.6 | 11.4 | 486 | 6.22 |
| 1920x1080 with `--profile` | 61.0 | 14.9 | 39.8 | 13.5 | 14.4 | 501 | 8.03 |

These differ from the brief's 2026-12-04 run (55.6 fps, 14.6 ms, draw
9.43 ms, about 585 draws). The fight is not identical run to run, and other
sessions changed the page during the day. Two more pairs would make the
numbers firmer. The conclusion below does not depend on the exact figures.

**CPU-bound, not GPU-bound.**
- Main-thread JavaScript is 13.0 ms of a 13.6 ms frame.
- A quarter of the pixels saved only 1.7 ms. That is the most the GPU's fill
  could be costing.
- The page's own GPU timer reads 20-23 ms a frame, longer than the whole frame
  at 92 fps, so on ANGLE/Metal it is not a per-frame figure. It is not used
  here.

**The "draw part" is more than drawing.** It is the time from `drawAt` to the
end of `draw3d` in `map.html` (6084-6175). It covers:
- the sun-shadow pass (`gfx-lab.js`);
- the water reflection;
- the scope;
- the main `renderer.render`;
- the post chain (`post-fx.js`).

Each pass walks the scene again.

**What the profile says** (DevTools sampler, 1 ms, over the 30 s measure, as
a share of main-thread time; 1 % is about 0.14 ms):

| bucket | share | about | a renderer swap changes it? |
|---|---|---|---|
| three.js scene graph: `projectObject` 8.3, `updateMatrixWorld` 7.6, `multiplyMatrices` 3.7, `traverse` 3.0, `setFromRotationMatrix` 1.4, `updateWorldMatrix` 0.8, `traverseVisible` 0.7, `compose` 0.7 | 26 % | 3.8 ms | No. `WebGPURenderer` walks, culls and updates the same `Object3D` tree. |
| three.js submission: `renderObject` 3.4, `toArray` 3.2, `renderBufferDirect` 2.3, `setProgram` 0.9, `refreshMaterialUniforms` 0.9, `upload` 0.9, VAO binds 1.3, `arraysEqual` 0.5, `setValueV4f` 0.5 | 14 % | 2.0 ms | Yes. This is what WebGPU makes cheaper. Even halved, it saves about 1 ms. |
| the rest of three.module.js | 11 % | 1.6 ms | partly |
| the game's own JS: AI, world, bots' bodies, audio, HUD, trees' `onBeforeRender` | about 45 % | 6.5 ms | No |

Chrome runs WebGL calls as fast API calls. Their time is counted in the
calling three.js function's self time, which is why the submission bucket
includes them.

## 2. The pilot: one level, stock materials, three renderers

`pilot/pilot.html`, run by `pilot/pilot_run.mjs`. It loads Kursk's
`scene.glb` (8,680 meshes), gives every mesh its own stock
`MeshBasicMaterial` (the game's statics each have their own material too), and
renders a fixed view. Each renderer runs in a fresh headless Chrome at
1920x937, 300 frames after a 60-frame warm-up. All three are three.js r186.1
from `ww2-game/port/node_modules`, so the comparison is renderer against
renderer, not version against version.

- `webgl`: `WebGLRenderer`.
- `webgpu`: `WebGPURenderer` on the `WebGPUBackend`. This was checked on every
  run; it did not fall back to WebGL.
- `webgpu+bundle`: the level inside a `BundleGroup` (a WebGPU render bundle).
- `gpugl`: `WebGPURenderer` with `forceWebGL`. This is the TSL-to-WebGL2 path
  that would serve browsers without WebGPU.

The draw count was swept by moving the far plane. CPU is the median time
spent inside `render()`. GPU is a timer query: `EXT_disjoint_timer_query_webgl2`
for `webgl` (every frame), WebGPU timestamps for the others (every 4th frame).

| view | draws | webgl CPU / GPU | webgpu CPU / GPU | webgpu+bundle CPU / GPU | gpugl CPU / GPU |
|---|---|---|---|---|---|
| sky (nothing drawn) | 12 | 4.5 / 1.8 | 5.1 / 3.5 | 2.6 / 4.2 | 4.0 / 3.1 |
| spawn, far 60 | 164 | 4.4 / 2.1 | 5.1 / 3.4 | 2.6 / 1.4 | 5.6 / 3.1 |
| **spawn, far 120 (the game's range)** | **476** | **6.7 / 2.5** | **6.4 / 1.9** | 2.3 / 2.1 | 5.6 / 6.5 |
| spawn, far 300 | 2,565 | 15.8 / 3.2 | 13.5 / 3.9 | 2.9 / 3.4 | 13.4 / 6.3 |
| spawn, far 800 | 6,138 | 32.1 / 4.2 | 27.6 / 5.2 | 3.5 / 11.5 | 24.8 / 14.9 |
| the whole level | 11,173 | 55.2 / 6.7 | 34.5 / 11.8 | 2.2 / - | 45.2 / 35.2 |

The 476-draw point, run again in interleaved pairs, with CPU / GPU in ms:

| renderer | run 1 | run 2 | run 3 | run 4 | run 5 |
|---|---|---|---|---|---|
| webgl | 6.7 / 2.5 | 5.7 / 1.30 | 5.1 / 1.25 | 4.6 / 1.25 | - |
| webgpu | 6.4 / 1.9 | 4.6 / 2.22 | 5.2 / 2.20 | 4.8 / 2.22 | 4.2 / 2.20 |

A straight-line fit of CPU against draws, from 12 to 6,138 draws:

| renderer | per draw | fixed | at 500 draws |
|---|---|---|---|
| webgl | 4.5 us | 4.2 ms | 6.5 ms |
| webgpu | 3.7 us | 4.6 ms | 6.5 ms |
| gpugl | 3.3 us | 4.4 ms | 6.1 ms |

What this says:
- **WebGPU saves about 0.85 us a draw, but starts 0.4 ms higher.** The two
  cross near 500 draws, which is where the game is.
  - At Berlin's 750-850 draws the saving would be about 0.3 ms.
  - Only past a few thousand draws does it win clearly: 34.5 against 55.2 ms
    at 11,000.
  - The repeat runs agree. At 476 draws WebGPU's median is about 0.5 ms
    lower, inside the 1 ms spread between runs.
- **WebGPU's GPU time is higher** at every point but one: 2.2 against
  1.25 ms at 476 draws, and nearly double on the whole level. The WebGL2
  fallback (`gpugl`) is worse still on the GPU: 35 ms on the whole level.
- **The 4.2-4.6 ms "fixed" cost is the walk over 8,680 meshes.** Both
  renderers pay it, even looking at the sky. It is the same kind of cost as
  the game's 3.8 ms scene-graph bucket.
- **Render bundles are flat, about 2.5 ms whatever the count. That is not a
  fair comparison for a game.**
  - A `BundleGroup` is recorded once. Its list of objects, culled for the
    camera at that moment, is kept until `needsUpdate` is set.
  - With a moving camera it must be re-recorded, which costs the full price.
    Otherwise it is recorded unculled, and then the GPU pays: 11.5 ms at
    far 800.
  - On replay, r186 still refreshes each recorded object's uniforms when its
    nodes change (`Renderer._renderBundle`), so per-object shading keeps
    working. What stays frozen is which objects are in the bundle and the
    culling.
  - Bundles could hold the merged static cells (`static-batch.js`). Those are
    already few draws under WebGL.
- **The pilot calls `render()` once a frame; the game renders five or so
  passes:** shadow, reflection, main, post and scope. WebGPU's higher fixed
  cost would be paid in each pass, so the crossover near 500 draws is, if
  anything, optimistic for WebGPU.
- **Treat the GPU columns as indicative.** They come from two different
  timing methods. The WebGL timer on ANGLE/Metal is the same extension whose
  in-game reading was set aside in section 1. The bundle readings jump: 4.2 ms
  at the sky against 1.4 ms at far 60. The verdict rests on the CPU columns.

Taken together, the pilot says the renderer swap would buy 0-0.6 ms of a
13.6 ms frame here (0-5 %) at the game's draw counts. In exchange the GPU does
more work, and the fallback path is slower on the GPU.

## 3. What would have to be rewritten

`WebGPURenderer` draws only node materials. It converts the stock materials
(Basic, Lambert, Standard, Points, Sprite, Line) by itself, but in r186
`NodeBuilder` meets a `ShaderMaterial` with "Material is not compatible" and
draws it with an empty `NodeMaterial`. It never calls `onBeforeCompile`.
Every site below has to become TSL, or a hand-written `NodeMaterial`, before
the page looks right under WebGPU. TSL also compiles to WebGL2, so one code
path could serve both.

Snapshot taken 2026-12-04 at 12:46. The blast-effects session was still
adding shaders (`blast-volume.js` and `blast-flame.js` appeared during this
work). "GLSL lines" counts the lines inside shader template strings. The
estimates are working days for someone who knows TSL, including the first
check by eye.

### The architectural one: three global fog-chunk rewrites

`post-fx.js:183`, `combat-light.js:93-126` and `gfx-lab.js:641-666` each
replace `THREE.ShaderChunk.fog_fragment` and add uniforms to every
`ShaderLib` entry. Through that one chunk, every built-in material gets:
- the height fog and ground fog;
- the gun-flash and blast light;
- the sun shadow and terrain shade.

The built-in materials are mostly pre-lit `MeshBasicMaterial`. TSL has no
global chunk.
- The fog can move to `scene.fogNode`.
- The flash light and the shadow have to be added to every material: a shared
  `outputNode` or `colorNode` wrapper applied wherever a material is made.
  That means the loaders, `level-shading.js`, the soldiers, the effects and
  the vehicles.

This one item drives the cost more than any single shader.

### `ShaderMaterial` sites (23 in 17 files)

| file:line | what it draws | GLSL lines | days |
|---|---|---|---|
| post-fx.js:1340 | The frame chain. A half-float target, bloom, the grade, the vignette, motion blur, the scope focus and the composite. Also holds the global height and ground fog (above). Becomes a `RenderPipeline` of pass nodes. | 768 | 7 |
| grass.js:722 | Grass tufts, cards and distant cards from the density map, with dissolve hand-overs and wind. | 446 | 3.5 |
| water-look.js:444 | The moving sea: waves, foam, the sky reflection, the sun glint. `gfx-lab.js` `gfxWater` patches it too. | 263 | 2.5 |
| blast-fx.js:349 | Graded explosions and the fires they leave (sprite atlas). | 231 | 2 |
| gfx-lab.js:787 | The sun shadow map's depth material. Its 7 patches are listed below. | 211 (file) | in gfx-lab below |
| pip-scope.js:514, 669 | The picture-in-picture sniper scope, its lens and its render target. | 177 | 2 |
| level-sky.js:145, 282 | The cloud layer and the old water shader. | 145 | 1.5 |
| weather.js:347 | Rain and snow particles. Its wet-ground patches are listed below. | 156 (file) | 1.5 |
| blast-volume.js:172 | The fireball as a ray-marched volume near the camera. | 101 | 1 |
| smoke-plumes.js:298, 316 | Burning buildings' smoke columns. | 97 | 1 |
| ambient-particles.js:173 | Ash and embers over a burning city (points). | 89 | 0.75 |
| blast-flame.js:119 | Flames close up, as a volume. | 80 | 1 |
| shock-waves.js:120, 136 | Ground and air shock rings off big blasts. | 54 | 0.5 |
| boat-wakes.js:103 | White wakes behind boats. | 53 | 0.5 |
| reflector-sight.js:370 | The Spitfire and Bf 109 collimated gunsights. | 42 | 0.5 |
| battle-smoke.js:135 | Smoke that hangs after blasts. | 39 | 0.5 |
| ads-focus.js:92, 97, 102 | Front-sight focus blur when aiming (three blur passes). | 30 | 0.5 |

### `onBeforeCompile` patches (42 in 13 files, plus 3 that copy a patch)

| file | what it patches | GLSL lines | days |
|---|---|---|---|
| level-shading.js:345, 640, 898 (6 hooks) | The level's look: the pre-lit terrain and its detail stage, the statics' lightmaps, the engine's fixed-function combine, the cockpit's calibrated combine, the doorway darkness planes. Every static and the terrain go through it. | 148 | 5 |
| gfx-lab.js:464, 688 (7 hooks) | Sun shadows and shade on every material, the water's light, the global fog-chunk light (above). | 211 | 5 |
| tree-foliage.js:113-682 (11 hooks) | Leaf sprites that face the camera (vertex expansion), the far cards, depth and band clones. | 37 | 2 |
| combat-light.js (global chunk) | The flash light of gunfire and blasts on every surface. | 51 | 1.5 |
| weather.js:307 (2) | The wet or snowy ground. | in weather | 0.5 |
| sky-fade.js:80, and the `ShaderLib.backgroundCube` edit | The sky fades into the fog toward the horizon. | 12 | 0.5 |
| static-batch.js:113 (3), bot-merge.js:154 (2) | Carry a member's patch onto the merged mesh. | 5 | 1 |
| destructible.js:203 (2) | A breaking building's shading. | 5 | 0.5 |
| model-envmap.js:122 (2), envmap.js | The engine's `envmap true` reflection stage. | 31 | 0.75 |
| track-scroll.js (2) | Tank tracks' scrolling texture. | 0 | 0.25 |
| bomber-flyover.js:192 | Haze on the bombers. | 3 | 0.25 |
| impact-sparks.js:90 | A size for each spark point. | 1 | 0.25 |
| level-warmup.js | Warm-up compile of every program (becomes `compileAsync`). | 0 | 0.25 |
| color-grade.js, color-tuner.js | Film-grade GLSL injected into the post chain. | 56 | 0.5 |

### WebGL that is not a shader

| where | what | under WebGPU |
|---|---|---|
| water-reflection.js:109 | A raw `createQuery` occlusion query that gates the reflection. This was the benchmark's biggest win. | `Mesh.occlusionTest` with `renderer.isOccluded`. Different code. |
| map.html:6509-6523 | The GPU timer query in the diagnostics. | `trackTimestamp` with `resolveTimestampsAsync`. |
| post-fx.js:1595, 1855; gfx-lab.js:849, 1175 | `readRenderTargetPixels`, sync and async, for the tuners and the eye's exposure. | Async only. |
| texture-quality.js:74-75 | Raw `texParameterf` for the min-LOD and anisotropy. | A sampler setting; min-LOD has no direct equivalent. |
| render-antialias.js, diagnostics.js | The renderer string, `WEBGL_lose_context`, and MSAA as a context attribute. | Adapter info, `device.lost`, `samples`. |
| gl-context.js, map.html:1007 | Context-loss restore (features/webgl-context-restore). | Device loss is a different model. |
| `renderer.info.programs` | The shader-failure check used after every GLSL edit. | No equivalent. Node build errors go to the console. |

### Totals

| part | days |
|---|---|
| shaders and patches above | about 44 |
| non-shader WebGL above | about 4 |
| checking every level by eye on both backends (WebGPU and the WebGL2 fallback), A/B benching, the owner's review | about 10 |
| the three.js upgrade first (section 4) | about 3 |
| **in all** | **about 60 working days, so 2-4 months** |

That is for one person who knows TSL. Agent sessions write faster. The
bottleneck is the owner checking that each effect still looks the same.

## 4. Upgrading three.js from r169 to current

npm's latest is r187 (2026-10-30); the migration guide already lists
r187 -> r188. The test used r186.1, which is on disk in `ww2-game/port`.
r187's own entries were read from the guide but not run.

How it was tested:
- `pilot/anchors.mjs` checked every string the page's shader patches search
  for against r169's and r186's chunks.
- `pilot/proxy.mjs` (`full` mode) served the live page with r186's
  `three.module.js`, `three.core.js`, `GLTFLoader`, `BufferGeometryUtils`,
  `SkeletonUtils` and `OrbitControls` in place of the vendored r169.
- `pilot/upgrade_check.mjs` ran the bench scenario. It counted WebGL compile
  and link failures with a hook, logged the console, and took a screenshot.

The live files were not touched. The proxy patched them in memory to get past
each break.

**What breaks:**

1. **`audio-krate.js:90`: every frame throws.**
   - The error is "Cannot read properties of undefined (reading 'getDelta')".
     The game never reaches the fight.
   - Cause: the patched `AudioListener.updateMatrixWorld` reads
     `this._clock.getDelta()`, and r186's `AudioListener` keeps a `Timer` in
     `this._timer`.
   - Fix: `this._timer.update(); this.timeDelta = this._timer.getDelta();`.
2. **`sky-fade.js:67`: the cube sky does not compile on Berlin and El Alamein**
   (the levels with a cube sky).
   - r186's `backgroundCube` shader has no `uniform float flipEnvMap;`, so the
     first `.replace` does nothing and `skyFadeMix` is never declared.
   - The second `.replace` still calls it: "'skyFadeMix' : no matching
     overloaded function found". Berlin's sky draws blank white.
   - Fix: anchor on `uniform float backgroundIntensity;`, which r169 and r186
     both have.
   - Kursk (a sky mesh) is not affected.
3. **The cube sky's yaw turns the other way.**
   - Since r184, `scene.backgroundRotation` is applied the way an object turns,
     with the cube's flip folded into the matrix.
   - Berlin's sky turn (`custom-skies.js` `setSkyYaw`) now turns it the
     opposite way. The sun in the sky no longer sits where the light comes
     from.
   - Fix: negate the yaw on r184 and later. Check by eye.
4. **Warnings only:**
   - `THREE.Clock` is deprecated since r183 and warns once; use
     `THREE.Timer`. It is used in `map.html`, `index.html` and
     `wheeled-vehicle.js`.
   - `PCFSoftShadowMap` is not used, so its deprecation does not apply.

**What did not break:**
- Kursk on r186 drew 125 programs with 0 compile or link failures, and the
  screenshot is the same as r169's.
- Berlin, with the sky-fade fix, drew 160 programs with 0 failures.
- 37 of the 38 patch anchors on three's own text are unchanged; the one that
  moved is item 2. Only `map_fragment` changed among the chunks the page
  names, and only inside `DECODE_VIDEO_TEXTURE`.
- Checked by grep and found not to apply:
  - `toTrianglesDrawMode`, `copyTextureToTexture3D`, the renamed
    `USE_LOGDEPTHBUF` and reversed-depth defines, `inverseTransformDirection`,
    Multiply/Subtractive blending, writing `material.type`;
  - `setViewport`/`setScissor` on a bound target;
  - Object3D subclasses with their own `dispose`.
- The r185 `updateWorldMatrix` change: the page writes `.matrix` by hand in
  two places, and both are safe. `vehicle-base.js:807` decomposes back to
  position, rotation and scale; `ragdoll.js:522` calls
  `updateMatrixWorld(true)`.
- The three bare `from 'three'` imports resolve through `map.html`'s import
  map, so swapping the vendored file covers them.

**Speed on r186:** no change found.
- Berlin, `bench_63.mjs`, two interleaved pairs, r169 then r186 (r186 through
  the `full` proxy):
  - pair 1: 53.9 against 45.1 fps;
  - pair 2: 50.9 against 50.7 fps (draw 10.4 against 10.7 ms).
- In pair 1, r186's AI and world parts grew as much as its draw did (0.70 to
  1.02 ms, 1.23 to 1.93 ms). Those barely touch three.js, so that pair's gap
  was machine noise.
- The machine was loaded all day: load average 13-18 on 10 cores, from other
  sessions and Spotlight. Every timing in this folder carries that noise.
- Short 10 s checks: Kursk 92.5 against 88.8, Berlin 63.2 against 57.6, Wake
  45.4 against 50.1. They go both ways.

**Coverage.**
- Run on r186: Kursk, Berlin (with the sky-fade fix) and Wake.
- The sea, its reflection and the occlusion query that gates it all worked on
  Wake: 115 programs, 0 failures.
- Seen only from the bench's free camera, never from a soldier: the
  first-person arms, the scope, ADS focus, cockpits, grass (Bocage only), and
  weather and blasts beyond what the fight showed.
- The other 19 levels were not opened.

## What to do instead

These target the same CPU time a port would, and help under either renderer.

- **The scene-graph walk (3.8 ms, 26 %)** is the biggest piece three.js owns.
  - `updateMatrixWorld` and `projectObject` visit about 20,000-25,000 objects
    a frame (the diagnostics' "objects").
  - Freezing the matrices of placed statics (`matrixAutoUpdate = false` with
    `matrixWorldAutoUpdate = false`) would cut it. So would taking parts
    nobody can see off the camera's layers instead of hiding them
    (bot-fight-performance found a layer costs nothing to skip), and fewer
    nodes per rig.
- **Draw submission (2 ms):**
  - shared static materials, then instancing or merging per cell
    (bot-fight-performance, "What 60 at 64 bots would take");
  - one skin and one skeleton per bot from the exporter.
- **The stutter, not the average,** is what a player notices.
  - Kursk's 1% low is 9.7 fps and its p99 frame is 41 ms, against a 13.6 ms
    median.
  - Those spikes are JavaScript, garbage collection and first-use work. A
    renderer swap does not touch them.
  - They are worth their own profile on a gaming PC.

`features/bf1942-3d-models/rendering-technology.md` reached "no WebGPU pivot"
in September 2026 on a lighter scene. What is new here: the 63-bot fight puts
the draw at 7-8 ms of CPU, and even so the measured WebGPU saving at the
game's draw counts is within noise.

## When to look again

- Something needs compute shaders: GPU particles or fluid fire such as
  dgreenheck's threejs-fire-pro. TSL compute only runs under
  `WebGPURenderer`.
- The draw count climbs past about 2,000 a frame, where WebGPU's per-draw
  saving starts to matter: 2.3 ms at 2,565 draws in the pilot.
- A Windows gaming PC shows a different picture.
  - Run `pilot/pilot_run.mjs` there.
  - It needs `pilot/proxy.mjs` pointed at a three r186+ build and the page's
    server. Adjust the paths at the top of both files.
  - Run `bench_63.mjs` there as well.

Before any port, do the r169 -> current upgrade on its own. Most TSL examples
and fixes now assume r180+.

## Open

- Windows and Linux were not measured. Direct3D 12 under WebGPU against ANGLE
  on Direct3D 11 under WebGL can change both the per-draw cost and the GPU
  times.
- The bench figures in section 1 are single runs.
- The pilot's GPU timestamps are not like for like. WebGPU's were resolved
  every 4th frame; the WebGL timer every frame.
- r187 was read from the migration guide, not run. It has no entries on the
  page's list beyond the PMREM change, and the page makes no PMREM.

## Files

- `pilot/pilot.html`: the scratch page. `?r=webgl|webgpu|gpugl`, `&bundle=1`,
  `&view=sky|spawn|over`, `&far=`, `&synth=N` (extra boxes),
  `&clone=0` (shared materials), `&mute=1`.
- `pilot/pilot_run.mjs`: runs pilot queries in fresh headless Chrome
  instances and prints one JSON line each.
- `pilot/proxy.mjs`: serves the page's server on another port.
  - It serves r186 at `/three186/` and the pilot at `/pilot/`.
  - In `full` mode it swaps the vendored three for r186 and applies the
    scratch fixes for items 1 and 2.
  - Paths are this Mac's.
- `pilot/anchors.mjs`: the anchor check for section 4.
- `pilot/upgrade_check.mjs`: the page's bench scenario with a hook that counts
  shader compile and link failures.
- `pilot/sweep-2026-12-04.jsonl`: the raw pilot sweep.
