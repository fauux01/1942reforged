// Local mod: the eye focused on the front sight (features/modern-movement).
//
// The owner, with two "Focus in Aiming" posters: "can you try to get the
// front sight in focus, and the rear sight (the closest to the eye) blurry?
// and instead of the thing we are aiming at gets blurry, why not blur the
// edges again like when we are under suppressive fire?"
//
// The first-person gun is drawn in a pass of its own (hand-weapon.js
// `renderViewmodel`), into the post chain's scene target. Aimed down the
// sights (ads.js), that pass is split by distance from the eye, between the
// rear sight and the front post (`hw.adsFocus.split`):
//
//   - beyond it (the front post, the barrel): drawn as before, sharp;
//   - nearer (the rear sight, the receiver, the hands): drawn into a target
//     of its own over a clear background, blurred (a separable Gaussian at
//     half resolution, every texel read, its width `FOCUS.blur` of the screen's height times
//     how far into the aim the gun is), and laid over the sharp part with
//     premultiplied alpha, so the blurred rear sight's edges go soft and
//     see-through the way an out-of-focus one does.
//
// The split is two clip planes square to the view (three's global
// `clippingPlanes`), one keeping each side. The world is left sharp in the
// middle; its edges blur (post-fx.js `adsEdge`, the suppression blur's taps
// without its darkening). `?adsfocus=0` takes both away.
//
// `blurOver` is the near half alone, for a gun that is part of the world (a
// stationary machine gun, mg-feel.js): the caller draws its near parts, this
// blurs them and lays them over what is in the target.

import * as THREE from './vendor/three.module.js';

export const FOCUS = {
  on: typeof location !== 'undefined' && new URLSearchParams(location.search).get('adsfocus') !== '0',
  /** The near layer's Gaussian sigma, as a share of the screen's height. */
  blur: 0.0045,
  /** Most pairs of texels a blur pass reads each side of a pixel. */
  maxPairs: 16,
  /** The world's edge blur at full aim (0..1 of the suppression blur's reach). */
  edge: 0.55,
};

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

const BLUR = `
  uniform sampler2D tSrc; uniform vec2 texel; uniform float sigma; uniform int pairs;
  varying vec2 vUv;
  float g( float x ) { return exp( - 0.5 * x * x / ( sigma * sigma ) ); }
  void main() {
    // A Gaussian read a texel apart, however wide: each tap sits between two
    // texels (linear filtering averages them at their weights), so no texel
    // is skipped. A few fixed taps stretched over a wider step left gaps a
    // hard edge showed through as steps (the owner: "too pixelated").
    vec4 c = texture2D( tSrc, vUv );
    float sum = 1.0;
    for ( int i = 0; i < pairs; i ++ ) {
      float a = 2.0 * float( i ) + 1.0, b = a + 1.0;
      float wa = g( a ), wb = g( b ), w = wa + wb;
      vec2 off = texel * ( a * wa + b * wb ) / w;
      c += ( texture2D( tSrc, vUv + off ) + texture2D( tSrc, vUv - off ) ) * w;
      sum += 2.0 * w;
    }
    gl_FragColor = c / sum;
  }`;

// Four linear reads half a texel out each way: to halve the near layer
// without its edges crawling, and to lay the blurred half-size image back
// over the full-size one with no blocks (a tent, not one bilinear read).
const TENT = `
  uniform sampler2D tSrc; uniform vec2 texel;
  varying vec2 vUv;
  void main() {
    gl_FragColor = 0.25 * ( texture2D( tSrc, vUv + texel * vec2( -0.5, -0.5 ) )
      + texture2D( tSrc, vUv + texel * vec2( 0.5, -0.5 ) )
      + texture2D( tSrc, vUv + texel * vec2( -0.5, 0.5 ) )
      + texture2D( tSrc, vUv + texel * vec2( 0.5, 0.5 ) ) );
  }`;

/** The focus pass. `render(renderer, scene, camera, focus)` in place of the
 *  near pass's own `renderer.render`, while a gun is aimed. */
export function createAdsFocus() {
  const opts = { type: THREE.HalfFloatType, colorSpace: THREE.NoColorSpace };
  // Antialiased like the scene target, so the soft edge has no stair steps.
  const nearRT = new THREE.WebGLRenderTarget(1, 1, { ...opts, depthBuffer: true, samples: 4 });
  const blurA = new THREE.WebGLRenderTarget(1, 1, { ...opts, depthBuffer: false });
  const blurB = new THREE.WebGLRenderTarget(1, 1, { ...opts, depthBuffer: false });
  const halfRT = new THREE.WebGLRenderTarget(1, 1, { ...opts, depthBuffer: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const blurMat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: BLUR,
    uniforms: { tSrc: { value: null }, texel: { value: new THREE.Vector2() }, sigma: { value: 1 }, pairs: { value: 1 } },
    depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  });
  const downMat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: TENT,
    uniforms: { tSrc: { value: null }, texel: { value: new THREE.Vector2() } },
    depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  });
  const overMat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: TENT,
    uniforms: { tSrc: { value: null }, texel: { value: new THREE.Vector2() } },
    depthTest: false, depthWrite: false, transparent: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const keepFar = new THREE.Plane();
  const keepNear = new THREE.Plane();
  const clear = new THREE.Color();

  function blit(mat, target) {
    quad.material = mat;
    renderer_.setRenderTarget(target);
    renderer_.render(quadScene, quadCam);
  }
  let renderer_ = null;

  return {
    /**
     * `focus`: `{ split, share }`, the distance (m, in the near pass's frame)
     * the sharp part starts at, and how far into the aim (0..1). With no
     * post-chain target bound (`?fx=0`) the pass is drawn as before.
     */
    render(renderer, scene, camera, focus) {
      const target = renderer.getRenderTarget();
      if (!FOCUS.on || !focus || !(focus.share > 0.02) || !target) {
        renderer.render(scene, camera);
        return;
      }
      splitPlanes(camera, focus.split, keepFar, keepNear);
      const autoClear = renderer.autoClear;
      const planes = renderer.clippingPlanes;
      renderer.autoClear = false;
      // The sharp part, straight into the scene target.
      renderer.clippingPlanes = [keepFar];
      renderer.render(scene, camera);
      // The near part, alone over a clear background, blurred over it.
      blurOver(renderer, () => {
        renderer.clippingPlanes = [keepNear];
        renderer.render(scene, camera);
        renderer.clippingPlanes = planes ?? [];
      }, focus.share);
      renderer.autoClear = autoClear;
    },
    blurOver,
  };

  /** `draw()` renders the near parts; they land in a target of their own over
   *  a clear background, are blurred (`share`: how far into the aim, 0..1)
   *  and laid over the bound target, or the canvas when none is bound. */
  function blurOver(renderer, draw, share) {
    renderer_ = renderer;
    const target = renderer.getRenderTarget();
    if (target) { _size.set(target.width, target.height); } else renderer.getDrawingBufferSize(_size);
    const w = _size.x, h = _size.y;
    if (nearRT.width !== w || nearRT.height !== h) {
      nearRT.setSize(w, h);
      const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
      halfRT.setSize(hw, hh);
      blurA.setSize(hw, hh);
      blurB.setSize(hw, hh);
    }
    const autoClear = renderer.autoClear;
    const prevClear = renderer.getClearColor(clear).clone();
    const prevAlpha = renderer.getClearAlpha();
    renderer.autoClear = false;
    renderer.setRenderTarget(nearRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    draw();
    // Halved, blurred across and down there (a Gaussian this wide has
    // nothing a half-size image cannot hold, at an eighth of the reads of a
    // full-size one), and laid back with a tent so it shows no blocks.
    downMat.uniforms.tSrc.value = nearRT.texture;
    downMat.uniforms.texel.value.set(1 / w, 1 / h);
    blit(downMat, halfRT);
    const sigmaPx = Math.max(0.3, FOCUS.blur * h * Math.min(1, share) / 2);
    blurMat.uniforms.sigma.value = sigmaPx;
    // Out to three sigma, two texels a pair.
    blurMat.uniforms.pairs.value = Math.min(FOCUS.maxPairs, Math.ceil(sigmaPx * 1.5));
    blurMat.uniforms.tSrc.value = halfRT.texture;
    blurMat.uniforms.texel.value.set(1 / blurA.width, 0);
    blit(blurMat, blurA);
    blurMat.uniforms.tSrc.value = blurA.texture;
    blurMat.uniforms.texel.value.set(0, 1 / blurB.height);
    blit(blurMat, blurB);
    // Over the sharp part.
    overMat.uniforms.tSrc.value = blurB.texture;
    overMat.uniforms.texel.value.set(1 / blurB.width, 1 / blurB.height);
    blit(overMat, target);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(target);
  }
}

/** The two planes square to `camera`'s view `split` metres out: `far` keeps
 *  what is beyond, `near` what is nearer (kept where n.p + c >= 0). */
export function splitPlanes(camera, split, far, near) {
  camera.matrixWorld.decompose(_eye, _q, _s);
  _fwd.set(0, 0, -1).applyQuaternion(_q);
  far.set(_fwd, -(_fwd.dot(_eye) + split));
  near.set(_n.copy(_fwd).negate(), _fwd.dot(_eye) + split);
}

const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _n = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _size = new THREE.Vector2();
