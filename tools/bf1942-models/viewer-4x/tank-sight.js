// Local mod (the owner, 2026-11-24; features/tank-sight): the tank gunner's
// telescope. The owner: "tank sight with correct magnification, maybe get some
// of the same sniper scope code? It was build it by 3 image layers, or the
// last one is a radial or circle gradient map for when you move too much."
//
// In a seat whose gun flies by `ballistics.js` `tankRoundLaw` (the Sherman's
// 75 mm, on test behind `?tankguns=1`), Z puts the eye to the sight and takes
// it away. The view is then the gun's own: the camera on the bore, turned
// with the turret and the hull, not the free look the turret is chasing, so
// the sight shows where the gun really points while it traverses.
//
//   - The glass: the M70F's field, 12 degrees across the drawn circle (about
//     3x), the circle 92 % of the screen's height.
//   - The reticle (`ui/assets/sights/sherman-m70f.svg`, the owner's drawing
//     with its range marks moved to the AP M61's flight): the cross is the
//     bore line, at the glass's centre (`crossDeg` 0; a reticle with it
//     elsewhere has the camera look that far below the bore). Each row under it is a range in
//     hundreds of metres (8 = 800 m): put the row on the target.
//   - The tube: black outside the circle, its edge a little dark.
//   - The eye shadow: a soft round hole that slides off the glass as the gun
//     slews, the hull pitches and the gun fires, and blacks the sight out
//     when it moves a lot, as an eye pressed to a rubber eyepiece sees. The
//     reticle and the tube are one rigid optic and never leave the bore.
//
// The mouse turns the turret at the sight's own magnification (`lookScale`).

import * as THREE from './vendor/three.module.js';
import { tankRoundLaw, tankGunRow, loadedAmmo, TANK_GUNS } from './ballistics.js';
import { barrelLaunch } from './round-launch.js';
import { gameNow } from './game-clock.js';

export const TANK_SIGHT = {
  on: TANK_GUNS.on,
  key: 'KeyZ',
  /** Seconds the keys' hint stays up as the seat is taken. */
  hintSeconds: 4,
  /** Switches the gun's ammunition (AP, HE) where it carries more than one. */
  ammoKey: 'KeyX',
  /** The sight's field across the drawn circle (degrees). */
  fieldDeg: 12,
  /** The drawn circle's diameter, a share of the screen's height. */
  circle: 0.92,
  /** The reticle: its circle (centre, radius) and the top cross, in the
   *  SVG's own 1080-unit frame. */
  svg: { file: 'ui/assets/sights/sherman-m70f.svg', size: 1080, cx: 540, cy: 540, r: 462.46,
    /** The bore cross: at the centre since 2026-12-07 (`make_tank_sight.py` `CROSS`; the
     *  owner's drawing had it 3.8 degrees up), so the camera looks down the bore. */
    crossY: 540,
    /** The reticle for each ammunition, its rows drawn for that round's flight. */
    byAmmo: { ap: 'ui/assets/sights/sherman-m70f.svg', he: 'ui/assets/sights/sherman-m70f-he.svg' } },
  /** The mouse at the sight: the free view's turn scaled by the zoom. */
  lookScale: true,
  /** Seconds to bring the eye up and to take it away. */
  inTime: 0.18, outTime: 0.12,
  /** The eye shadow: the hole's radius at rest (a share of the circle's),
   *  its soft edge, how far a slew moves it (circle radii per degree a
   *  second of the bore's turn), its most, and how fast it settles (1/s). */
  shadow: { hole: 1.12, feather: 0.35, gain: 0.12, max: 1.5, rate: 3.5,
    /** A shot's jolt (circle radii) and the whole optic's (screen heights). */
    kick: 0.9, opticKick: 0.012 },
};

const DEG = Math.PI / 180;

/** `page`: `occupancy`, `soldierDead`, `menuUp`, `gameHud`, `canvas`,
 *  `hudCanvas`, `mouseInput`. */
export function createTankSight(page) {
  const inert = { view() { return null; }, frame() {}, get state() { return { on: false }; } };
  if (typeof document === 'undefined' || !TANK_SIGHT.on) return inert;
  const c = TANK_SIGHT;

  // --- the layers -----------------------------------------------------------
  const root = document.createElement('div');
  root.id = 'tank-sight';
  root.setAttribute('aria-hidden', 'true');
  root.style.cssText = 'position:fixed;inset:0;z-index:1;pointer-events:none;overflow:hidden;contain:strict';
  root.hidden = true;
  const place = 'position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform';
  const reticle = document.createElement('img');
  reticle.alt = '';
  reticle.src = c.svg.file;
  reticle.style.cssText = place;
  const tube = document.createElement('div');
  tube.style.cssText = `${place};border-radius:50%;box-shadow:0 0 0 200vmax #000, inset 0 0 6vmin 1vmin rgba(0,0,0,0.75)`;
  const shadow = document.createElement('div');
  shadow.style.cssText = `${place};border-radius:50%`;
  const black = document.createElement('div');
  black.style.cssText = 'position:absolute;inset:0;background:#000;opacity:0';
  root.append(reticle, tube, shadow, black);
  const hudAt = page.hudCanvas;
  if (hudAt?.parentNode) hudAt.parentNode.insertBefore(root, hudAt);
  else document.body.append(root);

  // --- state ----------------------------------------------------------------
  let want = false;      // Z
  let share = 0;         // 0 off .. 1 at the eyepiece
  let lastAt = gameNow();
  let lastFwd = null;
  const eye = { x: 0, y: 0 };
  let optic = 0;
  let shots = -1;
  let hidden = false;
  let holeDrawn = -1, sizeKey = '';
  let lastGroup = null;

  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const tilt = new THREE.Quaternion();
  const fwd = new THREE.Vector3();
  const prev = new THREE.Vector3();
  const X = new THREE.Vector3(1, 0, 0);

  /** How far ahead of the bore's origin (the trunnion, inside the turret)
   *  the gun's own parts reach, measured once per gun: the eye goes just
   *  past them, at the muzzle, so the turret and the barrel are not seen
   *  from inside. */
  const reach = new WeakMap();
  const corner = new THREE.Vector3();
  function gunReach(group, origin, dir) {
    if (reach.has(group)) return reach.get(group);
    let far = 0;
    const gun = group.muzzles[0]?.parent ?? group.node;
    gun?.updateWorldMatrix?.(true, true);
    gun?.traverse?.(o => {
      const g = o.isMesh ? o.geometry : null;
      if (!g) return;
      if (!g.boundingBox) g.computeBoundingBox();
      const b = g.boundingBox;
      for (let i = 0; i < 8; i++) {
        corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z)
          .applyMatrix4(o.matrixWorld).sub(origin);
        far = Math.max(far, corner.dot(dir));
      }
    });
    const d = Math.min(8, far + 0.25);
    reach.set(group, d);
    return d;
  }

  /** The seat's gun that flies by the tank law, or null. */
  function sightGun() {
    if (page.soldierDead) return null;
    const groups = page.occupancy?.groups;
    if (!groups) return null;
    for (const list of [groups.driven, groups.manned]) {
      if (!Array.isArray(list)) continue;
      for (const g of list) if (g?.muzzles?.length && tankRoundLaw(g) && tankGunRow(g)?.sight !== false) return g;
    }
    return null;
  }

  // The ammunition's word, a moment, bottom middle.
  const toast = document.createElement('div');
  toast.setAttribute('aria-hidden', 'true');
  toast.className = 'bf-hud-note';   // hidden with the HUD (map.html, H)
  toast.style.cssText = 'position:fixed;left:50%;bottom:22%;transform:translateX(-50%);z-index:3;pointer-events:none;'
    + 'font:600 15px/1 Futura,"Trebuchet MS",sans-serif;letter-spacing:.12em;color:#f2ead8;'
    + 'text-shadow:0 1px 2px #000,0 0 8px rgba(0,0,0,.8);opacity:0;transition:opacity .25s';
  document.body.append(toast);

  // The hint (the owner, 2026-11-25: "also the tank gun sight and switching
  // shell types"): as a seat with a sighted gun is taken, for `hintSeconds`,
  // the keys for the sight and the ammunition. As `launcher-sight.js`'s.
  const hint = document.createElement('div');
  hint.setAttribute('aria-hidden', 'true');
  hint.className = 'bf-hud-note';   // hidden with the HUD (map.html, H)
  hint.style.cssText = 'position:fixed;left:50%;bottom:17%;transform:translateX(-50%);z-index:3;pointer-events:none;'
    + 'display:flex;align-items:center;gap:10px;padding:8px 14px;border-radius:6px;'
    + 'background:rgba(16,17,14,.62);box-shadow:0 0 0 1px rgba(242,234,216,.14) inset;'
    + 'font:600 12px/1 Futura,"Trebuchet MS",sans-serif;letter-spacing:.12em;color:#f2ead8;'
    + 'opacity:0;transition:opacity .35s;white-space:nowrap';
  const cap = text => `<span style="display:inline-block;min-width:22px;padding:4px 6px;border-radius:4px;text-align:center;`
    + `border:1px solid rgba(242,234,216,.55);box-shadow:0 2px 0 rgba(242,234,216,.25);letter-spacing:0">${text}</span>`;
  document.body.append(hint);
  let hintTimer = 0, hintFor = null;
  function showHint(group) {
    const kinds = Object.keys(tankGunRow(group)?.ammo ?? {});
    hint.innerHTML = `${cap('Z')}<span>GUN SIGHT</span>`
      + (kinds.length > 1 ? `<span style="opacity:.35">|</span>${cap('X')}<span>${kinds.map(k => k.toUpperCase()).join(' / ')}</span>` : '');
    hint.style.opacity = '1';
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hint.style.opacity = '0'; }, c.hintSeconds * 1000);
  }
  let toastTimer = 0;
  const AMMO_NAME = { ap: 'AP  ARMOUR-PIERCING', he: 'HE  HIGH EXPLOSIVE', heat: 'HEAT' };
  function say(text) {
    toast.textContent = text;
    toast.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.style.opacity = '0'; }, 1400);
  }
  function switchAmmo() {
    const group = sightGun();
    const row = tankGunRow(group);
    const kinds = row ? Object.keys(row.ammo) : [];
    if (kinds.length < 2) return false;
    const now = loadedAmmo(group, row);
    group.ammo = kinds[(kinds.indexOf(now) + 1) % kinds.length];
    say(AMMO_NAME[group.ammo] ?? group.ammo.toUpperCase());
    return true;
  }

  addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code !== c.key && e.code !== c.ammoKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (!sightGun()) return;
    if (e.code === c.ammoKey) { switchAmmo(); return; }
    want = !want;
  });

  function hideSights(on) {
    if (on === hidden) return;
    hidden = on;
    const ch = document.getElementById('crosshair');
    if (ch) ch.classList.toggle('tank-optic', on);
    const hud = page.gameHud;
    if (hud) { hud.skipGroups = on ? new Set(['crosshair']) : null; hud.requestRepaint?.(); }
  }

  function setLookScale(scale) {
    const m = page.mouseInput;
    if (m && c.lookScale) m.lookScale = scale;
  }

  /** The camera's vertical field (degrees) that draws the circle at
   *  `circle` of the screen's height and `fieldDeg` across. */
  function sightFov() {
    const half = Math.tan(c.fieldDeg / 2 * DEG) / c.circle;
    return 2 * Math.atan(half) / DEG;
  }
  /** How far below the bore the camera looks, so the top cross is on it. */
  function crossDeg() {
    return Math.atan((c.svg.cy - c.svg.crossY) / c.svg.r * Math.tan(c.fieldDeg / 2 * DEG)) / DEG;
  }

  function off() {
    if (!root.hidden) root.hidden = true;
    hideSights(false);
    setLookScale(1);
    lastFwd = null;
    eye.x = eye.y = 0; optic = 0;
  }

  return {
    get aperture() { return hidden ? c.circle : 0; },
    get state() {
      return { want, share, eye: { ...eye }, fov: sightFov(), crossDeg: crossDeg(),
        ammo: lastGroup ? loadedAmmo(lastGroup) : null, reticle: reticle.dataset.file ?? null,
        gun: lastGroup ? String(lastGroup.weapon ?? lastGroup.node?.userData?.name ?? lastGroup.node?.name) : null,
        bore: lastGroup ? { at: pos.toArray().map(v => +v.toFixed(2)), dir: fwd.toArray().map(v => +v.toFixed(3)), reach: reach.get(lastGroup) ?? null } : null };
    },
    /** For a test: put the eye to the sight (or take it away). */
    set(on) { want = !!on && !!sightGun(); },
    /** For a test: X. */
    switchAmmo,

    /** In `draw3d`, with the other view hooks: the camera onto the gun's
     *  bore, narrowed. Returns the undo, or null. */
    view(camera) {
      const now = gameNow();
      const dt = Math.min(0.1, Math.max(1e-4, (now - lastAt) / 1000));
      lastAt = now;
      const group = sightGun();
      lastGroup = group;
      // The keys, each time such a seat is taken.
      if (group && group !== hintFor) { hintFor = group; showHint(group); }
      else if (!group && hintFor) { hintFor = null; clearTimeout(hintTimer); hint.style.opacity = '0'; }
      if (!group) want = false;
      const target = want && group ? 1 : 0;
      share = target ? Math.min(1, share + dt / c.inTime) : Math.max(0, share - dt / c.outTime);
      if (!group || share <= 0) { off(); return null; }

      // The bore: where the round leaves and which way.
      barrelLaunch(group.muzzles[0], group.stats?.projectilePosition, pos, quat);
      fwd.set(0, 0, -1).applyQuaternion(quat);
      // The eye shadow, by how fast the bore turns (degrees a second).
      let rate = 0;
      if (lastFwd) rate = prev.copy(lastFwd).angleTo(fwd) / DEG / dt;
      const sx = lastFwd ? new THREE.Vector3().crossVectors(lastFwd, fwd) : null;
      lastFwd = (lastFwd ?? new THREE.Vector3()).copy(fwd);
      const s = c.shadow;
      if (sx && rate > 0.01) {
        // Into the bore's own frame: + x a turn to the right, + y up.
        const local = sx.applyQuaternion(quat.clone().invert());
        const len = Math.hypot(local.x, local.y) || 1;
        // The eye lags the optic: a turn right leaves the hole to the left.
        eye.x -= (-local.y / len) * rate * s.gain * dt;
        eye.y -= (local.x / len) * rate * s.gain * dt;
      }
      const fired = group.shots ?? 0;
      if (shots >= 0 && fired > shots) {
        eye.y += s.kick;
        eye.x += (Math.random() * 2 - 1) * s.kick * 0.4;
        optic = s.opticKick;
      }
      shots = fired;
      const mag = Math.hypot(eye.x, eye.y);
      if (mag > s.max) { eye.x *= s.max / mag; eye.y *= s.max / mag; }
      const back = Math.exp(-s.rate * dt);
      eye.x *= back; eye.y *= back;
      optic *= Math.exp(-12 * dt);

      // The camera: on the bore, turned down so the cross sits on it.
      const saved = { pos: camera.position.clone(), quat: camera.quaternion.clone(), fov: camera.fov };
      const e = share * share * (3 - 2 * share);
      camera.position.copy(pos).addScaledVector(fwd, gunReach(group, pos, fwd));
      tilt.setFromAxisAngle(X, -crossDeg() * DEG);
      camera.quaternion.copy(quat).multiply(tilt);
      const fov = sightFov();
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      setLookScale(Math.tan(fov / 2 * DEG) / Math.tan(saved.fov / 2 * DEG));
      hideSights(true);
      // The reticle for the round in the breech.
      // Each gun's own (`make_tank_sight.py`: the owner's Sherman drawing,
      // its rows moved to that gun's shells), the Sherman's by its names.
      const key = tankGunRow(group)?.key;
      const ammo = loadedAmmo(group);
      const file = key === 'sherman' || !key ? (c.svg.byAmmo[ammo] ?? c.svg.file)
        : `ui/assets/sights/${key}-${ammo}.svg`;
      if (reticle.dataset.file !== file) { reticle.dataset.file = file; reticle.src = file; }
      this.frame(e);
      return () => {
        camera.position.copy(saved.pos);
        camera.quaternion.copy(saved.quat);
        camera.fov = saved.fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
      };
    },

    /** The layers, placed for the canvas. `e` the eased share. */
    frame(e) {
      const rect = page.canvas?.getBoundingClientRect?.() ?? { width: innerWidth, height: innerHeight };
      const vw = rect.width || innerWidth, vh = rect.height || innerHeight;
      const R = c.circle * vh / 2;
      const k = R / c.svg.r;
      const cx = vw / 2, cy = vh / 2 - optic * vh;
      root.hidden = false;
      const key = `${vw}x${vh}`;
      if (key !== sizeKey) {
        sizeKey = key;
        reticle.style.width = reticle.style.height = `${c.svg.size * k}px`;
        tube.style.width = tube.style.height = `${2 * R}px`;
      }
      reticle.style.transform = `translate(${cx - c.svg.cx * k}px,${cy - c.svg.cy * k}px)`;
      tube.style.transform = `translate(${cx - R}px,${cy - R}px)`;
      const s = c.shadow;
      const hole = R * s.hole;
      const span = Math.ceil(Math.max(vw, vh) * 2 + hole * 2);
      if (Math.abs(hole - holeDrawn) > 0.5) {
        holeDrawn = hole;
        const inner = hole * (1 - s.feather);
        shadow.style.width = shadow.style.height = `${span * 2}px`;
        shadow.style.background = `radial-gradient(circle closest-side, rgba(0,0,0,0) ${inner.toFixed(1)}px, rgba(0,0,0,0.6) ${(inner + (hole - inner) * 0.6).toFixed(1)}px, #000 ${hole.toFixed(1)}px)`;
      }
      shadow.style.transform = `translate(${cx - span + eye.x * R}px,${cy - span - eye.y * R}px)`;
      black.style.opacity = (1 - e).toFixed(3);
    },
  };
}
