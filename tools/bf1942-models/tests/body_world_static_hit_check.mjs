// `viewer-4x/body-world.js` `onStatic`: a hull that hits a static pays for it.
// A land hull by its speed into the face (a scrape along a wall is free), an
// aircraft by its whole speed (a wing clipping a corner meets it side-on).
// Run: node tests/body_world_static_hit_check.mjs
import assert from 'node:assert/strict';
import { BodyWorld } from '../viewer-4x/body-world.js';

const hits = [];
const world = new BodyWorld({ tables: { materials: {}, modifiers: {} }, terrain: null,
  onDamage: (owner, r) => hits.push([owner, r.damage]) });
world.entries.set(1, { driven: { vehicle: {} } });                       // a jeep
world.entries.set(2, { driven: { vehicle: { hullFriction() {} } } });    // a plane
const n = [1, 0, 0];
const hit = (owner, v, mat = 104) => {
  hits.length = 0; world.ticks += 100;
  world.handlers.onStatic({ owner }, v, n, [0, 0, 0], 50, mat);
  return hits[0]?.[1] ?? 0;
};
assert.equal(hit(1, [-20, 0, 0]), 0.05 * 400);      // jeep head-on at 20 m/s
assert.equal(hit(1, [-2, 0, 30]), 0);               // jeep scraping along
assert.ok(Math.abs(hit(2, [-2, 0, 30]) - 0.05 * 904) < 1e-9);      // plane wing clip: whole speed
assert.equal(hit(1, [-20, 0, 0], 37), 0);           // the no-damage material
assert.equal(hit(1, [-5, 0, 0]), 0);                // below the floor
console.log('ok');
