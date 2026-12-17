// Local mod (features/blast-effects): the fireball as a volume, for blasts
// near the camera.
//
// The owner, 2026-12-04: "The volumetric solutions would be only for closer to
// the camera right? We might wanna mix? use some 2D sprite emitters like
// you've made a bit further away? and furthest away have just 2D sprite
// animations?"
//
// So: a blast within `BLAST_FX.volume.range` of the camera, while one of the
// few slots is free, draws its fireball here instead of as the flipbook card
// (blast-fx.js); every other blast keeps the card. The choice is made once,
// when it goes off, so nothing changes form while you watch it.
//
// Each is a sphere raymarched in its fragment shader: a ball of noise that
// grows, rises and billows, hot in its core early and cooling to soot, lit by
// the level's light on its top. Every slot is a separate mesh with its own
// age and seed uniforms and they share one 64^3 noise texture, so any number
// of them can run at different ages without per-blast textures (a VDB
// sequence would need a texture per blast). The march stops below the
// ground under the blast; there is no depth texture to fade it softly against
// walls, so a wall in front cuts it by its bounding sphere's depth test.
//
// `?blastvol=0` turns it off; every blast is then a card.

import * as THREE from './vendor/three.module.js';
import { GPU } from './gpu-renderer.js';
import { createVolumeNode } from './blast-volume-tsl.js';
import { flashAt } from './combat-light.js';
import { blastFogUniforms, blastDepthUniforms, BLAST_FOG_DEFINES, BLAST_FOG_VERTEX, BLAST_FOG_FRAGMENT, BLAST_DEPTH_FRAGMENT } from './blast-fog.js';

const VERT = /* glsl */`
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vec4 w = modelMatrix * vec4( position, 1.0 );
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  // The fog is reckoned at the ball's centre (the mesh's origin).
  vec4 mvPosition = viewMatrix * vec4( modelMatrix[ 3 ].xyz, 1.0 );
  ${BLAST_FOG_VERTEX}
}`;

const FRAG = /* glsl */`
precision highp sampler3D;
uniform sampler3D uNoise;
uniform vec3 uCenter;
uniform float uRadius;
uniform float uT;          // 0..1 of its life
uniform float uAge;        // seconds
uniform float uSeed;
uniform float uGround;
uniform float uHeat;       // the tier's heat (a fuel ball burns longer)
uniform vec4 uBound;       // the drawn sphere: centre, radius
uniform vec3 uLight;
uniform float uGlow;
varying vec3 vWorld;
${BLAST_FOG_FRAGMENT}
${BLAST_DEPTH_FRAGMENT}

vec3 fireRamp( float h ) {
  h = clamp( h, 0.0, 1.0 );
  vec3 c = vec3( smoothstep( 0.05, 0.4, h ), smoothstep( 0.3, 0.75, h ), smoothstep( 0.7, 1.0, h ) );
  return c * ( 0.2 + 2.4 * h * h );
}

// Two octaves: a third, finer than the ball's billows, turned into a
// sparkle once the heat's contrast stretched it (seen on Berlin, 2026-12-04).
float fbm( vec3 p ) {
  float s = texture( uNoise, p ).r * 0.5;
  s += texture( uNoise, p * 2.03 + vec3( 0.31, 0.17, 0.43 ) ).r * 0.25;
  return s / 0.75;
}

void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize( vWorld - ro );
  vec3 oc = ro - uBound.xyz;
  float b = dot( oc, rd );
  float h = b * b - ( dot( oc, oc ) - uBound.w * uBound.w );
  if ( h < 0.0 ) discard;
  h = sqrt( h );
  // Stopped at the world: a ball rolling into a wall or a hull is cut by it.
  float t0 = max( - b - h, 0.0 ), t1 = min( - b + h, sceneRayLimit( rd ) );
  if ( t1 <= t0 ) discard;

  const int N = 32;
  float dt = ( t1 - t0 ) / float( N );
  // Interleaved gradient noise: the steps start at a different place per
  // pixel, so the slices dissolve into grain instead of rings.
  float jit = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
  float grow = 1.0 - pow( 1.0 - uT, 3.0 );
  float r = uRadius * ( 0.38 + 0.5 * grow );
  vec3 c = uCenter + vec3( 0.0, uRadius * 0.28 * uT, 0.0 );
  float fade = 1.0 - smoothstep( 0.72, 1.0, uT );
  float cool = pow( 1.0 - uT, 1.0 + 1.2 / uHeat );
  // Through its whole width a fresh ball is opaque.
  float k = 7.0 / uRadius;
  vec3 col = vec3( 0.0 );
  float T = 1.0;
  for ( int i = 0; i < N; i ++ ) {
    vec3 p = ro + rd * ( t0 + ( float( i ) + jit ) * dt );
    if ( p.y < uGround ) continue;
    vec3 q = ( p - c ) / r;
    // Flatter underneath, a cauliflower crown on top.
    vec3 qs = vec3( q.x, q.y < 0.0 ? q.y * 1.35 : q.y * 0.92, q.z );
    float l = length( qs );
    if ( l > 1.6 ) continue;
    // Billowing: the noise drifts up through the ball and turns over. The
    // noise is filtered white noise, which sits close to 0.5: stretched.
    vec3 np = q * 0.075 + vec3( uSeed, uSeed * 1.7 - uAge * 0.02, uSeed * 0.6 );
    float n = clamp( ( fbm( np ) - 0.5 ) * 2.8, - 1.0, 1.0 );
    float shape = 1.0 - l + n * 0.8;
    // Thinned to nothing before the drawn sphere, or its edge shows as a circle.
    float edge = 1.0 - smoothstep( 0.7, 0.97, length( p - uBound.xyz ) / uBound.w );
    // A soft rim: a hard one turned the noise cells into flakes and a late,
    // smoky ball into a disc (Berlin, 2026-12-04).
    float d = smoothstep( - 0.05, 0.35, shape ) * fade * edge;
    if ( d < 0.002 ) continue;
    float heat = clamp( shape * 1.3 + n * 0.45, 0.0, 1.0 ) * cool * 0.95;
    // The ramp's cool end is a pure red; as the ball cools it went red
    // all over (Berlin, 2026-12-04). Its embers fade under the smoke instead.
    vec3 e = fireRamp( heat ) * ( 1.0 + 2.5 * heat * heat * heat ) * uGlow * 1.15 * smoothstep( 0.12, 0.45, heat );
    // Dark smoke (as the sheet's, not darker), lit on its top and on the billows that stand out.
    float lit = clamp( 0.25 + q.y * 0.5 + n * 0.6, 0.0, 1.0 );
    vec3 sm = uLight * ( 0.05 + 0.4 * lit ) * ( 1.0 - smoothstep( 0.2, 0.5, heat ) );
    float a = 1.0 - exp( - k * d * dt );
    col += T * a * ( sm + e );
    T *= 1.0 - a;
    if ( T < 0.02 ) break;
  }
  float alpha = 1.0 - T;
  if ( alpha < 0.003 ) discard;
  gl_FragColor = blastFog( vec4( col, alpha ) );
}`;

let sharedNoise = null;
/** The 64^3 noise both volumes march through (blast-flame.js too), made once. */
export function blastNoise() { return (sharedNoise ??= noiseTexture()); }

let sharedNoiseHD = null;
/** Local mod (blast-noise.js, 2026-12-17): the WebGPU fireball's 96^3 billow
 *  and detail noise (R, G), made in a worker; mid-grey until it arrives. */
export function blastNoiseHD() {
  if (sharedNoiseHD) return sharedNoiseHD;
  const size = 96;
  const data = new Uint8Array(size * size * size * 2).fill(128);
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  try {
    const worker = new Worker(new URL('./blast-noise-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = e => { tex.image.data = e.data; tex.needsUpdate = true; worker.terminate(); };
    worker.onerror = err => { console.warn('blast noise worker:', err.message); worker.terminate(); };
    worker.postMessage({ size });
  } catch (err) { console.warn('blast noise worker:', err); }
  return (sharedNoiseHD = tex);
}

function noiseTexture(size = 64) {
  // White noise, filtered trilinearly and wrapped: value noise that tiles.
  const data = new Uint8Array(size * size * size);
  let s = 1234567;
  for (let i = 0; i < data.length; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    data[i] = s >>> 24;
  }
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RedFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

/**
 * The volume slots. `shared`: blast-fx.js's uniform objects for the light
 * and glow (`uLight`, `uGlow`), shared by reference so they follow the level
 * as the cards do. The fog is the game's own (blast-fog.js).
 */
export function createBlastVolume(page, shared, config) {
  let noise = null;
  const slots = [];
  let warm = null;
  const geo = new THREE.IcosahedronGeometry(1, 2);

  function make() {
    noise ??= blastNoise();
    const uniforms = {
      uNoise: { value: noise }, uNoiseHD: { value: GPU ? blastNoiseHD() : null }, uFlash: { value: new THREE.Vector3() }, uCenter: { value: new THREE.Vector3() }, uRadius: { value: 1 },
      uT: { value: 0 }, uAge: { value: 0 }, uSeed: { value: 0 }, uGround: { value: -1e9 }, uHeat: { value: 1 }, uBound: { value: new THREE.Vector4() },
      uLight: shared.uLight, uGlow: shared.uGlow, ...blastFogUniforms(), ...blastDepthUniforms(),
    };
    // Two materials, made now: from outside its near side, depth-tested (a
    // wall in front hides it); from inside its far side, untested (the near
    // side is behind the eye). Swapping the material, not its `side`, keeps
    // the second program from compiling the first time the camera walks in.
    const mat = (inside) => GPU ? createVolumeNode(uniforms, inside) : new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false,
      defines: { ...BLAST_FOG_DEFINES }, fog: true,
      side: inside ? THREE.BackSide : THREE.FrontSide, depthTest: !inside,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const front = mat(false), back = mat(true);
    const mesh = new THREE.Mesh(geo, front);
    mesh.name = 'blast-volume';
    mesh.frustumCulled = true;
    mesh.renderOrder = 6;
    mesh.userData.lateFx = true;
    mesh.visible = false;
    const slot = { mesh, uniforms, front, back, born: 0, life: 0, busy: false, cover: 0 };
    slots.push(slot);
    return slot;
  }

  /** The share of the screen a sphere of `r` m at `d` m covers, about. */
  function cover(r, d) {
    const cam = page.camera;
    if (!cam?.isPerspectiveCamera) return 0;
    const half = Math.tan(cam.fov * Math.PI / 360) * Math.max(d, r);
    return Math.min(1, Math.PI * (r / half) ** 2 / (4 * cam.aspect));
  }

  function free(now) {
    for (const s of slots) if (!s.busy || now - s.born >= s.life) return s;
    return slots.length < config.max ? make() : null;
  }

  return {
    /**
     * Whether a ball of `radius` m at `dist` m may be a volume now. Its cost
     * is the screen it covers (a 30 m bomb filling the view nearly doubled
     * the frame's GPU time), so a ball is a volume only while it covers
     * between `minCover` and `maxCover` of the screen, and all of them
     * together no more than `totalCover`; bigger or nearer ones stay cards.
     */
    wants(radius, dist, now) {
      if (!config.on || dist > config.range || !free(now)) return false;
      const c = cover(radius * 1.6, dist);
      if (c < config.minCover || c > config.maxCover) return false;
      let used = 0;
      for (const s of slots) if (s.busy && now - s.born < s.life) used += s.cover;
      return used + c <= config.totalCover;
    },
    /** Start one. `at`: the ball's centre; `radius` (m); `life` (s). */
    spawn(at, radius, life, ground, heat, now) {
      const s = free(now);
      if (!s || !page.scene) return false;
      if (s.mesh.parent !== page.scene) page.scene.add(s.mesh);
      s.busy = true; s.born = now; s.life = life;
      const cam = page.camera?.position;
      s.cover = cam ? cover(radius * 1.6, Math.hypot(cam.x - at[0], cam.y - at[1], cam.z - at[2])) : 0;
      const u = s.uniforms;
      u.uCenter.value.set(at[0], at[1], at[2]);
      u.uRadius.value = radius;
      u.uSeed.value = Math.random() * 10;
      u.uGround.value = ground;
      u.uHeat.value = heat;
      s.mesh.position.copy(u.uCenter.value);
      // The ball rises by 0.28 of its radius over its life: room for that.
      s.mesh.scale.setScalar(radius * 1.6);
      s.mesh.position.y += radius * 0.1;
      s.mesh.updateMatrixWorld(true);
      u.uBound.value.set(s.mesh.position.x, s.mesh.position.y, s.mesh.position.z, s.mesh.scale.x);
      s.mesh.visible = true;
      return true;
    },
    tick(now) {
      const cam = page.camera?.position;
      for (const s of slots) {
        if (!s.busy) continue;
        const age = now - s.born;
        if (age >= s.life || age < 0) { s.busy = false; s.mesh.visible = false; continue; }
        s.uniforms.uT.value = age / s.life;
        s.uniforms.uAge.value = age;
        // The flashes round it light its smoke (its own blast's among them).
        const c = s.uniforms.uCenter.value;
        flashAt(c.x, c.y, c.z, s.uniforms.uFlash.value);
        const inside = cam && cam.distanceTo(s.mesh.position) < s.mesh.scale.x * 1.05;
        s.mesh.material = inside ? s.back : s.front;
      }
    },
    /** Stand-ins to compile at the warm-up (the slots are hidden until
     *  used, and the compile walks only what is visible), both materials;
     *  the noise is uploaded now rather than at the first blast. */
    prewarm() {
      const s = slots[0] ?? make();
      warm ??= [s.front, s.back].map(m => new THREE.Mesh(geo, m));
      if (noise) page.renderer?.initTexture?.(noise);
      return warm;
    },
    clear() { for (const s of slots) { s.busy = false; s.mesh.visible = false; } },
    stats() { return { volumes: slots.filter(s => s.busy).length, volumeSlots: slots.length }; },
  };
}
