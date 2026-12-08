// The medic pack's and the wrench's budget: a `magType 1` magazine ("healing
// type", the packs' own `Objects.con`), which drains as it heals and grows
// back by itself. Read from the client exe (features/loading-tips-audit,
// section 2; the server half is ledger GUN-16):
//
// * Held, `FireArms::handleUpdate` (client 0x7eec00, block 0x7ef456) adds
//   `int(reloadtime)` every update and clamps at `magSize`. `_ftol`
//   truncates, so 1 a 30 Hz update for both packs (MedPack 1.5, wrench 1.1).
// * Put away, the item is not updated (KITDROP-9), and `HandFireArms::enable`
//   (client 0x8032ef) pays on the raise `int(30 x reloadtime x seconds
//   away)`, clamped: 45 a second for the MedPack, 33 for the wrench.
// * `BFSoldier::handleMessage` (client 0x7e3dba) heals or repairs only while
//   the pack holds more than `int(reloadtime)` (1 unit).
// * A heal goes on to the pack's `Fire` (client 0x7f04b8), which returns at 0
//   or below and otherwise takes `int(roundOfFire)`, 10, clamped at 0.
//
// What the trigger's fire message cadence is was not read, so the page keeps
// its heal at the pack's `roundOfFire` (hand-fire.js, bot-referee.js).
//
// No DOM and no three.js: `tests/pack_budget_harness.mjs` drives it.

/** One engine update, the 30 Hz the raise's catch-up assumes. */
export const PACK_UPDATE = 1 / 30;

/** The budget words of a magazine, or null when it is not a pack's. */
export function packWords(magazine) {
  if (!magazine || magazine.type !== 1 || !(magazine.size > 0)) return null;
  const reloadTime = Number(magazine.reloadTime) || 0;
  return {
    size: magazine.size,
    // Units back each update while held, and the floor a use must clear.
    regrow: Math.trunc(reloadTime),
    gate: Math.trunc(reloadTime),
    // Units owed a second while put away, paid in whole units on the raise.
    owedPerSecond: 30 * reloadTime,
  };
}

/** A fresh clock for one pack: the update phase and what a holster owes. */
export function packClock() {
  return { carry: 0, owed: 0 };
}

/**
 * `dt` seconds of one pack: `rounds` back, grown. `held` is whether it is the
 * item in hand; a pack that was put away is paid what it is owed on the first
 * held step, the raise.
 */
export function packStep(words, clock, rounds, dt, held) {
  if (!words || !Number.isFinite(rounds)) return rounds;
  if (!held) {
    clock.owed += words.owedPerSecond * Math.max(0, dt);
    clock.carry = 0;
    return rounds;
  }
  if (clock.owed > 0) {
    rounds = Math.min(words.size, rounds + Math.trunc(clock.owed));
    clock.owed = 0;
  }
  clock.carry += Math.max(0, dt);
  while (clock.carry >= PACK_UPDATE - 1e-9) {
    clock.carry -= PACK_UPDATE;
    rounds = Math.min(words.size, rounds + words.regrow);
  }
  return rounds;
}

/** Whether the soldier heals or repairs with the pack this round. */
export function packCanUse(words, rounds) {
  return !words || rounds > words.gate;
}

/** The pack's `Fire`: what is left after a round of `roundOfFire`. */
export function packSpend(rounds, roundOfFire) {
  if (!(rounds > 0)) return rounds;
  return Math.max(0, rounds - Math.trunc(Number(roundOfFire) || 0));
}
