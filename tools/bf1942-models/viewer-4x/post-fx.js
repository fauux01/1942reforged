// The lighting passes (local mod, INVENTION, the whole module): what the
// retail renderer never drew, on top of the level's own baked light.
//
//   * The frame is drawn into a half-float target (`begin`), the first-person
//     arms with it, then `end` composites it to the screen: the bloom (only
//     what is brighter than `bloomThreshold`: the sky's glow, fire, the
//     muzzle flashes and blasts that add up past 1 in the half-float buffer),
//     a filmic tone map (three's Neutral by default; AgX and ACES too), and a
//     grade in display space (exposure, saturation, contrast, warmth, lift,
//     gain, a vignette).
//   * Height fog (`installHeightFog`, a patch of three's fog chunks, so every
//     built-in material with fog takes it: terrain, statics, soldiers,
//     hulls): the level's own distance fog, plus a fog that thickens toward
//     the ground (`density` at `base` m, falling off over `falloff` m) with a
//     slow drifting smoke in it (`smoke`). The sky and the water keep their
//     own fog (their uniforms do not carry it; their term is 0).
//   * A preset a level (`gradeFor`): Berlin cold and smoky, the desert warm
//     and hazy, the rest a neutral filmic look.
//
// Sized for 64 bots: the bloom runs at half resolution and below (four
// levels down, three up, dual-filter taps), the composite is one pass. `?fx=0`
// turns all of it off (the page draws as before), `?fx=nobloom`, `?fx=nofog`
// drop one part, `?tonemap=agx|aces|neutral|none` picks the curve.

import * as THREE from './vendor/three.module.js';
import { GFX, lightLevel, VOLUME } from './gfx-lab.js';
import { flashSlots, FLASH } from './combat-light.js';
import { COLOR_DEFAULTS, COLOR_GLSL, createColorGrade } from './color-grade.js';
import { UNDERWATER } from './underwater.js';

// --------------------------------------------------------------------------
// Height fog: three's fog chunks, patched at import (before any program
// links). Its uniforms ride on every built-in shader's uniform table as plain
// objects, which `UniformsUtils.clone` shares rather than copies, so one write
// a frame reaches every material.
// --------------------------------------------------------------------------

/** `a`: density (per metre at the base), base height (m), falloff (m), time
 *  (s). `b`: smoke amount (0..1), smoke scale (per metre), the most the
 *  height fog may cover (0..1), on (1) or off (0). */
export const HEIGHT_FOG = { a: { x: 0, y: 0, z: 8, w: 0 }, b: { x: 0, y: 0.05, z: 0.85, w: 0 },
  // Local mod: `c.x` the most the level's distance fog covers (gfx-lab.js
  // `GFX.fog.amount`, 1 as the level has it).
  c: { x: 1, y: 1, z: 0, w: 0 } };

/** Local mod (2026-11-21): the ground fog (`GFX.ground`) for what is drawn
 *  after the screen-space fog is laid on the world: the late effects (smoke,
 *  fire, flashes, plumes), which write no depth. Laid over them from the
 *  world's depth, a plume 80 m off took the fog of the ground 400 m behind it
 *  and vanished (the owner, 2026-11-21: "it cuts up the smoke effects").
 *  Drawn after the fog instead, each takes the fog between the eye and
 *  itself, in the fog chunk below: the same layer and integral as `GFX_VOL`,
 *  no billows, swallowed by the distance fog as that pass is. `a`: density,
 *  bottom, top (world y), soft edge; `b`: reach (m), on (1 only while the
 *  late effects draw); `light` the fog's colour (linear). A material whose
 *  blending adds light defines `GF_ADDITIVE` (dimmed, no fog light added),
 *  a premultiplied one `GF_PREMULT` (map.html `drawLateFx`). */
/** Local mod (2026-11-29): the camera's motion blur (OPTIONS > VIDEO > MOTION
 *  BLUR; the owner: "Add motion blur option in settings in main menu,
 *  including to your camera when you move for cinematic gaming"). Each pixel's
 *  world point is rebuilt from the depth and seen by last frame's camera; the
 *  frame is smeared along the way that point moved on the screen. The world
 *  only: the first-person weapon and the cockpit glass draw after it, and
 *  anything nearer than `near[0]` m (a cockpit, the hull being followed) is
 *  left sharp, fading in to full by `near[1]`. `level` 0 off, 1 low, 2 high
 *  (video-apply.js sets it); `shutter` the share of a frame's motion each
 *  level smears, `maxLen` the longest smear (a share of the screen). A cut (a
 *  respawn, a seat change, a teleport) leaves one frame unblurred. Needs the
 *  lighting chain's depth (ENHANCED GRAPHICS). `?motionblur=0|1|2` overrides
 *  the setting. */
export const MOTION_BLUR = {
  level: 0,
  shutter: { 1: 0.5, 2: 1.0 },
  maxLen: { 1: 0.03, 2: 0.06 },
  near: [8, 25],
  /** On foot nothing moves with the eye but the weapon, which draws after. */
  nearOnFoot: [0.6, 2],
  samples: 10,
  /** A camera move past these in one frame is a cut, not motion (m, rad). */
  cutMove: 12, cutTurn: 1.2,
  // `?motionblur=0|1|2` over the setting. On a local host (localhost, this
  // machine, the LAN) it is off whatever the setting says: the owner,
  // 2026-12-03, "please turn off motion blur on localhost from now on".
  override: (() => {
    try {
      const v = new URLSearchParams(location.search).get('motionblur');
      if (v !== null) return Math.max(0, Math.min(2, Number(v) | 0));
      const local = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$|\.local(host)?$/i;
      return local.test(location.hostname) ? 0 : null;
    } catch { return null; }
  })(),
};

const MOTION_BLUR_FRAG = `
  uniform sampler2D tScene;
  uniform sampler2D tDepth;
  uniform mat4 invViewProj;
  uniform mat4 prevViewProj;
  uniform vec4 cam;          // near, far, shutter, max length
  uniform vec2 nearFade;     // sharp below x m, full blur past y m
  varying vec2 vUv;
  void main() {
    float d = texture2D( tDepth, vUv ).x;
    vec4 world = invViewProj * vec4( vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0 );
    world /= world.w;
    vec4 prev = prevViewProj * world;
    vec2 prevUv = prev.xy / max( prev.w, 1e-5 ) * 0.5 + 0.5;
    vec2 vel = ( vUv - prevUv ) * cam.z;
    float len = length( vel );
    if ( len > cam.w ) vel *= cam.w / len;
    // Its distance: what moves with the eye (a cockpit, a followed hull) stays sharp.
    float viewZ = ( cam.x * cam.y ) / ( ( cam.y - cam.x ) * d - cam.y );
    vel *= smoothstep( nearFade.x, nearFade.y, -viewZ );
    if ( prev.w <= 0.0 ) vel = vec2( 0.0 );
    vec4 sum = vec4( 0.0 );
    for ( int i = 0; i < SAMPLES; i++ ) {
      float t = float( i ) / float( SAMPLES - 1 ) - 0.5;
      sum += texture2D( tScene, vUv - vel * t );
    }
    gl_FragColor = sum / float( SAMPLES );
  }`;

export const GROUND_FOG_FX = { a: { x: 0, y: 0, z: 0, w: 1 }, b: { x: 0, y: 0, z: 0, w: 0 },
  light: { x: 1, y: 1, z: 1 } };

let fogInstalled = false;
export function installHeightFog() {
  if (fogInstalled) return;
  fogInstalled = true;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = `#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorldPos;
#endif`;
  C.fog_vertex = `#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  // The world position from the view one (any instancing or skinning already
  // in mvPosition): the camera plus the view's inverse rotation of it.
  vFogWorldPos = cameraPosition + transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorldPos;
  uniform vec4 heightFogA;
  uniform vec4 heightFogB;
  uniform vec4 heightFogC;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  uniform vec4 groundFogA;
  uniform vec4 groundFogB;
  uniform vec3 groundFogL;
  // The ground fog's profile by height and its integral (post-fx.js GFX_VOL
  // \`gfRho\`, \`gfF\`).
  float gfxGroundRho( float h ) {
    float s = max( groundFogA.w, 0.01 );
    float b = groundFogA.y, t = max( groundFogA.z, groundFogA.y );
    if ( h < b ) return clamp( 1.0 - ( b - h ) / s, 0.0, 1.0 );
    if ( h > t ) return clamp( 1.0 - ( h - t ) / s, 0.0, 1.0 );
    return 1.0;
  }
  float gfxGroundF( float h ) {
    float s = max( groundFogA.w, 0.01 );
    float b = groundFogA.y, t = max( groundFogA.z, groundFogA.y );
    float lo = b - s, hi = t + s;
    if ( h <= lo ) return 0.0;
    if ( h <= b ) { float x = h - lo; return x * x / ( 2.0 * s ); }
    if ( h <= t ) return 0.5 * s + ( h - b );
    if ( h <= hi ) { float x = h - t; return 0.5 * s + ( t - b ) + x - x * x / ( 2.0 * s ); }
    return s + ( t - b );
  }
  float hfHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
  float hfNoise( vec2 p ) {
    vec2 i = floor( p ), f = fract( p );
    vec2 u = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( hfHash( i ), hfHash( i + vec2( 1.0, 0.0 ) ), u.x ),
                mix( hfHash( i + vec2( 0.0, 1.0 ) ), hfHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y );
  }
#endif`;
  C.fog_fragment = `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  // Only where the uniform is set (its y is 1): the sky's and the water's own
  // shaders carry none, and an unset one would read 0 and clear their fog.
  if ( heightFogC.y > 0.5 ) fogFactor *= heightFogC.x;
  if ( heightFogB.w > 0.5 ) {
    // The height fog's optical depth along the ray: density * exp(-h / k)
    // integrated from the eye's height to the point's, times the length.
    float k = max( heightFogA.z, 0.5 );
    float h0 = max( cameraPosition.y - heightFogA.y, - 2.0 * k );
    float h1 = max( vFogWorldPos.y - heightFogA.y, - 2.0 * k );
    float dist = length( vFogWorldPos - cameraPosition );
    float dh = h1 - h0;
    float avg = abs( dh ) > 0.05 ? k * ( exp( - h0 / k ) - exp( - h1 / k ) ) / dh : exp( - h0 / k );
    // A slow smoke drifting through it, thicker in patches.
    vec2 sp = vFogWorldPos.xz * heightFogB.y + vec2( heightFogA.w * 0.021, heightFogA.w * 0.013 );
    float n = hfNoise( sp ) * 0.6 + hfNoise( sp * 2.7 + 3.1 ) * 0.4;
    float od = heightFogA.x * dist * avg * ( 1.0 + heightFogB.x * ( n * 2.0 - 1.0 ) );
    float hf = min( 1.0 - exp( - max( od, 0.0 ) ), heightFogB.z );
    fogFactor = 1.0 - ( 1.0 - fogFactor ) * ( 1.0 - hf );
  }
  // Local mod: the ground fog between the eye and this point, for the late
  // effects only (GROUND_FOG_FX); the world takes it in the screen pass.
  if ( groundFogB.y > 0.5 && groundFogA.x > 0.0 ) {
    vec3 gd = vFogWorldPos - cameraPosition;
    float gL = length( gd );
    float gdy = gL > 1e-3 ? gd.y / gL : 0.0;
    float gh0 = cameraPosition.y;
    float gs = max( groundFogA.w, 0.01 );
    float glo = groundFogA.y - gs, ghi = max( groundFogA.z, groundFogA.y ) + gs;
    float gsa = 0.0, gsb = gL;
    if ( abs( gdy ) > 1e-5 ) {
      float ta = ( glo - gh0 ) / gdy, tb = ( ghi - gh0 ) / gdy;
      gsa = clamp( min( ta, tb ), 0.0, gL );
      gsb = clamp( max( ta, tb ), 0.0, gL );
    } else if ( gh0 < glo || gh0 > ghi ) {
      gsb = 0.0;
    }
    gsb = min( gsb, gsa + groundFogB.x );
    if ( gsb > gsa ) {
      float gI = abs( gdy ) * ( gsb - gsa ) < 0.01 ? gfxGroundRho( gh0 + gdy * gsa ) * ( gsb - gsa )
        : ( gfxGroundF( gh0 + gdy * gsb ) - gfxGroundF( gh0 + gdy * gsa ) ) / gdy;
      // Swallowed where the distance fog has already taken the view.
      #ifndef FOG_EXP2
        float gDepth = vFogDepth * mix( gsa, gsb, 0.35 ) / max( gL, 1e-3 );
        float gAmount = heightFogC.y > 0.5 ? heightFogC.x : 1.0;
        gI *= 1.0 - smoothstep( fogNear, fogFar, gDepth ) * gAmount;
      #endif
      float gT = exp( - groundFogA.x * max( gI, 0.0 ) );
      #if defined( GF_ADDITIVE )
        gl_FragColor.rgb *= gT;
      #elif defined( GF_PREMULT )
        gl_FragColor.rgb = gl_FragColor.rgb * gT + groundFogL * ( 1.0 - gT ) * gl_FragColor.a;
      #else
        gl_FragColor.rgb = mix( groundFogL, gl_FragColor.rgb, gT );
      #endif
    }
  }
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`;
  for (const lib of Object.values(THREE.ShaderLib)) {
    if (!lib?.uniforms || !('fogColor' in lib.uniforms)) continue;
    lib.uniforms.heightFogA = { value: HEIGHT_FOG.a };
    lib.uniforms.heightFogB = { value: HEIGHT_FOG.b };
    lib.uniforms.heightFogC = { value: HEIGHT_FOG.c };
    lib.uniforms.groundFogA = { value: GROUND_FOG_FX.a };
    lib.uniforms.groundFogB = { value: GROUND_FOG_FX.b };
    lib.uniforms.groundFogL = { value: GROUND_FOG_FX.light };
  }
}

// --------------------------------------------------------------------------
// Grades
// --------------------------------------------------------------------------

/** A look: the post chain's numbers and the height fog's. */
export const GRADES = {
  neutral: {
    exposure: 1.1, saturation: 1.04, contrast: 1.04, warmth: 0.0, lift: [0.0, 0.0, 0.0], gain: [1, 1, 1], vignette: 0.2,
    bloom: 0.55, bloomThreshold: 0.82, bloomRadius: 0.8,
    fog: { density: 0.0, falloff: 8, smoke: 0.0, scale: 0.05, max: 0.6 },
  },
  /** Berlin: cold, grey-blue, smoke lying in the streets. */
  urban: {
    exposure: 1.14, saturation: 0.92, contrast: 1.05, warmth: -0.04, lift: [0.004, 0.006, 0.012], gain: [0.98, 1.0, 1.04], vignette: 0.22,
    bloom: 0.6, bloomThreshold: 0.8, bloomRadius: 0.85,
    fog: { density: 0.01, falloff: 7, smoke: 0.7, scale: 0.045, max: 0.45 },
  },
  /** The desert: warm, bright, a heat haze over the ground. */
  desert: {
    exposure: 1.12, saturation: 1.02, contrast: 1.04, warmth: 0.06, lift: [0.01, 0.006, 0.0], gain: [1.03, 1.0, 0.95], vignette: 0.2,
    bloom: 0.7, bloomThreshold: 0.78, bloomRadius: 0.9,
    fog: { density: 0.004, falloff: 12, smoke: 0.35, scale: 0.02, max: 0.4 },
  },
  /** Local mod: the Pacific, a hard tropical sun (the owner: Wake "feels a bit
   *  dark"). Its levels declare a weaker sun than the rest, and the terrain is
   *  lit by its baked shade alone, so the grade brings the ground and the
   *  hulls up and the sky's highlights stay under the bloom's threshold. */
  tropical: {
    exposure: 1.27, saturation: 1.08, contrast: 1.02, warmth: 0.03, lift: [0.01, 0.009, 0.006], gain: [1.01, 1.0, 0.98], vignette: 0.16,
    bloom: 0.45, bloomThreshold: 0.9, bloomRadius: 0.8,
    fog: { density: 0.0, falloff: 9, smoke: 0.0, scale: 0.035, max: 0.45 },
  },
  /** Grass and forest: green, soft, a morning mist in the low ground. */
  temperate: {
    exposure: 1.1, saturation: 1.06, contrast: 1.04, warmth: 0.02, lift: [0.0, 0.004, 0.006], gain: [1, 1.01, 1], vignette: 0.2,
    bloom: 0.55, bloomThreshold: 0.82, bloomRadius: 0.8,
    fog: { density: 0.006, falloff: 9, smoke: 0.5, scale: 0.035, max: 0.45 },
  },
  /** Snow: cold and bright. */
  winter: {
    exposure: 1.06, saturation: 0.92, contrast: 1.03, warmth: -0.06, lift: [0.006, 0.008, 0.014], gain: [0.98, 1.0, 1.05], vignette: 0.2,
    bloom: 0.5, bloomThreshold: 0.86, bloomRadius: 0.8,
    fog: { density: 0.006, falloff: 10, smoke: 0.4, scale: 0.03, max: 0.45 },
  },
};

const DESERT = /alamein|tobruk|gazala|kursk_desert|el_|battleaxe|aberdeen|desert|sahara|libya|africa|crusader|kasserine/i;
const URBAN = /berlin|stalingrad|kharkov|aachen|caen|cholm|city|town|market|villers|remagen|monte|anzio/i;
const WINTER = /bulge|ardennes|winter|snow|kharkov_winter|lake|finland|norway/i;
const TEMPERATE = /bocage|omaha|normandy|kursk|market|coral|wake|midway|guadal|iwo|philippines|sicily|salerno|liberation|tunis|husky|hellendoorn|essen/i;

/** Local mod: the burning-city dressing (roof fires, ash and embers, the fog
 *  lying in the streets) is Berlin's own. The owner: "it's only for Berlin".
 *  Every other level keeps its colour grade and its retail distance haze. */
export const isBerlin = (levelName = '') => /berlin/i.test(String(levelName));

/** The look a level gets from its name. */
export function gradeFor(levelName = '') {
  const n = String(levelName).toLowerCase();
  if (/wake|midway|coral|guadal|iwo|philippines|truk|pacific/.test(n)) return 'tropical';
  if (WINTER.test(n)) return 'winter';
  if (URBAN.test(n)) return 'urban';
  if (DESERT.test(n)) return 'desert';
  if (TEMPERATE.test(n)) return 'temperate';
  return 'neutral';
}

// --------------------------------------------------------------------------
// The post chain
// --------------------------------------------------------------------------

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

// A NaN or infinite value out of a small buffer (the fog's, the occlusion's,
// the bloom's), made harmless on every backend. Read whole-screen, one bad
// texel is a blocky patch, and the composite's last clamp turns it black:
// a Windows tester on Firefox, 2026-12-08, black blobs over Bocage's fog.
// `isnan` is what a GL driver honours; Direct3D's compiler (ANGLE) can drop
// it as always false, but its max() takes the operand that is not NaN, so
// the max() below clears it there. `bfClean`: NaN 0, Inf `hi` or 0.
// `bfCleanFactor`: a 0..1 multiplier, NaN 1 (nothing taken away).
const CLEAN_GLSL = `
  vec4 bfClean( vec4 v, float hi ) {
    if ( any( isnan( v ) ) || any( isinf( v ) ) ) v = vec4( 0.0 );
    return min( max( v, vec4( 0.0 ) ), vec4( hi ) );
  }
  vec3 bfCleanFactor( vec3 v ) {
    if ( any( isnan( v ) ) || any( isinf( v ) ) ) v = vec3( 1.0 );
    return vec3( 1.0 ) - min( max( vec3( 1.0 ) - v, vec3( 0.0 ) ), vec3( 1.0 ) );
  }`;

const BRIGHT = `
  uniform sampler2D tSrc; uniform float threshold; uniform float knee; varying vec2 vUv;
  void main() {
    vec3 c = texture2D( tSrc, vUv ).rgb;
    // Local mod: whatever drew it, a NaN or infinite pixel must not reach the
    // blur chain, which spreads it into a screen-sized dot.
    if ( any( isnan( c ) ) || any( isinf( c ) ) ) c = vec3( 0.0 );
    // And on Direct3D, where the test above can be compiled away (CLEAN_GLSL).
    c = max( c, vec3( 0.0 ) );
    // Local mod: no pixel feeds the bloom more than twice white. Stacked
    // additive sprites (a blast's fireball over its flash) ran to 16 here,
    // and the blur spread that into a glowing orb many times the blast's own
    // size (the owner: "just a big white/yellow blurry orb"); the game itself
    // has no bloom at all.
    c = min( c, vec3( 2.0 ) );
    float l = max( c.r, max( c.g, c.b ) );
    float s = clamp( ( l - threshold + knee ) / ( 2.0 * knee ), 0.0, 1.0 );
    float w = max( s * s * knee, l - threshold ) / max( l, 1e-4 );
    gl_FragColor = vec4( c * max( w, 0.0 ), 1.0 );
  }`;

// Dual filter (Kawase): the down pass takes 5 taps of the level above, the up
// pass a 8-tap tent, each a half step out.
const DOWN = `
  uniform sampler2D tSrc; uniform vec2 texel; varying vec2 vUv;
  void main() {
    vec3 c = texture2D( tSrc, vUv ).rgb * 4.0;
    c += texture2D( tSrc, vUv + vec2( -1.0, -1.0 ) * texel ).rgb;
    c += texture2D( tSrc, vUv + vec2( 1.0, -1.0 ) * texel ).rgb;
    c += texture2D( tSrc, vUv + vec2( -1.0, 1.0 ) * texel ).rgb;
    c += texture2D( tSrc, vUv + vec2( 1.0, 1.0 ) * texel ).rgb;
    gl_FragColor = vec4( c / 8.0, 1.0 );
  }`;
const UP = `
  uniform sampler2D tSrc; uniform sampler2D tBase; uniform vec2 texel; uniform float radius; varying vec2 vUv;
  void main() {
    vec2 o = texel * radius;
    vec3 c = texture2D( tSrc, vUv + vec2( -2.0, 0.0 ) * o ).rgb;
    c += texture2D( tSrc, vUv + vec2( -1.0, 1.0 ) * o ).rgb * 2.0;
    c += texture2D( tSrc, vUv + vec2( 0.0, 2.0 ) * o ).rgb;
    c += texture2D( tSrc, vUv + vec2( 1.0, 1.0 ) * o ).rgb * 2.0;
    c += texture2D( tSrc, vUv + vec2( 2.0, 0.0 ) * o ).rgb;
    c += texture2D( tSrc, vUv + vec2( 1.0, -1.0 ) * o ).rgb * 2.0;
    c += texture2D( tSrc, vUv + vec2( 0.0, -2.0 ) * o ).rgb;
    c += texture2D( tSrc, vUv + vec2( -1.0, -1.0 ) * o ).rgb * 2.0;
    gl_FragColor = vec4( c / 12.0 + texture2D( tBase, vUv ).rgb, 1.0 );
  }`;


// --------------------------------------------------------------------------
// Local mod (gfx-lab.js, `?gfx=1`): ambient occlusion and the blasts' shadows,
// read off the world's depth before the first-person pass draws over it.
// --------------------------------------------------------------------------
const GFX_COMMON = `
  ${CLEAN_GLSL}
  uniform sampler2D tDepth;
  uniform vec4 cam;        // near, far, proj[0][0], proj[1][1]
  float gfxViewZ( vec2 uv ) {
    float d = texture2D( tDepth, uv ).x;
    return ( cam.x * cam.y ) / ( ( cam.y - cam.x ) * d - cam.y );
  }
  vec3 gfxViewPos( vec2 uv, float z ) {
    return vec3( ( uv.x * 2.0 - 1.0 ) * -z / cam.z, ( uv.y * 2.0 - 1.0 ) * -z / cam.w, z );
  }`;

/** Half resolution: rgb the factor the frame is multiplied by (occlusion,
 *  and each blast's light taken back where it is blocked), a the view depth. */
const GFX_AO = `
  varying vec2 vUv;
  ${GFX_COMMON}
  uniform vec2 texel;      // the depth's own texel
  // A point of the depth, at the centre of the texel it reads. The pass runs
  // at half resolution and the depth is read nearest at full resolution, so
  // a position rebuilt from the raw coordinate stood up to half a texel off
  // the depth it took: on any surface whose depth changes across the screen
  // the rebuilt points left the surface and it occluded itself, row by row,
  // shifting as the view moved (the owner's flickering horizontal streaks,
  // 2026-11-13; a flat wall at 34 m read 0.83 to 0.95 where it is 1).
  vec2 gfxSnap( vec2 uv ) { return ( floor( uv / texel ) + 0.5 ) * texel; }
  vec3 gfxPosAt( vec2 uv ) { vec2 s = gfxSnap( uv ); return gfxViewPos( s, gfxViewZ( s ) ); }
  uniform vec4 aoParams;   // radius (m), strength, reach (m), on
  uniform mat4 viewMat;
  uniform mat4 projMat;
  uniform vec4 flashPos[ ${FLASH.slots} ];
  uniform vec4 flashCol[ ${FLASH.slots} ];
  uniform vec4 flashInfo;
  uniform float blastShadows;
  uniform float debugView;
  // Local mod: the sea (level, camera height, on). The water draws without
  // depth, so the depth here is the seabed's under it, and the occlusion
  // worked out there was laid over the water's picture (the owner).
  uniform vec4 water;
  uniform mat4 camWorld;
  float hash12( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
  void main() {
    float d = texture2D( tDepth, vUv ).x;
    if ( d >= 0.999999 ) { gl_FragColor = vec4( 1.0, 1.0, 1.0, -1.0e5 ); return; }
    vec2 uv0 = gfxSnap( vUv );
    float z = gfxViewZ( uv0 );
    vec3 p = gfxViewPos( uv0, z );
    vec2 ox = vec2( texel.x, 0.0 ), oy = vec2( 0.0, texel.y );
    vec3 pr = gfxPosAt( uv0 + ox ), pl = gfxPosAt( uv0 - ox );
    vec3 pu = gfxPosAt( uv0 + oy ), pd = gfxPosAt( uv0 - oy );
    vec3 dx = abs( pr.z - p.z ) < abs( p.z - pl.z ) ? pr - p : p - pl;
    vec3 dy = abs( pu.z - p.z ) < abs( p.z - pd.z ) ? pu - p : p - pd;
    vec3 n = normalize( cross( dx, dy ) );
    if ( dot( n, -p ) < 0.0 ) n = -n;

    float ao = 1.0;
    if ( aoParams.w > 0.5 && -z < aoParams.z ) {
      float R = aoParams.x;
      vec2 r = vec2( R * cam.z, R * cam.w ) * 0.5 / -z;
      float shrink = min( 1.0, 0.1 / max( r.y, 1e-4 ) );
      r *= shrink;
      float ang = hash12( gl_FragCoord.xy ) * 6.2832;
      float occ = 0.0;
      for ( int i = 0; i < 12; i ++ ) {
        float t = ( float( i ) + 0.5 ) / 12.0;
        float a = ang + float( i ) * 2.39996;
        vec2 suv = uv0 + vec2( cos( a ), sin( a ) ) * r * t;
        vec3 q = gfxPosAt( suv );
        vec3 v = q - p;
        float vv = dot( v, v );
        float rr = R * R * shrink * shrink;
        occ += max( 0.0, dot( v, n ) * inversesqrt( vv + 1e-4 ) - 0.12 ) * max( 0.0, 1.0 - vv / rr );
      }
      ao = clamp( 1.0 - aoParams.y * occ / 12.0 * 2.0, 0.0, 1.0 );
      ao = mix( 1.0, ao, 1.0 - smoothstep( aoParams.z * 0.6, aoParams.z, -z ) );
      // Only where the reach spans pixels enough to measure anything. Under
      // a few pixels (distant ground seen from the air, or low across a
      // plain) the taps read the depth's own noise, and as the view moved by
      // a fraction of a pixel that noise turned into flickering horizontal
      // streaks, the more so the larger the window (the owner, 2026-11-13).
      float rpx = r.y / texel.y;
      ao = mix( 1.0, ao, smoothstep( 6.0, 14.0, rpx ) );
    }

    // The combat light added each flash as colour x (1 + its light)
    // (combat-light.js); a flash a surface cannot see is taken back out.
    vec3 fix = vec3( 1.0 );
    int count = int( flashInfo.x + 0.5 );
    if ( count > 0 && blastShadows > 0.5 ) {
      vec3 total = vec3( 0.0 );
      vec3 hidden = vec3( 0.0 );
      for ( int i = 0; i < ${FLASH.slots}; i ++ ) {
        if ( i >= count ) break;
        vec3 lv = ( viewMat * vec4( flashPos[ i ].xyz + vec3( 0.0, 1.0, 0.0 ), 1.0 ) ).xyz;
        vec3 dl = lv - p;
        float dist = length( dl );
        float rad = flashPos[ i ].w;
        if ( dist >= rad ) continue;
        float fall = 1.0 - dist / rad;
        fall *= fall;
        float ndl = clamp( dot( n, dl / max( dist, 1e-3 ) ) * 0.7 + 0.3, 0.0, 1.0 );
        vec3 f = flashCol[ i ].rgb * ( flashCol[ i ].w * fall * ndl );
        total += f;
        if ( float( i ) >= blastShadows || flashCol[ i ].w < 3.0 || lv.z > -cam.x ) continue;
        // March toward the light through the depth: a surface in front of a
        // step (and not far behind it) is in the way.
        bool blocked = false;
        vec3 start = p + n * 0.08;
        for ( int k = 1; k <= 16; k ++ ) {
          vec3 sp = start + dl * ( float( k ) / 17.0 );
          vec4 cp = projMat * vec4( sp, 1.0 );
          vec2 suv = cp.xy / cp.w * 0.5 + 0.5;
          if ( suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0 ) break;
          float sz = gfxViewZ( suv );
          if ( sz > sp.z + 0.2 && sz - sp.z < 3.0 ) { blocked = true; break; }
        }
        if ( blocked ) hidden += f;
      }
      fix = ( vec3( 1.0 ) + total - hidden ) / ( vec3( 1.0 ) + total );
    }
    // Under the sea seen from above it: the water's surface is what shows
    // there, so neither the occlusion nor a blast's shadow is laid on it
    // (faded over the last 0.6 m, so a shoreline keeps its edge soft).
    if ( water.z > 0.5 && water.y > water.x ) {
      float wy = ( camWorld * vec4( p, 1.0 ) ).y;
      float under = smoothstep( water.x, water.x - 0.6, wy );
      ao = mix( ao, 1.0, under );
      fix = mix( fix, vec3( 1.0 ), under );
    }
    gl_FragColor = vec4( fix * ao, z );
    // ?gfxdebug=2: the occlusion alone, amplified; 3: the view depth in bands.
    if ( debugView > 1.5 && debugView < 2.5 ) gl_FragColor = vec4( vec3( 1.0 - ( 1.0 - ao ) * 6.0 ), z );
    if ( debugView > 2.5 && debugView < 3.5 ) gl_FragColor = vec4( fract( -z / 20.0 ), fract( -z / 200.0 ), d > 0.9999 ? 1.0 : 0.0, z );
    if ( debugView > 3.5 ) gl_FragColor = vec4( n * 0.5 + 0.5, z );
  }`;

/** A depth-aware blur, one axis (`dir`). */
const GFX_BLUR = `
  varying vec2 vUv;
  uniform sampler2D tSrc;
  uniform vec2 dir;
  void main() {
    vec4 c = texture2D( tSrc, vUv );
    if ( c.a < -1.0e4 ) { gl_FragColor = c; return; }
    vec3 sum = c.rgb; float wsum = 1.0;
    for ( int i = -3; i <= 3; i ++ ) {
      if ( i == 0 ) continue;
      vec4 s = texture2D( tSrc, vUv + dir * float( i ) );
      float w = exp( -abs( s.a - c.a ) / ( 0.04 * abs( c.a ) + 0.05 ) ) * ( 1.0 - abs( float( i ) ) / 4.5 );
      sum += s.rgb * w; wsum += w;
    }
    gl_FragColor = vec4( sum / wsum, c.a );
  }`;

/** The frame times the factor, into a scratch target (`tScene` the frame as
 *  the world left it). Not a multiply blend onto the frame itself: after the
 *  world's draw three resolves the multisampled frame and invalidates its
 *  buffer (r169 `updateMultisampleRenderTarget`), and on a tiled GPU a blend
 *  then multiplies against nothing: the world drew black. */
const GFX_APPLY = `
  ${GFX_COMMON}
  varying vec2 vUv;
  uniform sampler2D tSrc;
  uniform sampler2D tScene;
  uniform float debugMode;
  uniform sampler2D tVol;
  uniform float volOn;
  uniform vec2 volTexel;   // one texel of the fog's own buffer (uv)
  // The fog at this pixel from its small buffer: the four texels around it,
  // each weighted by where the pixel falls between them AND by how near its
  // depth is to this pixel's (a joint bilateral upsample). A silhouette then
  // takes only the fog of its own side of the edge, at the frame's own
  // resolution: a plain bilinear read mixed the near and far sides and drew
  // a stepped halo round a plane against the sky (the owner, 2026-11-13).
  vec4 volAt( vec2 uv ) {
    vec2 p = uv / volTexel - 0.5;
    vec2 f = fract( p );
    vec2 b = ( floor( p ) + 0.5 ) * volTexel;
    float z0 = gfxViewZ( uv );
    float tol = 0.04 * abs( z0 ) + 0.3;
    vec4 sum = vec4( 0.0 );
    float ws = 0.0;
    vec4 nearest = vec4( 0.0 );
    float best = 1e9;
    for ( int j = 0; j < 2; j ++ ) {
      for ( int i = 0; i < 2; i ++ ) {
        vec2 q = b + vec2( float( i ), float( j ) ) * volTexel;
        vec4 v = texture2D( tVol, q );
        float dz = abs( gfxViewZ( q ) - z0 );
        float wb = ( i == 0 ? 1.0 - f.x : f.x ) * ( j == 0 ? 1.0 - f.y : f.y );
        float w = wb * exp( -dz / tol );
        sum += v * w;
        ws += w;
        if ( dz < best ) { best = dz; nearest = v; }
      }
    }
    // No neighbour at this depth (a thin pole, a far edge): the closest one.
    return ws > 1e-4 ? sum / ws : nearest;
  }
  // Local mod (underwater.js): the eye under the sea.
  uniform vec4 uw;          // on, the eye's depth (m), density (per m), time (s)
  uniform vec4 uwCol;       // the murk (linear), the light's fade with the eye's depth (per m)
  uniform mat4 uwCamWorld;  // the camera's world matrix
  vec3 underwater( vec3 col, vec2 uv ) {
    float z = gfxViewZ( uv );
    vec3 vp = gfxViewPos( uv, z );
    float dist = length( vp );
    vec3 dir = normalize( mat3( uwCamWorld ) * vp );
    vec3 eye = uwCamWorld[ 3 ].xyz;
    float h = uw.y;
    float t = uw.w;
    vec3 murk = uwCol.rgb * exp( -h * uwCol.w );
    float tSurf = dir.y > 1e-4 ? h / dir.y : 1e9;
    if ( tSurf < dist ) {
      // The surface from below: Snell's window (cos 48.6 deg = 0.66) shows
      // the sky and the shore, dimmed; outside it the surface mirrors the
      // water. A bright ring at the window's edge, ripples over both.
      vec2 q = ( eye.xz + dir.xz * tSurf ) * 0.6;
      float rip = sin( q.x * 1.3 + t * 1.4 + sin( q.y * 0.9 + t ) ) * sin( q.y * 1.1 - t * 1.2 + sin( q.x * 0.8 ) );
      float win = smoothstep( 0.6, 0.7, dir.y + rip * 0.02 );
      col = mix( murk * ( 0.8 + 0.25 * rip ), col * ( 0.8 + 0.15 * rip ), win );
      col += murk * 1.2 * exp( -abs( dir.y - 0.66 ) * 28.0 );
      dist = tSurf;
    } else {
      // Moving light on what lies near the surface.
      vec3 p = eye + dir * dist;
      float below = eye.y + h - p.y;
      if ( below > 0.0 ) {
        vec2 q = p.xz * 0.5;
        float a = sin( q.x * 1.9 + t * 1.3 + 1.6 * sin( q.y * 1.4 + t * 0.8 ) );
        float b = sin( q.y * 2.1 - t * 1.1 + 1.6 * sin( q.x * 1.2 - t * 0.7 ) );
        float caus = pow( 1.0 - abs( a + b ) * 0.5, 8.0 );
        col *= 1.0 + caus * 1.1 * exp( -below * 0.2 ) * exp( -dist * 0.05 );
      }
    }
    // Red goes first, then green, the water's colour takes over.
    vec3 keep = exp( -vec3( 1.6, 1.0, 0.8 ) * uw.z * dist );
    return col * keep + murk * ( 1.0 - keep );
  }
  void main() {
    vec2 uv = vUv;
    if ( uw.x > 0.5 ) uv += vec2( sin( vUv.y * 38.0 + uw.w * 2.1 ), cos( vUv.x * 31.0 + uw.w * 1.7 ) ) * 0.0015;
    vec4 c = texture2D( tSrc, uv );
    c.rgb = bfCleanFactor( c.rgb );
    vec4 f = texture2D( tScene, uv );
    // ?gfxdebug=1: the factor alone (white: untouched, dark: occluded).
    if ( debugMode > 0.5 ) { gl_FragColor = vec4( c.rgb, 1.0 ); return; }
    vec3 col = f.rgb * c.rgb;
    // Local mod (GFX.vol): the fog between the eye and the surface, dimming
    // what is behind it by its absorption and adding the light it scatters.
    if ( volOn > 0.5 ) {
      vec4 v = bfClean( volAt( vUv ), 64.0 );
      col = col * exp( -v.a ) + v.rgb;
      // GFX.vol.debug: the fog's own light alone, brightened.
      if ( volOn > 1.5 ) col = v.rgb * 4.0;
    }
    if ( uw.x > 0.5 ) col = underwater( col, uv );
    gl_FragColor = vec4( col, f.a );
  }`;

// --------------------------------------------------------------------------
// Local mod (gfx-lab.js `GFX.vol`): volumetric fog, the light shafts of a
// low sun. Each half-resolution pixel marches its view ray from the eye to
// the surface (or to the range, past the sky) and asks at every step whether
// that bit of air is in the sun: the sun's shadow map (buildings, hulls,
// trees) and the traced terrain shadow (hills). Lit air scatters the sun
// toward the eye, by a Henyey-Greenstein phase (forward: brightest looking
// into the sun); all of it scatters a little of the sky's light. The fog
// fills a band of air above the ground under each step (the terrain map's
// height), with a soft top, and can be broken into drifting patches. Out:
// rgb the light it adds, a its optical depth (what it takes away).
// --------------------------------------------------------------------------
const GFX_VOL = `
  ${GFX_COMMON}
  varying vec2 vUv;
  uniform mat4 camWorld;
  uniform sampler2D gfxShadowMap;
  uniform mat4 gfxShadowMatrix;
  uniform sampler2D gfxTerrainMap;
  uniform vec4 gfxTerrainInfo;
  uniform vec4 gfxSunInfo;
  uniform vec3 gfxSunT;
  uniform vec3 gfxFloorT;
  uniform vec3 volTint;
  uniform vec4 volA;   // density (/m), sun shafts, anisotropy g, sky light
  uniform vec4 volB;   // bottom, top (m above the ground), fade above the top (m), range (m)
  uniform vec4 volC;   // steps, patchiness, time (s), patch size (m)
  uniform vec4 volD;   // shadow map on, terrain map on, absorption, ground under the eye (m)
  uniform vec3 sunUV;  // the sun on screen (uv), and how much it is on screen (0..1)
  uniform vec4 rays;   // strength, length (share of the way to the sun), decay a sample, aspect
  uniform vec4 groundA;   // ground fog: density (/m), bottom, top (world y, m), soft edge (m)
  uniform vec4 groundB;   // billows (0..1), billow size (m), light, reach (m)
  uniform vec3 groundTint;
  uniform float groundPix; // how wide one texel of this buffer is, per m of distance (rad)
  uniform vec3 fogNF;      // the level's distance fog: near, far (view depth, m), the most it covers
  // Local mod (gfx-lab.js GFX.clouds): the high haze and the cloud layer.
  uniform vec4 cloudA;     // haze density (/m), bottom, top (world y, m), soft edge (m)
  uniform vec4 cloudB;     // coverage (0..1), cloud density (/m), size (m), detail (0..1)
  uniform vec4 cloudC;     // brightness, shaded bellies (0..1), reach (m), steps
  uniform vec4 cloudD;     // drift x, drift z (m), on, sun softness
  uniform vec3 cloudTint;
  float volUnpack( vec4 v ) {
    return dot( v, vec4( 255.0 / 256.0, 255.0 / 256.0 / 256.0, 255.0 / 256.0 / 65536.0, 1.0 / 16777216.0 ) );
  }
  float volHash( vec3 p ) {
    p = fract( p * 0.3183099 + 0.1 );
    p *= 17.0;
    return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
  }
  float volNoise( vec3 x ) {
    vec3 i = floor( x ), f = fract( x );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( mix( volHash( i ), volHash( i + vec3( 1, 0, 0 ) ), f.x ),
                     mix( volHash( i + vec3( 0, 1, 0 ) ), volHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
                mix( mix( volHash( i + vec3( 0, 0, 1 ) ), volHash( i + vec3( 1, 0, 1 ) ), f.x ),
                     mix( volHash( i + vec3( 0, 1, 1 ) ), volHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
  }
  // The ground fog's profile by height: 1 between its bottom and top, thinning
  // to 0 over the soft edge above the top and below the bottom.
  float gfRho( float h ) {
    float s = max( groundA.w, 0.01 );
    float b = groundA.y, t = max( groundA.z, groundA.y );
    if ( h < b ) return clamp( 1.0 - ( b - h ) / s, 0.0, 1.0 );
    if ( h > t ) return clamp( 1.0 - ( h - t ) / s, 0.0, 1.0 );
    return 1.0;
  }
  // Its integral from below the layer up to h, so the fog along a whole ray
  // is ( F(h1) - F(h0) ) / dir.y, out to any distance, with no march.
  float gfF( float h ) {
    float s = max( groundA.w, 0.01 );
    float b = groundA.y, t = max( groundA.z, groundA.y );
    float lo = b - s, hi = t + s;
    if ( h <= lo ) return 0.0;
    if ( h <= b ) { float x = h - lo; return x * x / ( 2.0 * s ); }
    if ( h <= t ) return 0.5 * s + ( h - b );
    if ( h <= hi ) { float x = h - t; return 0.5 * s + ( t - b ) + x - x * x / ( 2.0 * s ); }
    return s + ( t - b );
  }
  // The billows: a drifting 3D noise the ground fog's density is multiplied
  // by (1 everywhere at 0 billows, 0..2 at 1). \`foot\` is how wide one texel
  // of this buffer is where the noise is read (m). An octave whose billows
  // are narrower than a few texels there is faded to its average: read at a
  // few points per pixel it only aliased, a far blanket of 5 m billows
  // flickering in hard-edged specks as the view moved (the owner,
  // 2026-11-13). Far off the billows thin out into a smooth blanket, the way
  // the light shafts' noise is washed out by the blur after the march.
  float gfOctave( float wavelength, float foot ) {
    return smoothstep( 2.0, 6.0, wavelength / max( foot, 1e-3 ) );
  }
  float gfBillow( vec3 p, float foot ) {
    float size = max( groundB.y, 1.0 );
    vec3 q = p / size + vec3( volC.z * 0.04, volC.z * 0.006, volC.z * 0.02 );
    float a0 = gfOctave( size, foot ), a1 = gfOctave( size / 2.3, foot ), a2 = gfOctave( size / 5.1, foot );
    float c = 0.55 * mix( 0.5, volNoise( q ), a0 )
            + 0.3 * mix( 0.5, volNoise( q * 2.3 + 7.1 ), a1 )
            + 0.15 * mix( 0.5, volNoise( q * 5.1 + 3.7 ), a2 );
    return mix( 1.0, smoothstep( 0.2, 0.75, c ) * 2.0, groundB.x * a0 );
  }
  // Local mod (GFX.clouds). The layer's profile by height (1 inside, thinning
  // over the soft edge) and its integral, as the ground fog's, for the haze.
  float clRho( float h ) {
    float s = max( cloudA.w, 0.01 );
    float b = cloudA.y, t = max( cloudA.z, cloudA.y );
    if ( h < b ) return clamp( 1.0 - ( b - h ) / s, 0.0, 1.0 );
    if ( h > t ) return clamp( 1.0 - ( h - t ) / s, 0.0, 1.0 );
    return 1.0;
  }
  float clF( float h ) {
    float s = max( cloudA.w, 0.01 );
    float b = cloudA.y, t = max( cloudA.z, cloudA.y );
    float lo = b - s, hi = t + s;
    if ( h <= lo ) return 0.0;
    if ( h <= b ) { float x = h - lo; return x * x / ( 2.0 * s ); }
    if ( h <= t ) return 0.5 * s + ( h - b );
    if ( h <= hi ) { float x = h - t; return 0.5 * s + ( t - b ) + x - x * x / ( 2.0 * s ); }
    return s + ( t - b );
  }
  // The clouds' density at p (per m): a drifting three-octave noise cut by
  // the coverage, and cut harder toward the layer's top, so the clouds have
  // flat-ish bellies and rounded heads. \`foot\` (m) fades an octave smaller
  // than a few texels to its average, as the ground fog's billows (no
  // flicker far off). \`lo\` drops the finest octave (the light's sample).
  float clDensity( vec3 p, float foot, bool lo ) {
    float b = cloudA.y, t = max( cloudA.z, cloudA.y + 1.0 );
    float hf = clamp( ( p.y - b ) / ( t - b ), 0.0, 1.0 );
    if ( p.y < b || p.y > t ) return 0.0;
    float size = max( cloudB.z, 10.0 );
    vec3 q = ( p + vec3( cloudD.x, 0.0, cloudD.y ) ) / size;
    q.y *= 1.8;
    float a1 = gfOctave( size / 2.6, foot ), a2 = gfOctave( size / 6.8, foot );
    float n = 0.62 * volNoise( q )
            + 0.26 * mix( 0.5, volNoise( q * 2.6 + 11.3 ), a1 );
    if ( !lo ) n += 0.12 * cloudB.w * 2.0 * ( mix( 0.5, volNoise( q * 6.8 + 4.1 ), a2 ) - 0.5 ) + 0.06;
    else n += 0.06;
    float cut = 1.0 - cloudB.x + 0.3 * hf * hf;
    float shape = smoothstep( cut, cut + 0.18, n );
    // A soft floor and roof so no cloud is sliced by the layer's planes.
    shape *= smoothstep( 0.0, 0.08, hf ) * ( 1.0 - smoothstep( 0.82, 1.0, hf ) );
    return cloudB.y * shape;
  }
  float volSunMap( vec3 p ) {
    if ( volD.x < 0.5 ) return 1.0;
    vec4 sc = gfxShadowMatrix * vec4( p, 1.0 );
    vec3 c = sc.xyz / sc.w;
    if ( c.x <= 0.0 || c.x >= 1.0 || c.y <= 0.0 || c.y >= 1.0 || c.z <= 0.0 || c.z >= 1.0 ) return 1.0;
    return step( c.z - 0.0008, volUnpack( texture2D( gfxShadowMap, c.xy ) ) );
  }
  void main() {
    float depth = texture2D( tDepth, vUv ).x;
    float z = gfxViewZ( vUv );
    vec3 vp = gfxViewPos( vUv, z );
    float dist = depth >= 0.99999 ? volB.w : min( length( vp ), volB.w );
    vec3 dirW = normalize( mat3( camWorld ) * normalize( vp ) );
    vec3 o = camWorld[ 3 ].xyz;
    int n = int( volC.x );
    float dt = dist / float( n );
    // Interleaved gradient noise: each pixel starts its steps a different
    // fraction in, and the blur after turns the banding into a smooth wash.
    float jitter = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
    float g = volA.z;
    float cosT = dot( dirW, gfxSunInfo.xyz );
    float phase = 0.25 * ( 1.0 - g * g ) / pow( max( 1.0 + g * g - 2.0 * g * cosT, 1e-4 ), 1.5 );
    vec3 sunCol = pow( max( gfxSunT, vec3( 0.0 ) ), vec3( 2.2 ) ) * volTint;
    vec3 skyCol = pow( max( gfxFloorT, vec3( 0.0 ) ), vec3( 2.2 ) ) * volTint;
    vec3 acc = vec3( 0.0 );
    float tau = 0.0;
    float litSum = 0.0, litN = 0.0;
    for ( int i = 0; i < 96; i ++ ) {
      if ( i >= n ) break;
      vec3 p = o + dirW * ( ( float( i ) + jitter ) * dt );
      vec2 tuv = vec2( p.x, -p.z ) / gfxTerrainInfo.y;
      // An island level's open sea past the square (gfx-lab.js gfxTerrainAt).
      bool outSea = gfxTerrainInfo.w > 0.5 && ( tuv.x < 0.0 || tuv.x > 1.0 || tuv.y < 0.0 || tuv.y > 1.0 );
      vec4 ter = volD.y > 0.5 && !outSea ? texture2D( gfxTerrainMap, tuv ) : vec4( -1e5, 0.0, 0.0, volD.w );
      float h = p.y - ter.a;
      float dens = volA.x * smoothstep( volB.x - 1.0, volB.x + 1.0, h )
        * ( 1.0 - smoothstep( volB.y, volB.y + max( volB.z, 0.01 ), h ) );
      if ( volC.y > 0.0 ) {
        vec3 q = p / max( volC.w, 1.0 ) + vec3( volC.z * 0.05, 0.0, volC.z * 0.025 );
        float clump = 0.65 * volNoise( q ) + 0.35 * volNoise( q * 2.7 );
        dens *= mix( 1.0, smoothstep( 0.3, 0.7, clump ) * 2.0, volC.y );
      }
      // The ground fog's own air here: the sun's shafts through it (its
      // scattered light and its dimming are the whole ray's, below).
      float gd = groundA.x > 0.0 ? groundA.x * gfRho( p.y ) : 0.0;
      if ( dens <= 0.0 && gd <= 0.0 ) continue;
      float lit = volSunMap( p );
      if ( volD.y > 0.5 ) lit *= smoothstep( -1.5, 1.5, p.y - ter.r );
      litSum += lit; litN += 1.0;
      acc += ( sunCol * ( phase * volA.y * lit ) + skyCol * volA.w ) * ( dens * dt * exp( -tau ) );
      acc += sunCol * ( phase * volA.y * lit * 0.5 ) * ( gd * dt * exp( -tau ) );
      tau += dens * dt * volD.z;
    }
    // Rays toward the sun (screen space): the open sky between this pixel and
    // the sun, walked toward the sun and weighted by nearness to it, so a
    // silhouette (a palm, a roof, a ridge) cuts dark streaks into a bright
    // fan. Open is anything past 400 m, whether or not the sky wrote depth.
    if ( rays.x > 0.0 && sunUV.z > 0.0 ) {
      vec2 delta = ( vUv - sunUV.xy ) * rays.y / 48.0;
      vec2 uv = vUv - delta * jitter;
      float illum = 1.0, sum = 0.0;
      for ( int i = 0; i < 48; i ++ ) {
        uv -= delta;
        if ( uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 ) break;
        float open = step( 400.0, -gfxViewZ( uv ) );
        float near = exp( -length( ( uv - sunUV.xy ) * vec2( rays.w, 1.0 ) ) * 3.0 );
        sum += open * near * illum;
        illum *= rays.z;
      }
      // As much ray light as there is air in front of the pixel: a wall a few metres off
      // took the whole glow of the sky beside it, a round glow on the wall round the sun.
      acc += sunCol * ( rays.x * sum / 48.0 * sunUV.z * dist / max( volB.w, 1.0 ) );
    }
    // The ground fog (GFX.ground): a layer of mist between two heights over
    // the whole map. Its depth along the ray is the profile's integral over
    // the stretch of the ray inside the layer, out to the surface, and at
    // most \`reach\` m of it; the billows are the noise averaged over that
    // stretch, sampled more densely near its start, so close billows are
    // seen and far ones average out into a blanket. Lit by the sky and the
    // sun (brighter toward the sun), behind the near haze above.
    if ( groundA.x > 0.0 ) {
      float h0 = o.y;
      float dy = dirW.y;
      // The surface: none for the sky (it draws no depth) and none for land
      // at the far plane, where the view cuts it off. Both are open air to
      // the horizon, and the land fades into that over the last of the view
      // so the two meet without a seam.
      float dist = length( vp );
      float open = depth >= 0.99999 ? 1.0 : smoothstep( 0.85, 0.98, -z / cam.y );
      float Ls = mix( dist, 1.0e6, open );
      // The stretch of the ray inside the layer (its soft edges included),
      // and the reach counted from where the ray enters it. Counted from the
      // eye, as it was, a ray from high above (a plane, a hill) ran out of
      // reach before it came down to the layer: the fog stopped in a hard
      // line short of the horizon with bare sky under it (the owner,
      // 2026-11-13). Standing in the fog, the ray enters it at the eye and
      // the reach is what it was.
      float sft = max( groundA.w, 0.01 );
      float lo = groundA.y - sft, hi = max( groundA.z, groundA.y ) + sft;
      // Seen from above, the sheet meets the sky at the horizon, where the
      // skybox has a darker strip of its own that showed as a thin line
      // between the two. An open ray from above the layer that is level or a
      // little above it takes the fog of a ray just under the horizon,
      // fading out over about a degree, so the sheet melts into the haze.
      float rise = 1.0;
      if ( open > 0.5 && h0 > hi && dy > -0.003 ) {
        rise = 1.0 - smoothstep( -0.003, 0.02, dy );
        dy = -0.003;
      }
      float sa = 0.0, sb = Ls;
      if ( abs( dy ) > 1e-5 ) {
        float ta = ( lo - h0 ) / dy, tb = ( hi - h0 ) / dy;
        sa = clamp( min( ta, tb ), 0.0, Ls );
        sb = clamp( max( ta, tb ), 0.0, Ls );
      } else if ( h0 < lo || h0 > hi ) {
        sb = 0.0;
      }
      sb = min( sb, sa + groundB.w );
      float I = sb <= sa ? 0.0
        : abs( dy ) * ( sb - sa ) < 0.01 ? gfRho( h0 + dy * sa ) * ( sb - sa )
        : ( gfF( h0 + dy * sb ) - gfF( h0 + dy * sa ) ) / dy;
      I *= rise;
      if ( I > 0.0 ) {
        // The billows, and how much of the layer the distance fog has not
        // already swallowed (local mod, 2026-11-21): where that fog covers
        // the view the ground fog gives way to it, so the two never meet in
        // a seam, a dark stripe where the sheet ran into the haze (the
        // owner: "maybe the global fog can swallow the ground fog"). Both
        // averaged over the stretch, sampled more densely near its start.
        float m = 1.0, keep = 1.0;
        vec3 camFwd = - normalize( camWorld[ 2 ].xyz );
        float along = max( dot( dirW, camFwd ), 0.0 );
        float wsum = 0.0, msum = 0.0, ksum = 0.0;
        for ( int k = 0; k < 8; k ++ ) {
          float u = ( float( k ) + jitter ) / 8.0;
          float tk = mix( sa, sb, u * u );
          vec3 pk = o + dirW * tk;
          float w = gfRho( pk.y ) * max( u, 0.02 );
          float kk = fogNF.y > fogNF.x ? 1.0 - smoothstep( fogNF.x, fogNF.y, tk * along ) * fogNF.z : 1.0;
          if ( groundB.x > 0.0 ) msum += w * kk * gfBillow( pk, tk * groundPix );
          ksum += w * kk;
          wsum += w;
        }
        if ( wsum > 0.0 ) {
          keep = ksum / wsum;
          m = groundB.x > 0.0 && ksum > 0.0 ? msum / ksum : 1.0;
        }
        float dg = groundA.x * I * m * keep;
        // Lit as a white surface under the level's own light: the engine's
        // combine doubles it (texture x light x 2), so mist reads milky white
        // in a lit field, warmer and brighter toward the sun.
        // Its sun lobe only as far as its air is in the sun (the march's shadow reads, averaged):
        // unshaded, the fog in front of a wall with the sun behind it glowed round the sun.
        float litAvg = litN > 0.0 ? litSum / litN : 1.0;
        vec3 white = 2.0 * ( gfxFloorT + gfxSunT * ( 0.3 + 0.35 * phase * litAvg ) );
        vec3 lg = groundTint * groundB.z * pow( clamp( white, 0.0, 1.4 ), vec3( 2.2 ) );
        acc += exp( -tau ) * lg * ( 1.0 - exp( -dg ) );
        tau += dg;
      }
    }
    // Local mod (GFX.clouds, the owner 2026-11-30: "a bit of high altitude
    // haze and fog with texture like the ground fog ... my dream is to get
    // volumetric clouds"): a layer high over the level. The haze is its
    // profile's integral along the ray, as the ground fog's; the clouds a
    // short march through the stretch of the ray inside it, each sample lit
    // by the sky and by the sun through one look toward it (so the bellies
    // shade), tops brighter. It lies behind the rest of this pass seen from
    // under it, and in front of it seen from above.
    if ( cloudD.z > 0.5 && ( cloudA.x > 0.0 || cloudB.x > 0.0 ) ) {
      float h0 = o.y, dy = dirW.y;
      float dist = length( vp );
      float open = depth >= 0.99999 ? 1.0 : smoothstep( 0.85, 0.98, -z / cam.y );
      float Ls = min( mix( dist, 1.0e6, open ), cloudC.z );
      float sft = max( cloudA.w, 0.01 );
      float lo = cloudA.y - sft, hi = max( cloudA.z, cloudA.y ) + sft;
      float sa = 0.0, sb = 0.0;
      if ( abs( dy ) > 1e-5 ) {
        float ta = ( lo - h0 ) / dy, tb = ( hi - h0 ) / dy;
        sa = clamp( min( ta, tb ), 0.0, Ls );
        sb = clamp( max( ta, tb ), 0.0, Ls );
      } else if ( h0 >= lo && h0 <= hi ) {
        sb = Ls;
      }
      vec3 cL = vec3( 0.0 );
      float cT = 0.0;
      if ( sb > sa ) {
        // Thinner toward the reach, so the layer meets the horizon softly.
        float reachFade = 1.0 - smoothstep( 0.55, 1.0, sa / max( cloudC.z, 1.0 ) );
        float cosT = dot( dirW, gfxSunInfo.xyz );
        float ph = 0.25 * ( 1.0 - 0.36 ) / pow( max( 1.36 - 1.2 * cosT, 1e-4 ), 1.5 );
        vec3 sunW = gfxSunT * ( 0.55 + 0.9 * ph );
        // The haze: lit as the ground fog is, a white surface under the light.
        if ( cloudA.x > 0.0 ) {
          float I = abs( dy ) * ( sb - sa ) < 0.01 ? clRho( h0 + dy * sa ) * ( sb - sa )
            : ( clF( h0 + dy * sb ) - clF( h0 + dy * sa ) ) / dy;
          float dh = cloudA.x * I * reachFade;
          vec3 lh = cloudTint * cloudC.x * pow( clamp( 2.0 * ( gfxFloorT + gfxSunT * ( 0.3 + 0.35 * ph ) ), 0.0, 1.4 ), vec3( 2.2 ) );
          cL += lh * ( 1.0 - exp( -dh ) );
          cT += dh;
        }
        if ( cloudB.x > 0.0 && cloudB.y > 0.0 ) {
          int cn = int( cloudC.w );
          float span = sb - sa;
          float cdt = span / float( cn );
          float lightLen = max( cloudB.z, 10.0 ) * 0.45;
          for ( int i = 0; i < 64; i ++ ) {
            if ( i >= cn || cT > 6.0 ) break;
            float tk = sa + ( float( i ) + jitter ) * cdt;
            vec3 pk = o + dirW * tk;
            float d = clDensity( pk, tk * groundPix, false ) * reachFade;
            if ( d <= 0.0 ) continue;
            // The sun through the cloud above this sample: one look toward it.
            float dl = clDensity( pk + gfxSunInfo.xyz * lightLen, ( tk + lightLen ) * groundPix, true );
            float sunLit = mix( 1.0, exp( -dl * lightLen * 1.5 ), cloudC.y );
            // A little light back in the thick of it (powder, soft edges lit).
            sunLit = mix( sunLit, 1.0, cloudD.w * ( 1.0 - exp( -d * 40.0 ) ) * 0.25 );
            float hf = clamp( ( pk.y - cloudA.y ) / max( cloudA.z - cloudA.y, 1.0 ), 0.0, 1.0 );
            vec3 white = 2.0 * ( gfxFloorT * ( 0.6 + 0.4 * hf ) + sunW * sunLit );
            vec3 lc = cloudTint * cloudC.x * pow( clamp( white, 0.0, 1.6 ), vec3( 2.2 ) );
            float dtau = d * cdt;
            cL += exp( -cT ) * lc * ( 1.0 - exp( -dtau ) );
            cT += dtau;
          }
        }
      }
      if ( cT > 0.0 ) {
        if ( h0 < lo ) {
          // From under it: behind the near fog and the ground fog.
          acc += exp( -tau ) * cL;
        } else {
          // From inside or above: in front of them.
          acc = cL + exp( -cT ) * acc;
        }
        tau += cT;
      }
    }
    gl_FragColor = bfClean( vec4( acc, tau ), 64.0 );
  }`;

/** The fog's half-resolution light, blurred along \`dir\`, weighted by how
 *  near each neighbour's depth is to this pixel's, so a shaft does not bleed
 *  onto a wall in front of it. */
const VOL_BLUR = `
  ${GFX_COMMON}
  varying vec2 vUv;
  uniform sampler2D tSrc;
  uniform vec2 dir;
  void main() {
    float z0 = gfxViewZ( vUv );
    vec4 sum = texture2D( tSrc, vUv );
    float ws = 1.0;
    for ( int i = -4; i <= 4; i ++ ) {
      if ( i == 0 ) continue;
      vec2 uv = vUv + dir * float( i );
      float w = exp( -abs( gfxViewZ( uv ) - z0 ) / ( 0.08 * abs( z0 ) + 0.5 ) ) * ( 1.0 - abs( float( i ) ) / 5.0 );
      sum += texture2D( tSrc, uv ) * w;
      ws += w;
    }
    gl_FragColor = bfClean( sum / max( ws, 1e-4 ), 64.0 );
  }`;

/** The copy back onto the frame, with the eye's exposure (GFX.eyes) when it
 *  is on: the world only, so the first-person arms and the HUD drawn after it
 *  keep their own light, and the bloom sees what the eye sees (a doorway
 *  from a dark room glows). */
const GFX_COPY = `
  varying vec2 vUv;
  uniform sampler2D tSrc;
  uniform sampler2D tEye; uniform float eyeOn;
  void main() {
    vec4 c = texture2D( tSrc, vUv );
    if ( eyeOn > 0.5 ) c.rgb *= exp( texture2D( tEye, vec2( 0.5 ) ).r );
    gl_FragColor = c;
  }`;

// --------------------------------------------------------------------------
// Local mod (gfx-lab.js `GFX.eyes`): eye adaptation, metered off the viewport.
// METER reads the world's frame (after the occlusion, before the arms and the
// HUD) into a 32x32 grid of log luminances, the whole view alike. ADAPT ranks
// the grid by brightness (a histogram) and averages the middle of it (the
// `low`..`high` share), so the reading is what most of the view is: mostly
// shadow opens the eye, mostly sunlight closes it, and a bright doorway, the
// sky or a black corner in a part of it does not swing it. It then eases the
// exposure toward what that asks, faster into the light than into the dark,
// and holds still while the gap is under `hold`. All on the GPU.
// --------------------------------------------------------------------------
const EYE_GRID = 32;
const EYE_BINS = 48;
const EYE_LOG_MIN = -9.0;   // the histogram's range, log luminance
const EYE_LOG_MAX = 3.0;
// Local mod (the owner, 2026-11-24; features/gfx-lab "The eye in a
// vehicle"): seated in a vehicle's first-person view, what is nearer than
// `nearCut` metres (the cockpit, the hull's inside, the gun's breech, the
// frame of a vision slit) is left out of the reading, so a dark interior no
// longer opens the eye until the world outside burns white. Further than
// that still counts: a hangar's walls, a building beside the road. A view
// with almost nothing past the cut (`EYE_FAR_MIN` of it) reads whole, as
// before. Each cell: r the log luminance of its far reads (else of all
// four), g the share of its reads that are far, b the log of all four.
const EYE_FAR_MIN = 0.08;
const METER = `
  uniform sampler2D tSrc; uniform sampler2D tDepth; varying vec2 vUv;
  uniform vec4 cam;        // near, far, proj[0][0], proj[1][1]
  uniform float nearCut;   // metres, 0: everything counts
  float lumAt( vec2 uv ) {
    vec3 c = texture2D( tSrc, uv ).rgb;
    if ( any( isnan( c ) ) || any( isinf( c ) ) ) c = vec3( 0.0 );
    return log( max( dot( clamp( c, 0.0, 64.0 ), vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-4 ) );
  }
  float farAt( vec2 uv ) {
    if ( nearCut <= 0.0 ) return 1.0;
    float d = texture2D( tDepth, uv ).x;
    if ( d >= 0.999999 ) return 1.0;
    float z = -( cam.x * cam.y ) / ( ( cam.y - cam.x ) * d - cam.y );
    return z > nearCut ? 1.0 : 0.0;
  }
  void main() {
    // Four reads inside this cell of the grid, averaged in log.
    vec2 q = vec2( 0.25 / ${EYE_GRID}.0 );
    vec2 o[ 4 ];
    o[ 0 ] = vec2( -q.x, -q.y ); o[ 1 ] = vec2( q.x, -q.y ); o[ 2 ] = vec2( -q.x, q.y ); o[ 3 ] = vec2( q.x, q.y );
    float all4 = 0.0, farSum = 0.0, farN = 0.0;
    for ( int i = 0; i < 4; i++ ) {
      float l = lumAt( vUv + o[ i ] );
      float f = farAt( vUv + o[ i ] );
      all4 += l;
      farSum += l * f;
      farN += f;
    }
    all4 *= 0.25;
    float l = farN > 0.0 ? farSum / farN : all4;
    gl_FragColor = vec4( l, farN * 0.25, all4, 1.0 );
  }`;
const ADAPT = `
  uniform sampler2D tMeter; uniform sampler2D tPrev;
  // x log of the key, y strength, z frame seconds, w reset (1: no easing)
  uniform vec4 eye;
  // x log floor, y log ceiling, z seconds into the dark, w into the light
  uniform vec4 eyeRange;
  // x, y the share of the view (darkest first) the reading averages; z the
  // dead zone (log exposure)
  uniform vec4 eyeBand;
  varying vec2 vUv;
  void main() {
    // The histogram: per bin, how many cells and the sum of their logs.
    float count[ ${EYE_BINS} ];
    float sum[ ${EYE_BINS} ];
    for ( int i = 0; i < ${EYE_BINS}; i++ ) { count[ i ] = 0.0; sum[ i ] = 0.0; }
    const float span = ${EYE_LOG_MAX.toFixed(1)} - ( ${EYE_LOG_MIN.toFixed(1)} );
    // How much of the view is past the near cut (the METER pass): enough, and each
    // cell weighs by its far share and reads its far luminance; too little,
    // and every cell counts whole, as without the cut.
    float farTotal = 0.0;
    for ( int y = 0; y < ${EYE_GRID}; y++ ) {
      for ( int x = 0; x < ${EYE_GRID}; x++ ) {
        farTotal += texture2D( tMeter, ( vec2( float( x ), float( y ) ) + 0.5 ) / ${EYE_GRID}.0 ).g;
      }
    }
    bool byFar = farTotal >= ${EYE_FAR_MIN} * ${EYE_GRID * EYE_GRID}.0;
    float total = 0.0;
    for ( int y = 0; y < ${EYE_GRID}; y++ ) {
      for ( int x = 0; x < ${EYE_GRID}; x++ ) {
        vec4 m = texture2D( tMeter, ( vec2( float( x ), float( y ) ) + 0.5 ) / ${EYE_GRID}.0 );
        float w = byFar ? m.g : 1.0;
        if ( w <= 0.0 ) continue;
        float l = clamp( byFar ? m.r : m.b, ${EYE_LOG_MIN.toFixed(1)}, ${EYE_LOG_MAX.toFixed(1)} );
        int b = int( clamp( floor( ( l - ( ${EYE_LOG_MIN.toFixed(1)} ) ) / span * ${EYE_BINS}.0 ), 0.0, ${EYE_BINS - 1}.0 ) );
        count[ b ] += w;
        sum[ b ] += l * w;
        total += w;
      }
    }
    // The mean of the cells ranked between low and high, each bin standing
    // for its own mean.
    float lo = eyeBand.x * total, hi = eyeBand.y * total;
    float seen = 0.0, acc = 0.0, taken = 0.0;
    for ( int i = 0; i < ${EYE_BINS}; i++ ) {
      float n = count[ i ];
      if ( n > 0.0 ) {
        float part = max( 0.0, min( seen + n, hi ) - max( seen, lo ) );
        acc += part * sum[ i ] / n;
        taken += part;
      }
      seen += n;
    }
    float average = acc / max( taken, 1.0 );
    float target = clamp( eye.y * ( eye.x - average ), eyeRange.x, eyeRange.y );
    float now = texture2D( tPrev, vec2( 0.5 ) ).r;
    if ( eye.w > 0.5 || isnan( now ) || isinf( now ) ) now = target;
    // Only the gap past the dead zone moves the eye, so it settles and stays
    // put instead of pumping with every small change in the view. Opening up
    // (a darker view) is the slow one.
    float gap = target - now;
    float move = sign( gap ) * max( abs( gap ) - eyeBand.z, 0.0 );
    float tau = gap > 0.0 ? eyeRange.z : eyeRange.w;
    now += move * ( 1.0 - exp( -eye.z / max( tau, 1e-3 ) ) );
    gl_FragColor = vec4( now, average, target, 1.0 );
  }`;

/** Local mod: the first-person view's soft vignette (the owner, 2026-11-14:
 *  "a slight vignetting to the first person view ... for a more cinematic
 *  view"). How much darker a corner is, and the seconds it takes to come and
 *  go as the view changes. `?fpvignette=0` leaves it out; a number sets the
 *  strength. */
export const FP_VIGNETTE = (() => {
  const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('fpvignette');
  const n = Number(asked);
  return {
    on: asked !== '0',
    strength: asked && Number.isFinite(n) && n > 0 ? Math.min(1, n) : 0.3,
    ease: 0.12,
  };
})();

// Local mod (scope-feel.js): a sniper scope's fixed focus. Quarter
// resolution, r how soft the world is there (0 sharp .. 1 soft), off its
// depth: soft nearer than `focus.x` m, sharp from `focus.y` m.
const SCOPE_FOCUS = `
  varying vec2 vUv;
  ${GFX_COMMON}
  uniform vec2 focus;
  void main() {
    float z = - gfxViewZ( vUv );
    gl_FragColor = vec4( 1.0 - smoothstep( focus.x, focus.y, z ), 0.0, 0.0, 1.0 );
  }`;

const COMPOSITE = `
  #include <common>
  #include <tonemapping_pars_fragment>
  ${CLEAN_GLSL}
  uniform sampler2D tScene; uniform sampler2D tBloom;
  uniform float bloom; uniform float exposure; uniform float saturation; uniform float contrast;
  uniform float warmth; uniform vec3 lift; uniform vec3 gain; uniform float vignette; uniform int curve;
  uniform float suppress; uniform float adsEdge; uniform vec2 sceneTexel;
  uniform float gLoad; uniform float gTime;
  uniform float fpVignette; uniform vec2 fpVignetteShape;
  // Local mod (underwater.js): the water's colour filter (rgb, a how much)
  // and, without the depth pass, a flat murk (rgb, a how much).
  uniform vec4 uwFilter; uniform vec4 uwFlat;
  ${COLOR_GLSL}
  uniform sampler2D tBlurNear; uniform sampler2D tBlurMid; uniform sampler2D tBlurFar;
  // Local mod (scope-feel.js): a sniper scope's glass. scopeA: share, the
  // window's middle (uv), its radius (screen heights). scopeB: barrel stretch,
  // colour fringe, edge blur, focus on.
  uniform vec4 scopeA; uniform vec4 scopeB; uniform sampler2D tFocus;
  uniform float scopeMotion;   // the whole view soft: walking, a fast turn (0..1)
  varying vec2 vUv;
  vec3 toSRGB( vec3 c ) { return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) ); }
  float gHash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
  // Local mod: the pilot's G tunnel (cockpit-motion.js), 0 clear to 1 whole.
  // Not a ring: a wide feather (half the screen at full load), a rim that
  // wanders slowly in and out round the view, and a per-pixel grain on the
  // rim's distance that dithers the falloff, so no circle can be traced. The
  // owner, 2026-11-14: "you can so clearly see the circle mask".
  float gTunnel( vec2 uv ) {
    vec2 d = ( uv - 0.5 ) * vec2( 1.0, 0.8 );
    float r = length( d );
    float a = atan( d.y, d.x );
    float wobble = 0.035 * sin( 3.0 * a + gTime * 0.45 ) + 0.025 * sin( 5.0 * a - gTime * 0.7 + 1.3 )
                 + 0.015 * sin( 9.0 * a + gTime * 1.1 + 2.1 );
    float grain = gHash( floor( uv / sceneTexel ) + fract( gTime * 7.13 ) * 113.0 ) - 0.5;
    float inner = mix( 0.62, 0.06, gLoad );
    float outer = inner + mix( 0.40, 0.55, gLoad );
    return smoothstep( inner, outer, r + wobble * gLoad + grain * 0.07 );
  }
  void main() {
    // Local mod (scope-feel.js): through a scope, the picture is read through
    // its glass: stretched toward the window's edge (each pixel takes the
    // frame from a little further out), its red and blue a hair apart there,
    // its edge and whatever is nearer than the fixed focus soft.
    vec2 uv = vUv;
    float sr = 0.0, scopeT = 0.0;
    if ( scopeA.x > 0.01 ) {
      vec2 asp = vec2( sceneTexel.y / sceneTexel.x, 1.0 );
      vec2 sd = ( vUv - scopeA.yz ) * asp / max( scopeA.w, 1e-3 );
      sr = length( sd );
      uv = scopeA.yz + ( vUv - scopeA.yz ) * ( 1.0 + scopeB.x * scopeA.x * sr * sr );
      float soft = scopeB.w > 0.5 ? texture2D( tFocus, uv ).r : 0.0;
      scopeT = scopeA.x * max( max( soft * 0.55, smoothstep( 0.6, 1.0, sr ) * scopeB.z * 0.3 ), scopeMotion * 0.4 );
    }
    vec3 c = texture2D( tScene, uv ).rgb;
    if ( scopeA.x > 0.01 && scopeB.y > 0.0 ) {
      vec2 ca = ( vUv - scopeA.yz ) * scopeB.y * scopeA.x * sr * sr / max( scopeA.w, 1e-3 );
      c.r = texture2D( tScene, uv + ca ).r;
      c.b = texture2D( tScene, uv - ca ).b;
    }
    // Local mod: suppressed (suppression.js). The corners blur, out from a
    // clear middle, more toward the edge and the more suppressed he is.
    vec2 dv = ( vUv - 0.5 ) * vec2( 1.0, 0.8 );
    // The worse it is the further in it reaches, the middle staying clear.
    float edge = smoothstep( mix( 0.30, 0.04, suppress ), mix( 0.62, 0.46, suppress ), length( dv ) );
    float adsSoft = adsEdge * smoothstep( 0.16, 0.6, length( dv ) );
    float gv = gLoad > 0.005 ? gTunnel( vUv ) : 0.0;
    if ( suppress > 0.02 || gLoad > 0.02 || scopeT > 0.003 ) {
      // Local mod: three pre-blurred copies of the frame, made small and cheap
      // (blurScene), from tight to about 5 % of the screen's height wide. This
      // pixel takes more of the wider ones the further out and the worse it
      // is. 41 reads a pixel did this at first: under 20 fps in a battle.
      float t = max( max( max( suppress * edge, adsSoft * 0.24 ), gv * gLoad ), scopeT );
      c = mix( c, texture2D( tBlurNear, uv ).rgb, smoothstep( 0.0, 0.1, t ) );
      c = mix( c, texture2D( tBlurMid, uv ).rgb, smoothstep( 0.06, 0.24, t ) );
      c = mix( c, texture2D( tBlurFar, uv ).rgb, smoothstep( 0.18, 0.62, t ) );
    } else if ( adsSoft * 0.012 * ( 1.0 / sceneTexel.y ) > 0.5 ) {
      // Local mod: aimed down the sights (ads-focus.js), the edges soft from a
      // wider clear middle, without the suppression's darkening.
      float blurUv = adsSoft * 0.012;
      vec2 aspect = vec2( sceneTexel.x / sceneTexel.y, 1.0 );
      vec3 acc = c;
      for ( int i = 0; i < 24; i++ ) {
        float fi = float( i );
        float a = fi * 2.39996;
        vec2 o = vec2( cos( a ), sin( a ) ) * sqrt( ( fi + 0.5 ) / 24.0 ) * blurUv * aspect;
        acc += texture2D( tScene, vUv + o ).rgb;
      }
      c = acc / 25.0;
    }
    c += bfClean( texture2D( tBloom, uv ), 64.0 ).rgb * bloom;
    c *= exposure;
    if ( curve == 1 ) c = NeutralToneMapping( c );
    else if ( curve == 2 ) c = AgXToneMapping( c );
    else if ( curve == 3 ) c = ACESFilmicToneMapping( c );
    c = clamp( c, 0.0, 1.0 );
    if ( uwFilter.a > 0.0 ) {
      c = mix( c, c * uwFilter.rgb, uwFilter.a );
      c = mix( c, uwFlat.rgb, uwFlat.a );
    }
    // White balance in linear light, then the display-space grade.
    c *= vec3( 1.0 + warmth, 1.0, 1.0 - warmth );
    float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    c = mix( vec3( l ), c, saturation );
    c = toSRGB( clamp( c, 0.0, 1.0 ) );
    c = ( c - 0.5 ) * contrast + 0.5;
    c = gain * ( c + lift * ( 1.0 - c ) );
    c = filmGrade( c );
    vec2 d = vUv - 0.5;
    c *= mix( 1.0, ( 1.0 - smoothstep( 0.2, 0.95, length( d * vec2( 1.0, 0.85 ) ) ) ), vignette );
    // Local mod (FP_VIGNETTE): the first-person view's own soft vignette, for a
    // more cinematic look (the owner, 2026-11-14). An oval the frame's own
    // shape (0 at the middle, 1 in a corner): the middle untouched, darkening
    // from about halfway out, a corner \`fpVignette\` darker at most. A grain
    // of a 255th keeps the long gradient from banding.
    if ( fpVignette > 0.001 ) {
      float vr = length( d * 2.0 ) * 0.70711;
      float vv = smoothstep( fpVignetteShape.x, fpVignetteShape.x + fpVignetteShape.y, vr );
      c *= 1.0 - fpVignette * vv * vv * ( 3.0 - 2.0 * vv );
      c += ( gHash( floor( vUv / sceneTexel ) ) - 0.5 ) / 255.0 * vv;
    }
    // Suppressed: the edges sink toward black, closing in as it gets worse,
    // a little greyer too.
    float sv = suppress * smoothstep( mix( 0.50, 0.12, suppress ), mix( 0.95, 0.60, suppress ), length( d * vec2( 1.0, 0.8 ) ) );
    c = mix( c, vec3( dot( c, vec3( 0.299, 0.587, 0.114 ) ) ), sv * 0.35 );
    c *= 1.0 - 0.96 * sv;
    // The G tunnel: colour goes first (a grey-out), the whole view dims a
    // little, the edges sink to near black, and a faint grain rides the dark.
    if ( gLoad > 0.005 ) {
      float grey = clamp( gLoad * 0.45 + gv * 0.7, 0.0, 1.0 );
      c = mix( c, vec3( dot( c, vec3( 0.299, 0.587, 0.114 ) ) ), grey );
      c *= 1.0 - 0.22 * gLoad;
      c *= 1.0 - 0.97 * pow( gv, 1.4 ) * smoothstep( 0.0, 0.35, gLoad );
      c += ( gHash( floor( vUv / sceneTexel ) + fract( gTime * 3.7 ) * 59.0 ) - 0.5 ) * 0.035 * gv;
    }
    gl_FragColor = vec4( clamp( c, 0.0, 1.0 ), 1.0 );
  }`;

const CURVES = { none: 0, neutral: 1, agx: 2, aces: 3 };

/**
 * The page's post chain. `begin()` before the frame's draws (it binds the
 * scene target), `end()` after them (it draws the screen). `active` false
 * draws nothing of its own: the page renders to the screen as before.
 */
export function createPostFx(renderer, { msaa = false, bloomOn = true, fogOn = true, curve = 'neutral' } = {}) {
  installHeightFog();
  // `suppress` 0..1: the edges dark and blurred (suppression.js sets it).
  const fx = { active: true, bloomOn, fogOn, grade: GRADES.neutral, gradeName: 'neutral', curve: CURVES[curve] ?? 1, suppress: 0 };
  let colorStorage;
  try { colorStorage = globalThis.localStorage; } catch { /* private window */ }
  const colorDefaults = { ...COLOR_DEFAULTS, fpAmount: FP_VIGNETTE.on ? FP_VIGNETTE.strength : 0 };
  const color = fx.color = createColorGrade({ storage: colorStorage, defaults: colorDefaults });
  const size = new THREE.Vector2();
  const halfFloat = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, colorSpace: THREE.NoColorSpace };
  const sceneRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: msaa ? 4 : 0, colorSpace: THREE.NoColorSpace });
  const LEVELS = 4;
  const down = [], up = [];
  for (let i = 0; i < LEVELS; i++) { down.push(new THREE.WebGLRenderTarget(1, 1, halfFloat)); up.push(new THREE.WebGLRenderTarget(1, 1, halfFloat)); }
  const brightRT = new THREE.WebGLRenderTarget(1, 1, halfFloat);
  // Local mod: the frame, shrunk for the suppression's blur (`blurScene`).
  const blurDown = [], blurUp = [];
  for (let i = 0; i < 4; i++) blurDown.push(new THREE.WebGLRenderTarget(1, 1, halfFloat));
  for (let i = 0; i < 2; i++) blurUp.push(new THREE.WebGLRenderTarget(1, 1, halfFloat));
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;
  // Local mod (gfx-lab.js): the world's depth, and the occlusion's targets.
  const gfx = GFX.on;
  if (gfx) sceneRT.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  const gfxDebugRead = typeof location !== 'undefined' && new URLSearchParams(location.search).get('gfxread') === '1';
  const aoFormat = gfxDebugRead ? { ...halfFloat, type: THREE.FloatType } : halfFloat;
  const aoRT = gfx ? new THREE.WebGLRenderTarget(1, 1, aoFormat) : null;
  const aoBlurRT = gfx ? new THREE.WebGLRenderTarget(1, 1, aoFormat) : null;
  // Local mod (GFX.eyes): the metering grid and the eye's state, one pixel
  // ping-ponged frame to frame (r the log exposure, g the frame's log
  // average, b the log target).
  const floatRT = { type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: false, colorSpace: THREE.NoColorSpace,
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
  const meterRT = gfx ? new THREE.WebGLRenderTarget(EYE_GRID, EYE_GRID, { ...floatRT, type: THREE.HalfFloatType }) : null;
  const eyeRT = gfx ? [new THREE.WebGLRenderTarget(1, 1, floatRT), new THREE.WebGLRenderTarget(1, 1, floatRT)] : null;
  let eyeIndex = 0;
  const eyeClock = { last: 0, reset: true, at: new THREE.Vector3(), seen: false, reading: false, readAt: 0 };
  const eyeBuf = new Float32Array(4);

  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const quad = new THREE.Mesh(tri, null);
  quad.frustumCulled = false;
  quadScene.add(quad);
  const mat = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
  const brightMat = mat(BRIGHT, { tSrc: { value: null }, threshold: { value: 0.8 }, knee: { value: 0.25 } });
  const downMat = mat(DOWN, { tSrc: { value: null }, texel: { value: new THREE.Vector2() } });
  const upMat = mat(UP, { tSrc: { value: null }, tBase: { value: null }, texel: { value: new THREE.Vector2() }, radius: { value: 0.8 } });
  const compMat = mat(COMPOSITE, {
    tScene: { value: sceneRT.texture }, tBloom: { value: black }, bloom: { value: 0.5 }, exposure: { value: 1 },
    saturation: { value: 1 }, contrast: { value: 1 }, warmth: { value: 0 }, lift: { value: new THREE.Vector3() },
    gain: { value: new THREE.Vector3(1, 1, 1) }, vignette: { value: 0.25 }, curve: { value: fx.curve }, toneMappingExposure: { value: 1 },
    suppress: { value: 0 }, adsEdge: { value: 0 }, fpVignette: { value: 0 }, sceneTexel: { value: new THREE.Vector2(1, 1) },
    colorStrength: { value: 0 }, colorTone: { value: new THREE.Vector4() },
    colorBalance: { value: new THREE.Vector3() }, colorShadows: { value: new THREE.Vector4() },
    colorHighlights: { value: new THREE.Vector4() }, fpVignetteShape: { value: new THREE.Vector2(0.42, 0.63) },
    gLoad: { value: 0 }, gTime: { value: 0 },
    tBlurNear: { value: black }, tBlurMid: { value: black }, tBlurFar: { value: black },
    scopeA: { value: new THREE.Vector4() }, scopeB: { value: new THREE.Vector4() }, tFocus: { value: black }, scopeMotion: { value: 0 },
    uwFilter: { value: new THREE.Vector4() }, uwFlat: { value: new THREE.Vector4() },
  });
  // Local mod (scope-feel.js): the scope's fixed focus, off the world's depth.
  const focusRT = gfx ? new THREE.WebGLRenderTarget(1, 1, halfFloat) : null;
  const focusMat = gfx ? mat(SCOPE_FOCUS, { tDepth: { value: null }, cam: { value: new THREE.Vector4() },
    focus: { value: new THREE.Vector2() } }) : null;
  let focusFresh = false;
  const meterMat = gfx ? mat(METER, { tSrc: { value: null }, tDepth: { value: null }, cam: { value: new THREE.Vector4() },
    nearCut: { value: 0 } }) : null;
  const adaptMat = gfx ? mat(ADAPT, {
    tMeter: { value: null }, tPrev: { value: null },
    eye: { value: new THREE.Vector4() }, eyeRange: { value: new THREE.Vector4() }, eyeBand: { value: new THREE.Vector4() },
  }) : null;

  const slots = flashSlots();
  const aoMat = gfx ? mat(GFX_AO, {
    tDepth: { value: null }, cam: { value: new THREE.Vector4() }, texel: { value: new THREE.Vector2() },
    aoParams: { value: new THREE.Vector4() }, viewMat: { value: new THREE.Matrix4() }, projMat: { value: new THREE.Matrix4() },
    flashPos: { value: slots.pos }, flashCol: { value: slots.col }, flashInfo: { value: slots.info },
    blastShadows: { value: GFX.blastShadows },
    debugView: { value: Number(new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('gfxdebug')) || 0 },
    water: { value: new THREE.Vector4() }, camWorld: { value: new THREE.Matrix4() },
  }) : null;
  const blurMat = gfx ? mat(GFX_BLUR, { tSrc: { value: null }, dir: { value: new THREE.Vector2() } }) : null;
  const debugMode = Number(new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('gfxdebug')) || 0;
  const applyMat = gfx ? mat(GFX_APPLY, { tSrc: { value: null }, tScene: { value: null }, debugMode: { value: debugMode },
    tVol: { value: black }, volOn: { value: 0 }, volTexel: { value: new THREE.Vector2(1, 1) },
    tDepth: { value: null }, cam: { value: new THREE.Vector4() },
    uw: { value: new THREE.Vector4() }, uwCol: { value: new THREE.Vector4() }, uwCamWorld: { value: new THREE.Matrix4() } }) : null;
  // Local mod (GFX.vol): the fog's march and its blur, half resolution.
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  white.needsUpdate = true;
  const volRT = gfx ? new THREE.WebGLRenderTarget(1, 1, halfFloat) : null;
  const volBlurRT = gfx ? new THREE.WebGLRenderTarget(1, 1, halfFloat) : null;
  const mainVolRT = volRT, mainVolBlurRT = volBlurRT;
  // Local mod (pip-scope.js): the scope's own fog buffers, made on first use.
  let pipVol = null;
  const volCam = () => ({ value: new THREE.Vector4() });
  const volMat = gfx ? mat(GFX_VOL, {
    tDepth: { value: null }, cam: volCam(), camWorld: { value: new THREE.Matrix4() },
    gfxShadowMap: VOLUME.map, gfxShadowMatrix: { value: VOLUME.matrix },
    gfxTerrainMap: VOLUME.tmap, gfxTerrainInfo: { value: VOLUME.terr },
    gfxSunInfo: { value: VOLUME.sun }, gfxSunT: { value: VOLUME.sunT }, gfxFloorT: { value: VOLUME.floorT },
    volTint: { value: new THREE.Color(1, 1, 1) },
    volA: { value: new THREE.Vector4() }, volB: { value: new THREE.Vector4() },
    volC: { value: new THREE.Vector4() }, volD: { value: new THREE.Vector4() },
    sunUV: { value: new THREE.Vector3() }, rays: { value: new THREE.Vector4() },
    groundA: { value: new THREE.Vector4() }, groundB: { value: new THREE.Vector4() }, groundPix: { value: 0.001 },
    groundTint: { value: new THREE.Color(1, 1, 1) },
    fogNF: { value: new THREE.Vector3(0, 0, 1) },
    cloudA: { value: new THREE.Vector4() }, cloudB: { value: new THREE.Vector4() },
    cloudC: { value: new THREE.Vector4() }, cloudD: { value: new THREE.Vector4() },
    cloudTint: { value: new THREE.Color(1, 1, 1) },
  }) : null;
  const _sunAt = new THREE.Vector3();
  const _camFwd = new THREE.Vector3();
  const volBlurMat = gfx ? mat(VOL_BLUR, { tDepth: { value: null }, cam: volCam(), tSrc: { value: null }, dir: { value: new THREE.Vector2() } }) : null;
  const volClock = { start: performance.now() };
  const copyMat = gfx ? mat(GFX_COPY, { tSrc: { value: null }, tEye: { value: black }, eyeOn: { value: 0 } }) : null;
  // Local mod (MOTION_BLUR): the smear, into the scratch frame, then copied back.
  const blurMotionMat = gfx ? mat(MOTION_BLUR_FRAG, {
    tScene: { value: null }, tDepth: { value: null }, invViewProj: { value: new THREE.Matrix4() },
    prevViewProj: { value: new THREE.Matrix4() }, cam: { value: new THREE.Vector4() }, nearFade: { value: new THREE.Vector2() },
  }) : null;
  if (blurMotionMat) blurMotionMat.defines = { SAMPLES: MOTION_BLUR.samples };
  const motion = { prev: new THREE.Matrix4(), have: false, zoom: 1, pos: new THREE.Vector3(), quat: new THREE.Quaternion(),
    _vp: new THREE.Matrix4(), _p: new THREE.Vector3(), _q: new THREE.Quaternion(), _s: new THREE.Vector3() };
  const gfxFrameRT = gfx ? new THREE.WebGLRenderTarget(1, 1, halfFloat) : null;

  const blit = (material, target) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  };
  let w = 0, h = 0, prevTarget = null;
  /** Round 8 (features/bot-performance-plan): the bloom's first level is the
   *  frame shrunk by `fx.bloomShift` (1: half) and its chain `fx.bloomLevels`
   *  deep (at most `LEVELS`), settable while the page runs. */
  fx.bloomShift = 1;
  fx.bloomLevels = LEVELS;
  let bloomSized = null;
  function sizeBloom() {
    const shift = Math.max(1, Math.min(4, fx.bloomShift | 0));
    bloomSized = `${w}x${h}:${shift}`;
    let bw = Math.max(1, w >> shift), bh = Math.max(1, h >> shift);
    brightRT.setSize(bw, bh);
    for (let i = 0; i < LEVELS; i++) {
      bw = Math.max(1, bw >> 1); bh = Math.max(1, bh >> 1);
      down[i].setSize(bw, bh);
      up[i].setSize(i === 0 ? brightRT.width : down[i - 1].width, i === 0 ? brightRT.height : down[i - 1].height);
    }
  }
  function resize() {
    renderer.getDrawingBufferSize(size);
    if (size.x === w && size.y === h) return;
    w = size.x; h = size.y;
    sceneRT.setSize(w, h);
    sizeBloom();
    blurDown.forEach((t, i) => t.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
    blurUp.forEach((t, i) => t.setSize(Math.max(1, w >> (i + 2)), Math.max(1, h >> (i + 2))));
    aoRT?.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    gfxFrameRT?.setSize(w, h);
    aoBlurRT?.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));

  }

  /**
   * Local mod (gfx-lab.js): after the world is drawn and before the
   * first-person pass clears the depth, the occlusion and the blasts'
   * shadows, multiplied into the frame.
   */
  /** Local mod (scope-feel.js): through a sniper scope, how soft the world
   *  is by its distance, read off its depth before the first-person pass
   *  clears it. */
  /** Local mod (underwater.js): whether the depth-reading pass runs, which
   *  then draws the water's surface from below itself. */
  fx.depthPass = () => fx.active && !!sceneRT.depthTexture;
  fx.scopeFocus = (camera) => {
    const sc = fx.scope;
    // `far` 0: the focus is off (scope-feel.js `focus.on`), no depth pass.
    if (!fx.active || !gfx || !focusMat || !sc || !(sc.share > 0.01) || !(sc.far > 0) || !camera?.isPerspectiveCamera) return;
    const target = renderer.getRenderTarget();
    const qw = Math.max(1, sceneRT.width >> 2), qh = Math.max(1, sceneRT.height >> 2);
    if (focusRT.width !== qw || focusRT.height !== qh) focusRT.setSize(qw, qh);
    const u = focusMat.uniforms;
    u.tDepth.value = sceneRT.depthTexture;
    u.cam.value.set(camera.near, camera.far, camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
    u.focus.value.set(sc.near, sc.far);
    blit(focusMat, focusRT);
    renderer.setRenderTarget(target);
    focusFresh = true;
  };

  // Local mod: `split` (map.html, when the effects are drawn after the world,
  // `drawLateFx`): this pass lays only the occlusion on the world, and
  // `afterLate` lays the fog and the eye over the world AND the effects. The
  // effects (bullet holes, smoke, plumes, rocket trails) took no ground fog
  // while the fog went on with the occlusion before them (the owner,
  // 2026-11-16: "smoke and bullet hole textures ... are not affected by the
  // ground fog"). The fog is read off the solid world's depth, which the
  // effects do not write, so a hole on a wall takes the wall's own fog.
  let pendingLate = false;
  fx.afterWorld = (camera, { split = false } = {}) => {
    pendingLate = false;
    if (!fx.active || !gfx || !camera?.isPerspectiveCamera) return;
    const eyes = GFX.eyes.on;
    const vol = !!GFX.vol?.on && VOLUME.ready;
    const under = UNDERWATER.under;
    if (!GFX.apply && !eyes && !vol && !under) { meterEyes(camera, null); return; }
    // The frame's own target, taken before any pass: `blit` leaves the
    // renderer on the last target it drew, and the fog's march draws into
    // its own. Read after it, the frame went into the fog's buffer and the
    // weapon and the effects after it, and the screen kept the bare world.
    const target = renderer.getRenderTarget();
    // The fog's march off the world's depth, before anything else is drawn.
    if (vol) volumePass(camera);
    if (split) {
      // Local mod (2026-11-21): the occlusion AND the fog on the world here,
      // before the late effects, which take the ground fog in their own
      // shaders, to their own distance (GROUND_FOG_FX); only the eye after.
      // Laid over them from the world's depth, a plume took the fog of the
      // ground behind it. (2026-11-16 had the fog after them, for the
      // effects' sake; this keeps that and fixes the depth.)
      pendingLate = eyes;
      fx.lateGroundFog = vol && GFX.ground.density > 0;
      if (GFX.apply || vol || under) finishFrame(camera, target, { ao: GFX.apply, fog: vol, eyes: false });
      else renderer.setRenderTarget(target);
      return;
    }
    fx.lateGroundFog = false;
    finishFrame(camera, target, { ao: GFX.apply, fog: vol, eyes });
  };

  /** The second half of a split `afterWorld`: the fog and the eye, after the
   *  late effects are drawn. */
  fx.afterLate = (camera) => {
    if (!pendingLate) return;
    pendingLate = false;
    if (!fx.active || !gfx || !camera?.isPerspectiveCamera) return;
    finishFrame(camera, renderer.getRenderTarget(), { ao: false, fog: false, eyes: GFX.eyes.on });
  };
  /** Local mod: the ground fog on or off in the fog chunk, around the late
   *  effects' draw (map.html `drawLateFx`). */
  fx.lateFog = on => { GROUND_FOG_FX.b.y = on && fx.lateGroundFog ? 1 : 0; };
  /** Local mod (features/blast-effects): the world's depth as it stands, for
   *  the late effects to read (blast-flame.js and blast-volume.js stop their
   *  rays at it, so a wreck's hull hides the flames behind and inside it).
   *  The frame's own depth texture is attached to the target they draw into
   *  (a feedback loop when the frame has no MSAA), so it is copied, one blit,
   *  into a texture of its own. Only off the frame's target: another one (the
   *  scope's picture) answers null and the effects draw as before. */
  let lateDepthRT = null;
  let lateDepthBroken = false, lateDepthChecked = false;
  fx.lateDepth = () => {
    if (lateDepthBroken || !fx.active || !sceneRT.depthTexture) return null;
    const target = renderer.getRenderTarget();
    if (target !== sceneRT) return null;
    // With MSAA the frame draws into renderbuffers and three resolves its
    // depth into the texture after each pass: the texture is the world's and
    // bound to nothing being drawn, so it is read as it is.
    if (sceneRT.samples > 0) return sceneRT.depthTexture;
    const w = sceneRT.width, h = sceneRT.height;
    if (!lateDepthRT) {
      lateDepthRT = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true });
      lateDepthRT.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    } else if (lateDepthRT.width !== w || lateDepthRT.height !== h) lateDepthRT.setSize(w, h);
    renderer.setRenderTarget(lateDepthRT);
    const gl = renderer.getContext();
    const src = renderer.properties.get(sceneRT), dst = renderer.properties.get(lateDepthRT);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src.__webglFramebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dst.__webglFramebuffer);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    // Both back as three left them (it thinks lateDepthRT's is bound).
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.__webglFramebuffer);
    // Checked once (getError waits on the GPU): a blit refused shows on the
    // first copy.
    if (!lateDepthChecked && (lateDepthChecked = true) && gl.getError() !== gl.NO_ERROR) {
      lateDepthBroken = true;
      console.warn('post-fx: the late effects\' depth copy failed; they draw without it');
    }
    renderer.setRenderTarget(target);
    return lateDepthBroken ? null : lateDepthRT.depthTexture;
  };
  fx.lateGroundFog = false;
  fx.sceneFog = null;

  /** One pass over the frame: the occlusion (`ao`), the fog (`fog`), into the
   *  scratch frame and back, through the eye (`eyes`). */
  function finishFrame(camera, target, { ao, fog, eyes }) {
    if (ao) applyGfx(camera);
    else applyMat.uniforms.tSrc.value = white;
    applyMat.uniforms.tScene.value = sceneRT.texture;
    applyMat.uniforms.tVol.value = fog ? volRT.texture : black;
    applyMat.uniforms.volOn.value = fog ? (GFX.vol.debug ? 2 : 1) : 0;
    if (fog) applyMat.uniforms.volTexel.value.set(1 / volRT.width, 1 / volRT.height);
    // Local mod (underwater.js): the eye under the sea, off the same depth.
    const under = UNDERWATER.under && !!sceneRT.depthTexture;
    if (fog || under) {
      applyMat.uniforms.tDepth.value = sceneRT.depthTexture;
      applyMat.uniforms.cam.value.set(camera.near, camera.far, camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
    }
    const uw = applyMat.uniforms;
    if (under) {
      camera.updateMatrixWorld();
      uw.uw.value.set(1, UNDERWATER.depth, UNDERWATER.density * UNDERWATER.densityScale, (performance.now() / 1000) % 1000);
      uw.uwCol.value.set(...UNDERWATER.colour, UNDERWATER.dim);
      uw.uwCamWorld.value.copy(camera.matrixWorld);
    } else uw.uw.value.x = 0;
    blit(applyMat, gfxFrameRT);
    if (eyes) meterEyes(camera, gfxFrameRT.texture);
    // Back onto the frame, through the eye.
    copyMat.uniforms.tSrc.value = gfxFrameRT.texture;
    copyMat.uniforms.tEye.value = eyes ? eyeRT[eyeIndex].texture : black;
    copyMat.uniforms.eyeOn.value = eyes ? 1 : 0;
    // Without a clear: the quad covers the frame, and the passes after this
    // one (the cockpit's glass, map.html `drawCockpitGlass`) test against
    // the world's depth, which a clear would wipe.
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    blit(copyMat, target);
    renderer.autoClear = autoClear;
  }

  /** Local mod (GFX.eyes): meter this frame's world and ease the eye. A jump
   *  of the camera (a spawn, a seat change across the map, the death cam)
   *  sets the eye at once, as does switching it on. */
  function meterEyes(camera, frame) {
    const e = GFX.eyes;
    const now = performance.now() / 1000;
    if (!e.on || !frame) { eyeClock.reset = true; eyeClock.last = now; return; }
    const dt = Math.min(0.1, Math.max(0, now - (eyeClock.last || now)));
    eyeClock.last = now;
    const pos = camera.getWorldPosition(new THREE.Vector3());
    if (!eyeClock.seen || pos.distanceTo(eyeClock.at) > 25) eyeClock.reset = true;
    eyeClock.at.copy(pos);
    eyeClock.seen = true;
    meterMat.uniforms.tSrc.value = frame;
    // Seated in a vehicle's first-person view (map.html eyeNear): the
    // interior out of the reading (the METER pass).
    meterMat.uniforms.tDepth.value = sceneRT.depthTexture;
    meterMat.uniforms.cam.value.set(camera.near, camera.far, camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
    meterMat.uniforms.nearCut.value = fx.eyeNear > 0 ? fx.eyeNear : 0;
    blit(meterMat, meterRT);
    const prev = eyeRT[eyeIndex];
    eyeIndex ^= 1;
    const a = adaptMat.uniforms;
    a.tMeter.value = meterRT.texture;
    a.tPrev.value = prev.texture;
    a.eye.value.set(Math.log(e.key * lightLevel()), e.strength, dt, eyeClock.reset ? 1 : 0);
    a.eyeRange.value.set(Math.log(e.min), Math.log(e.max), e.dark, e.light);
    a.eyeBand.value.set(e.low, e.high, e.hold, 0);
    blit(adaptMat, eyeRT[eyeIndex]);
    eyeClock.reset = false;
    // The tuner's readout, a few times a second, without stalling the frame.
    if (GFX.tune && !eyeClock.reading && now - eyeClock.readAt > 0.25 && renderer.readRenderTargetPixelsAsync) {
      eyeClock.reading = true;
      eyeClock.readAt = now;
      renderer.readRenderTargetPixelsAsync(eyeRT[eyeIndex], 0, 0, 1, 1, eyeBuf).then(() => {
        e.state.exposure = Math.exp(eyeBuf[0]);
        e.state.average = Math.exp(eyeBuf[1]);
        e.state.target = Math.exp(eyeBuf[2]);
      }, () => {}).finally(() => { eyeClock.reading = false; });
    }
  }

  function applyGfx(camera) {
    const u = aoMat.uniforms;
    u.tDepth.value = sceneRT.depthTexture;
    camera.updateMatrixWorld();
    u.cam.value.set(camera.near, camera.far, camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
    u.texel.value.set(1 / Math.max(1, w), 1 / Math.max(1, h));
    u.aoParams.value.set(GFX.ao.radius, GFX.ao.strength, GFX.ao.far, GFX.ao.on ? 1 : 0);
    u.blastShadows.value = GFX.blastShadows;
    u.viewMat.value.copy(camera.matrixWorldInverse);
    u.projMat.value.copy(camera.projectionMatrix);
    // The sea's level (`fx.waterLevel`, the page's), or off.
    const sea = typeof fx.waterLevel === 'function' ? fx.waterLevel() : null;
    u.water.value.set(Number.isFinite(sea) ? sea : 0, camera.matrixWorld.elements[13], Number.isFinite(sea) ? 1 : 0, 0);
    u.camWorld.value.copy(camera.matrixWorld);
    blit(aoMat, aoRT);
    blurMat.uniforms.tSrc.value = aoRT.texture;
    blurMat.uniforms.dir.value.set(1 / aoRT.width, 0);
    blit(blurMat, aoBlurRT);
    blurMat.uniforms.tSrc.value = aoBlurRT.texture;
    blurMat.uniforms.dir.value.set(0, 1 / aoRT.height);
    blit(blurMat, aoRT);
    applyMat.uniforms.tSrc.value = aoRT.texture;
  }

  /** Local mod (GFX.vol): march the fog into `volRT`, then blur it there. */
  // Local mod (pip-scope.js): `into` another view's depth and fog buffers
  // (`fx.fogInto`), the scope's: `{ depth, w, h, rt, blur }`, at its own size.
  function volumePass(camera, into = null) {
    const v = GFX.vol;
    const volRT = into?.rt ?? mainVolRT, volBlurRT = into?.blur ?? mainVolBlurRT;
    const depth = into?.depth ?? sceneRT.depthTexture;
    // The fog's own resolution (`GFX.volResolution`): 'full' the frame's,
    // 'half' half of it, 'auto' the frame's halved until it holds about 300k
    // pixels (half of 1280x720, an eighth of a 4000x2600 retina frame), so its
    // cost holds near +2 ms at 32 steps however large the screen. The depth-
    // aware upsample (GFX_APPLY \`volAt\`) keeps its edges at the frame's.
    const mode = GFX.volResolution;
    const shift = into ? 1 : mode === 'full' ? 0 : mode === 'half' ? 1
      : Math.max(1, Math.ceil(Math.log2(Math.sqrt(w * h / 300000))));
    const vw = Math.max(1, (into?.w ?? w) >> shift), vh = Math.max(1, (into?.h ?? h) >> shift);
    if (volRT.width !== vw || volRT.height !== vh) { volRT.setSize(vw, vh); volBlurRT.setSize(vw, vh); }
    camera.updateMatrixWorld();
    const camVec = [camera.near, camera.far, camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]];
    const u = volMat.uniforms;
    u.tDepth.value = depth;
    u.cam.value.set(...camVec);
    u.camWorld.value.copy(camera.matrixWorld);
    u.volTint.value.setRGB(...v.tint);
    u.volA.value.set(v.density, v.shafts, v.glow, v.sky);
    u.volB.value.set(v.bottom, v.top, v.fade, v.range);
    u.volC.value.set(v.steps, v.patchiness, (performance.now() - volClock.start) / 1000, v.patchSize);
    u.volD.value.set(VOLUME.shadowOn ? 1 : 0, VOLUME.terrainOn ? 1 : 0, v.absorption, VOLUME.groundAtEye);
    // The sun on screen: far out along its way from the eye, projected. Its
    // weight falls off as it leaves the frame, and is 0 behind the eye.
    const sun = VOLUME.sun;
    _sunAt.set(sun.x, sun.y, sun.z).multiplyScalar(5000).add(camera.position);
    camera.getWorldDirection(_camFwd);
    const facing = _camFwd.x * sun.x + _camFwd.y * sun.y + _camFwd.z * sun.z;
    _sunAt.project(camera);
    const off = Math.max(Math.abs(_sunAt.x), Math.abs(_sunAt.y));
    const onScreen = facing > 0 ? Math.max(0, Math.min(1, (1.8 - off) / 0.9)) : 0;
    u.sunUV.value.set(_sunAt.x * 0.5 + 0.5, _sunAt.y * 0.5 + 0.5, onScreen);
    u.rays.value.set(v.rays, v.rayLength, v.rayDecay, camera.aspect);
    // The ground fog (GFX.ground), its heights over the level's base.
    const gf = GFX.ground;
    u.groundA.value.set(Math.max(0, gf.density), VOLUME.base + gf.bottom, VOLUME.base + gf.top, gf.soft);
    u.groundB.value.set(gf.billows, gf.billowSize, gf.light, gf.far);
    u.groundTint.value.setRGB(...gf.tint);
    // The distance fog the ground fog gives way to (fx.sceneFog, map.html).
    const sf = fx.sceneFog?.() ?? null;
    if (sf && Number.isFinite(sf.near) && Number.isFinite(sf.far)) u.fogNF.value.set(sf.near, sf.far, GFX.fog?.amount ?? 1);
    else u.fogNF.value.set(0, 0, 1);
    // The same layer for the late effects (GROUND_FOG_FX, the fog chunk):
    // its light as the pass lights it, at an average sun phase.
    const ga = GROUND_FOG_FX.a, gb = GROUND_FOG_FX.b, gl = GROUND_FOG_FX.light;
    ga.x = u.groundA.value.x; ga.y = u.groundA.value.y; ga.z = u.groundA.value.z; ga.w = u.groundA.value.w;
    gb.x = gf.far;
    const fl = VOLUME.floorT, st = VOLUME.sunT;
    const lit = c => Math.pow(Math.min(1.4, Math.max(0, c)), 2.2) * gf.light;
    gl.x = gf.tint[0] * lit(2 * ((fl?.x ?? 1) + (st?.x ?? 1) * 0.35));
    gl.y = gf.tint[1] * lit(2 * ((fl?.y ?? 1) + (st?.y ?? 1) * 0.35));
    gl.z = gf.tint[2] * lit(2 * ((fl?.z ?? 1) + (st?.z ?? 1) * 0.35));
    // One texel of the fog's buffer, as an angle: the billows' footprint.
    u.groundPix.value = 2 / (camera.projectionMatrix.elements[5] * vh);
    // Local mod (GFX.clouds): the high haze and the clouds, heights over the
    // level's base, drifting with the wind (m/s, from the compass bearing).
    const cl = GFX.clouds;
    if (cl) {
      const t = (performance.now() - volClock.start) / 1000;
      const wr = (cl.windDir ?? 0) * Math.PI / 180;
      u.cloudA.value.set(Math.max(0, cl.haze), VOLUME.base + cl.bottom, VOLUME.base + Math.max(cl.top, cl.bottom + 1), cl.soft);
      u.cloudB.value.set(Math.max(0, Math.min(1, cl.coverage)), Math.max(0, cl.density), cl.size, cl.detail);
      u.cloudC.value.set(cl.light, cl.shade, cl.far, Math.max(4, Math.min(64, cl.steps | 0)));
      u.cloudD.value.set(-Math.sin(wr) * cl.wind * t, Math.cos(wr) * cl.wind * t, cl.on === false ? 0 : 1, cl.soften ?? 0.5);
      u.cloudTint.value.setRGB(...cl.tint);
    } else u.cloudD.value.z = 0;
    blit(volMat, volRT);
    const b = volBlurMat.uniforms;
    b.tDepth.value = depth;
    b.cam.value.set(...camVec);
    b.tSrc.value = volRT.texture;
    b.dir.value.set(1 / volRT.width, 0);
    blit(volBlurMat, volBlurRT);
    b.tSrc.value = volBlurRT.texture;
    b.dir.value.set(0, 1 / volRT.height);
    blit(volBlurMat, volRT);
  }
  /** Local mod: the frame down to a sixteenth and back up to a quarter, the
   *  bloom's own dual filter. Only while the suppression shows. */
  function blurScene() {
    let src = sceneRT;
    for (const target of blurDown) {
      downMat.uniforms.tSrc.value = src.texture;
      downMat.uniforms.texel.value.set(0.5 / src.width, 0.5 / src.height);
      blit(downMat, target);
      src = target;
    }
    upMat.uniforms.tBase.value = black;
    upMat.uniforms.radius.value = 1;
    for (let i = blurUp.length - 1; i >= 0; i--) {
      upMat.uniforms.tSrc.value = src.texture;
      upMat.uniforms.texel.value.set(0.5 / src.width, 0.5 / src.height);
      blit(upMat, blurUp[i]);
      src = blurUp[i];
    }
  }

  /** The look for a level (by its name) and the height fog's base (the
   *  ground's height there, m). */
  fx.setLevel = (levelName, baseHeight = 0, mod = 'bf1942') => {
    color.setLevel(levelName, mod);
    fx.gradeName = gradeFor(levelName);
    fx.grade = GRADES[fx.gradeName];
    const f = isBerlin(levelName) ? fx.grade.fog : { ...fx.grade.fog, density: 0 };
    HEIGHT_FOG.a.x = fx.fogOn ? f.density : 0;
    HEIGHT_FOG.a.y = baseHeight;
    HEIGHT_FOG.a.z = f.falloff;
    HEIGHT_FOG.b.x = f.smoke;
    HEIGHT_FOG.b.y = f.scale;
    HEIGHT_FOG.b.z = f.max;
    HEIGHT_FOG.b.w = fx.fogOn && f.density > 0 ? 1 : 0;
  };

  fx.begin = () => {
    HEIGHT_FOG.c.x = GFX.on ? Math.max(0, Math.min(1, GFX.fog.amount ?? 1)) : 1;
    if (!fx.active) return;
    resize();
    prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(sceneRT);
  };

  // Local mod (FP_VIGNETTE): the first-person vignette, eased toward
  // `fx.fpView` (the page sets it: true in a first-person view).
  let fpVigNow = 0, fpVigAt = performance.now();
  fx.end = (time = performance.now() / 1000) => {
    if (!fx.active) return;
    {
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0, (now - fpVigAt) / 1000));
      fpVigAt = now;
      const lens = color.bypass ? colorDefaults : color.settings;
      // Local mod (mg42-hold.js `MG42_FEEL`): more of it while a carried MG
      // 42 fires (`fx.fpVignetteExtra`, the page sets it).
      const want = fx.fpView ? Math.min(1, lens.fpAmount + Math.max(0, fx.fpVignetteExtra || 0)) : 0;
      fpVigNow += (want - fpVigNow) * (1 - Math.exp(-dt / FP_VIGNETTE.ease));
    }
    HEIGHT_FOG.a.w = time;
    const g = fx.grade;
    let bloomTex = black;
    if (fx.bloomOn && g.bloom > 0) {
      if (bloomSized !== `${w}x${h}:${Math.max(1, Math.min(4, fx.bloomShift | 0))}`) sizeBloom();
      const levels = Math.max(1, Math.min(LEVELS, fx.bloomLevels | 0));
      brightMat.uniforms.tSrc.value = sceneRT.texture;
      brightMat.uniforms.threshold.value = g.bloomThreshold * (gfx ? GFX.bloomThreshold : 1);
      blit(brightMat, brightRT);
      let src = brightRT;
      for (let i = 0; i < levels; i++) {
        downMat.uniforms.tSrc.value = src.texture;
        downMat.uniforms.texel.value.set(0.5 / src.width, 0.5 / src.height);
        blit(downMat, down[i]);
        src = down[i];
      }
      // Up: each level the one below added in, back to the bright pass's size.
      for (let i = levels - 1; i >= 0; i--) {
        const base = i === 0 ? brightRT : down[i - 1];
        upMat.uniforms.tSrc.value = src.texture;
        upMat.uniforms.tBase.value = base.texture;
        upMat.uniforms.texel.value.set(0.5 / src.width, 0.5 / src.height);
        upMat.uniforms.radius.value = g.bloomRadius;
        blit(upMat, up[i]);
        src = up[i];
      }
      bloomTex = src.texture;
    }
    const u = compMat.uniforms;
    const sc = fx.scope && fx.scope.share > 0.01 ? fx.scope : null;
    if (fx.suppress > 0.02 || (fx.gLoad || 0) > 0.02 || sc) {
      blurScene();
      u.tBlurNear.value = blurDown[1].texture;
      u.tBlurMid.value = blurDown[2].texture;
      u.tBlurFar.value = blurUp[0].texture;
    }
    u.tBloom.value = bloomTex;
    u.bloom.value = g.bloom * (gfx ? GFX.bloomGain : 1);
    u.exposure.value = g.exposure;
    u.saturation.value = g.saturation;
    u.contrast.value = g.contrast;
    u.warmth.value = g.warmth;
    u.lift.value.set(...g.lift);
    u.gain.value.set(...g.gain);
    const correction = color.settings;
    const lens = color.bypass ? colorDefaults : correction;
    u.vignette.value = Math.min(1, g.vignette * lens.vignette);
    u.fpVignetteShape.value.set(lens.fpRadius, lens.fpSoftness);
    u.colorStrength.value = color.bypass ? 0 : correction.strength;
    u.colorTone.value.set(correction.exposure, correction.contrast, correction.saturation, correction.vibrance);
    u.colorBalance.value.set(correction.warmth, correction.tint, correction.fade);
    // Hex colors are display values, not THREE.Color's auto-linearized RGB.
    const shadow = parseInt(correction.shadowColor.slice(1), 16);
    const highlight = parseInt(correction.highlightColor.slice(1), 16);
    u.colorShadows.value.set((shadow >> 16) / 255, ((shadow >> 8) & 255) / 255, (shadow & 255) / 255, correction.shadows);
    u.colorHighlights.value.set((highlight >> 16) / 255, ((highlight >> 8) & 255) / 255, (highlight & 255) / 255, correction.highlights);
    u.curve.value = fx.curve;
    u.suppress.value = Math.max(0, Math.min(1, fx.suppress || 0));
    // Local mod: a pilot's G, its own soft tunnel in the same pass
    // (cockpit-motion.js; `gTunnel` in the composite).
    u.gLoad.value = Math.max(0, Math.min(1, fx.gLoad || 0));
    u.gTime.value = performance.now() / 1000 % 1000;
    u.adsEdge.value = Math.max(0, Math.min(1, fx.adsEdge || 0));
    u.fpVignette.value = fpVigNow;
    if (sc) {
      u.scopeA.value.set(sc.share, sc.cx, sc.cy, sc.r);
      u.scopeB.value.set(sc.distort ?? 0, sc.chroma ?? 0, sc.edge ?? 0, focusFresh ? 1 : 0);
      u.tFocus.value = focusFresh ? focusRT.texture : black;
      u.scopeMotion.value = Math.max(0, Math.min(1, sc.motion || 0));
    } else { u.scopeA.value.set(0, 0.5, 0.5, 1); u.scopeMotion.value = 0; }
    focusFresh = false;
    u.sceneTexel.value.set(1 / Math.max(1, w), 1 / Math.max(1, h));
    // Local mod (underwater.js): with the depth pass, a light filter over
    // the frame (the weapon in it); without, the whole look, flat.
    if (UNDERWATER.under) {
      const deep = !!sceneRT.depthTexture;
      const fade = Math.exp(-UNDERWATER.depth * UNDERWATER.dim);
      u.uwFilter.value.set(...UNDERWATER.filter, deep ? 0.45 : 1);
      u.uwFlat.value.set(...UNDERWATER.colour.map(c => c * fade), deep ? 0 : 0.5);
    } else u.uwFilter.value.w = 0;
    blit(compMat, prevTarget);
  };

  /** Debug (`?gfxread=1`): a column of a gfx target's texels, rgba. */
  fx.gfxColumn = (which = 'ao', x = 0.5, step = 8) => {
    const rt = { ao: aoRT, blur: aoBlurRT }[which];
    if (!rt || !gfxDebugRead) return null;
    const out = [];
    const buf = new Float32Array(4);
    const px = Math.floor(rt.width * x);
    for (let y = rt.height - 1; y >= 0; y -= step) {
      renderer.readRenderTargetPixels(rt, px, y, 1, 1, buf);
      out.push([y, ...[...buf].map(v => +v.toFixed(3))]);
    }
    return { w: rt.width, h: rt.height, out };
  };

  /**
   * Local mod (pip-scope.js): the ground fog and the light shafts laid on
   * another view, the PiP scope's: `src` a target with a depth texture (the
   * world drawn through `camera`), `out` a target of its size. Its fog is
   * marched at half its size. False when there is no fog to lay (the lab off,
   * the fog off): the caller shows `src` as it is.
   */
  fx.fogInto = (camera, src, out) => {
    if (!fx.active || !gfx || !GFX.vol?.on || !VOLUME.ready || !src?.depthTexture || !out) return false;
    pipVol ??= { rt: new THREE.WebGLRenderTarget(1, 1, halfFloat), blur: new THREE.WebGLRenderTarget(1, 1, halfFloat) };
    const was = renderer.getRenderTarget();
    try {
      volumePass(camera, { depth: src.depthTexture, w: src.width, h: src.height, rt: pipVol.rt, blur: pipVol.blur });
      const u = applyMat.uniforms;
      u.tSrc.value = white;
      u.tScene.value = src.texture;
      u.tVol.value = pipVol.rt.texture;
      u.volOn.value = GFX.vol.debug ? 2 : 1;
      u.volTexel.value.set(1 / pipVol.rt.width, 1 / pipVol.rt.height);
      u.tDepth.value = src.depthTexture;
      u.cam.value.set(camera.near, camera.far, camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
      blit(applyMat, out);
    } finally {
      renderer.setRenderTarget(was);
    }
    return true;
  };

  /**
   * Local mod (MOTION_BLUR): the camera's motion blur over the frame drawn so
   * far (the world, its fog and its effects), before the cockpit glass and
   * the first-person weapon. `cut` true leaves this frame sharp (a respawn,
   * a teleport, a seat change); a big jump is taken as one too.
   */
  /** Test reading: frames seen, blurred, cut, and the last frame's turn (rad). */
  fx.motionStats = { frames: 0, runs: 0, cuts: 0, turn: 0 };
  fx.motionBlur = (camera, { cut = false, seated = true } = {}) => {
    const level = MOTION_BLUR.override ?? MOTION_BLUR.level;
    if (!camera?.isPerspectiveCamera) return;
    camera.updateMatrixWorld();
    const vp = motion._vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    camera.matrixWorld.decompose(motion._p, motion._q, motion._s);
    // A zoom (a scope raised, a sight, the aim's field of view easing) is a
    // cut too: reprojected, it smeared the view outward from its middle.
    const zoom = camera.projectionMatrix.elements[5];
    const jumped = motion.have && (motion._p.distanceTo(motion.pos) > MOTION_BLUR.cutMove
      || motion._q.angleTo(motion.quat) > MOTION_BLUR.cutTurn
      || Math.abs(zoom - motion.zoom) > motion.zoom * 0.02);
    const run = level > 0 && fx.active && !!blurMotionMat && !!sceneRT.depthTexture && motion.have && !cut && !jumped;
    fx.motionStats.frames++;
    if (cut || jumped) fx.motionStats.cuts++;
    if (motion.have) fx.motionStats.turn = +motion._q.angleTo(motion.quat).toFixed(4);
    if (run) {
      fx.motionStats.runs++;
      const u = blurMotionMat.uniforms;
      u.tScene.value = sceneRT.texture;
      u.tDepth.value = sceneRT.depthTexture;
      u.invViewProj.value.copy(vp).invert();
      u.prevViewProj.value.copy(motion.prev);
      u.cam.value.set(camera.near, camera.far, MOTION_BLUR.shutter[level] ?? 0.5, MOTION_BLUR.maxLen[level] ?? 0.03);
      const near = seated ? MOTION_BLUR.near : MOTION_BLUR.nearOnFoot;
      u.nearFade.value.set(near[0], near[1]);
      const target = renderer.getRenderTarget();
      const autoClear = renderer.autoClear;
      try {
        blit(blurMotionMat, gfxFrameRT);
        copyMat.uniforms.tSrc.value = gfxFrameRT.texture;
        copyMat.uniforms.tEye.value = black;
        copyMat.uniforms.eyeOn.value = 0;
        // Without a clear: the passes after this test against the world's depth.
        renderer.autoClear = false;
        blit(copyMat, target);
      } finally {
        renderer.autoClear = autoClear;
        renderer.setRenderTarget(target);
      }
    }
    motion.prev.copy(vp);
    motion.pos.copy(motion._p);
    motion.quat.copy(motion._q);
    motion.zoom = zoom;
    motion.have = true;
  };

  fx.dispose = () => {
    pipVol?.rt.dispose(); pipVol?.blur.dispose();
    for (const t of [sceneRT, brightRT, ...down, ...up, ...blurDown, ...blurUp, aoRT, aoBlurRT, gfxFrameRT, meterRT, ...(eyeRT ?? []), volRT, volBlurRT, focusRT]) t?.dispose();
    for (const m of [brightMat, downMat, upMat, compMat, aoMat, blurMat, applyMat, copyMat, meterMat, adaptMat, volMat, volBlurMat]) m?.dispose();
    tri.dispose();
  };
  return fx;
}

/** The page's choice from its URL: `?fx=0` off, `?fx=nobloom` / `?fx=nofog`,
 *  `?tonemap=neutral|agx|aces|none`. */
export function postFxOptions(params) {
  const v = (params.get('fx') ?? '').toLowerCase();
  return {
    enabled: !(v === '0' || v === 'off' || v === 'false'),
    bloomOn: !v.includes('nobloom'),
    fogOn: !v.includes('nofog'),
    curve: (params.get('tonemap') ?? 'neutral').toLowerCase(),
  };
}
