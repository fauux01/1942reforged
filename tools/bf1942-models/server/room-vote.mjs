// Local mod (features/multiplayer-options-credits-design): the map vote at a
// round's end, the owner's Figma frame "Multiplayer / End of round / Map
// vote" (2026-11-18, "Map vote").
//
// When a round ends (`authority.mjs` `roundEnd`) the room offers four maps:
// the one being played first, then three others from the server's level
// table, and every player picks one (MSG_ACTION `{type: 'vote', option}`,
// changeable until the restart). When the restart is due the most votes win;
// a tie, or no votes at all, keeps the map being played. Keeping it is the
// restart the room always did. Another map is not built in place (a room is
// one level's world): the room says `nextMap` and closes, and every page
// reloads into the same code on that level, where the first to arrive makes
// the room again (`room-registry.mjs` create-on-join).
//
// Not retail: BF1942's own vote (`c_PIShowMapVote`, Insert, YES / NO on 7 / 8)
// is a yes-or-no on one proposed map, during the round.

/** How many maps a vote offers, the current one included. */
export const VOTE_OPTIONS = 4;

/** The levels a vote may offer: the table's, not the harness's `test`. */
export const votable = names => names.filter(n => n && n !== 'test');

/** `[current, ...three others]`, the others a fair pick of `names`. */
export function pickVoteOptions(current, names, count = VOTE_OPTIONS, random = Math.random) {
  const others = votable(names).filter(n => n !== current);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  return [current, ...others.slice(0, Math.max(0, count - 1))];
}

/** The votes per option: `votes` maps a slot to the option it picked. */
export function tally(votes, optionCount) {
  const counts = new Array(optionCount).fill(0);
  for (const option of votes.values()) if (option >= 0 && option < optionCount) counts[option] += 1;
  return counts;
}

/** The winning option: the most votes, a tie to the earliest (the map being
 *  played is first), no votes at all to 0. */
export function voteWinner(counts) {
  let best = 0;
  for (let i = 1; i < counts.length; i++) if (counts[i] > counts[best]) best = i;
  return best;
}

/**
 * One room's vote. `levels()` names the server's levels, `current()` the
 * room's, `send(row)` broadcasts a row (`{type, ...}`).
 */
export function createMapVote({ levels, current, send }) {
  let vote = null;   // { options, votes: Map(slot -> option) }
  return {
    get open() { return vote !== null; },
    get options() { return vote?.options ?? null; },
    /** The round ended: offer the maps (nothing to offer with one level). */
    start(restartIn) {
      const options = pickVoteOptions(current(), levels());
      if (options.length < 2) { vote = null; return; }
      vote = { options, votes: new Map() };
      send({ type: 'mapVote', options: options.map(level => ({ level })), restartIn, counts: tally(vote.votes, options.length) });
    },
    /** A player's pick, or his change of mind. */
    cast(slot, option) {
      if (!vote || !Number.isInteger(option) || option < 0 || option >= vote.options.length) return;
      if (vote.votes.get(slot) === option) return;
      vote.votes.set(slot, option);
      send({ type: 'voteTally', counts: tally(vote.votes, vote.options.length) });
    },
    /** A player left: his vote goes with him. */
    drop(slot) {
      if (!vote || !vote.votes.delete(slot)) return;
      send({ type: 'voteTally', counts: tally(vote.votes, vote.options.length) });
    },
    /** The restart is due: null keeps the map, else `{ level }` to go to. */
    decide() {
      if (!vote) return null;
      const { options, votes } = vote;
      vote = null;
      const winner = voteWinner(tally(votes, options.length));
      return winner === 0 ? null : { level: options[winner] };
    },
  };
}
