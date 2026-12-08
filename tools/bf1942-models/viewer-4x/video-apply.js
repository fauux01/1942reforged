// OPTIONS > VIDEO on the map page (and so in a replay, which is the map page):
// the player's settings (`video-settings.js`) put into the renderer and the
// systems that draw. Read once when the page starts and applied again on
// every change the options screen makes, live where the client's own change
// is live:
//
//   GRAPHICS QUALITY      the statics' `globalLodPercent` (`mesh-cull.js`) and
//                         where trees become cards (`tree-foliage.js`)
//   EFFECTS QUALITY       every emitter's intensity (`effects-core.js`)
//   ENVIRONMENT MAPPING   the reflection stage's switch (`envmap.js`)
//   TEXTURE QUALITY       the textures' finest mip and anisotropy
//                         (`texture-quality.js`)
//   VIEW DISTANCE         the far plane, the fog and the statics' cull
//                         (`level-sky.js`)
//   RENDER SCALE          the WebGL canvas's pixel ratio
//
//   ENHANCED GRAPHICS     the sun's shadow (`gfx-lab.js` GFX.enabled) and the
//                         post chain (`post-fx.js` active), live when the page
//                         was built with them; a page started without them
//                         takes them on the next load
//   DYNAMIC LIGHT         the flashes' light on the world (`combat-light.js`)
//   FRAME PACING          the even beat (`frame-pacing.js` setPaced), unless
//                         the address sets `?pace=`
//
// LIGHTMAPS and ANTI-ALIASING are read when a level is built (the options
// screen says NEXT LEVEL until the level matches).

import { onVideoChange, storedVideo, EFFECTS, GRAPHICS } from './video-settings.js';
import { setLodPercent } from './mesh-cull.js';
import { setBillboardDistanceScale } from './tree-foliage.js';
import { setEmitterIntensityScale } from './effects-core.js';
import { ENVMAP_SWITCH } from './envmap.js';
import { createTextureQuality } from './texture-quality.js';
import { MOTION_BLUR } from './post-fx.js';
import { setWaterReflections } from './water-reflection.js';
import { setSurfaceDetail } from './level-shading.js';
import { setGrassQuality } from './grass.js';
import { GFX } from './gfx-lab.js';
import { FLASH } from './combat-light.js';

/** The pixel ratio RENDER SCALE `scale` (percent) gives over `base`, the
 *  ratio the page drew at before the row existed. Capped at 4. */
import { FOV_DEG, VIEW } from './soldier.js';

export function scaledPixelRatio(base, scale) {
  const r = base * (scale > 0 ? scale : 100) / 100;
  return Math.min(4, Math.max(0.25, r));
}

/**
 * `renderer`; `basePixelRatio` (what the page asked for: `?dpr`, else the
 * screen's capped at 2); `resize()` re-sizes the drawing buffer; `level()`
 * the level object (its `applyViewDistance`), `roots()` the scenes whose
 * textures TEXTURE QUALITY walks. Local mod: `postFx()` the post chain or
 * null, `pacer()` the frame pacer (null before it exists), `paceForced`
 * true when the address sets `?pace=`, `enhancedForced` when it sets `?fx=`,
 * `?gfx=` or `?suntune=` (then the address decides, not the row).
 */
export function createVideoApply({ renderer, basePixelRatio, resize, level, roots, postFx = () => null, pacer = () => null, paceForced = false, enhancedForced = false }) {
  let settings = storedVideo();
  const textures = createTextureQuality({ renderer, roots });
  let applied = null;

  function apply(next = storedVideo()) {
    const prev = applied;
    settings = next;
    const g = GRAPHICS[settings.graphicsQuality] ?? GRAPHICS[3];
    setLodPercent(g.lodPercent);
    // The viewer's tree swap is HIGH's; the others are fractions of it.
    setBillboardDistanceScale(g.billboardDistanceScale / GRAPHICS[3].billboardDistanceScale);
    setEmitterIntensityScale(EFFECTS[settings.effectsQuality] ?? 1);
    ENVMAP_SWITCH.value = settings.environmentMapping ? 1 : 0;
    if (!prev || prev.textureQuality !== settings.textureQuality) textures.set(settings.textureQuality);
    if (!prev || prev.renderScale !== settings.renderScale) {
      const ratio = scaledPixelRatio(basePixelRatio, settings.renderScale);
      if (renderer.getPixelRatio() !== ratio) {
        renderer.setPixelRatio(ratio);
        resize();
      }
    }
    // Local mod: FIELD OF VIEW, read by the on-foot camera (`soldier.js` `VIEW`).
    VIEW.fov = settings.fieldOfView === 57 ? FOV_DEG : settings.fieldOfView;
    // Local mod: MOTION BLUR (post-fx.js `MOTION_BLUR`), live.
    MOTION_BLUR.level = settings.motionBlur ?? 0;
    // Local mod: WATER REFLECTIONS (water-reflection.js), live.
    setWaterReflections(settings.waterReflections ?? 1);
    // Local mod (2026-12-01): SURFACE DETAIL (level-shading.js), live.
    setSurfaceDetail(settings.detail ?? 2);
    // Local mod (2026-12-03): GRASS (grass.js), live.
    if (!prev || prev.grass !== settings.grass) setGrassQuality(settings.grass ?? 2);
    // Local mod (features/graphics-presets): the rest of the extras, live.
    if (!enhancedForced) {
      GFX.enabled = settings.enhanced;
      try { const fx = postFx(); if (fx) fx.active = settings.enhanced; } catch { /* before the chain */ }
    }
    FLASH.on = settings.dynamicLight;
    if (!paceForced) {
      try { pacer()?.setPaced?.(settings.framePacing); } catch { /* before the pacer */ }
    }
    if (prev && prev.viewDistance !== settings.viewDistance) {
      try { level()?.applyViewDistance?.(); } catch (error) { console.warn('view distance', error); }
    }
    applied = { ...settings };
    return applied;
  }

  apply(settings);
  onVideoChange(next => apply(next));

  return {
    apply,
    get settings() { return settings; },
    /** VIEW DISTANCE's percentage, for `level-sky.js`. */
    viewDistancePercent: () => settings.viewDistance,
    /** LIGHTMAPS, for the level being built. */
    lightmaps: () => settings.lightmaps,
    /** Each frame: textures that arrived since the last walk. */
    tick: now => textures.tick(now),
    textures,
  };
}
