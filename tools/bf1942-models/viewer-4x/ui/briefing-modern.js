// The new briefing (features/modern-front-end), the owner's Figma frame
// "BATTLEFIELD 1942 / Berlin / Deploy briefing": over the live level, the
// level's setting and name, the side the player fights for, that side's
// objective, and CHOOSE YOUR CLASS. Nothing else: the owner asked for it
// minimal, with the scene showing.
//
// It is a drop-in for `briefing-screen.js`: `progress.js` hosts `canvas` (here
// an element), calls `paint(data)` with the level's briefing payload
// (`level-load.js`), `layout(...)` when it goes up, and gates the join behind
// its READY hit area. CHOOSE YOUR CLASS presses that hit area, and Enter
// accepts through the page as before (`page-input.js`).

import { esc, fitStage, useTheme } from './stage.js';
import {
  LOGO_URL, LOGO_ALT, levelCopy, nationInfo, nationWithArticle, settingLine,
} from './map-copy.js';

const ARROW = '<svg class="ui-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16M14 6l6 6-6 6"/></svg>';

/**
 * @param {object} o
 * @param {() => void} o.onMenu  ESC Menu: the menu over the level (Escape
 *                                itself reaches it through `page-input.js`)
 * @param {() => boolean} [o.alive]  a life the server already had stands
 *                                behind the briefing: READY resumes it
 *                                (level-load.js `onReady`), so no class to choose
 */
export function createModernBriefing({ onMenu, alive }) {
  useTheme();
  const el = document.createElement('div');
  // `ld-brief-canvas` is the overlay's own switch: shown in its briefing state.
  el.className = 'ld-brief-canvas ui-screen br-screen';
  el.innerHTML = `
    <div class="br-shade"></div>
    <div class="ui-stage">
      <img class="ui-logo br-logo" alt="${LOGO_ALT}" src="${LOGO_URL}">
      <div class="br-mission">
        <div class="ui-kicker"></div>
        <h1></h1>
        <div class="br-side"><img alt="" hidden><span></span></div>
        <p></p>
      </div>
      <div class="br-actions">
        <button type="button" class="ui-back br-menu" style="pointer-events:auto"><span class="ui-key">ESC</span>Menu</button>
        <button type="button" class="ui-primary br-ready" style="pointer-events:auto">
          <span class="br-ready-label">Choose your class</span><span class="ui-trail"><span class="ui-key">ENTER</span>${ARROW}</span>
        </button>
      </div>
    </div>`;
  const $ = sel => el.querySelector(sel);
  let fitter = null;
  let readyHit = null;

  $('.br-menu').addEventListener('click', e => { e.stopPropagation(); onMenu?.(); });
  $('.br-ready').addEventListener('click', e => { e.stopPropagation(); readyHit?.click(); });

  let last = null;
  let roomTeam = null;   // the side a room gave, over the link's `?team=`
  return {
    canvas: el,

    /** The level's briefing payload (`level-load.js`): `dir`, `team`,
     *  `nations`, `displayName`. Null clears it between levels. */
    paint(data) {
      last = data;
      $('.br-ready-label').textContent = alive?.() ? 'Resume' : 'Choose your class';
      if (!data) {
        $('.br-mission h1').textContent = '';
        return;
      }
      const team = roomTeam ?? (data.team === 1 ? 1 : 2);
      const nations = data.nations || {};
      const copy = levelCopy(data.dir || data.displayName, nations);
      const own = nationInfo(nations[team], team);
      $('.br-mission .ui-kicker').textContent = settingLine(copy).join('  /  ');
      $('.br-mission h1').textContent = data.displayName || '';
      const flag = $('.br-side img');
      flag.hidden = !own.flag;
      if (own.flag) flag.src = own.flag;
      $('.br-side span').innerHTML = `You fight for ${esc(nationWithArticle(own))}`;
      $('.br-mission p').textContent = copy.objective(team);
    },

    /** Local mod: the side as a room has it (`net-room.js`: the server picks
     *  a room player's side, not the link's `?team=`), and a lobby's switch. */
    setTeam(team) {
      if (team !== 1 && team !== 2) return;
      roomTeam = team;
      if (last) this.paint(last);
    },

    /** Up: keep the stage fitted, and remember the overlay's READY hit area,
     *  which CHOOSE YOUR CLASS presses. The hit area itself is parked off
     *  the screen: this screen's button is the one the player sees. */
    layout(w, h, dpr, readyBtn) {
      readyHit = readyBtn || readyHit;
      if (readyHit) { readyHit.style.left = '-9999px'; readyHit.style.top = '0'; }
      if (!fitter) fitter = fitStage(el, $('.ui-stage'), { fill: true });
      else fitter.fit();
    },

    hover(on) { $('.br-ready').classList.toggle('is-hover', !!on); },

    /** Nothing to wait for: the flag is the only picture. */
    ready() { return Promise.resolve(); },
  };
}
