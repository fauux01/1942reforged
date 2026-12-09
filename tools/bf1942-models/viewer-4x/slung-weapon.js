// Local mod (features/slung-primary): the kit's primary slung on a soldier's
// back while another item is in his hands. The engine draws nothing there --
// a man who raised his knife or a grenade simply lost his rifle until he
// raised it again. The third-person bodies are built per (soldier, weapon in
// hand) pose (`foot-body.js`, `bot-visuals.js`, `netcode-render.js`), so a
// body holding anything but the primary gets a copy of the primary's weapon
// node, taken from that pair's cached pose, hung under `Bip01 Spine2`: the
// bone the kits' `backpack` hangs on, so the gun keeps its place beside the
// pack in every stance. The copy appears with the body that holds the new
// item, which is the moment the item comes to hand, and goes with it.
//
// The placement is in the spine's own frame, which every soldier shares
// (Bip01: X up the spine, Y out of the chest, Z to his left), and the
// weapon's model frame, which every weapon shares (barrel along -Z, top +Y,
// read off the MG 42 in hand on El Alamein): diagonally across his back on a
// man with no pack, upright beside the pack on one who wears it (`SLING`).

import * as THREE from './vendor/three.module.js';
import { boneKey } from './skeleton-hit.js';
import { weaponNodeOf } from './soldier-dress.js';

/** The userData mark on a slung copy, whose nodes `weaponNodeOf`
 *  (`soldier-dress.js`) passes over: the gun in hand is never the one slung. */
export const SLUNG = 'slungWeapon';

/** The sling, in `Bip01 Spine2`'s frame (metres, radians; X up the spine,
 *  Y out of his chest, Z to his left). Exported so a check can move it live.
 *
 *  Whatever is slung stays between his belt and his head: `waist` and `crown`
 *  are how far down and up the spine its ends may reach. A gun that hung
 *  lower followed his leaning torso out behind his legs: the first build hung
 *  every gun at one height, and a running Soviet's 1.5 m bazooka ended at his
 *  knees, 0.4 m behind them (the owner, 2026-11-28: "the bazooka is still
 *  floating outwards from the back"). So a longer item leans further across
 *  his back (`leanFor`).
 *
 *  - `bare`: diagonally across the middle of his back, muzzle over his right
 *    shoulder and stock toward his left hip, the gun's top face on his coat
 *    (0.11-0.14 m behind the bone, the German assault's skinned body on
 *    Berlin). At least `lean`, more for a longer gun. A tube past
 *    `besideMax` stands upright there instead, foot at his belt.
 *  - `beside`: with a pack, anything stands upright `gap` to the right of
 *    the pack's own box, raised if it would hang below his belt.
 *
 *  The first build put every man beside a pack and a man with no pack wore
 *  his gun beside his arm (the owner, 2026-11-28: "the gun is kinda
 *  floating"). */
export const SLING = {
  bone: 'Bip01 Spine2',
  packBone: 'backpack',
  waist: -0.5,
  crown: 0.45,
  bare: { at: [-0.05, -0.11, -0.03], lean: 0.45 },
  beside: { x: -0.12, y: -0.1, gap: 0.05, lean: 0.1 },
  besideMax: 1.3,
};

/** Items that are never slung: the primary is one of these on kits whose
 *  slot 3 is not a gun on a sling. */
const NOT_SLUNG = /^(knife|binoculars|.*medpack|.*wrench|.*explosive|.*detonator|.*mine|.*grenade|.*shovel)/i;

/** Whether a body holding `held` wears `primary` on its back. */
export function slingWanted(held, primary) {
  if (!primary || !held) return false;
  if (String(held).toLowerCase() === String(primary).toLowerCase()) return false;
  return !NOT_SLUNG.test(primary);
}

/** The bone named `name` under `root`, spaces or underscores (GLTFLoader
 *  turns the Biped's spaces into underscores on a monolithic pose). */
function boneOf(root, name) {
  const want = boneKey(name);
  let found = null;
  root.traverse(obj => { if (!found && boneKey(obj.name) === want) found = obj; });
  return found;
}

/** Each body's slung copy -- `{ holder, centre, length, half, packBone,
 *  packKey }` -- so the frame can show, hide and re-place it without a walk of
 *  the body (`showSling`). */
const HUNG = new WeakMap();

/** The kit parts hung on `bone` (`soldier-dress.js` marks its clones
 *  `kitPart`): his pack, if any. */
function packParts(bone) {
  return bone?.children?.filter(c => c.userData?.kitPart) ?? [];
}

const _pm = new THREE.Matrix4();
const _pinv = new THREE.Matrix4();
const _pb = new THREE.Box3();

/** The pack's box in the sling bone's frame, or null with no pack. The pack
 *  hangs on a child of that bone, so the box holds in every pose. */
function packBox(spine, parts) {
  if (!parts.length) return null;
  spine.updateMatrixWorld(true);
  _pinv.copy(spine.matrixWorld).invert();
  const box = new THREE.Box3();
  for (const part of parts) {
    part.traverse(obj => {
      if (!obj.isMesh || !obj.geometry) return;
      if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
      box.union(_pb.copy(obj.geometry.boundingBox).applyMatrix4(_pm.multiplyMatrices(_pinv, obj.matrixWorld)));
    });
  }
  return box.isEmpty() ? null : box;
}

/** The lean from the spine that keeps an item `length` long, centred at
 *  `x` up the spine, between `SLING.waist` and `SLING.crown`; at least
 *  `least`. */
export function leanFor(length, x, least, sling = SLING) {
  const half = length / 2;
  const room = Math.min(x - sling.waist, sling.crown - x);
  if (half <= room) return least;
  return Math.max(least, Math.acos(Math.max(0, Math.min(1, room / half))));
}

/** Where `entry`'s item goes for a man wearing `pack` (his pack's box in the
 *  bone's frame) or none: `{ at, tilt }`. Exported for the node test. */
export function slingSpot(length, pack, sling = SLING) {
  if (!pack) {
    const at = sling.bare.at;
    // A tube (past `besideMax`) stands up his back as it stands beside a
    // pack, its foot at his belt and its muzzle over his head: laid
    // diagonally between belt and head it leaned 50 degrees, and its ends
    // stood half a metre out past his sides (reported as floating on the
    // US, Marine and Soviet men, 2026-12-09; the upright German and British
    // ones looked right).
    if (length > sling.besideMax) {
      const tilt = sling.beside.lean;
      return { at: [Math.max(at[0], sling.waist + (length / 2) * Math.cos(tilt)), at[1], at[2]], tilt, upright: true };
    }
    return { at: [...at], tilt: leanFor(length, at[0], sling.bare.lean, sling) };
  }
  // Every item stands beside a pack (the Panzerschreck's rocket frame first,
  // 2026-11-30, when lying across it stuck out too far). A tube laid diagonally over the pack
  // touched it in the middle alone, its ends 0.15 to 0.3 m off his
  // shoulder and hip (2026-12-09).
  {
    const b = sling.beside;
    const tilt = b.lean;
    // Raised until its foot is at his belt.
    const x = Math.max(b.x, sling.waist + (length / 2) * Math.cos(tilt));
    // Against the pack's right side: 0.05 m out from the engineer's pack
    // left the K98 touching it and clear of it (El Alamein, Berlin).
    const z = pack.min.z - b.gap;
    return { at: [x, b.y, z], tilt, beside: true };
  }
}

/** Put `entry`'s holder where its item goes for the pack he wears now. */
function place(entry, parts, sling = SLING) {
  const spot = slingSpot(entry.length, packBox(entry.holder.parent ?? entry.spine, parts), sling);
  const q = slingQuaternion(spot);
  entry.holder.quaternion.copy(q);
  // The box's middle (and its top face) at the sling point.
  entry.holder.position.fromArray(spot.at).sub(entry.centre.clone().applyQuaternion(q));
  entry.packKey = parts.length ? parts : null;
  entry.spot = spot;
}

/** Whether the pack he wears is not the one the item was placed for. */
function packChanged(entry, parts) {
  const had = entry.packKey;
  if (!had) return parts.length > 0;
  return had.length !== parts.length || had.some((p, i) => p !== parts[i]);
}

/**
 * Show or hide `root`'s slung copy with the weapon in his hands: wherever a
 * body puts its weapon away (`c_AsmHideWeapon`: the swim, the ladder, the
 * free fall, a death) the gun on his back goes too, as it would off a dead
 * man whose kit lies on the ground as a pickup.
 */
export function showSling(root, on) {
  const entry = root ? HUNG.get(root) : null;
  if (!entry?.holder.parent) return;
  entry.holder.visible = !!on;
  // The kit is dressed after the body is built, so the pack can arrive (or
  // go, with a kit picked up off the ground) after the gun was hung.
  const parts = packParts(entry.packBone);
  if (packChanged(entry, parts)) place(entry, parts);
}

/** Take a slung copy off `root`. */
export function unsling(root) {
  if (!root) return;
  HUNG.delete(root);
  const off = [];
  root.traverse(obj => { if (obj.userData?.[SLUNG]) off.push(obj); });
  for (const obj of off) obj.parent?.remove(obj);
}

/** The slung copy on `root`, or null. */
export function slungOf(root) {
  let found = null;
  root?.traverse(obj => { if (!found && obj.userData?.[SLUNG]) found = obj; });
  return found;
}

const _box = new THREE.Box3();
const _mesh = new THREE.Box3();
const _m = new THREE.Matrix4();
const _inv = new THREE.Matrix4();

/** The weapon's box in its own frame, every mesh under it. */
function modelBox(node) {
  node.updateMatrixWorld(true);
  _inv.copy(node.matrixWorld).invert();
  _box.makeEmpty();
  node.traverse(obj => {
    if (!obj.isMesh || !obj.geometry) return;
    if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
    _mesh.copy(obj.geometry.boundingBox).applyMatrix4(_m.multiplyMatrices(_inv, obj.matrixWorld));
    _box.union(_mesh);
  });
  return _box.isEmpty() ? null : _box.clone();
}

/** The sling's rotation in the bone's frame: the weapon's -Z (muzzle) up the
 *  spine leaning toward his right, its +Y (top) against his back. */
export function slingQuaternion(sling = { tilt: SLING.bare.lean }) {
  const muzzle = new THREE.Vector3(Math.cos(sling.tilt), 0, -Math.sin(sling.tilt));
  const z = muzzle.clone().negate();
  // Top toward his chest, so the top of the gun lies against the back.
  let y = new THREE.Vector3(0, 1, 0);
  y.applyAxisAngle(muzzle, sling.roll ?? 0);
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  y = new THREE.Vector3().crossVectors(z, x).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/**
 * Hang a copy of `weaponNode` (a weapon's node out of a cached pose) under
 * `root`'s spine bone. Shares the source's geometry and materials, like every
 * other figure cloned from the cache; the muzzle flashes are left off. Null
 * when the figure has no such bone.
 */
export function hangSling(root, weaponNode, name, sling = SLING) {
  unsling(root);
  const bone = boneOf(root, sling.bone);
  if (!bone || !weaponNode) return null;
  const copy = weaponNode.clone(true);
  copy.position.set(0, 0, 0);
  copy.quaternion.identity();
  copy.scale.set(1, 1, 1);
  const flashes = [];
  copy.traverse(obj => {
    if (/muzzle|flash|fire_?point/i.test(obj.name) || obj.userData?.additive
        || obj.material?.userData?.additive) flashes.push(obj);
  });
  for (const obj of flashes) obj.parent?.remove(obj);
  copy.traverse(obj => {
    // The carried MG 42's hold (`mg42-hold.js`) finds its left hand's place,
    // the bipod's legs and the drum by these marks anywhere under the body:
    // on the slung copy they pulled the left hand round to the back and
    // spread the legs on a prone man. The copy is the gun at rest. The
    // PPSh-41's hold (`ppsh-hold.js`, `ppshHold`) the same.
    for (const key of Object.keys(obj.userData ?? {})) {
      if (/^(mg42|ppsh)/i.test(key)) delete obj.userData[key];
    }
  });
  // The gun itself is shown; its parts keep the visibility the pose gave
  // them. Its shadow is the page's to flag (`gfx-lab.js` `flagCasters`), as a
  // kit part's is.
  copy.visible = true;
  const holder = new THREE.Group();
  holder.name = `${name} slung`;
  holder.userData[SLUNG] = name;
  holder.add(copy);
  const box = modelBox(copy);
  const centre = box ? box.getCenter(new THREE.Vector3()) : new THREE.Vector3();
  // The face against his back is the gun's top.
  if (box) centre.y = box.max.y;
  const length = box ? box.max.z - box.min.z : 1;
  const entry = { holder, centre, length, spine: bone, packBone: boneOf(root, sling.packBone), packKey: null };
  bone.add(holder);
  place(entry, packParts(entry.packBone), sling);
  HUNG.set(root, entry);
  return holder;
}

/**
 * Sling `primary` on `root` when it holds `held`, from `poses`' pair of
 * (`soldier`, `primary`): `pose(soldier, weapon)` resolving to
 * `{ scene, weaponName }` (`pose-compose.js`). `current()` says whether
 * `root` is still the body to dress once the pose has loaded; `shade`, the
 * page's shading for a new figure. Resolves to the slung copy or null.
 */
export async function slingPrimary({ root, poses, soldier, held, primary, current = () => true, shade = null }) {
  if (!root) return null;
  if (!slingWanted(held, primary) || !soldier) { unsling(root); return null; }
  const have = slungOf(root);
  if (have?.userData?.[SLUNG] === primary) return have;
  let pair = null;
  try { pair = await poses.pose(soldier, primary); } catch { pair = null; }
  if (!pair?.scene || !current()) return null;
  const node = weaponNodeOf(pair.scene, pair.weaponName ?? primary, primary);
  if (!node) return null;
  const hung = hangSling(root, node, primary);
  if (hung && shade) shade(hung);
  return hung;
}
