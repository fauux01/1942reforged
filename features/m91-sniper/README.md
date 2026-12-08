# The Soviet scout's M91/30 (from Battlefield Vietnam)

Status: built 2026-11-16 in the 4x tree (`tools/bf1942-models/viewer-4x`),
local only, not committed. Local mod, not retail.

The owner, 2026-11-16: "extract the Nagant M91/30 sniper and try to merge it
into the soviet sniper class in our game ... take the animations and arms and
all that into our project ... you can reload one and one bullet for this
rifle". BF Vietnam is out of the usual extraction scope (CLAUDE.md); the
owner named it, for this rifle only.

## Where it came from

- **Source:** the owner's own BF Vietnam rip
  (`~/Downloads/Battlefield_Vietnam_Win_RIP_EN.zip`). The archives were
  unpacked into the session scratchpad, not the repo: objects, animations,
  standardMesh, texture, texture_001, effects, sound, sound_001.
- **The template:** `M91` (`objects/HandWeapons/M91/Objects.con`), with its
  own skeleton (`animations/M91.ske`: base, trigger, reload (the bolt), lens,
  bullet01, bullet02, Rear).
  - Seven parts, all of them meshes.
  - The scope glass is its own part, `W_M91_lens_m1`.
- **The parsers needed nothing new:** stdmesh, ske and baf read BF Vietnam's
  files as they are.
  - BF Vietnam's `UsSoldier.ske` is BF1942's 67 bones, with one weapon mount
    renamed (`Thompson` / `safety`).
  - So its first-person clips drive our arms as they are.
- **Mixing the two games:** both extractors work off a mod chain, so a
  scratch game folder holds a mod `M91Port` that mounts BF Vietnam's archives
  over BF1942's (`init.con`: `game.addModPath Mods/M91Port/`, then
  `Mods/bf1942/`). The arms (BF1942's `BritishSoldier` sleeves and hands)
  come from BF1942, and the rifle, its clips and its sounds from BF
  Vietnam:

      python3 extract_models.py --game-dir <scratch>/port-game --mod M91Port M91 --out <out>
      python3 extract_viewmodel.py --game-dir <scratch>/port-game --mod M91Port BritishSoldier M91 --out <out>
      python3 extract_weapon_sounds.py --game-dir <scratch>/port-game --mod M91Port M91 --out <out>

## What went into the 4x tree (git-ignored asset trees)

- **`models/M91.glb`:** the third-person model, used by bots and pickups.
  - 2,626 triangles; every mesh and texture found.
  - The same file went to the owner as `~/Claude/M91.glb` for rigging.
- **`models/viewmodels/BritishSoldier__M91.fp.glb`:** the first-person rig,
  19 clip families with `postReload` and `pronePostReload`.
  - It is listed in `viewmodels/index.json`, with pairs copied from the
    No4Sniper's (`RussianSoldier__M91` and others: the rig with that
    soldier's sleeves).
- **`models/sounds/`:** the fire report and its distance layers, the bolt
  foley and the per-round clicks, with an `M91` entry in `weapons.json`.
  - Six cloth files (`SoFa*`, `SoMewa*`) share BF1942's names and were left
    as they were.
- **`models/pip/M91-ads.glb`:** the owner's ADS file.
  - `ADS_Anchor` is 3.1 cm behind the lens.
  - The whole `W_M91_lens_m1` is `ScopeLens`.

## Code

- **`bf42/con.py`:** reads `singleBulletReloadtime` and `dropClipOnReload`
  and writes them into the magazine data (`singleBulletReloadTime`,
  `dropClipOnReload`). No BF1942 weapon has either.
- **`extract_viewmodel.py`:** two families, `postReload` and
  `pronePostReload`, from `Ub_PostReload<W>` and `Ub_LiePostReload<W>`.
  - These are BF Vietnam's `AnimationStatesReload.con` DefaultSingle states,
    copied per weapon.
  - The M91's play `1pPostReloadM91` at 0.5, a 2 s close of the bolt, with
    the rifle's own `M91PostReload` clip.
- **`viewer-4x/magazine-change.js` (new):** the reload rule.
  - It was written from BattleView Vietnam's description; that is a BF
    Vietnam port of this viewer, whose `magazine-change.js` cites
    `FireArms::Reload` and `ReloadFinished` in the BF Vietnam Linux server.
    Not copied, and not checked against a binary here: the rip has no Linux
    server.
  - **The time:** `reloadtime` plus `singleBulletReloadtime` for each round
    short, as far as he carries them. The M91 takes 1.65 + 5 x 0.881 =
    6.06 s from empty, against its 6.25 s reload clip (186 frames at 0.16),
    which loads five rounds. A top-up plays the clip's start and is cut where
    the time runs out.
  - **The counts:** with `dropClipOnReload 0` the rounds in the gun stay,
    and the gun is topped up from what he carries. The last spare can be part
    used (`backUsed`, kept in the kit's ammo record, `kit-ammo.js`).
- **`viewer-4x/hand-fire.js`:** the reload's length and its counts come from
  that module. When a shell-at-a-time reload finishes, `postReloadDue` is
  set.
- **`stance-clips.js`, `viewmodel-anim.js`, `arms-rig.js`:** a due post-reload
  plays the stance's `postReload` and holds the arms until it is done. A rig
  without the family clears the flag, so every BF1942 weapon is unchanged.
- **`viewer-4x/kit-swaps.js` (new):** `Rus_Scout`'s No4Sniper becomes the M91
  in the loadouts file as it loads (`kit-loadout.js`), so the spawn screen,
  the kit bar and the bots all see it. The bots' AI row is the No4Sniper's.
  `?m91=0` keeps the shipped kit.
- **`pip-scope.js`:** the M91 is in `PIP.weapons` and `PIP.glb`. A lens that
  is a mesh of its own, all glass, replaces the rig's copy of that glass. The
  PiP lens rides the rifle's lens bone.
- **`ui/map-copy.js`:** the spawn screen calls it "scoped Mosin-Nagant".

## Checked (Stalingrad, Soviet side, muted)

- **Spawn screen:** the Soviet scout row reads "scoped Mosin-Nagant",
  pistol, binoculars, grenades.
- **Deployed as a scout:**
  - The rifle is `M91` on rig `RussianSoldier__M91`, with all 19 families.
  - The PiP attached with the Soviet reticle; the scope's view took 1 ms.
  - The magazine data carries 0.881 and `dropClipOnReload: false`.
- **A top-up:**
  - R with 3 rounds in the gun took 3.41 s (1.65 + 2 x 0.881).
  - It ended at 5 rounds with 4 spares, the last 2 short (18 carried).
  - The post-reload clip played 2 s, then idle.
- **Bots:** a Soviet scout bot carries the M91 (`models/M91.glb` loaded,
  no console errors).

## Not done / not checked

- **Sound:** not heard; every test was muted.
- **Firing during a reload:** BF Vietnam's `1pReloadFireM91` (a shot that
  ends a reload) is not wired. A reload runs to its end.
- **Third-person upper-body clips:** BF Vietnam's `3P*M91` clips are not
  extracted; bots and other players hold it on the existing rifle poses.
- **The HUD's kit icon** is the No4's.
- **Production:** the live site has none of the new files (the model, the
  rig and its index entry, the sounds and manifest, the ADS GLB). Publishing
  them to the assets volume is a kubectl step to confirm first.

## The second ADS file and the soft edge (2026-11-16)

- **The new file:** `M91-ads-2.glb`, the owner's higher-resolution export,
  replaced `models/pip/M91-ads.glb`. Its lens and anchor are as before (the
  lens 55 points, 12.1 mm; the eye 3.16 cm behind it, measured in game).
- **The problem:** the owner, with a screenshot: the M91's glass was clear to
  a hard polygon rim, with no gradient at the edges like the others.
- **Why:** the rifle's eyepiece opening is 10.0 mm across the lens plane, so
  it covers the outer 17 % of the 12.1 mm glass. That is exactly the band
  where the old scope's tube mask and eye shadow fade to black, and those
  layers were sized to the whole lens. The No4's and K98's remodelled
  eyepieces show all of their glass.
- **The fix:** `pip-scope.js` `PIP.windowFor`, the share of the glass a
  rifle's eyepiece leaves in sight, set to 0.8 for the M91. The lens shader's
  `uWin` scales the tube mask and the eye shadow to it, so their soft edge
  falls inside the opening. The reticle and the view still use the whole
  lens. Every other rifle stays at 1.
- **Checked** (Stalingrad, muted): at 0.83 the edge still touched the
  opening's corners; at 0.8 it shows a round soft edge inside the eyepiece,
  like the No4's.

## The third ADS file, and the flat cuts in the glass (2026-11-16)

The owner sent `M91-ads-3.glb`, with a rounder eyepiece in Blender, and a
screenshot: "the edges are still weird ... The lens surface is curved, is
that the issue?". It was not the curve; the lens has 1.7 mm of depth across
24 mm, and the shader maps it flat by position. There were two causes.

1. **The remodelled eyepiece never reached the game.**
   - The scope code swapped in only the other primitives of the lens's own
     mesh. The M91's lens is a mesh of its own, and its eyepiece is part of
     the rifle body, `M91Complex`. So the game kept BF Vietnam's 18-sided one.
   - Fix: `PIP.bodyFor` names other meshes of a rifle's ADS file to draw in
     place of the rig's while PiP is on (`m91: ['M91Complex']`). The rule is
     the housing's: one primitive per rig mesh, or the rig's own is kept with
     a warning.
   - Checked: the rig's `M91Complex` became the owner's 1,869 points (BF
     Vietnam's has 1,662).
2. **Flat bars across the top and bottom of the glass (`pip-scope.js`, all
   rifles).**
   - The tube mask (`sniper_wide.png`, 3640 x 2048 in the 4x tree) has a
     window taller than the sheet (radius 0.5417 of its height): past the top
     and bottom the texture repeats its edge row.
   - On the No4 and K98 that band sits under the glass's own dark rim, and
     shows only when the scope sits oddly against the eye. The owner had seen
     it subtly when the idle fidget plays, or very close to the eye.
   - The M91's smaller window (`PIP.windowFor`, 0.8) pulled it into plain
     view.
   - Fix: toward the sheet's edges the mask blends into a plain round window,
     clear to 1.02 radii and black past 1.08. That matches the sheet's own
     worn edge, measured at 1.0 to 1.05, while the eye shadow closes from
     1.04.
   - A first try, a hard switch at 0.96, drew the bars anyway (the shadow had
     not closed yet) and then a faint seam. Both were seen in game before the
     blend.

Also:

- `?pipdbg=` turns the lens layers off for a test (bits: 2 reticle, 4 tube
  mask, 8 eye shadow, 16 rim, 32 glass). That is how the tube mask was found:
  with it off the edge was round.

Checked (Stalingrad, muted): the M91 shows a round soft edge inside the
owner's eyepiece, with no cuts or seams. The No4 is unchanged.

## The Soviet engineer's unscoped M91, the chase view, and the bolt un-zoom (2026-11-16)

### The engineer's rifle

The owner removed the scope in Blender and set `ADS_Anchor` for the iron
sights (`M91-no-scope-ads-3.glb`, in the tree as `models/ads/M91Iron-ads.glb`):
"can you try to add this as the engineer class on the soviet side? and make
&adstune=1 work on it".

- **`tools/bf1942-models/graft_ads_glb.py` (new):** grafts an ADS GLB into one
  of our glbs:
  - `--mesh`: the named node's primitives are replaced, the base's materials
    kept.
  - `--drop`: the named node is taken out.
  - `--anchor`: `ADS_Anchor` is added under the weapon's root.
  - `--weapon`: the rig's weapon name.
  - `--zoom-from`: another rig's zoom words: the No4's iron zoom, fov 0.4.
- **The new weapon `M91Iron`:** the M91 in every respect but the scope. It is
  made of three files, each `M91Complex` replaced by the owner's 1,310-point
  body and `W_M91_lens_m1` dropped:
  - `models/viewmodels/BritishSoldier__M91Iron.fp.glb`: the rig, with the
    anchor and the iron zoom;
  - `models/M91Iron.glb`: the third-person model, with the iron zoom;
  - `models/poses/RussianSoldier__M91Iron.pose.glb`: the pose.
- **Wiring:** rig index pairs copied from the No4's (`RussianSoldier__M91Iron`
  and others); the M91's sounds; "Mosin-Nagant" on the spawn screen;
  `kit-swaps.js` `Rus_Engineer: { No4: 'M91Iron' }`.
- **`ads.js`:** a rig carrying an `ADS_Anchor` node takes its sight line from
  it, not from the mesh.
  - The rear-sight point is `ADS.anchorReach` (0.2 m) ahead of the anchor
    along its facing, and the front 0.7 m ahead.
  - The built-in row `M91Iron: { notch: 0, eye: 0.2 }` puts the eye at the
    anchor.
  - So every `?adstune=1` key works as on any iron-sighted gun: notch,
    rearX, up/right, eye, flash, and 0 / P / L. It is first on the tuner's
    checklist.
  - PiP rifles are untouched (`pip-scope.js` answers for them first).
  - `M91Iron` also comes off its sights for the bolt (`ADS.boltRifle`).
- **Checked (Stalingrad, Soviet engineer, `&adstune=1`):**
  - The spawn row reads "Mosin-Nagant · pistol · repair pack · mines ·
    detonator · explosives".
  - The rifle is `M91Iron` on rig `RussianSoldier__M91Iron`, with no lens and
    the anchor present.
  - Aimed, the hooded front post sits on the tuner's centre dot.
  - The panel reads `M91Iron: {"notch":0,"eye":0.2}`.
- **Not checked:** the bolt's off-sights cycle on `M91Iron`.

### The chase view

The owner: "the 3rd person view doesn't show the mosin". The third-person body
is a `<Soldier>__<Weapon>.pose.glb`, and the M91 had none.

- `extract_pose.py` through the `M91Port` mod chain wrote
  `RussianSoldier__M91.pose.glb` and BF Vietnam's third-person upper-body
  clips, `poses/gaits/M91.gait.glb`.
- Merged into the tree: both poses go in `poses/index.json`, and in
  `gaits.json` `grips.M91` is set and `weaponGrip.M91` / `M91Iron` are `M91`.
- The run's own `lower.gait.glb` and manifest were not copied over BF1942's.
- Checked: the chase view (C) shows the Soviet soldier holding the Mosin.
- Only `RussianSoldier` has the poses. Another nation's soldier picking up
  the kit has none.

### Out of the scope for the bolt

The owner: "when reloading please go out of scope mode like the no4 sniper".

- **Why it didn't:** BF1942's No4Sniper un-zooms for its bolt through
  `unZoomBetweenFireTime 3`. BF Vietnam's M91 script has that line commented
  out (`rem ObjectTemplate.unZoomBetweenFireTime 2`), so the M91 stayed
  scoped.
- **Fix:** `ADS.unzoomFor` gives a scoped rifle whose script leaves the word
  out the value DICE wrote: `m91: 2`. `hand-fire.js` reads it in place of the
  missing word.
- **Checked:** after a scoped shot the scope stays up 0.5 s, is down from
  about 0.6 s, and is back at about 2.7 s, like the No4Sniper. A magazine
  reload already took the scope down (`startReload`).

- **Tuned (2026-11-16):** the owner's `?adstune=1` reading,
  `M91Iron: {"notch":0,"eye":0.36}`, is now the built-in row in `ads.js`. The
  eye sits 16 cm behind the anchor.

## The hip cross (2026-11-16)

The owner: "M91Iron should have one of these [the hip cross], sniper mosin
shouldn't".

- **Why neither had one:** BF1942 writes `setCrossHairType` and Battlefield
  Vietnam writes `crossHairType`. `bf42/con.py` read only BF1942's spelling,
  so both Mosins carried no `crossHair`, and no cross was drawn.
- **`bf42/con.py`:** reads BF Vietnam's spelling too.
- **`kit-swaps.js` `WEAPON_WORDS` / `weaponWords`:** applied to `hw.data` as
  a rig is raised (`hand-weapon.js`), so it holds over any re-extract. The
  stand-ins take the BF1942 rule over their own game's (BF Vietnam gives its
  M91 `CHTCrossHair`):
  - `M91`: `CHTNone`, as BF1942's No4Sniper and K98Sniper;
  - `M91Iron`: `CHTIcon`, as BF1942's No4.
- **Checked (Stalingrad, Soviet side, muted):** at the hip, `M91Iron` reads
  `CHTIcon` and draws the small white cross, and `M91` reads `CHTNone` and
  draws none.
- **One cross for every hand weapon (the owner: "the crosshairs should be the
  same yellow system on all weapons with hud crosshairs"):**
  - `vehicle-hud.js` `crosshairAim` draws a hand weapon's `CHTIcon` (BF1942's
    fixed white `hk.tga`, on the K98, the No4, the bazooka and now
    `M91Iron`) as the yellow cross that opens with the spread.
  - A seat's `CHTIcon` (an aircraft's gunsight, the Priest's) is a sight and
    stays.
  - `?yellowcross=0` keeps retail's picture.
  - Checked: the K98 at the hip draws the yellow cross (gap 5.1 px still),
    and it opens to 10.5 px while walking.

## The wrung wrist (2026-11-16)

The owner, with a screenshot: "the wrist twist in a weird way, probably
because bf vietnam had more polygons?". Polygons had nothing to do with it.

- **BF1942's first-person arms are three meshes.** The sleeves are skinned to
  the forearms, and each hand is its own mesh, skinned to the hand and finger
  bones only (the rig's three skins: 8, 17 and 17 joints). The skeleton has
  no twist bones. A hand rolled far about the forearm's axis therefore turns
  inside a sleeve that stays put.
- **The measurement** (roll against the bind pose, `rig_wrist_roll.py`'s own
  rule):
  - BF1942's No4 rolls its left hand -32..0 degrees.
  - BF Vietnam's M91 clips roll it up to about 150: in a full reload
    (149 degrees at 5.0 s) and in every shot's bolt cycle (127 at 1.9 s).
    BF Vietnam's left hand works the bolt.
  - The right hands are alike in both games.
- **`tools/bf1942-models/rig_wrist_roll.py` (new):** per frame and per side,
  `share` (0.6) of the hand's roll beyond the idle clip's is moved onto the
  forearm (a roll about the forearm-to-hand axis) and taken off the hand.
  - The axis passes through the hand's origin, so the hand ends exactly where
    the clip put it; only the forearm and its sleeve turn.
  - Applied to `BritishSoldier__M91` and `BritishSoldier__M91Iron`.
  - Left hand: the largest extra roll was 156 degrees; the hand is now at
    most about 63 against its forearm.
  - Right hand: its extra roll was 29 degrees, now under 15.
  - Rerun it after any re-extract of those rigs:

        python3 rig_wrist_roll.py <rig>.fp.glb <rig>.fp.glb --share 0.6

- **`graft_ads_glb.py`** now also reads matrix accessors (`MAT4`), for the
  skins' bind matrices.
- **Checked:** the engineer's Mosin, its fire clip pinned at 1.9 s (the bolt
  cycle's peak), against the original rig at the same frame. The sleeve's
  cuff now turns with the hand where it was skewed and pinched before.

## The Tokarev TT-33 for every Soviet class (2026-11-17)

The owner: "can you add the Model 54 from BF vietnam to the soviet classes in
our version? and call it Tokarev TT-33". Battlefield Vietnam's NVA pistol
(the Model 54, the Chinese TT-33) is the template `TT33`
(`objects/HandWeapons/TT33`).

- **Extracted** from the same scratch mod chain as the M91 (`M91Port` over
  `bf1942`): `extract_models.py ... TT33`, `extract_viewmodel.py ...
  BritishSoldier TT33`, `extract_weapon_sounds.py ... TT33`. Nothing new was
  needed: 17 clip families (no post-reload, a magazine pistol), the fire
  report with its distance layers.
- **Into the 4x tree** (git-ignored asset trees): `models/TT33.glb` (+ `.gz`)
  and its five new textures in `textures/`; `models/viewmodels/
  BritishSoldier__TT33.fp.glb`, listed in `viewmodels/index.json` with pairs
  copied from the Colt's (`RussianSoldier__TT33` and the others); the sounds
  in `models/sounds/` (29 new files; the cloth and SVD files the M91 brought
  were already there) and a `TT33` entry in `weapons.json`.
- **`kit-swaps.js`:** `KIT_SWAPS.nations`, a swap for every kit of a nation:
  `Soviet: { Colt: 'TT33' }`, under a kit's own swaps. The bots handle it with
  the Colt's AI row. `?tt33=0` keeps the Colt.
- **The name:** `ui/map-copy.js` lists it as "Tokarev TT-33" on the spawn
  screen; `kit-swaps.js` `DISPLAY_NAMES` names it in kill lines
  (`comms.js` `killNames`, over the chat layout's template names).
- **Its numbers are Battlefield Vietnam's:** 8 rounds, 4 magazines, a 4 s
  reload.

Checked on Stalingrad, Soviet side, muted: all five classes' rows read
"Tokarev TT-33"; slot 2 drew `TT33` on rig `RussianSoldier__TT33`, all 17
families; aimed, the front sight sits on the centre (the owner's `ADS.tune` row since:
`TT33: { notch: 0.0005, eye: 0.7, flash: [0, 0.015, -0.065] }`); a round
fired (8 to 7), no console errors.

Not checked: its report heard (muted), a bot or a remote player drawn holding
it in third person (they hold it on the pistol poses that exist), its kill
line in a real kill, and the HUD's kit icon (still the Colt's).

## The shovel, the bounding mines and the smoke grenades (2026-11-17)

The owner: "NVAShovel, BouncingBetty and SGrenade would be great additions",
the shovel "only ... as a cool melee instead of just a knife" (Battlefield
Vietnam's digs a spawn ditch), smoke for some classes, the Betty "renamed
German S-mine". Asked and answered: the shovel for the Soviets only, smoke
for the medics, a bounding mine for every side's scout.

Extracted from the same scratch mod chain (`extract_models.py`,
`extract_viewmodel.py`, `extract_weapon_sounds.py`: `NVAShovel`,
`BouncingBetty`, `SGrenade`); each has its full first-person clip set.

**The shovel** (`NVAShovel`, "MPL-50 shovel"):
- Battlefield Vietnam's has no melee at all: its fire deploys `O_Ditch`, and
  its weapon node carries no `fireArms`.
- New tool `tools/bf1942-models/graft_fire_arms.py`: another weapon's
  `fireArms` and `weaponStats` onto a glb, the base's model, clips and camera
  kept, and `--clip NAME:FROM-TO:SECONDS` to cut a clip. The shovel takes
  `KnifeAllies`'s (its `KnifeProjectile` stab, 2 a second, unlimited); its
  five-second dig is cut to the wind-up and overhead chop (0.75 to 1.45 s),
  played in 0.5 s, for `fire` and `proneFire`.
- `kit-swaps.js`: every Soviet kit's `KnifeAllies` (`?shovel=0` keeps the
  knife). Its sound is the knife's (`weapons.json`).

**The bounding mines** (`SMine` "German S-mine" for the Germans,
`BoundingMine` "bounding mine" for the other sides; one model, for the
owner's retexture):
- Battlefield Vietnam's engine sets its Betty off
  (`projectileType PTAntiVehicleAndPersonnel`), which this page does not run.
  The asset keeps its projectile (laid, 360 s, the grenade's explosion
  material 205 against men) with `e_ExplGranade` for its BF Vietnam effect,
  a 10 m radius, and a `proximity` block.
- `viewer-4x/bounding-mine.js` (new): a laid round with `proximity`, armed
  after 3 s, is set off by an enemy soldier on foot within 1.6 m; it hops
  0.9 m over 0.35 s and bursts (`projectile-flight.js` `endRound`), the kill
  his who laid it. Its own side walks over it. In a room a remote player's
  mine is drawn but not set off here (his page bills his rounds), so in a LAN
  game a mine only goes off for the page that laid it.
- `kit-swaps.js` `KIT_SWAPS.adds`: an item added to a class in the next free
  slot (the scouts' slot 6), by nation (`?smine=0` leaves them out).

**The smoke grenades** (`SmokeGrenade`, "smoke grenade", the medics' slot 6;
`?smoke=0` leaves them out):
- Battlefield Vietnam's is yellow marking smoke, made of its own effects,
  which this page's library does not have. The asset's projectile keeps its
  throw and flight (a grey trail now) with a 2 s fuse and a `smokeScreen`
  block (7 m, 40 s).
- `projectile-flight.js` `endRound` hands a finished smoke grenade to
  `guns.onSmokeScreen`; `battle-smoke.js` `screen` pours white puffs from
  where it lies for its burn time; `smoke-screens.js` (new) keeps the screen
  as a sphere that swells, holds and thins.
- **The bots:** `bot-sense.js` `seeClear` (their seeing and re-seeing rays)
  is the world's ray and no screen across the line (`smokeBlocks`). Rounds
  and firing positions keep `lineClear`: smoke stops sight, not bullets.

Checked on Stalingrad, muted: the class screens list the S-mine (German
scout) and the bounding mine (Soviet scout), the shovel on every Soviet class,
smoke on both sides' medics. A laid S-mine armed after 3 s; an enemy bot
moved onto it set it off and it killed him (and the scout 3 m away, as a
grenade would). A thrown smoke grenade's fuse ended in a screen, a white
cloud building to over 100 puffs in 12 s; a line through it reads blocked
and one beside it clear. The shovel draws, chops in 0.5 s and fires its stab.

Not checked: the shovel's damage on a man (a bot moved by script is not hit
by the stock knife either, so the test, not the shovel), bots seen hiding in
smoke in a fight, any of it heard (muted), third-person poses for the three
(the existing ones), and LAN play.

## Mines on anyone, the jump, scouts without grenades, the shovel's delay (2026-11-17)

The owner: "make it so the bouncing bombs can activate and kill yourself and
friendlies too ... you don't instantly die right when you have laid the
mine. Also remove grenades of snipers, just give them anti personel mines,
and just for now keep the mine icon ... shovel hit have to come slightly
delayed", and "you gotta get it bouncy when activated right?".

- **Anyone sets it off** (`bounding-mine.js`): after its 3 s, a mine goes
  live only once nobody has been within its 1.6 m (the man who laid it, or
  whoever stands on it then, steps off first); from then on any soldier on
  foot within 1.6 m sets it off: enemy, teammate or the man who laid it. A
  man in a vehicle still does not. The kill stays his who laid it.
- **The jump:** the old hop wrote the mine's height by hand, which its own
  flight (`projectile-flight.js` `stepFuseRound`, the body's step) overwrote
  every frame. Now the trigger wakes the round's body (off its contact, not
  resting or stuck) and throws it straight up at `sqrt(2 g hop)` with the
  body's own gravity (14.73), so it rises `hop` (0.9 m) and bursts at the
  top, `v / g` later (about 0.35 s). `stats.rise` is the last jump's height
  (`window.__boundingMines()` with `?shots`).
- **Scouts:** `KIT_SWAPS.adds` gained `replaces`: the scout's mine takes the
  grenades' slot (`GrenadeAllies`/`GrenadeAxis`) and their icon is the
  landmine's for now. A kit with nothing to replace still gets it in the
  next free slot.
- **The shovel:** `throw { fireDelay: 0.3, hideDuringFireTime: 0 }` on its
  `fireArms` and rig `weaponStats` (`NVAShovel.glb` and its first-person
  rig): the swing starts on the click and the stab leaves 0.3 s later.

Checked on Stalingrad, Soviet scout, muted: the class line reads "scoped
Mosin-Nagant, Tokarev TT-33, MPL-50 shovel, binoculars, bounding mine", the
mine in slot 4; laid, it stayed dead while the scout stood on it, went live
once he stepped 6 m off, and when he stepped back on it jumped 0.82 m (the
0.9 m at 30 Hz sampling) and killed him. German side checked earlier the same
way (the S-mine in slot 4). The shovel's stab left 333 ms after the click.
Not checked: a teammate bot setting one off in a fight, the jump heard.


## The added items on the weapon bar (2026-11-17)

The owner: "the smoke grenade doesn't appear on the inventory list, although
I can select it with the num pad, just use the normal grenade as a
placeholder". The bar draws the kit's own `weaponIcons` list
(`soldier-hud.js` `kitWeaponIcons`), which `KIT_SWAPS.adds` had not touched:
it only wrote `items` and `weapons`. Now an added item's icon is appended to
`weaponIcons` too, and a replacing item takes the replaced one's place there
(the scouts' grenade icon had stayed in slot 4; it is the landmine's now).
`iconLike` names kit weapons whose icon to borrow: the smoke grenade shows the
kit's own grenade (Allied or Axis), the placeholder until it has its own.

Checked on Stalingrad, Soviet medic, muted: six slots on the bar, the sixth
the grenade icon, highlighted with the smoke grenade in hand. Every medic kit
in the loadouts gets six icons, the German ones the Axis grenade.

## The mines' throw (2026-11-17)

The owner: the anti-personnel mine "flings the bodies way too far up in the
sky, they should explode their body parts and maybe max 1m up in the air,
yk? not 20 m". Two throws were at fault:
- **The body:** the mine's projectile had no `forceOnExplosion`, so it took
  the engine's 150; the soldier's `explosionForceMod` is 75, so
  `75 * 150 / 10 m` hit the 600 cap (`knockback.js`
  `soldierBlastAcceleration`): 20 m/s into his body, which the ragdoll
  carries. The mine's projectile (`SMine`/`BoundingMine` glbs and their
  first-person rigs) now carries `damage.forceOnExplosion 20` (the vanilla
  landmine's is 30): `75 * 20 / 10` = 150, 5 m/s, under a metre straight up.
- **The parts:** a severed limb leaves at 6..11 m/s along the blast's push
  (`gore.js` `sever`). `GORE.pieceThrow` caps it by the weapon that killed
  him, 4.5 m/s for `SMine` and `BoundingMine` (about a metre up); every
  other weapon keeps the body's 45.

Checked on Stalingrad, muted: a teammate bot put on a live bounding mine set
it off (0.82 m jump), was killed (weapon `BoundingMine`, 0.8 m from the
burst), lost five parts, and was thrown at 5 m/s, mostly sideways; no ragdoll
joint rose above 1.22 m over the ground.

## A smoke grenade that pops in the air keeps falling (2026-11-17)

The owner: "can you make the smoke grenade keep falling even if it has
started producing smoke? if you throw it in a high angle it burst open with
smoke before it lands on the ground, making the smoke cloud be stuck in the
air". The 2 s fuse ended the round where it was, so a high lob started its
screen at the top of the arc and left it there.

- `projectile-flight.js` (`smokeStillFalling`, `SMOKE_FALL`): a smoke
  grenade whose fuse runs out while it is still a moving body (not at rest,
  not stuck) starts its screen there and stays in flight; each frame the
  screen follows it down and along its bounces. It ends where it comes to
  rest (or 20 s past its fuse, a lost one), and the screen settles there.
- `battle-smoke.js` `screen` returns its pouring source, and the page's
  `guns.onSmokeScreen` (`map.html`) returns a handle that moves the drawn
  source and the bots' sight screen (`smoke-screens.js`) together.

Checked on Stalingrad, muted, with the fuse shortened to 1 s in the page so
a 50 degree lob popped at the top of its arc: it began pouring 10 m over the
ground, the screen followed the grenade down and through its bounces, and
settled on the ground where it stopped. A throw that lands before its fuse
pours where it lies, as before. Not checked: by eye in a match, LAN.
