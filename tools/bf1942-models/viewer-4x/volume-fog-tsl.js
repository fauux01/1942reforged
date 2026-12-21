// The volumetric fog on WebGPU (features/webgpu-renderer): post-fx.js GFX_VOL, VOL_BLUR and the fog half of GFX_APPLY.
// Each pixel of a small buffer marches its view ray to the surface (or to the range, past the sky) and asks at every step
// whether that air is in the sun (the sun's map, sun-shadow-tsl.js); the light shafts toward the sun on screen; the ground
// fog with its billows; the high haze and clouds. Out: rgb the light it adds, a its optical depth. Blurred across and
// down keeping to the depth, then laid over the frame through a depth-aware upsample. The sums are WebGL's, the pure
// maths as WGSL functions (one function, not a graph walked per build), the reads of the depth and the sun's map in TSL.
// Every loop runs a JS constant (README: an int uniform as a loop bound hung the GPU); the march's and the clouds' step
// counts are compiled in and the material rebuilt when they change.
// The haze's band sits on the ground under each step, as WebGL's on its terrain map's height (`ter.a`): the heightfield as a
// half-float texture, read bilinear. shortcut: no traced shadow line (`ter.r`), so the hills shade the shafts only inside
// the sun's map (which draws the terrain), and past a mainland's square the ground clamps where WebGL's map repeats;
// upgrade with a TSL port of createTerrainShadow.
import * as THREE from './vendor/three.module.js';
import { GFX, levelRow } from './gfx-lab.js';
import { sunMapAt } from './sun-shadow-tsl.js';
import { groundFogUniforms } from './ground-fog-tsl.js';
import { LAMPS, lampAirAt } from './lamp-light-tsl.js';

const WGSL = () => {
  const hash = THREE.wgslFn(`
fn bfVolHash( q: vec3f ) -> f32 {
  var p = fract( q * 0.3183099 + 0.1 );
  p = p * 17.0;
  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}`);
  const noise = THREE.wgslFn(`
fn bfVolNoise( x: vec3f ) -> f32 {
  let i = floor( x );
  var f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( bfVolHash( i ), bfVolHash( i + vec3f( 1.0, 0.0, 0.0 ) ), f.x ),
                   mix( bfVolHash( i + vec3f( 0.0, 1.0, 0.0 ) ), bfVolHash( i + vec3f( 1.0, 1.0, 0.0 ) ), f.x ), f.y ),
              mix( mix( bfVolHash( i + vec3f( 0.0, 0.0, 1.0 ) ), bfVolHash( i + vec3f( 1.0, 0.0, 1.0 ) ), f.x ),
                   mix( bfVolHash( i + vec3f( 0.0, 1.0, 1.0 ) ), bfVolHash( i + vec3f( 1.0, 1.0, 1.0 ) ), f.x ), f.y ), f.z );
}`, [hash]);
  // The layer profiles (1 inside, thinning over the soft edge) and their integrals from below, for the ground fog (ga) and
  // the high haze (ca).
  const layer = THREE.wgslFn(`
fn bfVolRho( h: f32, A: vec4f ) -> f32 {
  let s = max( A.w, 0.01 ); let b = A.y; let t = max( A.z, A.y );
  if ( h < b ) { return clamp( 1.0 - ( b - h ) / s, 0.0, 1.0 ); }
  if ( h > t ) { return clamp( 1.0 - ( h - t ) / s, 0.0, 1.0 ); }
  return 1.0;
}
fn bfVolF( h: f32, A: vec4f ) -> f32 {
  let s = max( A.w, 0.01 ); let b = A.y; let t = max( A.z, A.y );
  let lo = b - s; let hi = t + s;
  if ( h <= lo ) { return 0.0; }
  if ( h <= b ) { let x = h - lo; return x * x / ( 2.0 * s ); }
  if ( h <= t ) { return 0.5 * s + ( h - b ); }
  if ( h <= hi ) { let x = h - t; return 0.5 * s + ( t - b ) + x - x * x / ( 2.0 * s ); }
  return s + ( t - b );
}
fn bfVolOctave( wavelength: f32, foot: f32 ) -> f32 { return smoothstep( 2.0, 6.0, wavelength / max( foot, 1e-3 ) ); }`);
  // The near haze's density at p (one step of the march): a band over the ground, broken into drifting patches.
  const dens = THREE.wgslFn(`
fn bfVolDens( p: vec3f, ground: f32, volA: vec4f, volB: vec4f, volC: vec4f ) -> f32 {
  let h = p.y - ground;
  var d = volA.x * smoothstep( volB.x - 1.0, volB.x + 1.0, h ) * ( 1.0 - smoothstep( volB.y, volB.y + max( volB.z, 0.01 ), h ) );
  if ( volC.y > 0.0 && d > 0.0 ) {
    let q = p / max( volC.w, 1.0 ) + vec3f( volC.z * 0.05, 0.0, volC.z * 0.025 );
    let clump = 0.65 * bfVolNoise( q ) + 0.35 * bfVolNoise( q * 2.7 );
    d = d * mix( 1.0, smoothstep( 0.3, 0.7, clump ) * 2.0, volC.y );
  }
  return d;
}`, [noise]);
  // The ground fog (GFX.ground) along the whole ray: rgb its light, a its optical depth (post-fx.js GFX_VOL, as is).
  const ground = THREE.wgslFn(`
fn bfVolGround( o: vec3f, dirW: vec3f, dist: f32, open: f32, jitter: f32, camFwd: vec3f, ga: vec4f, gb: vec4f, gTint: vec3f,
    fogNF: vec3f, floorT: vec3f, sunT: vec3f, phase: f32, groundPix: f32, time: f32 ) -> vec4f {
  if ( ga.x <= 0.0 ) { return vec4f( 0.0 ); }
  let h0 = o.y;
  var dy = dirW.y;
  let Ls = mix( dist, 1.0e6, open );
  let sft = max( ga.w, 0.01 );
  let lo = ga.y - sft; let hi = max( ga.z, ga.y ) + sft;
  var rise = 1.0;
  if ( open > 0.5 && h0 > hi && dy > -0.003 ) { rise = 1.0 - smoothstep( -0.003, 0.02, dy ); dy = -0.003; }
  var sa = 0.0; var sb = Ls;
  if ( abs( dy ) > 1e-5 ) {
    let ta = ( lo - h0 ) / dy; let tb = ( hi - h0 ) / dy;
    sa = clamp( min( ta, tb ), 0.0, Ls ); sb = clamp( max( ta, tb ), 0.0, Ls );
  } else if ( h0 < lo || h0 > hi ) { sb = 0.0; }
  sb = min( sb, sa + gb.w );
  var I = 0.0;
  if ( sb > sa ) {
    if ( abs( dy ) * ( sb - sa ) < 0.01 ) { I = bfVolRho( h0 + dy * sa, ga ) * ( sb - sa ); }
    else { I = ( bfVolF( h0 + dy * sb, ga ) - bfVolF( h0 + dy * sa, ga ) ) / dy; }
  }
  I = I * rise;
  if ( I <= 0.0 ) { return vec4f( 0.0 ); }
  let along = max( dot( dirW, camFwd ), 0.0 );
  var wsum = 0.0; var msum = 0.0; var ksum = 0.0;
  let size = max( gb.y, 1.0 );
  for ( var k = 0; k < 8; k = k + 1 ) {
    let u = ( f32( k ) + jitter ) / 8.0;
    let tk = mix( sa, sb, u * u );
    let pk = o + dirW * tk;
    let w = bfVolRho( pk.y, ga ) * max( u, 0.02 );
    var kk = 1.0;
    if ( fogNF.y > fogNF.x ) { kk = 1.0 - smoothstep( fogNF.x, fogNF.y, tk * along ) * fogNF.z; }
    if ( gb.x > 0.0 ) {
      let foot = tk * groundPix;
      let q = pk / size + vec3f( time * 0.04, time * 0.006, time * 0.02 );
      let a0 = bfVolOctave( size, foot ); let a1 = bfVolOctave( size / 2.3, foot ); let a2 = bfVolOctave( size / 5.1, foot );
      let c = 0.55 * mix( 0.5, bfVolNoise( q ), a0 ) + 0.3 * mix( 0.5, bfVolNoise( q * 2.3 + 7.1 ), a1 )
            + 0.15 * mix( 0.5, bfVolNoise( q * 5.1 + 3.7 ), a2 );
      msum = msum + w * kk * mix( 1.0, smoothstep( 0.2, 0.75, c ) * 2.0, gb.x * a0 );
    }
    ksum = ksum + w * kk;
    wsum = wsum + w;
  }
  var keep = 1.0; var m = 1.0;
  if ( wsum > 0.0 ) {
    keep = ksum / wsum;
    if ( gb.x > 0.0 && ksum > 0.0 ) { m = msum / ksum; }
  }
  let dg = ga.x * I * m * keep;
  let white = 2.0 * ( floorT + sunT * ( 0.3 + 0.35 * phase ) );
  let lg = gTint * gb.z * pow( clamp( white, vec3f( 0.0 ), vec3f( 1.4 ) ), vec3f( 2.2 ) );
  return vec4f( lg * ( 1.0 - exp( -dg ) ), dg );
}`, [layer, noise]);
  // The high haze and the clouds (GFX.clouds), GFX_VOL's march through the stretch of the ray inside the layer.
  // One function a wgslFn: three calls the first in the string, so a helper sits in its own and rides in as an include.
  const cloudDensity = THREE.wgslFn(`
fn bfVolCloudDensity( p: vec3f, foot: f32, lo: f32, ca: vec4f, cb: vec4f, cd: vec4f ) -> f32 {
  let b = ca.y; let t = max( ca.z, ca.y + 1.0 );
  if ( p.y < b || p.y > t ) { return 0.0; }
  let hf = clamp( ( p.y - b ) / ( t - b ), 0.0, 1.0 );
  let size = max( cb.z, 10.0 );
  var q = ( p + vec3f( cd.x, 0.0, cd.y ) ) / size;
  q.y = q.y * 1.8;
  let a1 = bfVolOctave( size / 2.6, foot ); let a2 = bfVolOctave( size / 6.8, foot );
  var n = 0.62 * bfVolNoise( q ) + 0.26 * mix( 0.5, bfVolNoise( q * 2.6 + 11.3 ), a1 );
  if ( lo < 0.5 ) { n = n + 0.12 * cb.w * 2.0 * ( mix( 0.5, bfVolNoise( q * 6.8 + 4.1 ), a2 ) - 0.5 ) + 0.06; }
  else { n = n + 0.06; }
  let cut = 1.0 - cb.x + 0.3 * hf * hf;
  var shape = smoothstep( cut, cut + 0.18, n );
  shape = shape * smoothstep( 0.0, 0.08, hf ) * ( 1.0 - smoothstep( 0.82, 1.0, hf ) );
  return cb.y * shape;
}`, [layer, noise]);
  const clouds = THREE.wgslFn(`
fn bfVolClouds( o: vec3f, dirW: vec3f, dist: f32, open: f32, jitter: f32, ca: vec4f, cb: vec4f, cc: vec4f, cd: vec4f,
    cTint: vec3f, floorT: vec3f, sunT: vec3f, sun: vec3f, groundPix: f32, cn: f32 ) -> vec4f {
  let h0 = o.y; let dy = dirW.y;
  let Ls = min( mix( dist, 1.0e6, open ), cc.z );
  let sft = max( ca.w, 0.01 );
  let lo = ca.y - sft; let hi = max( ca.z, ca.y ) + sft;
  var sa = 0.0; var sb = 0.0;
  if ( abs( dy ) > 1e-5 ) {
    let ta = ( lo - h0 ) / dy; let tb = ( hi - h0 ) / dy;
    sa = clamp( min( ta, tb ), 0.0, Ls ); sb = clamp( max( ta, tb ), 0.0, Ls );
  } else if ( h0 >= lo && h0 <= hi ) { sb = Ls; }
  var cL = vec3f( 0.0 ); var cT = 0.0;
  if ( sb <= sa ) { return vec4f( 0.0 ); }
  let reachFade = 1.0 - smoothstep( 0.55, 1.0, sa / max( cc.z, 1.0 ) );
  let cosT = dot( dirW, sun );
  let ph = 0.25 * ( 1.0 - 0.36 ) / pow( max( 1.36 - 1.2 * cosT, 1e-4 ), 1.5 );
  let sunW = sunT * ( 0.55 + 0.9 * ph );
  if ( ca.x > 0.0 ) {
    var I = 0.0;
    if ( abs( dy ) * ( sb - sa ) < 0.01 ) { I = bfVolRho( h0 + dy * sa, ca ) * ( sb - sa ); }
    else { I = ( bfVolF( h0 + dy * sb, ca ) - bfVolF( h0 + dy * sa, ca ) ) / dy; }
    let dh = ca.x * I * reachFade;
    let lh = cTint * cc.x * pow( clamp( 2.0 * ( floorT + sunT * ( 0.3 + 0.35 * ph ) ), vec3f( 0.0 ), vec3f( 1.4 ) ), vec3f( 2.2 ) );
    cL = cL + lh * ( 1.0 - exp( -dh ) );
    cT = cT + dh;
  }
  if ( cb.x > 0.0 && cb.y > 0.0 ) {
    let cdt = ( sb - sa ) / cn;
    let lightLen = max( cb.z, 10.0 ) * 0.45;
    for ( var i = 0; i < 64; i = i + 1 ) {
      if ( f32( i ) >= cn || cT > 6.0 ) { break; }
      let tk = sa + ( f32( i ) + jitter ) * cdt;
      let pk = o + dirW * tk;
      let d = bfVolCloudDensity( pk, tk * groundPix, 0.0, ca, cb, cd ) * reachFade;
      if ( d <= 0.0 ) { continue; }
      let dl = bfVolCloudDensity( pk + sun * lightLen, ( tk + lightLen ) * groundPix, 1.0, ca, cb, cd );
      var sunLit = mix( 1.0, exp( -dl * lightLen * 1.5 ), cc.y );
      sunLit = mix( sunLit, 1.0, cd.w * ( 1.0 - exp( -d * 40.0 ) ) * 0.25 );
      let hf = clamp( ( pk.y - ca.y ) / max( ca.z - ca.y, 1.0 ), 0.0, 1.0 );
      let white = 2.0 * ( floorT * ( 0.6 + 0.4 * hf ) + sunW * sunLit );
      let lc = cTint * cc.x * pow( clamp( white, vec3f( 0.0 ), vec3f( 1.6 ) ), vec3f( 2.2 ) );
      let dtau = d * cdt;
      cL = cL + exp( -cT ) * lc * ( 1.0 - exp( -dtau ) );
      cT = cT + dtau;
    }
  }
  return vec4f( cL, cT );
}`, [layer, cloudDensity]);
  return { dens, ground, clouds };
};

/** `target` the world's render target (its depth texture read). Returns `{ run(level), apply(col, uv), on() }`. */
export function createVolumeFog(renderer, target, camera) {
  const { NodeMaterial, QuadMesh, texture, Fn, float, vec2, vec3, vec4, uniform, mix, clamp, dot, smoothstep, length, pow, max,
    normalize, exp, fract, step, abs, floor, select, screenCoordinate } = THREE;
  const fns = WGSL();
  const gfu = groundFogUniforms();
  const v4 = () => uniform(new THREE.Vector4()), v3 = () => uniform(new THREE.Vector3());
  const cam = v4();
  const cw = [0, 1, 2, 3].map(v4);
  const volA = v4(), volB = v4(), volC = v4(), volD = v4(), sunUV = v3(), rays = v4();
  const cloudA = v4(), cloudB = v4(), cloudC = v4(), cloudD = v4(), cloudTint = v3();
  const groundPix = uniform(0.001), volTex = uniform(new THREE.Vector2(1, 1)), volOn = uniform(0);
  const opts = { type: THREE.HalfFloatType, depthBuffer: true };
  const rt = new THREE.RenderTarget(1, 1, opts), blurRT = new THREE.RenderTarget(1, 1, opts);
  const lampRT = LAMPS.on ? new THREE.RenderTarget(1, 1, opts) : null;
  // The ground's height (gfx-lab.js createTerrainShadow's alpha). `terr`: on, lattice spacing (m), island (open sea past
  // the square: the eye's ground there, as `outSea`), lattice cells a side.
  const blankH = new THREE.DataTexture(new Uint16Array([0]), 1, 1, THREE.RedFormat, THREE.HalfFloatType);
  blankH.needsUpdate = true;
  let hField = null, hMap = blankH;
  const hTex = texture(blankH).onRenderUpdate(() => hMap);
  const terr = v4();
  const groundAt = p => {
    const xz = vec2(p.x, p.z.negate());
    const tuv = xz.div(terr.y.mul(terr.w));
    const outSea = terr.z.greaterThan(0.5).and(tuv.x.lessThan(0).or(tuv.x.greaterThan(1)).or(tuv.y.lessThan(0)).or(tuv.y.greaterThan(1)));
    const h = hTex.uv(xz.div(terr.y).add(0.5).div(terr.w.add(1))).level(float(0)).r;
    return select(terr.x.greaterThan(0.5).and(outSea.not()), h, volD.w);
  };
  // post-fx.js gfxViewZ / gfxViewPos off the world's depth (clip z 0..1 here; rows top-down, so screen v flips).
  const depthAt = q => texture(target.depthTexture, q).r;
  const viewZ = q => cam.x.mul(cam.y).div(cam.y.sub(cam.x).mul(depthAt(q)).sub(cam.y));
  const viewPos = (q, z) => vec3(q.x.mul(2).sub(1).mul(z.negate()).div(cam.z), float(1).sub(q.y).mul(2).sub(1).mul(z.negate()).div(cam.w), z);
  const toWorld = v => cw[0].xyz.mul(v.x).add(cw[1].xyz.mul(v.y)).add(cw[2].xyz.mul(v.z));

  let built = null;
  const build = (steps, cloudSteps) => {
    const mat = new NodeMaterial();
    mat.fragmentNode = Fn(() => {
      const uv = THREE.uv();
      const depth = depthAt(uv);
      const z = viewZ(uv).toVar();
      const vp = viewPos(uv, z).toVar();
      const sky = step(0.99999, depth);
      const dist = mix(min2(length(vp), volB.w), volB.w, sky).toVar();
      const dirW = normalize(toWorld(normalize(vp))).toVar();
      const o = cw[3].xyz;
      const dt = dist.div(steps);
      const jitter = fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189)).toVar();
      const g = volA.z;
      const cosT = dot(dirW, gfu.sun);
      const phase = float(0.25).mul(float(1).sub(g.mul(g))).div(pow(max(float(1).add(g.mul(g)).sub(g.mul(2).mul(cosT)), 1e-4), 1.5)).toVar();
      const sunCol = pow(max(gfu.sunT, vec3(0)), vec3(2.2)).mul(gfu.vtint).toVar();
      const skyCol = pow(max(gfu.floorT, vec3(0)), vec3(2.2)).mul(gfu.vtint).toVar();
      const acc = vec3(0).toVar(), tau = float(0).toVar(), litSum = float(0).toVar();
      // The near haze and the ground fog's air, step by step, each in or out of the sun.
      THREE.Loop(steps, ({ i }) => {
        const p = o.add(dirW.mul(float(i).add(jitter).mul(dt)));
        const dens = fns.dens({ p, ground: groundAt(p), volA, volB, volC });
        const gd = select(gfu.a.x.greaterThan(0), gfu.a.x.mul(rho(p.y)), float(0));
        const lit = mix(float(1), sunMapAt(p), volD.x);
        litSum.addAssign(lit);
        const T = exp(tau.negate());
        acc.addAssign(sunCol.mul(phase.mul(volA.y).mul(lit)).add(skyCol.mul(volA.w)).mul(dens.mul(dt).mul(T)));
        acc.addAssign(sunCol.mul(phase.mul(volA.y).mul(lit).mul(0.5)).mul(gd.mul(dt).mul(T)));
        // The night lamps' light in the same air (lamp-light-tsl.js): a cone under each, shadowed as their light is.
        if (LAMPS.on) acc.addAssign(lampAirAt(p).mul(dens.add(gd).mul(dt).mul(T).mul(LAMPS.airGain)));
        tau.addAssign(dens.mul(dt).mul(volD.z));
      });
      // The rays toward the sun on screen: the open sky between here and the sun, nearer the sun brighter.
      // shortcut: always walked, its sum times the sun's weight (an `If` here swallowed the graph after it, r169); 48
      // depth reads a pixel with the sun off screen. Gate it when three's If is fixed.
      {
        const delta = uv.sub(sunUV.xy).mul(rays.y).div(48);
        const q = uv.sub(delta.mul(jitter)).toVar();
        const illum = float(1).toVar(), sum = float(0).toVar(), inside = float(1).toVar();
        THREE.Loop(48, () => {
          q.subAssign(delta);
          inside.mulAssign(step(0, q.x).mul(step(q.x, 1)).mul(step(0, q.y)).mul(step(q.y, 1)));
          const open = step(400, viewZ(q).negate());
          const near = exp(length(q.sub(sunUV.xy).mul(vec2(rays.w, 1))).mul(-3));
          sum.addAssign(open.mul(near).mul(illum).mul(inside));
          illum.mulAssign(rays.z);
        });
        // As much ray light as there is air in front of the pixel: a wall a few metres off took the whole
        // glow of the sky beside it, a round glow on the wall round the sun.
        acc.addAssign(sunCol.mul(rays.x.mul(sum).div(48).mul(sunUV.z).mul(dist.div(max(volB.w, 1)))));
      }
      // The ground fog over the whole ray, then the high haze and the clouds.
      const open = select(sky.greaterThan(0.5), float(1), smoothstep(0.85, 0.98, z.negate().div(cam.y))).toVar();
      const camFwd = normalize(cw[2].xyz).negate();
      const gf = fns.ground({ o, dirW, dist: length(vp), open, jitter, camFwd, ga: gfu.a, gb: gfu.b, gTint: gfu.tint,
        // Its sun lobe only as far as its air is in the sun: the march's own shadow reads, averaged. Unshaded, the ground
        // fog in front of a wall with the sun behind it lit up as a round glow round the sun (2026-12-15).
        fogNF: gfu.fogNF, floorT: gfu.floorT, sunT: gfu.sunT, phase: phase.mul(litSum.div(steps)), groundPix, time: volC.z });
      acc.addAssign(exp(tau.negate()).mul(gf.xyz));
      tau.addAssign(gf.w);
      if (cloudSteps > 0) {
        const cl = fns.clouds({ o, dirW, dist: length(vp), open, jitter, ca: cloudA, cb: cloudB, cc: cloudC, cd: cloudD,
          cTint: cloudTint, floorT: gfu.floorT, sunT: gfu.sunT, sun: gfu.sun, groundPix, cn: float(cloudSteps) });
        const lo = cloudA.y.sub(max(cloudA.w, 0.01));
        const under = o.y.lessThan(lo);
        // From under the layer: behind the near fog and the ground fog; from inside or above: in front of them.
        acc.assign(select(under, acc.add(exp(tau.negate()).mul(cl.xyz)), cl.xyz.add(exp(cl.w.negate()).mul(acc))));
        tau.addAssign(cl.w);
      }
      // shortcut: a clamp for post-fx.js bfClean (no NaN test in TSL); add one if a black or white speck shows.
      return clamp(vec4(acc, tau), 0, 64);
    })();
    // The ground fog's profile by height, for the march (post-fx.js gfRho).
    function rho(h) {
      const s = max(gfu.a.w, 0.01), b = gfu.a.y, t = max(gfu.a.z, gfu.a.y);
      return clamp(THREE.min(float(1).sub(b.sub(h).div(s)), float(1).sub(h.sub(t).div(s))), 0, 1);
    }
    // The lamps' share of the march alone, for the smoke drawn after (lamp-light-tsl.js `lampFrontPix`): the same
    // steps, the same air and the same light, and the light's luminance times its distance, to split it at a puff.
    let lampQuad = null;
    if (LAMPS.on) {
      const lm = new NodeMaterial();
      lm.fragmentNode = Fn(() => {
        const uv = THREE.uv();
        const sky = step(0.99999, depthAt(uv));
        const vp = viewPos(uv, viewZ(uv)).toVar();
        const dist = mix(min2(length(vp), volB.w), volB.w, sky);
        const dirW = normalize(toWorld(normalize(vp))).toVar();
        const o = cw[3].xyz;
        const dt = dist.div(steps).toVar();
        const jitter = fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189)).toVar();
        const acc = vec3(0).toVar(), accD = float(0).toVar(), tau = float(0).toVar();
        THREE.Loop(steps, ({ i }) => {
          const t = float(i).add(jitter).mul(dt);
          const p = o.add(dirW.mul(t));
          const dens = fns.dens({ p, ground: groundAt(p), volA, volB, volC });
          const gd = select(gfu.a.x.greaterThan(0), gfu.a.x.mul(rho(p.y)), float(0));
          const L = lampAirAt(p).mul(dens.add(gd).mul(dt).mul(exp(tau.negate())).mul(LAMPS.airGain));
          acc.addAssign(L);
          accD.addAssign(dot(L, vec3(0.3, 0.59, 0.11)).mul(t).mul(0.01));
          tau.addAssign(dens.mul(dt).mul(volD.z));
        });
        return clamp(vec4(acc, accD), 0, 64);
      })();
      lampQuad = new QuadMesh(lm);
    }
    return { steps, cloudSteps, quad: new QuadMesh(mat), lampQuad };
  };
  function min2(a, b) { return THREE.min(a, b); }

  // VOL_BLUR: nine taps along one axis, each weighted by how near its depth is to this pixel's.
  const axis = uniform(new THREE.Vector2());
  const blurNode = src => Fn(() => {
    const uv = THREE.uv();
    const z0 = viewZ(uv);
    const sum = texture(src.texture, uv).toVar(), ws = float(1).toVar();
    for (let i = -4; i <= 4; i++) {
      if (i === 0) continue;
      const q = uv.add(axis.mul(i));
      const w = exp(abs(viewZ(q).sub(z0)).negate().div(abs(z0).mul(0.08).add(0.5))).mul(1 - Math.abs(i) / 5);
      sum.addAssign(texture(src.texture, q).mul(w));
      ws.addAssign(w);
    }
    return clamp(sum.div(max(ws, 1e-4)), 0, 64);
  })();
  const blurA = new NodeMaterial(); blurA.fragmentNode = blurNode(rt);
  const blurB = new NodeMaterial(); blurB.fragmentNode = blurNode(blurRT);
  const blurAQuad = new QuadMesh(blurA), blurBQuad = new QuadMesh(blurB);
  let lampBlurA = null;
  if (lampRT) { const a = new NodeMaterial(); a.fragmentNode = blurNode(lampRT); lampBlurA = new QuadMesh(a); }

  /** GFX_APPLY `volAt`: the four texels around the pixel, each by where it falls between them and by how near its depth
   *  is (a joint bilateral upsample); with none at this depth, the nearest. */
  const volAt = uv => {
    const p = uv.div(volTex).sub(0.5);
    const f = fract(p), b = floor(p).add(0.5).mul(volTex);
    const z0 = viewZ(uv);
    const tol = abs(z0).mul(0.04).add(0.3);
    const sum = vec4(0).toVar(), ws = float(0).toVar(), nearest = vec4(0).toVar(), best = float(1e9).toVar();
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const q = b.add(vec2(i, j).mul(volTex));
      const v = texture(rt.texture, q);
      const dz = abs(viewZ(q).sub(z0));
      const wb = (i ? f.x : float(1).sub(f.x)).mul(j ? f.y : float(1).sub(f.y));
      const w = wb.mul(exp(dz.negate().div(tol)));
      sum.addAssign(v.mul(w)); ws.addAssign(w);
      nearest.assign(select(dz.lessThan(best), v, nearest));
      best.assign(THREE.min(best, dz));
    }
    return select(ws.greaterThan(1e-4), sum.div(max(ws, 1e-4)), nearest);
  };
  const volDebug = uniform(0);
  const _sun = new THREE.Vector3(), _fwd = new THREE.Vector3();
  const clock = performance.now();
  const off = new URLSearchParams(location.search).get('gpuvol') === '0';
  const settings = level => {
    const row = levelRow(level);
    return { vol: { ...GFX.vol, ...(row?.vol ?? {}) }, clouds: GFX.clouds ? { ...GFX.clouds, ...(row?.clouds ?? {}) } : null };
  };
  return {
    rt,
    /** The sun on screen (uv, weight), read by tests. */
    sunUV: sunUV.value,
    /** Whether the pass runs for this level (WebGL: GFX.vol.on). */
    on: () => !off && !!GFX.vol?.on,
    /** The fog over `col` (the frame's rgb) at screen `uv`: col x its transmittance + its light. */
    // In an Fn: the upsample's running sums are statements, which outside one were never written (it read 0).
    apply: (col, uv) => Fn(() => {
      const v = volAt(uv).mul(volOn);
      return select(volDebug.greaterThan(0.5), v.rgb.mul(4), col.mul(exp(v.a.negate())).add(v.rgb));
    })(),
    setOn(x) { volOn.value = x; if (!x) LAMPS.front = null; },
    /** March, then blur, into `rt`. `level` the level's name, for its row; `base` its lowest ground or water (m). */
    run(level, base = 0, hf = null) {
      const { vol: v, clouds: cl } = settings(level);
      if (hf?.heights && hf !== hField) {
        hField = hf;
        const n = hf.dim + 1, data = new Uint16Array(n * n);
        let lo = Infinity;
        for (let i = 0; i < n * n; i++) if (Number.isFinite(hf.heights[i])) lo = Math.min(lo, hf.heights[i]);
        for (let i = 0; i < n * n; i++) data[i] = THREE.DataUtils.toHalfFloat(Number.isFinite(hf.heights[i]) ? hf.heights[i] : lo);
        if (hMap !== blankH) hMap.dispose();
        hMap = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.HalfFloatType);
        hMap.minFilter = hMap.magFilter = THREE.LinearFilter;
        hMap.needsUpdate = true;
        terr.value.set(0, hf.spacing, hf.clampOutside ? 1 : 0, hf.dim);
      }
      terr.value.x = hField && GFX.terrain?.on !== false ? 1 : 0;
      const w = target.width, h = target.height;
      const mode = GFX.volResolution;
      const shift = mode === 'full' ? 0 : mode === 'half' ? 1 : Math.max(1, Math.ceil(Math.log2(Math.sqrt(w * h / 300000))));
      const vw = Math.max(1, w >> shift), vh = Math.max(1, h >> shift);
      if (rt.width !== vw || rt.height !== vh) { rt.setSize(vw, vh); blurRT.setSize(vw, vh); lampRT?.setSize(vw, vh); }
      volTex.value.set(1 / vw, 1 / vh);
      const cloudsOn = !!cl && cl.on !== false && (cl.haze > 0 || cl.coverage > 0);
      const steps = Math.max(1, Math.min(96, v.steps | 0)), cloudSteps = cloudsOn ? Math.max(4, Math.min(64, cl.steps | 0)) : 0;
      if (!built || built.steps !== steps || built.cloudSteps !== cloudSteps) { built?.quad.material.dispose(); built = build(steps, cloudSteps); }
      camera.updateMatrixWorld();
      cam.value.set(camera.near, camera.far, camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
      for (let k = 0; k < 4; k++) cw[k].value.fromArray(camera.matrixWorld.elements, k * 4);
      const t = (performance.now() - clock) / 1000;
      volA.value.set(v.density, v.shafts, v.glow, v.sky);
      volB.value.set(v.bottom, v.top, v.fade, v.range);
      volC.value.set(steps, v.patchiness, t, v.patchSize);
      volD.value.set(1, 0, v.absorption, gfu.under.value);
      gfu.vtint.value.fromArray(v.tint);
      gfu.g.value = v.glow;
      volDebug.value = v.debug ? 1 : 0;
      // The sun on screen, far out along its way from the eye; its weight falls off as it leaves the frame, 0 behind.
      const s = gfu.sun.value;
      _sun.copy(s).multiplyScalar(5000).add(camera.getWorldPosition(_fwd));
      camera.getWorldDirection(_fwd);
      const facing = _fwd.dot(s);
      _sun.project(camera);
      const offScreen = Math.max(Math.abs(_sun.x), Math.abs(_sun.y));
      sunUV.value.set(_sun.x * 0.5 + 0.5, 0.5 - _sun.y * 0.5, facing > 0 ? Math.max(0, Math.min(1, (1.8 - offScreen) / 0.9)) : 0);
      rays.value.set(v.rays, v.rayLength, v.rayDecay, camera.aspect);
      groundPix.value = 2 / (camera.projectionMatrix.elements[5] * vh);
      if (cloudsOn) {
        const wr = (cl.windDir ?? 0) * Math.PI / 180;
        cloudA.value.set(Math.max(0, cl.haze), base + cl.bottom, base + Math.max(cl.top, cl.bottom + 1), cl.soft);
        cloudB.value.set(Math.max(0, Math.min(1, cl.coverage)), Math.max(0, cl.density), cl.size, cl.detail);
        cloudC.value.set(cl.light, cl.shade, cl.far, cloudSteps);
        cloudD.value.set(-Math.sin(wr) * cl.wind * t, Math.cos(wr) * cl.wind * t, 1, cl.soften ?? 0.5);
        cloudTint.value.fromArray(cl.tint);
      }
      renderer.setRenderTarget(rt); built.quad.render(renderer);
      axis.value.set(1 / vw, 0);
      renderer.setRenderTarget(blurRT); blurAQuad.render(renderer);
      axis.value.set(0, 1 / vh);
      renderer.setRenderTarget(rt); blurBQuad.render(renderer);
      // The lamps' buffer for the smoke after, only while one is lit (blurRT reused: the main blur is done with it).
      LAMPS.front = null;
      if (built.lampQuad && LAMPS.stats.lit > 0) {
        renderer.setRenderTarget(lampRT); built.lampQuad.render(renderer);
        axis.value.set(1 / vw, 0);
        renderer.setRenderTarget(blurRT); lampBlurA.render(renderer);
        axis.value.set(0, 1 / vh);
        renderer.setRenderTarget(lampRT); blurBQuad.render(renderer);
        LAMPS.front = lampRT;
      }
    },
  };
}
