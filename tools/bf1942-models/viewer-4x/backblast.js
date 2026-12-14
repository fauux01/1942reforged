// Local mod (INVENTION, features/launcher-backblast): the blast out of the back
// of a shoulder launcher. Retail draws a puff there (`e_rocketFumeBack`) and
// nothing else: a man standing behind a bazooka was never touched.
//
// Asked for on 2026-12-14: "realistic back blast of the various bazookas ...
// air and smoke blowing in the back, ... dust from the ground like lying down
// and shooting? Backblast damage too, how close you gotta stand at what angle
// to actually kill you ... dust/debris in eyes when too close".
//
// The numbers (the sources disagree, these are the middle of them):
//   - Panzerfaust: a recoilless charge whose jet is lethal to about 3 m behind
//     the tube; the rule was 10 m clear behind the firer (the red "Achtung!
//     Feuerstrahl!" on the tube).
//   - Panzerschreck: the rocket motor burns out inside the tube; 10 m clear
//     behind was the official instruction. The 88 mm motor: lethal to 2 m.
//   - Bazooka (M1/M9, 60 mm): the same principle on a smaller motor, 8 m.
// All of them blow back in a cone of about 30 degrees either side of the
// tube's axis, fading out to 55. A wall close behind the tube throws the blast
// back over the firer himself (the hazard of firing from inside a room).
//
// This module holds the numbers and draws it: the jet of smoke out of the back
// and the dust it lifts off the ground, heavier the nearer the ground the tube
// is (a man firing prone throws a cloud). The damage is vehicle-hits.js
// `backblastDamage`; what it does to the human's eyes and ears is the page's
// (map.html, the lens grime, the shake, the suppression). `?backblast=0`
// leaves all of it out.

const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();

export const BACKBLAST = {
  on: params.get('backblast') !== '0',
  /** Weapon name -> `kill`: a man nearer than this (m) inside the cone is
   *  killed; `reach`: hurt to here, nothing past it; `cone`: the cone's half
   *  angle (deg), fading out to `cone * fade`; `back`: how far behind the
   *  firer's eye the tube's rear end is (m); `smoke`: the jet's size. */
  weapons: [
    [/^panzerfaust/i, { kill: 3, reach: 10, cone: 30, back: 0.55, smoke: 1.2 }],
    [/^panzers?c?hreck/i, { kill: 2, reach: 10, cone: 30, back: 0.9, smoke: 1 }],
    [/^bazooka/i, { kill: 2, reach: 8, cone: 30, back: 0.8, smoke: 0.85 }],
  ],
  fade: 1.8,
  /** Inside `kill`: this share of his hit points (more than all of them). */
  killShare: 1.5,
  /** Just past `kill`: this share, falling to nothing at `reach` with the
   *  power `curve`. */
  hurtShare: 0.9, curve: 1.5,
  /** A wall nearer than this behind the tube's rear (m) throws the blast
   *  back: the firer takes up to `wallShare` of his hit points. */
  wall: 1.5, wallShare: 0.6,
  /** The ground dust: full with the tube's rear this low (m), none past
   *  `dustHigh`; laid `dustBack` m behind the rear. */
  dustLow: 0.6, dustHigh: 2.2, dustBack: 2.2,
};

/** The backblast of a weapon `name`, or null (a rifle, the PIAT's spigot). */
export function backblastOf(name) {
  if (!BACKBLAST.on || !name) return null;
  return BACKBLAST.weapons.find(([re]) => re.test(String(name)))?.[1] ?? null;
}

/** 0..1: how much of the cone a man `angle` degrees off the tube's back axis
 *  is in. */
export function coneShare(spec, angle) {
  if (!(angle >= 0)) return 0;
  if (angle <= spec.cone) return 1;
  const out = spec.cone * BACKBLAST.fade;
  return angle >= out ? 0 : 1 - (angle - spec.cone) / (out - spec.cone);
}

/** The share of his hit points a man `distance` m behind the rear end and
 *  `angle` degrees off its axis takes, in the open. */
export function blastShare(spec, distance, angle) {
  const cone = coneShare(spec, angle);
  if (!(cone > 0) || !(distance < spec.reach)) return 0;
  if (distance <= spec.kill) return BACKBLAST.killShare * cone;
  const t = 1 - (distance - spec.kill) / (spec.reach - spec.kill);
  return BACKBLAST.hurtShare * t ** BACKBLAST.curve * cone;
}

/** The firer's own share off a wall `t` m behind the rear end. */
export function wallShare(t) {
  return t >= 0 && t < BACKBLAST.wall ? BACKBLAST.wallShare * (1 - t / BACKBLAST.wall) : 0;
}

/** The angle (deg) between the unit `back` and the way from `rear` to `p`,
 *  and the distance: `{ distance, angle }`. */
export function behind(rear, back, p) {
  const dx = p[0] - rear[0], dy = p[1] - rear[1], dz = p[2] - rear[2];
  const distance = Math.hypot(dx, dy, dz);
  if (distance < 1e-6) return { distance: 0, angle: 0 };
  const c = (dx * back[0] + dy * back[1] + dz * back[2]) / distance;
  return { distance, angle: Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI };
}

/**
 * Draws a shot's backblast. `page`: `smoke()` (battle-smoke.js, or null),
 * `groundAt(x, z)`.
 */
export function createBackblast(page) {
  return {
    /** A launcher fired: `rear` [x, y, z] its tube's rear end, `back` the
     *  unit way out of it. */
    draw(spec, rear, back) {
      const smoke = page.smoke?.();
      if (!smoke) return;
      smoke.jet?.(rear, back, spec.smoke);
      const ground = page.groundAt?.(rear[0] + back[0] * BACKBLAST.dustBack, rear[2] + back[2] * BACKBLAST.dustBack);
      if (!Number.isFinite(ground)) return;
      const high = rear[1] - ground;
      const k = high <= BACKBLAST.dustLow ? 1
        : high >= BACKBLAST.dustHigh ? 0 : 1 - (high - BACKBLAST.dustLow) / (BACKBLAST.dustHigh - BACKBLAST.dustLow);
      // Even a standing man's blast reaches the ground behind him, thinly.
      const scale = (0.35 + 0.85 * k) * spec.smoke;
      smoke.kick?.([rear[0] + back[0] * BACKBLAST.dustBack, ground + 0.2, rear[2] + back[2] * BACKBLAST.dustBack], back, scale);
    },
  };
}

// Self-check (node backblast.js): the numbers say what the note says.
if (typeof process !== 'undefined' && process.argv?.[1]?.endsWith('backblast.js')) {
  const pf = backblastOf('Panzerfaust'), bz = backblastOf('Bazooka');
  const assert = (ok, what) => { if (!ok) { console.error('FAIL', what); process.exitCode = 1; } };
  assert(blastShare(pf, 2.5, 0) >= 1, 'Panzerfaust kills at 2.5 m straight behind');
  assert(blastShare(pf, 2.5, 60) === 0, 'nothing at 60 degrees off');
  assert(blastShare(pf, 6, 10) > 0.1 && blastShare(pf, 6, 10) < 1, 'hurt, not killed, at 6 m');
  assert(blastShare(pf, 10, 0) === 0, 'nothing at 10 m');
  assert(blastShare(bz, 2.5, 0) < 1, 'a bazooka does not kill at 2.5 m');
  assert(backblastOf('Sg44') === null, 'no backblast on a rifle');
  assert(behind([0, 0, 0], [0, 0, 1], [0, 0, 3]).angle < 1e-6, 'straight behind is 0 degrees');
  assert(wallShare(0.3) > 0.4 && wallShare(2) === 0, 'a wall close behind hurts the firer');
  if (!process.exitCode) console.log('backblast ok');
}
