// Local mod (features/multiplayer-options-credits-design): CONNECTION LOST,
// the owner's Figma frame "In battle / Connection lost (reconnecting)"
// (2026-11-18, "Connection lost").
//
// A LAN room whose socket dropped holds the player's slot for 30 s
// (server/room.mjs `hold`). Meanwhile this card counts down over the battle
// and the page keeps asking the room server whether the room is there
// (`/netcode/rooms`); once it is, the page reloads into it with the word its
// HELLO gave it (`?resume=`), and the server gives it the same slot, side and
// score. When the time runs out the page says the connection is lost
// (`ui/room-message.js` `lost`) with its Try again.

import { esc, useTheme } from './stage.js';

/** How often the room server is asked while the card is up. */
export const RETRY_MS = 2000;

/**
 * @param {object} o
 * @param {string} o.code               the room's code
 * @param {number} o.seconds            how long the slot is held
 * @param {() => Promise<boolean>} o.roomIsThere  the room server lists the room
 * @param {() => void} o.onBack         the room is there: rejoin it
 * @param {() => void} o.onLeave        out of the room (the button)
 * @param {() => void} o.onExpired      the time ran out
 * @param {HTMLElement} [o.host]
 * @param {() => number} [o.now]
 */
export function startReconnect({ code, seconds, roomIsThere, onBack, onLeave, onExpired, host = document.body, now = () => performance.now() }) {
  useTheme();
  const total = Math.max(1, seconds) * 1000;
  const startedAt = now();
  const el = document.createElement('div');
  el.className = 'ui-modal rc-modal';
  el.tabIndex = -1;
  el.innerHTML = `
    <div class="ui-dialog rc-dialog" role="alertdialog" aria-modal="true" aria-labelledby="rc-title">
      <div class="ui-kicker rc-kicker">Connection lost</div>
      <h2 id="rc-title"><span class="rc-word">Reconnecting…</span> <span class="rc-left"></span></h2>
      <div class="rc-bar" aria-hidden="true"><i></i></div>
      <p>Your place in room ${esc(code ?? '')}, your side and your score are kept for ${Math.round(total / 1000)} seconds.
        The battle goes on without you meanwhile.</p>
      <button type="button" class="ui-btn3 rc-leave">Leave the room</button>
    </div>`;
  host.append(el);
  try { document.exitPointerLock?.(); } catch { /* not locked */ }
  // The page under the card must not hear its keys.
  for (const type of ['keydown', 'keyup', 'keypress']) el.addEventListener(type, e => e.stopPropagation());
  el.addEventListener('pointerdown', e => e.stopPropagation());
  el.focus();

  let done = false;
  let asking = false;
  const finish = () => { done = true; clearInterval(tick); clearInterval(ask); };
  el.querySelector('.rc-leave').addEventListener('click', () => { finish(); onLeave(); });

  function paint() {
    const left = Math.max(0, total - (now() - startedAt));
    el.querySelector('.rc-left').textContent = `${Math.ceil(left / 1000)} s`;
    el.querySelector('.rc-bar i').style.width = `${(left / total) * 100}%`;
    if (left <= 0 && !done) {
      finish();
      el.remove();
      onExpired();
    }
  }
  async function check() {
    if (done || asking) return;
    asking = true;
    let there = false;
    try { there = await roomIsThere(); } catch { there = false; }
    asking = false;
    if (!there || done) return;
    finish();
    el.querySelector('.rc-word').textContent = 'Rejoining…';
    el.querySelector('.rc-kicker').textContent = 'Connection back';
    onBack();
  }
  const tick = setInterval(paint, 250);
  const ask = setInterval(check, RETRY_MS);
  paint();
  check();

  return {
    el,
    get done() { return done; },
    stop() { finish(); el.remove(); },
  };
}
