// The room registry and the socket-agnostic routing: which rooms exist, the
// connections attached to them, the join handshake and the one scheduler lap.
// Split out of `rooms.mjs`, which re-exports `RoomServerCore`.

import {
  MSG_CLOSED, MSG_HELLO, MSG_JOIN, MSG_JOIN_SNAPSHOT,
} from '../viewer/netcode.js';
import { FRAME_MS, ROOM_CODE_RE, SNAPSHOT_RATE_DEFAULT } from './room-rules.mjs';
import { encodeJsonMsg, eventRow, frame, parseJson, tail } from './room-wire.mjs';
import { Room } from './room.mjs';

/** Local mod: how long a room nobody is in waits before it closes. */
export const EMPTY_ROOM_MS = 20_000;

// --- the core ----------------------------------------------------------------

/**
 * The room registry + socket-agnostic message routing.
 *
 * `levels` is a name -> LevelData map (real levels + the harness's `test`);
 * `defaultLevel` names the level a join creates a new room on when the join
 * row carries none. Attach a peer (one WebSocket, one committed connection)
 * then feed whole WebSocket payloads via `onMessage`; the core answers
 * MSG_CLOSED for anything but MSG_JOIN pre-join.
 */
export class RoomServerCore {
  constructor({ levels = new Map(), defaultLevel = null, now = null, humanSpeed = null, emptyRoomMs = EMPTY_ROOM_MS } = {}) {
    this.levels = levels;
    this.emptyRoomMs = emptyRoomMs;
    // `--human-speed walk,run`: the shares of retail's standing walk and run
    // a human moves at, the page's own (`stamina.js` walkScale/runScale in
    // the 4x tree), so the room's body and the page's prediction agree.
    this.humanSpeed = humanSpeed;
    this.defaultLevel = defaultLevel;
    this.now = now || (() => performance.now());
    this.rooms = new Map();        // code -> Room
    this.connections = new Map();  // peer -> connection record
    this.nextId = 1;
    this.timer = null;
  }

  /** The lobby: [{code, level, mode, players, max}] (GET /netcode/rooms). */
  roomList() {
    return [...this.rooms.values()].map(r => r.listRow());
  }

  /** CREATE-or-join: a code with no room makes one on the default level,
   *  on the layer `mode` names (the level's default for none). */
  createRoom(code, { level = null, mode = null, lobby = false } = {}) {
    if (typeof code !== 'string' || !ROOM_CODE_RE.test(code)) return null;
    const existing = this.rooms.get(code);
    if (existing) return existing;
    const levelName = level || this.defaultLevel;
    // The page's `?map=` as the menu writes it (`Berlin`, `El_Alamein`), or
    // the folder's own name (`berlin`): the level table is keyed by folder.
    const levelData = this.levels.get(levelName)
      ?? this.levels.get(String(levelName).toLowerCase().replace(/ /g, '_'));
    if (!levelData) return null;
    const room = new Room({
      code, level: levelData, mode, now: this.now, humanSpeed: this.humanSpeed,
      // Local mod (the lobby): CREATE GAME's join makes the room in its lobby.
      lobby,
      // Local mod (room-vote.mjs): the map vote picks from the table, and
      // another map closes this room so the pages make it again on that one.
      levelNames: () => [...this.levels.keys()],
      onNextMap: room => setTimeout(() => this.retireRoom(room), 0),
      // The host closed it: everyone is told `room_ended`.
      onCloseRoom: (room, code) => setTimeout(() => this.retireRoom(room, code), 0),
      // Local mod: a room nobody is in closes after EMPTY_ROOM_MS (time for
      // a page's reload to come back to it), so the LAN list holds no
      // abandoned rooms, and an abandoned lobby does not wait forever.
      onEmpty: room => {
        const timer = setTimeout(() => {
          if (this.rooms.get(room.code) === room && room.players.size === 0) this.retireRoom(room, 'empty');
        }, this.emptyRoomMs);
        timer.unref?.();
      },
    });
    this.rooms.set(code, room);
    return room;
  }

  room(code) { return this.rooms.get(code); }

  /** Local mod (room-vote.mjs): a room that voted for another map. Its
   *  pages have the `nextMap` row; each socket is told `next_map` (so no page
   *  reads it as a lost connection) and closed, and the code frees for the
   *  first page to come back on the new level. */
  retireRoom(room, code = 'next_map') {
    if (this.rooms.get(room.code) !== room) return;
    room.stop();
    for (const connection of [...room.players.values()]) {
      try { connection.peer.send(encodeJsonMsg({ code }, MSG_CLOSED)); } catch { /* gone */ }
      room.leave(connection);
      connection.room = null;
      connection.peer.close(4000, code);
    }
    this.rooms.delete(room.code);
  }

  /** Drop a room: leave rows go out, sockets close, the code frees. */
  destroyRoom(code) {
    const room = this.rooms.get(code);
    if (!room) return;
    room.stop();
    for (const connection of [...room.players.values()]) {
      room.leave(connection);
      connection.peer.close(4000, 'room closed');
    }
    this.rooms.delete(code);
  }

  /** Register a socket; returns the connection the adapter holds. */
  attach(peer) {
    const connection = {
      id: this.nextId++,
      peer,
      slot: null,          // 1..16 once joined
      name: null,
      team: null,
      rate: SNAPSHOT_RATE_DEFAULT,
      nextSendAt: 0,
      lastSeen: this.now(),
      fireAt: 0,
      // The highest input seq this room's world has consumed for the player;
      // the snapshot's `ack` (netcode.js), kept monotonic so an idle tick
      // never withdraws an acknowledgement.
      ack: 0,
      room: null,
    };
    this.connections.set(peer, connection);
    return connection;
  }

  detach(peer) {
    const connection = this.connections.get(peer);
    if (!connection) return;
    // Local mod (connection lost): a socket that went without a leave holds
    // the player's slot (`Room.hold`); a leave already emptied it.
    if (connection.room && connection.peer === peer) connection.room.hold(connection);
    this.connections.delete(peer);
  }

  /** The one routing law: MSG_JOIN pre-join, the room's own handler after. */
  onMessage(peer, payload) {
    const connection = this.connections.get(peer);
    if (!connection) return;
    connection.lastSeen = this.now();
    if (connection.room == null) {
      if (payload[0] !== MSG_JOIN) {
        connection.peer.send(encodeJsonMsg({ code: 'join_first' }, MSG_CLOSED));
        connection.peer.close(4000, 'join_first');
        return;
      }
      this.#onJoin(connection, tail(payload));
      return;
    }
    connection.room.onMessage(connection, payload);
  }

  #onJoin(connection, body) {
    const row = parseJson(body);
    const bad = (code) => {
      connection.peer.send(encodeJsonMsg({ code }, MSG_CLOSED));
      connection.peer.close(4000, code);
    };
    if (!row || typeof row.room !== 'string') return bad('bad_join');
    // Local mod (connection lost): a page coming back with its word takes
    // its held slot again, the same player in the same room. A word nobody
    // holds any more (too late, or a restarted server) is an ordinary join.
    const held = typeof row.resume === 'string' ? this.rooms.get(row.room)?.heldBy(row.resume) : null;
    if (held) {
      const back = held.room ?? this.rooms.get(row.room);
      this.connections.set(connection.peer, held);
      back.resume(held, connection.peer);
      held.room = back;
      console.error(`room ${back.code}: slot ${held.slot} back as ${held.name}`);
      held.peer.send(encodeJsonMsg(back.helloRow(held), MSG_HELLO));
      held.peer.send(frame(MSG_JOIN_SNAPSHOT, back.snapshotPayload()));
      return;
    }
    const room = this.createRoom(row.room, {
      level: row.level ?? null,
      mode: typeof row.mode === 'string' ? row.mode : null,
      lobby: row.lobby === true,
    });
    if (!room) return bad('bad_room');
    const joined = room.join(connection, {
      name: row.name ?? '',
      team: row.team == null ? 0 : row.team,
    });
    if (!joined.ok) return bad(joined.code);
    console.error(`room ${room.code}: slot ${joined.slot} joined as ${connection.name} (${room.players.size}/16)`);
    // The handshake: HELLO, then the live state, then the stream.
    connection.room = room;
    connection.peer.send(encodeJsonMsg(room.helloRow(connection), MSG_HELLO));
    connection.peer.send(frame(MSG_JOIN_SNAPSHOT, room.snapshotPayload()));
    // The side too (features/lan-multiplayer): the others' rosters had the
    // newcomer on side 0 until a scoreboard or a name tag asked.
    room.broadcast(eventRow('join', room.tick, {
      slot: joined.slot, text: connection.name, team: connection.team,
    }), connection);
  }

  /** The scheduler: one 33 ms lap across every room (production starts this;
   *  the harnesses drive `room.frame` directly and never do). */
  start() {
    if (this.timer !== null) return;
    this.timer = setInterval(() => {
      for (const room of this.rooms.values()) room.frame();
    }, FRAME_MS);
    for (const room of this.rooms.values()) room.start();
  }

  stop() {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    for (const room of this.rooms.values()) room.stop();
  }
}
