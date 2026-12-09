// Local mod (viewer-4x): even frame pacing.
//
// The owner reported constant lag spikes while the readout said 30 to 50 fps.
// On a 120 Hz screen a frame that costs 30-40 ms is shown four or
// five refreshes after the last one, and which it is changes from frame to
// frame: 33, 42, 33, 33, 42 ms. The world ticks at a steady 30 Hz, so those
// frames carry 0, 1 or 2 ticks by turns. Both read as a hitch at an FPS
// readout that looks fine.
//
// So the loop draws on a fixed beat instead: every k-th refresh of the screen,
// k the fewest refreshes a typical frame fits in (the 75th percentile of the
// last second and a half's costs, with a margin), never slower than 30 fps. An
// odd slow frame just slips a refresh. The beat steps down when frames overrun
// it and back up once they have fit the faster one for two seconds. `?pace=`
// sets a fixed rate instead (`?pace=60`), `?pace=0` or `off` turns pacing off.
//
// The first version sized the beat off the 90th percentile and went down to
// 24 fps: it held 30 on Wake while the screen ran at 120 Hz, and the FPS
// readout, which counted the screen's refreshes rather than the frames drawn,
// said 90 while the game still felt slow. The readout
// now counts drawn frames (`drawnFps`).

const WINDOW = 45;          // frames in the cost window
// a typical frame's cost must fit its beat with this much to spare. Local mod:
// 0.75 (was 1.5). The 75th percentile already leaves a quarter of frames over
// it; at 1.5 a fight whose frames came to 15.2-15.9 ms was held at 40 fps for
// good, where at 60 one frame in four or so slips a refresh.
const MARGIN_MS = 0.75;
const UP_HOLD_MS = 2000;    // how long the faster beat must fit before it is taken
const MAX_BEAT_MS = 1000 / 30;
const RATES = [48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240];   // common screens, slowest first
const PROBE_EVERY_MS = 5000; // how often a held beat tries the next faster one
const PROBE_MS = 1200;       // how long a try lasts
const DOWN_HOLD_MS = 500;   // how long frames must overrun the beat before it gives way
// Local mod (features/shader-recompile-stutter): a step up that has to give
// way again within UP_TRIAL_MS failed, and that faster beat is not taken
// again for a while: 10 s, doubling to a minute. The step up is decided by
// the CPU's cost alone (the GPU's timer is off, below), so where the GPU is
// what cannot keep up, the beat went 60 -> 120 -> 60 every three seconds for
// as long as the page ran (Berlin, 120 Hz, 2026-11-28: CPU 5.7 ms, GPU 17),
// and every change of beat shows as a hitch.
const UP_TRIAL_MS = 4000;
const UP_BLOCK_FIRST_MS = 10000;
const UP_BLOCK_MAX_MS = 60000;

// Local mod: the GPU's own timer no longer sets the beat. On a Mac
// (`EXT_disjoint_timer_query_webgl2` over ANGLE's Metal) it read 22-35 ms for
// frames the screen showed sixty a second, so the pacer held 30 fps on a
// machine that ran 60 with it off (the owner, 2026-11-19, Anzio:
// 33.6 fps paced, 59.7 with `?gputimer=0`, 60 with `?pace=0` while the timer
// said 22.4 ms; a playtester's RTX 3080 saw the same kind of 20-30). What
// sets the beat now, besides the CPU's cost, is whether frames really arrive
// on it: the gaps between frames drawn at the current beat. A GPU that cannot
// keep up delays the browser's frames, and a beat they overrun gives way.
// `gpuPaces: true` (`?gpupace=1`) puts the timer back in, for comparison.
/** A drawn frame later than its beat by more than this share of a refresh is
 *  an overrun. */
const LATE_SHARE = 0.5;

/** Local mod (features/bot-performance-plan, round 8): at the beat the page
 *  is shaped for (`preferMs`, 60 fps), the median frame decides, not the
 *  75th percentile. A heavy fight's frames ran 14-17 ms with a slow quarter
 *  over 16.7, and the pacer held 40 fps for it; held at 60, a frame over the
 *  beat slips one refresh (8.3 ms at 120 Hz) and the rest arrive on it. The
 *  owner chose this over a steady 40 (2026-11-20). `holdPreferred: false`
 *  (map.html `?pacehold=0`) keeps the 75th percentile there too. */
const HOLD_QUANTILE = 0.5;

/** Local mod (features/performance-60fps): a beat that would cost frames
 *  is not held. Unpaced, a frame of mean cost m is shown about every
 *  max(m, refresh) ms; a beat more than LOOSE_ENTER times that draws every
 *  callback instead, till the beat comes back under LOOSE_LEAVE times it.
 *  A 60 Hz screen with 16.5 ms frames was held at 30 fps where unpaced it
 *  ran 54; a 144 Hz one with 7.5 ms frames at 72 where unpaced ran 87. */
const LOOSE_ENTER = 1.2;
const LOOSE_LEAVE = 1.08;

export function createFramePacing(param, { preferMs = 0, gpuPaces = false, holdPreferred = true } = {}) {
  const p = String(param ?? 'auto').toLowerCase();
  const offParam = p === '0' || p === 'off';
  // Lifted for a while by the diagnostics benchmark (bench.js `suspend`), or
  // by the player (OPTIONS > VIDEO > Frame pacing, `setPaced`).
  let off = offParam;
  let benchOff = false;
  let userOff = false;
  const reset = () => { resetWindows(); beat = 0; shown = 0; probe = null; loose = false; };
  let loose = false;          // the beat would cost frames: every callback draws
  const fixed = !off && p !== 'auto' && Number(p) > 0 ? 1000 / Number(p) : 0;

  let refresh = 1000 / 60;   // the screen's refresh interval, measured
  const gaps = [];           // raw callback intervals, for `refresh`
  let lastCall = 0;
  let beat = 0;              // ms; 0 draws every callback
  let shown = 0;             // when the last frame was drawn (callback time)
  const costs = [];
  let fitsSince = 0;
  let overSince = 0;
  // A frame's cost is not the same at every beat: the world ticks at 30 Hz
  // whatever the frame rate, so at 30 fps every frame carries a whole tick
  // and the bots' whole pass, and at 60 they fall on alternate frames. The
  // cost measured at a slow beat never says a faster one would fit; a held
  // beat tries the next faster one now and then, and keeps it if it fits.
  let probe = null;          // { from, until } while trying a faster beat
  let lastProbe = 0;
  let probeWait = PROBE_EVERY_MS;
  // Local mod: the beat the page's work is shaped for (`preferMs`, the page's
  // 60 fps: there the world's 30 Hz tick and the bots' pass fall on alternate
  // frames). A try one refresh faster at a time went 30 -> 40 and failed
  // there for good: at 40 fps the tick and the pass still land on the same
  // frame as often as not, so 40 cost what 30 did and 60 was never tried
  // (the owner saw it held at 30 fps for many minutes). Tries now
  // go to that beat first, and to one refresh faster on the next try when it
  // did not fit.
  let tryPreferred = true;
  let lastUp = null;         // { from, to, at }: the last step up, while on trial
  let upBlock = null;        // { beat, until }: faster beats than `beat` are not taken till then
  let upWait = UP_BLOCK_FIRST_MS;
  const drawn = [];          // when the last second's frames were drawn
  let lastCost = 0;
  const gpuCosts = [];       // the GPU's time on the frames it reported (ms)
  let lastGpu = 0;
  const arrivals = [];       // gaps between frames drawn at the current beat (ms)
  let lastDrawnAt = 0;
  const resetWindows = () => { costs.length = 0; gpuCosts.length = 0; arrivals.length = 0; };

  // The screen's refresh, from the animation callbacks' own time stamps (each
  // one a vsync's): every gap between two is a whole number of refreshes, so
  // the refresh is the slowest common rate that divides nearly all of them.
  // (A quartile of the gaps read a 120 Hz screen as 30 Hz whenever every frame
  // was slower than a refresh: no callback was ever skipped to show it.)
  function measureRefresh(now) {
    if (lastCall) {
      const g = now - lastCall;
      if (g > 3 && g < 80) { gaps.push(g); if (gaps.length > 90) gaps.shift(); }
    }
    lastCall = now;
    if (gaps.length >= 30 && gaps.length % 15 === 0) {
      for (const hz of RATES) {
        const iv = 1000 / hz;
        let fit = 0;
        for (const g of gaps) if (Math.abs(g / iv - Math.round(g / iv)) * iv < 0.8) fit++;
        if (fit >= gaps.length * 0.9) { refresh = iv; break; }
      }
    }
  }

  function choose(now) {
    if (fixed) { beat = Math.max(refresh, Math.round(fixed / refresh) * refresh); return; }
    if (costs.length < 10) return;
    const s = [...costs].sort((a, b) => a - b);
    const a = beat && arrivals.length >= 10 ? [...arrivals].sort((x, y) => x - y) : null;
    // A typical frame's cost at quantile `q`: the CPU's, the GPU's when it
    // paces, and what the screen got (frames that keep arriving late at
    // this beat cost what their gaps say, whatever the CPU's share was).
    const typicalAt = q => {
      let t = s[Math.floor(s.length * q)];
      if (gpuPaces && gpuCosts.length >= 10) {
        const g = [...gpuCosts].sort((x, y) => x - y);
        t = Math.max(t, g[Math.floor(g.length * q)]);
      }
      if (a) {
        const gap = a[Math.floor(a.length * q)];
        if (gap > beat + refresh * LATE_SHARE) t = Math.max(t, gap - 1);
      }
      return t;
    };
    let typical = typicalAt(0.75);
    // At the preferred beat or slower, the median decides (`HOLD_QUANTILE`):
    // when it fits the preferred beat, that beat is held, or taken.
    const preferredBeat = preferMs > 0 ? Math.max(refresh, Math.round(preferMs / refresh) * refresh) : 0;
    if (holdPreferred && preferredBeat && (!beat || beat >= preferredBeat - 0.5)
        && typicalAt(HOLD_QUANTILE) + MARGIN_MS <= preferredBeat) {
      typical = Math.min(typical, preferredBeat - MARGIN_MS);
    }
    const beatFor = margin => {
      let k = Math.max(1, Math.ceil((typical + margin) / refresh));
      while (k > 1 && k * refresh > MAX_BEAT_MS + 0.5) k--;
      return k * refresh;
    };
    // Hysteresis: a faster beat is taken only with MARGIN_MS to spare, and
    // the beat gives way only when typical frames no longer fit it at all,
    // for DOWN_HOLD_MS. Without it a beat at the edge flipped 30/40 every
    // few seconds.
    const up = beatFor(MARGIN_MS), down = beatFor(0);
    if (probe) {
      if (now < probe.until) return;
      // A try that did not fit waits twice as long for the next (to 40 s): a
      // try is a second and a bit of uneven frames. One that fitted resets it.
      if (up > beat + 0.5) {
        beat = probe.from; resetWindows();
        // The preferred beat and the one-refresh step take turns; only a
        // round of both failing doubles the wait.
        if (probe.preferred) tryPreferred = false;
        else { tryPreferred = true; probeWait = Math.min(probeWait * 2, 40000); }
      } else { probeWait = PROBE_EVERY_MS; tryPreferred = true; }
      probe = null;
      lastProbe = now;
      fitsSince = overSince = now;
      return;
    }
    if (!beat) { beat = up; fitsSince = overSince = lastProbe = now; return; }
    if (down > beat + 0.5) {
      if (now - overSince > DOWN_HOLD_MS) {
        // Back down from a step up still on trial: that faster beat failed.
        if (lastUp && now - lastUp.at < UP_TRIAL_MS && down >= lastUp.from - 0.5) {
          upBlock = { beat: lastUp.to, until: now + upWait };
          upWait = Math.min(upWait * 2, UP_BLOCK_MAX_MS);
        }
        lastUp = null;
        beat = down; arrivals.length = 0; fitsSince = overSince = lastProbe = now;
      }
      return;
    }
    overSince = now;
    // A step up that has held through its trial: the next failure waits the
    // shortest time again.
    if (lastUp && now - lastUp.at >= UP_TRIAL_MS) { lastUp = null; upWait = UP_BLOCK_FIRST_MS; }
    if (up < beat - 0.5) {
      const blocked = upBlock && now < upBlock.until && up <= upBlock.beat + 0.5;
      if (!blocked && now - fitsSince > UP_HOLD_MS) {
        lastUp = { from: beat, to: up, at: now };
        beat = up; arrivals.length = 0; fitsSince = now;
      }
      // Blocked, it holds: no probe of the beat that just failed either.
      return;
    }
    fitsSince = now;
    if (beat > refresh + 0.5 && now - lastProbe > probeWait) {
      const preferred = preferMs > 0 ? Math.max(refresh, Math.round(preferMs / refresh) * refresh) : 0;
      const usePreferred = tryPreferred && preferred > 0 && preferred < beat - refresh - 0.5;
      probe = { from: beat, until: now + PROBE_MS, preferred: usePreferred };
      // The preferred beat, else one refresh sooner: 30 -> 40 -> 60 at 120 Hz.
      beat = usePreferred ? preferred : Math.max(refresh, beat - refresh);
      resetWindows();
    }
  }

  return {
    /** Whether this animation callback should draw a frame; `now` is the
     *  callback's own time stamp (`requestAnimationFrame`'s). */
    due(now) {
      if (off) return true;
      measureRefresh(now);
      if (!beat || !shown || loose) return true;
      // A little slack for the time stamp; never a whole refresh (the refresh
      // read can be a multiple of the screen's own while the beat holds).
      return now - shown >= beat - Math.min(2, refresh * 0.5);
    },
    /** After a drawn frame: when it was due and what it cost. */
    drew(at, cost) {
      drawn.push(at);
      if (lastDrawnAt && at - lastDrawnAt < 250) {
        arrivals.push(at - lastDrawnAt);
        if (arrivals.length > WINDOW) arrivals.shift();
      }
      lastDrawnAt = at;
      while (drawn.length > 2 && at - drawn[0] > 1000) drawn.shift();
      lastCost = cost;
      if (off) return;
      // Keep the beat's phase: the next frame is due a whole beat after this
      // one was, not after whenever this one happened to run.
      shown = beat && shown && at - shown < beat * 2 ? shown + beat * Math.max(1, Math.round((at - shown) / beat)) : at;
      if (Math.abs(shown - at) > refresh) shown = at;
      costs.push(cost);
      if (costs.length > WINDOW) costs.shift();
      choose(at);
      if (!fixed && beat && costs.length >= 10) {
        let sum = 0;
        for (const c of costs) sum += c;
        const ratio = beat / Math.max(refresh, sum / costs.length);
        if (ratio > LOOSE_ENTER) loose = true;
        else if (ratio < LOOSE_LEAVE) loose = false;
      }
    },
    /** Local mod (bench.js): draw every callback while `on`, then back to
     *  the mode the page asked for, its windows started afresh. */
    suspend(on) {
      benchOff = !!on;
      off = offParam || benchOff || userOff;
      if (!off) reset();
    },
    /** Local mod (OPTIONS > VIDEO > Frame pacing): `false` draws every
     *  refresh the screen gives, as `?pace=0` does; `true` paces again.
     *  `?pace=` in the address still wins (video-apply.js leaves it alone). */
    setPaced(on) {
      userOff = !on;
      off = offParam || benchOff || userOff;
      if (!off) reset();
    },
    stats: () => ({ refresh: +refresh.toFixed(2), beat: +beat.toFixed(2), fps: beat ? +(1000 / beat).toFixed(1) : null, mode: off ? 'off' : fixed ? 'fixed' : loose ? 'loose' : 'auto',
                    probing: !!probe, probeWait, tryPreferred,
                    upBlockedMs: upBlock ? Math.max(0, Math.round(upBlock.until - (lastCall || 0))) : 0, upWait }),
    /** The GPU's time on a frame drawn a little earlier (ms), when the
     *  driver reports it (`EXT_disjoint_timer_query_webgl2`). */
    gpu(ms) {
      if (!(ms >= 0) || ms > 500) return;
      lastGpu = ms;
      gpuCosts.push(ms);
      if (gpuCosts.length > WINDOW) gpuCosts.shift();
    },
    /** Frames actually drawn over the last second, the screen's rate, the
     *  beat's rate (null unpaced) and the last frame's cost in ms. */
    drawnFps(now = performance.now()) {
      while (drawn.length > 2 && now - drawn[0] > 1100) drawn.shift();
      const span = drawn.length > 1 ? (drawn[drawn.length - 1] - drawn[0]) / 1000 : 0;
      return { fps: span > 0 ? (drawn.length - 1) / span : 0, screenHz: 1000 / refresh,
               target: !off && !loose && beat ? 1000 / beat : null, frameMs: lastCost,
               gpuMs: gpuCosts.length ? lastGpu : null };
    },
  };
}
