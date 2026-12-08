// Local mod (features/multiplayer-options-credits-design): OPTIONS >
// ACCESSIBILITY, the owner's Figma frame "Options / Accessibility"
// (2026-11-18, "Accessibility").
//
// One store (`bf42-access` in localStorage), read live by what each setting
// changes:
//
//   - team colours: the new HUD's two side colours (`--hm-axis`,
//     `--hm-allies`) and the name tags over soldiers (`nametags.js`);
//   - text size: the new HUD's kill feed and message log;
//   - HUD size: the new HUD's corner panels (class and health, ammo, the kit,
//     the vehicle cards, the capture banner);
//   - fewer flashes: the light muzzle flashes and blasts throw on the scene
//     (`combat-light.js` `FLASH.dim`);
//   - sound direction markers: a mark around the crosshair toward nearby
//     gunfire (`ui/sound-markers.js`);
//   - hold or toggle for aim down sights, run and crouch (`page-input.js`,
//     `local-player.js`);
//   - camera shake: the weapon's kick and nearby blasts on the view
//     (`hand-fire.js` `stepViewShake`);
//   - view bob: the head's sway as he moves (`soldier.js` `VIEW_BOB`).
//
// Not built from the frame: "Light and dark" team colours (a dark side
// colour cannot be read on the HUD's dark panels) and "Radio captions" (the
// message log already prints every radio call and shout as text, as the
// original game does).

export const ACCESS_KEY = 'bf42-access';

/** The side colours: the HUD's (CSS) and the name tags' (rgb). 1 Axis, 2 Allies. */
export const TEAM_PALETTES = Object.freeze({
  standard: Object.freeze({ label: 'Standard', axis: '#e0907c', allies: '#8fb0d6',
    tags: Object.freeze({ 1: [0xff, 0x28, 0x28], 2: [0x10, 0x30, 0xff] }) }),
  blueOrange: Object.freeze({ label: 'Blue and orange', axis: '#f2a33c', allies: '#5ea8ff',
    tags: Object.freeze({ 1: [0xff, 0x96, 0x1e], 2: [0x2a, 0x8c, 0xff] }) }),
});

export const ACCESS_DEFAULTS = Object.freeze({
  teamColours: 'standard',
  textSize: 100,
  hudSize: 100,
  fewerFlashes: false,
  soundMarkers: false,
  aimToggle: false,
  runToggle: false,
  crouchToggle: false,
  cameraShake: 100,
  viewBob: true,
});

export const TEXT_STEPS = Object.freeze([90, 100, 110, 120, 130, 140, 150]);
export const HUD_STEPS = Object.freeze([80, 90, 100, 110, 120, 130]);
export const SHAKE_STEPS = Object.freeze([0, 25, 50, 75, 100]);

const storage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** A stored value made safe: unknown keys dropped, each one checked. */
export function cleanAccess(raw) {
  const out = { ...ACCESS_DEFAULTS };
  if (!raw || typeof raw !== 'object') return out;
  if (TEAM_PALETTES[raw.teamColours]) out.teamColours = raw.teamColours;
  if (TEXT_STEPS.includes(raw.textSize)) out.textSize = raw.textSize;
  if (HUD_STEPS.includes(raw.hudSize)) out.hudSize = raw.hudSize;
  if (SHAKE_STEPS.includes(raw.cameraShake)) out.cameraShake = raw.cameraShake;
  for (const k of ['fewerFlashes', 'soundMarkers', 'aimToggle', 'runToggle', 'crouchToggle', 'viewBob']) {
    if (typeof raw[k] === 'boolean') out[k] = raw[k];
  }
  return out;
}

function read() {
  try { return cleanAccess(JSON.parse(storage()?.getItem(ACCESS_KEY) ?? 'null')); } catch { return { ...ACCESS_DEFAULTS }; }
}

/** The live settings: the same object everywhere, updated in place. */
export const access = read();
const listeners = new Set();
function notify() { for (const fn of listeners) { try { fn(access); } catch (err) { console.error(err); } } }

/** A change (null resets everything), saved and told to every listener. */
export function changeAccess(patch) {
  const next = cleanAccess(patch == null ? null : { ...access, ...patch });
  Object.assign(access, next);
  try {
    if (patch == null) storage()?.removeItem(ACCESS_KEY);
    else storage()?.setItem(ACCESS_KEY, JSON.stringify(access));
  } catch { /* private mode */ }
  notify();
  return access;
}

/** `fn(access)` now and on every change (here, or in another tab). */
export function onAccessChange(fn) {
  listeners.add(fn);
  fn(access);
  return () => listeners.delete(fn);
}
globalThis.addEventListener?.('storage', event => {
  if (event.key !== ACCESS_KEY) return;
  Object.assign(access, read());
  notify();
});

/** A key that holds, or with `toggle` latches: a press turns it on and the
 *  next press off (`local-player.js`, run and crouch). Read once a frame with
 *  the key's level; `live` false (no soldier, a dead one) lets the latch go. */
export function createLatch() {
  let on = false, prev = false;
  return {
    read(held, toggle, live = true) {
      held = !!held;
      if (!toggle || !live) { on = false; prev = held; return held; }
      if (held && !prev) on = !on;
      prev = held;
      return on;
    },
    get on() { return on; },
  };
}

/** The CSS the new HUD reads: side colours, text and panel sizes. */
export function accessCss(a = access) {
  const p = TEAM_PALETTES[a.teamColours] ?? TEAM_PALETTES.standard;
  return `html .hm-screen { --hm-axis: ${p.axis}; --hm-allies: ${p.allies}; --hm-text: ${a.textSize / 100}; --hm-size: ${a.hudSize / 100}; }`;
}

/** Puts the HUD's CSS on the page and keeps it current. */
export function installAccessCss(doc = globalThis.document) {
  if (!doc?.head) return;
  let tag = doc.getElementById('bf42-access-css');
  if (!tag) { tag = doc.createElement('style'); tag.id = 'bf42-access-css'; doc.head.append(tag); }
  onAccessChange(a => { tag.textContent = accessCss(a); });
}
