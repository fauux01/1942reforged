// Local mod (features/plane-wrecks-and-streaks): the white air streak behind
// each round an aircraft's gun fires, drawn with `smoke-ribbon.js`'s
// `ROUND_STREAK` set (thin, broken up by a noise mask, gone in under a
// second).
//
// A streak starts once the round is `START_M` out, so it does not open across
// the pilot's own windscreen, takes points from the round while it is younger
// than `FLIGHT_S` (a 0.4 s stretch of a ~800 m/s round is ~300 m of streak),
// then is left to fade. A round that hits something ends its streak there.

/** Metres from the muzzle before the streak begins. */
const START_M = 14;
/** Seconds of the round's flight the streak follows. */
const FLIGHT_S = 0.4;

/** The tracer record's field for a round that may draw a streak. */
export function streakSlot(air) { return air ? { trail: null, gen: 0, done: false } : null; }

/** After the round moved: start, extend or close its streak. `head` is the round. */
export function stepRoundStreak(guns, tracer, head) {
  const s = tracer.airStreak;
  const ribbons = guns.roundStreaks;
  if (!s || s.done || !ribbons) return;
  if (!s.trail) {
    if (tracer.travelled < START_M) return;
    s.trail = ribbons.start(head);
    if (!s.trail) { s.done = true; return; }
    s.gen = s.trail.gen;
    return;
  }
  if (s.trail.gen !== s.gen) { s.done = true; s.trail = null; return; }
  if (tracer.age > FLIGHT_S) { ribbons.end(s.trail, head); s.done = true; s.trail = null; return; }
  ribbons.push(s.trail, head);
}

/** The round is gone (a hit, its clock, a clear): its streak stays to fade. */
export function endRoundStreak(guns, tracer, head = null) {
  const s = tracer.airStreak;
  if (!s || s.done) return;
  if (s.trail && s.trail.gen === s.gen) guns.roundStreaks?.end(s.trail, head);
  s.done = true;
  s.trail = null;
}
