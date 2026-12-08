// Local mod (2026-11-21): the HUD's mine icon, near a mine of one's own side.
//
// Retail's HUD has the slot: `ShowMineIcon` draws `icon_mine` beside the heal
// and repair icons (hud-layout.json, at 720,302 in the 800 x 600 space, or at
// 640,302 when the heal icon is up too), and the AT landmine's projectile
// declares `addToProjectileList 1` (`Objects/HandWeapons/Landmine`), which the
// engine keeps for "projectiles which need a mine warning icon" (bf42plus,
// features/round-replay-capture section 13). What sets the HUD variable was
// not read from the client; the page never set it, so the icon never showed
// (the owner, 2026-11-21: "there's something called icon_mine.png ... i don't
// think we've added that feature?").
//
// The page's rule, the owner's choice: the icon is up while the player, on
// foot or in a vehicle, is within `radius` m of a live mine laid by his own
// side (him included). An AT mine goes off under any vehicle and the scouts'
// bounding mine (bounding-mine.js) under any man on foot, a teammate's as
// readily as an enemy's, so this is what keeps a man off his own side's
// mines; it shows nothing of the enemy's. Mines: the landmine (by its
// weapon's name) and any round carrying the bounding mine's `proximity`.
// `?minewarning=0` turns it off.

export const MINE_WARNING = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('minewarning') !== '0',
  /** How near a mine lights the icon (m). */
  radius: 10,
  /** The weapons whose rounds are mines, by name. */
  mines: /landmine/i,
};

/**
 * `page`: `guns()` (the GunFire: `projectiles`), `position()` (the player's,
 * on foot or in his seat, `{ x, y, z }`, or null), `team()` (his side),
 * `teamOf(firer)` (a round's firer's side), `vars()` (the HUD's variables).
 */
export function createMineWarning(page) {
  const stats = { near: 0, mines: 0 };
  return {
    /** Once a frame. `extra`: shot-shaped records to count beside the live
     *  rounds (a test's stand-in mines). */
    tick(extra = null) {
      const vars = page.vars?.();
      if (!vars) return;
      const at = MINE_WARNING.on ? page.position?.() : null;
      const team = at ? page.team?.() : null;
      let near = 0, mines = 0;
      if (at && team != null) {
        const r2 = MINE_WARNING.radius * MINE_WARNING.radius;
        const live = page.guns?.()?.projectiles ?? [];
        for (const shot of extra ? [...live, ...extra] : live) {
          const g = shot?.group;
          if (!g || !shot.mesh) continue;
          const isMine = !!g.stats?.projectile?.proximity
            || MINE_WARNING.mines.test(String(g.weapon ?? g.node?.name ?? ''));
          if (!isMine) continue;
          if (page.teamOf?.(g.firer) !== team) continue;
          mines++;
          const p = shot.mesh.position;
          const dx = p.x - at.x, dy = p.y - at.y, dz = p.z - at.z;
          if (dx * dx + dy * dy + dz * dz <= r2) near++;
        }
      }
      stats.near = near;
      stats.mines = mines;
      if (near) vars.ShowMineIcon = true;
      else if (vars.ShowMineIcon) delete vars.ShowMineIcon;
    },
    stats: () => ({ ...stats }),
  };
}
