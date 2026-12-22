// The 63-bot benchmark, run headless on this machine's own GPU
// (features/benchmark-63-bots).
//
//   node tools/bf1942-models/bench_63.mjs                  # 3 runs, Berlin, 1920x1080
//   node tools/bf1942-models/bench_63.mjs --runs 1 --profile
//   node tools/bf1942-models/bench_63.mjs --params "fieldgear=0&canister=0" --label nogear
//
// It opens the page's own fixed scenario (`?bench`, viewer-4x/bench-scenario.js)
// in the installed Google Chrome, headless with the real GPU (ANGLE on Metal on
// a Mac) and vsync and the frame-rate limit off, so the frame times are the
// page's own and no hidden-tab throttling touches them. Nothing else is driven:
// the page takes itself through the briefing to the free camera, warms up,
// measures and logs a `[bench] {...}` line, which this reads.
//
// `--profile` also records a CPU profile (DevTools `Profiler`, 1 ms sampling)
// over the measured window's last 20 s and sums the main thread's self time by file and by
// function. It costs a little, so its run's frame times are not the ones to
// compare.
//
// Options: --url (http://localhost:5274), --map (berlin), --runs (3),
// --warm (60 s), --secs (30 s), --size (1920x1080 CSS), --dpr (1), --seed (1), --params
// (extra query), --label, --out (a JSON file for the runs), --port (9341),
// --vsync (normal Chrome pacing), --sweep (turn through 360 degrees every 12 seconds),
// --headful (a visible window instead), --shot <file> (a picture at the end),
// --cpuprofile <file> (the raw profile, for DevTools' Performance panel),
// --video <preset number or JSON> (the stored OPTIONS > VIDEO; none is the defaults),
// --play (a spawned player kept in the fight, not the free camera; with --secs 300 a soak: a line every 15 s),
// --inject <file> (a script run in the page before its own), --eval <file> (a script run in the page after the scenario, its value printed),
// --ab (after the scenario, the page's A/B run of its switches in the same fight).

import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const flag = name => process.argv.includes(`--${name}`);

const CHROME = arg('chrome', process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome');
const base = arg('url', 'http://localhost:5274');
const map = arg('map', 'berlin');
const runs = Number(arg('runs', 3));
const warm = Number(arg('warm', 60));
const secs = Number(arg('secs', 30));
const [W, H] = arg('size', '1920x1080').split('x').map(Number);
const dpr = Number(arg('dpr', 1));
if (!(dpr > 0 && dpr <= 4)) throw new Error('--dpr must be in (0, 4]');
const seed = arg('seed', '1');
const extra = arg('params', '');
const label = arg('label', '');
const out = arg('out', null);
const port = Number(arg('port', 9341));
const profile = flag('profile');
// --video '{"graphicsQuality":3,...}' or a preset's number (3: High): the player's stored OPTIONS > VIDEO.
const { PRESETS } = await import('./viewer-4x/video-settings.js');
const video = arg('video', null) === null ? null
  : PRESETS[arg('video')] ? { ...PRESETS[arg('video')], renderScale: 100 } : JSON.parse(arg('video'));

function pageUrl() {
  const q = new URLSearchParams({ ...(flag('ab') || flag('phases') ? { shots: '1' } : {}), map, mode: 'CoOp', team: '1', botSkill: '0.5', mute: '1', bench: '1',
    benchwarm: String(warm), benchsecs: String(secs), seed });
  if (flag('sweep')) q.set('benchsweep', '1');
  if (flag('play')) { q.set('shots', '1'); q.set('nopreserve', '1'); q.set('benchplay', '1'); }
  for (const [k, v] of new URLSearchParams(extra)) q.set(k, v);
  return `${base.replace(/\/$/, '')}/map.html?${q}`;
}

async function launch() {
  const dir = mkdtempSync(join(tmpdir(), 'bench63-'));
  const args = [`--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check',
    ...(flag('headful') ? [] : ['--headless=new']),
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    ...(flag('vsync') ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit']),
    '--autoplay-policy=no-user-gesture-required', '--mute-audio', `--window-size=${W},${H}`, '--force-device-scale-factor=1',
    'about:blank'];
  const proc = spawn(CHROME, args, { stdio: 'ignore' });
  // The browser and its profile (some 300 MB of cached level) go with the run, however it ends. A timer did this once,
  // and `process.exit` below never let it fire: 273 profiles, 88 GB.
  const leave = () => {
    proc.kill('SIGKILL');
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } catch (e) { console.error(`left behind: ${dir} (${e.code})`); }
  };
  process.on('exit', leave);
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(s, () => process.exit(1));
  let list = null;
  for (let i = 0; i < 80 && !list; i++) {
    try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await new Promise(r => setTimeout(r, 250)); }
  }
  if (!list) throw new Error('Chrome did not open its debugging port');
  const ws = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    for (const l of listeners) l(m);
  };
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const close = () => { try { ws.close(); } catch { /* gone */ } leave(); };
  return { send, listeners, close };
}

/** Self time by file and by function from a DevTools CPU profile. */
function attribute(prof) {
  const byId = new Map(prof.nodes.map(n => [n.id, n]));
  const self = new Map();
  const dt = prof.timeDeltas;
  for (let i = 0; i < prof.samples.length; i++) self.set(prof.samples[i], (self.get(prof.samples[i]) ?? 0) + (dt[i] ?? 0));
  const total = [...self.values()].reduce((a, b) => a + b, 0) || 1;
  const files = new Map(), fns = new Map();
  for (const [nid, us] of self) {
    const f = byId.get(nid).callFrame;
    const file = f.url ? f.url.split('/').pop().split('?')[0] : `(${f.functionName || 'native'})`;
    files.set(file, (files.get(file) ?? 0) + us);
    const fn = `${f.functionName || '(anon)'} ${file}:${f.lineNumber + 1}`;
    fns.set(fn, (fns.get(fn) ?? 0) + us);
  }
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, us]) => [k, +(100 * us / total).toFixed(1)]);
  return { files: top(files, 25), functions: top(fns, 40) };
}

async function runOnce(n) {
  const b = await launch();
  const t0 = Date.now();
  let result = null;
  let abRows = null;
  const errors = [];
  b.listeners.push((m) => {
    if (m.method === 'Runtime.consoleAPICalled') {
      const text = m.params.args.map(a => a.value ?? a.description ?? '').join(' ');
      if (text.startsWith('[bench] ')) result = JSON.parse(text.slice(8));
      else if (text.startsWith('[ab] ')) abRows = JSON.parse(text.slice(5));
      else if (m.params.type === 'error') errors.push(text.slice(0, 300));
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(String(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text).slice(0, 300));
    }
  });
  // Chrome's window size includes browser decorations, even headless.
  const metrics = await b.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: dpr, screenWidth: W, screenHeight: H, mobile: false });
  if (metrics.error) { b.close(); throw new Error(metrics.error.message); }
  if (video) {
    await b.send('Page.enable');
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('bf42-mesh-video', ${JSON.stringify(JSON.stringify(video))}); } catch {}` });
  }
  if (arg('inject', null)) {
    await b.send('Page.enable');
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: readFileSync(arg('inject'), 'utf8') });
  }
  await b.send('Runtime.enable');
  if (profile) { await b.send('Profiler.enable'); await b.send('Profiler.setSamplingInterval', { interval: 1000 }); }
  const url = pageUrl();
  await b.send('Page.navigate', { url });
  let profiling = false;
  let prof = null;
  const limit = (warm + secs + 240) * 1000;
  while (!result && Date.now() - t0 < limit) {
    await new Promise(r => setTimeout(r, 500));
    if (profile && !profiling) {
      const r = await b.send('Runtime.evaluate', { expression: `(s => s?.phase === 'measure' && performance.now() - s.measureAt >= ${Math.max(0, secs - 20) * 1000})(window.__benchScenario)`, returnByValue: true });
      if (r.result?.result?.value === true) { await b.send('Profiler.start'); profiling = true; }
    }
  }
  if (profiling) prof = (await b.send('Profiler.stop')).result?.profile ?? null;
  if (flag('ab') && result) {
    // The page's A/B run (bench.js `startAB`) in the same fight: each switch
    // the page lists flipped off and on in alternating windows.
    await b.send('Runtime.evaluate', { expression: "window.__bench.startAB(rows => console.info('[ab] ' + JSON.stringify(rows)))" });
    const t1 = Date.now();
    while (!abRows && Date.now() - t1 < 600000) await new Promise(r => setTimeout(r, 500));
    result.ab = abRows;
  }
  if (flag('phases') && result) {
    // The page's phase run (bench.js `start`): each big part switched off in turn, in the same fight.
    let rows = null;
    b.listeners.push((m) => { if (m.method === 'Runtime.consoleAPICalled') { const t = m.params.args.map(a => a.value ?? '').join(' '); if (t.startsWith('[phases] ')) rows = JSON.parse(t.slice(9)); } });
    await b.send('Runtime.evaluate', { expression: "window.__bench.start(rows => console.info('[phases] ' + JSON.stringify(rows)))" });
    const t1 = Date.now();
    while (!rows && Date.now() - t1 < 300000) await new Promise(r => setTimeout(r, 500));
    result.phases = rows;
  }
  if (arg('eval', null) && result) {
    const r = await b.send('Runtime.evaluate', { expression: readFileSync(arg('eval'), 'utf8'), awaitPromise: true, returnByValue: true });
    console.log(`run ${n} eval:`, r.result?.exceptionDetails?.exception?.description ?? r.result?.result?.value);
  }
  const shot = arg('shot', null);
  if (shot && result) {
    const r = await b.send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
    writeFileSync(shot.replace(/(\.jpe?g)?$/, `-${n}.jpg`), Buffer.from(r.result.data, 'base64'));
  }
  b.close();
  if (!result) throw new Error(`run ${n}: no result after ${Math.round((Date.now() - t0) / 1000)} s${errors.length ? '; ' + errors.slice(0, 3).join(' | ') : ''}`);
  if (prof) result.profile = attribute(prof);
  if (prof && arg('cpuprofile', null)) writeFileSync(arg('cpuprofile').replace(/(\.cpuprofile)?$/, `-${n}.cpuprofile`), JSON.stringify(prof));
  result.errors = errors.slice(0, 10);
  result.url = url;
  return result;
}

const results = [];
for (let i = 1; i <= runs; i++) {
  const r = await runOnce(i);
  results.push(r);
  const p = r.parts ?? {};
  console.log(`run ${i}: fps ${r.fps}  frame ms ${r.frameMs.median} (p99 ${r.frameMs.p99})  1% low ${r.low1Fps}  js ${r.jsMs.median} (p90 ${r.jsMs.p90})`
    + `  draws ${r.draws.mean}  tris ${Math.round(r.tris.mean / 1000)}k  ai ${p.ai} world ${p.world} visuals ${p.visuals} fx ${p.fxTicks} draw ${p.draw}`);
  for (const t of r.timeline ?? []) console.log(`  t+${String(t.s).padStart(3)}s fps ${t.fps}  js ${t.jsMs.median} (p90 ${t.jsMs.p90})  frame p99 ${t.frameMs.p99}  hitches ${t.hitches40}  draw ${t.parts.draw} sim ${t.parts.sim} visuals ${t.parts.visuals} world ${t.parts.world} fx ${t.parts.fxTicks} present ${t.parts['p:present']}  draws ${t.draws.mean}`
    + `  objects ${t.state?.objects} shown ${t.state?.meshesShown} geo ${t.state?.geometries} tex ${t.state?.textures} heap ${t.state?.heapMB}`);
  if (r.profile) {
    console.log('  self time by file (%):', r.profile.files.slice(0, 15).map(([f, v]) => `${f} ${v}`).join(', '));
    console.log('  top functions (%):\n   ' + r.profile.functions.slice(0, 25).map(([f, v]) => `${v}  ${f}`).join('\n   '));
  }
  if (r.ab) {
    console.log('  A/B (saves ms = off minus on, median of pairs; spread; draws on/off):');
    for (const a of r.ab) console.log(`   ${a.change.padEnd(24)} ${String(a.savesMs).padStart(5)} (${a.spread?.join('..')})  mean ${a.savesMeanMs}  draw ${a.drawSavesMs}  calls ${a.callsOn}/${a.callsOff}  fps ${a.fpsOn}/${a.fpsOff}`);
  }
  if (r.errors.length) console.log('  page errors:', r.errors.slice(0, 3).join(' | '));
}
const med = (k) => { const v = results.map(k).filter(Number.isFinite).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
const span = (k) => { const v = results.map(k).filter(Number.isFinite); return v.length ? `${Math.min(...v)}..${Math.max(...v)}` : '-'; };
const summary = {
  label, map, runs, dpr, vsync: flag('vsync'), sweep: flag('sweep'), size: `${W}x${H}`, warm, secs, params: extra,
  fps: med(r => r.fps), fpsRange: span(r => r.fps),
  frameMsMedian: med(r => r.frameMs.median), frameMsP99: med(r => r.frameMs.p99),
  low1Fps: med(r => r.low1Fps), low1Range: span(r => r.low1Fps),
  jsMsMedian: med(r => r.jsMs.median), jsMsRange: span(r => r.jsMs.median), jsMsP90: med(r => r.jsMs.p90),
  draws: med(r => r.draws.mean), tris: med(r => r.tris.mean),
  parts: Object.fromEntries(['ai', 'world', 'visuals', 'fxTicks', 'afterSim', 'sim', 'draw', 'p:present', 'p:hud']
    .map(k => [k, med(r => r.parts?.[k])])),
};
console.log('\nsummary (median of runs):', JSON.stringify(summary));
if (out) writeFileSync(out, JSON.stringify({ summary, results }, null, 1));
process.exit(0);
