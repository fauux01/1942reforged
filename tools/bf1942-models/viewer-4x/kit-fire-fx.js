// Local mod (features/m2-flamethrower): the Kit Inspector's FIRE button with
// the map's look. Before this the page fired its rounds and drew almost
// nothing: no effect library (so no muzzle flash, smoke or casing), and a
// bullet at 1,000 m/s is gone in a frame. Every class's weapon now flashes
// and smokes from its muzzle, and the M2 pours its stream
// (flame-stream.js, blast-fx.js), lands on a floor at the figure's feet and
// leaves its gel burning there.
//
// A pose file carries the gun's FireArms but not its flash bundles, so the
// flash comes off the weapon's own glb, as a bot's does on the map
// (bot-rounds.js `flashBody`): an invisible copy laid on the held gun each
// round, its bundles played.
//
// What the map has and this leaves out: the level's light on the flashes
// (combat-light.js patches the level's materials), the impact bundles a
// round's material pairs with (the damage tables), sound.

import { EffectLibrary, EffectPlayer } from './effects.js';
import { createBlastFx } from './blast-fx.js';
import { createFlameStream } from './flame-stream.js';
import { createFlameNozzle } from './flame-nozzle.js';
import * as THREE from './vendor/three.module.js';
import { clone as skeletonClone } from './vendor/utils/SkeletonUtils.js';
import { chainOnShot } from './fire-state.js';
import { hideDrawnWeapon } from './net-remote-rounds.js';
import { modelFileStem } from './model-file.js';
import { loadFirst, modelUrls } from './pose-bases.js';

/** A flat floor at `y` for the rounds to strike (world-collider.js's `cast`). */
export function floorCollider(y = 0) {
  const hit = { t: 0, x: 0, y, z: 0, nx: 0, ny: 1, nz: 0, dx: 0, dy: 0, dz: 0,
                material: 0, owner: -1, triangle: -1, kind: 'terrain' };
  return {
    waterLevel: null,
    statics: null,
    cast(ox, oy, oz, dx, dy, dz, maxDist) {
      if (!(dy < 0) || oy < y) return null;
      const t = (oy - y) / -dy;
      if (t > maxDist) return null;
      Object.assign(hit, { t, x: ox + dx * t, y, z: oz + dz * t, dx, dy, dz });
      return hit;
    },
  };
}

/** `page`: `scene`, `camera`, `renderer`, `guns` (GunFire), `loader`,
 *  `mapsBase` (the mod's maps tree, for `_shared/effects.glb`),
 *  `modelsBase()` (for the weapons' own glbs), `held()` (the weapon's name). */
export function createKitFireFx(page) {
  const { scene, camera, renderer, guns } = page;
  const effects = new EffectPlayer({ scene, camera });
  guns.effects = effects;
  EffectLibrary.load(`${page.mapsBase}/_shared/effects.glb`, page.loader)
    .then(library => { effects.library = library; })
    .catch(err => console.warn('kit fire: effects library unavailable', err));
  const blastFx = createBlastFx({
    scene, camera, renderer, groundHeight: () => 0, waterLevel: () => null,
    wind: () => null, timeScale: () => 1, light: () => {},
  });
  const _at = new THREE.Vector3(), _q = new THREE.Quaternion(), _dir = new THREE.Vector3();
  function muzzleOf(group) {
    const m = group?.muzzles?.[0] ?? group?.node;
    if (!m?.getWorldPosition) return null;
    m.getWorldPosition(_at);
    m.getWorldQuaternion(_q);
    _dir.set(0, 0, -1).applyQuaternion(_q);
    return [[_at.x, _at.y, _at.z], [_dir.x, _dir.y, _dir.z]];
  }
  const stream = createFlameStream({ fx: blastFx, own: () => false, lens: null, muzzleOf });
  guns.onFlameRound = stream.round;
  // Its lighting and going out at the nozzle (flame-ignite.js), as on the map.
  const nozzle = createFlameNozzle({ fx: blastFx, muzzleOf });
  guns.onIgnite = nozzle.event;
  guns.collider = floorCollider(0);
  // The gel burns on where it lands, as on the map (map.html `onImpact`).
  let hot = 0;
  guns.onImpact = record => {
    const gel = record.firerGroup?.stats?.projectile?.flameGel;
    if (!gel || !record.point) return;
    const [x, , z] = record.point;
    if (!blastFx.burningAt(x, 0, z)) blastFx.groundFire([x, 0.05, z], gel.size, gel.seconds);
    blastFx.flameSplash(x, 0.05, z);
    hot = Math.max(hot, gel.seconds);
  };
  // The flash: the held weapon's own glb, invisible, laid on the pose's gun.
  const weapons = new Map();   // name -> { scene } once loaded, { failed } if not
  const flashers = new Map();  // name -> { root, group }
  function flasher(name) {
    let entry = weapons.get(name);
    if (!entry) {
      weapons.set(name, entry = {});
      loadFirst(page.loader, modelUrls(page.modelsBase(), `${modelFileStem(name)}.glb`))
        .then(gltf => { entry.scene = gltf.scene; })
        .catch(() => { entry.failed = true; });
    }
    if (!entry.scene) return null;
    let h = flashers.get(name);
    if (h && guns.groups.includes(h.group)) return h;
    // A new kit re-collects the page's guns and drops this one: rebuilt.
    if (h) scene.remove(h.root);
    const root = skeletonClone(entry.scene);
    hideDrawnWeapon(root);
    scene.add(root);
    const [group] = guns.collect(root, { replace: false });
    if (!group) { scene.remove(root); return null; }
    group.view = 'third';
    group.flashOnly = true;
    flashers.set(name, h = { root, group });
    return h;
  }
  chainOnShot(guns, group => {
    if (!group || group.flashOnly || group.stats?.projectile?.flameGel) return;
    const name = page.held();
    const h = name ? flasher(name) : null;
    if (!h) return;
    group.node.updateWorldMatrix(true, false);
    group.node.matrixWorld.decompose(h.root.position, h.root.quaternion, h.root.scale);
    h.root.updateMatrixWorld(true);
    guns.flash(h.group);
  });

  return {
    /** A frame; true while anything is still burning or in the air. */
    advance(dt) {
      const live = effects.advance(dt);
      nozzle.tick(dt);
      blastFx.tick(dt);
      if (guns.groups.some(g => g.firing) || guns.projectiles.length) hot = Math.max(hot, 7);
      hot = Math.max(0, hot - dt);
      return hot > 0 || !!live;
    },
    clear() { blastFx.clear(); },
  };
}
