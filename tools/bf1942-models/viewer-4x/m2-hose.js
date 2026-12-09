// Local mod (features/m2-flamethrower): the M2 flamethrower's hose, from the
// tanks on his back to the gun in his hands.
//
// The tanks' glb (`models/gear/US_m2_flamethrower_tanks.kit.glb`, worn as
// `kit-gear-data.js` `m2Tanks`) carries the owner's hose, skinned to eight
// bones that are each a direct child of its rig (`build_m2_flamethrower.py`
// took them off their chain), and `REF_Hose_outlet`. The gun's body carries
// `m2Refs` (`graft_m2flamethrower.py`): `Hose_inlet` in its own frame and the
// way the hose goes into it (`inletDir`). Once a frame (`kit-extras.js`
// `updateGear`, for every body near the camera) the hose is laid on a curve
// of its own length from the outlet to the inlet: a cubic leaving each end
// along its fitting, its middle let down until the curve is as long as the
// hose. Past its length it is stretched, never broken.

import * as THREE from './vendor/three.module.js';

const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();

export const M2_HOSE = {
  /** `?m2hose=0`: the hose stays as modelled, hanging by the tanks. */
  on: params.get('m2hose') !== '0',
  /** How far each end's control point stands out along its fitting, as a
   *  share of the hose's length. */
  reach: 0.18,
  /** Where the hose passes his right hip, in the tanks' frame (y up, his
   *  back -z, +x his right, from the harness's middle): it runs round him,
   *  not through him, to a gun held in front. */
  hip: [0.26, -0.42, -0.14],
  /** Samples along the curve. */
  samples: 24,
};

const HOSES = new WeakMap();
const _o = new THREE.Vector3();
const _i = new THREE.Vector3();
const _t0 = new THREE.Vector3();
const _t1 = new THREE.Vector3();
const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _y = new THREE.Vector3();
const _s = new THREE.Vector3();
const _hip = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _g = new THREE.Quaternion();
const _a = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _w = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

/** The hose parts on `root`, found once: null without tanks and a gun. */
function hoseOf(root) {
  const seen = HOSES.get(root);
  if (seen !== undefined && (seen === null || seen.body.parent)) return seen;
  let rig = null, mesh = null, outlet = null, body = null;
  root.traverse(o => {
    if (o.userData?.m2Hose?.bones) rig = o;
    else if (o.isSkinnedMesh && /^M2Hose/.test(o.name)) mesh = o;
    else if (/^REF_Hose_outlet/.test(o.name)) outlet = o;
    else if (o.userData?.m2Refs?.Hose_inlet) body = o;
  });
  // A cloned skinned mesh still points at its source's bones: bind it to its
  // own, whether or not the gun is in his hands. Left on the source's (a
  // pistol out, the M2 on his back), the hose's bones were outside his body,
  // and the copy his corpse is made of (player-corpse.js) had none: the
  // death camera's measure of it threw every frame and the picture froze.
  const names = rig && mesh ? rig.userData.m2Hose.bones : null;
  const bones = names ? names.map(n => rig.children.find(c => c.name === n)) : null;
  if (bones && !bones.some(b => !b) && mesh.skeleton.bones[0] !== bones[0]) {
    const byName = new Map(bones.map(b => [b.name, b]));
    mesh.bind(new THREE.Skeleton(mesh.skeleton.bones.map(b => byName.get(b.name) ?? b), mesh.skeleton.boneInverses),
      mesh.bindMatrix);
  }
  if (!rig || !mesh || !outlet || !body || !bones || bones.some(b => !b)) {
    // The gun comes and goes with what he holds: look again next time.
    if (rig) HOSES.delete(root);
    return null;
  }
  const lengths = rig.userData.m2Hose.lengths;
  const refs = body.userData.m2Refs;
  const hose = {
    rig, mesh, outlet, body, bones, lengths,
    length: lengths.reduce((a, b) => a + b, 0),
    rest: bones.map(b => b.quaternion.clone()),
    restPos: bones.map(b => b.position.clone()),
    inlet: new THREE.Vector3().fromArray(refs.Hose_inlet),
    // The way the hose runs into the gun, in the gun's frame.
    inletDir: new THREE.Vector3().fromArray(refs.inletDir ?? [0, -0.2, 1]).normalize(),
    pts: Array.from({ length: M2_HOSE.samples + 1 }, () => new THREE.Vector3()),
    run: new Float32Array(M2_HOSE.samples + 1),
  };
  HOSES.set(root, hose);
  return hose;
}

const NOZZLES = new WeakMap();
const _nq = new THREE.Quaternion();
/** Where the M2 drawn under `root` pours from: its `Muzzle_exit` and the way
 *  it points (-Z of the gun), in the world, as `[[x, y, z], [dx, dy, dz]]`;
 *  null without one. The stream's start in the chase view (map.html
 *  `groupMuzzle`), where the drawn gun is the body's, not a rig's. */
export function nozzleOf(root) {
  if (!root) return null;
  let body = NOZZLES.get(root);
  if (!body?.parent) {
    body = null;
    root.traverse(o => { if (!body && o.userData?.m2Refs?.Muzzle_exit) body = o; });
    if (!body) return null;
    NOZZLES.set(root, body);
  }
  body.updateWorldMatrix(true, false);
  const at = body.localToWorld(new THREE.Vector3().fromArray(body.userData.m2Refs.Muzzle_exit));
  const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(body.getWorldQuaternion(_nq));
  return [at.toArray(), dir.toArray()];
}

const _curve = new THREE.CatmullRomCurve3([], false, 'centripetal');
const _via = [0, 1, 2, 3, 4].map(() => new THREE.Vector3());

/**
 * The hanging curve's points (`pts`) and running lengths (`run`) from `o`
 * through `via` to `i`, leaving `o` along `t0` and coming into `i` along
 * `t1` (unit, world), `length` long when it can be: `via` is let down until
 * it is. Returns the curve's length. Exported for the tests.
 */
export function layCurve(o, via, i, t0, t1, length, pts, run, { reach = M2_HOSE.reach, down = UP } = {}) {
  const n = pts.length - 1;
  const lengthAt = sag => {
    _via[0].copy(o);
    _via[1].copy(o).addScaledVector(t0, reach * length);
    _via[2].copy(via).addScaledVector(down, -sag);
    _via[3].copy(i).addScaledVector(t1, -reach * length);
    _via[4].copy(i);
    _curve.points = _via;
    let total = 0;
    for (let k = 0; k <= n; k++) {
      _curve.getPoint(k / n, pts[k]);
      if (k) total += pts[k].distanceTo(pts[k - 1]);
      run[k] = total;
    }
    return total;
  };
  if (lengthAt(0) >= length) return lengthAt(0);
  let lo = 0, hi = length;
  if (lengthAt(hi) < length) return lengthAt(hi);
  for (let k = 0; k < 24; k++) {
    const mid = (lo + hi) / 2;
    if (lengthAt(mid) < length) lo = mid; else hi = mid;
  }
  return lengthAt((lo + hi) / 2);
}

/** The point `s` along the laid curve. */
function along(out, pts, run, s) {
  const n = pts.length - 1;
  if (s <= 0) return out.copy(pts[0]);
  if (s >= run[n]) return out.copy(pts[n]);
  let k = 1;
  while (run[k] < s) k++;
  const f = (s - run[k - 1]) / Math.max(1e-9, run[k] - run[k - 1]);
  return out.copy(pts[k - 1]).lerp(pts[k], f);
}

/** Lay `root`'s hose, if he wears the tanks and holds the gun. */
export function layHose(root) {
  if (!M2_HOSE.on || !root) return;
  const h = hoseOf(root);
  if (!h || !h.mesh.visible) return;
  h.rig.updateWorldMatrix(true, false);
  h.body.updateWorldMatrix(true, false);
  h.outlet.getWorldPosition(_o);
  h.body.localToWorld(_i.copy(h.inlet));
  const scale = h.rig.getWorldScale(_s).x;
  h.rig.getWorldQuaternion(_g);
  // Leaving the tanks: Hose_01 as modelled.
  _t0.copy(_y.set(0, 1, 0).applyQuaternion(h.rest[0])).applyQuaternion(_g).normalize();
  h.body.getWorldQuaternion(_q);
  _t1.copy(h.inletDir).applyQuaternion(_q).normalize();
  h.outlet.parent.localToWorld(_hip.fromArray(M2_HOSE.hip));
  const total = layCurve(_o, _hip, _i, _t0, _t1, h.length * scale, h.pts, h.run);
  // Each bone's head at its share of the curve, turned from its rest by the
  // shortest arc onto its run: the bind does the rest.
  const k = total / h.length;
  _m.copy(h.rig.matrixWorld).invert();
  let s = 0;
  for (let b = 0; b < h.bones.length; b++) {
    const bone = h.bones[b];
    along(_p, h.pts, h.run, s);
    s += h.lengths[b] * k;
    along(_d, h.pts, h.run, s).sub(_p).normalize();
    _a.copy(_g).multiply(h.rest[b]);                  // the rest's world turn
    _y.set(0, 1, 0).applyQuaternion(_a);
    _a.premultiply(_q.setFromUnitVectors(_y, _d));
    _w.compose(_p, _a, _s.setScalar(scale));
    _w.premultiply(_m).decompose(bone.position, bone.quaternion, _s);
  }
}

/** Put `root`'s hose back as modelled (the gun put away). */
export function restHose(root) {
  const h = HOSES.get(root);
  if (!h) return;
  h.bones.forEach((b, k) => { b.position.copy(h.restPos[k]); b.quaternion.copy(h.rest[k]); });
}
