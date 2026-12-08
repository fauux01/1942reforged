// tests/test_join_code.py's harness: JOIN BY CODE's rules (ui/join-code.js
// `findRoom`, `codeState`). Prints one JSON object.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const at = (...p) => pathToFileURL(path.join(...p)).href;
const { viewerDir, installModuleHooks } = await import(at(HERE, '..', 'sim', 'env.mjs'));
const viewer = viewerDir('viewer-4x');
installModuleHooks(viewer);
const { findRoom, codeState } = await import(at(viewer, 'ui', 'join-code.js'));
const rooms = [
  { code: 'BERLIN42', level: 'berlin', mode: 'Conquest', players: 3, max: 16 },
  { code: 'lan', level: 'el_alamein', mode: 'Conquest', players: 1, max: 16 },
  { code: 'Locked1', players: 2, max: 16, locked: true },
  { code: 'FULL1', players: 16, max: 16 },
  { code: 'Ab1', players: 1, max: 16 }, { code: 'AB1', players: 1, max: 16 },
];
const s = (code, list = rooms) => codeState(code, list).state;
console.log(JSON.stringify({
  empty: s('  '), short: s('AB'), bad: s('BER LIN'), offline: s('BERLIN42', null),
  missing: s('NOPE1'), locked: s('LOCKED1'), full: s('FULL1'), found: s('BERLIN42'),
  anyCase: findRoom(rooms, 'LAN')?.code ?? null, exactFirst: findRoom(rooms, 'AB1')?.code ?? null,
  trimmed: findRoom(rooms, '  berlin42 ')?.code ?? null,
}));
process.exit(0);
