// The keys this version adds to the game, for OPTIONS > CONTROLS (the owner,
// 2026-11-27: "can you also add more of the keybindings to the options menu?
// Like H for hide UI, Z, X for tank stuff, the sniper hold breath also had a
// key"). Retail's own rows are `controls-rows.js`, read from the player's
// profile; these are the page's, fixed in code, so the screen lists them
// read-only beside the profile's.
//
// The codes are the ones each module listens for. They are copied here, not
// imported, because the options screen runs in the front end, which does not
// load the sights' three.js modules; `tests/test_own_keys.py` fails when a
// copy and its module disagree.
//
// A row is `{ tab, label, keys }` (`KeyboardEvent.code`s, shown as one key,
// or as a sequence with `combo`), or `{ tab, label, row }` for a key that is
// a profile row's own binding used another way (hold breath is the WALK row's
// key, `local-player.js` `breathHold`).

import { gameKeyName } from './controls.js';

/** The codes, by what listens for them. */
export const OWN_CODES = {
  hideHud: 'KeyH',              // map.html `setCinematic`
  commandWheel: 'KeyQ',         // command-wheel.js `key`
  tankSight: 'KeyZ',            // tank-sight.js `TANK_SIGHT.key`
  tankAmmo: 'KeyX',             // tank-sight.js `TANK_SIGHT.ammoKey`
  launcherRangeUp: 'ArrowUp',   // launcher-sight.js `LAUNCHER_SIGHT.rangeUp`
  launcherRangeDown: 'ArrowDown', // launcher-sight.js `LAUNCHER_SIGHT.rangeDown`
  parachuteAlt: 'Numpad9',      // local-player.js, beside `c_PIMenuSelect9`
  binocularCall: 'KeyF',        // binocular-keys.js `BINOCULAR_KEYS.call`
  spawnScreen: 'CapsLock',      // page-input.js
};

/** `tab`: the options screen's control tab (`infantry`, `landSea`, `air`,
 *  `common`). */
export const OWN_KEYS = [
  { tab: 'infantry', label: 'Hold breath (aiming a scope)', row: 'CONTROLS_INFANTRY_WALK' },
  { tab: 'infantry', label: 'Bazooka / Panzerfaust sight range up / down (aiming)', keys: [OWN_CODES.launcherRangeUp, OWN_CODES.launcherRangeDown] },
  { tab: 'infantry', label: 'Open parachute (also)', keys: [OWN_CODES.parachuteAlt] },
  { tab: 'infantry', label: 'Call artillery (binoculars in hand)', keys: [OWN_CODES.binocularCall] },
  { tab: 'landSea', label: 'Tank gun sight', keys: [OWN_CODES.tankSight] },
  { tab: 'landSea', label: 'Switch shell (AP / HE)', keys: [OWN_CODES.tankAmmo] },
  { tab: 'common', label: 'Hide the HUD', keys: [OWN_CODES.hideHud] },
  { tab: 'common', label: 'Take a friendly bot\'s seat (at its door)', keys: ['KeyE', 'KeyE', 'KeyE'], combo: true },
  { tab: 'common', label: 'Command wheel (hold)', keys: [OWN_CODES.commandWheel] },
  { tab: 'common', label: 'Spawn screen (also)', keys: [OWN_CODES.spawnScreen] },
  { tab: 'common', label: 'Spawn screen: spawn / pick a point', keys: ['Enter', 'Digit1', 'Digit9'], range: true },
  { tab: 'common', label: 'Menu', keys: ['Escape'] },
];

/** A `KeyboardEvent.code` as the profile rows print it (`controls.js`
 *  `gameKeyName`): `KeyZ` -> `Z`, `Numpad9` -> `NUM 9`, `ArrowUp` -> `UP ARROW`. */
export const keyCap = code => gameKeyName(code);

/** The text a row's key box shows. `profileKey(row)` answers a `row` entry
 *  from the player's profile (null when there is none). */
export function ownKeyText(entry, profileKey = () => null) {
  if (entry.row) return profileKey(entry.row) ?? '—';
  if (entry.combo) return entry.keys.map(keyCap).join(' ');
  if (entry.range) return `${keyCap(entry.keys[0])}, ${keyCap(entry.keys[1])}-${keyCap(entry.keys[2])}`;
  return entry.keys.map(keyCap).join(' / ');
}
