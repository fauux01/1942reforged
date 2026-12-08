// Local mod (INVENTION): vehicles swapped on a level's pads, as the page
// loads it (features/bot-air-war, 2026-11-17).
//
// A pad (`objectSpawns[]`) names the hull each side gets there in
// `templates` (`ObjectSpawner.setObjectTemplate <team> <name>`); a template
// the level's bake does not hold is loaded from the models tree and stands
// on the pad for that side (`level-statics.js` `loadPadVariants`). So a swap
// here is a data change: the pad's template for a side, nothing baked moved.
//
// The owner, 2026-11-17: "can you add the bf-110 from the rome expansion
// pack to replace one of the bf-109 planes on el alamein?" The Axis
// airfield's fourth pad (the Bf 109 at 324, -1314, beside the Stuka) gets
// Road to Rome's Bf 110, its model and tables brought into the vanilla tree
// by `tools/bf1942-models/port_vehicle.py`. `?bf110=0` keeps the Bf 109.

/** Level (lower-cased) -> its swaps: the pad by its vehicle and place
 *  (within 2 m; a list of places is tried in order, the first the layer has
 *  wins), the side's new template, and the switch that turns it off. */
export const LEVEL_SWAPS = {
  el_alamein: [
    // The fourth pad where the layer has it (Conquest, CTF, TDM); the
    // SinglePlayer layer (Co-op, the menu's bot games) stands three planes
    // and has no fourth pad, so there the Bf 109 beside the Stuka.
    { vehicle: 'bf109', at: [[324.298, 41.4477, -1314.05], [297.125, 41.4631, -1300.55]],
      templates: { 1: 'BF110' }, param: 'bf110',
      // The owner's desert paint (2026-11-17), this level's own copy so
      // every other level keeps the Bf 110's own camouflage.
      models: { BF110: 'BF110.desert.glb' },
      // Its `.rs` exceptions from its own pack (every Road to Rome level
      // with the Bf 110 lists it): the propeller's blur disc writes no
      // depth (ledger DL-8), which the vanilla level's list cannot know.
      depthWriteOff: ['rh_bf110_prop_blur_m1_material4'] },
    // The owner, 2026-12-07: "place one at the base somewhere of the brits so
    // we can test stationary canons on el alamein too". Road to Rome's AT25
    // (brought into the vanilla tree by `port_vehicle.py AT25 --from-mod
    // xpack1 --effect e_ScrapAT25=e_ScrapMetal`) on the British main base's
    // west Browning, which faces the Axis. The base never changes hands, so
    // only the British side is swapped. It takes a marker as the artillery
    // do (map-spotter.js `LOCAL_ART_SEATS`). `?at25=0` keeps the Browning.
    // `move` (m, world): the Browning's pad is inside its sandbag ring, at
    // its mount's height; the gun stands 8 m west and 4 m south of it, on flat
    // open ground (60.0) with the line west clear, its pivot 0.64 m up (its
    // lowest point, the wheels, on the ground).
    { vehicle: 'stationary_browning', at: [1659.39, 61.4544, -764.543],
      templates: { 2: 'AT25' }, param: 'at25', move: { AT25: [-8, -0.81, -4] } },
  ],
};

/**
 * The model file `level`'s swaps paint `template` with (`models`, a file in
 * the models tree), or null: the page asks for it before the template's own
 * (`vehicle-wrecks.js` `modelUrls`).
 */
export function swapModelFile(level, template, params = new URLSearchParams()) {
  const swaps = LEVEL_SWAPS[String(level || '').toLowerCase()];
  const key = String(template || '').toLowerCase();
  for (const swap of swaps ?? []) {
    if (swap.param && params.get(swap.param) === '0') continue;
    for (const [name, file] of Object.entries(swap.models ?? {})) {
      if (name.toLowerCase() === key) return file;
    }
  }
  return null;
}

/**
 * Apply `level`'s swaps to `extras` (the selected game mode's arrays) in
 * place. Returns how many pads changed.
 */
export function applyLevelSwaps(level, extras, params = new URLSearchParams()) {
  const swaps = LEVEL_SWAPS[String(level || '').toLowerCase()];
  const spawns = extras?.objectSpawns;
  if (!swaps || !Array.isArray(spawns)) return 0;
  let changed = 0;
  for (const swap of swaps) {
    if (swap.param && params.get(swap.param) === '0') continue;
    const places = Array.isArray(swap.at[0]) ? swap.at : [swap.at];
    let pad = null;
    for (const at of places) {
      pad = spawns.find(s => String(s?.vehicle ?? '').toLowerCase() === swap.vehicle
        && Array.isArray(s.position)
        && Math.hypot(s.position[0] - at[0], s.position[1] - at[1], s.position[2] - at[2]) < 2);
      if (pad) break;
    }
    if (!pad) continue;
    pad.templates = { ...(pad.templates ?? {}) };
    for (const [team, name] of Object.entries(swap.templates)) pad.templates[team] = name;
    // A template that stands off the pad's own place (m, world), read by
    // level-statics.js `loadPadVariants`.
    if (swap.move) pad.variantMove = { ...(pad.variantMove ?? {}), ...swap.move };
    if (swap.depthWriteOff?.length) {
      const off = new Set([...(Array.isArray(extras.depthWriteOff) ? extras.depthWriteOff : []), ...swap.depthWriteOff]);
      extras.depthWriteOff = [...off];
    }
    changed++;
  }
  return changed;
}
