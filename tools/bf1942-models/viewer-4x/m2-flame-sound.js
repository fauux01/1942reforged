// Local mod (features/m2-flamethrower): the M2's sound, the local player's
// alone and not placed in the world (as scope-breath-audio.js): the gas hiss
// while it lights, then the stream catching, its roar looped, and its dying
// away. Clips cut by `cut_m2_sounds.py` from two CC0 recordings.
//
// Driven by the gun's own state each frame (`tick(group)`, the held M2's
// group or null), never by events alone, so whatever ends the pull (the
// trigger, a holster, death, a seat, an empty tank) ends the sound.

export const M2_SOUND = {
  dir: '../_shared/sounds/m2/',
  hiss: 0.55, flame: 0.8,
  /** s the start, loop and end overlap (`cut_m2_sounds.py` XFADE). */
  xfade: 0.15,
  /** s of the loop's own wrap padded on each side of it (LOOP_PAD). */
  pad: 0.1,
};
const FILES = ['gas-hiss.mp3', 'flame-start.mp3', 'flame-loop.mp3', 'flame-end.mp3'];

/** `page`: `listener()` (a THREE.AudioListener or null), `buffer(rel)` ->
 *  Promise<AudioBuffer|null>, `master()` (0..1). */
export function createM2Sound(page) {
  const buffers = new Map();
  const ready = new Map();
  const load = name => {
    if (!buffers.has(name)) {
      buffers.set(name, Promise.resolve(page.buffer(M2_SOUND.dir + name)).catch(() => null)
        .then(b => { ready.set(name, b); return b; }));
    }
    return buffers.get(name);
  };
  let was = null;          // 'hiss' | 'flame' | null
  let voices = [];         // { source, gain } playing for `was`
  let primed = false;

  function ctxOf() {
    const listener = page.listener?.();
    const ctx = listener?.context;
    return ctx && ctx.state === 'running' && page.master() > 0 ? { listener, ctx } : null;
  }

  function play(a, name, level, at, { loop = false, fadeIn = 0 } = {}) {
    const buffer = ready.get(name);
    if (!buffer) return null;
    const source = a.ctx.createBufferSource();
    source.buffer = buffer;
    if (loop) {
      source.loop = true;
      source.loopStart = M2_SOUND.pad;
      source.loopEnd = buffer.duration - M2_SOUND.pad;
    }
    const gain = a.ctx.createGain();
    const v = level * page.master();
    gain.gain.setValueAtTime(fadeIn > 0 ? 0 : v, at);
    if (fadeIn > 0) gain.gain.linearRampToValueAtTime(v, at + fadeIn);
    source.connect(gain);
    gain.connect(a.listener.getInput());
    source.onended = () => { try { gain.disconnect(); } catch {} };
    try { source.start(at, loop ? M2_SOUND.pad : 0); } catch {}
    return { source, gain };
  }

  function fadeOut(a, list, over) {
    const t = a.ctx.currentTime;
    for (const { source, gain } of list) {
      try {
        gain.gain.cancelScheduledValues(t);
        gain.gain.setValueAtTime(gain.gain.value, t);
        gain.gain.linearRampToValueAtTime(0, t + over);
        source.stop(t + over + 0.02);
      } catch {}
    }
  }

  /** Each frame: the M2 the local player holds (its gun group), or null. */
  function tick(group) {
    if (group && !primed) { primed = true; for (const f of FILES) load(f); }
    const want = group?.flame === 'ignite' ? 'hiss' : group?.flame === 'lit' ? 'flame' : null;
    if (want === was) return;
    const a = ctxOf();
    const x = M2_SOUND.xfade;
    if (a) {
      fadeOut(a, voices, want === 'flame' ? 0.1 : x);
      voices = [];
      const t = a.ctx.currentTime;
      if (want === 'hiss') {
        const v = play(a, 'gas-hiss.mp3', M2_SOUND.hiss, t);
        if (v) voices.push(v);
      } else if (want === 'flame') {
        const start = play(a, 'flame-start.mp3', M2_SOUND.flame, t);
        if (start) voices.push(start);
        const after = start ? start.source.buffer.duration - x : 0;
        const loop = play(a, 'flame-loop.mp3', M2_SOUND.flame, t + after, { loop: true, fadeIn: start ? x : 0.03 });
        if (loop) voices.push(loop);
      } else if (was === 'flame') {
        play(a, 'flame-end.mp3', M2_SOUND.flame, t);
      }
    } else {
      voices = [];
    }
    was = want;
  }

  return { tick };
}
