// Local mod (features/bot-ai-worker): what crosses between the referee's two
// halves each pass, when the bots' brain runs as a referee of its own (the
// worker's, `env.role === 'brain'`, against the mirror world) and the page's
// referee keeps the body (`env.role === 'body'`).
//
// Both halves hold a `BotController` per bot. The body's bots are the ones
// the page draws, fires, damages, seats and respawns; the brain's think. Three
// things keep them in step:
//
//   - **events** (body -> brain): a method the body calls on one of its bots
//     that the brain must see (a shot heard, a hit, a respawn, a mount), and
//     the two strategy calls the body makes (`botDied`, `botChangedUnit`).
//     The body's bot queues each call (`hookBodyBot`); the brain replays the
//     queue in order before it thinks (`replayEvents`). A call marked 'both'
//     runs on the body's bot too (it changes what the body reads: the
//     position, the hull, the weapons); one marked 'brain' does not (only
//     the brain keeps senses).
//   - **body fields** (body -> brain): fields the body writes and the brain
//     reads (`BODY_FIELDS`: the magazines' words, the fire timer, a grenade
//     to run from, the hands), packed after the body's pre-pass duties.
//   - **the digest** (brain -> body): fields the brain writes and the body or
//     the page reads (`DIGEST_FIELDS`: the trigger, the weapon, the target,
//     the seat requests, the stuck redeploy, the deviation), laid on the
//     body's bots after the pass.
//
// The lists come from the check of the split (`sim/ai-split-check.mjs`): the
// two halves in one process, every message through `structuredClone`,
// byte-identical with the one-referee split order; each field and event
// here closed a place where the two parted.

import { createBotReferee } from './bot-referee.js';
import { BotController } from './bot.js';
import { packCollider, unpackCollider, packColliderTick, applyColliderTick } from './ai-transfer.js';
import { MirrorWorld, MirrorUnits, packWorld, packMount, packGuns, groupRefs, packCandidate, applyCandidate,
         packCandidateNodes, applyCandidateNodes, packUnits } from './ai-mirror.js';
import { installHullNavs, hullNavOf } from './hull-navs.js';

/** Bot methods the body calls whose effect the brain needs: 'brain' (the
 *  brain only) or 'both' (the body's bot runs it too). */
export const BOT_EVENTS = {
  onShotFired: 'brain',
  onIncomingFire: 'brain',
  recordHit: 'brain',
  onShot: 'brain',
  recordNearbyShot: 'brain',
  hearSound: 'brain',
  onRespawn: 'both',
  setPosition: 'both',
  mount: 'both',
  dismount: 'both',
  setWeaponData: 'both',
  redeployed: 'both',
  died: 'both',
  deviationShot: 'both',
};

/** The strategy's calls the body makes (bot-referee.js: a death, a seat). */
export const STRATEGY_EVENTS = ['botDied', 'botChangedUnit'];

/** Body -> brain, per pass, after the body's pre-pass duties. A path's `*`
 *  is every element of an array. A field the brain writes too is in the
 *  digest as well: each half writes it only between the other's turns, so
 *  it goes both ways. */
export const BODY_FIELDS = [
  // The magazines and the fire timer (bot-referee.js `magazineTick`, `fireRound`).
  'weapons.*.rounds', 'weapons.*.ammo', 'magazineEmpty', 'magazineEndsPlan', '_fireCooldown',
  // A life's numbers (`respawnTick`).
  'lives', 'inputIndex',
  // Both halves: what his hands hold (`handsReady`), a grenade to run from
  // (`warnOfGrenade`), a landing craft's way off (`leaveVehicle`), the seat
  // requests the body clears as it acts on them (`vehicleTick`).
  'heldWeapon', '_bagRequest', '_grenadeFlee', '_disembark', 'enterRequest', 'exitRequest', 'switchRequest',
];

/** Brain -> body, per pass. `name:a,b` sends only those keys of an object. A
 *  class instance on the body keeps its class (its fields are laid on it). */
export const DIGEST_FIELDS = [
  // Where he is and how he stands (the tick syncs them from the world).
  'position', 'yaw', 'pitch', 'stance',
  // The fire: the trigger, the weapon, the cone, the target.
  'isFiring', 'aimDownSights', 'weaponIndex', 'aimDeviation', 'deviation', 'firingTarget', 'targetPosition', 'firingTargetTime',
  // The seats asked for, the stuck redeploy, whether he thought this pass.
  'enterRequest', 'exitRequest', 'switchRequest', '_needsRespawn', '_thought',
  // The order, as the body reads it (a tactical grenade's warning), and the
  // soldier brain's binoculars, which the page draws (bot-visuals.js).
  'waypoints:tactical,kind,assault', '_brain:glass',
  // Both halves.
  'heldWeapon', '_grenadeFlee', '_disembark',
];

// ---- paths ---------------------------------------------------------------------

function getPath(o, path) {
  const keys = path.split('.');
  const walk = (v, i) => {
    if (i === keys.length) return v;
    if (v == null) return undefined;
    if (keys[i] === '*') return Array.isArray(v) ? v.map(x => walk(x, i + 1)) : undefined;
    return walk(v[keys[i]], i + 1);
  };
  return walk(o, 0);
}

function setPath(o, path, value) {
  const keys = path.split('.');
  const walk = (v, i, val) => {
    const k = keys[i];
    if (v == null) return;
    if (i === keys.length - 1) { v[k] = val; return; }
    if (keys[i + 1] === '*') {
      const arr = v[k];
      if (!Array.isArray(arr) || !Array.isArray(val)) return;
      if (i + 1 === keys.length - 1) { for (let j = 0; j < val.length && j < arr.length; j++) arr[j] = val[j]; return; }
      for (let j = 0; j < val.length && j < arr.length; j++) walk(arr[j], i + 2, val[j]);
      return;
    }
    walk(v[k], i + 1, val);
  };
  walk(o, 0, value);
}

const parseField = f => {
  const i = f.indexOf(':');
  return i < 0 ? { path: f, keys: null } : { path: f.slice(0, i), keys: f.slice(i + 1).split(',') };
};
const parsed = new Map();
const fieldOf = f => { let p = parsed.get(f); if (!p) parsed.set(f, p = parseField(f)); return p; };

/** Each bot's `fields`, in the bots' order: `[[playerId, v0, v1, ...], ...]`. */
export function packFields(bots, fields) {
  return bots.map(b => [b.playerId, ...fields.map(f => {
    const { path, keys } = fieldOf(f);
    const v = getPath(b, path);
    if (!keys || v == null) return v ?? null;
    const o = {};
    for (const k of keys) if (v[k] !== undefined) o[k] = v[k];
    return o;
  })]);
}

/** The brain's digest of its bots: `DIGEST_FIELDS`, then the held
 *  weapon's AI entry (`weaponAi`) as its slot in the bot's weapons, or a
 *  copy where it is in none (a dead man's last seat's gun: he stops thinking
 *  with it in hand, and his kit is back on him). */
export function packDigest(bots) {
  return packFields(bots, DIGEST_FIELDS).map((row, i) => {
    const b = bots[i];
    const at = b.weapons?.indexOf(b.weaponAi) ?? -1;
    row.push(at >= 0 ? at : (b.weaponAi ? { ...b.weaponAi } : null));
    return row;
  });
}

/** `packDigest` laid on the body's bots: the held entry is the body's own
 *  (the magazines' words are written on it). */
export function applyDigest(byId, rows) {
  applyFields(byId, rows.map(r => r.slice(0, -1)), DIGEST_FIELDS);
  for (const r of rows) {
    const b = byId.get(r[0]);
    if (!b) continue;
    const w = r[r.length - 1];
    b.weaponAi = typeof w === 'number' ? b.weapons?.[w] ?? null : w;
  }
}

const isPlain = v => { const p = Object.getPrototypeOf(v); return p === Object.prototype || p === null; };

/** `packFields` laid on bots by id. */
export function applyFields(byId, rows, fields) {
  for (const [id, ...values] of rows) {
    const b = byId.get(id);
    if (!b) continue;
    fields.forEach((f, i) => {
      const { path } = fieldOf(f);
      const value = values[i];
      // A field the sender never had stays missing here.
      if (value === null && !path.includes('.') && b[path] === undefined) return;
      const cur = path.includes('.') ? undefined : b[path];
      // An array keeps its identity (the body holds `position` by reference).
      if (Array.isArray(cur) && Array.isArray(value) && cur.length === value.length && !Array.isArray(value[0])) {
        for (let j = 0; j < value.length; j++) cur[j] = value[j];
        return;
      }
      // A class instance keeps its class: the copy's fields laid on it.
      if (cur && value && typeof cur === 'object' && typeof value === 'object' && !Array.isArray(cur) && !isPlain(cur)) {
        for (const k of Object.keys(cur)) if (!(k in value) && typeof cur[k] !== 'function') delete cur[k];
        Object.assign(cur, value);
        return;
      }
      setPath(b, path, value);
    });
  }
}

// ---- events --------------------------------------------------------------------

/** A body bot's event calls go to `queue` (and run on it, for 'both'). */
export function hookBodyBot(bot, queue) {
  for (const [name, kind] of Object.entries(BOT_EVENTS)) {
    const own = bot[name];
    if (typeof own !== 'function') continue;
    bot[name] = function (...args) {
      // A mount's record is the page's: the brain's is its mirror's, by bot.
      // Incoming fire is weighed by the shooter's health as it lands
      // (bot-perception.js `fireObjectStrength`), taken here.
      if (name === 'onIncomingFire' && args[5] === undefined) args = shooterHealthAt(bot, args);
      // ...and so is a shot heard near him (`nearShot`).
      if (name === 'onShotFired' && args[5] === undefined) args = [...args.slice(0, 5), ...Array(Math.max(0, 5 - args.length)).fill(null), healthOf(bot, args[0])];
      queue.push([bot.playerId, name, name === 'mount' ? [args[1] ?? null] : args]);
      return kind === 'both' ? own.apply(this, args) : undefined;
    };
  }
}

function healthOf(bot, id) {
  const armor = id != null ? bot.world?.armorOf?.(id) : null;
  return armor?.maxHitPoints > 0 ? Math.max(0, armor.hitPoints / armor.maxHitPoints) : 1;
}

function shooterHealthAt(bot, args) {
  const [attackerId, pos, now, hit = false, strength = 1] = args;
  return [attackerId, pos, now, hit, strength, healthOf(bot, attackerId)];
}

/** A stand-in strategy for the body's referee: its calls go to `queue`. */
export function strategyEvents(queue) {
  const s = {};
  for (const name of STRATEGY_EVENTS) s[name] = (...args) => { queue.push([null, name, args]); };
  return s;
}

/** The queue, replayed on the brain's bots and strategy in order. */
export function replayEvents(events, { byId, strategy = null, mountOf = null, deferred = null }) {
  // Local mod: a bot whose mount is not in the mirror yet (he spawned straight
  // into a seat, as Telemark's C-47 spawns its men, so the mount went ahead of
  // the pass's mounts) waits, with every later event of his, in `deferred`
  // for the pass to replay after the mounts. Mounted on null, the brain threw
  // and answered no pass again: every bot on the map stood still.
  const held = deferred ? new Set() : null;
  for (const ev of events) {
    const [id, name, args] = ev;
    if (id === null) { strategy?.[name]?.(...args); continue; }
    const bot = byId.get(id);
    if (!bot) continue;
    if (held?.has(id)) { deferred.push(ev); continue; }
    if (name === 'mount') {
      const m = mountOf?.(id) ?? null;
      if (!m && held) { held.add(id); deferred.push(ev); continue; }
      if (m) bot.mount(m, args[0] ?? undefined);
    } else bot[name](...args);
  }
}

// ---- the body's link (the page) ------------------------------------------------

/**
 * The page's half of the link: it holds the body's referee's event queue
 * (pass `link.strategy` as the body referee's `env.brainStrategy`), hooks the
 * body's bots once they are spawned (`attach`), packs what the brain needs
 * (`init` once a level, `pack` every pass, after `bodyBefore`) and lays the
 * brain's reply on the body (`apply`, before `bodyAfter`).
 *
 * `world()` and `units()` are the page's; `doctrine` the body referee's. The
 * events queued after a pass (the fire, a death, the world's step) are sent
 * ahead of the next world (`flushEarly` at the tick's end: the brain
 * replays them on the mirror as it stood), the rest after it.
 */
export function createBodyLink({ world, units = () => null, doctrine = null, calls = null }) {
  const queue = [];
  const early = [];
  const serials = new WeakMap();
  let nextSerial = 1;
  let candReal = null, candSent = new WeakMap();
  const link = {
    strategy: strategyEvents(queue),
    referee: null,
    byId: new Map(),
    /** After the body's `spawn`: hook its bots; the brain's first message. */
    attach(referee) {
      link.referee = referee;
      link.byId.clear();
      for (const b of referee.bots) { link.byId.set(b.playerId, b); hookBodyBot(b, queue); }
      candReal = null;
      return link.init();
    },
    /** The level and the roster, once. */
    init() {
      const w = world();
      return {
        // The brain's calls the page answers (`CALLS`): a hook it lacks is
        // one the brain's referee lacks too, as the page's own would.
        type: 'init', doctrine, calls: calls ?? CALLS, extras: w.extras ?? null, collider: packCollider(w.collider), world: packWorld(w),
        roster: link.referee.bots.map(b => ({
          playerId: b.playerId, name: b.name, botSkill: b.botSkill, kit: b.kit ?? null, kitPrimary: b.kitPrimary ?? null,
          weapons: b.weapons, weaponData: b.weaponData, viewDistance: b.viewDistance, position: b.position,
          controlInfo: b.controlInfo ?? null, lives: b.lives ?? 0, inputIndex: b.inputIndex ?? null,
        })),
      };
    },
    /** The tick's end: what is queued so far goes ahead of the next world. */
    flushEarly() { early.push(...queue.splice(0)); },
    /** ...or handed over at once (a brain in the same thread). */
    takeEarly() { early.push(...queue.splice(0)); return early.splice(0); },
    /** A pass's message, after the body's `bodyBefore`. */
    pack(dt) {
      const w = world();
      const u = units();
      const bots = link.referee.bots;
      const mounts = [];
      for (const bot of bots) {
        const m = bot.vehicle;
        if (!m) continue;
        let serial = serials.get(m);
        const fresh = !serial;
        if (fresh) serials.set(m, serial = nextSerial++);
        // A hull's nav map goes as the call that made it (hull-navs.js); its
        // fixed part with its first pass only.
        mounts.push([bot.playerId, serial, packMount(m, m.nav?.recipe ?? null, w, { fixed: fresh })]);
      }
      const cands = u?.candidates?.() ?? null;
      let candidates = null;
      if (cands !== candReal) {
        candReal = cands;
        const memo = new Map();
        candidates = cands ? cands.map(c => packCandidate(c, undefined, w, memo)) : [];
        candSent = new WeakMap();
        packCandidateNodes(cands, candSent);
      }
      return {
        type: 'tick', dt, early: early.splice(0),
        world: packWorld(w), collider: packColliderTick(w.collider),
        mounts, guns: packGuns(w.guns, groupRefs(bots)), candidates,
        candNodes: candidates ? null : packCandidateNodes(cands, candSent),
        units: packUnits(u, w), events: queue.splice(0), fields: packFields(bots, BODY_FIELDS),
      };
    },
    /** The brain's reply: the words, the digest, what it set on a hull. */
    apply(reply) {
      const w = world();
      for (const [id, { input, look }] of reply.inputs ?? []) w.setInput(id, input, look);
      applyDigest(link.byId, reply.digest ?? []);
      for (const [kind, id, value] of reply.hull ?? []) {
        const v = link.byId.get(id)?.vehicle;
        if (kind === 'aiPhysics' && v?.drive) v.drive.aiPhysics = value;
      }
    },
  };
  return link;
}

// ---- the brain (the worker) ----------------------------------------------------

/** The brain's calls the page answers (its shouts, spotting, radio, the
 *  strategy's change): collected as `[name, ...args]` and sent with the reply
 *  when no hook is given for them. */
export const CALLS = ['onStrategyChange', 'onBotSpot', 'onBotMode', 'onGrenadeWarned', 'botRadio'];

/**
 * The worker's half: the mirror world, its own nav maps (the infantry's in
 * `adopt`, the hulls' as they are named), a `BotController` per bot of the
 * page's roster and the brain's referee over them. `hooks` are the brain
 * referee's env hooks (`tickBot`; the `CALLS`, else collected); `random` the
 * bots' stream; `onBotMade(bot)` sees each controller as it is made.
 */
export function createBrain({ hooks = {}, random = undefined, onBotMade = null } = {}) {
  const calls = [];
  const hullEvents = [];
  const brain = { mirror: null, units: null, navs: null, referee: null, bots: [], byId: new Map(), candidates: [] };
  const navOf = key => (key === 'vehicle' ? brain.navs.vehicleNav() : hullNavOf(brain.navs, key));
  const mountOf = id => brain.mirror.mountOf(id);

  brain.init = (msg) => {
    const t0 = performance.now();
    const mirror = brain.mirror = new MirrorWorld({ extras: msg.extras, collider: unpackCollider(msg.collider) });
    mirror.apply(msg.world);
    brain.navs = installHullNavs({}, () => mirror);
    brain.units = new MirrorUnits({ navOf });
    brain.bots = [];
    brain.byId.clear();
    brain.candidates = [];
    for (const r of msg.roster) {
      const bot = new BotController({ playerId: r.playerId, world: mirror, botSkill: r.botSkill, name: r.name,
                                      spawnPos: r.position, controlInfo: r.controlInfo, viewDistance: r.viewDistance,
                                      ...(random ? { random } : {}) });
      bot.weapons = r.weapons;
      bot.weaponAi = bot.weapons[0];
      bot.weaponData = r.weaponData;
      bot.kit = r.kit; bot.kitPrimary = r.kitPrimary;
      bot.lives = r.lives; bot.inputIndex = r.inputIndex;
      onBotMade?.(bot);
      brain.bots.push(bot);
      brain.byId.set(bot.playerId, bot);
    }
    // Where the page's camera is and the pass's time budget (`viewer`,
    // `budget` on each tick): the distance rates and the budget, as the
    // page's own pass has them. A headless run sends neither.
    const env = { world: () => mirror, units: brain.units, role: 'brain', order: 'split', doctrine: msg.doctrine ?? null,
                  viewerPosition: () => brain.viewer ?? null, get aiBudgetMs() { return brain.budget; }, ...hooks };
    const answered = new Set(msg.calls ?? CALLS);
    for (const name of CALLS) {
      if (name in hooks) continue;
      env[name] = answered.has(name) ? (...args) => calls.push([name, ...args.map(a => a?.playerId ?? a)]) : undefined;
    }
    brain.referee = createBotReferee(env);
    const navMs = brain.referee.adopt(brain.bots);
    // A bot's spotting and pose shouts are the page's (bot-referee.js `spawn`).
    for (const bot of brain.bots) {
      bot.onSpot = env.onBotSpot ? () => env.onBotSpot(bot) : null;
      bot.onBrainMode = env.onBotMode ? mode => env.onBotMode(bot, mode) : null;
    }
    return { type: 'ready', ms: performance.now() - t0, navMs, bots: brain.bots.length };
  };

  /** The hulls' nav maps, built now rather than on a hull's first use (a
   *  pass that builds one runs half a second): the land vehicles', the
   *  boats' and landing craft's and every search type the level lists. */
  brain.warm = () => {
    const t0 = performance.now();
    const navs = brain.navs;
    const types = brain.mirror.collider?.searchMaps?.index?.searchTypes;
    if (Array.isArray(types)) types.forEach((_, i) => navs.typeNav(i));
    navs.vehicleNav();
    navs.waterNav('Boat');
    navs.waterNav('LandingCraft');
    return { type: 'warm', ms: performance.now() - t0 };
  };

  /** Events, replayed on the brain's bots and strategy in order. */
  brain.replay = (events, deferred = null) => {
    if (events?.length) replayEvents(events, { byId: brain.byId, strategy: brain.referee.strategy, mountOf, deferred });
  };

  /** One pass: the events that went ahead, the world, the hulls, the rounds,
   *  the candidates and seats, the later events and the body's fields; then
   *  the thinking; the reply. */
  brain.pass = (msg) => {
    const mirror = brain.mirror;
    brain.viewer = msg.viewer ?? null;
    brain.budget = msg.budget;
    const waiting = [];
    brain.replay(msg.early, waiting);
    mirror.apply(msg.world);
    applyColliderTick(mirror.collider, msg.collider);
    mirror.applyMounts(msg.mounts, { navOf, events: hullEvents });
    // The mounts that went ahead of their seats, now the seats are here.
    brain.replay(waiting);
    mirror.applyGuns(msg.guns);
    if (msg.candidates) brain.candidates = msg.candidates.map(p => applyCandidate(mirror, p));
    applyCandidateNodes(brain.candidates, msg.candNodes);
    brain.units.apply(msg.units, brain.candidates);
    brain.replay(msg.events);
    applyFields(brain.byId, msg.fields, BODY_FIELDS);
    for (const bot of brain.bots) {
      bot.vehicleCandidates = brain.candidates;
      // A hull's record is the mirror's, kept by its serial.
      if (bot.vehicle) bot.vehicle = mirror.mountOf(bot.playerId) ?? bot.vehicle;
    }
    brain.referee.brainPass(msg.dt);
    return { type: 'words', inputs: mirror.takeInputs(), digest: packDigest(brain.bots), hull: hullEvents.splice(0),
             calls: calls.splice(0) };
  };

  return brain;
}

