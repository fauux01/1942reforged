// Local mod: a sniper scope that feels like glass in front of an eye, not a
// picture over a zoomed camera (the owner, 2026-11-15: "Let's work a bit with
// the sniper mechanic, I think we can modernise this a bit more").
//
// Only for a weapon with a sniper sight (`zoom.scope` and `zoom.sniperSight`:
// the K98, the No.4, the Springfield...; not the binoculars). `?scopefx=0`
// turns all of it off and the scope is the HUD's picture again.
//
//   - Face to the scope. The zoom takes `inTime` instead of a few frames: the
//     field of view narrows on an ease (`hand-fire.js` asks `scopeShare`).
//     The rifle is drawn until `hideRifleAt` of the way and the scope from
//     then on, never both (the owner: "There is a spot in the scope in
//     animation where both scope and gun is visible"); from that moment the
//     picture through the glass opens from a small bright circle to the
//     whole window, as it does when an eye comes up to an eyepiece.
//   - Three layers that trail the aim, each its own way: the tube (the
//     blackout picture), the reticle on its glass, and a black eye shadow,
//     the edge of the exit pupil an eye off the scope's axis sees creep in.
//     The aim itself (the camera, the rounds) is never moved: at rest every
//     layer is centred on it again. The reticle smears while the view moves.
//     What moves them, most to least (the owner): walking (a bob that shakes
//     all three and swings the eye shadow far enough to black out the
//     scope, and blurs the view), a fast turn of the mouse, and hardly at all
//     a slow one (`aimCurve`).
//   - A shot kicks all three, the eye shadow most.
//   - The lens (`post-fx.js`, only with the post chain: ENHANCED GRAPHICS): a
//     fixed focus, everything nearer than `focus.near` soft and sharp from
//     `focus.far` on (read off the world's depth), and the window's edge soft,
//     a little stretched and fringed, as old glass is.
//
// The layers are DOM over the 3D canvas, under the HUD's own canvas, moved by
// transforms only; the HUD's own scope picture is not drawn while they are up
// (`optic-overlay.js` `SCOPE_LAYER`).

import { OPTICS, RETICLES, SCOPE_LAYER, opticRect, reticleFor } from './optic-overlay.js';

export const SCOPE_FEEL = {
  on: (() => { try { return new URLSearchParams(location.search).get('scopefx') !== '0'; } catch { return true; } })(),
  /** Seconds to bring the eye to the scope, and to take it away. */
  inTime: 0.45,
  outTime: 0.14,
  /** The rifle stays drawn until this far into the scope-in. */
  hideRifleAt: 0.7,
  /** The scope-in (the owner, 2026-11-15: "when going into sniper scope
   *  mode, do the same animation as no4 rifle without scope ... and then
   *  fade to black, then fade out to black revealing the sniper scope"):
   *    - to `fadeAt`: the rifle comes up to the eye as an iron-sighted rifle
   *      does (ads.js `applyAds`, the scope's own axis as the sight line), the
   *      view narrowing to the iron sights' `raiseFov` (radians: the No4's
   *      and the K98's zoom, 0.4);
   *    - `fadeAt` to `hideRifleAt`: to black;
   *    - at `hideRifleAt`: the rifle goes, the scope's zoom is taken;
   *    - from there: the black lifts off the scope picture.
   *  Coming out runs the same way back, in `outTime`. `?scoperaise=0` keeps
   *  the scope's own zoom from the hip, with the fade. */
  raise: (() => { try { return new URLSearchParams(location.search).get('scoperaise') !== '0'; } catch { return true; } })(),
  raiseFov: 0.4,
  fadeAt: 0.45,
  /** How much a turn of the view moves the layers, by its speed (screen
   *  heights a second): nothing below `slow`, all of it from `fast`. */
  aimCurve: { slow: 0.6, fast: 4.5 },
  /** Each layer: how fast it catches up (1/s), how far it trails per screen
   *  height the view moves, the most it may (screen heights), and how far
   *  the walk swings it (screen heights at a run). */
  ring: { rate: 8, gain: 0.45, max: 0.14, walk: 0.06 },
  reticle: { rate: 10, gain: 0.32, max: 0.1, walk: 0.045,
    /** The reticle's smear: px of blur per screen height a second the view
     *  moves, and the most; and at a run. */
    smear: 1.4, smearMax: 6, walkSmear: 4 },
  // The eye shadow trailed a turn by ~1.5x its speed and blacked the scope
  // out on any but a slow pan (2026-12-17): a third of the trail, caught up
  // about twice as fast, and never more than part-way across.
  shadow: { rate: 6, gain: 1.8, max: 0.6, walk: 1.1,
    /** The hole's radius at rest, as a share of the window's (past the
     *  tube's own worn edge, which shows), and its soft edge. */
    hole: 1.3, feather: 0.2,
    /** Where the hole starts as the eye comes up (a share of the window's). */
    from: 1.3 },
  /** The walk: the soldier's speed (m/s) from which it starts and at which it
   *  is whole, the bob's steps a second per m/s, and the view's blur at a
   *  run (0..1). */
  // (Scoped, he walks at about 2 m/s: that is a whole walk.)
  walk: { from: 0.2, full: 1.8, stepHz: 0.9, blur: 0.75 },
  /** A shot's jolt, screen heights: up, and a little to either side. */
  kick: { ring: 0.035, reticle: 0.025, shadow: 0.16, side: 0.5 },
  /** The fixed focus, metres: soft nearer than `near`, sharp from `far`.
   *  Off (the owner, 2026-11-15: "disable the depth of field blur when
   *  focusing in, it takes too much cpu power to be worth it"): the depth
   *  pass is skipped and nothing is soft by distance. The rest of the lens
   *  (edge, fringe, the walk's blur) stays. `?scopedof=1` puts it back. */
  focus: {
    on: (() => { try { return new URLSearchParams(location.search).get('scopedof') === '1'; } catch { return false; } })(),
    near: 35, far: 95,
  },
  /** The glass: barrel stretch at the window's edge, colour fringe, edge blur. */
  // `distort` 0 (the owner, 2026-11-15: the stretching at the screen's top,
  // bottom and sides "doesn't look good, just remove it"): the barrel
  // stretch pulled the picture from past the frame's edge, smearing its last
  // rows and columns. The fringe and the soft edge stay.
  lens: { distort: 0, chroma: 0.004, edge: 0.55 },
  /** With the PiP scope (pip-scope.js), each layer's share of its turn
   *  `gain`: the eye shadow half (the owner, 2026-11-16: "that gradient most
   *  sensitive is just a bit too sensitive when moving the mouse, maybe half
   *  the sensitivity?"). The walk and a shot's jolt are as they were. */
  pipTurn: { ring: 1, reticle: 1, shadow: 0.5 },
};

/** The window's radius in the scope picture's own units (`optic-overlay.js`
 *  `SIZE`), measured off `sniper_wide.png`: clear from x 664 to 2883 of its
 *  3640 at the middle row, so 1109.5 / 2. */
const WINDOW_R = 554.75;
const SIZE = { w: 1820, h: 1024 };
const RETICLE_MIDDLE = { x: 910, y: 512 };

/** A weapon whose zoom is a sniper's scope. */
export function isSniperScope(hw) {
  const z = hw?.data?.zoom;
  return !!(SCOPE_FEEL.on && z?.scope && z.sniperSight && z.fov > 0);
}

/** `hand-fire.js`: step the eye toward the scope (or away) and return the
 *  eased share, 0 at the hip to 1 at the eyepiece. */
export function scopeShare(hw, zoomed, dt) {
  const s = hw.scopeIn ?? 0;
  const next = zoomed ? Math.min(1, s + dt / SCOPE_FEEL.inTime) : Math.max(0, s - dt / SCOPE_FEEL.outTime);
  hw.scopeIn = next;
  return next * next * (3 - 2 * next);
}

/** The black over the view through the scope-in: 0 to 1 from `fadeAt` to
 *  `hideRifleAt`, back to 0 by the end. `raw` is `hw.scopeIn`. */
export function scopeBlack(raw) {
  const c = SCOPE_FEEL;
  const ss = t => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };
  if (!(raw > c.fadeAt)) return 0;
  if (raw <= c.hideRifleAt) return ss((raw - c.fadeAt) / (c.hideRifleAt - c.fadeAt));
  return 1 - ss((raw - c.hideRifleAt) / (1 - c.hideRifleAt));
}

/** Local mod (pip-scope.js): the three layers' motion while the PiP scope is
 *  up, for its lens to draw (the owner, 2026-11-16: "remember the original
 *  there are 3 elements: sniper rectile, sniper internal scope png mask circle
 *  thingy and lastly a gradient circle map with black borders ... the most
 *  sensitive gradient moves a lot, enough to block the whole view of the
 *  rectile and view. also the original mechanic the rectile goes out of focus
 *  if you move too much"). The same springs as the old layers, in the lens's
 *  units: a lens radius is the old picture's window radius, +y up. `smear` is
 *  the reticle's blur (lens radii), `blur` the view's own softness (0..1). */
export const SCOPE_MOTION = {
  on: false,
  ring: { x: 0, y: 0 }, reticle: { x: 0, y: 0 }, shadow: { x: 0, y: 0 },
  smear: 0, blur: 0,
};

/** `page`: `camera`, `handWeapon`, `postFx`, `scopeSoldier()`, `canvas` (the
 *  3D view's), `hudCanvas`, `soldier` (his speed), `menuUp` (the Escape menu),
 *  `dead` (the local soldier is dead: the kill cam, the spawn screen). */
export function createScopeFeel(page) {
  if (typeof document === 'undefined' || !SCOPE_FEEL.on) return { frame() {}, state: { share: 0 } };
  SCOPE_LAYER.on = true;
  const root = document.createElement('div');
  root.id = 'scope-layer';
  root.setAttribute('aria-hidden', 'true');
  root.style.cssText = 'position:fixed;inset:0;z-index:1;pointer-events:none;overflow:hidden;contain:strict';
  root.hidden = true;
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const place = 'position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform';
  const reticle = document.createElement('img');
  reticle.alt = '';
  reticle.style.cssText = place;
  const ring = document.createElement('div');
  ring.style.cssText = `${place};background:url(maps/_shared/hud/optics/${OPTICS.sniper.file}.png) 0 0/100% 100% no-repeat;`
    + 'box-shadow:0 0 0 200vmax #000';
  const shadow = document.createElement('div');
  shadow.style.cssText = `${place};border-radius:50%`;
  root.append(reticle, ring, shadow);
  // Beside the HUD's canvas, just under it: whatever covers the HUD (the
  // Escape menu, the spawn screen) covers the scope too.
  // The scope-in's black: over the rifle and the scope picture, under the HUD.
  const black = document.createElement('div');
  black.setAttribute('aria-hidden', 'true');
  black.style.cssText = 'position:fixed;inset:0;z-index:1;pointer-events:none;background:#000;opacity:0';
  black.hidden = true;
  let blackDrawn = 0;
  const hudAt = page.hudCanvas;
  if (hudAt?.parentNode) { hudAt.parentNode.insertBefore(root, hudAt); hudAt.parentNode.insertBefore(black, hudAt); }
  else document.body.append(root, black);

  const layer = () => ({ x: 0, y: 0 });
  const off = { ring: layer(), reticle: layer(), shadow: layer() };
  let lastYaw = null, lastPitch = 0, lastAt = performance.now();
  let shots = -1, holeDrawn = -1, smearDrawn = -1, reticleKey = null;
  let stepPhase = 0, wander = 0;
  let last = { share: 0 };

  const dir = { x: 0, y: 0, z: 0 };
  function aim(camera) {
    const e = camera.matrixWorld.elements;
    dir.x = -e[8]; dir.y = -e[9]; dir.z = -e[10];
    return { yaw: Math.atan2(-dir.x, -dir.z), pitch: Math.asin(Math.max(-1, Math.min(1, dir.y))) };
  }
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const clamp = (v, m) => Math.max(-m, Math.min(m, v));

  /** The layers' springs a frame: the view's turn (against `fovV`, the
   *  zoomed view's height, radians), the walk's bob and a shot's jolt; the
   *  offsets in `off`, in screen heights of that view. */
  function stepMotion(dt, hw, fovV, turnGain = null) {
    // How far the view turned this frame, in screen heights.
    const { yaw, pitch } = aim(page.camera);
    let dx = 0, dy = 0;
    if (lastYaw !== null) {
      // Yaw grows to the left; dx is + for a turn to the right.
      dx = clamp(-wrap(yaw - lastYaw) / fovV, 0.5);
      dy = clamp((pitch - lastPitch) / fovV, 0.5);
    }
    lastYaw = yaw; lastPitch = pitch;
    const c = SCOPE_FEEL;
    // How fast the view turns, and how much of it reaches the layers: a
    // slow track hardly moves them, a flick does.
    const speed = Math.hypot(dx, dy) / dt;
    const turn = smooth(c.aimCurve.slow, c.aimCurve.fast, speed);
    // The walk: a bob in step with his feet, a figure of eight, and a slow
    // wander of the eye on top.
    const soldier = page.soldier;
    const ms = soldier?.takingSteps ? soldier.speed : 0;
    const walk = smooth(c.walk.from, c.walk.full, ms);
    stepPhase += dt * Math.PI * 2 * c.walk.stepHz * Math.max(ms, 0.5);
    wander += dt * (0.7 + walk * 1.6);
    const bobX = Math.sin(stepPhase) + 0.35 * Math.sin(wander * 1.7 + 1.3);
    const bobY = 0.6 * Math.sin(stepPhase * 2 + 0.5) + 0.3 * Math.sin(wander * 1.3);
    // Each layer is left behind by the turn, then eases back on centre.
    // Turning right moves the world left: the layer, a beat late, sits to
    // the left (screen x down-right, so a turn right is -x, a look up +y).
    for (const k of ['ring', 'reticle', 'shadow']) {
      const p = c[k], o = off[k];
      const g = p.gain * (turnGain?.[k] ?? 1);
      o.x = clamp(o.x - dx * g * turn + bobX * p.walk * walk * dt * p.rate, p.max);
      o.y = clamp(o.y + dy * g * turn + bobY * p.walk * walk * dt * p.rate, p.max);
      const back = Math.exp(-p.rate * dt);
      o.x *= back; o.y *= back;
    }
    // A shot: all three jolt up, the eye shadow most.
    const fired = hw.group?.shots ?? 0;
    if (shots >= 0 && fired > shots) {
      const side = () => (Math.random() * 2 - 1) * c.kick.side;
      for (const k of ['ring', 'reticle', 'shadow']) {
        off[k].y = clamp(off[k].y - c.kick[k], c[k].max * 1.5);
        off[k].x = clamp(off[k].x + c.kick[k] * side(), c[k].max * 1.5);
      }
    }
    shots = fired;
    return { speed, turn, walk };
  }

  function hide() {
    if (!root.hidden) root.hidden = true;
    lastYaw = null;
    for (const o of Object.values(off)) { o.x = 0; o.y = 0; }
    if (page.postFx) page.postFx.scope = null;
    last = { share: 0 };
  }

  return {
    get state() { return { ...last, off: JSON.parse(JSON.stringify(off)) }; },

    /** Once a frame, after the camera is final and before the draw. */
    frame() {
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(1e-4, (now - lastAt) / 1000));
      lastAt = now;
      const hw = page.handWeapon;
      const hud = page.hudCanvas;
      // Dead: no scope and no black over the kill cam (the owner, 2026-11-16:
      // "when I die while in sniper scoped mode, the kill cam still show the
      // sniper scope overlay"). `hand-fire.js` steps `scopeIn` only while he
      // lives, so it froze at the eyepiece; set back, the next life starts at
      // the hip.
      if (page.dead) {
        if (hw && hw.scopeIn) hw.scopeIn = 0;
        if (blackDrawn) { blackDrawn = 0; black.style.opacity = '0'; black.hidden = true; }
        hide();
        return;
      }
      // The PiP scope (pip-scope.js) draws its own, in the lens: none of this
      // overlay, but the same layers' motion (`SCOPE_MOTION`).
      if (isSniperScope(hw) && hw.pipActive) {
        if (blackDrawn) { blackDrawn = 0; black.style.opacity = '0'; black.hidden = true; }
        if (!root.hidden) root.hidden = true;
        if (page.postFx) page.postFx.scope = null;
        const pr = hw.scopeIn ?? 0;
        if (!(pr > 0.05) || page.menuUp || page.thirdPerson) {
          lastYaw = null;
          for (const o of Object.values(off)) { o.x = 0; o.y = 0; }
          SCOPE_MOTION.on = false;
          return;
        }
        // The turn against the scope's own zoom, as the old view measured it.
        const zoomFov = hw.data?.zoom?.fov > 0 ? hw.data.zoom.fov : page.camera.fov * Math.PI / 180;
        const { speed, turn, walk } = stepMotion(dt, hw, zoomFov, SCOPE_FEEL.pipTurn);
        const c = SCOPE_FEEL;
        const rect = page.canvas?.getBoundingClientRect?.() ?? { width: innerWidth, height: innerHeight };
        const vw = rect.width || innerWidth, vh = rect.height || innerHeight;
        const s = opticRect(vw, vh, OPTICS.sniper).w / SIZE.w;
        const win = WINDOW_R * s / vh;
        for (const k of ['ring', 'reticle', 'shadow']) {
          SCOPE_MOTION[k].x = off[k].x / win;
          SCOPE_MOTION[k].y = -off[k].y / win;
        }
        const smearPx = Math.min(c.reticle.smearMax, speed * c.reticle.smear * turn + walk * c.reticle.walkSmear);
        SCOPE_MOTION.smear = smearPx / (WINDOW_R * s);
        SCOPE_MOTION.blur = Math.min(1, walk * c.walk.blur + turn * 0.35);
        SCOPE_MOTION.on = true;
        return;
      }
      SCOPE_MOTION.on = false;
      const raw = isSniperScope(hw) ? (hw.scopeIn ?? 0) : 0;
      // The fade to black and back (`scopeBlack`), over the rifle and the
      // scope both.
      const dark = page.menuUp || page.thirdPerson ? 0 : scopeBlack(raw);
      if (Math.abs(dark - blackDrawn) > 0.004) {
        blackDrawn = dark;
        black.style.opacity = dark.toFixed(3);
        black.hidden = !(dark > 0.004);
      }
      // The scope only once the rifle is gone (`hand-fire.js` hides it past
      // `hideRifleAt`): its own opening runs over the rest of the way.
      const share = Math.max(0, (raw - SCOPE_FEEL.hideRifleAt) / (1 - SCOPE_FEEL.hideRifleAt));
      if (raw <= SCOPE_FEEL.hideRifleAt || page.menuUp || !hud || hud.hidden
        || getComputedStyle(hud).visibility === 'hidden' || page.thirdPerson) {
        hide();
        return;
      }
      const e = share * share * (3 - 2 * share);
      const camera = page.camera;
      const rect = page.canvas?.getBoundingClientRect?.() ?? { left: 0, top: 0, width: innerWidth, height: innerHeight };
      const vw = rect.width, vh = rect.height;
      if (!(vw > 0 && vh > 0)) { hide(); return; }

      const { speed, turn, walk } = stepMotion(dt, hw, camera.fov * Math.PI / 180);
      const c = SCOPE_FEEL;

      // Placement: the picture as the HUD fitted it, in CSS px.      const r = opticRect(vw, vh, OPTICS.sniper);
      const s = r.w / SIZE.w;
      const winR = WINDOW_R * s;
      const cx = vw / 2, cy = vh / 2;
      root.hidden = false;
      const ox = off.ring.x * vh, oy = off.ring.y * vh;
      ring.style.width = `${r.w}px`;
      ring.style.height = `${r.h}px`;
      ring.style.transform = `translate(${r.x + ox}px,${r.y + oy}px)`;
      const key = reticleFor(page.scopeSoldier?.());
      if (key !== reticleKey) { reticleKey = key; reticle.src = `maps/_shared/hud/optics/${RETICLES[key]}.png`; }
      reticle.style.width = `${SIZE.w * s}px`;
      reticle.style.height = `${SIZE.h * s}px`;
      reticle.style.transform = `translate(${cx - RETICLE_MIDDLE.x * s + off.reticle.x * vh}px,${cy - RETICLE_MIDDLE.y * s + off.reticle.y * vh}px)`;
      // The smear: the view's speed (screen heights a second), and the walk.
      const smear = Math.min(c.reticle.smearMax, speed * c.reticle.smear * turn + walk * c.reticle.walkSmear);
      const smearNow = smearDrawn < 0 ? smear : smearDrawn + (smear - smearDrawn) * (1 - Math.exp(-14 * dt));
      if (Math.abs(smearNow - smearDrawn) > 0.05 || (smearNow < 0.05 && smearDrawn !== 0)) {
        smearDrawn = smearNow < 0.05 ? 0 : smearNow;
        reticle.style.filter = smearDrawn ? `blur(${smearDrawn.toFixed(2)}px)` : '';
      }
      // The eye shadow: a black field with a soft round hole, opening as the
      // eye comes up.
      const hole = winR * (c.shadow.from + (c.shadow.hole - c.shadow.from) * e);
      const span = Math.ceil(Math.max(vw, vh) * 2 + hole * 2);
      if (Math.abs(hole - holeDrawn) > 0.5) {
        holeDrawn = hole;
        const inner = hole * (1 - c.shadow.feather);
        shadow.style.width = shadow.style.height = `${span * 2}px`;
        shadow.style.background = `radial-gradient(circle closest-side, rgba(0,0,0,0) ${inner.toFixed(1)}px, rgba(0,0,0,0.55) ${(inner + (hole - inner) * 0.55).toFixed(1)}px, #000 ${hole.toFixed(1)}px)`;
      }
      shadow.style.transform = `translate(${cx - span + off.shadow.x * vh}px,${cy - span + off.shadow.y * vh}px)`;

      // The lens, centred on the tube as it is drawn.
      if (page.postFx) {
        page.postFx.scope = {
          share: e,
          cx: (cx + ox) / vw, cy: 1 - (cy + oy) / vh,
          r: winR / vh,
          distort: c.lens.distort, chroma: c.lens.chroma, edge: c.lens.edge,
          // The view itself soft while he walks, and through a fast turn.
          motion: Math.min(1, walk * c.walk.blur + turn * 0.35),
          near: c.focus.on ? c.focus.near : 0, far: c.focus.on ? c.focus.far : 0,
        };
      }
      last = { share: e, winR, hole, walk, turn };
    },
  };
}
