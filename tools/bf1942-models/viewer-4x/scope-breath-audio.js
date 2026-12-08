// Local mod (the owner, 2026-11-23; features/sniper-scope-feel): the sounds of
// a sniper's held breath (scope-breath.js), the owner's own recordings in
// `maps/_shared/sounds/sniper/`:
//
//   hold-breath.mp3       once, as he starts to hold it (Shift, scoped)
//   heart-beat-loop.mp3   looped while he holds it, faded in and out
//   breathe-out.mp3       once, as he lets it go or runs out of air
//
// Non-positional, through the page's listener (the limiter and the mix), at
// the master volume, as the low-tickets heartbeat is (comms.js).

export const BREATH_SOUND = {
  dir: '../_shared/sounds/sniper/',
  hold: 0.8, heart: 0.9, out: 0.85,
  /** The heartbeat's fade in and out (s, time constants). */
  fadeIn: 0.25, fadeOut: 0.3,
};

/** `page`: `listener()` (a THREE.AudioListener or null), `buffer(rel)` ->
 *  Promise<AudioBuffer|null>, `master()` (0..1). */
export function createBreathSounds(page) {
  const buffers = new Map();
  const load = name => {
    if (!buffers.has(name)) {
      buffers.set(name, Promise.resolve(page.buffer(BREATH_SOUND.dir + name)).catch(() => null));
    }
    return buffers.get(name);
  };
  let holding = false;
  let heart = null;       // { source, gain }
  let heartWanted = false;

  function ctxOf() {
    const listener = page.listener?.();
    const ctx = listener?.context;
    return ctx && ctx.state === 'running' ? { listener, ctx } : null;
  }

  async function once(name, level) {
    const buffer = await load(name);
    const a = ctxOf();
    if (!buffer || !a || !(page.master() > 0)) return;
    const source = a.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = a.ctx.createGain();
    gain.gain.value = level * page.master();
    source.connect(gain);
    gain.connect(a.listener.getInput());
    source.onended = () => { try { gain.disconnect(); } catch {} };
    try { source.start(); } catch {}
  }

  async function startHeart() {
    heartWanted = true;
    if (heart) {
      heart.gain.gain.setTargetAtTime(BREATH_SOUND.heart * page.master(), heart.gain.context.currentTime, BREATH_SOUND.fadeIn);
      return;
    }
    const buffer = await load('heart-beat-loop.mp3');
    const a = ctxOf();
    if (!buffer || !a || !heartWanted || heart) return;
    const source = a.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = a.ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(BREATH_SOUND.heart * page.master(), a.ctx.currentTime, BREATH_SOUND.fadeIn);
    source.connect(gain);
    gain.connect(a.listener.getInput());
    try { source.start(); } catch { return; }
    heart = { source, gain };
  }

  function stopHeart() {
    heartWanted = false;
    if (!heart) return;
    const { source, gain } = heart;
    heart = null;
    const ctx = gain.context;
    gain.gain.setTargetAtTime(0, ctx.currentTime, BREATH_SOUND.fadeOut);
    try { source.stop(ctx.currentTime + BREATH_SOUND.fadeOut * 4); } catch {}
    source.onended = () => { try { gain.disconnect(); } catch {} };
  }

  return {
    /** Every tick, with scope-breath.js `state` (`holding`, `gasping`). */
    update(state) {
      const now = !!state?.holding;
      if (now === holding) return;
      holding = now;
      if (now) {
        once('hold-breath.mp3', BREATH_SOUND.hold);
        startHeart();
      } else {
        stopHeart();
        once('breathe-out.mp3', BREATH_SOUND.out);
      }
    },
    /** Load the three now, so the first hold is not silent. */
    prime() { for (const n of ['hold-breath.mp3', 'heart-beat-loop.mp3', 'breathe-out.mp3']) load(n); },
    get state() { return { holding, heart: !!heart }; },
  };
}
