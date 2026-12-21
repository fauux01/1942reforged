// The soldier brain (local mod, INVENTION): how a man on foot on a tactical
// order fights, written for the way a player attacks rather than ported.
//
// The engine's bots choose one of eight behaviours a tick (bot-decision.js)
// and each takes the whole soldier: Fire stands him still for as long as he
// has a target, TakeCover puts him down, the pose code lays a firing man
// prone for ten seconds. Built for bots that hold a point and trade shots,
// that loop met every push of the commander and the fireteams with a street
// of men standing and shooting (the owner, Berlin, both sides, 19 tickets
// left). Here one brain owns the soldier and writes the inputs a player has
// (move, strafe, look, fire, stance) every tick, from the same parts the
// engine's bots use: the senses and target choice (bot-perception.js), the
// aim (`execMouseTurretAimAt`) and trigger (`execTrigger`: the friend in the
// line and the blind give-up), and the legs (`execInfantryMoveTo`:
// the route, the body checks, the way out of a shut cell, the jumps).
//
// What a man does, every tick, from his order and what he sees:
//   advance  nothing to fight: runs his route to his order's point, the gun
//            on a known enemy if there is one;
//   bound    an enemy in sight within `engageRange`: fire and movement. He
//            runs `boundMove` s to the nearest cover toward his goal (or
//            along his route), shooting on the move, then stops in it
//            `boundShoot` s, crouched. Exposed soldiers under fire move
//            sooner, and nearby teammates can choose different spots;
//   rush     an assault order within `assaultRange` of its point: runs at
//            it, shooting, grenades at what he cannot see;
//   close    an enemy within `closeRange`: fights him where he is, stepping
//            side to side;
//   hunt     at an assault point and nobody in sight: after the enemy he
//            last saw;
//   hold     on a hold order inside its area: crouched, the gun on the last
//            threat, in cover toward the enemy when there is any.
// The kits' parts (`roleOf`): a medic heals the most hurt friend near when
// no enemy is close, crouched or flat; a man under half health goes to the
// nearest medic; a sniper goes off on his own to vantage points on the
// enemy's flank with a line to them, shoots flat out to 250 m, moves on when
// he cannot see from there, and backs off from a man close; an AT soldier keeps the rocket for vehicles and men
// close. A machine gunner has longer firing phases. A man just spawned runs for the front, shooting on the move.
// A man boarding or leaving a vehicle or posted on a gun, and every man not
// on a tactical order keep the engine's behaviours. The grenade flight (bot-aim.js
// `fleeGrenade`) overrides any of it.

import { crewPostAboard } from './carrier-helm.js';
import { damagedHulls } from './hull-repair.js';
import { execMouseTurretAimAt, execTrigger, tacticalGrenade, PLAN_ACTION } from './bot-plans.js';
import { isWalkable, navHeight, traceClear } from './nav-grid.js';
import { TACTICAL } from './bot-decision.js';
import { playerPosition } from './bot-sense.js';
import { wireIndex, wireAt } from './bot-wire.js';
import { SPOT } from './spotting.js';
import { traitsOf, humanlike, HUMAN_STATS } from './bot-traits.js';
import { humanUseOf, humanFightSpot } from './human-atlas.js';

export const BRAIN = {
  enabled: true,
  engageRange: 80,
  closeRange: 14,
  assaultRange: 35,
  boundMove: [2.5, 4.0],
  boundShoot: [1.8, 3.2],
  coverSearch: 16,
  /** A cover spot may be this much farther from his goal than he is. */
  coverBack: 3,
  /** Metres behind the cover from the threat. */
  coverOffset: 0.8,
  /** Hurt below this and under fire, he goes prone in the shooting phase. */
  hurtProne: 0.35,
  /** Seconds between two strafe turns at close range. */
  strafeEvery: [0.8, 1.6],
  /** Seconds a stance is kept before another (the body's change takes time). */
  stanceHold: 1.5,
  /** At an assault point with no enemy in sight, he goes after the last one
   *  he saw within `huntRange` m in the last `huntFor` s. */
  huntRange: 150,
  huntFor: 30,
  holdHunt: 30,
  scoutArea: 10,
  scoutEvery: 12,
  /** A move that ended farther than this from its point gave up. */
  arriveSlack: 6,
  detourMin: 12,
  detourMax: 25,
  detourFor: 8,
  /** No hunt within this of an enemy base (an uncapturable flag). */
  baseKeep: 80,
};

/** Within `r` m of a base (an uncapturable flag) of the other side. */
export function nearEnemyBase(bot, p, r) {
  for (const f of bot.world?.flags ?? []) {
    if (f.uncapturable && f.position && f.team && f.team !== bot.team
        && Math.hypot(f.position[0] - p[0], f.position[2] - p[2]) <= r) return true;
  }
  return false;
}

/** The kits' parts (`roleOf`, from the kit's name, any mod's). */
export const ROLES = {
  /** Trails his team (doctrine-fireteam.js `medicBack`) and fights with it. */
  medic: {},
  engineer: { engageRange: 55, moveScale: 1.15 },
  /** A lone wolf: goes to vantage points of his own on the enemy's flank
   *  (not with his team), shoots flat out to `engageRange`, backs off from a
   *  man nearer than `tooClose`. */
  sniper: { standoff: true, engageRange: 250, tooClose: 35,
            /** Seconds to get the scope up on a new target, more the nearer
             *  it is (a man close fills the scope and crosses it fast); how
             *  fast the gun turns scoped (a quarter of the free 4 counts); a
             *  pistol inside `pistolInside` m. */
            scopeTime: 1.1, scopeNear: 0.04, scopeNearFrom: 30, scopeCounts: 1, pistolInside: 18,
            /** His vantage: `vantageMin`..`vantageMax` m from the enemy he
             *  watches, `flankMin`..`flankMax` radians off his own side's
             *  line to it; a new one after `idleFor` s there with nobody in
             *  sight, or `blindFor` s flat with a target he cannot see. */
            vantageMin: 80, vantageMax: 170, flankMin: 0.5, flankMax: 1.9, idleFor: 15, blindFor: 3, vantageFor: 60 },
  /** Infantry past this is shot with the side arm, not the rocket. */
  at: { rocketInfantryMax: 15 },
  /** Longer firing phases and shorter moves. */
  gunner: { shootScale: 1.6, moveScale: 0.7, proneFrom: 30 },
};
/** A medic heals the most hurt friend under `below` within `search` m,
 *  when no enemy is in sight within `safe` m, from `reach` m; one he gets
 *  no nearer to in `giveUp` s is left for `skipFor` s. */
export const MEDIC_HEAL = { below: 0.6, search: 35, reach: 1.8, safe: 35, giveUp: 4, skipFor: 15, wireClear: 1.5 };
/** A man under `below` goes to the nearest medic within `search` m. */
export const SEEK_MEDIC = { below: 0.5, search: 40, near: 3, back: 10 };
/** The first `seconds` after a spawn he runs for the front and fights
 *  only what is within `engageMin` m (on the move). */
export const SPAWN_RUSH = { seconds: 20, engageMin: 30, jump: 15 };
/** Leaving the spawn: until he is `clear` m from where he spawned (at most
 *  `seconds` s), a man does not stop to heal or be healed, a sniper does not
 *  settle there to shoot, and only an enemy within `SPAWN_RUSH.engageMin` m
 *  stops him. Medics healing the men in their own base, the wounded walking
 *  back to them, and snipers shooting from the spawn kept a third of the
 *  Soviets in their base on Berlin at 128 a side. */
/** A side losing tickets (fewer flags than the enemy) pushes: in fire and
 *  movement the runs are `moveScale` as long and the halts `shootScale`, and
 *  past `engage` m he does not stop at all. On Berlin the Soviets, who hold
 *  only their base, traded shots at range out of the street from their
 *  spawn until their tickets ran out (the owner). */
export const PUSH = { engage: 50, moveScale: 1.6, shootScale: 0.5 };
export const EGRESS = { clear: 45, seconds: 60, vantageAvoid: 50, engageMin: 45 };

/** Per side, the medics the brain runs: playerId -> [x, y, z]. */
const MEDICS = new Map();

/** Counters for the runner (sim/run.mjs prints none; scripts read them). */
/** A window post: the door within `entryReach` m, each point of the way up
 *  within `pointReach` m and `levelSlack` m of its floor, no nearer for
 *  `stall` s and the post is given up. */
export const POST = { entryReach: 1.2, entryNear: 2.6, entryStall: 12, entryMove: 2,
  /** Within `directFrom` m of the door with no move for `directAfter` s, he
   *  steers straight at it for `directFor` s. */
  directFrom: 15, directAfter: 4, directFor: 4, pointReach: 0.8, passNear: 2, levelSlack: 1.3, stall: 5,
  /** The throttle up the path: a walk, so he turns on the landings. */
  pace: 0.6,
  /** At the window with nobody to shoot: up `watch` s, down `duck` s. */
  watch: 4, duck: 1.5,
  scanEvery: 1.6,
  /** A point this much over his feet and this near: he jumps (once a
   *  `jumpEvery` s). */
  jumpRise: 0.35, jumpNear: 1.8, jumpEvery: 0.8,
  /** A way down he could not follow is not asked for again for this long. */
  exitRetry: 10 };

export const BRAIN_STATS = { resupply: 0, exits: 0, exitFailed: 0, post: 0, postReached: 0, postFailed: 0, postFailDoor: 0, postFailClimb: 0, postTicks: 0, postFightTicks: 0, ticks: 0, detours: 0, heal: 0, seekMedic: 0, snipe: 0, vantage: 0, backoff: 0, hunt: 0, advance: 0, bound: 0, rush: 0, close: 0, hold: 0, fallback: 0, covers: 0 };

/** True when the brain ran the soldier this tick; false hands him to the
 *  engine's behaviours (bot.js). */
export function tickSoldier(bot, now, dt) {
  const o = bot.waypoints;
  // Finish a spawn-room walk once, before a ride or distant objective
  // can pull the soldier back toward a window. Leave later indoor orders alone.
  if (BRAIN.enabled && !bot.vehicle && (o?.tactical || bot._tacticalDoctrine) && bot.floors?.exitPath) {
    if (!bot._spawnWalk || bot._spawnWalk.life !== bot.lives) {
      bot._spawnWalk = { life: bot.lives, pending: bot.floors.inside(bot.position) && !bot.floors.upstairs(bot.position) };
    }
    const walk = bot._spawnWalk;
    if (walk.pending) {
      if (climbDown(bot, walk, now)) {
        bot.currentBehaviour = 'MoveTo';
        bot.stanceInput = 'stand';
        return true;
      }
      walk.pending = false;
    }
  }
  // A patrolling guard still uses his normal post order between contacts.
  // Leave seat entry and the patrol's arrival/pause bookkeeping alone.
  const patrolFight = o?.kind === 'WPPost' && o.phase === 'patrol' && (bot.targetVisible || bot.isUnderFire);
  if (!BRAIN.enabled || !o?.tactical || bot.vehicle || o.kind === 'WPBoard' || o.kind === 'WPLeave' || (o.kind === 'WPPost' && !patrolFight)) {
    if (bot._brain) bot._brain.owns = false;
    return false;
  }
  // Far from where he is going with a free seat near: the engine's Change
  // takes him to it (the brain has no boarding of its own; on El Alamein
  // whole sides walked kilometres past the jeeps).
  // Local mod (carrier-helm.js): so does a free gun or helm of the ship under him.
  if (!o.noMount && (rideNear(bot, o) || crewPostAboard(bot))) {
    if (bot._brain) bot._brain.owns = false;
    return false;
  }
  const B = bot._brain ??= { owns: false, phase: null, until: 0, cover: null, move: null, moveKey: null,
                             trigger: null, stance: 'stand', stanceAt: -Infinity, strafe: 1, strafeAt: 0, threat: null };
  const t = chooseTarget(bot, now);
  const [bx, , bz] = bot.position;
  const dT = t ? Math.hypot(t.targetPos[0] - bx, t.targetPos[2] - bz) : Infinity;
  if (!B.owns) { B.owns = true; bot.currentPlan = []; bot.planBehaviour = null; }
  BRAIN_STATS.ticks++;
  // His part, again whenever his kit changes (a respawn draws a new one).
  // (and when his weapons change: the page fills their data in after the spawn)
  if (B.roleKit !== bot.kit || B.roleWeapons !== bot.weapons || !B.role) { B.role = roleOf(bot); B.roleKit = bot.kit; B.roleWeapons = bot.weapons; }
  const role = B.role;
  const R = ROLES[role] ?? {};
  // A spawn (a body far from where it was a tick ago, or a new brain).
  if (!B.lastPos || Math.hypot(B.lastPos[0] - bx, B.lastPos[1] - bz) > SPAWN_RUSH.jump) { B.spawnAt = now; B.spawnPos = [bx, bz]; }
  B.lastPos = [bx, bz];
  // Still getting out of the spawn: near where he spawned, not long ago.
  if (B.egress !== false && B.spawnPos && (now - B.spawnAt > EGRESS.seconds || Math.hypot(B.spawnPos[0] - bx, B.spawnPos[1] - bz) > EGRESS.clear)) B.egress = false;
  if (now === B.spawnAt) B.egress = true;
  const egress = !!B.egress;
  // (Leaving the spawn is not running past the enemy: contact past
  // `SPAWN_RUSH.engageMin` is still fought by fire and movement after the
  // first `SPAWN_RUSH.seconds`. Run past, the Soviets on Berlin at 128 a
  // side died five to one in the street out of their base.)
  const fresh = now - (B.spawnAt ?? -Infinity) < SPAWN_RUSH.seconds;
  if (role === 'medic') medicsOf(bot.team).set(bot.playerId, bot.position);
  const hp = hurt(bot);
  const goal = orderPoint(bot);
  const dGoal = goal ? Math.hypot(goal[0] - bx, goal[2] - bz) : 0;
  const capturing = o.src === 'capture' && !!goal;
  const holding = o.kind === 'WPHold' && !o.assault;
  const inArea = dGoal <= Math.max(3, o.radius ?? 6);
  const seen = !!t?.visible;
  const engage = R.engageRange ?? BRAIN.engageRange;
  if (t?.visible) { seenMoving(B, t.targetPos, now); B.threat = [...t.targetPos]; B.threatAt = now; }
  else guessWhereHeWent(bot, B, now);
  const huntFor = BRAIN.huntFor * traitsOf(bot).hunt;
  if (B.threat && (now - B.threatAt > huntFor || Math.hypot(B.threat[0] - bx, B.threat[2] - bz) < 5)) B.threat = null;
  // ...never into the enemy's base: the hunt took the Germans on Berlin to
  // the door of the Soviet spawn, and the Soviets could not get out of it.
  const hunt = !!B.threat && now - B.threatAt < huntFor && Math.hypot(B.threat[0] - bx, B.threat[2] - bz) < BRAIN.huntRange
    && !nearEnemyBase(bot, B.threat, BRAIN.baseKeep);

  // The medic's work, and the hurt man's way to it.
  const calm = !egress && !(seen && dT < MEDIC_HEAL.safe);
  // Local mod (hull-repair.js): an engineer's patient is his side's most damaged hull near him.
  const patient = role === 'medic' && calm ? woundedFriend(bot, B, now)
    : role === 'engineer' && calm ? damagedHull(bot, B, now) : null;
  // A patient he gets no nearer to in `giveUp` s is left for `skipFor` s.
  if (patient) {
    const d = Math.hypot(patient.pos[0] - bx, patient.pos[2] - bz);
    const h = B.healing;
    if (!h || h.id !== patient.id || d < h.best - 1) B.healing = { id: patient.id, best: d, at: now };
    else if (d > MEDIC_HEAL.reach && now - h.at > MEDIC_HEAL.giveUp) { (B.skip ??= new Map()).set(patient.id, now + MEDIC_HEAL.skipFor); B.healing = null; }
  }
  // ...and never back the way he came: a medic farther from his goal than
  // he is (by `SEEK_MEDIC.back` m) waits for the next one up the line.
  let medic = role !== 'medic' && !egress && hp < SEEK_MEDIC.below && !(seen && dT < BRAIN.closeRange) ? nearestMedic(bot) : null;
  if (medic && goal && Math.hypot(medic[0] - goal[0], medic[2] - goal[2]) > dGoal + SEEK_MEDIC.back) medic = null;

  // Local mod: out of rounds for every gun he carries (a knife, a grenade
  // and a medic's pack are not guns): to the nearest supply depot of his
  // side, where its cycles rearm him (bot-referee.js `refillBot`).
  const depot = !egress && dryGuns(bot) ? nearestDepot(bot) : null;

  let mode;
  // A window post (nav-floors.js) to take or hold: everything but a medic's
  // work and a man fighting at arm's length on his way there goes through it.
  const postOrder = o.post && o.postPath && !o.failed ? o : null;
  if (B.post && B.post.order !== postOrder) B.post = null;
  // Finish the capture before pursuing a contact outside the circle.
  if (capturing && inArea) mode = 'hold';
  else if (capturing && (o.push || dGoal < BRAIN.assaultRange)) mode = 'rush';
  else if (patient) mode = 'heal';
  else if (postOrder && !(seen && dT < BRAIN.closeRange && !B.post?.there)) mode = 'post';
  else if (seen && dT < BRAIN.closeRange && !(o.assault && dGoal < BRAIN.assaultRange)) mode = 'close';
  else if (depot) mode = 'resupply';
  else if (medic) mode = 'seekMedic';
  // Local mod (features/bot-imperfections): settled at a firing spot, he fights from it.
  else if (B.stop?.settle && now < B.stop.until && seen && dT < engage && role !== 'sniper') mode = 'settle';
  else if (role === 'sniper' && seen && dT < R.tooClose && !egress) mode = 'backoff';
  else if (role === 'sniper' && t?.visible && dT < engage && !egress) mode = 'snipe';
  // The sniper's own way: to a vantage point on the enemy's flank, there flat.
  else if (role === 'sniper') mode = 'vantage';
  // Just spawned: to the front, shooting on the move at what is far off.
  else if (fresh && seen && dT >= SPAWN_RUSH.engageMin) mode = 'advance';
  // Still leaving the spawn: only a near enemy stops him to fight it out.
  else if (egress && seen && dT >= EGRESS.engageMin && !(o.assault && dGoal < BRAIN.assaultRange)) mode = 'advance';
  else if (o.assault && goal && dGoal < BRAIN.assaultRange && !inArea) mode = 'rush';
  // A defender goes after an attacker he saw near his area (`holdHunt` m
  // past its edge) rather than wait crouched for him to come round.
  else if (holding && inArea && !seen && hunt && goal && Math.hypot(B.threat[0] - goal[0], B.threat[2] - goal[2]) < (o.radius ?? 6) + BRAIN.holdHunt) mode = 'hunt';
  else if (holding && inArea) mode = 'hold';
  // A side losing tickets pushes (`o.push`, doctrine-commander.js): only an
  // enemy within `PUSH.engage` m stops him to fight it out; the rest he
  // shoots on the move.
  else if ((o.push || o.lane) && seen && dT >= PUSH.engage && dT < engage) mode = 'advance';
  else if (seen && dT < engage) mode = 'bound';
  else if (o.assault && inArea && hunt && !R.standoff) mode = 'hunt';
  else mode = 'advance';
  BRAIN_STATS[mode]++;
  // Local mod: what a man's change of mind sounds like (bot-shouts.js).
  if (mode !== B.lastMode) {
    // Never resume a half-finished run to a previous opponent's cover.
    B.phase = B.cover = B.coverFor = B.scout = null;
    if (!B.stop?.settle) B.stop = null;
    B.lastMode = mode; bot.onBrainMode?.(mode);
  }

  bot._dbgSteer = null;
  const fight = seen && dT < engage ? t : null;
  let stance = 'stand';
  let behaviour = 'MoveTo';
  switch (mode) {
    case 'advance': {
      // Local mod (features/bot-imperfections): a stop on the way, to look round or peek a corner.
      if (!fight && !egress && !capturing && pauses(bot, B, B.threat ?? null, now, fresh || !!o.push, dt, true)) { stance = B.stop?.spot && !B.stop.there ? 'stand' : B.stop?.stance ?? 'crouch'; behaviour = 'Scout'; break; }
      // There (a follow slot, a post): he waits, crouched, the gun out.
      // An area to be in (a radius of `scoutArea` m or more) and he is in
      // it: he works through it, a fresh spot every `scoutEvery` s, the
      // spots leaning to the nearest enemy flag, as the engine's Scout did.
      if ((o.radius ?? 0) >= BRAIN.scoutArea && inArea) {
        if (!B.scout || now > B.scout.until || Math.hypot(B.scout.p[0] - bx, B.scout.p[2] - bz) < 2) B.scout = scoutSpot(bot, goal, o.radius, now);
        legsTo(bot, B, B.scout?.p ?? goal, dt);
        behaviour = 'Scout';
        if (B.threat) aimOnly(bot, { targetPos: B.threat });
        break;
      }
      if (legsTo(bot, B, goal, dt)) { behaviour = 'Idle'; stance = 'crouch'; if (B.threat) aimOnly(bot, { targetPos: B.threat }); }
      else if (fight) { fireOnTheMove(bot, B, fight, now); B.phase = null; break; }
      // A known enemy out of sight: the gun on where he was, the legs on.
      if (t && !t.visible) aimOnly(bot, t);
      B.phase = null;
      break;
    }
    case 'post': {
      // To the building's door on the map, then up its floors by the post's
      // own path (his steering; the stairs are the body's to climb), then at
      // the window: crouched with the gun on the last threat, up to shoot.
      // A man already in a building (sent from one window to another, or
      // indoors when the order came) walks the floors from where he is: the
      // street door's path started eight metres under his feet.
      let P = B.post;
      if (!P) {
        const inside = bot.floors?.inside?.(bot.position);
        const own = inside ? bot.floors.pathFrom(bot.position, o.post) : null;
        P = B.post = { order: o, step: own ? 0 : -1, at: now, best: Infinity, there: false, path: own ?? o.postPath };
      }
      const path = P.path;
      const [, by] = bot.position;
      if (P.step < 0) {
        const e = path.entry;
        const d = Math.hypot(e[0] - bx, e[2] - bz);
        // At the door (the route's own arrival counts: a door cell against
        // a wall is often as near as it lets him), or given up on it.
        if (d > POST.entryReach && !(d < POST.entryNear && P.routeDone)) {
          // Progress is walking, not getting nearer: a route round a block
          // takes him farther from the door for a while, and a crowd in a
          // street holds him; he has failed only when he has not moved
          // `entryMove` m in `entryStall` s.
          if (!P.mark || Math.hypot(P.mark[0] - bx, P.mark[1] - bz) > POST.entryMove) { P.mark = [bx, bz]; P.at = now; }
          P.best = Math.min(P.best, d);
          // Near the door and stalled on the route: straight at it a while.
          if (d < POST.directFrom && now - P.at > POST.directAfter && now - P.at < POST.directAfter + POST.directFor) {
            bot._steerToward(e[0], e[2], POST.pace);
            behaviour = 'MoveTo';
            break;
          }
          if (now - P.at > POST.entryStall) {
            o.failed = true; BRAIN_STATS.postFailed++; BRAIN_STATS.postFailDoor++;
          }
          P.routeDone = legsTo(bot, B, e, dt);
          if (fight) fireOnTheMove(bot, B, fight, now);
          else if (t && !t.visible) aimOnly(bot, t);
          behaviour = 'MoveTo';
          break;
        }
        P.step = 0; P.at = now; P.best = Infinity;
      }
      if (P.step < path.points.length) {
        const p = path.points[P.step];
        const d = Math.hypot(p[0] - bx, p[2] - bz);
        // Passed it too: nearer the next point than this one is to it (at a
        // run he overshot the landings and went on up the next flight).
        const q = path.points[P.step + 1];
        const passed = q && Math.hypot(q[0] - bx, q[2] - bz) < Math.hypot(q[0] - p[0], q[2] - p[2]) && d < POST.passNear;
        if ((d < POST.pointReach || passed) && Math.abs(p[1] - by) < POST.levelSlack) { P.step++; P.at = now; P.best = Infinity; }
        else {
          if (d < P.best - 0.25) { P.best = d; P.at = now; }
          // No nearer in `stall` s: the way up is not what the floors said.
          // The order is given up; the doctrine posts him somewhere else.
          if (now - P.at > POST.stall) {
            o.failed = true; BRAIN_STATS.postFailed++; BRAIN_STATS.postFailClimb++;
          }
          bot._steerToward(p[0], p[2], POST.pace);
          // A step or a stair the body does not walk up: he jumps it.
          if (p[1] - by > POST.jumpRise && d < POST.jumpNear && !(now < (bot._jumpAt ?? -Infinity))) {
            bot.jumpRequest = true;
            bot._jumpAt = now + POST.jumpEvery;
          }
          behaviour = 'MoveTo';
          break;
        }
      }
      if (!P.there) {
        P.there = true;
        P.rotateAt = now + ((role === 'sniper' ? 30 : 13) + bot.random() * 9) * traitsOf(bot).patience;
        BRAIN_STATS.postReached++;
      }
      // Ask for another angle once the window is quiet or compromised.
      // With no other window, the commander returns him to ground duty.
      if (now >= P.rotateAt && (!fight?.visible || bot.isUnderFire)) o.rotate = true;
      bot.moveForward = 0;
      bot.moveStrafe = 0;
      BRAIN_STATS.postTicks++;
      // Local mod: a sniper at a window takes out his binoculars too.
      if (!fight && role === 'sniper' && glass(bot, B, now, false)) { stance = 'stand'; behaviour = 'Scout'; break; }
      if (fight) {
        if (bot.isUnderFire && now >= (P.peekUntil ?? 0)) {
          P.duckUntil = now + (0.8 + bot.random() * 0.7) * traitsOf(bot).patience;
          P.peekUntil = P.duckUntil + 1.5 + bot.random() * 2;
        }
        if (now < P.duckUntil) {
          aimOnly(bot, fight);
          stance = 'crouch';
          behaviour = 'TakeCover';
        } else {
          shoot(bot, B, fight, now);
          behaviour = 'Fire';
          BRAIN_STATS.postFightTicks++;
        }
      }
      else {
        // The gun on the last threat, else swept over the ground the post is
        // there to cover, a point every `POST.scanEvery` s, else out of the
        // window. Staring at one spot he saw nobody: past 27 m a bot's eyes
        // take in only a 60 then a 30 degree cone a pass (bot-sense.js
        // `FRUSTUM_FOV`), and a window's street is mostly 30..55 m off.
        const f = o.post.face, looks = o.postLooks ?? [];
        const L = looks.length ? looks[(Math.floor(now / POST.scanEvery) + hashId(bot.playerId)) % looks.length] : null;
        const ground = L ? [L[0], (bot._nav?.() ? navHeight(bot._nav(), L[0], L[1]) : by - o.post.height) + 1.2, L[1]] : null;
        aimOnly(bot, { targetPos: B.threat ?? (ground && Number.isFinite(ground[1]) ? ground : [bx + f[0] * 30, by + 1.4, bz + f[1] * 30]) });
        // He watches on his feet (crouched, his eye was under most sills and
        // he saw nobody) and ducks now and then; under fire with nothing to
        // shoot back at, he stays down.
        const cycle = POST.watch + POST.duck;
        const phase = (now + (hashId(bot.playerId) % 97) * 0.1) % cycle;
        stance = bot.isUnderFire || phase > POST.watch ? 'crouch' : 'stand';
        behaviour = 'TakeCover';
      }
      break;
    }
    case 'heal': {
      // To the friend; there, crouched (flat under fire), the pack on him.
      const d = Math.hypot(patient.pos[0] - bx, patient.pos[2] - bz);
      if (d > MEDIC_HEAL.reach) legsTo(bot, B, patient.pos, dt);
      else {
        const i = bot.weapons.findIndex(w => w?.healing);
        const ready = i >= 0 && wantWeapon(bot, B, i, now, true);
        execMouseTurretAimAt(bot, { targetId: patient.id, targetPos: [patient.pos[0], patient.pos[1] - 0.6, patient.pos[2]] });
        bot.isFiring = ready;
        stance = bot.isUnderFire ? 'prone' : 'crouch';
      }
      behaviour = 'Special';
      break;
    }
    case 'resupply': {
      // To the depot, out of the fight; in its reach, down until rearmed.
      const at = [depot.x, depot.y, depot.z];
      const d = Math.hypot(at[0] - bx, at[2] - bz);
      if (d > Math.max(1.5, depot.radius * 0.6)) legsTo(bot, B, at, dt);
      else { stance = bot.isUnderFire ? 'prone' : 'crouch'; if (B.threat) aimOnly(bot, { targetPos: B.threat }); }
      bot.isFiring = false;
      behaviour = 'TakeCover';
      break;
    }
    case 'seekMedic': {
      // To the medic, out of the fight; there, down, waiting for him.
      const d = Math.hypot(medic[0] - bx, medic[2] - bz);
      if (d > SEEK_MEDIC.near) legsTo(bot, B, medic, dt);
      else { stance = bot.isUnderFire ? 'prone' : 'crouch'; if (B.threat) aimOnly(bot, { targetPos: B.threat }); }
      behaviour = 'TakeCover';
      break;
    }
    case 'snipe': {
      // In sight: flat, always. Flat and his target hidden from him there
      // (`blindFor` s): the vantage is no good, he finds another.
      if (glass(bot, B, now, dT < R.tooClose * 2)) { stance = 'prone'; behaviour = 'Fire'; break; }
      shoot(bot, B, fight, now);
      stance = 'prone';
      const clear = bot._lineClear(bot._eye(), [fight.targetPos[0], fight.targetPos[1] + 1.0, fight.targetPos[2]]);
      if (clear || bot.stance !== 'prone') B.blindSince = null;
      else if (now - (B.blindSince ??= now) > R.blindFor) { B.vantage = null; B.blindSince = null; B.threat = [...fight.targetPos]; B.threatAt = now; }
      behaviour = 'Fire';
      break;
    }
    case 'vantage': {
      const focus = B.threat && now - B.threatAt < 60 ? B.threat : enemyFocus(bot, goal);
      const v = B.vantage;
      const there = v && Math.hypot(v.p[0] - bx, v.p[2] - bz) < 3;
      if (!v || now > v.until || (there && now - (v.arrivedAt ??= now) > R.idleFor)) B.vantage = focus ? vantagePoint(bot, focus, R, now, B.spawnPos) : null;
      // Leaving the spawn he shoots on the move what is in his way.
      if (egress && fight && B.vantage && !there) fireOnTheMove(bot, B, fight, now);
      if (B.vantage && !there) { legsTo(bot, B, B.vantage.p, dt); behaviour = 'Scout'; }
      else {
        stance = 'prone';
        if (focus) aimOnly(bot, { targetPos: focus });
        glass(bot, B, now, false);
        behaviour = 'TakeCover';
      }
      break;
    }
    case 'backoff': {
      // Too close for his rifle: back the way he came, shooting.
      const d = dT || 1;
      const back = [bx + (bx - fight.targetPos[0]) / d * 15, bot.position[1], bz + (bz - fight.targetPos[2]) / d * 15];
      legsTo(bot, B, back, dt);
      fireOnTheMove(bot, B, fight, now);
      behaviour = 'Fire';
      break;
    }
    case 'settle': {
      shoot(bot, B, fight, now);
      bot.moveForward = 0;
      bot.moveStrafe = 0;
      stance = B.stop.stance;
      behaviour = 'Fire';
      break;
    }
    case 'hunt': {
      // At his assault point with nobody in sight: after the enemy he saw
      // last (a player does not wait at a point for them to come).
      // Local mod (features/bot-imperfections): round a corner he peeks first.
      if (pauses(bot, B, B.threat, now, true)) { stance = 'crouch'; behaviour = 'Scout'; break; }
      legsTo(bot, B, B.threat, dt);
      behaviour = 'Scout';
      break;
    }
    case 'rush': {
      // Local mod (features/bot-imperfections): on the run in, a corner is peeked first.
      if (!fight && !egress && !(capturing && inArea) && pauses(bot, B, B.threat ?? null, now, true, dt, SETTLE.runIn)) { stance = B.stop?.spot && !B.stop.there ? 'stand' : B.stop?.stance ?? 'crouch'; behaviour = 'Scout'; break; }
      legsTo(bot, B, goal, dt);
      if (fight) fireOnTheMove(bot, B, fight, now);
      break;
    }
    case 'close': {
      shoot(bot, B, fight, now);
      if (now >= B.strafeAt) {
        // Vary the direction and check the short step before committing.
        const nav = bot._nav();
        const open = side => !nav || traceClear(nav, bx, bz,
          bx - Math.cos(bot.yaw) * side * 2, bz + Math.sin(bot.yaw) * side * 2, bot.obstacles);
        const side = bot.random() < 0.5 ? 1 : -1;
        B.strafe = open(side) ? side : open(-side) ? -side : 0;
        B.strafeAt = now + span(BRAIN.strafeEvery);
      }
      bot.moveForward = 0;
      bot.moveStrafe = B.strafe;
      bot.aimDownSights = false;
      behaviour = 'Fire';
      break;
    }
    case 'bound': {
      // Cut an exposed pause short under pressure. A soldier already
      // sheltered can finish his pause without constantly changing spots.
      const exposed = !B.cover || Math.hypot(B.cover[0] - bx, B.cover[2] - bz) > 1.2;
      const pressured = bot.isUnderFire && exposed;
      if (!B.phase || now >= B.until || (pressured && B.phase === 'shoot' && now >= B.reactAt)) {
        const first = !B.phase ? (pressured || bot.random() < 0.6 ? 'move' : 'shoot')
          : B.phase === 'move' ? 'shoot' : 'move';
        B.reactAt = now + 0.45 + bot.random() * 0.55;
        B.phase = first;
        B.until = now + span(first === 'move' ? BRAIN.boundMove : BRAIN.boundShoot) * (first === 'move' ? (R.moveScale ?? 1) : (R.shootScale ?? 1))
          * (o.push ? (first === 'move' ? PUSH.moveScale : PUSH.shootScale) : 1);
        if (first === 'move') {
          B.cover = coverToward(bot, goal ?? fight.targetPos, fight.targetPos);
          if (B.cover) BRAIN_STATS.covers++;
          // At the objective there is no forward leg left. Change angle
          // within the area instead of running at its centre repeatedly.
          B.flank = !B.cover && goal && inArea && o.radius >= 5
            ? scoutSpot(bot, goal, o.radius, now).p : null;
        }
      }
      // Not 'MoveTo': the page's no-progress net (bot-decision.js) measures a
      // MoveTo against the order's point, and a run to cover is not that.
      behaviour = 'Fire';
      if (B.phase === 'move') {
        const arrived = legsTo(bot, B, B.cover ?? B.flank ?? goal ?? fight.targetPos, dt);
        fireOnTheMove(bot, B, fight, now);
        // In his cover before the time is out: he shoots from it now.
        if (arrived) {
          B.phase = 'shoot';
          B.reactAt = now + 0.6;
          B.until = now + span(BRAIN.boundShoot);
        }
      } else {
        shoot(bot, B, fight, now);
        bot.moveForward = 0;
        bot.moveStrafe = 0;
        stance = (hp < BRAIN.hurtProne && bot.isUnderFire) || (R.proneFrom && dT > R.proneFrom) ? 'prone' : 'crouch';
        behaviour = 'Fire';
      }
      break;
    }
    case 'hold': {
      // Local mod (features/bot-imperfections): holding an area, he settles where players fought.
      if (!fight && !capturing && pauses(bot, B, B.threat ?? null, now, true, dt, true)) { stance = B.stop?.spot && !B.stop.there ? 'stand' : B.stop?.stance ?? 'crouch'; behaviour = 'Scout'; break; }
      if (fight) {
        if (B.coverFor !== o || B.coverEnemy !== fight.targetId || now >= (B.coverNext ?? 0)) {
          B.cover = coverToward(bot, goal, fight.targetPos, o.radius ?? 6);
          B.coverFor = o; B.coverEnemy = fight.targetId; B.coverNext = now + 2;
        }
        if (B.cover && Math.hypot(B.cover[0] - bx, B.cover[2] - bz) > 1.2) {
          legsTo(bot, B, B.cover, dt);
          fireOnTheMove(bot, B, fight, now);
        } else { shoot(bot, B, fight, now); stance = 'crouch'; }
        behaviour = 'Fire';
      } else if (goal && o.radius >= 5) {
        if (!B.scout || now >= B.scout.until || B.scout.order !== o) {
          const danger = B.threat ?? bot._nearestEnemyFlag?.()?.position;
          const cover = capturing && danger && coverToward(bot, goal, danger, o.radius);
          B.scout = cover ? { p: cover, until: now + 6 } : scoutSpot(bot, goal, o.radius, now);
          B.scout.order = o;
        }
        if (B.scout.watching || legsTo(bot, B, B.scout.p, dt)) {
          if (!B.scout.watching) {
            B.scout.watching = true;
            B.scout.until = now + 1.2 + bot.random() * 2.5;
          }
          stance = 'crouch';
        }
        if (B.threat) aimOnly(bot, { targetPos: B.threat });
        behaviour = 'Scout';
      } else {
        if (B.threat) aimOnly(bot, { targetPos: B.threat });
        stance = 'crouch';
        behaviour = 'TakeCover';
      }
      break;
    }
  }
  if (!fight && !bot._dbgSteer && !bot.isFiring && !bot.moveForward && !bot.moveStrafe &&
      !B.glass && !B.stop?.side && !['heal', 'post'].includes(mode) && now - (B.threatAt ?? -Infinity) > 2) {
    if (!B.scan || now >= B.scan.until) {
      const at = B.threat ?? bot._nearestEnemyFlag?.()?.position;
      const centre = at ? Math.atan2(at[0]-bx, at[2]-bz) : bot.yaw;
      B.scan = { yaw: centre + (bot.random()-0.5)*2.3, pitch: (bot.random()-0.55)*0.32,
                 until: now + 0.8 + bot.random()*1.8 };
    }
    bot._aimLook(B.scan.yaw, B.scan.pitch, 1.25);
  } else B.scan = null;
  setStance(bot, B, stance, now);
  bot.currentBehaviour = behaviour;
  return true;
}

// ---------------------------------------------------------------------------

/** Local mod (features/bot-imperfections), INVENTION: the stops a player makes on the move
 *  with nobody in sight. A look stop every `every` s (/ his patience), crouched for `look` s
 *  (x patience) looking round, once an enemy or an enemy flag is within `near` m. A corner
 *  stop where the way to a known enemy (or enemy flag) within `cornerRange` m is blocked here
 *  but open from `lean` m to one side: `corner` s (x patience), stepping out to look and back
 *  (`peekOut` s each way, `peekIn` s between). No two corner stops within `cornerGap` s. */
export const STOP = { every: [14, 28], look: [1.2, 3], near: 120, corner: [2, 4.5], cornerGap: 8,
  cornerRange: 70, lean: 1.6, peekOut: [0.45, 0.8], peekIn: [0.9, 2.2] };

const between = (bot, [a, b]) => a + bot.random() * (b - a);

/** True while he is stopped (this tick's legs and aim are set). `threat`: where he knows an
 *  enemy is; else the nearest enemy flag. `cornersOnly`: no stop just to look (a fresh
 *  spawn, a push, the run in to a flag, the hunt). `settleOk`: he may settle at a firing
 *  spot (on the walk, push or not, holding an area, and shorter on the run in to a flag, where
 *  it is `SETTLE.runIn`; not on the flag he is taking, or on the hunt). */
function pauses(bot, B, threat, now, cornersOnly = false, dt = 0, settleOk = false) {
  if (!humanlike(bot)) return false;
  const T = traitsOf(bot);
  if (B.stop) {
    if (now < B.stop.until && (B.stop.settle || !bot.isUnderFire)) { holdStop(bot, B, now, dt); return true; }
    if (B.stop.settle) B.settleNext = now + between(bot, SETTLE.gap) / T.patience;
    B.stop = null;
    B.stopEnd = now;
    B.nextStop = now + between(bot, STOP.every) / T.patience;
    return false;
  }
  B.nextStop ??= now + between(bot, STOP.every) / T.patience;
  if (now < (B.stopCheck ?? 0)) return false;
  B.stopCheck = now + 0.5;
  const [bx, , bz] = bot.position;
  const at = threat ?? bot._nearestEnemyFlag?.()?.position;
  if (!at) return false;
  const d = Math.hypot(at[0] - bx, at[2] - bz);
  if (settleOk && now >= (B.settleNext ?? 0) && settles(bot, B, at, now, settleOk === true ? 1 : settleOk)) return true;
  const side = now - (B.stopEnd ?? -Infinity) > STOP.cornerGap ? cornerAt(bot, at, d) : 0;
  if (!side && (cornersOnly || now < B.nextStop || d > STOP.near)) return false;
  B.stop = { at: [at[0], at[1] ?? bot.position[1], at[2]], side,
    until: now + between(bot, side ? STOP.corner : STOP.look) * T.patience,
    phase: 'in', next: now + between(bot, [0.3, 0.9]) };
  HUMAN_STATS[side ? 'cornerStops' : 'lookStops']++;
  holdStop(bot, B, now);
  return true;
}

/** The side (1 or -1, his strafe) from which `at` is in view though it is not from where he
 *  stands: a corner. 0 in the open, behind solid cover, or too near or far. */
function cornerAt(bot, at, d) {
  const nav = bot._nav?.();
  if (!nav || d > STOP.cornerRange || d < 8) return 0;
  const [bx, , bz] = bot.position;
  if (traceClear(nav, bx, bz, at[0], at[2], bot.obstacles)) return 0;
  const yaw = Math.atan2(at[0] - bx, at[2] - bz);
  for (const s of bot.random() < 0.5 ? [1, -1] : [-1, 1]) {
    const px = bx - Math.cos(yaw) * s * STOP.lean, pz = bz + Math.sin(yaw) * s * STOP.lean;
    if (traceClear(nav, bx, bz, px, pz, bot.obstacles) && traceClear(nav, px, pz, at[0], at[2], bot.obstacles)) return s;
  }
  return 0;
}

/** Local mod (features/bot-imperfections), INVENTION: a man settles for a spell where the
 *  level's players fought (the human atlas's `fight` layer, human-atlas.js). In a 16 m block
 *  whose fight use is `min` or more, each look (every 0.5 s) settles him with chance `chance`:
 *  he walks to the 4 m cell within `reach` m the players fired from most and holds it for
 *  `seconds` s x his patience, crouched (a camper prone, a cautious man half the time),
 *  fighting from it what comes. The next settle waits `gap` s / patience. On the run in to a
 *  flag a settle lasts `runIn` x as long: full spells there cost the side half its flags. */
export const SETTLE = { min: 0.25, chance: 0.2, reach: 12, seconds: [12, 35], gap: [20, 40], runIn: 0.4 };

function settles(bot, B, at, now, scale = 1) {
  const atlas = bot.world?.extras?.humanAtlas;
  const [bx, by, bz] = bot.position;
  const use = humanUseOf(atlas, bot.team, 'fight');
  if (!use || use(bx, bz) < SETTLE.min || bot.random() >= SETTLE.chance) return false;
  const nav = bot._nav?.();
  const spot = humanFightSpot(atlas, bot.team, bx, bz, SETTLE.reach,
    (x, z) => !nav || (isWalkable(nav, x, z) && traceClear(nav, bx, bz, x, z, bot.obstacles)));
  if (!spot) return false;
  const T = traitsOf(bot);
  B.stop = { settle: true, at: [at[0], at[1] ?? by, at[2]], side: 0, spot: [spot[0], by, spot[1]],
    stance: T.archetype === 'camper' || (T.archetype === 'cautious' && bot.random() < 0.5) ? 'prone' : 'crouch',
    until: now + between(bot, SETTLE.seconds) * T.patience * scale };
  HUMAN_STATS.settles++;
  return true;
}

/** Stopped: still, or at a corner the peek, out to `side` and back, eyes on the corner; a
 *  settle first walks to its spot. */
function holdStop(bot, B, now, dt = 0) {
  const S = B.stop;
  if (S.spot && !S.there) {
    if (!legsTo(bot, B, S.spot, dt) && now < S.until) return;
    S.there = true;
  }
  bot.moveForward = 0;
  bot.moveStrafe = 0;
  if (S.side) {
    aimOnly(bot, { targetPos: S.at });
    if (now >= S.next) {
      if (S.phase === 'in') { S.phase = 'out'; S.next = now + (S.leg = between(bot, STOP.peekOut)); HUMAN_STATS.peeks++; }
      else if (S.phase === 'out') { S.phase = 'back'; S.next = now + S.leg; }
      else { S.phase = 'in'; S.next = now + between(bot, STOP.peekIn); }
    }
    bot.moveStrafe = S.phase === 'out' ? S.side : S.phase === 'back' ? -S.side : 0;
  }
}

/** Local mod (features/bot-imperfections), INVENTION: how far ahead of where he lost a man he
 *  looks for him, `seconds` of the man's last pace, at most `max` m. */
export const GUESS = { seconds: 3, max: 18, minSpeed: 1 };

/** The pace of the man he is watching, smoothed over the last half second of sight. */
function seenMoving(B, p, now) {
  const dt = now - (B.seenAt ?? -Infinity);
  if (dt > 0 && dt < 0.5 && B.seenPos) {
    const k = Math.min(1, dt / 0.4);
    const vx = (p[0] - B.seenPos[0]) / dt, vz = (p[2] - B.seenPos[2]) / dt;
    B.seenVel = [B.seenVel[0] + (vx - B.seenVel[0]) * k, B.seenVel[1] + (vz - B.seenVel[1]) * k];
  } else B.seenVel = [0, 0];
  B.seenPos = [p[0], p[1], p[2]]; B.seenAt = now; B.guessed = false;
}

/** Once he has lost sight of a man who was moving, the hunt goes where the man was heading
 *  (on walkable ground), not to the spot he was last seen. */
function guessWhereHeWent(bot, B, now) {
  if (B.guessed || !B.threat || B.threatAt !== B.seenAt || now - B.seenAt < 0.3 || !humanlike(bot)) return;
  B.guessed = true;
  const [vx, vz] = B.seenVel ?? [0, 0];
  const v = Math.hypot(vx, vz);
  if (v < GUESS.minSpeed) return;
  const s = Math.min(GUESS.seconds * v, GUESS.max) / v;
  const x = B.threat[0] + vx * s, z = B.threat[2] + vz * s;
  const nav = bot._nav?.();
  if (nav && !isWalkable(nav, x, z)) return;
  B.threat = [x, B.threat[1], z];
  HUMAN_STATS.huntProjected++;
}

/** The engine's target choice (`chooseFiringTarget`), with the fields the
 *  plans read and the moment's pause on a new target (`TACTICAL.react*`). */
function chooseTarget(bot, now) {
  const t = bot._chooseFiringTarget(now);
  const changed = t.targetId !== bot.firingTarget;
  const previous = bot.senses.memory.get(bot.firingTarget);
  // Let a brief occlusion pass without bouncing to the next face. Keep
  // the identity only. The search uses B.threat and the trigger stays up.
  if (changed && !t.interrupt && previous?.lost && now - previous.lastSeen < 0.42) {
    bot.targetVisible = false;
    bot._handTrack = null;
    return null;
  }
  if (changed) {
    bot._handTrack = null;
    bot._brain.trigger = null;
  }
  if (!t.targetId) {
    bot.firingTarget = null; bot.targetPosition = null; bot.targetVisible = false; bot.targetScore = 0;
    return null;
  }
  if (changed) {
    const react = traitsOf(bot).react;
    bot._noticeAt = now + (0.09 + bot.random() * 0.13) * react;
    bot.firingTargetTime = now;
    bot._reactUntil = now + (TACTICAL.reactMin + bot.random() * (TACTICAL.reactMax - TACTICAL.reactMin)) * react;
  }
  bot.firingTarget = t.targetId;
  bot.targetPosition = t.targetPos;
  bot.targetVisible = !!t.visible;
  bot.targetScore = t.score;
  return t;
}

/** His legs toward `point` (x, y, z) on his route: the move's own executor,
 *  one action kept per point. True once there. */
function legsTo(bot, B, point, dt) {
  // A steering command can request a turn with zero throttle. Remember
  // this tick's route point so a simultaneous look cannot stall the turn.
  bot._dbgSteer = null;
  if (!point) return true;
  const now = bot._now ?? 0;
  // Upstairs in a building: down its stairs first. The route (one floor a
  // cell) took him out of the nearest window to the street under it.
  if (climbDown(bot, B, now)) return false;
  // In a cave, or for a hall in one: the tunnels' own graph (nav-caves.js), where the map has only the hill.
  if (bot.caves) {
    const c = caveLeg(bot, B, point, now);
    if (c === true) return false;
    if (c === 'there') return true;
    if (c) point = c;
  }
  const [bx, , bz] = bot.position;
  // On a detour round what stopped him: there, or out of time, and the
  // move to the point is tried afresh.
  if (bot.waypoints?.src === 'capture' && Math.hypot(point[0]-bx, point[2]-bz) < 12) B.detour = null;
  if (B.detour) {
    if (now > B.detour.until || Math.hypot(B.detour.p[0] - bx, B.detour.p[2] - bz) < 2.5) { B.detour = null; B.moveKey = null; }
    else { runMove(bot, B, B.detour.p, dt); return false; }
  }
  if (!runMove(bot, B, point, dt)) return false;
  // The move ends on a give-up too (`execInfantryMoveTo` after its back-offs):
  // short of the point he takes a detour and tries again, where the engine's
  // plans were rebuilt and tried again by themselves.
  if (Math.hypot(point[0] - bx, point[2] - bz) > BRAIN.arriveSlack) {
    BRAIN_STATS.detours++;
    B.detour = { p: detourPoint(bot, point), until: now + BRAIN.detourFor };
    B.moveKey = null;
    return false;
  }
  return true;
}

/** Follow the floor graph out of a spawn room or down from an upper floor
 *  (nav-floors.js `exitPath`) before any route of the map's; true while he
 *  is on his way. A way down he cannot follow (no nearer in `POST.stall`
 *  s) is dropped, and not asked for again for `POST.exitRetry` s. */
function climbDown(bot, B, now) {
  const F = bot.floors;
  if (!F?.exitPath || bot.vehicle) return false;
  let X = B.exit;
  if (!X) {
    if (now - (B.exitFailAt ?? -Infinity) < POST.exitRetry || (!B.pending && !F.upstairs(bot.position))) return false;
    const pts = F.exitPath(bot.position);
    if (!pts?.length) { B.exitFailAt = now; return false; }
    X = B.exit = { pts, step: 0, at: now, best: Infinity };
    BRAIN_STATS.exits++;
  }
  const [bx, by, bz] = bot.position;
  const p = X.pts[X.step];
  const d = Math.hypot(p[0] - bx, p[2] - bz);
  const q = X.pts[X.step + 1];
  const passed = q && Math.hypot(q[0] - bx, q[2] - bz) < Math.hypot(q[0] - p[0], q[2] - p[2]) && d < POST.passNear;
  if ((B.pending ? d < 0.45 : d < POST.pointReach || passed) && Math.abs(p[1] - by) < POST.levelSlack) {
    X.step++; X.at = now; X.best = Infinity;
    if (X.step >= X.pts.length) { B.exit = null; return false; }
    return true;
  }
  if (d < X.best - 0.25) { X.best = d; X.at = now; }
  if (now - X.at > POST.stall) { B.exit = null; B.exitFailAt = now; BRAIN_STATS.exitFailed++; return false; }
  bot._dbgSteer = [p[0], p[2]];
  bot._steerToward(p[0], p[2], POST.pace);
  if (p[1] - by > POST.jumpRise && d < POST.jumpNear && !(now < (bot._jumpAt ?? -Infinity))) {
    bot.jumpRequest = true;
    bot._jumpAt = now + POST.jumpEvery;
  }
  return true;
}

/** The caves' part of a move to `point` (nav-caves.js): null when neither he nor `point` is in a cave; else true
 *  while he walks the tunnels by his own steering, 'there' on the hall's floor, or the portal's apron (outside) for
 *  his route on the map to take him to first. A way he cannot follow (no nearer in `POST.stall` s) is dropped and
 *  not asked for again for `POST.exitRetry` s, the map's own route taking over meanwhile. */
function caveLeg(bot, B, point, now) {
  const C = bot.caves, p = bot.position;
  const hall = C.goalIn(point);
  const inCave = C.inside(p);
  if (!hall && !inCave) { B.cave = null; return null; }
  const key = hall ? `h${hall.k}` : `o${Math.round(point[0] / 25)},${Math.round(point[2] / 25)}`;
  if (B.cave && B.cave.key !== key) B.cave = null;
  if (!B.cave) {
    if (now < (B.caveRetry ?? -Infinity)) return null;
    let pts = null;
    if (inCave) pts = C.plan(p, point);
    else {
      // The portal to go in by, kept a while (a search over the graph for each portal).
      if (!B.caveIn || B.caveIn.key !== key || now > B.caveIn.until) B.caveIn = { key, m: C.entry(p, point), until: now + 10 };
      const m = B.caveIn.m;
      if (!m) return null;
      if (Math.hypot(m.out[0] - p[0], m.out[2] - p[2]) > CAVE.enterFrom) return m.out;
      pts = C.plan(p, point, m)?.slice(1) ?? null;
    }
    if (!pts?.length) { B.caveRetry = now + POST.exitRetry; return null; }
    B.cave = { key, pts, step: 0, at: now, best: Infinity };
  }
  const X = B.cave;
  const [bx, by, bz] = p;
  const q = X.pts[X.step];
  const d = Math.hypot(q[0] - bx, q[2] - bz);
  const n = X.pts[X.step + 1];
  const passed = n && Math.hypot(n[0] - bx, n[2] - bz) < Math.hypot(n[0] - q[0], n[2] - q[2]) && d < POST.passNear;
  if (d < (n ? CAVE.pointReach : CAVE.endReach) || passed) {
    X.step++; X.at = now; X.best = Infinity;
    if (X.step >= X.pts.length) { B.cave = null; return hall ? 'there' : null; }
    return true;
  }
  if (d < X.best - 0.25) { X.best = d; X.at = now; }
  if (now - X.at > POST.stall) { B.cave = null; B.caveRetry = now + POST.exitRetry; CAVE.failed++; return null; }
  bot._dbgSteer = [q[0], q[2]];
  bot._steerToward(q[0], q[2], CAVE.pace);
  if (q[1] - by > POST.jumpRise && d < POST.jumpNear && !(now < (bot._jumpAt ?? -Infinity))) {
    bot.jumpRequest = true;
    bot._jumpAt = now + POST.jumpEvery;
  }
  return true;
}
/** The caves' walk: `enterFrom` m from a portal's apron he goes in by the tunnel; a floor point is passed within
 *  `pointReach` m, the last within `endReach`; `failed` counts the ways given up. */
export const CAVE = { enterFrom: 4, pointReach: 1.2, endReach: 2.5, pace: 0.9, failed: 0 };

function runMove(bot, B, point, dt) {
  // A three-metre waypoint tolerance leaves a soldier in front of a
  // one-metre wall. Keep the normal route tolerance for long journeys.
  const precise = point === B.cover || point === B.scout?.p || point === B.flank;
  const key = `${Math.round(point[0])},${Math.round(point[2])}:${precise}`;
  if (B.moveKey !== key) {
    B.move = { type: PLAN_ACTION.InfantryMoveTo, arrive: precise ? 0.85 : undefined, waypoint: [point[0], point[1] ?? bot.position[1], point[2]] };
    B.moveKey = key;
  }
  return bot._execInfantryMoveTo(B.move, dt) === true;
}

/** A walkable spot `detourMin`..`detourMax` m off, within 70 degrees of the
 *  way to `point`, the one nearest it of a few tries. */
function detourPoint(bot, point) {
  const nav = bot._nav();
  const [bx, by, bz] = bot.position;
  const toward = Math.atan2(point[0] - bx, point[2] - bz);
  let best = null, bestD = Infinity;
  for (let k = 0; k < 10; k++) {
    const a = toward + (Math.random() - 0.5) * 2.4;
    const r = BRAIN.detourMin + Math.random() * (BRAIN.detourMax - BRAIN.detourMin);
    const x = bx + Math.sin(a) * r, z = bz + Math.cos(a) * r;
    if (nav && !isWalkable(nav, x, z)) continue;
    const d = Math.hypot(point[0] - x, point[2] - z);
    if (d < bestD) { bestD = d; best = [x, by, z]; }
  }
  if (best) return best;
  const a = toward + Math.PI + (Math.random() - 0.5);
  return [bx + Math.sin(a) * 8, by, bz + Math.cos(a) * 8];
}

/** Aim at the target and work the trigger, the legs as the move left them
 *  but turned to his new facing (he runs his route looking at the enemy). */
function fireOnTheMove(bot, B, t, now) {
  const steer = bot._dbgSteer;
  const recovering = bot.moveForward < 0 || now < (bot._unstickUntil ?? -Infinity);
  shoot(bot, B, t, now);
  if (recovering || !steer) return;
  let dx = steer[0] - bot.position[0], dz = steer[1] - bot.position[2];
  const d = Math.hypot(dx, dz);
  if (d < 0.3) { bot.moveForward = 0; bot.moveStrafe = 0; return; }
  dx /= d; dz /= d;
  // Strafe moves a soldier along (-cos yaw, sin yaw), forward along
  // (sin yaw, cos yaw) (measured on walking-body.js).
  const sy = Math.sin(bot.yaw), cy = Math.cos(bot.yaw);
  const f = dx * sy + dz * cy, st = -dx * cy + dz * sy;
  const m = Math.max(Math.abs(f), Math.abs(st)) || 1;
  bot.moveForward = f / m;
  bot.moveStrafe = st / m;
}

/** The gun on the target and the trigger (a grenade for a man behind cover). */
function shoot(bot, B, t, now) {
  if (!t || now < bot._noticeAt) return;
  let want = t.weaponIndex >= 0 ? t.weaponIndex : bot.weaponIndex;
  const R = ROLES[B.role] ?? {};
  const d = Math.hypot(t.targetPos[0] - bot.position[0], t.targetPos[2] - bot.position[2]);
  const gunIndex = reject => bot.weapons.findIndex(w => armed(w) && !reject(w));
  // The rocket is for vehicles, and men close by: farther infantry gets
  // the side arm.
  if (B.role === 'at' && ROCKET.test(bot.weapons?.[want]?.name ?? '')) {
    const type = bot._unitInfo?.(t.targetId)?.type ?? 'Infantry';
    if (type === 'Infantry' && d > ROLES.at.rocketInfantryMax) {
      const i = gunIndex(w => ROCKET.test(w.name ?? ''));
      if (i >= 0) want = i;
    }
  }
  // A sniper close up takes his pistol.
  if (B.role === 'sniper' && d < R.pistolInside) {
    const i = gunIndex(w => w === bot.weapons[0]);
    if (i >= 0) want = i;
  }
  // A blade is for arm's reach: past it a gun with rounds, and with none no
  // blade drawn to stab the air (bazooka men stood in the street stabbing at
  // 50 m: the rule above took the first weapon that was not the rocket, which
  // on the Soviet kit is the knife).
  if (MELEE.test(bot.weapons?.[want]?.name ?? '') && d > MELEE_REACH) {
    const i = gunIndex(() => false);
    if (i < 0) return;
    want = i;
  }
  // A throw only from a hand that has the grenade already, or can get it now;
  // once picked it stays wanted till it is thrown (`NADE.hold` s at most).
  // The chooser starts its cooldown the tick it picks, so the next tick
  // wanted the gun again and the grenade went back in the pouch unthrown.
  if (B.nade && (now > B.nade.until || !((bot.weapons?.[B.nade.i]?.rounds ?? 1) > 0) || B.nade.target !== t.targetId)) B.nade = null;
  if (!B.nade && now >= (B.weaponHold ?? -Infinity)) {
    const g = tacticalGrenade(bot, now);
    if (g >= 0) B.nade = { i: g, until: now + NADE.hold, target: t.targetId };
  }
  if (B.nade) want = B.nade.i;
  const ready = wantWeapon(bot, B, want, now);
  // The sniper's rifle: the scope comes up first, and it turns slowly once up.
  const scoped = B.role === 'sniper' && bot.weaponIndex === 0 && !B.nade;
  const weapon = bot.weapons?.[bot.weaponIndex];
  bot.aimDownSights = ready && t.visible && d >= 12 && armed(weapon) && !B.nade
    && bot.moveForward === 0 && bot.moveStrafe === 0;
  execMouseTurretAimAt(bot, { targetId: t.targetId, targetPos: t.targetPos,
    maxCounts: scoped ? R.scopeCounts : bot.aimDownSights ? 2 : undefined });
  if (!ready) return;
  if (scoped) {
    const moving = bot.moveForward !== 0 || bot.moveStrafe !== 0;
    if (B.scopeOn !== t.targetId || moving) {
      B.scopeOn = moving ? null : t.targetId;
      B.scopeAt = now + R.scopeTime + Math.max(0, R.scopeNearFrom - d) * R.scopeNear;
      return;
    }
    if (now < B.scopeAt) return;
  }
  if (!B.trigger || B.trigger.targetId !== t.targetId) {
    B.trigger = { type: PLAN_ACTION.Trigger, targetId: t.targetId, targetPos: [...t.targetPos], startedAt: now, timeout: Infinity, shots: 0 };
  }
  B.trigger.targetPos = t.targetPos;
  if (execTrigger(bot, B.trigger, now)) B.trigger = null;
}

/** One weapon change at a time: the one he wants is taken out (it is ready
 *  `WEAPON_SWITCH.time` s later) unless he took one out within
 *  `WEAPON_SWITCH.hold` s (`force`: the medic's pack, wanted now). True when
 *  the weapon in his hands is the one he wants and is ready. The brain's
 *  several choosers (the target's weapon, a grenade, the AT man's side arm,
 *  the pack) set the slot straight every tick before: it flicked from one
 *  to another, and a grenade left the hand the tick it was picked. */
export const WEAPON_SWITCH = { time: 0.6, hold: 2.0 };
/** A grenade picked stays in hand this long at most, waiting for its throw. */
export const NADE = { hold: 3.0 };
function wantWeapon(bot, B, i, now, force = false) {
  if (i < 0 || !bot.weapons?.[i]) return now >= (B.switchUntil ?? -Infinity);
  if (i !== bot.weaponIndex) {
    if (!force && now < (B.weaponHold ?? -Infinity)) return false;
    bot.weaponIndex = i;
    B.switchUntil = now + WEAPON_SWITCH.time;
    B.weaponHold = now + WEAPON_SWITCH.hold;
    return false;
  }
  return now >= (B.switchUntil ?? -Infinity);
}

/** Local mod: a sniper takes out his binoculars now and then, and what he sees
 *  he calls in (spotting.js, the only radio a bot has now). True while they are
 *  up: he holds his fire and stays where he is. `close`: not with a man on him. */
function glass(bot, B, now, close) {
  if (!bot.onSpot) return false;
  const g = B.glass;
  if (g && now >= g.until) {
    // Saw nobody: he looks again soon.
    B.glassNext = now + span(g.found ? SPOT.every : SPOT.again);
    B.glass = null;
    return false;
  }
  if (!g) {
    if (close || now < (B.glassNext ??= now + span(SPOT.first))) return false;
    B.glass = { until: now + SPOT.up, spotAt: now + SPOT.spotAt, done: false, found: 0 };
  }
  bot.isFiring = false;
  bot.moveForward = 0;
  bot.moveStrafe = 0;
  if (!B.glass.done && now >= B.glass.spotAt) {
    B.glass.done = true;
    B.glass.found = bot.onSpot() || 0;
  }
  return true;
}

function aimOnly(bot, t) {
  if (t?.targetPos) execMouseTurretAimAt(bot, { targetId: t.targetId ?? null, targetPos: t.targetPos });
}

/** The cover spot nearest his way to `goal`: a cover object or a wall's foot
 *  (bot-decision.js `coverCandidates`), the spot on its far side from the
 *  threat, open on the map, within `coverSearch` m of him (or `within` m of
 *  the goal on a hold), and no more than `coverBack` m farther from the goal
 *  than he is. [x, y, z] or null. */
function coverToward(bot, goal, threat, within = null) {
  const nav = bot._nav();
  const [bx, by, bz] = bot.position;
  const myGoal = goal ? Math.hypot(goal[0] - bx, goal[2] - bz) : 0;
  const candidates = [];
  for (const c of bot._coverCandidates() ?? []) {
    let ux = c.pos[0] - threat[0], uz = c.pos[2] - threat[2];
    const n = Math.hypot(ux, uz) || 1;
    ux /= n; uz /= n;
    const off = (c.radius ?? 0.5) + BRAIN.coverOffset;
    const sx = c.pos[0] + ux * off, sz = c.pos[2] + uz * off;
    const dMe = Math.hypot(sx - bx, sz - bz);
    if (dMe < 1.5 || dMe > BRAIN.coverSearch) continue;
    const dGoal = goal ? Math.hypot(sx - goal[0], sz - goal[2]) : 0;
    if (within !== null ? dGoal > within : dGoal > myGoal + BRAIN.coverBack) continue;
    if (nav && !isWalkable(nav, sx, sz)) continue;
    // Under pressure prefer nearby shelter. Vary close choices so a
    // whole squad doesn't always pick the same corner.
    const score = (bot.isUnderFire ? 0.35 * dGoal + dMe : dGoal + 0.5 * dMe)
      - 2 * (c.value ?? 1) + bot.random() * 1.8;
    candidates.push({ score, point: [sx, nav ? navHeight(nav, sx, sz) : by, sz] });
  }
  candidates.sort((a,b) => a.score - b.score);
  // A nearby prop only counts as cover if its geometry blocks the view.
  for (const {point} of candidates.slice(0, 3)) {
    if (!Number.isFinite(point[1])) point[1] = by;
    if (!bot._lineClear([threat[0], threat[1]+1.4, threat[2]],
                        [point[0], point[1]+0.8, point[2]])) return point;
  }
  return null;
}

const ROCKET = /bazooka|panzers?c?hreck|piat|rocket|faust/i;
const MELEE = /knife|bayonet|katana|shovel|sword|machete/i;
/** A blade reaches this far (m). */
const MELEE_REACH = 4;
/** A gun with rounds left: not a blade, the pack, or a thrown thing. */
const armed = w => !!w && !MELEE.test(w.name ?? '') && !w.healing && !w.indirect && (w.rounds ?? 1) > 0;

/** His part, from his kit's name (vanilla `Rus_Medic`, `German_Scout`,
 *  `GB_AT`...; the mods name theirs the same way) and his weapons. */
export function roleOf(bot) {
  const k = String(bot.kit ?? '');
  // The kit's name first: an engineer's wrench heals too (a hull).
  if (/medic/i.test(k) || (!k && bot.weapons?.some(w => w?.healing && /med|aid/i.test(w.name ?? '')))) return 'medic';
  if (/engineer/i.test(k)) return 'engineer';
  if (/scout|sniper/i.test(k)) return 'sniper';
  if (/(^|_)AT($|_)|anti.?tank/i.test(k) || bot.weapons?.some(w => ROCKET.test(w?.name ?? ''))) return 'at';
  if (/assault|support|gunner|(^|_)MG/i.test(k) && bot.weapons?.some(w => w?.burst)) return 'gunner';
  return 'rifle';
}

/** Local mod: whether every gun `bot` carries is out of rounds (a knife, a
 *  thrown weapon and a medic's pack do not count). False with no gun. */
function dryGuns(bot) {
  let guns = 0;
  const rocket = (bot.weapons ?? []).find(w => ROCKET.test(w?.name ?? ''));
  const rocketsGone = !!rocket && !((rocket.rounds ?? 1) > 0);
  for (const w of bot.weapons ?? []) {
    if (!w || w.healing || (w.maxRange ?? 0) <= 3 || /grenade|tnt|mine|satchel|explosive|detonator|molotov|smoke/i.test(w.name ?? '')) continue;
    guns++;
    // `rounds` is what he has left; a bot's `ammo` is the kit's -1, always.
    // An AT man with no rockets has lost what he carries the kit for.
    if ((w.rounds ?? 1) > 0 && !(rocketsGone && !ROCKET.test(w.name ?? ''))) return false;
  }
  return guns > 0;
}

/** Local mod: the nearest supply depot that serves `bot`'s side, within
 *  `RESUPPLY.range` m, or null. */
export const RESUPPLY = { range: 400 };
function nearestDepot(bot) {
  const depots = bot.world?.supplyField?.depots;
  if (!depots?.length) return null;
  let best = null, bd = RESUPPLY.range;
  const [bx, , bz] = bot.position;
  for (const dp of depots) {
    if (dp.team !== 0 && dp.team !== bot.team) continue;
    const at = dp.locate?.() ?? dp;
    if (!at || !Number.isFinite(at.x)) continue;
    const d = Math.hypot(at.x - bx, at.z - bz);
    if (d < bd) { bd = d; best = { x: at.x, y: at.y, z: at.z, radius: dp.radius ?? 5 }; }
  }
  return best;
}

function medicsOf(team) {
  let m = MEDICS.get(team);
  if (!m) MEDICS.set(team, m = new Map());
  return m;
}

/** The most hurt friend under `MEDIC_HEAL.below` within reach of his
 *  search, not himself, on foot: `{ id, pos }` or null. */
function woundedFriend(bot, B, now) {
  const w = bot.world;
  const wire = wireIndex(w?.collider);
  let best = null, bestHp = MEDIC_HEAL.below;
  for (const [id, p] of w?.players ?? []) {
    if (id === bot.playerId || !p || p.team !== bot.team || p.vehicle) continue;
    if (now < (B.skip?.get(id) ?? -Infinity)) continue;
    const a = w.armorOf?.(id);
    if (!a || a.destroyed || !(a.maxHitPoints > 0)) continue;
    const hp = a.hitPoints / a.maxHitPoints;
    if (hp >= bestHp) continue;
    const pos = playerPosition(p);
    if (!pos || Math.hypot(pos[0] - bot.position[0], pos[2] - bot.position[2]) > MEDIC_HEAL.search) continue;
    // Not a man in the wire, or against it: the medic who went to him was
    // the wire's next (the owner: medics stuck and died on it in turn).
    if (wire && wireAt(wire, pos[0], pos[2], MEDIC_HEAL.wireClear)) continue;
    best = { id, pos }; bestHp = hp;
  }
  return best;
}

/** Local mod (hull-repair.js): the most damaged hull of his side under `HULL_REPAIR.below`
 *  within `MEDIC_HEAL.search` m of him, `{ id, pos }` at its nearest point, or null. */
export const HULL_REPAIR = { below: 0.8 };
function damagedHull(bot, B, now) {
  if (!bot.weapons?.some(w => w?.healing)) return null;
  let best = null;
  for (const h of damagedHulls(bot, MEDIC_HEAL.search, HULL_REPAIR.below)) {
    if (now < (B.skip?.get(h.id) ?? -Infinity)) continue;
    if (!best || h.health < best.health) best = h;
  }
  return best && { id: best.id, pos: best.pos, health: best.health };
}

/** The nearest living medic of his side within `SEEK_MEDIC.search` m. */
function nearestMedic(bot) {
  const m = MEDICS.get(bot.team);
  if (!m) return null;
  let best = null, bestD = SEEK_MEDIC.search;
  for (const [id, pos] of m) {
    if (bot.world?.armorOf?.(id)?.destroyed) { m.delete(id); continue; }
    const d = Math.hypot(pos[0] - bot.position[0], pos[2] - bot.position[2]);
    if (d < bestD) { bestD = d; best = pos; }
  }
  return best;
}

/** Where the enemy is, for a sniper with no sighting: the nearest enemy
 *  flag, else his order's point. */
function enemyFocus(bot, goal) {
  const f = bot._nearestEnemyFlag?.();
  return f?.position ? [f.position[0], f.position[1], f.position[2]] : goal;
}

/** A sniper's vantage on `focus`: walkable, `vantageMin`..`vantageMax` m
 *  from it, swung `flankMin`..`flankMax` off the line from it to him (his
 *  side), with a clear line to it from a prone eye where one is found; of a
 *  few tries the one nearest him. */
function vantagePoint(bot, focus, R, now, avoid = null) {
  const nav = bot._nav();
  const [bx, , bz] = bot.position;
  const home = Math.atan2(bx - focus[0], bz - focus[2]);
  const fy = nav ? navHeight(nav, focus[0], focus[2]) : focus[1];
  let best = null, bestScore = Infinity;
  for (let k = 0; k < 24; k++) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const a = home + side * (R.flankMin + Math.random() * (R.flankMax - R.flankMin));
    const r = R.vantageMin + Math.random() * (R.vantageMax - R.vantageMin);
    const x = focus[0] + Math.sin(a) * r, z = focus[2] + Math.cos(a) * r;
    if (nav && !isWalkable(nav, x, z)) continue;
    const y = nav ? navHeight(nav, x, z) : bot.position[1];
    const sees = bot._lineClear([x, y + 0.5, z], [focus[0], fy + 1.2, focus[2]]);
    // Not back in the spawn he came out of (the nearest point to him often was).
    const inSpawn = avoid && Math.hypot(x - avoid[0], z - avoid[1]) < EGRESS.vantageAvoid;
    const score = Math.hypot(x - bx, z - bz) + (sees ? 0 : 400) + (inSpawn ? 600 : 0);
    if (score < bestScore) { bestScore = score; best = [x, y, z]; }
  }
  return best ? { p: best, until: now + R.vantageFor, arrivedAt: null } : null;
}

/** A ride for a man `RIDE.from` m or more from his order's point: a free
 *  ground seat (not a fixed gun) of a hull his side may take, its door
 *  within `RIDE.near` m. */
export const RIDE = { from: 200, near: 40 };
function rideNear(bot, o) {
  const p = o.point;
  if (!p || Math.hypot(p[0] - bot.position[0], (p.length === 2 ? p[1] : p[2]) - bot.position[2]) < RIDE.from) return false;
  for (const c of bot.vehicleCandidates ?? []) {
    if (c.occupiedBy != null || c.kind === 'air' || c.kind === 'gun' || !(c.maxSpeed > 0)) continue;
    if (c.hullTeam && c.hullTeam !== bot.team) continue;
    const e = c.entry ?? c.pos;
    if (e && Math.hypot(e[0] - bot.position[0], e[2] - bot.position[2]) < RIDE.near) return true;
  }
  return false;
}

/** The order's point as [x, y, z] (an order keeps [x, z]). */
export function orderPoint(bot) {
  const p = bot.waypoints?.point ?? bot.waypoint;
  if (!p) return null;
  return p.length === 2 ? [p[0], bot.position[1], p[1]] : p;
}

/** A spot in the order's area (`radius` m round `goal`) on the open map,
 *  on the side of the nearest enemy flag more often than not. */
function scoutSpot(bot, goal, radius, now) {
  const nav = bot._nav();
  const enemy = bot._nearestEnemyFlag?.();
  const lean = enemy?.position ? Math.atan2(enemy.position[0] - goal[0], enemy.position[2] - goal[2]) : null;
  for (let k = 0; k < 8; k++) {
    const a = lean !== null && Math.random() < 0.7 ? lean + (Math.random() - 0.5) * Math.PI : Math.random() * 2 * Math.PI;
    const r = radius * (0.3 + 0.6 * Math.random());
    const x = goal[0] + Math.sin(a) * r, z = goal[2] + Math.cos(a) * r;
    if (Math.hypot(x - bot.position[0], z - bot.position[2]) < 2.5) continue;
    if (nav && !isWalkable(nav, x, z)) continue;
    return { p: [x, bot.position[1], z], until: now + BRAIN.scoutEvery };
  }
  return { p: goal, until: now + BRAIN.scoutEvery };
}

function setStance(bot, B, want, now) {
  if (want !== B.stance && now - B.stanceAt < BRAIN.stanceHold && want !== 'stand') return;
  if (want !== B.stance) { B.stance = want; B.stanceAt = now; }
  bot.stanceInput = B.stance;
}

function hurt(bot) {
  const a = bot.world?.armorOf?.(bot.playerId);
  return a?.maxHitPoints > 0 ? a.hitPoints / a.maxHitPoints : 1;
}

function span([a, b]) { return a + Math.random() * (b - a); }

function hashId(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(h);
}
