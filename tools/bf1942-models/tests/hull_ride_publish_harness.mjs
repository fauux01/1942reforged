// A man on a moving deck stands on her collision where her node is now
// (viewer-4x/world-soldier-tick.js `carryOnHull`): the world asks for the deck
// to be republished whenever she has moved since, however many men ride her.
import * as THREE from '../viewer-4x/vendor/three.module.js';
import { finishHullRides } from '../viewer-4x/world-soldier-tick.js';

const scene = new THREE.Scene();
const ship = new THREE.Object3D();
ship.position.set(3400, 20, -2800);
scene.add(ship);
scene.updateMatrixWorld(true);
const calls = [];
const man = (z, owner) => ({ soldier: { yaw: 0, body: { position: new THREE.Vector3(3400, 30, z), grounded: true, groundOwner: owner },
  _hullRide: { node: ship, owner, lx: 0, ly: 10, lz: z + 2800, yaw: 0 } } });
const world = { ticks: 7, players: new Map([['a', man(-2810, 4)], ['b', man(-2790, 4)]]),
  collider: { statics: { ownerNodes: { 4: ship } } }, deckMoved: owner => calls.push([world.ticks, owner]) };
ship.position.z -= 0.3; ship.updateMatrixWorld(true);
finishHullRides(world);
const sameTick = calls.length;
// Her captain moves her between the two men's steps: the second must not stand on the first's publish.
const publishedAt = [];
world.deckMoved = owner => { calls.push([world.ticks, owner]); publishedAt.push(ship.position.z); };
world.ticks++;
calls.length = 0;
const order = [...world.players.values()];
ship.position.z -= 0.3; ship.updateMatrixWorld(true);
world.players = new Map([['a', order[0]]]);
finishHullRides(world);
ship.position.z -= 0.3; ship.updateMatrixWorld(true);
world.players = new Map([['b', order[1]]]);
finishHullRides(world);
const between = { publishes: calls.length, last: publishedAt.at(-1), ship: ship.position.z };
world.players = new Map([['a', order[0]], ['b', order[1]]]);
calls.length = 0;
world.ticks++;
ship.position.z -= 0.3; ship.updateMatrixWorld(true);
finishHullRides(world);
const a = world.players.get('a').soldier;
console.log(JSON.stringify({ sameTick, between, calls, carried: a.body.position.z, owner: a._hullRide?.owner }));
