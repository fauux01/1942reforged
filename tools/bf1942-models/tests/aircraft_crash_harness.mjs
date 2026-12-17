// Run with node tests/aircraft_crash_harness.mjs from bf1942-models.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { installModuleHooks } from '../sim/env.mjs';
installModuleHooks(fileURLToPath(new URL('../viewer-4x', import.meta.url)));
const THREE = await import('three');
const { createVehicleWrecks } = await import('../viewer-4x/vehicle-wrecks.js');
const { DamageableVehicle } = await import('../viewer-4x/vehicle-damage.js');
globalThis.fetch = async () => ({ ok: true, json: async () => [] });

for (const water of [false, true]) for (const airborne of [false, true]) {
  const node = new THREE.Group();
  node.name = 'Spitfire';
  node.position.y = airborne ? 90 : 1;
  node.userData.armor = { hitpoints: 100, maxHitpoints: 100 };
  const drive = { spec: { groundClearance: 1.2 },
    state: { position: node.position, velocity: new THREE.Vector3(0, -30, 0) } };
  const vehicleDamage = new Map(), bursts = [], hits = [], fires = new Set();
  const wrecks = createVehicleWrecks({
    vehicleDamage, MODELS_BASE: 'models', extras: { level: 'Test' },
    vehicles: { instanceOf: () => null, lastFlightOf: () => ({ drive, kind: 'air' }) },
    world: {
      fireStates: new Map(), falling: new Set(), players: new Map(), armorOf: () => null,
      addDamageable(owner, node, extras) {
        const v = new DamageableVehicle(extras, { owner });
        vehicleDamage.set(owner, v);
        return v;
      },
    },
    effects: { play: () => ({ stop() {} }) },
    collider: water ? { waterLevel: 0, heightfield: { height: () => -20 } } : null,
    groundHeight: () => water ? -20 : 0,
    isCollision: () => false, bindDynamicShading() {},
    retireVehicleBody() {}, freezeVehicle() {},
    hullBurst(at, how) { bursts.push(how.air ? 'air' : how.water ? 'sea' : 'land'); },
    hullDeathBlast(v, at, by) { hits.push([at.x, by]); },
    wreckFire(node, at, how) {
      fires.add(how.air);
      return { kill() { fires.delete(how.air); } };
    },
  });
  const vehicle = wrecks.registerDamageable(8, node);
  vehicle.damage(1000);
  vehicle.update(1 / 30);
  vehicle.lastHitPlayer = 17;
  await wrecks.wreckVehicle(vehicle);
  if (airborne) {
    assert.deepEqual(hits, []);
    assert.ok(fires.has(true));
  }
  wrecks.stepWrecks(1 / 30);
  node.position.set(32, 1, 0);
  for (let i = 0; i < 4; i++) wrecks.stepWrecks(1 / 30);
  assert.deepEqual(bursts, [...(airborne ? ['air'] : []), water ? 'sea' : 'land']);
  assert.deepEqual(hits, [[airborne ? 32 : 0, 17]]);
  assert.deepEqual([...fires], water ? [] : [false]);
}
console.log('Aircraft impact, attribution and fire cleanup passed');
