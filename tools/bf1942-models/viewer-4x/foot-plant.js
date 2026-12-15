// Local mod (features/soldier-motion-blending): a standing soldier's feet on
// the ground under each of them. The clips are made on flat ground and the
// body is placed by the ground under its centre, so on a slope the uphill foot
// sank into the hill and the downhill one floated. Each frame, after the mixer:
// the hips drop as far as the lower foot's ground is below his centre, and
// each leg's knee and hip turn (two-bone IK) to carry its foot to its own
// ground, by the height the clip lifts it, with the sole tilted to the slope.
// Retail draws the clip as it is (ledger ANIM-1); this is the page's own.
//
// The ground is a cast straight down (terrain and statics, not the sea:
// `world-collider.js` `castSolid`), so stairs, floors, decks and the test
// yard's ramps are planted as the hills are: three casts a body a frame.

import * as THREE from './vendor/three.module.js';

export const FOOT_PLANT = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('footik') !== '0',
  // How far a foot is carried up or down, m: past it the ground is a ledge.
  reach: 0.4,
  // How fast the offsets follow the ground, per second (one pole).
  rate: 14,
  // The most the sole tilts to the slope, radians.
  tilt: 0.45,
  // His centre must stand on the ground the cast finds within this, m, or he
  // is in the air (a jump, a fall) and nothing is planted.
  onGround: 0.15,
};

const LEGS = [['L_Thigh', 'L_Calf', 'L_Foot'], ['R_Thigh', 'R_Calf', 'R_Foot']];
const bone = (scene, name) => scene.getObjectByName(`Bip01_${name}`) ?? scene.getObjectByName(`Bip01 ${name.replace('_', ' ')}`) ?? null;

const _hip = new THREE.Vector3();
const _knee = new THREE.Vector3();
const _foot = new THREE.Vector3();
const _target = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qw = new THREE.Quaternion();
const _qp = new THREE.Quaternion();
const _footWorld = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _normal = new THREE.Vector3();

/**
 * The page's ground for `apply`: `collider.castSolid` straight down from
 * (x, fromY, z) over `down` metres, as `{ y, nx, ny, nz }` (one record, read
 * before the next call), or null where it finds nothing.
 */
export function groundCaster(collider) {
  const out = { y: 0, nx: 0, ny: 1, nz: 0 };
  return (x, fromY, z, down) => {
    const hit = (collider.castSolid ?? collider.cast).call(collider, x, fromY, z, 0, -1, 0, down, -1);
    if (!hit || !Number.isFinite(hit.t)) return null;
    out.y = fromY - hit.t;
    out.nx = hit.nx; out.ny = hit.ny; out.nz = hit.nz;
    return out;
  };
}

/** Turn `b` in world space by `q` (premultiplied), keeping its parent. */
function turnWorld(b, q) {
  b.getWorldQuaternion(_qw);
  b.parent.getWorldQuaternion(_qp);
  b.quaternion.copy(_qp.invert().multiply(q.multiply(_qw)));
  b.updateMatrixWorld(true);
}

/** One body's planted feet: `apply` after the mixer, `undo` before it poses
 *  him again, as `LegTwist` does, so a morph never starts from them. */
export class FootPlant {
  constructor() {
    this.scene = null;
    this.legs = null;
    this.root = null;
    this.saved = [];
    this.rootSaved = new THREE.Vector3();
    this.applied = false;
    this.drop = 0;
    this.lift = [0, 0];
  }

  undo() {
    if (!this.applied) return;
    this.root.position.copy(this.rootSaved);
    this.legs.flat().forEach((b, i) => b.quaternion.copy(this.saved[i]));
    this.applied = false;
  }

  /** Let the offsets go back to nothing (he left the ground, lay down). */
  rest() { this.drop = 0; this.lift[0] = this.lift[1] = 0; }

  /**
   * Plant `scene`'s feet: `ground` a `groundCaster`, `feetY` the height his
   * body is placed at, `dt` for the easing.
   */
  apply(scene, ground, feetY, dt) {
    if (!FOOT_PLANT.on || !scene || !ground) return;
    if (this.scene !== scene) {
      this.scene = scene;
      this.root = bone(scene, 'Pelvis');
      this.legs = LEGS.map(names => names.map(n => bone(scene, n)));
      this.saved = this.legs.flat().map(() => new THREE.Quaternion());
      this.rest();
      this.applied = false;
    }
    if (!this.root?.parent || this.legs.flat().some(b => !b?.parent)) return;
    // Its parents too: a bot's rig hangs off a group placed this frame.
    scene.updateWorldMatrix(true, true);
    const centre = this.root.getWorldPosition(_p);
    const under = ground(centre.x, feetY + 0.5, centre.z, 0.5 + FOOT_PLANT.onGround);
    if (!under || Math.abs(under.y - feetY) > FOOT_PLANT.onGround) { this.rest(); return; }
    // Where each foot's own ground is against his centre's.
    const k = 1 - Math.exp(-FOOT_PLANT.rate * Math.max(0, dt));
    // Each foot's ground against his centre's, and its slope for the sole.
    const reach = FOOT_PLANT.reach;
    const normals = this.normals ??= [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)];
    const off = this.legs.map(([, , foot], i) => {
      foot.getWorldPosition(_foot);
      const g = ground(_foot.x, feetY + reach, _foot.z, 2 * reach);
      if (!g) { normals[i].set(0, 1, 0); return 0; }
      normals[i].set(g.nx, g.ny, g.nz);
      return Math.max(-reach, Math.min(reach, g.y - feetY));
    });
    this.drop += (Math.max(0, -Math.min(off[0], off[1])) - this.drop) * k;
    for (let i = 0; i < 2; i++) this.lift[i] += (off[i] + this.drop - this.lift[i]) * k;
    if (this.drop < 1e-3 && Math.abs(this.lift[0]) < 1e-3 && Math.abs(this.lift[1]) < 1e-3) return;

    this.rootSaved.copy(this.root.position);
    this.legs.flat().forEach((b, i) => this.saved[i].copy(b.quaternion));
    this.applied = true;
    // The hips down: the root's position moved in its parent's frame.
    this.root.getWorldPosition(_p);
    _p.y -= this.drop;
    this.root.position.copy(this.root.parent.worldToLocal(_p));
    this.root.updateMatrixWorld(true);

    this.legs.forEach(([thigh, calf, foot], i) => {
      thigh.getWorldPosition(_hip);
      calf.getWorldPosition(_knee);
      foot.getWorldPosition(_foot);
      foot.getWorldQuaternion(_footWorld);
      _target.copy(_foot).y += this.lift[i];
      const a = _knee.distanceTo(_hip);
      const b = _foot.distanceTo(_knee);
      const c = Math.min(a + b - 1e-3, Math.max(Math.abs(a - b) + 1e-3, _target.distanceTo(_hip)));
      // The knee: its inside angle from the current one to the one that puts
      // the foot `c` from the hip, about the axis the leg bends on.
      _u.subVectors(_knee, _hip);
      _v.subVectors(_foot, _knee);
      _n.crossVectors(_u, _v);
      if (_n.lengthSq() > 1e-10) {
        _n.normalize();
        const was = Math.acos(THREE.MathUtils.clamp((a * a + b * b - _foot.distanceToSquared(_hip)) / (2 * a * b), -1, 1));
        const now = Math.acos(THREE.MathUtils.clamp((a * a + b * b - c * c) / (2 * a * b), -1, 1));
        turnWorld(calf, _q.setFromAxisAngle(_n, was - now));
      }
      // The hip: the leg swung so the foot lies along the hip-to-target line.
      foot.getWorldPosition(_foot);
      _u.subVectors(_foot, _hip).normalize();
      _v.subVectors(_target, _hip).normalize();
      turnWorld(thigh, _q.setFromUnitVectors(_u, _v));
      // The sole as the clip held it, tilted onto the slope under it (not a
      // wall or a step's riser: the tilt is capped).
      _normal.copy(this.normals[i]);
      if (_normal.y > 0 && Number.isFinite(_normal.x + _normal.z)) {
        _normal.normalize();
        const angle = Math.min(FOOT_PLANT.tilt, _up.angleTo(_normal));
        _n.crossVectors(_up, _normal);
        if (_n.lengthSq() > 1e-10) _footWorld.premultiply(_q.setFromAxisAngle(_n.normalize(), angle));
      }
      calf.getWorldQuaternion(_qp);
      foot.quaternion.copy(_qp.invert().multiply(_footWorld));
      foot.updateMatrixWorld(true);
    });
  }
}
