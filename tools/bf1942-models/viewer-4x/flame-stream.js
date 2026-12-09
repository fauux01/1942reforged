// Local mod (features/m2-flamethrower): the M2's stream as one continuous
// line of fire, not a bead a round.
//
// The gun fires ten gel rounds a second at 30 m/s, three metres apart. Each
// frame every round draws the stretch of stream between itself and the round
// fired after it (the newest, between it and the nozzle while the trigger is
// held), as a few slices at random points along that stretch
// (blast-fx.js `flameJet`), each aged by where it is. The count is set by
// the stretch's length, so the line is as dense at 3 m as at 30.
//
// A round the human fires leaves his eye, toward the crosshair; the stream
// starts at the nozzle he is drawn holding, runs out along the barrel, and
// bends onto the round's own flight over its first `join` seconds. Joined
// straight to the round instead, it left the gun at the eye line's angle
// (in the chase view, steeper than the gun points).
//
// Rounds fly on the sim's tick (30 Hz on the map), not the drawn frame, so
// whether a round is still in the air is told by the clock: one the flight
// has not stepped for `LIVE` s is gone. Told by drawn frames, every frame
// between two ticks lost the link and the stream fell apart into a ball a
// round.

import * as THREE from './vendor/three.module.js';
import { FLAME_JET } from './blast-tiers.js';

/** How many slices a stretch of `len` m draws over `dt` s, by a fraction's
 *  chance: as many as keep it covered for a slice's life, which is short
 *  while it is still streaks (`age`, its younger end, s off the nozzle). */
export function slicesFor(len, dt, age = 1, rand = Math.random) {
  const st = FLAME_JET.streak;
  const life = age < st.until ? (st.life[0] + st.life[1]) : FLAME_JET.slice;
  const want = len / FLAME_JET.spacing * dt / life * FLAME_JET.cover;
  const n = Math.floor(want);
  return Math.min(FLAME_JET.maxSlices, n + (rand() < want - n ? 1 : 0));
}

/**
 * `page`: `fx` (blast-fx.js), `muzzleOf(group)` (`[[x, y, z], dir]` or
 * null), `own(group)` (the human's), `lens` (flame-lens.js, or null),
 * `now()` (s; default the page's clock). `round(shot)` from the flight, each
 * step for each gel round.
 */
const LIVE = 0.12;
export function createFlameStream(page) {
  const newest = new WeakMap();   // group -> its newest round
  const now = page.now ?? (() => performance.now() / 1000);
  const _at = new THREE.Vector3(), _b = new THREE.Vector3(), _v = new THREE.Vector3();
  const alive = s => s && now() - s.flame.seen < LIVE;

  function round(shot) {
    const f = shot.flame, pos = shot.mesh.position, v = shot.velocity;
    if (!f.drawn) {
      const mz = page.muzzleOf(shot.group);
      f.from = mz ? new THREE.Vector3(mz[0][0], mz[0][1], mz[0][2]) : pos.clone();
      if (f.from.distanceToSquared(pos) > 36) f.from.copy(pos);
      // Out along the barrel at the round's speed; a barrel more than 60
      // degrees off the aim (a pose caught mid-move) takes the aim.
      f.speed = v.length();
      f.dir = v.clone().normalize();
      if (mz) {
        const d = new THREE.Vector3(mz[1][0], mz[1][1], mz[1][2]).normalize();
        if (d.dot(f.dir) > 0.5) f.dir.copy(d);
      }
      f.drawn = f.from.clone();
      f.lastAge = 0;
      f.own = !!page.own(shot.group);
      const prev = newest.get(shot.group);
      if (alive(prev)) prev.flame.newer = shot;
      // The fireball off the nozzle once a pull, not a ball a round.
      else page.fx.flameBurst(f.drawn.x, f.drawn.y, f.drawn.z, v.x, v.y, v.z);
      newest.set(shot.group, shot);
    }
    const dt = Math.max(0, shot.age - f.lastAge);
    const k = Math.min(1, shot.age / FLAME_JET.join), s = k * k * (3 - 2 * k);
    _at.copy(f.from).addScaledVector(f.dir, f.speed * shot.age).lerp(pos, s);
    _v.copy(f.dir).multiplyScalar(f.speed).lerp(v, s);
    // The stretch toward the nozzle: to the round fired after this one, or
    // for the newest, the nozzle itself while it is still pouring.
    let bAge = null;
    const nw = f.newer;
    if (alive(nw)) { _b.copy(nw.flame.drawn); bAge = nw.age; }
    else if (newest.get(shot.group) === shot && shot.age < FLAME_JET.pour) {
      const mz = page.muzzleOf(shot.group);
      if (mz) { _b.set(mz[0][0], mz[0][1], mz[0][2]); bAge = 0; }
    }
    if (bAge == null) { _b.copy(f.drawn); bAge = f.lastAge; }
    const len = _at.distanceTo(_b);
    const n = slicesFor(len, dt, Math.min(shot.age, bAge));
    for (let i = 0; i < n; i++) {
      const t = Math.random();
      page.fx.flameJet(_at.x + (_b.x - _at.x) * t, _at.y + (_b.y - _at.y) * t, _at.z + (_b.z - _at.z) * t,
        _v.x, _v.y, _v.z, shot.age + (bAge - shot.age) * t);
    }
    f.drawn.copy(_at);
    f.lastAge = shot.age;
    f.seen = now();
    // Its light out along the stream, once a round (ten a second), where it
    // is thickest: the muzzle's alone left the far half dark.
    if (!f.lit && shot.age > FLAME_JET.streak.until + 0.1) { f.lit = true; page.fx.glow?.(_at.x, _at.y + 0.3, _at.z, 1.2); }
    // The lens takes the stream's heart, a few metres out.
    if (f.own && shot.age > 0.06 && shot.age < 0.2) page.lens?.hot(_at);
  }

  return { round };
}
