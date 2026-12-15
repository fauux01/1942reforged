// Local mod: the PPSh-41's left hand on its drum (features/ppsh41).
//
// The PPSh-41 (`graft_ppsh41.py`) is held in first person with the
// Thompson's clips, whose left hand sits about 7 cm under the PPSh's barrel
// jacket, and in third person with the MP18's, whose left hand holds the
// MP18's magazine out on the gun's left side, where the PPSh has none. So,
// after the clips have posed the body, the left palm is put under the front
// of the jacket (the node `PPSh41 left hand`, extras `ppshHold: 'leftHand'`,
// `graft_ppsh41.py` `LEFT_HOLD`), and the arm is bent to reach it with the
// seat IK's two-bone solver (`seat-ik.js` `solveTwoBone`), the way
// `mg42-hold.js` puts the MG 42 gunner's hand on its bipod leg.
//
// Through a reload the hand lets go to the clip: in first person the
// Thompson's hand takes its magazine down and out of the frame, and the drum
// rides that magazine's track (retargeted by the build), so the two go
// together. A hold node may also carry `reloadReach` (the M1 Carbine's,
// features/m1-carbine): a span of the reload clip over which the hand is
// moved across the gun by an offset and held short of the clip's pull, so a
// cocking reach made for another gun's handle lands on this one's. Or a list
// of spans, blended where they overlap (the M3 Grease Gun's: the magazine
// change moved onto its magazine, then `hold: true`, back on the hold node). Or
// `holdShift` (the carbine's third-person poses): no fixed spot, the clip's
// own palm moved by an offset in the gun's frame, so every stance and gait
// keeps its hold, set onto a slimmer gun.
// The right hand (`ppshHold: 'rightHand'`, the carbine's third-person
// poses) is moved by `holdRight` below, with the gun put back.
// A left hold node may also carry `hand` (the hand bone's turn in the gun's
// frame, xyzw) and `fingers` (bone name -> its own turn): the M3 Grease
// Gun's, taken from the MP40's clips, whose left hand stands upright on its
// magazine. The wrist is then put where that turn leaves the palm on the
// node, and the hand and fingers are turned, eased in with the hold.
// Either hold node may carry `elbow` (a point in the gun's frame): the arm
// is swung about its shoulder-to-wrist line toward it (the PPSh's third
// person, whose clip elbows leave the wrists bent).
// `?ppshhold=0` leaves the clips' hands alone.

import * as THREE from './vendor/three.module.js';
import { solveTwoBone } from './seat-ik.js';

const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();

export const PPSH_HOLD = {
  on: params.get('ppshhold') !== '0',
  /** The hand weapon this pass is for (`hw.name`, the kit's item). */
  weapon: 'PPSh41',
  /** Every hand weapon it runs for: the PPSh-41, and the owner's M1 Carbine
   *  (features/m1-carbine), whose first-person rig carries its own hold node
   *  (`graft_m1carbine.py` `LEFT_HOLD`: the StG 44's left hand 1.5 cm lower,
   *  on the slimmer handguard). A rig without the node is left alone. */
  weapons: ['PPSh41', 'M1Carbine',
    // The M3 Grease Gun (features/m3-grease-gun): the Thompson's clips, its
    // left hand put on the magazine housing, its right on the grip, and its
    // reload's reaches moved onto the M3's magazine and ejection port.
    'M3GreaseGun',
    // The M2 flamethrower (features/m2-flamethrower): the M3's hands, the
    // left on the front grip.
    'M2Flamethrower',
    // The Panzerfaust (features/panzerfaust): the bazooka's clips, the left
    // hand off the warhead onto the tube, the right on the trigger lever.
    'Panzerfaust'],
  /** The palm's offset from the hold node, in the gun's frame (m). */
  palm: [0, 0, 0],
  /** How fast the hold comes on and lets go (1/s). */
  ease: 8,
  /** Bots farther than this from the camera (m) keep the clip's hand. */
  range: 50,
};

/** Bones of `root` by their Biped names (spaces, as the clips spell them). */
function bonesNamed(root, names) {
  const want = new Set(names);
  const out = new Map();
  root.traverse(o => {
    const n = String(o.name ?? '').replace(/_/g, ' ');
    if (want.has(n)) out.set(n, o);
  });
  return out;
}

/** `fingers` (bone name -> xyzw) as [bone, quaternion] pairs on `root`. */
function fingerTurns(root, fingers) {
  if (!fingers) return [];
  const bones = bonesNamed(root, Object.keys(fingers));
  return Object.entries(fingers).filter(([n]) => bones.has(n))
    .map(([n, q]) => [bones.get(n), new THREE.Quaternion().fromArray(q)]);
}

const PARTS = new WeakMap();
function partsOf(root) {
  if (PARTS.has(root)) return PARTS.get(root);
  let target = null, upper = null, fore = null, hand = null, finger = null;
  root.traverse(o => {
    if (o.userData?.ppshHold === 'leftHand') target = o;
    // GLTFLoader turns the Biped's spaces into underscores.
    const n = o.name;
    if (n === 'Bip01_L_UpperArm' || n === 'Bip01 L UpperArm') upper = o;
    else if (n === 'Bip01_L_Forearm' || n === 'Bip01 L Forearm') fore = o;
    else if (n === 'Bip01_L_Hand' || n === 'Bip01 L Hand') hand = o;
    else if (n === 'Bip01_L_Finger2' || n === 'Bip01 L Finger2') finger = o;
  });
  const parts = target && upper && fore && hand ? {
    target, upper, fore, hand, finger,
    turn: target.userData?.hand ? new THREE.Quaternion().fromArray(target.userData.hand) : null,
    // `handTurn` (with `holdShift`): degrees about the gun's x, y, z, a turn
    // of the clip's own hand about its palm, as the right hand's `gripTurn`.
    handTurn: target.userData?.handTurn ? new THREE.Quaternion().setFromEuler(new THREE.Euler(
      ...target.userData.handTurn.map(v => v * Math.PI / 180), 'XYZ')) : null,
    fingers: fingerTurns(root, target.userData?.fingers),
    weight: 1, error: null,
    // The arm as the clip left it and as this pass left it: a body whose
    // mixer skipped a frame (far bots step every second or fourth) still
    // holds the last pass's arm, and solving over it again would pile turn
    // on turn (as `mg42-hold.js`).
    clip: [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()],
    wrote: null,
  } : null;
  PARTS.set(root, parts);
  return parts;
}

/** Forget `root`'s hold parts, so edited hold-node extras are read again
 *  (the Kit Inspector's `?shots=1` tuning). */
export function forgetHold(root) {
  PARTS.delete(root);
  RIGHT.delete(root);
}

/** Whether `root` holds a PPSh-41 with a hold node. */
export function holdsPpsh(root) {
  return !!(PPSH_HOLD.on && root && partsOf(root));
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _t = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _off = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _inv = new THREE.Quaternion();
const _d = new THREE.Quaternion();
const _hw = new THREE.Quaternion();
const _hc = new THREE.Quaternion();
const arr = v => [v.x, v.y, v.z];

/** A world rotation `q` (xyzw) onto `bone`, whose parent stays put. */
function turnWorld(bone, q) {
  if (!bone.parent) return;
  bone.parent.getWorldQuaternion(_pq);
  _inv.copy(_pq).invert();
  _d.set(q[0], q[1], q[2], q[3]).premultiply(_inv).multiply(_pq);
  bone.quaternion.premultiply(_d);
}

const _ax = new THREE.Vector3();
const _pe = new THREE.Vector3();
const _pp = new THREE.Vector3();

/** Swing a solved arm about its shoulder-to-wrist line, so the elbow goes
 *  toward `pole` (a point in `frame`'s space: a hold node's `elbow`), by
 *  `weight`. The wrist stays put. The two-bone solve keeps the clip's
 *  elbow, which for a gun the clip was not made for leaves the forearm at
 *  an angle no wrist can follow (the PPSh's third-person hands). */
function swingElbow(upper, fore, wrist, frame, pole, weight) {
  if (!pole || weight <= 0) return;
  upper.getWorldPosition(_a);
  fore.getWorldPosition(_pe).sub(_a);
  _ax.copy(wrist).sub(_a).normalize();
  _pp.fromArray(pole);
  frame.localToWorld(_pp).sub(_a);
  _pe.addScaledVector(_ax, -_pe.dot(_ax));
  _pp.addScaledVector(_ax, -_pp.dot(_ax));
  if (_pe.lengthSq() < 1e-8 || _pp.lengthSq() < 1e-8) return;
  const angle = Math.atan2(_c.crossVectors(_pe, _pp).dot(_ax), _pe.dot(_pp)) * weight;
  _q.setFromAxisAngle(_ax, angle);
  turnWorld(upper, [_q.x, _q.y, _q.z, _q.w]);
  upper.updateMatrixWorld(true);
}

/**
 * Once a frame, after the clips have posed `root`. `letGo`: the clip needs
 * the left hand elsewhere (a third-person reload). Returns the wrist's
 * distance from where it was put (m), or null when `root` holds no PPSh-41.
 */
export function holdPpsh(root, { letGo = false, dt = 1 / 60, reloadAt = null } = {}) {
  if (!PPSH_HOLD.on || !root) return null;
  holdRight(root);
  const p = partsOf(root);
  if (!p) return null;
  const step = Math.min(1, Math.max(0, dt));
  p.weight += ((letGo ? 0 : 1) - p.weight) * Math.min(1, step * PPSH_HOLD.ease);
  if (p.wrote && p.upper.quaternion.equals(p.wrote[0]) && p.fore.quaternion.equals(p.wrote[1])) {
    p.upper.quaternion.copy(p.clip[0]);
    p.fore.quaternion.copy(p.clip[1]);
  }
  if (p.wrote?.[2] && p.hand.quaternion.equals(p.wrote[2])) p.hand.quaternion.copy(p.clip[2]);
  p.clip[0].copy(p.upper.quaternion);
  p.clip[1].copy(p.fore.quaternion);
  p.clip[2].copy(p.hand.quaternion);
  p.wrote = null;
  // The cocking reach of a reload clip made for another gun (the M1
  // Carbine's, `reloadReach` on the hold node: the StG 44's left hand
  // pulls a handle on the gun's left, the carbine's is on the right), as a
  // share eased in and out over its span of the clip (s).
  // One reach, or a list of them over the clip (the M3's: the magazine,
  // then the cocking), blended where two overlap.
  const reaches = [].concat(p.target.userData?.reloadReach ?? []);
  const shares = letGo && reloadAt != null ? reaches.map(x => reachShare(x, reloadAt)) : [];
  const total = shares.reduce((a, b) => a + b, 0);
  const r = Math.min(1, total);
  if (p.weight < 1e-3 && r < 1e-3) { p.error = null; return null; }
  p.upper.updateWorldMatrix(true, true);
  p.target.updateWorldMatrix(true, false);
  // The palm, not the wrist: halfway to the fingers' roots.
  p.hand.getWorldPosition(_c);
  _palm.copy(_c);
  if (p.finger) p.finger.getWorldPosition(_palm).add(_c).multiplyScalar(0.5);
  p.upper.getWorldPosition(_a);
  p.fore.getWorldPosition(_b);
  if (r > 0) {
    // The clip's own palm in the gun's frame, moved across onto the handle
    // and held short of the clip's long pull, then back to the world.
    const gun = p.target.parent;
    _b.copy(_palm);
    gun.worldToLocal(_b);
    _t.copy(_b);
    const norm = Math.max(1, total);
    reaches.forEach((reach, i) => {
      if (!shares[i]) return;
      // `hold`: the hold node itself (the M3's: back on the housing after
      // the magazine, where the Thompson's clip cocks its knob).
      if (reach.hold) _off.copy(p.target.position);
      else _off.set(_b.x + (reach.offset?.[0] ?? 0), _b.y + (reach.offset?.[1] ?? 0), _b.z + (reach.offset?.[2] ?? 0));
      if (reach.maxBack != null) _off.z = Math.min(_off.z, reach.maxBack);
      _t.addScaledVector(_off.sub(_b), shares[i] / norm);
    });
    gun.localToWorld(_t);
    // `_b` was borrowed for the palm in the gun's frame: the elbow again.
    p.fore.getWorldPosition(_b);
  } else if (p.target.userData?.holdShift) {
    // A third-person pose's hold (the M1 Carbine's): the clip's own palm,
    // wherever the stance or the gait has it, moved in the gun's frame.
    const shift = p.target.userData.holdShift;
    _t.copy(_palm);
    p.target.parent.worldToLocal(_t);
    _t.x += shift[0] ?? 0;
    _t.y += shift[1] ?? 0;
    _t.z += shift[2] ?? 0;
    p.target.parent.localToWorld(_t);
  } else {
    p.target.getWorldPosition(_t);
    if (PPSH_HOLD.palm.some(v => v)) {
      p.target.parent.getWorldQuaternion(_q);
      _t.add(_off.fromArray(PPSH_HOLD.palm).applyQuaternion(_q));
    }
  }
  // The wrist goes where the palm's offset from it leaves the palm there,
  // eased from the clip's own wrist. With a hand turn of its own (`hand`),
  // the offset as that turn holds it.
  const shifted = !!p.target.userData?.holdShift;
  const turned = (shifted ? p.handTurn : p.turn) && r <= 0;
  _off.copy(_palm).sub(_c);
  if (turned) {
    if (shifted) {
      // The clip's hand turned in the gun's frame: G * turn * G^-1 * hand.
      p.target.parent.getWorldQuaternion(_q);
      p.hand.getWorldQuaternion(_hw).premultiply(_pq.copy(_q).invert()).premultiply(p.handTurn).premultiply(_q);
    } else {
      p.target.parent.getWorldQuaternion(_hw).multiply(p.turn);
    }
    p.hand.getWorldQuaternion(_hc);
    _off.applyQuaternion(_hc.invert()).applyQuaternion(_hw);
    // Eased: the clip's offset at no weight, the turned one at full.
    _off.lerp(_b.copy(_palm).sub(_c), 1 - p.weight);
    p.fore.getWorldPosition(_b);
  }
  _t.sub(_off);
  if (r <= 0) _t.lerpVectors(_c, _t, p.weight);
  const solve = solveTwoBone(arr(_a), arr(_b), arr(_c), arr(_t));
  if (!solve.degenerate) {
    turnWorld(p.fore, solve.bend);
    turnWorld(p.upper, solve.reach);
    p.upper.updateMatrixWorld(true);
    swingElbow(p.upper, p.fore, _t, p.target.parent, p.target.userData?.elbow, r > 0 ? 0 : p.weight);
    p.wrote = [p.upper.quaternion.clone(), p.fore.quaternion.clone(), null];
  }
  if (turned) {
    p.hand.getWorldQuaternion(_hc).slerp(_hw, p.weight);
    p.hand.parent.getWorldQuaternion(_pq);
    p.hand.quaternion.copy(_pq.invert().multiply(_hc));
    if (p.wrote) p.wrote[2] = p.hand.quaternion.clone();
  }
  // The fingers' own turns: with `hand`, or on the clip's hand (`holdShift`).
  if ((turned || shifted) && r <= 0) {
    for (const [bone, q] of p.fingers) bone.quaternion.slerp(q, p.weight);
    p.hand.updateMatrixWorld(true);
  }
  p.hand.getWorldPosition(_c);
  p.error = _c.distanceTo(_t);
  return p.error;
}

// --- The right hand (the M1 Carbine's third-person poses) -----------------
//
// The gun hangs from the right hand (`<gun>_grip` under `Bip01 R Hand`), so
// the right hand is not moved onto the gun: the hand is moved and the gun put
// back. A `ppshHold: 'rightHand'` node on the gun carries the move, in the
// gun's frame: `gripTurn` (degrees about x, y, z, about the palm) and
// `gripShift` (m), and `index` (radians, a turn of `Bip01 R Finger1` in its
// own frame). Each frame the clip's gun is kept where the clip put it, the
// hand is set where the move takes it on that gun, the arm bent to reach it
// with the same two-bone solver, and the grip node rewritten so the gun hangs
// from the moved hand exactly where it was. The StG 44's hand closes on a
// pistol grip under the receiver; the carbine's is a slanted wrist behind its
// trigger guard (features/m1-carbine). `carry` moves the gun itself first.

const RIGHT = new WeakMap();
function rightOf(root) {
  if (RIGHT.has(root)) return RIGHT.get(root);
  let target = null, upper = null, fore = null, hand = null, finger = null, index = null;
  root.traverse(o => {
    if (o.userData?.ppshHold === 'rightHand') target = o;
    const n = o.name;
    if (n === 'Bip01_R_UpperArm' || n === 'Bip01 R UpperArm') upper = o;
    else if (n === 'Bip01_R_Forearm' || n === 'Bip01 R Forearm') fore = o;
    else if (n === 'Bip01_R_Hand' || n === 'Bip01 R Hand') hand = o;
    else if (n === 'Bip01_R_Finger2' || n === 'Bip01 R Finger2') finger = o;
    else if (n === 'Bip01_R_Finger1' || n === 'Bip01 R Finger1') index = o;
  });
  // The node the gun hangs from: the gun's ancestor whose parent is the hand.
  let grip = target?.parent ?? null;
  while (grip && grip.parent && grip.parent !== hand) grip = grip.parent;
  const ok = target && upper && fore && hand && finger && grip?.parent === hand;
  const d = target?.userData ?? {};
  const turn = (d.gripTurn ?? [0, 0, 0]).map(v => v * Math.PI / 180);
  const parts = ok ? {
    target, upper, fore, hand, finger, index, grip,
    gun: target.parent,
    shift: new THREE.Vector3().fromArray(d.gripShift ?? [0, 0, 0]),
    turn: new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(turn[0], turn[1], turn[2], 'XYZ')),
    // `carry`: `{ shift: [x, y, z] m, turn: [x, y, z] deg }`, the gun itself
    // moved in its own frame about the right palm, the hand going with it
    // (the M2 flamethrower carried at the hip, not at the shoulder).
    carry: d.carry ? new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(
      ...(d.carry.turn ?? [0, 0, 0]).map(v => v * Math.PI / 180), 'XYZ')).setPosition(...(d.carry.shift ?? [0, 0, 0])) : null,
    // `hand` (xyzw, the gun's frame): the hand's own turn there, the palm
    // kept where `gripShift` puts it (the Panzerfaust's: a rifleman's wrist
    // grip on its tube, not the bazooka's pistol grip).
    handQ: d.hand ? new THREE.Quaternion().fromArray(d.hand) : null,
    lift: index && d.index ? new THREE.Quaternion().setFromEuler(new THREE.Euler(d.index[0], d.index[1], d.index[2], 'XYZ')) : null,
    // `fingers`: the other fingers' own turns, closed on a slim grip (the
    // M3's, from the MP40's clips).
    fingers: ok ? fingerTurns(root, d.fingers) : [],
    // The bones and the grip as the clip left them and as this pass left
    // them (a body whose mixer skipped a frame still holds the last pass's).
    clip: null, wrote: null,
  } : null;
  RIGHT.set(root, parts);
  return parts;
}

const _G = new THREE.Matrix4();
const _Gi = new THREE.Matrix4();
const _H = new THREE.Matrix4();
const _D = new THREE.Matrix4();
const _M = new THREE.Matrix4();
const _C = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _hq = new THREE.Quaternion();
const _K = new THREE.Matrix4();

function rightState(r) {
  return [r.upper.quaternion, r.fore.quaternion, r.hand.quaternion, r.index?.quaternion ?? null,
    r.grip.quaternion, r.grip.position];
}
/** Put back what the right-hand pass wrote, each part still holding it:
 *  the mixer rewrites the bones it animates, never the grip node. */
function restoreRight(r) {
  if (r.clip && r.wrote) {
    rightState(r).forEach((v, i) => { if (v && v.equals(r.wrote[i])) v.copy(r.clip[i]); });
  }
  r.wrote = null;
}

function holdRight(root) {
  const r = rightOf(root);
  if (!r) return;
  restoreRight(r);
  r.clip = rightState(r).map(v => v?.clone() ?? null);
  r.upper.updateWorldMatrix(true, true);
  r.gun.updateWorldMatrix(true, false);
  _G.copy(r.gun.matrixWorld);
  _Gi.copy(_G).invert();
  // The chain from the grip node down to the gun, which stays as it is.
  _C.copy(r.grip.matrixWorld).invert().multiply(_G);
  // The hand in the gun's frame, and the palm (halfway to the fingers'
  // roots) the turn is made about.
  _H.multiplyMatrices(_Gi, r.hand.matrixWorld);
  r.hand.getWorldPosition(_c);
  r.finger.getWorldPosition(_palm).add(_c).multiplyScalar(0.5).applyMatrix4(_Gi);
  if (r.carry) {
    _G.multiply(_M.makeTranslation(_palm.x, _palm.y, _palm.z).multiply(r.carry)
      .multiply(_K.makeTranslation(-_palm.x, -_palm.y, -_palm.z)));
  }
  _D.makeTranslation(_palm.x + r.shift.x, _palm.y + r.shift.y, _palm.z + r.shift.z)
    .multiply(r.turn).multiply(_M.makeTranslation(-_palm.x, -_palm.y, -_palm.z));
  _M.multiplyMatrices(_G, _D).multiply(_H);
  _M.decompose(_t, _hq, _s);
  if (r.handQ) {
    // The palm where the move put it; the wrist round it at the hand's turn.
    _palm.copy(r.finger.position).multiplyScalar(0.5).multiply(_s);
    _off.copy(_palm).applyQuaternion(_hq).add(_t);
    _G.decompose(_b, _q, _c);
    _hq.copy(_q).multiply(_pq.setFromRotationMatrix(r.turn)).multiply(r.handQ);
    _t.copy(_off).sub(_palm.applyQuaternion(_hq));
    r.hand.getWorldPosition(_c);
  }
  r.upper.getWorldPosition(_a);
  r.fore.getWorldPosition(_b);
  const solve = solveTwoBone(arr(_a), arr(_b), arr(_c), arr(_t));
  if (!solve.degenerate) {
    turnWorld(r.fore, solve.bend);
    turnWorld(r.upper, solve.reach);
  }
  r.upper.updateMatrixWorld(true);
  if (!solve.degenerate) swingElbow(r.upper, r.fore, _t, r.gun, r.target.userData?.elbow, 1);
  r.hand.parent.getWorldQuaternion(_pq);
  r.hand.quaternion.copy(_pq.invert().multiply(_hq));
  r.hand.updateMatrixWorld(true);
  // The grip, so the gun hangs from the moved hand where the clip had it.
  _M.copy(r.hand.matrixWorld).invert().multiply(_G).multiply(_C.invert());
  _M.decompose(r.grip.position, r.grip.quaternion, _s);
  for (const [bone, q] of r.fingers) bone.quaternion.copy(q);
  if (r.lift) r.index.quaternion.multiply(r.lift);
  r.hand.updateMatrixWorld(true);
  r.wrote = rightState(r).map(v => v?.clone() ?? null);
}

/** A body the pass skips this frame (a bot past its range): its right hand
 *  and grip as the clip has them, so the gun does not hang off a hand the
 *  clip has moved back. */
export function releasePpsh(root) {
  const r = root ? RIGHT.get(root) : null;
  if (r) restoreRight(r);
  // The left arm too, where this pass's turns still stand (the hand tuner
  // rebuilds the hold from the clip with this).
  const p = root ? PARTS.get(root) : null;
  if (p?.wrote && p.upper.quaternion.equals(p.wrote[0]) && p.fore.quaternion.equals(p.wrote[1])) {
    p.upper.quaternion.copy(p.clip[0]);
    p.fore.quaternion.copy(p.clip[1]);
    if (p.wrote[2] && p.hand.quaternion.equals(p.wrote[2])) p.hand.quaternion.copy(p.clip[2]);
    p.wrote = null;
  }
}

/** The cocking reach's share at `t` s into the reload: 0 outside
 *  `[from, to]`, eased up and down over `ramp` s at each end. */
function reachShare(reach, t) {
  const { from = 0, to = 0, ramp = 0.15 } = reach;
  if (t <= from || t >= to) return 0;
  const k = Math.min(1, (t - from) / ramp, (to - t) / ramp);
  return k * k * (3 - 2 * k);
}

/** The pass's state on `root`, for the test hooks. */
export function ppshHoldState(root) {
  const p = root ? PARTS.get(root) : null;
  return p ? { weight: +p.weight.toFixed(3), error: p.error == null ? null : +p.error.toFixed(4) } : null;
}
