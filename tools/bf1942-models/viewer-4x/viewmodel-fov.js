// Local mod (features/viewmodel-fov): the first-person arms widen with the
// player's FIELD OF VIEW (`soldier.js` `VIEW`), as the world does, up to a
// cap. The rigs are drawn at the engine's `set1pFov` (0.47 rad, 26.9
// degrees, at retail's 57.3 degree world), and the arms take the world's
// ratio of it, never past `VM_FOV.maxV`.
//
// Past the cap the frame shows what the rigs were never built to show: the
// cut end of a sleeve at the bottom of the frame. Measured in the pane on
// 2026-12-15, every cut-edge vertex over a fire and a reload, at 4:3, 16:9
// and 21:9 (the bottom edge decides it, so the window's shape does not):
// Marine arms on the Garand 33.0 degrees, Japanese on the Type 5 36.5,
// Marine on the shotgun 37.7, British and German arms 40.5 (StG 44) to 43.1
// (MP40). The magazines and clips leave the frame below 40.5 (MP40), 43.3
// (K98 clip), 57.9 (Type 5) and 73 (Thompson), so the sleeves bind first.
// features/viewmodel-fov/README.md has the table and the probe.

import { FOV_DEG } from './soldier.js';

// Applied to both projections so the world and the sights close in together.
export const ADS_FOV_SCALE = 0.92;

export const VM_FOV = {
  /** Vertical degrees the arms are never drawn wider than: under the
   *  lowest measured limit (33.0, the Marine arms). */
  maxV: 32,
};

const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();
/** `?vmfov=<degrees>` draws the arms at that vertical FOV whatever the cap,
 *  to look at how wide a rig goes before it shows its cut ends. */
const PIN = Number(params.get('vmfov')) || 0;

/**
 * The arms' vertical FOV (degrees) at the hip: `base` (the rig's `set1pFov`,
 * degrees) scaled by the world's `worldFov` over retail's, capped at
 * `VM_FOV.maxV`. A narrower world narrows the arms with it; a cap under a
 * rig's own FOV leaves the rig as it was.
 */
export function viewmodelHipFov(base, worldFov) {
  if (PIN > 0) return PIN;
  const want = base * worldFov / FOV_DEG;
  if (want <= base) return want;
  return Math.max(base, Math.min(want, VM_FOV.maxV));
}
