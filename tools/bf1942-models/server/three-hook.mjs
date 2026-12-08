// `node --import ./server/three-hook.mjs server/server.mjs ...`: the bare
// `three` the viewer's modules import, answered with the viewer's own vendored
// copy, so the room server runs straight off the tree with no node_modules
// (the tests build a `node_modules/three` overlay instead). lan_game.py uses
// it (features/lan-multiplayer).
//
// `SIM_TREE=viewer-4x` (2026-11-17): the room's game code from that tree.
// The server's modules import the sim from `../viewer/` (the soldier, the
// world, the hulls' physics, the collider); `--viewer` only chose the DATA a
// room loads. So the room simulated the old tree's game while the pages
// predicted the 4x tree's, and every place the two differ came back as a
// correction: the owner's LAN game jumping around inside buildings, an
// invisible wall where a tank had stood, hulls sunk into the road. With
// `SIM_TREE` set, every import that resolves into `viewer/` is answered with
// the same file of that tree, where it has one, and `three` with its copy.
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TREE = process.env.SIM_TREE || 'viewer';
const BASE = new URL('../', import.meta.url).href;            // tools/bf1942-models/
const OLD = `${BASE}viewer/`;
const NEW = `${BASE}${TREE.replace(/^\/+|\/+$/g, '')}/`;
const THREE = new URL(`${NEW}vendor/three.module.js`).href;

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'three') return { url: THREE, format: 'module', shortCircuit: true };
    const out = next(specifier, context);
    if (NEW !== OLD && out?.url?.startsWith(OLD)) {
      const moved = NEW + out.url.slice(OLD.length);
      if (existsSync(fileURLToPath(moved))) return { ...out, url: moved, shortCircuit: true };
    }
    return out;
  },
});
