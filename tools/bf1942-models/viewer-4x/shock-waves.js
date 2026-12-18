// Local mod: a shock wave off a big blast (the owner, 2026-11-13: "add shock
// waves on the ground and air with big explosions, not grenades, but maybe
// shells from tanks and airplane bombs? Artillery from ships and ground").
//
// Retail draws none: Secret Weapons' `BombSmall_Expl` has a `ShockW` sprite of
// its own, and that plays as authored. This is two shapes, both quick:
//
// - in the air, a sphere that races out to `airReach` splash radii in
//   `airTime` s, drawn only at its rim (a Fresnel edge), pale and thin: the
//   front seen against what is behind it;
// - on the ground, a low skirt of dust that rolls out to `groundReach` splash
//   radii, thick at its foot and gone at its top, broken up by noise and
//   tinted by the level's haze, when the blast is within `groundGap` m of the
//   ground.
//
// What counts as big: a splash of at least `minRadius` m whose effect is not a
// hand or rifle grenade's (the grenades' 6 m splash would pass the radius).

import * as THREE from './vendor/three.module.js';
import { GPU } from './gpu-renderer.js';
import { createAirWaveMaterial, createSkirtMaterial } from './shock-waves-tsl.js';

export const SHOCK_WAVES = {
  on: true,
  minRadius: 3,
  /** Effects that never make one: grenades of every kind, gas. */
  skip: /gran|gren|gas/i,
  // The front outruns the smoke by far: the owner's photos of real blasts (2026-12-18) put its arc at two or three
  // times the dust's width while the fireball is still rising. The dust is thick, tall and slow when the blast is on
  // the ground, and thins to nothing at `groundGap` m up (`dust`, 0..1).
  airReach: 7, airTime: 0.6, airOpacity: 1,
  groundReach: 3.6, groundTime: 1.8, groundOpacity: 0.9, groundHeight: 1,
  groundGap: 8,
  /** Nothing farther from the camera than this is started (m). */
  range: 400,
  max: 8,
  /** Its clock against real time (a test freezes it at 0). */
  timeScale: 1,
};

const AIR_VERT = `
varying vec3 vN;
varying vec3 vView;
void main() {
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vN = normalize( normalMatrix * normal );
  vView = normalize( -mv.xyz );
  gl_Position = projectionMatrix * mv;
}`;
const AIR_FRAG = `
uniform float uAlpha;
uniform vec3 uColor;
varying vec3 vN;
varying vec3 vView;
void main() {
  float rim = 1.0 - abs( dot( normalize( vN ), normalize( vView ) ) );
  float a = pow( rim, 10.0 ) * uAlpha;
  if ( a < 0.003 ) discard;
  gl_FragColor = vec4( uColor, a );
}`;

const SKIRT_VERT = `
varying vec2 vUv;
varying float vDepth;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const SKIRT_FRAG = `
uniform float uAlpha;
uniform float uSeed;
uniform vec3 uColor;
uniform vec3 uFogColor;
uniform vec2 uFog;
varying vec2 vUv;
varying float vDepth;
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
float noise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ),
              mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y );
}
void main() {
  // vUv.x runs round the skirt, vUv.y from its foot to its top.
  float n = noise( vec2( vUv.x * 48.0 + uSeed, vUv.y * 3.0 ) ) * 0.6
          + noise( vec2( vUv.x * 130.0 - uSeed, vUv.y * 6.0 ) ) * 0.4;
  float top = 0.15 + 0.85 * n * n;
  float a = smoothstep( top, 0.0, vUv.y ) * ( 0.45 + 0.55 * n ) * uAlpha;
  if ( a < 0.003 ) discard;
  float f = uFog.y > uFog.x ? smoothstep( uFog.x, uFog.y, vDepth ) : 0.0;
  gl_FragColor = vec4( mix( uColor, uFogColor, f ), a * ( 1.0 - 0.7 * f ) );
}`;

export function createShockWaves(page) {
  const live = [];
  const freeAir = [];     // materials of finished waves, for the next (see `drop`)
  const freeSkirt = [];
  const freeSkirtGeo = [];  // each live skirt drapes its own copy over the ground
  let airGeo = null, skirtGeo = null;
  const _c = new THREE.Color();

  function geometry() {
    if (airGeo) return;
    // Fine enough that its outermost faces stand nearly edge-on: the rim is a hairline (`pow(rim, 10)`).
    airGeo = new THREE.SphereGeometry(1, 96, 48);
    // An open cylinder of radius 1 and height 1, its foot at y = 0.
    skirtGeo = new THREE.CylinderGeometry(1, 1.04, 1, 64, 1, true);
    skirtGeo.translate(0, 0.5, 0);
  }

  function hazeColor(out, scale) {
    const fog = page.scene?.fog;
    if (fog?.color) out.copy(fog.color).multiplyScalar(scale);
    else out.setRGB(0.6, 0.55, 0.48).multiplyScalar(scale);
    return out;
  }

  function spawn(at, radius) {
    const scene = page.scene;
    if (!scene) return;
    geometry();
    while (live.length >= SHOCK_WAVES.max) drop(live.shift());
    const x = at[0] ?? at.x, y = at[1] ?? at.y, z = at[2] ?? at.z;
    const airU = { uAlpha: { value: 0 }, uColor: { value: new THREE.Color() } };
    const airMat = freeAir.pop() ?? (GPU ? createAirWaveMaterial(airU) : new THREE.ShaderMaterial({
      vertexShader: AIR_VERT, fragmentShader: AIR_FRAG, transparent: true, depthWrite: false, uniforms: airU,
    }));
    airMat.uniforms.uAlpha.value = 0;
    hazeColor(airMat.uniforms.uColor.value, 1.35);
    const air = new THREE.Mesh(airGeo, airMat);
    air.name = 'shock-wave:air';
    air.position.set(x, y, z);
    air.renderOrder = 3;
    scene.add(air);
    let skirt = null;
    const floor = page.world?.collider?.surfaceHeight?.(x, z);
    const sea = page.world?.collider?.waterLevel ?? -Infinity;
    if (floor != null && y - floor < SHOCK_WAVES.groundGap) {
      const fog = page.scene?.fog;
      const skirtU = {
        uAlpha: { value: 0 }, uSeed: { value: 0 }, uColor: { value: new THREE.Color() },
        uFogColor: { value: new THREE.Color() }, uFog: { value: new THREE.Vector2() },
      };
      const skirtMat = freeSkirt.pop() ?? (GPU ? createSkirtMaterial(skirtU) : new THREE.ShaderMaterial({
        vertexShader: SKIRT_VERT, fragmentShader: SKIRT_FRAG, transparent: true, depthWrite: false,
        side: THREE.DoubleSide, uniforms: skirtU,
      }));
      const u = skirtMat.uniforms;
      u.uAlpha.value = 0;
      u.uSeed.value = Math.random() * 100;
      // Dust over land, spray over the sea.
      if (floor > sea) hazeColor(u.uColor.value, 1.25).lerp(_c.setRGB(0.78, 0.68, 0.52), 0.4);
      else hazeColor(u.uColor.value, 1.3);
      if (fog?.color) u.uFogColor.value.copy(fog.color); else u.uFogColor.value.setRGB(0.5, 0.5, 0.5);
      u.uFog.value.set(fog?.near ?? 0, fog?.far ?? 0);
      skirt = new THREE.Mesh(freeSkirtGeo.pop() ?? skirtGeo.clone(), skirtMat);
      skirt.name = 'shock-wave:ground';
      // Local mod (2026-12-17): its vertices sit on the ground under them, in
      // world height (see `drape`), so it rolls over a hill, not out of it.
      skirt.position.set(x, 0, z);
      skirt.frustumCulled = false;
      skirt.userData.sea = sea;
      skirt.userData.foot = Math.max(floor, sea) - 0.15;
      skirt.renderOrder = 3;
      scene.add(skirt);
    }
    // 1 on the ground, 0.2 at `groundGap` m up.
    const dust = skirt ? 1 - 0.8 * Math.min(1, Math.max(0, y - Math.max(floor, sea)) / SHOCK_WAVES.groundGap) : 0;
    live.push({ air, skirt, radius, dust, age: 0 });
  }

  // The materials are kept for the next blast, never disposed: three drops a
  // shader program when its last material goes, so every blast compiled both
  // shaders again, a hitch each (local mod, features/bot-performance-plan,
  // round 7). At most `SHOCK_WAVES.max` of each are ever made.
  function drop(w) {
    if (w.air) { w.air.parent?.remove(w.air); freeAir.push(w.air.material); }
    if (w.skirt) { w.skirt.parent?.remove(w.skirt); freeSkirt.push(w.skirt.material); freeSkirtGeo.push(w.skirt.geometry); }
  }

  /** The skirt at radius `r`, `hgt` tall, each column's foot on the ground
   *  (or the sea) under it. Falls back to the blast's own foot off the map. */
  function drape(skirt, r, hgt) {
    const pos = skirt.geometry.attributes.position, base = skirtGeo.attributes.position;
    const col = page.world?.collider;
    const { x: cx, z: cz } = skirt.position, { sea, foot } = skirt.userData;
    for (let i = 0; i < pos.count; i++) {
      const bx = base.getX(i) * r, bz = base.getZ(i) * r;
      const g = col?.surfaceHeight?.(cx + bx, cz + bz);
      const h = Number.isFinite(g) ? Math.max(g, sea) - 0.15 : foot;
      pos.setXYZ(i, bx, h + base.getY(i) * hgt, bz);
    }
    pos.needsUpdate = true;
  }

  return {
    /** A blast of splash `radius` m at `at`, its bundle `effect`. */
    blast(at, radius, effect = '') {
      if (!SHOCK_WAVES.on || !at || !(radius >= SHOCK_WAVES.minRadius)) return;
      if (effect && SHOCK_WAVES.skip.test(effect)) return;
      const cam = page.camera?.position;
      const x = at[0] ?? at.x, y = at[1] ?? at.y, z = at[2] ?? at.z;
      if (cam && Math.hypot(cam.x - x, cam.y - y, cam.z - z) > SHOCK_WAVES.range) return;
      spawn(at, radius);
    },
    tick(dt) {
      dt *= SHOCK_WAVES.timeScale;
      for (let i = live.length - 1; i >= 0; i--) {
        const w = live[i];
        w.age += dt;
        const ta = w.age / SHOCK_WAVES.airTime;
        const tg = w.age / SHOCK_WAVES.groundTime;
        if (ta >= 1 && (!w.skirt || tg >= 1)) { drop(w); live.splice(i, 1); continue; }
        if (ta < 1) {
          const e = 1 - (1 - ta) ** 3;
          w.air.visible = true;
          w.air.scale.setScalar(Math.max(0.2, w.radius * SHOCK_WAVES.airReach * e));
          w.air.material.uniforms.uAlpha.value = SHOCK_WAVES.airOpacity * (1 - ta) * Math.min(1, ta * 8);
        } else w.air.visible = false;
        if (w.skirt && tg < 1) {
          const e = 1 - (1 - tg) ** 2.4;
          const r = Math.max(0.3, w.radius * SHOCK_WAVES.groundReach * e);
          // It flattens as it spreads.
          const hgt = w.radius * SHOCK_WAVES.groundHeight * w.dust * (1.2 - 0.6 * tg);
          drape(w.skirt, r, hgt);
          w.skirt.material.uniforms.uAlpha.value = SHOCK_WAVES.groundOpacity * w.dust * (1 - tg) ** 1.5 * Math.min(1, tg * 10);
        } else if (w.skirt) w.skirt.visible = false;
      }
    },
    get count() { return live.length; },
    /** The air fronts still racing out, for the bend of light (heat-warp-tsl.js): { x, y, z, radius, k }. */
    fronts(out = []) {
      out.length = 0;
      for (const w of live) {
        const ta = w.age / SHOCK_WAVES.airTime;
        if (ta >= 1 || !w.air) continue;
        out.push({ x: w.air.position.x, y: w.air.position.y, z: w.air.position.z, radius: w.air.scale.x, k: (1 - ta) * Math.min(1, ta * 8) });
      }
      return out;
    },
  };
}
