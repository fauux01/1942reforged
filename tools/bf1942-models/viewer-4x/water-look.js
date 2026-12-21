// Local mod: a moving sea (features/water-look).
//
// The owner: "we gotta work on the water shader, it's really ugly atm, maybe we
// can add some waves and more moving texture". Retail's water is two grey
// layers multiplied and a faint specular on a flat plane. This replaces how it
// is drawn on every level; `?water=retail` puts the old one back.
//
//   - The mesh is a disc of rings around the camera, tight at the eye and wide
//     at the horizon, and the three longest waves move its vertices.
//   - The fragment shader sums all the waves' slopes, then three layers of a
//     tiling ripple texture drifting different ways, so nothing reads as a tile.
//   - Fresnel reflection of the sky, a sun glitter, whitecaps on the crests and
//     foam along the shore from the depth map.
//   - Each theatre has its own water colour and swell (`LOOKS`). The waves
//     flatten in the shallows and with distance. Hulls and swimmers still sit
//     on the flat water level, which the swell (under a metre) hides.

import * as THREE from './vendor/three.module.js';

export const WATER_LOOK = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('water') !== 'retail',
  rings: 120,
  segments: 180,
  /** Ring spacing grows by this share of the radius. */
  ringGrowth: 0.065,
  /** Ripple texture: size (texels) and how many sine waves it sums. */
  ripple: { size: 512, waves: 36, seed: 4711 },
};

/** sRGB bytes; `swell` scales the waves; `glitter` the sun; `foam` the shore. */
const LOOKS = {
  tropical: { deep: [6, 58, 104], mid: [12, 118, 150], shallow: [84, 205, 190], swell: 1.0, glitter: 1.0, foam: 1.0 },
  cold: { deep: [24, 52, 66], mid: [42, 84, 90], shallow: [104, 136, 122], swell: 1.2, glitter: 0.7, foam: 1.0 },
  desert: { deep: [12, 70, 112], mid: [24, 118, 140], shallow: [108, 190, 176], swell: 0.75, glitter: 1.0, foam: 0.8 },
  river: { deep: [28, 42, 42], mid: [44, 60, 54], shallow: [84, 92, 74], swell: 0.22, glitter: 0.55, foam: 0.25 },
};

const TROPICAL = /wake|midway|coral|guadal|iwo|philippines|truk|pacific|gavutu/i;
const COLD = /omaha|market|bocage|britain|bulge|normandy|caen|dieppe|narvik|telemark/i;
const DESERT = /alamein|tobruk|gazala|battleaxe|aberdeen|kasserine|sicily|anzio|salerno/i;

/** The water a level gets from its name. */
export function waterLookFor(levelName = '') {
  const n = String(levelName);
  if (TROPICAL.test(n)) return LOOKS.tropical;
  if (COLD.test(n)) return LOOKS.cold;
  if (DESERT.test(n)) return LOOKS.desert;
  return LOOKS.river;
}

export const WATER_STABLE = typeof location === 'undefined' || new URLSearchParams(location.search).get('waterstable') !== '0';
export const linear = rgb => new THREE.Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);

let rippleData = null;

/** A tiling ripple field: x and z slope in R and G, height in B. Integer wave
 *  numbers, so it repeats without a seam. Made once a page. */
export function rippleTexture() {
  const { size, waves, seed: start } = WATER_LOOK.ripple;
  if (!rippleData) {
    let seed = start;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const list = [];
    for (let i = 0; i < waves; i++) {
      const band = 2 + Math.floor(Math.pow(rnd(), 1.6) * 44);
      const a = rnd() * Math.PI * 2;
      const kx = Math.round(Math.cos(a) * band), ky = Math.round(Math.sin(a) * band);
      if (!kx && !ky) continue;
      const k = Math.hypot(kx, ky);
      list.push({ kx, ky, amp: 1 / Math.pow(k, 1.1), phase: rnd() * Math.PI * 2 });
    }
    const dx = new Float32Array(size * size), dy = new Float32Array(size * size), h = new Float32Array(size * size);
    const step = Math.PI * 2 / size;
    for (const w of list) {
      for (let y = 0, o = 0; y < size; y++) {
        for (let x = 0; x < size; x++, o++) {
          const p = (w.kx * x + w.ky * y) * step + w.phase;
          const c = Math.cos(p) * w.amp;
          dx[o] += c * w.kx; dy[o] += c * w.ky; h[o] += Math.sin(p) * w.amp;
        }
      }
    }
    let max = 0, hMax = 0;
    for (let o = 0; o < dx.length; o++) { max = Math.max(max, Math.abs(dx[o]), Math.abs(dy[o])); hMax = Math.max(hMax, Math.abs(h[o])); }
    // Tileable foam cells in the spare alpha channel. The gap between
    // the two closest seeds is smallest along the strands between bubbles.
    const cells = 18;
    const seeds = Float32Array.from({ length: cells * cells * 2 }, rnd);
    rippleData = new Uint8Array(size * size * 4);
    for (let o = 0; o < dx.length; o++) {
      rippleData[o * 4] = 127.5 + dx[o] / max * 127.5;
      rippleData[o * 4 + 1] = 127.5 + dy[o] / max * 127.5;
      rippleData[o * 4 + 2] = 127.5 + h[o] / hMax * 127.5;
      const x = (o % size) * cells / size, y = Math.floor(o / size) * cells / size;
      let first = Infinity, second = Infinity;
      for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++) {
        for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++) {
          const k = 2 * (((j + cells) % cells) * cells + (i + cells) % cells);
          const d = (x - i - seeds[k]) ** 2 + (y - j - seeds[k + 1]) ** 2;
          if (d < first) { second = first; first = d; }
          else if (d < second) second = d;
        }
      }
      rippleData[o * 4 + 3] = 255 * Math.max(0, 1 - 3 * (Math.sqrt(second) - Math.sqrt(first)));
    }
  }
  const tex = new THREE.DataTexture(rippleData, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// Distance to dry ground in metres, capped beyond the surf zone. Two
// chamfer sweeps at load time let waves travel across even a flat reef.
export const SURF_RANGE = 32;
export function fillShoreDistance(u, field, sea) {
  if (!u?.tShore || !field || !Number.isFinite(sea)) return;
  const tex = u.tShore.value;
  const { data, width: n } = tex.image;
  const step = u.uWorldSize.value / n;
  const side = Math.round(step * 255 / SURF_RANGE), diagonal = Math.round(side * Math.SQRT2);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    data[y*n+x] = field.height((x+0.5)*step, -(y+0.5)*step) >= sea ? 0 : 255;
  }
  for (const dir of [1, -1]) {
    for (let i = dir > 0 ? 0 : data.length - 1; i >= 0 && i < data.length; i += dir) {
      if (!data[i]) continue;
      const x = i % n, row = i - dir*n;
      const prev = dir > 0 ? x > 0 : x < n-1;
      if (prev) data[i] = Math.min(data[i], data[i-dir] + side);
      if (row >= 0 && row < data.length) {
        data[i] = Math.min(data[i], data[row] + side,
          x ? data[row-1] + diagonal : 255, x < n-1 ? data[row+1] + diagonal : 255);
      }
    }
  }
  tex.needsUpdate = true;
}

/** The disc of rings the water is drawn on, centred on the origin (the vertex
 *  shader carries it with the camera) and reaching `radius`. */
export function waterDisc(radius, y) {
  const { rings, segments, ringGrowth } = WATER_LOOK;
  const radii = [0];
  let r = 0.6;
  while (radii.length < rings && r < radius) { radii.push(r); r += Math.max(0.6, r * ringGrowth); }
  radii.push(radius);
  const pos = [];
  const idx = [];
  pos.push(0, y, 0);
  for (let i = 1; i < radii.length; i++) {
    for (let s = 0; s < segments; s++) {
      const a = s / segments * Math.PI * 2;
      pos.push(Math.cos(a) * radii[i], y, Math.sin(a) * radii[i]);
    }
  }
  for (let s = 0; s < segments; s++) idx.push(0, 1 + (s + 1) % segments, 1 + s);
  for (let i = 1; i < radii.length - 1; i++) {
    const a = 1 + (i - 1) * segments, b = 1 + i * segments;
    for (let s = 0; s < segments; s++) {
      const n = (s + 1) % segments;
      idx.push(a + s, a + n, b + s, a + n, b + n, b + s);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius * 2);
  return geo;
}

// Direction off the wind (radians), wavelength (m), height (m at swell 1).
export const WAVES = [
  [0.0, 46, 0.34], [0.55, 29, 0.22], [-0.7, 18, 0.13],
  [1.25, 11, 0.055], [-1.5, 7, 0.032], [0.25, 4.3, 0.018], [-0.3, 2.9, 0.012], [2.1, 1.9, 0.007],
];
const waveTable = WAVES.map(([a, l, h]) => {
  const k = Math.PI * 2 / l;
  return `vec4(${a.toFixed(3)}, ${k.toFixed(5)}, ${h.toFixed(4)}, ${Math.sqrt(9.81 * k).toFixed(5)})`;
}).join(', ');

/** Local mod (underwater.js): how far the moving sea's surface stands over
 *  its flat level at (x, z), as VERTEX lifts it there (its three longest
 *  waves; the lean of the crests left out). `u` the water's uniforms,
 *  `depth` the sea's depth there (m). 0 for the retail water, which does not
 *  move. A swimmer's eye rides 0.25 m over the flat level, and on a cold sea
 *  these waves reach 0.8 m: the eye goes under the drawn surface. */
export function waveLiftAt(u, x, z, depth) {
  if (!u?.uSwell || !u.uWind || !u.uTime) return 0;
  const smooth = (a, b, v) => { const s = Math.min(1, Math.max(0, (v - a) / (b - a))); return s * s * (3 - 2 * s); };
  const d = Number.isFinite(depth) ? depth : 100;
  const fade = WATER_STABLE ? smooth(1.5, 9.0, d) : smooth(0.4, 7.0, d);
  if (d < 0) return 0;
  const wx = u.uWind.value.x, wz = u.uWind.value.y, time = u.uTime.value, swell = u.uSwell.value;
  let y;
  if (u.tShore) {
    // Bilinear at texel centres, matching the water vertex shader.
    const { data, width: n } = u.tShore.value.image;
    const scale = n / u.uWorldSize.value;
    const a = x * scale - 0.5, b = -z * scale - 0.5;
    const i = Math.floor(a), j = Math.floor(b);
    const row = k => {
      const r = ((k % n + n) % n) * n, c = (i % n + n) % n;
      return data[r+c] * (1-a+i) + data[r+(c+1)%n] * (a-i);
    };
    const shore = (row(j)*(1-b+j) + row(j+1)*(b-j)) * SURF_RANGE / 255;
    const crest = 0.5 + 0.5 * Math.sin(shore*0.55 + time*1.45 + Math.sin(x*0.13 + z*0.097)*0.8);
    y = (0.36*crest**3 - 0.055) * (1-smooth(12, 25, shore)) * (1-smooth(3, 8, d)) * swell;
  } else {
    const crest = 0.5 + 0.5 * Math.sin(d*3.4 + time*1.5 + Math.sin(x*0.067 + z*0.043));
    y = (0.26*crest*crest - 0.055) * (1-smooth(1.5, 3.5, d)) * swell;
  }
  for (let i = 0; i < 3; i++) {
    const [a, l, h] = WAVES[i];
    const k = Math.PI * 2 / l;
    const c = Math.cos(a), s = Math.sin(a);
    const dx = wx * c - wz * s, dz = wx * s + wz * c;
    y += Math.sin((dx * x + dz * z) * k + Math.sqrt(9.81 * k) * time) * h * swell * fade;
  }
  return y;
}

const WAVE_COMMON = /* glsl */`
  const vec4 WAVES[${WAVES.length}] = vec4[${WAVES.length}]( ${waveTable} );
  uniform vec2 uWind;
  // A fixed phase travels toward decreasing depth as time advances.
  float breaker( vec2 p, float d, float time ) {
    return 0.5 + 0.5 * sin( d * 3.4 + time * 1.5 + sin( dot( p, vec2( 0.067, 0.043 ) ) ) );
  }
  // One wave's phase direction, turned off the wind.
  vec2 waveDir( float a ) {
    float c = cos( a ), s = sin( a );
    return vec2( uWind.x * c - uWind.y * s, uWind.x * s + uWind.y * c );
  }
`;

const VERTEX = /* glsl */`
  ${WAVE_COMMON}
  uniform float uTime, uWorldSize, uMaxDepth, uSwell;
  uniform sampler2D tDepth;
  // Local mod (the owner, 2026-11-24): an island level's sea past the map's
  // square is open sea (uIslandSea, level-sky.js setIslandSea), not the map's
  // own shallows again: the depth map repeats.
  uniform float uIslandSea;
  float seaDepthAt( vec2 uv ) {
    if ( uIslandSea > 0.5 && ( uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 ) ) return 1.0;
    return texture2D( tDepth, uv ).r;
  }
  varying vec3 vWorld;
  varying float vDepth;
  void main() {
    vec4 world = modelMatrix * vec4( position, 1.0 );
    world.xz += cameraPosition.xz;
    vec2 p = world.xz;
    float depth = uMaxDepth;
    #ifdef HAS_DEPTH
    depth = seaDepthAt( vec2( p.x, -p.y ) / uWorldSize ) * uMaxDepth;
    #endif
    vDepth = depth;
    float dist = length( world.xyz - cameraPosition );
    // The disc follows the camera, so its vertices slide over the sea: a
    // vertex's own depth and the wave height it rides change as it slides.
    // Where the rings are coarse (far out) or the sea meets the sand, that
    // slid the waterline up and down the beach every frame (the owner: the
    // shore foam and the shallows flicker when flying, never standing still).
    // So the waves lift only water a man could swim in, and only where the
    // rings are fine; past that the fragment's slopes carry the swell.
    #ifdef WATER_STABLE
    float fade = smoothstep( 1.5, 9.0, depth ) * ( 1.0 - smoothstep( 120.0, 380.0, dist ) );
    #else
    float fade = smoothstep( 0.4, 7.0, depth ) * ( 1.0 - smoothstep( 260.0, 700.0, dist ) );
    #endif
    vec3 move = vec3( 0.0 );
    for ( int i = 0; i < 3; i++ ) {
      vec4 w = WAVES[ i ];
      vec2 d = waveDir( w.x );
      float ph = dot( d, p ) * w.y + w.w * uTime;
      float a = w.z * uSwell * fade;
      // A crest sharper than a sine: the points lean in toward it.
      move.xz += d * cos( ph ) * a * 0.75;
      move.y += sin( ph ) * a;
    }
    // The camera-centred rings get too coarse to resolve beach waves at range.
    #ifdef HAS_DEPTH
    float crest = breaker( p, depth, uTime );
    move.y += (0.26 * crest * crest - 0.055) * uSwell * (1.0 - smoothstep(1.5, 3.5, depth))
      * (1.0 - smoothstep(24.0, 72.0, dist));
    #endif
    world.xyz += move;
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FRAGMENT = /* glsl */`
  ${WAVE_COMMON}
  uniform sampler2D tLayer1, tRipple, tDepth;
  // Local mod (the owner, 2026-11-24): an island level's sea past the map's
  // square is open sea (uIslandSea, level-sky.js setIslandSea), not the map's
  // own shallows again: the depth map repeats.
  uniform float uIslandSea;
  float seaDepthAt( vec2 uv ) {
    if ( uIslandSea > 0.5 && ( uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 ) ) return 1.0;
    return texture2D( tDepth, uv ).r;
  }
  uniform samplerCube tEnv;
  uniform float uTime, uSwell, uGlitter, uFoam, uShallowAlpha, uAlphaDepth, uColorDepth, uWorldSize, uMaxDepth;
  uniform vec3 uBodyDeep, uBodyMid, uBodyShallow, uLightDir, uSunColor;
  uniform vec3 fogColor;
  uniform float fogNear, fogFar;
  // Local mod (water-reflection.js): the world mirrored in the sea, and
  // where a world point lands in that view.
  uniform sampler2D tReflect;
  uniform mat4 uReflectVP;
  uniform float uReflectOn, uReflectStrength, uReflectDistort;
  varying vec3 vWorld;
  varying float vDepth;
  void main() {
    vec2 p = vWorld.xz;
    float dist = length( cameraPosition - vWorld );
    // The sea's depth at this pixel's own place, read here rather than
    // interpolated between the disc's sliding vertices: the shore's foam,
    // colour and see-through all hang off it, and a 19 m triangle's
    // interpolated depth shifted under them as the camera moved.
    #if defined( HAS_DEPTH ) && defined( WATER_STABLE )
    float depth = max( seaDepthAt( vec2( p.x, -p.y ) / uWorldSize ) * uMaxDepth, 0.0 );
    #else
    float depth = max( vDepth, 0.0 );
    #endif
    // The colour's depth, softened and wandering: the map's coarse patches
    // read as stair-steps along a reef if it is used as it stands.
    float depthSoft = depth;
    float shoreSide = 1.0;
    #ifdef HAS_DEPTH
    vec2 dUv = vec2( p.x, -p.y ) / uWorldSize;
    vec2 wander = ( texture2D( tRipple, p * 0.0043 ).rg - 0.5 ) * 110.0 / uWorldSize;
    float s0 = 0.0;
    const vec2 TAPS[ 8 ] = vec2[ 8 ]( vec2( 1.0, 0.0 ), vec2( 0.71, 0.71 ), vec2( 0.0, 1.0 ), vec2( -0.71, 0.71 ),
                                     vec2( -1.0, 0.0 ), vec2( -0.71, -0.71 ), vec2( 0.0, -1.0 ), vec2( 0.71, -0.71 ) );
    for ( int i = 0; i < 8; i++ ) {
      s0 += seaDepthAt( dUv + wander + TAPS[ i ] * 26.0 / uWorldSize )
          + seaDepthAt( dUv + wander + TAPS[ i ] * 58.0 / uWorldSize );
    }
    // Is there dry land near? A shore has some; a reef's crest out at sea
    // (Wake's rim rises to 2-3 m all round the shelf before it drops to 45)
    // has none, and read as a beach it drew a thin pale line and a string of
    // shore foam right round the island (the owner, flying). Unwandered, so
    // the answer does not slide along the crest.
    #ifdef WATER_STABLE
    float landNear = uMaxDepth;
    for ( int i = 0; i < 8; i++ ) {
      landNear = min( landNear, seaDepthAt( dUv + TAPS[ i ] * 30.0 / uWorldSize ) * uMaxDepth );
      landNear = min( landNear, seaDepthAt( dUv + TAPS[ i ] * 70.0 / uWorldSize ) * uMaxDepth );
    }
    shoreSide = 1.0 - smoothstep( 0.3, 1.5, min( landNear, depth ) );
    #endif
    depthSoft = mix( s0 / 16.0 * uMaxDepth, depth, ( 1.0 - smoothstep( 0.5, 5.0, depth ) ) * shoreSide );
    #endif
    float deepShare = smoothstep( 0.4, 7.0, depthSoft );

    // The waves' slope, and how near this point is to a crest.
    vec2 slope = vec2( 0.0 );
    float crest = 0.0;
    // A handful of pure sines beat into a regular lattice seen from the air:
    // each wave's phase wanders with a slow noise, and the long ones' slopes
    // fade with distance, where the ripples carry the look.
    float wobble = ( texture2D( tRipple, p * 0.00197 ).b - 0.5 ) * 26.0;
    float wobble2 = ( texture2D( tRipple, p.yx * 0.00353 + 0.37 ).b - 0.5 ) * 18.0;
    float far = mix( 1.0, 0.3, smoothstep( 110.0, 620.0, dist ) );
    for ( int i = 0; i < ${WAVES.length}; i++ ) {
      vec4 w = WAVES[ i ];
      vec2 d = waveDir( w.x );
      float ph = dot( d, p ) * w.y + w.w * uTime + ( mod( float( i ), 2.0 ) > 0.5 ? wobble2 : wobble ) * ( 1.0 + float( i ) * 0.37 );
      float a = w.z * uSwell * deepShare * far;
      slope += d * cos( ph ) * a * w.y;
      if ( i < 4 ) crest += sin( ph ) * a;
    }

    // The ripples: three scales drifting different ways, none on a whole
    // number of the others, so the tile never shows.
    vec2 w1 = uWind * uTime;
    vec2 wn = vec2( -uWind.y, uWind.x ) * uTime;
    // A slow warp and a turn between the layers, so none repeats as a tile.
    vec2 warp = ( texture2D( tRipple, p * 0.00271 + w1 * 0.0003 ).rg - 0.5 ) * 0.22;
    vec2 q = mat2( 0.8, -0.6, 0.6, 0.8 ) * p;
    vec3 r1 = texture2D( tRipple, p * 0.0173 + w1 * 0.0091 + warp ).rgb;
    vec3 r2 = texture2D( tRipple, q * 0.0617 + w1 * 0.0213 + wn * 0.0071 + warp * 1.4 ).rgb;
    vec3 r3 = texture2D( tRipple, p * 0.2113 - w1 * 0.0417 + wn * 0.0253 ).rgb;
    // The sea a pixel covers (m). Past a pixel's worth, a ripple layer's
    // detail is below what the screen can draw, and the hard edges cut from
    // it (the foam's, the glints') flicked on and off from one frame to the
    // next as the camera moved (the owner, flying over Wake's beaches): each
    // layer eases to its own average as its features fall under a pixel.
    #ifdef WATER_STABLE
    float footprint = length( fwidth( p ) );
    #else
    float footprint = 0.0;
    #endif
    float keep3 = 1.0 - smoothstep( 0.04, 0.22, footprint );
    float keep2 = 1.0 - smoothstep( 0.18, 0.9, footprint );
    float keep1 = 1.0 - smoothstep( 0.8, 3.5, footprint );
    r3 = mix( vec3( 0.5 ), r3, keep3 );
    r2 = mix( vec3( 0.5 ), r2, keep2 );
    r1 = mix( vec3( 0.5 ), r1, keep1 );
    // Slow patches of wind across the sea.
    float patch1 = texture2D( tRipple, p * 0.00131 + w1 * 0.0007 ).b;
    float gust = 0.55 + patch1 * 0.9;
    float near = 1.0 - smoothstep( 90.0, 700.0, dist );
    vec2 ripple = ( r1.rg - 0.5 ) * 0.5 * ( 0.4 + 0.6 * near ) + ( r2.rg - 0.5 ) * 0.46 * ( 0.35 + near * 0.65 )
                + ( r3.rg - 0.5 ) * 0.42 * near;
    // Calm in the shallows, rougher where the wind is on it.
    ripple *= ( 0.45 + 0.55 * deepShare ) * gust;

    // Past a few hundred metres the slopes would alias into a shimmer.
    float keep = mix( 1.0, 0.42, smoothstep( 180.0, 1400.0, dist ) );
    vec3 N = normalize( vec3( ( slope.x + ripple.x ) * keep, 1.0, ( slope.y + ripple.y ) * keep ) );
    vec3 V = normalize( cameraPosition - vWorld );
    float NdV = max( dot( N, V ), 0.0 );

    // The body of the water: sand-lit in the shallows, then down to the deep.
    float toMid = 1.0 - exp( - depthSoft / max( uColorDepth, 0.5 ) );
    float toDeep = 1.0 - exp( - depthSoft / max( uColorDepth * 3.0, 2.0 ) );
    vec3 body = mix( mix( uBodyShallow, uBodyMid, toMid ), uBodyDeep, toDeep );
    // The retail layer as a faint mottle, and the light through a wave's face.
    float mottle = texture2D( tLayer1, p * 0.031 + w1 * 0.003 ).g / 0.3;
    body *= 0.84 + 0.16 * mottle;
    body *= 0.86 + 0.28 * patch1;
    body += uBodyMid * clamp( crest * 0.9 + ripple.x * 0.8, 0.0, 0.5 ) * deepShare;

    // The sky in it, at the real angle: strong at a low look, little from above.
    vec3 R = reflect( -V, N );
    R.y = abs( R.y ) + 0.02;
    vec3 sky = fogColor;
    #ifdef HAS_ENV
    sky = mix( fogColor, textureLod( tEnv, normalize( R ), 5.0 ).rgb * 1.15, 0.55 + 0.45 * smoothstep( 0.0, 0.5, R.y ) );
    #endif
    // Local mod (water-reflection.js): the world itself in the sea where the
    // mirrored view holds it (ships, islands, planes, the sky's clouds), bent
    // by the waves' slope, faded at that view's edges, over the sky cube.
    if ( uReflectOn > 0.5 ) {
      vec4 rc = uReflectVP * vec4( vWorld, 1.0 );
      if ( rc.w > 0.0 ) {
        vec2 ruv = rc.xy / rc.w * 0.5 + 0.5;
        ruv += vec2( N.x, N.z ) * uReflectDistort * ( 0.35 + 0.65 * near );
        float edge = smoothstep( 0.0, 0.05, ruv.x ) * smoothstep( 1.0, 0.95, ruv.x )
                   * smoothstep( 0.0, 0.05, ruv.y ) * smoothstep( 1.0, 0.95, ruv.y );
        vec3 refl = texture2D( tReflect, clamp( ruv, 0.002, 0.998 ) ).rgb;
        if ( !any( isnan( refl ) ) ) sky = mix( sky, min( refl, vec3( 4.0 ) ), uReflectStrength * edge );
      }
    }
    float fresnel = 0.02 + 0.8 * pow( 1.0 - NdV, 5.0 );
    vec3 col = mix( body, sky, clamp( fresnel, 0.0, 1.0 ) );

    // The sun: a hard glitter on the ripples and a wider sheen under it.
    vec3 L = normalize( uLightDir );
    vec3 H = normalize( L + V );
    float NdH = max( dot( N, H ), 0.0 );
    // A glint a pixel cannot hold is spread over the pixel: wider and dimmer.
    float sharp = mix( 1100.0, 160.0, smoothstep( 0.05, 1.5, footprint ) );
    float spark = min( pow( NdH, sharp ) * 3.2 * ( sharp / 1100.0 ), 1.4 ) * ( 0.35 + r3.b * 1.3 ) + pow( NdH, 110.0 ) * 0.1;
    col += uSunColor * spark * uGlitter * smoothstep( 0.0, 0.08, L.y );

    // Whitecaps: only high on a crest and only where the wind is up.
    float capNoise = r2.b * 0.6 + r3.b * 0.4;
    float cap = smoothstep( 0.66, 0.82, crest / max( uSwell, 0.05 ) + ( capNoise - 0.5 ) * 0.5 + ( gust - 1.0 ) * 0.2 )
      * smoothstep( 0.5, 0.62, capNoise ) * deepShare * near * uFoam * 0.7;

    // Shore foam: bands coming in on the beach, broken up by the noise.
    float bands = breaker( p, depth, uTime );
    float detail = (1.0 - smoothstep(0.24, 1.15, footprint)) * (1.0 - smoothstep(75.0, 270.0, dist));
    float edge = 1.0 - smoothstep( 0.1, 1.9, depth + ( r2.b - 0.5 ) * 1.1 );
    // The foam's cut, softened by how fast its noise changes across a pixel.
    float foamN = r3.b * 0.5 + r2.b * 0.5 + edge * 0.28;
    #ifdef WATER_STABLE
    float foamAa = fwidth( foamN );
    #else
    float foamAa = 0.0;
    #endif
    float broken = smoothstep( 0.49 - foamAa, 0.85 + foamAa, foamN );
    float front = smoothstep(0.62, 0.96, bands + (r1.b - 0.5) * 0.32);
    float shore = shoreSide * mix(0.19 * (1.0 - smoothstep(0.0, 2.6, depth)),
      edge * (0.16 + 0.84 * front) * broken, detail);
    #ifndef HAS_DEPTH
    shore = 0.0;
    #endif
    float foam = clamp( max( cap, shore * uFoam ), 0.0, 1.0 );
    col = mix( col, vec3( 0.86, 0.9, 0.9 ), foam );

    // Opaque by about 3 m, on the softened depth: seen deeper, the dark seabed
    // and the blocky edge of the shallows came through as a brown stepped band.
    float alpha = mix( uShallowAlpha, 0.985, smoothstep( 0.0, min( uAlphaDepth * 1.1, 3.4 ), depthSoft ) );
    alpha = max( alpha, max( foam, clamp( fresnel, 0.0, 0.9 ) ) );

    #ifdef HAS_DEPTH
    // Soften the water/terrain intersection when a pixel spans the swash.
    alpha *= mix(0.36 + 0.64 * smoothstep(0.0, 0.8, depth), 1.0, detail);
    #endif
    float fogF = clamp( ( dist - fogNear ) / max( fogFar - fogNear, 0.001 ), 0.0, 1.0 );
    // One bad pixel at the far edge is a large black or white dot once the
    // bloom has spread it (the owner's horizon flashes).
    if ( any( isnan( col ) ) || any( isinf( col ) ) ) col = fogColor;
    if ( isnan( alpha ) ) alpha = 1.0;
    col = min( col, vec3( 4.0 ) );
    col = mix( col, fogColor, fogF );
    gl_FragColor = vec4( col, clamp( alpha, 0.0, 1.0 ) );
    #include <colorspace_fragment>
  }
`;

/**
 * The material, on the uniforms the level already filled (`level-sky.js`
 * `setupWater`), which it adds to.
 * @param {object} u  those uniforms
 * @param {object} w  the level's `water` block
 * @param {string} levelName
 * @param {THREE.Color} sunColor
 * @param {{ depth: boolean, env: boolean }} has
 * @param {THREE.Texture[]} assets  textures the level disposes
 */
export function createWaterLook(u, w, levelName, sunColor, has, assets) {
  const look = waterLookFor(levelName);
  const ripple = rippleTexture();
  assets.push(ripple);
  const wind = w.scrollDirNormal || [0.7, 0.7];
  const len = Math.hypot(wind[0], wind[1]) || 1;
  Object.assign(u, {
    tRipple: { value: ripple },
    uWind: { value: new THREE.Vector2(wind[0] / len, wind[1] / len) },
    uSwell: { value: look.swell },
    uGlitter: { value: look.glitter },
    uFoam: { value: look.foam },
    uBodyDeep: { value: linear(look.deep) },
    uBodyMid: { value: linear(look.mid) },
    uBodyShallow: { value: linear(look.shallow) },
    uSunColor: { value: sunColor },
    // Local mod (water-reflection.js), filled each frame it is drawn.
    tReflect: { value: null },
    uReflectVP: { value: new THREE.Matrix4() },
    uReflectOn: { value: 0 },
    uReflectStrength: { value: 1 },
    uReflectDistort: { value: 0.045 },
  });
  return new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    defines: { ...(has.depth ? { HAS_DEPTH: '' } : {}), ...(has.env ? { HAS_ENV: '' } : {}),
      // Local mod (2026-11-10): the shore steady under a moving camera
      // (per-pixel depth, waves kept to fine rings and deep water, the
      // ripples, foam and glints eased off under a pixel). `?waterstable=0`
      // draws it as before.
      ...(WATER_STABLE ? { WATER_STABLE: '' } : {}) },
  });
}
