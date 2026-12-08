// The bots' AI worker's mirror of the world (viewer ai-mirror.js and
// ai-transfer.js, features/bot-ai-worker), checked in the headless match:
// with `--mirror`, every bot on foot thinks against the mirror instead of the
// world, rebuilt each pass from what the page would send the worker (through
// `structuredClone`), behind a guard that throws on any member the mirror
// lacks. Without it, the plain match. The two traces are compared byte by
// byte by the caller:
//
//   node sim/ai-mirror-check.mjs <common args> --out a.jsonl
//   node sim/ai-mirror-check.mjs <common args> --mirror --out b.jsonl
//   cmp a.jsonl b.jsonl
//
// common args: --viewer viewer-4x --map anzio --maps ... --models ...
//              --bots 32 --time 60 --seed 3 --doctrine commander

import { openSync, writeSync, closeSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { viewerDir, loadViewerModules, seedMathRandom, routeConsole } from './env.mjs';
import { realLevel } from './level.mjs';
import { Match } from './match.mjs';

const a = { map: 'anzio', maps: null, models: null, viewer: null, bots: 32, time: 60, seed: 3, doctrine: 'commander', out: null, mirror: false, all: false };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const k = argv[i].replace(/^--/, '');
  if (k === 'mirror') { a.mirror = true; continue; }
  // `--all`: the mounted bots too, through their hull's mirror and the
  // candidates' (ai-mirror.js `packMount`, `packCandidate`).
  if (k === 'all') { a.mirror = true; a.all = true; continue; }
  a[k] = ['bots', 'time', 'seed'].includes(k) ? Number(argv[++i]) : argv[++i];
}
const viewer = viewerDir(a.viewer);
const M = await loadViewerModules(viewer);
const T = await import(pathToFileURL(path.join(viewer, 'ai-transfer.js')).href);
const W = await import(pathToFileURL(path.join(viewer, 'ai-mirror.js')).href);
const PERC = await import(pathToFileURL(path.join(viewer, 'bot-perception.js')).href);
routeConsole(true);
seedMathRandom(a.seed);
const level = await realLevel(M, { maps: a.maps, models: a.models, map: a.map });
seedMathRandom(a.seed);
const fd = openSync(a.out, 'w');
let buf = [];
const sink = line => { buf.push(line); if (buf.length > 4000) { writeSync(fd, buf.join('\n') + '\n'); buf = []; } };
const match = new Match({ M, level, botsPerSide: a.bots, botSkill: 0.75, duration: a.time, seed: a.seed, traceEvery: 1,
                          sampleEvery: 1, vehicles: true, sink, doctrine: a.doctrine, seats: [], maxPlayers: null });
match.setup();

const stats = { passes: 0, footTicks: 0, mountTicks: 0, missing: new Map(), packMs: 0, bytes: 0, mountBytes: 0 };
if (a.mirror) {
  const world = match.world;
  const mirror = new W.MirrorWorld({
    extras: structuredClone(world.extras),
    collider: T.unpackCollider(structuredClone(T.packCollider(world.collider))),
  });
  // The nav map's search maps are the AI's own, built in the worker there.
  mirror.collider.searchMaps = world.collider.searchMaps;
  // The words go on to the world at once here; the worker hands them over at
  // the pass's end, before the world's next step reads them.
  mirror.setInput = (id, input, look) => world.setInput(id, input, look);
  const guarded = W.strictMirror(mirror, k => {
    stats.missing.set(k, (stats.missing.get(k) ?? 0) + 1);
    throw new Error(`MirrorWorld has no "${k}"`);
  });
  // The snapshot where the bots start thinking: after the pass's own duties
  // (seats, run-overs), which change the world before the first bot's tick.
  const passOf = match.referee.passBots;
  match.referee.passBots = (share = 1, budgetMs = null) => {
    if (!match.referee.passOpen?.()) return passOf(share, budgetMs);
    if (match.referee.__mirroredPass === match.referee.pass) return passOf(share, budgetMs);
    match.referee.__mirroredPass = match.referee.pass;
    const t0 = performance.now();
    const pack = structuredClone({ w: W.packWorld(world), c: T.packColliderTick(world.collider) });
    stats.packMs += performance.now() - t0;
    stats.passes++;
    if (stats.passes % 300 === 1) stats.bytes = JSON.stringify(pack).length;
    mirror.apply(pack.w);
    T.applyColliderTick(mirror.collider, pack.c);
    if (a.all) packHulls();
    if (process.env.AI_DUMP) {
      const [who, at] = process.env.AI_DUMP.split('@');
      if (Math.abs(match.clock - Number(at)) < 0.02) {
        const r = world.player(who), m = mirror.player(who);
        const pick = p => p && ({ team: p.team, kind: p.kind, position: p.position, occ: !!p.occupancy?.root, occName: p.occupancy?.root?.name,
          veh: !!p.vehicle, soldier: p.soldier && { x: p.soldier.x, y: p.soldier.y, z: p.soldier.z, stance: p.soldier.stance, speed: p.soldier.speed },
          armor: (p === r ? world : mirror).armorOf(who) && { ...(p === r ? world : mirror).armorOf(who) },
          keys: Object.keys(p).join(',') });
        process.stderr.write(JSON.stringify({ clock: match.clock, real: pick(r), mirror: pick(m) }) + '\n');
      }
    }
    return passOf(share, budgetMs);
  };
  // The mounted bots' hulls and the candidates, packed with the world.
  const navKeys = new Map(), navByKey = new Map();
  const navKey = nav => { if (!nav) return null; let k = navKeys.get(nav); if (k === undefined) { k = navKeys.size; navKeys.set(nav, k); navByKey.set(k, nav); } return k; };
  const serials = new WeakMap();
  let nextSerial = 1;
  const hullEvents = [];
  let candReal = null, candMirror = [];
  const candCache = new Map();
  // The page's packing must not draw from the match's random stream: in the
  // page it runs on its own thread's, and here it would shift every roll
  // after it (a gun's `aimRay` jitters). Counted, and drawn from a stream of
  // its own.
  let packRolls = 0;
  const packRandom = (() => { let x = 0x9e3779b9; return () => { packRolls++; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 1e9) / 1e9; }; })();
  function packHulls() {
    const matchRandom = Math.random;
    Math.random = packRandom;
    try { return packHullsInner(); } finally { Math.random = matchRandom; stats.packRolls = packRolls; }
  }
  function packHullsInner() {
    const mounts = [];
    for (const bot of match.referee.bots) {
      const m = bot.vehicle;
      if (!m) continue;
      let serial = serials.get(m);
      if (!serial) serials.set(m, serial = nextSerial++);
      mounts.push([bot.playerId, serial, W.packMount(m, navKey(m.nav), world)]);
    }
    const guns = W.packGuns(world.guns, W.groupRefs(match.referee.bots));
    const p = structuredClone({ mounts, guns });
    if (stats.passes % 300 === 1) stats.mountBytes = JSON.stringify(p).length;
    mirror.applyMounts(p.mounts, { navOf: k => navByKey.get(k) ?? null, events: hullEvents });
    mirror.applyGuns(p.guns);
    // The page keeps one candidate list for a while (bot-units.js caches it
    // half a second) and the AI caches by the list's identity
    // (bot-pilot.js `hullGroups`): a new mirror list only with a new list.
    const cands = match.referee.bots.find(b => b.vehicleCandidates)?.vehicleCandidates ?? null;
    if (cands !== candReal) {
      candReal = cands;
      candMirror = cands ? structuredClone(cands.map(c => W.packCandidate(c))).map(p => W.applyCandidate(candCache, p)) : [];
    }
  }
  // A spawn mid-pass (a respawn, a stuck man's redeploy) is the page's duty,
  // done before it packs the tick for the worker: the mirror sees it at once.
  const spawnOf = world.spawnPlayer.bind(world);
  world.spawnPlayer = (...args) => {
    const r = spawnOf(...args);
    if (match.referee.passOpen?.()) mirror.apply(structuredClone(W.packWorld(world)));
    return r;
  };
  const botTick = M.BotController.prototype.tick;
  M.BotController.prototype.tick = function (dt, now) {
    if (this.vehicle && !a.all) return botTick.call(this, dt, now);
    const w = this.world, v = this.vehicle, c = this.vehicleCandidates;
    if (v) { stats.mountTicks++; this.vehicle = mirror.mountOf(this.playerId) ?? v; } else stats.footTicks++;
    if (a.all && c && c === candReal) this.vehicleCandidates = candMirror;
    if (process.env.AI_RAYS) {
      const [who, at, target] = process.env.AI_RAYS.split('@');
      if ((this.playerId === who || this.name === who) && Math.abs(now - Number(at)) < 0.02) {
        const run = (wd, label) => {
          const pl = wd.players.get(target), me = wd.player(this.playerId);
          const pos = [pl.soldier.x, pl.soldier.y, pl.soldier.z];
          const eye = [me.soldier.x, me.soldier.y + 1.6, me.soldier.z];
          const d = Math.hypot(pos[0] - eye[0], pos[1] - eye[1], pos[2] - eye[2]);
          const keep = this.senses.random; let k = 0; const seq = [0.1, 0.9, 0.5, 0.3, 0.7, 0.2, 0.8, 0.4];
          this.senses.random = () => seq[k++ % seq.length];
          const saveW = this.world; this.world = wd;
          let ray; try { ray = this.senses._rays(wd.collider, eye, pl, pos, d); } finally { this.senses.random = keep; this.world = saveW; }
          return { label, d: +d.toFixed(4), ray, unitOwner: this.senses.unitOwnerOf?.(pl), self: this.senses.selfOwner,
                   hullOwner: this.senses._hullOwner(wd.collider, pl), occ: !!pl.occupancy?.root, eye: eye.map(x => +x.toFixed(3)), pos: pos.map(x => +x.toFixed(3)),
                   substate: this.senses.substate, inMemory: this.senses.memory.has(target), viewDistance: this.senses.viewDistance };
        };
        const eyeOf = (veh, wd) => { const sv = this.vehicle, sw = this.world; this.vehicle = veh; this.world = wd;
          try { const e = PERC.sensingEye(this); const b = this._cameraBasis?.(this.yaw) ?? null; return { e: e && e.map(x => +x.toFixed(4)), f: b?.f?.map(x => +x.toFixed(4)) ?? null }; }
          finally { this.vehicle = sv; this.world = sw; } };
        process.stderr.write(JSON.stringify({ mounted: !!v, kind: v?.kind ?? null, template: v?.template ?? null,
          real: eyeOf(v, w), mirror: eyeOf(v ? mirror.mountOf(this.playerId) : null, mirror), rays: [run(w, 'real'), run(mirror, 'mirror')] }) + '\n');
      }
    }
    this.world = guarded;
    try { return botTick.call(this, dt, now); } finally {
      this.world = w;
      if (v) this.vehicle = v;
      if (a.all && c) this.vehicleCandidates = c;
      // What the AI set on the hull that the page must do.
      for (const [kind, id, value] of hullEvents.splice(0)) if (kind === 'aiPhysics' && v?.drive) v.drive.aiPhysics = value;
    }
  };
}
// `AI_DEBUG=bot_18@28.4`: that bot's cover inputs around that time, on stderr.
if (process.env.AI_DEBUG) {
  const [who, at] = process.env.AI_DEBUG.split('@');
  const of = M.BotController.prototype._urgencyTakeCover;
  M.BotController.prototype._urgencyTakeCover = function (mod, now) {
    const r = of.call(this, mod, now);
    if (this.name === who || this.playerId === who || String(this.id) === who) {
      if (Math.abs(now - Number(at)) < 0.15) {
        const s = this.senses;
        const round = v => (Array.isArray(v) ? v.map(x => +(+x).toFixed(3)) : v);
        process.stderr.write(JSON.stringify({ now: +now.toFixed(3), r, mod,
          incoming: s.incoming.filter(f => f.pos).map(f => ({ id: f.attackerId ?? f.id, pos: round(f.pos), t: f.time })),
          spotted: s.spottedEnemies().map(m => ({ id: m.id, pos: round(m.pos), seen: m.seen })),
          covers: this._coverCandidates().map(c => ({ id: c.id, pos: round(c.pos), v: c.value })),
          result: { u: this._coverResult?.urgency, cover: this._coverResult?.cover?.id ?? null } }) + '\n');
      }
    }
    return r;
  };
}
// `AI_DIGEST=<file>`: each bot's hidden state after every pass (its memory,
// its side's knowledge, its target, its plan), one line a pass, to find the
// first pass two runs part at.
let digestFd = null;
if (process.env.AI_DIGEST) {
  digestFd = openSync(process.env.AI_DIGEST, 'w');
  const r6 = v => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v);
  const flat = v => (v instanceof Map ? [...v].map(([k, x]) => [k, flat(x)]) : Array.isArray(v) ? v.map(flat)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x !== 'function' && !(x && x.isObject3D)).map(([k, x]) => [k, (k === 'player' || k === 'record') ? null : flat(x)])) : r6(v));
  const tickOf = match.referee.tick;
  match.referee.tick = dt => {
    const out = tickOf(dt);
    const rows = match.referee.bots.map(b => {
      let mem = null, know = null;
      try { mem = JSON.stringify(flat(b.senses?.memory ?? null)); } catch { mem = 'x'; }
      try { know = JSON.stringify(flat(b.senses?.knowledge?.t0 ?? null)); } catch { know = 'x'; }
      return `${b.name}|${b.firingTarget}|${b.currentBehaviour}|${b.route?.points?.length ?? '-'}|${mem}|${know}|${b.isUnderFire}|${b.timeSinceNearbyShot}`;
    });
    writeSync(digestFd, `${match.clock.toFixed(3)} ${rows.join(' ; ')}\n`);
    return out;
  };
}
const t0 = performance.now();
while (match.step()) { /* play */ }
if (buf.length) writeSync(fd, buf.join('\n') + '\n');
closeSync(fd);
process.stdout.write(JSON.stringify({
  mirror: a.mirror, all: a.all, ms: Math.round(performance.now() - t0), passes: stats.passes, footTicks: stats.footTicks,
  mountTicks: stats.mountTicks, mountBytes: stats.mountBytes, packRolls: stats.packRolls ?? 0,
  packMsPerPass: stats.passes ? +(stats.packMs / stats.passes).toFixed(2) : null, packBytes: stats.bytes,
  missing: Object.fromEntries(stats.missing),
}) + '\n');
