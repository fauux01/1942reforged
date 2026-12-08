// The new hold-TAB score board (features/scoreboard-row-colour-and-alignment),
// the owner's Figma frame "BATTLEFIELD 1942 / Stalingrad / Scoreboard (hold
// TAB)": two side panels over the live world, Axis left and Allied right, each
// with its flag, nation, faction and head count, and the number that decides
// the round in this mode (tickets, flags captured, team score). Rows: the
// class icon, the name, score, kills, deaths and ping, sorted by score; the
// local player's row marked YOU, a dead player's dimmed with DEAD. No Lock
// button, no map name, no totals row (the owner: "I like it simple").
//
// `scoreboard-screen.js` builds the model from the board's own rows
// (`scoreboard.js` `boardRows`) and shows this in place of the game's canvas
// board while the new UI is on (`?classicui=1` keeps that one).

import { STAGE_H, esc, fitStage, useTheme } from './stage.js';

// The board's vertical budget, stage px: the margin kept above and below, the
// header with the column labels and the panel's padding, the "+N more" line,
// and one row with its gap.
const MARGIN = 48, HEAD = 96 + 26 + 20, MORE = 28, ROW = 54;

export function createModernScoreboard() {
  useTheme();
  const el = document.createElement('div');
  el.className = 'ui-screen sb-screen';
  el.hidden = true;
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<div class="sb-shade"></div><div class="ui-stage"><div class="sb-board"><div class="sb-pair"><div class="sb-team sb-axis"></div><div class="sb-team sb-allied"></div></div></div></div>';
  document.body.append(el);
  const stage = el.querySelector('.ui-stage');
  // Local mod (spectator.js): a bot's row, clicked, is followed by the
  // spectator (`sb-pick` events; the rows take the pointer only while there
  // is no body to play, `html.spectating` or the free camera's
  // `html.no-body`, in theme.css).
  el.addEventListener('click', e => {
    const row = e.target.closest('.sb-pick[data-key]');
    if (!row) return;
    const key = Number(row.dataset.key);
    window.dispatchEvent(new CustomEvent('sb-pick', { detail: { key: Number.isFinite(key) ? key : row.dataset.key, bot: true } }));
  });
  let fitter = null;
  let drawnKey = '';

  const row = r => `
    <div class="sb-row${r.local ? ' sb-you' : ''}${r.dead ? ' sb-dead' : ''}${r.bot ? ' sb-pick' : ''}"${r.bot && r.key != null ? ` data-key="${esc(r.key)}"` : ''}>
      ${r.icon ? `<img class="sb-icon" alt="" src="${esc(r.icon)}">` : '<span class="sb-icon"></span>'}
      <b class="sb-name">${esc(r.name)}</b>
      <span class="sb-tag">${r.dead ? 'Dead' : r.local ? 'You' : ''}</span>
      <b class="sb-num sb-score">${esc(r.score)}</b><b class="sb-num">${esc(r.kills)}</b><b class="sb-num sb-hs">${esc(r.headshots ?? 0)}</b>
      <b class="sb-num">${esc(r.deaths)}</b><b class="sb-num">${esc(r.ping)}</b>
    </div>`;
  const panel = t => `
    <div class="sb-head">
      ${t.flag ? `<img class="sb-flag" alt="" src="${esc(t.flag)}">` : '<span class="sb-flag"></span>'}
      <div class="sb-side"><b>${esc(t.name)}</b><span>${esc(t.faction)}  ·  ${t.total} ${t.total === 1 ? 'player' : 'players'}</span></div>
      <div class="sb-count"><b>${esc(t.count ?? '–')}</b><span>${esc(t.countLabel)}</span></div>
    </div>
    <div class="sb-cols"><span>Score</span><span>Kills</span><span title="Headshots">HS</span><span>Deaths</span><span>Ping</span></div>
    <div class="sb-rows">${t.rows.map(row).join('')}</div>
    ${t.more ? `<div class="sb-more">+${t.more} more</div>` : ''}`;

  /** The rows that fit `maxRows`: the top of the list, and the local player's
   *  own row in the last place when he is further down. */
  function fit(team, maxRows) {
    const rows = team.rows;
    if (rows.length <= maxRows) return { ...team, total: rows.length, more: 0 };
    let shown = rows.slice(0, maxRows);
    const mine = rows.findIndex(r => r.local);
    if (mine >= maxRows) shown = [...rows.slice(0, maxRows - 1), rows[mine]];
    return { ...team, rows: shown, total: rows.length, more: rows.length - shown.length };
  }

  /** How many rows fit the stage's height (the window's, at the UI's scale):
   *  a margin above and below, the header and the column labels, the
   *  "+N more" line, and 54 px a row (48 and the gap). */
  function rowsThatFit() {
    const h = parseFloat(stage.style.height) || STAGE_H;
    return Math.max(4, Math.floor((h - 2 * MARGIN - HEAD - MORE) / ROW));
  }

  return {
    el,
    get shown() { return !el.hidden; },
    /** `model`: `{ teams: { 1: team, 2: team } }`, each `{ name, faction,
     *  flag, count, countLabel, rows }`. Redrawn only when it changes. */
    show(model) {
      if (el.hidden) {
        el.hidden = false;
        // The whole window at the UI's scale, so a tall window lists more.
        if (!fitter) fitter = fitStage(el, stage, { fill: true });
        else fitter.fit();
        // The game's HUD goes while the board is up (the owner, 2026-11-15:
        // "hide the underlying HUD when we look at the score board").
        document.documentElement.classList.add('sb-open');
      }
      const maxRows = rowsThatFit();
      const key = JSON.stringify([model, maxRows]);
      if (key !== drawnKey) {
        drawnKey = key;
        el.querySelector('.sb-axis').innerHTML = panel(fit(model.teams[1], maxRows));
        el.querySelector('.sb-allied').innerHTML = panel(fit(model.teams[2], maxRows));
      }
    },
    hide() {
      el.hidden = true;
      document.documentElement.classList.remove('sb-open');
    },
  };
}
