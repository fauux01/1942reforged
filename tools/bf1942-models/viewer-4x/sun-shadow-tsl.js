// The sun's shadow on WebGPU (features/webgpu-renderer), on by default under WebGPU, `?gpushadow=0` turns it off. Three's own
// shadow map is only drawn for lit materials, and ours are basic ones with a custom colour node, so this draws its own,
// to gfx-lab.js's specification (WebGL's sun map): the same quality table (map size, taps, softness; `?gfxquality=` and
// the browser's kept pick), the level row's shadow radius, the square pushed ahead of the look and snapped to its texels,
// the normal offset and slope bias, the Poisson taps and the faded edge, and the same redraw rule. The map is a depth
// texture read through a comparison sampler with linear filtering, so each tap is the hardware's blend of the four
// texels around it: WebGL's "smooth" tap (four reads and a mix in the shader) in one read.
import * as THREE from './vendor/three.module.js';
import { casts, GFX, startQuality, VM_EYE_SHIFT } from './gfx-lab.js';
import { terrainLit, groundNormal } from './terrain-shadow-tsl.js';
import { spawnHoldOf } from './spawned-craft.js';

const Q = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('gpushadow');
export const SUN_SHADOW = { on: Q !== '0' && typeof THREE.uniform === 'function', rt: null, radius: GFX.radius, shade: 0.55, size: 4096, far: 2 * GFX.depth };
const QUAL = GFX.qualities[startQuality()] ?? GFX.qualities.medium;
const MAP_FORCED = typeof location === 'undefined' ? 0 : Number(new URLSearchParams(location.search).get('gfxmap')) || 0;
SUN_SHADOW.size = MAP_FORCED || QUAL.size;
SUN_SHADOW.taps = QUAL.taps; SUN_SHADOW.softness = QUAL.softness;

const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, SUN_SHADOW.far);
// The map, made now: the node's `.uv()` and `.compare()` clone it with the texture it holds, so it cannot be swapped in
// later. 8192 is the least any WebGPU device must allow. Depth only in effect: the colour attachment three insists on
// is one byte a texel.
const makeMap = () => {
  const n = SUN_SHADOW.size = Math.min(SUN_SHADOW.size, 8192);
  const t = new THREE.RenderTarget(n, n, { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: true });
  t.depthTexture = new THREE.DepthTexture(n, n);
  t.depthTexture.type = THREE.FloatType;
  t.depthTexture.compareFunction = THREE.LessEqualCompare;
  t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.LinearFilter;
  return t;
};
const rt = SUN_SHADOW.on ? makeMap() : null;
// The static cache (`?gpushadowcache=0` off): the level's frozen statics drawn into a map of their own only when the
// light's square moves a coarse step, the radius changes, what is frozen changes, or every `staticMaxAge` ms; each redraw
// of `rt` copies it and draws only what moves (the men, the vehicles, effects) on top. With 63 bots on Berlin the statics
// were half the pass's 3.2 ms, every other frame.
const CACHE = SUN_SHADOW.on && (typeof location === 'undefined' || new URLSearchParams(location.search).get('gpushadowcache') !== '0');
let rtStatic = null; // made on first use: `cache.on` is switched at run time too (bench.js A/B)
SUN_SHADOW.cache = { on: !!CACHE, staticDraws: 0, dynamicDraws: 0, staticMaxAge: 2000, snapTexels: 64 };
const MAP = rt ? THREE.texture(rt.depthTexture) : null;
SUN_SHADOW.rt = rt; SUN_SHADOW.cam = cam;
/** The unit vector toward the sun as a node (the one the shadow is cast along), for lighting. */
export const sunDirNode = () => U.s;
// The light camera as plain vec3 uniforms (origin, right, up, forward): a Matrix4 uniform did not follow the
// per-frame copy here (features/webgpu-renderer), vec3 ones do.
// One value for the whole pass: in three's shared render group, written once a render call. In the object group (the
// default) every object drawn kept a copy, rewritten on every draw as the value moved (1300 buffer writes a frame).
const EYE = SUN_SHADOW.on ? THREE.uniform(VM_EYE_SHIFT) : null;
const U = SUN_SHADOW.on ? Object.fromEntries(['o', 'r', 'u', 'f', 's'].map(k => [k, THREE.uniform(new THREE.Vector3()).setGroup(THREE.renderGroup)])) : null;
// x the map's width (m), y one texel (m).
const SPAN = SUN_SHADOW.on ? THREE.uniform(new THREE.Vector2(240, 240 / 4096)).setGroup(THREE.renderGroup) : null;
const _m = new THREE.Matrix4();
let depthMat = null, frame = 0;
// What casts: gfx-lab's rule (`casts`, the same solid surfaces WebGL's sun map takes; no sprites, smoke or effects) plus
// the terrain (WebGL traces its own terrain map, WebGPU does not). The sun's camera takes what the eye's layers show plus
// gfx-lab's SHADOW_ONLY_LAYER (27: static-batch.js's shadow merges, bodies that only cast), and of that only what has
// `castShadow` (three.webgpu.js patch #18). A layer of its own for the casters (26) was vehicle-detail.js's merge layer,
// and a caster's mask that was no longer 1 kept every parked hull from merging: 150 draws a frame on Wake.
const castSeen = new WeakMap();
// Local mod (features/drawing-thread): the second and later looks over the whole scene (35,000 nodes, 7 ms once a second)
// spread over the frames, `FLAG_STEP` nodes each; the stack holds what is left of this look.
const flagStack = [], FLAG_STEP = 1500;
let flagTurns = 0;
function flagSome(scene) {
  if (!flagStack.length) flagStack.push(scene);
  for (let n = 0; n < FLAG_STEP && flagStack.length; n++) {
    const obj = flagStack.pop();
    if (obj.isMesh) flagCaster(obj);
    for (const child of obj.children) flagStack.push(child);
  }
}
const isTerrain = obj => { for (let n = obj; n; n = n.parent) if (n.userData?.kind === 'terrain' || /^terrainEdge/.test(n.name || '')) return true; return false; };
function flagCasters(scene) { scene.traverse(obj => { if (obj.isMesh) flagCaster(obj); }); }
function flagCaster(obj) {
  // As gfx-lab.js's: the rule sets `castShadow` once a material, and what turns it off later is kept (static-batch.js
  // merging a mesh into its cell's shadow merge, bot-visuals.js's near bodies, gore.js). A verdict of its own here
  // drew every merged static a second time, about 180 of 390 draws a redraw on Berlin.
  if (castSeen.get(obj) === obj.material) return;
  castSeen.set(obj, obj.material);
  obj.castShadow = isTerrain(obj) || casts(obj);
  if (obj.castShadow) for (const m of [obj.material].flat()) if (m) m.shadowSide = THREE.DoubleSide; // a one-plane roof casts too
}
/** The sun's map's value at a point: 1 - its distance along the sun / far, so the clear (0) is nothing there. */
export const depthColour = () => THREE.vec4(THREE.float(1).sub(THREE.positionView.z.negate().div(SUN_SHADOW.far)), 0, 0, 1);
/** An alpha-cut caster (branch cards, wheel spokes) casts its cut-out, not its whole card: the override material keeps
 *  none of a material's alpha, and the renderer puts a material's `shadowNode` in the override's place. */
export function cutShadow(mat, map, alphaTest, perMesh = false) {
  if (!SUN_SHADOW.on || !map || !(alphaTest > 0)) return;
  const { Fn, If, Discard, texture } = THREE;
  // `perMesh`: one graph for many materials, each caster's own map read as it draws (the pass's material is the override).
  const cut = perMesh ? texture(map).onObjectUpdate(({ object }) => object?.material?.map ?? map) : texture(map);
  // The threshold too: baked in, every other one was a shader of its own, built as an ammo belt first came into view.
  const at = perMesh ? THREE.uniform(alphaTest).onObjectUpdate(({ object }, self) => { self.value = object?.material?.alphaTest || alphaTest; }) : alphaTest;
  mat.shadowNode = Fn(() => { If(cut.a.lessThan(at), () => { Discard(); }); return depthColour(); })();
}

function lightCoords(worldPos) {
  const { float, vec2, dot, sub } = THREE;
  const d = sub(worldPos, U.o);
  const k = float(1).div(SPAN.x);
  // Render-target rows run top-down: v 0 is the light's top.
  return { uv: vec2(dot(d, U.r).mul(k).add(0.5), float(1).sub(dot(d, U.u).mul(k).add(0.5))), dist: dot(d, U.f), view: d };
}

// gfx-lab.js `gfxDisc`: 9 taps (the centre and eight about it) or 16 (Poisson), inside a unit disc.
const DISC9 = [[0, 0], [-0.94, -0.34], [0.95, -0.29], [-0.09, -0.93], [0.34, 0.29], [-0.82, 0.54], [0.54, 0.84], [-0.26, 0.97], [0.40, 0.10]];
const DISC16 = [[-0.94, -0.40], [0.75, -0.62], [-0.09, -0.93], [0.34, 0.29], [-0.82, 0.54], [0.54, 0.84], [-0.26, 0.97], [0.79, 0.19],
  [-0.38, -0.29], [0.44, -0.30], [-0.50, 0.04], [0.03, -0.42], [-0.06, 0.48], [0.97, 0.21], [-0.97, -0.01], [0.06, 0.02]];

/** Float 1 (lit) .. 0 (in shadow) for a world position node; `n` the surface's world normal (gfx-lab.js `gfxMapLit`):
 *  the point pushed off its face by texels and the bias grown with the slope, against the surface shadowing itself. */
export function sunLit(worldPos, n = THREE.vec3(0, 1, 0)) {
  const { float, vec2, clamp, dot, sqrt, min, max, mix, smoothstep, step } = THREE;
  if (!MAP) return float(1);
  worldPos = worldPos.add(EYE);
  const cosT = clamp(dot(n, U.s), 0, 1);
  const sinT = sqrt(float(1).sub(cosT.mul(cosT)));
  const tanT = min(sinT.div(max(cosT, 0.08)), 10);
  const tw = SPAN.y;
  const { uv, dist } = lightCoords(worldPos.add(n.mul(tw.mul(GFX.offsetTexels).mul(sinT.add(0.5)))));
  const biasM = tw.mul(tanT).mul(GFX.slopeTexels * (1 + SUN_SHADOW.softness)).add(GFX.bias);
  // The depth texture holds (distance - near) / (far - near) along the light (0..1, an orthographic camera).
  const z = dist.sub(biasM).sub(cam.near).div(SUN_SHADOW.far - cam.near);
  const disc = SUN_SHADOW.taps > 9 ? DISC16 : DISC9;
  const spread = float(SUN_SHADOW.softness / SUN_SHADOW.size);
  let lit = float(0);
  // `.uv()` first: three's clone() keeps no compare, so `.compare()` must come last.
  for (const [x, y] of disc) lit = lit.add(MAP.uv(uv.add(vec2(x, y).mul(spread))).compare(z));
  lit = lit.div(disc.length);
  // Toward the map's edge the shadow fades, so its end is no line; past it, lit.
  const e = min(uv, float(1).sub(uv));
  // Past the map's far end along the sun, lit too: every compare there failed, and from high up (a plane, a menu's sky
  // camera) the ground under the square's prism lay past it, a dark wedge over the sea (the owner, 2026-12-19).
  const inDepth = step(z, 1);
  // And the hills' long shadow past the map (gfx-lab.js `gfxSunLit`: the map's times the traced terrain's).
  return mix(float(1), lit, smoothstep(0, GFX.edgeFade, min(e.x, e.y)).mul(inDepth)).mul(terrainLit(worldPos));
}

/** The sun's map at a point of air (post-fx.js GFX_VOL `volSunMap`): 1 lit, 0 behind a caster, 1 off the map. One
 *  compare read, which the hardware blends over the four texels around it (WebGL's is one hard texel). */
export function sunMapAt(p) {
  const { float, step, mix } = THREE;
  if (!MAP) return float(1);
  const { uv, dist } = lightCoords(p);
  const z = dist.sub(cam.near).div(SUN_SHADOW.far - cam.near).sub(0.0008);
  const inside = step(0, uv.x).mul(step(uv.x, 1)).mul(step(0, uv.y)).mul(step(uv.y, 1)).mul(step(0, z)).mul(step(z, 1));
  return mix(float(1), MAP.uv(uv).compare(z), inside);
}

/** gfx-lab's light (gfx-lab.js FLOOR, SUNCOL, FLOORT, SUNT, SHADE): the level's own combine (amb + global ambient,
 *  diffuse) and the tuned one (times the level row's tints and powers), set per level by `setGfxLight`. */
const G = SUN_SHADOW.on ? { floor: THREE.uniform(new THREE.Vector3(0.4, 0.4, 0.4)), sun: THREE.uniform(new THREE.Vector3(0.6, 0.6, 0.6)),
  floorT: THREE.uniform(new THREE.Vector3(0.4, 0.4, 0.4)), sunT: THREE.uniform(new THREE.Vector3(0.6, 0.6, 0.6)), shade: THREE.uniform(0.55) } : null;
if (G) for (const n of Object.values(G)) n.setGroup(THREE.renderGroup);
/** The light a surface in shadow keeps (the tuned ambient times the shade), linear, as a node; null without the shadow.
 *  The night lamps (lamp-light-tsl.js) divide by it: the fog node multiplies a colour already lit by it. */
export const shadedLightNode = () => G ? THREE.pow(THREE.max(G.floorT.mul(G.shade), THREE.vec3(0.15)), THREE.vec3(2.2)) : null;
/** `lighting` the level's scene.json lighting, `row` its gfx-lab row. Returns the tuned `{ floorT, sunT, shade }` as arrays. */
export function setGfxLight(lighting = {}, row = null) {
  const amb = lighting.ambient || [0.2, 0.2, 0.2], glob = lighting.globalAmbient || [0.2, 0.2, 0.2], diff = lighting.diffuse || [0.5, 0.5, 0.5];
  const floor = [0, 1, 2].map(i => Math.min(1, (amb[i] || 0) + (glob[i] || 0))), sun = [0, 1, 2].map(i => diff[i] || 0);
  const floorT = floor.map((v, i) => v * (row?.ambTint?.[i] ?? 1) * (row?.ambPower ?? 1));
  const sunT = sun.map((v, i) => v * (row?.sunTint?.[i] ?? 1) * (row?.sunPower ?? 1));
  const shade = row?.shade ?? SUN_SHADOW.shade;
  if (G) { G.floor.value.set(...floor); G.sun.value.set(...sun); G.floorT.value.set(...floorT); G.sunT.value.set(...sunT); G.shade.value = shade; }
  return { floorT, sunT, shade };
}
/** The sun's reach at a point as `gfxLightRatio` reads it (the ground's smooth normal on the ground). */
export const groundLit = (worldPos, n) => sunLit(worldPos, groundNormal(worldPos, n));
/** gfx-lab's fog-chunk term for a surface lit as the level was painted (`gfxLightNow`): the tuned combine with this
 *  shadow and shade over the level's own in full sun, in display space, back to linear. `n` the face's world normal. */
export function gfxLightRatio(worldPos, n, litIn = null) {
  const { vec3, max, min, dot, mix, pow } = THREE;
  if (!G) return vec3(1);
  // As gfx-lab's fog chunk: the ground's smooth normal on the ground (terrain-shadow-tsl.js).
  n = groundNormal(worldPos, n);
  // `litIn`: the caller's own read of `groundLit` (one shadow read for two uses).
  const ndl = max(dot(n, U.s), 0), lit = litIn ?? sunLit(worldPos, n);
  const full = min(vec3(1), G.floor.add(G.sun.mul(ndl)));
  const now = min(vec3(1), G.floorT.mul(mix(G.shade, 1, lit)).add(G.sunT.mul(ndl.mul(lit))));
  return pow(now.div(max(full, 1e-3)), vec3(2.2));
}
/** gfx-lab's light on the sea (gfx-lab.js `gfxWater`) at its surface point, one shadow read for both: `body` the tuned
 *  light over the level's own facing up (as `gfxLightRatio`), `glint` the tuned sun over the level's own, gone in a
 *  shadow. Inside an Fn (the shadow read is a var). */
export function gfxWaterLight(worldPos) {
  const { vec3, max, min, mix, pow } = THREE;
  if (!G) return { body: vec3(1), glint: vec3(1) };
  const ndl = max(U.s.y, 0), lit = sunLit(worldPos, vec3(0, 1, 0)).toVar();
  const full = min(vec3(1), G.floor.add(G.sun.mul(ndl)));
  const now = min(vec3(1), G.floorT.mul(mix(G.shade, 1, lit)).add(G.sunT.mul(ndl.mul(lit))));
  return { body: pow(now.div(max(full, 1e-3)), vec3(2.2)), glint: G.sunT.div(max(G.sun, 1e-3)).mul(lit) };
}
/** A surface's own face normal in world space, turned toward the eye (gfx-lab's, from the screen derivatives). */
export const faceNormalWorld = () => {
  const { positionWorld, cameraPosition, normalize, cross, dot, select } = THREE;
  const n = normalize(cross(positionWorld.dFdx(), positionWorld.dFdy())).toVar();
  return select(dot(n, cameraPosition.sub(positionWorld)).lessThan(0), n.negate(), n);
};


const eyeNow = new THREE.Vector3(), eyeLast = new THREE.Vector3(), eyeDrawn = new THREE.Vector3(), look = new THREE.Vector3();
let lastAt = 0, drawnAt = -Infinity, flaggedAt = 0;
/** Per frame, before the world draws: `toSun` the unit vector toward the sun, `radius` the level row's shadow radius.
 *  True when the map was drawn this frame (its pass walked the scene's matrices). */
export function updateSunShadow(renderer, scene, mainCamera, toSun, radius = GFX.radius, ticked = false, followHull = false) {
  if (!SUN_SHADOW.on) return false;
  U.s.value.copy(toSun);
  frame++;
  // gfx-lab.js's redraw rule: every `shadowEvery` frames, and every frame while the eye moves faster than
  // `ownMotionSpeed` (a frame-old map self-shadows what moves with it) or jumps.
  mainCamera.getWorldPosition(eyeNow);
  const now = performance.now();
  const speed = lastAt ? eyeNow.distanceTo(eyeLast) / Math.max(1e-3, (now - lastAt) / 1000) : 0;
  eyeLast.copy(eyeNow); lastAt = now;
  const jumped = eyeNow.distanceTo(eyeDrawn) > 30;
  // Prefer the frame between simulation ticks. A single extra frame to
  // change phase is enough, even if every frame carries a tick.
  const age = frame - drawnAt;
  const due = age >= GFX.shadowEvery && !(ticked && GFX.shadowEvery === 2 && age === 2);
  if (!(followHull || jumped || speed > GFX.ownMotionSpeed || due || radius !== SUN_SHADOW.radius)) return false;
  // Render the current world directly in chase view. This also removes the
  // coarse camera snaps used to keep the static depth map reusable.
  const useCache = SUN_SHADOW.cache.on && !followHull;
  drawnAt = frame; eyeDrawn.copy(eyeNow);
  const r = SUN_SHADOW.radius = radius;
  SPAN.value.set(2 * r, (2 * r) / SUN_SHADOW.size);
  cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.far = SUN_SHADOW.far;
  // The square ahead of the look, as WebGL's: more of it where the eye is turned.
  const eye = eyeNow.clone();
  mainCamera.getWorldDirection(look); look.y = 0;
  if (look.lengthSq() > 1e-6) {
    // Cached: the push ahead in eight directions, so turning the view does not move the square (and redraw the statics)
    // every frame.
    if (useCache) { const a = Math.round(Math.atan2(look.z, look.x) / (Math.PI / 4)) * (Math.PI / 4); look.set(Math.cos(a), 0, Math.sin(a)); }
    eye.addScaledVector(look.normalize(), r * 0.45);
  }
  cam.position.copy(eye).addScaledVector(toSun, SUN_SHADOW.far * 0.5);
  // About once a second, as the world fills.
  if (globalThis.__bfFlat?.on && globalThis.__bfFlat.spread !== false && flagTurns >= 3) flagSome(scene);
  else if (now - flaggedAt > 1000) { flaggedAt = now; flagTurns++; flagCasters(scene); }
  cam.layers.mask = mainCamera.layers.mask | (1 << 27);
  cam.bfCastersOnly = true;
  cam.up.set(0, 1, 0);
  cam.lookAt(eye);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  // Snap to the map's texels along the light's right and up, so the shadow edges do not crawl as the player moves.
  // Cached: a coarse step of `snapTexels` texels (a whole number of them, so the edges still do not crawl).
  const m = cam.matrixWorld.elements, texel = (2 * r) / SUN_SHADOW.size * (useCache ? SUN_SHADOW.cache.snapTexels : 1);
  const sx = cam.position.x * m[0] + cam.position.y * m[1] + cam.position.z * m[2];
  const sy = cam.position.x * m[4] + cam.position.y * m[5] + cam.position.z * m[6];
  const dx = Math.round(sx / texel) * texel - sx, dy = Math.round(sy / texel) * texel - sy;
  cam.position.set(cam.position.x + m[0] * dx + m[4] * dy, cam.position.y + m[1] * dx + m[5] * dy, cam.position.z + m[2] * dx + m[6] * dy);
  // X/Y are snapped, but movement along the light and rounding noise
  // still changed the depth origin every frame. Reuse the whole previous
  // light camera within this texel cell so both depth passes agree.
  if (useCache && cached.r === r && cached.sun.equals(toSun)) {
    const delta = lightDelta.subVectors(cam.position, cached.at);
    if (Math.abs(delta.dot(U.r.value)) < texel * 0.5 &&
        Math.abs(delta.dot(U.u.value)) < texel * 0.5 &&
        Math.abs(delta.dot(U.f.value)) < texel) cam.position.copy(cached.at);
  }
  cam.updateMatrixWorld(true);
  const e = cam.matrixWorld.elements;
  U.o.value.copy(cam.position); U.r.value.set(e[0], e[1], e[2]); U.u.value.set(e[4], e[5], e[6]); U.f.value.set(-e[8], -e[9], -e[10]);
  depthMat ??= (() => {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    m.colorNode = depthColour();
    m.fog = false;
    m.isShadowNodeMaterial = true; // takes each caster's shadowNode and shadowSide (three's own shadow pass does the same)
    return m;
  })();
  const prevRT = renderer.getRenderTarget(), prevOverride = scene.overrideMaterial, prevFog = scene.fogNode, prevBg = scene.background;
  scene.overrideMaterial = depthMat;
  scene.background = null; // the sky is no caster: drawn here it cost a draw a redraw
  try {
    if (!useCache) { cached.sig = -1; renderer.setRenderTarget(rt); renderer.render(scene, cam); return true; }
    rtStatic ??= makeMap();
    // This pass is the frame's walk of the scene's matrices (the caller's world pass skips its own when it returns true),
    // and the draws below take only parts of the scene: walked here once, whole.
    if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
    const { dyn, sig } = splitCasters(scene);
    const c = SUN_SHADOW.cache;
    if (sig !== cached.sig || r !== cached.r || !cached.sun.equals(toSun) || !cam.position.equals(cached.at) || now - cached.time > c.staticMaxAge) {
      // The statics alone, into their own map: everything that moves hidden for the draw.
      const shown = dyn.filter(o => o.visible);
      for (const o of shown) o.visible = false;
      const walk = scene.matrixWorldAutoUpdate;
      scene.matrixWorldAutoUpdate = false;
      // Kept for many frames: nothing may be left out of it (three.webgpu.js patch #27).
      const fast = globalThis.__bfFastDraw, aside = fast?.async;
      if (fast) fast.async = false;
      try { renderer.setRenderTarget(rtStatic); renderer.render(scene, cam); } finally { for (const o of shown) o.visible = true; scene.matrixWorldAutoUpdate = walk; if (fast) fast.async = aside; }
      cached.sig = sig; cached.r = r; cached.at.copy(cam.position); cached.sun.copy(toSun); cached.time = now;
      c.staticDraws++;
    }
    // The statics' depth, then what moves on top of it, walked alone (a scene listing those roots, their parents and
    // world matrices left as the frame has them).
    renderer.copyTextureToTexture(rtStatic.depthTexture, rt.depthTexture);
    dynScene.children = dyn;
    dynScene.overrideMaterial = depthMat;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try { renderer.setRenderTarget(rt); renderer.render(dynScene, cam); } finally { renderer.autoClear = autoClear; dynScene.children = []; }
    c.dynamicDraws++;
  } finally { renderer.setRenderTarget(prevRT); scene.overrideMaterial = prevOverride; scene.fogNode = prevFog; scene.background = prevBg; }
  return true;
}

const lightDelta = new THREE.Vector3();
const cached = { sun: new THREE.Vector3(), sig: -1, r: 0, at: new THREE.Vector3(NaN, NaN, NaN), time: 0 };
const dynScene = new THREE.Scene();
dynScene.bfWorld = true; // three.webgpu.js patch #27
dynScene.matrixWorldAutoUpdate = false;
const STATIC_TOP = new Set(['terrainEdge', 'static-merges']);
/** The scene's roots as what the static map holds (the level root's frozen children, level-statics.js `freeze`; the
 *  terrain's edge; static-batch.js's merges) and what moves (the rest: the men, the spawners and any vehicle driven off
 *  them, hull merges, effects). `sig` changes when the frozen set does (a vehicle thawed or parked again). */
export function splitCasters(scene) {
  const dyn = [];
  let sig = 0, n = 0;
  for (const c of scene.children) {
    if (c.isLight || c.isCamera) continue;
    if (STATIC_TOP.has(c.name)) continue;
    if (c.isGroup && c.children.some(k => k.userData?.kind === 'spawners')) {
      // `freeze` gives a frozen subtree its own updateMatrixWorld; a thawed one (driven, animated) has none. A parked
      // vehicle is frozen one by one under the spawners (setPilot thaws the one climbed into): on Omaha they were 60 % of
      // the pass.
      // Interpolated hulls install their own matrix-walk shortcut too.
      // Their pose changes each frame even when the renderer skips that walk.
      const sort = k => {
        // A craft held on a ship someone drives (a carrier's parked planes, a destroyer's boat; the hull carries the
        // interpolation's walk shortcut) moves with her: in the cache its shadow lagged the deck by up to
        // `staticMaxAge` and jumped, a flicker under way (Midway).
        if (Object.hasOwn(k, 'updateMatrixWorld') && !k.updateMatrixWorld.__walkSkip
          && !spawnHoldOf(k)?.host?.updateMatrixWorld?.__walkSkip) {
          n++;
          sig = (sig * 31 + k.id) | 0;
        } else dyn.push(k);
      };
      for (const k of c.children) {
        if (k.userData?.kind !== 'spawners') { sort(k); continue; }
        for (const v of k.children) {
          sort(v);
          // A parked hull destroyed stays frozen while its parts swap (vehicle-wrecks.js hides the intact ones and adds
          // the wreck, or clears it): its own and its children's shown state are in the key.
          let shownKids = 0;
          for (const ch of v.children) if (ch.visible) shownKids++;
          sig = (sig * 31 + (v.visible ? 1 : 0) + v.children.length * 2 + shownKids * 512) | 0;
        }
      }
      continue;
    }
    dyn.push(c);
  }
  return { dyn, sig: (sig * 31 + n) | 0 };
}
