// What the bots' AI reads and writes of the world, recorded over a match
// (features/bot-ai-worker, stage 1): the list the worker's mirror is built
// from.
//
// Runs a headless match as `run.mjs` does, with the world, the collider and a
// mounted bot's vehicle record wrapped in a recording proxy while the AI
// reads them: inside `BotController.tick` (tag `tick`) and in the referee's
// own code around it (tag `referee`). Each property path is counted once per
// read (array indices and map keys folded to `[]`), a call is `name()`, and
// the first callers of each path are kept (file:line). Values are not
// changed: a call runs on the real object, and what it returns is wrapped in
// turn, so the match plays as it does unrecorded, slower.
//
//   node sim/ai-reads.mjs --viewer viewer-4x --map anzio \
//     --maps viewer-4x/maps/mods/xpack1 --models viewer-4x/models/mods/xpack1 \
//     --bots 32 --time 60 --seed 3 --doctrine commander [--json out.json]

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { viewerDir, loadViewerModules, seedMathRandom, routeConsole } from './env.mjs';
import { syntheticLevel, realLevel } from './level.mjs';
import { Match } from './match.mjs';

function args(argv) {
  const a = { map: null, maps: null, models: null, viewer: null, bots: 32, time: 60, seed: 3, doctrine: null, json: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], next = () => argv[++i];
    if (k === '--map') a.map = next();
    else if (k === '--maps') a.maps = next();
    else if (k === '--models') a.models = next();
    else if (k === '--viewer') a.viewer = next();
    else if (k === '--bots') a.bots = Number(next());
    else if (k === '--time') a.time = Number(next());
    else if (k === '--seed') a.seed = Number(next());
    else if (k === '--doctrine') a.doctrine = next();
    else if (k === '--json') a.json = next();
    else throw new Error(`unknown argument ${k}`);
  }
  return a;
}

// ---- the recorder ------------------------------------------------------------

const reads = new Map();      // `${tag} ${path}` -> { n, callers: Map }
let tag = 'referee';
const MAX_DEPTH = 7;
const KEEP_CALLERS = 4;
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function callerOf() {
  const lines = String(new Error().stack).split('\n').slice(3);
  for (const l of lines) {
    if (l.includes('ai-reads.mjs')) continue;
    const m = /\(?(file:\/\/)?([^()\s]+):(\d+):\d+\)?$/.exec(l.trim());
    if (m) return `${path.relative(ROOT, m[2])}:${m[3]}`;
  }
  return '?';
}

function note(p, kind) {
  const key = `${tag} ${kind} ${p}`;
  let r = reads.get(key);
  if (!r) reads.set(key, r = { n: 0, callers: new Map() });
  r.n++;
  if (r.callers.size < KEEP_CALLERS) {
    const c = callerOf();
    r.callers.set(c, (r.callers.get(c) ?? 0) + 1);
  } else if (r.n % 997 === 0) {
    // Now and then, a fresh caller (a path read from many places).
    const c = callerOf();
    if (!r.callers.has(c) && r.callers.size < 12) r.callers.set(c, 1);
  }
}

const RAW = Symbol('raw');
const proxies = new WeakMap();   // target -> Map(path -> proxy)
const unwrap = v => (v && (typeof v === 'object' || typeof v === 'function') && v[RAW]) || v;
const fold = p => (typeof p === 'string' && /^\d+$/.test(p) ? '[]' : String(p));

function wrap(v, p, depth = 0) {
  if (!v || (typeof v !== 'object' && typeof v !== 'function')) return v;
  if (v[RAW]) return v;
  if (depth > MAX_DEPTH) return v;
  // Typed arrays and three.js math are leaves: their reads are numbers.
  if (ArrayBuffer.isView(v)) { note(p, 'buffer'); return v; }
  if (v.isVector3 || v.isQuaternion || v.isMatrix4 || v.isEuler || v.isVector2 || v.isColor) {
    note(p, 'math'); return v;
  }
  let byPath = proxies.get(v);
  if (!byPath) proxies.set(v, byPath = new Map());
  const hit = byPath.get(p);
  if (hit) return hit;
  const isMapLike = v instanceof Map || v instanceof Set;
  const proxy = new Proxy(v, {
    get(t, prop) {
      if (prop === RAW) return t;
      if (typeof prop === 'symbol') {
        const s = Reflect.get(t, prop, t);
        if (prop === Symbol.iterator && typeof s === 'function') {
          note(`${p}[iterate]`, 'read');
          return function* () {
            for (const x of s.call(t)) {
              if (Array.isArray(x) && isMapLike) yield [x[0], wrap(x[1], `${p}.[]`, depth + 1)];
              else yield wrap(x, `${p}.[]`, depth + 1);
            }
          };
        }
        return typeof s === 'function' ? s.bind(t) : s;
      }
      const q = `${p}.${fold(prop)}`;
      let val;
      try { val = Reflect.get(t, prop, t); } catch (e) { note(q, 'throws'); throw e; }
      if (typeof val === 'function') {
        if (prop === 'constructor') return val;
        return function (...a) {
          note(`${q}()`, 'call');
          const r = val.apply(t, a.map(unwrap));
          // Map/Set iteration helpers hand back iterators of real values.
          if (isMapLike && (prop === 'values' || prop === 'entries' || prop === 'forEach' || prop === 'keys')) return r;
          return wrap(r, `${q}()`, depth + 1);
        };
      }
      note(q, 'read');
      return wrap(val, q, depth + 1);
    },
    set(t, prop, value) {
      note(`${p}.${fold(prop)}`, 'write');
      return Reflect.set(t, prop, unwrap(value), t);
    },
    has(t, prop) { return Reflect.has(t, prop); },
  });
  byPath.set(p, proxy);
  return proxy;
}

// ---- the match -----------------------------------------------------------------

const a = args(process.argv.slice(2));
const viewer = viewerDir(a.viewer);
const M = await loadViewerModules(viewer);
routeConsole(true);
seedMathRandom(a.seed);
const level = a.map
  ? await realLevel(M, { maps: a.maps ?? path.join(viewer, 'maps'), models: a.models ?? path.join(viewer, 'models'), map: a.map })
  : syntheticLevel(M, { vehicles: true });
seedMathRandom(a.seed);

// The referee's world, wrapped (tag `referee` outside a bot's tick).
const envOf = Match.prototype.refereeEnv;
Match.prototype.refereeEnv = function () {
  const env = envOf.call(this);
  const real = env.world;
  env.world = () => wrap(real(), 'world');
  return env;
};
// A bot's own reads, inside its tick.
const tickOf = M.BotController.prototype.tick;
M.BotController.prototype.tick = function (dt, now) {
  const w = this.world, v = this.vehicle, c = this.vehicleCandidates;
  const was = tag;
  tag = 'tick';
  this.world = wrap(w, 'world');
  if (v) this.vehicle = wrap(v, 'bot.vehicle');
  if (c) this.vehicleCandidates = wrap(c, 'bot.vehicleCandidates');
  try { return tickOf.call(this, dt, now); } finally {
    this.world = w;
    if (v && unwrap(this.vehicle) === v) this.vehicle = v;
    if (c && unwrap(this.vehicleCandidates) === c) this.vehicleCandidates = c;
    tag = was;
  }
};

const match = new Match({ M, level, botsPerSide: a.bots, botSkill: 0.75, duration: a.time, seed: a.seed,
                          traceEvery: 1, sampleEvery: 1, vehicles: true, sink: () => {}, doctrine: a.doctrine,
                          seats: [], maxPlayers: null });
const t0 = performance.now();
match.setup();
while (match.step()) { /* play it out */ }
const ms = Math.round(performance.now() - t0);

const rows = [...reads].map(([k, r]) => {
  const [t, kind, ...rest] = k.split(' ');
  return { tag: t, kind, path: rest.join(' '), n: r.n, callers: [...r.callers.keys()] };
}).sort((x, y) => (x.tag === y.tag ? x.path.localeCompare(y.path) : x.tag.localeCompare(y.tag)));
if (a.json) writeFileSync(a.json, JSON.stringify({ level: level.name, bots: a.bots, time: a.time, ms, rows }, null, 1));
process.stdout.write(`${rows.length} paths, ${ms} ms\n`);
for (const r of rows) process.stdout.write(`${r.tag.padEnd(7)} ${r.kind.padEnd(6)} ${String(r.n).padStart(9)}  ${r.path}   <- ${r.callers.slice(0, 2).join(', ')}\n`);
