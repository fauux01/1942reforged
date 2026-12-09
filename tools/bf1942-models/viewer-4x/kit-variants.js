// Local mod: a class's second kit, the one Battlefield 2 gave each class (the
// owner, 2026-11-27: "a little button that switch the assault class from the
// standard one to the special MG42 one"; features/mg42-lmg).
//
// `kit-swaps.js` `variants` writes each second kit into the loadouts beside
// its base (`<base>__<id>`, listed on the base's row as `variants`). Which
// one a class row deploys is the player's pick, by the class's row key
// (`assault`), for the match: every match starts on the base kit (the owner,
// 2026-11-27: "stg44 is the standard selection when you first start the
// match"; `resetVariants`, from `spawning.js` `forgetFlagChoice` on a new
// level, and a page load). `kit-loadout.js` `kitLoadout` turns the
// level's base kit into the picked variant wherever the page asks what a row
// carries (the spawn, the kit bar, the class screen), and `botKitFor` gives a
// share of a base kit's bots its variant. A row whose kit has no variant (the
// Allies' assault) is untouched.

// The picks, by class row, for this match only. A pick kept in the browser
// (the first build, `bf1942.kitVariant`) is cleared, so an old one does not
// come back.
const picked = {};
try { localStorage.removeItem('bf1942.kitVariant'); } catch { /* private window */ }

/** A new match: every class back on its base kit. */
export function resetVariants() {
  for (const role of Object.keys(picked)) delete picked[role];
}

/** The kit a variant is made from (`German_Assault__mg42` -> `German_Assault`),
 *  for what the extracted files key by the game's own kit names (`kits.json`:
 *  the worn helmet and pack, the dropped bag); any other name as it is. */
export function baseKitName(kit) {
  const name = String(kit ?? '');
  const at = name.indexOf('__');
  return at > 0 ? name.slice(0, at) : kit;
}

/** The variant id picked for class row `role`, or null (the base kit). */
export function variantOf(role) {
  return picked[role] ?? null;
}

/** Pick variant `id` (null: the base kit) for class row `role`. */
export function pickVariant(role, id) {
  if (id) picked[role] = id; else delete picked[role];
}

/** A kit row's variants on level `level` (its folder name): those without
 *  `levels`, and those whose `levels` list it (the M3 Grease Gun's maps). */
export function levelVariants(row, level) {
  const name = String(level ?? '').split('/').pop().toLowerCase();
  return (row?.variants ?? []).filter(v => !v.levels || v.levels.includes(name));
}

/** The kit row `role` deploys on `level`: `kit`, or its picked variant
 *  where the loadouts have one there. */
export function variantKit(loadouts, kit, role, level) {
  const id = variantOf(role);
  if (!id || !kit) return kit;
  const v = levelVariants(loadouts?.kits?.[kit], level).find(x => x.id === id);
  return v && loadouts.kits[v.kit] ? v.kit : kit;
}

/**
 * A bot's kit: `kit`, or now and then its variant, by the variant's
 * `botShare`. `tally` (`{ base, variant }`, this side's bots on this base
 * kit so far) keeps the variant's men fewer than the base's, always (the
 * owner, 2026-11-27: "there should always be more stg44 bots compared to
 * mg42"): a variant is dealt only while one more would still leave the
 * base kit ahead, so a lone assault bot is a StG 44 man. Counted here.
 */
export function botVariantKit(loadouts, kit, random = Math.random, tally = null, level = undefined) {
  const variants = levelVariants(loadouts?.kits?.[kit], level);
  for (const v of variants) {
    if (!loadouts.kits[v.kit]) continue;
    // `even` (the M3): as common as the base kit, not held under it.
    if (tally && !v.even && tally.variant + 1 >= tally.base) continue;
    if (random() < (v.botShare ?? 0)) {
      if (tally) tally.variant++;
      return v.kit;
    }
  }
  if (tally && variants.length) tally.base++;
  return kit;
}
