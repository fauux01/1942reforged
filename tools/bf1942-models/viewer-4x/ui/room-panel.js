// Local mod (features/multiplayer-options-credits-design): the room menu of a
// LAN battle, the owner's Figma frame "In battle / Host menu (Esc)"
// (2026-11-18, "Host menu").
//
// Over a LAN room the Escape menu is this: the players in the room and the
// room itself, with RESUME, OPTIONS and a way out along the foot. The host
// (the first player in, `server/room.mjs`) can remove a player, lock the
// room, end the round now, restart it, and close the room for everyone;
// everyone else sees the same panels without the controls. The state and
// the actions are `net-room.js`'s `window.bf42Room`; `bf42:room` says when
// they change.
//
// Not drawn from the frame: its ping column (the room server measures no
// per-player ping) and its "Bots fill empty slots" (a LAN room has no bots).
// "Next battlefield" is the vote every room already holds at a round's end.

import { esc } from './stage.js';
import { titleCase } from './map-copy.js';

const SIDE = { 1: 'Axis', 2: 'Allies' };
const ARROW = '<svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><path d="M1 7h15M10 1l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

/**
 * @param {object} o
 * @param {HTMLElement} o.host      the menu's `.ui-stage` (1920 x 1080)
 * @param {HTMLElement} o.screen    the menu's element (gets `m-in-room` while up)
 * @param {() => void} o.onResume
 * @param {() => void} o.onOptions
 * @param {() => void} o.onLeave    back to the front end
 * @param {object} [o.room]         the room API (`window.bf42Room` by default)
 */
export function createRoomPanel({ host, screen, onResume, onOptions, onLeave, room = null }) {
  const api = () => room ?? window.bf42Room ?? null;
  const el = document.createElement('div');
  el.className = 'rh-root';
  el.hidden = true;
  el.innerHTML = `
    <section class="ui-panel rh-players" aria-labelledby="rh-players-title">
      <div class="ui-kicker rh-kicker"></div>
      <h2 id="rh-players-title">Players</h2>
      <ol class="rh-list"></ol>
    </section>
    <section class="ui-panel rh-room" aria-label="Room">
      <div class="ui-kicker">Room</div>
      <div class="rh-line"><span>Battlefield</span><b class="rh-level"></b></div>
      <div class="rh-line"><span>Next battlefield</span><b>Vote at round end</b></div>
      <div class="rh-line rh-lock-line">
        <span>Lock the room<small>Nobody new can join</small></span>
        <button type="button" class="op-switch rh-lock" role="switch" aria-checked="false" aria-label="Lock the room"><i></i></button>
      </div>
      <div class="rh-acts">
        <button type="button" class="ui-btn2 rh-end">End round now</button>
        <button type="button" class="ui-btn2 rh-restart">Restart round</button>
      </div>
      <p class="rh-note"></p>
    </section>
    <div class="rh-foot">
      <button type="button" class="ui-primary rh-resume"><span>Resume</span>${ARROW}</button>
      <button type="button" class="ui-btn3 rh-options">Options</button>
      <button type="button" class="ui-btn3 rh-leave"></button>
    </div>
    <div class="rh-confirm" hidden>
      <div class="ui-dialog rh-confirm-box" role="alertdialog" aria-modal="true" aria-labelledby="rh-confirm-title">
        <h2 id="rh-confirm-title"></h2><p></p>
        <div class="rh-confirm-acts">
          <button type="button" class="ui-btn2" data-act="yes"></button>
          <button type="button" class="ui-btn3" data-act="no">Cancel</button>
        </div>
      </div>
    </div>`;
  host.append(el);
  const $ = sel => el.querySelector(sel);
  const confirmEl = $('.rh-confirm');
  let confirmYes = null;

  function ask(title, body, yes, run) {
    confirmEl.querySelector('h2').textContent = title;
    confirmEl.querySelector('p').textContent = body;
    confirmEl.querySelector('[data-act="yes"]').textContent = yes;
    confirmYes = run;
    confirmEl.hidden = false;
    confirmEl.querySelector('[data-act="no"]').focus();
  }
  const closeAsk = () => { confirmEl.hidden = true; confirmYes = null; };
  confirmEl.addEventListener('click', event => {
    const act = event.target.closest('[data-act]')?.dataset.act;
    if (act === 'yes') { const run = confirmYes; closeAsk(); run?.(); }
    else if (act === 'no' || event.target === confirmEl) closeAsk();
  });

  function render() {
    const r = api();
    if (!r?.active) return;
    const host_ = r.isHost;
    const players = r.players();
    const hostRow = players.find(p => p.host);
    $('.rh-kicker').textContent = [r.code, host_ ? 'You are the host' : (hostRow ? `Host: ${hostRow.name}` : null)]
      .filter(Boolean).join('  ·  ');
    $('.rh-list').innerHTML = players.map(p => `
      <li class="rh-row" data-slot="${p.slot}" data-team="${p.team}">
        <span class="rh-name">${esc(p.name || `Player ${p.slot}`)}</span>
        ${p.host ? '<span class="rh-badge">Host</span>' : ''}${p.self ? '<span class="rh-badge rh-you">You</span>' : ''}
        <span class="rh-side">${SIDE[p.team] ?? ''}</span>
        ${host_ && !p.self ? `<button type="button" class="ui-btn3 rh-kick" data-slot="${p.slot}">Remove</button>` : ''}
      </li>`).join('');
    $('.rh-level').textContent = titleCase(String(r.level ?? '').replace(/_/g, ' '));
    const lock = $('.rh-lock');
    lock.setAttribute('aria-checked', String(!!r.locked));
    lock.disabled = !host_;
    $('.rh-end').disabled = !host_ || r.roundOver;
    $('.rh-restart').disabled = !host_;
    $('.rh-acts').hidden = !host_;
    $('.rh-note').textContent = host_ ? '' : `Only the host can change the room.${r.locked ? ' The room is locked.' : ''}`;
    $('.rh-leave').textContent = host_ ? 'Close the room' : 'Leave the room';
  }

  $('.rh-list').addEventListener('click', event => {
    const btn = event.target.closest('.rh-kick');
    if (!btn) return;
    const slot = Number(btn.dataset.slot);
    const name = btn.closest('.rh-row')?.querySelector('.rh-name')?.textContent ?? 'this player';
    ask(`Remove ${name}?`, 'They leave the battle now. They can join again unless the room is locked.', 'Remove', () => api()?.kick(slot));
  });
  $('.rh-lock').addEventListener('click', () => { const r = api(); if (r?.isHost) r.lock(!r.locked); });
  $('.rh-end').addEventListener('click', () => api()?.endRound());
  $('.rh-restart').addEventListener('click', () => ask('Restart the round?', 'The round starts over on this battlefield for everyone, with full tickets.', 'Restart', () => api()?.restart()));
  $('.rh-resume').addEventListener('click', () => onResume());
  $('.rh-options').addEventListener('click', () => onOptions());
  $('.rh-leave').addEventListener('click', () => {
    if (api()?.isHost) ask('Close the room?', 'Everyone in it is sent back to the menu, and the room code is free again.', 'Close the room', () => api()?.close());
    else onLeave();
  });
  window.addEventListener('bf42:room', () => { if (!el.hidden) render(); });

  return {
    el,
    /** Up over the menu when the page is in a room (the menu is showing). */
    sync() {
      const on = !!api()?.active;
      el.hidden = !on;
      screen?.classList.toggle('m-in-room', on);
      if (!on) closeAsk();
      else render();
      return on;
    },
    hide() { el.hidden = true; closeAsk(); screen?.classList.remove('m-in-room'); },
    get shown() { return !el.hidden; },
    get confirming() { return !confirmEl.hidden; },
    /** A key while up (the menu sends it here, so nothing reaches the
     *  battlefield list under it). True only for a key it used: Tab, Enter
     *  and Space stay the focused button's. */
    keydown(e) {
      if (!confirmEl.hidden) {
        if (e.key === 'Escape') { closeAsk(); return true; }
        return false;
      }
      if (e.key === 'Enter' && e.target === screen) { onResume(); return true; }
      return false;
    },
    render,
  };
}
