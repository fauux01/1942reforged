// The referee split in two (features/bot-ai-worker, stage 2b), checked in the
// headless match. Without `--two`: the plain match in the split order (one
// referee, `order: 'split'`). With it: two referees, as the page and the
// worker will hold them, in one process and on one random stream:
//
//   - the body's (`role: 'body'`), on the real world: the seats, run-overs,
//     respawns, fire, damage and capture;
//   - the brain's (`role: 'brain'`), on the mirror world (ai-mirror.js) and
//     its own `BotController`s: the strategy and every bot's thinking.
//
// Each pass the body packs what the worker would get (the world, the
// collider's moving part, the hulls, the rounds, the candidates, the seats,
// the events its bots queued, the body fields: ai-brain.js) and the brain
// sends back the input words and the digest, all through `structuredClone`.
// The trace (the brain's bots for what they decided, the world for their
// hit points) must be byte-identical with the one-referee run:
//
//   node sim/ai-split-check.mjs <common args> --out a.jsonl
//   node sim/ai-split-check.mjs <common args> --two --out b.jsonl
//   cmp a.jsonl b.jsonl
//
// common args: --viewer viewer-4x --map anzio --maps ... --models ...
//              --bots 32 --time 60 --seed 3 --doctrine commander

import { openSync, writeSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { viewerDir, loadViewerModules, seedMathRandom, routeConsole } from './env.mjs';
import { realLevel } from './level.mjs';
import { Match } from './match.mjs';

const a = { map: 'anzio', maps: null, models: null, viewer: null, bots: 32, time: 60, seed: 3, doctrine: 'commander', out: null, two: false };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const k = argv[i].replace(/^--/, '');
  if (k === 'two') { a.two = true; continue; }
  // `--worker`: the brain in a Node worker thread (ai-worker-node.mjs), on
  // its own random stream: compared by outcome, not byte for byte.
  if (k === 'worker') { a.two = true; a.worker = true; continue; }
  a[k] = ['bots', 'time', 'seed'].includes(k) ? Number(argv[++i]) : argv[++i];
}
const viewer = viewerDir(a.viewer);
const M = await loadViewerModules(viewer);
const T = await import(pathToFileURL(path.join(viewer, 'ai-transfer.js')).href);
const W = await import(pathToFileURL(path.join(viewer, 'ai-mirror.js')).href);
const B = await import(pathToFileURL(path.join(viewer, 'ai-brain.js')).href);
const AIM = await import(pathToFileURL(path.join(viewer, 'bot-aim.js')).href);
// `AI_FRAME=<bot>@<t>`: that bot's barrel frame as it starts thinking.
const frameAt = process.env.AI_FRAME?.split('@') ?? null;
const probing = !!(process.env.AI_FRAME || process.env.AI_AIR);
const r5 = v => (Array.isArray(v) ? v.map(r5) : typeof v === 'number' ? +v.toFixed(5) : v);
const airAt = process.env.AI_AIR?.split('@') ?? null;
const probeAir = (label, bot, clock) => {
  if (!airAt || bot?.playerId !== airAt[0] || Math.abs(clock - Number(airAt[1])) > 0.05 || !bot.vehicle) return;
  const g = bot._gunBallistics?.();
  const e = g?.node?.matrixWorld?.elements;
  process.stderr.write(JSON.stringify({ label, t: +clock.toFixed(3), gun: e ? r5(Array.from(e)) : null, speed: g?.speed,
    ray: r5(bot.aimRay()), fwd: r5(bot._unitForward3?.()), vel: r5(bot._unitVelocity?.()),
    st: r5(bot.vehicle.drive?.state ? [...bot.vehicle.drive.state.orientation.toArray()] : null),
    node: r5(Array.from(bot.vehicle.node?.matrixWorld?.elements ?? [])) }) + '\n');
};
const probeFrame = (label, bot, clock) => {
  probeAir(label, bot, clock);
  if (!frameAt || bot?.playerId !== frameAt[0] || Math.abs(clock - Number(frameAt[1])) > 0.08) return;
  const f = AIM.barrelFrame(bot);
  const g = f?.group;
  process.stderr.write(JSON.stringify({ label, t: +clock.toFixed(3), wi: bot.weaponIndex, origin: r5(f?.origin), f: r5(f?.f),
    cam: !!g?.cameraNode, ray: g?.cameraNode ? r5((() => { const r = g.aimRay(g.muzzles?.[0] ?? g.node); return [r.origin.x, r.origin.y, r.origin.z, r.dir.x, r.dir.y, r.dir.z]; })()) : null,
    node: r5(Array.from((g?.muzzles?.[0] ?? g?.node)?.matrixWorld?.elements ?? []).slice(12, 15)) }) + '\n');
};
routeConsole(true);
seedMathRandom(a.seed);
const level = await realLevel(M, { maps: a.maps, models: a.models, map: a.map });
seedMathRandom(a.seed);
// `AI_ROLLS=<file>`: the match stream's draws a tick, by phase.
let rollPhase = 'outside';
const rollCounts = new Map();
if (process.env.AI_ROLLS) {
  const seeded = Math.random;
  Math.random = () => { rollCounts.set(rollPhase, (rollCounts.get(rollPhase) ?? 0) + 1); return seeded(); };
}
const fd = openSync(a.out, 'w');
let buf = [];
const sink = line => { buf.push(line); if (buf.length > 4000) { writeSync(fd, buf.join('\n') + '\n'); buf = []; } };
const match = new Match({ M, level, botsPerSide: a.bots, botSkill: 0.75, duration: a.time, seed: a.seed, traceEvery: 1,
                          sampleEvery: 1, vehicles: true, sink, doctrine: a.doctrine, seats: [], maxPlayers: null,
                          order: 'split', role: a.two ? 'body' : null });

let stateBots = () => match.referee.bots;
const stats = { passes: 0, events: 0, packMs: 0, brainMs: 0, digestMs: 0, workerMs: 0, workerMax: 0, ready: null, worldBytes: 0, restBytes: 0, backBytes: 0,
                sideRolls: 0, adoptMs: 0 };
/** Work that must not draw from the match's stream (in the page and the
 *  worker it runs on a thread of its own): on a stream of its own, counted. */
const side = (() => { let x = 0x2545f491; return () => { stats.sideRolls++; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 1e9) / 1e9; }; })();
const aside = f => { const r = Math.random; Math.random = side; try { return f(); } finally { Math.random = r; } };

// The brain in a worker thread: a synchronous call, so the match steps as ever.
let remote = null;
if (a.worker) {
  const { Worker, MessageChannel, receiveMessageOnPort } = await import('node:worker_threads');
  const flagBuf = new SharedArrayBuffer(4);
  const flag = new Int32Array(flagBuf);
  const worker = new Worker(new URL('./ai-worker-node.mjs', import.meta.url), { workerData: { viewer, flag: flagBuf } });
  const { port1, port2 } = new MessageChannel();
  worker.postMessage({ port: port2 }, [port2]);
  await new Promise((resolve, reject) => { worker.once('message', resolve); worker.once('error', reject); });
  worker.unref();
  remote = (msg) => {
    Atomics.store(flag, 0, 0);
    port1.postMessage(msg);
    if (Atomics.wait(flag, 0, 0, 120000) === 'timed-out') throw new Error('the AI worker did not answer');
    let got;
    while (!(got = receiveMessageOnPort(port1))) { /* the reply is on its way */ }
    if (got.message?.type === 'error') throw new Error(`AI worker: ${got.message.error}`);
    return got.message;
  };
}

if (a.two) {
  let body = null, brain = null, link = null, bodyEnv = null;
  stateBots = () => (process.env.AI_STATE_BODY || remote ? body.bots : brain.bots);
  const envOf = match.refereeEnv.bind(match);
  match.refereeEnv = () => {
    bodyEnv = envOf();
    link = B.createBodyLink({ world: () => match.world, units: () => match.stage?.units ?? null, doctrine: bodyEnv.doctrine,
                              calls: B.CALLS.filter(name => typeof bodyEnv[name] === 'function') });
    bodyEnv.brainStrategy = link.strategy;
    return bodyEnv;
  };
  // The match reads the strategy and the covers off its referee: the brain's.
  Object.defineProperty(match, 'strategy', { get: () => brain?.referee?.strategy ?? null, configurable: true });
  Object.defineProperty(match, 'covers', { get: () => brain?.referee?.covers ?? [], configurable: true });

  const create = M.createBotReferee;
  M.createBotReferee = (env) => {
    const r = create(env);
    if (env.role !== 'body') return r;
    body = r;
    const spawn = r.spawn;
    r.spawn = (opts) => {
      const ms = spawn(opts);
      // On the match's stream: the strategy and the controllers keep the
      // `Math.random` they are built under (they draw nothing building).
      const t0 = performance.now();
      if (remote) {
        const init = aside(() => link.attach(r));
        remote({ type: 'seed', seed: (a.seed * 7919) >>> 0 });
        stats.ready = remote(init);
        stats.adoptMs = Math.round(performance.now() - t0);
        return ms;
      }
      const init = structuredClone(aside(() => link.attach(r)));
      // The match's referee answers only these of the page's calls.
      const hooks = { tickBot: bodyEnv.tickBot };
      for (const name of ['onStrategyChange', 'onBotSpot', 'onBotMode', 'onGrenadeWarned', 'botRadio']) hooks[name] = bodyEnv[name];
      brain = B.createBrain({ hooks,
                              random: matchRandom, onBotMade: bot => match.instrument(bot) });
      brain.init(init);
      stats.adoptMs = Math.round(performance.now() - t0);
      if (process.env.AI_NAVCHECK) navCheck(body, brain.referee);
      return ms;
    };
    r.brainPass = brainPass;
    return r;
  };

  function brainPass(dt) {
    const t0 = performance.now();
    const msg = structuredClone(aside(() => link.pack(dt)));
    stats.packMs += performance.now() - t0;
    stats.passes++;
    if (process.env.AI_CANDDBG && stats.passes < 12) {
      const u = match.stage?.units;
      process.stderr.write(`CANDDBG pass ${stats.passes} clock ${body.clock.toFixed(3)} cacheAt ${u?.candidateCache?.at} sent ${!!msg.candidates} n ${msg.candidates?.length}\n`);
    }
    stats.events += msg.events.length + msg.early.length;
    if (process.env.AI_SIZES) {
      stats.sizes ??= {};
      stats.sizes.candLists = (stats.sizes.candLists ?? 0) + (msg.candidates ? stats.passes : 0) * 0 + (msg.candidates ? 1 : 0) * stats.passes;
      stats.candSends = (stats.candSends ?? 0) + (msg.candidates ? 1 : 0);
      for (const k of Object.keys(msg)) stats.sizes[k] = (stats.sizes[k] ?? 0) + (JSON.stringify(msg[k])?.length ?? 0);
      const m = msg.mounts ?? [];
      for (const [, , p] of m) for (const k of Object.keys(p)) stats.sizes[`mount.${k}`] = (stats.sizes[`mount.${k}`] ?? 0) + (JSON.stringify(p[k])?.length ?? 0);
      for (const k of Object.keys(msg.mounts?.[0]?.[2]?.fixed ?? {})) { /* per-field below */ }
      for (const [, , p] of m) for (const k of Object.keys(p.fixed ?? {})) stats.sizes[`fixed.${k}`] = (stats.sizes[`fixed.${k}`] ?? 0) + (JSON.stringify(p.fixed[k])?.length ?? 0);
      for (const c of msg.candidates ?? []) for (const k of Object.keys(c)) stats.sizes[`cand.${k}`] = (stats.sizes[`cand.${k}`] ?? 0) + (JSON.stringify(c[k])?.length ?? 0);
    }
    if (stats.passes % 300 === 1) {
      stats.worldBytes = JSON.stringify(msg.world).length;
      stats.restBytes = JSON.stringify({ ...msg, world: undefined }).length;
    }
    if (!remote && (frameAt || airAt)) probeAll(msg);
    const t1 = performance.now();
    const reply = remote ? remote(msg) : structuredClone(brain.pass(msg));
    stats.brainMs += performance.now() - t1;
    if (remote) {
      stats.workerMs += reply.ms ?? 0;
      stats.workerMax = Math.max(stats.workerMax, reply.ms ?? 0);
      // The calls the page answers, by the body's bots.
      for (const [name, ...args] of reply.calls ?? []) {
        if (name === 'onStrategyChange') bodyEnv.onStrategyChange?.(...args);
        else bodyEnv[name]?.(link.byId.get(args[0]), ...args.slice(1));
      }
    }
    if (stats.passes % 300 === 1) stats.backBytes = JSON.stringify(reply).length;
    const t2 = performance.now();
    link.apply(reply);
    stats.digestMs += performance.now() - t2;
  }

  // The probes compare the page's bot with the brain's before it thinks: the
  // brain's side of the pass laid down first (its `pass` does it again).
  function probeAll(msg) {
    if (frameAt && Math.abs(match.clock - Number(frameAt[1])) < 0.02) {
      const bb = brain.byId.get(frameAt[0]), pb = body.bots.find(b => b.playerId === frameAt[0]);
      const tgt = frameAt[2] ?? bb.firingTarget;
      const pick = (w, m) => { const p = w.player(tgt); const t = m?.occupancy?.turret;
        return { tgt, soldier: p?.soldier && r5([p.soldier.x, p.soldier.y, p.soldier.z, p.soldier.stance, p.soldier.speed]),
                 vel: r5(p?.soldier?.body?.body?.velocity ? [p.soldier.body.body.velocity.x, p.soldier.body.body.velocity.y, p.soldier.body.body.velocity.z] : null),
                 hv: r5(m?.hullVelocity?.() ? Object.values(m.hullVelocity()).slice(0, 3) : null),
                 turret: t ? r5([t.turretYawRadians?.(), t.headingRadians?.(), t.elevationRadians?.(), t.yawLimitsRadians?.()]) : null,
                 me: r5(w.player(frameAt[0])?.position ?? null) }; };
      aside(() => process.stderr.write(JSON.stringify({ label: 'state', t: match.clock, page: pick(match.world, pb.vehicle), mirror: pick(brain.mirror, bb.vehicle) }) + '\n'));
    }
    for (const bot of brain.bots) {
      aside(() => probeFrame('mirror', bot, match.clock));
      const b = link.byId.get(bot.playerId), wi = b.weaponIndex;
      b.weaponIndex = bot.weaponIndex;
      aside(() => probeFrame('page', b, match.clock));
      b.weaponIndex = wi;
    }
  }

  // The trace reads the brain's bots (what they decided) and the body's
  // respawn timers.
  const traceOf = match.trace.bind(match);
  match.trace = () => {
    // A worker's brain gets the tick's end with the next pass, as the page's.
    if (remote) { link.flushEarly(); return traceOf(); }
    // The events of the tick's end (the fire, a redeploy; the step's damage
    // comes later) reach the brain before the next world does: the page
    // sends them ahead of its next pack (ai-brain.js `flushEarly`).
    brain.replay(structuredClone(link.takeEarly()));
    // The trace reads the world through the brain's orders (an area's
    // owner after the capture): the mirror as the world stands now. The next
    // pass lays the world again before the brain thinks.
    brain.mirror.apply(structuredClone(aside(() => W.packWorld(match.world))));
    // ...and, for the comparison only, the body's fields as they stand (the
    // next pass sends them again before the brain reads them).
    if (stateFd) B.applyFields(brain.byId, structuredClone(B.packFields(body.bots, B.BODY_FIELDS)), B.BODY_FIELDS);
    for (const bot of brain.bots) bot._respawnIn = link.byId.get(bot.playerId)?._respawnIn;
    Object.defineProperty(match, 'bots', { get: () => brain.bots, configurable: true });
    try { return traceOf(); } finally { delete match.bots; }
  };
}

/** `AI_NAVCHECK`: the body's and the brain's infantry maps and floors. */
function navCheck(body, brain) {
  const cmp = (x, y, path = '', out = [], d = 0) => {
    if (out.length > 12 || d > 5) return out;
    if (ArrayBuffer.isView(x) || ArrayBuffer.isView(y)) {
      if (!x || !y || x.length !== y.length) { out.push(`${path} len ${x?.length} ${y?.length}`); return out; }
      let n = 0, first = -1; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) { n++; if (first < 0) first = i; }
      if (n) out.push(`${path} ${n} of ${x.length} differ, first ${first}`);
      return out;
    }
    if (x && y && typeof x === 'object' && typeof y === 'object') {
      if (x instanceof Map) { if (x.size !== y.size) out.push(`${path} size ${x.size} ${y.size}`); return out; }
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (typeof x[k] !== 'function') cmp(x[k], y[k], `${path}.${k}`, out, d + 1);
      return out;
    }
    if (typeof x !== 'object' && !Object.is(x, y)) out.push(`${path} ${String(x).slice(0, 40)} ${String(y).slice(0, 40)}`);
    return out;
  };
  process.stderr.write(JSON.stringify({ nav: cmp(body.navGrid, brain.navGrid, 'nav'), floors: cmp(body.floors, brain.floors, 'floors') }) + '\n');
}
// The match's own stream, as the bots' controllers capture it at birth.
const matchRandom = Math.random;

// The one-referee run packs too, and drops the pack: packing refreshes the
// hulls' scene matrices (it sends them current), which later page code
// reads as they stand. Both runs then leave the page's scene alike.
if (!a.two) {
  const create = M.createBotReferee;
  M.createBotReferee = (env) => {
    const r = create(env);
    const brainPassOf = r.brainPass;
    r.brainPass = (dt) => {
      aside(() => {
        const world = match.world;
        for (const bot of r.bots) if (bot.vehicle) W.packMount(bot.vehicle, null, world);
        W.packGuns(world.guns, W.groupRefs(r.bots));
        W.packUnits(match.stage?.units ?? null, world);
        for (const c of match.stage?.units?.candidates() ?? []) W.packCandidate(c, undefined, world);
      });
      for (const bot of r.bots) aside(() => probeFrame('one', bot, match.clock));
      return brainPassOf(dt);
    };
    return r;
  };
}

// `AI_STATE=<file>[@<bot>]`: every bot's own fields after each tick, one line
// a bot (the brain's bots in `--two`), to find the first field two runs part on.
const stateOut = process.env.AI_STATE ? process.env.AI_STATE.split('@') : null;
const stateFd = stateOut ? openSync(stateOut[0], 'w') : null;
const SKIP = new Set(['world', 'navGrid', 'covers', 'floors', 'vehicle', 'vehicleCandidates', 'enemyTables', 'unitInfoOf',
                      'waypoints', 'random', 'onSpot', 'onBrainMode', '_simRec', '_generate', 'input', 'memory', 'weaponData',
                      '_mags', '_heat', '_noData', '_supplyWired', '_wasFiring', '_hands', '_handsAt', '_respawnIn', '_deathTold',
                      '_firstSpawn', '_throwRound', '_altRound', '_fireCooldownFresh', '_simFiredMount', '_simAirborne', '_lodDt',
                      'kit', 'kitPrimary', 'lives', 'name', 'botSkill', 'controlInfo', 'viewDistance', 'team']);
const flat = (v, d = 0) => {
  if (typeof v === 'number') return Number.isFinite(v) ? +v.toFixed(6) : String(v);
  if (!v || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
  if (v.isObject3D || v.isMirrorNode || d > 3) return '#';
  if (v instanceof Map) return [...v].slice(0, 64).map(([k, x]) => [typeof k === 'object' ? '#' : k, flat(x, d + 1)]);
  if (v instanceof Set) return [...v].map(x => (typeof x === 'object' ? '#' : x));
  if (ArrayBuffer.isView(v)) return Array.from(v.subarray(0, 64), x => flat(x, d + 1));
  if (Array.isArray(v)) return v.slice(0, 64).map(x => flat(x, d + 1));
  const o = {};
  for (const k of Object.keys(v).sort()) { if (k === 'player' || k === 'record' || k === 'order' || k.startsWith('__')) continue; const x = flat(v[k], d + 1); if (x !== undefined) o[k] = x; }
  return o;
};
const writeState = bots => {
  if (!stateFd) return;
  const lines = [];
  for (const b of bots) {
    if (stateOut[1] && b.playerId !== stateOut[1]) continue;
    const o = {};
    for (const k of Object.keys(b).sort()) {
      if (SKIP.has(k)) continue;
      const x = flat(b[k]);
      if (x === undefined) continue;
      const j = JSON.stringify(x) ?? 'u';
      // A field's hash, or its value where it is short.
      o[k] = j.length <= 120 || k === process.env.AI_STATE_KEY ? x : `#${createHash('md5').update(j).digest('hex').slice(0, 10)}`;
    }
    o.veh = b.vehicle ? [b.vehicle.template, b.vehicle.seatId] : null;
    lines.push(`${match.clock.toFixed(3)} ${b.playerId} ${JSON.stringify(o)}`);
  }
  writeSync(stateFd, lines.join('\n') + '\n');
};
{
  const traceOf = match.trace.bind(match);
  match.trace = () => { const r = traceOf(); aside(() => writeState(stateBots())); return r; };
}

match.setup();
// `AI_STACK=<victim>@<t>`: the call that damages him then, with its stack.
if (process.env.AI_STACK) {
  const [who, at] = process.env.AI_STACK.split('@');
  const r = match.referee;
  const landed = r.damageLanded;
  r.damageLanded = (playerId, lost, attackerId, attackerPos, opts) => {
    if (playerId === who && Math.abs(match.clock - Number(at)) < 0.1) {
      process.stderr.write(`DAMAGE ${match.clock.toFixed(3)} ${playerId} lost ${lost} by ${attackerId} ${JSON.stringify({ ...opts, hit: undefined })}\n${new Error().stack.split('\n').slice(1, 12).join('\n')}\n`);
    }
    return landed(playerId, lost, attackerId, attackerPos, opts);
  };
}
// `AI_FIRE=<bot>@<t0>@<t1>`: his incoming fire between t0 and t1, as his
// brain takes it (the strength it weighs), with where the call came from.
if (process.env.AI_FIRE) {
  const [who, t0, t1] = process.env.AI_FIRE.split('@');
  const PERC = await import(pathToFileURL(path.join(viewer, 'bot-perception.js')).href);
  const of = M.BotController.prototype.onIncomingFire;
  M.BotController.prototype.onIncomingFire = function (...args) {
    if (this.playerId === who && match.clock >= Number(t0) && match.clock <= Number(t1) && (!a.two || this.world !== match.world)) {
      const st = PERC.fireObjectStrength(this, args[0], args[4] ?? 1, args[5]);
      process.stderr.write(`FIRE ${match.clock.toFixed(3)} now=${this._now} args=${JSON.stringify(args.map(r5))} strength=${st} type=${this._myType()} info=${JSON.stringify(this._unitInfo(args[0]))?.slice(0, 160)}\n${new Error().stack.split('\n').slice(2, 6).join('\n')}\n`);
    }
    return of.apply(this, args);
  };
}
let rollFd = null;
if (process.env.AI_ROLLS) {
  rollFd = openSync(process.env.AI_ROLLS, 'w');
  const r = match.referee;
  for (const [k, label] of [['bodyBefore', 'before'], ['brainPass', 'brain'], ['bodyAfter', 'after'], ['captureTick', 'capture']]) {
    const f = r[k];
    r[k] = (...args) => { const was = rollPhase; rollPhase = label; try { return f(...args); } finally { rollPhase = was; } };
  }
  const stepOf = match.world.step.bind(match.world);
  match.world.step = (...args) => { const was = rollPhase; rollPhase = 'step'; try { return stepOf(...args); } finally { rollPhase = was; } };
  const traceOf = match.trace;
  match.trace = () => {
    const out = traceOf();
    writeSync(rollFd, `${match.clock.toFixed(3)} ${JSON.stringify(Object.fromEntries([...rollCounts].sort()))}\n`);
    rollCounts.clear();
    return out;
  };
}
// `AI_WORLD=<file>`: the world's hash after each tick (its players, hulls,
// rounds and pending words), by part, to find the first tick two runs part on.
if (process.env.AI_WORLD) {
  const fdw = openSync(process.env.AI_WORLD, 'w');
  const h = v => createHash('md5').update(JSON.stringify(v)).digest('hex').slice(0, 8);
  const traceOf = match.trace;
  match.trace = () => {
    const out = traceOf();
    aside(() => {
      const w = match.world;
      const pk = W.packWorld(w);
      const rounds = [...(w.guns?.projectiles ?? []), ...(w.guns?.tracers ?? [])].map(sh => [sh.mesh?.position?.x, sh.mesh?.position?.y, sh.mesh?.position?.z, sh.age]);
      const words = [...w.players.values()].map(p => [p.id, p.pending ? JSON.stringify(p.pending) : null]);
      const parts = { players: h(pk.players), flags: h(pk.flags), rounds: h(rounds), words: h(words) };
      const per = Object.fromEntries(pk.players.map(r => [r[0], h(r)]));
      for (const [id, word] of words) if (word) per[`${id}:word`] = process.env.AI_WORLD_WORDS ? word : h(word);
      writeSync(fdw, `${match.clock.toFixed(3)} ${JSON.stringify(parts)} ${JSON.stringify(per)}\n`);
    });
    return out;
  };
}
const t0 = performance.now();
while (match.step()) { /* play */ }
if (buf.length) writeSync(fd, buf.join('\n') + '\n');
closeSync(fd);
const per = v => (stats.passes ? +(v / stats.passes).toFixed(3) : null);
process.stdout.write(JSON.stringify({
  two: a.two, ms: Math.round(performance.now() - t0), passes: stats.passes, events: stats.events, adoptMs: stats.adoptMs,
  sideRolls: stats.sideRolls, packMs: per(stats.packMs), brainMs: per(stats.brainMs), digestMs: per(stats.digestMs),
  worldBytes: stats.worldBytes, restBytes: stats.restBytes, backBytes: stats.backBytes,
  ...(remote ? { worker: { ready: stats.ready, msPerPass: per(stats.workerMs), maxMs: +stats.workerMax.toFixed(1) } } : {}),
  outcome: outcome(),
  ...(stats.sizes ? { candSends: stats.candSends, sizesPerPass: Object.fromEntries(Object.entries(stats.sizes).map(([k, v]) => [k, Math.round(v / stats.passes)]).sort((x, y) => y[1] - x[1]).slice(0, 40)) } : {}),
}) + '\n');

/** The match's outcome: tickets, kills and deaths a side, captures. */
function outcome() {
  const ev = match.events ?? [];
  const kills = { 1: 0, 2: 0 }, deaths = { 1: 0, 2: 0 };
  for (const e of ev) if (e.type === 'kill') { deaths[e.victimSide] = (deaths[e.victimSide] ?? 0) + 1; if (e.killerSide && e.killerSide !== e.victimSide) kills[e.killerSide]++; }
  return { tickets: { ...match.tickets }, kills, deaths, captures: ev.filter(e => e.type === 'capture').length,
           mounts: ev.filter(e => e.type === 'mount').length, redeploys: ev.filter(e => e.type === 'redeploy').length,
           owners: match.controlPoints?.map(f => f.team ?? 0) ?? null };
}
process.exit(0);
