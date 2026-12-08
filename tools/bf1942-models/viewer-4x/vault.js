// Local mod: the smart jump, a vault over low cover (features/modern-movement).
//
// The owner: "Can we try to get a smart jump over obstacles mechanic? there's
// ledges and sandbags I feel we should be able to jump over, or jolt."
//
// Retail's jump is the 6 m/s hop and nothing else (PHY-1): a man can get onto
// little more than a knee-high step with it. Here the local player's jump
// press, facing something between knee and chest high close in front, is a
// vault instead:
//
//   - thin cover (sandbags, a low wall, a fence), with the ground falling
//     away behind it: he goes over it and lands on the far side;
//   - a ledge or a deep block (a crate, a loading dock, a terrace): he
//     climbs onto its top.
//
// The move is scripted, like the ladder (`ladder-climb.js`): the body is
// carried along a curve that clears the top, and the ordinary step takes him
// back on the tick it ends. The probes are the collider's own segment cast
// (terrain and hulls). Anything they do not find clear is a plain jump, as
// before. The bots keep retail's jump; `?vault=0` takes the vault away.

export const VAULT = {
  on: typeof location !== 'undefined' && new URLSearchParams(location.search).get('vault') !== '0',
  /** Lowest top that is a vault rather than a step or a hop (m over the feet). */
  minTop: 0.42,
  /** Highest top he gets over or onto (m over the feet). */
  maxTop: 1.55,
  /** Furthest the obstacle's face may be (m, horizontal). */
  reach: 1.2,
  /** Heights the face is looked for at (m over the feet). */
  probeHeights: [0.35, 0.65, 0.95, 1.3],
  /** Head room he needs on top (m): a crouching man. */
  headroom: 1.15,
  /** Head room a top he climbs ONTO must leave him (m): a standing man.
   *  The vault leaves him standing; a sill under a window's lintel with only
   *  crouching room put him where he could not stand up again (2026-11-10:
   *  "when you try to jump out of windows, you get stuck"). */
  standRoom: 1.85,
  /** Clear height over the path he is carried along (m): a man hunched over
   *  the top, through an opening as low as this and no lower. */
  passRoom: 1.0,
  /** Thickest cover he vaults over rather than climbs onto (m). */
  overDepth: 1.0,
  /** How far past the far face he lands (m). */
  landBeyond: 0.55,
  /** Seconds: a base, and more for each metre of height. */
  time: 0.28,
  timePerMetre: 0.32,
  /** Deepest drop past the cover he vaults down (m below its top). */
  maxDrop: 3.0,
  /** How deep a top must be, flat, for him to climb onto it (m). */
  ontoDepth: 0.85,
  /** Forward speed he keeps after a vault over (m/s). */
  exitSpeed: 2.6,
};

export class VaultState {
  constructor() { this.reset(); }
  reset() {
    this.active = false;
    this.t = 0;
    this.duration = 0;
    // The path: waypoints the feet pass through, and each leg's share of
    // the time and how its height eases ('rise', 'flat', 'drop').
    this.points = [];
    this.legs = [];
    this.over = false;
    this.dir = [0, 0];
    // Why the last look found no vault (for the checks).
    this.why = '';
  }
}

const UP_NORMAL = 0.7;

/** The nearest solid along a segment, copied out of the collider's shared record. */
function castCopy(world, skip, ox, oy, oz, dx, dy, dz, dist) {
  const hit = world.cast(ox, oy, oz, dx, dy, dz, dist, skip);
  if (!hit || hit.kind === 'water') return null;
  return { t: hit.t, x: hit.x, y: hit.y, z: hit.z, ny: hit.ny ?? 1, kind: hit.kind };
}

/**
 * Look for a vault in front of `body` (a `SoldierBody`, feet at its
 * position) facing `yaw`; start it in `state` and return true when there is
 * one.
 */
export function vaultStart(state, body, yaw) {
  const world = body.world;
  const no = why => { state.why = why; return false; };
  if (!VAULT.on || !world?.cast || !body.grounded) return no('off');
  const skip = body.ignoreOwner ?? -1;
  const p = body.body.position;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);

  // The face: the nearest steep hit at any probe height.
  let face = Infinity;
  for (const h of VAULT.probeHeights) {
    const hit = castCopy(world, skip, p.x, p.y + h, p.z, fx, 0, fz, VAULT.reach);
    if (hit && hit.kind === 'object' && Math.abs(hit.ny) < 0.6 && hit.t < face) face = hit.t;
  }
  if (!Number.isFinite(face)) return no('no face');

  // Not a wall: clear over the vault's top line.
  if (castCopy(world, skip, p.x, p.y + VAULT.maxTop + 0.25, p.z, fx, 0, fz, face + 0.6)) return no('wall');

  // The top, just past the face.
  const into = face + 0.25;
  const tx = p.x + fx * into, tz = p.z + fz * into;
  const from = p.y + VAULT.maxTop + 0.2;
  const top = castCopy(world, skip, tx, from, tz, 0, -1, 0, VAULT.maxTop + 0.2);
  if (!top || top.ny < UP_NORMAL) return no('no top');
  const rise = top.y - p.y;
  if (rise < VAULT.minTop || rise > VAULT.maxTop) return no(`height ${rise.toFixed(2)}`);

  // The cover's highest point near its face: a rounded or sloping top (a
  // sandbag) stands higher at the edge than where it was measured.
  let peak = top.y;
  for (const d of [0.04, 0.12, 0.2]) {
    const h = castCopy(world, skip, p.x + fx * (face + d), from, p.z + fz * (face + d), 0, -1, 0, VAULT.maxTop + 0.2);
    if (h && h.y > peak) peak = h.y;
  }
  if (peak - p.y > VAULT.maxTop + 0.1) return no('too high');

  // Room for his head and shoulders over the top, from where he stands.
  if (castCopy(world, skip, p.x, peak + 0.35, p.z, fx, 0, fz, into + 0.5)) return no('blocked over the top');
  if (castCopy(world, skip, tx, top.y + 0.05, tz, 0, 1, 0, VAULT.headroom)) return no('no head room');

  // Over or onto: where the top ends (the far face) and what is behind it.
  let over = null;
  for (let d = 0.25; d <= VAULT.overDepth + 0.01; d += 0.25) {
    const x = p.x + fx * (face + d + 0.15), z = p.z + fz * (face + d + 0.15);
    const below = castCopy(world, skip, x, peak + 0.3, z, 0, -1, 0, rise + 2.5);
    if (below && below.y >= top.y - 0.35 && below.y > peak) peak = below.y;
    if (!below || below.y < top.y - 0.35) {
      // The far side: land a little past it, on whatever is there.
      const lx = p.x + fx * (face + d + VAULT.landBeyond), lz = p.z + fz * (face + d + VAULT.landBeyond);
      if (castCopy(world, skip, p.x, peak + 0.35, p.z, fx, 0, fz, face + d + VAULT.landBeyond + 0.3)) { state.why = 'far side blocked'; break; }
      const land = castCopy(world, skip, lx, peak + 0.3, lz, 0, -1, 0, VAULT.maxDrop + 0.6);
      if (!land || land.ny < UP_NORMAL || land.y > top.y - 0.2 || top.y - land.y > VAULT.maxDrop) { state.why = 'no landing'; break; }
      if (castCopy(world, skip, lx, land.y + 0.1, lz, 0, 1, 0, 1.6)) { state.why = 'no room to land'; break; }
      over = { x: lx, y: land.y, z: lz, far: face + d };
      break;
    }
  }

  // Onto: only a top he can stand on, flat and deep enough. A narrow or
  // rounded one he could not go over is a plain jump.
  if (!over) {
    for (const d of [0.45, VAULT.ontoDepth]) {
      const x = p.x + fx * (face + d), z = p.z + fz * (face + d);
      const under = castCopy(world, skip, x, top.y + 0.3, z, 0, -1, 0, 0.6);
      if (!under || under.ny < 0.85 || Math.abs(under.y - top.y) > 0.15) return no(state.why || 'top too narrow');
    }
    // ... and one he can stand up on where the climb leaves him, with room
    // for him, hunched, over the edge he is carried across (an eave or a
    // window's head over the edge).
    for (const d of [0.25, 0.45]) {
      const x = p.x + fx * (face + d), z = p.z + fz * (face + d);
      if (castCopy(world, skip, x, top.y + 0.05, z, 0, 1, 0, VAULT.standRoom)) return no('no room to stand on top');
    }
    if (castCopy(world, skip, p.x + fx * (face + 0.12), peak + 0.05, p.z + fz * (face + 0.12), 0, 1, 0, VAULT.passRoom)) return no('no room through');
  } else {
    // Over: room for him, hunched, the whole way across, not just at the
    // near edge (a window's lintel over its sill).
    for (const d of [0.12, (over.far - face) * 0.5, over.far - face + 0.05]) {
      const x = p.x + fx * (face + d), z = p.z + fz * (face + d);
      if (castCopy(world, skip, x, peak + 0.05, z, 0, 1, 0, VAULT.passRoom)) return no('no room through');
    }
  }

  state.why = '';
  state.active = true;
  state.t = 0;
  state.over = !!over;
  state.dir = [fx, fz];
  state.duration = VAULT.time + VAULT.timePerMetre * rise + (over ? 0.12 : 0);
  const at = (d, y) => [p.x + fx * d, y, p.z + fz * d];
  // Up to the near edge, clearing it by a hand's breadth; then across the
  // top and down the far side, or onto the top and still.
  const near = at(face + 0.12, peak + 0.14);
  if (over) {
    state.points = [[p.x, p.y, p.z], near, at(over.far + 0.05, peak + 0.1), [over.x, over.y, over.z]];
    state.legs = [{ share: 0.45, ease: 'rise' }, { share: 0.2, ease: 'flat' }, { share: 0.35, ease: 'drop' }];
  } else {
    state.points = [[p.x, p.y, p.z], near, at(face + 0.45, top.y + 0.02)];
    state.legs = [{ share: 0.7, ease: 'rise' }, { share: 0.3, ease: 'flat' }];
  }
  body.body.velocity.x = body.body.velocity.y = body.body.velocity.z = 0;
  return true;
}

/**
 * One tick of a vault: carry the body along the curve. Returns true while
 * the vault holds the body (the caller skips the ordinary step), false on the
 * tick it lets go.
 */
export function vaultTick(state, body, dt, dead = false) {
  if (!state.active) return false;
  if (dead) { state.reset(); return false; }
  state.t = Math.min(1, state.t + dt / state.duration);
  // The leg this moment is in, and how far along it.
  let start = 0, leg = state.legs.length - 1;
  for (let i = 0; i < state.legs.length; i++) {
    if (state.t <= start + state.legs[i].share || i === state.legs.length - 1) { leg = i; break; }
    start += state.legs[i].share;
  }
  const k = Math.min(1, Math.max(0, (state.t - start) / state.legs[leg].share));
  const a = state.points[leg], b = state.points[leg + 1];
  const ease = state.legs[leg].ease;
  // Quick off the ground and slowing at the top; falling faster as he drops.
  const ky = ease === 'rise' ? 1 - (1 - k) * (1 - k) : ease === 'drop' ? k * k : k;
  const point = body.body;
  point.previous.x = point.position.x;
  point.previous.y = point.position.y;
  point.previous.z = point.position.z;
  point.position.x = a[0] + (b[0] - a[0]) * k;
  point.position.y = a[1] + (b[1] - a[1]) * ky;
  point.position.z = a[2] + (b[2] - a[2]) * k;
  point.velocity.x = point.velocity.y = point.velocity.z = 0;
  body.lastCollisionHeight = point.position.y;
  body.grounded = false;
  if (state.t < 1) return true;
  // Let go: the ordinary step settles him this same tick. A vault over keeps
  // a little of the run.
  if (state.over) {
    point.velocity.x = state.dir[0] * VAULT.exitSpeed;
    point.velocity.z = state.dir[1] * VAULT.exitSpeed;
  }
  state.reset();
  return false;
}


/**
 * Local mod: the way out of a place he cannot even crouch in.
 *
 * A man wedged in a window frame, lying under its lintel, could neither stand
 * (`#applyStance` will not stand him up into a ceiling) nor crawl out past the
 * frame: stuck for good (2026-11-10). When the local player has pushed to move
 * for `UNSTICK.after` seconds, has gone nowhere, and has no room even to crouch
 * where he lies, he is put on the nearest floor he can stand on, in the way he
 * was facing if there is one: the lift out the engine's collision would have
 * given him (`soldier.js`, the eject note above `STAND_ROOM`).
 */
export const UNSTICK = {
  /** Seconds of going nowhere while pushing before he is moved. */
  after: 1.0,
  /** How far he may have moved in that time and still be stuck (m). */
  slack: 0.3,
  /** Rings searched for a floor, m out from his feet. */
  radii: [0.6, 1.0, 1.5, 2.0],
  /** How far above and below his feet a floor may be (m). */
  rise: 1.6, drop: 2.5,
  /** Room the floor must leave him: a standing man. */
  room: 1.85,
};

export class UnstickState {
  constructor() { this.t = 0; this.at = null; }
}

/**
 * One frame of the watch. `pushing` is whether he is asking to move,
 * `crouchRoom` the height he needs to crouch. Returns true on the frame it
 * moved him.
 */
export function unstickTick(state, body, dt, pushing, crouchRoom, yaw) {
  const world = body.world;
  if (!VAULT.on || !world?.cast) return false;
  const skip = body.ignoreOwner ?? -1;
  const p = body.body.position;
  if (!pushing || !castCopy(world, skip, p.x, p.y + 0.1, p.z, 0, 1, 0, crouchRoom)) {
    state.t = 0; state.at = null;
    return false;
  }
  if (!state.at || Math.hypot(p.x - state.at[0], p.z - state.at[2]) > UNSTICK.slack) {
    state.t = 0; state.at = [p.x, p.y, p.z];
    return false;
  }
  state.t += dt;
  if (state.t < UNSTICK.after) return false;
  state.t = 0; state.at = null;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  let best = null;
  for (const r of UNSTICK.radii) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const dx = Math.sin(a), dz = Math.cos(a);
      const x = p.x + dx * r, z = p.z + dz * r;
      const floor = castCopy(world, skip, x, p.y + UNSTICK.rise, z, 0, -1, 0, UNSTICK.rise + UNSTICK.drop);
      if (!floor || floor.ny < UP_NORMAL) continue;
      if (castCopy(world, skip, x, floor.y + 0.1, z, 0, 1, 0, UNSTICK.room)) continue;
      // Not inside something: a little room round him at the chest.
      let tight = false;
      for (const [ex, ez] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (castCopy(world, skip, x, floor.y + 1.0, z, ex, 0, ez, 0.32)) { tight = true; break; }
      }
      if (tight) continue;
      const score = r - 0.4 * (dx * fx + dz * fz);
      if (!best || score < best.score) best = { x, y: floor.y + 0.02, z, score };
    }
    if (best) break;
  }
  if (!best) return false;
  body.place(best.x, best.y, best.z, yaw);
  return true;
}
