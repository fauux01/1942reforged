# The soldier's third-person camera on foot

Status: built 2026-10-15. Checked headlessly on Wake (vanilla) and
Doomed_Budapest (FHSWEurope).

The owner asked for it on 2026-10-15: retail lets you put the camera behind
your own soldier, and it is a good feature. He also described a retail bug:
start a reload while the camera is outside the man, and the gun never
reloads. This page copies the view and does not copy the bug.

## Keys

| key | trigger | on foot |
|---|---|---|
| F10 | `c_PICameraMode2` (CHASE REAR) | the chase view |
| F9 | `c_PICameraMode1` (INSIDE) | first person, exactly as before |
| F11, F12 | `c_PICameraMode3`, `4` | nothing |
| C | `c_PIToggleCameraMode` | nothing |
| VIEW (touch) | | toggles first person and chase (a phone has no F keys) |

Under an open canopy nothing changes: C and F9 to F11 still walk inside,
chase and front ([viewer-soldier-camera](../viewer-soldier-camera/README.md)).

C toggles first person and the chase view on foot: the owner reports that
retail's C does exactly that (2026-10-15). F10 and F9 still go straight to
each. F11 stays dead on foot on purpose. From 2026-09-23 to 2026-09-26 a
standing soldier had all three canopy views on C and F9 to F12, and the front
view kept taking the owner out of first person mid-stride. That cycle was
withdrawn ([viewer-foot-first-person](../viewer-foot-first-person/README.md));
the foot cycle is two views, so C can only ever land in first person or the
chase view.

`?no-soldier3p=1` puts a soldier back on the engine's one view everywhere.

## What the engine says, and why this is a departure

- **CAM-1 (confirmed, dedicated server):** the shipped `SoldierCamera` writes
  `CVMInside 1` and `CVMChase 0`. `Camera::setViewMode` (lnxded `0x081ac7c0`)
  refuses any mode whose `CVM*` byte is zero, and `BFSoldier::nextCamera` is
  empty. Read alone, that gives a soldier one view.
- **CAM-2 (open):** the server never toggles a view mode, and nobody has found
  the client's camera-key handler. So whether the client reaches past the
  `CVM` gate for a soldier is unread.
- The owner plays the retail client and reports a third-person view on foot.
  That report is shipped behaviour, the same kind of evidence that settled the
  canopy's views. The view is built as a **viewer departure from CAM-1**, and
  it is labelled that way in `soldier-camera.js` (`FOOT_VIEW_CYCLE`). The
  client handler stays the open question that would settle it: start from the
  client's `Camera::getTransformation` at `0x005659b0`, look for a
  `setViewMode` sibling near it, and read that sibling's callers.

## The camera, number by number

| quantity | value | source |
|---|---|---|
| offset | `(-forward + 0.3 up) * 1.2 R`, in the soldier's yaw frame, world up | CVM-2, `chase-camera.js` `chaseTarget` (lnxded `0x081aaf90`, client `0x005659b0`, constants `0x86c030c` 0.3, `0x86c4f64` 1.2) |
| ease | `rel += (want - rel - 0.6 v)(1 - exp(-2 dt))` | CVM-2, `chaseStep` (`0x86c4f68` 0.6, `0x86c4f6c` -2.0) |
| floor | eye at least 1 m over the terrain or sea | CVM-2, `chaseEye` (lnxded `0x081ac233`) |
| anchor | the soldier's interpolated eye | CVM-2 (`camM.position`, the soldier camera) |
| swoop out | `rel` is 0 while inside, so F10 eases out of the man over about a second | CVM-2 (the engine stores `rel` from its output in every mode) |
| R | **2.5 m**, so the camera rests 3.0 m behind and 0.9 m above the eye | **INFERRED**, chosen on the frame. The engine's value is the soldier's `getBoundingRadius()`, and PARA-6 leaves that open (1.0 to 13.79) |
| shoulder | **0.5 m** to his right (`FOOT_CHASE_SHOULDER`) | **viewer choice** (review, 2026-10-15). The engine's offset has no sideways term. Straight behind him, his own shoulders hid the weapon he holds at the chest |
| where it looks | the point the aim line first meets, so the crosshair at screen centre covers the hit | **viewer choice**. The engine looks at the anchor, so its chase view never pitches with the mouse |
| aim reach | 300 m, near clamp 2 m | **INFERRED** (`FOOT_AIM_REACH`, `FOOT_AIM_NEAR`) |
| wall pull-in | 0.3 m in front of the first static between eye and camera, at least 0.5 m out | **INFERRED** (`FOOT_WALL_MARGIN`, `FOOT_WALL_MIN`). The engine's law has no wall test. The corpse cam uses the same pull-in |
| field of view | the soldier's 57.3 degrees, whatever the zoom | VIEW-8 for the angle. That zoom does not narrow the chase view is a viewer choice |
| camera shake | none in the chase view | CS-11: the shake rides the soldier's own camera, and the near-pass gate already drops it outside the man |

## Aim, fire and reload

- **Rounds leave the soldier's eye, not the chase camera.** Every armed hand
  weapon declares `fireInCameraDof 1` (XHIT-12), so the round starts at the
  player's camera. In the chase view that means the soldier's eye
  (`soldier-view.js` `footAimEye`, a camera placed at the eye with his view
  yaw and pitch). `hand-weapon.js` `eyeCamera()` hands that eye to the fire
  loop, to `handAimRay` and to the hidden arms rig. The muzzle flash therefore
  sits at the man's gun, and it uses the outside flash (`guns.firstPerson`
  false) rather than the 0.4 m first-person sprite. Whether retail launches
  from the soldier camera or the render view in an outside view is unread.
  The eye is the reading of XHIT-12 that keeps the crosshair honest.
- **The crosshair stays true** because the camera looks at the aim point, and
  the aim point lies on the round's own line.
- **Reload completes.** The magazine change is the hand weapon's own clock
  (`hand-fire.js`, `hw.reload`). It never depended on the first-person rig, so
  it runs the same in every view. The R key starts it, it counts down, and the
  rounds and magazines are written when it ends. Retail's bug, as the owner
  describes it, is not modelled.
- **The body plays the fire and the reload.** `foot-body.js` gained `fires`
  (`Ub_Fire` and `Ub_LieFire` from the grip bundle, for a gun whose clip names
  no weapons) and `reloads` (`Ub_StandReload` and `Ub_LieReload`, the states
  `soldier-actions.js` plays on a bot). `hand-fire.js` asks for them on a
  round and on a reload. These are the same one-shot torso layers the bayonet
  thrust uses. The engine declares no crouched fire or reload state, so a
  crouched man plays the standing one.
- The body, kit, third-person weapon and gait families were already in place
  ([viewer-third-person-soldier](../viewer-third-person-soldier/README.md)).
  The body draws whenever the view is not `CVMInside`, and the first-person
  rig and its shake are gated on the same flag.

## Files

| file | change |
|---|---|
| `viewer/soldier-camera.js` | `FOOT_VIEW_CYCLE`, `FOOT_CHASE_RADIUS`, `FOOT_AIM_*`, `FOOT_WALL_*`, `aimDistance`, `lookAngles`; `SoldierView` `toggles` and `cycle({force})` |
| `viewer/soldier-view.js` | the foot cycle in `syncFootView`, `footChase`, `footAimEye` and `placeAimEye`, `rel` zeroed inside |
| `viewer/hand-weapon.js` | `eyeCamera()` for the fire loop, the aim ray and the arms rig |
| `viewer/hand-fire.js` | `guns.firstPerson` from the view, the body's fire and reload torso |
| `viewer/foot-body.js` | `fires`, `reloads`, `stabFootBody('fire' / 'reload')` |
| `viewer/seat-camera.js`, `viewer/touch-controls.js` | `cycleView({force})` for the touch VIEW button |
| `viewer/test-hooks-soldier.js` | `__footView()` reports `toggles`, `aimDistance`, `aimEye`, `aimDir`; `__footBody()` reports `fires`, `reloads`, `stabKind`, `visible`, `weaponMeshes` (drawn, hidden, gap to the hand) |
| `viewer/map.html`, `viewer/page-input.js` | the bag wiring and a comment |
| `tests/soldier_camera_harness.mjs`, `tests/test_soldier_camera.py` | the foot cycle and its keys, the landing, the aim point, the look angles |

## Checked

Unit tests: `python3 -m unittest tests.test_soldier_camera tests.test_seat_view`
ran 38 tests, OK. The neighbouring suites (chase camera, hand fire, deviation,
grenade charge, damage parity, soldier body, player shot cone, weapon sounds,
features catalogue and others) ran 394 tests, OK, and
`test_gun_one_shots.mjs`, `test_hand_fire_patch_clock.mjs` and
`test_reload_sound.mjs` passed.

`./scripts/verify.sh --skip-e2e` ran the models suite: 6101 tests, three
failures, and none of them comes from this change. Two were node harnesses
that could not resolve `three` because the worktree had no
`tools/bf1942-models/node_modules` link. With the link in place,
`tests.test_gun_burst_edges` and `tests.test_spotter` pass. The third is
`test_viewmodel_rigs_on_disk` for the `fhsw` tree: ten kit items have no
exported first-person rig on disk. That is shared asset state, and no file
here touches it. The models section failed first, so the script never
reached the API tests. This change touches no C#.

Headless (Playwright, Vulkan, `map.html?...&shots=1&botCount=0`, real
`keydown` events for C, F11, F10, R and F9, frames stepped at 1/30 s):

| | Wake (Bar1918) | Doomed_Budapest (SVT40) |
|---|---|---|
| C, then F11, on foot | stays `inside` | stays `inside` |
| F10 | `chase`, body drawn, camera 3.0 m behind, 0.9 m above and 0.5 m right of the eye | the same |
| aim point in the drawn camera (NDC) | (0, 0) | (0, 0) |
| three rounds or one fired in chase | 20 to 17 | 10 to 9 |
| R in chase | `Ub_StandReload` on the body, `reloading` true | the same |
| reload done in chase | 20 rounds, 5 to 4 magazines | 10 rounds, 4 to 3 magazines |
| F9 | `inside`, camera back on the eye (gap 0), body hidden | the same |
| page errors | none | none |

The frames are named `<map>-01-first-person`, `02-third-person`,
`02b-side`, `03a-firing-3p`, `03-fired-3p`, `04-reload-mid-3p`,
`04b-side`, `05-reload-done-3p`, `06-switched-3p`, `06b-side` and
`07-back-first-person`. The `b` frames come from a camera of the driver's
own, beside the man, and show the weapon in his hands. On Wake the soldier
was turned to face the sea (`TURN=pi`), so the aim line runs out to the reach. The green cross is the screen centre, drawn onto the
capture because the page's crosshair is a DOM element. In `03` the round's
puff sits under the cross.

## Review: "the soldier is empty-handed" (2026-10-15)

The review read the first chase frames as a man with no weapon. The weapon
was there. `__footBody().weaponMeshes` reports every mesh under the welded
weapon node, and on Wake the BAR's five gun meshes all draw, 0.25 m from the
right hand. The four that do not draw are its muzzle-flash and shell
emitters, which are hidden until a round fires. A camera beside the man
(`02b`, `04b`, `06b` below) shows the BAR, the SVT40 and the Colt in his
hands. The stand-aim pose holds the gun forward at chest height, and from
straight behind his shoulders cover all of it but a sliver.

The fix is the shoulder offset above: the camera sits 0.5 m to his right and
still converges on the aim point. Measured by drawing the same frame with the
weapon node hidden (the control pass, nothing hidden, counts 0 or near it):

| frame | weapon pixels |
|---|---|
| Wake, chase view, BAR | 231 |
| Wake, after the reload, BAR | 229 |
| Wake, after switching to the Colt | 80 |
| Doomed_Budapest, chase view, SVT40 | 211 (control 32) |
| Doomed_Budapest, after the reload, SVT40 | 179 |

At 0.75 m the BAR's count went only from 231 to 270, because the gun points
away from the camera and so stays foreshortened. 0.5 m is the smaller change
to the engine's offset.

The body follows the weapon in hand the way it always has
(`hand-weapon.js` `loadHandWeapon` calls `ensureFootBody` on every switch).
In the chase view on Wake, slot 2 changed the body to the Colt and slot 3
changed it back to the BAR. The torso plays `Ub_Fire` on the first round
(`stabKind: fire`) and `Ub_StandReload` on R. Those are the clips the bots
play.

**FHSWEurope has no third-person poses for most kit items.** Its tree holds
`RussianSoldier__SVT40.pose.glb` but none for `SVT40Bay`,
`Knife_SVT40Bayonet_ID2` or `RDG33`, the other items of the Doomed_Budapest
kit. Raise one of them and the body cannot be rebuilt, so it keeps the
previous weapon (the run switched to `SVT40Bay` and the body stayed on
`SVT40`). This is a gap in the asset tree, not in the camera. The fix is the
mod pipeline's kit-pose step for FHSWEurope (`mod_pipeline.py`, skill
`bf1942-mod-pipeline`). Bots never switch weapons, so they never show the
gap.

**Closed 2026-10-15.** `extract_pose.py --kit-poses` posed one weapon per
(soldier, kit). The `poses_kit` step now passes `--kits --maps`, which poses
every item the exported levels' kits hand out (`kit_item_pairs`), and it poses
a weapon only a level declares through that level's load (203 Hill's
`Arisaka30`, whose Japanese bots had held the Colt). The guard is
`tests/test_kit_poses_on_disk.py`: every kit item with a first-person rig has
a third-person pose.

## The replay has it too (2026-11-01)

The round replay's F10 on a man on foot is this chase, built from the same
constants (`FOOT_CHASE_RADIUS`, `FOOT_CHASE_SHOULDER`, the wall pull-in,
`aimDistance`) over his recorded eye and aim (`replay-camera.js`
`placeFootChase`). F11 and F12 are refused on foot there too. See
[round-replay-ux](../round-replay-ux/README.md), "The game's outside views".

## Open

- The client's camera-key handler (CAM-2). Reading it would say whether
  retail's view on foot is this law, and where its rounds start.
- R is inferred. A retail capture of the chase view on foot, with the soldier
  standing on flat ground, would measure it. Measure the man's height in the
  frame against the 57.3 degree vertical field of view.
- The muzzle flash in the chase view was not caught on a frame. It is placed
  at the hidden rig's muzzle off the eye, which approximates the body's gun.
- An automatic's fire torso plays once per clip length rather than looping
  with the burst.

## The body blends between states (2026-11-13, viewer-4x)

The owner: "when I'm pressing C while in normal soldier player view, the
different idle, walking, running, shooting animations change states
instantly, looks very yanky. can they be smoothed?"

Retail blends every state change (ledger ANIM-4, ANIM-20): on entry a state's
weight is 0 and grows `dt x setMorphFactor` a frame (5 by default; the aim
0.7, a round 4, a reload 10000, which is a cut), and each frame every bone is
slerped from where it stands toward the clip by that weight. The bots' bodies
already did this (`bot-visuals.js`, `soldier-actions.js` `MorphBlend`); the
human's own body (`foot-body.js`) cut on every switch but the swim's.

Now each half of his body has a `MorphBlend` (`halves`), restored before the
switch, entered at the new family's clip morph (`stateMorph(clip.userData)`)
on a gait or stance change, and stepped after the mixer. The torso also enters
it for a round, a reload or a thrust (`stabFootBody`) and on the way back
(`stepFootStab`). The swim switches keep their own fade. Checked on El
Alamein in the chase view: stand to run and back, the hip, spine, thigh, calf
and upper-arm bones move 0 to 6 degrees a frame through the switch where the
cut moved them in one.

**What clips the game has for moving sideways and back** (`animations.rfa`
`AnimationStates*.con`): none of its own for a strafe. `Lb_StrafeLeft` and
`Lb_StrafeRight` play the forward run clip (`3PRunLower.baf` at 1.6), the
crouched strafes the crouch-forward clip forwards or backwards, the prone ones
the prone turn clips. Walking backwards is the walk clip played backwards
(`3PWalkLower.baf` at -0.7); running backwards has a clip of its own
(`3PRunBackLower.baf` at -1.6). Turning on the spot is `3PTurnLower.baf`.

**Backing off** (the owner: "Yes, add them"). The human's body now plays its
walk, run, crouch-walk and crawl backwards while he moves backwards, both
halves, as the bots' bodies do (`soldier-actions.js` `reverse`: a `*Backward`
state is the family's clip at a negative rate). Read off his velocity along
his facing: below -0.5 m/s the clip turns round, above -0.1 it turns back, so
a sideways step plays forward, as the game's strafe does. Turning round
enters both halves' `MorphBlend` at the clip's morph. Checked on El Alamein in
the chase view: S walks back reversed (legs' rate -1, the blend 21% in at
0.25 s), Shift+S runs back reversed, A after backing off is forward again,
crouched S reversed and crouched W forward. The run back plays the forward
run reversed, not the game's own `3PRunBackLower` (not in the gait bundle);
the turn-on-the-spot clips are not built.

## Strafing legs from Mixamo (2026-11-13, viewer-4x)

The owner rigged the T-pose German soldier in Mixamo (`~/Claude/BF1942-rigging`)
and brought three in-place strafes: "Strafe", "Strafe backwards" and "Crouch
Walk Strafe Right" ("see if you can combine these animations with the
existing animations ... combine the top and bottom half of the soldier").

- **Converted** with headless Blender (`retarget/convert.py`: FBX import,
  glb export), 33 bones, 30 fps.
- **Which way each goes** (`retarget.py` `ground_speed`: minus the planted
  feet's slide, along his right): "Strafe" is to the right at 1.85 m/s on his
  body, "Strafe backwards" to the left at 0.98 m/s, the crouched one right at
  0.92 m/s. The crouched left is that one mirrored across his centre plane
  (sides swapped, motion reflected), not played backwards, so the leading
  foot still leads.
- **Retargeted onto the legs only.** Mixamo rigged the T-pose `tpose_obj.py`
  made, so its rest is that pose: each frame, `Hips` and the legs' world
  rotation away from rest is laid on `Bip01` and the matching `Bip01` leg
  bone's own T-pose rotation, the hips' bob added to `Bip01`'s position scaled
  to his hip height, and `Spine Root` set to its turn off `Bip01` in the
  game's own walk (or crouch walk). Written as the lower-body gait sidecar
  `models/poses/gaits/strafe.gait.glb` (`strafeRight.lower`,
  `strafeLeft.lower`, `crouchStrafeRight.lower`, `crouchStrafeLeft.lower`,
  each with its `metersPerSecond`), in the same skeleton and track layout as
  `lower.gait.glb`. Checked: the thigh swings 35 degrees and the calf 49,
  as in Mixamo.
- **The page** (`foot-body.js` `STRAFE_FAMILIES`): each strafe's legs under the
  torso of the gait he is in (walk, run or crouch walk), so the game's aim and
  hands stay on his weapon. Chosen while his sideways speed passes 0.3 m/s and
  1.2 times his forward speed, dropped below 0.8 times it; the legs' rate is
  his sideways speed over the clip's (0.4 to 2.5). Entered and left through
  the halves' morph like any other state. Checked on El Alamein in the chase
  view: D strafes right, A left, crouched both ways, W+D diagonally walks
  forward, and in a standalone viewer the legs cross-step under the MP40's
  walk and crouch-walk torsos.
- **The torso faces the front** (the owner: "he's kinda always pointing his
  gun away from the crosshair ... strafe crouch right is almost spot on ...
  even that animation need to be rotated slightly"). Mixamo's strafes run
  with the hips turned toward the step, on average 65 degrees for "Strafe"
  and 45 to 47 for the other two, and the torso twisted back; `Spine Root`
  had been hung off `Bip01` at the walk's offset, so the game's torso and
  gun turned with the hips. `Spine Root` now takes the walk's own facing in
  his frame (the pose root's turn times the gait's `Spine Root` world), so the
  upper body and the gun face exactly as when walking and the legs keep
  Mixamo's turn and step under it. Checked from behind in a standalone viewer:
  walk, strafe right and crouch strafe right show the back square to the
  camera.
- **Tuned** (the owner: "Strafing right is a bit too fast ... strafe crouch
  left his legs/hips are a bit too much rotated"). `retarget.py`'s job list
  carries two knobs per clip: the legs' rate against the measured ground
  speed (the right strafe's at 0.7: its `metersPerSecond` reads 2.65, the
  page's rate is his sideways speed over it), and the share of the hips'
  average turn taken back off the whole lower body about the vertical (the
  mirrored crouched left at 0.5). Measured on `Bip01`'s heading: the crouched
  right 45 degrees off the base, the crouched left 22 (45 before).
- **Open:** the left clip is the owner's slower, different strafe, so it runs
  at a higher rate than the right one; a sprint (Shift) sideways stays on the
  run; the file is local to this tree (not in any extraction, not published).
  To redo: `~/Claude/BF1942-rigging/retarget/README.txt`.

## Jumps on his own body (2026-11-13, viewer-4x)

The owner: "is there a dedicated jumping animation? If not I can make that in
mixamo too", then "Yes, wire them in". The game has three
(`AnimationStatesJump.con`), already in the extracted gaits and played by the
bots (`soldier-actions.js`): `Lb_StandJump` / `Ub_StandJump` (rate 1.1,
morph 4), `Lb_RunJump` / `Ub_RunJump` (about 1.2, morph 100) and
`Lb_RunJumpBackward` (baked reversed at -1.2, morph 50), all one-shots. The
human's body kept its gait in the air.

`foot-body.js` `JUMP_FAMILIES` binds them as families (the grip's own jump
torso, else the gait's), and `syncFootBody` enters one on the tick the
walking body jumped (`jumpTicks` moved): `jump.stand` below 1 m/s, `jump.back`
backing off, else `jump.run`. It holds its last frame in the air, and hands
back to the gait once he is down and 0.2 s have passed, through the halves'
morph. A death, a blast, the water or a stance other than standing ends it;
a jump straight off a landing starts the one-shot over. Checked on El Alamein
in the chase view: stand, walk and back-off jumps each enter their family in
the air and return to stand or walk on landing; mid-air the running jump
tucks a knee with the gun held up.

## The dive and the other stance changes (2026-11-13, viewer-4x)

The owner: "I've seen sometimes with bots they do a running jump to prone
animation, does that exist ... should be wired to the player too". It is the
game's dive: standing to prone enters `Lb_RunStandToLie` / `Ub_RunStandToLie`
unless he is backing off, when it is `Lb_StandToLie` into `Lb_CrouchToLie`
(ledger PHY-8; `soldier-actions.js` `STANCE_ENTRY`, which the bots play). The
human's body had none of the stance changes; it morphed from pose to pose.

`foot-body.js` `STANCE_CHAINS` binds the seven lower transitions as one-shot
families, each with the grip's own torso transition (`Ub_<same>`) or else the
torso of the pose it goes to, and `syncFootBody` enters the chain on the tick
`soldier.stance` changes (`stanceEntryKey` from the stance he left, backing
off by the same flag the backward gaits read), following each one-shot's
`then` to the next where it is another of these. A death, a blast or the water
ends it; a stance change cancels a jump. Checked on El Alamein in the chase
view: a run then Z plays the dive into the crawl family; Z from prone,
`Lb_LieToStand` > `Lb_CrouchToStand` > stand; Ctrl held and released,
`Lb_StandToCrouch` > crouch and `Lb_CrouchToStand` > stand; backing off then Z,
`Lb_StandToLie` > `Lb_CrouchToLie` > prone. Mid-dive he pitches forward onto
his arms.

## The aim in the chase view (2026-11-13)

The owner: "can you add the aim animation on soldiers? ... when a soldier
shoots he always put his gun up to his face, like he's aiming down the
sight, talking about third person here."

- **What the raise is.** A bot that fires swaps its whole torso to the gun's
  `Ub_Fire` (`soldier-actions.js` `fire`). Out of a walk or a run, whose
  torso carries the gun low, that brings the stock up to the cheek. The
  local body already played `Ub_Fire` as a one-shot for each round
  (`stabFootBody('fire')`), but nothing held it while aiming.
- **Built.** While the weapon in hand is zoomed (`hand-fire.js` sets
  `hw.aimed`), standing or crouched, the torso holds the gun's own
  `Ub_Fire` clip at its first frame (`AIM_HOLD`) in place of the family's
  torso, over whatever the legs do (`foot-body.js` `stepFootAim`).
  - It eases in and out at the fire clip's own morph rate.
  - A round fired from the aim plays the clip through and comes back to
    the hold.
  - A reload, a stance chain's one-shot, a death, a blast or the water each
    take the torso as before.
  - Prone keeps the lie aim, which already lies along the sights.
  - It is the mixer's own copy of the clip, because the fire's one-shot
    holds the original.
  - This is a local mod. That retail's chase view shows any aim pose was
    not checked.
- **Checked** on El Alamein, the British assault with the Bren, in the chase
  view:
  - Off: the gun's node sat 0.31 m under the head, standing and walking,
    pointing 0.06 to 0.09 down.
  - Aiming: it sat 0.16 m under, level (0.04 down), standing and walking.
  - `__footBody()` now reports `aiming` and `aimWeight`.

## Diagonals, and the strafe on the bots (2026-11-15, viewer-4x)

The owner: "when you hold down AW and WD or SA and SD ... it looks like the
character is sliding as the going forward animation is playing. Is there a way
to combine the two animations ...? Maybe the diagonal animation just tilt the
legs? ... And we also need this new update + the strafing animation to work on
bots".

**Diagonals: the hips turn.** `viewer-4x/leg-twist.js` handles every angle
between straight ahead and the strafe (which takes over at a sideways speed
1.2 times the forward one, about 50 degrees).
- The gait plays on, and `Bip01 Pelvis` turns toward the motion, at most
  55 degrees and eased at 9/s.
- On this skeleton the pelvis carries only the legs. The upper body hangs off
  `Spine Root`, its sibling under `Bip01`, so the torso, arms and weapon stay
  on the aim.
- Backing off at an angle turns the backward gait's back toward the motion.
- The forward run and the strafe are not cross-faded: their step cycles
  differ in length, and a blend of the two scuffs the feet.
- The turn is undone before the mixer runs and laid on after it, so no morph
  ever starts from a turned pelvis.
- `?legtwist=0` turns it off.

**The player:** `foot-body.js` keeps its own strafe and backward choices and
adds the turn for walk, run and crouch walk.

**The bots** (`bot-visuals.js`, `soldier-actions.js` `FAMILY_HALVES`):
- The bots already loaded the strafe bundle, because their clips are the
  player's `footBodyClips`. Six `strafe.<side>.<gait>` families now let the
  half-body machine play it.
- A live bot's motion against his facing comes from his drawn position,
  smoothed like his speed. It picks the strafe and the backward gait with
  the player's own thresholds (`leg-twist.js` `chooseGaitWay`), and turns
  his hips the same way.
- A replayed man still plays his recorded states.
- A merged far bot (`bot-merge.js`) takes no turn.

**Checked** on Stalingrad, 32 bots, muted: over ten seconds of samples the
bots' bodies played `strafe.left.walk`, `strafe.right.walk`,
`strafe.left.run` and `strafe.right.run` beside run and walk. The hip turn
itself was not looked at in a page: the owner judges it in third person.

**Fix, the same day.** The owner saw no difference on the diagonals. The cause
was that `leg-twist.js` looked the bone up as `Bip01 Pelvis`, but three's loader
names it `Bip01_Pelvis` (`PropertyBinding.sanitizeNodeName`), so no bone was
found and nothing turned, for the player or the bots. It now tries the
underscored name first, as `soldier-view.js` does. The loaded rig's pelvis was
confirmed as `Bip01_Pelvis`.
