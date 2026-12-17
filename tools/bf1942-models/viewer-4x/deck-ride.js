// Local mod (features/carrier-sinking-and-crews): a body lying on a hull's deck
// goes where the hull goes. The owner, 2026-12-17: the dead lay in the air where
// the deck had been while the carrier sailed away. A living man rides through
// `carryOnHull` (world-soldier-tick.js); a corpse is a scene object, not a
// walking body, so it is carried here: each frame the deck node's move since
// the last is put on the body (and on an awake ragdoll's joints).

import * as THREE from './vendor/three.module.js';

/** A move larger than this in one frame (m) is a hull put back on its pad,
 *  not a voyage: the body stays where it lies and stops riding. */
const DECK_JUMP = 5;

const _delta = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _world = new THREE.Matrix4();

/** The deck node under a point (within 3 m below it), or null for ground,
 *  sea or nothing. `collider` is the world's (`castSolid`, `statics`). */
export function deckUnder(collider, x, y, z) {
  const hit = collider?.castSolid?.(x, y + 0.5, z, 0, -1, 0, 3.5);
  if (!hit || hit.kind !== 'object' || !(hit.owner >= 0)) return null;
  const node = collider.statics?.ownerNodes?.[hit.owner];
  return node?.matrixWorld ? node : null;
}

/** A ride for `obj` on `node`, from where the node is now. */
export function deckRide(node) {
  node.updateWorldMatrix(true, false);
  return { node, last: node.matrixWorld.clone(), moving: 0 };
}

/**
 * One frame of the ride: `obj` (and `doll`, when awake) moved and turned with
 * the deck since the last frame. Returns false once the ride is over (the hull
 * gone or jumped), true otherwise. `ride.moving` counts seconds since the deck
 * last moved, 0 while it moves.
 */
export function stepDeckRide(ride, obj, doll, dt) {
  const node = ride.node;
  if (!node?.parent) return false;
  node.updateWorldMatrix(true, false);
  const now = node.matrixWorld;
  if (now.equals(ride.last)) { ride.moving += dt; return true; }
  _delta.multiplyMatrices(now, _inv.copy(ride.last).invert());
  ride.last.copy(now);
  const e = _delta.elements;
  if (!(Math.hypot(e[12], e[13], e[14]) < DECK_JUMP)) return false;
  ride.moving = 0;
  obj.updateWorldMatrix(true, false);
  _world.multiplyMatrices(_delta, obj.matrixWorld);
  if (obj.parent) _world.premultiply(_inv.copy(obj.parent.matrixWorld).invert());
  _world.decompose(obj.position, obj.quaternion, obj.scale);
  obj.updateMatrixWorld(true);
  if (doll && !doll.asleep) doll.carry?.(_delta);
  return true;
}
