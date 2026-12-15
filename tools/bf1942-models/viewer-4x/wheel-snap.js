// Local mod: wheels that stand on the ground they rest on (the owner: "the tires
// of the jeep and planes on the ground kinda sink into the ground").
//
// A hull settles on its springs (body-ground.js, the engine's own law): a jeep
// the level stands 0.70 m over the ground comes to rest at 0.37 m, the springs
// compressed about 0.39 m by its weight. The engine moves nothing it draws for
// that compression, and here the wheel IS the spring: every vanilla `Spring`
// node carries its wheel's mesh. So the drawn wheel stayed where the spring's
// rest put it, 9 to 19 cm into the ground on every vehicle.
//
// Each frame, for a vehicle near the camera, each spring's wheel is raised
// (in its parent's frame, along world up) by however far its bottom sits under
// the ground below it, at most `WHEELS.maxLift`. Only the picture: the bodies,
// the springs and every contact stay where the physics put them.

import * as THREE from './vendor/three.module.js';
import { wheelRest } from './belt-flex.js';

export const WHEELS = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('wheelsnap') !== '0',
  /** Farthest from the camera a wheel is looked at (m). */
  range: 150,
  /** Most a wheel is raised (m). */
  maxLift: 0.35,
};

const _c = new THREE.Vector3(), _up = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

/** `page`: `camera()`, `groundHeight(x, z)`. */
export function createWheelSnap(page) {
  const wheels = [];
  let seen = new WeakSet();

  function gather(root) {
    if (!WHEELS.on) return;
    root.traverse(o => {
      if (seen.has(o) || o.userData?.templateKind !== 'Spring' || !(o.userData.physics?.strength > 0)) return;
      const geo = o.isMesh ? o.geometry : null;
      if (!geo?.attributes?.position) return;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const b = geo.boundingBox;
      const centre = b.getCenter(new THREE.Vector3());
      // A wheel turns about its axle, which is local x: its radius is the
      // larger of its other two half-extents.
      const radius = Math.max(b.max.y - b.min.y, b.max.z - b.min.z) / 2;
      if (!(radius > 0.05 && radius < 1.5)) return;
      // Its authored rest, shared with belt-flex.js (the belt follows the lift).
      seen.add(o);
      wheels.push({ node: o, base: wheelRest(o), centre, radius });
    });
  }

  function tick() {
    if (!WHEELS.on) return;
    const cam = page.camera()?.position;
    if (!cam) return;
    for (const w of wheels) {
      const n = w.node;
      if (!n.parent) continue;
      n.position.copy(w.base);
      n.updateWorldMatrix(true, false);
      _c.copy(w.centre).applyMatrix4(n.matrixWorld);
      if (_c.distanceToSquared(cam) > WHEELS.range * WHEELS.range) continue;
      n.getWorldScale(_s);
      const ground = page.groundHeight(_c.x, _c.z);
      if (!Number.isFinite(ground)) continue;
      const lift = Math.min(WHEELS.maxLift, ground - (_c.y - w.radius * _s.y));
      if (!(lift > 0.005)) continue;
      // World up in the parent's frame, scaled to its units.
      n.parent.getWorldQuaternion(_q).invert();
      n.parent.getWorldScale(_s);
      _up.set(0, 1, 0).applyQuaternion(_q);
      n.position.addScaledVector(_up, lift / (_s.y || 1));
      n.updateMatrixWorld(true);
    }
  }

  function reset() { wheels.length = 0; seen = new WeakSet(); }
  return { tick, gather, reset, get count() { return wheels.length; } };
}
