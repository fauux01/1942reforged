// Pins the air war's local mod (viewer-4x/air-tasking.js, features/bot-air-war):
// the level bomb run lets go where a bomb lands on the target and goes round
// after the pass; the radio passes a side's fresh sightings to a pilot with
// nothing in sight, fighters' and bombers' orders; the crew wait holds a
// pilot only on the ground, only while someone walks to his plane, only for
// `crewWaitMax` s. Run by `tests/test_air_tasking.py`. One JSON object on stdout.

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const mod = await import(pathToFileURL(path.join(here, '..', 'viewer-4x', 'air-tasking.js')).href);
const { levelBombStep, LEVEL_BOMB, radioPilot, noteBoarders, waitsForCrew, AIR_TASKING } = mod;

const out = {};

// A run at 70 m, 60 m/s, straight at a target 300 m off, updated at 30 Hz.
{
  const st = { phase: 'run', fired: false };
  let p = [-300, 70, 0];
  const v = [60, 0, 0];
  const fired = [];
  let broke = null;
  for (let i = 0; i < 400; i++) {
    const r = levelBombStep(st, { position: p, velocity: v, forward: [1, 0, 0], target: [0, 0, 0], now: i / 30 });
    if (r.fire) fired.push(p[0]);
    if (r.phase === 'break' && broke === null) broke = p[0];
    p = [p[0] + v[0] / 30, p[1], p[2]];
  }
  const throwAhead = 60 * Math.sqrt(2 * 70 / 14.73);
  out.run = { fired: fired.length, first: fired[0], last: fired.at(-1), expected: -throwAhead, broke };
}
// The same run updated only every 0.3 s (18 m a step): it still lets go,
// within a step of the right place.
{
  const st = { phase: 'run', fired: false };
  let p = [-300, 70, 0];
  const v = [60, 0, 0];
  const fired = [];
  for (let i = 0; i < 40; i++) {
    const r = levelBombStep(st, { position: p, velocity: v, forward: [1, 0, 0], target: [0, 0, 0], now: i * 0.3 });
    if (r.fire) fired.push(p[0]);
    p = [p[0] + v[0] * 0.3, p[1], p[2]];
  }
  out.coarse = { fired: fired.length, first: fired[0], expected: -60 * Math.sqrt(2 * 70 / 14.73), step: 18 };
}
// A target driving away at 8 m/s along the track: let go later, where it will be.
{
  const st = { phase: 'run', fired: false };
  let p = [-300, 70, 0];
  const v = [60, 0, 0];
  let first = null, tx = 0;
  for (let i = 0; i < 400 && first === null; i++) {
    const r = levelBombStep(st, { position: p, velocity: v, forward: [1, 0, 0], target: [tx, 0, 0], targetVel: [8, 0, 0], now: i / 30 });
    if (r.fire) first = { plane: p[0], target: tx };
    p = [p[0] + v[0] / 30, p[1], p[2]];
    tx += 8 / 30;
  }
  const fall = Math.sqrt(2 * 70 / 14.73);
  out.moving = { landsAt: first && first.plane + 60 * fall, targetThen: first && first.target + 8 * fall };
}
// Off to the side by 60 m: never lined up, never fires, goes round.
{
  const st = { phase: 'run', fired: false };
  let p = [-300, 70, 60];
  const v = [60, 0, 0];
  let fired = 0, broke = false;
  for (let i = 0; i < 400; i++) {
    const r = levelBombStep(st, { position: p, velocity: v, forward: [1, 0, 0], target: [0, 0, 0] });
    if (r.fire) fired++;
    if (r.phase === 'break') broke = true;
    p = [p[0] + v[0] / 30, p[1], p[2]];
  }
  out.offset = { fired, broke };
}

// The radio.
function pilot({ weapons, memory = new Map(), team = 1 }) {
  return {
    vehicle: { kind: 'air', drives: true }, weapons, team, position: [0, 100, 0],
    _player: () => ({ team }),
    _unitInfo: id => (id === 'plane' ? { air: true } : id === 'tank' ? { vehicle: true, seats: [1] } : {}),
    senses: { memory, knowledge: { sightings: new Map([
      ['man', {at:9,pos:[100,0,0]}], ['tank', {at:9,pos:[300,0,0]}],
      ['plane', {at:9,pos:[500,100,0]}], ['old', {at:0,pos:[50,0,0]}], ['far', {at:9,pos:[5000,0,0]}],
    ]) } },
    world: {
      players: new Map([
        ['man', { team: 2, soldier: { x: 100, y: 0, z: 0 } }],
        ['tank', { team: 2, soldier: { x: 300, y: 0, z: 0 } }],
        ['plane', { team: 2, soldier: { x: 500, y: 100, z: 0 } }],
        ['old', { team: 2, soldier: { x: 50, y: 0, z: 0 } }],
        ['far', { team: 2, soldier: { x: 5000, y: 0, z: 0 } }],
      ]),
      armorOf: () => ({ destroyed: false }),
    },
  };
}
const fighter = pilot({ weapons: [{ name: 'BF109MachineGun' }] });
out.fighter = radioPilot(fighter, 10);
const bomber = pilot({ weapons: [{ name: 'B17MachineGun' }, { name: 'B17Bombs' }] });
out.bomber = radioPilot(bomber, 10);
out.bomberAgain = radioPilot(bomber, 11);                 // within `every`: nothing
const seeing = pilot({ weapons: [{ name: 'BF109MachineGun' }], memory: new Map([['x', { seen: true }]]) });
out.seeing = radioPilot(seeing, 10);
out.radioedRecord = (() => { const m = fighter.senses.memory.values().next().value; return { seen: m.seen, lost: m.lost, radioed: m.radioed }; })();

// The crew wait.
{
  const hull = { kind: 'air', drives: true, vehicleId: 'h1', drive: { state: { velocity: { x: 0, y: 0, z: 0 } } } };
  const pilotBot = { vehicle: hull, _airborne: false, _lastChangeAt: 0 };
  const walker = { vehicle: null, _changeResult: { best: { cand: { kind: 'air', drives: false, vehicleId: 'h1' } } } };
  noteBoarders([pilotBot, walker]);
  out.wait = {
    walking: waitsForCrew(pilotBot, 5),
    late: waitsForCrew(pilotBot, AIR_TASKING.crewWaitMax + 1),
    airborne: waitsForCrew({ ...pilotBot, _airborne: true }, 5),
  };
  noteBoarders([pilotBot]);
  out.wait.nobody = waitsForCrew(pilotBot, 5);
}
out.tolerance = LEVEL_BOMB.tolerance;
console.log(JSON.stringify(out));
