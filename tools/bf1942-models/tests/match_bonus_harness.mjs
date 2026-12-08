// Pins the match's bonus points (viewer-4x/match-bonus.js, features/match-bonus)
// and the round's side of them (round-state.js `bonus`, `onScore`). Run by
// `tests/test_match_bonus.py`. One JSON object on stdout.

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const load = name => import(pathToFileURL(path.join(here, '..', 'viewer-4x', name)).href);
const { createMatchBonus, MATCH_BONUS } = await load('match-bonus.js');
const { createRoundState } = await load('round-state.js');

const out = {};

/** A world player record: on foot at `at`, or seated in `hull`. */
function man(team, at, { hull = null, chute = 'none' } = {}) {
  return { team, soldier: { x: at[0], y: at[1], z: at[2], chute: { state: chute } },
    armor: { destroyed: false }, occupancy: hull };
}
function hull(name, kind, at, driver = null) {
  const root = { name, userData: {}, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, at[0], at[1], at[2], 1] } };
  return { root, rootKind: kind, instance: { driver } };
}

/** A fresh bonus with its own world and a ledger of what it paid. */
function setup(players, { spotter = null } = {}) {
  const paid = [];
  const world = { players: new Map(Object.entries(players)) };
  const teams = Object.fromEntries(Object.entries(players).map(([id, p]) => [id, p.team]));
  const bonus = createMatchBonus({
    pay: (id, team, points, label) => { paid.push([id, label, points]); return true; },
    spotterOf: () => spotter,
    teamOf: id => teams[id] ?? 0,
  });
  bonus.tick(0, world);
  return { bonus, paid, world };
}
const kill = (b, killer, victim, extra = {}) => b.kill({ killer, victim, killerTeam: extra.kt ?? 1, victimTeam: extra.vt ?? 2, ...extra });

// Assists: a quarter of his health within ten seconds; the killer's own
// share, a smaller share and an old one pay nothing.
{
  const { bonus, paid } = setup({ a: man(1, [0, 0, 0]), b: man(1, [5, 0, 0]), c: man(1, [9, 0, 0]), v: man(2, [20, 0, 0]) });
  bonus.damage({ victim: 'v', attacker: 'a', lost: 30, max: 100, victimTeam: 2, attackerTeam: 1 });
  bonus.damage({ victim: 'v', attacker: 'c', lost: 10, max: 100, victimTeam: 2, attackerTeam: 1 });
  bonus.damage({ victim: 'v', attacker: 'b', lost: 60, max: 100, victimTeam: 2, attackerTeam: 1 });
  kill(bonus, 'b', 'v');
  out.assist = paid;
}
{
  const { bonus, paid, world } = setup({ a: man(1, [0, 0, 0]), b: man(1, [5, 0, 0]), v: man(2, [20, 0, 0]) });
  bonus.damage({ victim: 'v', attacker: 'a', lost: 50, max: 100, victimTeam: 2, attackerTeam: 1 });
  bonus.tick(11, world);
  kill(bonus, 'b', 'v');
  out.assistOld = paid;
}

// The spotter, unless he killed the man himself.
{
  const s1 = setup({ k: man(1, [0, 0, 0]), s: man(1, [3, 0, 0]), v: man(2, [30, 0, 0]) }, { spotter: 's' });
  kill(s1.bonus, 'k', 'v');
  const s2 = setup({ k: man(1, [0, 0, 0]), v: man(2, [30, 0, 0]) }, { spotter: 'k' });
  kill(s2.bonus, 'k', 'v');
  out.spot = { other: s1.paid, self: s2.paid };
}

// Long shots, measured from the last frame's places; not from a plane.
{
  const far = setup({ k: man(1, [0, 0, 0]), v: man(2, [540, 0, 0]) });
  kill(far.bonus, 'k', 'v');
  const near = setup({ k: man(1, [0, 0, 0]), v: man(2, [150, 0, 0]) });
  kill(near.bonus, 'k', 'v');
  const air = setup({ k: man(1, [0, 0, 0], { hull: hull('Spitfire', 'air', [0, 300, 0], 'k') }), v: man(2, [400, 0, 0]) });
  kill(air.bonus, 'k', 'v');
  const mile = setup({ k: man(1, [0, 0, 0]), v: man(2, [1200, 0, 0]) });
  kill(mile.bonus, 'k', 'v');
  out.longShot = { far: far.paid, near: near.paid, air: air.paid, mile: mile.paid };
}

// Streaks in one life, and a death that ends one.
{
  const { bonus, paid, world } = setup({ k: man(1, [0, 0, 0]), v: man(2, [10, 0, 0]) });
  for (let i = 0; i < 5; i++) { bonus.tick(10, world); kill(bonus, 'k', 'v'); }
  bonus.died('k');
  for (let i = 0; i < 4; i++) { bonus.tick(10, world); kill(bonus, 'k', 'v'); }
  out.streak = paid;
}

// Kills in quick succession.
{
  const { bonus, paid, world } = setup({ k: man(1, [0, 0, 0]), v: man(2, [10, 0, 0]) });
  kill(bonus, 'k', 'v'); bonus.tick(1, world);
  kill(bonus, 'k', 'v'); bonus.tick(2, world);
  kill(bonus, 'k', 'v'); bonus.tick(4, world);
  kill(bonus, 'k', 'v');
  out.multi = paid;
}

// Headshot, revenge, saviour, bail-out kill.
{
  const { bonus, paid, world } = setup({ k: man(1, [0, 0, 0]), v: man(2, [10, 0, 0]), f: man(1, [12, 0, 0]) });
  kill(bonus, 'k', 'v', { headshot: true });
  bonus.tick(10, world);
  kill(bonus, 'v', 'k', { kt: 2, vt: 1 });
  bonus.tick(10, world);
  bonus.damage({ victim: 'f', attacker: 'v', lost: 20, max: 100, victimTeam: 1, attackerTeam: 2 });
  bonus.tick(1, world);
  kill(bonus, 'k', 'v');
  out.skill = paid;
  const chute = setup({ k: man(1, [0, 60, 0], { chute: 'open' }), v: man(2, [10, 0, 0]) });
  kill(chute.bonus, 'k', 'v');
  out.bailOut = chute.paid;
}

// The ace: five planes from a plane, a crew of two counting once.
{
  const players = { k: man(1, [0, 300, 0], { hull: hull('Spitfire', 'air', [0, 300, 0], 'k') }) };
  for (let i = 0; i < 6; i++) players[`p${i}`] = man(2, [50, 300, 0], { hull: hull('Bf109', 'air', [50 + i, 300, 0], `p${i}`) });
  players.g = man(2, [50, 300, 0], { hull: players.p0.occupancy });
  const { bonus, paid, world } = setup(players);
  kill(bonus, 'k', 'p0'); kill(bonus, 'k', 'g');
  for (let i = 1; i < 6; i++) { bonus.tick(1, world); kill(bonus, 'k', `p${i}`); }
  out.ace = paid.filter(([, l]) => l === 'DOGFIGHT ACE');
}

// Armour on foot, once a hull; from another hull, nothing.
{
  const tank = hull('Sherman', 'ground', [30, 0, 0], 'd');
  const { bonus, paid } = setup({ k: man(1, [0, 0, 0]), d: man(2, [30, 0, 0], { hull: tank }), g: man(2, [30, 0, 0], { hull: tank }) });
  kill(bonus, 'k', 'd'); kill(bonus, 'k', 'g');
  const jeep = setup({ k: man(1, [0, 0, 0]), d: man(2, [30, 0, 0], { hull: hull('Willys', 'ground', [30, 0, 0], 'd') }) });
  kill(jeep.bonus, 'k', 'd');
  out.tankBuster = { tank: paid.filter(([, l]) => l === 'TANK BUSTER'), jeep: jeep.paid };
}

// The driver of the killer's hull.
{
  const jeep = hull('Willys', 'ground', [0, 0, 0], 'd');
  const { bonus, paid } = setup({ d: man(1, [0, 0, 0], { hull: jeep }), k: man(1, [0, 0, 0], { hull: jeep }), v: man(2, [20, 0, 0]) });
  kill(bonus, 'k', 'v');
  out.driver = paid;
}

// One bomb's men.
{
  const { bonus, paid, world } = setup({ k: man(1, [0, 0, 0]), v: man(2, [10, 0, 0]) });
  for (let i = 0; i < 3; i++) { kill(bonus, 'k', 'v', { splash: true, weapon: 'Bomb_250kg' }); bonus.tick(0.2, world); }
  out.bomb = paid.filter(([, l]) => l === 'BOMB RUN');
}

// Medic and engineer: one point for a man or a hull brought back to full,
// to whoever finishes it, if he gave a quarter of the bar himself.
{
  const { bonus, paid } = setup({ m: man(1, [0, 0, 0]), n: man(1, [0, 0, 0]) });
  for (let i = 0; i < 3; i++) bonus.support({ id: 'm', team: 1, kind: 'heal', target: 'p', share: 0.2 });
  bonus.support({ id: 'm', team: 1, kind: 'heal', target: 'p', share: 0.2, full: true });
  // Topped off: a tenth of the bar pays nothing.
  bonus.support({ id: 'n', team: 1, kind: 'heal', target: 'q', share: 0.1, full: true });
  // Himself: nothing.
  bonus.support({ id: 'm', team: 1, kind: 'heal', target: 'm', share: 0.9, full: true });
  // A hull, and a second full repair of it only after it was hurt again.
  const hullKey = {};
  bonus.support({ id: 'n', team: 1, kind: 'repair', target: hullKey, share: 0.3, full: true });
  bonus.support({ id: 'n', team: 1, kind: 'repair', target: hullKey, share: 0.05, full: true });
  out.support = paid;
}

// Distance: 5 km at the wheel, 3 km on foot, once each; a teleport is none.
{
  const car = hull('Willys', 'ground', [0, 0, 0], 'd');
  const players = { d: man(1, [0, 0, 0], { hull: car }), r: man(1, [0, 0, 0]) };
  const { bonus, paid, world } = setup(players);
  for (let i = 1; i <= 260; i++) {
    car.root.matrixWorld.elements[12] = i * 20;
    players.r.soldier.x = i * 12;
    bonus.tick(1, world);
  }
  players.r.soldier.x += 5000;
  bonus.tick(1, world);
  out.travel = paid;
}

// A team kill pays nothing at all.
{
  const { bonus, paid } = setup({ k: man(1, [0, 0, 0]), f: man(1, [600, 0, 0]) }, { spotter: 's' });
  kill(bonus, 'k', 'f', { vt: 1, headshot: true });
  out.friendly = paid;
}

// The round: a bonus on the player's score, never his side's; none after the end.
{
  const round = createRoundState({ tickets: { team1: 100, team2: 100 } });
  const seen = [];
  round.onScore = (id, key, value, label) => seen.push([id, key, value, label ?? null]);
  round.kill({ killer: 'k', killerTeam: 1, victim: 'v', victimTeam: 2 });
  const paidNow = round.bonus({ player: 'k', team: 1, points: 2, label: 'LONG SHOT 540 m' });
  const row = round.tally('k');
  out.round = { paid: paidNow, score: row.score, bonus: row.bonus, team: round.teams[1].score, seen };
  round.endRound(1);
  out.round.afterEnd = round.bonus({ player: 'k', team: 1, points: 2, label: 'X' });
  out.round.scoreAfter = round.tally('k').score;
}

out.config = { assist: MATCH_BONUS.assist, longShot: MATCH_BONUS.longShot };
console.log(JSON.stringify(out));
