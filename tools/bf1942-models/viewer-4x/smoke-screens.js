// Local mod (INVENTION): the smoke screens on the field, for whoever has to
// see through them (features/m91-sniper, "Smoke grenades", 2026-11-17).
//
// A thrown smoke grenade (`smokeScreen` on its projectile, set by the page's
// asset step) lies where it lands and pours a white screen for its burn time
// (`battle-smoke.js` `screen` draws it). Here it is a sphere that swells to
// its radius over the first seconds, holds, and thins out at the end. The
// bots' sight (`bot-sense.js` `BotSenses`) asks `smokeBlocks` beside its
// world ray: a man behind or inside the cloud is not seen. Rounds still go
// through smoke, and a bot that already knows where a man is still fires at
// the place it last saw him (its memory runs out as usual).
//
// Its own clock (`performance.now`, seconds), so callers on different clocks
// (the bots' sim, the page's frame) agree; no `three`, no DOM.

/** How a screen grows and fades (s): to full radius over `swell`, thinning
 *  over the last `thin`. Below `minShare` of its radius it hides nothing. */
export const SMOKE_SCREEN = { swell: 4, thin: 8, minShare: 0.35 };

const screens = [];   // { x, y, z, radius, from, until }
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;

/** A screen at `at` ([x, y, z]), `radius` m, from now for `seconds`. */
export function addSmokeScreen(at, radius, seconds, now = clock()) {
  if (!at || !(radius > 0) || !(seconds > 0)) return null;
  const s = { x: at[0], y: at[1], z: at[2], radius, from: now, until: now + seconds };
  screens.push(s);
  return s;
}

/** The radius a screen hides with at `now` (0 before it starts or once gone). */
export function screenRadius(s, now) {
  if (now < s.from || now >= s.until) return 0;
  const grow = Math.min(1, (now - s.from) / SMOKE_SCREEN.swell);
  const fade = Math.min(1, (s.until - now) / SMOKE_SCREEN.thin);
  const share = Math.min(grow, fade);
  return share < SMOKE_SCREEN.minShare ? 0 : s.radius * share;
}

/** Drop the screens that have burnt out. */
export function pruneSmokeScreens(now = clock()) {
  for (let i = screens.length - 1; i >= 0; i--) if (now >= screens[i].until) screens.splice(i, 1);
}

/**
 * Whether smoke lies across the line `from` -> `to` (each [x, y, z]): the
 * segment passes through a screen's sphere, or either end is inside one.
 * The cloud sits on the ground, so its sphere's centre is half its radius up.
 */
export function smokeBlocks(from, to, now = clock()) {
  if (!screens.length) return false;
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
  const len2 = dx * dx + dy * dy + dz * dz;
  for (const s of screens) {
    const r = screenRadius(s, now);
    if (!(r > 0)) continue;
    const cx = s.x, cy = s.y + r * 0.5, cz = s.z;
    let t = len2 > 0 ? ((cx - from[0]) * dx + (cy - from[1]) * dy + (cz - from[2]) * dz) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const px = from[0] + dx * t - cx, py = from[1] + dy * t - cy, pz = from[2] + dz * t - cz;
    if (px * px + py * py + pz * pz <= r * r) return true;
  }
  return false;
}

/** The screens now (debug, `?shots`). */
export function smokeScreens() { return screens.slice(); }
