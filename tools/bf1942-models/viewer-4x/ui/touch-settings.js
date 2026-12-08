// Local mod (features/multiplayer-options-credits-design): OPTIONS >
// CONTROLS on a phone, the owner's Figma frame "Phone (landscape) / Options
// / Touch controls" (2026-11-18).
//
// One store (`bf42-touch`), read live where each setting acts:
//   - look speed and invert look: the touch look's two sites (`page-input.js`
//     the look zone's drag, `touch-controls.js` the glide after it);
//   - button size: `--touch-btn` on the page, a zoom on the touch controls
//     (`map.css`);
//   - index-finger buttons: the claw pair along the top edge, shown or not
//     (`touch-no-claw` on the body);
//   - vibrate on hit: a short buzz when your round lands (`soldier-hud.js`
//     `raiseHitIndication`), where the phone can.
// Not built from the frame: "Left-handed" (mirroring the touch layer's
// placement, which was tuned thumb by thumb in `touch-controls.js`).

export const TOUCH_KEY = 'bf42-touch';
export const LOOK_STEPS = Object.freeze([50, 75, 100, 125, 150, 200]);
export const BUTTON_SIZES = Object.freeze({ small: 0.85, medium: 1, large: 1.2 });
export const TOUCH_DEFAULTS = Object.freeze({
  lookSpeed: 100, invertLook: false, buttonSize: 'medium', clawButtons: true, vibrateOnHit: false,
});

const storage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

export function cleanTouch(raw) {
  const out = { ...TOUCH_DEFAULTS };
  if (!raw || typeof raw !== 'object') return out;
  if (LOOK_STEPS.includes(raw.lookSpeed)) out.lookSpeed = raw.lookSpeed;
  if (BUTTON_SIZES[raw.buttonSize]) out.buttonSize = raw.buttonSize;
  for (const k of ['invertLook', 'clawButtons', 'vibrateOnHit']) if (typeof raw[k] === 'boolean') out[k] = raw[k];
  return out;
}
const read = () => { try { return cleanTouch(JSON.parse(storage()?.getItem(TOUCH_KEY) ?? 'null')); } catch { return { ...TOUCH_DEFAULTS }; } };

/** The live settings, one object everywhere. */
export const touch = read();
const listeners = new Set();
const notify = () => { for (const fn of listeners) { try { fn(touch); } catch (err) { console.error(err); } } };

export function changeTouch(patch) {
  Object.assign(touch, cleanTouch(patch == null ? null : { ...touch, ...patch }));
  try {
    if (patch == null) storage()?.removeItem(TOUCH_KEY);
    else storage()?.setItem(TOUCH_KEY, JSON.stringify(touch));
  } catch { /* private mode */ }
  notify();
  return touch;
}
export function onTouchChange(fn) { listeners.add(fn); fn(touch); return () => listeners.delete(fn); }
globalThis.addEventListener?.('storage', e => { if (e.key === TOUCH_KEY) { Object.assign(touch, read()); notify(); } });

/** A touch look's move as the settings have it: `[dx, dy]` times the speed,
 *  the vertical turned over when inverted. */
export function touchLook(dx, dy) {
  const k = touch.lookSpeed / 100;
  return [dx * k, dy * k * (touch.invertLook ? -1 : 1)];
}

/** The page's side: the button zoom and the claw pair, kept current. */
export function installTouchSettings(doc = globalThis.document) {
  onTouchChange(t => {
    doc?.documentElement?.style.setProperty('--touch-btn', String(BUTTON_SIZES[t.buttonSize] ?? 1));
    doc?.body?.classList.toggle('touch-no-claw', !t.clawButtons);
  });
}

/** Your round landed: a short buzz, if asked for and the phone can. */
export function hitBuzz() {
  if (!touch.vibrateOnHit) return;
  try { globalThis.navigator?.vibrate?.(25); } catch { /* not allowed */ }
}
