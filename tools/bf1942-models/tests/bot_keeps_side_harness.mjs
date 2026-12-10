// `spawnPlayer` (viewer/world-players.js): a bot respawning on a flag the enemy
// has since taken stays on his side, and waits, instead of flipping teams.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { installModuleHooks, viewerDir, routeConsole } from '../sim/env.mjs';

const viewer = viewerDir(path.resolve(import.meta.dirname, '..', 'viewer-4x'));
installModuleHooks(viewer);
routeConsole(true);
const { spawnPlayer } = await import(pathToFileURL(path.join(viewer, 'world-players.js')).href);

const spawn = { position: [10, 0, 10], rotation: [0, 0, 0] };
const flag = (name, team) => ({ name, team, spawns: [spawn] });
const flags = [flag('suribachi', 1), flag('beach', 2)];
const world = { players: new Map(), flags, groundHeight: () => 0 };
const bot = { id: 'bot_0', team: 1, bot: true, spawnIndex: 0, soldier: null, flag: flags[0] };
world.players.set(bot.id, bot);

// His own flag, now the enemy's: refused, still team 1.
flags[0].team = 2;
assert.equal(spawnPlayer(world, bot.id, { flag: flags[0], advance: true }), null);
assert.equal(bot.team, 1);

// A flag of his side: spawns, team unchanged.
flags[0].team = 1;
assert.ok(spawnPlayer(world, bot.id, { flag: flags[0], advance: true }));
assert.equal(bot.team, 1);
console.log('bot keeps side: ok');
