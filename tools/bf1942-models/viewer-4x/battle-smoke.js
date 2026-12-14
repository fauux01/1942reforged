// Local mod: smoke that stays (features/combat-light).
//
// Retail's blasts throw their smoke and it is gone in a few seconds. The
// owner asked for the fog of war: a grenade's, a rocket's, a shell's smoke
// hanging over the place it burst for 20..30 s, spreading and drifting with
// the wind, so a fought-over street fills with it and is hard to see across.
// The same puffs, small and quick, are the smoke off a gun barrel run hot
// (`barrel`).
//
// Camera-facing quads in one instanced draw (a point sprite has a size cap a
// 10 m cloud is past), soft-edged, turning slowly, lit by a flat grey, faded
// out at the eye so the camera never sits inside a hard-edged card, and into
// the level's fog at range.

import * as THREE from './vendor/three.module.js';
import { LIGHT_RATIO } from './gfx-lab.js';
import { blastFogUniforms } from './blast-fog.js';
import { GPU } from './gpu-renderer.js';
import { createBattleSmokeMaterial } from './battle-smoke-tsl.js';

export const SMOKE = {
  max: 1200,
  /** A blast's cloud: puffs, life (s), start and end size (m), at a splash
   *  radius of 6 m (scaled by the radius). */
  blast: { puffs: 12, life: [20, 30], size: [2.2, 9], opacity: 0.55 },
  hull: { puffs: 22, life: [25, 35], size: [3, 13], opacity: 0.6 },
  /** A flak shell's burst at altitude (bomber-flyover.js): a small black
   *  cloud that thins out in a few seconds. `shade` darkens the grey. */
  flak: { puffs: 5, life: [6, 9], size: [2.5, 9], opacity: 0.7, shade: 0.28, range: 1200 },
  /** Masonry dust off a breaking wall (destructible.js): light, tan, not
   *  long. */
  dust: { puffs: 6, life: [5, 10], size: [1.2, 5], opacity: 0.45, shade: 1.9 },
  /** A hot barrel's wisp. */
  barrel: { life: [1.4, 2.6], size: [0.12, 0.9], opacity: 0.32 },
  /** Local mod: a machine gun's round leaves a little smoke at the muzzle
   *  that stays where it was made while the gun moves on (the owner). */
  shot: { life: [0.9, 1.6], size: [0.1, 0.75], opacity: 0.16 },
  /** Local mod: dust off a rolling wheel or track (vehicle-motion-smoke.js):
   *  brown, very thin, short. The rate is per dust point at `fullSpeed`. */
  wheel: { life: [1.1, 2.2], size: [0.5, 2.8], opacity: 0.09, shade: 1.75, rate: 14, fullSpeed: 14 },
  /** Local mod: a running engine's exhaust: dark, thin, quick. Rate per
   *  pipe, idle and at full throttle. */
  exhaust: { life: [0.7, 1.4], size: [0.12, 0.9], opacity: 0.16, shade: 0.32, rate: [5, 16] },
  /** Local mod: the black cough of an engine starting. */
  startup: { puffs: 9, life: [2, 3.5], size: [0.5, 3.2], opacity: 0.5, shade: 0.2 },
  /** Local mod (smoke-screens.js): a smoke grenade's screen: white, thick,
   *  poured from where it lies at `rate` puffs a second for its burn time,
   *  each puff spreading to `size` and living `life`. */
  screen: { rate: 7, life: [10, 16], size: [1.2, 6.5], opacity: 0.85, shade: 2.1, spread: 1.6 },
  /** Local mod (features/plane-wingtip-vapour, vehicle-motion-smoke.js): the
   *  mist an aircraft whips off the sea flying low and fast. White, thin,
   *  short; the rate is per second for the whole plane at full strength. */
  seaSpray: { life: [0.8, 1.9], size: [0.5, 4.5], opacity: 0.15, shade: 2.3, rate: 150 },
  /** Local mod (backblast.js): a launcher's jet out of the back of its tube,
   *  grey-white, fast at first and dragged to a stop in a few metres; and the
   *  dust it lifts off the ground behind, tan and low. */
  backJet: { puffs: 18, life: [3, 5.5], size: [0.35, 3.4], opacity: 0.8, shade: 1.7, speed: [8, 22], spread: 0.2 },
  backDust: { puffs: 18, life: [4, 8], size: [0.8, 4.8], opacity: 0.7, shade: 1.85, speed: [3, 9] },
  /** Its own rise and the wind's drift (m/s). */
  rise: 0.25,
  /** Nothing farther than this from the camera is started (m). */
  range: 320,
};

function puffTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  // Overlapping soft blobs: a cloud, not a disc.
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 22; i++) {
    const a = rnd() * Math.PI * 2, d = rnd() * 30;
    const x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, r = 18 + rnd() * 26;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.22)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  return new THREE.CanvasTexture(c);
}

const VERT = `
#include <fog_pars_vertex>
attribute vec4 iPos;    // xyz, rotation
attribute vec4 iLook;   // size, alpha, shade, unused
varying vec2 vUv;
varying float vAlpha;
varying float vShade;
varying float vDepth;
void main() {
  vUv = uv;
  vec3 right = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
  vec3 up = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] );
  float c = cos( iPos.w ), s = sin( iPos.w );
  vec2 p = vec2( position.x * c - position.y * s, position.x * s + position.y * c ) * iLook.x;
  vec3 world = iPos.xyz + right * p.x + up * p.y;
  vec4 mv = viewMatrix * vec4( world, 1.0 );
  vDepth = - mv.z;
  vec4 mvPosition = mv;
  #include <fog_vertex>
  // Thin at the eye: the camera inside a cloud sees haze, not a card's edge.
  float nearFade = smoothstep( 0.3 * iLook.x, 1.2 * iLook.x, length( iPos.xyz - cameraPosition ) );
  vAlpha = iLook.y * nearFade;
  vShade = iLook.z;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = `
#include <fog_pars_fragment>
uniform sampler2D map;
uniform vec3 uLight;
uniform vec3 uFogColor;
uniform vec2 uFog;
varying vec2 vUv;
varying float vAlpha;
varying float vShade;
varying float vDepth;
void main() {
  float a = texture2D( map, vUv ).a * vAlpha;
  if ( a < 0.004 ) discard;
  vec3 col = uLight * vShade;
  gl_FragColor = vec4( col, a );
  #include <fog_fragment>
}`;

/**
 * The page's lingering smoke. `page`: `scene`, `camera`, `world` (its
 * `collider`), `wind()` (a Vector3, m/s, optional), read live.
 */
export function createBattleSmoke(page) {
  const max = SMOKE.max;
  const iPos = new Float32Array(max * 4), iLook = new Float32Array(max * 4);
  const puffs = [];   // { x, y, z, vx, vy, vz, rot, spin, s0, s1, life, age, alpha, shade }
  const sources = [];  // smoke grenades pouring: { x, y, z, left, carry, scale }
  let mesh = null;
  const _c = new THREE.Color();

  function build() {
    if (mesh) return;
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('uv', base.getAttribute('uv'));
    geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(iPos, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('iLook', new THREE.InstancedBufferAttribute(iLook, 4).setUsage(THREE.DynamicDrawUsage));
    geo.instanceCount = 0;
    const uniforms = {
      map: { value: puffTexture() }, uLight: { value: new THREE.Color(0.4, 0.39, 0.37) },
      uFogColor: { value: new THREE.Color(0.5, 0.5, 0.5) }, uFog: { value: new THREE.Vector2(0, 0) },
    };
    const mat = GPU ? createBattleSmokeMaterial(uniforms) : new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, uniforms: { ...uniforms, ...blastFogUniforms() }, fog: true,
    });
    mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'battle-smoke';
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
  }
  function attach() {
    if (!page.scene) return false;
    build();
    mesh.userData.lateFx = true;   // drawn after the occlusion (map.html `drawLateFx`)
    if (mesh.parent !== page.scene) page.scene.add(mesh);
    return true;
  }
  function near(x, y, z, range = SMOKE.range) {
    const c = page.camera?.position;
    return !c || (c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2 < range * range;
  }
  function add(p) {
    if (puffs.length >= max) puffs.splice(0, 1 + (puffs.length - max));
    puffs.push(p);
  }
  const rand = (a, b) => a + Math.random() * (b - a);

  /** A cloud of `spec` at `center`, `scale` its size, off a face of `normal`. */
  function cloud(center, spec, scale = 1, normal = null) {
    const x0 = center[0] ?? center.x, y0 = center[1] ?? center.y, z0 = center[2] ?? center.z;
    if (!near(x0, y0, z0, spec.range) || !attach()) return;
    const nx = normal?.[0] ?? 0, ny = normal?.[1] ?? 1, nz = normal?.[2] ?? 0;
    const n = Math.round(spec.puffs * Math.min(1.6, Math.max(0.6, scale)));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 2.2 * scale;
      const out = 0.4 + Math.random() * 1.2;
      add({
        x: x0 + Math.cos(a) * r + nx * out, y: y0 + Math.random() * 1.2 * scale + Math.max(0, ny) * 0.5, z: z0 + Math.sin(a) * r + nz * out,
        // Out from the blast at first, slowing (the drag below).
        vx: Math.cos(a) * rand(0.6, 2) + nx, vy: rand(0.2, 0.9), vz: Math.sin(a) * rand(0.6, 2) + nz,
        rot: Math.random() * 6.28, spin: rand(-0.08, 0.08),
        s0: spec.size[0] * scale * rand(0.7, 1.2), s1: spec.size[1] * scale * rand(0.7, 1.25),
        life: rand(spec.life[0], spec.life[1]), age: 0,
        alpha: spec.opacity * rand(0.7, 1.1), shade: (spec.shade ?? 1) * rand(0.7, 1.05), drag: 0.6,
      });
    }
  }

  return {
    /** Local mod: the smoke mesh built now, for the warm-up to compile. */
    prewarm() { return attach() ? [mesh] : []; },
    /** A blast of `radius` m at `center`, off `normal`. Local mod
     *  (blast-fx.js): `shade` darkens it, a tier's dust grey for the white. */
    blast(center, radius = 6, normal = null, shade = null) {
      cloud(center, shade != null ? { ...SMOKE.blast, shade } : SMOKE.blast, Math.min(1.6, Math.max(0.6, radius / 6)), normal);
    },
    /** A hull blowing up (`shade` as `blast`'s). */
    hull(center, shade = null) { cloud(center, shade != null ? { ...SMOKE.hull, shade } : SMOKE.hull, 1); },
    /** Dust off a breaking wall, `scale` its size. */
    dust(center, scale = 1) { cloud(center, SMOKE.dust, scale, [0, 0, 0]); },
    /** Local mod (backblast.js): a launcher's jet out of the tube's rear
     *  `at` along the unit `dir`, `scale` its size. */
    jet(at, dir, scale = 1) {
      if (!at || !dir || !near(at[0], at[1], at[2]) || !attach()) return;
      const sp = SMOKE.backJet;
      const n = Math.round(sp.puffs * Math.min(1.6, Math.max(0.5, scale)));
      for (let i = 0; i < n; i++) {
        const v = rand(sp.speed[0], sp.speed[1]) * scale;
        const jx = dir[0] + (Math.random() - 0.5) * 2 * sp.spread, jy = dir[1] + (Math.random() - 0.5) * 2 * sp.spread;
        const jz = dir[2] + (Math.random() - 0.5) * 2 * sp.spread;
        const out = Math.random() * 0.4;
        add({
          x: at[0] + dir[0] * out, y: at[1] + dir[1] * out, z: at[2] + dir[2] * out,
          vx: jx * v, vy: jy * v + rand(0, 0.4), vz: jz * v,
          rot: Math.random() * 6.28, spin: rand(-0.5, 0.5),
          s0: sp.size[0] * scale, s1: sp.size[1] * scale * rand(0.7, 1.2),
          life: rand(sp.life[0], sp.life[1]), age: 0,
          // A hard drag: a jet that leaves at 20 m/s stands still in metres.
          alpha: sp.opacity * rand(0.7, 1.1), shade: sp.shade * rand(0.8, 1.05), drag: 3.2,
        });
      }
    },
    /** Local mod (backblast.js): dust thrown off the ground at `at`, blown
     *  along the unit `dir` and out to the sides, `scale` its size. */
    kick(at, dir, scale = 1) {
      if (!at || !(scale > 0.05) || !near(at[0], at[1], at[2]) || !attach()) return;
      const sp = SMOKE.backDust;
      const n = Math.round(sp.puffs * Math.min(1.6, Math.max(0.4, scale)));
      for (let i = 0; i < n; i++) {
        const side = (Math.random() - 0.5) * 1.6;
        const hx = (dir?.[0] ?? 0) - (dir?.[2] ?? 0) * side, hz = (dir?.[2] ?? 0) + (dir?.[0] ?? 0) * side;
        const v = rand(sp.speed[0], sp.speed[1]) * scale;
        add({
          x: at[0] + (Math.random() - 0.5) * 0.8, y: at[1] + Math.random() * 0.3, z: at[2] + (Math.random() - 0.5) * 0.8,
          vx: hx * v, vy: rand(0.3, 1.4), vz: hz * v,
          rot: Math.random() * 6.28, spin: rand(-0.3, 0.3),
          s0: sp.size[0] * scale, s1: sp.size[1] * scale * rand(0.7, 1.25),
          life: rand(sp.life[0], sp.life[1]), age: 0,
          alpha: sp.opacity * rand(0.7, 1.1), shade: sp.shade * rand(0.85, 1.05), drag: 1.8,
        });
      }
    },
    /** A flak burst in the sky (no ground under it, so no face to leave). */
    flak(center) { cloud(center, SMOKE.flak, 1.3, [0, 0, 0]); },
    /**
     * A hot barrel's smoke at `at` [x, y, z], out along `dir`: `heat` 0..1,
     * `overheated` its lockout, for `dt` s (the emission is a rate).
     */
    /** One machine-gun round's smoke at the muzzle `at`, out along `dir`. */
    shot(at, dir) {
      if (!at || !near(at[0], at[1], at[2]) || !attach()) return;
      const sp = SMOKE.shot;
      const out = 0.1 + Math.random() * 0.25;
      add({
        x: at[0] + (dir?.[0] ?? 0) * out, y: at[1] + (dir?.[1] ?? 0) * out, z: at[2] + (dir?.[2] ?? 0) * out,
        vx: (dir?.[0] ?? 0) * 0.6 + (Math.random() - 0.5) * 0.2, vy: rand(0.15, 0.4),
        vz: (dir?.[2] ?? 0) * 0.6 + (Math.random() - 0.5) * 0.2,
        rot: Math.random() * 6.28, spin: rand(-0.8, 0.8),
        s0: sp.size[0], s1: sp.size[1], life: rand(sp.life[0], sp.life[1]), age: 0,
        alpha: sp.opacity, shade: 1.05, drag: 1.2,
      });
    },
    /**
     * Local mod: a rate emitter of `spec` (`SMOKE.wheel`, `SMOKE.exhaust`) at
     * `at` [x, y, z]: `rate` puffs a second for `dt` s, each leaving with
     * `vel` [x, y, z] m/s, `scale` its size and `fade` its opacity.
     */
    trail(at, spec, rate, dt, vel = null, scale = 1, fade = 1) {
      if (!at || !(rate > 0) || !near(at[0], at[1], at[2], 200) || !attach()) return;
      let n = rate * dt;
      while (n > 0) {
        if (n < 1 && Math.random() > n) break;
        n -= 1;
        add({
          x: at[0] + (Math.random() - 0.5) * 0.3, y: at[1] + Math.random() * 0.15, z: at[2] + (Math.random() - 0.5) * 0.3,
          vx: (vel?.[0] ?? 0) + (Math.random() - 0.5) * 0.5, vy: (vel?.[1] ?? 0) + rand(0.1, 0.5),
          vz: (vel?.[2] ?? 0) + (Math.random() - 0.5) * 0.5,
          rot: Math.random() * 6.28, spin: rand(-0.5, 0.5),
          s0: spec.size[0] * scale, s1: spec.size[1] * scale * rand(0.8, 1.2),
          life: rand(spec.life[0], spec.life[1]), age: 0,
          alpha: spec.opacity * fade * rand(0.7, 1.1), shade: (spec.shade ?? 1) * rand(0.85, 1.1), drag: 1.6,
        });
      }
    },
    /** Local mod: an engine's starting cough at `at`, blown along `dir`. */
    startup(at, dir = null) {
      if (!at || !near(at[0], at[1], at[2], 250) || !attach()) return;
      const sp = SMOKE.startup;
      for (let i = 0; i < sp.puffs; i++) {
        const k = rand(0.5, 2.5);
        add({
          x: at[0] + (Math.random() - 0.5) * 0.6, y: at[1] + (Math.random() - 0.5) * 0.4, z: at[2] + (Math.random() - 0.5) * 0.6,
          vx: (dir?.[0] ?? 0) * k + (Math.random() - 0.5) * 0.8, vy: (dir?.[1] ?? 0) * k + rand(0.2, 0.9),
          vz: (dir?.[2] ?? 0) * k + (Math.random() - 0.5) * 0.8,
          rot: Math.random() * 6.28, spin: rand(-0.4, 0.4),
          s0: sp.size[0] * rand(0.7, 1.2), s1: sp.size[1] * rand(0.7, 1.3),
          // A few at first, more a moment later: the engine catching.
          life: rand(sp.life[0], sp.life[1]), age: -Math.random() * 0.6,
          alpha: sp.opacity * rand(0.7, 1.1), shade: sp.shade * rand(0.8, 1.2), drag: 0.9,
        });
      }
    },
    barrel(at, dir, heat, overheated, dt) {
      if (!at || !near(at[0], at[1], at[2]) || !attach()) return;
      const rate = overheated ? 16 : Math.max(0, (heat - 0.5) / 0.5) * 9;
      let n = rate * dt;
      while (n > 0) {
        if (n < 1 && Math.random() > n) break;
        n -= 1;
        const sp = SMOKE.barrel;
        add({
          x: at[0] + (dir?.[0] ?? 0) * Math.random() * 0.4, y: at[1] + (dir?.[1] ?? 0) * Math.random() * 0.4,
          z: at[2] + (dir?.[2] ?? 0) * Math.random() * 0.4,
          vx: (Math.random() - 0.5) * 0.15, vy: rand(0.35, 0.8), vz: (Math.random() - 0.5) * 0.15,
          rot: Math.random() * 6.28, spin: rand(-0.6, 0.6),
          s0: sp.size[0], s1: sp.size[1] * (overheated ? 1.5 : 1),
          life: rand(sp.life[0], sp.life[1]), age: 0,
          alpha: sp.opacity * (overheated ? 1.4 : 0.6 + heat * 0.5), shade: overheated ? 0.75 : 1.0, drag: 0.2,
        });
      }
    },
    /**
     * Local mod: a smoke grenade's screen at `center`, poured for `seconds`;
     * `radius` (m, its `smokeScreen`) scales it, 7 m being the spec's own.
     */
    screen(center, radius = 7, seconds = 40) {
      if (!center || !attach()) return null;
      // The source is returned: a grenade still falling moves it (x, y, z).
      const src = { x: center[0], y: center[1], z: center[2], left: seconds, carry: 0,
                    scale: Math.max(0.5, Math.min(2, radius / 7)) };
      sources.push(src);
      return src;
    },
    tick(dt) {
      // The smoke grenades pour first (their puffs join this frame's).
      if (sources.length && dt > 0) {
        const spec = SMOKE.screen;
        for (let i = sources.length - 1; i >= 0; i--) {
          const src = sources[i];
          src.left -= dt;
          if (src.left <= 0) { sources.splice(i, 1); continue; }
          src.carry += spec.rate * dt;
          while (src.carry >= 1) {
            src.carry -= 1;
            const a = Math.random() * Math.PI * 2, sp = spec.spread * src.scale * rand(0.3, 1);
            add({
              x: src.x + rand(-0.2, 0.2), y: src.y + 0.15, z: src.z + rand(-0.2, 0.2),
              vx: Math.cos(a) * sp, vy: rand(0.15, 0.5), vz: Math.sin(a) * sp,
              rot: Math.random() * 6.28, spin: rand(-0.06, 0.06),
              s0: spec.size[0] * src.scale * rand(0.8, 1.1), s1: spec.size[1] * src.scale * rand(0.8, 1.2),
              life: rand(spec.life[0], spec.life[1]), age: 0,
              alpha: spec.opacity * rand(0.8, 1), shade: spec.shade * rand(0.92, 1.05), drag: 0.45,
            });
          }
        }
      }
      if (!mesh || dt <= 0) return;
      const wind = page.wind?.() ?? null;
      const wx = wind?.x ?? 0.4, wz = wind?.z ?? 0.2;
      let n = 0;
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.age += dt;
        if (p.age < 0) continue;
        const t = p.age / p.life;
        if (t >= 1) { puffs.splice(i, 1); continue; }
        // The blast's push fading, then the wind's drift and a slow rise.
        const k = Math.exp(-p.drag * dt);
        p.vx = p.vx * k + wx * 0.35 * (1 - k);
        p.vz = p.vz * k + wz * 0.35 * (1 - k);
        p.vy = p.vy * k + SMOKE.rise * (1 - k);
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.rot += p.spin * dt;
        // In fast, a long hold, a slow thinning out.
        const env = Math.min(1, t * 12) * (t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45);
        const size = p.s0 + (p.s1 - p.s0) * (1 - (1 - t) * (1 - t));
        iPos[n * 4] = p.x; iPos[n * 4 + 1] = p.y; iPos[n * 4 + 2] = p.z; iPos[n * 4 + 3] = p.rot;
        iLook[n * 4] = size; iLook[n * 4 + 1] = p.alpha * env; iLook[n * 4 + 2] = p.shade; iLook[n * 4 + 3] = 0;
        n++;
      }
      const geo = mesh.geometry;
      geo.instanceCount = n;
      geo.attributes.iPos.needsUpdate = true;
      geo.attributes.iLook.needsUpdate = true;
      // The level's fog and light, read live.
      const fog = page.scene?.fog;
      const u = mesh.material.uniforms;
      if (fog?.isFog) { u.uFogColor.value.copy(fog.color); u.uFog.value.set(fog.near, fog.far); }
      else u.uFog.value.set(0, 0);
      if (fog?.color) {
        // The smoke takes the haze's tone, darker: smoke, not steam. Under
        // the lighting test's tuned light (gfx-lab.js), lit as the ground is:
        // the fog's colour is the level's, so a moonlit cloud stayed day-tan.
        _c.copy(fog.color).multiplyScalar(0.62);
        _c.r *= LIGHT_RATIO.r; _c.g *= LIGHT_RATIO.g; _c.b *= LIGHT_RATIO.b;
        u.uLight.value.lerp(_c, 0.02);
      }
    },
    get count() { return puffs.length; },
  };
}
