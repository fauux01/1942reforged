// Local mod: the page records its own offline round as a replay
// (features/round-end-winner-screen, section 9: "Save replay").
//
// The page is the server of an offline round, so it writes what a recorder
// on the server would: every player, every soldier's life, every hull, the
// rounds, the kills, the chat, the flags and the tickets, in the bf42plus
// recording format (features/round-replay-capture/README.md, sections 9, 14,
// 15 and 17) that replay-recording.js `parseRecording` reads, at the format's
// own 10 Hz sample rate. Save replay downloads it as `.ndjson`, which the
// page's own replay viewer opens (`?replay=`, Open recording, or a drop).
//
// What it writes, and from where:
//
//   h        the header: format 5, `plus` RECORDER_NAME, `hz` 10
//   e        setLevel (the level's folder and its game type as a mode file),
//            gameStatus 3 then 1 at the start and 2 at the end (with the
//            winner), createPlayer / setTeam per player, createObject per
//            soldier life, kit and hull, pickupKit, control, enter- and
//            exitVehicle, score (SPAWNED, KILL, TEAMKILL, DEATH), destroyObject
//   o        each object as it is made (template, team, hit points)
//   s        positions and rotations, only of what moved since its last row
//   a        hit points, on change
//   p        who controls what: [pid, team, object, root, seat, triggers]
//   st       a soldier's body: the lower state from his stance and speed
//   anim     the state table `st` indexes, once
//   f        a round leaving a gun: the page's gun groups (`guns.onFired`)
//            and the bots' resolved rounds (the referee's `onRound`)
//   chat     the local player's typed lines, as the chat box shows them
//   cp       control points, at the start and on every change of side
//   tk       both sides' tickets, on change
//
// Frames: the recording is in BF1942's frame (README section 12, "Measured
// conventions"): a position is the page's with z negated, a rotation the
// page's quaternion with x and y negated. A soldier's sample is his engine
// origin, `CHARACTER_HEIGHT` over his feet, and his rotation carries the
// soldier model's own half turn (replay-actors.js `SOLDIER_YAW_FLIP`): the
// replay takes his heading as the yaw of `toView(q) * flip`, so the page's
// yaw `Y` is written as a pure yaw of `Y + pi` in the page frame.
//
// Cost: nothing runs between samples but a clock add; a sample walks the
// players and the hulls once and writes only what changed. Events are
// written when they happen, one short JSON line each. Lines are kept as
// strings in memory; a recording that outgrows MAX_CHARS stops sampling
// (the events still go in) and says so in the header-adjacent `note`.

import * as THREE from './vendor/three.module.js';
import { CHARACTER_HEIGHT } from './soldier-pose.js';

/** The format's own sample rate (bf42plus `recordReplays`, README section 9). */
export const RECORD_HZ = 10;
const PERIOD = 1 / RECORD_HZ;
/** The header's `plus`: the page, not the DLL, wrote this file. */
export const RECORDER_NAME = 'page-round-recorder';
/** Characters kept before sampling stops: about 300 MB of UTF-16 at most. */
export const MAX_CHARS = 150e6;

// ScoreMsg ids (replay-recording.js `SCORE`).
const SCORE_KILL = 3;
const SCORE_DEATH = 4;
const SCORE_TEAMKILL = 6;
const SCORE_SPAWNED = 7;
// GameStatus (replay-recording.js `GAME_STATUS`).
const STATUS_PLAYING = 1;
const STATUS_ROUND_OVER = 2;
const STATUS_PREGAME = 3;

/** The animation states `st` names (`anim`): the engine's own names, which
 *  remote-gait.js `recordedGait` plays and replay-recording.js `bodyAt`
 *  reads the stance from (0x20 crouching, 0x40 lying). */
const ANIM = [
  [0, 'Lb_Stand', 0],
  [1, 'Lb_WalkForward', 0],
  [2, 'Lb_RunForward', 0],
  [3, 'Lb_Crouch', 0x20],
  [4, 'Lb_CrouchForward', 0x20],
  [5, 'Lb_Lie', 0x40],
  [6, 'Lb_LieForward', 0x40],
  [7, 'Ub_Stand', 0],
];
const UPPER_IDLE = 7;
/** Metres a second over which a man is walking, and running. */
const WALK_SPEED = 0.4;
const RUN_SPEED = 3.2;

/** What a sample must move before it is written again. */
const MOVE_EPS = 0.01;
const TURN_EPS = 0.0005;

const r2 = v => Math.round(v * 100) / 100;
const r4 = v => Math.round(v * 10000) / 10000;

/** The page frame's quaternion for a pure yaw `yaw`, as BF1942's. */
function soldierQuaternion(yaw, out) {
  const half = (yaw + Math.PI) / 2;
  // Page: (0, sin, 0, cos); BF1942: x and y negated.
  out[0] = 0; out[1] = -Math.sin(half); out[2] = 0; out[3] = Math.cos(half);
  return out;
}

/** `replay_<yyyymmdd-hhmmss>.ndjson`, the bf42plus file name, for `date`. */
export function replayFileName(date = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `replay_${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}`
    + `-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}.ndjson`;
}

/**
 * Built once by the page. `page` hands in, as getters or functions:
 *   round()               the page's own round (round-state.js), or null
 *   recording()           whether this frame is the page's own offline play
 *                         (not a replay, not a room)
 *   world()               the World (world.js)
 *   levelPath()           `bf1942/levels/<Level>/`
 *   modeFile()            `<gameplayMode>.con`
 *   players()             `[{ id, name, team, ai, kit }]`, the human first
 *   soldierTemplate(team) the side's soldier template on this level
 *   armorOf(id)           a player's soldier Armor (a new one each life)
 *   hulls()               `[{ node, template }]`: every hull the level stood up
 *   hullDamage(node)      its DamageableVehicle, or null
 *   hullActive(node)      whether it stands in the world now (not removed)
 *   hullPose(node)        the world's `{ x, y, z, q }` of it (world-snapshot.js
 *                         `vehiclePose`), or null to read the node
 *   seatOf(id)            `{ root, seat }` of the hull he sits in, or null
 *   controlPoints()       the level's points: `{ name, team, position }`
 *   tickets()             `{ 1, 2 }` as the HUD counts them
 *   firerOf(group)        the page player id who fired a gun group, or null
 */
export function createRoundRecorder(page) {
  const rec = {
    lines: [], chars: 0, t: 0, round: null, ended: true, full: false,
    nextSample: 0, nextId: 1, savedAs: null,
  };
  /** page player id -> { pid, team, name, life, seated, lastP: [] } */
  let players = new Map();
  /** hull node -> { nid, tmpl, last, hp, dead, gone } */
  let hulls = new Map();
  /** control point name -> { id, team } */
  let points = new Map();
  let lastTickets = null;
  let nextPid = 1;
  const _q = [0, 0, 0, 1];

  function write(obj) {
    const line = JSON.stringify(obj);
    rec.lines.push(line);
    rec.chars += line.length + 1;
  }
  const t3 = () => Math.round(rec.t * 1000) / 1000;
  const event = (e, fields) => write({ k: 'e', t: t3(), e, ...fields });

  function begin(round) {
    rec.lines = [];
    rec.chars = 0;
    rec.t = 0;
    rec.round = round;
    rec.ended = false;
    rec.full = false;
    rec.nextSample = 0;
    rec.nextId = 1;
    rec.savedAs = null;
    players = new Map();
    hulls = new Map();
    points = new Map();
    lastTickets = null;
    nextPid = 1;
    const now = new Date();
    const p = n => String(n).padStart(2, '0');
    write({ k: 'h', t: 0, v: 5, plus: RECORDER_NAME, hz: RECORD_HZ,
            start: `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} `
              + `${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}` });
    event('setLevel', { level: page.levelPath(), mode: page.modeFile() });
    event('serverName', { name: 'Offline round' });
    event('gameStatus', { status: STATUS_PREGAME });
    event('gameStatus', { status: STATUS_PLAYING });
    write({ k: 'anim', t: 0, states: ANIM });
  }

  /** The integer id a page player has in the file (the page's local id is a string). */
  function playerOf(id, info = null) {
    let p = players.get(id);
    if (!p) {
      p = { pid: nextPid++, team: info?.team ?? 0, name: info?.name ?? `player ${nextPid}`, life: null,
            seated: null, local: !!info?.local };
      players.set(id, p);
      event('createPlayer', { pid: p.pid, name: p.name, team: p.team, ai: info?.ai ? 1 : 0 });
      if (p.local) write({ k: 'roster', t: t3(), p: [[p.pid, p.team, 0, p.name, 1]] });
    }
    return p;
  }

  /** A new soldier life for `p`, his `armor` the life's own. */
  function spawnSoldier(p, info, armor, soldier) {
    endSoldier(p);
    const nid = rec.nextId++;
    const kitNid = rec.nextId++;
    const tmpl = page.soldierTemplate(p.team) || 'Soldier';
    const kit = info.kit || '';
    p.life = { nid, armor, lastHp: null, lastSample: null, lastBody: null, at: null, atT: 0 };
    event('createObject', { netId: nid, tmpl, pos: [r2(soldier.x), r2(soldier.y), r2(-soldier.z)], rot: [0, 0, 0] });
    write({ k: 'o', t: t3(), id: nid, tmpl, team: p.team, maxhp: armor?.maxHitPoints ?? 0, crit: 0 });
    if (kit) {
      event('createObject', { netId: kitNid, tmpl: kit });
      event('pickupKit', { pid: p.pid, netId: kitNid });
    }
    event('control', { pid: p.pid, netId: nid });
    event('score', { pid: p.pid, kind: SCORE_SPAWNED });
  }

  /** His body leaves the world: the next life replaces it. */
  function endSoldier(p) {
    if (!p.life) return;
    event('destroyObject', { netId: p.life.nid });
    p.life = null;
  }

  function sampleSoldiers(entries, stances, hp, control) {
    const world = page.world();
    const seen = new Set();
    for (const info of page.players()) {
      seen.add(info.id);
      const p = playerOf(info.id, info);
      if ((info.team === 1 || info.team === 2) && info.team !== p.team) {
        p.team = info.team;
        event('setTeam', { pid: p.pid, team: p.team });
      }
      const wp = world?.players?.get(info.id) ?? null;
      const soldier = wp?.soldier ?? null;
      const armor = page.armorOf(info.id);
      // A fresh Armor is a fresh soldier: every spawn hands one out.
      if (armor && !armor.destroyed && soldier && armor !== p.life?.armor) spawnSoldier(p, info, armor, soldier);
      const life = p.life;
      if (!life) continue;
      // Seated: the hull carries him; the record says which seat.
      const seat = page.seatOf(info.id);
      const root = seat ? hulls.get(seat.root) : null;
      const seatKey = root ? `${root.nid}:${seat.seat}` : null;
      if (seatKey !== p.seated) {
        if (root) event('enterVehicle', { pid: p.pid, netId: root.nid });
        else if (p.seated) event('exitVehicle', { pid: p.pid });
        p.seated = seatKey;
        control.push(root ? [p.pid, p.team, root.nid, root.nid, seat.seat, 0] : [p.pid, p.team, life.nid, -1, 0, 0]);
      }
      const hpNow = armor ? Math.max(0, Math.round(armor.hitPoints * 10) / 10) : null;
      if (hpNow !== null && hpNow !== life.lastHp) {
        life.lastHp = hpNow;
        hp.push([life.nid, hpNow, -1]);
      }
      if (root || !soldier || armor?.destroyed) continue;
      const x = soldier.x, y = soldier.y + CHARACTER_HEIGHT, z = -soldier.z;
      soldierQuaternion(soldier.yaw ?? 0, _q);
      const last = life.lastSample;
      if (!last || Math.abs(last[0] - x) > MOVE_EPS || Math.abs(last[1] - y) > MOVE_EPS
          || Math.abs(last[2] - z) > MOVE_EPS || Math.abs(last[3] - _q[1]) > TURN_EPS
          || Math.abs(last[4] - _q[3]) > TURN_EPS) {
        life.lastSample = [x, y, z, _q[1], _q[3]];
        entries.push([life.nid, r2(x), r2(y), r2(z), 0, r4(_q[1]), 0, r4(_q[3])]);
      }
      // The body: stance from the soldier, gait from his speed since the last sample.
      const speed = life.at ? Math.hypot(x - life.at[0], z - life.at[2]) / Math.max(1e-3, rec.t - life.atT) : 0;
      life.at = [x, y, z];
      life.atT = rec.t;
      const stance = soldier.stance;
      const lower = stance === 'prone' ? (speed > WALK_SPEED * 0.5 ? 6 : 5)
        : stance === 'crouch' ? (speed > WALK_SPEED ? 4 : 3)
          : speed > RUN_SPEED ? 2 : speed > WALK_SPEED ? 1 : 0;
      if (lower !== life.lastBody) {
        life.lastBody = lower;
        stances.push([life.nid, lower, UPPER_IDLE, 0, 0, 0, 0]);
      }
    }
    // A player gone from the page (a bot taken off) leaves.
    for (const [id, p] of players) {
      if (seen.has(id) || p.left) continue;
      endSoldier(p);
      p.left = true;
      event('destroyPlayer', { pid: p.pid });
    }
  }

  function sampleHulls(entries, hp) {
    for (const { node, template } of page.hulls()) {
      let h = hulls.get(node);
      const damage = page.hullDamage(node);
      const active = page.hullActive(node);
      const hpNow = damage ? Math.max(0, Math.round(damage.armor.hitPoints * 10) / 10) : null;
      // A wreck the world has cleared ends its life; the hull standing again
      // whole is the next one, on a new id (README section 12).
      if (h && (!active || (h.dead && hpNow !== null && hpNow > 0 && !damage.destroyed))) {
        event('destroyObject', { netId: h.nid });
        hulls.delete(node);
        h = null;
      }
      if (!active) continue;
      if (!h) {
        h = { nid: rec.nextId++, tmpl: template, last: null, hp: null, dead: false };
        hulls.set(node, h);
        event('createObject', { netId: h.nid, tmpl: template });
        write({ k: 'o', t: t3(), id: h.nid, tmpl: template, team: 0,
                maxhp: damage?.armor.maxHitPoints ?? 0, crit: damage?.criticalDamage ?? 0 });
      }
      if (hpNow !== null && hpNow !== h.hp) {
        h.hp = hpNow;
        hp.push([h.nid, hpNow, -1]);
        if (hpNow <= 0) h.dead = true;
      }
      // The world's own pose of the hull (a driven one's drive, a parked
      // one's body): the spawner node stays where the level stood it.
      const pose = page.hullPose?.(node);
      let x, y, z, qx, qy, qz, qw;
      if (pose && Math.hypot(pose.q[0], pose.q[1], pose.q[2], pose.q[3]) > 0.5) {
        x = pose.x; y = pose.y; z = -pose.z;
        qx = -pose.q[0]; qy = -pose.q[1]; qz = pose.q[2]; qw = pose.q[3];
      } else {
        node.getWorldPosition(_wp);
        node.getWorldQuaternion(_wq);
        x = _wp.x; y = _wp.y; z = -_wp.z;
        qx = -_wq.x; qy = -_wq.y; qz = _wq.z; qw = _wq.w;
      }
      const last = h.last;
      if (!last || Math.abs(last[0] - x) > MOVE_EPS || Math.abs(last[1] - y) > MOVE_EPS || Math.abs(last[2] - z) > MOVE_EPS
          || Math.abs(last[3] - qx) > TURN_EPS || Math.abs(last[4] - qy) > TURN_EPS
          || Math.abs(last[5] - qz) > TURN_EPS || Math.abs(last[6] - qw) > TURN_EPS) {
        h.last = [x, y, z, qx, qy, qz, qw];
        entries.push([h.nid, r2(x), r2(y), r2(z), r4(qx), r4(qy), r4(qz), r4(qw)]);
      }
    }
  }

  function samplePoints() {
    const list = page.controlPoints() ?? [];
    list.forEach((cp, i) => {
      if (!cp) return;
      const name = cp.name ?? `point ${i}`;
      const team = cp.team === 1 || cp.team === 2 ? cp.team : 0;
      const known = points.get(name);
      if (!known) {
        const id = 1000000 + i;
        points.set(name, { id, team });
        const pos = cp.position ?? cp.pos ?? null;
        write({ k: 'cp', t: t3(), id, team, name,
                ...(Array.isArray(pos) ? { pos: [r2(pos[0]), r2(pos[1]), r2(-pos[2])] } : {}) });
      } else if (known.team !== team) {
        known.team = team;
        write({ k: 'cp', t: t3(), id: known.id, team });
      }
    });
  }

  function sampleTickets() {
    const tk = page.tickets();
    if (!tk) return;
    const v = [Math.max(0, Math.trunc(Number(tk[1]) || 0)), Math.max(0, Math.trunc(Number(tk[2]) || 0))];
    if (lastTickets && lastTickets[0] === v[0] && lastTickets[1] === v[1]) return;
    lastTickets = v;
    write({ k: 'tk', t: t3(), v });
  }

  function sample() {
    const entries = [];
    const stances = [];
    const hp = [];
    const control = [];
    // Hulls first: a seat names its hull's id.
    sampleHulls(entries, hp);
    sampleSoldiers(entries, stances, hp, control);
    samplePoints();
    sampleTickets();
    const t = t3();
    if (control.length) write({ k: 'p', t, p: control });
    if (entries.length) write({ k: 's', t, o: entries });
    if (hp.length) write({ k: 'a', t, a: hp });
    if (stances.length) write({ k: 'st', t, o: stances });
  }

  function finish(round) {
    if (rec.ended) return;
    sample();
    const winner = round?.winner === 1 || round?.winner === 2 ? round.winner : 0;
    event('gameStatus', { status: STATUS_ROUND_OVER, winner,
                          victory: Number.isInteger(round?.victoryType) ? round.victoryType : 0 });
    write({ k: 'end', t: t3() });
    rec.ended = true;
  }

  const recorder = {
    /**
     * One frame, after the round's own tick and before the end screen's:
     * `dt` is the simulated seconds this frame's world ticks covered. A new
     * round object begins a new recording; the edge into EndGame closes it,
     * before the end screen clears the field.
     */
    tick(dt) {
      const round = page.round();
      if (!page.recording() || !round) return;
      if (round !== rec.round || (rec.ended && round.status === 'playing')) begin(round);
      if (rec.ended) return;
      rec.t += dt;
      if (round.status === 'endGame' || round.over) {
        finish(round);
        return;
      }
      if (rec.t + 1e-6 < rec.nextSample) return;
      rec.nextSample = rec.t + PERIOD - ((rec.t - rec.nextSample) % PERIOD + PERIOD) % PERIOD;
      if (rec.chars > MAX_CHARS) {
        if (!rec.full) write({ k: 'note', t: t3(), text: 'recording full: sampling stopped' });
        rec.full = true;
        sampleTickets();
        return;
      }
      sample();
    },

    /** A soldier died: `killer` the page id of whoever killed him (null for
     *  nobody), `weapon` what with. */
    death(victimId, killerId = null, weapon = null) {
      if (rec.ended || !page.recording()) return;
      const victim = players.get(victimId);
      if (!victim) return;
      if (victim.life?.lastHp !== 0 && victim.life) {
        victim.life.lastHp = 0;
        write({ k: 'a', t: t3(), a: [[victim.life.nid, 0, -1]] });
      }
      const killer = killerId != null && killerId !== victimId ? players.get(killerId) : null;
      if (!killer) {
        event('score', { pid: victim.pid, kind: SCORE_DEATH });
        return;
      }
      const tk = killer.team !== 0 && killer.team === victim.team;
      event('score', { pid: killer.pid, kind: tk ? SCORE_TEAMKILL : SCORE_KILL, victim: victim.pid,
                       ...(weapon && !tk ? { weaponName: String(weapon) } : {}) });
      if (tk) event('score', { pid: victim.pid, kind: SCORE_DEATH });
    },

    /** A round left a gun: `id` the page id of the firer, `weapon` the
     *  FireArms template, `pos`/`dir` the page frame's muzzle and line. */
    fired(id, weapon, pos, dir) {
      if (rec.ended || rec.full || !page.recording()) return;
      const p = players.get(id);
      if (!p) return;
      const seat = p.seated ? Number(p.seated.split(':')[0]) : null;
      const root = seat ?? p.life?.nid ?? null;
      if (root == null) return;
      const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      write({ k: 'f', t: t3(), id: root, pid: p.pid, w: String(weapon || ''),
              p: [r2(pos[0]), r2(pos[1]), r2(-pos[2])],
              d: [r4(dir[0] / len), r4(dir[1] / len), r4(-dir[2] / len)],
              ...(p.local ? { local: 1 } : {}) });
    },

    /** A pull of a page gun group (gunfire.js `onFired`): a hull's gun or
     *  the human's weapon, `id` the page player who fired it. The line is
     *  the group's aim ray where it has one, else the first muzzle's -Z (the
     *  page's barrel axis, round-launch.js `muzzleVelocity`). */
    groupFired(id, group) {
      if (rec.ended || rec.full || !page.recording() || !group) return;
      const muzzle = group.muzzles?.[0] ?? group.node;
      const ray = group.aimRay?.(muzzle);
      if (ray) {
        recorder.fired(id, weaponOf(group), [ray.origin.x, ray.origin.y, ray.origin.z], [ray.dir.x, ray.dir.y, ray.dir.z]);
        return;
      }
      if (!muzzle?.getWorldPosition) return;
      muzzle.getWorldPosition(_wp);
      muzzle.getWorldQuaternion(_wq);
      _wd.set(0, 0, -1).applyQuaternion(_wq);
      recorder.fired(id, weaponOf(group), [_wp.x, _wp.y, _wp.z], [_wd.x, _wd.y, _wd.z]);
    },

    /** A bot's pull (the referee's `onShot`): along his aim. */
    botFired(bot, opts = null) {
      if (rec.ended || rec.full || !page.recording() || !bot?.aimRay) return;
      const ray = bot.aimRay();
      if (!ray?.origin || !ray?.dir) return;
      const weapon = opts?.thrown ? (bot._throwRound?.weapon ?? bot.weaponAi?.name) : bot.weaponAi?.name;
      recorder.fired(bot.playerId, weapon ?? bot.kitPrimary ?? '', ray.origin, ray.dir);
    },

    /** A line the chat box showed, as it showed it (`name: text`). */
    chat(text, team = 0, id = null) {
      if (rec.ended || !page.recording()) return;
      const p = id != null ? players.get(id) : null;
      write({ k: 'chat', t: t3(), pid: p?.pid ?? -1, team, text: String(text) });
    },

    /** Whether there is a round on file to save. */
    hasRecording: () => rec.lines.length > 1,
    /** The recording as ndjson. */
    text: () => `${rec.lines.join('\n')}\n`,
    /** Download it. Returns the file name. */
    save() {
      if (!recorder.hasRecording()) return null;
      const name = rec.savedAs ?? replayFileName();
      rec.savedAs = name;
      const blob = new Blob([recorder.text()], { type: 'application/x-ndjson' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      return name;
    },
    /** For the test hooks. */
    state: () => ({ t: rec.t, lines: rec.lines.length, chars: rec.chars, ended: rec.ended, full: rec.full,
                    players: players.size, hulls: hulls.size, points: points.size }),
  };
  return recorder;
}

/** Scratch for a hull's or a muzzle's world transform. */
const _wq = new THREE.Quaternion();
const _wp = new THREE.Vector3();
const _wd = new THREE.Vector3();

/** A gun group's FireArms template: the hand weapon's name, else its node's
 *  (a hull's gun is a node of the model named for its template). */
function weaponOf(group) {
  return String(group.weapon ?? group.node?.userData?.name ?? group.node?.name ?? '').replace(/_\d+$/, '');
}
