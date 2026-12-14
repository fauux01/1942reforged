// The level sky's cloud layer on WebGPU (features/webgpu-renderer):
// level-sky.js `setupClouds`' ShaderMaterial as a TSL node material, faded
// into the fog colour as the dome is (sky-fade-tsl.js). `u` is the page's
// cloud uniform object, read live every render.
import * as THREE from './vendor/three.module.js';
import { skyFadeMixNode, skyViewDir } from './sky-fade-tsl.js';
import { groundFogSky } from './ground-fog-tsl.js';

export function createCloudNode(u) {
  const { Fn, float, vec2, vec4, uniform, texture, positionWorld, smoothstep, distance, MeshBasicNodeMaterial } = THREE;
  const live = key => uniform(u[key].value).onRenderUpdate(() => u[key].value);
  const uSpan = live('uSpan'), uFadeStart = live('uFadeStart'), uFadeEnd = live('uFadeEnd');
  const uOffset = uniform(u.uOffset.value), uCam = uniform(u.uCam.value);
  const mat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
  mat.colorNode = Fn(() => {
    const wxz = vec2(positionWorld.x, positionWorld.z);
    const c = texture(u.map.value, wxz.div(uSpan).add(uOffset));
    const fade = float(1).sub(smoothstep(uFadeStart, uFadeEnd, distance(wxz, uCam)));
    const dir = skyViewDir();
    return vec4(groundFogSky(skyFadeMixNode(c.rgb, dir), dir), c.a.mul(fade));
  })();
  return mat;
}
