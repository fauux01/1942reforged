// Drives `viewer-4x/rest-batch.js`'s sliced bake (`begin`) outside a browser and prints one JSON blob for
// `tests/test_rest_batch_slices.py`: the same body baked in one go (`add`) and a slice at a time, and a job cancelled
// half way. The module and its vendored three.js are imported where the page loads them.
const viewer = new URL('../viewer-4x/', import.meta.url);
const THREE = await import(new URL('vendor/three.module.js', viewer));
const { createRestBatch } = await import(new URL('rest-batch.js', viewer));

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
const body = () => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), new THREE.MeshBasicMaterial());
  m.position.set(3, 0, 1);
  m.updateMatrixWorld(true);
  return m;
};
const at = new THREE.Vector3(3, 0, 1);
const batch = () => createRestBatch({ parent: () => scene, camera: () => camera });

const whole = batch();
const added = whole.add('a', [{ mesh: body(), casts: true }], null, at);

const sliced = batch();
const mesh = body();
const job = sliced.begin('a', [{ mesh, casts: true }], null, at);
let result, slices = 0, inBatchEarly = false;
while ((result = job.step(0)) === 'more') { slices++; if (sliced.has('a')) inBatchEarly = true; }

const dropped = batch();
const half = dropped.begin('b', [{ mesh: body(), casts: true }], null, at);
half.step(0);
half.cancel();

console.log(JSON.stringify({
  added, result, slices, inBatchEarly,
  wholeVerts: whole.stats().verts, slicedVerts: sliced.stats().verts,
  layerMoved: mesh.layers.mask !== 1,
  cancelled: { owners: dropped.stats().owners, verts: dropped.stats().verts, after: half.step() },
}));
