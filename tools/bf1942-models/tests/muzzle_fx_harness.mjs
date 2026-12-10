// The procedural muzzle flash's dice and kick spring (viewer/muzzle-roll.js),
// driven under node. Prints one JSON object for tests/test_muzzle_fx.py.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installModuleHooks, viewerDir } from '../sim/env.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const viewer = viewerDir(path.join(HERE, '..', 'viewer-4x'));
installModuleHooks(viewer);
const roll = await import(pathToFileURL(path.join(viewer, 'muzzle-roll.js')).href);

let seed = 12345;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

const out = { kinds: {}, distinct: 0, spring: {}, overrides: {} };
for (const kind of Object.keys(roll.PRESETS)) {
  const p = roll.presetFor(kind, 'x');
  const o = {};
  let bad = 0, outside = 0;
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    roll.rollShot(p, rand, o);
    for (const v of Object.values(o)) if (typeof v === 'number' && !Number.isFinite(v)) bad++;
    const k = roll.FLASH_SCALE;
    if (o.blobSize[0] < p.fire[0] * k - 1e-9 || o.blobSize[0] > p.fire[1] * k + 1e-9) outside++;
    if (o.smokeN < Math.round(p.smokeN[0]) || o.smokeN > Math.round(p.smokeN[1])) outside++;
    if (o.life < p.life[0] - 1e-9 || o.life > p.life[1] + 1e-9) outside++;
    if (o.blobs < 1 || o.blobs > roll.BLOB_MAX) outside++;
    seen.add(`${o.blobs}|${o.blobCloud[0]}|${o.blobRot[0].toFixed(2)}|${o.smokeN}`);
  }
  out.kinds[kind] = { bad, outside, distinct: seen.size };
}
// The spring: a kick returns to rest and never blows up, at 30, 60 and 240 fps.
const k = roll.PRESETS.rifle.kick;
const shot = roll.rollShot(roll.PRESETS.rifle, rand, {});
for (const fps of [30, 60, 240]) {
  const s = roll.kickState();
  roll.kickImpulse(s, shot, k, 1);
  let peak = 0;
  for (let i = 0; i < fps * 2; i++) {
    roll.kickStep(s, 1 / fps, k);
    peak = Math.max(peak, Math.abs(s.x[2]));
  }
  out.spring[fps] = { peak, rest: Math.max(...Array.from(s.x).map(Math.abs)), shot: shot.kickBack };
}
// ADS passes on a share of the kick.
const a = roll.kickState(), b = roll.kickState();
roll.kickImpulse(a, shot, k, 1); roll.kickImpulse(b, shot, k, k.ads);
out.adsShare = Math.abs(b.v[2] / a.v[2]);
out.overrides = {
  bolt: roll.presetFor('rifle', 'K98').fire[0] > roll.PRESETS.rifle.fire[0],
  none: roll.presetFor(null, 'x'),
  smg: roll.presetFor('smg', 'Thompson').fire[1] <= roll.PRESETS.smg.fire[1] + 1e-9,
};
console.log(JSON.stringify(out));
