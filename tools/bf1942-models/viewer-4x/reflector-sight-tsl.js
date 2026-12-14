// reflector-sight.js's reticle (VERT / FRAG) as a TSL node material for WebGPU
// (features/webgpu-renderer). Same maths.
import * as THREE from './vendor/three.module.js';
import { cameraNodes, liveNum, liveVal, liveTex } from './fx-camera-tsl.js';

export function createReflectorNode(U) {
  const { Fn, If, Discard, float, vec2, vec4, varying, positionWorld, positionLocal, modelWorldMatrixInverse, uv, normalize, dot, length, smoothstep, clamp, acos, min, degrees } = THREE;
  const n = k => liveNum(U, k), v = k => liveVal(U, k);
  const uAxis = v('uAxis'), uRight = v('uRight'), uUp = v('uUp'), uCenter = v('uCenter'), uLook = v('uLook');
  const uUvMin = v('uUvMin'), uUvSize = v('uUvSize');
  const uTanHalf = n('uTanHalf'), uGain = n('uGain'), uEyeFull = n('uEyeFull'), uEyeGone = n('uEyeGone');
  const uEdge = n('uEdge'), uLookFull = n('uLookFull'), uLookGone = n('uLookGone');
  const map = liveTex(U, 'uMap', new THREE.Texture());
  const { camPos } = cameraNodes();
  const vWorld = varying(positionWorld, 'rsWorld');
  const m = new THREE.MeshBasicNodeMaterial();
  m.name = 'reflector sight (tsl)';
  m.transparent = true; m.depthWrite = false; m.blending = THREE.AdditiveBlending;
  m.side = THREE.DoubleSide; m.fog = false;
  // WebGPU (three r169) ignores polygonOffset, and the reticle lies on the glass, which writes depth: it z-fought the
  // pane and flickered. Lifted 4 mm toward the eye instead.
  m.positionNode = positionLocal.add(normalize(modelWorldMatrixInverse.mul(vec4(camPos, 1)).xyz.sub(positionLocal)).mul(0.004));
  m.colorNode = Fn(() => {
    const vv = normalize(vWorld.sub(camPos));
    const f = dot(vv, uAxis);
    If(f.lessThanEqual(0), () => { Discard(); });
    const t = vec2(dot(vv, uRight), dot(vv, uUp)).div(f);
    const st = t.div(uTanHalf.mul(2)).add(0.5);
    If(st.x.lessThan(0).or(st.y.lessThan(0)).or(st.x.greaterThan(1)).or(st.y.greaterThan(1)), () => { Discard(); });
    const c = map(st);
    const d = camPos.sub(uCenter);
    const off = length(d.sub(uAxis.mul(dot(d, uAxis))));
    const look = degrees(acos(clamp(dot(uLook, uAxis), -1, 1)));
    const eye = float(1).sub(smoothstep(uEyeFull, uEyeGone, off)).mul(float(1).sub(smoothstep(uLookFull, uLookGone, look)));
    const g = uv().sub(uUvMin).div(uUvSize);
    const border = min(min(g.x, float(1).sub(g.x)), min(g.y, float(1).sub(g.y)));
    const k = c.a.mul(eye).mul(smoothstep(0, uEdge, border)).mul(uGain);
    If(k.lessThanEqual(0), () => { Discard(); });
    return vec4(c.rgb.mul(k), 1);
  })();
  return m;
}
