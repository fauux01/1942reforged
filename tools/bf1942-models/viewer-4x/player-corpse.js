// Local mod: the human's own death as a ragdoll, with the gore (features/gore).
//
// The human's third-person body is one figure he keeps from life to life
// (foot-body.js), so it cannot be the corpse: a ragdoll takes its bones and
// a cut shrinks them for good. At his death on foot the figure is copied in
// the pose it stood in, the copy falls as a ragdoll and loses what the
// killing wound takes off (gore.js `death`, the same law as a bot's), and the
// living figure stays hidden until he is up again. The copy lies
// `CORPSE_SECONDS`, as a bot's body does; the death cam frames it
// (soldier-view.js, where the body was).

import * as THREE from './vendor/three.module.js';
import { clone as skeletonClone } from './vendor/utils/SkeletonUtils.js';
import { createRagdoll } from './ragdoll.js';
import { deckUnder, deckRide, stepDeckRide } from './deck-ride.js';

export const PLAYER_CORPSE = { seconds: 60 };

/**
 * `page`: `scene`, `footBodies` (its `footBody`, `corpseTaken`), `soldier`,
 * `soldierArmor`, `soldierDead`, `collider`, `gore`, `localId`, read live.
 * `die()` at the death on foot, `tick(dt)` a frame.
 */
export function createPlayerCorpse(page) {
  const corpses = [];   // { root, doll, age }

  function drop(c) {
    c.doll?.release();
    c.root.parent?.remove(c.root);
    c.root.traverse(o => { if (o.isSkinnedMesh) o.skeleton?.dispose?.(); });
  }

  return {
    /** His death on foot: the copy falls. False when there is no figure to
     *  copy or it has no biped (the death clip plays as before). */
    die() {
      const fb = page.footBodies?.footBody;
      const scene = page.scene;
      if (!fb?.scene || !scene) return false;
      fb.scene.updateMatrixWorld(true);
      const root = skeletonClone(fb.scene);
      root.name = 'player corpse';
      // A skin whose bones were not in the figure (a part bound to a cached
      // source's bones) comes out of the copy with empty slots, and anything
      // measuring the corpse then reads a bone that is not there: bound to
      // the copy's bones of the same name, or left out.
      const named = new Map();
      root.traverse(o => { if (o.name && !named.has(o.name)) named.set(o.name, o); });
      const broken = [];
      root.traverse(o => {
        if (!o.isSkinnedMesh || o.skeleton.bones.every(Boolean)) return;
        const src = fb.scene.getObjectByName(o.name);
        const want = (src?.isSkinnedMesh ? src.skeleton.bones : []).map(b => (b ? named.get(b.name) : null));
        if (want.length === o.skeleton.bones.length && want.every(Boolean)) {
          o.bind(new THREE.Skeleton(want, o.skeleton.boneInverses), o.bindMatrix);
        } else broken.push(o);
      });
      for (const o of broken) o.parent?.remove(o);
      // The weapon goes from his hands, as a bot's does (`c_AsmHideWeapon`).
      if (fb.weaponNode) root.traverse(o => { if (o.name === fb.weaponNode.name) o.visible = false; });
      root.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
      // Dead from first person, his figure was drawn only into the sun's
      // shadow (`foot-body.js` `shadowOnly`, the own shadow) and the copy
      // took that layer with it: the corpse cast a shadow and was never seen
      // (the owner, 2026-11-13: "when the player dies, the body dissapear").
      // Each mesh back on the layers it had.
      root.traverse(o => {
        if (o.userData?.ownShadowMask === undefined) return;
        o.layers.mask = o.userData.ownShadowMask;
        delete o.userData.ownShadowMask;
      });
      (fb.scene.parent ?? scene).add(root);
      root.visible = true;
      root.updateMatrixWorld(true);
      const s = page.soldier;
      const v = s?.body?.velocity;
      const doll = createRagdoll(root, {
        velocity: v ? [v.x, v.y, v.z] : null,
        hit: page.soldierArmor?.lastHit ?? null,
        feetY: s?.y ?? null,
        collider: page.collider ?? null,
      });
      if (!doll) { root.parent?.remove(root); return false; }
      // Local mod (deck-ride.js): on a hull's deck he goes where it goes.
      const at = root.getWorldPosition(new THREE.Vector3());
      const deck = deckUnder(page.collider, at.x, at.y, at.z);
      corpses.push({ root, doll, age: 0, deck: deck ? deckRide(deck) : null });
      if (corpses.length > 3) drop(corpses.shift());
      page.footBodies.corpseTaken = true;
      page.gore?.death(page.localId, { doll, scene: root, group: root });
      return true;
    },
    tick(dt) {
      if (page.footBodies?.corpseTaken && !page.soldierDead) page.footBodies.corpseTaken = false;
      for (let i = corpses.length - 1; i >= 0; i--) {
        const c = corpses[i];
        c.age += dt;
        if (c.age > PLAYER_CORPSE.seconds) { drop(c); corpses.splice(i, 1); continue; }
        if (c.deck && !stepDeckRide(c.deck, c.root, c.doll, dt)) c.deck = null;
        c.doll.step(dt);
      }
    },
    get count() { return corpses.length; },
    /** Each body's place and deck (`?shots`). */
    list() { return corpses.map(c => ({ age: c.age, at: c.root.position.toArray(), deck: c.deck?.node?.name ?? null, asleep: c.doll.asleep })); },
    /** The corpse the death cam frames: this death's copy, while he is dead. */
    get current() { return page.soldierDead && corpses.length ? corpses[corpses.length - 1].root : null; },
  };
}
