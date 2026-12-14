// Navigation: the engine's path follower (plain functions of the
// `BotController` in bot.js, which delegates its methods here), with the
// steering toward a path point for a soldier, a hull or a boat and the
// InfanteryMoveTo executor that drives it.
//
// `BotMain::Path` (+0x144) and its readers, from the 2026-09-23 binary read:
//
//  * `updateLocalPath` 0x08527120 refines the route a leg at a time: when
//    fewer than `getSmoothing()` followed points remain, the next coarse
//    point is popped and a boxed local A* (`IAIPathfinding::localSearch`
//    vtable +0x64, radius `10 + rand * 14`, the potential obstacles as
//    restrictions) appends its points.
//  * `getNewIntermediatePathPos` 0x0852ab60 steers at the farthest of the
//    next `getSmoothing()` points that `trace` (+0x50) can reach in a
//    straight line over the bitmap, and counts stalled ticks.
//  * `updatePath` 0x0852b8f0 / `checkAgainstPath` 0x0852bc40 / `stepInPath`
//    0x0852bee0 pop the front point once the body is inside its radius, or
//    has crossed the plane through it perpendicular to the look-ahead; the
//    last point is never popped. `reachedEndOfPath` 0x0852c000 is one point
//    left and the obstructed bit clear.
//  * `infanteryControlTowardsDirection` 0x08627000 turns the mouse toward
//    the point and throttles only inside a 31.5 deg cone.
//
// The coarse legs come from nav-grid.js's `findStrategicPath`: the level's
// own strategic map where it ships one (`strategic-map.js`, AI-117; the
// engine's `updateStrategicPath` 0x08526e60), else the painted coarse layer
// (INVENTION). A failed route is retried a few times with the obstacle
// circles and then walked straight at (INVENTION).

import { findLocalPath, findStrategicPath, traceClear, COARSE_CELL, freeLevel, isWalkable, navHeight } from './nav-grid.js';
import { resolveFree } from './nav-search.js';
import { closeOpenedCell } from './nav-open.js';
import { tankControl, TANK, actionStatusDecision, searchBox, checkLine } from './bot-vehicle.js';
import { boatControl, boatResetControls, PLANE, collisionPredicted } from './bot-vehicle-air.js';
import { friendlyHulls } from './bot-pilot.js';
import { wrapAngle } from './bot-aim.js';
import { movePose } from './bot-pose.js';
import { MAX_GROUND_SLOPE } from './soldier-locomotion.js';

/**
 * Local mod (2026-11-23): what a man's body meets going straight on at height
 * `y` (hip, knee, chest) from (x, z) along (ux, uz) for `dist` m: the first
 * hit that is a wall, or null. The look-ahead, the jump, the shut-cell escape
 * and the grenade flee swept level and took any hit as a wall, so the deck
 * of a bridge rising ahead of him (a slope he walks up, ny 0.97 on Caen's
 * stone bridges) read as a wall a few metres on: no route point past it was
 * "clear", the move stalled, backed off and took a detour, and he jumped at
 * the "low wall" his knee met. No man crossed a river on foot on any map
 * (the owner). A hit on ground he can stand on (`ny` >= the soldier's
 * `MAX_GROUND_SLOPE`, the physics' own test) is stepped onto: the sweep goes
 * on from there, lifted by the slope's rise. features/bot-bridges.
 */
export const WALL_AHEAD = { slopes: true };   // false: the old level sweep (an A/B switch)
export function wallAhead(col, x, y, z, ux, uz, dist, radius) {
  let left = dist, cx = x, cy = y, cz = z;
  for (let k = 0; k < 48 && left > 0.05; k++) {
    const hit = col.sweepSphere(cx, cy, cz, ux, 0, uz, left, radius, -1, true);
    if (!hit || !(hit.t < left)) return null;
    const ny = hit.ny;
    if (!WALL_AHEAD.slopes || !(ny >= MAX_GROUND_SLOPE)) return hit;
    const step = Math.max(0, hit.t) + 0.5;
    const grade = Math.sqrt(Math.max(0, 1 - ny * ny)) / ny;
    cx += ux * step; cz += uz * step;
    cy += grade * step + 0.1;
    left -= step;
  }
  return null;
}

/** How close to a plain waypoint before it counts as reached. */
const WAYPOINT_REACH_RADIUS = 3.0;

/** A failed route is retried after this long, its local box wider by this
 *  much per failure (INVENTION: the engine's next search draws a fresh
 *  random radius on the next decision pass). */
const ROUTE_RETRY_AFTER = 1.5;
const ROUTE_RETRY_WIDEN = 16;
/** A leg that fails its box is retried this many times, each 16 m wider
 *  (to 120 m: the coarse legs are an INVENTION and can cross a compound's
 *  paint, which only a wide box routes around). */
const ROUTE_LEG_WIDENINGS = 6;
const ROUTE_LEG_WIDE_NODES = 20000;

/**
 * Path following, from the binary read
 * (features/bf1942-ai-research-2026-09-21/bot-movement-and-pathfinding.md).
 */
/** `ai.setSmoothing 1 10` (Gazala AIPathFinding.con; `AIPathfinding::getSmoothing`
 *  vtable +0x2c): the look-ahead cap in `BotMain::getNewIntermediatePathPos`
 *  0x0852ab60 — the bot steers at the farthest of the next N path points a
 *  map trace can reach — and the local-search trigger in `updateLocalPath`
 *  0x08527120: a new leg is refined once fewer than N points remain. */
const SMOOTHING = 10;
/** `updateLocalPath`: the local search box is `10 + rand * 14` metres, raised
 *  to the largest potential-obstacle radius, plus 1. */
const LOCAL_SEARCH_RADIUS_MIN = 10;
const LOCAL_SEARCH_RADIUS_RAND = 14;
/** The body radius a path point is popped inside (`checkAgainstPath`
 *  0x0852bc40 tests `(vehicle+0x24)->v(0x30)`, the AI object's radius).
 *  INVENTION: the soldier's value was not read; the engine floors the
 *  removal distance at 0.5 (`getMaxPathPosRemovalDistance` 0x0852b780). */
export const BOT_RADIUS = 1.0;
/** A land vehicle's body radius on its map when the page gives none (INVENTION). */
export const VEHICLE_RADIUS = 3.0;
/** The sign that maps the driving law's steer onto the viewer's `c_PIYaw`:
 *  the law's angle is `-(bearing - yaw)` and a positive `c_PIYaw` turns the
 *  hull toward -yaw (`ground.js`), so the steer passes straight through.
 *  Calibrated on El Alamein's Kubelwagen (2026-09-23). */
export const VEHICLE_YAW_SIGN = 1;
/** The largest pyramid level a hull's box is taken at. `getLandLevel`
 *  0x085f3f90 walks from the vehicle's `+0xc4a8` down to its `+0xc4a4`,
 *  and `Vehicle::Vehicle` 0x0860b2c0 copies `+0xc4a8` from its `LocalMap`'s
 *  +0x28 (0x0860b41c), the map's `maxLevel` (`LocalMap::LocalMap`
 *  0x085fb590; `ai.addSearchMap`'s last argument, 2 unless given: `Tank0`
 *  2, `Boat2` 5). A map that carries it (every level's baked map, AI-102, AI-103)
 *  is boxed at its own; this cap stands in only for a painted map of a
 *  level with no search maps (INVENTION). A tank map's minimum level is 0
 *  (INFERRED from `ai.addSearchType Tank 0 0`); a water map's is its base
 *  level (AI-66). */
const HULL_BOX_MAX_LEVEL = 8;
/** Each hull's last valid position (`AIObjectMobile` +0x20..+0x2c, AI-94),
 *  kept on the hull (its scene node), not on the bot that drives it. */
const hullValid = new WeakMap();
/** `infanteryControlTowardsDirection` 0x08627000: throttle only when the
 *  target direction is within this angle of the facing (0.5497787 rad,
 *  31.5 deg), else stop and turn; a target behind turns at the full rate. */
const STEER_CONE = 0.5497787;
/** `getNewIntermediatePathPos`: stalled-tick counts. Bit 1 (obstructed) at
 *  `> 0x96` ticks, the path fails (state 3) at `>= 0x191`. A tick counts when
 *  no path point traces clear from the bot, or (`ObstructionDetection::update`
 *  0x08532b00) the bot is inside its removal distance of the goal and is
 *  neither moving at 1.0 m/s nor turning at 0.1 rad/s. The engine counts its
 *  30 Hz AI ticks; the page ticks bots once per display frame, so the count
 *  advances by `dt x 30` (5 s and 13.4 s whatever the frame rate). */
const OBSTRUCTED_TICKS = 150;
const PATH_FAIL_TICKS = 401;
/** The engine's AI tick rate, the unit of the counts above. */
const AI_TICK_HZ = 30;
/** `ObstructionDetection::update`: the speed that counts as moving. The viewer
 *  also counts a tick where the throttle is on and the body is under this
 *  speed anywhere on the route (INVENTION: the engine's collision prediction,
 *  `BBAvoid::calculateUrgency` 0x0855c650, is what keeps its bots off a body
 *  the map does not show; the viewer has no such layer yet). */
const MOVING_SPEED = 1.0;
/** A re-plan when the goal has moved more than four times the run speed
 *  (`BBPGotoWaypointSoldier::createPlan` 0x085bb660: `(4 * R)^2 < d^2`, R
 *  the template's `+8` max speed). `aiTemplatePlugIn.maxSpeed 5.0` in
 *  `Objects/Soldiers/Common/AI/Objects.con`. */
const REPLAN_GOAL_MOVE = 4 * 5.0;
/** A potential obstacle (`BotMain +0x170` entries `{x, z, r}`). The engine
 *  plants one on the object `BBAvoid::calculateUrgency` 0x0855c650 predicts a
 *  collision with inside the Mobile plug-in's `avoidCollisionLookAhead`
 *  (`predictObstacles` below: 5 s for soldiers too). Its radius is `R_bot +
 *  R_object` per sub-sphere (`addPotentialObstacle` 0x0852ceb0);
 *  `AIPathfinding`'s ctor 0x0847a780 zeroes `getPotentialObstacleMaxSpeed/
 *  MaxAge` and no level sets them, so only a stationary object qualifies and
 *  it is dropped once the bot is `5 * maxSpeed + R` = 25.5 m away. The
 *  viewer also plants one on the body's own hull contact (`Soldier.blocked`,
 *  `SoldierBody.contactNormal`) held for `CONTACT_TICKS` while the map says
 *  the way is clear, for what no AI object stands for (a static the map
 *  missed); that object's radius is not known, so a sandbag's stands in
 *  (INVENTION). */
const OBSTACLE_RADIUS = 1.5;
const OBSTACLE_AHEAD = 1.0;
const OBSTACLE_DROP_DISTANCE = 5 * 5.0 + 0.5;
const CONTACT_TICKS = 10;

/**
 * The soldier's collision prediction (`BBAvoid::calculateUrgency` 0x0855c650,
 * read 2026-09-24). The look-ahead is the Mobile plug-in's +0x2c
 * (`avoidCollisionLookAhead`, the console setter writes +0x2c at
 * 0x085039e9), 5.0 from both `AITemplateMobile` ctors (0x085e0bf0,
 * 0x085e0cb0) and set by no soldier template, so a soldier looks 5 s ahead
 * as a vehicle does (the viewer took it for 0 until AI-119). Each tick the
 * bot's own side's and the neutral objects within `lookAhead x speed + R` of
 * it (IAIEnvironment vt+0xdc for the side, then for 0) are tested with
 * `collisionPredicted` 0x0855d2f0 (relative position and velocity, the two
 * radii summed); one predicted to collide that stands still (its speed at
 * most `getPotentialObstacleMaxSpeed`, 0 on every level), or that touches
 * now, becomes a potential obstacle through
 * `addSlowMovingPathfindingObstacle` 0x0855d550, which also adds every
 * other such still object within `5 x maxSpeed + R_object` of it (the bot's
 * Mobile `maxSpeed`, 5 for a soldier).
 */
/** Local mod: a tactical move within `NEAR_ENOUGH` m of its point that has
 *  not got `NEAR_PROGRESS` m closer in `NEAR_STALL` s is done. */
const NEAR_ENOUGH = 5, NEAR_PROGRESS = 0.3, NEAR_STALL = 1.5;
/** ...and one that has not got closer in `STUCK_STALL` s at any distance is
 *  over too: he stays where he is (wedged, steering left and right). */
const STUCK_STALL = 3;
/** ...it backs off and sidesteps for `STUCK_BACKOFF` s, at most `STUCK_TRIES` times. */
const STUCK_BACKOFF = 1.0, STUCK_TRIES = 3;
/** A tactical tank stuck on its move: under `move` m in `after` s, it backs
 *  off `back` s and re-plans (`count`: how often, for the scripts). */
export const HULL_STUCK = { move: 2, after: 3, back: 1.5, count: 0 };

export const SOLDIER_AVOID = {
  lookAhead: 5.0,
  /** `getPotentialObstacleMaxSpeed`, 0 (`AIPathfinding` ctor 0x0847a780). */
  potentialObstacleMaxSpeed: 0,
  /** A body slower than this reads as still: the viewer's bodies drift a
   *  few mm/s at rest (INVENTION: the engine compares the exact speed). */
  stillSpeed: 0.05,
  /** The soldier template's `aiTemplatePlugIn.maxSpeed 5.0`. */
  maxSpeed: 5.0,
};

/** The bodies a soldier's prediction tests: own-side soldiers on foot and
 *  own-side or empty hulls (the bot's side's grid and the neutral one,
 *  IAIEnvironment vt+0xdc), `{ id, x, z, vx, vz, r }`. */
/** Whether any of a hull's crew is on another side than the bot's. */
function crewHasEnemy(bot, crew) {
  const players = bot.world?.players;
  for (const id of crew) {
    const t = players?.get(id)?.team;
    if (t !== undefined && t !== bot.team) return true;
  }
  return false;
}

/** Each soldier's circle in the tick it was built (`avoidBodies`). */
const SOLDIER_TICK = new Map();

// The lists `avoidBodies` fills, reused: its one caller reads them at once
// and keeps nothing (local mod, round 5: a list grown from empty for every
// bot every tick).
const AVOID_OUT = [];
const AVOID_HULLS = [];

function avoidBodies(bot, reach = Infinity) {
  const out = AVOID_OUT;
  out.length = 0;
  const hulls = AVOID_HULLS;
  hulls.length = 0;
  // The hull the bot is walking to board is its plan's own target, not an
  // obstacle (INVENTION: how `BBPChange::createPlan`'s finding move treats
  // its object was not read).
  const target = bot.currentPlan?.vehicleId ?? null;
  for (const h of friendlyHulls(bot)) {
    if (!h.pos || !h.box) continue;
    if (target && (target === h.id || String(target).startsWith(`${h.id}:`))) continue;
    // The side's own grid and the neutral one: a hull with an enemy aboard
    // is on the enemy's (`friendlyHulls` keeps the known ones for the
    // pilot's avoid, which reads the same two grids at the plane's side).
    if (h.crew && crewHasEnemy(bot, h.crew)) continue;
    const st = h.drive?.state;
    const x = st?.position ? st.position.x : h.pos[0], z = st?.position ? st.position.z : h.pos[2];
    const b = h.box;
    // The hull's own heading from its node's quaternion, not its world
    // matrix: the matrix is refreshed by whatever last asked for it, which
    // is not always the sim tick, and seeded runs must replay.
    // Local mod (60 fps): a hull's planted circles are the same for every
    // bot in a tick; built once a tick, not once a bot (`HULL_TICK`).
    let entry = HULL_TICK.get(h.id);
    if (!entry || entry.at !== bot._now || bot._now === undefined || entry.x !== x || entry.z !== z || entry.box !== b) {
      const q = h.node?.quaternion;
      const sub = subSpheres2d(b);
      const spheres = sub.points.map(([lx, lz]) => {
        if (!q) return [x + lx, z + lz];
        const [rx, , rz] = rotateByQuaternion(q, lx, 0, lz);
        return [x + rx, z + rz];
      });
      entry = { at: bot._now, x, z, box: b, hull: { id: `h:${h.id}`, x, z, vx: st?.velocity?.x ?? 0, vz: st?.velocity?.z ?? 0,
                 r: 0.5 * Math.hypot(b.max[0] - b.min[0], b.max[2] - b.min[2]),
                 spheres, sphereR: sub.r } };
      HULL_TICK.set(h.id, entry);
    }
    hulls.push(entry.hull);
  }
  // Local mod (big battles): `predictObstacles` only ever reads a body within
  // `reach + o.r` of the bot (the one a collision is predicted with) or within
  // `maxSpeed * 5 + o.r` of that one, so a soldier further than the sum of the
  // two, at the largest `o.r` in the list, cannot be planted: he is left out
  // here rather than built and thrown away, for every bot, every tick. The
  // soldiers still come first and in roster order, as before.
  let maxR = BOT_RADIUS;
  for (const h of hulls) if (h.r > maxR) maxR = h.r;
  const bound = reach + SOLDIER_AVOID.maxSpeed * 5 + 2 * maxR + 1;
  const bound2 = bound * bound;
  const mx = bot.position[0], mz = bot.position[2];
  const players = bot.world?.players;
  for (const id of players?.keys() ?? []) {
    const p = players.get(id);
    if (id === bot.playerId || !p?.soldier || p.vehicle || p.team !== bot.team) continue;
    const s = p.soldier;
    if ((s.x - mx) * (s.x - mx) + (s.z - mz) * (s.z - mz) > bound2) continue;
    if (bot.world?.armorOf?.(id)?.destroyed || !Number.isFinite(s.x)) continue;
    const v = s.speed ?? 0;
    // Local mod (features/bot-performance-plan, round 5): a soldier's circle
    // is the same for every bot in a tick; built once a tick, as the hulls'
    // are (`SOLDIER_TICK`), and read only.
    let entry = SOLDIER_TICK.get(id);
    if (!entry || entry.at !== bot._now || bot._now === undefined || entry.x !== s.x || entry.z !== s.z
        || entry.v !== v || entry.yaw !== s.yaw) {
      entry = { at: bot._now, x: s.x, z: s.z, v, yaw: s.yaw,
                body: { id: `p:${id}`, x: s.x, z: s.z, vx: v * Math.sin(s.yaw ?? 0), vz: v * Math.cos(s.yaw ?? 0), r: BOT_RADIUS } };
      SOLDIER_TICK.set(id, entry);
    }
    out.push(entry.body);
  }
  for (const h of hulls) out.push(h);
  return out;
}

/** `v` rotated by the unit quaternion `q` (`{x, y, z, w}`). */
function rotateByQuaternion(q, vx, vy, vz) {
  const tx = 2 * (q.y * vz - q.z * vy), ty = 2 * (q.z * vx - q.x * vz), tz = 2 * (q.x * vy - q.y * vx);
  return [vx + q.w * tx + (q.y * tz - q.z * ty), vy + q.w * ty + (q.z * tx - q.x * tz), vz + q.w * tz + (q.x * ty - q.y * tx)];
}

/**
 * `AIObjectPhysical::getSubSpheres2d` 0x085d64b0 on a local box: the spheres
 * a potential obstacle is planted as (`addPotentialObstacle` 0x0852ceb0 adds
 * one circle a sphere, `R_bot` + the sphere radius). A box whose long side
 * is `n = round(long / short) > 1` short sides is `n` spheres along it,
 * `long / (n + 1)` apart and of that radius, on the short side's middle;
 * any other box one sphere at its centre (`getSphereLocalOffset`
 * 0x085d6860) of `getSmallestRadius` 0x085d68f0 (half the box's diagonal).
 * `{ points: [[x, z]], r }` in the box's frame.
 */
/** The last tick's planted circles of each hull, by id (`avoidBodies`). */
const HULL_TICK = new Map();
/** `subSpheres2d` of a box, which never changes (a hull's local box). */
const SUB_SPHERES = new WeakMap();

export function subSpheres2d(box) {
  let cached = SUB_SPHERES.get(box);
  if (!cached) { cached = subSpheres2dOf(box); SUB_SPHERES.set(box, cached); }
  return cached;
}

function subSpheres2dOf(box) {
  const dx = box.max[0] - box.min[0], dz = box.max[2] - box.min[2];
  if (dz > 0 && dz < dx) {
    const n = Math.round(dx / dz);
    if (n > 1) {
      const step = dx / (n + 1);
      return { r: step, points: Array.from({ length: n }, (_, k) => [box.min[0] + (k + 1) * step, box.min[2] + dz / 2]) };
    }
  } else if (dx > 0 && dx < dz) {
    const n = Math.round(dz / dx);
    if (n > 1) {
      const step = dz / (n + 1);
      return { r: step, points: Array.from({ length: n }, (_, k) => [box.min[0] + dx / 2, box.min[2] + (k + 1) * step]) };
    }
  }
  return {
    r: 0.5 * Math.hypot(dx, box.max[1] - box.min[1], dz),
    points: [[(box.min[0] + box.max[0]) / 2, (box.min[2] + box.max[2]) / 2]],
  };
}

/**
 * `BBAvoid::calculateUrgency`'s obstacle half for a soldier on foot: plant
 * a potential obstacle on each still body a collision is predicted with
 * inside `SOLDIER_AVOID.lookAhead`, and on the still bodies around it, and
 * re-plan the route around them. `bodies` defaults to the world's. Returns
 * the number of obstacles planted.
 */
/** A body slow enough to plant a circle on (`predictObstacles`). */
function stillBody(o) {
  return Math.hypot(o.vx, o.vz) <= SOLDIER_AVOID.potentialObstacleMaxSpeed + SOLDIER_AVOID.stillSpeed;
}
// `collisionPredicted`'s two vectors, filled per body (it copies what it keeps).
const _avoidRel = [0, 0, 0];
const _avoidRelVel = [0, 0, 0];

export function predictObstacles(bot, bodies = null) {
  if (bot.vehicle) return 0;
  const soldier = bot._player?.()?.soldier;
  const speed = soldier?.speed ?? 0;
  const yaw = soldier?.yaw ?? bot.yaw ?? 0;
  const me = [bot.position[0], bot.position[2]];
  const vel = [speed * Math.sin(yaw), speed * Math.cos(yaw)];
  const R = bot._radius?.() ?? BOT_RADIUS;
  const reach = SOLDIER_AVOID.lookAhead * speed + R;
  const list = bodies ?? avoidBodies(bot, reach);
  const still = stillBody;
  let planted = 0;
  // One circle a sub-sphere (`addPotentialObstacle` 0x0852ceb0); a soldier
  // is one sphere at his feet.
  // Local mod (256 bots): the ids already planted, looked up in a set built
  // once (an obstacle's id, and a sub-sphere's `id#k` under its body's id),
  // not by a scan of every obstacle for every body of the nested loop below:
  // the same test, in a crowd the scan was cubic.
  let planted_ = null;
  const has = id => {
    if (!planted_) {
      planted_ = new Set();
      for (const ob of bot.obstacles) {
        if (ob.id == null) continue;
        planted_.add(ob.id);
        const h = String(ob.id).indexOf('#');
        if (h >= 0) planted_.add(`${String(ob.id).slice(0, h)}#`);
      }
    }
    return planted_.has(id) || planted_.has(`${id}#`);
  };
  const plant = o => {
    if (has(o.id)) return;
    if (o.spheres?.length) {
      o.spheres.forEach(([x, z], k) => bot.obstacles.push({ x, z, r: R + o.sphereR, age: 0, id: `${o.id}#${k}`, unit: null }));
      planted_?.add(`${o.id}#`);
    } else {
      bot.obstacles.push({ x: o.x, z: o.z, r: R + o.r, age: 0, id: o.id, unit: null });
      planted_?.add(o.id);
    }
    planted++;
  };
  for (const o of list) {
    // Certainly out of reach (a margin far over rounding): left before the
    // exact test, whose arrays and Math.hypot allocate, for every body every
    // bot every tick (local mod, round 5).
    const rx = o.x - me[0], rz = o.z - me[1];
    const lim = reach + o.r;
    if (rx * rx + rz * rz > lim * lim * 1.0001 + 1e-9) continue;
    if (Math.hypot(rx, rz) > reach + o.r) continue;
    const rel = _avoidRel, relVel = _avoidRelVel;
    rel[0] = rx; rel[1] = 0; rel[2] = rz;
    relVel[0] = o.vx - vel[0]; relVel[1] = 0; relVel[2] = o.vz - vel[1];
    const hit = collisionPredicted(rel, relVel, R + o.r, SOLDIER_AVOID.lookAhead);
    if (!hit || !(hit.t === 0 || still(o))) continue;
    plant(o);
    const around = SOLDIER_AVOID.maxSpeed * 5 + o.r;
    for (const q of list) {
      // Local mod (big battles): the cheap tests first; the same set is planted.
      if (q === o) continue;
      const qx = q.x - o.x, qz = q.z - o.z;
      if (qx > around || -qx > around || qz > around || -qz > around) continue;
      if (qx * qx + qz * qz > around * around * 1.0001 + 1e-9) continue;
      if (still(q) && Math.hypot(qx, qz) <= around) plant(q);
    }
  }
  // `addPotentialObstacle` 0x0852ceb0 marks the bot's paths stale (+0xc0
  // |= 4, so `initPathfinding` builds afresh): the route is rebuilt now,
  // around the new circles.
  if (planted && bot.route) bot.route = null;
  return planted;
}

/** `updatePotentialObstacles`: an obstacle is dropped once the bot is
 *  well away from it (max age 0 in every shipped level). */
export function ageObstacles(bot, dt) {
  if (!bot.obstacles.length) return;
  for (const ob of bot.obstacles) ob.age += dt;
  // A predicted obstacle is sized for the body that predicted it (`R_bot +
  // R_object`): one a soldier planted goes when he takes a hull, and one a
  // hull's crewman planted when he leaves it (INVENTION: what the engine's
  // `BotMain` +0x188 map does on a change of controlled object was not read).
  const unit = bot.vehicle?.vehicleId ?? null;
  // Nor does a hull stay an obstacle once the bot's plan is to board it
  // (the same INVENTION as `avoidBodies`' exclusion): its circles cover the
  // door the plan walks to.
  const target = bot.currentPlan?.vehicleId != null ? `h:${String(bot.currentPlan.vehicleId).split(':')[0]}` : null;
  bot.obstacles = bot.obstacles.filter(ob => (ob.unit === undefined || ob.unit === unit)
    && !(target && (ob.id === target || ob.id?.startsWith(`${target}#`)))
    && Math.hypot(ob.x - bot.position[0], ob.z - bot.position[2]) <= OBSTACLE_DROP_DISTANCE);
}

/**
 * The touched-object rule: the body's hull is in contact with something
 * the route did not expect (the map says the next metre is free), so the
 * thing is an obstacle the map cannot see — a parked prop, a moved vehicle.
 * After `CONTACT_TICKS` of that, plant a circle on the contact side and
 * re-plan. Returns true when a circle was planted this tick.
 */
export function trackContact(bot, soldier) {
  const blocked = !!soldier?.blocked && bot.moveForward > 0.1;
  const n = soldier?.body?.contactNormal;
  const wall = blocked && n && Math.abs(n.y) < 0.6;
  if (!wall) { bot._contactTicks = 0; return false; }
  bot._contactTicks = (bot._contactTicks ?? 0) + 1;
  if (bot._contactTicks < CONTACT_TICKS) return false;
  bot._contactTicks = 0;
  // The contact normal points out of the object toward the body: the
  // object is behind the normal.
  const h = Math.hypot(n.x, n.z) || 1;
  const x = bot.position[0] - (n.x / h) * OBSTACLE_AHEAD;
  const z = bot.position[2] - (n.z / h) * OBSTACLE_AHEAD;
  const near = bot.obstacles.some(ob => Math.hypot(ob.x - x, ob.z - z) < 0.5);
  if (!near) bot.obstacles.push({ x, z, r: OBSTACLE_RADIUS, age: 0 });
  if (bot.route) bot.route.failed = true;
  return true;
}

/**
 * The route for `goal` (`[x, y, z]`), built when there is none, when the
 * goal moved more than `REPLAN_GOAL_MOVE`, or after a failure. Returns the
 * route or null when the map has no answer.
 */
export function ensureRoute(bot, goal, arrivalRadius = 0) {
  const nav = bot._nav();
  const r = bot.route;
  if (r && !r.failed && (r.arrivalRadius ?? 0) === arrivalRadius
      && Math.hypot(r.goal[0] - goal[0], r.goal[1] - goal[2]) <= REPLAN_GOAL_MOVE) {
    return r;
  }
  if (!nav) return null;
  // A failed route is retried after a pause, with a wider local box each
  // time (the engine's state 3 waits for the next decision pass and the
  // next search draws a fresh random radius); meanwhile the bot walks
  // straight at the goal.
  if (r?.failed) {
    const now = bot._now ?? 0;
    if (now < (bot._routeRetryAt ?? -Infinity)) return null;
    bot._routeRetryAt = now + ROUTE_RETRY_AFTER;
  }
  const [bx, bz] = [bot.position[0], bot.position[2]];
  let coarse = null;
  // On the level's own strategic map every route asks the engine's test
  // (`updateStrategicPath` 0x08526e60: one region needs no strategic path);
  // on the painted coarse layer only a goal farther than two coarse cells
  // does (INVENTION).
  // Local mod: a tactical man going somewhere close (a lane's next point)
  // takes the local search on the opened map (nav-open.js) and no strategic
  // route, which runs on the engine's paint and would send him round by the
  // main streets the lane is there to avoid.
  const near = ((bot.waypoints?.tactical && !bot.vehicle) || arrivalRadius > 0) && Math.hypot(goal[0] - bx, goal[2] - bz) < TACTICAL_LOCAL_ROUTE;
  if (!near && (nav.strategic || Math.hypot(goal[0] - bx, goal[2] - bz) > COARSE_CELL * 2)) {
    const valid = bot._validPos?.nav === nav ? bot._validPos.pos : null;
    coarse = findStrategicPath(nav, bx, bz, goal[0], goal[2], { fallbackStart: valid });
    if (!coarse) {
      bot._pathFailures++;
      return null;
    }
    coarse.shift();                 // the first entry is the bot itself
  }
  bot.route = {
    goal: [goal[0], goal[2]], arrivalRadius,
    coarse: coarse ?? [[goal[0], goal[2]]],
    points: [],
    index: 0,
    lastPassed: [bx, bz],
    failed: false,
    searches: 0,
    widen: 0,
  };
  bot._stalledTicks = 0;
  bot._extendRoute();
  return bot.route;
}

/**
 * `updateLocalPath`: while fewer than `SMOOTHING` followed points remain
 * and coarse legs are left, refine the next leg from the last followed
 * point. A leg the local search cannot answer is skipped (the engine sets
 * state 3 and re-plans; here the next leg is tried first).
 */
/** Local mod (the tactical doctrines): a wheeled hull's climb limit. A jeep
 *  routes on the level's first search type (Tank0: `bot-units.js`
 *  `typeNav`), whose slope a tank climbs and a Willys or a Kubelwagen does
 *  not: on El Alamein's hills they drove up faces they could not climb and
 *  stuck there (the owner). Uphill at most `WHEELED_CLIMB.upDeg`, downhill
 *  `downDeg` (it can take more risk going down). Null for every other hull. */
export const WHEELED_CLIMB = { upDeg: 17, downDeg: 30 };
const WHEELED_CLIMB_RISE = { up: Math.tan(WHEELED_CLIMB.upDeg * Math.PI / 180), down: Math.tan(WHEELED_CLIMB.downDeg * Math.PI / 180) };
function climbOf(bot) {
  if (!bot.waypoints?.tactical || !bot.vehicle?.drives || bot.vehicle.kind === 'air' || bot.vehicle.kind === 'ship') return null;
  return bot.vehicle.drive?.constructor?.name === 'GroundVehicle' ? WHEELED_CLIMB_RISE : null;
}

export function extendRoute(bot) {
  const r = bot.route;
  const nav = bot._nav();
  if (!r || !nav) return;
  let guard = 4;
  while (r.points.length - r.index < SMOOTHING && r.coarse.length && guard-- > 0) {
    const from = r.points.length ? r.points[r.points.length - 1]
      : [bot.position[0], bot.position[2]];
    const [tx, tz] = r.coarse[0];
    let radius = LOCAL_SEARCH_RADIUS_MIN + Math.random() * LOCAL_SEARCH_RADIUS_RAND;
    for (const ob of bot.obstacles) radius = Math.max(radius, ob.r);
    radius += 1 + ROUTE_RETRY_WIDEN * Math.min(3, bot._pathFailures);
    // A predicted circle over the route's own end is left out of the last
    // leg's search: the viewer's plans end at points the engine's would not
    // pick (a vehicle's door between two parked hulls), and the circle
    // would wall the goal itself (INVENTION).
    const last = r.coarse.length === 1;
    const obstacles = last && bot.obstacles.some(o => o.id && Math.hypot(o.x - tx, o.z - tz) < o.r)
      ? bot.obstacles.filter(o => !(o.id && Math.hypot(o.x - tx, o.z - tz) < o.r)) : bot.obstacles;
    // A leg the box cannot close is searched again in a wider box (the
    // engine's next decision pass draws a fresh radius) before the route
    // fails and waits for its retry: ONE search a tick, the widening carried
    // on the route (`r.widen`). All the widenings used to run in the tick the
    // first search failed in -- up to 428,000 node expansions in one 30 Hz
    // tick, a 350 ms stall on Berlin with sixteen bots (INVENTION of the
    // pacing either way; features/bot-fight-performance).
    const w = r.widen ?? 0;
    const climb = climbOf(bot);
    const arrivalRadius = last ? r.arrivalRadius : 0;
    let leg = w === 0
      ? findLocalPath(nav, from[0], from[1], tx, tz, { radius, obstacles, climb, arrivalRadius })
      : findLocalPath(nav, from[0], from[1], tx, tz,
                      { radius: radius + ROUTE_RETRY_WIDEN * w, obstacles,
                        maxNodes: ROUTE_LEG_WIDE_NODES * w, climb, arrivalRadius });
    // With nowhere to go inside its climb, the engine's own search (the
    // search type's slope only) rather than no route at all.
    if (!leg && climb && w >= ROUTE_LEG_WIDENINGS) leg = findLocalPath(nav, from[0], from[1], tx, tz, { radius, obstacles, arrivalRadius });
    // Local mod (the fireteam play): a man on a tactical order whose last,
    // widest search failed tries once more past his own side's soldiers.
    // Friends standing still in a doorway or a base's way out are planted as
    // circles; a crowd of them walled the Soviet base on Berlin shut, and the
    // whole side stood in it. He squeezes past them; the Avoid behaviour
    // still steers round a body he is about to walk into.
    if (!leg && w >= ROUTE_LEG_WIDENINGS && bot.waypoints?.tactical) {
      const past = obstacles.filter(o => !String(o.id ?? '').startsWith('p:'));
      if (past.length < obstacles.length) leg = findLocalPath(nav, from[0], from[1], tx, tz, { radius, obstacles: past, arrivalRadius });
    }
    r.searches++;
    if (!leg) {
      if (w < ROUTE_LEG_WIDENINGS) { r.widen = w + 1; return; }   // next tick, wider
      r.widen = 0;
      r.failed = true;
      bot._pathFailures++;
      return;
    }
    r.widen = 0;
    r.coarse.shift();
    bot._pathFailures = 0;
    for (let i = r.points.length ? 1 : 0; i < leg.length; i++) r.points.push(leg[i]);
  }
}

/**
 * `getNewIntermediatePathPos`: the farthest of the next `SMOOTHING` points
 * the trace can reach from the bot, farthest first. Sets `route.index` and
 * returns the point, or null when the route is empty.
 */
/** Local mod: a tactical man on foot steers only at a point his body gets
 *  to in a straight line, the soldier's sphere swept at the hip and the
 *  chest. The map's trace slipped past thin walls on the opened map
 *  (nav-open.js) and at Berlin's Soviet base it picked a point 19 m on,
 *  through the wall in front of him, which he walked into all match. */
const LOOK_SWEEP = { hip: 0.6, chest: 1.1, radius: 0.3 };
function bodyClear(bot, p) {
  if (!bot.waypoints?.tactical || bot.vehicle) return true;
  const col = bot.world?.collider;
  if (!col?.sweepSphere) return true;
  const [bx, by, bz] = bot.position;
  const d = Math.hypot(p[0] - bx, p[1] - bz);
  if (d < 0.5) return true;
  const ux = (p[0] - bx) / d, uz = (p[1] - bz) / d;
  for (const h of [LOOK_SWEEP.hip, LOOK_SWEEP.chest]) {
    if (wallAhead(col, bx, by + h, bz, ux, uz, d, LOOK_SWEEP.radius)) return false;
  }
  return true;
}

/** `on: false` (from the console) is the look-ahead as it was, for an A/B. */
export const LOOK_PAST_FRIENDS = { on: true };
export function lookAhead(bot) {
  const r = bot.route;
  if (!r || !r.points.length) return null;
  const nav = bot._nav();
  const [bx, bz] = [bot.position[0], bot.position[2]];
  const last = Math.min(r.points.length - 1, SMOOTHING - 1);
  let pick = -1;
  if (nav) {
    const scan = obstacles => {
      for (let i = last; i >= 0; i--) {
        const p = r.points[i];
        if (!traceClear(nav, bx, bz, p[0], p[1], obstacles)) continue;
        if (i > 0 && !bodyClear(bot, p)) continue;
        return i;
      }
      return -1;
    };
    pick = scan(bot.obstacles);
    // Local mod (features/bot-bridges): a man on a tactical order who sees no
    // point past the circles planted on his own side's soldiers looks again
    // past them, as `extendRoute`'s last search does. In a crowd at a
    // bridge's mouth every still friend within ~15 m is planted (2 m circles,
    // `predictObstacles`), which walled Caen's 11 m deck: the route went
    // through them, the look-ahead saw nothing, every tick counted as
    // obstructed, the route failed, he backed off and came again, and the
    // men turned on the deck for good. The Avoid steer and the bodies still
    // keep them apart.
    if (pick < 0 && LOOK_PAST_FRIENDS.on && bot.waypoints?.tactical && !bot.vehicle) {
      const past = bot.obstacles.filter(o => !String(o.id ?? '').startsWith('p:'));
      if (past.length < bot.obstacles.length) pick = scan(past);
    }
  } else {
    pick = 0;
  }
  // No point traces clear: the engine counts the tick as obstructed and
  // steers at the front point regardless.
  bot._noVisiblePoint = pick < 0;
  if (pick < 0) pick = 0;
  r.index = pick;
  return r.points[pick];
}

/**
 * `checkAgainstPath` + `stepInPath`: drop the front point once the body is
 * inside `BOT_RADIUS` of it, or has crossed the plane through it that faces
 * the look-ahead point. The last point stays.
 */
export function popPassed(bot) {
  const r = bot.route;
  if (!r) return;
  let guard = SMOOTHING;
  while (r.points.length > 1 && guard-- > 0) {
    const front = r.points[0];
    const dx = bot.position[0] - front[0];
    const dz = bot.position[2] - front[1];
    const R = bot._radius();
    let pop = dx * dx + dz * dz < R * R;
    if (!pop && r.index > 0) {
      const next = r.points[r.index];
      pop = (next[0] - front[0]) * dx + (next[1] - front[1]) * dz >= 0;
    }
    if (!pop) break;
    r.lastPassed = front;
    r.points.shift();
    if (r.index > 0) r.index--;
  }
}

/**
 * `ObstructionDetection::update`: count ticks the bot asks to move but the
 * body does not. At `OBSTRUCTED_TICKS` a potential obstacle is planted a
 * metre ahead and the route rebuilt around it; at `PATH_FAIL_TICKS` the
 * route is failed.
 */
export function trackObstruction(bot, speed, dt = 1 / 30) {
  const stalled = bot._noVisiblePoint
    || (bot.moveForward > 0.1 && speed < MOVING_SPEED);
  if (!stalled) {
    bot._stalledTicks = 0;
    return false;
  }
  const before = bot._stalledTicks;
  bot._stalledTicks += dt * AI_TICK_HZ;
  if (before <= OBSTRUCTED_TICKS && bot._stalledTicks > OBSTRUCTED_TICKS) bot._onObstructed();
  if (bot._stalledTicks >= PATH_FAIL_TICKS) {
    bot._stalledTicks = 0;
    if (bot.route) bot.route.failed = true;
    bot._pathFailures++;
    return true;
  }
  return false;
}

/** Plant a potential obstacle where the body is stuck and re-plan. */
export function onObstructed(bot) {
  const x = bot.position[0] + Math.sin(bot.yaw) * OBSTACLE_AHEAD;
  const z = bot.position[2] + Math.cos(bot.yaw) * OBSTACLE_AHEAD;
  bot.obstacles.push({ x, z, r: OBSTACLE_RADIUS, age: 0 });
  if (bot.route) bot.route.failed = true;
}

/**
 * `CommonControls::actionStatusDecision` 0x0860fbe0 for the hull the bot
 * drives, toward `(dx, dz)` from it, on its own map. The state lives on the
 * move (`BAPAMoveTo` +0x60, zero for a new one): `bot._asd`, which the move
 * executor hands over per action. The engine's frame is the viewer's with z
 * negated; the map's cell rows already run along the engine's z. The box is
 * `getBox` 0x08612060's: taken at the hull's cell, or at the last cell it
 * stood on a valid cell when it stands on a blocked one now
 * (`AIObjectMobile::getValidPosition` 0x085d5bb0, kept by `positionChanged`
 * 0x085d5b30); a hull that never has gets no box, and the decision runs
 * its no-box branches (below). The object check's list is the bot's potential
 * obstacles (`BotMain::getPotentialObstacles` 0x0852d790, bot vtable +0x124,
 * each object's Physical radius): here the circles the follower plants.
 * `minLevel` is the map's search level floor.
 */
export function hullDecision(bot, dx, dz, minLevel = 0) {
  const nav = bot._nav();
  const st = bot.vehicle?.drive?.state;
  const v = st?.velocity;
  const f = bot._vehicleForward();
  const px = bot.position[0], pz = bot.position[2];
  const len = Math.hypot(dx, dz) || 1;
  const pos = [px, -pz];
  let box = null;
  if (nav) {
    const cs = nav.cellSize;
    const maxLevel = Number.isFinite(nav.maxLevel) ? nav.maxLevel : HULL_BOX_MAX_LEVEL;
    const levelAt = (gx, gz) => freeLevel(nav, (gx + 0.5) * cs, -(gz + 0.5) * cs, maxLevel);
    let gx = Math.floor(px / cs), gz = Math.floor(-pz / cs);
    let from = null;
    const hull = bot.vehicle?.node ?? bot.vehicle;
    if (levelAt(gx, gz) >= minLevel) {
      if (hull) hullValid.set(hull, [px, pz]);
    } else {
      // The last valid position (`CommonControls::getBox` 0x08612060: when
      // `isValidPosition`, `IAIPathfinding` vt+0x78, fails at the hull, it
      // asks the hull's `IPIMobileReal::getValidPosition` 0x085eab10 ->
      // `AIObjectMobile::getValidPosition` 0x085d5bb0 and takes the box
      // there). A hull that has never stood on a valid cell has none:
      // `AIObjectMobile::init` 0x085d54b0 sets the flag (+0x2c) from the
      // spawn cell, only `positionChanged` 0x085d5b30 / `setValidPosition`
      // 0x085d5be0 set it after, nothing clears it; `getBox` then returns
      // false, and `actionStatusDecision` 0x0860fbe0 takes its no-box
      // branches (state 0 facing away -> 8, every other state -> 0: drive
      // on when the point is ahead, turn in place when it is not). The
      // level's own maps paint such spawns (El Alamein's Tank0: the
      // Shermans at (1731, -804) and (888, -1822), three Willys), and the
      // engine's hull starts there with no box, as this one now does.
      const v = hull ? hullValid.get(hull) : null;
      if (v) {
        from = [v[0], -v[1]];
        gx = Math.floor(from[0] / cs);
        gz = Math.floor(from[1] / cs);
      }
    }
    const b = levelAt(gx, gz) >= minLevel ? searchBox(levelAt, gx, gz, { minLevel, maxLevel }) : null;
    if (b) box = { min: [b.min[0] * cs, b.min[1] * cs], max: [b.max[0] * cs, b.max[1] * cs], from };
  }
  const radius = bot._radius();
  const objects = bot.obstacles.map(o => ({ x: o.x, z: -o.z, r: o.r }));
  const asd = bot._asd ?? (bot._asd = { state: 0 });
  const d = actionStatusDecision({
    state: asd.state, dir: [dx / len, -dz / len], pos, forward: [f[0], -f[1]],
    velSign: v ? v.x * f[0] + v.z * f[1] : 0,
    speed: v ? Math.hypot(v.x, v.y, v.z) : 0,
    radius, turnRadius: bot.vehicle.turnRadius ?? TANK.defaultTurnRadius, box,
    line: run => checkLine(pos, run, radius, objects),
  });
  asd.state = d.state;
  bot._dbgMoveStatus = d.state;
  bot._dbgBox = box;
  return d;
}

/**
 * `infanteryControlTowardsDirection`: look toward `[x, z]`; throttle
 * `speed` inside the cone, else hold and turn. A target behind turns at
 * the full rate (the engine writes the angle as +-pi/2). A driven ship
 * never reaches here: `BotController._steerToward` (bot.js) sends it to
 * bot-plans.js `steerBoat`, the helm that reads the held throttle channel
 * (AI-112); a ship seat that does not drive returns below.
 */
export function steerToward(bot, x, z, speed = 1) {
  const dx = x - bot.position[0];
  const dz = z - bot.position[2];
  if (dx * dx + dz * dz < 1e-8) { bot.moveForward = 0; return; }
  if (bot.vehicle && !bot.vehicle.drives) { bot.moveForward = 0; bot.moveStrafe = 0; return; }
  if (bot.vehicle) {
    // `EntryTankMoveTo::execute` 0x08622e80: `actionStatusDecision` on the
    // vehicle map, then `TankControl::controlTowardsDirection` for the hull;
    // the look stays free for the turret.
    const st = bot.vehicle.drive?.state;
    const v = st?.velocity;
    const w = st?.angularVelocity;
    const q = st?.orientation;
    const f = bot._vehicleForward();
    // The rotational speed about the hull's heading (q * (0, 0, -1)): the
    // law's wanted-speed damping (0x0862d232).
    let rollRate = 0;
    if (w && q) {
      const f3 = [-(2 * (q.x * q.z + q.w * q.y)), -(2 * (q.y * q.z - q.w * q.x)), -(1 - 2 * (q.x * q.x + q.y * q.y))];
      rollRate = w.x * f3[0] + w.y * f3[1] + w.z * f3[2];
    }
    const r = tankControl({
      forward: f,
      velocity: v ? [v.x, v.z] : [0, 0],
      toTarget: [dx, dz],
      maxSpeed: bot.vehicle.maxSpeed ?? 0,
      // A THREE yaw rate about +y turns the heading toward a negative angle.
      yawRate: w ? -w.y : 0,
      rollRate,
      decision: bot._nav() ? hullDecision(bot, dx, dz, 0) : null,
    });
    bot.moveForward = r.throttle * (speed > 0 ? 1 : 0);
    bot.moveStrafe = VEHICLE_YAW_SIGN * r.steer;

    bot._dbgSteerAngle = r.angle;
    bot._dbgDrive = r.drive;
    return;
  }
  // Still in a landing craft's hold: its walk over the bow comes first
  // (doctrine-landing.js `disembarkPath`, INVENTION).
  const off = disembarkPoint(bot);
  if (off) return steerOnFoot(bot, off[0] - bot.position[0], off[1] - bot.position[2], speed);
  steerOnFoot(bot, dx, dz, speed);
}

/** The next point of the bot's walk off a landing craft, or null once it is
 *  done or has run out of time (`bot._disembark`, bot-referee.js
 *  `leaveVehicle`). */
function disembarkPoint(bot) {
  const d = bot._disembark;
  if (!d) return null;
  if ((bot._now ?? 0) > d.until) { bot._disembark = null; return null; }
  while (d.points.length
         && Math.hypot(d.points[0][0] - bot.position[0], d.points[0][1] - bot.position[2]) < d.arrive) {
    d.points.shift();
  }
  if (!d.points.length) { bot._disembark = null; return null; }
  return d.points[0];
}

/** A soldier's steer: face the heading, and run once it is inside the cone. */
function steerOnFoot(bot, dx, dz, speed) {
  const want = Math.atan2(dx, dz);
  const rel = wrapAngle(want - bot.yaw);
  bot._aimLook(want, 0);
  bot.moveStrafe = 0;
  bot.moveForward = Math.abs(rel) <= STEER_CONE ? speed : 0;
}

// -----------------------------------------------------------------------
// Movement executors
// -----------------------------------------------------------------------

/**
 * InfanteryMoveTo: walk the route to the action's waypoint. The route is
 * refined a leg at a time, the steering point is the farthest visible of
 * the next ten, passed points are popped, and a stalled body plants an
 * obstacle and re-plans. Returns true once the last point is inside the
 * body radius.
 */
/** A friendly man on foot within `reach` m ahead of a hull's nose line and
 *  `side` m to either side: the hull's throttle is held to `crawl`. */
export const FRIEND_AHEAD = { reach: 7, side: 2.6, crawl: 0.2, brake: 0.5, brakeAbove: 1.2 };
/** Local mod (the tactical doctrines): a hull crawls while a man of its own
 *  side is in its path (`FRIEND_AHEAD`), braking first when it rolls faster
 *  than `brakeAbove` m/s (it coasts on at several m/s on a fifth of its
 *  throttle), under the speed that runs a man down (bot-referee.js
 *  `runOverTick`): Berlin's T-34s drove through the crowd in the street out
 *  of their own spawn. Run on the move a bot writes (bot-aim.js
 *  `writeInput`), whichever plan wrote it. */
export function hullYieldToFriends(bot) {
  if (!bot.waypoints?.tactical || !bot.vehicle?.drives || !(bot.vehicle.kind === 'tank' || bot.vehicle.kind === 'ground')) return;
  if (!(Math.abs(bot.moveForward) > FRIEND_AHEAD.crawl)) return;
  const v = bot.vehicle.drive?.state?.velocity ?? null;
  const sign = Math.sign(bot.moveForward);
  if (!friendAhead(bot, bot._vehicleForward(), v, sign)) return;
  const sp = v ? Math.hypot(v.x, v.z) : 0;
  bot.moveForward = sp > FRIEND_AHEAD.brakeAbove ? -sign * FRIEND_AHEAD.brake : sign * FRIEND_AHEAD.crawl;
  FRIEND_AHEAD.yields = (FRIEND_AHEAD.yields ?? 0) + 1;
}
function friendAhead(bot, f, v = null, dir = 1) {
  // Where it is going: along its velocity when it has one, else its nose
  // (`_vehicleForward` is [x, z]) the way the throttle points (`dir`).
  const sp = v ? Math.hypot(v.x, v.z) : 0;
  const fx = sp > 0.5 ? v.x : dir * (f?.[0] ?? Math.sin(bot.yaw)), fz = sp > 0.5 ? v.z : dir * (f?.[1] ?? Math.cos(bot.yaw));
  const n = Math.hypot(fx, fz) || 1, ux = fx / n, uz = fz / n;
  for (const [id, p] of bot.world?.players ?? []) {
    if (id === bot.playerId || p.team !== bot.team || !p.soldier || p.occupancy) continue;
    const dx = p.soldier.x - bot.position[0], dz = p.soldier.z - bot.position[2];
    if (dx * dx + dz * dz > 100) continue;
    const along = dx * ux + dz * uz, side = Math.abs(-dx * uz + dz * ux);
    if (along > 0 && along < FRIEND_AHEAD.reach && side < FRIEND_AHEAD.side && !bot.world.armorOf?.(id)?.destroyed) return true;
  }
  return false;
}

/** Local mod (the commander): a man on a tactical order walking his route
 *  jumps the step in front of him: the opened map (nav-open.js) runs over
 *  rubble and low walls up to 1.1 m that a player clears with a jump. The
 *  ground `JUMP.ahead` m on toward his next point, `JUMP.min`..`JUMP.max` m
 *  over his feet, at most once every `JUMP.every` s. */
/** Local mod: a tactical goal this close is routed by the local search alone. */
const TACTICAL_LOCAL_ROUTE = 45;

export const JUMP = { ahead: 1.2, min: 0.45, max: 1.2, every: 0.8, knee: 0.4, chest: 1.3 };
function jumpAhead(bot, point) {
  if (!bot.waypoints?.tactical || bot.vehicle || bot.stance === 'prone') return;
  const nav = bot._nav?.();
  if (!nav) return;
  const now = bot._now ?? 0;
  if (now < (bot._jumpAt ?? -Infinity)) return;
  const dx = point[0] - bot.position[0], dz = point[1] - bot.position[2];
  const d = Math.hypot(dx, dz);
  if (d < 0.5) return;
  const x = bot.position[0] + dx / d * JUMP.ahead, z = bot.position[2] + dz / d * JUMP.ahead;
  const h = navHeight(nav, x, z);
  const rise = h - bot.position[1];
  // What his body meets on the way: blocked at the knee and clear at the
  // chest is a low wall or a heap of rubble, which he jumps (the map's
  // heights do not show one standing on a cell it opened next to it).
  const col = bot.world?.collider;
  let low = false;
  if (col?.sweepSphere) {
    const ux = dx / d, uz = dz / d, y = bot.position[1];
    // A slope he walks up (a bridge's deck) is no wall to jump.
    const knee = wallAhead(col, bot.position[0], y + JUMP.knee, bot.position[2], ux, uz, JUMP.ahead, 0.3);
    const chest = wallAhead(col, bot.position[0], y + JUMP.chest, bot.position[2], ux, uz, JUMP.ahead, 0.3);
    low = !!knee && !chest;
  }
  if (low || (rise > JUMP.min && rise < JUMP.max)) {
    bot.jumpRequest = true;
    bot._jumpAt = now + JUMP.every;
  }
}

/** Local mod: the way out for a man in a shut cell (the escape in
 *  `execInfantryMoveTo`). The nearest free cell (`resolveFree`) was often
 *  behind the wall he spawned against at Berlin's Soviet base (the spawn
 *  is under an overhang the map paints shut, open to the west), and he
 *  pushed into it all match. Here a search over the cells round him, up to
 *  `ESCAPE.cells` m, steps from cell to cell where his sphere sweeps clear
 *  at the hip and the chest, to the nearest cell free on the map; he walks
 *  that path a point at a time, and a stall on it picks again. */
export const ESCAPE = { cells: 10, hip: 0.6, chest: 1.1, radius: 0.3, reach: 0.6, stall: 30,
  /** Local mod: a search that found no way out is not run again for this long
   *  (s), and none sweeps more than `budget` times. A man on a ship's deck (a
   *  shut cell over the water) found none and searched all 441 cells again
   *  every tick: 6,400 sweeps a frame through the start of Wake. */
  retry: 2, budget: 600 };
const ESCAPE_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
function escapeShutCell(bot, nav) {
  const now = bot._now ?? 0;
  const [bx, by, bz] = bot.position;
  let e = bot._escape;
  if (e && e.nav === nav && !e.path && now - e.at < ESCAPE.retry) return null;
  if (e && e.nav === nav && e.path && !((bot._stalledTicks ?? 0) > ESCAPE.stall && now - e.at > 1)) {
    while (e.i < e.path.length - 1 && Math.hypot(e.path[e.i][0] - bx, e.path[e.i][1] - bz) < ESCAPE.reach) e.i++;
    return e.path[e.i];
  }
  const col = bot.world?.collider;
  const cs = nav.cellSize, R = ESCAPE.cells, W = 2 * R + 1;
  const gx0 = Math.floor(bx / cs), gz0 = Math.floor(-bz / cs);
  const centre = l => [(gx0 + (l % W) - R + 0.5) * cs, -(gz0 + Math.floor(l / W) - R + 0.5) * cs];
  let sweeps = 0;
  const clear = (x0, z0, x1, z1) => {
    if (!col?.sweepSphere) return true;
    const d = Math.hypot(x1 - x0, z1 - z0);
    if (d < 1e-3) return true;
    if (sweeps >= ESCAPE.budget) return false;
    sweeps += 2;
    for (const h of [ESCAPE.hip, ESCAPE.chest]) {
      if (wallAhead(col, x0, by + h, z0, (x1 - x0) / d, (z1 - z0) / d, d, ESCAPE.radius)) return false;
    }
    return true;
  };
  const prev = new Int32Array(W * W).fill(-2);
  const q = new Int32Array(W * W);
  let h = 0, t = 0, found = -1;
  const start = R * W + R;
  prev[start] = -1; q[t++] = start;
  while (h < t && found < 0 && sweeps < ESCAPE.budget) {
    const l = q[h++];
    const lx = l % W, lz = Math.floor(l / W);
    const [ax, az] = l === start ? [bx, bz] : centre(l);
    for (const [dx, dz] of ESCAPE_DIRS) {
      const nx = lx + dx, nz = lz + dz;
      if (nx < 0 || nz < 0 || nx >= W || nz >= W) continue;
      const nl = nz * W + nx;
      if (prev[nl] !== -2) continue;
      const gx = gx0 + nx - R, gz = gz0 + nz - R;
      if (gx < 0 || gz < 0 || gx >= nav.width || gz >= nav.height) continue;
      const [cx, cz] = centre(nl);
      if (!clear(ax, az, cx, cz)) continue;
      prev[nl] = l; q[t++] = nl;
      if (nav.blocked[gz * nav.width + gx] === 0) { found = nl; break; }
    }
  }
  let path = null;
  if (found >= 0) {
    path = [];
    for (let l = found; l !== start && l >= 0; l = prev[l]) path.unshift(centre(l));
  } else {
    const p = resolveFree(nav, bx, bz);
    path = p ? [p] : null;
  }
  bot._escape = e = { nav, path, i: 0, at: now };
  bot._stalledTicks = 0;
  return path?.[0] ?? null;
}

export function execInfantryMoveTo(bot, action, dt) {
  const target = action.waypoint || bot.waypoint;
  if (!target) return true;
  // `BBPGotoWaypoint3d::createPlan` 0x085b81e0: the move's clearance is
  // the waypoint's +0x14 (50 m from `orderAirBot`).
  if (bot.vehicle?.kind === 'air') {
    return bot._execPlaneMoveTo(target, action, action.waypointObject?.clearance ?? PLANE.cruiseClearance);
  }
  // A ship without a water map holds a straight line; with one it routes
  // like a hull, the helm in `_steerToward`.
  if (bot.vehicle?.kind === 'ship' && !bot._nav()) return bot._execBoatMoveTo(target, action);
  const speed = 1;
  // `walk` is the garrison patrol's gait (doctrine-garrison.js, INVENTION),
  // not a pose.
  if (action.stance === 'walk') bot.walkInput = true;
  // The move's own `actionStatusDecision` state (`BAPAMoveTo` +0x60): each
  // move starts at 0 (the ctor 0x08540350).
  if (bot.vehicle) bot._asd = action._asd ?? (action._asd = { state: 0 });

  const toTarget = Math.hypot(bot.position[0] - target[0], bot.position[2] - target[2]);
  let arrived = toTarget < (action.arrive ?? WAYPOINT_REACH_RADIUS);
  // Local mod (the fireteam play): a man on a tactical order a few metres
  // from a point he cannot get any closer to (a cover spot behind a wall or
  // under another man) is there. Otherwise his move never ended and he
  // turned 12 degrees one way and back every tick, standing and dropping,
  // with the cover plan's look waiting behind it.
  if (!arrived && !bot.vehicle && bot.waypoints?.tactical) {
    const now = bot._now ?? 0;
    const near = action._near ??= { best: toTarget, at: now, x: bot.position[0], z: bot.position[2] };
    const alongRoute = bot.route && !bot.route.failed && Math.hypot(bot.position[0]-near.x, bot.position[2]-near.z) > 3;
    if (alongRoute) { near.x = bot.position[0]; near.z = bot.position[2]; }
    if (alongRoute || toTarget < near.best - NEAR_PROGRESS) { near.best = toTarget; near.at = now; }
    else if (toTarget < NEAR_ENOUGH && now - near.at > NEAR_STALL) arrived = true;
    else if (now - near.at > STUCK_STALL) {
      // Wedged far from it: back off and sidestep for a moment, then plan the
      // way afresh; after `STUCK_TRIES` of those he stays where he is.
      action._unstuck = (action._unstuck ?? 0) + 1;
      // Each time: the cell he is walking into, if this mod opened it (the
      // engine's paint had it shut), is shut again for every bot
      // (nav-open.js `closeOpenedCell`): the map learns where it was wrong.
      const st = bot._dbgSteer;
      const navNow = bot._nav();
      if (st && navNow) {
        const sx = st[0] - bot.position[0], sz = st[1] - bot.position[2];
        const sl = Math.hypot(sx, sz) || 1;
        if (closeOpenedCell(navNow, bot.position[0] + sx / sl * 1.0, bot.position[2] + sz / sl * 1.0)) bot.route = null;
      }
      if (action._unstuck > STUCK_TRIES) arrived = true;
      else {
        bot._unstickUntil = now + STUCK_BACKOFF;
        bot._unstickSide = Math.random() < 0.5 ? -1 : 1;
        bot.route = null;
        near.at = now;
        near.best = toTarget;
      }
    }
    if (!arrived && now < (bot._unstickUntil ?? -Infinity)) {
      bot.moveForward = -0.6;
      bot.moveStrafe = bot._unstickSide ?? 1;
      bot._lastThrottle = 0;
      return false;
    }
  }
  // Local mod (the tactical doctrines): a tank driving to a point that has
  // not moved `HULL_STUCK.move` m in `HULL_STUCK.after` s is on a corner or
  // a wall: it backs off `HULL_STUCK.back` s, turning one way, and plans its
  // way afresh. The engine's decision kept pushing it into the building (the
  // owner: tanks stuck on corners took forever to reach the front).
  const groundDriver = bot.vehicle?.drives && (bot.vehicle.kind === 'tank' || bot.vehicle.kind === 'ground');
  const recoverHull = groundDriver && (bot.waypoints?.tactical || bot._tacticalDoctrine);
  if (!arrived && recoverHull) {
    const now = bot._now ?? 0;
    const H = bot._hullStuck ??= { x: bot.position[0], z: bot.position[2], at: now };
    if (Math.hypot(bot.position[0] - H.x, bot.position[2] - H.z) > HULL_STUCK.move) { H.x = bot.position[0]; H.z = bot.position[2]; H.at = now; }
    else if (now - H.at > HULL_STUCK.after && !(now < (bot._hullBackUntil ?? -Infinity))) {
      bot._hullBackUntil = now + HULL_STUCK.back;
      bot._hullBackSteer = bot._hullBackSteer ? -bot._hullBackSteer : (bot.random() < 0.5 ? -1 : 1);
      bot.route = null;
      H.at = now + HULL_STUCK.back;
      HULL_STUCK.count++;
      // Repeated shunts in the same small area: this hull cannot carry
      // this order. Use normal seat exit and continue on foot if it is safe.
      if (!H.origin || Math.hypot(H.x-H.origin[0], H.z-H.origin[1]) > 10) {
        H.origin = [H.x, H.z]; H.tries = 0;
      }
      if (++H.tries >= 4 && !bot.targetVisible && bot.navGrid && isWalkable(bot.navGrid, H.x, H.z)) {
        bot.exitRequest = true;
        bot._strandedHull = { id: bot.vehicle.vehicleId ?? bot.vehicle.id, until: now + 45 };
      }
    }
    if (now < (bot._hullBackUntil ?? -Infinity)) {
      bot.moveForward = friendAhead(bot, bot._vehicleForward(), null, -1) ? -FRIEND_AHEAD.crawl : -1;
      bot.moveStrafe = bot._hullBackSteer;
      bot._lastThrottle = -1;
      return false;
    }
  }
  if (arrived && bot.vehicle?.kind === 'ship' && bot.vehicle.drive?.state) {
    // `EntryBoatMoveTo::execute` 0x08613d60 inside the move's radius:
    // `BoatControl::resetControls` brakes, and the move is done only once
    // the hull is at or under 1 m/s along its heading.
    const v = bot.vehicle.drive.state.velocity;
    const f = bot._vehicleForward();
    const r = boatResetControls(v.x * f[0] + v.z * f[1]);
    bot.moveForward = r.throttle; bot.moveStrafe = 0; bot._lastThrottle = 0;
    return r.done;
  }
  if (arrived) { bot.moveForward = 0; bot._lastThrottle = 0; return true; }
  if (!bot.vehicle) {
    // The move's own pose (`BAPAMoveTo`'s component, bot-pose.js `movePose`:
    // stand, prone once the attacker strength passes its own threshold),
    // asked on every tick the move steers (`EntryInfanteryMoveTo::execute`
    // 0x08616270 with `getControl`, vt+0x78; not on the arriving tick). The
    // entries ask only once the move hands them a point
    // (`EntryMoveToObjectMediumSoldier::execute` 0x0861ecc0 returns before
    // the pose while the move's `getSecondPoint` flag is clear), and a
    // finding move's point is the budgeted search's (`getNewIntermediatePathPos`
    // 0x0852ab60 after `BotMain::updatePathfinding`): a move made this tick
    // asks nothing yet (INFERRED; the viewer's route is found at once). So
    // the one tick another behaviour wins in a fight stands nobody up.
    action._pose ??= movePose(bot.random);
    action._poseTicks = (action._poseTicks ?? 0) + 1;
    if (action._poseTicks > 1) bot._requestPose(bot._poseOf(action._pose, bot._now ?? 0, 'control'));
    // Local mod: a tactical man on the move gets up (a prone pose left over
    // from cover stuck to him, and he crawled the street).
    if (bot.waypoints?.tactical && action._poseTicks > 1) {
      const armor = bot.world?.armorOf?.(bot.playerId);
      const health = armor?.maxHitPoints > 0 ? armor.hitPoints / armor.maxHitPoints : 1;
      if (!(bot.isUnderFire && health < 0.5)) bot._requestPose('stand');
    }
  }

  // `_resetInput` has zeroed this tick's word; the stall test wants the
  // throttle the body was given last tick. A soldier's speed is the ground he
  // covered, not his velocity: that is re-set to the command every grounded
  // tick, so a body wedged under a ramp read a full run and never stalled.
  const soldier = bot._player()?.soldier;
  const hullV = bot.vehicle?.drive?.state?.velocity;
  const bodySpeed = hullV ? Math.hypot(hullV.x, hullV.z)
    : (soldier?.travelSpeed ?? soldier?.speed ?? 0);
  bot.moveForward = bot._lastThrottle ?? 0;
  if (!bot.vehicle) {
    predictObstacles(bot);
    bot._trackContact(soldier);
  }
  if (bot._trackObstruction(bodySpeed, dt)) {
    // The path failed (`+0xc = 3`): next tick rebuilds it around the
    // obstacles, or walks straight at the goal after repeated failures. A
    // wedged hull's backing out is `actionStatusDecision`'s, in its move.
    bot.route = null;
  }

  // The searcher's last free position on its own map (`AIObjectMobile`
  // +0x20, kept by `positionChanged` 0x085d5b30 whenever the position is
  // valid), where `initPathfinding` 0x0852a0d0 starts a route from a
  // blocked cell (`getValidPosition`, Information vt+0x20).
  const navNow = bot._nav();
  if (navNow && isWalkable(navNow, bot.position[0], bot.position[2])) {
    bot._validPos = { nav: navNow, pos: [bot.position[0], bot.position[2]] };
  }
  // Keep an approach point inside the move's arrival circle, leaving
  // clearance for the follower to pop the last point before its centre.
  const arrivalRadius = recoverHull ? Math.max(0, (action.arrive ?? WAYPOINT_REACH_RADIUS) - 2) : 0;
  let route = bot._ensureRoute(target, arrivalRadius);
  // Local mod: a tactical man standing in a shut cell (spawned wedged
  // against the geometry at Berlin's Soviet base, or pushed into one) walks
  // to the nearest open metre first; his route starts from there.
  if (!bot.vehicle && bot.waypoints?.tactical) {
    const navHere = bot._nav();
    if (navHere && !isWalkable(navHere, bot.position[0], bot.position[2])) {
      const out = escapeShutCell(bot, navHere);
      if (out && Math.hypot(out[0] - bot.position[0], out[1] - bot.position[2]) > 0.3) {
        bot._steerToward(out[0], out[1], speed);
        bot._dbgSteer = out;
        bot._lastThrottle = bot.moveForward;
        return false;
      }
    }
  }
  if (route) {
    bot._extendRoute();
    bot._popPassed();
    const point = bot._lookAhead();
    if (point) {
      bot._steerToward(point[0], point[1], speed);
      bot._dbgSteer = point;
      bot._lastThrottle = bot.moveForward;
      jumpAhead(bot, point);
      return false;
    }
    // No point yet because the first leg is still being widened (one search
    // a tick, `extendRoute`): the route stands and the next tick searches
    // wider. Failing it here threw the widening away; the retry started again
    // from the narrow box, so a first leg the third widening would have closed
    // never was, and a hull held its throttle at 0 for good.
    if (!route.widen) route.failed = true;
  }
  // No route: the map cannot see a way, or the level has no map. The
  // engine's bot stands still on state 3 until a re-plan; here a soldier
  // walks straight at the goal so a squad without a map still moves. A
  // hull does not: driven blind it wedges itself against the paint's walls.
  if (bot.vehicle && bot._nav()) {
    bot.moveForward = 0; bot.moveStrafe = 0; bot._lastThrottle = 0;
    return false;
  }
  bot._steerToward(target[0], target[2], speed);
  bot._dbgSteer = [target[0], target[2]];
  bot._lastThrottle = bot.moveForward;
  return false;
}

/** `BoatMoveTo`: the helm on a straight line to the point. */
export function execBoatMoveTo(bot, target, action) {
  const m = bot.vehicle;
  const st = m.drive?.state;
  if (!st) return true;
  const r = boatControl({
    forward: bot._vehicleForward(), velocity: [st.velocity.x, st.velocity.z],
    toTarget: [target[0] - st.position.x, target[2] - st.position.z], radius: m.radius ?? 10,
  });
  bot.moveForward = r.throttle;
  bot.moveStrafe = VEHICLE_YAW_SIGN * r.steer;
  bot._dbgSteerAngle = r.angle;
  bot._dbgSteer = [target[0], target[2]];
  bot._lastThrottle = bot.moveForward;
  return r.arrived;
}
