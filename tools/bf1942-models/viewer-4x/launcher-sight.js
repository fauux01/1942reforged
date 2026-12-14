// Local mod (the owner, 2026-11-24; features/tank-sight, "Launcher sights"):
// the bazooka's and the Panzerschreck's sights, for their real rockets
// (`ballistics.js` `TANK_GUNS`, `?tankguns=1`: 83 and 110 m/s under Earth's
// gravity, 7.3 m and 4.2 m of drop at 100 m).
//
// A rocket leaves along the view (`hand-aim.js`: the eye, the view's axis),
// so the middle of the screen is where it goes at no range, and the range
// marks stand below it, each as far as the rocket falls by that range: put
// the mark for the distance on the tank and the tube is laid that much high,
// as the real front sights did it. The marks are drawn from the flight
// itself (`dropAt`), in angle, so they hold at any field of view.
//
//   - Aimed (the right button, 1.2x): the weapon's own iron sight on the
//     centre (`ads.js` `LAUNCHER_ADS`) and over it only the range marks, a
//     short bar either side and the range beside it. The HUD's crosshair goes.
//     (A drawn frame, peep and shield came first; the owner: two sights at
//     once, the model's beside the drawn one, was not realistic.)
//   - From the hip: a small range ladder under the crosshair, the same marks.

import { TANK_GUNS, tankGunRow, tankRoundLaw, dropAt } from './ballistics.js';
import { WEAPON_GRAFT } from './weapon-graft.js';
import { elevationFor } from './ballistics.js';
import { launcherSteps, launcherStep } from './ads.js';
import { HAND_AIM_LIFT } from './hand-aim.js';
import { createKeyHint, keyHintHtml } from './key-hint.js';

export const LAUNCHER_SIGHT = {
  on: TANK_GUNS.on,
  /** The ranges each weapon's sight is marked for (m). */
  ranges: { bazooka: [50, 100, 150, 200], panzerschreck: [50, 100, 150, 200], panzerfaust: [30, 60, 80] },
  /** Seconds the range hint stays up as the bazooka comes to hand. */
  hintSeconds: 4,
  /** The launchers this takes over (the Panzerschreck to come; the
   *  Panzerfaust, features/panzerfaust). */
  kinds: ['bazooka', 'panzerfaust'],
  /** The keys that step the sight's range, aimed (`ads.js` `LAUNCHER_ADS.steps`). */
  rangeUp: 'ArrowUp', rangeDown: 'ArrowDown',
  /** The aimed view's magnification (retail's zoom is 2x, 0.5 rad; the real
   *  sights were open, at none): the hip's 1 rad field over this. */
  zoom: 1.2,
  /** The aimed sight shows once the view is within this share (x 0.5) of
   *  the zoom's field. */
  showAt: 0.6,
};

const DEG = Math.PI / 180;
const NS = 'http://www.w3.org/2000/svg';

/** `page`: `handWeapon`, `isZoomed()`, `camera`, `canvas`, `hudCanvas`,
 *  `gameHud`, `dead`, `menuUp`, `thirdPerson`. */
export function createLauncherSight(page) {
  const inert = { frame() {}, get state() { return { on: false }; } };
  if (typeof document === 'undefined' || !LAUNCHER_SIGHT.on) return inert;

  const root = document.createElementNS(NS, 'svg');
  root.id = 'launcher-sight';
  root.setAttribute('aria-hidden', 'true');
  root.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:1;pointer-events:none;overflow:hidden';
  root.style.display = 'none';
  const hudAt = page.hudCanvas;
  if (hudAt?.parentNode) hudAt.parentNode.insertBefore(root, hudAt);
  else document.body.append(root);

  let drawnKey = '';
  let hidden = false;
  let state = { mode: null };
  /** The drop's angle (deg below the view's axis) by weapon and range, once. */
  const angles = new Map();

  function weaponOf(hw) {
    const row = tankGunRow(hw?.group);
    if (!row?.ammo?.heat) return null;
    const name = String(hw.name ?? hw.group?.weapon ?? '');
    if (/panzerfaust/i.test(name)) return 'panzerfaust';
    return /panzers?c?hreck/i.test(name) ? 'panzerschreck' : 'bazooka';
  }

  function dropAngles(kind, hw) {
    if (angles.has(kind)) return angles.get(kind);
    const law = tankRoundLaw(hw.group);
    const out = new Map();
    const all = new Set(LAUNCHER_SIGHT.ranges[kind]);
    for (const r of all) out.set(r, Math.atan(dropAt(law.speed, law.k, r).drop / r) / DEG);
    angles.set(kind, out);
    return out;
  }

  function hideCrosshair(on) {
    if (on === hidden) return;
    hidden = on;
    const ch = document.getElementById('crosshair');
    if (ch) ch.style.visibility = on ? 'hidden' : '';
    const hud = page.gameHud;
    if (hud) { hud.skipGroups = on ? new Set(['crosshair']) : null; hud.requestRepaint?.(); }
  }

  function off() {
    HAND_AIM_LIFT.rad = 0;
    if (root.style.display !== 'none') root.style.display = 'none';
    hideCrosshair(false);
    drawnKey = '';
    state = { mode: null };
  }

  const el = (name, attrs) => {
    const e = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };

  /** Draw for `mode` ('hip' or 'aim'), the view `fov` (vertical, deg), the
   *  canvas `vw` x `vh`. */
  function draw(kind, mode, fov, vw, vh, marks) {
    root.replaceChildren();
    root.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    const cx = vw / 2, cy = vh / 2;
    const unit = (vh / 2) / Math.tan(fov / 2 * DEG);           // px per tan
    const yAt = deg => cy + Math.tan(deg * DEG) * unit;
    const xAt = deg => cx + Math.tan(deg * DEG) * unit;
    const defs = el('defs', {});
    defs.innerHTML = '<filter id="ls-dark" x="-20%" y="-20%" width="140%" height="140%">'
      + '<feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="#000" flood-opacity="0.8"/></filter>';
    root.append(defs);
    const ranges = LAUNCHER_SIGHT.ranges[kind];

    // From the hip nothing (the owner, 2026-11-24: the ladder made the
    // bazooka "super easy to aim"); the hip cross is gone too
    // (`kit-swaps.js` `LAUNCHER_WORDS`).
    if (mode === 'hip') return;

    // The owner's M1 bazooka carries its own range bars (100, 200, 300 m,
    // `weapon-graft.js`): nothing drawn over it.
    if (kind === 'bazooka' && WEAPON_GRAFT.on) return;
    // The Panzerfaust is aimed through its own leaf over the warhead's rim
    // (`ads.js` `LAUNCHER_ADS`): nothing drawn over it either.
    if (kind === 'panzerfaust') return;
    // Aimed: the weapon's own iron sight is on the centre (`ads.js`
    // `LAUNCHER_ADS`); over it only the range marks, a short bar either side
    // of the line and the range beside it, in the sight's dark ink.
    const g = el('g', { stroke: '#16140f', 'stroke-width': Math.max(1.5, vh * 0.0022), fill: 'none' });
    const inner = xAt(0.35) - cx, outer = xAt(kind === 'bazooka' ? 1.5 : 1.2) - cx;
    for (const r of ranges) {
      const y = yAt(marks.get(r));
      g.append(el('line', { x1: cx - outer, y1: y, x2: cx - inner, y2: y }));
      g.append(el('line', { x1: cx + inner, y1: y, x2: cx + outer, y2: y }));
      const t = el('text', { x: cx + outer + vh * 0.008, y: y + vh * 0.006, fill: '#16140f', stroke: 'none',
        'font-family': 'Futura, "Trebuchet MS", sans-serif', 'font-size': Math.max(11, vh * 0.017), 'font-weight': 600 });
      t.textContent = String(r);
      g.append(t);
    }
    root.append(g);
  }

  // The range steps: up and down arrow while aimed, a word on the screen.
  const toast = document.createElement('div');
  toast.setAttribute('aria-hidden', 'true');
  toast.className = 'bf-hud-note';   // hidden with the HUD (map.html, H)
  toast.style.cssText = 'position:fixed;left:50%;bottom:22%;transform:translateX(-50%);z-index:3;pointer-events:none;'
    + 'font:600 15px/1 Futura,"Trebuchet MS",sans-serif;letter-spacing:.12em;color:#f2ead8;'
    + 'text-shadow:0 1px 2px #000,0 0 8px rgba(0,0,0,.8);opacity:0;transition:opacity .25s';
  document.body.append(toast);
  let toastTimer = 0;
  const elevations = new Map();   // `${kind}|${range}` -> radians

  // The hint (the owner, 2026-11-25: "some ui telling you that you can change
  // the range ... with the arrow keys down and up each time you equip the
  // bazooka for a couple of seconds"): over the weapon bar, as it comes to
  // hand, for `hintSeconds`. Key caps drawn in CSS, plain text inside.
  const hint = createKeyHint([[['RMB'], 'AIM'], [['&uarr;', '&darr;'], 'RANGE 15 / 100 / 200 M']]);
  let hintFor = null;
  // The ranges are the weapon's own steps (the bazooka's 15 / 100 / 200 m,
  // the Panzerfaust's 30 / 60 / 80 m).
  const showHint = hw => {
    const steps = launcherSteps(hw);
    if (steps) hint.el.innerHTML = keyHintHtml([[['RMB'], 'AIM'], [['&uarr;', '&darr;'], `RANGE ${steps.map(s => s.range).join(' / ')} M`]]);
    hint.show(LAUNCHER_SIGHT.hintSeconds);
  };
  const hideHint = () => hint.hide();
  addEventListener('keydown', e => {
    if (e.code !== LAUNCHER_SIGHT.rangeUp && e.code !== LAUNCHER_SIGHT.rangeDown) return;
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const hw = page.handWeapon;
    const steps = weaponOf(hw) ? launcherSteps(hw) : null;
    if (!steps || !page.isZoomed?.() || page.dead || page.menuUp) return;
    const now = Math.max(0, Math.min(steps.length - 1, hw.rangeStep ?? 0));
    const next = Math.max(0, Math.min(steps.length - 1, now + (e.code === LAUNCHER_SIGHT.rangeUp ? 1 : -1)));
    hw.rangeStep = next;
    toast.textContent = `${steps[next].range} M`;
    toast.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.style.opacity = '0'; }, 1200);
  });

  return {
    get state() { return { ...state }; },
    /** Once a frame, after the camera's field of view is final. */
    frame() {
      const hw = page.handWeapon;
      const kind = weaponOf(hw);
      // The hint each time a weapon with range steps comes to hand.
      const stepped = kind && LAUNCHER_SIGHT.kinds.includes(kind) && !!launcherSteps(hw) && !page.dead;
      if (stepped && hintFor !== hw) { hintFor = hw; showHint(hw); }
      else if (!stepped && hintFor) { hintFor = null; hideHint(); }
      if (!kind || page.dead || page.menuUp || page.thirdPerson) { off(); return; }
      // The Panzerschreck as retail for now: its own zoom and cross, nothing
      // drawn (the owner, 2026-11-24: "German bazooka isn't ready either").
      if (!LAUNCHER_SIGHT.kinds.includes(kind)) { off(); return; }
      // The launcher's zoom, to the sights' own near-none (once per weapon).
      const z = hw.data?.zoom;
      if (z && !z.launcherZoom) { z.launcherZoom = z.fov; z.fov = 1 / LAUNCHER_SIGHT.zoom; }
      const camera = page.camera;
      const zoomFov = hw.data?.zoom?.fov > 0 ? hw.data.zoom.fov / DEG : null;
      // Aimed once the view has narrowed most of the way to the zoom; the
      // ladder from the hip at whatever field the view has (its own setting,
      // or easing back out), redrawn as it changes.
      const zoomed = !!page.isZoomed?.();
      const aimed = zoomed && zoomFov && camera.fov <= zoomFov * (1 + LAUNCHER_SIGHT.showAt * 0.5);
      const mode = aimed ? 'aim' : (zoomed ? null : 'hip');
      if (!mode) { off(); return; }
      const rect = page.canvas?.getBoundingClientRect?.() ?? { width: innerWidth, height: innerHeight };
      const vw = Math.round(rect.width || innerWidth), vh = Math.round(rect.height || innerHeight);
      const fov = camera.fov;
      const key = `${kind}|${mode}|${vw}x${vh}|${fov.toFixed(2)}`;
      if (key !== drawnKey) {
        drawnKey = key;
        draw(kind, mode, fov, vw, vh, dropAngles(kind, hw));
      }
      if (root.style.display !== '') root.style.display = '';
      hideCrosshair(mode === 'aim');
      // Aimed on a range step: the rocket laid high for that range, so it
      // lands on the screen's centre there (`hand-aim.js` `HAND_AIM_LIFT`).
      const step = zoomed ? launcherStep(hw) : null;
      let lift = 0;
      if (step) {
        const key = `${kind}|${step.range}`;
        if (!elevations.has(key)) {
          const law = tankRoundLaw(hw.group);
          elevations.set(key, elevationFor(law.speed, law.k, step.range));
        }
        lift = elevations.get(key);
      }
      HAND_AIM_LIFT.rad = lift;
      const marks = dropAngles(kind, hw);
      state = { mode, kind, fov: +fov.toFixed(2), range: step?.range ?? null, liftDeg: +(lift / DEG).toFixed(3),
        marks: Object.fromEntries([...marks].map(([r, a]) => [r, +a.toFixed(3)])) };
    },
  };
}
