// Drives `viewer-4x/guided-rocket.js`, `round-spawners.js` `standVehicle`,
// `level-statics.js` `roundSpawnEntries` and `world-collider.js`
// `passThrough` under node against a made-up page, and prints one JSON blob
// for `test_guided_rocket.py`. The launcher and rocket words are Secret
// Weapons' `Wasserfall.glb` and `WasserfallRocket.glb` as the exporter
// writes them (features/wasserfall-guided-rocket).

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installModuleHooks, viewerDir } from '../sim/env.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const viewer = viewerDir(path.join(HERE, '..', 'viewer-4x'));
installModuleHooks(viewer);
const imp = name => import(pathToFileURL(path.join(viewer, name)).href);
const THREE = await imp('vendor/three.module.js');
const { createGuidedRocket, warheadOf } = await imp('guided-rocket.js');
const { createRoundSpawners } = await imp('round-spawners.js');
const { roundSpawnEntries } = await imp('level-statics.js');
const { WorldCollider } = await imp('world-collider.js');
const { FireState } = await imp('fire-state.js');

const out = {};
const LOCAL = 7;

/** The launcher: its FireArms throws the rocket as a vehicle. */
function launcher() {
  const root = new THREE.Object3D();
  root.name = 'Wasserfall';
  const guns = new THREE.Object3D();
  guns.name = 'WasserfallFireArmsBundle';
  guns.userData.fireArms = {
    projectile: { template: 'WasserfallRocket', kind: 'shell', vehicle: true },
    magSize: 1, velocity: 45, reloadTime: 20, projectilePosition: [0, 1, 0],
  };
  const muzzle = new THREE.Object3D();
  guns.add(muzzle);
  root.add(guns);
  root.updateMatrixWorld(true);
  return { root, guns, muzzle };
}

/** A rocket: its warhead blows it up when spent. */
function rocketNode(name = 'WasserfallRocket') {
  const root = new THREE.Object3D();
  root.name = name;
  root.userData.control = 'WasserfallRocket';
  root.userData.cullRadius = 5;
  const warhead = new THREE.Object3D();
  warhead.name = 'WasserFallGuns';
  warhead.userData.fireArms = { magSize: 1, numOfMag: 1, destroyVehicleWhenNoAmmo: true };
  root.add(warhead);
  return root;
}

// The pool: a launcher's magazine's worth of its rocket.
{
  const { root } = launcher();
  out.entries = [...roundSpawnEntries(root)].map(([name, { n }]) => [name, n]);
}

// The pass-through: a body's candidates lose the owners it is let through.
{
  const owners = Int32Array.from([3, 4, 5]);
  const statics = {
    owners, ownerNodes: [],
    collectInBox(lx, ly, lz, hx, hy, hz, skip, bodies, step, cos, list) {
      let n = 0;
      for (let i = 0; i < owners.length; i++) if (owners[i] !== skip) list[n++] = i;
      return n;
    },
    castAmong(list, count) { return count ? { owners: [...list.slice(0, count)].map(t => owners[t]) } : null; },
  };
  const world = new WorldCollider({ statics });
  const probe = world.staticProbe();
  const seen = () => { probe.near(0, 0, 0, 0, 1, 0, 1, 1, 9, -Infinity); return probe.cast(0, 0, 0, 0, 1, 0, 1)?.owners ?? []; };
  out.pass = { before: seen() };
  world.passThrough(9, world.ownersNear(0, 0, 0, 5, 3));
  out.pass.born = [...world.passOwners.get(9)].sort();
  out.pass.during = seen();
  world.passThrough(9, null);
  out.pass.after = seen();
}

/** The page: one parked rocket node, a launcher seat the human holds. */
function makePage({ firer = LOCAL } = {}) {
  const L = launcher();
  const nodes = [rocketNode('rocketA'), rocketNode('rocketB')];
  const records = nodes.map(baked => ({ round: true, template: 'WasserfallRocket', baked, live: new Set() }));
  const alive = new Set(nodes);
  const armor = new Map([L.root, ...nodes].map(n => [n, {
    hp: 10, destroyed: false, hits: [],
    damage(amount, by, how) { this.hits.push({ amount, by, how }); this.hp -= amount; if (this.hp <= 0) this.destroyed = true; },
  }]));
  const fireStates = new Map();
  const owners = [L.root, ...nodes];
  const passes = [];
  const page = {
    roomJoined: false, LOCAL_PLAYER: LOCAL, soldierDead: false,
    occupancy: { root: L.root, activeSeatId: 'seat0' },
    aircraft: null,
    vehicles: { firerOf: () => firer, stampTeam() {}, clearStamp() {} },
    collider: {
      statics: { ownerOf: n => owners.indexOf(n) },
      ownersNear: () => new Set([42]),
      passThrough: (owner, set) => passes.push([owner, set ? [...set].sort() : null]),
    },
    vehiclePads: {
      roundRecords: records,
      takeRoundNode: (t, busy) => records.find(r => !r.live.size && !busy?.(r.baked)) ?? null,
      setRoundLive: (r, on) => { if (on) r.live.add(r.baked); else r.live.delete(r.baked); },
      retagCull() {},
    },
    wrecks: {
      padWorld: {
        alive: n => alive.has(n), destroyed: n => !!armor.get(n)?.destroyed,
        spawn: n => { armor.get(n).destroyed = false; armor.get(n).hp = 10; return true; },
        destroy() {},
      },
    },
    hullBodies: { standSpawnedObject: (n, m) => { n.matrix.copy(m); n.matrix.decompose(n.position, n.quaternion, n.scale); n.updateMatrixWorld(true); }, releaseSpawned() {} },
  };
  const spawners = createRoundSpawners(page);
  page.standVehicle = (t, m) => spawners.standVehicle(t, m);
  page.damageOf = n => armor.get(n);
  page.fireStateFor = n => {
    if (!fireStates.has(n)) fireStates.set(n, new FireState(n.userData.fireArms));
    return fireStates.get(n);
  };
  page.enterVehicle = ({ vehicle, seatId }) => {
    page.occupancy = { root: vehicle, activeSeatId: seatId };
    page.aircraft = vehicle === L.root ? null : {
      state: { position: new THREE.Vector3(9, 9, 9), orientation: new THREE.Quaternion(),
               velocity: new THREE.Vector3(1, 2, 3), angularVelocity: new THREE.Vector3(1, 1, 1) },
    };
  };
  const group = { node: L.guns, stats: L.guns.userData.fireArms };
  // The seat's gun groups as `guns.groups` holds them: the launcher's and
  // each rocket's warhead.
  page.guns = { groups: [group, ...nodes.map(n => ({ node: warheadOf(n), stats: {} }))] };
  const rocket = createGuidedRocket(page);
  return { page, L, nodes, records, alive, armor, spawners, rocket, group, passes };
}

// A bot's pull, a room's: the plain shell flies.
{
  const bot = makePage({ firer: 99 });
  out.botPull = bot.rocket.onVehicleRound(bot.group, bot.L.muzzle, 0, bot.L.guns.userData.fireArms.projectile);
  const room = makePage();
  room.page.roomJoined = true;
  out.roomPull = room.rocket.onVehicleRound(room.group, room.L.muzzle, 0, room.L.guns.userData.fireArms.projectile);
}

// The human's pull: the rocket stands at the muzzle, and next frame he is in it
// at 45 m/s up the rail, the warhead live at once.
{
  const t = makePage();
  const spec = t.L.guns.userData.fireArms.projectile;
  out.pull = t.rocket.onVehicleRound(t.group, t.L.muzzle, 0, spec);
  out.standing = t.records.map(r => r.live.size);
  out.stoodAt = t.nodes[0].position.toArray().map(v => +v.toFixed(3));
  out.passes = t.passes.slice();
  out.seatBefore = t.page.occupancy.root.name;
  t.rocket.tick();
  const st = t.page.aircraft.state;
  out.seatAfter = t.page.occupancy.root.name;
  out.drive = { position: st.position.toArray().map(v => +v.toFixed(3)),
                velocity: st.velocity.toArray().map(v => +v.toFixed(3)),
                spin: st.angularVelocity.toArray() };
  out.flight = t.rocket.state();
  out.warhead = warheadOf(t.nodes[0])?.name ?? null;
  // A second pull while he flies stands nothing.
  out.pullWhileFlying = t.rocket.onVehicleRound(t.group, t.L.muzzle, 0, spec);
  // Alt fire: the warhead's round is out; back in the launcher, then the rocket goes.
  t.page.fireStateFor(warheadOf(t.nodes[0])).ammo = 0;
  t.rocket.tick();
  out.detonate = {
    seat: t.page.occupancy.root.name, seatId: t.page.occupancy.activeSeatId,
    rocketHit: t.armor.get(t.nodes[0]).hits.map(h => [h.amount, h.by]),
    destroyed: t.armor.get(t.nodes[0]).destroyed,
    log: t.rocket.state().log,
    // Its rounds still in the air are his.
    firers: t.page.guns.groups.map(g => g.firer ?? null),
  };
  // Its wreck gone: the node is the pool's again.
  t.alive.delete(t.nodes[0]);
  t.spawners.tick(1 / 30);
  out.freed = t.records.map(r => r.live.size);
  // The rocket gone: the pass ends on the next frame.
  t.rocket.tick();
  out.passEnded = t.passes.slice(-1)[0];
}

// E in the rocket: back in the launcher, the rocket destroyed after him.
{
  const t = makePage();
  t.rocket.onVehicleRound(t.group, t.L.muzzle, 0, t.L.guns.userData.fireArms.projectile);
  t.rocket.tick();
  out.exit = { took: t.rocket.exit(), seat: t.page.occupancy.root.name,
               destroyed: t.armor.get(t.nodes[0]).destroyed, log: t.rocket.state().log };
  out.exitAgain = t.rocket.exit();
}

// Shot down with him in it: spared and back in the launcher.
{
  const t = makePage();
  t.rocket.onVehicleRound(t.group, t.L.muzzle, 0, t.L.guns.userData.fireArms.projectile);
  t.rocket.tick();
  out.crash = { other: t.rocket.spareCrew(t.L.root), spared: t.rocket.spareCrew(t.nodes[0]),
                seat: t.page.occupancy.root.name, log: t.rocket.state().log };
}

process.stdout.write(JSON.stringify(out));
