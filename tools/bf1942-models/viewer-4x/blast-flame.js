// Local mod (features/blast-effects): flames close up, as a volume.
//
// The owner, 2026-12-04: "we both know the flame effect is not good enough
// yet." A burning wreck's or a ground fire's flames are sprite tongues
// (blast-fx.js `stepSources`); seen from a few metres they are flat cards.
// The nearest few fires (`BLAST_FX.flames`) are drawn here instead: an upright
// box raymarched through noise rising through a few plumes,
// coloured by the same black-body ramp as the rest of the fire. The technique
// is the one THREE.Fire made common (a box, a noise field rising through it;
// @wolffo/three-fire, MIT, is a current port); this is written for this page,
// not copied.
//
// A fire burns for up to 80 s while the camera moves, so a fire does not
// pick its form once: blast-fx.js fades a fire's volume in and its sprite
// tongues out (and back) over about half a second as it enters or leaves the
// nearest few, so nothing pops.

import * as THREE from './vendor/three.module.js';
import { GPU } from './gpu-renderer.js';
import { createFlameNode } from './blast-volume-tsl.js';
import { blastNoise } from './blast-volume.js';
import { blastFogUniforms, blastDepthUniforms, BLAST_FOG_DEFINES, BLAST_FOG_VERTEX, BLAST_FOG_FRAGMENT, BLAST_DEPTH_FRAGMENT } from './blast-fog.js';

const VERT = /* glsl */`
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vec4 w = modelMatrix * vec4( position, 1.0 );
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  // The fog is reckoned a third of the way up the flame (the box's foot is
  // its origin, its height the y scale): the ground fog sits low.
  vec4 mvPosition = viewMatrix * vec4( modelMatrix[ 3 ].xyz + modelMatrix[ 1 ].xyz * 0.3, 1.0 );
  ${BLAST_FOG_VERTEX}
}`;

const FRAG = /* glsl */`
precision highp sampler3D;
uniform sampler3D uNoise;
uniform vec3 uBase;        // the fire's foot
uniform vec2 uSize;        // radius, height (m)
uniform vec3 uBoxMin;
uniform vec3 uBoxMax;
uniform float uTime;
uniform float uSeed;
uniform float uK;          // how fierce, 0..1 (its age, and the fade in or out)
uniform vec4 uPlume[ 3 ];  // each plume: x, z off the middle (share of the radius), strength, its own clock
uniform vec3 uWind;        // m/s (blast-fx.js)
uniform float uGlow;
varying vec3 vWorld;
${BLAST_FOG_FRAGMENT}
${BLAST_DEPTH_FRAGMENT}

vec3 fireRamp( float h ) {
  h = clamp( h, 0.0, 1.0 );
  vec3 c = vec3( smoothstep( 0.05, 0.4, h ), smoothstep( 0.3, 0.75, h ), smoothstep( 0.7, 1.0, h ) );
  return c * ( 0.2 + 2.4 * h * h );
}

// Two octaves: the billows are the shape; a third cost a fetch a step for
// detail the bloom and the motion hide.
float fbm( vec3 p ) {
  float s = texture( uNoise, p ).r * 0.5;
  s += texture( uNoise, p * 2.03 + vec3( 0.31, 0.17, 0.43 ) ).r * 0.25;
  return s / 0.75;
}

void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize( vWorld - ro );
  vec3 inv = 1.0 / rd;
  vec3 ta = ( uBoxMin - ro ) * inv, tb = ( uBoxMax - ro ) * inv;
  vec3 tn = min( ta, tb ), tf = max( ta, tb );
  float t0 = max( max( max( tn.x, tn.y ), tn.z ), 0.0 );
  // Stopped at the world: a hull in front of the flames, or round them,
  // hides them as a solid would (the owner, 2026-12-04: they read as "an
  // overlay", the same shape whatever part of the vehicle blocked them).
  float t1 = min( min( min( tf.x, tf.y ), tf.z ), sceneRayLimit( rd ) );
  if ( t1 <= t0 ) discard;

  // 20 steps; the flame is nearly opaque, so most rays stop early.
  const int N = 20;
  float dt = ( t1 - t0 ) / float( N );
  float jit = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
  float r = uSize.x, h = uSize.y;
  vec3 col = vec3( 0.0 );
  float T = 1.0;
  // Not one pile (a pile read as a campfire, the owner, 2026-12-04) but a
  // few plumes where the fuel burns through, each narrowing to its tip and
  // heaving on its own clock, about every two seconds (the noise has 64 cells
  // to a unit: 0.01 a second is 0.6 cells; halved from 0.02, the owner,
  // 2026-12-14: far too fast). Their heights, once a pixel.
  float tops[ 3 ];
  float topMax = 0.0;
  for ( int k = 0; k < 3; k ++ ) {
    float heave = smoothstep( 0.25, 0.75, texture( uNoise, vec3( uPlume[ k ].w, uTime * 0.01, uSeed * 0.13 ) ).r );
    tops[ k ] = uPlume[ k ].z * ( 0.5 + 0.5 * heave );
    topMax = max( topMax, tops[ k ] );
  }
  for ( int i = 0; i < N; i ++ ) {
    vec3 p = ro + rd * ( t0 + ( float( i ) + jit ) * dt );
    vec3 m = p - uBase;                       // metres from the foot
    // Straight up, whatever the wind: a lean of 0.18 x the wind a metre
    // laid it over by 40 degrees on Berlin, flames "sideways" (the owner,
    // 2026-12-04). The smoke above it still drifts on the wind.
    vec3 q = vec3( m.x / r, m.y / h, m.z / r );
    if ( q.y < 0.0 || q.y > min( 1.0, topMax * 1.2 ) ) continue;
    if ( length( q.xz ) > 1.25 ) continue;
    // Billows about a metre across, rising at about 1.3 m/s (halved from
    // 2.6, 2026-12-14), in metres: the same size in a small fire and a big one.
    vec3 np = vec3( m.x * 0.06, m.y * 0.035 - uTime * 0.045, m.z * 0.06 ) + uSeed;
    float n = clamp( ( fbm( np ) - 0.5 ) * 3.2, - 1.0, 1.0 );
    float n2 = clamp( ( texture( uNoise, np * 1.9 + 3.1 ).r - 0.5 ) * 3.2, - 1.0, 1.0 );
    vec2 w = q.xz + vec2( n, n2 ) * 0.18 * ( 0.2 + q.y );
    float f = - 1.0, ytop = 1.0;
    for ( int k = 0; k < 3; k ++ ) {
      float yt = q.y / tops[ k ];
      float rp = 0.45 * ( 1.0 - pow( min( yt, 1.0 ), 1.8 ) ) * ( 0.8 + 0.4 * uPlume[ k ].z );
      float fk = rp - length( w - uPlume[ k ].xy ) + n * 0.12;
      if ( fk > f ) { f = fk; ytop = yt; }
    }
    float d = smoothstep( 0.0, 0.08, f ) * smoothstep( 0.0, 0.05, q.y ) * uK;
    if ( d < 0.002 ) continue;
    // Hot through a plume's body, yellow in its core, orange at its edge,
    // soot only at its tip.
    float heat = clamp( 0.45 + 2.5 * f + n * 0.1 - ytop * 0.35, 0.0, 1.0 ) * ( 0.55 + 0.25 * uK );
    vec3 e = fireRamp( heat ) * ( 1.0 + 1.5 * heat * heat * heat ) * uGlow;
    float soot = smoothstep( 0.28, 0.1, heat );
    float a = 1.0 - exp( - d * dt * 3.0 / r );
    col += T * a * mix( e, vec3( 0.02 ), soot );
    T *= 1.0 - a;
    if ( T < 0.03 ) break;
  }
  float alpha = 1.0 - T;
  if ( alpha + col.r < 0.003 ) discard;
  gl_FragColor = blastFog( vec4( col, alpha ) );
}`;

/**
 * The flame slots. `shared`: blast-fx.js's uniforms (`uGlow`, `uTime`) by
 * reference; the fog is the game's own (blast-fog.js). `config`:
 * `BLAST_FX.flames`.
 */
/** A fire's plumes, from its seed: the main one near the middle, two
 *  smaller ones off it, each with its own clock. */
function setPlumes(out, seed) {
  let x = Math.floor((seed % 1) * 1e6 + seed * 7919) >>> 0 || 1;
  const rnd = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let k = 0; k < 3; k++) {
    const a = rnd() * 6.283, d = k === 0 ? rnd() * 0.15 : 0.3 + rnd() * 0.3;
    out[k].set(Math.cos(a) * d, Math.sin(a) * d, k === 0 ? 1 : 0.55 + rnd() * 0.35, rnd());
  }
}

export function createBlastFlames(page, shared, config) {
  const slots = [];
  let warm = null;
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);

  function make() {
    const uniforms = {
      uNoise: { value: blastNoise() }, uBase: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector2(1, 2) },
      uBoxMin: { value: new THREE.Vector3() }, uBoxMax: { value: new THREE.Vector3() },
      uSeed: { value: 0 }, uK: { value: 0 },
      uPlume: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
      uWind: shared.uWind, uTime: shared.uTime, uGlow: shared.uGlow, ...blastFogUniforms(), ...blastDepthUniforms(),
    };
    const mat = (inside) => GPU ? createFlameNode(uniforms, inside) : new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false,
      defines: { ...BLAST_FOG_DEFINES }, fog: true,
      side: inside ? THREE.BackSide : THREE.FrontSide, depthTest: !inside,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const front = mat(false), back = mat(true);
    const mesh = new THREE.Mesh(geo, front);
    mesh.name = 'blast-flame';
    mesh.renderOrder = 6;
    mesh.userData.lateFx = true;
    mesh.visible = false;
    const slot = { mesh, uniforms, front, back, owner: null };
    slots.push(slot);
    return slot;
  }

  return {
    /**
     * Draw these fires this frame: `list` of { owner, x, y, z, r, h, k, seed }
     * (r, h in m; k 0..1). Slots follow their owner from frame to frame.
     */
    sync(list) {
      if (!page.scene) return;
      const cam = page.camera?.position;
      for (const s of slots) s.used = false;
      for (const f of list) {
        let s = slots.find(x => x.owner === f.owner) ?? slots.find(x => !x.used && !list.some(g => g.owner === x.owner));
        if (!s) s = slots.length < config.max + 2 ? make() : null;
        if (!s) continue;
        s.owner = f.owner;
        s.used = true;
        if (s.mesh.parent !== page.scene) page.scene.add(s.mesh);
        const u = s.uniforms;
        const pad = 1.3;   // the plumes lick sideways past the radius
        u.uBase.value.set(f.x, f.y, f.z);
        u.uSize.value.set(f.r, f.h);
        if (u.uSeed.value !== f.seed || s.plumed !== f.seed) setPlumes(u.uPlume.value, f.seed), s.plumed = f.seed;
        u.uSeed.value = f.seed;
        u.uK.value = f.k;
        const x0 = f.x - f.r * pad, x1 = f.x + f.r * pad;
        const z0 = f.z - f.r * pad, z1 = f.z + f.r * pad;
        u.uBoxMin.value.set(x0, f.y, z0);
        u.uBoxMax.value.set(x1, f.y + f.h, z1);
        s.mesh.position.set((x0 + x1) / 2, f.y, (z0 + z1) / 2);
        s.mesh.scale.set(x1 - x0, f.h, z1 - z0);
        s.mesh.updateMatrixWorld(true);
        const inside = cam && cam.x > x0 - 0.1 && cam.x < x1 + 0.1 && cam.z > z0 - 0.1 && cam.z < z1 + 0.1
          && cam.y > f.y - 0.2 && cam.y < f.y + f.h * 1.05;
        s.mesh.material = inside ? s.back : s.front;
        s.mesh.visible = true;
      }
      for (const s of slots) if (!s.used) { s.mesh.visible = false; s.owner = null; }
    },
    prewarm() {
      const s = slots[0] ?? make();
      warm ??= [s.front, s.back].map(m => new THREE.Mesh(geo, m));
      return warm;
    },
    clear() { for (const s of slots) { s.mesh.visible = false; s.owner = null; } },
    stats() { return { flames: slots.filter(s => s.mesh.visible).length, flameSlots: slots.length }; },
  };
}
