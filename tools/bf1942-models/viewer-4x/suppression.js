// Local mod: suppressed (features/battle-audio, play test 2).
//
// The owner: "when you get deaf or hear that ringing you get a nice subtle
// black vignetting in the viewport, maybe some gradient blur too at the same
// corners". The screen's edges darken and blur (post-fx.js `suppress`) by how
// suppressed the human is: a blast or a gun's report close by (the same
// amount that deafens him, audio-environment.js), and rounds cracking past
// him, which stack, the closer the more. It comes on fast, holds a moment and
// eases off over a couple of seconds. Nothing while he is dead or in a hull.

export const SUPPRESSION = {
  /** How long it holds at its height (s), then its fall's time constant (s). */
  hold: 0.5, fall: 2,
  /** The screen's response: rise and release time constants (s). */
  rise: 0.06, release: 0.25,
  /** A round passing within `missReach` m adds up to `missWeight` (stacking),
   *  falling off with distance to the power `missCurve`. */
  missReach: 7, missWeight: 0.35, missCurve: 1.5,
  /** A round's closest point must be this far from its muzzle (m): a man
   *  beside the shooter is deafened, not "passed". */
  missFromMuzzle: 2.5,
  /** The deafening's share of it. */
  blastWeight: 1,
  /** A blast with something solid between it and him: its share. */
  behindCover: 0.45,
};

/**
 * `page`: `camera`, `active()` (the human alive on foot), `postFx()` (the
 * chain, or null with `?fx=0`), `collider()` (walls between him and a blast),
 * read live.
 */
export function createSuppression(page) {
  let level = 0, hold = 0, shown = 0;
  const stats = { misses: 0, blasts: 0 };

  function bump(amount, stack) {
    if (!(amount > 0) || !page.active?.()) return;
    const a = Math.min(1, amount);
    level = stack ? Math.min(1, level + a * (1 - level * 0.6)) : Math.max(level, a);
    hold = SUPPRESSION.hold;
  }

  /** Whether something solid stands between the blast at `at` and him. */
  function wallBetween(at) {
    const c = page.camera?.position, collider = page.collider?.();
    if (!at || !c || !collider?.cast) return false;
    const y = at[1] + 0.8;
    const dx = c.x - at[0], dy = c.y - y, dz = c.z - at[2];
    const d = Math.hypot(dx, dy, dz);
    if (d < 1.5) return false;
    const hit = collider.cast(at[0], y, at[2], dx / d, dy / d, dz / d, d, -1);
    return !!hit && hit.t < d - 0.6;
  }

  return {
    /** A blast or a report close by, `amount` 0..1 (`deafenNear`'s). */
    add(amount, at = null) {
      stats.blasts += 1;
      bump(amount * SUPPRESSION.blastWeight * (wallBetween(at) ? SUPPRESSION.behindCover : 1), false);
    },
    /** A round from `origin` along the unit `dir` for `dist` m: past him? */
    round(origin, dir, dist) {
      const c = page.camera?.position;
      if (!c || !origin || !dir) return;
      const vx = c.x - origin[0], vy = c.y - origin[1], vz = c.z - origin[2];
      const len = Number.isFinite(dist) && dist > 0 ? dist : 400;
      const s = Math.max(0, Math.min(len, vx * dir[0] + vy * dir[1] + vz * dir[2]));
      if (s < SUPPRESSION.missFromMuzzle) return;
      const d = Math.hypot(vx - dir[0] * s, vy - dir[1] * s, vz - dir[2] * s);
      if (!(d < SUPPRESSION.missReach)) return;
      stats.misses += 1;
      const k = 1 - d / SUPPRESSION.missReach;
      bump(SUPPRESSION.missWeight * k ** SUPPRESSION.missCurve, true);
    },
    tick(dt) {
      if (!(dt > 0)) return;
      if (!page.active?.()) { level = 0; hold = 0; }
      if (hold > 0) hold -= dt;
      else level *= Math.exp(-dt / SUPPRESSION.fall);
      const tau = level > shown ? SUPPRESSION.rise : SUPPRESSION.release;
      shown += (level - shown) * (1 - Math.exp(-dt / tau));
      if (shown < 0.002) shown = 0;
      const fx = page.postFx?.();
      if (fx) fx.suppress = shown;
    },
    get level() { return shown; },
    get stats() { return { ...stats, level: +level.toFixed(3), shown: +shown.toFixed(3) }; },
  };
}
