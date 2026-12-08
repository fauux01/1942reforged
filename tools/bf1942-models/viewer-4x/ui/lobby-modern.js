// Local mod (features/multiplayer-options-credits-design): a LAN room's
// lobby, the owner's Figma frame "Multiplayer / Lobby (host)" (2026-11-18,
// "Lobby").
//
// A room made from CREATE GAME waits here (server/room.mjs `lobby`: the round
// frozen, nobody deploys) while the level loads behind it. Each side lists its
// players with HOST and READY; anyone may switch side (half the room each at
// most) and say they are ready; the room chat runs down the map card; the
// host starts the battle whenever he likes, and everyone goes to the spawn
// screen, or to the loading screen if their level is still on its way. The
// state and the actions are `net-room.js`'s `window.bf42Room`.
//
// Not drawn from the frame: the kit and ping columns (a LAN room knows
// neither before the battle) and the bots that fill a side (a LAN room has
// none). The nav along the top leaves the room for that screen.

import { fitStage, useTheme, esc } from './stage.js';
import { ALLIED, AXIS, LOGO_URL, LOGO_ALT, levelCopy, nationInfo, titleCase } from './map-copy.js';
import { createFanNotice, createRightsDialog } from './fan-notice.js';
import { modeWords } from './multiplayer-modern.js';
import { addPhoneBar } from './phone-bar.js';

const ARROW = '<svg class="ui-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16M14 6l6 6-6 6"/></svg>';
const LOG_MAX = 80;

/** The level's two nations from its pack's menu list (`menu-levels.json`),
 *  as the singleplayer menu reads them. */
async function nationsFor(level, mod) {
  const base = !mod || mod === 'bf1942' ? 'maps/_shared' : `maps/mods/${mod}/_shared`;
  try {
    const list = await fetch(`${base}/hud/menu/menu-levels.json`).then(r => (r.ok ? r.json() : null));
    const rows = Array.isArray(list) ? list : (list?.levels ?? Object.values(list ?? {}).find(Array.isArray) ?? []);
    const row = rows.find(r => String(r?.dir ?? r?.level ?? '').toLowerCase() === String(level ?? '').toLowerCase());
    return { [AXIS]: row?.axis?.nation ?? null, [ALLIED]: row?.allied?.nation ?? null };
  } catch {
    return { [AXIS]: null, [ALLIED]: null };
  }
}

/**
 * @param {object} o
 * @param {object} o.room           `window.bf42Room`
 * @param {HTMLElement} [o.host]
 */
export function createLobbyScreen({ room, host = document.body }) {
  useTheme();
  const el = document.createElement('div');
  el.className = 'ui-screen m-screen lb-screen';
  el.tabIndex = 0;
  el.setAttribute('aria-label', 'Room lobby');
  el.innerHTML = `
    <div class="ui-stage">
      <img class="ui-logo m-logo" alt="${LOGO_ALT}" src="${LOGO_URL}">
      <nav class="m-nav m-nav-main" aria-label="Game modes">
        <button type="button" data-tab="singleplay">Singleplayer</button>
        <button type="button" data-tab="multiplay" aria-current="page">Multiplayer</button>
      </nav>
      <nav class="m-nav m-nav-util" aria-label="More">
        <button type="button" data-tab="options">Options</button>
        <button type="button" data-tab="replay">Replay</button>
        <button type="button" data-tab="credits">Credits</button>
      </nav>
      <div class="ui-rule m-divider"></div>
      <header class="lb-head">
        <h1 class="lb-title"></h1>
        <span class="lb-chip"><small>Room code</small><b class="lb-code"></b></span>
        <span class="lb-chip lb-where" hidden><small>On LAN</small><b></b></span>
        <button type="button" class="ui-btn3 lb-invite">Copy invite link</button>
      </header>
      <section class="lb-side" data-team="${ALLIED}"></section>
      <section class="lb-side" data-team="${AXIS}"></section>
      <button type="button" class="ui-btn2 lb-switch">Switch side</button>
      <aside class="ui-panel lb-card">
        <img class="lb-art" alt="">
        <div class="lb-ident"><h2></h2><p></p></div>
        <div class="lb-chat">
          <div class="ui-kicker">Room chat</div>
          <div class="lb-log" role="log" aria-live="polite"></div>
          <label class="lb-say"><span class="ui-kicker">Say</span>
            <input type="text" maxlength="120" placeholder="Type a message, Enter to send" autocomplete="off"></label>
        </div>
      </aside>
      <div class="lb-foot">
        <button type="button" class="ui-btn3 lb-leave">Leave room</button>
        <p class="lb-status" role="status"></p>
      </div>
      <button type="button" class="ui-primary lb-go"><span></span>${ARROW}</button>
    </div>`;
  host.append(el);
  const $ = sel => el.querySelector(sel);
  const stage = $('.ui-stage');
  fitStage(el, stage, { phone: true });
  const rights = createRightsDialog(el);
  // Local mod (`ui/phone-bar.js`): the top bar on a phone held sideways.
  addPhoneBar(el, { onTab: tab => room.leave(tab), current: 'multiplay', openRights: () => rights.open() });
  stage.append(createFanNotice({ onContact: () => rights.open() }));

  // The page under the lobby must not hear its keys (the console, the
  // Escape menu, movement): they stop here.
  for (const type of ['keydown', 'keyup', 'keypress']) el.addEventListener(type, e => e.stopPropagation());
  el.addEventListener('keydown', e => {
    if (rights.isOpen) { if (e.key === 'Escape') rights.close(); return; }
    if (e.key === 'Enter' && e.target === say) { e.preventDefault(); send(); }
  });
  try { document.exitPointerLock?.(); } catch { /* not locked */ }

  let nations = { [AXIS]: null, [ALLIED]: null };
  const log = [];
  const say = $('.lb-say input');
  const leaveTo = tab => room.leave(tab);
  for (const btn of el.querySelectorAll('.m-nav button[data-tab]')) {
    btn.addEventListener('click', () => { if (btn.dataset.tab !== 'multiplay') leaveTo(btn.dataset.tab); });
  }
  $('.lb-leave').addEventListener('click', () => room.leave());
  $('.lb-switch').addEventListener('click', () => room.switchSide());
  $('.lb-go').addEventListener('click', () => {
    if (room.isHost) room.start();
    else room.setReady(!room.players().find(p => p.self)?.ready);
  });

  // The address a friend's browser can reach: the Mac's LAN address when this
  // page is on localhost (`/netcode/info`), else the page's own host.
  let shareHost = location.host;
  fetch('/netcode/info').then(r => (r.ok ? r.json() : null)).then(info => {
    const lan = info?.addresses?.[0];
    if (lan && /^(localhost|127\.|\[::1\])/.test(location.hostname)) shareHost = `${lan}${location.port ? `:${location.port}` : ''}`;
    const where = $('.lb-where');
    where.hidden = false;
    where.querySelector('b').textContent = shareHost;
  }).catch(() => {});
  // The invite opens MULTIPLAYER's JOIN BY CODE with the code filled in
  // (`ui/join-code.js`), so a friend picks a name before joining.
  const inviteUrl = () => {
    const dir = location.pathname.replace(/[^/]*$/, '');
    const q = new URLSearchParams({ tab: 'multiplay', join: room.code });
    return `${location.protocol}//${shareHost}${dir}play/index.html?${q}`;
  };
  $('.lb-invite').addEventListener('click', async () => {
    const btn = $('.lb-invite');
    try { await navigator.clipboard.writeText(inviteUrl()); btn.textContent = 'Link copied'; }
    catch { btn.textContent = 'Copy failed'; }
    setTimeout(() => { btn.textContent = 'Copy invite link'; }, 1800);
  });

  function send() {
    if (room.chat(say.value)) say.value = '';
  }
  function addLine(line) {
    log.push(line);
    if (log.length > LOG_MAX) log.shift();
    const box = $('.lb-log');
    const p = document.createElement('p');
    if (line.kind === 'chat') p.innerHTML = `<b>${esc(line.name || 'Player')}:</b> ${esc(line.text)}`;
    else { p.className = 'lb-event'; p.textContent = line.text; }
    box.append(p);
    while (box.children.length > LOG_MAX) box.firstChild.remove();
    box.scrollTop = box.scrollHeight;
  }
  window.addEventListener('bf42:roomline', e => { if (e.detail) addLine(e.detail); });

  function sideHtml(team, players) {
    const info = nationInfo(nations[team], team);
    const mine = players.filter(p => p.team === team);
    const rows = mine.map(p => `
      <li class="lb-row${p.self ? ' lb-self' : ''}">
        <span class="lb-name">${esc(p.name || `Player ${p.slot}`)}</span>
        ${p.host ? '<span class="rh-badge">Host</span>' : ''}${p.self ? '<span class="rh-badge rh-you">You</span>' : ''}
        <span class="lb-ready" data-on="${p.ready || p.host}">${p.ready || p.host ? 'Ready' : 'Not ready'}</span>
      </li>`).join('');
    return `
      <div class="lb-banner">${info.flag ? `<img alt="" src="${esc(info.flag)}">` : ''}
        <div class="lb-banner-copy"><div class="ui-kicker">${team === AXIS ? 'Axis' : 'Allies'}</div><h2>${esc(info.name)}</h2></div>
        <span class="lb-count">${mine.length} ${mine.length === 1 ? 'player' : 'players'}</span></div>
      <ol class="lb-list">${rows}</ol>
      ${mine.length ? '' : '<p class="lb-empty">Nobody on this side yet</p>'}`;
  }

  function render() {
    if (!room.active) return;
    const players = room.players();
    $('.lb-title').textContent = `Room ${room.code}`;
    $('.lb-code').textContent = room.code;
    for (const side of el.querySelectorAll('.lb-side')) side.innerHTML = sideHtml(Number(side.dataset.team), players);
    const copy = levelCopy(room.level, nations);
    const art = $('.lb-art');
    if (art.getAttribute('src') !== copy.preview) art.src = copy.preview;
    $('.lb-ident h2').textContent = titleCase(String(room.level ?? '').replace(/_/g, ' '));
    $('.lb-ident p').textContent = [modeWords(room.mode), [copy.place, copy.year].filter(Boolean).join(', '), 'up to 16 players']
      .filter(Boolean).join('  ·  ');
    const other = room.team === AXIS ? ALLIED : AXIS;
    const full = players.filter(p => p.team === other).length >= 8;
    const sw = $('.lb-switch');
    sw.disabled = full;
    sw.textContent = `Switch to ${nationInfo(nations[other], other).name}`;
    const waiting = players.filter(p => !p.ready && !p.host).length;
    const me = players.find(p => p.self);
    const go = $('.lb-go');
    if (room.isHost) {
      go.querySelector('span').textContent = 'Start battle';
      go.setAttribute('aria-pressed', 'false');
      $('.lb-status').textContent = waiting
        ? `Waiting for ${waiting} ${waiting === 1 ? 'player' : 'players'} to be ready. You can start now; the rest join on the loading screen.`
        : (players.length > 1 ? 'Everyone is ready.' : 'You can start alone, or wait for friends to join with the invite link.');
    } else {
      go.querySelector('span').textContent = me?.ready ? 'Not ready' : 'Ready';
      go.setAttribute('aria-pressed', String(!!me?.ready));
      const hostName = players.find(p => p.host)?.name ?? 'The host';
      $('.lb-status').textContent = me?.ready
        ? `You are ready. Waiting for ${hostName} to start the battle.`
        : `${hostName} starts the battle. Say you are ready so they know.`;
    }
  }

  function close() {
    el.classList.add('lb-leaving');
    setTimeout(() => el.remove(), 260);
  }
  window.addEventListener('bf42:room', () => {
    if (!el.isConnected) return;
    if (!room.lobby) { close(); return; }
    render();
  });
  nationsFor(room.level, room.mod).then(n => { nations = n; render(); });
  addLine({ kind: 'event', text: room.isHost ? 'You made the room. Share the invite link, then start the battle.' : `You joined room ${room.code}.` });
  render();
  el.focus();

  return {
    el,
    render,
    close,
    get open() { return el.isConnected; },
  };
}
