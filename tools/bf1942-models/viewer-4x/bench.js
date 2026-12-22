// Local mod: a one-minute benchmark on the player's own machine
// (features/bot-performance-plan, round 7).
//
// The owner, 2026-11-19: Anzio with 64 bots holds 30 fps on an M1 Max and
// on testers' gaming PCs alike, and neither the test pane here (throttled)
// nor the Mac's GPU timer (it does not time a pass on its own) can say which
// part of the frame costs it. This switches the big parts off one at a time
// on the player's machine, the frame cap lifted, and reads what each frame
// then costs: the frame rate the screen got, the JavaScript's own time per
// frame (median, slow tenth, worst) and its parts (the world's step, the
// bots' AI, the bodies, the draw), and the hitches over 40 ms.
//
// The phases, about 6.5 s each: everything on; the sun's shadow not redrawn;
// no post effects; then each of the post chain's parts alone (the occlusion
// pass, the fog volume, the bloom, the eye's adaptation); half the
// resolution; the bots not drawn; the bots' AI off; all of those off
// together; everything on again (the same as the first, or the match changed
// under the run). The player stands still meanwhile. Each phase reads the
// GPU's time a frame too, where the browser times it (round 8).
//
// `src`: renderer, resize(), postFx, GFX (gfx-lab.js), scene, referee,
// pacer (frame-pacing.js, `suspend`), toggles (below).
//
// Local mod (round 12): the A/B run (`startAB`). Two runs of the phases above
// are two different fights: the owner's runs of one build differed by 2.5 ms
// a frame in phases no change touched. So each change is measured against
// itself inside one run: switched off and on in alternate windows of
// `AB_SETTLE_MS` + `AB_MEASURE_MS`, `AB_PAIRS` pairs, the order inside a pair
// alternating (on/off, off/on) so a fight that grows or calms weighs on both
// alike. A change's saving is the median of its pairs' differences (off minus
// on), with their spread; a first "nothing switched" candidate shows the
// noise. `src.toggles`: name -> (on) => void, each a change the page can
// switch at run time.

const TRACE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('benchtrace');
const BUCKET_MS = 15000;
const SETTLE_MS = 1500;
const MEASURE_MS = 5000;
const AB_SETTLE_MS = 400;
const AB_MEASURE_MS = 1400;
const AB_PAIRS = 5;

function quantile(sorted, q) {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : null;
}

export function createBench(src) {
  let run = null;   // { phases, index, phaseAt, rows, samples, undo, done }
  // The A/B run: { list: [{ change, key, on }], index, at, samples, windows: { change: [{ on, js, draw, calls, fps }] }, rows, done }
  let ab = null;

  // Each switch turns its part off and returns what turns it back on.
  const SWITCHES = {
    shadows() {
      const GFX = src.GFX;
      if (!GFX) return () => {};
      const was = GFX.shadowEvery;
      GFX.shadowEvery = 1e9;
      return () => { GFX.shadowEvery = was; };
    },
    effects() {
      const fx = src.postFx;
      if (!fx) return () => {};
      const was = fx.active;
      fx.active = false;
      return () => { fx.active = was; };
    },
    halfRes() {
      const r = src.renderer;
      const was = r.getPixelRatio();
      r.setPixelRatio(was / 2);
      src.resize?.();
      return () => { r.setPixelRatio(was); src.resize?.(); };
    },
    botsHidden() {
      const hidden = [];
      src.scene.traverse((o) => {
        if ((o.name === 'bot-renderers' || o.name === 'bot-merged') && o.visible) hidden.push(o);
      });
      // A merged man made during the phase is shown by its own code; the
      // walk again each frame keeps the phase honest.
      const hide = () => src.scene.traverse((o) => {
        if ((o.name === 'bot-renderers' || o.name === 'bot-merged') && o.visible) { o.visible = false; hidden.push(o); }
      });
      hide();
      const timer = setInterval(hide, 250);
      return () => { clearInterval(timer); for (const o of hidden) o.visible = true; };
    },
    // Local mod (round 8): the post chain's parts, one at a time
    // (post-fx.js, gfx-lab.js `GFX`), read every frame.
    occlusion() {
      const GFX = src.GFX;
      if (!GFX) return () => {};
      const was = GFX.apply;
      GFX.apply = false;
      return () => { GFX.apply = was; };
    },
    fogVolume() {
      const v = src.GFX?.vol;
      if (!v) return () => {};
      const was = v.on;
      v.on = false;
      return () => { v.on = was; };
    },
    bloom() {
      const fx = src.postFx;
      if (!fx) return () => {};
      const was = fx.bloomOn;
      fx.bloomOn = false;
      return () => { fx.bloomOn = was; };
    },
    eyes() {
      const e = src.GFX?.eyes;
      if (!e) return () => {};
      const was = e.on;
      e.on = false;
      return () => { e.on = was; };
    },
    botAi() {
      const ref = src.referee;
      if (!ref) return () => {};
      const tick = ref.tick, begin = ref.passBegin, before = ref.bodyBefore;
      ref.tick = () => {};
      if (begin) ref.passBegin = () => false;
      // ...and the worker's pass (`?aiworker`): the body's duties before it.
      if (before) ref.bodyBefore = () => false;
      return () => { ref.tick = tick; if (begin) ref.passBegin = begin; if (before) ref.bodyBefore = before; };
    },
  };

  const PHASES = [
    { name: 'everything on', off: [] },
    { name: 'no shadow redraw', off: ['shadows'] },
    { name: 'no post effects', off: ['effects'] },
    { name: 'no occlusion pass', off: ['occlusion'] },
    { name: 'no fog volume', off: ['fogVolume'] },
    { name: 'no bloom', off: ['bloom'] },
    { name: 'no eye adaptation', off: ['eyes'] },
    { name: 'half resolution', off: ['halfRes'] },
    { name: 'bots not drawn', off: ['botsHidden'] },
    { name: 'bot AI off', off: ['botAi'] },
    { name: 'all of those off', off: ['shadows', 'effects', 'halfRes', 'botsHidden', 'botAi'] },
    { name: 'everything on again', off: [] },
  ];

  function startPhase(now) {
    const ph = run.phases[run.index];
    run.undo = ph.off.map(k => SWITCHES[k]());
    run.phaseAt = now;
    run.samples = [];
    run.gpu = [];
    run.lastAt = 0;
  }

  function endPhase() {
    const ph = run.phases[run.index];
    for (const u of run.undo.reverse()) { try { u(); } catch (e) { console.warn('bench restore', e); } }
    run.undo = [];
    const s = run.samples;
    const cost = s.map(x => x.cost).sort((a, b) => a - b);
    const gaps = s.map(x => x.gap).filter(g => g > 0);
    const span = gaps.reduce((a, b) => a + b, 0);
    const mean = k => { const v = s.map(x => x.parts?.[k]).filter(Number.isFinite); return v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null; };
    run.rows.push({
      phase: ph.name,
      fps: span > 0 ? +(gaps.length / (span / 1000)).toFixed(1) : null,
      jsMs: cost.length ? +quantile(cost, 0.5).toFixed(1) : null,
      jsP90: cost.length ? +quantile(cost, 0.9).toFixed(1) : null,
      jsMax: cost.length ? +cost[cost.length - 1].toFixed(1) : null,
      hitches: gaps.filter(g => g > 40).length,
      // The gaps between frames (what the screen got): over the JavaScript's own cost is time waited on the GPU.
      frameMs: gaps.length ? +quantile([...gaps].sort((a, b) => a - b), 0.5).toFixed(1) : null,
      frameP90: gaps.length ? +quantile([...gaps].sort((a, b) => a - b), 0.9).toFixed(1) : null,
      // The GPU's own time a frame (the page's timer query), where the
      // browser reports it.
      gpuMs: run.gpu.length ? +quantile([...run.gpu].sort((a, b) => a - b), 0.5).toFixed(1) : null,
      gpuP90: run.gpu.length ? +quantile([...run.gpu].sort((a, b) => a - b), 0.9).toFixed(1) : null,
      sim: mean('sim'), ai: mean('ai'), bodies: mean('bodies'), present: mean('p:present'),
      hud: mean('p:hud'), draw: mean('draw'),
    });
  }

  function abSet(item, on) {
    if (item.key) { try { ab.toggles[item.key](on); } catch (e) { console.warn('bench toggle', item.key, e); } }
  }
  function abEnter(at) {
    const item = ab.list[ab.index];
    abSet(item, item.on);
    ab.at = at;
    ab.samples = [];
    ab.lastAt = 0;
  }
  function abLeave() {
    const item = ab.list[ab.index];
    abSet(item, true);
    const s = ab.samples;
    const cost = s.map(x => x.cost).sort((a, b) => a - b);
    const gaps = s.map(x => x.gap).filter(g => g > 0);
    const span = gaps.reduce((a, b) => a + b, 0);
    const mean = v => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
    (ab.windows[item.change] ??= []).push({
      on: item.on,
      js: quantile(cost, 0.5),
      jsMean: mean(cost),
      draw: mean(s.map(x => x.parts?.draw).filter(Number.isFinite)),
      calls: mean(s.map(x => x.calls).filter(Number.isFinite)),
      fps: span > 0 ? gaps.length / (span / 1000) : NaN,
    });
    const next = ab.list[ab.index + 1];
    if (!next || next.change !== item.change) ab.rows.push(abRow(item.change, ab.windows[item.change]));
  }
  function abRow(change, w) {
    const r1 = v => (Number.isFinite(v) ? +v.toFixed(1) : null);
    const med = v => { const a = v.filter(Number.isFinite).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : NaN; };
    const diffs = [];
    for (let i = 0; i + 1 < w.length; i += 2) {
      const on = w[i].on ? w[i] : w[i + 1], off = w[i].on ? w[i + 1] : w[i];
      diffs.push({ js: off.js - on.js, mean: off.jsMean - on.jsMean, draw: off.draw - on.draw });
    }
    const ons = w.filter(x => x.on), offs = w.filter(x => !x.on);
    const js = diffs.map(d => d.js).sort((a, b) => a - b);
    return {
      change,
      jsOn: r1(med(ons.map(x => x.js))), jsOff: r1(med(offs.map(x => x.js))),
      savesMs: r1(med(diffs.map(d => d.js))),
      spread: js.length ? [r1(js[0]), r1(js[js.length - 1])] : null,
      // The same off the windows' mean frame: a cost that lands on some frames
      // only (a shadow redrawn every other frame) moves the mean more than
      // the median.
      savesMeanMs: r1(med(diffs.map(d => d.mean))),
      drawSavesMs: r1(med(diffs.map(d => d.draw))),
      callsOn: r1(med(ons.map(x => x.calls))), callsOff: r1(med(offs.map(x => x.calls))),
      fpsOn: r1(med(ons.map(x => x.fps))), fpsOff: r1(med(offs.map(x => x.fps))),
    };
  }
  function abFrame(at, cost, parts, calls) {
    const since = at - ab.at;
    if (since >= AB_SETTLE_MS) ab.samples.push({ cost, gap: ab.lastAt ? at - ab.lastAt : 0, parts, calls });
    ab.lastAt = at;
    if (since < AB_SETTLE_MS + AB_MEASURE_MS) return;
    abLeave();
    ab.index++;
    if (ab.index < ab.list.length) { abEnter(at); return; }
    ab.done = true;
    src.pacer?.suspend?.(false);
    ab.onDone?.(ab.rows);
  }

  // Local mod (features/benchmark-63-bots): the fixed scenario's window
  // (bench-scenario.js drives the page into it). Uncapped from its start:
  // `warmMs` of the match first (the fight grows and the bodies pile up
  // through the first minute), then `measureMs` of frames kept whole.
  let sc = null;   // { at, warmMs, measureMs, frames: [], onDone, done, extra }
  function scFrame(at, cost, parts, calls, tris) {
    const since = at - sc.at;
    if (since < sc.warmMs) { sc.lastAt = at; return; }
    if (!sc.measureAt) { sc.measureAt = at; sc.onMeasure?.(); }
    sc.frames.push({ at, gap: sc.lastAt ? at - sc.lastAt : 0, cost, parts, calls, tris });
    sc.lastAt = at;
    // A long run's state every `BUCKET_MS`, beside that stretch's frames (`timeline`).
    if (sc.sample && at - sc.measureAt >= sc.samples.length * BUCKET_MS) sc.samples.push(sc.sample());
    if (since < sc.warmMs + sc.measureMs) return;
    sc.done = true;
    src.pacer?.suspend?.(false);
    const g = [...sc.gpu].sort((a, b) => a - b);
    const result = scenarioResult(sc.frames, { gpuMs: g.length ? +quantile(g, 0.5).toFixed(2) : null,
      ...(sc.samples.length > 2 ? { timeline: timelineOf(sc.frames, sc.measureAt, sc.samples) } : {}), ...(sc.extra?.() ?? {}) });
    sc.result = result;
    sc.onDone?.(result);
  }

  return {
    get running() { return (!!run && !run.done) || (!!ab && !ab.done) || (!!sc && !sc.done); },
    /** The fixed scenario: 'warm', 'measure', 'done' or null. */
    get scenarioPhase() { return !sc ? null : sc.done ? 'done' : sc.measureAt ? 'measure' : 'warm'; },
    get scenarioResult() { return sc?.result ?? null; },
    /** Start the fixed scenario's clock (the page is already in it). */
    startScenario({ warmMs = 60000, measureMs = 30000, extra = null, sample = null, onMeasure = null, onDone = null } = {}) {
      if (this.running) return false;
      sc = { at: performance.now(), warmMs, measureMs, frames: [], gpu: [], lastAt: 0, measureAt: 0, extra, sample, samples: [], onMeasure, onDone, done: false, result: null };
      src.pacer?.suspend?.(true);
      return true;
    },
    get abRows() { return ab?.rows ?? null; },
    get abPhase() { return ab && !ab.done ? `${ab.index + 1}/${ab.list.length} ${ab.list[ab.index].change}` : null; },
    /** The A/B run (the header): `onDone(rows)` at its end. */
    startAB(onDone) {
      if ((run && !run.done) || (ab && !ab.done)) return false;
      // The page's own switches, and the phase run's big parts as switches too: what each costs, inside one fight.
      const toggles = { ...(src.toggles ?? {}) };
      for (const k of ['shadows', 'effects', 'botsHidden', 'botAi']) {
        let undo = null;
        toggles[`part: ${k}`] = on => { if (!on && !undo) undo = SWITCHES[k](); else if (on && undo) { undo(); undo = null; } };
      }
      const list = [];
      const add = (change, key) => {
        for (let p = 0; p < AB_PAIRS; p++) {
          const first = p % 2 === 0;
          list.push({ change, key, on: first }, { change, key, on: !first });
        }
      };
      add('nothing switched', null);
      for (const key of Object.keys(toggles)) add(key, key);
      ab = { list, toggles, index: 0, at: 0, samples: [], windows: {}, rows: [], done: false, onDone };
      src.pacer?.suspend?.(true);
      abEnter(performance.now());
      return true;
    },
    get rows() { return run?.rows ?? null; },
    get phase() { return run && !run.done ? `${run.index + 1}/${run.phases.length} ${run.phases[run.index].name}` : null; },
    start(onDone) {
      if (run && !run.done) return false;
      run = { phases: PHASES, index: 0, rows: [], samples: [], undo: [], done: false, onDone };
      src.pacer?.suspend?.(true);
      startPhase(performance.now());
      return true;
    },
    /** A frame's GPU time as the page's timer query reads it (ms). */
    gpu(ms) {
      if (sc && !sc.done && sc.measureAt && ms >= 0) sc.gpu.push(ms);
      if (!run || run.done || !(ms >= 0)) return;
      if (performance.now() - run.phaseAt >= SETTLE_MS) run.gpu.push(ms);
    },
    /** From the animation loop after each drawn frame: its vsync stamp, its
     *  JavaScript cost and the frame's timed parts (map.html `perfFrames`). */
    frame(at, cost, parts, calls, tris) {
      // By the clock, not the stamp: with no vsync the stamps keep to a beat of their own, and two 20 ms frames read 36 and 4.
      if (sc && !sc.done) { scFrame(performance.now() - cost, cost, parts, calls, tris); return; }
      if (ab && !ab.done) { abFrame(at, cost, parts, calls); return; }
      if (!run || run.done) return;
      const since = at - run.phaseAt;
      if (since >= SETTLE_MS) {
        run.samples.push({ cost, gap: run.lastAt ? at - run.lastAt : 0, parts });
      }
      run.lastAt = at;
      if (since < SETTLE_MS + MEASURE_MS) return;
      endPhase();
      run.index++;
      if (run.index < run.phases.length) { startPhase(at); return; }
      run.done = true;
      src.pacer?.suspend?.(false);
      run.onDone?.(run.rows);
    },
    cancel() {
      if (ab && !ab.done) { abSet(ab.list[ab.index], true); ab.done = true; src.pacer?.suspend?.(false); }
      if (!run || run.done) return;
      for (const u of run.undo.reverse()) { try { u(); } catch { /* restored what it could */ } }
      run.done = true;
      src.pacer?.suspend?.(false);
    },
  };
}

/** A long run in stretches of `BUCKET_MS`: whether the frame grows as the match goes on, and what grew with it. */
function timelineOf(frames, start, samples) {
  const rows = [];
  for (let i = 0; i * BUCKET_MS < (frames.at(-1)?.at ?? start) - start - BUCKET_MS / 2; i++) {
    const { trace: _t, heavy: _h, tris: _s, drawsBy: _d, ...r } = scenarioResult(frames.filter(f => f.at - start >= i * BUCKET_MS && f.at - start < (i + 1) * BUCKET_MS));
    rows.push({ s: i * BUCKET_MS / 1000, ...r, state: samples[i] ?? null });
  }
  return rows;
}

/** The fixed scenario's frames summed up (features/benchmark-63-bots).
 *  `frameMs` is the time between drawn frames (what the screen got, the
 *  pacer lifted); `low1Fps` the 1 % low: 1000 over the mean of the slowest
 *  1 % of those intervals. `jsMs` is the frame's own JavaScript. `parts` are
 *  the means of `?perf`'s timed parts (map.html `perfFrames`): `ai` the bots'
 *  thinking, `world` the world's step (soldier and hull physics, rounds),
 *  `visuals` the bots' bodies (placing, animation, skinning set-up),
 *  `fxTicks` the effects, `draw` the render (three's walk and calls, the
 *  shadow, the post chain), `present` the presentation, `hud` the HUD. */
export function scenarioResult(frames, extra = {}) {
  const r1 = v => (Number.isFinite(v) ? +v.toFixed(2) : null);
  const gaps = frames.map(f => f.gap).filter(g => g > 0).sort((a, b) => a - b);
  const cost = frames.map(f => f.cost).filter(Number.isFinite).sort((a, b) => a - b);
  const mean = v => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
  const worst = gaps.slice(Math.floor(gaps.length * 0.99));
  const span = gaps.reduce((a, b) => a + b, 0);
  const parts = {};
  for (const f of frames) for (const [k, v] of Object.entries(f.parts ?? {})) if (Number.isFinite(v)) (parts[k] ??= []).push(v);
  const partMeans = Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, r1(mean(v))]).sort((a, b) => b[1] - a[1]));
  const calls = frames.map(f => f.calls).filter(Number.isFinite);
  const tris = frames.map(f => f.tris).filter(Number.isFinite);
  return {
    frames: frames.length,
    fps: span > 0 ? r1(gaps.length / (span / 1000)) : null,
    frameMs: { median: r1(quantile(gaps, 0.5)), p90: r1(quantile(gaps, 0.9)), p99: r1(quantile(gaps, 0.99)), max: r1(gaps[gaps.length - 1]) },
    low1Fps: worst.length ? r1(1000 / mean(worst)) : null,
    jsMs: { median: r1(quantile(cost, 0.5)), mean: r1(mean(cost)), p90: r1(quantile(cost, 0.9)), p99: r1(quantile(cost, 0.99)) },
    hitches40: gaps.filter(g => g > 40).length,
    draws: { mean: r1(mean(calls)), max: calls.length ? Math.max(...calls) : null },
    tris: { mean: tris.length ? Math.round(mean(tris)) : null, max: tris.length ? Math.max(...tris) : null },
    parts: partMeans,
    // `?benchtrace`: each frame as [gap, js cost, draw, sim, present], and a heavy frame's every timed part, for reading
    // what the slow ones share (features/webgpu-renderer, the lag spikes).
    ...(TRACE ? {
      trace: frames.map(f => [r1(f.gap), r1(f.cost), r1(f.parts?.draw), r1(f.parts?.sim), r1(f.parts?.['p:present'])]),
      heavy: frames.filter(f => f.cost > 18).map(f => ({ cost: r1(f.cost), ...Object.fromEntries(Object.entries(f.parts ?? {}).map(([k, v]) => [k, r1(v)])) })),
    } : {}),
    ...extra,
  };
}

/** The scenario's result as a few lines for the panel. */
export function scenarioText(r) {
  if (!r) return '';
  const p = r.parts ?? {};
  const f = v => (v == null ? '-' : String(v));
  return [
    `${f(r.map)}, ${f(r.bots)} bots, ${f(r.canvas)}, ${f(r.frames)} frames over ${f(r.measureS)} s after ${f(r.warmS)} s`,
    `fps ${f(r.fps)}  ·  frame ms median ${f(r.frameMs?.median)} p90 ${f(r.frameMs?.p90)} p99 ${f(r.frameMs?.p99)}  ·  1% low ${f(r.low1Fps)} fps`,
    `js ms median ${f(r.jsMs?.median)} p90 ${f(r.jsMs?.p90)} p99 ${f(r.jsMs?.p99)}  ·  gpu ${f(r.gpuMs)} ms`,
    `ai ${f(p.ai)}  world ${f(p.world)}  bots' bodies ${f(p.visuals)}  effects ${f(p.fxTicks)}  draw ${f(p.draw)}  present ${f(p['p:present'])}  hud ${f(p['p:hud'])}`,
    `draws ${f(r.draws?.mean)} (max ${f(r.draws?.max)})  ·  tris ${r.tris?.mean != null ? Math.round(r.tris.mean / 1000) + 'k' : '-'}`,
    ...(r.drawsBy ? [`draws by: ${Object.entries(r.drawsBy).slice(0, 10).map(([k, v]) => `${k} ${Math.round(v)}`).join('  ·  ')}`] : []),
  ].join('\n');
}

/** The rows as a fixed-width table for the panel. */
export function benchTable(rows) {
  if (!rows?.length) return '';
  const head = 'phase                fps   js ms (p90/max)   sim  ai  bodies draw  gpu (p90)  hitches';
  const f = v => (v == null ? '-' : String(v));
  return [head, ...rows.map(r =>
    `${r.phase.padEnd(20)} ${f(r.fps).padStart(5)}  ${f(r.jsMs).padStart(5)} (${f(r.jsP90)}/${f(r.jsMax)})`.padEnd(42)
    + ` ${f(r.sim).padStart(4)} ${f(r.ai).padStart(4)} ${f(r.bodies).padStart(5)} ${f(r.draw).padStart(5)}`
    + `  ${f(r.gpuMs).padStart(4)} (${f(r.gpuP90)})`.padEnd(12) + `  ${f(r.hitches)}`)].join('\n');
}

/** The A/B rows as a fixed-width table for the panel. */
export function abTable(rows) {
  if (!rows?.length) return '';
  const f = v => (v == null ? '-' : String(v));
  const head = 'change               saves ms (spread)     mean  js on/off     draw saves  calls on/off   fps on/off';
  return [head, ...rows.map(r =>
    `${r.change.padEnd(20)} ${f(r.savesMs).padStart(5)} (${f(r.spread?.[0])}..${f(r.spread?.[1])})`.padEnd(42)
    + ` ${f(r.savesMeanMs).padStart(4)}` + ` ${f(r.jsOn)}/${f(r.jsOff)}`.padEnd(14) + ` ${f(r.drawSavesMs).padStart(6)}`.padEnd(12)
    + ` ${f(r.callsOn)}/${f(r.callsOff)}`.padEnd(15) + ` ${f(r.fpsOn)}/${f(r.fpsOff)}`)].join('\n');
}
