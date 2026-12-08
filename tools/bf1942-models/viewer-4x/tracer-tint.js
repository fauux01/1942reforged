// Local mod: the colour every tracer burns (the owner, 2026-11-29: "Can you
// make sure all tracers are kinda more redish yellow than yellow?").
//
// Three things draw tracers, and each takes this tint:
//   - the game's own streak, `TLight_m1` with `tracklight_s` (a yellow,
//     about 227/198/65): the vehicle and emplaced guns' tracer rounds, the
//     stationary MG 42 among them. Its cloned materials' colour is multiplied
//     by `rgb` (`round-launch.js` `tracerClone`), so the texture is untouched;
//   - the page's own streak (`tracers.js`): the hand weapons', the bots' and
//     the ricochets'. Its colour is `streak`, past 1 so the bloom takes it;
//   - the fallback stand-in for an old glb with no streak (`round-visuals.js`).
//
// `?tracertint=0` keeps the old colours. The burning colour WWII tracers had
// by nation is less settled than it is often said to be (see
// features/tracer-colours); one warm orange-red is used for all for now.

const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();

export const TRACER_TINT = {
  on: params.get('tracertint') !== '0',
  /** Multiplied into the game's streak material (linear). Yellow 227/198/65
   *  becomes about 227/135/27: orange-red. */
  rgb: [1.0, 0.68, 0.42],
  /** The page's streak colour (linear, past 1 for the bloom); was 2.6/1.5/0.9. */
  streak: [2.8, 1.2, 0.42],
  /** The fallback stand-in's colour; was 0xffd9a0. */
  fallback: 0xffa45e,
};

/** The page streak's colour as it should be drawn, `[r, g, b]`. */
export function streakColour() {
  return TRACER_TINT.on ? TRACER_TINT.streak : [2.6, 1.5, 0.9];
}

/** Tint a cloned material of the game's tracer streak once. */
export function tintTracerMaterial(material) {
  if (!TRACER_TINT.on || !material?.color || material.userData?.tracerTinted) return;
  material.color.r *= TRACER_TINT.rgb[0];
  material.color.g *= TRACER_TINT.rgb[1];
  material.color.b *= TRACER_TINT.rgb[2];
  material.userData = { ...(material.userData ?? {}), tracerTinted: true };
}
