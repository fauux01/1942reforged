// The modern in-game HUD (features/modern-front-end, "The HUD, simpler"): the
// owner's Figma frame "HUD in game / revised v2" (128:428), drawn over the
// live view in place of the retail soldier panel, ammo, weapon bar, ticket
// plate and message log.
//
//   - top left: the kill feed, the killer and victim in their side's colour,
//     the weapon as a chip, a crosshair for a headshot, the local player's
//     own kills and deaths marked;
//   - top centre: the capture banner, only while he stands in a flag;
//   - top right: the minimap (the retail one, its own flag strip and grid)
//     in a panel under both sides' tickets, his own side first;
//   - left: chat and radio, a chip for the channel;
//   - bottom left: class, health and stamina (the stamina bar hidden at full,
//     red and WINDED when he has run dry);
//   - bottom centre: the kit, only while he picks or just after a switch;
//   - bottom right: the original game's magazine bar, the rounds and the spare
//     magazines.
//
//   - centre, above the crosshair: the centre kill message, who killed him
//     and with what, as a kill feed row (the owner, 2026-11-30: the retail
//     one's font "isn't part of the new UI").
//
// `modern-hud.js` builds the `model` from the game each frame; this draws it
// and touches the DOM only where something changed. The retail HUD keeps the
// crosshair, the hit wash and the vehicle panels.

import { STAGE_H, esc, fitStage, useTheme } from './stage.js';

const SIDE = { 1: 'var(--hm-axis)', 2: 'var(--hm-allies)' };
/** The kill feed's headshot mark: a sight's ring and its four ticks. The end
 *  screen's Sharpshooter card draws the same (ui/end-modern.js). */
export const HEADSHOT_SHAPE = '<circle cx="7" cy="7" r="4.25"/><path d="M7 .75V4M7 10v3.25M.75 7H4M10 7h3.25"/>';

/** The owner's icons (2026-11-22, `~/Claude/health.svg`, `sprint.svg`) in
 *  front of the health and stamina bars, filled with the text's colour so the
 *  bar's own states (low, winded) recolour them too (`.hm-vital`). */
const HEALTH_ICON = '<svg class="hm-vital-icon hm-icon-hp" viewBox="0 0 89.41 89.42" aria-hidden="true"><path d="M89.41,36.82v15.78c0,3-2.43,5.43-5.43,5.43h-25.95v25.95c0,3-2.43,5.44-5.44,5.44h-15.77c-3.01,0-5.44-2.44-5.44-5.44v-25.95H5.43c-3,0-5.43-2.43-5.43-5.43v-15.78c0-3.01,2.43-5.44,5.43-5.44h25.95V5.44c0-3.01,2.43-5.44,5.44-5.44h15.77c3.01,0,5.44,2.43,5.44,5.44v25.94h25.95c3,0,5.43,2.43,5.43,5.44Z"/></svg>';
const SPRINT_ICON = '<svg class="hm-vital-icon hm-icon-st" viewBox="0 0 143.63 77.29" aria-hidden="true"><path d="M65.44,33.13L9.56.86C5.31-1.59,0,1.48,0,6.38v64.52c0,4.91,5.31,7.97,9.56,5.52l55.88-32.26c4.25-2.45,4.25-8.59,0-11.04Z"/><path d="M140.44,33.13L84.56.86c-4.25-2.45-9.56.61-9.56,5.52v64.52c0,4.91,5.31,7.97,9.56,5.52l55.88-32.26c4.25-2.45,4.25-8.59,0-11.04Z"/></svg>';
const HEADSHOT = `<svg class="hm-hs" viewBox="0 0 14 14" aria-label="Headshot">${HEADSHOT_SHAPE}</svg>`;

export function createModernHud() {
  useTheme();
  const el = document.createElement('div');
  el.className = 'ui-screen hm-screen';
  el.hidden = true;
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `
    <div class="ui-stage">
      <div class="hm-feed"></div>
      <div class="hm-killed" hidden></div>
      <div class="hm-chatcol">
        <div class="hm-chat"></div>
        <div class="hm-say" hidden>
          <div class="hm-say-chans"><span data-chan="all">All (K)</span><span data-chan="team">Team (L)</span></div>
          <div class="hm-say-field"><span class="hm-say-a"></span><i class="hm-say-caret"></i><span class="hm-say-b"></span></div>
          <div class="hm-say-hint">Enter sends  ·  Tab switches All / Team  ·  Esc cancels</div>
        </div>
      </div>
      <div class="hm-cap" hidden>
        <div class="hm-cap-head"><span class="hm-cap-verb"></span><b class="hm-cap-name"></b><span class="hm-cap-pct"></span></div>
        <div class="hm-bar hm-cap-bar"><i></i></div>
      </div>
      <div class="hm-map" hidden>
        <div class="hm-tickets">
          <div class="hm-side hm-side-l"><img alt=""><b></b></div>
          <div class="hm-side hm-side-r"><b></b><img alt=""></div>
        </div>
        <div class="hm-bars"></div>
      </div>
      <div class="hm-status" hidden>
        <div class="hm-cls"><img class="hm-cls-icon" alt=""><span class="hm-cls-name"></span><span class="hm-winded">Winded</span></div>
        <div class="hm-vital hm-vital-hp">${HEALTH_ICON}<div class="hm-bar hm-hp"><i></i></div></div>
        <div class="hm-vital hm-vital-st">${SPRINT_ICON}<div class="hm-bar hm-st"><i></i><em></em></div></div>
      </div>
      <div class="hm-kit" hidden></div>
      <div class="hm-vehrow" hidden>
        <div class="hm-veh">
          <img class="hm-veh-pic" alt="">
          <div class="hm-veh-read">
            <div class="hm-veh-head"><b class="hm-veh-name"></b><span class="hm-veh-seat"></span></div>
            <div class="hm-veh-hp-head"><span class="hm-lbl">Health</span><span class="hm-veh-hp-val"></span></div>
            <div class="hm-bar hm-veh-hp"><i></i></div>
            <div class="hm-sub" hidden>
              <div class="hm-veh-hp-head"><span class="hm-lbl">Depth</span><span class="hm-sub-depth"></span></div>
              <div class="hm-bar hm-sub-depthbar"><i></i></div>
              <div class="hm-veh-hp-head"><span class="hm-lbl">Oxygen</span><span class="hm-sub-air"></span></div>
              <div class="hm-bar hm-sub-airbar"><i></i></div>
            </div>
            <div class="hm-veh-crew"></div>
          </div>
        </div>
        <div class="hm-turret" hidden>
          <div class="hm-dial"><img class="hm-dial-plate" alt=""><img class="hm-dial-hull" alt=""><img class="hm-dial-pipe" alt=""></div>
          <span class="hm-lbl">Turret</span>
        </div>
      </div>
      <div class="hm-weps" hidden></div>
      <div class="hm-ammo" hidden>
        <div class="hm-mag"><img class="hm-mag-empty" alt=""><div class="hm-mag-left"><img class="hm-mag-full" alt=""></div></div>
        <div class="hm-count"><b class="hm-rounds"></b><div class="hm-mags"><span class="hm-box"></span><span class="hm-lbl">Mags</span></div>
          <div class="hm-heat" hidden><div class="hm-bar"><i></i></div><span class="hm-lbl"></span></div></div>
      </div>
    </div>`;
  const $ = s => el.querySelector(s);
  const stage = $('.ui-stage');
  let fitter = null;
  const drawn = {};
  const once = (key, value, fn) => { if (drawn[key] === value) return; drawn[key] = value; fn(); };
  const set = (node, prop, value) => { if (node[prop] !== value) node[prop] = value; };
  const show = (node, on) => { if (node.hidden === !on) return; node.hidden = !on; };
  const src = (img, url) => { if (url && img.getAttribute('src') !== url) img.src = url; img.hidden = !url; };

  const killRow = k => {
    if (k.kind !== 'kill') return `<div class="hm-kill hm-plain${k.local ? ' hm-you' : ''}"><span>${esc(k.text)}</span></div>`;
    return `<div class="hm-kill${k.local ? ' hm-you' : ''}">`
      + `<b style="color:${SIDE[k.killerTeam] ?? 'var(--ui-text)'}">${esc(k.killer)}</b>`
      + `<span class="hm-wpn">${esc(k.weapon)}</span>`
      + `<b style="color:${SIDE[k.victimTeam] ?? 'var(--ui-text)'}">${esc(k.victim)}</b>`
      + `${k.headshot ? HEADSHOT : ''}</div>`;
  };
  const chatRow = c => {
    if (c.kind !== 'chat') return `<div class="hm-line hm-info"><span>${esc(c.text)}</span></div>`;
    const colour = SIDE[c.team] ?? 'var(--ui-text-2)';
    const chan = c.channel === 'radio' ? 'Radio' : c.channel === 'shout' ? 'Shout' : c.channel === 'team' ? 'Team' : 'All';
    return `<div class="hm-line"><span class="hm-chan" style="${c.channel === 'all' ? '' : `color:${colour};border-color:${colour}`}">${chan}</span>`
      + `<b style="color:${colour}">${esc(c.name)}</b><span>${esc(c.text)}</span></div>`;
  };

  // The vehicle's seat weapons: rebuilt when the set changes, the numbers
  // and the bar written every frame.
  const wepCard = w => `<div class="hm-wep" data-slot="${w.slot}">`
    + (w.icon ? `<img class="hm-wep-icon" alt="" src="${esc(w.icon)}">` : '<span class="hm-wep-icon"></span>')
    + '<div class="hm-wep-read">'
    + `<div class="hm-wep-head"><kbd>${esc(w.key)}</kbd><span class="hm-lbl">${esc(w.name)}</span></div>`
    + '<b class="hm-wep-count"></b>'
    + '<div class="hm-wep-meter"><div class="hm-bar"><i></i></div><span class="hm-lbl hm-wep-state"></span></div>'
    + '</div></div>';
  const crewRow = c => `<div class="hm-crew${c.mine ? ' hm-crew-you' : ''}${c.name ? '' : ' hm-crew-empty'}">`
    + `<i class="hm-seatdot"></i><span class="hm-lbl">${esc(c.seat)}</span><b>${esc(c.mine ? 'You' : c.name ?? 'Empty')}</b></div>`;

  function vehicle(m) {
    const row = $('.hm-vehrow'), weps = $('.hm-weps');
    show(row, !!m.vehicle);
    show(weps, !!m.vehicle?.weapons?.length);
    if (!m.vehicle) return;
    const v = m.vehicle;
    src($('.hm-veh-pic'), v.icon);
    set($('.hm-veh-name'), 'textContent', v.name);
    set($('.hm-veh-seat'), 'textContent', v.seat);
    set($('.hm-veh-hp-val'), 'textContent', `${Math.round(v.health * 100)} %`);
    $('.hm-veh-hp i').style.width = `${(v.health * 100).toFixed(1)}%`;
    $('.hm-veh').classList.toggle('hm-low', v.health <= 0.25);
    // A submarine's depth meter and air (modern-hud.js `sub`): the depth
    // against its crush depth, the sea under the hull, and the oxygen.
    const sub = $('.hm-sub');
    show(sub, !!v.sub);
    if (v.sub) {
      const s = v.sub;
      const sea = Number.isFinite(s.sea) ? `  ·  sea ${Math.round(s.sea)} m` : '';
      // The keel's depth, the number the crew's air is ruled by: above the
      // breathing depth they breathe (retail's `submarineData` 5th float).
      set($('.hm-sub-depth'), 'textContent', `${s.depth.toFixed(1)} m${s.depth <= s.air ? '  ·  air' : ''}${sea}`);
      $('.hm-sub-depthbar i').style.width = `${(Math.min(1, s.depth / Math.max(s.max, 0.01)) * 100).toFixed(1)}%`;
      sub.classList.toggle('hm-sub-crush', s.depth > s.max);
      set($('.hm-sub-air'), 'textContent', `${Math.round(s.oxygen * 100)} %`);
      $('.hm-sub-airbar i').style.width = `${(s.oxygen * 100).toFixed(1)}%`;
      sub.classList.toggle('hm-sub-low', s.oxygen <= 0.25);
    }
    once('crew', JSON.stringify(v.crew), () => { $('.hm-veh-crew').innerHTML = v.crew.map(crewRow).join(''); });
    const turret = $('.hm-turret');
    show(turret, !!v.turret);
    if (v.turret) {
      src($('.hm-dial-plate'), v.turret.plate); src($('.hm-dial-hull'), v.turret.hull); src($('.hm-dial-pipe'), v.turret.pipe);
      $('.hm-dial-hull').style.transform = `rotate(${(-v.turret.angle).toFixed(4)}rad)`;
    }
    weaponCards(weps, v.weapons);
  }

  function weaponCards(weps, list) {
    once('weps', list.map(w => `${w.slot}|${w.icon}|${w.name}`).join(','), () => { weps.innerHTML = list.map(wepCard).join(''); });
    for (const w of list) {
      const card = weps.querySelector(`.hm-wep[data-slot="${w.slot}"]`);
      if (!card) continue;
      const count = card.querySelector('.hm-wep-count');
      set(count, 'textContent', w.count == null ? '' : String(w.count));
      show(count, w.count != null);
      card.querySelector('.hm-bar i').style.width = `${(w.meter * 100).toFixed(1)}%`;
      set(card.querySelector('.hm-wep-state'), 'textContent', w.state);
      if (card.dataset.mode !== w.mode) card.dataset.mode = w.mode;
    }
  }

  function update(m) {
    // Feed and chat: redrawn only when the log moved.
    once('feed', m.logKey, () => {
      $('.hm-feed').innerHTML = m.feed.map(killRow).join('');
      $('.hm-chat').innerHTML = m.chat.map(chatRow).join('');
    });
    // The centre kill message: his own death, while it lasts.
    const killed = $('.hm-killed');
    show(killed, !!m.killed);
    once('killed', m.killed ? `${m.killed.until}|${m.killed.text}` : '', () => {
      killed.innerHTML = m.killed ? killRow({ ...m.killed.parts, text: m.killed.text }) : '';
    });
    // The typed line (K / L), the owner's Figma "In battle / Chat (typing)":
    // its channel, the text with the caret where it stands.
    const say = $('.hm-say');
    show(say, !!m.say?.open);
    if (m.say?.open) {
      const t = m.say.text ?? '', at = Math.max(0, Math.min(t.length, m.say.cursor ?? t.length));
      for (const chip of say.querySelectorAll('[data-chan]')) {
        const on = (chip.dataset.chan === 'team') === !!m.say.team;
        if (chip.getAttribute('aria-pressed') !== String(on)) chip.setAttribute('aria-pressed', String(on));
      }
      set($('.hm-say-a'), 'textContent', t.slice(0, at));
      set($('.hm-say-b'), 'textContent', t.slice(at));
      $('.hm-say-caret').style.visibility = m.say.caret ? 'visible' : 'hidden';
    }
    // The capture banner.
    const cap = $('.hm-cap');
    show(cap, !!m.capture);
    if (m.capture) {
      const c = m.capture;
      set($('.hm-cap-verb'), 'textContent', c.verb);
      set($('.hm-cap-name'), 'textContent', c.name);
      set($('.hm-cap-pct'), 'textContent', `${Math.round(c.fraction * 100)} %`);
      $('.hm-cap-bar i').style.width = `${(c.fraction * 100).toFixed(1)}%`;
      cap.dataset.side = c.mine ? 'mine' : 'enemy';
    }
    // The minimap's panel and the tickets over it, in the stage's units.
    const map = $('.hm-map');
    show(map, !!m.map);
    if (m.map) {
      const s = scale();
      const r = m.map.rect;
      const pad = 9, head = 40;
      // The flag bars under the map: a gap, the bars, the panel's padding.
      const foot = m.map.bars?.length ? 12 + 6 : 0;
      const box = { left: r.x / s - pad, top: r.y / s - pad - head, width: r.w / s + 2 * pad, height: r.h / s + 2 * pad + head + foot };
      once('mapBox', `${box.left.toFixed(1)},${box.top.toFixed(1)},${box.width.toFixed(1)},${box.height.toFixed(1)}`, () => {
        Object.assign(map.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
      });
      for (const [cls, side] of [['.hm-side-l', m.map.left], ['.hm-side-r', m.map.right]]) {
        const node = $(cls);
        src(node.querySelector('img'), side.flag);
        set(node.querySelector('b'), 'textContent', String(side.tickets ?? ''));
        node.classList.toggle('hm-bleed', !!side.bleeding);
      }
      const bars = m.map.bars ?? [];
      const host = $('.hm-bars');
      once('bars', bars.length, () => { host.innerHTML = bars.map(() => '<span class="hm-flagbar"><i></i></span>').join(''); });
      bars.forEach((b, i) => {
        const node = host.children[i];
        if (!node) return;
        const cls = `hm-flagbar${b.team === 1 ? ' hm-axis' : b.team === 2 ? ' hm-allies' : ''}${b.moving ? ' hm-moving' : ''}`;
        set(node, 'className', cls);
        const w = `${(b.fill * 100).toFixed(1)}%`;
        if (node.firstChild.style.width !== w) node.firstChild.style.width = w;
      });
    }
    // Class, health, stamina.
    const st = $('.hm-status');
    show(st, !!m.status);
    if (m.status) {
      const s = m.status;
      set($('.hm-cls-name'), 'textContent', s.cls);
      src($('.hm-cls-icon'), s.clsIcon);
      $('.hm-hp i').style.width = `${(s.health * 100).toFixed(1)}%`;
      st.classList.toggle('hm-low', s.health <= 0.25);
      const stam = s.stamina;
      show($('.hm-vital-st'), !!stam);
      show($('.hm-winded'), !!stam?.locked);
      if (stam) {
        $('.hm-st i').style.width = `${(stam.share * 100).toFixed(1)}%`;
        $('.hm-st').classList.toggle('hm-locked', !!stam.locked);
        $('.hm-vital-st').classList.toggle('hm-locked', !!stam.locked);
        $('.hm-st em').style.left = `${(stam.unlock * 100).toFixed(1)}%`;
      }
    }
    // The kit.
    const kit = $('.hm-kit');
    show(kit, !!m.kit);
    if (m.kit) {
      once('kit', JSON.stringify(m.kit), () => {
        kit.innerHTML = m.kit.items.map(k => `<div class="hm-slot${k.active ? ' hm-active' : ''}">`
          + `<span>${esc(k.key)}</span>${k.icon ? `<img alt="" src="${esc(k.icon)}">` : ''}</div>`).join('');
      });
    }
    // The vehicle: its card, the turret dial and its weapons.
    vehicle(m);
    // The ammunition.
    const am = $('.hm-ammo');
    show(am, !!m.ammo);
    if (m.ammo) {
      const a = m.ammo;
      show($('.hm-mag'), !!(a.empty || a.full));
      src($('.hm-mag-empty'), a.empty);
      src($('.hm-mag-full'), a.full);
      // As the original draws it (hud.js `_drawFillPicture`, fillOrder
      // false): the full picture only over the art's window, the bottom
      // `size` of its 64 rows, and only the window's top `frac` of it. The
      // whole height used to be filled from the bottom, so a five-round clip
      // showed five rounds at four and two and a half at one (the owner,
      // 2026-11-17, the K98 sniper).
      const top = (64 - a.size) / 64;
      const left = $('.hm-mag-left');
      left.style.top = `${(top * 100).toFixed(2)}%`;
      left.style.height = `${(a.frac * a.size / 64 * 100).toFixed(2)}%`;
      // The full picture inside keeps its place over the empty one (the
      // picture is 90 stage px tall, theme.css `.hm-mag`).
      $('.hm-mag-full').style.top = `${(-top * 90).toFixed(2)}px`;
      set($('.hm-rounds'), 'textContent', String(a.rounds));
      show($('.hm-mags'), a.mags != null);
      set($('.hm-box'), 'textContent', String(a.mags ?? ''));
      set($('.hm-mags .hm-lbl'), 'textContent', a.label ?? 'Mags');
      // A barrel's heat under the rounds (the carried MG 42, modern-hud.js).
      const heat = $('.hm-heat');
      show(heat, !!a.heat);
      if (a.heat) {
        heat.querySelector('.hm-bar i').style.width = `${(a.heat.meter * 100).toFixed(1)}%`;
        set(heat.querySelector('.hm-lbl'), 'textContent', a.heat.state);
        if (heat.dataset.mode !== a.heat.mode) heat.dataset.mode = a.heat.mode;
      }
    }
  }

  /** Stage px per screen px (ui/stage.js `fitStage`, fill). Local mod
   *  (features/performance-60fps): kept until the window is resized. Read
   *  each frame after the HUD had written its text, `clientWidth` made the
   *  browser lay the page out again every frame. */
  let scaleKept = 0;
  if (typeof addEventListener === 'function') addEventListener('resize', () => { scaleKept = 0; });
  function scale() {
    if (scaleKept && !el.hidden) return scaleKept;
    const w = el.clientWidth || innerWidth, h = el.clientHeight || innerHeight;
    const s = Math.min(w / 1920, h / STAGE_H) || 1;
    if (!el.hidden && el.clientWidth) scaleKept = s;
    return s;
  }

  return {
    el,
    get shown() { return !el.hidden; },
    /** Stage px to screen px. */
    get scale() { return scale(); },
    update(model) {
      if (el.hidden) {
        el.hidden = false;
        if (!fitter) fitter = fitStage(el, stage, { fill: true });
        else fitter.fit();
      }
      update(model);
    },
    hide() { el.hidden = true; },
  };
}
