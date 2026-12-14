// boat-wakes.js's strip as a TSL node material for WebGPU (features/webgpu-renderer).
// Same maths as its GLSL: the strip spreads with each point's age, fades over its
// life, and its foam is a hash noise fixed to the water. The scene's fog node
// fogs it, as `#include <fog_fragment>` does on WebGL; the sun's shadow and tuned light
// as gfx-lab's fog chunk gives it there.
import * as THREE from './vendor/three.module.js';
import { liveNum } from './fx-camera-tsl.js';
import { SUN_SHADOW, gfxLightRatio } from './sun-shadow-tsl.js';

/** `u`: { uTime, uSpread, uLevel, uLife, uStrength } as the GLSL material's uniforms (boat-wakes.js writes `.value`). */
export function createWakeMaterial(u) {
  const { attribute, positionGeometry, vec2, vec3, vec4, float, varying, abs, pow, mix, smoothstep, clamp, max, floor, fract, sin, dot } = THREE;
  const uTime = liveNum(u, 'uTime'), uSpread = liveNum(u, 'uSpread'), uLevel = liveNum(u, 'uLevel');
  const uLife = liveNum(u, 'uLife'), uStrength = liveNum(u, 'uStrength');
  const birth = attribute('birth', 'float'), side = attribute('side', 'float');
  const perp = attribute('perp', 'vec2'), halfStart = attribute('halfStart', 'float'), track = attribute('track', 'vec3');

  const age = max(uTime.sub(birth), 0);
  // The first metres (under the hull): the strip grows in, narrower, so it has no hard edge where it starts.
  const start = smoothstep(0, halfStart.mul(0.5).add(0.3), track.y);
  const halfW = halfStart.mul(mix(float(0.55), float(1), start)).add(age.mul(max(uSpread, track.z)));
  const p = vec3(positionGeometry.x.add(perp.x.mul(side).mul(halfW)), uLevel, positionGeometry.z.add(perp.y.mul(side).mul(halfW)));
  const vAge = varying(age), vSide = varying(side), vWorld = varying(p.xz), vTrack = varying(track.xy), vStart = varying(start);
  // The half width and the stern's, for the shapes across in metres.
  const vHalf = varying(vec2(halfW, halfStart));
  const vPos = varying(p);

  const hash = q => fract(sin(dot(q, vec2(127.1, 311.7))).mul(43758.5453));
  const noise = q => {
    const i = floor(q), f = fract(q);
    const s = f.mul(f).mul(float(3).sub(f.mul(2)));
    return mix(mix(hash(i), hash(i.add(vec2(1, 0))), s.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), s.x), s.y);
  };
  const t = clamp(vAge.div(uLife), 0, 1);
  const fade = pow(float(1).sub(t), 1.3);
  // Across, in metres: the churn behind the screws (about the hull's width, gone within a third of its life), the V's two
  // thin foam lines at its edges, a faint broken sheet between; ragged edges, more with age.
  const e = noise(vWorld.mul(0.9).add(17)).sub(0.5).mul(1.2).mul(t.add(0.3));
  const a = abs(vSide);
  const fromEdge = float(1).sub(a).mul(vHalf.x).add(e), fromMid = a.mul(vHalf.x).sub(e);
  const churn = float(1).sub(smoothstep(vHalf.y.mul(0.35), vHalf.y.mul(0.9), fromMid)).mul(float(1).sub(smoothstep(0, 0.3, t))).mul(0.75);
  // The lines break into lengths along the track, each side its own.
  const lengths = smoothstep(0.25, 0.6, noise(vec2(vSide.sign().mul(5), vTrack.x.mul(0.18))));
  const arms = float(1).sub(smoothstep(0.4, t.add(1.0), fromEdge)).mul(mix(float(0.35), float(0.9), lengths));
  const across = max(max(churn, arms), 0.08).mul(smoothstep(0, 0.4, fromEdge));
  // Foam that breaks up as it ages, fixed to the water, with streaks drawn out along the track.
  const streak = noise(vec2(vSide.mul(3.5), vTrack.x.mul(0.12)));
  const n = noise(vWorld.mul(1.3)).mul(0.4).add(noise(vWorld.mul(4.2)).mul(0.3)).add(streak.mul(0.3));
  const foam = smoothstep(t.mul(0.35).add(0.3), 0.8, n.add(float(1).sub(t).mul(0.2)));

  const m = new THREE.MeshBasicNodeMaterial();
  m.transparent = true;
  m.depthWrite = false;
  m.side = THREE.DoubleSide;
  m.positionNode = p;
  const white = vec3(0.93, 0.96, 0.98);
  m.colorNode = vec4(SUN_SHADOW.on ? white.mul(gfxLightRatio(vPos, vec3(0, 1, 0))) : white, uStrength.mul(fade).mul(across).mul(foam).mul(vStart));
  // The GLSL's `if ( alpha < 0.004 ) discard;`.
  m.alphaTest = 0.004;
  m.uniforms = u; // boat-wakes.js writes `material.uniforms.*.value`
  return m;
}
