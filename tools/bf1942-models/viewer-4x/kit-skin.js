// Local mod (features/german-field-gear): a kit part skinned to the wearer's
// own bones. A part rigged in Blender on the BF1942 Biped (the owner's MG 42
// ammunition belt, `split_field_gear.py` `RIGGED`) carries a skinned mesh
// whose joints are named as every soldier's bones are. Here the mesh is
// bound to the wearer's bones of those names, with the file's own inverse
// bind matrices: each vertex follows its bones as the body moves, through
// every clip, stance and the ragdoll, instead of riding one bone.
//
// The file's bind pose need not match the wearer's: an inverse bind matrix
// takes a vertex into its joint's own frame, which is the same Biped bone on
// every soldier.

import * as THREE from './vendor/three.module.js';

const IDENTITY = new THREE.Matrix4();

/** The nodes under `root` by name (GLTFLoader's names: spaces as `_`), a
 *  bone first where a name is taken twice. The Biped's joints include
 *  `Spine Root`, which is not named `Bip01`. Kit parts are left out: their
 *  own nodes must not stand in for the body's. */
function bonesByName(root) {
  const out = new Map();
  const walk = o => {
    if (o.userData?.kitSlot) return;
    if (o.name && (!out.has(o.name) || (o.isBone && !out.get(o.name).isBone))) out.set(o.name, o);
    for (const c of o.children) walk(c);
  };
  walk(root);
  return out;
}

/**
 * `node`'s materials made solid and lit, in place (copies of its own, so the
 * shared part keeps its own): a part whose extract marked its main material
 * blended and unlit (Secret Weapons' elite packs, `bacpac_ss_ger_DC`: the
 * owner, 2026-11-30, "the medic backpack from secret weapons is transparent
 * and shiny?"). The texture's alpha there is not coverage.
 */
export function makeOpaque(node) {
  node.traverse(o => {
    if (!o.isMesh) return;
    const fix = m => {
      if (!m || (!m.transparent && !m.isMeshBasicMaterial)) return m;
      const out = new THREE.MeshStandardMaterial({
        name: m.name, map: m.map ?? null, color: m.color?.clone?.() ?? new THREE.Color(1, 1, 1),
        side: m.side, roughness: 0.85, metalness: 0, transparent: false, depthWrite: true,
      });
      out.userData = { ...m.userData };
      return out;
    };
    o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material);
  });
  return node;
}

/**
 * A copy of `source`'s skinned meshes bound to `root`'s bones, in a group to
 * add anywhere under `root` (the binding cancels the group's own place).
 * Null when `source` has no skinned mesh or `root` lacks one of its joints.
 */
export function skinOnto(root, source) {
  if (!root || !source) return null;
  const bones = bonesByName(root);
  const group = new THREE.Group();
  group.name = `${source.name || 'part'} (skinned)`;
  let any = false;
  let missing = null;
  source.traverse(m => {
    if (!m.isSkinnedMesh || missing) return;
    const list = m.skeleton.bones.map(b => bones.get(b.name));
    const gap = list.findIndex(b => !b);
    if (gap >= 0) { missing = m.skeleton.bones[gap].name; return; }
    const mesh = new THREE.SkinnedMesh(m.geometry, m.material);
    mesh.name = m.name;
    mesh.userData = { ...m.userData };
    mesh.bind(new THREE.Skeleton(list, m.skeleton.boneInverses.map(x => x.clone())), IDENTITY);
    mesh.frustumCulled = false;
    mesh.castShadow = m.castShadow;
    mesh.receiveShadow = m.receiveShadow;
    group.add(mesh);
    any = true;
  });
  if (missing) {
    console.warn(`kit-skin: no bone ${missing} on the wearer`);
    return null;
  }
  return any ? group : null;
}

/** A part copied with `clone` keeps any skin inside it on the source's
 *  bones: bind each to the copy's own bones of the same name. */
export function ownSkins(node) {
  const named = new Map();
  node.traverse(o => { if (o.isBone && !named.has(o.name)) named.set(o.name, o); });
  node.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const own = o.skeleton.bones.map(b => named.get(b?.name));
    if (own.every(Boolean) && own[0] !== o.skeleton.bones[0]) {
      o.bind(new THREE.Skeleton(own, o.skeleton.boneInverses), o.bindMatrix);
    }
  });
}
