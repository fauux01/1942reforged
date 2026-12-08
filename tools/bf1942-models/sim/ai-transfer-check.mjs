// The bots' AI worker's copy of the collider (viewer ai-transfer.js,
// features/bot-ai-worker): built from a structured clone of what the page
// sends, does it answer every ray, sweep and height the page's own does?
//
// Plays a headless match for a while (so hulls have moved and wrecks are
// switched off), copies the collider as the worker would get it, then asks
// both the same random questions around where the bots stand and compares
// the answers field by field.
//
//   node sim/ai-transfer-check.mjs --viewer viewer-4x --map anzio \
//     --maps viewer-4x/maps/mods/xpack1 --models viewer-4x/models/mods/xpack1 \
//     --bots 32 --time 40 --seed 3 [--queries 20000]

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { viewerDir, loadViewerModules, seedMathRandom, routeConsole } from './env.mjs';
import { realLevel } from './level.mjs';
import { Match } from './match.mjs';
import { mulberry32 } from './rng.mjs';

const a = { map: 'anzio', maps: null, models: null, viewer: null, bots: 32, time: 40, seed: 3, queries: 20000, doctrine: 'commander' };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const k = argv[i].replace(/^--/, '');
  a[k] = ['bots', 'time', 'seed', 'queries'].includes(k) ? Number(argv[++i]) : argv[++i];
}
const viewer = viewerDir(a.viewer);
const M = await loadViewerModules(viewer);
const T = await import(pathToFileURL(path.join(viewer, 'ai-transfer.js')).href);
routeConsole(true);
seedMathRandom(a.seed);
const level = await realLevel(M, { maps: a.maps, models: a.models, map: a.map });
seedMathRandom(a.seed);
const match = new Match({ M, level, botsPerSide: a.bots, botSkill: 0.75, duration: a.time, seed: a.seed, traceEvery: 1,
                          sampleEvery: 1, vehicles: true, sink: () => {}, doctrine: a.doctrine, seats: [], maxPlayers: null });
match.setup();
while (match.step()) { /* play */ }

const page = match.world.collider;
const t0 = performance.now();
const packed = structuredClone(T.packCollider(page));
const t1 = performance.now();
const copy = T.unpackCollider(packed);
const t2 = performance.now();
// A tick's update on its own, as the worker gets it every tick.
T.applyColliderTick(copy, structuredClone(T.packColliderTick(page)));

const rnd = mulberry32(a.seed * 7919);
const spots = match.bots.map(b => b.getPosition()).filter(p => Number.isFinite(p[0]));
for (const [key, m] of page.moved) spots.push([m.x, m.y, m.z]);
const pick = () => spots[Math.floor(rnd() * spots.length)];
const dir = () => { let x, y, z, n; do { x = rnd() * 2 - 1; y = rnd() * 1.2 - 0.7; z = rnd() * 2 - 1; n = Math.hypot(x, y, z); } while (n < 0.1); return [x / n, y / n, z / n]; };
const FIELDS = ['t', 'x', 'y', 'z', 'nx', 'ny', 'nz', 'material', 'kind', 'owner', 'triangle'];
const same = (p, q) => (p === null || q === null ? p === q : FIELDS.every(f => Object.is(p[f], q[f])));
const snap = h => (h ? Object.fromEntries(FIELDS.map(f => [f, h[f]])) : null);

let n = 0, bad = 0, hits = 0, movedHits = 0;
const fails = [];
for (let i = 0; i < a.queries; i++) {
  const [x, y, z] = pick();
  const [dx, dy, dz] = dir();
  const ox = x + (rnd() - 0.5) * 30, oy = y + 1.6 + rnd() * 4, oz = z + (rnd() - 0.5) * 30;
  const kind = i % 4;
  let p, q, label;
  if (kind === 0) { label = 'cast'; p = snap(page.cast(ox, oy, oz, dx, dy, dz, 120)); q = snap(copy.cast(ox, oy, oz, dx, dy, dz, 120)); }
  else if (kind === 1) { label = 'sweepSphere'; p = snap(page.sweepSphere(ox, oy, oz, dx, dy, dz, 15, 0.4)); q = snap(copy.sweepSphere(ox, oy, oz, dx, dy, dz, 15, 0.4)); }
  else if (kind === 2) { label = 'surfaceHeight'; p = page.surfaceHeight(ox, oz); q = copy.surfaceHeight(ox, oz); }
  else { label = 'surfaceHeight(fromY)'; p = page.surfaceHeight(ox, oz, oy); q = copy.surfaceHeight(ox, oz, oy); }
  n++;
  if (p && typeof p === 'object') { hits++; if (p.kind === 'object' && page.moved.has(p.owner)) movedHits++; }
  const ok = typeof p === 'object' ? same(p, q) : Object.is(p, q);
  if (!ok) { bad++; if (fails.length < 5) fails.push({ label, at: [ox, oy, oz], dir: [dx, dy, dz], page: p, copy: q }); }
}
const bytes = (v) => { let s = 0; const walk = o => { if (!o || typeof o !== 'object') return; if (ArrayBuffer.isView(o)) { s += o.byteLength; return; } for (const k in o) walk(o[k]); }; walk(v); return s; };
process.stdout.write(JSON.stringify({
  queries: n, mismatches: bad, hits, movedHits, movedOwners: page.moved.size,
  packMs: +(t1 - t0).toFixed(1), unpackMs: +(t2 - t1).toFixed(1), copyMB: +(bytes(packed) / 1048576).toFixed(1),
  tickBytes: JSON.stringify(T.packColliderTick(page)).length, fails,
}, null, 1) + "\n");
process.exit(bad ? 1 : 0);
