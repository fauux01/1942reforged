// Local mod: the HUD's heal, repair and reload icons while it happens (the
// owner, 2026-11-22: heal "when a medic is healing you or when you are being
// healed from a medic box", repair "when an engineer fix you, or you drive
// over a repair station, same with airplanes landing on carriers and landing
// strips", reload "when you drive over a repair station to resupply ammo of
// your vehicle", the same for the planes).
//
// Retail's layout has the three slots (`hud-layout.json`): `ShowHealIcon`
// draws `icon_heal` at (720, 302), `ShowRepairIcon` `icon_repair` at
// (720, 372), `ShowReloadIcon` `icon_reload` at (720, 442), in the 800 x 600
// space. The page set the first and last only near a depot, on foot
// (soldier-view.js, `SupplyField.canHeal` / `canRearm`), and never the
// repair. Now, from what happens to the player:
//
//   - heal: his soldier's hit points rose (a medic's pack, a medic box, a
//     depot), or a depot's cycle healed him on foot (`supplyResult.healed`);
//   - repair: the hull he sits in gained hit points (an engineer's pack, a
//     repair station, an airfield's or a carrier's depot), or a depot's cycle
//     repaired it (`supplyResult.healed` while seated);
//   - reload: a depot's cycle gave him or his hull ammo (`gaveAmmo`).
//
// Each holds `hold` seconds past the last one, so the 0.5 s depot cycle and a
// medic's stream of heals read as one steady icon. Retail's own on-foot
// proximity icons (soldier-view.js) are kept beside them.

export const SUPPLY_ICONS = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('supplyicons') !== '0',
  /** Seconds an icon stays up after the last heal, repair or ammo. */
  hold: 1.0,
};

/**
 * `page`: `vars()` (the HUD's variables), `armor()` (the player's soldier's
 * Armor, or null), `hull()` (the DamageableVehicle he sits in, or null),
 * `result()` (his world record's `supplyResult`), `dead()`, and `give()`,
 * the depot's give sound (page-audio.js `playSupplyGive`).
 */
export function createSupplyIcons(page) {
  let time = 0;
  let healUntil = -1, repairUntil = -1, reloadUntil = -1;
  let lastArmor = null, lastHp = 0;
  let lastHull = null, lastHullHp = 0;
  const stats = { heals: 0, repairs: 0, reloads: 0, gives: 0 };

  function tick(dt) {
    // Local mod: the depot's give sound for every give it makes him, heal,
    // repair or ammunition, on foot or in a hull (the owner, 2026-11-22: "I
    // remember there being a looping sound effect for all 3"). It was played
    // for his kit's ammunition alone (hand-weapon.js). The sample does not
    // stack on itself, so a run of half-second gives is one steady loop.
    const given = page.result?.();
    if ((given?.healed || given?.gaveAmmo) && !page.dead?.()) { page.give?.(); stats.gives++; }
    const vars = page.vars?.();
    if (!vars) return;
    time += Math.max(0, dt || 0);
    if (!SUPPLY_ICONS.on || page.dead?.()) {
      lastArmor = null; lastHull = null;
      healUntil = repairUntil = reloadUntil = -1;
      delete vars.ShowRepairIcon;
      return;
    }
    const armor = page.armor?.() ?? null;
    const hull = page.hull?.() ?? null;
    const hold = SUPPLY_ICONS.hold;
    // Hit points that rose on the same body: a heal. A new Armor (a respawn)
    // or a new hull (he changed vehicles) only starts the count.
    if (armor && armor === lastArmor && armor.hitPoints > lastHp + 1e-3 && !armor.destroyed) {
      healUntil = time + hold; stats.heals++;
    }
    lastArmor = armor; lastHp = armor?.hitPoints ?? 0;
    if (hull && hull === lastHull && hull.hitPoints > lastHullHp + 1e-3 && !hull.destroyed) {
      repairUntil = time + hold; stats.repairs++;
    }
    lastHull = hull; lastHullHp = hull?.hitPoints ?? 0;
    const r = page.result?.();
    if (r?.healed) {
      if (hull) repairUntil = time + hold;
      else healUntil = time + hold;
    }
    if (r?.gaveAmmo) { reloadUntil = time + hold; stats.reloads++; }
    // Kept with retail's own on-foot proximity icons (soldier-view.js sets
    // them first in the frame); in a seat those are not set, so ours decide.
    if (time < healUntil) vars.ShowHealIcon = true;
    else if (hull) delete vars.ShowHealIcon;
    if (time < reloadUntil) vars.ShowReloadIcon = true;
    else if (hull) delete vars.ShowReloadIcon;
    if (time < repairUntil) vars.ShowRepairIcon = true;
    else delete vars.ShowRepairIcon;
  }

  return {
    tick,
    stats: () => ({ ...stats, heal: time < healUntil, repair: time < repairUntil, reload: time < reloadUntil }),
  };
}
