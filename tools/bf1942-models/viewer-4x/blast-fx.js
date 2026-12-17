// Local mod (features/blast-effects): explosions graded by what blew up, and
// the fires they leave.
//
// The owner, 2026-12-04: "can you see if you can remake the explosion effect?
// it's quite anti climactic. Different strengths: grenade, vehicles, tanks,
// bombs from planes, shells from tanks, shells from warships etc. maybe some
// flames after around the area of the explosion? smoke that goes upward from
// the vehicle that explodes".
//
// Retail's bundles still play (round-impact.js), less their white glow and
// pale cloud sprites (`RETAIL_SKIP`), which under this renderer's bloom read
// as one blurry orb. On top, by tier (`TIERS`, picked by `classifyBlast`):
// a rolling fireball (an eight-frame flipbook), a white-hot flash, the light,
// a column of thrown dirt, clods that fall back, sparks, a ring of dust
// rolling out along the ground, and a smoke column that rises and drifts on
// the wind. Big blasts leave small fires burning on the ground round them, and
// a vehicle's wreck burns for a while with flames and a column of black smoke
// (`burn`).
//
// Cheap by construction: every particle is written once, when it is born,
// into a ring of instance attributes (only the written slots are uploaded),
// and the vertex shader works out where it is, how big, how bright and which
// frame from its age, in closed form (drag, gravity or buoyancy, the wind).
// The CPU does no per-particle work after the spawn; a frame costs one
// uniform, two draws, and the few fire sources' emission. The texture is one
// procedural atlas (`tools/bf1942-models/make_blast_atlas.py`).
//
// `?blastfx=0` turns all of it off, and retail's sprites come back whole.

import * as THREE from './vendor/three.module.js';
import { GPU } from './gpu-renderer.js';
import { createBlastMaterials } from './blast-fx-tsl.js';
import { blastFogUniforms, blastDepthUniforms, BLAST_FOG_DEFINES, BLAST_FOG_VERTEX, BLAST_FOG_FRAGMENT } from './blast-fog.js';
import { LIGHT_RATIO } from './gfx-lab.js';
import { FLASH } from './combat-light.js';
import { createBlastVolume } from './blast-volume.js';
import { createBlastFlames } from './blast-flame.js';

import {
  BLAST_FX, TIERS, BURN_AFTER, FLAME_JET,
} from './blast-tiers.js';

export { FLAME_JET } from './blast-tiers.js';
export { BLAST_FX, RETAIL_SKIP, TIERS, PLANE_WRECK_BURN, classifyBlast, vehicleTier } from './blast-tiers.js';

// The atlas: 4 x 4 cells (make_blast_atlas.py).
const CELL_FIREBALL = 0;   // 0..7, a flipbook
const CELL_SMOKE = 8;      // 8..11
const CELL_FLAME = 12;     // 12, 13
const CELL_GLOW = 14;
const CELL_DEBRIS = 15;

// What a particle is (aD.w): how the shader moves, sizes and colours it.
const MODE_SMOKE = 0;      // lit, alpha-blended, eroding
const MODE_DIRT = 1;       // as smoke, darker, heavier, quicker
const MODE_FIREBALL = 2;   // flipbook, emissive, cools to soot
const MODE_FLAME = 3;      // upright tongue, flickers
const MODE_DEBRIS = 4;     // a thrown clod, lit, opaque
const MODE_GLOW = 5;       // flash, spark, ember: emissive, may stretch
const MODE_FLIP = 6;       // a rendered explosion's flipbook (blast-flip.webp)

// The flipbook sheet: 8 x 8 cells, 25 frames from each first cell.
const FLIP_SHEET = [0, 32];       // 0: a dirty HE burst, 1: a round fuel ball
const FLIP_FRAMES = 25;

const VERT = /* glsl */`
attribute vec4 aA;   // x, y, z, birth
attribute vec4 aB;   // vx, vy, vz, life
attribute vec4 aC;   // size0, size1, rot, spin
attribute vec4 aD;   // drag, gravity, cell, mode
attribute vec4 aE;   // r, g, b, alpha
attribute vec4 aF;   // emit, seed, stretch, wind
uniform float uTime;
uniform vec3 uWind;
varying vec2 vUv;
varying vec2 vUv2;
varying float vFrameMix;
varying float vAlpha;
varying float vT;
varying float vMode;
varying vec4 vTint;
varying float vEmit;
varying float vDepth;
varying float vSeed;
varying vec2 vQuad;
#include <fog_pars_vertex>

vec2 flipUv( float cell, vec2 uv ) {
  float c = mod( cell, 8.0 ), r = floor( cell / 8.0 );
  return vec2( ( c + uv.x ) * 0.125, 1.0 - ( r + 1.0 - uv.y ) * 0.125 );
}

vec2 cellUv( float cell, vec2 uv ) {
  float c = mod( cell, 4.0 ), r = floor( cell / 4.0 );
  // Row 0 is the image's top; three's uv v = 1 is the top of the texture.
  return vec2( ( c + uv.x ) * 0.25, 1.0 - ( r + 1.0 - uv.y ) * 0.25 );
}

void main() {
  float mode = aD.w;
#ifdef PASS_FIRE
  bool mine = mode == ${MODE_FIREBALL}.0 || mode == ${MODE_FLAME}.0 || mode == ${MODE_GLOW}.0 || mode == ${MODE_FLIP}.0;
#else
  bool mine = mode == ${MODE_SMOKE}.0 || mode == ${MODE_DIRT}.0 || mode == ${MODE_DEBRIS}.0;
#endif
  float age = uTime - aA.w;
  float life = aB.w;
  if ( !mine || age < 0.0 || age >= life || life <= 0.0 ) {
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    return;
  }
  float t = age / life;
  // Linear drag k toward the wind (scaled), under gravity g (negative: it rises).
  float k = max( aD.x, 1e-3 );
  vec3 acc = vec3( 0.0, - aD.y, 0.0 );
  vec3 term = acc / k + uWind * aF.w;
  float e = exp( - k * age );
  vec3 pos = aA.xyz + term * age + ( aB.xyz - term ) * ( 1.0 - e ) / k;
  vec3 vel = term + ( aB.xyz - term ) * e;

  float ease = 1.0 - ( 1.0 - t ) * ( 1.0 - t );
  float size = mix( aC.x, aC.y, ease );
  float alpha = aE.w;
  float rot = aC.z + aC.w * age;
  vec3 right = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
  vec3 up = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] );
  vec2 corner = position.xy;
  float cell = aD.z;
  vFrameMix = 0.0;
  vUv2 = vec2( 0.0 );

  if ( mode == ${MODE_FIREBALL}.0 ) {
    // Up fast, held, gone over the last third; the flipbook runs over its life.
    float f = clamp( t, 0.0, 0.999 ) * 7.0;
    float f0 = floor( f );
    vFrameMix = f - f0;
    size = mix( aC.x, aC.y, 1.0 - pow( 1.0 - t, 3.0 ) );
    alpha *= smoothstep( 0.0, 0.04, t ) * ( 1.0 - smoothstep( 0.6, 1.0, t ) );
    cell = ${CELL_FIREBALL}.0 + f0;
    vUv2 = cellUv( cell + 1.0, vec2( 0.0 ) );
  } else if ( mode == ${MODE_FLIP}.0 ) {
    // A rendered explosion: the sheet's frames carry its growth, so the card
    // grows only a little; upright (the render's smoke drifts one way), a
    // slight roll, mirrored for half of them.
    float f = clamp( t, 0.0, 0.999 ) * ${FLIP_FRAMES - 1}.0;
    float f0 = floor( f );
    vFrameMix = f - f0;
    size = mix( aC.x, aC.y, 1.0 - pow( 1.0 - t, 2.0 ) );
    alpha *= smoothstep( 0.0, 0.015, t ) * ( 1.0 - smoothstep( 0.7, 1.0, t ) );
    rot = ( aC.z - 3.1416 ) * 0.04;
    if ( aF.y > 0.5 ) corner.x = - corner.x;
    cell = aD.z + f0;
  } else if ( mode == ${MODE_FLAME}.0 ) {
    // A tongue stands on its base, upright, and flickers.
    // Half the old rate (17, 29), the owner, 2026-12-14: far too fast.
    // The rendered flame (blast-flame03.webp) moves itself: no size pulse
    // (the owner, 2026-12-17: it bobbed). In quickly, out at the end.
    size = aC.x;
    alpha *= smoothstep( 0.0, 0.2, t ) * ( 1.0 - smoothstep( 0.7, 1.0, t ) );
    right = normalize( vec3( right.x, 0.0, right.z ) + 1e-4 );
    up = vec3( 0.0, 1.0, 0.0 );
    corner.y += 0.5;
    rot = 0.0;
    if ( aF.y > 0.5 ) corner.x = - corner.x;
  } else if ( mode == ${MODE_GLOW}.0 ) {
    alpha *= aF.z > 0.0 ? 1.0 - t : exp( - 5.0 * t ) * ( 1.0 - t );
  } else if ( mode == ${MODE_DEBRIS}.0 ) {
    alpha *= 1.0 - smoothstep( 0.8, 1.0, t );
  } else {
    // Smoke and dirt: in fast, a long hold, a slow thinning.
    alpha *= smoothstep( 0.0, mode == ${MODE_DIRT}.0 ? 0.03 : 0.08, t ) * ( 1.0 - smoothstep( 0.45, 1.0, t ) );
  }

  // A spark or a clod in flight is drawn along its way across the screen.
  vec3 ax = right, ay = up;
  if ( aF.z > 0.0 ) {
    vec3 vv = ( viewMatrix * vec4( vel, 0.0 ) ).xyz;
    // Its motion as the eye sees it: across, and toward the vanishing point
    // as it goes away (a stream seen from behind its gunner is not a row
    // of dots).
    vec3 c = ( viewMatrix * vec4( pos, 1.0 ) ).xyz;
    vec2 d = vv.xy + c.xy * vv.z / max( - c.z, 0.5 );
    float sp = length( d );
    if ( sp > 0.5 ) {
      d /= sp;
      ax = right * d.x + up * d.y;
      ay = right * - d.y + up * d.x;
      corner.x *= 1.0 + aF.z * min( sp, 30.0 ) * 0.05;
      rot = 0.0;
    }
  }
  float c = cos( rot ), s = sin( rot );
  vec2 p = vec2( corner.x * c - corner.y * s, corner.x * s + corner.y * c ) * size;
  vec3 world = pos + ax * p.x + ay * p.y;
  vec4 mv = viewMatrix * vec4( world, 1.0 );
  vDepth = - mv.z;
  vec4 mvPosition = mv;
  ${BLAST_FOG_VERTEX}
  // Thin at the eye: the camera in a cloud sees haze, not a card's edge.
  float nearFade = smoothstep( 0.25 * size, 1.1 * size, length( pos - cameraPosition ) );
  vAlpha = alpha * ( mode == ${MODE_GLOW}.0 || mode == ${MODE_FIREBALL}.0 ? mix( 0.3, 1.0, nearFade ) : nearFade );
  vT = t;
  vMode = mode;
  // Smoke, dirt and clods are tinted in display terms (a dirt brown as it
  // should look): into the frame's linear light. Fire's tint is a heat
  // and soot weight, kept as is.
  vTint = mode == ${MODE_FIREBALL}.0 || mode == ${MODE_FLAME}.0 || mode == ${MODE_GLOW}.0 || mode == ${MODE_FLIP}.0
    ? aE : vec4( pow( max( aE.rgb, vec3( 0.0 ) ), vec3( 2.2 ) ), aE.a );
  vEmit = aF.x;
  vSeed = aF.y;
  vQuad = uv;
  vUv = cellUv( cell, uv );
  if ( mode == ${MODE_FIREBALL}.0 ) vUv2 = cellUv( cell + 1.0, uv );
  if ( mode == ${MODE_FLIP}.0 ) {
    vUv = flipUv( cell, uv );
    vUv2 = flipUv( min( cell + 1.0, aD.z + ${FLIP_FRAMES - 1}.0 ), uv );
  }
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */`
uniform sampler2D map;
uniform sampler2D flip;
uniform sampler2D flameTex;
uniform vec3 uLight;
uniform float uGlow;
${BLAST_FOG_FRAGMENT}
varying vec2 vUv;
varying vec2 vUv2;
varying float vFrameMix;
varying float vAlpha;
varying float vT;
varying float vMode;
varying vec4 vTint;
varying float vEmit;
varying float vDepth;
varying float vSeed;

varying vec2 vQuad;
uniform float uTime;

// Flames are drawn here, not read from the atlas: each tongue is a jagged
// teardrop torn by noise rising through it, seeded per tongue.
float bfHash( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}
float bfNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( bfHash( i ), bfHash( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( bfHash( i + vec2( 0.0, 1.0 ) ), bfHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float bfFbm( vec2 p ) {
  return bfNoise( p ) * 0.55 + bfNoise( p * 2.1 + 7.3 ) * 0.3 + bfNoise( p * 4.3 + 3.1 ) * 0.15;
}

// Black body, roughly: soot, deep red, orange, yellow, white.
vec3 fireRamp( float h ) {
  h = clamp( h, 0.0, 1.0 );
  vec3 c = vec3( smoothstep( 0.05, 0.4, h ), smoothstep( 0.3, 0.75, h ), smoothstep( 0.7, 1.0, h ) );
  return c * ( 0.2 + 2.4 * h * h );
}

void main() {
  vec4 tx = texture2D( map, vUv );
#ifdef PASS_FIRE
  vec3 emit;
  float occ;
  if ( vMode == ${MODE_FLIP}.0 ) {
    tx = mix( texture2D( flip, vUv ), texture2D( flip, vUv2 ), vFrameMix );
    float dens = tx.r * vAlpha;
    // G: the render's heat, log-encoded; through the same ramp as the rest
    // of the fire, with the white core pushed past it.
    float heat = tx.g * vTint.r;
    emit = fireRamp( heat ) * ( 1.0 + 2.5 * heat * heat * heat ) * dens * uGlow * 1.15;
    // B: the render's lit smoke, under this level's light; the hot part
    // covers nothing (it is light), the cooled part is smoke.
    float smoke = dens * ( 1.0 - smoothstep( 0.05, 0.35, heat ) ) * vTint.g;
    vec3 smokeCol = uLight * vTint.b * ( 0.035 + 0.5 * tx.b );
    emit += smokeCol * smoke;
    occ = smoke;
  } else if ( vMode == ${MODE_FIREBALL}.0 ) {
    tx = mix( tx, texture2D( map, vUv2 ), vFrameMix );
    float dens = tx.r * vAlpha;
    // The ball cools as it ages: the cell's own heat, damped by time.
    float heat = tx.g * ( 0.95 - 0.6 * vT ) * vTint.r;
    emit = fireRamp( heat ) * dens * uGlow;
    // The cooled part is soot, and covers what is behind it.
    float soot = dens * ( 1.0 - smoothstep( 0.05, 0.6, heat ) ) * ( 0.35 + 0.6 * vT ) * vTint.g;
    vec3 sootCol = uLight * 0.05;
    emit += sootCol * soot;
    occ = soot;
  } else if ( vMode == ${MODE_FLAME}.0 ) {
    // A looping flame flipbook (16 frames, 4 x 4), each fire sprite at its own
    // phase and mirrored at random, so a bed of them never flickers in step.
    float qx = vSeed > 0.5 ? 1.0 - vQuad.x : vQuad.x;
    float qy = clamp( vQuad.y, 0.0, 1.0 );
    // 80 frames (8 x 10, make_flame03_flipbook.py) at 40 a second.
    float fr = fract( uTime * 0.5 + vSeed * 7.3 ) * 80.0;
    float f0 = floor( fr );
    float f1 = mod( f0 + 1.0, 80.0 );
    vec2 c0 = vec2( mod( f0, 8.0 ), floor( f0 / 8.0 ) );
    vec2 c1 = vec2( mod( f1, 8.0 ), floor( f1 / 8.0 ) );
    vec2 q = vec2( qx, qy );
    vec4 fa = texture2D( flameTex, vec2( ( c0.x + q.x ) / 8.0, ( 9.0 - c0.y + q.y ) / 10.0 ) );
    vec4 fb = texture2D( flameTex, vec2( ( c1.x + q.x ) / 8.0, ( 9.0 - c1.y + q.y ) / 10.0 ) );
    vec4 ft = mix( fa, fb, fr - f0 );
    float dens = ft.r * vAlpha;
    float heat = clamp( 0.05 + 0.68 * ft.g, 0.0, 1.0 );
    emit = fireRamp( heat ) * dens * vTint.rgb * uGlow * 1.8;
    occ = dens * 0.6;
  } else {
    float dens = tx.r * vAlpha;
    emit = vTint.rgb * dens * vEmit * uGlow;
    occ = 0.0;
  }
  if ( emit.r + emit.g + emit.b + occ < 0.002 ) discard;
  // The fog's light where the soot covers, the fire's own dimmed by it.
  gl_FragColor = blastFog( vec4( emit, occ ) );
#else
  float a;
  vec3 col;
  if ( vMode == ${MODE_DEBRIS}.0 ) {
    a = smoothstep( 0.3, 0.6, tx.r ) * vAlpha;
    col = vTint.rgb * uLight * ( 0.35 + 0.9 * tx.g );
  } else {
    // Eaten away as it ages: the erosion field under a rising threshold.
    float thr = pow( vT, 1.4 ) * ( vMode == ${MODE_DIRT}.0 ? 0.75 : 0.6 );
    a = tx.r * smoothstep( thr, thr + 0.3, tx.b ) * vAlpha;
    col = vTint.rgb * uLight * ( 0.55 + 0.75 * tx.g );
    // Lit from below by the fire it came out of, for a moment.
    col += vec3( 1.0, 0.38, 0.08 ) * 0.5 * vEmit * exp( - vT * 9.0 ) * ( 1.0 - tx.g * 0.5 ) * uGlow;
  }
  if ( a < 0.004 ) discard;
  gl_FragColor = blastFog( vec4( col * a, a ) );
#endif
}`;

const rand = (a, b) => a + Math.random() * (b - a);

/**
 * The page's blasts and fires. `page`: `scene`, `camera`, `groundHeight(x, z)`,
 * `waterLevel()`, `wind()` (a Vector3, m/s), `timeScale()` (the effects'
 * clock against the page's), `light(kind, at, scale)` (combat-light.js),
 * all read live.
 */
export function createBlastFx(page) {
  const N = BLAST_FX.max;
  const arrays = {
    aA: new Float32Array(N * 4), aB: new Float32Array(N * 4), aC: new Float32Array(N * 4),
    aD: new Float32Array(N * 4), aE: new Float32Array(N * 4), aF: new Float32Array(N * 4),
  };
  let tslMaterials = null;
  let geo = null, smokeMesh = null, fireMesh = null, texture = null, flipTexture = null, flameTexture = null, volume = null, flames = null;
  let flameList = [];
  let head = 0;          // next slot to write
  let high = 0;          // highest slot ever written + 1 (the draw's instance count)
  let dirtyLo = Infinity, dirtyHi = -1, wrapped = false;
  let time = 0;
  let spawned = 0;
  let shrapnel = 0, shrapnelHits = 0;
  const sources = [];    // fires burning: { x, y, z, node, age, life, flames, smoke, carryF, carryS, carryE, carryL }
  const _v = new THREE.Vector3();
  const _c = new THREE.Color();

  function build() {
    if (geo) return;
    const base = new THREE.PlaneGeometry(1, 1);
    geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('uv', base.getAttribute('uv'));
    for (const [name, array] of Object.entries(arrays)) {
      geo.setAttribute(name, new THREE.InstancedBufferAttribute(array, 4).setUsage(THREE.DynamicDrawUsage));
    }
    geo.instanceCount = 0;
    // Uploaded when they arrive, not at the first blast's draw.
    const sendTexture = tex => { try { page.renderer?.initTexture?.(tex); } catch { /* drawn later anyway */ } };
    texture = new THREE.TextureLoader().load(BLAST_FX.atlas, sendTexture);
    texture.colorSpace = THREE.NoColorSpace;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    flipTexture = new THREE.TextureLoader().load(BLAST_FX.flip, sendTexture);
    flipTexture.colorSpace = THREE.NoColorSpace;
    flipTexture.generateMipmaps = true;
    flipTexture.minFilter = THREE.LinearMipmapLinearFilter;
    flipTexture.anisotropy = 1;
    // The aftermath fires' flame flipbook (tools/bf1942-models/make_flame_flipbook.py).
    flameTexture = new THREE.TextureLoader().load(BLAST_FX.flameTex, sendTexture);
    flameTexture.colorSpace = THREE.NoColorSpace;
    flameTexture.generateMipmaps = true;
    flameTexture.minFilter = THREE.LinearMipmapLinearFilter;
    const uniforms = {
      map: { value: texture }, flip: { value: flipTexture }, flameTex: { value: flameTexture }, uTime: { value: 0 }, uWind: { value: new THREE.Vector3(0.4, 0, 0.2) },
      uLight: { value: new THREE.Color(0.4, 0.39, 0.37) }, uFogColor: { value: new THREE.Color(0.5, 0.5, 0.5) },
      uFog: { value: new THREE.Vector2(0, 0) }, uGlow: { value: 1 },
      ...blastFogUniforms(),
    };
    volume = createBlastVolume(page, uniforms, BLAST_FX.volume);
    flames = createBlastFlames(page, uniforms, BLAST_FX.flames);
    // WebGPU: the same two passes as TSL node materials (blast-fx-tsl.js).
    if (GPU && !tslMaterials) tslMaterials = createBlastMaterials(uniforms,
      { SMOKE: MODE_SMOKE, DIRT: MODE_DIRT, FIREBALL: MODE_FIREBALL, FLAME: MODE_FLAME, DEBRIS: MODE_DEBRIS, GLOW: MODE_GLOW, FLIP: MODE_FLIP }, FLIP_FRAMES);
    const make = (fire) => GPU ? (fire ? tslMaterials.fire : tslMaterials.smoke) : new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false,
      defines: fire ? { PASS_FIRE: 1, ...BLAST_FOG_DEFINES } : { ...BLAST_FOG_DEFINES }, fog: true,
      // Premultiplied: smoke covers by its alpha, fire adds its light and
      // covers only by its soot.
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    smokeMesh = new THREE.Mesh(geo, make(false));
    fireMesh = new THREE.Mesh(geo, make(true));
    smokeMesh.name = 'blast-fx-smoke';
    fireMesh.name = 'blast-fx-fire';
    for (const m of [smokeMesh, fireMesh]) {
      m.frustumCulled = false;
      m.userData.lateFx = true;   // drawn after the occlusion (map.html `drawLateFx`)
    }
    // After battle-smoke.js's clouds (4): the fire shows through its smoke.
    smokeMesh.renderOrder = 5;
    fireMesh.renderOrder = 6;
  }
  function attach() {
    if (!BLAST_FX.on || !page.scene) return false;
    build();
    for (const m of [smokeMesh, fireMesh]) if (m.parent !== page.scene) page.scene.add(m);
    return true;
  }
  function near(x, y, z, range = BLAST_FX.range) {
    const c = page.camera?.position;
    return !c || (c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2 < range * range;
  }

  /** One particle into the ring. Every field once, now; never again. */
  function emit(mode, cell, x, y, z, vx, vy, vz, life, s0, s1, drag, gravity, r, g, b, alpha, emitK = 0, stretch = 0, wind = 0, delay = 0) {
    const i = head;
    head = (head + 1) % N;
    if (head === 0) wrapped = true;
    if (i + 1 > high) high = i + 1;
    if (i < dirtyLo) dirtyLo = i;
    if (i > dirtyHi) dirtyHi = i;
    const o = i * 4;
    const A = arrays.aA, B = arrays.aB, C = arrays.aC, D = arrays.aD, E = arrays.aE, F = arrays.aF;
    A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = time + delay;
    B[o] = vx; B[o + 1] = vy; B[o + 2] = vz; B[o + 3] = life;
    C[o] = s0; C[o + 1] = s1; C[o + 2] = Math.random() * 6.283; C[o + 3] = (Math.random() - 0.5) * (mode === MODE_FIREBALL ? 0.6 : 0.3);
    D[o] = drag; D[o + 1] = gravity; D[o + 2] = cell; D[o + 3] = mode;
    E[o] = r; E[o + 1] = g; E[o + 2] = b; E[o + 3] = alpha;
    F[o] = emitK; F[o + 1] = Math.random(); F[o + 2] = stretch; F[o + 3] = wind;
    spawned++;
  }

  /** The time a body thrown up at `vy` from `h` m above the ground takes to land (no drag). */
  function landTime(vy, h, g) {
    const t = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * Math.max(0, h)))) / g;
    return Math.max(0.3, t);
  }

  function groundAt(x, z, fallback) {
    const g = page.groundHeight?.(x, z);
    return Number.isFinite(g) ? g : fallback;
  }

  /**
   * The blast of `tierName` at `at` ([x, y, z]), off a face of `normal` (null:
   * none, world up). `opts.env`: 'air' or 'water' to force those, else found.
   * Returns what it decided, for the hooks.
   */
  function blast(tierName, at, normal = null, opts = {}) {
    const tier = TIERS[tierName];
    if (!tier || !at) return null;
    const x = at[0] ?? at.x, y0 = at[1] ?? at.y, z = at[2] ?? at.z;
    if (!near(x, y0, z) || !attach()) return null;
    const scale = opts.scale ?? 1;
    // Fuel and fragments roll out along the flight path, then lose speed
    // through the particle shader's existing drag. Leave the impact flash put.
    const v0 = opts.velocity;
    const carry = v0 ? Math.min(0.32, 21 / Math.max(1, Math.hypot(v0.x, v0.z))) : 0;
    const forwardX = carry ? v0.x * carry : 0, forwardZ = carry ? v0.z * carry : 0;
    // Far off, fewer of the small things: a clod or a spark 300 m away is
    // a pixel, and a fight's worth of blasts would overrun the ring.
    const cam = page.camera?.position;
    const dist = cam ? Math.hypot(cam.x - x, cam.y - y0, cam.z - z) : 0;
    const lod = dist < 150 ? 1 : dist < 350 ? 0.6 : 0.35;
    const count = n => Math.max(1, Math.round(n * Math.min(1.5, scale) * lod));
    const ground = groundAt(x, z, y0);
    const water = page.waterLevel?.();
    let env = opts.env ?? null;
    if (!env) {
      if (Number.isFinite(water) && y0 <= water + 0.6 && ground < water) env = 'water';
      else if (y0 - ground > Math.max(4, tier.fire.size * 0.6)) env = 'air';
      else env = 'ground';
    }
    const nx = normal?.[0] ?? 0, ny = normal?.[1] ?? 1, nz = normal?.[2] ?? 0;
    // A blast on a wall throws its dirt off the wall, not straight up.
    const ux = env === 'ground' ? nx * 0.6 : 0, uy = 1, uz = env === 'ground' ? nz * 0.6 : 0;
    const y = y0 + 0.15;
    const glow = 1;

    // The flash: one white-hot card at the first instant.
    if (tier.flash) {
      emit(MODE_GLOW, CELL_GLOW, x, y + tier.flash.size * 0.1, z, 0, 0, 0, tier.flash.life,
        tier.flash.size * 0.6 * scale, tier.flash.size * scale, 1, 0, 1.6, 1.25, 0.9, 1, 2.6 * glow);
    }
    // The fireball: a few rolling flipbooks, offset and staggered, the
    // biggest in the middle; they rise as they cool.
    if (tier.fire && env !== 'water' && BLAST_FX.flipbook) {
      // A rendered explosion: one big card, and for the bigger blasts a few
      // smaller ones round it, started a moment later, so it is not one
      // picture. A fuel ball for vehicles and bombs, a dirty burst for shells.
      const f = tier.fire;
      const sheet = FLIP_SHEET[/^(vehicle|bomb|heavyBomb)/.test(tierName) ? 1 : 0];
      const life = (1.6 + f.size * 0.18) * rand(0.9, 1.1) * Math.min(scale, 1);
      const extra = Math.floor(f.n / 3);
      const fuel = sheet === FLIP_SHEET[1];
      let volumed = false;
      for (let i = 0; i <= extra; i++) {
        // Local mod (2026-12-17): on WebGPU a volume is the whole ball. The
        // smaller cards it used to start late sat in front of it as flat dark
        // discs (blast-volume-tsl.js lights its own smoke; a card cannot).
        if (volumed && GPU) break;
        const a = Math.random() * 6.283, d = (i === 0 ? 0 : rand(0.3, 0.6)) * f.size * scale;
        const sz = f.size * scale * (i === 0 ? 2.6 : rand(1.5, 2)) ;
        const lift = env === 'air' ? 0 : sz * 0.3;
        // Near the camera the main ball is a volume, if a slot is free.
        const radius = f.size * scale * 1.15;
        if (i === 0 && !carry && !/^(grenade|rocket|flak)$/.test(tierName) && volume?.wants(radius, dist, time)) {
          if (volume.spawn([x, y + (env === 'air' ? 0 : radius * 0.45), z], radius, life * 0.85,
            env === 'air' ? -1e9 : ground - 0.2, fuel ? 1.5 : 1, time)) { volumed = true; continue; }
        }
        emit(MODE_FLIP, i === 0 ? sheet : FLIP_SHEET[(sheet === FLIP_SHEET[0]) === (i & 1) ? 0 : 1],
          x + Math.cos(a) * d, y + lift + (i === 0 ? 0 : d * 0.3), z + Math.sin(a) * d,
          forwardX + Math.cos(a) * d * 0.3 + ux * 2, rand(0.6, 1.2) * f.size / 5 * uy, forwardZ + Math.sin(a) * d * 0.3 + uz * 2,
          life * (i === 0 ? 1 : rand(0.7, 0.9)), sz * 0.9, sz * 1.25, 1.2, -0.6 * f.size / 5,
          1, 1, 1, 1, 0, 0, 0.15, i === 0 ? 0 : volumed ? rand(0.35, 0.6) : rand(0.03, 0.15));
      }
    } else if (tier.fire && env !== 'water') {
      const f = tier.fire;
      for (let i = 0; i < f.n; i++) {
        const a = Math.random() * 6.283, d = (i === 0 ? 0 : rand(0.15, 0.45)) * f.size * scale;
        const sz = f.size * scale * (i === 0 ? 1.15 : rand(0.6, 0.9));
        const out = rand(0.8, 2.2) * f.size / 5;
        emit(MODE_FIREBALL, CELL_FIREBALL, x + Math.cos(a) * d * 0.6, y + sz * 0.3 + (env === 'air' ? 0 : d * 0.4), z + Math.sin(a) * d * 0.6,
          forwardX + Math.cos(a) * out + ux * 2, rand(1, 3) * f.size / 5 * uy, forwardZ + Math.sin(a) * out + uz * 2,
          f.life * rand(0.85, 1.25), sz * 0.55, sz * 1.1, 2.2, -1.5 * f.size / 5,
          rand(0.95, 1.15), 1, 1, 1, 0, 0, 0.2, i === 0 ? 0 : rand(0, 0.08));
      }
    }
    // Sparks and embers, arcing out and falling.
    if (tier.sparks) {
      const sp = tier.sparks;
      const n = count(sp.n);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, el = rand(0.15, 1.2);
        const v = sp.speed * rand(0.4, 1.1);
        const vy = Math.sin(el) * v + (env === 'ground' ? 2 : 0);
        const life = env === 'ground' ? Math.min(2.2, landTime(vy, y - ground, 9.8)) : rand(0.8, 1.8);
        emit(MODE_GLOW, CELL_GLOW, x, y + 0.3, z,
          forwardX + Math.cos(a) * Math.cos(el) * v + ux * v * 0.4, vy, forwardZ + Math.sin(a) * Math.cos(el) * v + uz * v * 0.4,
          life, rand(0.12, 0.3), rand(0.05, 0.15), 0.6, 9.8, 1.0, 0.55, 0.2, 1, 3.2 * glow, 1.5);
      }
    }
    if (env === 'water') {
      // Water: a white column of spray and its mist, no fire.
      const f = tier.dirt ?? { n: Math.round((tier.fire?.n ?? 4) * 3), up: (tier.fire?.size ?? 6) * 2, cone: 0.35, size: [2, 6], life: [2, 3.5] };
      for (let i = 0; i < f.n * 1.3; i++) {
        const a = Math.random() * 6.283, c = rand(0, f.cone) * 0.7;
        const v = f.up * rand(0.5, 1.15) * scale;
        emit(MODE_DIRT, CELL_SMOKE + (i & 3), x + Math.cos(a) * rand(0, 1), y, z + Math.sin(a) * rand(0, 1),
          Math.cos(a) * Math.sin(c) * v, Math.cos(c) * v, Math.sin(a) * Math.sin(c) * v,
          rand(f.life[0], f.life[1]) * 1.1, f.size[0] * scale, f.size[1] * scale * 1.2, 0.7, 7,
          1.2, 1.22, 1.25, 0.85, 0, 0, 0.3);
      }
      return { tier: tierName, env };
    }
    // The column of thrown earth: brown, quick out, falls back and thins.
    if (tier.dirt && env === 'ground') {
      const f = tier.dirt;
      const n = count(f.n);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, c = rand(0, f.cone);
        const v = f.up * rand(0.45, 1.1) * scale;
        const sh = rand(0.75, 1.05);
        emit(MODE_DIRT, CELL_SMOKE + (i & 3), x + Math.cos(a) * rand(0, 0.6), y, z + Math.sin(a) * rand(0, 0.6),
          Math.cos(a) * Math.sin(c) * v + ux * v * 0.5, Math.cos(c) * v, Math.sin(a) * Math.sin(c) * v + uz * v * 0.5,
          rand(f.life[0], f.life[1]), f.size[0] * scale, f.size[1] * scale, 1.1, 6,
          0.46 * sh, 0.37 * sh, 0.28 * sh, 0.95, 0.5, 0, 0.15, rand(0, 0.05));
      }
    }
    // Local mod (2026-12-17): fragments. Each flies out low and fast, and
    // where its ray meets the ground, a prop or the sea a small puff kicks
    // up as it lands (a tracer-like streak on the way). Looks only: no damage.
    if (BLAST_FX.shrapnel && tier.fire && page.cast) {
      const sh = BLAST_FX.shrapnel, size = tier.fire.size;
      const n = count(Math.min(sh.max, Math.round(size * sh.perSize)));
      const reach = Math.min(sh.reach[1], Math.max(sh.reach[0], size * sh.reachPerSize)) * Math.min(1.5, scale);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283;
        const el = env === 'air' ? rand(-1.2, 0.6) : rand(-0.3, 0.35);
        const dx = Math.cos(a) * Math.cos(el), dy = Math.sin(el), dz = Math.sin(a) * Math.cos(el);
        const oy = y + 0.6;
        const hit = page.cast(x, oy, z, dx, dy, dz, reach * rand(0.4, 1));
        const t = hit ? hit.t : reach * 0.6;
        shrapnel++; if (hit) shrapnelHits++;
        const fly = t / sh.speed;
        if (Math.random() < sh.streaks) {
          emit(MODE_GLOW, CELL_GLOW, x, oy, z, dx * sh.speed, dy * sh.speed, dz * sh.speed,
            fly, 0.09, 0.07, 0, 0, 1.0, 0.7, 0.35, 0.9, 2.4, 8);
        }
        if (!hit || hit.t < 1.5) continue;
        const wet = hit.kind === 'water';
        const hx = hit.x, hy = hit.y + 0.05, hz = hit.z, k = rand(0.8, 1.2);
        // A fragment in metal or stone: a spark where it strikes.
        if (hit.kind === 'object') {
          emit(MODE_GLOW, CELL_GLOW, hx, hy, hz, hit.nx * 2, hit.ny * 2, hit.nz * 2, 0.12, 0.25, 0.05, 0, 0, 1.0, 0.75, 0.4, 1, 2.6, 0, 0, fly);
        }
        const [r, g, b] = wet ? [1.15, 1.18, 1.2] : hit.kind === 'object' ? [0.5, 0.48, 0.45] : [0.5 * k, 0.41 * k, 0.31 * k];
        emit(MODE_DIRT, CELL_SMOKE + (i & 3), hx, hy, hz,
          hit.nx * 1.8, hit.ny * 1.8 + (wet ? 2.5 : 0.6), hit.nz * 1.8,
          rand(0.8, 1.5), rand(0.2, 0.35), rand(1.0, 2.0) * (wet ? 0.8 : 1), 2.2, wet ? 6 : 0.6,
          r, g, b, wet ? 0.7 : 0.8, 0, 0, 0.3, fly);
      }
    }
    // Clods (or metal off a hull) that fly and fall back.
    if (tier.clods) {
      const f = tier.clods;
      const n = count(f.n);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, el = rand(0.5, 1.4);
        const v = f.speed * rand(0.45, 1.1) * scale;
        const vy = Math.sin(el) * v;
        const life = Math.min(5, landTime(vy, y - ground, 9.8));
        const s = rand(f.size[0], f.size[1]) * Math.sqrt(scale);
        const sh = rand(0.6, 1);
        const [r, g, b] = f.metal ? [0.35 * sh, 0.33 * sh, 0.31 * sh] : [0.42 * sh, 0.33 * sh, 0.24 * sh];
        emit(MODE_DEBRIS, CELL_DEBRIS, x, y + 0.3, z,
          forwardX + Math.cos(a) * Math.cos(el) * v + ux * v * 0.4, vy, forwardZ + Math.sin(a) * Math.cos(el) * v + uz * v * 0.4,
          life, s, s, 0.15, 9.8, r, g, b, 1, 0, 0.6);
      }
    }
    // The dust skirt rolling out along the ground.
    if (tier.ring && env === 'ground') {
      const f = tier.ring;
      const n = count(f.n);
      // Out to `reach` against a drag of 1.6: it starts at reach * 1.6 m/s.
      const k = 1.6;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283 + rand(-0.2, 0.2);
        const v = f.reach * k * rand(0.75, 1.1) * scale;
        const sh = rand(0.85, 1.1);
        // Local mod (2026-12-17): it rolls up or down the slope it meets, not
        // flat out of a hillside (the owner: a halo round a blast on a hill).
        const r = f.reach * scale;
        const slope = (groundAt(x + Math.cos(a) * r, z + Math.sin(a) * r, ground) - ground) / Math.max(1, r);
        emit(MODE_DIRT, CELL_SMOKE + (i & 3), x + Math.cos(a) * 0.5, ground + f.size[0] * 0.3, z + Math.sin(a) * 0.5,
          Math.cos(a) * v, rand(0.3, 1.2) + slope * v, Math.sin(a) * v,
          rand(f.life[0], f.life[1]), f.size[0] * scale, f.size[1] * scale, k, -0.3,
          0.64 * sh, 0.58 * sh, 0.49 * sh, 0.7, 0.1, 0, 0.6, rand(0.02, 0.08));
      }
    }
    // The smoke that rises after: dark, lit from below at first, on the
    // wind. Born over a few seconds, each at the ground and rising, so it
    // stands as a column on its crater rather than one cloud lifting off.
    if (tier.column) {
      const f = tier.column;
      const n = count(f.n * 1.6);
      const fs = (tier.fire?.size ?? 4) * scale;
      const spanT = Math.min(4, 0.25 * f.life[1]);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, d = rand(0, 0.2) * fs;
        const sh = f.shade * rand(0.8, 1.2);
        const delay = (tier.fire?.life ?? 0.6) * 0.3 + spanT * (i / n) ** 1.3 + rand(0, 0.15);
        // The first out are lit from below by the fire; the later ones not.
        const glow = i < n * 0.3 ? 0.7 : 0.15;
        emit(MODE_SMOKE, CELL_SMOKE + (i & 3), x + Math.cos(a) * d, y + rand(0.2, 0.5) * fs * 0.5, z + Math.sin(a) * d,
          Math.cos(a) * rand(0.3, 1.2), f.rise * rand(1.3, 2.4), Math.sin(a) * rand(0.3, 1.2),
          rand(f.life[0], f.life[1]), f.size[0] * scale * rand(0.8, 1.1), f.size[1] * scale * rand(0.85, 1.15), 0.45, -f.rise * 0.35,
          sh, sh * 0.97, sh * 0.94, 0.85, glow, 0, 1, delay);
      }
    }
    // The light (combat-light.js).
    if (tier.light) page.light?.(tier.light[0], [x, y + 1, z], tier.light[1] * Math.min(1.4, scale));
    // Fires left on the ground round it.
    if (tier.ground && env === 'ground' && Math.random() < tier.ground.chance) {
      const f = tier.ground;
      for (let i = 0; i < f.n; i++) {
        // `out`: a dying hull's spilt fuel burns beside it, not under its belly.
        const a = Math.random() * 6.283, d = rand(f.out ?? 0.3, 1) * f.spread * scale;
        const gx = x + Math.cos(a) * d, gz = z + Math.sin(a) * d;
        const gy = groundAt(gx, gz, ground);
        if (Number.isFinite(water) && gy < water + 0.1) continue;
        addSource({ x: gx, y: gy, z: gz, life: rand(f.life[0], f.life[1]), flames: f.size / 2, smoke: f.size / 3.2, ground: true });
      }
    }
    return { tier: tierName, env };
  }

  // Local mod (features/m2-flamethrower): the M2's stream (FLAME_JET).
  let jetBudget = FLAME_JET.perFrame;
  /** Most particles the fires start a frame, all of them together. */
  let fireBudget = 30;
  function jetLod(x, y, z) {
    const c = page.camera?.position;
    const d = c ? Math.hypot(c.x - x, c.y - y, c.z - z) : 0;
    return d > FLAME_JET.far ? 0 : d > FLAME_JET.thin ? 0.4 : 1;
  }
  /** Where a particle born at `p` with velocity `v` is `d` s later, by the
   *  shader's own drag and lift (no wind): for smoke started where it is. */
  function ahead(p, v, k, g, d) {
    const e = (1 - Math.exp(-k * d)) / k, ty = -g / k;
    return [p[0] + v[0] * e, p[1] + ty * d + (v[1] - ty) * e, p[2] + v[2] * e];
  }
  /** One slice of the stream at `(x, y, z)`, its round flying at `v`, `age`
   *  seconds off the nozzle. */
  function flameJet(x, y, z, vx, vy, vz, age) {
    if (!FLAME_JET.on || jetBudget <= 0 || !attach()) return;
    const lod = jetLod(x, y, z);
    if (!lod || Math.random() > lod) return;
    // The first metres: thin streaks along the flight, white-hot to orange,
    // that show its speed before it balls up.
    const st = FLAME_JET.streak;
    if (age < st.until) {
      const w = age / st.until;
      for (let i = 0; i < st.n; i++) {
        const j = st.spread * (0.3 + w);
        emit(MODE_GLOW, CELL_GLOW, x + rand(-0.05, 0.05), y + rand(-0.05, 0.05), z + rand(-0.05, 0.05),
          vx * rand(0.8, 0.95) + rand(-j, j), vy * rand(0.8, 0.95) + rand(-j, j), vz * rand(0.8, 0.95) + rand(-j, j),
          rand(st.life[0], st.life[1]), st.size[0] + (st.size[1] - st.size[0]) * w, st.size[1] * (1 + w), 1.5, 0,
          1, 0.85 - 0.35 * w, 0.55 - 0.4 * w, 1, st.glow, rand(st.stretch[0], st.stretch[1]));
      }
      jetBudget -= st.n;
      if (age < st.until * st.balls || FLAME_JET.only === 'streaks') return;
    }
    if (FLAME_JET.only === 'streaks') return;
    const b = FLAME_JET.ball;
    const open = Math.min(1, Math.max(0, age - st.until * st.balls) / FLAME_JET.open);
    const s0 = b.s0 + (b.s1 - b.s0) * open;
    const keep = rand(b.keep[0], b.keep[1]);
    const j = 0.5 + 2.4 * open;
    const v = [vx * keep + rand(-j, j), vy * keep + rand(-j, j) * 0.6 + 0.4, vz * keep + rand(-j, j)];
    const p = [x + rand(-0.1, 0.1) * s0, y + rand(-0.1, 0.1) * s0, z + rand(-0.1, 0.1) * s0];
    // Hotter close in, cooler and sootier as it opens. The body of the
    // stream is the procedural ball, which holds its heat; some slices are a
    // rendered fuel ball, for the roll and the soot it turns to.
    const heat = b.heat[0] + (b.heat[1] - b.heat[0]) * open;
    const life = rand(b.life[0], b.life[1]) * (0.75 + 0.5 * open);
    // Drawn out along their way while they are fast, rounder as the drag
    // slows them (the shader stretches by the speed on screen).
    const stretch = b.stretch[0] + (b.stretch[1] - b.stretch[0]) * open;
    if (BLAST_FX.flipbook && Math.random() < b.flip * open) {
      emit(MODE_FLIP, FLIP_SHEET[1], p[0], p[1], p[2], v[0], v[1], v[2],
        life * 1.3, s0 * 1.2, s0 * rand(b.grow[0], b.grow[1]) * 1.2, b.drag, -b.lift,
        b.flipHeat, 0.8, 0.5, 1, 0, stretch * 0.6, 0.15);
    } else {
      emit(MODE_FIREBALL, CELL_FIREBALL, p[0], p[1], p[2], v[0], v[1], v[2],
        life, s0, s0 * rand(b.grow[0], b.grow[1]), b.drag, -b.lift,
        heat, 1, 1, 1, 0, stretch, 0.15);
    }
    jetBudget--;
    // A white-hot heart in the young part of the stream.
    if (open < 0.35) {
      emit(MODE_GLOW, CELL_GLOW, p[0], p[1], p[2], v[0], v[1], v[2], 0.09, s0 * 0.5, s0 * 0.9, b.drag, 0,
        1, 0.7, 0.35, 0.8, 1.6, 0.6);
      jetBudget--;
    }
    // Black smoke, started where its fire will be when it has cooled.
    const sm = FLAME_JET.smoke;
    if (open > 0.15 && Math.random() < sm.chance * lod) {
      const d = sm.after * rand(0.8, 1.3);
      const q = ahead(p, v, b.drag, -b.lift, d);
      const sh = sm.shade * rand(0.8, 1.25);
      emit(MODE_SMOKE, CELL_SMOKE + ((Math.random() * 4) | 0), q[0], q[1], q[2],
        rand(-0.4, 0.4), sm.rise * rand(0.8, 1.4), rand(-0.4, 0.4),
        rand(sm.life[0], sm.life[1]), sm.s0 + s0 * 0.6, rand(sm.s1[0], sm.s1[1]), 0.5, -0.8,
        sh, sh * 0.95, sh * 0.9, 0.92, 0.5, 0, 1, d);
      jetBudget--;
    }
  }
  /** The fireball off the nozzle as a round leaves it: out fast, slowed hard. */
  function flameBurst(x, y, z, vx, vy, vz) {
    if (!FLAME_JET.on || jetBudget <= 0 || !attach() || !jetLod(x, y, z)) return;
    emit(MODE_FIREBALL, CELL_FIREBALL, x, y, z, vx * 0.7, vy * 0.7 + 0.5, vz * 0.7,
      rand(0.18, 0.26), 0.12, rand(0.6, 0.85), 7, -1, 1.3, 1, 1, 1, 0, 0, 0);
    emit(MODE_GLOW, CELL_GLOW, x, y, z, vx * 0.2, vy * 0.2, vz * 0.2, 0.05, 0.18, 0.4, 4, 0,
      1, 0.8, 0.5, 1, 2.2);
    jetBudget -= 2;
  }
  /** Local mod (flame-nozzle.js): at the M2's nozzle, along `d` (a unit
   *  vector), `n` sparks thrown out and falling, a pilot flame's lick if
   *  `pilot`, and `smoke` puffs of pale smoke. */
  function flameNozzle(x, y, z, dx, dy, dz, n = 0, pilot = false, smoke = 0) {
    // Not held to `jetBudget`: the stream spends it all, and these are a few.
    if (!FLAME_JET.on || !attach() || !jetLod(x, y, z)) return;
    for (let i = 0; i < n; i++) {
      const v = rand(2.5, 6);
      emit(MODE_GLOW, CELL_GLOW, x, y, z,
        dx * v + rand(-1.2, 1.2), dy * v + rand(-0.4, 1.4), dz * v + rand(-1.2, 1.2),
        rand(0.15, 0.45), rand(0.025, 0.04), 0.01, 1, 9.8, 1, 0.62, 0.25, 1, 3, 1.5);
    }
    if (pilot) {
      emit(MODE_FIREBALL, CELL_FIREBALL, x + dx * 0.03, y + dy * 0.03, z + dz * 0.03,
        dx * 0.8, dy * 0.8 + 0.3, dz * 0.8, rand(0.1, 0.18), 0.035, rand(0.07, 0.11), 3, -0.6,
        1, 1, 1, 1, 1.2);
    }
    for (let i = 0; i < smoke; i++) {
      const sh = FLAME_JET.nozzleSmoke * rand(0.92, 1.05);
      emit(MODE_SMOKE, CELL_SMOKE + ((Math.random() * 4) | 0), x + dx * 0.1, y + dy * 0.1, z + dz * 0.1,
        dx * rand(0.3, 0.8) + rand(-0.15, 0.15), dy * 0.5 + rand(0.25, 0.5), dz * rand(0.3, 0.8) + rand(-0.15, 0.15),
        rand(1.2, 2), 0.08, rand(0.45, 0.7), 0.8, -0.25, sh, sh, sh, 0.45, 0, 0, 1, i * 0.05);
    }
    jetBudget -= n + (pilot ? 1 : 0) + smoke;
  }
  /** Burning gel striking something: it splashes and balls up, then smokes. */
  function flameSplash(x, y, z) {
    if (!FLAME_JET.on || !attach() || !jetLod(x, y, z)) return;
    const sm = FLAME_JET.smoke;
    for (let i = 0; i < 2; i++) {
      const a = Math.random() * 6.283, o = rand(1, 2.5);
      emit(BLAST_FX.flipbook ? MODE_FLIP : MODE_FIREBALL, BLAST_FX.flipbook ? FLIP_SHEET[1] : CELL_FIREBALL,
        x, y + 0.3, z, Math.cos(a) * o, rand(1, 2.2), Math.sin(a) * o,
        rand(0.7, 1), rand(0.5, 0.8), rand(1.8, 2.6), 2.2, -1.6, 1, 1, 0.5, 1, 0, 0, 0.15, i * rand(0.02, 0.08));
    }
    const sh = sm.shade * rand(0.9, 1.2);
    emit(MODE_SMOKE, CELL_SMOKE + ((Math.random() * 4) | 0), x, y + 1, z,
      rand(-0.3, 0.3), sm.rise * rand(1, 1.5), rand(-0.3, 0.3),
      rand(sm.life[0], sm.life[1]), 1.2, rand(sm.s1[0], sm.s1[1]), 0.5, -0.8,
      sh, sh * 0.95, sh * 0.9, 0.9, 0.9, 0, 1, rand(0.25, 0.45));
    page.light?.('flame', [x, y + 0.8, z], 0.8);
  }

  function addSource(src) {
    if (sources.length >= BLAST_FX.maxSources) {
      // The oldest ground fire gives way; a wreck's fire is kept.
      const i = sources.findIndex(s => s.ground);
      if (i < 0) return null;
      sources.splice(i, 1);
    }
    Object.assign(src, { age: 0, carryF: Math.random(), carryS: Math.random(), carryE: 0, carryL: Math.random(), stopped: false, vol: 0, seed: Math.random() * 10 });
    sources.push(src);
    return src;
  }

  /**
   * A wreck burning: flames on it, a column of black smoke above, embers,
   * and its flicker on everything near. `node` is followed (a wreck slides,
   * falls and sinks); `burn` is the tier's (`life` s, `flames` and `smoke`
   * their scale). Returns a handle with `stop()`.
   */
  function burn(node, at, spec) {
    // A spec with no flames or smoke put NaN into the fire's light, and the
    // flash term turned every lit surface black (2026-12-04).
    if (!(spec?.flames > 0) || !(spec.smoke >= 0) || !attach()) return null;
    const x = at?.[0] ?? at?.x ?? 0, y = at?.[1] ?? at?.y ?? 0, z = at?.[2] ?? at?.z ?? 0;
    const src = addSource({ x, y, z, node, life: spec.life * rand(0.9, 1.15), flames: spec.flames, smoke: spec.smoke, ground: false, trail: spec.trail, trailSeconds: spec.trailSeconds, offsetY: spec.offsetY ?? 0.6 });
    if (!src) return null;
    return {
      /** The wreck is gone: its fuel burns on where it lay, lower, and dies. */
      stop() { orphan(src); },
      /** Out at once. */
      kill() { src.stopped = true; },
    };
  }

  function orphan(s) {
    if (!s.node) return;
    if (s.trail) { s.stopped = true; return; }
    // The fire sat on the hull's origin (0.6 to 1.4 m up on Berlin's tanks):
    // with the wreck gone it burned on in the air for up to 18 s (the owner,
    // 2026-12-04: "a bunch of flying flames. this can't be"). It drops to the
    // ground under it and burns down there in a few seconds.
    // It settles there over a moment and dies down over `BURN_AFTER`, at the
    // size it had: shrunk to a ground fire at once, it read as the fire
    // vanishing with the wreck (the owner, 2026-12-04).
    const y0 = s.y - (s.offsetY ?? 0);
    const g = page.groundHeight?.(s.x, s.z);
    s.dropTo = Number.isFinite(g) && g > y0 - 3 && g < y0 + 0.3 ? g : y0 - 0.7;
    s.y = y0;
    s.offsetY = 0;
    s.node = null;
    s.fadeAt = s.age;
    s.kFade = s.k ?? 1;
    s.life = Math.min(s.life, s.age + BURN_AFTER);
  }

  /** How hard a fire burns, 0..1: full for the first half of its life, then
   *  dying down; a wreck's fire left on the ground fades out from what it was. */
  function strength(s) {
    if (s.fadeAt != null) return s.kFade * Math.max(0, 1 - (s.age - s.fadeAt) / BURN_AFTER);
    const left = 1 - s.age / s.life;
    return Math.min(1, left * 2.2) * Math.min(1, s.age * 3 + 0.3);
  }

  /**
   * Whether a man whose feet are at (x, y, z) stands in a fire's flames: within
   * 0.8 of its flame's radius of its middle, his 1.7 m inside its height, while
   * it burns at a fifth or more. The same sizes the volume is drawn at
   * (`stepSources`), wherever the camera is. map.html `fireContacts` bills it.
   */
  function burningAt(x, y, z) {
    for (const s of sources) {
      if (s.stopped || s.age >= s.life) continue;
      const k = strength(s);
      if (k < 0.2) continue;
      const fl = s.flames;
      const r = (s.ground ? 0.9 : 1.3) * fl * 0.8;
      const dx = x - s.x, dz = z - s.z;
      if (dx * dx + dz * dz > r * r) continue;
      const base = s.y;
      const h = fl * (s.ground ? 2 : 3) * (0.55 + 0.45 * k);
      // The fire itself (truthy): map.html's burning asks whether it is gel.
      if (y < base + h && y + 1.7 > base - 0.3) return s;
    }
    return null;
  }

  /** The fires whose flames are volumes now: the nearest few, in range. */
  function pickFlames() {
    const cfg = BLAST_FX.flames;
    const cam = page.camera?.position;
    const chosen = new Set();
    if (!cfg.on || !cam || !flames) return chosen;
    const near2 = [];
    for (const s of sources) {
      const d = Math.hypot(cam.x - s.x, cam.y - s.y, cam.z - s.z);
      if (d < cfg.range) near2.push([d, s]);
    }
    near2.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < Math.min(cfg.max, near2.length); i++) chosen.add(near2[i][1]);
    return chosen;
  }

  // Space emissions by metres so a fast wreck leaves an unbroken ribbon
  // even at 20 fps. Reuse the shared GPU ring. Bound work after a hitch.
  function trailSegment(s, dx, dy, dz) {
    const distance = Math.hypot(dx, dy, dz);
    if (distance > 50 || !near(s.x, s.y, s.z)) { s.spacing = 0; return; }
    const drift = (s.trail ? 12 : 3) / Math.max(distance, 0.01);
    let back = distance - (s.spacing ?? 0);
    for (; back >= 0 && back <= distance; back -= 1.8) {
      const t = distance ? back / distance : 0;
      const x = s.x - t * dx, y = s.y - t * dy, z = s.z - t * dz;
      const shade = rand(0.055, 0.13);
      emit(MODE_SMOKE, CELL_SMOKE + ((Math.random() * 4) | 0), x, y, z,
        rand(-0.7, 0.7), rand(1, 2.6), rand(-0.7, 0.7), rand(5, 8), rand(3, 4.5), rand(8, 13),
        0.42, -0.45, shade, shade * 0.96, shade * 0.94, 0.92, 0.25, 0, 1, 0.12);
      // A short rolling bed of fuel behind the wreck as it skids.
      if (!s.trail) {
        emit(MODE_FLIP, FLIP_SHEET[1], x, y + 0.6, z, dx * drift, 1.8, dz * drift,
          rand(1.4, 2.2), rand(5, 8), rand(8, 12), 2, -1, 1.2, 0.8, 0.7, 1);
        continue;
      }
      emit(MODE_FIREBALL, CELL_FIREBALL, x, y, z, dx * drift, 1 + dy * drift, dz * drift, rand(0.26, 0.48),
        rand(4, 5.5), rand(5, 7), 3, -1, 1.5, 0.45, 1, 1, 0, 1.3);
      emit(MODE_GLOW, CELL_GLOW, x, y, z, dx * drift, dy * drift, dz * drift, 0.24, 4.2, 5, 3, 0,
        1, 0.4, 0.12, 0.8, 1.65, 2.2);
    }
    s.spacing = -back;
  }

  function stepSources(dt) {
    const water = page.waterLevel?.();
    const chosen = pickFlames();
    flameList = [];
    for (let i = sources.length - 1; i >= 0; i--) {
      const s = sources[i];
      s.age += dt;
      if (s.stopped || s.age >= s.life) { sources.splice(i, 1); continue; }
      const px = s.x, py = s.y, pz = s.z;
      if (s.node) {
        if (!s.node.parent) orphan(s);
        else {
          s.node.getWorldPosition(_v);
          s.x = _v.x; s.y = _v.y + (s.offsetY ?? 0); s.z = _v.z;
        }
      }
      if (s.dropTo != null) s.y += (s.dropTo - s.y) * Math.min(1, dt * 3);
      // Out under water: a sinking wreck stops burning.
      if (Number.isFinite(water) && s.y < water - 0.3) { sources.splice(i, 1); continue; }
      if (s.trail || (s.age < s.trailSeconds && s.node?.userData.fallingWreck)) {
        trailSegment(s, s.x - px, s.y - py, s.z - pz);
        if (s.trail) continue;
      }
      if (!near(s.x, s.y, s.z, 450)) continue;
      const k = s.k = strength(s);
      const fl = s.flames, sm = s.smoke;
      // Near, the flames are a volume (blast-flame.js), faded in over half
      // a second as the fire becomes one of the nearest, out as it stops
      // being one; the tongues fade the other way.
      s.vol = Math.max(0, Math.min(1, s.vol + (chosen.has(s) ? dt : -dt) * 2.2));
      if (s.vol > 0.01) {
        flameList.push({
          // From 0.6 m over the wreck's origin (`offsetY`), inside the hull:
          // lower, its foot licked out under a half-track's belly.
          owner: s, x: s.x, y: s.y, z: s.z,
          // Smaller than the hull's whole footprint: the blast is the show, a
          // wreck's fire is what is left (the owner, 2026-12-04: "too big").
          r: (s.ground ? 0.9 : 1.3) * fl, h: fl * (s.ground ? 2 : 3) * (0.55 + 0.45 * k),
          k: k * s.vol, seed: s.seed,
        });
      }
      // Local mod (the owner, 2026-12-10: the first tongues were "ghost
      // flames"): a fire is many overlapping procedural tongues (the shader's
      // MODE_FLAME) over a white-hot glow, the middle taller than the rim.
      // Thinned with distance and held to a per-frame budget (`fireBudget`).
      // Full rate within 30 m, thinning to a tenth by 150 m (the pool is 8192
      // particles and the smoke columns hold theirs for ten seconds).
      const cam = page.camera?.position;
      const dist = cam ? Math.hypot(cam.x - s.x, cam.y - s.y, cam.z - s.z) : 0;
      const lod = dist > 300 ? 0 : dist > 150 ? 0.1 : dist > 60 ? 0.3 : dist > 30 ? 0.6 : 1;
      if (lod > 0 && !BLAST_FX.flames.on) {
        // Half the rate of tongues living twice as long: the same bed of
        // flame at half the speed (the owner, 2026-12-14: far too fast).
        s.carryF += dt * (s.ground ? 5 : 8) * fl * k * lod;
        while (s.carryF >= 1) {
          s.carryF -= 1;
          if (fireBudget <= 0) { s.carryF = 0; break; }
          fireBudget--;
          // Many overlapping tongues of every size, standing across the
          // fire's foot: the middle taller than the rim, so the mass tapers.
          const R = (s.ground ? 0.8 : 1.3) * fl;
          const a = Math.random() * 6.283, d = Math.pow(Math.random(), 0.8) * R;
          const mid = 1 - d / Math.max(R, 1e-3);
          // Bigger than the noise tongues were: the rendered flame fills about
          // 60 % of its card's width (the owner, 2026-12-17: too thin).
          const h = rand(0.9, 1.5) * Math.sqrt(fl) * (s.ground ? 2.9 : 4.4) * (0.5 + 0.5 * k) * (0.6 + 0.5 * mid);
          emit(MODE_FLAME, CELL_FLAME, s.x + Math.cos(a) * d, s.y - 0.05, s.z + Math.sin(a) * d,
            0, 0, 0, rand(1.6, 3.2), h, h, 1.5, 0,
            1, 1, 1, 0.95, 0, 0, 0.3);
        }
        // A white-hot heart at the foot.
        s.carryG = (s.carryG ?? 0) + dt * (s.ground ? 6 : 9) * fl * k * lod;
        while (s.carryG >= 1) {
          s.carryG -= 1;
          if (fireBudget <= 0) { s.carryG = 0; break; }
          fireBudget--;
          const a = Math.random() * 6.283, d = Math.random() * 0.35 * fl;
          emit(MODE_GLOW, CELL_GLOW, s.x + Math.cos(a) * d, s.y + 0.25 * fl, s.z + Math.sin(a) * d,
            0, rand(0.3, 0.7), 0, rand(0.24, 0.44), 0.55 * fl, 0.85 * fl, 2, 0,
            1, 0.62, 0.25, 0.7, 1.4, 0, 0.3);
        }
      }
      // Black smoke, thick and rising, leaning on the wind.
      // Fuel burns black and thick (the owner, 2026-12-17): more puffs, darker, denser.
      s.carryS += dt * (s.ground ? 2.8 : 4.5) * sm * (0.4 + 0.6 * k);
      while (s.carryS >= 1) {
        s.carryS -= 1;
        const sh = (s.ground ? 0.12 : 0.09) * rand(0.8, 1.25);
        const r = (s.ground ? 0.4 : 1) * fl;
        const a = Math.random() * 6.283;
        emit(MODE_SMOKE, CELL_SMOKE + ((Math.random() * 4) | 0), s.x + Math.cos(a) * r * Math.random(), s.y + fl * (s.ground ? 0.6 : 1.4), s.z + Math.sin(a) * r * Math.random(),
          rand(-0.3, 0.3), rand(2, 3.4) * (0.6 + 0.4 * sm), rand(-0.3, 0.3),
          rand(7, 12) * (s.ground ? 0.6 : 1), 1.2 * sm, rand(6, 10) * sm * (s.ground ? 0.5 : 1), 0.35, -0.6,
          sh, sh * 0.96, sh * 0.92, s.ground ? 0.92 : 0.95, 0.25, 0, 1);
      }
      // Embers, now and then.
      s.carryE += dt * (s.ground ? 1.5 : 5) * fl * k;
      while (s.carryE >= 1) {
        s.carryE -= 1;
        emit(MODE_GLOW, CELL_GLOW, s.x + rand(-1, 1) * fl, s.y + fl, s.z + rand(-1, 1) * fl,
          rand(-1, 1), rand(2, 5), rand(-1, 1), rand(1.2, 2.4), 0.12, 0.05, 0.8, -0.5,
          1, 0.5, 0.15, 1, 3, 0.8, 1);
      }
      // Its flicker on what is round it, a few times a second (combat-light.js).
      // Local mod (features/m2-flamethrower): the gel's small fires too.
      if (!s.ground || fl > 0.9 || s.gel) {
        s.carryL += dt * 7;
        if (s.carryL >= 1) {
          s.carryL = 0;
          page.light?.('fire', [s.x, s.y + fl, s.z], (s.ground ? 0.5 : 1) * fl * k * rand(0.75, 1.1));
        }
      }
    }
  }

  function upload() {
    if (!geo || dirtyHi < 0) return;
    for (const name of Object.keys(arrays)) {
      const attr = geo.attributes[name];
      attr.clearUpdateRanges();
      attr.addUpdateRange(dirtyLo * 4, (dirtyHi - dirtyLo + 1) * 4);
      attr.needsUpdate = true;
    }
    geo.instanceCount = high;
    dirtyLo = Infinity; dirtyHi = -1;
  }

  /** The ground moved under (x, z) (craters.js dug it): the fires burning on it
   *  within `r` m sit down on it again, not in the air where it was. */
  function settle(x, z, r) {
    for (const s of sources) {
      if (!s.ground || s.node || Math.hypot(s.x - x, s.z - z) > r) continue;
      const g = page.groundHeight?.(s.x, s.z);
      if (Number.isFinite(g)) s.y = g;
    }
  }

  return {
    settle,
    blast,
    burn,
    burningAt,
    flameJet,
    flameBurst,
    flameSplash,
    flameNozzle,
    /** The meshes built now, for the warm-up to compile. */
    /** A flame or fireball volume is drawn this frame: it wants the world's
     *  depth (map.html `drawLateFx`, post-fx.js `lateDepth`). */
    wantsDepth() {
      return (volume?.stats().volumes ?? 0) > 0 || (flames?.stats().flames ?? 0) > 0;
    },
    /** The world's depth for the volumes' rays this draw (null: none). */
    setDepth(texture, camera) {
      const u = blastDepthUniforms();
      u.uDepth.value = texture;
      u.uDepthOn.value = texture && camera ? 1 : 0;
      if (texture && camera) {
        u.uDepthTexel.value.set(1 / texture.image.width, 1 / texture.image.height);
        u.uCamNF.value.set(camera.near, camera.far);
      }
    },
    prewarm() { return attach() ? [smokeMesh, fireMesh, ...(volume?.prewarm() ?? []), ...(flames?.prewarm() ?? [])] : []; },
    /** A ground fire at `at` of `size` (m) for `seconds`; `extra` rides on
     *  the fire (the M2's gel: `{ gel: true, attacker }`, burning.js). */
    groundFire(at, size = 1.5, seconds = 12, extra = null) {
      if (!attach()) return null;
      return addSource({ x: at[0], y: at[1], z: at[2], life: seconds, flames: size / 2, smoke: size / 3.2, ground: true, ...extra });
    },
    /** Local mod (features/m2-flamethrower): the stream's warm light on what
     *  is round it, at a point along it (flame-stream.js). */
    glow(x, y, z, k = 1) { page.light?.('flame', [x, y, z], k); },
    tick(dt) {
      if (!geo || !BLAST_FX.on) {
        if (smokeMesh) smokeMesh.visible = fireMesh.visible = BLAST_FX.on;
        return;
      }
      smokeMesh.visible = fireMesh.visible = true;
      jetBudget = FLAME_JET.perFrame;
      fireBudget = 30;
      const scaled = dt * (page.timeScale?.() ?? 1);
      time += scaled;
      if (sources.length && scaled > 0) stepSources(scaled);
      else if (!sources.length) flameList = [];
      flames?.sync(flameList);
      upload();
      volume?.tick(time);
      const u = smokeMesh.material.uniforms;
      u.uTime.value = time;
      u.uGlow.value = 0.35 + 0.65 * Math.min(1, FLASH.dim / 1);
      const wind = page.wind?.();
      if (wind) u.uWind.value.set(wind.x ?? 0, 0, wind.z ?? 0);
      const fog = page.scene?.fog;
      if (fog?.isFog) { u.uFogColor.value.copy(fog.color); u.uFog.value.set(fog.near, fog.far); }
      else u.uFog.value.set(0, 0);
      if (fog?.color) {
        // Lit as battle-smoke.js lights its clouds: the haze's tone, darker.
        _c.copy(fog.color).multiplyScalar(0.62);
        _c.r *= LIGHT_RATIO.r; _c.g *= LIGHT_RATIO.g; _c.b *= LIGHT_RATIO.b;
        u.uLight.value.lerp(_c, 0.05);
      }
    },
    /** Remove every fire and particle (a level change). */
    clear() {
      volume?.clear();
      flames?.clear();
      flameList = [];
      sources.length = 0;
      head = 0; high = 0; wrapped = false;
      arrays.aB.fill(0);
      dirtyLo = 0; dirtyHi = N - 1;
    },
    stats() { return { spawned, shrapnel, shrapnelHits, sources: sources.length, aloft: sources.filter(s => s.ground && s.y - (page.groundHeight?.(s.x, s.z) ?? s.y) > 0.3).length, slots: high, head, wrapped, time: +time.toFixed(2), ...(volume?.stats() ?? {}), ...(flames?.stats() ?? {}) }; },
    get sourceCount() { return sources.length; },
    /** The fires burning, for the heat shimmer (heat-warp-tsl.js): `out` refilled with { x, y, z, size, k }. */
    heat(out = []) {
      out.length = 0;
      for (const s of sources) if (!s.stopped) out.push({ x: s.x, y: s.y + (s.ground ? 0 : 0.5), z: s.z, size: s.flames * (s.ground ? 0.8 : 1.2), k: strength(s) });
      return out;
    },
  };
}
