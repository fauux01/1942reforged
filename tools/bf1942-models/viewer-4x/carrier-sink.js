// Local mod (features/carrier-sinking): an aircraft carrier going down by the stern.
//
// The engine sinks a carrier with the same float law as every ship (`body-float.js`
// `FloatingHull`, ledger PHY-3 and the ships research section 2): on a 25 000 t hull that is
// 0.1 m/s and under a degree of trim in the minute its critical burn lasts, so retail's
// carrier fades out still afloat. Here she goes down the way a carrier is remembered going:
// the stern first, the bow lifting clear, the deck steeper and steeper, until the whole hull
// is under. It is a scripted pose, not a law: the progress `s` runs 0..1 over `seconds`
// while the hull is critical or dead and back toward 0 when a wrench lifts her out of
// critical, so a repaired carrier rights herself.
//
// `body` has the shape `FloatingHull.body` has, `pos`, `axes` (axes[i] is the hull's i-th
// axis in the world), `v` and `w`, so `hull-bodies.js` draws it, carries the deck spawns
// and gives riders their deck velocity exactly as it does for a float-law sink.
import * as THREE from './vendor/three.module.js';

export const CARRIER_SINK = {
  /** Critical to fully under, held critical the whole way. The 1.5 hp/s burn from 100 hp
   *  kills a vanilla carrier at about 67 s, so she is halfway down when she dies. */
  seconds: 130,
  /** The deck's pitch at the end, stern down. */
  pitch: 36 * Math.PI / 180,
  /** Where she pivots: this share of the way from midships to the bow. At midships the
   *  bow climbs as fast as the stern sinks, until the drop takes over. */
  pivotShare: 0,
  /** The drop's curve, `depth * s^dropPower`: late, so the bow lifts clear first. */
  dropPower: 3.5,
  /** Metres the highest point of the hull is under the water at the end. */
  under: 4,
};

const _m = new THREE.Matrix4();
const _t = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _qPrev = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();

/** The eight corners of everything `node` draws, in its own frame. */
export function hullCorners(node) {
  node.updateWorldMatrix(true, true);
  const inverse = new THREE.Matrix4().copy(node.matrixWorld).invert();
  const box = new THREE.Box3(), part = new THREE.Box3();
  node.traverse(obj => {
    if (!obj.isMesh || !obj.geometry) return;
    if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
    part.copy(obj.geometry.boundingBox).applyMatrix4(_t.multiplyMatrices(inverse, obj.matrixWorld));
    box.union(part);
  });
  if (box.isEmpty()) return [];
  const out = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    out.push(new THREE.Vector3(x, y, z));
  }
  return out;
}

export class CarrierSink {
  /** `matrix`: the hull's world matrix when she went critical; `corners`: `hullCorners`. */
  constructor({ matrix, corners, waterLevel = 0, spec = CARRIER_SINK }) {
    this.carrier = true;
    this.spec = spec;
    this.start = matrix.clone();
    this.critical = true;
    this.s = 0;
    let zMin = Infinity, zMax = -Infinity;
    for (const c of corners) { zMin = Math.min(zMin, c.z); zMax = Math.max(zMax, c.z); }
    if (!corners.length) zMin = zMax = 0;
    const mid = (zMin + zMax) / 2;
    // The bow is the hull frame's -z (`ship.js`).
    this.pivot = new THREE.Vector3(0, 0, mid + (zMin - mid) * spec.pivotShare);
    // How far she has to drop for her highest point at full pitch to be `under` the water.
    const tilted = this.pose(1, 0, new THREE.Matrix4());
    let top = -Infinity;
    for (const c of corners) top = Math.max(top, _v.copy(c).applyMatrix4(tilted).y);
    this.depth = Number.isFinite(top) ? Math.max(0, top - waterLevel + spec.under) : 0;
    const e = matrix.elements;
    this.body = {
      pos: [e[12], e[13], e[14]],
      axes: [[e[0], e[1], e[2]], [e[4], e[5], e[6]], [e[8], e[9], e[10]]],
      v: [0, 0, 0], w: [0, 0, 0],
    };
  }

  arm() { return true; }

  /** The hull's world matrix at progress `s`, dropped `drop` metres. */
  pose(s, drop, out) {
    const { pitch } = this.spec;
    const p = this.pivot;
    // start * T(p) * Rx(theta) * T(-p): a positive turn about x puts the stern (+z) down.
    out.copy(this.start)
      .multiply(_t.makeTranslation(p.x, p.y, p.z))
      .multiply(_m.makeRotationX(pitch * Math.pow(s, 1.5)))
      .multiply(_t.makeTranslation(-p.x, -p.y, -p.z));
    out.elements[13] -= drop;
    return out;
  }

  /** One tick: on while critical or dead, back while repaired. */
  step(dt = 1 / 30) {
    this.s = Math.min(1, Math.max(0, this.s + (this.critical ? dt : -dt) / this.spec.seconds));
    if (this.s === this.posedAt) {
      this.body.v.fill(0); this.body.w.fill(0);
      return this.body;
    }
    const b = this.body;
    _qPrev.setFromRotationMatrix(_m.makeBasis(
      _v.fromArray(b.axes[0]), _s.fromArray(b.axes[1]), new THREE.Vector3().fromArray(b.axes[2])));
    const prev = [...b.pos];
    this.posedAt = this.s;
    const m = this.pose(this.s, this.depth * Math.pow(this.s, this.spec.dropPower), this._pose ??= new THREE.Matrix4());
    const e = m.elements;
    b.pos[0] = e[12]; b.pos[1] = e[13]; b.pos[2] = e[14];
    b.axes[0] = [e[0], e[1], e[2]]; b.axes[1] = [e[4], e[5], e[6]]; b.axes[2] = [e[8], e[9], e[10]];
    for (let i = 0; i < 3; i++) b.v[i] = (b.pos[i] - prev[i]) / dt;
    // The turn this tick, as a rate: small, so the quaternion's vector part over dt/2.
    _q.setFromRotationMatrix(m).multiply(_qPrev.invert());
    const sign = _q.w < 0 ? -1 : 1;
    b.w[0] = 2 * sign * _q.x / dt; b.w[1] = 2 * sign * _q.y / dt; b.w[2] = 2 * sign * _q.z / dt;
    return b;
  }

  /** Back level and no longer critical: the sink is over. */
  get righted() { return this.s <= 0 && !this.critical; }
}
