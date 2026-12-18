// A destroyer's captain takes station off the nearest flag his side does not
// hold, in open water and inside the combat area (viewer-4x/carrier-helm.js).
import { captainsWarship, captainsCarrier, carrierPatrol, WARSHIP_HELM } from '../viewer-4x/carrier-helm.js';

// No nav grid: every point is water. The combat area as `combatAreaRect` reads it.
const extras = { combatArea: { min: [0, 0, 0], max: [4000, 0, 4000] } };
const world = {
  extras,
  flags: [
    { position: [2000, 0, 2000], team: 2 },   // the enemy's island
    { position: [3000, 0, 600], team: 1 },    // his own
  ],
};
const bot = {
  team: 1, position: [400, 0, 400], world,
  vehicle: { vehicleId: 'f', kind: 'ship', drives: true, naval: true, carrier: false, landingCraft: false, template: 'Fletcher2' },
  _vehicleForward: () => [0, 1],
};
const legs = [];
for (let i = 0; i < 40; i++) {
  bot._carrierHelm = null;
  const leg = carrierPatrol(bot, 0, null, WARSHIP_HELM);
  legs.push(Math.hypot(leg.x - 2000, leg.z - 2000));
}
// A flag by the map's edge: the station stays 200 m inside the area.
world.flags[0].position = [3900, 0, 2000];
let outside = 0, edgeNearest = Infinity;
for (let i = 0; i < 40; i++) {
  bot._carrierHelm = null;
  const leg = carrierPatrol(bot, 0, null, WARSHIP_HELM);
  if (leg.x > 3800 || leg.x < 200 || leg.z > 3800 || leg.z < 200) outside++;
  edgeNearest = Math.min(edgeNearest, Math.hypot(leg.x - 3900, leg.z - 2000));
}
// Midway declares no rectangle: the terrain (`worldSize`, x 0..4096, z -4096..0) bounds her.
const midway = { ...bot, position: [3700, 0, -2900], world: { extras: { worldSize: 4096 }, flags: [{ position: [4050, 0, -2000], team: 0 }] } };
let offTerrain = 0;
for (let i = 0; i < 40; i++) {
  midway._carrierHelm = null;
  const leg = carrierPatrol(midway, 0, null, WARSHIP_HELM);
  if (leg.x > 4096 - 200 || leg.x < 200 || leg.z > -200 || leg.z < -4096 + 200) offTerrain++;
}
const boat = { ...bot, vehicle: { ...bot.vehicle, template: 'Lcvp', landingCraft: true } };
const carrier = { ...bot, vehicle: { ...bot.vehicle, carrier: true, template: 'Enterprise' } };
console.log(JSON.stringify({
  nearest: Math.min(...legs), farthest: Math.max(...legs), outside, edgeNearest, offTerrain,
  warship: captainsWarship(bot), boat: captainsWarship(boat),
  carrierIsWarship: captainsWarship(carrier), carrier: captainsCarrier(carrier),
}));
