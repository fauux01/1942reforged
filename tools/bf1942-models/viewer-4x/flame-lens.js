// Local mod (features/m2-flamethrower): the M2's fire on the camera's lens.
//
// INVENTION. While the player's own M2 burns, the glass takes its light: a
// warm bloom and a thin horizontal streak (an anamorphic flare) where the
// stream's hot heart is on screen, and a warm wash creeping in from the
// edges. Only his own stream drives it: a screen layer ignores depth, so
// another man's fire behind a wall would glow through it.
//
// A DOM layer like lens-grime.js: three elements, `mix-blend-mode: screen`,
// moved and faded with compositor-only transforms and opacity; idle it is
// `display: none` and `tick` returns at once. `?m2lens=0` turns it off.

import * as THREE from './vendor/three.module.js';

export const FLAME_LENS = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('m2lens') !== '0',
  /** Seconds to rise to full, and to fall back, after the last round. */
  rise: 0.08, fall: 0.45,
  /** Peak opacity of the bloom, the streak and the edge wash. */
  glow: 0.55, streak: 0.7, edge: 0.32,
};

/** How bright the lens is after `dt`, from `k`, toward `want` (0..1). */
export function lensStep(k, want, dt) {
  const tau = want > k ? FLAME_LENS.rise : FLAME_LENS.fall;
  return k + (want - k) * (1 - Math.exp(-dt / tau));
}

export function createFlameLens(parent) {
  if (!FLAME_LENS.on || !parent || typeof document === 'undefined') return { hot() {}, tick() {} };
  const layer = document.createElement('div');
  layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;display:none;mix-blend-mode:screen;z-index:3';
  const glow = document.createElement('div');
  glow.style.cssText = 'position:absolute;left:0;top:0;width:70vmin;height:70vmin;margin:-35vmin 0 0 -35vmin;border-radius:50%;'
    + 'background:radial-gradient(circle,rgba(255,214,150,0.9) 0%,rgba(255,140,50,0.45) 22%,rgba(200,70,20,0.12) 50%,rgba(0,0,0,0) 70%);will-change:transform,opacity';
  const streak = document.createElement('div');
  streak.style.cssText = 'position:absolute;left:0;top:0;width:180vw;height:2.4vmin;margin:-1.2vmin 0 0 -90vw;'
    + 'background:radial-gradient(ellipse 50% 50% at 50% 50%,rgba(255,230,190,0.95) 0%,rgba(255,150,70,0.5) 18%,rgba(255,110,40,0.12) 50%,rgba(0,0,0,0) 72%);'
    + 'filter:blur(1px);will-change:transform,opacity';
  const edge = document.createElement('div');
  edge.style.cssText = 'position:absolute;inset:0;background:radial-gradient(ellipse 75% 70% at 50% 60%,rgba(0,0,0,0) 45%,rgba(255,120,40,0.55) 100%);will-change:opacity';
  layer.append(edge, glow, streak);
  parent.appendChild(layer);
  const _p = new THREE.Vector3();
  let k = 0, at = null, last = -1, clock = 0, shown = false;

  return {
    /** The player's own stream's hot point this frame (a THREE.Vector3). */
    hot(point) { at = (at ?? new THREE.Vector3()).copy(point); last = clock; },
    tick(dt, camera) {
      clock += dt;
      const firing = last >= 0 && clock - last < 0.12;
      if (!firing && k < 0.01) {
        if (shown) { layer.style.display = 'none'; shown = false; }
        k = 0;
        return;
      }
      k = lensStep(k, firing ? 1 : 0, dt);
      if (!shown) { layer.style.display = 'block'; shown = true; }
      const flicker = 0.88 + Math.random() * 0.24;
      edge.style.opacity = (FLAME_LENS.edge * k * flicker).toFixed(3);
      let onScreen = false;
      if (at && camera) {
        _p.copy(at).project(camera);
        onScreen = _p.z < 1 && Math.abs(_p.x) < 1.3 && Math.abs(_p.y) < 1.3;
        if (onScreen) {
          const w = parent.clientWidth || innerWidth, h = parent.clientHeight || innerHeight;
          const x = (_p.x * 0.5 + 0.5) * w, y = (-_p.y * 0.5 + 0.5) * h;
          const s = 0.85 + 0.3 * Math.random();
          glow.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${s.toFixed(3)})`;
          streak.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scaleY(${(0.8 + 0.4 * Math.random()).toFixed(3)})`;
        }
      }
      glow.style.opacity = onScreen ? (FLAME_LENS.glow * k * flicker).toFixed(3) : '0';
      streak.style.opacity = onScreen ? (FLAME_LENS.streak * k * flicker).toFixed(3) : '0';
    },
  };
}
