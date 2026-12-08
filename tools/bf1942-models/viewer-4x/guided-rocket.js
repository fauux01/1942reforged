// The Wasserfall's guided rocket (features/wasserfall-guided-rocket): a
// round that is a vehicle, which its firer flies.
//
// The engine (lnxded, read for this feature):
//
// - `FireArms::fireBarrel` 0x0828aba0 branches on the projectile template's
//   kind. A PlayerControlObject (0x0828b61d, gated at 0x0828b205) is not
//   launched as a round: the game server spawns the template at the muzzle
//   (`GameServer` vtable +0x50 `spawnObject`), notes the launcher on the
//   firing player (`BFPlayer+0x6c`, the time at `+0x98`) and enters him into
//   the new object (vtable +0x6c `enterVehicle`). The launcher's `velocity
//   45` is the rocket's speed off the rail.
// - Leaving the rocket (vtable +0x70 `exitVehicle`) puts him back in the
//   launcher noted at `+0x6c`, not on foot.
// - `destroyOnExit 1` (the rocket's PCO template `+0x191`, read in
//   `PlayerControlObject::exit` 0x08317f2d) gives the object `1e10` damage
//   as he leaves.
// - `destroyVehicleWhenNoAmmo 1` (the warhead's FireArms template `+0x1ed`,
//   read in `fireFinished` 0x0828853d) gives it the same once the warhead's
//   magazine is spent: alt fire throws the 25 fragment rounds and the rocket
//   goes with them.
// - `delayToUse 1` on the warhead is read by nothing but the console in
//   either binary (tests/test_weapon_words.py), so the warhead is live at
//   once.
//
// - Shot down or flown into the ground: `_giveDamage` puts every occupant out
//   (`exitAndPlaceCameraIfApplicable` -> `exitVehicle`) before it kills a man
//   still inside (ledger CAM-4), so the pilot goes back to the launcher alive.
//
// Local player only. A bot's pull, a room's and a replay's fly the plain
// shell the template also is (`round-launch.js` `fireRound`).

import * as THREE from './vendor/three.module.js';
import { barrelLaunch } from './round-launch.js';

/** `1e10`, what `destroyOnExit` and `destroyVehicleWhenNoAmmo` give. */
const LETHAL = 1e10;

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);
const _fwd = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** The warhead: the rocket's FireArms that blows it up when spent. */
export function warheadOf(rocket) {
  let found = null;
  rocket?.traverse?.(obj => {
    if (!found && obj.userData?.fireArms?.destroyVehicleWhenNoAmmo) found = obj;
  });
  return found;
}

/**
 * `page`: `LOCAL_PLAYER`, `guns` (`groups`), `collider` (`passThrough`, `ownersNear`,
 * `statics.ownerOf`),
 * `vehicles` (`firerOf`), `occupancy`, `aircraft`,
 * `soldierDead`, `roomJoined`, `enterVehicle(entry)`, `exitSeat()` (the
 * plain one), `standVehicle(template, matrix)`, `damageOf(node)`,
 * `fireStateFor(node)`.
 */
export function createGuidedRocket(page) {
  /** The launch waiting for the next frame's seat swap. */
  let pending = null;
  /** `{ rocket, launcher, seatId, warhead }` while he flies one. */
  let flight = null;
  const log = [];
  /** `{ owner, rocket, launcher }` while a rocket is let through what it was
   *  stood overlapping. */
  let passing = null;

  function ownerOf(node) {
    return node ? (page.collider?.statics?.ownerOf?.(node) ?? -1) : -1;
  }

  /** The pass-through ends once the rocket is clear of its launcher (both
   *  hulls' cull radii apart) or gone. */
  function stepPass() {
    if (!passing) return;
    const { owner, rocket, launcher } = passing;
    const armor = page.damageOf?.(rocket);
    let clear = !armor || armor.destroyed;
    if (!clear) {
      rocket.getWorldPosition(_a);
      launcher.getWorldPosition(_b);
      const reach = (rocket.userData?.cullRadius ?? 10) + (launcher.userData?.cullRadius ?? 10);
      clear = _a.distanceTo(_b) > reach;
    }
    if (clear) {
      page.collider?.passThrough?.(owner, null);
      passing = null;
    }
  }

  function note(what) {
    log.push(what);
    if (log.length > 20) log.shift();
  }

  function destroy(rocket) {
    const armor = page.damageOf?.(rocket);
    if (!armor || armor.destroyed) return;
    // His own rocket: the blast's kills are his (`hullDeathBlast` reads the
    // last hit).
    armor.damage(LETHAL, page.LOCAL_PLAYER, { weapon: rocket.userData?.control ?? 'WasserfallRocket', splash: true });
  }

  /** Back in the launcher seat he fired from, while it stands. */
  function backToLauncher(f) {
    const armor = page.damageOf?.(f.launcher);
    if (!f.launcher || armor?.destroyed || page.soldierDead) return false;
    page.enterVehicle({ vehicle: f.launcher, seatId: f.seatId });
    return page.occupancy?.root === f.launcher;
  }

  /** The rocket's guns keep him as their firer once he has left the seat:
   *  a hit is credited to whoever `firerOf` finds when it lands
   *  (`vehicle-hits.js` `roundFirer`), and the warhead's rounds fly on for
   *  up to 1.5 s after the rocket is gone. */
  function stampFirer(rocketNode) {
    for (const group of page.guns?.groups ?? []) {
      for (let n = group.node; n; n = n.parent) {
        if (n === rocketNode) { group.firer = page.LOCAL_PLAYER; break; }
      }
    }
  }

  /** He leaves the rocket, whichever way: back to the launcher, the rocket
   *  destroyed after him (`destroyOnExit`). */
  function end(why) {
    const f = flight;
    if (!f) return;
    flight = null;
    stampFirer(f.rocket);
    const home = page.occupancy?.root === f.rocket ? backToLauncher(f) : false;
    note(`${why}: ${home ? 'back in the launcher' : 'not returned'}`);
    destroy(f.rocket);
  }

  const rocket = {};

  /** `guns.onVehicleRound`: the launcher's pull. True when the rocket stood
   *  and the plain round is not to fly. */
  rocket.onVehicleRound = (group, muzzle, barrel, spec) => {
    if (page.roomJoined || group?.replay || pending || flight) return false;
    if (page.vehicles?.firerOf?.(group) !== page.LOCAL_PLAYER) return false;
    const occ = page.occupancy;
    if (!occ?.root) return false;
    barrelLaunch(muzzle, group.stats?.projectilePosition, _pos, _quat);
    const matrix = new THREE.Matrix4().compose(_pos, _quat, _one);
    const node = page.standVehicle?.(spec.template, matrix);
    if (!node) return false;
    // Off its own rail: the rocket passes through what it is stood
    // overlapping (the launcher, its bunker) until clear.
    const rocketOwner = ownerOf(node);
    if (rocketOwner >= 0) {
      const born = page.collider?.ownersNear?.(_pos.x, _pos.y, _pos.z, node.userData?.cullRadius ?? 5, rocketOwner)
        ?? new Set();
      const launcherOwner = ownerOf(occ.root);
      if (launcherOwner >= 0) born.add(launcherOwner);
      page.collider?.passThrough?.(rocketOwner, born);
    }
    pending = {
      rocket: node, launcher: occ.root, seatId: occ.activeSeatId ?? null, rocketOwner,
      speed: Number(group.stats?.velocity) || 0,
      dir: _fwd.set(0, 0, -1).applyQuaternion(_quat).clone(),
      pos: _pos.clone(), quat: _quat.clone(),
    };
    return true;
  };

  /** Once a frame. */
  rocket.tick = () => {
    stepPass();
    if (pending) {
      const p = pending;
      pending = null;
      if (p.rocketOwner >= 0) {
        if (passing) page.collider?.passThrough?.(passing.owner, null);
        passing = { owner: p.rocketOwner, rocket: p.rocket, launcher: p.launcher };
      }
      page.enterVehicle({ vehicle: p.rocket, seatId: null });
      if (page.occupancy?.root !== p.rocket) {
        note('the rocket refused him');
        destroy(p.rocket);
        return;
      }
      // Off the rail at the launcher's velocity, along the barrel. The drive
      // is built when the seat is taken; a pooled node's earlier flight
      // must not carry over.
      const drive = page.aircraft;
      if (drive?.state) {
        drive.state.position.copy(p.pos);
        drive.state.orientation.copy(p.quat);
        drive.state.velocity.copy(p.dir).multiplyScalar(p.speed);
        drive.state.angularVelocity.set(0, 0, 0);
      }
      // A pooled node's warhead is fresh for each launch.
      const warhead = warheadOf(p.rocket);
      const state = warhead ? page.fireStateFor?.(warhead) : null;
      state?.reset();
      flight = { rocket: p.rocket, launcher: p.launcher, seatId: p.seatId, warhead, state };
      note('launched');
      return;
    }
    const f = flight;
    if (!f) return;
    if (page.occupancy?.root !== f.rocket) {
      // Out some other way (a level change, a respawn): the rocket goes.
      flight = null;
      note('left the rocket');
      destroy(f.rocket);
      return;
    }
    // `destroyVehicleWhenNoAmmo`: the warhead's round is out.
    if (f.state && !f.state.unlimited && f.state.ammo <= 0) end('detonated');
  };

  /** E in the rocket: back to the launcher (`exitVehicle`). True when it
   *  was his rocket's exit. */
  rocket.exit = () => {
    if (!flight || page.occupancy?.root !== flight.rocket) return false;
    end('exit');
    return true;
  };

  /** The rocket is going down with him in it (shot down, flown into the
   *  ground): he is put out first and so returned, not killed (CAM-4). True when the
   *  hull was his rocket. */
  rocket.spareCrew = node => {
    if (!flight || flight.rocket !== node) return false;
    const f = flight;
    flight = null;
    stampFirer(f.rocket);
    const home = backToLauncher(f);
    note(`destroyed: ${home ? 'back in the launcher' : 'not returned'}`);
    return home;
  };

  rocket.reset = () => {
    if (passing) page.collider?.passThrough?.(passing.owner, null);
    pending = null; flight = null; passing = null;
  };

  rocket.state = () => ({
    pending: !!pending,
    flying: !!flight,
    rocket: flight?.rocket?.name ?? null,
    launcher: flight?.launcher?.name ?? null,
    warheadAmmo: flight?.state ? flight.state.ammo : null,
    passing: !!passing,
    log: [...log],
  });

  return rocket;
}
