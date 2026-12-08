// Ragdoll deaths (local mod, INVENTION, the whole module): the retail game
// plays a canned death clip (soldier-death.js); the owner wanted bodies that
// fall the way the round, the blast and the ground take them.
//
// A Verlet ragdoll of `JOINTS` (pelvis, chest, head, shoulders, elbows, hands,
// hips, knees, feet), taken from the skeleton's pose at the killing blow, its
// sticks the distances between them then (`STICKS`, with braces that keep the
// torso and the head on it rigid), gravity, a little air drag, and the
// level's collider: every joint a small sphere swept from where it was to
// where it is (walls, floors, stairs, the ground), sliding with friction on
// what it meets. The blow pushes the joint it hit hardest (a head shot snaps
// the head back, a leg shot takes the legs) and the body a little; a blast's
// throw is the body's own velocity. It settles and stops simulating after
// `RAGDOLL.sleep` s still (no joint past `stillMove`), or `RAGDOLL.maxSeconds`.
//
// The skeleton follows the joints: each limb bone is turned from its pose at
// the blow by the rotation of its segment since, the pelvis and the spine by
// the rotation of the torso's frame (up the spine, across the hips or the
// shoulders), the head by the neck's segment; the bones under them (feet,
// hands, fingers) ride along.

import * as THREE from 'three';

export const RAGDOLL = {
  /** Most ragdolls simulating at once on the page, and how near the camera a
   *  death must be to get one (farther, or past the budget: the death clip). */
  max: 12,
  range: 80,
  gravity: 9.81,
  /** Fraction of a joint's velocity kept a step (air drag). */
  damping: 0.995,
  substeps: 2,
  iterations: 8,
  /** Joint sphere radius (m), and on the ground the share of its sliding
   *  speed kept a step (friction). */
  radius: 0.11,
  friction: 0.55,
  /** A round's push (m/s) on the joint it hit, and on the rest of the body. */
  hitPush: 3.2,
  bodyPush: 0.8,
  /** Asleep once no joint has moved `stillMove` m over the last `sleep` s
   *  (a window, not the step's speed: the joints on the ground jitter a step
   *  under the sticks, and a body only ever slept at `maxSeconds`). */
  sleep: 0.5,
  stillMove: 0.06,
  maxSeconds: 6,
};

/** The joints: a name and the biped bone whose origin it starts at. */
const JOINTS = [
  ['pelvis', 'pelvis'], ['chest', 'spine2'], ['head', 'head'],
  ['ls', 'lupperarm'], ['le', 'lforearm'], ['lh', 'lhand'],
  ['rs', 'rupperarm'], ['re', 'rforearm'], ['rh', 'rhand'],
  ['lt', 'lthigh'], ['lk', 'lcalf'], ['lf', 'lfoot'],
  ['rt', 'rthigh'], ['rk', 'rcalf'], ['rf', 'rfoot'],
];
/** Local mod (gore.js): each joint's bone, by `bipedBones` key. */
export const JOINT_BONES = Object.fromEntries(JOINTS);
const STICKS = [
  // the limbs
  ['ls', 'le'], ['le', 'lh'], ['rs', 're'], ['re', 'rh'],
  ['lt', 'lk'], ['lk', 'lf'], ['rt', 'rk'], ['rk', 'rf'],
  // the torso, braced rigid
  ['pelvis', 'chest'], ['chest', 'head'], ['pelvis', 'lt'], ['pelvis', 'rt'], ['lt', 'rt'],
  ['chest', 'ls'], ['chest', 'rs'], ['ls', 'rs'],
  ['pelvis', 'ls'], ['pelvis', 'rs'], ['chest', 'lt'], ['chest', 'rt'], ['lt', 'rs'], ['rt', 'ls'],
  ['head', 'ls'], ['head', 'rs'],
];
/** Joints that may not come nearer than this share of their rest distance
 *  (the knees and elbows do not fold flat through themselves). */
const MIN_STICKS = [
  ['ls', 'lh', 0.35], ['rs', 'rh', 0.35], ['lt', 'lf', 0.45], ['rt', 'rf', 0.45],
  ['head', 'pelvis', 0.8], ['lh', 'head', 0.25], ['rh', 'head', 0.25],
];

/** Which limb bones turn with which segment (bone -> [from, to] joints), and
 *  the torso bones and the frame each takes. */
const LIMB_BONES = {
  lupperarm: ['ls', 'le'], lforearm: ['le', 'lh'], rupperarm: ['rs', 're'], rforearm: ['re', 'rh'],
  lthigh: ['lt', 'lk'], lcalf: ['lk', 'lf'], rthigh: ['rt', 'rk'], rcalf: ['rk', 'rf'],
  head: ['chest', 'head'],
};
const HIP_FRAME = ['pelvis', 'spine', 'spine1'];
const CHEST_FRAME = ['spine2', 'spine3', 'neck', 'lclavicle', 'rclavicle'];
/** Driven top-down (a parent's world matrix is current when its child is set). */
const ORDER = ['pelvis', 'spine', 'spine1', 'spine2', 'spine3', 'neck', 'head', 'lclavicle', 'rclavicle',
  'lupperarm', 'lforearm', 'rupperarm', 'rforearm', 'lthigh', 'lcalf', 'rthigh', 'rcalf'];

/** Local mod (gore.js): the bones a body can lose, and the joints that go
 *  with each (the part below the cut). */
export const CUTS = {
  head: ['head'],
  lupperarm: ['le', 'lh'], lforearm: ['lh'], rupperarm: ['re', 'rh'], rforearm: ['rh'],
  lthigh: ['lk', 'lf'], lcalf: ['lf'], rthigh: ['rk', 'rf'], rcalf: ['rf'],
};
/** The joint each cut starts at (where the stump is) and the joint at the
 *  far end of the part it takes off. */
export const CUT_ENDS = {
  head: ['chest', 'head'],
  lupperarm: ['ls', 'lh'], lforearm: ['le', 'lh'], rupperarm: ['rs', 'rh'], rforearm: ['re', 'rh'],
  lthigh: ['lt', 'lf'], lcalf: ['lk', 'lf'], rthigh: ['rt', 'rf'], rcalf: ['rk', 'rf'],
};
const _shrink = new THREE.Matrix4().makeScale(1e-3, 1e-3, 1e-3);

const key = name => String(name).toLowerCase().replace(/^bip01[_ ]*/, '').replace(/[^a-z0-9]/g, '');

/** The biped's bones under `root`, by `key` (`lthigh`, `spine2`...). */
export function bipedBones(root) {
  const out = new Map();
  root.traverse(o => { if (o.isBone || /bip01/i.test(o.name)) { const k = key(o.name); if (k && !out.has(k)) out.set(k, o); } });
  return out;
}

let active = 0;
/** The ragdolls made on the page, for a debug hook: counts and the last few. */
export const RAGDOLL_STATS = { made: 0, skipped: 0, recent: [] };
/** Whether another ragdoll may start now (the page's budget). */
export function ragdollSlot() { return active < RAGDOLL.max; }

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();

/**
 * A ragdoll for the body under `root` (its skeleton posed as it stood at the
 * blow; its world matrices are brought up to date here). `velocity` [x, y, z]
 * the body's own (a blast's throw), `hit` the killing round's record
 * (soldier-death.js `roundHit`: `travel`, `height` over the feet), `feetY`
 * the body's feet height, `collider` the level's (`cast`). Null when the
 * skeleton lacks a joint.
 */
export function createRagdoll(root, { velocity = null, hit = null, feetY = null, collider = null } = {}) {
  const bones = bipedBones(root);
  for (const [, b] of JOINTS) if (!bones.has(b)) { RAGDOLL_STATS.skipped++; return null; }
  root.updateMatrixWorld(true);
  const P = new Map();
  for (const [j, b] of JOINTS) {
    const p = bones.get(b).getWorldPosition(new THREE.Vector3());
    P.set(j, { p, prev: p.clone(), r: j === 'head' || j === 'pelvis' ? RAGDOLL.radius * 1.3 : RAGDOLL.radius });
  }
  const dt0 = 1 / 60;
  // The body's own velocity (a blast's throw), and the round's push: hardest
  // on the joint nearest its height, a little on the rest.
  const base = velocity ? new THREE.Vector3(velocity[0], velocity[1], velocity[2]) : new THREE.Vector3();
  let dir = null, hitJoint = null;
  if (hit?.travel) {
    dir = new THREE.Vector3(hit.travel[0], hit.travel[1], hit.travel[2]);
    if (dir.lengthSq() > 1e-8) dir.normalize(); else dir = null;
    const h = Number.isFinite(hit.height) ? hit.height : 1.2;
    const fy = Number.isFinite(feetY) ? feetY : P.get('pelvis').p.y - 0.95;
    let best = Infinity;
    for (const [j, q] of P) { const d = Math.abs(q.p.y - fy - h); if (d < best) { best = d; hitJoint = j; } }
  }
  for (const [j, q] of P) {
    const v = base.clone();
    if (dir) v.addScaledVector(dir, j === hitJoint ? RAGDOLL.hitPush : RAGDOLL.bodyPush);
    q.prev.copy(q.p).addScaledVector(v, -dt0);
  }
  let sticks = STICKS.map(([a, b]) => ({ a: P.get(a), b: P.get(b), len: P.get(a).p.distanceTo(P.get(b).p) }));
  let mins = MIN_STICKS.map(([a, b, s]) => ({ a: P.get(a), b: P.get(b), min: P.get(a).p.distanceTo(P.get(b).p) * s }));

  // The pose at the blow: each driven bone's world rotation, and the
  // segment or frame it turns with.
  const rest = new Map();
  const frameOf = (up0, up1, s0, s1) => {
    const up = _v.subVectors(P.get(up1).p, P.get(up0).p).normalize();
    const side = _w.subVectors(P.get(s1).p, P.get(s0).p);
    side.addScaledVector(up, -side.dot(up)).normalize();
    const fwd = new THREE.Vector3().crossVectors(side, up).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side.clone(), up.clone(), fwd));
  };
  const hip0 = frameOf('pelvis', 'chest', 'lt', 'rt');
  const chest0 = frameOf('pelvis', 'chest', 'ls', 'rs');
  for (const k of ORDER) {
    const bone = bones.get(k);
    if (!bone) continue;
    // The bone's world frame at the blow without its place: its rotation
    // AND whatever scale or mirror the biped's export left in it. Turning
    // only a quaternion read out of it (as the first cut did) drops a mirror
    // and stretched the skin between the bones (the owner's play test).
    const lin0 = new THREE.Matrix4().copy(bone.matrixWorld).setPosition(0, 0, 0);
    rest.set(k, { bone, lin0, auto: bone.matrixAutoUpdate,
                  seg0: LIMB_BONES[k] ? new THREE.Vector3().subVectors(P.get(LIMB_BONES[k][1]).p, P.get(LIMB_BONES[k][0]).p).normalize() : null });
  }
  // A driven bone no other driven bone carries is placed off the pelvis
  // joint, at its offset from it at the blow turned with the hips. The pelvis
  // itself is one; so is the spine of the half-body rig, which hangs from its
  // own `Spine_Root` under `Bip01`, not under the pelvis: placing only the
  // pelvis left the upper body standing where the man died while the hips
  // fell, the skin stretched between them (the owner's play test).
  const driven = new Set([...rest.values()].map(r => r.bone));
  const pelvis0 = P.get('pelvis').p.clone();
  for (const r of rest.values()) {
    let carried = false;
    for (let o = r.bone.parent; o && o !== root; o = o.parent) if (driven.has(o)) { carried = true; break; }
    r.free = !carried;
    r.off0 = r.bone.getWorldPosition(new THREE.Vector3()).sub(pelvis0);
  }

  active++;
  let asleep = false, age = 0, released = false, windowAge = 0;
  const marks = new Map([...P].map(([j, q]) => [j, q.p.clone()]));
  const gravity = new THREE.Vector3(0, -RAGDOLL.gravity, 0);

  function collide(q) {
    if (!collider?.cast) return;
    const d = _v.subVectors(q.p, q.prev);
    const len = d.length();
    // The ground or a floor under the joint (the sweep below misses a joint
    // that settles onto a surface by a hair).
    const down = collider.cast(q.p.x, q.p.y + 0.4, q.p.z, 0, -1, 0, 0.4 + q.r, -1);
    if (down) {
      const floor = q.p.y + 0.4 - down.t;
      if (q.p.y - q.r < floor) {
        q.p.y = floor + q.r;
        // Friction: the sliding part of the step kept by `friction`.
        q.prev.x = q.p.x - (q.p.x - q.prev.x) * RAGDOLL.friction;
        q.prev.z = q.p.z - (q.p.z - q.prev.z) * RAGDOLL.friction;
        if (q.prev.y < q.p.y) q.prev.y = q.p.y;
      }
    }
    if (len < 1e-5) return;
    const hitW = collider.cast(q.prev.x, q.prev.y, q.prev.z, d.x / len, d.y / len, d.z / len, len + q.r, -1);
    if (hitW && hitW.t < len + q.r) {
      const t = Math.max(0, hitW.t - q.r);
      const nx = hitW.nx ?? 0, ny = hitW.ny ?? 1, nz = hitW.nz ?? 0;
      q.p.set(q.prev.x + d.x / len * t + nx * 0.01, q.prev.y + d.y / len * t + ny * 0.01, q.prev.z + d.z / len * t + nz * 0.01);
      // Off the face: what went into it is lost, what slid along it slowed.
      const vx = d.x, vy = d.y, vz = d.z, vn = vx * nx + vy * ny + vz * nz;
      q.prev.set(q.p.x - (vx - vn * nx) * RAGDOLL.friction, q.p.y - (vy - vn * ny) * RAGDOLL.friction, q.p.z - (vz - vn * nz) * RAGDOLL.friction);
    }
  }

  function simulate(dt) {
    const h = dt / RAGDOLL.substeps;
    for (let s = 0; s < RAGDOLL.substeps; s++) {
      for (const q of P.values()) {
        const x = q.p.x, y = q.p.y, z = q.p.z;
        q.p.x += (x - q.prev.x) * RAGDOLL.damping;
        q.p.y += (y - q.prev.y) * RAGDOLL.damping + gravity.y * h * h;
        q.p.z += (z - q.prev.z) * RAGDOLL.damping;
        q.prev.set(x, y, z);
      }
      for (let it = 0; it < RAGDOLL.iterations; it++) {
        for (const st of sticks) {
          const d = _v.subVectors(st.b.p, st.a.p);
          const l = d.length() || 1e-6;
          const k = (l - st.len) / l * 0.5;
          st.a.p.addScaledVector(d, k);
          st.b.p.addScaledVector(d, -k);
        }
        for (const st of mins) {
          const d = _v.subVectors(st.b.p, st.a.p);
          const l = d.length() || 1e-6;
          if (l >= st.min) continue;
          const k = (l - st.min) / l * 0.5;
          st.a.p.addScaledVector(d, k);
          st.b.p.addScaledVector(d, -k);
        }
      }
      for (const q of P.values()) collide(q);
    }
  }

  const _rot = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _pos = new THREE.Vector3();
  function pose() {
    const hipNow = frameOf('pelvis', 'chest', 'lt', 'rt');
    const chestNow = frameOf('pelvis', 'chest', 'ls', 'rs');
    const hipDelta = _q.copy(hipNow).multiply(_q2.copy(hip0).invert());
    const chestDelta = new THREE.Quaternion().copy(chestNow).multiply(_q2.copy(chest0).invert());
    const turn = new THREE.Quaternion();
    for (const k of ORDER) {
      const r = rest.get(k);
      if (!r || r.under) continue;
      if (r.seg0) {
        const [a, b] = LIMB_BONES[k];
        const seg = _w.subVectors(P.get(b).p, P.get(a).p).normalize();
        turn.setFromUnitVectors(r.seg0, seg);
      } else if (HIP_FRAME.includes(k)) turn.copy(hipDelta);
      else if (CHEST_FRAME.includes(k)) turn.copy(chestDelta);
      else continue;
      const bone = r.bone;
      const parent = bone.parent;
      // Where the bone's origin is: a free one off the pelvis joint, every
      // other where its parent carries it (its own offset under it kept).
      if (r.free) _pos.copy(P.get('pelvis').p).add(_w.copy(r.off0).applyQuaternion(hipDelta));
      else _pos.copy(bone.position).applyMatrix4(parent.matrixWorld);
      // The world frame wanted: the rest frame turned, put at that origin;
      // the bone's own matrix is that under its parent's, set directly
      // (no decompose: whatever shear a scaled parent gives it stays exact).
      _m.makeRotationFromQuaternion(turn).multiply(r.lin0).setPosition(_pos);
      // A cut bone shrinks to its origin, and everything under it with it:
      // the skin it carried closes onto the stump.
      if (r.cut) _m.multiply(_shrink);
      else if (r.squash) _m.multiply(r.squash);
      _inv.copy(parent.matrixWorld).invert();
      bone.matrixAutoUpdate = false;
      bone.matrix.multiplyMatrices(_inv, _m);
      bone.updateMatrixWorld(true);
    }
  }

  /** The driven bones handed back to their position, quaternion and scale
   *  (the scene may go back to a pool). */
  function restore() {
    for (const r of rest.values()) {
      if (r.bone.matrixAutoUpdate === r.auto) continue;
      r.bone.matrix.decompose(r.bone.position, r.bone.quaternion, r.bone.scale);
      r.bone.matrixAutoUpdate = r.auto;
    }
  }

  function free() { if (released) return; released = true; active--; }

  const doll = {
    get asleep() { return asleep; },
    get age() { return age; },
    /** Each joint's [x, y, z] now, and the ground under the pelvis (debug). */
    joints() { return Object.fromEntries([...P].map(([j, q]) => [j, [q.p.x, q.p.y, q.p.z].map(v => Math.round(v * 100) / 100)])); },
    /**
     * Local mod (gore.js): the body loses the part below `name` (a `CUTS`
     * key). Its bone shrinks to the cut, the joints below leave the body's
     * sticks, and the body falls without them. Returns the cut bone, posed
     * as it is now, or null for a part already gone or unknown.
     */
    cut(name) {
      const r = rest.get(name);
      if (!r || r.cut || r.under || !CUTS[name]) return null;
      r.cut = true;
      for (const o of rest.values()) {
        for (let a = o.bone.parent; a && a !== root; a = a.parent) if (a === r.bone) { o.under = true; break; }
      }
      const gone = new Set(CUTS[name]);
      for (const j of gone) P.get(j).gone = true;
      sticks = sticks.filter(st => !st.a.gone && !st.b.gone);
      mins = mins.filter(st => !st.a.gone && !st.b.gone);
      if (asleep) pose();
      return r.bone;
    },
    /** Local mod (gore.js): the bone `name` scaled by (x, y, z) along its
     *  own axes from here on (a head a round has crushed). */
    squash(name, x, y, z) {
      const r = rest.get(name);
      if (!r || r.cut || r.under) return null;
      r.squash = new THREE.Matrix4().makeScale(x, y, z);
      if (asleep) pose();
      return r.bone;
    },
    /** A joint's position now (live), or null. */
    joint(name) { return P.get(name)?.p ?? null; },
    /** Whether the part below `name` is gone. */
    isCut(name) { return !!rest.get(name)?.cut; },
    /** The body's root and driven bones (debug). */
    get root() { return root; },
    get driven() { return [...rest.values()].map(r => r.bone); },
    /** The farthest skinned vertex from the pelvis joint, m (debug: a body
     *  whose skin stretches between its bones reads well over a metre). */
    reach() {
      const c = P.get('pelvis').p, v = new THREE.Vector3();
      let far = 0;
      root.updateMatrixWorld(true);
      root.traverse(o => {
        if (!o.isSkinnedMesh || !o.visible) return;
        o.skeleton.update();
        const n = o.geometry.attributes.position.count;
        for (let i = 0; i < n; i += 7) {
          o.getVertexPosition(i, v);
          v.applyMatrix4(o.matrixWorld);
          far = Math.max(far, v.distanceTo(c));
        }
      });
      return Math.round(far * 100) / 100;
    },
    /** One frame: the joints stepped (unless asleep) and the bones put on them. */
    step(dt) {
      if (asleep) return;
      const h = Math.min(dt, 1 / 20);
      age += h;
      simulate(h);
      pose();
      windowAge += h;
      if (windowAge >= RAGDOLL.sleep) {
        let moved = 0;
        for (const [j, q] of P) { if (!q.gone) moved = Math.max(moved, q.p.distanceTo(marks.get(j))); marks.get(j).copy(q.p); }
        windowAge = 0;
        if (moved < RAGDOLL.stillMove && age > 1) doll.sleep();
      }
      if (age > RAGDOLL.maxSeconds) doll.sleep();
    },
    /** Lies as it is; its slot is free for another. */
    sleep() { if (asleep) return; asleep = true; free(); },
    /** The body goes: its slot free and its bones handed back. */
    release() { free(); restore(); },
  };
  RAGDOLL_STATS.made++;
  RAGDOLL_STATS.recent.push(doll);
  if (RAGDOLL_STATS.recent.length > 8) RAGDOLL_STATS.recent.shift();
  return doll;
}
