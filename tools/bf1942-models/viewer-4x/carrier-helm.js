// Local mod (features/carrier-crews): bots who crew their side's carriers.
//
// Retail's AI never moves a carrier: both carriers' AI templates declare `setMaxSpeed 0`
// (`maps/_shared/vehicle-ai.json`), and `bot-plans.js` `steerBoat` holds such a hull on
// station (features/bot-boats-and-beaching). Coral Sea's Hornet and Hiryu carry no engine at
// all. So a carrier's crew was a bot waiting on her deck for a plane to spawn.
//
// Two things here, both INVENTION:
//  - `crewFloor`: what a carrier's helm and a warship's AA seat are worth to `BBChange`
//    (bot-mount.js) at the least, on foot and in the seat, so a bot on deck mans the guns and
//    one takes the helm, and stays. A plane on the deck still outbids them: its 60 m/s
//    move term is worth several times these.
//  - `carrierPatrol`: the captain's own course. He keeps her within `stationRadius` of where
//    he found her, in open water the boat map rates `clearLevel` or better, inside the combat
//    area, `enemyFlagClear` from any flag the enemy holds, and changes leg whenever the water
//    ahead closes in. He steams at `speed`, not the hold the template asks for.
import { nearestOnHull } from './hull-repair.js';
import { isWalkable, freeLevel } from './nav-search.js';
import { combatAreaRect, terrainRect } from './combat-area.js';

export const CARRIER_CREW = {
  /** A drivable carrier's helm, while nobody of his side holds it. Above a landing craft
   *  in her davit (`craft-davits.js`, its urgency x3, about 120), under a plane. */
  helm: 150,
  /** A gun seat with `setIsAntiAircraft` on any warship (not a landing craft's gun). */
  aa: 150,
  /** How far along the deck (horizontal metres) a man inside her hull presses Use for one of her posts. */
  useWithin: 35,
};

export const CARRIER_HELM = {
  /** m/s: a carrier turns slowly, and a slow one turns inside what the boat map sees. */
  speed: 6,
  /** m: how far from her station (where her captain took over) she patrols. */
  stationRadius: 450,
  /** m: no leg ends nearer a flag the enemy holds. */
  enemyFlagClear: 700,
  /** m: inside the combat area by at least this. */
  edgeClear: 200,
  /** The boat map's free level a leg's end and its line need (2^level cells clear). */
  clearLevel: 4,
  /** m: a leg is done this near its end. */
  arrive: 120,
  /** s: the longest one leg is held. */
  legSeconds: 120,
  /** m: how far ahead of the bow the water must stay open, or he turns for a new leg. */
  lookAhead: 260,
  tries: 24,
};

/**
 * Local mod (INVENTION): a warship's captain (a destroyer, a battleship, a submarine on the
 * surface) takes station off the nearest flag his side does not hold, inside the range of his
 * guns, where his gunners give the island fire and meet the other side's ships doing the
 * same. Stock, the hull went where the plan sent it, and on Midway both destroyers sailed out
 * of the combat area and were lost there. The carrier's patrol (`carrierPatrol`) with these.
 */
export const WARSHIP_HELM = {
  ...CARRIER_HELM,
  speed: 10,
  /** m: legs end this far round the flag at most... */
  stationRadius: 900,
  /** m: ...and no nearer than this to it, so she stays afloat off its beach. */
  standOff: 350,
  enemyFlagClear: 0,
  closeIn: true,
};

/** Whether the bot holds a warship's helm (not a carrier's, not a landing craft's). */
export function captainsWarship(bot) {
  const m = bot.vehicle;
  return !!(m?.naval && m.drives && m.kind === 'ship' && !m.carrier && !m.landingCraft
    && !LANDING_CRAFT.test(m.template ?? ''));
}

/** Where a warship takes station: the nearest flag his side does not hold, else where he is. */
function warshipStation(bot) {
  const [px, pz] = [bot.position[0], bot.position[2]];
  let best = null, bestD = Infinity;
  for (const f of bot.world?.flags ?? []) {
    if (!f?.position || f.team === bot.team) continue;
    const d = Math.hypot(f.position[0] - px, f.position[2] - pz);
    if (d < bestD) { bestD = d; best = [f.position[0], f.position[2]]; }
  }
  return best ?? [px, pz];
}

const LANDING_CRAFT = /lcvp|daihatsu|landing|higgins/i;

/** The floor `BBChange` scores a candidate seat (or the seat held) at. */
export function crewFloor(c) {
  if (!c) return 0;
  if (c.carrier && c.isRoot && c.drives) return CARRIER_CREW.helm;
  if (c.naval && c.antiAircraft && !LANDING_CRAFT.test(c.template ?? '')) return CARRIER_CREW.aa;
  return 0;
}

/** Whether the bot holds a carrier's helm that he should sail. */
export function captainsCarrier(bot) {
  const m = bot.vehicle;
  return !!(m?.carrier && m.drives && m.kind === 'ship');
}

function openWater(nav, x, z, level) {
  if (!nav) return true;
  return isWalkable(nav, x, z) && freeLevel(nav, x, z) >= level;
}

function lineOpen(nav, x0, z0, x1, z1, level) {
  const d = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.ceil(d / 40));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (!openWater(nav, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, level)) return false;
  }
  return true;
}

function enemyFlagDistance(bot, x, z) {
  let best = Infinity;
  for (const f of bot.world?.flags ?? []) {
    if (!f?.position || !f.team || f.team === bot.team) continue;
    best = Math.min(best, Math.hypot(f.position[0] - x, f.position[2] - z));
  }
  return best;
}

/** A point is a good leg end: open, inside, clear of the enemy. */
function legOk(bot, nav, rect, x, z, spec) {
  if (!openWater(nav, x, z, spec.clearLevel)) return false;
  if (rect && !(x >= rect.minX + spec.edgeClear && x <= rect.maxX - spec.edgeClear
                && z >= rect.minZ + spec.edgeClear && z <= rect.maxZ - spec.edgeClear)) return false;
  return enemyFlagDistance(bot, x, z) >= spec.enemyFlagClear;
}

/**
 * The captain's next leg end, `[x, z]`: a random point of his station circle that passes
 * `legOk` and can be reached in a straight open line, the farthest from the enemy's flags of
 * a few tried; the station itself when none does.
 */
export function pickLeg(bot, state, nav, rand = Math.random, spec = CARRIER_HELM) {
  // A level that declares no rectangle is bounded by its terrain (combat-area.js `bounds`): Midway.
  const rect = combatAreaRect(bot.world?.extras) ?? terrainRect(bot.world?.extras);
  const [hx, hz] = state.home;
  const [px, pz] = [bot.position[0], bot.position[2]];
  let best = null, bestScore = -Infinity;
  for (let i = 0; i < spec.tries; i++) {
    const a = rand() * Math.PI * 2;
    const r = spec.stationRadius * (0.35 + 0.65 * Math.sqrt(rand()));
    const x = hx + Math.cos(a) * r, z = hz + Math.sin(a) * r;
    if (Math.hypot(x - px, z - pz) < spec.arrive * 2) continue;
    if (spec.standOff && Math.hypot(x - hx, z - hz) < spec.standOff) continue;
    if (!legOk(bot, nav, rect, x, z, spec)) continue;
    if (!lineOpen(nav, px, pz, x, z, spec.clearLevel - 1)) continue;
    // A warship closes on her station; a carrier keeps as far from the enemy as she may.
    const score = spec.closeIn ? -Math.hypot(x - hx, z - hz) + rand() * 300
      : Math.min(enemyFlagDistance(bot, x, z), 3000) + rand() * 400;
    if (score > bestScore) { bestScore = score; best = [x, z]; }
  }
  // A warship's station is a flag ashore: with no water round it that passes, she holds where she is.
  return best ?? (spec.closeIn ? [px, pz] : [hx, hz]);
}

/**
 * The captain's helm this tick: where to steer and how fast. `state` is the bot's own
 * (`bot._carrierHelm`), made here. Returns `{ x, z, speed }`.
 */
export function carrierPatrol(bot, now, nav, spec = CARRIER_HELM) {
  const m = bot.vehicle;
  let state = bot._carrierHelm;
  if (!state || state.vehicleId !== m.vehicleId) {
    state = bot._carrierHelm = { vehicleId: m.vehicleId, home: [bot.position[0], bot.position[2]], target: null, since: now };
  }
  const [px, pz] = [bot.position[0], bot.position[2]];
  const f = bot._vehicleForward?.() ?? [0, 1];
  const ahead = [px + f[0] * spec.lookAhead, pz + f[1] * spec.lookAhead];
  const closing = !lineOpen(nav, px, pz, ahead[0], ahead[1], spec.clearLevel - 1);
  const done = !state.target || Math.hypot(state.target[0] - px, state.target[1] - pz) < spec.arrive
    || now - state.since > spec.legSeconds;
  // Turning off a closing shore asks again at most every few seconds, so a turn has time to bite.
  if (done || (closing && now - state.since > 6)) {
    if (spec.closeIn) state.home = warshipStation(bot);
    state.target = pickLeg(bot, state, nav, Math.random, spec);
    state.since = now;
  }
  return { x: state.target[0], z: state.target[1], speed: spec.speed };
}

/** A free crew post (`crewFloor`) of his side on the hull he stands in (inside its box): the
 *  soldier brain hands such a man to the engine's Change, which seats him. */
export function crewPostAboard(bot) {
  for (const c of bot.vehicleCandidates ?? []) {
    if (c.occupiedBy != null || !(crewFloor(c) > 0)) continue;
    if (c.hullTeam && c.hullTeam !== bot.team) continue;
    const q = nearestOnHull(c, bot.position);
    if (Math.hypot(q[0] - bot.position[0], q[1] - bot.position[1], q[2] - bot.position[2]) < 2) return true;
  }
  return false;
}
