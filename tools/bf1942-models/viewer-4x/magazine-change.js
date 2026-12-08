// How long a magazine change takes, and what it leaves in the gun.
//
// Every BF1942 weapon writes `reloadtime` and nothing else: the change takes
// that long, throws away what was left in the gun and seats a full magazine.
//
// Battlefield Vietnam's shell-at-a-time guns (the M91/30 sniper, the M40, the
// MBerg500 shotgun) add two words (features/m91-sniper):
//   - `singleBulletReloadtime`: added to `reloadtime` for each round the
//     loaded magazine is short of, as far as he carries them. The M91's
//     1.65 + 5 x 0.881 = 6.06 s from empty matches its 6.25 s reload clip,
//     which loads five rounds; a top-up of two plays the clip's first 3.4 s.
//   - `dropClipOnReload 0`: the rounds already in the gun stay, and the
//     magazine is topped up from what he carries.
// The rule as BattleView Vietnam (a Battlefield Vietnam port of this viewer)
// read it out of the engine's `FireArms::Reload` and `ReloadFinished`;
// written here from that description, not copied.
//
// What he carries is the spare magazines (`spare`), with the last of them
// part-given when a top-up took only some of its rounds: `backUsed` counts the
// rounds that last spare has already given. Pure: no `three`, no DOM.

/** Whether `magazine` loads a round at a time. */
export function loadsSingly(magazine) {
  return magazine?.singleBulletReloadTime > 0 && magazine?.dropClipOnReload === false;
}

/** The rounds carried behind the loaded magazine. */
export function carriedRounds(size, spare, backUsed = 0) {
  return Math.max(0, spare * size - (spare > 0 ? backUsed : 0));
}

/** Seconds the change takes with `rounds` in the gun. */
export function changeSpan(magazine, rounds, spare, backUsed = 0) {
  const base = magazine?.reloadTime ?? 2;
  const size = magazine?.size;
  if (!(magazine?.singleBulletReloadTime > 0) || !(size > 0)) return base;
  const short = Math.max(0, Math.min(size - rounds, carriedRounds(size, spare, backUsed)));
  return base + short * magazine.singleBulletReloadTime;
}

/** `{ rounds, spare, backUsed }` once the change is over. */
export function changedCounts(magazine, rounds, spare, backUsed = 0) {
  const size = magazine?.size;
  if (!loadsSingly(magazine) || !(size > 0)) {
    return { rounds: size, spare: spare - 1, backUsed: 0 };
  }
  const carried = carriedRounds(size, spare, backUsed);
  const taken = Math.min(size - rounds, carried);
  const rest = carried - taken;
  const left = Math.ceil(rest / size);
  return { rounds: rounds + taken, spare: left, backUsed: left * size - rest };
}
