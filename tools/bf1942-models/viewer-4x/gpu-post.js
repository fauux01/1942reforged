// The post chain on WebGPU (features/webgpu-renderer): post-fx.js's final
// grade (`COMPOSITE`) and its bloom as TSL PostProcessing. The level's look
// (GRADES) the same; left out: the height fog, occlusion, motion blur, scope,
// suppression and G-tunnel passes, which belong to the GLSL chain.
import * as THREE from './vendor/three.module.js';
import { GRADES, gradeFor } from './post-fx.js';

/** `levelName()`: the level's name once it is up ('' before). Returns `{ render() }`. */
export function createGpuPost(renderer, scene, camera, levelName) {
  const {
    QuadMesh, NodeMaterial, texture, Fn, float, vec3, vec4, uniform, screenUV, mix, clamp, dot, smoothstep, length, pow, step,
    neutralToneMapping, bloom, sRGBToLinearSRGB,
  } = THREE;
  // The world into a half-float target by hand, then one screen quad: the
  // PassNode's nested render drew nothing once a game was deployed.
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  const target = new THREE.RenderTarget(Math.max(1, size.x), Math.max(1, size.y), { type: THREE.HalfFloatType, samples: 4 });
  target.depthBuffer = true;
  const quadMaterial = new NodeMaterial();
  const quad = new QuadMesh(quadMaterial);

  let grade = GRADES.neutral, name = null;
  const live = (get) => uniform(get()).onRenderUpdate(() => get());
  const g = () => grade;
  const exposure = live(() => g().exposure), saturation = live(() => g().saturation), contrast = live(() => g().contrast);
  const warmth = live(() => g().warmth), vignette = live(() => g().vignette), bloomK = live(() => g().bloom);
  const lift = uniform(new THREE.Vector3()).onRenderUpdate((_, s) => { s.value.fromArray(g().lift); });
  const gain = uniform(new THREE.Vector3(1, 1, 1)).onRenderUpdate((_, s) => { s.value.fromArray(g().gain); });

  const sceneTex = texture(target.texture);
  const glow = bloom(sceneTex, 0.55, 0.8, 0.82);
  // The same strength/radius/threshold the grade names, read each frame.
  glow.strength.value = grade.bloom; glow.radius.value = grade.bloomRadius; glow.threshold.value = grade.bloomThreshold;

  const toSRGB = c => mix(c.mul(12.92), pow(c, vec3(1 / 2.4)).mul(1.055).sub(0.055), step(0.0031308, c));
  quadMaterial.fragmentNode = Fn(() => {
    let c = sceneTex.rgb.add(glow.rgb.mul(bloomK)).toVar();
    c = neutralToneMapping(c, exposure);
    c = clamp(c, 0, 1);
    c = c.mul(vec3(float(1).add(warmth), 1, float(1).sub(warmth)));
    const l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, saturation);
    c = toSRGB(clamp(c, 0, 1));
    c = c.sub(0.5).mul(contrast).add(0.5);
    c = gain.mul(c.add(lift.mul(float(1).sub(c))));
    const d = screenUV.sub(0.5);
    const v = float(1).sub(smoothstep(0.2, 0.95, length(d.mul(vec3(1, 0.85, 0).xy))));
    c = c.mul(mix(float(1), v, vignette));
    // The canvas encodes sRGB itself: hand it the linear value of this display-space result.
    return vec4(sRGBToLinearSRGB(clamp(c, 0, 1)), 1);
  })();

  const api = {
    quadMaterial, sceneTex, glow, target,
    render() {
      const n = levelName();
      if (n !== name) {
        name = n;
        grade = GRADES[gradeFor(n)] ?? GRADES.neutral;
        glow.strength.value = grade.bloom; glow.radius.value = grade.bloomRadius; glow.threshold.value = grade.bloomThreshold;
      }
      renderer.getDrawingBufferSize(size);
      if (size.x !== target.width || size.y !== target.height) target.setSize(Math.max(1, size.x), Math.max(1, size.y));
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(prev);
      quad.render(renderer);
    },
  };
  globalThis.__gpuPost = api;
  return api;
}
