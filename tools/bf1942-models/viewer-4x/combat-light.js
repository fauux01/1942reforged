// Local mod: the light of gunfire and blasts on everything around them
// (features/combat-light).
//
// The level is lit by its lightmaps and the page's fixed-function combine
// (level-shading.js): no three.js light reaches a `MeshBasicMaterial`, and
// a muzzle flash or a shell burst lit nothing but its own sprite. Here a
// short-lived point light is a few numbers in one shared array, and every
// fogged material (the level, the soldiers, the hulls) adds it in its fog
// chunk, before the fog: the lit colour times `1 + light`, the light falling
// off over its radius and turned by a normal the fragment builds from its
// own position's derivatives. Muzzle flashes, cannon and blasts, the
// brightest `FLASH.slots` at a time, nearest the camera first.
//
// No shadows: a point light's shadow is a six-face depth render of the whole
// scene per light per frame, which a fight's worth of flashes cannot pay.

import * as THREE from './vendor/three.module.js';
import { chainOnShot } from './fire-state.js';

export const FLASH = {
  slots: 8,
  /** Each kind: radius (m), peak strength, colour (linear), seconds. */
  kinds: {
    // Local mod: stronger and wider than first set (1.6 over 7 m, 1.8 over
    // 8 m), at the owner's request for stronger muzzle flashes.
    rifle: { radius: 10, power: 2.8, color: [1.0, 0.72, 0.38], life: 0.06 },
    mg: { radius: 11, power: 3.0, color: [1.0, 0.7, 0.36], life: 0.05 },
    cannon: { radius: 26, power: 4.5, color: [1.0, 0.68, 0.34], life: 0.16 },
    blast: { radius: 22, power: 5.5, color: [1.0, 0.55, 0.22], life: 0.45 },
    big: { radius: 36, power: 7, color: [1.0, 0.52, 0.2], life: 0.6 },
    // Local mod (features/blast-effects): a burning wreck's or ground fire's
    // flicker, re-lit a few times a second by blast-fx.js while it burns.
    // Low: it must not outbid the muzzle flashes for the slots.
    fire: { radius: 13, power: 1.5, color: [1.0, 0.48, 0.16], life: 0.32 },
    // Local mod (features/m2-flamethrower): the M2's stream, re-lit on every
    // gel round (ten a second), so it reads as one warm, flickering light.
    flame: { radius: 15, power: 2.1, color: [1.0, 0.56, 0.22], life: 0.18 },
  },
  /** Farther than this from the camera a flash is not lit (m). */
  range: 260,
  /** Local mod (OPTIONS > ACCESSIBILITY > Fewer flashes): every flash's
   *  power times this (1 as the game is, `DIM_FLASHES` dimmed). */
  dim: 1,
  /** Local mod (OPTIONS > VIDEO > Dynamic light, video-apply.js): off, no
   *  flash lights anything, which is the original game's look. Live. */
  on: true,
};
export const DIM_FLASHES = 0.3;

/** Shared with every program: `[x, y, z, radius]` and `[r, g, b, power]`
 *  per slot (power 0: off). Typed arrays pass to every material by
 *  reference (three clones plain arrays, not these). */
const POS = new Float32Array(FLASH.slots * 4);
const COL = new Float32Array(FLASH.slots * 4);
/** `x`: how many slots are lit. A plain object: shared, not cloned. */
const INFO = { x: 0, y: 0, z: 0, w: 0 };

/** Local mod: the flash at the eye this frame (the player's own shot, within
 *  `OWN_FLASH.near` m of the camera): its power and colour, for the
 *  first-person pass's own light (arms-rig.js `vmFlash`), which no fogged
 *  material's term reaches. */
export const OWN_FLASH = { power: 0, r: 1, g: 0.7, b: 0.36, near: 3 };

/** Local mod (gfx-lab.js): the live slots, read by the blasts' screen-space
 *  shadows (post-fx.js `afterWorld`). */
export function flashSlots() { return { pos: POS, col: COL, info: INFO }; }

/** Local mod (blast-volume.js, 2026-12-17): the flashes' light at a point, no
 *  facing (a cloud takes it from every side), into `out` (a Vector3). */
export function flashAt(x, y, z, out) {
  out.set(0, 0, 0);
  for (let i = 0; i < INFO.x; i++) {
    const dx = POS[i * 4] - x, dy = POS[i * 4 + 1] - y, dz = POS[i * 4 + 2] - z;
    const r = Math.max(POS[i * 4 + 3], 1e-3), d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d >= r) continue;
    const f = (1 - d / r) ** 2 * COL[i * 4 + 3];
    out.x += COL[i * 4] * f; out.y += COL[i * 4 + 1] * f; out.z += COL[i * 4 + 2] * f;
  }
  return out;
}

let installed = false;
/** Into the fog chunks, after post-fx.js `installHeightFog` (which replaces
 *  them whole) and before any program compiles. */
export function installCombatLight() {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = `${C.fog_pars_vertex}
#ifdef USE_FOG
  varying vec3 vFlashWorldPos;
#endif`;
  C.fog_vertex = `${C.fog_vertex}
#ifdef USE_FOG
  vFlashWorldPos = cameraPosition + transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
#endif`;
  C.fog_pars_fragment = `${C.fog_pars_fragment}
#ifdef USE_FOG
  varying vec3 vFlashWorldPos;
  uniform vec4 flashPos[ ${FLASH.slots} ];
  uniform vec4 flashCol[ ${FLASH.slots} ];
  uniform vec4 flashInfo;
  // Local mod (gfx-lab.js): how far the lighting test dimmed this pixel from
  // its daylight look (linear, per channel; 1 without it, set by its shading
  // ahead of this term). A flash is light added to the surface, so it adds
  // what it would in daylight: divided by this, a moonlit wall lights up
  // under a muzzle flash instead of staying a few per cent of nothing.
  vec3 gfxLightNow = vec3( 1.0 );
#endif`;
  // A sprite blended at src ONE (effects.js `BF_FOG_ONE`): an additive one's
  // light fades into the fog, a premultiplied one's fog is weighted by its
  // own alpha, so a clear texel stays clear.
  C.fog_fragment = C.fog_fragment.replace('gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );', `#if defined( BF_FOG_ONE ) && BF_FOG_ONE == 1
    gl_FragColor.rgb *= 1.0 - fogFactor;
  #elif defined( BF_FOG_ONE )
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor * gl_FragColor.a, fogFactor );
  #else
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
  #endif`);
  C.fog_fragment = `#ifdef USE_FOG
  int flashCount = int( flashInfo.x + 0.5 );
  if ( flashCount > 0 ) {
    vec3 fp = vFlashWorldPos;
    // The face's normal from the position's derivatives; a sprite (a point,
    // no face) turns to the eye.
    vec3 fc = cross( dFdx( fp ), dFdy( fp ) );
    float fl = length( fc );
    vec3 fn = fl > 1e-10 ? fc / fl : normalize( cameraPosition - fp );
    if ( dot( fn, cameraPosition - fp ) < 0.0 ) fn = - fn;
    vec3 flash = vec3( 0.0 );
    for ( int i = 0; i < ${FLASH.slots}; i ++ ) {
      if ( i >= flashCount ) break;
      vec3 d = flashPos[ i ].xyz - fp;
      float dist = length( d );
      float r = flashPos[ i ].w;
      if ( dist >= r ) continue;
      float fall = 1.0 - dist / r;
      fall *= fall;
      // Half wrapped: a face turned a little away still catches some.
      float ndl = clamp( dot( fn, d / max( dist, 1e-3 ) ) * 0.7 + 0.3, 0.0, 1.0 );
      flash += flashCol[ i ].rgb * ( flashCol[ i ].w * fall * ndl );
    }
    gl_FragColor.rgb *= 1.0 + flash / max( gfxLightNow, vec3( 0.03 ) );
  }
#endif
${C.fog_fragment}`;
  const add = u => {
    u.flashPos = { value: POS };
    u.flashCol = { value: COL };
    u.flashInfo = { value: INFO };
  };
  // The built-in materials, and any ShaderMaterial that merges the fog's own.
  add(THREE.UniformsLib.fog);
  for (const lib of Object.values(THREE.ShaderLib)) {
    if (lib?.uniforms && 'fogColor' in lib.uniforms) add(lib.uniforms);
  }
}

/** The flash a gun group's round makes, by its stats, or null (a throw). */
export function flashKindOf(stats) {
  if (!stats) return 'rifle';
  if (stats.throw?.fireDelay > 0 || stats.fireDelay > 0) return null;
  // A released round (a bomb off its rack: `velocity 0`, it leaves at the
  // plane's own speed, ledger BOMB-8) has no muzzle and no blast at the
  // release: no flash (the owner: "there's a light flash when I drop a bomb
  // from a plane, there's no reason for this to happen").
  if (stats.velocity === 0) return null;
  const p = stats.projectile ?? stats.round ?? null;
  // The M2: burning gel, no powder (features/m2-flamethrower).
  if (p?.flameGel) return 'flame';
  const kind = String(p?.kind ?? '').toLowerCase();
  if (/grenade|mine|charge/.test(kind)) return null;
  // A blade: the knife's stab is a FireArms like any gun, its round a
  // `bullet` (`KnifeProjectile`, 50 m/s, 0.07 s). No powder, no flash (the
  // owner: "using the knife emits light"). The Commandos' thrown knife and
  // the bayonets' stabs are the same.
  if (/knife|bayonet|stab|melee/i.test(String(p?.template ?? ''))) return null;
  if (kind && kind !== 'bullet') return 'cannon';
  return (stats.roundOfFire ?? 0) >= 8 ? 'mg' : 'rifle';
}

/**
 * The page's combat light. `page`: `camera`, `guns` (live). `flash(kind, at)`
 * from anywhere, `tick(dt)` a frame.
 */
export function createCombatLight(page) {
  const live = [];   // { x, y, z, k, age }
  const _v = new THREE.Vector3();
  let chained = null;

  function flash(kind, at, scale = 1) {
    const k = FLASH.kinds[kind];
    if (!k || !at || !FLASH.on) return;
    const x = at.x ?? at[0], y = at.y ?? at[1], z = at.z ?? at[2];
    const cam = page.camera?.position;
    if (cam && (cam.x - x) ** 2 + (cam.y - y) ** 2 + (cam.z - z) ** 2 > FLASH.range * FLASH.range) return;
    if (live.length > 48) live.shift();
    live.push({ x, y, z, k, age: 0, scale, jitter: 0.85 + Math.random() * 0.3 });
  }

  /** Every gun group's round (`guns.onShot`): its muzzle's flash. Chained on
   *  again whenever a later plain assignment has replaced the chain. */
  function chain() {
    const guns = page.guns;
    if (!guns || guns.onShot?.__combatLight) return;
    chainOnShot(guns, group => {
      const kind = flashKindOf(group?.stats);
      if (!kind) return;
      // The page's own answer where it has one (map.html `groupMuzzle`:
      // the human's gun is where he is drawn holding it), else the node.
      const at = page.muzzleOf?.(group)?.[0];
      if (at) { flash(kind, at); return; }
      const m = group.muzzles?.[0] ?? group.node;
      if (!m?.getWorldPosition) return;
      flash(kind, m.getWorldPosition(_v));
    });
    guns.onShot.__combatLight = true;
    chained = guns.onShot;
  }

  return {
    flash,
    /** A blast of `radius` m (the splash's) at `at`. */
    blast(at, radius = 6) { flash(radius >= 9 ? 'big' : 'blast', at, Math.min(1.6, Math.max(0.7, radius / 7))); },
    tick(dt) {
      chain();
      for (let i = live.length - 1; i >= 0; i--) {
        live[i].age += dt;
        if (live[i].age >= live[i].k.life) live.splice(i, 1);
      }
      // The strongest at the eye first: power over distance.
      const cam = page.camera?.position;
      const score = f => {
        const d = cam ? Math.hypot(cam.x - f.x, cam.y - f.y, cam.z - f.z) : 1;
        return f.k.power * f.scale / Math.max(4, d);
      };
      const order = live.length > FLASH.slots ? [...live].sort((a, b) => score(b) - score(a)) : live;
      let n = 0;
      OWN_FLASH.power = 0;
      for (const f of live) {
        if (!cam || (cam.x - f.x) ** 2 + (cam.y - f.y) ** 2 + (cam.z - f.z) ** 2 > OWN_FLASH.near ** 2) continue;
        const t = f.age / f.k.life;
        const p = f.k.power * f.scale * FLASH.dim * Math.exp(-4 * t) * (1 - t);
        if (p > OWN_FLASH.power) {
          OWN_FLASH.power = p;
          [OWN_FLASH.r, OWN_FLASH.g, OWN_FLASH.b] = f.k.color;
        }
      }
      for (const f of order) {
        if (n >= FLASH.slots) break;
        const t = f.age / f.k.life;
        // A hard flash, an exponential fall, a flicker.
        const env = Math.exp(-4 * t) * (1 - t) * f.jitter * (0.9 + Math.random() * 0.2);
        POS[n * 4] = f.x; POS[n * 4 + 1] = f.y; POS[n * 4 + 2] = f.z;
        POS[n * 4 + 3] = f.k.radius * f.scale;
        COL[n * 4] = f.k.color[0]; COL[n * 4 + 1] = f.k.color[1]; COL[n * 4 + 2] = f.k.color[2];
        COL[n * 4 + 3] = f.k.power * f.scale * FLASH.dim * env;
        n++;
      }
      INFO.x = n;
    },
    get count() { return INFO.x; },
    /** Flashes still burning, lit or waiting for a slot (debug). */
    get pending() { return live.length; },
    get chained() { return !!chained; },
  };
}
