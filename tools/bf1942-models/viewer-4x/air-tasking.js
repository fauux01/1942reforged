// Local mod (INVENTION, the whole module): the pilots hear what their side
// has seen (features/bot-air-war, 2026-11-17).
//
// The engine's bot senses through a frustum along where it looks
// (`bot-sense.js` `BotSenses.sense`), and a pilot looks down his nose: flying
// level at 100 m over the front, the tanks and the men under him are almost
// never in it, so he flew his orders in circles and fought only what crossed
// his nose (the owner, 2026-11-17: "they usually just take off and goes high
// and goes in circles, there's rarely dropping bombs, never strafe ground
// targets").
//
// Here a pilot with nothing in sight is told, as by radio, of up to
// `maxRadioed` enemies his side has spotted in the last `fresh` seconds
// (`SideKnowledge.t0`, which every bot's sightings refresh) within `range` m.
// Each goes into his memory as a sighting not now in view (`seen: false`,
// `lost: true`), the record the engine keeps for an enemy that went out of
// sight: its point follows the enemy's live place, the Fire behaviour scores
// it (`spottedEnemies` is every entry, seen or lost), and it is erased 60 s
// later unless he sees it. The attack itself is the engine's
// (`BBPFire3d`: the approach, the aim, guns or bombs by the weapon it picks,
// the break), and once his nose finds the target his own senses take over.
//
// Which enemies: a fighter takes enemy aircraft first, then hulls, then men;
// a plane that carries bombs takes hulls first (the gun emplacements, tanks
// and artillery its bombs are for), then men, then aircraft. Nearer first
// within each.

import { playerPosition } from './bot-sense.js';

export const AIR_TASKING = {
  /** How often a pilot is told (s). */
  every: 2.0,
  /** A side's sighting this recent is passed on (s). */
  fresh: 8.0,
  /** How far from the pilot (m, 3D). */
  range: 900,
  /** At most this many radioed targets in his memory at once. */
  maxRadioed: 2,
  /** Rank by kind (lower first): fighters, then bombers. */
  fighterOrder: { air: 0, hull: 1, man: 2 },
  bomberOrder: { hull: 0, man: 1, air: 2 },
};

/** Whether the bot's plane carries bombs: a weapon whose rounds fall. */
export function carriesBombs(bot) {
  return (bot.weapons ?? []).some(w => {
    const name = String(w?.name ?? w?.template ?? w?.weapon ?? '');
    return /bomb/i.test(name) || w?.isBomb === true;
  });
}

/** What an enemy is to a pilot: 'air', 'hull' or 'man'. */
function kindOf(bot, id, player) {
  const info = bot._unitInfo?.(id) ?? null;
  if (info?.air) return 'air';
  if (info?.vehicle || info?.seats?.length || player?.occupancy || player?.vehicle) return 'hull';
  return 'man';
}

/**
 * The radio pass for one bot (bot-perception.js `sensePass`, after the
 * memory update). Does nothing unless he flies a plane. Returns the ids
 * added this pass (for the `?shots` readout).
 */
export function radioPilot(bot, now) {
  if (bot.vehicle?.kind !== 'air' || !bot.vehicle.drives) return null;
  const senses = bot.senses;
  const knowledge = senses?.knowledge;
  const world = bot.world;
  if (!senses || !knowledge || !world?.players) return null;
  if (now - (bot._airTaskAt ?? -Infinity) < AIR_TASKING.every) return null;
  bot._airTaskAt = now;
  let radioed = 0;
  for (const m of senses.memory.values()) {
    if (m.seen) return null;                 // he has his own target in sight
    if (m.radioed) radioed++;
  }
  if (radioed >= AIR_TASKING.maxRadioed) return null;
  const me = bot._player?.();
  const myTeam = me?.team ?? bot.team ?? null;
  const at = bot.position;
  const order = carriesBombs(bot) ? AIR_TASKING.bomberOrder : AIR_TASKING.fighterOrder;
  const picks = [];
  for (const [id, t0] of knowledge.t0) {
    if (now - t0 > AIR_TASKING.fresh || senses.memory.has(id)) continue;
    const player = world.players.get(id);
    if (!player || player.team === myTeam || world.armorOf?.(id)?.destroyed) continue;
    const pos = playerPosition(player);
    if (!pos) continue;
    const d = Math.hypot(pos[0] - at[0], pos[1] - at[1], pos[2] - at[2]);
    if (d > AIR_TASKING.range) continue;
    const kind = kindOf(bot, id, player);
    picks.push({ id, pos, d, rank: order[kind] ?? 3, team: player.team ?? 0, kind });
  }
  picks.sort((a, b) => a.rank - b.rank || a.d - b.d);
  const added = [];
  for (const p of picks.slice(0, AIR_TASKING.maxRadioed - radioed)) {
    senses.memory.set(p.id, { id: p.id, seen: false, lastSeen: knowledge.t0.get(p.id), lost: true, lostAt: now,
                              pos: [...p.pos], team: p.team, shots: [], hits: [], local: null, offset: null,
                              radioed: true });
    added.push(`${p.kind}:${p.id}`);
  }
  if (added.length) {
    AIR_TASKING_STATS.radioed += added.length;
    bot._airTaskLast = added;
  }
  return added;
}

/** What the radio has passed on (`?shots`). */
export const AIR_TASKING_STATS = { radioed: 0 };

// --- The crews: a bomber does not leave its gunners on the runway ---------
//
// The engine's pilot takes off as soon as he is in (`BBPIdle3d` /
// `BBPGotoWaypoint3d`), and an aircraft's gunner seat is weighed at half a
// land seat's (bot-units.js `seatFactor`), so the B-17 left with its pilot
// alone (the owner, 2026-11-17: "Bombers usually take off with just one
// pilot, no machine gunners"). Two rules here:
//  * A free gunner seat of an aircraft that has a pilot and stands on the
//    ground is weighed `crewSeatFactor` times (bot-mount.js, on foot), and
//    the commander sends the nearest free man within `crewReach` m to it
//    with a board order (doctrine-commander.js `_crewAircraft`), as it
//    crews its tanks.
//  * The pilot holds on the ground while a bot of his side is walking to one
//    of its seats (`crewComing`, from the bots' chosen Change targets), at
//    most `crewWaitMax` s after he got in.

AIR_TASKING.crewSeatFactor = 3.0;
/** A pilot waits at most this long after he got in (s): 160 m at a soldier's 5 m/s is 32 s. */
AIR_TASKING.crewWaitMax = 45.0;
AIR_TASKING.crewReach = 160.0;
/** At most this share of a side's men in or walking to aircraft (the commander's orders). */
AIR_TASKING.crewShare = 0.4;

/** vehicleId of every aircraft a bot pilots and that still stands. */
const waitingOnGround = new Set();

/** Whether an aircraft has a bot pilot and stands on the ground (last pass). */
export function groundedWithPilot(vehicleId) { return waitingOnGround.has(vehicleId); }

/** vehicleId -> how many bots on foot are walking to one of its seats. */
const boarding = new Map();

/** Once a referee pass, before the bots run (bot-referee.js). */
export function noteBoarders(bots) {
  boarding.clear();
  waitingOnGround.clear();
  for (const b of bots) {
    const m = b.vehicle;
    if (m) {
      if (m.kind === 'air' && m.drives && !b._airborne) {
        const st = m.drive?.state;
        const speed = st ? Math.hypot(st.velocity.x, st.velocity.y, st.velocity.z) : 0;
        if (speed <= 3) waitingOnGround.add(m.vehicleId ?? m.id);
      }
      continue;
    }
    // Walking to an aircraft's seat: his own Change, or a board order.
    const c = b._changeResult?.best?.cand;
    if (c && c.kind === 'air' && !c.drives) boarding.set(c.vehicleId, (boarding.get(c.vehicleId) ?? 0) + 1);
    const o = b.waypoints;
    if (o?.kind === 'WPBoard' && o.airCrew) boarding.set(o.vehicleId, (boarding.get(o.vehicleId) ?? 0) + 1);
  }
}

/** Whether a bot pilot on the ground waits for crew this tick. */
export function waitsForCrew(bot, now) {
  const m = bot.vehicle;
  if (!m || m.kind !== 'air' || !m.drives || bot._airborne) return false;
  const st = m.drive?.state;
  const speed = st ? Math.hypot(st.velocity.x, st.velocity.y, st.velocity.z) : 0;
  if (speed > 3) return false;                     // already rolling: go
  if (now - (bot._lastChangeAt ?? now) > AIR_TASKING.crewWaitMax) return false;
  return (boarding.get(m.vehicleId ?? m.id) ?? 0) > 0;
}

// --- The bomb run ----------------------------------------------------------
//
// The engine's attack loop (`attackRunStep`, `BBPFire3d`) starts its aim
// inside 0.9 of the weapon's range (a bomb's `maxRange` is 200 m: 180 m)
// with the target in sight, and fires when the bomb's predicted miss is
// inside the target's precision (about 6 m). A bomb let go at 100 m and
// 60 m/s lands about 220 m ahead, so on El Alamein the Bf 110 ran in, saw
// its target at 140 m, never had a miss under 31 m, overflew and came round,
// for minutes, without a bomb (the owner: "the bombers usually don't bother
// much with bomb targets", "there's rarely dropping bombs").
//
// Here a bomb against a ground target is a level run: fly at the target at
// `altitude` m over it, work out where a bomb let go now lands (the plane's
// own velocity, the page's gravity, no drag: 0.1 m/s^2 for a 250 kg bomb)
// and where the target will be by then (its velocity times the fall), and
// let go when the bomb's landing reaches it along the track: within half of
// what the plane covers between two of the bot's own updates (a bot is
// updated a few times a second under the page's AI budget, and at 60 m/s a
// fixed window was flown through between two), and within `lateral` m
// across. Past it (or overflown unlined), fly on `breakDistance` m and come
// round for the next run. The target need not be in sight: its place is
// what the side knows.

export const LEVEL_BOMB = {
  on: true,
  /** Height over the target for the run (m). */
  altitude: 70,
  /** The move's own clearance over the ground on the way (m). */
  clearance: 40,
  /** A bomb that lands this near the target is let go (m): across the track,
   *  and short of it along the track on top of half an update's travel. */
  tolerance: 9,
  lateral: 8,
  /** The update interval assumed for the first tick of a run (s). */
  firstDt: 0.2,
  /** The run only releases with the target this far ahead in the heading. */
  alignCos: 0.8,
  /** Fly on this far after a pass before turning back (m). */
  breakDistance: 350,
  breakHeight: 110,
  /** A target higher than this over the ground is in the air: no bomb run (m). */
  aloft: 15,
  /** A target behind the plane and this near: the pass is over, bombs or not (m). */
  passedWithin: 150,
};

/**
 * One tick of a level bomb run. `state` { phase: 'run' | 'break', fired,
 * breakFrom } is advanced in place. `position` / `velocity` / `forward` are
 * the plane's, `target` [x, y, z] the target's, `gravity` the bombs' (signed
 * or not), `ground` the ground height under the target. Returns `{ phase,
 * goal, clearance, fire, miss, dist, fall, agl }`: `goal` is where to fly.
 */
export function levelBombStep(state, { position, velocity, forward, target, targetVel = [0, 0, 0], gravity = 14.73,
                                       ground = null, now = null }) {
  const g = Math.abs(gravity) || 14.73;
  const ty = Number.isFinite(target[1]) ? target[1] : (ground ?? 0);
  const dt = now !== null && Number.isFinite(state.lastNow) ? Math.min(1, Math.max(0, now - state.lastNow)) : LEVEL_BOMB.firstDt;
  if (now !== null) state.lastNow = now;
  const dx = target[0] - position[0], dz = target[2] - position[2];
  const dist = Math.hypot(dx, dz);
  const vh = Math.hypot(velocity[0], velocity[2]) || 1;
  const along = (velocity[0] * dx + velocity[2] * dz) / (vh * Math.max(dist, 1e-3));
  const h = position[1] - ty;
  const vy = velocity[1];
  const fall = h > 0 ? (vy + Math.sqrt(vy * vy + 2 * g * h)) / g : 0;
  const ix = position[0] + velocity[0] * fall, iz = position[2] + velocity[2] * fall;
  // Where the target will be when the bomb gets there.
  const lx = target[0] + (targetVel[0] ?? 0) * fall, lz = target[2] + (targetVel[2] ?? 0) * fall;
  const miss = Math.hypot(ix - lx, iz - lz);
  // Along the track (+: the landing is still short of it) and across it.
  const hx = velocity[0] / vh, hz = velocity[2] / vh;
  const short = (lx - ix) * hx + (lz - iz) * hz;
  const across = Math.abs((lx - ix) * hz - (lz - iz) * hx);
  const agl = h;
  if (state.phase === 'break') {
    const from = state.breakFrom ?? position;
    const run = Math.hypot(position[0] - from[0], position[2] - from[2]);
    if (run >= LEVEL_BOMB.breakDistance) { state.phase = 'run'; state.fired = false; }
    else {
      const f = Math.hypot(forward[0], forward[2]) || 1;
      return { phase: 'break', fire: false, miss, dist, fall, agl, clearance: LEVEL_BOMB.clearance,
               goal: [position[0] + forward[0] / f * LEVEL_BOMB.breakDistance, ty + LEVEL_BOMB.breakHeight,
                      position[2] + forward[2] / f * LEVEL_BOMB.breakDistance] };
    }
  }
  // The target falling behind (after a release, or within `passedWithin`):
  // the pass is over. Overflown without lining up (close, and not ahead):
  // go round.
  if ((along < 0 && (state.fired || dist < LEVEL_BOMB.passedWithin))
      || (!state.fired && dist < 40 && along < LEVEL_BOMB.alignCos)) {
    state.phase = 'break';
    state.breakFrom = [...position];
    return levelBombStep(state, { position, velocity, forward, target, targetVel, gravity, ground, now: null });
  }
  const reach = 0.5 * vh * dt;
  const fire = h > 5 && along >= LEVEL_BOMB.alignCos && across <= LEVEL_BOMB.lateral
    && short <= reach + 2 && short >= -LEVEL_BOMB.tolerance;
  if (fire) state.fired = true;
  return { phase: 'run', fire, miss, dist, fall, agl, clearance: LEVEL_BOMB.clearance,
           goal: [target[0], ty + LEVEL_BOMB.altitude, target[2]] };
}
