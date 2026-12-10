// The moving sea on WebGPU (features/webgpu-renderer): water-look.js's GLSL
// as a TSL node material. Same waves, ripples, depth colour, fresnel sky,
// sun glitter, whitecaps and shore foam; the same uniform objects (`u`), read
// live each frame. Left out: the mirrored-world reflection (water-reflection.js
// is stubbed on WebGPU) and the gfx-lab shadows (the lab is off there).
import * as THREE from './vendor/three.module.js';
import { WAVES, WATER_STABLE, waterLookFor, rippleTexture, linear } from './water-look.js';

export function createWaterLookNode(u, w, levelName, sunColor, has, assets) {
  // Read off the namespace: the WebGL build of three has no TSL names, and a named import would stop this file linking there.
  const {
    Fn, float, vec2, vec3, vec4, uniform, texture, cubeTexture, positionLocal,
    modelWorldMatrix, modelWorldMatrixInverse, mix, smoothstep, clamp, exp, sin, cos, pow, length,
    normalize, dot, reflect, max, min, abs, fwidth, varying, MeshBasicNodeMaterial,
  } = THREE;
  // r169's conditional node fails to set up inside varyings; a blend by 0/1 does the same (every branch must be finite).
  const select = (c, a, b) => mix(b, a, float(c));
  // Not three's own `cameraPosition`: that one lives in the shared render
  // group, whose buffer r169 sizes from the first material that uses it, and
  // a later material adding to it overruns the buffer (a WebGPU warning every frame).
  const cameraPosition = uniform(new THREE.Vector3()).onRenderUpdate(({ camera }, self) => { self.value.setFromMatrixPosition(camera.matrixWorld); });
  /** A uniform that follows `u[key].value` (a number) each render. */
  const live = (obj, key) => uniform(obj[key].value).onRenderUpdate(() => obj[key].value);
  const look = waterLookFor(levelName);
  const ripple = rippleTexture();
  assets.push(ripple);
  const wind = w.scrollDirNormal || [0.7, 0.7];
  const len = Math.hypot(wind[0], wind[1]) || 1;
  Object.assign(u, {
    tRipple: { value: ripple },
    uWind: { value: new THREE.Vector2(wind[0] / len, wind[1] / len) },
    uSwell: { value: look.swell },
    uGlitter: { value: look.glitter },
    uFoam: { value: look.foam },
    uBodyDeep: { value: linear(look.deep) },
    uBodyMid: { value: linear(look.mid) },
    uBodyShallow: { value: linear(look.shallow) },
    uSunColor: { value: sunColor },
    tReflect: { value: null },
    uReflectVP: { value: new THREE.Matrix4() },
    uReflectOn: { value: 0 },
    uReflectStrength: { value: 1 },
    uReflectDistort: { value: 0.045 },
  });

  const uTime = live(u, 'uTime'), uSwell = live(u, 'uSwell'), uGlitter = live(u, 'uGlitter'), uFoam = live(u, 'uFoam');
  const uWorldSize = live(u, 'uWorldSize'), uMaxDepth = live(u, 'uMaxDepth'), uIslandSea = live(u, 'uIslandSea');
  const uShallowAlpha = live(u, 'uShallowAlpha'), uAlphaDepth = live(u, 'uAlphaDepth'), uColorDepth = live(u, 'uColorDepth');
  const uWind = uniform(u.uWind.value);
  const uBodyDeep = uniform(u.uBodyDeep.value), uBodyMid = uniform(u.uBodyMid.value), uBodyShallow = uniform(u.uBodyShallow.value);
  const uLightDir = uniform(u.uLightDir.value), uSunColor = uniform(u.uSunColor.value);
  const fogColor = uniform(u.fogColor.value), fogNear = live(u, 'fogNear'), fogFar = live(u, 'fogFar');
  const tRipple = texture(ripple), tLayer1 = texture(u.tLayer1.value);
  const tDepth = has.depth ? texture(u.tDepth.value) : null;
  const tEnv = has.env ? cubeTexture(u.tEnv.value) : null;

  const rip = (uv) => texture(ripple, uv);
  const ripLod0 = (uv) => texture(ripple, uv, float(0));

  // The depth map's value at a map uv; open sea (1) past the map on an island level.
  const seaDepthAt = (uv, lod0 = false) => {
    const outside = uv.x.lessThan(0).or(uv.x.greaterThan(1)).or(uv.y.lessThan(0)).or(uv.y.greaterThan(1));
    const t = lod0 ? texture(u.tDepth.value, uv, float(0)).r : tDepth.uv(uv).r;
    return select(uIslandSea.greaterThan(0.5).and(outside), float(1), t);
  };
  const waveDir = (a) => {
    const c = Math.cos(a), s = Math.sin(a);
    return vec2(uWind.x.mul(c).sub(uWind.y.mul(s)), uWind.x.mul(s).add(uWind.y.mul(c)));
  };

  // Where the vertex goes: the disc follows the camera, the long waves lift it.
  const worldPos = Fn(() => {
    const base = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.toVar();
    const wx = base.x.add(cameraPosition.x).toVar();
    const wz = base.z.add(cameraPosition.z).toVar();
    const p = vec2(wx, wz);
    const depth = has.depth ? seaDepthAt(vec2(p.x, p.y.negate()).div(uWorldSize), true).mul(uMaxDepth) : uMaxDepth;
    const dist = length(p.sub(vec2(cameraPosition.x, cameraPosition.z)));
    const fade = (WATER_STABLE
      ? smoothstep(1.5, 9.0, depth).mul(float(1).sub(smoothstep(120.0, 380.0, dist)))
      : smoothstep(0.4, 7.0, depth).mul(float(1).sub(smoothstep(260.0, 700.0, dist)))).toVar();
    let mx = float(0), my = float(0), mz = float(0);
    for (let i = 0; i < 3; i++) {
      const [a, l, h] = WAVES[i];
      const k = Math.PI * 2 / l;
      const d = waveDir(a);
      const ph = d.x.mul(p.x).add(d.y.mul(p.y)).mul(k).add(uTime.mul(Math.sqrt(9.81 * k)));
      const amp = uSwell.mul(h).mul(fade);
      mx = mx.add(d.x.mul(cos(ph)).mul(amp).mul(0.75));
      mz = mz.add(d.y.mul(cos(ph)).mul(amp).mul(0.75));
      my = my.add(sin(ph).mul(amp));
    }
    return vec3(wx.add(mx), base.y.add(my), wz.add(mz));
  });

  const material = new MeshBasicNodeMaterial();
  material.transparent = true;
  material.depthWrite = false;
  material.side = THREE.DoubleSide;
  material.fog = false;
  material.uniforms = u; // underwater.js and level-sky.js read the uniform objects off the material
  material.userData.waterTsl = true;

  const wp = varying(worldPos(), 'vWaterWorld');
  material.positionNode = modelWorldMatrixInverse.mul(vec4(wp, 1)).xyz;

  material.colorNode = Fn(() => {
    const pw = vec2(wp.x, wp.z).toVar();
    const camToP = vec3(cameraPosition).sub(wp);
    const dist = length(camToP).toVar();
    const V = normalize(camToP).toVar();

    // The sea's depth at this pixel's own place.
    let depth = uMaxDepth;
    let depthSoft = depth;
    let shoreSide = float(1);
    if (has.depth) {
      const dUv = vec2(pw.x, pw.y.negate()).div(uWorldSize).toVar();
      depth = max(seaDepthAt(dUv).mul(uMaxDepth), 0).toVar();
      const wander = rip(pw.mul(0.0043)).rg.sub(0.5).mul(110.0).div(uWorldSize).toVar();
      const TAPS = [[1, 0], [0.71, 0.71], [0, 1], [-0.71, 0.71], [-1, 0], [-0.71, -0.71], [0, -1], [0.71, -0.71]];
      let s0 = float(0);
      for (const [tx, ty] of TAPS) {
        const t = vec2(tx, ty);
        s0 = s0.add(seaDepthAt(dUv.add(wander).add(t.mul(26.0).div(uWorldSize))))
          .add(seaDepthAt(dUv.add(wander).add(t.mul(58.0).div(uWorldSize))));
      }
      s0 = s0.toVar();
      if (WATER_STABLE) {
        let landNear = uMaxDepth;
        for (const [tx, ty] of TAPS) {
          const t = vec2(tx, ty);
          landNear = min(landNear, seaDepthAt(dUv.add(t.mul(30.0).div(uWorldSize))).mul(uMaxDepth));
          landNear = min(landNear, seaDepthAt(dUv.add(t.mul(70.0).div(uWorldSize))).mul(uMaxDepth));
        }
        shoreSide = float(1).sub(smoothstep(0.3, 1.5, min(landNear, depth))).toVar();
      }
      depthSoft = mix(s0.div(16.0).mul(uMaxDepth), depth, float(1).sub(smoothstep(0.5, 5.0, depth)).mul(shoreSide)).toVar();
    }
    const deepShare = smoothstep(0.4, 7.0, depthSoft).toVar();

    // The waves' slope and how near a crest this is.
    let slopeX = float(0), slopeY = float(0), crest = float(0);
    const wobble = rip(pw.mul(0.00197)).b.sub(0.5).mul(26.0).toVar();
    const wobble2 = rip(vec2(pw.y, pw.x).mul(0.00353).add(0.37)).b.sub(0.5).mul(18.0).toVar();
    const far = mix(float(1), float(0.3), smoothstep(110.0, 620.0, dist));
    WAVES.forEach(([a, l, h], i) => {
      const k = Math.PI * 2 / l;
      const d = waveDir(a);
      const ph = d.x.mul(pw.x).add(d.y.mul(pw.y)).mul(k).add(uTime.mul(Math.sqrt(9.81 * k)))
        .add((i % 2 === 1 ? wobble2 : wobble).mul(1 + i * 0.37));
      const amp = uSwell.mul(h).mul(deepShare).mul(far);
      slopeX = slopeX.add(d.x.mul(cos(ph)).mul(amp).mul(k));
      slopeY = slopeY.add(d.y.mul(cos(ph)).mul(amp).mul(k));
      if (i < 4) crest = crest.add(sin(ph).mul(amp));
    });
    slopeX = slopeX.toVar(); slopeY = slopeY.toVar(); crest = crest.toVar();

    // The ripples: three scales drifting different ways.
    const w1 = uWind.mul(uTime).toVar();
    const wn = vec2(uWind.y.negate(), uWind.x).mul(uTime).toVar();
    const warp = rip(pw.mul(0.00271).add(w1.mul(0.0003))).rg.sub(0.5).mul(0.22).toVar();
    const q = vec2(pw.x.mul(0.8).add(pw.y.mul(0.6)), pw.x.mul(-0.6).add(pw.y.mul(0.8))).toVar();
    let r1 = rip(pw.mul(0.0173).add(w1.mul(0.0091)).add(warp)).rgb;
    let r2 = rip(q.mul(0.0617).add(w1.mul(0.0213)).add(wn.mul(0.0071)).add(warp.mul(1.4))).rgb;
    let r3 = rip(pw.mul(0.2113).sub(w1.mul(0.0417)).add(wn.mul(0.0253))).rgb;
    const footprint = WATER_STABLE ? length(fwidth(pw)).toVar() : float(0);
    const keep3 = float(1).sub(smoothstep(0.04, 0.22, footprint));
    const keep2 = float(1).sub(smoothstep(0.18, 0.9, footprint));
    const keep1 = float(1).sub(smoothstep(0.8, 3.5, footprint));
    r3 = mix(vec3(0.5), r3, keep3).toVar();
    r2 = mix(vec3(0.5), r2, keep2).toVar();
    r1 = mix(vec3(0.5), r1, keep1).toVar();
    const patch1 = rip(pw.mul(0.00131).add(w1.mul(0.0007))).b.toVar();
    const gust = patch1.mul(0.9).add(0.55).toVar();
    const near = float(1).sub(smoothstep(90.0, 700.0, dist)).toVar();
    const ripple = r1.rg.sub(0.5).mul(0.5).mul(near.mul(0.6).add(0.4))
      .add(r2.rg.sub(0.5).mul(0.46).mul(near.mul(0.65).add(0.35)))
      .add(r3.rg.sub(0.5).mul(0.42).mul(near))
      .mul(deepShare.mul(0.55).add(0.45)).mul(gust).toVar();

    const keep = mix(float(1), float(0.42), smoothstep(180.0, 1400.0, dist));
    const N = normalize(vec3(slopeX.add(ripple.x).mul(keep), 1.0, slopeY.add(ripple.y).mul(keep))).toVar();
    const NdV = max(dot(N, V), 0).toVar();

    // The body of the water.
    const toMid = float(1).sub(exp(depthSoft.negate().div(max(uColorDepth, 0.5))));
    const toDeep = float(1).sub(exp(depthSoft.negate().div(max(uColorDepth.mul(3.0), 2.0))));
    let body = mix(mix(uBodyShallow, uBodyMid, toMid), uBodyDeep, toDeep).toVar();
    const mottle = tLayer1.uv(pw.mul(0.031).add(w1.mul(0.003))).g.div(0.3);
    body = body.mul(mottle.mul(0.16).add(0.84));
    body = body.mul(patch1.mul(0.28).add(0.86));
    body = body.add(uBodyMid.mul(clamp(crest.mul(0.9).add(ripple.x.mul(0.8)), 0, 0.5)).mul(deepShare)).toVar();

    // The sky in it, at the real angle.
    const Rv = reflect(V.negate(), N).toVar();
    const R = vec3(Rv.x, abs(Rv.y).add(0.02), Rv.z).toVar();
    let sky = vec3(fogColor);
    if (tEnv) {
      sky = mix(vec3(fogColor), tEnv.uv(normalize(R)).level(float(5)).rgb.mul(1.15), smoothstep(0.0, 0.5, R.y).mul(0.45).add(0.55));
    }
    const fresnel = float(0.02).add(pow(float(1).sub(NdV), 5.0).mul(0.8)).toVar();
    let col = mix(body, sky, clamp(fresnel, 0, 1)).toVar();

    // The sun: a hard glitter on the ripples and a wider sheen under it.
    const L = normalize(uLightDir);
    const H = normalize(L.add(V));
    const NdH = max(dot(N, H), 0);
    const sharp = mix(float(1100), float(160), smoothstep(0.05, 1.5, footprint));
    const spark = min(pow(NdH, sharp).mul(3.2).mul(sharp.div(1100.0)), 1.4).mul(r3.b.mul(1.3).add(0.35)).add(pow(NdH, 110.0).mul(0.1));
    col = col.add(uSunColor.mul(spark).mul(uGlitter).mul(smoothstep(0.0, 0.08, L.y))).toVar();

    // Whitecaps and shore foam.
    const capNoise = r2.b.mul(0.6).add(r3.b.mul(0.4));
    const cap = smoothstep(0.66, 0.82, crest.div(max(uSwell, 0.05)).add(capNoise.sub(0.5).mul(0.5)).add(gust.sub(1.0).mul(0.2)))
      .mul(smoothstep(0.5, 0.62, capNoise)).mul(deepShare).mul(near).mul(uFoam).mul(0.7);
    const bands = sin(depth.mul(3.2).add(uTime.mul(0.85)).add(r1.b.mul(6.0))).mul(0.5).add(0.5);
    const edge = float(1).sub(smoothstep(0.1, 1.9, depth.add(r2.b.sub(0.5).mul(1.1))));
    const foamN = r3.b.mul(0.5).add(r2.b.mul(0.5)).add(edge.mul(0.28)).toVar();
    const foamAa = WATER_STABLE ? fwidth(foamN) : float(0);
    const shore = edge.mul(shoreSide).mul(bands.mul(0.55).add(0.45)).mul(smoothstep(float(0.42).sub(foamAa), float(0.62).add(foamAa), foamN));
    const foam = clamp(max(cap, shore.mul(uFoam)), 0, 1).toVar();
    col = mix(col, vec3(0.86, 0.9, 0.9), foam).toVar();

    let alpha = mix(uShallowAlpha, float(0.985), smoothstep(0.0, min(uAlphaDepth.mul(1.1), 3.4), depthSoft));
    alpha = max(alpha, max(foam, clamp(fresnel, 0, 0.9)));

    const fogF = clamp(dist.sub(fogNear).div(max(fogFar.sub(fogNear), 0.001)), 0, 1);
    col = min(col, vec3(4.0));
    col = mix(col, vec3(fogColor), fogF);
    return vec4(col, clamp(alpha, 0, 1));
  })();

  return material;
}
