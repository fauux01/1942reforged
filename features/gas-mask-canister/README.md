# The German gas mask canister

**Status:** built 2026-11-30 in the 4x tree, checked in the local page
(Berlin, El Alamein); published the same day with the track fix (Worker
version 53eacde0, read back byte for byte). Local mod, not retail: no BF1942 kit wears one.

The owner, 2026-11-30: "I've made these two gas canisters for the german
classes, maybe not all of them need it, but would be cool to add them
somehow, maybe use parts of the same system of keeping main weapon on back?
Do we need a leather strap, or can we just attach the canister on the back
somewhere without it looking funky?"

## What it is

- **The models:** the owner's `german_gas_mask_canister_lowpoly-grey.glb` and
  `-desert.glb` (kept as given in `tools/bf1942-models/kit-models/`), one mesh
  each, 13 cm across and 27.5 cm tall, its origin at its base, axis up; the
  two differ only in their texture. In the tree as
  `models/German_gasmask_canister.kit.glb` and
  `models/German_gasmask_canister_desert.kit.glb`, their textures in the
  shared store (`optimise_mesh.py`).
- **Who wears it:** every German class, Wehrmacht and DAK (`German_Assault`,
  `_AT`, `_Engineer`, `_Medic`, `_Scout` and their `_Desert` kits; the
  assault's MG 42 kit wears its base kit's). Grey (feldgrau) in Europe, tan
  in the desert. `?canister=0` leaves it off. The list is one regular
  expression (`kit-extras.js` `KIT_EXTRAS.parts[0].kits`) if some classes
  should go without.

## How it hangs: `viewer-4x/kit-extras.js`

Not the slung gun's way (`slung-weapon.js` copies the gun onto a spine bone
while another item is in hand). The canister is worn all the time, so it is
hung as a kit's own worn parts are (`soldier-dress.js`, `kit-graft.js`): a
part on one of the three bones the engine hangs kit parts on, here
`HipPack`, the bone the kits' own hip pack hangs on, in the hip slot's frame.
`soldier-dress.js` hangs the extra parts after the kit's own, so every drawn
soldier wears it: bots on foot, seated and as corpses, the player's own body.

- **No strap.** The real canister hung from the belt on a short strap behind
  the hip. On the `HipPack` bone it rides the hips in every stance against
  the belt, as the hip pack does, with nothing between; a strap would only
  add a band across a coat that already shows the Y-straps.
- **Where:** behind his right hip, its top 4 cm under the belt, against his
  coat (`position` (-0.13, -0.27, 0.27) in the bone's frame: +x forward,
  +y up, +z to his right; the bone sits 16.5 cm to his left of his pelvis).
  The right side keeps it clear of the slung gun, whose stock rests toward
  his left hip. Set by eye from behind, behind-right and the right side.
- Not drawn in first person (the arms rig has no kit parts).

## Checked

- Berlin, German assault: the grey canister behind his right hip, against
  the coat under the belt, clear of the hip pack's pouches (close renders
  from behind and the side).
- El Alamein, German engineer (desert): the tan canister in the same place,
  under his big pack.

## Not done

- Bots were not looked at closely (they are dressed by the same code).
- Prone and crouched stances not looked at.

## Tests

`./scripts/verify.sh --skip-e2e`: only the known failures and the Kasserine
stop. By hand: `test_slung_weapon` (its harness now copies `kit-extras.js`,
which `soldier-dress.js` imports), `test_kit_graft`,
`test_kit_worn_glbs_on_disk`, `test_kit_level_js`: pass.

**Since 2026-11-30** the canister is one row of the modular kit gear
(`kit-gear-data.js` `ITEMS.gasMaskCanister`, mount `belt.rightBack`; see
`features/german-field-gear`).
