// The command wheel (features/modern-front-end, "The command wheel"): the
// owner's Figma frames "Command wheel / 1 ..." and "/ 2 ..." (139:530,
// 139:608, 141:530 .. 141:884), drawn over the live view while Q is held.
//
// Full-screen pizza wedges round a centre disc: each wedge an icon, its name
// and a sub line; the lit one in the accent, one that cannot be sent now dimmed
// with a tag saying when it can. The centre says what goes out (the exact line
// the chat prints) and on which channel: radio to the whole team, or a shout
// that carries 70 m (with the hand signal he plays on foot). A short arc on the
// centre's rim points the way the mouse has gone.
//
// `command-wheel.js` decides what is on it and where the mouse is; this draws
// it, rebuilding the wedges only when the page of the wheel changes.

import { esc, fitStage, useTheme } from './stage.js';

/** The Figma frame's geometry, stage px. */
/** `r1` is past any window's corner, whatever its shape (the frame's 1300
 *  only clears a landscape one). */
export const WHEEL_GEOMETRY = { r0: 118, r1: 4000, labelR: 318, gap: 0, edgeR: 430 };
/** The push meter (the owner, 2026-11-16: "something to show you're supposed
 *  to continue to push the mouse to the edges"): on the categories the lit
 *  slice fills from the centre out as the mouse goes out, to a line past its
 *  label (`edgeR`), and the category opens as the fill reaches the line. Its
 *  label grows and moves out with it (`grow`, `travel` px), and chevrons past
 *  the line point the way. */
export const WHEEL_PUSH = { grow: 0.2, travel: 26, fill: [0.03, 0.42], chevronR: 462 };

const S = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
/** The 40 px stroke icons, as drawn in the Figma file. */
export const WHEEL_ICONS = {
  confirm: `<path ${S} d="M6 8h28v18H18l-8 7v-7H6z"/><path ${S} d="M13 17l5 5 9-10"/>`,
  request: `<circle ${S} cx="20" cy="20" r="14"/><path ${S} d="M20 12v16M12 20h16"/>`,
  spotted: `<path ${S} d="M3 20s6-10 17-10 17 10 17 10-6 10-17 10S3 20 3 20z"/><circle ${S} cx="20" cy="20" r="5"/>`,
  objective: `<path ${S} d="M10 36V5"/><path ${S} d="M10 6h20l-5 7 5 7H10"/>`,
  shoutConfirm: `<path ${S} d="M6 8h22v16H16l-7 6v-6H6z"/><path ${S} d="M12 16l4 4 7-8"/><path ${S} d="M32 12c2 2 2 8 0 10M35 9c4 4 4 12 0 16"/>`,
  alarms: `<path ${S} d="M20 5l16 29H4z"/><path ${S} d="M20 15v9M20 29v.5"/>`,
  tactics: `<path ${S} d="M8 12l8 8-8 8M18 12l8 8-8 8M28 12l8 8-8 8"/>`,
  armor: `<path ${S} d="M5 24h30v6H5zM11 24v-6h14v6M25 20h12"/><circle ${S} cx="10" cy="27" r=".5"/><circle ${S} cx="20" cy="27" r=".5"/><circle ${S} cx="30" cy="27" r=".5"/>`,
  infantry: `<path ${S} d="M13 13a7 6 0 0 1 14 0z"/><circle ${S} cx="20" cy="17" r="4"/><path ${S} d="M12 35v-7a8 7 0 0 1 16 0v7"/>`,
  unit: `<path ${S} d="M20 4l16 16-16 16L4 20z"/><circle ${S} cx="20" cy="20" r="3"/>`,
  ship: `<path ${S} d="M4 24h32l-5 8H9zM12 24v-6h14v6M18 18v-6h6"/>`,
  submarine: `<path ${S} d="M4 24c0-4 4-6 10-6h14c6 0 8 3 8 6s-2 6-8 6H14c-6 0-10-2-10-6z"/><path ${S} d="M17 18v-6h6v6M20 12V8"/>`,
  airplane: `<path ${S} d="M20 4v30M6 18l14-3 14 3M14 32l6-2 6 2"/>`,
  scout: `<circle ${S} cx="12" cy="24" r="6"/><circle ${S} cx="28" cy="24" r="6"/><path ${S} d="M18 24h4M9 18l3-8h4l2 6M31 18l-3-8h-4l-2 6"/>`,
  roger: `<circle ${S} cx="20" cy="20" r="14"/><path ${S} d="M13 20l5 5 9-10"/>`,
  negative: `<circle ${S} cx="20" cy="20" r="14"/><path ${S} d="M14 14l12 12M26 14L14 26"/>`,
  pickup: `<path ${S} d="M5 26h30v-6l-5-7H17l-4 7H5z"/><circle ${S} cx="12" cy="28" r="3"/><circle ${S} cx="28" cy="28" r="3"/>`,
  reinforcement: `<circle ${S} cx="14" cy="13" r="4"/><path ${S} d="M6 32v-4a8 8 0 0 1 16 0v4"/><path ${S} d="M30 14v12M24 20h12"/>`,
  antitank: `<path ${S} d="M5 30L28 12M24 9l8 2-2 8z"/><path ${S} d="M10 26l4 4"/>`,
  naval: `<path ${S} d="M4 26h32l-5 7H9zM12 26v-6h14v6M18 20v-6h6M8 14l4 2"/>`,
  air: `<path ${S} d="M20 4v30M6 18l14-3 14 3M14 32l6-2 6 2"/>`,
  artReady: `<path ${S} d="M6 30h18M10 30l4-8h6l4 8M17 22L34 9"/><path ${S} d="M27 25l3 3 6-7"/>`,
  apc: `<path ${S} d="M4 28h32v-8l-5-6H9l-5 6z"/><path ${S} d="M17 18h6M20 15v6"/><path ${S} d="M8 31h24"/>`,
  artNeeded: `<path ${S} d="M6 30h18M10 30l4-8h6l4 8M17 22L34 9"/><path ${S} d="M33 22v6M33 32v.5"/>`,
  attack: `<path ${S} d="M10 36V5"/><path ${S} d="M10 6h20l-5 7 5 7H10"/><path ${S} d="M24 30h12M31 25l5 5-5 5"/>`,
  defend: `<path ${S} d="M20 4l13 5v9c0 9-6 15-13 18C13 33 7 27 7 18V9z"/><path ${S} d="M16 13v15M16 14h9l-3 4 3 4h-9"/>`,
  closest: `<circle ${S} cx="20" cy="20" r="13"/><path ${S} d="M20 3v6M20 31v6M3 20h6M31 20h6"/><path ${S} d="M17 25V15h7l-2 3 2 3h-7"/>`,
  defending: `<path ${S} d="M20 4l13 5v9c0 9-6 15-13 18C13 33 7 27 7 18V9z"/>`,
  attacking: `<path ${S} d="M6 20h24M22 11l9 9-9 9"/>`,
  wait: `<path ${S} d="M13 21V10a2 2 0 0 1 4 0v9M17 18V7a2 2 0 0 1 4 0v11M21 18V9a2 2 0 0 1 4 0v11M25 20v-6a2 2 0 0 1 4 0v9c0 8-4 12-10 12-5 0-8-3-10-7l-3-6a2 2 0 0 1 3-2l3 3"/>`,
  fireHole: `<circle ${S} cx="18" cy="23" r="10"/><path ${S} d="M22 13l3-5h6M28 5l3 3"/>`,
  takeCover: `<path ${S} d="M4 30h32M8 30v-9h24v9"/><circle ${S} cx="20" cy="11" r="4"/><path ${S} d="M14 21l6-5 6 5"/>`,
  medic: `<rect ${S} x="6" y="6" width="28" height="28" rx="3"/><path ${S} d="M17 12h6v5h5v6h-5v5h-6v-5h-5v-6h5z"/>`,
  repairs: `<path ${S} d="M27 5a8 8 0 0 0-8 11L6 29l5 5 13-13a8 8 0 0 0 11-8l-5 5-5-5z"/>`,
  checkSix: `<path ${S} d="M30 30V14a8 8 0 0 0-16 0v4"/><path ${S} d="M9 13l5 5 5-5"/><path ${S} d="M24 30h12"/>`,
  abandonShip: `<circle ${S} cx="20" cy="20" r="14"/><circle ${S} cx="20" cy="20" r="6"/><path ${S} d="M20 6v8M20 26v8M6 20h8M26 20h8"/>`,
  bailOut: `<path ${S} d="M5 18a15 13 0 0 1 30 0z"/><path ${S} d="M5 18l15 16 15-16M20 18v16M12 18l8 16M28 18l-8 16"/>`,
  holdFire: `<circle ${S} cx="20" cy="20" r="12"/><path ${S} d="M20 4v8M20 28v8M4 20h8M28 20h8M8 8l24 24"/>`,
  fire: `<circle ${S} cx="20" cy="20" r="12"/><circle ${S} cx="20" cy="20" r="3"/><path ${S} d="M20 4v8M20 28v8M4 20h8M28 20h8"/>`,
  go: `<path ${S} d="M8 12l8 8-8 8M18 12l8 8-8 8M28 12l8 8-8 8"/>`,
  followMe: `<circle ${S} cx="12" cy="10" r="4"/><path ${S} d="M6 34v-8a6 6 0 0 1 12 0v8"/><path ${S} d="M23 20h12M30 15l5 5-5 5"/>`,
  stickTogether: `<circle ${S} cx="20" cy="11" r="4"/><circle ${S} cx="10" cy="19" r="4"/><circle ${S} cx="30" cy="19" r="4"/><path ${S} d="M4 34a6 6 0 0 1 12 0M14 30a6 6 0 0 1 12 0M24 34a6 6 0 0 1 12 0"/>`,
  getIn: `<path ${S} d="M20 6h12v28H20"/><path ${S} d="M4 20h18M16 14l6 6-6 6"/>`,
  coverMe: `<path ${S} d="M24 6l10 4v7c0 7-5 12-10 14-5-2-10-7-10-14v-7z"/><circle ${S} cx="10" cy="22" r="3"/><path ${S} d="M4 36v-4a6 6 0 0 1 12 0v4"/>`,
  holdPosition: `<path ${S} d="M20 36s11-11 11-20a11 11 0 0 0-22 0c0 9 11 20 11 20z"/><circle ${S} cx="20" cy="16" r="4"/>`,
  fallBack: `<path ${S} d="M34 20H10M18 11l-9 9 9 9"/>`,
  enemyFlag: `<path ${S} d="M10 36V5"/><path ${S} d="M10 6h20l-5 7 5 7H10"/><circle ${S} cx="30" cy="30" r="5"/><path ${S} d="M30 23v2M30 35v2M23 30h2M35 30h2"/>`,
};

const rad = d => d * Math.PI / 180;
/** Angle 0 is up, clockwise, round the wheel's centre. */
const pt = (a, r) => [r * Math.sin(rad(a)), -r * Math.cos(rad(a))];
const f2 = ([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`;

function wedgePath(a0, a1) {
  const { r0, r1, gap } = WHEEL_GEOMETRY;
  const i0 = pt(a0 + gap, r0), o0 = pt(a0 + gap, r1), o1 = pt(a1 - gap, r1), i1 = pt(a1 - gap, r0);
  const large = (a1 - a0) > 180 ? 1 : 0;
  return `M${f2(i0)} L${f2(o0)} A${r1} ${r1} 0 ${large} 1 ${f2(o1)} L${f2(i1)} A${r0} ${r0} 0 ${large} 0 ${f2(i0)} Z`;
}

/** An arc at radius `r` across `a0..a1`. */
function arcPath(a0, a1, r) {
  return `M${f2(pt(a0, r))} A${r} ${r} 0 ${(a1 - a0) > 180 ? 1 : 0} 1 ${f2(pt(a1, r))}`;
}

/** The band of a slice between `ra` and `rb`. */
function bandPath(a0, a1, ra, rb) {
  const large = (a1 - a0) > 180 ? 1 : 0;
  return `M${f2(pt(a0, ra))} L${f2(pt(a0, rb))} A${rb} ${rb} 0 ${large} 1 ${f2(pt(a1, rb))} `
    + `L${f2(pt(a1, ra))} A${ra} ${ra} 0 ${large} 0 ${f2(pt(a0, ra))} Z`;
}

function pointerPath(angle) {
  const r = WHEEL_GEOMETRY.r0 + 2;
  return `M${f2(pt(angle - 14, r))} A${r} ${r} 0 0 1 ${f2(pt(angle + 14, r))}`;
}

export function createCommandWheelView() {
  useTheme();
  const el = document.createElement('div');
  el.className = 'ui-screen cw-screen';
  el.hidden = true;
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `
    <div class="cw-scrim"></div>
    <div class="ui-stage">
      <div class="cw-head"></div>
      <div class="cw-wheel">
        <svg class="cw-svg" width="1" height="1">
          <defs><radialGradient id="cw-charge-grad" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="430">
            <stop class="cw-g0" offset="0"/><stop class="cw-g1" offset="1"/></radialGradient></defs>
          <g class="cw-wedges"></g>
          <g class="cw-push" hidden>
            <path class="cw-charge" fill="url(#cw-charge-grad)"/>
            <path class="cw-target"/>
            <path class="cw-front"/>
            <path class="cw-chevron"/>
          </g>
          <path class="cw-pointer"/>
        </svg>
        <div class="cw-labels"></div>
        <div class="cw-centre">
          <div class="cw-kicker"></div><div class="cw-title"></div><div class="cw-line"></div><span class="cw-chip"></span>
        </div>
      </div>
      <div class="cw-foot"></div>
      <div class="cw-hints"></div>
    </div>`;
  const $ = s => el.querySelector(s);
  const stage = $('.ui-stage');
  let fitter = null, pageKey = null, hot = -1, centreKey = null, lastPage = null, pushKey = null;

  /** One page of the wheel: `{ key, heading, start, items: [{ label, icon,
   *  sub, subColour, disabled }], foot, hints: [[key, text]] }`. */
  function setPage(page) {
    if (page.key === pageKey) return;
    const turned = lastPage && lastPage.key.split('|')[0] !== page.key.split('|')[0];
    pageKey = page.key;
    lastPage = page;
    hot = -1;
    pushKey = null;
    const n = page.items.length, span = 360 / n;
    $('.cw-head').textContent = page.heading;
    $('.cw-foot').textContent = page.foot ?? '';
    $('.cw-wedges').innerHTML = page.items.map((it, i) => {
      const a0 = page.start + i * span;
      return `<path class="cw-wedge${it.disabled ? ' cw-off' : ''}" d="${wedgePath(a0, a0 + span)}"/>`;
    }).join('');
    $('.cw-labels').innerHTML = page.items.map((it, i) => {
      const [x, y] = pt(page.start + (i + 0.5) * span, WHEEL_GEOMETRY.labelR);
      return `<div class="cw-label${it.disabled ? ' cw-off' : ''}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px">`
        + `<svg class="cw-icon" viewBox="0 0 40 40">${WHEEL_ICONS[it.icon] ?? ''}</svg>`
        + `<b>${esc(it.label)}</b>`
        + (it.sub ? `<span class="cw-sub"${it.subColour && !it.disabled ? ` style="color:${it.subColour}"` : ''}>${esc(it.sub)}</span>` : '')
        + (it.disabled ? `<span class="cw-tag">${esc(it.disabled)}</span>` : '')
        + '</div>';
    }).join('');
    $('.cw-hints').innerHTML = (page.hints ?? []).map(([k, t]) =>
      `<span class="cw-hint"><kbd>${esc(k)}</kbd>${esc(t)}</span>`).join('');
    // A new page (into a category, or back) comes in from the centre.
    if (turned) {
      const wheel = $('.cw-wheel');
      wheel.classList.remove('cw-enter');
      void wheel.offsetWidth;
      wheel.classList.add('cw-enter');
    }
  }

  /** The push meter on the lit slice: `charge` 0..1, or null for none. */
  function setPush(charge) {
    const g = $('.cw-push');
    const on = charge != null && hot >= 0 && lastPage;
    const key = on ? `${hot}|${charge.toFixed(3)}` : '';
    if (key === pushKey) return;
    // The label that was growing goes back to its place.
    const labels = $('.cw-labels').children;
    for (const l of labels) if (l.style.transform && (!on || l !== labels[hot])) l.style.transform = '';
    pushKey = key;
    g.toggleAttribute('hidden', !on);
    if (!on) return;
    const { r0, edgeR } = WHEEL_GEOMETRY;
    const n = lastPage.items.length, span = 360 / n;
    const a0 = lastPage.start + hot * span, a1 = a0 + span, mid = (a0 + a1) / 2;
    const c = Math.max(0, Math.min(1, charge));
    const ease = 1 - (1 - c) * (1 - c);
    const front = r0 + (edgeR - r0) * c;
    $('.cw-charge').setAttribute('d', c > 0.002 ? bandPath(a0, a1, r0, front) : '');
    const grad = $('#cw-charge-grad');
    grad.setAttribute('r', front.toFixed(1));
    grad.querySelector('.cw-g0').setAttribute('offset', (r0 / Math.max(front, r0 + 1)).toFixed(3));
    const [f0, f1] = WHEEL_PUSH.fill;
    grad.querySelector('.cw-g0').setAttribute('stop-opacity', f0);
    grad.querySelector('.cw-g1').setAttribute('stop-opacity', (f0 + (f1 - f0) * ease).toFixed(3));
    $('.cw-target').setAttribute('d', arcPath(a0 + 1.5, a1 - 1.5, edgeR));
    $('.cw-front').setAttribute('d', c > 0.002 ? arcPath(a0, a1, front) : '');
    $('.cw-front').style.strokeOpacity = (0.35 + 0.65 * ease).toFixed(3);
    const R = WHEEL_PUSH.chevronR;
    $('.cw-chevron').setAttribute('d', `M-13 ${-R + 9} L0 ${-R} L13 ${-R + 9} M-13 ${-R - 5} L0 ${-R - 14} L13 ${-R - 5}`);
    $('.cw-chevron').setAttribute('transform', `rotate(${mid.toFixed(2)})`);
    $('.cw-chevron').style.opacity = (0.3 + 0.7 * ease).toFixed(3);
    const label = labels[hot];
    if (label) {
      const [dx, dy] = pt(mid, WHEEL_PUSH.travel * ease);
      label.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px)) scale(${(1 + WHEEL_PUSH.grow * ease).toFixed(3)})`;
    }
  }

  function setHot(i) {
    if (i === hot) return;
    const wedges = $('.cw-wedges').children, labels = $('.cw-labels').children;
    if (hot >= 0) { wedges[hot]?.classList.remove('cw-hot'); labels[hot]?.classList.remove('cw-hot'); }
    hot = i;
    if (hot >= 0) { wedges[hot]?.classList.add('cw-hot'); labels[hot]?.classList.add('cw-hot'); }
  }

  /** `{ kicker, title, line, chip: { text, colour } | null }`. */
  function setCentre(c) {
    const key = JSON.stringify(c);
    if (key === centreKey) return;
    centreKey = key;
    $('.cw-kicker').textContent = c.kicker ?? '';
    const title = $('.cw-title');
    title.textContent = c.title ?? '';
    title.classList.toggle('cw-long', String(c.title ?? '').length > 20);
    $('.cw-line').textContent = c.line ?? '';
    const chip = $('.cw-chip');
    chip.hidden = !c.chip;
    if (c.chip) { chip.textContent = c.chip.text; chip.style.color = c.chip.colour; chip.style.borderColor = c.chip.colour; }
  }

  function setPointer(angle) {
    const p = $('.cw-pointer');
    if (angle == null) { p.setAttribute('d', ''); return; }
    p.setAttribute('d', pointerPath(angle));
  }

  return {
    el,
    get shown() { return !el.hidden; },
    /** `{ page, hot, centre, pointer, charge }`. */
    update(m) {
      if (el.hidden) {
        el.hidden = false;
        if (!fitter) fitter = fitStage(el, stage, { fill: true });
        else fitter.fit();
      }
      setPage(m.page);
      setHot(m.hot);
      setCentre(m.centre);
      setPointer(m.pointer);
      setPush(m.charge ?? null);
    },
    hide() {
      el.hidden = true; pageKey = null; centreKey = null; hot = -1; lastPage = null;
      setPush(null);
      $('.cw-wheel').classList.remove('cw-enter');
    },
  };
}
