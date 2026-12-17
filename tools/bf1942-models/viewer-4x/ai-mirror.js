// Local mod (features/bot-ai-worker): the world as the bots' AI reads it,
// packed on the page after each world tick and laid on a mirror in the
// worker, where the bots think.
//
// What a bot reads of the world is short (`sim/ai-reads.mjs`): the player
// records (team, soldier pose, occupancy, a hull's drive state), armour,
// a hull's hit points, the flags, the kill log, the level's extras and the
// collider (ai-transfer.js). What it writes is its input word
// (`setInput`), collected here for the page to apply before its next tick.
//
// `packWorld(world, nodeId)` on the page: plain arrays, structured-clonable.
// `MirrorWorld` in the worker: `apply(pack)` each tick; the objects it hands
// out keep their identity from tick to tick (a player's record, a flag, a
// hull's node stub), as the page's do, so the AI's own caches and identity
// tests hold. `nodeId(node)` names a scene node across the boundary
// (Object3D.id); the mirror's stand-in for it is `{ id, name }`, one per id.

import * as THREE from './vendor/three.module.js';

/** Fields of a soldier the AI reads, in pack order. */
const SOLDIER = ['x', 'y', 'z', 'yaw', 'pitch', 'speed', 'stance', 'blocked', 'travelSpeed'];

/** A hull node's collision owner on the page (`CollisionIndex.ownerOf`, a
 *  linear search, so asked once a node). */
const ownerCache = new WeakMap();
function ownerOfNode(world, node) {
  if (!node) return -1;
  let o = ownerCache.get(node);
  if (o === undefined) {
    o = world.collider?.statics?.ownerOf?.(node) ?? -1;
    // Kept once found: a pad's hull is given its owner after it appears
    // (`addOwner`), so a miss is asked again.
    if (o >= 0) ownerCache.set(node, o);
  }
  return o;
}

/** One tick of the world, packed. */
const specSize = v => (v == null ? null : Array.isArray(v) ? [v[0], v[1], v[2]] : [v.x, v.y, v.z]);

export function packWorld(world, nodeId = n => n?.id ?? null) {
  const players = [];
  for (const p of world.players.values()) {
    const s = p.soldier;
    const cn = s?.body?.contactNormal;
    const st = p.vehicle?.state;
    const armor = world.armorOf?.(p.id);
    const dmg = p.occupancy?.root ? world.occupiedDamageable?.(p.id) : null;
    players.push([
      p.id, p.team ?? null, p.kind ?? null, p.flag?.name ?? null,
      p.position ? [p.position[0], p.position[1], p.position[2]] : null,
      p.occupancy?.root ? nodeId(p.occupancy.root) : null,
      p.occupancy?.root ? [String(p.occupancy.root.name ?? ''), ownerOfNode(world, p.occupancy.root)] : null,
      st ? [st.position.x, st.position.y, st.position.z,
            st.orientation.x, st.orientation.y, st.orientation.z, st.orientation.w,
            st.velocity.x, st.velocity.y, st.velocity.z,
            st.angularVelocity?.x ?? 0, st.angularVelocity?.y ?? 0, st.angularVelocity?.z ?? 0] : null,
      s ? [...SOLDIER.map(k => s[k]), cn ? cn.x : 0, cn ? cn.y : 1, cn ? cn.z : 0, cn ? 1 : 0,
           // The body's velocity (bot-perception.js `chooseFiringTarget` leads by it).
           ...(s.body?.body?.velocity ? [s.body.body.velocity.x, s.body.body.velocity.y, s.body.body.velocity.z, 1] : [0, 0, 0, 0])] : null,
      armor ? [armor.destroyed, armor.hitPoints, armor.maxHitPoints] : null,
      dmg ? [dmg.hitPoints, dmg.maxHitPoints] : null,
      // The referee's note of a seated player's unit type (bot-perception.js `unitInfo`).
      p.vehicleStrType ?? null,
      // What his hull is, for a target's shape (bot-aim.js `targetShape`:
      // an aircraft is led as one, and sized by its drive's box).
      p.occupancy?.rootKind ?? null,
      specSize(p.vehicle?.spec?.size),
      // ...and its drive's class (bot-plans.js leads an `Aircraft` as a man would).
      p.vehicle?.constructor?.name ?? null,
    ]);
  }
  const flags = world.flags.map(f => {
    const o = {};
    for (const k of Object.keys(f)) {
      const v = f[k];
      if (typeof v === 'function' || (v && typeof v === 'object' && (v.isObject3D || v.isMaterial))) continue;
      o[k] = v;
    }
    return o;
  });
  const killLog = world.killLog ? [...world.killLog].map(([id, times]) => [id, times.slice()]) : null;
  return { players, flags, killLog };
}

export class MirrorWorld {
  constructor({ extras = null, collider = null } = {}) {
    this.extras = extras;
    this.collider = collider;
    this.players = new Map();
    this.flags = [];
    this.killLog = null;
    /** The rounds in flight and their hits (`applyGuns`); null on a page with no guns. */
    this.guns = null;
    /** botId -> { serial, rec }: the mounted bots' hulls (`applyMounts`). */
    this.mounts = new Map();
    /** id -> { input, look }: what the bots wrote this pass (`setInput`). */
    this.inputs = new Map();
    this._armor = new Map();
    this._damageable = new Map();
    this._nodes = new Map();
  }

  /** The stand-in for a scene node, one per id: its name and its collision
   *  owner (`statics.ownerOf` of a stand-in reads it, ai-transfer.js). */
  node(id, name = '', owner = -1) {
    if (id == null) return null;
    let n = this._nodes.get(id);
    if (!n) this._nodes.set(id, n = { id, name, owner, isMirrorNode: true });
    else if (owner !== -1) n.owner = owner;
    return n;
  }

  apply(pack) {
    const seen = new Set();
    for (const [id, team, kind, flag, pos, rootId, rootInfo, st, s, armor, dmg, strType, rootKind, size, driveClass] of pack.players) {
      seen.add(id);
      let p = this.players.get(id);
      if (!p) this.players.set(id, p = { id });
      p.team = team;
      if (kind != null) p.kind = kind; else delete p.kind;
      if (strType != null) p.vehicleStrType = strType; else delete p.vehicleStrType;
      p.flag = flag;
      if (pos) { if (!p.position) p.position = [0, 0, 0]; p.position[0] = pos[0]; p.position[1] = pos[1]; p.position[2] = pos[2]; }
      else p.position = null;
      if (rootId != null) {
        if (!p.occupancy) p.occupancy = { root: null };
        p.occupancy.root = this.node(rootId, rootInfo?.[0] ?? '', rootInfo?.[1] ?? -1);
        if (rootKind != null) p.occupancy.rootKind = rootKind; else delete p.occupancy.rootKind;
      } else p.occupancy = null;
      if (st) {
        const v = p.vehicle ??= { state: { position: new THREE.Vector3(), orientation: new THREE.Quaternion(),
                                           velocity: new THREE.Vector3(), angularVelocity: new THREE.Vector3() } };
        v.state.position.set(st[0], st[1], st[2]);
        v.state.orientation.set(st[3], st[4], st[5], st[6]);
        v.state.velocity.set(st[7], st[8], st[9]);
        v.state.angularVelocity.set(st[10], st[11], st[12]);
        if (size) v.spec = { size }; else delete v.spec;
        if (v.constructor?.name !== driveClass) {
          Object.defineProperty(v, 'constructor', { value: { name: driveClass }, configurable: true, writable: true, enumerable: false });
        }
      } else p.vehicle = null;
      if (s) {
        const so = p.soldier ??= { body: { contactNormal: null } };
        for (let i = 0; i < SOLDIER.length; i++) so[SOLDIER[i]] = s[i];
        const k = SOLDIER.length;
        if (s[k + 3]) {
          const cn = so.body.contactNormal ??= { x: 0, y: 1, z: 0 };
          cn.x = s[k]; cn.y = s[k + 1]; cn.z = s[k + 2];
        } else so.body.contactNormal = null;
        if (s[k + 7]) {
          const v = (so.body.body ??= { velocity: { x: 0, y: 0, z: 0 } }).velocity;
          v.x = s[k + 4]; v.y = s[k + 5]; v.z = s[k + 6];
        } else so.body.body = null;
      } else p.soldier = null;
      if (armor) {
        const a = this._armor.get(id) ?? { destroyed: false, hitPoints: 0, maxHitPoints: 0 };
        a.destroyed = armor[0]; a.hitPoints = armor[1]; a.maxHitPoints = armor[2];
        this._armor.set(id, a);
      } else this._armor.delete(id);
      if (dmg) {
        const d = this._damageable.get(id) ?? { hitPoints: 0, maxHitPoints: 0 };
        d.hitPoints = dmg[0]; d.maxHitPoints = dmg[1];
        this._damageable.set(id, d);
      } else this._damageable.delete(id);
    }
    for (const id of [...this.players.keys()]) if (!seen.has(id)) { this.players.delete(id); this._armor.delete(id); }
    // The page's order, exactly: the AI walks `players` in it and spends its
    // sensing budget in that order. A record the page took out and put back
    // (a mount, a respawn) goes to the end of the page's map.
    let k = 0, same = true;
    for (const id of this.players.keys()) { if (pack.players[k++]?.[0] !== id) { same = false; break; } }
    if (!same) {
      const byId = new Map(this.players);
      this.players.clear();
      for (const row of pack.players) this.players.set(row[0], byId.get(row[0]));
    }
    // Flags in place: the strategy keeps references to them.
    pack.flags.forEach((f, i) => {
      const o = this.flags[i] ?? (this.flags[i] = {});
      Object.assign(o, f);
    });
    this.flags.length = pack.flags.length;
    this.killLog = pack.killLog ? new Map(pack.killLog) : null;
  }

  player(id) { return this.players.get(id) ?? null; }
  /** A gun group's fire state, as its mount's pack carried it (`packGroup`). */
  fireStateFor(node) { return node?.__fire ?? { hasHeat: false, heat: 0 }; }
  armorOf(id) { return this._armor.get(id) ?? null; }
  occupiedDamageable(id) { return this._damageable.get(id) ?? null; }

  /** A bot's word for the next tick, kept for the page. */
  setInput(id, input, look) {
    const entry = { input: { ...input }, look: look ? { x: look.x ?? 0, y: look.y ?? 0 } : null };
    this.inputs.set(id, entry);
    // The word as the world holds it until its step (`pending`): a plan that
    // holds a channel the word does not carry writes it there afterwards
    // (bot-plans.js `writeHeldChannels`: a landing craft's ramp).
    const p = this.players.get(id);
    if (p) p.pending = { input: entry.input, lookX: entry.look?.x ?? 0, lookY: entry.look?.y ?? 0 };
  }

  /** The words of this pass, handed over and cleared. */
  takeInputs() {
    const out = [...this.inputs].map(([id, e]) => {
      const pending = this.players.get(id)?.pending;
      return [id, pending && pending.input !== e.input ? { input: pending.input, look: e.look } : e];
    });
    this.inputs.clear();
    return out;
  }
}

/**
 * The mirror behind a guard that throws on any member it does not have:
 * the check that the mirror covers everything the AI asks of a world.
 */
export function strictMirror(mirror, onMissing = (k) => { throw new Error(`MirrorWorld has no "${k}"`); }) {
  return new Proxy(mirror, {
    get(t, k, r) {
      if (typeof k === 'symbol' || k in t) return Reflect.get(t, k, t);
      if (k === 'then' || k === 'toJSON') return undefined;
      return onMissing(k);
    },
  });
}

// ---- a mounted bot's hull (stage 1c) ------------------------------------------
//
// `bot-units.js` `mountRecord` hands the bot fixed data and live views of the
// hull: the drive's state, the node's matrix, the seat's camera and turret,
// its gun groups (muzzle and camera nodes, the aim ray), whoever drives. The
// page packs them each tick (`packMount`); the worker's record
// (`MirrorWorld.mountOf`) answers the same members, its functions returning
// what the page computed.

/** A plain, clonable copy: no functions, no scene nodes, no cycles. An
 *  object met twice down different branches is copied twice (a candidate's
 *  `strengths` is also each seat's `table`); only one met again inside
 *  itself is left out. */
export function plain(v, depth = 0, path = new Set(), memo = new Map()) {
  if (v === null || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
  if (ArrayBuffer.isView(v)) return v.slice();
  if (v.isObject3D || v.isMaterial || v.isBufferGeometry) return undefined;
  if (path.has(v) || depth > 8) return undefined;
  // An object met again down another branch is the same copy (a candidate's
  // `strengths` is also each of its seats' `table`): the message keeps it
  // shared, as the page has it, and carries it once.
  if (memo.has(v)) return memo.get(v);
  path.add(v);
  let out;
  if (Array.isArray(v)) out = v.map(x => plain(x, depth + 1, path, memo));
  else if (v instanceof Map) out = new Map([...v].map(([k, x]) => [k, plain(x, depth + 1, path, memo)]));
  else if (v instanceof Set) out = new Set([...v].map(x => plain(x, depth + 1, path, memo)));
  else {
    out = {};
    for (const k of Object.keys(v)) {
      const x = plain(v[k], depth + 1, path, memo);
      if (x !== undefined) out[k] = x;
    }
  }
  path.delete(v);
  memo.set(v, out);
  return out;
}

const MOUNT_FIXED = ['id', 'vehicleId', 'kind', 'seatId', 'drives', 'seats', 'isRoot', 'turnRadius', 'strType', 'radius',
  'maxSpeed', 'hullMaxSpeed', 'aiMaxSpeed', 'weapons', 'template', 'antiAircraft', 'controlInfo', 'equipmentType', 'gunSeat',
  'isTurnable', 'landingCraft', 'searchType', 'carrier', 'naval'];

const elementsOf = n => (n?.matrixWorld ? Array.from(n.matrixWorld.elements) : null);
const v3 = v => (v ? [v.x ?? v[0] ?? 0, v.y ?? v[1] ?? 0, v.z ?? v[2] ?? 0] : null);

function packGroup(g, world = null) {
  if (!g) return null;
  // The group's heat (`world.fireStateFor(node)`: `hasHeat`, `heat`, what
  // bot-plans.js `weaponHeatOf` reads).
  const fs = g.node && world?.fireStateFor ? world.fireStateFor(g.node) : null;
  g.node?.updateWorldMatrix?.(true, false);
  const muzzle = g.muzzles?.[0] ?? null;
  muzzle?.updateWorldMatrix?.(true, false);
  let ray = null;
  if (g.cameraNode && typeof g.aimRay === 'function') {
    const r = g.aimRay(muzzle ?? g.node);
    if (r) ray = [v3(r.origin), v3(r.dir)];
  }
  return { stats: plain(g.stats), input: g.input ?? null, aircraft: plain(g.aircraft), boundingRadius: g.boundingRadius ?? null,
           // The gun's name (ballistics.js `aircraftRoundLaw` picks an
           // aircraft gun's muzzle speed by it).
           weapon: String(g.weapon ?? g.node?.userData?.name ?? g.node?.name ?? ''),
           node: elementsOf(g.node), muzzle: elementsOf(muzzle), cam: !!g.cameraNode, ray,
           fire: fs ? [!!fs.hasHeat, fs.heat ?? 0] : null };
}

/** A mounted bot's record (`m`, `bot.vehicle`) as one tick of data. `navKey`
 *  names its nav map (the worker resolves it to its own). */
export function packMount(m, navKey = null, world = null, { fixed: withFixed = true } = {}) {
  if (!m) return null;
  // The record's fixed part, once a mount (the brain keeps it on its record).
  let fixed = null;
  if (withFixed) {
    fixed = {};
    const memo = new Map();
    for (const k of MOUNT_FIXED) if (k in m) fixed[k] = plain(m[k], 0, new Set(), memo);
  }
  const st = m.drive?.state;
  const seat = m.occupancy;
  const t = seat?.turret;
  const cam = seat?.seatInfo?.(seat.seatId)?.camera ?? null;
  cam?.updateWorldMatrix?.(true, false);
  m.node?.updateWorldMatrix?.(true, false);
  return {
    fixed, navKey,
    drive: m.drive ? { hovers: m.drive.hovers ?? null, engineLaw: plain(m.drive.engineLaw) ?? null, aiPhysics: m.drive.aiPhysics,
                       state: st ? [st.position.x, st.position.y, st.position.z,
                                    st.orientation.x, st.orientation.y, st.orientation.z, st.orientation.w,
                                    st.velocity.x, st.velocity.y, st.velocity.z,
                                    st.angularVelocity?.x ?? 0, st.angularVelocity?.y ?? 0, st.angularVelocity?.z ?? 0] : null } : null,
    node: elementsOf(m.node),
    // Its name, for the page's and the runner's labels, and its id: one
    // stand-in per scene node, as the page has one node per hull.
    nodeName: m.node ? String(m.node.name ?? '') : null,
    nodeId: m.node?.id ?? null,
    // The hull's collision owner: its own sight rays and sweeps skip it
    // (bot-perception.js `selfOwner`, `statics.ownerOf` of the node).
    owner: world && m.node ? ownerOfNode(world, m.node) : -1,
    hv: v3(m.hullVelocity?.()),
    driver: m.driverOf?.() ?? null,
    gunHeld: !!m.gunSeatHeld?.(),
    seat: seat ? {
      seatId: seat.seatId ?? null, cam: elementsOf(cam),
      turret: t ? { axes: t.axes ? t.axes.map(a => ({ axisName: a.axisName })) : null,
                    yawLimits: t.yawLimitsRadians?.() ?? null, yaw: t.turretYawRadians?.() ?? 0,
                    heading: t.headingRadians?.() ?? 0, elevation: t.elevationRadians?.() ?? null } : null,
    } : null,
    groups: (m.groups ?? []).map(g => packGroup(g, world)),
    manned: (m.manned ?? []).map(g => packGroup(g, world)),
    // A self-propelled gun's gun seat, whoever holds it (`gunGroups()`: the
    // driver aims and ranges by its gun, bot-aim.js `gunSeatGun`).
    gunGroups: (() => {
      const gg = m.gunGroups?.();
      return gg ? { driven: (gg.driven ?? []).map(g => packGroup(g, world)), manned: (gg.manned ?? []).map(g => packGroup(g, world)) } : null;
    })(),
  };
}

const matrixNode = () => ({ matrixWorld: { elements: new Float64Array(16) } });
function setMatrix(n, e) { if (n && e) n.matrixWorld.elements.set(e); return n; }

function mirrorGroup(rec, p) {
  rec.stats = p.stats;
  rec.weapon = p.weapon;
  rec.input = p.input;
  rec.aircraft = p.aircraft;
  rec.boundingRadius = p.boundingRadius;
  rec.node = p.node ? setMatrix(rec.node ?? matrixNode(), p.node) : null;
  if (rec.node) rec.node.__fire = p.fire ? { hasHeat: p.fire[0], heat: p.fire[1] } : null;
  if (p.muzzle) { rec.muzzles = rec.muzzles?.length ? rec.muzzles : [matrixNode()]; setMatrix(rec.muzzles[0], p.muzzle); }
  else rec.muzzles = [];
  rec.cameraNode = p.cam ? (rec.cameraNode ?? {}) : null;
  rec._ray = p.ray ? { origin: { x: p.ray[0][0], y: p.ray[0][1], z: p.ray[0][2] }, dir: { x: p.ray[1][0], y: p.ray[1][1], z: p.ray[1][2] } } : null;
  rec.aimRay ??= () => rec._ray;
  return rec;
}

/** Lay `packMount` on a mirror record, keeping its identity and the AI's own
 *  fields on it (`_gunWeapons`). `events` collects what the AI writes that
 *  the page must do (`drive.aiPhysics`). */
export function applyMount(rec, p, { navOf = null, events = null, botId = null, nodeOf = null } = {}) {
  if (p.fixed) Object.assign(rec, p.fixed);
  rec.nav = navOf ? navOf(p.navKey) : null;
  if (p.drive) {
    const d = rec.drive ??= { state: null };
    d.hovers = p.drive.hovers;
    d.engineLaw = p.drive.engineLaw;
    if (!('aiPhysics' in d)) {
      let v = p.drive.aiPhysics;
      Object.defineProperty(d, 'aiPhysics', {
        get: () => v,
        set: (x) => { v = x; events?.push(['aiPhysics', botId, x]); },
        enumerable: true,
      });
    }
    if (p.drive.state) {
      const s = d.state ??= { position: new THREE.Vector3(), orientation: new THREE.Quaternion(),
                              velocity: new THREE.Vector3(), angularVelocity: new THREE.Vector3() };
      const a = p.drive.state;
      s.position.set(a[0], a[1], a[2]); s.orientation.set(a[3], a[4], a[5], a[6]);
      s.velocity.set(a[7], a[8], a[9]); s.angularVelocity.set(a[10], a[11], a[12]);
    } else d.state = null;
  } else rec.drive = null;
  const shared = p.node && nodeOf && p.nodeId != null ? nodeOf(p.nodeId, p.nodeName ?? '') : null;
  if (shared && !shared.matrixWorld) shared.matrixWorld = { elements: new Float64Array(16) };
  rec.node = p.node ? setMatrix(shared ?? rec.node ?? matrixNode(), p.node) : null;
  if (rec.node) { rec.node.owner = p.owner ?? -1; rec.node.name = p.nodeName ?? ''; }
  rec._hv = p.hv ? { x: p.hv[0], y: p.hv[1], z: p.hv[2] } : null;
  rec.hullVelocity ??= () => rec._hv;
  rec._driver = p.driver;
  rec.driverOf ??= () => rec._driver;
  rec._gunHeld = p.gunHeld;
  rec.gunSeatHeld ??= () => rec._gunHeld;
  if (p.seat) {
    const o = rec.occupancy ??= {};
    o.seatId = p.seat.seatId;
    o._cam = p.seat.cam ? setMatrix(o._cam ?? matrixNode(), p.seat.cam) : null;
    o.seatInfo ??= () => ({ camera: o._cam });
    if (p.seat.turret) {
      const t = o.turret ??= {};
      t.axes = p.seat.turret.axes;
      t._p = p.seat.turret;
      t.yawLimitsRadians ??= () => t._p.yawLimits;
      t.turretYawRadians ??= () => t._p.yaw;
      t.headingRadians ??= () => t._p.heading;
      t.elevationRadians ??= () => t._p.elevation;
    } else o.turret = null;
  } else rec.occupancy = null;
  const list = (key, packs) => {
    const arr = rec[`_${key}`] ??= [];
    arr.length = packs.length;
    packs.forEach((g, i) => { arr[i] = g ? mirrorGroup(arr[i] ?? {}, g) : null; });
    return arr;
  };
  list('groups', p.groups);
  list('manned', p.manned);
  if (p.gunGroups) {
    rec._gunGroups ??= { driven: [], manned: [] };
    for (const key of ['driven', 'manned']) {
      const arr = rec._gunGroups[key], packs = p.gunGroups[key];
      arr.length = packs.length;
      packs.forEach((g, i) => { arr[i] = g ? mirrorGroup(arr[i] ?? {}, g) : null; });
    }
  } else rec._gunGroups = null;
  rec.gunGroups ??= () => rec._gunGroups;
  if (!Object.getOwnPropertyDescriptor(rec, 'groups')?.get) {
    Object.defineProperty(rec, 'groups', { get: () => rec._groups, enumerable: true });
    Object.defineProperty(rec, 'manned', { get: () => rec._manned, enumerable: true });
  }
  return rec;
}

// ---- the vehicle candidates (`units.candidates()`) ------------------------------

/** A candidate as data: its fields, its node as `{ id, name, matrix, quaternion }`. */
export function packCandidate(c, nodeId = n => n?.id ?? null, world = null, memo = new Map()) {
  const o = plain(c, 0, new Set(), memo);
  const n = c.node;
  if (n) {
    o.node = { id: nodeId(n), name: String(n.name ?? ''), matrixWorld: Array.from(n.matrixWorld.elements),
               quaternion: [n.quaternion.x, n.quaternion.y, n.quaternion.z, n.quaternion.w],
               // Its collision owner (`statics.ownerOf` of a stand-in reads it).
               owner: world ? ownerOfNode(world, n) : -1 };
  }
  return o;
}

/** A candidate's mirror: a new object for each list, as the page builds a
 *  new one each time (bot-units.js `candidates`: an order made from an old
 *  list keeps its candidate as it was), over a node stand-in shared by every
 *  list's candidates of one hull, as the hull node is: `nodes` is the
 *  `MirrorWorld` (its `node(id)`, shared with the seats and mounts too) or a
 *  Map by node id. */
export function applyCandidate(nodes, p) {
  const rec = { ...p };
  const node = p.node;
  if (node) {
    let n;
    if (typeof nodes.node === 'function') {
      // The world's own stand-in for the node (a seat's root, a mount's hull).
      n = nodes.node(node.id, node.name);
      n.matrixWorld ??= { elements: new Float64Array(16) };
      n.quaternion ??= new THREE.Quaternion();
    } else {
      n = nodes.get(node.id);
      if (!n) nodes.set(node.id, n = { matrixWorld: { elements: new Float64Array(16) }, quaternion: new THREE.Quaternion(), isMirrorNode: true });
    }
    n.id = node.id; n.name = node.name;
    if (node.owner != null && node.owner !== -1) n.owner = node.owner;
    n.matrixWorld.elements.set(node.matrixWorld);
    n.quaternion.set(node.quaternion[0], node.quaternion[1], node.quaternion[2], node.quaternion[3]);
    rec.__node = n;
    rec.node = n;
  }
  return rec;
}

/**
 * The candidates' nodes that moved since `last` (a WeakMap the caller keeps):
 * `[[index, matrixWorld, quaternion], ...]`. The page keeps one list for a
 * while (bot-units.js caches it half a second) but its nodes are the live
 * hulls, which the strategy and the Change read as they move.
 */
export function packCandidateNodes(list, last) {
  const rows = [];
  (list ?? []).forEach((c, i) => {
    const n = c.node;
    if (!n) return;
    const e = n.matrixWorld.elements, q = n.quaternion;
    const was = last.get(c);
    let same = !!was;
    if (same) for (let k = 0; k < 16 && same; k++) same = was[k] === e[k];
    if (same) same = was[16] === q.x && was[17] === q.y && was[18] === q.z && was[19] === q.w;
    if (same) return;
    last.set(c, [...e, q.x, q.y, q.z, q.w]);
    rows.push([i, Array.from(e), [q.x, q.y, q.z, q.w]]);
  });
  return rows;
}

/** `packCandidateNodes` laid on the mirror's list. */
export function applyCandidateNodes(list, rows) {
  for (const [i, m, q] of rows ?? []) {
    const n = list[i]?.__node;
    if (!n) continue;
    n.matrixWorld.elements.set(m);
    n.quaternion.set(q[0], q[1], q[2], q[3]);
  }
}

// ---- the rounds in flight and their hits (`world.guns`) -----------------------
//
// A mounted bot watches its own rounds (bot-aim.js `trackOwnRounds`: which of
// `guns.tracers` / `guns.projectiles` its gun group fired, where each is, and
// the `guns.hits` its group made), and the referee warns bots of grenades
// (`scanGrenades`). Both hold rounds and hits from tick to tick and test them
// by identity, so each has a stable mirror object by a page id; a firing
// group is named `<bot>|g|<i>` or `<bot>|m|<i>` (its mount's `groups` or
// `manned`).

let nextId = 1;
const ids = new WeakMap();
const idOf = o => { let i = ids.get(o); if (i === undefined) { i = nextId++; ids.set(o, i); } return i; };

/** Every mounted bot's gun groups, by identity, as refs (`packGuns`). */
export function groupRefs(bots) {
  const refs = new Map();
  for (const bot of bots) {
    const m = bot.vehicle;
    if (!m) continue;
    (m.groups ?? []).forEach((g, i) => g && refs.set(g, `${bot.playerId}|g|${i}`));
    (m.manned ?? []).forEach((g, i) => g && !refs.has(g) && refs.set(g, `${bot.playerId}|m|${i}`));
  }
  return refs;
}

const HITS_KEPT = 64;

export function packGuns(guns, refs) {
  if (!guns) return null;
  const rounds = [];
  for (const [kind, list] of [['t', guns.tracers], ['p', guns.projectiles]]) {
    for (const s of list ?? []) {
      const p = s.mesh?.position;
      rounds.push([idOf(s), kind, refs.get(s.group) ?? null, p ? p.x : null, p ? p.y : null, p ? p.z : null, s.lead ?? 0,
                   s.velocity ? s.velocity.x : null, s.velocity ? s.velocity.y : null, s.velocity ? s.velocity.z : null,
                   s.travelled ?? 0, !!s.body, s.ttl ?? null, s.age ?? null]);
    }
  }
  const hits = [];
  for (const h of (guns.hits ?? []).slice(0, HITS_KEPT)) {
    hits.push([idOf(h), refs.get(h.firerGroup) ?? null, h.point ? [h.point[0], h.point[1], h.point[2]] : null,
               h.target ?? null, h.owner ?? null, h.kind ?? null]);
  }
  return { rounds, hits };
}

Object.assign(MirrorWorld.prototype, {
  /** The mounted bots' hulls: `[[botId, serial, packMount], ...]`. A new
   *  serial is a new mount (a fresh record: the AI's caches on it go). */
  applyMounts(list, { navOf = null, events = null } = {}) {
    this.mounts ??= new Map();
    const seen = new Set();
    for (const [botId, serial, p] of list) {
      seen.add(botId);
      let e = this.mounts.get(botId);
      if (!e || e.serial !== serial) this.mounts.set(botId, e = { serial, rec: {} });
      applyMount(e.rec, p, { navOf, events, botId, nodeOf: (id, name) => this.node(id, name) });
    }
    for (const id of [...this.mounts.keys()]) if (!seen.has(id)) this.mounts.delete(id);
  },
  mountOf(botId) { return this.mounts?.get(botId)?.rec ?? null; },
  /** A group ref (`groupRefs`) to its mirror group. */
  groupOf(ref) {
    if (!ref) return null;
    const [botId, list, i] = ref.split('|');
    const rec = this.mountOf(botId);
    return (list === 'g' ? rec?.groups : rec?.manned)?.[Number(i)] ?? null;
  },
  /** `packGuns` laid on `guns`: rounds and hits, one object each by id. */
  applyGuns(p) {
    if (!p) { this.guns = null; return; }
    const g = this.guns ??= { tracers: [], projectiles: [], hits: [] };
    this._rounds ??= new Map();
    this._hits ??= new Map();
    const live = new Set();
    g.tracers.length = 0; g.projectiles.length = 0;
    for (const [id, kind, ref, x, y, z, lead, vx, vy, vz, travelled, body, ttl, age] of p.rounds) {
      live.add(id);
      let s = this._rounds.get(id);
      if (!s) this._rounds.set(id, s = { mesh: { position: { x: 0, y: 0, z: 0 } }, velocity: null });
      s.group = this.groupOf(ref);
      if (x === null) s.mesh = null; else { s.mesh ??= { position: { x: 0, y: 0, z: 0 } }; s.mesh.position.x = x; s.mesh.position.y = y; s.mesh.position.z = z; }
      s.lead = lead;
      if (vx === null) s.velocity = null; else { s.velocity ??= { x: 0, y: 0, z: 0 }; s.velocity.x = vx; s.velocity.y = vy; s.velocity.z = vz; }
      s.travelled = travelled;
      s.body = body ? (s.body ?? {}) : null;
      s.ttl = ttl; s.age = age;
      (kind === 't' ? g.tracers : g.projectiles).push(s);
    }
    for (const id of [...this._rounds.keys()]) if (!live.has(id)) this._rounds.delete(id);
    const liveHits = new Set();
    g.hits.length = 0;
    for (const [id, ref, point, target, owner, kind] of p.hits) {
      liveHits.add(id);
      let h = this._hits.get(id);
      if (!h) this._hits.set(id, h = { id });
      h.firerGroup = this.groupOf(ref);
      h.point = point; h.target = target; h.owner = owner; h.kind = kind;
      g.hits.push(h);
    }
    for (const id of [...this._hits.keys()]) if (!liveHits.has(id)) this._hits.delete(id);
  },
});

// ---- the units layer, as the brain's referee asks it -----------------------------
//
// Beyond a bot's own hull and the candidates, the brain's referee asks the
// units layer (bot-units.js) who sits where (`seatOf`, for the enemy tables
// and a target's unit) and what a seated player's hull is (`unitInfo`: its
// type, strengths, seats and box, memoised per pass on the page). The page
// answers both for every seated player once a pass, after its own seat
// duties and before the brain thinks (`packUnits`); `MirrorUnits` answers
// from that and from the mirror's candidates.

/** Every seated player's seat and unit info: `[[id, vehicleId, seatId, info], ...]`. */
export function packUnits(units, world) {
  if (!units || !world) return null;
  const seats = [];
  for (const id of world.players.keys()) {
    const seat = units.seatOf(id);
    if (!seat) continue;
    seats.push([id, seat.vehicleId, seat.seatId, plain(units.unitInfo(id))]);
  }
  return { seats };
}

export class MirrorUnits {
  constructor({ navOf = null } = {}) {
    this._list = [];
    this._seats = new Map();
    this._info = new Map();
    this._navOf = navOf;
  }

  /** A pass's `packUnits`, and the mirror's candidate list (the same array
   *  while the page's list is the same). */
  apply(pack, candidates = null) {
    if (candidates) this._list = candidates;
    if (!pack) return;
    this._seats.clear();
    this._info.clear();
    for (const [id, vehicleId, seatId, info] of pack.seats) {
      this._seats.set(id, { vehicleId, seatId });
      this._info.set(id, info);
    }
  }

  candidates() { return this._list; }
  seatOf(id) { return this._seats.get(id) ?? null; }
  unitInfo(id) { return this._info.get(id) ?? null; }
  seatCandidate(vehicleId, seatId) {
    const hull = this._list.filter(c => c.vehicleId === vehicleId);
    return hull.find(c => c.seatId === seatId) ?? hull[0]?.doorless?.find(c => c.seatId === seatId) ?? null;
  }
  vehicleNav() { return this._navOf?.('vehicle') ?? null; }
}
