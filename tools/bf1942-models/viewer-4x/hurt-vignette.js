// Local mod (INVENTION): a red vignette when the local soldier is hurt (the
// owner, 2026-11-16: "a red vignette when you get hurt, it can flash, and when
// you are 10% health it can pulsate until you get healed").
//
// Retail has its own hit feedback and it stays: the 0.2 s red wash over the
// whole screen and the arc toward the damage (soldier-hud.js
// `triggerHitIndicator`, ledger HFD-1..HFD-6). This is the screen's edges, on
// top of that:
//   - a flash on every drop in his health, however it came (a round, a blast,
//     a fall, the wire, a server's hit), as strong as the hit's share of his
//     health, fading over about half a second;
//   - at `low` (10 %) health or under, a slow pulse like a heartbeat, until he
//     is healed above it or dies.
// Nothing while he is dead (the kill cam) or not in play. `?hurtfx=0` off.

const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();

export const HURT = {
  on: params.get('hurtfx') !== '0',
  /** The flash: its least and most strength (0..1), how much a hit's share of
   *  his health adds, and how fast it fades (1/s). */
  flash: { min: 0.35, max: 0.9, gain: 2.2, fade: 2.6 },
  /** Health share at or under which it pulses. */
  low: 0.1,
  /** The pulse: beats a second, its floor and its peak. */
  pulse: { rate: 1.15, floor: 0.38, peak: 0.78 },
  /** The red, and how far in from the edges it reaches (share of the half
   *  diagonal where it starts). */
  colour: '150, 12, 10',
  inner: 0.42,
};

/**
 * `page`: `armor()` (the local soldier's Armor or null), `dead()`, `active()`
 * (on foot or seated, in play), `hudCanvas` (the layer goes just under it).
 * `frame()` once a frame.
 */
export function createHurtVignette(page) {
  if (typeof document === 'undefined' || !HURT.on) return { frame() {}, flash() {}, get state() { return null; } };
  const el = document.createElement('div');
  el.id = 'hurt-vignette';
  el.setAttribute('aria-hidden', 'true');
  const c = HURT.colour;
  el.style.cssText = 'position:fixed;inset:0;z-index:1;pointer-events:none;opacity:0;'
    + `background:radial-gradient(ellipse at center, rgba(${c},0) ${Math.round(HURT.inner * 100)}%, `
    + `rgba(${c},0.35) ${Math.round((HURT.inner + 0.25) * 100)}%, rgba(${c},0.92) 100%);`;
  el.hidden = true;
  const hud = page.hudCanvas;
  if (hud?.parentNode) hud.parentNode.insertBefore(el, hud); else document.body.append(el);

  let flash = 0, lastHp = null, lastAt = performance.now(), beat = 0, drawn = -1;

  const api = {
    /** A hit, as a share of his health (0..1). */
    flash(share) {
      const f = HURT.flash;
      flash = Math.min(f.max, Math.max(flash, f.min + Math.max(0, share) * f.gain));
    },
    frame() {
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0, (now - lastAt) / 1000));
      lastAt = now;
      const armor = page.armor?.();
      const alive = !!armor && !page.dead?.() && page.active?.() !== false;
      if (!alive) { flash = 0; lastHp = null; beat = 0; show(0); return; }
      const max = armor.maxHitPoints || 100;
      const hp = Math.max(0, armor.hitPoints);
      if (lastHp != null && hp < lastHp - 1e-3) api.flash((lastHp - hp) / max);
      lastHp = hp;
      flash = Math.max(0, flash - HURT.flash.fade * dt * Math.max(0.35, flash));
      let pulse = 0;
      if (hp / max <= HURT.low && hp > 0) {
        beat += dt * HURT.pulse.rate;
        // A heartbeat: a quick rise and a slower fall, twice close together.
        const ph = beat % 1;
        const thump = Math.max(Math.exp(-((ph - 0.08) ** 2) / 0.004), 0.7 * Math.exp(-((ph - 0.3) ** 2) / 0.006));
        pulse = HURT.pulse.floor + (HURT.pulse.peak - HURT.pulse.floor) * thump;
      } else beat = 0;
      show(Math.max(flash, pulse));
    },
    get state() { return { flash: +flash.toFixed(3), lastHp, opacity: drawn }; },
  };

  function show(a) {
    if (Math.abs(a - drawn) < 0.004) return;
    drawn = a;
    el.style.opacity = a.toFixed(3);
    el.hidden = !(a > 0.004);
  }
  return api;
}
