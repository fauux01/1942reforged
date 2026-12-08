// Local mod (features/multiplayer-options-credits-design): the fan-project
// notice every menu screen carries along its foot, and the rights-holder
// dialog its contact button opens. The owner, 2026-11-17: "somewhere that
// always says in the menu [...] this is unlicensed and unofficial [...]
// non-profit fan made etc, and a button for github/contact if someone
// request the future page to be shut down". The Figma component is
// "Footer / Fan notice"; the dialog is "Rights holder contact (dialog)".
//
// The words are a draft, not legal advice. The links are `project-links.js`.

import { esc } from './stage.js';
import { PROJECT_LINKS, issuesUrl } from './project-links.js';

const GH = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>';
const MAIL = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><rect x="1.5" y="3" width="13" height="10" rx="1.5" stroke="currentColor" stroke-width="1.3"/><path d="M2 4l6 5 6-5" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';

// Local mod (features/reforged-logo): with the menu's mark now the owner's
// "1942 Reforged", the notice says what the game is, in so many words (the
// owner, 2026-11-18: "be open about it being a heavily modified Battlefield
// 1942 web clone").
export const FAN_NOTICE_TEXT = '1942 Reforged is an unofficial, heavily modified browser remake of Battlefield 1942: free and non-profit. '
  + 'Not affiliated with, endorsed or sponsored by Electronic Arts Inc. or DICE. Battlefield and Battlefield 1942 are trademarks of Electronic Arts Inc.';

const NOT_SET = 'Not set up yet';

/** Open `url` in a new tab, or nothing while it is not set. */
function open(url) { if (url) window.open(url, '_blank', 'noopener'); }

/**
 * The footer, for a 1920x1080 `.ui-stage`: badge, notice, GitHub and the
 * rights-holder button. `onContact` opens the dialog (`rightsDialog`).
 */
export function createFanNotice({ onContact }) {
  const el = document.createElement('footer');
  el.className = 'ui-fan';
  el.innerHTML = `
    <span class="ui-fan-badge">Fan project</span>
    <p>${esc(FAN_NOTICE_TEXT)}</p>
    <button type="button" class="ui-fan-btn" data-act="github" ${PROJECT_LINKS.github ? '' : `disabled title="${NOT_SET}"`}>${GH}<span>GitHub</span></button>
    <button type="button" class="ui-fan-btn" data-act="contact">${MAIL}<span>Rights holder? Contact us</span></button>`;
  el.querySelector('[data-act="github"]').addEventListener('click', () => open(PROJECT_LINKS.github));
  el.querySelector('[data-act="contact"]').addEventListener('click', () => onContact?.());
  // The menu's own keys must not see a click here as theirs.
  el.addEventListener('pointerdown', event => event.stopPropagation());
  return el;
}

/**
 * The rights-holder dialog, a `.ui-modal` appended to `host` (the screen,
 * not its stage, so it covers the window). Returns `{ open(), close(),
 * get isOpen }`; Escape and the backdrop close it.
 */
export function createRightsDialog(host) {
  const modal = document.createElement('div');
  modal.className = 'ui-modal ui-rights';
  modal.hidden = true;
  const issues = issuesUrl();
  const mail = PROJECT_LINKS.contact;
  modal.innerHTML = `
    <div class="ui-dialog" role="dialog" aria-modal="true" aria-labelledby="ui-rights-title">
      <button type="button" class="ui-rights-close" data-act="close">Close</button>
      <div class="ui-kicker">Rights holder request</div>
      <h2 id="ui-rights-title">Want something changed or taken down?</h2>
      <p>This is a free, non-commercial fan project. If you hold rights to anything used here (a name, logo, model, sound,
      map or the game itself), tell us. We reply within a week, and we take content down first and talk after.</p>
      <div class="ui-rights-help">
        <small>What helps us act quickly</small>
        <ul><li>Who you are, and who you represent</li><li>What content it is, and where you saw it</li><li>What you would like us to do</li></ul>
      </div>
      <div class="ui-rights-actions">
        <button type="button" class="ui-btn2" data-act="issue" ${issues ? '' : `disabled title="${NOT_SET}"`}>Open an issue on GitHub</button>
        <button type="button" class="ui-btn3" data-act="mail" ${mail ? '' : `disabled title="${NOT_SET}"`}>${mail ? `Email ${esc(mail)}` : 'Email us'}</button>
      </div>
      ${issues && mail ? '' : '<p class="ui-note">The contact links are not set up yet: the project has no public page or address so far.</p>'}
    </div>`;
  host.append(modal);
  const close = () => { modal.hidden = true; };
  modal.addEventListener('click', event => {
    const act = event.target.closest('[data-act]')?.dataset.act;
    if (event.target === modal || act === 'close') close();
    else if (act === 'issue') open(issues);
    else if (act === 'mail' && mail) location.href = `mailto:${mail}`;
  });
  modal.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } });
  modal.addEventListener('pointerdown', event => event.stopPropagation());
  return {
    open() { modal.hidden = false; modal.querySelector('[data-act="close"]').focus(); },
    close,
    get isOpen() { return !modal.hidden; },
  };
}
