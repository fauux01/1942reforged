# Weapon icons for the stand-in weapons

**Status:** built 2026-11-21 in the 4x tree, not published.

## Why

The page puts weapons from other games into the kits (`viewer-4x/kit-swaps.js`,
see [m91-sniper](../m91-sniper/README.md)). No BF1942 menu archive has an
icon for them, so the weapon bar showed the weapon each one replaced or a
placeholder: the Colt for the Tokarev, the knife for the shovel, the No4 for
both M91s, the landmine for the scouts' mine and the grenade for the smoke
grenade. The owner supplied a render for each (2026-11-21: "can you add
these to the game inventory slots to the ones that should? most of them are
soviets, but the bouncing mine is for all sniper classes").

## Which icon goes where

| Sprite | Weapon (`kit-swaps.js`) | Kits |
|---|---|---|
| `icon_tt33` | `TT33`, the Tokarev TT-33 | every Soviet kit (for the Colt) |
| `icon_nvashovel` | `NVAShovel`, the MPL-50 shovel | every Soviet kit (for the knife) |
| `icon_m91_scope` | `M91`, the M91/30 sniper | `Rus_Scout` |
| `icon_m91` | `M91Iron`, the unscoped M91/30 | `Rus_Engineer` |
| `icon_smine` | `SMine` and `BoundingMine` | every scout, in all three packs |
| `icon_smokegrenade` | `SmokeGrenade` | every medic, in all three packs |

The smoke grenade goes to every side's medic, as the item itself does.

## Where

- `tools/bf1942-models/weapon-icons/`: the six renders as supplied, 256 x 256
  RGBA, the 4x tree's size for a 64 x 64 menu icon.
- `tools/bf1942-models/graft_weapon_icons.py`: copies them into
  `viewer-4x/maps/_shared/hud/` named by their content
  (`icon_tt33.<8 hex>.png`), so a replaced render is a new file to a browser
  that cached the old one (pictures under `maps/` are served from the cache
  first; the owner replaced all six the same day), and lists them in vanilla's `hud.json` and in
  Road to Rome's and Secret Weapons' (a mod's sprite list is whole, but a file
  its `pack.json` does not claim comes from vanilla's folder). **Re-run it
  after the HUD extractors rewrite a `hud.json`.** It is idempotent; a run
  adds only the six entries.
- `viewer-4x/kit-swaps.js` `ICONS`: each stand-in's icon path, written over
  the kit's `weapons[].icon` and the matching entry of `weaponIcons` (the
  bar's list, which leaves out icon-less items such as the Detonator).
  `?weaponicons=0` keeps the old icons.

## How it was checked

- `applyKitSwaps` over all three loadouts files: each table row gets its
  icon, the medics and scouts of both expansion packs included, and every
  kit's `weaponIcons` still lines up with its icon-carrying weapons.
- Kursk, Soviet scout, `?shots`: the HUD's `Weapon/Icon/WeaponIcon1..5` read
  the shovel, the TT-33, the scoped M91, the S-mine and the binoculars; all
  five pictures loaded at 256 x 256 with no console error, and the bar drew
  them on the wheel.
- The three `hud.json` diffs are the six new entries only.

The renders were replaced once on 2026-11-21 with versions that leave more
room around the weapon. Deleting the first copies broke the slots for a page
still holding the old list (broken-image placeholders), so the script now
keeps every earlier name and writes the latest render under the plain name
too.

## Open

- Not looked at in a Road to Rome or Secret Weapons level in the browser.
- The kill feed and the deploy screen show no weapon pictures, so nothing
  there changed.
