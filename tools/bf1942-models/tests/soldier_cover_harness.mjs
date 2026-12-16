// Run with node tests/soldier_cover_harness.mjs from bf1942-models.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { installModuleHooks } from '../sim/env.mjs';

installModuleHooks(fileURLToPath(new URL('../viewer-4x', import.meta.url)));
const { BotController } = await import('../viewer-4x/bot.js');
const { tickSoldier } = await import('../viewer-4x/soldier-brain.js');

function fixture(kind, radius, point) {
  const bot = new BotController({
    playerId: 'test', random: () => 0.7, world: { player: () => null, flags: [] },
  });
  bot.waypoints = { tactical: true, kind, radius, noMount: true, point };
  bot._nav = bot._nearestEnemyFlag = () => null;
  bot._execInfantryMoveTo = move => { bot.dest = move; return false; };
  bot._chooseFiringTarget = () => ({});
  bot._coverCandidates = () => [{ pos: [0, 0, 4], value: 2, radius: 1 }];
  bot._lineClear = () => false;
  bot.step = now => { bot._now = now; tickSoldier(bot, now, 0.1); };
  bot.step(0);
  return bot;
}

const contact = () => ({ targetId: 'enemy', targetPos: [0, 0, 30], visible: true });
const guard = fixture('WPHold', 6, [0, 0, 0]);
assert.ok(guard.dest.arrive < 1, 'small flag areas get a patrol');
guard._chooseFiringTarget = contact;
guard.step(26);
assert.equal(guard._brain.lastMode, 'hold', 'a seen target is not a search order');
assert.equal(guard.dest.waypoint[2], 2.2);
assert.ok(guard.dest.arrive < 1);

const follower = fixture('WPFollow', 5, [0, 0, 55]);
assert.equal(follower.dest.arrive, undefined, 'ordinary waypoints use route defaults');
follower._chooseFiringTarget = contact;
follower.isUnderFire = true;
follower.step(30);
assert.equal(follower._brain.phase, 'move');
assert.ok(follower.dest.arrive < 1);
assert.equal(follower._brain.cover[2], 2.2);

const exposed = fixture('WPFollow', 5, [0, 0, 55]);
exposed._chooseFiringTarget = contact;
exposed._lineClear = () => true;
exposed.isUnderFire = true;
exposed.step(30);
assert.equal(exposed._brain.cover, null, 'an unobstructed view is not cover');
console.log('Soldier movement and cover checks passed.');
