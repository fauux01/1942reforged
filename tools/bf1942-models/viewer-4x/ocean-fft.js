// The simulated sea (WebGPU only, `?ocean=fft`; features/ocean-fft). Three
// scales of wave field, each a 256 x 256 patch that tiles, made by inverse FFT
// from a wind-sea and swell spectrum every frame on the GPU. water-look-tsl.js
// samples the patches for the surface's height and sideways push (vertex), its
// slope, the slopes' spread (for the sun glitter's width at any distance) and
// where crests fold (whitecaps).
//
// The spectrum, the time step and the FFT are adapted from web-ocean by
// Maksymilian Dendura (https://github.com/noniv/web-ocean, MIT licence):
// Copyright (c) 2026 Maksymilian Dendura. Permission is hereby granted, free of
// charge, to any person obtaining a copy of this software and associated
// documentation files (the "Software"), to deal in the Software without
// restriction, including without limitation the rights to use, copy, modify,
// merge, publish, distribute, sublicense, and/or sell copies of the Software,
// and to permit persons to whom the Software is furnished to do so, subject to
// the following conditions: The above copyright notice and this permission
// notice shall be included in all copies or substantial portions of the
// Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
// EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
// MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO
// EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES
// OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
// ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
// DEALINGS IN THE SOFTWARE.
//
// Cut for a game: 3 scales instead of 6, no foam map kept between frames, no
// sky or post. The textures are three.js DataArrayTextures (one layer a scale,
// with mips) that three creates and samples; this module writes them with its
// own compute passes on three's GPU device.
import * as THREE from './vendor/three.module.js';
import { GPU } from './gpu-renderer.js';

const PARAMS = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);

export const OCEAN_FFT = {
  on: GPU && PARAMS.get('ocean') !== '0' && PARAMS.get('water') !== 'retail',
  /** Samples across a patch. */
  N: 256,
  /** Metres across each scale's patch: swell, chop, ripples. */
  L: [512, 64, 8.5],
  /** Wind at 10 m (m/s) and the distance it has blown over (m). */
  wind: 8, fetch: 120e3,
  /** Swell: significant height (m), peak wavelength (m), how long-crested (cos^2s exponent), its angle off the wind. */
  swellHs: 0.9, swellLength: 85, swellSpread: 24, swellAngle: -0.35,
  /** Sideways push of the crests (sharper peaks, flatter troughs). */
  choppy: 0.95,
  /** Share of the waves' height and push the surface's vertices take (water-look-tsl.js): hulls and swimmers sit on a flat
   *  sea, so a full metre and a half of swell would bury a boat's side or float over it. */
  lift: 0.5,
  /** The sun glitter's strength (water-look-tsl.js). */
  glint: 6,
  /** Every frequency is a multiple of 2 pi / loop, so the sea repeats exactly after this many seconds. */
  loop: 600,
  seed: 1,
  /** Steps a second at most: a step is ~1 ms of GPU on an M-series Mac, and the waves move slowly enough for 30. */
  rate: 30,
};

const N = OCEAN_FFT.N, LOGN = Math.log2(N), C = 3;
const LEVELS = LOGN + 1;

const SIM_STRUCT = /* wgsl */ `
const N: u32 = ${N}u;
const PI: f32 = 3.14159265358979;
const GRAV: f32 = 9.81;
const SURF: f32 = 7.4e-5;
struct Sim {
  L: vec4f, kMin: vec4f, kMax: vec4f,
  wind: vec4f,   // U10, direction (rad), fetch, JONSWAP gamma
  swell: vec4f,  // Hs, direction (rad), peak omega, spreading exponent
  misc: vec4f,   // choppiness, short-wave cut (m), loop (s), seed
  timeP: vec4f,  // time
};
@group(0) @binding(0) var<uniform> S: Sim;
fn waveVec(x: u32, y: u32, L: f32) -> vec2f {
  let nx = select(i32(x), i32(x) - i32(N), x >= N / 2u);
  let ny = select(i32(y), i32(y) - i32(N), y >= N / 2u);
  return vec2f(f32(nx), f32(ny)) * (2.0 * PI / L);
}
fn omegaOf(k: f32) -> f32 { return sqrt(GRAV * k + SURF * k * k * k); }
fn dOmegaOf(k: f32) -> f32 { return (GRAV + 3.0 * SURF * k * k) / (2.0 * omegaOf(k)); }
fn cmul(a: vec2f, b: vec2f) -> vec2f { return vec2f(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
fn mulI(a: vec2f) -> vec2f { return vec2f(-a.y, a.x); }
`;

const SIM_INIT = SIM_STRUCT + /* wgsl */ `
@group(0) @binding(1) var<storage, read_write> h0: array<vec4f>;
fn pcgHash(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn rand01(s: u32) -> f32 { return (f32(pcgHash(s) >> 8u) + 0.5) / 16777216.0; }
fn gauss2(seed: u32) -> vec2f {
  let u1 = rand01(seed * 2u + 17u);
  let u2 = rand01(seed * 2u + 18u + pcgHash(seed));
  let r = sqrt(-2.0 * log(u1));
  let a = 2.0 * PI * u2;
  return r * vec2f(cos(a), sin(a));
}
fn wrapAngle(a: f32) -> f32 { return a - 2.0 * PI * floor((a + PI) / (2.0 * PI)); }
fn jonswap(w: f32, wp: f32, alpha: f32, gamma: f32) -> f32 {
  let sigma = select(0.09, 0.07, w <= wp);
  let d = (w - wp) / (sigma * wp);
  let q = wp / w;
  let q2 = q * q;
  return alpha * GRAV * GRAV / (w * w * w * w * w) * exp(-1.25 * q2 * q2) * pow(gamma, exp(-0.5 * d * d));
}
fn donelanBanner(theta: f32, w: f32, wp: f32) -> f32 {
  let ratio = w / wp;
  var beta: f32;
  if (ratio < 0.95) { beta = 2.61 * pow(ratio, 1.3); }
  else if (ratio < 1.6) { beta = 2.28 * pow(ratio, -1.3); }
  else { beta = pow(10.0, -0.4 + 0.8393 * exp(-0.567 * log(ratio * ratio))); }
  let sh = 1.0 / cosh(clamp(beta * theta, -20.0, 20.0));
  return beta / (2.0 * tanh(beta * PI)) * sh * sh;
}
fn cosSpread(theta: f32, s: f32) -> f32 {
  return sqrt(s + 0.25) / (2.0 * sqrt(PI)) * pow(abs(cos(theta * 0.5)), 2.0 * s);
}
fn spectrum(k: vec2f) -> f32 {
  let kl = length(k);
  let w = omegaOf(kl);
  let theta = atan2(k.y, k.x);
  let U = S.wind.x;
  let F = S.wind.z;
  var Sw = 0.0;
  if (U > 0.1) {
    let alpha = 0.076 * pow(U * U / (F * GRAV), 0.22);
    let wp = 22.0 * pow(GRAV * GRAV / (U * F), 1.0 / 3.0);
    Sw = jonswap(w, wp, alpha, S.wind.w) * donelanBanner(wrapAngle(theta - S.wind.y), w, wp);
  }
  if (S.swell.x > 0.001) {
    let ws = S.swell.z;
    let hs4 = S.swell.x * 0.25;
    let alphaS = hs4 * hs4 * 5.0 * ws * ws * ws * ws / (GRAV * GRAV) * (1.0 - 0.287 * log(6.0));
    Sw += jonswap(w, ws, alphaS, 6.0) * cosSpread(wrapAngle(theta - S.swell.y), S.swell.w);
  }
  Sw *= exp(-kl * kl * S.misc.y * S.misc.y);
  return Sw * dOmegaOf(kl) / kl;
}
fn amplitude(k: vec2f, c: u32) -> f32 {
  let kl = length(k);
  if (kl < 1e-5 || kl < S.kMin[c] || kl >= S.kMax[c]) { return 0.0; }
  let dk = 2.0 * PI / S.L[c];
  // The finest scale toned down: at full strength it reads as crumpled foil.
  return sqrt(max(spectrum(k), 0.0)) * dk * 0.5 * select(1.0, 0.8, c == 2u);
}
@compute @workgroup_size(16, 16, 1)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let c = id.z;
  let k = waveVec(id.x, id.y, S.L[c]);
  let mx = (N - id.x) % N;
  let my = (N - id.y) % N;
  let seed = u32(S.misc.w) * 7919u + c * 1000003u;
  let a = gauss2(seed + (id.y * N + id.x)) * amplitude(k, c);
  let b = gauss2(seed + (my * N + mx)) * amplitude(-k, c);
  h0[(c * N + id.y) * N + id.x] = vec4f(a, b.x, -b.y);
}
`;

const SIM_EVOLVE = SIM_STRUCT + /* wgsl */ `
@group(0) @binding(1) var<storage, read> h0: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> specA: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> specB: array<vec4f>;
@compute @workgroup_size(16, 16, 1)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let c = id.z;
  let idx = (c * N + id.y) * N + id.x;
  let k = waveVec(id.x, id.y, S.L[c]);
  let kl = length(k);
  if (kl < 1e-5) { specA[idx] = vec4f(0.0); specB[idx] = vec4f(0.0); return; }
  let w0 = 2.0 * PI / S.misc.z;
  let ph = floor(omegaOf(kl) / w0) * w0 * S.timeP.x;
  let e = vec2f(cos(ph), sin(ph));
  let H0 = h0[idx];
  let h = cmul(H0.xy, vec2f(e.x, -e.y)) + cmul(H0.zw, e);
  let ih = mulI(h);
  let lam = S.misc.x;
  let ik = 1.0 / kl;
  let Dx = ih * (lam * k.x * ik);
  let Dz = ih * (lam * k.y * ik);
  let jxz = h * (-lam * k.x * k.y * ik);
  let sx = ih * k.x;
  let sz = ih * k.y;
  let jxx = h * (-lam * k.x * k.x * ik);
  let jzz = h * (-lam * k.y * k.y * ik);
  specA[idx] = vec4f(Dx + mulI(Dz), h + mulI(jxz));
  specB[idx] = vec4f(sx + mulI(sz), jxx + mulI(jzz));
}
`;

const FFT_CORE = /* wgsl */ `
const N: u32 = ${N}u;
const LOGN: u32 = ${LOGN}u;
const PI: f32 = 3.14159265358979;
var<workgroup> wa: array<vec4f, ${N}>;
var<workgroup> wb: array<vec4f, ${N}>;
fn cmul(a: vec2f, b: vec2f) -> vec2f { return vec2f(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
fn bitrev(i: u32) -> u32 { return reverseBits(i) >> (32u - LOGN); }
fn butterflies(t: u32) {
  for (var s = 0u; s < LOGN; s++) {
    let half = 1u << s;
    let pos = t & (half - 1u);
    let i0 = ((t >> s) << (s + 1u)) + pos;
    let i1 = i0 + half;
    let ang = PI * f32(pos) / f32(half);
    let w = vec2f(cos(ang), sin(ang));
    let a0 = wa[i0]; let a1 = wa[i1];
    let b0 = wb[i0]; let b1 = wb[i1];
    let ta = vec4f(cmul(a1.xy, w), cmul(a1.zw, w));
    let tb = vec4f(cmul(b1.xy, w), cmul(b1.zw, w));
    wa[i0] = a0 + ta; wa[i1] = a0 - ta;
    wb[i0] = b0 + tb; wb[i1] = b0 - tb;
    workgroupBarrier();
  }
}
`;

const FFT_ROWS = FFT_CORE + /* wgsl */ `
@group(0) @binding(0) var<storage, read> inA: array<vec4f>;
@group(0) @binding(1) var<storage, read> inB: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> outA: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> outB: array<vec4f>;
@compute @workgroup_size(${N / 2})
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) t: u32) {
  let base = (wg.z * N + wg.x) * N;
  let e0 = t;
  let e1 = t + N / 2u;
  wa[bitrev(e0)] = inA[base + e0]; wa[bitrev(e1)] = inA[base + e1];
  wb[bitrev(e0)] = inB[base + e0]; wb[bitrev(e1)] = inB[base + e1];
  workgroupBarrier();
  butterflies(t);
  outA[base + e0] = wa[e0]; outA[base + e1] = wa[e1];
  outB[base + e0] = wb[e0]; outB[base + e1] = wb[e1];
}
`;

// Columns, then the three textures: disp (Dx, height, Dz, jxz), deriv (dh/dx, dh/dz, jxx, jzz), mom (the slopes' squares).
const FFT_COLS = FFT_CORE + /* wgsl */ `
@group(0) @binding(0) var<storage, read> inA: array<vec4f>;
@group(0) @binding(1) var<storage, read> inB: array<vec4f>;
@group(0) @binding(2) var dispOut: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(3) var derivOut: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(4) var momOut: texture_storage_2d_array<rgba16float, write>;
fn emit(x: u32, y: u32, c: u32, a: vec4f, b: vec4f) {
  let p = vec2u(x, y);
  textureStore(dispOut, p, c, vec4f(a.x, a.z, a.y, a.w));
  textureStore(derivOut, p, c, b);
  textureStore(momOut, p, c, vec4f(b.x * b.x, b.y * b.y, b.x * b.y, 0.0));
}
@compute @workgroup_size(${N / 2})
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) t: u32) {
  let x = wg.x;
  let c = wg.z;
  let e0 = t;
  let e1 = t + N / 2u;
  let i0 = (c * N + e0) * N + x;
  let i1 = (c * N + e1) * N + x;
  wa[bitrev(e0)] = inA[i0]; wa[bitrev(e1)] = inA[i1];
  wb[bitrev(e0)] = inB[i0]; wb[bitrev(e1)] = inB[i1];
  workgroupBarrier();
  butterflies(t);
  emit(x, e0, c, wa[e0], wb[e0]);
  emit(x, e1, c, wa[e1], wb[e1]);
}
`;

// A box filter per mip. The moments' mean is the slopes' mean square, so a far pixel knows how rough its patch is.
const SIM_MIPS = /* wgsl */ `
@group(0) @binding(0) var srcA: texture_2d_array<f32>;
@group(0) @binding(1) var srcB: texture_2d_array<f32>;
@group(0) @binding(2) var srcC: texture_2d_array<f32>;
@group(0) @binding(3) var dstA: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(4) var dstB: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(5) var dstC: texture_storage_2d_array<rgba16float, write>;
fn box(t: texture_2d_array<f32>, p: vec2i, l: u32) -> vec4f {
  return 0.25 * (textureLoad(t, p, l, 0) + textureLoad(t, p + vec2i(1, 0), l, 0) +
                 textureLoad(t, p + vec2i(0, 1), l, 0) + textureLoad(t, p + vec2i(1, 1), l, 0));
}
@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(dstA);
  if (id.x >= size.x || id.y >= size.y) { return; }
  let p = vec2i(id.xy) * 2;
  textureStore(dstA, id.xy, id.z, box(srcA, p, id.z));
  textureStore(dstB, id.xy, id.z, box(srcB, p, id.z));
  textureStore(dstC, id.xy, id.z, box(srcC, p, id.z));
}
`;

let active = null;
/** The page's sea, once made (water-look-tsl.js reads it when it builds the water). */
export const activeOcean = () => active;

export function createOceanFft(renderer) {
  const device = renderer.backend?.device;
  if (!device || !renderer._textures) return null;
  const P = OCEAN_FFT;
  const make = (name, layers) => {
    const t = layers ? new THREE.DataArrayTexture(null, N, N, layers) : new THREE.DataTexture(null, N, N);
    t.name = 'ocean ' + name;
    t.type = THREE.HalfFloatType;
    t.format = THREE.RGBAFormat;
    t.colorSpace = THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    // A storage texture to three: made with STORAGE_BINDING and all its mips, never uploaded to; this file writes it.
    t.isStorageTexture = true;
    renderer._textures.updateTexture(t);
    return t;
  };
  const textures = ['disp', 'deriv', 'mom'].map(name => make(name, C));
  // The vertex stage's copies of the two largest scales' displacement: r169 reads a texture there by textureLoad on a
  // plain 2D texture only (an array layer and a sampler are both lost).
  const dispV = [0, 1].map(c => make('disp ' + c));
  const gpu = textures.map(t => renderer.backend.get(t).texture);
  const gpuV = dispV.map(t => renderer.backend.get(t).texture);
  if ([...gpu, ...gpuV].some(g => !g || g.mipLevelCount !== LEVELS)) { console.warn('ocean-fft: textures not made as expected', gpu); return null; }

  const pipe = (code, label) => device.createComputePipeline({ label, layout: 'auto', compute: { module: device.createShaderModule({ label, code }), entryPoint: 'main' } });
  const pInit = pipe(SIM_INIT, 'ocean init'), pEvolve = pipe(SIM_EVOLVE, 'ocean evolve');
  const pRows = pipe(FFT_ROWS, 'ocean fft rows'), pCols = pipe(FFT_COLS, 'ocean fft cols'), pMips = pipe(SIM_MIPS, 'ocean mips');

  const cells = C * N * N * 16;
  const buf = (label) => device.createBuffer({ label, size: cells, usage: GPUBufferUsage.STORAGE });
  const h0 = buf('ocean h0'), sA = buf('ocean A'), sB = buf('ocean B'), tA = buf('ocean A2'), tB = buf('ocean B2');
  const simF = new Float32Array(28);
  const uni = device.createBuffer({ label: 'ocean sim', size: simF.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

  const view = (g, level) => g.createView({ dimension: '2d-array', baseMipLevel: level, mipLevelCount: 1 });
  const bg = (p, entries) => device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: entries.map((resource, binding) => ({ binding, resource: resource.size !== undefined && resource.usage !== undefined ? { buffer: resource } : resource })) });
  const gInit = bg(pInit, [uni, h0]);
  const gEvolve = bg(pEvolve, [uni, h0, sA, sB]);
  const gRows = bg(pRows, [sA, sB, tA, tB]);
  const gCols = bg(pCols, [tA, tB, view(gpu[0], 0), view(gpu[1], 0), view(gpu[2], 0)]);
  const gMips = [];
  for (let l = 1; l < LEVELS; l++) gMips.push(bg(pMips, [view(gpu[0], l - 1), view(gpu[1], l - 1), view(gpu[2], l - 1), view(gpu[0], l), view(gpu[1], l), view(gpu[2], l)]));

  let windAngle = 0, needInit = true, last = -1e9;
  function writeStatic() {
    for (let c = 0; c < C; c++) {
      const L = P.L[c];
      simF[c] = L;
      simF[4 + c] = c === 0 ? Math.PI / L : (2 * Math.PI * 6) / L;
      simF[8 + c] = c < C - 1 ? (2 * Math.PI * 6) / P.L[c + 1] : (Math.PI * N / L) * 0.98;
    }
    for (let c = 1; c < C; c++) simF[4 + c] = simF[8 + c - 1];
    simF[12] = P.wind; simF[13] = windAngle; simF[14] = P.fetch; simF[15] = 3.3;
    simF[16] = P.swellHs; simF[17] = windAngle + P.swellAngle; simF[18] = Math.sqrt(9.81 * 2 * Math.PI / P.swellLength); simF[19] = P.swellSpread;
    simF[20] = P.choppy; simF[21] = 0.0012; simF[22] = P.loop; simF[23] = P.seed;
  }

  function step(time) {
    if (!needInit && time - last < 1 / P.rate - 0.002) return;
    last = time;
    simF[24] = time % P.loop;
    if (needInit) writeStatic();
    device.queue.writeBuffer(uni, 0, simF);
    const enc = device.createCommandEncoder({ label: 'ocean' });
    const cp = enc.beginComputePass({ label: 'ocean' });
    if (needInit) { cp.setPipeline(pInit); cp.setBindGroup(0, gInit); cp.dispatchWorkgroups(N / 16, N / 16, C); needInit = false; }
    cp.setPipeline(pEvolve); cp.setBindGroup(0, gEvolve); cp.dispatchWorkgroups(N / 16, N / 16, C);
    cp.setPipeline(pRows); cp.setBindGroup(0, gRows); cp.dispatchWorkgroups(N, 1, C);
    cp.setPipeline(pCols); cp.setBindGroup(0, gCols); cp.dispatchWorkgroups(N, 1, C);
    cp.setPipeline(pMips);
    for (let l = 1; l < LEVELS; l++) {
      const s = Math.max(1, N >> l);
      cp.setBindGroup(0, gMips[l - 1]);
      cp.dispatchWorkgroups(Math.ceil(s / 8), Math.ceil(s / 8), C);
    }
    cp.end();
    for (let c = 0; c < 2; c++) for (let l = 0; l < LEVELS; l++) {
      const s = Math.max(1, N >> l);
      enc.copyTextureToTexture({ texture: gpu[0], mipLevel: l, origin: { x: 0, y: 0, z: c } }, { texture: gpuV[c], mipLevel: l }, { width: s, height: s, depthOrArrayLayers: 1 });
    }
    device.queue.submit([enc.finish()]);
  }

  return active = {
    step,
    disp: textures[0], deriv: textures[1], mom: textures[2],
    /** The two largest scales' displacement as plain 2D textures, for the vertex stage. */
    dispV,
    /** Metres across each scale's patch, and 1 / that. */
    L: P.L.slice(), invL: P.L.map(l => 1 / l),
    /** The wind the waves run before, world x, z (the level's water scroll direction). Restarts the spectrum. */
    setWind(x, z) { windAngle = Math.atan2(z, x); needInit = true; },
    dispose() { for (const t of [...textures, ...dispV]) t.dispose(); for (const b of [h0, sA, sB, tA, tB, uni]) b.destroy(); },
  };
}
