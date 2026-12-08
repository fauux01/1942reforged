# The carried MG 42 (`MG42LMG`)

**Status:** built 2026-11-26 in the 4x tree; the drum change (the owner's
second model, a detachable drum) the same evening, see "The drum change"
below; published to 1942reforged.com on 2026-11-27 with the assault's second
kit (Worker version a5101ea2), the live files checked byte for byte; the
fixes below (the weapon bar, the switch on a live class, the helmet, the chase
view's flash, the heavier gunner, the per-match StG 44 default) published the
same day (Worker version 4c5b91b3), checked the same way. The bots on the MG 42
went up after them (Worker version c62da3f9), checked the same way. Local mod, not retail: BF1942 has no carried MG 42.

The owner, 2026-11-26: "try to add this modified mg42 as an inventory slot
instead, I added a tripod thing to it so now we can use it non-stationary.
See if you can get the hand model/bones to grab the correct places, I've seen
another game solve it with holding the left hand on one of the tripod arms,
but use your own logic. Gotta make sense in both 3rd person and first person."

## What it is

- **The model:** `tools/bf1942-models/weapon-models/mg42-lmg.glb`, the
  owner's file (since the drum change, the second one,
  `mg42_reload_ready.glb`: the drum cut out of the body into its own
  `Magazine` node, the bipod scaled 0.85; the first is kept as
  `mg42-lmg-v1.glb`). It is the game's own `RiM42_m1` (the stationary MG 42's body,
  in the game's weapon frame) with a bipod the owner made in Blender: a saddle
  and two legs on hinges (`Left leg | pivot`, `Right leg | pivot`) under
  `Bipod attachment`, which is turned half round about y and scaled 0.706. Its
  texture is the game's `mg42_r` pixel for pixel; the new files use the 4x
  tree's upscale from the shared store.
- **Who carries it:** the German assault's second kit, picked with a switch
  on the class screen (see "The assault's second kit"): `German_Assault__mg42`
  and `German_Assault_Desert__mg42`, made from `German_Assault` and
  `German_Assault_Desert` in vanilla and both expansion packs
  (`kit-swaps.js` `variants`; `?mg42=0` leaves only the StG 44). Secret
  Weapons' elite assault keeps its Gewehr 42.
- **Its handling is the Bren's.** The Bren LMG is the nearest the game has: a
  pistol-grip LMG held level. Its first-person rig (arms, clips, camera), its
  third-person poses and gait clips, and its bots' AI row
  (`kit-swaps.js` `aiLike`) carry the MG 42.
- **Its numbers** (`graft_mg42.py` `STATS`): the stationary MG 42's round
  (`MG42_Projectile`, the `mg42_projectile` damage row), rate (15 a
  second) and heat; a 50-round drum, three in all (see "The gunner's load");
  reload 4.3 s (the Bren's clip);
  more spread than the Bren on its feet; 755 m/s with the 7.92 mm drag
  (`ballistics.js`'s `mg42` row already matched the name).
- **Its sound:** the stationary MG 42's loop (`MG42_fire.mp3`) in the Bren's
  entry shape (`models/sounds/weapons.json`).
- **Its names:** "MG 42" in the kill feed and on the spawn screen. Its
  icons are the owner's (2026-11-27): `icon_mg42lmg` on the weapon bar and
  `icon_assault_mg42` (the gun, a bag and spare drums) on the class screen.

## How it is built: `tools/bf1942-models/graft_mg42.py`

From the Bren's files, idempotent; re-run it after the viewmodel, pose or
sound extractors rewrite their files, then `optimise_mesh.py --mesh-root
viewer-4x` over the four glbs.

| Writes | From |
|---|---|
| `models/MG42LMG.glb` (third person: drops, recipes) | `models/BrenLMG.glb` |
| `models/viewmodels/BritishSoldier__MG42LMG.fp.glb`, its index entry and a pair for every soldier the Bren's rig is paired to | `BritishSoldier__BrenLMG.fp.glb` |
| `models/poses/GermanSoldier__MG42LMG.pose.glb`, `GermanDesertSoldier__...`, their index entries; `gaits.json` `weaponGrip.MG42LMG = BrenLMG` | the Germans' Bren poses |
| `models/sounds/MG42LMG.mp3`, `weapons.json` `MG42LMG` | `maps/_shared/sounds/MG42_fire.mp3` |
| each expansion pack's `poses/gaits/gaits.json`: the gun's grip | a level reads its own pack's gait map whole (`foot-body.js` `footGaits`). Secret Weapons lists the Bren's clips, so `weaponGrip.MG42LMG = BrenLMG`; Road to Rome does not, so `grips.MG42LMG` names the Bren's clip file, fetched from vanilla's tree. The Bren's own entries are untouched |

The packs need nothing else: their rig and pose indexes, their sound list and
their model trees all fall back to vanilla's (`pose-bases.js`,
`hand-fire-sound.js` `withVanillaWeapons`).

In each glb the gun hangs where the Bren's hung: under `<W> grip`, welded to
the right hand at the Bren's own transform. The Bren's meshes give way to the
MG 42 at `OFFSET` (0, -0.02, 0.20) in the Bren's frame, which puts the MG 42's
pistol grip (under its receiver, z -0.02 to 0.06) on the Bren's (z 0.16 to
0.28). The Bren's magazine, cocking handle and trigger meshes go; their
reload clip on the weapon (`weaponClip`) goes too. The flash and the shell
move to the MG 42's barrel end and port. The first-person rig sits 3.5 cm
right and 2.5 cm lower than the Bren's (`VIEW_SHIFT`), so the drum, which
hangs left of the receiver, clears the middle of the view.

## How it is held: `viewer-4x/mg42-hold.js`

After the clips have posed the body, in first person (`arms-rig.js`), on the
player's own body (`foot-body.js`) and on bots within 50 m (`bot-visuals.js`):

- **The legs** fold back along the barrel (the build turns their pivots a
  quarter turn), and spread under the gun while the soldier lies prone.
- **The left hand** goes onto the folded left leg, at the point of the leg
  nearest where the clip had put it, so each clip moves it least. Where that
  is out of the arm's reach (the third-person body carries the gun low at
  the hip), it goes to the nearest point the shoulder can reach. The palm,
  not the wrist, is what lands. The seat IK's two-bone solver
  (`seat-ik.js` `solveTwoBone`) bends and swings the arm.
- During a raise the hand follows the clip, eased out and back. During a
  reload it changes the drum ("The drum change"). Prone, the clip's own hand
  stands, but for the drum change.
- A body whose mixer skipped a frame keeps no turn on top of the last one (the
  clip's arm is put back first). Only the legs and the left arm's matrices
  are updated.
- `?mg42hold=0` turns it off; `?mg42tune=1` shows sliders for the palm's
  offset on the leg (`MG42_HOLD.palm`).

## How it was checked (Berlin, German assault, muted)

- The spawn screen, the loadout and the hand weapon: `MG42LMG` on rig
  `GermanSoldier__MG42LMG`, 50 rounds, 4 spare drums.
- The left hand's distance from its place (`__mg42Hold()`): 0 in first
  person; 6.5 cm on the third-person body at first, 3.2 cm after a burst
  (the arm at full stretch, the fingers about on the leg). Before the
  nearest-point rule, 14 cm on the body.
- Aiming down the sights (`ads.js` finds them on the gun): the front post
  stands in the rear notch, on the screen's centre. The MG 42 is in the
  tuner's list (`?adstune=1`).
- A burst through `__pressTrigger`: the fire clip played and the drum went
  from 50 to 48.
- Prone: both legs spread, the hand left to the clip.
- A German assault bot on Berlin carries `MG42LMG`; the page loaded the pose
  and the Bren's gait clips, and no console error came from any of it.
- Road to Rome (Salerno) and Secret Weapons (Peenemunde), German assault: the
  player gets `MG42LMG` on its rig with the pose and the Bren's clips (Road to
  Rome's from vanilla's tree after the pack's own 404, as every vanilla asset
  there), and on Salerno a German assault bot carries it too.
- The fire loop is the stationary gun's, 0.157 s, the Bren's length; looked up
  by the weapon's name (`hand-fire-sound.js` `weaponSpec`).
- Tests: the viewmodel, pose, kit, sound and catalogue tests that read these
  files pass. `test_viewmodel_muzzle` and `test_viewmodel_level_skin` fail
  with or without this work (the first on the lighting work's fog shader
  text, checked by running it with `ads.js` put back). The full `verify.sh`
  still stops at the missing Kasserine archive on this machine.

## The drum change (2026-11-26, the owner's second model)

The owner: "use this updated model, it got a detachable mag, you can use this
to try to map the mag animation, it is pulled out from the side, right to
left, as it sits on the left side of the gun. Try to get the hands to make it
natural".

**Built.** `graft_mg42.py` brings the model's `Magazine` node across as
`MG42LMGDrum` (extras `mg42Drum`), a child of the gun at its seat, in all four
glbs. The gun's body mesh no longer carries the drum.

**The motion (INVENTION, ours; `mg42-hold.js` `DRUM_KEYS`).** Over the
magazine's own clock (`hand-fire.js` `hw.reload` for the player, the
referee's `reloadLeft` for a bot; the share of the change done, `reloadShare`):

| Share | Drum | Left hand |
|---|---|---|
| 0 - 0.08 | on its seat | from the leg to the drum's outer face |
| 0.08 - 0.17 | pulled 12 cm off the side, away from the receiver | on it |
| 0.17 - 0.30 | down 50 cm and back 26 cm, to the belt: out of the bottom of the first-person frame by about 0.19 | with it |
| 0.30 - 0.56 | the swap, out of view | |
| 0.56 - 0.76 | up to the side of the gun, pushed home | with it |
| 0.80 - 0.90 | on its seat | back to the leg |

Second pass (the owner: "make the animation faster, but pause longer when the
left hand is away from the view", "make it go out of frame downwards", "a
smooth motion throughout"): the moves in view are quicker, the wait off
screen is longer, the hand goes down and back past the frame's edge, and the
keys are joined by a monotone cubic per channel (Fritsch-Carlson) instead of
an ease in and out per key, so the motion flows through a key where it goes
on the same way and rests only on a hold or a turn. Measured on screen in a
real reload: the hand leaves the frame at about 0.75 s and comes back in at
about 2.9 s of the 4.3.

The palm lands on the drum's outer face (`MG42_HOLD.drumHand`). Its fingers
keep mostly to the forearm's own line, laid on the drum's face (`follow`
0.8), so the wrist does not bend away from the arm (the owner: "the wrist is
twisted"). Which way round the hand lies (its bone's +y or -y on the drum)
is picked each frame as the one nearer the clip's own hand, held unless the
other is clearly nearer: the hand coming up under a gun tipped towards it
(first person) and the one reaching across a level gun (third person) land
opposite ways, and a fixed choice showed the palm to the eye in one of them
(the owner: "you gotta rotate the hand 180 deg"). The hand's turn about its
own bone is capped at 0.5 rad from the clip's (`maxTwist`): past that the
skinned wrist thins (the owner: "the wrist when reloading is very slim
because of the twist").

The place on the leg the hand returns to is held through the reload, and
outside one it eases after the clip's hand; a clip that jumps the hand in one
frame (the held reload pose handing back to the aim clip) is crossfaded from
the arm's last pose over 0.25 s (`popAngle`, `fade`). Before, the hand jumped
along the leg as the reload ended. Off its
seat the drum stays with the palm, so where the third-person arm falls short
it rides in the hand instead of floating beside it.

**First person.** The Bren's reload clip swings the gun low and away to show
its top magazine, which hid the drum. `graft_mg42.py` (`hold_first_frame`)
now holds the rig's `reload` and `proneReload` clips on the stand-aim clip's
first frame for their whole length (same times, same span, so the reload's
state machine runs as before; the aim pose rather than the reload's own first
frame, which sat about 1 cm lower and made the gun hop as the reload began
and ended). `mg42-hold.js` turns the upper body (`Bip01 Spine3`, above both
arms) about the gun's receiver instead (`MG42_HOLD.tilt`), eased in and out
with the hand: rolled 0.3 rad with the drum side down, towards the left
hand coming up from below (the owner: "tilt the weapon downwards towards
the left hand, instead of now tilting away from left hand"; the first pass
rolled it up, which twisted the wrist), turned 0.05 rad, the muzzle raised
0.06 rad, and moved 6 cm towards the drum side and 6 cm up so the gun and
drum stay in the frame. The raise is the only clip that still lets the left
hand go.

**Third person.** The body keeps its own reload clip (the Bren's torso); the
drum's path is in the gun's frame, so it rides with the gun.

**A bot beyond 50 m** gets no pass; its drum is put back on its seat
(`restMg42Drum`).

**Checked** (Berlin, German assault, muted):

- First person, a real reload after a burst: the hand's error 0 all through,
  the drum off its seat from 0.18 to 0.75 of the change and back on it after,
  the hold's weight 1 through the clip's tail after the timer ends (4.3 to
  5.0 s), so the hand stays on the leg.
- Screenshots at fixed shares (`__mg42Scrub`): the hand on the drum, the drum
  pulled off left with the hand gripping its face, the drum out of view at
  the belt, the drum back and seated, the gun's drum side turned to the eye.
- Third person, rendered from the gun's left side: the hand on the seated
  drum, the drum pulled off in the hand, the hand with the drum down at the
  hip. The body's arm falls up to 26 cm short of the drum's keyed path while
  lowered; the drum rides in the hand.
- 16 bots on Berlin, two carrying the MG 42, 30 s: no script error.
- Prone, first person, at 0.3: the legs stay spread, the drum is in the hand
  off the side.
- After the palm flip: first person at 0.16, 0.3 and 0.7, the back of the
  hand to the eye and the fingers round the drum; third person at 0.14 and
  0.3, the hand over the drum's outer face.
- Second pass, first person: screenshots at 0.09, 0.17 and 0.66 (the gun
  tipped to the hand, the hand under the drum, the wrist its normal width);
  the hand and drum traced on screen through a real reload every 40 to
  300 ms: no stop in view, out of frame from about 0.75 s to 2.9 s, and the
  hand's return to the leg after the reload sliding over 0.25 s where it had
  jumped. Third person at 0.12 and 0.2: the palm on the drum, the hand the
  other way round from first person, as picked.

**Test hooks.** `__mg42Scrub(u)` holds every MG 42 at a share of the change
(null: the real one); `__mg42Tune({...})` sets the hold's numbers live
(`tilt`, `drumHand`, `drumGrab`, `palm`). `__mg42Hold()` reports the
`palmAxis` each view picked.

## The gunner's load (2026-11-26)

The owner: "is it firing at the correct rounds per minute? the drum mag, the
the capacity realistic? Also let it overheat like the stationary mg42, also
only have in total 3 mags, and remove the grenades, also make him slower than
normal soldiers, less sprinting, longer time to regain stamina ... we gotta
nerf this guy".

- **Rate.** `roundOfFire 15`, the stationary gun's: a round every second
  tick of the engine's 30 Hz fire timer (`fire-timer.js` `fireTicks`), 900
  a minute. The real gun's 1200 cannot be had: any `roundOfFire` from 15 to
  29 gives the same two ticks, and 30 gives one, 1800. 900 is also about
  what an MG 42 with a heavy bolt fired. Measured: 15 rounds a second held.
- **The drum.** 50 rounds, the Gurttrommel 34's belt: real. Three in all,
  the loaded one and two spare (`magazines 3`, `numOfMag 3`). Checked: 50
  rounds and 2 spare at spawn.
- **Heat** (`weaponStats.heat` for the hand, `fireArms` for the bots'
  `fireArmsHeat`): the stationary MG 42's own, `heatAddWhenFire 0.04`,
  `coolDownPerSec 0.4`, `timeDelayOnOverheat 2.0`, under the page's heat law
  (`fire-state.js`, as Desert Combat's M249). Checked: held from cold it
  fired 38 rounds in 2.5 s, locked, and fired again after the lockout; the
  ammo icon fills as the heat bar.
- **No grenades.** `kit-swaps.js` `removes`: `GrenadeAxis` out of
  `German_Assault` and `German_Assault_Desert` (their item list, slots and
  bar icons), in all three packs (the packs' kits have the same names). Off
  with the rest of the MG 42 under `?mg42=0`.
- **His load** (INVENTION; `stamina.js` `LOADS`, read in `local-player.js`
  from the kit's slots and the gun in his hand): first walk x0.85, run x0.82,
  the sprint's cost x2, the refill x0.5, unlock at 40; made heavier on
  2026-11-27 (see "A heavier gunner"). `?mg42load=0` turns it off.
  Checked: 2.6 m/s walking, 5.45 m/s running in the browser.
- **Bots** carry the heat (the 3P file's `fireArms` words) and no grenades
  (the kit), but not the slower pace: they keep retail's gaits and have no
  stamina. Their rate and drum: see "The bots' rate and drum" below.
- Tests: `test_hand_heat` and the HUD, weapon bar, viewmodel and pose tests
  pass. `test_zoom_wire` errors on a missing `three` package for the old
  `viewer/` tree, which none of this touches.

## Third pass: the heat card, the palm, the gun's own motion (2026-11-26)

The owner: "see how the overheating is visible bar? would be cool to try that
on this new gun too. he's still reloading with his hand backwards ... the gun
is completely stationary in between reload animations, he should be moving
his gun more when he's reaching for a new magazine"; then "don't need that
extra bullet icon ... keep it simple".

- **The heat bar.** First a card of its own above the magazine box; then,
  the owner: "is there a way to combine these two boxes? don't need to say
  LMB or Machine gun". Now a bar and word under the rounds and spare drums in
  the ammunition box itself (`modern-hud.js` `ammo.heat`, `ui/hud-modern.js`
  `.hm-heat`): "Ready", "Heat", then "Overheat" at 0.85 or while locked out,
  the seat gun's colours. The page bag's `handHeat` reads the hand weapon's
  `FireState`. Checked in the browser.
- **The palm.** Fixed to the hand bone's +y in both views (the 'auto' pick
  chose the back of the hand whenever the clip's hand lay palm down). The
  turn this needs about the arm's line goes 65 % into the forearm, rolled
  about its own length (`foreTwist`, which leaves the hand where it is), and
  the rest into the wrist, capped at 0.6 rad: the wrist keeps its width.
  Checked at 0.1 and 0.72: the palm against the drum's face, the fingers
  over its rim.
- **The gun moves.** A sixth channel in `DRUM_KEYS`, the lean: as the hand
  goes for a drum the gun dips its muzzle, rolls further to the hand and
  sinks towards the body (`tilt.lean*`); over the lean it sways slowly, out
  of step on two axes (`tilt.sway`, on the reload's clock); and the drum
  seating knocks it muzzle-up and back (`tilt.seat*`). Traced through a real
  reload, the muzzle on screen: up as the hand takes the drum, down 0.3 of
  the screen's half-height while the hand is away, swaying there, a kick up
  at 0.75, back to rest by 0.9; no jump anywhere.
- Tests: the HUD, hold, heat and viewmodel tests pass but for the three that
  failed before this work (`test_menu_layout`'s Kasserine archive,
  `test_viewmodel_level_skin`'s workers, `test_viewmodel_muzzle`'s fog
  shader text).

## Fourth pass: a wild horse (2026-11-26)

The owner: "the hands don't move with the mg42 when it fires, the hands are
completely static, kinda just jumping in his hand ... add more wiggle effect
on the camera when shooting, and more vignetting. this should feel insane to
hold. less shaking when you are prone of course. but standing up and crouch
should be very unstable, even when ADS. this is a wild horse dude".

- **The hands.** The crossfade over a clip's jump (third pass) fired on
  every frame of the fire clip, whose hand moves every frame, so the left
  arm was held back on its last pose while the gun and the right hand
  kicked. It now starts only when the clip itself changes (`holdMg42`'s
  `clip`, `hw.active` from `arms-rig.js`), and the hand's place on the leg
  stays put while the gun fires and otherwise follows the clip slowly
  (`slideEase`). Measured in the rig's own frame through a burst: both hands
  fixed to the gun to the millimetre.
- **The shake.** The fire clips' camera shake (`graft_mg42.py`
  `FIRE_SHAKE`): standing and crouched (one fire clip), about seven to ten
  times the Bren's (pitch 0.35, yaw 0.3, roll 1.5 degrees, 2.5 cm side, 7 cm
  in and out); prone, about twice the Bren's. Over it, while the gun fires, a
  slow wander of the drawn view (`mg42-hold.js` `MG42_FEEL`, `mg42FireFeel`,
  from `hand-fire.js` `stepViewShake`): peaks of 0.9 degrees standing, 0.75
  crouched, 0.2 prone, 0.85 of that down the sights, coming on in a tenth of
  a second and dying in a third. Measured: roll to about 2.3 degrees
  standing, under 0.4 prone.
- **The recoil.** Up 0.42..0.5 a round (0.34..0.4 before), side to side
  0.3. Down the sights the MG 42 keeps 0.85 of its recoil and shake and 0.6
  of its spread (`ads.js` `ADS_GUNS`); crouched 0.92 of its recoil and
  spread, prone 0.3 on its bipod (`STANCE_STEADY_BY_GUN`, the other guns
  keep 0.8 and 0.6).
- **The vignette.** The first-person vignette (`post-fx.js` `FP_VIGNETTE`,
  0.3) gains `fx.fpVignetteExtra` (map.html, from the hand weapon's
  `mg42Vignette`): 0.35 standing, 0.3 crouched, 0.12 prone at full fire, and
  up to 0.15 more with the barrel's heat, eased in and out. Measured: 0.4
  extra standing in a burst, 0.17 prone. Nothing in the shader changed.
- `?mg42feel=0` leaves out the wander and the vignette; the shake and the
  recoil are the gun's own numbers.

## The assault's second kit (2026-11-27)

The owner: "I've made custom icons for this class and weapon, one is for
class selection, one is for inventory selection within that class. Maybe we
can do like a switch thing icon function in the assault class? Like a little
button that switch the assault class from the standard one to the special
MG42 one? ... I know BF2 had two options per class."

- **Two kits, not one swapped.** `German_Assault` is the shipped kit again
  (StG 44, grenades). `kit-swaps.js` `variants` writes the MG 42 kit beside
  it as `<base>__mg42` (the swap, no grenades, the owner's kit picture) and
  lists it on the base's row (`variants`).
- **The pick** (`kit-variants.js`): by class row (`assault`), for the
  match only: every match starts on the base kit, the StG 44 (the owner,
  2026-11-27: "stg44 is the standard selection when you first start the
  match"; `resetVariants` from `spawning.js` `forgetFlagChoice` on each new
  level, and a page load). The first build kept it in `localStorage`
  (`bf1942.kitVariant`), which is now cleared. `kit-loadout.js`
  `kitLoadout` returns the picked variant wherever the page asks what a row
  carries, so the spawn, the kit bar, the load and the class screen all
  follow it. The Allies' assault has no variant and is untouched.
- **The switch** (`ui/deploy-modern.js`, `theme.css` `.dp-variant`): under
  the assault row's loadout, two words, "StG 44" and "MG 42"; a press picks
  the kit and the class. The row's picture becomes the owner's kit picture
  and its loadout line "MG 42 · pistol". No Figma pass: it is the class
  row's own type and colours, a segmented control. The classic spawn screen
  (`?classicui=1`) has no switch; it deploys whatever was last picked.
- **Bots:** 40 % of the German assault bots take the MG 42 kit
  (`botShare`, `kit-loadout.js` `botKitFor`).
- **Icons** (`graft_weapon_icons.py`, `weapon-icons/`): `icon_mg42lmg`
  (`Weapon/Icon_mg42lmg.tga`) and `icon_assault_mg42`
  (`Kits/Icon_assault_mg42.tga`), listed in all three packs' `hud.json`.
- **Checked** (Berlin, 16 bots): the switch on the assault row only; MG 42
  picked: the row's picture, its loadout, the deploy loadout
  `German_Assault__mg42`, the spawn with `MG42LMG`, the weapon bar's three
  slots with the owner's icon; one German assault bot with the MG 42 and one
  with the StG 44. Tests: the same failures as before this work, plus three
  in `test_vehicle_icon_census` about Liberation of Caen's minimap and
  Secret Weapons' Kettenkrad icon, which none of this touches.

### Two fixes after the publish (2026-11-27)

The owner, on the live site: "I can't switch assault classes without first
clicking another unrelated class then back. Also the inventory is wrong when
I pick when i've spawned, it's the stg44, I think even one time I saw the
russian assault inventory when equiping the mg42".

- **The weapon bar** (`soldier-hud.js` `kitHealthArt`, `kitWeaponIcons`)
  read the deploy screen's current pick (`deployTeamId`, `deployKit`), cached
  by team and class row only. A live soldier's bar so followed the screen:
  the other side's tab showed that side's kit, and a second kit picked
  showed the base kit's, the cache never seeing the change. It now reads the
  kit the soldier has on (`heldKit`): one picked up, else the one this life
  spawned with (`hand-weapon.js` `lifeKit`, `rollSpawnKit`'s), the deploy
  row's only with no life.
- **The switch on the live class** (`spawning.js` `kitChanged`): with a
  soldier alive, another class asks first and redeploys, but the same class
  with its other kit counted as no change, so nothing happened until another
  class was clicked. A row now counts as changed when the kit it would
  deploy differs from the life's (`life.kitName`), so the switch asks
  "Change class now?" and redeploys. RESUME puts the life's kit pick back;
  YES keeps the new one through the cancel the suicide runs.
- Checked: spawned with the StG 44, opened the screen, MG 42: the confirm;
  YES: the screen opens on `German_Assault__mg42`, the spawn holds `MG42LMG`
  and the bar shows the knife, the P38 and the owner's MG 42.

### The helmet and the chase view's flash (2026-11-27)

The owner: "he's missing a helmet and the muzzle flare in 3rd person is
offset".

- **The helmet.** A body's worn parts (helmet, pack) and its dropped bag come
  from `kits.json`, keyed by the game's kit names; `German_Assault__mg42` is
  not one, so the gunner wore nothing. `soldier-dress.js` `kitRow` now falls
  back to the base kit (`kit-variants.js` `baseKitName`). Checked: the body
  carries `German_Helmet`. The dropped bag is the base kit's.
- **The flash.** Two faults. The body's gun was never found: the lookup
  (`soldier-dress.js` `weaponNodeOf`) searched by the gait's weapon name,
  and the MG 42 borrows the Bren's gait, so it looked for `BrenLMG` in a body
  holding `MG42LMG`; the body flash (`flashBodyGun`) and a bot's flash never
  fired. It now falls back to the gun's own name (foot body, bots, net
  bodies). And in the chase view the hidden first-person rig still lit its
  own flash, as the third-person mesh, at the rig in front of the camera:
  the glow off to one side the owner saw, for every gun, the pistol
  included. The rig's group is now marked `flashOff` in the chase view
  (`hand-fire.js` `footTrigger`, `round-launch.js` `lightMuzzle`), and the
  body's copy alone flashes. Checked: one flash, at the MG 42's barrel tip,
  in a held burst.

### A heavier gunner, and the switch redraws (2026-11-27)

The owner: "this localhost link still have that original assault version
pick, I don't see the change until I click another class, and make the mg42
assault slower and less stamina".

- **The switch.** The class screen redraws only when its signature of the
  screen changes (`ui/deploy-modern.js` `tick`), which did not hold the
  picked kit: a switch on the class already chosen drew nothing until
  something else changed. The rows' picks, loadouts and pictures are in it
  now. Checked: the row reads "MG 42 · pistol" with the owner's picture
  0.3 s after the press, and "StG 44 · pistol · grenades" after the press
  back.
- **The load** (`stamina.js` `LOADS.byWeapon.MG42LMG`): walk 0.75 (2.25 m/s),
  run 0.7 (4.55 m/s), the sprint's cost x3 (about eight seconds from full),
  40 % of the refill, and a run run dry comes back at 50. The stamina bar's
  unlock mark follows the load (`createStamina` `unlock`). Measured: 2.3 m/s
  walking, 4.65 running, about 12 a second off the bar, locked out inside
  ten seconds of sprint.

## The bots on the MG 42 (2026-11-27)

The owner: "how does the bots act with this new class now? I think there
should always be more stg44 bots compared to mg42. and be sure the bots also
have the same limitations as you as the player: slow movement, lie down for
aim, standing up and crouching is chaotic."

- **Fewer MG 42s, always** (`kit-variants.js` `botVariantKit`,
  `kit-loadout.js` `botKitFor`): a bot gets the MG 42 kit at 40 %, but only
  while one more would leave the side's StG 44 assault men ahead, counted per
  side for each dealing (`spawnBots` deals once, from index 0, and a bot
  keeps his kit). One or two assault bots are all StG 44; three can be two
  and one. Measured on Berlin, 48 bots: 8 StG 44 and 2 MG 42 on the German
  side.
- **Slow** (`bot-aim.js` `writeInput`, `world-input.js`, `soldier.js`): the
  bot's input word carries a speed share (`speedScale`), which the body takes
  as the human's does (walking-body.js, on his feet): the load's `run` 0.7,
  `walk` 0.75, of the bot's own retail gaits; 1 for every other bot.
  Measured: the two MG 42 bots topped 4.3 and 5.5 m/s, the StG 44 bots 6.1
  to 7.7. Bots have no stamina, so the sprint limits are the human's only.
- **Down to fire** (`bot.js` `_proneToFire`): with a target, and for 2.5 s
  after the last, an MG 42 bot lies down whatever his plan's pose, unless
  seated or in water; it runs after both brains (the plan's and the
  tactical soldier brain's) and before the input is written. Measured over two
  minutes on Berlin: one of the two MG 42 bots met the enemy, and with a
  target he lay prone in 16 of 19 quarter-second samples (the other 3 his
  first moments, getting down); the other never met one.
- **Wild on his feet** (`bot.js`, after `deviation.current()`): his spread
  times 1.5 standing, 1.4 crouched, 0.45 prone (`LOADS` `botSpread`), as the
  human's recoil and spread are by stance. Measured: that bot's spread 0.66
  degrees lying, 1.04 on his feet.
- They already had the gun's heat and three drums, and no grenades.

## Limbs off as the stationary MG 42 takes them (2026-11-27)

The owner: "make the handheld Mg-42 ... have the same characteristics as
static mg-42 when it comes to shooting off body limbs ... I think the
stationary mg42 have a higher rate of shooting off limbs than the hand held
one".

- **Why it was different.** The impression was right. `gore.js` sorts a
  killing round into a class (`severFor`):
  - A gun on a hull or an emplacement is `heavy`. It always takes the limb it
    hit, takes one or two limbs off a torso hit, and bursts the head.
  - A hand rifle or MG is `rifle`. It takes a hit arm or leg half the time
    (`limbChance`) and never anything off the torso.
  - `MG42LMG` matched the machine-gun names, so it was a `rifle`.
- **The change.** `GORE.heavyHand` names hand weapons that sever as a heavy
  gun does; `MG42LMG` is its one entry.
  - The class decision is now the exported `woundClass(opts)`.
  - The human's kills and the bots' both pass through it, so it applies
    whoever carries the gun.
- **Tested** by `tests/test_gore_classes.py` (4 tests):
  - the carried and stationary guns take the same parts on an arm, torso and
    head hit;
  - a rifle, an SMG and a pistol keep their classes.
- **Checked** on a Berlin page: no errors, and the page's module reports
  `MG42LMG` as heavy.
- **Published** the same day (version `32bac16a`); the live `gore.js` matches
  by sha256.

## The gun tipped up firing in third person (2026-11-27)

The owner: "weird bug in 3rd person with the mg-42 when shooting, i'm aiming
forwards, but when I fire the back turns up like this and fires in the air
lol, but the bullets travel forwards".

- **The cause.** The carried MG 42 borrows the Bren's grip clips (`gaits.json`
  `weaponGrip.MG42LMG = BrenLMG`). Retail's Bren fire clips,
  `3PFireBrenLMG.baf` and `3PLieFireBrenLMG.baf`, leave out `Bip01 Spine`.
  Every other grip's fire clip writes it.
  - The engine keeps the pose of the torso underneath for a bone a clip does
    not write. The page's mixer drops such a bone to its bind pose.
  - So the man fired with a standing man's spine. Measured from the clip
    file, the barrel swung 31 degrees aside standing and tipped 64 degrees up
    prone. With the torso's own spine it points forward (10 degrees aside
    standing, level prone).
  - The rounds left from the aim, which is why they flew true.
  - British Bren gunners had the same fault.
- **The fix.** `soldier-actions.js` `holdTorsoGaps`, run by `bundleClips` as a
  bundle loads. A fire or reload clip gets the stance's torso (`stand.upper`,
  `crouch.upper`, `lie.upper`) for any track it lacks, held at the torso's
  first frame.
  - Every body loads its clips through `bundleClips`: the player's own, the
    bots', the multiplayer renderer's and the replay's.
  - Of the grips, only the Bren's clips are changed. The others write every
    bone already.
- **Checked:**
  - On Stalingrad in the chase view, the gun fires forward standing and lies
    level prone, with no console errors.
  - `tests/test_torso_gaps.py` loads the real Bren bundle: both fire clips
    carry the stance's spine, the pass runs once, and the Thompson's clips are
    untouched.
- **Published** the same day (version `1f798c6b`); the live `soldier-actions.js`
  matches by sha256.

## Open

- **The magazine:** done, see "The drum change". The spent drum is not
  dropped; the hand takes it to the belt and comes back with a full one.
- The drum change's hand keeps the clip's finger shape; the fingers are not
  curled round the drum.
- A bot's drum change was not watched in the browser (only that bots ran
  clean); it is the same pass on the referee's clock.
- The left hand's grip is the clip's hand shape on the leg. Its fingers are
  not curled round the leg, and its wrist keeps the angle the clip and the
  swing leave it at.
- Third person, the arm is at full stretch and the palm stops a few
  centimetres short of the leg. A pose with the gun carried higher would close
  it.
- A soldier of another nation who picks up the kit has no pair for the gun and
  holds the bare 3P gun (as with the M91).
- Not checked: the desert soldier in the browser, the flash's place in a
  screenshot, the sound by ear (all tests muted), and the third-person left
  hand by eye (only measured: about 6.5 cm short).
- **The icon:** done, the owner's renders (2026-11-27).

## The bots' rate and drum (2026-11-30)

Found while building the PPSh-41 (features/ppsh41): a bot reads a hand
weapon's numbers from the third-person glb's own `extras.weapon` block
(`map.html` `botWeaponData` -> `bot-barrels.js` `botWeaponData`), not from the
weapon node's `fireArms`. `graft_mg42.py` wrote `STATS` into the first-person
rig and `FIRE_ARMS` into the node, but left `models/MG42LMG.glb`'s block as the
Bren's, so every MG 42 bot fired 9 rounds a second from 30-round magazines and
the Bren's `barProjectile`, with the Bren's sound script and kick. The 3P
files' `fireArms` drums claimed above were never read.

- **Fix:** `graft_3p` writes `STATS` into that block, all but `heat`: the
  bots' heat stays the node's `fireArms` words (`fireArmsHeat`), the same
  numbers they already ran on. Only `models/MG42LMG.glb` (and its `.gz`) was
  rewritten (`graft_3p` alone); a scratch rebuild differed from the live file
  in that block and nothing else, so the Bren donor had not moved. The file
  is hard-linked into `out/deploy-4x/site`, which `deploy_list.py` rebuilds.
- **Checked** (Berlin, `botCount=48&aiworker=0`, muted, `__bots()`): before,
  an MG 42 bot had `rof` 9 and 30 rounds; after, two MG 42 bots had `rof` 15
  and 50 rounds (3 drums in the data). Published to 1942reforged.com on
  2026-11-30 (Worker version 6a3e69e9), `MG42LMG.glb` read back byte for
  byte (features/ppsh41, "Published").

**Published 2026-11-30** (Worker version 89f148ad): the third-person grip (`POSE_OFFSET`, 3 cm down, 2 cm back), read back byte for byte.

**Published 2026-11-30** (Worker version 702d090f, with the ammo belt, the medic pack fix, the repainted gear textures, the sights misalignment and the aircraft smoke and contrails): 33 changed files read back from 1942reforged.com byte for byte (the bread bag after the edge cache let go of the old copy).
