// The rain and snow field on WebGPU (features/webgpu-renderer): weather.js's
// FIELD_VERT / FIELD_FRAG as a TSL node material. Same drops and flakes, same
// uniform objects (`u`, read live). Not ported: the wet / snowy ground term on
// the terrain (a GLSL patch on other modules' materials), which is a no-op there.
import * as THREE from './vendor/three.module.js';

export function createFieldNode(u) {
  const {
    Fn, If, Discard, float, vec2, vec3, vec4, uniform, attribute, positionGeometry, varying,
    mix, smoothstep, floor, sin, cos, abs, max, length, cross, step, MeshBasicNodeMaterial,
  } = THREE;
  // r169's conditional node fails inside varyings; a 0/1 blend does the same (both sides stay finite).
  const pick = (c, a, b) => mix(b, a, float(c));
  const live = key => uniform(u[key].value).onRenderUpdate(() => u[key].value);
  const uFall = live('uFall'), uStreak = live('uStreak'), uWidth = live('uWidth'), uPixel = live('uPixel');
  const uKind = live('uKind'), uTime = live('uTime'), uSize = live('uSize'), uWaterY = live('uWaterY'), uOpacity = live('uOpacity');
  const uBox = uniform(u.uBox.value), uDrift = uniform(u.uDrift.value), uVel = uniform(u.uVel.value);
  const uClear = uniform(u.uClear.value), uColor = uniform(u.uColor.value);
  // Own camera nodes, not three's (shared render group).
  const cam = uniform(new THREE.Vector3()).onRenderUpdate(({ camera }, s) => { s.value.setFromMatrixPosition(camera.matrixWorld); });
  const right = uniform(new THREE.Vector3()).onRenderUpdate(({ camera }, s) => { s.value.setFromMatrixColumn(camera.matrixWorld, 0); });
  const up = uniform(new THREE.Vector3()).onRenderUpdate(({ camera }, s) => { s.value.setFromMatrixColumn(camera.matrixWorld, 1); });
  const viewProj = uniform(new THREE.Matrix4()).onRenderUpdate(({ camera }, s) => { s.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); });
  const wrap = (x, y) => x.sub(y.mul(floor(x.div(y))));

  const seed = attribute('seed', 'vec4');
  const P = positionGeometry;
  const snow = float(uKind.greaterThan(0.5));

  const sp = float(0.8).add(floor(seed.w.mul(3.0)).mul(0.2));
  const p0 = seed.xyz.mul(uBox).add(vec3(uDrift.x, uFall.negate(), uDrift.y).mul(sp));
  const ph = seed.w.mul(61.0).add(seed.x.mul(17.0));
  const sway = vec3(sin(uTime.mul(0.9).add(ph)).mul(0.45), sin(uTime.mul(1.7).add(ph)).mul(0.1), cos(uTime.mul(0.7).add(ph.mul(1.3))).mul(0.45));
  const rel = wrap(p0.add(sway.mul(snow)).sub(cam).add(uBox.mul(0.5)), uBox).sub(uBox.mul(0.5));
  const wp = cam.add(rel);
  const dist = max(length(rel), 1e-3);
  const lxz = length(vec2(rel.x, rel.z));
  // Gone at the eye, toward the box's walls, under the sea, and in the cleared column under cover.
  let a = smoothstep(0.8, 2.5, dist)
    .mul(float(1).sub(smoothstep(uBox.x.mul(0.36), uBox.x.mul(0.5), lxz)))
    .mul(float(1).sub(smoothstep(uBox.y.mul(0.36), uBox.y.mul(0.5), abs(rel.y))))
    .mul(step(uWaterY, wp.y));
  const inside = float(1).sub(smoothstep(uClear.x.sub(1.5), uClear.x, lxz))
    .mul(float(1).sub(smoothstep(uClear.y.sub(0.5), uClear.y.add(0.5), rel.y)));
  a = a.mul(float(1).sub(inside.mul(uClear.z)));
  const px = dist.mul(uPixel);

  // Rain: a streak along the velocity, widened to at least a pixel.
  const vel = uVel.mul(sp);
  const tail = vel.mul(uStreak).mul(uSize).negate();
  const c = cross(vel, rel);
  const cl = length(c);
  const side = mix(vec3(1, 0, 0), c.div(max(cl, 1e-5)), float(cl.greaterThan(1e-5)));
  const w = uWidth.mul(uSize);
  const wd = max(w, px.mul(0.9));
  const aRain = a.mul(w).div(wd);
  const posRain = wp.add(tail.mul(P.y)).add(side.mul(P.x.mul(wd)));
  // Snow: a camera-facing flake.
  const s = uSize.mul(mix(float(0.018), float(0.034), seed.y));
  const sd = max(s, px.mul(1.2));
  const aSnow = a.mul(s.mul(s)).div(sd.mul(sd));
  const posSnow = wp.add(right.mul(P.x).add(up.mul(P.y.mul(2.0).sub(1.0))).mul(sd));

  const alpha = pick(snow, aSnow, aRain);
  const pos = pick(snow, posSnow, posRain);
  const clip = viewProj.mul(vec4(pos, 1));
  const vUv = varying(P.xy, 'wxUv'), vAlpha = varying(alpha, 'wxAlpha');

  const mat = new MeshBasicNodeMaterial();
  mat.name = 'weather field';
  mat.transparent = true;
  mat.depthWrite = false;
  mat.depthTest = true;
  mat.fog = false;
  mat.vertexNode = pick(alpha.greaterThanEqual(0.002), clip, vec4(2, 2, 2, 1));
  mat.fragmentNode = Fn(() => {
    const aR = smoothstep(0.0, 0.7, float(1).sub(abs(vUv.x))).mul(float(1).sub(vUv.y.mul(0.8)));
    const aS = float(1).sub(smoothstep(0.2, 1.0, length(vec2(vUv.x, vUv.y.mul(2.0).sub(1.0)))));
    const f = pick(snow, aS, aR).mul(vAlpha).mul(uOpacity);
    If(f.lessThan(0.003), () => { Discard(); });
    return vec4(uColor, f);
  })();
  return mat;
}
