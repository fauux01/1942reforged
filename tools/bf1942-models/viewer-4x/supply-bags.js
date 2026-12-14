// Local mod (INVENTION, features/supply-bags): the thrown medic and ammo bags,
// as Battlefield 2's medics and support soldiers threw theirs. Not retail
// BF1942: the owner asked for them on 2026-12-14, with the medic keeping his
// MedPack in hand and the engineer his wrench; the right button throws one.
//
// A bag on the ground is a `SupplyDepot` of the thrower's side that serves
// soldiers in its reach on the depot's own 0.5 s cycle (SUP-4), with two
// local rules on top: it holds a finite pool that every man it serves draws
// from (ten men at one bag empty it ten times as fast), and it lies only
// `life` seconds. Empty or old, it goes. A man is served only when he needs
// it: a full-health man takes no heal, a man with full pouches no ammo, so
// standing on a bag costs it nothing.
//
// A soldier carries `carry` bags, all back at each spawn. A map's own depots
// restock them, one every `restock` s while he stands in their reach: the
// ammo boxes the ammo bags, the medical lockers (any depot that heals) the
// medic bags. A thrown bag restocks nothing, so bags never breed bags.
//
// Points (match-bonus.js): a medic bag's heals count as the thrower's own
// toward the HEAL ASSIST point (a full heal, at least a quarter of it his);
// an ammo bag pays RESUPPLY once for each other man of his side it rearms.
// The thrower can use his own bag and earns nothing from it.
//
// No three.js and no DOM: `tests/supply_bags_harness.mjs` runs the rules
// under node. The meshes, the throw and the bots are `supply-bags-page.js`'s.

import { SupplyDepot } from './supply.js';

export const SUPPLY_BAGS = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('bags') !== '0',
  /** Bags of each kind a soldier spawns with and can carry. */
  carry: 2,
  /** A map depot gives one bag back this often (s) while he stands at it. */
  restock: 15,
  /** At most this many of one man's bags lie at once; a new throw takes the
   *  oldest away (no carpeting a spawn with bags). */
  maxLying: 2,
  /** Seconds between two throws of one man. */
  cooldown: 1.5,
  /** How hard a bag leaves the hand (m/s), and how far up the throw aims. */
  throwSpeed: 9, throwLift: 0.25,
  medic: {
    /** Reach (m), heal per second per man (a medical locker's is 4; a
     *  soldier has 30), and the hit points the whole bag holds: two
     *  soldiers' worth. */
    radius: 2.5, rate: 6, pool: 60, life: 45,
  },
  ammo: {
    /** The rows of the maps' `AmmoboxSupplyDepot` (rate in units a second),
     *  and how many gives the bag holds: a give is one man taking anything in
     *  one cycle, a magazine or so. */
    radius: 2.5, rows: [[1, -1, 15, 0], [2, -1, 1.2, 0], [3, -1, 1.2, 0]], pool: 12, life: 45,
  },
};

/** Which bag a pack throws: the MedPack a medic bag, the wrench an ammo bag. */
export const bagKindForPack = packKind => (packKind === 'medic' ? 'medic' : packKind === 'repair' ? 'ammo' : null);

/** A bot's or a kit's bag kind, from the names of the weapons it carries. */
export function bagKindForWeapons(names) {
  const list = [...(names ?? [])].map(n => String(n ?? ''));
  if (list.some(n => /medpack|medikit/i.test(n))) return 'medic';
  if (list.some(n => /repairpack|wrench/i.test(n))) return 'ammo';
  return null;
}

/**
 * One bag on the ground. `owner` is the thrower's player id, `team` his side.
 * `hooks.onHeal(owner, targetId, healed, armor)` and
 * `hooks.onResupply(owner, targetId)` carry the points out; the second fires
 * once for each other man the bag rearms.
 */
export class SupplyBag extends SupplyDepot {
  constructor(kind, position, { owner = null, team = 0, hooks = {}, config = SUPPLY_BAGS } = {}) {
    const c = config[kind];
    const data = kind === 'medic'
      ? { radius: c.radius, team, health: [-1, c.rate, 0], workOnSoldiers: true, workOnVehicles: false }
      : { radius: c.radius, team, health: [0, 0, 0], ammoTypes: c.rows, workOnSoldiers: true, workOnVehicles: false };
    super(position, data, kind === 'medic' ? 'MedicBag' : 'AmmoBag', { gone: () => this.ended });
    this.bag = kind;
    this.owner = owner;
    this.pool = c.pool;
    this.life = c.life;
    this.age = 0;
    this.ended = false;
    this.hooks = hooks;
    this.rearmed = new Set();
  }

  /** Age the bag by `dt` world seconds; true once it is gone. */
  advance(dt) {
    if (this.ended) return true;
    this.age += dt;
    if (this.age >= this.life || !(this.pool > 0)) this.ended = true;
    return this.ended;
  }

  /** Where it lies now (the page moves it while it flies). */
  moveTo(x, y, z) { this.x = x; this.y = y; this.z = z; }

  /** While it is still in the air it serves nobody. */
  serveSoldier(target, cycle) {
    if (this.ended || this.flying || !this.eligibleForSoldier(target)) return NO;
    if (target.root) return NO;
    let gaveAmmo = false, healed = false;
    if (this.bag === 'ammo' && cycle.ammoFired && typeof target.refillAmmo === 'function') {
      if (target.refillAmmo(this.ammoTypes)) {
        gaveAmmo = true;
        this.pool -= 1;
        if (target.id != null && target.id !== this.owner && !this.rearmed.has(target.id)) {
          this.rearmed.add(target.id);
          this.hooks.onResupply?.(this.owner, target.id);
        }
      }
    }
    if (this.bag === 'medic' && target.armor && !target.armor.destroyed
        && target.armor.hitPoints < target.armor.maxHitPoints) {
      const amount = Math.min(this.healRate * cycle.elapsed, this.pool);
      const got = target.armor.heal(amount);
      if (got > 0) {
        healed = true;
        this.pool -= got;
        if (target.id != null && target.id !== this.owner) this.hooks.onHeal?.(this.owner, target.id, got, target.armor);
      }
    }
    if (!(this.pool > 0)) this.ended = true;
    return gaveAmmo || healed ? { gaveAmmo, healed } : NO;
  }
}

const NO = Object.freeze({ gaveAmmo: false, healed: false });

/**
 * Who carries how many bags, and the map depots' restock. `count(id, kind)`;
 * `spawned(id, kind)` fills him up (a kind of null carries none); `take`
 * spends one; `restockAt(id, kind, depots, at, team, dt)` runs his restock
 * clock while a map depot that gives his kind is in reach.
 */
export class BagCarry {
  constructor(config = SUPPLY_BAGS) {
    this.config = config;
    this.men = new Map();   // id -> { kind, n, clock, lastThrow }
  }
  spawned(id, kind) {
    this.men.set(id, { kind, n: kind ? this.config.carry : 0, clock: 0, lastThrow: -Infinity });
  }
  count(id, kind = null) {
    const m = this.men.get(id);
    return m && (!kind || m.kind === kind) ? m.n : 0;
  }
  kindOf(id) { return this.men.get(id)?.kind ?? null; }
  /** Spend one bag at `now` (s); false when he has none or threw too lately. */
  take(id, now) {
    const m = this.men.get(id);
    if (!m || !(m.n > 0) || now - m.lastThrow < this.config.cooldown) return false;
    m.n -= 1;
    m.lastThrow = now;
    return true;
  }
  restockAt(id, depots, at, team, dt) {
    const m = this.men.get(id);
    if (!m?.kind || m.n >= this.config.carry) { if (m) m.clock = 0; return false; }
    const target = { x: at.x, y: at.y, z: at.z, team };
    const gives = (depots ?? []).some(d => !d.bag && d.workOnSoldiers && d.inRange?.(target)
      && (m.kind === 'medic' ? d.healRate > 0 : d.ammoEnabled));
    if (!gives) { m.clock = 0; return false; }
    m.clock += dt;
    if (m.clock < this.config.restock) return false;
    m.clock = 0;
    m.n += 1;
    return true;
  }
}
