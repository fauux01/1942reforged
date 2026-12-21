// Local mod (INVENTION, features/terrain-mesh-detail): the ground smoothed and
// given a natural detail layer at runtime, only where the level's grass or
// scatter masks are painted, with distance LOD on the drawn patches.
//
// The heightmap image is untouched. At load, `detailHeightfield` makes a lattice
// at half the level's spacing (2 m on a 4 m level) from the collider's own:
//
//   fine = base + w * (smooth - base + detail)
//
//   base    the engine's own triangle surface (`Heightfield.engineSurface`'s
//           parity split) at the fine points, so where w = 0 the fine lattice,
//           split by the same parity, IS the old ground to the bit;
//   smooth  a Catmull-Rom cubic through the samples, clamped in each cell to its
//           corners' range (no bulge over a bridge cut; the first attempt's
//           Photoshop upscale rose 2 to 3.5 m there, terrain-hd.js);
//   detail  hash value noise by ground type (`CLASSES`), blended by the level's
//           material map and its rubble map;
//   w       0 off the painted masks, under every placed object's footprint and
//           under water, rising to 1 over `FADE_M` metres in from that edge
//           (a chamfer distance, so the edge itself is exactly 0: no step).
//
// The collider IS that lattice: soldiers, hulls, bots, grass and the shadows
// stand on what the nearest LOD draws. `rebuildDetailTiles` remakes each drawn
// patch at the fine spacing from the OLD drawn heights plus the same delta, so
// unpainted ground draws as it did even where the bake and the raw heightmap
// disagree (Wake's reef ridges). Each patch holds three LOD levels in one index
// buffer (2 m, 4 m, 8 m over the same vertices, the coarse ones subsampled, so
// they touch the collider at every vertex they keep), each with a skirt against
// cracks; `updateTerrainLod` picks one per patch by `drawRange`.
//
// Phase 2 hook: `TERRAIN_DETAIL.state.classes` is the blended ground-type
// weights per material cell (`CLASS_NAMES` order), and `state.weight` the
// fade, ready to become a texture for per-type bump detail.
//
// `?terraindetail=0` turns it off.

import * as THREE from './vendor/three.module.js';
import { Heightfield } from './heightfield.js';
import { LEVELS as GRASS_LEVELS } from './grass.js';

const PARAMS = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();

export const TERRAIN_DETAIL = {
  // Off for a replay and the sidecar: their positions were recorded on the
  // retail ground, which this changes.
  on: PARAMS.get('terraindetail') !== '0' && !PARAMS.has('replay') && !PARAMS.has('sidecar'),
  /** LOD switch distances (m): 2 m grid inside the first, 4 m inside the second, else 8 m. */
  lodDistances: [Number(PARAMS.get('terrainlod0')) || 320, Number(PARAMS.get('terrainlod1')) || 900],
  state: null,
};

/** Fade from a mask edge to full detail, in metres (after a one-sample margin at 0). */
const FADE_M = 8;
/** Kept flat round a placed object's footprint, metres. */
const KEEP_M = 2;
/** A mask counts as painted from this byte value. */
const PAINTED = 12;
/** Per-level detail gain. (Gavutu's 3 went on 2026-12-19: it is baked at 2 m with its own eroded ground,
 *  and the owner asked for the bumps off.) */
export const LEVEL_GAIN = {};
/** A level baked this fine or finer carries its own detail: none is added (Gavutu, 2 m). */
const BAKED_FINE_M = 2;
export const DESERT = new Set(['aberdeen', 'battleaxe', 'el_alamein', 'gazala', 'tobruk', 'raid_on_agheila']);
const SKIP_KINDS = new Set(['terrain', 'water', 'sky', 'flagCloth', 'flagClothAlt', 'controlPoints']);

export const CLASS_NAMES = ['fields', 'beach', 'dunes', 'rock', 'forest', 'rubble', 'none'];
const C = Object.fromEntries(CLASS_NAMES.map((n, i) => [n, i]));

/** A material label to its ground type (desert levels turn sand into dunes). */
export function classOfLabel(label, desert) {
  const l = String(label || '').toLowerCase();
  if (/road|water|reserved|paved|concrete|asphalt/.test(l)) return C.none;
  if (/sand/.test(l)) return desert ? C.dunes : C.beach;
  if (/rock|stone|cliff/.test(l)) return C.rock;
  if (/mud|dirt|gravel|forest|leaves|moss/.test(l)) return C.forest;
  if (/grass|frozen|snow|field|meadow/.test(l)) return C.fields;
  return C.fields;
}

// --- noise: deterministic, so every peer builds the same collider ---------

// Sparse features on a jittered grid: each cell of `cell` m holds one feature
// with probability `prob(x, z)`; `shape(d, k)` draws it at normalised distance d
// (1 = its radius), k a per-feature random in [0, 1).
function scatter(x, z, cell, seed, prob, radius, shape) {
  const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
  let h = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const gx = cx + i, gz = cz + j;
    const px = (gx + 0.5 + 0.4 * hash2(gx, gz, seed)) * cell, pz = (gz + 0.5 + 0.4 * hash2(gx, gz, seed + 1)) * cell;
    if (0.5 + 0.5 * hash2(gx, gz, seed + 2) >= prob(px, pz)) continue;
    const k = 0.5 + 0.5 * hash2(gx, gz, seed + 3);
    const r = radius(k), d = Math.hypot(x - px, z - pz) / r;
    if (d < 1.6) h += shape(d, k);
  }
  return h;
}
// a grassy or sandy hump: smooth, flat-ish top, no rim
const hump = d => d < 1 ? (1 - d * d) * (1 - d * d) : 0;
// a shallow old shell crater: a bowl with a low raised lip, softened by time
const crater = d => (d < 1 ? -(1 - d * d) * (1 - d * d) : 0) + 0.3 * Math.exp(-(((d - 1.05) / 0.22) ** 2));
function hash2(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h & 0xffffff) / 0x7fffff - 1; // [-1, 1]
}
function vnoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uz;
}
function fbm(x, z, oct, seed) {
  let s = 0, amp = 0.5, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) { s += amp * vnoise(x * f, z * f, seed + o * 17); norm += amp; amp *= 0.5; f *= 2.03; }
  return s / norm;
}
function ridged(x, z, oct, seed) {
  let s = 0, amp = 0.5, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) { s += amp * (1 - Math.abs(vnoise(x * f, z * f, seed + o * 31))); norm += amp; amp *= 0.5; f *= 2.1; }
  return s / norm * 2 - 1;
}

/** Each ground type's detail height (m) at world (x, z). Wavelengths above
 *  ~6 m only: the mesh is a 2 m grid. Finer grain is phase 2's bump layer. */
const DETAIL = [
  // fields: low lumps that break the 4 m facets
  (x, z) => 0.22 * fbm(x / 14, z / 14, 3, 11),
  // beach: faint wind swells on the sand (ripples proper are phase 2)
  (x, z) => 0.06 * Math.sin((x * 0.83 + z * 0.56) / 7 * 6.283 + 2.5 * vnoise(x / 30, z / 30, 23)) + 0.08 * fbm(x / 12, z / 12, 2, 29),
  // sand on a desert level: the level's own dunes stay; on top, low wind swells
  // that come and go in patches, scattered sand hummocks (sand caught round
  // scrub) and the odd old shell crater
  (x, z) => {
    // swells only in some stretches of the plain, crests bending and fading
    const patch = fbm(x / 210, z / 210, 3, 43);
    const calm = Math.min(1, Math.max(0, (patch + 0.25) / 0.4));
    const p = (x * 0.91 + z * 0.42) / (22 + 8 * fbm(x / 300, z / 300, 1, 47)) + 1.6 * fbm(x / 90, z / 90, 3, 41);
    const d = p - Math.floor(p);
    const prof = d < 0.75 ? d / 0.75 : (1 - d) / 0.25;
    const swell = 0.15 * calm * calm * (prof * prof * (3 - 2 * prof) - 0.5) * (0.6 + 0.4 * vnoise(x / 40, z / 40, 49));
    // hummocks gather in loose clusters, stretched downwind
    const ux = x * 0.91 + z * 0.42, uz = -x * 0.42 + z * 0.91;
    const humps = scatter(ux / 1.5, uz, 11, 101, (px, pz) => Math.max(0, fbm(px / 70, pz / 70, 2, 107) + 0.65),
      k => 4 + 4 * k, (dd, k) => (0.3 + 0.35 * k) * hump(dd));
    const holes = scatter(x, z, 45, 131, () => 0.35, k => 4 + 4 * k, (dd, k) => (0.45 + 0.3 * k) * crater(dd));
    return swell + humps + holes + 0.05 * fbm(x / 8, z / 8, 2, 53);
  },
  // rock: ridged, broken
  (x, z) => 0.35 * ridged(x / 9, z / 9, 3, 61),
  // forest floor: small hummocks
  (x, z) => 0.18 * fbm(x / 6, z / 6, 2, 71),
  // rubble: lumps and holes
  (x, z) => 0.25 * fbm(x / 5, z / 5, 2, 83) + 0.12 * Math.max(0, vnoise(x / 10, z / 10, 89)),
  () => 0,
];

// --- masks ------------------------------------------------------------------

async function readImage(url) {
  try {
    const blob = await fetch(url).then(r => r.ok ? r.blob() : null);
    if (!blob) return null;
    const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const cv = document.createElement('canvas');
    cv.width = bmp.width; cv.height = bmp.height;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    return { data: ctx.getImageData(0, 0, bmp.width, bmp.height).data, w: bmp.width, h: bmp.height };
  } catch { return null; }
}

/** The level's grass, scatter and rubble masks (`grass.js` LEVELS), or null. */
export async function loadDetailMasks(dir, mapsBase, bust = '') {
  const spec = GRASS_LEVELS[dir];
  if (!TERRAIN_DETAIL.on || !spec) return null;
  const at = p => p ? readImage(`${mapsBase}/${dir}/${p}${bust}`) : null;
  const [grass, scatter, rubble] = await Promise.all([at(spec.density), at(spec.scatter), at(spec.rubbleMap)]);
  if (!grass && !scatter && !rubble) return null;
  return { dir, grass, scatter, rubble };
}

// --- the lattice ------------------------------------------------------------

/** The engine's split of a cell (heightfield.js `engineSurface`, without the
 *  engine scale): (fi, fj) the cell's unwrapped index, (fx, fz) in it. */
function triHeight(h00, h10, h01, h11, fi, fj, fx, fz) {
  if (((fi + fj) & 1) === 0) {
    return fz >= fx ? h01 + (h11 - h01) * fx + (h00 - h01) * (1 - fz)
                    : h10 + (h00 - h10) * (1 - fx) + (h11 - h10) * fz;
  }
  return 1 - fx < fz ? h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz)
                     : h00 + (h10 - h00) * fx + (h01 - h00) * fz;
}

/**
 * The detailed lattice for `hf` (the collider's own, from the heightmap), or
 * null when the level has no masks. `opts`: `masks` (loadDetailMasks),
 * `materials` ({ ids, dim, spacing }), `labels` (id -> name), `worldSize`,
 * `waterLevel`, `root` (the placed objects and the spawners, for their footprints).
 */
export function detailHeightfield(hf, opts) {
  TERRAIN_DETAIL.state = null;
  const { masks, materials, labels = {}, worldSize: W, waterLevel = -Infinity, root, extras = {} } = opts || {};
  if (!TERRAIN_DETAIL.on || !masks || !hf?.heights || !(W > 0) || hf.clampOutside || hf.spacing <= BAKED_FINE_M) return null;
  const t0 = performance.now();
  const d0 = hf.dim, s0 = hf.spacing, n0 = d0 + 1, H0 = hf.heights;
  const dim = d0 * 2, s = s0 / 2, n = dim + 1;
  const desert = DESERT.has(masks.dir);
  const gain = LEVEL_GAIN[masks.dir] ?? 1;

  // 1. painted: any mask over its threshold, above the water line.
  const paint = new Uint8Array(n * n);
  const px = (img, x, zNeg, ch) => {
    if (!img) return 0;
    const sx = img.w / W, sz = img.h / W;
    const c = Math.min(img.w - 1, Math.max(0, Math.floor(x * sx)));
    // Minimap orientation: row 0 is the map's top edge (z = -W).
    const r = Math.min(img.h - 1, Math.max(0, Math.floor(img.h - zNeg * sz)));
    return img.data[(r * img.w + c) * 4 + ch];
  };
  const rubbleAt = new Float32Array(n * n);
  for (let iz = 0; iz < dim; iz++) {
    for (let ix = 0; ix < dim; ix++) {
      const x = ix * s, zn = iz * s;
      const g = px(masks.grass, x, zn, 0);
      const sc = masks.scatter ? Math.max(px(masks.scatter, x, zn, 0), px(masks.scatter, x, zn, 1), px(masks.scatter, x, zn, 2)) : 0;
      const rb = px(masks.rubble, x, zn, 0);
      rubbleAt[iz * n + ix] = rb / 255;
      if (g < PAINTED && sc < PAINTED && rb < PAINTED) continue;
      const h = H0[(iz >> 1) * n0 + (ix >> 1)];
      if (!(h > waterLevel + 0.5)) continue;
      paint[iz * n + ix] = 1;
    }
  }
  // 2. every placed object's footprint (its box, turned as placed, from above) kept.
  let kept = 0, instanced = 0, footprints = null;
  if (root) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3(), v = new THREE.Vector3(), im = new THREE.Matrix4();
    footprints = [];
    const stamp = (minX, maxX, minZn, maxZn) => {
      const i0 = Math.max(0, Math.floor((minX - KEEP_M) / s)), i1 = Math.min(dim - 1, Math.ceil((maxX + KEEP_M) / s));
      const j0 = Math.max(0, Math.floor((minZn - KEEP_M) / s)), j1 = Math.min(dim - 1, Math.ceil((maxZn + KEEP_M) / s));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) paint[j * n + i] = 0;
      kept++;
      footprints.push([minX, maxX, minZn, maxZn]);
    };
    for (const child of root.children) {
      // The spawners too: retail placed each spawn spot for its own ground.
      if (SKIP_KINDS.has(child.userData?.kind)) continue;
      child.traverse(obj => {
        if (obj.isInstancedMesh || obj.isBatchedMesh) instanced++;
        if (!obj.isMesh || !obj.geometry?.attributes?.position || SKIP_KINDS.has(obj.userData?.kind)) return;
        if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
        const b = obj.geometry.boundingBox;
        // An instanced mesh (the trees' far cards) stamps each instance.
        const count = obj.isInstancedMesh ? obj.count : 1;
        for (let q = 0; q < count; q++) {
          const m = obj.isInstancedMesh ? im.fromArray(obj.instanceMatrix.array, q * 16).premultiply(obj.matrixWorld) : obj.matrixWorld;
          box.makeEmpty();
          for (let c = 0; c < 8; c++) {
            v.set(c & 1 ? b.max.x : b.min.x, c & 2 ? b.max.y : b.min.y, c & 4 ? b.max.z : b.min.z).applyMatrix4(m);
            box.expandByPoint(v);
          }
          if (box.isEmpty() || box.max.x < 0 || box.min.x > W || box.max.z < -W || box.min.z > 0) continue;
          // A sky-sized box is not a footprint.
          if (box.max.x - box.min.x > W / 2 || box.max.z - box.min.z > W / 2) continue;
          stamp(box.min.x, box.max.x, -box.max.z, -box.min.z);
        }
      });
    }
  }
  // 2b. every road, water and out-of-map cell of the material map unpainted,
  // with its corners and edges, so the fade starts at the road's edge.
  const md0 = materials?.dim || 0, ms0 = materials?.spacing || s0;
  if (md0 > 0) {
    const r = ms0 / s; // fine samples per material cell
    const noneId = new Map();
    for (let c = 0; c < md0 * md0; c++) {
      const id = materials.ids[c];
      let none = noneId.get(id);
      if (none === undefined) { none = classOfLabel(labels[id], desert) === C.none; noneId.set(id, none); }
      if (!none) continue;
      const ci = c % md0, cj = (c - ci) / md0;
      const i0 = Math.max(0, Math.floor(ci * r)), i1 = Math.min(dim - 1, Math.ceil((ci + 1) * r));
      const j0 = Math.max(0, Math.floor(cj * r)), j1 = Math.min(dim - 1, Math.ceil((cj + 1) * r));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) paint[j * n + i] = 0;
    }
  }
  // 3. distance in from the nearest unpainted sample (chamfer, metres).
  const dist = new Float32Array(n * n);
  const BIG = 1e9, D1 = s, D2 = s * Math.SQRT2;
  for (let i = 0; i < n * n; i++) dist[i] = paint[i] ? BIG : 0;
  for (let j = 0; j < dim; j++) for (let i = 0; i < dim; i++) {
    const k = j * n + i; if (!dist[k]) continue;
    let d = dist[k];
    if (i > 0) d = Math.min(d, dist[k - 1] + D1);
    if (j > 0) { d = Math.min(d, dist[k - n] + D1); if (i > 0) d = Math.min(d, dist[k - n - 1] + D2); if (i < dim - 1) d = Math.min(d, dist[k - n + 1] + D2); }
    dist[k] = d;
  }
  for (let j = dim - 1; j >= 0; j--) for (let i = dim - 1; i >= 0; i--) {
    const k = j * n + i; if (!dist[k]) continue;
    let d = dist[k];
    if (i < dim - 1) d = Math.min(d, dist[k + 1] + D1);
    if (j < dim - 1) { d = Math.min(d, dist[k + n] + D1); if (i < dim - 1) d = Math.min(d, dist[k + n + 1] + D2); if (i > 0) d = Math.min(d, dist[k + n - 1] + D2); }
    dist[k] = d;
  }
  // The map edge counts as unpainted (the wrap's seam stays the level's).
  const weight = new Float32Array(n * n);
  for (let j = 0; j < dim; j++) for (let i = 0; i < dim; i++) {
    const k = j * n + i;
    const e = Math.min(dist[k], (i + 1) * s, (dim - i) * s, (j + 1) * s, (dim - j) * s);
    const t = Math.min(1, Math.max(0, (e - s) / FADE_M));
    weight[k] = t * t * (3 - 2 * t);
  }

  // 4. ground-type weights per material cell, blurred over ~3 cells (phase 2 reads these).
  const K = CLASS_NAMES.length;
  const md = materials?.dim || 0, ms = materials?.spacing || s0;
  let classes = null;
  if (md > 0) {
    const labelClass = new Map();
    classes = new Float32Array(md * md * K);
    for (let i = 0; i < md * md; i++) {
      const id = materials.ids[i];
      let c = labelClass.get(id);
      if (c === undefined) { c = classOfLabel(labels[id], desert); labelClass.set(id, c); }
      classes[i * K + c] = 1;
    }
    const tmp = new Float32Array(classes.length), R = 3;
    for (let pass = 0; pass < 2; pass++) {
      const src = pass ? tmp : classes, dst = pass ? classes : tmp;
      for (let j = 0; j < md; j++) for (let i = 0; i < md; i++) {
        for (let c = 0; c < K; c++) {
          let sum = 0, cnt = 0;
          for (let o = -R; o <= R; o++) {
            const ii = pass ? i : i + o, jj = pass ? j + o : j;
            if (ii < 0 || jj < 0 || ii >= md || jj >= md) continue;
            sum += src[(jj * md + ii) * K + c]; cnt++;
          }
          dst[(j * md + i) * K + c] = sum / cnt;
        }
      }
    }
  }
  const cw = new Float32Array(K);
  const classAt = (x, zn) => {
    cw.fill(0);
    if (!classes) { cw[C.fields] = 1; return; }
    const u = Math.min(md - 1.001, Math.max(0, x / ms - 0.5)), v = Math.min(md - 1.001, Math.max(0, zn / ms - 0.5));
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    for (let c = 0; c < K; c++) {
      const a = classes[(j * md + i) * K + c], b = classes[(j * md + i + 1) * K + c];
      const cc = classes[((j + 1) * md + i) * K + c], dd = classes[((j + 1) * md + i + 1) * K + c];
      cw[c] = (a + (b - a) * fu) * (1 - fv) + (cc + (dd - cc) * fu) * fv;
    }
  };

  // 5. the lattice: base, smooth, detail.
  const at0 = (i, j) => { i %= d0; if (i < 0) i += d0; j %= d0; if (j < 0) j += d0; return H0[j * n0 + i]; };
  const CR = [-1 / 16, 9 / 16, 9 / 16, -1 / 16];
  const heights = new Float32Array(n * n);
  const delta = new Float32Array(n * n);
  let maxDelta = 0, detailed = 0, flooded = 0;
  for (let iz = 0; iz < dim; iz++) {
    const cj = iz >> 1, tz = iz & 1;
    for (let ix = 0; ix < dim; ix++) {
      const ci = ix >> 1, tx = ix & 1;
      const h00 = at0(ci, cj), h10 = at0(ci + 1, cj), h01 = at0(ci, cj + 1), h11 = at0(ci + 1, cj + 1);
      const base = triHeight(h00, h10, h01, h11, ci, cj, tx * 0.5, tz * 0.5);
      const k = iz * n + ix, w = weight[k];
      if (w <= 0) { heights[k] = base; continue; }
      // Clamped Catmull-Rom at the half step (make_smooth_heightmap.py).
      let smooth = 0;
      for (let b = 0; b < (tz ? 4 : 1); b++) {
        const jj = tz ? cj - 1 + b : cj, wz = tz ? CR[b] : 1;
        let row = 0;
        if (tx) for (let a = 0; a < 4; a++) row += CR[a] * at0(ci - 1 + a, jj);
        else row = at0(ci, jj);
        smooth += wz * row;
      }
      const lo = Math.min(h00, h10, h01, h11), hi = Math.max(h00, h10, h01, h11);
      smooth = Math.min(hi, Math.max(lo, smooth));
      const x = ix * s, zn = iz * s;
      classAt(x, zn);
      const rb = rubbleAt[k];
      if (rb > 0) { for (let c = 0; c < K; c++) cw[c] *= 1 - rb; cw[C.rubble] += rb; }
      let det = 0;
      for (let c = 0; c < K - 1; c++) if (cw[c] > 0.01) det += cw[c] * DETAIL[c](x, -zn);
      det *= gain;
      // A trough never takes dry ground under the water line (no new ponds).
      const dh = Math.max(base + w * (smooth - base + det), Math.min(base, waterLevel + 0.3)) - base;
      if (base > waterLevel && base + dh <= waterLevel) flooded++;
      heights[k] = base + dh;
      delta[k] = dh;
      if (Math.abs(dh) > maxDelta) maxDelta = Math.abs(dh);
      detailed++;
    }
  }
  // Row and column `dim` are row and column 0 again (the engine wraps, TERR-6).
  for (let i = 0; i < n; i++) {
    heights[dim * n + i] = heights[(i % dim)]; delta[dim * n + i] = delta[i % dim];
    heights[i * n + dim] = heights[(i % dim) * n]; delta[i * n + dim] = delta[(i % dim) * n];
    weight[dim * n + i] = weight[i % dim]; weight[i * n + dim] = weight[(i % dim) * n];
  }
  const out = new Heightfield(dim, s, heights, { coverage: hf.coverage ?? 1 });
  TERRAIN_DETAIL.state = {
    active: true, level: masks.dir, desert, dim, spacing: s, baseSpacing: s0,
    heights, delta, weight, classes, classDim: md, painted: detailed / (dim * dim), keptObjects: kept, instancedAtBuild: instanced, footprints, flooded, materials: md0 > 0 ? { ids: materials.ids, dim: md0, spacing: ms0, labels } : null,
    maxDelta: +maxDelta.toFixed(2), buildMs: Math.round(performance.now() - t0),
    sun: sunOf(extras),
    meshes: [], tiles: 0, trisBefore: 0, trisFine: 0, rebuildMs: 0,
  };
  return out;
}

/** The level's sun as level-shading.js's relief takes it: the surface-toward-sun
 *  vector and the sun's share of the pre-lit ground's light. */
function sunOf(extras) {
  const sd = extras.sunDirection || [-0.35, 0.8, 0.45];
  const sn = Math.hypot(sd[0], sd[1], sd[2]) || 1;
  const lit = extras.lighting || {};
  const lum = c => Array.isArray(c) ? 0.3 * (c[0] || 0) + 0.59 * (c[1] || 0) + 0.11 * (c[2] || 0) : 0;
  const sunPart = lum(lit.diffuse) || 0.3;
  const skyPart = (lum(lit.ambient) + lum(lit.globalAmbient)) || 0.2;
  return { x: -sd[0] / sn, y: sd[1] / sn, z: -sd[2] / sn,
           share: Math.min(0.8, Math.max(0.3, sunPart / (sunPart + skyPart))) };
}

// --- the drawn patches --------------------------------------------------------

/**
 * Remake every terrain patch at the detailed lattice's spacing, its heights the
 * OLD drawn ones plus the lattice's delta, with three LOD levels and skirts in
 * one index. `meshes`: terrain.terrainMeshes, world matrices current.
 */
export function rebuildDetailTiles(meshes) {
  const st = TERRAIN_DETAIL.state;
  if (!st?.active) return st;
  const t0 = performance.now();
  for (const mesh of meshes) {
    const out = rebuildPatch(mesh, st);
    if (!out) continue;
    st.meshes.push(mesh);
    st.tiles++;
    st.trisBefore += out.before;
    st.trisFine += out.fine;
  }
  const mats = new Set();
  for (const m of st.meshes) for (const mat of [m.material].flat()) if (mat) mats.add(mat);
  for (const mesh of meshes) {
    if (st.meshes.includes(mesh) || ![mesh.material].flat().some(m => mats.has(m))) continue;
    const c = new Float32Array(mesh.geometry.attributes.position.count * 3).fill(1);
    mesh.geometry.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  for (const mat of mats) { mat.vertexColors = true; mat.needsUpdate = true; }
  st.rebuildMs = Math.round(performance.now() - t0);
  return st;
}

const LOD_STRIDES = [1, 2, 4];
/** The vertex-colour light gain's range (a sun-facing dune face, a lee face). */
// SHADE overstates the small bumps' light change: at tens of centimetres their
// true change against a baked lightmap is too faint to read from eye height.
const GAIN_MIN = 0.75, GAIN_MAX = 1.2, SHADE = 1.5;

function rebuildPatch(mesh, st) {
  const old = mesh.geometry;
  const e = mesh.matrixWorld.elements;
  if (Math.abs(e[0] - 1) + Math.abs(e[5] - 1) + Math.abs(e[10] - 1) + Math.abs(e[12]) + Math.abs(e[13]) + Math.abs(e[14]) > 1e-6) return null;
  const pos = old.attributes.position;
  const count = pos.count;
  const n0 = Math.round(Math.sqrt(count));
  if (n0 < 3 || n0 * n0 !== count || !old.index) return null;
  const x0 = pos.getX(0), z0 = pos.getZ(0);
  const step0 = pos.getX(1) - x0;
  if (!(Math.abs(step0 - st.baseSpacing) < 1e-3) || Math.abs(pos.getZ(n0) - (z0 - step0)) > 1e-3) return null;
  if ((n0 - 1) % 4 !== 0) return null;
  const s = st.spacing, dim = st.dim, N = dim + 1;
  const n = (n0 - 1) * 2 + 1;
  const ix0 = Math.round(x0 / s), iz0 = Math.round(-z0 / s);
  const ci0 = ix0 >> 1, cj0 = iz0 >> 1;
  const latK = (i, j) => { i %= dim; if (i < 0) i += dim; j %= dim; if (j < 0) j += dim; return j * N + i; };
  const { delta, weight } = st;

  // Top vertices, then one skirt vertex under each edge vertex.
  const edge = [];
  for (let i = 0; i < n; i++) edge.push(i);                               // first row
  for (let j = 1; j < n; j++) edge.push(j * n + n - 1);                    // last column
  for (let i = n - 2; i >= 0; i--) edge.push((n - 1) * n + i);            // last row
  for (let j = n - 2; j >= 1; j--) edge.push(j * n);                       // first column
  const top = n * n, verts = top + edge.length;
  const skirtOf = new Int32Array(top).fill(-1);
  edge.forEach((v, q) => { skirtOf[v] = top + q; });

  const oldY = i => pos.getY(i);
  const nrm = old.attributes.normal;
  const position = new Float32Array(verts * 3);
  const normal = new Float32Array(verts * 3);
  const color = new Float32Array(verts * 3).fill(1);
  const sun = st.sun;
  for (let j = 0; j < n; j++) {
    const cj = Math.min(n0 - 2, j >> 1), fz = (j - cj * 2) / 2;
    for (let i = 0; i < n; i++) {
      const ci = Math.min(n0 - 2, i >> 1), fx = (i - ci * 2) / 2;
      const a = cj * n0 + ci;
      const base = triHeight(oldY(a), oldY(a + 1), oldY(a + n0), oldY(a + n0 + 1), ci0 + ci, cj0 + cj, fx, fz);
      const k = latK(ix0 + i, iz0 + j);
      const v = j * n + i;
      position[v * 3] = x0 + i * s;
      // The world's last strip is the wrap's (level-edge.js stitches its far
      // vertices to sample 0 later): the lattice's own, which already wraps.
      position[v * 3 + 1] = (ix0 + i >= dim - 1 || iz0 + j >= dim - 1) ? st.heights[k] : base + delta[k];
      position[v * 3 + 2] = z0 - j * s;
    }
  }
  // Normals: the old ones where nothing moved, the lattice's slope where it did
  // (the lattice, so a patch's edge sees the next patch and no seam shows).
  const L = st.heights;
  for (let j = 0; j < n; j++) {
    const cj = Math.min(n0 - 2, j >> 1), tj = (j - cj * 2) / 2;
    for (let i = 0; i < n; i++) {
      const ci = Math.min(n0 - 2, i >> 1), ti = (i - ci * 2) / 2;
      const v = j * n + i;
      let ox = 0, oy = 1, oz = 0;
      if (nrm) {
        const a = cj * n0 + ci;
        const lerp = q => (nrm.getComponent(a, q) * (1 - ti) + nrm.getComponent(a + 1, q) * ti) * (1 - tj)
                        + (nrm.getComponent(a + n0, q) * (1 - ti) + nrm.getComponent(a + n0 + 1, q) * ti) * tj;
        ox = lerp(0); oy = lerp(1); oz = lerp(2);
      }
      const gi = ix0 + i, gj = iz0 + j;
      const wn = Math.max(weight[latK(gi, gj)], weight[latK(gi - 1, gj)], weight[latK(gi + 1, gj)], weight[latK(gi, gj - 1)], weight[latK(gi, gj + 1)]);
      if (wn > 0) {
        const dx = (L[latK(gi + 1, gj)] - L[latK(gi - 1, gj)]) / (2 * s);
        const dzi = (L[latK(gi, gj + 1)] - L[latK(gi, gj - 1)]) / (2 * s);
        let nx = -dx, ny = 1, nz = dzi;
        const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
        const t = Math.min(1, wn * 4);
        ox += (nx - ox) * t; oy += (ny - oy) * t; oz += (nz - oz) * t;
      }
      const l = Math.hypot(ox, oy, oz) || 1;
      normal[v * 3] = ox / l; normal[v * 3 + 1] = oy / l; normal[v * 3 + 2] = oz / l;
      // The ground's colour is a lightmap baked for the old slope: the new
      // slope's sun over the old one's, as a gain on it (the vertex colour).
      let g = 1;
      if (wn > 0) {
        const b = (q, r) => L[latK(q, r)] - delta[latK(q, r)];
        const bx = -(b(gi + 1, gj) - b(gi - 1, gj)) / (2 * s), bz = (b(gi, gj + 1) - b(gi, gj - 1)) / (2 * s);
        const bl = Math.hypot(bx, 1, bz);
        const nx = -(L[latK(gi + 1, gj)] - L[latK(gi - 1, gj)]) / (2 * s), nz = (L[latK(gi, gj + 1)] - L[latK(gi, gj - 1)]) / (2 * s);
        const nl = Math.hypot(nx, 1, nz);
        const sky = 1 - sun.share;
        const lit0 = sky + sun.share * Math.max(0, (bx * sun.x + sun.y + bz * sun.z) / bl);
        const lit1 = sky + sun.share * Math.max(0, (nx * sun.x + sun.y + nz * sun.z) / nl);
        g = Math.min(GAIN_MAX, Math.max(GAIN_MIN, 1 + SHADE * (lit1 / lit0 - 1)));
      }
      color[v * 3] = color[v * 3 + 1] = color[v * 3 + 2] = g;
    }
  }
  // Skirt depth: the worst gap between this patch's fine edge and its 8 m edge, plus a margin.
  let skirt = 0.3;
  for (let q = 0; q < edge.length; q++) {
    const v = edge[q], i = v % n, j = (v - i) / n;
    const along = (j === 0 || j === n - 1) ? i : j;
    const st4 = 4, a = Math.floor(along / st4) * st4, b = Math.min(n - 1, a + st4), t = b > a ? (along - a) / (b - a) : 0;
    const va = (j === 0 || j === n - 1) ? j * n + a : a * n + i, vb = (j === 0 || j === n - 1) ? j * n + b : b * n + i;
    const coarse = position[va * 3 + 1] * (1 - t) + position[vb * 3 + 1] * t;
    skirt = Math.max(skirt, Math.abs(position[v * 3 + 1] - coarse) + 0.3);
  }
  for (let q = 0; q < edge.length; q++) {
    const v = edge[q], sv = top + q;
    position[sv * 3] = position[v * 3]; position[sv * 3 + 1] = position[v * 3 + 1] - skirt; position[sv * 3 + 2] = position[v * 3 + 2];
    normal[sv * 3] = normal[v * 3]; normal[sv * 3 + 1] = normal[v * 3 + 1]; normal[sv * 3 + 2] = normal[v * 3 + 2];
    color[sv * 3] = color[v * 3]; color[sv * 3 + 1] = color[v * 3 + 1]; color[sv * 3 + 2] = color[v * 3 + 2];
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  for (const [name, attr] of Object.entries(old.attributes)) {
    if (name === 'position' || name === 'normal' || name === 'color') continue;
    if (attr.isInterleavedBufferAttribute || attr.count !== count) continue;
    const size = attr.itemSize;
    const data = new Float32Array(verts * size);
    for (let j = 0; j < n; j++) {
      const j0 = Math.min(n0 - 2, j >> 1), tj = (j - j0 * 2) / 2;
      for (let i = 0; i < n; i++) {
        const i0 = Math.min(n0 - 2, i >> 1), ti = (i - i0 * 2) / 2;
        const a = j0 * n0 + i0, b = a + 1, c = a + n0, d = c + 1;
        for (let q = 0; q < size; q++) {
          data[(j * n + i) * size + q] = (attr.getComponent(a, q) * (1 - ti) + attr.getComponent(b, q) * ti) * (1 - tj)
            + (attr.getComponent(c, q) * (1 - ti) + attr.getComponent(d, q) * ti) * tj;
        }
      }
    }
    for (let q = 0; q < edge.length; q++) data.copyWithin((top + q) * size, edge[q] * size, edge[q] * size + size);
    geometry.setAttribute(name, new THREE.BufferAttribute(data, size, false));
  }

  // Winding: as the tile wound its first face (seen from above).
  const oi = old.index.array;
  const P = position;
  const upOf = (a, b, c) => (P[b * 3 + 2] - P[a * 3 + 2]) * (P[c * 3] - P[a * 3]) - (P[b * 3] - P[a * 3]) * (P[c * 3 + 2] - P[a * 3 + 2]);
  const oldUp = (() => {
    const A = oi[0], B = oi[1], Cc = oi[2];
    return Math.sign((pos.getZ(B) - pos.getZ(A)) * (pos.getX(Cc) - pos.getX(A)) - (pos.getX(B) - pos.getX(A)) * (pos.getZ(Cc) - pos.getZ(A)));
  })() || 1;
  const index = [];
  const tri = (a, b, c) => { if (Math.sign(upOf(a, b, c)) !== oldUp) { const t = b; b = c; c = t; } index.push(a, b, c); };
  // A skirt face is vertical; wind it to face out of the patch.
  const cx = x0 + (n - 1) * s / 2, cz = z0 - (n - 1) * s / 2;
  const skirtTri = (a, b, c) => {
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = uy * vz - uz * vy, nz = ux * vy - uy * vx;
    const out = nx * (P[a * 3] - cx) + nz * (P[a * 3 + 2] - cz);
    // three's front face is counter-clockwise, its normal (b-a) x (c-a).
    if (out < 0) index.push(a, c, b); else index.push(a, b, c);
  };
  const ranges = [];
  for (const sd of LOD_STRIDES) {
    const start = index.length;
    const gi0 = ix0 / sd, gj0 = iz0 / sd;
    for (let j = 0; j < n - 1; j += sd) {
      for (let i = 0; i < n - 1; i += sd) {
        const v00 = j * n + i, v10 = v00 + sd, v01 = v00 + sd * n, v11 = v01 + sd;
        if (((gi0 + i / sd + gj0 + j / sd) & 1) === 0) { tri(v00, v01, v11); tri(v00, v10, v11); }
        else { tri(v11, v01, v10); tri(v00, v10, v01); }
      }
    }
    // The skirt along the edge at this stride.
    const ring = edge.filter(v => { const i = v % n, j = (v - i) / n; return i % sd === 0 && j % sd === 0; });
    for (let q = 0; q < ring.length; q++) {
      const a = ring[q], b = ring[(q + 1) % ring.length];
      const sa = skirtOf[a], sb = skirtOf[b];
      skirtTri(a, b, sb); skirtTri(a, sb, sa);
    }
    ranges.push({ start, count: index.length - start });
  }
  geometry.setIndex(new THREE.BufferAttribute(verts < 65536 ? new Uint16Array(index) : new Uint32Array(index), 1));
  geometry.userData = { ...old.userData, terrainDetail: true, lodRanges: ranges, lodLevel: 1, skirtStart: top };
  geometry.setDrawRange(ranges[1].start, ranges[1].count);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const before = old.index.count / 3;
  mesh.geometry = geometry;
  old.dispose();
  return { before, fine: ranges[0].count / 3 };
}

/**
 * craters.js: the normal and light gain of lattice point (gi, gj) as
 * `rebuildPatch` makes them at full weight, off `st.heights` and its `delta`.
 * `out`: [nx, ny, nz, gain].
 */
export function latticeShade(st, gi, gj, out) {
  const { heights: L, delta, spacing: s, dim, sun } = st, N = dim + 1;
  const k = (i, j) => { i %= dim; if (i < 0) i += dim; j %= dim; if (j < 0) j += dim; return j * N + i; };
  const nx = -(L[k(gi + 1, gj)] - L[k(gi - 1, gj)]) / (2 * s), nz = (L[k(gi, gj + 1)] - L[k(gi, gj - 1)]) / (2 * s);
  const nl = Math.hypot(nx, 1, nz);
  const b = (q, r) => L[k(q, r)] - delta[k(q, r)];
  const bx = -(b(gi + 1, gj) - b(gi - 1, gj)) / (2 * s), bz = (b(gi, gj + 1) - b(gi, gj - 1)) / (2 * s);
  const bl = Math.hypot(bx, 1, bz);
  const sky = 1 - sun.share;
  const lit0 = sky + sun.share * Math.max(0, (bx * sun.x + sun.y + bz * sun.z) / bl);
  const lit1 = sky + sun.share * Math.max(0, (nx * sun.x + sun.y + nz * sun.z) / nl);
  out[0] = nx / nl; out[1] = 1 / nl; out[2] = nz / nl;
  out[3] = Math.min(GAIN_MAX, Math.max(GAIN_MIN, 1 + SHADE * (lit1 / lit0 - 1)));
  return out;
}

/** A geometry sharing `src`'s buffers with its own draw range (an edge copy's). */
export function lodView(src) {
  if (!src.userData?.lodRanges) return src;
  const g = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) g.setAttribute(name, attr);
  g.setIndex(src.index);
  g.boundingBox = src.boundingBox; g.boundingSphere = src.boundingSphere;
  g.userData = { lodRanges: src.userData.lodRanges, lodLevel: -1 };
  setLod(g, 2);
  return g;
}

function setLod(g, level) {
  if (g.userData.lodLevel === level) return;
  const r = g.userData.lodRanges[level];
  g.userData.lodLevel = level;
  g.setDrawRange(r.start, r.count);
}

/** The level for a patch `dist` metres away, with 10 % hysteresis. */
export function pickLod(g, dist) {
  if (!g?.userData?.lodRanges) return;
  const [a, b] = TERRAIN_DETAIL.lodDistances;
  const cur = g.userData.lodLevel;
  const h = 0.1;
  let want = dist < a ? 0 : dist < b ? 1 : 2;
  if (cur === 0 && want === 1 && dist < a * (1 + h)) want = 0;
  if (cur === 1 && want === 0 && dist > a * (1 - h)) want = 1;
  if (cur === 1 && want === 2 && dist < b * (1 + h)) want = 1;
  if (cur === 2 && want === 1 && dist > b * (1 - h)) want = 2;
  setLod(g, want);
}

/** Per frame: each rebuilt patch at the level its distance asks. */
export function updateTerrainLod(camera) {
  const st = TERRAIN_DETAIL.state;
  if (!st?.meshes?.length || !camera) return;
  const p = camera.position;
  for (const m of st.meshes) {
    const g = m.geometry;
    if (g.userData.lodRanges) pickLod(g, g.boundingBox.distanceToPoint(p));
  }
}

/** Triangles drawn by the rebuilt patches now (LOD chosen), for the measure. */
export function terrainLodTriangles() {
  const st = TERRAIN_DETAIL.state;
  if (!st?.meshes) return 0;
  let t = 0;
  for (const m of st.meshes) if (m.visible) t += m.geometry.drawRange.count / 3;
  return t;
}
