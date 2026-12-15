// The ground fog on WebGPU (features/webgpu-renderer): gfx-lab.js `GFX.ground`, which post-fx.js GFX_VOL draws on WebGL,
// as a TSL term every fogged material (fog-tsl.js) and the sky (sky-fade-tsl.js, level-sky-tsl.js) apply. A layer of mist
// between two heights over the whole map: its depth along the eye's ray is the profile's integral, broken up by drifting
// billows, lit as a white surface under the level's tuned light, giving way where the distance fog has the view.
// Per fragment rather than in a post pass, so it needs no second draw of the world for its depth.
// Left out: the land near the far plane fading into open air (the GLSL `open` ramp).
import * as THREE from './vendor/three.module.js';
import { GFX, levelRow } from './gfx-lab.js';
import { blastNoise } from './blast-volume.js';
import { sunMapAt } from './sun-shadow-tsl.js';

let U = null;
// One value for the whole pass: in three's shared render group, written once a render call. In the object group (the
// default) every object drawn kept a copy, rewritten on every draw as the value moved (1300 buffer writes a frame).
const uniforms = () => U ??= shareRender((() => {
  const { uniform } = THREE;
  const v3 = (x = 0, y = 0, z = 0) => uniform(new THREE.Vector3(x, y, z));
  return {
    a: uniform(new THREE.Vector4()),   // density (/m), bottom, top (world y, m), soft edge (m)
    b: uniform(new THREE.Vector4()),   // billows, billow size (m), light, reach (m)
    // The near haze (GFX.vol): density (/m), absorption, sun shafts, sky light; bottom, top (m over the ground), fade, range (m).
    v1: uniform(new THREE.Vector4()), v2: uniform(new THREE.Vector4()), vtint: v3(1, 1, 1),
    under: uniform(0),  // the ground under the eye (world y, m), set each frame
    tint: v3(1, 1, 1), floorT: v3(), sunT: v3(), sun: v3(0, 1, 0), g: uniform(0.65),
    // The distance fog it gives way to: near, far (view depth, m), the most it covers.
    fogNF: v3(0, 0, 1),
    eye: v3().onRenderUpdate(({ camera }, s) => { s.value.setFromMatrixPosition(camera.matrixWorld); }),
    fwd: v3().onRenderUpdate(({ camera }, s) => { camera.getWorldDirection(s.value); }),
    // One pixel as an angle: the billows' footprint.
    pix: uniform(0.001).onRenderUpdate(({ camera, renderer }, s) => {
      s.value = 2 / (Math.abs(camera.projectionMatrix.elements[5]) * Math.max(1, renderer?.domElement?.height ?? 1080));
    }),
    time: uniform(0).onRenderUpdate((_, s) => { s.value = performance.now() / 1000; }),
  };
})());
function shareRender(u) { for (const n of Object.values(u)) n.setGroup(THREE.renderGroup); return u; }


/** The level's row on the uniforms: `extras` its scene.json, `base` its lowest ground or water (m), `scene` for the distance fog. */
export function setGroundFog(level, extras, base, scene) {
  const u = uniforms();
  const row = levelRow(level);
  const gf = { ...GFX.ground, ...(row?.ground ?? {}) };
  u.a.value.set(Math.max(0, gf.density), base + gf.bottom, base + gf.top, gf.soft);
  u.b.value.set(gf.billows, gf.billowSize, gf.light, gf.far);
  u.tint.value.fromArray(gf.tint);
  // The tuned light, as gfx-lab.js `readLevel` and `applyLook` make it.
  const lit = extras?.lighting ?? {};
  const amb = lit.ambient ?? [0.2, 0.2, 0.2], glob = lit.globalAmbient ?? [0.2, 0.2, 0.2], diff = lit.diffuse ?? [0.5, 0.5, 0.5];
  const at = row?.ambTint ?? [1, 1, 1], ap = row?.ambPower ?? 1, st = row?.sunTint ?? [1, 1, 1], sp = row?.sunPower ?? 1;
  u.floorT.value.set(...[0, 1, 2].map(i => Math.min(1, (amb[i] || 0) + (glob[i] || 0)) * at[i] * ap));
  u.sunT.value.set(...[0, 1, 2].map(i => (diff[i] || 0) * st[i] * sp));
  const sd = extras?.sunDirection ?? [-0.35, 0.8, 0.45];
  if (Number.isFinite(row?.az)) {
    const a = row.az * Math.PI / 180, e = row.el * Math.PI / 180;
    u.sun.value.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
  } else u.sun.value.set(sd[0], sd[1], sd[2]).normalize();
  if (u.sun.value.y < 0.03) { u.sun.value.y = 0.03; u.sun.value.normalize(); }
  const vol = { ...GFX.vol, ...(row?.vol ?? {}) };
  u.g.value = vol.glow;
  u.v1.value.set(GFX.vol.on ? Math.max(0, vol.density) : 0, vol.absorption, vol.shafts, vol.sky);
  u.v2.value.set(vol.bottom, vol.top, vol.fade, vol.range);
  u.vtint.value.fromArray(vol.tint);
  const f = scene?.fog;
  u.fogNF.value.set(f?.isFog ? f.near : 0, f?.isFog ? f.far : 0, row?.fog?.amount ?? 1);
}

/** The fog's pull on a point: vec4(the light it adds, how much of the point is left). `open`: a ray to the horizon (the sky).
 *  `taps`: billow samples along the ray. This is compiled into every fogged material, and the deploy's compile went from 7 s
 *  to 29 s with one sample (eight stalled for minutes), so the world takes none (an even layer, its share under the distance
 *  fog not taken out) and the sky (one material) eight. */
export function groundFogNode(worldPos, open = false, taps = 0) {
  const { Fn, If } = THREE;
  if (new URLSearchParams(location.search).get('gpuground') === '0') return THREE.vec4(0, 0, 0, 1);
  const u = uniforms();
  if (!open && taps === 0) return worldFog()({
    p: worldPos, eye: u.eye, a: u.a, b: u.b, v1: u.v1, v2: u.v2, under: u.under, tint: u.tint, vtint: u.vtint,
    floorT: u.floorT, sunT: u.sunT, sun: u.sun, g: u.g, lit: sunMapAt(worldPos),
  });
  // Most levels have none: one uniform branch skips the whole march.
  return Fn(() => {
    const out = THREE.vec4(0, 0, 0, 1).toVar();
    If(u.a.x.greaterThan(0).or(u.v1.x.greaterThan(0)), () => { out.assign(groundFogBody(worldPos, open, taps)); });
    return out;
  })();
}

function groundFogBody(worldPos, open, taps) {
  const {
    float, vec3, vec4, clamp, min, max, abs, select, smoothstep, mix, length, dot, exp, pow, fract, texture3D, screenCoordinate,
  } = THREE;
  const u = uniforms();
  const s = max(u.a.w, 0.01), b = u.a.y, t = max(u.a.z, u.a.y), lo = b.sub(s), hi = t.add(s);
  // The profile (1 inside, thinning over the soft edge) and its integral from below the layer.
  const rho = h => clamp(min(float(1).sub(b.sub(h).div(s)), float(1).sub(h.sub(t).div(s))), 0, 1);
  const F = h => {
    const x = clamp(h, lo, hi), p = clamp(x, lo, b).sub(lo), y = clamp(x, t, hi).sub(t);
    return p.mul(p).div(s.mul(2)).add(clamp(x, b, t).sub(b)).add(y).sub(y.mul(y).div(s.mul(2)));
  };
  const noise = blastNoise();
  const N = q => texture3D(noise, q.div(64)).r;
  const octave = (wavelength, foot) => smoothstep(2, 6, wavelength.div(max(foot, 1e-3)));
  const billow = (p, foot) => {
    const size = max(u.b.y, 1);
    const q = p.div(size).add(vec3(u.time.mul(0.04), u.time.mul(0.006), u.time.mul(0.02)));
    const a0 = octave(size, foot), a1 = octave(size.div(2.3), foot), a2 = octave(size.div(5.1), foot);
    const c = mix(0.5, N(q), a0).mul(0.55).add(mix(0.5, N(q.mul(2.3).add(7.1)), a1).mul(0.3)).add(mix(0.5, N(q.mul(5.1).add(3.7)), a2).mul(0.15));
    return mix(1, smoothstep(0.2, 0.75, c).mul(2), u.b.x.mul(a0));
  };

  const d = worldPos.sub(u.eye), len = max(length(d), 1e-4).toVar(), dir = d.div(len).toVar();
  const h0 = u.eye.y;
  let dy = dir.y, rise = float(1);
  const Ls = open ? float(1e6) : len;
  if (open) {
    // Seen from above the layer, a level ray takes the fog of one just under the horizon, so the sheet melts into the sky.
    const above = h0.greaterThan(hi).and(dy.greaterThan(-0.003));
    rise = select(above, float(1).sub(smoothstep(-0.003, 0.02, dy)), 1);
    dy = select(above, -0.003, dy);
  }
  const dys = select(abs(dy).greaterThan(1e-5), dy, 1e-5);
  const ta = lo.sub(h0).div(dys), tb = hi.sub(h0).div(dys);
  const sa = clamp(min(ta, tb), 0, Ls).toVar();
  const sb = min(clamp(max(ta, tb), 0, Ls), sa.add(u.b.w)).toVar();
  const span = max(sb.sub(sa), 0);
  const I = select(abs(dy).mul(span).lessThan(0.01), rho(h0.add(dy.mul(sa))).mul(span),
    F(h0.add(dy.mul(sb))).sub(F(h0.add(dy.mul(sa)))).div(dys)).mul(rise);
  // The billows and how much the distance fog has not swallowed, averaged over the stretch, denser near its start.
  const along = max(dot(dir, u.fwd), 0).toVar();
  const jitter = fract(fract(dot(screenCoordinate.xy, THREE.vec2(0.06711056, 0.00583715))).mul(52.9829189)).toVar();
  const wsum = float(0).toVar(), ksum = float(0).toVar(), msum = float(0).toVar();
  if (taps === 0) { wsum.assign(1); ksum.assign(1); msum.assign(1); }
  const tap = i => {
    const v = taps === 1 ? float(0.5) : jitter.add(float(i)).div(taps);
    const tk = mix(sa, sb, v.mul(v));
    const pk = u.eye.add(dir.mul(tk));
    const w = rho(pk.y).mul(max(v, 0.02));
    const kk = select(u.fogNF.y.greaterThan(u.fogNF.x), float(1).sub(smoothstep(u.fogNF.x, u.fogNF.y, tk.mul(along)).mul(u.fogNF.z)), 1);
    msum.addAssign(w.mul(kk).mul(billow(pk, tk.mul(u.pix))));
    ksum.addAssign(w.mul(kk));
    wsum.addAssign(w);
  };
  if (taps === 1) tap(0); else if (taps > 1) THREE.Loop(taps, ({ i }) => tap(i));
  const keep = select(wsum.greaterThan(0), ksum.div(max(wsum, 1e-6)), 1);
  const m = select(ksum.greaterThan(0), msum.div(max(ksum, 1e-6)), 1);
  const T = exp(u.a.x.mul(I).mul(m).mul(keep).negate());
  // Lit as a white surface under the level's own light (the engine's combine doubles it), brighter toward the sun.
  const g = u.g, cosT = dot(dir, u.sun);
  const phase = float(0.25).mul(float(1).sub(g.mul(g))).div(pow(max(float(1).add(g.mul(g)).sub(g.mul(2).mul(cosT)), 1e-4), 1.5));
  const white = u.floorT.add(u.sunT.mul(phase.mul(0.35).add(0.3))).mul(2);
  const L = u.tint.mul(u.b.z).mul(pow(clamp(white, 0, 1.4), vec3(2.2)));

  // The near haze (GFX.vol, the first part of WebGL's march): a band over the ground out to `range`, its density constant,
  // so its depth along the ray is a band integral like the ground fog's and its light (1 - T) / absorption of what it
  // scatters. The ground fog's air out to the same range scatters the sun too (half the shafts, as the march has it).
  // shortcut: the ground under the eye (`under`) stands for the ground everywhere and every step is in the sun (no shafts' shadows,
  // no rays toward the sun); worth the terrain and sun maps if hills or a low sun show it.
  const R = min(Ls, u.v2.w);
  const band = (bot, top, sLo, sHi) => {
    const blo = bot.sub(sLo), bhi = top.add(sHi);
    const r = h => clamp(min(float(1).sub(bot.sub(h).div(sLo)), float(1).sub(h.sub(top).div(sHi))), 0, 1);
    const G = h => {
      const x = clamp(h, blo, bhi), p = clamp(x, blo, bot).sub(blo), y = clamp(x, top, bhi).sub(top);
      return p.mul(p).div(sLo.mul(2)).add(clamp(x, bot, top).sub(bot)).add(y).sub(y.mul(y).div(sHi.mul(2)));
    };
    return select(abs(dy).mul(R).lessThan(0.01), r(h0).mul(R), G(h0.add(dy.mul(R))).sub(G(h0)).div(dys));
  };
  const ground = u.under;
  const Dv = u.v1.x.mul(band(ground.add(u.v2.x).add(1), max(ground.add(u.v2.y), ground.add(u.v2.x).add(1)), float(2), max(u.v2.z, 0.01)));
  const Dg = u.a.x.mul(band(b, t, s, s)).mul(rise);
  const Tv = exp(u.v1.y.mul(Dv).negate());
  const sunCol = pow(max(u.sunT, vec3(0)), vec3(2.2)).mul(u.vtint), skyCol = pow(max(u.floorT, vec3(0)), vec3(2.2)).mul(u.vtint);
  const shaft = sunCol.mul(phase.mul(u.v1.z));
  const Av = shaft.add(skyCol.mul(u.v1.w)).mul(float(1).sub(Tv)).div(max(u.v1.y, 1e-3)).add(shaft.mul(0.5).mul(Dg));
  return vec4(Av.add(Tv.mul(L.mul(float(1).sub(T)))), Tv.mul(T));
}

/** `rgb` behind the fog toward an open sky (`dir` from the eye). */
export function groundFogSky(rgb, dir) {
  const gf = groundFogNode(uniforms().eye.add(dir), true, 8);
  return rgb.mul(gf.w).add(gf.xyz);
}

/** gfx-lab.js `lightLevel` off the tuned light set here (the lab's own stays at its defaults on WebGPU): the eye's key. */
export function tunedLightLevel() {
  const u = uniforms(), lum = v => 0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z;
  return Math.max(1e-4, Math.pow(lum(u.floorT.value) + 0.7 * lum(u.sunT.value), 2.2));
}

/** The ground fog's uniforms, for gpu-post.js's fog pass (volume-fog-tsl.js), which reads the same level row. */
export const groundFogUniforms = () => uniforms();

/** While the fog pass lays the near haze and the ground fog over the world from its depth (WebGL's GFX_VOL), the world's
 *  own materials and the sky take none of either, as on WebGL; released before the late effects, which keep their own
 *  term (WebGL's GROUND_FOG_FX). The sea's mirrored view (water-reflection.js) holds it too: WebGL's fog pass never runs
 *  on it. True when this call took the hold, so a nested holder releases only its own. */
let held = null;
/** The near haze off for what draws after the world's fog pass (the late effects, the near passes): WebGL's haze is
 *  its post pass over the world alone, so a smoke puff over the sea took it twice here, darkened by the haze already
 *  laid on the sea behind it. The ground fog stays: the late effects take it in their own shaders on WebGL too. */
let hazeHeld = null;
export function holdNearHaze(hold) {
  const u = uniforms();
  if (hold && !hazeHeld) {
    hazeHeld = [u.v1.value.x, u.v1.value.z];
    u.v1.value.x = 0; u.v1.value.z = 0;
  } else if (!hold && hazeHeld) {
    [u.v1.value.x, u.v1.value.z] = hazeHeld;
    hazeHeld = null;
  }
}

export function holdGroundFog(hold) {
  const u = uniforms();
  if (hold && !held) {
    held = [u.a.value.x, u.v1.value.x, u.v1.value.z];
    u.a.value.x = 0; u.v1.value.x = 0; u.v1.value.z = 0;
    return true;
  } else if (!hold && held) {
    [u.a.value.x, u.v1.value.x, u.v1.value.z] = held;
    held = null;
  }
  return false;
}

/** The ground under the eye (world y), each frame: the near haze's band sits on it. */
export function setGroundUnderEye(y) { uniforms().under.value = y; }

// The world's term as one WGSL function: the same sums as `groundFogBody` with no billows and nothing open, written out
// once. As a TSL graph three walked it for every material it built, and a deploy's builds took 25 s against 7 s without.
let worldFogFn = null;
const worldFog = () => worldFogFn ??= (() => {
  const band = THREE.wgslFn(`
fn bfBand( h0: f32, dy: f32, dys: f32, R: f32, b: f32, t: f32, sLo: f32, sHi: f32 ) -> f32 {
  let lo = b - sLo; let hi = t + sHi;
  if ( abs( dy ) * R < 0.01 ) {
    return clamp( min( 1.0 - ( b - h0 ) / sLo, 1.0 - ( h0 - t ) / sHi ), 0.0, 1.0 ) * R;
  }
  let x0 = clamp( h0, lo, hi ); let x1 = clamp( h0 + dy * R, lo, hi );
  let p0 = clamp( x0, lo, b ) - lo; let y0 = clamp( x0, t, hi ) - t;
  let p1 = clamp( x1, lo, b ) - lo; let y1 = clamp( x1, t, hi ) - t;
  let F0 = p0 * p0 / ( 2.0 * sLo ) + clamp( x0, b, t ) - b + y0 - y0 * y0 / ( 2.0 * sHi );
  let F1 = p1 * p1 / ( 2.0 * sLo ) + clamp( x1, b, t ) - b + y1 - y1 * y1 / ( 2.0 * sHi );
  return ( F1 - F0 ) / dys;
}`);
  return THREE.wgslFn(`
fn bfGroundFog( p: vec3f, eye: vec3f, a: vec4f, b: vec4f, v1: vec4f, v2: vec4f, under: f32, tint: vec3f, vtint: vec3f,
    floorT: vec3f, sunT: vec3f, sun: vec3f, g: f32, lit: f32 ) -> vec4f {
  if ( a.x <= 0.0 && v1.x <= 0.0 ) { return vec4f( 0.0, 0.0, 0.0, 1.0 ); }
  let d = p - eye; let len = max( length( d ), 1e-4 ); let dir = d / len;
  let h0 = eye.y; let dy = dir.y; let dys = select( 1e-5, dy, abs( dy ) > 1e-5 );
  // The ground fog: its layer's integral along the eye's ray, the stretch inside it capped at the reach.
  let s = max( a.w, 0.01 ); let gb = a.y; let gt = max( a.z, a.y ); let lo = gb - s; let hi = gt + s;
  let ta = ( lo - h0 ) / dys; let tb = ( hi - h0 ) / dys;
  let sa = clamp( min( ta, tb ), 0.0, len );
  let sb = min( clamp( max( ta, tb ), 0.0, len ), sa + b.w );
  let I = bfBand( h0 + dy * sa, dy, dys, max( sb - sa, 0.0 ), gb, gt, s, s );
  let T = exp( -a.x * I );
  let cosT = dot( dir, sun );
  // The sun's lobe only where the surface is in the sun: unshaded, a wall with the sun behind it wore a round glow
  // round the sun (2026-12-15). shortcut: one shadow tap at the surface stands for the whole ray; march it if shafts
  // through gaps are wanted here.
  let phase = lit * 0.25 * ( 1.0 - g * g ) / pow( max( 1.0 + g * g - 2.0 * g * cosT, 1e-4 ), 1.5 );
  let white = 2.0 * ( floorT + sunT * ( 0.3 + 0.35 * phase ) );
  let L = tint * b.z * pow( clamp( white, vec3f( 0.0 ), vec3f( 1.4 ) ), vec3f( 2.2 ) );
  // The near haze over the ground under the eye, out to its range, and the ground fog's air scattering the sun there.
  let R = min( len, v2.w );
  let vb = under + v2.x + 1.0; let vt = max( under + v2.y, vb );
  let Dv = v1.x * bfBand( h0, dy, dys, R, vb, vt, 2.0, max( v2.z, 0.01 ) );
  let Dg = a.x * bfBand( h0, dy, dys, R, gb, gt, s, s );
  let Tv = exp( -v1.y * Dv );
  let sunCol = pow( max( sunT, vec3f( 0.0 ) ), vec3f( 2.2 ) ) * vtint;
  let skyCol = pow( max( floorT, vec3f( 0.0 ) ), vec3f( 2.2 ) ) * vtint;
  let shaft = sunCol * phase * v1.z;
  let Av = ( shaft + skyCol * v1.w ) * ( 1.0 - Tv ) / max( v1.y, 1e-3 ) + shaft * 0.5 * Dg;
  return vec4f( Av + Tv * L * ( 1.0 - T ), Tv * T );
}`, [band]);
})();
