// shock-waves.js's two shapes (the air rim, the ground skirt) as TSL node
// materials for WebGPU (features/webgpu-renderer). Same maths as the GLSL;
// the camera's place is an own uniform, not three's shared one.
import * as THREE from './vendor/three.module.js';
import { cameraNodes, liveNum, billboardMaterial } from './fx-camera-tsl.js';

/** `u`: { uAlpha, uColor } as the GLSL material's uniforms (the module writes `u.uAlpha.value`). */
export function createAirWaveMaterial(u) {
  const { vec4, normalize, dot, pow, abs, float, Fn, If, Discard, normalWorld, positionWorld } = THREE;
  const cam = cameraNodes();
  const uAlpha = liveNum(u, 'uAlpha'), uColor = THREE.uniform(u.uColor.value);
  const m = billboardMaterial(u);
  m.fragmentNode = Fn(() => {
    const rim = float(1).sub(abs(dot(normalize(normalWorld), normalize(cam.camPos.sub(positionWorld)))));
    // A hairline at the limb, where the eye looks through the most of the shell (the arc in photos of real blasts).
    const a = pow(rim, 10.0).mul(uAlpha);
    If(a.lessThan(0.003), () => { Discard(); });
    return vec4(uColor, a);
  })();
  return m;
}

export function createSkirtMaterial(u) {
  const { Fn, If, Discard, float, vec2, vec4, uniform, uv, positionWorld, mix, smoothstep, floor, fract, sin, dot, max } = THREE;
  const cam = cameraNodes();
  const uAlpha = liveNum(u, 'uAlpha'), uSeed = liveNum(u, 'uSeed');
  const uColor = uniform(u.uColor.value), uFogColor = uniform(u.uFogColor.value), uFog = uniform(u.uFog.value);
  const hash = p => fract(sin(dot(p, vec2(12.9898, 78.233))).mul(43758.5453));
  const noise = p => {
    const i = floor(p), f = fract(p);
    const s = f.mul(f).mul(float(3).sub(f.mul(2)));
    return mix(mix(hash(i), hash(i.add(vec2(1, 0))), s.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), s.x), s.y);
  };
  const m = billboardMaterial(u);
  m.side = THREE.DoubleSide;
  m.fragmentNode = Fn(() => {
    const vUv = uv();
    // vUv.x runs round the skirt, vUv.y from its foot to its top.
    const n = noise(vec2(vUv.x.mul(48).add(uSeed), vUv.y.mul(3))).mul(0.6).add(noise(vec2(vUv.x.mul(130).sub(uSeed), vUv.y.mul(6))).mul(0.4));
    const top = n.mul(n).mul(0.85).add(0.15);
    const a = float(1).sub(smoothstep(0.0, top, vUv.y)).mul(n.mul(0.55).add(0.45)).mul(uAlpha);
    If(a.lessThan(0.003), () => { Discard(); });
    const depth = dot(positionWorld.sub(cam.camPos), cam.camBack.negate());
    const f = smoothstep(uFog.x, max(uFog.y, uFog.x.add(1e-3)), depth).mul(float(uFog.y.greaterThan(uFog.x)));
    return vec4(mix(uColor, uFogColor, f), a.mul(float(1).sub(f.mul(0.7))));
  })();
  return m;
}
