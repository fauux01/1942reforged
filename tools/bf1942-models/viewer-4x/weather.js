// Local mod (the whole module, INVENTION): rain and snow, and a wet or
// snow-dusted ground, in the sun tuner (`?suntune=1`, gfx-lab.js). The owner,
// 2026-11-14: "add rain and snow on the suntune=1 settings? With wind and drop
// rate etc. Wet floor on rain? Possible to add a rain shader on terrain?"
//
// Retail BF1942 has no weather of any kind; nothing here stands in for an
// engine law. Everything starts off and stays off until the tuner turns it on:
// with the panel's WEATHER at Off and both ground sliders at 0 nothing is
// drawn and no material is touched.
//
// What it does:
//   - The fall: ONE instanced mesh of quads (rain streaks or snow flakes) in a
//     box around the camera, `WEATHER_LOOK.box` m. Each drop is a fixed random
//     point in that box; the whole field is moved by the fall and the wind
//     (accumulated here in doubles, handed in as two uniforms) and wrapped
//     around the camera in the vertex shader, so the drops hold still in the
//     world as the camera moves and no drop is ever spawned or killed. The
//     rate is how many of the instances are drawn. Rain is a streak along its
//     own velocity (fall plus wind), as long as the drop moves in
//     `streak` s, never thinner than a pixel (a thinner one is drawn fainter,
//     not wider, so it does not shimmer); snow is a soft disc facing the
//     camera that drifts with the wind and wobbles.
//   - Cover: a ray straight up from the camera a few times a second (the
//     world collider: statics and vehicle hulls). Under a roof or inside a
//     hull, the drops in a `clearRadius` m column about the camera and below
//     the roof are not drawn; the roof hides the ones above it, the walls the
//     ones outside, by depth. An open jeep or a field has nothing over it and
//     is rained on.
//   - The ground: the terrain's own material (the pre-lit tile + detail
//     combine, level-shading.js) takes a weather term ahead of its output:
//     wet darkens it (soaked ground is darker), puddles pool on the flat by a
//     noise mask, both take a sun glint and the level's sky (its environment
//     cube) by Fresnel, and with rain falling the puddles ring. Snow cover
//     whitens the faces that look up, in drifts. Bound the first time either
//     slider leaves 0 (one shader compile, then one shared program).
//
// Not here: wet statics and vehicles (the terrain only), splashes on the
// ground, any sound (the owner's tests run muted), and the fog thickening in
// rain (the tuner's own FOG section does that by hand).

import * as THREE from './vendor/three.module.js';
import { GPU } from './gpu-renderer.js';
import { createFieldNode } from './weather-tsl.js';
import { gameNow } from './game-clock.js';

/** What the panel moves; all off by default. */
export const WEATHER = {
  /** 'off' | 'rain' | 'snow'. */
  kind: 'off',
  /** Share of the field drawn, 0..1 (the drop rate). */
  rate: 0.5,
  /** The way the wind blows TO, degrees from +Z toward +X (the tuner's sun
   *  azimuth's frame), and its strength in m/s. */
  windDir: 60,
  windSpeed: 3,
  /** How much the wind's strength swings, 0..1. */
  gusts: 0.3,
  /** The drops' and flakes' size, x. */
  size: 1,
  /** The ground: wet 0..1 (darker, puddles from about half), snow 0..1. */
  wet: 0,
  snowCover: 0,
};

/** WEATHER as it starts: what a level's row leaves out goes back to this. */
export const WEATHER_DEFAULTS = Object.freeze({ ...WEATHER });

/** A level's weather (its tuning row's `weather`, gfx-lab.js): the defaults,
 *  then what the row names. Null or nothing: the defaults (all off). */
export function setWeather(row) {
  Object.assign(WEATHER, WEATHER_DEFAULTS);
  for (const k of Object.keys(WEATHER_DEFAULTS)) {
    if (row && row[k] !== undefined) WEATHER[k] = row[k];
  }
}

/** WEATHER as a row's `weather`, rounded for Copy. */
export function weatherRow() {
  const r = v => (typeof v === 'number' ? +v.toFixed(3) : v);
  return Object.fromEntries(Object.keys(WEATHER_DEFAULTS).map(k => [k, r(WEATHER[k])]));
}

/** The look's constants. */
export const WEATHER_LOOK = {
  /** Instances in the mesh: the most a rate of 1 draws. */
  max: 24000,
  /** The box about the camera, m (x, y, z), by kind. */
  box: { rain: [44, 30, 44], snow: [40, 24, 40] },
  /** Falling speed, m/s (big rain drops fall at about 9, snow at about 1). */
  fall: { rain: 9, snow: 1.1 },
  /** A rain streak: its width (m) and how long its blur lasts (s). */
  rainWidth: 0.009, streak: 0.045,
  /** Opacity, by kind. */
  opacity: { rain: 0.32, snow: 0.9 },
  /** Under cover: the clear column's radius (m). */
  clearRadius: 5,
  /** Seconds between cover probes. */
  probeEvery: 0.2,
};

const FIELD_VERT = `
attribute vec4 seed;
uniform vec3 uBox;
uniform float uFall;
uniform vec2 uDrift;
uniform vec3 uVel;
uniform float uStreak, uWidth, uPixel, uKind, uTime, uSize;
uniform vec3 uClear;
uniform float uWaterY;
varying vec2 vUv;
varying float vAlpha;
void main() {
  // Three speed classes (0.8, 1.0, 1.2): the fall and drift wrap at a
  // multiple of the box that all three divide, so the wrap is seamless.
  float sp = 0.8 + 0.2 * floor( seed.w * 3.0 );
  vec3 p = seed.xyz * uBox + vec3( uDrift.x, - uFall, uDrift.y ) * sp;
  if ( uKind > 0.5 ) {
    float ph = seed.w * 61.0 + seed.x * 17.0;
    p.x += sin( uTime * 0.9 + ph ) * 0.45;
    p.z += cos( uTime * 0.7 + ph * 1.3 ) * 0.45;
    p.y += sin( uTime * 1.7 + ph ) * 0.1;
  }
  vec3 rel = mod( p - cameraPosition + 0.5 * uBox, uBox ) - 0.5 * uBox;
  vec3 wp = cameraPosition + rel;
  float dist = max( length( rel ), 1e-3 );
  // Gone at the eye (a drop a metre off is a wide smear across the view),
  // and toward the box's walls (its edge would show as a line in the air).
  float a = smoothstep( 0.8, 2.5, dist );
  a *= 1.0 - smoothstep( 0.36 * uBox.x, 0.5 * uBox.x, length( rel.xz ) );
  a *= 1.0 - smoothstep( 0.36 * uBox.y, 0.5 * uBox.y, abs( rel.y ) );
  // None under the sea (the water draws without depth, so it hides nothing).
  a *= step( uWaterY, wp.y );
  // Under cover: none in the column about the camera, below the roof.
  if ( uClear.z > 0.0 ) {
    float inside = ( 1.0 - smoothstep( uClear.x - 1.5, uClear.x, length( rel.xz ) ) )
      * ( 1.0 - smoothstep( uClear.y - 0.5, uClear.y + 0.5, rel.y ) );
    a *= 1.0 - inside * uClear.z;
  }
  // A pixel's width at this distance.
  float px = dist * uPixel;
  vec3 pos;
  if ( uKind < 0.5 ) {
    vec3 vel = uVel * sp;
    vec3 tail = - vel * uStreak * uSize;
    vec3 c = cross( vel, rel );
    float cl = length( c );
    vec3 side = cl > 1e-5 ? c / cl : vec3( 1.0, 0.0, 0.0 );
    float w = uWidth * uSize;
    float wd = max( w, px * 0.9 );
    a *= w / wd;
    pos = wp + tail * position.y + side * ( position.x * wd );
  } else {
    vec3 right = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
    vec3 up = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] );
    float s = uSize * mix( 0.018, 0.034, seed.y );
    float sd = max( s, px * 1.2 );
    a *= ( s * s ) / ( sd * sd );
    pos = wp + ( right * position.x + up * ( position.y * 2.0 - 1.0 ) ) * sd;
  }
  vUv = position.xy;
  vAlpha = a;
  gl_Position = a < 0.002 ? vec4( 2.0, 2.0, 2.0, 1.0 ) : projectionMatrix * viewMatrix * vec4( pos, 1.0 );
}`;

const FIELD_FRAG = `
uniform vec3 uColor;
uniform float uOpacity, uKind;
varying vec2 vUv;
varying float vAlpha;
void main() {
  float a;
  if ( uKind < 0.5 ) {
    // Soft across, brightest at the head, thinning toward the tail.
    a = smoothstep( 0.0, 0.7, 1.0 - abs( vUv.x ) ) * ( 1.0 - 0.8 * vUv.y );
  } else {
    vec2 q = vec2( vUv.x, vUv.y * 2.0 - 1.0 );
    a = 1.0 - smoothstep( 0.2, 1.0, length( q ) );
  }
  a *= vAlpha * uOpacity;
  if ( a < 0.003 ) discard;
  gl_FragColor = vec4( uColor, a );
  #include <colorspace_fragment>
}`;

// The ground's weather term, shared by every terrain material by reference
// (one set of uniforms written once a frame).
const WX = {
  bfWx: { value: new THREE.Vector4(0, 0, 0, 0) },        // wet, snow, time, rain falling
  bfWxSun: { value: new THREE.Vector3(0, 1, 0) },        // toward the sun
  bfWxSunCol: { value: new THREE.Vector3(1, 1, 1) },     // its glint
  bfWxSky: { value: new THREE.Vector3(0.6, 0.65, 0.7) }, // the sky without a cube
  bfWxEnv: { value: null },
  bfWxEnvOn: { value: 0 },
  bfWxLight: { value: 1 },
};

const WX_VERT_PARS = `
varying vec3 vBfWxPos;
varying vec3 vBfWxN;
`;
const WX_VERT_BODY = `
  vBfWxPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
  vBfWxN = normalize( mat3( modelMatrix ) * normal );
`;
const WX_FRAG_PARS = `
uniform vec4 bfWx;
uniform vec3 bfWxSun;
uniform vec3 bfWxSunCol;
uniform vec3 bfWxSky;
uniform samplerCube bfWxEnv;
uniform float bfWxEnvOn;
uniform float bfWxLight;
varying vec3 vBfWxPos;
varying vec3 vBfWxN;
float bfWxHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float bfWxNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( bfWxHash( i ), bfWxHash( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( bfWxHash( i + vec2( 0.0, 1.0 ) ), bfWxHash( i + vec2( 1.0 ) ), f.x ), f.y );
}
vec3 bfWeather( vec3 col ) {
  if ( bfWx.x < 0.001 && bfWx.y < 0.001 ) return col;
  vec3 n = normalize( vBfWxN );
  vec3 toEye = cameraPosition - vBfWxPos;
  float eyeDist = length( toEye );
  vec3 v = toEye / max( eyeDist, 1e-3 );
  vec2 xz = vBfWxPos.xz;
  if ( bfWx.y > 0.001 ) {
    // Snow lies on what looks up, in drifts; it keeps the tile's baked
    // shading (its painted shadows) as a brightness.
    float nz = bfWxNoise( xz * 0.21 ) * 0.6 + bfWxNoise( xz * 1.3 ) * 0.4;
    float up = smoothstep( 0.55, 0.9, n.y );
    // About half the ground at 0.5, all of what looks up at 1.
    float cover = up * smoothstep( -0.06, 0.06, bfWx.y * 1.1 - 0.05 - nz );
    float lum = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) );
    vec3 snow = vec3( 0.72, 0.74, 0.79 ) * clamp( 0.4 + 1.6 * lum, 0.3, 0.92 ) * bfWxLight;
    col = mix( col, snow, cover );
  }
  float w = bfWx.x;
  if ( w > 0.001 ) {
    float flatness = smoothstep( 0.8, 0.97, n.y );
    float pn = bfWxNoise( xz * 0.17 ) * 0.65 + bfWxNoise( xz * 0.71 ) * 0.35;
    float puddle = flatness * smoothstep( 0.6, 0.68, pn + w * 0.4 - 0.25 ) * smoothstep( 0.35, 0.8, w );
    // Soaked ground is darker; standing water darker still under its sheen.
    col *= mix( 1.0, 0.5, w ) * mix( 1.0, 0.6, puddle );
    vec3 nn = normalize( mix( n, vec3( 0.0, 1.0, 0.0 ), puddle ) );
    // Rings where the drops land, on the puddles near the eye.
    if ( bfWx.w > 0.5 && puddle > 0.01 && eyeDist < 30.0 ) {
      vec2 p = xz * 2.5;
      vec2 cell = floor( p );
      vec2 f = fract( p ) - 0.5 - ( vec2( bfWxHash( cell + 3.1 ), bfWxHash( cell + 7.7 ) ) - 0.5 ) * 0.5;
      float ph = fract( bfWx.z * 1.2 + bfWxHash( cell ) );
      float d = length( f );
      float ring = sin( ( d - ph * 0.45 ) * 60.0 ) * ( 1.0 - smoothstep( 0.0, 0.06, abs( d - ph * 0.45 ) ) );
      nn = normalize( nn + vec3( f.x, 0.0, f.y ) / max( d, 1e-3 ) * ring * 0.12 * ( 1.0 - ph )
        * puddle * ( 1.0 - smoothstep( 15.0, 30.0, eyeDist ) ) );
    }
    vec3 r = reflect( - v, nn );
    float fres = 0.04 + 0.96 * pow( 1.0 - max( dot( nn, v ), 0.0 ), 5.0 );
    // The level's cube is in the engine's frame: a world way (x, y, z) reads
    // it at (-x, y, -z) (checked against the painted sun of three levels).
    vec3 sky = bfWxEnvOn > 0.5 ? textureCube( bfWxEnv, vec3( - r.x, max( r.y, 0.02 ), - r.z ) ).rgb : bfWxSky;
    col = mix( col, sky, clamp( fres * mix( 0.45 * w, 1.0, puddle ), 0.0, 1.0 ) );
    float spec = pow( max( dot( r, bfWxSun ), 0.0 ), mix( 60.0, 600.0, puddle ) ) * mix( 0.6 * w, 3.0, puddle );
    col += bfWxSunCol * spec;
  }
  return col;
}
`;

/** One 1x1 grey cube, for the sampler while the level has none. */
function greyCube() {
  const faces = [];
  for (let i = 0; i < 6; i++) {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const g = c.getContext('2d');
    g.fillStyle = '#9aa4ad';
    g.fillRect(0, 0, 1, 1);
    faces.push(c);
  }
  const cube = new THREE.CubeTexture(faces);
  cube.colorSpace = THREE.SRGBColorSpace;
  cube.needsUpdate = true;
  return cube;
}

/** The weather term on one terrain material, once. Chained over whatever it
 *  compiles with already (the detail stage, gfx-lab's binds), and keyed
 *  apart from the same material without it. */
const wetBound = new WeakSet();
function bindWet(m) {
  // WebGPU: the ground term is GLSL spliced into other modules' materials; not ported.
  if (GPU || !m || wetBound.has(m) || !m.isMaterial || m.isShaderMaterial) return;
  wetBound.add(m);
  const key = `${m.customProgramCacheKey()}|wx`;
  const prev = m.onBeforeCompile;
  const wrapped = function (shader, renderer) {
    prev?.call(this, shader, renderer);
    Object.assign(shader.uniforms, WX);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${WX_VERT_PARS}\nvoid main() {`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>\n${WX_VERT_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${WX_FRAG_PARS}\nvoid main() {`)
      .replace('#include <opaque_fragment>', 'outgoingLight = bfWeather( outgoingLight );\n#include <opaque_fragment>');
  };
  // gfx-lab.js marks its own wrapper so it never wraps twice.
  if (prev?.gfxBinds) wrapped.gfxBinds = true;
  m.onBeforeCompile = wrapped;
  m.customProgramCacheKey = () => key;
  m.needsUpdate = true;
}

/**
 * Built by the lab (`createGfxLab`), so a level's row brings its weather in
 * play too; the tuner's panel moves it. `ctx`: `scene`, `renderer`,
 * `sun()` (the way toward the sun), `lightLevel()` (gfx-lab.js), and
 * `page` with `extras`, `collider` and `levelSky` read live.
 */
export function createWeather(ctx) {
  const { scene, page } = ctx;
  const look = WEATHER_LOOK;

  // The field: a quad per drop, its corner in `position` (x across -1..1,
  // y along 0..1), a random point and class in `seed`.
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  const seeds = new Float32Array(look.max * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = 0;
  const uniforms = {
    uBox: { value: new THREE.Vector3(...look.box.rain) },
    uFall: { value: 0 },
    uDrift: { value: new THREE.Vector2() },
    uVel: { value: new THREE.Vector3(0, -look.fall.rain, 0) },
    uStreak: { value: look.streak },
    uWidth: { value: look.rainWidth },
    uPixel: { value: 0.001 },
    uKind: { value: 0 },
    uTime: { value: 0 },
    uSize: { value: 1 },
    uClear: { value: new THREE.Vector3(look.clearRadius, 0, 0) },
    uWaterY: { value: -1e6 },
    uColor: { value: new THREE.Color(0.8, 0.82, 0.86) },
    uOpacity: { value: look.opacity.rain },
  };
  const material = GPU ? createFieldNode(uniforms) : new THREE.ShaderMaterial({
    uniforms, vertexShader: FIELD_VERT, fragmentShader: FIELD_FRAG,
    transparent: true, depthWrite: false, depthTest: true, fog: false,
  });
  material.name = 'weather field';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'weather field';
  mesh.frustumCulled = false;
  mesh.renderOrder = 50;
  mesh.visible = false;
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);

  // Accumulated in doubles; wrapped at 1000 boxes (5 x 200: every speed
  // class goes a whole number of boxes in it), so f32 keeps millimetres.
  let fall = 0, driftX = 0, driftZ = 0;
  let last = gameNow();
  let clock = 0;
  // Cover: the last probe's answer, and the column eased toward it.
  let probeAt = 0, covered = false, roof = 0, clear = 0;
  const camPos = new THREE.Vector3();
  const fogTmp = new THREE.Color();
  const greyEnv = greyCube();
  WX.bfWxEnv.value = greyEnv;
  // The terrain's meshes, found again when the level changes; their
  // materials are bound while the ground has weather (a texture fade can
  // swap one in), checked a few times a second.
  let terrainOf = null, terrainMeshes = [], bindAt = 0;

  function findTerrain() {
    terrainMeshes = [];
    scene.traverse(node => {
      if (node.userData?.kind !== 'terrain') return;
      node.traverse(obj => { if (obj.isMesh) terrainMeshes.push(obj); });
    });
  }

  function bindGround(now) {
    const extras = page.extras;
    if (extras !== terrainOf || (!terrainMeshes.length && now - bindAt > 2000)) {
      terrainOf = extras;
      findTerrain();
      bindAt = 0;
    }
    if (now - bindAt < 500) return;
    bindAt = now;
    for (const obj of terrainMeshes) for (const m of [obj.material].flat()) bindWet(m);
  }

  const weather = {
    mesh,
    /** Debug, for the test hook: what is drawn and why. */
    state() {
      return {
        ...WEATHER, drawn: mesh.visible ? geometry.instanceCount : 0,
        covered, roof: +roof.toFixed(2), clear: +clear.toFixed(2),
        terrainMeshes: terrainMeshes.length,
        terrainBound: terrainMeshes.filter(o => [o.material].flat().every(m => wetBound.has(m))).length,
        envCube: WX.bfWxEnvOn.value > 0.5,
      };
    },
    tick(camera) {
      const now = gameNow();
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      clock = (clock + dt) % 3600;
      const kind = WEATHER.kind === 'rain' || WEATHER.kind === 'snow' ? WEATHER.kind : null;
      const light = Math.min(1.3, Math.max(0.06, Math.pow((ctx.lightLevel?.() ?? 0.45) / 0.45, 1 / 2.2)));

      // The ground.
      const groundOn = WEATHER.wet > 0.001 || WEATHER.snowCover > 0.001;
      if (groundOn) bindGround(now);
      WX.bfWx.value.set(WEATHER.wet, WEATHER.snowCover, clock, kind === 'rain' ? 1 : 0);
      if (groundOn) {
        const sun = ctx.sun?.();
        if (sun) WX.bfWxSun.value.copy(sun).normalize();
        WX.bfWxSunCol.value.set(1, 0.96, 0.88).multiplyScalar(light * 1.4);
        WX.bfWxLight.value = light;
        if (scene.fog?.color) WX.bfWxSky.value.set(scene.fog.color.r, scene.fog.color.g, scene.fog.color.b);
        const env = page.levelSky?.levelEnvCube ?? null;
        WX.bfWxEnv.value = env && env.image?.length === 6 ? env : greyEnv;
        WX.bfWxEnvOn.value = WX.bfWxEnv.value === greyEnv ? 0 : 1;
      }

      mesh.visible = !!kind && WEATHER.rate > 0.001;
      if (!mesh.visible) return;
      const box = look.box[kind];
      uniforms.uBox.value.set(box[0], box[1], box[2]);
      uniforms.uKind.value = kind === 'snow' ? 1 : 0;
      uniforms.uOpacity.value = look.opacity[kind];
      geometry.instanceCount = Math.round(Math.min(1, WEATHER.rate) * look.max);
      // The wind, its strength swinging slowly (two slow sines, never below
      // a fifth of it).
      const gust = 1 + WEATHER.gusts * 0.6 * (Math.sin(clock * 0.31) * 0.6 + Math.sin(clock * 0.83 + 1.7) * 0.4);
      const speed = Math.max(0, WEATHER.windSpeed) * Math.max(0.2, gust);
      const a = WEATHER.windDir * Math.PI / 180;
      const wx = Math.sin(a) * speed, wz = Math.cos(a) * speed;
      const fallSpeed = look.fall[kind];
      fall = (fall + fallSpeed * dt) % (box[1] * 1000);
      driftX = (driftX + wx * dt) % (box[0] * 1000);
      driftZ = (driftZ + wz * dt) % (box[2] * 1000);
      uniforms.uFall.value = fall;
      uniforms.uDrift.value.set(driftX, driftZ);
      uniforms.uVel.value.set(wx, -fallSpeed, wz);
      uniforms.uTime.value = clock;
      uniforms.uSize.value = WEATHER.size;
      // A pixel's width a metre out.
      const h = ctx.renderer?.domElement?.height || 1080;
      uniforms.uPixel.value = 2 * Math.tan((camera.fov ?? 60) * Math.PI / 360) / Math.max(1, h);
      // Lit as the level is lit: rain the sky's grey through the haze, snow
      // near white.
      const fog = scene.fog?.color ?? fogTmp.setRGB(0.6, 0.6, 0.6);
      if (kind === 'rain') uniforms.uColor.value.setRGB(0.8, 0.82, 0.86).lerp(fog, 0.45).multiplyScalar(light);
      else uniforms.uColor.value.setRGB(0.95, 0.96, 1).lerp(fog, 0.15).multiplyScalar(light);
      const water = page.extras?.waterLevel;
      uniforms.uWaterY.value = Number.isFinite(water) ? water : -1e6;
      // Cover, a few times a second.
      camera.getWorldPosition(camPos);
      if (now - probeAt > look.probeEvery * 1000) {
        probeAt = now;
        const hit = page.collider?.cast?.(camPos.x, camPos.y + 0.1, camPos.z, 0, 1, 0, 60);
        covered = !!hit && hit.kind === 'object';
        if (covered) roof = hit.t + 0.1;
      }
      clear += ((covered ? 1 : 0) - clear) * Math.min(1, dt * 8);
      uniforms.uClear.value.set(look.clearRadius, roof, clear < 0.01 ? 0 : clear);
    },
    dispose() {
      scene.remove(mesh);
      geometry.dispose();
      material.dispose();
    },
  };
  return weather;
}

/** The tuner's WEATHER section: built into `slot`, moving `WEATHER`. */
/** `onChange()` after any button or slider (the tuner saves the level's row). */
export function mountWeatherPanel(slot, onChange = null) {
  const sliders = [
    ['rate', 'Drop rate', 0, 1, 0.01, 2],
    ['windSpeed', 'Wind (m/s)', 0, 25, 0.5, 1],
    ['windDir', 'Wind toward (deg)', 0, 360, 5, 0],
    ['gusts', 'Gusts', 0, 1, 0.05, 2],
    ['size', 'Drop size x', 0.4, 2.5, 0.05, 2],
    ['wet', 'Wet ground', 0, 1, 0.01, 2],
    ['snowCover', 'Snow on ground', 0, 1, 0.01, 2],
  ];
  slot.style.cssText = 'margin:4px 0 8px;border-top:1px solid rgba(255,208,64,0.3);padding-top:6px';
  slot.innerHTML = `
    <div style="color:#ffd040;margin-bottom:2px">WEATHER</div>
    <div style="display:flex;gap:3px;margin:2px 0 4px">
      ${['off', 'rain', 'snow'].map(k => `<button data-wk="${k}" style="flex:1;padding:1px 0">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}
    </div>
    ${sliders.map(([k, label, min, max, step]) => `<label style="display:block;margin-top:2px">${label} <span data-wv="${k}"></span>
      <input data-ws="${k}" type="range" min="${min}" max="${max}" step="${step}" style="width:100%"></label>`).join('')}
    <div style="opacity:0.7;margin-top:2px">Wet ground and snow work with the fall off too.</div>`;
  const show = () => {
    for (const b of slot.querySelectorAll('[data-wk]')) {
      const on = b.dataset.wk === WEATHER.kind;
      b.style.background = on ? '#ffd040' : '';
      b.style.color = on ? '#1a1408' : '';
      b.style.fontWeight = on ? '600' : '';
    }
    for (const [k, , , , , digits] of sliders) {
      slot.querySelector(`[data-ws="${k}"]`).value = WEATHER[k];
      slot.querySelector(`[data-wv="${k}"]`).textContent = (+WEATHER[k]).toFixed(digits);
    }
  };
  for (const b of slot.querySelectorAll('[data-wk]')) {
    b.addEventListener('click', () => { WEATHER.kind = b.dataset.wk; show(); onChange?.(); });
  }
  for (const [k, , , , , digits] of sliders) {
    const input = slot.querySelector(`[data-ws="${k}"]`);
    input.addEventListener('input', () => {
      WEATHER[k] = Number(input.value);
      slot.querySelector(`[data-wv="${k}"]`).textContent = WEATHER[k].toFixed(digits);
      onChange?.();
    });
  }
  show();
  return { show };
}
