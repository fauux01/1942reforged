// Local mod (2026-12-03, features/grass-density-map): grass on the ground,
// where a level's painted map says. Not in the retail game.
//
// The owner: "we draw a grayscale map overlayed like the old shadowmap ...
// you can draw white where you want there to be grass". A level in `LEVELS`
// has one: `maps/<level>/terrain/grass.png`, one pixel a metre, its colour
// channels read one at a time (2026-12-03, the owner: "is there a way to
// have all grass info on one texture map?"):
//   red    how much: black none, white full (sparser grass is a little smaller)
//   green  how tall: black a third, mid-grey (128) as made, white 2.5 times
//   blue   how dry: black the level's green, white straw
// It lies pixel for
// pixel on the level's minimap (row 0 the map's top edge, z = -worldSize),
// upside down against the level's own heightmap and shade map
// (`grass/make_grass_maps.py` makes a starter one from the material map).
//
// Built for the frame the page already has: the main thread is the limit
// (features/benchmark-63-bots), so the grass costs two draw calls and two
// uniforms a frame, and nothing else on the CPU. Each kind of grass is ONE
// instanced draw of a fixed square grid of cells around the eye. The grid
// moves with the eye in whole cells; every cell's tuft is decided in the
// vertex shader from a hash of the cell's WORLD index (so a tuft stays where
// it is as the grid moves over it): its place in the cell, turn, size, shade,
// and whether it grows at all (the density map's value against the hash).
// A cell with no grass, off the level, under water, out of range or out of
// the view is collapsed to a point and never reaches the rasteriser.
//
//   near    the modelled tufts (`_shared/grass/clump.json`, Blender): 12
//           blades of 3 triangles, opaque, no texture, to `near.range` m;
//   far     cards (`_shared/grass/cards.png`, the same blades rendered in
//           Blender): a quad facing the eye, alpha-tested, out to
//           `far.range` m, under the fog.
//
// Between the two (High), a dissolve at full size, a pixel at a time: across
// the band each pixel is a tuft's or a card's, the tufts' share falling with
// distance (`gShare`). Nothing grows as you walk (the owner, 2026-12-03: the
// first version shrank both kinds across the band, "it looks like it's
// growing super fast"). At the far edge, under the fog, a card shrinks away
// as its hash crosses the threshold instead of popping.
//
// Its colour is the ground's: once a level, the terrain patches' own colour
// maps are drawn from above into a texture (`bakeGround`), and a tuft takes
// the colour under it, times the blade's tone (green or dry) and a darker
// root. Sun and shade then come from the fog chunk, as on the terrain: the
// Enhanced graphics sun's shadow and the hills' traced shadow
// (`gfx-lab.js`). It casts no shadow (`noCast`), is left out of the water's
// reflection (`water-reflection.js` `REFLECTION_HIDDEN`), and sways in a
// slow wind in the vertex shader.
//
// Flowers and rocks (2026-12-04, the owner: "can you make some low impact
// flowers and rocks?"): a second map beside the grass's,
// `maps/<level>/terrain/scatter.png`, the same size and way up, its red how
// many rocks, green kept for shrubs, blue how many flowers. Each is one more
// instanced grid like the grass's (`scatter` rings): flowers (High) a stem
// and a star of petals from `_shared/grass/flower.json`, out to
// `flowers.range` m and dissolving into coloured specks on the grass cards
// past it (so Low, with no flower grid, still has them); rocks (High and Low)
// three stones from `_shared/grass/rocks.json` with `stone.jpg`, sunk into
// the slope, lit by the level's sun, dissolving out at `rocks.range` m. Both
// from Blender (`grass/make_scatter_blender.py`); the starter map from
// `grass/make_grass_maps.py`. Neither has a collider: the rocks stay below
// the knee.
//
// Switches: `?grasstune` the tuner panel (grass-tuner.js); `?scatter=0` the grass without flowers and rocks; `?grass=0` off, `?grass=1` Low, `?grass=2` High (over the
// setting); OPTIONS > VIDEO > GRASS, Off / Low / High (`video-settings.js`
// `grass`). Low draws the cards alone, nearer; High both.

import * as THREE from './vendor/three.module.js';
import { bindGfxMaterial, GFX, VOLUME } from './gfx-lab.js';
import { REFLECTION_HIDDEN } from './water-reflection.js';
import { GPU } from './gpu-renderer.js';
import { shrubBatches } from './tree-foliage.js';
import { createGrassMaterial } from './grass-tsl.js';

/** The levels that grow grass, by their folder under `maps/`. The look is the
 *  level's: `colour` the grass's own green where the ground's is not used,
 *  `ground` how much of the ground's colour it takes (0..1), `gain` that
 *  colour's brightness, `height` a scale on the tufts. `live`: whether the
 *  public site (1942reforged.com) grows it. Not until the owner has said so:
 *  a deploy for other work ships this file, and grass with it, so a level
 *  that is not `live` grows none there unless `?grass=` asks. `scatter` the
 *  level's flowers-and-rocks map, `scatterLive` the same gate for those
 *  (Bocage's published at the owner's word, 2026-12-04). */
export const LEVELS = {
  bocage: {
    density: 'terrain/grass.png', colour: [0.20, 0.27, 0.08], ground: 0.8, gain: 1.15, height: 1.0, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  // Volcanic ash: dry, olive, none on the beaches, roads, airstrip or the
  // steep terrace faces (`make_grass_maps.py` COLOUR_LEVELS). The owner's
  // tuning (2026-12-04, `?grasstune`); published at their word the same day.
  iwo_jima: {
    density: 'terrain/grass.png', colour: [0.147, 0.165, 0.004], ground: 0.55, gain: 1, height: 1.25, variation: 0.8, width: 1.5,
    amount: 2, dry: 1, live: true, scatter: 'terrain/scatter.png', scatterLive: true,
  },
  // Every other level: starter maps from `grass/paint_levels.py` (2026-12-05),
  // each starting from its climate's tuner preset (less its `amount`: the
  // maps already thin the grass by climate), coloured from its own ground
  // (`grass/tune_grass_looks.py`). Published 2026-12-05: "upload the grass
  // changes, this is amazing work".
  aberdeen: { // desert
    density: 'terrain/grass.png', colour: [0.900, 0.605, 0.259], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.7, dry: 0.6, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  battle_of_britain: { // green
    density: 'terrain/grass.png', colour: [0.222, 0.326, 0.074], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.0, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  battle_of_the_bulge: { // winter
    density: 'terrain/grass.png', colour: [0.34, 0.30, 0.20], ground: 0.4, gain: 1.0, height: 0.8, dry: 0.8, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  battleaxe: { // desert
    density: 'terrain/grass.png', colour: [0.848, 0.634, 0.317], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.7, dry: 0.6, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  berlin: { // urban
    density: 'terrain/grass.png', colour: [0.150, 0.108, 0.060], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.85, dry: 0.3, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true, rubbleMap: 'terrain/rubble.png',
  },
  coral_sea: { // tropical
    density: 'terrain/grass.png', colour: [0.413, 0.361, 0.144], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.5, dry: -0.2, amount: 1.2, variation: 0.35, width: 1.25, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  el_alamein: { // The scatter texture has an empty blue channel.
    flowers: 0,
    density: 'terrain/grass.png', colour: [0.900, 0.665, 0.361], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.7, dry: 0.6, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  gazala: { // desert
    density: 'terrain/grass.png', colour: [0.630, 0.362, 0.132], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.7, dry: 0.6, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  // The Gavutu-Tanambogo test level (maps-test.json): its red painted by the
  // owner (`gavutu/grass_mask.png`, bake_gavutu.py), Guadalcanal's look.
  gavutu: { // tropical; Guadalcanal's height again (the owner, 2026-12-19)
    density: 'terrain/grass.png', colour: [0.279, 0.287, 0.070], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.5, dry: -0.2, amount: 1.2, variation: 0.35, width: 1.25, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  gavutu_night: { // the same island at dusk (bake_gavutu.py --night)
    density: 'terrain/grass.png', colour: [0.279, 0.287, 0.070], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.5, dry: -0.2, amount: 1.2, variation: 0.35, width: 1.25, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  guadalcanal: { // tropical
    density: 'terrain/grass.png', colour: [0.279, 0.287, 0.070], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.5, dry: -0.2, amount: 1.2, variation: 0.35, width: 1.25, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  invasion_of_the_philippines: { // tropical
    density: 'terrain/grass.png', colour: [0.333, 0.432, 0.115], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.5, dry: -0.2, amount: 1.2, variation: 0.35, width: 1.25, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  kharkov: { // green
    density: 'terrain/grass.png', colour: [0.106, 0.109, 0.041], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.0, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true, rubbleMap: 'terrain/rubble.png',
  },
  kursk: { // dry
    density: 'terrain/grass.png', colour: [0.147, 0.123, 0.035], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.85, dry: 0.3, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  liberation_of_caen: { // green
    density: 'terrain/grass.png', colour: [0.241, 0.259, 0.046], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.0, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true, rubbleMap: 'terrain/rubble.png',
  },
  market_garden: { // green
    density: 'terrain/grass.png', colour: [0.115, 0.120, 0.022], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.0, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true, rubbleMap: 'terrain/rubble.png',
  },
  midway: { // tropical
    density: 'terrain/grass.png', colour: [0.900, 0.701, 0.258], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.5, dry: -0.2, amount: 1.2, variation: 0.35, width: 1.25, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  omaha_beach: { // green
    density: 'terrain/grass.png', colour: [0.181, 0.189, 0.061], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.0, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  stalingrad: { // urban
    density: 'terrain/grass.png', colour: [0.181, 0.153, 0.097], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.85, dry: 0.3, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true, rubbleMap: 'terrain/rubble.png',
  },
  tobruk: { // desert
    density: 'terrain/grass.png', colour: [0.900, 0.700, 0.370], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.7, dry: 0.6, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  wake: { // tropical
    density: 'terrain/grass.png', colour: [0.390, 0.394, 0.181], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.5, dry: -0.2, amount: 1.2, variation: 0.35, width: 1.25, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  anzio: { // dry
    density: 'terrain/grass.png', colour: [0.109, 0.096, 0.040], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.85, dry: 0.3, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  baytown: { // green
    density: 'terrain/grass.png', colour: [0.164, 0.153, 0.055], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.0, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  cassino: { // dry
    density: 'terrain/grass.png', colour: [0.131, 0.124, 0.054], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.85, dry: 0.3, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true, rubbleMap: 'terrain/rubble.png',
  },
  husky: { // dry
    density: 'terrain/grass.png', colour: [0.401, 0.352, 0.145], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.85, dry: 0.3, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  salerno: { // dry
    density: 'terrain/grass.png', colour: [0.189, 0.133, 0.050], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.85, dry: 0.3, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  santo_croce: { // dry
    density: 'terrain/grass.png', colour: [0.083, 0.076, 0.028], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.85, dry: 0.3, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  eagles_nest: { // winter
    density: 'terrain/grass.png', colour: [0.34, 0.30, 0.20], ground: 0.4, gain: 1.0, height: 0.8, dry: 0.8, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  essen: { // green
    density: 'terrain/grass.png', colour: [0.239, 0.291, 0.055], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.0, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true, rubbleMap: 'terrain/rubble.png',
  },
  gothic_line: { // dry
    density: 'terrain/grass.png', colour: [0.334, 0.289, 0.095], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.85, dry: 0.3, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  hellendoorn: { // winter
    density: 'terrain/grass.png', colour: [0.34, 0.30, 0.20], ground: 0.4, gain: 1.0, height: 0.8, dry: 0.8, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  kbely_airfield: { // green
    density: 'terrain/grass.png', colour: [0.209, 0.268, 0.109], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.0, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  mimoyecques: { // green
    density: 'terrain/grass.png', colour: [0.171, 0.225, 0.056], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.0, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  peenemunde: { // green
    density: 'terrain/grass.png', colour: [0.355, 0.392, 0.141], ground: 0.8, gain: 1.15, blur: 1.0, height: 1.0, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  raid_on_agheila: { // desert
    density: 'terrain/grass.png', colour: [0.378, 0.226, 0.067], ground: 0.8, gain: 1.15, blur: 1.0, height: 0.7, dry: 0.6, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
  telemark: { // winter
    density: 'terrain/grass.png', colour: [0.34, 0.30, 0.20], ground: 0.4, gain: 1.0, height: 0.8, dry: 0.8, live: true,
    scatter: 'terrain/scatter.png', scatterLive: true,
  },
};

/** The grass's shared files (tufts, cards, stones) live once, under the
 *  vanilla maps: an expansion's levels (`maps/mods/xpack1`) read them there. */
const grassShared = base => `${String(base).replace(/\/mods\/[^/]+\/?$/, '')}/_shared/grass`;

const PUBLIC_HOST = typeof location !== 'undefined' && /(^|\.)1942reforged\.com$/i.test(location.hostname);

/** Each setting's grids: `cell` m between tufts, `range` m out, `band` m of
 *  fade at the far edge. Low has no near tufts. `distant` (High): sparser,
 *  larger cards past the far ones, `thin` [from m, to m, share left] fewer
 *  with distance, `scale` their size (the owner, 2026-12-03: "extended
 *  further out, but maybe less in amount as we go further away"). */
export const QUALITY = {
  1: {
    near: null, far: { cell: 1.0, range: 40, band: 12 },
    flowers: null, rocks: { cell: 2.0, range: 30, band: 6 },
    rubble: { cell: 0.9, range: 18, band: 5 },
  },
  2: {
    // Local mod (features/grass-range-bench, 2026-12-14): near 16 -> 24 m and
    // far 65 -> 120 m, bands scaled as the tuner scales them; together about
    // 0.8 fps of 39 on Bocage with 63 bots, GPU-bound. Was 16/5 and 65/18.
    near: { cell: 0.34, range: 24, band: 7.5 },
    far: { cell: 0.85, range: 120, band: 33 },
    distant: { cell: 1.4, range: 150, band: 30, thin: [65, 150, 0.35], scale: 1.3 },
    flowers: { cell: 0.6, range: 24, band: 6 },
    rocks: { cell: 2.0, range: 45, band: 8 },
    rubble: { cell: 0.7, range: 26, band: 6 },
  },
};
/** A scatter map's value (0..1) times this is the chance a cell holds one:
 *  a rock in a 2 m cell, a flower in a 0.6 m one. */
const ROCK_SHARE = 0.35;
/** The rubble map's value times this: the chance a 0.9 m cell holds a piece. */
const RUBBLE_SHARE = 0.95;
const FLOWER_SHARE = 0.5;
/** The flowers' specks on the grass cards: none nearer than the flower
 *  grid's own fade (or from the eye on Low), gone by this far (sub-pixel). */
const SPECK_OUT = [45, 62];

const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const forcedText = params.get('grass');
const forced = forcedText !== null && /^[012]$/.test(forcedText) ? Number(forcedText) : null;
/** `?scatter=0`: the grass without its flowers and rocks (to measure them). */
const NO_SCATTER = params.get('scatter') === '0';

/** What the page reads: the switch, the setting, and the last level's report. */
export const GRASS = {
  /** `?grass=0` off, `?grass=1` Low, `?grass=2` High, over the setting;
   *  null and the setting decides. */
  forced,
  quality: 2,
  /** The benchmark's A/B (bench.js `startAB`): drawn or not, nothing rebuilt. */
  hidden: false,
  state: { level: null, on: false, nearCells: 0, farCells: 0, distantCells: 0, flowerCells: 0, rockCells: 0, rubbleCells: 0, vertices: 0, bakeMs: 0 },
};

/** The tuner (`grass-tuner.js`, `?grasstune`): each level's overrides, kept
 *  in this browser's localStorage and never read on the public site, over
 *  `LEVELS` and `LOOK_DEFAULTS`. Per level: `on` (false: no grass here; true
 *  on a level `LEVELS` lacks: grass everywhere above the water, on a plain
 *  map), `look` (any of LOOK_DEFAULTS' keys), `ranges` (m, by grid). */
const TUNE_KEY = 'bf1942.grassTune.v1';
function readTune() {
  if (PUBLIC_HOST || typeof localStorage === 'undefined') return {};
  try { return JSON.parse(localStorage.getItem(TUNE_KEY)) || {}; } catch { return {}; }
}
export const TUNE = { all: readTune() };
export function saveTune() {
  try { localStorage.setItem(TUNE_KEY, JSON.stringify(TUNE.all)); } catch { /* private mode */ }
}
/** A level's look where `LEVELS` says nothing: `amount` scales the map's
 *  red, `dry` is added to its blue, `rocks` and `flowers` scale the scatter
 *  map's share, `rockGain` the stones' brightness. `height` is the average;
 *  `variation` how far a tuft's height strays from it, either way (0.2:
 *  0.8 to 1.2 times; the cards three quarters of that); `width` the blades'
 *  width (tall grass wider, not stretched). */
export const LOOK_DEFAULTS = {
  colour: [0.20, 0.27, 0.08], ground: 0.8, gain: 1.15, height: 1.0,
  amount: 1.0, dry: 0.0, rocks: 1.0, flowers: 1.0, rockGain: 1.0, variation: 0.2, width: 1.0, rubble: 1.0,
  blur: 0.0, shrubs: 0.8,
};
/** The look a level grows with: `LEVELS`, then the tuner's; null for none.
 *  `ranges` (m, by grid: near, far, distant, rocks, flowers) over QUALITY's. */
export function lookOf(dir) {
  const base = LEVELS[dir];
  const tune = PUBLIC_HOST ? null : TUNE.all[dir];
  if (tune?.on === false || (!base && !tune?.on)) return null;
  return { ...LOOK_DEFAULTS, ...(base ?? {}), ...(tune?.look ?? {}), ranges: { ...(base?.ranges ?? {}), ...(tune?.ranges ?? {}) } };
}

const BAKE_LAYER = 18;
const BAKE_SIZE = 1024;
let current = null;          // the level's grass: { group, near, far, ... }
let clumpPromise = null;
const meshPromises = new Map();

/** OPTIONS > VIDEO > GRASS: 0 off, 1 low, 2 high. Live. */
export function setGrassQuality(q) {
  const next = Math.max(0, Math.min(2, Math.round(Number(q))));
  GRASS.quality = Number.isFinite(next) ? next : 2;
  if (current) rebuildRings(current);
}

function loadShared(base, bust, name) {
  if (!meshPromises.has(name)) {
    meshPromises.set(name, fetch(`${grassShared(base)}/${name}${bust}`).then(r => (r.ok ? r.json() : null)).catch(() => null));
  }
  return meshPromises.get(name);
}

function effectiveQuality() {
  return GRASS.forced ?? GRASS.quality;
}

function loadClump(base, bust) {
  if (!clumpPromise) {
    clumpPromise = fetch(`${grassShared(base)}/clump.json${bust}`).then(r => (r.ok ? r.json() : null)).catch(() => null);
  }
  return clumpPromise;
}

// --- shaders -----------------------------------------------------------------

const COMMON = /* glsl */`
uniform sampler2D uHeights;
uniform float uHDim;
uniform float uHSpacing;
uniform sampler2D uDensity;
uniform sampler2D uGround;
uniform float uGroundBlur;
uniform float uWorld;
uniform vec2 uBase;
uniform float uCell;
uniform float uSide;
uniform vec3 uEye;
uniform vec4 uFade;
uniform vec2 uDither;
uniform vec3 uThin;
uniform float uScale;
uniform float uTime;
uniform float uWater;
uniform float uHeight;
uniform vec3 uColour;
uniform vec3 uLook;
uniform float uAmount;
uniform vec2 uShape;
uniform float uSalt;
uniform sampler2D uScatter;
uniform vec3 uMask;
uniform float uShare;

uint gHash( uint x ) {
  x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16;
  return x;
}
float gRand( inout uint s ) { s = gHash( s ); return float( s & 0xffffffu ) / 16777216.0; }

float gH( int i, int j ) {
  int d = int( uHDim );
  i = clamp( i, 0, d ); j = clamp( j, 0, d );
  return texelFetch( uHeights, ivec2( i, j ), 0 ).r;
}
// The ground as the engine has it (heightfield.js engineSurface): each 4 m
// cell two triangles, the diagonal by the parity of the cell's indices.
float gGround( vec2 xz ) {
  float u = xz.x / uHSpacing, v = -xz.y / uHSpacing;
  float fi = floor( u ), fj = floor( v );
  float fx = u - fi, fz = v - fj;
  int i = int( fi ), j = int( fj );
  float h00 = gH( i, j ), h10 = gH( i + 1, j ), h01 = gH( i, j + 1 ), h11 = gH( i + 1, j + 1 );
  if ( ( ( i + j ) & 1 ) == 0 ) {
    if ( fz >= fx ) return h01 + ( h11 - h01 ) * fx + ( h00 - h01 ) * ( 1.0 - fz );
    return h10 + ( h00 - h10 ) * ( 1.0 - fx ) + ( h11 - h10 ) * fz;
  }
  if ( 1.0 - fx < fz ) return h11 + ( h01 - h11 ) * ( 1.0 - fx ) + ( h10 - h11 ) * ( 1.0 - fz );
  return h00 + ( h10 - h00 ) * fx + ( h01 - h00 ) * fz;
}

// One cell of the grid: false where it grows nothing. Out: its root, its
// hash stream, its size (0..1 as it fades), its colour, its height (the
// map's green: 1 at mid-grey).
bool gCell( out vec3 root, out uint seed, out float size, out vec3 tint, out float fadeOut, out float tall ) {
  int side = int( uSide );
  int id = gl_InstanceID;
  ivec2 c = ivec2( uBase ) + ivec2( id % side - side / 2, id / side - side / 2 );
  seed = gHash( uint( c.x ) * 73856093u ^ uint( c.y ) * 19349663u ^ uint( uSalt ) );
  float jx = gRand( seed ), jz = gRand( seed ), keep = gRand( seed );
  vec2 xz = ( vec2( c ) + vec2( jx, jz ) ) * uCell;
  if ( xz.x < 0.0 || xz.x > uWorld || xz.y > 0.0 || xz.y < -uWorld ) return false;
  float flatD = distance( xz, uEye.xz );
  if ( flatD > uFade.w ) return false;
  vec2 uv = vec2( xz.x, -xz.y ) / uWorld;
  // The painted map's row 0 (z = -world) is v = 1 after three's flip. Its
  // channels, each on its own (and each blended between pixels on its own):
  // red how much grass, green how tall (0 a third, mid-grey as made, 1 two
  // and a half times), blue how dry (0 the level's green, 1 straw).
  vec3 painted = textureLod( uDensity, uv, 0.0 ).rgb;
  float density = min( painted.r * uAmount, 1.0 );
  if ( density <= 0.004 ) return false;
  tall = painted.g < 0.5 ? mix( 0.35, 1.0, painted.g * 2.0 ) : mix( 1.0, 2.5, painted.g * 2.0 - 1.0 );
  float y = gGround( xz );
  if ( y < uWater + 0.15 ) return false;
  root = vec3( xz.x, y, xz.y );
  float d = distance( root, uEye );
  // The hand-over between tufts and cards (uDither) is a dissolve in the
  // fragment shader, at full size; only the far edge thins by shrinking.
  if ( uDither.y > 0.5 && d < uFade.x - 1.0 ) return false;
  fadeOut = uDither.x > 0.5 ? 1.0 : 1.0 - smoothstep( uFade.z, uFade.w, d );
  float fadeIn = uDither.y > 0.5 || uFade.y <= 0.0 ? 1.0 : smoothstep( uFade.x, uFade.y, d );
  float p = density * fadeIn * fadeOut;
  // Fewer with distance (the distant cards).
  if ( uThin.y > uThin.x ) p *= mix( 1.0, uThin.z, smoothstep( uThin.x, uThin.y, d ) );
  if ( keep >= p ) return false;
  // Out of the view, with a tuft's reach to spare.
  vec4 clip = projectionMatrix * viewMatrix * vec4( root + vec3( 0.0, 0.3 * tall, 0.0 ), 1.0 );
  float r = 0.9 * max( tall, 1.0 ) * max( max( uShape.y, uHeight * ( 1.0 + uShape.x ) ), 1.0 );
  if ( clip.w < -r ) return false;
  if ( abs( clip.x ) > clip.w + r * abs( projectionMatrix[0][0] ) + r ) return false;
  if ( abs( clip.y ) > clip.w + r * abs( projectionMatrix[1][1] ) + r ) return false;
  // Shrinks away as the threshold reaches its hash: no tuft pops (a sparse
  // field's thin tufts, and the cards at the far edge under the fog).
  size = clamp( ( p - keep ) / 0.15, 0.0, 1.0 );
  // Sparse ground grows shorter grass too.
  size *= mix( 0.55, 1.0, density );
  // uGroundBlur: a softer mip of the bake (each step twice the metres).
  vec3 ground = textureLod( uGround, uv, uGroundBlur ).rgb;
  tint = mix( uColour, ground * uLook.y, uLook.x );
  // Dry: the same brightness, the colour of straw.
  float lum = dot( tint, vec3( 0.3, 0.59, 0.11 ) );
  tint = mix( tint, lum * vec3( 1.55, 1.25, 0.55 ), clamp( painted.b + uLook.z, 0.0, 1.0 ) * 0.9 );
  // A tuft's own shade: a little lighter or darker, greener or yellower.
  float v1 = gRand( seed ) - 0.5, v2 = gRand( seed ) - 0.5;
  tint *= ( 1.0 + v2 * 0.22 ) * vec3( 1.0 + v1 * 0.10, 1.0 + v1 * 0.04, 1.0 - v1 * 0.12 );
  return true;
}

// One cell of a scatter grid (flowers, rocks): false where it holds none.
// \`want\` >= 0: only the cell whose pick of three is \`want\` (the rock grid
// draws its three stones in one mesh; a vertex of a stone the cell did not
// pick leaves here, before any texture is read).
bool sCellAt( ivec2 c, float want, float rad, out vec3 root, out uint seed, out vec3 ground, out float bigness ) {
  seed = gHash( uint( c.x ) * 73856093u ^ uint( c.y ) * 19349663u ^ uint( uSalt ) );
  if ( want >= 0.0 && float( gHash( seed ^ 0x9e3779b9u ) % 3u ) != want ) return false;
  float jx = gRand( seed ), jz = gRand( seed ), keep = gRand( seed );
  vec2 xz = ( vec2( c ) + vec2( jx, jz ) ) * uCell;
  if ( xz.x < 0.0 || xz.x > uWorld || xz.y > 0.0 || xz.y < -uWorld ) return false;
  if ( distance( xz, uEye.xz ) > uFade.w ) return false;
  vec2 uv = vec2( xz.x, -xz.y ) / uWorld;
  float p = dot( textureLod( uScatter, uv, 0.0 ).rgb, uMask ) * uShare;
  if ( keep >= p ) return false;
  float y = gGround( xz );
  if ( y < uWater + 0.1 ) return false;
  root = vec3( xz.x, y, xz.y );
  vec4 clip = projectionMatrix * viewMatrix * vec4( root + vec3( 0.0, 0.3, 0.0 ), 1.0 );
  float r = rad;
  if ( clip.w < -r ) return false;
  if ( abs( clip.x ) > clip.w + r * abs( projectionMatrix[0][0] ) + r ) return false;
  if ( abs( clip.y ) > clip.w + r * abs( projectionMatrix[1][1] ) + r ) return false;
  ground = textureLod( uGround, uv, uGroundBlur ).rgb;
  // How far over the cell's chance its hash is (0..1): the larger stones
  // where the map says more.
  bigness = clamp( ( p - keep ) / max( p, 1e-3 ), 0.0, 1.0 );
  return true;
}
bool sCell( float want, out vec3 root, out uint seed, out vec3 ground, out float bigness ) {
  int side = int( uSide );
  int id = gl_InstanceID;
  ivec2 c = ivec2( uBase ) + ivec2( id % side - side / 2, id / side - side / 2 );
  return sCellAt( c, want, 1.2, root, seed, ground, bigness );
}

vec2 gWind( vec3 root ) {
  float gust = 0.55 + 0.45 * sin( uTime * 0.37 + root.x * 0.021 + root.z * 0.017 );
  float w = sin( uTime * 1.9 + dot( root.xz, vec2( 0.23, 0.31 ) ) ) * 0.6
          + sin( uTime * 3.3 + dot( root.xz, vec2( -0.41, 0.17 ) ) ) * 0.25;
  return vec2( 0.8, 0.6 ) * w * gust;
}
`;

// The flowers' kinds, by patch: most of a 16 m patch is one kind, daisies
// and buttercups most often, poppies and cornflowers fewer.
//   0 daisy (white, yellow eye), 1 buttercup (yellow), 2 poppy (red, dark
//   eye), 3 cornflower (blue). Linear colours, under the page's light.
const FLOWER_KIND = /* glsl */`
float fKindOf( float r ) {
  return r < 0.36 ? 0.0 : r < 0.72 ? 1.0 : r < 0.9 ? 2.0 : 3.0;
}
float fKind( vec3 root, uint seed ) {
  ivec2 b = ivec2( floor( root.xz / 16.0 ) );
  uint bs = gHash( uint( b.x ) * 2654435761u ^ uint( b.y ) * 40503u ^ 977u );
  float r = float( ( seed >> 8 ) & 255u ) / 256.0;
  float pick = r < 0.85 ? float( bs & 1023u ) / 1024.0 : float( ( seed >> 16 ) & 1023u ) / 1024.0;
  return fKindOf( pick );
}
`;
const FLOWER_KINDS = /* glsl */`
vec3 fPetal( float k ) {
  return k < 0.5 ? vec3( 0.24, 0.24, 0.22 ) : k < 1.5 ? vec3( 0.24, 0.17, 0.012 )
       : k < 2.5 ? vec3( 0.22, 0.02, 0.01 ) : vec3( 0.04, 0.07, 0.24 );
}
vec3 fEye( float k ) {
  return k < 0.5 ? vec3( 0.24, 0.16, 0.01 ) : k < 1.5 ? vec3( 0.2, 0.14, 0.01 )
       : k < 2.5 ? vec3( 0.02, 0.015, 0.015 ) : vec3( 0.03, 0.05, 0.18 );
}
`;

const NEAR_VERTEX = /* glsl */`
attribute float t;
attribute float blade;
attribute float tone;
varying vec3 vColour;
varying float vDist;
#include <common>
${COMMON}
#include <fog_pars_vertex>
void main() {
  vec3 root; uint seed; float size; vec3 tint; float fadeOut; float tall;
  if ( !gCell( root, seed, size, tint, fadeOut, tall ) ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  // Taller grass is a little wider too, so a tall tuft is not a few needles.
  float wide = mix( 1.0, tall, 0.15 );
  // Some of the blades left out, so no two tufts are alike.
  float drop = gRand( seed ) * 0.3;
  if ( fract( blade * 0.618034 + gRand( seed ) ) < drop ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  float yaw = gRand( seed ) * 6.2831853;
  float s = mix( 0.75, 1.25, gRand( seed ) ) * size;
  float hs = max( 0.15, 1.0 + uShape.x * ( 2.0 * gRand( seed ) - 1.0 ) ) * uHeight;
  vec3 p = position;
  p.xz = mat2( cos( yaw ), sin( yaw ), -sin( yaw ), cos( yaw ) ) * p.xz;
  p *= vec3( s * wide * uShape.y, s * hs * tall, s * wide * uShape.y );
  p.xz += gWind( root ) * 0.12 * t * t * s * tall;
  vec3 world = root + p - vec3( 0.0, 0.03, 0.0 );
  vDist = distance( world, uEye );
  vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  vec3 toneC = mix( vec3( 0.86, 0.95, 0.72 ), vec3( 1.05, 0.95, 0.62 ), tone );
  vColour = tint * toneC * mix( 0.45, 1.0, pow( t, 0.8 ) );
  #include <fog_vertex>
}
`;

const FAR_VERTEX = /* glsl */`
attribute vec2 corner;
varying vec3 vColour;
varying float vDist;
varying vec2 vUv;
varying float vT;
varying vec3 vSpeck;
uniform vec4 uSpeck;
#include <common>
${COMMON}
${FLOWER_KIND}
#include <fog_pars_vertex>
void main() {
  vec3 root; uint seed; float size; vec3 tint; float fadeOut; float tall;
  if ( !gCell( root, seed, size, tint, fadeOut, tall ) ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  // The flowers past their own grid: specks on this card, as many as the
  // scatter map's blue says, between uSpeck.xy (in) and uSpeck.zw (out).
  // vSpeck: x the share of specks, y the kind, z a per-card offset.
  vSpeck = vec3( 0.0 );
  if ( uSpeck.w > 0.0 ) {
    float sd = distance( root, uEye );
    float share = textureLod( uScatter, vec2( root.x, -root.z ) / uWorld, 0.0 ).b
      * ( uSpeck.y > 0.0 ? smoothstep( uSpeck.x, uSpeck.y, sd ) : 1.0 ) * ( 1.0 - smoothstep( uSpeck.z, uSpeck.w, sd ) );
    vSpeck = vec3( share, fKind( root, seed ), gRand( seed ) * 17.0 );
  }
  // Taller grass is a little wider too, so a tall tuft is not a few needles.
  float wide = mix( 1.0, tall, 0.15 );
  float variant = floor( gRand( seed ) * 4.0 );
  float mirror = gRand( seed ) < 0.5 ? -1.0 : 1.0;
  float s = mix( 0.8, 1.2, gRand( seed ) ) * size * uScale;
  float hs = max( 0.15, 1.0 + 0.75 * uShape.x * ( 2.0 * gRand( seed ) - 1.0 ) ) * uHeight;
  // Faces the eye about its upright; leans back from a high eye so it is
  // never seen edge on from above.
  vec2 toEye = uEye.xz - root.xz;
  float flatD = max( length( toEye ), 0.001 );
  vec2 n = toEye / flatD;
  vec2 right = vec2( n.y, -n.x );
  float lean = clamp( ( uEye.y - root.y ) / flatD, 0.0, 1.0 ) * 0.7;
  float w = 1.0 * s * wide * uShape.y, h = 0.47 * s * hs * tall;
  vec3 world = root + vec3( right.x, 0.0, right.y ) * corner.x * w
             + vec3( -n.x * lean, 1.0, -n.y * lean ) * corner.y * h;
  world.xz += gWind( root ) * 0.06 * corner.y * corner.y * s * tall;
  world.y -= 0.03;
  vDist = distance( world, uEye );
  vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  // The atlas: 2 x 2 cells of 1 m x 0.5 m, row 0 at the top of the picture.
  // The card stops 3 % under its cell's top: past that a blurred mip reads
  // the dense foot of the cell above (a pale strip along the card's top).
  vec2 cellUv = vec2( mod( variant, 2.0 ) * 0.5, variant < 2.0 ? 0.5 : 0.0 );
  vUv = cellUv + vec2( ( corner.x * mirror + 0.5 ) * 0.5, corner.y * 0.47 );
  vT = corner.y;
  vColour = tint;
  #include <fog_vertex>
}
`;

const FLOWER_VERTEX = /* glsl */`
attribute float part;
varying vec3 vColour;
varying float vDist;
#include <common>
${COMMON}
${FLOWER_KIND}
${FLOWER_KINDS}
#include <fog_pars_vertex>
void main() {
  vec3 root; uint seed; vec3 ground; float big;
  if ( !sCell( -1.0, root, seed, ground, big ) ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  // Only in grass, and as tall as it (the grass map's green), so a tall
  // verge does not bury them.
  vec3 painted = textureLod( uDensity, vec2( root.x, -root.z ) / uWorld, 0.0 ).rgb;
  if ( painted.r * uAmount < 0.05 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  float tall = painted.g < 0.5 ? mix( 0.35, 1.0, painted.g * 2.0 ) : mix( 1.0, 2.5, painted.g * 2.0 - 1.0 );
  float kind = fKind( root, seed );
  float stem = mix( 0.3, 0.52, gRand( seed ) ) * mix( 1.0, tall, 0.75 ) * uHeight;
  // Larger than life (a real one is a pixel or two from eye height).
  float head = mix( 0.055, 0.08, gRand( seed ) ) * ( kind > 0.5 && kind < 1.5 ? 0.85 : 1.0 );
  vec2 lean = ( vec2( gRand( seed ), gRand( seed ) ) - 0.5 ) * 0.25 * stem + gWind( root ) * 0.05 * stem;
  vec3 top = root + vec3( lean.x, stem, lean.y );
  vec3 world;
  vec3 grass = mix( uColour, ground * uLook.y, uLook.x );
  if ( part < 0.5 ) {
    // The stem: a thin triangle across the line to the eye.
    vec2 toEye = normalize( uEye.xz - root.xz + vec2( 1e-4 ) );
    vec2 right = vec2( toEye.y, -toEye.x );
    world = mix( root - vec3( 0.0, 0.03, 0.0 ), top, position.y ) + vec3( right.x, 0.0, right.y ) * position.x;
    vColour = grass * mix( 0.5, 0.85, position.y );
  } else {
    // The head: faces up, turned part of the way to the eye so it is not
    // seen edge on, and spun.
    vec3 up = normalize( mix( vec3( 0.0, 1.0, 0.0 ), normalize( uEye - top ), 0.45 ) );
    vec3 t1 = normalize( cross( up, vec3( 0.0, 0.0, 1.0 ) ) );
    vec3 t2 = cross( t1, up );
    float spin = gRand( seed ) * 6.2831853;
    vec2 pxz = mat2( cos( spin ), sin( spin ), -sin( spin ), cos( spin ) ) * position.xz;
    world = top + ( t1 * pxz.x + up * position.y + t2 * pxz.y ) * head;
    vColour = part < 1.5 ? fEye( kind ) : fPetal( kind ) * ( part < 2.5 ? 1.0 : 0.85 );
  }
  vDist = distance( world, uEye );
  vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const ROCK_VERTEX = /* glsl */`
attribute float variant;
varying vec3 vColour;
varying float vDist;
varying vec3 vWorld;
#include <common>
${COMMON}
#include <fog_pars_vertex>
void main() {
  vec3 root; uint seed; vec3 ground; float big;
  if ( !sCell( variant, root, seed, ground, big ) ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  // Ankle to knee: most small, a few large where the map says many, and
  // now and then a low boulder (wider, not much taller: there is no collider).
  float w = mix( 0.3, 0.9, big ) * mix( 0.85, 1.15, gRand( seed ) );
  vec3 scale = vec3( w * mix( 0.85, 1.15, gRand( seed ) ), w * mix( 0.75, 1.15, gRand( seed ) ), w * mix( 0.85, 1.15, gRand( seed ) ) );
  if ( gRand( seed ) < 0.08 * big ) scale *= vec3( 1.7, 1.2, 1.7 );
  float yaw = gRand( seed ) * 6.2831853;
  float tilt = ( gRand( seed ) - 0.5 ) * 0.35;
  vec3 p = position * scale;
  p.xy = mat2( cos( tilt ), sin( tilt ), -sin( tilt ), cos( tilt ) ) * p.xy;
  p.xz = mat2( cos( yaw ), sin( yaw ), -sin( yaw ), cos( yaw ) ) * p.xz;
  // Sunk to the lowest ground under it, and a little more, so the downhill
  // side does not float.
  float r = 0.45 * max( scale.x, scale.z );
  float y = min( min( gGround( root.xz + vec2( r, 0.0 ) ), gGround( root.xz - vec2( r, 0.0 ) ) ),
                 min( gGround( root.xz + vec2( 0.0, r ) ), gGround( root.xz - vec2( 0.0, r ) ) ) );
  y = min( y, root.y ) - 0.12 * scale.y;
  vec3 world = vec3( root.x, y, root.z ) + p;
  vWorld = world;
  vDist = distance( world, uEye );
  vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  // Grey, leaning a quarter toward the ground's own colour (its hue, and a
  // little of its brightness), a stone a little lighter or darker.
  float gl = max( dot( ground, vec3( 0.3, 0.59, 0.11 ) ), 1e-3 );
  vColour = mix( vec3( 1.0 ), ground / gl, 0.25 ) * mix( 1.0, clamp( gl / 0.12, 0.6, 1.4 ), 0.35 )
          * mix( 0.8, 1.15, gRand( seed ) );
  #include <fog_vertex>
}
`;

const ROCK_FRAGMENT_EXTRA = /* glsl */`
uniform sampler2D uStone;
uniform vec4 uSun;
uniform float uRockGain;
varying vec3 vWorld;
`;

const FRAGMENT_HEAD = /* glsl */`
varying vec3 vColour;
varying float vDist;
uniform vec4 uFade;
uniform vec2 uDither;
#include <common>
#include <fog_pars_fragment>
// A hand-over band between two grids, a pixel at a time. With s the band's
// smoothstep at the pixel's distance, the inner grid keeps a pixel where the
// screen's noise is under 1 - s (its outer edge, uDither.x) and the outer grid
// where it is over (its inner edge, uDither.y): across the band each pixel is
// one or the other, never both and never neither, and the share slides with
// distance (nothing grows or pops). Interleaved gradient noise (Jimenez
// 2014): even, and no pattern to read.
float gNoise() {
  return fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
}
bool gDissolved() {
  if ( uDither.x < 0.5 && uDither.y < 0.5 ) return false;
  float n = gNoise();
  if ( uDither.x > 0.5 && n >= 1.0 - smoothstep( uFade.z, uFade.w, vDist ) ) return true;
  if ( uDither.y > 0.5 && n < 1.0 - smoothstep( uFade.x, uFade.y, vDist ) ) return true;
  return false;
}
`;
const FRAGMENT_TAIL = /* glsl */`
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
`;

const NEAR_FRAGMENT = /* glsl */`
${FRAGMENT_HEAD}
void main() {
  if ( gDissolved() ) discard;
  gl_FragColor = vec4( vColour, 1.0 );
${FRAGMENT_TAIL}
}
`;

const FLOWER_FRAGMENT = NEAR_FRAGMENT;

const ROCK_FRAGMENT = /* glsl */`
${ROCK_FRAGMENT_EXTRA}
${FRAGMENT_HEAD}
void main() {
  if ( gDissolved() ) discard;
  // The facet's own normal (one per triangle: a cut stone), the texture laid
  // on from its main axis, and the level's sun.
  vec3 n = normalize( cross( dFdx( vWorld ), dFdy( vWorld ) ) );
  if ( dot( n, cameraPosition - vWorld ) < 0.0 ) n = -n;
  vec3 a = abs( n );
  vec2 uv = a.y > max( a.x, a.z ) ? vWorld.xz : ( a.x > a.z ? vWorld.zy : vWorld.xy );
  vec3 stone = texture2D( uStone, uv * 0.9 ).rgb;
  vec3 L = normalize( uSun.xyz );
  float lit = 0.5 + 0.6 * max( dot( n, L ), 0.0 );
  gl_FragColor = vec4( stone * vColour * lit * uRockGain, 1.0 );
${FRAGMENT_TAIL}
}
`;

// Rubble (2026-12-05, the owner: "make like 10 or something objects for
// rubble ... make it random so it's not the same object multiple times right
// beside eachother"; then "smaller items ... small enough for it to be natural
// to walk over and lay down around without the camera clipping through
// them"); then "we need more rubble, small stones/gravel and bricks, broken
// cement blocks": sixteen pieces, ankle high at most, from \`rubble.json\`
// (bricks, concrete, cement blocks, gravel; \`grass/make_rubble_blender.py\`),
// each its own draw over only the cells whose pattern picks it: piece =
// (3 x + z + salt) mod n by cell, so no two cells side by side (or corner to
// corner) hold the same piece, and the vertex work is an n-th of one draw
// holding all n. Turned, tilted and sized by the cell's hash (never mirrored:
// that turns a piece inside out); each vertex set on the ground under it.
const RUBBLE_VERTEX = /* glsl */`
attribute float variant;
attribute float mat;
uniform float uVariant;
uniform float uPieces;
varying vec3 vColour;
varying float vDist;
varying vec3 vWorld;
varying vec2 vRubbleUv;
varying float vMat;
#include <common>
${COMMON}
#include <fog_pars_vertex>
void main() {
  int side = int( uSide );
  int ix = gl_InstanceID % side, k = gl_InstanceID / side;
  ivec2 b = ivec2( uBase ) - ivec2( side / 2 );
  int cx = b.x + ix;
  int np = int( uPieces );
  int r0 = ( int( uVariant ) - 3 * cx - b.y - int( uSalt ) + 1000000 * np ) % np;
  int cz = b.y + r0 + np * k;
  vec3 root; uint seed; vec3 ground; float big;
  if ( cz >= b.y + side || !sCellAt( ivec2( cx, cz ), -1.0, 0.8, root, seed, ground, big ) ) {
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return;
  }
  // Small, as made (ankle high at most): 0.75 to 1.1 times.
  float s = mix( 0.75, 1.0, big ) * mix( 0.9, 1.1, gRand( seed ) );
  float yaw = gRand( seed ) * 6.2831853;
  float tilt = ( gRand( seed ) - 0.5 ) * 0.12;
  vec3 p = position * s;
  p.xy = mat2( cos( tilt ), sin( tilt ), -sin( tilt ), cos( tilt ) ) * p.xy;
  p.xz = mat2( cos( yaw ), sin( yaw ), -sin( yaw ), cos( yaw ) ) * p.xz;
  // Each vertex on the ground under it, a little in: the piece lies on a
  // slope as it would have fallen.
  vec2 xz = root.xz + p.xz;
  vec3 world = vec3( xz.x, gGround( xz ) + p.y - 0.012 * s, xz.y );
  vWorld = world;
  vDist = distance( world, uEye );
  vRubbleUv = uv;
  vMat = mat;
  vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  // Dust from the ground a little, a piece a little lighter or darker.
  float gl = max( dot( ground, vec3( 0.3, 0.59, 0.11 ) ), 1e-3 );
  // Dusty as the street it lies in (the owner's shot: bricks too clean).
  vColour = mix( vec3( 1.0 ), ground / gl, 0.3 ) * mix( 1.0, clamp( gl / 0.12, 0.6, 1.4 ), 0.45 )
          * mix( 0.7, 0.95, gRand( seed ) );
  #include <fog_vertex>
}
`;

const RUBBLE_FRAGMENT = /* glsl */`
uniform sampler2D uRubble;
uniform vec4 uSun;
uniform float uRockGain;
varying vec3 vWorld;
varying vec2 vRubbleUv;
varying float vMat;
${FRAGMENT_HEAD}
void main() {
  if ( gDissolved() ) discard;
  vec3 n = normalize( cross( dFdx( vWorld ), dFdy( vWorld ) ) );
  if ( dot( n, cameraPosition - vWorld ) < 0.0 ) n = -n;
  // The face's metres wrapped into its tile of the atlas (4 x 2 tiles of a
  // metre each), a 4 px margin against the next tile; the gradient from the
  // unwrapped uv, so the wrap draws no seam.
  float m = floor( vMat + 0.5 );
  vec2 tile = vec2( mod( m, 4.0 ), floor( m / 4.0 ) );
  vec2 t = vRubbleUv;
  const float inset = 4.0 / 256.0;
  vec2 f = inset + fract( t ) * ( 1.0 - 2.0 * inset );
  // Row 0 of the atlas is its top half (v 0.5 to 1 with three's flip).
  vec2 auv = vec2( ( tile.x + f.x ) / 4.0, ( 1.0 - tile.y + f.y ) / 2.0 );
  vec2 g = vec2( 0.25, 0.5 ) * ( 1.0 - 2.0 * inset );
  vec3 c = textureGrad( uRubble, auv, dFdx( t ) * g, dFdy( t ) * g ).rgb;
  vec3 L = normalize( uSun.xyz );
  float lit = 0.45 + 0.65 * max( dot( n, L ), 0.0 );
  gl_FragColor = vec4( c * vColour * lit * uRockGain, 1.0 );
${FRAGMENT_TAIL}
}
`;

const FAR_FRAGMENT = /* glsl */`
uniform sampler2D uCards;
uniform vec2 uCardsSize;
varying vec2 vUv;
varying float vT;
varying vec3 vSpeck;
${FRAGMENT_HEAD}
${FLOWER_KINDS}
void main() {
  // Read no coarser than mip 3, and the cut eased a little down the mips: a
  // far card's alpha averaged over its clear gaps would otherwise fall under
  // the cut and the grass thin to nothing (tree-foliage.js has the same
  // fight), or, boosted, rise over it and fill the whole card.
  vec2 px = vUv * uCardsSize;
  float mip = clamp( 0.5 * log2( max( dot( dFdx( px ), dFdx( px ) ), dot( dFdy( px ), dFdy( px ) ) ) ), 0.0, 3.0 );
  // A flower's speck: a dot in a grid fixed to the card (so it does not
  // crawl as the eye moves), in its top half, a share of the dots by vSpeck.x.
  bool speck = false;
  vec3 col;
  if ( vSpeck.x > 0.01 && vT > 0.4 ) {
    vec2 q = vec2( vUv.x * 18.0 + vSpeck.z, vT * 5.0 );
    vec2 cell = floor( q );
    float h = fract( sin( dot( cell, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
    vec2 off = vec2( fract( h * 7.13 ), fract( h * 3.71 ) ) * 0.4 - 0.2;
    if ( h < vSpeck.x * 0.3 && length( fract( q ) - 0.5 - off ) < 0.3 ) {
      speck = true;
      col = fPetal( vSpeck.y ) * mix( 0.6, 0.8, fract( h * 11.0 ) );
    }
  }
  if ( !speck ) {
    vec4 c = textureLod( uCards, vUv, mip );
    float a = c.a * ( 1.0 + mip * 0.12 );
    if ( a < 0.5 ) discard;
    col = vColour * c.rgb * mix( 0.5, 1.0, pow( vT, 0.8 ) );
  }
  if ( gDissolved() ) discard;
  gl_FragColor = vec4( col, 1.0 );
${FRAGMENT_TAIL}
}
`;

// --- building ----------------------------------------------------------------

function fogUniforms() {
  // The page's fog chunk (post-fx.js, combat-light.js, gfx-lab.js) reads
  // uniforms it hangs on the built-in materials' templates; the grass takes
  // the same objects, so their live values reach it.
  const out = {};
  const lib = THREE.ShaderLib.basic.uniforms;
  for (const [k, u] of Object.entries(lib)) {
    if (/^(fogColor|fogNear|fogFar|fogDensity)$/.test(k)) out[k] = { value: u.value?.clone ? u.value.clone() : u.value };
    else if (!(k in THREE.UniformsLib.common) && !(k in THREE.UniformsLib.specularmap)
             && !(k in THREE.UniformsLib.envmap) && !(k in THREE.UniformsLib.aomap)
             && !(k in THREE.UniformsLib.lightmap)) out[k] = u;
  }
  return out;
}

function shared(g) {
  return {
    uHeights: { value: g.heights }, uHDim: { value: g.hdim }, uHSpacing: { value: g.hspacing },
    uDensity: { value: g.density }, uGround: { value: g.ground }, uWorld: { value: g.world },
    uEye: { value: g.eye }, uTime: { value: 0 }, uWater: { value: g.water },
    uHeight: { value: g.look.height ?? 1 }, uColour: { value: new THREE.Color().fromArray(g.look.colour ?? [0.2, 0.27, 0.08]) },
    uLook: { value: new THREE.Vector3(g.look.ground, g.look.gain, g.look.dry) }, uAmount: { value: g.look.amount },
    uGroundBlur: { value: g.look.blur ?? 0 },
    uShape: { value: new THREE.Vector2(g.look.variation, g.look.width) },
    uScatter: { value: g.scatter ?? blackTexture() }, uMask: { value: new THREE.Vector3() }, uShare: { value: 0 },
  };
}

let black = null;
function blackTexture() {
  if (!black) {
    black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    black.needsUpdate = true;
  }
  return black;
}

function ringUniforms(g, ring, salt) {
  return {
    ...shared(g),
    uBase: { value: new THREE.Vector2() }, uCell: { value: ring.cell }, uSide: { value: ring.side },
    uFade: { value: new THREE.Vector4() }, uDither: { value: new THREE.Vector2() }, uSalt: { value: salt },
    uThin: { value: new THREE.Vector3().fromArray(ring.thin ?? [0, 0, 1]) }, uScale: { value: ring.scale ?? 1 },
  };
}

function makeMaterial(uniforms, vertexShader, fragmentShader, extra = {}, tslKind = null) {
  // WebGPU: the same shaders as TSL (grass-tsl.js); ShaderLib/UniformsLib and the gfx-lab binding do not exist there.
  if (GPU) return createGrassMaterial(tslKind, uniforms, extra);
  const m = new THREE.ShaderMaterial({
    uniforms: { ...fogUniforms(), ...uniforms },
    vertexShader, fragmentShader, fog: true, side: THREE.DoubleSide, ...extra,
  });
  // The sun's shadow and light, as the terrain takes them (gfx-lab.js),
  // bound now rather than at the next scene walk, so it compiles once.
  bindGfxMaterial(m);
  return m;
}

function nearGeometry(clump) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(clump.position, 3));
  geo.setAttribute('t', new THREE.Float32BufferAttribute(clump.t, 1));
  geo.setAttribute('blade', new THREE.Float32BufferAttribute(clump.blade, 1));
  geo.setAttribute('tone', new THREE.Float32BufferAttribute(clump.tone, 1));
  geo.setIndex(clump.index);
  return geo;
}

function farGeometry() {
  const geo = new THREE.InstancedBufferGeometry();
  // `position` only so three has a vertex count; the shader places the card.
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
  geo.setAttribute('corner', new THREE.Float32BufferAttribute([-0.5, 0, 0.5, 0, 0.5, 1, -0.5, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

function ringOf(spec) {
  const side = Math.ceil((2 * spec.range) / spec.cell) + 2;
  return { ...spec, side, count: side * side };
}

function makeRing(g, kind, spec, inner, outer) {
  const ring = ringOf(spec);
  const near = kind === 'near';
  const uniforms = ringUniforms(g, ring, near ? 17 : kind === 'far' ? 91 : 53);
  if (!near) {
    uniforms.uCards = { value: g.cards };
    uniforms.uCardsSize = { value: new THREE.Vector2(g.cards.image?.width || 1024, g.cards.image?.height || 512) };
    // The flowers' specks (the far cards only: past SPECK_OUT a speck is
    // under a pixel), fading in over the flower grid's own fade-out.
    const fl = g.flowers;
    uniforms.uSpeck = { value: new THREE.Vector4(0, 0, 0, 0) };
    if (kind === 'far' && g.scatter) {
      uniforms.uSpeck.value.set(fl ? fl.range - fl.band : 0, fl ? fl.range : 0, SPECK_OUT[0], SPECK_OUT[1]);
    }
  }
  // Fade in (cards behind the near tufts' band), fade out at the range.
  const fadeIn = inner ? [inner.range - inner.band, inner.range] : [0, 0];
  uniforms.uFade.value.set(fadeIn[0], fadeIn[1], spec.range - spec.band, spec.range);
  // A hand-over to another grid is dissolved (both sides of it); the last
  // grid's far edge is not.
  uniforms.uDither.value.set(outer ? 1 : 0, inner ? 1 : 0);
  const geo = near ? nearGeometry(g.clump) : farGeometry();
  geo.instanceCount = ring.count;
  const mat = makeMaterial(uniforms, near ? NEAR_VERTEX : FAR_VERTEX, near ? NEAR_FRAGMENT : FAR_FRAGMENT, {}, near ? 'near' : 'far');
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `grass ${kind}`;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData.noCast = true;
  mesh.matrixAutoUpdate = false;
  ring.mesh = mesh;
  ring.uniforms = uniforms;
  ring.vertices = ring.count * geo.attributes.position.count;
  return ring;
}

function flowerGeometry(flower) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(flower.position, 3));
  geo.setAttribute('part', new THREE.Float32BufferAttribute(flower.part, 1));
  geo.setIndex(flower.index);
  return geo;
}

function rockGeometry(rocks) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(rocks.position, 3));
  geo.setAttribute('variant', new THREE.Float32BufferAttribute(rocks.variant, 1));
  geo.setIndex(rocks.index);
  return geo;
}

/** The rubble's pieces, one geometry each (`rubble.json`). */
function rubbleGeometries(model) {
  const geos = [];
  const n = model.variant.length;
  for (let v = 0; v < model.pieces; v++) {
    let lo = n, hi = 0;
    for (let i = 0; i < n; i++) if (model.variant[i] === v) { lo = Math.min(lo, i); hi = Math.max(hi, i + 1); }
    if (hi <= lo) { geos.push(null); continue; }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(model.position.slice(lo * 3, hi * 3), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(model.uv.slice(lo * 2, hi * 2), 2));
    geo.setAttribute('mat', new THREE.Float32BufferAttribute(model.mat.slice(lo, hi), 1));
    geo.setAttribute('variant', new THREE.Float32BufferAttribute(model.variant.slice(lo, hi), 1));
    const index = [];
    for (let i = 0; i < model.index.length; i += 3) {
      const a = model.index[i];
      if (a >= lo && a < hi) index.push(a - lo, model.index[i + 1] - lo, model.index[i + 2] - lo);
    }
    geo.setIndex(index);
    geos.push(geo);
  }
  return geos;
}

/** The rubble's grid: one draw a piece, each over a tenth of the cells. */
function makeRubbleRing(g, spec) {
  const ring = ringOf(spec);
  const uniforms = ringUniforms(g, ring, 401);
  uniforms.uScatter = { value: g.rubbleMap };
  uniforms.uMask.value.set(1, 0, 0);
  uniforms.uShare.value = RUBBLE_SHARE * g.look.rubble;
  uniforms.uFade.value.set(0, 0, spec.range - spec.band, spec.range);
  uniforms.uDither.value.set(1, 0);
  uniforms.uRubble = { value: g.rubbleTex };
  uniforms.uSun = { value: g.sun };
  uniforms.uRockGain = { value: g.look.rockGain };
  const group = new THREE.Group();
  group.name = 'grass rubble';
  group.matrixAutoUpdate = false;
  const parts = [];
  const pieces = g.rubbleModel.pieces;
  const perPiece = ring.side * Math.ceil(ring.side / pieces);
  let vertices = 0;
  rubbleGeometries(g.rubbleModel).forEach((geo, v) => {
    if (!geo) return;
    geo.instanceCount = perPiece;
    const mat = makeMaterial({ ...uniforms, uVariant: { value: v }, uPieces: { value: pieces } }, RUBBLE_VERTEX, RUBBLE_FRAGMENT, { side: THREE.FrontSide }, 'rubble');
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `grass rubble ${v}`;
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = false;
    mesh.userData.noCast = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    parts.push(mesh);
    vertices += perPiece * geo.attributes.position.count;
  });
  ring.mesh = group;
  ring.parts = parts;
  ring.uniforms = uniforms;
  ring.count = perPiece * parts.length;
  ring.vertices = vertices;
  return ring;
}

/** A flowers' or rocks' grid: its own salt (so a rock does not stand where a
 *  tuft does), its channel of the scatter map, and a dissolve at its range
 *  (the flowers' into the cards' specks). */
function makeScatterRing(g, kind, spec) {
  const ring = ringOf(spec);
  const rock = kind === 'rocks';
  const uniforms = ringUniforms(g, ring, rock ? 307 : 211);
  uniforms.uMask.value.set(rock ? 1 : 0, 0, rock ? 0 : 1);
  uniforms.uShare.value = rock ? ROCK_SHARE * g.look.rocks : FLOWER_SHARE * g.look.flowers;
  uniforms.uFade.value.set(0, 0, spec.range - spec.band, spec.range);
  uniforms.uDither.value.set(1, 0);
  if (rock) {
    uniforms.uStone = { value: g.stone };
    uniforms.uSun = { value: g.sun };
    uniforms.uRockGain = { value: g.look.rockGain };
  }
  const geo = rock ? rockGeometry(g.rockModel) : flowerGeometry(g.flower);
  geo.instanceCount = ring.count;
  const mat = makeMaterial(uniforms, rock ? ROCK_VERTEX : FLOWER_VERTEX, rock ? ROCK_FRAGMENT : FLOWER_FRAGMENT,
    rock ? { side: THREE.FrontSide } : {}, kind);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `grass ${kind}`;
  mesh.frustumCulled = false;
  // Placed in the shader: a stock depth material would draw every one at
  // the origin, so none casts.
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData.noCast = true;
  mesh.matrixAutoUpdate = false;
  ring.mesh = mesh;
  ring.uniforms = uniforms;
  ring.vertices = ring.count * geo.attributes.position.count;
  return ring;
}

function disposeRing(ring) {
  if (!ring) return;
  ring.mesh.removeFromParent();
  for (const m of ring.parts ?? [ring.mesh]) {
    m.geometry.dispose();
    m.material.dispose();
  }
}

function ringsOf(g) {
  return [g.near, g.far, g.distant].filter(Boolean);
}

/** The flowers' and rocks' grids, kept apart from the grass's (the last grass
 *  grid's range decides when an eye is too high for any of it). */
function scatterOf(g) {
  return [g.flowers, g.rocks, g.rubble].filter(Boolean);
}

/** A setting's grids with the tuner's ranges (m) over them, each band
 *  scaled with its range. */
function withRanges(spec, ranges) {
  if (!spec || !ranges) return spec;
  const out = { ...spec };
  for (const [k, range] of Object.entries(ranges)) {
    const r = out[k];
    if (!r || !(range > 0)) continue;
    const f = range / r.range;
    out[k] = { ...r, range, band: r.band * f, ...(r.thin ? { thin: [r.thin[0] * f, range, r.thin[2]] } : {}) };
  }
  return out;
}

function rebuildRings(g) {
  for (const r of [...ringsOf(g), ...scatterOf(g)]) disposeRing(r);
  g.near = g.far = g.distant = g.flowers = g.rocks = g.rubble = null;
  const q = effectiveQuality();
  const spec = withRanges(QUALITY[q], g.look.ranges);
  GRASS.state.on = !!spec;
  if (!spec) {
    GRASS.state.nearCells = GRASS.state.farCells = GRASS.state.distantCells = 0;
    GRASS.state.flowerCells = GRASS.state.rockCells = GRASS.state.rubbleCells = GRASS.state.vertices = 0;
    return;
  }
  // Flowers and rocks first: the cards' specks hand over from the flowers'.
  if (g.scatter && spec.flowers && g.flower) g.flowers = makeScatterRing(g, 'flowers', spec.flowers);
  if (g.scatter && spec.rocks && g.rockModel && g.stone) g.rocks = makeScatterRing(g, 'rocks', spec.rocks);
  if (g.rubbleMap && spec.rubble && g.rubbleModel && g.rubbleTex) g.rubble = makeRubbleRing(g, spec.rubble);
  // Each grid hands over to the next one out (High: tufts, cards, distant cards).
  const hasNear = !!(spec.near && g.clump);
  const hasFar = !!(spec.far && g.cards);
  const hasDistant = !!(spec.distant && g.cards && hasFar);
  if (hasNear) g.near = makeRing(g, 'near', spec.near, null, hasFar);
  if (hasFar) g.far = makeRing(g, 'far', spec.far, hasNear ? spec.near : null, hasDistant);
  if (hasDistant) g.distant = makeRing(g, 'distant', spec.distant, spec.far, false);
  for (const r of [...ringsOf(g), ...scatterOf(g)]) g.group.add(r.mesh);
  GRASS.state.nearCells = g.near?.count ?? 0;
  GRASS.state.farCells = g.far?.count ?? 0;
  GRASS.state.distantCells = g.distant?.count ?? 0;
  GRASS.state.flowerCells = g.flowers?.count ?? 0;
  GRASS.state.rockCells = g.rocks?.count ?? 0;
  GRASS.state.rubbleCells = g.rubble?.count ?? 0;
  GRASS.state.vertices = [...ringsOf(g), ...scatterOf(g)].reduce((n, r) => n + r.vertices, 0);
}

/**
 * The ground's colour from above, one texel per `worldSize / BAKE_SIZE` m:
 * every terrain patch drawn flat with its own colour map (no fog, no light,
 * the level's baked shading is in the map), into a texture the grass reads.
 */
function bakeGround(renderer, scene, terrainMeshes, world) {
  const t0 = performance.now();
  // WebGPU: a plain RenderTarget, its rows top-down (grass-tsl.js flips v to read it). It is written in linear
  // colour (no sRGB encode into a target), so it is half float and linear, or the read would decode it twice.
  const rt = new (GPU ? THREE.RenderTarget : THREE.WebGLRenderTarget)(BAKE_SIZE, BAKE_SIZE, {
    type: GPU ? THREE.HalfFloatType : THREE.UnsignedByteType, colorSpace: GPU ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace, depthBuffer: true,
    // shortcut: no mips on WebGPU, where r169 draws into a mipmapped target through a view of every level (invalid:
    // the bake's commands were dropped and the grass read an empty map). Far grass may shimmer; upgrade when three
    // draws into level 0 alone.
    generateMipmaps: !GPU, minFilter: GPU ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
  });
  const cam = new THREE.OrthographicCamera(-world / 2, world / 2, world / 2, -world / 2, 1, 8000);
  cam.position.set(world / 2, 4000, -world / 2);
  cam.up.set(0, 0, -1);
  cam.lookAt(world / 2, 0, -world / 2);
  cam.updateMatrixWorld(true);
  cam.layers.set(BAKE_LAYER);
  const flats = new Map();
  const swapped = [];
  for (const mesh of terrainMeshes) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const flat = mats.map(m => {
      const key = m?.map ?? m?.userData?.colourMap ?? null; // WebGPU's terrain node material keeps its map there
      if (!flats.has(key)) flats.set(key, new THREE.MeshBasicMaterial({ map: key, color: key ? 0xffffff : 0x556b2f, fog: false, side: THREE.DoubleSide }));
      return flats.get(key);
    });
    swapped.push([mesh, mesh.material]);
    mesh.material = Array.isArray(mesh.material) ? flat : flat[0];
    mesh.layers.enable(BAKE_LAYER);
  }
  const was = renderer.getRenderTarget();
  const shadows = renderer.shadowMap.autoUpdate;
  const autoReset = renderer.info.autoReset;
  const background = scene.background;
  const clear = renderer.getClearColor(new THREE.Color());
  const clearAlpha = renderer.getClearAlpha();
  try {
    renderer.shadowMap.autoUpdate = false;
    renderer.info.autoReset = false;
    scene.background = null;
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x4a5a2a, 1);
    renderer.clear();
    renderer.render(scene, cam);
  } finally {
    for (const [mesh, mat] of swapped) { mesh.material = mat; mesh.layers.disable(BAKE_LAYER); }
    scene.background = background;
    renderer.setRenderTarget(was);
    renderer.setClearColor(clear, clearAlpha);
    renderer.shadowMap.autoUpdate = shadows;
    renderer.info.autoReset = autoReset;
    for (const m of flats.values()) m.dispose();
  }
  GRASS.state.bakeMs = Math.round(performance.now() - t0);
  return rt;
}

function heightTexture(field) {
  const n = field.dim + 1;
  const tex = new THREE.DataTexture(field.heights, n, n, THREE.RedFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function loadTexture(texLoader, url, srgb) {
  return new Promise(resolve => {
    texLoader.load(url, tex => resolve(tex), undefined, () => resolve(null));
  }).then(tex => {
    if (!tex) return null;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return tex;
  });
}

/** Toward the sun, for the rocks' facets: the lighting chain's own sun when
 *  it is on (shared by reference, as level-shading.js does), else the level's
 *  `sunDirection` with x and z negated (the same convention). */
function sunOf(extras) {
  if (GFX.on) return VOLUME.sun;
  const sd = extras?.sunDirection || [-0.35, 0.8, 0.45];
  const n = Math.hypot(sd[0], sd[1], sd[2]) || 1;
  return new THREE.Vector4(-sd[0] / n, sd[1] / n, -sd[2] / n, 0);
}

let lastBind = null;
/** The level the page last bound grass for (grown or not), for the tuner. */
export function grassLevel() {
  return lastBind?.dir ?? null;
}
/** The tuner: the last level again, after its `on` or look changed. */
export function rebindGrass() {
  return lastBind ? bindGrass(lastBind) : Promise.resolve(null);
}
/** The tuner: the look the grass is drawn with now (its own copy), or null. */
export function grassLook() {
  return current?.group ? current.look : null;
}
/** The tuner: the grids again (a range or the setting changed). */
export function refreshGrass() {
  if (current?.group) rebuildRings(current);
}
/** The tuner: the look's uniforms, live (nothing rebuilt). */
export function applyLook() {
  const g = current;
  if (!g?.group) return;
  for (const r of [...ringsOf(g), ...scatterOf(g)]) {
    const u = r.uniforms;
    u.uHeight.value = g.look.height;
    u.uColour.value.fromArray(g.look.colour);
    u.uLook.value.set(g.look.ground, g.look.gain, g.look.dry);
    if (u.uGroundBlur) u.uGroundBlur.value = g.look.blur ?? 0;
    u.uAmount.value = g.look.amount;
    u.uShape.value.set(g.look.variation, g.look.width);
    if (r === g.rocks) { u.uShare.value = ROCK_SHARE * g.look.rocks; u.uRockGain.value = g.look.rockGain; }
    if (r === g.flowers) u.uShare.value = FLOWER_SHARE * g.look.flowers;
    if (r === g.rubble) { u.uShare.value = RUBBLE_SHARE * g.look.rubble; u.uRockGain.value = g.look.rockGain; }
  }
}
/** The grass's map on a level that has none: grass everywhere (the water
 *  and nothing else keeps it out), as made, green. */
function plainMap() {
  const t = new THREE.DataTexture(new Uint8Array([255, 128, 0, 255]), 1, 1);
  t.needsUpdate = true;
  return Promise.resolve(t);
}

/** Take the last level's grass away. */
export function unbindGrass() {
  if (!current) return;
  for (const r of [...ringsOf(current), ...scatterOf(current)]) disposeRing(r);
  for (const mesh of current.shrubs?.flat() ?? []) {
    mesh.material.dispose();
    mesh.dispose();
  }
  current.group?.removeFromParent();
  if (current.group) REFLECTION_HIDDEN.delete(current.group);
  current.heights?.dispose();
  current.density?.dispose();
  current.scatter?.dispose();
  current.stone?.dispose();
  current.rubbleMap?.dispose();
  current.rubbleTex?.dispose();
  current.groundTarget?.dispose();
  current = null;
  GRASS.state = { level: null, on: false, nearCells: 0, farCells: 0, distantCells: 0, flowerCells: 0, rockCells: 0, rubbleCells: 0, vertices: 0, bakeMs: 0 };
}

/**
 * A level's grass, after its collider (whose lattice it stands on) and its
 * terrain patches are in place. `dir` the level's folder; a level not in
 * `LEVELS` takes the last level's grass away and grows none.
 */
export async function bindGrass(args) {
  const { dir, scene, renderer, extras, heightfield, terrainMeshes, mapsBase, bust = '', texLoader } = args;
  lastBind = args;
  unbindGrass();
  const listed = LEVELS[dir];
  if (listed && !listed.live && PUBLIC_HOST && GRASS.forced === null) return null;
  const look = lookOf(dir);
  const world = Number(extras?.worldSize);
  if (!look || !heightfield?.heights || !(world > 0) || !terrainMeshes?.length) return null;
  const token = {};
  current = { token };
  // Flowers and rocks: not on the public site until the owner says so.
  const withScatter = !!look.scatter && !NO_SCATTER && (look.scatterLive || !PUBLIC_HOST || GRASS.forced !== null);
  const withRubble = withScatter && !!look.rubbleMap;
  const [clump, density, cards, scatter, flower, rockModel, stone, rubbleMap, rubbleModel, rubbleTex] = await Promise.all([
    loadClump(mapsBase, bust),
    look.density ? loadTexture(texLoader, `${mapsBase}/${dir}/${look.density}${bust}`, false) : plainMap(),
    loadTexture(texLoader, `${grassShared(mapsBase)}/cards.png${bust}`, true),
    withScatter ? loadTexture(texLoader, `${mapsBase}/${dir}/${look.scatter}${bust}`, false) : null,
    withScatter && look.flowers !== 0 ? loadShared(mapsBase, bust, 'flower.json') : null,
    withScatter ? loadShared(mapsBase, bust, 'rocks.json') : null,
    withScatter ? loadTexture(texLoader, `${grassShared(mapsBase)}/stone.jpg${bust}`, true) : null,
    withRubble ? loadTexture(texLoader, `${mapsBase}/${dir}/${look.rubbleMap}${bust}`, false) : null,
    withRubble ? loadShared(mapsBase, bust, 'rubble.json') : null,
    withRubble ? loadTexture(texLoader, `${grassShared(mapsBase)}/rubble.jpg${bust}`, true) : null,
  ]);
  if (current?.token !== token) {
    density?.dispose(); scatter?.dispose(); stone?.dispose(); rubbleMap?.dispose(); rubbleTex?.dispose();
    return null;
  }
  if (!density) { current = null; console.warn('[grass] no density map for', dir); return null; }
  // Row 0 of the painted map is the minimap's top edge (z = -world): with
  // three's flip it is v = 1, where the shader's v = -z / world is 1.
  density.flipY = true;
  density.minFilter = density.magFilter = THREE.LinearFilter;
  density.generateMipmaps = false;
  density.wrapS = density.wrapT = THREE.ClampToEdgeWrapping;
  density.needsUpdate = true;
  if (cards) {
    cards.anisotropy = 4;
    cards.needsUpdate = true;
  }
  if (scatter) {
    // The same way up as the grass map; each channel filtered on its own.
    scatter.flipY = true;
    scatter.minFilter = scatter.magFilter = THREE.LinearFilter;
    scatter.generateMipmaps = false;
    scatter.wrapS = scatter.wrapT = THREE.ClampToEdgeWrapping;
    scatter.needsUpdate = true;
  }
  if (rubbleMap) {
    rubbleMap.flipY = true;
    rubbleMap.minFilter = rubbleMap.magFilter = THREE.LinearFilter;
    rubbleMap.generateMipmaps = false;
    rubbleMap.wrapS = rubbleMap.wrapT = THREE.ClampToEdgeWrapping;
    rubbleMap.needsUpdate = true;
  }
  if (rubbleTex) {
    // The atlas: its tiles wrapped by the shader, so clamped here.
    rubbleTex.wrapS = rubbleTex.wrapT = THREE.ClampToEdgeWrapping;
    rubbleTex.anisotropy = 4;
    rubbleTex.needsUpdate = true;
  }
  if (stone) {
    stone.wrapS = stone.wrapT = THREE.RepeatWrapping;
    stone.anisotropy = 4;
    stone.needsUpdate = true;
  }
  // Canvases from the start: a crater paints into them (`clearGrassAt`), and turning the first one's 2048 px pictures
  // into canvases took 30 ms in the middle of the fight.
  if (GPU) for (const tex of [density, scatter, rubbleMap]) asCanvas(tex);
  const groundTarget = bakeGround(renderer, scene, terrainMeshes, world);
  const group = new THREE.Group();
  group.name = 'grass';
  group.matrixAutoUpdate = false;
  Object.assign(current, {
    scene, group, look, world, clump, cards, density, groundTarget,
    ground: groundTarget?.texture ?? null,
    heights: heightTexture(heightfield), hdim: heightfield.dim, hspacing: heightfield.spacing,
    water: Number.isFinite(extras?.waterLevel) ? extras.waterLevel : -1e6,
    eye: new THREE.Vector3(), heightfield, mask: args.grassMask,
    scatter, flower, rockModel, stone, sun: sunOf(extras), rubbleMap, rubbleModel, rubbleTex,
  });
  rebuildRings(current);
  scene.add(group);
  REFLECTION_HIDDEN.add(group);
  GRASS.state.level = dir;
  console.log(`[grass] ${dir}: ${GRASS.state.nearCells} near, ${GRASS.state.farCells} far and ${GRASS.state.distantCells} distant cells, `
    + `${GRASS.state.flowerCells} flower, ${GRASS.state.rockCells} rock and ${GRASS.state.rubbleCells} rubble cells, `
    + `${GRASS.state.vertices} vertices, ground baked in ${GRASS.state.bakeMs} ms`);
  return current;
}

function asCanvas(tex) {
  const img = tex?.image;
  if (!img?.width || img.width < 2 || img instanceof HTMLCanvasElement) return;
  const cv = document.createElement('canvas');
  cv.width = img.width; cv.height = img.height;
  cv.getContext('2d').drawImage(img, 0, 0);
  tex.image = cv;
}

let patchCanvas = null;
/** The square `box` ([x0, y0, x1, y1], canvas px) of `tex`'s canvas onto the card, in place: the whole 2048 px map took
 *  40-110 ms a shelling. False when the card's copy is not one to patch (WebGL, not uploaded yet, packed). */
function patchTexture(renderer, tex, box) {
  const backend = renderer?.isWebGPURenderer ? renderer.backend : null, cv = tex.image;
  const data = backend?.device ? backend.get(tex) : null;
  if (!data?.texture || data.bfPacked || data.version !== tex.version || data.texture.width !== cv.width || data.texture.height !== cv.height) return false;
  const x = Math.max(0, Math.floor(box[0])), y = Math.max(0, Math.floor(box[1]));
  const w = Math.min(cv.width, Math.ceil(box[2])) - x, h = Math.min(cv.height, Math.ceil(box[3])) - y;
  if (w <= 0 || h <= 0) return true;
  patchCanvas ??= document.createElement('canvas');
  patchCanvas.width = w; patchCanvas.height = h;
  const ctx = patchCanvas.getContext('2d');
  if (tex.flipY) { ctx.translate(0, h); ctx.scale(1, -1); } // the card's rows run as the upload left them
  ctx.drawImage(cv, x, y, w, h, 0, 0, w, h);
  backend.device.queue.copyExternalImageToTexture({ source: patchCanvas },
    { texture: data.texture, origin: { x, y: tex.flipY ? cv.height - y - h : y } }, { width: w, height: h });
  return true;
}

/**
 * Local mod (craters.js, features/terrain-craters): no grass, flowers, rocks,
 * rubble or shrubs within `r` m of world (x, z). Paints the CPU copies of the
 * painted maps; `flushGrassEdits` uploads them (throttled by the caller, a
 * 2048 px map is 16 MB). `ground`: the lattice moved too (the lip's tufts).
 */
export function clearGrassAt(x, z, r, ground = false, debris = 0) {
  const g = current;
  if (!g?.group) return;
  const W = g.world;
  const disc = (ctx, cv, rad, from, to, inner) => {
    const px = x * cv.width / W, py = cv.height + z * cv.height / W, pr = Math.max(1.5, rad * cv.width / W);
    const grad = ctx.createRadialGradient(px, py, 0, px, py, pr);
    grad.addColorStop(0, `rgb(${from})`); grad.addColorStop(inner, `rgb(${from})`); grad.addColorStop(1, `rgb(${to})`);
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(px, py, pr, 0, 6.2832); ctx.fill();
  };
  // Multiply: red (how much grass) to 0 on the grass map, every channel on the others.
  for (const [tex, ink] of [[g.density, '0,255,255'], [g.scatter, '0,0,0'], [g.rubbleMap, '0,0,0']]) {
    const img = tex?.image;
    if (!img?.width || img.width < 2) continue;
    asCanvas(tex);
    const cv = tex.image, ctx = cv.getContext('2d');
    // Row 0 is the map's top edge (z = -W), as the painted file.
    ctx.globalCompositeOperation = 'multiply';
    disc(ctx, cv, r, ink, '255,255,255', 0.75);
    // Thrown stones: the rock channel (red) raised over `debris` m, in the bowl too.
    if (debris > 0 && tex === g.scatter) {
      ctx.globalCompositeOperation = 'lighten';
      // Densest at the crater, thinning out to nothing at `debris` m.
      disc(ctx, cv, debris, '210,0,0', '0,0,0', 0.3);
    }
    ctx.globalCompositeOperation = 'source-over';
    const px = x * cv.width / W, py = cv.height + z * cv.height / W;
    const reach = Math.max(1.5, Math.max(r, tex === g.scatter ? debris : 0) * cv.width / W) + 1;
    const was = (g.edited ??= new Map()).get(tex) ?? [Infinity, Infinity, -Infinity, -Infinity];
    g.edited.set(tex, [Math.min(was[0], px - reach), Math.min(was[1], py - reach), Math.max(was[2], px + reach), Math.max(was[3], py + reach)]);
  }
  // The shrubs' CPU mask: its red, the same way up.
  const m = g.mask;
  if (m?.data) {
    const cx = x * m.w / W, cy = m.h + z * m.h / W, cr = r * m.w / W;
    for (let j = Math.max(0, Math.floor(cy - cr)); j <= Math.min(m.h - 1, Math.ceil(cy + cr)); j++) {
      for (let i = Math.max(0, Math.floor(cx - cr)); i <= Math.min(m.w - 1, Math.ceil(cx + cr)); i++) {
        if ((i - cx) ** 2 + (j - cy) ** 2 <= cr * cr) m.data[(j * m.w + i) * 4] = 0;
      }
    }
    g.shrubX = Infinity;
  }
  if (ground) g.groundMoved = true;
}

/**
 * Local mod (craters.js): the ground's own colour (the terrain's colour maps,
 * unlit, `bakeGround`) at world (x, z), linear RGB, or null. One pixel read
 * back from the GPU, so a promise.
 */
export async function groundColourAt(x, z) {
  const g = current, rt = g?.groundTarget, renderer = lastBind?.renderer;
  if (!rt || !renderer?.readRenderTargetPixelsAsync && !renderer?.readRenderTargetPixels) return null;
  const n = rt.width, col = Math.min(n - 1, Math.max(0, Math.floor(x / g.world * n)));
  // Row 0 is the map's top edge (z = -world) on WebGPU; WebGL counts from the bottom.
  const top = Math.min(n - 1, Math.max(0, Math.floor((g.world + z) / g.world * n)));
  try {
    if (GPU) {
      const px = await renderer.readRenderTargetPixelsAsync(rt, col, top, 1, 1);
      const f = v => px instanceof Uint16Array ? THREE.DataUtils.fromHalfFloat(v) : v;
      return [f(px[0]), f(px[1]), f(px[2])];
    }
    const buf = new Uint8Array(4);
    renderer.readRenderTargetPixels(rt, col, n - 1 - top, 1, 1, buf);
    const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return [lin(buf[0]), lin(buf[1]), lin(buf[2])];
  } catch { return null; }
}

/** Upload what `clearGrassAt` painted since the last call. */
export function flushGrassEdits() {
  const g = current;
  if (!g?.group) return;
  for (const [tex, box] of g.edited ?? []) if (!patchTexture(lastBind?.renderer, tex, box)) tex.needsUpdate = true;
  g.edited?.clear();
  if (g.groundMoved) { g.heights.needsUpdate = true; g.groundMoved = false; }
}

/** Once a frame, before anything draws the world: the grids follow the eye. */
export function updateGrass(camera, nowMs = performance.now()) {
  const g = current;
  if (!g?.group) return;
  camera.getWorldPosition(g.eye);
  const ground = g.heightfield.height(g.eye.x, g.eye.z);
  const rings = ringsOf(g);
  const last = rings[rings.length - 1];
  // An eye well over the grass (a plane, a high camera): none drawn at all.
  const above = Number.isFinite(ground) ? g.eye.y - ground : 0;
  g.group.visible = !GRASS.hidden && !!last && above < Math.min(last.range, 65) * 0.8;
  if (!g.group.visible) return;
  updateShrubs(g);
  const time = (nowMs / 1000) % 3600;
  for (const ring of [...rings, ...scatterOf(g)]) {
    const u = ring.uniforms;
    u.uBase.value.set(Math.floor(g.eye.x / ring.cell), Math.floor(g.eye.z / ring.cell));
    u.uTime.value = time;
  }
}

// Stable clusters in 12 m cells. Rebuild only after moving two metres or
// changing the slider. Sample the same red channel as the grass shader.
function updateShrubs(g) {
  const share = g.look.shrubs;
  if (NO_SCATTER || !g.look.density) return;
  if (!g.shrubs) {
    if (!share || !g.scene.userData.treeFoliage?.state?.shrubs?.size) return;

    // HD terrain skips the CPU detail masks. Keep a compact copy there.
    if (!g.mask) {
      const img = g.density.image;
      const canvas = document.createElement('canvas');
      const w = canvas.width = Math.min(img.width, 1024);
      const h = canvas.height = Math.min(img.height, 1024);
      try {
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        g.mask = { w, h, data: ctx.getImageData(0, 0, w, h).data };
      } catch (error) {
        console.warn('[grass] shrub mask unavailable', error);
        g.shrubs = [];
        return;
      }
    }
    g.shrubs = shrubBatches(g.scene, 512);
    g.shrubParts = g.shrubs.flat();
    for (const mesh of g.shrubParts) g.group.add(mesh);
  }
  if (!g.shrubs.length) return;
  const range = effectiveQuality() === 2 ? 100 : 40;
  const ex = g.eye.x, ez = g.eye.z;
  if (g.shrubShare === share && g.shrubRange === range &&
      Math.hypot(g.shrubX - ex, g.shrubZ - ez) < 2) return;
  g.shrubX = ex; g.shrubZ = ez; g.shrubShare = share; g.shrubRange = range;
  for (const mesh of g.shrubParts) mesh.count = 0;
  const { w: width, h: height, data } = g.mask;
  const pose = new THREE.Matrix4(), sample = {};
  const radius = Math.ceil(range / 12) + 1;
  const ix = Math.floor(ex / 12), iz = Math.floor(ez / 12);
  let seed;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  for (let i = ix-radius; i <= ix+radius; i++) for (let j = iz-radius; j <= iz+radius; j++) {
    seed = Math.imul(i, 73856093) ^ Math.imul(j, 19349663);
    const cx = (i + rand()) * 12, cz = (j + rand()) * 12;
    const chance = rand();
    if (chance >= share * 0.32) continue;
    const count = rand() < 0.48 ? 1 : 2 + Math.floor(rand() * 3);
    for (let k = 0; k < count; k++) {
      const a = rand() * 6.283, r = k ? 1.2 + rand() * 2.7 : 0;
      const x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r;
      const plant = g.shrubs[Math.floor(rand() * g.shrubs.length)];
      const angle = rand() * 6.283, scale = 0.38 + rand() * 0.42;
      const distance = Math.hypot(x - ex, z - ez);
      if (distance >= range || plant[0].count >= plant[0].instanceMatrix.count) continue;
      const u = Math.floor(x / g.world * width), v = Math.floor((1 + z / g.world) * height);
      if (u < 0 || u >= width || v < 0 || v >= height) continue;
      const density = data[(v * width + u) * 4] / 255;
      if (density < 0.08 || chance >= density * share * 0.32) continue;
      const { y, ny } = g.heightfield.engineSurface(x, z, sample);
      if (!Number.isFinite(y) || y < g.water + 0.25 || ny < 0.86) continue;
      const size = scale * Math.min(1, (range - distance) / 16);
      pose.makeRotationY(angle).scale(_shrubScale.setScalar(size)).setPosition(x, y - 0.04, z);
      for (const mesh of plant) mesh.setMatrixAt(mesh.count++, pose);
    }
  }
  for (const mesh of g.shrubParts) {
    mesh.visible = mesh.count > 0;
    mesh.instanceMatrix.needsUpdate = true;
  }
}
const _shrubScale = new THREE.Vector3();
