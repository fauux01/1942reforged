# Panzerfaust

Status: built and in the game; aiming at 30/60/80 m checked in the pane; a shot at a tank, third person and the spent state not yet checked in the pane (2026-12-14).

Asked for on 2026-12-14: a Panzerfaust for the German assault class, working like the Allied bazooka (range steps on the sight), single shot, in place of his grenades. The model is "WW2 German Panzerfaust" by Tactical_Beard on Sketchfab (CC BY 4.0), which the owner had already fitted to the game's `Bazooka.glb` node layout. It is credited in `ui/credits-modern.js`. The Panzerfaust is not a retail BF1942 weapon. It is built on the bazooka's machinery.

## Ranges: why 30 / 60 / 80 m

The variants are named for their range: the Panzerfaust 30, 60 and 100. The 60 was the main late-war type. It threw a 3 kg, 149 mm hollow charge at about 45 m/s, and its flip-up leaf had holes for 30, 60 and 80 m (US TM-E 30-451). The 100 threw at about 60 m/s. Sources disagree on its sight: one gives 30/60/80/150 m, another 50/100/150 m. So the game flies the 60 (`ballistics.js` `TANK_GUNS`: 45 m/s, k 1.07e-3 from Cd 0.3, 200 mm penetration) and steps its real sight: 30, 60 and 80 m. At 45 m/s the rocket needs 4.3, 8.9 and 12.2 degrees of lift for those ranges.

## The pieces

- **`graft_panzerfaust.py`** builds the weapon from `weapon-models/panzerfaust.glb`, a copy of the owner's file.
  - **Donors:** the bazooka's files: `models/Panzerfaust.glb`, `viewmodels/BritishSoldier__Panzerfaust.fp.glb` (with sleeve pairs for every soldier, the Germans included), and each `poses/*__Panzerfaust.pose.glb`. It also updates the index files and `gaits.json`.
  - **Names:** every `Bazooka*` node is renamed, so `weapon-graft.js` (the owner's M1 on any `BazookaComplex`) never touches it.
  - **Orientation and size:** the owner's parts face backwards in the game's frame (warhead at +z), so they are turned half a turn about Y. They are scaled to 0.7, giving a 149 mm head and about 1.08 m overall. The tube's axis is set at the grips' height.
  - **One shot:** magazine 1 with no spare, plus `changeWeaponWhenNoAmmo` and `cantSelectWhenNoAmmo`. After the shot the soldier raises his next weapon and cannot raise the empty tube, until an ammo box gives him another. No auto reload.
  - **Projectile:** the bazooka's round (material 226, its damage block) under the template `PanzerfaustProjectile`.
  - Run `optimise_mesh.py --mesh-root viewer-4x` after it. The 8 MB of unused retail bazooka textures in the owner's file are not imported. The 3P glb is 156 KB, and the textures go to the shared store.
- **The kit** (`kit-swaps.js` `adds`, its new `kits` filter): `German_Assault` and `German_Assault_Desert` keep their stick grenades in slot 4 and carry the Panzerfaust in slot 5 (asked for on 2026-12-14). The MG 42 kit has neither. `?panzerfaust=0` leaves it out.
- **On his back** (`kit-gear-data.js` `panzerfaust`, placed in kits.html): its own 3P model on `Bip01 Spine2` at his left, beside the pack, upright with the warhead by his head. The slung primary stands on the pack's right (`slung-weapon.js`), so the two never meet. It goes while it is in his hands (`hideWhenHeld`). Its warhead goes once fired (the new `count.nodes`), and the empty tube stays on his back. `hideNodes` now takes the matched nodes off the copy instead of hiding them, because kits.html's gun code showed the exhaust emitters again.
  - The MG 42 variant removes the Panzerfaust too.
  - Bots use the Panzerschreck's AI row (`aiLike`), slot 4, out to 80 m (`aiOver`).
  - The icon is the Panzerschreck's for now.
  - The anti-tank kit keeps its Panzerschreck.
- **The sight** (`ads.js` `LAUNCHER_ADS`, `launcher-sight.js`): aimed down the model's own leaf with `trueSight`, with no marks drawn. The leaf's three windows each have a V tip at their foot (y 0.071, 0.114 and 0.149, 0.325 m behind the warhead's rim at 0.085), and they do not sit at the real heights. Each step therefore has the rocket's lift for its range and runs through a window:
  - 30 m: the middle window's V tip.
  - 60 m: the top window's V tip.
  - 80 m: the top window's middle, with the rim on the centre.

  The keys are the same as the bazooka's (up and down arrow while aimed). The hint now lists each weapon's own ranges.
- **Other code:**
  - `faust` added to the launcher regexes (`ballistics.js` `NOT_A_GUN`, `tracers.js`, `ads.js` skip, `bot-plans.js`, `kit-swaps.js` `LAUNCHER`).
  - `bot-referee.js`: a spent throwaway ends the bot's fire plan.
  - `arms-rig.js`: hides the round's spawn template in first-person rigs. The Panzerfaust's sat in front of the eye.

## Open

- The step tunes are the owner's own, from the tuner (2026-12-14).
- Checked in the pane (Kursk, 2026-12-14): slot 4 grenades, slot 5 Panzerfaust; the tube on his back with the pistol in hand, gone with the Panzerfaust in hand, the empty tube after the shot (a second T-34 shot destroyed it); a 30 m shot into a T-34 took it from 100 to 12 hit points; after the shot the StG 44 comes up and the empty tube will not raise again; the fire sound is the Panzerschreck's (`graft_sound` copies its `weapons.json` entry). Third person and WebGPU are not checked yet.
- Flicker on the front sight: the ADS focus split (ads-focus.js) went through the warhead and slid across it as the gun swayed. Each step now sets `focus: 0.35`, which puts the split in front of the warhead.
- The ADS tuner (`?adstune=1`) gives each range step its own row (`Panzerfaust@30` and so on), starting from the built-in tune. `[` and `]` step the range while tuning, because the tuner takes the arrow keys.
- The left hand sits on the warhead in first person (the bazooka's hold), and the hands do not close on the tube.
- No icon or class picture of its own.
- The tune numbers come from the mesh. Paste the tuner's P/L output into `LAUNCHER_ADS.steps` to keep tuned values.
