// A round against a material-90 face (ledger COL-23; collision-response.md
// section 10; features/round-see-through-faces): retail drops a hit on a face
// of material 90 for a projectile and for nothing else, so a round flies
// through a farmhouse's window pane and a battleship's deck-edge wall where a
// soldier or a hull is stopped. Prints one JSON blob.
//
// A wall 4 m off along +x, 0.2 m thick, made of two meshes like a bake's
// per-material primitives: the lower half material 82 (planks), the upper half
// material 90 (the pane). Each case casts through `WorldCollider.cast` as
// `projectile-flight.js` does (a round) or with no groups (anything else).
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installModuleHooks, viewerDir } from '../sim/env.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewer = viewerDir(path.join(here, '..', 'viewer-4x'));
installModuleHooks(viewer);
const imp = name => import(pathToFileURL(path.join(viewer, name)).href);
const [THREE, { buildCollisionIndex, CG_PROJECTILES, CG_OWN_CATCHERS, ROUND_FACES }, { WorldCollider }] =
  await Promise.all([imp('vendor/three.module.js'), imp('static-index.js'), imp('world-collider.js')]);

function slab(material, y) {
  const geometry = new THREE.BoxGeometry(0.2, 1, 4);
  geometry.userData = { defenseMaterial: material };
  const mesh = new THREE.Mesh(geometry);
  mesh.userData = { collision: true };
  mesh.position.set(4, y, 0);
  return mesh;
}
const house = new THREE.Object3D();
house.name = 'pacificfarm1_m1';
house.userData = { templateKind: 'SimpleObject' };
house.add(slab(82, 0.5), slab(90, 1.5));
const scene = new THREE.Object3D();
scene.add(house);
scene.updateMatrixWorld(true);
const statics = buildCollisionIndex(scene, { ownerRoots: [house] });
const collider = new WorldCollider({ statics });
const id = statics.ownerOf(house);

const cast = (y, groups, from = [0, y, 0]) => {
  const h = collider.cast(...from, 1, 0, 0, 20, -1, groups, groups ? CG_OWN_CATCHERS : 0);
  return h ? { x: +h.x.toFixed(3), material: h.material } : null;
};
const out = {};
out.roundThroughPane = cast(1.5, CG_PROJECTILES);
out.roundOnPlanks = cast(0.5, CG_PROJECTILES);
out.probeOnPane = cast(1.5, 0);
ROUND_FACES.passHoles = false;
out.switchedOff = cast(1.5, CG_PROJECTILES);
ROUND_FACES.passHoles = true;
// The house has been moved 100 m (a ship under way takes this path).
house.position.x = 100;
house.updateMatrixWorld(true);
const fwd = new THREE.Matrix4().makeTranslation(100, 0, 0);
collider.setMovedOwner(id, fwd.elements, new THREE.Matrix4().copy(fwd).invert().elements, 104, 1, 0, 10);
out.movedRoundThroughPane = cast(1.5, CG_PROJECTILES, [100, 1.5, 0]);
out.movedRoundOnPlanks = cast(0.5, CG_PROJECTILES, [100, 0.5, 0]);
out.movedProbeOnPane = cast(1.5, 0, [100, 1.5, 0]);
console.log(JSON.stringify(out));
