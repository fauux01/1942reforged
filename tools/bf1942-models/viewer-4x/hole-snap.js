// Local mod: the bullet hole on the wall you see, not on the hull the round
// met (the owner, 2026-11-14: "Many times when I peak corners and shoot, it
// hits an enlarged collision model, like the bullet hole texture hangs in the
// air, can it be done more accurately without breaking the progress of the
// game?").
//
// A round stops where it crosses an object's collision LOD 1 (`col1`), as the
// engine's does (ledger COL-24), and the engine plays the collision effect at
// that raw hit (`round-impact.js`, 0x08153e5b). But `col1` is a padded box
// round the drawn mesh: a few cm off a flat wall, more at a corner, a window
// or a balustrade, so the hole hung in the air beside the corner you peeked.
//
// What the round hit, the damage it did and whether it stopped stay the
// collider's: this moves only the picture. After a hit on a placed object,
// one short ray along the round's own path (`back` m before the `col1` hit to
// `ahead` m past it) is cast against the meshes of that one object that are
// drawn right now (LOD 0 up close; a farther rung when that is what is on
// screen). A surface in that window takes the effect, decal and all, laid on
// its own face; none there means the round met padding with no wall behind
// it, and the effect plays as before at the `col1` hit but without its decal
// (`decal` below names the emitters left out). An object with nothing drawn
// (culled, out of the pass) keeps the old placement.
//
// Cost: one walk of the struck object's subtree and three's own Mesh.raycast
// on the few meshes whose bounding sphere reaches the short segment, members
// of the static batch included (static-batch.js keeps them, off the camera's
// layer, and Mesh.raycast does not test layers). Only within `range` m of the
// camera, where a hole can be seen at all. `stats` counts the outcomes.

import * as THREE from './vendor/three.module.js';
import { isCollisionMesh } from './collision-meshes.js';

export const HOLE_SNAP = {
  on: true,
  /** How far before the `col1` hit the drawn surface may stand (m). */
  back: 0.15,
  /** How far past it (m): the deepest padding a hole is still moved through. */
  ahead: 0.6,
  /** No surface in the window: leave the decal out (false: keep it at the hit). */
  drop: true,
  /** The emitters left out when the decal is dropped (`EffectPlayer.play` skip). */
  decal: /decal/i,
  /** Hits farther from the camera than this keep the `col1` placement (m). */
  range: 250,
  stats: { snapped: 0, dropped: 0, kept: 0, far: 0, us: 0, meshes: 0, last: null },
};

const _raycaster = new THREE.Raycaster();
const _origin = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _center = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _normalMatrix = new THREE.Matrix3();
const _camPos = new THREE.Vector3();
const _hits = [];
const _meshes = [];

function drawn(o) {
  for (let n = o; n; n = n.parent) if (!n.visible) return false;
  return true;
}

/** The struck object's drawn meshes whose bounds reach the segment. */
function candidates(root, mx, my, mz, half) {
  _meshes.length = 0;
  root.traverse(o => {
    if (!o.isMesh || !o.geometry || o.isSkinnedMesh) return;
    if (isCollisionMesh(o) || /collision/i.test(o.name || '')) return;
    if (!drawn(o)) return;
    const g = o.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const s = g.boundingSphere;
    if (!s || !(s.radius >= 0)) return;
    _center.copy(s.center).applyMatrix4(o.matrixWorld);
    const r = s.radius * o.matrixWorld.getMaxScaleOnAxis() + half;
    const dx = _center.x - mx, dy = _center.y - my, dz = _center.z - mz;
    if (dx * dx + dy * dy + dz * dz > r * r) return;
    _meshes.push(o);
  });
  return _meshes;
}

/**
 * Where a round's collision effect goes when `hit` (a collider hit on a placed
 * object) was its stop: `{ point, normal }` on the drawn surface, `{ drop:
 * true }` when no drawn surface is in the window, or null to keep the `col1`
 * hit (switched off, too far to see, not a placed object, nothing drawn).
 * `velocity` is the round's own (any length).
 */
export function snapImpact(guns, hit, velocity) {
  const cfg = HOLE_SNAP;
  if (!cfg.on || !hit || hit.kind !== 'object' || hit.target || !(hit.owner >= 0)) return null;
  const statics = guns.collider?.statics;
  const root = statics?.ownerNodes?.[hit.owner];
  if (!root) return null;
  const started = performance.now();
  const stats = cfg.stats;
  // The round's way; without one, into the face it hit.
  if (velocity && velocity.lengthSq() > 0) _dir.copy(velocity).normalize();
  else _dir.set(-hit.nx, -hit.ny, -hit.nz);
  const camera = guns.effects?.camera;
  if (camera && cfg.range > 0) {
    camera.getWorldPosition(_camPos);
    const dx = _camPos.x - hit.x, dy = _camPos.y - hit.y, dz = _camPos.z - hit.z;
    if (dx * dx + dy * dy + dz * dz > cfg.range * cfg.range) { stats.far++; return null; }
  }
  const back = cfg.back, ahead = cfg.ahead, half = (back + ahead) / 2;
  _origin.set(hit.x - _dir.x * back, hit.y - _dir.y * back, hit.z - _dir.z * back);
  const meshes = candidates(root,
    _origin.x + _dir.x * half, _origin.y + _dir.y * half, _origin.z + _dir.z * half, half);
  stats.meshes += meshes.length;
  let result = null;
  if (meshes.length) {
    _raycaster.set(_origin, _dir);
    _raycaster.near = 0;
    _raycaster.far = back + ahead;
    _hits.length = 0;
    for (const mesh of meshes) mesh.raycast(_raycaster, _hits);
    _hits.sort((a, b) => a.distance - b.distance);
    // A broken building's dead cells are still in its drawn geometry (the
    // shader throws them away, destructible.js); the collider's own hole test
    // says which they are.
    const hole = statics.holes?.get(hit.owner) ?? null;
    for (const h of _hits) {
      if (hole && hole(h.point.x, h.point.y, h.point.z)) continue;
      if (h.face) {
        _normalMatrix.getNormalMatrix(h.object.matrixWorld);
        _normal.copy(h.face.normal).applyMatrix3(_normalMatrix).normalize();
        if (_normal.dot(_dir) > 0) _normal.negate();
      } else {
        _normal.set(hit.nx, hit.ny, hit.nz);
      }
      result = {
        point: [h.point.x, h.point.y, h.point.z],
        normal: [_normal.x, _normal.y, _normal.z],
        moved: h.distance - back,
        drop: false,
      };
      break;
    }
    if (!result) result = cfg.drop ? { point: null, normal: null, moved: NaN, drop: true } : null;
    _hits.length = 0;
  }
  _meshes.length = 0;
  if (!result) stats.kept++;
  else if (result.drop) stats.dropped++;
  else stats.snapped++;
  stats.last = result;
  stats.us += (performance.now() - started) * 1000;
  return result;
}
