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
// Down the sights (the owner, 2026-11-30: "the two points that align when
// you aim should be misaligned more when these things happen"): turning the
// drawn gun about the eye, as the offset above does, swings every point of it
// along its own line of sight, so the rear sight and the front post stay in
// line. A second, slower spring (`MISALIGN`) tips the gun about a pivot ahead
// of the eye, near the rear sight, so the rear notch stays nearly put and the
// front post drifts off it: after a fast turn (the trailing offset above,
// which a blast's shake also drives, as it turns the camera), and with the
// eye's own movement (the run's bob, a strafe). Scaled by the aim (`aim`, the
// weapon's `adsShare`), so the hip is as it was. The aim itself is untouched.
//
// `?sway=0` turns both off, `?misalign=0` the second.

import * as THREE from './vendor/three.module.js';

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

/** The sights knocked out of line down the sights (see above). */
export const MISALIGN = {
  /** Pivot: this far ahead of the eye (m), about at the rear sight. */
  pivot: 0.3,
  /** Tip per degree of the drawn trailing offset (a turn, a blast). */
  turn: 0.8,
  /** Tip (deg) per m/s of the eye's own movement, up-down and sideways. */
  move: 0.35,
  /** Eye movement faster than this (m/s) is a cut or a ride, not a step. */
  maxSpeed: 12,
  /** The spring's natural frequency (Hz): slower than the offset's, so the
   *  post comes back in line after it. */
  hz: 3.2,
  /** The soft limit of the tip (deg). */
  maxDeg: 2,
};

const PARAMS = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
const ON = PARAMS.get('sway') !== '0';
const MIS_ON = ON && PARAMS.get('misalign') !== '0';

/** The last frame's drawn offset and roll (deg), for a check. */
export const swayState = { trailDeg: 0, rollDeg: 0, misDeg: 0, on: ON };

export function createViewmodelSway() {
  const qCam = new THREE.Quaternion(), qPrev = new THREE.Quaternion();
  const qDelta = new THREE.Quaternion(), qOff = new THREE.Quaternion(), qL = new THREE.Quaternion();
  const qC = new THREE.Quaternion(), qRoll = new THREE.Quaternion();
  const pos = new THREE.Vector3(), scl = new THREE.Vector3();
  const off = new THREE.Vector3(), vel = new THREE.Vector3(), drawn = new THREE.Vector3();
  const target = new THREE.Vector3(), err = new THREE.Vector3();
  const axis = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
  let started = false, lastT = 0;
  // Local mod: the moving deck he stands on (a carrier's), whose own drift and
  // turn are not his: the view's turn and the eye's movement are measured in
  // its frame, so riding a ship at 6 m/s does not tip the sights.
  const qDeck = new THREE.Quaternion(), deckInv = new THREE.Matrix4(), _dp = new THREE.Vector3(), _ds = new THREE.Vector3();
  let lastDeck = null;
  const maxRad = SWAY.maxDeg * Math.PI / 180;
  // The sights' misalignment: its spring (rotation vectors, rad), the eye's
  // last place, and the tip drawn this frame about the pivot, in the view's
  // frame (`mis`: T(P) R T(-P), applied to the rig as drawn).
  const mOff = new THREE.Vector3(), mVel = new THREE.Vector3(), mTarget = new THREE.Vector3();
  const mDrawn = new THREE.Vector3(), lastPos = new THREE.Vector3(), eyeVel = new THREE.Vector3();
  const qMis = new THREE.Quaternion(), qInv = new THREE.Quaternion();
  const mis = new THREE.Matrix4(), misInv = new THREE.Matrix4(), _t = new THREE.Matrix4(), _r = new THREE.Matrix4();
  let misOn = false;
  const misMax = MISALIGN.maxDeg * Math.PI / 180;
  const DEG = Math.PI / 180;

  function pose(camWorld, out) {
    if (!ON || !started) return out.copy(camWorld);
    camWorld.decompose(pos, qCam, scl);
    qL.copy(qCam).multiply(qOff).multiply(qRoll).invert();
    qC.copy(qCam).multiply(qL).multiply(qCam);
    out.compose(pos, qC, scl);
    // The sights' tip about the pivot: the rig drawn as `mis` times itself
    // in the view's frame, so the camera is the last one times `mis`^-1.
    if (misOn) out.multiply(misInv);
    return out;
  }

  /** `mis` and its inverse for the tip `v` (rad, a rotation vector) scaled
   *  by the aim. */
  function setMis(v, aim) {
    const a = v.length() * aim;
    misOn = a > 1e-6;
    if (!misOn) return;
    qMis.setFromAxisAngle(axis.copy(v).normalize(), a);
    // T(P) R T(-P), P the pivot ahead of the eye (view frame: -z forward).
    mis.makeTranslation(0, 0, -MISALIGN.pivot)
      .multiply(_r.makeRotationFromQuaternion(qMis))
      .multiply(_t.makeTranslation(0, 0, MISALIGN.pivot));
    misInv.copy(mis).invert();
  }

  return {
    /** The deck node he stands on, or null (set by the page before `apply`). */
    deck: null,
    /** How far he is aimed in (0 hip .. 1 down the sights): the share of
     *  the sights' misalignment drawn. Set by the page before `apply`. */
    aim: 0,
    // Sample the current offset against this camera, without stepping time.
    // Muzzle effects need the same perspective as the drawn arms.
    pose,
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
      const deck = this.deck?.matrixWorld ? this.deck : null;
      if (deck) {
        deck.matrixWorld.decompose(_dp, qDeck, _ds);
        qCam.premultiply(qDeck.invert());
        pos.applyMatrix4(deckInv.copy(deck.matrixWorld).invert());
      }
      // Stepping on or off a deck changes the frame: a cut for the deltas only.
      if (deck !== lastDeck) { lastDeck = deck; qPrev.copy(qCam); lastPos.copy(pos); }
      if (!started) { qPrev.copy(qCam); lastPos.copy(pos); started = true; return out; }
      // The eye's own movement this frame, in the view's frame (m/s).
      if (dt > 0) {
        eyeVel.copy(pos).sub(lastPos).divideScalar(dt).applyQuaternion(qInv.copy(qCam).invert());
        if (eyeVel.length() > MISALIGN.maxSpeed) eyeVel.set(0, 0, 0);
      }
      lastPos.copy(pos);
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
      // The sights out of line: a slower spring after the trailing offset and
      // the eye's movement (rising: the gun lags low, so its front dips;
      // going right: its front swings left), drawn through a soft limit and
      // scaled by the aim.
      if (MIS_ON) {
        mTarget.copy(drawn).multiplyScalar(MISALIGN.turn);
        mTarget.x += -eyeVel.y * MISALIGN.move * DEG;
        mTarget.y += eyeVel.x * MISALIGN.move * DEG;
        const mw = 2 * Math.PI * MISALIGN.hz;
        let rest = dt;
        while (rest > 1e-6) {
          const h = Math.min(rest, 1 / 240);
          err.copy(mOff).sub(mTarget);
          mVel.addScaledVector(err, -mw * mw * h).addScaledVector(mVel, -2 * mw * h);
          mOff.addScaledVector(mVel, h);
          rest -= h;
        }
        const mm = mOff.length();
        mDrawn.copy(mOff);
        if (mm > 1e-9) mDrawn.multiplyScalar(misMax * Math.tanh(mm / misMax) / mm);
        setMis(mDrawn, Math.max(0, Math.min(1, this.aim ?? 0)));
      } else misOn = false;
      // The trailing frame L = q R(offset) R(roll). The rig hangs off the view
      // (q); drawn by a camera C, it shows as C^-1 q, and it should show as
      // q^-1 L, so C = q L^-1 q.
      pose(camWorld, out);
      swayState.trailDeg = dm * 180 / Math.PI;
      swayState.rollDeg = roll * 180 / Math.PI;
      swayState.misDeg = misOn ? mDrawn.length() * Math.max(0, Math.min(1, this.aim ?? 0)) / DEG : 0;
      return out;
    },
    /** A cut (a respawn, a teleport): no trailing from the last view. */
    reset() {
      started = false; off.set(0, 0, 0); vel.set(0, 0, 0);
      qOff.identity(); qRoll.identity();
      mOff.set(0, 0, 0); mVel.set(0, 0, 0); misOn = false;
    },
  };
}
