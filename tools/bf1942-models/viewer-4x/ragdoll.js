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

import * as THREE from './vendor/three.module.js';

export const RAGDOLL = {
  /** Most ragdolls simulating at once on the page, and how near the camera a
   *  death must be to get one (farther, or past the budget: the death clip). */
  max: 12,
  /** Local mod: the hardest throw a body starts with (m/s), and the farthest a
   *  joint may be from the pelvis (m) before the body counts as blown apart.
   *  The owner saw "infinite long strings" off a landing boat he shot up. */
  maxThrow: 45, maxReach: 3.5,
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
  /** Local mod: whether the joints keep their limits (`LIMITS`). */
  jointLimits: true,
  /** Local mod: a body in water (under the level's `waterLevel`) sinks
   *  slowly to the bottom rather than lying on it at once: each joint under
   *  the surface loses `drag` of its speed a second (exp) and falls at the
   *  gravity that leaves it `sink` m/s at the most. The owner, 2026-11-18:
   *  "when falling to your death on water, or dying in water, looks like
   *  you're dying on ground ... probably easier to just sink slowly". A body
   *  under water simulates up to `maxSeconds` (it sleeps on the bottom). */
  water: { sink: 0.35, drag: 5, maxSeconds: 45 },
};

/** Local mod: a dead body's sink through water (`RAGDOLL.water`), for the
 *  bodies that are not ragdolls (bot-visuals.js `fallCorpse`): the vertical
 *  speed after `dt` s under the surface, from `vy`. */
export function sinkSpeed(vy, dt) {
  const { sink, drag } = RAGDOLL.water;
  const keep = Math.exp(-drag * dt);
  return vy * keep - sink * (1 - keep);
}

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

/** Local mod: joint limits (degrees). The sticks hold only lengths, so a body
 *  that fell straight down folded its thighs up through its own chest and
 *  bent a knee backwards (a suicide measured 162 and 146 degrees of hip
 *  flexion, one knee at -117). The owner, 2026-11-13: "when you shoot
 *  yourself you completely collapse on yourself, so it's kinda ignoring bone
 *  rotation restrictions and max bends". Knees and elbows are hinges that
 *  bend one way (`min`..`max`, `side` the most they may leave the hinge's
 *  plane); a hip is an elliptical cone around the torso's down (`front`,
 *  `back`, `out`, `in`); a shoulder a round cone (`cone`) around the
 *  torso's forward, outward and a little down. The torso and the head are
 *  braced rigid by `STICKS`, so the spine and the neck need none. A pose the
 *  body already held at the blow is never pulled in (the limit widens to
 *  it), so nothing snaps on the first step. */
const LIMITS = {
  knee: { min: -5, max: 150, side: 15 },
  elbow: { min: -5, max: 150, side: 20 },
  hip: { front: 125, back: 25, out: 50, in: 25 },
  shoulder: { cone: 115 },
};
/** Each limb: its root joint, middle joint, end joint, the torso frame it
 *  hangs from, and which way it points out of the body (-1 left, 1 right). */
const LIMBS = [
  { kind: 'leg', a: 'lt', b: 'lk', c: 'lf', out: -1 }, { kind: 'leg', a: 'rt', b: 'rk', c: 'rf', out: 1 },
  { kind: 'arm', a: 'ls', b: 'le', c: 'lh', out: -1 }, { kind: 'arm', a: 'rs', b: 're', c: 'rh', out: 1 },
];
const DEG = Math.PI / 180;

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

// Local mod: the joint limits (`LIMITS`), set up at the blow and kept each
// solver iteration after the sticks.
const _fs = new THREE.Vector3(), _fu = new THREE.Vector3(), _ff = new THREE.Vector3(), _fo = new THREE.Vector3();
const _lu = new THREE.Vector3(), _lc = new THREE.Vector3(), _lh = new THREE.Vector3(), _lf = new THREE.Vector3();
const _ld = new THREE.Vector3(), _ll = new THREE.Vector3(), _lq = new THREE.Quaternion();
const SHOULDER_AXIS = new THREE.Vector3(0.64, -0.32, 0.64).normalize();   // (out, up, fwd)

/** The torso's frame now into `_fs` (side, left to right), `_fu` (up the
 *  spine) and `_ff` (the way the body faces: `face` is the sign that makes
 *  it so on this rig, read off the toes at the blow). */
function torsoFrame(P, s0, s1, face) {
  _fu.subVectors(P.get('chest').p, P.get('pelvis').p).normalize();
  _fs.subVectors(P.get(s1).p, P.get(s0).p);
  _fs.addScaledVector(_fu, -_fs.dot(_fu)).normalize();
  _ff.crossVectors(_fs, _fu).multiplyScalar(face);
}
const toLocal = (v, out = new THREE.Vector3()) => out.set(v.dot(_fs), v.dot(_fu), v.dot(_ff));
const toWorld = (l, out) => out.copy(_fs).multiplyScalar(l.x).addScaledVector(_fu, l.y).addScaledVector(_ff, l.z);

/** A hip's elliptical cone: how far `u` (the thigh, local) is out of it,
 *  1 on its edge; `beta` [cos, sin] the swing's heading (forward, outward). */
function hipMeasure(l, out, beta) {
  const xo = l.x * out, z = l.z, hl = Math.hypot(xo, z);
  const alpha = Math.acos(Math.max(-1, Math.min(1, -l.y)));
  if (hl < 1e-6) { beta[0] = 1; beta[1] = 0; } else { beta[0] = z / hl; beta[1] = xo / hl; }
  const H = LIMITS.hip;
  const af = (beta[0] >= 0 ? H.front : H.back) * DEG, ao = (beta[1] >= 0 ? H.out : H.in) * DEG;
  return { alpha, m: alpha * Math.hypot(beta[0] / af, beta[1] / ao) };
}

/** Each limb's limits at the blow: its hinge's axis in the torso's frame (the
 *  bend it holds, or across the body for a straight limb), and every limit
 *  widened to the pose it already holds. */
function makeLimbs(P, bones) {
  // Which way the body faces on this rig (the biped's export may mirror it):
  // the toes point forward; on a rig without toes, the knees stand ahead of
  // the line from hip to foot; failing both, the plain sign.
  torsoFrame(P, 'lt', 'rt', 1);
  let face = 1;
  const toeDir = new THREE.Vector3();
  for (const s of ['l', 'r']) {
    const toe = bones.get(s + 'toe0'), foot = bones.get(s + 'foot');
    if (toe && foot) toeDir.add(toe.getWorldPosition(new THREE.Vector3()).sub(foot.getWorldPosition(new THREE.Vector3())));
  }
  toeDir.addScaledVector(_fu, -toeDir.dot(_fu));
  if (toeDir.lengthSq() > 1e-6) face = toeDir.dot(_ff) < 0 ? -1 : 1;
  else {
    let ahead = 0;
    for (const s of ['l', 'r']) {
      ahead += _fo.addVectors(P.get(s + 't').p, P.get(s + 'f').p).multiplyScalar(-0.5).add(P.get(s + 'k').p).dot(_ff);
    }
    if (ahead < -0.02) face = -1;
  }
  const out = [];
  for (const L of LIMBS) {
    const leg = L.kind === 'leg';
    const s0 = leg ? 'lt' : 'ls', s1 = leg ? 'rt' : 'rs';
    torsoFrame(P, s0, s1, face);
    const u = new THREE.Vector3().subVectors(P.get(L.b).p, P.get(L.a).p).normalize();
    const c = new THREE.Vector3().subVectors(P.get(L.c).p, P.get(L.b).p).normalize();
    // The hinge: positive bend takes the calf back, the forearm forward.
    let h;
    if (u.angleTo(c) > 20 * DEG) h = new THREE.Vector3().crossVectors(u, c).normalize();
    else {
      h = _fs.clone().addScaledVector(u, -_fs.dot(u)).normalize();
      const want = leg ? _ff.clone().negate() : _ff.clone();
      if (new THREE.Vector3().crossVectors(h, u).dot(want) < 0) h.negate();
    }
    const f = new THREE.Vector3().crossVectors(h, u);
    const theta0 = Math.atan2(c.dot(f), c.dot(u)), lat0 = Math.asin(Math.max(-1, Math.min(1, c.dot(h))));
    const J = leg ? LIMITS.knee : LIMITS.elbow;
    const uL = toLocal(u);
    const limb = { ...L, face, s0, s1, u0L: uL.clone(), h0L: toLocal(h),
      min: Math.min(J.min * DEG, theta0), max: Math.max(J.max * DEG, theta0), side: Math.max(J.side * DEG, Math.abs(lat0)) };
    if (leg) limb.mMax = Math.max(1, hipMeasure(uL, L.out, [0, 0]).m * 1.02);
    else {
      const axis = toWorld(SHOULDER_AXIS.clone().setX(SHOULDER_AXIS.x * L.out), new THREE.Vector3());
      limb.cone = Math.max(LIMITS.shoulder.cone * DEG, u.angleTo(axis) + DEG);
    }
    out.push(limb);
  }
  return out;
}

/** `θ` brought into [`lo`, `hi`], to the nearer edge around the circle. */
function clampAngle(t, lo, hi) {
  if (t >= lo && t <= hi) return t;
  const wrap = a => { a %= 2 * Math.PI; return a < 0 ? a + 2 * Math.PI : a; };
  return wrap(lo - t) <= wrap(t - hi) ? lo : hi;
}

/** Moves `B` so that `A`->`B` points along `dir` (unit, `len` long), half by
 *  `B` and half back by `A`: a turn of the segment about its middle. */
function turnSegment(A, B, dir, len) {
  _ld.copy(A.p).addScaledVector(dir, len).sub(B.p).multiplyScalar(0.5);
  B.p.add(_ld);
  A.p.sub(_ld);
}

/** Every limb into its limits: the hip or shoulder cone, then the knee or
 *  elbow hinge. */
function limitJoints(P, limbs) {
  for (const L of limbs) {
    const A = P.get(L.a), B = P.get(L.b), C = P.get(L.c);
    if (A.gone || B.gone || C.gone) continue;
    torsoFrame(P, L.s0, L.s1, L.face);
    const u = _lu.subVectors(B.p, A.p);
    const lu = u.length();
    if (lu < 1e-6) continue;
    u.divideScalar(lu);
    const uL = toLocal(u, _ll);
    if (L.kind === 'leg') {
      const beta = [0, 0];
      const { alpha, m } = hipMeasure(uL, L.out, beta);
      if (m > L.mMax) {
        const a = alpha * L.mMax / m;
        _fo.copy(_fs).multiplyScalar(L.out);
        u.copy(_fu).multiplyScalar(-Math.cos(a))
          .addScaledVector(_ff, Math.sin(a) * beta[0]).addScaledVector(_fo, Math.sin(a) * beta[1]).normalize();
        turnSegment(A, B, u, lu);
        toLocal(u, uL);
      }
    } else {
      const axis = toWorld(_lh.set(SHOULDER_AXIS.x * L.out, SHOULDER_AXIS.y, SHOULDER_AXIS.z), _lf);
      const g = u.angleTo(axis);
      if (g > L.cone) {
        // Turned toward the cone's axis, onto its edge.
        _lc.copy(u).addScaledVector(axis, -u.dot(axis));
        if (_lc.lengthSq() < 1e-8) _lc.copy(_fu);
        _lc.normalize();
        u.copy(axis).multiplyScalar(Math.cos(L.cone)).addScaledVector(_lc, Math.sin(L.cone)).normalize();
        turnSegment(A, B, u, lu);
        toLocal(u, uL);
      }
    }
    // The hinge's axis now: as at the blow, turned with the upper segment's
    // swing in the torso's frame (never more than a cone's width, so the
    // turn is always well defined).
    _lq.setFromUnitVectors(L.u0L, uL.normalize());
    const h = toWorld(_lc.copy(L.h0L).applyQuaternion(_lq), _lh);
    h.addScaledVector(u, -h.dot(u));
    if (h.lengthSq() < 1e-8) continue;
    h.normalize();
    const f = _lf.crossVectors(h, u);
    const c = _lc.subVectors(C.p, B.p);
    const lc = c.length();
    if (lc < 1e-6) continue;
    c.divideScalar(lc);
    const t = Math.atan2(c.dot(f), c.dot(u)), lat = Math.asin(Math.max(-1, Math.min(1, c.dot(h))));
    const t2 = clampAngle(t, L.min, L.max), lat2 = Math.max(-L.side, Math.min(L.side, lat));
    if (t2 === t && lat2 === lat) continue;
    c.copy(u).multiplyScalar(Math.cos(t2) * Math.cos(lat2))
      .addScaledVector(f, Math.sin(t2) * Math.cos(lat2)).addScaledVector(h, Math.sin(lat2)).normalize();
    turnSegment(B, C, c, lc);
  }
}

let active = 0;
/** The ragdolls made on the page, for a debug hook: counts and the last few. */
export const RAGDOLL_STATS = { made: 0, skipped: 0, recent: [] };
/** Whether another ragdoll may start now (the page's budget). */
/** How long a joint goes on what it last found (`floorUnder`, `collide`): m, steps, m. */
const ASK = { near: 0.05, asks: 6, step: 0.015 };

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
    P.set(j, { p, prev: p.clone(), swept: p.clone(), floor: null, r: j === 'head' || j === 'pelvis' ? RAGDOLL.radius * 1.3 : RAGDOLL.radius });
  }
  const dt0 = 1 / 60;
  // The body's own velocity (a blast's throw), and the round's push: hardest
  // on the joint nearest its height, a little on the rest.
  const base = velocity ? new THREE.Vector3(velocity[0], velocity[1], velocity[2]) : new THREE.Vector3();
  if (!Number.isFinite(base.lengthSq())) base.set(0, 0, 0);
  base.clampLength(0, RAGDOLL.maxThrow);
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
  const limbs = makeLimbs(P, bones);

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
  const waterY = Number.isFinite(collider?.waterLevel) ? collider.waterLevel : null;
  let wet = false;   // a joint was under the surface this step
  // The sea is not a floor to a body: `cast` stops at the water plane, and a
  // body that fell into the sea lay on top of it as if on land. `castSolid`
  // (world-collider.js) finds the bed under it.
  const cast = collider?.castSolid ? collider.castSolid.bind(collider) : collider?.cast?.bind(collider);

  // Each joint asked for the ground, and swept its step for a wall, twice a frame: 14 men shot down together were 4 ms of
  // a frame (features/sixty-fps-rearchitecture). The ground found is kept as a plane until the joint has moved `near` m or
  // `asks` steps have gone (a tank may drive off from under it), looked for as much deeper as the joint can sink by then;
  // and a step is swept once `step` m have gathered.
  function floorUnder(q) {
    let f = q.floor;
    if (f) {
      const dx = q.p.x - f.x, dy = q.p.y - f.at, dz = q.p.z - f.z;
      if (--f.left > 0 && dx * dx + dy * dy + dz * dz < ASK.near * ASK.near) return f.y + f.sx * dx + f.sz * dz;
    } else f = q.floor = { x: 0, at: 0, z: 0, y: 0, sx: 0, sz: 0, left: 0 };
    const hit = cast(q.p.x, q.p.y + 0.4, q.p.z, 0, -1, 0, 0.4 + q.r + ASK.near, -1);
    f.x = q.p.x; f.at = q.p.y; f.z = q.p.z; f.left = ASK.asks;
    f.y = hit ? q.p.y + 0.4 - hit.t : -Infinity;
    const ny = hit?.ny ?? 1, flat = !(ny > 0.3);
    f.sx = flat ? 0 : -(hit?.nx ?? 0) / ny; f.sz = flat ? 0 : -(hit?.nz ?? 0) / ny;
    return f.y;
  }

  function collide(q) {
    if (!cast) return;
    const d = _v.subVectors(q.p, q.prev);
    // The ground or a floor under the joint (the sweep below misses a joint
    // that settles onto a surface by a hair).
    const floor = floorUnder(q);
    if (q.p.y - q.r < floor) {
      q.p.y = floor + q.r;
      // Friction: the sliding part of the step kept by `friction`.
      q.prev.x = q.p.x - (q.p.x - q.prev.x) * RAGDOLL.friction;
      q.prev.z = q.p.z - (q.p.z - q.prev.z) * RAGDOLL.friction;
      if (q.prev.y < q.p.y) q.prev.y = q.p.y;
    }
    const s = _w.subVectors(q.p, q.swept), len = s.length();
    if (len < ASK.step) return;
    const hitW = cast(q.swept.x, q.swept.y, q.swept.z, s.x / len, s.y / len, s.z / len, len + q.r, -1);
    if (hitW && hitW.t < len + q.r) {
      const t = Math.max(0, hitW.t - q.r);
      const nx = hitW.nx ?? 0, ny = hitW.ny ?? 1, nz = hitW.nz ?? 0;
      q.p.set(q.swept.x + s.x / len * t + nx * 0.01, q.swept.y + s.y / len * t + ny * 0.01, q.swept.z + s.z / len * t + nz * 0.01);
      // Off the face: what went into it is lost, what slid along it slowed.
      const vx = d.x, vy = d.y, vz = d.z, vn = vx * nx + vy * ny + vz * nz;
      q.prev.set(q.p.x - (vx - vn * nx) * RAGDOLL.friction, q.p.y - (vy - vn * ny) * RAGDOLL.friction, q.p.z - (vz - vn * nz) * RAGDOLL.friction);
    }
    q.swept.copy(q.p);
  }

  function simulate(dt) {
    const h = dt / RAGDOLL.substeps;
    // Under water: the drag's share of a step kept, and the gravity that
    // leaves a joint `sink` m/s at the most (`RAGDOLL.water`).
    const wKeep = Math.exp(-RAGDOLL.water.drag * h);
    const wGravity = -RAGDOLL.water.sink * RAGDOLL.water.drag;
    wet = false;
    for (let s = 0; s < RAGDOLL.substeps; s++) {
      for (const q of P.values()) {
        const x = q.p.x, y = q.p.y, z = q.p.z;
        const under = waterY !== null && y < waterY;
        if (under) wet = true;
        const keep = under ? wKeep : RAGDOLL.damping;
        q.p.x += (x - q.prev.x) * keep;
        q.p.y += (y - q.prev.y) * keep + (under ? wGravity : gravity.y) * h * h;
        q.p.z += (z - q.prev.z) * keep;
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
        if (RAGDOLL.jointLimits) limitJoints(P, limbs);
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

  function blownApart() {
    const hip = P.get('pelvis').p;
    if (!Number.isFinite(hip.x + hip.y + hip.z)) return true;
    for (const q of P.values()) {
      if (q.gone) continue;
      const d = q.p.distanceTo(hip);
      if (!Number.isFinite(d) || d > RAGDOLL.maxReach) return true;
    }
    return false;
  }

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
      // dt 0 (the game paused) is no step: Verlet would carry the velocity on.
      if (asleep || !(dt > 0)) return;
      const h = Math.min(dt, 1 / 20);
      age += h;
      simulate(h);
      if (blownApart()) {
        // Better a body gone than its skin drawn out across the map.
        RAGDOLL_STATS.blown = (RAGDOLL_STATS.blown ?? 0) + 1;
        console.warn('[ragdoll] a body blew apart and was removed', root.name, doll.joints());
        root.visible = false;
        doll.sleep();
        return;
      }
      pose();
      windowAge += h;
      if (windowAge >= RAGDOLL.sleep) {
        let moved = 0;
        for (const [j, q] of P) { if (!q.gone) moved = Math.max(moved, q.p.distanceTo(marks.get(j))); marks.get(j).copy(q.p); }
        windowAge = 0;
        if (moved < RAGDOLL.stillMove && age > 1) doll.sleep();
      }
      if (age > (wet ? RAGDOLL.water.maxSeconds : RAGDOLL.maxSeconds)) doll.sleep();
    },
    /** Local mod (deck-ride.js): the deck under the body moved by `m`; every
     *  joint, and the step it carries, goes with it. */
    carry(m) {
      for (const [j, q] of P) { q.p.applyMatrix4(m); q.prev.applyMatrix4(m); q.swept.applyMatrix4(m); q.floor = null; marks.get(j)?.applyMatrix4(m); }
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
