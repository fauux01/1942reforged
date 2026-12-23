// A driven hull's merged parts (viewer-4x/vehicle-detail.js `rigid`): drawn where the hull is, not where it was merged.
// `node vehicle_detail_harness.mjs [viewer dir]`, run by test_vehicle_detail.py.
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '..', 'viewer-4x'));
const three = pathToFileURL(path.join(dir, 'vendor', 'three.module.js')).href;
registerHooks({ resolve: (s, c, next) => (s === 'three' ? { url: three, shortCircuit: true } : next(s, c)) });
globalThis.fetch = async () => ({ ok: false, json: async () => [] });
const THREE = await import('three');
const { createVehicleDetail, VEHICLE_DETAIL } = await import(pathToFileURL(path.join(dir, 'vehicle-detail.js')).href);

const scene = new THREE.Scene(), root = new THREE.Group(), spawners = new THREE.Group(), tank = new THREE.Group();
spawners.userData.kind = 'spawners';
tank.name = 'Tank_1';
Object.assign(tank.userData, { armor: {}, physics: {}, control: 'Tank' });
const paint = new THREE.MeshStandardMaterial();
for (let i = 0; i < VEHICLE_DETAIL.rigidParts + 2; i++) {
  const part = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), paint);
  part.name = `part${i}`;
  part.position.x = i * 0.2;
  tank.add(part);
}
// Four turning wheels, each casting: the sun's pass gets one shadow for them all, and each its own back at the end.
const wheels = [];
for (let i = 0; i < 4; i++) {
  const wheel = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1, 1), paint);
  wheel.name = `wheel${i}`;
  Object.assign(wheel.userData, { templateKind: 'Spring', physics: { strength: 1 } });
  wheel.position.set(i, -1, 1);
  wheel.castShadow = true;
  tank.add(wheel); wheels.push(wheel);
}
scene.add(root); root.add(spawners); spawners.add(tank);
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
const page = {
  camera: () => camera, root: () => root, loader: () => null,
  renderer: () => ({ getSize: v => v.set(800, 800), domElement: {} }),
};
const detail = createVehicleDetail(page);
const look = () => {
  camera.position.set(tank.position.x, 2, 12); camera.lookAt(tank.position.x, 0, 0);
  scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
};
// Driving, so never merged as a parked hull; far enough to leave the spot it was merged at behind.
for (let i = 0; i < 200; i++) { tank.position.x += 1; for (const w of wheels) w.rotateX(0.3); look(); detail.tick(); }
scene.updateMatrixWorld(true);

const merged = [];
scene.traverse(o => { if (o.name === 'hull-merge') merged.push(o); });
const frustum = new THREE.Frustum().setFromProjectionMatrix(
  new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
// As three.webgpu.js asks (patch #31).
const drawn = o => frustum.intersectsObject(o) && (o.bfAnyIn === undefined || o.bfAnyIn(frustum));
const hidden = tank.children.filter(o => !camera.layers.test(o.layers)).length;
const shades = [];
scene.traverse(o => { if (o.name === 'hull-wheels') shades.push(o); });
shades[0]?.geometry.computeBoundingBox();
const at = shades[0]?.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(shades[0].matrixWorld).sub(tank.position);
const shadow = { meshes: shades.length, casts: shades.every(o => o.castShadow), alone: wheels.filter(w => w.castShadow).length,
  at: at && [at.x, at.y, at.z].map(v => Math.round(v * 10) / 10) };
const rigid = detail.stats().rigid;
wheels[0].visible = false;
for (let i = 0; i < 2; i++) { tank.position.x += 1; look(); detail.tick(); }
shadow.afterLoss = [scene.getObjectByName('hull-wheels') ? 1 : 0, wheels.filter(w => w.castShadow).length];
const result = { rigid, merged: merged.length, hidden, drawn: merged.filter(drawn).length, shadow };
console.log(JSON.stringify(result));
