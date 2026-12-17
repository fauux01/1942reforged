// Local mod (features/multiplayer-options-credits-design): the OPTIONS screen
// of the new front end, the owner's Figma frames "Options / Game", "Video",
// "Audio" and "Controls" (2026-11-17, "New Options screens").
//
// Only what the game really has. Every row writes the store the game's own
// OPTIONS already writes, so the level page applies it the same way:
//   - VIDEO: `video-settings.js` `changeVideo` (the level applies it live
//     through `video-apply.js`; lightmaps, enhanced graphics and
//     anti-aliasing wait for the next level, which the row says), and
//     `render-antialias.js` for anti-aliasing.
//   - AUDIO: `sound-options.js` `changeSound` (the level's `onSoundChange`).
//   - GAME: the player name (`bf42-mesh-player-name`, read when a battle
//     starts), the menu and HUD style (`ui/stage.js` `UI_STYLE_KEY`, after a
//     reload), and the two view switches (`server-settings.js`; on a level,
//     through the page's own checkboxes, which `seat-camera.js` hears).
//   - CONTROLS: the bindings the control map holds (`controls.js`
//     `rowLabels`, the rows `controls-rows.js` names), a BF1942 profile
//     folder imported over them, and the shipped defaults back. Keys cannot
//     be rebound here: the game reads them from the profile.
// The Figma frames' proposals (preferred side, hints...) are left out until
// the game has them. ACCESSIBILITY (2026-11-18) is `ui/accessibility.js`.

import { esc, fitStage, isPhone, PHONE_QUERY, useTheme, UI_STYLE_KEY, storedUiStyle } from './stage.js';
import { BUTTON_SIZES, LOOK_STEPS, changeTouch, touch } from './touch-settings.js';
import { LOGO_URL, LOGO_ALT } from './map-copy.js';
import { createFanNotice, createRightsDialog } from './fan-notice.js';
import {
  FOV_STEPS, PERFORMANCE, RENDER_SCALES, applyPreset, changeVideo, performanceOf, storedVideo,
} from '../video-settings.js';
import { VIDEO_ROWS } from '../video-options.js';
import { changeSound, currentSound } from '../sound-options.js';
import { chooseAntialias, storeAntialias, storedAntialias } from '../render-antialias.js';
import { SERVER_SETTINGS_STORE_KEY, readServerSettings } from '../server-settings.js';
import { CONTROL_ROWS, TAB_CONTEXT } from '../controls-rows.js';
import { OWN_KEYS, ownKeyText } from '../own-keys.js';
import { DEFAULT_CROSSHAIR_COLOR } from '../controls.js';
import {
  HUD_STEPS, SHAKE_STEPS, TEAM_PALETTES, TEXT_STEPS, access, changeAccess,
} from './accessibility.js';
import { addPhoneBar } from './phone-bar.js';

export const NAME_KEY = 'bf42-mesh-player-name';
const VIEW_STEPS = VIDEO_ROWS.find(r => r.id === 'viewDistance').steps;
const QUALITY = { 1: 'Low', 2: 'Medium', 3: 'High' };
const TEXTURE = { 1: 'Lowest', 2: 'Low', 3: 'Medium', 4: 'High', 5: 'Highest' };
// Listed in this order; Classic is retail High with every addition of ours off.
const PRESET = [[PERFORMANCE.high, 'High'], [PERFORMANCE.medium, 'Medium'], [PERFORMANCE.low, 'Low'], [PERFORMANCE.classic, 'Classic'], [PERFORMANCE.custom, 'Custom']];

const storage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** A CONTROL_ROWS key as words: CONTROLS_INFANTRY_STRAFE_LEFT -> "Strafe left". */
const LABELS = {
  ENTEREXIT: 'Enter / exit vehicle', CHAT: 'Chat to all', TEAMCHAT: 'Chat to team', SHOW_SCOREBOARD: 'Scoreboard',
  SHOW_SPAWNINTERFACE: 'Spawn screen', SHOW_MAP: 'Map', ZOOMMAP: 'Zoom map', INSIDE: 'Inside view',
  CHASE_REAR: 'Chase view, behind', CHASE_FRONT: 'Chase view, in front', FLY_BY: 'Fly-by view',
  TOGGLE_CAMERA: 'Next camera', TOOLTIP: 'Hints', SHOWMAPVOTE: 'Map vote', VOTEYES: 'Vote yes', VOTENO: 'Vote no',
  WALK: 'Run (hold)', DROP: 'Drop kit', ALT_FIRE: 'Alt fire / aim', NEXT_WEAPON: 'Next weapon', PREV_WEAPON: 'Previous weapon',
  PRONE: 'Lie down', SPEEDUP: 'Speed up', SLOWDOWN: 'Slow down', STRAFE_LEFT: 'Strafe left', STRAFE_RIGHT: 'Strafe right',
  PITCH_UP: 'Nose up', PITCH_DOWN: 'Nose down', TOGGLE_MOUSE: 'Mouse look (hold)', TURNLEFT: 'Turn left',
  TURNRIGHT: 'Turn right', DOWN: 'Aim down', UP: 'Aim up',
};
export function controlLabel(key, tab) {
  const tail = key.replace(/^CONTROLS?_(COMMON|INFANTRY|AIR|LANDSEA)_/, '');
  if (tab === 'air' && /^(STRAFE)_/.test(tail)) return tail.endsWith('LEFT') ? 'Rudder left' : 'Rudder right';
  if (LABELS[tail]) return LABELS[tail];
  // (The F1..F8 menu is the classic UI's: the new UI's radio is the command
  // wheel, held on Q, and these keys do nothing there; comms.js `radioKeysOff`.)
  let m = tail.match(/^RADIO_(\d)$/); if (m) return `Radio menu ${m[1]} (classic UI)`;
  m = tail.match(/^WEAPON_(\d)$/); if (m) return `Weapon ${m[1]}`;
  m = tail.match(/^POS_(\d)$/); if (m) return `Seat ${m[1]}`;
  const words = tail.toLowerCase().replace(/_/g, ' ');
  return words[0].toUpperCase() + words.slice(1);
}
const CONTROL_TABS = [['infantry', 'On foot'], ['landSea', 'Land and sea'], ['air', 'Aircraft'], ['common', 'Common and chat']];
const rowsOfTab = tab => Object.entries(CONTROL_ROWS).filter(([key]) => {
  const t = key.match(/^CONTROLS?_(COMMON|INFANTRY|AIR|LANDSEA)_/)?.[1];
  return ({ COMMON: 'common', INFANTRY: 'infantry', AIR: 'air', LANDSEA: 'landSea' })[t] === tab;
});

/**
 * @param {object} o
 * @param {HTMLElement} o.host
 * @param {(id: string) => void} o.onTab            the menu's tab switch
 * @param {string} [o.root]
 * @param {object|null} [o.inGame]                  on a level: `{ onBack }`
 * @param {object|null} [o.controls]                the page's control map
 * @param {() => void} [o.onBindingsChanged]        after an import or reset
 * @param {object} [o.inEffect]                     what the level was built
 *        with: `{ antialias(), lightmaps(), enhanced() }`, each true/false or null
 */
export function createOptionsScreen({ host, onTab, root = '../', inGame = null, controls = null,
  onBindingsChanged = () => {}, inEffect = {}, onPerformancePanel = null }) {
  useTheme();
  const el = document.createElement('div');
  el.className = 'ui-screen m-screen op-screen';
  if (inGame) el.dataset.ingame = 'true';
  el.hidden = true;
  el.tabIndex = 0;
  el.setAttribute('aria-label', 'Options');
  el.innerHTML = `
    <div class="m-bg"><video muted loop playsinline preload="auto" aria-hidden="true"></video></div>
    <div class="ui-stage">
      <img class="ui-logo m-logo" alt="${LOGO_ALT}" src="${LOGO_URL}">
      <nav class="m-nav m-nav-main" aria-label="Game modes">
        <button type="button" data-tab="singleplay">Singleplayer</button>
        <button type="button" data-tab="multiplay">Multiplayer</button>
      </nav>
      <nav class="m-nav m-nav-util" aria-label="More">
        <button type="button" data-tab="options" aria-current="page">Options</button>
        <button type="button" data-tab="replay">Replay</button>
        <button type="button" data-tab="credits">Credits</button>
        <span class="m-sound-slot"></span>
      </nav>
      <div class="ui-rule m-divider"></div>
      <nav class="op-tabs" aria-label="Options">
        <button type="button" data-sec="game">Game</button>
        <button type="button" data-sec="video">Video</button>
        <button type="button" data-sec="audio">Audio</button>
        <button type="button" data-sec="controls">Controls</button>
        <button type="button" data-sec="access">Accessibility</button>
      </nav>
      <div class="ui-panel op-panel"></div>
      <aside class="ui-panel op-about"><small>About this setting</small><h2></h2><p></p><div class="op-about-extra"></div></aside>
      <div class="op-foot"><button type="button" class="ui-btn3 op-reset"></button><span>Changes are saved as you make them.</span></div>
    </div>`;
  host.append(el);
  const $ = sel => el.querySelector(sel);
  const stage = $('.ui-stage');
  fitStage(el, stage, { phone: true });
  const rights = createRightsDialog(el);
  // Local mod (`ui/phone-bar.js`): the top bar on a phone held sideways.
  const phoneBar = addPhoneBar(el, { onTab, title: 'Options', inGame: !!inGame, openRights: () => rights.open(),
    onBack: () => (inGame ? inGame.onBack?.() : onTab('singleplay')) });
  stage.append(createFanNotice({ onContact: () => rights.open() }));
  const video = $('.m-bg video');
  if (inGame) {
    video.remove();
    el.querySelector('[data-tab="credits"]').remove();
    const mp = el.querySelector('[data-tab="multiplay"]'); mp.disabled = true; mp.title = 'Leave the battle to play multiplayer';
    $('.m-sound-slot').remove();
  } else video.src = `${root}maps/_shared/movies/background.webm`;

  const panel = $('.op-panel');
  const about = $('.op-about');
  let section = 'video';
  let controlTab = 'infantry';

  // ---------------------------------------------------------------- rows ---
  const ABOUT = new Map();   // row element -> { title, body, extra }
  function setAbout(info) {
    about.querySelector('h2').textContent = info?.title ?? '';
    about.querySelector('p').textContent = info?.body ?? '';
    const extra = about.querySelector('.op-about-extra');
    extra.innerHTML = info?.extra ?? '';
  }
  function rowShell(info) {
    const row = document.createElement('div');
    row.className = 'op-row';
    ABOUT.set(row, info);
    row.addEventListener('pointerenter', () => setAbout(info));
    row.addEventListener('focusin', () => setAbout(info));
    return row;
  }
  const pendingChip = '<span class="op-chip">Takes effect on the next level</span>';
  function selectRow({ label, value, options, onChange, about: info, pending = false }) {
    const row = rowShell({ title: label, ...info });
    row.innerHTML = `<label>${esc(label)}${pending ? pendingChip : ''}</label><select class="m-select">${options.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    row.querySelector('select').addEventListener('change', e => onChange(e.target.value));
    return row;
  }
  function sliderRow({ label, steps, value, format, onChange, about: info }) {
    const row = rowShell({ title: label, ...info });
    row.classList.add('op-slider');
    const idx = Math.max(0, steps.indexOf(value));
    row.innerHTML = `<div class="op-top"><label>${esc(label)}</label><output>${esc(format(steps[idx]))}</output></div>
      <input class="m-range" type="range" min="0" max="${steps.length - 1}" step="1" value="${idx}" aria-label="${esc(label)}">`;
    const input = row.querySelector('input');
    const out = row.querySelector('output');
    const paint = () => input.style.setProperty('--p', `${(input.value / Math.max(1, steps.length - 1)) * 100}%`);
    paint();
    input.addEventListener('input', () => { out.textContent = format(steps[input.value]); paint(); onChange(steps[input.value]); });
    return row;
  }
  function toggleRow({ label, desc, on, onChange, about: info, pending = false }) {
    const row = rowShell({ title: label, ...info });
    row.innerHTML = `<div class="op-text"><label>${esc(label)}${pending ? pendingChip : ''}</label>${desc ? `<small>${esc(desc)}</small>` : ''}</div>
      <button type="button" class="op-switch" role="switch" aria-checked="${on}" aria-label="${esc(label)}"><i></i></button>`;
    const sw = row.querySelector('.op-switch');
    sw.addEventListener('click', () => { const next = sw.getAttribute('aria-checked') !== 'true'; sw.setAttribute('aria-checked', String(next)); onChange(next); });
    return row;
  }
  function buttonRow({ label, text, onClick, about: info }) {
    const row = rowShell({ title: label, ...info });
    row.innerHTML = `<div class="op-text"><label>${esc(label)}</label></div><button type="button" class="ui-btn3">${esc(text)}</button>`;
    row.querySelector('button').addEventListener('click', onClick);
    return row;
  }
  function inputRow({ label, value, onChange, about: info, max = 32 }) {
    const row = rowShell({ title: label, ...info });
    row.classList.add('op-input');
    row.innerHTML = `<label>${esc(label)}</label><input type="text" maxlength="${max}" value="${esc(value)}" spellcheck="false" aria-label="${esc(label)}">`;
    const input = row.querySelector('input');
    input.addEventListener('change', () => onChange(input.value));
    input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); e.stopPropagation(); });
    return row;
  }
  function column(groups) {
    const col = document.createElement('div');
    col.className = 'op-col';
    for (const [title, rows] of groups) {
      const h = document.createElement('h3'); h.textContent = title; col.append(h);
      for (const r of rows) col.append(r);
    }
    return col;
  }

  // ------------------------------------------------------------ sections ---
  function videoSection() {
    const v = storedVideo();
    const aaStored = storedAntialias(storage());
    const aa = aaStored ?? chooseAntialias({ userAgent: navigator.userAgent }).antialias;
    const live = k => { try { return inEffect[k]?.() ?? null; } catch { return null; } };
    const pend = (k, value) => typeof live(k) === 'boolean' && live(k) !== value;
    const q = Object.entries(QUALITY);
    const set = change => { changeVideo(change); render(); };
    return [column([
      ['Quality', [
        selectRow({ label: 'Preset', value: performanceOf(v), options: PRESET.map(([k, t]) => [String(k), t]),
          onChange: level => { changeVideo(applyPreset(storedVideo(), Number(level))); render(); },
          about: { body: 'Low, Medium and High set the original game\'s quality settings and scale our additions (shadows, post effects, grass, surface detail, water) with them. Classic is the original game at High with all of our additions off: no post effects, no dynamic light, no grass or ground clutter. Everything changes at once, without a reload. Change any row and this reads Custom.' } }),
        selectRow({ label: 'Graphics quality', value: v.graphicsQuality, options: q, onChange: x => set({ graphicsQuality: Number(x) }),
          about: { body: 'How far out models keep their detail, and how far trees and small objects are drawn.' } }),
        selectRow({ label: 'Effects quality', value: v.effectsQuality, options: q, onChange: x => set({ effectsQuality: Number(x) }),
          about: { body: 'How many particles smoke, dust, fire and explosions make.' } }),
        selectRow({ label: 'Texture quality', value: v.textureQuality, options: Object.entries(TEXTURE), onChange: x => set({ textureQuality: Number(x) }),
          about: { body: 'How sharp the surfaces are. Highest also sharpens them at a distance.' } }),
        toggleRow({ label: 'Enhanced graphics', desc: 'Sun shadows and post effects', on: v.enhanced, pending: pend('enhanced', v.enhanced), onChange: x => set({ enhanced: x }),
          about: { body: 'Real-time sun shadows and the post effects (bloom, colour, haze). Off is the classic look and runs faster on older computers. Switches without a reload when the page started with it on.', extra: '<b class="op-cost">Frame cost: about 6 ms</b>' } }),
        toggleRow({ label: 'Environment mapping', desc: 'Reflections on vehicles and water', on: v.environmentMapping, onChange: x => set({ environmentMapping: x }),
          about: { body: 'Shiny surfaces reflect the sky.' } }),
        toggleRow({ label: 'Lightmaps', desc: 'Baked light and shade on the level', on: v.lightmaps, pending: pend('lightmaps', v.lightmaps), onChange: x => set({ lightmaps: x }),
          about: { body: 'The level\'s own baked light and shadow on buildings and ground.' } }),
        toggleRow({ label: 'Dynamic light', desc: 'Muzzle and explosion flashes', on: v.dynamicLight !== false, onChange: x => set({ dynamicLight: x }),
          about: { body: 'Gunfire and explosions light up the ground and walls around them. The original game had none.' } }),
      ]],
      ['Performance', [
        toggleRow({ label: 'Frame pacing', desc: 'Even frame gaps where it costs no frames', on: v.paceFrames === true, onChange: x => set({ paceFrames: x }),
          about: { body: 'Holds frames to an even beat of screen refreshes, but only while that costs no frames; when it would, every frame is drawn. Off by default: off, the game draws every frame the screen offers.' } }),
        ...(onPerformancePanel ? [buttonRow({ label: 'Performance panel', text: 'Open', onClick: onPerformancePanel,
          about: { body: 'Live frame rate and where each frame\'s time goes (game logic against drawing), with a benchmark button. Open it on a level, then try the presets above to see what moves the number.' } })] : []),
      ]],
    ]), column([
      ['View', [
        sliderRow({ label: 'View distance', steps: VIEW_STEPS, value: v.viewDistance, format: x => `${x} %`, onChange: x => changeVideo({ viewDistance: x }),
          about: { body: 'How far you see, against the level\'s own distance. Above 100 %, custom weather keeps its tuned fog distance.' } }),
        sliderRow({ label: 'Field of view', steps: [...FOV_STEPS], value: v.fieldOfView, format: x => `${x}°`, onChange: x => changeVideo({ fieldOfView: x }),
          about: { body: 'How wide the view is on foot. 57° is the original game\'s.' } }),
        sliderRow({ label: 'Render scale', steps: [...RENDER_SCALES], value: v.renderScale, format: x => `${x} %`, onChange: x => changeVideo({ renderScale: x }),
          about: { body: 'The resolution the game draws at, against the screen\'s own. Lower runs faster and looks softer.' } }),
        toggleRow({ label: 'Anti-aliasing', desc: 'Smooth edges', on: aa, pending: pend('antialias', aa), onChange: x => { storeAntialias(x, storage()); render(); },
          about: { body: 'Smooths jagged edges. It costs some speed on older graphics cards.' } }),
        // Local mod (post-fx.js MOTION_BLUR, 2026-11-29).
        selectRow({ label: 'Motion blur', value: v.motionBlur ?? 0, options: [['0', 'Off'], ['1', 'Low'], ['2', 'High']],
          onChange: x => set({ motionBlur: Number(x) }),
          about: { body: 'The view smears as you turn and move, for a more cinematic look. The world only: your weapon, the cockpit and anything close stay sharp. Needs Enhanced graphics.' } }),
        // Local mod (water-reflection.js, 2026-11-30).
        selectRow({ label: 'Water reflections', value: v.waterReflections ?? 1, options: [['0', 'Off'], ['1', 'Low'], ['2', 'High']],
          onChange: x => set({ waterReflections: Number(x) }),
          about: { body: 'Ships, islands and planes mirrored in the sea. Low draws the reflection at a smaller size; High is sharper and costs more. Off reflects the sky only.' } }),
        // Local mod (2026-12-01): the page's own surface work, one row
        // (features/berlin-lighting-and-depth).
        selectRow({ label: 'Surface detail', value: v.detail ?? 2, options: [['0', 'Off'], ['1', 'Low'], ['2', 'High']],
          onChange: x => set({ detail: Number(x) }),
          about: { body: 'The engine\'s highlight on painted metal and glass, the grain of the ground lit by the sun, and the dark joints between stones. Off is the plain texture.' } }),
        // Local mod (grass.js, 2026-12-03).
        selectRow({ label: 'Grass', value: v.grass ?? 2, options: [['0', 'Off'], ['1', 'Low'], ['2', 'High']],
          onChange: x => set({ grass: Number(x) }),
          about: { body: 'Grass on the ground where the level grows it (Bocage for now). Low draws flat tufts close by; High adds modelled blades near you and reaches farther.' } }),
      ]],
    ])];
  }

  function audioSection() {
    const s = currentSound();
    const vols = Array.from({ length: 21 }, (_, i) => i * 5);
    return [column([
      ['Volume', [
        sliderRow({ label: 'Master volume', steps: vols, value: Math.round(s.masterVolume / 5) * 5, format: x => String(x), onChange: x => changeSound({ masterVolume: x }),
          about: { body: 'Everything the game plays: weapons, vehicles, voices and music.' } }),
        toggleRow({ label: 'Sound', desc: 'Off silences everything', on: !s.disableSound, onChange: x => changeSound({ disableSound: !x }),
          about: { body: 'Turns all of the game\'s sound on or off.' } }),
      ]],
    ])];
  }

  function serverSetting(key) { return readServerSettings(null, storage())[key]; }
  function setServerSetting(key, value) {
    // On a level the page's own box is the live switch (`seat-camera.js`).
    const box = document.getElementById(key === 'externalViews' ? 'srv-external-views' : 'srv-nose-cam');
    if (box) { box.checked = value; box.dispatchEvent(new Event('change')); return; }
    try {
      const st = storage(); const raw = st?.getItem(SERVER_SETTINGS_STORE_KEY);
      const prev = raw ? JSON.parse(raw) : {};
      st?.setItem(SERVER_SETTINGS_STORE_KEY, JSON.stringify({ ...prev, [key]: value }));
    } catch { /* private mode */ }
  }
  // The crosshair colour: swatches and a custom colour, in the profile's 0-255.
  const CROSSHAIR_COLOURS = [['Yellow', [255, 255, 0]], ['White', [255, 255, 255]], ['Green', [0, 255, 0]],
    ['Cyan', [0, 255, 255]], ['Red', [255, 0, 0]], ['Orange', [255, 128, 0]]];
  const hex2 = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  const toHex = rgb => `#${rgb.map(hex2).join('')}`;
  const fromHex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  function crosshairRow() {
    const row = rowShell({ title: 'Crosshair colour', body: 'The colour of the crosshair on foot and in vehicles and aircraft, and of its hit marks.' });
    row.classList.add('op-crosshair');
    const cur = (controls?.crossHairColor?.() ?? DEFAULT_CROSSHAIR_COLOR).map(Math.round);
    const same = rgb => rgb.every((v, i) => v === cur[i]);
    row.innerHTML = `<label>Crosshair colour</label><div class="op-swatches">${CROSSHAIR_COLOURS.map(([n, rgb]) =>
      `<button type="button" class="op-swatchbtn" data-rgb="${rgb.join(',')}" title="${n}" aria-label="${n}" aria-pressed="${same(rgb)}" style="background:${toHex(rgb)}"></button>`).join('')}
      <input type="color" class="op-colour" value="${toHex(cur)}" aria-label="Custom crosshair colour" title="Custom"></div>`;
    const apply = rgb => { controls?.chooseCrossHairColor?.(rgb); render(); };
    for (const b of row.querySelectorAll('.op-swatchbtn')) b.addEventListener('click', () => apply(b.dataset.rgb.split(',').map(Number)));
    row.querySelector('.op-colour').addEventListener('change', e => apply(fromHex(e.target.value)));
    return row;
  }
  function gameSection() {
    let name = 'Player';
    try { name = storage()?.getItem(NAME_KEY) || 'Player'; } catch { /* none */ }
    const style = storedUiStyle();
    return [column([
      ['Player', [
        inputRow({ label: 'Player name', value: name, onChange: x => { const n = x.trim().slice(0, 32); try { if (n) storage()?.setItem(NAME_KEY, n); } catch { /* none */ } },
          about: { body: 'The name others see in the kill feed and on the scoreboard. Used from your next battle.' } }),
      ]],
      ['Interface', [
        crosshairRow(),
        selectRow({ label: 'Menu and HUD style', value: style, options: [['modern', 'Modern'], ['classic', 'Classic']],
          onChange: x => { try { storage()?.setItem(UI_STYLE_KEY, x); } catch { /* none */ } render(); },
          about: { body: 'Modern is the redesigned menu, loading, briefing, class screen and HUD. Classic is the original game\'s own screens, drawn from its files.',
            extra: '<span class="op-chip">Takes effect when the page reloads</span>' } }),
      ]],
    ]), column([
      ['Camera', [
        toggleRow({ label: 'Third-person views', desc: 'Chase and fly-by views in vehicles', on: serverSetting('externalViews'), onChange: x => setServerSetting('externalViews', x),
          about: { body: 'Lets vehicles use the outside views (F10 to F12). Off keeps every seat to its inside view, as some servers did.' } }),
        toggleRow({ label: 'Nose camera', desc: 'The view from an aircraft\'s nose', on: serverSetting('allowNoseCam'), onChange: x => setServerSetting('allowNoseCam', x),
          about: { body: 'Lets a pilot look from the nose of the aircraft.' } }),
      ]],
    ])];
  }

  // Local mod (`ui/accessibility.js`, Figma "Options / Accessibility"):
  // what each setting changes, live on a battle behind the menu.
  const pct = x => `${x} %`;
  const holdRow = (label, key, body) => selectRow({ label, value: access[key] ? 'toggle' : 'hold',
    options: [['hold', 'Hold'], ['toggle', 'Toggle']], onChange: x => changeAccess({ [key]: x === 'toggle' }), about: { body } });
  function paletteChoices() {
    const sw = c => `<i class="op-swatch" style="background:${c}"></i>`;
    return `<div class="op-palettes">${Object.entries(TEAM_PALETTES).map(([id, p]) =>
      `<button type="button" class="op-palette" data-act="palette" data-palette="${id}" aria-pressed="${access.teamColours === id}">${sw(p.axis)}${sw(p.allies)}<span>${esc(p.label)}</span></button>`).join('')}</div>
      <div class="op-palette-sample"><b style="color:${TEAM_PALETTES[access.teamColours].allies}">[ALLIES] Kari</b><b style="color:${TEAM_PALETTES[access.teamColours].axis}">[AXIS] Erik</b></div>`;
  }
  function accessSection() {
    const a = access;
    return [column([
      ['Seeing', [
        selectRow({ label: 'Team colours', value: a.teamColours, options: Object.entries(TEAM_PALETTES).map(([id, p]) => [id, p.label]),
          onChange: x => { changeAccess({ teamColours: x }); render(); },
          about: { body: 'The colours the HUD and the name tags over soldiers use for the two sides. Pick a pair you tell apart easily.', extra: paletteChoices() } }),
        sliderRow({ label: 'Text size', steps: [...TEXT_STEPS], value: a.textSize, format: pct, onChange: x => changeAccess({ textSize: x }),
          about: { body: 'The size of the kill feed, the message log and the chat line on the HUD.' } }),
        sliderRow({ label: 'HUD size', steps: [...HUD_STEPS], value: a.hudSize, format: pct, onChange: x => changeAccess({ hudSize: x }),
          about: { body: 'The size of the HUD\'s panels: class and health, ammunition, the weapons, the vehicle cards and the capture banner.' } }),
        toggleRow({ label: 'Fewer flashes', desc: 'Dims the light of muzzle flashes and explosions', on: a.fewerFlashes, onChange: x => changeAccess({ fewerFlashes: x }),
          about: { body: 'Muzzle flashes and blasts light up everything around them. On, that light is about a third as bright.' } }),
      ]],
      ['Hearing', [
        toggleRow({ label: 'Sound direction markers', desc: 'Shows where nearby gunfire comes from', on: a.soundMarkers, onChange: x => changeAccess({ soundMarkers: x }),
          about: { body: 'A mark round the crosshair points toward each burst of gunfire within 90 metres, brighter the closer it is. Radio calls and shouts are always in the message log as text.' } }),
      ]],
    ]), column([
      ['Hold or toggle', [
        holdRow('Aim down sights', 'aimToggle', 'Hold: the sights are up while the right button is held. Toggle: one press raises them, the next lowers them. Scoped rifles always toggle, as in the original game.'),
        holdRow('Run', 'runToggle', 'Hold: you run while Shift is held. Toggle: one press starts running, the next stops it.'),
        holdRow('Crouch', 'crouchToggle', 'Hold: you crouch while Ctrl is held. Toggle: one press crouches, the next stands you up.'),
      ]],
      ['Motion', [
        sliderRow({ label: 'Camera shake', steps: [...SHAKE_STEPS], value: a.cameraShake, format: pct, onChange: x => changeAccess({ cameraShake: x }),
          about: { body: 'How much a weapon\'s kick and a blast close by move the view. Where you aim is not changed.' } }),
        toggleRow({ label: 'View bob', desc: 'The head\'s sway as you walk and run', on: a.viewBob, onChange: x => changeAccess({ viewBob: x }),
          about: { body: 'The view rises and falls with each step. Off keeps it level.' } }),
      ]],
    ])];
  }

  // A hidden folder picker for the profile import.
  const picker = document.createElement('input');
  picker.type = 'file'; picker.multiple = true; picker.webkitdirectory = true; picker.hidden = true;
  el.append(picker);
  picker.addEventListener('change', async () => {
    const files = [...(picker.files ?? [])]; picker.value = '';
    if (!files.length || !controls) return;
    const { applied } = await controls.importFiles(files);
    status = applied.length ? `Imported the profile's ${applied.length} control file${applied.length === 1 ? '' : 's'}.` : 'That folder holds no Controls/*.con files.';
    onBindingsChanged(); render();
  });
  let status = '';
  function controlsSection() {
    const wrap = document.createElement('div');
    wrap.className = 'op-controls';
    const cats = document.createElement('div');
    cats.className = 'op-cats';
    for (const [id, label] of CONTROL_TABS) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
      if (id === controlTab) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => { controlTab = id; render(); });
      cats.append(b);
    }
    const note = document.createElement('p');
    note.textContent = 'These are the keys your BF1942 profile binds (the original game\'s defaults until you import one). Under them, the keys this version adds, which are fixed.';
    cats.append(note);
    const table = document.createElement('div');
    table.className = 'op-binds';
    table.innerHTML = `<div class="op-bind op-bind-head"><span>${esc(CONTROL_TABS.find(t => t[0] === controlTab)[1])}</span><span>Primary</span><span>Alternate</span></div>`;
    const ctx = TAB_CONTEXT[controlTab];
    for (const [key, row] of rowsOfTab(controlTab)) {
      let labels = [];
      try { labels = controls ? controls.rowLabels(row, ctx) : []; } catch { labels = []; }
      const r = document.createElement('div'); r.className = 'op-bind';
      r.innerHTML = `<span>${esc(controlLabel(key, controlTab))}</span><kbd>${esc(labels[0] ?? '—')}</kbd><kbd>${esc(labels[1] ?? '—')}</kbd>`;
      table.append(r);
    }
    // This version's own keys (`own-keys.js`), fixed in code: the key in the
    // first box, nothing to rebind. Hold breath is the profile's WALK key.
    const own = OWN_KEYS.filter(k => k.tab === controlTab);
    if (own.length) {
      const head = document.createElement('div');
      head.className = 'op-bind op-bind-head op-bind-own';
      head.innerHTML = '<span>This version\'s keys</span><span></span><span></span>';
      table.append(head);
      const profileKey = rowKey => {
        try { return controls ? controls.rowLabels(CONTROL_ROWS[rowKey], 'infantry')?.[0] ?? null : null; } catch { return null; }
      };
      for (const k of own) {
        const r = document.createElement('div'); r.className = 'op-bind';
        r.innerHTML = `<span>${esc(k.label)}</span><kbd>${esc(ownKeyText(k, profileKey))}</kbd><kbd>—</kbd>`;
        table.append(r);
      }
    }
    wrap.append(cats, table);
    return [wrap];
  }
  function controlsAbout() {
    const origin = (() => { try { return controls?.profileOrigin?.(); } catch { return null; } })();
    const from = origin?.folder || origin?.account || '';
    return {
      title: 'Your keys',
      body: `Bring your keys from the original game: pick your profile folder (Settings / Profiles / your name). ${from ? `Now using: ${from}.` : 'Now using the original game\'s defaults.'}`,
      extra: `<div class="op-about-actions"><button type="button" class="ui-btn2" data-act="import" ${controls ? '' : 'disabled'}>Import BF1942 profile</button>
        <button type="button" class="ui-btn3" data-act="defaults" ${controls ? '' : 'disabled'}>Reset to defaults</button></div>${status ? `<p class="op-status">${esc(status)}</p>` : ''}`,
    };
  }

  const RESET = { game: 'Reset game options', video: 'Reset video to defaults', audio: 'Reset audio to defaults', controls: null,
    access: 'Reset accessibility to defaults' };
  // Local mod (Figma "Phone (landscape) / Options / Touch controls"): on a
  // phone CONTROLS is the touch layer's settings (`ui/touch-settings.js`),
  // not the keyboard table.
  function touchSection() {
    const t = touch;
    const sizeName = { small: 'Small', medium: 'Medium', large: 'Large' };
    const kb = rowShell({ title: 'Keyboard or controller', body: 'A keyboard, mouse or game controller plugged into the phone works with the game\'s own bindings, as on a computer. Set them on a computer under CONTROLS.' });
    kb.innerHTML = '<div class="op-text"><label>Keyboard or controller</label><small>Plugged in, the game\'s own bindings work as on a computer</small></div>';
    return [column([
      ['Touch', [
        sliderRow({ label: 'Look speed', steps: [...LOOK_STEPS], value: t.lookSpeed, format: x => `${x} %`, onChange: x => changeTouch({ lookSpeed: x }),
          about: { body: 'How far a drag on open glass turns the view.' } }),
        toggleRow({ label: 'Invert look', desc: 'Drag down to look up', on: t.invertLook, onChange: x => changeTouch({ invertLook: x }),
          about: { body: 'Turns the up and down of a look drag over.' } }),
        selectRow({ label: 'Button size', value: t.buttonSize, options: Object.keys(BUTTON_SIZES).map(k => [k, sizeName[k]]),
          onChange: x => changeTouch({ buttonSize: x }), about: { body: 'The size of the buttons over the battle. Their places stay the same.' } }),
      ]],
    ]), column([
      ['Buttons', [
        toggleRow({ label: 'Index-finger buttons', desc: 'FIRE and AIM along the top edge', on: t.clawButtons, onChange: x => changeTouch({ clawButtons: x }),
          about: { body: 'A second FIRE and the AIM button along the top edge, for the index fingers. Off, only the thumb buttons are left.' } }),
        toggleRow({ label: 'Vibrate on hit', desc: 'When your round lands', on: t.vibrateOnHit, onChange: x => changeTouch({ vibrateOnHit: x }),
          about: { body: 'A short buzz when one of your rounds hits, on phones that can vibrate.' } }),
        kb,
      ]],
    ])];
  }
  const touchTab = () => section === 'controls' && isPhone();
  /** On a phone the About panel is a note under each row, opened by its i. */
  function addRowNotes() {
    for (const [row, info] of ABOUT) {
      if (!info?.body || !row.isConnected) continue;
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'op-i'; btn.textContent = 'i';
      btn.setAttribute('aria-label', `About ${info.title ?? 'this setting'}`);
      const note = document.createElement('p');
      note.className = 'op-inline-note'; note.hidden = true; note.textContent = info.body;
      btn.addEventListener('click', e => {
        e.stopPropagation();
        note.hidden = !note.hidden;
        row.classList.toggle('op-open', !note.hidden);
      });
      // Before the row's control; at the end of a row that has none.
      const at = row.querySelector('.op-top') ?? row;
      if (at.children.length < 2) at.append(btn); else at.insertBefore(btn, at.lastElementChild);
      row.after(note);
    }
  }
  function render() {
    for (const b of el.querySelectorAll('.op-tabs button')) {
      if (b.dataset.sec === section) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
    ABOUT.clear();
    const build = touchTab() ? touchSection
      : ({ game: gameSection, video: videoSection, audio: audioSection, controls: controlsSection, access: accessSection })[section];
    panel.replaceChildren(...build());
    panel.dataset.sec = touchTab() ? 'touch' : section;
    addRowNotes();
    const reset = $('.op-reset');
    const resetText = touchTab() ? 'Reset controls to defaults' : RESET[section];
    reset.hidden = !resetText; reset.textContent = resetText ?? '';
    $('.op-foot span').hidden = section === 'controls' && !touchTab();
    if (section === 'controls' && !touchTab()) setAbout(controlsAbout());
    else setAbout(ABOUT.values().next().value ?? null);
  }
  // Turning the phone (or resizing the window) across the phone layout's
  // edge changes what CONTROLS shows.
  try { matchMedia(PHONE_QUERY).addEventListener('change', () => { if (!el.hidden) render(); }); } catch { /* old browser */ }
  $('.op-reset').addEventListener('click', () => {
    if (section === 'video') { changeVideo(null); storeAntialias(null, storage()); }
    if (section === 'audio') changeSound(null);
    if (section === 'access') changeAccess(null);
    if (touchTab()) changeTouch(null);
    if (section === 'game') {
      try { storage()?.removeItem(UI_STYLE_KEY); storage()?.removeItem(SERVER_SETTINGS_STORE_KEY); } catch { /* none */ }
      setServerSetting('externalViews', true); setServerSetting('allowNoseCam', true);
      controls?.chooseCrossHairColor?.(DEFAULT_CROSSHAIR_COLOR);
    }
    render();
  });
  about.addEventListener('click', event => {
    const act = event.target.closest('[data-act]')?.dataset.act;
    if (act === 'import') picker.click();
    if (act === 'palette') {
      changeAccess({ teamColours: event.target.closest('[data-palette]').dataset.palette });
      render();
      setAbout(ABOUT.values().next().value ?? null);
    }
    if (act === 'defaults' && controls) { controls.resetDefaults(); status = 'Back to the original game\'s keys.'; onBindingsChanged(); render(); }
  });
  for (const b of el.querySelectorAll('.op-tabs button')) b.addEventListener('click', () => { section = b.dataset.sec; status = ''; render(); });
  for (const btn of el.querySelectorAll('.m-nav button[data-tab]')) {
    btn.addEventListener('click', () => { if (!btn.disabled && btn.dataset.tab !== 'options') onTab(btn.dataset.tab); });
  }
  el.addEventListener('pointerdown', event => event.stopPropagation());

  /** A key while the screen is up: Escape goes back. True when used. */
  function keydown(e) {
    if (rights.isOpen) { if (e.key === 'Escape') { e.preventDefault(); rights.close(); return true; } return false; }
    if (e.key === 'Escape') { e.preventDefault(); if (inGame) inGame.onBack?.(); else onTab('singleplay'); return true; }
    return false;
  }
  if (!inGame) el.addEventListener('keydown', e => { if (keydown(e)) e.stopPropagation(); });

  return {
    el,
    keydown,
    get section() { return section; },
    show(sec) { if (sec) section = sec; render(); },
    get hidden() { return el.hidden; },
    set hidden(on) {
      el.hidden = on;
      const slot = el.querySelector('.m-sound-slot');
      if (on) {
        video.pause?.();
        const btn = slot?.querySelector('.ld-mute-btn'); if (btn) document.body.append(btn);
      } else {
        render();
        if (!inGame) video.play?.().catch(() => {});
        // The page's sound button, as on the menu; on a page opened straight
        // on OPTIONS it is made a moment later, so look again for a while.
        let tries = 0;
        const take = () => {
          if (el.hidden || !slot) return;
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
