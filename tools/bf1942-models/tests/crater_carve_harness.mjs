// viewer-4x/crater-carve.js: a crater's depth is capped however many blasts
// land on one spot, and nothing digs under a kept footprint.
import assert from 'node:assert/strict';
import { isFirearm, weaponKind } from '../viewer-4x/tracers.js';
import { carve, keepMask, MAX_DEPTH, CRATER_TIERS, paintScar, clearScar } from '../viewer-4x/crater-carve.js';

const dim = 64, s = 2, n = dim + 1;
const flat = () => new Float32Array(n * n).fill(10);
const heights = flat(), orig = flat(), delta = new Float32Array(n * n);
// A 6 x 6 m building at x 80..86, z -80..-86.
const allow = keepMask(dim, s, [[80, 86, 80, 86]], () => false);
const f = { heights, orig, allow, delta, dim, spacing: s };
const at = (x, z) => heights[Math.round(-z / s) * n + Math.round(x / s)];

const { radius, depth } = CRATER_TIERS.heavyBomb;
assert.ok(carve(f, 40, -40, radius, depth), 'first blast digs');
const once = at(40, -40);
assert.ok(once < 10 - depth * 0.9, `bowl ${once}`);
for (let i = 0; i < 20; i++) assert.equal(carve(f, 40, -40, radius, depth), null, 'a repeat changes nothing');
assert.equal(at(40, -40), once, 'repeat blasts on one spot dig no deeper');
let lowest = Infinity, highest = -Infinity;
for (let i = 0; i < 40; i++) carve(f, 36 + (i % 9), -36 - (i % 7), radius, depth);
for (const h of heights) { lowest = Math.min(lowest, h); highest = Math.max(highest, h); }
assert.ok(lowest >= 10 - MAX_DEPTH - 1e-6, `never below the cap: ${lowest}`);
assert.ok(highest <= 10 + depth * 0.25, `lip bounded: ${highest}`);
for (let k = 0; k < n * n; k++) assert.ok(Math.abs(heights[k] - 10 - delta[k]) < 1e-4, 'delta follows');

// Right beside the building: its footprint (plus the keep margin) is untouched.
carve(f, 90, -83, radius, depth);
for (let x = 80; x <= 86; x += 2) for (let z = 80; z <= 86; z += 2) assert.equal(at(x, -z), 10, `kept at ${x},${z}`);
// ...and the ground round it shallows toward it: no wall steeper than 35 degrees
// within 20 m of it, however many bombs land beside it.
for (const [x, z] of [[92, -83], [83, -92], [74, -78], [95, -95]]) carve(f, x, -(-z), radius, depth);
let steepest = 0;
for (let j = 30; j <= 53; j++) for (let i = 30; i <= 53; i++) {
  const k = j * n + i;
  steepest = Math.max(steepest, Math.abs(heights[k + 1] - heights[k]) / s, Math.abs(heights[k + n] - heights[k]) / s);
}
// 0.88 (41 degrees) with the old 3 m fade, 0.67 with 12 m: the bowl's own wall.
assert.ok(steepest <= 0.7, `walls by the building: slope ${steepest.toFixed(2)}`);
// The grain comes back where a crater's dirt is taken away, and stays out under its neighbour.
const both = new Uint8Array(64 * 64), one = new Uint8Array(64 * 64);
const A = { x: 20, z: -20, r: 8 }, B = { x: 27, z: -20, r: 8 };
paintScar(both, 64, 1, A); paintScar(both, 64, 1, B); paintScar(one, 64, 1, B);
assert.notDeepEqual(both, one);
clearScar(both, 64, 1, A, [B]);
assert.deepEqual(both, one, 'only the neighbour is left');

// The wrench is no gun: it threw an SMG's muzzle sparks.
for (const n of ['RepairPack', 'MedPack', 'KnifeAllies']) { assert.equal(isFirearm(n), false, n); assert.equal(weaponKind(n), null, n); }
for (const n of ['Thompson', 'K98', 'Bar1918', 'Shotgun']) assert.equal(isFirearm(n), true, n);
console.log('crater carve: ok');
