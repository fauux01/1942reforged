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

const { flagKey } = await import('../viewer-4x/doctrine-fireteam.js');
const { execTrigger } = await import('../viewer-4x/bot-plans.js');
assert.notEqual(flagKey({name:'Bunker',position:[1,2,3]}), flagKey({name:'Bunker',position:[9,2,3]}));

const runner = fixture('WPHold', 10, [0,0,50]);
Object.assign(runner.waypoints, { assault:true, src:'capture', push:true });
runner._execInfantryMoveTo = () => { runner._dbgSteer = [15,0]; return false; };
runner._chooseFiringTarget = contact;
runner.step(12);
assert.equal(runner._brain.lastMode, 'rush');
assert.equal(runner.moveStrafe, -1, 'a side-on route still makes progress');
runner.position[2] = 49;
runner.step(13);
assert.equal(runner._brain.lastMode, 'hold');

const observer = fixture('WPHold', 4, [0,0,0]);
observer._aimReference = () => ({ yaw:0, pitch:0 });
observer.world.setInput = () => {};
observer.step(1);
assert.ok(observer.lookY !== 0, 'scans include elevation');
observer.lookX = 4;
observer._writeInput(1/30);
const initial = observer.lookX;
assert.ok(initial > 0 && initial < 2);
observer.lookX = 4;
observer._writeInput(1/30);
assert.ok(observer.lookX > initial, 'turn builds speed');
observer.lookX = -4;
observer._writeInput(1/30);
assert.ok(Math.abs(observer.lookX) < initial, 'no hard reversal');

const fire = fixture('WPHold', 4, [0,0,0]);
fire.weapons = [{ name:'automatic', burst:1 }];
fire._aimOrigin = () => [0,1,0];
fire._aimReference = () => ({ yaw:0, pitch:0 });
fire._lineClear = () => true;
const act = {targetId:'enemy',targetPos:[0,0,70]};
fire.senses.memory.set('enemy', {seen:true, pos:act.targetPos, lastSeen:1});
function pull(t) {
  fire.isFiring = false;
  execTrigger(fire, act, t);
  return fire.isFiring;
}
assert.ok(pull(1));
assert.ok(!pull(1.4) && !pull(1.5), 'a sustained distant contact gets a pause');
assert.ok(pull(2.4));
console.log('Flag identity, capture movement, scan, damping and burst checks passed.');
// Exercise the page's selection, draw, readiness and release gates.
const { createSupplyBags } = await import('../viewer-4x/supply-bags-page.js');
globalThis.document = { body: {appendChild(){}}, createElement: () => ({
  style:{}, append(){}, getAttribute(){return '';}, setAttribute(){},
}) };
for (const name of ['MedPack','RepairPack']) {
  const giver = {playerId:'giver', team:1, position:[0,0,0], weapons:[{name}], yaw:0};
  const mag = { size:5, maxSpare:0, spare:0 };
  const pal = {playerId:'pal', team:1, position:[0,0,3], weapons:[], _mags:new Map([['primary',mag]])};
  const hp = { hitPoints:100, maxHitPoints:100 };
  const page = { bots:()=>[giver,pal], playerTeamOf:()=>1, loader:{load(){}},
    world:{ supplyField:{add(){}}, armorOf:id=>id==='pal'?hp:{hitPoints:100,maxHitPoints:100},
      players:new Map([['pal',{team:1,soldier:{x:0,y:0,z:3}}]]) } };
  const supply = createSupplyBags(page);
  supply.tick(0.1);
  assert.ok(!giver._bagRequest, 'empty reserve capacity does not mean low ammo');
  mag.maxSpare = 4;
  hp.hitPoints = 30;
  supply.tick(0.6);
  assert.equal(giver._bagRequest.name, name);
  supply.tick(0.75);
  assert.equal(supply.stats.botThrows, 0, 'wait for held model');
  giver._readyBag = name;
  supply.tick(0.04);
  assert.equal(supply.stats.botThrows, 1);
  supply.tick(0.4);
  assert.equal(giver._bagRequest, null);
  assert.equal(supply.stats.botThrows, 1);
}
console.log('Medic and ammo handoff checks passed.');

// A spawn room, with a low sill on the near wall and a door to the east.
const { buildFloorGraph } = await import('../viewer-4x/nav-floors.js');
const room = (x,z) => Math.abs(x)<2 && Math.abs(z)<2;
const floors = buildFloorGraph({
  cast(x,y,z,dx,dy,dz,d) {
    if (dy < 0 && y>0 && y<=d) return {t:y,ny:1};
    if (dy > 0 && room(x,z) && y+d>=3) return {t:3-y};
    return null;
  },
  sweepSphere(x,y,z,dx,dy,dz) {
    if (room(x,z) === room(x+dx,z+dz) || (x===1.5 && dx===1 && z===0.5)) return null;
    return y<0.8 ? {t:0.5} : null;
  },
}, () => true, [{position:[0,0,0]}], {margin:4});
assert.deepEqual(floors.exitPath([-1.5,0,-1.5]).at(-1), [2.5,0,0.5]);
assert.equal(floors.exitPath([2.5,0,0.5]), null);

const { scoreTargets, weaponAiOf } = await import('../viewer-4x/bot-fire.js');
const a = {id:'a',seen:true,pos:[0,0,30],lastHitAt:1.9};
const b = {id:'b',seen:true,pos:[0,0,16]};
const choose = attackers => scoreTargets({ spotted:[a,b], position:[0,0,0], weapons:[weaponAiOf({maxRange:150})],
  now:2, usableRange:true, currentTarget:'a', attackers, velocityOf:id=>id==='a'?[5,0,0]:null }).targetId;
assert.equal(choose(),'a','stay with the recently hit runner');
assert.equal(choose(new Map([['b',{time:1.9,aimed:true}]])),'b','respond to a nearby attacker');
b.pos[2]=4;
assert.equal(choose(),'b','respond to immediate danger');
b.seen=false;
assert.equal(choose(),'a','ignore a hidden challenger');

const { WorldCollider } = await import('../viewer-4x/world-collider.js');
const { lineClear } = await import('../viewer-4x/bot-sense.js');
const ridge = new WorldCollider({heightfield:{spacing:2,normal(){},material:()=>0,height:x=>x>=150 && x<154 ? 3 : 0}});
assert.equal(lineClear(ridge,[0,0.3,0],[180,1,0]),false,'ridge after the first 64 cells');
assert.equal(lineClear(ridge,[0,4,0],[180,4,0]),true);
assert.equal(lineClear(ridge,[0,-0.1,0],[10,1,0]),false);
const { clearInfantryShot, execMouseTurretAimAt } = await import('../viewer-4x/bot-plans.js');
const moving = fixture('WPHold',4,[0,0,0]);
moving.weapons = [{burst:1,rounds:30}];
moving.firingTarget = 'runner';
moving.world.players = new Map([['runner',{team:2,soldier:{x:0,y:0,z:30}}]]);
moving.team=1;
const sample = {seen:true,pos:[0,0,30],lastSeen:0};
moving.senses.memory.set('runner',sample);
const follow = {targetId:'runner',targetPos:sample.pos};
moving._aimOrigin = () => [0,1,0];
let heading;
moving._aimLook = yaw => { heading = yaw; };
for (let i=0; i<=15; i++) {
  moving._now = sample.lastSeen = i/15;
  sample.pos[0] = 4*i/15;
  execMouseTurretAimAt(moving,follow);
}
const ahead = Math.tan(heading)*30-4;
assert.ok(ahead>0 && ahead<0.8,'bounded compensation for input lag');
moving._aimReference = () => ({yaw:Math.atan2(4,30)-0.03,pitch:0});
moving._lineClear = () => true;
moving.isFiring=false;
execTrigger(moving,follow,1);
assert.ok(moving.isFiring,'a moving contact can draw an early burst');
sample.seen=false;
moving.isFiring=false;
execTrigger(moving,follow,1.05);
assert.ok(!moving.isFiring,'no blind continuation');
moving.world.collider = {cast:()=>({t:2,owner:42})};
assert.ok(!clearInfantryShot(moving),'a wall interrupts a held trigger');
moving.world.collider = null;
moving._lineClear = () => false;
assert.ok(!clearInfantryShot(moving),'the current direction is blocked');
moving._lineClear = () => true;
assert.ok(clearInfantryShot(moving));
console.log('Door, focus, pursuit and sight checks passed.');
