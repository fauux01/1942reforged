// The moving sea on WebGPU (features/webgpu-renderer): water-look.js's GLSL
// as a TSL node material. Same waves, ripples, depth colour, fresnel sky,
// sun glitter, whitecaps and shore foam; the same uniform objects (`u`), read
// live each frame, and the mirrored world (water-reflection.js) over the sky
// cube, and gfx-lab's light on it (gfx-lab.js `gfxWater`, sun-shadow-tsl.js `gfxWaterLight`).
import * as THREE from './vendor/three.module.js';
import { WAVES, WATER_STABLE, SURF_RANGE, waterLookFor, rippleTexture, linear } from './water-look.js';
import { SUN_SHADOW, sunDirNode, gfxWaterLight } from './sun-shadow-tsl.js';
import { activeWaterSim } from './water-sim-tsl.js';
import { activeOcean, OCEAN_FFT } from './ocean-fft.js';
import { DRY_HULLS, updateDryHulls } from './landing-craft-draft.js';

export function createWaterLookNode(u, w, levelName, sunColor, has, assets) {
  // Read off the namespace: the WebGL build of three has no TSL names, and a named import would stop this file linking there.
  const {
    Fn, float, vec2, vec3, vec4, uniform, texture, cubeTexture, positionLocal,
    modelWorldMatrix, modelWorldMatrixInverse, mix, smoothstep, clamp, exp, sin, cos, pow, length,
    normalize, dot, reflect, max, min, abs, fwidth, varying, MeshBasicNodeMaterial, int, log2, sqrt,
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
  const uClarity = u.uClarity ? live(u, 'uClarity') : float(0);
  const uShallowAlpha = live(u, 'uShallowAlpha'), uAlphaDepth = live(u, 'uAlphaDepth'), uColorDepth = live(u, 'uColorDepth');
  const uWind = uniform(u.uWind.value);
  const uBodyDeep = uniform(u.uBodyDeep.value), uBodyMid = uniform(u.uBodyMid.value), uBodyShallow = uniform(u.uBodyShallow.value);
  const uLightDir = uniform(u.uLightDir.value), uSunColor = uniform(u.uSunColor.value);
  const fogColor = uniform(u.fogColor.value), fogNear = live(u, 'fogNear'), fogFar = live(u, 'fogFar');
  const tRipple = texture(ripple), tLayer1 = texture(u.tLayer1.value);
  const tDepth = has.depth ? texture(u.tDepth.value) : null;
  const tEnv = has.env ? cubeTexture(u.tEnv.value) : null;

  // The mirrored world (water-reflection.js fills `u.tReflect` and `u.uReflectVP` on the frames it draws). The matrix
  // goes as four column uniforms: a Matrix4 uniform did not follow a per-frame copy (sun-shadow-tsl.js).
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  blank.needsUpdate = true;
  assets.push(blank);
  const tReflect = texture(blank).onRenderUpdate(() => u.tReflect.value ?? blank);
  const vpCol = i => uniform(new THREE.Vector4()).onRenderUpdate((_, self) => { self.value.fromArray(u.uReflectVP.value.elements, i * 4); });
  const vp0 = vpCol(0), vp1 = vpCol(1), vp2 = vpCol(2), vp3 = vpCol(3);
  const uReflectOn = live(u, 'uReflectOn'), uReflectStrength = live(u, 'uReflectStrength'), uReflectDistort = live(u, 'uReflectDistort');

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

  // The waves hulls push (water-sim-tsl.js), inside its grid round the camera: `simUv(p)` the grid's uv at world x, z,
  // `simIn(uv)` 1 inside fading to 0 at its edge.
  const sim = activeWaterSim();
  // The simulated sea (ocean-fft.js, `?ocean=fft`): its waves stand in for WAVES and the ripple texture.
  const ocean = activeOcean();
  if (ocean) ocean.setWind(u.uWind.value.x, u.uWind.value.y);
  const oAt = (tex, uv, c) => texture(tex, uv).depth(int(c));
  const uOceanGlint = uniform(OCEAN_FFT.glint).onRenderUpdate(() => OCEAN_FFT.glint);
  const simUv = p => p.sub(sim.origin).div(sim.span);
  const simIn = t => smoothstep(0.0, 0.08, t.x).mul(float(1).sub(smoothstep(0.92, 1.0, t.x)))
    .mul(smoothstep(0.0, 0.08, t.y)).mul(float(1).sub(smoothstep(0.92, 1.0, t.y)));

  // Where the vertex goes: the disc follows the camera, the long waves lift it.
  if (has.depth) {
    const n = Math.min(1024, Math.ceil(u.uWorldSize.value / 2));
    const map = new THREE.DataTexture(new Uint8Array(n*n).fill(255), n, n, THREE.RedFormat);
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.needsUpdate = true;
    assets.push(map);
    u.tShore = { value: map };
  }
  const breaker = (p, shore) => shore.mul(0.55).add(uTime.mul(1.45))
    .add(sin(dot(p, vec2(0.13, 0.097))).mul(0.8));
  const worldPos = Fn(() => {
    const base = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.toVar();
    const wx = base.x.add(cameraPosition.x).toVar();
    const wz = base.z.add(cameraPosition.z).toVar();
    const p = vec2(wx, wz);
    const depth = has.depth ? seaDepthAt(vec2(p.x, p.y.negate()).div(uWorldSize), true).mul(uMaxDepth) : uMaxDepth;
    const horizontal = length(p.sub(vec2(cameraPosition.x, cameraPosition.z)));
    const dist = length(vec3(wx, base.y, wz).sub(cameraPosition)).toVar();
    const fade = (WATER_STABLE
      ? smoothstep(1.5, 9.0, depth).mul(float(1).sub(smoothstep(120.0, 380.0, dist)))
      : smoothstep(0.4, 7.0, depth).mul(float(1).sub(smoothstep(260.0, 700.0, dist)))).toVar();
    let mx = float(0), my = float(0), mz = float(0);
    // The swell and chop scales lift and push the vertex, each read at the mip of the rings' spacing there.
    if (ocean) for (const c of [0, 1]) {
      const lod = max(float(0), log2(horizontal.mul(0.006).div(ocean.L[c] / OCEAN_FFT.N)));
      const a = texture(ocean.dispV[c], p.mul(ocean.invL[c])).level(lod);
      const k = uSwell.mul(fade).mul(OCEAN_FFT.lift);
      mx = mx.add(a.x.mul(k)); my = my.add(a.y.mul(k)); mz = mz.add(a.z.mul(k));
    }
    if (!ocean) for (let i = 0; i < 3; i++) {
      const [a, l, h] = WAVES[i];
      const k = Math.PI * 2 / l;
      const d = waveDir(a);
      const ph = d.x.mul(p.x).add(d.y.mul(p.y)).mul(k).add(uTime.mul(Math.sqrt(9.81 * k)));
      const amp = uSwell.mul(h).mul(fade);
      mx = mx.add(d.x.mul(cos(ph)).mul(amp).mul(0.75));
      mz = mz.add(d.y.mul(cos(ph)).mul(amp).mul(0.75));
      my = my.add(sin(ph).mul(amp));
    }
    if (sim) {
      const t = simUv(p).toVar();
      my = my.add(sim.sample(t, float(0)).r.mul(simIn(t)));
    }
    if (!has.depth) return vec3(wx.add(mx), base.y.add(my), wz.add(mz));
    const uv = vec2(wx, wz.negate()).div(uWorldSize);
    const shore = texture(u.tShore.value, uv).level(0).r.mul(SURF_RANGE).toVar();
    const crest = sin(breaker(p, shore)).mul(0.5).add(0.5).toVar();
    const runup = crest.mul(crest).mul(crest).mul(0.36).sub(0.055).mul(uSwell)
      .mul(float(1).sub(smoothstep(12, 25, shore))).mul(float(1).sub(smoothstep(3, 8, depth)))
      .mul(float(1).sub(smoothstep(24, 72, dist)));
    return vec3(wx.add(mx), base.y.add(my).add(runup), wz.add(mz));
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

  // Local mod (landing-craft-draft.js): no sea inside a landing craft afloat. Each slot is a hull's footprint, a
  // rectangle about its centre (`a.xy`) on its beam axis (`a.zw`); the first slot's update fills them all, once a render.
  const dry = DRY_HULLS.slots.map(([a, b], i) => [
    i === 0 ? uniform(a).onRenderUpdate(({ camera }) => { updateDryHulls(camera, DRY_HULLS.waterLevel); })
      : uniform(a),
    uniform(b),
  ]);
  const dryAt = pw => {
    let out = float(0);
    for (const [a, b] of dry) {
      const d = pw.sub(a.xy);
      const across = abs(dot(d, a.zw)), along = abs(dot(d, vec2(a.w.negate(), a.z)));
      const inside = float(1).sub(smoothstep(b.x.sub(0.1), b.x, across))
        .mul(float(1).sub(smoothstep(b.y.sub(0.1), b.y, along))).mul(b.z);
      out = max(out, inside);
    }
    return out;
  };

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
      // A ridge under 5 m wide is filled to the depth either side of it: the shallower of the two reads 5 m each way,
      // the deepest of four axes. Wake's heightmap carries a 1-3 m line at the surface along its reef's drop-off,
      // which the drawn terrain does not (it lies 4-37 m down there), and it drew a rim of shore foam out at sea
      // (2026-12-14). A beach keeps its depth: across it one side is land.
      let fill = float(0);
      for (const [tx, ty] of [[1, 0], [0, 1], [0.71, 0.71], [0.71, -0.71]]) {
        const o = vec2(tx, ty).mul(5.0 / 2048).mul(2048).div(uWorldSize);
        fill = max(fill, min(seaDepthAt(dUv.add(o), true), seaDepthAt(dUv.sub(o), true)));
      }
      depth = max(depth, fill.mul(uMaxDepth)).toVar();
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
      // On the simulated sea the blurred depth reaches in to 1.5 m: the map's depth is 8-bit (0.2 m steps) over flat reef
      // shelves, and read straight under 5 m it drew terraces of three or four solid colours (2026-12-14).
      depthSoft = mix(s0.div(16.0).mul(uMaxDepth), depth, float(1).sub(smoothstep(0.5, ocean ? 1.5 : 5.0, depth)).mul(shoreSide)).toVar();
    }
    const deepShare = smoothstep(0.4, 7.0, depthSoft).toVar();

    // The waves' slope and how near a crest this is.
    let slopeX = float(0), slopeY = float(0), crest = float(0);
    // The simulated sea's slope (dh/dx, dh/dz), height, fold (J under 1 where a crest bunches) and the spread of the
    // slopes inside the pixel (`cov`: xx, zz, xz), which the mips carry so a far pixel knows how rough its patch is.
    // shortcut: read at the pixel's displaced x, z, not the undisplaced point it came from (off by the sideways push, under a metre).
    let oCov = null, oJ = null, oFocus = null;
    if (ocean) {
      // Only the swell shoals away over the reef; the wind's chop and ripples run over water of any depth. Faded with
      // it they left the lagoon a flat, glassy sheet over the depth colour's blobs (2026-12-14).
      const ampC = [uSwell.mul(mix(float(0.3), float(1), deepShare)), uSwell, uSwell];
      let jxx = float(0), jzz = float(0), jxz = float(0), cov = vec3(0);
      for (let c = 0; c < 3; c++) {
        const uv = pw.mul(ocean.invL[c]);
        const amp = ampC[c].toVar();
        const d = oAt(ocean.deriv, uv, c).mul(amp).toVar();
        const m = oAt(ocean.mom, uv, c).mul(amp.mul(amp));
        const a = oAt(ocean.disp, uv, c).mul(amp);
        slopeX = slopeX.add(d.x); slopeY = slopeY.add(d.y);
        jxx = jxx.add(d.z); jzz = jzz.add(d.w); jxz = jxz.add(a.w);
        if (c === 1) oFocus = d.z.add(d.w);
        if (c === 2) oFocus = oFocus.add(d.z.add(d.w).mul(0.7));
        // A third of the height: the body's lighter crests and the glow through them are tuned to WAVES' half metre.
        crest = crest.add(a.y.mul(0.33));
        cov = cov.add(vec3(max(m.x.sub(d.x.mul(d.x)), 0), max(m.y.sub(d.y.mul(d.y)), 0), m.z.sub(d.x.mul(d.y))));
      }
      // The slope of the pushed surface, and the ripples finer than the finest scale, more of them seen far off.
      slopeX = slopeX.div(max(jxx.add(1), 0.15)).toVar();
      slopeY = slopeY.div(max(jzz.add(1), 0.15)).toVar();
      crest = crest.toVar();
      const unres = float(0.0016).add(smoothstep(30.0, 500.0, dist).mul(0.0035));
      oCov = cov.add(vec3(unres, unres, 0)).toVar();
      oFocus = oFocus.toVar();
      oJ = jxx.add(1).mul(jzz.add(1)).sub(jxz.mul(jxz)).toVar();
    }
    const wobble = rip(pw.mul(0.00197)).b.sub(0.5).mul(26.0).toVar();
    const wobble2 = rip(vec2(pw.y, pw.x).mul(0.00353).add(0.37)).b.sub(0.5).mul(18.0).toVar();
    const far = mix(float(1), float(0.3), smoothstep(110.0, 620.0, dist));
    if (!ocean) WAVES.forEach(([a, l, h], i) => {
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
    // The hulls' waves: their slope off the neighbouring cells, their height on the crest, their foam.
    let simFoam = float(0), simSteep = float(0), simH = float(0);
    if (sim) {
      const t = simUv(pw).toVar();
      const inside = simIn(t).toVar();
      const e = 1 / sim.span * sim.cell;
      const c0 = sim.sample(t).toVar();
      const dx = sim.sample(t.add(vec2(e, 0))).r.sub(sim.sample(t.sub(vec2(e, 0))).r);
      const dz = sim.sample(t.add(vec2(0, e))).r.sub(sim.sample(t.sub(vec2(0, e))).r);
      // The same sign as the long waves' slope above (their N is built from +dh/dx).
      slopeX.addAssign(dx.div(2 * sim.cell).mul(inside));
      slopeY.addAssign(dz.div(2 * sim.cell).mul(inside));
      crest.addAssign(c0.r.mul(1.5).mul(inside));
      simFoam = c0.b.mul(inside).toVar();
      simH = c0.r.mul(inside).toVar();
      simSteep = vec2(dx, dz).length().div(2 * sim.cell).mul(inside).toVar();
    }

    // The ripples: three scales drifting different ways.
    const w1 = uWind.mul(uTime).toVar();
    const wn = vec2(uWind.y.negate(), uWind.x).mul(uTime).toVar();
    // Softer than the 0.22 it was: it twisted the two big ripple layers into wood-grain swirls across the far sea.
    const warp = rip(pw.mul(0.00271).add(w1.mul(0.0003))).rg.sub(0.5).mul(0.12).toVar();
    const q = vec2(pw.x.mul(0.8).add(pw.y.mul(0.6)), pw.x.mul(-0.6).add(pw.y.mul(0.8))).toVar();
    let r1 = rip(pw.mul(0.0173).add(w1.mul(0.0091)).add(warp)).rgb;
    let r2 = rip(q.mul(0.0617).add(w1.mul(0.0213)).add(wn.mul(0.0071)).add(warp.mul(1.4))).rgb;
    const fine = rip(pw.mul(0.2113).sub(w1.mul(0.0417)).add(wn.mul(0.0253))).toVar();
    let r3 = fine.rgb;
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
    const ripple = ocean ? vec2(0) : r1.rg.sub(0.5).mul(0.5).mul(near.mul(0.6).add(0.4))
      .add(r2.rg.sub(0.5).mul(0.46).mul(near.mul(0.65).add(0.35)))
      .add(r3.rg.sub(0.5).mul(0.42).mul(near))
      .mul(deepShare.mul(0.55).add(0.45)).mul(gust)
      // Calmer as the view grazes: there a pixel spans many ripples whose tilts average out, and at full strength each
      // swung the near-mirror reflection bright and dark, the far sea read as streaky wood grain (2026-12-14).
      .mul(mix(float(0.22), float(1), smoothstep(0.02, 0.4, V.y))).toVar();

    const keep = mix(float(1), float(0.42), smoothstep(180.0, 1400.0, dist));
    const N = (ocean
      // The true normal (-dh/dx, 1, -dh/dz), unflattened with distance: the slopes' spread (`oCov`) widens the glitter instead.
      ? normalize(vec3(slopeX.negate(), 1.0, slopeY.negate()))
      : normalize(vec3(slopeX.add(ripple.x).mul(keep), 1.0, slopeY.add(ripple.y).mul(keep)))).toVar();
    if (ocean) {
      // Specular anti-aliasing: the slope's change across the pixel widens the lobe too.
      const gx = fwidth(slopeX), gy = fwidth(slopeY);
      oCov.addAssign(vec3(gx.mul(gx), gy.mul(gy), 0).mul(0.25));
    }
    const NdV = max(dot(N, V), 0).toVar();

    // The body of the water.
    const toMid = float(1).sub(exp(depthSoft.negate().div(max(uColorDepth, 0.5))));
    const toDeep = float(1).sub(exp(depthSoft.negate().div(max(uColorDepth.mul(3.0), 2.0))));
    let body = mix(mix(uBodyShallow, uBodyMid, toMid), uBodyDeep, toDeep).toVar();
    if (ocean && has.depth) {
      // The floor's own colour under clear water: sand, weed and coral at four scales (about 70, 18, 7 and 3 m), as
      // much as the water lets the floor show. The depth alone gave each of the map's flat reef shelves one flat colour,
      // in large uniform blobs (2026-12-14).
      // Each scale is turned to its own angle and warped by the widest one, so no two line up and the texture's tiling
      // does not show as a grid (the owner saw a repeating pattern over the lagoon, 2026-12-14).
      const rot = (q, c, sn) => vec2(q.x.mul(c).sub(q.y.mul(sn)), q.x.mul(sn).add(q.y.mul(c)));
      const warp = rip(pw.mul(0.0061).add(0.17)).rg.sub(0.5).mul(40.0).toVar();
      const pq = pw.add(warp).toVar();
      const big = rip(rot(pw, 0.83, 0.56).mul(0.0089).add(0.31)).b.sub(0.5).toVar();
      const mott = big.mul(1.1)
        .add(rip(rot(pq, 0.34, -0.94).mul(0.0347).add(0.73)).b.sub(0.5).mul(0.6))
        .add(rip(rot(pq, -0.71, 0.70).mul(0.091).add(0.19)).b.sub(0.5).mul(0.3)).toVar();
      const clear = float(1).sub(toDeep).mul(float(1).sub(smoothstep(0.0, 1.2, depthSoft)).mul(0.6).negate().add(1)).toVar();
      // Light the waves focus on the floor (caustics): bright where the chop and ripples bunch the surface into lenses,
      // moving with them. It is what makes clear shallows read as water and not a painted floor.
      // Faded in and out by the widest scale, so the simulated sea's 64 m tile does not repeat across the lagoon.
      const caus = clamp(oFocus.mul(-1.5), -0.2, 0.4).mul(smoothstep(-0.25, 0.3, rip(rot(pw, -0.45, 0.89).mul(0.0053).add(0.6)).b.sub(0.5)));
      body = body.mul(caus.mul(clear).add(1)).toVar();
      body = body.mul(mott.mul(0.55).mul(clear).add(1))
        .add(vec3(0.05, 0.045, 0.02).mul(max(mott, 0)).mul(clear)).toVar();
    }
    const mottle = tLayer1.uv(pw.mul(0.031).add(w1.mul(0.003))).g.div(0.3);
    // Not on the simulated sea: the mottle and the slow patches were the blotches that read as oil paint from the air.
    if (!ocean) {
      body = body.mul(mottle.mul(0.16).add(0.84));
      body = body.mul(patch1.mul(0.28).add(0.86));
    }
    body = body.add(uBodyMid.mul(clamp(crest.mul(0.9).add(ripple.x.mul(0.8)), 0, 0.5)).mul(deepShare)).toVar();
    // gfx-lab.js `gfxWater`: the sun's and the hills' shadow and the tuned light on the body, the tuned sun on the glint.
    const gfx = gfxWaterLight(wp);
    body = body.mul(gfx.body).toVar();

    // The sky in it, at the real angle.
    const Rv = reflect(V.negate(), N).toVar();
    const R = vec3(Rv.x, abs(Rv.y).add(0.02), Rv.z).toVar();
    let sky = vec3(fogColor);
    if (tEnv) {
      sky = mix(vec3(fogColor), tEnv.uv(normalize(R)).level(float(5)).rgb.mul(1.15), smoothstep(0.0, 0.5, R.y).mul(0.45).add(0.55));
    }
    // The world itself in the sea where the mirrored view holds it, bent by the waves' slope, faded at that view's
    // edges. Weighted, not branched (every term finite): r169's `If` swallows the graph after it.
    const rc = vp0.mul(wp.x).add(vp1.mul(wp.y)).add(vp2.mul(wp.z)).add(vp3).toVar();
    const ruv = rc.xy.div(max(rc.w, 1e-4)).mul(0.5).add(0.5)
      .add(vec2(N.x, N.z).mul(uReflectDistort).mul(near.mul(0.65).add(0.35))).toVar();
    // Upper edges as 1 - smoothstep(0.95, 1, x): WGSL leaves a downhill smoothstep (the GLSL's `smoothstep(1.0, 0.95, x)`) undefined.
    const rEdge = smoothstep(0.0, 0.05, ruv.x).mul(float(1).sub(smoothstep(0.95, 1.0, ruv.x))).mul(smoothstep(0.0, 0.05, ruv.y)).mul(float(1).sub(smoothstep(0.95, 1.0, ruv.y)));
    // WebGPU's target rows run top down: v is 1 - y.
    const rUv = clamp(ruv, 0.002, 0.998);
    // shortcut: no NaN check on the half-float target (WGSL has no isnan); add one if a NaN ever shows as a black sea.
    const refl = min(tReflect.uv(vec2(rUv.x, float(1).sub(rUv.y))).rgb, vec3(4.0));
    sky = mix(sky, refl, uReflectOn.mul(uReflectStrength).mul(rEdge).mul(select(rc.w.greaterThan(0), float(1), float(0)))).toVar();
    // On the simulated sea, Fresnel off a part-smoothed normal: at a grazing view the facets you see tilt towards you,
    // so the far sea stays a bright mirror instead of going dark wherever a slope faces away.
    const NdVf = ocean ? max(dot(normalize(mix(N, vec3(0, 1, 0), 0.45)), V), 0) : NdV;
    const fresnel = float(0.02).add(pow(float(1).sub(NdVf), 5.0).mul(0.8)).toVar();
    let col = mix(body, sky, clamp(fresnel, 0, 1)).toVar();

    // The sun: a hard glitter on the ripples and a wider sheen under it.
    const L = SUN_SHADOW.on ? sunDirNode() : normalize(uLightDir);
    const H = normalize(L.add(V));
    const NdH = max(dot(N, H), 0);
    const sharp = mix(float(1100), float(160), smoothstep(0.05, 1.5, footprint));
    let spark = min(pow(NdH, sharp).mul(3.2).mul(sharp.div(1100.0)), 1.4).mul(r3.b.mul(1.3).add(0.35)).add(pow(NdH, 110.0).mul(0.1));
    if (ocean) {
      // web-ocean's glitter: the share of the pixel's facets tilted to mirror the sun, from the slopes' Gaussian spread.
      // Near, a few sharp sparkles; far, one broad road of light.
      const hs = vec2(H.x, H.z).negate().div(max(H.y, 1e-3));
      const dx = hs.x.sub(slopeX), dz = hs.y.sub(slopeY);
      const det = max(oCov.x.mul(oCov.y).sub(oCov.z.mul(oCov.z)), 1e-10);
      const e = dx.mul(dx).mul(oCov.y).add(dz.mul(dz).mul(oCov.x)).sub(dx.mul(dz).mul(oCov.z).mul(2)).div(det);
      const pdf = exp(e.mul(-0.5)).div(sqrt(det).mul(Math.PI * 2));
      const hy2 = H.y.mul(H.y);
      const fh = float(0.02).add(pow(float(1).sub(clamp(dot(V, H), 0, 1)), 5.0).mul(0.98));
      spark = min(pdf.div(max(hy2.mul(hy2), 1e-6)).mul(fh).div(max(V.y, 0.02).mul(4)).mul(uOceanGlint), 24.0);
    }
    col = col.add(uSunColor.mul(gfx.glint).mul(spark).mul(uGlitter).mul(smoothstep(0.0, 0.08, L.y))).toVar();
    // Light through the crests: a wave's thin top, seen against a low sun, glows the water's own green-blue.
    const back = pow(max(dot(V.negate(), vec3(L.x, 0, L.z).normalize()), 0), 3.0).mul(float(1).sub(smoothstep(0.15, 0.6, L.y)).mul(0.7).add(0.3));
    const thin = clamp(crest.mul(0.8).add(simH.mul(2.5)).add(ripple.x.mul(0.6)), 0, 1).mul(deepShare).mul(near);
    col = col.add(mix(uBodyMid, vec3(0.12, 0.42, 0.36), 0.6).mul(uSunColor).mul(gfx.glint).mul(back).mul(thin).mul(0.55)).toVar();

    // Whitecaps and shore foam.
    const capNoise = r2.b.mul(0.6).add(r3.b.mul(0.4));
    const cap = ocean
      // Whitecaps where the surface folds over (web-ocean): J falls under ~0.4 at a breaking crest.
      ? float(1).sub(smoothstep(0.05, 0.45, oJ)).mul(smoothstep(0.35, 0.65, capNoise)).mul(deepShare).mul(near).mul(uFoam).mul(0.85)
      : smoothstep(0.66, 0.82, crest.div(max(uSwell, 0.05)).add(capNoise.sub(0.5).mul(0.5)).add(gust.sub(1.0).mul(0.2)))
      .mul(smoothstep(0.5, 0.62, capNoise)).mul(deepShare).mul(near).mul(uFoam).mul(0.7);
    const detail = float(1).sub(smoothstep(0.24, 1.15, footprint))
      .mul(float(1).sub(smoothstep(42, 140, dist)));
    // The outer mesh rings span whole beaches. Sample the filtered distance
    // field per pixel so the foam stays anchored as those rings follow the eye.
    const reach = has.depth ? texture(u.tShore.value, vec2(pw.x, pw.y.negate()).div(uWorldSize))
      .r.mul(SURF_RANGE).toVar() : float(SURF_RANGE);
    const phase = breaker(pw, reach).add(r2.b.sub(0.5).mul(0.55)).toVar();
    const grain = r3.b.sub(0.5).mul(0.65).add(r1.b.sub(0.5).mul(0.45)).toVar();
    // Bend and erode the cell edges with the moving ripple field. Fine
    // bubbles break up the large pockets of clear water behind the crest.
    const pockets = rip(q.mul(0.077).add(w1.mul(0.013)).add(r1.rg.mul(0.072))
      .add(r2.rg.mul(0.024))).a;
    const cells = smoothstep(0.31, 0.83, pockets.mul(0.73).add(fine.a.mul(0.38)).add(grain.mul(1.7)));
    const patches = smoothstep(0.29, 0.66, r1.b.mul(0.7).add(r2.b.mul(0.3)));
    // A bright lip at the top of the swell, with torn foam on the seaward face.
    const lip = smoothstep(0.78, 1.04, sin(phase).add(grain.mul(0.65)));
    const trail = smoothstep(0.05, 0.92, sin(phase.sub(0.86)));
    const washIn = float(1).sub(smoothstep(0.1, 3.6, reach.add(grain.mul(3))));
    const froth = max(lip.mul(patches.mul(0.6).add(0.41)),
      max(trail, washIn).mul(cells.mul(0.58).add(0.13)).mul(patches.mul(0.65).add(0.5)));
    // Keep the moving white front after the bubbles become subpixel.
    // Average unresolved waves into a soft band instead of flickering.
    const swell = smoothstep(0.43, 1, sin(phase.add(wobble.mul(0.12))));
    const breaking = smoothstep(0.27, 0.67, r1.b.mul(0.62).add(patch1.mul(0.38)));
    const unresolved = smoothstep(1.2, 5.5, footprint);
    const broad = mix(swell.mul(0.76).add(0.08), float(0.27), unresolved)
      .mul(breaking.mul(0.94).add(0.24));
    const strand = float(1).sub(smoothstep(0, 6, reach)).mul(0.26);
    const shore = !has.depth ? float(0) : mix(max(broad, strand), froth, detail)
      .mul(float(1).sub(smoothstep(12, 25, reach)))
      .mul(float(1).sub(smoothstep(3, 8, depth)))
      // Clear at the waterline itself: opaque foam there showed every depth-test flip between the sea and the sand,
      // worst from a seat's 0.1 m near plane (2026-12-17, features/water-look).
      .mul(smoothstep(0.0, 0.6, depth));
    // The hulls' foam, broken into streaks and patches by the ripples, thinning to lace as it fades.
    const lace = r3.b.mul(0.55).add(r2.b.mul(0.45)).toVar();
    // Broken up at any strength: thick water reads as white with dark gaps, thin as lace, and the steep crests of
    // the hulls' waves (the arms of the V) break white in lines.
    const wash = max(smoothstep(0.28, 0.72, simFoam.mul(lace.mul(1.1).add(0.25))),
      smoothstep(0.16, 0.34, simSteep).mul(smoothstep(0.45, 0.7, lace))).mul(0.95);
    const foam = clamp(max(max(cap, shore.mul(uFoam)), wash), 0, 1).toVar();
    col = mix(col, vec3(0.86, 0.9, 0.9), foam).toVar();

    // A level with its own clarity (scene.json water.clarity, m) sees its floor fade out as light does in clear
    // water, 1 - e^(-depth / clarity), from a tint at the waterline: the reef's detail stays down to several metres
    // (Gavutu's lagoon, 2026-12-19). Without one, the stock curve, opaque by about 3 m.
    const clearSea = float(uClarity.greaterThan(0.01));
    const stock = mix(uShallowAlpha, float(0.985), smoothstep(0.0, min(uAlphaDepth.mul(1.1), 3.4), depthSoft));
    const seen = clamp(float(1).sub(exp(depthSoft.negate().div(max(uClarity, 0.1)))).mul(0.9).add(0.18), 0, 0.985);
    let alpha = mix(stock, seen, clearSea).toVar();
    alpha = max(alpha, max(foam, clamp(fresnel, 0, 0.9)));
    // The simulated sea's shallows keep most of the water's own colour, waves, caustics and sky, past the first metre:
    // the plain sand under them, seen through almost clear water, read as a still painting.
    if (ocean) alpha = max(alpha, smoothstep(0.3, 1.6, depthSoft).mul(mix(float(0.7), float(0.3), clearSea)));

    // Fade the hard intersection with the sand as it becomes subpixel.
    if (has.depth) alpha = max(foam, alpha.mul(mix(smoothstep(0, 0.8, depth), float(1), detail)));
    const fogF = clamp(dist.sub(fogNear).div(max(fogFar.sub(fogNear), 0.001)), 0, 1);
    col = min(col, vec3(4.0));
    col = mix(col, vec3(fogColor), fogF);
    alpha = alpha.mul(float(1).sub(dryAt(pw)));
    return vec4(col, clamp(alpha, 0, 1));
  })();

  return material;
}
