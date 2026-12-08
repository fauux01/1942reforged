// The new end of a round (features/round-end-winner-screen, section 9), the
// owner's Figma frames "BATTLEFIELD 1942 / Berlin / End of round / Victory"
// and "... / Defeat": over the frozen world, the result and the level's own
// line, each side's tickets and the margin that classed the result, the top
// scorer, the best three with their medals, the local player's own line, and
// three actions (the owner: "save replay, restart match and back to main menu
// (singleplayer menu)").
//
// The rules are retail's (ledger ROUND-6, ROUND-8, ROUND-9, ROUND-12) and are
// worked out by `round-end.js`, which hands this screen a finished `model`.
// Not retail: the top scorer card, the margin bar, the local player's line
// and the actions (retail's single-player plate has DONE and REPLAY).

import { esc, fitStage, useTheme } from './stage.js';
import { LOGO_URL, LOGO_ALT, levelCopy, titleCase } from './map-copy.js';
import { HEADSHOT_SHAPE } from './hud-modern.js';

const ICON = {
  save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
  restart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5"/></svg>',
};

/** "23:41" from seconds. */
export function playedFor(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = n => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

/**
 * @param {object} o
 * @param {() => void} o.onSaveReplay  null-safe; the button is disabled when
 *                                     the model says no recording exists
 * @param {() => void} o.onMainMenu
 * @param {() => void} o.onRestart
 */
export function createModernEnd({ onSaveReplay, onMainMenu, onRestart } = {}) {
  useTheme();
  const el = document.createElement('div');
  el.className = 'ui-screen en-screen';
  el.hidden = true;
  el.innerHTML = `
    <div class="en-shade"></div>
    <div class="ui-stage">
      <img class="ui-logo en-logo" alt="${LOGO_ALT}" src="${LOGO_URL}">
      <div class="en-context"><div class="en-status">Round over</div><div class="en-mode"></div></div>
      <div class="en-rule en-rule-top"></div>
      <div class="en-result">
        <div class="ui-kicker en-kicker"></div>
        <h1 class="en-title"></h1>
        <p class="en-line"></p>
      </div>
      <div class="en-panel en-sharp" hidden>
        <svg class="en-sharp-icon" viewBox="0 0 14 14" aria-hidden="true">${HEADSHOT_SHAPE}</svg>
        <div class="en-sharp-text"><span class="en-label">Sharpshooter</span><b></b><span class="en-sharp-side"></span></div>
        <div class="en-sharp-count"><b></b><span>Headshots</span></div>
      </div>
      <div class="en-panel en-tickets">
        <div class="en-label">Tickets left</div>
        <div class="en-teams"></div>
        <div class="en-rule-in"></div>
        <div class="en-margin-head"><span class="en-label en-margin-name"></span><span class="en-margin-value"></span></div>
        <div class="en-track"><div class="en-fill"></div><i style="left:40%"></i><i style="left:80%"></i></div>
        <div class="en-classes"><span data-c="1">Minor</span><span data-c="2" style="left:40%">Major</span><span data-c="3" style="left:80%">Total</span></div>
      </div>
      <div class="ui-kicker en-head-top">Top scorer</div>
      <div class="en-panel en-top">
        <img class="en-top-medal" alt="">
        <div class="en-top-name"></div>
        <div class="en-top-side"><img alt=""><span></span></div>
        <div class="en-top-stats"></div>
      </div>
      <div class="ui-kicker en-head-best">Best players</div>
      <div class="en-columns"><span>Score</span><span>Kills</span><span title="Headshots">HS</span><span>Deaths</span><span>K/D</span><span>Ping</span></div>
      <div class="en-rows"></div>
      <div class="en-head-you">Your result</div>
      <div class="en-you"></div>
      <div class="en-vote" hidden>
        <div class="en-vote-head"><span class="ui-kicker">Vote for the next battlefield</span><b class="en-vote-time"></b></div>
        <div class="en-vote-grid"></div>
        <p class="en-vote-note">Press 1 to 4 or click. Most votes wins; a tie, or no votes, keeps this battlefield.</p>
      </div>
      <div class="en-rule en-rule-bottom"></div>
      <div class="en-hint"><span class="ui-key">TAB</span>Full scoreboard</div>
      <div class="en-actions">
        <button type="button" class="en-btn en-save">${ICON.save}<span>Save replay</span></button>
        <button type="button" class="en-btn en-menu">${ICON.menu}<span>Main menu</span><span class="ui-key">ESC</span></button>
        <button type="button" class="en-btn en-go">${ICON.restart}<span>Restart match</span><span class="ui-key">ENTER</span></button>
      </div>
    </div>`;
  const $ = sel => el.querySelector(sel);
  const stage = $('.ui-stage');
  let fitter = null;
  let canSave = false;
  const act = fn => e => { e.preventDefault(); e.stopPropagation(); fn?.(); };
  $('.en-save').addEventListener('click', act(() => canSave && onSaveReplay?.()));
  $('.en-menu').addEventListener('click', act(onMainMenu));
  $('.en-go').addEventListener('click', act(onRestart));

  // The screen's keys while it is up, ahead of the page's own: Enter
  // restarts, Escape leaves for the menu, Tab held shows the world (and the
  // score board, where the page draws one) under the screen.
  // Local mod (server/room-vote.mjs): the map vote of a LAN room's round end,
  // in place of the best players (the owner's Figma frame "... / Map vote").
  // The room sends the options and the counts (`bf42:mapvote`, net-room.js);
  // a pick goes back as `bf42:vote`.
  const vote = { options: null, counts: [], mine: null, endsAt: 0, timer: null };
  const voteName = level => titleCase(String(level).replace(/_/g, ' '));
  function renderVote() {
    const grid = $('.en-vote-grid');
    const total = Math.max(1, vote.counts.reduce((a, b) => a + b, 0));
    grid.innerHTML = vote.options.map((o, i) => {
      const n = vote.counts[i] ?? 0;
      const art = levelCopy(o.level).preview;
      return `<button type="button" class="en-vote-card" data-option="${i}" aria-pressed="${vote.mine === i}">
        <span class="en-vote-pic" style="background-image:url('${esc(art)}')"><i>${i + 1}</i>${vote.mine === i ? '<em>Your vote</em>' : ''}</span>
        <span class="en-vote-body"><span class="en-vote-top"><b>${esc(voteName(o.level))}</b><span>${n} vote${n === 1 ? '' : 's'}</span></span>
        <small>${i === 0 ? 'This battlefield again' : 'Next battlefield'}</small>
        <span class="en-vote-bar"><span style="width:${(n / total) * 100}%"></span></span></span>
      </button>`;
    }).join('');
  }
  function tickVote() {
    const left = Math.max(0, Math.ceil((vote.endsAt - performance.now()) / 1000));
    $('.en-vote-time').textContent = left > 0 ? `Closes in ${left} s` : 'Closing…';
  }
  function pick(i) {
    if (!vote.options || i < 0 || i >= vote.options.length) return;
    vote.mine = i;
    renderVote();
    window.dispatchEvent(new CustomEvent('bf42:vote', { detail: { option: i } }));
  }
  function stopVote() {
    clearInterval(vote.timer); vote.timer = null; vote.options = null; vote.mine = null;
    $('.en-vote').hidden = true; el.classList.remove('en-voting');
  }
  window.addEventListener('bf42:mapvote', event => {
    const row = event.detail || {};
    if (row.type === 'mapVote' && Array.isArray(row.options)) {
      vote.options = row.options; vote.counts = row.counts ?? []; vote.mine = null;
      vote.endsAt = performance.now() + Math.max(0, Number(row.restartIn) || 10) * 1000;
      clearInterval(vote.timer); vote.timer = setInterval(tickVote, 250); tickVote();
      $('.en-vote').hidden = false; el.classList.add('en-voting');
      renderVote();
    } else if (row.type === 'voteTally' && vote.options) {
      vote.counts = row.counts ?? vote.counts; renderVote();
    }
  });
  $('.en-vote-grid').addEventListener('click', event => {
    const card = event.target.closest('[data-option]');
    if (card) { event.preventDefault(); event.stopPropagation(); pick(Number(card.dataset.option)); }
  });

  function onKey(e) {
    if (el.hidden) return;
    if (e.type === 'keydown' && vote.options && /^Digit[1-4]$/.test(e.code)) {
      e.preventDefault(); e.stopImmediatePropagation(); pick(Number(e.code.slice(5)) - 1); return;
    }
    if (e.type === 'keydown' && e.code === 'Tab') { e.preventDefault(); el.classList.add('en-peek'); return; }
    if (e.type === 'keyup' && e.code === 'Tab') { el.classList.remove('en-peek'); return; }
    if (e.type !== 'keydown' || e.repeat) return;
    if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); e.stopImmediatePropagation(); onRestart?.(); }
    else if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); onMainMenu?.(); }
  }
  addEventListener('keydown', onKey, true);
  addEventListener('keyup', onKey, true);

  const stat = (label, value, lead = false) =>
    `<div class="en-stat"><b class="${lead ? 'en-lead' : ''}">${esc(value)}</b><span>${esc(label)}</span></div>`;
  const row = (p, you = false) => `
    <div class="en-row${you ? ' en-row-you' : ''}">
      <b class="en-rank">${esc(p.rank)}</b>
      ${p.flag ? `<img class="en-flag" alt="" src="${esc(p.flag)}">` : '<span class="en-flag"></span>'}
      <div class="en-who"><b>${esc(p.name)}</b><span>${esc(you ? `You  ·  ${p.side}` : p.side)}</span></div>
      <b class="en-num en-score">${esc(p.score)}</b><b class="en-num">${esc(p.kills)}</b><b class="en-num">${esc(p.headshots ?? 0)}</b>
      <b class="en-num">${esc(p.deaths)}</b><b class="en-num">${esc(p.kd)}</b><b class="en-num">${esc(p.ping)}</b>
      <span class="en-medal">${p.medal ? `<img alt="${esc(p.medalName || '')}" src="${esc(p.medal)}">` : ''}</span>
    </div>`;

  return {
    el,
    get shown() { return !el.hidden; },

    /** `model` from `round-end.js` `modernModel`. */
    show(m) {
      stopVote();
      el.dataset.result = m.result;
      $('.en-mode').textContent = [m.mode, m.played ? `${m.played} played` : null].filter(Boolean).join('  ·  ');
      $('.en-kicker').textContent = m.kicker;
      $('.en-title').textContent = m.title;
      $('.en-line').textContent = m.line;
      $('.en-line').hidden = !m.line;
      $('.en-teams').innerHTML = m.teams.map(t => `
        <div class="en-team${t.winner ? ' en-winner' : ''}">
          ${t.flag ? `<img alt="" src="${esc(t.flag)}">` : '<span class="en-noflag"></span>'}
          <div><b>${esc(t.name)}</b><span>${esc(t.winner ? `${t.faction}  ·  Winner` : t.faction)}</span></div>
          <div class="en-left"><b>${esc(t.left)}</b>${t.start != null ? `<span>/ ${esc(t.start)}</span>` : ''}</div>
        </div>`).join('');
      const margin = m.margin;
      $('.en-tickets').classList.toggle('en-nomargin', margin == null);
      if (margin != null) {
        $('.en-margin-name').textContent = m.marginName;
        $('.en-margin-value').textContent = `${Math.round(margin * 100)} %`;
        $('.en-fill').style.width = `${Math.max(0, Math.min(1, margin)) * 100}%`;
        for (const c of el.querySelectorAll('.en-classes span')) c.classList.toggle('en-on', Number(c.dataset.c) === m.victoryType);
      }
      const top = m.top;
      $('.en-top').hidden = !top;
      $('.en-head-top').hidden = !top;
      if (top) {
        const medal = $('.en-top-medal');
        medal.hidden = !top.medal;
        if (top.medal) medal.src = top.medal;
        $('.en-top-name').textContent = top.name;
        const flag = el.querySelector('.en-top-side img');
        flag.hidden = !top.flag;
        if (top.flag) flag.src = top.flag;
        el.querySelector('.en-top-side span').textContent = `${top.side}  ·  Rank 1 of ${m.playerCount}`;
        $('.en-top-stats').innerHTML = stat('Score', top.score, true) + stat('Kills', top.kills) + stat('Headshots', top.headshots ?? 0)
          + stat('Deaths', top.deaths) + stat('K/D', top.kd) + stat('Ping', `${top.ping} ms`);
      }
      const sharp = m.sharpshooter;
      $('.en-sharp').hidden = !sharp;
      if (sharp) {
        el.querySelector('.en-sharp-text b').textContent = sharp.name;
        $('.en-sharp-side').textContent = sharp.side;
        el.querySelector('.en-sharp-count b').textContent = String(sharp.headshots);
      }
      $('.en-rows').innerHTML = m.rows.map(p => row(p)).join('');
      $('.en-you').innerHTML = m.you ? row(m.you, true) : '';
      $('.en-head-you').hidden = !m.you;
      canSave = !!m.canSaveReplay;
      const save = $('.en-save');
      save.disabled = !canSave;
      save.title = canSave ? 'Save this round as a replay file'
        : 'Not recorded: the page does not record its own offline rounds yet';
      el.hidden = false;
      el.classList.remove('en-peek');
      if (!fitter) fitter = fitStage(el, stage, { fill: false });
      else fitter.fit();
    },

    hide() {
      stopVote();
      el.hidden = true;
      el.classList.remove('en-peek');
    },
  };
}
