// smoke-plumes.js's two draws (column puffs, foot flames) as TSL node
// materials for WebGPU (features/webgpu-renderer). Same maths as the GLSL.
import * as THREE from './vendor/three.module.js';
import { cameraNodes, liveNum, billboardMaterial } from './fx-camera-tsl.js';

export function createPlumeMaterials(pu, fu) {
  const {
    Fn, If, Discard, float, vec2, vec3, vec4, uniform, texture, attribute, uv, positionLocal,
    mix, smoothstep, pow, sqrt, fract, sin, cos, length, dot, max,
  } = THREE;
  const cam = cameraNodes();
  const rotQuad = (rot, size) => {
    const c = cos(rot), s = sin(rot);
    return vec2(positionLocal.x.mul(c).sub(positionLocal.y.mul(s)), positionLocal.x.mul(s).add(positionLocal.y.mul(c))).mul(size);
  };

  // Puffs: black column smoke, normal blending.
  const puffs = (() => {
    const aFoot = attribute('aFoot', 'vec4'), aShape = attribute('aShape', 'vec4'), aLook = attribute('aLook', 'vec4');
    const uTime = liveNum(pu, 'uTime'), uLean = liveNum(pu, 'uLean'), uHaze = liveNum(pu, 'uHaze');
    const uWind = uniform(pu.uWind.value), uFogColor = uniform(pu.uFogColor.value), uFog = uniform(pu.uFog.value), uLit = uniform(pu.uLit.value);
    const seed = aFoot.w;
    const H = max(aShape.x, 1e-4), r0 = aShape.y, r1 = aShape.z, v = aShape.w;
    const age = fract(uTime.mul(v).div(H).add(seed));
    const h = H.mul(age);
    const climb = h.div(max(v, 1e-4));
    const r = mix(r0, r1, pow(max(age, 1e-4), 0.8));
    const ang = seed.mul(61.7).add(uTime.mul(0.05).mul(fract(seed.mul(3.1)).sub(0.5)));
    const off = r.mul(0.55).mul(sqrt(fract(seed.mul(7.13))));
    const lean = uLean.mul(climb).mul(age.mul(0.65).add(0.35));
    const c = aFoot.xyz.add(vec3(
      cos(ang).mul(off).add(uWind.x.mul(lean)).add(sin(uTime.mul(0.21).add(seed.mul(40))).mul(r).mul(0.15)),
      h,
      sin(ang).mul(off).add(uWind.y.mul(lean)).add(cos(uTime.mul(0.17).add(seed.mul(23))).mul(r).mul(0.15))));
    const size = mix(r0.mul(1.7), r1.mul(1.5), age).mul(aLook.z);
    const p = rotQuad(seed.mul(6.28).add(uTime.mul(aLook.w)), size);
    const world = c.add(cam.camRight.mul(p.x)).add(cam.camUp.mul(p.y));
    const env = smoothstep(0, 0.05, age).mul(float(1).sub(smoothstep(0.55, 1, age)));
    const nearFade = smoothstep(size.mul(0.3), size.mul(1.2), length(c.sub(cam.camPos)));
    const vAlpha = THREE.varying(aLook.x.mul(env).mul(nearFade), 'pAlpha');
    const vShade = THREE.varying(mix(aLook.y, float(0.55), age.mul(0.7)), 'pShade');
    const vDepth = THREE.varying(dot(world.sub(cam.camPos), cam.camBack.negate()), 'pDepth');
    const m = billboardMaterial(pu);
    m.vertexNode = cam.viewProj.mul(vec4(world, 1));
    m.fragmentNode = Fn(() => {
      const a = texture(pu.map.value, uv()).a.mul(vAlpha);
      If(a.lessThan(0.004), () => { Discard(); });
      // Fog off (near >= far) leaves f at 0.
      const f = smoothstep(uFog.x, max(uFog.y, uFog.x.add(1e-3)), vDepth).mul(uHaze).mul(float(uFog.y.greaterThan(uFog.x)));
      const col = mix(uFogColor.mul(0.5).mul(vShade).mul(uLit), uFogColor, f);
      return vec4(col, a.mul(float(1).sub(f.mul(0.5))));
    })();
    return m;
  })();

  // Flames: additive, drawn past 1 for the bloom.
  const flames = (() => {
    const aFoot = attribute('aFoot', 'vec4'), aFlame = attribute('aFlame', 'vec4');
    const uTime = liveNum(fu, 'uTime');
    const seed = aFoot.w;
    const age = fract(uTime.mul(aFlame.z).add(seed));
    const ang = seed.mul(37.1);
    const off = aFlame.x.mul(sqrt(fract(seed.mul(5.3))));
    const c = aFoot.xyz.add(vec3(cos(ang).mul(off), age.mul(aFlame.y).mul(1.4), sin(ang).mul(off)));
    const size = aFlame.y.mul(float(1).sub(age.mul(0.6)));
    const world = c.add(cam.camRight.mul(positionLocal.x).mul(size)).add(cam.camUp.mul(positionLocal.y).mul(size).mul(1.4));
    const flicker = sin(uTime.mul(seed.mul(7).add(9)).add(seed.mul(50))).mul(0.35).add(0.65);
    const vAlpha = THREE.varying(flicker.mul(float(1).sub(age)).mul(smoothstep(0, 0.1, age)), 'fAlpha');
    const m = billboardMaterial(fu, THREE.AdditiveBlending);
    m.vertexNode = cam.viewProj.mul(vec4(world, 1));
    m.fragmentNode = Fn(() => {
      const a = texture(fu.map.value, uv()).a.mul(vAlpha);
      If(a.lessThan(0.01), () => { Discard(); });
      return vec4(vec3(2.4, 0.9, 0.25).mul(a), a);
    })();
    return m;
  })();

  return { puffs, flames };
}
