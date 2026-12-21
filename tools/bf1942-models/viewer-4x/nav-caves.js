// The bots' way through a level's caves (local mod, INVENTION, features/gavutu-tanambogo "Bots").
//
// The bots' map (nav-grid.js) holds one height a cell, and over a cave that is the hill's: a hall under Hill 148
// on Gavutu, with its flag, was a place no route reached (a man ordered there stood on the hilltop 16 m over the
// flag), and a man spawned in it had no route out. The level writes its caves' own graph (`scene.json` `caves`,
// bake_gavutu.py `cave_routes`): each tunnel's floor line, each hall's floor and radius, each portal's face and the
// open ground past its trench (`out`). This reads it:
//   * `inside(p)`: a point on a tunnel's floor or in a hall;
//   * `goalIn(p)`: a goal that is a hall: on its floor, or anywhere in the hall's circle (an order's point carries
//     the hill's height over it, not the floor's);
//   * `plan(from, to)`: the points a man walks with his own steering: from in a cave, along the floor lines to the
//     hall `to` is in, or to the portal best for an outside `to` and out onto its apron; from outside, null (his
//     route on the map takes him to `entry(from, to)`, the apron to go in by, first).
// soldier-brain.js `legsTo` asks this before every move.

const NEAR_LINE = 2.4;   // m from a floor line, horizontally, that is still in its tunnel
const NEAR_FLOOR = 2.6;  // m over or under the floor that is still in the tunnel or hall
const SNAP = 0.75;       // m: line ends this close are one node

/** `caves` the scene's `caves` list (or null). Returns null when the level has none. */
export function buildCaveRoutes(caves) {
  if (!Array.isArray(caves) || !caves.length) return null;
  const pts = [], adj = [], halls = [], mouths = [];
  const node = p => {
    for (let i = 0; i < pts.length; i++) if (Math.hypot(pts[i][0] - p[0], pts[i][1] - p[1], pts[i][2] - p[2]) < SNAP) return i;
    pts.push(p); adj.push([]); return pts.length - 1;
  };
  const link = (a, b) => {
    if (a === b) return;
    const d = Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1], pts[a][2] - pts[b][2]);
    adj[a].push([b, d]); adj[b].push([a, d]);
  };
  const segs = [];
  for (const cave of caves) {
    for (const line of cave.lines ?? []) {
      let prev = -1;
      for (const p of line) {
        const k = node(p);
        if (prev >= 0) { link(prev, k); segs.push([prev, k]); }
        prev = k;
      }
    }
    for (const [x, y, z, r] of cave.halls ?? []) halls.push({ p: [x, y, z], r, k: node([x, y, z]), flag: cave.flag ?? null });
    for (const m of cave.mouths ?? []) mouths.push({ name: m.name, face: m.face, out: m.out, k: node(m.face) });
  }
  // A hall's own floor joins every line that ends inside it.
  for (const h of halls) for (let i = 0; i < pts.length; i++) {
    if (i !== h.k && Math.hypot(pts[i][0] - h.p[0], pts[i][2] - h.p[2]) < h.r && Math.abs(pts[i][1] - h.p[1]) < NEAR_FLOOR) link(h.k, i);
  }

  const hallAt = (p, anyHeight) => halls.find(h => Math.hypot(p[0] - h.p[0], p[2] - h.p[2]) < h.r
    && (anyHeight || Math.abs(p[1] - h.p[1]) < NEAR_FLOOR + 2)) ?? null;
  /** The nearest floor-line point under `p` and how far (horizontally), or null off every tunnel. */
  const onLine = p => {
    let best = null, bd = NEAR_LINE;
    for (const [a, b] of segs) {
      const A = pts[a], B = pts[b];
      const ux = B[0] - A[0], uz = B[2] - A[2], L2 = ux * ux + uz * uz || 1;
      const t = Math.max(0, Math.min(1, ((p[0] - A[0]) * ux + (p[2] - A[2]) * uz) / L2));
      const x = A[0] + ux * t, z = A[2] + uz * t, y = A[1] + (B[1] - A[1]) * t;
      const d = Math.hypot(p[0] - x, p[2] - z);
      if (d < bd && Math.abs(p[1] - y) < NEAR_FLOOR) { bd = d; best = { k: t < 0.5 ? a : b, d }; }
    }
    return best;
  };
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const q of pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]); }
  const near = p => p[0] > x0 - 20 && p[0] < x1 + 20 && p[2] > z0 - 20 && p[2] < z1 + 20;
  const inside = p => near(p) && (!!hallAt(p, false) || !!onLine(p));
  const nearestNode = p => {
    const h = hallAt(p, false);
    if (h) return h.k;
    return onLine(p)?.k ?? -1;
  };
  /** Dijkstra over the floor graph; the node list from `a` to `b`, or null. */
  const search = (a, b) => {
    const n = pts.length, dist = new Float64Array(n).fill(Infinity), from = new Int32Array(n).fill(-1), done = new Uint8Array(n);
    dist[a] = 0;
    for (;;) {
      let u = -1, best = Infinity;
      for (let i = 0; i < n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
      if (u < 0) return null;
      if (u === b) break;
      done[u] = 1;
      for (const [v, w] of adj[u]) if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; from[v] = u; }
    }
    const out = [];
    for (let k = b; k >= 0; k = from[k]) out.unshift(k);
    return { nodes: out, length: dist[b] };
  };
  const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
  /** The portal to go in or come out by, for a man at `outside` and a node `k` in the cave: least walk in all. */
  const bestMouth = (outside, k) => {
    let best = null;
    for (const m of mouths) {
      const r = search(m.k, k);
      if (!r) continue;
      const cost = flat(outside, m.out) + r.length;
      if (!best || cost < best.cost) best = { m, r, cost };
    }
    return best;
  };
  return {
    halls, mouths,
    inside,
    /** The hall a goal names: on its floor, or (an order's point) anywhere in its circle. */
    goalIn: p => (near(p) ? hallAt(p, true) : null),
    /** From outside to a goal in a hall: the apron to go in by. */
    entry(from, to) {
      const h = hallAt(to, true);
      return h ? bestMouth(from, h.k)?.m ?? null : null;
    },
    /** From the portal `m` (or, inside, from `from`) to `to`: the points to walk, the last on `to`'s floor or on an
     *  apron outside. Null when the graph has no way. */
    plan(from, to, m = null) {
      const start = m ? m.k : nearestNode(from);
      if (start < 0) return null;
      const h = hallAt(to, true);
      if (h) {
        const r = search(start, h.k);
        if (!r) return null;
        const path = r.nodes.map(i => pts[i]);
        if (m) path.unshift(m.out);
        return path;
      }
      const b = bestMouth(to, start);
      if (!b) return null;
      return [...b.r.nodes.reverse().map(i => pts[i]), b.m.out];
    },
  };
}
