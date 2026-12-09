// Local mod (features/m2-flamethrower), the whole module: a man the M2's gel
// touches is on fire, and it does not go out when he steps off it. Asked
// for on 2026-12-09: the gel should be deadly, a man set alight burns to
// death, plays a burn agony, then falls as any dead man does.
//
// Caught by a gel round on him, its splash beside him, or a gel fire he
// walks into (map.html). He burns at `BURN.hp` a second wherever he goes;
// water puts it out. A bot burning `agonyAfter` s gives up the fight: his
// body plays the agony clip (`BURN_CLIPS`, bot-visuals.js `agony`), his
// controls are dead (world.js `setInput`), and what is left of him burns
// off over the clip, so he dies as it ends and the ragdoll takes him from
// its last pose. The human's agony is his own eyes' (burn-view.js), 3 s.
// The body is charred and keeps burning after (burn-body.js).

export const BURN = {
  /** Hit points a second while he burns: a full man in about 3 s. */
  hp: 34,
  /** Seconds alight, running and burning, before the agony starts. */
  agonyAfter: 1.5,
  /** Hit points the fire leaves him until his agony has started: whatever
   *  the fire takes, he lives to play it (other rounds can still kill him). */
  floor: 25,
  /** Metres around a gel splash that a man catches from. */
  splash: 1.4,
  /** The human's agony (s): his gun gone, his controls dead, his view
   *  burning (burn-view.js), until he dies at its end. */
  humanAgony: 3,
};

/** Local mod (vehicle-hits.js `flameHullDamage`): what one gel round that
 *  strikes a hull takes off it, as a share of its hit points, by the kind of
 *  hull (blast-tiers.js `vehicleTier`). A jeep, a truck or a plane goes up
 *  under half the tank (40 of its 80 rounds); an open gun mount takes twice
 *  as many; a tank, a ship and a bare machine gun shrug it off, though the
 *  men exposed on them burn. */
export const FLAME_HULL = { vehicleLight: 1 / 40, vehiclePlane: 1 / 40, gunMount: 1 / 80 };

/** The agony pair (`models/poses/gaits/burn.gait.glb`, retargeted from
 *  Mixamo by `retarget_body.py`). */
export const BURN_CLIPS = { lower: 'Lb_BurnAgony', upper: 'Ub_BurnAgony', bundle: 'gaits/burn.gait.glb' };

/**
 * `hooks`:
 * - `hpOf(id)`: his hit points, or null when he is not alive on foot;
 * - `bill(id, hp, attacker)`: take `hp` off him, credited to `attacker`;
 * - `agony(id)`: start his agony; the seconds it runs, or 0 for none;
 * - `lock(id, on)`: his controls dead or back;
 * - `doused(id)`: he is in water.
 */
export function createBurning(hooks) {
  const alight = new Map();   // id -> { t, attacker, agony: seconds left | null, none }
  // A hook that throws is logged once and treated as nothing (no agony):
  // this runs inside the page's simulation step, and a throw there every
  // tick froze the picture.
  let warned = false;
  const safe = (fn, fallback) => {
    try { return fn(); } catch (error) {
      if (!warned) { warned = true; console.warn('[burning] hook failed', error); }
      return fallback;
    }
  };

  function ignite(id, attacker = null) {
    if (id == null || hooks.hpOf(id) == null) return false;
    const s = alight.get(id);
    if (s) { if (attacker != null) s.attacker = attacker; return true; }
    alight.set(id, { t: 0, attacker, agony: null });
    return true;
  }

  function end(id, s) {
    if (s.agony != null) safe(() => hooks.lock(id, false));
    alight.delete(id);
  }

  function tick(dt) {
    if (!(dt > 0)) return;
    for (const [id, s] of alight) {
      const hp = hooks.hpOf(id);
      if (hp == null || hp <= 0 || hooks.doused?.(id)) { end(id, s); continue; }
      s.t += dt;
      if (s.agony == null && !s.none && s.t >= BURN.agonyAfter) {
        const secs = safe(() => hooks.agony(id), 0);
        if (secs > 0) { s.agony = secs; safe(() => hooks.lock(id, true)); } else s.none = true;
      }
      let lose = BURN.hp * dt;
      // Until the agony starts, the fire leaves him `floor` to play it with.
      if (s.agony == null && !s.none) lose = Math.min(lose, Math.max(0, hp - BURN.floor));
      if (s.agony != null) {
        // What is left of him, burnt off evenly over what is left of the clip.
        const left = s.agony;
        s.agony = Math.max(0, left - dt);
        lose = s.agony <= 0 ? hp + 1 : hp * dt / left;
      }
      if (lose > 0) safe(() => hooks.bill(id, lose, s.attacker));
    }
  }

  return {
    ignite,
    tick,
    burning: id => alight.has(id),
    inAgony: id => alight.get(id)?.agony != null,
    clear() { for (const [id, s] of alight) end(id, s); },
  };
}
