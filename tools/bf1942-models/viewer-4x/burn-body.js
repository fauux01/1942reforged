// Local mod (features/m2-flamethrower), the whole module: a man the M2 set
// alight turns black and burns, alive and dead, until his body is gone.
//
// `char(scene)`: his meshes get their own copies of their materials (the kit's
// are shared by every man who wears it), darkened toward char over
// `CHAR.seconds`, and fires on his chest and hips (blast-fx.js `burn`, which
// follows a node and lights what is round it). Both last until the scene is
// no longer in the world (his corpse cleared), then go.
import * as THREE from './vendor/three.module.js';

export const CHAR = {
  seconds: 2.5,
  color: new THREE.Color(0.05, 0.04, 0.035),
  /** Seconds his fires burn at most (a corpse is cleared sooner, as a rule). */
  life: 60,
  fires: [
    { bone: 'Bip01 Spine2', flames: 0.38, smoke: 0.3 },
    { bone: 'Bip01 Pelvis', flames: 0.28, smoke: 0.2 },
  ],
};

function inWorld(o) {
  while (o.parent) o = o.parent;
  return !!o.isScene;
}

export function createBurnBody(page) {
  const bodies = new Map();   // scene -> { mats: [[clone, color]], k, fires }

  function char(scene) {
    if (!scene || bodies.has(scene)) return;
    const mats = [];
    const own = m => {
      const c = m.clone();
      // `clone` leaves the shader hooks behind (level-shading.js lights him).
      c.onBeforeCompile = m.onBeforeCompile;
      c.customProgramCacheKey = m.customProgramCacheKey;
      mats.push([c, c.color ? c.color.clone() : null]);
      return c;
    };
    scene.traverse(o => {
      if (!o.isMesh || !o.material) return;
      o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material);
    });
    const fires = [];
    for (const f of CHAR.fires) {
      // The baked bodies name the bone `Bip01_Spine2` (glTF has no spaces);
      // asked for by the game's `Bip01 Spine2` alone, no fire was ever lit.
      const node = scene.getObjectByName(f.bone) ?? scene.getObjectByName(f.bone.replace(/ /g, '_'));
      const h = node && page.fx?.burn?.(node, null, { life: CHAR.life, flames: f.flames, smoke: f.smoke, offsetY: 0 });
      if (h) fires.push(h);
    }
    scene.userData.charred = true;
    bodies.set(scene, { mats, k: 0, fires });
  }

  function tick(dt) {
    for (const [scene, b] of bodies) {
      if (!inWorld(scene)) {
        for (const h of b.fires) h.kill();
        for (const [m] of b.mats) m.dispose();
        bodies.delete(scene);
        continue;
      }
      if (b.k >= 1) continue;
      b.k = Math.min(1, b.k + dt / CHAR.seconds);
      for (const [m, c0] of b.mats) if (c0) m.color.copy(c0).lerp(CHAR.color, b.k);
    }
  }

  return { char, tick, charred: scene => bodies.has(scene), count: () => bodies.size };
}
