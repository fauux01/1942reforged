// Local mod (features/multiplayer-options-credits-design): JOIN BY CODE, the
// owner's Figma frame "Multiplayer / Join by code (dialog)" (2026-11-18,
// "Join by code").
//
// A room's code and the player's name, with the room checked as it is typed
// against the room server's own list (`/netcode/rooms`): found (its map, game
// type and players, and whether it is still in its lobby), locked, full, or
// not there. Only a room that is there can be joined: the room server makes
// a room for any code it does not know (create-on-join), so joining a
// mistyped code would quietly start an empty room instead. A link with
// `?join=CODE` (the lobby's invite link) opens this with the code filled in.

import { esc } from './stage.js';
import { ROOM_CODE_RE } from '../netcode.js';

const ARROW = '<svg class="ui-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16M14 6l6 6-6 6"/></svg>';
const CHECK_MS = 250;

/** The room `code` names in `rooms`: the exact code, else the one that
 *  differs only in case (codes are case-sensitive on the server, people
 *  typing them are not). */
export function findRoom(rooms, code) {
  const want = String(code ?? '').trim();
  if (!want) return null;
  return rooms.find(r => r.code === want)
    ?? rooms.find(r => String(r.code).toLowerCase() === want.toLowerCase()) ?? null;
}

/** What the dialog says about `code`, given the server's list (`rooms`, null
 *  when there is no room server): `{ state, room }`, state one of `empty`,
 *  `bad`, `offline`, `missing`, `locked`, `full`, `found`. */
export function codeState(code, rooms) {
  const text = String(code ?? '').trim();
  if (!text) return { state: 'empty', room: null };
  if (!ROOM_CODE_RE.test(text)) return { state: 'bad', room: null };
  if (rooms == null) return { state: 'offline', room: null };
  const room = findRoom(rooms, text);
  if (!room) return { state: 'missing', room: null };
  if (room.locked) return { state: 'locked', room };
  if (room.max && room.players >= room.max) return { state: 'full', room };
  return { state: 'found', room };
}

/**
 * @param {HTMLElement} host
 * @param {object} o
 * @param {() => Promise<object[]|null>} o.fetchRooms   the server's rooms, or null with none
 * @param {(room: object, name: string) => void} o.onJoin
 * @param {() => string} o.getName
 * @param {(name: string) => void} o.setName
 * @param {(level: string) => string} o.titleOf
 * @param {(mode: string) => string} o.modeWords
 */
export function createJoinCodeDialog(host, { fetchRooms, onJoin, getName, setName, titleOf, modeWords }) {
  const modal = document.createElement('div');
  modal.className = 'ui-modal jc-modal';
  modal.hidden = true;
  modal.innerHTML = `
    <div class="ui-dialog jc-dialog" role="dialog" aria-modal="true" aria-labelledby="jc-title">
      <div class="ui-kicker">Join by code</div>
      <h2 id="jc-title">Join a room with its code</h2>
      <p>Codes are 3 to 24 letters, numbers, - or _. A friend's invite link opens this with the code filled in.</p>
      <label class="mp-field jc-code"><small>Room code</small>
        <input type="text" maxlength="24" spellcheck="false" autocomplete="off" autocapitalize="characters"></label>
      <label class="mp-field jc-name"><small>Your name</small>
        <input type="text" maxlength="32" spellcheck="false" autocomplete="off"></label>
      <div class="jc-status" role="status" aria-live="polite"></div>
      <div class="jc-actions">
        <button type="button" class="ui-btn3" data-act="cancel">Cancel</button>
        <button type="button" class="ui-primary jc-go" data-act="join" disabled><span>Join room</span>${ARROW}</button>
      </div>
    </div>`;
  host.append(modal);
  const $ = sel => modal.querySelector(sel);
  const codeIn = $('.jc-code input');
  const nameIn = $('.jc-name input');
  const status = $('.jc-status');
  const go = $('.jc-go');
  let current = { state: 'empty', room: null };
  let timer = null;
  let asked = 0;

  function paint() {
    const { state, room } = current;
    const code = codeIn.value.trim();
    const where = room ? [titleOf(room.level), modeWords(room.mode), `${room.players ?? 0} / ${room.max || '?'}`].join('  ·  ') : '';
    const words = {
      empty: '',
      bad: 'Room codes are 3 to 24 letters, numbers, - or _.',
      checking: 'Looking for the room…',
      offline: 'This page has no room server behind it. Open the host\'s address on the LAN tab first.',
      missing: `No room called ${code} here. Check the code, or make the room from Create game.`,
      locked: `Room ${room?.code ?? code} is locked by its host. Try again later.`,
      full: `Room ${room?.code ?? code} is full.`,
      found: `Room found: ${room?.code ?? ''}  ·  ${where}${room?.lobby ? '  ·  in its lobby' : ''}`,
    };
    status.textContent = words[state] ?? '';
    status.dataset.tone = state === 'found' ? 'ok' : (state === 'empty' || state === 'checking' ? '' : 'error');
    status.hidden = !status.textContent;
    go.disabled = state !== 'found' || !nameIn.value.trim();
  }

  async function check() {
    const mine = ++asked;
    const text = codeIn.value.trim();
    const quick = codeState(text, []);
    if (quick.state === 'empty' || quick.state === 'bad') { current = quick; paint(); return; }
    current = { state: 'checking', room: null };
    paint();
    let rooms = null;
    try { rooms = await fetchRooms(); } catch { rooms = null; }
    if (mine !== asked) return;
    current = codeState(text, rooms);
    paint();
  }
  const soon = () => { clearTimeout(timer); timer = setTimeout(check, CHECK_MS); };

  codeIn.addEventListener('input', () => {
    // Letters as capitals, the way the frame shows a code (the room is found
    // whatever the case).
    const at = codeIn.selectionStart;
    codeIn.value = codeIn.value.toUpperCase();
    try { codeIn.setSelectionRange(at, at); } catch { /* not a text field */ }
    soon();
  });
  nameIn.addEventListener('input', paint);
  nameIn.addEventListener('change', () => setName(nameIn.value));

  function join() {
    if (current.state !== 'found' || !nameIn.value.trim()) return;
    setName(nameIn.value);
    onJoin(current.room, nameIn.value.trim());
  }
  modal.addEventListener('click', event => {
    const act = event.target.closest('[data-act]')?.dataset.act;
    if (act === 'cancel' || event.target === modal) close();
    if (act === 'join') join();
  });
  modal.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) { event.preventDefault(); join(); }
  });
  modal.addEventListener('pointerdown', event => event.stopPropagation());

  function open(code = '') {
    codeIn.value = String(code ?? '').toUpperCase();
    nameIn.value = getName();
    modal.hidden = false;
    current = { state: 'empty', room: null };
    paint();
    if (codeIn.value) { check(); nameIn.focus(); nameIn.select(); } else codeIn.focus();
  }
  function close() {
    clearTimeout(timer);
    asked++;
    modal.hidden = true;
  }

  return {
    open,
    close,
    get isOpen() { return !modal.hidden; },
    get state() { return current.state; },
    el: modal,
  };
}
