// Local mod (the owner, 2026-11-24; features/tank-sight, "Armour"): a tank's
// armour by plate, slope and the angle a round strikes it at, in place of
// retail's damage table for the rounds that carry a law
// (`ballistics.js` `TANK_GUNS`, `?tankguns=1`). The owner: "the damage models
// need to be adjusted too right? a high explosive shell might take out a tank
// at one hit right? depending on the angled armour and which side it hits".
//
// A hit on a hull this table names:
//   1. Which plate: the face the collider struck (its normal, in the frame of
//      the hull, or of the turret when the hit is at or above the turret's
//      foot), as front, side, rear, top or belly.
//   2. How thick it is in the round's way: the plate's thickness over the
//      cosine of the obliquity, the angle between the round's path and the
//      plate's own normal (its real slope, from the table: the collision mesh
//      is boxes, so its faces stand upright).
//   3. What the round does to that:
//        ap    penetration at its muzzle, falling with its speed at the hit
//              (de Marre, v^1.43); past `ricochet.ap` degrees off square it
//              glances off.
//        heat  the same penetration at any speed; past `ricochet.heat` the
//              fuze does not fire.
//        he    a blast: through thin plate only (an open top, a light hull).
//   4. Through: the round is inside the tank. Most such hits knock it out at
//      once, the more so the more armour it had left to spare; the rest leave
//      it burning (`damage.through`). Stopped: a little (shock, spall,
//      tracks), HE the most. Glanced: hardly anything.
//
// Figures (mm, degrees from upright), the common published ones:
//   Sherman M4A1     hull 51/56 front, 38 side, 38 rear, 19 top; turret 76/30, 51/5, 51, 25
//   Panzer IV F2/G   hull 50/12, 30, 20/10, 12; turret 50/10, 30/25, 30/15, 10
//   Tiger            hull 100/9, 80, 80/9, 25; turret 110 (mantlet), 80, 80, 25
//   T-34             hull 45/60, 40/40, 40/47, 20; turret 52/30 all round, 16
//   T-34-85          hull 45/60, 45/40, 45/47, 20; turret 90, 75/20, 52/10, 20
//   Chi-Ha           hull 25/9, 25, 20, 10; turret 25/11 all round, 10
//   M10              hull 38/55, 19/38, 19, 10; turret 57/45, 25/20, 25, open top
//
// The light armour (2026-12-04): out of the table, a rocket on a half-track
// was priced by retail's (about 50 a square side hit) while one through a
// tank's plate took most of it, so a half-track outlasted a Panzer IV (the
// owner: "WAY more health than tanks! I'm slamming like 4 rockets from the
// bazooka into this thing"). Open-topped, so their top is 0 and the gun's
// shield stands for the SPGs' turret.
//   Hanomag (251/1)  hull 14.5/30, 8/35, 8/30, open, 5
//   M3A1 half-track  hull 12.7, 6.35, 6.35, open, 6
//   Ho-Ha (Type 1)   hull 8, 6, 6, open, 4
//   Wespe            hull 20, 15, 15, open, 5; shield 10/20, 10, 10, open
//   Priest (M7)      hull 51/56, 12.7, 12.7, open, 13; shield 12.7, 12.7, 12.7, open

import * as THREE from './vendor/three.module.js';

const P = (mm, slope = 0) => ({ mm, slope });
const hull = (front, side, rear, top, belly = P(13)) => ({ front, side, rear, top, belly });

export const ARMOUR = {
  /** By template name (`vehicle-wrecks.js` `templateNameOf`). */
  tanks: {
    Sherman: { hull: hull(P(51, 56), P(38), P(38), P(19)), turret: hull(P(76, 30), P(51, 5), P(51), P(25)) },
    PanzerIV: { hull: hull(P(50, 12), P(30), P(20, 10), P(12), P(10)), turret: hull(P(50, 10), P(30, 25), P(30, 15), P(10)) },
    Tiger: { hull: hull(P(100, 9), P(80), P(80, 9), P(25), P(25)), turret: hull(P(110), P(80), P(80), P(25)) },
    T34: { hull: hull(P(45, 60), P(40, 40), P(40, 47), P(20)), turret: hull(P(52, 30), P(52, 30), P(52, 30), P(16)) },
    'T34-85': { hull: hull(P(45, 60), P(45, 40), P(45, 47), P(20)), turret: hull(P(90), P(75, 20), P(52, 10), P(20)) },
    'Chi-ha': { hull: hull(P(25, 9), P(25), P(20), P(10), P(8)), turret: hull(P(25, 11), P(25, 11), P(25, 11), P(10)) },
    M10: { hull: hull(P(38, 55), P(19, 38), P(19), P(10)), turret: hull(P(57, 45), P(25, 20), P(25), P(0)) },
    Hanomag: { hull: hull(P(14.5, 30), P(8, 35), P(8, 30), P(0), P(5)), turret: hull(P(14.5, 30), P(8, 35), P(8, 30), P(0)) },
    M3A1: { hull: hull(P(12.7), P(6.35), P(6.35), P(0), P(6)), turret: hull(P(12.7), P(6.35), P(6.35), P(0)) },
    'Ho-Ha': { hull: hull(P(8), P(6), P(6), P(0), P(4)), turret: hull(P(8), P(6), P(6), P(0)) },
    Wespe: { hull: hull(P(20), P(15), P(15), P(0), P(5)), turret: hull(P(10, 20), P(10), P(10), P(0)) },
    Priest: { hull: hull(P(51, 56), P(12.7), P(12.7), P(0), P(13)), turret: hull(P(12.7), P(12.7), P(12.7), P(0)) },
  },
  /** Degrees off square past which a round glances off or fails to fuze. */
  ricochet: { ap: 70, heat: 80 },
  /** de Marre's exponent for a solid shot's penetration against its speed. */
  speedPower: 1.43,
  /** The share of the hull's hit points a hit takes:
   *  through: `base` + `margin` x (spare armour, up to as much again) + a
   *  random spread; stopped and glanced by the round's kind. */
  damage: {
    through: { ap: { base: 0.55, margin: 0.45, spread: [-0.1, 0.3] },
               heat: { base: 0.5, margin: 0.4, spread: [-0.1, 0.3] },
               he: { base: 0.6, margin: 0.3, spread: [0, 0.3] } },
    stopped: { ap: [0.02, 0.05], heat: [0.03, 0.06], he: [0.04, 0.08] },
    glanced: [0.005, 0.015],
  },
  /** A round that hits armour bursts small (AP's burster) or not at all
   *  round the tank: the splash radius (m) left to it. HE keeps its own. */
  splash: { ap: 1.5, heat: 2 },
};

const _q = new THREE.Quaternion();
const _qTurret = new THREE.Quaternion();
const _n = new THREE.Vector3();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _base = new THREE.Vector3();
const _plate = new THREE.Vector3();
const _toRoot = new THREE.Matrix4();

/** The turret over the main gun (the FireArms that fires shells) and its
 *  foot, found once per hull. */
const turretOf = new WeakMap();
function findTurret(root) {
  if (turretOf.has(root)) return turretOf.get(root);
  let gun = null;
  root.traverse(o => {
    if (gun) return;
    const fa = o.userData?.fireArms;
    const proj = fa?.projectile;
    if (fa && (proj?.kind === 'shell' || /gunbarrel|cannon/i.test(o.name ?? ''))) gun = o;
  });
  // The turret: the gun's `...Tower` ancestor (every vanilla tank names it
  // so: ShermanTower, PanzerIVTower, TigerTower, M10Tower), else the one
  // straight under the hull's `...Complex`.
  let turret = null;
  for (let n = gun; n && n !== root; n = n.parent) {
    if (/tower|turret/i.test(n.name ?? '')) { turret = n; break; }
    if (/complex$/i.test(n.parent?.name ?? '')) { turret = n; break; }
  }
  // Its foot: the lowest of its drawn parts, in the hull's frame (its pivot
  // is often the hull's own origin, on the ground).
  let foot = null;
  if (turret) {
    root.updateWorldMatrix(true, true);
    const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const m = new THREE.Matrix4();
    const v = new THREE.Vector3();
    turret.traverse(o => {
      if (!o.isMesh || !o.visible || !o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox;
      m.multiplyMatrices(toRoot, o.matrixWorld);
      for (let i = 0; i < 8; i++) {
        v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m);
        if (foot === null || v.y < foot) foot = v.y;
      }
    });
  }
  const found = turret && foot !== null ? { node: turret, foot } : null;
  turretOf.set(root, found);
  return found;
}

/** Which plate a hit is on, from the struck face's local normal `n` and the
 *  round's local way `d` (forward is -Z, as every hull is baked). The
 *  collision mesh is coarse, its faces sloped where the hull is not, so a
 *  round flying near level meets an upright plate whatever the face says:
 *  the roof only takes a plunging round, the belly a rising one. */
function faceOf(n, d) {
  if (d.y < -0.35 && n.y > 0.5) return 'top';
  if (d.y > 0.35 && n.y < -0.5) return 'belly';
  // Level: the face's own heading, or the round's reversed where the face
  // has hardly any.
  let x = n.x, z = n.z;
  if (Math.hypot(x, z) < 0.2) { x = -d.x; z = -d.z; }
  if (Math.abs(z) >= Math.abs(x)) return z < 0 ? 'front' : 'rear';
  return 'side';
}

/** The plate's own outward normal, local, from its slope. */
function plateNormal(face, local, slopeDeg, out) {
  const s = Math.sin(slopeDeg * Math.PI / 180), c = Math.cos(slopeDeg * Math.PI / 180);
  switch (face) {
    case 'front': return out.set(0, s, -c);
    case 'rear': return out.set(0, s, c);
    case 'side': return out.set(Math.sign(local.x) * c, s, 0);
    case 'top': return out.set(0, 1, 0);
    default: return out.set(0, -1, 0);
  }
}

const rand = ([a, b]) => a + Math.random() * (b - a);

/**
 * Price a law-carrying round's hit on an armoured hull, or null when the
 * hull is not in the table.
 *
 * `law`: the round's (`tankRoundLaw`: `pen`, `type`, `muzzle`); `velocity`
 * its velocity at the hit (THREE.Vector3); `hit` the collider's (`x y z`,
 * `nx ny nz`); `hullInfo` `{ node, template, max }`.
 */
export function armourHit(law, velocity, hit, hullInfo) {
  const tank = ARMOUR.tanks[hullInfo?.template];
  if (!tank || !law?.type || !hullInfo.node || !velocity) return null;
  const speed = velocity.length();
  if (!(speed > 0)) return null;
  const root = hullInfo.node;
  root.updateWorldMatrix(true, false);
  // Hull or turret: at or above the turret's foot.
  const turret = findTurret(root);
  _p.set(hit.x, hit.y, hit.z);
  root.getWorldQuaternion(_q);
  let part = 'hull', frame = _q;
  if (turret) {
    // In the hull's frame: at or above the turret's foot.
    _base.copy(_p).applyMatrix4(_toRoot.copy(root.matrixWorld).invert());
    if (_base.y >= turret.foot) {
      part = 'turret';
      turret.node.updateWorldMatrix(true, false);
      turret.node.getWorldQuaternion(_qTurret);
      frame = _qTurret;
    }
  }
  const inv = frame.clone().invert();
  const nLocal = _n.set(hit.nx, hit.ny, hit.nz).applyQuaternion(inv);
  const dirLocal = _d.copy(velocity).divideScalar(speed).applyQuaternion(inv);
  // The turret's collision does not always turn with it, so its plate is the
  // one the round comes at in the turret's own frame (the face's heading
  // left out).
  const face = faceOf(part === 'turret' ? _n.set(0, nLocal.y, 0) : nLocal, dirLocal);
  const plate = tank[part][face] ?? tank.hull[face];
  // A side plate faces the way the round came from.
  plateNormal(face, face === 'side' ? _p.set(-dirLocal.x, 0, 0) : nLocal, plate.slope, _plate);
  let cos = -dirLocal.dot(_plate);
  // A round that cannot meet the plate from its side (a grazing line): at the
  // glancing limit.
  if (!(cos > 0.02)) cos = 0.02;
  const obliquity = Math.acos(Math.min(1, cos)) * 180 / Math.PI;
  const effective = plate.mm / cos;
  const pen = law.type === 'ap'
    ? law.pen * Math.pow(Math.min(1.2, speed / (law.muzzle || speed)), ARMOUR.speedPower)
    : law.pen;
  const d = ARMOUR.damage;
  let result, share;
  const limit = ARMOUR.ricochet[law.type];
  if (limit != null && obliquity > limit && plate.mm > 0) {
    result = law.type === 'heat' ? 'dud' : 'ricochet';
    share = rand(d.glanced);
  } else if (pen >= effective) {
    result = 'through';
    const t = d.through[law.type];
    const spare = effective > 0 ? Math.min(1, (pen - effective) / effective) : 1;
    share = t.base + t.margin * spare + rand(t.spread);
  } else {
    result = 'stopped';
    share = rand(d.stopped[law.type]);
  }
  return {
    template: hullInfo.template, part, face, mm: plate.mm, slope: plate.slope,
    obliquity: +obliquity.toFixed(1), effective: +effective.toFixed(1), pen: +pen.toFixed(1),
    type: law.type, result, share: +share.toFixed(3),
    damage: Math.max(0, share * (hullInfo.max || 100)),
  };
}
