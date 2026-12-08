// Local mod (INVENTION): the scouts' bounding mines, the German S-mine and
// the others' copy of it (features/m91-sniper, "Bounding mines", 2026-11-17).
//
// Battlefield Vietnam's `BouncingBetty` is set off by its engine
// (`projectileType PTAntiVehicleAndPersonnel`), which this page does not run.
// Here a laid round whose projectile carries `proximity` (the page's asset
// step writes it) is watched every frame: once it has lain `arm` seconds and
// then nobody has been within `radius` metres of it (the man who laid it has
// stepped off), it is live, and ANY soldier on foot within `radius` sets it
// off: an enemy, a teammate, the man who laid it (the owner, 2026-11-17: "make
// it so the bouncing bombs can activate and kill yourself and friendlies
// too ... you don't instantly die right when you have laid the mine"). It
// is thrown straight up off the ground, its own flight carrying it `hop`
// metres (the S-mine's jump to waist height; "you gotta get it bouncy when
// activated", the owner), and bursts at the top with its own splash
// (`projectile-flight.js` `endRound`, a fuse's detonation: the grenade's
// explosion material against men, 10 m), the kill credited to whoever laid
// it. A man in a vehicle does not set it off.
//
// In a room, a remote player's mine is drawn on this page but is not this
// page's to set off (his page bills his rounds), so it is left alone.

import { endRound } from './projectile-flight.js';

/** The page's gravity (m/s^2) when a round's body does not carry its own. */
const GRAVITY = 14.73;

/**
 * `ctx`: `guns` (the page's GunFire), `world` (its players and armour, read
 * live), `inRoom` (a room: only this page's own mines are watched).
 */
export function createBoundingMines(ctx) {
  const stats = { armed: 0, triggered: 0, rise: 0 };   // rise: the last jump's height, m

  /** The first soldier on foot within `radius` of `at`, or null. */
  function soldierNear(world, at, radius) {
    if (!world?.players) return null;
    for (const [id, p] of world.players) {
      if (p.occupancy || p.vehicle) continue;
      if (world.armorOf?.(id)?.destroyed) continue;
      const s = p.soldier;
      if (!s || !Number.isFinite(s.x)) continue;
      const dx = s.x - at.x, dz = s.z - at.z, dy = s.y - at.y;
      if (dx * dx + dz * dz <= radius * radius && Math.abs(dy) < 2) return id;
    }
    return null;
  }

  return {
    stats,
    tick(dt) {
      const guns = ctx.guns;
      const world = ctx.world;
      if (!guns?.projectiles?.length || !(dt > 0)) return;
      let armed = 0;
      for (let i = guns.projectiles.length - 1; i >= 0; i--) {
        const shot = guns.projectiles[i];
        const prox = shot?.group?.stats?.projectile?.proximity;
        if (!prox) continue;
        if (shot.group.replay && ctx.inRoom?.()) continue;   // a remote's, his page's to set off
        if (shot._fuse != null) {
          // In the air: its own flight (`projectile-flight.js`), up and
          // slowing, then the burst at the top.
          shot._fuse -= dt;
          stats.rise = Math.max(stats.rise, shot.mesh.position.y - shot._from);
          if (shot._fuse <= 0) {
            stats.triggered++;
            endRound(guns, shot, i, true);
          }
          continue;
        }
        shot._lain = (shot._lain ?? 0) + dt;
        if (shot._lain < (prox.arm ?? 3)) continue;
        const near = soldierNear(world, shot.mesh.position, prox.radius ?? 1.6);
        // Live only once its ground has been clear: whoever stands on it as
        // it arms (the man who laid it, most often) steps off first.
        if (!shot._live) {
          if (near == null) shot._live = true;
          continue;
        }
        armed++;
        if (near == null) continue;
        // The jump: off its contact and straight up at the speed that carries
        // it `hop` metres, bursting as it gets there (v / g).
        const g = Math.abs(shot.body?.gravity) || GRAVITY;
        const up = Math.sqrt(2 * g * (prox.hop ?? 0.9));
        if (shot.body) {
          shot.body.resting = false;
          shot.body.contact = null;
          shot.body.latched = false;
          shot.body.stuck = null;
        }
        shot.resting = false;
        shot.stuck = null;
        shot.velocity?.set?.(0, up, 0);
        shot._fuse = up / g;
        shot._from = shot.mesh.position.y;
        stats.rise = 0;
        stats.jumps = (stats.jumps ?? 0) + 1;
      }
      stats.armed = armed;
    },
  };
}
