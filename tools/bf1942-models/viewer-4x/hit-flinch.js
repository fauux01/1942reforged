// Local mod: a wounded bot flinches (features/gore).
//
// Retail plays no hit reaction on a soldier who survives a round: the grunt
// and nothing on the body. The owner asked for a hit that does not kill to be
// obvious. Each wound turns the bones of the part it struck away from the
// round, over the pose the mixer has just set, for `FLINCH.seconds`: a sharp
// snap in, a slower settle. The head snaps back, the torso jerks, a leg
// buckles, an arm is thrown. A second wound restarts it.
//
// The turn is laid over the pose after the mixer and taken back before the
// next step, the torso bend's own pattern (`replay-gait.js` `bendTorso` /
// `unbendTorso`), so a bone the mixer does not key never drifts.

import * as THREE from './vendor/three.module.js';

export const FLINCH = {
  seconds: 0.34,
  /** The snap's share of it (s). */
  attack: 0.045,
  /** Peak turn of each part (rad), at a wound of his whole hit points; a
   *  light wound turns `minShare` of it. */
  head: 0.55, torso: 0.38, leg: 0.6, arm: 0.7,
  minShare: 0.45,
};

/** The bones each part moves, and each one's share of the part's turn. */
const PARTS = {
  head: [['neck', 0.35], ['head', 0.65], ['spine2', 0.2]],
  torso: [['spine1', 0.45], ['spine2', 0.4], ['neck', 0.2]],
  lleg: [['lthigh', 0.55], ['lcalf', -0.6], ['spine1', 0.15]],
  rleg: [['rthigh', 0.55], ['rcalf', -0.6], ['spine1', 0.15]],
  larm: [['lupperarm', 0.7], ['lforearm', 0.4], ['spine2', 0.15]],
  rarm: [['rupperarm', 0.7], ['rforearm', 0.4], ['spine2', 0.15]],
};

const key = name => String(name).toLowerCase().replace(/^bip01[_ ]*/, '').replace(/[^a-z0-9]/g, '');

/** The flinch part a capsule bone is on. */
export function flinchPart(bone) {
  const k = bone ? key(bone) : '';
  if (/head|neck/.test(k)) return 'head';
  const side = k[0] === 'l' || k[0] === 'r' ? k[0] : null;
  if (side && /thigh|calf|foot|toe/.test(k)) return `${side}leg`;
  if (side && /clavicle|upperarm|forearm|hand|finger/.test(k)) return `${side}arm`;
  return 'torso';
}

/** The turn's envelope at `t` s: 0..1, up in `attack`, down by `seconds`. */
export function flinchEnvelope(t) {
  if (t <= 0 || t >= FLINCH.seconds) return 0;
  if (t < FLINCH.attack) return t / FLINCH.attack;
  const u = (t - FLINCH.attack) / (FLINCH.seconds - FLINCH.attack);
  return (1 - u) * (1 - u);
}

const _up = new THREE.Vector3(0, 1, 0), _axis = new THREE.Vector3(), _pq = new THREE.Quaternion();
const _d = new THREE.Quaternion(), _pinv = new THREE.Quaternion();

/**
 * A flinch for the figure `scene`: `start(part, dir, share)` on a wound
 * (`dir` the round's way in the world, `share` the wound over his full hit
 * points), `apply(dt)` after the mixer each frame, `undo()` before it.
 */
export function createFlinch(scene) {
  const bones = new Map();
  scene.traverse(o => {
    if (!(o.isBone || /bip01/i.test(o.name))) return;
    const k = key(o.name);
    if (k && !bones.has(k)) bones.set(k, o);
  });
  let part = null, t = 0, peak = 0;
  const axis = new THREE.Vector3();
  const worn = [];   // { bone, base, applied }

  return {
    get active() { return !!part; },
    start(p, dir, share = 0.3) {
      part = PARTS[p] ? p : 'torso';
      t = 0;
      const max = part === 'head' ? FLINCH.head : part === 'torso' ? FLINCH.torso
        : part.endsWith('leg') ? FLINCH.leg : FLINCH.arm;
      peak = max * Math.min(1, FLINCH.minShare + (1 - FLINCH.minShare) * Math.min(1, share));
      // About the horizontal line across the round's way: the part tips the
      // way the round was going.
      _axis.set(dir?.x ?? 0, 0, dir?.z ?? 1);
      if (_axis.lengthSq() < 1e-6) _axis.set(0, 0, 1);
      axis.crossVectors(_up, _axis.normalize()).normalize();
      // A little sideways wobble, so no two flinches are the same.
      axis.applyAxisAngle(_up, (Math.random() - 0.5) * 0.6);
    },
    apply(dt) {
      if (!part) return;
      t += dt;
      const e = flinchEnvelope(t);
      if (t >= FLINCH.seconds) { part = null; return; }
      for (const [name, share] of PARTS[part]) {
        const bone = bones.get(name);
        if (!bone?.parent) continue;
        // D in the world, P^-1 D P on the bone before its own rotation.
        bone.parent.updateWorldMatrix(true, false);
        bone.parent.getWorldQuaternion(_pq);
        _d.setFromAxisAngle(axis, peak * share * e);
        _pinv.copy(_pq).invert();
        const local = _pinv.multiply(_d).multiply(_pq);
        const rec = { bone, base: bone.quaternion.clone(), applied: null };
        bone.quaternion.premultiply(local);
        rec.applied = bone.quaternion.clone();
        worn.push(rec);
      }
    },
    undo() {
      // Last laid, first taken back: a bone in two of a part's entries
      // returns to the mixer's own pose.
      for (let i = worn.length - 1; i >= 0; i--) {
        const r = worn[i];
        if (r.bone.quaternion.equals(r.applied)) r.bone.quaternion.copy(r.base);
      }
      worn.length = 0;
    },
  };
}
