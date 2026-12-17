// The new singleplayer menu (features/modern-front-end), the owner's Figma
// frame "BATTLEFIELD 1942 / Berlin / Soviet Union - revised": the level list,
// the level's picture and setting, the two sides as flags, the match settings,
// the side's objective and START GAME.
//
// It draws nothing of its own state: the Instant Battle controller
// (`skirmish.js`) still loads the level list, holds the selection and the bot
// settings, and builds the launch URL, exactly as it does for the game's own
// screen; this module is a second face on it. MULTIPLAYER opens the new
// multiplayer screen (`ui/multiplayer-modern.js`, 2026-11-17; greyed out
// over a running level); CUSTOM GAME and REPLAY open the existing screens.

import { esc, fitStage, useTheme } from '../ui/stage.js';
import {
  ALLIED, AXIS, LOGO_URL, LOGO_ALT, campaignBriefing, levelCopy, nationInfo, titleCase,
} from '../ui/map-copy.js';
import { createFanNotice, createRightsDialog } from '../ui/fan-notice.js';
import { createRoomPanel } from '../ui/room-panel.js';
import { createPhoneMenu } from '../ui/phone-menu.js';
import { isBotless } from './menu-screen.js';
import {
  GAME_TIME_STEPS, MAX_BOTS, TICKET_PERCENT_STEPS,
} from './bot-settings.js';

const ARROW = '<svg class="ui-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16M14 6l6 6-6 6"/></svg>';
const CHECK = '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#172018" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 10.5l3.6 3.4 7.4-8"/></svg>';
const MAP_ICON = '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M3 5l4.5-2 5 2L17 3v12l-4.5 2-5-2L3 17z"/><path d="M7.5 3v12M12.5 5v12"/></svg>';


/** The sides a level can be played from (`skirmish.js` `sidesOf`). */
function sidesOf(level) {
  const sides = level?.singlePlayerSides;
  if (!sides) return [AXIS, ALLIED];
  const out = [];
  if (sides.axis) out.push(AXIS);
  if (sides.allied) out.push(ALLIED);
  return out.length ? out : [AXIS, ALLIED];
}

const nationsOf = level => ({ [AXIS]: level?.axis?.nation, [ALLIED]: level?.allied?.nation });

/** The last pick (level, side, match settings), so the menu opens where the
 *  player left it rather than on the first level of the list. */
const PICK_KEY = 'bf42-menu-pick';
const readPick = () => { try { return JSON.parse(localStorage.getItem(PICK_KEY) || 'null'); } catch (_) { return null; } };
const writePick = pick => { try { localStorage.setItem(PICK_KEY, JSON.stringify(pick)); } catch (_) { /* private mode */ } };

/**
 * @param {object} o
 * @param {HTMLElement} o.host        where the screen goes (the page body)
 * @param {object} o.screen           the Instant Battle controller
 * @param {(id: string) => void} o.onTab  the front end's tab switch
 * @param {string} [o.root]           the viewer root from this page
 */
export function createSpMenu({ host, screen, onTab, root = '../', inGame = null }) {
  useTheme();
  const el = document.createElement('div');
  el.className = 'ui-screen m-screen';
  // Over a running level (`page-console.js`, the Escape menu): no movie, the
  // level dimmed behind, RESUME where START GAME is and END CURRENT GAME
  // beside it. Keys come from the level page's own router (`keydown`).
  if (inGame) el.dataset.ingame = 'true';
  el.tabIndex = 0;
  el.setAttribute('aria-label', 'Singleplayer');
  el.innerHTML = `
    <div class="m-bg"><video muted loop playsinline autoplay preload="auto" aria-hidden="true"></video></div>
    <div class="ui-stage">
      <img class="ui-logo m-logo" alt="${LOGO_ALT}" src="${LOGO_URL}">
      <nav class="m-nav m-nav-main" aria-label="Game modes">
        <button type="button" data-tab="singleplay" aria-current="page">Singleplayer</button>
        <button type="button" data-tab="multiplay">Multiplayer</button>
      </nav>
      <nav class="m-nav m-nav-util" aria-label="More">
        <button type="button" data-tab="options">Options</button>
        <button type="button" data-tab="replay">Replay</button>
        <button type="button" data-tab="credits">Credits</button>
        <span class="m-sound-slot"></span>
      </nav>
      <div class="ui-rule m-divider"></div>
      <div class="m-maps" role="listbox" aria-label="Battlefields"></div>
      <div class="m-preview">
        <img alt="">
        <div class="m-chip"></div>
        <div class="m-ident"><div class="ui-kicker"></div><h1></h1><p></p></div>
      </div>
      <div class="m-teams" role="group" aria-label="Choose your side"></div>
      <div class="ui-panel m-settings">
        <div class="m-setting" data-kind="botCount"><div class="m-row"><label for="m-bots">Number of bots</label><output></output></div>
          <input id="m-bots" class="m-range" type="range" min="0" max="${MAX_BOTS}" step="1"></div>
        <div class="m-setting" data-kind="friendlyPercent"><div class="m-row"><label for="m-share">Bots on your side</label><output></output></div>
          <input id="m-share" class="m-range" type="range" min="0" max="100" step="1"></div>
        <div class="m-setting"><div class="m-time"><label for="m-hardcore">Rules</label>
          <select id="m-hardcore" class="m-select"><option value="0">Normal</option><option value="1">Hardcore</option></select></div>
          <small class="m-mode-info"></small></div>
        <div class="m-setting" data-kind="ticketPercent"><div class="m-row"><label for="m-tickets">Tickets</label><output></output></div>
          <input id="m-tickets" class="m-range" type="range" min="0" max="${TICKET_PERCENT_STEPS.length - 1}" step="1"></div>
        <div class="m-time"><label for="m-time">Round time limit</label>
          <select id="m-time" class="m-select">${GAME_TIME_STEPS.map(m => `<option value="${m}">${m ? `${m} min` : 'Off'}</option>`).join('')}</select></div>

      </div>
      <div class="ui-panel m-objective">
        <div class="ui-kicker"></div><p></p>
        <button type="button" class="m-brief-btn">${MAP_ICON}View briefing</button>
      </div>
      <div class="m-actions">
        <button type="button" class="m-end" hidden>End current game</button>
        <button type="button" class="ui-primary m-start"><span>Start game</span>${ARROW}</button>
      </div>
      <div class="m-status" role="status"></div>
    </div>
    <div class="ui-modal" hidden><div class="ui-dialog m-briefing" role="dialog" aria-modal="true">
      <div class="ui-kicker"></div><h2></h2>
      <div class="m-briefing-body"><img class="m-briefing-map" alt="" hidden>
      <div class="m-briefing-text"></div></div>
      <div class="ui-dialog-actions"><button type="button" class="ui-yes">Close</button></div>
    </div></div>`;
  host.append(el);
  const $ = sel => el.querySelector(sel);
  const stage = $('.ui-stage');
  fitStage(el, stage);
  // Local mod (features/multiplayer-options-credits-design): the fan-project
  // notice along the foot, and the rights-holder dialog its button opens.
  const rights = createRightsDialog(el);
  stage.append(createFanNotice({ onContact: () => rights.open() }));
  // Over a LAN room the in-game menu is the room's (`ui/room-panel.js`): the
  // players, the host's controls, and the way out, not the battlefield list.
  const roomPanel = inGame ? createRoomPanel({
    host: stage, screen: el,
    onResume: () => inGame.onResume?.(),
    onOptions: () => onTab('options'),
    onLeave: () => inGame.onEnd?.(),
  }) : null;
  if (roomPanel) window.addEventListener('bf42:room', () => { if (!el.hidden) roomPanel.sync(); });

  const video = $('.m-bg video');
  if (inGame) video.remove();
  else {
    video.src = `${root}maps/_shared/movies/background.webm`;
    video.play?.().catch(() => {
      const retry = () => video.play().catch(() => {});
      document.addEventListener('pointerdown', retry, { once: true, capture: true });
    });
  }
  if (inGame) {
    // Nothing behind a running level to tab to but OPTIONS and REPLAY.
    el.querySelector('[data-tab="credits"]').remove();
    el.querySelector('.m-sound-slot').remove();
    // Over a level, MULTIPLAYER would leave it: greyed out, as it was.
    const mp = el.querySelector('[data-tab="multiplay"]'); mp.disabled = true; mp.title = 'Leave the battle to play multiplayer';
  }

  const list = $('.m-maps');
  const teams = $('.m-teams');
  const preview = $('.m-preview img');
  const status = $('.m-status');
  const modal = $('.ui-modal');

  // --- navigation -------------------------------------------------------------
  for (const btn of el.querySelectorAll('nav button[data-tab]')) {
    btn.addEventListener('click', () => {
      if (btn.disabled || btn.dataset.tab === 'singleplay') return;
      onTab(btn.dataset.tab);
    });
  }

  // The menu loop's speaker toggle (`audio.js` `attachMuteToggle`) lives in
  // the nav while this screen is up, and goes back to the page for the others.
  const soundSlot = $('.m-sound-slot');
  const takeMute = () => {
    if (inGame) return;
    const btn = document.querySelector('.ld-mute-btn');
    if (btn && btn.parentElement !== soundSlot) soundSlot.append(btn);
  };
  const giveMute = () => {
    if (inGame) return;
    const btn = soundSlot.querySelector('.ld-mute-btn');
    if (btn) document.body.append(btn);
  };

  // --- the level list -----------------------------------------------------------
  let rows = [];
  function renderList() {
    const levels = screen.levelRows;
    const { index } = screen.state;
    if (rows.length !== levels.length || rows.some((r, i) => r.level !== levels[i])) {
      list.textContent = '';
      rows = levels.map((level, i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'm-map';
        btn.setAttribute('role', 'option');
        btn.dataset.botless = String(isBotless(level));
        btn.innerHTML = `<span>${esc(titleCase(level.title))}</span><small></small>`;
        btn.addEventListener('click', () => { screen.select(i); refresh(); });
        btn.addEventListener('dblclick', () => start());
        list.append(btn);
        return { level, btn };
      });
    }
    rows.forEach(({ level, btn }, i) => {
      const on = i === index;
      btn.setAttribute('aria-selected', String(on));
      btn.querySelector('small').textContent = on ? 'Selected' : isBotless(level) ? 'No bots' : '';
    });
  }

  // The list scrolls itself, never the page: `scrollIntoView` would also
  // scroll the overflow-hidden screen and shift the whole stage.
  function scrollSelectedIntoView(block = 'nearest') {
    const btn = rows[screen.state.index]?.btn;
    if (!btn) return;
    const top = btn.offsetTop;
    const bottom = top + btn.offsetHeight;
    if (block === 'center') list.scrollTop = top - (list.clientHeight - btn.offsetHeight) / 2;
    else if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }

  // --- preview, sides, objective --------------------------------------------------
  function renderLevel() {
    const { level, team } = screen.state;
    if (!level) return;
    const nations = nationsOf(level);
    const copy = levelCopy(level.dir || level.map, nations);
    if (preview.getAttribute('src') !== copy.preview) preview.src = copy.preview;
    $('.m-chip').textContent = copy.theatre || '';
    $('.m-ident .ui-kicker').textContent = [copy.place, copy.year].filter(Boolean).join('  /  ');
    $('.m-ident h1').textContent = titleCase(level.title);
    $('.m-ident p').textContent = copy.tagline || '';

    const sides = sidesOf(level);
    teams.textContent = '';
    for (const side of [ALLIED, AXIS]) {
      const info = nationInfo(nations[side], side);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'm-team';
      btn.disabled = !sides.includes(side);
      btn.setAttribute('aria-pressed', String(team === side));
      btn.setAttribute('aria-label', `Play as ${info.name}`);
      btn.innerHTML = (info.flag ? `<img alt="" src="${info.flag}">` : `<span class="m-fallback">${esc(info.name)}</span>`)
        + `<span class="m-check">${CHECK}</span>`;
      btn.addEventListener('click', () => { screen.setTeam(side); refresh(); });
      teams.append(btn);
    }

    const own = nationInfo(nations[team], team);
    $('.m-objective .ui-kicker').textContent = `${own.adj} objective`;
    $('.m-objective p').textContent = copy.objective(team);
  }

  // --- settings ---------------------------------------------------------------------
  const setting = kind => el.querySelector(`.m-setting[data-kind="${kind}"]`);
  const paintRange = (input) => {
    const span = Number(input.max) - Number(input.min);
    input.style.setProperty('--p', `${span ? ((input.value - input.min) / span) * 100 : 0}%`);
  };
  function renderSettings() {
    const s = screen.state;
    const botless = isBotless(s.level);
    const bots = setting('botCount');
    bots.querySelector('input').value = s.botCount;
    bots.querySelector('input').disabled = botless;
    bots.querySelector('output').textContent = botless ? 'None' : String(s.botCount);
    const share = setting('friendlyPercent');
    share.querySelector('input').value = s.friendlyPercent;
    share.querySelector('input').disabled = botless || !s.botCount;
    const own = Math.round(s.botCount * s.friendlyPercent / 100);
    share.querySelector('output').textContent = botless || !s.botCount ? '—' : `${s.friendlyPercent}% · ${own} vs ${s.botCount - own}`;
    $('#m-hardcore').value = String(Number(!!s.hardcore));
    $('.m-mode-info').textContent = s.hardcore ? 'No HUD or kill cam · Higher damage · Max bot skill' : 'Standard HUD and damage · Max bot skill';
    const tickets = setting('ticketPercent');
    tickets.querySelector('input').value = Math.max(0, TICKET_PERCENT_STEPS.indexOf(s.ticketPercent));
    tickets.querySelector('output').textContent = `${s.ticketPercent}%`;
    $('#m-time').value = String(s.gameTime);
    for (const input of el.querySelectorAll('.m-range')) paintRange(input);
    status.textContent = botless ? 'This battlefield has no singleplayer scripts: it starts in Conquest with no bots.' : '';
    if (restored && !inGame) save();
    renderActions();
  }
  $('#m-hardcore').addEventListener('change', e => {
    screen.setSetting('hardcore', Number(e.target.value)); renderSettings();
  });
  setting('friendlyPercent').querySelector('input').addEventListener('input', e => {
    screen.setSetting('friendlyPercent', Number(e.target.value)); renderSettings();
  });
  setting('botCount').querySelector('input').addEventListener('input', e => {
    screen.setSetting('botCount', Number(e.target.value)); renderSettings();
  });
  setting('ticketPercent').querySelector('input').addEventListener('input', e => {
    screen.setSetting('ticketPercent', TICKET_PERCENT_STEPS[Number(e.target.value)]); renderSettings();
  });
  $('#m-time').addEventListener('change', e => { screen.setSetting('gameTime', Number(e.target.value)); if (!inGame) save(); renderActions(); });

  // --- the briefing ----------------------------------------------------------------
  async function openBriefing() {
    const { level, team } = screen.state;
    if (!level) return;
    const copy = levelCopy(level.dir || level.map, nationsOf(level));
    const dialog = modal.querySelector('.ui-dialog');
    dialog.querySelector('.ui-kicker').textContent = [copy.theatre, [copy.place, copy.year].filter(Boolean).join(', ')]
      .filter(Boolean).join('  /  ');
    dialog.querySelector('h2').textContent = titleCase(level.title);
    // The game's own campaign briefing for the side, where the level has one
    // (ui/campaign-briefings.js): its map, its story, its objectives.
    const brief = campaignBriefing(level.dir || level.map, team);
    const img = dialog.querySelector('.m-briefing-map');
    img.hidden = !brief.map;
    if (brief.map) { img.src = brief.map; img.alt = `${titleCase(level.title)} briefing map`; }
    dialog.classList.toggle('has-map', !!brief.map);
    const text = dialog.querySelector('.m-briefing-text');
    const paras = s => String(s).split(/\n\s*\n/).map(p => `<p>${esc(p)}</p>`).join('');
    const section = (head, body) => `<div class="ui-kicker m-briefing-head">${head}</div>${paras(body)}`;
    if (brief.campaign) {
      text.innerHTML = paras(brief.campaign)
        + section('Objectives', brief.objectives || copy.objective(team))
        + (brief.hints ? section('Hints', brief.hints) : '');
    } else {
      text.innerHTML = paras(copy.objective(team));
    }
    text.scrollTop = 0;
    modal.hidden = false;
    dialog.querySelector('.ui-yes').focus();
    if (brief.campaign) return;
    // No campaign briefing: the level's multiplayer briefing text
    // (Menu/Init.con through the lexicon), out of its report.
    try {
      const base = level.mapsBase ?? `${root}maps`;
      const res = await fetch(`${base}/${level.dir || String(level.map).toLowerCase()}/scene.json`);
      const report = res.ok ? await res.json() : null;
      const objectives = report?.briefing?.objectives;
      if (objectives && !modal.hidden) text.innerHTML = paras(copy.objective(team)) + paras(objectives.replace(/\s{2,}/g, ' '));
    } catch (_) { /* the summary stays */ }
  }
  const closeBriefing = () => { modal.hidden = true; el.focus(); };
  $('.m-brief-btn').addEventListener('click', openBriefing);
  modal.querySelector('.ui-yes').addEventListener('click', closeBriefing);
  modal.addEventListener('click', e => { if (e.target === modal) closeBriefing(); });

  // --- start ---------------------------------------------------------------------
  // In a game: the pick as the running level has it. While the menu still
  // shows that, the button is RESUME; any other level, side or setting makes
  // it START GAME, which starts that one in place of this.
  let current = null;
  const pickKey = () => {
    const s = screen.state;
    return JSON.stringify([s.level?.map, s.level?.mod ?? null, s.team, s.botCount, s.friendlyPercent, s.hardcore, s.ticketPercent, s.gameTime]);
  };
  const changed = () => !inGame || current == null || pickKey() !== current;
  function renderActions() {
    const fresh = changed();
    $('.m-start span').textContent = fresh ? 'Start game' : 'Resume';
    $('.m-end').hidden = !inGame;
  }
  function start() {
    if (!changed()) { inGame.onResume(); return; }
    save();
    screen.start();
  }
  $('.m-start').addEventListener('click', start);
  $('.m-end').addEventListener('click', () => inGame?.onEnd());

  // Local mod (`ui/phone-menu.js`): the same screen laid out for a phone held
  // sideways, which the theme shows in place of the stage on a short screen.
  const phone = createPhoneMenu({
    host: el, screen, onTab, inGame, start, changed,
    refresh: () => refresh(),
    openBriefing: () => openBriefing(),
    openRights: () => rights.open(),
    nationsOf, sidesOf,
  });

  /** A key on the menu. True when it was the menu's. */
  function keydown(e) {
    // The rights-holder dialog's keys are its own (Enter must not start a game).
    if (rights.isOpen) {
      if (e.key === 'Escape') { e.preventDefault(); rights.close(); return true; }
      return false;
    }
    if (roomPanel?.shown) return roomPanel.keydown(e);
    if (phone.sheetOpen) {
      if (e.key === 'Escape') { e.preventDefault(); phone.closeSheet(); return true; }
      return false;
    }
    if (!modal.hidden) {
      if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); closeBriefing(); return true; }
      return false;
    }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return false;
    const n = screen.levelRows.length;
    const i = screen.state.index;
    const go = to => { e.preventDefault(); screen.select(Math.max(0, Math.min(n - 1, to))); refresh(); scrollSelectedIntoView(); };
    switch (e.key) {
      case 'ArrowDown': go(i + 1); break;
      case 'ArrowUp': go(i - 1); break;
      case 'PageDown': go(i + 10); break;
      case 'PageUp': go(i - 10); break;
      case 'Home': go(0); break;
      case 'End': go(n - 1); break;
      case 'ArrowLeft': screen.setTeam(ALLIED); refresh(); break;
      case 'ArrowRight': screen.setTeam(AXIS); refresh(); break;
      case 'Enter': e.preventDefault(); start(); break;
      default: return false;
    }
    return true;
  }
  if (!inGame) el.addEventListener('keydown', keydown);

  /** Put back the last pick once, when the list first arrives. */
  let restored = false;
  function restore() {
    if (inGame) { restored = true; return; }
    if (restored || !screen.levelRows.length) return;
    restored = true;
    const pick = readPick();
    if (!pick) return;
    const index = screen.levelRows.findIndex(l => l.map === pick.map && (l.mod ?? null) === (pick.mod ?? null));
    if (index >= 0) screen.select(index);
    if (pick.team === AXIS || pick.team === ALLIED) screen.setTeam(pick.team);
    for (const kind of ['botCount', 'friendlyPercent', 'hardcore', 'ticketPercent', 'gameTime']) {
      if (Number.isFinite(pick[kind])) screen.setSetting(kind, pick[kind]);
    }
    requestAnimationFrame(() => scrollSelectedIntoView('center'));
  }
  function save() {
    const s = screen.state;
    if (!s.level) return;
    writePick({ map: s.level.map, mod: s.level.mod ?? null, team: s.team, botCount: s.botCount,
                friendlyPercent: s.friendlyPercent, hardcore: s.hardcore, ticketPercent: s.ticketPercent, gameTime: s.gameTime });
  }

  function refresh() {
    restore();
    if (!el.hidden) takeMute();
    renderList();
    renderLevel();
    renderSettings();
    renderActions();
    phone.render();
    if (restored && !inGame) save();
  }

  return {
    keydown,
    /** The running level's pick is what the menu shows now. */
    markCurrent() { current = pickKey(); refresh(); },
    get modalOpen() { return !modal.hidden || rights.isOpen || !!roomPanel?.confirming || phone.sheetOpen; },
    roomPanel,
    el,
    refresh,
    get hidden() { return el.hidden; },
    set hidden(on) {
      el.hidden = on;
      if (on) { giveMute(); video.pause?.(); roomPanel?.hide(); } else {
        takeMute(); video.play?.().catch(() => {}); refresh(); scrollSelectedIntoView('center'); phone.scrollToPick();
        if (roomPanel?.sync()) el.focus();
      }
    },
    focus() { el.focus(); },
  };
}
