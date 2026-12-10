// The terrain's detail stage on WebGPU (features/webgpu-renderer):
// level-shading.js `bindTerrainDetail`'s GLSL as a TSL node material. The
// engine's `tile + detail - 0.5` in display space, with the detail map's
// offsets broken up by a world noise (DETAIL_BREAK). Left out: the relief
// (normal-map lighting), which the GLSL path only adds for levels that carry
// a terrain normal map.
import * as THREE from './vendor/three.module.js';

export function createTerrainDetailNode(m, { detail, repeats, breakScale, breakOn, levels, bias }) {
  const {
    Fn, float, vec2, vec3, vec4, uniform, texture, uv, positionLocal, modelWorldMatrix,
    mix, smoothstep, clamp, floor, fract, sin, dot, dFdx, dFdy, linearSRGBTosRGB, sRGBToLinearSRGB,
    MeshBasicNodeMaterial,
  } = THREE;
  const mat = new MeshBasicNodeMaterial();
  mat.side = m.side;
  mat.name = m.name;
  mat.fog = true;
  mat.colorNode = Fn(() => {
    const base = m.map ? texture(m.map).rgb : vec3(1);
    const duv = uv().mul(repeats).toVar();
    const dux = dFdx(duv).mul(Math.pow(2, bias)).toVar();
    const duy = dFdy(duv).mul(Math.pow(2, bias)).toVar();
    const grain = (off) => texture(detail, duv.add(off)).grad(dux, duy).rgb;
    let dev;
    if (breakOn) {
      const wp = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz;
      const hash = p => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
      const noise = p => {
        const i = floor(p), f = fract(p);
        const u = f.mul(f).mul(float(3).sub(f.mul(2)));
        return mix(mix(hash(i), hash(i.add(vec2(1, 0))), u.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), u.x), u.y);
      };
      const k = noise(vec2(wp.x, wp.z).mul(breakScale)).mul(levels).toVar();
      const ia = floor(k);
      const offA = sin(vec2(3, 7).mul(ia)), offB = sin(vec2(3, 7).mul(ia.add(1)));
      const ga = grain(offA), gb = grain(offB);
      const w = smoothstep(0.2, 0.8, fract(k).sub(dot(ga.sub(gb), vec3(1)).mul(0.1)));
      dev = mix(ga, gb, w).sub(0.5);
    } else {
      dev = grain(vec2(0)).sub(0.5);
    }
    const out = sRGBToLinearSRGB(clamp(linearSRGBTosRGB(base).add(dev), 0, 1));
    return vec4(out, 1);
  })();
  return mat;
}

// The engine's combines in display space, shared by the two below.
function srgbHelpers() {
  const { linearSRGBTosRGB, sRGBToLinearSRGB } = THREE;
  return { toS: linearSRGBTosRGB, fromS: sRGBToLinearSRGB };
}

/** A lightmapped static: `2 * base * lightmap` in display space (ledger LM-4). */
export function createLightmappedNode(m, lightMap) {
  const { Fn, vec3, vec4, float, texture, attribute, min, MeshBasicNodeMaterial } = THREE;
  const { toS, fromS } = srgbHelpers();
  const mat = new MeshBasicNodeMaterial({ side: m.side, alphaTest: m.alphaTest || 0, transparent: m.transparent });
  mat.name = m.name;
  mat.colorNode = Fn(() => {
    const base = m.map ? texture(m.map) : vec4(1, 1, 1, 1);
    const lm = texture(lightMap, attribute('uv1', 'vec2')).rgb;
    return vec4(fromS(min(vec3(1), toS(base.rgb).mul(lm.mul(2.0)))), base.a);
  })();
  return mat;
}

/** The fixed-function light on a vehicle or a bare static (bindDynamicShading):
 *  `2 * clamp01( floor + sun * diffuse * N.L )` times the texture, in display
 *  space, then the mesh's shade. No reflection or highlight stage. */
export function createDynamicLitNode(m, { floor, sun, dir, diffuse, shade, depthWrite }) {
  const { Fn, vec3, vec4, uniform, texture, normalWorld, faceDirection, max, min, dot, normalize, MeshBasicNodeMaterial } = THREE;
  const { toS, fromS } = srgbHelpers();
  const mat = new MeshBasicNodeMaterial({
    side: m.side, alphaTest: m.alphaTest || 0, transparent: m.transparent, opacity: m.opacity, depthWrite,
  });
  mat.name = m.name;
  const tint = uniform(m.color ? m.color.clone() : new THREE.Color(1, 1, 1));
  const shadeU = uniform(shade);
  mat.colorNode = Fn(() => {
    const base = m.map ? texture(m.map) : vec4(1, 1, 1, 1);
    const n = normalize(normalWorld.mul(faceDirection));
    const lit = min(vec3(1), vec3(...floor).add(vec3(...sun).mul(vec3(...diffuse)).mul(max(dot(n, vec3(...dir)), 0)))).mul(2.0);
    const rgb = fromS(min(vec3(1), toS(base.rgb.mul(tint)).mul(lit)).mul(shadeU.xyz));
    return vec4(rgb, base.a);
  })();
  return mat;
}
