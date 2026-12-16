// The grass tuner (features/grass-density-map, "Tuner"): `map.html?grasstune`
// opens a panel over the game to try the grass on the level that is up.
//
// - Grass on this map, or not: on a level `LEVELS` (grass.js) lacks, on
//   means grass everywhere above the water, on a plain map, until a painted
//   one is made (the owner paints those in Photoshop; the tuner paints
//   nothing).
// - The setting (Off / Low / High), and a type: a preset look (meadow, dry
//   scrub, volcanic, ...), each slider then free.
// - Amount, height, dryness, the ground's colour against the grass's own,
//   brightness, the grass's own colour; rocks and flowers (where the level
//   has a scatter map) and the stones' brightness; how far each grid reaches.
//
// Every change is live and kept in this browser (grass.js `TUNE`,
// localStorage) for that level only, so a reload or another visit keeps it;
// the public site never reads it. COPY puts the level's `LEVELS` entry on
// the clipboard, to send back so it goes into grass.js for everyone.

import * as THREE from './vendor/three.module.js';
import {
  GRASS, LEVELS, LOOK_DEFAULTS, QUALITY, TUNE, applyLook, grassLevel, grassLook, lookOf, rebindGrass, refreshGrass, saveTune,
} from './grass.js';

/** The types: a look each, from the owner's levels and what they need. */
export const PRESETS = {
  meadow: { label: 'Green meadow (Bocage)', look: { colour: [0.20, 0.27, 0.08], ground: 0.8, gain: 1.15, height: 1.0, dry: 0.0 } },
  lush: { label: 'Lush, tall', look: { colour: [0.14, 0.30, 0.06], ground: 0.45, gain: 1.2, height: 1.5, dry: -0.2, amount: 1.2, variation: 0.35, width: 1.25 } },
  scrub: { label: 'Dry scrub', look: { colour: [0.26, 0.26, 0.10], ground: 0.6, gain: 1.15, height: 0.85, dry: 0.3, amount: 0.8 } },
  volcanic: { label: 'Volcanic ash (Iwo Jima)', look: { colour: [0.098, 0.105, 0.028], ground: 0.7, gain: 1.05, height: 1.95, amount: 2, dry: 1, variation: 0.45, width: 1.5 } },
  desert: { label: 'Desert tufts', look: { colour: [0.36, 0.32, 0.16], ground: 0.5, gain: 1.1, height: 0.7, dry: 0.6, amount: 0.45 } },
  steppe: { label: 'Steppe (Kursk)', look: { colour: [0.27, 0.28, 0.10], ground: 0.65, gain: 1.15, height: 1.3, dry: 0.35, variation: 0.35, width: 1.15 } },
  winter: { label: 'Winter, dead grass', look: { colour: [0.34, 0.30, 0.20], ground: 0.4, gain: 1.0, height: 0.8, dry: 0.8, amount: 0.6 } },
};

/** The sliders: look key, label, range, step. */
const SLIDERS = [
  ['amount', 'Amount', 0, 2, 0.05],
  ['height', 'Height (average)', 0.3, 2.5, 0.05],
  ['variation', 'Height variation', 0, 0.8, 0.05],
  ['width', 'Width', 0.5, 3, 0.05],
  ['dry', 'Dryness', -1, 1, 0.05],
  ['ground', 'Ground colour', 0, 1, 0.05],
  ['blur', 'Ground blur', 0, 4, 0.25],
  ['gain', 'Brightness', 0.5, 2, 0.05],
  ['rocks', 'Rocks', 0, 3, 0.1],
  ['rockGain', 'Rock brightness', 0.4, 1.6, 0.05],
  ['flowers', 'Flowers', 0, 3, 0.1],
  ['shrubs', 'Shrubs', 0, 3, 0.1],
  ['rubble', 'Rubble', 0, 3, 0.1],
];
/** The grids whose reach can be set (m), and their name here. */
const RANGES = [['near', 'Tufts'], ['far', 'Cards'], ['distant', 'Distant cards'], ['rocks', 'Rocks'], ['flowers', 'Flowers'], ['rubble', 'Rubble']];

let panel = null;

function tuneOf(dir) {
  TUNE.all[dir] ??= {};
  return TUNE.all[dir];
}

function currentLook(dir) {
  return lookOf(dir) ?? { ...LOOK_DEFAULTS, ...(LEVELS[dir] ?? {}), ranges: { ...(TUNE.all[dir]?.ranges ?? {}) } };
}

/** The live grass's look object (grass.js keeps its own copy per bind). */
function liveLook() {
  return grassLook();
}

function setLook(dir, patch) {
  const t = tuneOf(dir);
  t.look = { ...(t.look ?? {}), ...patch };
  saveTune();
  const live = liveLook();
  if (live) {
    Object.assign(live, patch);
    applyLook();
  }
}

function hexOf(rgb) {
  return '#' + new THREE.Color().fromArray(rgb).getHexString();
}

function rgbOf(hex) {
  return new THREE.Color(hex).toArray().map(v => +v.toFixed(3));
}

function round(v) {
  return Math.round(v * 1000) / 1000;
}

/** The level's `LEVELS` entry as it stands, for grass.js. */
export function entryText(dir) {
  const base = LEVELS[dir] ?? {};
  const look = currentLook(dir);
  const out = {
    density: base.density ?? 'terrain/grass.png',
    colour: look.colour.map(round),
  };
  for (const k of ['ground', 'blur', 'gain', 'height', 'variation', 'width', 'amount', 'dry', 'rocks', 'flowers', 'rockGain', 'shrubs', 'rubble']) {
    if (k in base || round(look[k]) !== LOOK_DEFAULTS[k]) out[k] = round(look[k]);
  }
  out.live = !!base.live;
  if (base.scatter) Object.assign(out, { scatter: base.scatter, scatterLive: !!base.scatterLive });
  if (base.rubbleMap) out.rubbleMap = base.rubbleMap;
  if (Object.keys(look.ranges).length) out.ranges = look.ranges;
  // As grass.js writes it: single quotes, bare keys.
  const js = v => (typeof v === 'string' ? `'${v}'` : JSON.stringify(v).replace(/,/g, ', ').replace(/"(\w+)":/g, '$1: '));
  const body = Object.entries(out).map(([k, v]) => `${k}: ${js(v)}`).join(', ');
  const tail = '';
  const painted = LEVELS[dir]?.density ? '' : '\n// no painted map yet: maps/' + dir + '/terrain/grass.png (red amount, green height, blue dryness, 1 px a metre, the minimap\'s way up)';
  return `${dir}: { ${body} },${tail}${painted}`;
}

function css() {
  const style = document.createElement('style');
  style.textContent = `
  .grass-tuner { position: fixed; left: 12px; top: 12px; z-index: 10050; width: 300px; max-height: calc(100vh - 24px);
    overflow: auto; background: rgba(18, 20, 16, 0.92); color: #e8e4d4; font: 12px/1.35 system-ui, sans-serif;
    border: 1px solid rgba(200, 190, 150, 0.35); border-radius: 6px; padding: 10px 12px; box-shadow: 0 6px 24px rgba(0,0,0,0.5); }
  .grass-tuner h3 { margin: 0 0 2px; font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; color: #f2e6b8; }
  .grass-tuner .sub { color: #a9a48e; margin-bottom: 8px; }
  .grass-tuner .row { display: grid; grid-template-columns: 104px 1fr 44px; align-items: center; gap: 6px; margin: 4px 0; }
  .grass-tuner .row output { text-align: right; font-variant-numeric: tabular-nums; color: #cfc8a8; }
  .grass-tuner input[type=range] { width: 100%; accent-color: #9cae5a; }
  .grass-tuner select, .grass-tuner button, .grass-tuner input[type=number] { background: #2b2d24; color: #e8e4d4;
    border: 1px solid #555a44; border-radius: 4px; padding: 3px 6px; font: inherit; }
  .grass-tuner input[type=number] { width: 64px; }
  .grass-tuner button { cursor: pointer; }
  .grass-tuner button:hover { background: #3a3d30; }
  .grass-tuner button.on { background: #55642c; border-color: #9cae5a; }
  .grass-tuner .group { border-top: 1px solid rgba(200, 190, 150, 0.18); margin-top: 8px; padding-top: 6px; }
  .grass-tuner .head { display: flex; justify-content: space-between; align-items: start; }
  .grass-tuner .actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
  .grass-tuner .note { color: #a9a48e; margin-top: 6px; }
  .grass-tuner label.switch { display: flex; gap: 6px; align-items: center; cursor: pointer; }
  .grass-tuner.min > :not(.head) { display: none; }
  `;
  document.head.appendChild(style);
}

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const k of kids) e.append(k);
  return e;
}

function render() {
  const dir = grassLevel();
  panel.replaceChildren();
  const minBtn = el('button', { title: 'fold', onclick: () => panel.classList.toggle('min') }, '_');
  panel.append(el('div', { class: 'head' }, el('div', {}, el('h3', {}, 'Grass tuner'),
    el('div', { class: 'sub' }, dir ? `${dir}${LEVELS[dir] ? '' : ' (no painted map)'}` : 'waiting for a level')), minBtn));
  if (!dir) return;
  const on = !!lookOf(dir);
  const look = currentLook(dir);

  // On or off on this map.
  const box = el('input', { type: 'checkbox' });
  box.checked = on;
  box.addEventListener('change', async () => {
    const listed = !!LEVELS[dir];
    // A listed level: on is its own default, so only "off" is kept.
    if (box.checked) {
      if (listed) delete tuneOf(dir).on;
      else tuneOf(dir).on = true;
    } else tuneOf(dir).on = false;
    saveTune();
    await rebindGrass();
    render();
  });
  panel.append(el('label', { class: 'switch' }, box, 'Grass on this map'));
  if (!on) {
    panel.append(el('div', { class: 'note' }, LEVELS[dir] ? 'Off here, in this browser only.'
      : 'No painted map for this level: on grows grass everywhere above the water, to try the look.'));
    return;
  }

  // The setting.
  const q = GRASS.forced ?? GRASS.quality;
  const qrow = el('div', { class: 'actions' });
  for (const [n, name] of [[0, 'Off'], [1, 'Low'], [2, 'High']]) {
    qrow.append(el('button', {
      class: q === n ? 'on' : '', onclick: () => { GRASS.forced = n; refreshGrass(); render(); },
    }, name));
  }
  panel.append(el('div', { class: 'group' }, el('div', {}, 'Setting'), qrow));

  // Type.
  const sel = el('select', {});
  sel.append(el('option', { value: '' }, 'Choose a type...'));
  for (const [k, p] of Object.entries(PRESETS)) sel.append(el('option', { value: k }, p.label));
  sel.value = TUNE.all[dir]?.type ?? '';
  sel.addEventListener('change', () => {
    const p = PRESETS[sel.value];
    if (!p) return;
    tuneOf(dir).type = sel.value;
    setLook(dir, { ...LOOK_DEFAULTS, rocks: look.rocks, flowers: look.flowers, shrubs: look.shrubs, rockGain: look.rockGain, rubble: look.rubble, ...p.look });
    render();
  });
  panel.append(el('div', { class: 'group' }, el('div', { class: 'row' }, 'Type', sel)));

  // Sliders.
  const sliders = el('div', { class: 'group' });
  for (const [key, label, min, max, step] of SLIDERS) {
    if ((key === 'rocks' || key === 'rockGain' || key === 'flowers') && !LEVELS[dir]?.scatter) continue;
    if (key === 'rubble' && !LEVELS[dir]?.rubbleMap) continue;
    const out = el('output', {}, String(round(look[key])));
    const input = el('input', { type: 'range', min, max, step, value: look[key] });
    input.addEventListener('input', () => {
      const v = Number(input.value);
      out.textContent = String(round(v));
      setLook(dir, { [key]: v });
    });
    sliders.append(el('div', { class: 'row' }, label, input, out));
  }
  const colour = el('input', { type: 'color', value: hexOf(look.colour) });
  colour.addEventListener('input', () => setLook(dir, { colour: rgbOf(colour.value) }));
  sliders.append(el('div', { class: 'row' }, 'Grass colour', colour, el('output', {}, '')));
  panel.append(sliders);

  // Ranges, for the setting that is up.
  const spec = QUALITY[q];
  if (spec) {
    const ranges = el('div', { class: 'group' }, el('div', {}, 'How far (m)'));
    for (const [key, label] of RANGES) {
      if (!spec[key]) continue;
      if ((key === 'rocks' || key === 'flowers') && !LEVELS[dir]?.scatter) continue;
      if (key === 'rubble' && !LEVELS[dir]?.rubbleMap) continue;
      const input = el('input', { type: 'number', min: 5, max: 400, step: 5, value: look.ranges[key] ?? spec[key].range });
      input.addEventListener('change', () => {
        const v = Number(input.value);
        const t = tuneOf(dir);
        t.ranges = { ...(t.ranges ?? {}) };
        if (v > 0) t.ranges[key] = v;
        else delete t.ranges[key];
        saveTune();
        const live = liveLook();
        if (live) live.ranges = { ...live.ranges, ...t.ranges };
        refreshGrass();
      });
      ranges.append(el('div', { class: 'row' }, label, input, el('output', {}, `${spec[key].range}`)));
    }
    panel.append(ranges);
  }

  // Copy and reset.
  const status = el('div', { class: 'note' }, 'Kept in this browser for this map. COPY gives the line for grass.js.');
  const copy = el('button', {
    onclick: async () => {
      const text = entryText(dir);
      try {
        await navigator.clipboard.writeText(text);
        status.textContent = 'Copied. Paste it to Claude to make it the default.';
      } catch {
        status.textContent = text;
      }
    },
  }, 'Copy settings');
  const reset = el('button', {
    onclick: async () => {
      delete TUNE.all[dir];
      saveTune();
      await rebindGrass();
      render();
    },
  }, 'Reset this map');
  panel.append(el('div', { class: 'actions' }, copy, reset), status);
}

/** Open the panel; it follows the level the page binds next. */
export function openGrassTuner() {
  if (panel) return panel;
  css();
  panel = el('div', { class: 'grass-tuner' });
  // The game's keys and clicks stay out of the panel.
  for (const type of ['keydown', 'keyup', 'pointerdown', 'mousedown', 'wheel', 'contextmenu']) {
    panel.addEventListener(type, e => e.stopPropagation());
  }
  // Back to the game (a click outside, the mouse locked): a slider or box
  // left focused would keep the keys the game needs (W, the arrows).
  const release = () => {
    if (panel.contains(document.activeElement)) document.activeElement.blur();
  };
  document.addEventListener('pointerdown', e => { if (!panel.contains(e.target)) release(); }, true);
  document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement) release(); });
  document.body.appendChild(panel);
  render();
  // A level that loads later, or grass bound after the panel opened.
  let seen = grassLevel();
  setInterval(() => {
    const now = grassLevel();
    if (now !== seen) { seen = now; render(); }
  }, 500);
  return panel;
}
