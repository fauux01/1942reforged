// Local mod (features/multiplayer-options-credits-design): MULTIPLAYER in the
// new front end, the owner's Figma frames "Multiplayer / Server browser",
// "LAN" and "Create game" (2026-11-17, "LAN screens").
//
// What a LAN game is today (features/lan-multiplayer): `lan_game.py` serves
// the pages and runs a room server on the host computer. A room is a code;
// the first player to name a code the server does not have makes the room
// on the level (and game type) the link names, and everyone who opens the
// same code joins it. Joining is a navigation to `map.html?room=&name=&map=`,
// as the game's own MULTIPLAY screen does it (`play/multiplay.js` `join`,
// `play/create-game.js` `createRoom`). A room made here waits in its lobby
// (`ui/lobby-modern.js`) until the host starts the battle; a room joined
// after that is joined mid-battle.
//
// SERVER BROWSER is the preview state until online servers exist. LAN lists
// the rooms of the room server behind this page (`/netcode/rooms`, polled),
// opens another computer's page by its address, and shows the address to
// share (`/netcode/info`). CREATE GAME picks the level, the game type and the
// code. With no room server behind the page, LAN and CREATE GAME say how to
// start one.

import { esc, fitStage, useTheme } from './stage.js';
import { LOGO_URL, LOGO_ALT, levelCopy, titleCase } from './map-copy.js';
import { createFanNotice, createRightsDialog } from './fan-notice.js';
import { createLobby } from '../play/lobby.js';
import { gameTypes } from '../game-modes.js';
import { ROOM_CODE_RE } from '../netcode.js';
import { NAME_KEY } from './options-modern.js';
import { createMessageDialog } from './room-message.js';
import { createJoinCodeDialog } from './join-code.js';
import { addPhoneBar } from './phone-bar.js';

const ARROW = '<svg class="ui-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16M14 6l6 6-6 6"/></svg>';
const storage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const MODE_WORDS = { conquest: 'Conquest', ctf: 'Capture the flag', tdm: 'Team deathmatch', coop: 'Co-op', singleplayer: 'Co-op', objectivemode: 'Objective' };
export const modeWords = m => MODE_WORDS[String(m ?? '').toLowerCase()] ?? (m ? String(m) : 'Conquest');
const MODE_ABOUT = {
  conquest: 'Hold the flags. A side loses tickets while the enemy holds more of them, and for every soldier it loses. The multiplayer vehicle layout.',
  ctf: 'Take the enemy\'s flag to your own base.',
  tdm: 'No flags: the side that runs the other out of tickets wins.',
  coop: 'Play together against bots, with the single-player vehicle layout, as the original game did.',
};
const newCode = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');

/**
 * @param {object} o
 * @param {HTMLElement} o.host
 * @param {(id: string) => void} o.onTab   the front end's tab switch
 * @param {() => object[]} o.levels        the levels a room can be made on
 * @param {string} [o.root]                the viewer root from this page
 */
export function createMultiplayerScreen({ host, onTab, levels, root = '../' }) {
  useTheme();
  const el = document.createElement('div');
  el.className = 'ui-screen m-screen mp-screen';
  el.hidden = true;
  el.tabIndex = 0;
  el.setAttribute('aria-label', 'Multiplayer');
  el.innerHTML = `
    <div class="m-bg"><video muted loop playsinline preload="auto" aria-hidden="true"></video></div>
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
        <span class="m-sound-slot"></span>
      </nav>
      <div class="ui-rule m-divider"></div>
      <nav class="op-tabs" aria-label="Multiplayer">
        <button type="button" data-sec="browser">Server browser</button>
        <button type="button" data-sec="lan">LAN</button>
        <button type="button" data-sec="create">Create game</button>
      </nav>
      <button type="button" class="ui-btn3 mp-joincode">Join by code</button>
      <div class="mp-body"></div>
    </div>`;
  host.append(el);
  const $ = sel => el.querySelector(sel);
  const stage = $('.ui-stage');
  fitStage(el, stage, { phone: true });
  const rights = createRightsDialog(el);
  // Local mod (`ui/phone-bar.js`): the top bar on a phone held sideways.
  addPhoneBar(el, { onTab, current: 'multiplay', openRights: () => rights.open() });
  stage.append(createFanNotice({ onContact: () => rights.open() }));
  const video = $('.m-bg video');
  video.src = `${root}maps/_shared/movies/background.webm`;
  const body = $('.mp-body');

  let section = 'lan';
  let selectedRoom = null;
  let info = null;            // `/netcode/info`, once the server answers
  const create = { level: null, types: [], type: 0, code: newCode() };
  const reports = new Map();
  let joinAddress = '';
  try { joinAddress = storage()?.getItem('bf42-lan-last-host') || ''; } catch { /* none */ }

  const vanilla = () => (levels() || []).filter(l => !l.mod);
  const levelOf = name => vanilla().find(l => [l.dir, l.map].some(x => x && String(x).toLowerCase() === String(name).toLowerCase()));
  const nice = l => titleCase(l?.title ?? '');
  const titleOf = name => (levelOf(name) ? nice(levelOf(name)) : titleCase(String(name ?? '').replace(/_/g, ' ')));

  let lastOnline = null;
  const lobby = createLobby({ onPolled: () => {
    if (el.hidden) return;
    // The server's coming or going changes the side panel too.
    if (online() !== lastOnline) { lastOnline = online(); if (section !== 'browser') render(); if (lastOnline) readInfo(); }
    else refreshRooms();
  } });
  const online = () => lobby.online();

  function playerName() {
    try { return storage()?.getItem(NAME_KEY) || 'Player'; } catch { return 'Player'; }
  }
  function setName(n) {
    const name = String(n || '').trim().slice(0, 32);
    try { if (name) storage()?.setItem(NAME_KEY, name); } catch { /* none */ }
  }
  function go(args) { location.assign(`${root}map.html?${new URLSearchParams(args)}`); }
  function joinRoom(room, name = playerName()) {
    if (!room) return;
    const args = { room: room.code, name };
    if (room.level) args.map = room.level;
    go(args);
  }

  // ------------------------------------------------------------- sections --
  function browserSection() {
    return `<div class="mp-banner"><b>Preview</b><span>Online servers are not live yet: they need the project's own domain and a host.
      Until then, play with friends over LAN.</span><button type="button" class="ui-btn3" data-act="to-lan">Go to LAN</button></div>`;
  }

  function lanSection() {
    const shareHost = info?.addresses?.[0] && /^(localhost|127\.|\[::1\])/.test(location.hostname)
      ? `${info.addresses[0]}${location.port ? `:${location.port}` : ''}` : location.host;
    const shareUrl = `http://${shareHost}`;
    return `
      <div class="mp-left">
        <div class="ui-panel mp-card">
          <small class="mp-kicker">Join a game on your network</small>
          <p>Type the address the host sees on their screen, or open the link they sent you.</p>
          <div class="mp-fields">
            <label class="mp-field mp-grow"><small>Host address</small><input type="text" data-in="address" value="${esc(joinAddress)}" placeholder="192.168.1.20:5280" spellcheck="false"></label>
            <label class="mp-field"><small>Your name</small><input type="text" data-in="name" value="${esc(playerName())}" maxlength="32" spellcheck="false"></label>
            <button type="button" class="ui-btn2" data-act="open-host">Connect</button>
          </div>
        </div>
        <div class="mp-rooms-head"><h2>${online() ? 'Rooms on this computer' : 'No room server here'}</h2><small>${online() ? 'Checked every 3 s' : ''}</small></div>
        <div class="mp-rooms"></div>
        <div class="mp-actions"><button type="button" class="ui-primary mp-join" data-act="join" disabled><span>Join room</span>${ARROW}</button></div>
      </div>
      <aside class="ui-panel mp-side">
        <div class="mp-status" data-on="${online()}"><i></i>${online() ? 'Room server running on this computer' : 'No room server on this page'}</div>
        <h2>Host a LAN game</h2>
        ${online() ? `
        <ol class="mp-steps">
          <li><b>Share this address</b><span>Everyone on the same Wi-Fi or cable network can join with it.</span></li>
          <li><b>Pick the map and rules</b><span>Create game makes the room and takes you into it.</span></li>
          <li><b>Friends join the room</b><span>From their LAN tab, or with the link you send.</span></li>
        </ol>
        <div class="mp-share"><span>${esc(shareUrl)}</span><button type="button" class="ui-btn3" data-act="copy" data-url="${esc(shareUrl)}">Copy link</button></div>
        <p class="mp-note">The first time, macOS asks to let the game accept incoming connections. Say Allow on the host computer.</p>
        <button type="button" class="ui-primary mp-side-go" data-act="to-create"><span>Create LAN game</span>${ARROW}</button>` : `
        <p class="mp-note">To host, start the LAN game on this computer (in tools/bf1942-models: <code>python3 lan_game.py</code>) and open the address it prints. To join, type the host's address on the left.</p>`}
      </aside>`;
  }

  function createSection() {
    const list = vanilla();
    if (!create.level && list.length) create.level = levelOf('berlin') ?? list[0];
    const lv = create.level;
    const copy = lv ? levelCopy(lv.dir || lv.map) : null;
    const types = create.types.length ? create.types : [{ name: 'Conquest', mode: 'Conquest' }];
    const t = types[create.type] ?? types[0];
    const key = String(t.name).toLowerCase();
    return `
      <div class="mp-maps" role="listbox" aria-label="Battlefields">
        ${list.map((l, i) => `<button type="button" class="mp-map" data-level="${i}" aria-selected="${l === lv}">${esc(nice(l))}${l === lv ? '<small>Selected</small>' : ''}</button>`).join('')}
      </div>
      <div class="mp-mid">
        <div class="mp-preview"><img alt="" src="${esc(copy?.art ?? '')}"><div class="mp-ident"><div class="ui-kicker">${esc([copy?.place, copy?.year].filter(Boolean).join('  /  '))}</div><h1>${esc(nice(lv))}</h1><p>${esc(copy?.tagline ?? '')}</p></div></div>
        <small class="mp-kicker mp-muted">Game type</small>
        <div class="mp-seg">${types.map((x, i) => `<button type="button" data-type="${i}" aria-pressed="${i === create.type}">${esc(modeWords(x.name))}</button>`).join('')}</div>
        <p class="mp-desc">${esc(MODE_ABOUT[key] ?? MODE_ABOUT[String(t.mode).toLowerCase()] ?? '')}</p>
      </div>
      <aside class="ui-panel mp-side mp-settings">
        <label class="mp-field"><small>Room code</small><input type="text" data-in="code" value="${esc(create.code)}" maxlength="24" spellcheck="false"></label>
        <p class="mp-note">Letters, numbers, - and _, 3 to 24 of them. Friends join with it.</p>
        <label class="mp-field"><small>Your name</small><input type="text" data-in="name" value="${esc(playerName())}" maxlength="32" spellcheck="false"></label>
        <p class="mp-note">${online() ? 'Who can join: anyone on your network. Online play comes later.' : 'No room server runs behind this page, so no room can be made here. Start the LAN game on this computer first.'}</p>
        <button type="button" class="ui-primary mp-side-go" data-act="create" ${online() ? '' : 'disabled'}><span>Create game</span>${ARROW}</button>
      </aside>`;
  }

  function refreshRooms() {
    if (section !== 'lan') return;
    const box = body.querySelector('.mp-rooms');
    if (!box) return;
    const rooms = lobby.rooms;
    if (selectedRoom && !rooms.some(r => r.code === selectedRoom)) selectedRoom = null;
    if (!selectedRoom && rooms.length) selectedRoom = rooms[0].code;
    box.innerHTML = rooms.length
      ? `<div class="mp-room mp-room-head"><span>Room</span><span>Map</span><span>Game type</span><span>Players</span></div>`
        + rooms.map(r => `<button type="button" class="mp-room" data-code="${esc(r.code)}" aria-selected="${r.code === selectedRoom}">
          <span>${esc(r.code)}${r.lobby ? ' <i class="mp-tag">Lobby</i>' : ''}${r.locked ? ' <i class="mp-tag">Locked</i>' : ''}</span><span>${esc(titleOf(r.level))}</span><span>${esc(modeWords(r.mode))}</span><span class="${r.max && r.players >= r.max ? 'mp-full' : ''}">${r.players ?? 0} / ${r.max || '?'}</span></button>`).join('')
      : `<p class="mp-empty">${online() ? 'No rooms yet. Make one with Create game, or wait for a friend to make theirs.' : 'This page has no room server behind it, so there are no rooms to list. Connect to a host above, or start the LAN game here.'}</p>`;
    const join = body.querySelector('.mp-join');
    if (join) {
      join.disabled = !selectedRoom;
      join.querySelector('span').textContent = selectedRoom ? `Join room ${selectedRoom}` : 'Join room';
    }
    const head = body.querySelector('.mp-rooms-head h2');
    if (head) head.textContent = online() ? 'Rooms on this computer' : 'No room server here';
  }

  function loadTypes() {
    const lv = create.level;
    if (!lv) return;
    const url = `${root}maps/${lv.report || `${lv.dir || String(lv.map).toLowerCase()}/scene.json`}`;
    if (!reports.has(url)) reports.set(url, fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null));
    reports.get(url).then(report => {
      if (create.level !== lv) return;
      const types = gameTypes(report);
      const first = report?.gameplayMode ? types.findIndex(t => String(t.mode).toLowerCase() === String(report.gameplayMode).toLowerCase()) : -1;
      if (first > 0) types.unshift(...types.splice(first, 1));
      create.types = types; create.type = 0;
      if (section === 'create') render();
    });
  }

  function render() {
    for (const b of el.querySelectorAll('.op-tabs button')) {
      if (b.dataset.sec === section) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
    body.dataset.sec = section;
    body.innerHTML = section === 'browser' ? browserSection() : section === 'lan' ? lanSection() : createSection();
    if (section === 'lan') refreshRooms();
  }

  // ---------------------------------------------------------------- input --
  body.addEventListener('click', event => {
    const t = event.target.closest('button');
    if (!t) return;
    const act = t.dataset.act;
    if (t.dataset.code) { selectedRoom = t.dataset.code; refreshRooms(); return; }
    if (t.dataset.level != null) { create.level = vanilla()[Number(t.dataset.level)]; create.types = []; create.type = 0; render(); loadTypes(); return; }
    if (t.dataset.type != null) { create.type = Number(t.dataset.type); render(); return; }
    if (act === 'to-lan') { section = 'lan'; render(); }
    if (act === 'to-create') { section = 'create'; render(); loadTypes(); }
    if (act === 'join') joinRoom(lobby.rooms.find(r => r.code === selectedRoom));
    if (act === 'copy') navigator.clipboard?.writeText(t.dataset.url).then(() => { t.textContent = 'Copied'; }, () => {});
    if (act === 'open-host') {
      const raw = (body.querySelector('[data-in="address"]')?.value || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      if (!/^[\w.-]+(:\d{2,5})?$/.test(raw)) { body.querySelector('[data-in="address"]')?.focus(); return; }
      const addr = /:\d+$/.test(raw) ? raw : `${raw}:5280`;
      try { storage()?.setItem('bf42-lan-last-host', addr); } catch { /* none */ }
      openHost(addr, t);
    }
    if (act === 'create') {
      const code = (body.querySelector('[data-in="code"]')?.value || '').trim();
      if (!ROOM_CODE_RE.test(code) || !create.level || !online()) { body.querySelector('[data-in="code"]')?.focus(); return; }
      const args = { room: code, name: playerName(), map: create.level.dir || create.level.map };
      const type = create.types[create.type];
      if (type && create.type > 0) args.mode = type.name;
      args.lobby = '1';
      go(args);
    }
  });
  body.addEventListener('change', event => {
    const which = event.target.dataset?.in;
    if (which === 'name') setName(event.target.value);
    if (which === 'address') joinAddress = event.target.value;
    if (which === 'code') create.code = event.target.value.trim();
  });
  body.addEventListener('keydown', event => {
    if (event.target instanceof HTMLInputElement) {
      event.stopPropagation();
      if (event.key === 'Enter') event.target.blur();
    }
  });
  body.addEventListener('dblclick', event => {
    const row = event.target.closest('[data-code]');
    if (row) joinRoom(lobby.rooms.find(r => r.code === row.dataset.code));
  });
  for (const b of el.querySelectorAll('.op-tabs button')) b.addEventListener('click', () => { section = b.dataset.sec; render(); if (section === 'create') loadTypes(); });
  for (const btn of el.querySelectorAll('.m-nav button[data-tab]')) {
    btn.addEventListener('click', () => { if (!btn.disabled && btn.dataset.tab !== 'multiplay') onTab(btn.dataset.tab); });
  }
  el.addEventListener('keydown', event => {
    if (rights.isOpen) { if (event.key === 'Escape') { event.preventDefault(); rights.close(); } return; }
    if (joinCode.isOpen) return;
    if (message.isOpen) { if (event.key === 'Escape') { event.preventDefault(); message.hide(); } return; }
    if (event.key === 'Escape') { event.preventDefault(); onTab('singleplay'); }
  });
  el.addEventListener('pointerdown', event => event.stopPropagation());

  // A host is asked first (its room list, which allows any origin), so an
  // address that does not answer is a message here, not a browser error page.
  const message = createMessageDialog(el);

  // JOIN BY CODE (`ui/join-code.js`): the room checked against a fresh read
  // of the server's list as the code is typed; `?join=CODE` opens it filled.
  const joinCode = createJoinCodeDialog(el, {
    fetchRooms: async () => {
      const r = await fetch('/netcode/rooms', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
      if (!r.ok) return null;
      const rows = (await r.json())?.rooms;
      return Array.isArray(rows) ? rows : null;
    },
    onJoin: (room, name) => joinRoom(room, name),
    getName: playerName,
    setName,
    titleOf,
    modeWords,
  });
  $('.mp-joincode').addEventListener('click', () => joinCode.open());
  let joinParamUsed = false;
  function openJoinParam() {
    if (joinParamUsed) return;
    joinParamUsed = true;
    const code = new URLSearchParams(location.search).get('join');
    if (code) { section = 'lan'; render(); joinCode.open(code); }
  }
  async function openHost(addr, button) {
    const label = button.textContent;
    button.disabled = true; button.textContent = 'Connecting…';
    let ok = false;
    try {
      const r = await fetch(`http://${addr}/netcode/rooms`, { signal: AbortSignal.timeout(4000), cache: 'no-store' });
      ok = r.ok;
    } catch { ok = false; }
    button.disabled = false; button.textContent = label;
    if (ok) { location.assign(`http://${addr}/play/index.html?tab=multiplay`); return; }
    message.show('unreachable', { host: addr }, {
      retry: () => { message.hide(); openHost(addr, button); },
      back: () => message.hide(),
      escape: () => message.hide(),
    });
  }

  async function readInfo() {
    try { const r = await fetch('/netcode/info'); info = r.ok ? await r.json() : null; } catch { info = null; }
    if (!el.hidden && section === 'lan') render();
  }

  return {
    el,
    lobby,
    get section() { return section; },
    show(sec) { if (sec) section = sec; render(); },
    joinCode,
    get hidden() { return el.hidden; },
    set hidden(on) {
      el.hidden = on;
      const slot = el.querySelector('.m-sound-slot');
      if (on) {
        lobby.stop(); video.pause?.();
        const btn = slot.querySelector('.ld-mute-btn'); if (btn) document.body.append(btn);
        return;
      }
      lobby.start(); readInfo(); render(); if (section === 'create') loadTypes();
      openJoinParam();
      video.play?.().catch(() => {});
      let tries = 0;
      const take = () => {
        if (el.hidden) return;
        const btn = document.querySelector('.ld-mute-btn');
        if (btn) { if (btn.parentElement !== slot) slot.append(btn); return; }
        if (++tries < 16) setTimeout(take, 250);
      };
      take();
    },
    focus() { el.focus(); },
  };
}
