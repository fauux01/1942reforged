// Local mod: weapons the owner has tuned away from retail.
//
// The owner, 2026-11-12, of Secret Weapons' rifle grenade (the German Elite
// engineer's `K98RifleGrenade`): "can you make this grenade go double the
// distance? It's too weak atm". Retail launches it at `velocity 32` (m/s), and
// its round (`K98RifleGrenadeProjectile`) bursts when its `timeToLive 1.5` s
// runs out (`hasOnTimeEffect`), so a lobbed grenade bursts in the air before it
// lands. Under gravity, the speed and the life both times k make the whole arc
// k^2 as big (x = v t and y = v t - g t^2 / 2 both scale by k^2), so both are
// scaled by the square root of two: 45.3 m/s and 2.12 s, twice the reach
// whether the round lands or bursts first.
//
// The change is made to the weapon's glb JSON as it is read, before anything
// looks at it, so the player's own weapon, the bots' fire data, the aim and
// the bot's lead all agree:
//   - every GLTFLoader the page builds goes through `shared-textures.js`
//     `shareTextures`, which registers `tuneWeapons`;
//   - the bots' fire data reads the JSON chunk itself (map.html
//     `botWeaponData`) and calls `tuneWeaponJson`.
// `?weapontune=0` puts retail's numbers back.
//
// The owner, 2026-12-07, of the stationary guns: "we need realistic reload
// speed on these, it can do too rapid firing now ... have like 10 shells
// that is realistic reload speed for a artillery crew, then a longer reload
// to get 10 new shells". Retail: the Pak 40 and AT25 fire every 2.9 s
// (`roundOfFire 0.35`) from a 500-round magazine, the Defgun every 5 s from
// 499. Now a ready rack of 10 at a crew's rate (Pak 40 about 12 a minute,
// the 25 mm Hotchkiss about 15, the Defgun, a heavier piece, 6), then
// `reloadTime` 30 s to bring up the next 10 (fire-state.js swaps in a full
// magazine when the last one is empty and spares are left; the HUD's reload
// bar shows it). INVENTION: the rates from the guns' recorded practical
// rates, the 30 s restock a guess at one man carrying a box up.

export const WEAPON_TUNING = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('weapontune') !== '0',
  /** FireArms template (node name, case-insensitive) -> factor on its muzzle
   *  speed and on its round's life. */
  velocity: {
    k98riflegrenade: Math.SQRT2,
    k98riflegrenadeai: Math.SQRT2,
  },
  /** FireArms template -> its magazine and rate, put in place of retail's. */
  rack: {
    pak40gun: { roundOfFire: 0.2, magSize: 10, numOfMag: 999, reloadTime: 30, autoReload: true },
    at25gun: { roundOfFire: 0.25, magSize: 10, numOfMag: 999, reloadTime: 30, autoReload: true },
    defgungunbarrel: { roundOfFire: 0.1, magSize: 10, numOfMag: 999, reloadTime: 30, autoReload: true },
  },
};

/** Scale the tuned FireArms blocks of a parsed glb JSON in place, once. */
export function tuneWeaponJson(json) {
  if (!WEAPON_TUNING.on || !json || json.__weaponTuned) return json;
  json.__weaponTuned = true;
  const factorOf = name => WEAPON_TUNING.velocity[String(name ?? '').toLowerCase()];
  const tune = (block, name) => {
    const rack = WEAPON_TUNING.rack[String(name ?? '').toLowerCase()];
    if (rack && block) Object.assign(block, rack);
    const k = factorOf(name);
    if (!k || !block) return;
    if (Number.isFinite(block.velocity)) block.velocity *= k;
    const round = block.projectile;
    if (round && typeof round === 'object' && round.timeToLive > 0) round.timeToLive *= k;
  };
  for (const node of json.nodes ?? []) {
    if (node.extras?.fireArms) tune(node.extras.fireArms, node.name);
  }
  // The file's own `weapon` block repeats the primary FireArms' words.
  const weapon = json.extras?.weapon;
  if (weapon) {
    const primary = (json.nodes ?? []).find(n => n.extras?.fireArms && factorOf(n.name));
    if (primary) tune(weapon, primary.name);
  }
  return json;
}

/** A GLTFLoader plugin that tunes each file's JSON before it is built. */
export function tuneWeapons(loader) {
  if (!loader || loader.__weaponTuning) return loader;
  loader.__weaponTuning = true;
  loader.register(parser => ({
    name: 'local_weapon_tuning',
    beforeRoot() { tuneWeaponJson(parser.json); return null; },
  }));
  return loader;
}
