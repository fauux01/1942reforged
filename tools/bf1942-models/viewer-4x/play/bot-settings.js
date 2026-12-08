// The Instant Battle screen's bot settings, viewer-authored.
//
// The retail left column (CUSTOM/EASY/NORMAL/HARD, OVERALL DIFFICULTY, AI
// SKILLS, PLAYER DEATH TICKET PENALTY, ENEMY VS. FRIENDLY UNITS RATIO and the
// PERFORMANCE block) is switched off — `menu-screen.js` `SHOW_BOT_SETTINGS` —
// because most of it never meant anything here and what did mapped awkwardly
// onto the viewer's own bot model. What the viewer actually takes into a
// battle is two numbers, so the column is now two controls:
//
//   NUMBER OF BOTS      the total across both sides (skirmish.js splits it
//                       between the teams, odd counts leaving the extra body
//                       on the player's side)
//   BOT INTELLIGENCE    the bots' skill, five steps: 0.10 / 0.25 / 0.50 /
//                       0.75 / 1.00. The strategist — which doctrine orders
//                       the bots (`doctrine.js`: the engine's SAI, the
//                       garrison, the squads) — is a separate axis chosen on
//                       the URL today; until it gets a control of its own the
//                       slider carries the caption BF1942 EQUIVALENT.
//
// Local mod: two more under them, how the round ends (the owner, 2026-11-14:
// "choose ticket amount, or timer, timer is displayed in that empty square
// between tickers of teams"). Both are retail's own rows of
// `menu/CreateGameMenuPage1`, with its own labels, in the same troughs:
//
//   TICKETS:            a share of the level's own tickets, in percent, as
//                       retail's row is (`Host/Create/Tickets`, 10..1000 %,
//                       `game.serverTicketRatio`): `map.html`'s `?tickets=`
//                       is that share over 100. 200 % is the page's default.
//   ROUND TIME LIMIT:   minutes, OFF for none (`Host/Create/GameTime`,
//                       `game.serverGameTime`): `map.html`'s `?gameTime=`.
//                       Past it the side with the larger share of its
//                       starting tickets wins (ledger ROUND-3).
//
// Drawn with the menu pack's own face and fills so it sits on the screen the
// way the retail sliders did; hit-tested before the layout walk in
// `skirmish.js` (what this module draws is not in `menu-layout.json`, so the
// layout walk cannot see it).

import { drawBitmapText, rgb } from './menu-screen.js';

/** The five intelligence steps, as `map.html`'s `?botSkill=` takes them. */
export const BOT_SKILL_STEPS = [0.10, 0.25, 0.50, 0.75, 1.00];

/** The bot count's ceiling — `map.html` clamps `?botCount=` to the same number.
 *  (Local mod: the retail 32, raised to 256.) */
export const MAX_BOTS = 256;

// Geometry, in the menu's 800x600 virtual units. The column takes over the
// retail bot settings' own area under the INSTANT BATTLE tab: the rows ran
// x 31..177, and the troughs reuse the CUSTOM/EASY row rect's width so the
// column keeps the plate's rhythm.
const COL_X = 31;
const COL_W = 146;
const ROW_H = 14;

// The box the two controls sit in: the LEVELS list's own plate, so the column
// reads as the same kind of panel as the list it stands beside. It starts
// under the INSTANT BATTLE tab (y 125..157) and runs past CAPTION_Y.
//
// The plate's art fills only the top-left 182x190 of its 256x256 texture (the
// rest is clear), so the source is that corner, stretched into the box.
const BOX = [25, 160, 158, 212];
const BOX_PLATE = 'menu_singlepl_levellist_256x256';
const BOX_ART = [0, 0, 182, 190];

const COUNT_LABEL_Y = 168;
const COUNT_Y = 188;
const SKILL_LABEL_Y = 222;
const SKILL_Y = 242;
const CAPTION_Y = 264;
// Local mod (2026-11-14): the round's two rows, under the caption; the box
// runs on down the retail column's empty plate to take them.
const TICKETS_LABEL_Y = 284;
const TICKETS_Y = 304;
const TIME_LABEL_Y = 330;
const TIME_Y = 350;

/** The TICKETS stops, percent of the level's own count. Retail's row takes
 *  10..1000; the page's default doubles the level's (`map.html`). */
export const TICKET_PERCENT_STEPS = [10, 25, 50, 75, 100, 150, 200, 300, 500, 1000];
export const DEFAULT_TICKET_PERCENT = 200;
/** The ROUND TIME LIMIT stops, minutes; 0 is none (retail's own 0). */
export const GAME_TIME_STEPS = [0, 1, 2, 5, 10, 15, 20, 30, 45, 60, 90];

const GREEN = [0.4922, 0.5352, 0.2891, 1.0];
const FRAME = [0.5468, 0.5468, 0.5468, 1.0];
const WHITE = [1, 1, 1];
const INK = [0.78, 0.78, 0.78];

/** The trough the bot count is set in. */
export const botCountRect = () => [COL_X, COUNT_Y, COL_W, ROW_H];
/** The trough the intelligence slider is set in. */
export const botSkillRect = () => [COL_X, SKILL_Y, COL_W, ROW_H];
/** The trough the round's tickets are set in (local mod, 2026-11-14). */
export const ticketsRect = () => [COL_X, TICKETS_Y, COL_W, ROW_H];
/** The trough the round's time limit is set in (local mod, 2026-11-14). */
export const gameTimeRect = () => [COL_X, TIME_Y, COL_W, ROW_H];

/** Where the pointer is in the bot settings, in virtual units: one of the
 *  two troughs, with the fraction across it (0..1) the click lands at. */
export function hitBotSettings(x, y) {
  if (inTrough(botCountRect(), x, y)) return { kind: 'botCount', frac: frac(botCountRect(), x) };
  if (inTrough(botSkillRect(), x, y)) return { kind: 'botSkill', frac: frac(botSkillRect(), x) };
  if (inTrough(ticketsRect(), x, y)) return { kind: 'tickets', frac: frac(ticketsRect(), x) };
  if (inTrough(gameTimeRect(), x, y)) return { kind: 'gameTime', frac: frac(gameTimeRect(), x) };
  return null;
}

const inTrough = (r, x, y) =>
  x >= r[0] && x < r[0] + r[2] && y >= r[1] && y < r[1] + r[3];
const frac = (r, x) => Math.min(1, Math.max(0, (x - r[0]) / r[2]));

/** A click fraction to a bot count, in twos: 0, 2, 4 ... 32. */
export function fracToBotCount(f) {
  const steps = MAX_BOTS / 2;
  return 2 * Math.min(steps, Math.max(0, Math.round(f * steps)));
}

/** A click fraction to an intelligence step, quantised to the five stops. */
export function fracToBotSkill(f) {
  return BOT_SKILL_STEPS[Math.min(BOT_SKILL_STEPS.length - 1,
                                  Math.max(0, Math.floor(f * BOT_SKILL_STEPS.length)))];
}

/** A click fraction to one of `steps`, quantised to the stops. */
export function fracToStep(f, steps) {
  return steps[Math.min(steps.length - 1, Math.max(0, Math.floor(f * steps.length)))];
}

/** The stop of `steps` nearest `value`, as an index: a hand-typed URL value
 *  still lights the trough. */
function nearestStep(steps, value) {
  let best = 0;
  for (let i = 1; i < steps.length; i++) {
    if (Math.abs(steps[i] - value) < Math.abs(steps[best] - value)) best = i;
  }
  return best;
}

/** The controls, over the level plate's left column. `env` is the menu
 *  pack's (texture/font/tint); `state` carries `botCount` and `botSkill`. */
export function paintBotSettings(ctx, env, state) {
  const font = env.font('standard6');
  if (!font) return;

  box(ctx, env);
  label(ctx, env, font, 'NUMBER OF BOTS:', COUNT_LABEL_Y);
  const count = Math.max(0, Math.min(MAX_BOTS, state.botCount | 0));
  trough(ctx, botCountRect(), count / MAX_BOTS);
  value(ctx, env, font, String(count), botCountRect());

  label(ctx, env, font, 'BOT INTELLIGENCE:', SKILL_LABEL_Y);
  // The nearest of the five stops, so a hand-typed `?botSkill=` still shows.
  const steps = BOT_SKILL_STEPS.length;
  let level = 0;
  for (let i = 1; i < steps; i++) {
    if (Math.abs(BOT_SKILL_STEPS[i] - state.botSkill)
        < Math.abs(BOT_SKILL_STEPS[level] - state.botSkill)) level = i;
  }
  trough(ctx, botSkillRect(), (level + 1) / steps);
  value(ctx, env, font, state.botSkill.toFixed(2), botSkillRect());

  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = false;
  drawBitmapText(ctx, font, env.tint, 'BF1942 EQUIVALENT',
                 COL_X + 1, CAPTION_Y, INK);

  // Local mod (2026-11-14): how the round ends, retail's own two rows.
  const percent = Number(state.ticketPercent) || DEFAULT_TICKET_PERCENT;
  label(ctx, env, font, 'TICKETS:', TICKETS_LABEL_Y);
  trough(ctx, ticketsRect(), (nearestStep(TICKET_PERCENT_STEPS, percent) + 1) / TICKET_PERCENT_STEPS.length);
  value(ctx, env, font, `${Math.round(percent)}%`, ticketsRect());

  const minutes = Math.max(0, Number(state.gameTime) || 0);
  label(ctx, env, font, 'ROUND TIME LIMIT:', TIME_LABEL_Y);
  trough(ctx, gameTimeRect(), minutes > 0
    ? (nearestStep(GAME_TIME_STEPS, minutes) + 1) / GAME_TIME_STEPS.length : 0);
  value(ctx, env, font, minutes > 0 ? `${+minutes.toFixed(2)} MIN` : 'OFF', gameTimeRect());
}

/** The panel behind the two controls, the way the LEVELS list has its plate. */
function box(ctx, env) {
  const [x, y, w, h] = BOX;
  const img = env.texture(BOX_PLATE);
  ctx.globalAlpha = 1;
  if (img) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, ...BOX_ART, x, y, w, h);
    return;
  }
  ctx.fillStyle = rgb(FRAME);
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#000';
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
}

function label(ctx, env, font, text, y) {
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = false;
  drawBitmapText(ctx, font, env.tint, text, COL_X + 1, y, WHITE);
}

/** The retail sliders' own look: a grey frame around a black well, the
 *  selection in the box's select green. */
function trough(ctx, r, filled) {
  const [x, y, w, h] = r;
  ctx.globalAlpha = 1;
  ctx.fillStyle = rgb(FRAME);
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#000';
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  if (filled > 0) {
    ctx.fillStyle = rgb(GREEN);
    ctx.fillRect(x + 1, y + 1, Math.round((w - 2) * Math.min(1, filled)), h - 2);
  }
}

function value(ctx, env, font, text, r) {
  const width = measure(font, text);
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = false;
  drawBitmapText(ctx, font, env.tint, text, r[0] + r[2] - width - 4, r[1] + 2, WHITE);
}

function measure(font, text) {
  let w = 0;
  for (const ch of text) {
    const g = font.meta.glyphs[ch.charCodeAt(0)];
    if (g) w += g[0] + g[1] + g[2];
  }
  return w;
}
