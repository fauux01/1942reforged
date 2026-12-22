// Drives `viewer-4x/static-batch.js` outside a browser and prints one JSON
// blob. `tests/test_static_batch.py` stands the vendored three.js up as a
// package, the way `test_ground.py` does, so the file under test is the one
// the page loads.
//
// The level: a frozen root holding three trench pieces that share one
// material, a house piece with its own, an alpha-cut card, and a hull whose
// root carries the interpolation's walk wrapper (`local-look.js`).
import * as THREE from 'three';
import { STATIC_BATCH, createStaticBatch, materialKey, touchStatic } from './static-batch.js';

STATIC_BATCH.settle = 1;
STATIC_BATCH.shadow = true;

const scene = new THREE.Scene();
const root = new THREE.Group();
scene.add(root);
const box = () => new THREE.BoxGeometry(1, 1, 1);
const shared = new THREE.MeshBasicMaterial({ color: 0x888888 });
shared.name = 'trench';
const trench = [0, 1, 2].map(i => {
  const m = new THREE.Mesh(box(), shared);
  m.name = `trench${i}`;
  m.position.set(i * 3, 0, 0);
  m.castShadow = true;
  root.add(m);
  return m;
});
const house = new THREE.Mesh(box(), new THREE.MeshBasicMaterial({ color: 0x884422 }));
house.name = 'house';
house.position.set(10, 0, 0);
house.castShadow = true;
root.add(house);
const card = new THREE.Mesh(box(), new THREE.MeshBasicMaterial({ alphaTest: 0.5 }));
card.name = 'card';
card.castShadow = true;
root.add(card);
const hull = new THREE.Group();
hull.name = 'Priest';
const hullParts = [0, 1].map(i => {
  const m = new THREE.Mesh(box(), shared);
  m.position.set(20 + i, 0, 0);
  m.castShadow = true;
  hull.add(m);
  return m;
});
root.add(hull);
root.updateMatrixWorld(true);
// Frozen as `level-statics.js` freezes: a method of its own.
root.updateMatrixWorld = function (force) { if (force === true) THREE.Object3D.prototype.updateMatrixWorld.call(this, force); };
const own = hull.updateMatrixWorld;
const wrapped = function (force) { return own.call(this, force); };
wrapped.__walkSkip = true;
hull.updateMatrixWorld = wrapped;

const casts = o => !o.userData?.shadowMerged && o.castShadow !== undefined;
const batch = createStaticBatch({
  scene: () => scene, camera: () => new THREE.PerspectiveCamera(),
  renderer: () => ({ compileAsync: () => Promise.resolve() }),
  root: () => root, casts: () => casts, shadowLayer: 27,
});
batch.sync();
batch.sync();

const holder = scene.getObjectByName('static-merges');
const colour = holder.children.filter(m => m.userData.staticMerge);
const depth = holder.children.filter(m => m.userData.shadowMerge);
// Drawn: the whole index until a member changes, then the rebuilt range.
const drawnOf = m => Math.min(m.geometry.drawRange.count, m.geometry.index.count);
const out = {
  stats: batch.stats(),
  colour: colour.map(m => ({ count: drawnOf(m), cast: m.castShadow, layer: m.layers.mask })),
  depth: depth.map(m => ({
    count: drawnOf(m), cast: m.castShadow, layer: m.layers.mask,
    attributes: Object.keys(m.geometry.attributes),
  })),
  trench: trench.map(m => ({ layer: m.layers.mask, cast: m.castShadow, merged: !!m.userData.shadowMerged })),
  house: { layer: house.layers.mask, cast: house.castShadow, merged: !!house.userData.shadowMerged },
  card: { layer: card.layers.mask, cast: card.castShadow, merged: !!card.userData.shadowMerged },
  hull: hullParts.map(m => ({ layer: m.layers.mask, cast: m.castShadow, merged: !!m.userData.shadowMerged })),
};

// A piece knocked down: both merges draw one fewer.
trench[1].visible = false;
batch.sync();
out.afterHide = {
  colour: drawnOf(colour[0]),
  depth: drawnOf(depth[0]),
};

// A piece given a new material (a damage state): it draws and casts by itself.
trench[2].material = new THREE.MeshBasicMaterial({ color: 0xff0000 });
for (let i = 0; i < 40; i++) batch.sync();
out.afterSwap = {
  colour: drawnOf(colour[0]),
  depth: drawnOf(depth[0]),
  piece: { layer: trench[2].layers.mask, cast: trench[2].castShadow, merged: !!trench[2].userData.shadowMerged },
};

// The original material back (the tree band's fade clone ends): it rejoins.
const swapped = trench[2].material;
trench[2].material = shared;
batch.sync();
out.afterRestore = { colour: drawnOf(colour[0]), depth: drawnOf(depth[0]), layer: trench[2].layers.mask };
swapped.dispose();

// One picture behind two Texture objects, names `wall` and `wall_1`: one key.
const image = { width: 1, height: 1 };
const texA = new THREE.Texture(image), texB = new THREE.Texture(image);
texB.source = texA.source;
const wallA = new THREE.MeshBasicMaterial({ map: texA }); wallA.name = 'wall';
const wallB = new THREE.MeshBasicMaterial({ map: texB }); wallB.name = 'wall_1';
const wallC = new THREE.MeshBasicMaterial({ map: new THREE.Texture(image) }); wallC.name = 'wall';
out.keys = { samePicture: materialKey(wallA) === materialKey(wallB), otherPicture: materialKey(wallA) === materialKey(wallC) };

// A level too large to ask whole every frame: a thing hidden is followed within four frames, an LOD's rung and a
// tree's piece (`touchStatic`) in the same one.
{
  STATIC_BATCH.wholeUnder = 0;
  const big = new THREE.Group(); big.updateMatrixWorld = big.updateMatrixWorld;
  const pieces = Array.from({ length: 24 }, (_, i) => { const m = new THREE.Mesh(new THREE.BoxGeometry(), shared); m.position.x = i; big.add(m); return m; });
  const lod = new THREE.LOD(); lod.part = pieces[0];
  const far = new THREE.Mesh(new THREE.BoxGeometry(), shared); lod.addLevel(far, 10); far.visible = false;
  let farOn = false; lod.update = () => { lod.part.visible = !farOn; far.visible = farOn; };
  big.add(lod);
  const bigScene = new THREE.Scene(); bigScene.add(big); bigScene.updateMatrixWorld(true);
  const b = createStaticBatch({ scene: () => bigScene, camera: () => new THREE.PerspectiveCamera(),
    renderer: () => ({ compileAsync: () => Promise.resolve() }), root: () => big });
  b.sync(); b.sync(); b.sync();
  const turns = { start: b.behind().length };
  farOn = true; b.sync(); turns.rung = b.behind().length;
  pieces[5].visible = false; touchStatic(pieces[5]); b.sync(); turns.touched = b.behind().length;
  for (let i = 6; i < 24; i++) pieces[i].visible = false;
  b.sync(); turns.oneFrame = b.behind().length;
  b.sync(); b.sync(); b.sync(); turns.fourFrames = b.behind().length;
  turns.drawn = b.stats().drawnMembers;
  b.dispose();
  out.turns = turns;
}

// The trees' depth copies (tree-foliage.js `addDepthChild`): marked `effect` so none casts, and their merge must not
// either (each leaf's card was a solid square on the ground). A plain cut-out beside them still does.
{
  const yard = new THREE.Group(); yard.updateMatrixWorld = yard.updateMatrixWorld;
  const leaf = new THREE.MeshBasicMaterial({ alphaTest: 0.5 }); leaf.name = 'sprite_1 depth'; leaf.userData.treeDepth = true;
  const fence = new THREE.MeshBasicMaterial({ alphaTest: 0.5 }); fence.name = 'fence';
  for (const [mat, x] of [[leaf, 0], [fence, 1]]) for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(), mat); m.position.set(i, 0, x * 3); m.castShadow = mat === fence;
    if (mat === leaf) m.userData.effect = m.userData.treeDepth = true;
    yard.add(m);
  }
  const yardScene = new THREE.Scene(); yardScene.add(yard); yardScene.updateMatrixWorld(true);
  const rule = o => !(o.userData?.shadowMerged || o.userData?.noCast || o.userData?.effect); // gfx-lab.js `casts`
  const b = createStaticBatch({ scene: () => yardScene, camera: () => new THREE.PerspectiveCamera(),
    renderer: () => ({ compileAsync: () => Promise.resolve() }), root: () => yard, casts: () => rule, shadowLayer: 27 });
  b.sync(); b.sync(); b.sync();
  const merged = yardScene.children.find(o => o.name === 'static-merges').children.filter(o => o.userData.staticMerge);
  out.treeDepth = Object.fromEntries(merged.map(o => [o.material.userData.treeDepth ? 'leaves' : 'fence', { flag: o.castShadow, rule: rule(o) }]));
  b.dispose();
}

batch.dispose();
out.afterDispose = trench.map(m => ({ layer: m.layers.mask, cast: m.castShadow, merged: !!m.userData.shadowMerged }));
console.log(JSON.stringify(out));
