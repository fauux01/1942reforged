# Secret Weapons shotgun for the Allied engineers

Asked for on 2026-12-15: the Secret Weapons (xpack2) shotgun as a weapon the
British, US Army and US Marine engineers can pick, as the German assault got
the Panzerfaust (`features/panzerfaust`).

## How it plays

A class offers two weapons, never three (decided with the owner on
2026-12-15, after a first build put the shotgun in slot 7 beside the rifle).
The shotgun is a second kit on the class screen's switch, in the rifle's
slot, like the German assault's MG 42:

- **US engineers (Army and Marines):** the M1 Garand, plus one second
  choice that depends on the map:

  | Second choice | Maps |
  |---|---|
  | Shotgun | Guadalcanal, Iwo Jima, Wake, Invasion of the Philippines, Bocage, Eagle's Nest, Mimoyecques, Peenemunde |
  | M1 Carbine | Omaha Beach, Battle of the Bulge, Market Garden, Anzio, Salerno, Gothic Line, Coral Sea, Midway |

  The shotgun maps are the Pacific islands, the hedgerows and the raids,
  where the fighting is close. The carbine maps are the open Army fronts and
  the carrier maps.
- **British engineers:** the No. 4 or the shotgun, on every map.

It is the game's own xpack2 weapon unchanged: six shells, five reloads, 1.5
shots a second, five pellets a shot at 200 m/s, damage falling off from 40 m
to 80 m, reloaded a shell at a time. About a third of those kits' bots take
it, always fewer than take the rifle, using xpack2's `ShotgunAI` row out to
50 m. `?shotgun=0` leaves it out; `?carbine=0` leaves out the carbine.

## The pieces

- `graft_shotgun.py` builds it into the vanilla tree from the xpack2
  archives. Mod trees inherit vanilla's models, so Road to Rome and Secret
  Weapons levels find the same files:
  - the 3P model, xpack2's `Shotgun.glb`, its texture paths one tree up;
  - first-person rigs from `extract_viewmodel.py --mod xpack2` for the
    British and Marine soldiers (the US soldier is a painted pair on the
    British rig, as the extractor writes it), merged into
    `viewmodels/index.json`;
  - poses from `extract_pose.py --mod xpack2` for all eight vanilla
    soldiers (any of them can pick up a dropped engineer kit, as with the
    Panzerfaust), the
    `Shotgun` grip's gait glb and its `gaits.json` rows;
  - xpack2's `Shotgun` row in `sounds/weapons.json` and its mp3s;
  - the weapon bar's `icon_shotgun` sprite in vanilla's and Road to Rome's
    `hud.json`;
  - the pellet's material (259), its attack row and `shotgunprojectile` in
    vanilla's and Road to Rome's `damage.json`. Without them the pellets
    would hit for nothing.

  The fresh extracts' images are pointed at the store copies the tree
  already holds, by name, before `optimise_mesh.py` runs. The store refuses
  the extractor's own decode otherwise.
- `kit-swaps.js`: the `variants` rows. A kit's variant may be a list, each
  entry with its own `levels` (`variantList`), so the US engineers' carbine
  and shotgun share the switch without ever both showing. `aiRows.Shotgun`
  fills the AI row only where a tree has none, selected by the replaced
  rifle's key, so xpack2's commando keeps his own.
- `tests/test_kit_swaps_shotgun.py`: the kits, the slot, the maps' pairs and
  the AI row.

Re-run after a re-extract:

    python3 graft_shotgun.py
    python3 optimise_mesh.py --mesh-root viewer-4x viewer-4x/models/Shotgun.glb \
      viewer-4x/models/viewmodels/*__Shotgun.fp.glb viewer-4x/models/poses/*__Shotgun.pose.glb \
      viewer-4x/models/poses/gaits/Shotgun.gait.glb

## Checked (2026-12-15, `&mute=1`, WebGPU)

- Guadalcanal: the engineer's switch reads M1 Garand | Shotgun. Picking the
  shotgun spawns him with the Marine's own rig (`USMarineSoldier__Shotgun`),
  six shells. It fires (6 to 5) and the reload goes back to six.
- Omaha Beach: M1 Garand | M1 Carbine, no shotgun.
- El Alamein: No. 4 | Shotgun. Picking the shotgun spawns him with
  `BritishSoldier__Shotgun`.
- From the first (slot 7) build, still true of the same files: the fire,
  shell and reload sounds, the pose and the gait load, and in third person
  he holds the shotgun.

## Shells: buckshot and slugs (2026-12-15)

Asked for: realistic speed, spread and drop, and a switch between a
spreading load for close range and slugs for range. `viewer-4x/shotgun-shells.js`,
for the human's shotgun only; bots keep retail's shell. `?shells=0` turns it off.

| | Buckshot (00) | Slug (28 g Foster) |
|---|---|---|
| Projectiles | 9 balls | 1 |
| Spread | 2-D normal, 7 mrad (2.8 cm a metre), cut at 3 sigma, on one deviation draw | the weapon's cone x 0.6 |
| Muzzle speed, drag k | 400 m/s, 0.0085 | 475 m/s, 0.0055 |
| Damage a hit (head / chest / limbs) | 9 / 5 / 3 | 40 / 32.5 / 15 |
| Falloff | full to 30 m, 40 % at 60 m | full to 60 m, 60 % at 120 m |
| Carried | the tube of 6 + 3 refills (24) | the same, 24 |
| Recoil | the weapon's | x 1.6 |

What it adds up to on a 30 HP man: buckshot kills in one shot to about 20 m and
in two to about 35 m, and is unreliable past 40 m. A slug on the head or body
kills out to about 60 m. A slug falls about 20 cm over 100 m.

Why these numbers: retail's xpack2 shell is five balls on fixed barrel turns, a
ring about 1.1 degrees out with nothing in the middle. At 25 m that ring frames a
man's chest and misses him, and retail flies it at 200 m/s with no gravity. The
drag figures come from Remington's published velocities: 00 buck goes from
1325 ft/s to about 900 ft/s over 50 yd, and the slug from 1560 ft/s to 977 ft/s
over 100 yd.

- **B** swaps the load: the arms play the reload (the gun's own 3 s
  `reloadTime`), and no round moves; each load keeps what was in its tube.
  It runs through `hand-fire.js` `startReload({ keep: true })`, so it is
  refused where a reload would be (mid-reload, mid-fire-cycle, items locked),
  and when the other load is all gone. No soldier control map binds B. The ammo box's "Mags" word names the
  load (Buck, Slug, and "Slug..." while swapping).
- How it is built:
  - Two kit ammo entries, `Shotgun` and `Shotgun#slug`, so each load keeps its
    own tube.
  - Two attacker materials, 9001 and 9002. Each copies the rows of 259 (the
    retail pellet) with the soldier rows 40, 41 and 42 replaced.
  - The pull's pattern is laid on the barrels in `group.beforePull`
    (`gunfire.js` `fireShot`).
  - The flight law is picked by `group.ballisticAs` (`round-launch.js`).
  - The slug's row is in `ballistics.js` `MUZZLE`.
- Checked in the pane (Guadalcanal and El Alamein):
  - A pull puts out 9 rounds at 400 m/s, k 0.0085. They sit 1 to 13 mrad off
    their mean, which is what a 7 mrad normal gives.
  - After B, one round at 475 m/s, k 0.0055.
  - The two tubes count apart. Buck 5/3 after a shot, swap: the reload clip
    plays, the box reads "Slug..." then Slug 6/3; swap back: Buck 5/3.
  - The load survives a swap to the knife and back.
- `tests/test_shotgun_shells.py`: 86 % of balls inside 14 mrad, nine balls and
  one slug, the slug's cone, and the damage rows.
- Shortcut: a round is priced by its group's current load when it lands, so a
  round still in flight across a swap is priced as the new load. The swap
  outlasts any pellet's flight inside its damage range.

## The hip pack (2026-12-15)

In third person the Marine engineer's hip pack hung in the air off his right
side with the shotgun, and not with the Garand. xpack2's soldier skeleton
mirrors the `HipPack` frame: rest z -0.16 against vanilla's +0.16. Its
shotgun poses and gait also animate `HipPack` and `backpack`, which vanilla
poses leave alone, and the page takes a frame's rest from the pose file. So
`graft_shotgun.py` `strip_gear_tracks` now does two things to the grafted
poses and the gait:
- drops the tracks on those two frames;
- copies the frames' rest from a vanilla pose of the same soldier.

Checked on Guadalcanal: both pouches sit on the belt, as with the Garand.

## The casing (2026-12-15)

The rig's casing hangs off `e_shell_Shotgun`, an xpack2 bundle the vanilla
effects library did not hold. A bundle the library lacks is not played, so
the baked casing stayed parked at the eject port, in front of the camera,
for its second of life. `graft_shotgun.py` now bakes the two xpack2 bundles
(`e_shell_Shotgun`, `e_MuzzShotgun`) alone, with `extract_effects.py --only`,
into `maps/_shared/effects-grafts.glb`. The page reads that file behind the
mod's own library (`effects.js` `setGrafts`), in the vanilla tree only. It
also adds the casing's `shells.ssc` row to `effects.sounds.json`.

The 3 textures stay embedded (36 KB). `optimise_mesh.py` refused the file,
because one texture-store file, `e9/e947da...webp`, does not hold the pixels
its name says. That store fault was there before this change; the `.gz` was
written by hand.

## Open

- Pellet and slug damage is checked against the tables, not by shooting a
  bot. The
  material 259 rows match xpack2's `damage.json` exactly, and they hit the
  soldier groups 40-45. A scripted shot at a bot (teleport, aim, trigger)
  did no damage, but it did none with the Garand either, so the script
  missed, not the gun.
- No icon of its own for the deploy screen's class picture.

## The class picture (2026-12-15)

The deploy screen's engineer row shows Secret Weapons' own picture for the
shotgun kit: `kits/Kit_AlliesEngineer_Auto5`, the Commando engineer's (the
Auto-5 with a pack). `graft_shotgun.py` copies it with the weapon bar's icon
into vanilla's HUD pack and lists it in vanilla's and Road to Rome's
`hud.json` (`ICONS`); the shotgun variants carry it as their `kitIcon`
(`kit-swaps.js` `SHOTGUN_KIT_ICON`). The Garand choice keeps the engineer's
own picture.
