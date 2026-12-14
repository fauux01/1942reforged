// Role selection against the installed retail pilot weapon tables.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aircraftRole, choosePilotTarget, levelBombStep, objectiveFlag } from '../viewer-4x/air-tasking.js';

const retail = JSON.parse(readFileSync(new URL('../viewer-4x/maps/_shared/vehicle-ai.json', import.meta.url))).vehicles;
const expansion = JSON.parse(readFileSync(new URL('../viewer-4x/maps/mods/xpack1/_shared/vehicle-ai.json', import.meta.url))).vehicles;
const road = { vehicle:true, type:'LightArmour' };
const tank = { vehicle:true, type:'HeavyArmour' };
const fighter = { air:true, template:'bf109' };
const bomber = { air:true, template:'Ju88A' };
const ship = { large:true, type:'NavalArmour' };
function pick(template, contacts, flags = []) {
  const data = retail[template] ?? expansion[template];
  const weapons = Object.entries(data.aiWeapons).map(([name, w]) => ({ name, ...w }));
  const pos = [30,0,0];
  const ids = Object.keys(contacts);
  const bot = { position:[0,50,0], team:1, weapons, _unitInfo:id => contacts[id],
    senses:{ memory:new Map(ids.map(id => [id,{ id, pos, seen:true }])) },
    world:{ flags, players:new Map(ids.map(id => [id,{team:2}])) } };
  const result = choosePilotTarget(bot, aircraftRole(template), 0);
  return [result.targetId, weapons[result.weaponIndex]?.weaponFire];
}
for (const name of ['B17','Ju88A','bf110','Mosquito','AichiVal','Stuka','SBD','AichiVal-T','SBD-T'])
  assert.deepEqual(pick(name,{fighter}),[null,undefined],name);
assert.deepEqual(pick('Spitfire',{infantry:{},fighter,bomber}),['bomber','PIFire']);
assert.deepEqual(pick('bf109',{tank,road}),['road','PIFire']);
assert.deepEqual(pick('Mosquito',{tank,road}),['tank','PIAltFire']);
assert.deepEqual(pick('bf110',{man:{}}),['man','PIFire']);
assert.deepEqual(pick('SBD',{tank,ship}),['ship','PIAltFire']);
assert.deepEqual(pick('SBD-T',{tank}),[null,undefined]);
const flags = [{team:1,position:[20,0,0]},{team:2,position:[50,0,0]}];
const [id, channel] = pick('Ju88A',{},flags);
assert.equal(objectiveFlag({flags},id),flags[1]);
assert.equal(channel,'PIAltFire');
const deck = {team:2,vehicle:true,position:[300,20,0],spawns:[{vehicle:'Hiryu'}]};
assert.deepEqual(pick('AichiVal-T',{fighter},[deck]),['air-objective/0','PIAltFire']);
deck.inactive = true;
assert.deepEqual(pick('AichiVal-T',{fighter},[deck]),[null,undefined]);

const leg = {position:[-190,16,0], velocity:[55,0,0], forward:[1,0,0], target:[0,10,0], water:0, overWater:true, role:'torpedo'};
const run = {};
function tick(now, extra) { return levelBombStep(run,{...leg,...extra,now}); }
assert.equal(tick(0).fire,false);
assert.equal(tick(0.5).fire,false);
assert.equal(tick(1,{overWater:false}).fire,false);
assert.equal(tick(1.5).fire,false);
assert.equal(tick(2).fire,false);
assert.equal(tick(2.5).fire,true);
assert.equal(tick(2.6).fire,false);
assert.equal(tick(3,{position:[-40,16,0]}).phase,'break');
const dive = {position:[-400,140,0],velocity:[55,0,0],forward:[1,0,0],target:[0,0,0],role:'dive'};
assert.ok(levelBombStep({},dive).goal[1] > levelBombStep({}, {...dive,position:[-120,80,0]}).goal[1]);
console.log('Aircraft role, fire channel, objective ownership, dive profile and continuous torpedo approach checks passed');

// Follow a plane that cannot close on the waypoint. Its exit point stays
// fixed as the nose turns, and reaching the exit neighbourhood starts a new run.
const stalled = {};
for (let t = 0; t <= 7; t++) levelBombStep(stalled,{...dive,now:t});
assert.equal(stalled.phase,'break');
const exit = [...stalled.exitPoint];
const escaping = levelBombStep(stalled,{...dive,now:8,forward:[0,0,1]});
assert.deepEqual(escaping.goal,exit);
levelBombStep(stalled,{...dive,now:10,position:[exit[0]-40,exit[1],exit[2]]});
assert.equal(stalled.phase,'run');

// A lined-up dive aims beyond the objective. A small lateral change on the
// next frame should not cause the pilot to turn back toward its centre.
const locked = {};
const pass = levelBombStep(locked,{...dive,position:[-220,100,0],now:0});
assert.ok(pass.goal[0] > dive.target[0]);
const continued = levelBombStep(locked,{...dive,position:[-180,88,15],now:1});
assert.deepEqual(continued.goal,pass.goal);
