// Local mod (features/water-reflections): the world mirrored in the sea (the
// owner, 2026-11-30: "improve the water shader ... see if it's possible to get
// actual reflections"). The moving sea (water-look.js) reflected only the sky
// cube, blurred; ships, islands, planes and the low sun's clouds were not in it.
//
// A planar reflection, the classic way: once a frame, before the world's pass
// (map.html, beside the scope's own view), the scene is drawn from the camera
// mirrored in the water's plane into a smaller target, with the water itself
// left out. The near plane of that camera is turned to lie on the water (an
// oblique projection, as three's Reflector does), so nothing under the sea is
// drawn into it, and no material of the world needs a clipping plane. The
// sea's shader (water-look.js) then reads it where each of its points reflects
// (projected through the mirrored camera), bent by the waves' slope, faded at
// the target's edges, in place of the sky cube by the fresnel it already has.
//
// Cost: one more draw of the scene at a quarter of the pixels (`scale` 0.5 a
// side), without the shadows (the sun's map is the world's own), only while
// the eye is over the sea and under `maxHeight`. `?waterreflect=0` turns it
// off; `scale` and `strength` are here.
//
// Local mod (features/benchmark-63-bots): only while some of the sea is
// seen. The sea is one plane round the whole level, so on a town level
// (Berlin) or anywhere inland the eye is "over the sea" all round, with the
// sea under the ground: the mirrored world was drawn every frame for
// nothing, about 730 draw calls a frame on Berlin with 63 bots, half the
// frame's calls. Now the sea's own draw in the world's pass carries an
// occlusion query (`ANY_SAMPLES_PASSED_CONSERVATIVE`), read back a frame or
// two later without waiting; while the last answer is "no pixel of the sea
// passed the depth test", the reflection is not drawn and the sea falls back
// to its sky cube (it is not seen anyway). When the sea comes into view the
// reflection is back one or two frames later. `?watergate=0` draws it
// whenever the eye is over the sea, as before.

import * as THREE from './vendor/three.module.js';
import { GPU } from './gpu-renderer.js';
import { holdGroundFog } from './ground-fog-tsl.js';

const PARAMS = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);

export const WATER_REFLECT = {
  on: PARAMS.get('waterreflect') !== '0',
  /** The target's size, a share of the frame's side: the VIDEO setting's
   *  (`setWaterReflections`), unless the address names one. */
  scale: Number(PARAMS.get('waterreflectscale')) || 0.3,
  /** How much of the reflected world replaces the sky cube (0..1). */
  strength: 1,
  /** How far the waves' slope bends it (screen share per unit slope). */
  distort: 0.045,
  /** Above this height over the sea (m) the reflection is not drawn. */
  maxHeight: 1200,
  /** Draw it only while the sea was seen in a recent frame (the occlusion
   *  query on its own draw). */
  gate: PARAMS.get('watergate') !== '0',
  /** The mirrored view's far plane, at most (m). */
  far: 3000,
  /** Base interval. Low reuses up to five frames for a steady camera unless overridden;
   *  between, the sea keeps the last one with the camera it was drawn from
   *  (`uReflectVP`), so the still world stays where it was. The pass cost
   *  5.5-5.7 ms of CPU a frame on Wake with 64 bots, the sea in view, at
   *  1920x1080 (44 fps against 59 without). `?waterreflectevery=1` every frame. */
  every: Math.max(1, Number(PARAMS.get('waterreflectevery')) || 2),

  /** The last frame: drawn or not, and its cost (ms). */
  stats: { drawn: false, ms: 0, w: 0, h: 0, seaSeen: null },
};

/** OPTIONS > VIDEO > WATER REFLECTIONS (video-settings.js `waterReflections`):
 *  0 off, 1 low (0.3 a side), 2 high (0.5). `?waterreflect=0` and
 *  `?waterreflectscale=` still win. */
export const WATER_REFLECT_LEVELS = Object.freeze({ 1: 0.3, 2: 0.5 });
export function setWaterReflections(level) {
  if (PARAMS.get('waterreflect') === '0') { WATER_REFLECT.on = false; return; }
  const n = Number(level) | 0;
  WATER_REFLECT.on = n > 0;
  if (n > 0 && !PARAMS.get('waterreflectscale')) WATER_REFLECT.scale = WATER_REFLECT_LEVELS[n] ?? 0.3;
}

/** `page`: `renderer`, `scene`, `camera`, `sky()` (level-sky.js's: `waterObj`,
 *  `waterUniforms`, `skyRoot`, `cloudMesh`), `waterLevel()`. */
/** Objects the reflection leaves out, hidden for its pass alone: the grass
 *  (grass.js), too small to read in the sea and a second set of draws. */
export const REFLECTION_HIDDEN = new Set();

export function createWaterReflection(page) {
  let target = null;
  const fixedRate = PARAMS.has('waterreflectevery');
  const lastRotation = new THREE.Quaternion();
  let skipped = 0;           // frames the last reflection has stood for
  let fresh = false;         // a reflection drawn since the sea came into view
  const cam = new THREE.PerspectiveCamera();
  cam.userData.treeSwap = false; // the trees keep the eye's near/far swap (tree-foliage.js)
  cam.name = 'water reflection camera';
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  const n = new THREE.Vector3();
  const look = new THREE.Vector3();
  const up = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const vp = new THREE.Matrix4();
  const size = new THREE.Vector2();

  // The sea seen or not (`WATER_REFLECT.gate`): an occlusion query round its
  // draw in the world's pass, once a frame, at most four in flight.
  const seen = { obj: null, before: null, after: null, open: null, pending: [], frame: 0, drawnAt: -1, queriedAt: -1, answeredAt: -1, visible: true, ctx: null, answer: null };
  function gl() { return page.renderer.getContext(); }
  function watch(water) {
    if (seen.obj === water) return;
    if (seen.obj) { seen.obj.onBeforeRender = seen.before; seen.obj.onAfterRender = seen.after; if (GPU) seen.obj.occlusionTest = false; }
    seen.obj = water;
    seen.ctx = seen.answer = null;
    seen.visible = true;
    seen.pending.length = 0;
    seen.open = null;
    if (!water) return;
    // WebGPU: three's own query round the object's draws in every pass that draws it (r169 `occlusionTest`).
    if (GPU) water.occlusionTest = true;
    const before = seen.before = water.onBeforeRender;
    const after = seen.after = water.onAfterRender;
    water.onBeforeRender = function (renderer, scene, cam, ...rest) {
      before.call(this, renderer, scene, cam, ...rest);
      if (cam === page.camera) seen.drawnAt = seen.frame;
      // The world's pass, whose answer is the one that counts (three keeps one per scene, camera and target).
      if (GPU && cam === page.camera) seen.ctx = renderer._currentRenderContext ?? seen.ctx;
      if (GPU || cam !== page.camera || seen.open || seen.queriedAt === seen.frame || seen.pending.length >= 4) return;
      const g = gl();
      if (g.isContextLost?.()) return;
      const q = g.createQuery();
      g.beginQuery(g.ANY_SAMPLES_PASSED_CONSERVATIVE, q);
      seen.open = q;
      seen.queriedAt = seen.frame;
    };
    water.onAfterRender = function (renderer, scene, cam, ...rest) {
      after.call(this, renderer, scene, cam, ...rest);
      if (!seen.open) return;
      const g = gl();
      g.endQuery(g.ANY_SAMPLES_PASSED_CONSERVATIVE);
      seen.pending.push({ q: seen.open, frame: seen.queriedAt });
      seen.open = null;
    };
  }
  /** Read the answers that have come (every frame). */
  function poll() {
    if (!seen.obj) return;
    if (GPU) {
      // A new set each time a pass's answers are read back (a frame or two late). r169 files an object that drew
      // samples in the set it calls `occluded`: there, the sea was seen.
      // shortcut: relies on r169's inverted `occluded` set; re-check when three is updated (r170+ files the hidden ones).
      const got = seen.ctx && page.renderer.backend.get(seen.ctx).occluded;
      if (got && got !== seen.answer) { seen.answer = got; seen.visible = got.has(seen.obj); seen.answeredAt = seen.frame; }
      return;
    }
    const g = gl();
    if (g.isContextLost?.()) { seen.pending.length = 0; seen.open = null; return; }
    while (seen.pending.length && g.getQueryParameter(seen.pending[0].q, g.QUERY_RESULT_AVAILABLE)) {
      const { q, frame } = seen.pending.shift();
      seen.visible = g.getQueryParameter(q, g.QUERY_RESULT) > 0;
      seen.answeredAt = frame;
      g.deleteQuery(q);
    }
  }
  /** True while the sea may be seen. */
  function seaSeen() {
    if (!GPU && gl().isContextLost?.()) return true;
    // Not drawn in the world's pass for two frames (hidden, or another
    // camera's frames): not seen. Answers that stopped coming: assume seen.
    if (seen.drawnAt < seen.frame - 2) return false;
    if (seen.answeredAt < seen.frame - 30) return true;
    return seen.visible;
  }

  function uniformsOf(u) {
    if (!u) return null;
    if (!u.tReflect) {
      u.tReflect = { value: null };
      u.uReflectVP = { value: new THREE.Matrix4() };
      u.uReflectOn = { value: 0 };
      u.uReflectStrength = { value: WATER_REFLECT.strength };
      u.uReflectDistort = { value: WATER_REFLECT.distort };
    }
    return u;
  }

  return {
    render(ticked = false) {
      const sky = page.sky?.();
      const water = sky?.waterObj;
      const u = uniformsOf(sky?.waterUniforms);
      WATER_REFLECT.stats.drawn = false;
      seen.frame++;
      if (WATER_REFLECT.gate) watch(water ?? null); else watch(null);
      poll();
      if (!u) return;
      const camera = page.camera;
      const level = page.waterLevel?.();
      const h = Number.isFinite(level) ? level : water?.geometry?.boundingBox?.min?.y;
      camera.updateMatrixWorld();
      const over = Number.isFinite(h) ? camera.position.y - h : -1;
      const want = WATER_REFLECT.on && water?.visible !== false && Number.isFinite(h)
        && over > 0.05 && over < WATER_REFLECT.maxHeight;
      const sea = !WATER_REFLECT.gate || !want || seaSeen();
      WATER_REFLECT.stats.seaSeen = WATER_REFLECT.gate && want ? sea : null;
      u.uReflectOn.value = want && sea ? 1 : 0;
      // The last one stands for this frame while it is fresh (drawn on the
      // frame before, not before the sea went out of view).
      if (!want || !sea) { fresh = false; return; }
      // The stored VP reprojects stationary scenery. On low, reuse it for
      // longer unless the camera turns, zooms or moves appreciably. Prefer a
      // frame without a physics step, but never wait more than one extra.
      if (fresh) {
        skipped++;
        const adaptive = !fixedRate && WATER_REFLECT.scale <= 0.3;
        const steady = adaptive && camera.fov === cam.fov && camera.aspect === cam.aspect
          && Math.abs(lastRotation.dot(camera.quaternion)) > 0.999
          && Math.hypot(camera.position.x - cam.position.x, camera.position.y + cam.position.y - 2 * h,
                        camera.position.z - cam.position.z) < Math.max(0.5, over * 0.05);
        const interval = steady ? 4 : WATER_REFLECT.every;
        if (skipped < interval || (steady && ticked && skipped === interval)) return;
      }
      lastRotation.copy(camera.quaternion);
      skipped = 0;
      fresh = true;
      const renderer = page.renderer;
      renderer.getDrawingBufferSize(size);
      const w = Math.max(64, Math.round(size.x * WATER_REFLECT.scale));
      const ht = Math.max(64, Math.round(size.y * WATER_REFLECT.scale));
      if (!target || target.width !== w || target.height !== ht) {
        target?.dispose();
        target = new (GPU ? THREE.RenderTarget : THREE.WebGLRenderTarget)(w, ht, { type: THREE.HalfFloatType, colorSpace: THREE.NoColorSpace });
        target.texture.name = 'water reflection';
      }

      // The mirrored camera: the eye, the point it looks at and its up, each
      // mirrored in the plane y = h.
      camera.getWorldPosition(pos);
      camera.getWorldDirection(look).add(pos);
      up.set(0, 1, 0).applyQuaternion(camera.quaternion);
      const mirror = v => { v.y = 2 * h - v.y; return v; };
      cam.position.copy(mirror(pos.clone()));
      mirror(look);
      up.y = -up.y;
      cam.up.copy(up);
      cam.lookAt(look);
      cam.fov = camera.fov;
      cam.aspect = camera.aspect;
      cam.near = camera.near;
      cam.far = Math.min(camera.far, WATER_REFLECT.far);
      cam.layers.mask = camera.layers.mask;
      cam.bfMinSize = 0.01; // three pixels of the mirror at 1080p: a man's pouches are not seen in the waves (three.webgpu.js patch #29)
      // WebGPU's clip depth runs 0..1: the renderer rebuilds a camera's projection whose system is not its own.
      cam.coordinateSystem = renderer.coordinateSystem;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld(true);
      cam.matrixWorldInverse.copy(cam.matrixWorld).invert();

      // The near plane laid on the water (Lengyel's oblique clipping, as
      // three's Reflector): nothing under the sea comes into the view.
      plane.setFromNormalAndCoplanarPoint(n.set(0, 1, 0), pos.set(0, h, 0));
      plane.applyMatrix4(cam.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const p = cam.projectionMatrix.elements;
      q.x = (Math.sign(clip.x) + p[8]) / p[0];
      q.y = (Math.sign(clip.y) + p[9]) / p[5];
      q.z = -1;
      q.w = (1 + p[10]) / p[14];
      // The third row: z = 0 on the water and the far corner kept (z in 0..1 on WebGPU, -1..1 on WebGL).
      clip.multiplyScalar((GPU ? 1 : 2) / clip.dot(q));
      p[2] = clip.x;
      p[6] = clip.y;
      p[10] = GPU ? clip.z - 0.0015 : clip.z + 1 - 0.003;
      p[14] = clip.w;
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();

      // The sky box and the cloud sheet are hung round the eye each frame
      // (level-sky.js `updateSky`): round the mirrored eye for this view.
      const dy = cam.position.y - camera.position.y;
      const moved = [sky.skyRoot, sky.cloudMesh].filter(Boolean);
      for (const o of moved) { o.position.y += dy; o.updateMatrixWorld(true); }
      const t0 = performance.now();
      const was = renderer.getRenderTarget();
      const shadows = renderer.shadowMap.autoUpdate;
      const autoReset = renderer.info.autoReset;
      const waterWas = water.visible;
      renderer.shadowMap.autoUpdate = false;
      renderer.info.autoReset = false;
      water.visible = false;
      const hidden = [];
      for (const o of REFLECTION_HIDDEN) if (o.visible) { o.visible = false; hidden.push(o); }
      // WebGPU: the world's materials carry the ground fog and near haze in their own fog node; WebGL lays those on
      // in its post pass, which never runs on this view, so they are held off here as well.
      const fogHeld = GPU && holdGroundFog(true);
      try {
        renderer.setRenderTarget(target);
        renderer.clear();
        renderer.render(page.scene, cam);
      } finally {
        if (fogHeld) holdGroundFog(false);
        water.visible = waterWas;
        for (const o of hidden) o.visible = true;
        for (const o of moved) { o.position.y -= dy; o.updateMatrixWorld(true); }
        renderer.setRenderTarget(was);
        renderer.shadowMap.autoUpdate = shadows;
        renderer.info.autoReset = autoReset;
      }
      // Where a world point lands in that view, for the sea's shader.
      vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      u.tReflect.value = target.texture;
      u.uReflectVP.value.copy(vp);
      u.uReflectStrength.value = WATER_REFLECT.strength;
      u.uReflectDistort.value = WATER_REFLECT.distort;
      WATER_REFLECT.stats.drawn = true;
      WATER_REFLECT.stats.ms = +(performance.now() - t0).toFixed(2);
      WATER_REFLECT.stats.w = w;
      WATER_REFLECT.stats.h = ht;
    },
    dispose() { target?.dispose(); target = null; },
  };
}
