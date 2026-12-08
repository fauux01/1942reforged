# The PPSh-41 (`PPSh41`)

**Status:** built 2026-11-29 in the 4x tree, checked in the local page
(Kursk, Soviet medic, muted); published to 1942reforged.com on 2026-11-30
(Worker version 6a3e69e9), see "Published". Local mod, not retail: vanilla
BF1942 gives the Soviets the MP18.

The owner, 2026-11-29: a PPSh-41 model (`PPSh41_refined_v6.glb`) to replace
the MP18 the Soviet kits carry; then, on the first build: "probably use like
thompson or stg 44 arms instead? idk, also the magazine reload is downwards,
while the mp18 is sideways which would be wrong, your call mate, whatever is
easiest".

## What it is

- **The model:** `tools/bf1942-models/weapon-models/ppsh41.glb`, the owner's
  file as given. It is built in the MP18's own weapon frame (barrel down -z,
  up +y, metres, the same 0.78 m length) and uses the MP18's node names:
  `Mp18Complex` (the body), `Mp18Mag` (the drum, its own node), `Mp18Plupp`
  (the bolt handle), `Mp18Trigger`, the flash bundle `e_MuzzThomp` at the
  muzzle (z -0.342) and the shell bundle `e_shell9mm` placed so its casing
  leaves at the port (`REF_Shell_ejection`). Its `REF_*` empties: the ADS eye,
  front post tip, rear notch, both hands, the magazine socket, the shell
  ejection, the bolt and trigger pivots. One 512 px base-colour atlas with
  alpha (the jacket's cooling holes, `MASK`); it is in the tree's shared
  texture store (`textures/`), as every other gun's.
- **Who carries it:** every Soviet kit that carried the MP18
  (`kit-swaps.js` `nations.Soviet`, `Mp18: 'PPSh41'`): vanilla's `Rus_Medic`,
  the only one. Neither expansion pack has a Soviet kit. Bots of that kit carry
  it too, with the MP18's AI row (`aiWeapons.PPSh41` = the MP18's, written by
  `applyKitSwaps`). `?ppsh=0` keeps the MP18.
- **Its name:** "PPSh-41" in the kill line (`kit-swaps.js` `DISPLAY_NAMES`)
  and on the class screen (`ui/map-copy.js`).
- **Its icon:** the MP18's bar icon (`Weapon/Icon_japMg.tga`), as the kit had.
  The owner has made none for it.

## Its numbers (INVENTION, from the real gun; `graft_ppsh41.py` `STATS`)

| | PPSh-41 | MP18 (before) |
|---|---|---|
| Rate | 15 a second, **900 a minute** | 9 (7.5 a second on the 30 Hz timer) |
| Magazine | **71-round drum**, 3 in all (213 rounds) | 32, 5 in all (160) |
| Reload | 4.8 s (the Thompson's; its clip is 4.76 s) | 4.3 s |
| Round | the MP18's `Mp40Projectile` (its damage row) | same |
| Muzzle velocity | **488 m/s**, drag k 0.00178 (`ballistics.js` `ppsh` row: 269 mm barrel, 7.62x25 Tokarev 5.5 g, the TT-33's k) | 380 m/s |
| Recoil a round | up 0.15..0.19, side 0.12 | up 0.21..0.25, side 0.1 |
| Spread added a round | 0.25 | 0.35 |
| Tracers | every second round (`tracers.js`, SMG) | same |

- **Why 900:** the page fires on a 30 Hz tick (`fire-timer.js`); every
  `roundOfFire` from 15 to 29 gives a round each second tick, 30 gives 1800.
  The real 900-1000 can only be had as 900. Measured: 30 rounds in 2 s of
  stepped frames.
- **Why the drum:** the owner's magazine is a drum (14 x 15 cm face, 7 cm
  deep, axis along the barrel), so the 71-round drum, not the 35-round box.
  Three drums, the loaded one and two spare, is about what a Red Army
  submachine gunner carried and a little more ammunition than the MP18 gave.
  The per-round kick and spread are lighter than the MP18's so 15 a second
  climbs about as the MP18's 9 did.
- **Sound:** the MP18's samples (`weapons.json` `PPSh41` is a copy of its
  `Mp18` entry). Each round is its own one-shot, so the faster rate stacks
  them closer.

## How it is built: `tools/bf1942-models/graft_ppsh41.py`

Idempotent: it starts from the donors' files each time. Re-run it after the
viewmodel, pose or sound extractors rewrite their files, then
`optimise_mesh.py --mesh-root viewer-4x` over the three glbs (it writes their
`.gz`).

| Writes | From |
|---|---|
| `models/PPSh41.glb` (third person: drops, pickups; the bots' numbers, its own `extras.weapon`, which `bot-barrels.js` `botWeaponData` reads) | `models/Mp18.glb`, part for part |
| `models/poses/RussianSoldier__PPSh41.pose.glb`, its index entry; `gaits.json` `weaponGrip.PPSh41 = Mp18` | the Russian's MP18 pose; the MP18's gait clips |
| `models/viewmodels/BritishSoldier__PPSh41.fp.glb`, the rig and pair entries | the Thompson's first-person rig (`BritishSoldier__Thompson`) |
| `models/sounds/weapons.json` `PPSh41` | the MP18's entry |

**Third person** keeps the MP18's poses and clips: the owner's gun is in the
MP18's frame, so the meshes go where the MP18's were, the parts at the
owner's places, the flash and shell at the owner's muzzle and port.

**First person is the Thompson's rig** (the owner's call above). The first
build used the MP18's rig: its left hand holds the MP18's magazine out on the
gun's left side, so with the PPSh it gripped air, and its reload pulls that
magazine out sideways. The Thompson's reload takes its magazine down and out
of the frame with the left hand, as a drum comes off.

- The gun sits at `THOMPSON.offset` (0, -0.01, -0.07) in the Thompson's
  frame: the right palm on the PPSh's trigger (z 0.127). The near pass's
  field of view is narrow (`fov1p` 0.47 rad); the right hand's ideal place,
  9 cm further forward and 3 cm lower, takes the gun out of the bottom of the
  frame (tried in the page).
- The Thompson's magazine track carries the drum: each key's change from the
  Thompson magazine's rest, put on the drum at its own seat, plus a 5 cm drop
  out of its socket as it leaves (`DRUM_DROP`). Played on its own, the drum
  goes 0.7 m down between 0.4 s and 1.6 s and is back on its seat after;
  in the page at 0.9 s it was 0.45 m down with the hand, and seated by 1.5 s.
- The Thompson's cocking knob (`ThompsonFlerp`) loses its mesh; the PPSh's
  bolt handle and trigger stand still. After the drum is seated the Thompson's
  left hand reaches over the top for its knob; the PPSh's handle is on the
  right side. A small mismatch, left as it is.
- The numbers are the MP18's (round, sound script, cross, ammo bar) under
  `STATS`; the camera and zoom places are the Thompson's, which go with its
  arms. The pairs are the Thompson rig's plus the Russian's (his sleeves and
  skin).

## The left hand: `viewer-4x/ppsh-hold.js`

(Since 2026-12-04 the pass also runs for the M1 Carbine, `PPSH_HOLD.weapons`,
reads two more marks off a hold node, `reloadReach` and `holdShift`, and
moves the right hand when a `rightHand` node is there:
features/m1-carbine, "The hands, the cocking and the length".)

After the clips have posed the body, the left palm goes to `PPSh41 left
hand` (`LEFT_HOLD`, under the front of the barrel jacket, (0, 0.005, -0.15)
in the owner's frame) with the seat IK's two-bone solver, the way
`mg42-hold.js` puts the MG 42 gunner's hand on its leg. In first person the
Thompson's own hand is about 7 cm below the jacket; on the MP18's
third-person bodies it is out at the MP18's side magazine. Through a reload
the hand lets go to the clip (eased over about 0.12 s). Called from
`arms-rig.js` (first person), `foot-body.js` (the player's own body, while
the PPSh is in hand) and `bot-visuals.js` (bots within 50 m). The slung copy
on the back has its `ppshHold` mark taken off (`slung-weapon.js`), as the
MG 42's are, so a man with his pistol out does not reach behind him.
`?ppshhold=0` turns it off.

The owner's `REF_Left_hand` is on the drum's lower rear. A hand there was
tried first: the drum hangs below the frame at the hip, so the hand went out
of view. It is kept in the body's extras (`ppsh41Refs`) with the other
reference points.

## Checked (Kursk, Soviet medic, muted, `?shots=1`)

- The loadout `Rus_Medic` -> `PPSh41` on rig `RussianSoldier__PPSh41`, 71
  rounds and 2 spare drums; `weaponStats` 15 a second, `Mp40Projectile`, the
  MP18's sound script; the hold's error 0.
- Screenshots: at the hip, the left hand under the jacket and the right on
  the gun; mid-reload the drum down out of the frame with the hand; at 1.5 s
  the drum seated; down the sights, the front post on the centre.
- Rate: 30 rounds in 2 s of stepped frames (`__renderOnce`, 0.1 s steps).
- A reload changes a whole drum (retail's rule): after two reloads the spare
  count is 0, and a third is refused.
- Bots (on the test yard, `botCount=24`): two Soviet medics with the PPSh-41
  at 15 rounds a second and 71-round drums. The first build left the
  third-person file's `extras.weapon` block as the MP18's, and they fired 9
  a second from 32-round magazines; the build now writes `STATS` there too.

## What the owner's file is missing or could improve

- **No hand grips matched to our rigs.** `REF_Right_hand` and
  `REF_Left_hand` are useful, but BF1942's first-person clips are fixed per
  gun, so the hands land where the donor gun's clips put them; the PPSh sits
  where the right palm meets its trigger and the left hand is moved by
  `ppsh-hold.js`. A grip pose (a left-hand point that is visible at the hip,
  under the jacket, and a right-hand point with its wrist angle) would help.
- **The magazine node is named `Mp18Mag`, the bolt `Mp18Plupp`.** Fine for
  the build (it keys on them), but plain names (`Drum`, `BoltHandle`) would
  say what they are.
- **The jacket's texture is near black.** The cooling-jacket strip of the
  atlas is RGB about (4, 5, 5); the rest of the steel is about (35, 40, 41).
  In the game the jacket reads as a black tube beside the blued receiver.
- **The texture is 512 px** for the whole gun, which is soft this close to
  the eye in first person; 1024 would hold up better.
- **The drum is a little small** for a 71-round drum (about 15 cm across;
  the real one is nearer 20 cm).
- **ADS:** the front post and rear notch are on the centreline and level
  (`REF_Front_post_tip`, `REF_Rear_notch`, both y 0.0892), so the page's
  sight finder lines them up. The eye sits close behind the rear sight; tune
  with `?adstune=1` (`ads.js` `ADS.tune.PPSh41`).
- **No weapon-bar icon** of its own; it shows the MP18's.
- Scale and axes are right: metres, the MP18's frame; nothing to fix there.

## Not done

- Third person was not looked at closely: the bots carry it with the
  MP18's pose and the owner's meshes, and `ppsh-hold.js` runs on them, but no
  close screenshot of a bot's hands was taken.
- The carried MG 42's third-person file had the same unwritten block (the
  Bren's 9 a second and 30 rounds); fixed 2026-11-30, see
  `features/mg42-lmg`, "The bots' rate and drum".

## Tests (2026-11-30)

`./scripts/verify.sh --skip-e2e`: only the known failures (`test_audit_sides`,
`test_bot_names` 64x64, the Custom Game dialog's version, `CrossHairColorTests`)
and the stop at "no level archive for bf1942/Kasserine_Pass". That stop ends
the tool tests at `test_effects`, so every module after it did not run; the
ones that read these files were run by hand (`tests/`, `PYTHONPATH=..`):
`test_kit_level_js`, `test_slung_weapon`, `test_viewmodel_rigs_on_disk`,
`test_weapon_sounds_on_disk`, `test_kit_poses_on_disk`, `test_pose_bases`,
`test_map_entry`, `test_viewmodel`, `test_gore_classes`,
`test_features_catalogue`, `test_seat_spawn_rig`, `test_replay_viewmodel`,
`test_kit_poses`, `test_soldier_skin`, `test_mode_statics`, `test_hand_heat`,
`test_tracer_scale`, `test_weapon_bar`, `test_weapon_words`: all pass but
`test_viewmodel_muzzle` and `test_viewmodel_level_skin` (failing before this
work, `features/mg42-lmg`), three of `test_level_art`'s feed-cover tests and
`test_remote_levels`' keep list (neither reads a file this work changed; they
count this machine's level trees).

## Published (2026-11-30)

The owner: "publish everything, inlcuding the test map, it's fine it's hidden
from the main menu, but is accessible as a direct url". `deploy_list.py
--site out/deploy-4x/site`, then `npm run build && npm run deploy` from
`tools/bf1942-models/deploy`: 27 files sent (15,011 already there), Worker
version `6a3e69e9-7b40-4a0d-bb9a-aba8880abe58`, on 1942reforged.com and
www.1942reforged.com. The PPSh-41, the test yard and the MG 42 bots' fix went
up together, with whatever else in the tree had changed since the last
publish.

- **Read back byte for byte** (`curl`, no cache): all 33 files of this work
  match: the twelve changed modules and `map.html`, the PPSh's three glbs and
  its texture, the four index and sound files, `MG42LMG.glb`,
  `maps-test.json`, the yard's scene, report, heightmap, minimap, colour grid
  and sky (the sky pictures are aliases of Kursk's, compared with the tree).
- **Live in the browser** (muted): the yard loaded, a Soviet medic spawned at
  `PLAYER_SPAWN` standing on the yard (world 400, 10, -276) with the PPSh-41,
  71 rounds and 2 spare drums, and all four vehicles were there.

**2026-11-30:** the Kit Inspector (`kits.html`) now runs `ppsh-hold.js` too, so the Soviet medic there holds the PPSh-41 under its jacket as in the game (before, the MP18 clip's hand showed).

**2026-11-30, third person on the Thompson's hold** (the owner: "the soviet
medic still have weird hand placements, didn't we make it close to the
thompson hand placement ... in the first person view?"). The Russian's pose
(`RussianSoldier__PPSh41.pose.glb`, every body that holds it) keeps his body
and the MP18's file, but takes `BritishSoldier__Thompson`'s three hold clips
(`stand`, `crouch`, `lie`, the same Biped tracks) and its grip in the right
hand, and the gun sits in that grip at the first person's offset (0, -0.01,
-0.07). The walk and run carry it as the Thompson (`gaits.json`
`weaponGrip`). Checked in the Kit Inspector and in Berlin: the gun level at
the chest, the right hand on the stock's wrist at the trigger, the left under
the barrel jacket. First person and the weapon file unchanged (byte for byte).

**Published 2026-11-30** (Worker version 89f148ad): the third-person Thompson hold, read back byte for byte.

**Published 2026-11-30** (Worker version 702d090f, with the ammo belt, the medic pack fix, the repainted gear textures, the sights misalignment and the aircraft smoke and contrails): 33 changed files read back from 1942reforged.com byte for byte (the bread bag after the edge cache let go of the old copy).
