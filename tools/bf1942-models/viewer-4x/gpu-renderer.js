// WebGPU by default (features/webgpu-renderer, 2026-12-14): three's
// WebGPURenderer, unless `?renderer=webgl` or the browser has no WebGPU, which
// build the WebGLRenderer the page always used.
import * as THREE from './vendor/three.module.js';

export const GPU = typeof location !== 'undefined' && typeof navigator !== 'undefined' && !!navigator.gpu
  && new URLSearchParams(location.search).get('renderer') !== 'webgl';

/** The renderer's own words for what it draws with, for a test to log. */
export const backendName = r => (r?.backend ? (r.backend.isWebGPUBackend ? 'webgpu' : 'webgl2-fallback') : 'webgl');

/** A renderer for `opts` (three's own), initialised: WebGPU needs `init()`
 *  awaited before its first draw. Callers that can't await use `createGl`. */
export async function createRenderer(opts) {
  if (!GPU) return new THREE.WebGLRenderer(opts);
  // `?gpubackend=webgl`: three's WebGL2 backend inside WebGPURenderer, to measure what a
  // single TSL path costs on browsers without WebGPU (features/webgpu-renderer).
  const forceWebGL = new URLSearchParams(location.search).get('gpubackend') === 'webgl';
  // `?gputime=1`: GPU timestamps per render pass (features/bot-fight-performance).
  const trackTimestamp = new URLSearchParams(location.search).get('gputime') === '1';
  const r = new THREE.WebGPURenderer({ ...opts, forceWebGL, trackTimestamp });
  await r.init();
  console.info('[gpu] backend:', backendName(r));
  shimWebGlApi(r);
  return r;
}

/** What an effect module's factory returns under WebGPU until its GLSL is
 *  ported to TSL: every call and getter is a no-op, so the page runs without
 *  the effect (features/webgpu-renderer lists which are stubbed). */
export function gpuStub(name) {
  const quiet = () => undefined;
  return new Proxy(quiet, {
    get: (_, p) => (p === 'then' || typeof p === 'symbol' ? undefined : p === 'stub' ? name : p === 'stats' ? () => ({ stub: name }) : quiet),
    apply: () => undefined,
  });
}

/** The handful of WebGLRenderer members the page's modules read, which
 *  WebGPURenderer (r169) lacks. They answer what a caller needs to carry on;
 *  none of them touches a GL handle. */
function shimWebGlApi(r) {
  const limits = r.backend?.device?.limits;
  r.capabilities ??= {
    isWebGL2: true,
    maxTextureSize: limits?.maxTextureDimension2D ?? 8192,
    maxTextures: limits?.maxSampledTexturesPerShaderStage ?? 16,
    getMaxAnisotropy: () => 16,
    precision: 'highp',
  };
  r.extensions ??= { get: () => null, has: () => false };
  r.properties ??= { get: () => ({}), has: () => false, remove() {} };
  r.state ??= gpuStub('renderer.state');
  // WebGPU uploads a texture when it is first drawn; there is no GL upload to run ahead of time.
  r.initTexture ??= () => {};
  // A GLSL ShaderMaterial has no WebGPU form until it is ported to TSL: it
  // draws nothing rather than fail every frame. `?gpuplaceholder=1` shows it
  // as a flat translucent grey, to see what a module still has to port.
  const lib = r.nodes?.library;
  if (lib) {
    const orig = lib.fromMaterial.bind(lib);
    const hold = new WeakMap();
    const show = new URLSearchParams(location.search).get('gpuplaceholder') === '1';
    lib.fromMaterial = material => {
      if (!material.isShaderMaterial) return orig(material);
      let m = hold.get(material);
      if (!m) {
        m = new THREE.MeshBasicNodeMaterial({ color: 0x888888, transparent: true, opacity: show ? 0.35 : 0, depthWrite: false });
        m.side = material.side;
        m.visible = show;
        hold.set(material, m);
        (globalThis.__gpuUnported ??= new Set()).add(material.name || material.uuid.slice(0, 8));
      }
      return m;
    };
  }
  r.compile ??= (...a) => { r.compileAsync(...a).catch(() => {}); };
}
