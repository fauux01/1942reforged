// Pins the belt weights (viewer-4x/belt-flex.js `beltWeights`): a bottom-run
// vertex between two road wheels follows both by how far along it lies; one
// over the axles by `topShare` of a radius follows neither; past the end
// wheels the pull fades out over `endFade`. Run by tests/test_belt_flex.py.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const { beltWeights } = await import(pathToFileURL(path.join(here, '..', 'viewer-4x', 'belt-flex.js')).href);
const wheels = [{ z: -1, y: 0.1, r: 0.3 }, { z: 0, y: 0.1, r: 0.3 }, { z: 1, y: 0.1, r: 0.3 }];
const verts = [
  [0, 0, -0.5],    // bottom, halfway between wheels 0 and 1
  [0, 0, 0.25],    // bottom, a quarter of the way from 1 to 2
  [0, 1.0, 0],     // the top run: none
  [0, 0.19, 0],    // halfway up the fade (axle 0.1, top 0.28)
  [0, 0, 1.3],     // past the last wheel, half the fade
  [0, 0, 2.0],     // far past it: none
];
const w = beltWeights(new Float32Array(verts.flat()), wheels, { topShare: 0.6, endFade: 0.6 });
const out = verts.map((_, v) => ({ a: w.idxA[v], b: w.idxB[v], wa: +w.wA[v].toFixed(3), wb: +w.wB[v].toFixed(3) }));
console.log(JSON.stringify(out));
