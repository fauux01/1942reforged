// Local mod (features/multiplayer-options-credits-design): the singleplayer
// menu on a phone held sideways, the owner's Figma frame "Phone (landscape) /
// Menu" (2026-11-18, "Phone layouts").
//
// The desktop menu is a 1920 x 1080 stage fitted to the window: on an 844 x
// 390 phone that is about a third of its size, and its text and buttons are
// too small to read or hit. This is the same screen (`play/sp-menu.js`'s
// controller, `skirmish.js`) laid out in the phone's own pixels: the
// battlefields down the left, the picked one's picture, and SIDE, BOTS and
// TICKETS over START on the right; the other screens and the briefing under
// MORE. `ui/theme.css` shows it in place of the stage on a short landscape
// screen (`.pm-root`).

import { esc } from './stage.js';
import { ALLIED, AXIS, LOGO_URL, LOGO_ALT, levelCopy, nationInfo, titleCase } from './map-copy.js';
import { GAME_TIME_STEPS, MAX_BOTS, TICKET_PERCENT_STEPS } from '../play/bot-settings.js';

const ARROW = '<svg class="ui-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16M14 6l6 6-6 6"/></svg>';
const MENU = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M1 3h12M1 7h12M1 11h12" stroke="currentColor" stroke-width="1.6"/></svg>';

/**
 * @param {object} o
 * @param {HTMLElement} o.host          the menu's screen element
 * @param {object} o.screen             the singleplayer controller
 * @param {(id: string) => void} o.onTab
 * @param {object|null} o.inGame        the in-battle menu's `{ onResume, onEnd }`
 * @param {() => void} o.start          START (or RESUME)
 * @param {() => boolean} o.changed     whether START would start something new
 * @param {() => void} o.refresh        the menu's own repaint, after a change
 * @param {() => void} o.openBriefing
 * @param {() => void} o.openRights
 * @param {(level) => object} o.nationsOf
 * @param {(level) => number[]} o.sidesOf
 */
export function createPhoneMenu({ host, screen, onTab, inGame, start, changed, refresh, openBriefing, openRights, nationsOf, sidesOf }) {
  const el = document.createElement('div');
  el.className = 'pm-root';
  el.innerHTML = `
    <header class="pm-top">
      <img class="pm-logo" alt="${LOGO_ALT}" src="${LOGO_URL}">
      <nav class="pm-nav" aria-label="Game modes">
        <button type="button" data-tab="singleplay" aria-current="page">Play</button>
        <button type="button" data-tab="multiplay">Multiplayer</button>
        <button type="button" data-tab="replay">Replay</button>
      </nav>
      <button type="button" class="pm-more">${MENU}<span>More</span></button>
    </header>
    <div class="pm-body">
      <div class="pm-list" role="listbox" aria-label="Battlefields"></div>
      <div class="pm-preview"><img alt=""><h1></h1></div>
      <div class="pm-side">
        <button type="button" class="pm-card" data-card="side"><small>Side</small><b></b></button>
        <button type="button" class="pm-card" data-card="bots"><small>Bots</small><b></b></button>
        <button type="button" class="pm-card" data-card="tickets"><small>Tickets</small><b></b></button>
        <button type="button" class="ui-primary pm-start"><span>Start</span>${ARROW}</button>
      </div>
    </div>
    <footer class="pm-fan"><b>Fan project</b><span>Unofficial, free remake of Battlefield 1942. Not affiliated with EA or DICE.</span><button type="button" class="pm-info">Info</button></footer>
    <div class="pm-sheet" hidden><div class="pm-sheet-box" role="dialog" aria-modal="true"></div></div>`;
  host.append(el);
  const $ = sel => el.querySelector(sel);
  const sheet = $('.pm-sheet');
  const box = $('.pm-sheet-box');
  const levelOf = () => screen.state.level;

  // --- the sheets: the match settings, and MORE -------------------------------
  const closeSheet = () => { sheet.hidden = true; };
  sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
  function settingsSheet() {
    const s = screen.state;
    const range = (kind, label, max, idx, text) => `<label class="pm-range" data-kind="${kind}"><span>${label}<output>${esc(text)}</output></span>
      <input class="m-range" type="range" min="0" max="${max}" step="1" value="${idx}"></label>`;
    box.innerHTML = `<h2>Match settings</h2>
      ${range('botCount', 'Number of bots', MAX_BOTS, s.botCount, String(s.botCount))}
      ${range('friendlyPercent', 'Bots on your side', 100, s.friendlyPercent, s.friendlyPercent + '%')}
      <label class="pm-range"><span>Rules · Max bot skill</span><select class="m-select pm-hardcore">
        <option value="0">Normal</option><option value="1" ${s.hardcore ? 'selected' : ''}>Hardcore · No HUD, higher damage</option></select></label>
      ${range('ticketPercent', 'Tickets', TICKET_PERCENT_STEPS.length - 1, Math.max(0, TICKET_PERCENT_STEPS.indexOf(s.ticketPercent)), `${s.ticketPercent} %`)}
      <label class="pm-range"><span>Round time limit</span>
        <select class="m-select pm-time">${GAME_TIME_STEPS.map(m => `<option value="${m}"${m === s.gameTime ? ' selected' : ''}>${m ? `${m} min` : 'Off'}</option>`).join('')}</select></label>
      <div class="pm-sheet-actions"><button type="button" class="ui-btn2" data-act="done">Done</button></div>`;
    const paint = input => input.style.setProperty('--p', `${(input.value / Math.max(1, input.max)) * 100}%`);
    for (const input of box.querySelectorAll('input.m-range')) {
      paint(input);
      input.addEventListener('input', () => {
        const kind = input.closest('[data-kind]').dataset.kind;
        const i = Number(input.value);
        const value = kind === 'botCount' || kind === 'friendlyPercent' ? i : TICKET_PERCENT_STEPS[i];
        screen.setSetting(kind, value);
        const st = screen.state;
        input.closest('label').querySelector('output').textContent = kind === 'botCount' ? String(st.botCount)
          : kind === 'friendlyPercent' ? st.friendlyPercent + '%' : `${st.ticketPercent} %`;
        paint(input);
        refresh();
      });
    }
    box.querySelector('.pm-hardcore').addEventListener('change', e => { screen.setSetting('hardcore', Number(e.target.value)); refresh(); });
    box.querySelector('.pm-time').addEventListener('change', e => { screen.setSetting('gameTime', Number(e.target.value)); refresh(); });
    box.querySelector('[data-act="done"]').addEventListener('click', closeSheet);
    sheet.hidden = false;
  }
  function moreSheet() {
    const items = [
      ['briefing', 'Briefing'],
      ['options', 'Options'],
      ...(inGame ? [['end', 'End current game']] : [['credits', 'Credits']]),
      ['rights', 'About this fan project'],
    ];
    box.innerHTML = `<h2>More</h2><div class="pm-more-list">${items.map(([id, t]) => `<button type="button" class="ui-btn3" data-more="${id}">${esc(t)}</button>`).join('')}</div>
      <div class="pm-sheet-actions"><button type="button" class="ui-btn2" data-act="done">Close</button></div>`;
    box.querySelector('[data-act="done"]').addEventListener('click', closeSheet);
    for (const b of box.querySelectorAll('[data-more]')) {
      b.addEventListener('click', () => {
        const id = b.dataset.more;
        closeSheet();
        if (id === 'briefing') openBriefing();
        else if (id === 'rights') openRights();
        else if (id === 'end') inGame?.onEnd?.();
        else onTab(id);
      });
    }
    sheet.hidden = false;
  }

  // --- input -------------------------------------------------------------------
  for (const b of el.querySelectorAll('.pm-nav button')) b.addEventListener('click', () => { if (!b.disabled && b.dataset.tab !== 'singleplay') onTab(b.dataset.tab); });
  // Over a battle MULTIPLAYER would leave it: greyed out, as the desktop menu has it.
  if (inGame) { const mp = $('.pm-nav [data-tab="multiplay"]'); mp.disabled = true; mp.title = 'Leave the battle to play multiplayer'; }
  $('.pm-more').addEventListener('click', moreSheet);
  $('.pm-info').addEventListener('click', openRights);
  $('.pm-start').addEventListener('click', () => start());
  for (const card of el.querySelectorAll('.pm-card')) {
    card.addEventListener('click', () => {
      if (card.dataset.card === 'side') {
        const sides = sidesOf(levelOf());
        const next = screen.state.team === AXIS ? ALLIED : AXIS;
        if (sides.includes(next)) { screen.setTeam(next); refresh(); }
      } else settingsSheet();
    });
  }

  // --- paint -------------------------------------------------------------------
  let listKey = '';
  function render() {
    const levels = screen.levelRows;
    const { index, level, team } = screen.state;
    const key = levels.map(l => `${l.mod ?? ''}:${l.map}`).join('|');
    const list = $('.pm-list');
    if (key !== listKey) {
      listKey = key;
      list.innerHTML = levels.map((l, i) => `<button type="button" role="option" data-i="${i}">${esc(titleCase(l.title))}</button>`).join('');
      for (const b of list.querySelectorAll('button')) b.addEventListener('click', () => { screen.select(Number(b.dataset.i)); refresh(); });
    }
    for (const b of list.querySelectorAll('button')) {
      const on = Number(b.dataset.i) === index;
      if (b.getAttribute('aria-selected') !== String(on)) b.setAttribute('aria-selected', String(on));
    }
    if (!level) return;
    const nations = nationsOf(level);
    const copy = levelCopy(level.dir || level.map, nations);
    const img = $('.pm-preview img');
    if (img.getAttribute('src') !== copy.preview) img.src = copy.preview;
    $('.pm-preview h1').textContent = titleCase(level.title);
    const s = screen.state;
    $('[data-card="side"] b').textContent = nationInfo(nations[team], team).name;
    $('[data-card="side"]').disabled = sidesOf(level).length < 2;
    const botless = level.singlePlayer === false;
    $('[data-card="bots"] b').textContent = botless ? 'None here' : `${s.botCount}  ·  ${s.hardcore ? 'Hardcore' : 'Normal'}`;
    $('[data-card="tickets"] b').textContent = `${s.ticketPercent} %`;
    $('.pm-start span').textContent = changed() ? 'Start' : 'Resume';
  }
  /** The picked battlefield in view in the list. */
  function scrollToPick() {
    const b = $(`.pm-list [data-i="${screen.state.index}"]`);
    if (b) b.parentElement.scrollTop = b.offsetTop - (b.parentElement.clientHeight - b.offsetHeight) / 2;
  }

  return {
    el,
    render,
    scrollToPick,
    get sheetOpen() { return !sheet.hidden; },
    closeSheet,
  };
}
