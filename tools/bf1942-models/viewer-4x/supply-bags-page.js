// Local mod (features/supply-bags): the thrown medic and ammo bags on the
// page. The rules are `supply-bags.js`'s; here are the models, the throw and
// its flight, the bags' count on the HUD, and the bots that throw them.
//
// The right button with the MedPack in hand throws a medic bag, with the
// wrench an ammo bag (`page-input.js` `footAltPress` asks `throwLocal`). A
// bag flies under the game's gravity, stops on the first surface the level's
// collider finds below it, and lies there as a depot in the world's supply
// field until its pool or its time runs out.

import * as THREE from 'three';
import { GRAVITY } from './point-body.js';
import { SUPPLY_BAGS, SupplyBag, BagCarry, bagKindForPack, bagKindForWeapons } from './supply-bags.js';

const MODEL = { medic: 'MedicBag.glb', ammo: 'AmmoBag.glb' };
const LABEL = { medic: 'MEDIC BAGS', ammo: 'AMMO BAGS' };
/** A bot throws a bag at most this often (s), and only when one of his side
 *  within `reach` m needs it and no bag of his already lies within `reach`. */
export const BOT_BAGS = { every: 20, reach: 10, hurt: 0.6, think: 0.5, lob: 0.7 };
/** How often (s) a lying bag looks for what holds it up, and how far below
 *  it (m) that may be before it falls. */
const SUPPORT_EVERY = 0.25;
const SUPPORT_GAP = 0.15;

export function createSupplyBags(page) {
  const C = SUPPLY_BAGS;
  const carry = new BagCarry(C);
  const models = {};          // kind -> Promise<Object3D>
  const lying = [];           // { depot, mesh, v, flying, spin }
  const alive = new Map();    // id -> was alive last tick
  const botNext = new Map();  // bot id -> time of his next think
  let clock = 0;
  let lastField = null;
  let myKit = null;
  const stats = { thrown: 0, landed: 0, ended: 0, botThrows: 0 };

  const hud = document.createElement('div');
  hud.className = 'supply-bag-count';
  hud.style.cssText = 'position:fixed;right:24px;bottom:96px;font:600 13px/1 var(--hud-font, sans-serif);'
    + 'letter-spacing:.08em;color:#e8e4d0;text-shadow:0 1px 2px #000;pointer-events:none;display:none;z-index:5';
  document.body.appendChild(hud);
  // The ammo bag's picture beside its count (the owner's render, 2026-12-15); the medic bag has none yet.
  const pic = document.createElement('img');
  pic.alt = '';
  pic.style.cssText = 'width:40px;height:40px;vertical-align:middle;margin-right:6px;display:none';
  const label = document.createElement('span');
  hud.append(pic, label);

  function model(kind) {
    models[kind] ??= new Promise((resolve, reject) => {
      page.loader.load(`${page.MODELS_BASE}/${MODEL[kind]}${page.bust?.() ?? ''}`, gltf => {
        const root = gltf.scene;
        root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = true; } });
        // Shaded once: every bag of the kind wears the same materials.
        page.bindDynamicShading?.(root);
        resolve(root);
      }, undefined, reject);
    });
    return models[kind];
  }

  const teamOf = id => page.playerTeamOf?.(id) ?? 0;

  /** Throw one of `id`'s bags of `kind` from `eye` along `dir` (unit). */
  function launch(id, kind, eye, dir, velocity = null) {
    const field = page.world?.supplyField;
    if (!field || !kind || !carry.take(id, clock)) return false;
    const mine = lying.filter(b => b.depot.owner === id && b.depot.bag === kind && !b.depot.ended);
    while (mine.length >= C.maxLying) mine.shift().depot.ended = true;
    const at = { x: eye[0] + dir[0] * 0.4, y: eye[1] + dir[1] * 0.4, z: eye[2] + dir[2] * 0.4 };
    const depot = new SupplyBag(kind, at, {
      owner: id, team: teamOf(id),
      hooks: { onHeal: page.onBagHeal, onResupply: page.onBagResupply },
    });
    depot.flying = true;
    field.add(depot);
    const v = velocity ? new THREE.Vector3(...velocity)
      : new THREE.Vector3(dir[0], dir[1] + C.throwLift, dir[2]).normalize().multiplyScalar(C.throwSpeed);
    const bag = { depot, mesh: null, v, flying: true, air: 0, yaw: Math.atan2(-dir[0], -dir[2]), spin: 0 };
    lying.push(bag);
    model(kind).then(root => {
      if (depot.ended) return;
      bag.mesh = root.clone(true);
      bag.mesh.position.set(depot.x, depot.y, depot.z);
      page.scene.add(bag.mesh);
    }).catch(() => {});
    stats.thrown++;
    return true;
  }

  /** The right button with a pack in hand: true when the press was a throw's
   *  (spent, even with no bag left), false for any other weapon. */
  function throwLocal(aim = null) {
    if (!C.on || page.roomJoined || page.soldierDead || !page.soldier) return false;
    const kind = bagKindForPack(page.healingPack?.()?.kind);
    if (!kind) return false;
    const cam = page.camera;
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    const eye = new THREE.Vector3();
    cam.getWorldPosition(eye);
    if (aim) dir.set(...aim).normalize();
    if (launch(page.LOCAL_PLAYER, kind, [eye.x, eye.y, eye.z], [dir.x, dir.y, dir.z])) page.playSupplyGive?.();
    return true;
  }

  // shortcut: a bag stops where it first meets a surface going down and slides
  // off walls; no bounce and no water, upgrade if bags lie badly in play.
  function fly(bag, dt) {
    const d = bag.depot;
    const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
    const h = dt / steps;
    for (let i = 0; i < steps && bag.flying; i++) {
      bag.v.y += GRAVITY * h;
      const len = bag.v.length() * h;
      if (len <= 0) continue;
      const nx = bag.v.x / bag.v.length(), ny = bag.v.y / bag.v.length(), nz = bag.v.z / bag.v.length();
      const hit = page.collider?.cast(d.x, d.y, d.z, nx, ny, nz, len + 0.05, -1);
      let x = d.x + bag.v.x * h, y = d.y + bag.v.y * h, z = d.z + bag.v.z * h;
      if (hit) {
        if (ny < -0.3) { land(bag, hit.x, hit.y, hit.z); return; }
        // A wall: back off it and drop.
        x = hit.x - nx * 0.05; y = hit.y; z = hit.z - nz * 0.05;
        bag.v.x *= -0.2; bag.v.z *= -0.2;
      }
      const ground = page.groundHeight?.(x, z);
      if (Number.isFinite(ground) && y <= ground) { land(bag, x, ground, z); return; }
      d.moveTo(x, y, z);
      bag.spin += 9 * h;
    }
    // Its own time in the air, not the depot's age: a bag knocked off its
    // perch after 8 s must fall to the floor below, not snap to the terrain.
    bag.air += dt;
    if (bag.flying && bag.air > 8) land(bag, d.x, page.groundHeight?.(d.x, d.z) ?? d.y, d.z);
  }

  /** A lying bag still has something under it: the terrain, or whatever the
   *  collider finds within a hand's breadth below (a vehicle's hull is in it,
   *  and drives off; a wall or a crate can be blown away). */
  function supported(bag) {
    const d = bag.depot;
    const ground = page.groundHeight?.(d.x, d.z);
    if (Number.isFinite(ground) && d.y - ground <= SUPPORT_GAP) return true;
    if (!page.collider) return true;
    return !!page.collider.cast(d.x, d.y + 0.05, d.z, 0, -1, 0, 0.05 + SUPPORT_GAP, -1);
  }

  /** The floor went from under a lying bag: it falls again from where it lay. */
  function drop(bag) {
    bag.flying = true;
    bag.depot.flying = true;
    bag.v.set(0, 0, 0);
    bag.air = 0;
  }

  function land(bag, x, y, z) {
    bag.flying = false;
    bag.checkAt = clock + SUPPORT_EVERY;
    bag.depot.flying = false;
    bag.depot.moveTo(x, y, z);
    bag.spin = 0;
    stats.landed++;
  }

  /** Fill up at a spawn: who is alive now and was not last tick. */
  function spawns() {
    const w = page.world;
    if (!w) return;
    const me = page.LOCAL_PLAYER;
    const meAlive = !!page.soldier && !page.soldierDead;
    // A new life, or a new kit under him (the class screen, a kit picked up).
    const kit = meAlive ? page.currentKit?.() ?? null : null;
    if (meAlive && (!alive.get(me) || kit !== myKit)) {
      // `currentKit` is the kit's name; its items are the loadouts' row.
      const row = typeof kit === 'string' ? page.loadouts?.kits?.[kit] : kit;
      carry.spawned(me, bagKindForWeapons(row?.items ?? [kit]));
    }
    myKit = kit;
    alive.set(me, meAlive);
    for (const bot of page.bots?.() ?? []) {
      const a = w.armorOf?.(bot.playerId);
      const on = !!a && !a.destroyed;
      if (on && !alive.get(bot.playerId)) carry.spawned(bot.playerId, bagKindForWeapons((bot.weapons ?? []).map(x => x?.name)));
      alive.set(bot.playerId, on);
    }
  }

  function restock(dt) {
    const w = page.world;
    const depots = w?.supplyField?.depots;
    if (!depots) return;
    const me = page.LOCAL_PLAYER;
    if (alive.get(me) && page.soldier && !page.occupancy?.root) {
      const s = page.soldier;
      if (carry.restockAt(me, depots, { x: s.x, y: s.y, z: s.z }, teamOf(me), dt)) page.playSupplyGive?.();
    }
    for (const bot of page.bots?.() ?? []) {
      if (!alive.get(bot.playerId) || bot.vehicle) continue;
      const p = bot.position;
      if (p) carry.restockAt(bot.playerId, depots, { x: p[0], y: p[1], z: p[2] }, bot.team, dt);
    }
  }

  /** Whether `p` (a world player) needs what a bag of `kind` gives. */
  function needs(kind, id, player) {
    if (kind === 'medic') {
      const a = page.world.armorOf?.(id);
      return !!a && !a.destroyed && a.hitPoints < a.maxHitPoints * BOT_BAGS.hurt;
    }
    // shortcut: only bots' pouches are read (the human's kit ammo is not
    // offered to the bots), upgrade if bots should resupply the player.
    const bot = page.bots?.().find(b => b.playerId === id);
    for (const m of bot?._mags?.values?.() ?? []) if (m.size > 0 && m.maxSpare > 0 && m.spare <= m.maxSpare / 2) return true;
    return false;
  }

  function botThink() {
    const w = page.world;
    for (const bot of page.bots?.() ?? []) {
      const id = bot.playerId;
      const request = bot._bagRequest;
      if (!alive.get(id) || bot.vehicle || request && (request.life !== bot.lives || clock >= request.until)) {
        bot._bagRequest = null;
        bot._readyBag = null;
        continue;
      }
      if (request) {
        if (request.thrown || clock < request.drawn || bot._readyBag !== request.name) continue;
      } else if ((botNext.get(id) ?? 0) > clock || bot.isFiring || bot._throwRound) continue;
      botNext.set(id, clock + BOT_BAGS.think);
      const kind = carry.kindOf(id);
      if (!kind || !(carry.count(id) > 0)) continue;
      const p = bot.position;
      if (!p) continue;
      const r2 = BOT_BAGS.reach ** 2;
      if (lying.some(b => b.depot.owner === id && !b.depot.ended
          && (b.depot.x - p[0]) ** 2 + (b.depot.z - p[2]) ** 2 < r2)) continue;
      let friend = null;
      for (const [pid, player] of w.players) {
        if (player.team !== bot.team || player.occupancy?.root) continue;
        const s = player.soldier;
        if (!s || (s.x - p[0]) ** 2 + (s.z - p[2]) ** 2 > r2) continue;
        if (needs(kind, pid, player)) { friend = s; break; }
      }
      if (!friend) { bot._bagRequest = null; continue; }
      if (!request) {
        const item = bot.weapons.find(w => bagKindForWeapons([w?.name]) === kind);
        if (!item) continue;
        bot._readyBag = null;
        bot._bagRequest = { name: item.name, x: friend.x, z: friend.z, life: bot.lives,
                            drawn: clock + 0.65, until: clock + 2.5 };
        continue;
      }
      // Recheck the recipient after drawing. Never throw behind our back.
      request.x = friend.x;
      request.z = friend.z;
      const facing = Math.atan2(friend.x - p[0], friend.z - p[2]);
      if (Math.hypot(friend.x - p[0], friend.z - p[2]) > 1 && Math.cos(facing - bot.yaw) < 0.94) continue;
      // A lob that comes down at his feet, a metre short of him, in `LOB` s.
      const dx = friend.x - p[0], dz = friend.z - p[2];
      const flat = Math.hypot(dx, dz) || 1;
      const go = Math.max(0, flat - 1), T = BOT_BAGS.lob;
      const drop = friend.y - (p[1] + 1.4);
      const v = [dx / flat * go / T, (drop - 0.5 * GRAVITY * T * T) / T, dz / flat * go / T];
      if (launch(id, kind, [p[0], p[1] + 1.4, p[2]], [dx / flat, 0, dz / flat], v)) {
        request.thrown = true;
        request.until = clock + 0.35;
        stats.botThrows++;
        botNext.set(id, clock + BOT_BAGS.every);
      }
    }
  }

  function drawHud() {
    const pack = !page.soldierDead && page.soldier && !page.occupancy?.root
      ? bagKindForPack(page.healingPack?.()?.kind) : null;
    const n = pack ? carry.count(page.LOCAL_PLAYER, pack) : 0;
    const text = pack ? `${LABEL[pack]} ${n}  [RMB THROW]` : '';
    if (label.textContent !== text) label.textContent = text;
    const src = pack === 'ammo' ? (() => { try { return page.hudPaths?.url('icon_ammobag.png') ?? ''; } catch { return ''; } })() : '';
    if (pic.getAttribute('src') !== src) { pic.setAttribute('src', src); pic.style.display = src ? 'inline-block' : 'none'; }
    hud.style.display = pack ? 'block' : 'none';
  }

  /** Once a frame, on the world's ticks (`dt` world seconds). */
  function tick(dt) {
    if (!C.on) return;
    // A new level's world brings a new field: the old one's bags go with it.
    const field = page.world?.supplyField ?? null;
    if (field !== lastField) { clear(); lastField = field; }
    clock += dt;
    spawns();
    restock(dt);
    if (!page.roomJoined) botThink();
    for (let i = lying.length - 1; i >= 0; i--) {
      const bag = lying[i];
      if (!bag.flying && !bag.depot.ended && clock >= bag.checkAt) {
        bag.checkAt = clock + SUPPORT_EVERY;
        if (!supported(bag)) drop(bag);
      }
      if (bag.flying && !bag.depot.ended) fly(bag, dt);
      if (bag.depot.advance(dt)) {
        if (bag.mesh) page.scene.remove(bag.mesh);
        lying.splice(i, 1);
        stats.ended++;
        continue;
      }
      if (bag.mesh) {
        bag.mesh.position.set(bag.depot.x, bag.depot.y, bag.depot.z);
        bag.mesh.rotation.set(bag.spin, bag.yaw, 0, 'YXZ');
      }
    }
    drawHud();
  }

  /** A new round or level: every bag off the ground. */
  function clear() {
    for (const bag of lying) { bag.depot.ended = true; if (bag.mesh) page.scene.remove(bag.mesh); }
    lying.length = 0;
    alive.clear();
    botNext.clear();
    for (const bot of page.bots?.() ?? []) bot._bagRequest = null;
  }

  return {
    tick, throwLocal, clear, carry, stats,
    bags: () => lying.map(b => ({ kind: b.depot.bag, owner: b.depot.owner, pool: b.depot.pool, age: b.depot.age,
      flying: b.flying, at: [b.depot.x, b.depot.y, b.depot.z] })),
    preload: () => Promise.all([model('medic'), model('ammo')]),
  };
}
