// Local mod: the round's time limit on the HUD (the owner, 2026-11-14:
// "choose ticket amount, or timer, timer is displayed in that empty square
// between tickers of teams").
//
// The limit itself is the engine's (ledger ROUND-3): `game.serverGameTime`,
// minutes, which `Setup::startHostGame` turns into whole seconds at
// `GameServer+0xe0`; `gameStatusPlaying` compares it with the round's playing
// time every tick and, once past it, gives the round to the side with the
// larger share of its starting tickets in Conquest and Co-op (the larger team
// score in CTF and TDM; equal is a draw). The page already plays that rule:
// `round-state.js` `decideOnTime`, fed by `map.html`'s `?gameTime=`. What
// this adds is the readout, which retail never drew on the HUD: the time
// left, as mm:ss, in the middle box of `icon_ticketbar` (the 256x32 plate's
// art has three boxes; the two outer ones hold the ticket counts, the middle
// one is empty in every shipped layout).
//
// One text leaf, added to the loaded layout's `tickets` group the way
// `stamina.js` adds the stamina bar, so it rides the group's own anchor
// (`hud.js` `groupAnchor`) and stays centred between the two counters on
// any screen shape. It is drawn in the HUD's own bitmap Trebuchet, with the
// counters' one-unit black shadow under it. The counters' 14 px face is too
// wide for "88:88" in the 34-unit box, so it is the layout's 8 px one.

/** The variables the leaf reads: the string, and whether to draw it. */
export const ROUND_TIME_VAR = 'Ticket/RoundTime';
export const SHOW_ROUND_TIME_VAR = 'Ticket/ShowRoundTime';

/** The middle box of `icon_ticketbar`, in the plate's own 256x32 units:
 *  measured off the art (texels 282..420 of 1024 across, 4..92 of 128 down,
 *  at four texels a unit). */
const BOX = { x: 70.5, w: 34.5, y: 1, h: 22 };
const FONT = 'trebuchet_ms8';
/** The font's line height (`fontFiles.trebuchet_ms8.lineHeight`). */
const LINE = 11;

/** `seconds` left as mm:ss, rounded up so the readout says 00:00 on the tick
 *  the round ends. Minutes past 99 keep counting (a 120-minute limit reads
 *  120:00). */
export function formatRoundTime(seconds) {
  const s = Math.max(0, Math.ceil(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/** Seconds left on a round (`round-state.js`), or null when it has no limit. */
export function roundTimeLeft(round) {
  if (!round || !(round.gameTime > 0)) return null;
  return Math.max(0, round.gameTime - (Number(round.clock) || 0));
}

/**
 * Add the readout to a loaded layout (`hud-layout.json` in `hud.js` `load`,
 * `spawn-layout.json` in `deploy-screen.js`): two text leaves in the
 * `tickets` group, the shadow first, placed on the group's own
 * `icon_ticketbar` picture so a layout that moves the plate moves the box.
 */
export function addRoundTimer(layout) {
  const group = layout?.groups?.tickets;
  if (!group?.elements || group.elements.some(el => el.localRoundTime)) return;
  const plate = group.elements.find(el => el.texture === 'icon_ticketbar') ?? group;
  const [px, py, pw, ph] = plate.rect || [620, 4, 256, 32];
  const sx = pw / 256, sy = ph / 32;
  const x = px + BOX.x * sx;
  const w = BOX.w * sx;
  const y = Math.round(py + (BOX.y + BOX.h / 2) * sy - LINE / 2);
  const when = [
    { var: 'ShowTicket', op: 'eq', value: true },
    { var: SHOW_ROUND_TIME_VAR, op: 'eq', value: true },
  ];
  const leaf = (dx, dy, color) => ({
    kind: 'text', localRoundTime: true, rect: [x + dx, y + dy, w, LINE + 2],
    color, when, font: FONT, align: 'center', text: '00:00', var: ROUND_TIME_VAR,
  });
  group.elements.push(leaf(1, 1, [0, 0, 0, 1]), leaf(0, 0, [1, 1, 1, 1]));
}

/** Feed the two variables from the live round: the string while it has a
 *  limit, nothing at all (both unset, the leaves culled) while it has none. */
export function feedRoundTimer(vars, round) {
  const left = roundTimeLeft(round);
  if (left == null) {
    vars[SHOW_ROUND_TIME_VAR] = false;
    vars[ROUND_TIME_VAR] = undefined;
    return false;
  }
  vars[SHOW_ROUND_TIME_VAR] = true;
  vars[ROUND_TIME_VAR] = formatRoundTime(left);
  return true;
}
