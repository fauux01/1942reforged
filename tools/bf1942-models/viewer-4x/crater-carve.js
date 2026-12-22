// Local mod (features/terrain-craters): the arithmetic of a blast's crater on
// the detailed lattice (terrain-detail.js), no three.js, so the node test
// (tests/crater_carve_test.mjs) runs it as is. craters.js does the drawing.
//
// A crater never digs by adding: each lattice point is lowered to the LOWER of
// where it is and the crater's own bowl over the ORIGINAL ground, so a second
// shell on the same spot changes nothing and the ground can never sink below
// `orig - depth` of the largest blast there (nor below `MAX_DEPTH`). The lip is
// raised the same way, only on ground no bowl has dug, so it cannot stack up
// either. `allow` (0..1 per point) is the keep mask: 0 under every placed
// object's footprint, fading to 1 over `FADE` m out. It scales the bowl's
// depth, so a crater shallows toward a building instead of meeting its mask in
// a wall (a heavy bomb's 2.4 m over the old 3 m fade was a wall too steep to
// climb out of).

/** Per blast tier (blast-tiers.js): bowl radius and depth, m. A radius
 *  under ~3 m is not held by a 2 m lattice: those leave the decal alone. */
export const CRATER_TIERS = {
  grenade: { radius: 1.5, depth: 0 },
  rocket: { radius: 1.8, depth: 0 },
  tankShell: { radius: 3, depth: 0.55 },
  artillery: { radius: 4, depth: 1.0 },
  shipShell: { radius: 5, depth: 1.3 },
  bomb: { radius: 6, depth: 1.7 },
  heavyBomb: { radius: 8.5, depth: 2.4 },
};
/** No crater, however many land on one spot, goes deeper than this. */
export const MAX_DEPTH = 2.5;
/** The raised lip, as a share of the depth. */
const LIP = 0.22;

function hash(x, z) {
  const h = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return h - Math.floor(h);
}

/**
 * Dig a crater of `radius` and `depth` at world (x, z) into `f`:
 * `{ heights, orig, allow, delta, dim, spacing }`, the lattice row-major,
 * (dim + 1) a row, row j at z = -j * spacing. `delta` (terrain-detail's, the
 * drawn patches' offset) moves with the heights. Returns the points changed,
 * `{ ks, dhs, i0, i1, j0, j1 }`, or null when nothing moved.
 */
export function carve(f, x, z, radius, depth) {
  const { heights, orig, allow, delta, dim, spacing: s } = f;
  const n = dim + 1, reach = radius * 1.5;
  const i0 = Math.max(1, Math.floor((x - reach) / s)), i1 = Math.min(dim - 2, Math.ceil((x + reach) / s));
  const j0 = Math.max(1, Math.floor((-z - reach) / s)), j1 = Math.min(dim - 2, Math.ceil((-z + reach) / s));
  // A rim that wanders a little, the same on every peer for the same spot.
  const p1 = hash(x, z) * 6.283, p2 = hash(z, x) * 6.283;
  const ks = [], dhs = [];
  let bi0 = Infinity, bi1 = -1, bj0 = Infinity, bj1 = -1;
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const k = j * n + i, a = allow[k];
      if (!(a > 0)) continue;
      const dx = i * s - x, dz = -j * s - z;
      const ang = Math.atan2(dz, dx);
      const rr = radius * (1 + 0.1 * Math.sin(3 * ang + p1) + 0.06 * Math.sin(5 * ang + p2));
      const d = Math.hypot(dx, dz) / rr;
      if (d > 1.5) continue;
      const bowl = d < 1 ? -depth * (1 - d * d) : 0;
      const lip = depth * LIP * Math.exp(-(((d - 1) / 0.25) ** 2));
      const shape = Math.max(-MAX_DEPTH, bowl + lip);
      const o = orig[k], c = heights[k];
      let h = c;
      if (shape < 0) h = Math.min(c, o + a * shape);
      else if (c >= o - 1e-3) h = Math.max(c, o + a * shape);
      // The lattice is float32: a repeat that only rounds differently is no change.
      if (Math.abs(h - c) < 1e-4) continue;
      heights[k] = h;
      if (delta) delta[k] += h - c;
      ks.push(k); dhs.push(h - c);
      if (i < bi0) bi0 = i; if (i > bi1) bi1 = i;
      if (j < bj0) bj0 = j; if (j > bj1) bj1 = j;
    }
  }
  return ks.length ? { ks, dhs, i0: bi0, i1: bi1, j0: bj0, j1: bj1 } : null;
}

/**
 * Paint crater `c`'s ({ x, z, r }, r the scar's reach in m) soft disc into the
 * mask `data` (`size` square, `px` texels a metre, row j at -z), the higher value
 * kept, only within `box` ([i0, i1, j0, j1] texels) when given. Returns its box.
 */
export function paintScar(data, size, px, { x, z, r }, box = null) {
  const ci = x * px, cj = -z * px, rp = r * px;
  const own = [Math.max(0, Math.floor(ci - rp)), Math.min(size - 1, Math.ceil(ci + rp)),
    Math.max(0, Math.floor(cj - rp)), Math.min(size - 1, Math.ceil(cj + rp))];
  const [i0, i1, j0, j1] = box ? [Math.max(own[0], box[0]), Math.min(own[1], box[1]), Math.max(own[2], box[2]), Math.min(own[3], box[3])] : own;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const t = Math.min(1, Math.max(0, (rp - Math.hypot(i + 0.5 - ci, j + 0.5 - cj)) / (rp * 0.45)));
    const v = Math.round(255 * t * t * (3 - 2 * t)), o = j * size + i;
    if (v > data[o]) data[o] = v;
  }
  return own;
}

/** Take crater `gone`'s disc out of the mask again, those in `left` over it kept. */
export function clearScar(data, size, px, gone, left) {
  const box = paintScar(data, size, px, gone);
  for (let j = box[2]; j <= box[3]; j++) data.fill(0, j * size + box[0], j * size + box[1] + 1);
  for (const c of left) paintScar(data, size, px, c, box);
}

/** How far out from a footprint (past `keep`) a crater reaches its full depth, m. */
export const FADE = 12;

/**
 * The keep mask for `dim` x `spacing`: 0 within `keep` m of a footprint
 * (`[minX, maxX, minZn, maxZn]`, zn = -z) or where `wet(k)` says, rising
 * smoothly to 1 over `fade` m (a chamfer distance, as terrain-detail.js).
 */
export function keepMask(dim, s, footprints, wet, keep = 1, fade = FADE) {
  const n = dim + 1, BIG = 1e9;
  const dist = new Float32Array(n * n).fill(BIG);
  for (let k = 0; k < n * n; k++) if (wet(k)) dist[k] = 0;
  for (const [minX, maxX, minZn, maxZn] of footprints ?? []) {
    const a0 = Math.max(0, Math.floor((minX - keep) / s)), a1 = Math.min(dim, Math.ceil((maxX + keep) / s));
    const b0 = Math.max(0, Math.floor((minZn - keep) / s)), b1 = Math.min(dim, Math.ceil((maxZn + keep) / s));
    for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) dist[j * n + i] = 0;
  }
  const D1 = s, D2 = s * Math.SQRT2;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i; let d = dist[k]; if (!d) continue;
    if (i > 0) d = Math.min(d, dist[k - 1] + D1);
    if (j > 0) { d = Math.min(d, dist[k - n] + D1); if (i > 0) d = Math.min(d, dist[k - n - 1] + D2); if (i < n - 1) d = Math.min(d, dist[k - n + 1] + D2); }
    dist[k] = d;
  }
  for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) {
    const k = j * n + i; let d = dist[k]; if (!d) continue;
    if (i < n - 1) d = Math.min(d, dist[k + 1] + D1);
    if (j < n - 1) { d = Math.min(d, dist[k + n] + D1); if (i < n - 1) d = Math.min(d, dist[k + n + 1] + D2); if (i > 0) d = Math.min(d, dist[k + n - 1] + D2); }
    dist[k] = d;
  }
  const allow = new Float32Array(n * n);
  for (let k = 0; k < n * n; k++) {
    const t = Math.min(1, dist[k] / fade);
    allow[k] = t * t * (3 - 2 * t);
  }
  return allow;
}
