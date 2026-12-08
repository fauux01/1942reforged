// One room: a World stepped at 30 Hz, its players and their wire — the join,
// the leave and the silent sweep, the engine loop and the event rows. Split
// out of `rooms.mjs` (which re-exports `Room`); the control channel is
// `room-control.mjs`, the choke and snapshot stream `room-stream.mjs`.

import { randomBytes } from 'node:crypto';
import { FixedStep, MAX_CATCH_UP_TICKS } from '../viewer/physics.js';
import { WORLD_TICK_DT, WORLD_TICK_RATE } from '../viewer/world.js';
import { createAuthority } from './authority.mjs';
import {
  MAX_PLAYERS,
  MSG_ACTION, MSG_CLOSED, MSG_EVENT, MSG_INPUT, MSG_LEAVE, MSG_PING, MSG_PONG,
  INPUT_BYTES_MIN, decodeInputFrame,
} from '../viewer/netcode.js';
import {
  DROP_SWEEP_MS, FIRE_EVENT_COOLDOWN_S, FRAME_MS, HEARTBEAT_TIMEOUT_MS, NAME_OK, RESUME_MS,
  SNAPSHOT_RATE_DEFAULT, error, isPeer, nextFreeSlot,
} from './room-rules.mjs';
import { encodeJsonMsg, eventRow, frame, parseJson, serverTimeBytes } from './room-wire.mjs';
import { chokeRates, sendSnapshots, snapshotRecord } from './room-stream.mjs';
import { createControlChannel } from './room-control.mjs';
import { createRoomPads } from './room-pads.mjs';
import { createRoomHits } from './room-hits.mjs';
import { createMapVote } from './room-vote.mjs';

/** Local mod (connection lost): where a held slot's rows go while he is
 *  away: nowhere. */
const AWAY_PEER = Object.freeze({ send() {}, close() {}, away: true });

/** Local mod (the lobby's room chat): a line's length, and the gap between
 *  one player's lines. */
const CHAT_MAX = 120;
const CHAT_GAP_MS = 400;

// --- the room ----------------------------------------------------------------

/**
 * One game: a joined LevelInstance (its World), the players and the wire.
 *
 * The clock: `frame(nowMs)` accumulates real elapsed time into a FixedStep
 * (the page's own, physics.js) and runs that many engine ticks, one
 * `world.step(WORLD_TICK_DT)` at a time, so consumed inputs and their fire
 * flags are observable per tick; MAX_CATCH_UP_TICKS bounds a burst the same
 * way the World's own clock bounds one. The harness drives `frame` directly;
 * production `start()`s a 33 ms interval that does the same.
 */
export class Room {
  #control;

  constructor({ code, level, mode = null, now = null, humanSpeed = null, levelNames = null, onNextMap = null, onCloseRoom = null, lobby = false, onEmpty = null }) {
    this.code = code;
    // Local mod: the registry's word that the last player has gone (it
    // closes the room if nobody is back soon).
    this.onEmpty = onEmpty;
    // Local mod (features/multiplayer-options-credits-design, the lobby): a
    // room made from CREATE GAME waits in its lobby (the round frozen, no
    // deploys) until the host starts the battle; `ready` the slots that said
    // so. A room joined by a bare link plays at once, as before.
    this.lobby = !!lobby;
    this.ready = new Set();
    // Local mod (features/multiplayer-options-credits-design, the host menu):
    // the host is the first player in, handed to the longest-present one if
    // he leaves; a locked room takes nobody new; `onCloseRoom(room, code)`
    // is the registry's way to shut it.
    this.hostSlot = null;
    this.locked = false;
    this.onCloseRoom = onCloseRoom;
    // Local mod (room-vote.mjs): the map vote at a round's end, over the
    // server's levels; `onNextMap(room, next)` closes the room for another.
    this.onNextMap = onNextMap;
    this.closing = false;
    this.vote = createMapVote({
      levels: () => (levelNames ? levelNames() : []),
      current: () => this.levelData?.name,
      send: row => this.broadcast(eventRow(row.type, this.tick, row), null),
    });
    this.humanSpeed = humanSpeed;
    this.levelData = level;           // the shared LevelData
    // The layer the room plays: the one the creating join asked for
    // (`?mode=`, resolved the page's way), else the level's default.
    this.instance = level.instantiate(mode);
    this.world = this.instance.world;
    this.now = now || (() => performance.now());
    this.tick = 0;                    // engine ticks run (MSG_EVENT's `t`)
    this.clock = new FixedStep({ rate: WORLD_TICK_RATE, maxTicks: MAX_CATCH_UP_TICKS });
    /** slot (1..16) -> connection record. Slot order is join order. */
    this.players = new Map();
    this.lastAt = null;
    this.lastSweep = 0;
    this.timer = null;
    // P3: the damage/death/ticket/flag authority, fed this room's world
    // (its rows go to everyone — the kill feed, the tickets, the flags).
    this.authority = createAuthority({
      world: this.world,
      loadouts: level?.loadouts,
      levelDir: level?.name ?? null,
      ownerOf: root => this.instance.ownerOf(root),
      onRow: row => {
        this.broadcast(eventRow(row.type, this.tick, row), null);
        if (row.type === 'roundEnd' && this.onNextMap) this.vote.start(row.restartIn);
      },
      // The vote's say before the restart: another map closes the room.
      beforeRestart: () => {
        if (this.closing) return false;
        const next = this.vote.decide();
        if (!next || !this.onNextMap) return true;
        this.closing = true;
        this.broadcast(eventRow('nextMap', this.tick, { level: next.level }), null);
        this.onNextMap(this, next);
        return false;
      },
      // `clearWorld` empties the seats before it kills; the pads' half of it
      // and of the restart is the room's.
      onClearWorld: () => {
        for (const connection of this.players.values()) this.#unmount(connection);
        this.pads.clearWorld();
      },
      onRestart: () => this.pads.restart(),
    });
    // The control channel's seat, spawn and radio actions (room-control.mjs).
    this.#control = createControlChannel({
      room: this,
      event: (type, connection, extra) => this.#event(type, connection, extra),
    });
    // The vehicle pads and the wrecks (room-pads.mjs), whose rows go to
    // everyone as the authority's do.
    this.pads = createRoomPads({
      room: this,
      onRow: row => this.broadcast(eventRow(row.type, this.tick, row), null),
      unmount: slot => {
        const connection = this.players.get(slot);
        if (connection) this.#unmount(connection);
      },
    });
    // The hits and blasts the players' pages report, priced here
    // (room-hits.mjs).
    this.hits = createRoomHits({
      room: this,
      onRow: row => this.broadcast(eventRow(row.type, this.tick, row), null),
    });
  }

  level() { return this.levelData.name; }
  mode() { return this.instance.extras?.gameplayMode || null; }
  /** Whether the room plays the level's default layer, which a page whose
   *  URL names no `?mode=` loads too. */
  defaultMode() { return this.mode() === (this.levelData.modeOf(null) ?? this.mode()); }
  playerCount() { return this.players.size; }
  capacity() { return MAX_PLAYERS; }

  /** The lobby row: {code, level, mode, players, max}. */
  listRow() {
    return { code: this.code, level: this.level(), mode: this.mode(),
             players: this.playerCount(), max: this.capacity(),
             locked: this.locked, host: this.players.get(this.hostSlot)?.name ?? null,
             lobby: this.lobby };
  }

  start() {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.frame(null), FRAME_MS);
  }

  stop() {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  // --- the join handshake ----------------------------------------------------

  /**
   * MSG_JOIN → MSG_HELLO → MSG_JOIN_SNAPSHOT → stream (netcode.js §join).
   * On failure returns `{ok: false, code}`; the caller sends MSG_CLOSED and
   * closes. On success the connection's slot/name/team/rate are set.
   */
  join(connection, { name, team }) {
    if (this.players.size >= MAX_PLAYERS) return error('room_full');
    if (this.locked) return error('room_locked');
    if (!isPeer(connection.peer)) return error('no_peer');
    if (name == null || !NAME_OK.test(String(name).trim())) return error('bad_name');
    if (!(team === 0 || team === 1 || team === 2)) return error('bad_team');
    const slot = nextFreeSlot(this.players);
    if (slot === null) return error('room_full');
    if (team === 0) team = this.#autoTeam();
    connection.slot = slot;
    connection.name = String(name).trim();
    connection.team = team;
    connection.rate = SNAPSHOT_RATE_DEFAULT;
    connection.nextSendAt = 0;
    connection.fireAt = 0;
    connection.lastSeen = this.now();
    // Local mod (connection lost): the word that takes this slot back after
    // a drop (`resume`), the joining page's own (HELLO carries it to him).
    connection.resume = randomBytes(12).toString('hex');
    connection.awayUntil = null;
    this.players.set(slot, connection);
    if (this.hostSlot == null) this.hostSlot = slot;
    // addPlayer places the soldier on the team's flag (world.js's own join
    // law) and the client's spawn row re-places it on its chosen flag.
    this.world.addPlayer(slot, { team });
    return { ok: true, slot, team };
  }

  /** The engine's join half: fewer first, tie lands on team 1. */
  #autoTeam() {
    let one = 0, two = 0;
    for (const p of this.players.values()) {
      if (p.team === 1) one++; else if (p.team === 2) two++;
    }
    return one <= two ? 1 : 2;
  }

  /** The HELLO row (netcode.js: slot, room, level, mode, team, name, slots,
   *  maxPlayers, flags, vehicles, tickets). `slots` is the roster the
   *  joining player can see — every slot except their own, name and team —
   *  so the page's labels and feed have names before the first event row. */
  helloRow(connection) {
    const roster = [];
    for (const [slot, c] of this.players) {
      if (slot === connection.slot) continue;
      roster.push({ slot, name: c.name, team: c.team, kit: c.kit ?? null, held: c.held ?? null, away: !!c.awayUntil });
    }
    return {
      slot: connection.slot,
      room: this.code,
      level: this.level(),
      mode: this.mode(),
      team: connection.team,
      name: connection.name,
      slots: roster,
      maxPlayers: MAX_PLAYERS,
      host: this.hostSlot,
      locked: this.locked,
      lobby: this.lobby,
      resume: connection.resume ?? null,
      resumeMs: RESUME_MS,
      ready: [...this.ready],
      flags: this.flagsForWire(),
      vehicles: this.vehiclesForWire(),
      tickets: this.world.tickets,
      // A CTF layer's flags as the law has them now (`ctf.js` `snapshot`),
      // so a client joining mid-round draws a carried or dropped flag where
      // it is rather than on its pole; null on any other layer.
      ctf: this.authority.ctf?.snapshot() ?? null,
      // Whether the room plays the level's default layer (a page with no
      // `?mode=` has loaded the right one), and the round: playing, or
      // ended with its result and the restart's countdown.
      modeDefault: this.defaultMode(),
      round: this.authority.roundState(),
      // The hulls and statics not at full hit points (`room-pads.mjs`).
      damage: this.pads.damageState(),
    };
  }

  /** [{name, team}] — the deploy screen lists the level's flags. */
  flagsForWire() {
    return this.instance.flags.map(f => ({ name: f.name, team: f.team }));
  }

  /** [{id, template, pad, node, live}] — the room-side seat table; ids are
   *  reused by MSG_ACTION {type:'seat', vehicle: <id>}, the snapshot records
   *  and the pad rows. `pad` is the entry's `objectSpawns` row, `node` its
   *  hull's index in `scene.glb` (null for a hull the level does not place:
   *  a pad's other-side vehicle), which is how the page finds its own copy;
   *  `live` whether it stands in the world now (`room-pads.mjs`). */
  vehiclesForWire() {
    return this.instance.table.map(v => ({ id: v.id, template: v.template, pad: v.pad ?? null,
                                           node: v.node ?? null, live: !!v.live }));
  }

  // --- inbound messages ------------------------------------------------------

  /** Whole framed payloads (type byte first), from an adapter or a harness. */
  onMessage(connection, payload) {
    const type = payload[0];
    const body = payload.subarray ? payload.subarray(1) : payload.slice(1);
    connection.lastSeen = this.now();
    switch (type) {
      case MSG_LEAVE: {
        this.leave(connection);
        return;
      }
      case MSG_PING: {
        // u32le client time; the pong carries our monotonic ms. The law is
        // the timeout, not the cadence — the client decides when to ping.
        const clientMs = body.length >= 4
          ? (body[0] | (body[1] << 8) | (body[2] << 16) | (body[3] << 24)) : 0;
        connection.peer.send(frame(MSG_PONG, serverTimeBytes(this.now())));
        return;
      }
      case MSG_INPUT: {
        // Malformed: ignore, keep alive. A 14-byte record from a page that
        // predates the analogue throttle and rudder still reads (netcode.js).
        if (body.length < 4 + INPUT_BYTES_MIN) return;
        // The P3 death decree: the dead send nothing (the page's own loop
        // stops at `soldierDead`; the world idles the body either way).
        if (!this.authority.mayInput(connection.slot)) return;
        const { seq, input, look } = decodeInputFrame(body);
        this.world.setInput(connection.slot, input, look, seq);
        // A human's standing walk and run at the page's own speeds
        // (`--human-speed`, features/lan-multiplayer): at retail's, the
        // room's body fell behind the page's every step and the correction
        // pulled him back, a stutter on every screen.
        if (this.humanSpeed) {
          const body = this.world.player(connection.slot)?.soldier?.body;
          if (body) body.speedScale = input.walk ? this.humanSpeed.walk : this.humanSpeed.run;
        }
        return;
      }
      case MSG_ACTION: {
        this.#onAction(connection, parseJson(body));
        return;
      }
      default: {
        // Unknown bytes on a joined socket: ignore. A future client posting
        // a forward-compatible row must not break a live round.
      }
    }
  }

  #onAction(connection, row) {
    // A map vote's pick (room-vote.mjs), the room's own rather than the
    // world's.
    if (row?.type === 'vote') { this.vote.cast(connection.slot, Number(row.option)); return; }
    if (row?.type === 'host') { this.#onHost(connection, row); return; }
    if (row?.type === 'lobby') { this.#onLobby(connection, row); return; }
    if (row?.type === 'chat') { this.#onChat(connection, row); return; }
    // No deploying from the lobby: the page keeps its spawn screen and asks
    // again once the battle starts.
    if (row?.type === 'spawn' && this.lobby) {
      connection.peer.send(encodeJsonMsg(eventRow('spawnRefused', this.tick, { slot: connection.slot })));
      return;
    }
    this.#control.onAction(connection, row);
  }

  /** Local mod (the lobby): READY, a side switch, and the host's START. */
  #onLobby(connection, row) {
    const slot = connection.slot;
    if (!this.lobby || slot == null) return;
    switch (row.op) {
      case 'ready': {
        const on = !!row.on;
        if (on === this.ready.has(slot)) return;
        if (on) this.ready.add(slot); else this.ready.delete(slot);
        this.broadcast(eventRow('ready', this.tick, { slot, on }), null);
        return;
      }
      case 'team': {
        const team = Number(row.team);
        if (!(team === 1 || team === 2) || team === connection.team) return;
        // A side holds half the room at most.
        let count = 0;
        for (const p of this.players.values()) if (p.team === team) count++;
        if (count >= MAX_PLAYERS / 2) return;
        connection.team = team;
        const player = this.world.player(slot);
        if (player) player.team = team;
        this.broadcast(eventRow('team', this.tick, { slot, team }), null);
        return;
      }
      case 'start': {
        if (slot !== this.hostSlot) return;
        this.lobby = false;
        this.ready.clear();
        this.broadcast(eventRow('lobbyStart', this.tick, {}), null);
        // The round from its first second: full tickets, the flags and the
        // hulls home, everyone on the spawn screen.
        this.authority.restart();
        return;
      }
      default:
    }
  }

  /** Local mod (the lobby's room chat, and a LAN battle's): a typed line to
   *  everyone else (the sender's page prints its own, as with a server). */
  #onChat(connection, row) {
    const text = String(row?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
    if (!text || connection.slot == null) return;
    const nowMs = this.now();
    if (nowMs < (connection.chatAt ?? 0)) return;
    connection.chatAt = nowMs + CHAT_GAP_MS;
    const team = row.team ? connection.team : 0;
    const out = eventRow('chat', this.tick, { slot: connection.slot, text, ...(team ? { team } : {}) });
    if (!team) { this.broadcast(out, connection); return; }
    const bytes = encodeJsonMsg(out, MSG_EVENT);
    for (const c of this.players.values()) if (c !== connection && c.team === team) c.peer.send(bytes);
  }

  /** Exit: the level's leave law (unmount + park + soldier placement), then
   *  the room's row. Shared by the explicit exit, leave and drop paths. */
  #unmount(connection) {
    this.#control.unmount(connection);
  }

  /** The kit max from `_shared/loadouts.json` for this level/mode/team —
   *  the page's soldierMaxHp path, minus the deploy-screen kit pick (P3). */
  // --- leave and drop --------------------------------------------------------

  /** J-3's 0xd: the explicit leave. The socket stays open for a re-join. */
  leave(connection) {
    if (connection.slot == null) return;
    const slot = connection.slot;
    this.vote.drop(slot);
    const name = connection.name;
    if (this.world.player(slot)?.occupancy) this.#unmount(connection);
    this.world.removePlayer(slot);
    this.players.delete(slot);
    connection.slot = null;
    connection.name = null;
    connection.team = null;
    this.ready.delete(slot);
    this.broadcast(eventRow('leave', this.tick, { slot, text: name }),
      connection);
    // The host left: the longest-present player is host now (join order).
    if (slot === this.hostSlot) {
      this.hostSlot = this.players.keys().next().value ?? null;
      this.broadcast(eventRow('host', this.tick, { slot: this.hostSlot }), null);
    }
    if (this.players.size === 0) this.onEmpty?.(this);
  }

  /** Local mod: the host's actions (MSG_ACTION `{type: 'host', op, ...}`),
   *  refused from anyone else. */
  #onHost(connection, row) {
    if (connection.slot == null || connection.slot !== this.hostSlot) return;
    const round = this.authority.round;
    const leader = () => {
      const a = round.tickets?.[1] ?? 0, b = round.tickets?.[2] ?? 0;
      return a > b ? 1 : b > a ? 2 : 0;
    };
    switch (row.op) {
      case 'kick': {
        const target = this.players.get(Number(row.slot));
        if (!target || target === connection) return;
        try { target.peer.send(encodeJsonMsg({ code: 'kicked' }, MSG_CLOSED)); } catch { /* gone */ }
        this.leave(target);
        target.room = null;
        target.peer.close(4000, 'kicked');
        return;
      }
      case 'lock':
        this.locked = !!row.on;
        this.broadcast(eventRow('roomLock', this.tick, { locked: this.locked }), null);
        return;
      case 'endRound':
        if (round.status === 'playing') round.endRound(leader(), null, 'host');
        return;
      case 'restart':
        // The round ends (if it still plays) and its countdown is spent: the
        // next tick plays the end and the restart (a vote just begun keeps
        // the map).
        if (round.status === 'playing') round.endRound(leader(), null, 'host');
        if (round.status === 'endGame') round.restartIn = 0;
        return;
      case 'close':
        this.onCloseRoom?.(this, 'room_ended');
        return;
      default:
    }
  }

  /** The silent sweep: a peer that has sent nothing for HEARTBEAT_TIMEOUT_MS
   *  is gone; the leave row broadcasts and the socket closes. */
  #sweepDrops(nowMs) {
    for (const connection of [...this.players.values()]) {
      // A held slot nobody came back for: gone for good.
      if (connection.awayUntil != null) {
        if (nowMs >= connection.awayUntil) this.leave(connection);
        continue;
      }
      if (nowMs - connection.lastSeen > HEARTBEAT_TIMEOUT_MS) {
        // Silent: held like a dropped socket (his page may be alive behind a
        // stalled tab, and can come back with its word).
        const peer = connection.peer;
        this.hold(connection);
        peer.close(4000, 'silent timeout');
      }
    }
  }

  /** Local mod (connection lost): a joined player whose socket went without
   *  a leave keeps his slot, side, kit, score and soldier for RESUME_MS; the
   *  others hear he is away. A closing room, or a player not (or no longer)
   *  in it, just leaves. */
  hold(connection) {
    const slot = connection.slot;
    if (slot == null || this.players.get(slot) !== connection) return;
    if (connection.awayUntil != null) return;
    if (this.closing) { this.leave(connection); return; }
    connection.awayUntil = this.now() + RESUME_MS;
    connection.peer = AWAY_PEER;
    this.ready.delete(slot);
    this.broadcast(eventRow('away', this.tick, { slot, text: connection.name }), connection);
  }

  /** Local mod (connection lost): the held slot whose word `token` is, if
   *  it is still held. */
  heldBy(token) {
    if (typeof token !== 'string' || !token) return null;
    for (const c of this.players.values()) if (c.awayUntil != null && c.resume === token) return c;
    return null;
  }

  /** ... and the player back in it on `peer`: the same slot, a new input
   *  count (the page's starts at 1 again), and everyone told. */
  resume(connection, peer) {
    connection.peer = peer;
    connection.awayUntil = null;
    connection.lastSeen = this.now();
    connection.nextSendAt = 0;
    connection.ack = 0;
    const player = this.world.player(connection.slot);
    if (player) { player.lastSeen = 0; if (Array.isArray(player.buffer)) player.buffer.length = 0; }
    this.broadcast(eventRow('back', this.tick, { slot: connection.slot, text: connection.name }), connection);
  }

  // --- the engine loop -------------------------------------------------------

  /** One scheduler lap: catch the clock up (bounded), then let each
   *  connection's snapshot cadence fire. `elapsedMs` is real elapsed wall
   *  time; the harness injects its own. */
  frame(elapsedMs = null) {
    const nowMs = this.now();
    if (this.lastAt === null) this.lastAt = nowMs;
    if (elapsedMs == null) elapsedMs = Math.max(0, nowMs - this.lastAt);
    this.lastAt = nowMs;

    const n = this.clock.advance(elapsedMs / 1000);
    for (let i = 0; i < n; i++) this.#tick();
    this.#choke();
    this.#broadcastSnapshots(nowMs);
    if (nowMs - this.lastSweep >= DROP_SWEEP_MS) {
      this.lastSweep = nowMs;
      this.#sweepDrops(nowMs);
    }
  }

  #tick() {
    this.tick++;
    const world = this.world;
    const step = world.step(WORLD_TICK_DT);
    // A hull that died this step takes its crew with it, before the death
    // pass reads their Armors.
    this.pads.hullDeaths(step);
    // P3: death decree, ticket bleeds, flag captures — the authority's own
    // half after every world step (all damage funnels landed during it).
    // (Not in the lobby: no bleed, no capture, no round clock.)
    if (!this.lobby) this.authority.afterStep(step, WORLD_TICK_DT);
    // The pads and the wrecks, after the captures (the page's order).
    this.pads.step(WORLD_TICK_DT);
    const nowMs = this.now();
    for (const [slot, connection] of this.players) {
      const player = world.player(slot);
      if (!player) continue;
      // A bare seat (a gun root with no drivetrain) has no Vehicle to hold
      // its pose: feed the root's live matrix the way the page feeds
      // `setPlayerPosition`, so the snapshot and the combat area read right.
      // On-foot players need none of this, but they DO fire — the scan
      // below is not seated-only.
      if (player.occupancy && !player.vehicle && player.position) {
        world.setPlayerPosition(slot, this.instance.positionOf(player.occupancy));
      }
      // The input acknowledgement: the HIGHEST seq this world has consumed for
      // the player, kept monotonic. `player.last` is only the entry THIS tick
      // consumed, and a tick with nothing buffered consumes the engine's
      // zeroed word, which carries no seq — reading the ack straight off it
      // would blank the acknowledgement on every idle tick and cost the client
      // the tick it reconciles against (netcode-reconcile.js).
      if (Number.isInteger(player.last?.seq) && player.last.seq > connection.ack) {
        connection.ack = player.last.seq;
      }
      // Fire events, at the throttle: `player.last` is the entry exactly one
      // tick consumed, so a fire flag here is the World's own receive law.
      const last = player.last;
      if (last?.input?.fire && nowMs >= connection.fireAt
          && !this.authority.dead.has(slot)) {
        connection.fireAt = nowMs + FIRE_EVENT_COOLDOWN_S * 1000;
        this.broadcast(eventRow('fire', this.tick, { slot }), connection);
      }
    }
  }

  /** R-1 (room-stream.mjs `chokeRates`). */
  #choke() {
    chokeRates(this.players);
  }

  #broadcastSnapshots(nowMs) {
    sendSnapshots(this.players, nowMs, () => this.snapshotPayload());
  }

  /** The 20 Hz record (room-stream.mjs `snapshotRecord`), built once per
   *  send. Public because the core's join handshake sends it as
   *  MSG_JOIN_SNAPSHOT. */
  snapshotPayload() {
    return snapshotRecord(this);
  }

  /** A MSG_EVENT row to every player except the source (the actor's own
   *  client simulates its own seat changes and fire; join/leave exclude
   *  the actor). */
  #event(type, connection, extra) {
    this.broadcast(eventRow(type, this.tick, { slot: connection.slot, ...extra }),
      connection);
  }

  broadcast(row, except) {
    const bytes = encodeJsonMsg(row, MSG_EVENT);
    for (const connection of this.players.values()) {
      if (connection === except) continue;
      connection.peer.send(bytes);
    }
  }

  broadcastToAll(row) {
    const bytes = encodeJsonMsg(row, MSG_EVENT);
    for (const connection of this.players.values()) connection.peer.send(bytes);
  }
}
