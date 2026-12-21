// The game's fog on WebGPU (features/webgpu-renderer): the level's distance fog
// plus post-fx.js's height fog (the smoky Berlin haze), as one scene.fogNode.
// WebGPURenderer applies it at the end of every node material's fragment
// stage, which replaces the GLSL `fog_fragment` chunk patch (`installHeightFog`)
// for everything ported to TSL. Same formula as that chunk: the distance fog
// from the level's THREE.Fog, a height fog integrated along the eye-to-point ray
// (density * exp(-h / k)), a drifting noise breaking it into patches, and the
// two combined as 1 - (1 - distance) * (1 - height).
//
// A material drawn by its own `fragmentNode` skips the scene's node: `fogAt` gives
// it the same fog, plus the ground fog late effects take (`GROUND_FOG_FX`).
import * as THREE from './vendor/three.module.js';
import { GRADES, gradeFor, isBerlin } from './post-fx.js';
import { groundFogNode } from './ground-fog-tsl.js';
import { flashLightNode } from './combat-light-tsl.js';
import { lampLightNode } from './lamp-light-tsl.js';

const T = THREE;
let U = null;
// Height fog parameters, written by setLevel. `density`, `baseY`, `falloff` k; `smoke`, noise `scale`, the most it may
// `cover`. Zero density is no height fog. One set for the page: the scene's node and `fogAt` both read it.
function fogUniforms() {
  if (U) return U;
  const { uniform } = T;
  U = {
    density: uniform(0), baseY: uniform(0), falloff: uniform(8), smoke: uniform(0), scale: uniform(0.05), cover: uniform(0.6),
    near: uniform(1e5), far: uniform(2e5), color: uniform(new THREE.Color(0.5, 0.5, 0.5)),
  };
  // One value for the whole pass: in three's shared render group, written once a render call. In the object group (the
  // default) every object drawn kept a copy, rewritten on every draw as the value moved (1300 buffer writes a frame).
  for (const n of Object.values(U)) n.setGroup(T.renderGroup);
  // The scene's own THREE.Fog (level-sky.js replaces it per level), read each draw.
  U.color.onRenderUpdate(({ scene }) => {
    const f = scene?.fog;
    if (f?.isFog) { U.color.value.copy(f.color); U.near.value = f.near; U.far.value = f.far; } else { U.near.value = 1e5; U.far.value = 2e5; }
  });
  return U;
}

const hash = p => T.fract(T.sin(T.dot(p, T.vec2(127.1, 311.7))).mul(43758.5453));
const noise = p => {
  const { floor, fract, mix, float, vec2 } = T;
  const i = floor(p), f = fract(p);
  const u = f.mul(f).mul(float(3).sub(f.mul(2)));
  return mix(mix(hash(i), hash(i.add(vec2(1, 0))), u.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), u.x), u.y);
};

// `heightOnly`: just the height haze (the post pass; the scene's own fog already did the distance).
const makeFactor = (positionWorld, viewDepth, heightOnly, cameraPosition = T.cameraPosition) => T.Fn(() => {
  const { float, vec2, smoothstep, exp, abs, max, min, length, select, timerGlobal } = T;
  const { density, baseY, falloff, smoke, scale, cover, near, far } = fogUniforms();
  const dist = smoothstep(near, far, viewDepth).toVar();
  const k = max(falloff, 0.5);
  const h0 = max(cameraPosition.y.sub(baseY), k.mul(-2));
  const h1 = max(positionWorld.y.sub(baseY), k.mul(-2));
  const dh = h1.sub(h0);
  const avg = select(abs(dh).greaterThan(0.05), k.mul(exp(h0.negate().div(k)).sub(exp(h1.negate().div(k)))).div(dh), exp(h0.negate().div(k)));
  const t = timerGlobal(1).setGroup(T.renderGroup); // the whole pass's clock: once a render call, not in every object's buffer
  const sp = positionWorld.xz.mul(scale).add(vec2(t.mul(0.021), t.mul(0.013)));
  const n = noise(sp).mul(0.6).add(noise(sp.mul(2.7).add(3.1)).mul(0.4));
  const od = density.mul(length(positionWorld.sub(cameraPosition))).mul(avg).mul(float(1).add(smoke.mul(n.mul(2).sub(1))));
  const hf = min(float(1).sub(exp(max(od, 0).negate())), cover);
  return heightOnly ? hf : float(1).sub(float(1).sub(dist).mul(float(1).sub(hf)));
})();

/** The fog at a world point for a material drawn by its own `fragmentNode`, which three's `scene.fogNode` skips: the
 *  distance and height fog, then the ground fog toward the point (late effects: GLSL `GROUND_FOG_FX`), folded into one
 *  mix: `mix(rgb, C, F)`. `viewDepth` the point's depth along the view. Normal blending only. */
export function fogAt(worldPos, viewDepth) {
  const { float, max } = T;
  const f = makeFactor(worldPos, viewDepth, false);
  const gf = groundFogNode(worldPos);
  const F = float(1).sub(float(1).sub(f).mul(gf.w));
  return { F, C: fogUniforms().color.mul(f).mul(gf.w).add(gf.xyz).div(max(F, 1e-5)) };
}

/** `scene` the world's. Returns `{ setLevel(levelName, baseHeight), node }`. */
export function installGpuFog(scene, { sceneFog = true } = {}) {
  const { fog, Fn, positionWorld, positionView, float, mix, max } = THREE;
  const { density, baseY, falloff, smoke, scale, cover, color } = fogUniforms();

  const factor = sceneFog ? makeFactor(positionWorld, positionView.z.negate(), false) : null;
  // The ground fog over the distance fog, folded into the one mix the fog node does: (c * (1 - f) + fog * f) * T + L
  // is mix(c, C, F) with F = 1 - (1 - f) T and C = (fog * f * T + L) / F.
  const gf = sceneFog ? groundFogNode(positionWorld) : null;
  const F = sceneFog ? float(1).sub(float(1).sub(factor).mul(gf.w)) : null;
  // An added card (blended ONE onto the frame) fades toward black instead: the fog's colour would light its empty quad
  // as a hazy box (the GLSL chunk's GF_ADDITIVE). Decided per material as each one builds.
  const added = m => m?.blending === THREE.AdditiveBlending || (m?.blending === THREE.CustomBlending && m.blendDst === THREE.OneFactor);
  const C = sceneFog ? Fn(builder => added(builder.material) ? THREE.vec3(0) : color.mul(factor).mul(gf.w).add(gf.xyz).div(max(F, 1e-5)))() : null;
  const node = sceneFog ? fog(C, F) : null;
  // The renderer hashes the fog graph for every draw call (NodeManager.getCacheKey runs once
  // per call id): the walk over this graph, thousands of times a frame, cost seconds. The graph
  // never changes shape once built, so its key is a constant.
  if (node) { node.getCacheKey = () => 0x1f09; scene.fogNode = node; }
  // The combat light (combat-light.js), on the lit colour before the fog, as the GLSL fog chunk adds it: every material
  // ends `vec4(fogNode.mix(rgb, fogNode.colorNode), a)`, and an own `mix` wins over the chained one. `?flash=0` leaves it out.
  // The night lamps (lamp-light-tsl.js) add theirs to it, with or without the flashes.
  const flashOn = new URLSearchParams(location.search).get('flash') !== '0';
  const lamps = node ? lampLightNode() : null;
  if (node && (flashOn || lamps)) {
    const light = flashOn ? flashLightNode() : THREE.vec3(1);
    node.mix = (out, fogColor) => mix(lamps ? out.mul(light).add(lamps.add(out)) : out.mul(light), fogColor, node);
  }
  return {
    node, color, density, baseY, cover,
    /** Height haze for a world position (post pass). */
    haze: (worldPos, eye) => makeFactor(worldPos, float(0), true, eye),
    /** The level's look (post-fx.js GRADES): only Berlin carries a height fog. */
    setLevel(levelName, base = 0) {
      const f = isBerlin(levelName) ? (GRADES[gradeFor(levelName)] ?? GRADES.neutral).fog : { density: 0, falloff: 8, smoke: 0, scale: 0.05, max: 0.6 };
      density.value = f.density; baseY.value = base; falloff.value = f.falloff;
      smoke.value = f.smoke; scale.value = f.scale; cover.value = f.max;
    },
  };
}
