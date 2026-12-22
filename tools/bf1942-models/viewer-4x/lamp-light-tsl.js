// Electric lamps on WebGPU (features/gavutu-tanambogo/README.md, "Night lamps"): short spotlights that light the level and throw shadows, for the
// night maps whose bake hangs lamps (bake_gavutu.py --night). A lamp is a node the bake stamped `extras.lampLight`
// ({ range, cone, color, power, flicker, up }); every one points straight down from its bulb (`up`: a bare bulb's
// short unshadowed glow above it, metres). `?lamps=0` turns them off.
//
// Light: the `LAMPS.slots` lamps nearest the eye, in uniform arrays, added in the fog node beside the gunfire flashes
// (fog-tsl.js), so every fogged material takes them: the lit colour times 1 + light, as combat-light-tsl.js does.
//
// Shadows, static only: one atlas, a 256-texel tile a lamp, holding each caster's distance from the lamp over its range
// (a half float). A lamp's tile is drawn once, the first time it comes within reach once the level has settled, one
// tile a frame, from the level's statics and the terrain; men and vehicles cast none. A lamp lights nothing until its
// tile is drawn. Shadows of what moves were drawn every frame at first (2026-12-21): with bots, they and the redraws of
// every tile they set off took a slower machine from 50-60 FPS to 9, in lag spikes. The atlas is read with textureLoad (four
// taps, blended), which may sit in a branch; a comparison sampler may not.
import * as THREE from './vendor/three.module.js';
import { shadedLightNode, splitCasters } from './sun-shadow-tsl.js';

const Q = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
export const LAMPS = {
  on: Q.get('lamps') !== '0' && typeof THREE.uniform === 'function',
  slots: +Q.get('lampSlots') || 10,  // lit at once, the nearest in view (63 bots, GPU-bound: 44.4 FPS off, 40.1 with 6, 38.4 with 10; 2026-12-21)
  airGain: 0.7,              // how much of a lamp the air scatters toward the eye, against its light on a surface
  albedo: 0.6,               // the palest surface a lamp's light comes back off, linear
  air: 2,                    // of those, how many light the haze and the ground fog (each a lookup per march step)
  tile: 256, cols: 10,       // the atlas: cols x cols tiles (2560 square, 13 MB)
  settle: 15000,             // ms after the level appears before the first tile is drawn: what loads late is in it
  reach: 240,                // a lamp farther than this from the eye lights nothing (its bulb still glows); tiles are drawn this far out
  fade: 0.4,                 // seconds a lamp takes to come on or go off as it gains or loses a slot
  caveNear: 15,              // a cave lamp takes a slot only from within its range and this many metres
  near: 0.45,                // past the lamp's own shade and bulb (a reflector's rim is 0.3 m off its bulb), which would shadow all of it
  list: [],
  dirty: false,              // set to draw every tile again (a static moved by hand)
  stats: { lamps: 0, lit: 0, tiles: 0, tileMs: 0 },
};
const SIZE = LAMPS.tile * LAMPS.cols;
const MAX = LAMPS.cols * LAMPS.cols;

const makeAtlas = () => {
  const t = new THREE.RenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: true });
  t.texture.minFilter = t.texture.magFilter = THREE.NearestFilter;
  t.texture.generateMipmaps = false;
  return t;
};
const atlas = LAMPS.on ? makeAtlas() : null;
let cleared = false;
LAMPS.atlas = () => atlas;   // for a look at the tiles from the console

// Per slot: P (position, range), C (colour, power), S (tile index, tan of the half view, cos of the cone's edge).
const PV = Array.from({ length: LAMPS.slots }, () => new THREE.Vector4());
const CV = Array.from({ length: LAMPS.slots }, () => new THREE.Vector4());
const SV = Array.from({ length: LAMPS.slots }, () => new THREE.Vector4());
const COUNT = { n: 0 };

// The caster pass: distance from the lamp over its range, the nearest kept by the depth test.
const LAMP_AT = LAMPS.on ? THREE.uniform(new THREE.Vector4(0, 0, 0, 1)) : null;
const distMat = () => {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  m.colorNode = THREE.vec4(THREE.length(THREE.positionWorld.sub(LAMP_AT.xyz)).div(LAMP_AT.w), 0, 0, 1);
  m.fog = false;
  return m;
};
let staticMat = null;
const cam = new THREE.PerspectiveCamera(90, 1, LAMPS.near, 10);
cam.up.set(0, 0, -1);
cam.userData.treeSwap = false;          // the palms keep the eye's near/far swap (tree-foliage.js), as the water's camera does                     // the tile's right is +x, its up -z (the shader reads it so)
const empty = new THREE.Scene();
const DOWN = new THREE.Vector3();

// One vec4 uniform each, read once a render (combat-light-tsl.js's way): a uniformArray's buffer was never re-sent.
let slotNodes = null;
function slots() {
  if (slotNodes) return slotNodes;
  const { uniform, renderGroup } = THREE;
  const slot = (arr, k) => uniform(new THREE.Vector4()).setGroup(renderGroup).onRenderUpdate((_, u) => { u.value.copy(arr[k]); });
  return slotNodes = { U: PV.map((_, k) => [slot(PV, k), slot(CV, k), slot(SV, k)]),
    count: uniform(0).setGroup(renderGroup).onRenderUpdate(() => COUNT.n) };
}

/** 0..1, how much of a lamp reaches a point: `d` the point to the lamp, `s` the slot's S, `ref` the point's distance over
 *  the range (less any bias). Four texels of the lamp's tile, blended. */
function shadowAt(d, s, ref) {
  const { float, vec2, ivec2, clamp, textureLoad, floor, fract, mix, step } = THREE;
  const T = LAMPS.tile, cols = LAMPS.cols;
  const kk = float(0.5).div(d.y.mul(s.y));
  const f = vec2(float(0.5).sub(d.x.mul(kk)), float(0.5).sub(d.z.mul(kk))).mul(T).sub(0.5);
  const base = floor(f), w = fract(f);
  const tile = vec2(s.x.mod(cols), floor(s.x.div(cols))).mul(T);
  const tap = (ox, oy) => step(ref, textureLoad(atlas.texture, ivec2(clamp(base.add(vec2(ox, oy)), 0, T - 1).add(tile))).r);
  return mix(mix(tap(0, 0), tap(1, 0), w.x), mix(tap(0, 1), tap(1, 1), w.x), w.y);
}

/** vec3: the lamps' light scattered by the air at `p` (volume-fog-tsl.js's march, per step): the `LAMPS.air` nearest lamps,
 *  falling off and shadowed as on a surface, no facing; a cone of light under each lamp in the haze. */
export function lampAirAt(p, n = LAMPS.air, shadowed = true) {
  const { If, float, vec3, length, smoothstep } = THREE;
  if (!LAMPS.on) return vec3(0);
  const { U, count } = slots();
  const sum = vec3(0).toVar();
  U.slice(0, n).forEach(([q, c, s], k) => {
    const d = q.xyz.sub(p).toVar();
    const dist = length(d).toVar();
    If(count.greaterThan(k + 0.5).and(dist.lessThan(q.w)).and(d.y.greaterThan(0.05)), () => {
      const cone = smoothstep(s.z, s.z.add(0.18), d.y.div(dist));
      const fall = float(1).sub(dist.div(q.w)).pow(2);
      const lit = c.w.mul(fall).mul(cone);
      sum.addAssign(c.rgb.mul(shadowed ? lit.mul(shadowAt(d, s, dist.sub(0.05).div(q.w))) : lit));
    });
  });
  return sum;
}

/** vec3: the light a puff of smoke at `p` takes from every lamp, as the haze does (`lampAirAt`), times a smoke's
 *  albedo: the smoke shaders' own lighting (battle-smoke, blast-fx, blast-volume) never reached fog-tsl.js's lamps.
 *  Called once a puff (a vertex varying, or a uniform's point), never once a fragment of its overdraw. */
export function lampSmokeAt(p) {
  if (!LAMPS.on) return THREE.vec3(0);
  // Unshadowed: a puff is no surface to shadow, and a texture read in a vertex varying fails to build in three r169.
  return THREE.Fn(() => lampAirAt(p, LAMPS.slots, false).mul(LAMPS.albedo))();
}

/** The fog pass's lamp buffer for the frame being drawn (volume-fog-tsl.js `run` sets it, the scope's march too):
 *  rgb the lamps' light the air laid along each pixel's ray, a that light's luminance times its distance / 100 (the
 *  blur clamps at 64). Null with no lamp lit or the fog off. */
LAMPS.front = null;
let frontTex = null;

/** vec3, per fragment: the lamps' light the air between the eye `eye` and a puff's point `p` scatters toward the eye,
 *  read from the fog pass's own lamp buffer at this pixel. A puff is drawn after the fog pass, over the cones it laid
 *  to the wall behind, so a cloud hid a cone standing between it and the eye. Added to the puff's colour at its cover
 *  `a`, the frame keeps the light in front of the puff and `1 - a` of what is behind it. The pixel keeps the light's
 *  total and its mean distance, not where along the ray it lies, so the split is soft: a cone the puff stands inside
 *  goes half in front. A guess of a few points along the line, once a puff, missed or caught the narrow cones as the
 *  eye moved, and smoke flicked between dark and bright (2026-12-21). */
export function lampFrontPix(p, eye) {
  const { vec3, texture, screenUV, dot, max, clamp, length } = THREE;
  if (!LAMPS.on) return vec3(0);
  if (!frontTex) {
    const blank = new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
    blank.needsUpdate = true;
    frontTex = texture(blank).onRenderUpdate(() => LAMPS.front?.texture ?? blank);
  }
  const v = frontTex.uv(screenUV);
  const lum = dot(v.rgb, vec3(0.3, 0.59, 0.11));
  const mean = v.a.mul(100).div(max(lum, 1e-5));
  const w = clamp(mean.mul(0.2), 2, 8);
  return v.rgb.mul(clamp(length(p.sub(eye)).sub(mean).div(w).add(0.5), 0, 1));
}

/** The lamps' light at this fragment for fog-tsl.js: `add(out)` the light to add to a lit colour `out`. The fog node
 *  multiplies a colour already lit by the night, so over the night's shaded light a lamp lights a surface by its own
 *  colour (albedo x lamp: warm on a blue night, not the moonlit colour brightened); and never past what a pale surface
 *  (`LAMPS.albedo`) would give back, or a surface the moon already lights well (a grass card's tip) burnt white. */
export function lampLightNode() {
  const raw = lampSum();
  if (!raw) return null;
  const shaded = shadedLightNode();
  return { add: out => shaded ? THREE.min(out.mul(raw.div(shaded)), raw.mul(LAMPS.albedo)) : out.mul(raw) };
}

function lampSum() {
  if (!LAMPS.on) return null;
  const { Fn, If, float, vec2, vec3, ivec2, uniform, positionWorld, cameraPosition, cross,
    normalize, dot, max, clamp, length, select, textureLoad, floor, fract, mix, smoothstep, step, renderGroup } = THREE;
  const { U, count } = slots();
  const T = LAMPS.tile, cols = LAMPS.cols;
  return Fn(() => {
    const fp = positionWorld;
    const toEye = cameraPosition.sub(fp);
    // The face's normal from the position's derivatives, here where control flow is uniform (combat-light-tsl.js).
    const fc = cross(fp.dFdx(), fp.dFdy());
    const fl = length(fc);
    const n0 = select(fl.greaterThan(1e-10), fc.div(max(fl, 1e-10)), normalize(toEye));
    const n = select(dot(n0, toEye).lessThan(0), n0.negate(), n0).toVar();
    const sum = vec3(0).toVar();
    If(count.greaterThan(0.5), () => {
      U.forEach(([p, c, s], k) => {
        const d = p.xyz.sub(fp).toVar();         // fragment to lamp
        const dist = length(d).toVar();
        If(count.greaterThan(k + 0.5).and(dist.lessThan(p.w)).and(d.y.greaterThan(0.03)), () => {
          const cone = smoothstep(s.z, s.z.add(0.18), d.y.div(dist));
          const fall = float(1).sub(dist.div(p.w)).pow(2);
          const ndl = clamp(dot(n, d.div(dist)).mul(0.85).add(0.15), 0, 1);
          // The surface's distance, less a bias that grows with distance and with how glancing the light is.
          const lit = shadowAt(d, s, dist.sub(float(0.04).add(dist.mul(0.012)).div(max(dot(n, d.div(dist)), 0.25))).div(p.w));
          sum.addAssign(c.rgb.mul(c.w.mul(fall).mul(cone).mul(ndl).mul(lit)));
        });
        // A bare bulb's light up and round it (S.w m, unshadowed; the bake keeps it off thin rock): the ceiling it hangs from.
        If(count.greaterThan(k + 0.5).and(dist.lessThan(s.w)).and(d.y.lessThanEqual(0.03)), () => {
          const ndl = clamp(dot(n, d.div(dist)).mul(0.85).add(0.15), 0, 1);
          sum.addAssign(c.rgb.mul(c.w.mul(float(1).sub(dist.div(s.w)).pow(2)).mul(ndl)));
        });
      });
    });
    return sum;
  })();
}

/** Each `extras.lampLight` under `root` as a lamp: its bulb's world position and its numbers; its glow parts lit. */
function collect(root) {
  const out = [];
  const glow = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(5.0, 3.1, 1.2) });   // past 1: the bloom takes it
  glow.fog = true;
  root.updateMatrixWorld(true);
  root.traverse(o => {
    const spec = o.userData?.lampLight;
    if (spec) {
      const at = o.getWorldPosition(new THREE.Vector3());
      const cone = (spec.cone ?? 60) * Math.PI / 180;
      out.push({ at, up: spec.up ?? 0, range: spec.range ?? 12, cosCone: Math.cos(cone), tan: Math.tan(Math.min(cone + 0.12, 1.45)),
        color: spec.color ?? [1, 0.72, 0.42], power: spec.power ?? 3, flicker: spec.flicker ?? 0, phase: out.length * 1.7 });
    }
    if (o.isMesh && /lamp_glow/.test([o.material].flat()[0]?.name ?? '')) { o.material = glow; o.castShadow = false; }
  });
  if (out.length > MAX) console.warn(`lamps: ${out.length} lamps, the atlas holds ${MAX}; the rest light nothing`);
  out.length = Math.min(out.length, MAX);
  out.forEach((l, k) => { l.tile = k; });
  return out;
}

function aim(l) {
  cam.position.copy(l.at);
  cam.far = l.range;
  cam.fov = 2 * Math.atan(l.tan) * 180 / Math.PI;
  cam.updateProjectionMatrix();
  cam.lookAt(DOWN.copy(l.at).setY(l.at.y - 1));
  cam.updateMatrixWorld(true);
  LAMP_AT.value.set(l.at.x, l.at.y, l.at.z, l.range);
}
const viewport = (rt, l) => rt.viewport.set((l.tile % LAMPS.cols) * LAMPS.tile, Math.floor(l.tile / LAMPS.cols) * LAMPS.tile, LAMPS.tile, LAMPS.tile);

/** What moves, kept out of the tiles: the sun's moving casters (sun-shadow-tsl.js) and every vehicle under the spawners. */
function movers(scene, root) {
  const { dyn } = splitCasters(scene);
  for (const k of root.children) if (k.userData?.kind === 'spawners') dyn.push(...k.children);
  return dyn;
}
let levelRoot = null, builtAt = 0, lastAt = 0;
const _pv = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _sphere = new THREE.Sphere();
const eye = new THREE.Vector3();
const _c = new THREE.Color();

/** Clears the whole atlas (a clear wipes all of it: only before the first tile). Done on the first frame, before any
 *  material reads the atlas: first read as a plain texture, the GPU texture was made again when the first tile drew into
 *  it, and every material kept the destroyed one, so WebGPU dropped each submit that read it, a blank level for a frame
 *  (2026-12-21, after the shadows went static and the first tile came 15 s in). */
function clearAtlas(renderer) {
  const prevRT = renderer.getRenderTarget(), autoClear = renderer.autoClear, clearAlpha = renderer.getClearAlpha();
  renderer.getClearColor(_c);
  try {
    renderer.setClearColor(0xffffff, 1);
    renderer.setRenderTarget(atlas);
    atlas.viewport.set(0, 0, SIZE, SIZE);
    renderer.autoClear = true;
    renderer.render(empty, cam);
    cleared = true;
  } finally {
    renderer.setRenderTarget(prevRT);
    renderer.autoClear = autoClear;
    renderer.setClearColor(_c, clearAlpha);
  }
}

/** Once a frame before the world draws (map.html, after the sun's shadow). */
export function updateLamps(renderer, scene, camera) {
  if (!LAMPS.on) return;
  if (!cleared) clearAtlas(renderer);
  const root = scene.children.find(c => c.isGroup && c.children.some(k => k.userData?.kind === 'spawners')) ?? null;
  if (root !== levelRoot) {
    levelRoot = root;
    LAMPS.list = root ? collect(root) : [];
    LAMPS.stats.lamps = LAMPS.list.length;
    builtAt = performance.now();
  }
  const lamps = LAMPS.list;
  COUNT.n = 0;
  if (!lamps.length) return;
  const now = performance.now();
  if (now - builtAt < LAMPS.settle) return;
  if (LAMPS.dirty) { for (const l of lamps) l.drawn = false; LAMPS.dirty = false; cleared = false; }
  camera.getWorldPosition(eye);
  const dt = Math.min(0.1, (now - (lastAt || now)) / 1000);
  lastAt = now;
  const R2 = LAMPS.reach * LAMPS.reach;
  const inReach = lamps.map(l => [l, l.at.distanceToSquared(eye)]).filter(([, d]) => d < R2)
    .sort((a, b) => a[1] - b[1]);
  const todo = inReach.find(([l]) => !l.drawn);
  if (todo) drawTile(renderer, scene, camera, todo[0]);
  // Who gets a slot: a drawn lamp whose light reaches into the view, and a cave lamp only from close by (underground,
  // nothing outside sees it). Those past the cut (the first one left out, or the reach) fade out over the last quarter of
  // it, so the 6th and the 7th trade places dark; each lamp's weight eases to that over FADE s, so turning the view
  // fades too.
  _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  _frustum.setFromProjectionMatrix(_pv);
  const want = [];
  for (const [l, d2] of inReach) {
    if (!l.drawn) continue;
    if (l.flicker && d2 > (l.range + LAMPS.caveNear) ** 2) continue;
    _sphere.center.copy(l.at); _sphere.radius = l.range;
    if (!_frustum.intersectsSphere(_sphere)) continue;
    want.push([l, Math.sqrt(d2)]);
  }
  const cut = want.length > LAMPS.slots ? want[LAMPS.slots][1] : LAMPS.reach;
  const step = dt / LAMPS.fade;
  for (const l of lamps) l.goal = 0;
  want.slice(0, LAMPS.slots).forEach(([l, d]) => { l.goal = Math.min(1, Math.max(0, (cut - d) / (0.25 * cut))); });
  const live = [];
  for (const [l] of inReach) {
    l.w = (l.w ?? 0) + Math.max(-step, Math.min(step, l.goal - (l.w ?? 0)));
    if (l.w > 0.003) live.push(l);
  }
  for (const l of lamps) if (l.w && !live.includes(l) && l.goal === 0) l.w = 0;   // out of reach: off
  // The brightest first (the fog's cones take the first `air`), the faintest left out when more are fading than fit.
  const near = live.sort((a, b) => b.w - a.w || a.at.distanceToSquared(eye) - b.at.distanceToSquared(eye)).slice(0, LAMPS.slots);
  near.forEach((l, k) => {
    // A generator's lamps waver a little (a cave's dynamo); the rest burn steady.
    const wob = l.flicker ? 1 - l.flicker * (0.5 + 0.5 * Math.sin(now * 0.013 + l.phase) * Math.sin(now * 0.0071 + l.phase * 2.3)) : 1;
    PV[k].set(l.at.x, l.at.y, l.at.z, l.range);
    CV[k].set(l.color[0], l.color[1], l.color[2], l.power * wob * l.w);
    SV[k].set(l.tile, l.tan, l.cosCone, l.up);
  });
  COUNT.n = near.length;
  LAMPS.stats.lit = near.length;
}

/** One lamp's tile, from the statics: the nearest lamp in reach not drawn yet, one a frame (2-6 ms each on this machine). */
function drawTile(renderer, scene, camera, l) {
  const t0 = performance.now();
  const prevRT = renderer.getRenderTarget(), prevOverride = scene.overrideMaterial, prevFog = scene.fogNode, prevBg = scene.background;
  const autoClear = renderer.autoClear, clearAlpha = renderer.getClearAlpha();
  renderer.getClearColor(_c);
  staticMat ??= distMat();
  scene.background = null;
  renderer.setClearColor(0xffffff, 1);
  const shown = [];
  const walk = scene.matrixWorldAutoUpdate;
  try {
    renderer.setRenderTarget(atlas);
    if (!cleared) clearAtlas(renderer);
    if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
    for (const o of movers(scene, levelRoot)) if (o.visible) { o.visible = false; shown.push(o); }
    scene.matrixWorldAutoUpdate = false;
    scene.overrideMaterial = staticMat;
    renderer.autoClear = false;
    aim(l); viewport(atlas, l);
    cam.layers.mask = camera.layers.mask | (1 << 27); cam.bfCastersOnly = true;
    // Drawn once and kept: nothing may be left out of it (three.webgpu.js patch #27).
    const fast = globalThis.__bfFastDraw, aside = fast?.async;
    if (fast) fast.async = false;
    try { renderer.render(scene, cam); } finally { if (fast) fast.async = aside; }
    l.drawn = true;
    LAMPS.stats.tiles++;
    LAMPS.stats.tileMs = Math.max(LAMPS.stats.tileMs, Math.round(performance.now() - t0));
  } finally {
    for (const o of shown) o.visible = true;
    scene.matrixWorldAutoUpdate = walk;
    renderer.setRenderTarget(prevRT);
    renderer.autoClear = autoClear;
    renderer.setClearColor(_c, clearAlpha);
    scene.overrideMaterial = prevOverride; scene.fogNode = prevFog; scene.background = prevBg;
  }
}
