// Local mod: the weapon in hand trails the view (features/soldier-feel-fixes).
//
// The owner: "when moving fast there should be some delay in the gun and hand
// model... some easing and latency from the mouse movements and the gun
// moving to catch it, can be subtle". The view turns with the mouse exactly as
// before, and so does the aim: rounds leave from the barrel's true place and
// go where the crosshair is. Only the drawing of the arms and the weapon is
// turned, by the weapon's own small offset from the view. It is done by the
// near pass's camera (`hand-weapon.js`), not by moving the rig, so nothing
// that reads the barrel's world matrix (a shot's origin, the muzzle flash's
// attach) sees it.
//
// Play test 2 ("a bit too mechanical and clunky... if you move fast back and
// forth it kinda stops and starts instantly"): the first cut eased a copy of
// the view after it (first order, so its speed jumped the moment the turn
// did) and held it to 5 deg with a hard stop, against which a fast turn
// pinned it. Now the offset is a critically damped spring (`hz`) after where
// the weapon wants to be, behind the view by its turn rate (`lead` s of it):
// it has a place and a speed of its own, so it starts, stops and turns about
// without a step. What is drawn is the offset through a soft limit (`maxDeg`, a
// tanh), and the roll is the drawn yaw's share, so it follows the same curve.
//
// `?sway=0` turns it off.

import * as THREE from 'three';

export const SWAY = {
  /** Where the weapon wants to be: the view's turn rate times this (s),
   *  behind it. */
  lead: 0.03,
  /** The spring's natural frequency (Hz); critically damped. */
  hz: 2.5,
  /** The soft limit of the drawn offset (deg). */
  maxDeg: 3,
  /** Roll into a turn: degrees of roll per degree of drawn yaw. */
  roll: 0.6,
};

const ON = typeof location === 'undefined' || new URLSearchParams(location.search).get('sway') !== '0';

/** The last frame's drawn offset and roll (deg), for a check. */
export const swayState = { trailDeg: 0, rollDeg: 0, on: ON };

export function createViewmodelSway() {
  const qCam = new THREE.Quaternion(), qPrev = new THREE.Quaternion();
  const qDelta = new THREE.Quaternion(), qOff = new THREE.Quaternion(), qL = new THREE.Quaternion();
  const qC = new THREE.Quaternion(), qRoll = new THREE.Quaternion();
  const pos = new THREE.Vector3(), scl = new THREE.Vector3();
  const off = new THREE.Vector3(), vel = new THREE.Vector3(), drawn = new THREE.Vector3();
  const target = new THREE.Vector3(), err = new THREE.Vector3();
  const axis = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
  let started = false, lastT = 0;
  const maxRad = SWAY.maxDeg * Math.PI / 180;

  return {
    /**
     * `out` (a Matrix4) set to the near pass's camera for the view
     * `camWorld` (the main camera's world matrix): the view itself, turned so
     * the rig hung off it draws at the weapon's offset.
     */
    apply(camWorld, out) {
      out.copy(camWorld);
      if (!ON) return out;
      const t = performance.now() / 1000;
      const dt = started ? Math.min(0.05, Math.max(0, t - lastT)) : 0;
      lastT = t;
      camWorld.decompose(pos, qCam, scl);
      if (!started) { qPrev.copy(qCam); started = true; return out; }
      // This frame's turn, in the view's own frame, as a rotation vector.
      qDelta.copy(qPrev).invert().multiply(qCam);
      qPrev.copy(qCam);
      if (qDelta.w < 0) { qDelta.x = -qDelta.x; qDelta.y = -qDelta.y; qDelta.z = -qDelta.z; qDelta.w = -qDelta.w; }
      const s = Math.sqrt(Math.max(0, 1 - qDelta.w * qDelta.w));
      const ang = 2 * Math.acos(Math.min(1, qDelta.w));
      // Where the weapon wants to be: behind the view by its turn rate.
      target.set(0, 0, 0);
      if (s > 1e-6 && ang < 1 && dt > 0) {
        target.set(qDelta.x / s, qDelta.y / s, qDelta.z / s).multiplyScalar(-ang / dt * SWAY.lead);
        // A flick's rate would set it tens of degrees off and the spring
        // lunging after it: no further than twice the soft limit.
        const tl = target.length();
        if (tl > 2 * maxRad) target.multiplyScalar(2 * maxRad / tl);
      }
      // A critically damped spring after it (semi-implicit, in small steps):
      // no step in its place or its speed, however the turn starts or stops.
      const w = 2 * Math.PI * SWAY.hz;
      let left = dt;
      while (left > 1e-6) {
        const h = Math.min(left, 1 / 240);
        err.copy(off).sub(target);
        vel.addScaledVector(err, -w * w * h).addScaledVector(vel, -2 * w * h);
        off.addScaledVector(vel, h);
        left -= h;
      }
      // Drawn through the soft limit, and rolled by its yaw.
      const mag = off.length();
      drawn.copy(off);
      if (mag > 1e-9) drawn.multiplyScalar(maxRad * Math.tanh(mag / maxRad) / mag);
      const dm = drawn.length();
      if (dm > 1e-9) qOff.setFromAxisAngle(axis.copy(drawn).divideScalar(dm), dm);
      else qOff.identity();
      const roll = drawn.y * SWAY.roll;
      qRoll.setFromAxisAngle(Z, roll);
      // The trailing frame L = q R(offset) R(roll). The rig hangs off the view
      // (q); drawn by a camera C, it shows as C^-1 q, and it should show as
      // q^-1 L, so C = q L^-1 q.
      qL.copy(qCam).multiply(qOff).multiply(qRoll).invert();
      qC.copy(qCam).multiply(qL).multiply(qCam);
      out.compose(pos, qC, scl);
      swayState.trailDeg = dm * 180 / Math.PI;
      swayState.rollDeg = roll * 180 / Math.PI;
      return out;
    },
    /** A cut (a respawn, a teleport): no trailing from the last view. */
    reset() { started = false; off.set(0, 0, 0); vel.set(0, 0, 0); },
  };
}
