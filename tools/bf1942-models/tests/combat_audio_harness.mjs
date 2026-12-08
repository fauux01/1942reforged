// Pins the combat audio's laws (viewer-4x/combat-audio.js, features/combat-audio):
// the direct sound falls, the reflections' and the rumble's share rise while
// their absolute level never does, the hand-over is equal power and complete,
// and the distance tables move one way. Run by `tests/test_combat_audio.py`.
// One JSON object on stdout.

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const m = await import(pathToFileURL(path.join(here, '..', 'viewer-4x', 'combat-audio.js')).href);
const { COMBAT_AUDIO: C, GUN_BANDS, BLAST_BANDS, TRANSIENT, EXPLOSION, directGain, reflectedShare,
        combatWeightAt, patchWeightAt, tableAt } = m;

const ds = [];
for (let d = 5; d <= 4000; d *= 1.15) ds.push(d);
const out = {};

const nonIncreasing = xs => xs.every((x, i) => i === 0 || x <= xs[i - 1] * (1 + 1e-9));
const nonDecreasing = xs => xs.every((x, i) => i === 0 || x >= xs[i - 1] * (1 - 1e-9));

for (const kind of ['gun', 'blast']) {
  const law = C.spreading[kind];
  const direct = ds.map(d => directGain(d, law));
  const share = ds.map(d => reflectedShare(d, law));
  const wet = ds.map((d, i) => direct[i] * share[i]);
  out[kind] = {
    directFalls: nonIncreasing(direct),
    shareRises: nonDecreasing(share),
    wetNeverRises: nonIncreasing(wet.filter((_, i) => ds[i] >= 25)),
    atNear: +directGain(law.near, law).toFixed(6),
    halfAtTwiceNear: +directGain(law.near * 2, law).toFixed(6),
  };
}
{
  const law = C.spreading.blast, R = EXPLOSION.rumble;
  const rumble = ds.map(d => directGain(d, law) * Math.min(R.max, R.share * Math.pow(Math.max(1, d) / 50, Math.min(R.grow, law.far * 0.9))));
  out.rumbleNeverRises = nonIncreasing(rumble.filter((_, i) => ds[i] >= 50));
}
{
  let worst = 0, edges = true;
  for (const [kind, pair] of Object.entries(C.handover)) {
    for (const d of ds) {
      const c = combatWeightAt(d, pair), p = patchWeightAt(d, pair);
      worst = Math.max(worst, Math.abs(c * c + p * p - 1));
    }
    if (patchWeightAt(pair[0] - 1, pair) !== 1 || patchWeightAt(pair[1] + 1, pair) > 1e-9) edges = false;
  }
  out.handover = { equalPowerWorst: worst, completeAtEdges: edges };
}
{
  const f = d => { const t = tableAt(GUN_BANDS, d); return t.i + t.f; };
  const pos = ds.map(f);
  out.tableAt = { moves: nonDecreasing(pos), inRange: pos.every(p => p >= 0 && p <= GUN_BANDS.length - 1) };
}
const col = (t, k) => t.map(r => r[k]);
out.bands = {
  gunHighFalls: col(GUN_BANDS, 'high').every((x, i, a) => i === 0 || x <= a[i - 1]),
  gunLowFalls: col(GUN_BANDS, 'low').every((x, i, a) => i === 0 || x <= a[i - 1]),
  gunHpRises: col(GUN_BANDS, 'hp').every((x, i, a) => i === 0 || x >= a[i - 1]),
  gunLpFalls: col(GUN_BANDS, 'lp').slice(1).every((x, i, a) => i === 0 || x <= a[i - 1]),
  blastLowKept: col(BLAST_BANDS, 'low').every(x => x >= 0),
  blastHighFalls: col(BLAST_BANDS, 'high').every((x, i, a) => i === 0 || x <= a[i - 1]),
  attackGrows: nonDecreasing(col(TRANSIENT, 'attack')),
  floorFalls: nonIncreasing(col(TRANSIENT, 'floor')),
};
console.log(JSON.stringify(out));
