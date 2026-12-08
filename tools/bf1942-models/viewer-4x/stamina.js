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
  /** Per second, running. 100 / 4: twenty-five seconds from full (the
   *  owner, 2026-11-13: "double the sprint duration, so it last longer";
   *  twelve and a half before, six before that). */
  drain: 4,
  /** Per second, walking or crouched and moving. */
  regenMoving: 8,
  /** Per second, standing still. */
  regenStill: 14,
  /** Run dry, the run comes back above this. */
  unlock: 25,
  /** The local player's standing walk, a share of retail's 2 m/s: 3 m/s (the
   *  owner: "increase the walking speed by 1.5x"). `?movespeed=` sets it. */
  walkScale: (() => {
    const v = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('movespeed')) : NaN;
    return Number.isFinite(v) && v > 0 ? v : 1.5;
  })(),
  /** His run, a share of retail's 6 m/s: 6.5 m/s, a soldier with his kit on at
   *  a sprint (the owner, 2026-11-08: "the sprint speed is too fast, maybe
   *  you can adjust it to what you think is most realistic running speed for
   *  a soldier carrying gear"; 9 m/s before, a sprinter's without gear).
   *  `?runspeed=` sets it. */
  runScale: (() => {
    const v = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('runspeed')) : NaN;
    return Number.isFinite(v) && v > 0 ? v : 6.5 / 6;
  })(),
  /** The `Recover/ShowRecover` value of the soldier slot's stamina bar. */
  showRecover: 8,
};

/**
 * Local mod (the owner, 2026-11-26; features/mg42-lmg): a heavy gun in the
 * kit weighs on the man carrying it. "make him slower than normal soldiers,
 * less sprinting, longer time to regain stamina ... we gotta nerf this guy".
 * Each is a share of the stamina numbers above: `walk` and `run` of his
 * speeds, `drain` of the run's cost, `regen` of the refill, and `unlock` the
 * level a run run dry comes back at. INVENTION, ours. `?mg42load=0` leaves
 * the gunner as light as the others.
 */
export const LOADS = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('mg42load') !== '0',
  byWeapon: {
    // 4.55 m/s at a run, 2.25 walking (the owner, 2026-11-27: "make the mg42
    // assault slower and less stamina"; 5.3 and 2.55 before); an
    // eight-second sprint from full (twelve and a half before, 25 for the
    // others); 40 % of the refill, and a run run dry comes back at half.
    MG42LMG: { walk: 0.75, run: 0.7, drain: 3, regen: 0.4, unlock: 50,
      // A bot carrying it (the owner, 2026-11-27: "be sure the bots also have
      // the same limitations as you as the player: slow movement, lie down
      // for aim, standing up and crouching is chaotic"): his spread by stance
      // over the gun's own (bot.js), and he lies down to fire. Bots have no
      // stamina; `walk` and `run` slow their own gaits (bot-aim.js).
      botSpread: { stand: 1.5, crouch: 1.4, prone: 0.45 }, proneToFire: true },
  },
};

/** The load of a kit (its slots `[{ weapon }]`, or weapon names): the first
 *  heavy weapon's, or null. */
export function loadOf(items) {
  if (!LOADS.on || !items) return null;
  for (const item of items) {
    const load = LOADS.byWeapon[typeof item === 'string' ? item : item?.weapon];
    if (load) return load;
  }
  return null;
}

/** The stamina of one soldier. `update` returns whether he runs this frame. */
export function createStamina() {
  const state = {
    value: STAMINA.max,
    locked: false,
    running: false,
    /**
     * `run`: Shift held. `moving`: any move input. `canRun`: standing, on his
     * feet (not crouched, prone, swimming, climbing or in the air). `load`:
     * his kit's (`loadOf`), or null.
     */
    update(dt, { run, moving, canRun, load = null }) {
      // The load this frame, for the bar's unlock mark (modern-hud.js).
      state.load = load;
      const want = run && moving && canRun;
      state.running = want && !state.locked && state.value > 0;
      const regen = (moving ? STAMINA.regenMoving : STAMINA.regenStill) * (load?.regen ?? 1);
      if (state.running) state.value = Math.max(0, state.value - STAMINA.drain * (load?.drain ?? 1) * dt);
      else state.value = Math.min(STAMINA.max, state.value + regen * dt);
      if (state.value <= 0) state.locked = true;
      if (state.locked && state.value > (load?.unlock ?? STAMINA.unlock)) state.locked = false;
      return state.running;
    },
    reset() { state.value = STAMINA.max; state.locked = false; state.running = false; },
    /** The level a run run dry comes back at, this man's load counted. */
    get unlock() { return state.load?.unlock ?? STAMINA.unlock; },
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
