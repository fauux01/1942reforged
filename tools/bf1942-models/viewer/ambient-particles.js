// Local mod: ash and embers in the air over a burning city (features/combat-light).
//
// A bombed-out city's air: grey ash flakes falling and turning, and a few
// embers rising off the fires, glowing and flickering, all carried by a wind
// that gusts. The levels carry no wind, so the page makes one (a direction
// from the level's name, a speed that gusts). On the levels the post chain
// grades `urban` (post-fx.js `gradeFor`: Berlin, Stalingrad, Kharkov...).
//
// Each layer is one draw: points whose places are a wrapped box around the
// camera, moved in the vertex shader by the wind's travel and a flutter, so
// the air is full wherever the camera goes and the CPU does nothing a frame
// but advance the wind. `?ash=0` turns it off.

import * as THREE from 'three';
import { gradeFor } from './post-fx.js';

export const AMBIENT = {
  ash: { count: 4000, box: [70, 32, 70], size: [0.035, 0.08], fall: 0.35, opacity: 0.8 },
  embers: { count: 260, box: [80, 36, 80], size: [0.02, 0.04], rise: 0.25 },
  /** Wind: base speed (m/s), gust share, and how fast the gusts come. */
  wind: { speed: 1.6, gust: 0.45 },
};

const VERT = `
attribute vec4 seed;
uniform vec3 uBox;
uniform vec3 uCenter;
uniform vec3 uTravel;
uniform float uTime;
uniform float uScale;
uniform vec2 uSize;
uniform float uLift;
varying float vFade;
varying float vSeed;
varying float vFlicker;
void main() {
  vec3 p = seed.xyz * uBox;
  // Its own drift on top of the wind's: a slow fall or rise, and a flutter.
  float t = uTime + seed.w * 50.0;
  p += uTravel + vec3( sin( t * 0.9 + seed.x * 20.0 ) * 0.6, uLift * uTime + sin( t * 1.7 ) * 0.25,
                       cos( t * 0.7 + seed.z * 20.0 ) * 0.6 );
  // Wrapped into the box around the camera.
  vec3 local = mod( p - uCenter + uBox * 0.5, uBox ) - uBox * 0.5;
  vec3 world = uCenter + local;
  vec4 mv = viewMatrix * vec4( world, 1.0 );
  // Thin at the box's edges and right at the eye, so nothing pops.
  vec3 e = abs( local ) / ( uBox * 0.5 );
  float edge = 1.0 - smoothstep( 0.75, 1.0, max( e.x, max( e.y, e.z ) ) );
  float near = smoothstep( 0.4, 1.6, -mv.z );
  vFade = edge * near;
  vSeed = seed.w;
  vFlicker = 0.55 + 0.45 * sin( uTime * ( 6.0 + seed.w * 9.0 ) + seed.x * 40.0 );
  float size = mix( uSize.x, uSize.y, fract( seed.w * 7.31 ) );
  gl_PointSize = max( 1.0, size * uScale / max( -mv.z, 0.1 ) );
  gl_Position = projectionMatrix * mv;
}`;

const ASH_FRAG = `
uniform float uOpacity;
uniform float uTime;
varying float vFade;
varying float vSeed;
void main() {
  // A flake turning: a squashed disc whose squash swings with time.
  vec2 c = gl_PointCoord - 0.5;
  float a = uTime * ( 1.0 + vSeed * 3.0 ) + vSeed * 30.0;
  vec2 r = vec2( c.x * cos( a ) - c.y * sin( a ), c.x * sin( a ) + c.y * cos( a ) );
  r.y *= 1.6 + 1.2 * abs( sin( a * 0.7 ) );
  float d = length( r );
  if ( d > 0.5 ) discard;
  float shade = 0.26 + 0.26 * fract( vSeed * 13.7 );
  gl_FragColor = vec4( vec3( shade ), uOpacity * vFade * smoothstep( 0.5, 0.25, d ) );
}`;

const EMBER_FRAG = `
varying float vFade;
varying float vSeed;
varying float vFlicker;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length( c );
  if ( d > 0.5 ) discard;
  float core = exp( - d * d * 28.0 );
  // Past 1: the bloom takes it (post-fx.js).
  vec3 col = mix( vec3( 2.2, 0.55, 0.12 ), vec3( 3.2, 1.6, 0.5 ), core ) * vFlicker;
  gl_FragColor = vec4( col, vFade * core );
}`;

function layer(spec, frag, blending, lift) {
  const n = spec.count;
  const seed = new Float32Array(n * 4);
  for (let i = 0; i < n * 4; i++) seed[i] = Math.random();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: frag, transparent: true, depthWrite: false, blending,
    uniforms: {
      uBox: { value: new THREE.Vector3(...spec.box) }, uCenter: { value: new THREE.Vector3() },
      uTravel: { value: new THREE.Vector3() }, uTime: { value: 0 }, uScale: { value: 800 },
      uSize: { value: new THREE.Vector2(...spec.size) }, uLift: { value: lift },
      uOpacity: { value: spec.opacity ?? 1 },
    },
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 3;
  return pts;
}

/**
 * The page's ambient air. `page`: `scene`, `camera`, `levelName()`,
 * `viewHeight()`, read live. `tick(dt)` a frame.
 */
export function createAmbientParticles(page) {
  const off = typeof location !== 'undefined' && new URLSearchParams(location.search).get('ash') === '0';
  let group = null, ash = null, embers = null, level = null, on = false;
  let time = 0, base = 0;
  const travel = new THREE.Vector3();
  const wind = new THREE.Vector3();

  function build() {
    if (group) return;
    group = new THREE.Group();
    group.name = 'ambient-air';
    ash = layer(AMBIENT.ash, ASH_FRAG, THREE.NormalBlending, -AMBIENT.ash.fall);
    embers = layer(AMBIENT.embers, EMBER_FRAG, THREE.AdditiveBlending, AMBIENT.embers.rise);
    group.add(ash, embers);
  }

  return {
    tick(dt) {
      if (!page.scene || !page.camera) return;
      const name = page.levelName?.() ?? '';
      if (name !== level) {
        level = name;
        on = !off && gradeFor(name) === 'urban';
        // The wind's heading from the name: the same level, the same wind.
        let h = 0;
        for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        base = (h % 360) * Math.PI / 180;
      }
      time += dt;
      // A gusting wind that also swings a little (battle-smoke.js drifts on
      // it too, on every level).
      const gust = 1 + AMBIENT.wind.gust * (Math.sin(time * 0.13) * 0.6 + Math.sin(time * 0.41 + 1.3) * 0.4);
      const heading = base + Math.sin(time * 0.05) * 0.35;
      wind.set(Math.cos(heading), 0, Math.sin(heading)).multiplyScalar(AMBIENT.wind.speed * gust);
      if (!on) { if (group?.parent) group.parent.remove(group); return; }
      build();
      if (group.parent !== page.scene) page.scene.add(group);
      travel.addScaledVector(wind, dt);
      const cam = page.camera;
      const h = page.viewHeight?.() ?? innerHeight;
      const scale = h / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov ?? 60) / 2));
      for (const pts of [ash, embers]) {
        const u = pts.material.uniforms;
        u.uCenter.value.copy(cam.position);
        u.uTravel.value.copy(travel).multiplyScalar(pts === embers ? 1.3 : 1);
        u.uTime.value = time;
        u.uScale.value = scale;
      }
    },
    get on() { return on; },
    /** The wind the air drifts on (m/s; zero until a level has run it). */
    get wind() { return wind; },
  };
}
