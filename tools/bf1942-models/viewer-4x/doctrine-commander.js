// The commander (local mod, INVENTION, the whole module): one mind per side
// over the fireteams (doctrine-fireteam.js), the page's default in this copy.
//
// The fireteams kept the engine SAI's goals: every team walked the shortest
// way to the nearest flag, one after another, and on Berlin the Soviets
// queued down the one street out of their spawn into the Axis guns at its
// end, for ten minutes (the owner's play test). The commander plans instead:
//
//  * The objective: the side's best enemy flag to take, scored by how near it
//    is to a flag the side already holds (the front) and its area value; one
//    whose attacks keep failing is set aside for `objectiveBanSeconds`.
//  * Lanes: the separate ways from the side's front flag to the objective,
//    found on the infantry map (a breadth-first search at `laneStep` m; each
//    next lane is the shortest with `laneBandMetres` closed round the ones before
//    it), up to `lanesMax`, none longer than `laneLongerMax` of the first.
//    The first `laneSourceOpen` m are left shared (Berlin's Soviet base has
//    one street out on the bots' map); after it the lanes split, east and
//    west of the block to Brunnenstrasse (140 m and 148 m).
//  * Waves: every assault team walks its lane to the lane's staging point,
//    short of where the side has been dying, and holds there. The wave goes
//    when `waveShare` of the assault force (at least `waveMinMen`) is staged
//    or the first team has waited `waveWait` s: the tanks first, then every
//    team down its own lane at once, so the defence has two streets to
//    watch, not one. A team that arrives late goes straight in.
//  * Memory: where the side's men die is a danger map (half-life
//    `dangerHalfLife` s). A lane is chosen by its danger, its load and its
//    failures; a wave that falls below `waveFailShare` of its strength
//    without taking the flag, or runs `waveMaxSeconds`, failed: its lanes
//    are marked, it regroups at the staging points, and after
//    `objectiveFailLimit` failures the objective is set aside.
//  * Everything else is the fireteams': defence of threatened flags, the
//    garrison's guards, calls for help, light vehicles, the tactical bots.

import { registerDoctrine, closeToOrder, boardOrder } from './doctrine.js';
import { FireteamDoctrine, FIRETEAM, RADIO, dist2d, flagKey } from './doctrine-fireteam.js';
import { zoneOf } from './nav-floors.js';
import { AIR_TASKING, groundedWithPilot } from './air-tasking.js';
import { humanUseOf } from './human-atlas.js';

export const COMMAND = {
  laneStep: 1,
  laneMargin: 160,
  /** The search box reaches this share of the way past both ends, so a
   *  lane may swing wide round the objective. */
  flankMarginShare: 0.6,
  /** A bigger box is searched on a coarser grid (2, 4... m a cell). */
  laneCellsMax: 350000,
  /** Lanes only where a cell and its four neighbours are walkable (3 m wide). */
  laneClearance: true,
  /** The extra cost of a lane cell 0, 1, 2... cells from a wall (1 m grid). */
  laneWallCost: [0, 3, 1.5, 0.6],
  /** A lane's cells this near a kept lane are not its own (`laneDistinct`). */
  laneBandMetres: 6,
  /** Not counted for distinctness: round the start (a base's one way out
   *  is every lane's) and round the objective. */
  laneSourceOpen: 30,
  laneTargetOpen: 20,
  lanesMax: 6,
  laneLongerMax: 2.6,
  /** A kept lane has at least this share of its cells away from the others. */
  laneDistinct: 0.4,
  /** A lane that comes back over more than this share of its way out is
   *  a spur, not a lane. */
  laneSpurMax: 0.3,
  /** Via points round the objective: angles in degrees from the line back
   *  to the start (0 is straight at it from the start's side, 180 behind
   *  it), at these shares of the distance (held to `flankRadiusMin`..
   *  `flankRadiusMax` m), each moved to walkable ground within
   *  `flankSettle` m. */
  flankAngles: [35, -35, 70, -70, 110, -110, 150, -150, 180],
  flankRadii: [0.35, 0.65],
  flankRadiusMin: 30,
  flankRadiusMax: 160,
  flankSettle: 14,
  /** Via points round the start too, `exitShare` of the way (held to
   *  `exitRadiusMin`..`exitRadiusMax` m), at these angles off the line to
   *  the objective: every way out of a base gets its lanes. */
  /** Off: tried on Berlin, the extra lanes out of the back of the Soviet
   *  base slowed the attack in five seeded runs (the first flag at 106..205 s
   *  against 73..108 s without them); one lane out of the back is found
   *  anyway once the ground floors are open. Try `[60, -60, 100, -100, 140,
   *  -140, 180]` on a level whose base has several ways out. */
  exitAngles: [],
  exitShare: 0.3,
  exitRadiusMin: 25,
  exitRadiusMax: 60,
  /** A team still at the start of its lane (no man past `repickFront`)
   *  weighs its lane again every `repickEvery` s (danger, load, failures). */
  repickEvery: 12,
  repickFront: 2,
  /** Ground steeper than this rise a metre (about 17 degrees) costs
   *  `steepToll` a metre of rise over it, on top of the engine's 3. */
  steepRise: 0.3,
  steepToll: 25,
  waypointEvery: 16,
  waypointReach: 9,
  stageShare: 0.15,
  stageMin: 45,
  stageSpread: 10,
  /** No waves: every team pushes up its own lane as soon as it has one,
   *  and a team wiped out takes another lane next life. The waves held
   *  every team at a staging point by the base for up to 45 s, sent them,
   *  and on a failed wave called all of them back to it: on Berlin the
   *  Soviets spent most of the match in a crowd at their spawn (the owner's
   *  recording). The wave constants below are for `continuous: false`. */
  continuous: true,
  /** Team wipes on one objective before it is set aside (continuous). */
  teamFailLimit: 8,
  /** Every `secondEvery`-th team goes for the next flag when its score is
   *  within `secondFarther` of the objective's (wave mode only). */
  secondEvery: 3,
  secondFarther: 2.0,
  /** Continuous mode spreads the attack over up to `objectivesMax` enemy
   *  flags, one per `teamsPerObjective` teams (so a big force works several
   *  parts of the map at once), each no more than `objectiveSpread` times
   *  the best one's score; a flag's share of the teams goes as 1 / score. */
  teamsPerObjective: 4,
  objectivesMax: 4,
  objectiveSpread: 2.5,
  /** A man on a lane walks to the waypoint `laneLook` past the one he is
   *  at: always a point ahead of him, never the one he stands on. A
   *  waypoint is passed within `waypointReach` m, or within `passNear` m
   *  once he is nearer the next one than it is. */
  laneLook: 1,
  passNear: 20,
  /** Men of a team spread `laneSpread` m either side of the lane, so a
   *  crowd does not queue on one point. */
  laneSpread: 4,
  /** From this far out a lane point lets a man take a free seat on the way. */
  laneRideFrom: 200,
  /** Lane points this near the objective are an assault (run in, shooting);
   *  before it the men advance by fire and movement. */
  assaultFrom: 60,
  /** A defending side's pushing teams spread along a front this many metres
   *  apart, across the line to the enemy. */
  frontSpread: 22,
  frontSlots: 5,
  /** Window posts (nav-floors.js). Every `overwatchEvery`-th attacking team
   *  takes posts `overwatchMin`..`overwatchMax` m from its objective, facing
   *  it, on its own side of it, for `overwatchFor` s, then goes in; a
   *  defending side's holding teams man posts within `holdPostReach` m of
   *  the flag they hold, facing the enemy; a sniper takes a post
   *  `sniperMin`..`sniperMax` m from his objective. A post a man could not
   *  climb to is left alone for `postBadFor` s. */
  overwatchEvery: 4,
  overwatchMin: 40,
  overwatchMax: 130,
  overwatchFor: 60,
  holdPostReach: 70,
  defendPostReach: 55,
  sniperMin: 60,
  sniperMax: 180,
  postBadFor: 60,
  /** Contact reports: a team whose leader has `callOdds` x its own men in
   *  enemies on the ground within `callRange` m (at least `callMin`) calls
   *  them in ("Enemy infantry spotted", "Requesting reinforcements"), at
   *  most every `callEvery` s; the nearest free teams within `callFrom` m,
   *  one per four enemies up to `callTeamsMax`, answer and come for
   *  `callHelpFor` s. Before this a team called only once it had lost two
   *  men, which in a crowd was after it was gone. */
  callRange: 70,
  callMin: 4,
  callOdds: 2,
  callEvery: 30,
  callFrom: 250,
  callTeamsMax: 2,
  callHelpFor: 35,
  /** A team answering a call goes to the caller's leader, to within this. */
  helpRadius: 12,
  /** Tank spacing: within `tankGap` m of a friendly tank nearer its goal, a
   *  tank waits `tankYield` s. */
  tankGap: 14,
  tankYield: 3,
  /** Tank hunting: an enemy tank within `huntTankReach` m of the side's
   *  anti-tank men draws `huntTankMen` of them to `huntTankStandOff` m. */
  huntTankReach: 150,
  huntTankMen: 3,
  huntTankStandOff: 35,
  /** A free tank's driver seat goes to a man within this. */
  crewReach: 60,
  /** No call for help this near an enemy base. */
  enemyBaseKeep: 90,
  /** No post this near the side's own base. */
  baseClear: 60,
  /** A post is taken for the ground it covers (nav-floors.js `covers`): at
   *  least `postCoverMin` of its sight points in the zone, scored up to
   *  `postCoverCap` less one for every `postWalk` m to it. The zones: rings
   *  round the flag (`attackRings` m) and the lanes in, their last
   *  `attackLaneReach` m (an attack's own) or `defendLaneReach` m (the
   *  enemy's, from its flag), each point padded `zonePad` m. */
  postCoverMin: 2,
  /** Sight points count out to this share of the view distance
   *  (`postSeeDefault` m without one). */
  postSeeShare: 0.9,
  /** A man at a post sweeps his gun over this many points of what it covers. */
  postLooks: 4,
  postSeeDefault: 80,
  postCoverCap: 12,
  postWalk: 25,
  attackRings: [8, 20, 32],
  attackLaneReach: 90,
  defendLaneReach: 120,
  zonePad: 6,
  /** A flanking team's pull toward the longer lanes (`_pickLane`). */
  flankBonus: 4,
  flankPullMax: Infinity,
  flankLongMax: Infinity,
  waveMinMen: 5,
  waveShare: 0.5,
  waveWait: 30,
  /** The wave goes after this long gathering, staged or not. */
  waveGatherMax: 45,
  waveFailShare: 0.35,
  waveMaxSeconds: 90,
  tankLead: 6,
  /** Tanks hold short of the objective while the wave gathers (off). */
  tankStages: false,
  dangerRadius: 15,
  dangerHalfLife: 90,
  massacreMin: 3,
  massacreWindow: 60,
  laneFailPenalty: 2,
  laneLoadPenalty: 3,
  /** Where the level has a human atlas (human-atlas.js, features/human-play-atlas): a lane
   *  over ground real players walked most costs up to this much less (under `laneFailPenalty`,
   *  so a lane humans liked never cancels one that failed). A team's first pick
   *  of a lane is then rolled, each lane by `exp(-cost / laneRollTemperature)`, so the side
   *  spreads over the lanes roughly as players do instead of all taking the cheapest. */
  humanLaneWeight: 1,
  /** Off (2026-12-18): on Berlin, over five seeds, the human term and the roll each left the
   *  bots further from where players go (16 m overlap 0.29 -> 0.24..0.26) and took fewer flags
   *  (features/human-play-atlas). Kept for the next attempt. */
  humanLanes: false,
  laneRollTemperature: 1,
  /** Only lanes within this much of the cheapest, and none that has failed, are rolled for. */
  laneRollWithin: 1,
  objectiveFailLimit: 3,
  objectiveBanSeconds: 120,
  alternativeShare: 1.3,
  /** Defending, a team holds within the flag's radius plus this. */
  frontHoldSlack: 10,
  /** A defending side's pushing teams go this share of the way to the
   *  nearest enemy flag, and stop this far short of an enemy spawn. */
  frontPush: 0.45,
  frontPushEvery: 3,
  frontBaseKeep: 100,
  /** The priority target: `priorityKills` kills in `priorityWindow` s; a
   *  tank within `priorityReach` m goes to `priorityStandOff` m of it. */
  priorityKills: 4,
  priorityWindow: 90,
  priorityReach: 300,
  priorityStandOff: 15,
  /** Tanks keep moving: a new point every `tankMoveEvery` s (or once within
   *  `tankArrive` m of it), round the objective `tankCircle` m out, or
   *  along the front `tankPatrolSpread` m apart. */
  tankMoveEvery: 20,
  tankArrive: 8,
  tankCircle: 14,
  tankPatrolSpread: 20,
  /** A capture: within this share of the flag's radius (at least 4 m). */
  captureShare: 0.7,
};

class CommanderDoctrine extends FireteamDoctrine {
  constructor(ctx) {
    super(ctx);
    this.name = 'commander';
    this.objective = null;
    this.lanes = new Map();
    this.deaths = [];
    this.wave = { status: 'gathering', since: 0, launchMen: 0, objective: null, firstStagedAt: null, teams: new Set() };
    this.objectiveFails = new Map();
    this.banned = new Map();
    /** Window posts held: bot id -> { order, post }; posts that failed: id -> until. */
    this.postOf = new Map();
    this.postBad = new Map();
    Object.assign(this.counts, { hunts: 0, waves: 0, wavesWon: 0, wavesFailed: 0, objectives: 0, lanesFound: 0 });
  }

  botDied(id, info = null) {
    const p = this.lastPos.get(id);
    // The danger map keeps what the enemy and the ground did (a lane
    // through wire or off a drop is a bad lane), not a friend's round.
    const cause = info?.cause ?? 'enemy';
    if (p && (cause === 'enemy' || cause === 'world')) this._markMassacre(this.deaths[this.deaths.push({ x: p[0], z: p[2], t: this.time }) - 1]);
    // His next life starts its own way along the lane.
    this.byTeam.get(id)?.cmd?.prog?.delete(id);
    super.botDied(id, info);
  }

  orders(view) {
    this._humanlike = !!view.humanlike;
    const out = super.orders(view);
    this._crewTanks(view, out);
    this._crewAircraft(view, out);
    this._tankSpacing(view, out);
    this._tankHunters(view, out);
    this._reinforce(view, out);
    return out;
  }

  // Once infantry gathers near an objective, keep a group on it even
  // when its leader mounts a vehicle or receives a different escort order.
  _reinforce(view, out) {
    const available = view.bots.filter(b => {
      const o = out.get(b.id) ?? b.order;
      return !b.seat && b.position && b.role !== 'sniper' && !o?.post &&
        !['WPPost', 'WPBoard', 'WPLeave'].includes(o?.kind) && o?.src !== 'defend';
    });
    const flags = (view.flags ?? []).filter(f => f.position && !f.uncapturable && f.team !== this.side);
    let group = this.reinforcement;
    const current = group && flags.find(f => flagKey(f) === group.key);
    // A white flag is still in progress. Keep the attackers there until
    // ownership actually changes, even when a wave would normally turn.
    if (current && !current.team && available.some(b => dist2d(b.position, current.position) < current.radius))
      group.until = view.time + 20;
    if (group && (view.time >= group.until || !current)) {
      this.reinforcement = group = null;
    }
    if (!group) {
      let best = 0;
      for (const f of flags) {
        const r = f.radius ?? 10;
        const nearby = available.filter(b => dist2d(b.position, f.position) < r + 105);
        if (nearby.length < (f.team ? 3 : 1)) continue;
        const score = nearby.reduce((sum,b) => sum + 1 / Math.max(r, dist2d(b.position, f.position)), f.team ? 0 : 1);
        if (score <= best) continue;
        best = score;
        group = { key: flagKey(f), flag: f, until: view.time + 42, orders: new Map() };
      }
      this.reinforcement = group;
    }
    if (!group) return;
    const { flag, orders } = group;
    const radius = flag.radius ?? 10;
    const distance = b => dist2d(b.position, flag.position);
    const near = available.filter(b => distance(b) <= radius + 115)
      .sort((a,b) => (distance(a) - (orders.has(a.id) ? 25 : 0)) - (distance(b) - (orders.has(b.id) ? 25 : 0)));
    for (const b of near.slice(0, 9)) {
      let order = orders.get(b.id);
      if (!order) {
        order = closeToOrder({ kind: 'WPHold', goalOf: () => flag.position, radius: radius * COMMAND.captureShare });
        Object.assign(order, { tactical: true, noMount: true, assault: true, push: true, src: 'capture' });
        orders.set(b.id, order);
      }
      out.set(b.id, order);
    }
  }

  /** A tank with a friendly tank within `tankGap` m that is nearer its own
   *  goal stops for `tankYield` s and lets it go first: the tanks drove into
   *  each other in Berlin's streets and slowed to a crawl (the owner). */
  _tankSpacing(view, out) {
    const t = view.time;
    const tanks = view.bots.filter(b => b.seat?.drives && b.seat.kind === 'tank');
    const yields = this.tankYields ??= new Map();
    for (const a of tanks) {
      const y = yields.get(a.id);
      if (y && t < y.until) { out.set(a.id, y.order); continue; }
      yields.delete(a.id);
      const goalA = (out.get(a.id) ?? a.order)?.point;
      if (!goalA) continue;
      const dA = Math.hypot(goalA[0] - a.position[0], goalA[1] - a.position[2]);
      for (const b of tanks) {
        if (b === a || yields.has(b.id) || dist2d(a.position, b.position) > COMMAND.tankGap) continue;
        const goalB = (out.get(b.id) ?? b.order)?.point;
        const dB = goalB ? Math.hypot(goalB[0] - b.position[0], goalB[1] - b.position[2]) : Infinity;
        if (dB >= dA) continue;
        const at = [...a.position];
        const o = closeToOrder({ kind: 'WPHold', goalOf: () => at, radius: 5 });
        if (!o) break;
        o.tactical = true; o.src = 'tankYield';
        yields.set(a.id, { until: t + COMMAND.tankYield, order: o });
        out.set(a.id, o);
        this.counts.tankYields = (this.counts.tankYields ?? 0) + 1;
        break;
      }
    }
  }

  /** Enemy tanks are hunted: each one within `huntTankReach` m of the
   *  side's anti-tank men draws up to `huntTankMen` of them (the nearest,
   *  not in a seat or at a window), who go to `huntTankStandOff` m of it on
   *  their side of it, as an assault; their rockets do the rest (the
   *  target choice weighs a tank first for a rocket). Tanks lived far too
   *  long (the owner). */
  _tankHunters(view, out) {
    const mine = new Set(view.roster);
    const enemyTanks = (view.vehicles ?? []).filter(c => c.drives && c.kind === 'tank' && c.occupiedBy && !mine.has(c.occupiedBy));
    const taken = new Set();
    const hunts = this.tankHunts ??= new Map();   // bot id -> { tank, order }
    for (const c of enemyTanks) {
      const tp = c.pos;
      const cands = view.bots.filter(b => b.role === 'at' && !b.seat && !taken.has(b.id) && !this.postOf.has(b.id)
        && dist2d(b.position, tp) <= COMMAND.huntTankReach)
        .sort((a, b) => dist2d(a.position, tp) - dist2d(b.position, tp)).slice(0, COMMAND.huntTankMen);
      for (const b of cands) {
        taken.add(b.id);
        let h = hunts.get(b.id);
        if (!h || h.tank !== c.vehicleId) {
          const tankId = c.vehicleId, command = this.command, me = b.id;
          const goalOf = () => {
            const v = (command.candidatesOf?.() ?? []).find(x => x.vehicleId === tankId && x.drives);
            const p = command.alive.get(me);
            if (!v || !v.occupiedBy || !p) return null;
            const dx = p[0] - v.pos[0], dz = p[2] - v.pos[2], n = Math.hypot(dx, dz) || 1;
            const r = Math.min(n, COMMAND.huntTankStandOff);
            return [v.pos[0] + dx / n * r, v.pos[1], v.pos[2] + dz / n * r];
          };
          const o = closeToOrder({ kind: 'WPFollow', goalOf, radius: 8 });
          if (!o) continue;
          o.tactical = true; o.assault = true; o.noMount = true; o.src = 'tankHunt';
          h = { tank: c.vehicleId, order: o };
          hunts.set(b.id, h);
          this.counts.tankHunts = (this.counts.tankHunts ?? 0) + 1;
        }
        if (!h.order.lost) out.set(b.id, h.order);
      }
    }
    for (const id of [...hunts.keys()]) if (!taken.has(id)) hunts.delete(id);
  }

  /** The side's own tanks are crewed: each free driver's seat of a tank the
   *  side may take (its own or no one's) goes to the nearest man on foot
   *  within `crewReach` m of it (not at a window post), who keeps the order
   *  till he is in or the seat is taken. The lanes' orders carry `noMount`
   *  close to the objective, and on Berlin (107 m from the Soviet spawn to
   *  the first flag) no Soviet ever got into the two T-34s at his spawn: the
   *  Germans walked up and drove them off (the owner's play test). */
  _crewTanks(view, out) {
    const cands = view.vehicles ?? [];
    const bots = new Map(view.bots.map(b => [b.id, b]));
    const crew = this.crew ??= new Map();   // candidate id -> bot id
    const busy = new Set(crew.values());
    for (const c of cands) {
      if (!c.drives || c.kind !== 'tank') continue;
      if (c.hullTeam && c.hullTeam !== this.side) continue;
      const held = crew.get(c.id);
      if (c.occupiedBy) { crew.delete(c.id); continue; }
      const pos = c.entry ? [c.entry[0], c.pos[1], c.entry[1]] : c.pos;
      if (held) {
        const b = bots.get(held);
        if (b && !b.seat && b.order?.kind === 'WPBoard' && b.order.candId === c.id) { out.set(held, b.order); continue; }
        crew.delete(c.id); busy.delete(held);
      }
      let best = null, bestD = COMMAND.crewReach;
      for (const b of view.bots) {
        if (b.seat || busy.has(b.id) || this.postOf.has(b.id)) continue;
        const o = out.get(b.id) ?? b.order;
        if (o?.kind === 'WPBoard' || o?.kind === 'WPPost') continue;
        const d = dist2d(b.position, pos);
        if (d < bestD) { bestD = d; best = b; }
      }
      if (!best) continue;
      const o = boardOrder(c, () => this.command.candidatesOf() ?? [], null);
      o.tactical = true;
      out.set(best.id, o);
      crew.set(c.id, best.id);
      busy.add(best.id);
      this.counts.crewOrders = (this.counts.crewOrders ?? 0) + 1;
    }
  }

  /** Local mod (air-tasking.js): the crews of the side's aircraft. Each
   *  empty aircraft the side may take gets a pilot, and each free seat of a
   *  plane a bot pilots that still stands on the ground a gunner: the
   *  nearest man on foot within `AIR_TASKING.crewReach` m (not at a window
   *  post, not already boarding), who keeps the order till he is in, the
   *  seat is taken or the plane has gone (its pilot holds for him,
   *  `waitsForCrew`). No more than `AIR_TASKING.crewShare` of the side's
   *  men are in or walking to aircraft. The owner, 2026-11-17: "the ally
   *  bots rarely use the aircrafts" and "Bombers usually take off with just
   *  one pilot, no machine gunners". */
  _crewAircraft(view, out) {
    const cands = view.vehicles ?? [];
    const bots = new Map(view.bots.map(b => [b.id, b]));
    const crew = this.airCrew ??= new Map();   // candidate id -> bot id
    const busy = new Set([...crew.values(), ...(this.crew?.values() ?? [])]);
    const flying = view.bots.filter(b => b.seat?.kind === 'air').length;
    let airCap = Math.floor(view.bots.length * AIR_TASKING.crewShare) - flying - crew.size;
    // Pilots first, then gunners: a gunner's seat is only offered once its
    // plane has someone to fly it.
    const order = cands.filter(c => c.kind === 'air').sort((a, b) => (b.drives ? 1 : 0) - (a.drives ? 1 : 0));
    for (const c of order) {
      if (c.hullTeam && c.hullTeam !== this.side) continue;
      if (c.upright === false) continue;
      const held = crew.get(c.id);
      const wanted = c.drives ? !c.driver : groundedWithPilot(c.vehicleId);
      if (c.occupiedBy || !wanted) { crew.delete(c.id); continue; }
      const pos = c.entry ? [c.entry[0], c.pos[1], c.entry[1]] : c.pos;
      if (held) {
        const b = bots.get(held);
        if (b && !b.seat && b.order?.kind === 'WPBoard' && b.order.candId === c.id) { out.set(held, b.order); continue; }
        crew.delete(c.id); busy.delete(held);
      }
      if (airCap <= 0) continue;
      let best = null, bestD = AIR_TASKING.crewReach;
      for (const b of view.bots) {
        if (b.seat || busy.has(b.id) || this.postOf.has(b.id)) continue;
        const o = out.get(b.id) ?? b.order;
        if (o?.kind === 'WPBoard' || o?.kind === 'WPPost') continue;
        const d = dist2d(b.position, pos);
        if (d < bestD) { bestD = d; best = b; }
      }
      if (!best) continue;
      const o = boardOrder(c, () => this.command.candidatesOf() ?? [], null);
      o.tactical = true;
      o.airCrew = true;
      out.set(best.id, o);
      crew.set(c.id, best.id);
      busy.add(best.id);
      airCap--;
      this.counts.airCrewOrders = (this.counts.airCrewOrders ?? 0) + 1;
    }
  }

  /** Infantry does not hang on a passing tank in the commander's plan: the
   *  men keep their own lanes (switching between a tank's wake and the lane
   *  every pass was half of the Soviets' running in circles). */
  _tankFor() { return null; }

  /** Local mod (features/bot-imperfections): a death joins a massacre once `massacreMin` of
   *  the side's deaths fall within `dangerRadius` of each other inside `massacreWindow` s. */
  _markMassacre(e) {
    const r2 = COMMAND.dangerRadius * COMMAND.dangerRadius;
    const near = this.deaths.filter(o => Math.abs(o.t - e.t) <= COMMAND.massacreWindow && (o.x - e.x) ** 2 + (o.z - e.z) ** 2 <= r2);
    if (near.length >= COMMAND.massacreMin) for (const o of near) o.massacre = true;
  }

  /** The danger at a point: the side's recent deaths near it, decayed. With the human-like
   *  layer on, only massacres count: one man shot on a street is no reason to leave it. */
  _dangerAt(x, z) {
    let d = 0;
    const r2 = COMMAND.dangerRadius * COMMAND.dangerRadius;
    const onlyMassacres = !!this._humanlike;
    for (const e of this.deaths) {
      if (onlyMassacres && !e.massacre) continue;
      if ((e.x - x) ** 2 + (e.z - z) ** 2 > r2) continue;
      d += Math.pow(0.5, (this.time - e.t) / COMMAND.dangerHalfLife);
    }
    return d;
  }

  // -------------------------------------------------------------------------
  // The plan, once a pass, before the teams
  // -------------------------------------------------------------------------

  _prePass(view, bots, enemies) {
    const t = view.time;
    this._contactReports(view, bots, enemies);
    // Losing tickets: fewer of the capturable flags than the enemy. The side
    // pushes (`push` on its lane orders; no pinned holds).
    {
      const caps = (view.flags ?? []).filter(f => f.position && !f.uncapturable && f.team);
      const ours = caps.filter(f => f.team === this.side).length;
      this.bleeding = ours < caps.length - ours;
    }
    // Window posts: a dead man's or a failed one is free again (a failed
    // one after `postBadFor` s).
    for (const [id, h] of this.postOf) {
      if (h.order.failed) this.postBad.set(h.post.id, t + COMMAND.postBadFor);
      // (or one he was not sent to last pass: his team has other work)
      if (!bots.has(id) || h.order.failed || h.pass < this.counts.passes - 1) this.postOf.delete(id);
    }
    this.priority = this._priorityTarget(view);
    this.deaths = this.deaths.filter(e => t - e.t < COMMAND.dangerHalfLife * 4);
    const flags = (view.flags ?? []).filter(f => f.position);
    const held = flags.filter(f => f.team === this.side);
    const obj = this.objective ? flags.find(f => flagKey(f) === this.objective.name) : null;
    // Another objective taken (or set aside): all are picked again.
    for (const tg of [this.second, ...(this.targets ?? []).slice(1)]) {
      if (!tg) continue;
      const f = flags.find(x => flagKey(x) === tg.name);
      if (!f || f.team === this.side || (this.banned.get(flagKey(f)) ?? -Infinity) > t) {
        this.second = null;
        this.targets = null;
        if (obj && obj.team !== this.side) this._newObjective(view, flags, held);
        break;
      }
    }
    // Taken: the wave won; pick the next.
    if (obj && obj.team === this.side) {
      if (this.wave.status === 'assault') { this.counts.wavesWon++; this._radioAny(view, RADIO.roger); }
      this.objectiveFails.delete(flagKey(obj));
      this._newObjective(view, flags, held);
    } else if (!obj || (this.banned.get(flagKey(obj)) ?? -Infinity) > t) {
      this._newObjective(view, flags, held);
    }
    if (!this.objective) return;
    this._waveStep(view, bots);
  }

  /** The enemy who has killed the most of this side lately (at least
   *  `priorityKills` in `KILL window`), where he is now; or null. */
  _priorityTarget(view) {
    const log = this.command.killLog?.();
    const now = this.command.clock?.();
    if (!log || now == null) return null;
    const mine = new Set(view.roster);
    let best = null, bestN = COMMAND.priorityKills - 1;
    for (const [id, times] of log) {
      if (mine.has(id) || !view.alive.has(id)) continue;
      const n = times.filter(t => now - t < COMMAND.priorityWindow).length;
      if (n > bestN) { bestN = n; best = id; }
    }
    return best ? { id: best, kills: bestN, pos: view.alive.get(best) } : null;
  }

  /** Another enemy flag no more than `alternativeShare` as far from the
   *  side's flags as `name` is. */
  _alternativeTo(view, name) {
    const flags = (view.flags ?? []).filter(f => f.position);
    const held = flags.filter(f => f.team === this.side);
    const near = f => Math.min(...held.map(h => dist2d(h.position, f.position)));
    const cur = flags.find(f => flagKey(f) === name);
    if (!cur || !held.length) return false;
    const d = near(cur);
    return flags.some(f => flagKey(f) !== name && f.team !== this.side && !f.uncapturable && near(f) <= COMMAND.alternativeShare * d);
  }

  _newObjective(view, flags, held) {
    const t = view.time;
    const cands = flags.filter(f => f.team !== this.side && !f.uncapturable && !((this.banned.get(flagKey(f)) ?? -Infinity) > t));
    const scored = [];
    for (const f of cands) {
      let near = null, nd = Infinity;
      for (const h of held) { const d = dist2d(h.position, f.position); if (d < nd) { nd = d; near = h; } }
      if (!near) continue;
      const value = Math.max(0.5, (f._cp?.areaValue ?? f.areaValue ?? 30) / 30);
      scored.push({ f, from: near, score: nd / value });
    }
    scored.sort((a, b) => a.score - b.score);
    const best = scored[0]?.f ?? null, from = scored[0]?.from ?? null;
    this.objective = best ? { name: flagKey(best), flag: best, from } : null;
    // The next flag, if not much farther: `secondShare` of the teams go for
    // it, so the attack spreads over two parts of the map (on Berlin every
    // team went up the same two streets to Brunnenstrasse).
    const next = scored[1];
    this.second = next && next.score <= COMMAND.secondFarther * scored[0].score
      ? { name: flagKey(next.f), flag: next.f, from: next.from } : null;
    // Continuous: the attack spread over several flags, more of them the
    // bigger the side (`teamsPerObjective`), each team drawn by 1 / score.
    const nTeams = this.teams?.length ?? 1;
    const want = Math.max(1, Math.min(COMMAND.objectivesMax, Math.ceil(nTeams / COMMAND.teamsPerObjective)));
    this.targets = best
      ? scored.filter(s => s.score <= COMMAND.objectiveSpread * scored[0].score).slice(0, want)
        .map(s => ({ name: flagKey(s.f), flag: s.f, from: s.from, weight: 1 / Math.max(1, s.score) }))
      : null;
    this.wave = { status: 'gathering', since: t, launchMen: 0, objective: best?.name ?? null, firstStagedAt: null, teams: new Set() };
    for (const team of this.teams ?? []) { team.cmd = null; }
    if (best) this.counts.objectives++;
  }

  /** The lanes from the objective's front flag to it (cached). */
  _lanesFor(view) {
    const o = this.objective;
    const key = `${flagKey(o.from)}>${o.name}`;
    let lanes = this.lanes.get(key);
    if (!lanes) {
      lanes = findLanes(view.isWalkable, o.from.position, o.flag.position, view.heightAt);
      for (const lane of lanes) lane.stage = stageIndex(lane, o.flag.position);
      this.lanes.set(key, lanes);
      this.counts.lanesFound += lanes.length;
    }
    return lanes;
  }

  /** Gather, launch, and judge the wave. */
  _waveStep(view, bots) {
    const t = view.time;
    const w = this.wave;
    if (COMMAND.continuous) { w.status = 'assault'; return; }
    const assaultTeams = (this.teams ?? []).filter(team => team.cmd && team.leader !== null && !team.defend);
    const men = team => team.members.filter(id => bots.get(id) && !bots.get(id).seat).length;
    const force = assaultTeams.reduce((n, team) => n + men(team), 0);
    if (w.status === 'gathering') {
      const staged = assaultTeams.filter(team => team.cmd.state === 'staged');
      const stagedMen = staged.reduce((n, team) => n + men(team), 0);
      if (staged.length) w.firstStagedAt ??= t;
      const ready = stagedMen >= Math.max(COMMAND.waveMinMen, COMMAND.waveShare * force)
        || (w.firstStagedAt !== null && t - w.firstStagedAt >= COMMAND.waveWait && stagedMen > 0)
        || (t - w.since >= COMMAND.waveGatherMax && force > 0);
      if (ready) {
        w.status = 'assault';
        w.since = t;
        w.launchMen = Math.max(1, force);
        w.teams = new Set(assaultTeams.map(team => team.index));
        this.counts.waves++;
        const caller = staged[0]?.leader;
        if (caller) this._radio(caller, RADIO.followMe, view, true);
      }
    } else if (w.status === 'assault') {
      const alive = assaultTeams.filter(team => w.teams.has(team.index)).reduce((n, team) => n + men(team), 0);
      const failed = alive < COMMAND.waveFailShare * w.launchMen || t - w.since > COMMAND.waveMaxSeconds;
      if (failed) {
        this.counts.wavesFailed++;
        const name = this.objective.name;
        const n = (this.objectiveFails.get(name) ?? 0) + 1;
        this.objectiveFails.set(name, n);
        for (const team of assaultTeams) {
          if (team.cmd?.lane) team.cmd.lane.fails = (team.cmd.lane.fails ?? 0) + 1;
          if (team.cmd) { team.cmd.state = 'toStage'; team.cmd.lane = null; }
        }
        // Set the objective aside only for one about as near: a flag behind
        // it (Berlin's next ones are through the same street) is no way round.
        if (n >= COMMAND.objectiveFailLimit && this._alternativeTo(view, name)) {
          this.banned.set(name, t + COMMAND.objectiveBanSeconds);
          this.objectiveFails.delete(name);
        }
        w.status = 'gathering';
        w.since = t;
        w.firstStagedAt = null;
      }
    }
  }

  // -------------------------------------------------------------------------
  // A team's attack: its lane, its staging point, the wave
  // -------------------------------------------------------------------------

  /** The objective a team works (continuous): its share of the targets by
   *  weight, drawn from its index so it keeps the same one all along. */
  _targetOf(team) {
    const tgs = this.targets;
    if (!tgs || tgs.length < 2) return this.objective;
    const total = tgs.reduce((s, x) => s + x.weight, 0);
    const u = ((team.index * 0.6180339887) % 1) * total;
    let acc = 0;
    for (const x of tgs) { acc += x.weight; if (u < acc) return x; }
    return tgs[tgs.length - 1];
  }

  _attack(team, ctx) {
    if (!this.objective) return this._holdFront(team, ctx);
    const main = this.objective;
    if (COMMAND.continuous) {
      this.objective = this._targetOf(team);
      try { return this._attackObjective(team, ctx); } finally { this.objective = main; }
    }
    // A team on the second objective runs the same attack with it.
    if (this.second && team.index % COMMAND.secondEvery === COMMAND.secondEvery - 1) {
      this.objective = this.second;
      try { return this._attackObjective(team, ctx); } finally { this.objective = main; }
    }
    return this._attackObjective(team, ctx);
  }

  _attackObjective(team, ctx) {
    const { leader, free, followers, bots, view, out } = ctx;
    const lanes = this._lanesFor(view);
    if (!lanes.length) return super._attack(team, ctx);
    const cmd = team.cmd ??= { state: 'toStage', lane: null, index: 0, orders: new Map(), holds: new Map() };
    if (!cmd.lane || !lanes.includes(cmd.lane)) {
      cmd.lane = this._pickLane(lanes, team, view);
      cmd.index = nearestIndex(cmd.lane, leader.position);
      cmd.orders.clear();
      cmd.holds.clear();
      cmd.prog?.clear();
    }
    if (COMMAND.continuous) return this._laneAdvance(team, ctx, lanes, cmd);
    let lane = cmd.lane;
    const wave = this.wave;
    const going = wave.status === 'assault';
    // A new leader (the last one died) may stand back down the lane.
    const ni = nearestIndex(lane, leader.position);
    if (ni < cmd.index - 1) {
      // Continuous: the team was wiped (its new leader is back at the
      // base): the lane counts a failure and the team takes the best lane
      // again, so the next life tries another way round.
      if (COMMAND.continuous && cmd.index - ni > 3) {
        lane.fails = (lane.fails ?? 0) + 1;
        const name = this.objective.name;
        const n = (this.objectiveFails.get(name) ?? 0) + 1;
        this.objectiveFails.set(name, n);
        if (n >= COMMAND.teamFailLimit && this._alternativeTo(view, name)) {
          this.banned.set(name, view.time + COMMAND.objectiveBanSeconds);
          this.objectiveFails.delete(name);
        }
        cmd.lane = this._pickLane(lanes, team, view, false);
        cmd.orders.clear();
        cmd.holds.clear();
        cmd.index = nearestIndex(cmd.lane, leader.position);
        cmd.state = 'toStage';
        return this._attackObjective(team, ctx);
      }
      cmd.index = ni; cmd.state = 'toStage';
    }
    // Advance along the lane.
    while (cmd.index < lane.points.length - 1
           && Math.hypot(lane.points[cmd.index][0] - leader.position[0], lane.points[cmd.index][1] - leader.position[2]) < COMMAND.waypointReach) cmd.index++;
    if (!going) {
      if (cmd.state === 'assault') cmd.state = 'toStage';
      if (cmd.index >= lane.stage) cmd.state = 'staged';
      if (cmd.state === 'staged') {
        this._stageHold(team, free, bots, lane, out);
        return;
      }
    } else {
      if (cmd.state !== 'assault') {
        cmd.state = 'assault';
        this._radio(leader.id, team.index % 2 ? RADIO.go : RADIO.attacking, view);
        wave.teams.add(team.index);
      }
    }
    const order = this._laneOrder(cmd, going, view);
    if (!order) return super._attack(team, ctx);
    out.set(leader.id, order);
    team.heading = this._heading(leader.position, [order.point[0], 0, order.point[1]], this.lastPos.get(leader.id));
    // His men: the wedge behind him, or the same lane point when he is stuck.
    const lp = leader.position;
    const dGoal = dist2d(lp, [this.objective.flag.position[0], 0, this.objective.flag.position[2]]);
    if (team.progress?.key !== `${this.objective.name}` || dGoal < team.progress.best - FIRETEAM.leaderStallMetres) {
      team.progress = { key: `${this.objective.name}`, best: dGoal, at: view.time };
    }
    const stuck = view.time - team.progress.at > FIRETEAM.leaderStallSeconds;
    followers.forEach((id, k) => {
      const b = bots.get(id);
      if (b.seat) return;
      if (stuck || dist2d(b.position, lp) > FIRETEAM.strayDistance) { out.set(id, order); return; }
      const o = this._follow(b, team, FIRETEAM.wedge[k % FIRETEAM.wedge.length], 'wedge', order, view);
      if (o) o.assault = going;
      out.set(id, o);
    });
  }

  /** Continuous attack: every man of the team on foot walks the team's lane
   *  by his own progress, always to a waypoint ahead of him, a few metres
   *  to his own side of it, and the flag at the end.
   *
   *  The fireteams' wedge put each follower on a slot in his leader's frame,
   *  turned by the leader's heading every pass, and on the leader himself
   *  when a wall stood between them; a stalled leader sent his men to his
   *  own waypoint, where they arrived and crouched. With a crowd in a base
   *  the slots swung from one side of a leader to the other as he turned a
   *  corner, and the Soviets on Berlin ran round their leaders in circles
   *  (the owner's play test; their goal moved to the far side of them 1.4
   *  times a minute, 10 other jumps). A man's waypoint here only ever moves
   *  forward in his life, and his order object is shared by every man on
   *  the same waypoint and side of the lane, so it does not re-plan him. */
  _laneAdvance(team, ctx, lanes, cmd) {
    const { leader, free, bots, view, out } = ctx;
    const lane = cmd.lane;
    const prog = cmd.prog ??= new Map();
    const last = lane.points.length - 1;
    const men = free.filter(id => bots.get(id) && !bots.get(id).seat);
    if (!men.length) return;
    // Where each man is on the lane: never back while he lives.
    const passed = (i, p) => {
      const a = lane.points[i], b = lane.points[i + 1];
      const da = Math.hypot(a[0] - p[0], a[1] - p[2]);
      if (da < COMMAND.waypointReach) return true;
      return da < COMMAND.passNear && Math.hypot(b[0] - p[0], b[1] - p[2]) < Math.hypot(b[0] - a[0], b[1] - a[1]);
    };
    let front = 0;
    const idx = new Map();
    for (const id of men) {
      const p = bots.get(id).position;
      let i = prog.get(id);
      if (i == null) i = nearestIndex(lane, p);
      while (i < last && passed(i, p)) i++;
      prog.set(id, i);
      idx.set(id, i);
      front = Math.max(front, i);
    }
    // The whole team back at the start after it had gone well up the lane:
    // wiped. The lane counts a failure and the team takes the best lane again
    // (on the next pass), so its next lives try another way round.
    if ((cmd.front ?? 0) > 4 && front <= 1) {
      lane.fails = (lane.fails ?? 0) + 1;
      const name = this.objective.name;
      const n = (this.objectiveFails.get(name) ?? 0) + 1;
      this.objectiveFails.set(name, n);
      if (n >= COMMAND.teamFailLimit && this._alternativeTo(view, name)) {
        this.banned.set(name, view.time + COMMAND.objectiveBanSeconds);
        this.objectiveFails.delete(name);
      }
      cmd.front = 0;
      cmd.lane = this._pickLane(lanes, team, view, false);
      cmd.orders.clear();
      prog.clear();
      return this._laneAdvance(team, ctx, lanes, cmd);
    }
    cmd.front = front;
    // Still at the base: the lanes are weighed again now and then, so a team
    // queuing for a street the side is dying in takes another way out.
    cmd.pickedAt ??= view.time;
    if (front <= COMMAND.repickFront && view.time - cmd.pickedAt > COMMAND.repickEvery) {
      cmd.pickedAt = view.time;
      const again = this._pickLane(lanes, team, view, false);
      if (again !== lane) {
        this.counts.repicks = (this.counts.repicks ?? 0) + 1;
        cmd.lane = again;
        cmd.orders.clear();
        prog.clear();
        return this._laneAdvance(team, ctx, lanes, cmd);
      }
    }
    if (cmd.state !== 'assault') {
      cmd.state = 'assault';
      this._radio(leader.id, team.index % 2 ? RADIO.go : RADIO.attacking, view);
    }
    const lead = idx.get(leader.id) ?? front;
    team.heading = this._heading(leader.position, [lane.points[Math.min(last, lead + 1)][0], 0, lane.points[Math.min(last, lead + 1)][1]], this.lastPos.get(leader.id));
    // Overwatch: every `overwatchEvery`-th team, for its first
    // `overwatchFor` s on an objective, takes windows facing it short of it,
    // on its own side; snipers always do. A man with no post walks the lane.
    const f = this.objective.flag;
    const from = this.objective.from?.position ?? null;
    cmd.since ??= view.time;
    // (not a side losing tickets: it pushes, and its overwatch teams sat in
    // the windows of the base it had just taken, the owner's play test)
    const watch = !this.bleeding && team.index % COMMAND.overwatchEvery === COMMAND.overwatchEvery - 1 && view.time - cmd.since < COMMAND.overwatchFor;
    men.forEach((id, k) => {
      const b = bots.get(id);
      const sniper = b.role === 'sniper';
      // (each order carries the side's push; the objects are shared and kept)
      const push = !!this.bleeding;
      if (watch || sniper) {
        const post = this._postFor(b, view, f.position, sniper ? COMMAND.sniperMin : COMMAND.overwatchMin,
          sniper ? COMMAND.sniperMax : COMMAND.overwatchMax, this._attackZone(lanes, f), from);
        if (post) { out.set(id, post); return; }
      }
      const g = Math.min(last, idx.get(id) + COMMAND.laneLook);
      const side = (k % 3) - 1;
      const o = this._laneOrderAt(cmd, g, side, view);
      if (o) o.push = push;
      out.set(id, o);
    });
  }

  /** The order for waypoint `g` of the team's lane, `side` (-1, 0, 1)
   *  `laneSpread` m off it across the lane where the ground allows (the
   *  flag itself at the end); one object per waypoint and side. */
  _laneOrderAt(cmd, g, side, view) {
    const lane = cmd.lane;
    const last = lane.points.length - 1;
    const atFlag = g >= last;
    const key = atFlag ? 'flag' : `${g}:${side}`;
    let o = cmd.orders.get(key);
    if (o) return o;
    const f = this.objective.flag;
    let at;
    if (atFlag) at = [f.position[0], f.position[1], f.position[2]];
    else {
      const p = lane.points[g], q = lane.points[Math.max(0, g - 1)];
      let x = p[0], z = p[1];
      const dx = p[0] - q[0], dz = p[1] - q[1], n = Math.hypot(dx, dz);
      if (side && n > 1e-3) {
        const sx = x - dz / n * side * COMMAND.laneSpread, sz = z + dx / n * side * COMMAND.laneSpread;
        if (!view.isWalkable || lineWalkableXZ(view.isWalkable, x, z, sx, sz)) { x = sx; z = sz; }
      }
      at = [x, f.position[1], z];
    }
    const radius = atFlag ? Math.max(4, (f.radius ?? 10) * COMMAND.captureShare) : 5;
    o = closeToOrder({ kind: atFlag ? 'WPHold' : 'WPFollow', goalOf: () => at, radius });
    if (!o) return null;
    o.tactical = true;
    const dFlag = Math.hypot(at[0] - f.position[0], at[2] - f.position[2]);
    // Far out on a big map a free seat on the way is taken (the engine's
    // Change); in a town, near the fight, the men keep to their feet.
    o.noMount = dFlag < COMMAND.laneRideFrom;
    o.assault = atFlag || dFlag < COMMAND.assaultFrom;
    o.lane = true;
    o.src = atFlag ? 'capture' : 'lane';
    cmd.orders.set(key, o);
    return o;
  }

  /** A window post for `b` within `minR`..`maxR` m of `center` ([x, y, z])
   *  that sees at least `postCoverMin` points of `zone` (nav-floors.js
   *  `zoneOf`), on `near`'s side of it when given (no farther from `near`
   *  than the center is, plus 20 m), not in the side's own base: his own if
   *  he holds one there, else the best free one for him (what it sees of the
   *  zone, less a point for every `postWalk` m he has to go). Its order, or
   *  null.
   *
   *  The first picker asked a post to see the flag: Berlin's flags stand in
   *  streets and squares the windows round them mostly do not see (6 of 159
   *  posts 40..130 m from Brunnenstrasse, none for Bernauer), and a whole
   *  match handed out eight posts. A window is worth taking for the ground it
   *  covers: the enemy's ways in, the ground round the objective. */
  _postFor(b, view, center, minR, maxR, zone, near = null) {
    const floors = view.floors;
    if (!floors?.posts?.length || b.seat || !zone?.size) return null;
    const held = this.postOf.get(b.id);
    if (held) {
      const p = held.post;
      const d = Math.hypot(p.x - center[0], p.z - center[2]);
      if (d >= minR - 1 && d <= maxR + 1 && held.zone === zone) {
        if (!held.order.rotate) {
          held.pass = this.counts.passes;
          return held.order;
        }
        // Let the guard resume ground duty if there is no other window.
        this.postBad.set(p.id, view.time + 18);
      }
      this.postOf.delete(b.id);
    }
    const taken = new Set([...this.postOf.values()].map(h => h.post.id));
    const t = view.time;
    // Only what a man there can see counts: the level's view distance
    // (Berlin's fog: 55 m), not the 150 m a window looks down a street.
    const seeMax = (view.viewDistance ?? COMMAND.postSeeDefault) * COMMAND.postSeeShare;
    let best = null, bestScore = -Infinity;
    for (const p of floors.postsNear(center[0], center[2], maxR, null, 0, taken)) {
      if ((this.postBad.get(p.id) ?? -Infinity) > t) continue;
      if (Math.hypot(p.x - center[0], p.z - center[2]) < minR) continue;
      if (near && Math.hypot(p.x - near[0], p.z - near[2]) > Math.hypot(center[0] - near[0], center[2] - near[2]) + 20) continue;
      if (this._nearOwnBase(p, view)) continue;
      const cover = floors.covers(p, zone, seeMax);
      if (cover < COMMAND.postCoverMin) continue;
      const score = Math.min(cover, COMMAND.postCoverCap) - Math.hypot(p.x - b.position[0], p.z - b.position[2]) / COMMAND.postWalk;
      if (score > bestScore) { bestScore = score; best = p; }
    }
    if (!best) { this.counts.postNone = (this.counts.postNone ?? 0) + 1; return null; }
    const path = floors.pathTo(best);
    if (!path) { this.postBad.set(best.id, t + COMMAND.postBadFor * 10); return null; }
    const at = [best.x, best.y, best.z];
    const o = closeToOrder({ kind: 'WPHold', goalOf: () => at, radius: 1.5 });
    if (!o) return null;
    o.tactical = true;
    o.noMount = true;
    o.post = best;
    o.postPath = path;
    o.postLooks = floors.lookPoints(best, zone, seeMax, COMMAND.postLooks);
    o.src = 'post';
    this.postOf.set(b.id, { order: o, post: best, zone, pass: this.counts.passes });
    this.counts.posts = (this.counts.posts ?? 0) + 1;
    return o;
  }

  /** The ground an attack's overwatch covers: round the objective (rings at
   *  `attackRings` m) and its lanes' last `attackLaneReach` m in (cached). */
  _attackZone(lanes, flag) {
    const key = `atk:${flagKey(flag)}`;
    let z = (this.zones ??= new Map()).get(key);
    if (!z) {
      const fp = flag.position, pts = [];
      for (const r of COMMAND.attackRings) for (let a = 0; a < 12; a++) pts.push([fp[0] + Math.cos(a * Math.PI / 6) * r, fp[2] + Math.sin(a * Math.PI / 6) * r]);
      for (const lane of lanes) for (const q of lane.points) if (Math.hypot(q[0] - fp[0], q[1] - fp[2]) <= COMMAND.attackLaneReach) pts.push(q);
      z = zoneOf(pts, COMMAND.zonePad);
      this.zones.set(key, z);
    }
    return z;
  }

  /** The ground a flag's defenders cover: the enemy's ways in to it (lanes
   *  from the enemy's flag, their last `defendLaneReach` m) and round the
   *  flag (cached). */
  _defendZone(view, flag, enemy) {
    const key = `def:${flagKey(enemy)}>${flagKey(flag)}`;
    let z = (this.zones ??= new Map()).get(key);
    if (!z) {
      const fp = flag.position, pts = [];
      for (const r of COMMAND.attackRings) for (let a = 0; a < 12; a++) pts.push([fp[0] + Math.cos(a * Math.PI / 6) * r, fp[2] + Math.sin(a * Math.PI / 6) * r]);
      for (const lane of findLanes(view.isWalkable, enemy.position, fp, view.heightAt)) {
        for (const q of lane.points) if (Math.hypot(q[0] - fp[0], q[1] - fp[2]) <= COMMAND.defendLaneReach) pts.push(q);
      }
      z = zoneOf(pts, COMMAND.zonePad);
      this.zones.set(key, z);
    }
    return z;
  }

  /** A threatened flag's defenders (the fireteams' `_assignDefence`) take
   *  the windows within `defendPostReach` m of it that cover the enemy's ways
   *  in; a man with no window holds the flag's ground as before. */
  _defendOrders(team, free, bots, inherit, view, out) {
    const f = team.defend.flag;
    const enemy = (view.flags ?? []).filter(x => x.position && x.team && x.team !== this.side)
      .map(x => ({ x, d: dist2d(x.position, f.position) })).sort((a, b) => a.d - b.d)[0]?.x ?? null;
    if (!enemy) return super._defendOrders(team, free, bots, inherit, view, out);
    const zone = this._defendZone(view, f, enemy);
    const rest = [];
    for (const id of free) {
      const b = bots.get(id);
      if (b.seat) continue;
      const post = this._postFor(b, view, f.position, 0, COMMAND.defendPostReach, zone);
      if (post) out.set(id, post); else rest.push(id);
    }
    if (rest.length) super._defendOrders(team, rest, bots, inherit, view, out);
  }

  /** Calls for help on sight of a stronger enemy, and the answers. */
  _contactReports(view, bots, enemies) {
    const t = view.time;
    for (const team of this.teams ?? []) {
      if (team.leader === null || team.defend || team.helping) continue;
      if (t - (team.calledAt ?? -Infinity) < COMMAND.callEvery) continue;
      const lp = bots.get(team.leader)?.position;
      if (!lp) continue;
      // Not from the side's own base: a team still in its spawn sees the
      // enemy line at the mouth of the street out of it, called, and the
      // answers walked back into the base and called in their turn (Berlin,
      // 128 a side: 101 of 215 Soviet lives over 40 s never left it).
      if (this._nearOwnSpawn(lp, view)) continue;
      // ...nor at the enemy's: the answers brought the side to the door of
      // the enemy spawn and held it shut (Berlin's Germans, the owner's play
      // test).
      if (this._nearEnemyBase(lp, view)) continue;
      const men = team.members.filter(id => bots.has(id)).length;
      let near = 0;
      for (const e of enemies) if (dist2d(e, lp) <= COMMAND.callRange && Math.abs(e[1] - lp[1]) < FIRETEAM.airAbove) near++;
      if (near < Math.max(COMMAND.callMin, COMMAND.callOdds * men)) continue;
      team.calledAt = t;
      this.counts.calls = (this.counts.calls ?? 0) + 1;
      // The second man spots, the leader asks; the answers are "Roger".
      const spotter = team.members.find(id => id !== team.leader && bots.has(id) && !bots.get(id).seat);
      if (spotter) this._radio(spotter, RADIO.infantrySpotted, view, true);
      const want = Math.min(COMMAND.callTeamsMax, Math.ceil(near / 4));
      const answer = (this.teams ?? [])
        .filter(o => o !== team && o.leader !== null && !o.defend && !o.helping && (o.pinnedUntil ?? -Infinity) <= t && bots.has(o.leader) && !bots.get(o.leader).seat)
        .map(o => ({ o, d: dist2d(bots.get(o.leader).position, lp) }))
        .filter(x => x.d <= COMMAND.callFrom)
        .sort((a, b) => a.d - b.d).slice(0, want);
      if (!answer.length) continue;
      this._radio(team.leader, RADIO.reinforcements, view, true);
      for (const { o } of answer) {
        o.helping = { leaderId: team.leader, until: t + COMMAND.callHelpFor, order: null };
        this.counts.helps++;
        this._radio(o.leader, RADIO.roger, view, true);
      }
    }
  }

  /** A team answering a call: every man to the caller's leader, as an
   *  assault (the fireteams' wedge on the caller swung round him as he
   *  turned, the same circles as the lanes had). */
  _helpOrders(team, leader, followers, bots, inherit, view, out) {
    const h = team.helping;
    if (view.time > h.until || !view.alive.has(h.leaderId)) { team.helping = null; return false; }
    if (!h.order) {
      const id = h.leaderId, command = this.command;
      const o = closeToOrder({ kind: 'WPFollow', goalOf: () => command.alive.get(id) ?? null, radius: COMMAND.helpRadius });
      if (!o) { team.helping = null; return false; }
      o.tactical = true; o.assault = true; o.noMount = true; o.src = 'help';
      h.order = o;
    }
    for (const id of [leader.id, ...followers]) if (!bots.get(id)?.seat) out.set(id, h.order);
    return true;
  }

  /** Within `enemyBaseKeep` m of an uncapturable flag of the other side. */
  _nearEnemyBase(p, view) {
    for (const f of view.flags ?? []) {
      if (f.uncapturable && f.position && f.team && f.team !== this.side && dist2d(f.position, p) < COMMAND.enemyBaseKeep) return true;
    }
    return false;
  }

  /** Within `baseClear` m of one of the side's own uncapturable flags. */
  _nearOwnBase(p, view) {
    for (const f of view.flags ?? []) {
      if (f.team === this.side && f.uncapturable && f.position && Math.hypot(f.position[0] - p.x, f.position[2] - p.z) < COMMAND.baseClear) return true;
    }
    return false;
  }

  /** No enemy flag to take (Berlin's Axis: the Soviet base is all the
   *  Soviets hold, and it cannot be taken): the side defends. Its teams hold
   *  its own flags, most of them the one nearest the enemy, at the flag, not
   *  at the enemy's door (the SAI sent them to the Soviet spawn's way out,
   *  and the Axis armour parked across it all match). */
  _holdFront(team, { leader, free, followers, bots, view, out }) {
    const flags = (view.flags ?? []).filter(f => f.position);
    const mine = flags.filter(f => f.team === this.side && !f.uncapturable);
    const theirs = flags.filter(f => f.team !== this.side && f.team);
    // Nothing to fight over on foot: each side holds only a base that cannot
    // be taken (Battle of Britain, the sea maps), so the men stay where they are.
    if (!mine.length || !theirs.length) return this._holdHere(team, free, bots, null, 'nofront', out);
    const front = mine.map(f => ({ f, d: Math.min(...theirs.map(e => dist2d(e.position, f.position))) }))
      .sort((a, b) => a.d - b.d);
    // Two of every three teams push out to meet the enemy: a point
    // `frontPush` of the way from the front flag to the nearest enemy flag,
    // no nearer than `frontBaseKeep` m to one that cannot be taken (a
    // spawn), as an assault (they fight on their feet and keep going). The
    // rest hold the front flag, or the next. A side that only held its
    // flags stood in them all match (the owner: the Germans stand still too).
    // (One team in `frontPushEvery` pushes; the rest hold the flags from
    // their windows: two in three in the open on the push line was a crowd
    // in the street, and the buildings round the flags stood empty.)
    // Local mod (features/gavutu-tanambogo, "Bots"): an enemy that comes from the sea (Gavutu's US, from its
    // destroyers) has no front on land to push out to: the push point was in the water, a route nobody found. Then
    // nobody pushes, and the teams spread over every flag the side holds, the beaches and the hills alike, to meet
    // the landings where they come ashore.
    const nearest = theirs.map(e => ({ e, d: dist2d(e.position, front[0].f.position) })).sort((a, b) => a.d - b.d)[0].e;
    const ashore = !nearest.uncapturable || !!walkableNear(view.isWalkable,
      front[0].f.position[0] + (nearest.position[0] - front[0].f.position[0]) * COMMAND.frontPush,
      front[0].f.position[2] + (nearest.position[2] - front[0].f.position[2]) * COMMAND.frontPush, 15);
    const pushing = ashore && team.index % COMMAND.frontPushEvery === 0;
    // The front flag's windows, or (every third team) the next flag's; from the sea, the flags in turn.
    const pick = !ashore ? front[team.index % front.length].f
      : front[(team.index % COMMAND.frontPushEvery === 2 && front.length > 1) ? 1 : 0].f;
    const key = `${flagKey(pick)}:${pushing}`;
    if (team.frontHold?.name !== key) {
      let at = [pick.position[0], pick.position[1], pick.position[2]];
      let o = null;
      if (pushing) {
        const enemy = theirs.map(e => ({ e, d: dist2d(e.position, pick.position) })).sort((a, b) => a.d - b.d)[0].e;
        const d = dist2d(enemy.position, pick.position);
        let share = COMMAND.frontPush;
        if (enemy.uncapturable && d > 0) share = Math.min(share, Math.max(0, 1 - COMMAND.frontBaseKeep / d));
        let fx = pick.position[0] + (enemy.position[0] - pick.position[0]) * share;
        let fz = pick.position[2] + (enemy.position[2] - pick.position[2]) * share;
        // Spread along a front across the line to the enemy, one spot a
        // team (`frontSlots` of them, `frontSpread` m apart): every pushing
        // team on one 10 m circle was a crowd of fifty at 128 a side.
        const slot = (team.index % COMMAND.frontSlots) - Math.floor(COMMAND.frontSlots / 2);
        if (slot && d > 1e-3) {
          const ux = (enemy.position[0] - pick.position[0]) / d, uz = (enemy.position[2] - pick.position[2]) / d;
          fx += -uz * slot * COMMAND.frontSpread;
          fz += ux * slot * COMMAND.frontSpread;
        }
        const spot = walkableNear(view.isWalkable, fx, fz, 15) ?? [fx, fz];
        at = [spot[0], pick.position[1], spot[1]];
        o = closeToOrder({ kind: 'WPHold', goalOf: () => at, radius: 10 });
        if (o) o.assault = true;
      } else {
        o = closeToOrder({ kind: 'WPHold', goalOf: () => at, radius: Math.max(12, (pick.radius ?? 10) + COMMAND.frontHoldSlack) });
      }
      if (o) { o.tactical = true; o.noMount = true; o.src = 'front'; }
      team.frontHold = { name: key, order: o };
    }
    const o = team.frontHold.order;
    if (!o) return;
    // The holding team mans the windows round its flag that face the enemy;
    // a man with no post holds the flag's ground.
    const enemyFlag = theirs.map(e => ({ e, d: dist2d(e.position, pick.position) })).sort((a, b) => a.d - b.d)[0].e;
    for (const id of free) {
      const b = bots.get(id);
      if (b.seat) continue;
      const post = (!pushing || b.role === 'sniper')
        ? this._postFor(b, view, pick.position, 0, COMMAND.holdPostReach, this._defendZone(view, pick, enemyFlag)) : null;
      out.set(id, post ?? o);
    }
  }

  /** The lane with the least danger, load and failure. `fresh`: a team's first pick of a
   *  lane, rolled where the level has a human atlas; a repick keeps the cheapest. */
  _pickLane(lanes, team, view, fresh = true) {
    const human = COMMAND.humanLanes ? this._humanLaneUse(lanes, view) : null;
    const costs = [];
    const load = new Map();
    for (const other of this.teams) if (other !== team && other.cmd?.lane) load.set(other.cmd.lane, (load.get(other.cmd.lane) ?? 0) + 1);
    let best = lanes[0], bestCost = Infinity;
    for (const lane of lanes) {
      let danger = 0;
      for (const p of lane.points) danger += this._dangerAt(p[0], p[1]);
      // Every other team is a flanking team: it wants the longest way
      // round (`flankBonus` per lane length over the shortest), the rest the
      // shortest. With every team on the cheapest lane the whole attack went
      // up one street and the rest of the map stayed empty.
      const longer = lane.length / lanes[0].length - 1;
      const flank = team.index % 2 === 1 && lanes.length > 1;
      // Use the side’s confirmed sightings only at lane-selection time.
      // One opponent contributes once even on a densely sampled lane.
      let contactCost = 0;
      for (const sight of view?.enemy?.knowledge?.sightings?.values() ?? []) {
        const age = view.time - sight.at;
        if (age > 8 || age < 0) continue;
        if (lane.points.some(([x,z]) => (x-sight.pos[0])**2 + (z-sight.pos[2])**2 < 24**2))
          contactCost += 2 * (1 - age / 8);
      }
      const commitment = lane === team.cmd?.lane ? 1 : 0;
      const cost = contactCost + danger - commitment + (lane.fails ?? 0) * COMMAND.laneFailPenalty + (load.get(lane) ?? 0) * COMMAND.laneLoadPenalty
        // (a flanker's pull is capped at `flankPullMax` longer, and a lane
        // past `flankLongMax` costs him: with lanes out of the back of the
        // base, the longest was 3x the shortest and half the side walked it)
        + (flank ? -COMMAND.flankBonus * Math.min(longer, COMMAND.flankPullMax) + COMMAND.flankBonus * Math.max(0, longer - COMMAND.flankLongMax) : longer)
        - (human ? COMMAND.humanLaneWeight * human.get(lane) : 0);
      costs.push(cost);
      if (cost < bestCost) { bestCost = cost; best = lane; }
    }
    if (!human || !fresh || lanes.length < 2) return best;
    // Seeded (`this.random`, the command's stream), so a seeded match stays repeatable.
    const w = costs.map((c, i) => (lanes[i].fails || c - bestCost > COMMAND.laneRollWithin) && lanes[i] !== best ? 0
      : Math.exp(-(c - bestCost) / COMMAND.laneRollTemperature));
    let r = this.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < lanes.length; i++) if ((r -= w[i]) <= 0) return lanes[i];
    return best;
  }

  /** Each lane's human use, 0..1 (`humanUseOf`, against the level's busiest ground): the mean of the atlas over the
   *  lane's own points (past the shared way out of the start, and not within `laneBandMetres`
   *  of another lane), where every lane differs. Null without an atlas for the side. */
  _humanLaneUse(lanes, view) {
    const use = humanUseOf(view.humanAtlas, this.side);
    if (!use || lanes.length < 2) return null;
    if (lanes.humanUse) return lanes.humanUse;
    const band2 = COMMAND.laneBandMetres * COMMAND.laneBandMetres;
    const raw = new Map();
    for (const lane of lanes) {
      const [sx, sz] = lane.points[0];
      let sum = 0, n = 0;
      for (const p of lane.points) {
        if ((p[0] - sx) ** 2 + (p[1] - sz) ** 2 < COMMAND.laneSourceOpen ** 2) continue;
        if (lanes.some(o => o !== lane && o.points.some(q => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 < band2))) continue;
        sum += use(p[0], p[1]); n++;
      }
      raw.set(lane, n ? sum / n : 0);
    }
    lanes.humanUse = raw;
    return raw;
  }

  /** The leader's next point: the lane's next waypoint, or the flag itself
   *  at the end (where the capture is), marked for the assault. */
  _laneOrder(cmd, going, view) {
    const lane = cmd.lane;
    const last = cmd.index >= lane.points.length - 1;
    const key = last ? 'flag' : cmd.index;
    let o = cmd.orders.get(key);
    if (!o) {
      const f = this.objective.flag;
      const at = last ? [f.position[0], f.position[1], f.position[2]] : [lane.points[cmd.index][0], f.position[1], lane.points[cmd.index][1]];
      const radius = last ? Math.max(4, (f.radius ?? 10) * COMMAND.captureShare) : 6;
      o = closeToOrder({ kind: last ? 'WPHold' : 'WPFollow', goalOf: () => at, radius });
      if (!o) return null;
      o.tactical = true;
      o.noMount = true;
      o.src = last ? 'capture' : 'lane';
      cmd.orders.set(key, o);
    }
    o.assault = going;
    return o;
  }

  /** The staged team holds round its lane's staging point, spread out. */
  _stageHold(team, free, bots, lane, out) {
    const cmd = team.cmd;
    const sp = lane.points[lane.stage];
    free.forEach((id, k) => {
      const b = bots.get(id);
      if (b.seat) return;
      let o = cmd.holds.get(id);
      if (!o) {
        const a = (k / Math.max(1, free.length)) * 2 * Math.PI;
        const at = [sp[0] + Math.cos(a) * COMMAND.stageSpread * 0.5, b.position[1], sp[1] + Math.sin(a) * COMMAND.stageSpread * 0.5];
        o = closeToOrder({ kind: 'WPHold', goalOf: () => at, radius: COMMAND.stageSpread });
        if (!o) return;
        o.tactical = true;
        o.noMount = true;
        o.src = 'stage';
        cmd.holds.set(id, o);
      }
      out.set(id, o);
    });
  }

  /** In a wave, a team does not stop to hold when it loses men: the wave's
   *  own judgement (fail, regroup) decides. Nor does a side losing tickets:
   *  it still calls for help, and keeps going. */
  _pinned(team, leader, enemies, view) {
    if (this.objective && this.wave.status === 'assault' && team.cmd?.state === 'assault') return false;
    const pinned = super._pinned(team, leader, enemies, view);
    return pinned && !this.bleeding;
  }

  /** Tanks: hold short of the objective while the wave gathers, and go in
   *  `tankLead` s ahead of it (they start when it launches; the infantry has
   *  further to walk from the staging points). */
  _escort(team, leader, hull, followers, onFoot, leaderOrder, view, bots, out) {
    // A priority target (the gun killing the side's men) within reach: the
    // tank goes for it, to `priorityStandOff` m, and its threat-weighted
    // target choice does the rest.
    const pr = this.priority;
    if (pr && dist2d(leader.position, pr.pos) <= COMMAND.priorityReach) {
      if (team.hunt?.id !== pr.id) {
        const id = pr.id, command = this.command;
        const o = closeToOrder({ kind: 'WPFollow', goalOf: () => command.alive.get(id) ?? null, radius: COMMAND.priorityStandOff });
        if (o) { o.tactical = true; o.assault = true; o.src = 'hunt'; }
        team.hunt = { id, order: o };
        this.counts.hunts++;
      }
      if (team.hunt.order && !team.hunt.order.lost) return super._escort(team, leader, hull, followers, onFoot, team.hunt.order, view, bots, out);
    }
    if (!this.objective) {
      // Defending: the tank sits at the front flag with the infantry.
      const flags = (view.flags ?? []).filter(x => x.position);
      const mine = flags.filter(x => x.team === this.side && !x.uncapturable);
      const theirs = flags.filter(x => x.team !== this.side && x.team);
      if (mine.length && theirs.length) {
        const front = mine.map(x => ({ x, d: Math.min(...theirs.map(e => dist2d(e.position, x.position))) })).sort((a, b) => a.d - b.d)[0].x;
        // A tank does not sit: it patrols the front, along the line across
        // the way to the enemy (the defending infantry's push line, no nearer
        // an enemy base than `frontBaseKeep`), a new point every
        // `tankMoveEvery` s. Parked at the flag it watched the men in the
        // street and was the grenades' (the owner).
        const enemy = theirs.map(e => ({ e, d: dist2d(e.position, front.position) })).sort((a, b) => a.d - b.d)[0].e;
        const dd = dist2d(enemy.position, front.position) || 1;
        let share = COMMAND.frontPush;
        if (enemy.uncapturable) share = Math.min(share, Math.max(0, 1 - COMMAND.frontBaseKeep / dd));
        const ux = (enemy.position[0] - front.position[0]) / dd, uz = (enemy.position[2] - front.position[2]) / dd;
        const cx = front.position[0] + ux * dd * share, cz = front.position[2] + uz * dd * share;
        const pts = [];
        for (let k = -2; k <= 2; k++) pts.push([cx - uz * k * COMMAND.tankPatrolSpread, front.position[1], cz + ux * k * COMMAND.tankPatrolSpread]);
        const o = this._tankMove(team, `front:${flagKey(front)}`, pts, view);
        if (o) return super._escort(team, leader, hull, followers, onFoot, o, view, bots, out);
      }
      return super._escort(team, leader, hull, followers, onFoot, leaderOrder, view, bots, out);
    }
    const f = this.objective.flag;
    const d = dist2d(leader.position, f.position);
    const stageDist = Math.max(COMMAND.stageMin, 90);
    let order = leaderOrder;
    if (this.wave.status === 'assault') {
      // Into the objective and round it: four points `tankCircle` m out,
      // the next every `tankMoveEvery` s, never parked on the flag.
      const pts = [];
      for (let k = 0; k < 4; k++) pts.push([f.position[0] + Math.cos(k * Math.PI / 2) * COMMAND.tankCircle, f.position[1], f.position[2] + Math.sin(k * Math.PI / 2) * COMMAND.tankCircle]);
      order = this._tankMove(team, `obj:${this.objective.name}`, pts, view);
    } else if (COMMAND.tankStages && d <= stageDist + 30) {
      const p = [...leader.position];
      if (!team.tankHold || dist2d(team.tankHold.at, p) > 15) {
        const o = closeToOrder({ kind: 'WPHold', goalOf: () => p, radius: 6 });
        if (o) { o.tactical = true; o.src = 'tankStage'; }
        team.tankHold = { at: p, order: o };
      }
      order = team.tankHold.order ?? leaderOrder;
    } else {
      // Off: a tank holding at its stage on Berlin stood in the one street
      // out of the Soviet spawn and corked it. Tanks lead: they go.
      const at = [f.position[0], f.position[1], f.position[2]];
      if (team.tankGo?.name !== this.objective.name) {
        const o = closeToOrder({ kind: 'WPFollow', goalOf: () => at, radius: Math.max(6, (f.radius ?? 10)) });
        if (o) { o.tactical = true; o.src = 'tank'; }
        team.tankGo = { name: this.objective.name, order: o };
      }
      order = team.tankGo.order ?? leaderOrder;
    }
    return super._escort(team, leader, hull, followers, onFoot, order ?? leaderOrder, view, bots, out);
  }

  /** A tank's moving order: one of `pts` ([x, y, z]), the next every
   *  `tankMoveEvery` s or once it is there, as an assault (cached per point). */
  _tankMove(team, key, pts, view) {
    const T = team.tankMove?.key === key ? team.tankMove : (team.tankMove = { key, i: team.index % pts.length, at: view.time, orders: new Map() });
    const leaderPos = view.alive.get(team.leader);
    const cur = pts[T.i];
    if (view.time - T.at > COMMAND.tankMoveEvery || (leaderPos && dist2d(leaderPos, cur) < COMMAND.tankArrive)) {
      T.i = (T.i + 1) % pts.length; T.at = view.time;
    }
    let o = T.orders.get(T.i);
    if (!o) {
      const at = pts[T.i];
      o = closeToOrder({ kind: 'WPFollow', goalOf: () => at, radius: COMMAND.tankArrive });
      if (!o) return null;
      o.tactical = true; o.assault = true; o.src = 'tank';
      T.orders.set(T.i, o);
    }
    return o;
  }

  _radioAny(view, message) {
    const team = (this.teams ?? []).find(x => x.leader !== null);
    if (team) this._radio(team.leader, message, view);
  }

  stats() {
    return { ...super.stats(), objective: this.objective?.flag.name ?? null, lanes: this.counts.lanesFound };
  }
}

// ---------------------------------------------------------------------------
// Lanes on the infantry map
// ---------------------------------------------------------------------------

/** Up to `lanesMax` separate ways from `a` to `b` ([x, y, z] each), each
 *  `{ points: [[x, z]...] every waypointEvery m, length, via }`, shortest
 *  first.
 *
 *  The first version found them one after another, closing a band round
 *  each lane for the next search. Every way out of a base that shares its
 *  first street with the shortest lane was shut with it, so the flanks that
 *  branch off further up were never found (Berlin: the Soviets never turned
 *  off the main street, and the owner drew four routes they never tried).
 *  Now: two searches over the ground, one from each end, with the ground's
 *  cost (`laneCost`: steep slopes cost, as the engine's own step cost
 *  does), and every lane is the cheapest way through a via point round the
 *  objective, ahead of it, on either side of it and behind it
 *  (`flankAngles` x `flankRadii`). A lane is kept when it is not much
 *  longer than the shortest (`laneLongerMax`), does not run out and back on
 *  itself, and most of it (`laneDistinct`) is away from the lanes already
 *  kept: they may share the street out of the base, and split after it. */
export function findLanes(isWalkable, a, b, heightAt = null) {
  if (!isWalkable) return [];
  const span = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const margin = Math.max(COMMAND.laneMargin, COMMAND.flankMarginShare * span);
  const x0 = Math.min(a[0], b[0]) - margin, x1 = Math.max(a[0], b[0]) + margin;
  const z0 = Math.min(a[2], b[2]) - margin, z1 = Math.max(a[2], b[2]) + margin;
  let step = COMMAND.laneStep;
  while (((x1 - x0) / step + 1) * ((z1 - z0) / step + 1) > COMMAND.laneCellsMax) step *= 2;
  const W = Math.ceil((x1 - x0) / step) + 1, H = Math.ceil((z1 - z0) / step) + 1, N = W * H;
  const walk = new Uint8Array(N);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) walk[j * W + i] = isWalkable(x0 + i * step, z0 + j * step) ? 1 : 0;
  // Room for a man and the ones beside him: on the 1 m grid a cell is a
  // lane's only when its four neighbours are walkable too (a way 3 m wide).
  // A one-cell gap is a way for the map's flood, not for a crowd: on Berlin
  // the lane out of the back of the Soviet spawn ran through one, its points
  // failed the route search hundreds of times a match, and a third of the
  // side queued there, far from the fight (the owner's play test).
  if (step === 1 && COMMAND.laneClearance) {
    const wide = new Uint8Array(N);
    for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
      const c = j * W + i;
      wide[c] = walk[c] && walk[c - 1] && walk[c + 1] && walk[c - W] && walk[c + W] ? 1 : 0;
    }
    walk.set(wide);
  }
  // Down the middle of a street, not along its wall: a cell `d` cells from
  // the nearest unwalkable one costs `laneWallCost[d]` more (the shortest
  // way hugs the wall at every corner, and the Soviets on Berlin ran along
  // the right-hand wall of the street out of their spawn).
  const wallD = new Uint8Array(N).fill(255);
  {
    const q = new Int32Array(N);
    let h = 0, t = 0;
    for (let c = 0; c < N; c++) if (!walk[c]) { wallD[c] = 0; q[t++] = c; }
    while (h < t) {
      const c = q[h++], d = wallD[c];
      if (d >= COMMAND.laneWallCost.length) continue;
      const i = c % W;
      for (const n of [i + 1 < W ? c + 1 : -1, i > 0 ? c - 1 : -1, c + W < N ? c + W : -1, c - W >= 0 ? c - W : -1]) {
        if (n >= 0 && wallD[n] === 255) { wallD[n] = d + 1; q[t++] = n; }
      }
    }
  }
  // The ground's cost of a cell: 1, plus its rise to its neighbours.
  const cost = new Float32Array(N).fill(1);
  if (heightAt) {
    const h = new Float32Array(N);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const v = heightAt(x0 + i * step, z0 + j * step); h[j * W + i] = Number.isFinite(v) ? v : NaN; }
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const c = j * W + i;
      if (!walk[c] || !Number.isFinite(h[c])) continue;
      let rise = 0;
      for (const n of [i + 1 < W ? c + 1 : -1, i > 0 ? c - 1 : -1, j + 1 < H ? c + W : -1, j > 0 ? c - W : -1]) {
        if (n >= 0 && walk[n] && Number.isFinite(h[n])) rise = Math.max(rise, Math.abs(h[n] - h[c]) / step);
      }
      cost[c] = laneCost(rise);
    }
  }
  for (let c = 0; c < N; c++) if (walk[c] && wallD[c] < COMMAND.laneWallCost.length) cost[c] += COMMAND.laneWallCost[wallD[c]] / step;
  const cellOf = (x, z) => [Math.round((x - x0) / step), Math.round((z - z0) / step)];
  // The nearest walkable cell to a point within `reach` cells (a flag can stand on painted ground).
  const settle = ([i, j], reach) => {
    for (let r = 0; r <= reach; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const x = i + di, y = j + dj;
      if (x >= 0 && y >= 0 && x < W && y < H && walk[y * W + x]) return y * W + x;
    }
    return -1;
  };
  const near = Math.max(2, Math.round(12 / step));
  const s = settle(cellOf(a[0], a[2]), near), g = settle(cellOf(b[0], b[2]), near);
  if (s < 0 || g < 0) return [];
  const fromS = dijkstra(walk, cost, W, H, s);
  const fromG = dijkstra(walk, cost, W, H, g);
  if (!Number.isFinite(fromS.dist[g])) return [];
  const trace = (tree, c) => { const out = []; for (let k = c; k !== -1; k = tree.prev[k]) out.push(k); return out; };
  const xz = c => [x0 + (c % W) * step, z0 + ((c - (c % W)) / W) * step];
  // The candidates: the shortest, then one through each via point.
  const cands = [{ cells: trace(fromS, g).reverse(), via: null }];
  const ux = (a[0] - b[0]) / (span || 1), uz = (a[2] - b[2]) / (span || 1);
  const reach = Math.max(2, Math.round(COMMAND.flankSettle / step));
  const seenVia = new Set();
  // Round the objective (how a lane comes in), and round the start (how it
  // leaves: a base with two ways out had every lane through the first).
  const rings = [];
  for (const share of COMMAND.flankRadii) {
    const r = Math.max(COMMAND.flankRadiusMin, Math.min(COMMAND.flankRadiusMax, share * span));
    for (const deg of COMMAND.flankAngles) rings.push({ cx: b[0], cz: b[2], dx: ux, dz: uz, r, deg });
  }
  const rs = Math.max(COMMAND.exitRadiusMin, Math.min(COMMAND.exitRadiusMax, COMMAND.exitShare * span));
  for (const deg of COMMAND.exitAngles) rings.push({ cx: a[0], cz: a[2], dx: -ux, dz: -uz, r: rs, deg });
  for (const { cx, cz, dx: rx, dz: rz, r, deg } of rings) {
    {
      const t = deg * Math.PI / 180, c = Math.cos(t), sn = Math.sin(t);
      const vx = cx + (rx * c - rz * sn) * r, vz = cz + (rx * sn + rz * c) * r;
      const v = settle(cellOf(vx, vz), reach);
      if (v < 0 || seenVia.has(v) || !Number.isFinite(fromS.dist[v]) || !Number.isFinite(fromG.dist[v])) continue;
      seenVia.add(v);
      const leg1 = trace(fromS, v).reverse(), leg2 = trace(fromG, v);
      // Out to the via point and back the same way is no lane.
      if (spurShare(leg1, leg2, W, step) > COMMAND.laneSpurMax) continue;
      cands.push({ cells: cutLoops(leg1.concat(leg2.slice(1))), via: xz(v) });
    }
  }
  for (const c of cands) c.length = c.cells.length * step;
  const shortest = cands[0].length;
  const rest = cands.slice(1).filter(c => c.length <= COMMAND.laneLongerMax * shortest).sort((p, q) => p.length - q.length);
  // Greedy: shortest first, each next one mostly away from those kept.
  const taken = new Uint8Array(N);
  const band = Math.max(1, Math.round(COMMAND.laneBandMetres / step));
  const lanes = [];
  const keep = cand => {
    const every = Math.max(1, Math.round(COMMAND.waypointEvery / step));
    const points = [];
    for (let n = every; n < cand.cells.length; n += every) points.push(xz(cand.cells[n]));
    points.push([b[0], b[2]]);
    lanes.push({ points, length: cand.length, fails: 0, via: cand.via });
    for (const c of cand.cells) {
      const i = c % W, j = (c - i) / W;
      for (let dj = -band; dj <= band; dj++) for (let di = -band; di <= band; di++) {
        const x = i + di, y = j + dj;
        if (x >= 0 && y >= 0 && x < W && y < H) taken[y * W + x] = 1;
      }
    }
  };
  keep(cands[0]);
  for (const cand of rest) {
    if (lanes.length >= COMMAND.lanesMax) break;
    let own = 0, counted = 0;
    for (const c of cand.cells) {
      const [x, z] = xz(c);
      if (Math.hypot(x - a[0], z - a[2]) < COMMAND.laneSourceOpen || Math.hypot(x - b[0], z - b[2]) < COMMAND.laneTargetOpen) continue;
      counted++;
      if (!taken[c]) own++;
    }
    if (counted && own / counted >= COMMAND.laneDistinct) keep(cand);
  }
  return lanes;
}

/** A cell's cost from its steepest rise per metre: 1, plus 3 a metre of
 *  rise (the engine's local step cost, nav-search.js), plus a steep
 *  ground's toll past `steepRise` (a soldier on a dune face or a rubble
 *  slope walks slowly and stands out). */
export function laneCost(rise) {
  return 1 + 3 * rise + (rise > COMMAND.steepRise ? (rise - COMMAND.steepRise) * COMMAND.steepToll : 0);
}

/** Dijkstra over the 4-connected grid from `src`: `{ dist, prev }`. */
function dijkstra(walk, cost, W, H, src) {
  const N = W * H;
  const dist = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const heapK = new Float64Array(N * 2 + 16), heapV = new Int32Array(N * 2 + 16);
  let size = 0;
  const push = (k, v) => {
    let i = size++;
    while (i > 0) { const p = (i - 1) >> 1; if (heapK[p] <= k) break; heapK[i] = heapK[p]; heapV[i] = heapV[p]; i = p; }
    heapK[i] = k; heapV[i] = v;
  };
  const pop = () => {
    const v = heapV[0], k = heapK[--size], kv = heapV[size];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= size) break;
      if (c + 1 < size && heapK[c + 1] < heapK[c]) c++;
      if (heapK[c] >= k) break;
      heapK[i] = heapK[c]; heapV[i] = heapV[c]; i = c;
    }
    heapK[i] = k; heapV[i] = kv;
    return v;
  };
  dist[src] = 0;
  push(0, src);
  while (size) {
    const d = heapK[0], c = pop();
    if (d > dist[c]) continue;
    const i = c % W, j = (c - i) / W;
    for (let k = 0; k < 4; k++) {
      const x = i + (k === 0 ? 1 : k === 1 ? -1 : 0), y = j + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const n = y * W + x;
      if (!walk[n]) continue;
      const nd = d + (cost[c] + cost[n]) * 0.5;
      if (nd < dist[n]) {
        dist[n] = nd; prev[n] = c;
        if (size >= heapK.length - 1) continue;
        push(nd, n);
      }
    }
  }
  return { dist, prev };
}

/** The share of the way back from a via point (`leg2`, via first) that runs
 *  within 3 m of the way out to it (`leg1`, via last), past 15 m from it. */
function spurShare(leg1, leg2, W, step) {
  const r = Math.max(1, Math.round(3 / step)), skip = Math.round(15 / step);
  const out = new Set();
  for (let n = 0; n < leg1.length - skip; n++) out.add(leg1[n]);
  let back = 0, counted = 0;
  for (let n = skip; n < leg2.length; n++) {
    counted++;
    const c = leg2[n], i = c % W, j = (c - i) / W;
    search: for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (out.has((j + dj) * W + (i + di))) { back++; break search; }
    }
  }
  return counted ? back / counted : 0;
}

/** A path with every revisit cut out (a cell seen again drops the loop). */
function cutLoops(cells) {
  const at = new Map();
  const out = [];
  for (const c of cells) {
    const k = at.get(c);
    if (k !== undefined) { for (let m = k + 1; m < out.length; m++) at.delete(out[m]); out.length = k + 1; continue; }
    at.set(c, out.length);
    out.push(c);
  }
  return out;
}

/** The staging waypoint: `stageShare` of the lane, at least `stageMin` m
 *  short of the objective. */
function stageIndex(lane, flagPos) {
  let idx = Math.floor(lane.points.length * COMMAND.stageShare);
  while (idx > 0 && Math.hypot(lane.points[idx][0] - flagPos[0], lane.points[idx][1] - flagPos[2]) < COMMAND.stageMin) idx--;
  return Math.max(0, Math.min(idx, lane.points.length - 1));
}

function nearestIndex(lane, p) {
  let best = 0, bd = Infinity;
  lane.points.forEach((q, i) => { const d = Math.hypot(q[0] - p[0], q[1] - p[2]); if (d < bd) { bd = d; best = i; } });
  return best;
}

registerDoctrine('commander', (ctx) => new CommanderDoctrine(ctx));

/** Walkable all the way from (x0, z0) to (x1, z1), sampled every metre. */
function lineWalkableXZ(isWalkable, x0, z0, x1, z1) {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0)));
  for (let i = 0; i <= n; i++) if (!isWalkable(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n)) return false;
  return true;
}

/** The walkable point nearest (x, z) within `reach` m (square rings, 1 m), or null. */
function walkableNear(isWalkable, x, z, reach) {
  if (!isWalkable) return null;
  for (let r = 0; r <= reach; r++) {
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      if (isWalkable(x + dx, z + dz)) return [x + dx, z + dz];
    }
  }
  return null;
}
