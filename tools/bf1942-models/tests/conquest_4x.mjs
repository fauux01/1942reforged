// Run with node tests/conquest_4x.mjs from bf1942-models.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { installModuleHooks } from '../sim/env.mjs';

const viewer = new URL('../viewer-4x/', import.meta.url);
installModuleHooks(fileURLToPath(viewer).slice(0, -1));
const { spawnFlags, botSpawnSide } = await import('../viewer-4x/spawn-flags.js');
const { controlPointStep } = await import('../viewer-4x/control-point-law.js');
const { spawnPlayer } = await import('../viewer-4x/world-players.js');
const { createBotReferee } = await import('../viewer-4x/bot-referee.js');
const { createRoundState } = await import('../viewer-4x/round-state.js');
const { ticketBlinks } = await import('../viewer-4x/ticket-feed.js');
const iwo = JSON.parse(readFileSync(new URL('maps/iwo_jima/scene.json', viewer))).modes.Conquest;

// The previous spawn is the bot's last flag. Losing it must block both
// automatic and explicit requests until the bot's side takes it back.
const flag = spawnFlags(iwo)[0];
const bot = { playerId: 'a', team: 1, _respawnIn: 0 };
const player = { team: 1, bot: true, flag, spawnIndex: 0, soldier: { spawn() {} } };
let attempts = 0;
const world = {
  players: new Map([['a', player]]), player: () => player, flags: [flag],
  armorOf: () => ({ destroyed: true }),
  spawnPlayer() { attempts++; return null; },
};
const referee = createBotReferee({ world: () => world, spawnWaves: false });
const spawn = target => spawnPlayer(world, 'a', { flag: target, ai: true, advance: true });
assert.ok(spawn(flag));
for (let i = 0; i < 20 && flag.team; i++) controlPointStep(flag, [2], 1);
assert.equal(flag.team, 0);
controlPointStep(flag, [2], 1);
assert.equal(flag._cp.getting, 2);
assert.equal(spawn(flag), null);
assert.equal(spawn(null), null);
assert.equal(referee.respawnTick(bot, 1), true);
assert.equal(attempts, 0);
for (let i = 0; i < 20 && !flag.team; i++) controlPointStep(flag, [2], 1);
assert.equal(flag.team, 2);
assert.equal(spawn(flag), null);
flag.team = 1;
assert.ok(spawn(flag));
referee.respawnTick(bot, 1);
assert.equal(attempts, 1);
assert.equal(botSpawnSide({ team: 0, spawnSide: 1 }), 1);
assert.equal(botSpawnSide({ team: 0, spawnSide: 1, _cp: { getting: 2 } }), 0);

// Three weighted points plus the beach are worth 75. The last 25 start
// the bleed and the HUD indication together. Recapture stops both.
const round = createRoundState({ mode: 'Conquest', tickets: iwo.tickets, rates: iwo.tickets.lossPerMin });
const points = iwo.controlPoints.map(point => ({ ...point, team: 2 }));
for (const team of [1, 0, 2, 1]) {
  points[0].team = team;
  const loss = round.tick(6, points);
  assert.equal(round.held[2], team === 2 ? 100 : 75);
  assert.equal(loss[1] > 0, team === 2);
  assert.equal(ticketBlinks(round.gamePlayMode, points)[1], team === 2);
}
