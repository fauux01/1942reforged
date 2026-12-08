// Opening the bots' infantry map where the level's own geometry lets a man
// walk (local mod, INVENTION, for the commander and the fireteams).
//
// The map the bots plan on is the level's baked search map (`Infantry1`), the
// one BF1942's own bots used. It paints far more blocked than a player finds:
// on Berlin the alley behind the Soviet spawn, the gaps between buildings and
// the rubble a man jumps over are all walls to it, so every Soviet walked the
// same two streets (the owner traced half a dozen routes he could walk and
// the bots never took).
//
// For each blocked cell inside the box round the level's flags this asks the
// collider what is there:
//   * the first surface under the open sky: a ray down from `probeAbove` m
//     over the map's height for the cell; it must be at most `stepMax` m
//     above that height (a step, a kerb, rubble a man jumps) and no more
//     than `dropMax` under it (a ray that starts inside a building meets
//     nothing of its walls, so the probe starts over the roofs: a roof is
//     the first thing met there, and the cell stays shut);
//   * room to stand: nothing within `headroom` m over the floor;
//   * no wall at his side: four short rays at `sideHeight` over the floor,
//     none meeting anything within `sideClear` m.
// A cell that passes is opened, with the floor as its height. The alleys,
// the gaps between buildings, rubble and low walls open, and (`interiors`)
// the ground floors of buildings with a roof: the probe goes on down through
// the roof and the floors over it. Upper floors stay off this map (it has
// one height a cell).
//
// It runs once a level (cached on the collider) and only when the referee is
// asked for it (`env.openNav`): the engine's own bots keep the engine's map.

export const NAV_OPEN = {
  margin: 120,
  /** The floor probe comes from this far over the map's height: under open
   *  sky it meets the ground or the rubble first, over a building its roof. */
  probeAbove: 40,
  stepMax: 1.1,
  dropMax: 0.6,
  /** Probe on down through roofs and upper floors to a ground floor, at
   *  most `layersMax` surfaces deep. */
  interiors: true,
  layersMax: 8,
  /** A step into or inside a building is swept at the knee and the head as
   *  well as the chest: only a door lets a man through. */
  doorKnee: 0.45,
  doorHead: 1.6,
  headroom: 1.75,
  sideHeight: 1.0,
  sideClear: 0.35,
  /** The soldier sweep's height over the floor, reach and radius. */
  sweepHeight: 1.1,
  sweepReach: 0.15,
  sweepRadius: 0.3,
  /** Shut round barbed wire, metres. */
  wireMargin: 1,
};

/** The paint a wire cell gets (any blocked code: the searches test `!== free`). */
const WIRE = 4;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * Open `nav`'s blocked cells the geometry says a man can stand in, inside the
 * flags' box. Returns `{ opened, tested, ms }`.
 */
export function openNavByGeometry(nav, collider, flags, opts = {}) {
  const o = { ...NAV_OPEN, ...opts };
  if (!nav || !collider?.cast || !flags?.length) return { opened: 0, tested: 0, ms: 0 };
  const started = Date.now();
  const cs = nav.cellSize;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const f of flags) {
    if (!f.position) continue;
    x0 = Math.min(x0, f.position[0]); x1 = Math.max(x1, f.position[0]);
    z0 = Math.min(z0, f.position[2]); z1 = Math.max(z1, f.position[2]);
  }
  if (!(x0 < Infinity)) return { opened: 0, tested: 0, ms: 0 };
  x0 -= o.margin; x1 += o.margin; z0 -= o.margin; z1 += o.margin;
  const gx0 = Math.max(0, Math.floor(x0 / cs)), gx1 = Math.min(nav.width - 1, Math.floor(x1 / cs));
  const gz0 = Math.max(0, Math.floor(-z1 / cs)), gz1 = Math.min(nav.height - 1, Math.floor(-z0 / cs));
  const water = collider.waterLevel;
  // The engine's paint, kept for its strategic routes (nav-search.js
  // `pixelBlocked`): its regions' floods are built for it, and on the opened
  // map they failed every long route.
  nav.strategicBlocked ??= nav.blocked.slice();
  let opened = 0, tested = 0;
  const free = 0;
  const open = [];
  /** The cells opened under a roof (a building's ground floor). */
  const interior = new Set();
  for (let gz = gz0; gz <= gz1; gz++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      const i = gz * nav.width + gx;
      if (nav.blocked[i] === free) continue;
      tested++;
      const x = (gx + 0.5) * cs, z = -(gz + 0.5) * cs;
      const h = nav.heights[i];
      if (!Number.isFinite(h)) continue;
      // The first surface down from over the roofs, and, under a roof or an
      // upper floor (`interiors`), on down through it to a floor at street
      // level: a building's ground floor, not only the roofless ruins'. A
      // room no door reaches is shut again by the flood below.
      let py = h + o.probeAbove, floor = NaN, roofed = false;
      for (let k = 0; k < (o.interiors ? o.layersMax : 1); k++) {
        const down = collider.cast(x, py, z, 0, -1, 0, py - (h - o.dropMax - 0.5), -1);
        if (!down) break;
        const fy = py - down.t;
        if (fy - h <= o.stepMax && h - fy <= o.dropMax) { floor = fy; roofed = k > 0; break; }
        if (fy < h - o.dropMax) break;
        py = fy - 0.08;
      }
      if (!Number.isFinite(floor)) continue;
      if (Number.isFinite(water) && floor < water) continue;
      if (collider.cast(x, floor + 0.15, z, 0, 1, 0, o.headroom, -1)) continue;
      const y = floor + o.sideHeight;
      if (collider.cast(x, y, z, 1, 0, 0, o.sideClear, -1) || collider.cast(x, y, z, -1, 0, 0, o.sideClear, -1)
          || collider.cast(x, y, z, 0, 0, 1, o.sideClear, -1) || collider.cast(x, y, z, 0, 0, -1, o.sideClear, -1)) continue;
      // The soldier's own test: a ray passes through a one-sided wall from
      // its back, the soldier's sphere sweep (soldier-resolve.js) does not.
      // Swept at his chest, `sweepReach` m each way, with his radius: a cell
      // a wall stands in or against stays shut (rubble under the chest does
      // not stop it: he jumps that).
      if (collider.sweepSphere) {
        let wall = false;
        for (const hgt of [o.sweepHeight]) {
          const sy = floor + hgt;
          for (const [dx, dz] of DIRS) {
            const hit = collider.sweepSphere(x, sy, z, dx, 0, dz, o.sweepReach, o.sweepRadius, -1, true);
            if (hit && hit.t < o.sweepReach) { wall = true; break; }
          }
          if (wall) break;
        }
        if (wall) continue;
      }
      open.push(i, floor);
      if (roofed) interior.add(i);
    }
  }
  // Barbed wire: every cell in the box whose first surface from above is an
  // `Obstacle` (collider `obstacleAt`), and `wireMargin` m round it, is shut,
  // free on the engine's map or not: men walked into the wire and died on it.
  const wire = [];
  if (collider.obstacleAt) {
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
      const i = gz * nav.width + gx;
      const h = nav.heights[i];
      if (!Number.isFinite(h)) continue;
      const x = (gx + 0.5) * cs, z = -(gz + 0.5) * cs;
      const hit = collider.cast(x, h + 3, z, 0, -1, 0, 4, -1);
      if (hit && collider.obstacleAt(hit) >= 0) wire.push(gx, gz);
    }
  }
  // Applied after the scan, so a cell's test never reads a neighbour opened
  // a moment before.
  for (let k = 0; k < open.length; k += 2) {
    const i = open[k];
    nav.blocked[i] = free;
    nav.heights[i] = open[k + 1];
    if (nav.normalY) nav.normalY[i] = 1;
    opened++;
  }
  // ...and every cell under a wire object's own meshes (their boxes in the
  // world), which the rays at cell centres mostly slip between.
  for (const node of collider.statics?.obstacleNodes ?? []) {
    for (const [ax, bx, az, bz] of wireBoxesOf(node)) {
      for (let gz = Math.floor(-bz / cs); gz <= Math.floor(-az / cs); gz++) {
        for (let gx = Math.floor(ax / cs); gx <= Math.floor(bx / cs); gx++) wire.push(gx, gz);
      }
    }
  }
  // The step between two open cells, one of them opened here: the soldier's
  // sphere swept at his chest from one centre to the other, and the floors no
  // more than `stepMax` apart. Berlin's ruins have no roofs, so their rooms
  // open; a cell test alone left the two cells either side of a thin wall
  // open and the bots planned through it and stood against it all match.
  // Where the step is barred, the opened cell (both, if both were) is shut.
  if (collider.sweepSphere) {
    const shut = [];
    const isOpened = i => nav.blocked[i] === free && nav.strategicBlocked[i] !== free;
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
      const a = gz * nav.width + gx;
      if (nav.blocked[a] !== free) continue;
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        const nx = gx + dx, nz = gz + dz;
        if (nx > gx1 || nz > gz1) continue;
        const b = nz * nav.width + nx;
        if (nav.blocked[b] !== free) continue;
        const oa = isOpened(a), ob = isOpened(b);
        if (!oa && !ob) continue;
        const ha = nav.heights[a], hb = nav.heights[b];
        let barred = Math.abs(ha - hb) > o.stepMax;
        if (!barred) {
          // At the chest; and into or inside a building at the knee and the
          // head too: a door, not a window. A window's sill is under the
          // chest, so the chest's sweep alone took it for a door, and a third
          // of the Soviets on Berlin queued at a ground-floor window behind
          // their spawn on a lane through it (the owner's play test).
          const inside = interior.has(a) || interior.has(b);
          for (const hgt of inside ? [o.sweepHeight, o.doorKnee, o.doorHead] : [o.sweepHeight]) {
            const hit = collider.sweepSphere((gx + 0.5) * cs, Math.max(ha, hb) + hgt, -(gz + 0.5) * cs,
              dx, 0, -dz, cs, o.sweepRadius, -1, true);
            if (hit && hit.t < cs) { barred = true; break; }
          }
        }
        if (!barred) continue;
        if (oa) shut.push(a);
        if (ob) shut.push(b);
      }
    }
    for (const i of shut) if (nav.blocked[i] === free) { nav.blocked[i] = WIRE; opened--; }
  }
  // Only what joins the engine's own free ground: a pocket the scan opened
  // that no open cell reaches (a room with no door, ground behind a low
  // wall) is shut again, or the bots planned into it and stood at its edge.
  {
    const W = gx1 - gx0 + 1, H = gz1 - gz0 + 1;
    const seen = new Uint8Array(W * H);
    const q = new Int32Array(W * H);
    let h = 0, t = 0;
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
      const i = gz * nav.width + gx;
      if (nav.strategicBlocked[i] === free && nav.blocked[i] === free) { const l = (gz - gz0) * W + (gx - gx0); seen[l] = 1; q[t++] = l; }
    }
    while (h < t) {
      const l = q[h++];
      const lx = l % W, lz = (l - lx) / W;
      for (const [dx, dz] of DIRS) {
        const nx = lx + dx, nz = lz + dz;
        if (nx < 0 || nz < 0 || nx >= W || nz >= H) continue;
        const nl = nz * W + nx;
        if (seen[nl]) continue;
        if (nav.blocked[(nz + gz0) * nav.width + (nx + gx0)] !== free) continue;
        seen[nl] = 1; q[t++] = nl;
      }
    }
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
      const i = gz * nav.width + gx;
      const l = (gz - gz0) * W + (gx - gx0);
      if (!seen[l] && nav.blocked[i] === free && nav.strategicBlocked[i] !== free) { nav.blocked[i] = WIRE; opened--; }
    }
  }
  const m = Math.ceil(o.wireMargin / cs);
  let wired = 0;
  for (let k = 0; k < wire.length; k += 2) {
    for (let dz = -m; dz <= m; dz++) for (let dx = -m; dx <= m; dx++) {
      const gx = wire[k] + dx, gz = wire[k + 1] + dz;
      if (gx < 0 || gz < 0 || gx >= nav.width || gz >= nav.height) continue;
      const i = gz * nav.width + gx;
      if (nav.blocked[i] === free) { nav.blocked[i] = WIRE; wired++; }
    }
  }
  // Caches built on the old paint.
  delete nav._levels;
  return { opened, tested, wired, ms: Date.now() - started };
}

/** A tactical bot still wedged after backing off (bot-route.js): the cell he
 *  is trying to walk into, `ahead` m on, is shut on the map every bot uses,
 *  if the engine's own paint had it shut (it was opened here, wrongly). */
export function closeOpenedCell(nav, x, z) {
  if (!nav?.strategicBlocked) return false;
  const gx = Math.floor(x / nav.cellSize), gz = Math.floor(-z / nav.cellSize);
  if (gx < 0 || gz < 0 || gx >= nav.width || gz >= nav.height) return false;
  const i = gz * nav.width + gx;
  if (nav.blocked[i] !== 0 || nav.strategicBlocked[i] === 0) return false;
  nav.blocked[i] = WIRE;
  delete nav._levels;
  return true;
}

/**
 * A wire object's meshes as world boxes on the ground, `[[minX, maxX, minZ,
 * maxZ], ...]`. A copy of the collider made elsewhere (ai-transfer.js: the
 * bots' AI worker) carries them on its node's stand-in (`wireBoxes`), as it
 * has no scene to walk.
 */
export function wireBoxesOf(node) {
  if (node?.wireBoxes) return node.wireBoxes;
  const out = [];
  node?.updateMatrixWorld?.(true);
  node?.traverse?.(obj => {
    const g = obj.geometry;
    if (!g) return;
    if (!g.boundingBox) g.computeBoundingBox?.();
    const b = g.boundingBox;
    if (!b) return;
    const e = obj.matrixWorld.elements;
    let ax = Infinity, bx = -Infinity, az = Infinity, bz = -Infinity;
    for (const X of [b.min.x, b.max.x]) for (const Y of [b.min.y, b.max.y]) for (const Z of [b.min.z, b.max.z]) {
      const wx = e[0] * X + e[4] * Y + e[8] * Z + e[12], wz = e[2] * X + e[6] * Y + e[10] * Z + e[14];
      ax = Math.min(ax, wx); bx = Math.max(bx, wx); az = Math.min(az, wz); bz = Math.max(bz, wz);
    }
    out.push([ax, bx, az, bz]);
  });
  return out;
}
