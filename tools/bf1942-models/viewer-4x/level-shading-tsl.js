// The terrain's detail stage on WebGPU (features/webgpu-renderer):
// level-shading.js `bindTerrainDetail`'s GLSL as a TSL node material. The
// engine's `tile + detail - 0.5` in display space, with the detail map's
// offsets broken up by a world noise (DETAIL_BREAK), and the relief (the grain
// lit as a surface by the sun, for a level that carries a detail normal map:
// Berlin).
import * as THREE from './vendor/three.module.js';
import { SUN_SHADOW, sunLit, sunDirNode, gfxLightRatio, groundLit, faceNormalWorld, cutShadow, depthColour } from './sun-shadow-tsl.js';
import { TERRAIN_HOLE } from './terrain-holes.js';

/** Local mod (features/terrain-craters): where craters lie, painted by craters.js
 *  over the level's square (row j at -z = j / SIZE * world). The terrain's grain
 *  and relief fade out under it, so the crater's own dirt is the only grain there. */
export const TERRAIN_SCAR = (() => {
  const SIZE = 1024, data = new Uint8Array(SIZE * SIZE);
  const tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return { SIZE, data, tex, world: { value: 2048 } };
})();

/** Whether the fragment lies in a cave's mouth (terrain-holes.js), where the ground is not drawn: the terrain and
 *  what lies on it (craters.js) discard by the same texel. Call it inside a node function. */
export function inTerrainHole() {
  const { uniform, texture, vec2, positionWorld: p } = THREE;
  const box = uniform(TERRAIN_HOLE.box.value).setGroup(THREE.renderGroup)
    .onRenderUpdate((_, self) => { self.value = TERRAIN_HOLE.box.value; });
  return texture(TERRAIN_HOLE.tex, vec2(p.x.sub(box.x), p.z.negate().sub(box.y)).div(vec2(box.z, box.w))).level(0).r.greaterThan(0.5);
}

/** `relief` (level-shading.js `bindTerrainDetail`): { normal, on, strength, cavity ({ value } switches), far,
 *  sunShare, shade, shadeInv, sunDir } or null. */
export function createTerrainDetailNode(m, { detail, repeats, breakScale, breakOn, levels, bias, light = null, relief = null }) {
  const {
    Fn, float, vec2, vec3, vec4, uniform, texture, uv, positionLocal, modelWorldMatrix, positionWorld: wpos,
    mix, smoothstep, clamp, floor, fract, sin, dot, dFdx, dFdy, linearSRGBTosRGB, sRGBToLinearSRGB,
    max, min, pow, normalize, normalWorld, MeshBasicNodeMaterial, cross, length, distance, cameraPosition, step, select,
    inverseSqrt,
  } = THREE;
  const live = obj => uniform(obj.value).setGroup(THREE.renderGroup).onRenderUpdate((_, self) => { self.value = obj.value; });
  const R = relief ? { on: live(relief.on), strength: live(relief.strength), cavity: live(relief.cavity) } : null;
  const mat = new MeshBasicNodeMaterial();
  mat.side = m.side;
  mat.name = m.name;
  mat.fog = true;
  // Local mod (terrain-holes.js): a cave's mouth is not drawn, nor does it cast.
  if (SUN_SHADOW.on) {
    mat.shadowNode = Fn(() => { THREE.If(inTerrainHole(), () => { THREE.Discard(); }); return depthColour(); })();
  }
  mat.colorNode = Fn(() => {
    THREE.If(inTerrainHole(), () => { THREE.Discard(); });
    const base = m.map ? texture(m.map).rgb : vec3(1);
    const duv = uv().mul(repeats).toVar();
    const dux = dFdx(duv).mul(Math.pow(2, bias)).toVar();
    const duy = dFdy(duv).mul(Math.pow(2, bias)).toVar();
    const grain = (off) => texture(detail, duv.add(off)).grad(dux, duy).rgb;
    let dev, offA = vec2(0), offB = vec2(0), w = float(0);
    if (breakOn) {
      const wp = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz;
      const hash = p => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
      const noise = p => {
        const i = floor(p), f = fract(p);
        const u = f.mul(f).mul(float(3).sub(f.mul(2)));
        return mix(mix(hash(i), hash(i.add(vec2(1, 0))), u.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), u.x), u.y);
      };
      const k = noise(vec2(wp.x, wp.z).mul(breakScale)).mul(levels).toVar();
      const ia = floor(k);
      offA = sin(vec2(3, 7).mul(ia)); offB = sin(vec2(3, 7).mul(ia.add(1)));
      const ga = grain(offA), gb = grain(offB);
      w = smoothstep(0.2, 0.8, fract(k).sub(dot(ga.sub(gb), vec3(1)).mul(0.1))).toVar();
      dev = mix(ga, gb, w).sub(0.5);
    } else {
      dev = grain(vec2(0)).sub(0.5);
    }
    const scarUv = vec2(wpos.x, wpos.z.negate()).div(live(TERRAIN_SCAR.world));
    const keep = float(1).sub(texture(TERRAIN_SCAR.tex, scarUv).level(0).r).toVar();
    dev = dev.mul(keep);
    let out = sRGBToLinearSRGB(clamp(linearSRGBTosRGB(base).add(dev), 0, 1));
    const gfxOn = SUN_SHADOW.on && light;
    const lit = gfxOn ? groundLit(wpos, normalize(normalWorld)).toVar() : null;
    if (R) {
      // The grain as a surface (level-shading.js's GLSL, the same terms): a facet's light is the sky's share plus the
      // sun's times its own cosine, over what the flat ground under it already has baked in; the crevice term in the
      // normal map's alpha on top. Both fade out by `far`. Fetched everywhere and weighted, not branched, so the
      // derivatives stay in uniform flow.
      // WGSL's dpdy runs down the screen, GLSL's dFdy up: both y derivatives are negated so the cotangent frame turns
      // the same way as the GLSL's (unflipped, the stones were lit from the side away from the sun).
      const P = wpos.toVar(), px = dFdx(P), py = dFdy(P).negate();
      // The relief reads the normal map at the plain derivatives (the GLSL's own; the colour grain's carry the bias).
      const g0x = dux.div(Math.pow(2, bias)), g0y = duy.div(Math.pow(2, bias)).negate();
      const nmap = o => texture(relief.normal, duv.add(o)).grad(g0x, g0y);
      const texel = (breakOn ? mix(nmap(offA), nmap(offB), w) : nmap(vec2(0))).toVar();
      const nt = texel.rgb.mul(2).sub(1);
      const c = cross(px, py);
      const nRaw = c.div(max(length(c), 1e-9));
      const n0 = select(nRaw.y.lessThan(0), nRaw.negate(), nRaw).toVar();
      // Schuler's cotangent frame from the world position and the detail UV.
      const p2 = cross(py, n0), p1 = cross(n0, px);
      const t = p2.mul(g0x.x).add(p1.mul(g0y.x)), b = p2.mul(g0x.y).add(p1.mul(g0y.y));
      const inv = inverseSqrt(max(1e-12, max(dot(t, t), dot(b, b))));
      const nw = normalize(t.mul(inv).mul(nt.x).add(b.mul(inv).mul(nt.y)).add(n0.mul(max(nt.z, 0.05)))).toVar();
      const L = normalize(relief.sunDir ? vec3(relief.sunDir.x, relief.sunDir.y, relief.sunDir.z) : sunDirNode());
      let vis = lit ?? float(1);
      if (relief.shade) {
        // The baked shade under this point (255 open, under 100 shadow), inside its square.
        const suv = vec2(P.x, P.z.negate()).mul(relief.shadeInv);
        const inside = step(0, suv.x).mul(step(suv.x, 1)).mul(step(0, suv.y)).mul(step(suv.y, 1));
        vis = vis.mul(mix(float(1), smoothstep(0.3, 0.6, texture(relief.shade, suv).level(0).r), inside));
      }
      const share = float(relief.sunShare), sky = float(1).sub(share);
      const near = float(1).sub(smoothstep(relief.far * 0.5, relief.far, distance(cameraPosition, P))).mul(R.on);
      const lit0 = sky.add(share.mul(vis).mul(max(dot(n0, L), 0)));
      const litN = sky.mul(dot(nw, n0).mul(0.5).add(0.5)).add(share.mul(vis).mul(max(dot(nw, L), 0)));
      const gain = clamp(mix(float(1), clamp(litN.div(max(lit0, 0.05)), 0.5, 1.6), R.strength.mul(near)), 0.5, 1.6);
      const ao = mix(float(1), texel.a.mul(1.25), R.cavity.mul(near));
      out = out.mul(mix(float(1), gain.mul(ao), keep));
    }
    if (gfxOn) {
      // gfx-lab's terrain term: the combine with this shadow and shade over the one the tile was baked with.
      // The ground's smooth normal: the tiles' own vertex normals, the surface gfx-lab's central differences over the
      // heightfield give (a flat up one left a slope facing a low sun as dark as the flat: Battle of the Bulge's hills).
      out = out.mul(gfxLightRatio(wpos, normalize(normalWorld), lit));
    }
    return vec4(out, 1);
  })();
  return mat;
}

// The engine's combines in display space, shared by the two below.
function srgbHelpers() {
  const { linearSRGBTosRGB, sRGBToLinearSRGB } = THREE;
  return { toS: linearSRGBTosRGB, fromS: sRGBToLinearSRGB };
}

/** A lightmapped static: `2 * base * lightmap` in display space (ledger LM-4). */
const lightmappedShared = new Map();
/** One node material per distinct look, not one per source material: a level has
 *  thousands of statics but a few hundred looks, and every node material costs a
 *  node build and its own pipeline lookup (a stall of seconds when many arrive at once). */
const lookKey = (m, lightMap) => [m.map?.uuid ?? '', lightMap.uuid, m.side, m.alphaTest || 0, !!m.transparent,
  JSON.stringify(Object.entries(m.userData ?? {}).filter(([, v]) => typeof v !== 'object' && typeof v !== 'function'))].join('|');

export function createLightmappedNode(m, lightMap) {
  const key = lookKey(m, lightMap);
  const shared = lightmappedShared.get(key);
  if (shared) return shared;
  const mat = buildLightmappedNode(m, lightMap);
  lightmappedShared.set(key, mat);
  return mat;
}

function buildLightmappedNode(m, lightMap) {
  const { Fn, vec3, vec4, float, texture, attribute, min, positionWorld, MeshBasicNodeMaterial } = THREE;
  const { toS, fromS } = srgbHelpers();
  const mat = new MeshBasicNodeMaterial({ side: m.side, alphaTest: m.alphaTest || 0, transparent: m.transparent });
  mat.name = m.name;
  mat.colorNode = Fn(() => {
    const base = m.map ? texture(m.map) : vec4(1, 1, 1, 1);
    const lm = texture(lightMap, attribute('uv1', 'vec2')).rgb;
    // gfx-lab's fog-chunk term on top, as WebGL draws a lightmapped static.
    const gfx = SUN_SHADOW.on ? gfxLightRatio(positionWorld, faceNormalWorld()) : vec3(1);
    return vec4(fromS(min(vec3(1), toS(base.rgb).mul(lm.mul(2.0)))).mul(gfx), base.a);
  })();
  cutShadow(mat, m.map, m.alphaTest);
  return mat;
}

/** The fixed-function light on a vehicle or a bare static (bindDynamicShading):
 *  `2 * clamp01( floor + sun * diffuse * N.L )` times the texture, in display
 *  space, then the mesh's shade. Then, as the GLSL pass does them: the `envmap true`
 *  reflection (`env` the level's cube, envmap.js carries the engine's stage) and the
 *  level's highlight (`spec` [r, g, b, power], level-shading.js SPECULAR).
 *  `envOn` / `specStrength` are the live `{ value }` switches the GLSL programs read. */
// One graph per source material and light: bindDynamicShading gives every mesh its own material (its own shade), and
// three r169 builds a node material whose graph it has not seen in full, about 8 ms each. Kursk's 8,500 copies built
// as they came into view were the bot-match hitches (970 builds, 7.8 s in 10 s). Shared nodes give one cache key; what
// differs per mesh (the shade, the colour map) is read off the material drawn (`onObjectUpdate`).
const sharedGraphs = new Map();
// What each lit material carries for its draw (read by `onObjectUpdate`). r169's NodeMaterial.copy keeps none of it,
// not even `map`, so a clone (static-batch.js `mergedMaterial`) drew the shared graph's first texture and light.
const PER_MESH = ['map', 'bfShadeVec', 'bfTint', 'bfDiffuse', 'bfSpecColor', 'bfSpecPower', 'bfAtlasCopy', 'bfQuiet'];
// Made on first use: WebGL loads this module too, and its three has no MeshBasicNodeMaterial to extend.
let BfLitMaterial = null;
const litMaterialClass = () => BfLitMaterial ??= class extends THREE.MeshBasicNodeMaterial {
  copy(source) {
    super.copy(source);
    for (const k of PER_MESH) if (source[k] !== undefined) this[k] = source[k];
    return this;
  }
};
const WHITE = new THREE.Color(1, 1, 1), ONE3 = new THREE.Vector3(1, 1, 1), ZERO3 = new THREE.Vector3();
const UNSHADED = new THREE.Vector4(1, 1, 1, 0); // without a shade of its own: lit in full, never the last mesh's

export function createDynamicLitNode(m, opts) {
  const { floor, sun, dir, diffuse, shade, depthWrite, env = null, envOn = null, spec = null, specStrength = null, atlas = false } = opts;
  const {
    Fn, float, vec3, vec4, uniform, texture, cubeTexture, normalWorld, normalView, positionView, positionWorld, cameraPosition,
    faceDirection, max, min, dot, normalize, mix, smoothstep, clamp, pow, reflect, select, MeshBasicNodeMaterial,
  } = THREE;
  const { toS, fromS } = srgbHelpers();
  const mat = new (litMaterialClass())({
    side: m.side, alphaTest: m.alphaTest || 0, transparent: m.transparent, opacity: m.opacity, depthWrite,
  });
  mat.name = m.name;
  // Per mesh, read as each one draws: its colour map (a repaint after the bind, level-skin.js `wearSkin` and
  // soldier-skin.js, swaps it) and its shade. MeshBasicNodeMaterial's own map stays unused under a colorNode.
  mat.map = m.map || null;
  mat.bfShadeVec = shade;
  // Everything its object scope reads is above or the mesh's matrix: a still mesh skips it (three.webgpu.js patch #17).
  mat.bfQuiet = !opts.belt;
  // bot-merge.js's far man: the same light, drawn from his atlas.
  mat.bfAtlasCopy = map => createDynamicLitNode({ ...m, name: 'bot-merged', map, alphaTest: 0, transparent: false, opacity: 1, color: m.color }, { ...opts, atlas: true });
  mat.bfTint = m.color ? m.color.clone() : new THREE.Color(1, 1, 1);
  // Per material, read as each draws (`onObjectUpdate`): its tint, its diffuse, its highlight.
  mat.bfDiffuse = new THREE.Vector3(diffuse[0], diffuse[1], diffuse[2]);
  if (spec) { mat.bfSpecColor = new THREE.Vector3(spec[0], spec[1], spec[2]); mat.bfSpecPower = spec[3]; }
  const sig = [floor, sun, dir, env?.uuid ?? '', spec ? 1 : 0, atlas ? 1 : 0, opts.belt ? 1 : 0, m.map ? 1 : 0, m.map && m.alphaTest > 0 ? 1 : 0].join('|');
  // Every source with the same light shares one graph, whatever material it came from: keyed by the source object, each
  // new copy (a bot-merge atlas, a clone's material) built again, 25-50 ms a stall in play. An alpha-cut one too
  // (features/perf-2026-12-22): a man's belt, bag, pistol and grenades each built as he came into view.
  const shared = sharedGraphs.get(sig);
  if (shared) {
    mat.colorNode = shared.colorNode;
    if (shared.shadowNode) mat.shadowNode = shared.shadowNode;
    return mat;
  }
  // shortcut: a source with no map at the bind draws white even if a repaint gives its copies one; upgrade if a
  // level skin ever paints an unmapped material.
  const mapOf = node => node.onObjectUpdate(({ material }) => material.map ?? m.map);
  const tint = uniform(new THREE.Color(1, 1, 1)).onObjectUpdate(({ material }) => material.bfTint ?? WHITE);
  const shadeU = uniform(new THREE.Vector4(1, 1, 1, 0)).onObjectUpdate(({ material }) => material.bfShadeVec ?? UNSHADED);
  const live = obj => uniform(obj?.value ?? 1).setGroup(THREE.renderGroup).onRenderUpdate((_, self) => { self.value = obj?.value ?? 1; }); // once a render call (fog-tsl.js)
  const envOnU = env ? live(envOn) : null;
  const diffU = uniform(new THREE.Vector3(1, 1, 1)).onObjectUpdate(({ material }) => material.bfDiffuse ?? ONE3);
  const specU = spec ? {
    color: uniform(new THREE.Vector3()).onObjectUpdate(({ material }) => material.bfSpecColor ?? ZERO3),
    power: uniform(1).onObjectUpdate(({ material }, self) => { self.value = material.bfSpecPower ?? 1; }),
    strength: live(specStrength),
  } : null;
  mat.colorNode = Fn(() => {
    let base = m.map ? mapOf(texture(m.map)) : vec4(1, 1, 1, 1);
    if (opts.belt && m.map) {
      // Shared texture nodes may retain the first map's transform. Bind
      // each belt's own UV matrix, including the interpolated scroll.
      const matrix = uniform(new THREE.Matrix3()).onObjectUpdate(({ material }) => {
        const map = material.map;
        if (map.matrixAutoUpdate) map.updateMatrix();
        return map.matrix;
      });
      base = mapOf(texture(m.map, matrix.mul(vec3(THREE.uv(), 1)).xy));
    }
    if (atlas && m.map) {
      // bot-merge.js: the part's tile in the merged man's atlas (`bfAtlas` = offset, size), its UV wrapped into the
      // tile, the mip level from the unwrapped UV.
      const t = THREE.attribute('bfAtlas', 'vec4'), uv0 = THREE.uv();
      // `.grad` clones the node, so the per-mesh map goes on the clone.
      base = mapOf(texture(m.map, t.xy.add(THREE.fract(uv0).mul(t.zw))).grad(uv0.dFdx().mul(t.zw), uv0.dFdy().mul(t.zw)));
    }
    const n = normalize(normalWorld.mul(faceDirection)).toVar();
    const toSun = SUN_SHADOW.on ? sunDirNode() : vec3(...dir);
    const ndl = max(dot(n, toSun), 0);
    const sunLitF = SUN_SHADOW.on ? sunLit(positionWorld, n).toVar() : float(1);
    // gfx-lab's look (level-shading.js `bfSky`): the ambient shrinks to the shade where the sun
    // does not reach, in a cast shadow or on a face turned from it.
    const sky = SUN_SHADOW.on ? mix(float(SUN_SHADOW.shade), 1, sunLitF.mul(smoothstep(0, 0.15, ndl))) : float(1);
    const lit = min(vec3(1), vec3(...floor).mul(sky).add(vec3(...sun).mul(diffU).mul(ndl.mul(sunLitF)))).mul(2.0);
    let disp = min(vec3(1), toS(base.rgb.mul(tint)).mul(lit)).mul(shadeU.xyz);
    if (env) {
      // D3D's camera-space reflection vector, raw: three's cube node flips x, so it is flipped first to cancel that.
      const r = reflect(normalize(positionView), normalize(normalView.mul(faceDirection)));
      const cube = cubeTexture(env, vec3(r.x.negate(), r.y, r.z)).rgb;
      // BLENDCURRENTALPHA: the texel's alpha is matte, its absence a mirror; left out while the mesh is shaded (w).
      const mixed = min(vec3(1), mix(toS(cube), disp, clamp(base.a, 0, 1)));
      disp = select(envOnU.greaterThan(0.5).and(shadeU.w.lessThan(0.5)), mixed, disp);
    }
    let rgb = fromS(disp);
    if (specU) {
      // Blinn from the same sun, added after the texture stages (D3D's specular), gone in a shadow.
      const half = normalize(toSun.add(normalize(cameraPosition.sub(positionWorld))));
      const hi = pow(max(dot(n, half), 0), specU.power);
      rgb = rgb.add(fromS(clamp(specU.color.mul(hi).mul(specU.strength).mul(sunLitF).mul(shadeU.xyz), 0, 1)));
    }
    return vec4(rgb, base.a);
  })();
  cutShadow(mat, m.map, m.alphaTest, true);
  sharedGraphs.set(sig, { colorNode: mat.colorNode, shadowNode: mat.shadowNode ?? null });
  return mat;
}
