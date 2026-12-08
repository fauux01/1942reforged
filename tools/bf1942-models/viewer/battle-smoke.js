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

import * as THREE from 'three';

export const SMOKE = {
  max: 700,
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
  // Thin at the eye: the camera inside a cloud sees haze, not a card's edge.
  float nearFade = smoothstep( 0.3 * iLook.x, 1.2 * iLook.x, length( iPos.xyz - cameraPosition ) );
  vAlpha = iLook.y * nearFade;
  vShade = iLook.z;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = `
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
  float f = uFog.y > uFog.x ? smoothstep( uFog.x, uFog.y, vDepth ) : 0.0;
  col = mix( col, uFogColor, f );
  gl_FragColor = vec4( col, a * ( 1.0 - 0.6 * f ) );
}`;

/**
 * The page's lingering smoke. `page`: `scene`, `camera`, `world` (its
 * `collider`), `wind()` (a Vector3, m/s, optional), read live.
 */
export function createBattleSmoke(page) {
  const max = SMOKE.max;
  const iPos = new Float32Array(max * 4), iLook = new Float32Array(max * 4);
  const puffs = [];   // { x, y, z, vx, vy, vz, rot, spin, s0, s1, life, age, alpha, shade }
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
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      uniforms: {
        map: { value: puffTexture() }, uLight: { value: new THREE.Color(0.4, 0.39, 0.37) },
        uFogColor: { value: new THREE.Color(0.5, 0.5, 0.5) }, uFog: { value: new THREE.Vector2(0, 0) },
      },
    });
    mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'battle-smoke';
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
  }
  function attach() {
    if (!page.scene) return false;
    build();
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
    /** A blast of `radius` m at `center`, off `normal`. */
    blast(center, radius = 6, normal = null) { cloud(center, SMOKE.blast, Math.min(1.6, Math.max(0.6, radius / 6)), normal); },
    /** A hull blowing up. */
    hull(center) { cloud(center, SMOKE.hull, 1); },
    /** Dust off a breaking wall, `scale` its size. */
    dust(center, scale = 1) { cloud(center, SMOKE.dust, scale, [0, 0, 0]); },
    /** A flak burst in the sky (no ground under it, so no face to leave). */
    flak(center) { cloud(center, SMOKE.flak, 1.3, [0, 0, 0]); },
    /**
     * A hot barrel's smoke at `at` [x, y, z], out along `dir`: `heat` 0..1,
     * `overheated` its lockout, for `dt` s (the emission is a rate).
     */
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
    tick(dt) {
      if (!mesh || dt <= 0) return;
      const wind = page.wind?.() ?? null;
      const wx = wind?.x ?? 0.4, wz = wind?.z ?? 0.2;
      let n = 0;
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.age += dt;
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
        // The smoke takes the haze's tone, darker: smoke, not steam.
        _c.copy(fog.color).multiplyScalar(0.62);
        u.uLight.value.lerp(_c, 0.02);
      }
    },
    get count() { return puffs.length; },
  };
}
