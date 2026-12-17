// Local mod (game-pause.js): `performance.now()` with the paused time taken
// out. The effects that time themselves off the wall clock rather than the
// frame's dt (the rain, the camera shakes, the smoke screens) read this, so a
// pause stops them too. Imports nothing, for the node harnesses.

let pausedAt = 0;
let pausedTotal = 0;

/** Milliseconds, as `performance.now()`, standing still while paused. */
export const gameNow = () => (pausedAt || performance.now()) - pausedTotal;

/** game-pause.js's switch. */
export function setClockPaused(on) {
  if (on && !pausedAt) pausedAt = performance.now();
  else if (!on && pausedAt) { pausedTotal += performance.now() - pausedAt; pausedAt = 0; }
}
