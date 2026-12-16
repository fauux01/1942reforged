// The floors of the level's buildings, every storey (local mod, INVENTION,
// for the commander and the fireteams).
//
// The bots' map (nav-grid.js, opened by nav-open.js) holds one height a
// cell: the street, a ruin's floor, a building's ground floor. A soldier on
// Berlin can also climb the stairs of most buildings and shoot from their
// windows, and the owner wanted the bots there, offence and defence both.
//
// This module reads every storey from the collision geometry, inside the
// flags' box (`margin` m round it):
//   * floors: for each 1 m cell, a ray down from over the roofs, then on
//     down through each surface it meets (`layersMax`), keeping every
//     surface a man stands on (normal up past `flatMin`, `headroom` clear);
//   * links: two floors of neighbouring cells within `rise` m of each other
//     (a stair, a ramp, a step) with no wall between them for the soldier's
//     sphere swept at `sweepHeight` over the higher one;
//   * the street: a floor at the ground's height on a free cell of the
//     bots' map; a storey linked to it is reachable, the rest (roofs, rooms
//     with no stairs on the grid) are left out;
//   * posts: a reachable floor indoors (a ceiling over it, or a storey over
//     the street) with a long clear view out at the eye (`view` m) where a
//     wall or a sill stands below it (`sill`): a window, or a doorway on an
//     upper floor. Kept `postSpacing` m apart, the best views first.
// A post carries its path: the floors from the nearest street floor to it,
// in order, which the soldier walks with his own steering (soldier-brain.js
// 'post'); the stairs are the body's to climb, as for a player.

export const FLOORS = {
  margin: 120,
  /** Only cells within this of a flag are read (a desert map's box is
   *  kilometres across; the fighting for a flag is round it). */
  flagReach: 160,
  probeAbove: 40,
  layersMax: 10,
  flatMin: 0.7,
  headroom: 1.75,
  rise: 0.95,
  sweepHeight: 1.1,
  kneeHeight: 0.45,
  headHeight: 1.6,
  sweepRadius: 0.3,
  /** A floor this far over the ground is a storey. */
  storey: 2.0,
  /** A floor within this of the ground on a free cell is the street. */
  street: 1.2,
  /** A ceiling within this over a floor makes it indoors. */
  ceiling: 6,
  eye: 1.45,
  sill: 0.6,
  sillReach: 1.6,
  view: 30,
  postSpacing: 3.5,
  postsMax: 600,
  /** A post's path keeps a point every `pathEvery` floors, and every turn. */
  pathEvery: 3,
  /** What a post sees (`post.sight`, [x, z] points): along each of its
   *  views, level at the eye every `sightStep` m to `sightMax` m, and from an
   *  upper floor down into the street at these pitches (degrees). */
  sightStep: 8,
  sightMax: 150,
  sightPitches: [-8, -18, -32],
};

/** The ground a post sees, as [x, z] points: along each view at the eye,
 *  every `sightStep` m as far as the line is clear, and from an upper floor
 *  where rays pitched down meet the ground. */
function sightOf(collider, x, ey, z, dirs, upper, o) {
  const pts = [];
  for (const [dx, dz] of dirs) {
    const hit = collider.cast(x, ey, z, dx, 0, dz, o.sightMax, -1);
    const far = hit ? hit.t : o.sightMax;
    for (let d = o.sightStep; d <= far; d += o.sightStep) pts.push([x + dx * d, z + dz * d]);
    if (!upper) continue;
    for (const deg of o.sightPitches) {
      const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      const h = collider.cast(x, ey, z, dx * c, s, dz * c, o.sightMax, -1);
      if (h && h.t > 3) pts.push([x + dx * c * h.t, z + dz * c * h.t]);
    }
  }
  return pts;
}

const DIRS8 = [[1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]];

/**
 * Build the floor graph. `collider` needs `cast` and `surfaceHeight`, and
 * `sweepSphere` for the links (without it every rise-legal pair links);
 * `isFree(x, z)` is the bots' map. Returns null without a collider.
 */
/** `on: false` (from the console) reads every high floor as a storey again,
 *  a bridge's deck too, for an A/B (features/bot-bridges). */
export const FLOORS_DECK = { on: true };

export function buildFloorGraph(collider, isFree, flags, opts = {}) {
  const o = { ...FLOORS, ...opts };
  if (!collider?.cast || !flags?.length) return null;
  const started = Date.now();
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const f of flags) {
    const p = f.position;
    if (!p) continue;
    x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]);
  }
  if (!(x0 < Infinity)) return null;
  x0 = Math.floor(x0 - o.margin); z0 = Math.floor(z0 - o.margin);
  const W = Math.ceil(x1 + o.margin - x0), H = Math.ceil(z1 + o.margin - z0);
  const ground = (x, z) => collider.surfaceHeight?.(x, z) ?? 0;
  const fps = flags.filter(f => f.position).map(f => [f.position[0], f.position[2]]);
  const reach2 = o.flagReach * o.flagReach;
  const nearFlag = (x, z) => fps.some(([fx, fz]) => (fx - x) ** 2 + (fz - z) ** 2 <= reach2);

  // --- floors ---
  const xs = [], ys = [], zs = [], ths = [], cells = [];
  const first = new Int32Array(W * H + 1);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const c = j * W + i;
      first[c] = ys.length;
      const x = x0 + i + 0.5, z = z0 + j + 0.5;
      if (!nearFlag(x, z)) continue;
      const th = ground(x, z);
      if (!Number.isFinite(th)) continue;
      let y = th + o.probeAbove;
      for (let k = 0; k < o.layersMax; k++) {
        const hit = collider.cast(x, y, z, 0, -1, 0, y - (th - 1.5), -1);
        if (!hit) break;
        const fy = y - hit.t;
        if ((hit.ny ?? 1) > o.flatMin && !collider.cast(x, fy + 0.15, z, 0, 1, 0, o.headroom, -1)) {
          xs.push(x); ys.push(fy); zs.push(z); ths.push(th); cells.push(c);
        }
        if (fy < th - 1) break;
        y = fy - 0.08;
      }
    }
  }
  first[W * H] = ys.length;
  const N = ys.length;

  // --- links (4-connected, both ways) ---
  const adj = Array.from({ length: N }, () => []);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const c = j * W + i;
      for (const [di, dj] of [[1, 0], [0, 1]]) {
        if (i + di >= W || j + dj >= H) continue;
        const n = (j + dj) * W + i + di;
        for (let a = first[c]; a < first[c + 1]; a++) {
          for (let b = first[n]; b < first[n + 1]; b++) {
            if (Math.abs(ys[a] - ys[b]) > o.rise) continue;
            if (collider.sweepSphere) {
              // Knee, chest and head: a doorway or a stair, not a window
              // (a window's sill is under the chest).
              let barred = false;
              for (const hgt of [o.kneeHeight, o.sweepHeight, o.headHeight]) {
                const hit = collider.sweepSphere(xs[a], Math.max(ys[a], ys[b]) + hgt, zs[a], di, 0, dj, 1, o.sweepRadius, -1, true);
                if (hit && hit.t < 1) { barred = true; break; }
              }
              if (barred) continue;
            }
            adj[a].push(b); adj[b].push(a);
          }
        }
      }
    }
  }

  // --- the street, and what reaches it (a flood from every street floor) ---
  const street = new Uint8Array(N);
  const dist = new Int32Array(N).fill(-1);
  const toStreet = new Int32Array(N).fill(-1);
  const queue = new Int32Array(N);
  let qh = 0, qt = 0;
  for (let k = 0; k < N; k++) {
    // Geometry opens walkable interiors too. Only seed the exit flood
    // outside, so ground-floor rooms get a route through a full-height gap.
    if (Math.abs(ys[k] - ths[k]) >= o.street || !isFree?.(xs[k], zs[k])) continue;
    if (collider.cast(xs[k], ys[k] + 0.2, zs[k], 0, 1, 0, o.ceiling, -1)) continue;
    street[k] = 1; dist[k] = 0; queue[qt++] = k;
  }
  while (qh < qt) {
    const k = queue[qh++];
    for (const n of adj[k]) if (dist[n] < 0) { dist[n] = dist[k] + 1; toStreet[n] = k; queue[qt++] = n; }
  }

  // `upstairs`, per floor: 0 not asked yet, 1 a storey, 2 a deck.
  const storeyMemo = new Uint8Array(N);

  // --- posts ---
  const cands = [];
  for (let k = 0; k < N; k++) {
    if (dist[k] <= 0) continue;   // unreachable, or the street itself
    const upper = ys[k] - ths[k] > o.storey;
    const roofed = !!collider.cast(xs[k], ys[k] + 0.2, zs[k], 0, 1, 0, o.ceiling, -1);
    if (!upper && !roofed) continue;
    const eye = ys[k] + o.eye;
    let views = 0, dx = 0, dz = 0;
    const dirs = [];
    for (const [ex, ez] of DIRS8) {
      if (collider.cast(xs[k], eye, zs[k], ex, 0, ez, o.view, -1)) continue;
      const low = collider.cast(xs[k], ys[k] + o.sill, zs[k], ex, 0, ez, o.sillReach, -1);
      if (!low && !upper) continue;
      views++; dx += ex; dz += ez; dirs.push([ex, ez]);
    }
    if (!views) continue;
    const n = Math.hypot(dx, dz) || 1;
    cands.push({ k, score: views + (upper ? 2 : 0) + Math.min(3, (ys[k] - ths[k]) / 3), face: [dx / n, dz / n], views, upper, dirs });
  }
  cands.sort((a, b) => b.score - a.score);
  const posts = [];
  const sp2 = o.postSpacing * o.postSpacing;
  for (const c of cands) {
    if (posts.length >= o.postsMax) break;
    const k = c.k;
    if (posts.some(p => (p.x - xs[k]) ** 2 + (p.z - zs[k]) ** 2 < sp2 && Math.abs(p.y - ys[k]) < 2)) continue;
    posts.push({ id: posts.length, node: k, x: xs[k], y: ys[k], z: zs[k], face: c.face, views: c.views, upper: c.upper,
                 height: ys[k] - ths[k], depth: dist[k], sight: sightOf(collider, xs[k], ys[k] + o.eye, zs[k], c.dirs, c.upper, o) });
  }

  /** A chain of floors as the points a man steers by: every turn, every
   *  rise, every `pathEvery`-th floor and the last (the first is his own). */
  const simplify = (chain) => {
    const pts = [];
    for (let m = 1; m < chain.length; m++) {
      const k = chain[m], prev = chain[m - 1], next = chain[m + 1];
      const turn = next !== undefined && (xs[next] - xs[k] !== xs[k] - xs[prev] || zs[next] - zs[k] !== zs[k] - zs[prev]);
      const climb = next !== undefined && Math.abs(ys[next] - ys[k]) > 0.15;
      if (m === chain.length - 1 || turn || climb || m % o.pathEvery === 0) pts.push([xs[k], ys[k], zs[k]]);
    }
    return pts;
  };

  const graph = {
    nodes: N, posts, ms: Date.now() - started,
    reachable: dist.reduce((s, d) => s + (d > 0 ? 1 : 0), 0),
    upperReachable: (() => { let s = 0; for (let k = 0; k < N; k++) if (dist[k] > 0 && ys[k] - ths[k] > o.storey) s++; return s; })(),
    /** The walk from the street to a post: `{ entry: [x, y, z], points: [[x, y, z]...] }`. */
    pathTo(post) {
      if (post._path !== undefined) return post._path;
      const chain = [];
      for (let k = post.node; k >= 0; k = toStreet[k]) chain.push(k);
      chain.reverse();   // street first
      if (!chain.length || !street[chain[0]]) { post._path = null; return null; }
      const e = chain[0];
      post._path = { entry: [xs[e], ys[e], zs[e]], points: simplify(chain) };
      return post._path;
    },
    /** A clear line from the post's eye to `p` ([x, y, z]); a hit within
     *  `slack` m short of it counts as seeing it (the ground at a man's
     *  feet). Cached per post and point. */
    sees(post, p, slack = 2) {
      const key = `${Math.round(p[0])},${Math.round(p[1])},${Math.round(p[2])}`;
      const memo = post._sees ??= new Map();
      if (memo.has(key)) return memo.get(key);
      const ex = post.x, ey = post.y + o.eye, ez = post.z;
      const dx = p[0] - ex, dy = p[1] - ey, dz = p[2] - ez, d = Math.hypot(dx, dy, dz) || 1;
      const hit = collider.cast(ex, ey, ez, dx / d, dy / d, dz / d, d, -1);
      const ok = !hit || hit.t > d - slack;
      memo.set(key, ok);
      return ok;
    },
    /** The floor a man at `p` ([x, y, z]) stands on: a node of his cell
     *  within `slack` m of his feet, or -1. */
    nodeAt(p, slack = 1.0) {
      const i0 = Math.floor(p[0] - x0), j0 = Math.floor(p[2] - z0);
      // His own cell, then (on a stair, between two treads) the cells round
      // it, then his own cell with more slack.
      const tries = [[0, 0, slack], [1, 0, slack], [-1, 0, slack], [0, 1, slack], [0, -1, slack], [0, 0, slack * 1.6]];
      for (const [di, dj, sl] of tries) {
        const i = i0 + di, j = j0 + dj;
        if (i < 0 || j < 0 || i >= W || j >= H) continue;
        const c = j * W + i;
        let best = -1, bd = sl;
        for (let k = first[c]; k < first[c + 1]; k++) { const d = Math.abs(ys[k] - p[1]); if (d <= bd) { bd = d; best = k; } }
        if (best >= 0) return best;
      }
      return -1;
    },
    /** Whether a man at `p` is in a building (on a floor that is not the
     *  street), so a post's walk should start from him, not from its door. */
    inside(p) {
      const k = this.nodeAt(p);
      return k >= 0 && !street[k];
    },
    /** On a storey (`storey` m or more over the ground), not the street:
     *  under a ceiling (a room), or over a cell the bots' map shuts (a roof
     *  on a building's footprint). A floor high over the ground under open
     *  sky on an open cell is a bridge's deck over a river or a gully: the
     *  ground under it is the river bed. Read as a storey, a man halfway
     *  over the water was walked "down the stairs" (soldier-brain.js
     *  `climbDown`) back to the bank he came from, came on again, and the
     *  infantry never crossed a bridge on any map (features/bot-bridges). */
    upstairs(p) {
      const k = this.nodeAt(p);
      if (k < 0 || !(ys[k] - ths[k] > o.storey)) return false;
      if (!FLOORS_DECK.on) return true;
      let s = storeyMemo[k];
      if (s === 0) {
        const roofed = !!collider.cast(xs[k], ys[k] + 0.2, zs[k], 0, 1, 0, o.ceiling, -1);
        s = storeyMemo[k] = roofed || !(isFree?.(xs[k], zs[k]) ?? true) ? 1 : 2;
      }
      return s === 1;
    },
    /** The way down from a man upstairs (`p`) to the nearest street floor:
     *  the points he steers by, or null. The flood from the street at the
     *  build left every reachable floor its next floor toward it
     *  (`toStreet`); a search of its own from him ran out of nodes in
     *  Berlin's joined-up buildings and he went out of the window instead. */
    exitPath(p) {
      const s = this.nodeAt(p);
      if (s < 0 || dist[s] <= 0) return null;
      const chain = [];
      for (let k = s; k >= 0; k = street[k] ? -1 : toStreet[k]) chain.push(k);
      return chain.length > 1 && street[chain[chain.length - 1]] ? simplify(chain) : null;
    },
    /** The walk from a man already in a building (`p`) to a post, over the
     *  floors (`maxNodes` searched at most): `{ entry: p, points }`, or null. */
    pathFrom(p, post, maxNodes = 80000) {
      const s = this.nodeAt(p);
      if (s < 0) return null;
      const prev = new Map([[s, -1]]);
      const q = [s];
      for (let h = 0; h < q.length && q.length < maxNodes; h++) {
        const k = q[h];
        if (k === post.node) break;
        for (const n of adj[k]) if (!prev.has(n)) { prev.set(n, k); q.push(n); }
      }
      if (!prev.has(post.node)) return null;
      const chain = [];
      for (let k = post.node; k !== -1; k = prev.get(k)) chain.push(k);
      chain.reverse();
      return { entry: [p[0], p[1], p[2]], points: simplify(chain) };
    },
    /** How much of `zone` (a `zoneOf` cell set) the post sees: its sight
     *  points in the zone's cells. */
    covers(post, zone, maxD = Infinity) {
      let n = 0;
      for (const [x, z] of post.sight) if ((x - post.x) ** 2 + (z - post.z) ** 2 <= maxD * maxD && zone.has(zoneKey(x, z))) n++;
      return n;
    },
    /** Up to `n` points to sweep the gun over, [x, z] each: what the post
     *  sees of `zone` within `maxD` m, ordered by bearing from it and taken
     *  at even steps across that arc; [] when it sees none of it. */
    lookPoints(post, zone, maxD = Infinity, n = 4) {
      const pts = [];
      for (const [x, z] of post.sight) {
        if ((x - post.x) ** 2 + (z - post.z) ** 2 > maxD * maxD || !zone.has(zoneKey(x, z))) continue;
        pts.push({ x, z, a: Math.atan2(x - post.x, z - post.z) });
      }
      if (!pts.length) return [];
      // Bearings unwrapped round the post's own facing, so an arc across
      // south (+-pi) sorts in one piece.
      const f = Math.atan2(post.face[0], post.face[1]);
      for (const p of pts) p.a = ((p.a - f + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
      pts.sort((a, b) => a.a - b.a);
      const out = [];
      const k = Math.min(n, pts.length);
      for (let i = 0; i < k; i++) { const p = pts[Math.round((i + 0.5) / k * (pts.length - 1))]; out.push([p.x, p.z]); }
      return out;
    },
    /** Posts within `r` m of (x, z), facing within `cosMin` of the way to
     *  `toward` ([x, z], or null for any), free of `taken`. */
    postsNear(x, z, r, toward = null, cosMin = 0.3, taken = null) {
      const out = [];
      for (const p of posts) {
        if (taken?.has(p.id)) continue;
        const d = Math.hypot(p.x - x, p.z - z);
        if (d > r) continue;
        if (toward) {
          const tx = toward[0] - p.x, tz = toward[1] - p.z, tn = Math.hypot(tx, tz) || 1;
          if ((tx * p.face[0] + tz * p.face[1]) / tn < cosMin) continue;
        }
        out.push(p);
      }
      return out;
    },
  };
  return graph;
}

/** A zone for `covers`: the `ZONE_CELL` m cells within `pad` m of each of
 *  `points` ([x, z]). */
export const ZONE_CELL = 6;
const zoneKey = (x, z) => `${Math.floor(x / ZONE_CELL)},${Math.floor(z / ZONE_CELL)}`;
export function zoneOf(points, pad = 6) {
  const set = new Set();
  const r = Math.ceil(pad / ZONE_CELL);
  for (const [x, z] of points) {
    const i = Math.floor(x / ZONE_CELL), j = Math.floor(z / ZONE_CELL);
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) set.add(`${i + di},${j + dj}`);
  }
  return set;
}
