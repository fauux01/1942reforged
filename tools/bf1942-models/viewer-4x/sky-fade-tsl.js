// The sky fade (sky-fade.js) on WebGPU (features/webgpu-renderer): the same
// "fog colour toward the horizon" mix as a TSL node, and the sky dome's
// material that uses it. The cube-background patch of the GLSL path has no
// counterpart here: a cube background is not faded on WebGPU.
import * as THREE from './vendor/three.module.js';
import { SKY_FADE_ARRAYS } from './sky-fade.js';
import { groundFogSky } from './ground-fog-tsl.js';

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
    const dir = skyViewDir();
    return vec4(groundFogSky(skyFadeMixNode(base, dir), dir), 1);
  })();
  return mat;
}

/** A cube sky as the scene's background node: WebGPU's own cube background takes neither the fade nor the ground fog,
 *  and drops `scene.backgroundRotation` (the sky's yaw), so this does all three. One node per cube. */
const cubeNodes = new WeakMap();
export function skyCubeNode(tex, scene) {
  if (cubeNodes.has(tex)) return cubeNodes.get(tex);
  const { Fn, vec3, vec4, cubeTexture, normalWorld, uniform, cos, sin } = THREE;
  const yaw = uniform(0).onRenderUpdate((_, s) => { s.value = scene.backgroundRotation?.y ?? 0; });
  const node = Fn(() => {
    const d = normalWorld;
    // WebGL samples R(yaw) * (-x, y, z); the cube node flips x after this, so the turn goes the other way here.
    const c = cos(yaw.negate()), s = sin(yaw.negate());
    const uv = vec3(c.mul(d.x).add(s.mul(d.z)), d.y, s.negate().mul(d.x).add(c.mul(d.z)));
    return vec4(groundFogSky(skyFadeMixNode(cubeTexture(tex, uv).rgb, d), d), 1);
  })();
  cubeNodes.set(tex, node);
  return node;
}
