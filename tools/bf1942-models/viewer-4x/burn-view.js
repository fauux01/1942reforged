// Local mod (features/m2-flamethrower), the whole module: the human burning
// to death, seen from his own eyes. Asked for on 2026-12-09: "even the
// first person view can feel getting burned, before they die".
//
// While his agony runs (burning.js, map.html): fire closing in from the
// screen's edges over a flickering orange wash, going dark toward the end,
// and his head bowing and shaking as the bots' bodies do in their clip. His
// gun is put away and his controls are dead (map.html's `lock` hook).
//
// A DOM layer like flame-lens.js; the camera's turn is for the frame's draw
// only (`view` returns its undo, as mg-feel.js's does). `?burnview=0` off.

export const BURN_VIEW = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('burnview') !== '0',
  /** How far his head bows (rad) at the end, and how hard it shakes. */
  bow: 0.6, shake: 0.035, roll: 0.14,
};

/** Smooth 0..1 of the agony's share gone. */
export function burnShare(t, seconds) {
  const k = Math.max(0, Math.min(1, seconds > 0 ? t / seconds : 1));
  return k * k * (3 - 2 * k);
}

export function createBurnView(parent) {
  let on = false, t = 0, seconds = 1, shown = false, layer = null, fire = null, dark = null;
  if (BURN_VIEW.on && parent && typeof document !== 'undefined') {
    layer = document.createElement('div');
    layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;display:none;z-index:3';
    fire = document.createElement('div');
    fire.style.cssText = 'position:absolute;inset:-5%;mix-blend-mode:screen;will-change:opacity,transform;'
      + 'background:radial-gradient(ellipse 60% 55% at 50% 55%,rgba(0,0,0,0) 30%,rgba(255,120,30,0.55) 62%,rgba(255,190,90,0.9) 85%,rgba(255,230,160,1) 100%)';
    dark = document.createElement('div');
    dark.style.cssText = 'position:absolute;inset:0;will-change:opacity;'
      + 'background:radial-gradient(ellipse 70% 65% at 50% 55%,rgba(20,6,0,0.35) 0%,rgba(10,3,0,0.85) 70%,rgba(0,0,0,1) 100%)';
    layer.append(dark, fire);   // the fire over the dark, not smothered by it
    parent.appendChild(layer);
  }

  function hide() {
    if (shown && layer) { layer.style.display = 'none'; shown = false; }
  }

  return {
    /** His agony begins, `secs` long. */
    start(secs) { on = true; t = 0; seconds = Math.max(0.5, secs); },
    /** Over: dead, or put out. */
    stop() { on = false; hide(); },
    get active() { return on; },
    /** This frame: the layer, and the camera's bow and shake for the draw. */
    view(camera, dt) {
      if (!on) return null;
      t += Math.max(0, dt);
      const k = burnShare(t, seconds);
      if (layer) {
        if (!shown) { layer.style.display = 'block'; shown = true; }
        const flicker = 0.8 + Math.random() * 0.3;
        fire.style.opacity = Math.min(1, (0.35 + 0.65 * k) * flicker).toFixed(3);
        fire.style.transform = `scale(${(1.08 - 0.12 * k + 0.02 * Math.random()).toFixed(3)})`;
        dark.style.opacity = (0.15 + 0.8 * k * k).toFixed(3);
      }
      if (!camera) return null;
      const saved = camera.quaternion.clone();
      const c = BURN_VIEW;
      camera.rotateX(-c.bow * k + (Math.random() - 0.5) * 2 * c.shake);
      camera.rotateY((Math.random() - 0.5) * 2 * c.shake);
      camera.rotateZ(Math.sin(t * 5.3) * c.roll * (0.3 + 0.7 * k));
      camera.updateMatrixWorld();
      return () => { camera.quaternion.copy(saved); camera.updateMatrixWorld(); };
    },
  };
}
