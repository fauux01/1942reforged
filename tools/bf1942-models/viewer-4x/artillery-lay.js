// Local mod (the owner, 2026-12-07: "have the artillery viewer be able to
// line up the yellow markers so it hits exactly where the sniper marked"):
// the lay that puts a shell on a point. Pure: the shell's launch
// (round-launch.js `shellLaunch`) in, a world bearing and elevation out,
// which map-spotter.js turns into the red notches on the gunner's bars.
//
// The flight is projectile-flight.js `advanceProjectiles`' own step at 60 fps:
// gravity added to the velocity, then the real-flight law's drag
// `v *= 1 - k |v| dt`, then the move on that velocity, given back the
// frame's `g dt^2 / 2` (gravity exact over the frame).
// The launch's first-tick lift is in `lift` (`firstTickLift`).

const DT = 1 / 60;
const DEG = Math.PI / 180;

/** Height (m, above the muzzle) where a shell laid at `elev` (rad) crosses
 *  `range` m out, or -Infinity when it falls away first. */
export function heightAt({ speed, gravity, lift = 0, k = 0 }, elev, range, maxTime = 60) {
  let vx = speed * Math.cos(elev), vy = speed * Math.sin(elev) + lift;
  let x = 0, y = 0;
  for (let t = 0; t < maxTime; t += DT) {
    vy -= gravity * DT;
    if (k) { const f = Math.max(0, 1 - k * Math.hypot(vx, vy) * DT); vx *= f; vy *= f; }
    const px = x, py = y;
    x += vx * DT;
    y += vy * DT + 0.5 * gravity * DT * DT;
    if (x >= range) return py + (y - py) * (range - px) / (x - px);
    if (vx <= 1e-6 || (vy < 0 && y < -5000)) break;
  }
  return -Infinity;
}

/**
 * The lay from `origin` onto `target` (both `[x, y, z]`, world m) for the
 * shell `law` (`{ speed, gravity, lift, k, ttl }`): `{ bearing, elev, range,
 * high }` (rad; `bearing` the horizontal direction's atan2(x, -z), elevation
 * up), or null when the shell cannot reach it at any elevation up to
 * `maxElev`. The low arc, or with `high` the high one (lobbed over a ridge).
 */
export function layFor(law, origin, target, maxElev = 60 * DEG, { high = false } = {}) {
  if (!law || !(law.speed > 0) || !(law.gravity > 0)) return null;
  // A shell that dies first does not land: `ttl` (s) caps the flight.
  const reach = (e, r) => heightAt(law, e, r, law.ttl > 0 ? law.ttl : 60);
  const dx = target[0] - origin[0], dz = target[2] - origin[2];
  const dy = target[1] - origin[1];
  const range = Math.hypot(dx, dz);
  if (range < 1) return null;
  const bearing = Math.atan2(dx, -dz);
  const over = e => reach(e, range) >= dy;
  // The first elevation whose shell passes over the target, scanned up from
  // below for the low arc and down from the top for the high one, a degree
  // at a time, then bisected inside the step.
  const low = -20 * DEG;
  let a = null, b = null;      // a: not over, b: over
  if (!high) {
    if (over(low)) return { bearing, elev: low, range, high: false };
    for (let e = low + DEG, prev = low; e <= maxElev + 1e-9; prev = e, e += DEG) {
      if (over(e)) { a = prev; b = e; break; }
    }
  } else {
    // Still over the target at the top elevation: it lands short of a high
    // arc's reach (a lower charge would, `chargeFor`).
    if (over(maxElev)) return null;
    for (let e = maxElev - DEG, prev = maxElev; e >= 20 * DEG; prev = e, e -= DEG) {
      if (over(e)) { a = prev; b = e; break; }
    }
  }
  if (b == null) return null;
  for (let i = 0; i < 30; i++) {
    const mid = (a + b) / 2;
    if (over(mid)) b = mid; else a = mid;
  }
  return { bearing, elev: (a + b) / 2, range, high };
}

/**
 * The muzzle speed (m/s, between `minSpeed` and `law.speed`) that lands the
 * shell on `target` from `origin` at elevation `elev` (rad): a howitzer's
 * charge for a set elevation. Null when no charge in that span does.
 */
export function chargeFor(law, origin, target, elev, minSpeed) {
  const range = Math.hypot(target[0] - origin[0], target[2] - origin[2]);
  const dy = target[1] - origin[1];
  const ttl = law.ttl > 0 ? law.ttl : 60;
  const over = v => heightAt({ ...law, speed: v }, elev, range, ttl) >= dy;
  let lo = minSpeed, hi = law.speed;
  if (!(lo > 0) || lo >= hi || over(lo) || !over(hi)) return null;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (over(mid)) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Whether the lay `sol`'s shell from `origin` clears the ground on its way:
 * false when `groundAt(x, z)` stands above the path anywhere short of the
 * last `margin` metres before the target.
 */
export function clearsGround(law, origin, sol, groundAt, margin = 30) {
  let vx = law.speed * Math.cos(sol.elev), vy = law.speed * Math.sin(sol.elev) + (law.lift ?? 0);
  const sx = Math.sin(sol.bearing), sz = -Math.cos(sol.bearing);
  let x = 0, y = 0;
  const stop = sol.range - margin;
  for (let t = 0; t < 60 && x < stop; t += DT) {
    vy -= law.gravity * DT;
    if (law.k) { const f = Math.max(0, 1 - law.k * Math.hypot(vx, vy) * DT); vx *= f; vy *= f; }
    x += vx * DT;
    y += vy * DT + 0.5 * law.gravity * DT * DT;
    if (x > 5 && origin[1] + y < groundAt(origin[0] + sx * x, origin[2] + sz * x)) return false;
  }
  return true;
}

/** The unit world direction of a lay (`-z` north, as three.js `lookAt`). */
export function layDirection({ bearing, elev }) {
  const c = Math.cos(elev);
  return [Math.sin(bearing) * c, Math.sin(elev), -Math.cos(bearing) * c];
}
