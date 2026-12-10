// Local mod: buildings burning, their smoke standing over the city
// (features/smoke-plumes).
//
// The owner: "larger plumes of smoke from larger fires in various buildings in
// the map, buildings you can't enter. They should go pretty high and can vary
// in strength/diameter, but try to make them processing friendly... Black
// smoke." A handful of roofs over the play area burn for the whole round, each
// a column of black smoke rising a hundred to two hundred and sixty metres,
// bent by the wind (ambient-particles.js), and a few flames licking at its
// foot.
//
// Cost: nothing on the CPU per frame but a few uniforms. Every puff is an
// instance whose place in its column is worked out in the vertex shader from
// the time (it rises from the roof to the top, widening and greying, then
// starts again at the roof, each on its own phase), so all the plumes are one
// draw of a few hundred quads, and their flames another. The roofs are found
// once a level with the collider: tops of solid buildings at least 8 m over
// the street (a roof a ray stops on from above is a shell's, not a room's).

import * as THREE from './vendor/three.module.js';
import { blastFogUniforms } from './blast-fog.js';
import { LIGHT_RATIO } from './gfx-lab.js';
import { isBerlin } from './post-fx.js';
import { GPU } from './gpu-renderer.js';
import { createPlumeMaterials } from './smoke-plumes-tsl.js';

export const PLUMES = {
  /** How many, and how far apart at least (m). Play test 2 ("more
   *  locations"): was 6..8 at 110 m, which Berlin's spacing held to five. */
  count: [10, 13], apart: 55,
  /** And beyond the play area, where no roof collides: columns rising out
   *  of the skyline in a ring this far from the control points' centre (m),
   *  their foot this high over the terrain, hidden among the houses (no
   *  flames: nobody sees them). Berlin has only 44..49 colliding roofs in
   *  the whole search, 12 or so of them 55 m apart. */
  skyline: { count: [6, 9], ring: [260, 400], footOver: 14, apart: 60 },
  /** A roof: this far over the terrain under it (m), its face this upward. */
  roofOver: 8, roofUp: 0.7,
  /** The area searched: the control points' box and this round it (m), on a
   *  grid of `step` m. */
  margin: 320, step: 12,
  /** By strength s 0..1: height (m), the column's radius at its foot and at
   *  its top (m), its rise (m/s), its puffs, its opacity. */
  height: [90, 260], footRadius: [3, 8], topRadius: [16, 46], rise: [4.5, 9],
  puffs: [26, 60], opacity: [0.45, 0.75],
  /** Flames at the foot, a plume. */
  flames: [4, 12],
  /** The level's haze on them (as the bombers'): a column a few hundred
   *  metres off stays a dark shape. */
  haze: 0.55,
  /** How far the wind leans a column: its drift at the top, a share of the
   *  wind's travel over the puff's climb. */
  lean: 0.8,
};

const rand = (a, b) => a + Math.random() * (b - a);
const lerp = ([a, b], t) => a + (b - a) * t;

function puffTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, d = rnd() * 28;
    const x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, r = 16 + rnd() * 28;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.24)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  return new THREE.CanvasTexture(c);
}

function flameTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 38, 0, 32, 38, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const PUFF_VERT = `
#include <fog_pars_vertex>
attribute vec4 aFoot;    // x, y, z, seed
attribute vec4 aShape;   // height, foot radius, top radius, rise
attribute vec4 aLook;    // opacity, darkness, size scale, spin
uniform float uTime;
uniform vec2 uWind;
uniform float uLean;
varying vec2 vUv;
varying float vAlpha;
varying float vShade;
varying float vDepth;
void main() {
  vUv = uv;
  float seed = aFoot.w;
  float H = aShape.x, r0 = aShape.y, r1 = aShape.z, v = aShape.w;
  // Its place in the column: a loop from the roof to the top.
  float age = fract( uTime * v / H + seed );
  float h = H * age;
  float climb = h / v;
  // Wider as it rises, and off the axis by its own share, turning slowly.
  float r = mix( r0, r1, pow( age, 0.8 ) );
  float ang = seed * 61.7 + uTime * 0.05 * ( fract( seed * 3.1 ) - 0.5 );
  float off = r * 0.55 * sqrt( fract( seed * 7.13 ) );
  vec3 c = aFoot.xyz + vec3( cos( ang ) * off, h, sin( ang ) * off );
  // The wind leans it, more the higher it has climbed.
  c.xz += uWind * climb * uLean * ( 0.35 + 0.65 * age );
  // A slow billow.
  c.x += sin( uTime * 0.21 + seed * 40.0 ) * r * 0.15;
  c.z += cos( uTime * 0.17 + seed * 23.0 ) * r * 0.15;
  vec3 right = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
  vec3 up = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] );
  float size = mix( r0 * 1.7, r1 * 1.5, age ) * aLook.z;
  float rot = seed * 6.28 + uTime * aLook.w;
  float cs = cos( rot ), sn = sin( rot );
  vec2 p = vec2( position.x * cs - position.y * sn, position.x * sn + position.y * cs ) * size;
  vec3 world = c + right * p.x + up * p.y;
  vec4 mv = viewMatrix * vec4( world, 1.0 );
  vDepth = - mv.z;
  vec4 mvPosition = mv;
  #include <fog_vertex>
  // In at the roof, a long body, thinning out at the top; thin at the eye.
  float env = smoothstep( 0.0, 0.05, age ) * ( 1.0 - smoothstep( 0.55, 1.0, age ) );
  float nearFade = smoothstep( 0.3 * size, 1.2 * size, length( c - cameraPosition ) );
  vAlpha = aLook.x * env * nearFade;
  // Black at the fire, greyer as it thins.
  vShade = mix( aLook.y, 0.55, age * 0.7 );
  gl_Position = projectionMatrix * mv;
}`;

const PUFF_FRAG = `
#include <fog_pars_fragment>
uniform sampler2D map;
uniform vec3 uFogColor;
uniform vec2 uFog;
uniform float uHaze;
uniform vec3 uLit;
varying vec2 vUv;
varying float vAlpha;
varying float vShade;
varying float vDepth;
void main() {
  float a = texture2D( map, vUv ).a * vAlpha;
  if ( a < 0.004 ) discard;
  // uLit: the lighting test's tuned light against the level's (gfx-lab.js
  // LIGHT_RATIO), 1 without it.
  vec3 col = uFogColor * 0.5 * vShade * uLit;
  gl_FragColor = vec4( col, a );
  #include <fog_fragment>
}`;

const FLAME_VERT = `
attribute vec4 aFoot;    // x, y, z, seed
attribute vec4 aFlame;   // spread radius, size, rate, unused
uniform float uTime;
varying vec2 vUv;
varying float vAlpha;
void main() {
  vUv = uv;
  float seed = aFoot.w;
  float age = fract( uTime * aFlame.z + seed );
  float ang = seed * 37.1;
  float off = aFlame.x * sqrt( fract( seed * 5.3 ) );
  vec3 c = aFoot.xyz + vec3( cos( ang ) * off, age * aFlame.y * 1.4, sin( ang ) * off );
  vec3 right = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
  vec3 up = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] );
  float size = aFlame.y * ( 1.0 - 0.6 * age );
  vec3 world = c + right * position.x * size + up * position.y * size * 1.4;
  gl_Position = projectionMatrix * viewMatrix * vec4( world, 1.0 );
  float flicker = 0.65 + 0.35 * sin( uTime * ( 9.0 + seed * 7.0 ) + seed * 50.0 );
  vAlpha = flicker * ( 1.0 - age ) * smoothstep( 0.0, 0.1, age );
}`;

const FLAME_FRAG = `
uniform sampler2D map;
varying vec2 vUv;
varying float vAlpha;
void main() {
  float a = texture2D( map, vUv ).a * vAlpha;
  if ( a < 0.01 ) discard;
  // Past 1: the bloom takes it (post-fx.js).
  gl_FragColor = vec4( vec3( 2.4, 0.9, 0.25 ) * a, a );
}`;

/**
 * The page's burning buildings. `page`: `scene`, `camera`, `collider()`,
 * `groundAt(x, z)`, `points()` (the control points, [x, y, z] each),
 * `levelName()`, `wind()` (a Vector3, m/s), read live.
 */
export function createSmokePlumes(page) {
  const param = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('plumes') : null;
  let level = null, on = false, puffs = null, flames = null, sites = [], placeIn = 0, time = 0, tries = 0;
  const wind = new THREE.Vector2(), _w = new THREE.Vector2();
  let tex = null, flameTex = null;

  /** Roofs over the play area: tops of solid buildings well over the street. */
  function findRoofs() {
    const col = page.collider?.();
    const pts = page.points?.() ?? [];
    if (!col?.cast || !pts.length) return null;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
    x0 -= PLUMES.margin; x1 += PLUMES.margin; z0 -= PLUMES.margin; z1 += PLUMES.margin;
    const roofs = [];
    for (let x = x0; x <= x1; x += PLUMES.step) {
      for (let z = z0; z <= z1; z += PLUMES.step) {
        const ground = page.groundAt?.(x, z);
        if (!Number.isFinite(ground)) continue;
        const top = ground + 300;
        const h = col.cast(x, top, z, 0, -1, 0, 300, -1);
        if (!h || h.kind !== 'object') continue;
        const y = top - h.t;
        if (y - ground < PLUMES.roofOver) continue;
        // Two-sided faces: a roof's normal may come back pointing down.
        if (Number.isFinite(h.ny) && Math.abs(h.ny) < PLUMES.roofUp) continue;
        roofs.push([x, y, z]);
      }
    }
    return roofs;
  }

  function choose(roofs) {
    const n = Math.round(rand(PLUMES.count[0], PLUMES.count[1]));
    const pool = roofs.slice();
    const out = [];
    while (out.length < n && pool.length) {
      const i = (Math.random() * pool.length) | 0;
      const r = pool.splice(i, 1)[0];
      if (out.every(o => Math.hypot(o[0] - r[0], o[2] - r[2]) >= PLUMES.apart)) out.push(r);
    }
    return out;
  }

  /** Points round the play area for the skyline's columns. */
  function skyline() {
    const pts = page.points?.() ?? [];
    if (!pts.length) return [];
    let cx = 0, cz = 0;
    for (const p of pts) { cx += p[0]; cz += p[2]; }
    cx /= pts.length; cz /= pts.length;
    const S = PLUMES.skyline;
    const n = Math.round(rand(S.count[0], S.count[1]));
    const out = [];
    for (let tries = 0; out.length < n && tries < n * 20; tries++) {
      const a = Math.random() * Math.PI * 2, r = rand(S.ring[0], S.ring[1]);
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      const g = page.groundAt?.(x, z);
      if (!Number.isFinite(g)) continue;
      if (out.some(o => Math.hypot(o[0] - x, o[2] - z) < S.apart)) continue;
      out.push([x, g + S.footOver, z, true]);
    }
    return out;
  }

  function build(chosen) {
    tex ??= puffTexture();
    flameTex ??= flameTexture();
    sites = chosen.map(p => {
      // Strength: most fires middling, a few great ones.
      const s = Math.min(1, Math.max(0.2, Math.pow(Math.random(), 0.8)));
      return { at: p, s, hidden: !!p[3] };
    });
    const totalPuffs = sites.reduce((n, st) => n + Math.round(lerp(PLUMES.puffs, st.s)), 0);
    const totalFlames = sites.reduce((n, st) => n + (st.hidden ? 0 : Math.round(lerp(PLUMES.flames, st.s))), 0);
    const aFoot = new Float32Array(totalPuffs * 4), aShape = new Float32Array(totalPuffs * 4), aLook = new Float32Array(totalPuffs * 4);
    const fFoot = new Float32Array(totalFlames * 4), fFlame = new Float32Array(totalFlames * 4);
    let k = 0, j = 0;
    for (const st of sites) {
      const s = st.s;
      const H = lerp(PLUMES.height, s) * rand(0.85, 1.1);
      const r0 = lerp(PLUMES.footRadius, s), r1 = lerp(PLUMES.topRadius, s) * rand(0.8, 1.15);
      const v = lerp(PLUMES.rise, s);
      const n = Math.round(lerp(PLUMES.puffs, s));
      const opacity = lerp(PLUMES.opacity, s);
      for (let i = 0; i < n; i++, k++) {
        aFoot.set([st.at[0], st.at[1] + 1, st.at[2], (i + Math.random() * 0.8) / n], k * 4);
        aShape.set([H, r0, r1, v], k * 4);
        aLook.set([opacity * rand(0.75, 1.1), rand(0.05, 0.22), rand(0.8, 1.2), rand(-0.12, 0.12)], k * 4);
      }
      const m = Math.round(lerp(PLUMES.flames, s));
      for (let i = 0; i < (st.hidden ? 0 : m); i++, j++) {
        fFoot.set([st.at[0], st.at[1] + 0.3, st.at[2], Math.random()], j * 4);
        fFlame.set([r0 * 0.8, rand(2, 3.5 + 3 * s), rand(0.8, 1.6), 0], j * 4);
      }
    }
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setAttribute('uv', quad.getAttribute('uv'));
    geo.setAttribute('aFoot', new THREE.InstancedBufferAttribute(aFoot, 4));
    geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(aShape, 4));
    geo.setAttribute('aLook', new THREE.InstancedBufferAttribute(aLook, 4));
    geo.instanceCount = totalPuffs;
    const puffU = {
      map: { value: tex }, uTime: { value: 0 }, uWind: { value: wind }, uLean: { value: PLUMES.lean },
      uFogColor: { value: new THREE.Color(0.5, 0.5, 0.5) }, uFog: { value: new THREE.Vector2(0, 0) },
      uHaze: { value: PLUMES.haze }, uLit: { value: new THREE.Color(1, 1, 1) },
    };
    const flameU = { map: { value: flameTex }, uTime: { value: 0 } };
    const tsl = GPU ? createPlumeMaterials(puffU, flameU) : null;
    puffs = new THREE.Mesh(geo, tsl ? tsl.puffs : new THREE.ShaderMaterial({
      vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG, transparent: true, depthWrite: false, uniforms: { ...puffU, ...blastFogUniforms() }, fog: true,
    }));
    puffs.name = 'smoke-plumes';
    puffs.frustumCulled = false;
    puffs.renderOrder = 3;
    const fgeo = new THREE.InstancedBufferGeometry();
    fgeo.index = quad.index;
    fgeo.setAttribute('position', quad.getAttribute('position'));
    fgeo.setAttribute('uv', quad.getAttribute('uv'));
    fgeo.setAttribute('aFoot', new THREE.InstancedBufferAttribute(fFoot, 4));
    fgeo.setAttribute('aFlame', new THREE.InstancedBufferAttribute(fFlame, 4));
    fgeo.instanceCount = totalFlames;
    flames = new THREE.Mesh(fgeo, tsl ? tsl.flames : new THREE.ShaderMaterial({
      vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, uniforms: flameU,
    }));
    flames.name = 'smoke-plume-fires';
    flames.frustumCulled = false;
    flames.renderOrder = 3;
    // Drawn after the occlusion (map.html `drawLateFx`).
    puffs.userData.lateFx = true;
    flames.userData.lateFx = true;
    page.scene.add(puffs, flames);
  }

  function clear() {
    for (const m of [puffs, flames]) {
      if (!m) continue;
      m.removeFromParent();
      m.geometry.dispose();
      m.material.dispose();
    }
    puffs = flames = null;
    sites = [];
  }

  return {
    tick(dt) {
      if (!page.scene || !page.camera) return;
      const name = page.levelName?.() ?? '';
      if (name !== level) {
        level = name;
        clear();
        on = param === '1' || (param !== '0' && isBerlin(name));
        placeIn = 0; tries = 0;
      }
      if (!on) return;
      if (!puffs) {
        // The collider and the control points come a moment after the name.
        placeIn -= dt;
        if (placeIn > 0) return;
        placeIn = 1;
        // Nothing yet: the statics stream in after the level's name and its
        // control points, so an empty search is tried again a second later
        // (for a minute), not taken as a level with no roofs.
        const roofs = findRoofs();
        if (!roofs || !roofs.length) {
          tries += 1;
          if (tries > 60) on = false;
          return;
        }
        const chosen = choose(roofs);
        if (!chosen.length) { on = false; return; }
        build([...chosen, ...skyline()]);
      }
      time += dt;
      const w = page.wind?.();
      if (w) wind.lerp(_w.set(w.x, w.z), Math.min(1, dt * 0.3));
      const u = puffs.material.uniforms;
      u.uTime.value = time;
      flames.material.uniforms.uTime.value = time;
      const fog = page.scene.fog;
      if (fog?.isFog) { u.uFogColor.value.copy(fog.color); u.uFog.value.set(fog.near, fog.far); }
      if (u.uLit) u.uLit.value.setRGB(LIGHT_RATIO.r, LIGHT_RATIO.g, LIGHT_RATIO.b);
      else u.uFog.value.set(0, 0);
    },
    get stats() {
      return {
        on, sites: sites.map(st => ({ at: st.at.slice(0, 3).map(v => Math.round(v)), strength: +st.s.toFixed(2), skyline: st.hidden })),
        puffs: puffs?.geometry.instanceCount ?? 0, flames: flames?.geometry.instanceCount ?? 0,
      };
    },
  };
}
