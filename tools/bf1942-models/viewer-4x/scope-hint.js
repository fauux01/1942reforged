// Local mod (the owner, 2026-12-07: "can you add a key hint for the sniper
// scope too?"): as a scoped rifle comes to hand, and the first time it is
// scoped in after that, the keys over the weapon bar: the right button for
// the scope, and the WALK key (Shift unless rebound) to hold the breath
// (scope-breath.js). The bazooka's hint (key-hint.js).

import { isSniperScope } from './scope-feel.js';
import { createKeyHint, keyHintHtml } from './key-hint.js';

export const SCOPE_HINT = { seconds: 5 };

/** `page`: `handWeapon`, `dead`, `inSeat` getters and `breathKey()`, the
 *  label of the key bound to WALK (null for none). */
export function createScopeHint(page) {
  const hint = createKeyHint([]);
  let hintFor = null, scopedShown = false;
  function show() {
    const key = (page.breathKey?.() ?? 'Shift').toUpperCase();
    hint.el.innerHTML = keyHintHtml([[['RMB'], 'SCOPE'], [[key], 'HOLD BREATH']]);
    hint.show(SCOPE_HINT.seconds);
  }
  return {
    hint,
    /** Once a frame. */
    frame() {
      const hw = page.handWeapon;
      const rifle = !!hw && !page.dead && !page.inSeat && isSniperScope(hw) ? hw : null;
      if (rifle && hintFor !== rifle) { hintFor = rifle; scopedShown = false; show(); }
      else if (!rifle && hintFor) { hintFor = null; hint.hide(); }
      else if (rifle && !scopedShown && (rifle.scopeIn ?? 0) > 0.6) { scopedShown = true; show(); }
    },
  };
}
