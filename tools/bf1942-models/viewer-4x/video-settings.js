// OPTIONS > VIDEO: the player's video settings, what each one does in the
// client, and where the page keeps them.
//
// The game's VIDEO OPTIONS rows are fields of one settings record (the
// `game.set*` console words write them, BF1942.exe 0x006aefd0..0x006af0c0),
// and the video apply (0x006b0db0, with 0x006aeee0 for the texture fields)
// hands each to the part of the engine that uses it. Ledger rows VID-1..VID-9
// (features/bf1942-engine-reference/ledger.md) carry the addresses; this
// module holds the numbers they read:
//
//   GRAPHICS QUALITY 1..3   renderer.globalLodPercent 0.6 / 0.8 / 1 (the
//                           static meshes' LOD swaps and small-mesh cull,
//                           `mesh-cull.js`), TreeRenderer's
//                           billboardDistanceScale 1 / 1.5 / 2 (where a tree
//                           becomes its card) and lodObjectDistanceLodFactor
//                           0.3 / 0.5 / 1 (VID-1)
//   EFFECTS QUALITY 1..3    the emitters' intensityScale 0.3 / 0.5 / 1: every
//                           emitter spawns that fraction as often (VID-2)
//   ENVIRONMENT MAPPING     the StandardMesh reflection stage on or off (VID-3)
//   LIGHTMAPS               object lightmaps on, or the lit path (VID-4)
//   TEXTURE QUALITY 1..5    20..100 %: the texture manager drops 3, 2, 1, 0, 0
//                           top mip levels, and 100 % adds a mip LOD bias of
//                           -1.5 (VID-5)
//   VIEW DISTANCE 50..100   a percentage of the level's own view distance,
//                           which also resets the fog to the view distance's
//                           law (VID-6, FOG-4)
//   VIDEO PERFORMANCE       LOW / MEDIUM / HIGH run Settings/Default/
//                           Video{Low,Medium,High}.con (VID-8); CUSTOM is any
//                           other mix
//
// With nothing stored every value is the game's HIGH, which is also what
// the viewer drew before these rows existed: LOD percent 1, every emitter at
// its full intensity, reflections and lightmaps on, full mips (80 %), the
// level's whole view distance. Two rows are this site's own: RENDER SCALE
// (the WebGL canvas's pixel ratio, a fraction of the screen's) and
// ANTI-ALIASING, which keeps its own key (`render-antialias.js`).
//
// Kept per browser under `bf42-mesh-video` (JSON). Every read and write is
// wrapped: private mode and blocked site data leave the defaults.

export const VIDEO_KEY = 'bf42-mesh-video';
/** Local mod: how far past the level's own view distance the slider goes, in percent. */
export const MAX_VIEW_PERCENT = 800;

/** The game's HIGH (Settings/Default/VideoHigh.con) and this page's
 *  extra rows at the look the viewer has always had. */
export const DEFAULT_VIDEO = Object.freeze({
  graphicsQuality: 3,
  effectsQuality: 3,
  environmentMapping: true,
  lightmaps: true,
  textureQuality: 5,   // 4x texture copy: 100 %, the GPU's full anisotropic filtering
  viewDistance: 400, // local mod: the original's 100, raised so the haze starts far out
  renderScale: 100,
  // Local mod: the world's field of view on foot, degrees (57 is retail's 57.3).
  fieldOfView: 57,
  // Local mod (2026-11-15): ENHANCED GRAPHICS, this page's real-time sun
  // shadows (gfx-lab.js) and post effects (post-fx.js). Off is the classic
  // look the live site draws, about 6 ms a frame cheaper with 32 bots (CPU
  // 1.8, GPU 3.9: features/modern-front-end, "Graphics quality"). Built
  // with the level, so a change takes the next one.
  enhanced: true,
  // Local mod (2026-11-29): MOTION BLUR, the camera's own (post-fx.js
  // `MOTION_BLUR`): 0 off, 1 low, 2 high. Off by default (the owner asked for
  // it as an option, for a cinematic look). Needs ENHANCED GRAPHICS.
  motionBlur: 0,
  // Local mod (2026-11-30): WATER REFLECTIONS (water-reflection.js), the world
  // mirrored in the sea: 0 off, 1 low (a 0.3-size view, the default), 2 high
  // (0.5), with off as a choice, as the owner asked.
  waterReflections: 1,
  // Local mod (2026-12-01): SURFACE DETAIL, 0 off / 1 low / 2 high: the
  // engine's specular term on the materials that declare one, the terrain
  // detail texture's relief, and the crevice shading baked into its alpha
  // (level-shading.js `setSurfaceDetail`, features/berlin-lighting-and-depth).
  // A local mod throughout, so it has a switch like the rest.
  detail: 2,
  // Local mod (2026-12-03): GRASS, 0 off / 1 low / 2 high (grass.js,
  // features/grass-density-map): only on a level with a painted grass map.
  // Off also takes the flowers, rocks and rubble scattered with it.
  grass: 2,
  // Local mod (2026-12-08, features/graphics-presets): DYNAMIC LIGHT, the
  // light of muzzle flashes, shells and fires on the world around them
  // (combat-light.js). Off is the original game's look. Live.
  dynamicLight: true,
  // Local mod (2026-12-08, features/graphics-presets): FRAME PACING
  // (frame-pacing.js). On, the frames are held to an even beat where that
  // costs no frames. Off (the default since 2026-12-09,
  // features/performance-60fps: the beat held 64-bot matches at 30 fps)
  // draws every refresh the screen gives. Stored as `paceFrames`: the old
  // `framePacing` key held `true` for everyone who ever saved a setting, so
  // it is not read. Live; `?pace=` in the address wins.
  paceFrames: false,
});

/** `Settings/Default/Video{Low,Medium,High}.con`, the files VIDEO
 *  PERFORMANCE runs (BF1942.exe 0x006afc40, 0x006afac8, 0x006af954). Their
 *  shadows line is left out: the viewer draws no dynamic shadows. */
export const RETAIL = Object.freeze({
  1: Object.freeze({ graphicsQuality: 1, effectsQuality: 1, environmentMapping: false, lightmaps: false, textureQuality: 1, viewDistance: 75 }),
  2: Object.freeze({ graphicsQuality: 2, effectsQuality: 2, environmentMapping: false, lightmaps: true, textureQuality: 3, viewDistance: 100 }),
  3: Object.freeze({ graphicsQuality: 3, effectsQuality: 3, environmentMapping: true, lightmaps: true, textureQuality: 4, viewDistance: 100 }),
});

/** Local mod (features/graphics-presets): each preset also sets this site's
 *  own extras, so one choice turns every added cost off or on together. Low
 *  and Classic draw none of them; Classic keeps retail High's quality, the
 *  original game's look on a fast machine. */
const EXTRAS_OFF = Object.freeze({ enhanced: false, motionBlur: 0, waterReflections: 0, detail: 0, grass: 0, dynamicLight: false });
export const PRESETS = Object.freeze({
  1: Object.freeze({ ...RETAIL[1], ...EXTRAS_OFF }),
  2: Object.freeze({ ...RETAIL[2], enhanced: true, motionBlur: 0, waterReflections: 0, detail: 1, grass: 1, dynamicLight: true }),
  3: Object.freeze({ ...RETAIL[3], enhanced: true, motionBlur: 0, waterReflections: 1, detail: 2, grass: 2, dynamicLight: true }),
  4: Object.freeze({ ...RETAIL[3], ...EXTRAS_OFF }),
});

/** VIDEO PERFORMANCE's radio lines: `Options/Video/Performance`. Local mod:
 *  `classic` (4), this site's own. */
export const PERFORMANCE = Object.freeze({ custom: 0, low: 1, medium: 2, high: 3, classic: 4 });

/** GRAPHICS QUALITY's three numbers, by the setting (VID-1, 0x006b0e0d..0x006b0e82). */
export const GRAPHICS = Object.freeze({
  1: Object.freeze({ lodPercent: 0.6, billboardDistanceScale: 1, lodObjectFactor: 0.3 }),
  2: Object.freeze({ lodPercent: 0.8, billboardDistanceScale: 1.5, lodObjectFactor: 0.5 }),
  3: Object.freeze({ lodPercent: 1, billboardDistanceScale: 2, lodObjectFactor: 1 }),
});

/** EFFECTS QUALITY's emitter intensity scale (VID-2, 0x006b0ea3..0x006b0edf). */
export const EFFECTS = Object.freeze({ 1: 0.3, 2: 0.5, 3: 1 });

/** TEXTURE QUALITY: the mips the texture manager skips and the LOD bias
 *  (VID-5, the jump table at 0x006aefb8). */
// 4x texture copy (viewer-4x): no setting drops a texture's top mip levels,
// so the 4x art is never drawn at a quarter of its size.
export const TEXTURE = Object.freeze({
  1: Object.freeze({ mipSkip: 0, lodBias: 0 }),
  2: Object.freeze({ mipSkip: 0, lodBias: 0 }),
  3: Object.freeze({ mipSkip: 0, lodBias: 0 }),
  4: Object.freeze({ mipSkip: 0, lodBias: 0 }),
  5: Object.freeze({ mipSkip: 0, lodBias: -1.5 }),
});

/** Local mod: FIELD OF VIEW's steps, degrees (57: retail's 57.3, `soldier.js` `FOV_DEG`). */
export const FOV_STEPS = Object.freeze([50, 57, 65, 75, 85, 95, 105]);

/** Local mod: MOTION BLUR's steps: off, low, high. */
export const MOTION_BLUR_STEPS = Object.freeze([0, 1, 2]);

/** RENDER SCALE's steps, percent of the screen's own pixel ratio. */
export const RENDER_SCALES = Object.freeze([50, 75, 100, 125, 150]);

const clampInt = (v, lo, hi, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

/** A whole, valid settings object out of anything (a stored blob, a partial
 *  change): missing or broken fields take the default. */
export function normalizeVideo(value = {}) {
  const v = value && typeof value === 'object' ? value : {};
  const bool = (x, d) => (typeof x === 'boolean' ? x : d);
  const scale = Number(v.renderScale);
  return {
    graphicsQuality: clampInt(v.graphicsQuality, 1, 3, DEFAULT_VIDEO.graphicsQuality),
    effectsQuality: clampInt(v.effectsQuality, 1, 3, DEFAULT_VIDEO.effectsQuality),
    environmentMapping: bool(v.environmentMapping, DEFAULT_VIDEO.environmentMapping),
    lightmaps: bool(v.lightmaps, DEFAULT_VIDEO.lightmaps),
    textureQuality: clampInt(v.textureQuality, 1, 5, DEFAULT_VIDEO.textureQuality),
    // The game's edit box takes 50..100 and the setter caps at 100 (0x006af061).
    // (local mod: past the original's 100 %, up to 8x the level's view distance)
    viewDistance: clampInt(v.viewDistance, 50, MAX_VIEW_PERCENT, DEFAULT_VIDEO.viewDistance),
    renderScale: RENDER_SCALES.includes(scale) ? scale : DEFAULT_VIDEO.renderScale,
    fieldOfView: FOV_STEPS.includes(Number(v.fieldOfView)) ? Number(v.fieldOfView) : DEFAULT_VIDEO.fieldOfView,
    enhanced: bool(v.enhanced, DEFAULT_VIDEO.enhanced),
    motionBlur: clampInt(v.motionBlur, 0, 2, DEFAULT_VIDEO.motionBlur),
    waterReflections: clampInt(v.waterReflections, 0, 2, DEFAULT_VIDEO.waterReflections),
    grass: clampInt(v.grass, 0, 2, DEFAULT_VIDEO.grass),
    // Kept since 2026-12-08: before, a stored SURFACE DETAIL was dropped here
    // and every page drew High whatever the row said.
    detail: clampInt(v.detail, 0, 2, DEFAULT_VIDEO.detail),
    dynamicLight: bool(v.dynamicLight, DEFAULT_VIDEO.dynamicLight),
    paceFrames: bool(v.paceFrames, DEFAULT_VIDEO.paceFrames),
    // The last mix that matched no preset, which CUSTOM brings back (the
    // game's CUSTOM runs the profile's VideoCustom.con, 0x006af3ba).
    custom: v.custom && typeof v.custom === 'object' ? stripCustom(v.custom) : null,
  };
}

function stripCustom(value) {
  const { custom: _custom, ...rest } = normalizeVideo({ ...value, custom: null });
  return rest;
}

/** Which VIDEO PERFORMANCE line `settings` is: the preset it matches on
 *  every field a preset sets, else CUSTOM (0). */
export function performanceOf(settings) {
  const v = normalizeVideo(settings);
  for (const [level, preset] of Object.entries(PRESETS)) {
    if (Object.entries(preset).every(([k, x]) => v[k] === x)) return Number(level);
  }
  return PERFORMANCE.custom;
}

/** `settings` with a preset's values written over it (the extras kept).
 *  CUSTOM (0) brings back the last mix that matched no preset, if any. */
export function applyPreset(settings, level) {
  const v = normalizeVideo(settings);
  const preset = Number(level) === PERFORMANCE.custom ? v.custom : PRESETS[level];
  if (!preset) return v;
  const { renderScale: _scale, ...game } = preset;
  return normalizeVideo({ ...v, ...game, custom: v.custom });
}

/** The view distance the client draws to: the level's own times the row's
 *  percentage (VID-6: `fild [+0x18]`, `fmul 0.01`, `fmul [+0x1c]`). */
export function scaledViewDistance(levelDistance, percent) {
  return levelDistance * normalizeVideo({ viewDistance: percent }).viewDistance / 100;
}

/** The fog the client's view distance setter writes (FOG-4, 0x00462b30):
 *  start a quarter of it, end all of it, each 50 m less when the quarter is
 *  over 50 m. */
export function viewDistanceFog(distance) {
  const quarter = distance * 0.25;
  return quarter > 50
    ? { start: quarter - 50, end: distance - 50 }
    : { start: quarter, end: distance };
}

function browserStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** The stored settings, defaults where none. Never throws. */
export function storedVideo(storage = browserStorage()) {
  try {
    const text = storage?.getItem(VIDEO_KEY);
    return normalizeVideo(text ? JSON.parse(text) : {});
  } catch {
    return normalizeVideo({});
  }
}

/** Whether the player has stored anything at all. */
export function hasStoredVideo(storage = browserStorage()) {
  try { return storage?.getItem(VIDEO_KEY) != null; } catch { return false; }
}

/** Keep `settings`, or forget them with null. Never throws. */
export function storeVideo(settings, storage = browserStorage()) {
  try {
    if (settings === null || settings === undefined) storage?.removeItem(VIDEO_KEY);
    else storage?.setItem(VIDEO_KEY, JSON.stringify(normalizeVideo(settings)));
  } catch { /* private mode: the choice lasts the page */ }
}

const listeners = new Set();

/** Be told when a screen on this page changes the settings: `fn(settings)`.
 *  Returns the unsubscribe. The level page applies what it can live. */
export function onVideoChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Store a change (a partial object) and tell the page. Returns the whole
 *  new settings. */
export function changeVideo(change, storage = browserStorage()) {
  let next = change === null ? normalizeVideo({}) : normalizeVideo({ ...storedVideo(storage), ...change });
  // A mix no preset matches is CUSTOM's from now on.
  if (change !== null && performanceOf(next) === PERFORMANCE.custom) next = normalizeVideo({ ...next, custom: next });
  storeVideo(change === null ? null : next, storage);
  for (const fn of listeners) {
    try { fn(next); } catch (error) { console.warn('video settings listener failed', error); }
  }
  return next;
}
