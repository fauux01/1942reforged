// Local mod (features/carrier-crews): bots who repair their side's damaged hulls with the wrench.
//
// The engine's `BBMedicAssist` weighs a healing weapon against every friendly unit, and the
// RepairPack's `strength` table rates every armour class and Infantry 0
// (`kit-loadout.js` `healingPack`), so a retail engineer goes to a damaged tank or ship. The
// page's MedicState (bot-behaviours.js) only ever listed soldiers, so a bot's wrench healed
// nobody. Here the damaged hulls join the list, each as the point of its box nearest the bot,
// and a round of the wrench repairs the nearest wounded hull in reach the way the player's does
// (`hand-fire.js` `useRepairPack`: the hull's origin within its radius plus the pack's reach).

/** The hull's `localBox` point nearest `p`, in the world, through its node's matrix. */
export function nearestOnHull(c, p) {
  const e = c.node?.matrixWorld?.elements;
  const box = c.localBox;
  if (!e || !box) return [c.pos[0], c.pos[1], c.pos[2]];
  // World to local: the inverse of a rigid matrix is its transpose on the rotation.
  const dx = p[0] - e[12], dy = p[1] - e[13], dz = p[2] - e[14];
  const l = [
    dx * e[0] + dy * e[1] + dz * e[2],
    dx * e[4] + dy * e[5] + dz * e[6],
    dx * e[8] + dy * e[9] + dz * e[10],
  ];
  for (let i = 0; i < 3; i++) l[i] = Math.min(box.max[i], Math.max(box.min[i], l[i]));
  return [
    e[12] + l[0] * e[0] + l[1] * e[4] + l[2] * e[8],
    e[13] + l[0] * e[1] + l[1] * e[5] + l[2] * e[9],
    e[14] + l[0] * e[2] + l[1] * e[6] + l[2] * e[10],
  ];
}

/** Half the diagonal of a candidate's `localBox`: the stand-in for `getRadius`. */
export function hullRadius(c) {
  const b = c.localBox;
  if (!b) return 3;
  return Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2;
}

/** Whose a hull is: its crew's side, or with nobody aboard the side of the flag nearest it. */
export function hullSide(c, flags) {
  if (c.hullTeam) return c.hullTeam;
  let best = Infinity, team = 0;
  for (const f of flags ?? []) {
    if (!f?.position || !f.team) continue;
    const d = Math.hypot(f.position[0] - c.pos[0], f.position[2] - c.pos[2]);
    if (d < best) { best = d; team = f.team; }
  }
  return team;
}

/**
 * The damaged hulls of `bot`'s side within `radius` of him (measured to the nearest point of
 * each), as MedicState friends: `{ id: 'hull:<vehicleId>', hull: true, vehicleId, pos, health,
 * upright, inVehicle: false, radius: 0, type }`.
 */
export function damagedHulls(bot, radius, healthBelow) {
  const out = [];
  const seen = new Set();
  for (const c of bot.vehicleCandidates ?? []) {
    if (seen.has(c.vehicleId)) continue;
    seen.add(c.vehicleId);
    if (!(c.health > 0) || !(c.health < healthBelow) || c.upright === false) continue;
    if (c.kind === 'air' && c.drives && c.driver) continue;   // a plane in flight is out of reach
    if (hullSide(c, bot.world?.flags) !== bot.team) continue;
    const pos = nearestOnHull(c, bot.position);
    const d = Math.hypot(pos[0] - bot.position[0], pos[1] - bot.position[1], pos[2] - bot.position[2]);
    if (d > radius) continue;
    out.push({ id: `hull:${c.vehicleId}`, hull: true, vehicleId: c.vehicleId, pos, health: c.health,
               upright: true, inVehicle: false, radius: 0, type: c.strType ?? 'LightArmour' });
  }
  return out;
}

/** The candidate of a hull the bot is repairing, or null once it is gone. */
export function hullCandidate(bot, vehicleId) {
  return (bot.vehicleCandidates ?? []).find(c => c.vehicleId === vehicleId) ?? null;
}

/**
 * One round of a bot's wrench on the page: the nearest wounded, live hull whose origin is
 * within its radius plus `reach` of `at`, healed by `amount`. `damageOf(node)` gives its
 * damage record (`heal`, `hitPoints`, `maxHitPoints`, `destroyed`). Returns what was restored.
 */
export function repairRound(cands, at, reach, amount, damageOf) {
  let best = null, bestD = Infinity;
  const seen = new Set();
  for (const c of cands ?? []) {
    if (seen.has(c.vehicleId)) continue;
    seen.add(c.vehicleId);
    const dmg = damageOf(c.node);
    if (!dmg || dmg.destroyed || !(dmg.hitPoints < dmg.maxHitPoints)) continue;
    const e = c.node.matrixWorld.elements;
    const d = Math.hypot(e[12] - at[0], e[13] - at[1], e[14] - at[2]);
    if (d > hullRadius(c) + reach || d >= bestD) continue;
    best = dmg; bestD = d;
  }
  return best ? Math.max(0, best.heal(amount) || 0) : 0;
}

/** Whether `bot` stands inside a ship's box (a hangar deck under the water line is dry). */
export function insideShip(bot) {
  for (const c of bot.vehicleCandidates ?? []) {
    if (!c.naval || !c.isRoot && c.kind !== 'ship') continue;
    const q = nearestOnHull(c, bot.position);
    if (Math.hypot(q[0] - bot.position[0], q[1] - bot.position[1], q[2] - bot.position[2]) < 0.5) return true;
  }
  return false;
}
