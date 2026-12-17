// Local mod (features/multiplayer-options-credits-design): the CREDITS screen
// of the new front end, the owner's Figma frame "BATTLEFIELD 1942 / Credits".
// The owner, 2026-11-17: "we should have a credits page, I think the
// original game had that. We need that plus the work I've done and the
// original github repo we used as a starting platform".
//
// A tab of `play/front-end.js` beside the singleplayer menu, with the same
// top bar. Escape (or the nav) goes back. The fan-project notice and the
// rights-holder dialog are `fan-notice.js`'s.

import { esc, fitStage, useTheme } from './stage.js';
import { LOGO_URL, LOGO_ALT } from './map-copy.js';
import { PROJECT_LINKS } from './project-links.js';
import { createFanNotice, createRightsDialog } from './fan-notice.js';
import { addPhoneBar } from './phone-bar.js';

/** The credits, by section: [role, name, detail]. `owner` is the project's
 *  creator, `project-links.js`'s to fill in. */
export function creditSections({ owner = PROJECT_LINKS.owner } = {}) {
  const upstream = PROJECT_LINKS.upstream.replace(/^https?:\/\//, '');
  return [
    ['This project', [
      ['Created by', owner || 'The project\'s creator (name to come)', 'Design, direction, testing, maps and skins'],
      ['AI pair programmer', 'Claude, by Anthropic', 'Code, tools and research, under direction'],
    ]],
    ['Built on', [
      ['Starting point', 'bfstats, by skandia', `${upstream}  ·  MIT License. The in-browser engine, viewer and stats site (play.bfstats.io) this project grew from.`],
    ]],
    ['Open source', [
      ['Libraries', 'three.js and the other open-source libraries used', 'Licences are listed in the repository.'],
      ['Ocean waves', 'web-ocean, by Maksymilian Dendura', 'github.com/noniv/web-ocean  ·  MIT License. The wave spectrum, FFT and sun glitter of the simulated sea (?ocean=fft), cut to three scales for the game.'],
    ]],
    ['The original game', [
      ['Battlefield 1942  (2002)', 'Digital Illusions CE (DICE)', 'Developer. Published by Electronic Arts Inc. Maps, models, textures, sounds and music come from the original game.'],
      ['Expansions', 'The Road to Rome  ·  Secret Weapons of WWII', 'DICE and Electronic Arts. The Bf 110 comes from The Road to Rome.'],
    ]],
    ['Sound', [
      ['Distant gunfire reference', 'superphat, on Freesound', 'Recording #417690, used to tune the distant combat sound'],
      ['M2 flamethrower fire', 'AslakHostaker, on Freesound', 'freesound.org/people/AslakHostaker/sounds/395039  ·  CC0. Cut into the stream\'s start, loop and end.'],
      ['M2 flamethrower gas hiss', 'HunteR4708, on Freesound', 'freesound.org/people/HunteR4708/sounds/256511  ·  CC0. Cut into the hiss before the stream lights.'],
    ]],
    ['Models and effects', [
      ['M1 Carbine', 'roelandvermeulen, on Sketchfab', 'sketchfab.com/3d-models/m1-carbine-d9edbccc56fe4b6db765ebc494dc2ceb  ·  CC Attribution (CC BY 4.0). Changed: sights reworked and fitted to the game\'s hands and animations.'],
      ['PPSh-41', 'Michael Egorov, on Sketchfab', 'sketchfab.com/3d-models/ppsh-41-4b17940cceeb4e5da0bc4f4631d6d719  ·  CC Attribution (CC BY 4.0). Changed: reduced for the game, the jacket vents and drum detail baked into the texture, fitted to the game\'s hands and animations.'],
      ['M3 Grease Gun', 'FPReloads, on Sketchfab', 'sketchfab.com/3d-models/m3-grease-gun-58ff75f71cc04ecda241915e042917ff  ·  CC Attribution (CC BY 4.0). Changed: reduced for the game, fitted to the game\'s hands and animations.'],
      ['M2-2 flamethrower', 'Lorenzo Dragotto, on Sketchfab', 'sketchfab.com/3d-models/flamethrower-m2-2-daa437671b3e48379b198489fe795fb9  ·  CC Attribution (CC BY 4.0). Changed: reduced and retextured for the game, split into gun, tanks and hose, the hose rigged to hang between them.'],
      ['Panzerfaust', 'Tactical_Beard, on Sketchfab', 'sketchfab.com/3d-models/ww2-german-panzerfaust-b3e273099e8f4ef2ac59536c902adbac  ·  CC Attribution (CC BY 4.0). Changed: scaled to a Panzerfaust 60\'s size, fitted to the game\'s hands and animations.'],
      ['Medic and ammo bags', '1942 Reforged', 'Original models made for this game: the bags the medic and the engineer throw.'],
      ['Explosion and fire flipbooks', 'Unity Technologies, Unity Labs', 'unity.com/blog/engine-platform/free-vfx-image-sequences-flipbooks  ·  CC0. Explosion01 and Explosion02HD packed into the fireball sheet; Flame03 (hollow) into the flame the ground fires and wrecks burn with.'],
      ['Close-up flame idea', '@wolffo/three-fire', 'MIT License. A flame drawn as a box raymarched through noise; the shader here is written for this game.'],
    ]],
  ];
}

/**
 * @param {object} o
 * @param {HTMLElement} o.host
 * @param {(id: string) => void} o.onTab   the front end's tab switch
 * @param {string} [o.root]                the viewer root from this page
 */
export function createCreditsScreen({ host, onTab, root = '../' }) {
  useTheme();
  const el = document.createElement('div');
  el.className = 'ui-screen m-screen cr-screen';
  el.hidden = true;
  el.tabIndex = 0;
  el.setAttribute('aria-label', 'Credits');
  const sections = creditSections();
  const sectionHtml = ([title, entries]) => `
    <section class="cr-section"><h3>${esc(title)}</h3>
      ${entries.map(([role, name, detail]) => `<div class="cr-entry"><small>${esc(role)}</small><b>${esc(name)}</b>${detail ? `<span>${esc(detail)}</span>` : ''}</div>`).join('')}
    </section>`;
  el.innerHTML = `
    <div class="m-bg"><video muted loop playsinline preload="auto" aria-hidden="true"></video></div>
    <div class="ui-stage">
      <img class="ui-logo m-logo" alt="${LOGO_ALT}" src="${LOGO_URL}">
      <nav class="m-nav m-nav-main" aria-label="Game modes">
        <button type="button" data-tab="singleplay">Singleplayer</button>
        <button type="button" data-tab="multiplay">Multiplayer</button>
      </nav>
      <nav class="m-nav m-nav-util" aria-label="More">
        <button type="button" data-tab="options">Options</button>
        <button type="button" data-tab="replay">Replay</button>
        <button type="button" data-tab="credits" aria-current="page">Credits</button>
        <span class="m-sound-slot"></span>
      </nav>
      <div class="ui-rule m-divider"></div>
      <div class="cr-intro">
        <div class="ui-kicker">A fan project</div>
        <h1>Credits</h1>
        <p>Battlefield 1942 in the browser, made by fans for fans. It stands on the original game and on open-source
        work, and everyone it stands on is named here.</p>
        <div class="ui-panel cr-disclaimer">
          <div class="ui-kicker">Unofficial and non-commercial</div>
          <p>Not affiliated with, endorsed or sponsored by Electronic Arts Inc. or DICE. Battlefield, Battlefield 1942 and
          all related names, logos and game content belong to Electronic Arts Inc. and their other owners. Nothing here is sold.</p>
          <p class="cr-strong">If you hold rights to anything here and want it changed or removed, contact us and we will act on it.</p>
          <div class="cr-actions">
            <button type="button" class="ui-btn2" data-act="github" ${PROJECT_LINKS.github ? '' : 'disabled title="Not set up yet"'}>GitHub repository</button>
            <button type="button" class="ui-btn3" data-act="contact">Rights holder? Contact us</button>
          </div>
        </div>
      </div>
      <nav class="cr-index" aria-label="Credits sections">${sections.map(([title], i) => `<button type="button" data-sec="${i}"${i === 0 ? ' aria-current="true"' : ''}>${esc(title)}</button>`).join('')}</nav>
      <div class="cr-columns">
        <div>${sections.slice(0, 3).map(sectionHtml).join('')}</div>
        <div>${sections.slice(3).map(sectionHtml).join('')}</div>
      </div>
    </div>`;
  host.append(el);
  const stage = el.querySelector('.ui-stage');
  fitStage(el, stage, { phone: true });
  const rights = createRightsDialog(el);
  // Local mod (`ui/phone-bar.js`): the top bar on a phone held sideways.
  addPhoneBar(el, { onTab, title: 'Credits', onBack: () => onTab('singleplay'), openRights: () => rights.open() });
  // On a phone the sections are one scrolling panel with an index beside it
  // (Figma "Phone (landscape) / Credits"); hidden on a computer.
  const columns = el.querySelector('.cr-columns');
  const index = el.querySelector('.cr-index');
  index.addEventListener('click', e => {
    const b = e.target.closest('[data-sec]');
    if (!b) return;
    const target = columns.querySelectorAll('.cr-section')[Number(b.dataset.sec)];
    // (`.cr-columns` is positioned, so a section's offsetTop is within it.)
    if (target) columns.scrollTo({ top: Math.max(0, target.offsetTop - 12), behavior: 'smooth' });
    for (const x of index.querySelectorAll('button')) x.toggleAttribute('aria-current', x === b);
  });
  stage.append(createFanNotice({ onContact: () => rights.open() }));

  const video = el.querySelector('.m-bg video');
  video.src = `${root}maps/_shared/movies/background.webm`;

  for (const btn of el.querySelectorAll('nav button[data-tab]')) {
    btn.addEventListener('click', () => { if (!btn.disabled && btn.dataset.tab !== 'credits') onTab(btn.dataset.tab); });
  }
  el.querySelector('[data-act="github"]').addEventListener('click', () => { if (PROJECT_LINKS.github) window.open(PROJECT_LINKS.github, '_blank', 'noopener'); });
  el.querySelector('[data-act="contact"]').addEventListener('click', () => rights.open());
  el.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !rights.isOpen) { event.preventDefault(); onTab('singleplay'); }
  });

  return {
    el,
    rights,
    get hidden() { return el.hidden; },
    set hidden(on) {
      el.hidden = on;
      // The page's sound button sits in the nav while this screen is up, as
      // on the menu (`sp-menu.js` takeMute / giveMute).
      const slot = el.querySelector('.m-sound-slot');
      if (on) {
        video.pause?.();
        const btn = slot.querySelector('.ld-mute-btn'); if (btn) document.body.append(btn);
      } else {
        video.play?.().catch(() => {});
        // On a page opened straight on CREDITS the button is made a moment
        // later (`loading-audio-ui.js`), so look again for a few seconds.
        let tries = 0;
        const take = () => {
          if (el.hidden) return;
          const btn = document.querySelector('.ld-mute-btn');
          if (btn) { if (btn.parentElement !== slot) slot.append(btn); return; }
          if (++tries < 16) setTimeout(take, 250);
        };
        take();
      }
    },
    focus() { el.focus(); },
  };
}
