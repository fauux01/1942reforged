// Flags lowered and raised on their poles as control points are taken: the
// page's own addition, not retail's.
//
// Retail BF1942 moves no flag. When a point changes hands the cloth swaps in
// one step (`setTeamGeometry`, flag-cloth-teams.js), and the only progress a
// player sees is the white flag that rises beneath the minimap while he is in
// a point's radius (HUD-15). The owner asked (2026-11-20) for what later
// Battlefields show: the holder's flag coming down the pole as the point is
// taken from him, and the taker's going up.
//
// Retail's own capture law already has the two stages (control-point-law.js,
// ledger AI-100): enemies in the radius run a held point's lose timer down;
// when it is spent the point goes neutral (`lostControl`), and the get timer
// then fills for the side standing in it until the point is theirs
// (`gotControl`). With nobody there the timers recover. So the flag rides the
// law, through the same numbers the capture rings show
// (capture-rings.js `ringFor`: the law itself in play, the estimate over the
// server's positions in a LAN room, the recording's timers or the estimate in
// a replay):
//
// - held, nothing happening: the holder's cloth at the top;
// - being run down: the holder's cloth at the lose timer's share of the pole,
//   coming down as the enemy stays and going back up if they leave or die;
// - neutral: a bare pole, as retail draws a neutral point;
// - being taken: the taker's cloth at the get timer's share, going up while
//   they hold the radius and back down to the bare pole if they leave or die.
//
// "Down" is `LOW_SHARE` of the hoist's height, not the ground. One cloth is
// never swapped for another part-way up: the one shown goes all the way down
// first, then the other rises. The flag moves at most `SPEED` of the pole a
// second, so a jump in the numbers (a LAN room's correction, a replay's seek)
// is a slide, not a jump.
//
// Only what is drawn moves: the point's team, the maps, the HUD and anything
// sent anywhere stay the law's. A level baked before the per-team cloths
// (one cloth a point, repainted in the atlas) only lowers and raises the
// holder's cloth. `?flaghoist=0` turns it off.

import { showTeamCloth, teamClothsOf } from './flag-cloth-teams.js';
import { gameNow } from './game-clock.js';

export const FLAG_HOIST = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('flaghoist') !== '0',
  /** The lowest the hoist comes, as a share of its height on the pole (the
   *  cloth hangs about 1.7 m below it: at 8.2 m, its foot is about a metre
   *  off the ground). */
  lowShare: 0.35,
  /** The lowest the hoist comes, metres, on a short pole. */
  lowMin: 2.6,
  /** The most the flag moves a second, as a share of its travel. */
  speed: 0.4,
};

/**
 * `page`: `flags()` (the level's control points), `rings()` (capture-rings.js),
 * `root()` (the level root), `nodesOf(flag)` (capture.js `captureSceneNodes`),
 * `cull()` / `flattenCull()` (the page's distance-cull set), `thaw(node)`.
 */
export function createFlagHoist(page) {
  // controlPointName -> { anchor, top, share, shown, root }
  const points = new Map();
  let root = null;

  function stateOf(flag, now) {
    const name = flag.controlPointName;
    let st = points.get(name);
    // A point with no anchor yet (a pole baked bare, its cloth raised on a
    // later take) is looked for again every two seconds, not every frame.
    if (st && st.root === root && (st.anchor || now < st.retryAt)) return st;
    const nodes = page.nodesOf(flag);
    const anchor = nodes?.anchor ?? null;
    const team = flag.team ?? 0;
    st = { anchor, top: anchor ? anchor.position.y : 0, share: team ? 1 : 0, shown: team, lastTeam: team,
           root, thawed: false, retryAt: now + 2 };
    points.set(name, st);
    return st;
  }

  /** The team whose cloth the law shows on `flag` now, and how far up. */
  function wantOf(flag) {
    const r = page.rings()?.ringFor?.(flag.controlPointName) ?? null;
    if (r && (r.kind === 'getting' || r.kind === 'losing')) return { team: r.team, share: clamp01(r.fraction) };
    const team = flag.team ?? 0;
    return { team, share: team ? 1 : 0 };
  }

  function place(st) {
    const low = Math.min(st.top, Math.max(FLAG_HOIST.lowMin, st.top * FLAG_HOIST.lowShare));
    st.anchor.position.y = low + (st.top - low) * st.share;
    if (!st.thawed) {
      // A pole the level load froze must take the move.
      for (let n = st.anchor; n && n !== root; n = n.parent) page.thaw?.(n);
      st.thawed = true;
    }
    st.anchor.updateMatrixWorld(true);
  }

  /** Make `team`'s cloth the one drawn (a bare pole for none). */
  function show(flag, team) {
    const swapped = showTeamCloth(root, flag.controlPointName, team, page.cull());
    if (swapped?.changed) page.flattenCull?.();
  }

  function reset() {
    for (const st of points.values()) {
      if (st.anchor && st.root === root) { st.share = 1; place(st); }
    }
    points.clear();
  }

  return {
    /** Once a frame, after the capture rings' own tick. */
    tick(dt) {
      const r = page.root?.() ?? null;
      if (r !== root) { points.clear(); root = r; }
      if (!root) return;
      if (!FLAG_HOIST.on) { if (points.size) reset(); return; }
      const step = Math.max(0, dt) * FLAG_HOIST.speed;
      const now = gameNow() / 1000;
      for (const flag of page.flags?.() ?? []) {
        if (flag?.controlPointName == null) continue;
        const st = stateOf(flag, now);
        if (!st.anchor) continue;
        const teamCloths = teamClothsOf(root, flag.controlPointName);
        const want = wantOf(flag);
        // A level with one cloth a point can only move the one it has, which
        // is the holder's.
        if (!teamCloths) { want.team = flag.team ?? 0; if (!want.team) want.share = 0; }
        // The point changed hands: capture.js has hoisted the new owner's
        // cloth at once; the one this shows is put back, and goes down first.
        if (teamCloths && (flag.team ?? 0) !== st.lastTeam) show(flag, st.shown);
        st.lastTeam = flag.team ?? 0;
        let target = want.share;
        if (teamCloths && want.team !== st.shown) {
          // Another side's cloth: the one shown comes all the way down first.
          target = 0;
          if (st.share <= 1e-3) {
            st.shown = want.team;
            show(flag, st.shown);
            target = want.share;
          }
        }
        if (st.share === target) continue;
        st.share = st.share < target ? Math.min(target, st.share + step) : Math.max(target, st.share - step);
        place(st);
      }
    },
    reset,
    /** Debug: each point's drawn state. */
    states: () => [...points.entries()].map(([name, st]) => ({ name, shown: st.shown, share: +st.share.toFixed(3), y: st.anchor ? +st.anchor.position.y.toFixed(2) : null })),
  };
}

function clamp01(v) {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}
