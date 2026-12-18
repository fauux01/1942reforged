// The bots' respawn waves on each way the page reaches the referee
// (features/loading-tips-audit section 16; the 2026-11-27 fix). A bot is
// killed on a synthetic match and the referee is driven through `tick` (the
// headless runner), `bodyBefore` alone (the page's AI worker: the brain runs
// elsewhere) and `passBegin` (the page's split pass). He must stand up on
// the first 15 s boundary at least 5 s after his death on every path. Until
// the fix the wave clock moved only in `tick`, and on the page he never did.
//
// Run by `tests/test_bot_respawn_waves.py`; prints one JSON object.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadViewerModules, viewerDir, seedMathRandom } from '../sim/env.mjs';
import { syntheticLevel } from '../sim/level.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const viewer = viewerDir(path.join(HERE, '..', 'viewer-4x'));
const M = await loadViewerModules(viewer);
seedMathRandom(5);
const log = console.log;
console.log = () => {};
console.warn = () => {};

const DT = 1 / 30;

function run(path) {
  const level = syntheticLevel(M, { vehicles: false });
  // The respawn clock is under test, not the fight: the old, identical bots (features/bot-imperfections),
  // so no quicker enemy kills ours before the scripted death.
  level.extras.humanlike = false;
  const world = new M.World({ collider: level.collider, extras: level.extras });
  const referee = M.createBotReferee({
    world: () => world, units: null, groundAt: () => 0,
    armorFor: () => new M.Armor(30), roundDamage: () => 30,
  });
  referee.spawn({ count: 4, botSkill: 0.75, teams: [1, 2], kitFor: (t, i) => level.kits.kitFor(t, i) });
  const step = () => {
    if (path === 'tick') referee.tick(DT);
    else if (path === 'bodyBefore') referee.bodyBefore(DT);
    else { referee.passBegin(DT); referee.passEnd(); }
    world.step?.(DT);
  };
  // Past the first spawns' stagger.
  for (let i = 0; i < 10 * 30; i++) step();
  const bot = referee.bots[0];
  const alive = () => !world.armorOf(bot.playerId)?.destroyed;
  const before = alive();
  world.armorOf(bot.playerId).damage(1e6);
  const diedAt = referee.clock;
  let back = null;
  for (let i = 0; i < 40 * 30; i++) {
    step();
    if (alive()) { back = referee.clock; break; }
  }
  return { before, diedAt: +diedAt.toFixed(3), back: back == null ? null : +back.toFixed(3),
           waited: back == null ? null : +(back - diedAt).toFixed(3) };
}

const out = {};
for (const p of ['tick', 'bodyBefore', 'passBegin']) out[p] = run(p);
log(JSON.stringify(out));
