// Local mod (features/multiplayer-options-credits-design): REPLAY in the new
// front end, the owner's Figma frame "Replay / Shared rounds" (2026-11-17,
// "Replay screens").
//
// The feed of shared rounds is `play/recordings-feed.js` (cards, filters,
// pages, comments, sharing, accounts): this is its frame in the new UI, the
// top bar and the fan-project notice round it, the way `replay-screen.js`
// is its frame in the game's own. The feed's look follows the new palette
// through its own CSS variables (`.rf-root.rf-modern`, `ui/theme.css`).

import { fitStage, useTheme } from './stage.js';
import { LOGO_URL, LOGO_ALT } from './map-copy.js';
import { createFanNotice, createRightsDialog } from './fan-notice.js';
import { addPhoneBar } from './phone-bar.js';

/**
 * @param {object} o
 * @param {HTMLElement} o.host
 * @param {(id: string) => void} o.onTab
 * @param {object} o.feed        `createReplayFeed`'s (`place`, `show`, `hide`, `element`)
 * @param {string} [o.root]
 */
export function createReplayShell({ host, onTab, feed, root = '../' }) {
  useTheme();
  const el = document.createElement('div');
  el.className = 'ui-screen m-screen rpl-screen';
  el.hidden = true;
  el.tabIndex = 0;
  el.setAttribute('aria-label', 'Replay');
  el.innerHTML = `
    <div class="m-bg"><video muted loop playsinline preload="auto" aria-hidden="true"></video></div>
    <div class="ui-stage">
      <img class="ui-logo m-logo" alt="${LOGO_ALT}" src="${LOGO_URL}">
      <nav class="m-nav m-nav-main" aria-label="Game modes">
        <button type="button" data-tab="singleplay">Singleplayer</button>
        <button type="button" data-tab="multiplay">Multiplayer</button>
      </nav>
      <nav class="m-nav m-nav-util" aria-label="More">
        <button type="button" data-tab="options">Options</button>
        <button type="button" data-tab="replay" aria-current="page">Replay</button>
        <button type="button" data-tab="credits">Credits</button>
        <span class="m-sound-slot"></span>
      </nav>
      <div class="ui-rule m-divider"></div>
      <div class="rpl-area" aria-hidden="true"></div>
    </div>`;
  host.append(el);
  const stage = el.querySelector('.ui-stage');
  fitStage(el, stage, { phone: true });
  const rights = createRightsDialog(el);
  // Local mod (`ui/phone-bar.js`): the top bar on a phone held sideways.
  addPhoneBar(el, { onTab, current: 'replay', openRights: () => rights.open() });
  stage.append(createFanNotice({ onContact: () => rights.open() }));
  const video = el.querySelector('.m-bg video');
  video.src = `${root}maps/_shared/movies/background.webm`;
  const area = el.querySelector('.rpl-area');
  feed.element.classList.add('rf-modern');

  // The feed sits over the area, in the viewport's pixels (it is a fixed
  // layer of its own); placed again whenever the window or the stage moves.
  const place = () => { if (!el.hidden) feed.place(area.getBoundingClientRect()); };
  new ResizeObserver(() => requestAnimationFrame(place)).observe(el);
  window.addEventListener('resize', () => requestAnimationFrame(place));

  for (const btn of el.querySelectorAll('.m-nav button[data-tab]')) {
    btn.addEventListener('click', () => { if (btn.dataset.tab !== 'replay') onTab(btn.dataset.tab); });
  }
  el.addEventListener('keydown', event => {
    if (rights.isOpen) { if (event.key === 'Escape') { event.preventDefault(); rights.close(); } return; }
    if (event.key === 'Escape') { event.preventDefault(); onTab('singleplay'); }
  });

  return {
    el,
    get hidden() { return el.hidden; },
    set hidden(on) {
      el.hidden = on;
      const slot = el.querySelector('.m-sound-slot');
      if (on) {
        video.pause?.();
        const btn = slot.querySelector('.ld-mute-btn'); if (btn) document.body.append(btn);
        return;
      }
      video.play?.().catch(() => {});
      requestAnimationFrame(() => { place(); feed.show(new URLSearchParams(location.search)); place(); });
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
