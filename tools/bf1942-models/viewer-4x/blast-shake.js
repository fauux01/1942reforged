// Local mod: the view shakes when something blows up near the player (the
// owner, 2026-11-13: "add a bit of wiggle on the camera of the player when
// explosions are nearby, like vibrations and shock").
//
// Not retail: BF1942 shakes the view for the player's own weapon (CS-11) and
// for an artillery seat's shot, not for a blast he stands near. Built like
// `artillery-kick.js`: a rotation on the drawn camera alone, applied before the
// draw and undone after it, so it never reaches the aim or the next frame.
//
// A blast's reach is `reachPerRadius` times its splash radius, at least
// `minReach` m. Inside it the shake's strength is the square of how far in he
// is, scaled by the blast's size, and the strongest blast in reach wins. It
// dies away over `decay` s, a few quick pulses of pitch, yaw and roll from a
// handful of sines, so it reads as a jolt and not as a wobble.

import * as THREE from './vendor/three.module.js';
import { gameNow } from './game-clock.js';

export const BLAST_SHAKE = {
  on: true,
  /** Reach, in splash radii. */
  reachPerRadius: 6,
  /** The least reach, m: a grenade's 6 m splash shakes out to 36 m anyway. */
  minReach: 15,
  /** Peak rotation, degrees, for a 6 m splash at the blast itself. */
  maxDeg: 2.2,
  /** Ceiling over every blast, degrees. */
  ceilingDeg: 3.5,
  /** Seconds for the shake to fall to a third. */
  decay: 0.45,
};

export function createBlastShake() {
  let amp = 0;          // degrees
  let last = gameNow() / 1000;
  let phase = 0;
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const q = new THREE.Quaternion();
  const qi = new THREE.Quaternion();

  return {
    /** A blast of `radius` m (its splash) at `at`, heard from `eye`. */
    hit(at, radius, eye) {
      if (!BLAST_SHAKE.on || !at || !eye) return;
      const x = at.x ?? at[0], y = at.y ?? at[1], z = at.z ?? at[2];
      const d = Math.hypot(eye.x - x, eye.y - y, eye.z - z);
      const r = Math.max(0.5, radius || 4);
      const reach = Math.max(BLAST_SHAKE.minReach, r * BLAST_SHAKE.reachPerRadius);
      if (!(d < reach)) return;
      const inside = 1 - d / reach;
      const size = Math.min(1.6, Math.max(0.5, r / 6));
      const want = BLAST_SHAKE.maxDeg * inside * inside * size;
      amp = Math.min(BLAST_SHAKE.ceilingDeg, Math.max(amp, want));
    },
    /** Shake the drawn `camera`; returns the undo, or null when still. */
    view(camera) {
      const now = gameNow() / 1000;
      const dt = Math.min(0.1, Math.max(0, now - last));
      last = now;
      if (amp < 0.01) { amp = 0; return null; }
      amp *= Math.exp(-dt / BLAST_SHAKE.decay);
      phase += dt;
      const a = THREE.MathUtils.degToRad(amp);
      const t = phase;
      euler.set(
        a * (0.7 * Math.sin(t * 37) + 0.3 * Math.sin(t * 61 + 1.3)),
        a * (0.6 * Math.sin(t * 29 + 0.7) + 0.4 * Math.sin(t * 53 + 2.1)),
        a * 0.5 * Math.sin(t * 43 + 0.4));
      q.setFromEuler(euler);
      camera.quaternion.multiply(q);
      camera.updateMatrixWorld();
      return () => {
        camera.quaternion.multiply(qi.copy(q).invert());
        camera.updateMatrixWorld();
      };
    },
  };
}
