// Drives `viewer-4x/slung-weapon.js` outside a browser and prints one JSON
// blob. `tests/test_slung_weapon.py` copies the module and its imports in, and
// the vendored three.js beside them.
//
// No glb is parsed: a body is a Biped spine built out of three.js bones at the
// spine's real axes (X up the back, Y out of the chest, Z to his left), and a
// weapon is a box along -Z the way the published weapons are modelled. What is
// under test is where the copy lands and what it carries.

import * as THREE from './vendor/three.module.js';
import { SLING, SLUNG, hangSling, leanFor, showSling, slingPrimary, slingSpot, slingWanted, slungOf, unsling } from './slung-weapon.js';

const out = {};
const r = n => Math.round(n * 1000) / 1000;
const v3 = v => [r(v.x), r(v.y), r(v.z)];

/** A soldier standing at the origin facing +Z: root, pelvis, Spine2 with its
 *  Biped axes (local X = world up, local Y = world forward, local Z = his left,
 *  world +X for a man facing +Z). Spine2 1.35 m up, as on El Alamein. */
function body(underscores = true) {
  const root = new THREE.Group();
  root.name = 'GermanDesertSoldier_holding_KnifeAxis';
  const name = n => (underscores ? n.replace(/ /g, '_') : n);
  const spine = new THREE.Bone();
  spine.name = name('Bip01 Spine2');
  spine.position.set(0, 1.35, 0);
  spine.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
  root.add(spine);
  // The bone a kit's pack hangs on (`soldier-dress.js`), 0.1 m behind Spine2.
  const pack = new THREE.Bone();
  pack.name = name('backpack');
  pack.position.set(0, -0.1, 0);
  spine.add(pack);
  // The hand weapon, which must stay what it was.
  const knife = new THREE.Group();
  knife.name = 'KnifeAxis';
  spine.add(knife);
  return root;
}

/** A weapon: 1.2 m along -Z (muzzle at -0.68, stock at +0.52), with a
 *  flash under it and the carried MG 42's hold marks. */
function weapon(name = 'MG42LMG') {
  const node = new THREE.Group();
  node.name = name;
  node.position.set(0.3, 0.2, 0.1);   // where it sat in the hand: not copied
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.2, 1.2), new THREE.MeshBasicMaterial());
  gun.position.set(0, 0, -0.08);
  gun.name = `${name}Complex`;
  const leg = new THREE.Group();
  leg.userData.mg42Leg = 'left';
  leg.userData.spread = [0, 0, 0.5, 0.87];
  const hand = new THREE.Group();
  hand.name = `${name}_left_hand`;
  hand.userData.mg42Hold = 'leftHand';
  leg.add(hand);
  gun.add(leg);
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), new THREE.MeshBasicMaterial());
  flash.name = `${name}_muzzle_1`;
  flash.visible = false;
  node.add(gun, flash);
  return node;
}

// Which items wear the primary on the back.
out.wanted = {
  knife: slingWanted('KnifeAxis', 'MG42LMG'),
  pistol: slingWanted('WalterP38', 'MG42LMG'),
  same: slingWanted('MG42LMG', 'MG42LMG'),
  sameCase: slingWanted('mg42lmg', 'MG42LMG'),
  noPrimary: slingWanted('KnifeAxis', null),
  binoculars: slingWanted('Binoculars', 'Kar98Sniper'),
  medpackPrimary: slingWanted('KnifeAxis', 'Medpack'),
};

// Hung on a body with underscored bone names (a monolithic pose).
{
  const root = body(true);
  const hung = hangSling(root, weapon(), 'MG42LMG');
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(hung);
  const muzzle = new THREE.Vector3(0, 0, -1).transformDirection(hung.children[0].matrixWorld);
  const top = new THREE.Vector3(0, 1, 0).transformDirection(hung.children[0].matrixWorld);
  const marks = [];
  hung.traverse(o => { for (const k of Object.keys(o.userData)) if (/^mg42/.test(k)) marks.push(k); });
  const names = [];
  hung.traverse(o => names.push(o.name));
  out.hung = {
    parent: hung.parent?.name,
    name: hung.name,
    mark: hung.userData[SLUNG],
    centre: v3(box.getCenter(new THREE.Vector3())),
    size: v3(box.getSize(new THREE.Vector3())),
    muzzle: v3(muzzle),
    top: v3(top),
    marks,
    flash: names.some(n => /muzzle/.test(n)),
    knifeKept: !!root.getObjectByName('KnifeAxis'),
    slungOf: slungOf(root) === hung,
  };
  // A pack dressed onto the body after the gun was hung (the kit loads
  // second): the next frame moves the gun beside it, and back off it.
  const where = () => { root.updateMatrixWorld(true); return v3(new THREE.Box3().setFromObject(hung).getCenter(new THREE.Vector3())); };
  const muzzleNow = () => v3(new THREE.Vector3(0, 0, -1).transformDirection(hung.children[0].matrixWorld));
  const packBone = root.getObjectByName('backpack');
  // An engineer's pack: 0.55 m tall, 0.27 deep, 0.37 across, on its bone.
  const part = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.27, 0.37), new THREE.MeshBasicMaterial());
  part.userData.kitPart = true;
  packBone.add(part);
  showSling(root, true);
  out.packed = { centre: where(), muzzle: muzzleNow() };
  packBone.remove(part);
  showSling(root, true);
  out.unpacked = { centre: where() };
  // Put away with the weapon in hand (a swim, a death), and back.
  showSling(root, false);
  const hidden = hung.visible;
  showSling(root, true);
  out.shown = { hidden, back: hung.visible };
  // A second hang replaces, never stacks.
  hangSling(root, weapon(), 'MG42LMG');
  let count = 0;
  root.traverse(o => { if (o.userData[SLUNG]) count++; });
  out.rehangCount = count;
  unsling(root);
  out.afterUnsling = slungOf(root);
  showSling(root, false);   // nothing slung: nothing to do
  showSling(null, false);
}

// Spaced bone names (a recipe-composed rig) find the same bone.
{
  const root = body(false);
  out.spacedParent = hangSling(root, weapon('Kar98k'), 'Kar98k')?.parent?.name ?? null;
  out.noBone = hangSling(new THREE.Group(), weapon(), 'MG42LMG');
}

// The async path: a pose cache hands back the primary's pair; a body that is
// no longer current is left alone; holding the primary takes the copy off.
{
  const pair = { scene: (() => { const g = new THREE.Group(); g.add(weapon()); return g; })(), weaponName: 'MG42LMG' };
  const asked = [];
  const poses = { pose: async (soldier, w) => { asked.push(`${soldier}|${w}`); return pair; } };
  const root = body(true);
  const a = await slingPrimary({ root, poses, soldier: 'GermanDesertSoldier', held: 'KnifeAxis', primary: 'MG42LMG' });
  const again = await slingPrimary({ root, poses, soldier: 'GermanDesertSoldier', held: 'WalterP38', primary: 'MG42LMG' });
  out.async = { hung: !!a, parent: a?.parent?.name, asked: [...asked], kept: again === a };
  const stale = body(true);
  out.async.stale = await slingPrimary({ root: stale, poses, soldier: 'GermanDesertSoldier',
    held: 'KnifeAxis', primary: 'MG42LMG', current: () => false });
  await slingPrimary({ root, poses, soldier: 'GermanDesertSoldier', held: 'MG42LMG', primary: 'MG42LMG' });
  out.async.offWhenHeld = slungOf(root);
  out.async.sourceIntact = !!pair.scene.getObjectByName('MG42LMG_muzzle_1');
}

// Where each length goes, with no pack and with the engineer's pack (its box
// in Spine2's frame as measured on El Alamein).
{
  const pack = new THREE.Box3(new THREE.Vector3(-0.21, -0.32, -0.2), new THREE.Vector3(0.34, -0.05, 0.17));
  out.spots = {
    bare094: slingSpot(0.94, null), bare122: slingSpot(1.22, null), bare154: slingSpot(1.54, null),
    beside110: slingSpot(1.1, pack), beside122: slingSpot(1.22, pack), tube154: slingSpot(1.54, pack),
  };
  out.leanShort = leanFor(0.5, -0.05, 0.45);
}

out.sling = SLING;
console.log(JSON.stringify(out));
