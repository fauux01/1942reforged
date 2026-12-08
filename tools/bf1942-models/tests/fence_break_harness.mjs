// Pins the breakable fence (viewer-4x/fence-break.js) on a made-up level: one
// fence and its LOD wrapper, a kit of a top rail (with the root's sliver) and
// a post, flat ground at y 0. Run by tests/test_fence_break.py.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const viewer = path.join(here, '..', 'viewer-4x');
const THREE = await import(pathToFileURL(path.join(viewer, 'vendor', 'three.module.js')).href);
const { createFenceBreak, FENCE_BREAK } = await import(pathToFileURL(path.join(viewer, 'fence-break.js')).href);

const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
// The owner's file, as the loader hands it over.
function kitScene() {
  const scene = new THREE.Group();
  const root = new THREE.Mesh(box(15, 0.02, 0.03, 0, 1.09, 0.07), new THREE.MeshBasicMaterial());
  root.name = 'eu_fence_m1';
  const col = new THREE.Mesh(box(15.8, 2.2, 0.2, 0, 0.37, 0), new THREE.MeshBasicMaterial());
  col.name = 'eu_fence_m1 collision 0';
  root.add(col);
  const rail = new THREE.Mesh(box(15.7, 0.2, 0.04, 0, 0, 0), new THREE.MeshBasicMaterial());
  rail.position.set(0, 1.19, 0.075);
  const post = new THREE.Mesh(box(0.2, 1.9, 0.2, 0, 0, 0), new THREE.MeshBasicMaterial());
  post.position.set(-6, 0.66, 0);
  scene.add(root, rail, post);
  return scene;
}

const scene = new THREE.Scene();
const level = new THREE.Group();
scene.add(level);
const fence = new THREE.Mesh(box(15.7, 1.5, 0.2, 0, 0.5, 0), new THREE.MeshBasicMaterial());
fence.name = 'eu_fence_m1_3';
fence.userData = { geometry: 'eu_fence_m1', templateKind: 'SimpleObject' };
fence.position.set(100, 0, 50);
const lod = new THREE.LOD();
lod.part = fence;
const house = new THREE.Mesh(box(5, 5, 5, 0, 2.5, 0), new THREE.MeshBasicMaterial());
house.userData = { geometry: 'house_m1', templateKind: 'SimpleObject' };
// A barrel (any hull shoves it) and a telegraph pole half a metre in the
// ground (a tank's job), each with a collision child that must not be drawn.
const barrel = new THREE.Mesh(box(0.6, 0.9, 0.6, 0, 0.45, 0), new THREE.MeshBasicMaterial());
barrel.userData = { geometry: 'stebarrel1_m1', templateKind: 'SimpleObject' };
barrel.position.set(200, 0, 0);
const barrelCol = new THREE.Mesh(box(0.6, 0.9, 0.6, 0, 0.45, 0), new THREE.MeshBasicMaterial());
barrelCol.userData = { collision: true };
barrel.add(barrelCol);
const pole = new THREE.Mesh(box(0.3, 8, 0.3, 0, 3.5, 0), new THREE.MeshBasicMaterial());
pole.userData = { geometry: 'telepole_M1', templateKind: 'SimpleObject' };
pole.position.set(300, 0, 0);
level.add(fence, lod, house, barrel, pole);
scene.updateMatrixWorld(true);

const disabled = new Set();
const collider = {
  statics: {
    ownerOf: n => (n === fence ? 7 : n === house ? 8 : n === barrel ? 9 : n === pole ? 10 : -1),
    disableOwner: o => disabled.add(o),
    enableOwner: o => disabled.delete(o),
  },
};
const fb = createFenceBreak({
  scene, bust: () => '',
  loader: { loadAsync: async () => ({ scene: kitScene() }) },
  root: () => level, collider: () => collider, groundAt: () => 0,
});
fb.tick(1 / 60);
await new Promise(r => setTimeout(r, 0));

const out = {};
out.found = fb.fences().length;
out.kinds = { fences: fb.stats().fences, props: fb.stats().props };
out.hookSet = collider.breakThrough === fb.breakThrough;
out.otherOwner = fb.breakThrough(8, [9, 0, 0], [100, 1, 50]);
out.slow = fb.breakThrough(7, [1, 0, 0.5], [100, 1, 50]);
out.slowStanding = !!fence.parent && !disabled.has(7);
out.fast = fb.breakThrough(7, [0, 0, -8], [100, 1, 50]);
out.afterFast = { fenceOut: !fence.parent, lodOut: !lod.parent, disabled: disabled.has(7), pieces: fb.stats().pieces };
// The same tick's other vertices still meet it: skipped, not bounced.
out.leftover = fb.breakThrough(7, [0, 0, -8], [101, 1, 50]);
// The pieces fall and come to rest on the ground, none under it.
for (let i = 0; i < 60 * 8; i++) fb.tick(1 / 60);
const ys = [];
scene.traverse(o => {
  if (!/piece/.test(o.name)) return;
  const b = new THREE.Box3().setFromObject(o);
  ys.push(+b.min.y.toFixed(3));
});
out.restMinY = Math.min(...ys);
out.restMaxBottom = Math.max(...ys);
out.pieceMeshes = ys.length;

fb.reset();
out.reset = { fenceBack: fence.parent === level, lodBack: lod.parent === level, enabled: !disabled.has(7), pieces: fb.stats().pieces };

// Rounds: the hit points by kind; a miss off the box takes none.
const at = [100, 1, 50];
for (let i = 0; i < FENCE_BREAK.hp - 1; i++) fb.round(at, [0, 0, -1], 'mg');
out.mgBeforeLast = fence.parent === level;
fb.round([100, 4, 50], [0, 0, -1], 'heavy');
out.missStanding = fence.parent === level;
fb.round(at, [0, 0, -1], 'mg');
out.mgLast = !fence.parent;
fb.reset();
fb.round(at, [0, 0, -1], 'heavy');
out.heavyOnce = !fence.parent;
fb.reset();
// Blasts: a grenade's 10 m splash reaches 4 m off the box, not 6.
fb.blast([100, 0.5, 56], 10);
out.blastFar = fence.parent === level;
fb.blast([100, 0.5, 53.5], 10);
out.blastNear = !fence.parent;
fb.reset();

// Props, by the hull's mass. A Willys (2,500) shoves the barrel, not the pole.
const JEEP = 2500, TANK = 25000;
out.jeepBarrel = fb.breakThrough(9, [6, 0, 0], [199.7, 0.4, 0], JEEP) && !barrel.parent && disabled.has(9);
out.jeepPole = fb.breakThrough(10, [6, 0, 0], [299.85, 0.5, 0], JEEP);
out.poleStandsForJeep = pole.parent === level && !disabled.has(10);
// A blast throws the barrel but not the pole.
fb.reset();
fb.blast([300.5, 0.3, 0], 10);
out.blastPole = pole.parent === level;
fb.blast([200.5, 0.3, 0], 10);
out.blastBarrel = !barrel.parent;
fb.reset();
out.tankPole = fb.breakThrough(10, [5, 0, 0], [299.85, 0.5, 0], TANK) && !pole.parent;
// The thrown pole: its drawn mesh only (no collision child), its box the part
// above the ground, and it goes over: lying down after a few seconds.
let thrown = null;
scene.traverse(o => { if (o.name === 'telepole_M1 piece') thrown = o; });
let meshes = 0;
thrown?.traverse(o => { if (o.isMesh) meshes++; });
out.poleMeshes = meshes;
for (let i = 0; i < 60 * 8; i++) fb.tick(1 / 60);
const pb = new THREE.Box3().setFromObject(thrown);
out.poleLies = +(pb.max.y - pb.min.y).toFixed(2);
out.poleAboveGround = +pb.min.y.toFixed(2);
// It went over at its foot (x 300) toward the tank's way (+x), not thrown.
out.poleSpan = [+pb.min.x.toFixed(1), +pb.max.x.toFixed(1), +pb.min.z.toFixed(1), +pb.max.z.toFixed(1)];
console.log(JSON.stringify(out));
