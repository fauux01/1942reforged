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

/** A texture the owning module swaps (`u[key].value`), read live: returns
 *  `at(uv, bias)`, one sample node each (a node's own `.uv()` clone drops the
 *  live update); `fallback` while the value is null. Each call is its own
 *  binding, so loop a many-tap filter rather than unroll it (16 per stage). */
export function liveTex(u, key, fallback, cube = false) {
  const make = cube ? THREE.cubeTexture : THREE.texture;
  return (uvNode = null, bias = null) => make(u[key].value ?? fallback, uvNode, null, bias).onRenderUpdate(() => u[key].value ?? fallback);
}

/** Any uniform the owning module rewrites or replaces (`u[key].value`), read live. */
export const liveVal = (u, key) => THREE.uniform(u[key].value).onRenderUpdate((_, s) => { const v = u[key].value; if (v?.isVector2 || v?.isVector3 || v?.isVector4 || v?.isColor || v?.isMatrix4) s.value.copy(v); else return v; });

/** The camera's view matrix and its inverse, as own uniforms (see cameraNodes). */
export function viewNodes() {
  const { uniform } = THREE;
  return {
    view: uniform(new THREE.Matrix4()).onRenderUpdate(({ camera }, s) => { s.value.copy(camera.matrixWorldInverse); }),
    world: uniform(new THREE.Matrix4()).onRenderUpdate(({ camera }, s) => { s.value.copy(camera.matrixWorld); }),
  };
}
