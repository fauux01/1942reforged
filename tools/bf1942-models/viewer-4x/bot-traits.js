// Local mod (features/bot-imperfections): each bot's own temperament and
// hands, so the side is not 32 copies of one player. INVENTION throughout:
// retail gives every bot one `StandardWeights` personality (bot-decision.js)
// and the same reaction and aim.
//
// A bot rolls one archetype and a spread around it, keyed on his player id
// so it survives his respawns. Every multiplier averages about 1 over the
// side, so the side as a whole is not easier or harder than before, only
// less alike. `?humanlike=0` on the page, `HUMANLIKE=0` in the runner, gives
// every bot NEUTRAL (the behaviour before this file).

/** The archetypes and how often each is rolled. Fields:
 *  react   the pause before a new target is fired on (x `TACTICAL.react*`)
 *  aim     the first swipe's error and the drift after it (x)
 *  lag     how slowly his aim follows a moving target (x)
 *  spot    how readily he sees a man who holds still far off (x)
 *  hunt    how long he chases where an enemy went (x `BRAIN.huntFor`)
 *  patience how long he holds a post and ducks under fire (x)
 *  reloadAt the magazine fraction under which he reloads in a lull */
export const ARCHETYPES = {
  regular:    { weight: 0.40, react: 1.00, aim: 1.00, lag: 1.00, spot: 1.00, hunt: 1.0, patience: 1.0, reloadAt: 0.30 },
  aggressive: { weight: 0.25, react: 0.85, aim: 1.15, lag: 0.90, spot: 0.90, hunt: 1.7, patience: 0.6, reloadAt: 0.10 },
  cautious:   { weight: 0.20, react: 1.15, aim: 0.85, lag: 1.05, spot: 1.15, hunt: 0.6, patience: 1.3, reloadAt: 0.50 },
  camper:     { weight: 0.15, react: 1.05, aim: 0.90, lag: 1.15, spot: 1.10, hunt: 0.3, patience: 1.6, reloadAt: 0.45 },
};

export const NEUTRAL = Object.freeze({ archetype: 'neutral', react: 1, aim: 1, lag: 1, spot: null, hunt: 1, patience: 1, reloadAt: 0 });

/** Is the human-like layer on for this bot's world? */
export function humanlike(bot) {
  return bot?.world?.extras?.humanlike !== false;
}

/** The bot's traits, rolled once per player id. */
export function traitsOf(bot) {
  if (!humanlike(bot)) return NEUTRAL;
  const id = bot?.playerId ?? bot?.id;
  if (bot._traits && bot._traitsId === id) return bot._traits;
  bot._traitsId = id;
  return (bot._traits = rollTraits(id));
}

/** The roll for `id` (any string or number): the same id, the same man.
 *  shortcut: keyed on the id alone, so a bot slot has one temperament every
 *  round; salt it with a match seed if rounds start to feel alike. */
export function rollTraits(id) {
  const r = mulberry(hash(String(id)));
  let pick = r(), name = 'regular';
  for (const [k, a] of Object.entries(ARCHETYPES)) { if ((pick -= a.weight) <= 0) { name = k; break; } }
  const a = ARCHETYPES[name];
  // His own hands around the archetype: about +-25 %, mean 1.
  const spread = () => 0.75 + 0.5 * r();
  return Object.freeze({
    archetype: name,
    react: a.react * spread(),
    aim: a.aim * spread(),
    lag: a.lag * spread(),
    spot: a.spot * spread(),
    hunt: a.hunt * spread(),
    patience: a.patience * spread(),
    reloadAt: a.reloadAt,
  });
}

function hash(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}

function mulberry(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Counters for the runner's summary and the tests: each imperfection seen working. */
export const HUMAN_STATS = { stillMissed: 0, earlyReloads: 0, heldLastRounds: 0, huntProjected: 0, lookStops: 0, cornerStops: 0, peeks: 0, settles: 0 };
