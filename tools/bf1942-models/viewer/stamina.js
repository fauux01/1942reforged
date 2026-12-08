// Local mod: modern movement keys and a stamina bar (features/modern-movement).
//
// The owner: "I want sprinting/running to be holding down shift, while normal
// W press is what is now holding down shift: slow walk ... where you don't
// have infinite sprint, so we add that little indicator how much stamina you
// have left."
//
// Retail runs on W and walks with Shift held (`c_PIWalk`, a third of the run,
// standing only: `soldier-locomotion.js` `WALK_SPEED_FACTOR`). Here, for the
// local player only, the two swap: W alone walks, W with Shift held runs, at
// the run's own speed, while there is stamina. Running drains it; anything
// else refills it, faster standing still. Run it empty and the run is locked
// until it is back above `unlock`. Numbers from the earlier port's sprint
// (ww2-game/port/web/js/main.js). The bots keep retail's gaits.
//
// The bar is the game's own: `reloadtimebar_empty_32x64` filled with
// `staminabar_full_64x32`, the pair the engine's vehicle panel binds for its
// stamina branch (`Recover/ShowRecover == 7`), put in the soldier slot where
// the rocket pack's fuel bar goes (`== 3`), as `Recover/ShowRecover == 8`.
// Shown only while the stamina is below full.
//
// `?sprint=0` puts retail's keys back (W runs, Shift walks, no stamina).

export const STAMINA = {
  on: typeof location !== 'undefined' && new URLSearchParams(location.search).get('sprint') !== '0',
  max: 100,
  /** Per second, running. 100 / 16: six seconds from full. */
  drain: 16,
  /** Per second, walking or crouched and moving. */
  regenMoving: 8,
  /** Per second, standing still. */
  regenStill: 14,
  /** Run dry, the run comes back above this. */
  unlock: 25,
  /** The local player's standing walk and run, as shares of retail's
   *  (2 and 6 m/s): the owner's "increase the walking speed by 1.5x, and
   *  sprinting speed by 1.5x" (2026-11-08). `?movespeed=` sets it. */
  speedScale: (() => {
    const v = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('movespeed')) : NaN;
    return Number.isFinite(v) && v > 0 ? v : 1.5;
  })(),
  /** The `Recover/ShowRecover` value of the soldier slot's stamina bar. */
  showRecover: 8,
};

/** The stamina of one soldier. `update` returns whether he runs this frame. */
export function createStamina() {
  const state = {
    value: STAMINA.max,
    locked: false,
    running: false,
    /**
     * `run`: Shift held. `moving`: any move input. `canRun`: standing, on his
     * feet (not crouched, prone, swimming, climbing or in the air).
     */
    update(dt, { run, moving, canRun }) {
      const want = run && moving && canRun;
      state.running = want && !state.locked && state.value > 0;
      if (state.running) state.value = Math.max(0, state.value - STAMINA.drain * dt);
      else state.value = Math.min(STAMINA.max, state.value + (moving ? STAMINA.regenMoving : STAMINA.regenStill) * dt);
      if (state.value <= 0) state.locked = true;
      if (state.locked && state.value > STAMINA.unlock) state.locked = false;
      return state.running;
    },
    reset() { state.value = STAMINA.max; state.locked = false; state.running = false; },
    get share() { return state.value / STAMINA.max; },
  };
  return state;
}

/**
 * Add the stamina bar to a loaded `hud-layout.json` (`hud.js` `load`): one
 * leaf in the soldier slot, on the rocket pack's rect.
 */
export function addStaminaBar(layout) {
  if (!STAMINA.on) return;
  const group = layout?.groups?.soldierIcon;
  if (!group?.elements || group.elements.some(el => el.localStamina)) return;
  group.elements.push({
    kind: 'fill-picture',
    localStamina: true,
    rect: [69.0, 525.0, 32.0, 64.0],
    when: [
      { var: 'Soldier/ShowSoldierIcon', op: 'eq', value: true },
      { var: 'Recover/ShowRecover', op: 'eq', value: STAMINA.showRecover },
    ],
    picture: 'reloadtimebar_empty_32x64',
    fillPicture: 'staminabar_full_64x32',
    value: 1.0,
    valueVar: 'Recover/Recover',
    max: 1.0,
    size: 42,
    horizontalAlign: false,
    fillOrder: true,
  });
}
