// Local mod (features/multiplayer-options-credits-design): OPTIONS >
// ACCESSIBILITY > Sound direction markers.
//
// A short arc around the crosshair, turned toward a gunshot nearby, for a
// player who cannot hear where fire comes from. Every round another soldier
// fires that the page plays (`page-audio.js` `playWorldShot`: bots, room
// players, replays) within `MARKER_RANGE` of the camera leaves one; it fades
// over `MARKER_LIFE`. The player's own rounds play through his weapon, not
// there, and so leave none.

import { access } from './accessibility.js';

export const MARKER_RANGE = 90;      // m
export const MARKER_LIFE = 1.4;      // s
const MAX_MARKERS = 10;
const RADIUS = 118;                  // px from the crosshair
const SPAN = 0.42;                   // rad, the arc's width

/** The bearing (radians, 0 ahead, positive to the right) of `at` from the
 *  camera, on the ground plane: null when it is out of range or on top of it. */
export function bearingOf(camera, at) {
  const pos = camera.position;
  const dx = at.x - pos.x, dz = at.z - pos.z;
  const dist = Math.hypot(dx, dz, (at.y ?? pos.y) - pos.y);
  if (!(dist <= MARKER_RANGE) || dist < 1.5) return null;
  // The camera's forward on the ground: three cameras look down -z.
  const e = camera.matrixWorld.elements;
  let fx = -e[8], fz = -e[10];
  const fl = Math.hypot(fx, fz) || 1;
  fx /= fl; fz /= fl;
  const rx = -fz, rz = fx;   // the right of forward, on the ground
  return { angle: Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz), dist };
}

/**
 * @param {object} o
 * @param {() => object} o.camera     the view's three camera
 * @param {HTMLElement} [o.host]
 */
export function createSoundMarkers({ camera, host = document.body }) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'sm-ring');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', '-160 -160 320 320');
  host.append(svg);
  let marks = [];
  let raf = 0;

  const arc = angle => {
    const a0 = angle - SPAN / 2, a1 = angle + SPAN / 2;
    // 0 is up (ahead), clockwise is right.
    const p = a => [RADIUS * Math.sin(a), -RADIUS * Math.cos(a)].map(v => v.toFixed(1)).join(' ');
    return `M ${p(a0)} A ${RADIUS} ${RADIUS} 0 0 1 ${p(a1)}`;
  };
  function draw() {
    raf = 0;
    const now = performance.now() / 1000;
    marks = marks.filter(m => now - m.at < MARKER_LIFE);
    const cam = camera();
    svg.innerHTML = cam ? marks.map(m => {
      const b = bearingOf(cam, m.pos);
      if (!b) return '';
      const fade = 1 - (now - m.at) / MARKER_LIFE;
      const near = 1 - Math.min(1, b.dist / MARKER_RANGE);
      return `<path d="${arc(b.angle)}" style="opacity:${(fade * (0.45 + 0.55 * near)).toFixed(3)}" />`;
    }).join('') : '';
    if (marks.length) raf = requestAnimationFrame(draw);
  }

  return {
    el: svg,
    /** A round fired at `pos` ({x, y, z}). */
    add(pos) {
      if (!access.soundMarkers || !pos) return;
      const cam = camera();
      if (!cam || !bearingOf(cam, pos)) return;
      // Rounds close together in place renew one mark rather than stack.
      const now = performance.now() / 1000;
      const same = marks.find(m => Math.hypot(m.pos.x - pos.x, m.pos.z - pos.z) < 4);
      if (same) { same.at = now; same.pos = { ...pos }; }
      else { marks.push({ pos: { x: pos.x, y: pos.y, z: pos.z }, at: now }); if (marks.length > MAX_MARKERS) marks.shift(); }
      if (!raf) raf = requestAnimationFrame(draw);
    },
    get count() { return marks.length; },
  };
}
