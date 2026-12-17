// Local mod (features/blast-effects, 2026-12-17): the WebGPU fireball's noise.
//
// The owner: the volumetric explosion was "super blurry/low res". Its noise
// was white noise filtered trilinearly (64^3, value noise), marched at a
// scale that put about 15 noise cells across the whole ball: soft blobs with
// nothing between them. This is a cloud renderer's pair instead, tiling, in
// one RG texture:
//   R  billows: gradient (Perlin) fbm carved by inverted Worley cells, so the
//      ball reads as rounded, packed puffs (a "Perlin-Worley" noise).
//   G  detail: Worley fbm three octaves finer, which the shader uses only to
//      erode the edges of the billows (crisp, not sparkling in the core).
// Made once on the CPU, at the warm-up (about a third of a second at 96^3).

const hash3 = (x, y, z, s) => {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Tiling gradient noise, period `p` cells, at (x, y, z) in cells. About -1..1. */
function perlin(x, y, z, p, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const u = fade(xf), v = fade(yf), w = fade(zf);
  let out = 0;
  for (let c = 0; c < 8; c++) {
    const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
    const gx = ((xi + dx) % p + p) % p, gy = ((yi + dy) % p + p) % p, gz = ((zi + dz) % p + p) % p;
    // A gradient from the 12 cube edges.
    const g = Math.floor(hash3(gx, gy, gz, seed) * 12);
    const px = xf - dx, py = yf - dy, pz = zf - dz;
    const d = g < 4 ? ((g & 1 ? -px : px) + (g & 2 ? -py : py))
      : g < 8 ? ((g & 1 ? -px : px) + (g & 2 ? -pz : pz))
        : ((g & 1 ? -py : py) + (g & 2 ? -pz : pz));
    out += d * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  }
  return out;
}

/** A tiling Worley (F1) field of period `p` cells, its feature points made
 *  once: `at(x, y, z)` is 0 on a feature point, ~1 between. */
function worleyField(p, seed) {
  const pts = new Float32Array(p * p * p * 3);
  for (let i = 0, n = p * p * p; i < n; i++) {
    const x = i % p, y = Math.floor(i / p) % p, z = Math.floor(i / (p * p));
    pts[i * 3] = hash3(x, y, z, seed); pts[i * 3 + 1] = hash3(x, y, z, seed + 1); pts[i * 3 + 2] = hash3(x, y, z, seed + 2);
  }
  const wrap = c => (c + p) % p;
  return (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    let best = 9;
    for (let k = -1; k <= 1; k++) {
      const cz = zi + k, wz = wrap(cz) * p * p;
      for (let j = -1; j <= 1; j++) {
        const cy = yi + j, wy = wrap(cy) * p;
        for (let i = -1; i <= 1; i++) {
          const cx = xi + i, q = (wz + wy + wrap(cx)) * 3;
          const fx = cx + pts[q] - x, fy = cy + pts[q + 1] - y, fz = cz + pts[q + 2] - z;
          const d = fx * fx + fy * fy + fz * fz;
          if (d < best) best = d;
        }
      }
    }
    return Math.min(1, Math.sqrt(best));
  };
}

const remap = (v, a, b, c, d) => c + (v - a) / (b - a) * (d - c);

/** `size`^3 voxels, two bytes each (R billows, G detail). */
export function blastNoiseData(size = 96) {
  const out = new Uint8Array(size * size * size * 2);
  const w4 = worleyField(4, 31), w8 = worleyField(8, 37);
  const d8 = worleyField(8, 41), d16 = worleyField(16, 47), d32 = worleyField(32, 53);
  let o = 0;
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size, v = y / size, w = z / size;
        // Billows: 3 octaves of gradient noise (periods 4, 8, 16) ...
        let pf = 0, amp = 1, tot = 0;
        for (let oc = 0, p = 4; oc < 3; oc++, p *= 2, amp *= 0.5) {
          pf += perlin(u * p, v * p, w * p, p, 11 + oc) * amp;
          tot += amp;
        }
        pf = Math.min(1, Math.max(0, pf / tot * 0.9 + 0.5));
        // ... carved by inverted Worley cells (periods 4, 8).
        const cells = 1 - (w4(u * 4, v * 4, w * 4) * 0.65 + w8(u * 8, v * 8, w * 8) * 0.35);
        const billow = Math.min(1, Math.max(0, remap(pf, cells - 1, 1, 0, 1)));
        // Detail: Worley fbm, periods 8, 16, 32, inverted (puffy).
        const detail = 1 - (d8(u * 8, v * 8, w * 8) * 0.625 + d16(u * 16, v * 16, w * 16) * 0.25 + d32(u * 32, v * 32, w * 32) * 0.125);
        out[o++] = Math.round(billow * 255);
        out[o++] = Math.round(Math.min(1, Math.max(0, detail)) * 255);
      }
    }
  }
  return out;
}
