// Camera axes as own uniforms for the TSL effect ports (features/webgpu-renderer):
// three's built-in camera nodes sit in the shared render group, whose buffer is
// overrun when materials differ (see blast-fx-tsl.js).
import * as THREE from './vendor/three.module.js';

export function cameraNodes() {
  const { uniform } = THREE;
  const col = (i) => uniform(new THREE.Vector3()).onRenderUpdate(({ camera }, s) => { s.value.setFromMatrixColumn(camera.matrixWorld, i); });
  return {
    camRight: col(0), camUp: col(1), camBack: col(2),
    camPos: uniform(new THREE.Vector3()).onRenderUpdate(({ camera }, s) => { s.value.setFromMatrixPosition(camera.matrixWorld); }),
    viewProj: uniform(new THREE.Matrix4()).onRenderUpdate(({ camera }, s) => { s.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); }),
  };
}

/** A number the owning module rewrites each frame (`u[key].value`), read live. */
export const liveNum = (u, key) => THREE.uniform(u[key].value).onRenderUpdate(() => u[key].value);

/** A premultiplied-free standard transparent billboard material shell. */
export function billboardMaterial(u, blending) {
  const m = new THREE.MeshBasicNodeMaterial();
  m.transparent = true; m.depthWrite = false; m.fog = false;
  if (blending) m.blending = blending;
  m.uniforms = u;
  return m;
}
