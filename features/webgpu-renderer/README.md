# WebGPU renderer

Status: in progress, started 2026-12-10. WebGL stays the default. WebGPU is
opt in with `?renderer=webgpu` on `map.html`; nothing here changes the
default path.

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
| Sea (`water-look-tsl.js`) | ported; no mirrored reflection, no gfx-lab shadows; shore foam/depth/fresnel/glitter present |
| Blast smoke, dirt, debris, fireballs, flames (`blast-fx-tsl.js`) | ported; scene distance fog only (no height/ground fog, no depth-limited soft rays) |
| Terrain detail, lightmapped statics, fixed-function lit (`level-shading-tsl.js`) | ported; terrain relief, env and specular stages not ported |
| Colour grade + bloom (`gpu-post.js`) | ported (manual render target + quad); height fog, sun shadows, motion blur, vignette not ported |
| Foliage, sky fade, clouds, weather, smoke plumes, battle smoke, sparks, shock waves, ambient particles | ported (`*-tsl.js`); first render checked for foliage/sky only, particles untested |
| Grass (`grass-tsl.js`) | written but HANGS the page on first compile (even near tufts only); off under the flag unless `?grasstsl=1`; likely exponential hash node graph, needs fixing |
| Colour parity | WebGPU sand is slightly paler than WebGL (gfx-lab lighting absent) |
| Post chain (`post-fx.js`), combat light, gfx-lab sun shadows | off |
| Far-soldier atlas merge (`bot-merge.js`) | off under the flag (soldiers draw individually) |
| Boat wakes, water reflection | stubbed |
| `index.html`, `kits.html`, `controls-preview.js` | still WebGL |

Default stays WebGL. Nothing here is at parity yet.

## Backup

A tarball of the viewer source from before this work is kept outside the
repository by whoever starts the work: it is the whole `viewer-4x` tree minus
maps, models and textures.
