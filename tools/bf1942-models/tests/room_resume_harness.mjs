// tests/test_room_resume.py's harness: a dropped player's held slot
// (server/room.mjs `hold`, `heldBy`, `resume`; room-registry.mjs `detach`
// and the join's `resume` word) on a real room with scripted players on
// Berlin. Prints one JSON object.

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const at = (...p) => pathToFileURL(path.join(...p)).href;
const { viewerDir, installModuleHooks } = await import(at(HERE, '..', 'sim', 'env.mjs'));
const viewer = viewerDir('viewer-4x');
installModuleHooks(viewer);
const { RoomServerCore, frame } = await import(at(HERE, '..', 'server', 'rooms.mjs'));
const { loadRealLevel } = await import(at(HERE, '..', 'server', 'level.mjs'));
const { RESUME_MS, HEARTBEAT_TIMEOUT_MS } = await import(at(HERE, '..', 'server', 'room-rules.mjs'));
const netcode = await import(at(viewer, 'netcode.js'));
const levels = new Map([['berlin', loadRealLevel({ viewerDir: viewer, name: 'berlin' })]]);
let clock = 0;
const core = new RoomServerCore({ levels, defaultLevel: 'berlin', now: () => clock });
const rooms = () => core.rooms;
const peer = () => ({ sent: [], closed: null, send(b) { this.sent.push(Buffer.from(b)); }, close(code, reason) { this.closed = { code, reason }; } });
const json = (p, type) => p.sent.filter(b => b[0] === type).map(b => JSON.parse(Buffer.from(b.subarray(1)).toString('utf8')));
const rows = p => json(p, netcode.MSG_EVENT);
const hello = p => json(p, netcode.MSG_HELLO).at(-1) ?? null;
const send = (p, type, row) => core.onMessage(p, frame(type, Buffer.from(JSON.stringify(row))));
const join = (p, name, extra = {}) => { core.attach(p); send(p, netcode.MSG_JOIN, { room: 'BACK1', name, level: 'berlin', ...extra }); };
const out = {};

const a = peer(), b = peer();
join(a, 'Ann'); join(b, 'Bob');
const room = rooms().get('BACK1');
const run = (seconds, keep = []) => {
  for (let i = 0; i < seconds * 30; i++) {
    clock += 1000 / 30;
    for (const p of keep) { const c = core.connections.get(p); if (c) c.lastSeen = clock; }
    room.frame();
  }
};
run(0.1, [a, b]);
const bHello = hello(b);
out.hello = { token: typeof bHello?.resume === 'string' && bHello.resume.length >= 16, resumeMs: bHello?.resumeMs, notInOthers: !JSON.stringify(hello(a)?.slots ?? []).includes(bHello.resume) };

// A socket that goes without a leave: the slot is held, everyone hears.
const bSlot = bHello.slot, bTeam = bHello.team;
core.detach(b);
out.held = { inRoom: room.players.has(bSlot), away: room.players.get(bSlot)?.awayUntil != null,
             row: rows(a).some(r => r.type === 'away' && r.slot === bSlot), count: room.listRow().players };
run(5, [a]);

// Back with the word: the same slot and side, a fresh hello, the others told.
const b2 = peer();
join(b2, 'Bob', { resume: bHello.resume });
const h2 = hello(b2);
out.back = { slot: h2?.slot === bSlot, team: h2?.team === bTeam, snapshot: b2.sent.some(x => x[0] === netcode.MSG_JOIN_SNAPSHOT),
             row: rows(a).some(r => r.type === 'back' && r.slot === bSlot), players: room.players.size,
             sameToken: h2?.resume === bHello.resume };
// Its input counts from 1 again and is taken.
core.onMessage(b2, Buffer.from([netcode.MSG_INPUT, ...netcode.encodeInputFrame(1, { forward: true }, { x: 0, y: 0 })]));
out.back.inputTaken = room.world.player(bSlot)?.lastSeen === 1;

// The same word twice is no good once it is used: an ordinary join.
const b3 = peer();
join(b3, 'Bob', { resume: bHello.resume });
out.reuse = { newSlot: hello(b3)?.slot !== bSlot };
core.detach(b3); // (held, then let go below)

// Too late: after RESUME_MS the slot goes, and the word is an ordinary join.
core.detach(b2);
run((RESUME_MS + 2000) / 1000, [a]);
out.expired = { gone: !room.players.has(bSlot), leaveRow: rows(a).some(r => r.type === 'leave' && r.slot === bSlot) };
const b4 = peer();
join(b4, 'Bob', { resume: bHello.resume });
out.expired.freshJoin = !!hello(b4) && hello(b4).resume !== bHello.resume;

// A leave is a leave: nothing held.
const c = peer(); join(c, 'Cid');
const cSlot = hello(c).slot;
core.onMessage(c, Buffer.from([netcode.MSG_LEAVE]));
core.detach(c);
out.leave = { gone: !room.players.has(cSlot) };

// Silence: held (and the socket closed) rather than dropped for good.
const d = peer(); join(d, 'Dee');
const dSlot = hello(d).slot;
run((HEARTBEAT_TIMEOUT_MS + 2000) / 1000, [a, b4]);
out.silent = { held: room.players.get(dSlot)?.awayUntil != null, closed: d.closed?.reason ?? null };

console.log(JSON.stringify(out));
process.exit(0);
