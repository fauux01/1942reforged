// The kept lists the drawing thread's page side draws from (vendor/three.webgpu.js patches #35 and #36, only under
// `?drawthread=1`) against three's own walk of the scene: a few thousand random changes, and after each both must find
// the same draws, in both the world's stores and the plain lists. Something left out is invisible; something extra pops.
import assert from 'node:assert/strict';

globalThis.location = { search: '?drawthread=1&flatcheck=1', href: 'http://localhost/map.html?drawthread=1' };
globalThis.self ??= globalThis;
const THREE = await import(new URL('../viewer-4x/vendor/three.webgpu.js', import.meta.url));
const FLAT = globalThis.__bfFlat;
assert.ok(FLAT.on && FLAT.stores && FLAT.check, 'the switch turns the lists and their check on');

let seed = 7;
const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; // mulberry32
const pick = a => a[Math.floor(rand() * a.length)];

let R = THREE.WebGPURenderer.prototype;
while (!Object.hasOwn(R, '_bfProjectScene')) R = Object.getPrototypeOf(R);
const renderer = Object.create(R);
renderer.sortObjects = true;
/** One pass over `scene`, as `_renderScene` does it; its list, or the first difference. */
function pass(scene, camera) {
  const list = { opaque: [], transparent: [], lightsArray: [],
    push(object, geometry, material, groupOrder, z, group) { (material.transparent ? this.transparent : this.opaque).push({ id: object.id, object, material, groupOrder, z, group }); },
    pushLight(light) { this.lightsArray.push(light); } };
  camera.updateMatrixWorld();
  FLAT.look(camera);
  if (scene.matrixAutoUpdate) { scene.matrixAutoUpdate = false; scene.updateMatrix(); }
  scene.updateMatrixWorld();
  renderer._bfProjectScene(scene, camera, list);
  return list;
}

function world(isWorld) {
  const scene = new THREE.Scene();
  scene.bfWorld = isWorld;
  const box = new THREE.BoxGeometry(1, 1, 1), wide = new THREE.BoxGeometry(9, 2, 9), far = new THREE.BoxGeometry(1, 1, 1).translate(40, 0, 0);
  const shapes = [box, wide, far], solid = new THREE.MeshBasicMaterial(), clear = new THREE.MeshBasicMaterial({ transparent: true });
  const nodes = [scene];
  const make = () => {
    const k = rand();
    const o = k < 0.55 ? new THREE.Mesh(pick(shapes), pick([solid, clear])) : k < 0.8 ? new THREE.Group() : k < 0.85 ? new THREE.Object3D()
      : k < 0.9 ? new THREE.PointLight() : k < 0.95 ? new THREE.InstancedMesh(box, solid, 2) : new THREE.LOD();
    if (o.isLOD) for (const d of [0, 20, 60]) { const rung = new THREE.Mesh(pick(shapes), solid); o.addLevel(rung, d); nodes.push(rung); }
    if (o.isInstancedMesh) for (let i = 0; i < 2; i++) o.setMatrixAt(i, new THREE.Matrix4().makeTranslation(rand() * 9, 0, 0));
    o.position.set((rand() - 0.5) * 40, (rand() - 0.5) * 6, (rand() - 0.5) * 40);
    // Most of a level is frozen: its matrices are worked out when it is moved, not every frame.
    if (rand() < 0.9) { o.matrixAutoUpdate = false; o.updateMatrix(); }
    if (o.isGroup) o.renderOrder = Math.floor(rand() * 3);
    return o;
  };
  const level = new THREE.Group(), spawners = new THREE.Group();
  spawners.name = 'spawners'; for (const g of [level, spawners]) { g.matrixAutoUpdate = false; } level.add(spawners); scene.add(level); nodes.push(level, spawners);
  for (let i = 0; i < 260; i++) { const over = pick(nodes.filter(n => !n.isLOD)), o = make(); over.add(o); nodes.push(o); }
  return { scene, nodes, make, shapes, level };
}

const camera = new THREE.PerspectiveCamera(60, 1.5, 0.1, 200), sun = new THREE.OrthographicCamera(-60, 60, 60, -60, 0.1, 300);
sun.position.set(0, 100, 0); sun.lookAt(0, 0, 0); sun.bfCastersOnly = true;
camera.layers.enable(3);
for (const isWorld of [true, false]) {
  const w = world(isWorld), { scene, nodes } = w;
  let drawn = 0;
  for (let step = 0; step < 2500; step++) {
    const o = pick(nodes.slice(1)), k = rand();
    if (k < 0.4) o.visible = rand() < 0.9;
    else if (k < 0.55) { o.position.x += (rand() - 0.5) * 60; if (Math.abs(o.position.x) > 50) o.position.x = 0; o.updateMatrix(); if (rand() < 0.5) o.updateWorldMatrix(true, true); }
    else if (k < 0.65) o.layers.set(pick([0, 0, 3, 7]));
    else if (k < 0.76 && o !== w.level) { const top = pick(nodes.filter(n => !n.isLOD)); let own = false; for (let n = top; n; n = n.parent) if (n === o) own = true; if (!own && !o.parent?.isLOD) pick([() => top.add(o), () => top.attach(o)])(); }
    else if (k < 0.78 && o !== w.level && !o.parent?.isLOD) o.removeFromParent();
    else if (k < 0.82) { const over = pick(nodes.filter(x => !x.isLOD)), n = w.make(); over.add(n); nodes.push(n); }
    else if (k < 0.86 && o.isMesh && !o.isInstancedMesh) o.geometry = pick(w.shapes);
    else if (k < 0.88 && o.isMesh) o.castShadow = !o.castShadow;
    else if (k < 0.9 && o.isInstancedMesh) { o.setMatrixAt(0, new THREE.Matrix4().makeTranslation(rand() * 50, 0, 0)); o.computeBoundingSphere(); }
    else { camera.position.set((rand() - 0.5) * 60, 2, (rand() - 0.5) * 60); camera.rotation.y = rand() * 6.28; }
    const list = pass(scene, camera);
    drawn += list.opaque.length + list.transparent.length;
    if (step % 3 === 0) pass(scene, sun);
    assert.equal(FLAT.bad, 0, `${isWorld ? 'stores' : 'lists'}, step ${step} (${k.toFixed(2)}): ${JSON.stringify(FLAT.first)}`);
  }
  assert.ok(drawn > 10000, `the walks found something to draw (${drawn})`);
  assert.equal(scene._bfRoot, isWorld, 'only the world keeps stores');
}

// A batch whose instances change (the far trees' cards) has other bounds in place, on the pass that draws it.
{
  const { scene, level } = world(true), cards = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 1);
  camera.position.set(0, 0, 5); camera.rotation.y = 0;
  cards.matrixAutoUpdate = false; level.add(cards);
  for (let i = 0; i < 40; i++) {
    cards.setMatrixAt(0, new THREE.Matrix4().makeTranslation(i % 2 ? 0 : 500, 0, -10)); cards.computeBoundingSphere();
    assert.equal(pass(scene, camera).opaque.some(d => d.object === cards), i % 2 === 1);
  }
  assert.equal(FLAT.bad, 0);
}

// The check itself: a shown mesh the store does not know of has to be reported.
{
  const { scene, level } = world(true), mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  camera.position.set(0, 0, 5); camera.rotation.y = 0;
  mesh.frustumCulled = false;
  level.add(mesh); level.visible = true;
  pass(scene, camera);
  assert.equal(FLAT.bad, 0);
  mesh._bfStore.take(mesh);
  pass(scene, camera);
  assert.equal(FLAT.bad, 1, 'the check sees a draw gone missing');
}
console.log(`${FLAT.passes} passes, the same draws in each`);
