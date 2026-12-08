// Local mod (INVENTION, features/underwater-view): what the eye sees under
// the sea. Retail draws nothing of its own there: the camera below the water
// plane sees the level as if the water were air (the owner, 2026-12-05:
// "would it be possible to make a underwater shader somehow? when I swim in
// 1st person view I can see underwater like this").
//
// This module only decides, once a frame, whether the eye is under the water
// and what water it is in. The drawing is two terms in passes that already run:
//
//   - post-fx.js GFX_APPLY (ENHANCED GRAPHICS, where the frame's depth is
//     read): each pixel's distance through the water, the water's colour
//     taking over with distance (red goes first, then green). The surface is
//     seen from below: inside Snell's window (48.6 degrees from straight up)
//     the sky and the shore show through, dimmed; outside it the surface
//     mirrors the water's own colour. Moving light ripples over the ground
//     close to the surface, and the frame wavers a little.
//   - post-fx.js COMPOSITE (every post chain): a colour filter over the whole
//     frame, the first-person weapon included. Without the depth pass it is
//     the whole look: a flat murk.
//
// The water mesh is hidden while the eye is under it (with the depth pass
// only, which draws the surface itself): its shading is the one seen from
// above. The water reflection already stops below the surface.
// `?underwater=0` turns all of it off. Cost: nothing above the water; under
// it, one fullscreen pass that would otherwise be skipped when the occlusion,
// fog and eye are all off.

import { waterLookFor, waveLiftAt } from './water-look.js';

const PARAMS = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

/** How clear each theatre's water is: `density` per metre (about 3/density
 *  metres to see), `dim` how fast the light fades with the eye's depth. */
// The owner, 2026-12-05: "should be low visibility, like foggy with shorter
// view distance because many of the times the underwater ground is kinda ugly".
// The ground near the swimmer reads (5-10 m), by 20 m (river) to 40 m
// (tropical) the water hides everything.
const CLARITY = {
  tropical: { density: 0.075, dim: 0.03 },
  desert: { density: 0.085, dim: 0.035 },
  cold: { density: 0.11, dim: 0.045 },
  river: { density: 0.16, dim: 0.06 },
};

export const UNDERWATER = {
  on: PARAMS.get('underwater') !== '0',
  /** The eye counts as under this far below the flat water level (m): the
   *  swell hides the surface a few cm either side. */
  margin: 0.04,
  /** This frame: eye under the water, its depth (m), the water's level. */
  under: false,
  depth: 0,
  level: 0,
  /** Linear fog colour, the colour filter (multiplier), per-metre density. */
  colour: [0.02, 0.12, 0.14],
  filter: [0.5, 0.82, 0.9],
  density: 0.11,
  dim: 0.045,
  /** `?underwaterdensity=` tuning: the fog's density scaled by this. */
  densityScale: Number(PARAMS.get('underwaterdensity')) || 1,
};

const linear = v => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** The water colour and clarity of a level, from its name (water-look.js). */
export function underwaterLookFor(levelName = '') {
  const look = waterLookFor(levelName);
  const kind = kindOf(look);
  const mid = look.mid.map(linear);
  const deep = look.deep.map(linear);
  // The murk: between the deep and the middle colour, darker, so the ground
  // near the eye still stands out against it.
  const colour = mid.map((m, i) => (m * 0.55 + deep[i] * 0.45) * 0.6);
  const top = Math.max(...colour) || 1;
  // The filter: the water's hue, red cut most, never below a third.
  const filter = colour.map(c => 0.35 + 0.65 * Math.sqrt(c / top));
  return { colour, filter, ...CLARITY[kind] };
}

function kindOf(look) {
  // waterLookFor returns one of four shared objects; tell them apart by swell.
  if (look.swell >= 1.2) return 'cold';
  if (look.swell >= 1.0) return 'tropical';
  if (look.swell >= 0.7) return 'desert';
  return 'river';
}

/**
 * `page`: `sky()` (level-sky.js: `waterObj`, `waterUniforms`), `waterLevel()`,
 * `bedHeight(x, z)` (the sea bed, for the waves' fade), `levelName()`,
 * `depthPass()` (true when post-fx.js runs the depth-reading pass).
 * `tick(camera)` once a frame, before the world is drawn.
 */
export function createUnderwater(page) {
  let lookFor = null;
  let hidden = null;
  const restore = () => {
    if (hidden) hidden.visible = true;
    hidden = null;
  };
  return {
    tick(camera) {
      const level = page.waterLevel?.();
      if (!UNDERWATER.on || !camera || !Number.isFinite(level)) {
        UNDERWATER.under = false;
        restore();
        return;
      }
      const name = page.levelName?.() ?? '';
      if (lookFor !== name) {
        lookFor = name;
        const l = underwaterLookFor(name);
        UNDERWATER.colour = l.colour;
        UNDERWATER.filter = l.filter;
        UNDERWATER.density = l.density;
        UNDERWATER.dim = l.dim;
      }
      camera.updateMatrixWorld();
      const e = camera.matrixWorld.elements;
      const y = e[13];
      // The drawn surface over the eye: the flat level plus the waves there
      // (water-look.js). Measured off the flat level alone, a swimmer whose
      // eye a wave had covered still counted as above the water.
      const sky = page.sky?.() ?? null;
      const bed = page.bedHeight?.(e[12], e[14]);
      const surface = level + waveLiftAt(sky?.waterUniforms, e[12], e[14], Number.isFinite(bed) ? level - bed : undefined);
      const depth = surface - y;
      UNDERWATER.level = surface;
      UNDERWATER.depth = Math.max(0, depth);
      UNDERWATER.under = depth > UNDERWATER.margin;
      const water = sky?.waterObj ?? null;
      if (UNDERWATER.under && page.depthPass?.()) {
        if (water && water !== hidden) {
          restore();
          if (water.visible !== false) { water.visible = false; hidden = water; }
        }
      } else restore();
    },
    /** A level change: the old mesh shown again, the look found anew. */
    reset() { restore(); lookFor = null; UNDERWATER.under = false; },
  };
}
