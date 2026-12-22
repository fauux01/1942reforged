// The post chain on WebGPU (features/webgpu-renderer): post-fx.js's final
// grade (`COMPOSITE`), its bloom, its motion blur (MOTION_BLUR) and the
// occlusion with the blasts' shadows (GFX_AO, GFX_BLUR, GFX_APPLY) and the
// volumetric fog (GFX_VOL, volume-fog-tsl.js) as TSL. The level's look (GRADES)
// the same, with the scope's glass and the suppression's blur.
import * as THREE from './vendor/three.module.js';
import { GRADES, gradeFor, MOTION_BLUR, FP_VIGNETTE } from './post-fx.js';
import { COLOR_DEFAULTS, createColorGrade } from './color-grade.js';
import { installGpuFog } from './fog-tsl.js';
import { setGroundFog, setGroundUnderEye, tunedLightLevel, holdGroundFog, holdNearHaze } from './ground-fog-tsl.js';
import { createVolumeFog } from './volume-fog-tsl.js';
import { GFX, applyLevelRow } from './gfx-lab.js';
import { flashSlots, FLASH } from './combat-light.js';
import { UNDERWATER } from './underwater.js';
import { createHeatWarp } from './heat-warp-tsl.js';

/** `levelName()`: the level's name once it is up ('' before). Returns `{ render() }`. */
export function createGpuPost(renderer, scene, camera, levelName) {
  const {
    QuadMesh, NodeMaterial, texture, Fn, float, vec3, vec4, uniform, screenUV, mix, clamp, dot, smoothstep, length, pow, step, vec2,
    neutralToneMapping, sRGBToLinearSRGB, positionView,
  } = THREE;
  // The world into a half-float target by hand, then one screen quad: the
  // PassNode's nested render drew nothing once a game was deployed.
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  // The height haze reads the world's view depth, drawn again into a float target by an override material
  // (a depth texture and an MRT attachment both read 0 here, see the README), the way the sun shadow draws its map.
  const dbg = new URLSearchParams(location.search).get('gpufog');
  const haze = dbg !== null && dbg !== '0';
  const target = new THREE.RenderTarget(Math.max(1, size.x), Math.max(1, size.y), { type: THREE.HalfFloatType, samples: renderer.samples });
  target.depthBuffer = true;
  // Match the world's depth to its color target. With MSAA, WebGPU cannot resolve depth, so it is
  // read per sample (`texture_depth_multisampled_2d`), as three's own PassNode does. Read needs vendor/three.webgpu.js's
  // non-filtering sampler patch.
  target.depthTexture = new THREE.DepthTexture(Math.max(1, size.x), Math.max(1, size.y));
  target.depthTexture.type = THREE.FloatType;
  target.depthTexture.isMultisampleRenderTargetTexture = target.samples > 1;
  let depthRT = null, depthMat = null;
  if (haze) {
    depthRT = new THREE.RenderTarget(Math.max(1, size.x), Math.max(1, size.y), { type: THREE.FloatType, depthBuffer: true, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
    depthMat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    // Debug with gpufog=depth; CPU readback of this target is unreliable.
    depthMat.colorNode = vec4(positionView.z.negate(), 0, 0, 1);
    depthMat.fog = false;
  }
  // The quad's own camera is not the player's, so the world camera's numbers ride in as uniforms.
  const eyePos = uniform(new THREE.Vector3()).onRenderUpdate((_, s) => { s.value.setFromMatrixPosition(camera.matrixWorld); });
  const uwFilter = uniform(new THREE.Vector4()); // underwater.js's colour filter (rgb, how much), set per frame
  const invProj = uniform(new THREE.Matrix4()).onRenderUpdate((_, s) => { s.value.copy(camera.projectionMatrixInverse); });
  const camWorld = uniform(new THREE.Matrix4()).onRenderUpdate((_, s) => { s.value.copy(camera.matrixWorld); });
  // The scene's fog node (distance, Berlin's height haze, the ground fog); `?gpufog` moves the height haze into this pass instead.
  const fogs = installGpuFog(scene, { sceneFog: !haze });
  const quadMaterial = new NodeMaterial();
  const quad = new QuadMesh(quadMaterial);

  let grade = GRADES.neutral, name = null, groundKey = '';
  const live = (get) => uniform(get()).onRenderUpdate(() => get());
  const g = () => grade;
  const exposure = live(() => g().exposure), saturation = live(() => g().saturation), contrast = live(() => g().contrast);
  // The lab's bloom gain and threshold, as WebGL's default (enhanced graphics) has them: `GFX.on` is false on WebGPU
  // (map.html BF_GFX_DEFAULT), which left the bloom at the grade's bare values, about 12 levels dimmer on bright sand.
  const warmth = live(() => g().warmth), vignette = live(() => g().vignette), bloomK = live(() => g().bloom * GFX.bloomGain); // GFX_LOOK: always so here
  const lift = uniform(new THREE.Vector3()).onRenderUpdate((_, s) => { s.value.fromArray(g().lift); });
  const gain = uniform(new THREE.Vector3(1, 1, 1)).onRenderUpdate((_, s) => { s.value.fromArray(g().gain); });

  // Set by the page each frame: suppression.js (suppress), cockpit-motion.js (gLoad), ads-focus.js (adsEdge), the
  // first-person view and a carried MG 42's fire (fpView, fpVignetteExtra: post-fx.js FP_VIGNETTE).
  const fx = { suppress: 0, gLoad: 0, adsEdge: 0, fpView: false, fpVignetteExtra: 0, scope: null };
  // The player's look for this map (color-grade.js, the same saved row as WebGL's: `?colortune=1` edits it), its film
  // grade and lens; and the first-person vignette, eased toward its want in `finish` as post-fx.js `fx.end` does.
  let colorStorage;
  try { colorStorage = globalThis.localStorage; } catch { /* private window */ }
  const colorDefaults = { ...COLOR_DEFAULTS, fpAmount: FP_VIGNETTE.on ? FP_VIGNETTE.strength : 0 };
  const color = createColorGrade({ storage: colorStorage, defaults: colorDefaults });
  const lens = () => color.bypass ? colorDefaults : color.settings;
  const hexRGB = (hex, a, s) => { const n = parseInt(hex.slice(1), 16); s.value.set((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, a); };
  const cStrength = uniform(0).onRenderUpdate((_, s) => { s.value = color.bypass ? 0 : color.settings.strength; });
  const cTone = uniform(new THREE.Vector4()).onRenderUpdate((_, s) => { const k = color.settings; s.value.set(k.exposure, k.contrast, k.saturation, k.vibrance); });
  const cBalance = uniform(new THREE.Vector3()).onRenderUpdate((_, s) => { const k = color.settings; s.value.set(k.warmth, k.tint, k.fade); });
  // Hex colours are display values, not THREE.Color's auto-linearized RGB.
  const cShadows = uniform(new THREE.Vector4()).onRenderUpdate((_, s) => hexRGB(color.settings.shadowColor, color.settings.shadows, s));
  const cHighs = uniform(new THREE.Vector4()).onRenderUpdate((_, s) => hexRGB(color.settings.highlightColor, color.settings.highlights, s));
  const fpShape = uniform(new THREE.Vector2(0.42, 0.63)).onRenderUpdate((_, s) => { s.value.set(lens().fpRadius, lens().fpSoftness); });
  const vigMul = uniform(1).onRenderUpdate((_, s) => { s.value = lens().vignette; });
  const fpVig = uniform(0);
  let fpVigAt = performance.now();
  const adsU = uniform(0).onRenderUpdate((_, s) => { s.value = Math.max(0, Math.min(1, fx.adsEdge || 0)); });
  const texelU = uniform(new THREE.Vector2(1, 1)).onRenderUpdate((_, s) => { s.value.set(1 / target.width, 1 / target.height); });
  const supp = uniform(0).onRenderUpdate((_, s) => { s.value = fx.suppress; });
  const gl = uniform(0).onRenderUpdate((_, s) => { s.value = fx.gLoad; });
  const sceneTex = texture(target.texture);
  // Keep a non-finite HDR sample from spreading through the filter pyramids.
  // Test exponent bits since fast-math can optimize away NaN comparisons.
  const finiteRGB = THREE.wgslFn(`
fn finiteRGB(c: vec3f) -> vec3f {
  let exponent = bitcast<vec3u>(c) & vec3u(0x7f800000u);
  return select(c, vec3f(0.0), exponent == vec3u(0x7f800000u));
}`);
  // post-fx.js BRIGHT: capped at twice white, and only what is over the threshold (soft knee 0.25).
  // BloomNode's own high pass keeps a whole pixel once over it, so its threshold is 0 here.
  const bloomThr = live(() => g().bloomThreshold * GFX.bloomThreshold);
  const brightIn = Fn(() => {
    const c = clamp(finiteRGB(sceneTex.rgb), 0, 2);
    const l = THREE.max(c.r, THREE.max(c.g, c.b));
    const k = clamp(l.sub(bloomThr).add(0.25).div(0.5), 0, 1);
    const w = THREE.max(k.mul(k).mul(0.25), l.sub(bloomThr)).div(THREE.max(l, 1e-4));
    return vec4(c.mul(THREE.max(w, 0)), 1);
  })();
  // post-fx.js's bloom, the same chain: the bright pass at half size, four 5-tap halvings, four 8-tap tents back up, each
  // level added in at weight 1 (the dual filter); `bloomK` carries the grade's strength. three's BloomNode spread its
  // widest levels much further: on lit sand it added what WebGL's does (+15 against +13), inside a bunker's shadow at
  // Tobruk +28 against +2. Every loop here is a JS constant.
  const BLOOM_LEVELS = 4;
  const bloomOpts = { type: THREE.HalfFloatType };
  const brightRT = new THREE.RenderTarget(1, 1, bloomOpts);
  const downRT = Array.from({ length: BLOOM_LEVELS }, () => new THREE.RenderTarget(1, 1, bloomOpts));
  const upRT = Array.from({ length: BLOOM_LEVELS }, () => new THREE.RenderTarget(1, 1, bloomOpts));
  const bloomSpread = live(() => g().bloomRadius); // WebGL's tent reach, in half texels of the level below
  const brightMat = new NodeMaterial();
  brightMat.fragmentNode = brightIn;
  const tap = (src, o, w = 1) => texture(src.texture, THREE.uv().add(o)).rgb.mul(w);
  // post-fx.js DOWN (5 taps, a half step out) and UP (an 8-tap tent, `spread` half steps out, `base` added in).
  const halve = (rt, src) => {
    const t = uniform(new THREE.Vector2()), m = new NodeMaterial();
    const avg = tap(src, vec2(0), 4).add(tap(src, t.mul(vec2(-1, -1)))).add(tap(src, t.mul(vec2(1, -1))))
      .add(tap(src, t.mul(vec2(-1, 1)))).add(tap(src, t.mul(vec2(1, 1)))).div(8);
    m.fragmentNode = vec4(src === target ? finiteRGB(avg) : avg, 1);
    return { rt, src, t, m };
  };
  const tentUp = (rt, src, base, spread) => {
    const t = uniform(new THREE.Vector2()), m = new NodeMaterial();
    const o = t.mul(spread);
    const sum = [[-2, 0, 1], [-1, 1, 2], [0, 2, 1], [1, 1, 2], [2, 0, 1], [1, -1, 2], [0, -2, 1], [-1, -1, 2]]
      .reduce((c, [x, y, w]) => c.add(tap(src, o.mul(vec2(x, y)), w)), vec3(0)).div(12);
    m.fragmentNode = vec4(base ? sum.add(texture(base.texture, THREE.uv()).rgb) : sum, 1);
    return { rt, src, t, m };
  };
  const downPass = downRT.map((rt, i) => halve(rt, i ? downRT[i - 1] : brightRT));
  const upPass = upRT.map((rt, i) => tentUp(rt, i === BLOOM_LEVELS - 1 ? downRT[i] : upRT[i + 1], i ? downRT[i - 1] : brightRT, bloomSpread));
  const bloomQuad = new QuadMesh(brightMat);
  function runBloom() {
    const bw = Math.max(1, target.width >> 1), bh = Math.max(1, target.height >> 1);
    if (brightRT.width !== bw || brightRT.height !== bh) {
      brightRT.setSize(bw, bh);
      let w = bw, h = bh;
      for (let i = 0; i < BLOOM_LEVELS; i++) {
        w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
        downRT[i].setSize(w, h);
        upRT[i].setSize(i ? downRT[i - 1].width : bw, i ? downRT[i - 1].height : bh);
      }
    }
    for (const p of [...downPass, ...upPass]) p.t.value.set(0.5 / p.src.width, 0.5 / p.src.height);
    renderer.setRenderTarget(brightRT); bloomQuad.material = brightMat; bloomQuad.render(renderer);
    for (const p of downPass) { renderer.setRenderTarget(p.rt); bloomQuad.material = p.m; bloomQuad.render(renderer); }
    for (let i = BLOOM_LEVELS - 1; i >= 0; i--) { renderer.setRenderTarget(upPass[i].rt); bloomQuad.material = upPass[i].m; bloomQuad.render(renderer); }
  }
  const glow = texture(upRT[0].texture);

  // post-fx.js `blurScene`: the frame down to a sixteenth and back up to a quarter, the same dual filter, for the
  // suppression's, the G tunnel's and a sniper scope's soft parts. Only on a frame that shows one (`blurOn`).
  const sbDown = Array.from({ length: 4 }, () => new THREE.RenderTarget(1, 1, bloomOpts));
  const sbUp = Array.from({ length: 2 }, () => new THREE.RenderTarget(1, 1, bloomOpts));
  const sbDownPass = sbDown.map((rt, i) => halve(rt, i ? sbDown[i - 1] : target));
  const sbUpPass = sbUp.map((rt, i) => tentUp(rt, i === sbUp.length - 1 ? sbDown[sbDown.length - 1] : sbUp[i + 1], null, float(1)));
  const blurOn = uniform(0);
  function runSceneBlur() {
    sbDown.forEach((t, i) => { const w = Math.max(1, target.width >> (i + 1)), h = Math.max(1, target.height >> (i + 1)); if (t.width !== w || t.height !== h) t.setSize(w, h); });
    sbUp.forEach((t, i) => { const w = Math.max(1, target.width >> (i + 2)), h = Math.max(1, target.height >> (i + 2)); if (t.width !== w || t.height !== h) t.setSize(w, h); });
    for (const p of [...sbDownPass, ...sbUpPass]) p.t.value.set(0.5 / p.src.width, 0.5 / p.src.height);
    for (const p of sbDownPass) { renderer.setRenderTarget(p.rt); bloomQuad.material = p.m; bloomQuad.render(renderer); }
    for (let i = sbUpPass.length - 1; i >= 0; i--) { renderer.setRenderTarget(sbUpPass[i].rt); bloomQuad.material = sbUpPass[i].m; bloomQuad.render(renderer); }
  }
  // scope-feel.js through post-fx.js: a sniper scope's glass. scopeA share, the window's middle (uv, rows top-down here),
  // its radius (screen heights); scopeB barrel stretch, colour fringe, edge blur, focus on; scopeM the walk's softness.
  // The focus (post-fx.js SCOPE_FOCUS): how soft the world is by its distance, off the world's depth at a quarter size,
  // in `render` before the near passes draw over it.
  const scopeA = uniform(new THREE.Vector4(0, 0.5, 0.5, 1)), scopeB = uniform(new THREE.Vector4()), scopeM = uniform(0);
  const focusRT = new THREE.RenderTarget(1, 1, bloomOpts);
  const focusCam = uniform(new THREE.Vector4()), focusNF = uniform(new THREE.Vector2());
  const focusMat = new NodeMaterial();
  focusMat.fragmentNode = Fn(() => {
    const d = texture(target.depthTexture, THREE.uv()).r;
    const z = focusCam.x.mul(focusCam.y).div(focusCam.y.sub(focusCam.x).mul(d).sub(focusCam.y));
    return vec4(float(1).sub(smoothstep(focusNF.x, focusNF.y, z.negate())), 0, 0, 1);
  })();
  let focusFresh = false;
  function scopeFocus() {
    const sc = fx.scope;
    if (!sc || !(sc.share > 0.01) || !(sc.far > 0) || !camera.isPerspectiveCamera) return;
    const qw = Math.max(1, target.width >> 2), qh = Math.max(1, target.height >> 2);
    if (focusRT.width !== qw || focusRT.height !== qh) focusRT.setSize(qw, qh);
    focusCam.value.set(camera.near, camera.far, camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
    focusNF.value.set(sc.near, sc.far);
    renderer.setRenderTarget(focusRT); bloomQuad.material = focusMat; bloomQuad.render(renderer);
    focusFresh = true;
  }

  // The eye (gfx-lab.js GFX.eyes, post-fx.js METER / ADAPT), all on the GPU as on WebGL (readback returns zeros here): the
  // frame's log luminance on a 16x16 grid, then a 1x1 pass that bins it, takes the mean of the cells ranked `low`..`high`
  // and eases the exposure toward what that asks, ping-ponged between two targets.
  // Seated in a vehicle's first-person view (`fx.eyeNear`, metres), what is nearer is left out of the reading, as WebGL's
  // METER: each cell r the log of its far reads (else of all four), g the share of its reads that are far, b the log of all.
  const EYE = 16, BINS = 48, LMIN = -9, LMAX = 3, EYE_FAR_MIN = 0.08;
  const eyeCam = uniform(new THREE.Vector4()), eyeNear = uniform(0);
  const tiny = (n) => new THREE.RenderTarget(n, n, { type: THREE.FloatType, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
  const meterRT = tiny(EYE), eyeRT = [tiny(1), tiny(1)];
  let eyeIndex = 0;
  const meterMat = new NodeMaterial();
  meterMat.fragmentNode = Fn(() => {
    const q = 0.25 / EYE;
    let sum = float(0), farSum = float(0), farN = float(0);
    for (const [ox, oy] of [[-q, -q], [q, -q], [-q, q], [q, q]]) {
      const at = THREE.uv().add(vec2(ox, oy));
      const cc = texture(target.texture, at).rgb;
      const l = THREE.log(THREE.max(dot(clamp(cc, 0, 64), vec3(0.2126, 0.7152, 0.0722)), 1e-4));
      // Far: past the cut, or the sky, or no cut at all.
      const d = texture(target.depthTexture, at).r;
      const z = eyeCam.x.mul(eyeCam.y).div(eyeCam.y.sub(eyeCam.x).mul(d).sub(eyeCam.y)).negate();
      const far = THREE.select(eyeNear.lessThanEqual(0).or(d.greaterThanEqual(0.999999)).or(z.greaterThan(eyeNear)), float(1), float(0));
      sum = sum.add(l); farSum = farSum.add(l.mul(far)); farN = farN.add(far);
    }
    const all4 = sum.mul(0.25);
    return vec4(THREE.select(farN.greaterThan(0), farSum.div(THREE.max(farN, 1)), all4), farN.mul(0.25), all4, 1);
  })();
  const meterQuad = new QuadMesh(meterMat);
  // x log of the key, y strength, z frame seconds, w reset; x log floor, y log ceiling, z into the dark (s), w into the light;
  // band low, high, dead zone.
  const eyeA = uniform(new THREE.Vector4()), eyeB = uniform(new THREE.Vector4()), eyeC = uniform(new THREE.Vector4());
  // The uv given at creation, not by `.uv()`, which clones the node: these two swap their texture each frame.
  const prevTex = texture(eyeRT[0].texture, vec2(0.5)), eyeTex = texture(eyeRT[1].texture, vec2(0.5));
  // The histogram, one bin a pixel (r its weight, g its weighted log luminance, b the far share of the whole grid).
  // Local mod (features/bot-fight-performance, 2026-12-21): the 1x1 pass used to do all 48 x 256 reads itself, one
  // GPU thread through 12,500 dependent texture reads, about 4 ms a frame on Gavutu at night. Here they run side by
  // side and the 1x1 pass reads 48 texels.
  const binRT = new THREE.RenderTarget(BINS, 1, { type: THREE.FloatType, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
  const binMat = new NodeMaterial();
  binMat.fragmentNode = Fn(() => {
    const { Loop, If, floor, select } = THREE;
    const cells = EYE * EYE, span = LMAX - LMIN;
    const cellUv = j => vec2(float(j).mod(EYE).add(0.5), floor(float(j).div(EYE)).add(0.5)).div(EYE);
    const bin = floor(THREE.uv().x.mul(BINS));
    // How much of the view is past the near cut: enough, and each cell weighs by its far share and reads its far
    // luminance; too little, and every cell counts whole.
    const farTotal = float(0).toVar();
    Loop({ start: 0, end: cells, type: 'int', name: 'fcell' }, ({ fcell }) => { farTotal.addAssign(texture(meterRT.texture, cellUv(fcell)).g); });
    const byFar = farTotal.greaterThanEqual(EYE_FAR_MIN * cells).toVar();
    const n = float(0).toVar(), sm = float(0).toVar();
    Loop({ start: 0, end: cells, type: 'int', name: 'cell' }, ({ cell: j }) => {
      const m = texture(meterRT.texture, cellUv(j));
      const w = select(byFar, m.g, float(1));
      const l = clamp(select(byFar, m.r, m.b), LMIN, LMAX);
      const b = clamp(floor(l.sub(LMIN).div(span).mul(BINS)), 0, BINS - 1);
      If(b.equal(bin), () => { n.addAssign(w); sm.addAssign(l.mul(w)); });
    });
    return vec4(n, sm, farTotal, 1);
  })();
  const binQuad = new QuadMesh(binMat);
  const adaptMat = new NodeMaterial();
  adaptMat.fragmentNode = Fn(() => {
    const { Loop, If, exp, sign, abs, select } = THREE;
    const cells = EYE * EYE;
    const binUv = i => vec2(float(i).add(0.5).div(BINS), 0.5);
    const farTotal = texture(binRT.texture, binUv(0)).b;
    const byFar = farTotal.greaterThanEqual(EYE_FAR_MIN * cells).toVar();
    const total = select(byFar, farTotal, float(cells));
    const lo = eyeC.x.mul(total), hi = eyeC.y.mul(total);
    const seen = float(0).toVar(), acc = float(0).toVar(), taken = float(0).toVar();
    Loop({ start: 0, end: BINS, type: 'int', name: 'bin' }, ({ bin }) => {
      const h = texture(binRT.texture, binUv(bin));
      const n = h.r, sm = h.g;
      If(n.greaterThan(0), () => {
        const part = THREE.max(0, THREE.min(seen.add(n), hi).sub(THREE.max(seen, lo)));
        acc.addAssign(part.mul(sm).div(n));
        taken.addAssign(part);
      });
      seen.addAssign(n);
    });
    const average = acc.div(THREE.max(taken, 1));
    const targetL = clamp(eyeA.y.mul(eyeA.x.sub(average)), eyeB.x, eyeB.y);
    const now = select(eyeA.w.greaterThan(0.5), targetL, prevTex.r).toVar();
    const gap = targetL.sub(now);
    const move = sign(gap).mul(THREE.max(abs(gap).sub(eyeC.z), 0));
    const tau = select(gap.greaterThan(0), eyeB.z, eyeB.w);
    return vec4(now.add(move.mul(float(1).sub(exp(eyeA.z.negate().div(THREE.max(tau, 1e-3)))))), average, targetL, 1);
  })();
  const adaptQuad = new QuadMesh(adaptMat);
  const eye = { reset: true, last: 0, at: new THREE.Vector3(), pos: new THREE.Vector3() };
  const eyeOn = uniform(0);
  function adaptEye() {
    const e = GFX.eyes, now = performance.now() / 1000;
    eyeOn.value = e.on ? 1 : 0;
    if (!e.on) { eye.reset = true; eye.last = now; return; }
    const dt = Math.min(0.1, Math.max(0, now - (eye.last || now)));
    eye.last = now;
    camera.getWorldPosition(eye.pos);
    if (eye.pos.distanceTo(eye.at) > 25) eye.reset = true;
    eye.at.copy(eye.pos);
    const prev = renderer.getRenderTarget();
    eyeCam.value.set(camera.near, camera.far, camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
    eyeNear.value = fx.eyeNear > 0 ? fx.eyeNear : 0;
    renderer.setRenderTarget(meterRT);
    meterQuad.render(renderer);
    renderer.setRenderTarget(binRT);
    binQuad.render(renderer);
    prevTex.value = eyeRT[eyeIndex].texture;
    eyeIndex ^= 1;
    eyeA.value.set(Math.log(e.key * tunedLightLevel()), e.strength, dt, eye.reset ? 1 : 0);
    eyeB.value.set(Math.log(e.min), Math.log(e.max), e.dark, e.light);
    eyeC.value.set(e.low, e.high, e.hold, 0);
    renderer.setRenderTarget(eyeRT[eyeIndex]);
    adaptQuad.render(renderer);
    renderer.setRenderTarget(prev);
    eyeTex.value = eyeRT[eyeIndex].texture;
    eye.reset = false;
  }
  const eyeK = THREE.select(eyeOn.greaterThan(0.5), THREE.exp(eyeTex.r), 1);

  const toSRGB = c => mix(c.mul(12.92), pow(c, vec3(1 / 2.4)).mul(1.055).sub(0.055), step(0.0031308, c));
  // color-grade.js COLOR_GLSL `filmGrade`, after the map's grade, in display space. Strength 0 gives the source back.
  const filmGrade = source => {
    let c = THREE.max(source, vec3(0));
    const lin = mix(c.div(12.92), pow(c.add(0.055).div(1.055), vec3(2.4)), step(0.04045, c));
    c = toSRGB(lin.mul(THREE.exp2(cTone.x)));
    c = c.mul(vec3(cBalance.x.mul(0.18).add(cBalance.y.mul(0.06)).add(1), float(1).sub(cBalance.y.mul(0.12)),
      float(1).sub(cBalance.x.mul(0.18)).add(cBalance.y.mul(0.06))));
    c = c.sub(0.5).mul(cTone.y).add(0.5);
    const l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    const chroma = THREE.max(c.r, THREE.max(c.g, c.b)).sub(THREE.min(c.r, THREE.min(c.g, c.b)));
    const sat = cTone.z.mul(float(1).add(cTone.w.mul(float(1).sub(clamp(chroma, 0, 1)))));
    c = mix(vec3(l), c, sat);
    c = c.mul(vec3(1).add(cShadows.rgb.mul(2).sub(1).mul(cShadows.a).mul(float(1).sub(smoothstep(0.15, 0.65, l)))));
    c = c.mul(vec3(1).add(cHighs.rgb.mul(2).sub(1).mul(cHighs.a).mul(smoothstep(0.35, 0.9, l))));
    c = mix(c, vec3(1), cBalance.z);
    return mix(source, c, cStrength);
  };
  // Two grades from one graph: `edge` adds the aimed edge blur, and render() draws it only on a frame that has one. (A TSL
  // `If` around the blur emitted the whole grade inside the branch in r169: the middle drew black.)
  const gradeNode = edge => Fn(() => {
    const { max } = THREE;
    // Through a scope (post-fx.js COMPOSITE): the frame read through its glass, stretched toward the window's edge, red
    // and blue a hair apart there; its edge, whatever is nearer than the fixed focus, and the walk soft.
    const uv0 = THREE.uv(), scopeOn = step(0.01, scopeA.x);
    const sr = length(uv0.sub(scopeA.yz).mul(vec2(texelU.y.div(texelU.x), 1)).div(max(scopeA.w, 1e-3)));
    const uv = mix(uv0, scopeA.yz.add(uv0.sub(scopeA.yz).mul(scopeB.x.mul(scopeA.x).mul(sr).mul(sr).add(1))), scopeOn).toVar();
    const soft = texture(focusRT.texture, uv).r.mul(step(0.5, scopeB.w));
    const scopeT = scopeA.x.mul(max(max(soft.mul(0.55), smoothstep(0.6, 1, sr).mul(scopeB.z).mul(0.3)), scopeM.mul(0.4))).mul(scopeOn);
    const ca = uv0.sub(scopeA.yz).mul(scopeB.y.mul(scopeA.x).mul(sr).mul(sr).div(max(scopeA.w, 1e-3))).mul(scopeOn);
    let c = vec3(texture(target.texture, uv.add(ca)).r, texture(target.texture, uv).g, texture(target.texture, uv.sub(ca)).b).toVar();
    // Suppressed, the G tunnel, the scope (post-fx.js): the frame's three blurred copies, the wider ones the further out
    // and the worse it is.
    const dv0 = screenUV.sub(0.5).mul(vec2(1, 0.8));
    const sEdge = smoothstep(mix(0.3, 0.04, supp), mix(0.62, 0.46, supp), length(dv0));
    const adsSoft = adsU.mul(smoothstep(0.16, 0.6, length(dv0)));
    const gv0 = smoothstep(mix(0.62, 0.06, gl), mix(0.62, 0.06, gl).add(mix(0.4, 0.55, gl)), length(dv0)).mul(step(0.005, gl));
    // runSceneBlur leaves its last frame bound when idle. Even a zero-weight
    // mix can carry NaNs from that frame into the live picture.
    const bt = max(max(max(supp.mul(sEdge), adsSoft.mul(0.24)), gv0.mul(gl)), scopeT);
    let blurred = mix(c, texture(sbDown[1].texture, uv).rgb, smoothstep(0, 0.1, bt));
    blurred = mix(blurred, texture(sbDown[2].texture, uv).rgb, smoothstep(0.06, 0.24, bt));
    blurred = mix(blurred, texture(sbUp[0].texture, uv).rgb, smoothstep(0.18, 0.62, bt));
    c = THREE.select(blurOn.greaterThan(0.5), blurred, c).toVar();
    if (edge) {
      // Aimed down the sights (ads-focus.js), the edges soft from a clear middle: post-fx.js's 24 reads on a golden-angle
      // spiral, where the blur is over half a pixel wide.
      const dv = screenUV.sub(0.5).mul(vec2(1, 0.8));
      const blurUv = adsU.mul(smoothstep(0.16, 0.6, length(dv))).mul(0.012).toVar();
      const aspect = vec2(texelU.x.div(texelU.y), 1);
      const acc = c.toVar();
      THREE.Loop(24, ({ i }) => {
        const fi = float(i), a = fi.mul(2.39996);
        const o = vec2(THREE.cos(a), THREE.sin(a)).mul(THREE.sqrt(fi.add(0.5).div(24))).mul(blurUv).mul(aspect);
        acc.addAssign(texture(target.texture, THREE.uv().add(o)).rgb);
      });
      // Not on a frame with the copies: there the aimed edge took the wider copies, as on WebGL.
      c = THREE.select(blurUv.div(texelU.y).greaterThan(0.5).and(blurOn.lessThan(0.5)), acc.div(25), c).toVar();
    }
    if (haze) {
      const depth = texture(depthRT.texture).r;
      const ndc = vec4(screenUV.x.mul(2).sub(1), float(1).sub(screenUV.y).mul(2).sub(1), 1, 1);
      const far = invProj.mul(ndc);
      const ray = far.xyz.div(far.w);
      const wp = camWorld.mul(vec4(ray.mul(depth.div(ray.z.negate())), 1)).xyz;
      const hf = fogs.haze(wp, eyePos).mul(step(0.001, depth));
      c = mix(c, fogs.color, hf);
      if (dbg === 'depth') c = vec3(depth.div(200));
      if (dbg === 'hf') c = vec3(hf.mul(3));
      if (dbg === 'wp') c = fract(wp.mul(0.1));
      if (dbg === 'col') c = fogs.color;
    }
    c = c.add(texture(upRT[0].texture, uv).rgb.mul(bloomK)).mul(eyeK).toVar();
    c = neutralToneMapping(c, exposure);
    c = clamp(c, 0, 1);
    // underwater.js: the water's colour filter over the whole frame, the weapon in it (post-fx.js COMPOSITE, with the depth pass).
    c = mix(c, c.mul(uwFilter.rgb), uwFilter.a);
    c = c.mul(vec3(float(1).add(warmth), 1, float(1).sub(warmth)));
    const l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, saturation);
    c = toSRGB(clamp(c, 0, 1));
    c = c.sub(0.5).mul(contrast).add(0.5);
    c = gain.mul(c.add(lift.mul(float(1).sub(c))));
    c = filmGrade(c);
    const d = screenUV.sub(0.5);
    const v = float(1).sub(smoothstep(0.2, 0.95, length(d.mul(vec3(1, 0.85, 0).xy))));
    c = c.mul(mix(float(1), v, THREE.min(vignette.mul(vigMul), 1)));
    // post-fx.js FP_VIGNETTE: an oval the frame's shape, the middle untouched, a corner `fpVig` darker at most, a grain
    // of a 255th against banding.
    const vv = smoothstep(fpShape.x, fpShape.x.add(fpShape.y), length(d.mul(2)).mul(0.70711));
    const hq = THREE.fract(vec3(THREE.floor(screenUV.div(texelU)).xyx).mul(0.1031)).toVar();
    hq.addAssign(dot(hq, hq.yzx.add(33.33)));
    const grain = THREE.fract(hq.x.add(hq.y).mul(hq.z));
    c = c.mul(float(1).sub(fpVig.mul(vv.mul(vv).mul(float(3).sub(vv.mul(2)))))).add(grain.sub(0.5).div(255).mul(vv).mul(step(0.001, fpVig)));
    // Suppressed: the edges sink toward black, closing in as it gets worse, a little greyer too (post-fx.js).
    const grey = v => dot(v, vec3(0.299, 0.587, 0.114));
    const sd = d.mul(vec2(1, 0.8));
    const sv = supp.mul(smoothstep(mix(0.5, 0.12, supp), mix(0.95, 0.6, supp), length(sd)));
    c = mix(c, vec3(grey(c)), sv.mul(0.35));
    c = c.mul(float(1).sub(sv.mul(0.96)));
    // The pilot's G tunnel, without the rim's wander and grain: grey-out, dim, dark edges.
    const gv = smoothstep(mix(0.62, 0.06, gl), mix(0.62, 0.06, gl).add(mix(0.4, 0.55, gl)), length(sd));
    const on = smoothstep(0, 0.35, gl);
    c = mix(c, vec3(grey(c)), clamp(gl.mul(0.45).add(gv.mul(0.7)), 0, 1).mul(step(0.005, gl)));
    c = c.mul(float(1).sub(gl.mul(0.22))).mul(float(1).sub(pow(gv, float(1.4)).mul(on).mul(0.97)));
    // The canvas encodes sRGB itself: hand it the linear value of this display-space result.
    return vec4(sRGBToLinearSRGB(clamp(c, 0, 1)), 1);
  })();
  quadMaterial.fragmentNode = gradeNode(false);
  const edgeMaterial = new NodeMaterial();
  edgeMaterial.fragmentNode = gradeNode(true);
  let edgeReady = false;

  // MOTION_BLUR (post-fx.js's MOTION_BLUR_FRAG): each pixel's world point from the depth, seen by last frame's camera,
  // the frame smeared along the way it moved, into `blurRT`, then copied back into the target without touching its depth.
  // The matrices ride as vec4 columns (a Matrix4 uniform did not follow per-frame copies, water-look-tsl.js).
  // With its depth buffer: r169 attaches one anyway and, told there is none, leaves its load op unset (an invalid pass).
  const blurRT = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType });
  const cols = () => [0, 1, 2, 3].map(() => uniform(new THREE.Vector4()));
  const inv = cols(), prv = cols();
  const mbCam = uniform(new THREE.Vector4()), mbNear = uniform(new THREE.Vector2());
  const mvp = (c, p) => c[0].mul(p.x).add(c[1].mul(p.y)).add(c[2].mul(p.z)).add(c[3].mul(p.w));
  const blurMat = new NodeMaterial();
  blurMat.fragmentNode = Fn(() => {
    const uv = THREE.uv();
    const d = texture(target.depthTexture, uv).r;
    // Render-target rows run top-down here: clip y is 1 at v 0. Clip z is the depth itself (0..1, not GL's -1..1).
    const w0 = mvp(inv, vec4(uv.x.mul(2).sub(1), float(1).sub(uv.y).mul(2).sub(1), d, 1));
    const world = vec4(w0.xyz.div(w0.w), 1);
    const prev = mvp(prv, world);
    const pn = prev.xy.div(THREE.max(prev.w, 1e-5)).mul(0.5).add(0.5);
    const vel = uv.sub(vec2(pn.x, float(1).sub(pn.y))).mul(mbCam.z).toVar();
    const len = length(vel);
    vel.assign(THREE.select(len.greaterThan(mbCam.w), vel.mul(mbCam.w.div(len)), vel));
    // Its distance (the same form serves 0..1 depth): what moves with the eye stays sharp.
    const viewZ = mbCam.x.mul(mbCam.y).div(mbCam.y.sub(mbCam.x).mul(d).sub(mbCam.y));
    vel.mulAssign(smoothstep(mbNear.x, mbNear.y, viewZ.negate()).mul(step(0, prev.w)));
    const sum = vec3(0).toVar();
    const N = MOTION_BLUR.samples;
    THREE.Loop(N, ({ i }) => {
      sum.addAssign(texture(target.texture, uv.sub(vel.mul(float(i).div(N - 1).sub(0.5)))).rgb);
    });
    return vec4(sum.div(N), 1);
  })();
  const blurQuad = new QuadMesh(blurMat);
  const copyMat = new NodeMaterial();
  copyMat.fragmentNode = vec4(texture(blurRT.texture).rgb, 1);
  copyMat.depthTest = false; copyMat.depthWrite = false;
  const copyQuad = new QuadMesh(copyMat);
  // Heat shimmer and shock fronts bending the world (heat-warp-tsl.js), through the same blurRT and copy.
  const heatWarp = createHeatWarp(renderer, { target, blurRT, copyQuad });
  const motion = { prev: new THREE.Matrix4(), have: false, zoom: 1, pos: new THREE.Vector3(), quat: new THREE.Quaternion(),
    vp: new THREE.Matrix4(), inv: new THREE.Matrix4(), p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
  const setCols = (c, m) => { for (let k = 0; k < 4; k++) c[k].value.fromArray(m.elements, k * 4); };

  // GFX_AO (post-fx.js): at half resolution, rgb the factor the frame is multiplied by (the occlusion, and each blast's
  // light taken back where the depth blocks it), a the view depth; GFX_BLUR across and down, keeping to its depth;
  // GFX_APPLY onto the frame. Every loop is a JS constant. Render-target rows run top-down here, so screen v flips.
  const aoOpts = { type: THREE.HalfFloatType };
  const aoRT = new THREE.RenderTarget(1, 1, aoOpts), aoBlurRT = new THREE.RenderTarget(1, 1, aoOpts);
  const aoCam = uniform(new THREE.Vector4()), aoTexel = uniform(new THREE.Vector2()), aoSize = uniform(new THREE.Vector2());
  const aoParams = uniform(new THREE.Vector4()), aoWater = uniform(new THREE.Vector4());
  const viewC = cols(), projC = cols(), worldC = cols();
  const fPos = Array.from({ length: FLASH.slots }, () => uniform(new THREE.Vector4()));
  const fCol = Array.from({ length: FLASH.slots }, () => uniform(new THREE.Vector4()));
  const fCount = uniform(0);
  const SKY = -6e4; // a half-float target holds no -1e5
  const aoMat = new NodeMaterial();
  aoMat.fragmentNode = Fn(() => {
    const { abs, floor, normalize, cross, select, max, min, fract, cos, sin, sqrt, exp } = THREE;
    const depthAt = q => texture(target.depthTexture, q).r;
    const viewZ = q => aoCam.x.mul(aoCam.y).div(aoCam.y.sub(aoCam.x).mul(depthAt(q)).sub(aoCam.y));
    const viewPos = (q, z) => vec3(q.x.mul(2).sub(1).mul(z.negate()).div(aoCam.z), float(1).sub(q.y).mul(2).sub(1).mul(z.negate()).div(aoCam.w), z);
    // A point at the centre of the full-resolution texel it reads (post-fx.js gfxSnap: the streaks).
    const snap = q => floor(q.div(aoTexel)).add(0.5).mul(aoTexel);
    const posAt = q => { const sq = snap(q); return viewPos(sq, viewZ(sq)); };
    const uv0 = snap(THREE.uv()).toVar();
    const d = depthAt(uv0);
    const z = viewZ(uv0).toVar();
    const p = viewPos(uv0, z).toVar();
    const ox = vec2(aoTexel.x, 0), oy = vec2(0, aoTexel.y);
    const pr = posAt(uv0.add(ox)), pl = posAt(uv0.sub(ox)), pu = posAt(uv0.add(oy)), pd = posAt(uv0.sub(oy));
    const dx = select(abs(pr.z.sub(p.z)).lessThan(abs(p.z.sub(pl.z))), pr.sub(p), p.sub(pl));
    const dy = select(abs(pu.z.sub(p.z)).lessThan(abs(p.z.sub(pd.z))), pu.sub(p), p.sub(pd));
    const n0 = normalize(cross(dx, dy));
    const n = select(dot(n0, p.negate()).lessThan(0), n0.negate(), n0).toVar();
    // The occlusion: 12 taps on a spiral inside the radius.
    const R = aoParams.x;
    const r0 = vec2(R.mul(aoCam.z), R.mul(aoCam.w)).mul(0.5).div(z.negate());
    const shrink = min(1, float(0.1).div(max(r0.y, 1e-4)));
    const r = r0.mul(shrink).toVar();
    const pix = THREE.uv().mul(aoSize);
    const ang = fract(sin(dot(pix, vec2(12.9898, 78.233))).mul(43758.5453)).mul(6.2832);
    const rr = R.mul(R).mul(shrink).mul(shrink);
    const occ = float(0).toVar();
    THREE.Loop(12, ({ i }) => {
      const fi = float(i);
      const a = ang.add(fi.mul(2.39996));
      const q = posAt(uv0.add(vec2(cos(a), sin(a)).mul(r).mul(fi.add(0.5).div(12))));
      const v = q.sub(p);
      const vv = dot(v, v);
      occ.addAssign(max(0, dot(v, n).div(sqrt(vv.add(1e-4))).sub(0.12)).mul(max(0, float(1).sub(vv.div(rr)))));
    });
    let ao = clamp(float(1).sub(aoParams.y.mul(occ).div(12).mul(2)), 0, 1);
    ao = mix(float(1), ao, float(1).sub(smoothstep(aoParams.z.mul(0.6), aoParams.z, z.negate())));
    ao = mix(float(1), ao, smoothstep(6, 14, r.y.div(aoTexel.y)));
    ao = select(aoParams.w.greaterThan(0.5).and(z.negate().lessThan(aoParams.z)), ao, float(1));
    // The blasts: each flash's light (combat-light-tsl.js added colour x (1 + light)) taken back where the depth
    // stands between the surface and the flash, for the brightest `GFX.blastShadows` (16 steps toward it).
    const total = vec3(0).toVar(), hidden = vec3(0).toVar();
    for (let i = 0; i < FLASH.slots; i++) {
      const on = step(i + 0.5, fCount);
      const lv = mvp(viewC, vec4(fPos[i].xyz.add(vec3(0, 1, 0)), 1)).xyz;
      const dl = lv.sub(p);
      const dist = length(dl);
      const rad = max(fPos[i].w, 1e-3);
      const fall = max(float(1).sub(dist.div(rad)), 0);
      const ndl = clamp(dot(n, dl.div(max(dist, 1e-3))).mul(0.7).add(0.3), 0, 1);
      const f = fCol[i].rgb.mul(fCol[i].w.mul(fall.mul(fall)).mul(ndl)).mul(on).mul(step(dist, rad)).toVar();
      total.addAssign(f);
      if (i >= GFX.blastShadows) continue;
      const eligible = step(3, fCol[i].w).mul(step(lv.z, aoCam.x.negate()));
      const start = p.add(n.mul(0.08));
      const blocked = float(0).toVar(), inside = float(1).toVar();
      THREE.Loop({ start: 1, end: 17, type: 'int', name: 'k' }, ({ k }) => {
        const sp = start.add(dl.mul(float(k).div(17)));
        const cp = mvp(projC, vec4(sp, 1));
        const c2 = cp.xy.div(cp.w).mul(0.5).add(0.5);
        const suv = vec2(c2.x, float(1).sub(c2.y));
        inside.mulAssign(step(0, suv.x).mul(step(suv.x, 1)).mul(step(0, suv.y)).mul(step(suv.y, 1)));
        const sz = viewZ(suv);
        const hit = step(sp.z.add(0.2), sz).mul(step(sz.sub(sp.z), 3));
        blocked.assign(max(blocked, hit.mul(inside)));
      });
      hidden.addAssign(f.mul(blocked).mul(eligible));
    }
    let fix = vec3(1).add(total).sub(hidden).div(vec3(1).add(total));
    // Under the sea seen from above: the water shows there, not the seabed's occlusion (faded over 0.6 m).
    const wy = mvp(worldC, vec4(p, 1)).y;
    const under = float(1).sub(smoothstep(aoWater.x.sub(0.6), aoWater.x, wy)).mul(step(0.5, aoWater.z)).mul(step(aoWater.x, aoWater.y));
    ao = mix(ao, float(1), under);
    fix = mix(fix, vec3(1), under);
    return select(d.greaterThanEqual(0.999999), vec4(1, 1, 1, SKY), vec4(fix.mul(ao), z));
  })();
  const aoQuad = new QuadMesh(aoMat);
  const blurNode = (src, axis) => Fn(() => {
    const { abs, exp, select } = THREE;
    const c = texture(src.texture, THREE.uv()).toVar();
    const sum = c.rgb.toVar(), ws = float(1).toVar();
    for (const i of [-3, -2, -1, 1, 2, 3]) {
      const sm = texture(src.texture, THREE.uv().add(axis.mul(i)));
      const w = exp(abs(sm.a.sub(c.a)).negate().div(abs(c.a).mul(0.04).add(0.05))).mul(1 - Math.abs(i) / 4.5);
      sum.addAssign(sm.rgb.mul(w)); ws.addAssign(w);
    }
    return select(c.a.lessThan(-1e4), c, vec4(sum.div(ws), c.a));
  })();
  const axisX = uniform(new THREE.Vector2()), axisY = uniform(new THREE.Vector2());
  const blurXMat = new NodeMaterial(); blurXMat.fragmentNode = blurNode(aoRT, axisX);
  const blurYMat = new NodeMaterial(); blurYMat.fragmentNode = blurNode(aoBlurRT, axisY);
  const blurXQuad = new QuadMesh(blurXMat), blurYQuad = new QuadMesh(blurYMat);
  // shortcut: no NaN guard (post-fx.js bfCleanFactor); a factor is clamped to 0..1 only. Add one if a black pixel shows.
  const volFog = createVolumeFog(renderer, target, camera);
  const aoOn = uniform(1);
  // underwater.js (post-fx.js GFX_APPLY's `underwater`): the eye under the sea, off the world's depth. uw: on, the eye's
  // depth (m), density (per m), time (s); uwCol: the murk (linear), the light's fade with the eye's depth (per m).
  // Both of GLSL's branches are worked out and one kept (`select`), each finite.
  const uw = uniform(new THREE.Vector4()), uwCol = uniform(new THREE.Vector4());
  const underwater = (col, uv) => {
    const { exp, abs, sin, pow, max, normalize, length, select, step } = THREE;
    const d = texture(target.depthTexture, uv).r;
    const z = aoCam.x.mul(aoCam.y).div(aoCam.y.sub(aoCam.x).mul(d).sub(aoCam.y));
    const vp = vec3(uv.x.mul(2).sub(1).mul(z.negate()).div(aoCam.z), float(1).sub(uv.y).mul(2).sub(1).mul(z.negate()).div(aoCam.w), z);
    const dist0 = length(vp).toVar();
    const dir = normalize(mvp(worldC, vec4(vp, 0)).xyz).toVar();
    const eye = worldC[3].xyz, h = uw.y, t = uw.w;
    const murk = uwCol.rgb.mul(exp(h.negate().mul(uwCol.w))).toVar();
    const tSurf = select(dir.y.greaterThan(1e-4), h.div(max(dir.y, 1e-4)), float(1e9)).toVar();
    // The surface from below: Snell's window (cos 48.6 deg = 0.66) shows the sky and the shore, dimmed; outside it the
    // surface mirrors the water. A bright ring at the window's edge, ripples over both.
    const q = eye.xz.add(dir.xz.mul(tSurf)).mul(0.6);
    const rip = sin(q.x.mul(1.3).add(t.mul(1.4)).add(sin(q.y.mul(0.9).add(t)))).mul(sin(q.y.mul(1.1).sub(t.mul(1.2)).add(sin(q.x.mul(0.8))))).toVar();
    const win = smoothstep(0.6, 0.7, dir.y.add(rip.mul(0.02)));
    const surf = mix(murk.mul(rip.mul(0.25).add(0.8)), col.mul(rip.mul(0.15).add(0.8)), win).add(murk.mul(1.2).mul(exp(abs(dir.y.sub(0.66)).mul(-28))));
    // Moving light on what lies near the surface.
    const p = eye.add(dir.mul(dist0));
    const below = eye.y.add(h).sub(p.y);
    const q2 = p.xz.mul(0.5);
    const a = sin(q2.x.mul(1.9).add(t.mul(1.3)).add(sin(q2.y.mul(1.4).add(t.mul(0.8))).mul(1.6)));
    const b = sin(q2.y.mul(2.1).sub(t.mul(1.1)).add(sin(q2.x.mul(1.2).sub(t.mul(0.7))).mul(1.6)));
    const caus = pow(THREE.clamp(float(1).sub(abs(a.add(b)).mul(0.5)), 0, 1), 8);
    const lit = col.mul(float(1).add(caus.mul(1.1).mul(exp(below.mul(-0.2))).mul(exp(dist0.mul(-0.05))).mul(step(0, below))));
    const hit = tSurf.lessThan(dist0);
    // Red goes first, then green, the water's colour takes over.
    const keep = exp(vec3(1.6, 1, 0.8).mul(uw.z).mul(select(hit, tSurf, dist0)).negate());
    return select(hit, surf, lit).mul(keep).add(murk.mul(float(1).sub(keep)));
  };
  const applyMat = new NodeMaterial();
  applyMat.fragmentNode = Fn(() => {
    // Under the sea the frame wavers a little.
    const uv0 = THREE.uv();
    const uv = uv0.add(vec2(THREE.sin(uv0.y.mul(38).add(uw.w.mul(2.1))), THREE.cos(uv0.x.mul(31).add(uw.w.mul(1.7)))).mul(0.0015).mul(uw.x)).toVar();
    const col = volFog.apply(texture(target.texture, uv).rgb.mul(mix(vec3(1), clamp(texture(aoRT.texture, uv).rgb, 0, 1), aoOn)), uv).toVar();
    return vec4(mix(col, underwater(col, uv), uw.x), 1);
  })();
  const applyQuad = new QuadMesh(applyMat);
  const slots = flashSlots();
  /** After the world's draw, before the late effects and the near passes (post-fx.js `afterWorld`, `applyGfx`). */
  function occlusion(fog) {
    const ao = GFX.apply && (GFX.ao.on || GFX.blastShadows > 0), under = UNDERWATER.under;
    if (!ao && !fog && !under) return;
    uw.value.set(under ? 1 : 0, UNDERWATER.depth, UNDERWATER.density * UNDERWATER.densityScale, (performance.now() / 1000) % 1000);
    uwCol.value.set(...UNDERWATER.colour, UNDERWATER.dim);
    aoOn.value = ao ? 1 : 0;
    volFog.setOn(fog ? 1 : 0);
    const hw = Math.max(1, target.width >> 1), hh = Math.max(1, target.height >> 1);
    if (aoRT.width !== hw || aoRT.height !== hh) { aoRT.setSize(hw, hh); aoBlurRT.setSize(hw, hh); }
    if (blurRT.width !== target.width || blurRT.height !== target.height) blurRT.setSize(target.width, target.height);
    camera.updateMatrixWorld();
    aoCam.value.set(camera.near, camera.far, camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
    aoTexel.value.set(1 / target.width, 1 / target.height);
    aoSize.value.set(hw, hh);
    aoParams.value.set(GFX.ao.radius, GFX.ao.strength, GFX.ao.far, GFX.ao.on ? 1 : 0);
    setCols(viewC, camera.matrixWorldInverse); setCols(projC, camera.projectionMatrix); setCols(worldC, camera.matrixWorld);
    const sea = api.waterLevel?.();
    aoWater.value.set(Number.isFinite(sea) ? sea : 0, camera.matrixWorld.elements[13], Number.isFinite(sea) ? 1 : 0, 0);
    fCount.value = slots.info.x;
    for (let i = 0; i < FLASH.slots; i++) { fPos[i].value.fromArray(slots.pos, i * 4); fCol[i].value.fromArray(slots.col, i * 4); }
    axisX.value.set(1 / hw, 0); axisY.value.set(0, 1 / hh);
    const autoClear = renderer.autoClear;
    try {
      if (ao) {
        renderer.setRenderTarget(aoRT); aoQuad.render(renderer);
        renderer.setRenderTarget(aoBlurRT); blurXQuad.render(renderer);
        renderer.setRenderTarget(aoRT); blurYQuad.render(renderer);
      }
      if (fog) volFog.run(levelName(), api.groundBase ?? 0, api.heightfield);
      renderer.setRenderTarget(blurRT); applyQuad.render(renderer);
      renderer.autoClear = false;
      renderer.setRenderTarget(target); copyQuad.render(renderer);
    } finally { renderer.autoClear = autoClear; renderer.setRenderTarget(target); }
  }

  // Local mod (pip-scope.js): the sniper scope's view under the volume fog, post-fx.js `fogInto`'s twin. A march of its
  // own (the fog binds its camera and target when built), laid back into the scope's target in place, over its depth,
  // so the late effects drawn after it still meet the world's depth. Without it the scope saw through the haze, the
  // lamps' light in it and the night's fog on the far islands (2026-12-21).
  let scopeFog = null;
  // The scope's world drawn without the ground fog its materials take, as the main view's is (`render`): the march lays
  // it after, and with both the scope saw twice the fog the eye did. True when it took the hold.
  fx.holdWorldFog = on => holdGroundFog(!!on && volFog.on());
  fx.fogInto = (cam, src) => {
    if (!volFog.on() || !src?.depthTexture) return false;
    if (scopeFog?.src !== src) {
      scopeFog?.tmp.dispose();
      const vf = createVolumeFog(renderer, src, cam);
      // With a depth buffer: one without (depthBuffer: false) takes no quad draw in this three build, and the
      // scope showed black (2026-12-21).
      const tmp = new THREE.RenderTarget(src.width, src.height, { type: THREE.HalfFloatType });
      const fogMat = new NodeMaterial();
      fogMat.fragmentNode = vec4(vf.apply(texture(src.texture, THREE.uv()).rgb, THREE.uv()), 1);
      const backMat = new NodeMaterial();
      backMat.fragmentNode = vec4(texture(tmp.texture).rgb, 1);
      backMat.depthTest = false; backMat.depthWrite = false;
      scopeFog = { src, vf, tmp, fog: new QuadMesh(fogMat), back: new QuadMesh(backMat) };
    }
    const { vf, tmp, fog, back } = scopeFog;
    if (tmp.width !== src.width || tmp.height !== src.height) tmp.setSize(src.width, src.height);
    vf.setOn(1);
    const was = renderer.getRenderTarget(), autoClear = renderer.autoClear;
    try {
      vf.run(levelName(), api.groundBase ?? 0, api.heightfield);
      renderer.setRenderTarget(tmp); fog.render(renderer);
      renderer.autoClear = false;
      renderer.setRenderTarget(src); back.render(renderer);
    } finally { renderer.autoClear = autoClear; renderer.setRenderTarget(was); }
    return 'inPlace';
  };
  if (new URLSearchParams(location.search).has('shots')) window.__scopeFog = () => scopeFog;

  const api = {
    motionStats: { frames: 0, runs: 0, cuts: 0, turn: 0 },
    /** post-fx.js `fx.motionBlur`'s twin: over the world and the late effects drawn so far, before the near passes. */
    motionBlur(cam, { cut = false, seated = true } = {}) {
      const level = MOTION_BLUR.override ?? MOTION_BLUR.level;
      if (!cam?.isPerspectiveCamera || api.presentTo === undefined) return;
      cam.updateMatrixWorld();
      const vp = motion.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      cam.matrixWorld.decompose(motion.p, motion.q, motion.s);
      const zoom = cam.projectionMatrix.elements[5];
      const jumped = motion.have && (motion.p.distanceTo(motion.pos) > MOTION_BLUR.cutMove
        || motion.q.angleTo(motion.quat) > MOTION_BLUR.cutTurn || Math.abs(zoom - motion.zoom) > motion.zoom * 0.02);
      const st = api.motionStats;
      st.frames++;
      if (cut || jumped) st.cuts++;
      if (motion.have) st.turn = +motion.q.angleTo(motion.quat).toFixed(4);
      if (level > 0 && motion.have && !cut && !jumped) {
        st.runs++;
        setCols(prv, motion.prev);
        setCols(inv, motion.inv.copy(vp).invert());
        mbCam.value.set(cam.near, cam.far, MOTION_BLUR.shutter[level] ?? 0.5, MOTION_BLUR.maxLen[level] ?? 0.03);
        const near = seated ? MOTION_BLUR.near : MOTION_BLUR.nearOnFoot;
        mbNear.value.set(near[0], near[1]);
        if (blurRT.width !== target.width || blurRT.height !== target.height) blurRT.setSize(target.width, target.height);
        const autoClear = renderer.autoClear;
        try {
          renderer.setRenderTarget(blurRT);
          blurQuad.render(renderer);
          renderer.autoClear = false;
          renderer.setRenderTarget(target);
          copyQuad.render(renderer);
        } finally {
          renderer.autoClear = autoClear;
          renderer.setRenderTarget(target);
        }
      }
      motion.prev.copy(vp);
      motion.pos.copy(motion.p);
      motion.quat.copy(motion.q);
      motion.zoom = zoom;
      motion.have = true;
    },
    quadMaterial, sceneTex, glow, target, fogs, fx, color, depthRT, depthMat, volFog,
    /** Over the world and the late effects, before the near passes: `fires` and `shocks` as heat-warp-tsl.js takes them. */
    warp(cam, fires, shocks) { return api.presentTo === undefined ? false : heatWarp.run(cam, fires, shocks); },
    render() {
      holdNearHaze(false); // a frame that never reached `finish`
      const n = levelName();
      if (n !== name) {
        name = n;
        grade = GRADES[gradeFor(n)] ?? GRADES.neutral;
        color.setLevel(n, new URLSearchParams(location.search).get('mod') ?? 'bf1942');
        // The level row's switches, weather and air, as WebGL's gfx-lab.js `readLevel` applies them at load: the lab is not
        // built on WebGPU, so they stayed at their defaults on every level (no snow on the Bulge, the eye on at Wake).
        applyLevelRow(n);
        fogs.setLevel(n, api.fogBase ?? 0);
      }
      // The ground fog's level: again when the level's base or its distance fog (level-sky.js) changes.
      const gkey = `${n}|${api.groundBase}|${scene.fog?.near}|${scene.fog?.far}`;
      if (gkey !== groundKey) { groundKey = gkey; setGroundFog(n, api.extras, api.groundBase ?? 0, scene); }
      const ex = camera.matrixWorld.elements[12], ey = camera.matrixWorld.elements[13], ez = camera.matrixWorld.elements[14];
      const under = api.heightAt?.(ex, ez);
      setGroundUnderEye(Math.max(Number.isFinite(under) ? under : ey - 1.8, api.groundBase ?? -Infinity));
      renderer.getDrawingBufferSize(size);
      if (size.x !== target.width || size.y !== target.height) target.setSize(Math.max(1, size.x), Math.max(1, size.y));
      // A frame that threw before `finish` left the target bound: present to what was bound before that one.
      // Never the world's own target: left bound by a frame that threw after `render`, it became the place the grade
      // drew to while reading it (an invalid pass every frame after, the screen black).
      const bound = renderer.getRenderTarget();
      const prev = api.presentTo !== undefined ? api.presentTo : (bound === target || bound === blurRT ? null : bound);
      if (depthRT) {
        if (size.x !== depthRT.width || size.y !== depthRT.height) depthRT.setSize(Math.max(1, size.x), Math.max(1, size.y));
        const over = scene.overrideMaterial, fog = scene.fogNode, bg = scene.background;
        // The override makes everything opaque, so skies, glass and effect planes would cover the world: hide them.
        const hidden = [];
        scene.traverse(o => {
          const m = o.material;
          // Skinned meshes draw unskinned under the override (a parachute fills the screen), so they stay out too.
          if (o.visible && o.isSkinnedMesh) { o.visible = false; hidden.push(o); return; }
          if (o.visible && m && (Array.isArray(m) ? m.some(x => x.transparent || x.depthWrite === false) : (m.transparent || m.depthWrite === false))) { o.visible = false; hidden.push(o); }
        });
        // The sky box is drawn as an opaque box 5 m out under the override, so it goes too (that was the zeros).
        scene.background = null;
        scene.overrideMaterial = depthMat;
        renderer.setRenderTarget(depthRT);
        try { renderer.render(scene, camera); } finally { scene.overrideMaterial = over; scene.fogNode = fog; scene.background = bg; for (const o of hidden) o.visible = true; }
      }
      // The fog pass lays the near haze and the ground fog on the world (WebGL's world materials take neither); the late
      // effects drawn after `render` take their own, as WebGL's GROUND_FOG_FX.
      const fog = volFog.on();
      holdGroundFog(fog);
      renderer.setRenderTarget(target);
      try { renderer.render(scene, camera); } finally { holdGroundFog(false); }
      uwFilter.value.set(...UNDERWATER.filter, UNDERWATER.under ? 0.45 : 0);
      occlusion(fog);
      scopeFocus();
      holdNearHaze(true);
      adaptEye();
      // Left on the target: the near passes after the world (the first-person arms, the cockpit glass) draw into
      // it and take the grade with it, as WebGL's post chain has them before `postFx.end()`. `finish` presents.
      renderer.setRenderTarget(target);
      api.presentTo = prev;
    },
    /** The grade and the tone over the frame, onto what was bound before `render`. Once per `render`. */
    finish() {
      holdNearHaze(false);
      if (api.presentTo === undefined) return;
      const now = performance.now(), dt = Math.min(0.1, Math.max(0, (now - fpVigAt) / 1000));
      fpVigAt = now;
      const want = fx.fpView ? Math.min(1, lens().fpAmount + Math.max(0, fx.fpVignetteExtra || 0)) : 0;
      fpVig.value += (want - fpVig.value) * (1 - Math.exp(-dt / FP_VIGNETTE.ease));
      runBloom();
      const sc = fx.scope && fx.scope.share > 0.01 ? fx.scope : null;
      const soft = fx.suppress > 0.02 || (fx.gLoad || 0) > 0.02 || !!sc;
      blurOn.value = soft ? 1 : 0;
      if (soft) runSceneBlur();
      if (sc) {
        scopeA.value.set(sc.share, sc.cx, 1 - sc.cy, sc.r);
        scopeB.value.set(sc.distort ?? 0, sc.chroma ?? 0, sc.edge ?? 0, focusFresh ? 1 : 0);
        scopeM.value = Math.max(0, Math.min(1, sc.motion || 0));
      } else { scopeA.value.set(0, 0.5, 0.5, 1); scopeM.value = 0; }
      focusFresh = false;
      renderer.setRenderTarget(api.presentTo);
      api.presentTo = undefined;
      // Draw the aimed variant once under the loading screen. At zero
      // strength it returns the regular grade, with the same output format.
      quad.material = !edgeReady || fx.adsEdge > 0.01 ? edgeMaterial : quadMaterial;
      edgeReady = true;
      quad.render(renderer);
    },
  };
  globalThis.__gpuPost = api;
  return api;
}
