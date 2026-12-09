// Local mod (features/m2-flamethrower): what the M2's nozzle shows around
// the stream, from its pull's steps (flame-ignite.js `guns.onIgnite`):
// lighting, sparks and a small flame; pouring, a few sparks; going out, a
// last spit of sparks and flame and a pale puff of smoke.
//
// `page`: `fx` (blast-fx.js `flameNozzle`), `muzzleOf(group)` (`[[x, y, z],
// dir]` or null). `event(group, what)` from the gun, `tick(dt)` each frame.

export const NOZZLE = {
  /** Sparks a second: lighting, pouring, and as it goes out (fading). */
  sparks: { ignite: 45, lit: 10, after: 35 },
  /** s the sparks and flame go on after the stream stops. */
  after: 0.4,
  /** s of that the pilot flame still licks. */
  pilotAfter: 0.25,
  /** Smoke puffs as it lights and as it goes out. */
  smoke: { ignite: 1, stop: 3 },
};

export function createFlameNozzle(page) {
  const live = new Map();   // group -> { state, after, carry }

  function event(group, what) {
    const e = live.get(group) ?? { state: null, after: 0, carry: 0 };
    live.set(group, e);
    if (what === 'ignite' || what === 'lit') e.state = what;
    else { e.state = null; e.after = NOZZLE.after; }
    const puffs = what === 'ignite' ? NOZZLE.smoke.ignite : what === 'lit' ? 0 : NOZZLE.smoke.stop;
    if (puffs) emit(group, 0, false, puffs);
  }

  function emit(group, n, pilot, smoke = 0) {
    const mz = page.muzzleOf(group);
    if (!mz) return;
    const [p, d] = mz;
    const len = Math.hypot(d[0], d[1], d[2]) || 1;
    page.fx.flameNozzle(p[0], p[1], p[2], d[0] / len, d[1] / len, d[2] / len, n, pilot, smoke);
  }

  function tick(dt) {
    for (const [group, e] of live) {
      let rate = 0, pilot = false;
      if (e.state) {
        rate = NOZZLE.sparks[e.state];
        pilot = e.state === 'ignite';
      } else if (e.after > 0) {
        const k = e.after / NOZZLE.after;
        rate = NOZZLE.sparks.after * k;
        pilot = NOZZLE.after - e.after < NOZZLE.pilotAfter;
        e.after -= dt;
      } else {
        live.delete(group);
        continue;
      }
      e.carry += rate * dt;
      const n = Math.floor(e.carry);
      e.carry -= n;
      if (n || pilot) emit(group, n, pilot);
    }
  }

  return { event, tick };
}
