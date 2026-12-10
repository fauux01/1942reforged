// impact-sparks.js's dust on WebGPU (features/webgpu-renderer). WebGPU draws
// points one pixel wide, so the dust pool (a Points object in the GLSL path)
// is drawn as camera-facing quads from the same arrays. The sparks need no
// port: their streaks are a plain InstancedMesh.
import * as THREE from './vendor/three.module.js';
import { cameraNodes, billboardMaterial } from './fx-camera-tsl.js';

/** A mesh drawing `pool` ({ pos, col, size } typed arrays) as soft quads. `.sync(n)` after each tick. */
export function createDustQuads(pool, map) {
  const { vec4, texture, attribute, uv, positionLocal, varying } = THREE;
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  geo.setAttribute('uv', quad.getAttribute('uv'));
  const attrs = {
    iPos: new THREE.InstancedBufferAttribute(pool.pos, 3).setUsage(THREE.DynamicDrawUsage),
    iCol: new THREE.InstancedBufferAttribute(pool.col, 4).setUsage(THREE.DynamicDrawUsage),
    iSize: new THREE.InstancedBufferAttribute(pool.size, 1).setUsage(THREE.DynamicDrawUsage),
  };
  for (const k in attrs) geo.setAttribute(k, attrs[k]);
  geo.instanceCount = 0;
  const cam = cameraNodes();
  const iPos = attribute('iPos', 'vec3'), iCol = attribute('iCol', 'vec4'), iSize = attribute('iSize', 'float');
  const world = iPos.add(cam.camRight.mul(positionLocal.x).mul(iSize)).add(cam.camUp.mul(positionLocal.y).mul(iSize));
  const vCol = varying(iCol, 'dCol');
  const m = billboardMaterial({});
  m.vertexNode = cam.viewProj.mul(vec4(world, 1));
  m.fragmentNode = vec4(vCol.rgb, vCol.a.mul(texture(map, uv()).a));
  const mesh = new THREE.Mesh(geo, m);
  mesh.name = 'impact-dust';
  mesh.frustumCulled = false;
  mesh.sync = (n) => { geo.instanceCount = n; for (const k in attrs) attrs[k].needsUpdate = true; };
  return mesh;
}
