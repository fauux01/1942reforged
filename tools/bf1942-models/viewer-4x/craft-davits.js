// Local mod (features/bot-boats-and-beaching, the owner 2026-12-14: "adjust the bots to want to go to landingboats
// instead of just jumping in the ocean to swim to shore from the large boats. If there is no landingboats atm spawned
// ... let them walk to these areas and wait for a new spawn ... let them wait for more passengers"). INVENTION
// throughout: retail's deck bots take a craft only through the ordinary Change, within its 50 m, and walk off the deck
// for their order point when none is near.
//
//  * `onShipDeck`: a man on foot standing over open water, above it: a ship's deck.
//  * There, a landing craft still in its davit (`held`, bot-units.js) is weighed out to `reach` and its urgency
//    multiplied by `boost` (bot-mount.js `urgencyChange`), so he walks to it rather than to the rail; only one such
//    craft is offered at a time (`boardingCraft`), so its crew gathers in it.
//  * `deckOrder`: with none standing near, his order point is the deck beside the nearest davit he has seen a craft
//    in (bot-referee.js, over whatever the strategic AI ordered), where he waits for the next.
//  * `holdForCrew`: a bot at the helm of a craft still in its davit keeps the throttle shut (the davit lets go at
//    throttle 0.1, hull-bodies.js) until `crew` men are aboard or every seat is taken, at most `maxWait` s, and
//    goes sooner when nobody new has boarded for `idle` s.
import { LANDING_CRAFT_RE } from './doctrine-landing.js';
import { CHANGE } from './bot-vehicle.js';

export const DECK_BOARD = {
  /** Metres a deck bot looks for a craft in its davit, and the factor on its urgency. */
  reach: 150, boost: 3,
  /** Any craft in its davit this close is his to board, not only the one the crew gathers in (`boardingCraft`): men
   *  sat on the pier beside a waiting craft because another, further off, had more aboard (2026-12-14), m. */
  near: 30,
  /** A deck: the man this far over the water, the sea bed this far under it. */
  over: 1.5, under: 1,
  /** Men aboard (the helm included) a bot helm waits for, the longest wait, and how long he waits with nobody new
   *  boarding before he goes with whoever is aboard (no one is coming: no reason to wait for men to die and
   *  respawn, the owner 2026-12-14), s. */
  crew: 4, maxWait: 40, idle: 10,
  /** A davit not seen holding a craft for this long is forgotten (its ship has sailed), s. */
  forget: 60,
  /** How far along the line from the davit to the man the deck spot is looked for, and the step, m. */
  search: 30, step: 0.5,
  /** The wait spot's radius, and how far it may move before the bot is given it again, m. */
  spot: 3, respot: 4,
};

/** Whether a man on foot at `p` stands on a ship's deck. */
export function onShipDeck(p, collider) {
  const water = collider?.waterLevel;
  const hf = collider?.heightfield;
  if (!p || !Number.isFinite(water) || !hf) return false;
  return p[1] > water + DECK_BOARD.over && hf.height(p[0], p[2]) < water - DECK_BOARD.under;
}

/** Whether a candidate is a landing craft's seat with the craft still in its davit. */
export const heldCraft = c => !!c?.held && LANDING_CRAFT_RE.test(c.template ?? '');

/** The one craft in its davit the deck men within `reach` of `p` fill (`vehicleId`), or null: of those with a free
 *  seat, the one with the most aboard, then the lowest id, so men choosing at once choose alike. With each man free
 *  to take any, every one took the helm of a craft of his own, and each left with one or two aboard. */
export function boardingCraft(p, cands) {
  const hulls = new Map();
  for (const c of cands ?? []) {
    if (!heldCraft(c) || Math.hypot(c.pos[0] - p[0], c.pos[2] - p[2]) > DECK_BOARD.reach) continue;
    const h = hulls.get(c.vehicleId) ?? { id: c.vehicleId, aboard: 0, free: 0 };
    if (c.occupiedBy != null) h.aboard++; else h.free++;
    hulls.set(c.vehicleId, h);
  }
  let best = null;
  for (const h of hulls.values()) {
    if (!h.free) continue;
    if (!best || h.aboard > best.aboard || (h.aboard === best.aboard && String(h.id) < String(best.id))) best = h;
  }
  return best?.id ?? null;
}

/** Davits seen holding a craft: a key of the spot -> `{ x, y, z, at }`. */
const davits = new Map();

/** Notes the davits of the candidates' held craft, at `now` (s). */
export function noteDavits(cands, now) {
  for (const c of cands ?? []) {
    if (!c.isRoot || !heldCraft(c)) continue;
    const [x, y, z] = c.pos;
    davits.set(`${Math.round(x / 4)},${Math.round(z / 4)}`, { x, y, z, at: now });
  }
  for (const [k, d] of davits) if (now - d.at > DECK_BOARD.forget) davits.delete(k);
}

/** The nearest davit within `reach` of (x, z), or null. */
export function nearestDavit(x, z) {
  let best = null, bd = DECK_BOARD.reach;
  for (const d of davits.values()) {
    const dd = Math.hypot(d.x - x, d.z - z);
    if (dd < bd) { bd = dd; best = d; }
  }
  return best;
}

/** For a man on a deck: the [x, z] beside the nearest davit where he waits, or null. The first point from the davit
 *  toward him whose surface is a deck (over the water). */
export function deckWaitPoint(p, collider, cands, now) {
  if (!onShipDeck(p, collider)) return null;
  noteDavits(cands, now);
  const d = nearestDavit(p[0], p[2]);
  if (!d) return null;
  const dx = p[0] - d.x, dz = p[2] - d.z, len = Math.hypot(dx, dz);
  if (len < 1e-3) return [p[0], p[2]];
  const water = collider.waterLevel;
  for (let s = DECK_BOARD.step; s <= Math.min(len, DECK_BOARD.search); s += DECK_BOARD.step) {
    const x = d.x + dx / len * s, z = d.z + dz / len * s;
    const h = collider.surfaceHeight?.(x, z);
    if (Number.isFinite(h) && h > water + DECK_BOARD.over) return [x, z];
  }
  return [p[0], p[2]];
}

/** Whether a bot at the helm of `m` keeps the throttle shut, waiting for a crew. `cands` the candidate list, `now` s;
 *  `bot._crewWaitFrom` keeps when the wait began. */
export function holdForCrew(bot, m, cands, now) {
  const rows = (cands ?? []).filter(c => c.vehicleId === m.vehicleId);
  if (!rows.some(heldCraft)) { bot._crewWaitFrom = null; bot._crewSeen = 0; bot._crewJoinedAt = null; return false; }
  bot._crewWaitFrom ??= now;
  if (now - bot._crewWaitFrom >= DECK_BOARD.maxWait) return false;
  // Every door of the hull, the helm's own among them, and who holds each.
  const seats = new Set(rows.map(c => c.seatId));
  const held = new Set(rows.filter(c => c.occupiedBy != null).map(c => c.seatId));
  held.add(m.seatId);
  if (held.size > (bot._crewSeen ?? 0)) { bot._crewSeen = held.size; bot._crewJoinedAt = now; }
  if (now - (bot._crewJoinedAt ?? now) >= DECK_BOARD.idle) return false;
  return held.size < Math.min(DECK_BOARD.crew, seats.size);
}

/** The order a bot follows: `order` itself, or for a man on foot on a ship's deck, the same order with its point on
 *  the deck by the nearest davit (`deckWaitPoint`), wanted until he stands there. The wait is kept on the bot while
 *  its spot holds, so the bot re-plans only when it moves (bot-decision.js tests the order's identity). */
export function deckOrder(bot, order, now) {
  boardFromDeck(bot);
  const p = !bot.vehicle && order ? deckWaitPoint(bot.position, bot.world?.collider, bot.vehicleCandidates, now) : null;
  if (!p) { bot._deckWait = null; return order; }
  let w = bot._deckWait;
  if (!w || w.base !== order || Math.hypot(w.point[0] - p[0], w.point[1] - p[1]) > DECK_BOARD.respot) {
    w = Object.create(order);
    w.base = order;
    w.point = p;
    w.radius = DECK_BOARD.spot;
    w.deckWait = true;
    // He must be free to board when a craft stands.
    w.noMount = false;
    w.arrived = false;
    w.urgency = function (x, z) {
      this.arrived = Math.hypot(x - this.point[0], z - this.point[1]) < this.radius;
      return this.arrived ? 0 : 1;
    };
    bot._deckWait = w;
  }
  return w;
}

/** The seat a bot spawned into `cand` (bot-units.js `spawnSeat`) is given: for a landing craft in its davit, a free
 *  seat of the craft the deck men fill (`boardingCraft`), the helm while it has none, so the spawns crew one craft
 *  at a time. Midway's craft each carry a spawn that seats a bot in the nearest door: every craft got a lone helm,
 *  waited out `maxWait`, and left with one aboard (2026-12-14). Any other seat is `cand` itself. */
export function crewSeat(cand, cands, free = c => c.occupiedBy == null) {
  if (!heldCraft(cand)) return cand;
  const id = boardingCraft(cand.pos, cands);
  const seats = (cands ?? []).filter(c => c.vehicleId === (id ?? cand.vehicleId) && free(c));
  return seats.find(c => c.drives) ?? seats[0] ?? cand;
}

/** A man on foot on a deck presses Use for a free seat of a craft in its davit within Use's reach of him (the seat his
 *  ship's crew is filling first, `crewSeat`), as `execEnterVehicle` would. The Change walk to a craft hanging off the
 *  deck's edge, below the rail, stalled short of it, and men stood beside an empty craft (2026-12-14). */
export function boardFromDeck(bot) {
  if (bot.vehicle || bot.enterRequest || !onShipDeck(bot.position, bot.world?.collider)) return false;
  const cands = bot.vehicleCandidates ?? [];
  const o = bot.position;
  // Only seats in reach: `crewSeat` would otherwise seat him in a craft across the ship.
  const inReach = cands.filter(c => c.occupiedBy == null && heldCraft(c) && !(c.hullTeam && c.hullTeam !== bot.team)
    && Math.hypot(c.pos[0] - o[0], c.pos[1] - (o[1] + 1), c.pos[2] - o[2]) <= CHANGE.useWithin);
  if (!inReach.length) return false;
  const seat = crewSeat(inReach[0], inReach);
  bot.enterRequest = { vehicleId: seat.id, seatId: seat.seatId };
  return true;
}
