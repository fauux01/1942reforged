# M2 flamethrower

The owner asked on 2026-12-08 for the M2-2 flamethrower. They wanted it simplified to the tanks on the back, the hose and the gun. They also wanted the hose worked out, a flame that lobs burning liquid rather than a beam, and a cooldown so it is not overpowered. The source is "Flamethrower M2-2" by Lorenzo Dragotto on Sketchfab (CC BY 4.0, credited in `ui/credits-modern.js`).

The owner reduced the model in Blender themselves (`M2_game_backpack.blend`, about 2,000 triangles in total). The file holds three meshes on one armature:

- `Backpack`: the tanks and frame.
- `Hose`: skinned to the chain `Hose_01`..`Hose_08`.
- `Handpiece`: the gun.

The owner asked for it to be rigged in a way that works in the game, with reference points added as needed.

## The real gun (TM 3-376A, 1944)

- About 4 US gallons of fuel in two tanks, with a nitrogen pressure tank between them. That is 8 to 9 seconds of fire in all.
- Fired in bursts of a second or two. There are five ignition cartridges per load, and each burns about 10 seconds.
- Liquid fuel reaches about 20 yd, thickened fuel 40 to 50 yd. The thickened stream is a narrow rod of burning gel. It takes seconds to arrive at long range and keeps burning where it lands. Unlit fuel can also be sprayed first and lit afterwards.
- It weighs 68 to 72 lb filled. The gun is 30 in long and the hose 37 in.
- It is fired from the hip. The owner's wartime photos (2026-12-09) show the right hand on the rear grip at the hip and the left hand forward on the front grip.

## The pieces

`~/Claude/source/build_m2_flamethrower.py` (Blender, run on the owner's file) writes two glbs. They are copied into `tools/bf1942-models/weapon-models/`.

- **`m2flamethrower.glb`, the gun.** It is in the StG 44's weapon frame (`Sg44Complex`). The rear grip's top is at (0, 0, 0.07), where the M3's trigger is. Its empties:
  - `REF_Muzzle_exit`
  - `REF_Hose_inlet` (the hose bone's end on the gun)
  - `REF_Grip_rear`
  - `REF_Grip_front`
  - `m2Hose.inletDir`

  It also holds `M2Gel`, the glowing ball drawn as the round.
- **`m2flamethrower-tanks.glb`, the tanks and the hose.**
  - The tanks are y up, with his back at -z and the origin on the harness's middle. `REF_Hose_outlet` is at the bone `Hose_01`'s head.
  - The hose is skinned to its eight bones. Each bone is a direct child of the rig, taken off the chain, so the page can place each one in the world. The rings that were weighted to the backpack and the handpiece go to the chain's end bones.
  - The rig's extras carry the rest lengths (0.90 m in all).
  - A material left at Blender's default grey takes its viewport colour (the rubber).

`graft_m2flamethrower.py` puts the gun in the Thompson's place in the Thompson's own files, as `graft_m3greasegun.py` does for the M3: the 3P weapon, the first-person rig and every pose file. The Thompson's magazine and cocking knob lose their meshes. Its shell bundle is dropped, and its muzzle bundle moves to the nozzle. It copies the tanks to `models/gear/US_m2_flamethrower_tanks.kit.glb`. Run `optimise_mesh.py --mesh-root viewer-4x` after it.

## In the game

- **The kit.** It is the US Army's and the Marines' assault second kit (`kit-swaps.js` `variants`, id `m2`), in place of the BAR. It is offered on maps from 1943 on (`levels`), and a quarter of the bots take it. `?m2=0` leaves the BAR alone.
- **The tanks.** They are worn gear (`kit-gear-data.js` `m2Tanks`) on the pack frame, raised high on the back as the owner asked. The variant's `hideWorn: ['back']` takes off the BAR gunner's own pack. `kit-extras.js` `hiddenWorn` applies it in `soldier-dress.js` and in the Kit Inspector. The variant also drops the BAR belt.
- **The hose.** `m2-hose.js` runs once a frame from `kit-extras.js` `updateGear`, for every body near the camera holding the M2. The Kit Inspector also calls it in its draw loop.
  - It lays the eight bones on a Catmull-Rom curve. The curve leaves the outlet along `Hose_01` and passes his right hip (`M2_HOSE.hip`, in the tanks' frame), so it goes round him, not through him. It comes into the gun along `inletDir`.
  - That middle point is let down until the curve is as long as the hose. Past that length the hose is stretched evenly, never broken.
  - Each bone is turned by the shortest arc from its rest onto its run.
  - `?m2hose=0` leaves the hose as modelled.
- **The hold.** It is the M3's hands (`ppsh-hold.js`): the right hand on the rear grip, the left hand upright round the front grip. In third person the gun is carried at the hip. The new `carry` on the right hand's node moves the clip's shouldered gun in its own frame, about the right palm, before the hand is solved onto it: 30 cm down, 12 cm back, 10 cm to the right, the nozzle 8 degrees up and turned 12 degrees in. First person keeps the Thompson's view for now.
- **The fire.** INVENTION, held to the real gun:
  - **The fuel is rounds.** 10 gel blobs a second, 80 to a load (8 s). The gun holds one load and carries one refill, which takes 8 s.
  - **Each blob is a drawn `shell`,** like the bazooka's round: 42 m/s under 0.9 of the world's gravity, gone after 1.3 s. Fired flat from the hip it carries about 20 m; held up 10 degrees, 45-odd metres. The bots fly it the same way, lobbed on the arc that lands it (`bot-rounds.js`), and use it from 30 m in (`kit-swaps.js` `aiOver`).
  - **A hit** does the Thompson round's damage (material 216), falling off from 20 m.
  - **Where a blob lands,** the gel burns on for 15 s as a ground fire 1.4 m across (`map.html` `onImpact` → `blast-fx.js` `groundFire`), one fire to a spot. The fire hurts whoever stands in it (`fireContacts`, as other fires do: not in rooms).
  - **The stream** is drawn by the page, not as the blob (see "The stream" below). Under `?m2flame=0` the glowing blob and its `e_fire4` puffs come back.
  - **One tank, no reload.** The M2-2 held about 4 US gallons of fuel and used about half a gallon a second (TM 3-376A), so about 8 s of fire; sources give 7 to 10 s. The gun has 80 blobs at 10 a second, `numOfMag 1`: the loaded tank and no spare, so it never reloads. An ammo box tops the tank up (`fire-state.js` `reloadAmmo`). There is no heat: the tank is the limit. The owner asked for this after a play test (2026-12-09).
  - **No idle fidgets.** The first-person arms are the Thompson's, and its three idle fidgets tip the gun down to look it over. On the M2 they read as the nozzle dropping and jolting at random, so the graft drops them.

## The stream

The owner asked on 2026-12-09 for a better flame: black smoke, a fireball that leaves the nozzle fast, a lens effect rather than volumetric flames, powerful and warm. They sent photos of M2 and wartime flamethrowers firing for reference. While it was being built they added two things. The start should be thin streaks, like the bazooka's trail, that grow into fireballs and black smoke. And the stream reaches far, so the gel should leave fast and the sprites should look fast, not like circles. The first build had drawn an orange egg: a glowing blob ten times a second, with additive puffs, a cannon-sized light and the Thompson's muzzle flash, all in the bloom.

- **One line, not beads** (`flame-stream.js`). Rounds fly 4 m apart. Each frame, each round draws the stretch between itself and the round fired after it; the newest draws back to the nozzle while the trigger is held. A stretch gets a few slices at random points, each aged by where it falls. The number is set by the stretch's length and the slice's life, so the line is equally dense everywhere.
- **The slices** (`blast-fx.js` `flameJet`, tuned in `blast-tiers.js` `FLAME_JET`):
  - **About the first 0.2 s (6 m):** thin white-hot streaks, drawn out 5 to 8 times along their way, turning orange.
  - **From 0.02 s:** fuel balls that grow from 0.2 m to about 2.4 m and then double. They keep a third to a half of the round's speed, are slowed by drag and rise, and are drawn out along their motion while fast, rounding as they slow. Most are the procedural ball, which holds its heat. Some are the rendered fuel-ball flipbook, which rolls and turns to soot.
  - **A white-hot heart** in the young part.
  - **Black smoke,** started where its fireball will be 0.4 s later. It rises for 4 to 6 s and grows to 5 to 7 m.
- **At the nozzle** (`flameBurst`): a quick fireball, out fast and stopped hard, on every round. There is no powder muzzle flash: `round-launch.js` `lightMuzzle` skips the M2.
- **Where the gel lands** (`flameSplash`): two fuel balls, a smoke puff and a light, beside the ground fire.
- **The light** (`combat-light.js`): a new `flame` kind, 15 m and power 2.1, lit again on every round. It reads as one warm flicker on the ground, walls and his own arms. `flashKindOf` returns it for a `flameGel` round. Before, the M2 was a cannon: a cannon-sized light, ringing ears near it and a cannon's distant report.
- **The lens** (`flame-lens.js`), for his own stream only: a warm bloom and a thin horizontal streak where the stream's heart is on screen, and a warm wash from the screen's edges. It rises in 0.08 s and fades over 0.45 s after the last round. It is a DOM layer like `lens-grime.js`. `?m2lens=0` turns it off.
- **In first person** his rounds leave his eye. The stream starts at the nozzle he is drawn holding and closes onto the rounds' flight over 0.3 s.
- **Cost:** at most 180 particles a frame for all shooters. The stream thins past 120 m and is not drawn past 400 m. One gunner keeps about a thousand alive, in the 8,192-slot ring the explosions share.

It was looked at only in the Kit Inspector, with no level light, bloom or fog. In game it will look brighter and warmer. The tuning (sizes, heat, smoke) waits for the owner's look in game.

## Firing in the Kit Inspector

The owner also asked for the Kit Inspector's FIRE button to work for every class, since it showed almost nothing. It had fired its rounds with nothing to draw them:

- **No effect library,** so no muzzle flash, smoke or casings.
- **A bullet** at 1,000 m/s is gone in a frame.
- **The M2's pose files had no gel body,** so the gel flew as a bullet's grey tracer.

`kit-fire-fx.js` fixes that:

- **The game's effect library** (`_shared/effects.glb`) is loaded.
- **Muzzle flashes:** a pose file has the gun's FireArms but not its flash bundles. Each round, an invisible copy of the weapon's own glb is laid on the held gun and its bundles are played, as the map does for a bot (`bot-rounds.js` `flashBody`).
- **The M2:** its stream (`flame-stream.js`) is drawn. Its rounds strike a floor at the figure's feet (`floorCollider`) and leave their fires there.
- **The graft** now gives every M2 file with a FireArms node the gel body. The trail stays in the weapon files only.

Left out there: the level's light on the flashes, impact effects (the damage tables) and sound. In the inspector the M2 fires where its hip carry points, a little down, so the gel lands about 6 m out.

`tests/test_m2_flamethrower.py` covers four things:

- the hose keeps its length while it can, and stretches past it;
- standing and kneeling, the gun is held under the shoulder with both palms on the grips;
- the built weapon's round, trail, gel, one 8-second tank with no heat, and no first-person idle fidgets;
- the stream's warm `flame` light (not a cannon's), the lens rising fast and falling slower, and the streaks drawn denser than the balls.

## Not done yet

- **The tuning** of the stream is untested in a level.
- **First person** still holds it at the shoulder, as the Thompson.
- **The class picture and the weapon bar's icon** are still the BAR's.
- **Prone** has not been looked at.
- **The hose is shorter than the route.** At 0.90 m it is shorter than the route round the hip, so it is usually stretched a little.
- **The hand tuner** (`?handtune=1`) does not move `carry`.

## In game, after the first play test (2026-12-09)

The stream looked weaker in game than in the Kit Inspector. The causes, all fixed:

- **A gel round out of time in the air went off as a shell.** It has a splash radius, so `map.html` `onImpact` drew the full blast for it: fireball, black smoke, shake and lens mud in mid-air. A gel round now draws no blast. It falls onto the first thing below it, such as a carrier's deck (`guns.collider`), else the terrain, and burns there.
- **Flames moving away from the eye did not stretch.** The blast-fx stretch used only the sideways part of a particle's speed on screen, so a stream seen from behind its gunner drew as round dots. It now adds the pull toward the vanishing point. This applies to every stretched card (sparks, debris).
- **The stream fell apart into a ball a round (the main cause).** Rounds fly in the map's 30 Hz sim step, but the stream counted a round as still flying only if it had been stepped in the last drawn frame. On a 60 or 120 Hz screen every frame between two steps lost that link, and each round drew only its own short piece: ten separate balls a second. The Kit Inspector steps rounds every frame, so it never showed this. `flame-stream.js` now tells by the clock (a round not stepped for 0.12 s is gone). A test flies rounds on a 30 Hz tick drawn at 120 Hz and checks the line has no gap over 1 m; under the old rule it fails.
- **A fireball off the nozzle every round.** `flameBurst` played for each round, ten bright balls a second that read as beads from behind. It now plays once, at the start of a pull.
- **First person saw no stream near the gun.** Its first 5 m were thin streaks seen end-on. Small fuel balls now start almost at the nozzle (`streak.balls` 0.12, `ball.s0` 0.2), so the gunner sees a rope of fire off the gun.

## Feel, after the second play test (2026-12-09)

- **The gun jumped down about once a second in third person.** The body played the Thompson's torso fire (`Ub_Fire`, the gun put to the cheek) as a one-shot that a held trigger restarts when it runs out. With the M2 at the hip, each restart threw the gun down for a moment. `foot-body.js` `stabFootBody` and `bot-visuals.js` now play no torso fire for the M2.
- **Recoil like a hose, not a machine gun.** The fast back and forth was the Thompson's fire loop on the arms, kicking ten times a second, and its camera shake at 700 to 2000 rad/s. The M2's first-person fire now holds the aim pose under a slow rumble (rates 4 to 13 rad/s: `RUMBLE` in the graft). The aim recoil is a climb that does not spring back (`up` 0.16 to 0.2 a blob, about 1.3 look units a second, against the BAR's 1.8; a little side to side), which the gunner holds down with the mouse.
- **Where the stream starts in first person** is the 1P muzzle emitter under `e_MuzzThomp`, at the nozzle. The ADS tuner's flash offset moves that bundle, so it moves the stream's start too, and its red marker shows the point.

## Where the stream starts (2026-12-09)

- **Chase view.** The stream started at the soldier's eye, metres out, not at the gun. `map.html` `groupMuzzle` took the drawn gun's muzzle from `bot-rounds.js` `bodyMuzzle`, which needs the weapon's glb, and only a bot carrying an M2 loads it: alone on the map there was none. It now reads the drawn M2's own `Muzzle_exit` off the body (`m2-hose.js` `nozzleOf`), as the Kit Inspector does.
- **First person.** The owner's tuner reading, `flash: [0.01, -0.01, 0.435]`, is in `ads.js` `ADS.tune.M2Flamethrower`.
- **The stream leaves along the barrel.** The rounds (and the damage) fly from the eye to the crosshair, as every gun's do. The stream now runs out from the nozzle along the barrel at the round's speed and bends onto the round's flight over its first 0.3 s (`join`). Before, it closed straight onto the round and left the gun at the eye line's angle, steeper than the gun points in the chase view. A barrel more than 60 degrees off the aim takes the aim.
- **No ADS and no zoom.** The owner asked for none (2026-12-09): the graft drops the Thompson's `zoom` from the M2, which is what `ads.js` `adsWanted` needs.
- **`?m2jet=streaks`** draws the stream's thin streaks alone (no fuel balls, no smoke), to see that they are there in game. A simulation of the map's 30 Hz flight with rounds out their full 1.3 s finds none dropped by the per-frame cap.

## Burning (2026-12-09)

Asked for: the gel should be deadly. A man it touches is on fire, and stepping out of the fire does not put him out. He plays a burn agony, then dies and falls as a ragdoll. His body is charred black and keeps burning after death until it is cleared.

- **Catching fire** (`burning.js`, map.html `ignite`): a gel round that strikes him; any man whose feet are within `BURN.splash` (1.4 m) of where a gel round lands; or walking into a gel fire (blast-fx.js tags the M2's ground fires `gel`, and `burningAt` now returns the fire). Credited to whoever fired the gel. Only in the page's own game, as the other fire damage is.
- **Burning:** `BURN.hp` 34 a second, wherever he goes, so a full man is dead in about 3 s. Water puts it out. Billed as fire (no blood wounds or flinches each tick), with the firer as the killer.
- **Agony:** a bot alight `agonyAfter` (0.8 s) gives up. His body plays `Lb_BurnAgony` / `Ub_BurnAgony` (bot-visuals.js `agony`), his gun is hidden, his body is not swapped or bent to his aim, and his controls are dead (world.js `setInput` gives the idle word while `player.agony`). What is left of his hit points burns off evenly over the clip, so he dies as it ends. The ragdoll then starts from the clip's last pose. The human burns to death on his feet; there is no first-person agony.
- **Char and fire on the body** (`burn-body.js`): his meshes get their own copies of the kit's materials, darkened to near black over 2.5 s. Two fires (`blast-fx.js` `burn`, which follows a bone and lights what is round it) sit on his chest and hips while he lives and after, until his corpse is cleared. A charred corpse is kept out of the resting-body batch, which would draw him in the kit's own colours.
- **The clip** comes from a Mixamo "Zombie Agonizing" on the T-pose German soldier. `~/Claude/BF1942-rigging/retarget/retarget_body.py` retargets a whole Mixamo body onto the biped (every bone the strafes used plus the spine, neck, head, arms and hands; the hips' height kept, their drift over the ground dropped). It writes `models/poses/gaits/burn.gait.glb`, which `foot-body.js` loads with every body's clips. Checked on the strafe clip: the legs match the leg-only retarget to the tenth of a degree. Without the file a burning bot dies standing, as the human does.
- **Light:** the gel's small ground fires now flicker their light on what is round them (they were under the size cut), and the stream lights its middle once a round (`blastFx.glow`), not only at the muzzle.

Open: the human's own body is not charred (it is the same body after he respawns); a far bot drawn as one merged mesh shows his kit's colours while he lives; the burn bundle is local to this tree, like the strafes.

## Pacific only, and the bots (2026-12-09)

- **Pacific maps only** (asked for: the Marines' weapon): `kit-swaps.js` lists the M2 kit on `guadalcanal`, `iwo_jima`, `wake`, `midway`, `coral_sea` and `invasion_of_the_philippines`, and on no European map.
- **Bots take it, rarely.** 20% of the assault bots dealt on those maps, and never as many as carry the BAR (kit-variants.js's tally, as for the MG 42). A side needs two BAR men before its first flamethrower, so a small game may have none. A simulated 40 deals of six assault bots on Iwo Jima gave about one in ten.
- **The M3 is as common as the Thompson** among the medic bots: share 0.5, and `even: true` takes it out of the tally that keeps a second kit under its base.
- **A bot fires the M2 only up close.** Its AI row reaches 25 m, so the fire plan walks him in to 22 m (0.9 of it) before he holds the trigger. `closeOnly` makes that a hard rule at the input (`bot-aim.js` `outOfReach`): whatever plan set the trigger, he does not fire at a target farther than that.

## The agony clip, built (2026-12-09)

`burn.gait.glb` is in the tree: Mixamo's "Zombie Agonizing" (4.67 s, 141 frames at 30 fps), retargeted with `retarget_body.py`. The hands come within 0.08 m of the head, and the head drops from 1.37 m over the feet to about 0.9 m as he doubles over. All 110 tracks (22 lower, 88 upper) bind to the US soldier's bones in the Kit Inspector, and posed there he stands hunched with his hands at his head. Played at its own length, a bot set alight dies about 5.5 s later (0.8 s, then the clip). The bundle is local to this tree, like the strafes: it reaches players with a site deploy.

## The gun let go, and burning in first person (2026-12-09)

Asked for: the burning man should drop his gun during the agony, and the first-person view should feel being burned before he dies.

- **Bots drop the gun:** as the agony starts, a copy of the gun in his hands (sharing its geometry and materials) falls from where it was, tumbling, to the ground under it, and lies there 30 s (bot-visuals.js `dropGun`, at most 16 at once). The one in his hands is hidden.
- **The human's agony** (`BURN.humanAgony`, 3 s, after the same 0.8 s alight): his gun is put away (`soldierKit.holster`, as in a seat: no trigger, no viewmodel), his controls are dead, and `burn-view.js` takes his eyes. Fire closes in from the screen's edges over a darkening view, and his head bows (to 0.6 rad) and shakes, for the frame's draw only, as mg-feel.js's turns are. He dies at its end. Put out by water, he gets his gun back. `?burnview=0` turns the view off, and he then burns to death on his feet as before.
- Checked: a unit test that the bow grows over the agony and the camera is put back after each draw; the overlay looked at in the Kit Inspector, where the fire's layer was first drawn under the dark one and read as a brown vignette, now over it.

## Burning men lived too short to play the agony (2026-12-09)

Reported: flamed bots went straight to a ragdoll. Each gel round that struck a man still cost him the Thompson round's damage, ten a second, so the stream killed him outright before his agony could start.

- **The gel costs a man nothing on the touch** (`round-impact.js`: a `flameGel` round on a soldier bills 0). It sets him alight, and the fire kills him.
- **A floor until the agony:** the fire leaves him `BURN.floor` (25) hit points until his agony has started, however hot it burns. Other weapons can still kill him sooner.
- **Longer alight first:** `agonyAfter` is 1.5 s (was 0.8), so he runs burning before he gives up. A bot set alight now dies about 6.2 s later, the human about 4.5 s later.
- **Hooks can no longer stop the page's step:** a burning hook that throws is logged once (`[burning] hook failed`) and taken as "no agony", and the dropped gun's copy is guarded. The same report had the picture freeze while the game ran on (name tags moving over a still frame). That is what a lost WebGL context looks like here (gl-context.js pauses the 3D draw and keeps the name tags). It is not yet confirmed which it was.

## The frozen death camera, found (2026-12-09)

Reported: dying with the M2 kit's pistol in hand froze the picture on the death camera, while the game ran on (name tags moving over the still frame, a redeploy not clearing it). Dying with the M2 in hand, or with another kit, did not.

- **Cause:** the M2 tanks are a kit part copied with `clone` (`soldier-dress.js`, and the Kit Inspector's `kit-worn.js`), which leaves a skinned mesh inside the copy on the source's bones. The hose was rebound to its own bones only while he held the gun (`m2-hose.js` `hoseOf`, run from `layHose`). With the pistol out, his body carried a hose skinned to bones outside it. His corpse is a copy of that body (`player-corpse.js`); the copy's hose had empty bone slots, and measuring the corpse threw every frame (three: `Cannot read properties of undefined (reading 'matrixWorld')`).
- **Fix:** `kit-skin.js` `ownSkins(node)` binds every skin in a copied part to the copy's own bones by name, in both dressers. `hoseOf` now rebinds whether or not the gun is in hand. The corpse copy also rebinds or drops any skin left with empty slots, so another part like it cannot freeze the camera again.
- **Checked** in the Kit Inspector, US M2 kit: with the pistol out the hose's bones are inside the body, and a copy of the body measures without a throw (it threw before). `OwnSkinsTests` covers `ownSkins`.

## Lighting, sound and kick (2026-12-09)

Asked for after a look at footage of a real M2 being fired: sparks, a small flame and pale smoke at the nozzle just before and just after the stream, sparks while it pours, a gas hiss before it lights, a delay between the trigger and the stream, and a kick as it fires.

- **Why the delay.** The real gun lights its stream off a burning ignition cartridge at the nozzle (five per load, about 10 s each, see "The real gun" above). The trigger opens the fuel valve past that flame. So a pull first shows the igniter, then the gel rod.
- **The delay.** `flame-ignite.js`: while the trigger is held, `gun-cycle.js` `advanceGroups` holds a gel gun's first round for `FLAME_IGNITE.delay` (0.45 s). A tap shorter than that fires nothing. The page hears each step through `guns.onIgnite(group, what)`: `ignite`, `lit`, `stop` (released, or the tank ran dry) and `fizzle` (released before it lit). Without the hook, and for every other gun, the path is unchanged. Bots fire through `guns.fireShot` directly (`bot-rounds.js`), so they skip it.
- **At the nozzle.** `flame-nozzle.js`, through blast-fx.js `flameNozzle` (sparks, a pilot flame's lick, pale smoke of shade `FLAME_JET.nozzleSmoke`):
  - while it lights: 45 sparks a second, the pilot flame and one puff of smoke;
  - while it pours: 10 sparks a second;
  - for 0.4 s after it stops: fading sparks, the pilot for the first 0.25 s, and three puffs.

  These effects are not held to the stream's per-frame budget, which the stream spends in full; without that the puff at the end never drew. Wired on the map and in the Kit Inspector.
- **Sound.** `m2-flame-sound.js` plays for the local player only, not placed in the world, like the breath sounds. It plays the gas hiss while the gun lights, then the stream catching, crossfaded into a seamless loop, then a die-away. It follows the held M2's state each frame, so anything that ends the pull (release, holster, death, an empty tank) also ends the sound. Bots' M2s are still silent.
- **The clips.** `cut_m2_sounds.py BURSTS.wav GAS.wav OUT_DIR` writes `gas-hiss`, `flame-start`, `flame-loop` and `flame-end` mp3s (mono, 48 kHz) to `viewer-4x/maps/_shared/sounds/m2/`. Its sources are two CC0 recordings from freesound.org:
  - [395039](https://freesound.org/people/AslakHostaker/sounds/395039/), two long flamethrower bursts;
  - [256511](https://freesound.org/people/HunteR4708/sounds/256511/), a gas loop.

  The loop carries 0.1 s of its own wrap on each side, so `loopStart`/`loopEnd` never meet an mp3 decoder's padding. Chromium decodes all four to their exact cut lengths. The sounds ship with a site deploy, as the other sounds under `maps/` do.
- **Kick.** The stream's first round kicks the view `FLAME_IGNITE.kick` (4) times the gun's own recoil (`hand-fire.js` `finishHandShot`). The rounds after it keep the gun's own small kick. The third-person body shows no kick.
- `tests/test_flame_ignite.py` covers four cases:
  - a held pull lights, pours and stops;
  - a tap fizzles with no round;
  - other guns, and pages without the hook, fire on the first tick;
  - an empty tank stops the stream once.
- Checked in the Kit Inspector, muted: sparks and a puff while it lights, the stream, and sparks with a pale puff after release. Not yet heard or seen in a level.


## Flame on vehicles and their crews (2026-12-09)

Reported in play: a plane hosed with the M2 burned but lost no hit points, and a tank's machine gunner could not be set alight.

- **Hulls.** A gel round borrows the Thompson round's material, which does nothing to a hull. Now a gel round that strikes a hull takes a share of its hit points, by its kind (burning.js `FLAME_HULL`, vehicle-hits.js `flameHullDamage`, kind from `classifyRoot` and blast-tiers.js `vehicleTier`):
  - jeeps, trucks and planes: 1/40 a round, so half the 80-round tank wrecks one if every round lands;
  - open gun mounts (AA, flak, defence guns): 1/80;
  - tanks, halftracks, ships, landing craft and bare machine guns: nothing.

  Measured on Midway: a Willys 1.25 a round (of 50), a Corsair or Zero 2.5, an SBD or Val 3.25, the AA guns 1.25, the Sherman, Chi-ha, Ho-Ha and the ships 0.
- **Men in seats.** Burning took only men on foot (`hpOf` returned nothing for anyone seated). Now a seated man burns where his seat draws him, the same test a bullet uses (bot-referee.js `bodyAt`): a tank's top gunner, a jeep's passengers, a gun's crew. A man inside a closed hull does not. A gel round on him or its splash beside him (map.html `flameReach`) sets him alight. He burns in his seat with no agony clip and dies there in about 3 s.
- `tests/test_flame_ignite.py` checks the hull prices by kind.

## Burning men had no flames (2026-12-09)

Reported: men the M2 lit turned black and died, but no fire was ever on them. burn-body.js looked for the bones as `Bip01 Spine2` and `Bip01 Pelvis`, the game's spelling. The baked soldiers name them `Bip01_Spine2` and `Bip01_Pelvis`, because glTF names carry no spaces. Neither fire found its bone, and only the charring ran. The lookup now tries the underscore form as well. Checked on Wake: an ignited bot carries two fire sources. `tests/test_burn_body.py` pins it.
