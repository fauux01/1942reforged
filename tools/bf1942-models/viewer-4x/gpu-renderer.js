// WebGPU by default (features/webgpu-renderer, 2026-12-14): three's
// WebGPURenderer, unless `?renderer=webgl` or the browser has no WebGPU, which
// build the WebGLRenderer the page always used.
import * as THREE from './vendor/three.module.js';
import { DRAW_THREAD, startDrawingThread } from './drawing-thread.js';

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
  // `?drawthread=1` (drawing-thread.js, features/drawing-thread): the card behind a second thread; as ever where it can't.
  const thread = DRAW_THREAD.on && !forceWebGL ? await startDrawingThread() : null;
  const r = new THREE.WebGPURenderer({ ...opts, forceWebGL, trackTimestamp, ...(thread && { canvas: thread.canvas, device: thread.device, context: thread.context }) });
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
  // Sent now, not at its first draw, as WebGLRenderer's. three r169's WebGPU has none, and an empty stand-in here left
  // every upload ahead of time undone (features/perf-2026-12-22): a picture went up in the frame that first drew it.
  // For what is about to be drawn: a whole level's (level-warmup.js, warm-trickle.js) took 0.8-1.7 GB more of the card
  // for pictures nobody looked at, so those two leave the world alone on WebGPU. `?inittex=0` for none.
  const early = typeof location === 'undefined' || new URLSearchParams(location.search).get('inittex') !== '0';
  r.initTexture ??= t => {
    const image = t?.image;
    if (early && r._textures && t.version > 0 && image && image.complete !== false && image.length !== 0) r._textures.updateTexture(t);
  };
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
