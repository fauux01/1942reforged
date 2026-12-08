// Local mod: aiming down the sights (features/modern-movement).
//
// The owner: "I also want to get aiming down the sight like BF2." And after
// the first try: "You gotta find the right alignment for each gun probably?
// most if not all are incorrect."
//
// Retail's right button already zooms every rifle, SMG and pistol: the world
// field of view narrows to the weapon's `zoomFov`, the arms' to its
// `soldierZoomFov`, and the rig eases to its authored zoom position
// (`hand-fire.js`). That position is not the sights on the screen's centre:
// the gun leans in and keeps the hip's angle and cant. Here, while a weapon
// without a scope is zoomed, the rig is turned and moved so that:
//
//   - the gun stands upright: its own up (the grip node's +y, which every
//     vanilla first-person gun is modelled along, barrel down -z) is the
//     screen's up, no cant;
//   - its sight line, the front post's tip to the rear sight, both on the
//     gun's centreline, runs straight down the view;
//   - the post's tip sits on the screen's centre (`ADS.tune` can move it per
//     gun).
//
// The sights are read off the gun's own meshes in the grip's frame (the
// flash and shell emitters, the trigger and the magazine left out): the
// front post is the highest point on the centreline in the front of the gun,
// the rear sight the point the line from the post back over the gun's top
// (stock left out) rests on, so nothing of the gun stands above the line the
// eye looks along. The crosshair goes, and the spread tightens
// (`ADS.spread`). Scoped rifles and binoculars keep retail's zoom, which
// hides the rig behind the scope. `?ads=0` takes it away.

import * as THREE from 'three';

export const ADS = {
  on: typeof location !== 'undefined' && new URLSearchParams(location.search).get('ads') !== '0',
  /** The spread's share while aiming (deviation.js's stored total times this). */
  spread: 0.55,
  /** Share of the remaining way per frame, as the zoom position's ease. */
  ease: 0.25,
  /** How fast the correction follows the arms' animation (share per frame). */
  follow: 0.35,
  /** The front post is looked for in this front share of the gun's length. */
  frontBand: 0.14,
  /** The rear sight no further back than this share from the muzzle (the stock is behind). */
  rearLimit: 0.72,
  /** Weapons that keep retail's zoom: the launchers, whose sights stand off
   *  the side of the tube (the tube's own line puts it across the eye). */
  skip: /bazooka|panzers?c?hreck|piat/i,
  /** A gun shorter than this (m) is a pistol, its rear sight at the back. */
  pistolLength: 0.4,
  /** Nearest the rear sight is to the post (m). */
  rearMin: 0.08,
  /** How far off the centreline a sight point may be (m). */
  centreline: 0.012,
  /** Half the width of a front post's blade (m). */
  postWidth: 0.003,
  /** The rear sight's notch (m): the line runs this far under its top. The
   *  low-detail models draw no notch, and a line under the top hid the post
   *  behind it (the owner: "the camera is just slightly too low, so that the
   *  rear sight, closest to your eye is blocking the front sight on all of
   *  them"), so it runs this far OVER it: the eye looks over the rear sight
   *  to the post's tip on the centre. A peep's is the ring's middle (`tune`). */
  notch: -0.0025,
  /**
   * Per arms rig (`hw.rigFile`, e.g. `GermanSoldier__Sg44`, or the weapon's
   * name): `{ up, right }` move the post's tip on the screen (m at the post,
   * + up / + right), `pitch` tips the sight line (radians, + muzzle up),
   * `back` pulls the gun toward the eye (m), `notch` replaces `ADS.notch`.
   */
  tune: {
    // A peep: the eye looks through the ring, its top 0.071 and middle 0.065.
    No4: { notch: 0.004 },
  },
};

const _inv = new THREE.Matrix4();
const _rel = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _f = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _qa = new THREE.Quaternion();
const _qg = new THREE.Quaternion();
const _qr = new THREE.Quaternion();
const _q = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();

/** Whether `hw` aims down its sights while `zoomed`. */
export function adsWanted(hw, zoomed) {
  return ADS.on && zoomed && !!hw?.data?.zoom && !hw.data.zoom.scope && !!hw.weaponNode
    && !ADS.skip.test(hw.name ?? '');
}

/** The gun's own meshes under the weapon node: its body, in however many
 *  parts the export split it, without the flash and shell emitters, the
 *  trigger and the magazine. */
function gunMeshes(weaponNode) {
  const out = [];
  weaponNode.traverse(obj => {
    if (!obj.isMesh || obj.isSkinnedMesh || !obj.geometry?.attributes?.position) return;
    if (/^e_|^em_|shell|muzz|flash|glow|trigger|maga|mag$|mag_|clip|load|drum|belt|round|bullet/i.test(obj.name)) return;
    out.push(obj);
  });
  return out;
}

/**
 * The gun's sights in the grip's frame: `{ front, rear }` (Vector3s), or
 * null. Fixed geometry, measured once per rig.
 */
function sightsOf(hw) {
  const cached = hw.rig.userData.adsSights;
  if (cached !== undefined) return cached;
  const grip = hw.weaponNode;
  const meshes = gunMeshes(grip);
  let sights = null;
  if (meshes.length) {
    grip.updateMatrixWorld(true);
    _inv.copy(grip.matrixWorld).invert();
    const pts = [];
    let zMin = Infinity, zMax = -Infinity;
    for (const mesh of meshes) {
      _rel.copy(_inv).multiply(mesh.matrixWorld);
      const pos = mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        _v.fromBufferAttribute(pos, i).applyMatrix4(_rel);
        pts.push([_v.x, _v.y, _v.z]);
        if (_v.z < zMin) zMin = _v.z;
        if (_v.z > zMax) zMax = _v.z;
      }
    }
    const len = zMax - zMin;
    // The centreline: where the barrel's front is, across.
    let cx = 0, n = 0;
    for (const p of pts) if (p[2] - zMin < 0.05 * len) { cx += p[0]; n++; }
    cx = n ? cx / n : 0;
    // The post is a thin blade on the centreline; the ears that guard it
    // (the No.4's, 5-8 mm either side) stand higher. The blade first, then
    // anything near the line for a gun whose post is not that thin.
    let front = null;
    for (const width of [ADS.postWidth, ADS.centreline]) {
      for (const p of pts) {
        if (p[2] - zMin > ADS.frontBand * len || Math.abs(p[0] - cx) > width) continue;
        if (!front || p[1] > front[1]) front = p;
      }
      if (front) break;
    }
    let rear = null;
    if (front) {
      let best = -Infinity;
      for (const p of pts) {
        const back = p[2] - front[2];
        // A pistol has no stock: its rear sight is at the very back.
        if (back < ADS.rearMin || (p[2] - zMin) > (len < ADS.pistolLength ? 1.01 : ADS.rearLimit) * len) continue;
        if (Math.abs(p[0] - cx) > ADS.centreline * 2) continue;
        const slope = (p[1] - front[1]) / back;
        if (slope > best) { best = slope; rear = p; }
      }
    }
    if (front && rear && len > 0.1) {
      sights = {
        front: new THREE.Vector3(cx, front[1], front[2]),
        rear: new THREE.Vector3(cx, rear[1], rear[2]),
      };
    }
  }
  hw.rig.userData.adsSights = sights;
  return sights;
}

/** The tuning row for `hw`, or an empty one. */
function tuneOf(hw) {
  return ADS.tune[hw.rigFile] ?? ADS.tune[hw.name] ?? {};
}

/**
 * After the rig is placed at `hw.pos` for the frame (`hand-fire.js`): turn and
 * move it so the sights line up, by the eased share `hw.adsShare`. `want` is
 * whether this frame aims down the sights.
 */
export function applyAds(hw, want) {
  // Not aiming and not easing out of it: the rig is retail's, untouched.
  if (!want && !hw.adsShare) return;
  if (!hw.rig?.quaternion || !hw.weaponNode) return;
  const target = want ? 1 : 0;
  hw.adsShare = (hw.adsShare ?? 0) + (target - (hw.adsShare ?? 0)) * ADS.ease;
  if (hw.adsShare < 0.002) {
    hw.adsShare = 0; hw.rig.quaternion.identity(); hw.adsFix = null;
    hw.rig.updateMatrixWorld(true);
    return;
  }
  const sights = sightsOf(hw);
  if (!sights) return;
  const tune = tuneOf(hw);
  // The grip in the rig's frame, with the rig unturned (no feedback from
  // last frame's correction): its rotation and where the post is.
  hw.rig.quaternion.identity();
  hw.rig.updateMatrixWorld(true);
  _m.copy(_inv.copy(hw.rig.matrixWorld).invert()).multiply(hw.weaponNode.matrixWorld);
  _m.decompose(_pos, _qg, _scl);
  // The aim frame in the grip's own space: back along the sight line (+z,
  // as the camera's), up the grip's +y made square to it.
  _z.subVectors(sights.rear, sights.front);
  _z.y -= tune.notch ?? ADS.notch;
  _z.normalize();
  if (tune.pitch) _z.applyAxisAngle(_x.set(1, 0, 0), -tune.pitch);
  _y.set(0, 1, 0).addScaledVector(_z, -_z.y).normalize();
  _x.crossVectors(_y, _z).normalize();
  _rel.makeBasis(_x, _y, _z);
  _qa.setFromRotationMatrix(_rel);
  // The rig's turn that brings that frame onto the camera's.
  _qr.copy(_qg).multiply(_qa).invert();
  // Where the post then is, and the rig's place that puts it on the centre.
  _f.copy(sights.front).applyMatrix4(_m).applyQuaternion(_qr);
  const fx = -_f.x + (tune.right ?? 0), fy = -_f.y + (tune.up ?? 0);
  const fix = hw.adsFix ?? (hw.adsFix = { q: _qr.clone(), x: fx, y: fy });
  fix.q.slerp(_qr, ADS.follow);
  fix.x += (fx - fix.x) * ADS.follow;
  fix.y += (fy - fix.y) * ADS.follow;
  const s = hw.adsShare;
  hw.rig.quaternion.copy(_q.identity().slerp(fix.q, s));
  hw.rig.position.x += (fix.x - hw.rig.position.x) * s;
  hw.rig.position.y += (fix.y - hw.rig.position.y) * s;
  if (tune.back) hw.rig.position.z += tune.back * s;
  // The muzzle's flash, casing and sparks read the gun's matrices before the
  // next render: they must see it where it is drawn, not where it was measured.
  hw.rig.updateMatrixWorld(true);
}

/** For the checks: the sights `applyAds` uses for `hw`, in the grip's frame. */
export function adsSightsOf(hw) {
  return hw?.rig && hw.weaponNode ? sightsOf(hw) : null;
}
