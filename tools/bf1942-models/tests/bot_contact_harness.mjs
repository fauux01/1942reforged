// Run with node tests/bot_contact_harness.mjs [viewer directory].
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { installModuleHooks } from '../sim/env.mjs';
const viewer = path.resolve(process.argv[2] ?? fileURLToPath(new URL('../viewer-4x', import.meta.url)));
installModuleHooks(viewer);
const load = f => import(pathToFileURL(path.join(viewer, f)).href);
const { BotSenses, SideKnowledge } = await load('bot-sense.js');
const { updateObjectiveReadout } = await load('bot-decision.js');
const { execMouseTurretAimAt } = await load('bot-plans.js');
const { radioPilot } = await load('air-tasking.js');
const { DOCTRINES } = await load('strategic.js');
const { findLocalPath } = await load('nav-search.js');

const senses = new BotSenses({viewDistance:80});
senses.knowledge = new SideKnowledge();
const enemy = {team:2, soldier:{x:0, y:0, z:20}};
const world = {players:new Map([['enemy', enemy]])};
senses.memory.set('enemy', {id:'enemy',pos:[0,0,20],seen:true});
senses.updateMemory(1,world,{team:1},[0,1,0],0,null,true);
enemy.soldier.x=15;enemy.soldier.z=-90;
senses.updateMemory(2,world,{team:1},[0,1,0],0,null,true);
const last = senses.memory.get('enemy');
assert.equal(last.seen,false);
assert.deepEqual(last.pos,[0,0,20]);
let yaw;
execMouseTurretAimAt({senses,world,waypoints:{tactical:true},firingTarget:'enemy',
  _aimOrigin:()=>[0,1,0],_aimLook:y=>{yaw=y;}},{targetId:'enemy',targetPos:last.pos});
assert.equal(yaw,0);
const pilot={team:1,vehicle:{kind:'air',drives:true},position:[0,20,0],world,senses:{memory:new Map(),knowledge:senses.knowledge}};
assert.deepEqual(radioPilot(pilot,3),['man:enemy']);
assert.deepEqual(pilot.senses.memory.get('enemy').pos,[0,0,20]);
radioPilot(pilot,12);
assert.equal(pilot.senses.memory.size,0);

const commander=DOCTRINES.get('commander')({side:1,command:{}});
const team={index:0};
commander.teams=[team];
const main={length:100,points:[[0,0],[50,0],[100,0]]};
const other={length:120,points:[[0,0],[50,40],[100,0]]};
const view={time:10,enemy:{knowledge:new SideKnowledge()}};
const choose=()=>commander._pickLane([main,other],team,view);
assert.equal(choose(),main);
view.enemy.knowledge.spotted('contact',10,[50,0,0]);
assert.equal(choose(),other);
view.time=20;
assert.equal(choose(),main);

const walker={waypoints:{tactical:true,point:[100,0],radius:2},position:[0,0,0],currentBehaviour:'MoveTo',route:{},
  _distTo(goal){return Math.hypot(goal[0]-this.position[0],goal[2]-this.position[2]);}};
for(let i=0;i<20;i++){walker.position[2]+=1;updateObjectiveReadout(walker,1);}
assert.ok(!walker._needsRespawn);
for(let i=0;i<20;i++)updateObjectiveReadout(walker,1);
assert.ok(walker._needsRespawn);

const width=32, size=width*width;
const nav={width,height:width,cellSize:1,blocked:new Uint8Array(size),heights:new Float32Array(size),normalY:new Float32Array(size).fill(1)};
for(let z=0;z<width;z++)nav.blocked[z*width+20]=1;
assert.equal(findLocalPath(nav,5,-16,23,-16),null);
const leg=findLocalPath(nav,5,-16,23,-16,{arrivalRadius:6});
assert.ok(leg?.length>1);
assert.ok(leg.at(-1)[0]<20 && Math.hypot(leg.at(-1)[0]-23,leg.at(-1)[1]+16)<=6);
assert.equal(findLocalPath(nav,5,-16,20.5,-16.5,{arrivalRadius:0.4}),null);
console.log('Passed hidden-target memory and aim, pilot report position and expiry, route choice and expiry, moving detour versus stationary recovery, vehicle arrival radius');
