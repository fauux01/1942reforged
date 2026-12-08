// tests/test_room_vote.py's harness: the map vote's rules
// (server/room-vote.mjs), then a real room on the server's own code
// (`RoomServerCore`, two scripted players): a round ended by hand, the
// `mapVote` row, the votes, and at the restart either the same map restarted
// or `nextMap` and the room retired so the code is free on the new level.
// Prints one JSON object.

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const at = (...p) => pathToFileURL(path.join(...p)).href;
const { viewerDir, installModuleHooks } = await import(at(HERE, '..', 'sim', 'env.mjs'));
const viewer = viewerDir('viewer-4x');
installModuleHooks(viewer);
const vote = await import(at(HERE, '..', 'server', 'room-vote.mjs'));
const out = {};

// --- the rules -------------------------------------------------------------
{
  const names = ['berlin', 'el_alamein', 'stalingrad', 'kursk', 'midway', 'test'];
  let seed = 1;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const opts = vote.pickVoteOptions('berlin', names, 4, rand);
  out.options = { first: opts[0], count: opts.length, unique: new Set(opts).size === opts.length, noTest: !opts.includes('test') };
  out.onlyOne = vote.pickVoteOptions('berlin', ['berlin', 'test']).length;
  out.winner = {
    none: vote.voteWinner([0, 0, 0, 0]),
    clear: vote.voteWinner([1, 3, 0, 2]),
    tieWithCurrent: vote.voteWinner([2, 2, 0, 0]),
    tieOthers: vote.voteWinner([0, 2, 2, 1]),
  };
  out.tally = vote.tally(new Map([[1, 2], [2, 2], [3, 0], [4, 9]]), 4);
}

// --- a real room -----------------------------------------------------------
{
  const { RoomServerCore, frame } = await import(at(HERE, '..', 'server', 'rooms.mjs'));
  const { loadRealLevel } = await import(at(HERE, '..', 'server', 'level.mjs'));
  const netcode = await import(at(viewer, 'netcode.js'));
  const levels = new Map(['berlin', 'el_alamein'].map(name => [name, loadRealLevel({ viewerDir: viewer, name })]));
  const core = new RoomServerCore({ levels, defaultLevel: 'berlin' });
  const peer = () => ({ sent: [], closed: null, send(b) { this.sent.push(Buffer.from(b)); }, close(code, reason) { this.closed = { code, reason }; } });
  const rows = p => p.sent.filter(b => b[0] === netcode.MSG_EVENT).map(b => JSON.parse(Buffer.from(b.subarray(1)).toString('utf8')));
  const closedRows = p => p.sent.filter(b => b[0] === netcode.MSG_CLOSED).map(b => JSON.parse(Buffer.from(b.subarray(1)).toString('utf8')));
  const send = (p, type, row) => core.onMessage(p, frame(type, Buffer.from(JSON.stringify(row))));
  const a = peer(); const b = peer();
  core.attach(a); core.attach(b);
  send(a, netcode.MSG_JOIN, { room: 'VOTE1', name: 'Ann', level: 'berlin' });
  send(b, netcode.MSG_JOIN, { room: 'VOTE1', name: 'Bob', level: 'berlin' });
  const reg = core.registry ?? core;
  const room = (reg.rooms ?? core.rooms).get('VOTE1');
  let t = 0;
  const run = seconds => { for (let i = 0; i < seconds * 30; i++) { t += 1000 / 30; room.frame(t); } };
  room.frame(t);
  room.authority.round.endRound(1, null, 'test');
  run(0.2);
  const mv = rows(a).find(r => r.type === 'mapVote');
  out.room = { mapVote: !!mv, options: mv?.options?.map(o => o.level) ?? null, restartIn: mv?.restartIn ?? null };
  // Both pick the other map; a vote for nothing real is ignored.
  send(a, netcode.MSG_ACTION, { type: 'vote', option: 1 });
  send(b, netcode.MSG_ACTION, { type: 'vote', option: 1 });
  send(b, netcode.MSG_ACTION, { type: 'vote', option: 7 });
  const tallies = rows(b).filter(r => r.type === 'voteTally');
  out.room.lastTally = tallies.at(-1)?.counts ?? null;
  run(11);
  await new Promise(r => setTimeout(r, 20));   // the retire is a setTimeout(0)
  const next = rows(a).find(r => r.type === 'nextMap');
  out.room.nextMap = next?.level ?? null;
  out.room.restartRow = rows(a).some(r => r.type === 'restart');
  out.room.closedCode = closedRows(a).at(-1)?.code ?? null;
  out.room.socketClosed = a.closed?.reason ?? null;
  out.room.codeFree = !(reg.rooms ?? core.rooms).has('VOTE1');
  // The first page back makes the room again on the new level.
  const c = peer(); core.attach(c);
  send(c, netcode.MSG_JOIN, { room: 'VOTE1', name: 'Ann', level: next?.level });
  const again = (reg.rooms ?? core.rooms).get('VOTE1');
  out.room.remadeOn = again?.levelData?.name ?? null;

  // No votes: the same map restarts, and the room stays.
  const d = peer(); core.attach(d);
  send(d, netcode.MSG_JOIN, { room: 'VOTE2', name: 'Dee', level: 'berlin' });
  const room2 = (reg.rooms ?? core.rooms).get('VOTE2');
  let t2 = 0;
  room2.frame(t2);
  room2.authority.round.endRound(2, null, 'test');
  for (let i = 0; i < 12 * 30; i++) { t2 += 1000 / 30; room2.frame(t2); }
  await new Promise(r => setTimeout(r, 20));
  out.noVotes = { restarted: rows(d).some(r => r.type === 'restart'), nextMap: rows(d).some(r => r.type === 'nextMap'),
                  stays: (reg.rooms ?? core.rooms).get('VOTE2') === room2 };
}

console.log(JSON.stringify(out));
process.exit(0);
