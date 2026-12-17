// Local mod: P pauses the page's own game, as it does in the retail game
// (`c_GITogglePause` on IDKey_P in the common control map). The world gets no
// time while paused: the frame runs with dt 0 for everything but the free
// camera (map.html `frameBody`), so no tick is stepped, no bot thinks, nothing
// flies and no clip advances, and the picture stays up. The free camera keeps
// the frame's time and the mouse stays the view's, so a frozen battle can be
// flown round and framed for a screenshot (the owner, 2026-11-15: "im making
// loading screens"); H hides the card with the HUD. The page's sound is
// suspended with it. P again is the only way back: a click is the free
// camera's, to take the mouse. A game a server runs (a room, a sidecar) or a
// replay is not the page's to stop: retail's own pause there is the admin's
// `toggleGamePause`, and the replay has its own play / pause.

import { useTheme } from './ui/stage.js';
import { setClockPaused } from './game-clock.js';

/**
 * @param {object} page
 * @param {HTMLElement} page.stage            the 3D view's box
 * @param {() => boolean} page.allowed        false on a server or in a replay
 * @param {() => AudioContext|null} page.audioContext
 */
export function createGamePause(page) {
  useTheme();
  const card = document.createElement('div');
  card.className = 'ui-paused';
  card.hidden = true;
  card.setAttribute('role', 'status');
  card.innerHTML = '<div class="ui-kicker">Game paused</div><b>Paused</b>'
    + '<span><span class="ui-key">P</span>Resume</span>';
  page.stage.append(card);

  let paused = false;

  function set(on) {
    on = !!on;
    if (on === paused) return paused;
    if (on && !page.allowed()) return false;
    paused = on;
    card.hidden = !on;
    setClockPaused(on);
    const ctx = page.audioContext?.();
    if (ctx) (on ? ctx.suspend() : ctx.resume()).catch?.(() => {});
    return paused;
  }

  return {
    get paused() { return paused; },
    set,
    toggle: () => set(!paused),
  };
}
