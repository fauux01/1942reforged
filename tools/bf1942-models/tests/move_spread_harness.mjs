// Pins the moving crosshair spread (viewer-4x/move-spread.js): standing and
// walking add nothing, a sprint opens the cone, the air opens it more, and it
// eases back shut. Asserts here; run by tests/test_move_spread.py.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const { MOVE_SPREAD, moveSpreadTarget, easeMoveSpread } =
  await import(pathToFileURL(path.join(here, '..', 'viewer-4x', 'move-spread.js')).href);

const ground = { grounded: true, stance: 'stand' };
const still = { forward: 0, strafe: 0, walk: true };
const walk = { forward: 1, strafe: 0, walk: true };
const run = { forward: 1, strafe: 0, walk: false };
assert.equal(moveSpreadTarget(still, ground, true), 0);
assert.equal(moveSpreadTarget(walk, ground, true), 0);
assert.equal(moveSpreadTarget(run, ground, true), MOVE_SPREAD.sprint);
assert.equal(moveSpreadTarget({ ...run, forward: 0 }, ground, true), 0, 'Shift held, standing still');
assert.equal(moveSpreadTarget(run, ground, false), 0, '?sprint=0: W runs, no sprint');
assert.equal(moveSpreadTarget(run, { ...ground, stance: 'crouch' }, true), 0);
assert.equal(moveSpreadTarget(still, { grounded: false, stance: 'stand' }, true), MOVE_SPREAD.air);
assert.equal(moveSpreadTarget(still, { grounded: false, swim: { swimming: true } }, true), 0);
assert.equal(moveSpreadTarget(still, null, true), 0);
assert.ok(MOVE_SPREAD.air > MOVE_SPREAD.sprint);

let s = 0;
for (let i = 0; i < 60; i++) s = easeMoveSpread(s, MOVE_SPREAD.sprint, 1 / 60);
assert.equal(s, MOVE_SPREAD.sprint, 'opens fully within a second');
const half = easeMoveSpread(s, 0, 1 / 60);
assert.ok(half < s && half > 0, 'closes gradually');
for (let i = 0; i < 180; i++) s = easeMoveSpread(s, 0, 1 / 60);
assert.equal(s, 0, 'shut within three seconds');
console.log('ok');
