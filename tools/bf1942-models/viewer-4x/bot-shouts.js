// Local mod: bots calling out with their own mouths (features/bot-fireteams).
//
// The game ships two kinds of voice line, and they measure apart: the radio
// lines are band-limited (`Infantry`, `Attack`, `RogerThat`: nothing above
// 8 kHz, -75 dB) and the shouts are not (`Grenade`, `Incoming`, `charge`,
// `FallBack`, `CoverMe`, `Medic`: full band). These are the shouts, in each
// side's own language, from the man who says them and heard across the street.
// Cooldowns and a memory of recent lines keep it from being the same few
// phrases for ever, which is what the owner could not stand about the radio.

export const SHOUTS = {
  /** Heard out to here (m); nobody further shouts at all. */
  reach: 170,
  /** A man's cooldown (s), and the least between any two shouts (s). */
  each: [12, 26], gap: 1.3,
  /** Lines not to repeat: this many most recent. */
  memory: 7,
  /** Per occasion: how likely, and the lines. */
  kinds: {
    grenade: { chance: 1, lines: ['Grenade', 'Grenade2', 'Grenade3', 'Grenade2ALT', 'FireInTheHole'] },
    incoming: { chance: 0.85, lines: ['Incoming', 'Incoming2', 'Incoming3', 'TakeCover'] },
    charge: { chance: 0.4, lines: ['charge', 'charge2', 'charge3', 'GoGoGo'] },
    fallBack: { chance: 0.6, lines: ['FallBack', 'GetOutOfHere'] },
    medic: { chance: 0.5, lines: ['Medic'] },
    cover: { chance: 0.25, lines: ['CoverMe', 'CheckYourSix'] },
    attack: { chance: 0.22, lines: ['IWillAttack', 'IWillAttackALT1', 'IWillAttackALT2', 'Fire'] },
    defend: { chance: 0.2, lines: ['HoldThisPosition', 'IStayOnDefense', 'IStayOnDefenseALT', 'StayTogether'] },
  },
};

/** What a soldier shouts as his mind changes (soldier-brain.js modes). */
export const MODE_SHOUT = {
  rush: 'charge', advance: 'charge', bound: 'cover', close: 'attack', hold: 'defend',
  backoff: 'fallBack', seekMedic: 'medic',
};

/**
 * `page`: `play(nation, line, position)`, `listener()` (an `{x, y, z}`, or
 * null), `nationOf(team)`.
 */
export function createBotShouts(page) {
  const recent = [];
  let quietUntil = 0;
  const stats = { said: 0, tooFar: 0, cooling: 0 };

  /** `bot` has cause to shout `kind`. Returns the line, or null. */
  function say(bot, kind) {
    const k = SHOUTS.kinds[kind];
    if (!k || !bot?.position || bot.vehicle || Math.random() > k.chance) return null;
    const now = performance.now() / 1000;
    if (now < quietUntil || now < (bot._shoutAt ?? 0)) { stats.cooling += 1; return null; }
    const ear = page.listener?.();
    if (!ear) return null;
    const [x, y, z] = bot.position;
    if (Math.hypot(x - ear.x, y - ear.y, z - ear.z) > SHOUTS.reach) { stats.tooFar += 1; return null; }
    const nation = page.nationOf?.(bot.team);
    if (!nation) return null;
    const fresh = k.lines.filter(l => !recent.includes(l));
    const from = fresh.length ? fresh : k.lines;
    const line = from[Math.floor(Math.random() * from.length)];
    recent.push(line);
    if (recent.length > SHOUTS.memory) recent.shift();
    quietUntil = now + SHOUTS.gap;
    bot._shoutAt = now + SHOUTS.each[0] + Math.random() * (SHOUTS.each[1] - SHOUTS.each[0]);
    stats.said += 1;
    page.play?.(nation, line, { x, y: y + 1.5, z });
    return line;
  }

  return { say, get stats() { return { ...stats }; } };
}
