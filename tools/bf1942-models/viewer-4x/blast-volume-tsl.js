// blast-volume.js's fireball and blast-flame.js's close flames as TSL node
// materials for WebGPU (features/webgpu-renderer). Same raymarches; the game's
// fog (fog-tsl.js `fogAt`) on premultiplied colour, as blast-fx-tsl.js does
// (no depth stop at walls: no depth texture here).
import * as THREE from './vendor/three.module.js';
import { fogAt } from './fog-tsl.js';
import { lampSmokeAt, lampFrontPix } from './lamp-light-tsl.js';
import { cameraNodes, liveNum, liveVal } from './fx-camera-tsl.js';

const {
  Fn, If, Loop, Break, Continue, Discard, float, vec2, vec3, vec4, uniform, texture3D, varying,
  positionWorld, screenCoordinate, normalize, dot, sqrt, max, min, clamp, smoothstep, pow, exp, fract, length, mix, select,
} = THREE;

function premultShell(inside) {
  const m = new THREE.MeshBasicNodeMaterial();
  m.transparent = true; m.depthWrite = false; m.fog = false;
  m.side = inside ? THREE.BackSide : THREE.FrontSide; m.depthTest = !inside;
  m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  return m;
}

// The game's fog to the point `at` (blast-fog.js GF_PREMULT), on a premultiplied (colour, cover).
const fogged = (rgb, cover, at, camPos) => {
  const { F, C } = fogAt(at, length(at.sub(camPos)));
  return vec4(rgb.mul(float(1).sub(F)).add(C.mul(F).mul(cover)), cover);
};

const fireRamp = h0 => {
  const h = clamp(h0, 0, 1);
  return vec3(smoothstep(0.05, 0.4, h), smoothstep(0.3, 0.75, h), smoothstep(0.7, 1.0, h)).mul(h.mul(h).mul(2.4).add(0.2));
};
const ign = () => fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189));

/**
 * The fireball (blast-volume.js FRAG, reworked for WebGPU 2026-12-17). The
 * owner: "super blurry/low res". It marched filtered white noise at about 15
 * cells across the ball; now billows from a Perlin-Worley noise (about four
 * across, with two finer octaves), their edges eroded by a Worley detail
 * channel (blast-noise.js), 48 steps, a rim a third as soft, smoke shadowed by
 * what is above it, lit warm from the fire inside it and by the combat light's
 * flashes at its centre (`uFlash`, blast-volume.js). `U`: one slot's uniforms.
 */
export const VOLUME_LOOK = {
  /** Extinction across the ball's radius: high, so the puffs read as surfaces, not haze. */
  density: 20,
  /** Noise scale of the billows and of the edge detail (per ball radius). */
  billow: 0.5, detail: 1.8,
  /** How far the billows push the surface, and how much the detail eats at it. */
  push: 2.2, erode: 0.6,
  /** The rim's width in shape units (the old one was 0.4). */
  rim: 0.08,
  /** How dark the ball above makes the smoke under it. */
  shadow: 2.6,
  /** The smoke's light: what reaches it everywhere, what the sun adds on top,
   *  and how much each puff's own slope toward the sun shades it. */
  ambient: 0.06, sun: 0.45, form: 0.5,
};

export function createVolumeNode(U, inside) {
  const hd = U.uNoiseHD.value;
  const look = key => uniform(VOLUME_LOOK[key]).onRenderUpdate(() => VOLUME_LOOK[key]);
  const L = Object.fromEntries(Object.keys(VOLUME_LOOK).map(key => [key, look(key)]));
  const n = k => liveNum(U, k), v = k => liveVal(U, k);
  const uCenter = v('uCenter'), uBound = v('uBound'), uLight = v('uLight'), uFlash = v('uFlash');
  const uRadius = n('uRadius'), uT = n('uT'), uAge = n('uAge'), uSeed = n('uSeed'), uGround = n('uGround'), uHeat = n('uHeat'), uGlow = n('uGlow');
  const { camPos } = cameraNodes();
  const vWorld = varying(positionWorld, 'bvWorld');
  const m = premultShell(inside);
  m.name = 'blast volume (tsl)';
  // The billows' mean (blast-noise.js R) is about 0.67: centred on it.
  const MEAN = 0.67;
  m.colorNode = Fn(() => {
    const ro = camPos;
    const rd = normalize(vWorld.sub(ro));
    const oc = ro.sub(uBound.xyz);
    const b = dot(oc, rd);
    const hh = b.mul(b).sub(dot(oc, oc).sub(uBound.w.mul(uBound.w)));
    If(hh.lessThan(0), () => { Discard(); });
    const h = sqrt(max(hh, 0));
    const t0 = max(b.negate().sub(h), 0), t1 = b.negate().add(h);
    If(t1.lessThanEqual(t0), () => { Discard(); });
    const N = 48;
    const dt = t1.sub(t0).div(N);
    const jit = ign();
    const grow = float(1).sub(pow(float(1).sub(uT), 3));
    const r = uRadius.mul(grow.mul(0.5).add(0.38));
    const c = uCenter.add(vec3(0, uRadius.mul(0.28).mul(uT), 0));
    const lamp = lampSmokeAt(uCenter).toVar();            // the night's lamps on the cloud (lamp-light-tsl.js)
    const fade = float(1).sub(smoothstep(0.72, 1.0, uT));
    const cool = pow(float(1).sub(uT), float(1).add(float(1.2).div(uHeat)));
    const k = L.density.div(uRadius);
    // The billows roll up through the ball and the detail faster, so the edges seethe.
    const drift = vec3(uSeed, uSeed.mul(1.7).sub(uAge.mul(0.05)), uSeed.mul(0.6));
    const drift2 = vec3(uSeed.mul(0.3), uSeed.sub(uAge.mul(0.16)), uSeed.mul(1.3));
    const col = vec3(0).toVar();
    const T = float(1).toVar();
    Loop(N, ({ i }) => {
      const p = ro.add(rd.mul(t0.add(float(i).add(jit).mul(dt))));
      If(p.y.lessThan(uGround), () => { Continue(); });
      const q = p.sub(c).div(r);
      // Flatter underneath, a cauliflower crown on top.
      const qs = vec3(q.x, select(q.y.lessThan(0), q.y.mul(1.35), q.y.mul(0.92)), q.z);
      const l = length(qs);
      If(l.greaterThan(1.5), () => { Continue(); });
      const nb = texture3D(hd, q.mul(L.billow).add(drift)).r.sub(MEAN);
      const base = float(1).sub(l).add(nb.mul(L.push));
      // The detail eats the billows' edges only: the core stays whole, so it does not sparkle.
      const nd = texture3D(hd, q.mul(L.detail).add(drift2)).g;
      const shape = base.sub(float(1).sub(nd).mul(L.erode).mul(float(1).sub(smoothstep(0, 0.5, base))));
      // Thinned to nothing before the drawn sphere, or its edge shows as a circle.
      const edge = float(1).sub(smoothstep(0.7, 0.97, length(p.sub(uBound.xyz)).div(uBound.w)));
      const d = smoothstep(0, L.rim, shape).mul(fade).mul(edge);
      If(d.lessThan(0.002), () => { Continue(); });
      const heat = clamp(base.mul(1.3).add(nb.mul(0.6)), 0, 1).mul(cool).mul(0.95);
      const e = fireRamp(heat).mul(heat.mul(heat).mul(heat).mul(2.5).add(1)).mul(uGlow).mul(1.15).mul(smoothstep(0.12, 0.45, heat));
      // The smoke: shadowed by the ball above it (one tap a third of its radius up), so its tops are lit
      // and its undersides dark; warm from the fire inside it while that burns; and the flashes round it.
      const up = q.add(vec3(0, 0.33, 0));
      const lu = length(vec3(up.x, select(up.y.lessThan(0), up.y.mul(1.35), up.y.mul(0.92)), up.z));
      const above = clamp(float(1).sub(lu).add(texture3D(hd, up.mul(L.billow).add(drift)).r.sub(MEAN).mul(L.push)), 0, 1);
      const sun = exp(above.mul(L.shadow).negate());
      // Each puff's own form: lit where the billows fall away toward the sun (a tap a tenth of the radius up).
      const nbUp = texture3D(hd, q.add(vec3(0, 0.1, 0)).mul(L.billow).add(drift)).r.sub(MEAN);
      const slope = clamp(nb.sub(nbUp).mul(L.push).mul(6), -1, 1);
      const direct = sun.mul(L.sun).mul(float(1).add(slope.mul(L.form)));
      // Warm from the fire inside it, only while that burns (it left a red smudge in the cold smoke).
      const inner = fireRamp(clamp(cool.mul(1.05).sub(l.mul(0.55)), 0, 1)).mul(uGlow).mul(0.4).mul(cool).mul(smoothstep(0.35, 0.6, cool));
      const sm = uLight.mul(direct.add(L.ambient)).add(lamp.mul(direct.mul(0.5).add(0.5))).add(inner).add(uFlash.mul(0.45)).mul(float(1).sub(smoothstep(0.2, 0.5, heat)));
      const a = float(1).sub(exp(k.negate().mul(d).mul(dt)));
      col.addAssign(sm.add(e).mul(a).mul(T));
      T.mulAssign(float(1).sub(a));
      If(T.lessThan(0.02), () => { Break(); });
    });
    const alpha = float(1).sub(T);
    If(alpha.lessThan(0.003), () => { Discard(); });
    const out = fogged(col, alpha, uCenter, camPos);
    return vec4(out.rgb.add(lampFrontPix(uCenter, camPos).mul(alpha)), out.a);   // the cones between it and the eye
  })();
  return m;
}

/** The close flames (blast-flame.js FRAG). `U`: one slot's uniforms. */
export function createFlameNode(U, inside) {
  const noise = U.uNoise.value;
  const tex = p => texture3D(noise, p).r;
  const fbm = p => tex(p).mul(0.5).add(tex(p.mul(2.03).add(vec3(0.31, 0.17, 0.43))).mul(0.25)).div(0.75);
  const n = k => liveNum(U, k), v = k => liveVal(U, k);
  const uBase = v('uBase'), uSize = v('uSize'), uBoxMin = v('uBoxMin'), uBoxMax = v('uBoxMax');
  const uTime = n('uTime'), uSeed = n('uSeed'), uK = n('uK'), uGlow = n('uGlow');
  const plume = [0, 1, 2].map(i => uniform(U.uPlume.value[i]).onRenderUpdate((_, s) => { s.value.copy(U.uPlume.value[i]); }));
  const { camPos } = cameraNodes();
  const vWorld = varying(positionWorld, 'bfWorld');
  const m = premultShell(inside);
  m.name = 'blast flame (tsl)';
  m.colorNode = Fn(() => {
    const ro = camPos;
    const rd = normalize(vWorld.sub(ro));
    const inv = vec3(1).div(rd);
    const ta = uBoxMin.sub(ro).mul(inv), tb = uBoxMax.sub(ro).mul(inv);
    const tn = min(ta, tb), tf = max(ta, tb);
    const t0 = max(max(max(tn.x, tn.y), tn.z), 0);
    const t1 = min(min(tf.x, tf.y), tf.z);
    If(t1.lessThanEqual(t0), () => { Discard(); });
    const N = 20;
    const dt = t1.sub(t0).div(N);
    const jit = ign();
    const r = uSize.x, h = uSize.y;
    const col = vec3(0).toVar();
    const T = float(1).toVar();
    const tops = plume.map(pl => {
      const heave = smoothstep(0.25, 0.75, tex(vec3(pl.w, uTime.mul(0.01), uSeed.mul(0.13))));
      return pl.z.mul(heave.mul(0.5).add(0.5)).toVar();
    });
    const topMax = max(max(tops[0], tops[1]), tops[2]);
    Loop(N, ({ i }) => {
      const p = ro.add(rd.mul(t0.add(float(i).add(jit).mul(dt))));
      const mm = p.sub(uBase);
      const q = vec3(mm.x.div(r), mm.y.div(h), mm.z.div(r));
      If(q.y.lessThan(0).or(q.y.greaterThan(min(1, topMax.mul(1.2)))), () => { Continue(); });
      If(length(q.xz).greaterThan(1.25), () => { Continue(); });
      const np = vec3(mm.x.mul(0.06), mm.y.mul(0.035).sub(uTime.mul(0.045)), mm.z.mul(0.06)).add(uSeed);
      const nz = clamp(fbm(np).sub(0.5).mul(3.2), -1, 1);
      const n2 = clamp(tex(np.mul(1.9).add(3.1)).sub(0.5).mul(3.2), -1, 1);
      const w = q.xz.add(vec2(nz, n2).mul(0.18).mul(q.y.add(0.2)));
      const f = float(-1).toVar(), ytop = float(1).toVar();
      for (let kk = 0; kk < 3; kk++) {
        const yt = q.y.div(tops[kk]);
        const rp = float(0.45).mul(float(1).sub(pow(min(yt, 1), 1.8))).mul(plume[kk].z.mul(0.4).add(0.8));
        const fk = rp.sub(length(w.sub(plume[kk].xy))).add(nz.mul(0.12));
        If(fk.greaterThan(f), () => { f.assign(fk); ytop.assign(yt); });
      }
      const d = smoothstep(0, 0.08, f).mul(smoothstep(0, 0.05, q.y)).mul(uK);
      If(d.lessThan(0.002), () => { Continue(); });
      const heat = clamp(f.mul(2.5).add(0.45).add(nz.mul(0.1)).sub(ytop.mul(0.35)), 0, 1).mul(uK.mul(0.25).add(0.55));
      const e = fireRamp(heat).mul(heat.mul(heat).mul(heat).mul(1.5).add(1)).mul(uGlow);
      const soot = float(1).sub(smoothstep(0.1, 0.28, heat)); // the GLSL's smoothstep(0.28, 0.1, heat): downhill edges are undefined in WGSL
      const a = float(1).sub(exp(d.negate().mul(dt).mul(3).div(r)));
      col.addAssign(mix(e, vec3(0.02), soot).mul(a).mul(T));
      T.mulAssign(float(1).sub(a));
      If(T.lessThan(0.03), () => { Break(); });
    });
    const alpha = float(1).sub(T);
    If(alpha.add(col.r).lessThan(0.003), () => { Discard(); });
    return fogged(col, alpha, uBase.add(vec3(0, h.mul(0.3), 0)), camPos);
  })();
  return m;
}
