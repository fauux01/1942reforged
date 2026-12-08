# Modular kit gear (German field gear first)

**Status:** the other nations' own gear added 2026-12-03 (seventh pass), and
fixed the same day after the owner's review (eighth pass, at the end: floating
items, clipping, the holstered pistols on every nation, the US shovel and
engineer, the Secret Weapons belt on the wrong hip); checked in the Kit
Inspector, on Iwo Jima and Telemark, and after the owner's second review
(the pick mattock, the rope, the US shovel) **published 2026-12-03**
(Worker version 8aff0d72; `kit-gear-data.js`, `kit-extras.js` and
`soldier-dress.js` checked live byte for byte); not committed. Germany: built 2026-11-30 in the 4x tree, checked in the local page
(Berlin, every German class and the MG 42 kit; the Kit Inspector).
**Published 2026-11-30** with all six passes below (Worker version 89f148ad,
33 changed files read back from 1942reforged.com byte for byte). The Kit
Inspector page itself is local only (the deploy list leaves it out). Local
mod, not retail.

The owner, 2026-11-30: two Blender files of gear for the German classes
("please start customising the classes as you see fit"), with: the medic
wears the backpack the game already has; the pistol holster shows on every
class with the P38 in it while it is not drawn; grenades on the belt; the
knife leaves its frog while drawn; the MG 42's drums leave their carrier as
they are used. Then: "what we are building is a modular kit code that in the
future will be for all classes in all countries. Easy to swap out and add".

## How it is built

Three files, data apart from code:

| File | What |
|---|---|
| `viewer-4x/kit-gear-data.js` | THE TABLE. `MOUNTS` (named places on the body), `ITEMS` (the catalogue), `LOADOUTS` (by nation and class), `MOUNT_OVERRIDES` (a nation whose body needs a mount moved) |
| `viewer-4x/kit-extras.js` | Reads the table for one kit (`loadoutOf`, `itemGraft`, `extraGrafts`); the per-frame pass for the pieces that come and go (`updateGear`) |
| `tools/bf1942-models/split_field_gear.py` | Cuts a Blender file of several items into one kit glb each under `models/gear/`, and marks the pieces that come and go |

`soldier-dress.js` hangs the extra parts after a kit's own, so every drawn
soldier wears them: bots on foot, seated and dead, the player's own body.
`kits.html` (the Kit Inspector, `kit-worn.js`) hangs them too, with a
"Gear" row that switches them all off and on: the cheap place to look at a
placement.

### Adding gear

1. Put the model under `models/` (one item per glb, its origin where it
   hangs from, y up). A file of several items: add it to `SOURCES` in
   `split_field_gear.py`, mark any piece that comes and goes in `MARKS`, run
   it, then `optimise_mesh.py --mesh-root viewer-4x viewer-4x/models/gear`.
2. Add an `ITEMS` row: `glb`, `theatre` (another model by the kit's theatre,
   e.g. `'North Africa'`), `mount`, `offset` (m), `rotation`
   (`[yaw, pitch, roll]` degrees), and `behaviour` if it reacts to play.
3. Put its id in `LOADOUTS[nation]`: `all`, a class (`Assault`,
   `Anti-tank`, `Engineer`, `Medic`, `Scout`, as `kits.json` names them), or
   a variant's `add` / `remove` (`variants.mg42`).
4. Look at it in the Kit Inspector; nudge `offset` and `rotation`.
   `tests/test_kit_gear.py` fails if an id, a mount or a model is missing.

### Adding a nation

Add `LOADOUTS.<nation>` (the `nation` of its kits in `kits.json`: British,
Soviet, US, US Marines, Japanese, Canadian). The mounts are on the BF1942
Biped's bones, which every soldier shares; if a body needs one moved, give it
a `MOUNT_OVERRIDES.<nation>` row. A nation with no loadout wears nothing
extra (tested).

### Behaviours

- `hideWhenHeld`: the item goes while that weapon is in his hands (the P38
  in its holster).
- `count: { weapon, index }`: shown while he has more than `index` of that
  weapon left, loaded or spare, less one in his hand (the stick grenades).
- Marked pieces inside a model (`split_field_gear.py` `MARKS`): `gearHide:
  'knife'` (the knife while a knife is drawn), `gearCount: 'drums'` (the MG
  42's spare drums), `gearCount: 'rockets'` (the Panzerschreck's spare
  rockets), each with its `gearIndex`.

The counts come from the player's kit (`hand-weapon.js` `kitAmmo`, now handed
to `foot-body.js`) and the bots' magazines (`bot._mags`). An item whose count
is not known yet (a grenade never raised) stays.

### Frames (for placing by hand)

- `HipPack` (slot `hip`): +x forward, +y up, +z to his right. The bone sits
  16.5 cm to his LEFT of his pelvis: z 0.165 is his middle. The belt is at
  about y 0.02. The hip pack's third piece, at the bone's origin on his left
  hip, is the P38 holster.
- `Bip01 Spine2` (slot `none`): X up the spine, Y out of his chest, Z to his
  left.
- `backpack` (slot `back`): an offset is in the bone's own frame; the slot's
  half-turn about Z turns the item only (so +x is forward, +z down there).

## What each German class wears now

| | Belt (all) | Own |
|---|---|---|
| All | gas mask canister (right rear), bayonet frog with knife (left hip, behind the holster), bread bag (right hip), canteen (on the bread bag's outside), P38 in the holster (left hip), two stick grenades (behind the buckle) | |
| Assault | | entrenching tool (left rear, blade up), mess tin (on his back) |
| Anti-tank | | entrenching tool, the rocket frame on his back with five rockets |
| Engineer | | entrenching tool (with his big pack) |
| Medic | | the game's big pack (`Bacpac_Big_ger`, tan in the desert) and the hip pack (for the holster) |
| Scout | | the hip pack, the map case (flat on his left hip), the binocular case (chest) |
| Assault, MG 42 kit | no grenades | the twin drum carrier (right front hip, both drums), the spare barrel across his back (right shoulder to left hip); no mess tin |

The desert kits wear the same, with the tan canister and the tan big pack.

## Checked (Berlin, muted, `?shots=1`)

- Every class rendered from front, back, left and right (close renders from
  the page's own renderer): the placements above.
- MG 42 kit, the player: the P38 hidden while drawn and back after; the
  knife hidden while drawn; after the first reload one drum left the carrier,
  after the second both (spare drums 2, 1, 0).
- The Kit Inspector: German assault with its nine items and the Gear row.
- `tests/test_kit_gear.py` (6 tests): the table is whole; the assault, the
  gunner, the medic and the desert canister; a nation with no loadout wears
  nothing. `test_slung_weapon`, `test_kit_graft`, `test_kit_level_js` pass.

## Not done / open

- Not looked at: crouched and prone; bots up close (dressed by the same
  code); the rockets leaving the frame (same law as the drums, not run).
- Grenades for the bots and the player count only once the item is known
  (raised, for the player); until then both stay on the belt.
- More variety (helmet nets and covers chosen per soldier) needs the models;
  the table can take a `chance` later.

## Second pass (2026-11-30, the owner in the Kit Inspector)

The owner: "the rocket holder of the bazooka class is too deep inside the
back of him, and the sniper map pouch could also be better placed, it got a
weird angle ... is there a way to preview the mg-42 class in this view too?"

- **Rocket frame:** 7 cm further back (`offset` x -0.03 to -0.10 in the pack
  bone's frame). In the inspector's standing pose it now stands clear of his
  back, its foot at the belt.
- **Map case:** turned flat against his left hip, its top at the belt (no
  turn, offset (-0.04, -0.3, -0.06) from `belt.leftFront`); it had stood out
  square to his side.
- **The Kit Inspector shows the kits as the game hands them out**
  (`kit-catalogue.js` `gameKits`): the stand-ins swapped in (the PPSh-41 on
  the Soviet medic, the TT-33, the M91s) and each class's second kit as its
  own class, "Assault (MG 42)", holding the MG 42 with its drum carrier and
  barrel. The grafted guns' poses are in the pose index but no pose matrix,
  so the catalogue adds a pair for each `poses/index.json` name the matrix
  lacks. The rack shows the MG 42 as "not extracted" (it is not in
  `models.json`); the figure is right.
- **The inspector's kits match the game** (the owner: "i also can't see the
  new soviet gun(s) in this view, we gotta have these the same as the actual
  published game"): `gameKits` also applies `KIT_SWAPS.adds` (the scouts'
  S-mine in their grenades' place, the medics' smoke grenade) and matches
  swaps without case (`kits.json` spells the medic's gun `MP18`, the swap
  table `Mp18`). Soviet kits checked: assault DP, TT-33, shovel, grenades;
  anti-tank bazooka; engineer M91 iron sights; medic PPSh-41, smoke grenade;
  scout scoped M91, bounding mine. A stand-in has a small rack entry of its
  own ("local mod", `standInEntry`).
- **Open:** the TT-33, the shovel and the smoke grenade show "no pose clip"
  in the rack and cannot be put in his hands there: the game draws them in
  third person on another gun's pose, which the inspector's pose files do
  not list.

## Third pass (2026-11-30): the slung Panzerschreck, the gunner's belt

- **The Panzerschreck on his back** (the owner: "maybe vertical alongside the
  rocket holder? it stacks too much outside atm"). The sling
  (`slung-weapon.js`) laid any gun longer than `besideMax` (1.3 m) across the
  pack, and the rocket frame counts as one, so the 1.76 m launcher lay
  diagonally across the frame. An item may now carry `slingBeside: true`
  (`ITEMS.rocketFrame`; `itemGraft` hands it on, `soldier-dress.js` marks the
  node): `slingSpot(..., { standBeside })` then stands the slung gun upright
  beside the pack, foot at the belt, on his right. Checked in Berlin, German
  anti-tank with the P38 drawn: the launcher stands upright beside the frame.
- **The MG 42 gunner's drum carrier** (the owner: "the mg-42 mag is clipping
  with the rest of the new items"): the carrier on his right front hip sat
  half inside the bread bag. First fixed by moving the gunner's bread bag back
  (a variant's `move`, `{ id: { mount, offset, rotation } }`, which stays in
  the engine); superseded by the fourth pass below.
- Not looked at: the carrier against the thigh while he runs or crouches.

## Fourth pass (2026-11-30): the belt round his back, other nations, Secret Weapons gear

The owner: "the items are not wrapping around his body, they stick too much
out ... the bread case and cantine stuff further to the back of him and give
the mg42 mag container more space on the side"; "rotate the map case 180 deg
so the side that is into the soldier comes out"; "start adding grenades,
pistol holster and pistol, knife and knife holder (should be the same as
germans) for the other countries too"; "the german special forces in secret
weapons have a cool backpack and medkit, can these be transfered ... at least
the medkit look to the stock german medic".

- **German belt, every class:** the bread bag at his right rear
  (`belt.rightBack`), turned 50 degrees to follow his hip round, the canteen
  on its flap; the gas mask canister behind him right of his spine
  (`belt.back`). The gunner's drum carrier has his right hip to itself
  (`belt.rightHip`), in front of the bread bag; the gunner's own `move` is
  gone.
- **Map case:** turned half round (`rotation` [180, 0, 0]), its buckled side
  out, flat on his left hip in front of the bayonet frog.
- **Grenades only where the kit carries them:** the assault, the anti-tank
  and the medic. The engineer has none in his kit and the scout's mine takes
  his (`kit-swaps.js` `adds`), so neither wears them now (both did).
- **Secret Weapons' elite gear** (`models/mods/xpack2`, published with the
  expansion's models; `soldier-dress.js` finds it from any tree's base):
  the German medic wears `GermanElite_Medic_backpack` (the pack with the
  red-cross medkit under it) in place of the big pack; the German assault
  wears the commando pack the elite assault and anti-tank carry
  (`BritCommando_BackPack`). The MG 42 gunner leaves it off (his spare barrel
  lies across his back). The anti-tank keeps his rocket frame, the engineer
  his big pack, the scout his radio.
- **The other nations** (`LOADOUTS` built by `belt()` in `kit-gear-data.js`):
  every nation's hip pack has the same pistol holster as the German one, so
  each wears its own pistol there (the Colt: British, Canadian, US, US
  Marines; the TT-33: Soviet; the P38: Japanese, whose kits carry it), hidden
  while drawn. The German frog with the knife on all but the Soviets (their
  melee is the shovel, `kit-swaps.js`). Two grenades on the belt front for the
  assault, anti-tank and medic (the Allied grenade; the Japanese stick
  grenade). The British and Canadian medics wear no hip pack, so they get the
  British one for the holster (`onlyIfNone: 'hip'`, which also stops the
  German desert medic, who has his own, getting a second). The Japanese hip
  pack's front pouches are deep: `MOUNT_OVERRIDES.Japanese` moves the belt's
  front 7 cm out.
- **The Kit Inspector holds the PPSh-41 as the game does** (the owner: "his
  arms are still in mp18 mode"): `kits.html` runs `ppsh-hold.js` after the
  clips, the left palm under the barrel jacket. With `?shots=1` it exposes
  `window.__kitPage` (the figure, scene, renderer, `showKit`, `kits`) for
  close renders.

Checked in the Kit Inspector (German assault, anti-tank, scout, medic and
gunner from behind, the right and above; British, US, Soviet and Japanese
assault, British, Canadian and Soviet medic, US engineer from the front left)
and in Berlin (German medic: the elite pack and medkit, the belt round his
back; no new load errors). `test_kit_gear` (13 tests) covers the other
nations' belts, no grenades for the German engineer and scout, the hip pack
only where none is worn, and the Japanese mount. Not looked at: the Soviet
medic's second grenade sits partly behind his medic pouch; crouched and prone;
the other nations' bots in a level.

## Fifth pass (2026-11-30): the knife frog, the gunner's back

The owner: "the knife on most characters are floating in the air, and ALL of
them are actually the wrong direction, they should all rotate 180 deg so the
part that clips to the belt is toward the body"; "the mg-42 mag holder is
still clipping a bit too much, move the gas mask canister and bread pouch
further ... sometimes the gas mask canister is on top of the equipment lying
down ... be creative".

- **Knife frog, every nation:** turned half round (`rotation` [180, 0, 0]);
  the model's belt loop is on its -z side, which had faced out. 1.5 cm further
  in (`offset` z 0.015): it hangs against his hip, not off it (checked on the
  German, US, US Marine and British assault, the British anti-tank, the
  German scout).
- **The MG 42 gunner's back** (`variants.mg42.move`): the bread bag and
  canteen square on his back (`belt.back`, turned to face back), and the gas
  mask canister lying across his lower back on top of them, as gunners
  carried it. His right hip is the drum carrier's alone; nothing overlaps it.
  The other classes keep the bread bag at the right rear and the canister
  upright behind.

**Later the same day:** the owner's reference photo of a gunner from behind
("another image for ideas of kit setups"). The MG 42 gunner keeps his mess
tin now, and his back is stacked as in the photo: the gas mask canister lying
across it high, against the coat; the mess tin under it at the belt; the
bread bag and canteen square below the belt; the shovel at the left rear, as
before. The photo's rolled shelter half has no model yet.
Then (the owner: "the gas mask canister is clipping the mg-42 extra barrel on
the back and that other green canister"): the canister lies 6 cm higher and
8 cm further out (`offset` (-0.08, 0.25, -0.13) from `belt.back`), on top of
the mess tin with the spare barrel passing behind it against the coat.

## Sixth pass (2026-11-30): mines, smoke, wrench; the hands in the inspector

- **Scouts:** two bounding mines on the belt front in their grenades' place
  (the German S-mine `SMine`, the others' `BoundingMine`), going as they are
  laid. **Medics:** the smoke grenade on the right front. **Engineers:** the
  wrench (`RepairPack.glb`) flat against the right hip, head up, hidden while
  in his hand; one anti-tank mine strapped flat to the outside of his pack
  (`onlyIfWorn: 'back'`: the US engineer, with no pack, goes without), gone
  once he has laid them all. Every nation.
- Weapons worn as gear hide their projectile copy and thrown trail
  (`hideNodes`; the smoke grenade's trail is a 1.4 m smoke quad).
- **The Kit Inspector runs the MG 42's hold** (`mg42-hold.js`: the left hand
  on the folded bipod leg), as it runs the PPSh-41's.
- **The MG 42 in the right hand, third person** (`graft_mg42.py`
  `POSE_OFFSET`, the pose files only): 3 cm down and 2 cm back, so the
  fingers close round the pistol grip with the forefinger on the trigger
  (they had curled round the air under it). First person unchanged.
- **The PPSh-41 in third person, held as in first person** (`graft_ppsh41.py`
  `thompson_hold`, see features/ppsh41).

## The MG 42 gunner's ammunition belt (2026-11-30)

The owner: `mg42_ammo_belt_ribbon_rigged.glb` (modelled by Codex in Blender
on our skeleton, textured by the owner; the `.blend` beside it in
`/Users/espen/Claude/ammo-belt/`), "see if you can get it to wrap around the
soldier model and hopefully map to the in game bones so it can warp
correctly instead of being attached to only one point".

- **The file:** one skinned mesh (384 vertices, the alpha-cutout cartridge
  ribbon, double-sided) on the 54 joints of the BF1942 Biped, named as every
  soldier's bones, plus a pose file's three clips. Kept as given in
  `tools/bf1942-models/kit-models/`; `split_field_gear.py` (`RIGGED`,
  `copy_rigged`) writes `models/gear/German_mg42_ammo_belt.kit.glb` without
  the clips (41 KB, its texture in the shared store).
- **Skinned to the wearer** (`viewer-4x/kit-skin.js` `skinOnto`): the mesh is
  bound to the wearer's own bones of the same names, with the file's inverse
  bind matrices, so each vertex follows its bones through every clip, stance
  and the ragdoll. The file's rest pose need not match ours (its legs differ):
  an inverse bind matrix takes a vertex into its joint's own frame.
  `soldier-dress.js` (every drawn soldier) and the Kit Inspector
  (`kit-worn.js`) take any item with `skinned: true` this way (mount `body`).
  The far-bot detail pass (`bot-visuals.js` `detailLod`) leaves skinned meshes
  alone, so it is drawn at range too.
- **Who:** the MG 42 kit (`variants.mg42.add`): over his left shoulder,
  across his chest and back to his right hip.
- **Checked:** the Kit Inspector (standing, front, back, sides, close), and
  Berlin as the player's own body in the chase view: it lies over the
  shoulder and the jacket, with the drum carrier, spare barrel and canister
  clear. Not looked at: a bot gunner up close (no German assault bot drew the
  MG 42 kit in two rounds; the bots are dressed by the same `dress`), and
  prone (the inspector's camera follows the hips).

## The medic's pack, the repainted textures (2026-11-30)

- **Secret Weapons' packs** (the owner: "the medic backpack from secret
  weapons is transparent and shiny?"): the extract marks their main material
  (`bacpac_ss_ger_DC`) blended and unlit, so it drew pale and see-through.
  An item's `opaque: true` (the elite medic pack and the commando pack) makes
  its materials solid and lit when hung (`kit-skin.js` `makeOpaque`, in
  `soldier-dress.js` and the Kit Inspector); the expansion's own files are
  left as they are.
- **The owner's repainted textures** (more bleed past the seams: the first
  had white rims along them), kept in `tools/bf1942-models/kit-models/
  textures/` by the source image's name; `split_field_gear.py` takes one over
  the image baked into the source file (`TEXTURES`). All eleven: bayonet frog,
  binocular case, bread bag, canteen, drum carrier, entrenching tool, spare
  barrel, map case, mess tin, rocket frame and rockets.

**Published 2026-11-30** (Worker version 702d090f, with the ammo belt, the medic pack fix, the repainted gear textures, the sights misalignment and the aircraft smoke and contrails): 33 changed files read back from 1942reforged.com byte for byte (the bread bag after the edge cache let go of the old copy).

## Seventh pass (2026-12-03): every other nation's own gear

The owner: "add these new soldier details to each class/country. I've
already done Germany, so you can use this country as a reference", with
`/Users/espen/Claude/soldier_equipment_by_country 2/` (USA, Britain, Soviet
Union, Japan, and Germany again), one glb per item and a `CLASS_GUIDE.md` per
nation. Kept as given in `tools/bf1942-models/kit-models/{usa,britain,soviet,japan}/`.

- **Models:** `split_field_gear.py` `WHOLE` writes each file whole to
  `models/gear/<Nation>_<item>.kit.glb` (51 parts, 760 KB, 512 px textures in
  the shared store after `optimise_mesh.py`). The German parts it rewrites
  came out byte for byte the same. **The Soviet set came unpainted** (a grey
  "paint me" material, no texture): `PAINT` gives each piece a stand-in
  colour (khaki canvas, darker web, the grey-brown greatcoat, painted steel)
  until the owner paints them.
- **What is new in the engine (`kit-extras.js`):**
  - `onlyIfPrimary`: gear for one gun only on the kit that carries it.
    `LOADOUTS` is keyed by nation across the mods, so without it Road to
    Rome's British assault (a BAR) and the Canadian (a Johnson) would wear
    Bren gear.
  - The PIAT carrier's three bombs go as the anti-tank's spare rockets do
    (`gearCount: 'piatBombs'`, counted against the Bazooka his kit carries).
  - The Soviet spade leaves its carrier while it is his melee in hand
    (`gearHide: 'shovel'`; the shovel stands in for the knife, `kit-swaps.js`).
- **Who wears what** (`kit-gear-data.js`, `US`, `US_MARINES`, `BRITISH`,
  `SOVIET`, `JAPANESE`, hung after the shared belt of the fourth pass). The
  guides' "Support" is the assault here: his is the light machine gun.

| | All | Assault | Anti-tank | Engineer | Medic | Scout |
|---|---|---|---|---|---|---|
| US | canteen (right rear), T-handle shovel (left rear) | BAR belt section (right hip, BAR only) | bazooka bag (long, right hip) | CS-34 tool pouch (right front), M1928 haversack (his back: no game pack) | first-aid pouch (back of belt) | BC-611 radio (right hip; the game radio is on his back) |
| US Marines | the same, and the first-aid pouch | as US | as US | as US | | as US |
| British, Canadian, SW commandos | water bottle (right rear) | respirator bag (left rear), entrenching tool (back), Bren wallet (right hip) and spare barrel bag (across his back), both Bren only; groundsheet roll on his pack | respirator bag, entrenching tool, PIAT carrier on his back (3 bombs), mess tins | tool satchel (left rear), pick mattock (back), wire cutters (right front), groundsheet roll | respirator bag, entrenching tool, groundsheet roll | respirator bag, entrenching tool, mess tins |
| Soviet | flask (right rear), short spade (left rear, where the others' knife frog is) | veshmeshok, mess pot | AT crew wallet (back) | sapper bag (back), rifle pouch (left rear) | veshmeshok, PPSh drum pouches (back of belt) | field-glass case (right hip), rifle pouch, mess pot |
| Japanese | water bottle (right rear), haversack (back) | field pack with the hango on it, LMG magazine bag (right hip, Type 99 only), short spade | field pack and hango, crew satchel (right hip) | short spade, rope on his big pack | field pack and hango | compass case (left rear) |

- **Placement rules found on the way:**
  - The front of every nation's belt is the game's own pouches, and the
    chest is behind his arms while he aims, so the new gear is on the back
    half of the belt and the hips. The BAR belt, the Marines' first-aid
    pouch, the scout radio and the Soviet field-glass case were tried on the
    chest first; there they could not be seen.
  - A pack (`onlyIfNone: 'back'`) only where the game's kit has nothing on
    its back: the US engineer's haversack, the Soviet assault's and medic's
    veshmeshok, the Japanese assault's, anti-tank's and medic's field pack.
    The scouts' game radio keeps their backs.
  - In the pack frame (`pack`), an offset's +x is forward, +y to his right,
    +z down (measured).
- **At most 10 extra parts on any kit**, the German ceiling.
- **Not used:** the USMC P41 pack and the US M1936 musette (every Marine and
  US class that would take one already wears a game pack or the radio; they
  could replace a game pack if the owner wants), the Soviet greatcoat roll
  (the Soviet soldier mesh already has one across his body), and the Japanese
  cartridge pouches (the Japanese hip pack's front pouches are the same
  thing). No gear for Road to Rome's French and Italians: no models.
- **Checked:**
  - The Kit Inspector, every class of the US, US Marines, British, Canadian,
    Soviet and Japanese kits, from the front, both sides and behind,
    standing.
  - Iwo Jima and Kursk with 16 bots, muted: every bot kit's gear loads (16
    Pacific parts, 8 Soviet ones), no 404 on a new part, no shader program
    failed, 88 and 84 fps before deploying.
  - `tests/test_kit_gear.py`: 18 tests, adding each nation's own gear, packs
    only where the back is free, gun gear only with its gun (the Canadian,
    Road to Rome's British, Secret Weapons' commandos), and the Soviet
    spade with no frog.
- **Not looked at:** bots up close in a level (the same `dress` code as the
  German bots), crouched and prone, running (the long bazooka bag against
  the thigh), the PIAT bombs leaving the carrier in play, and the mod kits in
  the inspector (checked through the table only).

## Eighth pass (2026-12-03): the owner's review

The owner, on the seventh pass in the Kit Inspector: "alot of floating items,
some clipping issues like the british engineer, something is clipping on the
mine on his back. I think the shovel is upside down no? The backpack on the US
soldier engineer is offset ... and the us engineer should also have a mine",
then: "all classes and countries have the holster and hand gun not fitting
each other as in one is the wrong direction ... even the old german ones. fix
all".

Found by measuring, in the inspector, every gear item's distance to the
soldier and his other parts (vertices in world space, every vanilla kit), and
each pack's back face in its own bone's frame:

| What | Was | Now |
|---|---|---|
| Japanese hango (`jpHango`) | 8.8 cm behind the field pack | against it (pack back 17.7 cm behind the bone) |
| Japanese rope (`jpRope`) | 9 cm behind the engineer's mine | coiled flat on top of his pack, so it stays put when the mine is laid |
| Japanese spade (`jpSpade`) | hung clear behind the thigh | 9 cm higher, against the left hip |
| British groundsheet (`brGroundsheet`) | 8 cm off the medic's pack; through the engineer's mine | rolled on top of the medic's small pack; the medic's only (under the pack it ran through the slung respirator) |
| British Bren barrel bag | over the pack, ends 10-20 cm off his back | flat on his back under the pack, left shoulder to right hip (left hip to right shoulder ran through the respirator and the e-tool) |
| PIAT carrier | 4-7 cm off his back | against it |
| US Marine engineer's mine (`packMine`) | 5-7 cm off his thinner pack | against it (`MOUNT_OVERRIDES['US Marines'].pack`) |
| US engineer's haversack | 13 cm to one side | centred |
| US engineer | no mine | `haversackMine`, the anti-tank mine on the haversack, gone once laid |
| US T-handle shovel | blade down | blade up in its carrier, the handle down and back (the M1910 way) |

**The holstered pistols** (P38, Colt, TT-33, so every nation, the German
kits included): the game's hip pack holster (the same mesh on every nation)
tapers to a narrow foot under its rear half, with the wide top running
forward: it is cut for the butt forward, a cross-draw on the left hip. The
pistols hung butt to the rear, the grip out of the back of the holster and
the barrel down its front edge. Now turned round (`rotation: [90, -90, 0]`).
The holster is also small for them, 11 cm across the top against 15 cm of
pistol, so even turned the grip stood 4-5 cm out of its front: they are
drawn at 0.8 (`scale`, new: `kit-extras.js` passes it, `soldier-dress.js` and
`kit-worn.js` apply it), which puts all of the P38 and all but the top of
the Colt's and TT-33's grips under the flap.

**Clipping.** A second sweep measured, for every pair of parts, how much of
one lies inside the other's box (its own frame, 1 cm in from each face), then
looked at each hit:

| What | Was | Now |
|---|---|---|
| British entrenching tool | lying 51 cm wide across the back of the belt | upright at the back of the belt |
| British respirator bag | through the knife frog | slung on his left side above the belt |
| British engineer's satchel | through the big pack once raised | at the back of the belt |
| British pick mattock | through the satchel | upright on the left of the big pack, head up; only with a pack |
| Japanese spade | blade out sideways | upright on the left hip, blade down (as the Soviet one: the way both armies carried it) |
| Japanese compass | inside the front pouches (79%) | on the right hip |
| Japanese medic's grenades | 4 cm off his belt (the front's 7 cm push is for the other classes' big pouches) | through his belt (`stickGrenadeNear1/2`) |
| Soviet spade and sapper bag | spade sideways; bag through the hip pack | spade upright on the left hip; bag at the back of the belt; the rifle pouch off the engineer |
| Soviet medic's grenades | one half inside his medic bag | beside it, before the smoke grenade (`grenadeAlliesBeside1/2`) |
| US first aid pouch (Marines) | through the shovel | 15 cm further round the back |

**Secret Weapons: the belt on the wrong hip.** Sweeping the expansion kits
found the commando assault's whole belt standing 10 to 27 cm off his right
side. The `HipPack` bone hangs off `Bip01 Spine` at one place in every
vanilla and Road to Rome pose and 171 of Secret Weapons' 186; the other 15,
the poses for the BrenLMG, the two knives, the Gewehr 43 and the shotgun, put
it on his right hip, turned 16 degrees (12 cm further back for the last two).
So the Bren-carrying commando wore it there, and any commando or elite
soldier's belt would jump there with his knife drawn. The belt's items now
hang on their own frame, `kit-extras.js` `beltFrame`: an empty node beside
the bone, at the bone's usual place, made once per figure (`belt: true` on
every `belt.*` graft; `soldier-dress.js` and `kit-worn.js` hang them there).
The game's own hip pack, and the pistol in its holster, stay on the bone, as
the game draws them. The commando is also slimmer at the hip: the Bren wallet
stood 4 cm off him (`MOUNT_OVERRIDES['British Commandos']['belt.rightHip']`).

Checked: the inspector, every kit of the three trees measured twice, against
any part and against his body and the kit's own worn parts alone (not the
gun in his hands): nothing more than 3.5 cm off him except items resting on
other items (the US engineer's mine on his haversack, the Japanese hango on
the field pack, the German canteen and the MG 42 spare barrel on the bread
bag, as before). The
overlaps left are a bag resting under or against a pack (the British
respirator under the assault pack, the radio and the PIAT carrier; the
Japanese crew satchel against the water bottle behind it), the wrench through
the belt, the knife frog touching the US shovel blade, and the German ones
approved before. The moved items looked at from behind and the side, the US,
German and Soviet holsters close up, a commando with his knife drawn (the
belt stays). Iwo Jima with 16 bots and Telemark (Secret Weapons) with 16,
muted: the gear loads, 16 belt frames on Telemark, no new error.
`tests/test_kit_gear.py`: 21 tests, adding every engineer's mine, the
holstered pistols' turn and size, and the belt frame (the vanilla pose's own
`HipPack` place). Not looked at: crouched, prone and running with the moved
items. The French and Italians (Road to Rome) wear no extra gear: they were
never in the owner's sets.

**Second review (2026-12-03).** The owner: "pickaxe kinda floating on the
brit engineer, japanese engineer: I love the rope, but half of it is
floating ... all american shovel placement need to be rotated to lay flush
with the belt, after this publish".

| What | Was | Now |
|---|---|---|
| British pick mattock | straight up the pack's side, the helve 2 to 10 cm off it (the pack narrows to its foot) | leaning in 12 degrees, the helve along the pack's side |
| Japanese rope | flat on the pack's top, its back half over the slope down to the mine | tipped back 35 degrees onto that slope |
| US shovel (every US and Marine kit) | square to his side, its back edge 15 cm out where the belt rounds his back | turned 50 degrees, flat on the belt; the knife frog no deeper into it than before |

Checked in the inspector from the owner's angles; the kit tests pass.


## The owner's repainted national gear (2026-12-03, evening)

The owner sent `/Users/espen/Claude/soldier_equipment_by_country 3/`: new
textures on every US, British, Japanese and Soviet item (the Soviet set now
carries its own 512 px diffuse texture, no longer the "paint me" grey); the
German files are the same as before. The files in
`tools/bf1942-models/kit-models/{usa,britain,soviet,japan}/` are these, byte
for byte (the Soviet `CLASS_GUIDE.md`, which now says the set carries
embedded 512 x 512 textures, copied over 21:30), and `models/gear/` was
rebuilt from them (all stamped 19:39:52;
no session note says which session did it). `PAINT` in
`split_field_gear.py` now does nothing: it only colours a piece with no
texture, and every Soviet piece has one. It is kept for an unpainted set.

- **Checked (21:25):** `split_field_gear.py --tree` into a scratch folder
  gives the same bytes for all 51 cut parts as `viewer-4x/models/gear/` (the
  52nd, the rigged ammo belt, has its texture moved out by
  `optimise_mesh.py` afterwards, as before). The Kit Inspector, muted: the
  Soviet assault (flask, spade, veshmeshok, mess pot, their textures loaded
  from the store) and the US engineer.
- **Already live:** all 107 gear files (52 parts and their store textures)
  read back from 1942reforged.com byte for byte against
  `out/deploy-4x/site`; the German drum carrier's texture is served through
  its alias (`deploy/aliases.json`) with the same bytes. They went out with
  an earlier deploy that day, so this pass deployed nothing.
