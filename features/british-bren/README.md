# The British carry the Bren (local mod)

Status: built 2026-11-13 in the 4x tree (`tools/bf1942-models/viewer-4x`).
Not published, not in the plain `viewer` tree.

## What the owner asked for

> Assault: Bren instead of the BAR. Medic: Thompson on the desert maps, Sten
> on the 1944 maps. Scout, anti-tank, engineer: as they are.

Retail vanilla hands the British assault kit (`GB_Assault`,
`Objects/Items/BritKit/Assault`) the American BAR 1918. Secret Weapons ships
the Bren (`BrenLMG`), but only for its Commandos. This is a deliberate
deviation from retail: on every vanilla level that dresses the British, the
assault kit spawns with the Bren, for the player and the bots.

## Which levels

The British are team 2 on six vanilla levels, all 1940 to 1942: El Alamein,
Tobruk, Gazala, Battleaxe, Aberdeen and Battle of Britain
(`maps/_shared/loadouts.json` `levels`). Market Garden dresses the Americans
(`USSoldier`, `US_*` kits), so vanilla has no 1944 British level. The medic
therefore keeps the Thompson everywhere and no Sten swap was made. The
expansions already match the plan: Road to Rome's British medic
(`It_GB_Medic`) and Secret Weapons' Commando medic carry the Sten.

Where the Sten is in the retail game, all of it on expansion levels:
- **Road to Rome:** the British medic on Baytown and Husky, and the French
  medic on Santo Croce and Cassino.
- **Secret Weapons:** the Commando medic on Essen, Hellendoorn, Kbely
  Airfield, Raid on Agheila and Telemark.

## How

`tools/bf1942-models/graft_british_bren.py` does it in one idempotent run of
about 20 s:

1. It exports the Bren through the XPack2 chain, which inherits bf1942, so
   the vanilla `BritishSoldier` is there. The run writes:
   - `BrenLMG.glb`;
   - the third-person poses `BritishSoldier__BrenLMG`,
     `GermanDesertSoldier__BrenLMG` and `GermanSoldier__BrenLMG` (the
     Germans because they can pick up a dropped kit);
   - the first-person rig `BritishSoldier__BrenLMG.fp.glb` and the two
     German painted pairs;
   - `gaits/BrenLMG.gait.glb`;
   - the fire and reload sounds.
2. It copies those files into the tree and the textures into the shared
   store. A shared file the tree already has is kept, such as the lower-body
   gait and the painted soldier skins.
3. It merges the Bren's rows into `models.json`, `poses/index.json`,
   `poses/gaits/gaits.json`, `viewmodels/index.json`, `sounds/weapons.json`,
   `damage.json` and `kits.json`.
4. It swaps `GB_Assault` in `maps/_shared/loadouts.json`: items, slot 3, the
   weapon icon `Weapon/Icon_BrenLmg.tga` and the kit photo
   `kits/Kit_AlliesAssault_Bren.dds`. It also adds the Bren's AI row
   (`BrenLMGAI`) from Secret Weapons.
5. It copies the two HUD sprites (`icon_brenlmg`, `kit_alliesassault_bren`)
   and the kill-message name "Bren LMG" into the vanilla HUD tables.

Code beside it:
- `hud-4x.js`: the two sprites' original 64x64 size.
- `ads.js`: the Bren is in the vanilla iron-sight tuner list. Its sight row
  was already tuned for Secret Weapons.
- `kit-loadout.js`: the British stand-in primaries name the Bren.

The Bren uses its own Secret Weapons numbers:
- 30-round magazines, 5 spare;
- 9 rounds a second;
- a 4.3 s reload;
- `barProjectile`, so it hits as hard as the BAR.

Re-run the script after anything rewrites the vanilla `loadouts.json`,
`kits.json` or the indexes (`extract_loadouts.py`, `extract_kits.py`,
`extract_pose.py`, `extract_viewmodel.py`, a full vanilla pass).

## The pouches (2026-11-13)

The owner, with a shot from behind: the pouches of the new class hung out by
the right arm. Secret Weapons' Bren states key the two bones a soldier's worn
kit hangs on, `HipPack` (the hip pouches) and `backpack`, mirrored left to
right against the vanilla skeleton: `HipPack` at z -0.161 on the spine where
vanilla has +0.161. Its Commandos wear no hip pouches there, so it never
showed in Secret Weapons. The graft now keeps vanilla's rest for both bones
in the three Bren poses (from the same soldier's `__Bar1918` pose) and drops
the Bren's tracks on them: 12 in each pose and 84 in the grip's gait bundle.

Checked on El Alamein with `&shots=1`, in the chase view as the British
assault:
- `HipPack` reads (-0.033, 0.030, 0.161) on `Bip01 Spine` with vanilla's
  rotation.
- `backpack` reads (0.036, -0.106, -0.008) on `Bip01 Spine2`.
- The pouches sit at the hip.

## How it was checked

El Alamein, `&mod=bf1942&shots=1&botCount=16`, in the browser:
- **Deploy screen.** The assault row loads `kit_alliesassault_bren.png` and
  `icon_brenlmg.png`. `__deploy.loadout` is
  `{kit: GB_Assault, primary: BrenLMG, rig: BritishSoldier__BrenLMG, fromFile: true}`.
- **First person.** The Bren with its top magazine on British sleeves, and
  the HUD reads 30 rounds.
- **Third person.** `__footBody()` reports weapon `BrenLMG` on
  `BritishSoldier` with 4 meshes drawn.
- **Bots.** Both `GB_Assault` bots carry `BrenLMG` at 9 rounds a second.
  The medics keep the Thompson.
- **Files.** Every Bren file returned 200, and no console error named it.

## Open

- **Pickup bag.** A dropped British assault kit is still drawn as vanilla's
  `Kit_Allies_Assault` bag.
- **Other trees.** The plain `viewer` tree and the published volume do not
  have the graft. Run `graft_british_bren.py --tree ./viewer` and publish if
  the owner wants it there.

**2026-11-30: the British assault carried both guns.** `maps/_shared/
loadouts.json` listed `GB_Assault` with the Bren and the BAR (two weapons in
slot 3, the BAR shown fifth on the weapon bar), so the body slung the BAR on
his back while he held the Bren (the owner). The file was rewritten on
2026-11-23 with the BAR back in; the kit is the Bren alone again (items,
slots, icons), and `merge_maps` now drops any BAR left in the kit and any
weapon listed twice, so a re-run keeps it so.

**Published 2026-11-30** (Worker version 10cb4697): the Bren-only kit, `maps/_shared/loadouts.json` read back byte for byte.
