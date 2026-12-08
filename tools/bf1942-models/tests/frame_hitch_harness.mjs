// Drives `viewer-4x/frame-pacing.js` and `viewer-4x/program-keeper.js`
// outside a browser and prints one JSON blob (`tests/test_frame_hitches.py`).
//
// The pacer is fed the callbacks of a 120 Hz screen for two minutes of a
// machine whose CPU needs 5 ms a frame but whose GPU cannot deliver more than
// 60 frames a second: a frame the pacer asks for sooner is drawn at the next
// refresh the GPU allows. That is the Mac on Berlin (CPU 5.7 ms, GPU 17) and
// the shape of any machine whose screen outruns its graphics card.

import { createFramePacing } from './frame-pacing.js';
import { createProgramKeeper } from './program-keeper.js';

const out = {};

function run(seconds, gpuMinGap) {
  const pacing = createFramePacing('auto', { preferMs: 1000 / 60 });
  const refresh = 1000 / 120;
  let lastDraw = -1e9;
  let beat = null;
  const changes = [];
  for (let t = 0; t < seconds * 1000; t += refresh) {
    if (!pacing.due(t)) continue;
    // The GPU is not ready: the browser shows nothing new this refresh.
    if (t - lastDraw < gpuMinGap - 0.5) continue;
    lastDraw = t;
    pacing.drew(t, 5);
    const b = pacing.stats().beat;
    if (b !== beat) { changes.push([Math.round(t), b]); beat = b; }
  }
  return changes;
}

const limited = run(120, 1000 / 60);
out.limited = {
  changes: limited.length,
  last30: limited.filter(([t]) => t >= 90000).length,
  first: limited.slice(0, 12),
};
// A machine that keeps up: the beat goes to the screen's rate and stays.
const free = run(60, 0);
out.free = { changes: free.length, final: free.at(-1)?.[1] ?? null };

// The keeper: a stand-in for three.js's program list, with its release.
{
  const programs = [];
  const renderer = { info: { programs } };
  const acquire = key => {
    let p = programs.find(x => x.cacheKey === key);
    if (p) { p.usedTimes++; return { p, compiled: false }; }
    p = { cacheKey: key, usedTimes: 1 };
    programs.push(p);
    return { p, compiled: true };
  };
  const release = p => {
    if (--p.usedTimes === 0) programs.splice(programs.indexOf(p), 1);
  };
  const keeper = createProgramKeeper(renderer, { cap: 3, onCap: n => { out.capAt = n; } });
  let compiles = 0;
  // A helmet's material made and disposed ten times over, as a bot dies,
  // respawns and changes weapon.
  for (let i = 0; i < 10; i++) {
    const { p, compiled } = acquire('helmet');
    if (compiled) compiles++;
    keeper.keep();
    release(p);
  }
  out.keeper = { compiles, live: programs.length, stats: keeper.stats() };
  // Past the cap, new programs are left to three.js.
  for (const key of ['a', 'b', 'c', 'd']) { acquire(key); keeper.keep(); }
  out.keeperCapped = keeper.stats();
  // Without the keeper the same churn compiles every time.
  const bare = [];
  let bareCompiles = 0;
  for (let i = 0; i < 10; i++) {
    let p = bare.find(x => x.cacheKey === 'helmet');
    if (!p) { p = { cacheKey: 'helmet', usedTimes: 1 }; bare.push(p); bareCompiles++; } else p.usedTimes++;
    if (--p.usedTimes === 0) bare.splice(bare.indexOf(p), 1);
  }
  out.bareCompiles = bareCompiles;
}

console.log(JSON.stringify(out));
