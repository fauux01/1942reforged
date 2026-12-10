// Local mod: ash and embers in the air over a burning city (features/combat-light).
//
// A bombed-out city's air: grey ash flakes falling and turning, and embers
// off the fires, glowing red to yellow, each dying out in the air at its own
// moment, all carried by a wind that gusts. The levels carry no wind, so the
// page makes one.
//
// Each layer is one draw: points whose places are a wrapped box around the
// camera, moved in the vertex shader by the wind's travel and a flutter, so
// the air is full wherever the camera goes and the CPU does nothing a frame
// but advance the wind. `?ash=0` turns it off.
//
// The sun tuner's AIR section (`?suntune=1`, gfx-lab.js; the owner,
// 2026-11-16: "integrate this effect together with the &suntune=1 ... I wanna
// add this effect to a couple of different other maps ... another option
// like that that is tinders ... glowing tinders in the air ... they should
// glow in different colors and disappear at various times randomly as the
// flame dies midair ... drop rates, wind, gust etc just like snow and rain").
// `AIR` is what it moves, saved in the level's row (`air`) beside the
// weather. A level without a row: Berlin its ash and embers, the rest none.
// The embers light nothing; their glow is the bloom's (values past 1). They
// pass through the ground: nothing here collides.

import * as THREE from './vendor/three.module.js';
import { isBerlin } from './post-fx.js';
import { GPU } from './gpu-renderer.js';
import { createAmbientLayer } from './ambient-particles-tsl.js';

export const AMBIENT = {
  /** The most of each a rate of 1 draws; the box about the camera (m); the
   *  size range (m) at a size of 1. */
  ash: { max: 12000, box: [70, 32, 70], size: [0.035, 0.08], opacity: 0.8 },
  embers: { max: 3000, box: [80, 36, 80], size: [0.02, 0.04] },
};

/** What the tuner's AIR section moves (a level's row `air`). Rates 0..1
 *  (a share of `AMBIENT.*.max`); `ashFall` and `emberRise` m/s (an ember's
 *  own is spread from sinking to twice it); `emberLife` the longest an ember
 *  glows (s); the wind TOWARD `windDir` degrees from +Z toward +X (the
 *  weather's frame), `windSpeed` m/s, `gusts` 0..1 how much it swings.
 *  `windDir` null: the level's own heading, from its name. */
export const AIR = {
  ash: false, ashRate: 0.33, ashSize: 1, ashFall: 0.35,
  embers: false, emberRate: 0.1, emberSize: 1, emberRise: 0.25, emberLife: 6,
  windSpeed: 1.6, windDir: null, gusts: 0.45,
};
const AIR_OFF = Object.freeze({ ...AIR });
/** Berlin as it was built (4000 flakes, 260 embers). */
const AIR_BERLIN = Object.freeze({ ...AIR_OFF, ash: true, embers: true, ashRate: 0.33, emberRate: 0.09 });
let airLevel = null;

/** The heading a level's wind blows toward when its row names none. */
function levelHeading(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 360;
}

/** A level's air: its row's `air`, else the level's own (Berlin burns, the
 *  rest is clear). What the row leaves out goes back to the defaults. */
export function setAir(row, levelName = '') {
  const name = String(levelName).toLowerCase();
  Object.assign(AIR, isBerlin(name) ? AIR_BERLIN : AIR_OFF);
  if (row) for (const k of Object.keys(AIR_OFF)) if (row[k] !== undefined) AIR[k] = row[k];
  if (AIR.windDir == null) AIR.windDir = levelHeading(name);
  airLevel = name;
}

/** AIR as a row's `air`, rounded for Copy. */
export function airRow() {
  const r = v => (typeof v === 'number' ? +v.toFixed(3) : v);
  return Object.fromEntries(Object.keys(AIR_OFF).map(k => [k, r(AIR[k])]));
}

const VERT = `
attribute vec4 seed;
uniform vec3 uBox;
uniform vec3 uCenter;
uniform vec3 uTravel;
uniform float uTime;
uniform float uScale;
uniform vec2 uSize;
uniform float uLift;
uniform float uEmber;
uniform float uLife;
varying float vFade;
varying float vSeed;
varying float vHeat;
float hash( float n ) { return fract( sin( n ) * 43758.5453 ); }
void main() {
  vec3 s = seed.xyz;
  float heat = 1.0;
  float lift = uLift;
  if ( uEmber > 0.5 ) {
    // An ember's life: it flares, glows, and dies at a moment of its own
    // (a third of the way to the end), cooling toward red as it goes, then
    // comes back somewhere else in the box.
    float life = uLife * mix( 0.5, 1.0, fract( seed.w * 3.71 ) );
    float t = uTime / life + seed.w * 17.0;
    float cycle = floor( t );
    float ph = fract( t );
    float dies = mix( 0.35, 1.0, hash( cycle * 7.13 + seed.w * 91.0 ) );
    s = fract( s + vec3( hash( cycle + seed.x * 13.0 ), hash( cycle * 1.7 + seed.y * 29.0 ), hash( cycle * 2.3 + seed.z * 47.0 ) ) );
    heat = smoothstep( 0.0, 0.06, ph ) * ( 1.0 - smoothstep( dies - 0.18, dies, ph ) );
    // Some rise hard off the fire, some drift, a few sink.
    lift = uLift * mix( -0.4, 2.0, fract( seed.y * 5.3 ) );
  }
  vec3 p = s * uBox;
  // Its own drift on top of the wind's: a slow fall or rise, and a flutter.
  float t2 = uTime + seed.w * 50.0;
  float flutter = uEmber > 0.5 ? 1.4 : 1.0;
  p += uTravel + vec3( sin( t2 * 0.9 + seed.x * 20.0 ) * 0.6 * flutter, lift * uTime + sin( t2 * 1.7 ) * 0.25,
                       cos( t2 * 0.7 + seed.z * 20.0 ) * 0.6 * flutter );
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
  vHeat = heat;
  float size = mix( uSize.x, uSize.y, fract( seed.w * 7.31 ) ) * ( uEmber > 0.5 ? mix( 0.55, 1.0, heat ) : 1.0 );
  gl_PointSize = max( 1.0, size * uScale / max( -mv.z, 0.1 ) );
  gl_Position = ( uEmber > 0.5 && heat < 0.002 ) ? vec4( 2.0, 2.0, 2.0, 1.0 ) : projectionMatrix * mv;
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
uniform float uTime;
varying float vFade;
varying float vSeed;
varying float vHeat;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length( c );
  if ( d > 0.5 ) discard;
  float core = exp( - d * d * 28.0 );
  // Its own colour, deep red to yellow, cooling to red as it dies; a
  // flicker. Past 1: the bloom takes it (post-fx.js).
  float hot = fract( vSeed * 23.17 ) * vHeat;
  vec3 col = mix( vec3( 1.6, 0.18, 0.04 ), vec3( 2.6, 0.9, 0.18 ), smoothstep( 0.0, 0.55, hot ) );
  col = mix( col, vec3( 3.2, 2.2, 0.8 ), smoothstep( 0.6, 1.0, hot ) );
  float flicker = 0.6 + 0.4 * sin( uTime * ( 7.0 + vSeed * 11.0 ) + vSeed * 40.0 );
  col *= mix( 1.0, 1.5, core ) * flicker;
  gl_FragColor = vec4( col, vFade * core * vHeat );
}`;

function layer(spec, frag, blending, ember) {
  const n = spec.max;
  const seed = new Float32Array(n * 4);
  for (let i = 0; i < n * 4; i++) seed[i] = Math.random();
  const uniforms = {
    uBox: { value: new THREE.Vector3(...spec.box) }, uCenter: { value: new THREE.Vector3() },
    uTravel: { value: new THREE.Vector3() }, uTime: { value: 0 }, uScale: { value: 800 },
    uSize: { value: new THREE.Vector2(...spec.size) }, uLift: { value: 0 },
    uOpacity: { value: spec.opacity ?? 1 }, uEmber: { value: ember ? 1 : 0 }, uLife: { value: 6 },
  };
  if (GPU) {
    const mesh = createAmbientLayer(uniforms, seed, ember, blending);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    return mesh;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: frag, transparent: true, depthWrite: false, blending,
    uniforms,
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
  let group = null, ash = null, embers = null, level = null;
  let time = 0;
  const travel = new THREE.Vector3();
  const wind = new THREE.Vector3();

  function build() {
    if (group) return;
    group = new THREE.Group();
    group.name = 'ambient-air';
    ash = layer(AMBIENT.ash, ASH_FRAG, THREE.NormalBlending, false);
    embers = layer(AMBIENT.embers, EMBER_FRAG, THREE.AdditiveBlending, true);
    group.add(ash, embers);
  }
  const drawn = () => ({
    ash: AIR.ash ? Math.round(Math.min(1, Math.max(0, AIR.ashRate)) * AMBIENT.ash.max) : 0,
    embers: AIR.embers ? Math.round(Math.min(1, Math.max(0, AIR.emberRate)) * AMBIENT.embers.max) : 0,
  });

  return {
    tick(dt) {
      if (!page.scene || !page.camera) return;
      const name = String(page.levelName?.() ?? '').toLowerCase();
      if (name !== level) {
        level = name;
        // The tuner sets the level's row when it has one (gfx-lab.js); with
        // the lab off, the level's own air.
        if (airLevel !== name) setAir(null, name);
      }
      time += dt;
      // A gusting wind that also swings a little (battle-smoke.js and the
      // plumes drift on it too, on every level).
      const gust = 1 + AIR.gusts * (Math.sin(time * 0.13) * 0.6 + Math.sin(time * 0.41 + 1.3) * 0.4);
      const heading = (AIR.windDir ?? 0) * Math.PI / 180 + Math.sin(time * 0.05) * 0.35;
      wind.set(Math.sin(heading), 0, Math.cos(heading)).multiplyScalar(Math.max(0, AIR.windSpeed) * Math.max(0.2, gust));
      const n = off ? { ash: 0, embers: 0 } : drawn();
      if (!n.ash && !n.embers) { if (group?.parent) group.parent.remove(group); return; }
      build();
      if (group.parent !== page.scene) page.scene.add(group);
      travel.addScaledVector(wind, dt);
      const cam = page.camera;
      const h = page.viewHeight?.() ?? innerHeight;
      const scale = h / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov ?? 60) / 2));
      ash.geometry.setDrawRange(0, n.ash);
      embers.geometry.setDrawRange(0, n.embers);
      if (GPU) { ash.geometry.instanceCount = n.ash; embers.geometry.instanceCount = n.embers; }
      ash.visible = n.ash > 0;
      embers.visible = n.embers > 0;
      for (const pts of [ash, embers]) {
        const u = pts.material.uniforms;
        const isEmber = pts === embers;
        const spec = isEmber ? AMBIENT.embers : AMBIENT.ash;
        const k = Math.max(0.05, isEmber ? AIR.emberSize : AIR.ashSize);
        u.uSize.value.set(spec.size[0] * k, spec.size[1] * k);
        u.uLift.value = isEmber ? AIR.emberRise : -AIR.ashFall;
        u.uLife.value = Math.max(0.3, AIR.emberLife);
        u.uCenter.value.copy(cam.position);
        u.uTravel.value.copy(travel).multiplyScalar(isEmber ? 1.3 : 1);
        u.uTime.value = time;
        u.uScale.value = scale;
      }
    },
    get on() { return !!group?.parent; },
    /** The wind the air drifts on (m/s; zero until a level has run it). */
    get wind() { return wind; },
    get state() { return { ...AIR, ...drawn(), level } },
  };
}

/** The tuner's AIR section: built into `slot`, moving `AIR`. `onChange()`
 *  after any button or slider (the tuner saves the level's row). */
export function mountAirPanel(slot, onChange = null) {
  const sliders = [
    ['ashRate', 'Ash rate', 0, 1, 0.01, 2],
    ['ashSize', 'Ash size x', 0.3, 3, 0.05, 2],
    ['ashFall', 'Ash fall (m/s)', 0, 2, 0.05, 2],
    ['emberRate', 'Ember rate', 0, 1, 0.01, 2],
    ['emberSize', 'Ember size x', 0.3, 3, 0.05, 2],
    ['emberRise', 'Ember rise (m/s)', -1, 2, 0.05, 2],
    ['emberLife', 'Ember life (s)', 0.5, 15, 0.5, 1],
    ['windSpeed', 'Wind (m/s)', 0, 15, 0.1, 1],
    ['windDir', 'Wind toward (deg)', 0, 360, 5, 0],
    ['gusts', 'Gusts', 0, 1, 0.05, 2],
  ];
  slot.style.cssText = 'margin:4px 0 8px;border-top:1px solid rgba(255,208,64,0.3);padding-top:6px';
  slot.innerHTML = `
    <div style="color:#ffd040;margin-bottom:2px">ASH AND EMBERS</div>
    <div style="display:flex;gap:3px;margin:2px 0 4px">
      <button data-ak="ash" style="flex:1;padding:1px 0">Ash</button>
      <button data-ak="embers" style="flex:1;padding:1px 0">Embers</button>
    </div>
    ${sliders.map(([k, label, min, max, step]) => `<label style="display:block;margin-top:2px">${label} <span data-av="${k}"></span>
      <input data-as="${k}" type="range" min="${min}" max="${max}" step="${step}" style="width:100%"></label>`).join('')}
    <div style="opacity:0.7;margin-top:2px">Its own wind, apart from the weather's; the smoke drifts on it too.</div>`;
  const show = () => {
    for (const b of slot.querySelectorAll('[data-ak]')) {
      const on = !!AIR[b.dataset.ak];
      b.style.background = on ? '#ffd040' : '';
      b.style.color = on ? '#1a1408' : '';
      b.style.fontWeight = on ? '600' : '';
    }
    for (const [k, , , , , digits] of sliders) {
      slot.querySelector(`[data-as="${k}"]`).value = AIR[k] ?? 0;
      slot.querySelector(`[data-av="${k}"]`).textContent = (+(AIR[k] ?? 0)).toFixed(digits);
    }
  };
  for (const b of slot.querySelectorAll('[data-ak]')) {
    b.addEventListener('click', () => { AIR[b.dataset.ak] = !AIR[b.dataset.ak]; show(); onChange?.(); });
  }
  for (const [k, , , , , digits] of sliders) {
    const input = slot.querySelector(`[data-as="${k}"]`);
    input.addEventListener('input', () => {
      AIR[k] = Number(input.value);
      slot.querySelector(`[data-av="${k}"]`).textContent = AIR[k].toFixed(digits);
      onChange?.();
    });
  }
  show();
  return { show };
}
