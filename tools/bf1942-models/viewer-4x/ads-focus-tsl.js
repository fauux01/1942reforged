// ads-focus.js's three full-screen passes (BLUR, TENT down, TENT over) as TSL
// node materials for WebGPU (features/webgpu-renderer). Each carries the same
// `uniforms` object the GLSL one did, so ads-focus.js drives them unchanged.
import * as THREE from './vendor/three.module.js';
import { liveNum, liveVal, liveTex } from './fx-camera-tsl.js';

// Every source here is a render target: its stand-in is one too, so three bakes the flip in.
const RT_STANDIN = new THREE.RenderTarget(1, 1).texture;

function shell(U) {
  const m = new THREE.MeshBasicNodeMaterial();
  m.uniforms = U;
  m.depthTest = false; m.depthWrite = false; m.fog = false; m.toneMapped = false;
  return m;
}

/** The separable Gaussian, `pairs` linear-filtered pairs each side, at most `maxPairs`. */
export function createBlurNode(maxPairs) {
  const { Fn, Loop, float, uv, exp, select } = THREE;
  const U = { tSrc: { value: null }, texel: { value: new THREE.Vector2() }, sigma: { value: 1 }, pairs: { value: 1 } };
  const src = liveTex(U, 'tSrc', RT_STANDIN), texel = liveVal(U, 'texel'), sigma = liveNum(U, 'sigma');
  // The loop's bound is a constant and `pairs` only weights: three r169 writes every uniform as a float, so an 'int'
  // uniform of 16 read back as 1,098,907,648, and the loop it bounded hung the GPU (and the machine with it).
  const pairs = THREE.uniform(1).onRenderUpdate(() => U.pairs.value);
  const m = shell(U);
  m.blending = THREE.NoBlending;
  m.colorNode = Fn(() => {
    const g = x => exp(x.mul(x).mul(-0.5).div(sigma.mul(sigma)));
    const c = src(uv()).toVar();
    const sum = float(1).toVar();
    Loop(maxPairs, ({ i }) => {
      const a = float(i).mul(2).add(1), b = a.add(1);
      const wa = g(a), wb = g(b), w = select(float(i).lessThan(pairs), wa.add(wb), float(0));
      const off = texel.mul(a.mul(wa).add(b.mul(wb)).div(wa.add(wb)));
      c.addAssign(src(uv().add(off)).add(src(uv().sub(off))).mul(w));
      sum.addAssign(w.mul(2));
    });
    return c.div(sum);
  })();
  return m;
}

/** Four linear reads half a texel out each way; `over` lays it on premultiplied. */
export function createTentNode(over = false) {
  const { vec2 } = THREE;
  const U = { tSrc: { value: null }, texel: { value: new THREE.Vector2() } };
  const src = liveTex(U, 'tSrc', RT_STANDIN), texel = liveVal(U, 'texel');
  const at = (x, y) => src(THREE.uv().add(texel.mul(vec2(x, y))));
  const m = shell(U);
  m.colorNode = at(-0.5, -0.5).add(at(0.5, -0.5)).add(at(-0.5, 0.5)).add(at(0.5, 0.5)).mul(0.25);
  if (over) {
    m.transparent = true;
    m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation;
    m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
    m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  } else m.blending = THREE.NoBlending;
  return m;
}
