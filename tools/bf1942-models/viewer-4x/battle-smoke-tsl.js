// battle-smoke.js's puff draw as a TSL node material for WebGPU
// (features/webgpu-renderer). Same maths as its GLSL.
import * as THREE from './vendor/three.module.js';
import { cameraNodes, billboardMaterial } from './fx-camera-tsl.js';

export function createBattleSmokeMaterial(u) {
  const { Fn, If, Discard, float, vec2, vec4, uniform, texture, attribute, uv, positionLocal, mix, smoothstep, sin, cos, length, dot, max, varying } = THREE;
  const cam = cameraNodes();
  const iPos = attribute('iPos', 'vec4'), iLook = attribute('iLook', 'vec4');
  const uLight = uniform(u.uLight.value), uFogColor = uniform(u.uFogColor.value), uFog = uniform(u.uFog.value);
  const c = cos(iPos.w), s = sin(iPos.w);
  const p = vec2(positionLocal.x.mul(c).sub(positionLocal.y.mul(s)), positionLocal.x.mul(s).add(positionLocal.y.mul(c))).mul(iLook.x);
  const world = iPos.xyz.add(cam.camRight.mul(p.x)).add(cam.camUp.mul(p.y));
  const nearFade = smoothstep(iLook.x.mul(0.3), iLook.x.mul(1.2), length(iPos.xyz.sub(cam.camPos)));
  const vAlpha = varying(iLook.y.mul(nearFade), 'sAlpha');
  const vShade = varying(iLook.z, 'sShade');
  const vDepth = varying(dot(world.sub(cam.camPos), cam.camBack.negate()), 'sDepth');
  const m = billboardMaterial(u);
  m.vertexNode = cam.viewProj.mul(vec4(world, 1));
  m.fragmentNode = Fn(() => {
    const a = texture(u.map.value, uv()).a.mul(vAlpha);
    If(a.lessThan(0.004), () => { Discard(); });
    // Fog off (near >= far) leaves f at 0.
    const f = smoothstep(uFog.x, max(uFog.y, uFog.x.add(1e-3)), vDepth).mul(float(uFog.y.greaterThan(uFog.x)));
    return vec4(mix(uLight.mul(vShade), uFogColor, f), a.mul(float(1).sub(f.mul(0.6))));
  })();
  return m;
}
