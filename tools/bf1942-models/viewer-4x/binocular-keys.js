// Local mod (the owner, 2026-12-07: "there should come up when we use the
// binoculars the different buttons for spotting, calling artillery etc, like
// ... when you aim the allied bazooka"). The binoculars on foot:
//
//   - the trigger spots the enemy along the line (map-spotter.js `mark`,
//     spotting.js `humanLooks`);
//   - the right button zooms, as retail's (`altFireOnce`, page-input.js);
//   - F calls artillery: retail's marker 30 m above the eye looking at the
//     point, and the team radio's "artillery support" (ledger SPOT-1..SPOT-5),
//     for any `artPos` gunner of his side to look through.
//
// A key hint over the weapon bar says so as they come to hand
// (key-hint.js, the bazooka's).

import { isMarkerWeapon } from './spotter.js';
import { createKeyHint } from './key-hint.js';

export const BINOCULAR_KEYS = {
  /** The artillery call (own-keys.js `binocularCall`). Free on foot in the
   *  shipped controls (`controls-defaults.js`). */
  call: 'KeyF',
  /** Seconds the hint stays up as they come to hand. */
  hintSeconds: 5,
};

/** The hand weapon when it is a marker weapon, carried on foot by a live
 *  man; null otherwise. */
export function binocularsInHand(page) {
  const hw = page.handWeapon;
  if (!hw?.group || !isMarkerWeapon(hw.group.stats)) return null;
  return page.dead || page.inSeat ? null : hw;
}

/** `page`: `handWeapon`, `dead`, `inSeat`, `menuUp` (getters) and
 *  `callArtillery(group)` (map-spotter.js `mark(group, { call: true })`). */
export function createBinocularKeys(page) {
  const hint = createKeyHint([[['LMB'], 'SPOT ENEMY'], [['RMB'], 'ZOOM'], [['F'], 'CALL ARTILLERY']]);
  let hintFor = null;
  addEventListener('keydown', e => {
    if (e.code !== BINOCULAR_KEYS.call || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const hw = binocularsInHand(page);
    if (!hw || page.menuUp) return;
    page.callArtillery(hw.group);
  });
  return {
    hint,
    /** Once a frame: the hint each time they come to hand. */
    frame() {
      const hw = binocularsInHand(page);
      if (hw && hintFor !== hw) { hintFor = hw; hint.show(BINOCULAR_KEYS.hintSeconds); }
      else if (!hw && hintFor) { hintFor = null; hint.hide(); }
    },
  };
}
