// The hills' long shadow on WebGPU (features/webgpu-renderer): gfx-lab.js `createTerrainShadow` and `gfxTerrainLit` as
// TSL. Once per level and sun, every texel of a GFX.terrain.res square over the heightfield marches toward the sun and
// keeps the highest the ground rises over its ray: r the height a point must stand above to see the sun, a the ground's
// own. `terrainLit(p)` reads it, so the sun's map (`sunLit`) takes the hills past its own radius too.
// The march is 220 steps, a JS constant (the GPU-hang rule); the heights are read with textureLoad (a float32 texture).
import * as THREE from './vendor/three.module.js';
import { GFX } from './gfx-lab.js';

const ON = typeof THREE.uniform === 'function' && GFX.terrain.on;
// `?gfxterrainhold=1`: built on demand only (`traceMaterial`), never drawn; for reading the march's WGSL first.
const HOLD = typeof location !== 'undefined' && new URLSearchParams(location.search).get('gfxterrainhold') === '1';
const STEPS = 220;
// x on, y the square's world size (m), z the soft band (m), w open sea past the square (an island level).
// One value for the whole pass: in three's shared render group, written once a render call. In the object group (the
// default) every object drawn kept a copy, rewritten on every draw as the value moved (1300 buffer writes a frame).
const INFO = ON ? THREE.uniform(new THREE.Vector4(0, 2048, GFX.terrain.soft, 0)).setGroup(THREE.renderGroup) : null;
// With its depth buffer: r169 attaches one anyway and, told there is none, leaves its load op unset (an invalid pass,
// as gpu-post.js's motion blur target).
const rt = ON ? new THREE.RenderTarget(GFX.terrain.res, GFX.terrain.res, {
  type: THREE.HalfFloatType,
  minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
}) : null;
if (rt) rt.texture.wrapS = rt.texture.wrapT = THREE.RepeatWrapping;
const MAP = rt ? THREE.texture(rt.texture) : null;

/** Float 1 (lit) .. 0 (behind a hill) at a world position node (gfx-lab.js `gfxTerrainLit`). */
export function terrainLit(wp) {
  const { float, vec2, smoothstep, step, mix } = THREE;
  if (!MAP) return float(1);
  const tuv = vec2(wp.x, wp.z.negate()).div(INFO.y);
  const line = MAP.uv(tuv).r;
  const lit = smoothstep(INFO.z.negate(), INFO.z, wp.y.sub(line));
  // Past an island's square: open sea, no hill.
  const outside = INFO.w.mul(float(1).sub(step(0, tuv.x).mul(step(tuv.x, 1)).mul(step(0, tuv.y)).mul(step(tuv.y, 1))));
  return mix(float(1), lit, INFO.x.mul(float(1).sub(outside)));
}

/** gfx-lab.js `gfxGroundNormal`: a point on the ground takes the ground's smooth normal for its sun term, anything
 *  standing above it keeps `n`. */
export function groundNormal(wp, n) {
  const { float, vec2, vec3, smoothstep, step, mix, abs, sqrt, max, normalize } = THREE;
  if (!MAP) return n;
  const tuv = vec2(wp.x, wp.z.negate()).div(INFO.y);
  const t = MAP.uv(tuv);
  const outside = INFO.w.mul(float(1).sub(step(0, tuv.x).mul(step(tuv.x, 1)).mul(step(0, tuv.y)).mul(step(tuv.y, 1))));
  const onGround = float(1).sub(smoothstep(0.6, 1.8, abs(wp.y.sub(t.a)))).mul(INFO.x).mul(float(1).sub(outside));
  const sn = vec3(t.g, sqrt(max(0, float(1).sub(t.g.mul(t.g)).sub(t.b.mul(t.b)))), t.b);
  return normalize(mix(n, sn, onGround));
}

let heights = null, quad = null, field = null, tracedAt = -Infinity;
const sunU = ON ? THREE.uniform(new THREE.Vector3(0, 1, 0)).setGroup(THREE.renderGroup) : null;
const dimU = ON ? THREE.uniform(1).setGroup(THREE.renderGroup) : null, spacingU = ON ? THREE.uniform(1).setGroup(THREE.renderGroup) : null, hmaxU = ON ? THREE.uniform(0).setGroup(THREE.renderGroup) : null;
const last = new THREE.Vector3();
const loads = [];
// The trace in strips of rows, one a frame: the whole square in one draw is up to 1024 x 1024 x 220 x 8 reads, long
// enough for a GPU watchdog. -1 when no trace is under way.
const STRIPS = 16;
let strip = -1;

function buildTrace() {
  const { Fn, Loop, If, Break, float, vec2, vec4, ivec2, floor, max, mix, textureLoad, uv, NodeMaterial, QuadMesh } = THREE;
  // A lattice point, wrapped as GLSL's mod (always positive). Each read is its own node: all of them are handed a new
  // level's lattice (`loads`).
  const hAt = ij => {
    const w = ij.sub(dimU.mul(floor(ij.div(dimU))));
    const n = textureLoad(heights, ivec2(w));
    loads.push(n);
    return n.r;
  };
  // Bilinear over the lattice at a world (x, z), as `Heightfield.height`.
  const H = xz => {
    const u = vec2(xz.x, xz.y.negate()).div(spacingU);
    const i = floor(u), f = u.sub(i);
    return mix(mix(hAt(i), hAt(i.add(vec2(1, 0))), f.x), mix(hAt(i.add(vec2(0, 1))), hAt(i.add(vec2(1, 1))), f.x), f.y);
  };
  const mat = new NodeMaterial();
  mat.fragmentNode = Fn(() => {
    const world = dimU.mul(spacingU);
    const xz = vec2(uv().x.mul(world), uv().y.mul(world).negate()).toVar();
    const h0 = H(xz).toVar();
    const horiz = max(THREE.length(sunU.xz), 1e-4);
    const d = sunU.xz.div(horiz).toVar(), rise = sunU.y.div(horiz).toVar();
    const lift = float(-50).toVar(), t = spacingU.mul(0.5).toVar();
    Loop(STEPS, () => {
      const ray = h0.add(t.mul(rise));
      If(ray.greaterThan(hmaxU.add(1)), () => { Break(); });
      lift.assign(max(lift, H(xz.add(d.mul(t))).sub(ray)));
      t.addAssign(max(spacingU.mul(0.5), t.mul(0.03)));
    });
    // The ground's smooth normal (x, z) by central differences, as gfx-lab's (`groundNormal` reads it).
    const e = spacingU;
    const dx = H(xz.add(vec2(e, 0))).sub(H(xz.sub(vec2(e, 0)))).div(e.mul(2));
    const dz = H(xz.add(vec2(0, e))).sub(H(xz.sub(vec2(0, e)))).div(e.mul(2));
    const nrm = THREE.normalize(THREE.vec3(dx.negate(), 1, dz.negate()));
    return vec4(h0.add(lift), nrm.x, nrm.z, h0);
  })();
  quad = new QuadMesh(mat);
}

/** Per frame: `hf` the level's heightfield, `toSun` the unit vector toward the sun. Traces again when either changes
 *  (at most every GFX.terrain.every ms); the sun below the horizon leaves the hills unshadowed. */
export function updateTerrainShadow(renderer, hf, toSun) {
  if (!ON || HOLD || !hf?.heights || !toSun) return;
  if (hf !== field) {
    field = hf;
    const n = hf.dim + 1;
    const data = new Float32Array(n * n);
    let hmax = -Infinity, hmin = Infinity;
    for (let i = 0; i < data.length; i++) { const h = hf.heights[i]; if (Number.isFinite(h)) { hmax = Math.max(hmax, h); hmin = Math.min(hmin, h); } }
    for (let i = 0; i < data.length; i++) { const h = hf.heights[i]; data[i] = Number.isFinite(h) ? h : hmin; }
    const old = heights;
    heights = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.FloatType);
    heights.minFilter = heights.magFilter = THREE.NearestFilter;
    heights.needsUpdate = true;
    if (!quad) buildTrace();
    for (const n of loads) n.value = heights;
    old?.dispose();
    dimU.value = hf.dim; spacingU.value = hf.spacing; hmaxU.value = hmax;
    INFO.value.y = hf.dim * hf.spacing;
    INFO.value.w = hf.clampOutside ? 1 : 0;
    tracedAt = -Infinity;
    last.set(0, 0, 0);
    // The last level's lines are not this one's: unshadowed until its own trace is done.
    INFO.value.x = 0;
    strip = -1;
  }
  INFO.value.z = GFX.terrain.soft;
  const now = performance.now();
  if (strip < 0 && last.distanceToSquared(toSun) >= 1e-8 && now - tracedAt >= GFX.terrain.every) {
    last.copy(toSun);
    tracedAt = now;
    if (toSun.y <= 0 || Math.hypot(toSun.x, toSun.z) < 1e-4) { INFO.value.x = 0; return; }
    sunU.value.copy(toSun);
    strip = 0;
  }
  if (strip < 0) return;
  const rows = Math.ceil(rt.height / STRIPS);
  const prev = renderer.getRenderTarget(), autoClear = renderer.autoClear, scissorTest = renderer.getScissorTest();
  rt.scissor.set(0, strip * rows, rt.width, Math.min(rows, rt.height - strip * rows));
  renderer.autoClear = false; // a pass that cleared would wipe the strips before it
  renderer.setScissorTest(true);
  renderer.setRenderTarget(rt);
  try { quad.render(renderer); } finally {
    renderer.setRenderTarget(prev); renderer.autoClear = autoClear; renderer.setScissorTest(scissorTest);
    rt.scissor.set(0, 0, rt.width, rt.height);
  }
  if (++strip >= STRIPS) { strip = -1; INFO.value.x = 1; }
}

/** Debug: the march's material, built over a small lattice and never drawn (`?gfxterrainhold=1`). */
export function traceMaterial() {
  if (!ON) return null;
  if (!heights) { heights = new THREE.DataTexture(new Float32Array(4), 2, 2, THREE.RedFormat, THREE.FloatType); heights.needsUpdate = true; }
  if (!quad) buildTrace();
  return quad.material;
}
/** Debug: the traced square and its switches. */
export const TERRAIN_SHADOW = { get rt() { return rt; }, get info() { return INFO?.value ?? null; } };
