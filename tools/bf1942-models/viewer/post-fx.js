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

import * as THREE from 'three';

// --------------------------------------------------------------------------
// Height fog: three's fog chunks, patched at import (before any program
// links). Its uniforms ride on every built-in shader's uniform table as plain
// objects, which `UniformsUtils.clone` shares rather than copies, so one write
// a frame reaches every material.
// --------------------------------------------------------------------------

/** `a`: density (per metre at the base), base height (m), falloff (m), time
 *  (s). `b`: smoke amount (0..1), smoke scale (per metre), the most the
 *  height fog may cover (0..1), on (1) or off (0). */
export const HEIGHT_FOG = { a: { x: 0, y: 0, z: 8, w: 0 }, b: { x: 0, y: 0.05, z: 0.85, w: 0 } };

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
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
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
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`;
  for (const lib of Object.values(THREE.ShaderLib)) {
    if (!lib?.uniforms || !('fogColor' in lib.uniforms)) continue;
    lib.uniforms.heightFogA = { value: HEIGHT_FOG.a };
    lib.uniforms.heightFogB = { value: HEIGHT_FOG.b };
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

/** The look a level gets from its name. */
export function gradeFor(levelName = '') {
  const n = String(levelName).toLowerCase();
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

const BRIGHT = `
  uniform sampler2D tSrc; uniform float threshold; uniform float knee; varying vec2 vUv;
  void main() {
    vec3 c = texture2D( tSrc, vUv ).rgb;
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

const COMPOSITE = `
  #include <common>
  #include <tonemapping_pars_fragment>
  uniform sampler2D tScene; uniform sampler2D tBloom;
  uniform float bloom; uniform float exposure; uniform float saturation; uniform float contrast;
  uniform float warmth; uniform vec3 lift; uniform vec3 gain; uniform float vignette; uniform int curve;
  uniform float suppress; uniform vec2 sceneTexel;
  varying vec2 vUv;
  vec3 toSRGB( vec3 c ) { return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) ); }
  void main() {
    vec3 c = texture2D( tScene, vUv ).rgb;
    // Local mod: suppressed (suppression.js). The corners blur, out from a
    // clear middle: a golden-angle spiral of taps whose radius grows toward
    // the edge and with how suppressed he is.
    vec2 dv = ( vUv - 0.5 ) * vec2( 1.0, 0.8 );
    float edge = smoothstep( 0.22, 0.62, length( dv ) );
    // Its radius a share of the screen's height (1.4 % at the most), so it
    // reads the same at any resolution.
    float blurUv = suppress * edge * 0.014;
    if ( blurUv * ( 1.0 / sceneTexel.y ) > 0.5 ) {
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
    c += texture2D( tBloom, vUv ).rgb * bloom;
    c *= exposure;
    if ( curve == 1 ) c = NeutralToneMapping( c );
    else if ( curve == 2 ) c = AgXToneMapping( c );
    else if ( curve == 3 ) c = ACESFilmicToneMapping( c );
    c = clamp( c, 0.0, 1.0 );
    // White balance in linear light, then the display-space grade.
    c *= vec3( 1.0 + warmth, 1.0, 1.0 - warmth );
    float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    c = mix( vec3( l ), c, saturation );
    c = toSRGB( clamp( c, 0.0, 1.0 ) );
    c = ( c - 0.5 ) * contrast + 0.5;
    c = gain * ( c + lift * ( 1.0 - c ) );
    vec2 d = vUv - 0.5;
    c *= mix( 1.0, smoothstep( 0.95, 0.2, length( d * vec2( 1.0, 0.85 ) ) ), vignette );
    // Suppressed: the edges sink toward black, a little greyer too.
    float sv = suppress * smoothstep( 0.18, 0.78, length( d * vec2( 1.0, 0.8 ) ) );
    c = mix( c, vec3( dot( c, vec3( 0.299, 0.587, 0.114 ) ) ), sv * 0.35 );
    c *= 1.0 - 0.62 * sv;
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
  const size = new THREE.Vector2();
  const halfFloat = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, colorSpace: THREE.NoColorSpace };
  const sceneRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: msaa ? 4 : 0, colorSpace: THREE.NoColorSpace });
  const LEVELS = 4;
  const down = [], up = [];
  for (let i = 0; i < LEVELS; i++) { down.push(new THREE.WebGLRenderTarget(1, 1, halfFloat)); up.push(new THREE.WebGLRenderTarget(1, 1, halfFloat)); }
  const brightRT = new THREE.WebGLRenderTarget(1, 1, halfFloat);
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;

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
    suppress: { value: 0 }, sceneTexel: { value: new THREE.Vector2(1, 1) },
  });

  const blit = (material, target) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  };
  let w = 0, h = 0, prevTarget = null;
  function resize() {
    renderer.getDrawingBufferSize(size);
    if (size.x === w && size.y === h) return;
    w = size.x; h = size.y;
    sceneRT.setSize(w, h);
    let bw = Math.max(1, w >> 1), bh = Math.max(1, h >> 1);
    brightRT.setSize(bw, bh);
    for (let i = 0; i < LEVELS; i++) {
      bw = Math.max(1, bw >> 1); bh = Math.max(1, bh >> 1);
      down[i].setSize(bw, bh);
      up[i].setSize(i === 0 ? brightRT.width : down[i - 1].width, i === 0 ? brightRT.height : down[i - 1].height);
    }
  }

  /** The look for a level (by its name) and the height fog's base (the
   *  ground's height there, m). */
  fx.setLevel = (levelName, baseHeight = 0) => {
    fx.gradeName = gradeFor(levelName);
    fx.grade = GRADES[fx.gradeName];
    const f = fx.grade.fog;
    HEIGHT_FOG.a.x = fx.fogOn ? f.density : 0;
    HEIGHT_FOG.a.y = baseHeight;
    HEIGHT_FOG.a.z = f.falloff;
    HEIGHT_FOG.b.x = f.smoke;
    HEIGHT_FOG.b.y = f.scale;
    HEIGHT_FOG.b.z = f.max;
    HEIGHT_FOG.b.w = fx.fogOn && f.density > 0 ? 1 : 0;
  };

  fx.begin = () => {
    if (!fx.active) return;
    resize();
    prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(sceneRT);
  };

  fx.end = (time = performance.now() / 1000) => {
    if (!fx.active) return;
    HEIGHT_FOG.a.w = time;
    const g = fx.grade;
    let bloomTex = black;
    if (fx.bloomOn && g.bloom > 0) {
      brightMat.uniforms.tSrc.value = sceneRT.texture;
      brightMat.uniforms.threshold.value = g.bloomThreshold;
      blit(brightMat, brightRT);
      let src = brightRT;
      for (let i = 0; i < LEVELS; i++) {
        downMat.uniforms.tSrc.value = src.texture;
        downMat.uniforms.texel.value.set(0.5 / src.width, 0.5 / src.height);
        blit(downMat, down[i]);
        src = down[i];
      }
      // Up: each level the one below added in, back to the bright pass's size.
      for (let i = LEVELS - 1; i >= 0; i--) {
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
    u.tBloom.value = bloomTex;
    u.bloom.value = g.bloom;
    u.exposure.value = g.exposure;
    u.saturation.value = g.saturation;
    u.contrast.value = g.contrast;
    u.warmth.value = g.warmth;
    u.lift.value.set(...g.lift);
    u.gain.value.set(...g.gain);
    u.vignette.value = g.vignette;
    u.curve.value = fx.curve;
    u.suppress.value = Math.max(0, Math.min(1, fx.suppress || 0));
    u.sceneTexel.value.set(1 / Math.max(1, w), 1 / Math.max(1, h));
    blit(compMat, prevTarget);
  };

  fx.dispose = () => {
    for (const t of [sceneRT, brightRT, ...down, ...up]) t.dispose();
    for (const m of [brightMat, downMat, upMat, compMat]) m.dispose();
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
