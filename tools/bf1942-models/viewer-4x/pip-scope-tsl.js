// pip-scope.js's lens (LENS_VERT / LENS_FRAG) as a TSL node material for WebGPU
// (features/webgpu-renderer). Same maths; the ?pipdbg bits are read once here.
import * as THREE from './vendor/three.module.js';
import { liveNum, liveVal, liveTex, viewNodes } from './fx-camera-tsl.js';

export function createLensNode(U) {
  const { Fn, float, vec2, vec3, vec4, varying, positionView, positionLocal, modelNormalMatrix,
    normalize, max, min, clamp, smoothstep, mix, pow, length, dot, reflect, cos, sin, select, step, Loop } = THREE;
  const blank = new THREE.Texture();
  const blankCube = new THREE.CubeTexture();
  const n = k => liveNum(U, k), v = k => liveVal(U, k);
  const uC = v('uC'), uR = n('uR'), uRetOn = n('uRetOn'), uRingOn = n('uRingOn'), uRetK = v('uRetK'), uRingC = v('uRingC');
  const uHole = n('uHole'), uTan = n('uTan'), uMargin = n('uMargin'), uRetOff = v('uRetOff'), uShadowOff = v('uShadowOff');
  const uRingOff = v('uRingOff'), uSmear = n('uSmear'), uViewBlur = n('uViewBlur'), uFeather = n('uFeather'), uWin = n('uWin');
  const uRimIn = n('uRimIn'), uLive = n('uLive'), uEnvOn = n('uEnvOn'), uSunW = v('uSunW'), uSunCol = v('uSunCol');
  const uCoat = v('uCoat'), uGlass = n('uGlass');
  const dbg = U.uDbg.value | 0;
  const cam = viewNodes();

  const vT = varying(positionView.xy.div(max(positionView.z.negate(), 1e-4)), 'pT');
  const vL = varying(positionLocal.xy.sub(uC.xy).div(uR), 'pL');
  const vPV = varying(positionView, 'pPV');

  const m = new THREE.MeshBasicNodeMaterial();
  m.name = 'pip scope lens (tsl)';
  m.fog = false;
  m.depthTest = true; m.depthWrite = true;
  m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1;
  m.colorNode = Fn(() => {
    // GLSL's normalMatrix is view space; TSL's modelNormalMatrix is world space, so on into the view (world normals tinted the glass green).
    const toView = a => normalize(cam.view.mul(vec4(modelNormalMatrix.mul(a), 0)).xyz);
    const nx = toView(vec3(1, 0, 0)), ny = toView(vec3(0, 1, 0)), nz = toView(vec3(0, 0, 1));
    const lensN = (l, bulge) => normalize(nx.mul(l.x.mul(bulge)).add(ny.mul(l.y.mul(bulge))).add(nz));
    const skyAlong = (r, bias) => {
      const rw = cam.world.mul(vec4(r, 0)).xyz;
      const env = liveTex(U, 'tEnv', blankCube, true);
      return mix(vec3(0.45, 0.5, 0.55), env(vec3(rw.x.negate(), rw.y, rw.z.negate()), float(bias)).rgb, step(0.5, uEnvOn));
    };
    // glassReflect
    const l = vL;
    const vv = normalize(vPV);
    const n1 = lensN(l, 0.22);
    const c = clamp(dot(vv.negate(), n1), 0, 1);
    const fres = float(0.02).add(pow(float(1).sub(c), 5).mul(0.98)).toVar();
    const r1 = reflect(vv, n1);
    const r2 = reflect(vv, lensN(l, -0.85));
    const e1 = max(skyAlong(r1, 3).sub(0.12), 0);
    const e2 = max(skyAlong(r2, 5).sub(0.2), 0);
    const film = cos(float(1).sub(c).mul(1.6).add(vec3(0, 0.33, 0.67)).mul(6.2832)).mul(0.25).add(0.75);
    const sunV = normalize(cam.view.mul(vec4(uSunW, 0)).xyz);
    const s1 = max(dot(r1, sunV), 0);
    const spec = pow(s1, 900).mul(6).add(pow(s1, 60).mul(0.15));
    const spec2 = pow(max(dot(r2, sunV), 0), 1600).mul(1.5);
    const glints = float(1).sub(uLive);
    const sky = e1.mul(fres).add(e2.mul(0.012).mul(film.zxy)).mul(uGlass);
    const refl = sky.add(uSunCol.mul(spec.add(spec2)).mul(glints)).mul(uCoat).mul(film);
    const rim = float(1).sub(smoothstep(uRimIn.sub(0.08), uRimIn, length(vL))); // downhill smoothstep is undefined in WGSL

    // At the hip: the dark tube behind the glass, its reflections over it.
    const inside = mix(vec3(0.012, 0.010, 0.012), vec3(0.03, 0.026, 0.03), float(1).sub(length(vL)));
    const hip = inside.mul(float(1).sub(fres)).add(refl).mul(rim);

    const d = vT.div(uTan);
    const tView = liveTex(U, 'tView', new THREE.RenderTarget(1, 1).texture);
    // Built against a render-target stand-in (tView is always one) plus this flip: upright in canvas captures; a plain
    // stand-in at build turned the same code upside down.
    const view = q => { const t = clamp(q.div(uMargin).mul(0.5).add(0.5), 0, 1); return tView(vec2(t.x, float(1).sub(t.y))).rgb; };
    // The four blur taps in a loop: one texture binding, not four.
    const col = view(d).mul(2).toVar();
    Loop(4, ({ i }) => {
      const a = float(i).mul(Math.PI / 2);
      col.addAssign(view(d.add(vec2(cos(a), sin(a)).mul(uViewBlur))));
    });
    col.divAssign(6);
    if (!(dbg & 2)) {
      const tRet = liveTex(U, 'tRet', blank);
      const ret = q => tRet(vec2(q.x.mul(uRetK.x).add(0.5), q.y.mul(uRetK.y).add(0.5)));
      const rd = d.sub(uRetOff);
      // The eight smear taps (a ring at 45 degree steps) in a loop: one binding.
      const r = ret(rd).mul(2).toVar();
      Loop(8, ({ i }) => {
        const a = float(i).mul(Math.PI / 4);
        r.addAssign(ret(rd.add(vec2(cos(a), sin(a)).mul(uSmear))));
      });
      r.divAssign(10);
      col.assign(mix(col, r.rgb, r.a.mul(step(0.5, uRetOn))));
    }
    if (!(dbg & 4)) {
      // Its own stand-in: built on the reticle's, the two shared one binding and
      // the grime layer drew the reticle a second time, at its own lag.
      const tRing = liveTex(U, 'tRing', new THREE.Texture());
      const q = d.sub(uRingOff).div(uWin);
      const ruv = uRingC.add(vec2(q.x.mul(554.75 / 1820), q.y.mul(554.75 / 1024)));
      const sheetEdge = max(ruv.x.sub(0.5).abs(), ruv.y.sub(0.5).abs()).mul(2);
      const plain = vec4(0, 0, 0, smoothstep(1.02, 1.08, length(q)));
      const mm = mix(tRing(ruv), plain, smoothstep(0.8, 0.97, sheetEdge));
      col.assign(mix(col, mm.rgb, mm.a.mul(step(0.5, uRingOn))));
    }
    const hole = max(uHole, 1e-3);
    const inner = hole.mul(float(1).sub(uFeather));
    const sd = length(d.sub(uShadowOff)).div(uWin);
    const shade = select(sd.lessThan(inner), float(0), select(sd.lessThan(hole), smoothstep(inner, hole, sd), float(1)));
    if (!(dbg & 8)) col.mulAssign(float(1).sub(shade));
    const edge = smoothstep(0.55, 1, length(vL));
    if (!(dbg & 32)) col.assign(col.mul(float(1).sub(fres.mul(0.3).mul(edge))).add(refl.mul(0.25).mul(edge)));
    if (!(dbg & 16)) col.mulAssign(rim);
    return vec4(select(uLive.lessThan(0.5), hip, col), 1);
  })();
  return m;
}
