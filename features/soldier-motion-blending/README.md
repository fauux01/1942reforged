# Soldier motion blending

**Status: built 2026-12-15, in `viewer-4x` (the game).** Three changes to how
third-person soldiers move, for bots and the player's own body in the chase
view. Remote players (`netcode-render.js`, `remote-gait.js`) draw through their
own code and have none of the three yet.

Reported problem: a soldier switching from his gun to a grenade or pistol
swapped instantly, with no transition.

## 1. The weapon draw (retail behaviour)

`BFSoldier::enableItem` enters `Ub_{Stand,Crouch,Lie}RaiseWeapon<W>` whenever
an item is raised (ledger ANIM-15). The draw is a cut (`setMorphFactor 10000`),
plays at 1.6 (0.625 s), and returns to `_POSE_`. The bundles have carried the
clips since 2026-10-29. Before this change, only the replay entered them,
because a recording names the state (`SoldierActions.followRecorded`). Live
bots and the player's body only morphed the torso to the new grip.

- `soldier-actions.js` `raise()`: the torso goes into the draw for the pose
  the body is in. It is entered as the recorded draw is, so a stance change
  keeps it (`stanceChanged` `drawing`, the engine's `isReadyToUse`).
- `bot-visuals.js` `wear`: a live bot's new body calls `raise()` after
  `adopt`. A replayed man's recording still names the draw itself.
- `foot-body.js`: `raises` (one clip per pose) played through `stabFootBody('raise')`
  when `ensureFootBody` changes weapon. A cached body parked mid-draw lets go
  of it.

Checked in the pane, Omaha:
- A bot forced from Sg44 to WalterP38 entered `Ub_StandRaiseWeapon`, then
  `stand.upper`, and drew again on the way back.
- The player body's `stabKind` is `raise` on keys 2 and 1, for 15 frames at
  6.6 fps. The page clamps each frame's time step, so that is about 0.6 to
  0.75 s of game time.

## 2. Gait rate (local mod)

Retail plays each gait at its state's fixed rate (ANIM-1). That suits a soldier
at the gait's speed, but a bot easing in and out of a run, or walking at 3.5 m/s
before the run takes over, slid his feet.

`soldier-locomotion.js` `gaitRate(family, speed, backward)` returns his speed
divided by the gait's own speed, clamped to 0.6 to 1.4. The gait speeds are
`DIRECTIONAL_SPEED` (run 6, backward 4, walk a third of those, crouch-walk 2,
crawl 1). Other families return `null`. `?gaitrate=0` turns it off.

- Bots: each action keeps `baseScale`, its state's own rate. After the step,
  both halves of a moving gait play at `baseScale * gaitRate`.
- Replays keep retail timing.
- The player body sets the family's clips each frame.

Checked: a bot walking at 3.45 m/s played at 1.4, and runs at 4.8 and 5.3 m/s
played at about 0.8. Each rate is set at the bot's own step, and far bots step
every second or fourth frame, so a sample can lag the speed it is read beside.
Two runs read at 2 and 3 m/s showed 0.85, where the clamp gives 0.6.

## 3. Planted feet (local mod)

The clips are made on flat ground, and the body is placed by the ground under
its centre. On a slope the uphill foot sank and the downhill one floated.
The ground is a cast straight down through the collision world
(`groundCaster`: terrain and statics, not the sea), so ramps, stairs, floors
and decks count as the hills do. That is three casts per body per frame (his
centre and each foot), and each hit's normal tilts the sole.
`foot-plant.js` `FootPlant` runs after the mixer and the leg twist, and is
undone before the next step, like `LegTwist`:

- The hips drop as far as the lower foot's ground is below his centre.
- Each leg's knee, then hip, turns (two-bone IK) to carry its foot to its own
  ground, plus the height the clip lifts it.
- The sole keeps the clip's angle, tilted onto the slope (at most 0.45 rad).

The offsets ease at 14/s and reach at most 0.4 m.

When it is skipped:
- His centre is more than 0.15 m off the ground the cast finds: a jump or a
  fall.
- He is a replayed man, who is drawn as retail draws him.
- He is lying down, swimming, in a held state (blast, chute), or leaned.
- Bots only: he is past 40 m, out of sight, or merged into a far crowd.

`?footik=0` turns it off.

Checked:
- `tests/test_soldier_motion_blending.py`: a synthetic leg chain on flat
  ground, a 31° side slope and a 20 cm step ends with both soles 5 cm (the
  clip's lift) above their own ground, and `undo` gives the clip back.
- Pane, player on a 15° slope at Omaha (960.99, -1131.16): toes 7 mm above
  the ground on both sides. With it off, one floats 68 mm and the other sinks
  34 mm.
- Test yard, the player on the owner's 20° ramp (world 374.6, -300.6): toes
  5 mm above the ramp on both sides. With it off, one is 49 mm into the ramp
  and the other floats 69 mm.
- Pane, a bot within 40 m at Omaha: planted while running, walking, standing
  and strafing.
- Cost, test yard, 64 bots, 32 in range (`perf=1`, the `v:step` lap): 0.78 ms
  a frame on against 0.76 ms with `footik=0`. That is mostly flat ground,
  where the casts run and the IK is skipped. On slopes each planted man adds
  two leg solves.

The rig scene's own `updateMatrixWorld` is wrapped (`lodMatrices`) and does
not update its parents, so `apply` uses `updateWorldMatrix(true, true)` to
take the group placed this frame.

## Open

- **Remote players** get none of the three: the draw, the gait rate or the
  planted feet. Their bodies are `netcode-render.js`'s.
- **A throw can cut the draw short.** A bot's hands are ready after 0.6 s
  (`BOT_HANDS.seconds`), and the body swap waits on a load, so a grenade
  thrown at once cuts the end of the 0.625 s draw.
- **A bot's grenade draw is not checked in the pane.** The player's DP to
  GrenadeAllies swap in the test yard plays the draw. A bot's grenade uses the
  same `wear` path as the Sg44-to-pistol swap that was checked.
- **No picture of the feet.** The chase camera cuts off at the knees, so the
  pane checks are numbers. Nobody has looked at a planted bot up close.
- **Gait torso rate leaks.** A strafe or jump torso is the same three.js
  action as the run's, so the player body can carry the last gait rate into
  it (0.6 to 1.4).
- **Rest of the list.** Leaning into strafes and turns, and lag in the upper
  body's aim, were suggested and not built.

## Fixed in passing

`sun-shadow-tsl.js` read `location` when it loaded. Since the 2026-12-15 halo
fix, `ground-fog-tsl.js` imports it, so node harnesses that load the fog
crashed (`test_world_depth_write`, `test_m2_flamethrower`). Its three URL
reads are now guarded.

## Items with no third-person pose (2026-12-15)

Reported after the draw went in: many switches changed the weapon in first
person while the third-person body kept the last one and played no draw. The
body (`foot-body.js` `ensureFootBody`) and the bots' bodies change only when
`models/poses/<soldier>__<item>.pose.glb` exists, and the local mod's added
items (`kit-swaps.js`: Battlefield Vietnam's shovel, TT-33, bounding mine and
smoke grenade, and the S-mine) came with first-person rigs only.

`tools/bf1942-models/graft_item_poses.py` writes them: each item in the pose of
the vanilla item it stands in for (shovel in the knife's, TT-33 in the Colt's,
both mines in the landmine's, smoke in the grenade's), for every soldier, with
the item's own meshes in the welded `Complex`, and `gaits.json` `weaponGrip`
pointing at the donor's clips. 40 files, then `optimise_mesh.py --mesh-root
viewer-4x` for their `.gz`. Re-run it when an item is added to `STAND_INS`.
`tests/test_soldier_motion_blending.py` `ItemPoseTests` checks none is missing.

Checked on Kursk as the Soviet scout: rifle, TT-33, bounding mine, binoculars,
shovel and back, each switch changed the body and played the draw.

Open:
- **Players get the new poses only with a site deploy** (the extracted tree is
  not in the repository).
- **The test yard builds the body as `GermanSoldier`** for a Soviet player
  once he switches items (the switch asks for `deployTeamId`'s soldier, which is
  Kursk's team 1 there), so a switch back to the M91 finds no pose. Kursk
  itself is right.
- The grip of each item in the donor's hand was looked at for the shovel only.
