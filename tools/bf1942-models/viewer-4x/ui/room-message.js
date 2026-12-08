// Local mod (features/multiplayer-options-credits-design): the multiplayer
// messages of the new UI, the owner's Figma frame "Multiplayer / Messages"
// (2026-11-17, "Multiplayer messages").
//
// One dialog, worded per failure the room client really reports
// (`net-room.js` `roomIssueShow`: the room server's close codes, a socket
// that never opened, a joined room whose socket dropped) and the LAN
// screen's address check. The Figma frame's "different version" waits for
// the room server to say it.

import { esc } from './stage.js';

/** Each kind: tone (`error` or `info`), kicker, title and body, given
 *  `{ code, host }`, and which actions it offers. */
export const ROOM_MESSAGES = {
  unreachable: { tone: 'error', kicker: 'Can\'t connect', title: () => 'Can\'t reach the host',
    body: ({ host }) => `Nothing answered${host ? ` at ${host}` : ''}. Check the address, that the host's game is still open, and that their computer allows incoming connections.`,
    actions: ['retry', 'back', 'solo'] },
  room_full: { tone: 'info', kicker: 'Room full', title: ({ code }) => (code ? `Room ${code} is full` : 'The room is full'),
    body: () => 'Every slot is taken. Try again in a moment, or pick another room.', actions: ['retry', 'back'] },
  bad_room: { tone: 'error', kicker: 'No such room', title: ({ code }) => (code ? `No room called ${code}` : 'No room with that code'),
    body: () => 'Room codes are 3 to 24 letters, numbers, - or _. Check the code, or make the room from Create game.', actions: ['back', 'solo'] },
  bad_name: { tone: 'error', kicker: 'Name', title: () => 'That name can\'t be used',
    body: () => 'Pick another name in Options or on the multiplayer screen, then join again.', actions: ['back'] },
  lost: { tone: 'error', kicker: 'Connection lost', title: () => 'You lost the connection to the room',
    body: ({ code }) => `The host's game may have closed, or the network dropped.${code ? ` Try again to rejoin room ${code}.` : ''}`, actions: ['retry', 'back', 'solo'] },
  // Local mod (the host menu): the host's own actions, and a locked room.
  kicked: { tone: 'info', kicker: 'Removed', title: () => 'The host removed you from the room',
    body: ({ code }) => `You can join another room, or play on your own.${code ? ` Room ${code} may take you back later.` : ''}`, actions: ['back', 'solo'] },
  room_ended: { tone: 'info', kicker: 'Room closed', title: () => 'The host closed the room',
    body: () => 'The battle is over for everyone in it. Pick another room or make your own.', actions: ['back', 'solo'] },
  room_locked: { tone: 'info', kicker: 'Room locked', title: ({ code }) => (code ? `Room ${code} is locked` : 'The room is locked'),
    body: () => 'The host is not letting anyone new in right now. Try again later, or pick another room.', actions: ['retry', 'back'] },
  handler_error: { tone: 'error', kicker: 'Server problem', title: () => 'The room server had a problem',
    body: () => 'Try again. If it keeps happening, the host can restart the LAN game.', actions: ['retry', 'back'] },
};
// (With the new UI a dropped room first shows `ui/reconnect.js`'s countdown;
// `lost` is what follows when the time runs out.)
ROOM_MESSAGES.no_peer = ROOM_MESSAGES.lost;
ROOM_MESSAGES.silent_timeout = ROOM_MESSAGES.lost;

const LABELS = { retry: 'Try again', back: 'Back to multiplayer', solo: 'Play solo', ok: 'OK' };

/**
 * A message dialog appended to `host` (fixed over the window). `show(kind,
 * info, handlers)` with `handlers` `{ retry, back, solo }` (an action whose
 * handler is missing is not offered) and `escape` (Escape's, if any);
 * `hide()`; `isOpen`.
 */
export function createMessageDialog(host = document.body) {
  const modal = document.createElement('div');
  modal.className = 'ui-modal rm-modal';
  modal.hidden = true;
  host.append(modal);
  let handlers = {};
  modal.addEventListener('click', event => {
    const act = event.target.closest('[data-act]')?.dataset.act;
    if (act && handlers[act]) handlers[act]();
  });
  modal.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'Escape' && handlers.escape) { event.preventDefault(); handlers.escape(); }
  });
  modal.addEventListener('pointerdown', event => event.stopPropagation());
  return {
    show(kind, info = {}, on = {}) {
      const m = ROOM_MESSAGES[kind] ?? { tone: 'error', kicker: 'Room', title: () => 'The room closed',
        body: () => (info.reason ? `The room server said: ${info.reason}.` : ''), actions: ['retry', 'back', 'solo'] };
      handlers = on;
      const acts = m.actions.filter(a => on[a]);
      modal.innerHTML = `<div class="ui-dialog rm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="rm-title" data-tone="${m.tone}">
        <div class="rm-kicker">${esc(m.kicker)}</div>
        <h2 id="rm-title">${esc(m.title(info))}</h2>
        <p>${esc(m.body(info))}</p>
        <div class="rm-actions">${acts.map((a, i) => `<button type="button" class="${i === 0 ? 'ui-btn2' : 'ui-btn3'}" data-act="${a}">${LABELS[a]}</button>`).join('')}</div>
      </div>`;
      modal.hidden = false;
      modal.dataset.kind = kind;
      try { document.exitPointerLock?.(); } catch { /* not locked */ }
      modal.querySelector('[data-act]')?.focus();
    },
    hide() { modal.hidden = true; },
    get isOpen() { return !modal.hidden; },
    get kind() { return modal.hidden ? null : modal.dataset.kind; },
    el: modal,
  };
}
