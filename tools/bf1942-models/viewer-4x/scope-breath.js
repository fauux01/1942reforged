// Local mod (the owner, 2026-11-23; features/sniper-scope-feel): a sniper's
// breath down the scope. Not retail: the original scope holds dead still.
//
// Scoped in, the aim itself drifts with his breathing, a slow figure of eight
// plus a wander: most standing, less crouched, hardly at all lying down
// ("super still when you lie down"). Holding the run key (Shift, `c_PIWalk`,
// which does nothing down the sights) holds his breath: the drift settles to
// a tenth for up to `hold.max` seconds. Held past that he gasps: for
// `gasp.for` seconds the drift is `gasp.amp` times the normal and quicker,
// and he cannot hold again until his air is back to `hold.again`.
//
// The drift turns the soldier's real look (world-soldier-tick.js, through
// `BREATH_HOOK`), so the rounds go where the reticle is. The local player
// only, and not in a multiplayer room, whose server would not see it.

export const BREATH = {
  on: true,
  /** The drift's size (radians, either way) by stance. */
  amp: { stand: 0.004, crouch: 0.0024, prone: 0.0006 },
  /** Breaths a second at rest, and the wander's rate (Hz). */
  rate: 0.24, wanderHz: 0.07,
  /** Walking scoped: the drift is this many times bigger. */
  moving: 1.8,
  /** Holding: the share of the drift left, how fast it settles (s), how long
   *  his air lasts (s), how fast it comes back (air a second), and the air he
   *  needs before he can hold again after a gasp. */
  hold: { left: 0.1, settle: 0.35, max: 6, refill: 0.25, again: 0.5 },
  /** Out of air: how long the gasp lasts (s), its size and its breath rate. */
  gasp: { for: 4, amp: 2.6, rate: 2.2 },
  /** How fast the drift comes and goes when he scopes in and out (s). */
  ease: 0.4,
};

/** Set by the page: `look(player, soldier, dt)` -> [dYaw, dPitch] radians to
 *  add to the soldier's look this tick, or null. */
export const BREATH_HOOK = { look: null };

export function createScopeBreath(random = Math.random) {
  let t = random() * 100, wanderT = random() * 100;
  let air = 1, gasp = 0, holding = false, locked = false;
  let mult = 0, holdShare = 1;
  let ox = 0, oy = 0;
  const state = { air: 1, holding: false, gasping: false, mult: 0 };
  const approach = (v, to, dt, tau) => v + (to - v) * (1 - Math.exp(-dt / Math.max(1e-3, tau)));

  /** One tick: `scoped`, `stance` ('stand' | 'crouch' | 'prone'), `hold` (the
   *  key down), `moving`. Returns the look's change [dYaw, dPitch]. */
  function step(dt, { scoped = false, stance = 'stand', hold = false, moving = false } = {}) {
    if (!BREATH.on) scoped = false;
    // His air: spent while he holds, back while he breathes.
    const wantsHold = scoped && hold && !locked && gasp <= 0;
    if (wantsHold) {
      air -= dt / BREATH.hold.max;
      if (air <= 0) { air = 0; gasp = BREATH.gasp.for; locked = true; }
    } else {
      air = Math.min(1, air + dt * BREATH.hold.refill);
    }
    if (gasp > 0) gasp = Math.max(0, gasp - dt);
    if (locked && gasp <= 0 && air >= BREATH.hold.again) locked = false;
    holding = wantsHold && air > 0;

    const g = gasp > 0 ? gasp / BREATH.gasp.for : 0;
    const rate = BREATH.rate * (1 + (BREATH.gasp.rate - 1) * g);
    t += dt * rate * 2 * Math.PI;
    wanderT += dt * BREATH.wanderHz * 2 * Math.PI;
    holdShare = approach(holdShare, holding ? BREATH.hold.left : 1, dt, BREATH.hold.settle);
    const size = (BREATH.amp[stance] ?? BREATH.amp.stand)
      * (moving ? BREATH.moving : 1) * (1 + (BREATH.gasp.amp - 1) * g) * holdShare;
    mult = approach(mult, scoped ? 1 : 0, dt, BREATH.ease);
    // A figure of eight: the pitch rides the breath, the yaw half as fast,
    // with a slow wander under both.
    const nx = size * mult * (0.55 * Math.sin(t * 0.5) + 0.45 * Math.sin(wanderT * 1.3 + 1.7));
    const ny = size * mult * (0.7 * Math.sin(t) + 0.3 * Math.sin(wanderT));
    const d = [nx - ox, ny - oy];
    ox = nx; oy = ny;
    state.air = air; state.holding = holding; state.gasping = gasp > 0; state.mult = mult;
    return d;
  }

  return { step, state };
}
