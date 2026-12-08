// Local mod (the owner, 2026-11-24; features/tank-sight, "The new
// bazooka"): the owner's M1 bazooka (`models/weapons/m1-bazooka.glb`, made
// in Blender from the game's own `Bazooka.glb`) in place of the old one,
// everywhere the bazooka is drawn: the player's first-person rigs
// (`viewmodels/<Soldier>__Bazooka.fp.glb`), the soldiers' and bots' held
// weapon and a dropped kit. The owner: "this one has a proper sight with 3
// set ranges".
//
// Every page loader goes through `shared-textures.js` `shareTextures`, which
// registers this as a GLTFLoader plugin: after any glb loads, a scene that
// holds the bazooka (its `BazookaComplex` mesh) is grafted before the page
// sees it:
//   - `BazookaComplex` and `BazookaTrigger` take the owner's geometry (all
//     three files share one frame: the game's 3P and 1P bazooka bodies are
//     vertex for vertex the same, and the owner's model is built on them)
//     and keep the game's material, whose texture is the 2048 px upscale of
//     the owner's 512 px atlas; the new parts wear it too;
//   - the owner's `sight` (the front sight: a frame with bars for 100, 200
//     and 300 m) and `sight-eye` (the rear peep) hang off the `Bazooka`
//     node at their own places.
// The rocket, the trigger's node, the emitters and every extra (the
// FireArms data) stay the game's. `?newbazooka=0` keeps the old one.

import { GLTFLoader } from './glb-loader.js';

export const WEAPON_GRAFT = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('newbazooka') !== '0',
  grafts: [
    {
      /** The mesh that says this scene holds the weapon. */
      marker: 'BazookaComplex',
      /** The node the extra parts hang off. */
      root: 'Bazooka',
      file: 'models/weapons/m1-bazooka.glb',
      /** Meshes whose geometry and material are replaced. */
      replace: ['BazookaComplex', 'BazookaTrigger'],
      /** The owner's own parts, added under `root`. */
      add: ['sight', 'sight-eye'],
    },
  ],
};

const sources = new Map();   // file -> Promise<scene | null>

function sourceOf(file) {
  if (!sources.has(file)) {
    const url = typeof location !== 'undefined' ? new URL(file, location.href).href : file;
    sources.set(file, new GLTFLoader().loadAsync(url).then(g => g.scene).catch(err => {
      console.warn('weapon graft:', file, err);
      return null;
    }));
  }
  return sources.get(file);
}

function byName(scene, name) {
  let found = null;
  scene.traverse(o => { if (!found && o.name === name) found = o; });
  return found;
}

/** Graft `scene` (a loaded glb's) where it holds a weapon in `grafts`. */
export async function graftWeapons(scene) {
  if (!WEAPON_GRAFT.on || !scene) return;
  for (const g of WEAPON_GRAFT.grafts) {
    const targets = [];
    scene.traverse(o => { if (o.isMesh && o.name === g.marker && !o.userData.weaponGraft) targets.push(o); });
    if (!targets.length) continue;
    const src = await sourceOf(g.file);
    if (!src) continue;
    for (const marker of targets) {
      // The weapon's own subtree: the nearest `root` above the marker.
      let root = marker.parent;
      while (root && root.name !== g.root) root = root.parent;
      const within = root ?? marker.parent;
      for (const name of g.replace) {
        const from = byName(src, name);
        let to = null;
        within.traverse(o => { if (!to && o.isMesh && o.name === name) to = o; });
        if (!from?.isMesh || !to) continue;
        // The geometry only: the game's material stays, its texture the
        // 2048 px upscale of the same atlas (the owner's file carries the
        // original 512 px picture, and the new parts are mapped onto it).
        to.geometry = from.geometry;
        to.userData.weaponGraft = g.file;
      }
      for (const name of g.add) {
        if (within.getObjectByName(name)) continue;
        const from = byName(src, name);
        if (!from) continue;
        const part = from.clone(true);
        part.traverse(o => {
          if (o.isMesh) {
            // The weapon's own (game) material, as the body wears it.
            const body = marker.material;
            o.material = Array.isArray(body) ? body[0] : body;
            o.castShadow = marker.castShadow; o.receiveShadow = marker.receiveShadow;
            o.layers.mask = marker.layers.mask;
            o.renderOrder = marker.renderOrder;
          }
        });
        part.userData.weaponGraft = g.file;
        within.add(part);
      }
      marker.userData.weaponGraft = g.file;
    }
  }
}

/** A GLTFLoader plugin: the graft after each glb's scene is built. */
export function graftOnLoad(loader) {
  if (!loader || loader.__weaponGraft) return loader;
  loader.__weaponGraft = true;
  loader.register(() => ({
    name: 'local_weapon_graft',
    afterRoot(result) { return graftWeapons(result?.scene); },
  }));
  return loader;
}
