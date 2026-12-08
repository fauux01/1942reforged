// tests/test_room_host.py's harness: the host menu's server side
// (server/room.mjs `#onHost`) on a real room (`RoomServerCore`, scripted
// players on Berlin): who is host, a lock, a removal, an end, a restart, the
// host handed on when he leaves, and the room closed. Prints one JSON object.

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const at = (...p) => pathToFileURL(path.join(...p)).href;
const { viewerDir, installModuleHooks } = await import(at(HERE, '..', 'sim', 'env.mjs'));
const viewer = viewerDir('viewer-4x');
installModuleHooks(viewer);
const { RoomServerCore, frame } = await import(at(HERE, '..', 'server', 'rooms.mjs'));
const { loadRealLevel } = await import(at(HERE, '..', 'server', 'level.mjs'));
const netcode = await import(at(viewer, 'netcode.js'));
const levels = new Map([['berlin', loadRealLevel({ viewerDir: viewer, name: 'berlin' })]]);
const core = new RoomServerCore({ levels, defaultLevel: 'berlin' });
const reg = core.registry ?? core;
const rooms = () => reg.rooms ?? core.rooms;
const peer = () => ({ sent: [], closed: null, send(b) { this.sent.push(Buffer.from(b)); }, close(code, reason) { this.closed = { code, reason }; } });
const json = (p, type) => p.sent.filter(b => b[0] === type).map(b => JSON.parse(Buffer.from(b.subarray(1)).toString('utf8')));
const rows = p => json(p, netcode.MSG_EVENT);
const hello = p => json(p, netcode.MSG_HELLO).at(-1) ?? null;
const closedCode = p => json(p, netcode.MSG_CLOSED).at(-1)?.code ?? null;
const send = (p, type, row) => core.onMessage(p, frame(type, Buffer.from(JSON.stringify(row))));
const join = (p, name, code = 'HOST1') => { core.attach(p); send(p, netcode.MSG_JOIN, { room: code, name, level: 'berlin' }); };
const host = (p, op, extra = {}) => send(p, netcode.MSG_ACTION, { type: 'host', op, ...extra });
const out = {};

const a = peer(), b = peer(), c = peer();
join(a, 'Ann'); join(b, 'Bob'); join(c, 'Cid');
const room = rooms().get('HOST1');
let t = 0;
const run = seconds => { for (let i = 0; i < seconds * 30; i++) { t += 1000 / 30; room.frame(t); } };
room.frame(t);
out.hello = { aHost: hello(a)?.host, aSlot: hello(a)?.slot, bHost: hello(b)?.host, locked: hello(b)?.locked };
out.list = room.listRow();

// Only the host's word counts.
host(b, 'lock', { on: true });
out.lockByGuest = room.locked;
host(b, 'kick', { slot: hello(c).slot });
out.kickByGuest = rooms().get('HOST1').players.size;

// The lock: a newcomer is refused with room_locked; unlocked, he gets in.
host(a, 'lock', { on: true });
out.locked = { room: room.locked, row: rows(b).some(r => r.type === 'roomLock' && r.locked === true) };
const d = peer(); join(d, 'Dee');
out.locked.refused = closedCode(d);
host(a, 'lock', { on: false });
const e = peer(); join(e, 'Eve');
out.locked.afterUnlock = hello(e)?.slot ?? null;

// A removal: the player is told `kicked` and his socket closes; the rest see
// him leave. The host cannot remove himself.
const cSlot = hello(c).slot;
host(a, 'kick', { slot: cSlot });
host(a, 'kick', { slot: hello(a).slot });
out.kick = { code: closedCode(c), closed: c.closed?.reason ?? null, leaveRow: rows(b).some(r => r.type === 'leave' && r.slot === cSlot),
             players: room.players.size, hostStays: room.players.has(hello(a).slot) };

// End the round now: the ticket leader wins, reason host.
run(0.2);
host(a, 'endRound');
run(0.2);
const end = rows(b).find(r => r.type === 'roundEnd');
out.endRound = { status: room.authority.round.status, row: !!end };

// Restart: the countdown is spent, the round restarts on the next ticks.
host(a, 'restart');
run(0.5);
out.restart = { row: rows(b).some(r => r.type === 'restart'), status: room.authority.round.status };
// A restart mid-round: ends it and restarts it.
const before = rows(b).filter(r => r.type === 'restart').length;
host(a, 'restart');
run(0.5);
out.restart.midRound = rows(b).filter(r => r.type === 'restart').length - before;

// The host leaves: the longest-present player is host, and everyone hears it.
core.onMessage(a, Buffer.from([netcode.MSG_LEAVE]));   // a leave, not a drop (a drop holds his slot)
core.detach(a);
out.handOn = { hostSlot: room.hostSlot, bSlot: hello(b).slot, row: rows(e).find(r => r.type === 'host')?.slot ?? null };

// The new host closes the room: everyone is told room_ended, the code is free.
host(b, 'close');
await new Promise(r => setTimeout(r, 20));
out.close = { b: closedCode(b), e: closedCode(e), free: !rooms().has('HOST1') };

console.log(JSON.stringify(out));
process.exit(0);
