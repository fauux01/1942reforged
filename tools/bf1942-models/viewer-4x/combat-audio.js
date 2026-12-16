// Local mod: gunfire and explosions by distance, made from the near sounds
// (features/combat-audio, 2026-11-17). Replaces `distant-fire.js`.
//
// The owner: "I'm still not happy with the distant audio system" -- the far
// layer played cut shots of the game's own far-off recordings (`mgdist*`,
// `explfar`) and his reference recordings in four fixed bands. This plays the
// weapon's OWN near sample (`weapons.json` `file`, the report the shooter
// hears) at every distance and changes it the way distance changes sound:
//
//   - Air and ground take the spectrum apart, not a single low-pass: the
//     direct sound goes through two of five shared EQ chains (high-pass, low
//     shelf, a mid peak, high shelf, low-pass), crossfaded by distance, so
//     the timbre moves continuously. The far chains are fitted to two real
//     recordings of distant gunfire the owner found (octave levels in
//     `features/combat-audio/README.md`): the close-miked thump below 100 Hz
//     goes, the 300 Hz..1.2 kHz body stays and comes forward, the highs fall
//     about 10 dB an octave above 1.25 kHz, and a little "pop" stays at 1 kHz.
//   - The attack softens (`TRANSIENT`): a voice's gain starts low and opens
//     over a few to 35 ms, so a far shot is a pop and not a crack, while a
//     burst stays one shot after another.
//   - Reflections, separately from the direct sound, taken after the distance
//     chains (a reflection has come as far and is as dulled): a shared echo network of
//     discrete, darkening, panned taps (the landscape answering, timed from
//     the level's environment and the walls the listener's own probe found,
//     `audio-environment.js`), and one shared outdoor convolution tail made
//     here (sparse at first, thin, highs dying first; the references decay
//     20 dB in 0.4..1 s). Every shot only sends to them.
//   - The direct-to-reverberant ratio falls with distance (`DRR`): the
//     reflected share rises while its absolute level still falls.
//   - It arrives late, at 343 m/s (`start(at)`, no timers), comes from its
//     side (stereo pan, narrower far off), and a building or a hill between
//     (one cached, throttled ray) takes the direct sound down and darker
//     while its reflections stay.
//   - Explosions are their own model: their own five chains (the lows kept),
//     a two-band split per blast (the highs' attack softened, the lows not),
//     and a rolling rumble made here (a slow, low noise whose length grows
//     with distance and size) -- never the recording pitched down.
//
// The game's own patch keeps the near field: a remote soldier's round still
// plays his weapon's `.ssc` (`world-fire.js`) and an explosion its bundle
// (`effect-audio.js`) close by, faded out by `patchWeight` as this fades in,
// so nothing is heard twice. The player's own gun is not touched.
//
// Cost: a gunshot is five nodes (source, attack gain, panner, two sends; a
// sixth while a wall is between), a blast nine and its rumble four more;
// everything else is shared and built once. At most
// `maxVoices` sound; past it the quietest goes. `?combataudio=0` turns it off,
// `?audiodebug` (or F7) opens the live tuning panel (`combat-audio-panel.js`).

export const COMBAT_AUDIO = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('combataudio') !== '0',
  /** The speed of sound (m/s) and the longest arrival wait (s). */
  speed: 343, maxDelay: 6,
  /** Voices at once: gunshots, and blasts (each with its rumble). */
  maxVoices: 56, maxBlasts: 10,
  /** The shortest a shooter's rounds may follow each other (s): an MG42's
   *  cycle is 0.05 s, so this only stops a doubled event. */
  minGap: 0.04,
  /** The whole layer's level. */
  level: 1,
  /** Where this takes over from the game's patch (m): the patch at full
   *  below `[0]`, this at full above `[1]`, an equal-power crossfade between. */
  handover: { gun: [16, 40], vehicle: [70, 150], blast: [60, 160] },
  /** The direct sound's fall: 1/d from `near` (the patch's DirectSound
   *  minimum distance, so the hand-over meets it level) out to `knee`, then
   *  (knee/d)^far. Explosions have their own. */
  spreading: { gun: { near: 6, knee: 110, far: 0.55 }, blast: { near: 14, knee: 160, far: 0.6 } },
  /** The reflected share of a shot: `base * (d / 25) ^ grow`, at most `max`.
   *  `grow` stays under `spreading.gun.far`, so the reflections' absolute
   *  level never rises with distance, only their share. */
  drr: { base: 0.3, grow: 0.55, max: 2.6 },
  /** Of the reflected share, how much is discrete echoes rather than the
   *  diffuse tail: near (0 m) and far (`at` m and on). */
  echoShare: { near: 0.75, far: 0.45, at: 900 },
  /** Kinds (tracers.js `weaponKind`): level and how far it carries (m). */
  kinds: {
    mg: { level: 1, reach: 2200 }, smg: { level: 0.82, reach: 1700 },
    rifle: { level: 1, reach: 2200 }, pistol: { level: 0.5, reach: 900 },
    cannon: { level: 1.35, reach: 3500 }, grenade: { level: 0.95, reach: 1500 },
    blast: { level: 1.45, reach: 4000 },
  },
  /** Stereo width of a placed voice near and far (a far fight is less pointed). */
  width: { near: 0.92, far: 0.55, at: 1200 },
  /** A source behind the listener sounds this much farther (head shadow). */
  behind: 1.15,
  /** Occlusion: how much of the direct sound a wall or hill takes (0..1), how
   *  much farther it then sounds, and how the rays are spent. */
  occlusion: { strength: 0.6, spectral: 2.4, every: 0.3, perFrame: 6, cell: 15 },
  /** The live tuning panel's multipliers (1 = as tabled). */
  tune: {
    simDistance: 0, attenuation: 1, cutoff: 1, transient: 1, wet: 1, echo: 1,
    echoDelay: 1, decay: 1, occlusion: 1, rumble: 1, delay: 1, raw: false, preset: 'auto',
  },
};

/** The direct sound's five EQ chains for guns, by distance (m). `hp` and `lp`
 *  in Hz (0 off), `low` a shelf at 260 Hz, `mid` a peak at `midHz` (Q 0.8),
 *  `high` a shelf at 3.5 kHz, all dB. Fitted by an offline render of a Bren
 *  round (README, "Measured"): at 600..1200 m its octave shape against the
 *  315 Hz octave is the two references'. */
export const GUN_BANDS = [
  { at: 0, hp: 0, low: 0, mid: 0, midHz: 900, high: 0, lp: 0 },
  { at: 120, hp: 50, low: -2, mid: 2, midHz: 1000, high: -4, lp: 15000 },
  { at: 350, hp: 100, low: -6, mid: 5, midHz: 1050, high: -9, lp: 9000 },
  { at: 800, hp: 150, low: -12, mid: 8, midHz: 1100, high: -14, lp: 6000 },
  { at: 1600, hp: 180, low: -14, mid: 9, midHz: 1000, high: -19, lp: 3800 },
];

/** Explosions' five: the lows stay (they carry), the mids thin, the highs go. */
export const BLAST_BANDS = [
  { at: 0, hp: 0, low: 0, mid: 0, midHz: 1000, high: 0, lp: 0 },
  { at: 150, hp: 0, low: 1, mid: -2, midHz: 1000, high: -6, lp: 9000 },
  { at: 400, hp: 18, low: 2, mid: -5, midHz: 900, high: -12, lp: 4500 },
  { at: 900, hp: 22, low: 3, mid: -8, midHz: 800, high: -18, lp: 2200 },
  { at: 1800, hp: 25, low: 3, mid: -10, midHz: 700, high: -24, lp: 1200 },
];

/** The attack by distance: the voice opens from `floor` to full over
 *  `attack` s (the panel's `transient` scales both away from none). */
export const TRANSIENT = [
  { at: 0, attack: 0, floor: 1 },
  { at: 120, attack: 0.004, floor: 0.55 },
  { at: 350, attack: 0.01, floor: 0.32 },
  { at: 800, attack: 0.02, floor: 0.2 },
  { at: 1600, attack: 0.035, floor: 0.12 },
];

/** Environments: the echo taps (s after the direct sound, and level), how
 *  dark they get (Hz at the first and last tap), the tail's T60 by band (s:
 *  low, mid, high), its pre-delay, and how much of each is sent. */
export const ENVIRONMENTS = {
  open: {
    taps: [[0.16, 0.42], [0.29, 0.34], [0.46, 0.27], [0.68, 0.2], [0.95, 0.15], [1.3, 0.1], [1.75, 0.07], [2.3, 0.05]],
    bright: 3200, dark: 900, t60: [1.8, 1.6, 0.55], predelay: 0.07, echo: 1, late: 1,
  },
  desert: {
    taps: [[0.24, 0.3], [0.55, 0.24], [0.9, 0.17], [1.4, 0.12], [2.0, 0.08], [2.7, 0.05], [3.4, 0.03], [4.1, 0.02]],
    bright: 2800, dark: 800, t60: [1.5, 1.5, 0.45], predelay: 0.09, echo: 0.8, late: 0.85,
  },
  urban: {
    taps: [[0.045, 0.5], [0.075, 0.42], [0.11, 0.36], [0.16, 0.3], [0.23, 0.24], [0.33, 0.18], [0.47, 0.13], [0.66, 0.09]],
    bright: 4200, dark: 1300, t60: [2.0, 1.7, 0.7], predelay: 0.03, echo: 1.25, late: 1.15,
  },
  forest: {
    taps: [[0.09, 0.3], [0.17, 0.26], [0.28, 0.22], [0.42, 0.18], [0.6, 0.14], [0.85, 0.1], [1.15, 0.07], [1.5, 0.05]],
    bright: 2400, dark: 700, t60: [2.0, 1.9, 0.45], predelay: 0.05, echo: 0.9, late: 1.25,
  },
};

/** A level's environment by its name (lower case); `open` otherwise. The
 *  listener's own surroundings blend toward `urban` as walls close in. */
export const LEVEL_ENVIRONMENTS = {
  el_alamein: 'desert', tobruk: 'desert', gazala: 'desert', battleaxe: 'desert', aberdeen: 'desert',
  kasserine_pass: 'desert', operation_aberdeen: 'desert',
  berlin: 'urban', stalingrad: 'urban', kharkov: 'urban', market_garden: 'urban', caen: 'urban',
  bocage: 'forest', battle_of_the_bulge: 'forest', liberation_of_caen: 'urban', anzio: 'urban',
};

/** Explosions: the near samples by size, the split frequency (Hz), and the
 *  rumble: its share of the direct, `share * (d / 50) ^ grow` up to `max`
 *  (`grow` under the blast's own fall, so the rumble too only gets quieter),
 *  its attack and decay by distance and size, its low-pass. */
export const EXPLOSION = {
  samples: { small: 'Handgranade', vehicle: 'aniexpl2', large: 'explgas', cannon: 'srmfire' },
  split: 220,
  rumble: { share: 0.22, grow: 0.42, max: 1.6, attack: [0.02, 0.35], decay: [0.8, 4.2], at: 2000, lowpass: 200, level: 1.4 },
};


/** How much of the tail the two ears share (0 each its own, 1 mono). */
const TAIL_COHERENCE = 0.75;

/** A round still this far (s) from arriving is kept as a list entry. */
const ARRIVE_AHEAD = 0.15;
/** At most this many rounds on their way at once (the farthest go first). */
const MAX_PENDING = 600;

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
const pick = list => list[Math.floor(Math.random() * list.length)];

/** Where `d` falls in a distance table: `{ i, f }` (log-distance fraction). */
export function tableAt(table, d) {
  const x = Math.max(0, d);
  for (let i = 0; i < table.length - 1; i++) {
    if (x < table[i + 1].at) {
      const a = Math.log1p(table[i].at), b = Math.log1p(table[i + 1].at);
      return { i, f: clamp((Math.log1p(x) - a) / (b - a), 0, 1) };
    }
  }
  return { i: table.length - 2, f: 1 };
}

/** The direct sound's gain at `d` m (`COMBAT_AUDIO.spreading` shape). */
export function directGain(d, law, exponentScale = 1) {
  const near = law.near, knee = law.knee;
  const x = Math.max(near, d);
  if (x <= knee) return Math.pow(near / x, exponentScale);
  return Math.pow(near / knee, exponentScale) * Math.pow(knee / x, law.far * exponentScale);
}

/** The reflected share at `d` m for a source falling by `law` (its
 *  `spreading` row): the share's growth is held under the direct sound's
 *  fall, so the reflections' absolute level never rises with distance. */
export function reflectedShare(d, law = COMBAT_AUDIO.spreading.gun) {
  const r = COMBAT_AUDIO.drr;
  const grow = Math.min(r.grow, law.far * 0.9);
  return Math.min(r.max, r.base * Math.pow(Math.max(1, d) / 25, grow));
}

/** This system's weight at `d` m for a hand-over pair (`handover`): 0 near, 1
 *  far, equal power. The game patch's weight is `patchWeightAt`. */
export function combatWeightAt(d, pair) {
  const t = smooth((d - pair[0]) / Math.max(1, pair[1] - pair[0]));
  return Math.sin(t * Math.PI / 2);
}
export function patchWeightAt(d, pair) {
  const t = smooth((d - pair[0]) / Math.max(1, pair[1] - pair[0]));
  return Math.cos(t * Math.PI / 2);
}

/**
 * `page`: `listener()` (three's AudioListener or null), `farNodes()` (the
 * environment's nodes: `dry`, `muffle`), `buffer(rel)` (a decoded buffer's
 * promise, relative to the level folder: `../_shared/sounds/x.mp3`),
 * `weaponSample(name)` (`{ buffer, loop }`'s promise), `master()`,
 * `envState()` (audio-environment.js `state`), `collider()`, `levelName()`.
 */
export function createCombatAudio(page) {
  const C = COMBAT_AUDIO;
  const stats = {
    shots: 0, blasts: 0, started: 0, dropped: 0, stolen: 0, gap: 0, suspended: 0, inaudible: 0,
    rays: 0, occluded: 0, cracks: 0, jsMs: 0, last: null,
  };
  const voices = [];             // { nodes, sources, level, kind, blast, end }
  const lastBy = new WeakMap();
  const trims = new WeakMap();   // AudioBuffer -> peak trim
  const samples = new Map();     // rel path -> promise of buffer
  const occl = new Map();        // key -> { o, at }
  // Rounds on their way (343 m/s): not nodes yet. `update` makes each one a
  // voice as it is about to arrive (`ARRIVE_AHEAD`), placed for where the
  // ear is by then; until then a far round costs a list entry.
  const pending = [];            // { at, play: (at) => void, d }
  let castsThisFrame = 0;
  let net = null;
  let envName = 'open', envBlend = null, envAt = -1;
  let cracking = 0;

  // ---- the shared network ------------------------------------------------

  const filter = (ctx, type, frequency, gain = 0, q = 0.7) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.gain.value = gain;
    f.Q.value = q;
    return f;
  };

  /** One EQ chain: input -> hp -> low shelf -> mid peak -> high shelf -> lp,
   *  then out three ways: the direct sound (`into`, unless null), and the
   *  echoes and the tail at this chain's distance's shares (`bandSends`).
   *  Reflections are taken after the distance's EQ: a reflection has come at
   *  least as far as the direct sound, and is at least as dulled. */
  function bandChain(ctx, band, into, echoIn, lateIn) {
    const hp = filter(ctx, 'highpass', Math.max(10, band.hp || 10), 0, 0.7);
    const low = filter(ctx, 'lowshelf', 260, band.low);
    const mid = filter(ctx, 'peaking', band.midHz, band.mid, 0.8);
    const high = filter(ctx, 'highshelf', 3500, band.high);
    const lp = filter(ctx, 'lowpass', band.lp || 20000, 0, 0.6);
    hp.connect(low); low.connect(mid); mid.connect(high); high.connect(lp);
    if (into) lp.connect(into);
    const echo = ctx.createGain(), late = ctx.createGain();
    echo.gain.value = 0; late.gain.value = 0;
    lp.connect(echo); echo.connect(echoIn);
    lp.connect(late); late.connect(lateIn);
    return { band, input: hp, echo, late, nodes: { hp, low, mid, high, lp } };
  }

  /** Each chain's reflection sends, by its distance (`drr`, `echoShare`,
   *  the panel's wet and echo): a voice crossfading between two chains gets
   *  its distance's direct-to-reverberant ratio. */
  function bandSends(snap = false) {
    if (!net) return;
    const t = net.ctx.currentTime, tau = snap ? 0.001 : 0.1;
    const set = (chains, scale, echoShareFixed, law = C.spreading.gun) => {
      for (const c of chains) {
        const d = Math.max(10, c.band.at);
        const wet = reflectedShare(d, law) * C.tune.wet * scale;
        const share = echoShareFixed ?? lerp(C.echoShare.near, C.echoShare.far, clamp(d / C.echoShare.at, 0, 1));
        c.echo.gain.setTargetAtTime(wet * share * C.tune.echo, t, tau);
        c.late.gain.setTargetAtTime(wet * (1 - share), t, tau);
      }
    };
    set(net.gunBands, 1, null);
    set(net.blastBands, 1.3, 0.4, C.spreading.blast);
    set([net.occWet], 1, null);
  }

  /** The outdoor tail: stereo, decorrelated, sparse at first, three bands
   *  dying at their own rates, after a pre-delay. Energy-normalised. */
  function makeTail(ctx, env) {
    const scale = C.tune.decay;
    const t60 = env.t60.map(t => Math.max(0.15, t * scale));
    const length = Math.min(5, Math.max(...t60) * 1.05 + env.predelay);
    const rate = ctx.sampleRate, n = Math.floor(length * rate);
    const buf = ctx.createBuffer(2, n, rate);
    const aLow = 1 - Math.exp(-2 * Math.PI * 350 / rate);
    const aHigh = 1 - Math.exp(-2 * Math.PI * 2600 / rate);
    let energy = 0;
    // One shared noise and one per ear: a far fight's tail still comes
    // mostly from its side (the stereo reference's two channels correlate
    // 0.8), so the ears share `TAIL_COHERENCE` of it.
    const common = new Float32Array(n);
    for (let i = 0; i < n; i++) common[i] = Math.random() * 2 - 1;
    const gate = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / rate - env.predelay;
      // Sparse to begin with (single reflections), dense later: the noise is
      // gated by a click train whose density rises over 0.25 s.
      gate[i] = t >= 0 && Math.random() < 0.08 + 0.92 * Math.min(1, t / 0.25) ? 1 : 0;
    }
    const kc = TAIL_COHERENCE, ki = Math.sqrt(1 - kc * kc);
    for (let ch = 0; ch < 2; ch++) {
      const out = buf.getChannelData(ch);
      let lo = 0, lp2 = 0;
      for (let i = 0; i < n; i++) {
        const t = i / rate - env.predelay;
        if (t < 0) continue;
        const w = gate[i] ? kc * common[i] + ki * (Math.random() * 2 - 1) : 0;
        lo += aLow * (w - lo);
        lp2 += aHigh * (w - lp2);
        const low = lo, mid = lp2 - lo, high = w - lp2;
        const s = low * Math.exp(-6.9 * t / t60[0]) + mid * Math.exp(-6.9 * t / t60[1]) + high * 0.6 * Math.exp(-6.9 * t / t60[2]);
        out[i] = s * Math.min(1, t / 0.01);
        energy += out[i] * out[i];
      }
    }
    const k = 1 / Math.sqrt(energy / 2 + 1e-9);
    for (let ch = 0; ch < 2; ch++) {
      const out = buf.getChannelData(ch);
      for (let i = 0; i < n; i++) out[i] *= k;
    }
    return buf;
  }

  /** The rumble's noise: 6 s of slow, low, rolling noise, two decorrelated channels. */
  function makeRumble(ctx) {
    const rate = ctx.sampleRate, n = Math.floor(6 * rate);
    const buf = ctx.createBuffer(2, n, rate);
    for (let ch = 0; ch < 2; ch++) {
      const out = buf.getChannelData(ch);
      let b = 0, roll = 0, rollTarget = 1, peak = 1e-6;
      const a = 1 - Math.exp(-2 * Math.PI * 140 / rate);
      for (let i = 0; i < n; i++) {
        b += a * ((Math.random() * 2 - 1) - b);
        // The roll: a new swell every 0.2..0.6 s, eased to.
        if (i % Math.floor(rate * (0.2 + Math.random() * 0.4)) === 0) rollTarget = 0.35 + Math.random() * 0.65;
        roll += (rollTarget - roll) * (8 / rate);
        out[i] = b * roll;
        peak = Math.max(peak, Math.abs(out[i]));
      }
      for (let i = 0; i < n; i++) out[i] *= 0.9 / peak;
    }
    return buf;
  }

  /** The shock wave of a passing round (moved from distant-fire.js). */
  function makeCrack(ctx, length) {
    const rate = ctx.sampleRate;
    const n = Math.floor(0.16 * rate);
    const buffer = ctx.createBuffer(1, n, rate);
    const data = buffer.getChannelData(0);
    const from = Math.floor(0.001 * rate), span = Math.max(4, Math.round(length * rate));
    for (let i = 0; i < span && from + i < n; i++) data[from + i] += 0.7 * (1 - (2 * i) / span);
    const a = 1 - Math.exp(-2 * Math.PI * 5200 / rate);
    let noise = 0;
    for (let i = 0; i < n; i++) {
      noise += a * ((Math.random() * 2 - 1) - noise);
      const t = i / rate;
      if (t > 0.0008) data[i] += noise * 2.2 * Math.exp(-t / 0.018);
    }
    let peak = 1e-6;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(data[i]));
    for (let i = 0; i < n; i++) data[i] *= 0.95 / peak;
    return buffer;
  }

  function network(ctx) {
    const room = page.farNodes?.() ?? null;
    const target = room?.dry ?? page.listener?.()?.getInput?.();
    if (net?.ctx === ctx) {
      if (target && net.target !== target) {
        try { net.deaf.disconnect(); } catch {}
        net.deaf.connect(target);
        net.target = target;
      }
      return net;
    }
    // Past the place's own reverb (that is for sounds made where the ear is),
    // but dulled with it when a blast deafens the ears.
    const deaf = filter(ctx, 'lowpass', 20000, 0, 0.5);
    if (target) deaf.connect(target);
    const out = ctx.createGain();
    out.gain.value = 1;
    out.connect(deaf);
    // The raw path for the A/B: no EQ, no reflections.
    const raw = ctx.createGain();
    raw.connect(out);
    // Echoes: eight taps, each delayed, darker, quieter and panned in turn.
    const echoIn = ctx.createGain();
    const echoPre = filter(ctx, 'highpass', 160, 0, 0.7);
    echoIn.connect(echoPre);
    const taps = [];
    for (let i = 0; i < 8; i++) {
      const dl = ctx.createDelay(6);
      const lp = filter(ctx, 'lowpass', 3000, 0, 0.6);
      const g = ctx.createGain();
      g.gain.value = 0;
      const pan = ctx.createStereoPanner();
      pan.pan.value = (i % 2 ? 1 : -1) * (0.15 + 0.05 * i);
      echoPre.connect(dl); dl.connect(lp); lp.connect(g); g.connect(pan); pan.connect(out);
      taps.push({ dl, lp, g, pan });
    }
    // The tail.
    const lateIn = ctx.createGain();
    const latePre = filter(ctx, 'highpass', 150, 0, 0.7);
    const tail = ctx.createConvolver();
    tail.normalize = false;
    lateIn.connect(latePre); latePre.connect(tail); tail.connect(out);
    // Direct chains, each feeding the echoes and the tail at its distance.
    const direct = ctx.createGain();
    direct.connect(out);
    const gunBands = GUN_BANDS.map(b => bandChain(ctx, b, direct, echoIn, lateIn));
    const blastBands = BLAST_BANDS.map(b => bandChain(ctx, b, direct, echoIn, lateIn));
    // An occluded voice's reflections: what the wall took off the direct
    // sound still comes round it, as far-off sound (the 800 m chain's tone).
    const occWet = bandChain(ctx, { ...GUN_BANDS[3], at: 600 }, null, echoIn, lateIn);
    // The rumble's own bus: low and warm.
    const rumbleIn = ctx.createGain();
    const rumbleLp = filter(ctx, 'lowpass', EXPLOSION.rumble.lowpass, 0, 0.6);
    const rumbleShelf = filter(ctx, 'lowshelf', 90, 3);
    rumbleIn.connect(rumbleLp); rumbleLp.connect(rumbleShelf); rumbleShelf.connect(out);
    // The crack: no bottom end.
    const crackIn = filter(ctx, 'highpass', 220, 0, 0.7);
    crackIn.connect(out);
    net = {
      ctx, target, deaf, out, direct, gunBands, blastBands, occWet, raw, echoIn, taps, lateIn, tail, rumbleIn,
      rumbleBuffer: makeRumble(ctx), crackIn, tailKey: null,
      cracks: [0.0024, 0.0034, 0.0046].map(length => ({ length, buffer: makeCrack(ctx, length) })),
      bandPower: new Map(),
    };
    applyEnvironment(true);
    bandSends(true);
    return net;
  }

  // ---- the environment --------------------------------------------------

  function presetName() {
    if (C.tune.preset && C.tune.preset !== 'auto') return C.tune.preset;
    const level = String(page.levelName?.() ?? '').toLowerCase();
    return LEVEL_ENVIRONMENTS[level] ?? 'open';
  }

  /** The environment now: the level's, blended toward a street by the walls
   *  close round the listener, the first taps timed off those walls. */
  function currentEnvironment() {
    const base = ENVIRONMENTS[presetName()] ?? ENVIRONMENTS.open;
    const st = page.envState?.() ?? null;
    const closed = clamp((st?.enclosure ?? 0) * 2.2, 0, 1);
    const urban = ENVIRONMENTS.urban;
    const mix = closed * (presetName() === 'urban' ? 0 : 0.8);
    const env = {
      name: presetName(), closed: +closed.toFixed(2),
      taps: base.taps.map((t, i) => [lerp(t[0], urban.taps[i][0], mix), lerp(t[1], urban.taps[i][1], mix)]),
      bright: lerp(base.bright, urban.bright, mix), dark: lerp(base.dark, urban.dark, mix),
      t60: base.t60, predelay: base.predelay,
      echo: lerp(base.echo, urban.echo, mix), late: lerp(base.late, urban.late, mix),
    };
    // The nearest walls the probe found answer first: 2d / c.
    const walls = (st?.walls ?? []).map(w => w.d).filter(d => Number.isFinite(d) && d > 2).sort((a, b) => a - b);
    for (let i = 0; i < 2 && i * 2 < walls.length; i++) {
      env.taps[i] = [2 * walls[i * 2] / C.speed, Math.max(env.taps[i][1], 0.45 / (1 + walls[i * 2] / 25))];
    }
    env.taps.sort((a, b) => a[0] - b[0]);
    return env;
  }

  function applyEnvironment(snap = false) {
    if (!net) return;
    const ctx = net.ctx;
    const env = currentEnvironment();
    envName = env.name;
    envBlend = env;
    const t = ctx.currentTime, tau = snap ? 0.001 : 0.4;
    env.taps.forEach(([delay, level], i) => {
      const tap = net.taps[i];
      const k = i / Math.max(1, env.taps.length - 1);
      tap.dl.delayTime.setTargetAtTime(clamp(delay * C.tune.echoDelay, 0.005, 5.9), t, tau);
      tap.g.gain.setTargetAtTime(level * env.echo, t, tau);
      tap.lp.frequency.setTargetAtTime(lerp(env.bright, env.dark, k), t, tau);
    });
    // The tail is rebuilt only when what it is made of changes.
    const key = `${env.name}:${C.tune.decay.toFixed(2)}`;
    if (net.tailKey !== key) {
      net.tailKey = key;
      net.tail.buffer = makeTail(ctx, ENVIRONMENTS[env.name] ?? ENVIRONMENTS.open);
    }
    net.lateIn.gain.setTargetAtTime(env.late, t, tau);
  }

  /** The band chains' power against flat (pink-weighted, 60 Hz..10 kHz), for
   *  the A/B's level match. Cached per chain and cutoff. */
  function bandPower(chain) {
    const key = `${chain.band.at}:${chain.band.lp}:${chain.band.midHz}:${C.tune.cutoff}`;
    let p = net.bandPower.get(chain);
    if (p?.key === key) return p.value;
    const N = 48, f = new Float32Array(N), mag = new Float32Array(N), ph = new Float32Array(N);
    for (let i = 0; i < N; i++) f[i] = 60 * Math.pow(10000 / 60, i / (N - 1));
    const total = new Float32Array(N).fill(1);
    for (const node of Object.values(chain.nodes)) {
      node.getFrequencyResponse(f, mag, ph);
      for (let i = 0; i < N; i++) total[i] *= mag[i];
    }
    let s = 0;
    for (let i = 0; i < N; i++) s += total[i] * total[i];
    const value = s / N;
    net.bandPower.set(chain, { key, value });
    return value;
  }

  // ---- occlusion --------------------------------------------------------

  /** How occluded a source at (x, y, z) is, 0..1, cached per `key` for
   *  `occlusion.every` s and smoothed; at most `perFrame` rays a frame. */
  function occlusionAt(key, x, y, z, ear, now) {
    const O = C.occlusion;
    const hit = occl.get(key);
    if (hit && now - hit.at < O.every) return hit.o;
    const col = page.collider?.();
    if (!col?.cast || castsThisFrame >= O.perFrame) return hit?.o ?? 0;
    castsThisFrame++;
    stats.rays++;
    const dx = x - ear[0], dy = y + 1.2 - ear[1], dz = z - ear[2];
    const d = Math.hypot(dx, dy, dz);
    let o = 0;
    if (d > 3) {
      // From the ear toward the source, stopping short of it (the source's
      // own wall or the ground it stands on is not between).
      const h = col.cast(ear[0], ear[1], ear[2], dx / d, dy / d, dz / d, d - 2.5, -1);
      o = h ? 1 : 0;
    }
    const prev = hit?.o ?? o;
    const next = prev + (o - prev) * 0.6;
    occl.set(key, { o: next, at: now });
    if (occl.size > 600) for (const k of [...occl.keys()].slice(0, 200)) occl.delete(k);
    if (o) stats.occluded++;
    return next;
  }

  // ---- voices -----------------------------------------------------------

  function cleanup(v) {
    const i = voices.indexOf(v);
    if (i >= 0) voices.splice(i, 1);
    for (const n of v.nodes) { try { n.disconnect(); } catch {} }
  }

  /** Room for a voice of `level`: true, or false when it is the quietest. */
  function makeRoom(level, blast) {
    const cap = blast ? C.maxBlasts : C.maxVoices;
    const pool = voices.filter(v => v.blast === blast);
    if (pool.length < cap) return true;
    let q = null;
    for (const v of pool) if (!v.stopping && (!q || v.level < q.level)) q = v;
    if (!q || q.level >= level) { stats.dropped++; return false; }
    q.stopping = true;
    const t = net.ctx.currentTime;
    for (const g of q.envs) { try { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.006); } catch {} }
    for (const s of q.sources) { try { s.stop(t + 0.04); } catch {} }
    stats.stolen++;
    return true;
  }

  function trimOf(buffer) {
    let t = trims.get(buffer);
    if (t) return t;
    let peak = 1e-6;
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const d = buffer.getChannelData(c);
      for (let i = 0; i < d.length; i += 2) peak = Math.max(peak, Math.abs(d[i]));
    }
    t = 0.85 / peak;
    trims.set(buffer, t);
    return t;
  }

  /** Hold a round that is still more than `ARRIVE_AHEAD` s away as a list
   *  entry (true), to be played by `update` as it arrives. An offline render
   *  (the measurements) schedules at once. */
  function defer(ctx, d, play) {
    if (page.offline || !(C.tune.delay > 0)) return false;
    const delay = Math.min(C.maxDelay, d / C.speed * C.tune.delay);
    if (delay <= ARRIVE_AHEAD) return false;
    if (pending.length >= MAX_PENDING) {
      let far = 0;
      for (let i = 1; i < pending.length; i++) if (pending[i].d > pending[far].d) far = i;
      if (pending[far].d <= d) { stats.dropped++; return true; }
      pending.splice(far, 1);
      stats.dropped++;
    }
    pending.push({ at: ctx.currentTime + delay, play, d });
    stats.deferred = (stats.deferred ?? 0) + 1;
    return true;
  }

  /** The listener, the source's distance, pan and the frame's arithmetic. */
  function place(x, y, z) {
    const listener = page.listener?.();
    const ctx = listener?.context;
    const e = listener?.matrixWorld?.elements;
    if (!ctx || !e) return null;
    // A context not running (before the first gesture, or the tab
    // suspended) would queue every shot to start at once when it wakes: drop.
    // An offline render (`page.offline`, the measurements) runs on its own.
    if (ctx.state !== 'running' && !page.offline) { stats.suspended++; return null; }
    const master = page.master?.() ?? 1;
    if (!(master > 0)) return null;
    const ear = [e[12], e[13], e[14]];
    let dx = x - ear[0], dy = y - ear[1], dz = z - ear[2];
    let d = Math.hypot(dx, dy, dz) || 0.01;
    const right = (dx * e[0] + dy * e[1] + dz * e[2]) / d;
    const ahead = -(dx * e[8] + dy * e[9] + dz * e[10]) / d;
    // The panel's simulated distance: the same direction, that far.
    if (C.tune.simDistance > 0) d = C.tune.simDistance;
    return { ctx, ear, d, right, ahead, master, listener };
  }

  /** The band pair, the attack and the sends for a source `d` m off, of
   *  `spectral` m in timbre. */
  function shape(d, spectral, table) {
    const band = tableAt(table, spectral);
    const tr = tableAt(TRANSIENT, spectral);
    const a = TRANSIENT[tr.i], b = TRANSIENT[tr.i + 1];
    const k = C.tune.transient;
    const attack = lerp(a.attack, b.attack, tr.f) * k;
    const floor = clamp(1 - (1 - lerp(a.floor, b.floor, tr.f)) * k, 0.02, 1);
    return { band, attack, floor };
  }

  /** Connect a panned source into its two distance chains (which carry its
   *  reflections on), and an occluded one's reflections round the wall. */
  function sends(ctx, from, chains, band, gain, occluded, nodes) {
    const A = chains[band.i], B = chains[band.i + 1];
    const gA = ctx.createGain(), gB = ctx.createGain();
    gA.gain.value = gain * (1 - occluded) * (1 - band.f);
    gB.gain.value = gain * (1 - occluded) * band.f;
    from.connect(gA); gA.connect(A.input);
    from.connect(gB); gB.connect(B.input);
    nodes.push(gA, gB);
    if (occluded > 0.05) {
      const gO = ctx.createGain();
      gO.gain.value = gain * occluded * 0.75;
      from.connect(gO); gO.connect(net.occWet.input);
      nodes.push(gO);
    }
  }

  /** The A/B's raw level: the direct's power through its chains plus the wet. */
  function rawLevel(chains, band, direct, wet) {
    const pA = bandPower(chains[band.i]), pB = bandPower(chains[band.i + 1]);
    const p = direct * direct * ((1 - band.f) ** 2 * pA + band.f ** 2 * pB + 2 * band.f * (1 - band.f) * Math.sqrt(pA * pB));
    return Math.sqrt(p + wet * wet * 0.5);
  }

  /** One gunshot (or a cannon's report through `blast`): `sample` a decoded
   *  buffer, `spec` the kind's row, `opts.handover` the pair, `opts.key` the
   *  occlusion cache key. */
  function gunVoice(buffer, loop, x, y, z, spec, opts) {
    const t0 = performance.now();
    const p = place(x, y, z);
    if (!p) return false;
    const { ctx, d, right, ahead } = p;
    const weight = combatWeightAt(d, opts.handover);
    if (weight < 0.01 || d > spec.reach) { stats.inaudible++; return false; }
    if (opts.at == null && defer(ctx, d, at => gunVoice(buffer, loop, x, y, z, spec, { ...opts, at }))) return true;
    network(ctx);
    const now = performance.now() / 1000;
    const o = C.tune.simDistance > 0 ? 0 : occlusionAt(opts.key, x, y, z, p.ear, now) * C.occlusion.strength * C.tune.occlusion;
    const spectral = d * (ahead < -0.2 ? C.behind : 1) * (1 + o * (C.occlusion.spectral - 1)) / Math.max(0.2, C.tune.cutoff);
    const fade = clamp((spec.reach - d) / (spec.reach * 0.12), 0, 1);
    const law = C.spreading.gun;
    const direct = trimOf(buffer) * spec.level * C.level * directGain(d, law, C.tune.attenuation) * weight * fade * p.master;
    const wet = direct * reflectedShare(d) * C.tune.wet;
    const directOut = direct * (1 - o);
    const level = directOut + wet;
    if (!makeRoom(level, false)) return false;
    const s = shape(d, spectral, GUN_BANDS);
    const nodes = [], sources = [];
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = 0.97 + Math.random() * 0.06;
    const env = ctx.createGain();
    const pan = ctx.createStereoPanner();
    const width = lerp(C.width.near, C.width.far, clamp(d / C.width.at, 0, 1));
    pan.pan.value = clamp(right * width, -1, 1);
    src.connect(env); env.connect(pan);
    nodes.push(src, env, pan);
    sources.push(src);
    if (C.tune.raw) {
      // The A/B: the same sample at the processed version's level, dry.
      const g = ctx.createGain();
      g.gain.value = rawLevel(net.gunBands, s.band, directOut, wet);
      pan.connect(g); g.connect(net.raw);
      nodes.push(g);
    } else {
      sends(ctx, pan, net.gunBands, s.band, direct, o, nodes);
    }
    const delay = opts.at != null ? Math.max(0, opts.at - ctx.currentTime) : (C.tune.delay > 0 ? Math.min(C.maxDelay, d / C.speed * C.tune.delay) : 0);
    const at = ctx.currentTime + delay + 0.005;
    const length = buffer.duration / src.playbackRate.value;
    // The attack, then (a fire loop's cycle) a short fade at its cut end.
    if (s.attack > 0 && !C.tune.raw) {
      env.gain.setValueAtTime(s.floor, at);
      env.gain.linearRampToValueAtTime(1, at + s.attack);
    } else env.gain.setValueAtTime(1, at);
    if (loop) {
      env.gain.setValueAtTime(1, at + Math.max(s.attack, length - 0.008));
      env.gain.linearRampToValueAtTime(0, at + length);
    }
    const v = { nodes, sources, envs: [env], level, blast: false, end: at + length + 4 };
    voices.push(v);
    src.onended = () => cleanup(v);
    try { src.start(at); } catch { cleanup(v); return false; }
    stats.started++;
    stats.jsMs += performance.now() - t0;
    stats.last = { kind: opts.kind, d: Math.round(d), band: `${GUN_BANDS[s.band.i].at}-${GUN_BANDS[s.band.i + 1].at} m ${Math.round(s.band.f * 100)}%`,
                   occluded: +o.toFixed(2), direct: +directOut.toFixed(4), wet: +wet.toFixed(4), attackMs: +(s.attack * 1000).toFixed(1),
                   delay: +delay.toFixed(2), env: envName, raw: !!C.tune.raw };
    return true;
  }

  /** One explosion: the near sample split in two bands (the highs' attack
   *  softened), through the blast chains, with its rumble. */
  function blastVoice(buffer, x, y, z, spec, opts) {
    const t0 = performance.now();
    const p = place(x, y, z);
    if (!p) return false;
    const { ctx, d, right, ahead } = p;
    const weight = combatWeightAt(d, opts.handover);
    if (weight < 0.01 || d > spec.reach) { stats.inaudible++; return false; }
    if (opts.at == null && defer(ctx, d, at => blastVoice(buffer, x, y, z, spec, { ...opts, at }))) return true;
    network(ctx);
    const now = performance.now() / 1000;
    const o = C.tune.simDistance > 0 ? 0 : occlusionAt(opts.key, x, y, z, p.ear, now) * C.occlusion.strength * C.tune.occlusion;
    const spectral = d * (ahead < -0.2 ? C.behind : 1) * (1 + o * (C.occlusion.spectral - 1)) / Math.max(0.2, C.tune.cutoff);
    const size = opts.size ?? 1;
    const fade = clamp((spec.reach - d) / (spec.reach * 0.12), 0, 1);
    const direct = trimOf(buffer) * spec.level * C.level * size * directGain(d, C.spreading.blast, C.tune.attenuation) * weight * fade * p.master;
    const wet = direct * reflectedShare(d, C.spreading.blast) * 1.3 * C.tune.wet;
    const directOut = direct * (1 - 0.8 * o);
    const R = EXPLOSION.rumble;
    const rumbleShare = Math.min(R.max, R.share * Math.pow(Math.max(1, d) / 50, Math.min(R.grow, C.spreading.blast.far * 0.9)));
    const rumble = directOut * rumbleShare * R.level * C.tune.rumble * (opts.rumble ?? 1);
    const level = directOut + wet + rumble;
    if (!makeRoom(level, true)) return false;
    const s = shape(d, spectral, BLAST_BANDS);
    const nodes = [], sources = [];
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = 0.98 + Math.random() * 0.04;
    // The split: lows straight, highs through their own softened attack.
    const lo = filter(ctx, 'lowpass', EXPLOSION.split, 0, 0.6);
    const hi = filter(ctx, 'highpass', EXPLOSION.split, 0, 0.6);
    const hiEnv = ctx.createGain();
    const sum = ctx.createGain();
    const pan = ctx.createStereoPanner();
    const width = lerp(C.width.near, C.width.far, clamp(d / C.width.at, 0, 1));
    pan.pan.value = clamp(right * width, -1, 1);
    src.connect(lo); lo.connect(sum);
    src.connect(hi); hi.connect(hiEnv); hiEnv.connect(sum);
    sum.connect(pan);
    nodes.push(src, lo, hi, hiEnv, sum, pan);
    sources.push(src);
    const delay = opts.at != null ? Math.max(0, opts.at - ctx.currentTime) : (C.tune.delay > 0 ? Math.min(C.maxDelay, d / C.speed * C.tune.delay) : 0);
    const at = ctx.currentTime + delay + 0.005;
    const length = buffer.duration / src.playbackRate.value;
    const envs = [hiEnv];
    if (C.tune.raw) {
      hiEnv.gain.value = 1;
      const g = ctx.createGain();
      g.gain.value = rawLevel(net.blastBands, s.band, directOut, wet + rumble);
      pan.connect(g); g.connect(net.raw);
      nodes.push(g);
    } else {
      hiEnv.gain.setValueAtTime(s.floor, at);
      hiEnv.gain.linearRampToValueAtTime(1, at + Math.max(0.002, s.attack * 2.5));
      sends(ctx, pan, net.blastBands, s.band, direct, 0.8 * o, nodes);
      // The rumble: slow, low, longer the farther and the bigger.
      if (rumble > 1e-5) {
        const rs = ctx.createBufferSource();
        rs.buffer = net.rumbleBuffer;
        const rEnv = ctx.createGain();
        const rPan = ctx.createStereoPanner();
        rPan.pan.value = clamp(right * width * 0.6, -1, 1);
        rs.connect(rEnv); rEnv.connect(rPan); rPan.connect(net.rumbleIn);
        const rLate = ctx.createGain();
        rLate.gain.value = 0.25;
        rPan.connect(rLate); rLate.connect(net.lateIn);
        const fr = clamp(d / R.at, 0, 1);
        const attack = lerp(R.attack[0], R.attack[1], fr);
        const decay = lerp(R.decay[0], R.decay[1], fr) * Math.sqrt(size);
        rEnv.gain.setValueAtTime(0, at);
        rEnv.gain.linearRampToValueAtTime(rumble, at + attack);
        rEnv.gain.setTargetAtTime(0, at + attack, decay / 3);
        const offset = Math.random() * (net.rumbleBuffer.duration - 5);
        try { rs.start(at, offset, Math.min(5, attack + decay * 1.6)); } catch {}
        nodes.push(rs, rEnv, rPan, rLate);
        sources.push(rs);
        envs.push(rEnv);
      }
    }
    const v = { nodes, sources, envs, level, blast: true, end: at + Math.max(length, 5) };
    voices.push(v);
    let ended = 0;
    for (const s2 of sources) s2.onended = () => { if (++ended >= sources.length) cleanup(v); };
    try { src.start(at); } catch { cleanup(v); return false; }
    stats.started++;
    stats.jsMs += performance.now() - t0;
    stats.last = { kind: opts.kind, d: Math.round(d), band: `${BLAST_BANDS[s.band.i].at}-${BLAST_BANDS[s.band.i + 1].at} m ${Math.round(s.band.f * 100)}%`,
                   occluded: +o.toFixed(2), direct: +directOut.toFixed(4), wet: +wet.toFixed(4), rumble: +rumble.toFixed(4),
                   delay: +delay.toFixed(2), env: envName, raw: !!C.tune.raw };
    return true;
  }

  // ---- samples ----------------------------------------------------------

  function shared(name) {
    const rel = `../_shared/sounds/${name}.mp3`;
    if (!samples.has(rel)) samples.set(rel, Promise.resolve(page.buffer?.(rel)).catch(() => null));
    return samples.get(rel);
  }

  function prime() {
    if (off()) return;
    // Build the long stereo buffers before the first scheduled voice.
    // Suspended contexts can prepare this graph without playing sound.
    const ctx = page.listener?.()?.context;
    if (ctx) network(ctx);
    for (const n of Object.values(EXPLOSION.samples)) shared(n);
    shared('brownmlp');
  }

  const off = () => !C.on;

  function gapOk(owner, gap = C.minGap) {
    if (!owner || typeof owner !== 'object') return true;
    const now = performance.now() / 1000;
    if (now - (lastBy.get(owner) ?? -1) < gap) { stats.gap++; return false; }
    lastBy.set(owner, now);
    return true;
  }

  const api = {
    /** One round of `name`, a gun of `kind`, at the shooter (`owner` stands for him). */
    shot(name, kind, x, y, z, owner = null) {
      if (off() || !C.kinds[kind] || !name) return;
      if (!gapOk(owner)) return;
      stats.shots++;
      const ready = page.weaponSample?.(name);
      if (!ready) return;
      Promise.resolve(ready).then(s => {
        if (s?.buffer) gunVoice(s.buffer, !!s.loop, x, y, z, C.kinds[kind], { handover: C.handover.gun, key: owner ?? `${Math.round(x / C.occlusion.cell)},${Math.round(z / C.occlusion.cell)}`, kind });
      }).catch(() => {});
    },
    /** A hull's or an emplacement's gun. */
    gun(isCannon, x, y, z, owner = null) {
      if (off()) return;
      if (!isCannon && !gapOk(owner)) return;
      stats.shots++;
      const key = owner ?? `${Math.round(x / C.occlusion.cell)},${Math.round(z / C.occlusion.cell)}`;
      if (isCannon) {
        shared(EXPLOSION.samples.cannon).then(b => b && blastVoice(b, x, y, z, C.kinds.cannon, { handover: C.handover.vehicle, key, kind: 'cannon', size: 0.8, rumble: 0.6 }));
      } else {
        shared('brownmlp').then(b => b && gunVoice(b, true, x, y, z, C.kinds.mg, { handover: C.handover.vehicle, key, kind: 'mg' }));
      }
    },
    /** A blast of `radius` m. */
    blast(x, y, z, radius = 15) {
      if (off()) return;
      stats.blasts++;
      const which = radius <= 10 ? 'small' : radius <= 22 ? 'vehicle' : 'large';
      const size = radius <= 10 ? 0.7 : radius <= 22 ? 1 : 1.25;
      shared(EXPLOSION.samples[which]).then(b => b && blastVoice(b, x, y, z, radius <= 10 ? C.kinds.grenade : C.kinds.blast,
        { handover: C.handover.blast, key: `${Math.round(x / C.occlusion.cell)},${Math.round(z / C.occlusion.cell)}`, kind: which, size }));
    },
    /** A supersonic round's crack at the man it passes (distant-fire.js's, kept). */
    crack(origin, dir, dist, kind, speed, k = 0) {
      const K = CRACK;
      if (off() || !K.kinds[kind] || !origin || !dir) return false;
      const c = C.speed;
      if (!(speed > c * K.minMach)) return false;
      const listener = page.listener?.();
      const ctx = listener?.context;
      const e = listener?.matrixWorld?.elements;
      if (!ctx || !e || ctx.state !== 'running') return false;
      const master = page.master?.() ?? 1;
      if (!(master > 0)) return false;
      const vx = e[12] - origin[0], vy = e[13] - origin[1], vz = e[14] - origin[2];
      const s = vx * dir[0] + vy * dir[1] + vz * dir[2];
      if (s < K.fromMuzzle) return false;
      const b = Math.hypot(vx - dir[0] * s, vy - dir[1] * s, vz - dir[2] * s);
      if (b >= K.reach) return false;
      const speedAt = d => speed * Math.exp(-k * d);
      const passing = speedAt(s);
      if (!(passing > c * K.minMach)) return false;
      const sinM = c / passing, cosM = Math.sqrt(1 - sinM * sinM), tanM = sinM / cosM;
      const shed = s - b * tanM;
      if (shed < 0 || (Number.isFinite(dist) && dist > 0 && shed > dist)) return false;
      if (!(speedAt(shed) > c * K.minMach)) return false;
      if (cracking >= K.maxVoices) return false;
      const flight = k > 0 ? (Math.exp(k * shed) - 1) / (k * speed) : shed / speed;
      const arrive = flight + b / (cosM * c);
      network(ctx);
      const miss = Math.max(1.5, b);
      const want = K.length * Math.pow(miss / 3, 0.25);
      const best = Math.min(...net.cracks.map(x => Math.abs(x.length - want)));
      const made = pick(net.cracks.filter(x => Math.abs(x.length - want) <= best + 1e-9));
      const src = ctx.createBufferSource();
      src.buffer = made.buffer;
      src.playbackRate.value = 0.94 + Math.random() * 0.12;
      const amp = ctx.createGain();
      amp.gain.value = K.level * K.kinds[kind] * Math.min(1, Math.pow(3 / miss, 0.75)) * master;
      const pan = ctx.createStereoPanner();
      const ex = origin[0] + dir[0] * shed - e[12], ey = origin[1] + dir[1] * shed - e[13], ez = origin[2] + dir[2] * shed - e[14];
      const r = Math.hypot(ex, ey, ez) || 1;
      pan.pan.value = clamp(((ex * e[0] + ey * e[1] + ez * e[2]) / r) * 0.9, -1, 1);
      src.connect(amp); amp.connect(pan); pan.connect(net.crackIn);
      const echo = ctx.createGain();
      echo.gain.value = 0.05;
      pan.connect(echo); echo.connect(net.echoIn);
      cracking++;
      src.onended = () => { cracking--; for (const n of [src, amp, pan, echo]) { try { n.disconnect(); } catch {} } };
      try { src.start(ctx.currentTime + arrive); } catch { cracking--; return false; }
      stats.cracks++;
      return { arrive, b, shed };
    },
    /** A frame: the environment, the deafened muffle, the ray budget. */
    update(dt = 0) {
      castsThisFrame = 0;
      const ctx = page.listener?.()?.context;
      if (pending.length && ctx) {
        // A context that stopped (a hidden tab) leaves rounds that are long
        // past their moment: dropped, not played all at once on resume.
        const now = ctx.currentTime;
        for (let i = pending.length - 1; i >= 0; i--) {
          const r = pending[i];
          if (r.at - now > ARRIVE_AHEAD) continue;
          pending.splice(i, 1);
          if (now - r.at > 0.25 || ctx.state !== 'running') { stats.dropped++; continue; }
          r.play(r.at);
        }
      }
      if (!net) return;
      const t = net.ctx.currentTime;
      const muffle = page.farNodes?.()?.muffle;
      if (muffle) net.deaf.frequency.setTargetAtTime(muffle.frequency.value, t, 0.03);
      if (t - envAt > 0.5) { envAt = t; applyEnvironment(false); bandSends(false); }
      // A voice that never ended (a source the browser lost): gone after its end.
      for (const v of voices.slice()) if (t > v.end + 2) cleanup(v);
    },
    /** The game patch's weight at a point, by kind ('gun', 'blast', 'vehicle'). */
    patchWeight(position, kind = 'gun') {
      if (off() || C.tune.raw === 'patch') return 1;
      const listener = page.listener?.();
      const e = listener?.matrixWorld?.elements;
      if (!e || !position) return 1;
      const x = position.x ?? position[0], y = position.y ?? position[1], z = position.z ?? position[2];
      const d = C.tune.simDistance > 0 ? C.tune.simDistance : Math.hypot(x - e[12], y - e[13], z - e[14]);
      return patchWeightAt(d, C.handover[kind] ?? C.handover.gun);
    },
    /** The panel's test: a `kind` at `d` m ahead of the ear (`d` 0: the
     *  simulated distance, else 300). A burst for an automatic weapon. */
    test(kind = 'mg', d = 0, { weapon = null, rounds = null, rpm = null } = {}) {
      const listener = page.listener?.();
      const e = listener?.matrixWorld?.elements;
      if (!e) return false;
      const dist = d || C.tune.simDistance || 300;
      const fx = -e[8], fz = -e[10], n = Math.hypot(fx, fz) || 1;
      const x = e[12] + fx / n * dist, y = e[13], z = e[14] + fz / n * dist;
      if (kind === 'blast' || kind === 'grenade' || kind === 'cannon') {
        if (kind === 'cannon') api.gun(true, x, y, z);
        else api.blast(x, y, z, kind === 'grenade' ? 8 : 25);
        return true;
      }
      const name = weapon ?? { mg: 'BrenLMG', smg: 'Mp40', rifle: 'K98', pistol: 'Colt' }[kind] ?? 'BrenLMG';
      const count = rounds ?? (kind === 'mg' || kind === 'smg' ? 12 : 1);
      const gap = 60 / (rpm ?? (kind === 'mg' ? 550 : kind === 'smg' ? 600 : 60));
      const who = {};
      for (let i = 0; i < count; i++) setTimeout(() => api.shot(name, kind, x, y, z, who), i * gap * 1000);
      return true;
    },
    prime,
    get voices() { return voices.length; },
    get environment() { return envBlend; },
    get stats() {
      const ctx = net?.ctx;
      return {
        ...stats, voices: voices.length, pending: pending.length, blastVoices: voices.filter(v => v.blast).length, env: net ? envName : presetName(),
        context: ctx?.state ?? null, sampleRate: ctx?.sampleRate ?? null,
        latencyMs: ctx ? Math.round(((ctx.baseLatency ?? 0) + (ctx.outputLatency ?? 0)) * 1000) : null,
        jsMsPerVoice: stats.started ? +(stats.jsMs / stats.started).toFixed(3) : 0,
      };
    },
    /** For the panel: re-apply the environment now (a changed preset or decay). */
    refresh() { if (net) { applyEnvironment(true); bandSends(true); } },
  };
  return api;
}

/** A supersonic round's crack (moved from distant-fire.js unchanged). */
export const CRACK = {
  reach: 60, minMach: 1.06, fromMuzzle: 8, level: 0.38, maxVoices: 14, length: 0.0024,
  kinds: { mg: 1, rifle: 1, smg: 0.6, pistol: 0.5 },
};
