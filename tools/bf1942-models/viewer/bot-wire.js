// Barbed wire as a wall for the bots (local mod, INVENTION).
//
// Wire is the level's `Obstacle` class (body-statics.js): a soldier walks
// into it and it hurts him. The bots' map shuts the cells under it
// (nav-open.js), but a man's last step is not always a route's: the close
// fight's side steps, a run to cover, a detour, the grenade flight. The
// owner: soldiers walk into the wire and die in numbers. So the move a
// tactical man on foot writes is checked here, last (bot-aim.js
// `writeInput`): the part of it that would take him within `WIRE.margin` m
// of a wire piece's footprint, `WIRE.ahead` m on, is dropped (he slides
// along the wire); a man already inside one walks out the shortest way.
//
// The footprint is the 1 m cells under the level's wire triangles, built
// once a level.

export const WIRE = { margin: 0.7, ahead: 1.0, cell: 1 };

const cache = new WeakMap();

/** The wire footprint of a collider's level: the 1 m cells under every
 *  triangle the static index files as an `Obstacle`'s (`statics.obstacles`,
 *  per triangle: a fence beside its wire is not wire). `{ cells: Set, count }`. */
export function wireIndex(collider) {
  if (!collider) return null;
  let idx = cache.get(collider);
  if (idx) return idx;
  idx = { cells: new Set(), count: 0 };
  const st = collider.statics;
  const ids = st?.obstacles, tris = st?.tris;
  if (ids && tris) {
    for (let t = 0; t < ids.length; t++) {
      if (ids[t] < 0) continue;
      const o = t * 9;
      const ax = Math.min(tris[o], tris[o + 3], tris[o + 6]), bx = Math.max(tris[o], tris[o + 3], tris[o + 6]);
      const az = Math.min(tris[o + 2], tris[o + 5], tris[o + 8]), bz = Math.max(tris[o + 2], tris[o + 5], tris[o + 8]);
      if (bx - ax > 40 || bz - az > 40) continue;
      for (let i = Math.floor(ax); i <= Math.floor(bx); i++) {
        for (let j = Math.floor(az); j <= Math.floor(bz); j++) idx.cells.add(key(i, j));
      }
    }
  }
  idx.count = idx.cells.size;
  cache.set(collider, idx);
  return idx;
}

function key(i, j) { return (i + 8192) * 16384 + (j + 8192); }

/** True when wire lies within `margin` m of (x, z). */
export function wireAt(idx, x, z, margin = WIRE.margin) {
  if (!idx?.count) return false;
  for (let i = Math.floor(x - margin); i <= Math.floor(x + margin); i++) {
    for (let j = Math.floor(z - margin); j <= Math.floor(z + margin); j++) if (idx.cells.has(key(i, j))) return true;
  }
  return false;
}

/** Keep a tactical man on foot out of the wire: rewrite his move this tick.
 *  Forward moves him along (sin yaw, cos yaw), strafe along (-cos yaw,
 *  sin yaw) (measured, walking-body.js). */
export function keepOffWire(bot) {
  if (!bot.waypoints?.tactical || bot.vehicle || !bot.position) return;
  const idx = wireIndex(bot.world?.collider);
  if (!idx?.count) return;
  const [x, , z] = bot.position;
  const sy = Math.sin(bot.yaw), cy = Math.cos(bot.yaw);
  if (wireAt(idx, x, z, 0.1)) {
    // In it: out to the nearest clear metre (rings of 1 m, up to 5).
    for (let r = 1; r <= 5; r++) {
      for (let k = 0; k < 8 * r; k++) {
        const a = (k / (8 * r)) * 2 * Math.PI;
        const ex = Math.sin(a) * r, ez = Math.cos(a) * r;
        if (wireAt(idx, x + ex, z + ez, 0.3)) continue;
        setMove(bot, ex / r, ez / r, sy, cy);
        bot.walkInput = false;
        return;
      }
    }
    return;
  }
  // The world direction of his move.
  let mx = bot.moveForward * sy - bot.moveStrafe * cy;
  let mz = bot.moveForward * cy + bot.moveStrafe * sy;
  const m = Math.hypot(mx, mz);
  if (m < 0.05) return;
  mx /= m; mz /= m;
  if (!wireAt(idx, x + mx * WIRE.ahead, z + mz * WIRE.ahead)) return;
  // Blocked: keep only the part along the wire (each axis tried alone).
  if (!wireAt(idx, x + mx * WIRE.ahead, z)) { setMove(bot, Math.sign(mx), 0, sy, cy); return; }
  if (!wireAt(idx, x, z + mz * WIRE.ahead)) { setMove(bot, 0, Math.sign(mz), sy, cy); return; }
  bot.moveForward = 0;
  bot.moveStrafe = 0;
}

function setMove(bot, dx, dz, sy, cy) {
  const f = dx * sy + dz * cy, st = -dx * cy + dz * sy;
  const m = Math.max(Math.abs(f), Math.abs(st)) || 1;
  bot.moveForward = f / m;
  bot.moveStrafe = st / m;
}
