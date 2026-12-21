// battle-smoke.js's puff draw as a TSL node material for WebGPU
// (features/webgpu-renderer). Same maths as its GLSL.
import * as THREE from './vendor/three.module.js';
import { cameraNodes, billboardMaterial } from './fx-camera-tsl.js';
import { fogAt } from './fog-tsl.js';
import { lampSmokeAt, lampFrontPix } from './lamp-light-tsl.js';

export function createBattleSmokeMaterial(u) {
  const { Fn, If, Discard, vec2, vec4, uniform, texture, attribute, uv, positionLocal, mix, smoothstep, sin, cos, length, dot, varying } = THREE;
  const cam = cameraNodes();
  const iPos = attribute('iPos', 'vec4'), iLook = attribute('iLook', 'vec4');
  const uLight = uniform(u.uLight.value);
  const c = cos(iPos.w), s = sin(iPos.w);
  const p = vec2(positionLocal.x.mul(c).sub(positionLocal.y.mul(s)), positionLocal.x.mul(s).add(positionLocal.y.mul(c))).mul(iLook.x);
  const world = iPos.xyz.add(cam.camRight.mul(p.x)).add(cam.camUp.mul(p.y));
  const nearFade = smoothstep(iLook.x.mul(0.3), iLook.x.mul(1.2), length(iPos.xyz.sub(cam.camPos)));
  const vAlpha = varying(iLook.y.mul(nearFade), 'sAlpha');
  const vShade = varying(iLook.z, 'sShade');
  const vDepth = varying(dot(world.sub(cam.camPos), cam.camBack.negate()), 'sDepth');
  const vWorld = varying(world, 'sWorld');
  const vLamp = varying(lampSmokeAt(iPos.xyz), 'sLamp');     // the night's lamps on the puff (lamp-light-tsl.js)
  const m = billboardMaterial(u);
  m.vertexNode = cam.viewProj.mul(vec4(world, 1));
  m.fragmentNode = Fn(() => {
    const a = texture(u.map.value, uv()).a.mul(vAlpha);
    If(a.lessThan(0.004), () => { Discard(); });
    // The game's fog at the puff, as the GLSL's `fog_fragment` (distance, Berlin's height haze, the ground fog); a
    // linear fog of its own left the puffs dark in the haze the plumes beside them took.
    const fog = fogAt(vWorld, vDepth);
    // And the lamps' cones between it and the eye (lamp-light-tsl.js).
    return vec4(mix(uLight.add(vLamp).mul(vShade), fog.C, fog.F).add(lampFrontPix(vWorld, cam.camPos)), a);
  })();
  return m;
}
