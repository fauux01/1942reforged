// Local mod (2026-11-21): a small prompt under the crosshair when a seat is
// in reach on foot. Retail shows none (the owner: "add a lil hud or text
// display showing Press E when you can enter a vehicle ... subtle but
// visible").
//
// - A free seat in reach (`vehicle-entry.js` `nearEntry`, the same 4 Hz sweep
//   the touch screen's USE button reads): `[E] Enter Willys`.
// - Otherwise a seat a bot of the player's side holds (`takeBotSeat`, three
//   presses inside 0.9 s, page-input.js): `[E] x3 Take over Willys`.
//
// The key is the profile's own `c_PIUse` (`controls.hintText`), the name the
// kill feed's lexicon gives the hull or its template spaced (`BF109` ->
// `BF 109`). Only on foot, alive and in play, with no screen, map, menu or
// chat line up. `?entryprompt=0` turns it off.

export const ENTRY_PROMPT = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('entryprompt') !== '0',
  /** How often a bot's seat is looked for (s); the free seat comes off the
   *  page's own sweep. */
  botEvery: 0.25,
};

/**
 * `page`: `nearEntry()` (the free seat the sweep offers, or null),
 * `botEntry()` (the seat in reach a friendly bot holds, or null),
 * `active()` (on foot, alive, in play, nothing up over the game),
 * `useKey()` (the key's name), `vehicleName(template)`,
 * `parent` (the element to draw in).
 */
export function createEntryPrompt(page) {
  if (typeof document === 'undefined') return { tick() {}, state: () => null };
  const el = document.createElement('div');
  el.className = 'entry-prompt';
  el.setAttribute('aria-live', 'polite');
  el.innerHTML = '<span class="ep-key"></span><span class="ep-times"></span><span class="ep-text"></span>';
  (page.parent ?? document.body).append(el);
  const keyEl = el.querySelector('.ep-key');
  const timesEl = el.querySelector('.ep-times');
  const textEl = el.querySelector('.ep-text');
  let botClock = 0;
  let botSeat = null;
  let shown = null;            // the line drawn, or null
  const set = (node, value) => { if (node.textContent !== value) node.textContent = value; };

  function line() {
    if (!ENTRY_PROMPT.on || !page.active?.()) return null;
    const free = page.nearEntry?.() ?? null;
    if (free) return { take: false, entry: free };
    return botSeat ? { take: true, entry: botSeat } : null;
  }

  return {
    /** Once a frame. */
    tick(dt) {
      botClock -= dt;
      if (botClock <= 0) {
        botClock = ENTRY_PROMPT.botEvery;
        botSeat = ENTRY_PROMPT.on && page.active?.() && !page.nearEntry?.() ? page.botEntry?.() ?? null : null;
      }
      const want = line();
      const key = want ? `${want.take}|${want.entry.control ?? want.entry.vehicle?.name}` : null;
      if (key === shown) return;
      shown = key;
      el.classList.toggle('show', !!want);
      if (!want) return;
      const template = String(want.entry.vehicle?.userData?.control ?? want.entry.control ?? want.entry.vehicle?.name ?? '');
      set(keyEl, page.useKey?.() ?? 'E');
      set(timesEl, want.take ? '×3' : '');
      timesEl.hidden = !want.take;
      set(textEl, `${want.take ? 'Take over' : 'Enter'} ${page.vehicleName?.(template) ?? template}`);
    },
    state: () => (shown ? { line: `${keyEl.textContent}${timesEl.textContent ? ` ${timesEl.textContent}` : ''} ${textEl.textContent}` } : null),
  };
}
