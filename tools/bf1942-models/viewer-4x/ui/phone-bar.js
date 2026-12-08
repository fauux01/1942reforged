// Local mod (features/multiplayer-options-credits-design): the top bar of a
// screen on a phone held sideways, the owner's Figma frames "Phone
// (landscape) / Multiplayer, Options, Replay, Credits" (2026-11-18).
//
// Each of those screens keeps its own markup; on a phone (`PHONE_QUERY`) its
// stage is not scaled (`fitStage({ phone: true })`), its 1920 x 1080 logo and
// navs give way to this bar, and the theme lays its parts out in the phone's
// pixels (`.ph-screen` rules in `ui/theme.css`). The bar is the phone menu's
// (`ui/phone-menu.js`): the logo, PLAY / MULTIPLAYER / REPLAY or a Back and the
// screen's title, and MORE, a sheet with the screens the bar has no room for.

import { esc } from './stage.js';
import { LOGO_URL, LOGO_ALT } from './map-copy.js';

const MENU = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M1 3h12M1 7h12M1 11h12" stroke="currentColor" stroke-width="1.6"/></svg>';

/**
 * @param {HTMLElement} screen       the screen's element (gets `ph-screen`)
 * @param {object} o
 * @param {(id: string) => void} o.onTab
 * @param {string} [o.current]       the nav's own tab (singleplay, multiplay, replay)
 * @param {string} [o.title]         a screen under MORE: Back and this title instead of the nav
 * @param {() => void} [o.onBack]
 * @param {() => void} [o.openRights]
 * @param {boolean} [o.inGame]       over a battle: no Credits, no MULTIPLAYER
 */
export function addPhoneBar(screen, { onTab, current = null, title = null, onBack = null, openRights = null, inGame = false }) {
  screen.classList.add('ph-screen');
  const bar = document.createElement('header');
  bar.className = 'pc-bar';
  const nav = [['singleplay', 'Play'], ['multiplay', 'Multiplayer'], ['replay', 'Replay']];
  bar.innerHTML = `<img class="pc-logo" alt="${LOGO_ALT}" src="${LOGO_URL}">`
    + (title
      ? `<button type="button" class="pc-back">‹  Back</button><h1 class="pc-title">${esc(title)}</h1>`
      : `<nav class="pc-nav" aria-label="Game modes">${nav.map(([id, t]) => `<button type="button" data-tab="${id}"${id === current ? ' aria-current="page"' : ''}${inGame && id === 'multiplay' ? ' disabled' : ''}>${t}</button>`).join('')}</nav>`)
    + `<button type="button" class="pc-more">${MENU}<span>More</span></button>`;
  const sheet = document.createElement('div');
  sheet.className = 'pm-sheet pc-sheet';
  sheet.hidden = true;
  sheet.innerHTML = '<div class="pm-sheet-box" role="dialog" aria-modal="true"></div>';
  screen.append(bar, sheet);
  const box = sheet.querySelector('.pm-sheet-box');

  const close = () => { sheet.hidden = true; };
  function open() {
    const items = [
      ...(title ? [['singleplay', 'Play'], ['multiplay', 'Multiplayer'], ['replay', 'Replay']].filter(([id]) => !(inGame && id === 'multiplay')) : []),
      ['options', 'Options'],
      ...(inGame ? [] : [['credits', 'Credits']]),
      ...(openRights ? [['rights', 'About this fan project']] : []),
    ].filter(([id]) => id !== current);
    box.innerHTML = `<h2>More</h2><div class="pm-more-list">${items.map(([id, t]) => `<button type="button" class="ui-btn3" data-more="${id}">${esc(t)}</button>`).join('')}</div>
      <div class="pm-sheet-actions"><button type="button" class="ui-btn2" data-act="done">Close</button></div>`;
    sheet.hidden = false;
    box.querySelector('[data-more]')?.focus();
  }
  sheet.addEventListener('click', e => {
    if (e.target === sheet || e.target.closest('[data-act="done"]')) { close(); return; }
    const id = e.target.closest('[data-more]')?.dataset.more;
    if (!id) return;
    close();
    if (id === 'rights') openRights?.(); else onTab(id);
  });
  sheet.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } });
  bar.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.classList.contains('pc-more')) open();
    else if (b.classList.contains('pc-back')) onBack?.();
    else if (b.dataset.tab && b.dataset.tab !== current) onTab(b.dataset.tab);
  });
  return { bar, get sheetOpen() { return !sheet.hidden; }, close };
}
