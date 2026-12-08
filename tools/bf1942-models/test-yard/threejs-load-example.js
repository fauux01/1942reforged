// Import this helper into your existing Three.js application.
// Serve the GLBs over HTTP with your game's static assets, e.g. /assets/testyard/.
// This loads the environment; it does not replace your FPS controller.
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Octree } from 'three/addons/math/Octree.js';

export async function loadTestyard(scene, baseUrl = '/assets/testyard/') {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const loader = new GLTFLoader();
  const [visual, collision] = await Promise.all([
    loader.loadAsync(`${base}fps_testyard.glb`),
    loader.loadAsync(`${base}fps_testyard_collision.glb`),
  ]);
  visual.scene.updateMatrixWorld(true);
  collision.scene.updateMatrixWorld(true);

  const worldOctree = new Octree();
  worldOctree.fromGraphNode(collision.scene);
  const spawnMarker = visual.scene.getObjectByName('PLAYER_SPAWN');
  if (!spawnMarker) throw new Error('Testyard GLB is missing PLAYER_SPAWN');
  const spawnFeet = spawnMarker.getWorldPosition(new Vector3());
  const shootingTargets = [];
  visual.scene.traverse((object) => {
    // Multi-material targets may be Groups; use recursive raycasting below.
    if (object.userData.shootable) shootingTargets.push(object);
  });
  const spawnPoints = {};
  for (const name of ['RANGE_SPAWN', 'TANK_SPAWN', 'TANK_RANGE_SPAWN', 'AIRCRAFT_RUNWAY_SPAWN']) {
    const marker = visual.scene.getObjectByName(name);
    if (marker) spawnPoints[name] = marker.getWorldPosition(new Vector3());
  }
  scene.add(visual.scene);

  // Octree retains triangles, so source collision rendering resources can go.
  collision.scene.traverse((object) => {
    if (!object.isMesh) return;
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) material?.dispose();
  });

  return {
    environment: visual.scene,
    worldOctree,
    spawnFeet,
    spawnForward: new Vector3(0, 0, -1),
    shootingTargets,
    spawnPoints,
  };
}

// Example inside your existing async game setup:
// const { worldOctree, spawnFeet } = await loadTestyard(scene);
// For a Capsule of total height H and radius R:
//   start = spawnFeet.clone().add(new Vector3(0, R, 0));
//   end   = spawnFeet.clone().add(new Vector3(0, H - R, 0));
// Use worldOctree.capsuleIntersect(capsule) with your collision response.
// For the expanded grounds, set your camera far plane to at least 5000:
//   camera.far = 5000; camera.updateProjectionMatrix();
// Raycast target roots recursively: raycaster.intersectObjects(shootingTargets, true).
// Walk hit.object.parent upward to the node with userData.target_id / range_m.
// Targets are static; implement scoring, projectiles and vehicle physics in your game.
