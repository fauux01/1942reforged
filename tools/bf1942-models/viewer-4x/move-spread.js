// Local mod (features/moving-crosshair-spread): the hand weapon's cone opens
// on a sprint and wider still in the air, and closes again as he slows or
// lands (the owner, 2026-12-14). Not the engine's: retail's speed channel is
// binary on the throttle, so a walk and a run fill it alike, and its misc
// channel raises once on the take-off tick (deviation.js, DEV-15). This is a
// share added on top of `ads.js` `spreadOf`, which the crosshair and the
// rounds both read, so the cross keeps telling the truth.
//
// Imports nothing, so `tests/test_move_spread.mjs` runs it under node.

export const MOVE_SPREAD = {
  /** Extra share of the spread at a sprint and in the air (1: twice as wide). */
  sprint: 0.8, air: 1.8,
  /** Ease rates, per second: how fast the cone opens, and closes. */
  open: 10, close: 4,
  /** Input below this is no movement (deviation.js `INPUT_DEADZONE`). */
  deadzone: 0.01,
};

/** The share this frame asks for. `input` the frame's (`walk` false is the
 *  run, stamina.js), `soldier` the body; `sprintOn` whether Shift runs. */
export function moveSpreadTarget(input, soldier, sprintOn) {
  if (!soldier) return 0;
  const swimming = !!soldier.swim?.swimming, climbing = !!soldier.climb?.active;
  if (!soldier.grounded && !swimming && !climbing) return MOVE_SPREAD.air;
  const moving = Math.abs(input?.forward ?? 0) > MOVE_SPREAD.deadzone || Math.abs(input?.strafe ?? 0) > MOVE_SPREAD.deadzone;
  return sprintOn && moving && input && !input.walk && soldier.stance === 'stand' ? MOVE_SPREAD.sprint : 0;
}

/** `share` eased toward `target` over `dt` seconds. */
export function easeMoveSpread(share, target, dt) {
  const rate = target > share ? MOVE_SPREAD.open : MOVE_SPREAD.close;
  const next = share + (target - share) * (1 - Math.exp(-rate * Math.max(0, dt)));
  return Math.abs(next - target) < 1e-3 ? target : next;
}
