// How the level's surfaces are shaded, the engine's way: the pre-lit
// terrain and its detail stage, the statics' lightmaps, the fixed-function
// combine for everything else, the grafted cockpit's calibrated one, and the
// doorway darkness planes' distance fade. Out of level-load.js; `show()` runs
// the binding passes once per level.

import * as THREE from './vendor/three.module.js';
import { uvExtent, repeatsTexture, planTileWrap } from './terrain-tile-wrap.js';
import { ENVMAP_SWITCH, wantsEnvmap, envmapVertexPatch, envmapVertexBody, envmapFragmentPatch, envmapFragmentApply } from './envmap.js';
import { LIT, objectIntensity, samplesTerrain, shadeFactor, shadeField, shadowBits } from './terrain-shade.js';
import { GFX, VOLUME } from './gfx-lab.js';
import { GPU } from './gpu-renderer.js';
import { createTerrainDetailNode, createLightmappedNode, createDynamicLitNode } from './level-shading-tsl.js';
import { SUN_SHADOW, setGfxLight } from './sun-shadow-tsl.js';

/**
 * Built once by `createLevel` (level-load.js). `page` hands in what it reads,
 * as getters (a value the level reassigns is read live):
 * `bust`, `camera`, `extras`, `levelEnvCube`, `MAPS_BASE`, `renderer`,
 * `texLoader`.
 */
/** The layer the cockpit's blended glass is drawn on, after the fog (map.html).
 *  Its own: 25 to 31 are taken (vehicle-detail.js far 25, merged hulls 26 and
 *  culled parts 27, the shadow-only 27, static-batch.js 28, bot-merge.js 29,
 *  bot details and hidden trees 30, the hidden nose 31). Sharing 26 drew
 *  every merged hull's parts again in the late pass, over the cockpit (the
 *  owner, 2026-11-13: tanks over a Kubelwagen's windscreen frame). */
export const COCKPIT_GLASS_LAYER = 24;
/** Every mesh put on that layer, for the late pass to know when it has work. */
export const COCKPIT_GLASS = new Set();

/** The engine's optional specular term, as a Blinn highlight on top of the
 *  fixed-function combine (`lightingSpecular true;` + `materialSpecular` +
 *  `materialSpecularPower`). 1,353 vanilla materials declare the switch, so
 *  before this every vehicle, aircraft and metal fitting drew with no
 *  highlight at all: the paint read as lit texture rather than metal.
 *
 *  The colour and power come from the level's `materialSpecular` layer
 *  (`scene.json`, by material name, the way `materialDiffuse` does), so a
 *  level baked before 2026-12-01 simply has no specular until it is patched:
 *  `patch_scene.py --layer materials`. `?specular=0` turns it off and
 *  `?specularstrength=` scales it for a look.
 *
 *  D3D adds specular after the texture stages, so it is added after the
 *  combine and after the reflection stage, in display space like the rest. */
export const SPECULAR = {
  on: typeof location !== 'undefined'
    ? new URLSearchParams(location.search).get('specular') !== '0' : true,
  strength: (() => {
    if (typeof location === 'undefined') return 1;
    const q = new URLSearchParams(location.search);
    const v = Number(q.get('specularstrength'));
    return q.has('specularstrength') && Number.isFinite(v) && v >= 0 && v <= 4 ? v : 1;
  })(),
  /** Materials the last level bound with a highlight, and their names. */
  bound: 0,
  names: new Set(),
};

/** The highlight's strength, one object every specular material's shader
 *  reads, so it can be moved without a reload (a VIDEO row later, a look
 *  now). `?specularstrength=` seeds it. */
const SPEC_STRENGTH = { value: SPECULAR.strength };
/** The terrain grain's relief knobs, read once from the address. A knob named
 *  there seeds its strength and wins over the SURFACE DETAIL row
 *  (`detailFromUrl`). Read here, at module scope, rather than in
 *  `createLevelShading`: the first version wrote 0.9 / 0.6 back into the
 *  shared strengths from inside it, over whatever the stored row had set. */
const RELIEF = (() => {
  const dflt = { on: true, strength: 1.5, far: 140, cavity: 0.6 };
  if (typeof location === 'undefined') return dflt;
  const q = new URLSearchParams(location.search);
  const num = (key, lo, hi, d) => {
    const v = Number(q.get(key));
    return q.has(key) && Number.isFinite(v) && v >= lo && v <= hi ? v : d;
  };
  return { on: q.get('relief') !== '0', strength: num('reliefstrength', 0, 3, dflt.strength),
    far: num('relieffar', 20, 2000, dflt.far), cavity: num('cavity', 0, 1, dflt.cavity) };
})();
/** The grain's depth, shared the same way. */
const RELIEF_STRENGTH = { value: RELIEF.strength };
/** How much the joints between stones darken (and the tops lighten): the
 *  crevice map in the normal map's alpha (`make_detail_normals.py`). */
const CAVITY_STRENGTH = { value: RELIEF.cavity };
if (typeof window !== 'undefined'
    && new URLSearchParams(location.search).has('shots')) {
  window.__cavityStrength = v => {
    if (Number.isFinite(+v)) CAVITY_STRENGTH.value = Math.max(0, Math.min(1, +v));
    return CAVITY_STRENGTH.value;
  };
}
if (typeof window !== 'undefined'
    && new URLSearchParams(location.search).has('shots')) {
  window.__reliefStrength = v => {
    if (Number.isFinite(+v)) RELIEF_STRENGTH.value = Math.max(0, Math.min(3, +v));
    return RELIEF_STRENGTH.value;
  };
}
if (typeof window !== 'undefined'
    && new URLSearchParams(location.search).has('shots')) {
  window.__specularStrength = v => {
    if (Number.isFinite(+v)) SPEC_STRENGTH.value = Math.max(0, Math.min(4, +v));
    return SPEC_STRENGTH.value;
  };
}

/* `?shots=1` answers what the last level actually bound, the way
 * `__waterReflect` does: how many materials took a highlight and how many
 * distinct materials the level names. A level with no `materialSpecular` key
 * answers 0 and draws exactly as it did before this existed. */
if (typeof window !== 'undefined'
    && new URLSearchParams(location.search).has('shots')) {
  window.__specular = () => ({ on: SPECULAR.on, strength: SPECULAR.strength,
    bound: SPECULAR.bound, materials: SPECULAR.names.size });
}

/** OPTIONS > VIDEO's SURFACE DETAIL row, 0 to 2: how much of the page's own
 *  surface work is on — the paint's highlight (`SPECULAR`), the ground
 *  grain's relief and the crevice shading in the joints. All three are
 *  uniforms, so the row moves them live, without rebuilding a level or a
 *  program. A URL knob for any of them wins, which keeps the look a `?`
 *  link can reproduce exactly what the link says. */
const SURFACE_DETAIL = [
  { specular: 0, relief: 0, cavity: 0 },
  { specular: 0.7, relief: 0.8, cavity: 0.35 },
  { specular: 1, relief: 1.5, cavity: 0.6 },
];
function detailFromUrl() {
  if (typeof location === 'undefined') return false;
  const q = new URLSearchParams(location.search);
  return q.has('specularstrength') || q.has('reliefstrength') || q.has('cavity');
}

/** The three live values, for a headless check of the row's mapping. */
export const SURFACE_STRENGTHS = { specular: SPEC_STRENGTH, relief: RELIEF_STRENGTH,
  cavity: CAVITY_STRENGTH };

export function setSurfaceDetail(level) {
  if (detailFromUrl()) return false;
  const row = SURFACE_DETAIL[Math.max(0, Math.min(2, Math.round(Number(level) || 0)))]
    ?? SURFACE_DETAIL[2];
  SPEC_STRENGTH.value = row.specular;
  RELIEF_STRENGTH.value = row.relief;
  CAVITY_STRENGTH.value = row.cavity;
  return true;
}

export function createLevelShading(page) {
  const shading = {};
  const lmCache = new Map();

  /** The lightmap atlases the level's statics were bound to, freed with the
   *  level (show()'s `dispose`). */
  function disposeLightmaps() {
    for (const tex of lmCache.values()) tex.dispose();
    lmCache.clear();
  }

  // The terrain colour tiles are PRE-LIT: Battlecraft bakes the level's sun,
  // ambient and cast shadows into the Tx tile art itself (open any tile - the
  // building, trench and treeline shadows are painted into the pixels, all
  // falling the same way as sunLightDirectionVec). The engine composes ground
  // as tile * detail * 2 plus fog and never relights it, so the viewer's
  // analytic hemisphere+sun must not multiply in a second time. On Tobruk that
  // double-lighting was a warm ~0.87 display-space factor that hid inside an
  // already-warm palette; on Wake the level's near-grey diffuseColor
  // (0.4/0.38/0.36) summed with a cool-blue fog hemisphere to a dead-grey 0.56
  // in linear - the island rendered visibly darker and desaturated against the
  // game's warm sandy tiles. Dark levels stay dark without analytic help
  // because the bake carries the level's light level into the tile art.
  function unlightTerrain(root) {
    // Pass 1: which texture each terrain mesh draws and whether it tiles it.
    const meshes = [];
    root.traverse(node => {
      if (node.userData?.kind !== 'terrain') return;
      node.traverse(obj => {
        if (!obj.isMesh || !obj.material) return;
        const repeats = repeatsTexture(uvExtent(obj.geometry));
        for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
          meshes.push({ obj, m, texture: m.map || null, repeats });
        }
      });
    });
    // A tile's map covers one patch, UV 0..1: clamp it, or bilinear filtering
    // blends the edge texel with the opposite edge of the same tile (the line
    // along every patch border; terrain-tile-wrap.js). A texture a repeating
    // default patch shares is cloned first.
    const plan = planTileWrap(meshes);
    const clones = new Map();
    const wrapped = new Map();
    meshes.forEach((u, i) => {
      if (plan[i] === 'keep') return;
      let tex = u.texture;
      if (plan[i] === 'clone') {
        tex = clones.get(u.texture);
        if (!tex) {
          tex = u.texture.clone();
          clones.set(u.texture, tex);
        }
      }
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.needsUpdate = true;
      wrapped.set(u.m, tex);
    });
    for (const { obj } of meshes) {
      if (obj.userData.unlitTerrain) continue;
      obj.userData.unlitTerrain = true;
      const source = Array.isArray(obj.material) ? obj.material : [obj.material];
      const flat = source.map(m => {
        const map = wrapped.get(m) || m.map || null;
        // Ground is viewed at grazing angles for most of a flythrough, and
        // three's default anisotropy of 1 mip-blurs the tile art into a smear
        // a few metres out - the "low-frequency ground" gap against the game.
        if (map) map.anisotropy = page.renderer.capabilities.getMaxAnisotropy();
        // Local mod (features/perf-2026-12-22): 64 MB a tile in the page, let go once the card has it (three.webgpu.js patch #25).
        if (map?.image) map.image.__bfRelease = true;
        const mat = new THREE.MeshBasicMaterial({ map, side: m.side });
        mat.name = m.name;
        return mat;
      });
      obj.material = Array.isArray(obj.material) ? flat : flat[0];
    }
  }

  // The engine's second terrain stage: `tile + detail - 0.5`.
  //
  // The terrain's draw sets its stages once a frame (client `0x006835b9`..
  // `0x0068369e`, ledger TERR-15): lighting off, stage 0 SELECTARG1(TEXTURE)
  // with the patch's tile, stage 1 ADDSIGNED(TEXTURE, CURRENT) with the detail
  // map on UV set 1, wrapped, at a mip bias of -1.5 (TERR-14). ADDSIGNED is
  // `arg1 + arg2 - 0.5` in 8-bit display space, so the grain is the same number
  // of levels on a dark tile as on a bright one: an overcast level's dark
  // ground keeps a hard grain and its deep tones crush to black, and a detail
  // map whose mean is under mid-grey darkens the whole level by the difference
  // (Road to Ramelle's is 109, 18 levels off every channel). The page
  // multiplied (`2 * tile * detail`) until 2026-10-11, which scales the grain
  // with the tile and flattened exactly those levels.
  //
  // UV set 1 advances half a repeat per heightmap sample (TERR-3): 32 repeats
  // across a 64-sample patch whatever the patch's metres. A tile's own UV runs
  // 0..1 over the patch; a default-texture patch wraps its small texture
  // several times (UV 0..4), so its detail scale is divided back by that.
  const DETAIL_REPEATS_PER_PATCH = 32;   // TERR-3
  // TERR-14's -1.5 is the engine's. Local mod (2026-11-10): 0 by default here.
  // At -1.5 the detail grain is read three times finer than a pixel can hold,
  // and with the 4x detail art the ground shimmered whenever the camera moved,
  // worst under the clear shallows (the owner, flying over Wake's beaches:
  // about 8,000 pixels a frame changing sharply between frames on the
  // ground alone). `?detailbias=` sets it.
  const DETAIL_MIP_BIAS = (() => {
    const v = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('detailbias')) : NaN;
    return Number.isFinite(v) && v >= -4 && v <= 4 && new URLSearchParams(location.search).has('detailbias') ? v : 0;
  })();
  // Local mod (2026-12-05, features/terrain-detail-variation): the grain
  // without its grid. The owner: "it's very old fashioned with small
  // repeating patterns in a grid. is there a way to break up this repeating
  // pattern". A smooth noise over the world picks, area by area, one of
  // `levels` offsets into the detail map, and blends to the next across a
  // soft band (Inigo Quilez's "texture repetition", technique 3: one noise,
  // two reads of each map, the same derivatives so no seams). The grain is the
  // same art at the same size, but no two neighbouring tiles line up. Offsets
  // alone, no turn, so the relief map's normals stay right. The noise turns
  // about once a detail tile (`tiles` of them a noise cell; a tile is two
  // heightmap samples, TERR-3): at 30 m on Omaha (four tiles) long runs of
  // the grid still showed (features/terrain-detail-variation, the
  // comparisons). `?detailtile=0` puts the plain grid back,
  // `?detailtilescale=` sets `tiles`.
  const DETAIL_BREAK = (() => {
    const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
    const tiles = Number(q.get('detailtilescale'));
    return { on: q.get('detailtile') !== '0', tiles: Number.isFinite(tiles) && tiles > 0 ? tiles : 1, levels: 8 };
  })();
  /** gfx-lab's terrain light, for the WebGPU terrain's shadow term (null when the shadow is off): its fixed 0.4 / 0.6 combine is what the tile counts as drawn with, the row's tuned one is what it takes now. */
  function terrainLight() {
    if (!SUN_SHADOW.on) return null;
    // The light itself is the shared uniforms (sun-shadow-tsl.js gfxLightRatio), set here per level.
    return setGfxLight(page.extras?.lighting, GFX.sunByLevel[String(page.extras?.level ?? '').toLowerCase()]);
  }
  function bindTerrainDetail(root, dir) {
    // The `terrainDetail` layer's key; a tree baked before 2026-10-12 carries
    // the image under `terrain.detailTexture`.
    const image = page.extras.terrainDetail?.image || page.extras.terrain?.detailTexture;
    if (!image) return;
    const tex = page.texLoader.load(`${page.MAPS_BASE}/${dir}/${image}${page.bust()}`);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    // Same grazing-angle story as the tile art: without anisotropy the detail
    // grain vanishes into the first mip a few metres ahead of the camera.
    tex.anisotropy = page.renderer.capabilities.getMaxAnisotropy();
    // Raw texels, NOT sRGB-decoded: the engine's combine runs in 8-bit display
    // space, where the detail map's mid-grey is the identity (`apply_detail`
    // in bf42/terrain.py is the same math). The combine below round-trips the
    // base tile through sRGB so the sum happens in the space the engine did it
    // in.
    tex.colorSpace = THREE.NoColorSpace;
    // The relief (`make_detail_normals.py`, features/berlin-lighting-and-depth):
    // a normal map derived from the level's own detail art, lit by the sun.
    // Retail's terrain has no normal, bump or height map — the engine's
    // combine adds the grain as flat brightness — so this is a local mod
    // (INVENTION), like the water's reflection. A level with no
    // `terrainDetail.normal` draws exactly as it did before. `?relief=0` turns
    // it off, `?reliefstrength=` / `?cavity=` scale it, and OPTIONS > VIDEO >
    // SURFACE DETAIL moves both live.
    const normal = RELIEF.on ? page.extras.terrainDetail?.normal : null;
    // The normal map may still be decoding when the first frames draw: until
    // it has, the grain keeps its flat brightness rather than being lit
    // through a black texel (which would read as a sharp dark patch).
    const reliefOn = { value: 0 };
    let normalTex = null;
    if (normal) {
      normalTex = page.texLoader.load(`${page.MAPS_BASE}/${dir}/${normal}${page.bust()}`,
        () => { reliefOn.value = 1; }, undefined, () => { reliefOn.value = 0; });
      normalTex.wrapS = normalTex.wrapT = THREE.RepeatWrapping;
      normalTex.anisotropy = page.renderer.capabilities.getMaxAnisotropy();
      normalTex.colorSpace = THREE.NoColorSpace;
    }
    // The sun the facets are lit by. With the lighting chain on, its own sun
    // (gfx-lab.js `VOLUME.sun`, shared by reference so a tuned or animated sun
    // follows): that is the sun the level's baked ground shadows were lined
    // up with, and the one every real-time shadow in the frame is cast by.
    // Without it, the level's `sunDirection` (the `bindDynamicShading`
    // convention: the surface-toward-sun vector is the negated x/z). A
    // uniform, not a literal: the first version baked the vector into the
    // shader text with no program key, so a second level in the same page
    // could draw with the first one's sun.
    const sd = page.extras.sunDirection || [-0.35, 0.8, 0.45];
    const sn = Math.hypot(sd[0], sd[1], sd[2]) || 1;
    const reliefSun = GFX.on ? { value: VOLUME.sun }
      : { value: new THREE.Vector4(-sd[0] / sn, sd[1] / sn, -sd[2] / sn, 0) };
    // How much of the pre-lit ground's light is the sun's (the rest is the
    // sky's and does not care which way a facet leans), from the level's own
    // lighting block. Berlin: sun 0.28, ambient 0.22, so 0.56.
    const lit = page.extras.lighting || {};
    const lum = c => Array.isArray(c) ? 0.3 * (c[0] || 0) + 0.59 * (c[1] || 0) + 0.11 * (c[2] || 0) : 0;
    const sunPart = lum(lit.diffuse) || 0.3;
    const skyPart = (lum(lit.ambient) + lum(lit.globalAmbient)) || 0.2;
    const sunShare = Math.min(0.8, Math.max(0.3, sunPart / (sunPart + skyPart)));
    // Where the ground is in a building's or a hill's baked shadow, the
    // level's own `terrain/shade.png` (255 in the open, the ground's own
    // luminance in shadow; `terrain-shade.js`), 2 m a cell: a facet there is
    // lit by the sky alone. The first version lit the grain by the sun in
    // the shade too, which read as sunlit stones on a shaded street. 17 KB
    // on Berlin, read once a level.
    const shadeSpec = page.extras.terrainShade;
    let shadeTex = null;
    if (normalTex && shadeSpec?.image && shadeSpec.dim > 0 && shadeSpec.cell > 0) {
      shadeTex = page.texLoader.load(`${page.MAPS_BASE}/${dir}/${shadeSpec.image}${page.bust()}`);
      shadeTex.flipY = false;                 // row 0 is the game's z = 0
      shadeTex.colorSpace = THREE.NoColorSpace;
      shadeTex.generateMipmaps = false;
      shadeTex.minFilter = shadeTex.magFilter = THREE.LinearFilter;
      shadeTex.wrapS = shadeTex.wrapT = THREE.ClampToEdgeWrapping;
    }
    const shadeSize = shadeTex ? shadeSpec.dim * shadeSpec.cell : 0;
    // DETAIL_BREAK's noise, per metre: a cell `tiles` detail tiles wide.
    const spacing = Number(page.extras.heightmap?.spacing) > 0 ? Number(page.extras.heightmap.spacing) : 4;
    const breakScale = 1 / (2 * spacing * DETAIL_BREAK.tiles);
    // One program per variant, keyed: the shader text depends on whether the
    // level has a normal map and a shade map, and three would otherwise key
    // it by this closure's source alone (the same for every level).
    const programKey = `bf-terrain-detail|${DETAIL_MIP_BIAS}|${normalTex ? 'relief' : 'flat'}`
      + `${shadeTex ? '|shade' : ''}${GFX.on ? '|gfxsun' : ''}${DETAIL_BREAK.on ? '|break' : ''}`;
    root.traverse(node => {
      if (node.userData?.kind !== 'terrain') return;
      node.traverse(obj => {
        if (!obj.isMesh || !obj.material) return;
        const extent = uvExtent(obj.geometry);
        const repeats = DETAIL_REPEATS_PER_PATCH
          / (repeatsTexture(extent) ? Math.max(1, Math.round(extent)) : 1);
        const source = Array.isArray(obj.material) ? obj.material : [obj.material];
        const bound = source.map(m => {
          if (GPU) {
            const relief = normalTex ? { normal: normalTex, on: reliefOn, strength: RELIEF_STRENGTH, cavity: CAVITY_STRENGTH,
              far: RELIEF.far, sunShare, shade: shadeTex, shadeInv: shadeSize > 0 ? 1 / shadeSize : 0,
              // Without the sun shadow, the level's own sun (the GLSL's fallback); with it, the tuned one.
              sunDir: SUN_SHADOW.on ? null : new THREE.Vector3(-sd[0] / sn, sd[1] / sn, -sd[2] / sn) } : null;
            const node = createTerrainDetailNode(m, { detail: tex, repeats, breakScale, breakOn: DETAIL_BREAK.on, levels: DETAIL_BREAK.levels, bias: DETAIL_MIP_BIAS, light: terrainLight(), relief });
            node.userData = { ...m.userData, colourMap: m.map }; // the grass's ground bake draws the terrain flat with it
            return node;
          }
          const mat = m.clone();
          mat.userData = { ...mat.userData };
          const prev = mat.onBeforeCompile;
          const prevKey = typeof m.customProgramCacheKey === 'function'
            && m.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey
            ? m.customProgramCacheKey.bind(m) : null;
          mat.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|${programKey}`;
          mat.onBeforeCompile = (shader, renderer) => {
            if (prev) prev(shader, renderer);
            shader.uniforms.tDetail = { value: tex };
            shader.uniforms.detailRepeats = { value: repeats };
            shader.uniforms.detailBreakScale = { value: breakScale };
            if (normalTex) {
              shader.uniforms.tDetailN = { value: normalTex };
              shader.uniforms.reliefOn = reliefOn;
              shader.uniforms.reliefStrength = RELIEF_STRENGTH;
              shader.uniforms.bfCavity = CAVITY_STRENGTH;
              shader.uniforms.bfReliefSun = reliefSun;
              shader.uniforms.bfRelief = { value: new THREE.Vector4(RELIEF.far, sunShare,
                shadeSize > 0 ? 1 / shadeSize : 0, 0) };
              if (shadeTex) shader.uniforms.tBfGroundShade = { value: shadeTex };
            }
            if (normalTex || DETAIL_BREAK.on) {
              shader.vertexShader = shader.vertexShader
                .replace('void main() {', `varying vec3 vTWorld;\nvoid main() {`)
                .replace('#include <begin_vertex>',
                  `#include <begin_vertex>
               // The terrain is drawn in world space and never instanced, so
               // the patch's own matrix is the whole pose.
               vTWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`);
            }
            shader.fragmentShader = shader.fragmentShader
              .replace('void main() {',
                `uniform sampler2D tDetail;
               uniform float detailRepeats;
               uniform float detailBreakScale;
               ${normalTex ? `uniform sampler2D tDetailN;
               uniform float reliefOn;
               uniform float reliefStrength;
               uniform float bfCavity;
               uniform vec4 bfReliefSun;
               uniform vec4 bfRelief;     // fade-out distance, sun share, 1 / shade map size
               ${shadeTex ? 'uniform sampler2D tBfGroundShade;' : ''}` : ''}
               ${normalTex || DETAIL_BREAK.on ? 'varying vec3 vTWorld;' : ''}
               ${DETAIL_BREAK.on ? `float bfHash( vec2 p ) {
                 return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
               }
               float bfNoise( vec2 p ) {
                 vec2 i = floor( p ), f = fract( p );
                 vec2 u = f * f * ( 3.0 - 2.0 * f );
                 return mix( mix( bfHash( i ), bfHash( i + vec2( 1.0, 0.0 ) ), u.x ),
                     mix( bfHash( i + vec2( 0.0, 1.0 ) ), bfHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y );
               }` : ''}
               vec3 bfToSrgb( vec3 c ) {
                 return mix( pow( c, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ),
                     c * 12.92, vec3( lessThanEqual( c, vec3( 0.0031308 ) ) ) );
               }
               vec3 bfFromSrgb( vec3 c ) {
                 return mix( pow( c * ( 1.0 / 1.055 ) + vec3( 0.055 / 1.055 ),
                         vec3( 2.4 ) ),
                     c * ( 1.0 / 12.92 ),
                     vec3( lessThanEqual( c, vec3( 0.04045 ) ) ) );
               }
               void main() {`)
              .replace('#include <map_fragment>',
                `#include <map_fragment>
               vec2 bfDetailUv = vMapUv * detailRepeats;
               vec2 bfDux = dFdx( bfDetailUv ), bfDuy = dFdy( bfDetailUv );
               ${DETAIL_BREAK.on ? `// Two offsets into the grain, picked by the noise here, and
               // the blend between them (DETAIL_BREAK).
               float bfK = bfNoise( vTWorld.xz * detailBreakScale ) * ${DETAIL_BREAK.levels.toFixed(1)};
               float bfIa = floor( bfK );
               vec2 bfOffA = sin( vec2( 3.0, 7.0 ) * bfIa );
               vec2 bfOffB = sin( vec2( 3.0, 7.0 ) * ( bfIa + 1.0 ) );
               float bfMip = ${Math.pow(2, DETAIL_MIP_BIAS).toFixed(4)};
               vec3 bfGa = textureGrad( tDetail, bfDetailUv + bfOffA, bfDux * bfMip, bfDuy * bfMip ).rgb;
               vec3 bfGb = textureGrad( tDetail, bfDetailUv + bfOffB, bfDux * bfMip, bfDuy * bfMip ).rgb;
               float bfW = smoothstep( 0.2, 0.8, fract( bfK ) - 0.1 * dot( bfGa - bfGb, vec3( 1.0 ) ) );
               vec3 bfDev = mix( bfGa, bfGb, bfW ) - vec3( 0.5 );` : `vec3 bfDev = texture2D( tDetail, bfDetailUv,
                   ${DETAIL_MIP_BIAS.toFixed(1)} ).rgb - vec3( 0.5 );`}
               vec3 bfGrain = bfFromSrgb( clamp( bfToSrgb( diffuseColor.rgb )
                   + bfDev, vec3( 0.0 ), vec3( 1.0 ) ) );
               ${normalTex ? `// The grain as a surface (local mod). A facet's light is
               // the sky's share plus the sun's share times its own cosine,
               // over what the flat ground it sits on already has baked in:
               // a gain on the whole ground colour, 1 where the facet lies
               // flat, so the ground keeps its brightness and only the
               // stones' sides move. (The first version scaled only the
               // detail's offset from mid-grey, which lit a dark texel on a
               // sunward face darker and left a mid-grey one unlit.)
               // The crevice term in the alpha is stored over its own mean,
               // times 1.25, so it too averages 1 and its mips fade it to
               // nothing far out with no distance term.
               // The derivatives are taken here, in uniform flow, and the
               // fetch below uses them explicitly: it sits in a branch that
               // differs from pixel to pixel (past the fade-out distance it
               // is skipped).
               float bfLight = 1.0;
               float bfAO = 1.0;
               vec3 bfPx = dFdx( vTWorld ), bfPy = dFdy( vTWorld );
               float bfNear = 1.0 - smoothstep( bfRelief.x * 0.5, bfRelief.x,
                   distance( cameraPosition, vTWorld ) );
               if ( reliefOn > 0.5 && reliefStrength + bfCavity > 0.0 && bfNear > 0.0 ) {
                 ${DETAIL_BREAK.on ? `vec4 bfTexel = mix( textureGrad( tDetailN, bfDetailUv + bfOffA, bfDux, bfDuy ),
                     textureGrad( tDetailN, bfDetailUv + bfOffB, bfDux, bfDuy ), bfW );`
                   : 'vec4 bfTexel = textureGrad( tDetailN, bfDetailUv, bfDux, bfDuy );'}
                 vec3 bfNt = bfTexel.rgb * 2.0 - 1.0;
                 // The patch's own facing, off the same derivatives (a
                 // constant up vector would bias every slope's grain).
                 vec3 bfN0 = cross( bfPx, bfPy );
                 float bfLen = length( bfN0 );
                 bfN0 = bfLen > 1.0e-9 ? bfN0 / bfLen : vec3( 0.0, 1.0, 0.0 );
                 if ( bfN0.y < 0.0 ) bfN0 = -bfN0;
                 // Schuler's cotangent frame from the world position and the
                 // detail UV: a patch's tiling can be turned or flipped, and
                 // this needs no tangent attribute.
                 vec3 bfP2 = cross( bfPy, bfN0 );
                 vec3 bfP1 = cross( bfN0, bfPx );
                 vec3 bfT = bfP2 * bfDux.x + bfP1 * bfDuy.x;
                 vec3 bfB = bfP2 * bfDux.y + bfP1 * bfDuy.y;
                 float bfInv = inversesqrt( max( 1.0e-12,
                     max( dot( bfT, bfT ), dot( bfB, bfB ) ) ) );
                 vec3 bfNw = normalize( bfT * bfInv * bfNt.x
                     + bfB * bfInv * bfNt.y + bfN0 * max( bfNt.z, 0.05 ) );
                 vec3 bfL = normalize( bfReliefSun.xyz );
                 float bfSunVis = 1.0;
                 ${shadeTex ? `// The baked shade under this point: 255 open, under
                 // 100 (the engine's own threshold) shadow.
                 vec2 bfShadeUv = vec2( vTWorld.x, -vTWorld.z ) * bfRelief.z;
                 if ( all( greaterThanEqual( bfShadeUv, vec2( 0.0 ) ) )
                     && all( lessThanEqual( bfShadeUv, vec2( 1.0 ) ) ) ) {
                   bfSunVis = smoothstep( 0.3, 0.6,
                       textureLod( tBfGroundShade, bfShadeUv, 0.0 ).r );
                 }` : ''}
                 ${GFX.on ? `// With the lighting chain on, most of a street's shadow
                 // is not baked at all: the chain casts it from the
                 // buildings at draw time (gfx-lab.js), and shade.png reads
                 // 255 there. One tap of the chain's own sun map, and its
                 // traced terrain shadow, give the facets the same shade the
                 // frame draws. One tap, not \`gfxSunLit\`'s nine smooth ones
                 // (36 fetches): it only gates the facets' sun term, and the
                 // drawn shadow's own soft edge sits on top of it.
                 #ifdef USE_FOG
                 if ( gfxShadowInfo.x > 0.5 && gfxBound > 0.5 ) {
                   float bfCos = clamp( dot( bfN0, gfxSunInfo.xyz ), 0.08, 1.0 );
                   float bfTan = min( sqrt( 1.0 - bfCos * bfCos ) / bfCos, 10.0 );
                   float bfTw = gfxShadowEdge.y;
                   vec4 bfSc = gfxShadowMatrix * vec4( vTWorld
                       + bfN0 * ( bfTw * gfxShadowInfo.z * 1.5 ), 1.0 );
                   vec3 bfC = bfSc.xyz / bfSc.w;
                   if ( all( greaterThan( bfC, vec3( 0.0 ) ) ) && all( lessThan( bfC, vec3( 1.0 ) ) ) ) {
                     float bfZ = bfC.z - ( gfxShadowEdge.z + bfTw * bfTan * gfxShadowEdge.w
                         * ( 1.0 + gfxShadowInfo.w ) ) * gfxSunInfo.w;
                     bfSunVis *= step( bfZ, gfxDepthAt( bfC.xy ) );
                   }
                 }
                 bfSunVis *= gfxTerrainLit( vTWorld );
                 #endif` : ''}
                 float bfSky = 1.0 - bfRelief.y;
                 float bfLit0 = bfSky + bfRelief.y * bfSunVis * max( dot( bfN0, bfL ), 0.0 );
                 float bfLit = bfSky * ( 0.5 + 0.5 * dot( bfNw, bfN0 ) )
                     + bfRelief.y * bfSunVis * max( dot( bfNw, bfL ), 0.0 );
                 // Clamped after the mix too: a strength over 1 pushes the mix
                 // past its ends.
                 bfLight = clamp( mix( 1.0, clamp( bfLit / max( bfLit0, 0.05 ), 0.5, 1.6 ),
                     reliefStrength * bfNear ), 0.5, 1.6 );
                 bfAO = mix( 1.0, bfTexel.a * 1.25, bfCavity * bfNear );
               }
               diffuseColor.rgb = bfGrain * ( bfLight * bfAO );` : 'diffuseColor.rgb = bfGrain;'}`);
          };
          mat.needsUpdate = true;
          return mat;
        });
        obj.material = Array.isArray(obj.material) ? bound : bound[0];
      });
    });
  }

  function lightmapTargets(obj) {
    // A multi-material part arrives from GLTFLoader as a Group whose direct
    // Mesh children are its primitives — the same Group-vs-Mesh trap as
    // setAnimatedTextureSpeed. Child *part* nodes carry their own userData
    // (templateKind, lightmap, kind), synthesized primitive meshes carry none.
    if (obj.isMesh) return [obj];
    return obj.children.filter(
      c => c.isMesh && Object.keys(c.userData || {}).length === 0);
  }

  // A part's farther LODs. The exporter hangs each as a child of the part
  // tagged `extras.lod` (level 1 and up), one Mesh or a Group of primitives.
  // They are the same mesh to the engine: the object lightmap belongs to the
  // mesh template and is bound for whichever LOD is drawn (ledger LM-1), and
  // the mesh's intensity is one number for all of them (DL-10). Until
  // 2026-10-12 only the part's own LOD 0 was bound, so a lightmapped house
  // was drawn on the fixed-function terms past its first LOD distance and
  // went to a tenth of that inside it, and a shaded bush lost its shade
  // past it: every static with a chain was repainted as the camera came up.
  // `statics.indexScene` moves the rungs under a `THREE.LOD` beside the
  // part, so they are remembered here, by part, before it does.
  let rungsByPart = new WeakMap();
  function indexLodRungs(root) {
    rungsByPart = new WeakMap();
    root.traverse(node => {
      const rungs = node.children.filter(c => c.userData?.lod?.level > 0);
      if (!rungs.length) return;
      rungsByPart.set(node, rungs.flatMap(
        rung => rung.isMesh ? [rung] : rung.children.filter(c => c.isMesh)));
    });
  }
  function lodRungMeshes(node) {
    return rungsByPart.get(node) || [];
  }

  // Whether a mesh has lightmap UVs to sample with: a second UV set that is
  // not one point. Every farther LOD of a vanilla lightmapped mesh carries
  // the set with all of it at 0, 0 (`citymesh3_m1`, `bunker1_m1`,
  // `guardtow_M1`: every vertex of LODs 1 to 5), and that corner of every
  // atlas is unlit black. Bound there (2026-10-12, for half a day) each such
  // building drew black from its first LOD distance, 15 m for Berlin's city
  // blocks. The client never draws those LODs: `readLods` keeps LOD 0 alone
  // for a mesh whose `.sm` lightmap byte is set (ledger LOD-6), and
  // `liftLods` hides the rungs an older bake ships. So a rung bound here is
  // never shown; the rule still keeps LOD 0 of a mesh with a degenerate set
  // (none is known) off the black corner.
  const lightmapUvs = new WeakMap();
  function hasLightmapUvs(mesh) {
    const uv = mesh.geometry?.getAttribute('uv1');
    if (!uv) return false;
    let known = lightmapUvs.get(uv);
    if (known === undefined) {
      known = false;
      const u0 = uv.getX(0), v0 = uv.getY(0);
      for (let i = 1; i < uv.count && !known; i++) {
        known = Math.abs(uv.getX(i) - u0) > 1e-6 || Math.abs(uv.getY(i) - v0) > 1e-6;
      }
      lightmapUvs.set(uv, known);
    }
    return known;
  }

  // The engine's baked lighting for statics, and the pass with the longest
  // string of masked bugs in this viewer. Each hid the next:
  //
  // 1. It never executed -- gated on `obj.isMesh` while every `userData.lightmap`
  //    extra lands on a Group (the multi-material-part trap the README documents
  //    for setAnimatedTextureSpeed).
  // 2. First execution rendered burnt black shells. Partly the texture tagged
  //    sRGB -- a lightmap is a multiplier, not a colour, and decoding it to
  //    linear squares the darkening -- but mostly:
  // 3. The atlas was sampled upside down. Everything inside the glb arrives via
  //    GLTFLoader with flipY=false, the glTF convention. These atlases load
  //    through THREE.TextureLoader, whose default is flipY=true, so UV1 indexed
  //    the atlas mirrored in V -- hard-edged rectangles across faces that should
  //    be uniformly lit, which read as "the UV1 export is wrong" and cost a trip
  //    through the stride-40 StandardMesh reader that was blameless all along.
  //    Same class of bug as the terrain tile V mirror, one loader further down.
  //
  // With the atlas the right way up, the bake is self-evidently modulate-2x
  // (mid-grey neutral, bright texels overbright sun-facing walls) and it
  // *replaces* analytic lighting on statics rather than adding to it -- keep the
  // hemisphere and sun on a lightmapped wall and every face is lit twice. So a
  // lightmapped mesh gets an unlit base material and the bake does the shading,
  // palm shadows on walls included.
  function bindLightmaps(root, dir) {
    // The combine is `2 * base * lightmap` and nothing else (ledger LM-4:
    // lighting off, stage 0 SELECTARG1(TEXTURE), stage 1 MODULATE2X(CURRENT,
    // lightmap), no ambient render state, no TFACTOR). The bake carries its
    // own floor: the level's `objectsLightmap.con` gives the raytracer an
    // `ambientIntensity` (0.05 on most levels, which is the 12 or 13 of 255
    // every shadowed texel reads), so a wall out of the sun draws at a tenth
    // of its texture. Until 2026-10-11 the page added the level's
    // `ambientColor + globalAmbientColor` inside the multiply as a second
    // floor (0.2 to 0.35 of the texture on top), which lifted every shadowed
    // wall three- to four-fold and is the "flat, no mood" of a level whose
    // buildings stand mostly out of the sun.
    indexLodRungs(root);
    // Local mod (gfx-lab.js, `?gfx=1`): the owner's lighting test leaves the
    // bake off ("try to ignore them for this test"); every static then takes
    // the live combine below, with the sun's real shadow.
    // WebGPU with the sun shadow on takes the same road: live combine, real shadow.
    if (GFX.on || (GPU && SUN_SHADOW.on)) return;
    root.traverse(node => {
      const rel = node.userData?.lightmap;
      if (!rel) return;
      // A mesh with no second UV set takes no lightmap: the client loads one
      // only for a mesh whose `.sm` header says so (ledger LM-1), and in every
      // vanilla mesh that byte and the UV set go together. A level can still
      // ship the file (Battle of Foy's lightmaps were baked on vanilla's
      // `rubble01_m1`, which FHSW replaces with one that has neither), and
      // bound here it is sampled at one corner texel: the pile drew black from
      // the distance its LOD 0 came in. Left alone, it is lit like any other
      // mesh and shaded from the ground. A bake after 2026-10-12 does not
      // name the lightmap at all (`assemble.py` `_mesh_takes_lightmap`).
      if (!lightmapTargets(node).some(hasLightmapUvs)) return;
      const url = `${page.MAPS_BASE}/${dir}/${rel}${page.bust()}`;
      let tex = lmCache.get(url);
      if (!tex) {
        tex = page.texLoader.load(url);
        tex.channel = 1;
        tex.flipY = false;
        tex.colorSpace = THREE.NoColorSpace;
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        lmCache.set(url, tex);
      }
      for (const obj of [...lightmapTargets(node), ...lodRungMeshes(node).filter(hasLightmapUvs)]) {
        const source = Array.isArray(obj.material) ? obj.material : [obj.material];
        const bound = source.map(m => {
          if (GPU) {
            const g = createLightmappedNode(m, tex);
            g.userData = m.userData;
            return g;
          }
          const mat = new THREE.MeshBasicMaterial({
            map: m.map || null,
            side: m.side,
            alphaTest: m.alphaTest || 0,
            transparent: m.transparent,
          });
          mat.name = m.name;
          // The exporter's extras marks ride in userData (additive,
          // textureFade); a rebuild that drops them silently un-marks the
          // material for every later pass.
          mat.userData = m.userData;
          mat.lightMap = tex;
          // MeshBasicMaterial's lightmap term is INLINE in its fragment shader
          // (r169 has no <lightmap_fragment> chunk anywhere), so the combine
          // must replace that exact line. The first version of this pass
          // injected its factor after <map_fragment> and "removed" a
          // #include <lightmap_fragment> that does not exist — a silent no-op
          // that left three's own `lm * 1/pi` accumulation in place, so the
          // bake multiplied in twice and shadow-side texels (near zero)
          // squared to black while sun-facing walls survived. Anchor on the
          // built-in line and rewrite it into the engine combine, applied once.
          mat.onBeforeCompile = (shader) => {
            const anchor = 'reflectedLight.indirectDiffuse += '
              + 'lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;';
            if (!shader.fragmentShader.includes(anchor)) {
              console.warn('lightmap combine anchor missing (three.js upgrade?); '
                + 'bake left on the stock path for', mat.name);
              return;
            }
            // The multiply is the engine's, in 8-bit display space: the base
            // goes to sRGB, takes `2 * lightmap`, saturates and comes back.
            // Done on three's linear values instead, a shadowed texel's 0.1
            // reads as 0.35 of the texture on screen.
            shader.fragmentShader = shader.fragmentShader
              .replace('void main() {',
                `vec3 bfToSrgb( vec3 c ) {
                 return mix( pow( c, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ),
                     c * 12.92, vec3( lessThanEqual( c, vec3( 0.0031308 ) ) ) );
               }
               vec3 bfFromSrgb( vec3 c ) {
                 return mix( pow( c * ( 1.0 / 1.055 ) + vec3( 0.055 / 1.055 ),
                         vec3( 2.4 ) ),
                     c * ( 1.0 / 12.92 ),
                     vec3( lessThanEqual( c, vec3( 0.04045 ) ) ) );
               }
               void main() {`)
              .replace(anchor,
                `diffuseColor.rgb = bfFromSrgb( min( vec3( 1.0 ),
                   bfToSrgb( diffuseColor.rgb ) * mix( vec3( 1.0 ),
                       2.0 * lightMapTexel.rgb, lightMapIntensity ) ) );
               reflectedLight.indirectDiffuse += vec3( 1.0 );`);
          };
          mat.needsUpdate = true;
          return mat;
        });
        obj.material = Array.isArray(obj.material) ? bound : bound[0];
      }
    });
  }

  // The engine's lighting for everything that is neither pre-lit terrain nor a
  // lightmapped static: vehicles and bare statics. Verified against the
  // decompiled renderer (features/bf1942-engine-reference/, symbols
  // StandardMeshSubShader_applyRenderState 0x005bf690 - the vtable slot of
  // dice.ref2.rend.SubShaderBuilder.StandardMesh, whose .rdata carries the .rs
  // attribute strings - plus RendPCDX8_flushDeferredState 0x00604750 and
  // LightDesc_toD3DLIGHT8 0x0045f210 for the light rig): a lit StandardMesh
  // draws with texture stage 0 = MODULATE2X(TEXTURE, DIFFUSE) - the same 2x
  // headroom as the terrain-detail and lightmap combines - where DIFFUSE is
  // D3D fixed-function vertex lighting,
  //
  //   clamp01( ambientColor + globalAmbientColor + diffuseColor * max(0, N.L) )
  //
  // with the material colour effectively white (materialDiffuse is `1 1 1` in
  // 3202 of 3523 vanilla .rs declarations; no materialAmbient attribute
  // exists). Beware FUN_00664560's MODULATE 1x: that is a different, simpler
  // renderer path, not the mesh one. Fixed-function lighting ran in 8-bit
  // DISPLAY space; the previous hemisphere+sun rig evaluated its combine in
  // linear, which reads far darker in the midtones (display 0.63 is linear
  // 0.36) and lost the 2x - vehicles sat visibly under-exposed on terrain
  // whose bake renders at full display brightness. Same class of fix as the
  // detail combine above: round-trip through sRGB and multiply in the space
  // the engine used. Not modelled: the optional specular term
  // (lightingSpecular, ~1/3 of materials) and the envmap reflection stage.
  // Per-placement `Object.geometry.color` lands on the instance root as
  // `extras.color` (GLTFLoader → userData.color). Walk ancestors so every
  // mesh under a tinted tree/bush multiplies its base colour once.
  function applyInstanceColors(root) {
    root.traverse(obj => {
      if (!obj.isMesh || !obj.material) return;
      let tint = null;
      for (let n = obj; n; n = n.parent) {
        const c = n.userData?.color;
        if (Array.isArray(c) && c.length >= 3) { tint = c; break; }
      }
      if (!tint) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m?.color || m.userData?.instanceTinted) continue;
        m.color.r *= tint[0];
        m.color.g *= tint[1];
        m.color.b *= tint[2];
        m.userData = m.userData || {};
        m.userData.instanceTinted = true;
      }
    });
  }

  // The level's `materialDiffuse` (scene.json, the `materials` layer): every
  // `.rs` material of the mod chain whose `materialDiffuse` is not white,
  // grouped by colour, `{ "r g b": [lower-case material name, ...] }`. A glb
  // baked after 2026-10-11 carries the colour on the material itself
  // (`extras.materialDiffuse`), which wins: the bake merges materials that
  // share a texture and flags under the first one's name, so the name alone
  // can point at a sibling's colour.
  let diffuseSource = null;
  let diffuseByName = new Map();
  function materialDiffuseOf(material) {
    const own = material.userData?.materialDiffuse;
    if (Array.isArray(own) && own.length >= 3) return own;
    const source = page.extras.materialDiffuse;
    if (!source || typeof source !== 'object') return null;
    if (source !== diffuseSource) {
      diffuseSource = source;
      diffuseByName = new Map();
      for (const [colour, names] of Object.entries(source)) {
        const rgb = colour.split(' ').map(Number);
        if (rgb.length < 3 || rgb.some(c => !Number.isFinite(c))) continue;
        for (const name of names || []) diffuseByName.set(name, rgb);
      }
    }
    return diffuseByName.get(String(material.name || '').toLowerCase()) || null;
  }

  /* The specular term's per-material words, the way the diffuse ones are read:
   * the level's `materialSpecular` layer is `name -> [r, g, b, power]`, and a
   * name is lower-cased the same way (`bf42/rs.py` keys every block by its
   * lower-case name and its bare `_MaterialN` suffix, and the bake keeps that
   * name on the glTF material). A level baked before 2026-12-01 has no key and
   * every material draws without a highlight, exactly as it did then. */
  let specularSource = null;
  let specularByName = new Map();
  let specLevel = null;
  function materialSpecularOf(material) {
    const source = page.extras.materialSpecular;
    if (!source || typeof source !== 'object') return null;
    if (source !== specularSource) {
      specularSource = source;
      specularByName = new Map();
      for (const [name, word] of Object.entries(source)) {
        if (!Array.isArray(word) || word.length < 4) continue;
        const [r, g, b, p] = word.map(Number);
        if (![r, g, b, p].every(Number.isFinite)) continue;
        if (r <= 0 && g <= 0 && b <= 0) continue;
        specularByName.set(String(name).toLowerCase(), [r, g, b, p > 0 ? p : 12.5]);
      }
    }
    return specularByName.get(String(material.name || '').toLowerCase()) || null;
  }

  /**
   * `rule` (optional) replaces the two level terms of the combine for one
   * caller: `{ floor: [r, g, b], sun: [r, g, b] }`, the clamp01 arguments'
   * constant part and the sun's diffuse. Without it the engine's fixed-function
   * terms are used, `ambientColor + globalAmbientColor` and `diffuseColor`.
   * `shadeCockpit` is the one caller that passes one.
   */
  function bindDynamicShading(root, rule = null) {
    // A new level answers its own count (the readout is per level).
    if (page.extras !== specLevel) { specLevel = page.extras; SPECULAR.bound = 0; SPECULAR.names.clear(); }
    applyInstanceColors(root);
    const lit = page.extras.lighting || {};
    const amb = rule ? rule.floor : lit.ambient || [0.2, 0.2, 0.2];
    const glob = rule ? [0, 0, 0] : lit.globalAmbient || [0.2, 0.2, 0.2];
    const diff = rule ? rule.sun : lit.diffuse || [0.5, 0.5, 0.5];
    // show() aims the DirectionalLight along -sunDirection toward the origin;
    // the same convention makes L (surface toward sun) the negated X/Z.
    const sd = page.extras.sunDirection || [-0.35, 0.8, 0.45];
    const norm = Math.hypot(sd[0], sd[1], sd[2]) || 1;
    const L = [-sd[0] / norm, sd[1] / norm, -sd[2] / norm];
    const f = n => Number(n).toFixed(4);
    const floorGlsl = `vec3( ${[0, 1, 2].map(i =>
    f(Math.min(1, (amb[i] || 0) + (glob[i] || 0)))).join(', ')} )`;
    const sunGlsl = `vec3( ${diff.map(f).join(', ')} )`;
    const dirGlsl = `vec3( ${L.map(f).join(', ')} )`;
    // Injected constants are baked as literals, and three caches programs by
    // the onBeforeCompile SOURCE - identical closures with different level
    // values would collide across map switches without an explicit key.
    const cacheKey = `bf-dynamic-lit:${floorGlsl}|${sunGlsl}|${dirGlsl}`;
    // `envmap true` adds texture stage 1 on top of the same stage-0 combine, so
    // it is a second program, keyed apart from the plain one.
    const envCacheKey = `${cacheKey}|envmap`;
    // A material's `.rs` `materialDiffuse` is the Diffuse of the D3DMATERIAL8
    // the sub-shader hands SetMaterial, and its Ambient is always white
    // (ledger DL-7, DL-9). Fixed-function lighting multiplies the light's
    // diffuse by the first and the ambient terms by the second, so the word
    // scales the SUN and leaves the floor alone. Forgotten Hope exported 1812
    // of its 9392 materials at 3ds max's default grey, 0.588 (every grass
    // field, many of its statics and vehicles); vanilla has 383 off white. A
    // uniform, so every colour shares the level's one program.
    // Not under a `rule`: the cockpit's scalar was fitted to captures with the
    // sun unscaled (DL-5), and re-fitting it is that row's open question.
    const WHITE = [1, 1, 1];
    const diffuseFor = material => (rule ? null : materialDiffuseOf(material)) || WHITE;
    // Local mod: a blended material writes depth unless its `.rs` says
    // `depthWrite false` (ledger DL-8), on the world as in the cockpit
    // (`shadeCockpit`). three's glTF loader clears depth writes for every
    // `alphaMode BLEND` material, so a plane's double-sided canopy drew both
    // its sides blended in index order: the far side's glass laid over the
    // near side's metal frame and the bars looked see-through (the owner's
    // Bf 109 and Bf 110, 2026-11-18). Additive surfaces, fading seals and the
    // alpha-tested cards (`bindAlphaLod`) keep their own rules; the level
    // names the exceptions (`depthWriteOff`), and a scene without the list
    // keeps the loader's choice.
    const depthOff = Array.isArray(page.extras?.depthWriteOff) ? new Set(page.extras.depthWriteOff) : null;
    const depthWriteOf = m => (depthOff && m.transparent && !(m.alphaTest > 0)
      && !m.userData?.additive && !m.userData?.textureFade
      ? !depthOff.has(String(m.name || '').toLowerCase()) : m.depthWrite);
    root.traverse(obj => {
      if (!obj.isMesh || !obj.material) return;
      // A muzzle flash is light, not a surface: the exporter bakes the sprite
      // payloads unlit for exactly that reason, and the mesh payloads carry
      // `extras.additive` instead. Both have to survive this pass — rebuilding
      // them as MeshBasicMaterial here drops the userData the additive mark
      // rides in, and `gunfire.js` would then blend the flash as ordinary alpha
      // over the cockpit rail. Shading them would dim the one thing the shot is
      // showing anyway.
      if (obj.userData?.effect) return;
      const source = Array.isArray(obj.material) ? obj.material : [obj.material];
      if (!source.some(m => m.isMeshStandardMaterial)) return;
      const bound = source.map(m => {
        if (!m.isMeshStandardMaterial) return m;
        if (GPU) {
          const shadeVec = new THREE.Vector4(1, 1, 1, 0);
          // The sun shadow's look is gfx-lab's: its tuned floor and sun, not the level's own.
          const gfxLook = SUN_SHADOW.on && !rule;
          const row = gfxLook ? GFX.sunByLevel[String(page.extras?.level ?? '').toLowerCase()] : null;
          if (row?.shade != null) SUN_SHADOW.shade = row.shade;
          // gfx-lab's BF_FLOOR_T / BF_SUN_T: the level's own light times the row's tints and powers.
          const tuned = gfxLook ? setGfxLight(lit, row) : null;
          // The reflection and the highlight, as the GLSL pass below binds them.
          const env = wantsEnvmap(m) && page.levelEnvCube ? page.levelEnvCube : null;
          const sp = SPECULAR.on ? materialSpecularOf(m) : null;
          if (sp) SPECULAR.bound++, SPECULAR.names.add(String(m.name || '').toLowerCase());
          const g = createDynamicLitNode(m, {
            belt: !!(obj.userData.animatedTextureSpeed ||
              (!obj.userData.templateKind && obj.parent?.userData.animatedTextureSpeed)),
            floor: tuned ? tuned.floorT : [0, 1, 2].map(i => Math.min(1, (amb[i] || 0) + (glob[i] || 0))),
            sun: tuned ? tuned.sunT : diff, dir: L,
            diffuse: diffuseFor(m), shade: shadeVec, depthWrite: depthWriteOf(m),
            env, envOn: ENVMAP_SWITCH, spec: sp, specStrength: SPEC_STRENGTH,
          });
          g.userData = m.userData;
          g.bfShade = { value: shadeVec };
          return g;
        }
        const mat = new THREE.MeshBasicMaterial({
          map: m.map || null,
          color: m.color ? m.color.clone() : 0xffffff,
          side: m.side,
          alphaTest: m.alphaTest || 0,
          transparent: m.transparent,
          opacity: m.opacity,
          depthWrite: depthWriteOf(m),
        });
        mat.name = m.name;
        // Keep the exporter's extras marks (additive, textureFade) — a rebuild
        // that drops userData un-marks the material for every later pass.
        mat.userData = m.userData;
        // The glb's emissive slot carries a 0.45 translucency floor on branch
        // cards (see assemble.py) - a crutch calibrated against the OLD
        // under-lit rig, where pure N.L blackened sun-away fronds. The
        // engine-true combine already floors every surface at
        // 2*(ambient+globalAmbient), and in-game palms keep genuinely dark
        // shadow sides, so the crutch is dropped here rather than folded in -
        // keeping it would pin fronds at >=1.5x their texel on Tobruk.
        // `envmap true` is texture stage 1 over the same stage-0 combine
        // (envmap.js carries the engine addresses). Only bound when the level
        // actually shipped six cube faces; without them the engine's own gate
        // (ctx+0x18 != NULL, 0x005bfa8b) fails too and the material draws plain.
        const env = wantsEnvmap(m) && page.levelEnvCube ? page.levelEnvCube : null;
        const md = diffuseFor(m);
        // The mesh's own shade (ledger DL-10): white in the open, darker
        // where `bindTerrainShade` finds the ground under it in shadow. `w`
        // is 1 while it is shaded at all, which is also when the client
        // leaves the reflection stage out (0x005bfa99).
        mat.bfShade = { value: new THREE.Vector4(1, 1, 1, 0) };
        // Local mod (gfx-lab.js): an added (additive) effect mesh, a water
        // splash's or a ring's, is light more than surface: under the
        // lighting test it takes the tuned light evenly (BF_GFX_EMIT, below)
        // rather than the sun's facing and its shadow, which drew a splash
        // as blotches (the owner: "the shading is off, so it looks quite
        // unnatural").
        const emit = GFX.on && !!m.userData?.additive;
        // One material define, shared with the particle/fallback paths.
        // Defining it again in GLSL conflicts with their numeric define.
        if (emit) mat.defines = { ...mat.defines, BF_GFX_EMIT: 1 };
        // The engine's optional specular term for this material (`lightingSpecular
        // true`, DL-1/EM-1): `[r, g, b, power]` from the level's layer, or null.
        const sp = SPECULAR.on ? materialSpecularOf(m) : null;
        if (sp) SPECULAR.bound++, SPECULAR.names.add(String(m.name || '').toLowerCase());
        mat.customProgramCacheKey = () => (env ? envCacheKey : cacheKey)
          + (emit ? '|emit' : '') + (sp ? '|spec' : '');
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.bfMaterialDiffuse = { value: new THREE.Vector3(md[0], md[1], md[2]) };
          shader.uniforms.bfShade = mat.bfShade;
          if (sp) {
            // The colour and power are uniforms, not literals: every
            // material with a highlight shares one program (the cache key
            // carries only `|spec`), so a literal would give them all the
            // first material's highlight.
            shader.uniforms.bfSpecColor = { value: new THREE.Vector3(sp[0], sp[1], sp[2]) };
            shader.uniforms.bfSpecPower = { value: sp[3] };
            shader.uniforms.bfSpecStrength = SPEC_STRENGTH;
          }
          if (env) { shader.uniforms.tBfEnv = { value: env }; shader.uniforms.bfEnvOn = ENVMAP_SWITCH; }
          shader.vertexShader = shader.vertexShader
            .replace('void main() {',
              `varying vec3 vBfNormal;\n${sp ? 'varying vec3 vBfWorld;\n' : ''}${env ? envmapVertexPatch() : ''}void main() {`)
            .replace('#include <begin_vertex>',
              `// The normal as the mesh is posed: skinned (and morphed) where
             // the basic shader computed it (its own block, ahead of
             // begin_vertex, under USE_SKINNING or USE_ENVMAP), then the
             // instance's and the batch's own turn. The raw attribute is the
             // bind pose: on a soldier the rig turns every normal away from
             // it, and his sun side drew dark, his far side lit, and the
             // shadow lookup's offset pushed into his own body on the sun
             // side (the owner, 2026-11-13: "inverted shadows").
             #if defined( USE_ENVMAP ) || defined( USE_SKINNING )
             vec3 bfObjN = objectNormal;
             #else
             vec3 bfObjN = normal;
             #endif
             #ifdef USE_BATCHING
             bfObjN = mat3( batchingMatrix ) * bfObjN;
             #endif
             #ifdef USE_INSTANCING
             bfObjN = mat3( instanceMatrix ) * bfObjN;
             #endif
             vBfNormal = mat3( modelMatrix ) * bfObjN;
             ${env ? envmapVertexBody() : ''}
             #include <begin_vertex>
             ${sp ? `// The point the eye looks at, for the highlight's half-vector:
             // posed the same way as the normal above (batch, then instance).
             vec4 bfWorld = vec4( transformed, 1.0 );
             #ifdef USE_BATCHING
             bfWorld = batchingMatrix * bfWorld;
             #endif
             #ifdef USE_INSTANCING
             bfWorld = instanceMatrix * bfWorld;
             #endif
             vBfWorld = ( modelMatrix * bfWorld ).xyz;` : ''}`);
          // Local mod (gfx-lab.js): the light as the tuner sets it (the
          // level's colours times its look), read live; a cockpit's own
          // fitted `rule` keeps its terms.
          if (GFX.on) shader.fragmentShader = `#define BF_GFX_SELF
#if defined( USE_FOG ) && ${rule ? 0 : 1}
#define BF_FLOOR_T gfxFloorT
#define BF_SUN_T gfxSunT
#else
#define BF_FLOOR_T ${floorGlsl}
#define BF_SUN_T ${sunGlsl}
#endif
${shader.fragmentShader}`;
          shader.fragmentShader = shader.fragmentShader
            .replace('void main() {',
              `varying vec3 vBfNormal;
             ${sp ? 'varying vec3 vBfWorld;\n             uniform vec3 bfSpecColor;\n             uniform float bfSpecPower;\n             uniform float bfSpecStrength;' : ''}
             uniform vec3 bfMaterialDiffuse;
             uniform vec4 bfShade;
             vec3 bfToSrgb( vec3 c ) {
               return mix( pow( c, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ),
                   c * 12.92, vec3( lessThanEqual( c, vec3( 0.0031308 ) ) ) );
             }
             vec3 bfFromSrgb( vec3 c ) {
               return mix( pow( c * ( 1.0 / 1.055 ) + vec3( 0.055 / 1.055 ),
                       vec3( 2.4 ) ),
                   c * ( 1.0 / 12.92 ),
                   vec3( lessThanEqual( c, vec3( 0.04045 ) ) ) );
             }
             ${env ? envmapFragmentPatch({ srgbFns: true }) : ''}
             ${env ? `// The reflection's mask, the texel's own alpha sampled
             // again: nothing else that touches the material's alpha
             // (a wreck's fade, an opacity a pass tints, vertex colours)
             // may turn the surface to a mirror (a stationary MG42 flashing
             // chrome, the owner's play test, twice).
             float bfEnvMask() {
             #ifdef USE_MAP
               return texture2D( map, vMapUv ).a;
             #else
               return 1.0;
             #endif
             }` : ''}
             void main() {`)
            .replace('#include <map_fragment>',
              `#include <map_fragment>
             vec3 bfN = normalize( vBfNormal );
             if ( !gl_FrontFacing ) bfN = -bfN;
             ${GFX.on ? `// Local mod (gfx-lab.js): the sun as the tuner sets it, its real
             // shadow on its own term, and the shade on the ambient.
             float bfSky = 1.0;
             #if defined( USE_FOG ) && defined( BF_GFX_EMIT )
             // An added effect mesh: the tuned light, even, no facing, no shadow.
             float bfNdL = 0.5;
             #elif defined( USE_FOG )
             float bfNdL = max( 0.0, dot( bfN, gfxSunInfo.xyz ) );
             float bfLitF = 0.0;
             if ( bfNdL > 0.0 ) { bfLitF = gfxSunLit( vGfxWorldPos, bfN ); bfNdL *= bfLitF; }
             // The shade only where the sun does not reach: in a cast shadow
             // and on a face turned from it (eased over the terminator). In
             // the sun the ambient stays whole: scaled everywhere, it dimmed
             // the sunlit sand with the shadows (the owner, 2026-11-13).
             bfSky = mix( gfxShade.x, 1.0, bfLitF * smoothstep( 0.0, 0.15, max( 0.0, dot( bfN, gfxSunInfo.xyz ) ) ) );
             #else
             float bfNdL = max( 0.0, dot( bfN, ${dirGlsl} ) );
             #endif` : `float bfNdL = max( 0.0, dot( bfN, ${dirGlsl} ) );`}
             // D3D clamps the vertex diffuse to [0,1] BEFORE the stage's
             // modulate-2x, and saturates again after the multiply.
             vec3 bfLit = 2.0 * min( vec3( 1.0 ),
                 ${GFX.on ? 'BF_FLOOR_T * bfSky' : floorGlsl} + ${GFX.on ? 'BF_SUN_T' : sunGlsl} * bfMaterialDiffuse * bfNdL );
             ${GFX.on ? `#ifdef USE_FOG
             // The dimming against the level's own daylight combine, for the
             // combat light's flashes (combat-light.js \`gfxLightNow\`).
             vec3 bfLitDay = 2.0 * min( vec3( 1.0 ), gfxFloor
                 + gfxSun * bfMaterialDiffuse * max( 0.0, dot( bfN, gfxSunInfo.xyz ) ) );
             gfxLightNow = pow( clamp( bfLit / max( bfLitDay, vec3( 0.05 ) ), 0.0, 1.5 ), vec3( 2.2 ) );
             #endif` : ''}
             // Stage 1 of a mesh with no reflection: MODULATE(CURRENT,
             // TFACTOR), the mesh's shade, after stage 0 has saturated
             // (0x005bfdcb).
             diffuseColor.rgb = bfFromSrgb( min( vec3( 1.0 ),
                 bfToSrgb( diffuseColor.rgb ) * bfLit ) * bfShade.rgb );
             // Stage 1: the environment reflection, blended by the diffuse
             // texture's own alpha (0x005bfcc6 BLENDCURRENTALPHA). Runs after
             // stage 0 because CURRENT is stage 0's output. The texel's alpha
             // alone: \`diffuseColor.a\` is it times the material's opacity,
             // and a destroyed hull's wreck fading out (vehicle-wrecks.js
             // \`fadeNode\`) turned to a mirror as its opacity fell (a stationary
             // MG42 flashing chrome, the owner's play test).
             ${env ? `if ( bfShade.w < 0.5 ) {
               ${envmapFragmentApply('diffuseColor.rgb', 'bfEnvMask()')}
             }` : ''}
             ${sp ? `// The engine's optional specular term (\`lightingSpecular true\`):
             // a Blinn highlight from the same sun, added after the texture
             // stages the way D3D adds a material's specular, which is why a
             // highlight is not tinted by the texture. The sun's visibility is
             // taken where the lighting chain measured it, so a hull in the
             // ground's shadow does not glint.
             // (Skipped outright at SURFACE DETAIL Off, where the strength is 0.)
             if ( bfSpecStrength > 0.0 ) {
               float bfSunVis = 1.0;
             #if defined( BF_GFX_SELF ) && defined( USE_FOG ) && !defined( BF_GFX_EMIT )
               bfSunVis = bfLitF;
             #endif
               vec3 bfEye = normalize( cameraPosition - vBfWorld );
               vec3 bfHalf = normalize( ${GFX.on ? 'gfxSunInfo.xyz' : dirGlsl} + bfEye );
               float bfHi = pow( max( 0.0, dot( bfN, bfHalf ) ), bfSpecPower );
               vec3 bfSpec = bfSpecColor * bfHi * bfSpecStrength
                 * bfSunVis * bfShade.rgb;
               diffuseColor.rgb += bfFromSrgb( clamp( bfSpec, 0.0, 1.0 ) );
             }` : ''}`);
        };
        mat.needsUpdate = true;
        return mat;
      });
      obj.material = Array.isArray(obj.material) ? bound : bound[0];
    });
  }

  /**
   * The terrain's shade on the level's statics (ledger DL-10, DL-11). The
   * client asks the terrain once, at load, how lit the ground under each
   * object is, and multiplies the lit mesh by `(Terrain.shadowAmbient +
   * intensity) / 255`. A grass field stands in the shadow it casts in the
   * terrain's own bake, which is why Road to Ramelle's fields are dark.
   *
   * Statics only, and only the meshes `bindDynamicShading` bound: a
   * lightmapped mesh is drawn by the other combine and takes no TFACTOR, and
   * a vehicle's intensity follows it as it drives (`objectsVisualUpdate`),
   * which the page does not do yet. `groundHeight(x, z)` is the collider's.
   * A level with no `terrainShade` block draws every object at full light.
   */
  let shadeToken = 0;
  async function bindTerrainShade(root, dir, groundHeight) {
    const token = ++shadeToken;
    const spec = page.extras?.terrainShade;
    // Local mod (gfx-lab.js): the ground's baked shade is a shadow too. WebGPU's sun shadow (sun-shadow-tsl.js) is the
    // same lab's, as the gate above has it: shaded twice, interiors drew darker than WebGL's, and props under different
    // roofs no longer shared static-batch.js's key, so they drew one by one (about 120 draws a frame on Wake).
    if (GFX.on || (GPU && SUN_SHADOW.on) || !spec?.image) return 0;
    // A data PNG's grey bytes, exactly (the heightmap's way in).
    const greyBytes = async (rel, length = 0) => {
      const blob = await fetch(`${page.MAPS_BASE}/${dir}/${rel}${page.bust()}`)
        .then(r => r.ok ? r.blob() : null);
      if (!blob) return null;
      const bitmap = await createImageBitmap(blob,
        { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0);
      const rgba = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
      const grey = new Uint8Array(length || bitmap.width * bitmap.height);
      for (let i = 0; i < grey.length; i++) grey[i] = rgba[i * 4];
      return { grey, width: bitmap.width };
    };
    let at = null;
    try {
      const [luma, packed] = await Promise.all([
        greyBytes(spec.image),
        spec.bits ? greyBytes(spec.bits, spec.bitsBytes | 0).catch(() => null) : null,
      ]);
      if (!luma || token !== shadeToken) return 0;
      const bit = packed ? shadowBits(packed.grey) : null;
      if (spec.bits && !bit) console.warn('[shade] shadow bits unreadable; shading by the cell');
      at = shadeField({ ...spec, dim: luma.width }, luma.grey, bit);
    } catch (err) {
      console.warn('[shade] terrain shade unavailable:', err?.message || err);
      return 0;
    }
    if (!at || token !== shadeToken) return 0;
    const ambient = spec.ambient || [10, 10, 10];
    const cullBox = spec.cullBox || [5, 5, 5];
    const cullY = Number.isFinite(spec.cullY) ? spec.cullY : 15;
    // The sun's light on the ground, in the game's axes (the page's z is the
    // game's negated). Which way along it the client's fan reaches is not
    // read; the light's own direction of travel is used.
    const sd = page.extras.sunDirection || [0, 1, 0];
    const light = [sd[0], -sd[2]];
    const box = new THREE.Box3();
    const size = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const origin = new THREE.Vector3();
    const corner = new THREE.Vector3();
    let shaded = 0;
    root.updateMatrixWorld(true);
    root.traverse(node => {
      // A mesh the lightmap pass bound has no `bfShade` and drops out below;
      // one that names a lightmap it cannot take is shaded like the rest.
      if (!node.userData?.templateKind) return;
      // A spawner's vehicle and a flag are not statics.
      for (let n = node; n && n !== root; n = n.parent) {
        const kind = n.userData?.kind;
        if (kind === 'spawners' || kind === 'controlPoints') return;
      }
      const meshes = lightmapTargets(node).filter(m =>
        [m.material].flat().some(mat => mat?.bfShade));
      if (!meshes.length) return;
      box.makeEmpty();
      for (const mesh of meshes) {
        const g = mesh.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        box.union(g.boundingBox);
      }
      node.getWorldScale(scale);
      box.getSize(size);
      const extent = [Math.abs(size.x * scale.x), Math.abs(size.y * scale.y),
        Math.abs(size.z * scale.z)];
      // The mesh's radius is the farthest corner of its box from its origin
      // (`calcRadius`, 0x005ae9a0).
      let radius = 0;
      for (let i = 0; i < 8; i++) {
        corner.set((i & 1 ? box.max.x : box.min.x) * scale.x,
          (i & 2 ? box.max.y : box.min.y) * scale.y,
          (i & 4 ? box.max.z : box.min.z) * scale.z);
        radius = Math.max(radius, corner.length());
      }
      node.getWorldPosition(origin);
      const ground = groundHeight ? groundHeight(origin.x, origin.z) : NaN;
      const above = Number.isFinite(ground) ? origin.y - ground : 0;
      const intensity = samplesTerrain(extent, cullBox, above, cullY)
        ? objectIntensity(at, origin.x, -origin.z, radius, light) : LIT;
      if (intensity >= LIT) return;
      const f = shadeFactor(intensity, ambient);
      // Every LOD of the mesh, not only the one the box was taken from.
      for (const mesh of [...meshes, ...lodRungMeshes(node)]) {
        for (const mat of [mesh.material].flat()) {
          if (mat?.bfShade) mat.bfShade.value.set(f[0], f[1], f[2], 1);
        }
      }
      shaded++;
    });
    shading.terrainShaded = shaded;
    return shaded;
  }

  /**
   * A `transparent true` material that also names an alpha test (ledger
   * DL-12). Within the geometry's `alphaLodDistance` of the camera (100 m
   * unless its script says otherwise) the client blends it, with the alpha
   * reference at 0: the whole card is drawn, each texel as opaque as its
   * alpha. Past that it is cut at the material's reference and not blended.
   * Either way it is drawn with the transparent materials, and writes depth
   * only if its `.rs` does not say `depthWrite false`. The bake wrote these
   * `alphaMode MASK`, the far state, at every distance: a grass field up
   * close was a quarter of its blades, hard-edged and unmixed.
   */
  shading.alphaLodMeshes = [];
  shading.alphaLodGeneration = 0;
  shading.alphaLodCamGeneration = -1;
  shading.alphaLodCamX = NaN; shading.alphaLodCamY = NaN; shading.alphaLodCamZ = NaN;
  const ALPHA_LOD_DEFAULT = 100;   // 0x005b5c28
  const ALPHA_PASS = 1 / 255;      // ALPHAREF 0, ALPHAFUNC GREATER

  function bindAlphaLod(root) {
    shading.alphaLodMeshes = [];
    shading.alphaLodGeneration++;
    const names = Array.isArray(page.extras?.alphaBlend) ? new Set(page.extras.alphaBlend) : null;
    if (!names || !names.size) return;
    const off = Array.isArray(page.extras.depthWriteOff)
      ? new Set(page.extras.depthWriteOff) : new Set();
    const distances = page.extras.alphaLodDistance || {};
    root.updateMatrixWorld(true);
    root.traverse(obj => {
      if (!obj.isMesh || !obj.material) return;
      const mats = [obj.material].flat().filter(m =>
        m && m.alphaTest > 0 && !m.userData?.additive && !m.userData?.textureFade
        && names.has(String(m.name || '').toLowerCase()));
      if (!mats.length) return;
      // A spawner's vehicle drives off; its distance is not this fixed one.
      for (let n = obj; n && n !== root; n = n.parent) {
        if (n.userData?.kind === 'spawners') return;
      }
      let geometry = null;
      for (let n = obj; n && !geometry; n = n.parent) geometry = n.userData?.geometry || null;
      const set = distances[String(geometry || '').toLowerCase()];
      const reach = Number.isFinite(set) ? set : ALPHA_LOD_DEFAULT;
      const at = new THREE.Vector3();
      obj.getWorldPosition(at);
      for (const m of mats) {
        m.userData = { ...m.userData, alphaTestRef: m.alphaTest };
        m.transparent = true;
        m.blending = THREE.NoBlending;
        m.depthWrite = !off.has(String(m.name || '').toLowerCase());
      }
      shading.alphaLodMeshes.push({ at, mats, reach2: reach * reach, near: false });
    });
  }

  /**
   * Local mod (features/late-world-fences): the level's blended statics that
   * write no depth -- the `depthWriteOff` list's fences, barbed wire and
   * nets -- drawn after the screen-space ground fog, not under it. The fog
   * pass reads the world's depth, which they do not write, so every bar of a
   * fence took the fog of the ground behind it: Market Garden's balcony
   * railing by the Arnhem bridge, washed out by a mist band a hundred metres
   * off (the owner, 2026-12-05). Drawn late (map.html `drawLateWorld`), they
   * take the ground fog in their own shaders, to their own distance, as the
   * late effects do (post-fx.js `GROUND_FOG_FX`). A spawner's vehicle is left
   * out: it drives off and its parts are not statics. Only meshes whose every
   * material is such a surface; none of them casts a shadow, so the main
   * pass loses nothing by leaving them out.
   */
  shading.lateWorldMeshes = [];
  function bindLateWorld(root) {
    shading.lateWorldMeshes = [];
    const names = Array.isArray(page.extras?.depthWriteOff) ? new Set(page.extras.depthWriteOff) : null;
    if (!root || !names || !names.size) return;
    root.traverse(obj => {
      if (!obj.isMesh || !obj.material || obj.castShadow) return;
      const mats = [obj.material].flat();
      if (!mats.length || !mats.every(m => m && m.transparent && !m.depthWrite
        && !m.userData?.additive && !m.userData?.textureFade
        && names.has(String(m.name || '').toLowerCase()))) return;
      for (let n = obj; n && n !== root; n = n.parent) {
        if (n.userData?.kind === 'spawners') return;
      }
      shading.lateWorldMeshes.push(obj);
    });
  }

  function updateAlphaLod() {
    if (!shading.alphaLodMeshes.length) return;
    const cam = page.camera.position;
    if (shading.alphaLodCamGeneration === shading.alphaLodGeneration
        && cam.x === shading.alphaLodCamX && cam.y === shading.alphaLodCamY
        && cam.z === shading.alphaLodCamZ) return;
    shading.alphaLodCamGeneration = shading.alphaLodGeneration;
    shading.alphaLodCamX = cam.x; shading.alphaLodCamY = cam.y; shading.alphaLodCamZ = cam.z;
    for (const entry of shading.alphaLodMeshes) {
      const dx = entry.at.x - cam.x, dy = entry.at.y - cam.y, dz = entry.at.z - cam.z;
      const near = dx * dx + dy * dy + dz * dz <= entry.reach2;
      if (near === entry.near) continue;
      entry.near = near;
      for (const m of entry.mats) {
        m.blending = near ? THREE.NormalBlending : THREE.NoBlending;
        m.alphaTest = near ? ALPHA_PASS : m.userData.alphaTestRef;
      }
    }
  }

  // `textureFade true` — the black_o darkness plane sealing every building
  // doorway and window. The engine fades it with camera distance: up close it
  // is gone and the room shows through the opening; at range it is solid and
  // the opening reads as dark. The exporter marks the material in extras and
  // this pass gives each flagged mesh its own clone so one building's doorway
  // can be open while a distant one's is sealed. The band is PROVISIONAL
  // [free]: fully open inside 20 m, fully sealed past 55 m, chosen to sit
  // inside the 70 m interior-LOD switch the engine used — measure against a
  // recording to pin it.
  const FADE_NEAR = 20;   // [free] m, alpha 0 at or below
  const FADE_FAR = 55;    // [free] m, alpha 1 at or beyond
  shading.fadeMeshes = [];
  // Every input to the ramp below is the camera's position against fixed points,
  // so a frame that did not move the camera cannot change a single opacity. The
  // gate is that position plus a generation `bindTextureFade` bumps, so the first
  // call after a level rebuilds `fadeMeshes` always runs (rule 7's shape, applied
  // to a list instead of a surface).
  shading.fadeGeneration = 0;
  shading.fadeCamGeneration = -1;
  shading.fadeCamX = NaN; shading.fadeCamY = NaN; shading.fadeCamZ = NaN;

  function bindTextureFade(root) {
    shading.fadeMeshes = [];
    shading.fadeGeneration++;
    root.traverse(obj => {
      if (!obj.isMesh) return;
      const source = [obj.material].flat();
      if (!source.some(m => m?.userData?.textureFade)) return;
      const bound = source.map(m => {
        if (!m?.userData?.textureFade) return m;
        // clone() keeps map/lightMap but not onBeforeCompile — irrelevant
        // here, the texture is pure black and lighting black is black.
        const mat = m.clone();
        mat.userData = m.userData;
        // A seal whose shader names no texture (`texture "texture/";`, FHSW's
        // Cass_1..6_M1 Material8 on doomed_budapest) baked with none and drew
        // as a white panel in every window at range. Retail opens no file for
        // that name and draws `texture/defaultTexture` (`getTexture`
        // 0x00643040), which a level bake now bakes in its place
        // (`Assembler.engine_textures`); a scene baked before that still has
        // no map here, and black is the nearest to that dark grey.
        if (!mat.map) mat.color?.setRGB(0, 0, 0);
        mat.transparent = true;
        mat.depthWrite = false;
        return mat;
      });
      obj.material = Array.isArray(obj.material) ? bound : bound[0];
      // Statics never move; cache the world position once.
      const at = new THREE.Vector3();
      obj.getWorldPosition(at);
      // And which of this mesh's materials the ramp drives. A mesh can carry a
      // material ARRAY where only some entries are the darkness plane's, so the
      // fading ones are kept rather than the first (rule 5: `[obj.material].flat()`
      // per mesh per frame was two fresh arrays per mesh, 33 of them on Wake).
      shading.fadeMeshes.push({ obj, at, mats: bound.filter(m => m?.userData?.textureFade) });
    });
  }

  function updateTextureFade() {
    const cam = page.camera.position;
    if (shading.fadeCamGeneration === shading.fadeGeneration
        && cam.x === shading.fadeCamX && cam.y === shading.fadeCamY && cam.z === shading.fadeCamZ) return;
    shading.fadeCamGeneration = shading.fadeGeneration;
    shading.fadeCamX = cam.x; shading.fadeCamY = cam.y; shading.fadeCamZ = cam.z;
    for (const { obj, at, mats } of shading.fadeMeshes) {
      const dx = at.x - cam.x, dy = at.y - cam.y, dz = at.z - cam.z;
      // Kept as a real square root rather than compared against squared band
      // edges: `sqrt` is correctly rounded, so `sqrt(d2) <= 20` and `d2 <= 400`
      // disagree by one ULP just past the near edge (`sqrt(400 + 2^-44)` rounds
      // back to exactly 20), and this has to be a behavioural no-op. One sqrt
      // across 33 meshes is not what the profile was reading anyway — the
      // allocations and the unconditional writes below were.
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const a = Math.min(1, Math.max(0, (d - FADE_NEAR) / (FADE_FAR - FADE_NEAR)));
      for (const m of mats) if (m.opacity !== a) m.opacity = a;
      // A fully-faded plane still costs a draw call; drop it. Compared against
      // the material's and the object's OWN current value rather than a
      // remembered one, so anything else that writes either is picked up on the
      // next frame the camera moves.
      const shown = a > 0;
      if (obj.visible !== shown) obj.visible = shown;
    }
  }

  /**
   * A grafted cockpit interior: the engine's lit-mesh combine
   * `MODULATE2X(TEXTURE, clamp01(ambient + diffuse * N.L))` with the level's
   * own colours, at the brightness two retail captures measure (ledger DL-5).
   *
   * The interior arrives from the MODEL BROWSER's export
   * (`extract_models.py --cockpit`) as `MeshStandardMaterial`, which nothing on
   * this page lights by itself: the level is drawn with `MeshBasicMaterial`
   * because BF1942 bakes its light into terrain tiles and lightmaps. The
   * interior was first left to three's own hemisphere and sun (olive on a haze
   * level, black inside a Sherman) and then forced fully unlit, the texture at
   * x1.0, 1.4 to 2.9 times what the game shows. A cockpit is a lit
   * StandardMesh (`lighting true`) drawn by the plain fixed-function path
   * (not the skinned one: DL-6), so it takes `bindDynamicShading`'s pass.
   *
   * What the pass is given. The COLOUR is the fixed-function ambient and sun:
   * both retail captures show the shaded floor with `ambientColor +
   * globalAmbientColor`'s tint (green over red 0.92 on Wake, 0.96 on Agheila,
   * as that sum predicts, where `animatedMeshAmbientColor`, a grey, predicts
   * 1.0). The MAGNITUDE is not that sum's. The Wake Corsair's dash reads 0.93
   * of it and the Agheila Flettner's interior 0.71 of it, floor and sun-lit
   * faces alike, no hue shift. That is 0.87 times the level's
   * `animatedMeshAmbientColor` over the mean of `ambientColor +
   * globalAmbientColor` (0.70 and 0.95), so the level's two terms are scaled
   * by `k = min(1, 0.87 * animatedMeshAmbient / mean(ambient + global))`.
   * The 0.87 and the form are a calibration to those two captures, not a read
   * of the binary: what scales a vehicle part's light by a level's animated
   * ambient is not found (ledger DL-5), so on a level with no capture this is
   * the extrapolation. A scene.json written before the animated term existed
   * has none, and k is 1: the plain fixed-function terms.
   *
   * `userData.additive` is a gunsight's own glow, light and not a surface:
   * carried across unlit and additive exactly as `loadHandWeapon` does, never
   * shaded. A material the exporter marked `lighting false` is
   * `KHR_materials_unlit`, a basic material, and `bindDynamicShading` leaves
   * it alone (DL-1). Evaluated against the WORLD normal (`modelMatrix`) per
   * fragment, so the detached glb the page prepares here and the grafted copy
   * the camera sits in both light correctly.
   */
  const COCKPIT_K = 0.87;

  function cockpitRule() {
    const lit = page.extras.lighting || {};
    const animated = lit.animatedMeshAmbient;
    const amb = lit.ambient || [0.2, 0.2, 0.2];
    const glob = lit.globalAmbient || [0.2, 0.2, 0.2];
    const diffuse = lit.diffuse || [0.5, 0.5, 0.5];
    const floor = [0, 1, 2].map(i => Math.min(1, (amb[i] || 0) + (glob[i] || 0)));
    const mean = (floor[0] + floor[1] + floor[2]) / 3;
    const animatedMean = Array.isArray(animated)
      ? (animated[0] + animated[1] + animated[2]) / 3 : NaN;
    const k = Number.isFinite(animatedMean) && mean > 0
      ? Math.min(1, Math.max(0, COCKPIT_K * animatedMean / mean)) : 1;
    if (k === 1) return null;
    return { floor: floor.map(v => v * k), sun: diffuse.map(c => c * k) };
  }

  /**
   * One small mesh a look a vehicle, its interior or a man at rest can wear, for the level's warm-up (map.html
   * `warmLateFx`, features/perf-2026-12-22): lit by the world and by the cockpit's rule, plain, reflecting, shining or
   * both, and solid, cut out or blended. Bound by the two functions every model goes through, so a vehicle added later
   * finds its shader built: a new interior or a body's atlas cost 25-35 ms in the frame that first drew it. Hang the
   * group nowhere; `dispose` it once compiled.
   */
  function warmLooks() {
    const map = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    map.colorSpace = THREE.SRGBColorSpace;
    // As a model's own picture is, so nothing of the stand-in can be built into a shader others share.
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true;
    map.needsUpdate = true;
    const layout = (extra = {}) => {
      const g = new THREE.BufferGeometry();
      for (const [name, size] of Object.entries({ position: 3, normal: 3, uv: 2, ...extra })) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * size), size));
      return g;
    };
    const plain = layout(), merged = layout({ bfAtlas: 4 });
    const shines = Object.keys(page.extras.materialSpecular ?? {}).find(name => materialSpecularOf({ name })) ?? null;
    const looks = () => {
      const group = new THREE.Group();
      for (const envmap of page.levelEnvCube ? [false, true] : [false]) for (const name of shines ? ['', shines] : ['']) {
        for (const kind of [{}, { alphaTest: 0.5 }, { transparent: true }, { map: null }, { belt: true }, { belt: true, alphaTest: 0.5 }]) {
          const { belt, ...look } = kind;
          const m = new THREE.MeshStandardMaterial({ map, ...look });
          m.name = name;
          m.userData = { envmap };
          const mesh = new THREE.Mesh(plain, m);
          if (belt) mesh.userData.animatedTextureSpeed = 1; // a tank's track
          group.add(mesh);
        }
      }
      return group;
    };
    const { bound } = SPECULAR, names = [...SPECULAR.names];
    const world = looks(), cockpit = looks();
    bindDynamicShading(world);
    shadeCockpit(cockpit);
    SPECULAR.bound = bound; SPECULAR.names.clear(); for (const n of names) SPECULAR.names.add(n); // the readout counts the level's own
    const root = new THREE.Group();
    root.add(world, cockpit);
    // A man at rest: his merged parts, no longer skinned (rest-batch.js), in their atlas.
    for (const { material: m } of [...world.children]) if (m.bfAtlasCopy && !m.transparent && !(m.alphaTest > 0)) world.add(new THREE.Mesh(merged, m.bfAtlasCopy(map)));
    root.traverse(o => { COCKPIT_GLASS.delete(o); o.layers.set(0); }); // the glass's own pass is no part of a compile
    return { root, dispose() { plain.dispose(); merged.dispose(); } };
  }

  function shadeCockpit(root) {
    const additive = new Map();
    const toAdditive = m => {
      if (!m || m.isMeshBasicMaterial || !m.userData?.additive) return m;
      let basic = additive.get(m);
      if (basic) return basic;
      basic = new THREE.MeshBasicMaterial({
        map: m.map || null,
        color: m.color ? m.color.clone() : 0xffffff,
        transparent: true,
        opacity: m.opacity,
        alphaTest: m.alphaTest,
        side: m.side,
        depthWrite: false,
        toneMapped: m.toneMapped,
        blending: THREE.AdditiveBlending,
      });
      basic.name = m.name;
      basic.userData = m.userData;
      additive.set(m, basic);
      return basic;
    };
    // A blended material writes depth unless its `.rs` says `depthWrite false`
    // (ledger DL-8). glTF has no such bit and three's loader clears it for
    // every `alphaMode BLEND` material, so a whole interior authored
    // `transparent true` (the Ilyushin's) drew in index order with nothing to
    // occlude anything: the instrument panel was painted over by the cowl
    // behind it. The level lists the exceptions (`depthWriteOff`).
    const off = Array.isArray(page.extras.depthWriteOff)
      ? new Set(page.extras.depthWriteOff) : null;
    const lit = new Set();
    root.traverse(obj => {
      if (!obj.isMesh) return;
      obj.material = Array.isArray(obj.material)
        ? obj.material.map(toAdditive) : toAdditive(obj.material);
      for (const m of [obj.material].flat()) {
        if (!m) continue;
        if (m.isMeshStandardMaterial) lit.add(m);
        if (off && m.transparent && !m.userData?.additive && !m.userData?.textureFade
            && !off.has(String(m.name).toLowerCase())) {
          m.depthWrite = true;
        }
      }
      // Local mod: the cockpit's blended surfaces (the canopy and the
      // gunsight's reflector glass) draw after the fog, on their own layer
      // (map.html `drawCockpitGlass`). Written into the world's depth they
      // told the fog, the ground fog and the light shafts that everything
      // behind them was a metre away, so none of it showed through the glass
      // (the owner, 2026-11-13). Drawn late, depth-tested against the world
      // and still writing depth among themselves, they keep DL-8's order.
      const mats = [obj.material].flat();
      if (mats.length && mats.every(m => m && m.transparent && !(m.alphaTest > 0)
          && !m.userData?.additive && !m.userData?.textureFade)) {
        obj.layers.set(COCKPIT_GLASS_LAYER);
        obj.userData.cockpitGlass = true;
        COCKPIT_GLASS.add(obj);
      }
    });
    bindDynamicShading(root, cockpitRule());
    // The shaded originals were never drawn; free them rather than leave a
    // standard-material program's worth of texture references alive.
    for (const original of [...lit, ...additive.keys()]) original.dispose();
  }

  Object.assign(shading, {
    bindAlphaLod,
    bindLateWorld,
    bindDynamicShading,
    bindLightmaps,
    bindTerrainShade,
    bindTerrainDetail,
    bindTextureFade,
    disposeLightmaps,
    unlightTerrain,
    cockpitRule,
    shadeCockpit,
    warmLooks,
    updateAlphaLod,
    updateTextureFade,
  });
  return shading;
}
