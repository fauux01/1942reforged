// Local mod: a plane launched off a ramp rides it like a rail
// (features/sw-launch-rail).
//
// The owner, 2026-11-12: "in secret weapons: the rocket planes on rails
// bounce and explode when you enter them, so the rail system must be
// implemented too".
//
// Secret Weapons' Natter stands on a 37 m launch ramp (`natter_ramp_m1`), 9 to
// 12 degrees nose up, on four hidden sled springs (Hellendoorn, Peenemunde).
// Retail has no rail word: its springs meet the ramp's faces as any static
// floor (COL-6). The ramp's collision is a beam about 0.7 m wide with a guide
// rail beside it, and the sled's runners stand 1 m apart, so on the page one
// runner hung over the terrain and the other sat on the guide: boarded, the
// plane dropped 0.8 m onto the ramp's walls, was thrown, and the crash took
// its 15 hit points in two seconds. (INVENTION: retail's own contact of a
// 3-vertex col0 triangle with the beam is not modelled.)
//
// Here, a plane the level stood tilted on a static (`static-settle.js`
// `markRideSurface` writes `userData.launchRamp`, its parked pose) is held on
// the line of its ramp once flown:
//
//   - the line runs from where it was parked up the ramp, its slope and its
//     length read off the collider's deck heights along the nose's heading;
//   - each tick after the drive's step its origin is put back on the line, its
//     attitude kept as parked, its speed kept along the line only (thrust and
//     gravity both act along it), and it never slides back past the start;
//   - its hull's contacts with the static world are skipped while it rides
//     (`body-world.js`, `vehicle.onLaunchRail`);
//   - past the ramp's end it is let go, and flies.
//
// `?launchrail=0` takes it away.

import * as THREE from './vendor/three.module.js';

export const LAUNCH_RAIL = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('launchrail') !== '0',
  /** How far the ramp is looked along (m), and in what steps. */
  reach: 80,
  step: 0.5,
  /** A step in the deck higher than this (m) is the ramp's end, not its top. */
  jump: 1.0,
};

const _v = new THREE.Vector3();

/** The rail under `vehicle`, measured once, or null. */
function railOf(vehicle) {
  if (vehicle._launchRail !== undefined) return vehicle._launchRail;
  vehicle._launchRail = null;
  const ramp = vehicle.node?.userData?.launchRamp;
  const collider = vehicle.collider;
  if (!LAUNCH_RAIL.on || !ramp || typeof collider?.deckHeight !== 'function') return null;
  const p0 = new THREE.Vector3(...ramp.position);
  const q0 = new THREE.Quaternion(...ramp.quaternion);
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q0);
  const horiz = new THREE.Vector3(fwd.x, 0, fwd.z);
  if (horiz.lengthSq() < 1e-6) return null;
  horiz.normalize();
  const d0 = collider.deckHeight(p0.x, p0.z, p0.y + 1);
  if (!Number.isFinite(d0)) return null;
  // Up the ramp until its deck ends.
  let last = 0, lastY = d0;
  for (let s = LAUNCH_RAIL.step; s <= LAUNCH_RAIL.reach; s += LAUNCH_RAIL.step) {
    const x = p0.x + horiz.x * s, z = p0.z + horiz.z * s;
    const y = collider.deckHeight(x, z, lastY + LAUNCH_RAIL.jump + 1);
    if (!Number.isFinite(y) || Math.abs(y - lastY) > LAUNCH_RAIL.jump) break;
    last = s;
    lastY = y;
  }
  if (last < 2) return null;
  const dir = new THREE.Vector3().copy(horiz).multiplyScalar(last).add(_v.set(0, lastY - d0, 0)).normalize();
  const length = Math.hypot(last, lastY - d0);
  vehicle._launchRail = { p0, q0, dir, length, released: false };
  return vehicle._launchRail;
}

/**
 * After the drive's step: hold `vehicle` on its rail, or let it go past the
 * rail's end. Returns whether it rides the rail this tick.
 */
export function holdOnLaunchRail(vehicle) {
  const rail = railOf(vehicle);
  if (!rail || rail.released) { vehicle.onLaunchRail = false; return false; }
  const s = vehicle.state;
  if (!s?.position || !s.velocity || !s.orientation) return false;
  let t = _v.subVectors(s.position, rail.p0).dot(rail.dir);
  if (t > rail.length) {
    rail.released = true;
    vehicle.onLaunchRail = false;
    return false;
  }
  let along = s.velocity.dot(rail.dir);
  if (t <= 0) { t = 0; if (along < 0) along = 0; }
  s.position.copy(rail.p0).addScaledVector(rail.dir, t);
  s.velocity.copy(rail.dir).multiplyScalar(along);
  s.orientation.copy(rail.q0);
  s.angularVelocity?.set?.(0, 0, 0);
  vehicle.onLaunchRail = true;
  vehicle.applyTransform?.();
  return true;
}
