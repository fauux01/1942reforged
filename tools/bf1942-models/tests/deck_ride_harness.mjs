// A body on a deck goes with it (viewer-4x/deck-ride.js): a ship far from the
// world's origin turning a little each frame carries the body with her, and a
// real jump (a hull put back on its pad) ends the ride.
import * as THREE from '../viewer-4x/vendor/three.module.js';
import { deckRide, stepDeckRide } from '../viewer-4x/deck-ride.js';

const scene = new THREE.Scene();
const ship = new THREE.Object3D();
ship.position.set(3400, 20, -2800);
scene.add(ship);
const body = new THREE.Object3D();
body.position.set(3400, 35, -2820);
scene.add(body);
scene.updateMatrixWorld(true);
const local = body.position.clone().applyMatrix4(ship.matrixWorld.clone().invert());
const ride = deckRide(ship);

// 20 s at 60 fps: 6 m/s ahead, turning 0.1 deg a frame.
let rode = true;
for (let i = 0; i < 1200 && rode; i++) {
  ship.rotation.y += 0.1 * Math.PI / 180;
  ship.translateZ(0.1);
  rode = stepDeckRide(ride, body, null, 1 / 60);
}
ship.updateMatrixWorld(true);
const want = local.clone().applyMatrix4(ship.matrixWorld);
const turning = { rode, error: body.position.distanceTo(want) };

ship.position.x += 300;
const jumped = stepDeckRide(ride, body, null, 1 / 60);
console.log(JSON.stringify({ turning, jumped }));
