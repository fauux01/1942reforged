// Local mod (the owner, 2026-11-26; features/mg42-lmg): how a soldier holds the
// carried MG 42 (`MG42LMG`, `graft_mg42.py`). The gun hangs in the right hand
// where the Bren's rig held the Bren, its pistol grip on the Bren's; the Bren's
// clips put the left hand on the Bren's butt, which the MG 42 does not have
// there. So, after the clips have posed the arm:
//
//  - the left hand goes onto the folded left leg of the bipod (the owner: "I've
//    seen another game solve it with holding the left hand on one of the
//    tripod arms"): the node `MG42LMG left hand` the build hung on that leg,
//    reached with the seat IK's two-bone solver (`seat-ik.js`). The palm, not
//    the wrist, lands on it. During a reload or a raise the hand follows the
//    clip, eased out and back in;
//  - the bipod's legs are folded back along the barrel, and spread under it
//    while the soldier lies prone;
//  - the reload changes the drum (the owner's second model cut it out of the
//    body, `MG42LMGDrum`; the owner: "it is pulled out from the side, right to
//    left, as it sits on the left side of the gun"): the left hand goes from
//    the leg to the drum's outer face, pulls it off sideways, lowers it to
//    the belt and out of the first-person view, comes back up with a full
//    one, pushes it home and returns to the leg (`DRUM_KEYS`). The drum's
//    path is in the gun's frame, so it rides with whatever moves the gun. In
//    first person the arms hold still through the reload (`graft_mg42.py`
//    holds the Bren's reload clip on its first frame) and this pass turns
//    the gun, arms and all, so its drum side faces the eye (`tilt`); in
//    third person the body's own reload clip moves the gun.
//
// The same pass serves the first-person rig (`arms-rig.js`) and the third-
// person body (`bot-visuals.js`, the chase view): both are three.js scenes
// holding the gun and a Biped arm. `?mg42hold=0` turns it off;
// `?mg42tune=1` puts a tuner on the page for the hand's offset on the leg.

import * as THREE from './vendor/three.module.js';
import { solveTwoBone } from './seat-ik.js';

const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();

export const MG42_HOLD = {
  on: params.get('mg42hold') !== '0',
  weapon: 'MG42LMG',
  /** Where the palm sits from the leg's hand node, in the leg's frame (m). */
  palm: [0, 0, 0],
  /** How fast the hand lets go and takes hold again (per s). */
  ease: 8,
  /** How fast the legs fold and spread (per s). */
  legEase: 6,
  /** How fast the hand's place on the leg follows the clip's hand (per s):
   *  slowly, so the hand does not slide about on the leg. */
  slideEase: 1.5,
  /** A third-person body further than this from the camera keeps its clip's
   *  arm (the seat IK's range, play-fixes section 6). */
  range: 50,
  /** The palm on the drum: out from the drum's centre along its side (m),
   *  in the gun's frame, signed to the side the drum hangs on. */
  drumGrab: [0.062, 0, 0],
  /** First person, at the height of the drum change (rad): the gun rolled
   *  about its barrel (positive: the drum side up; negative, the owner's
   *  choice, "tilt the weapon downwards towards the left hand": the drum side
   *  down to the hand coming up from below), turned about its own up (the
   *  muzzle away from the drum side) and its muzzle raised; and the whole
   *  moved (m, the gun's frame: out to the drum side, up, back). */
  tilt: { roll: -0.3, yaw: 0.05, pitch: 0.06, shift: [0.06, 0.06, 0.0],
    // While the hand goes down for a drum (`DRUM_KEYS`' lean): the gun
    // dips its muzzle, rolls further to the hand and sinks towards the
    // body, the weight on the right arm alone (the owner: "the gun is
    // completely stationary in between reload animations, he should be
    // moving his gun more when he's reaching for a new magazine").
    leanRoll: -0.2, leanPitch: -0.16, leanYaw: 0.06, leanShift: [0.0, -0.05, 0.05],
    // A slow sway over the lean, out of step on the two axes (rad, Hz).
    sway: [0.035, 0.025], swayHz: [0.9, 1.4],
    // The drum seating: the gun knocked muzzle-up and back (rad, m).
    seatAt: 0.745, seatKick: 0.06, seatBack: 0.012, seatWidth: 0.018,
    // The reload's length for the sway's clock (s).
    span: 4.3 },
  /** The left hand on the drum: its fingers along this direction in the
   *  gun's frame (forward and a little up, across the drum's face), its palm
   *  on the face; `palmAxis` is the hand bone's own axis the palm faces
   *  along (the Biped's bones run along their x, to the fingers): 'y' or
   *  '-y', or 'auto', whichever of the two is nearer the clip's own hand
   *  (the hand that comes up from under a gun tipped towards it and the one
   *  that reaches across a level one land the two ways round). `follow`
   *  is how much the fingers keep to the forearm's own line instead (laid
   *  on the drum's face), so the wrist bends and twists least; `maxTwist`
   *  caps the hand's turn about its own bone from the clip's (rad), past
   *  which the skinned wrist thins (the owner: "the wrist when reloading is
   *  very slim because of the twist"). `foreTwist` is the share of the
   *  turn about the arm's line the forearm takes (rolled about its own
   *  length, which leaves the hand where it is), so the wrist takes only
   *  the rest: the forearm is where a real arm turns the hand over. The palm
   *  is the bone's +y in both views (the owner, twice: "he's still
   *  reloading with his hand backwards"); 'auto' picked the nearer of +y
   *  and -y to the clip's hand, which is the back of the hand on the drum
   *  when the clip's hand lies palm down. */
  drumHand: { fingers: [0, 0.35, -1], palmAxis: 'y', follow: 0.8, maxTwist: 0.6, foreTwist: 0.65 },
  /** A jump in the clip's own left hand bigger than `popAngle` (rad) in one
   *  frame (a clip handing over to another without a blend: the held reload
   *  pose to the aim clip) is crossfaded from the arm's last pose over
   *  `fade` s instead of shown. */
  popAngle: 0.06,
  fade: 0.25,
  /** A share of the drum change (0..1) to hold every MG 42 at, for a look
   *  (`__mg42Scrub`); null plays the real one. */
  scrub: null,
};

/**
 * The drum change, over the reload's share of its time `u` (0..1): at each
 * key `[u, out, down, back, onDrum]`, the drum's offset from its seat in the
 * gun's frame (out: away from the receiver, on the side it hangs; down: under
 * the gun; back: towards the stock) and how far the left hand has gone from
 * its own place (the leg, or prone the clip's) to the drum. Between keys a
 * monotone cubic (Fritsch-Carlson) per channel: the motion flows through a
 * key without stopping where the path goes on the same way, comes to rest
 * only on a hold or a turn, and never overshoots a key. INVENTION: the shape
 * is ours, not the game's (BF1942 has no carried MG 42). The owner asked for
 * it quicker, with a longer wait while the hand is out of view and the hand
 * going out of the frame downwards.
 */
export const DRUM_KEYS = [
  // u     out   down  back  onDrum lean
  [0.00, 0,    0,    0,    0,   0],
  [0.08, 0,    0,    0,    1,   0.15],   // the hand on the drum
  [0.17, 0.12, 0.02, 0,    1,   0.45],   // pulled off the side
  [0.30, 0.16, 0.50, 0.26, 1,   1],      // down and back to the belt, out of view
  [0.56, 0.16, 0.50, 0.26, 1,   1],      // the swap, out of view
  [0.68, 0.12, 0.03, 0,    1,   0.4],    // up to the side of the gun
  [0.76, 0,    0,    0,    1,   0.1],    // pushed home
  [0.80, 0,    0,    0,    1,   0.05],
  [0.90, 0,    0,    0,    0,   0],      // back to the leg
  [1.00, 0,    0,    0,    0,   0],
];

/** Each channel's slope at each key (Fritsch-Carlson), for `drumAt`;
 *  recomputed when the keys change (`__mg42Tune`). */
let _slopes = null, _slopesOf = null;
function slopes() {
  const k = DRUM_KEYS;
  const sig = JSON.stringify(k);
  if (_slopes && _slopesOf === sig) return _slopes;
  const n = k.length;
  _slopes = [];
  for (let j = 1; j < k[0].length; j++) {
    const d = [], m = new Array(n).fill(0);
    for (let i = 0; i < n - 1; i++) {
      const h = k[i + 1][0] - k[i][0];
      d.push(h > 0 ? (k[i + 1][j] - k[i][j]) / h : 0);
    }
    for (let i = 1; i < n - 1; i++) {
      // A turn or a hold: rest here. Otherwise the harmonic mean of the two
      // sides' slopes, weighted by the spans, which keeps it monotone.
      if (d[i - 1] * d[i] <= 0) continue;
      const h0 = k[i][0] - k[i - 1][0], h1 = k[i + 1][0] - k[i][0];
      const w0 = 2 * h1 + h0, w1 = h1 + 2 * h0;
      m[i] = (w0 + w1) / (w0 / d[i - 1] + w1 / d[i]);
    }
    _slopes.push(m);
  }
  _slopesOf = sig;
  return _slopes;
}

/** The drum's offset, the hand's share and the gun's lean at `u` (into
 *  `out`, a 5-array). */
export function drumAt(u, out = [0, 0, 0, 0, 0]) {
  const k = DRUM_KEYS;
  const m = slopes();
  let i = 0;
  while (i < k.length - 2 && u > k[i + 1][0]) i++;
  const a = k[i], b = k[i + 1];
  const h = b[0] - a[0];
  const t = h > 0 ? Math.min(1, Math.max(0, (u - a[0]) / h)) : 1;
  const t2 = t * t, t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
  for (let j = 0; j < m.length; j++) {
    out[j] = h00 * a[j + 1] + h10 * h * m[j][i] + h01 * b[j + 1] + h11 * h * m[j][i + 1];
  }
  return out;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _t = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _pq = new THREE.Quaternion();
const _inv = new THREE.Quaternion();
const _d = new THREE.Quaternion();
const _lq = new THREE.Quaternion();
const _seg0 = new THREE.Vector3();
const _seg1 = new THREE.Vector3();
const _off = new THREE.Vector3();
const _ab = new THREE.Vector3();
const _grab = new THREE.Vector3();
const _home = new THREE.Vector3();
const _drumAt = [0, 0, 0, 0, 0];
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _ax = new THREE.Vector3();
const _piv = new THREE.Vector3();
const _gq = new THREE.Quaternion();
const _hq = new THREE.Quaternion();
const _bx = new THREE.Vector3();
const _by = new THREE.Vector3();
const _bz = new THREE.Vector3();
const _palmLocal = new THREE.Vector3();
const _mb = new THREE.Matrix4();

const _altq = new THREE.Quaternion();
const _nearq = new THREE.Quaternion();
let _lastPalm = null;
/** A hand rotation with its x along `f` and its y along `sign * n`. */
function basisQuat(f, n, sign, out) {
  const y = _by.copy(n).multiplyScalar(sign);
  const z = _bz.crossVectors(f, y);
  _mb.makeBasis(f, y, z);
  const r = out.setFromRotationMatrix(_mb);
  _bz.copy(n);
  return r;
}

/** The hand's world rotation on the drum, into `out`: its fingers along
 *  `drumHand.fingers`, its palm towards the gun, in the gun's frame `gq`. */
function drumHandQuat(side, gq, out, along = null, near = null, prev = null) {
  const h = MG42_HOLD.drumHand;
  const n = _bz.set(-side, 0, 0).applyQuaternion(gq);              // the palm's way
  const f = _bx.set(h.fingers[0] * side, h.fingers[1], h.fingers[2]).applyQuaternion(gq).normalize();
  // The forearm's line (elbow to wrist), as far as `follow` says.
  if (along && along.lengthSq() > 1e-10) f.lerp(_ab.copy(along).normalize(), h.follow ?? 0);
  f.addScaledVector(n, -f.dot(n));
  if (f.lengthSq() < 1e-8) f.set(h.fingers[0] * side, h.fingers[1], h.fingers[2]).applyQuaternion(gq);
  f.normalize();
  let axis = h.palmAxis || 'auto';
  if (axis === 'auto') {
    // Both ways round; the one the clip's hand turns least to reach.
    const nn = _bz.clone();
    basisQuat(f, nn, 1, out);
    const a1 = near ? near.angleTo(out) : 0;
    basisQuat(f, nn, -1, _altq);
    const a2 = near ? near.angleTo(_altq) : Infinity;
    // The way it took last frame holds unless the other is clearly nearer,
    // so the hand never flips over between two near-equal frames.
    let pick = a2 < a1 ? '-y' : 'y';
    if (prev && prev !== pick && Math.abs(a1 - a2) < 0.5) pick = prev;
    if (pick === '-y') out.copy(_altq);
    _lastPalm = pick;
    return out;
  }
  _lastPalm = axis;
  const sign = axis.startsWith('-') ? -1 : 1;
  if (axis.endsWith('y')) {
    _by.copy(n).multiplyScalar(sign);
    _bz.crossVectors(f, _by);
  } else {
    _bz.copy(n).multiplyScalar(sign);
    _by.crossVectors(_bz, f);
  }
  _mb.makeBasis(f, _by, _bz);
  return out.setFromRotationMatrix(_mb);
}

/** The leg's length along its pivot's y (the owner's leg mesh, 0..0.427). */
const LEG_LENGTH = 0.427;

/** The share along segment a-b of the point nearest `p`. */
function nearestShare(a, b, p) {
  _ab.subVectors(b, a);
  const len2 = _ab.lengthSq();
  return len2 > 1e-12 ? Math.min(1, Math.max(0, _off.subVectors(p, a).dot(_ab) / len2)) : 0;
}

/** The parts of one scene the pass needs, found once and kept beside it (not
 *  in its `userData`, which a clone copies as JSON). */
const PARTS = new WeakMap();
function partsOf(root) {
  if (PARTS.has(root)) return PARTS.get(root);
  let target = null, upper = null, fore = null, hand = null, finger = null, drum = null, spine = null;
  const legs = [];
  root.traverse(o => {
    if (o.userData?.mg42Hold === 'leftHand') target = o;
    if (o.userData?.mg42Drum) drum = o;
    if (o.userData?.mg42Leg) legs.push(o);
    // GLTFLoader turns the Biped's spaces into underscores.
    const n = o.name;
    if (n === 'Bip01_L_UpperArm' || n === 'Bip01 L UpperArm') upper = o;
    else if (n === 'Bip01_L_Forearm' || n === 'Bip01 L Forearm') fore = o;
    else if (n === 'Bip01_L_Hand' || n === 'Bip01 L Hand') hand = o;
    else if (n === 'Bip01_L_Finger2' || n === 'Bip01 L Finger2') finger = o;
    else if (n === 'Bip01_Spine3' || n === 'Bip01 Spine3') spine = o;
  });
  const leftLeg = legs.find(l => l.userData.mg42Leg === 'left') ?? null;
  const parts = target && upper && fore && hand ? {
    target, upper, fore, hand, finger, leftLeg, spine,
    spineClip: new THREE.Quaternion(), spineClipAt: new THREE.Vector3(), spineWrote: null,
    drum: drum ? { node: drum, home: drum.position.clone(), side: Math.sign(drum.position.x) || -1 } : null,
    legs: legs.map(leg => ({
      node: leg,
      folded: leg.quaternion.clone(),
      spread: Array.isArray(leg.userData.spread)
        ? new THREE.Quaternion().fromArray(leg.userData.spread) : leg.quaternion.clone(),
      share: 0,
    })),
    weight: 1,
    error: null,
    // The arm as the clip left it and as this pass left it: a body whose
    // mixer skipped a frame (far bots step every second or fourth) still
    // holds the last pass's arm, and solving over it again would pile turn
    // on turn.
    clip: [new THREE.Quaternion(), new THREE.Quaternion()],
    wrote: null,
  } : null;
  PARTS.set(root, parts);
  return parts;
}

/** Turns the upper body about the gun so the drum side comes up to the eye,
 *  by `share` of `MG42_HOLD.tilt` (the spine above both arms, so the hands
 *  stay on the gun). */
function tiltGun(p, share, lean = 0, u = 0) {
  const gun = p.drum.node.parent;
  p.spine.updateWorldMatrix(true, false);
  gun.updateWorldMatrix(true, false);
  gun.getWorldQuaternion(_gq);
  gun.getWorldPosition(_piv);
  const t = MG42_HOLD.tilt;
  // The lean's sway, on the reload's own clock; the seat's knock.
  const time = u * (t.span ?? 4.3);
  const swayR = lean * (t.sway?.[0] ?? 0) * Math.sin(2 * Math.PI * (t.swayHz?.[0] ?? 1) * time);
  const swayP = lean * (t.sway?.[1] ?? 0) * Math.sin(2 * Math.PI * (t.swayHz?.[1] ?? 1) * time + 1.3);
  const seat = t.seatKick ? Math.exp(-(((u - t.seatAt) / t.seatWidth) ** 2)) : 0;
  const roll = t.roll * share + (t.leanRoll ?? 0) * lean + swayR;
  const yaw = (t.yaw ?? 0) * share + (t.leanYaw ?? 0) * lean;
  const pitch = t.pitch * share + (t.leanPitch ?? 0) * lean + swayP + (t.seatKick ?? 0) * seat;
  // Roll about the barrel (the gun's z): the drum's side (its x sign) up.
  _q.setFromAxisAngle(_ax.set(0, 0, 1).applyQuaternion(_gq), p.drum.side * roll);
  // Turned about the gun's up: the muzzle (-z) away from the drum's side.
  _q2.setFromAxisAngle(_ax.set(0, 1, 0).applyQuaternion(_gq), p.drum.side * yaw);
  _q.multiply(_q2);
  // The muzzle (-z) up: about the gun's x.
  _q2.setFromAxisAngle(_ax.set(1, 0, 0).applyQuaternion(_gq), pitch);
  _q.multiply(_q2);
  _m.makeTranslation(_piv.x, _piv.y, _piv.z)
    .multiply(_m2.makeRotationFromQuaternion(_q))
    .multiply(_m2.makeTranslation(-_piv.x, -_piv.y, -_piv.z));
  const ls = t.leanShift ?? [0, 0, 0];
  _ax.set(p.drum.side * (t.shift[0] * share + ls[0] * lean),
    t.shift[1] * share + ls[1] * lean,
    t.shift[2] * share + ls[2] * lean + (t.seatBack ?? 0) * seat).applyQuaternion(_gq);
  _m2.makeTranslation(_ax.x, _ax.y, _ax.z);
  _m.premultiply(_m2).multiply(p.spine.matrixWorld);
  _m.premultiply(_m2.copy(p.spine.parent.matrixWorld).invert());
  _m.decompose(p.spine.position, p.spine.quaternion, _ax);
  p.spine.updateWorldMatrix(false, true);
  p.spineWrote = [p.spine.quaternion.clone(), p.spine.position.clone()];
}

/** `q` (a bone's local turn) kept within `max` rad of turn about the bone's
 *  own axis (x) from `from`: the swing is kept whole, the twist capped. */
const _tw = new THREE.Quaternion();
const _sw = new THREE.Quaternion();
/** The turn about x (rad) taking local `from` to `q`. */
function twistAngle(from, q) {
  const rel = _sw.copy(from).invert().multiply(q);
  let ang = 2 * Math.atan2(rel.x, rel.w);
  if (ang > Math.PI) ang -= 2 * Math.PI;
  if (ang < -Math.PI) ang += 2 * Math.PI;
  return ang;
}

function capTwist(from, q, max) {
  const rel = _sw.copy(from).invert().multiply(q);
  // Swing-twist: the twist is the part of `rel` about x.
  _tw.set(rel.x, 0, 0, rel.w);
  const len = Math.hypot(_tw.x, _tw.w);
  if (len < 1e-9) return q;
  _tw.x /= len; _tw.w /= len;
  let ang = 2 * Math.atan2(_tw.x, _tw.w);
  if (ang > Math.PI) ang -= 2 * Math.PI;
  if (ang < -Math.PI) ang += 2 * Math.PI;
  if (Math.abs(ang) <= max) return q;
  const swing = rel.multiply(_tw.clone().invert());
  const capped = Math.sign(ang) * max;
  _tw.set(Math.sin(capped / 2), 0, 0, Math.cos(capped / 2));
  return q.copy(from).multiply(swing.multiply(_tw));
}

/** The arm as this pass leaves it, for a crossfade from it. */
function keepLast(p) {
  p.last ??= [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
  p.fadeFrom ??= [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
  p.last[0].copy(p.upper.quaternion);
  p.last[1].copy(p.fore.quaternion);
  p.last[2].copy(p.hand.quaternion);
}

/** A body the pass skips (a far bot) keeps its drum on its seat. */
export function restMg42Drum(root) {
  const p = root ? PARTS.get(root) : null;
  if (p?.drum && !p.drum.node.position.equals(p.drum.home)) p.drum.node.position.copy(p.drum.home);
}

/** Whether `root` holds the MG 42 at all. */
export function holdsMg42(root) {
  return !!(MG42_HOLD.on && root && partsOf(root));
}

/** A world rotation `q` (xyzw) onto `bone`, whose parent stays put. */
function turnWorld(bone, q) {
  if (!bone.parent) return;
  bone.parent.getWorldQuaternion(_pq);
  _inv.copy(_pq).invert();
  _d.set(q[0], q[1], q[2], q[3]).premultiply(_inv).multiply(_pq);
  bone.quaternion.premultiply(_d);
}

const arr = v => [v.x, v.y, v.z];

/**
 * Once a frame, after the scene's clips have posed it. `prone`: the soldier
 * lies (the legs spread); `letGo`: a clip that needs the left hand elsewhere
 * (a reload, a raise) is playing. Returns the palm's distance from its place
 * on the leg after the pass (m), or null when the scene holds no MG 42.
 */
export function holdMg42(root, { prone = false, letGo = false, dt = 1 / 60, reload = null, tilt = false, clip = null } = {}) {
  if (!MG42_HOLD.on || !root) return null;
  const p = partsOf(root);
  if (!p) return null;
  const step = Math.min(1, Math.max(0, dt));
  // The legs first: the hand's place rides on the left one.
  for (const leg of p.legs) {
    const want = prone ? 1 : 0;
    leg.share += (want - leg.share) * Math.min(1, step * MG42_HOLD.legEase);
    leg.node.quaternion.copy(leg.folded).slerp(leg.spread, leg.share);
  }
  p.weight += ((letGo ? 0 : 1) - p.weight) * Math.min(1, step * MG42_HOLD.ease);
  if (p.wrote && p.upper.quaternion.equals(p.wrote[0]) && p.fore.quaternion.equals(p.wrote[1])) {
    p.upper.quaternion.copy(p.clip[0]);
    p.fore.quaternion.copy(p.clip[1]);
  }
  p.clip[0].copy(p.upper.quaternion);
  p.clip[1].copy(p.fore.quaternion);
  p.wrote = null;
  // A clip handed over to another that jumped the hand this frame: fade the
  // arm over from its last. Only at a change of clip (`clip`, the caller's
  // name for what the arms play): within one clip the hand's own motion is
  // the motion, and fading it held the left hand still while the fire clip
  // shook the gun (the owner: "the hands don't move with the mg42 when it
  // fires").
  const handedOver = clip != null && p.lastClip != null && clip !== p.lastClip;
  p.lastClip = clip;
  if (handedOver && p.clipHand && p.last && p.hand.quaternion.angleTo(p.clipHand) > MG42_HOLD.popAngle) {
    p.fade = MG42_HOLD.fade;
    for (let i = 0; i < 3; i++) p.fadeFrom[i].copy(p.last[i]);
  }
  (p.clipHand ??= new THREE.Quaternion()).copy(p.hand.quaternion);
  if (MG42_HOLD.scrub != null) reload = MG42_HOLD.scrub;
  const d = p.drum;
  const changing = d && reload != null && reload >= 0 && reload < 1;
  const at = changing ? drumAt(reload, _drumAt) : null;
  const onDrum = at ? at[3] : 0;
  // First person: the gun, arms and all, turned to show its drum side.
  if (p.spine) {
    // Each half the clip did not write this frame is still the last turn's.
    if (p.spineWrote) {
      if (p.spine.quaternion.equals(p.spineWrote[0])) p.spine.quaternion.copy(p.spineClip);
      if (p.spine.position.equals(p.spineWrote[1])) p.spine.position.copy(p.spineClipAt);
    }
    p.spineClip.copy(p.spine.quaternion);
    p.spineClipAt.copy(p.spine.position);
    p.spineWrote = null;
    if (tilt && onDrum > 1e-3 && d) tiltGun(p, onDrum, at[4] ?? 0, reload);
  }
  // Only what this pass reads and turns: the legs (with the gun above them)
  // and the left arm (with the spine above it), not the whole body, for a
  // street of assault bots.
  for (const leg of p.legs) leg.node.updateWorldMatrix(true, true);
  p.upper.updateWorldMatrix(true, true);
  // The drum change: where the drum is, and how far the hand has gone to it.
  if (d) {
    d.node.position.copy(d.home);
    if (at) d.node.position.add(_off.set(d.side * at[0], -at[1], at[2]));
    d.node.updateWorldMatrix(true, false);
  }
  // Prone, the legs stand on the ground: the hand goes back to the clip's
  // own place on the gun, as it would on the Bren.
  const w = prone ? 0 : p.weight;
  p.reload = at ? +reload.toFixed(3) : null;
  if (w < 1e-3 && onDrum < 1e-3) { p.error = null; keepLast(p); return null; }

  // The palm, not the wrist: halfway to the fingers' roots.
  p.hand.getWorldPosition(_c);
  _palm.copy(_c);
  if (p.finger) p.finger.getWorldPosition(_palm).add(_c).multiplyScalar(0.5);
  p.upper.getWorldPosition(_a);
  p.fore.getWorldPosition(_b);
  if (p.leftLeg) {
    // The place on the leg: of its length (pivot to foot), the point nearest
    // the clip's own palm, so each clip's hand moves least; where that is
    // beyond the arm (the third-person body carries the gun low at the hip),
    // the nearest the shoulder can reach.
    p.leftLeg.updateWorldMatrix(true, false);
    _seg0.set(0, 0, 0).applyMatrix4(p.leftLeg.matrixWorld);
    _seg1.set(0, LEG_LENGTH, 0).applyMatrix4(p.leftLeg.matrixWorld);
    const reach = (_b.distanceTo(_a) + _c.distanceTo(_b)) * 0.97;
    // Through a reload the place on the leg stays where it was before it:
    // the held reload clip's hand is not the aim clip's, and following it
    // would jump the hand along the leg as the reload begins and ends.
    // Outside one it eases after the clip's hand (`legEase`), so a change
    // of clip slides the hand along the leg instead of jumping it.
    // Firing, it stays put too: the fire clip shakes its own left hand, and
    // following it slid the hand up and down the leg with every round.
    const firing = clip != null && /fire/i.test(clip);
    if (!((at || firing) && p.legShare != null)) {
      let share = nearestShare(_seg0, _seg1, _palm);
      _t.lerpVectors(_seg0, _seg1, share);
      if (_t.distanceTo(_a) > reach) share = nearestShare(_seg0, _seg1, _a);
      p.legShare = p.legShare == null ? share
        : p.legShare + (share - p.legShare) * Math.min(1, step * MG42_HOLD.slideEase);
    }
    _t.lerpVectors(_seg0, _seg1, p.legShare);
    _t.add(_off.set(MG42_HOLD.palm[0], MG42_HOLD.palm[1], MG42_HOLD.palm[2])
      .applyQuaternion(p.leftLeg.getWorldQuaternion(_lq)));
  } else {
    p.target.updateWorldMatrix(true, false);
    _t.set(MG42_HOLD.palm[0], MG42_HOLD.palm[1], MG42_HOLD.palm[2]).applyMatrix4(p.target.matrixWorld);
  }
  // The wrist goes where the palm's offset from it leaves the palm there.
  _t.sub(_off.copy(_palm).sub(_c));
  // Eased between the clip's own wrist and the place on the leg.
  _t.lerpVectors(_c, _t, w);
  if (onDrum > 0) {
    // The palm on the drum's outer face, in the gun's frame, with the hand
    // turned as it will be on the drum (`drumHandQuat`).
    const g = MG42_HOLD.drumGrab;
    d.node.localToWorld(_grab.set(d.side * g[0], g[1], g[2]));
    p.hand.getWorldQuaternion(_hq);
    _palmLocal.copy(_palm).sub(_c).applyQuaternion(_hq.invert());
    d.node.parent.getWorldQuaternion(_gq);
    p.hand.getWorldQuaternion(_nearq);
    drumHandQuat(d.side, _gq, _hq, _seg1.subVectors(_grab, _b), _nearq, p.palmAxis);
    _grab.sub(_off.copy(_palmLocal).applyQuaternion(_hq));
    _t.lerp(_grab, onDrum);
  }
  const solve = solveTwoBone(arr(_a), arr(_b), arr(_c), arr(_t));
  if (!solve.degenerate) {
    turnWorld(p.fore, solve.bend);
    turnWorld(p.upper, solve.reach);
    p.upper.updateMatrixWorld(true);
    p.wrote = [p.upper.quaternion.clone(), p.fore.quaternion.clone()];
  }
  if (onDrum > 0) {
    // The hand turned onto the drum's face (`_hq`, above), eased in and out
    // with the reach; the clip's own hand turn is the clip's every frame.
    // The forearm as the solve left it gives the fingers' line.
    p.fore.getWorldPosition(_seg0);
    p.hand.getWorldPosition(_seg1);
    p.hand.getWorldQuaternion(_nearq);
    drumHandQuat(d.side, _gq, _hq, _seg1.sub(_seg0), _nearq, p.palmAxis);
    p.palmAxis = _lastPalm;
    p.fore.getWorldQuaternion(_lq);
    p.hand.getWorldQuaternion(_q2).slerp(_hq, onDrum);
    _q.copy(p.hand.quaternion);                     // the clip's own
    p.hand.quaternion.copy(_lq.invert().multiply(_q2));
    // The forearm rolls about its length by its share of the hand's turn
    // about the same line; the hand is then set again under it.
    const roll = twistAngle(_q, p.hand.quaternion) * (MG42_HOLD.drumHand.foreTwist ?? 0);
    if (Math.abs(roll) > 1e-4) {
      p.fore.quaternion.multiply(_tw.setFromAxisAngle(_ax.set(1, 0, 0), roll));
      p.fore.updateMatrixWorld(true);
      p.fore.getWorldQuaternion(_lq);
      p.hand.quaternion.copy(_lq.invert().multiply(_q2));
      p.wrote = [p.upper.quaternion.clone(), p.fore.quaternion.clone()];
    }
    capTwist(_q, p.hand.quaternion, MG42_HOLD.drumHand.maxTwist ?? Math.PI);
    p.hand.updateMatrixWorld(true);
  }
  p.hand.getWorldPosition(_c);
  p.error = _c.distanceTo(_t);
  if (p.fade > 0) {
    const k0 = 1 - p.fade / MG42_HOLD.fade;
    const k = k0 * k0 * (3 - 2 * k0);
    [p.upper, p.fore, p.hand].forEach((bone, i) => {
      _q.copy(bone.quaternion);
      bone.quaternion.copy(p.fadeFrom[i]).slerp(_q, k);
    });
    p.fade -= step;
    p.upper.updateMatrixWorld(true);
    p.wrote = [p.upper.quaternion.clone(), p.fore.quaternion.clone()];
    p.hand.getWorldPosition(_c);
  }
  keepLast(p);
  // Off its seat, the drum is in the hand: where the arm falls short (the
  // third-person body), it stays with the palm rather than float beside it.
  if (at && onDrum > 0.99 && (at[0] > 1e-3 || at[1] > 1e-3)) {
    const held = Math.min(1, Math.max(at[0], at[1]) / 0.05);
    if (p.finger) p.finger.getWorldPosition(_palm).add(_c).multiplyScalar(0.5); else _palm.copy(_c);
    d.node.localToWorld(_grab.set(d.side * MG42_HOLD.drumGrab[0], MG42_HOLD.drumGrab[1], MG42_HOLD.drumGrab[2]));
    // Palm minus grab, in the drum's parent frame, moves the drum's seat.
    d.node.parent.worldToLocal(_home.copy(_palm));
    d.node.parent.worldToLocal(_grab);
    d.node.position.addScaledVector(_home.sub(_grab), held);
    d.node.updateWorldMatrix(false, true);
  }
  return p.error;
}

/** How far through its magazine change a gun is (0..1), from the seconds
 *  left and the change's whole span; null when none runs. */
export function reloadShare(left, span) {
  return left > 0 && span > 0 ? Math.min(1, Math.max(0, 1 - left / span)) : null;
}

/**
 * Local mod (the owner, 2026-11-26: "add more wiggle effect on the camera
 * when shooting, and more vignetting. this should feel insane to hold. less
 * shaking when you are prone of course. but standing up and crouch should be
 * very unstable, even when ADS"): over the fire clip's own shake (the
 * engine's fast jitter, `graft_mg42.py` `FIRE_SHAKE`), a slow wander of the
 * drawn view while the gun fires, the man fighting it, and the first-person
 * vignette closing in. INVENTION, ours. `?mg42feel=0` leaves both out.
 */
export const MG42_FEEL = {
  on: params.get('mg42feel') !== '0',
  /** The wander's peak by stance (degrees of pitch; yaw 0.8 and roll 1.5 of it). */
  wander: { stand: 0.9, crouch: 0.75, prone: 0.2 },
  /** Down the sights, its share. */
  adsWander: 0.85,
  /** How fast the firing comes on and dies away (per s). */
  rise: 10, fall: 3,
  /** The vignette added at full fire, by stance, and at a full barrel's heat. */
  vignette: { stand: 0.35, crouch: 0.3, prone: 0.12 },
  heatVignette: 0.15,
};

/** One frame of the MG 42's fire feel on `hw` (the hand weapon): the wander
 *  added to its drawn view shake (`hw.viewShake`, degrees), and the extra
 *  vignette it asks for (`hw.mg42Vignette`). A no-op for any other gun. */
export function mg42FireFeel(hw, stance, dt) {
  if (!hw) return;
  if (!MG42_FEEL.on || hw.name !== MG42_HOLD.weapon) { hw.mg42Vignette = 0; return; }
  const f = (hw.mg42Feel ??= { level: 0, t: 0 });
  // The gun's group fires while rounds leave (not while it is locked hot).
  const want = hw.group?.firing ? 1 : 0;
  const rate = want > f.level ? MG42_FEEL.rise : MG42_FEEL.fall;
  f.level += (want - f.level) * Math.min(1, dt * rate);
  if (f.level < 1e-3) { f.level = 0; hw.mg42Vignette = (hw.heat?.heat ?? 0) * MG42_FEEL.heatVignette; return; }
  f.t += dt;
  const s = stance === 'prone' ? 'prone' : stance === 'crouch' ? 'crouch' : 'stand';
  const a = f.level * (MG42_FEEL.wander[s] ?? 0) * (1 + (MG42_FEEL.adsWander - 1) * (hw.adsShare ?? 0));
  const t = f.t, TAU = 2 * Math.PI;
  const v = (hw.viewShake ??= {});
  v.pitch = (v.pitch ?? 0) + a * (0.6 * Math.sin(TAU * 3.3 * t) + 0.4 * Math.sin(TAU * 5.9 * t + 1));
  v.yaw = (v.yaw ?? 0) + a * 0.8 * (0.6 * Math.sin(TAU * 2.7 * t + 0.5) + 0.4 * Math.sin(TAU * 6.7 * t + 2));
  v.roll = (v.roll ?? 0) + a * 1.5 * Math.sin(TAU * 4.1 * t + 0.8);
  hw.mg42Vignette = f.level * (MG42_FEEL.vignette[s] ?? 0) + (hw.heat?.heat ?? 0) * MG42_FEEL.heatVignette;
}

/** The last pass's figures for a check (`__mg42Hold`). */
export function mg42HoldState(root) {
  const p = root ? PARTS.get(root) : null;
  if (!p) return null;
  return { weight: +p.weight.toFixed(3), error: p.error == null ? null : +p.error.toFixed(4),
    legs: p.legs.map(l => +l.share.toFixed(3)), reload: p.reload ?? null, palmAxis: p.palmAxis ?? null, legShare: p.legShare == null ? null : +p.legShare.toFixed(3), clip: p.lastClip ?? null, fading: +(p.fade ?? 0).toFixed(3),
    drum: p.drum ? p.drum.node.position.toArray().map(v => +v.toFixed(3)) : null };
}

/** `?mg42tune=1`: three sliders for the palm's offset on the leg. */
export function mountMg42Tuner() {
  if (params.get('mg42tune') !== '1' || typeof document === 'undefined') return;
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:12px;top:120px;z-index:99;background:rgba(0,0,0,.7);color:#eee;font:12px monospace;padding:8px;border-radius:4px';
  const line = document.createElement('div');
  const show = () => { line.textContent = `palm: [${MG42_HOLD.palm.map(v => v.toFixed(3)).join(', ')}]`; };
  ['x', 'y', 'z'].forEach((axis, i) => {
    const row = document.createElement('label');
    row.style.display = 'block';
    row.textContent = `${axis} `;
    const input = document.createElement('input');
    input.type = 'range'; input.min = '-0.2'; input.max = '0.2'; input.step = '0.005';
    input.value = String(MG42_HOLD.palm[i]);
    input.addEventListener('input', () => { MG42_HOLD.palm[i] = Number(input.value); show(); });
    row.append(input);
    box.append(row);
  });
  box.append(line);
  show();
  document.body.append(box);
}
