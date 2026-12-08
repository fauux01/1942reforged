// Pins the road wheels' seat on their belt (viewer-4x/belt-flex.js
// `beltSeat`): how far the wheels rise from their rest to sit on the inside
// of the belt's bottom run. Run by tests/test_belt_seat.py.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const { beltSeat } = await import(pathToFileURL(path.join(here, '..', 'viewer-4x', 'belt-flex.js')).href);
// A bottom run 7.5 cm thick (-0.575 to -0.502) under each wheel, as yz pairs.
const run = zs => zs.flatMap(z => [-0.575, z, -0.502, z]);
const wheels = (y, r) => [-1, 0, 1].map(z => ({ y, z, r }));
console.log(JSON.stringify({
  // The Panzer IV's: wheels at -0.5, radius 0.268, their bottoms 19 cm under the run.
  panzer: beltSeat(run([-1, 0, 1]), wheels(-0.5, 0.268)),
  // A guide horn 12 cm over the run under each wheel is not the run's inside.
  horn: beltSeat([...run([-1, 0, 1]), -0.38, -1, -0.38, 0, -0.38, 1], wheels(-0.5, 0.268)),
  // Wheels already on the run: no seat.
  seated: beltSeat(run([-1, 0, 1]), wheels(-0.2, 0.3)),
  // A dummy whose mesh is far bigger than the road wheels' is left out.
  dummy: beltSeat(run([-1, 0, 1, 2]), [...wheels(-0.5, 0.268), { y: -0.5, z: 2, r: 0.9 }]),
  // No wheels, no belt: nothing.
  empty: beltSeat([], []),
}));
