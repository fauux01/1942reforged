// The sky fade (sky-fade.js) on WebGPU (features/webgpu-renderer): the same
// "fog colour toward the horizon" mix as a TSL node, and the sky dome's
// material that uses it. The cube-background patch of the GLSL path has no
// counterpart here: a cube background is not faded on WebGPU.
import * as THREE from './vendor/three.module.js';
import { SKY_FADE_ARRAYS } from './sky-fade.js';

/** `rgb` faded toward the fog colour by the height of `dir` (a vec3 node)
 *  above the horizon, from the arrays sky-fade.js keeps (read each render). */
export function skyFadeMixNode(rgb, dir) {
  const { uniform, smoothstep, mix, max, normalize, float } = THREE;
  const color = uniform(new THREE.Vector4()).onRenderUpdate((_, self) => { self.value.fromArray(SKY_FADE_ARRAYS.color); });
  const range = uniform(new THREE.Vector2()).onRenderUpdate((_, self) => { self.value.fromArray(SKY_FADE_ARRAYS.range); });
  const e = normalize(dir).y;
  const f = float(1).sub(smoothstep(range.x, max(range.y, range.x.add(1e-4)), e));
  return mix(rgb, color.xyz, f.mul(color.w));
}

/** The view's own direction to a surface point: world position less the camera's. */
export function skyViewDir() {
  const { uniform, positionWorld } = THREE;
  // Own uniform, not three's `cameraPosition` (the shared render group overruns).
  const cam = uniform(new THREE.Vector3()).onRenderUpdate(({ camera }, self) => { self.value.setFromMatrixPosition(camera.matrixWorld); });
  return positionWorld.sub(cam);
}

/** A sky dome part: the mesh's map (or a flat colour), unlit, faded to the fog colour. */
export function createSkyDomeNode({ map = null, color = 0xffffff }) {
  const { Fn, vec3, vec4, texture, MeshBasicNodeMaterial } = THREE;
  const mat = new MeshBasicNodeMaterial({ fog: false, depthWrite: false, side: THREE.DoubleSide });
  const tint = new THREE.Color(color);
  mat.colorNode = Fn(() => {
    const base = map ? texture(map).rgb.mul(tint) : vec3(tint.r, tint.g, tint.b);
    return vec4(skyFadeMixNode(base, skyViewDir()), 1);
  })();
  return mat;
}
