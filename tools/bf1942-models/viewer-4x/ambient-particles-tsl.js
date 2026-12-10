// ambient-particles.js's ash and embers on WebGPU (features/webgpu-renderer).
// WebGPU draws points one pixel wide, so each layer is instanced camera-facing
// quads (world size = the GLSL point's size), the same vertex maths with the
// wrap about the camera. `u` are the GLSL material's uniforms, written by the module.
import * as THREE from './vendor/three.module.js';
import { cameraNodes, liveNum, billboardMaterial } from './fx-camera-tsl.js';

export function createAmbientLayer(u, seedArray, ember, blending) {
  const {
    Fn, If, Discard, float, vec2, vec3, vec4, uniform, attribute, uv, positionLocal, varying,
    mix, smoothstep, floor, fract, sin, cos, abs, length, dot, max, exp,
  } = THREE;
  const cam = cameraNodes();
  const uBox = uniform(u.uBox.value), uCenter = uniform(u.uCenter.value), uTravel = uniform(u.uTravel.value), uSize = uniform(u.uSize.value);
  const uTime = liveNum(u, 'uTime'), uLift = liveNum(u, 'uLift'), uLife = liveNum(u, 'uLife'), uOpacity = liveNum(u, 'uOpacity');
  const seed = attribute('seed', 'vec4');
  const hash = n => fract(sin(n).mul(43758.5453));
  const modv = (x, y) => x.sub(y.mul(floor(x.div(y))));

  let s = seed.xyz, heat = float(1), lift = uLift;
  if (ember) {
    const life = uLife.mul(mix(0.5, 1.0, fract(seed.w.mul(3.71))));
    const t = uTime.div(life).add(seed.w.mul(17));
    const cycle = floor(t), ph = fract(t);
    const dies = mix(0.35, 1.0, hash(cycle.mul(7.13).add(seed.w.mul(91))));
    s = fract(s.add(vec3(hash(cycle.add(seed.x.mul(13))), hash(cycle.mul(1.7).add(seed.y.mul(29))), hash(cycle.mul(2.3).add(seed.z.mul(47))))));
    heat = smoothstep(0.0, 0.06, ph).mul(float(1).sub(smoothstep(dies.sub(0.18), dies, ph)));
    lift = uLift.mul(mix(-0.4, 2.0, fract(seed.y.mul(5.3))));
  }
  const t2 = uTime.add(seed.w.mul(50));
  const flutter = ember ? 1.4 : 1.0;
  const drift = vec3(sin(t2.mul(0.9).add(seed.x.mul(20))).mul(0.6 * flutter), lift.mul(uTime).add(sin(t2.mul(1.7)).mul(0.25)), cos(t2.mul(0.7).add(seed.z.mul(20))).mul(0.6 * flutter));
  const p = s.mul(uBox).add(uTravel).add(drift);
  const local = modv(p.sub(uCenter).add(uBox.mul(0.5)), uBox).sub(uBox.mul(0.5));
  const e = abs(local).div(uBox.mul(0.5));
  const edge = float(1).sub(smoothstep(0.75, 1.0, max(e.x, max(e.y, e.z))));
  const near = smoothstep(0.4, 1.6, dot(local, cam.camBack.negate()));
  const size = mix(uSize.x, uSize.y, fract(seed.w.mul(7.31))).mul(ember ? mix(0.55, 1.0, heat) : float(1));
  const world = uCenter.add(local).add(cam.camRight.mul(positionLocal.x).mul(size)).add(cam.camUp.mul(positionLocal.y).mul(size));
  const clip = cam.viewProj.mul(vec4(world, 1));
  const vFade = varying(edge.mul(near), 'aFade'), vSeed = varying(seed.w, 'aSeed'), vHeat = varying(heat, 'aHeat');

  const m = billboardMaterial(u, blending);
  // A dead ember is sent off screen (mix, not select: r169's conditional fails in vertexNode).
  m.vertexNode = ember ? mix(vec4(2, 2, 2, 1), clip, float(heat.greaterThan(0.002))) : clip;
  m.fragmentNode = Fn(() => {
    const c = uv().sub(0.5);
    if (!ember) {
      // A flake turning: a squashed disc whose squash swings with time.
      const a = uTime.mul(vSeed.mul(3).add(1)).add(vSeed.mul(30));
      const r = vec2(c.x.mul(cos(a)).sub(c.y.mul(sin(a))), c.x.mul(sin(a)).add(c.y.mul(cos(a))));
      const ry = r.y.mul(abs(sin(a.mul(0.7))).mul(1.2).add(1.6));
      const d = length(vec2(r.x, ry));
      If(d.greaterThan(0.5), () => { Discard(); });
      const shade = fract(vSeed.mul(13.7)).mul(0.26).add(0.26);
      return vec4(vec3(shade), uOpacity.mul(vFade).mul(float(1).sub(smoothstep(0.25, 0.5, d))));
    }
    const d = length(c);
    If(d.greaterThan(0.5), () => { Discard(); });
    const core = exp(d.mul(d).mul(-28));
    const hot = fract(vSeed.mul(23.17)).mul(vHeat);
    let col = mix(vec3(1.6, 0.18, 0.04), vec3(2.6, 0.9, 0.18), smoothstep(0.0, 0.55, hot));
    col = mix(col, vec3(3.2, 2.2, 0.8), smoothstep(0.6, 1.0, hot));
    const flicker = sin(uTime.mul(vSeed.mul(11).add(7)).add(vSeed.mul(40))).mul(0.4).add(0.6);
    return vec4(col.mul(mix(float(1), float(1.5), core)).mul(flicker), vFade.mul(core).mul(vHeat));
  })();

  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  geo.setAttribute('uv', quad.getAttribute('uv'));
  geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seedArray, 4));
  geo.instanceCount = 0;
  return new THREE.Mesh(geo, m);
}
