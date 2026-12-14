// Local mod: a stationary machine gun handled like a weapon in hand (the
// owner, 2026-11-15: "let's work on the stationary machine guns, I want weapon
// delay like holding it, camera shake when firing, aiming down the sight with
// adjustments").
//
// On a manned gun that stands on its own (a seat with aim axes whose root
// drives nothing: `seat-camera.js` `mannedActive` with no aircraft or car),
// and on a gunner's seat of a vehicle that drives (a halftrack's MG, a tank's
// hull MG; the owner, 2026-11-15: "vehicle MGs too"): `mannedActive` there
// is a seat that is not the driver's, with an aim rig of its own. Not in an
// aircraft. Only in the seat's inside view. Everything here is on the drawn frame alone, put on
// before the world is drawn and taken off after (map.html `draw`), like
// `cockpit-motion.js`: the gun's aim, the world's tick, where a round leaves
// and where it goes are untouched.
//
//   - The gun trails the view. The gun's outermost moving node (the rig's
//     top axis: its traverse) is turned, for the draw, toward where the view
//     pointed a moment ago, a few degrees at most, and eases back as the
//     view settles. The camera does not move with it, so the crosshair and
//     the rounds stay where the aim is; only the gun is seen to lag.
//   - It kicks. Each round the seat's guns fire adds a jolt to the drawn
//     camera, shaking and nudging it up, that dies away in a fraction of a
//     second (a held burst stays shaken).
//   - Down the sights. Holding the right button (a stationary gun has no
//     second weapon on it) eases the eye onto the gun's sights and narrows
//     the view; the HUD's crosshair goes, the lag and the kick shrink. Only
//     on a gun with a row (built in or tuned): with none the eye would zoom
//     with no sight and no crosshair, so the right button does nothing there
//     but under the tuner. Where
//     the eye goes and how far it zooms are per gun (`MG_SIGHTS`, keyed by the
//     gun's template, and on a vehicle by the template and the gun's node,
//     `hanomag/<gun>`), and so is a small tilt of the drawn gun that lines its
//     sights up on where the rounds go. Aimed, the gun's parts nearer the eye
//     than `focus` (the rear sight, the receiver) are out of focus and the
//     world's edges soft, as with a weapon in hand (`ads-focus.js`); the
//     gun's parts are cut at that distance by clip planes on their own
//     materials, the near ones drawn alone and blurred over the frame (only
//     with the post chain: ENHANCED GRAPHICS). `?mgtune=1` shows a tuner that moves
//     them live, keeps them in this browser and copies a gun's row for this
//     file.

import * as THREE from './vendor/three.module.js';
import { barrelLaunch } from './round-launch.js';
import { CG_PROJECTILES } from './static-index.js';
import { FOCUS, createAdsFocus, splitPlanes } from './ads-focus.js';

/** The layer the gun's near parts are drawn on, alone (with the lights). */
const MG_FOCUS_LAYER = 22;

export const MG_FEEL = Object.freeze({
  on: (() => { try { return new URLSearchParams(location.search).get('mgfeel') !== '0'; } catch { return true; } })(),
  /** How far the gun may trail the view, degrees, and how fast it catches up, 1/s. */
  lagMaxDeg: 3.5,
  lagRate: 9,
  /** A round's jolt, degrees; its ceiling; how fast it dies, 1/s; the share that lifts the view. */
  fireJoltDeg: 0.32,
  fireCeilingDeg: 1.3,
  fireDecay: 13,
  fireLift: 0.35,
  /** Down the sights: how fast the eye moves there, 1/s, and the lag's and kick's share. */
  adsRate: 11,
  adsLag: 0.3,
  adsShake: 0.55,
  /** Down the sights, a gun with no row of its own: the view narrowed to this share. */
  adsFovScale: 0.6,
});

/** Down the sights, per gun template (lower case, no `_<n>` suffix): the eye's
 *  move from the seat's camera, metres in the camera's own axes (x right, y
 *  up, z back), and the field of view's share. `pitch` and `yaw` tilt the
 *  drawn gun, degrees (+ muzzle up, + muzzle right), so its sight line meets
 *  where the rounds go: the eye's move alone shifts the sights along a line
 *  that need not point there. `focus`: metres from the eye along the view
 *  where the gun turns sharp (nearer is blurred). Set with `?mgtune=1`. */
export const MG_SIGHTS = {
  // The owner's, set with the tuner on 2026-11-15.
  stationary_mg42: { x: 0, y: -0.05, z: -0.09, fov: 0.54, lag: 2, shake: 3, pitch: 0.47, yaw: 0, focus: 0.63 },
  stationary_browning: { x: 0, y: -0.135, z: 0, fov: 0.6, lag: 2, shake: 3, pitch: 0.73, yaw: -0.06, focus: 0.48 },
  // The vehicles' gunner seats, the owner's, 2026-11-15.
  'sherman/browning': { x: 0, y: -0.115, z: -0.125, fov: 0.64, lag: 2, shake: 3, pitch: 1.96, yaw: -0.02, focus: 0.64 },
  'm3a1/browning': { x: 0, y: -0.105, z: -0.07, fov: 0.48, lag: 2, shake: 3, pitch: 1.81, yaw: -0.05, focus: 0.48 },
  'hanomag/mg42': { x: 0, y: -0.195, z: -0.14, fov: 0.49, lag: 2, shake: 3, pitch: 0.65, yaw: 0.02, focus: 0.69 },
  'panzeriv/mg42': { x: 0, y: -0.075, z: -0.27, fov: 0.43, lag: 2, shake: 3, pitch: 0.74, yaw: 0, focus: 0.66 },
  'sturmgeschutz/mg42': { x: 0, y: -0.08, z: -0.175, fov: 0.6, lag: 2, shake: 3, pitch: 0.32, yaw: -0.03, focus: 0.56 },
};

const TUNE_KEY = 'bf42-mg-sights';
const readTuned = () => { try { return JSON.parse(localStorage.getItem(TUNE_KEY) || '{}'); } catch { return {}; } };
const writeTuned = all => { try { localStorage.setItem(TUNE_KEY, JSON.stringify(all)); } catch { /* private mode */ } };

const DEG = Math.PI / 180;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/** `page`: `aircraft`, `car`, `occupancy`, `seatView`, `soldierDead`,
 *  `mannedActive()`, `seatAltFire` (the right button in a seat), `gameHud`,
 *  and for the tuner's dot `collider` and `canvas` (the 3D view's). */
export function createMgFeel(page) {
  const q = new THREE.Quaternion();
  const qParent = new THREE.Quaternion();
  const qDelta = new THREE.Quaternion();
  const qPitch = new THREE.Quaternion();
  const dir = new THREE.Vector3();
  const right = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const UP = new THREE.Vector3(0, 1, 0);

  let last = performance.now() / 1000;
  let lagYaw = null, lagPitch = 0;
  let jolt = 0, shots = 0, ads = 0, t = 0;
  let seatKey = null;
  let hidden = false;
  const aimPoint = new THREE.Vector3();
  const rayOrigin = new THREE.Vector3();
  const rayDir = new THREE.Vector3();
  const rayQuat = new THREE.Quaternion();

  // --- the eye's focus, aimed (ads-focus.js) ---------------------------------
  const adsFocus = createAdsFocus();
  const keepFar = new THREE.Plane();
  const keepNear = new THREE.Plane();
  let focusNow = null;          // { split, share, edge } this frame, aimed
  let meshesOf = null, meshes = [];
  let lights = [], lightsFor = -1;
  let clipped = null;           // [material, its own clippingPlanes] while cut
  let clipWas = false;

  /** The gun's drawn meshes: a stationary gun's whole object (tripod,
   *  cradle, gun), a vehicle's gun alone (its rig's top node down). */
  function gunMeshes() {
    const root = page.car ? gunNode() : page.occupancy?.root;
    if (root !== meshesOf) {
      meshesOf = root;
      meshes = [];
      root?.traverse(o => { if (o.isMesh && o.material) meshes.push(o); });
    }
    return meshes;
  }
  function clipGun(plane) {
    const renderer = page.renderer;
    if (!clipped) { clipped = []; clipWas = renderer.localClippingEnabled; }
    renderer.localClippingEnabled = true;
    const seen = new Set();
    for (const m of gunMeshes()) {
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        if (seen.has(mat)) continue;
        seen.add(mat);
        if (!clipped.some(([x]) => x === mat)) clipped.push([mat, mat.clippingPlanes]);
        mat.clippingPlanes = [plane];
      }
    }
  }
  function unclipGun() {
    if (!clipped) return;
    for (const [mat, planes] of clipped) mat.clippingPlanes = planes;
    page.renderer.localClippingEnabled = clipWas;
    clipped = null;
  }

  /** Where the seat's first gun's rounds go: the line a round leaves on
   *  (`round-launch.js` `muzzleVelocity`: the group's own ray, else the
   *  barrel's), cast into the world; 800 m out when it meets nothing. No
   *  spread and no drop: the middle of where the burst lands. */
  function aimImpact(out) {
    const groups = page.occupancy?.groups;
    const group = [...(groups?.manned ?? []), ...(groups?.driven ?? [])].find(g => g?.muzzles?.length);
    if (!group) return null;
    const muzzle = group.muzzles[0];
    const ray = group.aimRay?.(muzzle);
    if (ray) {
      rayOrigin.set(ray.origin.x, ray.origin.y, ray.origin.z);
      rayDir.set(ray.dir.x, ray.dir.y, ray.dir.z).normalize();
    } else {
      barrelLaunch(muzzle, group.stats?.projectilePosition, rayOrigin, rayQuat);
      rayDir.set(0, 0, -1).applyQuaternion(rayQuat);
    }
    const start = 0.5;   // past the gun's own parts
    const hit = page.collider?.cast?.(rayOrigin.x + rayDir.x * start, rayOrigin.y + rayDir.y * start,
      rayOrigin.z + rayDir.z * start, rayDir.x, rayDir.y, rayDir.z, 1500, -1, CG_PROJECTILES);
    const t = hit && Number.isFinite(hit.t) ? hit.t + start : 800;
    return out.copy(rayOrigin).addScaledVector(rayDir, t);
  }

  const bare = name => String(name ?? '').replace(/_\d+$/, '').toLowerCase();
  function gunKey() {
    const root = page.occupancy?.root;
    const template = bare(root?.userData?.template ?? root?.name);
    if (!page.car) return template;
    // A vehicle's gunner seat: the template and the seat's gun.
    const group = page.occupancy?.groups?.manned?.find(g => g?.node);
    return `${template}/${bare(group?.node?.userData?.name ?? group?.node?.name ?? gunNode()?.name)}`;
  }
  function sightsFor(key) {
    const tuned = readTuned()[key];
    const row = MG_SIGHTS[key];
    return { x: 0, y: 0, z: 0, fov: MG_FEEL.adsFovScale, lag: 1, shake: 1, pitch: 0, yaw: 0, focus: 0.5, ...(row ?? {}), ...(tuned ?? {}),
      sighted: !!(row || tuned) };
  }

  /** The seat's guns' fired rounds, summed (`cockpit-motion.js` `roundsFired`). */
  function roundsFired() {
    const groups = page.occupancy?.groups;
    let n = 0;
    for (const list of [groups?.driven, groups?.manned]) {
      if (!Array.isArray(list)) continue;
      for (const g of list) n += g?.shots ?? 0;
    }
    return n;
  }

  /** The rig's top moving node: the axis node no other axis node is above. */
  function gunNode() {
    const axes = page.occupancy?.turret?.axes ?? [];
    const nodes = axes.map(a => a.node).filter(Boolean);
    for (const n of nodes) {
      let up = n.parent, under = false;
      while (up) { if (nodes.includes(up)) { under = true; break; } up = up.parent; }
      if (!under) return n;
    }
    return null;
  }

  function active() {
    if (!MG_FEEL.on || page.soldierDead) return false;
    if (page.aircraft || !page.occupancy) return false;
    if (!page.mannedActive?.()) return false;
    // A vehicle's seat: a gunner's, with an aim rig of its own.
    if (page.car && !gunNode()) return false;
    const view = page.seatView;
    return !view || view.inside !== false;
  }

  function hideSights(on) {
    if (on === hidden) return;
    hidden = on;
    document.body.classList.toggle('mg-ads', on);
    const ch = document.getElementById('crosshair');
    if (ch) ch.style.visibility = on ? 'hidden' : '';
    const hud = page.gameHud;
    if (hud) { hud.skipGroups = on ? new Set(['crosshair']) : null; hud.requestRepaint?.(); }
  }

  function reset() {
    lagYaw = null; jolt = 0; ads = 0; shots = roundsFired();
    hideSights(false);
  }

  const feel = {
    get state() { return { ads, jolt, lagYaw, lagPitch, key: seatKey, active: active(), focus: focusNow }; },
    /** Aimed: `{ split, share, edge }` (the world's edge blur, post-fx.js
     *  `adsEdge`), else null. */
    get focus() { return focusNow; },

    /** Before the world's pass: the gun's near parts cut out of it. */
    beforeWorld(camera) {
      if (!focusNow || !(page.renderer?.getRenderTarget() || page.postTarget)) return;
      camera.updateMatrixWorld();
      splitPlanes(camera, focusNow.split, keepFar, keepNear);
      clipGun(keepFar);
    },

    /** After the world (and its late effects): the near parts alone, blurred
     *  over it. */
    afterWorld(scene, camera) {
      if (!clipped) return;
      const renderer = page.renderer;
      clipGun(keepNear);
      const list = gunMeshes();
      if (lightsFor !== scene.children.length) {
        lightsFor = scene.children.length;
        lights = [];
        scene.traverse(o => { if (o.isLight) lights.push(o); });
      }
      for (const l of lights) l.layers.enable(MG_FOCUS_LAYER);
      const on = [];
      for (const m of list) if (m.layers.isEnabled(0) && !m.layers.isEnabled(MG_FOCUS_LAYER)) { m.layers.enable(MG_FOCUS_LAYER); on.push(m); }
      const mask = camera.layers.mask;
      const background = scene.background;
      const shadows = renderer.shadowMap.autoUpdate;
      const autoReset = renderer.info.autoReset;
      camera.layers.set(MG_FOCUS_LAYER);
      scene.background = null;
      renderer.shadowMap.autoUpdate = false;
      renderer.info.autoReset = false;
      try {
        adsFocus.blurOver(renderer, () => renderer.render(scene, camera), focusNow.share);
      } finally {
        camera.layers.mask = mask;
        scene.background = background;
        renderer.shadowMap.autoUpdate = shadows;
        renderer.info.autoReset = autoReset;
        for (const m of on) m.layers.disable(MG_FOCUS_LAYER);
        unclipGun();
      }
    },

    /** Turn the drawn view and the drawn gun; returns the undo, or null. */
    view(camera) {
      const now = performance.now() / 1000;
      const dt = Math.min(0.1, Math.max(0, now - last));
      last = now;
      focusNow = null;
      if (!active()) { if (seatKey !== null) { seatKey = null; reset(); tuner?.show(null); } return null; }
      const key = gunKey();
      if (key !== seatKey) { seatKey = key; reset(); tuner?.show(key); }
      const c = MG_FEEL;
      const s = sightsFor(key);
      t += dt;

      // Down the sights: the right button, eased.
      const want = (page.seatAltFire && (s.sighted || tuner?.visible)) || tuner?.aimLock ? 1 : 0;
      ads += (want - ads) * (1 - Math.exp(-c.adsRate * dt));
      if (Math.abs(want - ads) < 0.002) ads = want;
      hideSights(ads > 0.5);
      if (FOCUS.on && ads > 0.02) focusNow = { split: s.focus, share: ads, edge: ads * FOCUS.edge };


      // The true aim, as the camera has it.
      camera.getWorldDirection(dir);
      const yaw = Math.atan2(-dir.x, -dir.z);
      const pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
      if (lagYaw === null) { lagYaw = yaw; lagPitch = pitch; }
      const k = 1 - Math.exp(-c.lagRate * dt);
      lagYaw = wrap(lagYaw + wrap(yaw - lagYaw) * k);
      lagPitch += (pitch - lagPitch) * k;
      const lagShare = s.lag * (1 - ads * (1 - c.adsLag));
      const cap = c.lagMaxDeg * DEG;
      // Plus, down the sights, the gun's own tilt onto where its rounds go
      // (the turn below is + to the left, the row's yaw + to the right).
      const offYaw = THREE.MathUtils.clamp(wrap(lagYaw - yaw), -cap, cap) * lagShare - (s.yaw || 0) * DEG * ads;
      const offPitch = THREE.MathUtils.clamp(lagPitch - pitch, -cap, cap) * lagShare + (s.pitch || 0) * DEG * ads;

      // The kick.
      const fired = roundsFired();
      if (fired > shots) jolt = Math.min(c.fireCeilingDeg * DEG, jolt + c.fireJoltDeg * DEG * (fired - shots));
      shots = fired;
      jolt *= Math.exp(-c.fireDecay * dt);
      const kick = jolt * s.shake * (1 - ads * (1 - c.adsShake));

      // Where the rounds go, read off the gun before it is turned for the draw.
      const impact = tuner?.visible ? aimImpact(aimPoint) : null;

      // --- put on ---------------------------------------------------------
      const savedPos = camera.position.clone();
      const savedQuat = camera.quaternion.clone();
      const savedFov = camera.fov;
      // The gun, turned toward where the view was.
      const node = gunNode();
      const savedNode = node ? node.quaternion.clone() : null;
      if (node && (offYaw || offPitch)) {
        right.crossVectors(dir, UP).normalize();
        qDelta.setFromAxisAngle(UP, offYaw);
        qPitch.setFromAxisAngle(right, offPitch);
        qDelta.multiply(qPitch);
        node.getWorldQuaternion(q);
        if (node.parent) node.parent.getWorldQuaternion(qParent); else qParent.identity();
        node.quaternion.copy(qParent.invert().multiply(qDelta.multiply(q)));
        node.updateMatrix();
        node.updateMatrixWorld(true);
      }
      // The eye onto the sights, the view narrowed.
      if (ads > 0) {
        offset.set(s.x, s.y, s.z).multiplyScalar(ads).applyQuaternion(camera.quaternion);
        camera.position.add(offset);
        const fov = savedFov * (1 + (s.fov - 1) * ads);
        if (Math.abs(fov - camera.fov) > 1e-4) { camera.fov = fov; camera.updateProjectionMatrix(); }
      }
      // The kick: a shake and a lift.
      if (kick > 1e-5) {
        euler.set(
          kick * (c.fireLift + 0.6 * Math.sin(t * 71) + 0.3 * Math.sin(t * 113 + 1.1)),
          kick * 0.55 * Math.sin(t * 89 + 0.4),
          kick * 0.35 * Math.sin(t * 97 + 2.0));
        camera.quaternion.multiply(q.setFromEuler(euler));
        camera.position.addScaledVector(offset.set(0, 0, 1).applyQuaternion(camera.quaternion), kick * 2.2);
      }
      camera.updateMatrixWorld(true);
      // The tuner's dot on that point, as this drawn view sees it.
      if (tuner?.visible) tuner.placeDot(impact ? impact.clone().project(camera) : null);

      // --- take off -------------------------------------------------------
      return () => {
        unclipGun();   // in case the frame threw between the two passes
        camera.position.copy(savedPos);
        camera.quaternion.copy(savedQuat);
        if (camera.fov !== savedFov) { camera.fov = savedFov; camera.updateProjectionMatrix(); }
        camera.updateMatrixWorld(true);
        if (node && savedNode) {
          node.quaternion.copy(savedNode);
          node.updateMatrix();
          node.updateMatrixWorld(true);
        }
      };
    },
  };

  // --- the tuner (?mgtune=1) ------------------------------------------------
  const tuner = (() => {
    let on = false;
    try { on = new URLSearchParams(location.search).get('mgtune') === '1'; } catch { /* no location */ }
    if (!on || typeof document === 'undefined') return null;
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;right:12px;top:120px;z-index:60;width:260px;padding:10px 12px;'
      + 'background:rgba(13,20,20,.9);border:1px solid #39433a;border-radius:4px;color:#f1f2e9;'
      + 'font:12px "Trebuchet MS",sans-serif;pointer-events:auto';
    const fields = [
      ['x', 'Eye right (m)', -0.6, 0.6, 0.005], ['y', 'Eye up (m)', -0.6, 0.6, 0.005],
      ['z', 'Eye back (m)', -1.2, 0.6, 0.005], ['fov', 'Zoom (view share)', 0.25, 1, 0.01],
      ['pitch', 'Gun tilt up (deg)', -5, 5, 0.01], ['yaw', 'Gun tilt right (deg)', -5, 5, 0.01],
      ['focus', 'Sharp from (m)', 0.05, 2, 0.01],
      ['lag', 'Lag', 0, 2, 0.05], ['shake', 'Kick', 0, 3, 0.05],
    ];
    box.innerHTML = '<b style="color:#d4df97">MG sights</b> <span data-k="key"></span>'
      + '<div data-k="lock" style="margin:4px 0 4px;font-weight:700"></div>'
      + '<div style="margin:0 0 8px;color:#a8b0a5;line-height:1.5">Y aim on / off &nbsp; arrows tilt the gun (its sights onto the dot)'
      + ' &nbsp; Shift + arrows move the eye (the whole gun) &nbsp; + / - eye forward, back &nbsp; [ / ] zoom &nbsp; Alt fine'
      + ' &nbsp; , / . focus nearer, farther &nbsp; 0 reset gun &nbsp; O copy row. Saved in this browser. The red dot is where the rounds go.</div>'
      + fields.map(([k, label, min, max, step]) => `<label style="display:block;margin:6px 0">${label} `
        + `<output data-o="${k}" style="float:right"></output><input data-f="${k}" type="range" min="${min}" max="${max}" step="${step}" style="width:100%"></label>`).join('')
      + '<button data-a="copy" style="margin-top:6px">Copy row</button> <button data-a="reset">Reset gun</button>'
      + '<pre data-k="out" style="white-space:pre-wrap;color:#a8b0a5;margin:6px 0 0"></pre>';
    box.hidden = true;
    document.body.append(box);
    // Where the gun's rounds go (`aimImpact`), on the screen: what the post
    // is lined up on.
    const dot = document.createElement('div');
    dot.style.cssText = 'position:fixed;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;'
      + 'border-radius:50%;background:#ff3030;z-index:61;pointer-events:none';
    dot.hidden = true;
    document.body.append(dot);
    let aimLock = false;
    box.addEventListener('mousedown', e => e.stopPropagation());
    box.addEventListener('keydown', e => e.stopPropagation());
    let key = null;
    const fill = () => {
      const s = sightsFor(key);
      for (const [k] of fields) {
        box.querySelector(`[data-f="${k}"]`).value = s[k];
        box.querySelector(`[data-o="${k}"]`).textContent = Number(s[k]).toFixed(3);
      }
      box.querySelector('[data-k="key"]').textContent = key;
      const lock = box.querySelector('[data-k="lock"]');
      lock.textContent = aimLock ? 'AIM LOCKED ON (Y to release)' : 'Y: lock aim on';
      lock.style.color = aimLock ? '#d4df97' : '#a8b0a5';
    };
    const save = (k, v) => {
      const all = readTuned();
      all[key] = { ...(all[key] ?? {}), [k]: +v.toFixed(4) };
      writeTuned(all);
      fill();
    };
    const copy = () => {
      const s = sightsFor(key);
      const row = `  ${JSON.stringify(key)}: { x: ${s.x}, y: ${s.y}, z: ${s.z}, fov: ${s.fov}, lag: ${s.lag}, shake: ${s.shake}, pitch: ${s.pitch}, yaw: ${s.yaw}, focus: ${s.focus} },`;
      box.querySelector('[data-k="out"]').textContent = row;
      navigator.clipboard?.writeText(row).catch(() => {});
    };
    // The keys, taken before the game sees them, only while on the gun.
    window.addEventListener('keydown', e => {
      if (!key || box.hidden) return;
      const fine = e.altKey ? 0.2 : 1;
      const s = sightsFor(key);
      const step = 0.005 * fine;
      // As the hand weapons' tuner (`ads.js`): the arrows the sight line,
      // Shift and the arrows the whole gun.
      const tilt = 0.05 * fine;
      const arrow = { ArrowUp: ['y', 'pitch', 1], ArrowDown: ['y', 'pitch', -1],
        ArrowRight: ['x', 'yaw', 1], ArrowLeft: ['x', 'yaw', -1] }[e.code];
      let used = true;
      switch (arrow ? 'Arrow' : e.code) {
        case 'KeyY': if (!e.repeat) { aimLock = !aimLock; fill(); } break;
        case 'Arrow': {
          const [eye, angle, sign] = arrow;
          if (e.shiftKey) save(eye, s[eye] + step * sign);
          else save(angle, (s[angle] || 0) + tilt * sign);
          break;
        }
        case 'Equal': case 'NumpadAdd': save('z', s.z - step); break;
        case 'Minus': case 'NumpadSubtract': save('z', s.z + step); break;
        case 'Comma': save('focus', Math.max(0.05, s.focus - 0.02 * fine)); break;
        case 'Period': save('focus', Math.min(2, s.focus + 0.02 * fine)); break;
        case 'BracketRight': save('fov', Math.max(0.15, s.fov - 0.01 * fine)); break;
        case 'BracketLeft': save('fov', Math.min(1, s.fov + 0.01 * fine)); break;
        case 'Digit0': case 'Numpad0': { const all = readTuned(); delete all[key]; writeTuned(all); fill(); break; }
        case 'KeyO': copy(); break;
        default: used = false;
      }
      if (used) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
    box.addEventListener('input', e => {
      const k = e.target.dataset.f;
      if (!k || !key) return;
      const all = readTuned();
      all[key] = { ...(all[key] ?? {}), [k]: Number(e.target.value) };
      writeTuned(all);
      fill();
    });
    box.addEventListener('click', e => {
      const a = e.target.dataset.a;
      if (!a || !key) return;
      if (a === 'reset') { const all = readTuned(); delete all[key]; writeTuned(all); fill(); }
      if (a === 'copy') copy();
    });
    return {
      show(k) { key = k; box.hidden = !k; if (!k) { aimLock = false; dot.hidden = true; } else fill(); },
      get visible() { return !!key && !box.hidden; },
      /** `ndc`: the point in the view's normalised coordinates, or null. */
      placeDot(ndc) {
        const rect = page.canvas?.getBoundingClientRect?.();
        const show = !!(ndc && rect && rect.width && ndc.z < 1 && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1);
        dot.hidden = !show;
        if (!show) return;
        dot.style.left = `${rect.left + (ndc.x + 1) / 2 * rect.width}px`;
        dot.style.top = `${rect.top + (1 - ndc.y) / 2 * rect.height}px`;
      },
      get aimLock() { return aimLock; },
    };
  })();

  return feel;
}
