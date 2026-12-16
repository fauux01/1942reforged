// The fireteam play (local mod, INVENTION, the whole module): small teams that
// pick their own way in, cover each other and keep their armour close.
//
// Built on the garrison (doctrine-garrison.js): the engine's SAI still picks
// the strategy and the targets, and one bot still guards each flag the side
// holds. Everyone the garrison sends to attack is put in a fireteam:
//
//  * Teams: the side's bots in registration order, cut into teams of three to
//    five (drawn once, from the command's seeded random). Posted guards sit
//    their team out while posted.
//  * The leader: a member at the wheel of a ground hull (the team escorts
//    it); else the leader while he lives; else the first alive member. He
//    holds the garrison's order for himself, so the SAI still spreads the
//    leaders over its targets.
//  * The approach: a leader with a goal further than `flankMin` does not walk
//    the straight line every other team walks. His team takes its own
//    flanking point, `flankAlong` of the way there and `flankWidth` of the
//    distance off to one side (the side drawn per team; an unwalkable point
//    is tried narrower, then on the other side, then dropped). He goes there
//    first, then on to the goal once he is within `flankReach` of it or has
//    passed it.
//  * The formation: followers hold a wedge slot behind and beside the leader,
//    `wedge` metres in his frame, rather than one file.
//  * The push: a team does not walk into the fight on its own. Within
//    its rally line (`rallyShare` of the way, `rallyMin`..`rallyMax` m short of
//    its goal) it stops and holds (fighting from where it
//    stands) until the push on that goal goes: two teams waiting, or
//    `rallyMen` men, or `rallyWait` seconds, or next to no enemy at the goal.
//    Then every team on that goal goes in together for `assaultSeconds`
//    (leaders shout "Go!" / "Attacking!"), with less fear; then they regroup
//    at the rally line and go again.
//  * Pinned: a team that has lost `pinnedDeaths` men in `pinnedWindow`
//    seconds with an enemy close holds where it is for `pinnedSeconds`, its
//    leader radios for reinforcements, and the nearest free team within
//    `helpRange` answers ("Roger") and comes to it.
//  * Armour: a leader at the wheel of a ground hull keeps his team on foot
//    behind it (`escort` slots in the hull's frame, behind the hull) and
//    stops (`WPHold`) whenever one of them falls `escortGap` behind, for at
//    most `escortHoldMax` seconds, so the hull leads at the infantry's pace
//    and is between them and what it meets. A follower near a free seat of it
//    boards, as in the squad play.
//  * Strays: a follower further than `strayDistance` from his leader (a fresh
//    respawn) takes the leader's own goal and walks to the fight on his own,
//    rejoining the formation once he is within it again.
//
// Every order this play hands out carries `tactical: true`, which the bots
// read (bot-decision.js `currentMod`, `coverCandidates`): they weigh cover
// more the more they are hurt and while under fire, and count a friendly
// hull as cover.

import { registerDoctrine, closeToOrder, boardOrder, leaveOrder, DOCTRINES } from './doctrine.js';

/** The engine's radio message ids (radio.js `RADIO_MESSAGES`). */
export const RADIO = { reinforcements: 9, armorSpotted: 15, infantrySpotted: 16, defending: 29, attacking: 30, roger: 31, takeCover: 41, coverMe: 43, followMe: 48, go: 49 };

export const FIRETEAM = {
  sizeMin: 3,
  sizeMax: 5,
  /** Wedge slots, (side, back) metres in the leader's frame, right positive. */
  wedge: [[-6, 6], [6, 6], [-11, 12], [11, 12]],
  medicBack: 2,
  rideFrom: 200,
  sniperBack: 20,
  /** A follower within this of his slot is in it (the engine's floor is 5). */
  slotRadius: 8,
  /** Escort slots behind a hull, (side, back) metres in its frame. */
  escort: [[-3, 9], [3, 9], [-6, 15], [6, 15]],
  /** Flank only to a goal this far: closer, in a town, the side point was a
   *  city block and the straight street was the way. */
  flankMin: 200,
  flankAlong: 0.55,
  flankWidth: 0.35,
  flankWidthMin: 30,
  flankWidthMax: 110,
  flankReach: 20,
  flankStall: 5,
  flankStallSeconds: 20,
  /** An enemy this many metres above the leader is flying, not contact. */
  airAbove: 25,
  /** The rally line: `rallyShare` of the way the team had to go when it got
   *  its goal, held to `rallyMin`..`rallyMax` m short of it (on a small map
   *  a fixed line sat in the spawn). */
  rallyShare: 0.5,
  rallyMin: 35,
  rallyMax: 85,
  rallyMen: 4,
  rallyWait: 12,
  /** No more than this many enemies within `rallyQuiet` m of the goal: go. */
  rallyQuietEnemies: 1,
  rallyQuiet: 60,
  assaultSeconds: 60,
  /** Fear while assaulting (bot-decision.js `tacticalFear`), unless badly hurt. */
  pinnedDeaths: 2,
  pinnedWindow: 20,
  pinnedSeconds: 10,
  /** No pinned hold this close to the side's own spawn: a team caught at
   *  its own door gets out, it does not wait there to be shot. */
  pinnedSpawnClear: 80,
  /** A leader who has not got `leaderStallMetres` closer to his goal in
   *  `leaderStallSeconds` s no longer leads: his men go for the goal. */
  leaderStallMetres: 5,
  leaderStallSeconds: 10,
  pinnedContact: 70,
  helpRange: 300,
  helpSeconds: 40,
  /** Radio: a bot speaks at most every `radioPerBot` s, a side every `radioPerSide` s. */
  radioPerBot: 15,
  radioPerSide: 3,
  /** A tank waits for its own team only this far behind, this long: it leads. */
  escortGap: 40,
  /** Off: a tank leads and its men keep up (the owner wanted the armour out
   *  front; waiting for them kept the Soviet T-34s in their spawn on Berlin). */
  escortWaits: false,
  escortHoldMax: 6,
  escortHoldCooldown: 10,
  /** A foot team whose leader is this close to a friendly bot-driven tank
   *  falls in behind it; a tank leads at most `attachMax` such teams. */
  attachRange: 70,
  attachMax: 2,
  attachSlot: 11,
  /** ...and only to a tank that moved this far since the last pass, on a
   *  heading within `attachAngle` degrees of the team's own goal. */
  attachMoved: 3,
  attachAngle: 70,
  /** Defence: a held flag with enemies on the ground this close is
   *  contested; it draws one team per `defendPerEnemies` of them (at most
   *  `defendTeamsMax`), from teams within `defendFrom`, which stay until the
   *  flag has been quiet for `defendLinger` seconds. */
  defendRange: 120,
  defendMinEnemies: 2,
  /** At most this share of the side's teams defends at once. */
  defendShare: 0.2,
  defendPerEnemies: 4,
  defendTeamsMax: 1,
  defendFrom: 450,
  defendLinger: 12,
  defendRadius: 14,
  /** A jeep or truck (a 'ground' hull, not a 'tank') with an enemy on the
   *  ground this close stops being a target: everyone aboard gets out, and
   *  stays out of vehicles for `dismountSeconds`. */
  lightStop: 100,
  dismountSeconds: 25,
  escortBoardRange: 30,
  strayDistance: 90,
};

// Several bunkers on Battleaxe share their display name. The same
// physical point must keep its identity across refreshed world snapshots.
export function flagKey(f) {
  return `${f.name}@${f.position[0]},${f.position[2]}`;
}

export const dist2d = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** Every point every 2 m along the segment is on the infantry map. */
function lineWalkable(walkable, x0, z0, x1, z1) {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 2));
  for (let i = 1; i <= n; i++) if (!walkable(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n)) return false;
  return true;
}

export class FireteamDoctrine {
  constructor(ctx) {
    this.name = 'fireteam';
    this.side = ctx.side;
    this.command = ctx.command;
    this.random = ctx.random ?? Math.random;
    this.base = DOCTRINES.get('garrison')(ctx);
    this.teams = null;
    this.byTeam = new Map();
    this.lastPos = new Map();
    this.noMountUntil = new Map();
    this.wrapped = new Map();
    this.groups = new Map();
    this.radioAt = new Map();
    this.sideRadioAt = -Infinity;
    this.time = 0;
    this.counts = { stuckLeaders: 0, pushes: 0, pinned: 0, helps: 0, radio: 0, holdBy: {}, deathsBy: {}, defends: 0, attached: 0, dismounts: 0, passes: 0, flanks: 0, flanksDone: 0, flanksStalled: 0, escortHolds: 0, boardOrders: 0, strays: 0 };
  }

  _form(roster) {
    this.teams = [];
    for (let i = 0; i < roster.length;) {
      const size = FIRETEAM.sizeMin + Math.floor(this.random() * (FIRETEAM.sizeMax - FIRETEAM.sizeMin + 1));
      const team = {
        index: this.teams.length, members: roster.slice(i, i + size), leader: null,
        side: this.random() < 0.5 ? -1 : 1, flank: null, goalKey: null,
        heading: [0, 1], hold: null, holdSince: null, defend: null,
        rallyDist: FIRETEAM.rallyMax, deaths: [], pinnedUntil: -Infinity, pin: null, helping: null, assault: null, inAssault: false,
      };
      this.teams.push(team);
      for (const id of team.members) this.byTeam.set(id, team);
      i += size;
    }
  }

  botDied(id, info = null) {
    this.base.botDied?.(id);
    const team = this.byTeam.get(id);
    // Only a man the enemy killed counts toward the team being pinned (and
    // its call for reinforcements): not one lost to the wire, a fall or a
    // friend's round.
    const cause = info?.cause ?? 'enemy';
    this.counts.deathsBy[cause] = (this.counts.deathsBy[cause] ?? 0) + 1;
    if (team && cause === 'enemy') team.deaths.push(this.time);
    if (team && team.leader === id) { team.leader = null; team.flank = null; team.hold = null; }
  }

  unitChanged(id) { this.base.unitChanged?.(id); }

  orders(view) {
    const out = this.base.orders(view);
    if (!this.teams) this._form(view.roster);
    this.counts.passes++;
    this.time = view.time;
    const bots = new Map(view.bots.map(b => [b.id, b]));
    const mine = new Set(view.roster);
    const enemies = [];
    for (const [id, p] of view.alive) if (!mine.has(id)) enemies.push(p);
    this._assignDefence(view, bots, enemies);
    this._launchPushes(view, enemies, bots);
    this._prePass(view, bots, enemies);
    const attachedTo = new Map();

    for (const team of this.teams) {
      // Who can play: alive, not on a garrison post, not flying.
      const free = team.members.filter(id => {
        const b = bots.get(id);
        if (!b) return false;
        const o = out.get(id) ?? b.order;
        return o?.kind !== 'WPPost' && !(b.seat?.kind === 'air' || b.unit?.air);
      });
      if (!free.length) { team.leader = null; continue; }
      const ground = id => { const s = bots.get(id).seat; return s?.drives && s.kind === 'tank'; };
      // Only a man on foot or at the wheel of a tank can lead: a gunner or a
      // passenger cannot take the team anywhere, and a jeep is no escort.
      const canLead = id => !bots.get(id).seat || ground(id);
      // A sniper goes his own way (soldier-brain.js): he leads only a team of
      // snipers.
      const leads = id => canLead(id) && bots.get(id).role !== 'sniper';
      team.leader = free.find(id => id === team.leader && ground(id)) ?? free.find(ground)
        ?? (free.includes(team.leader) && leads(team.leader) ? team.leader : free.find(leads) ?? free.find(canLead) ?? null);
      if (team.leader === null) continue;
      const leader = bots.get(team.leader);
      const goalOrder = out.get(leader.id) ?? leader.order;
      if (!goalOrder?.point) continue;
      const hull = ground(leader.id) ? leader.seat.vehicleId : null;
      const lp = leader.position;
      const goal = [goalOrder.point[0], lp[1], goalOrder.point[1]];
      team.heading = this._heading(lp, goal, this.lastPos.get(leader.id));

      // The leader's own move: on foot, the flank point first, then the goal;
      // a hull drives its own route (its map is not the infantry's).
      const leaderOrder = hull === null ? this._approach(team, leader, goalOrder, view) : this._tag(goalOrder);
      const followers = free.filter(id => id !== leader.id);
      const onFoot = followers.filter(id => !bots.get(id).seat);

      if (team.defend && hull === null) {
        this._defendOrders(team, free, bots, goalOrder, view, out);
        continue;
      }

      if (hull === null) {
        const tank = this._tankFor(team, leader, bots, attachedTo, out, goal);
        if (tank) {
          this._behindTank(team, leader, followers, tank, bots, goalOrder, view, out);
          continue;
        }
      }

      if (hull !== null) {
        this._escort(team, leader, hull, followers, onFoot, leaderOrder, view, bots, out);
        continue;
      }

      // Losing men with the enemy close: hold, and call for help.
      if (this._pinned(team, leader, enemies, view)) {
        this._holdHere(team, free, bots, goalOrder, 'pinned', out);
        continue;
      }
      // Answering another team's call: go to its leader.
      if (team.helping && this._helpOrders(team, leader, followers, bots, goalOrder, view, out)) continue;

      this._attack(team, { leader, free, followers, bots, goalOrder, leaderOrder, goal, lp, view, out });
    }
    this._lightVehicles(view, enemies, out);
    // The garrison's flag guards are this side's men too: the same fear,
    // cover and fire discipline (their post orders are their own objects).
    for (const o of out.values()) if (o?.kind === 'WPPost') o.tactical = true;
    for (const o of out.values()) if (o?.kind === 'WPHold') this.counts.holdBy[o.src ?? 'garrison'] = (this.counts.holdBy[o.src ?? 'garrison'] ?? 0) + 1;
    for (const b of view.bots) this.lastPos.set(b.id, b.position);
    return out;
  }

  /** The attack step for one free team (overridden by the commander,
   *  doctrine-commander.js): approach, wait at the rally line, go in with
   *  the others. */
  _attack(team, { leader, free, followers, bots, goalOrder, leaderOrder, goal, lp, view, out }) {
    // The push: approach, wait at the rally line, go in with the others.
    const group = this._groupOf(goalOrder);
    let leaderMove = leaderOrder;
    let assault = false;
    if (group.assaultUntil > view.time) {
      assault = true;
      leaderMove = this._assaultOrder(team, goalOrder);
      if (!team.inAssault) {
        team.inAssault = true;
        this._radio(leader.id, team.index % 2 ? RADIO.go : RADIO.attacking, view);
      }
    } else {
      team.inAssault = false;
      if (dist2d(lp, goal) <= team.rallyDist) {
        group.waiting.add(team.index);
        group.men += free.filter(id => !bots.get(id).seat).length;
        group.firstWaitAt ??= view.time;
        group.leaders.push(leader.id);
        this._holdHere(team, free, bots, goalOrder, 'rally', out);
        return;
      }
    }
    team.pin = null;
    out.set(leader.id, leaderMove);
    // A leader stuck where he is (wedged, or his way blocked) leads nobody:
    // his men go for the goal on their own paths until he moves again.
    const dGoal = dist2d(lp, goal);
    if (team.progress?.key !== team.goalKey || dGoal < team.progress.best - FIRETEAM.leaderStallMetres) {
      team.progress = { key: team.goalKey, best: dGoal, at: view.time };
    }
    const stuck = view.time - team.progress.at > FIRETEAM.leaderStallSeconds;
    if (stuck) this.counts.stuckLeaders++;
    followers.forEach((id, k) => {
      const b = bots.get(id);
      if (b.seat) return;   // a gunner somewhere keeps the garrison's order
      if (stuck || dist2d(b.position, lp) > FIRETEAM.strayDistance) {
        this.counts.strays++;
        out.set(id, this._tag(goalOrder));
        return;
      }
      const o = this._follow(b, team, FIRETEAM.wedge[k % FIRETEAM.wedge.length], 'wedge', goalOrder, view);
      if (o) o.assault = assault;
      out.set(id, o);
    });
  }

  /** Before the teams' pass: nothing here (the commander plans in it). */
  _prePass() {}

  /** The push on one goal: who waited at its rally line last pass, and
   *  whether its assault is on. Keyed by the goal's point. */
  _groupOf(order) {
    const key = `${Math.round(order.point[0])},${Math.round(order.point[1])}`;
    let g = this.groups.get(key);
    if (!g) {
      g = { key, point: order.point, waiting: new Set(), men: 0, leaders: [], firstWaitAt: null, assaultUntil: -Infinity };
      this.groups.set(key, g);
    }
    return g;
  }

  /** Each goal whose teams waited at its rally line last pass goes when the
   *  push is strong enough, has waited long enough, or the goal is quiet. */
  _launchPushes(view, enemies, bots) {
    const t = view.time;
    for (const g of this.groups.values()) {
      if (g.assaultUntil > t || !g.waiting.size) {
        if (!g.waiting.size) g.firstWaitAt = null;
      } else {
        const at = [g.point[0], 0, g.point[1]];
        const quiet = enemies.filter(e => dist2d(e, at) <= FIRETEAM.rallyQuiet).length <= FIRETEAM.rallyQuietEnemies;
        if (g.waiting.size >= 2 || g.men >= FIRETEAM.rallyMen || quiet
            || (g.firstWaitAt !== null && t - g.firstWaitAt >= FIRETEAM.rallyWait)) {
          g.assaultUntil = t + FIRETEAM.assaultSeconds;
          g.firstWaitAt = null;
          this.counts.pushes++;
          const caller = g.leaders.find(id => bots.has(id));
          if (caller) this._radio(caller, RADIO.followMe, view, true);
        }
      }
      g.waiting = new Set();
      g.men = 0;
      g.leaders = [];
    }
  }

  /** The goal's order as this team's assault: the same goal, marked so its
   *  men fear less (one object per team and order, so no re-plan a pass). */
  _assaultOrder(team, order) {
    if (team.assault?.base === order) return team.assault.order;
    const o = Object.create(order);
    o.assault = true;
    o.tactical = true;
    o.arrived = false;
    team.assault = { base: order, order: o };
    return o;
  }

  /** Two men down in 20 s with the enemy close: the team holds, calls for
   *  reinforcements, and the nearest free team answers. */
  _pinned(team, leader, enemies, view) {
    const t = view.time;
    team.deaths = team.deaths.filter(d => t - d <= FIRETEAM.pinnedWindow);
    if (team.pinnedUntil > t) return true;
    if (team.deaths.length < FIRETEAM.pinnedDeaths) return false;
    if (this._nearOwnSpawn(leader.position, view)) return false;
    if (!enemies.some(e => dist2d(e, leader.position) <= FIRETEAM.pinnedContact && Math.abs(e[1] - leader.position[1]) < FIRETEAM.airAbove)) return false;
    team.pinnedUntil = t + FIRETEAM.pinnedSeconds;
    team.deaths = [];
    team.pin = null;
    this.counts.pinned++;
    this._radio(leader.id, RADIO.reinforcements, view, true);
    let best = null, bestD = FIRETEAM.helpRange;
    for (const other of this.teams) {
      if (other === team || other.defend || other.helping || other.pinnedUntil > t || other.leader === null) continue;
      const lp = view.alive.get(other.leader);
      if (!lp) continue;
      const d = dist2d(lp, leader.position);
      if (d < bestD) { bestD = d; best = other; }
    }
    if (best) {
      best.helping = { leaderId: leader.id, until: t + FIRETEAM.helpSeconds };
      this.counts.helps++;
      this._radio(best.leader, RADIO.roger, view, true);
    }
    return true;
  }

  /** Within `pinnedSpawnClear` of one of the side's own uncapturable flags
   *  (its base, where it spawns). */
  _nearOwnSpawn(p, view) {
    for (const f of view.flags ?? []) {
      if (f.team === this.side && f.uncapturable && f.position && dist2d(f.position, p) <= FIRETEAM.pinnedSpawnClear) return true;
    }
    return false;
  }

  /** Every man of the team on foot holds the spot he is on. */
  _holdHere(team, free, bots, inherit, src, out) {
    if (!team.pin || team.pin.src !== src) team.pin = { src, orders: new Map() };
    for (const id of free) {
      const b = bots.get(id);
      if (b.seat) continue;
      let o = team.pin.orders.get(id);
      if (!o) {
        const p = [...b.position];
        o = closeToOrder({ kind: 'WPHold', goalOf: () => p, radius: 6, inherit });
        if (!o) continue;
        o.tactical = true;
        o.src = src;
        team.pin.orders.set(id, o);
      }
      out.set(id, o);
    }
  }

  /** A helping team's leader follows the caller; his men follow him. False
   *  once the call is over (or the caller is gone). */
  _helpOrders(team, leader, followers, bots, inherit, view, out) {
    const h = team.helping;
    if (view.time > h.until || !view.alive.has(h.leaderId)) { team.helping = null; return false; }
    team.heading = this._heading(leader.position, view.alive.get(h.leaderId), null);
    out.set(leader.id, this._follow(leader, team, [team.side * 6, 8], 'help', inherit, view, h.leaderId));
    followers.forEach((id, k) => {
      const b = bots.get(id);
      if (b.seat) return;
      out.set(id, this._follow(b, team, FIRETEAM.wedge[k % FIRETEAM.wedge.length], 'wedge', inherit, view));
    });
    return true;
  }

  /** A bot speaks on the radio (the page shows and plays it; the headless
   *  runner has no radio), within the per-bot and per-side limits. */
  _radio(id, message, view, force = false) {
    const t = view.time;
    if (!force && t - this.sideRadioAt < FIRETEAM.radioPerSide) return;
    if (t - (this.radioAt.get(id) ?? -Infinity) < FIRETEAM.radioPerBot) return;
    this.radioAt.set(id, t);
    this.sideRadioAt = t;
    this.counts.radio++;
    this.command.radio?.(id, message);
  }

  /** Held flags with enemies on the ground near them draw the nearest free
   *  foot teams, who stay until the flag has been quiet `defendLinger` s. */
  _assignDefence(view, bots, enemies) {
    const t = view.time;
    const threats = new Map();
    for (const f of view.flags ?? []) {
      if (f.team !== this.side || f.uncapturable || !f.position) continue;
      const n = enemies.filter(e => dist2d(e, f.position) <= FIRETEAM.defendRange && Math.abs(e[1] - f.position[1]) < FIRETEAM.airAbove).length;
      if (n >= FIRETEAM.defendMinEnemies) threats.set(flagKey(f), { flag: f, n });
    }
    const held = new Set((view.flags ?? []).filter(f => f.team === this.side && f.position).map(flagKey));
    const defenders = new Map();
    for (const team of this.teams) {
      const d = team.defend;
      if (!d) continue;
      if (threats.has(d.name)) d.quietSince = null;
      else d.quietSince ??= t;
      if (!held.has(d.name) || (d.quietSince !== null && t - d.quietSince >= FIRETEAM.defendLinger)) { team.defend = null; continue; }
      defenders.set(d.name, (defenders.get(d.name) ?? 0) + 1);
    }
    let defending = [...defenders.values()].reduce((a, b) => a + b, 0);
    // A side holding fewer flags than the enemy is losing tickets: one team
    // defends, the rest attack (the owner: Berlin's Soviets sat on the flag
    // they had taken with 19 tickets left).
    const capturable = (view.flags ?? []).filter(f => f.position && !f.uncapturable && f.team);
    const ours = capturable.filter(f => f.team === this.side).length;
    const behind = ours < capturable.length - ours;
    const cap = behind ? 1 : Math.max(1, Math.floor(FIRETEAM.defendShare * this.teams.length));
    // ...and teams already defending past the cap go back to the attack.
    for (const team of this.teams) {
      if (defending <= cap) break;
      if (!team.defend) continue;
      defenders.set(team.defend.name, defenders.get(team.defend.name) - 1);
      team.defend = null;
      defending--;
    }
    for (const [name, { flag, n }] of [...threats].sort((a, b) => b[1].n - a[1].n)) {
      if (defending >= cap) break;
      const want = Math.min(FIRETEAM.defendTeamsMax, Math.ceil(n / FIRETEAM.defendPerEnemies));
      let have = defenders.get(name) ?? 0;
      if (have >= want) continue;
      const cands = [];
      for (const team of this.teams) {
        if (team.defend) continue;
        const onFoot = team.members.map(id => bots.get(id)).filter(b => b && !b.seat && b.order?.kind !== 'WPPost');
        if (!onFoot.length) continue;
        const d = Math.min(...onFoot.map(b => dist2d(b.position, flag.position)));
        if (d <= FIRETEAM.defendFrom) cands.push([d, team]);
      }
      cands.sort((a, b) => a[0] - b[0]);
      for (const [, team] of cands) {
        if (have >= want || defending >= cap) break;
        defending++;
        team.defend = { name, flag, orders: new Map(), quietSince: null };
        team.flank = null; team.goalKey = null; team.helping = null;
        if (team.leader !== null) this._radio(team.leader, RADIO.defending, view, true);
        have++;
        this.counts.defends++;
      }
    }
  }

  /** A defending team's men each hold a spot on a ring round the flag. */
  _defendOrders(team, free, bots, inherit, view, out) {
    const f = team.defend.flag;
    free.forEach((id, k) => {
      const b = bots.get(id);
      if (b.seat) return;
      let o = team.defend.orders.get(id);
      if (!o) {
        // Anywhere within `defendRadius` of the flag: where he stops, his
        // TakeCover and Fire pick his spot (a fixed spot on Berlin's streets
        // was as often as not inside a block).
        const at = [f.position[0], f.position[1], f.position[2]];
        o = closeToOrder({ kind: 'WPHold', goalOf: () => at, radius: FIRETEAM.defendRadius, inherit });
        if (!o) return;
        o.tactical = true;
        o.noMount = true;
        o.src = 'defend';
        team.defend.orders.set(id, o);
      }
      out.set(id, o);
    });
  }

  /** The nearest friendly bot-driven tank within `attachRange` of the foot
   *  team's leader that has room for another team, or null. */
  _tankFor(team, leader, bots, attachedTo, out, goal) {
    if (leader.seat) return null;
    let best = null, bestD = FIRETEAM.attachRange;
    const cosMax = Math.cos(FIRETEAM.attachAngle * Math.PI / 180);
    const want = this._heading(leader.position, goal, null);
    for (const b of bots.values()) {
      if (!b.seat?.drives || b.seat.kind !== 'tank' || team.members.includes(b.id)) continue;
      if ((attachedTo.get(b.id) ?? 0) >= FIRETEAM.attachMax) continue;
      // A parked tank, or one going somewhere else, leads nobody.
      const last = this.lastPos.get(b.id);
      if (!last || dist2d(last, b.position) < FIRETEAM.attachMoved) continue;
      const tg = out.get(b.id)?.point ?? b.order?.point;
      if (!tg) continue;
      const th = this._heading(b.position, [tg[0], 0, tg[1]], null);
      if (th[0] * want[0] + th[1] * want[1] < cosMax) continue;
      const d = dist2d(b.position, leader.position);
      if (d < bestD) { bestD = d; best = b; }
    }
    if (best) attachedTo.set(best.id, (attachedTo.get(best.id) ?? 0) + 1);
    return best;
  }

  /** A foot team behind a friendly tank: the leader on a slot behind it, the
   *  rest in the wedge behind him, all in the tank's frame toward its goal. */
  _behindTank(team, leader, followers, tank, bots, inherit, view, out) {
    this.counts.attached++;
    const goal = out.get(tank.id)?.point ?? tank.order?.point ?? null;
    team.heading = goal ? this._heading(tank.position, [goal[0], 0, goal[1]], this.lastPos.get(tank.id))
      : this._heading(tank.position, tank.position, this.lastPos.get(tank.id));
    out.set(leader.id, this._follow(leader, team, [team.side * 4, FIRETEAM.attachSlot], 'tank', inherit, view, tank.id));
    followers.forEach((id, k) => {
      const b = bots.get(id);
      if (b.seat) return;
      out.set(id, this._follow(b, team, FIRETEAM.wedge[k % FIRETEAM.wedge.length], 'wedge', inherit, view));
    });
  }

  /** Jeeps and trucks near the enemy: everyone out, and on foot a while. */
  _lightVehicles(view, enemies, out) {
    const t = view.time;
    for (const b of view.bots) {
      if (b.seat?.kind === 'ground') {
        const near = enemies.some(e => dist2d(e, b.position) <= FIRETEAM.lightStop && Math.abs(e[1] - b.position[1]) < FIRETEAM.airAbove);
        if (!near) continue;
        const cur = out.get(b.id) ?? b.order;
        if (cur?.kind !== 'WPLeave') this.counts.dismounts++;
        const o = cur?.kind === 'WPLeave' ? cur : leaveOrder(b.position, cur);
        o.noMount = true;
        o.tactical = true;
        out.set(b.id, o);
        this.noMountUntil.set(b.id, t + FIRETEAM.dismountSeconds);
        continue;
      }
      if (b.seat || !((this.noMountUntil.get(b.id) ?? -Infinity) > t)) continue;
      const o = out.get(b.id) ?? b.order;
      if (o && !o.noMount) out.set(b.id, this._noMount(b.id, o));
    }
  }

  /** The order as this bot's own, marked to keep him out of vehicles (one
   *  wrapper per bot and order, so his move is not re-planned each pass). */
  _noMount(id, order) {
    const w = this.wrapped.get(id);
    if (w && w.base === order) return w.order;
    const o = Object.create(order);
    o.noMount = true;
    o.tactical = true;
    o.arrived = false;
    this.wrapped.set(id, { base: order, order: o });
    return o;
  }

  /** The leader's order now: his team's flank point while it has one ahead,
   *  else the garrison's goal itself. */
  _approach(team, leader, goalOrder, view) {
    const lp = leader.position;
    const goal = [goalOrder.point[0], lp[1], goalOrder.point[1]];
    const key = `${Math.round(goal[0])},${Math.round(goal[2])}`;
    if (team.goalKey !== key) {
      team.goalKey = key;
      team.rallyDist = Math.min(FIRETEAM.rallyMax, Math.max(FIRETEAM.rallyMin, FIRETEAM.rallyShare * dist2d(lp, goal)));
      team.flank = this._flankPoint(team, lp, goal, view);
      if (team.flank) this.counts.flanks++;
    }
    const f = team.flank;
    if (f && !f.done) {
      const passed = dist2d(lp, goal) < dist2d(f.at, goal) - 5;
      // Given up when it has not got `flankStall` metres closer in
      // `flankStallSeconds` (a point the paths cannot reach).
      const d = dist2d(lp, f.at);
      if (f.best === undefined || d < f.best - FIRETEAM.flankStall) { f.best = d; f.bestAt = view.time; }
      const stalled = view.time - f.bestAt > FIRETEAM.flankStallSeconds;
      if (d <= FIRETEAM.flankReach || passed || stalled) { f.done = true; this.counts.flanksDone++; if (stalled) this.counts.flanksStalled++; }
      else {
        if (!f.order) {
          const at = f.at;
          f.order = closeToOrder({ kind: 'WPFollow', goalOf: () => at, radius: FIRETEAM.flankReach * 0.5, inherit: goalOrder });
          if (f.order) f.order.tactical = true;
        }
        if (f.order) return f.order;
      }
    }
    return this._tag(goalOrder);
  }

  /** A walkable point off to the team's side of the straight line, or null. */
  _flankPoint(team, from, goal, view) {
    const dx = goal[0] - from[0], dz = goal[2] - from[2];
    const d = Math.hypot(dx, dz);
    if (d < FIRETEAM.flankMin) return null;
    const ux = dx / d, uz = dz / d;
    const width = Math.min(FIRETEAM.flankWidthMax, Math.max(FIRETEAM.flankWidthMin, d * FIRETEAM.flankWidth));
    const mx = from[0] + dx * FIRETEAM.flankAlong, mz = from[2] + dz * FIRETEAM.flankAlong;
    for (const side of [team.side, -team.side]) {
      for (const w of [width, width * 0.6, width * 0.3]) {
        // Right of (ux, uz) is (uz, -ux).
        const x = mx + side * w * uz, z = mz - side * w * ux;
        if (!view.isWalkable || view.isWalkable(x, z)) return { at: [x, from[1], z], done: false, order: null };
      }
    }
    return null;
  }

  /** Infantry behind its hull: the slots in the hull's frame, a hold while
   *  one of them lags, the near ones boarding a free seat. */
  _escort(team, leader, hull, followers, onFoot, leaderOrder, view, bots, out) {
    const lp = leader.position;
    const cands = view.vehicles;
    const free = cands.filter(c => c.vehicleId === hull && !c.occupiedBy);
    let lagging = false;
    followers.forEach((id, k) => {
      const b = bots.get(id);
      if (b.seat) return;
      const d = dist2d(b.position, lp);
      if (d > FIRETEAM.strayDistance) { this.counts.strays++; out.set(id, this._tag(leaderOrder)); return; }
      // Every other one rides when there is a seat; the rest walk behind.
      if (free.length && d <= FIRETEAM.escortBoardRange && k % 2 === 1) {
        const held = b.order?.kind === 'WPBoard' ? free.find(c => c.id === b.order.candId) : null;
        const seat = held ?? free[0];
        free.splice(free.indexOf(seat), 1);
        if (!held) this.counts.boardOrders++;
        out.set(id, held ? b.order : boardOrder(seat, () => this.command.candidatesOf() ?? [], leaderOrder));
        return;
      }
      if (d > FIRETEAM.escortGap) lagging = true;
      out.set(id, this._follow(b, team, FIRETEAM.escort[k % FIRETEAM.escort.length], 'escort', leaderOrder, view));
    });
    if (team.hold && (!lagging || view.time - team.holdSince >= FIRETEAM.escortHoldMax)) {
      team.hold = null;
      team.holdCooldownUntil = view.time + FIRETEAM.escortHoldCooldown;
    }
    if (FIRETEAM.escortWaits && !team.hold && lagging && view.time >= (team.holdCooldownUntil ?? -Infinity)) {
      const p = [...lp];
      team.hold = closeToOrder({ kind: 'WPHold', goalOf: () => p, targetRadius: leader.unit?.radius ?? 1, leaderId: leader.id, inherit: leaderOrder });
      if (team.hold) { team.hold.tactical = true; team.hold.src = 'escort'; }
      team.holdSince = view.time;
      this.counts.escortHolds++;
    }
    out.set(leader.id, team.hold ?? leaderOrder);
  }

  /** A follower's slot order, kept while it is on the same leader and slot. */
  _follow(b, team, slot, form, inherit, view, anchorId = team.leader) {
    const leaderId = anchorId;
    // Local mod: a medic trails his slot by `medicBack` m (with the men, his
    // gun in the fight), a sniper by `sniperBack` m (the brain sends him off
    // to his own vantage points; this is where he waits for one).
    const back = b.role === 'medic' ? FIRETEAM.medicBack : b.role === 'sniper' ? FIRETEAM.sniperBack : 0;
    if (back) slot = [slot[0] * 0.5, slot[1] + back];
    const key = `${form}:${slot.join(',')}`;
    const cur = b.order;
    if (cur?.kind === 'WPFollow' && cur.leaderId === leaderId && cur.slot === key && cur.area === (inherit?.area ?? null)) return cur;
    const command = this.command;
    const walkable = view.isWalkable;
    const goalOf = () => {
      const lp = command.alive.get(leaderId);
      if (!lp) return null;
      const [hx, hz] = team.heading;
      const x = lp[0] + slot[0] * hz - slot[1] * hx;
      const z = lp[2] - slot[0] * hx - slot[1] * hz;
      // A slot past a wall (walkable, but not from the leader in a straight
      // line, as down a street) is the leader himself.
      if (walkable && !lineWalkable(walkable, lp[0], lp[2], x, z)) return lp;
      return [x, lp[1], z];
    };
    const o = closeToOrder({ kind: 'WPFollow', goalOf, radius: FIRETEAM.slotRadius, leaderId, slot: key, inherit });
    if (o) {
      o.tactical = true;
      // A man in formation does not go off for a vehicle of his own accord
      // (bot-mount.js `urgencyChange`): his leader picks the team's ride, and
      // a seat in it comes as a `WPBoard`. Followers wandering to the parked
      // tanks were the most common thing a Soviet did in his own base.
      // ...unless the team is far from where it is going (`rideFrom` m): a
      // free seat then takes him there (soldier-brain.js `rideNear`), the
      // owner's El Alamein foot soldiers who never reached anything.
      o.noMount = !(inherit?.point && Math.hypot(inherit.point[0] - b.position[0], inherit.point[1] - b.position[2]) > FIRETEAM.rideFrom);
    }
    return o;
  }

  /** The garrison's order, marked for the bots' tactical weights. */
  _tag(order) {
    if (order) order.tactical = true;
    return order;
  }

  _heading(from, goal, last) {
    let dx = goal[0] - from[0], dz = goal[2] - from[2];
    if (Math.hypot(dx, dz) < 1 && last) { dx = from[0] - last[0]; dz = from[2] - last[2]; }
    const n = Math.hypot(dx, dz);
    return n > 1e-6 ? [dx / n, dz / n] : [0, 1];
  }

  stats() {
    return { ...this.counts, teams: this.teams?.length ?? 0, ...(this.base.stats?.() ?? {}) };
  }
}

registerDoctrine('fireteam', (ctx) => new FireteamDoctrine(ctx));
