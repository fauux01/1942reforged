# WebGPU renderer

Status: in progress, started 2026-12-10. WebGPU is the default since
2026-12-14 (asked for then) on `map.html`, `index.html` and `kits.html`.
`?renderer=webgl`, or a browser with no `navigator.gpu`, keeps the WebGL
build. The old `?renderer=webgpu` still works (anything but `webgl` is
WebGPU).

## Why a flag and not a conversion

three.js r169's `WebGPURenderer` draws only node materials. It cannot run a
GLSL `ShaderMaterial`, a `RawShaderMaterial`, an `onBeforeCompile` patch or a
`ShaderChunk` edit, and the bundle `three.webgpu.js` does not export
`ShaderChunk`, `ShaderLib`, `UniformsLib`, `UniformsUtils` or `WebGLRenderer`.
About thirty modules in `tools/bf1942-models/viewer-4x` do exactly those
things (the lighting, the post chain, the blast particles, grass, foliage,
water, the merged far soldiers). Each one has to be rewritten in TSL before
it draws on WebGPU. Until a module is ported it skips itself under the flag.

## How the flag works

- `vendor/three.webgpu.js` is stock three r169 (`npm pack three@0.169.0`,
  `build/three.webgpu.js`), the same revision as the vendored
  `three.module.js`, so no upgrade and no second copy of three on a page.
- A small inline script at the top of `map.html` writes the import map:
  `three` resolves to `three.webgpu.js` under `?renderer=webgpu` and to
  `three.module.js` otherwise. Every module shares the one copy.
- `gpu-renderer.js` builds the renderer, awaits `renderer.init()` and records
  `renderer.backend.isWebGPUBackend`. A WebGPURenderer with no adapter falls
  back to its WebGL2 backend silently, so every test logs that value.
- The vendored `three.module.js` carries a local WebGL-only patch (an sRGB
  upload through a draw). It has no counterpart on WebGPU and needs none.

## Status per module

Checked in a real WebGPU adapter (Apple, Metal), Wake Island, muted.

| Module | WebGPU status |
|---|---|
| Renderer, import map, boot | works (`[gpu] backend: webgpu`) |
| Sea (`water-look-tsl.js`) | ported, with the mirrored-world reflection (2026-12-11); no gfx-lab shadows; shore foam/depth/fresnel/glitter present |
| Blast smoke, dirt, debris, fireballs, flames (`blast-fx-tsl.js`) | ported; the game's fog through `fogAt` (distance, Berlin's height haze, ground fog); no depth-limited soft rays |
| Terrain detail, lightmapped statics, fixed-function lit (`level-shading-tsl.js`) | ported, with the `envmap true` reflection and the level's specular highlight (2026-12-11), and the terrain relief (2026-12-12). The fixed-function lit copies share one graph per source material and light (see Hitches below) |
| Colour grade + bloom (`gpu-post.js`) | ported (manual render target + quad), vignette included; `render()` leaves the target bound and `finish()` grades after the near passes (gun, arms), as WebGL's `postFx.end()` does. Motion blur ported 2026-12-11 (below) |
| Foliage, sky fade, clouds, weather, smoke plumes, battle smoke, sparks, shock waves, ambient particles | ported (`*-tsl.js`); first render checked for foliage/sky only, particles untested |
| Grass (`grass-tsl.js`) | on under WebGPU since 2026-12-11 (tufts, cards, flowers, rocks, rubble), A/B'd on El Alamein and Kursk: same tuft, flower and stone placement as WebGL, tufts the same olive or sand colour. The hang was the build, not the GPU: each random draw chained `s = hash(s)` as `.toVar()`s, and three r169's build re-walked every earlier draw again, doubling per draw (4 draws 2 s, 10+ minutes); the n-th draw is now one WGSL call (`gHashN(seed, n)`). Shared values are pinned as vars (the rocks' vertex shader was 530 KB written out inline, now 19 KB). The ground bake runs on WebGPU (a half-float linear `RenderTarget`, rows top-down, read with v flipped since the WGSL builder does not flip); the terrain node materials keep their colour map in `userData.colourMap` for it. The grass takes the distance fog, ground fog and near haze at its own world point. Cost on Kursk about 1 ms a frame (63 fps with, 68 without; WebGL 57 with). gfx-lab's sun shadow and light are on it now (`gfxLightRatio`), and Berlin's height fog (`fogAt`) |
| Colour parity | gfx-lab's look ported 2026-12-11, A/B'd on El Alamein at a fixed pose by canvas capture. Distance fog row (`level-sky.js`, `gfx-lab.js` `levelRow`). Ground fog and the near haze (`ground-fog-tsl.js`): per fragment in the scene's fog node (`fog-tsl.js`, now on under WebGPU) and on the sky (cube background `sky-fade-tsl.js` `skyCubeNode`, dome, clouds), analytic band integrals, no depth pass; world materials take an even layer (no billows) as one WGSL function (`wgslFn`), the sky eight billow samples: as a TSL graph in every material the deploy's shader builds took 25-29 s against 7.4 s without it (8 samples: minutes); as one WGSL function, 7.6 s. Added cards (additive blending) fade toward black instead of the fog colour, as the GLSL chunk's GF_ADDITIVE does, so their empty quads draw no haze box (checked on a tank-shell blast). The near haze sits on the terrain under the eye (`setGroundUnderEye`, from the heightfield each frame), so 150 m up there is no haze shell around the camera. Eye adaptation (`gpu-post.js`): 16x16 log-luminance meter and a 1x1 histogram-and-ease pass, ping-ponged on the GPU. With the eye off, sky and horizon samples match WebGL and the upper half averages 159 vs 152; with it on, 144 vs 138. Cost about 1 ms a frame (80 vs 87 fps there). `?gpuground=0` turns the fog term off. Not ported at the time: AO, the shafts' shadows and the screen-space rays toward the sun, the near haze following the terrain along the ray (it uses the ground under the eye), billows in the world's ground fog, the eye's near cut in a vehicle, high clouds (`GFX.clouds`, coverage 0 on every level). All since done: the fog pass below carries the AO, the shafts' shadows, the rays, the clouds, the billows and the terrain-following haze, and the near cut is in gpu-post.js's eye (see "Relief, wakes, the eye in a vehicle"). `level-shading-tsl.js` used `sunShade` without importing it; fixed, and lightmapped statics now shade. Berlin (dome sky, height fog through the fog node) smoke-tested with no errors. Other gaps seen in the same shots: the ground rocks are missing (since drawn by the grass), the first-person arms and rifle lighter (fixed: they were drawn after the grade, see the guns' real cause) |
| Distance + height fog (`fog-tsl.js`, `scene.fogNode`) | on under WebGPU (see Colour parity). The first version (2026-12-10) dropped Berlin to 0.1-0.5 fps, because every node material re-hashed the fog graph; the node's constant `getCacheKey` fixed that |
| Sniper scope lens (`pip-scope-tsl.js`) | ported, A/B'd 2026-12-10 by canvas capture: upright, reticle, warm glass as on WebGL. Two fixes: the view is built against a render-target stand-in plus an explicit flip (a plain stand-in at build turned it upside down), and the lens normals go into view space (TSL `modelNormalMatrix` is world space; GLSL `normalMatrix` is view space, the mismatch tinted the glass green) |
| Reflector gunsight (`reflector-sight-tsl.js`) | ported, compiles; not checked in a plane seat |
| ADS focus blur (`ads-focus-tsl.js`), aimed edge blur (`gpu-post.js`) | on under WebGPU since 2026-12-11, A/B'd on El Alamein on a stationary Browning and the hand-held Bren: the near parts of the gun soft, the front post sharp, the world's edges soft, as on WebGL (edge sharpness on the wire 3.40 vs WebGL 3.37, middle 6.26 vs 6.1). About 0.6-0.9 ms a frame aimed; nothing unaimed. See "ADS blur and the GPU hang" below |
| Close fireball and flame volumes (`blast-volume-tsl.js`) | ported, A/B'd again 2026-12-11 (a tank shell 14 m off on El Alamein, random numbers pinned, clock stepped by hand, frames 6, 12 and 24): the hot core, the soot coming in and the dark ball with embers match WebGL; the yellow cast of 2026-12-10 is gone (the soot's downhill smoothstep, below). Flame volumes (opt-in `?blastflame=1` on both renderers) draw. Distance fog only, no depth stop at walls |
| Post chain (`post-fx.js`) | off (gfx-lab sun shadows: see the shadows section) |
| Combat light (`combat-light.js`) | on under WebGPU since 2026-12-11 (`combat-light-tsl.js` through the fog node; `?flash=0` leaves it out). A/B'd on El Alamein: same pool, a little warmer; no measurable frame cost |
| Far-soldier atlas merge (`bot-merge.js`) | on under WebGPU since 2026-12-11: a fixed-function lit material carries `bfAtlasCopy`, the same light reading the man's atlas through a `bfAtlas` vertex attribute (`texture().grad` for the mip). Checked side by side with the merge on and off while spectating on Kursk: same coat, helmet and bazooka |
| Boat wakes (`boat-wakes-tsl.js`) | on under WebGPU since 2026-12-11, with the sun's shadow and tuned light since 2026-12-12 (`gfxLightRatio`, as gfx-lab's fog chunk gives it on WebGL). The look was reworked on both renderers the same day (see "Relief, wakes, the eye in a vehicle"). About 1 ms a frame |
| Water reflection (`water-reflection.js`) | on under WebGPU since 2026-12-11; A/B'd on Wake (a probe box mirrors in the same place on both). Skipped while the sea is hidden, as on WebGL |
| `index.html`, `kits.html`, `controls-preview.js` | on `?renderer=webgpu` since 2026-12-11 (see "The last seven" below) |

Default stays WebGL. The rows marked A/B'd match it at the poses named; the rest are not yet at parity.

## Hitches with bots (2026-12-11)

Kursk with 24 bots, spectating, 10 s of rAF deltas: WebGPU 32 fps with 38 frames over 40 ms (one of 1 s), WebGL 46-51 fps with 0-2.
Two causes, both fixed:

- **A frozen canvas.** `level-warmup.js` and `warm-trickle.js` called `Skeleton.computeBoneTexture()`, which is WebGL's bone
  texture: it pads `boneMatrices` to a square size (59 bones to 64 matrices, 4096 bytes). WebGPU uploads `boneMatrices` into a
  uniform buffer sized from the bone count (3776 bytes); the write overflowed, the object's bind group went invalid, and every
  frame after it was dropped. Both calls are now WebGL only. Found with `device.pushErrorScope('validation')` around one
  `__mainLoop` call.
- **Material builds while playing.** `bindDynamicShading` gives every mesh its own material (its own shade), 8,500 on Kursk
  (one per tree trunk, branch and fence). three r169 builds a node material's graph once per cache key, and a new graph object
  is a new key, about 8 ms each: 970 builds, 7.8 s of a 10 s window, as the camera turned. The copies now share one
  `colorNode` per source material and light (`createDynamicLitNode`, `litGraphs`); the shade and the colour map are read
  off the material being drawn (`onObjectUpdate`), so a repaint (`level-skin.js`, `soldier-skin.js`) still shows. Checked by
  painting every other trunk red: alternate trees went red, and back when restored.

- **The warm trickle compiled forever.** `warm-trickle.js` takes a material with no `programs` in its renderer
  properties as never compiled; WebGPU keeps no such key, so every walk queued every visible mesh again (2,750 roots, never
  draining). Under WebGPU it now records the materials a `compileAsync` covered (`gpuBuilt`); the roots drain (2,737 to
  2,012 in 40 s) and no trickle compile took over 20 ms.

The shared graph's per-mesh shade checked on El Alamein: blacking out one Tiger's 114 shade vectors turned only that
tank dark (reflection and highlight gone with it), the bunker and sheds beside it unchanged, and it came back on restore.

After: WebGPU 61-62 fps, 2-3 frames over 40 ms in 10 s, 3 new builds; the node cache holds 337 graphs. The A/B shots at
three Kursk spots are unchanged to the unit (mean colour of the whole frame and of its upper half).

## ADS blur and the GPU hang (2026-12-11)

The first run of the near-gun blur on WebGPU hung the GPU and took the whole machine down. The blur's loop ran to a
uniform, `pairs`, declared `'int'`; three r169 writes every uniform into a `Float32Array`, so 16 arrived in WGSL as the
i32 1,098,907,648 and every pixel looped that many times. **Bound every TSL loop by a JS constant.** `createBlurNode`
now loops a fixed `FOCUS.maxPairs` and weights the pairs past `pairs` (a float) by zero. Before drawing a new looping
shader, read its WGSL with `renderer.debug.getShaderAsync` on a mesh of its own and check the bound is a literal (not on
gpu-post's grade material: the bloom node has no type outside the post pass, and probing it there broke the live one).

Three more r169 faults on the way, each worked round in place and marked `shortcut:`:

- A render target with `depthBuffer: false` fails validation ("depthLoadOp must be set"): the backend attaches a depth
  texture to every target's pass but sets its load op only when the target has depth. The blur's half-size targets
  carry an unused one under WebGPU.
- `BloomNode` has no type until its own setup has run in the build; gpu-post sets `glow.nodeType = 'vec4'`.
- A TSL `If` around the edge blur emitted the rest of the grade inside the branch (the middle of the screen drew black).
  gpu-post builds the grade twice instead, with and without the edge blur, and draws the second only on a frame with an
  `adsEdge`.

The stationary gun's near pass needed one gate: `mg-feel.js` `beforeWorld` cut the gun only when a target was already
bound, and WebGPU's post target is bound later, inside `gpuPost.render()`; the page now says one will be (`postTarget`).

## Backup

A tarball of the viewer source from before this work is kept outside the
repository by whoever starts the work: it is the whole `viewer-4x` tree minus
maps, models and textures.

## Measuring the cost of one TSL path (2026-12-10)

The plan is to port the lighting and post chain to TSL and retire the GLSL
versions, so one code path runs on both backends (TSL materials also draw on
WebGPURenderer's WebGL2 fallback). That only pays if the fallback holds the
frame budget. `?gpubackend=webgl` (with `?renderer=webgpu`) forces three's
WebGL2 backend inside WebGPURenderer to measure it. The 63-bot benchmark
(`?bench=1`, features/benchmark-63-bots) runs in the three modes:

- WebGL default: `map.html?map=berlin&mode=CoOp&team=1&botSkill=0.5&mute=1&bench=1`
- WebGPU: the same plus `&renderer=webgpu`
- WebGPU on its WebGL2 backend: plus `&renderer=webgpu&gpubackend=webgl`

Result: `window.__benchResult`. Figures are not recorded yet: the Browser
pane here is throttled and the WebGPU run measured about 0.5 fps with 63 bots
(far soldiers drawn one by one, `bot-merge.js` is off), so the numbers need a
run on the owner's machine in a visible window. `draw-count.js` crashed the
page under WebGPU (`renderBufferDirect` does not exist there); it now returns
an empty counter.

## Findings, 2026-12-10 (no benchmark numbers yet)

- Berlin on WebGPU with 16 to 32 bots reaches the game; the loading backdrop and
  play show the new fog node's haze.
- The frame rate is not steady: the HUD alternates between about 0.5 fps and
  40 to 60 fps every couple of seconds. That is pipeline compilation blocking
  the main thread, not drawing. A Berlin scene holds about 4,500 node materials
  (112 distinct looks by map/colour/blend, but the lightmapped and detail node
  materials are one per source material), and every new bot adds more. Fixing
  this comes before any benchmark: share one node material per distinct look
  (level-shading-tsl.js), compile the scene behind the loading screen
  (`renderer.compileAsync`), and measure again.
- `?bench=1` with 63 bots never finished loading in the throttled Browser pane
  under WebGPU (the page sat in "Placing vehicles and guns").
- Next steps, in order: material sharing and precompile; sun shadows on node
  materials (keep gfx-lab.js's camera-following, texel snapping and cadence,
  use three's DirectionalLight shadow, check `shadow.needsUpdate` is honoured);
  then AO, motion blur and the rest of the post chain from three's own nodes.

Fog update: a scene-level `fogNode` carrying the height-fog graph is the wrong
shape at Berlin's material count (measured 0.1 fps with noise, 0.5 fps without;
overriding the node's cache key did not help). It stays behind `?gpufog=1`.
The shared lightmapped node materials (one per look, level-shading-tsl.js) are
kept: 4,592 to 4,417 materials. Next: fold height haze into the shared node
materials' colour node once, or do it in gpu-post.js from the depth buffer.

## Height haze as a post pass (2026-12-10)

- `gpu-post.js` can now mix the Berlin height haze in from the depth buffer
  (`?gpufog=1`, shares `fog-tsl.js`'s uniforms; the scene fog node is only
  built when asked). Opt-in because it is not working yet: with a depth
  texture on the (non-multisampled) world target the world pixels come out
  black while the viewmodel still draws. Not yet found: whether the depth
  texture's format/type or the nested `renderer.render` into it is at fault.
  Default (no flag) is the old MSAA target with plain distance fog, 70-120 fps.
- Fixed in passing: the intermittent "Cannot read properties of undefined
  (reading 'includes')" render-loop error was `getVaryings` in
  `vendor/three.webgpu.js` reading `this.vars[stage]` before it existed.
  Patched locally (`??= []`, marked "local patch"); it reproduced on a
  teleport that brought new materials into view, and did not after the patch.
  Re-apply it if the vendored three is updated.

Haze post pass, root cause narrowed (2026-12-10): the world target's depth
texture reads 0 in the post quad. The colour is fine (`?gpufog=col` and a
sceneTex-only output both draw), the camera matrices are now fed as uniforms
(the quad's own camera is not the player's), and the `.r` swizzle on the
float-typed depth node was dropped, but `?gpufog=d0` (depth x 1000) is still
black. With depth 0 the unprojection divides by ~0, gives NaN and blacks the
world, which is the symptom. Debug outputs: `?gpufog=depth|d0|hf|wp|col`.
Next to try: three's own `pass(scene, camera)` / MRT depth, or
`viewportDepthTexture`, instead of a hand-made `DepthTexture` on the target;
or write view depth into a second colour attachment from the node materials.

MRT depth attempt (2026-12-10): `?gpufog=1` now uses a two-attachment world
target (`count: 2`, `renderer.setMRT(mrt({ output, viewz }))` around the world
render) instead of a depth texture; the post pass unprojects from the `viewz`
attachment. Result: `?gpufog=depth` (viewz x 0.01) is still black, so the
second attachment is not receiving the node materials' writes either. The
`readRenderTargetPixelsAsync` of both attachments also returned all zeros,
including the colour one that visibly renders, so that readback cannot be
trusted here. Not yet tried: three's own `pass(scene, camera)` with
`setMRT` on a PassNode (the earlier note says its nested render drew nothing
once a game was deployed), or the node materials adding a view-depth output
themselves. The haze stays opt-in and the default path is unaffected.

## Sun shadows spike (2026-12-10), `?gpushadow=1`

- Why not three's own shadow: its DirectionalLight shadow map is drawn from the
  light *node* of a lit material; our world materials are basic ones with
  custom colour nodes, so no shadow map is ever made. `sun-shadow-tsl.js`
  draws its own instead: scene override material writing `1 - distance/far`
  along the sun's direction into a FloatType colour target (a depth texture
  would hit the zero-read problem above), from an ortho camera that follows the
  player (radius 70 m, 2048, every other frame), and `sunShade(worldPos)` is a
  TSL node (4-tap, bias 0.6 m, shadow floor 0.55) multiplied into the
  lightmapped static node material.
- State: Berlin runs with no render-loop error; frame rate falls to about
  35-45 fps (a second full-scene pass), up from nothing to compare against.
  NOT verified: that the shadows are in the right place (no A/B against the
  WebGL sun shadows at the same camera yet), the sun direction sign, or that the
  override draws skinned bots correctly. Not done: texel snapping, terrain
  material receiving it, the terrain-shadow height trace, LIGHT_RATIO.

A/B (2026-12-10, Berlin, same teleport pose, no bots): WebGL shows haze plus its
sun shadows; WebGPU with `?gpushadow=1` shows lower walls and the right-hand
street in shade, WebGPU without it (earlier shot) shows them evenly lit, so the
term does something, but Berlin's overcast sun makes both shadow looks subtle and
the WebGPU frame lacks the haze, so the two cannot be compared edge for edge.
A clear sun map (El Alamein, a pose with a long hard shadow) is the better
test. Frame rate with the flag: 45-47 fps vs 70-120 without.

El Alamein A/B (2026-12-10, German Base spawn, no bots, same camera): no hard
sun shadow is visible from this view in either renderer (sun is behind the
camera), so it still does not prove the shadow placement. Parity gaps seen
instead: the WebGPU frame has no horizon haze (WebGL: grey-yellow dust haze,
WebGPU: saturated orange sky down to the hills) and the terrain material does
not take the shadow term (only lightmapped statics do). Next: pick a pose facing
the sun (read `sun.position - sun.target.position` from map.html) so shadows
fall toward the camera, and port the horizon haze.

Sun-facing A/B (2026-12-10, El Alamein German Base, yaw toward the sun via the
new `window.__sunDir()` shots hook, `atan2(-sx, -sz)`): WebGL shows the hangar
wall lit and a hard wall shadow on the sand. WebGPU WITH `?gpushadow=1` and
WebGPU WITHOUT it look identical (dark wall, evenly lit sand), so the spike
currently changes nothing visible: either the terrain material is not the
detail node it is wired into here, or the shadow map is empty/mis-projected.
Separately the WebGPU baseline wall is much darker than WebGL's: the dynamic
sun on top of the lightmap (WebGL's LIGHT_RATIO / `gfx-lab` term) is missing
on WebGPU, which matters more than the shadow edge. Next: log which material
the sand uses, and read back the shadow target (a colour attachment, so
`readRenderTargetPixelsAsync` may work there) to see if it holds the scene.

Shadow debug round (2026-12-10, `?gpushadow=dbg`, `&probe=uv|w|o|m|t`): `dbg`
turns the shadow on with no darkening and makes the terrain node output a probe
colour instead of the ground. Findings:
- The shadow target is not empty: reading it back with `readRenderTargetPixelsAsync`
  works for this float colour target and holds a full 0.16-0.84 depth range, so
  the depth pass from the sun camera draws the scene.
- The lookup was NOT broken. The probe colours were misread: outputs are linear,
  so 0.5 shows as pale yellow-grey. A CPU readback of the target at the ground
  points in front of the hangar gives depth difference 0 (lit), and 0.01-0.03
  (5-10 m of occluder) under it, as it should.
- The earlier "no shadow" screenshots simply faced the wrong way: the sun is low
  (27 degrees), so a pose between the sun and the hangar looks at lit ground and
  the shadow falls behind the hangar. Standing 35 m to the side of the hangar
  with `?gpushadow=dbg` (shadow darkness 0) shows a hard black cast shadow on the
  sand and the hangar's shaded wall, so the spike works on El Alamein.
- Still open: compare `?gpushadow=1` against WebGL from the same side pose, tune
  `dark`/`darkStatic` (statics already carry a baked lightmap), texel snapping,
  bots through the override material, and the WebGPU wall that is darker than
  WebGL's when no shadow is on (the dynamic sun term).

Side-pose A/B (El Alamein, 35 m to the side of the hangar, 2026-12-10): WebGL
shows a clear soft ground shadow along the hangar's shaded side, a lit wall face,
and horizon haze. WebGPU `?gpushadow=1` shows the shadow only faintly (dark 0.55
reads weak against the sand; the debug run at dark 0 proves it is cast
correctly), no horizon haze, and a more saturated sky and ground. So the shadow
is geometrically right and the remaining gap is strength (raise the terrain
`dark`, about 0.35), haze (still blocked on the depth read) and grade.

Regression found and fixed in the same round: `sun-shadow-tsl.js` created its
vec3 uniforms at module load, which threw `THREE.uniform is not a function` on the
default WebGL path (it is only on three.webgpu.js) and blanked the game. The
uniforms are now only built when `?gpushadow` is on. Any WebGPU-only call in a
shared module must stay behind its flag.

Terrain shadow strength raised: `SUN_SHADOW.dark` 0.55 to 0.35 (statics keep 0.8).
Not re-captured against WebGL yet. `./scripts/verify.sh --skip-e2e` after the
shadow-debug and uniform-fix edits: the same 5 FAIL lines as before them (four
need the installed game, one is `test_blast_tiers.test_every_drawn_fire_is_a_flame_volume`),
none touching these files.

The "missing sun term" was gfx-lab (2026-12-10). WebGL's default look turns the
lighting chain on (`BF_GFX_DEFAULT`): statics DROP their baked lightmaps and take
the live combine `2 x clamp(floor x sky + sun x diffuse x N.L x shadow)`, with the
sun taken from the level's row in `GFX.sunByLevel` (El Alamein: azimuth 240,
elevation 69.5, not the level file's own `sunDirection`, which is a different
sun). `?gfx=0` on WebGL gives the same dark wall WebGPU had. Ported behind
`?gpushadow=1`: `bindLightmaps` is skipped, lightmapped statics fall to
`createDynamicLitNode`, which now takes the shadow sun's direction (`sunDirNode`),
gfx-lab's floor 0.4 x `ambPower` and sun 0.6 x `sunPower`, the row's `shade` for the
ambient where the sun does not reach, and the shadow term on the sun part. The
shadow itself is cast along the same row's sun (map.html). At the El Alamein
spawn pose the wall and the hard ground shadow now match the WebGL frame.
Left: shadow edges are stair-stepped (no texel snapping or soft taps yet), bots
and vehicles are not in the depth pass, the terrain still uses the flat `dark`,
horizon haze, and other levels (they use their own `sunByLevel` row, untested).
Shadow edge: the light camera now snaps to whole shadow-map texels (no crawl while
walking) and the lookup is 3x3 taps. Screenshot at the spawn pose shows no error;
the edge still reads a little stair-stepped at this 2048 / 140 m size.

Bots and vehicles in the sun shadow (2026-12-10): no code change needed. The depth
pass draws the whole scene through `scene.overrideMaterial`, so vehicles and the
`bot-renderers` group are already in it (bot materials are node materials from
`bindDynamicShading`, so they also read the shadow). Seen: a Kubelwagen casts a
ground shadow and is itself shaded. Not seen: a bot's shadow (could not put a bot in
frame; the pooled bots' bones sat at points with nothing visible). Open: with 8 bots
and `gpushadow=1`, one run threw `writeBuffer: Number of bytes to write is too large`
every frame (render-loop error banner) from a geometry attribute update; the same
page without `gpushadow` did not, and three later runs did not reproduce it.

The writeBuffer error, found and fixed (2026-12-10). It was a three r169 bug in
`WebGPUAttributeUtils.updateAttribute` (vendor/three.webgpu.js), hit by the
`rest-batch` geometry, which grows and then writes partial update ranges:
`queue.writeBuffer` was given a typed array with byte offsets where it wants
element offsets, and always wrote at buffer offset 0, so any ranged update
overran ("Number of bytes to write is too large") or landed in the wrong place.
Locally patched (marked "local patch"; re-apply on any three upgrade, like the
`getVaryings` patch). Same page and pose that threw every frame now runs clean
for 10 s with 8 bots and the shadow on. It was intermittent because it needs a
batch to grow mid-run. Any other geometry that uses `addUpdateRange` was silently
mis-written before this too.

Sun shadow is now the WebGPU default (2026-12-10). `?renderer=webgpu` turns it on
(`?gpushadow=0` turns it off); WebGL is untouched (it has no `THREE.uniform`, so the
module stays inert there). The `?gpushadow=dbg` and `?probe=` debug paths are gone.
Checked: El Alamein spawn pose, 8 bots, no flag, no render-loop error; default WebGL
reaches the class screen. verify.sh --skip-e2e: the same 5 installed-game FAIL lines.

Terrain shadow (2026-12-10). The ground no longer takes the flat `dark` 0.35. It
takes gfx-lab's terrain term (`level-shading-tsl.js`, fed by `terrainLight()` in
`level-shading.js`): in display space, the row's tuned combine
`floorT x mix(shade, 1, lit) + sunT x N.L x lit` over the fixed 0.4 / 0.6 combine
the tile counts as drawn with (`gfxFloor` / `gfxSun`, not the level's own
colours; using those first blew the ground out), then raised to 2.2 back to linear.
At the El Alamein spawn pose the ground shadow is now a hard dark brown like the
WebGL frame and the lit ground is the same tan. Ground normal is taken as up (WebGL
uses the terrain's normal), so slopes do not shade by angle yet. Checked on El
Alamein only; `SUN_SHADOW.dark` is now unused by the terrain.

Second level (2026-12-10): Battle of the Bulge on `?renderer=webgpu` loads, deploys
and runs with no render-loop error. Overcast row (sunPower 0.36, shade 0.91), so the
shadow is faint by design; the frame looks plausible but was not compared with WebGL.

Post chain, screen-space effects (2026-12-10). `gpu-post.js` now carries post-fx.js's
suppression (edges sink toward black and grey, closing in as it worsens) and the
pilot's G tunnel (grey-out, dim, dark edges) in its one composite. The page feeds
them through `gpuPost.fx` (`suppress` from suppression.js via its `postFx` hook,
`gLoad` from cockpit-motion.js in map.html); under WebGL nothing changes. Seen by
forcing both values: dark greyed corners at suppress 0.8, a dimmed, dark-edged frame
at gLoad 0.7. Left out: the suppression's corner blur, the G tunnel's wandering rim
and grain, the scope's glass and focus, the aim-down-sights edge, the first-person
vignette and eye adaptation (all in post-fx.js); the depth passes (haze, occlusion,
motion blur) are still blocked on reading depth. Not tested in real play.

## Depth passes (working, opt-in `?gpufog=1`)

The haze pass needs view depth, so `gpu-post.js` draws the scene a second time into a FloatType `depthRT` with an override `MeshBasicNodeMaterial` writing `-positionView.z`, then samples it in the composite. It read as a constant 5 m for a long while. Cause: `scene.background` (the sky cube) is drawn as an opaque box 5 m out once the override is on, so it filled the target and hid everything beyond it. The pass now clears `scene.background`, and also hides transparent / non-depth-writing objects and skinned meshes (they draw unskinned under the override) for the duration of the draw. `gpufog=depth` shows the raw depth for debugging.

Lessons: CPU readback of these float targets (`readRenderTargetPixelsAsync`) returned zeros even when the target held data, so judge them on screen; and an override-material pass must also account for the background mesh. Cost: a second full-scene render at full resolution; render it at half size before this goes default-on. Skinned meshes (bots) do not write depth, so they never receive haze.

A third local patch (2026-12-10), in `WebGPUTextureUtils.destroyTexture`: a
render target disposed before it was ever drawn has no GPU texture, and three
called `.destroy()` on undefined. pip-scope.js resizing its target hit this
every frame. Guarded, marked "local patch"; re-apply on any three upgrade.

## A/B checks with the pane hidden (2026-12-10)

A hidden browser pane stops `requestAnimationFrame`, and screenshots of it are
stale. With `?shots=1` the page exposes `__mainLoop`. Step it by hand, call
`renderer._animation.nodes.nodeFrame.update()` first on WebGPU, then
`drawImage` the canvas into a 2D canvas in the same task and post the JPEG to
a local receiver. That gives exact frames at exact times on both renderers,
whatever the pane is doing. The first frames after a new material can take
about a second each while pipelines compile.

Two WebGPU traps found on the way (2026-12-11): a render target made with
`depthBuffer: false` is rejected when drawn into ("depthLoadOp must be set"),
which is also why `readRenderTargetPixelsAsync` returned zeros; and three
r169's WebGPU background ignores `scene.backgroundRotation`, so the cube sky's
yaw is applied in `skyCubeNode`.

The same trap twice (2026-12-11): three r169's TSL build walks a node again for
every use, so a chain where each step reads the last one twice (a hash, the fog's
band integrals) grows exponentially at build time, `.toVar()` or not. Both fixes
(`ground-fog-tsl.js` `worldFog`, `grass-tsl.js` `gHashN`) move the chain into a
`wgslFn`. A module the WebGL page also loads must create its `wgslFn` lazily: the
WebGL three build has none, and a module-level call broke the default page.

gfx-lab lighting, second pass (2026-12-11). The arms, gun and walls read flat grey
and too light indoors and the foreground too dark under trees. A/B on Kursk (indoor
spot 578.75,-847.17 and a spot under spruces at 520,-940) against WebGL with gfx-lab
on and off: gfx-lab halves the arm's light indoors on WebGL, so the port mattered.
Three faults, all fixed:
- The light's colours. gfx-lab's `gfxFloor` / `gfxSun` are the level's own ambient
  (+ global ambient) and diffuse (`gfx-lab.js` sets them per level), and `gfxFloorT` /
  `gfxSunT` are those times the row's tints and powers. The WebGPU port had a flat
  0.4 / 0.6 for both and no tints, which lost every level's light colour (Kursk's
  warm sun and violet interiors came out neutral grey). The note above that the
  level's colours "blew the ground out" no longer holds: with them El Alamein's sand
  matches WebGL's (207 against 207). They are now shared uniforms in `sun-shadow-tsl.js`
  (`setGfxLight`, `gfxLightRatio`), used by the terrain, the lightmapped statics
  (which had a flat 0.8 dimming in shadow), the grass, and, as tinted constants, the
  dynamic-lit materials (vehicles, bots, the first-person arms and gun).
- What casts. The depth pass drew the whole scene through one override material, so
  every card cast its whole quad: tree sprites and impostors (WebGL's `casts()`
  leaves out anything transparent without depth write), smoke and effects. Under
  spruces the ground was black. Casters now carry layer 26, flagged about once a
  second with gfx-lab's own `casts()` plus the terrain (WebGL traces its own terrain
  map; WebGPU has none), and the sun's camera sees only that layer. Something hidden
  by its layers drops out at the next scan.
- Alpha-cut casters (branch cards, wheel spokes) cast their cut-out: the override is
  a shadow node material now, and the renderer puts a material's `shadowNode` (alpha
  test on its map, `cutShadow`) in its place, as three's own shadow pass does.
- Shadow merges and shadow-only bodies (`static-batch.js`, bots behind the eye) sit on
  gfx-lab's `SHADOW_ONLY_LAYER` (27), which the scan counts as shown.
Result, both renderers at a pinned 1280x800 viewport, mean red level WebGL (gfx-lab
off) / WebGPU: indoors arm 84 (186) / 97, lower frame 54 (112) / 68, whole frame
51 / 58; under the spruces lower frame 40 / 55, whole frame 44 / 51. El Alamein in the
open: sand 207 / 207, the Lee-Enfield's wood (136, 80, 26) / (154, 99, 58) (pose
mismatched: the WebGPU frame caught a reload), was (169, 124, 80) before the tint fix.

Reflection and highlight (2026-12-11): `createDynamicLitNode` now takes the `envmap true`
cube reflection and the level's `materialSpecular` highlight, in the GLSL order (combine,
env mix by the texel's alpha in display space, skipped while shaded, then Blinn added in
linear), with `ENVMAP_SWITCH` / `SPEC_STRENGTH` read live. The cube lookup pre-flips x,
since three's cube node flips it. Every level ships a cube; only Berlin has a specular
table. These were not what made the guns light: the Lee-Enfield has neither stage, and
the DP's reflection moves its drum one level on WebGL (21 -> 21 env off) and two on
WebGPU (34 -> 33). Ruled out too: eye adaptation (`?gfxeyes=0`, drum 10 / 23), the
sun shadow (blanking the map leaves the wood as it was), layer 27 (no meshes there),
the mesh shade (1, 1, 1, 0 on both).

The guns' real cause: the grade. WebGL's post chain draws the world into its target and
grades the frame at `postFx.end()`, after the first-person arms, the cockpit glass and a
replay's arms have drawn into that target. `gpuPost.render()` graded and presented at
once, so those passes landed on the canvas ungraded: neutral and light where WebGL's
are warm (the same texture unlit read 32 / 39 on the drum). Now `render()` leaves the
post target bound and `gpuPost.finish()`, called beside `postFx.end()`, presents; the
cockpit glass also gets the world's depth there now. Result: the Lee-Enfield's wood
(136, 80, 26) / (137, 81, 29) at a matched pose; the DP under the spruces drum 13 / 21
(pose-limited crop), arm 36 / 41. Also: `createDynamicLitNode` holds `map` and reads it
when it builds, so a repaint after the bind (level-skin.js, soldier-skin.js) reaches it.
Left:
WebGPU is still slightly light under the trees; the ground and the grass take an up
normal, not gfx-lab's smoothed ground normal; the grass rocks on El Alamein are darker
than WebGL's (an older gap: the same with the gfx term off). `sunShade` and
`SUN_SHADOW.dark` / `darkStatic` are gone.

## Combat light (2026-12-11)

`combat-light-tsl.js` reads combat-light.js's eight slots (the same typed arrays
the GLSL chunk reads) into render-group uniforms, and fog-tsl.js multiplies each
fogged material's colour by `1 + flash` before the fog mix, by giving the fog node
its own `mix`. The slot loop is one WGSL function bounded by the constant 8, with
an early return when nothing is lit. The first version, a TSL graph unrolled eight
times, ran in every fogged fragment even when nothing was lit.

Left out: WebGL divides the flash by gfx-lab's dimming of the pixel
(`gfxLightNow`), so a shadowed wall flares as brightly as a sunlit one. WebGPU
adds it as in full daylight. Materials with `fog: false` get no flash on either
renderer.

## Water reflection (2026-12-11)

`water-reflection.js` runs on both renderers now. It draws the same mirrored
camera pass into a `RenderTarget`, and the sea (`water-look-tsl.js`) reads it
over the sky cube. What differs on WebGPU:

- **Clip depth runs 0..1.** The oblique near plane scales the plane by `1/(C.q)`
  and does not add the `+1` (three's ReflectorNode does the same).
- **The camera's coordinate system.** It must be set to the renderer's before
  the projection is built. Otherwise `render` rebuilds the projection and drops
  the oblique plane.
- **The target's rows run top down,** so the sea samples at `v = 1 - y`.
- **The view matrix goes in as four vec4 column uniforms.** A Matrix4 uniform
  did not pick up per-frame copies (the same fault as in sun-shadow-tsl.js).
- **No NaN guard on the read:** WGSL has no `isnan`.

Check: a red box hung over the sea on Wake reflects in the same place, the right
way up, on both renderers. Near the horizon the sea darkens by about the same
amount on both.

Cost on Wake, GPU-timed median frames, reflection on vs off: 27.2 vs 21.8 ms
looking out to sea, 47.8 vs 37.1 ms along the beach. The pass's own CPU time
is 7.8-9.6 ms against WebGL's 3.2 ms, every other frame (`every` 2).

The hidden-sea skip (`gate`): the sea carries r169's `occlusionTest`, and
`poll` reads the world pass's answer. That pass's render context is taken in the
sea's own `onBeforeRender`, because `renderer.isOccluded` asks whichever pass ran
last. r169 files an object that drew samples in the set it calls `occluded`, the
reverse of what the name says, so `has(sea)` means the sea was seen. A
`shortcut:` comment marks this for re-checking when three is updated. When no
answer comes for 30 frames, the sea counts as seen, as on WebGL.

Checked on Berlin: the sea counted as hidden on 60 of 60 frames and the pass
never drew (30.8 ms gated, 33.5 ms ungated). On Wake: seen on 40 of 40 frames
looking out to sea, hidden on 40 of 40 facing inland, seen again at once after
turning back. No GPU errors, no rejected promises.

## Downhill smoothstep (2026-12-11)

GLSL code here often writes a falling edge as `smoothstep(1.0, 0.7, x)`. WGSL,
and Metal under it, leave a smoothstep whose first edge is above its second
undefined. Write `1 - smoothstep(0.7, 1.0, x)` in TSL. Changed so far in
`boat-wakes-tsl.js` (the wake's soft sides), the reflection's edge fade in
`water-look-tsl.js`, and the fireball's soot in `blast-volume-tsl.js` (re-A/B'd:
the fireball now darkens to soot as on WebGL). A scan found no
other literal downhill edges in `*-tsl.js`. Edges passed as uniforms or variables
were not checked.

## Spark streaks dropped whole frames (2026-12-11)

Any blast with impact sparks failed the whole world pass on WebGPU: "Binding
size (256000) ... larger than the maximum uniform buffer binding size (65536)",
then an invalid bind group and an invalid command buffer every frame while the
sparks lived. `spark-streaks` (impact-sparks.js) is an InstancedMesh with room
for 4000. r169's InstanceNode picks a uniform buffer when the mesh's *current*
count is 1000 or less, which it is when it first builds (0), and then binds the
whole 4000-matrix array. On WebGPU the streaks now have room for 1000, and the
fill loop stops there (a `shortcut:` in the code). The tracers (1024, exactly
64 KB) are under the limit. On El Alamein after a blast, no other instanced mesh in
the scene had room for more than 1000 (other levels and later-made meshes not checked).

Capturing the canvas: read it in the same task as the frame that drew it.
Awaiting `device.queue.onSubmittedWorkDone()` in between lets the page present
the frame, and the canvas then reads black.

## Every level, with a blast (2026-12-11)

All 21 vanilla levels loaded on `?renderer=webgpu`, deployed, and a tank shell
went off 14 m away, with `device.onuncapturederror` listening from the moment
the device existed. The first level, Aberdeen, caught one bug, which hits every level that bakes grass:
the grass ground bake (`grass.js` `bakeGround`) drew into a mipmapped target,
and r169 attaches a view of every mip level ("mip level count (11) ... used as
attachment is greater than 1"), so the bake's commands were dropped and the
grass read an empty map. On WebGPU the bake now has no mips (a `shortcut:` in
the code; far grass may shimmer more). After that fix: 0 errors on all 21, at
load and through the blast, and no instanced mesh with room for more than 1024.
Not covered: vehicles, bots fighting, the other mods' levels.

## Depth reads, and motion blur (2026-12-11)

Why every depth read on WebGPU came out 0 (the haze notes above): r169's bind
group layout gives a depth texture with no compare function the default
"filtering" sampler, which WebGPU refuses for depth ("TextureSampleType::Depth
but used statically with a sampler ... Filtering"). The pipeline was invalid
and the whole command buffer dropped. Found by listening on
`device.onuncapturederror`, which the earlier tries never did. Fixed with a
fourth local patch in `vendor/three.webgpu.js` (`sampler.type =
'non-filtering'`, marked "local patch"; re-apply on any three upgrade).

The world target keeps its 4x MSAA. WebGPU cannot resolve depth, so its depth
texture is flagged `isMultisampleRenderTargetTexture` and read per sample
(`texture_depth_multisampled_2d`), as three's own PassNode does. A render
target made with `depthBuffer: false` still gets a depth attachment in r169,
with no load op (an invalid pass every frame), so scratch targets keep theirs.

Motion blur (`gpu-post.js` `motionBlur`, called where map.html calls WebGL's):
the same reprojection, shutter, longest smear, near fade and cut rules as
`MOTION_BLUR_FRAG`, 10 reads, into a scratch target and copied back with no
depth test, so the gun and cockpit glass still test against the world. Clip z
is the depth itself (0..1); the view-distance formula is the same. A/B on El
Alamein (`?motionblur=2`, localhost forces it off otherwise): still, then
eight frames turning 0.04 rad each, stepped by hand. The smear's length and
direction match WebGL's and the gun stays sharp on both. No GPU errors. Cost
lost in this session's frame noise (40-68 ms frames). Chase view, driving a
Kubelwagen and turning: the hull stays sharp, the near ground streaks (WebGPU
only; not set beside WebGL's).

The haze pass (`?gpufog`) could now read this depth instead of drawing the
scene a second time; not changed yet.

## Sun shadows rebuilt, and occlusion ported (2026-12-11)

The owner saw blocky shadows on WebGPU. The old TSL map was one fixed size with a single tap. `sun-shadow-tsl.js` now follows gfx-lab's `gfxMapLit`:
- The map size, tap count and softness come from the same quality table (`GFX.qualities[startQuality()]`, `?gfxmap` overrides). Medium is 4096, ultra 8192 with 16 taps.
- The square's radius is the level's `shadowRadius` (map.html passes it), and it is pushed 45% ahead of the eye.
- The redraw rules match gfx-lab's: on a jump, fast motion, every `GFX.shadowEvery` frames, or a radius change.
- Normal-offset and slope bias are as on WebGL.
- The depth texture has `compareFunction = LessEqualCompare` and Linear filters, so each Poisson tap is a hardware 2x2 PCF read. That is softer than WebGL's at the same tap count.
- Order matters: `.uv()` clones the node and the clone drops `compareNode`, so it is `MAP.uv(q).compare(z)`.

A/B at El Alamein (354, -1247): the barracks' shadow edge matches WebGL's, with no steps. Under the Kubelwagen WebGPU draws the body's shadow, where WebGL showed only the wheels.

Occlusion (`GFX_AO`, `GFX_BLUR`, `GFX_APPLY`) and the blasts' screen-space shadows are ported in `gpu-post.js` `occlusion()`. It runs after the world's draw, at half resolution, off the world target's depth texture:
- 12 taps for the occlusion, then a 7-tap depth-aware blur across and down.
- The blasts' 16-step march runs for the brightest `GFX.blastShadows`.
- Water masking is included (`gpuPost.waterLevel`, set by map.html).
- All loop counts are JS constants.

Checks:
- El Alamein: the darkening sits where WebGL's does (contacts, the car's underside, the wall's foot). Median frame 32.4 ms off and 33.2 ms on.
- 0 GPU errors on El Alamein, Wake (with a blast), Battle of Britain, and Berlin at ultra.
- Wake's sea is unchanged.

Still WebGL-only: the weather's wet/snow ground only (dropped, see "The last seven" below). The rest of this
list was ported the same night.

## Fog, the late effects and the bloom (2026-12-11)

`volume-fog-tsl.js` ports `GFX_VOL`, `VOL_BLUR` and the fog part of `GFX_APPLY`.
`gpu-post.js` `occlusion()` runs it after the AO:
- Each step of the march reads the sun map (`sunMapAt`).
- The ground-fog band and the clouds are WGSL functions with constant loop bounds.
- A 9-tap blur keeps depth edges, with a bilateral 4-tap upsample into the apply.
- While the fog pass is on, `holdGroundFog` takes the ground fog and near haze off the world's materials. The screen pass draws them instead, as on WebGL.

Shortcuts, each marked in the code:
- There is no traced terrain map. The band sits on the ground under the eye, and hills shade only inside the sun map.
- The 48 sun-shaft steps always run, weighted by whether the sun is on screen.
- A clamp to 0..64 stands in for `bfClean`.

The late effects (smoke, fire, the muzzle puffs) are drawn after `gpuPost.render()`, so the AO and fog no longer darken them. `hideLateWorld` runs on WebGPU too since 2026-12-11.

`presentTo` never takes the post's own target. A frame that threw once left it bound, and the next present wrote into the texture it was reading from (an invalid pass and a black screen).

Bloom now matches post-fx.js's. Before, `gpu-post.js` differed in three ways:
- It applied `grade.bloom` twice: once as the node's strength and once as `bloomK`.
- It fed the raw frame to BloomNode. That node keeps a whole pixel once it passes the threshold, and caps nothing.
- It ignored gfx-lab's `bloomGain` and `bloomThreshold`.

Now it uses post-fx's `BRIGHT` pass: capped at 2, only what is over the threshold, a soft knee of 0.25. The node's own threshold is 0. `bloomK` carries the grade, times gfx-lab's gain when `GFX.on`. The node's strength is 5/3, because post-fx adds its five levels at weight 1 and BloomNode's mip factors always sum to 3.

The muzzle flash showed the gap most. On WebGPU it was a dull glow with the front sight crisp, where WebGL veils the sight.

three r169 TSL rules learned here:
- `.toVar()` and `.assign()` outside an `Fn()` are never emitted, so they read 0. Wrap any graph with statements in `Fn(() => ...)()`.
- `wgslFn(code, includes)` calls the first function in its string. Each helper needs its own `wgslFn`, passed as an include.

Checks:
- Omaha, at the spawn with the sun on screen: the haze, the ground-fog billows and the glow toward the sun match WebGL's, in both the normal view and the fog-only debug view. The fog costs about 1 ms (median 28.4 to 30.0 ms).
- Berlin: the ground fog and haze match, and forced clouds render. 0 GPU errors on both.
- El Alamein muzzle flash, with the same dice and the flash pinned at 35% of its life. The brightness it adds around the muzzle:
  - WebGL: +19.5 and +24.3.
  - WebGPU: +20.8 to +31.8 over three runs.
  - WebGPU with no bloom: +15 to +20.
  - Run-to-run noise is about 5, because the gun's pose moves.
- The same scene with no flash: frame mean 124.9 on WebGL, 123 to 130 on WebGPU.
- Omaha spawn with the sun on screen: frame mean 145.2 against 145.1, top band 156 against 159.
- A Bren burst with the procedural flash on by default on WebGPU: 0 GPU errors and 0 JS errors.

First blast: on WebGPU the first blast after a load drew nothing (later ones did). `warmLateFx` returned at once there, so the effect pools were built, and their textures started loading, only at the first blast. Now it builds them on WebGPU too and skips only the sync `compile` (a shortcut, marked in the code). A tank shell at 20 m on El Alamein now matches WebGL from its first frame: fireball, debris, smoke and no white orb. One part still differs: the bright lens glare WebGL draws over the blast's first frames.

Still differs (superseded by the next section):
- The lens glare over a blast.
- Omaha's sea: greener on WebGPU, with a sharper reflection.

## The blast's first frames, and Omaha's sea (2026-12-11)

The lens glare was a test artifact, not a missing effect. The capture stepped `__mainLoop` with a fixed clock but left `performance.now` real, so the frame's `getDelta` jumped about and WebGPU's blast clock ran ahead (its frame 3 was WebGL's frame 8). With `performance.now` faked to the same 16.7 ms steps, WebGPU draws the flash ball and the spark streaks just as WebGL does. A tank shell at 20 m on El Alamein, brightness round the blast, frames 1/2/3/5/8/12/20/40: WebGL 208/202/193/171/148/135/104/92, WebGPU 211/202/191/169/148/132/106/92.

The one real gap was the smoke: after 20 frames it was darker on WebGPU (68 against 92). WebGL's blast shaders take the ground fog through blast-fog.js (`GF_PREMULT`); the TSL ports (blast-fx-tsl.js, blast-volume-tsl.js) had the distance fog only. Both now add `groundFogNode` at the card's (or the volume's) point, on premultiplied colour, as grass-tsl.js does. Still left out there: the height fog (Berlin's haze), marked as a shortcut.

Omaha's sea, at the waterline (1000, -985, facing the sea), three fixes:
- The mirrored ship was missing. The reflection renders the scene again, and on WebGPU every world material carries the ground fog and near haze in its own fog node (WebGL lays those on in its post pass, which never runs on the reflection), so the mirrored world came out fogged white. water-reflection.js now holds them off for that render (`holdGroundFog`, which now returns whether it took the hold, so a nested holder releases only its own).
- The sea's own light. WebGL's `gfxWater` (gfx-lab.js) darkens the body by the level's tuned light, takes the glint from the tuned sun and drops both in the sun's shadow. water-look-tsl.js now does the same through `gfxWaterLight` (sun-shadow-tsl.js, one shadow read for both).
- Measured with both fogs off, the two match: sea 173 against 168, far band 154 against 157, the seabed 123 against 125.

The near haze over the sea was the last gap, and the cause was the haze's height. WebGL measures each march step's height from the ground under that step (its terrain map's `ter.a`); WebGPU had no terrain map and measured from the ground under the eye everywhere. Seen from the beach, a ray to the sea runs down from the eye (20.1 m) to the seabed (17 m), so most of it was below the eye's ground (18.4 m) and counted as under the haze. Read off the march's buffer, the far sea band's optical depth was 0.21 where WebGL's was about 0.8. volume-fog-tsl.js now takes the heightfield as a half-float texture (as WebGL's map is), read bilinear at every step, with the eye's ground past an island's square as before (`outSea`). Haze alone (no ground fog, light terms off), far/mid/near bands: WebGL 110/119/128, WebGPU 111/120/130. Everything on: sea 152 against 154, far band 125 against 124. Still left out: the traced shadow line (`ter.r`), so the hills shade the shafts only inside the sun's map (a shortcut, in the file's header).

El Alamein after it, the frame mean at (354, -1247) looking three ways: WebGL 117/124/123, WebGPU 122/128/127, about as before.

The ships' funnel smoke at Omaha was pale on WebGL and dark grey on WebGPU. It is not smoke-plumes.js but the game's own effect bundle (effects.js, `E_muzs2_I` puffs: near black, alpha-blended, about 170 m out), pale on WebGL only through the distance fog. On WebGPU the ground-fog node also carries the near haze, and it was still on for the late effects and the near passes, so a puff took the haze a second time over the sea already hazed behind it. WebGL's haze is a post pass over the world alone. gpu-post.js now holds the near haze off (ground-fog-tsl.js `holdNearHaze`) from the end of the world's fog pass to `finish`; the ground fog stays on the late effects, as WebGL's `GROUND_FOG_FX`. The funnel patch (mean, with the smoke and without): WebGL 138.1/134.4, WebGPU 138.7/134.3 (it was 129.3/131.8).

Checks: verify, 5 known FAILs only. 0 GPU errors on El Alamein and Omaha.

## The brighter ground: the vignette and the bloom (2026-12-11)

A side-by-side at Wake's spawn (1189.4, -708.1), two views, showed the sand 12-16 brighter on WebGPU; El Alamein had been 4-5 brighter all over. Not the lighting: WebGL's sand did not move with the lab, its terrain map, the sun shadow, AO or the haze off, and a plain unlit colour map drew 230 on WebGL against 246 on WebGPU. The gap followed the screen, not the ground: the bottom and the corners differed, the middle matched. Two things, both outside the world's shaders:

- The first-person vignette (post-fx.js `FP_VIGNETTE`, up to 30% darker at the corners on foot) was never ported. gpu-post.js now draws it in the grade, eased toward `fx.fpView` in `finish`, with the carried MG 42's extra (map.html sets both, as for WebGL).
- The bloom ran at the grade's bare strength and threshold. `GFX.on` is false on WebGPU (map.html `BF_GFX_DEFAULT`), and the bloom's gain and threshold were gated on it, so WebGPU's bloom added nothing on El Alamein's sand where WebGL's added 12-14. gfx-lab.js `GFX_LOOK` (WebGL's enhanced graphics, or WebGPU) now gates the plain settings of the look that also hold on WebGPU: the bloom, the tracers' length, floor, fade and glow, the own body's shadow in first person and the bots behind you casting. `GFX.on` still gates the GLSL chunk patches and the WebGL targets.

Measured (patch means): Wake 232/239/235/241 against WebGL 232/239/233/238, sky 127 against 127; El Alamein 146/185/177 against 145/185/176. Frame means within 1-3 (the gun's pose differs per capture). 0 GPU errors. Not checked: the tracers' look after the change (no shot fired in the captures).

## The player's saved look (color-grade.js)

gpu-post.js keeps its own `createColorGrade` state, read from the same saved row per mod and map as WebGL's (`bfColor.v1:<mod>:<map>`), so a look picked on one renderer shows on the other. The film grade (`COLOR_GLSL` `filmGrade`) is in the grade node after the map's grade, and the lens settings (overall vignette multiplier, first-person darkness, radius, feather) drive the two vignettes. `?colortune=1` mounts the tuner on `gpuPost.color` once the grade pass is built. One difference: WebGL skips the exposure's linear round trip at 0 stops, WebGPU always does it (identical to the eye).

Measured on El Alamein with "Bleach bypass", the first-person darkness 0.6, radius 0.3 and the vignette x2 saved: patch means (brightness, chroma) WebGPU 108.2/36.6, 94.6/34.2, 189.5/61.3, sky 64.5/14.9 against WebGL 106.5/35.4, 93.4/33.9, 188.5/60.2, 63.6/14.6. 0 GPU errors.

## Berlin's smoke columns and the fog on own-fragment materials

A level sweep (Berlin, a control point, two views) matched WebGL within a few levels everywhere but the burning buildings' smoke columns (smoke-plumes.js): dark, distinct puffs on WebGPU, pale in the haze on WebGL. A node material with its own `fragmentNode` skips three's `scene.fogNode` (r169 `NodeMaterial.setup` applies the fog only when it builds the fragment itself), so each port had written its own fog: the plumes a distance-only mix of their own, the grass and the blast particles and fireballs the distance and ground fog without Berlin's height haze. fog-tsl.js now exports `fogAt(worldPos, viewDepth)`: the same distance and height fog as the scene's node plus the ground fog toward the point, as `{ F, C }` for `mix(rgb, C, F)` (premultiplied: `rgb (1 - F) + C F cover`). smoke-plumes-tsl.js, grass-tsl.js, blast-fx-tsl.js and blast-volume-tsl.js use it. Off Berlin the height term is zero and the result is the formula they had.

Checked on Berlin: the plume columns pale in the haze as on WebGL (sites are random per load, so per-column numbers differ; both renderers range from slightly lighter to about 16 darker than the background behind). A tank shell 30 m off, frame means 3/12/40: WebGPU 79.1/78.2/74.7 from 73.7, WebGL 76.7/77.5/75.2 from 74.3; same look by eye. 0 GPU errors.

## Every level against WebGL (2026-12-11)

All 21 exported levels (maps.json) were captured on both renderers: a control point (the third, or the last), 8 m off it, two
opposite views, each frame cut into a 4x4 grid of mean brightness. Weather, air and snow were on, the eye off (`gfxeyes=0`),
time stepped by hand so both renderers drew the same moment.

Fixed on the way:
- **The level row on WebGPU.** gfx-lab's `readLevel` never runs there (the lab is WebGL-only), so the row's `fx` (the eye and
  its strength at Wake, Midway, the Bulge, the Coral Sea and Britain), its weather and its air stayed at their defaults.
  gfx-lab.js `applyLevelRow(level)` applies all three; gpu-post.js calls it at each level change.
- **Rain and snow.** weather.js's field was built by the lab only. map.html builds it on WebGPU (`gpuWeather`), lit by
  ground-fog-tsl.js's tuned light and sun. The Bulge snows again (12,000 flakes, no GPU errors).
- **The ground's slope light.** level-shading-tsl.js's terrain term used a flat up normal, so a hillside turned to a low sun
  was as dark as the flat (the Bulge's hills 12-22 darker). It takes the tiles' own vertex normals now; the band matches
  within 1.
- **Underwater.** A swimmer's eye rides 0.25 m over the water, so a wave crest covers it; WebGPU then drew the water's
  underside, a flat grey sheet (Midway). gpu-post.js ports post-fx.js's `underwater` term into the occlusion pass (Snell's
  window, the ripples, the caustics, the colour taken by distance, the waver) and the colour filter into the grade;
  map.html hides the water mesh under it as WebGL does. Same frame under a crest: WebGL rgb 0/80/112, WebGPU 0/76/107.

Matched within about 5 per cell: Aberdeen, Battleaxe, Bocage, Gazala, Iwo Jima, Kharkov, Kursk, Liberation of Caen, Omaha
Beach, Stalingrad, Wake, Berlin, the Bulge (after the fixes above).

### The desert shadows (2026-12-11)

Tobruk 10-21 and El Alamein 7-15 brighter in shaded cells. Two causes, neither in the lighting:

- **Instanced casters cast nothing.** three r169's `RenderObject.getMaterialCacheKey` keys an object by its uuid only
  when `count > 1`, so an InstancedMesh of one instance (sandbag-break.js's near walls, mostly one) shared the sun map's
  depth override program with the plain meshes of its geometry. Built without the instance matrix, it drew at its mesh's
  origin. A fifth local patch in `vendor/three.webgpu.js` keys every InstancedMesh by uuid (marked "local patch";
  re-apply on any three upgrade). Tobruk's wall 72 to 59 (WebGL 49).
- **The bloom lit the shadows.** three's BloomNode spreads its widest mips far further than post-fx.js's dual filter: in
  a bunker's shadow at Tobruk it added +28 where WebGL's adds +2, on lit sand about the same. gpu-post.js now runs
  post-fx.js's own chain (bright pass at half size, four 5-tap halvings, four 8-tap tents back up, the grade's
  `bloomRadius` as the tents' reach), and BloomNode is gone.

Measured after: El Alamein within 2 in every cell of both views; Tobruk within 1 except the cell below; Wake within 1-4
apart from the gun's cell. 0 GPU errors.

Left open:
- **Tobruk's bunker shade.** One cell of the second view, the ground in a bunker's shadow, reads 45 against WebGL's
  34; the rest of both views is within 1. Not chased further.
- **Into the sun.** The near haze counts every march step as sunlit (its documented shortcut): Battle of Britain's horizon
  band +5-17 looking at the sun, the Coral Sea's parked plane a little hazier.
- **Single cells.** GuadalCanal +7-11 in one row, Market Garden +12 and the Philippines +11 in one cell each, WebGPU brighter.

### The last seven (2026-12-11)

- **The hills' long shadow** (`terrain-shadow-tsl.js`). gfx-lab's traced terrain map, as a 1024 half-float target: a
  220-step march toward the sun from each texel (the loop bound a JS constant, with a break), drawn in 16 scissored
  strips, one a frame, and again only when the level or the sun moves. `sunLit` multiplies by it, so everything that
  takes the sun shadow takes the hills'. The target keeps its depth buffer: told there is none, r169 left the depth
  load op unset and every strip was an invalid pass. The traced lines match WebGL's to 0.1 m (441 points around Omaha's
  (904, -1066)). The map also carries the ground's smooth normal (g, b), and `gfxLightRatio` now bends a ground point's
  normal to it as gfx-lab's `gfxGroundNormal` does (`groundNormal`): without it a slope turned from the sun kept some
  sun on its facets and the hill shadow took it away, 8-13 darker than WebGL there. After: within 1-2 per cell at yaws
  0 and 1.57, within 1-5 at 3.14 and 4.71 apart from the gun's cells. This changes every sloped ground on WebGPU, not
  only Omaha; only Omaha was A/B'd. `?gfxterrainhold=1` builds it without tracing.
- **The gun's and the sea's sun shadow** were already ported (the arms' lit copies call `sunLit`; the sea's look has
  `gfxWaterLight`). An extra light term on the arms doubled it (46 against 28 in sun) and was taken out again. Measured
  in sun: 28 against WebGL's 30.
- **Scope and suppression** (`gpu-post.js`). The scene blur is post-fx.js's (four halvings, two tents), mixed in by the
  suppression, the G load and the scope's edge; the scope's glass (distortion, chroma, the edge) is in the grade; the
  focus pull reads the depth at a quarter size. Market Garden: suppression 0.8 within 1-3 per cell, the scope within 2.
- **hideLateWorld**: the late world's own scene takes the world's fog node. Grids within 3.
- **Tree batching** (`tree-foliage.js`, `tree-foliage-tsl.js`). r169 applies the instance matrix before `positionNode`,
  which the card overwrites, so the card's material reads each instance's matrix itself (an instanced attribute) and
  turns the card about that tree's trunk. Wake's spawn, yaw 3.14: 712 draws against 988 with `?treebatch=0`, same
  picture. A kind is split at 1000 trees (r169 binds up to 1000 matrices as one 64 KB uniform buffer); Battle of the
  Bulge's largest is 695. The late-world pass hides the trees, so the batch empties and refills twice a frame (its
  matrices uploaded twice), as on WebGL.
- **The viewer pages**: index.html and kits.html load three's WebGPU build on `?renderer=webgpu` (as map.html does) and
  make their renderer with `createRenderer`. The browser's `envmap true` stage is an `outputNode` on the lit result
  (`model-envmap.js`); the Aichi Val matches WebGL. `controls-preview.js` makes a WebGPURenderer there (the bundle has
  no WebGLRenderer, so it used to draw black); a page without the WebGPU bundle keeps WebGL.
- **Wet and snow ground**: dropped by the owner's decision; no level uses them. Left as WebGL only.

A sixth local patch in `vendor/three.webgpu.js` (marked "local patch"; re-apply on any three upgrade): a four-wide vertex
colour carries its alpha, as WebGLRenderer's `USE_COLOR_ALPHA` does. Without it the bazooka's smoke trail
(`smoke-ribbon.js`) drew as an opaque grey sheet 50 m long; the tracers (`ballistics.js`) and gore fade by the same alpha.

### Relief, wakes, the eye in a vehicle (2026-12-12)

- **Terrain relief** (`level-shading-tsl.js`, for a level with a detail normal map: Berlin only). The GLSL's terms: the
  grain as a surface lit by the sky's share plus the sun's times its own cosine, over the flat ground's light, and the
  crevice term from the map's alpha, both fading out by `RELIEF.far`. WGSL's `dpdy` runs down the screen where GLSL's
  `dFdy` runs up, so both y derivatives are negated for the cotangent frame. Unflipped, the stones were lit from the
  side away from the sun and the ground came out 10-20 darker. Berlin, a street by the eastern flag, four yaws: the
  ground within 1-6 of WebGL. `?relief=0` turns it off on both renderers. The sun shadow is read once for the relief and
  the light ratio (`groundLit`).
- **Boat wakes** (`boat-wakes.js`, `boat-wakes-tsl.js`), on both renderers. Before, the wake was an even white band of
  one width with a hard edge where it began. Now:
  - The strip starts 1.5 m forward of the stern, under the hull (`BOAT_WAKES.under`), and grows in, narrower, over its
    first metre or two.
  - Its sides open with the hull's speed when laid (`spreadPerSpeed`, about 15 degrees each side), so it opens into a V.
  - Across, in metres: a churned line behind the screws, about the hull's width, gone within a third of the wake's life;
    two thin foam lines at the V's edges, broken into lengths along the track; and a faint broken sheet between.
  - The edges are ragged, more so with age, and the foam is streaked along the track (`track.x`, metres along it, fixed
    to the water).
  - On WebGPU it takes the sun's shadow and the tuned light (`gfxLightRatio`), as the fog chunk gives it on WebGL.
  - Checked by driving a Daihatsu out from Wake's carrier in chase view: the same look on both renderers, 0 GPU errors.
- **The eye in a vehicle** (`gpu-post.js`). WebGL's METER near cut is ported: seated in a first-person vehicle view
  (map.html sets `fx.eyeNear` to 3 m for both renderers), what is nearer is left out of the reading. If less than 8% of
  the view is past the cut, every cell counts whole. The meter writes each cell's far log, far share and all-four log;
  the adapt pass first sums the far shares (a 256-cell loop, constant bound), then bins by them. Wake, seated in the
  Daihatsu by the carrier: the world's three upper rows within 1-8 of WebGL, 0 GPU errors. That seat shows little
  interior, so how much the cut moves the exposure inside a tank was not measured.
- **The two fog items** turned out to be done already. With `GFX.vol` on (the default), `volume-fog-tsl.js` draws the
  ground fog's billows and measures the haze from the heightfield under each step, as WebGL's GFX_VOL does. The
  per-material term without billows (`ground-fog-tsl.js` `bfGroundFog`) only draws with that pass off. There WebGL draws
  no ground fog at all, so WebGPU's even layer is extra rather than missing. It was left as it is.

### Things frozen in the air, stalls in play (2026-12-12, after a play test)

Reported from five minutes on Berlin and Wake: tracers stuck in the air, two "grenades" floating, sandbags missing where
their collision still was, sparks and dust vanishing, big lag spikes, Wake falling to 5-10 fps.

- **Instanced meshes drew every instance at the first one's matrix** (local patch #11). r169's `InstanceNode` sized a
  uniform array by `instanceMesh.count` at the first draw; a mesh made with count 0 (tracers, spark streaks, gore
  chunks and decals, the near sandbags, the bombers) got one slot and every instance past it read slot 0. That is the
  stuck tracers, the floating chunks and the missing sandbags. The array also went to the GPU whole on every draw.
  Every instanced mesh now takes the instanced attribute, sent only when its version moves (patch #8).
- **Shader builds in play.** Measured with every `Nodes.getForRender` over 2 ms logged, 63 bots:
  - patch #12: a built shader stays cached after its last user goes (a respawn's kit built again each time);
  - level-warmup.js: on WebGPU the warm-up shows hidden objects and turns culling off for its `compileAsync` call,
    which otherwise skips them (the blast smoke and fire, 0.4-0.6 s each, built at the first blast);
  - map.html `warmLateFx`: the effect pools are warmed on WebGPU too (it was a no-op there);
  - patch #13: `compileAsync(object, camera, scene)` builds for `scene`; r169 used an empty scene, so warm-trickle.js
    and every subtree warm-up built fogless shaders never drawn (Wake's water: 0.9 s in play, again);
  - patch #14: unlit materials' keys leave out the lights. r169 keyed every material by the lights drawn with it,
    so a muzzle flash's light coming on or off built the visible world's shaders again;
  - patch #15: a draw whose pipeline a warm-up is still building is skipped, not thrown (the whole frame was lost).
  Wake, about 30 s of play after load: 56 builds / 1.9 s, worst frame 0.9 s before; 26 builds / 0.43 s, worst frame
  0.16 s after. What is left is a new bot body or vehicle part at 20-40 ms each.
- Bench, 63 bots, interleaved: Berlin WebGPU 44-51 fps against WebGL 64; Wake 54-55 against 76-77.

### Stalls, a dropped frame, the wrong textures (2026-12-12)

A Berlin play test on WebGPU: about 30 fps with no bots, and stutter. The headless benchmark (no bots, 1920x1080)
agreed: WebGPU 26-31 fps, 1% low 2-3 fps; WebGL 55-61 fps. Three causes found and fixed:

- **Shader builds in play.** three r169 keys a node material's build on its graph's node ids. `createDynamicLitNode`
  kept a graph per source material and light, and an atlas copy (bot-merge.js) or a clone was a new source each time,
  so it built again: 76 builds in 10 s, 25-50 ms each. The graph is now shared by every material with the same level
  light, reflection, highlight and map presence. The tint, the material's diffuse and the highlight colour and power
  are read per draw (`onObjectUpdate`), as the shade and the map already were. An alpha-cut source keeps its own graph,
  since its shadow cut reads its own map. Result: 7 builds in 10 s (0.12 s of stalls instead of 1.8 s); the benchmark's
  1% low went from 2.8 to 13 fps.
- **Clones lost their texture and light.** r169's `NodeMaterial.copy` copies no `map` and none of the per-mesh fields,
  so static-batch.js's merged meshes (`mergedMaterial`, a clone) drew the shared graph's first texture: a whole Berlin
  facade in one brick. The lit material is now a subclass (`litMaterialClass`, made on first use since WebGL loads the module too) whose `copy` carries them. The shade was already lost
  this way before the sharing.
- **A swapped geometry.** r169 keeps a render object's geometry from its first draw. rest-batch.js grows a bucket by
  giving the mesh a new geometry and disposing the old one, so WebGPU kept drawing the disposed one, and its dead index
  buffer threw the whole frame away (`setIndexBuffer ... not of type 'GPUBuffer'`, every frame, about 45 s into a
  match). Local patch #7 in `vendor/three.webgpu.js` (`RenderObjects.get`) remakes the render object when the mesh's
  geometry changed (re-apply on any three upgrade).
- **Buffers sent whole on every draw.** r169's `Attributes.update` uploaded every `DynamicDrawUsage` buffer on every
  draw, changed or not; rest-batch.js marks all of its buckets dynamic (100-plus meshes, up to 34,000 indices each), so
  they went to the GPU every frame (`writeBuffer`, the top native cost in the profile). Local patch #8: uploaded when
  the version moved, as WebGLRenderer does. `InstanceNode.update` relied on that upload for a dynamic instance matrix
  or colour past 1000 instances and now passes the version on instead. Every dynamic buffer in the viewer sets
  `needsUpdate` when it writes (checked: the 15 files that use the usage). Re-apply both on any three upgrade.
- On a frame the sun's map is drawn, its pass walked the scene's matrices just before the world's: the world's pass
  skips that walk (`updateSunShadow` returns true; map.html, as after the water reflection).
- **Uniform buffers written on every draw.** About 1,300 buffer writes a frame against 700-900 draws, for two reasons:
  - An r169 bug: `UniformsGroup.updateVector4` compared `w` against `offset + 4` (the next uniform's slot), so any
    Vector4 uniform (the shade on every lit mesh) read as changed on every draw and the object's whole buffer went
    again. Local patch #9 compares `offset + 3` (re-apply on any three upgrade).
  - The scene-wide values every material carries (the fog and ground fog, the sun's and the terrain's shadow, the tuned
    light, the lit node's switches, the fog's clock) were in three's per-object group, so each object kept a copy,
    rewritten on every draw as they moved or flipped between passes. They are in the shared `renderGroup` now, as
    combat-light-tsl.js's already were: written once a render call per graph.
  Writes a frame went from about 1,130 to 276 (pane, Berlin, no bots).
- **The bench's "no bots" was 63 bots.** map.html read `Number(botCount) || 63` under `?bench`, so `botCount=0` gave
  the default. It reads `botCount` whenever it is given now. Interleaved, Berlin, 1920x1080, vsync off:
  - no bots: WebGPU 122 / 105 fps, WebGL 117 / 92.
  - 63-64 bots: WebGPU 42-47 fps, WebGL 59-63. The 64-bot target (30) passes; WebGPU still trails WebGL there,
    the cost being r169's per-draw node and binding refresh (about 13 ms draw against 8).
- `WebGPUNodes: Unsupported background configuration` on every Berlin load: r169's environment path did not know a
  node sky, though its `Background` draws one. Local patch #10 drops the false error.
- The draw count read `info.render.calls`, which on WebGPU is a running total of `render()` calls; map.html
  `frameDraws` reads `render.drawCalls` there.

The German pistol's colour in the sun is the same on WebGL: it is the level's sky reflection on the P38 (`envmap true`,
the texture's alpha marks the metal as a mirror), left out while the gun is shaded.

### Per-draw cost with 63 bots (2026-12-12)

The gap to WebGL is CPU time in three r169's per-draw path (`_renderObjectDirect`, 37% of a 63-bot Berlin frame):
node updates, binding updates, the backend draw. It is not shader builds (none after the warm-up, 3.6 new render
objects a second) and not the sun-shadow pass (about 390 draws a redraw against WebGL's 2,000-odd single statics).

- `static-batch.js` builds its depth-only shadow merges on WebGPU too (map.html `casts`): shadow draws a redraw
  613 -> about 380.
- Patch #16, the node proxy's `set`: a write to `value` (every update callback, every draw) is a plain store, not
  `Reflect.set` through the proxy.
- Patch #17, `bfQuiet`: a draw of a still mesh (not skinned, instanced or batched) in a material that opts in skips
  its object-scope node updates and its object bind group, and runs them in full every 8th draw and whenever its
  matrix, `material.version`, opacity or alphaTest changes. Only level-shading-tsl.js's lit materials opt in: their
  object scope is the mesh's matrices and per-material fields. Materials with plain `uniform()` values changed in place
  (grass, weather, effects) must not opt in. About 430 of a Berlin frame's 800 draws take it. A check that ran the
  full update after every skipped draw found no buffer and no texture that would have changed (121,000 draws).

Interleaved A/B, 63 bots, 15 s (fps): Berlin WebGPU 43-50 against WebGL 60-62, Wake 60 against 74-78. Before this
round: 44-51 / 64 and 54-55 / 76-77. Still about 20% behind.

Battle smoke (`battle-smoke-tsl.js`) now takes the game's fog through `fogAt`, as the plumes do. Its port had a
linear fog of its own, so its puffs stayed dark in Berlin's height haze and the ground fog.

### Draw counts matched to WebGL (2026-12-12, second round)

Compared pass by pass against WebGL in the same scene, WebGPU drew about 150 more draws a frame on Berlin and 230 more
on Wake. There were three causes, all WebGPU-only:

- **Shadow casters** (sun-shadow-tsl.js `flagCasters`). It kept a verdict of its own per material, so a static merged
  into its cell's shadow merge afterwards still cast alone: 390 draws a redraw on Berlin against WebGL's 210. It now
  sets `castShadow` once a material, as gfx-lab.js does, and keeps what turns it off later (static-batch.js, bot-visuals.js,
  gore.js). The sun's camera takes the eye's layers plus 27 (shadow-only) and, through patch #18 (`bfCastersOnly` in
  `_projectObject`), only meshes with `castShadow`. It also draws without the sky.
- **The caster layer.** WebGPU marked casters with layer 26, which is vehicle-detail.js's merge layer. A caster's
  mask was then no longer 1, and vehicle-detail merges only meshes on layer 1 alone, so no parked hull ever merged.
  The layer is gone (see above).
- **The baked terrain shade** (level-shading.js `bindTerrainShade`). With the sun shadow on, WebGL skips it, because the
  real shadow replaces it. WebGPU applied both: statics under a roof drew darker than WebGL's, and props in differently
  shaded spots no longer shared static-batch.js's key, so they drew one by one. It now takes the same gate as the live
  combine (`GFX.on || (GPU && SUN_SHADOW.on)`).

Wake's main pass went 494 -> 265 draws a frame, and WebGL's is about 261 without its tree-depth passes. Interleaved
A/B, 63 bots, 15 s (fps): Berlin WebGPU 47-51 against WebGL 56-59, Wake 64-66 against 74-76. That is about 12% behind;
WebGPU now issues fewer draws than WebGL, so the rest is three r169's cost per draw.

### Handover: where the WebGPU work stands (2026-12-12, end of session)

Nothing here is committed, uploaded or deployed. WebGL is still the default; WebGPU is `?renderer=webgpu`.

**Latest request.** Make WebGPU 5x faster than WebGL with 63 bots and no lag spikes, or prove the ceiling with numbers.

**Where it stands** (interleaved A/B, 63 bots, 15 s):

| Map | WebGPU | WebGL |
|---|---|---|
| Berlin | 47-51 fps | 56-59 fps |
| Wake | 64-66 fps | 74-76 fps |

WebGPU now issues fewer draws than WebGL. What's left is three r169's CPU cost per draw.

**Uncommitted changes this session:**
- vendor/three.webgpu.js:
  - patch #16, the proxy `set` fast path;
  - patch #17, `bfQuiet`;
  - patch #18, `bfCastersOnly` in `_projectObject`.
- level-shading-tsl.js: `bfQuiet` on lit materials.
- sun-shadow-tsl.js:
  - casters by `castShadow`, no layer 26;
  - no sky in the shadow pass.
- level-shading.js: the `bindTerrainShade` gate for GPU.
- battle-smoke-tsl.js: `fogAt` fog.
- map.html: static-batch shadow merges on GPU.

**The ceiling proof (in progress).** A frame can't be faster than its slowest required part:
1. The main thread's work that doesn't depend on the renderer: the bench's `ai + world + visuals + fx + hud`. Also the rest of `js - draw`.
2. The GPU's time per frame: the bench's `gpuMs`.
3. The display's refresh: `requestAnimationFrame` never runs faster than the monitor (60/120/144 Hz). The bench turns vsync off; real play can't.

5x WebGL is 290 fps on Berlin (a 3.4 ms frame) and about 375 fps on Wake (2.7 ms). Earlier runs read `js - draw`, the main thread's work outside the render, at about 6-7 ms on Berlin with WebGL. That alone caps Berlin near 145-165 fps even if rendering cost nothing: at most about 2.5-2.8x WebGL. This reading is still to be confirmed with the full bench JSON:

```bash
node tools/bf1942-models/bench_63.mjs --runs 1 --warm 20 --secs 15 --params renderer=webgl --out /tmp/full-webgl.json
```

The same with `renderer=webgpu`. Read `parts` (ai, world, visuals, fxTicks, draw, present, hud) and `gpuMs`.

**Next steps:**
1. Confirm the floor above from the JSON and state it with numbers.
2. Keep cutting the per-draw cost. Options:
   - `bfQuiet` could also skip `geometries.updateForRender`, with care for static-batch's index rewrites;
   - a per-object cache in `RenderObjects.get`;
   - interleaved vertex buffers to cut `setVertexBuffer` calls;
   - pricing a three.js upgrade (the 18 local patches to redo).
3. Spikes: check p99 and 1% low in the bench lines, and hitches over 40 ms (`bench.js`).
4. Still open:
   - the flame "too fast" report. The fire clocks run at 1.00x on WebGPU and the shader maths matches the GLSL, so the cause is not found;
   - the battle-smoke fog fix and the shadows in play, not yet looked at in the game.

Known pre-existing verify FAILs (5): audit_sides Armoury, blast_tiers flame volume, bot_names 64x64, Custom Game version, controls CrossHairColor.

**Ceiling, measured** (Berlin, 63 bots, M1 Max, 1920x1080, vsync off, one interleaved pair, bench `parts` in ms a frame):

| | WebGL | WebGPU |
|---|---|---|
| fps | 60.8 | 53.0 |
| median frame | 15.4 | 17.5 |
| sim (ai 0.6, world 1.0, bot bodies 3.0-3.2, fx 0.4, after 0.3) | 5.46 | 5.36 |
| draw | 7.56 | 9.87 |
| present | 1.40 | 1.34 |
| hitches over 40 ms | 11 | 13 |

5x WebGL is 304 fps, a 3.3 ms frame. The game's own step, `sim`, is 5.4 ms on both renderers and has nothing to do with the renderer. With rendering, presenting and the GPU all at zero, the main thread still can't pass 1000 / 5.4 = 185 fps: at most 3.0x WebGL, on this machine, with 63 bots. In real play, `requestAnimationFrame` also stops at the display's refresh (60/120 Hz).

Going past 3.0x would need the bot bodies (3 ms) and the world step off the main thread or cheaper. That is game work, not renderer work. The GPU's own time is not measured: the WebGL timer over ANGLE/Metal over-reads (frame-pacing.js), and WebGPU's timestamp queries (r169 `trackTimestamp`) are not wired into the bench yet.

## Stable 60 fps: what misses it, measured (2026-12-12, third round)

Asked for: a solid, stable 60 fps with 63 bots, or proof of what stops it without making the game look worse.
Testers on fast gaming PCs report 30 fps or lower, with spikes.

### Why a 60 Hz screen shows 30 with spikes
- On a 60 Hz screen, a frame whose main thread runs past 16.7 ms waits for the next refresh. It shows for 33 ms.
- The bench's trace (`?benchtrace`) shows exactly that: a 22 ms frame gives a 32-33 ms gap, then a short one.
- Before this round, the JavaScript on Berlin with 63 bots (WebGL, M1 Max) measured 16 ms on the median frame and 20 ms at p90.
- So about a third of frames missed a refresh, and the game flickered between 60 and 30. That is what testers see. A faster CPU only helps if it brings almost every frame under about 15 ms (16.7 minus presenting).

### The lag spikes: found and fixed
- The frames of 40-70 ms were `bot-merge.js` `atlasFor`, run from both `v:corpses` and `v:mergeShadow` in the bench's parts.
- It painted a new kit's texture atlas, then read one pixel back with `getImageData` to check the paint. On a GPU-backed canvas, that read waits for all the queued paint and copies it back: 40-55 ms in one frame, each time a new kit was merged (a far man or a corpse).
- The read guarded nothing that `pictureReady`, checked earlier in the same `build` call, and `drawImage`'s own throw on a closed or broken picture don't already cover. It is removed.

WebGL, Berlin, 63 bots:

| | Before | After |
|---|---|---|
| Hitches over 40 ms in 15 s | 11-13 | 1-4 |
| Worst frame | 71 ms | 39-88 ms (see below) |
| 1% low | 16-20 fps | 17-27 fps |

### Left of the spikes: the first draw of a new atlas
- The rest of the spikes (35-80 ms in `draw`, about 10 in 15 s on WebGPU, 1-4 on WebGL) are the same event, one step later.
- WebGPU builds a node material and pipeline for the new atlas material (`bfAtlasCopy`). WebGL uploads the atlas and its mipmaps.
- Fix to make: build the merged mesh, then prepare it off the frame (`renderer.compileAsync`, and the texture's upload through `initTexture`). Keep the man's own parts drawn until that resolves, so nothing looks different.

### The steady cost: what each part costs (A/B inside one fight)
Measured with `bench_63.mjs --ab`, which now also switches the phase run's big parts. WebGL, Berlin, 63 bots, JavaScript ms a frame:

| Part | Cost |
|---|---|
| Drawing the bots | 2.8 |
| Post-effect passes (22 full-screen `render()` calls a frame, CPU side) | 2.3 |
| Bot bodies driven on the page (the AI's thinking is already in a worker) | 1.7 |
| Sun shadow redraw (every other frame, so about 2.6 on the frames it runs) | 1.3 |
| Noise ("nothing switched") | ±0.5 |

With all of them off, the frame is 7.7 ms. That is the world, the HUD and three.js's walk of the level.

### Getting to a stable 60, with nothing looking worse: the plan, in order
The target is a JavaScript p99 under about 15 ms. Today it's a median of 15-16 and a p90 of 20, so about 5 ms a frame has to go.
1. **Atlas first draw off the frame** (above): removes the remaining 35-80 ms spikes.
2. **Shadow redraw on every frame at half the cost** instead of every other frame at full cost. Even frames beat cheap frames: every other frame at +2.6 ms is what tips them over 16.7.
3. **Post chain in fewer passes.** 22 `render()` calls of one quad each cost 2.3 ms of JavaScript. Merging passes that read the same inputs (fog, bloom's prefilter, eye adaptation) into one shader changes nothing on screen.
4. **Bots:** skeleton uploads (`Skeleton.update` `toArray`, 3% of the main thread), the 215 scene nodes per man (README "What each element costs"), and the shadow casters' merge.
5. **The level's walk:** three.js visits about 4,800 level nodes a frame, most already drawn merged (performance-60fps "What is left").

Not proven yet: whether 1-5 reach a p99 under 15 ms on this Mac. Each needs its own A/B. Nothing here needs fewer bots, lower detail or a lower resolution.

### Bench tools added
- `bench_63.mjs --phases`: the page's phase run, in the same fight.
- `--ab` now includes `part: shadows`, `part: effects`, `part: botsHidden` and `part: botAi`.
- `?benchtrace` adds the per-frame trace and every timed part of each frame over 18 ms to the result.

### Round 4 (2026-12-12): first draws of merged men
- **`BOT_MERGE.prepare`** (bot-merge.js, map.html):
  - A new kit's atlas is finished off the frame with `createImageBitmap`.
  - Its merged material is warmed by `level.warmSubtree` before the man is drawn merged; until then his own parts draw.
  - On WebGL this took the atlas upload out of the frame: hitches over 40 ms went from 11-13 to 0 in one run. In another they were 8, from `v:corpses`, see below.
  - On WebGPU, r169's `compileAsync` builds the node material synchronously. The warm-up moves that cost into the simulation step instead of removing it.
- **Merged skeletons padded to a multiple of 32 bones** (`paddedSkeleton`). WebGPU keys a skinned shader's build by its bone count, so every kit's own count built a new 25-30 ms shader. Now all merged men share two builds per match: checked live, 2 builds in 60 s, both at 64 bones.
- **What still spikes on WebGPU:** first appearances, at 17-30 ms each (up to 110 ms when several land in one frame):
  - a corpse batch (`rest-batch`), with and without the atlas attribute;
  - the first blast volume;
  - gore chunks, decals and particles;
  - a weapon or helmet not drawn before;
  - a static merge (re)built after load.

  Across the level's 8,813 materials there are only 129 distinct material keys, so after these first draws the cache holds. The 35-second bench is mostly that first window.
  Next fix: warm these at load, as `warmLateFx` does for effects (`rest-batch` both layouts, gore, blast volume both depth modes, every kit's weapon and headgear).
- **WebGL `v:corpses` spikes (33 ms, a few a match):** not yet profiled. The likely cause is rest-batch baking a body's vertices into its batch on the frame he comes to rest.
- **Steady cost:** unchanged by this round. JavaScript median about 16 ms (WebGL) and 18-19 ms (WebGPU, a loaded machine), p90 20-23.
- **Where `v:corpses` likely spikes** (rest-batch.js, read, not measured):
  - `createBucket` `grow` doubles a bucket by copying it into a fresh geometry, which uploads again in full: a new VAO on WebGL, new buffers on WebGPU.
  - `add` also skins every part of the body on the CPU, in the frame he comes to rest.
  - Next: give buckets their full size from the start (the match's body cap is known), and bake one body a frame.

## Round 5 (2026-12-13): three visual bugs, and 60 fps with 63 bots

Asked for:
- three visual bugs fixed: ADS showing half the gun, a doubled sniper reticle, packs floating over swimmers;
- then a steady 60 fps with 64 bots on any map, or proof of the ceiling.

Nothing here is committed.

### ADS: half the gun gone (patch #19)
- **Symptom:** many weapons drew only the front half when aiming. The rear sight and the hands were missing, and a blurred ghost of the front half lay over the sharp one.
- **Cause:** r169 keys a built shader by the *number* of clipping planes, not by the planes. The built shader keeps the plane array of the `ClippingContext` it was first built in.
  - ads-focus.js draws the gun twice: a near pass (blurred) and a far pass (sharp), each with one global plane, in render contexts of their own.
  - The near pass's shader read the far pass's plane. It clipped away exactly what it was meant to draw, and drew what the far pass draws.
- **Fix:** patch #19 in `ClippingContext.updateGlobal`. Every context gets one shared plane array per plane count (`_bfGlobalPlanes[l]`), so a shader reads whatever planes the current `render()` projected.
- **Checked live:** WebGPU, Omaha, Engineer's Kar98k. The hands and rear sight now draw blurred and the front post sharp, as on WebGL.

### The sniper scope
- The doubled crosshair was the same clipping ghost, so patch #19 fixes it.
- Also fixed: `pip-scope-tsl.js`'s rim used a downhill `smoothstep(uRimIn, uRimIn - 0.08, ...)`, which is undefined in WGSL. It is now `1 - smoothstep(uRimIn - 0.08, uRimIn, ...)`.
- The weathered glass stays. That is `sniper_wide.png` on the ring and the chips in `reticle_german.png`.
- Checked live: one reticle, the tube's dark ring and the lens.

### Packs and pouches floating over swimmers (bot-merge.js)
- **Cause:** `build()` updated the man's matrices through `scene.updateMatrixWorld(true)`. bot-visuals.js `lodMatrices` overrides that:
  - a man already drawn merged (`__bonesOnly`) gets his bones updated and nothing else;
  - a hidden rig gets nothing.
  
  A rebuild while merged (a swimmer putting his weapon away changes his parts) therefore baked his rigid parts (packs, pouches, canteen) where they last were. The shape is cached for the kit (`shapes`), so every later man of that kit wore the gear hanging in the air.
- **Fix:** `build()` takes the full walk, `scene.__baseUpdateMatrixWorld`.
- **Not reproduced live** (swimmers can't be summoned on demand). Found and fixed from the code.

### 60 fps: what changed

**1. The sun shadow keeps a cached map of what never moves** (`sun-shadow-tsl.js`; `?gpushadowcache=0` turns it off).
- The level's frozen subtrees are drawn into a second depth map, `rtStatic`:
  - the level root's frozen children (level-statics.js `freeze`);
  - each parked vehicle;
  - the terrain's edge;
  - the static merges.
- Each shadow redraw copies that map into the live one (`copyTextureToTexture`), then draws only what moves on top of it: men, driven vehicles, effects.
- The static map is redrawn when any of these happens:
  - the frozen set changes (a vehicle thawed for a ride, or parked again);
  - a frozen parked hull's own shown state, or its children's, changes (vehicle-wrecks.js swaps in its wreck);
  - the snapped centre moves;
  - 2 s pass.
- To keep it from redrawing on every step:
  - the centre snaps in steps of 64 texels instead of 1;
  - the look-ahead push turns in 8 sectors.
- Checked at a fixed pose on El Alamein: the palm shadows match with the cache on and off.

**2. Tried and reverted: the men left out of the sea's reflection.**
- In-fight A/B: 0.1 ms saved on Wake, nothing on Berlin.
- Not worth soldiers vanishing from the reflection, so it was taken back out.

**3. A corpse's merge and its bake land in different frames** (`bot-visuals.js` `batchCorpse`).
- A dead man's parts seldom match his living merge (he dropped his gun), so his shape was built new (up to 12-14 ms) and then baked (up to 9-12 ms), in the same frame.
- When the build is slow (over 2 ms), the bake now waits for the next stillness check, a quarter second later.
- The bench's `corpses.batchMs` (merge max, bake mean and max, the whole) now reports this.

### Measured
WebGPU, M1 Max, headless Chrome, 1920x1080, 63 bots, vsync off.

**Run to run, the same build spreads by about 9 fps on Berlin** (49-58 fps across five runs of identical code). So:
- a single before/after pair proves nothing;
- the changes are judged by `bench_63.mjs --ab`, which switches them inside one fight.

The A/B gained two switches: `shadow cache`, and (since removed) `bots out of reflection`.

| Switch (in-fight A/B, saves ms a frame) | Berlin | Wake |
|---|---|---|
| shadow cache | 0.4 (-0.2..1.3) | 0.5 (0.3..0.6) |
| bots out of reflection (reverted) | -0.3 (noise) | 0.1 |

Three interleaved pairs on Berlin (new, then old = `gpushadowcache=0&reflectbots=1`):

| | fps | JS median | JS p90 |
|---|---|---|---|
| new | 54.0 / 55.0 / 49.3 | 16.6 / 16.3 / 17.7 | 20.1 / 19.1 / 22.0 |
| old | 57.1 / 52.5 / 53.7 | 15.6 / 16.9 / 16.6 | 19.3 / 20.7 / 21.3 |

Hitches over 40 ms in 15 s: 5-8 for both.

**Corpse batching:** the merge part of a corpse's frame went from up to 12-14 ms to 0.1-0.2 ms (its build now has a frame of its own). The bake itself still peaks at 9-12 ms (mean 1.2-2.2).

**What the spikes are, from a build log** (a timed `nodeBuilder.build()` hook, removed again):
- In the bench's 20 + 15 s window, about 5 frames in 15 s take a first-time node build of 19-28 ms. On Berlin these were:
  - rest-batch buckets on a new look;
  - a bouncing mine;
  - a medic's helmet;
  - a T34 wreck;
  - an M40 shell;
  - an ammo box;
  - a gore stump;
  - rocket smoke.
- Each is a different look (side, highlight), not a cache miss: patch #12 already keeps built shaders.
- After 90 s of play only 3 builds remain in 20 s, and hitches over 40 ms drop to 3 in 20 s.
- The JavaScript is 21 ms a build in r169 and can't run off the frame (`compileAsync` builds synchronously). The fix is to build them at load (README round 4's plan): rest-batch's plain-mesh variants of every kit material, gore, shells, mines and wrecks.

### What is left, and the ceiling
Berlin, 63 bots, a frame's main thread (bench `parts`, ms):

| Part | ms |
|---|---|
| sim: AI 0.6, world 1.0, bot bodies 2.5 | 4.2-4.9 |
| draw (three r169 projecting and encoding about 500-650 draws) | 9.4-10.8 |
| present | 1.3 |
| JS median / p90 | 15-17 / 18-22 |

A 60 Hz screen needs every frame under 16.7 ms:
- **Wake** is at a 12.9 ms median, but its p90 of 16.9 still drops some frames.
- **Berlin** misses on about half its frames.

The draw step is the biggest part, and it is three r169's CPU cost per draw: `_projectObject`, `_renderObjectDirect`, bindings, `writeBuffer`. Earlier rounds already merged the statics, the far men and the bodies. What is left to cut, by size:
1. **three's per-draw cost** (9-11 ms): price an upgrade (19 local patches to carry), or fast paths in `RenderObjects.get` and the bindings update.
2. **First builds at load** (the p99): the list above.
3. **The rest bake's 9-12 ms peaks:** bake one mesh a frame (a generator in `rest-batch.js` `add`).
4. **Bot bodies on the page** (2.5 ms) and the far men's animation: a cheaper rate for men far off.

The game's own step (4-5 ms) isn't the renderer's. Even if drawing cost nothing, Berlin's main thread outside the draw (6-7 ms) would allow about 150 fps. So 60 is reachable on the CPU side. What stands in the way is three r169's per-draw overhead and the first-build stalls, not the GPU and not the number of bots.

## Round 6 (2026-12-13): first builds 7x cheaper, the corpse bake and the warm trickle

Asked for: the two spike sources Round 5 left. Shaders were built on their first draw (19-28 ms each), and a corpse's bake took 9-12 ms in one frame. Nothing here is committed.

### Node builds: patch #20, a type memo (vendor/three.webgpu.js)
- **Measured:**
  - A CPU profile of 40 forced builds on Berlin (cache cleared, each material cloned and compiled) put about 40 % of the time in r169's type inference: `OperatorNode.getNodeType`, `MathNode.getInputType`/`getNodeType`, `getTypeLength`.
  - Each operator asks its children for their types several times. Each child asks its own children again. Nothing is kept.
  - On this game's deep graphs (the fog functions, the sun shadow, the lit look) that ran to 90-190 ms a build in that run (20-28 ms in normal play).
- **Patch #20:** `bfTypeMemo` keeps an operator's and a math node's type per builder, keyed by node id, `output`, shader stage and build stage.
  - The builder is made fresh for every build, so the memo never outlives a build.
  - `?typememo=0` (or `globalThis.__bfNoTypeMemo`) turns it off.
- **Checked:** the same 60 materials (lit statics, effects, skinned men, water, the weather field) compiled with the memo off and on.
  - All 60 gave byte-identical WGSL, comparing the memo-on pass against a second memo-off pass. The very first pass also caught one-off builders, so it can't be compared.
  - 60 builds took 6.1-7.8 s without the memo and 1.0 s with it.
  - Re-profiled after the fix: no type function above 2 %.
  - A look at El Alamein in the pane: water, fog, bloom and shadows as before.
- In steady play after 20 s, only about 5 builds land in 15 s. So memo on against off barely moves the bench's fps or hitch count (three interleaved pairs: hitches 8/4/5 against 10/3/7). The gain is in each first appearance, about 3 ms instead of 20+, and in the level's load.

### The corpse bake in slices (rest-batch.js `begin`, bot-visuals.js)
- **Measured split of a body's bake:** near parts up to 5 ms, the merged copy up to 6.3 ms, buffer writes up to 1.4 ms.
- **`bake` is now a generator** (`bakeSteps`) that yields every 2,048 vertices.
- **`begin(owner, parts, far, at)`** returns a job:
  - `step(ms)` bakes on for about that long and returns `'more'`, or true/false at the end.
  - Nothing changes until the last slice puts the owner in his cells, so `cancel()` leaves everything as it was.
  - `add` is `begin` run to the end (gore, kit drops).
- **bot-visuals.js:** a body's bake runs `BATCH_SLICE_MS` (1.5 ms) a frame.
  - Meanwhile the body is drawn on his own parts, not merged.
  - It is cancelled if he moves (ragdoll awake, falling, thrown, seated) or his `restSig` changes.
- **Test:** `tests/test_rest_batch_slices.py`. A sliced bake ends with the same vertices as `add`, and nothing is in the batch before the last slice or after a cancel.
- **Measured:** the bake's slices peak at 5-9 ms (one slice can't stop inside a 2,048-vertex block), against 9-12 ms whole. That is the worst slice, often the first frame's.

### The warm trickle on WebGPU (warm-trickle.js)
- **Found in the heavy-frame trace:** `p:warm` at 10-19 ms. On WebGPU the trickle had two problems:
  - It read a WebGL-only field to decide whether a texture was up, so every texture read as owed.
  - It counted a material as built only once the trickle itself had compiled it, so each walk queued meshes the frames had long built: 1,370 waiting, 600 compiles in 35 s.
  
  r169's `compileAsync` builds node materials synchronously, so each compile only moved a build into the walk's frame.
- **Now, on WebGPU:**
  - textures only, judged by three's own record (`renderer._textures.get(t).initialized`);
  - no compiles (the frame that first draws a material builds it, about 3 ms since patch #20);
  - the walk done 1 ms a frame (`textureWalk`).
- **Measured:** the walk's worst frame went from 16.6 to 1.4-3 ms. Heavy frames with `p:warm` over 5 ms went from 2-11 a run to 0.
- WebGL's trickle is unchanged.
- The bench result now carries `warm` (`warmTrickle.stats()`, with `walkMax`). The A/B has a `warm trickle` switch.
- `?shots` now exposes `window.__renderer`, `__scene` and `__camera` (for the node-build profile).

### Where the frame stands
Interleaved Berlin runs (63 bots, WebGPU, M1 Max, idle machine):
- 54-59 fps;
- JS median 15-16.5 ms, p90 18-20;
- 3-5 hitches over 40 ms in 15 s;
- 1% low 20-24 fps.

The steady cost is unchanged from Round 5, and so is the ceiling there: three r169's per-draw cost of 9-11 ms.

What still spikes, from the heavy-frame trace:
- **`v:mergeShadow`, up to 14 ms:** a living man's merge built on a new parts set (bot-merge.js `build`, on a shape-cache miss).
- **`v:corpses`, 10-13 ms:** the corpse loop besides the bake.
- **`draw` spikes:** first draws, now cheaper.

### Round 6b (2026-12-13): the blink, the shaking hands, hanging tracers
Seen in play on WebGPU, after Round 5's fixes. A browser that cached the old modules keeps showing the old bugs: `python -m http.server` sends no cache headers, so reload with the cache bypassed (Cmd+Shift+R).

- **The aimed gun blinked, its body gone every other frame (vendor/three.webgpu.js patch #22).**
  - Cause: a built shader is shared by every pass with the same clipping-plane count, and r169's ClippingNode read the plane array of the context that built it, once per render. So ads-focus.js's near pass could draw with the far pass's plane, and mg-feel.js's mounted-gun split (material planes) could do the same.
  - Fix: ClippingNode's planes now update per draw, from the draw's own clipping context (the node frame carries `renderObject.clippingContext`).
  - Checked: 60 consecutive frames of the aimed Kar98k, captured from the canvas in the frame they were drawn. The rifle's body is there in every one. A first try with a second dummy plane per pass also worked, and was dropped for this.
- **The hands shook against the rifle (hand-weapon.js `shiftViewmodel`, arms-rig.js `eyeShift`).**
  - Cause: the viewmodel and its camera sat at the soldier's world position, about 2.5 km from the origin. The GPU skins in world space in float32, which moves in steps of 0.1-0.2 mm out there: pixels at a 16-degree aimed view. The rifle's matrices are made on the CPU in float64, so it held still and the hands shook against it.
  - Fix: the pass is drawn about the eye. The root (which copies the main camera every update) subtracts `eyeShift`, and the camera is moved by the same amount, then both are put back.
  - The sun-shadow lookups (sun-shadow-tsl.js `sunLit`, gfx-lab.js `gfxSunLit`) add `VM_EYE_SHIFT` (gfx-lab.js) back, set to the eye only during the arms' pass, so a hand under a roof is still shadowed.
  - The shift is undone in a `finally`.
  - Measured: bone translations at draw went from ~2,500 to ~1 m. The CPU-side hand-to-rifle offset was constant to 1e-4 m before and after, so this was the GPU alone. WebGL draws the same.
- **Tracers hung in the air (vendor/three.webgpu.js patch #21).**
  - Cause: r169 drew an InstancedMesh at count 0 as one instance, so the last matrix in the buffer stayed on screen until the next streak. That is the tracer streak where the last round stopped, and impact-sparks.js's last spark streak at the ground.
  - Fix: count 0 now draws nothing, as WebGL does.
  - Checked with a probe quad at count 1 then 0 in Berlin.
- **Instanced meshes a frame behind (patch #21b).**
  - Cause: InstanceNode passed the matrices' version on in `update`, which r169 runs after the draw's attribute upload. Every instanced mesh drew the previous draw's matrices.
  - Fix: it now runs in `updateBefore`.
- **Not reproduced: the muzzle and ground smoke flicker.** In Berlin, after an StG 44 burst into a wall, 40 consecutive frames captured on an 8x6 grid showed no cell flipping back and forth. The ground spark streaks fit the count-0 bug above. Smoke-plumes.js draws with an InstancedBufferGeometry, which patch #21 does not touch. Effect meshes are culled per quad (effects.js `EFFECT_CULL`, `?fxcull=0` turns it off), so that is the next suspect if the owner sees it again.
- **Not watched: a real tracer clearing.** No tracer came near in 15 s of the bots' fight. The renderer side was checked with a probe quad, and the streak mesh's count does return to 0.

## Patch #23 (2026-12-14): the second ribbon of a kind sent no vertices

A plane's wingtip vapour drew from one wing only, nearly always the left.
`_renderObjectDirect` uploaded a draw's changed geometry only when
`nodes.needsRefresh` said so. The monitor it asks is the node builder state's,
shared by every object whose material builds the same shader. Once the first
of them had drawn in a frame, the rest were compared on their material alone,
so a second wingtip ribbon (the right, made after the left) never sent its new
vertices and drew stale or empty buffers. Proof:
- hiding the left trail made the right one draw;
- with every wingtip mesh forced to red, a white line still showed, drawn from
  buffers the forced write never reached.

`vendor/three.webgpu.js` now runs `geometries.updateForRender` on every draw,
after `updateBefore` as #21b needs. It sends only the attributes whose version
moved. Any set of identical, per-frame-rewritten meshes was hit the same way:
several rockets' smoke trails, several contrails.


## The aimed rear sight blinked: the near pass's own plane count (2026-12-14)

Aiming the Panzerfaust on Berlin, the blurred rear leaf sight showed in one
frame in four and was gone in the other three. Still screenshots cannot see
this, so the earlier "fix" (moving the focus split) was only judged on stills.

Cause: `ads-focus.js` draws the gun twice, a far pass clipped by one plane
and a near (blurred) pass clipped by the opposite plane. With the same plane
count, the two passes share one compiled shader and its plane array (local
patches #19 and #22 tried to keep them apart). The near pass drew with the far
pass's plane, which cut the rear sight away, except on the frames where the
sun's shadow statics were redrawn. Fix: the near pass gets a second plane
that never clips (`keepAll`), so it compiles a variant of its own. Every aimed
iron sight went through this pass, not only the Panzerfaust.

Check, the regression method: wrap `__renderer.render`. After each draw to the
canvas, copy the canvas into an OffscreenCanvas in the same task and take its
mean brightness. Reading the WebGPU canvas from outside the frame always
returns the same stale image. Before the fix, the Panzerfaust aimed went 183,
183, 183, 153 in a cycle of four. After it, 40 frames were flat, and so were
24 frames each of the P38 and the StG 44 aimed.

## The stall on each gun's first aim (2026-12-14)

On WebGPU, the first aim with each gun froze a frame while three built the
aimed passes' shaders: the far pass (one plane) and the near pass (two planes,
in its own target). That was the stall players felt at the moment of shooting.
Measured on Berlin on a fast Mac, worst frame of the first aim: StG 44 81 ms,
Panzerfaust 63 ms, P38 42 ms. A second aim stayed under 32 ms.

`ads-focus.js` `warm` runs `compileAsync` for both passes with their planes and
targets, plus one real blur over nothing per session for the quad materials.
`hand-weapon.js` calls it when a new gun is in the hands (any split distance
builds the same variants). Now the first aim's worst frame is 22-29 ms, and the
cost lands on the gun's draw instead (P38 56 ms, Panzerfaust 69 ms), during its
draw animation.

At deploy too: arms-rig.js `preloadRigs` hands each kit gun's warm copy to
`warmAimed` (ads-focus.js `warmRoot`). They are built at the next frame, once
the target the gun draws into is bound, for all three passes: plain, far and
near. The deploy warm-up before it compiled with no target bound, so its builds
missed the post chain's target.

Measured afterwards, a switch still costs 50-98 ms, and so does a switch back
to a gun already held. That cost is not shaders: the key press runs 20-28 ms of
script (`loadHandWeapon`, the rig swap and the third-person body rebuild), and
the next frame takes 31-35 ms against 15-20.

Profiled with `performance.mark` around the steps of `loadHandWeapon`. The rig
mount took 14-28 ms, nearly all of it the rig's own `warmSubtree`. Every mount
built new materials (`checkoutRig` cloned them, `bindDynamicShading` rebuilt
them) and every swap disposed them, so WebGPU rebuilt the gun's shaders on each
switch, then again for the aimed passes on the next frame. Fix (arms-rig.js):
a pooled rig's mounts wear the deploy copy's finished materials (`fetched.mats`,
already shaded, marked and compiled), and `disposeRig` spares them
(`userData.rigKeep`). Worst switch frame on Berlin: P38 35, Panzerfaust 16-21,
StG 44 26-28 ms, against 49-76 before. All three guns look right after
switching back, the aimed Panzerfaust is steady, and the StG fires.

The third-person body was the rest of it: each switch cloned, shaded and
rigged a new body for the weapon, and cloned, shaded and repainted the parachute
canopy beside it. `foot-body.js` now keeps up to six bodies, keyed by soldier,
weapon (and the pose a graft wears) and level, since the shading bakes in the
level's light. A switch back puts the kept body in the scene, re-dresses it and
re-slings it. The canopy is built once a level. Worst frame in the 1.5 s after a
switch back is now 24-32 ms. A gun's first switch still builds its body once
(the Panzerfaust's: 68 ms). In third person, switching between the Panzerfaust
and the P38 shows the right gun in hand and the Panzerfaust on his back.

## A dark wedge over the sea from high up: the sun map's far end (2026-12-19)

Seen from 400 m up (a plane, or a menu's sky camera), a straight-edged dark wedge lay over the sea
behind an island, on Gavutu and on other levels. `sunLit` faded the map out only at its square's
sides. A point inside the square but deeper along the sun than `SUN_SHADOW.far` fails every
compare, so it came out shadowed, and from altitude the ground under the square's prism lies
there. Now `step(z, 1)` lets such a point fall back to lit, as `sunMapAt` already did for the
air. The WebGL path (`gfx-lab.js gfxMapLit`) was left as it is.

## Patches #24-#34 (2026-12-22): a full match on the highest settings

Written up with their measurements in `features/perf-2026-12-22`. In short:

- **#24** the draw keeps what it looked up last time on the render object (`BF_FAST`, `?fastdraw=0` off).
- **#25** colour pictures tagged `__bfRelease` are packed to BC7 at upload by a compute pass (`bc7-compress.js`,
  `?bc7=0` off) and the page's copy is closed.
- **#26** `LightsNode.getCacheKey()` keys a light by its id and whether it casts, not by what a flash changes.
- **#27** in play a new pipeline compiles aside and its object waits for it; new shaders are held to about 8 ms a frame
  past the first (`Nodes.bfHold`). Only scenes marked `bfWorld`, and never the passes that are kept (the static shadow
  map, the lamps' tiles).
- **#28** a render pipeline outlives its last user.
- **#29** a scene walk leaves out what has nothing to draw on any layer (`bfHasDraws`, `bfTouch`, `?walkprune=0` off).
  A node with over 16 children keeps the list of those that draw. Code that edits `children` by hand calls `bfTouch`.
- **#30** `getMaterialCacheKey` leaves out what only the pipeline reads (blend factors, depth test, stencil, polygon
  offset, colour write), and of the blending keeps what a shader reads: whether an opaque material blends plainly, and
  whether it adds light (`fog-tsl.js` `added`). A shader that comes to read another of them at build has to put it back.
- **#31** an object may carry `bfAnyIn( frustum )`, asked after its own bounds (a scenery merge, `static-batch.js`).
  Only for what stands still: a merge that moves must not carry it.
- **#32** a cheaper shader build: children of a node read without its proxy, a set beside the builder's node list, node
  types kept per stage (`BF_BUILD.on`, `?fastbuild=0` off). The shader text is the same.
- **#33** the shader key leaves out what no shader reads: our own `bf*` fields, `side`, `toneMapped`, `defines`,
  `forceSinglePass`, the index, `receiveShadow` on an unlit material, `depthWrite` where depth is not written by the
  shader (`BF_BUILD.key`, `?loosekey=0` off; `tests/test_shader_key.py`). A shader that comes to read one of them at
  build has to put it back. Hang another material on a material only as a non-enumerable field, or its nodes join the key.
- **#34** `_createObjectPipeline` takes `group` as the draw does, and a compile aimed at another scene uses that scene's
  own lights object. Without both, nothing compiled ahead was found by the draw.
