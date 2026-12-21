// The terrain collider: the heightmap lattice rebuilt from the drawn tiles.
//
// Past the edge of the world the ground WRAPS, as the engine's does (ledger
// TERR-6): `HeightMap::getSample` is `data[((z & mask) << log2) + (x & mask)]`
// and `PatchTerrain::getHeight` hands it unmasked ints, on the client
// (`0x0062f9f0`, `0x006807f0`) and the server (`0x0838d660`, `0x083d6f10`). So
// `height(x, z)` is periodic with period `worldSize` in both axes, and the last
// 4 m strip slopes from sample `dim - 1` into sample 0 (the lattice's column and
// row `dim` hold sample 0's height, `wrapSeam`). `heightInWorld` is the same
// without the wrap, NaN outside [0, worldSize], for the callers that must keep
// treating the world as that rectangle (the nav grid). The material does NOT
// wrap: `PatchTerrain::getMaterial` `0x083d6800` returns 0 outside the world.
//
// Split out of `collision.js`; see `world-collider.js`'s header for why the
// heightmap *is* the terrain collider, and for the coordinate note (the
// exporter negates Z) every function here depends on.

import { DEFAULT_TERRAIN_MATERIAL } from './collision-materials.js';

// --- terrain ---------------------------------------------------------------

/**
 * The lattice's heights are the glb's `raw / 65535 * heightUnits`; the
 * engine's are `raw * heightUnits / 65536` (`Heightfield.engineSurface`).
 */
export const HEIGHT_TO_ENGINE = 65535 / 65536;

/**
 * The level's heights on their own lattice, plus the per-sample material id.
 *
 * `heights` is (dim+1)^2 samples in row-major `iz * (dim + 1) + ix` order, with
 * NaN for a sample no exported tile covered — a level with `missingTiles` has
 * real holes, and a hole must read as "no ground here" rather than as y = 0,
 * which would stop every round dead at sea level.
 */
export class Heightfield {
  constructor(dim, spacing, heights, { coverage = 1 } = {}) {
    this.dim = dim;
    this.spacing = spacing;
    this.heights = heights;
    this.coverage = coverage;
    // Local mod (`markIsland`): past the world's edge the sea floor runs on
    // at the border's own depth instead of the lattice repeating.
    this.clampOutside = false;
    this.materials = null;     // Uint8Array(matDim * matDim), or null
    // Local mod (features/gavutu-tanambogo, caves): `setHoles`.
    this.holes = null;
    this.materialDim = 0;
    this.materialSpacing = spacing;
  }

  /**
   * The per-sample terrain material ids, from `terrain/materials.png`.
   *
   * One id per heightmap sample, the low nibble of its `Materialmap.raw` byte
   * as the server keeps it (ledger TERR-18; the bake masks it) — 10 is
   * "Dry sand (El Alamein)", 1 is Water, 12 is Rock. Nearest sample, never
   * filtered: a bilinear read between id 10 and id 12 would invent id 11.
   */
  setMaterials(ids, dim, spacing) {
    this.materials = ids;
    this.materialDim = dim;
    this.materialSpacing = spacing || this.spacing;
  }

  /**
   * Local mod (features/gavutu-tanambogo, "Caves"): where a cave passes under
   * the ground. `holes` is { x0, zn0, res, w, h, data, roof }: a raster over a
   * box from world (x0, -zn0), `res` m a texel, row-major from -z = zn0 up;
   * 2 is a hole (no ground at any height: a cave mouth, the drawn terrain
   * discards it too), 1 a roof (ground only for a body at or over `roof` m
   * under it: whoever is on the hill stands on it, whoever is in the tunnel
   * under it does not). Asked with a height through `height` and
   * `engineSurface`'s last argument; without one the roof is solid.
   */
  setHoles(holes) { this.holes = holes || null; }

  /** Whether the terrain at (x, z) is no ground for something at height y, its ground being h there. */
  voidAt(x, z, y, h) {
    const H = this.holes;
    const i = Math.floor((x - H.x0) / H.res), j = Math.floor((-z - H.zn0) / H.res);
    if (i < 0 || j < 0 || i >= H.w || j >= H.h) return false;
    const v = H.data[j * H.w + i];
    return v === 2 || (v === 1 && y < h - H.roof);
  }

  /**
   * Height at a world (x, z), bilinear over the four surrounding samples, the
   * lattice repeating with period `worldSize` in both axes (TERR-6). NaN only
   * where a sample is a hole, or for a non-finite input.
   */
  height(x, z, y = Infinity) {
    const dim = this.dim;
    let u = x / this.spacing;
    let v = -z / this.spacing;
    if (!(Number.isFinite(u) && Number.isFinite(v))) return NaN;
    if (this.clampOutside) {
      // An island level: the border's sea floor, not the next copy's island.
      if (u < 0) u = 0; else if (u > dim) u = dim;
      if (v < 0) v = 0; else if (v > dim) v = dim;
    }
    let i0 = Math.floor(u);
    let j0 = Math.floor(v);
    const fu = u - i0;
    const fv = v - j0;
    // The lattice holds sample `dim` (a copy of sample 0), so i0 + 1 needs no wrap.
    if (i0 < 0 || i0 >= dim) { i0 %= dim; if (i0 < 0) i0 += dim; }
    if (j0 < 0 || j0 >= dim) { j0 %= dim; if (j0 < 0) j0 += dim; }
    const n = dim + 1;
    const h = this.heights;
    const a = h[j0 * n + i0];
    const b = h[j0 * n + i0 + 1];
    const c = h[(j0 + 1) * n + i0];
    const d = h[(j0 + 1) * n + i0 + 1];
    const out = (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv;
    return this.holes && this.voidAt(x, z, y, out) ? NaN : out;
  }

  /**
   * `height` for the world rectangle alone: NaN where (x, z) is outside
   * [0, worldSize] x [-worldSize, 0]. The nav grid and anything else that must
   * not see the repeated ground asks this.
   */
  heightInWorld(x, z) {
    const u = x / this.spacing;
    const v = -z / this.spacing;
    if (!(u >= 0 && v >= 0 && u <= this.dim && v <= this.dim)) return NaN;
    return this.height(x, z);
  }

  /**
   * Terrain material id at a world (x, z); `DEFAULT_TERRAIN_MATERIAL` if none,
   * and outside the world: the engine's `getMaterial` returns 0 there, it does
   * not wrap (TERR-9).
   */
  material(x, z) {
    if (!this.materials) return DEFAULT_TERRAIN_MATERIAL;
    const dim = this.materialDim;
    if (x < 0 || z > 0) return DEFAULT_TERRAIN_MATERIAL;
    // TRUNCATED, not rounded: `PatchTerrain::getMaterial` (lnxded 0x083d6800)
    // converts x/4 and z/4 under a truncating control word (`fldcw` 0x0c..),
    // so a sample owns the cell above and right of it (TERR-17). The lab
    // Sherman's four wheels straddling a cell edge on Wake read a 0.95 mean
    // friction only this way. Both are non-negative here, so floor is trunc.
    const ix = Math.floor(x / this.materialSpacing);
    const iz = Math.floor(-z / this.materialSpacing);
    if (ix < 0 || iz < 0 || ix >= dim || iz >= dim) return DEFAULT_TERRAIN_MATERIAL;
    return this.materials[iz * dim + ix];
  }

  /**
   * The ground at a world (x, z) as the server's `PatchTerrain` has it, into
   * `out` (`{ y, nx, ny, nz }`, the page's frame); `out.y` NaN over a hole.
   *
   * `height` above is a bilinear patch, which is not the engine's surface.
   * `PatchTerrain::getHeight` (lnxded `0x083d6520`) and `getHeightAndNormal`
   * (`0x083d6f10`) split each cell into two triangles, the diagonal chosen by
   * the parity of the cell's indices -- `(0,0)-(1,1)` when `ix + iz` is even,
   * `(1,0)-(0,1)` when it is odd -- and answer the plane of the triangle the
   * point lies in, with that triangle's face normal (TERR-16). The sample is
   * `raw * yScale / 256` (the multiply by `PatchTerrain+0xbc` at
   * `0x083d6625`), where this lattice holds the glb's `raw / 65535 * 256 *
   * yScale`: `HEIGHT_TO_ENGINE` takes the 1/65535 back out (1.5 mm at 100 m;
   * the move-law probe's vertical residual is 0.0 mm median with it and
   * 1.5 mm without). The walking soldier stands on this (`soldier-resolve.js`
   * `settleFeet`); every other consumer still reads `height`.
   */
  engineSurface(x, z, out, y = Infinity) {
    const dim = this.dim;
    out.hole = false;
    const s = this.spacing;
    const u = x / s;
    const v = -z / s;    // the engine's z is the page's -z
    if (!(Number.isFinite(u) && Number.isFinite(v))) { out.y = NaN; return out; }
    const fi = Math.floor(u), fj = Math.floor(v);
    const fx = u - fi, fz = v - fj;
    let i = fi, j = fj;
    if (i < 0 || i >= dim) { i %= dim; if (i < 0) i += dim; }
    if (j < 0 || j >= dim) { j %= dim; if (j < 0) j += dim; }
    const n = dim + 1;
    const hgt = this.heights;
    const h00 = hgt[j * n + i], h10 = hgt[j * n + i + 1];
    const h01 = hgt[(j + 1) * n + i], h11 = hgt[(j + 1) * n + i + 1];
    let h, dhdx, dhdz;
    // The parity of the UNWRAPPED indices: the lattice is a power of two
    // wide, so wrapping never changes it.
    if (((fi + fj) & 1) === 0) {
      if (fz >= fx) {          // (0,0) (0,1) (1,1)
        h = h01 + (h11 - h01) * fx + (h00 - h01) * (1 - fz);
        dhdx = h11 - h01; dhdz = h01 - h00;
      } else {                 // (0,0) (1,0) (1,1)
        h = h10 + (h00 - h10) * (1 - fx) + (h11 - h10) * fz;
        dhdx = h10 - h00; dhdz = h11 - h10;
      }
    } else if (1 - fx < fz) {  // (1,1) (0,1) (1,0)
      h = h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
      dhdx = h11 - h01; dhdz = h11 - h10;
    } else {                   // (0,0) (1,0) (0,1)
      h = h00 + (h10 - h00) * fx + (h01 - h00) * fz;
      dhdx = h10 - h00; dhdz = h01 - h00;
    }
    const k = HEIGHT_TO_ENGINE;
    const gx = dhdx * k / s, gz = dhdz * k / s;
    const len = Math.sqrt(gx * gx + 1 + gz * gz);
    out.y = h * k;
    if (this.holes && this.voidAt(x, z, y, out.y)) { out.y = NaN; out.hole = true; return out; }
    out.nx = -gx / len;
    out.ny = 1 / len;
    out.nz = gz / len;   // the engine's -gz/len, with z flipped
    return out;
  }

  /**
   * Surface normal at a world (x, z), by central difference over one cell.
   *
   * Used to stand an impact effect up off the slope it hit. A one-cell
   * difference is the same resolution the collider itself works at, so it
   * cannot disagree with the height the round stopped at.
   */
  normal(x, z, out) {
    const s = this.spacing;
    const hx = this.height(x + s, z) - this.height(x - s, z);
    const hz = this.height(x, z + s) - this.height(x, z - s);
    // d/dx and d/dz over 2s; the normal is (-dh/dx, 1, -dh/dz) normalised.
    let nx = -hx / (2 * s);
    let nz = -hz / (2 * s);
    if (!Number.isFinite(nx)) nx = 0;
    if (!Number.isFinite(nz)) nz = 0;
    const len = Math.hypot(nx, 1, nz);
    out[0] = nx / len;
    out[1] = 1 / len;
    out[2] = nz / len;
    return out;
  }
}

/**
 * The height lattice straight from the level's own `Heightmap.raw`
 * (`scene.json` `heightmap`, `terrain/heightmap.png`), every sample drawn or
 * not.
 *
 * The tiles a bake draws are not the whole terrain: an undrawn patch (the sea
 * floor of 29 levels; Midway leaves 240 of its 256 patches undrawn) gave the
 * tile-snapped lattice NaN there, so a hull driven off a Guadalcanal beach found
 * no bed 40 m out. `PatchTerrain` collides against the whole heightmap
 * (collision-response.md section 7), so this is the collider wherever a level
 * ships it, and `buildHeightfield` is the fall-back for a tree baked before.
 *
 * `rgba` is the decoded image, `channels` bytes a pixel, high byte in red and
 * low byte in green (`bf42/terrain.py` `heightmap_png`). The lattice is
 * `(dim + 1)^2` like the tile-snapped one, but its last row and column are
 * sample 0 again (the wrap), where the drawn tiles hold the last sample
 * (`Heightmap.height_at` clamps; `level-edge.js` `stitch` moves the drawn strip to
 * the wrapped height so what is drawn is what is stood on). Each sample is
 * `raw / 65535 * heightUnits` rounded to float32, the glb's own arithmetic,
 * so where a tile was drawn the two lattices agree to the bit (bar that strip).
 */
/**
 * Split each drawn terrain cell along the engine's diagonal (local mod,
 * 2026-12-05; the owner: "the colision map and terrain mesh is different
 * sometimes ... the rubble is floating sometimes, same with bots and players,
 * look at my shadow, it's floating"). The exported tiles split every cell
 * `(0,0)-(1,1)`; the engine (`engineSurface` above, TERR-16) and everything
 * standing on it alternate by parity, so on half the cells the drawn slope
 * and the walked one differ by up to half the cell's twist (most of a metre
 * on a 4 m cell of a rubble slope). The vertices stay; only the index is
 * rewritten, each cell's two triangles wound as the tile wound them.
 * `meshes`: the terrain meshes, world matrices updated. Returns the number of
 * cells turned.
 */
export function engineDiagonals(meshes, spacing) {
  if (!(spacing > 0)) return 0;
  let turned = 0;
  const done = new Set();
  for (const mesh of meshes) {
    const geo = mesh.geometry;
    const position = geo?.attributes?.position;
    if (!position || !geo.index || done.has(geo)) continue;
    done.add(geo);
    const m = mesh.matrixWorld.elements;
    const n = position.count;
    const wx = new Float64Array(n), wy = new Float64Array(n), wz = new Float64Array(n);
    const ix = new Int32Array(n), iz = new Int32Array(n);
    const at = new Map();
    for (let i = 0; i < n; i++) {
      const lx = position.getX(i), ly = position.getY(i), lz = position.getZ(i);
      wx[i] = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
      wy[i] = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
      wz[i] = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
      ix[i] = Math.round(wx[i] / spacing);
      iz[i] = Math.round(-wz[i] / spacing);
      const key = ix[i] * 1048576 + iz[i];
      if (!at.has(key)) at.set(key, i);
    }
    const idx = geo.index.array;
    // Which way the tile winds its faces: the sign of a face's world normal's
    // y (up for a counter-clockwise face seen from above).
    const up = (a, b, c) => (wz[b] - wz[a]) * (wx[c] - wx[a]) - (wx[b] - wx[a]) * (wz[c] - wz[a]);
    let sign = 0;
    const cells = new Map();
    let regular = true;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      const ci = Math.min(ix[a], ix[b], ix[c]), cj = Math.min(iz[a], iz[b], iz[c]);
      if (Math.max(ix[a], ix[b], ix[c]) - ci !== 1 || Math.max(iz[a], iz[b], iz[c]) - cj !== 1) { regular = false; break; }
      if (!sign) sign = Math.sign(up(a, b, c));
      const key = ci * 1048576 + cj;
      cells.set(key, (cells.get(key) || 0) + 1);
    }
    if (!regular || !sign) continue;    // not a one-cell lattice: leave it as drawn
    const out = new (idx.constructor)(idx.length);
    let o = 0;
    const tri = (a, b, c) => {
      if (Math.sign(up(a, b, c)) !== sign) { const s = b; b = c; c = s; }
      out[o++] = a; out[o++] = b; out[o++] = c;
    };
    for (const [key, count] of cells) {
      const ci = Math.floor(key / 1048576), cj = key - ci * 1048576;
      const v00 = at.get(ci * 1048576 + cj), v10 = at.get((ci + 1) * 1048576 + cj);
      const v01 = at.get(ci * 1048576 + cj + 1), v11 = at.get((ci + 1) * 1048576 + cj + 1);
      if (count !== 2 || [v00, v10, v01, v11].some(v => v === undefined)) {
        // A half cell (a hole's edge): keep its own triangles.
        for (let t = 0; t < idx.length; t += 3) {
          const a = idx[t], b = idx[t + 1], c = idx[t + 2];
          if (Math.min(ix[a], ix[b], ix[c]) === ci && Math.min(iz[a], iz[b], iz[c]) === cj) {
            out[o++] = a; out[o++] = b; out[o++] = c;
          }
        }
        continue;
      }
      if (((ci + cj) & 1) === 0) { tri(v00, v01, v11); tri(v00, v10, v11); }
      else { tri(v11, v01, v10); tri(v00, v10, v01); turned++; }
    }
    if (o !== idx.length) continue;
    geo.index.array.set(out);
    geo.index.needsUpdate = true;
  }
  return turned;
}

export function heightfieldFromSamples(rgba, { dim, spacing, heightUnits, channels = 4 }) {
  if (!(dim > 0) || !(spacing > 0) || !(heightUnits > 0)) return null;
  if (!rgba || rgba.length < dim * dim * channels) return null;
  const n = dim + 1;
  const heights = new Float32Array(n * n);
  for (let iz = 0; iz < n; iz++) {
    // Row and column `dim` are sample 0 again: the engine wraps (TERR-6).
    const row = (iz % dim) * dim;
    for (let ix = 0; ix < n; ix++) {
      const at = (row + (ix % dim)) * channels;
      const raw = (rgba[at] << 8) | rgba[at + 1];
      heights[iz * n + ix] = raw / 65535 * heightUnits;
    }
  }
  return new Heightfield(dim, spacing, heights, { coverage: 1 });
}

/**
 * Rebuild the height lattice from the terrain tiles already in the scene.
 *
 * The exporter writes tile vertices at their absolute world positions on exact
 * multiples of the sample spacing (verified on Bocage: 270,400 vertices, 513
 * distinct x and 513 distinct z, all multiples of 4), so the lattice can be
 * recovered by snapping rather than re-fetching `Heightmap.raw`. That keeps the
 * viewer working against every map already extracted, which is the whole reason
 * this reads meshes instead of a new asset.
 *
 * `meshes` are three.js meshes with world matrices already updated.
 */
export function buildHeightfield(meshes, { worldSize, dim = 0 } = {}) {
  if (!meshes.length || !(worldSize > 0)) return null;
  if (!(dim > 0)) dim = inferDim(meshes, worldSize);
  if (!(dim > 0)) return null;
  const spacing = worldSize / dim;
  const n = dim + 1;
  const heights = new Float32Array(n * n).fill(NaN);
  let filled = 0;
  for (const mesh of meshes) {
    const position = mesh.geometry?.attributes?.position;
    if (!position) continue;
    const array = position.array;
    const m = mesh.matrixWorld.elements;
    for (let i = 0; i < position.count; i++) {
      const lx = array[i * 3], ly = array[i * 3 + 1], lz = array[i * 3 + 2];
      // Column-major glTF/three matrix, applied by hand: no THREE import, and
      // no Vector3 allocation per vertex on a quarter of a million of them.
      const x = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
      const y = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
      const z = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
      const ix = Math.round(x / spacing);
      const iz = Math.round(-z / spacing);
      if (ix < 0 || iz < 0 || ix > dim || iz > dim) continue;
      const at = iz * n + ix;
      if (Number.isNaN(heights[at])) filled++;
      // Max, not overwrite: tile edges are shared and a sea-floor default patch
      // can overlap a textured one at the seam. The land sample is the collider.
      heights[at] = Number.isNaN(heights[at]) ? y : Math.max(heights[at], y);
    }
  }
  wrapSeam(heights, dim);
  return new Heightfield(dim, spacing, heights, { coverage: filled / (n * n) });
}

/**
 * Make row and column `dim` of a `(dim + 1)^2` lattice the wrap's: each takes the
 * height of sample 0 on that axis (TERR-6), where the baked tiles hold the last
 * sample. A sample whose partner is a hole keeps the baked height.
 */
/**
 * Local mod: an island level, whose heightmap's border lies all but wholly
 * under the sea (`share` of its border samples deeper than half a metre),
 * draws and meets open sea past its edge instead of the terrain repeating
 * (the owner, 2026-11-22: "it looks weird to see Midway island copied in
 * every direction"). The engine repeats every level (TERR-6); the page keeps
 * that on land levels. Measured over the three packs' 35 levels: Wake,
 * Midway, Iwo Jima, Guadalcanal, Coral Sea, Invasion of the Philippines and
 * Baytown are wholly sea at the border, the next (Tobruk) 93 %. Sets
 * `clampOutside`; returns whether it did.
 */
export function markIsland(hf, seaLevel, share = 0.99) {
  if (!hf || !Number.isFinite(seaLevel) || !(hf.dim > 1)) return false;
  const dim = hf.dim, n = dim + 1, h = hf.heights, sea = seaLevel - 0.5;
  let below = 0, total = 0;
  for (let i = 0; i < dim; i++) {
    for (const k of [i, (dim - 1) * n + i, i * n, i * n + dim - 1]) {
      total++;
      if (h[k] < sea) below++;
    }
  }
  hf.clampOutside = total > 0 && below / total >= share;
  return hf.clampOutside;
}

export function wrapSeam(heights, dim) {
  const n = dim + 1;
  for (let iz = 0; iz < n; iz++) {
    const wz = iz === dim ? 0 : iz;
    for (let ix = 0; ix < n; ix++) {
      if (ix !== dim && iz !== dim) continue;
      const first = heights[wz * n + (ix === dim ? 0 : ix)];
      if (!Number.isNaN(first)) heights[iz * n + ix] = first;
    }
  }
}

/** Samples per side, from the smallest gap between two neighbouring vertices. */
function inferDim(meshes, worldSize) {
  let spacing = Infinity;
  for (const mesh of meshes) {
    const position = mesh.geometry?.attributes?.position;
    if (!position) continue;
    const array = position.array;
    let previous = NaN;
    for (let i = 0; i < Math.min(position.count, 2048); i++) {
      const x = array[i * 3];
      const gap = Math.abs(x - previous);
      if (gap > 1e-4 && gap < spacing) spacing = gap;
      previous = x;
    }
  }
  if (!Number.isFinite(spacing) || spacing <= 0) return 0;
  return Math.round(worldSize / spacing);
}
