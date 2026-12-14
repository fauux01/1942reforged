// Local mod: bonus points for the match (features/match-bonus).
//
// The owner, 2026-11-22: "Assist points? if a kill gives you 2 points, what
// about 1 point for an assist kill?" and "Add achievements for extra points?
// 200-500-1000 m kill distance, Dogfight ace etc, Drive far in one match, Run
// a long time, Spotting assist points? ... Kill amount multiplier for one
// life? ... these are not saved for next rounds, so it's for each match.
// There should be a text at the top middle saying what you got points for and
// how many points you got." He took the set as proposed ("Yes, build it").
//
// Retail pays a kill, a death, a capture and the flag events (round-state.js
// `pay`) and nothing else. Each bonus here is small next to a kill, so the
// flags still win rounds, and it goes on the player's own score only, never
// his side's TeamScore (a TDM score limit stays retail's). Bots earn them by
// the same rules. Everything resets with the round.
//
// The page feeds it (map.html):
//   - `tick(dt, world)` once a frame: every player's seat and place, read
//     before anything this frame can kill him, and the distance he covered;
//   - `damage(...)` for every wound with an attacker behind it;
//   - `kill(...)` for every death the round's tally pays as a kill;
//   - `died(id)` for a death that is no kill (a suicide);
//   - `support(...)` for a medic's heal or an engineer's repair;
//   - `lastFlag(ids)` when a capture leaves the takers' side every flag.
// `pay(playerId, team, points, label)` is the round's (`round.bonus`).

import { ARMOUR } from './spotting.js';

export const MATCH_BONUS = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('bonus') !== '0',
  /** At least this share of a man's health dealt within `window` s of his
   *  death, by someone who did not kill him. */
  assist: { share: 0.25, window: 10, points: 1 },
  /** A man you marked with the binoculars dies while marked (spotting.js). */
  spotAssist: 1,
  /** Kill distance (m), longest first. Not from a plane. */
  longShot: [[1000, 3], [500, 2], [200, 1]],
  /** Kills in one life. */
  streak: [[5, 2], [10, 3], [15, 5]],
  /** Kills each within `window` s of the last: the second, the third and on. */
  multi: { window: 3, double: 1, triple: 2 },
  headshot: 1,
  /** Kill the man who last killed you. */
  revenge: 1,
  /** Kill a man who hurt one of your side within `window` s. */
  saviour: { window: 3, points: 1 },
  /** Planes shot down from a plane, in one match: once. */
  ace: { planes: 5, points: 3 },
  /** A crewed armoured hull destroyed by a man on foot. */
  tankBuster: 2,
  /** A man of your side healed, or a hull repaired, back to full: one point,
   *  to whoever finishes it, if he gave at least `least` of the bar himself
   *  since it was last full (the owner, 2026-11-22: "Should you get an assist
   *  to heal a comrade or repair a vehicle ...", then "to not make too much
   *  points from repair and heal: only give them one point for a full heal or
   *  a full repair?"). Topping off a man a point short pays nothing. */
  support: { points: 1, least: 0.25 },
  /** Your thrown ammo bag rearms a man of your side: once for each man, each
   *  bag (supply-bags.js, features/supply-bags). */
  resupply: 1,
  /** A man riding in your vehicle gets a kill. */
  driverAssist: 1,
  /** A kill from under a parachute. */
  bailOutKill: 2,
  /** This many men to one bomb drop, the kills within `window` s. */
  bombRun: { men: 3, window: 1.5, points: 2 },
  /** One-off awards for distance in the match (m). */
  drive: { metres: 5000, points: 1 },
  foot: { metres: 3000, points: 1 },
  /** A capture that leaves your side every flag. */
  lastFlag: 2,
  /** One hull counts once in this long (s): its crew die one by one. */
  hullOnce: 10,
};

const BOMB = /bomb/i;

/** A player's seat and place for the bonuses, read off a world player
 *  record (world-players.js): his hull when seated, else his soldier. */
export function readPlayerState(player, into = {}) {
  const occ = player?.occupancy ?? null;
  const root = occ?.root ?? null;
  const e = root?.matrixWorld?.elements;
  const s = player?.soldier ?? null;
  if (e) { into.x = e[12]; into.y = e[13]; into.z = e[14]; }
  else if (s) { into.x = s.x; into.y = s.y; into.z = s.z; }
  else { into.x = into.y = into.z = NaN; }
  const kind = occ ? (occ.rootKind ?? null) : null;
  const name = root ? String(root.userData?.control || root.name || '') : '';
  into.team = player?.team ?? 0;
  into.seated = !!occ;
  into.root = root;
  into.kind = kind;
  into.plane = kind === 'air';
  into.armour = kind === 'ground' && ARMOUR.test(name);
  into.driver = occ?.instance?.driver ?? null;
  const chute = s?.chute?.state;
  into.para = !occ && (chute === 'falling' || chute === 'open');
  into.alive = !!(player?.armor && !player.armor.destroyed);
  return into;
}

/**
 * `page`: `pay(playerId, team, points, label)`, `spotterOf(victimId)` (the
 * spotting's), `teamOf(id)`.
 */
export function createMatchBonus(page) {
  const C = MATCH_BONUS;
  let time = 0;
  const states = new Map();      // id -> readPlayerState
  const wounds = new Map();      // victim -> [{ attacker, team, share, t }]
  const harm = new Map();        // attacker -> { victim, team, t }
  const lifeKills = new Map();   // id -> kills this life
  const chain = new Map();       // id -> { n, t }
  const bombs = new Map();       // id -> { n, t, paid }
  const lastKiller = new Map();  // victim -> who killed him last
  const planes = new Map();      // id -> planes downed
  const aced = new Set();
  const hullsHit = new Map();    // `${id}` -> Map(root -> t)
  const helpBank = new Map();    // patient id or hull -> Map(helper -> share given)
  const travelled = new Map();   // id -> { drive, foot, x, z, driveDone, footDone }
  const stats = { awards: 0, points: 0, byLabel: {} };

  function give(id, team, points, label, key = label) {
    if (id == null || !(points > 0)) return;
    if (page.pay?.(id, team ?? page.teamOf?.(id) ?? 0, points, label) === false) return;
    stats.awards += 1;
    stats.points += points;
    stats.byLabel[key] = (stats.byLabel[key] ?? 0) + 1;
  }

  /** Has this hull already counted for `id` lately? Marks it if not. */
  function hullOnce(id, root) {
    if (!root) return false;
    let m = hullsHit.get(id);
    if (!m) hullsHit.set(id, m = new Map());
    const t = m.get(root);
    if (t != null && time - t < C.hullOnce) return true;
    m.set(root, time);
    return false;
  }

  const stateOf = id => states.get(id) ?? null;

  return {
    get time() { return time; },
    stateOf,

    /** Once a frame: seats, places and distance. `world.players` is the
     *  world's map of player records. */
    tick(dt, world) {
      time += Math.max(0, dt || 0);
      if (!world?.players) return;
      for (const [id, player] of world.players) {
        let st = states.get(id);
        if (!st) states.set(id, st = {});
        readPlayerState(player, st);
        if (!C.on || !Number.isFinite(st.x)) continue;
        let tr = travelled.get(id);
        if (!tr) travelled.set(id, tr = { drive: 0, foot: 0, x: st.x, z: st.z, driveDone: false, footDone: false });
        const d = Math.hypot(st.x - tr.x, st.z - tr.z);
        tr.x = st.x; tr.z = st.z;
        // A respawn or a teleport is no journey.
        if (!st.alive || d > 40) continue;
        if (st.seated && st.driver === id && (st.kind === 'ground' || st.kind === 'ship')) tr.drive += d;
        else if (!st.seated && !st.para) tr.foot += d;
        if (!tr.driveDone && tr.drive >= C.drive.metres) {
          tr.driveDone = true;
          give(id, st.team, C.drive.points, `ROAD WARRIOR ${Math.round(C.drive.metres / 1000)} km`, 'ROAD WARRIOR');
        }
        if (!tr.footDone && tr.foot >= C.foot.metres) {
          tr.footDone = true;
          give(id, st.team, C.foot.points, `MARATHON ${Math.round(C.foot.metres / 1000)} km`, 'MARATHON');
        }
      }
    },

    /** `lost` hit points of a man's `max`, dealt by `attacker`. */
    damage({ victim, attacker, lost, max = 100, victimTeam = 0, attackerTeam = 0 }) {
      if (!C.on || victim == null || attacker == null || attacker === victim || !(lost > 0)) return;
      const share = lost / Math.max(1, max);
      let list = wounds.get(victim);
      if (!list) wounds.set(victim, list = []);
      while (list.length && time - list[0].t > C.assist.window) list.shift();
      if (list.length > 64) list.shift();
      list.push({ attacker, team: attackerTeam, share, t: time });
      harm.set(attacker, { victim, team: victimTeam, t: time });
    },

    /**
     * A kill the round paid. `dist` overrides the measured distance;
     * `splash` and `weapon` are what killed him.
     */
    kill({ killer, victim, killerTeam = 0, victimTeam = 0, headshot = false, splash = false, weapon = null }) {
      if (victim == null) return;
      const ks = stateOf(killer), vs = stateOf(victim);
      const friendly = killer == null || killer === victim
        || (killerTeam !== 0 && killerTeam === victimTeam);
      const wounded = wounds.get(victim) ?? [];
      wounds.delete(victim);
      lifeKills.set(victim, 0);
      chain.delete(victim);
      helpBank.delete(victim);
      if (!C.on || friendly) return;
      // Assists: every other man of the killer's side who dealt a quarter of
      // his health in the last ten seconds.
      const dealt = new Map();
      for (const w of wounded) {
        if (time - w.t > C.assist.window || w.attacker === killer) continue;
        if (w.team !== 0 && w.team === victimTeam) continue;
        dealt.set(w.attacker, (dealt.get(w.attacker) ?? 0) + w.share);
      }
      for (const [id, share] of dealt) {
        if (share >= C.assist.share - 1e-6) give(id, page.teamOf?.(id) ?? 0, C.assist.points, 'ASSIST');
      }
      // The spotter, when it was not the killer himself.
      const spotter = page.spotterOf?.(victim) ?? null;
      if (spotter != null && spotter !== killer && spotter !== victim
          && (page.teamOf?.(spotter) ?? killerTeam) === killerTeam) {
        give(spotter, killerTeam, C.spotAssist, 'SPOT ASSIST');
      }
      // The driver of the killer's hull.
      if (ks?.seated && ks.driver != null && ks.driver !== killer
          && (page.teamOf?.(ks.driver) ?? killerTeam) === killerTeam) {
        give(ks.driver, killerTeam, C.driverAssist, 'DRIVER ASSIST');
      }
      if (headshot) give(killer, killerTeam, C.headshot, 'HEADSHOT');
      // The distance, from where each was a frame ago. Not from a plane: a
      // bomb from 300 m up is no marksman's shot.
      if (ks && vs && !ks.plane) {
        const d = Math.hypot(ks.x - vs.x, ks.y - vs.y, ks.z - vs.z);
        const row = Number.isFinite(d) ? C.longShot.find(([m]) => d >= m) : null;
        if (row) give(killer, killerTeam, row[1], `LONG SHOT ${Math.round(d)} m`, 'LONG SHOT');
      }
      if (lastKiller.get(killer) === victim) {
        lastKiller.delete(killer);
        give(killer, killerTeam, C.revenge, 'REVENGE');
      }
      lastKiller.set(victim, killer);
      const h = harm.get(victim);
      if (h && time - h.t <= C.saviour.window && h.victim !== killer
          && h.team !== 0 && h.team === killerTeam) {
        give(killer, killerTeam, C.saviour.points, 'SAVIOUR');
      }
      harm.delete(victim);
      if (ks?.para) give(killer, killerTeam, C.bailOutKill, 'BAIL-OUT KILL');
      // Hulls: a plane downed from a plane, armour on foot.
      if (vs?.seated && vs.plane && ks?.plane && !hullOnce(killer, vs.root)) {
        const n = (planes.get(killer) ?? 0) + 1;
        planes.set(killer, n);
        if (n >= C.ace.planes && !aced.has(killer)) {
          aced.add(killer);
          give(killer, killerTeam, C.ace.points, 'DOGFIGHT ACE');
        }
      }
      if (vs?.seated && vs.armour && ks && !ks.seated && !hullOnce(killer, vs.root)) {
        give(killer, killerTeam, C.tankBuster, 'TANK BUSTER');
      }
      // One life's kills.
      const n = (lifeKills.get(killer) ?? 0) + 1;
      lifeKills.set(killer, n);
      const streak = C.streak.find(([k]) => k === n);
      if (streak) give(killer, killerTeam, streak[1], `${n} KILL STREAK`, 'KILL STREAK');
      // Kills in quick succession.
      const c = chain.get(killer);
      const run = c && time - c.t <= C.multi.window ? c.n + 1 : 1;
      chain.set(killer, { n: run, t: time });
      if (run === 2) give(killer, killerTeam, C.multi.double, 'DOUBLE KILL');
      else if (run >= 3) give(killer, killerTeam, C.multi.triple, run === 3 ? 'TRIPLE KILL' : 'MULTI KILL', run === 3 ? 'TRIPLE KILL' : 'MULTI KILL');
      // One bomb drop's men.
      if (splash && BOMB.test(String(weapon ?? ''))) {
        const b = bombs.get(killer);
        const fresh = !b || time - b.t > C.bombRun.window;
        const cur = fresh ? { n: 1, t: time, paid: false } : { n: b.n + 1, t: time, paid: b.paid };
        bombs.set(killer, cur);
        if (!cur.paid && cur.n >= C.bombRun.men) {
          cur.paid = true;
          give(killer, killerTeam, C.bombRun.points, 'BOMB RUN');
        }
      }
    },

    /** A death that paid no kill: his life's count ends. */
    died(id) {
      if (id == null) return;
      helpBank.delete(id);
      lifeKills.set(id, 0);
      chain.delete(id);
      wounds.delete(id);
    },

    /** A medic's heal (`kind` 'heal') of `target`, another man of his side,
     *  or an engineer's repair ('repair') of `target`, a hull: `share` of a
     *  whole bar, `full` when it left the bar full. */
    support({ id, team = 0, kind = 'heal', share = 0, target = null, full = false }) {
      if (!C.on || id == null || target == null || target === id || !(share > 0)) return;
      let bank = helpBank.get(target);
      if (!bank) helpBank.set(target, bank = new Map());
      bank.set(id, (bank.get(id) ?? 0) + share);
      if (!full) return;
      if (bank.get(id) >= C.support.least - 1e-6) {
        give(id, team, C.support.points, kind === 'repair' ? 'REPAIR ASSIST' : 'HEAL ASSIST');
      }
      helpBank.delete(target);
    },

    /** A thrown ammo bag of `id`'s rearmed `target` of his side (supply-bags.js
     *  calls it once per man per bag). */
    resupply({ id, team = 0, target = null }) {
      if (!C.on || id == null || target == null || target === id) return;
      give(id, team, C.resupply, 'RESUPPLY');
    },

    /** A capture left the takers' side holding every flag. */
    lastFlag(ids, team = 0) {
      if (!C.on) return;
      for (const id of ids ?? []) give(id, team, C.lastFlag, 'LAST FLAG');
    },

    /** A new round: nothing carries over. */
    reset() {
      for (const m of [wounds, harm, lifeKills, chain, bombs, lastKiller, planes, hullsHit, helpBank, travelled]) m.clear();
      aced.clear();
    },

    stats: () => ({ ...stats, byLabel: { ...stats.byLabel } }),
  };
}
