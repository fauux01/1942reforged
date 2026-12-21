// The bots' referee: everything around the bot AI that a server would do and
// the AI does not (features/bf1942-ai-spec, the PAGE layer). One copy, used
// by the page (`map.html`) and by the headless match runner (`sim/match.mjs`).
//
//   spawn       the navigation map, the bots, the strategic AI, the covers,
//               a body and an Armor per bot
//   tick        per frame (page) or per 30 Hz tick (runner): the strategic
//               pass, the enemy tables, the seat requests, each bot's respawn
//               timer, order, tick and no-progress redeploy, then the rounds
//   fireTick    rate of fire, magazine and reload, the deviation cone, the
//               hit test against the soldier capsules (or the round handed
//               to the caller to fly, `env.launchRound`), heals, damage
//   damage      HP, incoming fire, death, the order freed, the respawn timer
//   capture     the control point's own law (`ControlPoint::handleFrameUpdate`
//               0x08283b00), per flag over every living player on it
//   seating     enter, leave and the seat swap, through the units layer the
//               caller hands in (the page's vehicle instances, the runner's
//               kinematic hulls)
//   tables      `SAI::updateStrengths`' input: every occupied unit
//
// What differs between the two callers is handed in as `env` (below): the
// vehicles the bots can see and take (`env.units`), where a body stands up
// after a hull, an Armor for a fresh body, what a round does, and hooks for
// what each caller does with an event (the page plays a sound or hoists a
// flag; the runner writes a trace line). The referee itself never touches a
// scene, a sound or a DOM node.
//
// PARITY DEPARTURE (BOT_AI_IMPLEMENTATION_PLAN §5): a bot's round is resolved
// here, not flown: the bot's live facing, the engine's deviation cone (the
// same polar law `gunfire.js` rolls: theta = spread * sqrt(u), azimuth free)
// and the engine's direct-hit damage, against a stand-in soldier body -- a
// vertical capsule at the world's object origin, `setCharacterHeight -1.00`
// above the feet (INVENTION). The viewer's collider carries no soldier body.
// The exception is a round the caller can fly: the page launches a rocket
// launcher's round through `gunfire.js` (`env.launchRound`, bot-rounds.js),
// and it meets, explodes and splashes as the human's does.

import { repairRound } from './hull-repair.js';
import { KILL_CREDIT } from './vehicle-damage.js';
import { noteBoarders } from './air-tasking.js';
import { roleOf } from './soldier-brain.js';
import { buildNavMap, isWalkable, navHeight } from './nav-grid.js';
import { buildFloorGraph } from './nav-floors.js';
import { buildCaveRoutes } from './nav-caves.js';
import { spawnBots } from './bot.js';
import { botSpawnSide, flagSide, spawnOffered } from './spawn-flags.js';
import { wantsSeat, SPAWN_STANDS } from './spawn-seat.js';
import { EnemyStrengthTables } from './bot-strength.js';
import { disembarkPath, DISEMBARK, LANDING_CRAFT_RE } from './doctrine-landing.js';
import { deckOrder } from './craft-davits.js';
import { fallDamageFor, thrownLanding } from './fall-damage.js';
import { playerPosition } from './bot-sense.js';
import { clearInfantryShot } from './bot-plans.js';
import { SAI, StrategicLayer, StrategicAI, StrategicCommand } from './strategic.js';
import { openNavByGeometry } from './nav-open.js';
import { roundHit, hardcoreHitDamage } from './soldier-death.js';
import { meetSoldier } from './skeleton-hit.js';
import { barrelRays } from './bot-barrels.js';
import { botDeviate, botInputIndex, declaredBarrels, deviationIndex, footInputIndex } from './bot-deviation.js';
import { FireState } from './fire-state.js';
import { firePeriod } from './gun-cycle.js';
import { FRIENDLY_FIRE_SHIPPED, friendlyDamage, roundPasses } from './friendly-fire.js';

/** Seconds a downed bot stays out before its side puts it back on a flag. */
export const BOT_RESPAWN_DELAY = 8;
/** Local mod: seconds after the player joins a match that each bot spawns in. */
export const BOT_START_STAGGER = [1, 4];
/**
 * Rounds/second for a hand weapon whose fire data never arrived. Once the
 * extraction lists every weapon a kit carries (`extract_models.py`
 * `kit_weapon_templates`) the items with no `extras.weapon` are the thrown,
 * placed and swung ones, and the grenades' `roundOfFire` is 1.0 (FH's smoke
 * grenades and Eihandgranate; the bolt rifles 0.77-1.0). The old stand-in,
 * 8 rounds a second and an unlimited magazine, fired a smoke grenade like an
 * SMG (ledger AI-155).
 */
export const BOT_FALLBACK_ROF = 1.0;
/** Seconds a held weapon may have no fire data before it is read as "none":
 *  the glb is fetched once a bot spawns (map.html `loadBotWeapons`), and a bot
 *  that fires meanwhile fires blind. Nothing leaves the weapon in the window. */
export const BOT_WEAPON_DATA_WAIT = 3;
/**
 * Local mod: a bot's hands. A change of the item in them (a plan's weapon,
 * the medic's pack, a grenade) takes `seconds` before its trigger is taken,
 * as the human's raise and its deploy clip do, and on the page not before
 * his drawn body holds the item (`env.handsHold`). The engine's own raise
 * gate is 4 ticks (hand-fire.js `RAISE_TICKS`) and its bots change in a
 * tick: a medic fired his MG with the pack in his hands, and a man threw a
 * grenade out of the rifle he held (the owner's play test).
 */
export const BOT_HANDS = { seconds: 0.6 };
/** Local mod (features/bot-imperfections): when a bot reloads before his magazine is empty
 *  (`reloadsEarly`): `quiet` s since his last shot with nobody in sight, or `lastRounds` left
 *  with his man past `far` m. */
export const RELOAD_LULL = { quiet: 2.5, lastRounds: 3, far: 60 };
/** A soldier body's stand-in radius and origin height (INVENTION). The height
 *  is physics.js `CHARACTER_HEIGHT`. */
export const BOT_BODY_RADIUS = 0.6;
export const BOT_BODY_HEIGHT = 1.0;
/** How far from the body centre any capsule of a drawn body can reach, in
 *  any pose (a prone man's boots 1.2 m out, a raised rifle 1 m up) plus the
 *  fattest capsule: the broadphase sphere a round must pass through before
 *  the body's capsules are built for it (`resolveShot`). */
export const BOT_BODY_REACH = 2.5;
/** The material a round is priced against when it meets the stand-in body,
 *  which has no capsules: the torso's (`Bip01_Spine2`, 41), the largest of the
 *  eight and the one most rounds meet (INVENTION: the engine always has the
 *  capsules, ledger DIE-10). Not the soldier object's own material 40, which is
 *  the head capsule's: pricing every stand-in hit as a head shot made a Colt
 *  round 17.5 where the torso's is 10 (DMG-3). */
export const BOT_BODY_MATERIAL = 41;
/** A bot's rounds stop after this far, matching the hand weapon's own range. */
export const BOT_FIRE_RANGE = 600;
/** The MedPack's heal per trigger tick (bot-behaviours.js `MEDIC`): the
 *  soldier template's +0x2e0 default 0.1 per `useRepairPack` at 30 Hz. */
export const BOT_HEAL_PER_ROUND = 0.3;
/** Local mod (hull-repair.js): the wrench's round on a hull and its reach,
 *  vanilla's `repairFactor` 0.15 and `repairDistance` 2.0 (`kit-loadout.js`
 *  `REPAIR_PACK`), the player's own. */
export const BOT_REPAIR_PER_ROUND = 0.15;
export const BOT_REPAIR_REACH = 2.0;
/** The soldier's `setBattleStrength` table (`Objects/Soldiers/Common/AI/Objects.con`). */
export const BOT_SOLDIER_TABLE = { Infantry: 4.0, LightArmour: 2.0, HeavyArmour: 1.0, NavalArmour: 0.0, Submarine: 0.0, Air: 1.0 };
/** How far to the side of a hull a bot's body stands up (`botLeaveVehicle`). */
export const BOT_EXIT_OFFSET = 3.5;


// --- the capture law ---------------------------------------------------------

// The law itself lives in control-point-law.js (pure, shared with the
// capture-ring estimate); re-exported here for the referee's callers.
export { CAPTURE_FALLBACK_SECONDS, captureRadius, captureDuration, controlPointSettings,
  controlPointStep, nearestEnemyFlag } from './control-point-law.js';
import { captureRadius, controlPointStep } from './control-point-law.js';
import { BAIL_OUT_HEIGHT, BAIL_OUT_HULL_GRACE } from './bail-out.js';
import { packCanUse, packClock, packSpend, packStep, packWords } from './pack-budget.js';
import { DEFAULT_SPAWN_DELAY, DEFAULT_SPAWN_TIME, timeToSpawn } from './spawn-timer.js';
import { traitsOf, HUMAN_STATS } from './bot-traits.js';

/**
 * The cover objects the TakeCover behaviour chooses among: every collider
 * owner whose template carries `aiTemplatePlugIn.coverValue` (`extras.ai.
 * coverValues`), with its footprint from its baked triangles.
 */
export function buildBotCovers(world) {
  const values = world?.extras?.ai?.coverValues;
  const statics = world?.collider?.statics;
  if (!values || !statics?.tris || !statics.ownerNodes) return [];
  const byOwner = new Map();
  const tris = statics.tris, owners = statics.owners;
  for (let t = 0; t < statics.count; t++) {
    const owner = owners[t];
    if (owner < 0) continue;
    let e = byOwner.get(owner);
    if (e === undefined) {
      const name = (statics.ownerNodes[owner]?.name ?? '').toLowerCase();
      const value = values[name] ?? values[name.replace(/_\d+$/, '')] ?? null;
      if (value == null) { byOwner.set(owner, null); continue; }
      e = { id: owner, value, minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity };
      byOwner.set(owner, e);
    }
    if (!e) continue;
    const o = t * 9;
    for (let k = 0; k < 3; k++) {
      const x = tris[o + k * 3], y = tris[o + k * 3 + 1], z = tris[o + k * 3 + 2];
      if (x < e.minX) e.minX = x; if (x > e.maxX) e.maxX = x;
      if (y < e.minY) e.minY = y; if (y > e.maxY) e.maxY = y;
      if (z < e.minZ) e.minZ = z; if (z > e.maxZ) e.maxZ = z;
    }
  }
  const out = [];
  for (const e of byOwner.values()) {
    if (!e) continue;
    const width = Math.max(e.maxX - e.minX, e.maxZ - e.minZ);
    out.push({
      id: e.id, value: e.value,
      pos: [(e.minX + e.maxX) / 2, e.minY, (e.minZ + e.maxZ) / 2],
      width, height: e.maxY - e.minY, radius: width / 2,
    });
  }
  return out;
}

/**
 * Whether the ray from `origin` along the unit `(dx, dy, dz)` passes within
 * `r` of `center` somewhere in `[-r, maxT + r]` along it: a conservative
 * superset of every capsule hit on a body whose capsules lie within `r` of
 * that centre, including a shooter standing inside the sphere.
 */
export function withinReach(origin, dx, dy, dz, maxT, center, r) {
  const cx = center[0] - origin[0], cy = center[1] - origin[1], cz = center[2] - origin[2];
  const t = cx * dx + cy * dy + cz * dz;
  if (t < -r || t > maxT + r) return false;
  return cx * cx + cy * cy + cz * cz - t * t <= r * r;
}

/** Terrain-blocked line of sight (the same stand-in as bot.js `checkLOS`). */
/**
 * How far a round gets along `dir` before the ground stops it, or null while
 * it is clear for the whole `range`.
 *
 * The same march as `lineOfSight`, without its half-metre of slack: that
 * slack is there so a bot may see over a lip, and a round does not. A round
 * is an object that bursts where it meets the world (ledger IMP-2), so its
 * passing crack (`passing-rounds.js`, SND-37) stops at the hill rather than
 * carrying on through it to the end of its life. Damage never needed this —
 * `resolveShot` already refuses a body it has no line to — so this only
 * shortens the sound.
 *
 * Sampled, not solved: 0.8 m steps to a cap of 32, so the answer is coarse to
 * `range / 32` (about 3 m at a bot's longest shot) and a ridge thinner than a
 * step can be missed. That is deliberate. It runs for every round a bot fires
 * and the crack is only audible within about 10 m of the line, so a few
 * metres of overshoot is inaudible where 300 m through a mountain is not
 * (`features/bot-fight-performance`). `lineOfSight` caps at 10 for the same
 * reason.
 */
export function groundReach(collider, origin, dir, range) {
  if (!collider?.surfaceHeight || !(range > 0)) return null;
  const steps = Math.min(32, Math.max(1, Math.ceil(range / 0.8)));
  for (let i = 1; i <= steps; i++) {
    const t = (i / steps) * range;
    const surface = collider.surfaceHeight(origin[0] + dir[0] * t, origin[2] + dir[2] * t);
    if (!Number.isFinite(surface)) continue;
    if (surface > origin[1] + dir[1] * t) return t;
  }
  return null;
}

/** Local mod: how short of the body a wall still blocks a round (m): the
 *  meeting point is on the capsule's skin, which a ray can graze. */
export const LOS_SKIN = 0.2;

export function lineOfSight(collider, from, to) {
  // Local mod: the world's own ray, walls and floors and hulls, when the
  // collider has one. The engine's projectile flies through the world and
  // stops at the first face; the stand-in below sampled the surface height
  // at most ten points along the line, so on a 100 m shot a wall half a
  // metre thick sat between two samples most of the time and the round went
  // through it (the owner's play test, seen from the new death cam).
  if (collider?.cast) {
    const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
    const distance = Math.hypot(dx, dy, dz);
    if (!(distance > LOS_SKIN)) return true;
    const reach = distance - LOS_SKIN;
    const hit = collider.cast(from[0], from[1], from[2], dx / distance, dy / distance, dz / distance, reach, -1, 0, 0, true);
    return !(hit && hit.t < reach);
  }
  if (!collider?.surfaceHeight) return true;
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const distance = Math.hypot(dx, dy, dz);
  const steps = Math.min(10, Math.max(1, Math.ceil(distance / 0.8)));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const surface = collider.surfaceHeight(from[0] + dx * t, from[2] + dz * t);
    if (!Number.isFinite(surface)) continue;
    if (surface > from[1] + dy * t + 0.5) return false;
  }
  return true;
}

/**
 * Build the referee.
 *
 * `env`:
 *  - `world()`: the World the bots live in;
 *  - `units`: the vehicles the bots can see and take -- `candidates()`,
 *    `enter(bot, cand)` (seat him; returns the controller's mount record or
 *    null), `leave(bot)` (give the seat back; returns the `{x, y, z}` his body
 *    stands up beside), `switchSeat(bot, cand)` (returns the new mount record
 *    or null), `destroyed(bot)`, `attackerOf(bot)`, `seatOf(playerId)` (`{
 *    vehicleId, seatId }` or null), `unitInfo(playerId)`, `vehicleNav()`,
 *    `invalidate()`, `tick()`; absent: no vehicles;
 *  - `groundAt(x, z, fromY)`: the floor a body stands up on;
 *  - `armorFor(bot, flag)`: a fresh Armor for a (re)spawned body;
 *  - `roundDamage(stats, material, distance)`: one round's direct-hit HP from a
 *    weapon's fire data, on the capsule material it met, at the distance it
 *    flew (the falloff);
 *  - `debug`: log hits, heals and seats to the console (the page's `?botDebug`);
 *  - `friendlyFire`: the server's friendly-fire percentages
 *    (`friendly-fire.js`); absent, the shipped `ServerSettings.con`'s;
 *  - hooks, all optional: `beforeBots()`, `tickBot(bot, dt, now)` (replaces
 *    `bot.tick`), `afterBotTick(bot, dt)`, `onRedeploy(bot, flag)`,
 *    `onRespawned(bot, flag)`, `onShot(bot, at)` (once per round, a flown
 *    one included), `onReload(bot, weapon)` (a magazine change has begun),
 *    `onEject(bot, weapon)` (the clip of an `ejectClipTime` weapon has left it),
 *    `launchRound(bot, stats)` (true: the caller put this
 *    round in flight and bills its landing, so it is not resolved here; the
 *    page's rocket launchers, the runner has none), `onHit(bot, hit)`,
 *    `damageTarget(hit, bot, at)` (true: the caller billed a non-bot target),
 *    `damageHull(bot, damage, opts)` (true: a mounted bot's hull took it),
 *    `defaultAttackerPos()`, `onWound(bot, lost, attackerPos, opts, armor)`
 *    (local mod: every projectile or blast wound, before a death; gore.js),
 *    `onHurt(bot, lost)`, `onDeath(bot, attackerId,
 *    opts)` (`opts.seated`: he died in his seat), `seatedBodyAt(playerId)`
 *    (a seated player's stand-in body, see `referee.bodyAt`),
 *    `capsulesOf(playerId)` (the drawn body's hit capsules, `rig-capsules.js`,
 *    or null where nobody draws him), `onHealed(playerId, armor, before)`, `mountedFire(bot, dt)`,
 *    `captureEnabled()`, `onCapture(bot, flag, prevTeam)`, `onMounted(bot,
 *    cand, mount)`, `onDismounted(bot, mount, opts)`, `onSeatSwitched(bot,
 *    cand)`, `onStrategyChange(side, from, to)`, `onBotCreated(bot)`.
 */
/** Local mod: how long a kill counts toward the killer's threat, s. */
export const KILL_THREAT_WINDOW = 90;
/** Per victim, the last hit another player gave him: `{ id, at, weapon,
 *  splash }` (`damageLanded`, KILL_CREDIT). */
const lastHitOn = new Map();
/** Local mod: the men a tactical grenade warns (`warnOfGrenade`). */
/** Local mod: the tactical doctrines' spawn choice (`frontSpawnFlag`). */
export const FRONT_SPAWN = { vehicles: 0.25, front: 0.6 };
export const GRENADE_FEAR = { radius: 9, chance: 0.85, seconds: 2.5, fuseMax: 10 };

/** Local mod: running a man down (bot-referee.js `runOverTick`): from
 *  `speed` m/s toward him, `(v - speed) / span` of his hit points, at least
 *  `floor`, at most `cap`, once every `every` s per hull and man, within
 *  `margin` m of the hull's box. A tank at 7 m/s kills; `hits` counts. */
export const RUN_OVER_LAW = { speed: 2.0, span: 5, floor: 0.15, cap: 1.5, every: 0.75, margin: 0.35, hits: 0 };

export function createBotReferee(env) {
  const referee = {
    /** Every bot's controller. */
    bots: [],
    /** Seconds since the bots were spawned (the controllers' `now`). */
    clock: 0,
    /** The infantry map (nav-grid.js). */
    navGrid: null,
    /** The strategic AI, or null on a level with no AI data. */
    strategy: null,
    covers: [],
    /** Each side's view of the enemy's strengths (`SAI` +0x174 / +0x18c). */
    enemyTables: { 1: new EnemyStrengthTables(), 2: new EnemyStrengthTables() },
    tablesAt: -Infinity,
  };
  const world = () => env.world();
  const units = () => env.units ?? null;
  const botOf = id => referee.bots.find(b => b.playerId === id) ?? null;

  /**
   * A level change: the bots, their clock, the infantry map, the strategic AI,
   * the covers and the enemy tables are the old level's. The page calls this
   * when a level starts to go (`level-load.js` `show()`, through its
   * `resetBots`), not when the next one spawns: the frames in between keep
   * ticking the referee, and from the moment the new World is built an old
   * bot would be ticked against a world that has no record of him, on the old
   * level's map. `spawn` starts from here too. The units layer's own maps and
   * doors are its `reset()`'s.
   */
  referee.reset = () => {
    referee.clock = 0;
    referee.bots = [];
    referee.navGrid = null;
    referee.strategy = null;
    referee.covers = [];
    referee.enemyTables = { 1: new EnemyStrengthTables(), 2: new EnemyStrengthTables() };
    referee.tablesAt = -Infinity;
  };

  /**
   * Spawn bots on both sides, the way the engine's bot manager tops up each
   * team: the navigation map from the level's collider (the engine's own
   * metre bitmap, flood-seeded from every soldier spawn point), `spawnBots`
   * (which owns flag filtering; the world's `spawnPlayer` owns placement),
   * the strategic AI on the level's `AI/*.con` data (without it a bot walks
   * to the nearest enemy flag), the covers, and a body per bot. `nameFor`
   * names each bot as the server does (`bot-names.js`). Returns the nav
   * map's build time in ms.
   */
  referee.spawn = ({ count, botSkill, teams, kitFor, nameFor = null, viewDistance = null }) => {
    const w = world();
    referee.reset();
    const navMs = buildMaps(w);
    referee.bots = spawnBots({ world: w, count, botSkill, teams, flags: w.flags, kitFor, nameFor, viewDistance });
    // Each bot on foot fires at an input index of its own, one a life
    // (bot-deviation.js, ledger AI-145); `respawn` takes the next.
    for (const bot of referee.bots) {
      bot.lives = 0;
      bot.floors = referee.floors ?? null;
      bot.caves = referee.caves ?? null;
      leaveDeadEndSpawn(bot, w.player(bot.playerId)?.flag ?? null, null);
      bot.inputIndex = footInputIndex(bot.playerId, 0);
    }
    // The strategic interface (doctrine.js) is the one order source: it runs
    // the engine's SAI and asks each side's doctrine (`env.doctrine`, default
    // the SAI itself) for the orders.
    // Local mod: a bot's landing, billed from the top of his flight and through
    // the one death path: fall deaths had no corpse, kill line or ticket. A
    // landing that ends a shell's flight is that shell's kill.
    w.onBotLanding = (player, soldier) => {
      if (!botOf(player.id)) return false;
      const body = soldier.body;
      const thrownBy = body.thrownBy;
      body.thrownBy = null;
      const hp = fallDamageFor(thrownLanding(soldier.landing), w.damageTables, { kitDamping: soldier.kitDamping ?? 1 });
      if (hp > 0) {
        referee.applyDamage(player.id, hp, thrownBy?.id ?? null, null, {
          via: 'fall', environment: true,
          ...(thrownBy ? { splash: true, stamped: true, weapon: thrownBy.weapon } : {}),
        });
      }
      return true;
    };
    // The body's referee (`env.role === 'body'`) never thinks: no strategy,
    // no covers; the brain's builds its own (`adopt`). Its strategy is the
    // brain's events (ai-brain.js `strategyEvents`): a death, a seat.
    if (env.role !== 'body') thinkingFor(w);
    else referee.strategy = env.brainStrategy ?? null;
    for (const bot of referee.bots) {
      if (env.role !== 'body') thinkingOf(bot);
      else bot.vehicleCandidates = [];
      // The world steps bots, so each needs the Armor the soldier tick and
      // the combat area read (`#soldierTick`, `#combatTick`).
      const flag = w.player(bot.playerId)?.flag ?? null;
      w.setPlayerArmor(bot.playerId, env.armorFor(bot, flag));
      // Local mod: what a soldier says and spots (bot-shouts.js, spotting.js).
      bot.onSpot = env.onBotSpot ? () => env.onBotSpot(bot) : null;
      bot.onBrainMode = env.onBotMode ? mode => env.onBotMode(bot, mode) : null;
      // Local mod: at a match's start a bot is not in the world until his own
      // moment after the player joins (`respawnTick`, `BOT_START_STAGGER`). The
      // owner: "take a second or two to actually spawn into the world, not just
      // stand still at spawn", and not all at once. Downed with no death told:
      // no corpse, no ticket, nothing to shoot or capture with.
      if (env.botsHeld) {
        const armor = w.armorOf(bot.playerId);
        if (armor) {
          armor.hitPoints = 0;
          armor.destroyed = true;
          bot._deathTold = true;
          bot._firstSpawn = 'held';
        }
      }
      env.onBotCreated?.(bot);
    }
    return navMs;
  };

  /** The infantry map, opened for the tactical doctrines, and the floors.
   *  Returns its build time in ms. */
  function buildMaps(w) {
    const worldSize = w.extras?.worldSize || 2048;
    const seeds = [];
    for (const flag of w.flags ?? []) {
      for (const spawn of flag.spawns ?? []) if (spawn?.position) seeds.push([spawn.position[0], spawn.position[2]]);
    }
    const navStarted = performance.now();
    referee.navGrid = buildNavMap(w.collider, worldSize, { waterLevel: w.collider?.waterLevel, seeds });
    // Local mod: for the commander and the fireteams, the cells the level's
    // geometry lets a man stand in are opened on the map (nav-open.js): the
    // alleys, gaps and rubble the engine's map paints shut.
    const tacticalNav = env.openNav ?? /commander|fireteam/.test(JSON.stringify(env.doctrine ?? ''));
    if (tacticalNav) referee.navOpened = openNavByGeometry(referee.navGrid, w.collider, w.flags);
    // ...and every storey of the buildings, with the window posts on them
    // and the way up to each (nav-floors.js).
    referee.floors = tacticalNav && env.floors !== false
      ? buildFloorGraph(w.collider, (x, z) => isWalkable(referee.navGrid, x, z), w.flags) : null;
    referee.tactical = tacticalNav;
    // ...and the level's caves, under the map's one height a cell (nav-caves.js; Gavutu's Hill 148).
    referee.caves = buildCaveRoutes(w.extras?.caves);
    const navMs = performance.now() - navStarted;
    return navMs;
  }

  /** The strategic AI over the level's `AI/*.con` data, and the covers. */
  function thinkingFor(w) {
    referee.strategy = w.extras?.ai?.strategicAreas?.length
      ? new StrategicCommand(new StrategicAI(new StrategicLayer(w.extras.ai, w.flags), {
        isWalkable: (x, z) => isWalkable(referee.navGrid, x, z),
        unitOf: id => referee.strategicUnit(id),
        spottedOf: id => botOf(id)?.senses?.memory?.size ?? 0,
      }), {
        doctrine: env.doctrine ?? null,
        isWalkable: (x, z) => isWalkable(referee.navGrid, x, z),
        heightAt: (x, z) => (referee.navGrid ? navHeight(referee.navGrid, x, z) : NaN),
        floors: () => referee.floors ?? null,
        // ...and where the level's real players went (human-atlas.js), for the lanes.
        humanAtlas: () => w.extras?.humanAtlas ?? null,
        humanlike: () => w.extras?.humanlike !== false,
        // ...and how far a man on foot sees (the level's fog), for the posts.
        viewDistance: () => referee.bots?.find(b => b.senses)?.senses?.viewDistance ?? null,
        unitOf: id => referee.strategicUnit(id),
        // Local mod: the soldier's part (soldier-brain.js), for the doctrines.
        roleOf: id => { const b = botOf(id); return b ? roleOf(b) : null; },
        healthOf: id => {
          const a = w.armorOf(id);
          return a?.maxHitPoints > 0 ? a.hitPoints / a.maxHitPoints : 1;
        },
        enemyTablesOf: side => referee.enemyTables?.[side] ?? null,
        candidatesOf: () => units()?.candidates() ?? [],
        // Local mod: a doctrine's radio call for one of its bots (the page's).
        radio: env.botRadio ? (id, message) => env.botRadio(botOf(id), message) : null,
        // Local mod: who has been killing whom (the commander's priority target).
        killLog: () => world()?.killLog ?? null,
        clock: () => referee.clock,
        // The Use key, as a plan's EnterVehicle / ExitVehicle press it.
        actuators: {
          enter: (id, candId) => { const b = botOf(id); if (b && !b.vehicle) b.enterRequest = { vehicleId: candId }; },
          exit: id => { const b = botOf(id); if (b?.vehicle) b.exitRequest = true; },
        },
      })
      : null;
    referee.covers = buildBotCovers(w);
  }

  /** A bot's ties to the referee's thinking. */
  function thinkingOf(bot) {
    bot.navGrid = referee.navGrid;
    bot.covers = referee.covers;
    bot.unitInfoOf = id => referee.unitInfo(id);
    bot.vehicleCandidates = [];
    referee.strategy?.addBot(bot.playerId, bot.team);
  }

  /**
   * Local mod (features/bot-ai-worker): the brain's referee (`env.role ===
   * 'brain'`) takes bots made elsewhere (the worker's own controllers over
   * the mirror world, one per bot of the page's roster) and builds what they
   * think with: the maps, the strategy, the covers. No world writes: the
   * body's referee has spawned them, armed them and seated them.
   */
  referee.adopt = (bots) => {
    const w = world();
    referee.reset();
    const navMs = buildMaps(w);
    referee.bots = bots;
    for (const bot of referee.bots) {
      bot.lives ??= 0;
      bot.floors = referee.floors ?? null;
      bot.caves = referee.caves ?? null;
    }
    thinkingFor(w);
    for (const bot of referee.bots) thinkingOf(bot);
    return navMs;
  };

  /** Per frame (the page) or per tick (the runner), after the world step. */
  /**
   * Local mod (2026-11-27, features/loading-tips-audit section 5 item 10):
   * retail's reinforcement waves for the page's own bots. `GameServer` stands
   * a dead player up on the first boundary of its `serverSpawnTime` grid (15 s)
   * at least `serverSpawnDelay` (5 s) after his death, so men who die seconds
   * apart come back together (`spawn-timer.js`, which a LAN room already
   * counts with). The bots used a flat `BOT_RESPAWN_DELAY` of 8 s. `env.
   * spawnWaves` false keeps the flat delay.
   *
   * The grid is `referee.clock`, which both ways into a pass advance once
   * (`bodyBefore`, the page's AI worker's and the split order's; `passBegin`,
   * the in-page pass's). A clock of its own, advanced in `tick`, stood still
   * on the page, which reaches the pass around `tick`: a dead bot waited for
   * a boundary that never came and never stood up again (2026-11-27).
   */
  const spawnWaves = () => env.spawnWaves !== false;

  referee.tick = (dt) => {
    if (env.order === 'split') {
      if (!referee.bodyBefore(dt)) return;
      referee.brainPass(dt);
      referee.bodyAfter(dt);
      return;
    }
    if (!referee.passBegin(dt)) return;
    referee.passBots(1);
    referee.passEnd();
  };

  /**
   * Local mod (60 fps): the pass in three parts, so the page can spread one
   * world tick's thinking over the two frames between ticks (map.html
   * `simulate`). At 60 fps the frame after a tick carried the whole pass and
   * ran about ten milliseconds heavier than the tick frame: over the 16.7 ms
   * of a 60 fps frame, so the pacer held 30, while the two frames together
   * fitted (the owner's "basically never 60 fps"). `passBegin` is the once-a-
   * pass work (the strategy, the enemy tables, grenades, hulls, the bots'
   * order); `passBots(share)` thinks for the next `share` of the order, or
   * all that is left; `passEnd` the pass's fire. Every bot still thinks once
   * between two world ticks: each part runs before the next tick consumes the
   * words it writes. `tick` runs the three at once, which is the headless
   * runner's pass and a slow display's, unchanged.
   */
  let openPass = null;
  referee.passOpen = () => !!openPass;
  referee.passBegin = (dt) => {
    // A pass left half done is finished first: its bots' words are owed to
    // the tick that is coming.
    if (openPass) referee.passEnd();
    if (!referee.bots.length) return false;
    const w = world();
    referee.clock += dt;
    const strategy = strategicPass(dt, w);
    env.beforeBots?.();
    if (referee.pass % 3 === 0) scanGrenades(w);
    referee.vehicleTick();
    referee.runOverTick(dt);
    openPass = passOrder(dt, w, strategy);
    return true;
  };

  /** The once-a-pass thinking: the strategic pass (once per
   *  `SAI.updateFrequency`), the enemy tables, who boards which aircraft. */
  function strategicPass(dt, w) {
    // The strategic pass (once per `SAI.updateFrequency`), then each bot's
    // order for this tick.
    const strategy = referee.strategy;
    if (strategy) {
      const alive = new Map();
      for (const bot of referee.bots) {
        if (w.armorOf(bot.playerId)?.destroyed) continue;
        alive.set(bot.playerId, bot.getPosition());
      }
      const before = env.onStrategyChange ? [1, 2].map(s => strategy.sides[s]?.active?.strategy?.name) : null;
      strategy.update(dt, alive);
      if (before) {
        [1, 2].forEach((side, i) => {
          const now = strategy.sides[side]?.active?.strategy?.name;
          if (now !== before[i]) env.onStrategyChange(side, before[i] ?? null, now ?? null);
        });
      }
    }
    // `SAI::updateStrengths`: each side's enemy tables, once per strategic pass.
    if (referee.clock - referee.tablesAt >= SAI.updateFrequency) {
      referee.tablesAt = referee.clock;
      const occupied = referee.occupiedUnits();
      for (const side of [1, 2]) referee.enemyTables[side].update(occupied.filter(u => u.side !== side), referee.clock);
    }
    for (const bot of referee.bots) {
      bot.enemyTables = referee.enemyTables[bot.team] ?? null;
      // The side's knowledge of the enemy the bot's sightings refresh.
      if (bot.senses) bot.senses.knowledge = bot.enemyTables?.knowledge ?? null;
    }
    // Local mod (air-tasking.js): who is walking to which aircraft.
    noteBoarders(referee.bots);
    return strategy;
  }

  /** The pass's order and rates. */
  function passOrder(dt, w, strategy) {
    // Local mod (big battles): a bot far from the camera thinks every second, third or
    // fourth pass (`botLodEvery`), its passes staggered by its slot so the work spreads evenly.
    // On a pass it skips, its last input word is fed again with the look still, so it
    // keeps walking and holding the trigger the way it last decided; the pass it runs
    // gets all the time since. Mounted bots always think every pass (a pilot needs it).
    const viewer = env.viewerPosition?.() ?? null;
    referee.pass = (referee.pass ?? 0) + 1;
    // Past BOT_CROWD bots on the page, every bot on foot thinks half as often again,
    // so the AI's cost stops growing with the count (256 bots).
    const crowd = viewer && referee.bots.length > BOT_CROWD ? 2 : 1;
    // Local mod (256 bots): on the page the bots' thinking has a time budget a
    // frame (`env.aiBudgetMs`); past it a bot that thought within
    // `AI_MAX_STALE` s (`AI_EGRESS_STALE` leaving his spawn) runs his last
    // input again, as a far one does. The order turns each pass, so the same
    // bots are not always last. The distance law alone left most of Berlin's
    // 256 within its first band and the AI at 40 ms a frame. The headless
    // runner (no viewer) keeps the engine's order and rate.
    const budget = viewer && Number.isFinite(env.aiBudgetMs) ? env.aiBudgetMs : Infinity;
    const order = budget < Infinity && referee.bots.length
      ? rotate(referee.bots, (referee.pass * 37) % referee.bots.length) : referee.bots;
    return { dt, w, strategy, viewer, crowd, budget, order, next: 0, slot: 0 };
  }

  /** One bot's thinking this pass, or its last word again (its distance, the
   *  time budget). Returns the time it thought over, or null. */
  function thinkBot(bot, pass, slot, passStart, budget) {
    const { dt, w, strategy, viewer, crowd } = pass;
    // Local mod (airlift.js): a bot standing in a C-47's cabin waits for the
    // door; he thinks again once he is out of it.
    if (w.player?.(bot.playerId)?.ride) {
      w.setInput(bot.playerId, {}, { x: 0, y: 0 });
      bot._lodDt = 0;
      return null;
    }
    bot._lodDt = (bot._lodDt ?? 0) + dt;
    // A man on the stairs to a window post (soldier-brain.js 'post') steers
    // point to point every pass: an input fed again for eight passes ran
    // him past the turns of a staircase.
    // ...and so does a man still getting out of his spawn: fed one input for
    // four to eight passes in the crush of the street out of it, he walked
    // into the man ahead and stood (256 bots, the owner's play test).
    const climbing = !bot.vehicle && ((bot._brain?.post && bot._brain.post.step >= 0 && !bot._brain.post.there) || bot._brain?.egress);
    const every = climbing ? 1 : bot.vehicle ? botLodEvery(bot, viewer) : botLodEvery(bot, viewer) * crowd;
    if (every > 1 && (referee.pass + slot) % every !== 0 && bot._lastWord) {
      w.setInput(bot.playerId, { ...bot._lastWord, jump: false }, { x: 0, y: 0 });
      return null;
    }
    if (budget < Infinity && bot._lastWord && !bot.vehicle
        && bot._lodDt < (bot._brain?.egress ? AI_EGRESS_STALE : AI_MAX_STALE)
        && !(bot._brain?.post && bot._brain.post.step >= 0 && !bot._brain.post.there)
        && performance.now() - passStart > budget) {
      w.setInput(bot.playerId, { ...bot._lastWord, jump: false }, { x: 0, y: 0 });
      referee.aiDeferred = (referee.aiDeferred ?? 0) + 1;
      return null;
    }
    const lodDt = bot._lodDt;
    bot._lodDt = 0;
    // A bot that thinks every pass re-chooses its behaviour every other one (its
    // plan still runs every pass); one without a plan always chooses. Only on the
    // page (a viewer): the headless sim keeps the engine's every-pass rate.
    // Alternated by the bot's own count of passes, not by `pass + slot`: the
    // budget's order turns by 37 places a pass, so with an even number of
    // living bots `pass + slot` kept one parity for each bot, and half of
    // them skipped every decision while they had a MoveTo plan. Such a bot
    // never re-planned for a new order and never chose another behaviour: a
    // landing craft circled an approach point its order had left, and its
    // crew never chose to get out on the beach (the owner, 2026-11-21: "the
    // bots refuse to disembark from the landing crafts ... it's only
    // sometimes"). The first pass is staggered by the slot, so the bots
    // still split between the two halves.
    bot._decideFlip = !(bot._decideFlip ?? (slot % 2 === 0));
    bot._skipDecide = viewer !== null && every === 1 && bot._decideFlip;
    // Local mod (craft-davits.js): a man on a ship's deck waits by a davit for a landing craft instead.
    bot.waypoints = deckOrder(bot, strategy?.waypointsOf(bot.playerId) ?? null, referee.clock);
    // Local mod: under the commander or the fireteams (`referee.tactical`),
    // whatever this bot's own order (a gunner's carries no tactical mark).
    bot._tacticalDoctrine = !!referee.tactical;
    if (env.tickBot) env.tickBot(bot, lodDt, referee.clock);
    else bot.tick(lodDt, referee.clock);
    return lodDt;
  }

  /** A bot that could not walk out of its spawn after four escapes is
   *  redeployed to the flag's next spawn point -- the deploy screen's own
   *  `advance`, not a teleport out of the world. See `bot.js` `_trackStuck`.
   *  Never a seated one: his body is the hull's, and the page used to put
   *  his soldier back on the flag while he stayed in the seat (the
   *  runner's copy had already stopped it; this is that copy's rule). */
  function redeployStuck(bot, w) {
    if (!bot._needsRespawn) return;
    const record = w.player(bot.playerId);
    const moved = !!(record?.flag && !bot.vehicle
      && w.spawnPlayer(bot.playerId, { flag: record.flag, advance: true }));
    bot.redeployed(moved);
    if (moved) {
      bot.setPosition(record.soldier.x, record.soldier.y, record.soldier.z);
      leaveDeadEndSpawn(bot, record.flag, null);
      env.onRedeploy?.(bot, record.flag);
    }
  }

  referee.passBots = (share = 1, budgetMs = null) => {
    if (!openPass) return;
    const { dt, w, order } = openPass;
    // A part's own budget (the frame it lands on has its own room), where the
    // pass has one at all.
    const budget = openPass.budget < Infinity && Number.isFinite(budgetMs) ? budgetMs : openPass.budget;
    const end = share >= 1 ? order.length : Math.min(order.length, openPass.next + Math.ceil(order.length * share));
    // The time budget is each part's own: each lands on a frame of its own.
    const passStart = budget < Infinity ? performance.now() : 0;
    let slot = openPass.slot;
    for (; openPass.next < end; openPass.next++) {
      const bot = order[openPass.next];
      // A bot taken off the field between the two parts (a level reset).
      if (!referee.bots.includes(bot)) continue;
      if (referee.respawnTick(bot, dt)) continue;   // dead and waiting out its timer
      slot++;
      const lodDt = thinkBot(bot, openPass, slot, passStart, budget);
      if (lodDt === null) continue;
      env.afterBotTick?.(bot, lodDt);
      redeployStuck(bot, w);
    }
    openPass.slot = slot;
  };

  referee.passEnd = (budgetMs = null) => {
    if (!openPass) return;
    referee.passBots(1, budgetMs);
    const dt = openPass.dt;
    openPass = null;
    referee.fireTick(dt);
  };

  /**
   * Local mod (features/bot-ai-worker): the pass in the order the bots' AI
   * worker runs it, `env.order === 'split'`. The body's duties come first
   * (`bodyBefore`: the seats, the run-overs, every respawn), then the brain
   * thinks for every live bot against the world as they left it
   * (`brainPass`: the strategy, the enemy tables, grenades, each bot's
   * tick), then the body acts on what the brain decided (`bodyAfter`: the
   * footsteps and the human's shot heard, the stuck redeploy, the fire). The
   * page's own pass interleaves them per bot; this order lets the brain run
   * in one piece somewhere else. `env.role` names the half a referee runs
   * when the halves are two referees: 'brain' (the worker's, against the
   * mirror world) or 'body' (the page's).
   */
  referee.bodyBefore = (dt) => {
    if (!referee.bots.length) return false;
    referee.clock += dt;
    env.beforeBots?.();
    referee.vehicleTick();
    referee.runOverTick(dt);
    for (const bot of referee.bots) referee.respawnTick(bot, dt);
    // What the brain will ask of the units layer, answered now: the seats
    // and respawns above may have changed the candidate list (a seat taken
    // drops the cache), and the brain reads the list and every seated
    // player's unit (ai-mirror.js `packUnits`) as they stand here.
    const u = units();
    if (u) {
      const cands = u.candidates();
      for (const bot of referee.bots) bot.vehicleCandidates = cands;
      const w = world();
      for (const id of w.players.keys()) if (u.seatOf(id)) u.unitInfo(id);
    }
    return true;
  };

  referee.brainPass = (dt) => {
    if (!referee.bots.length) return;
    const w = world();
    if (env.role === 'brain') referee.clock += dt;
    const strategy = strategicPass(dt, w);
    if (referee.pass % 3 === 0) scanGrenades(w);
    const pass = passOrder(dt, w, strategy);
    const passStart = pass.budget < Infinity ? performance.now() : 0;
    let slot = 0;
    for (const bot of pass.order) {
      bot._thought = 0;
      if (w.armorOf(bot.playerId)?.destroyed) continue;   // down: the body's respawn timer
      slot++;
      const lodDt = thinkBot(bot, pass, slot, passStart, pass.budget);
      if (lodDt !== null) bot._thought = lodDt;
    }
  };

  referee.bodyAfter = (dt) => {
    if (!referee.bots.length) return;
    const w = world();
    for (const bot of referee.bots) {
      if (!(bot._thought > 0)) continue;
      env.afterBotTick?.(bot, bot._thought);
      redeployStuck(bot, w);
    }
    referee.fireTick(dt);
  };

  /**
   * Local mod (the tactical doctrines): a man stood up on a spawn point he
   * cannot walk off -- a shut cell of the bots' map with no way down the
   * floors to the street (nav-floors.js `exitPath`) -- is moved on to the
   * flag's next point, up to `DEAD_END_TRIES` times. Berlin's Soviet point
   * 2_1 stands on a ledge 4.4 m over the street: every man spawned there
   * stood till the stuck net redeployed him to point 2_2, where they piled
   * up behind the base (the owner's play test).
   */
  const DEAD_END_TRIES = 6;
  function leaveDeadEndSpawn(bot, flag, seatFor) {
    if (!referee.tactical || !referee.navGrid || bot.vehicle || !flag) return;
    const w = world();
    // Local mod (airlift.js): a man in a C-47's cabin is not stuck.
    if (w.player(bot.playerId)?.ride) return;
    const free = () => {
      const [x, y, z] = bot.position;
      return isWalkable(referee.navGrid, x, z) || !!referee.floors?.exitPath?.([x, y, z])?.length;
    };
    for (let k = 0; k < DEAD_END_TRIES && !free(); k++) {
      if (!w.spawnPlayer(bot.playerId, { flag, advance: true, group: bot.team, ai: !!seatFor, seatFor })) break;
      const r = w.player(bot.playerId);
      if (r?.soldier) bot.setPosition(r.soldier.x, r.soldier.y, r.soldier.z);
      referee.deadEndSpawns = (referee.deadEndSpawns ?? 0) + 1;
    }
  }

  /** Local mod: a hull running a man down (`runOverTick`). */
  const RUN_OVER = RUN_OVER_LAW;

  /** Local mod: the longest a bot on foot waits for his turn under the AI's
   *  time budget, seconds (and leaving his spawn). */
  const AI_MAX_STALE = 0.4, AI_EGRESS_STALE = 0.15;
  /** `list` from index `k` round to the one before it. */
  function rotate(list, k) { return k ? list.slice(k).concat(list.slice(0, k)) : list; }

  /** Local mod: the bot count past which the page halves every bot's AI rate. */
  const BOT_CROWD = 160;

  /** Local mod: how often a bot thinks, by its distance from the camera: every pass
   *  within 80 m, every second to 220 m, every third to 450 m, every fourth beyond;
   *  always when mounted. (2026-11-10: the first band was 120 m and the second
   *  300 m; on Wake with 64 bots the AI was 6 ms of a frame that has 15 for
   *  everything at 60 fps.) */
  function botLodEvery(bot, viewer) {
    if (!viewer || bot.vehicle) return 1;
    const p = bot.position;
    const d2 = (p[0] - viewer[0]) ** 2 + (p[2] - viewer[2]) ** 2;
    return d2 < 80 * 80 ? 1 : d2 < 220 * 220 ? 2 : d2 < 450 * 450 ? 3 : 4;
  }

  /**
   * Run a dead bot's respawn timer. Returns true while it is still down, so
   * the caller skips its tick. On expiry the side puts it back on one of its
   * own flags with a fresh body -- the same `spawnPlayer` + `setPosition`
   * pair the stuck-bot redeploy uses, not a teleport out of the world.
   */
  referee.respawnTick = (bot, dt) => {
    const w = world();
    const armor = w.armorOf(bot.playerId);
    if (!armor?.destroyed) return false;
    if (bot._firstSpawn === 'held') {
      if (env.botsHeld?.()) return true;
      bot._firstSpawn = 'due';
      bot._respawnIn = BOT_START_STAGGER[0] + Math.random() * (BOT_START_STAGGER[1] - BOT_START_STAGGER[0]);
    }
    // Local mod: a death no round brought (a fall, drowning, a damage
    // field: world-soldier-tick.js takes the hit points straight off his
    // armour) reaches the doctrines here, as the world's.
    if (!bot._deathTold && referee.tactical) {
      bot._deathTold = true;
      referee.strategy?.botDied(bot.playerId, { cause: 'world', attackerId: null });
    }
    // A death no round brought (a fall, the water) is stamped the frame it
    // is first seen; a first spawn keeps its stagger.
    if (bot._diedAt == null && bot._firstSpawn == null) bot._diedAt = referee.clock;
    if (bot._diedAt != null && spawnWaves()) {
      if (timeToSpawn(referee.clock, bot._diedAt,
        { spawnTime: DEFAULT_SPAWN_TIME, spawnDelay: DEFAULT_SPAWN_DELAY }) > 0) return true;
    } else {
      bot._respawnIn = (bot._respawnIn ?? BOT_RESPAWN_DELAY) - dt;
      if (bot._respawnIn > 0) return true;
    }
    // A captured capture-only flag is the side's, and still nowhere to spawn;
    // nor is one whose every carrier is down (Weapon Bunkers' bunkers,
    // SPAWNGRP-10).
    //
    // A point that seats a bot (`setEnterOnSpawn`, `setAIEnterOnSpawn`) is
    // on while a seat he can take has a door within 15 m of it, and a group
    // is his to choose while any of its points is on
    // (`BFEnvironment::isEligibleSpawnpoint` 0x085e51d0: the group's team
    // his, not `OnlyForHuman`, `BFSpawnGroup::getActive(true)`; SPAWN-27).
    // With no vehicles to ask (a page with none, the headless sim) a seat
    // point is nowhere for him, as before.
    const u = units();
    const seatFor = u?.spawnSeat ? spawn => u.spawnSeat(spawn, bot.team) : null;
    const offered = f => (seatFor ? spawnOffered(f, { ai: true, seatFor }) : !f.inactive && !f.enterOnly);
    const teamFlags = w.flags.filter(f => botSpawnSide(f) === bot.team && !f.captureOnly && offered(f));
    if (!teamFlags.length) {
      bot._respawnIn = 0;
      return true;
    }
    // A first spawn keeps the flag he was dealt, so the sides start spread out.
    const dealt = bot._firstSpawn ? w.player(bot.playerId)?.flag ?? null : null;
    const flag = dealt && teamFlags.includes(dealt) ? dealt
      : referee.tactical && teamFlags.length > 1 ? frontSpawnFlag(teamFlags, bot.team, seatFor)
      : teamFlags[Math.floor(Math.random() * teamFlags.length)];
    // Nowhere to stand up: still down, and asking again next tick, as the
    // engine's bot keeps choosing a group `spawnPlayer` refuses.
    const spawned = w.spawnPlayer(bot.playerId, { flag, advance: true, group: bot.team, ai: !!seatFor, seatFor });
    if (!spawned) {
      bot._respawnIn = 0;
      return true;
    }
    const record = w.player(bot.playerId);
    w.setPlayerArmor(bot.playerId, env.armorFor(bot, record?.flag ?? flag));
    if (record?.soldier) bot.setPosition(record.soldier.x, record.soldier.y, record.soldier.z);
    leaveDeadEndSpawn(bot, record?.flag ?? flag, seatFor);
    // A new soldier is a new kit, full (the human's own rule, `kit-ammo.js`):
    // the magazines are made again from the data on the next frame.
    bot._mags?.clear();
    bot._heat?.clear();
    bot._respawnIn = 0;
    bot._diedAt = null;
    bot._deathTold = false;
    bot._firstSpawn = null;
    bot.onRespawn();
    bot.lives = (bot.lives ?? 0) + 1;
    bot.inputIndex = footInputIndex(bot.playerId, bot.lives);
    env.onRespawned?.(bot, record?.flag ?? flag);
    // `GameServer::spawnPlayer` 0x0814d27c: Use is pressed for him on the
    // point, and the seat is the finder's again from where he stands. One
    // that refuses leaves him there, as the engine's does.
    // Local mod (airlift.js): not a man who went to a C-47 instead.
    if (seatFor && !record?.ride && wantsSeat(spawned.spawn, true)) {
      const cand = seatFor(spawned.spawn);
      if (cand && cand !== SPAWN_STANDS) referee.enterVehicle(bot, cand);
    }
    return false;
  };

  // --- fire -----------------------------------------------------------------

  /** The fire data of the weapon a bot holds right now, or null while loading. */
  referee.weaponDataOf = bot => {
    const name = bot.weaponAi?.name ?? bot.kitPrimary ?? null;
    return name ? bot.weaponData?.[name] ?? null : null;
  };

  /**
   * The heat of a bot's hand weapon `name`: a `FireState` over its FireArms'
   * heat words (`fireArms.heat`, the page's own law, GUN-14, GUN-15), made
   * from the data as the magazine is, or null for a weapon with none. A
   * thrown weapon's heat is its throw's charge (`velocityDependentOnHeat`,
   * every grenade, GUN-14), not a barrel's: none here. Each item keeps its
   * own heat through a switch, and a new soldier's kit is cold.
   */
  referee.heatOf = (bot, name) => {
    if (!name) return null;
    if (!bot._heat) bot._heat = new Map();
    if (bot._heat.has(name)) return bot._heat.get(name);
    const data = bot.weaponData?.[name];
    if (!data) return null;
    const words = data.heat;
    const state = words && words.heatAddWhenFire != null && !data.throw && !words.velocityDependentOnHeat
      ? new FireState({ ...words, roundOfFire: data.roundOfFire ?? words.roundOfFire }) : null;
    bot._heat.set(name, state);
    return state;
  };

  /**
   * `name`'s magazine on this bot, `{ rounds, spare, size, reloadTime,
   * reloadLeft, autoReload }` (`fireArms.magazine`: the loaded magazine, the
   * spares, the reload in progress), or null while the weapon's fire data has
   * not arrived. An entry is only ever made FROM the data: the page hands it
   * over asynchronously (map.html `loadBotWeapons` fetches each weapon's glb),
   * and an entry made on the bot's first tick, before it landed, read the
   * missing size as unlimited and was kept for good -- no bot on the page ever
   * reloaded, and a Bazooka (`magSize 1`, `reloadTime 5.6`) fired once a
   * second, at its `roundOfFire 1.0`, for as long as it was held. A size of 0
   * or below is the engine's unlimited magazine (the knife's -1).
   */
  referee.magazineOf = (bot, name) => {
    if (!name) return null;
    if (!bot._mags) bot._mags = new Map();
    let mag = bot._mags.get(name);
    if (mag) return mag;
    const m = bot.weaponData?.[name]?.magazine;
    if (!m) return null;
    const size = m.size > 0 ? m.size : 0;
    mag = size
      ? { rounds: size, spare: Math.max(0, (m.magazines ?? 1) - 1), size, reloadTime: m.reloadTime ?? 0,
          reloadLeft: 0, autoReload: !!m.autoReload,
          // Local mod (features/panzerfaust): a throwaway weapon, dropped
          // for the next once spent (`changeWeaponWhenNoAmmo`).
          throwaway: !!m.changeWeaponWhenNoAmmo && (m.magazines ?? 1) === 1,
          // The clip in the gun and the time it takes to leave (FA-7).
          ejectClipTime: m.ejectClipTime > 0 ? m.ejectClipTime : 0, clipIn: true, ejectLeft: 0 }
      : { rounds: Infinity, spare: 0, size: 0, reloadTime: 0, reloadLeft: 0, autoReload: false };
    // Local mod: what the kit started with, for a depot's refill (`refillBot`).
    mag.maxSpare = mag.spare;
    // The medic pack's and the wrench's budget (pack-budget.js): it grows
    // back held and is owed while put away, as the player's does.
    mag.pack = packWords(m);
    mag.packClock = mag.pack ? packClock() : null;
    bot._mags.set(name, mag);
    return mag;
  };

  /**
   * Local mod: a supply depot's cycle on `bot` (world-fields.js, every half
   * second he stands in its reach): a spare magazine back for each weapon
   * short of the kit's own, and a dry one's reload started by the magazine
   * pass as ever. The engine's depots rearm the bots; the page's never
   * handed them a refill, so a bot whose guns ran dry fought on with his
   * knife (the owner's play test). True when it gave anything.
   */
  referee.refillBot = bot => {
    let gave = false;
    for (const m of bot._mags?.values?.() ?? []) {
      if (!(m.size > 0) || !(m.spare < m.maxSpare)) continue;
      m.spare++;
      gave = true;
    }
    return gave;
  };

  /**
   * The bot's magazines, once a frame: every carried weapon's rounds left
   * (`w.rounds`, the sum over its magazines, `FireArms::getTotalAmmo`
   * 0x0828cb60), and the held one's reload. Its magazine answers whether a
   * round can leave, and the two words the fire plan reads:
   * `bot.magazineEmpty`, and `bot.magazineEndsPlan`, whether an empty
   * magazine ends the plan -- `createFirePlan` 0x085ac240 adds that break
   * (the shared `BAPConWeaponMagAmmo(weapon, 0, false)`) only for a weapon
   * without `autoReload` (`hasAutoReload` 0x085ee890) whose `getNMags`
   * (0x085ef650, the magazines it carries) is not 1. A Bazooka's plan
   * therefore rides its round's fire cycle and 5.6 s reload out aiming, as
   * the engine's does (ledger AI-130).
   *
   * PARITY DEPARTURE, measured (features/bot-weapons, ledger AI-132): `BBFire::
   * calculateUrgency` 0x08563570 divides a weapon's strength by `(20 (shots
   * - hits) + 10) / getAmmo` (`WeaponFireArmReal::getAmmo`, the same total).
   * Handed the kit's real counts, the page's bots -- who land about 5 % of
   * their rounds at 40 m -- ran a few seconds of misses on one target up
   * against an SMG's 150 rounds (about 22 misses) or a pistol's 32 (two) and
   * took their knives, unlimited at 1.0: in a 30 s squad fight seven of the
   * eight drew them, the two AT soldiers for 98 % and 93 % of it. The
   * AI entry's `ammo` keeps the reading the page always had, unlimited
   * (-1) while the weapon has a round, and 0 when it is dry, so `BBFire`
   * drops a dry weapon; open until the bots' accuracy is held against the
   * engine's.
   */
  referee.magazineTick = (bot, dt) => {
    for (const w of bot.weapons ?? []) {
      const m = referee.magazineOf(bot, w?.name);
      if (!m || !Number.isFinite(m.rounds)) continue;
      if (m.pack) m.rounds = packStep(m.pack, m.packClock, m.rounds, dt, w.name === bot.weaponAi?.name);
      w.rounds = m.rounds + m.spare * m.size;
      w.ammo = w.rounds > 0 ? -1 : 0;
    }
    const mag = referee.magazineOf(bot, bot.weaponAi?.name ?? null);
    if (!mag) {
      bot.magazineEmpty = false;
      bot.magazineEndsPlan = false;
      return { canFire: true };
    }
    if (mag.reloadLeft > 0) {
      mag.reloadLeft = Math.max(0, mag.reloadLeft - dt);
      if (mag.reloadLeft === 0) { mag.rounds = mag.size; mag.spare -= 1; mag.clipIn = true; }
    } else if (mag.ejectLeft > 0) {
      mag.ejectLeft = Math.max(0, mag.ejectLeft - dt);
    } else if (mag.rounds <= 0 && mag.ejectClipTime > 0 && mag.clipIn && !(bot._fireCooldown > 0)) {
      // The clip goes first (`FireArms::handleUpdate` 0x08288890 sends
      // message 8 once the last round's fire cycle is out; `EjectClip`
      // 0x08289d20 sets the eject timer and triggers the script's slot 6),
      // whoever holds the rifle and with or without a spare, and the reload
      // message waits that timer out (ledger FA-7): a Garand's 0.6 s.
      mag.clipIn = false;
      mag.ejectLeft = mag.ejectClipTime;
      env.onEject?.(bot, bot.weaponAi?.name ?? null);
    } else if (mag.spare > 0 && !(bot._fireCooldown > 0) && (mag.rounds <= 0 || reloadsEarly(bot, mag))) {
      // Not before the last round's fire cycle has run out: the engine's
      // reload message (`FireArms::handleMessage` 9, 0x082895c0), whoever
      // sends it, starts `Reload` only once `timeToFireFinished` is spent,
      // and `Fire` 0x0828a090 sets that to 1 / roundOfFire (ledger AI-133).
      // A Bazooka's reload starts a second after its round, so it fires one
      // every 6.6 s, and the round's fire clip plays out before the reload's.
      mag.reloadLeft = mag.reloadTime > 0 ? mag.reloadTime : 1e-6;
      // `Reload` triggers the weapon's Reload sound slot as it starts (SND-17).
      env.onReload?.(bot, bot.weaponAi?.name ?? null);
    }
    const canFire = mag.reloadLeft === 0 && mag.rounds > 0;
    bot.magazineEmpty = mag.rounds <= 0;
    // Local mod: a spent throwaway (the Panzerfaust) ends its plan too, or
    // the bot stands aiming an empty tube until the plan times out.
    bot.magazineEndsPlan = !mag.autoReload && (mag.spare > 0 || !!mag.throwaway);
    mag.canFire = canFire;
    return mag;
  };

  /** Local mod (features/bot-imperfections), INVENTION: a player tops up in a lull, and
   *  under `reloadAt` of a magazine he would rather reload than shoot his last rounds at a
   *  man far off. The rounds left in the old magazine go with it, as the engine's count of
   *  magazines has it. A bot whose `reloadAt` is low runs dry mid-fight instead. */
  const reloadsEarly = (bot, mag) => {
    if (mag.autoReload || mag.throwaway || mag.ejectClipTime > 0 || !(mag.size >= 5) || mag.rounds >= mag.size) return false;
    const T = traitsOf(bot);
    if (!(mag.rounds < mag.size * T.reloadAt)) return false;
    const lull = !bot.targetVisible && (bot._now ?? 0) - (bot.senses?.lastOwnFire ?? -Infinity) > RELOAD_LULL.quiet;
    const far = bot.targetVisible && bot.targetPosition && bot.position && mag.rounds <= RELOAD_LULL.lastRounds
      && Math.hypot(bot.targetPosition[0] - bot.position[0], bot.targetPosition[2] - bot.position[2]) > RELOAD_LULL.far;
    if (!lull && !far) return false;
    if (far) HUMAN_STATS.heldLastRounds++; else HUMAN_STATS.earlyReloads++;
    return true;
  };

  referee.magazineShot = (bot, mag) => {
    // A pack's round is billed where it heals (`fireRound`, pack-budget.js).
    if (!mag || !Number.isFinite(mag.rounds) || mag.pack) return;
    mag.rounds = Math.max(0, mag.rounds - 1);
  };

  /**
   * Resolve one bot round against the world's players: down the aim, rolled
   * into the deviation cone, against the first soldier in its way, with a
   * terrain line of sight. `aimAt` lays the round on a point's height (the
   * runner's stand-in turret). Returns `{ targetId, damage, dist }` or null.
   * Friend or foe: the engine's round meets anyone but its shooter and the
   * crew of the hull he fires from (ledger FF-1, `roundPasses`), and a
   * friend's hit is priced by `calcDamage` (FF-3, `friendlyDamage`). Only the
   * bot's choice of target is his own side's business (`SideFilter`).
   */
  /**
   * Where `playerId`'s stand-in body is: `{ x, y, z }` at the feet, or null
   * when a round cannot meet him. On foot that is his soldier. In a seat it is
   * whatever `env.seatedBodyAt` says -- the page draws a seated man only where
   * the seat declares a SeatObject, and only a man who is drawn can be hit --
   * and a caller that does not answer for this player (`undefined`) leaves him
   * on his soldier, which is what every seated target was before.
   */
  referee.bodyAt = playerId => {
    const player = world()?.player(playerId);
    if (!player) return null;
    if (player.occupancy?.root) {
      const seated = env.seatedBodyAt?.(playerId);
      // Tagged, so the round that meets him is his and not his hull's.
      if (seated !== undefined) return seated && { ...seated, seated: true };
    }
    return player.soldier ?? null;
  };

  /** `playerId`'s hit capsules this frame, where a body is drawn. */
  referee.capsulesOf = playerId => env.capsulesOf?.(playerId) ?? null;

  /**
   * Resolve a round against the world's players. A drawn body is met through
   * the engine's own capsules (`skeleton-hit.js`), first capsule in
   * declaration order; one nobody draws through the stand-in sphere.
   * `damageFor(material, distance)`, when given, prices the round for the
   * capsule's material -- head 40, chest 41, limbs 42, each its own defence
   * group; the stand-in's is `BOT_BODY_MATERIAL` -- at the distance it flew,
   * which `Projectile::getDamage` falls off over (ledger DMG-3, IMP-6).
   * `reach`, when given, is how far the round flies before its life is out
   * (`bot-barrels.js roundReach`); never past `BOT_FIRE_RANGE`.
   */
  referee.resolveShot = (bot, damage, aimAt = null, damageFor = null, ray = null, seedIndex = null, reach = null) => {
    const range = reach > 0 ? Math.min(reach, BOT_FIRE_RANGE) : BOT_FIRE_RANGE;
    const w = world();
    const { origin, dir } = ray ?? bot.aimRay();
    let d = dir;
    if (aimAt) {
      const dx = aimAt[0] - origin[0], dy = aimAt[1] + BOT_BODY_HEIGHT - origin[1], dz = aimAt[2] - origin[2];
      const h = Math.hypot(dx, dz) || 1;
      const pitch = Math.atan2(dy, h);
      const yaw = Math.atan2(dir[0], dir[2]);
      d = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    }
    const len = Math.hypot(d[0], d[1], d[2]) || 1;
    // The cone's total in its own unit, hundredths of a radian, and the
    // point of its square the bot's input index and the barrel draw
    // (bot-deviation.js, ledger AI-145); a caller that names none fires a
    // barrel-less gun.
    const k = seedIndex ?? deviationIndex(botInputIndex(bot), 0, 0);
    const [cx, cy, cz] = botDeviate([d[0] / len, d[1] / len, d[2] / len], bot.aimDeviation ?? 0, k);
    // The line this round flew, for the caller that flies its sound
    // (`env.onRound`); `dist` is filled below when it meets a body.
    const round = referee.lastRound;
    round.origin[0] = origin[0]; round.origin[1] = origin[1]; round.origin[2] = origin[2];
    round.dir[0] = cx; round.dir[1] = cy; round.dir[2] = cz;
    round.dist = null;
    const me = w.player(bot.playerId);
    let best = null, bestT = Infinity;
    for (const [id, player] of w.players) {
      if (roundPasses(w, bot.playerId, id)) continue;
      if (w.armorOf(id)?.destroyed) continue;
      const s = referee.bodyAt(id);
      if (!s) continue;
      // The stand-in sphere first, grown to `BOT_BODY_REACH`: only a round that
      // can reach a body pays for its capsules, which read the drawn rig's
      // bones through a full `updateMatrixWorld` (rig-capsules.js). Every
      // round used to build every living body's capsules, most of them for
      // targets it was flying away from (features/bot-fight-performance).
      const center = [s.x, s.y + BOT_BODY_HEIGHT, s.z];
      if (!withinReach(origin, cx, cy, cz, range, center, BOT_BODY_REACH)) continue;
      const met = meetSoldier(origin, [cx, cy, cz], range, {
        capsules: referee.capsulesOf(id),
        center, radius: BOT_BODY_RADIUS,
      });
      if (!met || met.t >= bestT) continue;
      if (!lineOfSight(w.collider, origin, met.at)) continue;
      bestT = met.t;
      const priced = damageFor ? damageFor(met.material ?? BOT_BODY_MATERIAL, met.t) : damage;
      best = {
        targetId: id, dist: met.t, material: met.material,
        // A man seated in a hull is priced as the hull (his root) is.
        damage: friendlyDamage(priced, {
          attackerTeam: me?.team ?? null, victimTeam: player.team ?? null, soldier: !s.seated,
          settings: env.friendlyFire ?? FRIENDLY_FIRE_SHIPPED,
        }),
        hit: roundHit(origin, met.at, s.y, s.seated, met.bone),
      };
    }
    // A body it met ends the round there; the damage pass has already refused
    // one it has no line to. Otherwise the ground ends it, and only if nothing
    // does is the round left to fly its whole life (`dist` null).
    round.dist = best ? best.dist : groundReach(w?.collider, origin, [cx, cy, cz], range);
    return best;
  };
  /** The last round `resolveShot` flew: its muzzle, its deviated direction
   *  and, when it met a body, how far it went. Overwritten by the next. */
  referee.lastRound = { origin: [0, 0, 0], dir: [0, 0, 1], dist: null };

  referee.lineOfSight = (from, to) => lineOfSight(world()?.collider, from, to);

  /**
   * The friend a healing bot's round reaches: the closest player of its own
   * side inside the weapon's `maxRange` of its eye and within 20 deg of its
   * aim (`BAPALookAtObject`'s 5 deg has already lined the bot up).
   */
  referee.resolveHeal = bot => {
    const w = world();
    const { origin, dir } = bot.aimRay();
    const range = bot.weaponAi?.maxRange ?? 2.5;
    const me = w?.player(bot.playerId);
    let best = null, bestD = Infinity;
    for (const [id, player] of w.players) {
      if (id === bot.playerId || !me || player.team !== me.team) continue;
      const armor = w.armorOf(id);
      if (!armor || armor.destroyed || armor.hitPoints >= armor.maxHitPoints) continue;
      const s = player.soldier;
      if (!s) continue;
      const dx = s.x - origin[0], dy = (s.y + 1.0) - origin[1], dz = s.z - origin[2];
      const d = Math.hypot(dx, dy, dz);
      if (d > range + 0.5 || d >= bestD) continue;
      const cos = (dx * dir[0] + dy * dir[1] + dz * dir[2]) / Math.max(d, 1e-3);
      if (cos < Math.cos(20 * Math.PI / 180)) continue;
      best = id; bestD = d;
    }
    return best;
  };

  /** Local mod (hull-repair.js): one round of a bot's wrench on the hulls. */
  referee.repairHull = bot => {
    const w = world();
    const at = bot.getPosition?.() ?? bot.position;
    const ownerOf = node => w?.collider?.statics?.ownerOf?.(node) ?? -1;
    return repairRound(units()?.candidates() ?? [], at, BOT_REPAIR_REACH, BOT_REPAIR_PER_ROUND,
      node => { const o = ownerOf(node); return o >= 0 ? w?.vehicleDamage?.get(o) : null; });
  };

  referee.applyHeal = (playerId, amount, healer = null) => {
    const armor = world()?.armorOf(playerId);
    if (!armor) return 0;
    const before = armor.hitPoints;
    const healed = armor.heal(amount);
    // Local mod: a medic's heal on someone else (match-bonus.js).
    if (healed > 0 && healer != null && healer !== playerId) env.onHeal?.(healer, playerId, healed, armor);
    if (env.debug && healed > 0 && Math.floor(armor.hitPoints / 5) !== Math.floor(before / 5)) {
      console.log(`[bots] ${playerId} healed to ${armor.hitPoints.toFixed(1)}/${armor.maxHitPoints}`);
    }
    return healed;
  };

  /**
   * One frame of bot fire. The trigger, its rate and its report; the round's
   * cone and its damage. Runs after the bots' ticks, so `bot.isFiring` is
   * this frame's decision. Dead bots are not skipped: their trigger is up
   * (death clears `isFiring`), but a reload in progress keeps running.
   */
  referee.fireTick = dt => {
    if (!referee.bots.length) return;
    const fw = world();
    for (const bot of referee.bots) {
      bot._wasFiring = bot.isFiring;
      // Local mod: the depots rearm him (`refillBot`), once wired.
      if (!bot._supplyWired && fw?.setPlayerSupply && fw.players?.get(bot.playerId)) {
        fw.setPlayerSupply(bot.playerId, { team: bot.team, refillAmmo: () => referee.refillBot(bot) });
        bot._supplyWired = true;
      }
      // A mounted bot's guns are the hull's: the page's world fires them
      // from the bot's input word and each round meets whoever is in its way;
      // the runner fires its stand-in guns here. His hand weapon's magazine
      // is not the seat's: a plane's attack plan reads `magazineEmpty` too.
      if (bot.vehicle) {
        bot.magazineEmpty = false;
        env.mountedFire?.(bot, dt);
        continue;
      }
      // The rate-of-fire timer is the engine's `timeToFireFinished`: a round
      // sets it to `1 / roundOfFire`, it is not added to, and it runs down a
      // tick at a time, so a gun fires on whole ticks (GUN-13) as the human's
      // does (gun-cycle.js `advanceGroups`): a 9 rps Mp40 fires 7.5 a second
      // and the M249's 13.5 fires 10. Carrying the fraction from round to
      // round fired them at 9 and 13.5. The referee runs on the world's
      // ticks. The timer runs down before the magazine's tick, whose reload
      // waits for it, as `FireArms::handleUpdate` 0x08288890 counts it down
      // before it asks for one; an idle gun owes nothing (floored at 0). A
      // round a `fireDelay` let go was fired after its tick's countdown, so
      // its timer first counts down a tick later (`delayedFireCycle`).
      if (bot._fireCooldownFresh) bot._fireCooldownFresh = false;
      else bot._fireCooldown = Math.max(0, Math.fround((bot._fireCooldown ?? 0) - Math.fround(dt)));
      const mag = referee.magazineTick(bot, dt);
      // The held item's heat runs its own ticks, and a pull at heat 1 or
      // more, or in the lockout, fires nothing (`FireArms::Fire`, GUN-14).
      const heldName = bot.weaponAi?.name ?? bot.kitPrimary ?? null;
      const heat = referee.heatOf(bot, heldName);
      heat?.step(dt);
      const ready = mag.canFire && (!heat || heat.canFire);
      // The bot's own weapon's rate (`fireArms.roundOfFire`), not the human's.
      const stats = referee.weaponDataOf(bot);
      // A weapon with no fire data yet: the window it may still arrive in,
      // counted from the first tick the bot holds it.
      if (!stats && heldName) {
        if (!bot._noData) bot._noData = new Map();
        if (!bot._noData.has(heldName)) bot._noData.set(heldName, referee.clock);
      }
      // The trigger is the AI weapon's own `weaponTemplate.weaponFire`
      // (`BBPFireInfantery::createFirePlan` 0x085ac240 builds both triggers on
      // the template's +0x44): on `PIAltFire` the bot presses the right
      // button, and what goes off is the FireArms the item carries there, a
      // bayonet's stab (XPack1's `No4Bayonet`, whose AI weapon is the stab).
      const alt = altFireOf(bot, stats);
      // Local mod: what is in his hands, and whether it is up (`BOT_HANDS`).
      // A stab or a throw already under way runs out below either way.
      const hands = handsReady(bot, heldName);
      bot._readyBag = hands && bot._bagRequest?.name === heldName ? heldName : null;
      if (alt) {
        if (stepAltRound(bot, alt, stats, dt)) continue;
        // The stab is held off while the rifle above it reloads or sits out
        // an overheat (ledger FA-11); it takes no round of the rifle's.
        const altReady = !(mag.reloadLeft > 0) && (!heat || heat.canFire);
        if (!bot.isFiring || bot._fireCooldown > 0 || !altReady || !hands) continue;
        pressAlt(bot, alt, stats, dt);
        continue;
      }
      // The right button on an item with nothing there fires nothing.
      if (bot.weaponAi?.weaponFire === 'PIAltFire' && stats) continue;
      // A throw under way: its round is owed and no other press is taken.
      if (stepThrow(bot, mag, stats, dt)) continue;
      if (!bot.isFiring || bot._fireCooldown > 0 || !ready || !hands) continue;
      if (!stats && heldName
          && referee.clock - bot._noData.get(heldName) < BOT_WEAPON_DATA_WAIT) continue;
      // A `fireDelay` weapon (every hand grenade, the Molotov, a satchel)
      // winds up: the press starts the throw and its round leaves when the
      // delay is out (FA-13), as the human's does (hand-fire.js).
      const windUp = throwDelayOf(stats);
      if (windUp > 0) {
        pressThrow(bot, windUp, mag, stats, dt);
        continue;
      }
      if ((referee.tactical || bot.waypoints?.tactical) && bot.firingTarget && !bot.weaponAi?.indirect &&
          !bot.weaponAi?.healing && !clearInfantryShot(bot)) continue;
      fireRound(bot, mag, heat, stats);
    }
  };

  /**
   * Local mod (`BOT_HANDS`): whether the item `name` is up in `bot`'s hands.
   * A change starts the switch (and names the item his body is drawn
   * holding, `heldWeapon`, whatever path changed it); it is up once
   * `BOT_HANDS.seconds` have passed and the page's body holds it. A man just
   * spawned has his first item up.
   */
  function handsReady(bot, name) {
    const now = referee.clock;
    if (bot._hands === undefined) {
      bot._hands = name;
      bot._handsAt = now;
    } else if (bot._hands !== name) {
      bot._hands = name;
      bot._handsAt = now + BOT_HANDS.seconds;
    }
    if (name && bot.heldWeapon !== name) bot.heldWeapon = name;
    if (now < bot._handsAt) return false;
    return env.handsHold ? env.handsHold(bot, name) !== false : true;
  }

  /** Local mod (the commander, INVENTION): a grenade thrown by a man on a
   *  tactical order lands at his target; the enemies on tactical orders
   *  within `GRENADE_FEAR.radius` m of it, on foot, mostly see it coming
   *  (`chance`) and run from it for `seconds` (bot-aim.js `fleeGrenade`).
   *  The owner: they were not afraid of grenades. */
  function warnOfGrenade(bot) {
    const at = bot.targetPosition;
    if (!bot.waypoints?.tactical || !at || !/Grenade/i.test(bot.weaponAi?.name ?? bot.weapons?.[bot.weaponIndex]?.name ?? '')) return;
    const r2 = GRENADE_FEAR.radius * GRENADE_FEAR.radius;
    for (const other of referee.bots) {
      if (other.team === bot.team || other.vehicle || !other.waypoints?.tactical || world()?.armorOf(other.playerId)?.destroyed) continue;
      const p = other.position;
      if (!p) continue;
      const dx = p[0] - at[0], dz = p[2] - at[2];
      if (dx * dx + dz * dz > r2 || Math.random() >= GRENADE_FEAR.chance) continue;
      other._grenadeFlee = { x: at[0], z: at[2], ticks: Math.round(GRENADE_FEAR.seconds * 30) };
      env.onGrenadeWarned?.(other);
    }
  }

  /** Local mod (the commander, INVENTION): every grenade in the world,
   *  thrown by anyone (the human's at his own side too), warns the men on
   *  tactical orders within `GRENADE_FEAR.radius` m of it, once per man
   *  and grenade, on the same odds as `warnOfGrenade`. A grenade is a round
   *  that comes to rest and runs a fuse of at most `fuseMax` s (a mine's or
   *  a charge's runs minutes). The page's rounds only: the simulator flies
   *  none (`warnOfGrenade` warns there). */
  function scanGrenades(w) {
    const shots = w?.guns?.projectiles;
    if (!shots?.length) return;
    const r2 = GRENADE_FEAR.radius * GRENADE_FEAR.radius;
    for (const shot of shots) {
      if (!shot.body || !(shot.ttl <= GRENADE_FEAR.fuseMax) || !(shot.age < shot.ttl)) continue;
      const p = shot.mesh?.position;
      if (!p) continue;
      shot._warned ??= new Set();
      for (const bot of referee.bots) {
        if (shot._warned.has(bot) || bot.vehicle || !bot.waypoints?.tactical || !bot.position) continue;
        const dx = bot.position[0] - p.x, dz = bot.position[2] - p.z;
        if (dx * dx + dz * dz > r2) continue;
        shot._warned.add(bot);
        if (w.armorOf(bot.playerId)?.destroyed || Math.random() >= GRENADE_FEAR.chance) continue;
        bot._grenadeFlee = { x: p.x, z: p.z, ticks: Math.round(Math.min(GRENADE_FEAR.seconds, shot.ttl - shot.age + 0.5) * 30) };
        env.onGrenadeWarned?.(bot);
      }
    }
  }

  /** Local mod (the commander and the fireteams, INVENTION): where a bot
   *  spawns. `FRONT_SPAWN.vehicles` of the time a flag with a free seat
   *  waiting at one of its points (a vehicle parked at the base, to be
   *  taken to the front), `FRONT_SPAWN.front` of the rest the flag nearest
   *  an enemy or neutral flag, else any (the engine's draw). The owner:
   *  most soldiers should spawn closest to the battle. */
  function frontSpawnFlag(flags, team, seatFor) {
    if (seatFor && Math.random() < FRONT_SPAWN.vehicles) {
      const withSeat = flags.filter(f => (f.spawns ?? []).some(sp => seatFor(sp)));
      if (withSeat.length) return withSeat[Math.floor(Math.random() * withSeat.length)];
    }
    if (Math.random() < FRONT_SPAWN.front) {
      const others = world().flags.filter(f => f.position && flagSide(f) !== team && !f.uncapturable);
      if (others.length) {
        let best = null, bestD = Infinity;
        for (const f of flags) {
          if (!f.position) continue;
          const d = Math.min(...others.map(e => Math.hypot(e.position[0] - f.position[0], e.position[2] - f.position[2])));
          if (d < bestD) { bestD = d; best = f; }
        }
        if (best) return best;
      }
    }
    return flags[Math.floor(Math.random() * flags.length)];
  }

  /** A `fireDelay` weapon's wind-up, in seconds, or 0. The exporter files a
   *  FireArms' `fireDelay` under `throw` (bot-barrels.js `botWeaponData`). */
  function throwDelayOf(stats) {
    const d = stats?.throw?.fireDelay;
    return d > 0 ? d : 0;
  }

  /**
   * The press of a `fireDelay` weapon (FA-13): `Fire` with the delay timer
   * running only flags the shot pending, the torso starts its throw now
   * (`env.onWindUp`, the fire clip that pulls the pin and swings), and the
   * round, its report and the fire timer wait the delay out (`stepThrow`).
   * The two timers are counted as the stab's are (`pressAlt`): the press's
   * own tick takes the first tick off the delay. A weapon whose round never
   * leaves (a swap or a death mid-wind-up) throws nothing and spends nothing.
   */
  function pressThrow(bot, delay, mag, stats, dt) {
    bot._fireCooldown = Math.fround(delay);
    bot._throwRound = { left: Math.fround(delay), weapon: bot.weaponAi?.name ?? null };
    env.onWindUp?.(bot, bot.getPosition());
    stepThrow(bot, mag, stats, dt);
  }

  /** The thrown round, once its delay is out; true while it is still owed. */
  function stepThrow(bot, mag, stats, dt) {
    const owed = bot._throwRound;
    if (!owed) return false;
    if (owed.weapon !== (bot.weaponAi?.name ?? null) || world()?.armorOf(bot.playerId)?.destroyed) {
      bot._throwRound = null;
      return false;
    }
    if (dt > 0) owed.left = Math.fround(owed.left - Math.fround(dt));
    if (owed.left > 0) return true;
    bot._throwRound = null;
    if (!mag.canFire) return false;
    fireRound(bot, mag, null, stats, { thrown: true });
    warnOfGrenade(bot);
    // `handleUpdate` runs the fire timer before the delay (fire-timer.js
    // `delayedFireCycle`): the next tick does not count this one down yet.
    bot._fireCooldownFresh = true;
    return false;
  }

  /**
   * One round leaves `bot`'s held weapon: the fire timer, the magazine, the
   * heat, the bots' hearing, the page's report, and the round itself -- a
   * heal, a round the page flies (`env.launchRound`) or the referee's rays.
   * `opts.thrown`: the round of a throw whose torso already moved at the
   * press (`pressThrow`).
   */
  function fireRound(bot, mag, heat, stats, opts = null) {
    const rof = stats?.roundOfFire > 0 ? stats.roundOfFire : BOT_FALLBACK_ROF;
    bot._fireCooldown = firePeriod(rof);
    referee.magazineShot(bot, mag);
    heat?.registerShot(1);
    const at = bot.getPosition();
    roundLeft(bot, at);
    env.onShot?.(bot, at, opts);
    // A healing weapon's round (the MedPack): a friend within its reach and
    // in front of the pack is healed instead of anything being shot.
    if (bot.weaponAi?.healing) {
      // Local mod (features/loading-tips-audit): the pack's budget. Above
      // `int(reloadtime)` units it heals, and a heal spends `int(roundOfFire)`;
      // below that the round goes to the pack's `Fire`, which takes the last.
      if (mag?.pack && !packCanUse(mag.pack, mag.rounds)) {
        mag.rounds = packSpend(mag.rounds, rof);
        return;
      }
      const friend = referee.resolveHeal(bot);
      let healed = friend ? referee.applyHeal(friend, BOT_HEAL_PER_ROUND, bot.playerId) : 0;
      // Local mod (hull-repair.js): no man in front of the wrench, the nearest
      // wounded hull in its reach.
      if (!friend && !(bot.weaponAi?.strength?.Infantry > 0)) healed = referee.repairHull(bot);
      if (healed > 0 && mag?.pack) mag.rounds = packSpend(mag.rounds, rof);
      return;
    }
    // A round the caller flies (`env.launchRound`: the page's rockets and
    // thrown weapons, `bot-rounds.js`) is resolved where it lands -- the
    // direct hit, the splash, a hull -- and billed from there, not here.
    if (env.launchRound?.(bot, stats)) return;
    fireRays(bot, stats, at);
  }

  /**
   * The alternate fire `bot` pulls with the weapon in hand, or null: the
   * item's `c_PIAltFire` FireArms (`bot-barrels.js botWeaponData` `alt`) when
   * its AI weapon fires on `PIAltFire`.
   */
  function altFireOf(bot, stats) {
    return bot.weaponAi?.weaponFire === 'PIAltFire' && stats?.alt ? stats.alt : null;
  }

  /** A round left `bot`'s weapon: the deviation's step, the bot's own shot
   *  clock, and the sound every bot hears inside the weapon's AI radius
   *  (`event_soundEmitter`), which leaves the shooter deaf for 3 s. */
  function roundLeft(bot, at) {
    bot.deviationShot();
    bot.onShot(referee.clock);
    const radius = bot.weaponAi?.soundSphereRadius ?? null;
    for (const other of referee.bots) other.onShotFired(bot.playerId, bot.team, at, referee.clock, radius);
  }

  /**
   * The press of the alternate fire: the report and the thrust as it begins
   * (`env.onStab`, the human's `hand-fire.js` `stepAltFire` plays both on the
   * press), and its round `fireDelay` after (a bayonet's 0.12 s; `FireArms::
   * Fire` runs again when the delay is out). The fire timer is the stab's own
   * cycle, `1 / roundOfFire`, counted from the round (hand-alt-fire.js).
   * `dt` is the press's tick, whose own `handleUpdate` takes the first tick
   * off the delay (`fire-timer.js` `delayTicks`, recorded in the lab).
   */
  function pressAlt(bot, alt, stats, dt) {
    const delay = alt.fireDelay > 0 ? Math.fround(alt.fireDelay) : 0;
    env.onStab?.(bot, bot.getPosition(), alt);
    // The delay and the cycle are two timers, each a whole number of ticks
    // (`fire-timer.js`, GUN-13, FA-13): the round's own timer starts when the
    // delay runs out and `Fire` fires it (`stepAltRound`), not at the press,
    // so a 0.12 s delay (4 ticks, the press's own the first) and a
    // `roundOfFire 1.3` cycle hold the next press for 3 + 24 ticks, each timer
    // rounded up to its own whole ticks. No press is taken while the round is
    // owed, and the magazine's reload waits on the delay as before.
    bot._fireCooldown = delay;
    bot._altRound = { left: delay, weapon: bot.weaponAi?.name ?? null };
    stepAltRound(bot, alt, stats, dt);
  }

  /** The stab's round, once its delay is out; true while it is still owed
   *  (no other press is taken then). A swap or a death drops it. */
  function stepAltRound(bot, alt, stats, dt) {
    const owed = bot._altRound;
    if (!owed) return false;
    if (owed.weapon !== (bot.weaponAi?.name ?? null) || world()?.armorOf(bot.playerId)?.destroyed) {
      bot._altRound = null;
      return false;
    }
    // Counted as `handleUpdate` counts the delay: dt off, stored as a float.
    if (dt > 0) owed.left = Math.fround(owed.left - Math.fround(dt));
    if (owed.left > 0) return true;
    bot._altRound = null;
    bot._fireCooldown = firePeriod(alt.roundOfFire > 0 ? alt.roundOfFire : BOT_FALLBACK_ROF);
    // `handleUpdate` runs the fire timer before the delay (fire-timer.js
    // `delayedFireCycle`): the next tick does not count this one down yet.
    bot._fireCooldownFresh = true;
    const at = bot.getPosition();
    roundLeft(bot, at);
    fireRays(bot, { ...stats, round: alt.round, barrels: alt.barrels, reach: alt.reach }, at);
    return false;
  }

  /**
   * One pull's rays. Every barrel fires its own round down its own turn of
   * the eye's frame and draws its own deviation (`fireBarrel` 0x0828aba0,
   * ledger XHIT-12, XHIT-16; bot-barrels.js): a shotgun's eight pellets, each
   * with the round's full damage. A weapon with one plain barrel keeps the
   * one ray down the eye. A round goes no further than it flies in its life
   * (`stats.reach`, velocity x timeToLive): a knife's 3.3 m.
   */
  function fireRays(bot, stats, at) {
    const eye = bot.aimRay();
    const rays = barrelRays(eye.origin, eye.dir, stats?.barrels) ?? [null];
    const barrels = declaredBarrels(stats?.barrels);
    for (const [barrel, ray] of rays.entries()) {
      const hit = referee.resolveShot(bot, env.roundDamage(stats), null,
                                      (material, distance) => env.roundDamage(stats, material, distance), ray,
                                      deviationIndex(botInputIndex(bot), barrels, barrel), stats?.reach ?? null);
      // The round is an object of its own in the game, and its script
      // sounds where it flies (ledger SND-19, SND-37): a passing crack.
      env.onRound?.(bot, stats, referee.lastRound);
      if (!hit) continue;
      bot.recordHit(hit.targetId);
      env.onHit?.(bot, hit);
      // A round that found a bot damages that bot; the caller bills anyone
      // else (the page's human).
      if (env.damageTarget?.(hit, bot, at)) continue;
      referee.applyDamage(hit.targetId, hit.damage, bot.playerId, at,
                          { weapon: bot.weaponAi?.name ?? bot.kitPrimary ?? null, stamped: true, dist: hit.dist, hit: hit.hit });
    }
  }

  // --- damage ---------------------------------------------------------------

  /**
   * Damage one bot. A seated bot's round lands on his hull (the caller's
   * `damageHull`), except the kill a destroyed hull hands its crew. A killing
   * round parks the bot: `damageLanded` below.
   *
   * `opts`: `via` (the debug log's tag), `weapon`, `shell`, `dist`, and `hit`,
   * the round's meeting with the body (`roundHit`), which becomes his latest
   * collision -- what `soldier-death.js` falls by. A `hit.seated` round met a
   * seated man's drawn body (`bodyAt`), not his hull, so it is his.
   */
  referee.applyDamage = (playerId, damage, attackerId = null, attackerPos = null, opts = {}) => {
    const armor = world()?.armorOf(playerId);
    if (!armor || armor.destroyed) return;
    const bot = botOf(playerId);
    if (opts.hit) armor.lastHit = opts.hit;
    if (bot?.vehicle && !opts.hit?.seated && damage < 1e5
        && env.damageHull?.(bot, damage, { ...opts, attackerId })) return;
    if (env.hardcore && !opts.splash) damage = hardcoreHitDamage(damage, opts.hit, armor.maxHitPoints);
    const lost = armor.damage(damage);
    // Local mod: `raw`, the round's whole damage before his hit points capped
    // it (the gore's overkill, gore.js).
    referee.damageLanded(playerId, lost, attackerId, attackerPos, { ...opts, raw: damage });
  };

  /**
   * A bot's Armor has just lost `lost` HP (already applied, by `applyDamage`
   * or by a splash): log it, raise the incoming-fire event and handle a death.
   */
  referee.damageLanded = (playerId, lost, attackerId = null, attackerPos = null, opts = {}) => {
    const armor = world()?.armorOf(playerId);
    if (!armor) return;
    const bot = botOf(playerId);
    // Local mod (the owner, 2026-11-23; vehicle-damage.js `KILL_CREDIT`): a
    // man who dies of damage nobody dealt (a fall, the wire) within
    // `KILL_CREDIT.seconds` of another player's hit is that player's kill,
    // with the weapon of that hit. The engine printed `is no more`.
    if (lost > 0 && attackerId != null && attackerId !== playerId && !opts.environment) {
      lastHitOn.set(playerId, { ref: referee, id: attackerId, at: referee.clock, weapon: opts.weapon ?? null, splash: !!opts.splash });
    }
    if (armor.destroyed && attackerId == null && KILL_CREDIT.on) {
      const h = lastHitOn.get(playerId);
      if (h && h.ref === referee && referee.clock >= h.at && referee.clock - h.at <= KILL_CREDIT.seconds) {
        attackerId = h.id;
        opts = { ...opts, environment: false, weapon: h.weapon, splash: h.splash, stamped: h.weapon != null, credited: true };
      }
    }
    if (armor.destroyed) lastHitOn.delete(playerId);
    // Local mod: every wound a projectile or a blast gave a bot, before his
    // death is handled (the page's blood and dismemberment, gore.js).
    if (bot && lost > 0 && !opts.environment) env.onWound?.(bot, lost, attackerPos, opts, armor);
    // Local mod: who hurt whom, for the match's assists (match-bonus.js).
    if (lost > 0 && !opts.environment && attackerId != null) env.onDamageDealt?.(playerId, lost, attackerId, armor);
    if (env.debug) {
      const via = opts.via ?? '';
      console.log(`[bots] ${attackerId} hit ${playerId} for ${Math.round(lost * 10) / 10}: ${Math.round(armor.hitPoints * 10) / 10}/${armor.maxHitPoints}`
                  + (armor.destroyed ? ' (killed)' : '') + (via ? ` [${via}]` : ''));
    }
    if (bot) {
      // `event_projectile`: the hit is incoming fire, x10 for having landed.
      // Not for the world's own damage (`opts.environment`: barbed wire),
      // which no projectile delivered and no shooter stands behind.
      if (!opts.environment) {
        const from = attackerPos ?? env.defaultAttackerPos?.() ?? null;
        bot.onIncomingFire(attackerId, from, referee.clock, true, 1);
      }
      if (!armor.destroyed && lost > 0) env.onHurt?.(bot, lost, attackerId);
    }
    if (!armor.destroyed || !bot) return;
    // Read before the leave below stands him up beside the hull: a man killed
    // in his seat dies in it (`BFSoldier::handleDamage`'s first branch).
    const seated = !!bot.vehicle || !!opts.inHull;
    if (bot.vehicle) referee.leaveVehicle(bot, { killed: true });
    bot.died();
    bot._respawnIn = BOT_RESPAWN_DELAY;
    bot._diedAt = referee.clock;
    bot._hands = undefined;   // his next life starts with its first item up
    // Local mod: what killed him, for the doctrines (`botDied`'s second
    // argument): the enemy, a friend, the world (barbed wire: `environment`,
    // even when the page names the last enemy to hit him), or himself. A
    // team that loses men to its own wire or grenades is not pinned down by
    // anyone, and calls nobody to come and die in the same wire.
    const killerSide = attackerId != null && attackerId !== playerId ? (botOf(attackerId)?.team ?? world()?.player?.(attackerId)?.team ?? null) : null;
    const cause = opts.environment ? 'world' : (attackerId == null || attackerId === playerId) ? 'self'
      : (killerSide != null && killerSide === bot.team) ? 'friendly' : 'enemy';
    bot._deathTold = true;
    referee.strategy?.botDied(playerId, { cause, attackerId });
    // Local mod: who has been killing whom, for the tactical bots' target
    // threat (bot-perception.js `killThreat`). Only read, never acted on
    // here: the engine's own bots do not look at it.
    const wk = world();
    if (wk && attackerId != null && attackerId !== playerId) {
      const log = (wk.killLog ??= new Map());
      const times = (log.get(attackerId) ?? []).filter(t => referee.clock - t < KILL_THREAT_WINDOW);
      times.push(referee.clock);
      log.set(attackerId, times);
    }
    env.onDeath?.(bot, attackerId, { ...opts, seated });
  };

  // --- capture ----------------------------------------------------------------

  /**
   * The control points' own law (`controlPointStep`, `ControlPoint::
   * handleFrameUpdate` 0x08283b00) once a frame for every flag the level can
   * lose, over every living player (the human included) whose controlled
   * object is inside its radius. The owner's player on the point keeps it
   * or, with an enemy there too (`loseControlWhenEnemyClose`, set on most
   * vanilla flags), lets it run down to neutral; a neutral point is taken
   * only by one team alone on it. Before, each bot ran its own timer and
   * took the flag from under its defenders: two enemies on one flag traded
   * it every `timeToGetControl` for minutes. `onCapture(bot, flag, prevTeam,
   * takers)` fires for a flag taken (`bot` the taking team's first bot on it,
   * null when only the human was; `takers` every player id of that team
   * inside the radius) and `onNeutralise(bot, flag, prevTeam)` for one
   * lost to neutral. The engine counts only a player with its +0x79 byte set
   * (INFERRED: alive); a dead bot's body no longer counts.
   */
  referee.captureTick = dt => {
    if (!(dt > 0)) return;
    if (env.captureEnabled && !env.captureEnabled()) return;
    const w = world();
    if (!w?.flags?.length) return;
    const botById = new Map(referee.bots.map(b => [b.playerId, b]));
    const players = [];
    for (const [id, p] of w.players ?? []) {
      if (!p?.team || w.armorOf?.(id)?.destroyed) continue;
      const bot = botById.get(id);
      const pos = bot ? bot.getPosition() : playerPosition(p);
      if (pos) players.push({ id, team: p.team, pos, bot });
    }
    for (const flag of w.flags) {
      // A spawn-group row or a carried group is no control point; a point
      // that cannot change team still runs the law (FHR-4).
      if ((flag.uncapturable && flag.controlPointName == null) || !flag.position) continue;
      const r = captureRadius(flag);
      const inside = players.filter(q => {
        const dy = Number.isFinite(q.pos[1]) ? q.pos[1] - flag.position[1] : 0;
        return Math.hypot(q.pos[0] - flag.position[0], dy, q.pos[2] - flag.position[2]) <= r;
      });
      const prevTeam = flag.team ?? 0;
      const ev = controlPointStep(flag, inside.map(q => q.team), dt);
      if (!ev) continue;
      const team = ev.got ?? ev.by;
      const bot = inside.find(q => q.team === team && q.bot)?.bot ?? null;
      // The takers are everyone of the taking team inside the radius at the
      // moment it turned, which is who the page pays the capture score to
      // (INFERRED: the engine's own recipient set is behind a vtable call).
      const takers = inside.filter(q => q.team === team).map(q => q.id);
      if (ev.got) env.onCapture?.(bot, flag, prevTeam, takers);
      else env.onNeutralise?.(bot, flag, prevTeam);
    }
  };

  // --- the enemy tables and the targets' descriptions ------------------------

  /**
   * `SAI::updateStrengths`' input: every occupied unit -- a seated player's
   * seat with its table and class, a soldier on foot with the soldier's --
   * by player id, for the side's security of it (bot-strength.js).
   */
  referee.occupiedUnits = () => {
    const out = [];
    const w = world();
    if (!w) return out;
    const u = units();
    const cands = u ? u.candidates() : [];
    for (const [id, p] of w.players) {
      if (w.armorOf(id)?.destroyed) continue;
      const side = p.team;
      const seat = u?.seatOf(id) ?? null;
      if (seat) {
        const c = (u.seatCandidate?.(seat.vehicleId, seat.seatId)
          ?? cands.find(x => x.vehicleId === seat.vehicleId && x.seatId === seat.seatId))
          ?? cands.find(x => x.vehicleId === seat.vehicleId && x.isRoot) ?? null;
        out.push({ id, side, table: c?.strengths ?? {}, type: c?.strType ?? seat.strType ?? p.vehicleStrType ?? 'LightArmour',
                   template: c?.template ?? null });
      } else if (p.soldier) {
        out.push({ id, side, table: BOT_SOLDIER_TABLE, type: 'Infantry' });
      }
    }
    return out;
  };

  /** What a target is, for `scoreVehicleTargets`: a seated player's hull with
   *  every seat (the units layer's answer), else a soldier. */
  referee.unitInfo = id => {
    const p = world()?.player(id);
    if (!p) return null;
    const info = units()?.seatOf(id) ? units().unitInfo(id) : null;
    if (info) return info;
    return { type: 'Infantry', air: false, table: BOT_SOLDIER_TABLE, maxSpeed: 5, seats: null, enemyManned: false,
             mobile: true, vehicle: false, extents: [0.6, 1.8, 0.6] };
  };

  /**
   * The unit a bot controls, for `orderNormalBot`: its search type (the
   * `setOrderPosition` key), the test of its own search map (the Mobile
   * plug-in's map: Tank0 for a tank, the water maps for a hull afloat, the
   * infantry map on foot), its bounding radius, and whether it is mounted.
   * A car routes on the Tank map, so it tests that one. An aircraft is
   * ordered by `orderAirBot` (strategic.js `_orderAir`), at the area's
   * position over the higher of the ground and the water.
   */
  referee.strategicUnit = id => {
    const bot = botOf(id);
    const m = bot?.vehicle;
    if (!m) {
      return { type: 'Infantery', isWalkable: referee.navGrid ? (x, z) => isWalkable(referee.navGrid, x, z) : null,
               radius: 1.0, mounted: false };
    }
    // The hull's own search type where the level lists them (bot-units.js
    // `typeNav`: a vanilla jeep is a `Tank` unit), else by drive kind.
    const type = m.searchType ? m.searchType : m.kind === 'tank' ? 'Tank' : m.kind === 'ground' ? 'Car'
      : m.kind === 'ship' ? (m.landingCraft ? 'LandingCraft' : 'Boat')
      : m.kind === 'air' ? 'Plane' : 'Infantery';
    const nav = m.nav ?? (m.kind === 'tank' || m.kind === 'ground' ? units()?.vehicleNav() ?? null : null);
    return { type, isWalkable: nav ? (x, z) => isWalkable(nav, x, z) : null, radius: m.radius ?? 1.0, mounted: true,
             air: m.kind === 'air', root: !!m.isRoot, fixed: m.kind === 'gun', groundAt: (x, z) => bot._groundAt(x, z) };
  };

  // --- seating ------------------------------------------------------------------

  /** Seat a bot in `cand`'s seat. Returns true when it sits. */
  referee.enterVehicle = (bot, cand) => {
    const u = units();
    if (!u) return false;
    const mount = u.enter(bot, cand);
    if (!mount) return false;
    const record = world().player(bot.playerId);
    if (record) record.vehicleStrType = cand.strType;
    // `BotMain::decisionMaking` 0x08520742: a bot whose controlled object
    // changed tells its SAI (`setBotHasChangedEquipment` -> `handleChangingBot`
    // 0x08631450), which drops its assignment and frees it for a fresh order.
    referee.strategy?.botChangedUnit(bot.playerId);
    bot.mount(mount, referee.clock);
    u.invalidate?.();
    env.onMounted?.(bot, cand, mount);
    return true;
  };

  /** Unseat a bot: the seat goes back to its hull, the soldier steps out
   *  beside it, and the controller is told. */
  referee.leaveVehicle = (bot, { killed = false, silent = false } = {}) => {
    const m = bot.vehicle;
    if (!m) return;
    const w = world();
    // Local mod: what a flying hull is doing, read before the seat is given
    // back (its drive keeps integrating the live vector): a bot leaving it
    // high up bails out with its speed, as the player does.
    const hv = !killed && m.kind === 'air' ? m.hullVelocity?.() : null;
    const air = hv ? { vx: hv.x, vy: hv.y, vz: hv.z,
                       owner: w.collider?.statics?.ownerOf?.(m.occupancy?.root ?? m.node) ?? -1 } : null;
    const p = units()?.leave(bot) ?? { x: bot.position[0], y: bot.position[1], z: bot.position[2] };
    const record = w.player(bot.playerId);
    if (record) { record.vehicleStrType = null; record.position = null; }
    const soldier = record?.soldier;
    // The hull's heading, read while he still holds the seat.
    const f = bot._vehicleForward();
    if (soldier) {
      // Out where the seat says (`setSoldierExitLocation`, `units.leave`), as
      // the human steps out; without one, through the side: re-spawned beside
      // the hull (its position is the body's, `Soldier.spawn` is the
      // placement API). The side step put a soldier leaving Bocage's Allied
      // AA gun inside its sandbag ring, where the route out crossed the bags.
      const x = p.exit ? p.exit.x : p.x + f[1] * BOT_EXIT_OFFSET, z = p.exit ? p.exit.z : p.z - f[0] * BOT_EXIT_OFFSET;
      // At the exit's own height, lifted only onto ground above it; `spawn`'s
      // settle then stands him on whatever is underneath, the hull he left
      // included. Snapping to `groundAt` alone missed that hull: it answers
      // terrain, sea and static decks, so a beached landing craft's
      // passengers, whose exits are on its floor, came out on the sand under
      // the bow, boxed in by the hull and the ramp.
      const exitY = p.exit?.y ?? p.y;
      const terrain = air ? w.collider?.surfaceHeight?.(x, z) : NaN;
      if (air && Number.isFinite(terrain) && exitY - terrain > BAIL_OUT_HEIGHT) {
        // Out of a flying plane: falling with its speed and through its
        // airframe for a while (`Soldier.bailOut`, vehicle-entry.js), not
        // stood on whatever `spawn`'s floor probe finds under the door,
        // which was the plane itself. His chute opens on its own
        // (world-soldier-tick.js).
        soldier.bailOut(x, exitY, z, p.exit ? p.exit.yaw : Math.atan2(f[0], f[1]),
          air.vx, air.vy, air.vz, { hull: air.owner, hullGrace: BAIL_OUT_HULL_GRACE });
      } else {
        const y = env.groundAt(x, z, exitY + 3);
        const yy = Number.isFinite(y) ? Math.max(y + 0.05, exitY) : exitY;
        soldier.spawn(x, yy, z, p.exit ? p.exit.yaw : Math.atan2(f[0], f[1]));
      }
      bot.setPosition(soldier.x, soldier.y, soldier.z);
    }
    bot.dismount(referee.clock);
    // Out of a landing craft's hold, over the bow before anything else
    // (doctrine-landing.js `disembarkPath`, bot-route.js `steerToward`).
    const path = soldier && !killed && LANDING_CRAFT_RE.test(m.template ?? '')
      ? disembarkPath(w.collider, soldier.x, soldier.y, soldier.z, p.x, p.z, f[0], f[1])
      : null;
    bot._disembark = path ? { points: path, until: referee.clock + DISEMBARK.timeout, arrive: DISEMBARK.arrive } : null;
    referee.strategy?.botChangedUnit(bot.playerId);
    units()?.invalidate?.();
    env.onDismounted?.(bot, m, { killed, silent });
  };

  /** `BBPChangeTeleport`: the seat-select key moves the bot within the hull.
   *  The hull does not move and nobody steps out; the controller is told it
   *  left one unit and took another, as the engine's controlled object
   *  changes. */
  referee.switchSeat = (bot, cand) => {
    const u = units();
    const mount = u?.switchSeat(bot, cand);
    if (!mount) return false;
    bot.dismount(referee.clock);
    const record = world().player(bot.playerId);
    if (record) record.vehicleStrType = cand.strType;
    referee.strategy?.botChangedUnit(bot.playerId);
    bot.mount(mount, referee.clock);
    u.invalidate?.();
    env.onSeatSwitched?.(bot, cand, mount);
    return true;
  };

  /** Per tick: seat the bots that asked, unseat the ones that asked or whose
   *  hull is gone (the engine kills a destroyed hull's occupants). */
  /**
   * Local mod: a driven ground hull hurts a man on foot it runs into: inside
   * its box (+ `RUN_OVER.margin` m round it, its own frame, its height) and
   * coming at him faster than `RUN_OVER.speed` m/s, he takes
   * `(v - speed) / span` of his hit points (at least `floor`, at most
   * `cap`), once every `RUN_OVER.every` s per hull and man, from its driver:
   * friend or foe. The engine's soldier branch subtracts 8 m/s before any
   * damage (crash-damage.js `soldierCollisionDamage`, wired to nothing
   * here), so the tanks of a town fight drove through men unharmed (the
   * owner). The human takes it on his own armour, as the wire's.
   */
  const runOverAt = new Map();
  referee.runOverTick = (dt) => {
    const u = units();
    const w = world();
    if (!u || !w || !(dt > 0)) return;
    const now = referee.clock;
    const hulls = [];
    for (const c of u.candidates()) {
      // Local mod: an aircraft too, in the air or rolling (the owner: "they
      // should kill people if you drive over soft targets, in flight and on
      // ground"), by its full 3D speed.
      const air = c.kind === 'air';
      if (!c.drives || !c.occupiedBy || !c.localBox || !(c.kind === 'tank' || c.kind === 'ground' || air)) continue;
      // The drive's own state: the candidate's position comes off a scene
      // node that is not moved every tick, and differencing it read hulls at
      // 20..120 m/s that were crawling.
      const st = w.players.get(c.occupiedBy)?.vehicle?.state;
      const v = st?.velocity, sp = st?.position, q = st?.orientation ?? c.node?.quaternion ?? null;
      if (!v || !sp) continue;
      if ((air ? Math.hypot(v.x, v.y, v.z) : Math.hypot(v.x, v.z)) < RUN_OVER.speed) continue;
      const b = c.localBox;
      const reach = Math.max(10, Math.hypot(b.max[0] - b.min[0], b.max[2] - b.min[2]) * 0.6);
      // The hull's collision owner: a man who just bailed out of it passes
      // through it (`SoldierBody.ignoreHull`), and is not run over by it
      // either (local mod: every paratrooper out of a piloted C-47 died at
      // the door).
      const owner = air ? (w.collider?.statics?.ownerOf?.(c.node) ?? -1) : -1;
      hulls.push({ c, air, owner, vx: v.x, vy: v.y, vz: v.z, q, pos: [sp.x, sp.y, sp.z], reach2: reach * reach });
    }
    if (!hulls.length) return;
    for (const [id, p] of w.players) {
      if (!p?.soldier || p.occupancy || p.vehicle) continue;
      const armor = w.armorOf(id);
      if (!armor || armor.destroyed || !(armor.maxHitPoints > 0)) continue;
      const sx = p.soldier.x, sy = p.soldier.y, sz = p.soldier.z;
      for (const h of hulls) {
        const c = h.c, b = c.localBox;
        const dx = sx - h.pos[0], dy = sy - h.pos[1], dz = sz - h.pos[2];
        if (dx * dx + dz * dz > h.reach2) continue;
        if (h.owner >= 0 && p.soldier.body?.ignoreOwner === h.owner) continue;
        // Into the hull's frame: the inverse of its rotation.
        let lx = dx, ly = dy, lz = dz;
        if (h.q) {
          const q = h.q, ix = -q.x, iy = -q.y, iz = -q.z, qw = q.w;
          const tx = 2 * (iy * lz - iz * ly), ty = 2 * (iz * lx - ix * lz), tz = 2 * (ix * ly - iy * lx);
          lx = dx + qw * tx + (iy * tz - iz * ty); ly = dy + qw * ty + (iz * tx - ix * tz); lz = dz + qw * tz + (ix * ty - iy * tx);
        }
        const m = RUN_OVER.margin;
        if (lx < b.min[0] - m || lx > b.max[0] + m || lz < b.min[2] - m || lz > b.max[2] + m) continue;
        if (ly < b.min[1] - 1.0 || ly > b.max[1]) continue;
        const n = Math.hypot(dx, dz) || 1;
        // A plane inside whose box a man stands has hit him whichever way it
        // was going: its speed, not its closing along the ground.
        const along = h.air ? Math.hypot(h.vx, h.vy, h.vz) : (h.vx * dx + h.vz * dz) / n;
        if (along < RUN_OVER.speed) continue;
        const key = `${c.vehicleId}|${id}`;
        if (now - (runOverAt.get(key) ?? -Infinity) < RUN_OVER.every) continue;
        runOverAt.set(key, now);
        const share = Math.min(RUN_OVER.cap, Math.max(RUN_OVER.floor, (along - RUN_OVER.speed) / RUN_OVER.span));
        const damage = share * armor.maxHitPoints;
        RUN_OVER.hits++;
        if (botOf(id)) referee.applyDamage(id, damage, c.occupiedBy, h.pos, { via: 'roadkill', weapon: c.template, roadkill: true });
        else armor.damage(damage);
      }
    }
    if (runOverAt.size > 4096) for (const [k, t] of runOverAt) if (now - t > RUN_OVER.every) runOverAt.delete(k);
  };

  referee.vehicleTick = () => {
    const u = units();
    if (!u) return;
    u.tick?.();
    const cands = u.candidates();
    for (const bot of referee.bots) {
      bot.vehicleCandidates = cands;
      if (bot.vehicle) {
        const m = bot.vehicle;
        if (u.destroyed(bot)) {
          const attacker = u.attackerOf?.(bot) ?? null;
          // The crew's kill is scored on the lethal call, so it carries that
          // call's weapon (and its splash) -- never the attacker's held one.
          // A killer whose weapon nothing named gets the stamp-less line.
          const how = attacker != null ? (u.killedWithOf?.(bot) ?? { weapon: null, splash: false }) : null;
          referee.leaveVehicle(bot, { killed: true });
          // `inHull`: he dies with the hull, as the engine's crew does (local
          // mod, the owner: no limbs and blood thrown out of a landing craft
          // blown up full of men). Unseated by now, he would die on foot.
          referee.applyDamage(bot.playerId, 1e6, attacker, null,
            { via: m.template ? `hull ${m.template}` : '', inHull: true, ...(how ? { weapon: how.weapon, splash: how.splash, stamped: true } : {}) });
          continue;
        }
        if (bot.exitRequest) {
          bot.exitRequest = false;
          referee.leaveVehicle(bot);
        } else if (bot.switchRequest) {
          const req = bot.switchRequest;
          bot.switchRequest = null;
          // A door-less seat too (the artillery driver's, bot-units.js
          // `doorless`): the swap is `enterVehicle`, which tests no door.
          const cand = u.seatCandidate?.(req.vehicleId, req.seatId)
            ?? cands.find(c => c.vehicleId === req.vehicleId && c.seatId === req.seatId);
          if (cand && !cand.occupiedBy && cand.vehicleId === m.vehicleId && referee.switchSeat(bot, cand)) {
            if (env.debug) console.log(`[bots] ${bot.playerId} switches to seat ${cand.seatId} of the ${cand.template}`);
          }
        }
        continue;
      }
      const req = bot.enterRequest;
      if (!req) continue;
      bot.enterRequest = null;
      const cand = cands.find(c => c.id === req.vehicleId);
      if (cand && !cand.occupiedBy) referee.enterVehicle(bot, cand);
    }
  };

  return referee;
}

// Interleave the two sides so spawn order and AI slots stay distributed.
// At half strength this preserves the original friendly-first alternation.
export function matchBotTeams(count, friendly, percent) {
  const share = percent == null || percent === '' || !Number.isFinite(+percent) ? 50 : Math.max(0, Math.min(100, +percent));
  const own = Math.round(count * share / 100);
  return Array.from({length:count}, (_, i) =>
    Math.round((i+1)*own/count) > Math.round(i*own/count) ? friendly : 3-friendly);
}
