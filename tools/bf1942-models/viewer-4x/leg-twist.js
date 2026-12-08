// Local mod: moving at an angle (the owner, 2026-11-15: "when you hold down AW
// and WD or SA and SD ... the 3rd person view it looks like the character is
// sliding as the going forward animation is playing. Is there a way to combine
// the two animations for that diagonal run animation? ... Maybe the diagonal
// animation just tilt the legs?").
//
// Between straight ahead and the strafe (which the owner's Mixamo clips take
// over from once the sideways speed is 1.2 times the forward one, about 50
// degrees), the gait plays on and the HIPS turn toward the way he is going:
// `Bip01 Pelvis` carries only the legs on this skeleton (the upper body hangs
// off `Spine Root`, a sibling under `Bip01`), so the torso, the arms and the
// weapon stay on his aim and only the legs run the diagonal. Backing off at an
// angle turns them the other way, the backward gait's back toward the motion.
// The forward run and the strafe are not cross-faded: their step cycles differ
// in length and a blend of the two scuffs the feet. `?legtwist=0` turns it off.
//
// Shared by the local player's body (`foot-body.js`) and the bots' bodies
// (`bot-visuals.js`), with the strafe and backward choices beside it, so the
// two pick the same way.

import * as THREE from './vendor/three.module.js';

export const LEG_TWIST = {
  on: (() => { try { return new URLSearchParams(location.search).get('legtwist') !== '0'; } catch { return true; } })(),
  /** The most the hips turn (radians). */
  max: 55 * Math.PI / 180,
  /** How fast the turn follows the motion (1/s). */
  rate: 9,
  /** The slowest motion (m/s) that turns them. */
  minSpeed: 0.5,
  bone: 'Bip01 Pelvis',
};

/** Sideways speed over forward speed that starts a strafe, and that ends one;
 *  the slowest sideways step that strafes (m/s). The local body's own
 *  numbers, kept here so the bots choose alike. */
export const STRAFE_IN = 1.2;
export const STRAFE_OUT = 0.8;
export const STRAFE_MIN_SPEED = 0.3;
/** Speeds along the facing (m/s) that turn a gait round and back again. */
export const BACKWARD_SPEED = 0.5;
export const FORWARD_SPEED = 0.3;

/** The gaits that strafe and that twist. */
export const TWIST_GAITS = new Set(['walk', 'run', 'crouchwalk']);

/** His motion against his facing: `along` forward, `side` to his right.
 *  Facing +Z at yaw 0, his right is -X. */
export function moveFrame(vx, vz, yaw) {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  return { along: vx * s + vz * c, side: -vx * c + vz * s };
}

/** Update `state` (`{ backward, strafing }`) from this frame's motion, with
 *  the hysteresis the local body has always used. */
export function chooseGaitWay(state, along, side) {
  if (along < -BACKWARD_SPEED) state.backward = true;
  else if (along > FORWARD_SPEED) state.backward = false;
  const lateral = Math.abs(side), forward = Math.abs(along);
  if (lateral > STRAFE_MIN_SPEED && lateral > STRAFE_IN * forward) state.strafing = true;
  else if (lateral < STRAFE_MIN_SPEED * 0.7 || lateral < STRAFE_OUT * forward) state.strafing = false;
  state.side = side;
  return state;
}

/** The hips' turn (radians, + to his left) for this motion: toward it going
 *  forward, the back toward it backing off, none strafing or nearly still. */
export function twistTarget(along, side, { backward = false, strafing = false } = {}) {
  if (strafing || Math.hypot(along, side) < LEG_TWIST.minSpeed) return 0;
  const a = backward ? Math.atan2(side, -along) : -Math.atan2(side, along);
  return Math.max(-LEG_TWIST.max, Math.min(LEG_TWIST.max, a));
}

const _parent = new THREE.Quaternion();
const _world = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _up = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** One body's twist: `apply` after the mixer has posed him, `undo` before it
 *  poses him again (so a morph never starts from a turned pelvis). */
export class LegTwist {
  constructor() {
    this.angle = 0;
    this.bone = null;
    this.scene = null;
    this.saved = new THREE.Quaternion();
    this.applied = false;
  }

  undo() {
    if (this.applied && this.bone) this.bone.quaternion.copy(this.saved);
    this.applied = false;
  }

  /** Turn `scene`'s pelvis toward `target` (eased over `dt`). */
  apply(scene, target, dt) {
    if (!LEG_TWIST.on || !scene) return;
    if (this.scene !== scene) {
      this.scene = scene;
      // three's loader writes the bone names with `_` for the spaces
      // (`PropertyBinding.sanitizeNodeName`), as `soldier-view.js` reads it.
      this.bone = scene.getObjectByName(LEG_TWIST.bone.replace(/ /g, '_'))
        ?? scene.getObjectByName(LEG_TWIST.bone) ?? null;
      this.angle = 0;
      this.applied = false;
    }
    const bone = this.bone;
    if (!bone?.parent) return;
    this.angle += (target - this.angle) * (1 - Math.exp(-LEG_TWIST.rate * Math.max(0, dt)));
    if (Math.abs(this.angle) < 1e-3) return;
    bone.updateWorldMatrix(true, false);
    // The body's own up (he may be leaned onto a slope), in world space.
    _m.extractRotation(scene.matrixWorld);
    _up.set(0, 1, 0).applyMatrix4(_m).normalize();
    bone.parent.getWorldQuaternion(_parent);
    bone.getWorldQuaternion(_world);
    _turn.setFromAxisAngle(_up, this.angle);
    this.saved.copy(bone.quaternion);
    bone.quaternion.copy(_parent.invert().multiply(_turn.multiply(_world)));
    bone.updateMatrixWorld(true);
    this.applied = true;
  }
}
