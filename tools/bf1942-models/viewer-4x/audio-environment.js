// Local mod: the sound of the place the listener stands in (features/battle-audio).
//
// Retail mixes every voice dry: a rifle sounds the same in a cellar and in an
// open square, and a shell landing beside a man leaves his hearing as it was.
// The owner asked for more. Between the listener's gain and the page's
// limiter (page-audio.js `ensureListener`) the whole mix now goes through:
//
//   - a muffle: a low-pass that a blast close by, or a gun fired right beside
//     him, slams shut and lets open again over seconds, with a ringing in the
//     ears on top (`deafen`). Everything goes through it, the radio too;
//   - the room: two reverbs, a small dark room's and a street's (stone
//     facades, a long tail), sent more or less by what the world around the
//     ear is like, measured every quarter second with the level's own ray
//     (`probe`): a roof over him and walls near on every side is a room, walls
//     near and open sky a street, nothing near the open;
//   - the walls: four echoes, each the mix delayed by the way to the nearest
//     wall on one side and back (2d / 343 m/s), quieter the farther it is,
//     panned to its side, so a shot in a street slaps back off the facades.
//
// And per gunshot (world-fire.js `shade`): the air takes the highs off a far
// shot, and a shot with a wall between it and the ear is muffled and quieter.
// The engine's own doppler on the engine loops (engine-audio.js) stays as it is.
//
// Play test 2 ("at some point the audio just cut out"): one sample that is
// not a number anywhere in the mix poisons every filter after it for good (a
// biquad's and the limiter's state stay NaN), and the page goes silent. The
// mix now passes a guard first (an AudioWorklet that zeroes a sample that is
// not finite or is past any real level, and counts them), the limiter's
// output is watched, and a poisoned chain is torn down and built again with a
// fresh limiter. Whatever it catches it says in the console.

export const AUDIO_ENV = {
  /** Rays round the ear, how far they look (m), how often (s). */
  rays: 12, reach: 45, every: 0.25,
  /** Reverb sends: indoors, a street at its most closed in, the open. */
  room: 0.42, street: 0.32, open: 0.05,
  /** The wall echoes' level at a wall 1 m off, and their latest (s). */
  echo: 0.42, echoMax: 0.26,
  /** The muffle's cutoff with the ears clear (Hz), and its floor (a blast at the ear). */
  clear: 20000, floor: 700,
};

/** Deafened (play test 3): how deep, how long. The first cut went to 260 Hz
 *  and 55 % for up to 2.6 s and back over about 8 s, which a man who did not
 *  see the shell land heard as the sound cutting out. Now the floor keeps
 *  the voices and the guns' body, and it lets go sooner. */
export const DEAF = {
  /** Cutoff `clear * (1 - a)^curve`, never under `AUDIO_ENV.floor`. */
  curve: 2.6,
  /** The whole mix down by up to this share. */
  dip: 0.3,
  /** Held at its depth `hold[0] + (hold[1] - hold[0]) * a` s, then back
   *  with a time constant of `back[0] + (back[1] - back[0]) * a` s. */
  hold: [0.3, 1.5], back: [0.6, 1.8],
};

/** The ringing in the ears (play test 2, "not quite how it should sound"):
 *  one pure tone, not two beating; where it sits (Hz), its level at a blast
 *  at the ear, a breath of noise in the tone, and a slow sag and waver. */
export const RING = {
  tone: [3400, 4600], peak: 0.042, attack: 0.12,
  hold: [0.3, 1.3], fade: [0.9, 3.4], sag: 0.035,
  breath: 0.18, air: 0.5, waver: { hz: 0.27, cents: 7 },
};

/** A sample past this is no sound (the limiter's ceiling is about 0.9). Was
 *  64: a voice filter gone unstable but finite (say +-30) passed, and the
 *  limiter made it full-scale noise, a loud digital burst. No real mix comes
 *  near 16 (+24 dB over full scale) before the limiter (2026-11-23). */
const SANE = 16;

const GUARD_SOURCE = `
class BfAudioGuard extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bad = 0; this.peak = 0; this.frames = 0; this.alerted = false;
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0];
    for (let c = 0; c < out.length; c++) {
      const i = inp && (inp[c] || inp[0]), o = out[c];
      if (!i) { o.fill(0); continue; }
      for (let k = 0; k < o.length; k++) {
        const v = i[k];
        if (!(v > -${SANE} && v < ${SANE})) { o[k] = 0; this.bad++; }
        else { o[k] = v; const a = v < 0 ? -v : v; if (a > this.peak) this.peak = a; }
      }
    }
    this.frames += 128;
    // The first bad block of an episode is told at once, so a voice's
    // poisoned filter is rebuilt within a few milliseconds.
    if (this.bad > 0 && !this.alerted) {
      this.alerted = true;
      this.port.postMessage({ bad: this.bad, peak: this.peak, alert: true });
    }
    if (this.frames >= sampleRate / 2) {
      this.port.postMessage({ bad: this.bad, peak: this.peak });
      if (this.bad === 0) this.alerted = false;
      this.bad = 0; this.peak = 0; this.frames = 0;
    }
    return true;
  }
}
registerProcessor('bf-audio-guard', BfAudioGuard);
`;

/** An impulse response: noise falling `seconds` to -60 dB, darker for a
 *  room, with a street's flutter of early slaps between its facades. */
function impulse(ctx, seconds, kind) {
  const rate = ctx.sampleRate;
  const n = Math.max(1, Math.floor(rate * seconds));
  const buf = ctx.createBuffer(2, n, rate);
  const k = 6.9 / seconds;
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    // One-pole smoothing takes the highs off the tail (stone and plaster eat
    // them), more for a room.
    const a = kind === 'room' ? 0.55 : 0.35;
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      lp += (1 - a) * ((Math.random() * 2 - 1) - lp);
      d[i] = lp * Math.exp(-k * t) * (t < 0.004 ? t / 0.004 : 1);
    }
    if (kind === 'street') {
      // Slaps back and forth across the street, fading.
      for (let s = 1; s <= 6; s++) {
        const at = Math.floor(rate * (0.028 * s + (ch ? 0.007 : 0)));
        if (at < n) d[at] += 0.5 * Math.exp(-0.45 * s) * (s % 2 ? 1 : -0.8);
      }
    }
  }
  return buf;
}

/**
 * The listener's environment. `page`: `listener()` (three's AudioListener or
 * null), `limiter()` (the node the mix ends in), `setLimiter(node)` (the
 * page's record of it, when a repair replaces it), `repairUpstream()` (the
 * voices' own filters rebuilt), `camera`, `collider()`, read live.
 * `tick(dt)` a frame; `deafen(amount, at)`; `shade(position)`.
 */
export function createAudioEnvironment(page) {
  // `?audioenv=0`: none of this, the page's mix as retail's (an A/B for the
  // play test: is it this module?).
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('audioenv') === '0') {
    return {
      get state() { return { off: true, ready: false }; }, nodes: () => null,
      tick() {}, deafen() {}, shade: () => null,
    };
  }
  let ctx = null, entry = null, guard = null, lim = null, outTap = null, inTap = null, tapBuf = null;
  let lastDeaf = null;
  let muffle = null, dry = null, roomSend = null, streetSend = null;
  let ring = null;          // { env, pan, tone, lfo, band, breath, airEnv, sources }
  let chain = [];           // every node the chain built, for the teardown
  const taps = [];
  let probeIn = 0, ready = false, wasRunning = false;
  let ringTone = RING.tone[0];
  const state = { indoor: false, boxed: false, enclosure: 0, roofed: false, deaf: 0, walls: [] };
  const health = { guarded: false, caught: 0, episodes: 0, repairs: 0, cutOuts: 0, dips: 0, underruns: 0, peak: 0, lastIssue: null };

  const node = n => { chain.push(n); return n; };

  function noiseBuffer(seconds) {
    const n = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  /** Everything after the entry (and the guard): the muffle, the rooms, the
   *  walls' echoes and the ringing, into `lim`. */
  function build(input) {
    chain = [];
    taps.length = 0;
    muffle = node(ctx.createBiquadFilter());
    muffle.type = 'lowpass';
    muffle.frequency.value = AUDIO_ENV.clear;
    muffle.Q.value = 0.5;
    dry = node(ctx.createGain());
    input.connect(muffle);
    muffle.connect(dry);
    dry.connect(lim);
    // The reverbs, fed above the low rumble (no boom from a tank idling).
    const pre = node(ctx.createBiquadFilter());
    pre.type = 'highpass';
    pre.frequency.value = 160;
    muffle.connect(pre);
    const room = node(ctx.createConvolver());
    room.buffer = impulse(ctx, 0.9, 'room');
    const street = node(ctx.createConvolver());
    street.buffer = impulse(ctx, 2.1, 'street');
    roomSend = node(ctx.createGain()); roomSend.gain.value = 0;
    streetSend = node(ctx.createGain()); streetSend.gain.value = AUDIO_ENV.open;
    pre.connect(roomSend); roomSend.connect(room); room.connect(lim);
    pre.connect(streetSend); streetSend.connect(street); street.connect(lim);
    // The walls' echoes.
    for (let i = 0; i < 4; i++) {
      const g = node(ctx.createGain()); g.gain.value = 0;
      const dl = node(ctx.createDelay(1)); dl.delayTime.value = 0.05;
      const pan = ctx.createStereoPanner ? node(ctx.createStereoPanner()) : null;
      pre.connect(g); g.connect(dl);
      if (pan) { dl.connect(pan); pan.connect(lim); } else dl.connect(lim);
      taps.push({ g, dl, pan });
    }
    // The ringing: one sine, wavering a few cents, a breath of noise tuned to
    // it, and a hiss of air that is gone first. Silent until a blast.
    const env = node(ctx.createGain()); env.gain.value = 0;
    const pan = ctx.createStereoPanner ? node(ctx.createStereoPanner()) : null;
    const tone = node(ctx.createOscillator());
    tone.type = 'sine';
    tone.frequency.value = ringTone;
    const lfo = node(ctx.createOscillator());
    lfo.frequency.value = RING.waver.hz;
    const lfoDepth = node(ctx.createGain());
    lfoDepth.gain.value = ringTone * (Math.pow(2, RING.waver.cents / 1200) - 1);
    lfo.connect(lfoDepth); lfoDepth.connect(tone.frequency);
    tone.connect(env);
    const noise = node(ctx.createBufferSource());
    noise.buffer = noiseBuffer(2);
    noise.loop = true;
    const band = node(ctx.createBiquadFilter());
    band.type = 'bandpass'; band.frequency.value = ringTone; band.Q.value = 24;
    const breath = node(ctx.createGain()); breath.gain.value = RING.breath * 4;
    noise.connect(band); band.connect(breath); breath.connect(env);
    const airBand = node(ctx.createBiquadFilter());
    airBand.type = 'bandpass'; airBand.frequency.value = 7200; airBand.Q.value = 0.7;
    const airEnv = node(ctx.createGain()); airEnv.gain.value = 0;
    noise.connect(airBand); airBand.connect(airEnv);
    if (pan) { env.connect(pan); airEnv.connect(pan); pan.connect(lim); }
    else { env.connect(lim); airEnv.connect(lim); }
    tone.start(); lfo.start(); noise.start();
    ring = { env, pan, tone, lfo, lfoDepth, band, airEnv, sources: [tone, lfo, noise] };
  }

  function teardown() {
    for (const s of ring?.sources ?? []) { try { s.stop(); } catch {} }
    for (const n of chain) { try { n.disconnect(); } catch {} }
    chain = [];
    ring = null;
  }

  /** A limiter like the page's (page-audio.js `ensureListener`). */
  function freshLimiter() {
    const l = ctx.createDynamicsCompressor();
    l.threshold.value = -1; l.knee.value = 0; l.ratio.value = 20;
    l.attack.value = 0.003; l.release.value = 0.15;
    return l;
  }

  function watchOutput() {
    if (!ctx.createAnalyser) return;
    outTap = ctx.createAnalyser();
    outTap.fftSize = 2048;
    tapBuf = new Float32Array(outTap.fftSize);
    lim.connect(outTap);
    if (!inTap) {
      inTap = ctx.createAnalyser();
      inTap.fftSize = 2048;
      entry.connect(inTap);
    }
  }

  const rmsOf = tap => {
    tap.getFloatTimeDomainData(tapBuf);
    let x = 0;
    for (let i = 0; i < tapBuf.length; i++) { const v = tapBuf[i]; if (v > -SANE && v < SANE) x += v * v; }
    return Math.sqrt(x / tapBuf.length);
  };

  /**
   * The cut-out detector (play test 3, "it still cuts out, but it comes back
   * after a while"): sound coming in and next to none going out for most of
   * a second is reported, once an episode, with what the mix was doing:
   * muffled by a blast (and which), zeroing bad samples, or neither.
   */
  // On the audio clock, not the game's: a slow frame must not stretch it.
  let silentSince = null, reported = false;
  function watchCutOut() {
    if (!inTap || !outTap || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const inRms = rmsOf(inTap);
    const outRms = rmsOf(outTap);
    if (inRms > 0.01 && outRms < 0.0015) silentSince ??= now;
    else { silentSince = null; reported = false; }
    const silentFor = silentSince === null ? 0 : now - silentSince;
    health.levels = { in: +inRms.toFixed(4), out: +outRms.toFixed(4), silentFor: +silentFor.toFixed(2) };
    if (silentFor < 0.75 || reported) return;
    reported = true;
    let why;
    if (now - lastBadAt < 1.5) why = `samples that were not sound were zeroed (${health.caught} so far); the gunshot filters were rebuilt`;
    else if (muffle.frequency.value < 2500 && lastDeaf) {
      why = `deafened by ${lastDeaf.cause} (${Math.round(lastDeaf.amount * 100)} %, ${Math.round(now - lastDeaf.at)} s ago)`;
    } else {
      why = `cause unknown: in ${inRms.toFixed(4)}, out ${outRms.toFixed(4)}, muffle ${Math.round(muffle.frequency.value)} Hz, limiter ${lim.reduction?.toFixed?.(1) ?? '?'} dB`;
    }
    health.cutOuts += 1;
    health.lastIssue = { at: Math.round(now), kind: 'cut out', why };
    page.report?.(`sound cut out: ${why}`);
  }

  /**
   * Dips (play test 4, "in the thick of it, it cuts out and back all the
   * time"): ten times a second, the mix out of the limiter against the mix
   * into the entry. The chain only adds (rooms, echoes) unless it is muffled
   * or zeroing, so the output falling 12 dB under its own recent ratio to the
   * input for 150 ms or more is a dip, counted and, at most every 5 s, said
   * with what the chain was doing. And the audio thread's missed blocks
   * (`playbackStats`, Chrome), which are dropouts too.
   */
  const ratios = [];
  let dipSince = null, dipDeep = 0, dipsWindow = [], lastDipSay = -Infinity;
  let runs0 = null, lastRunSay = -Infinity;
  function watchDips() {
    if (!inTap || !outTap || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const i = rmsOf(inTap), o = rmsOf(outTap);
    if (i > 0.003) {
      const r = 20 * Math.log10((o + 1e-7) / (i + 1e-7));
      let best = -Infinity;
      for (const e of ratios) if (now - e.t <= 0.8 && e.r > best) best = e.r;
      ratios.push({ t: now, r });
      while (ratios.length && now - ratios[0].t > 0.8) ratios.shift();
      if (Number.isFinite(best) && r < best - 12) {
        dipSince ??= now;
        dipDeep = Math.min(dipDeep, r - best);
      } else if (dipSince !== null) {
        const long = now - dipSince;
        if (long >= 0.15) {
          health.dips += 1;
          dipsWindow.push({ t: now, long, deep: dipDeep, cut: muffle.frequency.value, bad: now - lastBadAt < 1 });
        }
        dipSince = null; dipDeep = 0;
      }
    }
    dipsWindow = dipsWindow.filter(d => now - d.t < 5);
    if (dipsWindow.length && now - lastDipSay >= 5) {
      lastDipSay = now;
      const deaf = dipsWindow.filter(d => d.cut < 8000).length;
      const bad = dipsWindow.filter(d => d.bad).length;
      const deep = Math.min(...dipsWindow.map(d => d.deep));
      const why = bad ? 'bad samples zeroed' : deaf === dipsWindow.length ? `deafened (${lastDeaf?.cause ?? 'a blast'})` : 'not deafened, no bad samples';
      page.report?.(`the mix dipped ${dipsWindow.length} times in 5 s, at worst ${Math.round(deep)} dB: ${why}`);
      health.lastIssue = { at: Math.round(now), kind: 'dips', count: dipsWindow.length, deepest: Math.round(deep), why };
    }
    const st = ctx.playbackStats;
    if (st && typeof st.underrunEvents === 'number') {
      if (runs0 === null) runs0 = { n: st.underrunEvents, ms: st.underrunDuration };
      const dn = st.underrunEvents - runs0.n;
      if (dn > 0) {
        health.underruns += dn;
        if (now - lastRunSay >= 5) {
          lastRunSay = now;
          page.report?.(`the audio thread missed ${dn} blocks (${Math.round((st.underrunDuration - runs0.ms) * 1000)} ms of sound lost)`);
        }
        runs0 = { n: st.underrunEvents, ms: st.underrunDuration };
      }
    }
  }

  function addGuard() {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('audioguard') === '0') return;
    if (!ctx.audioWorklet || typeof Blob === 'undefined' || typeof AudioWorkletNode === 'undefined') return;
    const url = URL.createObjectURL(new Blob([GUARD_SOURCE], { type: 'application/javascript' }));
    ctx.audioWorklet.addModule(url).then(() => {
      if (!ready || guard) return;
      guard = new AudioWorkletNode(ctx, 'bf-audio-guard', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
        channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
      });
      guard.port.onmessage = e => onGuard(e.data);
      // In between the entry and the chain's muffle; the chain keeps what it
      // is doing (a ringing already under way). `checkOutput` would catch
      // anything that reached it before.
      // Only the entry's edge to the muffle (its meter stays on it).
      try { entry.disconnect(muffle); } catch { /* not connected */ }
      entry.connect(guard);
      guard.connect(muffle);
      health.guarded = true;
    }).catch(err => console.warn('audio guard', err)).finally(() => URL.revokeObjectURL(url));
  }

  let badRun = 0, lastBadAt = -Infinity;
  function onGuard({ bad, peak, alert }) {
    if (alert) {
      // The first bad block: whatever upstream holds it is rebuilt now.
      lastBadAt = ctx.currentTime;
      health.episodes += 1;
      health.lastIssue = { at: Math.round(ctx.currentTime), samples: bad, kind: 'input' };
      const n = page.repairUpstream?.() ?? 0;
      console.warn(`audio guard: samples that were not sound zeroed in the mix (episode ${health.episodes}); ${n} voice filters rebuilt`);
      page.report?.(`bad samples caught and the gunshot filters rebuilt (${health.episodes})`);
      return;
    }
    health.peak = Math.max(health.peak * 0.9, peak);
    if (!(bad > 0)) { badRun = 0; return; }
    lastBadAt = ctx.currentTime;
    health.caught += bad;
    badRun += 1;
    // Still coming after a second: a voice's own filter upstream holds it
    // (a biquad fed one such sample puts out nothing else, measured), so the
    // voices' filters are built again, and again every two seconds it lasts.
    if (badRun % 4 === 2) {
      const n = page.repairUpstream?.() ?? 0;
      console.warn(`audio guard: still coming; ${n} voice filters rebuilt`);
    }
  }

  /** The chain and the limiter built again (the limiter's output was not sound). */
  function repair(reason) {
    health.repairs += 1;
    health.lastIssue = { at: Math.round(ctx.currentTime), kind: reason };
    console.warn(`audio environment: ${reason}; the mix chain and limiter rebuilt (repair ${health.repairs})`);
    teardown();
    try { lim.disconnect(); } catch {}
    lim = freshLimiter();
    lim.connect(ctx.destination);
    page.setLimiter?.(lim);
    watchOutput();
    build(guard ?? entry);
    page.repairUpstream?.();
  }

  /** The limiter's last few milliseconds: anything not a number? */
  function checkOutput() {
    if (!outTap || ctx.state !== 'running') return;
    outTap.getFloatTimeDomainData(tapBuf);
    for (let i = 0; i < tapBuf.length; i++) {
      const v = tapBuf[i];
      if (!(v > -SANE && v < SANE)) { repair('the limiter put out samples that were not sound'); return; }
    }
  }

  /** A context that was running and stopped (the system took the device,
   *  the machine slept) comes back on the next key or click. */
  function watchState() {
    ctx.addEventListener?.('statechange', () => {
      if (ctx.state === 'running') { wasRunning = true; return; }
      if (!wasRunning || ctx.state === 'closed') return;
      health.lastIssue = { at: Math.round(ctx.currentTime), kind: `context ${ctx.state}` };
      console.warn(`audio environment: the audio context is ${ctx.state}; it resumes on the next key or click`);
      page.report?.(`the system ${ctx.state === 'interrupted' ? 'interrupted' : 'suspended'} the sound; it comes back on the next key or click`);
      const wake = () => { ctx.resume?.().catch(() => {}); };
      addEventListener('pointerdown', wake, { once: true, capture: true });
      addEventListener('keydown', wake, { once: true, capture: true });
    });
    wasRunning = ctx.state === 'running';
  }

  function install() {
    const L = page.listener?.();
    const pageLim = page.limiter?.();
    if (!L || !pageLim || ready) return ready;
    ctx = L.context;
    lim = pageLim;
    try {
      entry = ctx.createGain();
      L.gain.disconnect();
      L.gain.connect(entry);
      build(entry);
      watchOutput();
      watchState();
      // The watch on the output runs on its own clock, not the game's frame:
      // a stalled or slow frame must not hide a cut-out.
      setInterval(() => { try { checkOutput(); watchCutOut(); } catch (err) { console.warn('audio watch', err); } }, 250);
      setInterval(() => { try { watchDips(); } catch (err) { console.warn('audio dips', err); } }, 100);
      ready = true;
      addGuard();
    } catch (err) {
      console.warn('audio environment', err);
      ready = false;
    }
    return ready;
  }

  /** The world round the ear: rays out and up from the camera. */
  function probe() {
    const c = page.camera?.position;
    const col = page.collider?.();
    if (!c || !col?.cast) return;
    const up = col.cast(c.x, c.y, c.z, 0, 1, 0, 30, -1);
    state.roofed = !!up && up.t < 9;
    const R = AUDIO_ENV.reach, n = AUDIO_ENV.rays;
    const walls = [];
    let closed = 0;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const dx = Math.sin(a), dz = Math.cos(a);
      // A little up from the ear, over a sandbag's top.
      const h = col.cast(c.x, c.y + 0.2, c.z, dx, 0.05, dz, R, -1);
      const d = h ? h.t : Infinity;
      walls.push({ a, d });
      if (d < R) closed += 1 - d / R;
    }
    state.walls = walls;
    state.enclosure = closed / n;
    const close = walls.filter(w => w.d < 12).length;
    state.indoor = state.roofed && close >= n * 0.6;
    // Most of Berlin's houses carry no roof in their collision (measured: 230
    // of 3,721 columns over 600 m square hit anything from above), so walls
    // close on nearly every side count as a room without one.
    state.boxed = !state.indoor && walls.filter(w => w.d < 8).length >= n * 0.83;
  }

  /** The sends and the echoes to what `probe` found. */
  function apply() {
    if (!ready) return;
    const t = ctx.currentTime, tau = 0.35;
    const room = state.indoor ? AUDIO_ENV.room : state.boxed ? AUDIO_ENV.room * 0.7
      : state.roofed ? AUDIO_ENV.room * 0.4 : 0;
    const street = state.indoor ? 0.06 : state.boxed ? 0.12 : AUDIO_ENV.open + (AUDIO_ENV.street - AUDIO_ENV.open) * Math.min(1, state.enclosure * 1.8);
    roomSend.gain.setTargetAtTime(room, t, tau);
    streetSend.gain.setTargetAtTime(street, t, tau);
    // The nearest wall in each quarter round the ear, by the camera's facing.
    const cam = page.camera;
    const yaw = cam ? Math.atan2(-cam.matrixWorld.elements[8], -cam.matrixWorld.elements[10]) : 0;
    for (let q = 0; q < 4; q++) {
      let best = null;
      for (const w of state.walls) {
        const rel = Math.atan2(Math.sin(w.a - yaw), Math.cos(w.a - yaw));
        const quarter = Math.floor(((rel + Math.PI * 1.25) % (Math.PI * 2)) / (Math.PI / 2)) % 4;
        if (quarter !== q || !Number.isFinite(w.d)) continue;
        if (!best || w.d < best.d) best = { ...w, rel };
      }
      const tap = taps[q];
      if (!best || best.d < 1.2) { tap.g.gain.setTargetAtTime(0, t, tau); continue; }
      const delay = Math.min(AUDIO_ENV.echoMax, 2 * best.d / 343);
      const level = AUDIO_ENV.echo / (1 + best.d / 4) * (state.indoor || state.boxed ? 0.5 : 1);
      tap.dl.delayTime.setTargetAtTime(delay, t, tau);
      tap.g.gain.setTargetAtTime(delay >= AUDIO_ENV.echoMax ? 0 : level, t, tau);
      // The camera looks down its -Z, so a wall to the right is +rel here.
      tap.pan?.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, -Math.sin(best.rel))), t, tau);
    }
  }

  return {
    get state() {
      const mix = ready ? {
        cutoff: Math.round(muffle.frequency.value), dry: +dry.gain.value.toFixed(2),
        room: +roomSend.gain.value.toFixed(3), street: +streetSend.gain.value.toFixed(3),
        ring: +ring.env.gain.value.toFixed(4), tone: Math.round(ring.tone.frequency.value),
        pan: ring.pan ? +ring.pan.pan.value.toFixed(2) : 0,
        echoes: taps.map(t => ({ ms: Math.round(t.dl.delayTime.value * 1000), level: +t.g.gain.value.toFixed(3) })),
      } : null;
      return { ...state, ready, mix, health: { ...health }, context: ctx?.state ?? null };
    },
    /** The live nodes, for a headless check (`?shots`). */
    nodes() { return ready ? { ctx, entry, guard, muffle, dry, lim, ring } : null; },
    tick(dt) {
      if (!ready && !install()) return;
      probeIn -= dt;
      if (probeIn <= 0) {
        probeIn = AUDIO_ENV.every;
        probe();
        apply();
      }
    },
    /**
     * A blast or a gun's report close by: `amount` 0..1 of the hearing gone
     * at once, coming back over seconds, and the ears ringing with it, the
     * louder in the ear toward `at` ([x, y, z], optional).
     */
    deafen(amount, at = null, cause = 'a blast') {
      if (!ready || !ring || !(amount > 0.03)) return;
      const t = ctx.currentTime;
      const a = Math.min(1, amount);
      state.deaf = a;
      const low = Math.max(AUDIO_ENV.floor, AUDIO_ENV.clear * Math.pow(1 - a, DEAF.curve));
      lastDeaf = { amount: a, cause, at: ctx.currentTime, low };
      const f = muffle.frequency;
      const now = f.value;
      // Only ever deeper than it already is.
      if (low < now) {
        f.cancelScheduledValues(t);
        f.setValueAtTime(now, t);
        f.exponentialRampToValueAtTime(low, t + 0.04);
        const hold = DEAF.hold[0] + (DEAF.hold[1] - DEAF.hold[0]) * a;
        const back = DEAF.back[0] + (DEAF.back[1] - DEAF.back[0]) * a;
        f.setValueAtTime(low, t + 0.04 + hold);
        f.setTargetAtTime(AUDIO_ENV.clear, t + 0.04 + hold, back);
        // The whole mix a little down while it rings.
        dry.gain.cancelScheduledValues(t);
        dry.gain.setValueAtTime(dry.gain.value, t);
        dry.gain.linearRampToValueAtTime(1 - DEAF.dip * a, t + 0.05);
        dry.gain.setTargetAtTime(1, t + 0.05 + hold, back);
      }
      // The ringing. A fresh one (the last gone quiet) takes a tone of its
      // own; one already ringing keeps its tone and only grows.
      const env = ring.env.gain;
      const cur = env.value;
      const fresh = cur < 0.002;
      if (fresh) {
        ringTone = RING.tone[0] + Math.random() * (RING.tone[1] - RING.tone[0]);
        ring.lfoDepth.gain.setValueAtTime(ringTone * (Math.pow(2, RING.waver.cents / 1200) - 1), t);
      }
      const peak = RING.peak * Math.pow(a, 1.3) + 0.003;
      const hold = RING.hold[0] + (RING.hold[1] - RING.hold[0]) * a;
      const fade = RING.fade[0] + (RING.fade[1] - RING.fade[0]) * a;
      env.cancelScheduledValues(t);
      env.setValueAtTime(cur, t);
      env.linearRampToValueAtTime(Math.max(peak, cur), t + RING.attack);
      env.setValueAtTime(Math.max(peak, cur), t + RING.attack + hold);
      env.setTargetAtTime(0, t + RING.attack + hold, fade);
      // The tone sags a little as it dies away.
      for (const p of [ring.tone.frequency, ring.band.frequency]) {
        p.cancelScheduledValues(t);
        p.setValueAtTime(fresh ? ringTone : p.value, t);
        p.setTargetAtTime(ringTone * (1 - RING.sag * a), t + RING.attack + hold * 0.5, fade * 1.2);
      }
      // A hiss of air at the bang, gone in a moment.
      const air = ring.airEnv.gain;
      air.cancelScheduledValues(t);
      air.setValueAtTime(air.value, t);
      air.linearRampToValueAtTime(peak * RING.air, t + 0.02);
      air.setTargetAtTime(0, t + 0.08, 0.25 + 0.45 * a);
      // Louder in the ear toward the bang.
      if (ring.pan) {
        let side = 0;
        const cam = page.camera;
        if (at && cam?.matrixWorld) {
          const e = cam.matrixWorld.elements;
          const x = (at[0] ?? at.x) - cam.position.x, z = (at[2] ?? at.z) - cam.position.z;
          const d = Math.hypot(x, z);
          // The camera's right is its matrix's first column.
          if (d > 0.3) side = (x * e[0] + z * e[2]) / (d * (Math.hypot(e[0], e[2]) || 1));
        }
        const p = Number.isFinite(side) ? Math.max(-0.6, Math.min(0.6, side * 0.6)) : 0;
        ring.pan.pan.cancelScheduledValues(t);
        ring.pan.pan.setTargetAtTime(cur < 0.002 ? p : (ring.pan.pan.value + p) / 2, t, 0.05);
      }
    },
    /**
     * How a gunshot at `position` {x, y, z} reaches the ear: `{ cutoff, gain }`
     * (the air's absorption with distance; muffled and quieter through a wall).
     */
    shade(position) {
      const c = page.camera?.position;
      if (!c || !position) return null;
      const dx = position.x - c.x, dy = position.y - c.y, dz = position.z - c.z;
      const d = Math.hypot(dx, dy, dz);
      if (!Number.isFinite(d)) return null;
      let cutoff = Math.max(2500, 20000 * Math.exp(-d / 260));
      let gain = 1;
      const col = page.collider?.();
      if (col?.cast && d > 1.5) {
        const h = col.cast(c.x, c.y, c.z, dx / d, dy / d, dz / d, d - 1.0, -1);
        if (h) { cutoff = Math.min(cutoff, 700 + 1400 * Math.exp(-d / 60)); gain = 0.55; }
      }
      return { cutoff, gain };
    },
  };
}
