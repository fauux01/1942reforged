// Local mod (features/spectator-mode): follow any bot of a single-player
// round, in third person or from its own eyes, on foot or in a hull (the
// owner, 2026-11-30: "add spectator mode beside free cam for singleplayer,
// where I can follow any bot in 3rd person and first person view, to see
// them ADS, aim, run around ... same with bots flying, driving, sailing etc.
// Should be able to cycle through all the bots in a match, maybe also select
// from the leaderboard").
//
// It is the free camera's place in the frame (`local-player.js`
// `frameCameras`): while the human has no body and a bot is followed, the
// camera is put on that bot instead of flown. Nothing of the bot is touched
// but, from its eyes, the helmet hung on its head (it would fill the view).
//
//   - Third person: an orbit round the bot's head (on foot) or its hull,
//     kept relative to its heading, so it stays behind it as it turns. The
//     mouse swings it round (the free camera's own look, `look`), the wheel
//     takes it in and out.
//   - First person: at the bot's eyes, looking where it aims (its yaw and
//     pitch); flying a plane or driving, along the hull. Its own arms and
//     weapon are what it holds them as.
//   - Keys while following: Left / Right (or [ / ]) the bot before / after,
//     C or V first / third person, F back to the free camera. A bot's row on
//     the hold-TAB board follows it. The deploy screen's "Spectate" starts it.
//
// `?spectate=0` takes it away. Test hook `window.__spectate` (`?shots=1`).

import * as THREE from './vendor/three.module.js';
import { VIEW } from './soldier.js';
import { createBotViewmodel } from './bot-viewmodel.js';

const PARAMS = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);

export const SPECTATOR = {
  enabled: PARAMS.get('spectate') !== '0',
  on: false,
  /** 'third' or 'first'. */
  view: 'third',
  /** The followed bot's player id. */
  target: null,
  /** Third person: metres behind (on foot; a hull adds its own size). */
  distance: 3.4,
  /** Lens: the player's own field of view (soldier.js `VIEW`, the VIDEO
   *  setting), and the near plane from the eyes and behind (m). */
  get fov() { return VIEW.fov; },
  nearFirst: 0.04, nearThird: 0.2,
  /** How fast the orbit turns after the bot's heading (1/s). */
  follow: 4,
};

let env = null;
let hud = null;
/** The followed bot's arms and weapon in first person (bot-viewmodel.js). */
let viewmodel = null;
/** Suppressed only during first-person rendering. */
let followedBody = null;
const hiddenParts = [];
let lens = null;
let relYaw = 0, lookYaw0 = 0, smoothYaw = null;
const hullRadius = new WeakMap();

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _box = new THREE.Box3(), _sph = new THREE.Sphere();

/** `e`: getters the page hands in: `bots()` (the referee's), `visuals()` (the
 *  bot bodies' Map by player id), `world()`, `camera()`, `look` (the free
 *  camera's yaw and pitch), `groundHeight(x, z)`, `hasBody()` (the human is
 *  on foot or seated), `teamName(team)`, `restoreLens()`. */
export function initSpectator(e) {
  env = e;
  if (typeof window === 'undefined') return;
  if (e.loader) viewmodel = createBotViewmodel(e);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('wheel', onWheel, { passive: true });
  window.addEventListener('sb-pick', ev => { if (ev.detail?.bot) startSpectating(ev.detail.key); });
  if (PARAMS.has('shots')) {
    window.__spectate = {
      start: id => startSpectating(id), stop: () => stopSpectating(), next: d => cycle(d ?? 1),
      view: v => setView(v), state: () => ({ on: SPECTATOR.on, view: SPECTATOR.view, target: SPECTATOR.target,
        name: botOf(SPECTATOR.target)?.name ?? null,
        vehicle: (v => v ? { kind: v.kind ?? null, template: v.template ?? null,
          occupancy: v.occupancy ? Object.fromEntries(Object.entries(v.occupancy).filter(([, x]) => typeof x !== 'object' || x === null)) : null } : null)(botOf(SPECTATOR.target)?.vehicle) }),
    };
  }
}

function bots() { return env?.bots?.() ?? []; }
function botOf(id) { return bots().find(b => b.playerId === id) ?? null; }
function alive(bot) {
  if (!bot) return false;
  if (env?.world?.()?.armorOf?.(bot.playerId)?.destroyed) return false;
  const vis = env?.visuals?.()?.get?.(bot.playerId);
  return !vis || vis.group?.visible !== false || !!vis.seat?.scene?.visible;
}

/** Follow `id` (a bot's player id), or the first living bot. */
export function startSpectating(id = null) {
  if (!SPECTATOR.enabled || !env || env.hasBody?.()) return false;
  const list = bots();
  const pick = (id != null && list.find(b => b.playerId === id)) || list.find(alive) || list[0];
  if (!pick) return false;
  if (!SPECTATOR.on) {
    const cam = env.camera();
    lens = { fov: cam.fov, near: cam.near };
  }
  SPECTATOR.on = true;
  setTarget(pick.playerId);
  document.documentElement.classList.add('spectating');
  showHud();
  return true;
}

export function stopSpectating() {
  if (!SPECTATOR.on) return;
  SPECTATOR.on = false;
  showHidden();
  const cam = env?.camera?.();
  if (cam && lens) { cam.fov = lens.fov; cam.near = lens.near; cam.updateProjectionMatrix(); }
  lens = null;
  document.documentElement.classList.remove('spectating');
  if (hud) hud.hidden = true;
}

function setTarget(id) {
  showHidden();
  SPECTATOR.target = id;
  smoothYaw = null;
  lookYaw0 = env.look.yaw;
  relYaw = 0;
  env.look.pitch = -0.18;
  showHud();
}

/** The next (`dir` 1) or the one before (-1) living bot, by the board's
 *  order: team, then name. */
export function cycle(dir = 1) {
  const list = bots().filter(alive)
    .sort((a, b) => (a.team ?? 0) - (b.team ?? 0) || String(a.name).localeCompare(String(b.name)));
  if (!list.length) return;
  const i = list.findIndex(b => b.playerId === SPECTATOR.target);
  const next = list[(i + dir + list.length) % list.length];
  setTarget(next.playerId);
}

export function setView(v) {
  SPECTATOR.view = v === 'first' || v === 'third' ? v : (SPECTATOR.view === 'first' ? 'third' : 'first');
  showHidden();
  smoothYaw = null;
  lookYaw0 = env.look.yaw;
  showHud();
}

function onKey(e) {
  if (!SPECTATOR.on || e.repeat && !/^Arrow/.test(e.key)) return;
  if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  const k = e.key;
  let used = true;
  if (k === 'ArrowRight' || k === ']') cycle(1);
  else if (k === 'ArrowLeft' || k === '[') cycle(-1);
  else if (k === 'c' || k === 'C' || k === 'v' || k === 'V') setView();
  else if (k === 'f' || k === 'F') stopSpectating();
  else used = false;
  if (used) { e.preventDefault(); e.stopImmediatePropagation(); }
}

function onWheel(e) {
  if (!SPECTATOR.on || SPECTATOR.view !== 'third') return;
  SPECTATOR.distance = Math.max(1.6, Math.min(40, SPECTATOR.distance * Math.exp(e.deltaY * 0.0012)));
}

/** The world position of the bone named `name` under `root`, or null. */
function boneAt(root, name, out) {
  let hit = null;
  root?.traverse?.(o => { if (!hit && o.name === name) hit = o; });
  if (!hit) return null;
  hit.updateWorldMatrix(true, false);
  return hit.getWorldPosition(out);
}

/** The body drawn for `bot`: its seated body in a hull, else its own. */
function bodyOf(bot) {
  const vis = env.visuals()?.get?.(bot.playerId);
  if (!vis) return null;
  if (bot.vehicle && vis.seat?.scene?.visible) return vis.seat.scene;
  return vis.rig?.scene ?? vis.group ?? null;
}

/** A hull's size (m), once a node. */
function radiusOf(node) {
  if (hullRadius.has(node)) return hullRadius.get(node);
  node.updateWorldMatrix(true, true);
  _box.setFromObject(node);
  const r = _box.isEmpty() ? 4 : Math.min(40, _box.getBoundingSphere(_sph).radius);
  hullRadius.set(node, r);
  return r;
}

function hideHelmet(body) {
  body?.traverse?.(o => {
    if (o.userData?.kitSlot === 'head' && o.visible) { o.visible = false; hiddenParts.push(o); }
  });
}
function showHidden() {
  for (const o of hiddenParts) o.visible = true;
  hiddenParts.length = 0;
  showBody();
  viewmodel?.hide();
}
/** The bot's own body out of the world's pass (its arms rig drawn instead). */
function hideBody(root) { followedBody = root; }
function showBody() {
  if (followedBody) document.documentElement.classList.remove('spectator-aim');
  followedBody = null;
}

// Bot LOD and equipment swaps can rewrite layers after the camera step.
// Suppress the whole figure only for this render, after those updates.
export function hideSpectatorBody() {
  const root = followedBody;
  const active = SPECTATOR.on && SPECTATOR.view === 'first' && viewmodel?.showing;
  if (active || followedBody) document.documentElement.classList.toggle('spectator-aim', !!active);
  if (!active || !root?.visible) return;
  root.visible = false;
  const restoreFlash = env.hideFlash?.(SPECTATOR.target);
  return () => { root.visible = true; restoreFlash?.(); };
}

/** The near pass (map.html, after the frame's own): the followed bot's arms
 *  and weapon in first person. Nothing unless they are up. */
export function renderSpectatorViewmodel() {
  if (SPECTATOR.on && SPECTATOR.view === 'first' && viewmodel?.showing) viewmodel.render();
}

function dirOf(yaw, pitch, out) {
  const cp = Math.cos(pitch);
  return out.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);
}

/** Once a frame in the free camera's place. True when it placed the camera. */
SPECTATOR.frame = dt => {
  if (!SPECTATOR.on || !env) return false;
  if (env.hasBody?.()) { stopSpectating(); return false; }
  let bot = botOf(SPECTATOR.target);
  if (!alive(bot)) {
    // The followed bot is dead: the camera waits on its body a moment, then
    // takes the next one alive.
    SPECTATOR.deadFor = (SPECTATOR.deadFor ?? 0) + dt;
    if (SPECTATOR.deadFor > 3) { SPECTATOR.deadFor = 0; cycle(1); bot = botOf(SPECTATOR.target); }
    if (!bot) return false;
  } else SPECTATOR.deadFor = 0;
  const cam = env.camera();
  const body = bodyOf(bot);
  const hull = bot.vehicle?.node ?? null;
  const first = SPECTATOR.view === 'first';
  const wantNear = first ? SPECTATOR.nearFirst : SPECTATOR.nearThird;
  if (cam.near !== wantNear || cam.fov !== SPECTATOR.fov) { cam.near = wantNear; cam.fov = SPECTATOR.fov; cam.updateProjectionMatrix(); }

  // The bot's heading: its hull's (node -z forward) or its own.
  let heading = Number.isFinite(bot.yaw) ? bot.yaw : 0;
  if (hull) {
    hull.updateWorldMatrix(true, false);
    hull.getWorldQuaternion(_q);
    _a.set(0, 0, -1).applyQuaternion(_q);
    heading = Math.atan2(_a.x, _a.z);
  }

  if (first) {
    if (!hiddenParts.length) hideHelmet(body);
    const eye = (body && boneAt(body, 'Bip01_Head', _b)) || (hull ? hull.getWorldPosition(_b).add(_c.set(0, 1.5, 0))
      : _b.set(...bot.getPosition()).add(_c.set(0, 1.6, 0)));
    // The driver's or the pilot's seat looks along the hull, a gunner's where
    // he aims. Seats are named: the driver's is the hull's root, named as the
    // hull's template (a Stuka's pilot `Stuka`, its gunner
    // `StukaRearGunControl`).
    const seatId = bot.vehicle?.occupancy?.seatId ?? null;
    const drives = hull && (seatId == null || seatId === 0
      || String(seatId).toLowerCase() === String(bot.vehicle.template ?? hull.name ?? '').toLowerCase());
    if (drives) {
      viewmodel?.hide();
      showBody();
      // Along the hull: its turn, its pitch and its roll.
      cam.position.copy(eye).add(_c.set(0, 0.08, 0));
      // The hull and the camera both look down their -z.
      cam.quaternion.copy(_q);
    } else {
      const d = dirOf(heading, Number.isFinite(bot.pitch) ? bot.pitch : 0, _a);
      // The head bone sits at the neck: the eyes are forward of it and up.
      cam.position.copy(eye).addScaledVector(d, 0.2).add(_c.set(0, 0.09, 0));
      cam.lookAt(_c.copy(cam.position).addScaledVector(d, 10));
      // On foot: his arms and weapon as the player's are drawn, through the
      // weapon's own lens (bot-viewmodel.js), and his own body out of the
      // world's pass. Until the rig is up, his body as it is.
      const vis = env.visuals()?.get?.(bot.playerId);
      // Seated (his body in a seat, even before his mount is recorded on
      // him): no hand weapon of his own to draw.
      if (hull || vis?.seat?.scene?.visible) { viewmodel?.hide(); showBody(); }
      else {
        const weapon = vis?.held ?? vis?.weapon ?? bot.weapon?.name ?? null;
        cam.updateMatrixWorld();
        if (viewmodel?.update(bot, weapon, vis?.soldierName, vis, dt)) hideBody(vis?.group ?? body);
        else showBody();
      }
    }
    cam.updateMatrixWorld();
    return true;
  }

  // Third person: round the head (on foot) or the hull, behind its heading
  // eased, swung by the mouse (the look's turn since this bot was picked).
  if (hiddenParts.length || followedBody) showHidden();
  const k = 1 - Math.exp(-SPECTATOR.follow * Math.min(dt, 0.1));
  if (smoothYaw == null) smoothYaw = heading;
  let dh = heading - smoothYaw;
  dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  smoothYaw += dh * k;
  relYaw = env.look.yaw - lookYaw0;
  const yaw = smoothYaw + relYaw;
  const pitch = Math.max(-1.2, Math.min(1.2, env.look.pitch));
  let center, dist = SPECTATOR.distance;
  if (hull) {
    center = hull.getWorldPosition(_b);
    const r = radiusOf(hull);
    center.y += Math.min(3, r * 0.35);
    dist = SPECTATOR.distance + r * 1.8;
  } else {
    center = (body && boneAt(body, 'Bip01_Head', _b)) || _b.set(...bot.getPosition()).add(_c.set(0, 1.6, 0));
    center.y += 0.15;
  }
  const d = dirOf(yaw, pitch, _a);
  cam.position.copy(center).addScaledVector(d, -dist);
  // Kept above the ground under it.
  const g = env.groundHeight?.(cam.position.x, cam.position.z);
  if (Number.isFinite(g) && cam.position.y < g + 0.5) cam.position.y = g + 0.5;
  cam.lookAt(center);
  cam.updateMatrixWorld();
  return true;
};

// --- The panel ------------------------------------------------------------------

function showHud() {
  if (typeof document === 'undefined' || !SPECTATOR.on) return;
  if (!hud) {
    hud = document.createElement('div');
    hud.className = 'spectator-hud';
    hud.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:45;'
      + 'padding:8px 16px;border-radius:3px;background:rgba(13,20,20,.78);border:1px solid rgba(212,223,151,.35);'
      + 'color:#e8ecd8;font:13px/1.45 "Trebuchet MS","Lucida Grande",sans-serif;text-align:center;pointer-events:none;'
      + 'letter-spacing:.02em;white-space:nowrap';
    document.body.append(hud);
  }
  hud.hidden = false;
  render();
}

function render() {
  if (!hud || hud.hidden) return;
  const bot = botOf(SPECTATOR.target);
  const name = bot?.name ?? '–';
  const team = env.teamName?.(bot?.team) ?? (bot?.team != null ? `Team ${bot.team}` : '');
  const what = bot?.vehicle ? (bot.vehicle.template ?? 'vehicle') : (bot?.weapon?.name ?? bot?.kit ?? '');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  hud.innerHTML = `<div style="font-size:11px;opacity:.7;letter-spacing:.14em">SPECTATING · ${SPECTATOR.view === 'first' ? 'FIRST PERSON' : 'THIRD PERSON'}</div>`
    + `<div style="font-size:16px;font-weight:700">${esc(name)}</div>`
    + `<div style="font-size:12px;opacity:.85">${esc([team, what].filter(Boolean).join('  ·  '))}</div>`
    + `<div style="font-size:11px;opacity:.6;margin-top:2px">← → switch  ·  C first / third person  ·  F free camera  ·  TAB pick from the board</div>`;
}

// The panel's second line changes as the bot does (a hull, a weapon): kept
// fresh a few times a second.
if (typeof window !== 'undefined') setInterval(() => { if (SPECTATOR.on) render(); }, 400);
