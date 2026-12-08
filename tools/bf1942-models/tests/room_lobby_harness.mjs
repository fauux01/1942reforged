// tests/test_room_lobby.py's harness: a room's lobby (server/room.mjs
// `lobby`, `#onLobby`, `#onChat`) on a real room (`RoomServerCore`, scripted
// players on Berlin): a CREATE GAME join makes the room in its lobby, the
// round stays frozen and nobody deploys, READY, a side switch (half the room
// at most), the room chat, and the host's START. Prints one JSON object.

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
let clock = 0;
const core = new RoomServerCore({ levels, defaultLevel: 'berlin', now: () => clock });
const reg = core.registry ?? core;
const rooms = () => reg.rooms ?? core.rooms;
const peer = () => ({ sent: [], closed: null, send(b) { this.sent.push(Buffer.from(b)); }, close(code, reason) { this.closed = { code, reason }; } });
const json = (p, type) => p.sent.filter(b => b[0] === type).map(b => JSON.parse(Buffer.from(b.subarray(1)).toString('utf8')));
const rows = p => json(p, netcode.MSG_EVENT);
const hello = p => json(p, netcode.MSG_HELLO).at(-1) ?? null;
const send = (p, type, row) => core.onMessage(p, frame(type, Buffer.from(JSON.stringify(row))));
const join = (p, name, code, extra = {}) => { core.attach(p); send(p, netcode.MSG_JOIN, { room: code, name, level: 'berlin', ...extra }); };
const act = (p, row) => send(p, netcode.MSG_ACTION, row);
const out = {};

// A bare join plays at once, as before; CREATE GAME's makes a lobby, and a
// later join (with or without the flag) finds it as it is.
const z = peer(); join(z, 'Zed', 'PLAIN1');
out.plain = { lobby: hello(z)?.lobby, list: rooms().get('PLAIN1').listRow().lobby };
const a = peer(), b = peer(), c = peer();
join(a, 'Ann', 'LOBBY1', { lobby: true });
join(b, 'Bob', 'LOBBY1');
join(c, 'Cid', 'LOBBY1', { lobby: false });
const room = rooms().get('LOBBY1');
out.lobby = { a: hello(a)?.lobby, b: hello(b)?.lobby, list: room.listRow().lobby, ready: hello(b)?.ready };

// Frozen: a minute of ticks moves no ticket and ends nothing; a deploy is refused.
const tickets = () => ({ ...room.authority.round.tickets });
const before = tickets();
// (The scripted players send no heartbeat: each step counts as one heard.)
const run = seconds => {
  for (let i = 0; i < seconds * 30; i++) {
    clock += 1000 / 30;
    for (const x of room.players.values()) x.lastSeen = clock;
    room.frame();
  }
};
run(0.1);
act(b, { type: 'spawn', kit: 'Assault', flag: 0 });
run(60);
out.frozen = { same: JSON.stringify(before) === JSON.stringify(tickets()), status: room.authority.round.status,
               refused: rows(b).some(r => r.type === 'spawnRefused') };
// The control: the plain room, the same minute, is not frozen (its tickets
// move, or its clock does), so the lobby's stillness is the lobby's.
{
  const plain = rooms().get('PLAIN1');
  const t0 = JSON.stringify(plain.authority.round.tickets);
  for (let i = 0; i < 60 * 30; i++) { clock += 1000 / 30; for (const x of plain.players.values()) x.lastSeen = clock; plain.frame(); }
  out.frozen.plainMoved = JSON.stringify(plain.authority.round.tickets) !== t0;
}

// READY, and its undo.
act(b, { type: 'lobby', op: 'ready', on: true });
act(c, { type: 'lobby', op: 'ready', on: true });
act(c, { type: 'lobby', op: 'ready', on: false });
out.ready = { set: [...room.ready], row: rows(a).filter(r => r.type === 'ready').map(r => [r.slot, r.on]) };

// A side switch, and the cap (half the room): eight on one side refuse a ninth.
const bTeam = hello(b).team;
act(b, { type: 'lobby', op: 'team', team: bTeam === 1 ? 2 : 1 });
out.team = { from: bTeam, to: [...room.players.values()].find(x => x.peer === b).team,
             world: room.world.player(hello(b).slot)?.team, row: rows(a).some(r => r.type === 'team' && r.slot === hello(b).slot) };
const extra = [];
for (let i = 0; i < 9; i++) { const p = peer(); join(p, `P${i}`, 'LOBBY1'); extra.push(p); }
for (const p of extra) act(p, { type: 'lobby', op: 'team', team: 1 });
const count = t => [...room.players.values()].filter(x => x.team === t).length;
out.cap = { axis: count(1), allies: count(2) };
for (const p of extra) { core.onMessage(p, Buffer.from([netcode.MSG_LEAVE])); core.detach(p); }

// Chat: to everyone else, never back; trimmed; a burst is held back.
act(b, { type: 'chat', text: '  tanks   or planes first?  ' });
act(b, { type: 'chat', text: 'spam' });
out.chat = { a: rows(a).filter(r => r.type === 'chat').map(r => [r.slot, r.text]), echo: rows(b).some(r => r.type === 'chat') };

// Only the host starts; then the round runs from its first second.
act(b, { type: 'lobby', op: 'start' });
out.guestStart = room.lobby;
act(a, { type: 'lobby', op: 'start' });
run(0.2);
out.start = { lobby: room.lobby, ready: room.ready.size, row: rows(b).some(r => r.type === 'lobbyStart'),
              restart: rows(b).some(r => r.type === 'restart'), list: room.listRow().lobby };
// Out of the lobby, side switches and READY are over.
act(a, { type: 'lobby', op: 'ready', on: true });
out.after = { ready: room.ready.size };

// A room nobody is in closes after the registry's wait (here 40 ms), unless
// somebody is back first.
{
  const core2 = new RoomServerCore({ levels, defaultLevel: 'berlin', emptyRoomMs: 40 });
  const rooms2 = () => core2.rooms;
  const joinTo = (p, name, code) => { core2.attach(p); core2.onMessage(p, frame(netcode.MSG_JOIN, Buffer.from(JSON.stringify({ room: code, name, level: 'berlin', lobby: true })))); };
  const p1 = peer(); joinTo(p1, 'Ann', 'EMPTY1');
  const p2 = peer(); joinTo(p2, 'Bob', 'BACK1');
  // Leaves, not drops (a drop holds the slot, `test_room_resume.py`).
  for (const p of [p1, p2]) { core2.onMessage(p, Buffer.from([netcode.MSG_LEAVE])); core2.detach(p); }
  await new Promise(r => setTimeout(r, 10));
  const p3 = peer(); joinTo(p3, 'Bob', 'BACK1');
  await new Promise(r => setTimeout(r, 80));
  out.empty = { gone: !rooms2().has('EMPTY1'), back: rooms2().has('BACK1'), backPlayers: rooms2().get('BACK1')?.players.size ?? 0 };
}

console.log(JSON.stringify(out));
process.exit(0);
