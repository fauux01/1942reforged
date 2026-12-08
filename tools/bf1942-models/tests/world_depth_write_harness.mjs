// tests/test_world_depth_write.py's harness: rule DL-8 on the world, not
// only in the cockpit (viewer-4x level-shading.js `bindDynamicShading`). A
// blended surface writes depth unless the level lists it in `depthWriteOff`;
// additive surfaces, fading seals and alpha-tested cards keep their own;
// a scene without the list keeps the loader's choice. Also the level swap
// that brings Road to Rome's Bf 110 to El Alamein carries its prop blur's
// exception (level-swaps.js). Prints one JSON object.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installModuleHooks, viewerDir } from '../sim/env.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const viewer = viewerDir(path.join(HERE, '..', 'viewer-4x'));
installModuleHooks(viewer);
const imp = name => import(pathToFileURL(path.join(viewer, name)).href);
const [THREE, { createLevelShading }, { applyLevelSwaps }] = await Promise.all([
  imp('vendor/three.module.js'), imp('level-shading.js'), imp('level-swaps.js'),
]);
const LIGHT = {
  lighting: { ambient: [0.15, 0.14, 0.14], diffuse: [0.35, 0.32, 0.18], globalAmbient: [0.1, 0.1, 0.12] },
  sunDirection: [-0.8376, 0.436, 0.3281],
};
const pass = extras => createLevelShading({
  extras, levelEnvCube: null, camera: new THREE.PerspectiveCamera(),
  bust: () => '', MAPS_BASE: '', renderer: null, texLoader: null,
});
const mat = (name, o = {}) => { const m = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, ...o }); m.name = name; return m; };
const run = extras => {
  const root = new THREE.Group();
  const mats = [
    mat('bf109_Fus_m1_Material1'),                 // the canopy: blended, not listed
    mat('bf109_blurprp_m1_Material0'),             // the prop blur: listed
    mat('Streak', {}),                             // additive (below)
    mat('Fence_card', { alphaTest: 0.5 }),         // an alpha-tested card
    mat('black_o'),                                // a fading seal (below)
    new THREE.MeshStandardMaterial({ depthWrite: true }),
  ];
  mats[2].userData = { additive: true };
  mats[4].userData = { textureFade: true };
  for (const m of mats) root.add(new THREE.Mesh(new THREE.BufferGeometry(), m));
  pass(extras).bindDynamicShading(root);
  return root.children.map(c => c.material.depthWrite);
};
const out = {};
const [canopy, blur, additive, card, seal, opaque] = run({ ...LIGHT, depthWriteOff: ['bf109_blurprp_m1_material0'] });
out.listed = { canopy, blur, additive, card, seal, opaque };
out.noList = run({ ...LIGHT })[0];
// The swap: El Alamein's Bf 110 brings its prop blur's exception along.
const extras = { objectSpawns: [{ vehicle: 'bf109', position: [324.298, 41.4477, -1314.05], templates: { 1: 'bf109', 2: 'Spitfire' } }], depthWriteOff: ['bf109_blurprp_m1_material0'] };
out.swapped = applyLevelSwaps('el_alamein', extras);
out.swapList = extras.depthWriteOff;
out.swapTemplate = extras.objectSpawns[0].templates[1];
console.log(JSON.stringify(out));
