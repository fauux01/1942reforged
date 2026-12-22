# Feature folders

Each folder holds one piece of work: the design, what was built, how it was
checked and what is open. This page lists every folder in one line, so you can
find the right one without opening forty.

The retail game's behaviour is recorded in
[bf1942-engine-reference](bf1942-engine-reference/README.md), in the ledger and
the subsystem notes. The `bf1942-knowledge` skill,
[`.claude/skills/bf1942-knowledge/SKILL.md`](../.claude/skills/bf1942-knowledge/SKILL.md),
maps each topic to its ledger prefixes, notes and folders, and says which copy
wins when they disagree.

When you add a folder, add its line here.
`tools/bf1942-models/tests/test_features_catalogue.py` fails until you do.

In the BF1942 tables, the kind says what a folder is. *research* reads the
retail game, *build* records what the viewer or pipeline built, *fix* is one
bug found and fixed, *design* is a plan, *tracker* follows many items, and
*pipeline* is extraction or publishing tooling. The question is the one the
folder answers.

## BF1942 in the browser

### The engine corpus and the big picture

| Folder | Kind | The question it answers |
|---|---|---|
| [bf1942-engine-reference](bf1942-engine-reference/README.md) | research | What does the retail engine do? The ledger, subsystem notes, symbols and tools |
| [bf1942-knowledge-map](bf1942-knowledge-map/README.md) | design | Why the docs stay where they are, and how a session finds what the repo knows |
| [bf1942-in-the-browser](bf1942-in-the-browser/README.md) | build | How were the play site's Instant Battle screen, console and Escape menu built? |
| [bf1942-4x-textures](bf1942-4x-textures/README.md) | pipeline | How did the owner's 4x upscaled textures for every map get into viewer-4x, and what was left alone? |
| [texture-cache](texture-cache/README.md) | fix | Why did every map download ~300 MB of textures again, and how does a service worker keep them across levels? |
| [bf1942-3d-models](bf1942-3d-models/README.md) | research | The first per-topic studies: HUD, kits, seats, game modes, spawns, sounds, formats |
| [bf1942-parity-round-2026-09-19](bf1942-parity-round-2026-09-19/README.md) | tracker | What did each parity wave land, what is still open, and who owns it? |
| [desert-combat-parity](desert-combat-parity/README.md) | tracker | How much of Desert Combat works, what each fix package changed, what the real game confirmed, and what is open? |
| [bf1942-corpus-sweep-2026-09-18](bf1942-corpus-sweep-2026-09-18/README.md) | tracker | Which gaps found by the 09-18 corpus audit are still open, and why? |
| [modern-movement](modern-movement/README.md) | build | How does the local player walk on W and run on Shift with stamina, vault low cover, aim down the sights, and take a friendly bot's seat with three E presses? |
| [parity-lab](parity-lab/README.md) | build | How do I record a real bot round and compare it with the viewer? |
| [server-replay-recorder](server-replay-recorder/README.md) | build | How does the lab server record the whole round itself, and what layout does it read? |
| [sw-launch-rail](sw-launch-rail/README.md) | build | How does Secret Weapons' Natter ride its launch ramp without being thrown off it when boarded? |
| [vehicle-instance-refactor](vehicle-instance-refactor/README.md) | build | Who owns vehicle, seat and page state now, and where did map.html code move? |
| [unreal-reimagining](unreal-reimagining/README.md) | design | How will BF1942 be ported to Unreal Engine 5, and in what order? |

### Extraction, level bakes and publishing

| Folder | Kind | The question it answers |
|---|---|---|
| [fh-mod-extraction](fh-mod-extraction/README.md) | tracker | How does Forgotten Hope get into the viewer, which FH maps change the game rules (push maps, one-way flags), and what did reading them change? |
| [fh-fhsw-open-issues](fh-fhsw-open-issues/README.md) | tracker | What is still wrong on the Forgotten Hope and FHSW levels after the 2026-10-12 hand-testing round, which fixes were never looked at in the page, and which rest on reading the game rather than watching it? |
| [fhsweurope-extraction](fhsweurope-extraction/README.md) | tracker | Why do FHSWEurope's tanks lose their towers, its Hungarians speak American, its loading pictures and icon come out wrong, and its bridge and pad vehicles misbehave, and which of those are fixed, measured or still open? |
| [fhswe-mechanics-audit](fhswe-mechanics-audit/README.md) | fix | Which mechanics did the owner's FHSWEurope and FHSW play-test of 2026-10-14 turn up (a plane sunk into its hangar floor, streaked buildings, seat spawns, ammo selectors, sights, seaplanes, torpedoes, rearm points, the loading pause), how far does each reach over every tree's exported levels, and what now gates it? |
| [level-bake-layers](level-bake-layers/README.md) | pipeline | Which layer and command ship a given level-data change without a full re-bake? |
| [water-look](water-look/README.md) | build | How does the local copy draw a moving sea, with waves, ripples, glitter and shore foam? |
| [water-sim](water-sim/README.md) | build | How do boats push real waves and foam into the sea on WebGPU? |
| [plane-wingtip-vapour](plane-wingtip-vapour/README.md) | build | Why did rear gunners bail out mid-flight, and how are wingtip vapour and sea spray drawn? |
| [level-reflection-cube-and-water-depth](level-reflection-cube-and-water-depth/README.md) | fix | Why did most mod levels' water draw flat and unreflecting, and why was the depth map mirrored? |
| [level-archive-mounts](level-archive-mounts/README.md) | fix | How does a level bake find another level's meshes, a level's own textures and templates, and the spawn points buildings carry? |
| [terrain-edge-wrap](terrain-edge-wrap/README.md) | build | What does the engine draw past the heightmap's edge, and how does the viewer repeat the terrain and the sea there without a re-bake? |
| [level-lighting-laws](level-lighting-laws/README.md) | fix | Why did a level read flatter and lighter than retail, and what are the engine's combines for terrain detail, lightmapped statics and `materialDiffuse`? |
| [terrain-tile-grid](terrain-tile-grid/README.md) | fix | How big is the patch each Tx tile covers, which tiles does the engine draw, and why was Medina Ridge's ground scrambled? |
| [mesh-asset-size](mesh-asset-size/README.md) | pipeline | How are mesh assets made smaller losslessly, and how is each phase deployed? |
| [mesh-lod-chains](mesh-lod-chains/README.md) | build | Which LODs does retail draw for a static mesh, and at what distances? |
| [mesh-mod-assets](mesh-mod-assets/README.md) | pipeline | Where do mod extracts live, how are they published, and how is audio compressed? |
| [community-maps](community-maps/README.md) | build | How does a map made for the stock game get its own Community Maps entry in the Custom Game picker? |
| [level-side-audit](level-side-audit/README.md) | pipeline | Does every exported level deal its own kits, with weapons that sound, draw and fly, and fly its side's flag everywhere? |
| [mod-extraction-pipeline](mod-extraction-pipeline/README.md) | pipeline | How is any mod extracted into the viewer with the recipe as code, and how much confidence does a level's tier carry? |
| [static-validation-coverage](static-validation-coverage/README.md) | tracker | Of the defects found by play-testing extracted mod content, how many would a file-parsing check at bake time have caught, and which checks close the rest? |
| [swrtr-asset-audit](swrtr-asset-audit/README.md) | fix | What was missing or wrong in the Road to Rome and Secret Weapons trees that a replay of a SW round showed, and what keeps it from coming back? |
| [sw-rtr-behaviour](sw-rtr-behaviour/README.md) | build | What do Secret Weapons and Road to Rome do that the viewer did not (jetpack, stab, level-redeclared vehicles), and what was found faithful? |
| [expansion-pack-installers](expansion-pack-installers/README.md) | pipeline | How do the Road to Rome and Secret Weapons downloads (FreeArc installers) get into the game folder on a Mac, and into the 4x game? |
| [bots-on-every-map](bots-on-every-map/README.md) | bots | How were bots given to the levels with no single-player scripts (Aberdeen, Raid on Agheila, the Philippines landing, Coral Sea's carriers), and what did it take? |
| [bot-bridges](bot-bridges/README.md) | bots | Why can't infantry bots cross rivers on bridges, and what was fixed (a deck over a river read as a building's upper floor, so the brain walked men back down to the bank)? |
| [patch-1-6-content](patch-1-6-content/README.md) | pipeline | What did official patch 1.6.19 add (Liberation of Caen, the Canadians, Johnson LMG, Sexton, Lynx, KettenKrad, Il-2, Battle of Britain objective mode), how is its installer unpacked, and how did it get into the 4x game? |
| [pose-asset-dedup](pose-asset-dedup/README.md) | pipeline | How are soldier poses split into rigs and recipes, and what remains before cutover? |
| [mesh-site](mesh-site/README.md) | pipeline | How is mesh.bfstats.io built, deployed, published to and cached? |
| [bf1942-cockpit-graft-hosts](bf1942-cockpit-graft-hosts/README.md) | fix | Why did some vehicle cockpits render distorted, and how are graft hosts kept? |
| [con-reader-spellings](con-reader-spellings/README.md) | fix | Why did DC's `setGeometry` parts draw nothing and its AC-130 come out small, and how does the con reader take a word and a mesh scale the way the console does? |

### Rendering

| Folder | Kind | The question it answers |
|---|---|---|
| [mesh-viewer-fidelity-defects](mesh-viewer-fidelity-defects/README.md) | research | What does retail do for tree collision, sniper fire/scope and tank driving/HUD? |
| [mesh-viewer-neutral-depth](mesh-viewer-neutral-depth/README.md) | build | What maps each mock element to code, and how do crew stations work? |
| [tree-foliage-billboards](tree-foliage-billboards/README.md) | fix | Why did trees render as bare sticks, and how are far billboards drawn? |
| [graphics-presets](graphics-presets/README.md) | build | How can a tester switch the extras off without reloading: Low, Medium, High and a Classic preset (retail High, none of our additions), dynamic light and frame pacing toggles, and a Performance panel button in Options? |
| [grass-density-map](grass-density-map/README.md) | build | How does grass grow where a painted map says (red how much, green how tall, blue how dry; Bocage first), with flowers and rocks from a second map, none on steep slopes (Iwo Jima, painted from the ground's colour), a `?grasstune` tuner, and what does it cost a frame? |
| [grass-range-bench](grass-range-bench/README.md) | build | Can the tufts and cards reach further without costing frame rate, measured with the bench on Bocage and El Alamein, and what did High's ranges become? |
| [tree-range-bench](tree-range-bench/README.md) | build | How far can placed trees stay real 3D trees before their flat cards, measured on Kursk's forest, and what did the range become? |
| [sticky-explosives](sticky-explosives/README.md) | build | How does the engineer's pack stick to a vehicle and ride with it, and how is it set off from the driver's seat? |

### Soldiers: movement, animation, cameras

| Folder | Kind | The question it answers |
|---|---|---|
| [viewer-swimming](viewer-swimming/README.md) | build | When does a soldier swim, float or drown, and how is it modelled? |
| [ladder-climbing](ladder-climbing/README.md) | build | How does a soldier grab, climb and leave a ladder, retail and viewer? |
| [viewer-parachute](viewer-parachute/README.md) | build | What happens in retail when a soldier bails out and opens his parachute? |
| [viewer-soldier-stance-and-blast](viewer-soldier-stance-and-blast/README.md) | build | What does a blast cost a soldier by stance, and which aim clips play? |
| [playable-map-death-and-prone](playable-map-death-and-prone/README.md) | build | How does a vehicle death reach the spawn screen, and why does prone slide? |
| [soldier-locomotion-animation](soldier-locomotion-animation/README.md) | build | How do soldiers get real walk and run animation from the game's .baf clips? |
| [soldier-motion-blending](soldier-motion-blending/README.md) | build | How do soldiers draw a new weapon, keep their feet from sliding, and stand on slopes without sinking or floating? |
| [soldier-death-animations](soldier-death-animations/README.md) | build | Which death animation does a killed soldier play, and how do rounds meet capsules? |
| [round-see-through-faces](round-see-through-faces/README.md) | fix | Why did rounds spark in empty windows and on ship deck edges, which collision mesh does a round test in retail and in the page, and did the GLB conversion lose anything? |
| [viewer-soldier-camera](viewer-soldier-camera/README.md) | research | What does the C key do to a soldier on foot and under a parachute? |
| [viewer-foot-first-person](viewer-foot-first-person/README.md) | build | Why could a soldier on foot not switch to third person from 2026-09-26 to 2026-10-15? |
| [soldier-third-person-camera](soldier-third-person-camera/README.md) | build | How does a soldier on foot go to third person (F10, F9 back), aim and reload there? |
| [first-person-level-paint](first-person-level-paint/README.md) | fix | Why were a winter level's gloved hands drawn bare and its soldiers in summer uniforms, and what else does a level's alternative texture path repaint on the arms, the bodies and their kits? |
| [viewer-third-person-soldier](viewer-third-person-soldier/README.md) | build | How is the third-person soldier body and parachute drawn and animated? |
| [bf1942-mouse-input](bf1942-mouse-input/README.md) | build | How does retail turn mouse movement into soldier look and turret traverse rates? |

### Weapons, projectiles and damage

| Folder | Kind | The question it answers |
|---|---|---|
| [grenade-viewmodel-and-throw](grenade-viewmodel-and-throw/README.md) | fix | Why was the held grenade misplaced and the thrown one invisible? |
| [viewmodel-motion-audit](viewmodel-motion-audit/README.md) | build | Which first-person clips turn the weapon in the hands, and how is that found offline? |
| [kit-drops](kit-drops/README.md) | build | What happens to a dead soldier's kit, and who can pick it up? |
| [dc-mortar-and-kit-pads](dc-mortar-and-kit-pads/README.md) | build | How does Desert Combat's mortar deploy, and how do a map's kit pads hand out the M82 and Stinger kits? |
| [fhsw-random-kit-items](fhsw-random-kit-items/README.md) | fix | Which weapon does an FHSW `Random*` kit item hand a spawn, and why did FHSW soldiers wear vanilla uniforms? |
| [muzzle-effects-parity](muzzle-effects-parity/README.md) | build | Where do a gun's muzzle flash and casings come from, and how big are they? |
| [muzzle-fx](muzzle-fx/README.md) | build | How is the first-person muzzle flash drawn so no two shots look alike, and what tunes it? |
| [level-effects](level-effects/README.md) | build | How does a level ship its own effects, and what does a spawn effect (a ruined objective, a raft) stand up? |
| [flak-proximity-fuse](flak-proximity-fuse/README.md) | fix | Why did AA shells pass through planes, and how does the proximity fuse work? |
| [bf1942-blast-and-bounce](bf1942-blast-and-bounce/README.md) | build | How much does a blast hurt a soldier, and why do fused rounds bounce? |
| [plane-bombs-and-torpedoes](plane-bombs-and-torpedoes/README.md) | design | How do retail plane bombs and torpedoes behave, and how were they built? |
| [rocket-flight](rocket-flight/README.md) | build | How does a rocket fly: its gravity, its motor, and where does it land? |
| [dc-engine-reads](dc-engine-reads/README.md) | build | What do Desert Combat's `blastAmmoCount`, gun stabilization and `hasCollisionPhysics 0` really do? |
| [damage-parity](damage-parity/README.md) | build | Does a hand-weapon hit cost what retail charges, by body part and range? |
| [hand-weapon-barrels-sight-and-heat](hand-weapon-barrels-sight-and-heat/README.md) | build | Why did a shotgun fire a slug, what does a scope with no picture draw, how does a hand MG overheat, what opens the cone on a swing, and how does a shot shake the view? |
| [vehicle-rounds-hit-soldiers](vehicle-rounds-hit-soldiers/README.md) | fix | Why could AA and vehicle rounds not hit soldiers directly? |
| [gun-hull-recoil](gun-hull-recoil/README.md) | build | Why did firing a Sherman's cannon across the hull not move the tank, and what does `fireingForce` do? |
| [vehicle-gun-deviation](vehicle-gun-deviation/README.md) | fix | Why did every vehicle and stationary gun fire with no deviation, and what cone does a seat gun run? |
| [viewer-collision-damage](viewer-collision-damage/README.md) | research | What does retail do when vehicles collide, burn and are destroyed? |
| [viewer-demolitions-and-spawn-safety](viewer-demolitions-and-spawn-safety/README.md) | fix | How do ExpPack and detonator work, and why did soldiers spawn inside buildings? |
| [viewer-healing-packs](viewer-healing-packs/README.md) | fix | How do the medic pack and wrench heal and repair, and how fast? |
| [viewer-combat-playtest-fixes](viewer-combat-playtest-fixes/README.md) | build | Which combat playtest bugs were fixed, and why does the B17 out-accelerate fighters? |
| [wasserfall-guided-rocket](wasserfall-guided-rocket/README.md) | build | How does the Wasserfall's firer fly its rocket, set it off and come back to the launcher? |

### Vehicles and seats

| Folder | Kind | The question it answers |
|---|---|---|
| [flyable-vehicles](flyable-vehicles/README.md) | research | How do BF1942 aircraft fly, take input and sound, per the shipped data? |
| [pilot-mouse-look](pilot-mouse-look/README.md) | build | Why does a pilot's view move only while the mouse-look key is held? |
| [bf1942-ships-research-2026-09-22](bf1942-ships-research-2026-09-22/README.md) | research | How do retail ships float, sink, steer and carry deck spawns? |
| [viewer-ships](viewer-ships/README.md) | build | How do ships float, steer, sink, beach and spawn soldiers in the viewer? |
| [bot-boats-and-beaching](bot-boats-and-beaching/README.md) | fix | Why did bots sail the carriers off Midway, sit in beached landing craft all match, and leave the craft with their sterns in the air? |
| [carrier-sinking-and-crews](carrier-sinking-and-crews/README.md) | fix | How does a carrier sink bow-up without dropping its deck crew from the sky, and how do bots helm it, man its AA and repair ships with the wrench? |
| [carrier-destroyer-parity](carrier-destroyer-parity/README.md) | design | How should carrier deck planes, davits, beaching and destroyer turrets be fixed? |
| [maps-viewer-drivable-decks-and-reload-sound](maps-viewer-drivable-decks-and-reload-sound/README.md) | build | How do driven vehicles mount bridges and repair pads instead of hitting them? |
| [bf1942-seat-defects-2026-09-20](bf1942-seat-defects-2026-09-20/README.md) | fix | Why did tanks list, lose their 1P interior, crosshair and sound? |
| [vehicle-entry-team-rule](vehicle-entry-team-rule/README.md) | fix | When may a player or bot get into a vehicle someone else crews? |
| [teamonvehicle-is-a-bool](teamonvehicle-is-a-bool/README.md) | fix | Why did Midway spawn two Japanese fleets, and what does teamOnVehicle mean? |
| [vehicle-camera-toggle-sweep](vehicle-camera-toggle-sweep/README.md) | build | Which seats may cycle camera views, and what is the aircraft nose cam? |
| [artillery-spotting](artillery-spotting/README.md) | build | How does a scout's marker let an artillery gunner watch their shells land, and what of it does the viewer do? |
| [base-artillery-batteries](base-artillery-batteries/README.md) | design | Can a player spot and call artillery with binoculars here, and how would automatic base batteries that fire on binocular marks work? |
| [vehicle-radar](vehicle-radar/README.md) | build | What is the radar scope on Desert Combat's jets and anti-air hulls, and what does it show? |
| [bf1942-camera-pivot](bf1942-camera-pivot/README.md) | fix | Where does a vehicle seat's first-person eye sit, and what does setPivotPosition do? |
| [engine-axis-poses-nothing](engine-axis-poses-nothing/README.md) | fix | Why did Desert Combat's Humvee wheels orbit the hull, and does an Engine's axis ever pose it? |
| [vehicle-chase-and-tracks](vehicle-chase-and-tracks/README.md) | fix | Which node frames a seat's chase view, and how do a tank's track belts scroll? |
| [flag-cloth-and-ship-chase](flag-cloth-and-ship-chase/README.md) | fix | Why did a vehicle's flag hang upside down, and why did a PBR's front view sit under the water? |

### Collision

| Folder | Kind | The question it answers |
|---|---|---|
| [vehicle-collision-physics](vehicle-collision-physics/README.md) | research | How was vehicle collision researched and ported, and what evidence backs collision-response.md? |
| [viewer-ground-hull-collision](viewer-ground-hull-collision/README.md) | build | How do ground vehicles hit static buildings, and where does it diverge from the engine? |
| [tank-ground-law](tank-ground-law/README.md) | build | How does the server move a tank each tick, and does the page's tank match it to the millimetre? |
| [ground-drive-census](ground-drive-census/README.md) | fix | Does every land hull of every tree drive, turn the right way and stand level on flat ground, and which ones do not? |
| [aircraft-ground-law](aircraft-ground-law/README.md) | build | How does the server stand a plane on its wheels each tick, and does the page's taxi and takeoff roll match it to the millimetre? |
| [aircraft-flight-law](aircraft-flight-law/README.md) | build | Does the page's plane fly as the server's does tick by tick, and how does it take a correction a round trip late? |
| [ship-ground-law](ship-ground-law/README.md) | build | How does the server move a ship each tick, and does the page's Daihatsu match it to the millimetre? |
| [car-ground-law](car-ground-law/README.md) | build | How does the server move a wheeled car each tick, and does the page's Willys and Kubelwagen match it to the millimetre? |
| [articulated-hull-collision](articulated-hull-collision/README.md) | fix | Why did a lowered landing-craft ramp leave an invisible wall, and how was it fixed? |
| [sphere-sweep-plate-edges](sphere-sweep-plate-edges/README.md) | fix | Why did soldiers slide under thin plates, and what changed in the sphere sweep? |
| [barbed-wire-parity](barbed-wire-parity/README.md) | build | What does barbed wire do to soldiers and vehicles, and how is it modelled? |

### Bots

| Folder | Kind | The question it answers |
|---|---|---|
| [bf1942-ai-research-2026-09-21](bf1942-ai-research-2026-09-21/README.md) | research | How does retail BF1942's bot AI sense, decide, path, aim and scale difficulty? |
| [bf1942-ai-spec](bf1942-ai-spec/README.md) | design | What does each bot layer do, and where does every AI constant come from? |
| [bot-doctrines](bot-doctrines/README.md) | build | How do bots get orders, and how do I add or compare a doctrine? |
| [bot-garrison](bot-garrison/README.md) | build | Why do bots post one guard per flag, and where is it tuned? |
| [bot-fireteams](bot-fireteams/README.md) | build | How do the local copy's bots form teams, flank, take cover and escort armour? |
| [bot-imperfections](bot-imperfections/README.md) | build | How do the local copy's bots differ from each other in reaction, aim, spotting, reloads and temper, and what do they remember? |
| [human-play-atlas](human-play-atlas/README.md) | build | What do shared recordings of real rounds say about where players go, and how do the bots' lanes lean on it? |
| [lighting-passes](lighting-passes/README.md) | build | What do the play page's bloom, tone map, grade and height fog do, and how are they switched? |
| [ragdoll-deaths](ragdoll-deaths/README.md) | build | When does a dying bot fall as a ragdoll instead of playing the death clip, and what does it cost? |
| [gore](gore/README.md) | build | Where do bots bleed, which hits take off a limb or burst a head, and how are lost limbs drawn? |
| [combat-light](combat-light/README.md) | build | How do gunfire and blasts light the scene, which rounds draw tracers, and where does the ash and ember air come from? |
| [first-person-tracers](first-person-tracers/README.md) | build | Why was a rifle's tracer invisible from first person, and how does the player's own streak now run from the gun and never go end-on? |
| [gfx-lab](gfx-lab/README.md) | build | What does El Alamein look like with live sun shadows, ambient occlusion and blast shadows instead of the baked lightmaps (the map page's standard since round 25, off with `?gfx=0`, viewer-4x)? |
| [berlin-lighting-and-depth](berlin-lighting-and-depth/README.md) | build | What gives Berlin's rubble depth, and the engine's missing specular term, from the art and `.rs` data already extracted (viewer-4x)? |
| [ttf-menu-faces](ttf-menu-faces/README.md) | build | Can the menus, HUD and console draw Trebuchet MS from the TTF instead of the blocky bitmap faces, keeping the small pixel face (viewer-4x)? |
| [ballistics](ballistics/README.md) | build | How do small-arms rounds fly with drag, drop and travel time, how are their paths drawn, and how does a rocket's smoke become one trail? |
| [battle-audio](battle-audio/README.md) | build | How does the mix change indoors, in a street and in the open, what deafens and suppresses the player, why did the sound cut out, and how are the name tags turned off? |
| [bomber-flyover](bomber-flyover/README.md) | build | When do B-17 formations cross Berlin's sky, how is each plane made to move on its own, and where do their drone, the flak and the city's constant bombardment come from? |
| [smoke-plumes](smoke-plumes/README.md) | build | Which roofs burn, how tall and wide their black smoke columns are, and why they cost almost nothing to draw? |
| [blast-effects](blast-effects/README.md) | build | How are explosions graded from a grenade to a heavy bomb, how do wrecks and craters keep burning, what does it cost, and which assets would make it better (viewer-4x)? |
| [soldier-feel-fixes](soldier-feel-fixes/README.md) | build | Why the view stops at 89 deg, why the prone eye stays clear of the ground, why fine steps on floors now grip like on the terrain, how the weapon trails the view, and why the run's bob stops when he does? |
| [destructible-buildings](destructible-buildings/README.md) | build | (Parked, off unless `?destruct=1`.) How is a level's building cut into cells that keep its texture, chipped by rounds, holed by blasts and brought down when unsupported? |
| [breakable-fences](breakable-fences/README.md) | build | How does the wooden post-and-rail fence (`eu_fence_m1`, 20 levels) break into the owner's six pieces when a hull drives through it, a blast goes off by it or heavy fire hits it, and how are barrels, crates, poles and other props shoved over by hulls by their mass? |
| [breakable-sandbags](breakable-sandbags/README.md) | build | How do the five sandbag wall templates (1,146 placed) lose bags to heavy fire, blasts, AP shots and hulls using the owner's per-bag files, while what still stands keeps its collision, and how does a gun on a cleared wall get wrecked? |
| [seat-takeover-and-respawn-fixes](seat-takeover-and-respawn-fixes/README.md) | build | Can the player take a bot's seat, do respawned planes come back visible with their gear down, and which rigs and spawns were missing? |
| [bot-weapons](bot-weapons/README.md) | build | Why did bots never reload or show rockets, and how do bot triggers fire? |
| [bot-gunner-aim](bot-gunner-aim/README.md) | build | How do retail bots aim and fire mounted guns, and why do AA bots miss? |
| [bot-stance-variety](bot-stance-variety/README.md) | build | Which pose does a retail bot take, and when may it change it? |
| [bot-body-animation](bot-body-animation/README.md) | build | Why did bots snap prone, and how do their bodies show stance, fire, reload? |
| [bot-friendly-fire](bot-friendly-fire/README.md) | build | Do retail rounds hit teammates, and how is friendly damage priced? |
| [bot-stalemates](bot-stalemates/README.md) | fix | Why did bot tanks and soldiers stop fighting at Bocage's bridges? |
| [bot-desert-combat](bot-desert-combat/README.md) | fix | Why could bots not board DC's A-10 variants or stood frozen in Change, and which DC hulls have no AI? |
| [instant-battle-bot-settings](instant-battle-bot-settings/README.md) | build | How do the Instant Battle bot controls map onto botCount and botSkill? |

### Game modes, spawns, HUD and menus

| Folder | Kind | The question it answers |
|---|---|---|
| [bf1942-map-player-capture](bf1942-map-player-capture/INVESTIGATION.md) | research | How does retail control-point capture work, and why did Bocage's neutral flags not capture? |
| [mode-script-statics](mode-script-statics/README.md) | build | Which statics do mode scripts place beyond StaticObjects.con, and in which modes? |
| [viewer-score-and-bleed](viewer-score-and-bleed/README.md) | build | How are scores awarded and tickets lost and bled in a retail round? |
| [webgpu-renderer](webgpu-renderer/README.md) | build | How does the viewer run on WebGPU, behind `?renderer=webgpu`, and what is ported? |
| [authentic-spawn-map](authentic-spawn-map/README.md) | build | How are the spawn screen and minimap built from the game's own menu data? |
| [deploy-screen-spawn-points](deploy-screen-spawn-points/README.md) | build | Why were spawn rings missing, and where do ship deck spawns come from? |
| [vehicle-spawner-pads](vehicle-spawner-pads/README.md) | build | Which side's vehicle does a pad spawn, when does it come back, and when does a carried spawn die? |
| [briefing-screen](briefing-screen/README.md) | build | How is the briefing screen drawn from game assets and gated before spawning? |
| [before-spawn-camera](before-spawn-camera/README.md) | build | Where does retail put a player's camera before his first spawn, and does the page start each level there (viewer-4x)? |
| [british-bren](british-bren/README.md) | build | Local mod: the vanilla British assault kit carries Secret Weapons' Bren instead of the BAR (viewer-4x) |
| [wishlist-2026-11-13](wishlist-2026-11-13/README.md) | tracker | The owner's 33-item wishlist of 2026-11-13: what is built, what is known about the rest (viewer-4x) |
| [mobile-four-finger-controls](mobile-four-finger-controls/README.md) | research | What should each of the four fingers control on the map page's touch layout? |
| [bf1942-madness-mod](bf1942-madness-mod/README.md) | design | Why does a Bar 1918 fire artillery rounds on Desert Rose, and can a mod keep that quirk on purpose? |
| [crosshair-hit-marks](crosshair-hit-marks/README.md) | build | When do crosshair hit marks appear, and why do tank shells land off-cross? |
| [moving-crosshair-spread](moving-crosshair-spread/README.md) | build | How does the hip-fire cross (and the rounds) open on a sprint and in the air, on top of the engine's deviation, and where did the centre dot go? |
| [hit-direction-wash](hit-direction-wash/README.md) | build | How does retail draw the red damage wash and hit-direction arc? |
| [mine-warning-icon](mine-warning-icon/README.md) | build | When does the HUD's mine icon show, and whose mines light it? |
| [vehicle-crew-names](vehicle-crew-names/README.md) | build | When does the HUD list who shares your vehicle, and what does it show? |
| [nametags](nametags/README.md) | build | Who gets a name tag over his head, when, and in what colour? |
| [minimap-friendly-arrows](minimap-friendly-arrows/README.md) | build | How are teammates and vehicles marked on the minimap and spawn map? |
| [capture-progress-rings](capture-progress-rings/README.md) | build | How does the page ring a control point being taken, which retail never does, and how close is its estimate to the server? |
| [flag-hoist](flag-hoist/README.md) | build | How do the flags come down and go up their poles as a point is taken, which retail never shows, and by what rules? |
| [play-fixes-2026-11-20](play-fixes-2026-11-20/README.md) | build | What five things did the owner's play test find (slope fall damage, shadow flicker in vehicles, seat-switch re-arming, a late sniper rifle, capturing from a vehicle), and how was each fixed? |
| [play-fixes-2026-12-17](play-fixes-2026-12-17/README.md) | build | Hardcore's board, pause card, black death screen and first-person lock, a sniper eye shadow that keeps up, a pause that freezes look, ragdolls and timed effects, and the shoreline flicker from the air |
| [spitfire-reflector-sight](spitfire-reflector-sight/README.md) | build | How does the Spitfire's reflector gunsight stand at infinity, dim off its axis and glow, with the owner's own trim and reticle? |
| [hud-text-baseline-and-minimap-size](hud-text-baseline-and-minimap-size/README.md) | fix | Why was the minimap too wide and HUD text drawn too high? |
| [vehicle-hud-level-art](vehicle-hud-level-art/README.md) | fix | Why did the Flettner's HUD show the flak gun, and how does a level's own menu art and vehicle HUD reach the pack? |
| [scoreboard-row-colour-and-alignment](scoreboard-row-colour-and-alignment/README.md) | fix | What colours and vertical alignment do retail scoreboard rows use, and why? |
| [round-end-winner-screen](round-end-winner-screen/README.md) | build | What does retail do when a round ends: winner, debriefing, medals, cue, delay, reset? |
| [ctf-mode](ctf-mode/README.md) | build | How does retail Capture the Flag play, and how does the page draw, score and replicate it? |
| [viewer-demokit-icon](viewer-demokit-icon/README.md) | fix | Why did the ExpPack and Detonator show the medkit icon? |
| [viewer-map-focus-and-hint-line](viewer-map-focus-and-hint-line/README.md) | fix | Why were controls dead after closing the map, and where did the hint line go? |
| [m91-sniper](m91-sniper/README.md) | build | How did Battlefield Vietnam's M91/30 sniper, with its arms, clips, sounds and round-by-round reload, become the Soviet scout's rifle? |
| [weapon-icons](weapon-icons/README.md) | build | Which icons do the stand-in weapons (TT-33, shovel, M91s, S-mine, smoke grenade) show in the weapon bar, and how are they packed? |
| [mg42-lmg](mg42-lmg/README.md) | build | How does the owner's MG 42 with a bipod become the German assault's carried gun, and how do the hands hold it and change its drum in first and third person? |
| [slung-primary](slung-primary/README.md) | build | How does a soldier's primary stay slung on his back, beside his pack, while he holds his knife, pistol, grenade or kit item in third person? |
| [shader-recompile-stutter](shader-recompile-stutter/README.md) | fix | Why did the game stutter every few seconds on a fast Windows PC (shader programs compiled again and again, a pacer flipping 60/120), and what keeps it smooth? |
| [bot-air-war](bot-air-war/README.md) | build | Why did the Allied bots not fly on El Alamein, how do pilots find ground targets and wait for gunners, and how did Road to Rome's Bf 110 get onto the Axis airfield? |
| [combat-audio](combat-audio/README.md) | build | How do remote gunfire and explosions change with distance (EQ chains, attack, echoes, tail, occlusion, delay), how was it fitted to real distant recordings, and how is it tuned live? |
| [modern-front-end](modern-front-end/README.md) | build | How do the new singleplayer menu, loading screen, briefing and class / spawn screen sit on the game's own logic? |
| [multiplayer-options-credits-design](multiplayer-options-credits-design/README.md) | design | What will the multiplayer and LAN screens, the revised Options, the Credits page and the fan-project notice look like, and how will online rooms work? |
| [kill-credit](kill-credit/README.md) | build | Who gets the kill when a plane burns down or a wounded man falls to his death? |
| [sniper-scope-feel](sniper-scope-feel/README.md) | build | How does the sniper scope come to the eye, sway in three layers, kick, keep a fixed focus and look like old glass? |
| [tank-sight](tank-sight/README.md) | build | How does the Sherman's gunner sight work, and how do its shells and the infantry's rockets fly at their real speed? |
| [lan-multiplayer](lan-multiplayer/README.md) | build | How do two machines on this network play one match: the room server and the 4x viewer served together, and the link to send? |
| [multiplay-front-end](multiplay-front-end/README.md) | build | How is the MULTIPLAY server browser drawn from the game's own menu files? |
| [menu-background-movie](menu-background-movie/README.md) | fix | Why was there no looping movie behind the front end's tabs, and where does it come from? |
| [radio-and-chat-log](radio-and-chat-log/README.md) | build | How do retail radio commands and the top-left message log behave? |
| [viewer-profile-controls](viewer-profile-controls/README.md) | build | Where do key and joystick bindings come from, and how is a profile imported? |

### Sound

| Folder | Kind | The question it answers |
|---|---|---|
| [vehicle-sound-coverage](vehicle-sound-coverage/README.md) | fix | Why do tank machine guns honk or vehicles go silent, and what guards it? |
| [hand-weapon-sound-edges](hand-weapon-sound-edges/README.md) | build | What does a hand gun play when a burst stops and when its magazine is changed? |
| [world-vehicle-audio](world-vehicle-audio/README.md) | build | How do bot-driven hulls, others' gunfire and footsteps make positional sound? |
| [ambient-sound-parity](ambient-sound-parity/README.md) | fix | Why was Wake's surf audible everywhere, and how does retail attenuate level ambience? |
| [sound-mix-parity](sound-mix-parity/README.md) | fix | Why were weapons buried under the level's bed, and how loud does the engine play a script `volume`? |
| [flyby-bullet-cracks](flyby-bullet-cracks/README.md) | fix | Why does an FHSW gun or aircraft have no bullet sounds, and do passing rounds crack as they fly past the listener? |
| [sound-listener-parity](sound-listener-parity/README.md) | build | Where is the retail sound listener, and which vehicle sounds ride on it? |
| [sound-hardware-path](sound-hardware-path/README.md) | build | Did the retail game have an EAX or Creative hardware sound path, what do its SOUND options do, and how is the hardware path emulated? |
| [bf109-cockpit-and-vehicle-gun-audio](bf109-cockpit-and-vehicle-gun-audio/README.md) | fix | Why was the bf109 cockpit a smear and second vehicles' guns silent? |
| [canopy-depth-writes](canopy-depth-writes/README.md) | fix | Why did plane canopy frames look see-through from range, and how do blended surfaces write depth (DL-8) on the world? |
| [ads-model-edits](ads-model-edits/README.md) | feature | How did the owner's reworked StG44, BAR 1918 and MP18 sights go into every model, rig and pose while keeping the game's 4x textures and ADS tuning? |
| [plane-wrecks-and-streaks](plane-wrecks-and-streaks/README.md) | feature | Why did a burning plane's flames run ahead of it, how does a crashed plane's wreck slide and spin, and how are the broken-up white air streaks behind aircraft rounds drawn? |
| [water-bodies-and-load-bar](water-bodies-and-load-bar/README.md) | feature | Why did dead bodies lie on top of the sea, how do they sink to the bed now, and why did the loading screen's number not match its bar? |
| [minimap-flag-bars](minimap-flag-bars/README.md) | feature | Why did the bars under the minimap count more flags than the map showed (El Alamein's 7 over 5), and what do they count now? |
| [reforged-logo](reforged-logo/README.md) | feature | Where does the owner's 1942 Reforged mark replace the Battlefield 1942 wordmark, and how does the game still say it is a remake of Battlefield 1942? |
| [deploy-list](deploy-list/README.md) | feature | Which files of the 4x edition (with LAN and the room server) go online, which are byte-identical copies, and why the rest stays home? |
| [split-large-assets](split-large-assets/README.md) | pipeline | How does a file over Cloudflare's 25 MiB limit reach 1942reforged.com: repeated glb buffer views kept once, then parts the Worker joins? |
| [reforged-desktop-app](reforged-desktop-app/README.md) | pipeline | How does a player who does not want the browser get the game: a portable Windows EXE that opens 1942reforged.com in its own window, built by GitHub Actions and linked from the welcome page? |
| [stuck-keys-on-focus-loss](stuck-keys-on-focus-loss/README.md) | feature | Why did a Spitfire keep pushing its nose down after a screen recorder took the focus, and how are held keys let go now? |
| [playtest-diagnostics](playtest-diagnostics/README.md) | feature | How does a far-away playtester report their GPU, frame times, mouse capture and aim clicks, and when does the game warn that the browser draws without the graphics card? |
| [bot-ai-worker](bot-ai-worker/README.md) | in progress | How does the bots' AI leave the main thread: the brain in a Web Worker against a mirror of the world, the body (rounds, damage, seats, respawn) on the page? |
| [bot-performance-plan](bot-performance-plan/README.md) | plan | How do 64 bots reach a steady 60 fps: what is measured so far, why no WebAssembly rewrite, and the phases (measure, quick wins, the simulation in a worker)? |

### Netcode, recording and replay

| Folder | Kind | The question it answers |
|---|---|---|
| [netcode-play-multiplayer](netcode-play-multiplayer/README.md) | design | How is browser multiplayer built on the engine's authoritative-server model? |
| [server-authoritative-multiplayer](server-authoritative-multiplayer/README.md) | design | Can joining a server make the server's stream the absolute source of truth, in a browser multiplayer mode separate from single player? The evening of live play that showed the page substituting its own world, what was measured against the server, and the seam that would end it |
| [sidecar-android-app](sidecar-android-app/README.md) | In progress | The bfstats.io companion app for Android (io.bfstats.app): the live list, who is on a server, and joining it to play in an in-app WebView through a Kotlin port of the UDP sidecar |
| [sidecar-ios-app](sidecar-ios-app/README.md) | In progress | The bfstats.io companion app for iPhone (io.bfstats.app), built, tested and shipped only by GitHub Actions on macOS runners: SwiftUI over the Kotlin sidecar core, the game in a WKWebView whose loopback socket WebKit blocks, so the app bridges the page's frames itself |
| [sidecar-desktop-app](sidecar-desktop-app/README.md) | In progress | Ship the UDP sidecar as an Electron tray app that joins bfstats.io servers through a `bfstats-sidecar://` link, with no game install assumed |
| [udp-sidecar](udp-sidecar/README.md) | POC | Can the browser game join a real BF1942 server through a local UDP sidecar? Wire protocol read from the server binary ([wire.md](udp-sidecar/wire.md)); a Node client joins the lab as a real player and bridges a bf42plus-v5 recording into the existing replayer plus a review log of the undecoded ghost (movement) stream |
| [round-replay-capture](round-replay-capture/README.md) | research | What does the server send a client, and what does a recording hold? |
| [round-replay-merge](round-replay-merge/README.md) | build | How are per-side recordings of one round merged, and when is merging refused? |
| [round-replay-fidelity](round-replay-fidelity/README.md) | build | Why does a replayed object look or sound wrong, and what drives it? |
| [round-replay-hud](round-replay-hud/README.md) | build | How faithfully does the replay place the crosshair and HUD in first person? |
| [round-replay-minimap](round-replay-minimap/README.md) | build | How does the replay minimap show both teams, and by which rules? |
| [round-replay-highlights](round-replay-highlights/README.md) | build | How does the replay find battles, streaks and top plays worth watching? |
| [round-replay-fronts](round-replay-fronts/README.md) | build | How does a viewer find the fighting, roam between fronts and swap to the men in a fight? |
| [round-replay-ux](round-replay-ux/README.md) | build | How does a viewer watch a replay: cameras, timeline, keys, layout, phones? |
| [round-replay-resilience](round-replay-resilience/README.md) | fix | Why could the replay freeze in first person, and how does it recover now? |
| [replay-state-audit](replay-state-audit/README.md) | build | How many of the states a recording holds for each soldier does the replay draw? |
| [intel-gpu-msaa-hang](intel-gpu-msaa-hang/README.md) | fix | Why did replays hang Intel GPUs under Linux and crash Firefox, and why is MSAA off there? |
| [video-options](video-options/README.md) | build | What does each of the game's OPTIONS > VIDEO settings change in the client, and which does the viewer honour (view distance, quality, lightmaps, anti-aliasing, render scale)? |
| [replay-creator-view](replay-creator-view/README.md) | build | How does the replay's creator view work, who can open it, which round does the bullet cam ride, and how is a clip cut? |
| [replay-feature-sweep-2026-11-01](replay-feature-sweep-2026-11-01/README.md) | research | What does retail BF1942 have that the replay or its recorders do not, ranked for implementation, with each entry's brief and the files it shares? |
| [replay-accuracy](replay-accuracy/README.md) | build | How accurate was each player in a recorded round, from the server's tally or rebuilt from the recording? |
| [replay-feed](replay-feed/README.md) | build | How are shared recordings uploaded, listed, grouped into rounds and deployed? |
| [replay-on-stats-pages](replay-on-stats-pages/README.md) | build | Where do shared replays show on bfstats.io's server and player pages, and how are they matched to them? |
| [recording-stats-round](recording-stats-round/README.md) | build | How is a shared recording tied to the bfstats.io round it was recorded in, and where do round reports and session lists show it? |
| [recording-source](recording-source/README.md) | build | How does the replay feed tell server recordings (the whole battlefield) from player recordings (one client), mark them and filter to either? |
| [gameplay-recordings](gameplay-recordings/README.md) | pipeline | How do I publish a recording and share a link that opens the replay? |

### Game data on the stats site

| Folder | Kind | The question it answers |
|---|---|---|
| [map-dossier](map-dossier/README.md) | pipeline | How does the stats site turn a server's map name into a briefing? |
| [service-record](service-record/README.md) | build | How are a player's sessions attributed to armies and drawn as a service record? |
| [bf1942-map-thumbnails](bf1942-map-thumbnails/README.md) | pipeline | Where do map thumbnails come from, and how is one addressed and served? |
| [map-loading-art](map-loading-art/README.md) | pipeline | How does a map's loading screen end up dimmed behind a stats page header, for every mod? |
| [wrapped-music](wrapped-music/README.md) | pipeline | Where does the Wrapped background music come from, and how do I add tracks? |

### Performance

| Folder | Kind | The question it answers |
|---|---|---|
| [mesh-viewer-performance](mesh-viewer-performance/README.md) | build | Why does the map page stutter while firing, and which hot-path rules prevent it? |
| [bot-fight-performance](bot-fight-performance/README.md) | build | Where does frame time go in a 16-bot fight, and what is left? |
| [benchmark-63-bots](benchmark-63-bots/README.md) | build | How fast is a 63-bot match, measured the same way on every machine, and what did the first pass cut? |
| [perf-2026-12-22](perf-2026-12-22/README.md) | fix | Why did a 63-bot match on WebGPU fall under 60 fps at the highest settings, with hitches and 10 GB of textures, and what was cut? |
| [performance-60fps](performance-60fps/README.md) | fix | Why did 64-bot matches sit at 30 fps, what costs the frame, and what was cut? |
| [sixty-fps-rearchitecture](sixty-fps-rearchitecture/README.md) | plan | What structural changes (threads, GPU crowds, render bundles) can take 63-bot matches to a stable 60 fps? |
| [crowd-soldiers](crowd-soldiers/README.md) | build | How are far soldiers drawn and posed as a GPU crowd on WebGPU, how do they stay hittable, and what did it save? |
| [drawing-thread](drawing-thread/README.md) | build | How does the WebGPU game draw on a second thread behind `?drawthread=1`, what does it save in a late 63-bot fight, and when does it fall back? |
| [webgpu-feasibility](webgpu-feasibility/README.md) | research | Would moving the map page to three.js's WebGPURenderer make it faster, what would the port and the r169 -> current upgrade cost, and should we do it? |
| [twelve-bot-performance-sweep](twelve-bot-performance-sweep/README.md) | build | Why did twelve bots on Bocage cut sound, show black squares and stutter? |
| [webgl-context-restore](webgl-context-restore/README.md) | fix | How does the map page keep playing when the GPU takes its WebGL context, without a reload? |
| [replay-performance](replay-performance/README.md) | build | Why did long replays stutter, and what rules keep replay code fast? |
| [asset-batch-downloads](asset-batch-downloads/README.md) | build | Why does opening a level take twenty seconds of downloads, and what asks for its assets at once? |
| [app-sign-in](app-sign-in/README.md) | In progress | The sidecar tray app signs in to bfstats.io through the browser (PKCE, loopback redirect, an Allow page), so it can list and switch game profiles itself |
| [game-profiles](game-profiles/README.md) | In progress | BF1942 profiles (player name, control maps) imported once on the site's profile page and kept on the bfstats.io account, so the viewer and the sidecar use them on any machine |
| [play-site-load-speed](play-site-load-speed/README.md) | build | Why did play.bfstats.io take seconds to show its menu and flash the mesh site, and how is its code cached? |
| [loading-tips-audit](loading-tips-audit/README.md) | build | Which of retail's tips and our loading notes does the game build, and the missing ones built: pack budgets, the crouched wrench, the mine cap, the submarine's dive and depth meter, ships keeping their side, the M4A1 mortar's charge, the help pop-ups, bot respawn waves; and why the parachute opened as a cone |

## The stats site

### Tournaments

- [public-tournaments-v2](public-tournaments-v2/README.md): Public Tournaments — V2 Redesign
- [tournament-ui-spec](tournament-ui-spec/TOURNAMENT_UI_SPEC.md): Tournament API Specification
- [tournament-ui-backend-features](tournament-ui-backend-features/README.md): Tournament UI Backend Features - Navigation Redesign
- [tournament-leaderboard-implementation](tournament-leaderboard-implementation/TOURNAMENT_LEADERBOARD_IMPLEMENTATION.md): Tournament Leaderboard Implementation Plan
- [tournament-rounds-update](tournament-rounds-update/TOURNAMENT_ROUNDS_UPDATE.md): Tournament Rounds Update - Summary
- [tournament-comments](tournament-comments/README.md): Tournament Comments
- [tournament-rules-xss-prevention](tournament-rules-xss-prevention/TOURNAMENT_RULES_XSS_PREVENTION.md): Tournament Rules XSS Prevention Strategy
- [team-sign-ups](team-sign-ups/TEAM_SIGN_UPS.md): Tournament Team Registration Feature Plan
- [admin-tournament-changes](admin-tournament-changes/ADMIN_TOURNAMENT_CHANGES.md): Admin Tournament Controller Changes
- [api-schema-changes](api-schema-changes/API_SCHEMA_CHANGES.md): Tournament Match Results API Schema Changes
- [api-change-quick-reference](api-change-quick-reference/API_CHANGE_QUICK_REFERENCE.md): API Schema Changes - Quick Reference
- [logging-strategy](logging-strategy/LOGGING_STRATEGY.md): Tournament Leaderboard - Logging Strategy

### Players, servers and rounds

- [player-details-redesign](player-details-redesign/plan.md): Player Details Page Redesign
- [api-testing](api-testing/api-test-example.md): Enhanced Player Details API
- [player-trend-inspector](player-trend-inspector/README.md): Player trend inspector
- [player-relationships](player-relationships/README.md): Player Relationships - Graph Database Integration
- [player-alias-detection](player-alias-detection/DI_CONTAINER_FIX.md): Dependency Injection Container Fix
- [similar-players](similar-players/SIMILAR_PLAYERS_ALGORITHM.md): Similar Players Algorithm (ClickHouse-era)
- [server-population-trend](server-population-trend/README.md): Server population trend
- [servers-search-and-merge-basket](servers-search-and-merge-basket/README.md): Servers search + manual merge basket
- [leaderboard-server-filters](leaderboard-server-filters/README.md): Leaderboard server filters
- [game-trends-api](game-trends-api/GAME_TRENDS_API.md): Game Trends API
- [omnisearch-fts5](omnisearch-fts5/README.md): Omnisearch — FTS5 trigram index
- [round-report-resilience](round-report-resilience/README.md): Round report resilience
- [achievements](achievements/achievements.md): Battlefield 1942 Achievements & Badge Design Prompts
- [test-achievement-response](test-achievement-response/test-achievement-response.md): Testing the Enhanced Achievement Response
- [arcade-trivia-games](arcade-trivia-games/README.md): BFStats Arcade: Operation Intel (Trivia & Guessing Minigames)
- [landing-page-redesign](landing-page-redesign/README.md): Landing Page Redesign — Command Center (V3)
- [landing-live-data-freshness](landing-live-data-freshness/README.md): Landing page: show the last snapshot, chase the next one, say nothing

### Site-wide UI and accounts

- [v4-migration](v4-migration/README.md): V4 Theme Migration — Modern-Minimal Replaces Legacy
- [admin-v4-migration](admin-v4-migration/README.md): Admin V4 Migration — `/admin/data` to Neutral Depth
- [account-deletion-and-legal](account-deletion-and-legal/README.md): Account deletion, data export, and legal pages
- [seo-featured-servers](seo-featured-servers/README.md): Name-first, prerendered `/bf1942-servers` pages so SiMPLE, MoonGamers, CHASABA, ECHO and FHSW searches land here
- [battleview-install-page](battleview-install-page/README.md): `/battleview`, installing the client and server recorders, linked from the header
- [blog](blog/README.md): `/blog`, markdown posts drawn like `/battleview`; the `/blog-post` skill formats a draft into one
- [oauth-implementation](oauth-implementation/OAUTH_IMPLEMENTATION_GUIDE.md): OAuth 2.0 Clean Implementation Guide
- [username-password-auth](username-password-auth/README.md): First-party username + password sign-in next to Discord
- [discord-oauth-backend-setup](discord-oauth-backend-setup/DISCORD_OAUTH_BACKEND_SETUP.md): Discord OAuth Backend Setup Guide
- [discord-oauth-quick-start](discord-oauth-quick-start/DISCORD_OAUTH_QUICK_START.md): Discord OAuth - Quick Start
- [logout-csrf-cors-mismatch](logout-csrf-cors-mismatch/README.md): Logout CSRF vs leftover munyard.dev CORS origin
- [discord-alerts](discord-alerts/discord-alerts-setup.md): Discord Alerts Setup

### Graph analytics (Neo4j)

- [neo4j-analytics](neo4j-analytics/implementation-plan.md): Neo4j Analytics Implementation Plan
- [community-detection-neo4j-lock](community-detection-neo4j-lock/README.md): Community detection vs Neo4j relationship sync

### Performance

- [perf-audit-2026-08](perf-audit-2026-08/FINDINGS.md): Live-site performance audit — landing / player details / server details
- [perf-cold-cache-2026-08-16](perf-cold-cache-2026-08-16/CLOUDFLARE.md): Cloudflare changes — bfstats.io
- [perf-latency-au](perf-latency-au/README.md): Perceived-speed work for distant clients (AU → Finland)
- [arcade-trivia-performance](arcade-trivia-performance/README.md): Arcade trivia performance
- [wrapped-crunch-performance](wrapped-crunch-performance/README.md): Player Wrapped crunch performance
- [slow-api-achievements-instr](slow-api-achievements-instr/README.md): Slow `GET /stats/gamification/achievements` — PlayerName / AchievementId `instr()` scan
- [slow-api-merge-candidates-network-graph](slow-api-merge-candidates-network-graph/README.md): Slow API: merge-candidates + player network-graph
- [slow-api-round-report-observations](slow-api-round-report-observations/README.md): Slow `GET /stats/rounds/{id}/report` — unbounded leftover observations
- [slow-api-rounds-duplicate-name](slow-api-rounds-duplicate-name/README.md): Slow `GET /stats/rounds` — duplicate exact `serverName`
- [slow-api-rounds-mapname](slow-api-rounds-mapname/README.md): Slow `GET /stats/rounds` — MapName `instr()` scan
- [slow-api-rounds-servername](slow-api-rounds-servername/README.md): Slow `GET /stats/rounds` — ServerName `instr()` scan
- [slow-api-server-banner-rounds](slow-api-server-banner-rounds/README.md): Slow API: server banner `Rounds` lookup
- [slow-api-server-proximity](slow-api-server-proximity/README.md): Slow `GET /stats/relationships/servers/{guid}/proximity`
- [slow-api-server-proximity-lookback](slow-api-server-proximity-lookback/README.md): Slow `GET /stats/relationships/servers/{guid}/proximity` — unbounded history

### Production incidents and monitoring

- [seq-dashboards](seq-dashboards/README.md): Seq dashboards — traffic + process health
- [seq-exception-api-recreate-connection-refused](seq-exception-api-recreate-connection-refused/README.md): Seq Exceptions: notifications connection refused during API Recreate
- [seq-exception-bflist-404-banner](seq-exception-bflist-404-banner/README.md): Seq Exceptions page from banner BFList 404s
- [seq-exception-collection-shutdown](seq-exception-collection-shutdown/README.md): Seq Exceptions: stats collection MemoryCache dispose on Recreate
- [seq-exception-ranking-shutdown](seq-exception-ranking-shutdown/README.md): Seq `bfstats/Exceptions` — ranking shutdown cancellation
- [seq-exception-signal-noise](seq-exception-signal-noise/README.md): Seq `bfstats/Exceptions` signal noise
- [seq-exception-signalr-idle-timeout](seq-exception-signalr-idle-timeout/README.md): Seq exception: SignalR idle timeout
- [seq-exception-whitespace-buddy-name](seq-exception-whitespace-buddy-name/README.md): Seq Exceptions: whitespace-only buddy player name
- [seq-liveservers-bflist-timeout](seq-liveservers-bflist-timeout/README.md): Seq: liveservers waits 30s on BFList before using last-known-good
- [seq-liveservers-single-server](seq-liveservers-single-server/README.md): Seq: single-server liveservers waits on BFList then 500s
- [observability-monitoring](observability-monitoring/README-observability.md): Observability Stack Setup
- [production-snippets](production-snippets/PRODUCTION_SNIPPETS.md): Production Snippets

### Engineering and testing

- [worktree-pre-pr-verification](worktree-pre-pr-verification/README.md): Verifying a worktree before it becomes a PR
- [isolated-e2e-worktrees](isolated-e2e-worktrees/README.md): Isolated E2E runs across git worktrees
- [verify-test-selection](verify-test-selection/README.md): verify.sh runs only the suites and test files a change can reach
- [e2e-real-data-fixtures](e2e-real-data-fixtures/README.md): Real-data E2E fixtures, isolated per worktree
- [dotnet-analyzers](dotnet-analyzers/README.md): .NET analyzers and warnings-as-errors
- [code-quality-refactoring](code-quality-refactoring/FINAL_STATUS.md): Code Quality Refactoring - Final Status
- [cursor-pr-auto-review](cursor-pr-auto-review/README.md): Automatic Claude review of Cursor SRE pull requests

### Single files

- [competitive-rankings.md](competitive-rankings.md): Competitive Rankings Feature for Data Explorer
- [grafana-background-job-correlation.md](grafana-background-job-correlation.md): Background Job Correlation Dashboard
- [neo4j-backfill-testing.md](neo4j-backfill-testing.md): Neo4j Back-fill Testing Guide
- [neo4j-daily-sync.md](neo4j-daily-sync.md): Neo4j Daily Relationship Sync
- [neo4j-empty-names-fix.md](neo4j-empty-names-fix.md): Neo4j Empty Player Names Issue
- [neo4j-paging-fix.md](neo4j-paging-fix.md): Neo4j Sync Paging Fix
- [neo4j-testing-summary.md](neo4j-testing-summary.md): Neo4j Back-fill Testing Summary
- [neo4j-whitespace-fix.md](neo4j-whitespace-fix.md): Neo4j Player Name Whitespace Issue
- [player-map-details.md](player-map-details.md): Player Map Details Feature
- [player-server-map-detail-integration.md](player-server-map-detail-integration.md): Player Server Map Detail Integration
- [play-fixes-2026-11-22](play-fixes-2026-11-22/README.md) — the turret left where the crew left it, the turret dial's circle gone, the C-47 (worker crash, paratroopers, bail-out deaths), no occlusion over the sea, boat wakes, cheaper seated bodies and no gore from in-vehicle deaths, the heal, repair and reload icons while it happens, and open sea past the edge of the island levels, gunsights for the Yak-9, P-51, F4U and Zero, and health and sprint icons, and stamina that refills in a vehicle, the medic's bag in view while healing, the depot's sound for every give, smoke in the sniper scope and a sharper scope, no lingering cloud from dying planes, shell trails like the bazooka's, and a kill paying 2, the packs' sound only on someone, and the patient's or hull's bar under the crosshair
- [play-fixes-2026-11-29](play-fixes-2026-11-29/README.md) — machine-gun lag from mid-fight shader compiles, the smoke puff behind flying planes, a motion blur option, one crosshair colour for vehicles too, H in three steps, the carried MG 42's tracers and orange-red tracers, tracers skipping off water, the tanks' sprockets and rollers turning, sand off sandbags no longer glowing, and tank belts riding their road wheels
- [match-bonus](match-bonus/README.md) — bonus points for the match (assists, spot assists, long shots, streaks, the ace, the tank buster, medic and engineer, distance and more), on the player's own score, with a line at the top middle saying what each was for
- [vehicle-horn](vehicle-horn/README.md) — the jeeps' horn on the trigger: retail's two (Battle of Britain's Willys, BlackMedal) and the page's for the Kubelwagen and Schwimmwagen
- [ppsh41](ppsh41/README.md) — the owner's PPSh-41 for the Soviets' MP18: the Thompson's first-person arms, the drum on its magazine track, the left hand on the jacket, 900 a minute and a 71-round drum
- [test-yard](test-yard/README.md) — the owner's Blender test yard (FPS course, 2 km range, tank ground, airfield) baked as a hidden level, `map.html?map=TestYard`, with its collision, both sides' spawns, bots and four vehicles
- [play-fixes-2026-11-30](play-fixes-2026-11-30/README.md) — the sandbag hit's white glow (dust laid over the frame, not added), the centre kill message in the new UI, the test yard tank's wheels in its tracks
- [gavutu-tanambogo](gavutu-tanambogo/README.md) — the first hand-made level: Gavutu, Tanambogo and Ghaome at 1:1 from the Copernicus DEM, reefs read off a satellite crop, the 17 April 1942 recon photo warped on as the ground, two bases, `map.html?map=Gavutu`
- [gas-mask-canister](gas-mask-canister/README.md) — the owner's gas mask canisters (grey and desert) worn by every German class behind the right hip, on the hip pack's bone, no strap
- [german-field-gear](german-field-gear/README.md) — the modular kit gear: a table of mounts, items and loadouts by nation and class (German first: belt kit, P38 in its holster, knife, grenades, MG 42 drums and barrel, rocket frame, medic pack), pieces that come and go in play, shown in the Kit Inspector
- [plane-smoke-contrails](plane-smoke-contrails/README.md) — a damaged aircraft's black engine smoke as one trail an engine, each point hanging 10 s, in place of retail's puffs; long white-grey contrails from each engine over 100 m above the sea, faded in by height
- [clouds-and-high-haze](clouds-and-high-haze/README.md) — a layer high over the map in the fog pass: a smooth high haze and ray-marched volumetric clouds (coverage, size, shaded bellies, drift), set per level in the sun tuner; the first step toward volumetric clouds
- [spectator-mode](spectator-mode/README.md) — single player: follow any bot in third or first person (on foot, flying, driving, gunning), cycle bots, pick one from the hold-TAB board; the deploy screen's Spectate
- [water-reflections](water-reflections/README.md) — real reflections in the sea: the scene drawn from a camera mirrored in the water (oblique near plane, half size) once a frame, read by the moving sea's shader in place of the sky cube, bent by the waves
- [underwater-view](underwater-view/README.md) — the eye under the sea: a short-sighted murk by distance in the theatre's water colour, the surface from below with Snell's window, moving light near the surface, a colour filter on the weapon
- [terrain-detail-variation](terrain-detail-variation/README.md) — the ground's detail grain without its grid: a world noise picks one of eight offsets into the detail map per area and blends between them (two extra reads), `?detailtile=0` for the old grid
- [m1-carbine](m1-carbine/README.md) — the owner's M1 Carbine as the US and Marine engineers' second kit (a switch beside the No. 4 or the M1 Garand): the StG 44's arms, hold and box reload, semi-automatic, 15-round boxes, the Garand's report without its ping
- [paratrooper-spawn](paratrooper-spawn/README.md) — Market Garden's Allied air spawn (group 10, `setSpawnAsParaTroper`): the soldier starts in the air under an open canopy instead of on the grass below, and the canopy flies the soldier's box drag, so it glides 0.89 : 1 like retail instead of 2.04 : 1
- [late-world-fences](late-world-fences/README.md) — the level's blended fences, barbed wire and nets that write no depth are drawn after the screen-space ground fog and take it in their own shaders, so the mist band no longer shows through a railing (Market Garden's balcony by the Arnhem bridge)
- [market-garden-airlift](market-garden-airlift/README.md) — a stream of damageable C-47s flies south to north over Market Garden; the air spawn puts you in a cabin, the stick goes out one man a second over Allied-held ground with static-line chutes, Allied bots board too and sit on the benches, the human sits holstered, and flak and rounds can bring the planes down
- [m3-grease-gun](m3-grease-gun/README.md) — the owner's M3 Grease Gun made a game asset: textured (baked parkerized steel), low poly (2.2k triangles, full-detail symmetric sights), in the StG 44's frame and node names with the magazine, trigger, stock, dust cover and bolt as their own nodes, stock and dust-cover clips; the US medics' switch (Thompson or M3) on eight late-war maps, and the M1 Garand as the US engineer's standard rifle
- [m2-flamethrower](m2-flamethrower/README.md) — the M2-2 flamethrower as the US assault's second kit: the owner's reduced model (gun, tanks, rigged hose laid round the hip each frame), carried at the hip, lobbing slow burning gel that lights ground fires, in bursts held by the heat
- [panzerfaust](panzerfaust/README.md) — the Panzerfaust 60 in the German assault kit, slot 5 beside his grenades, carried on his back (the empty tube after the shot): the owner's model on the bazooka's rigs, one throwaway shot at 45 m/s, a leaf sight stepped for 30 / 60 / 80 m
- [launcher-backblast](launcher-backblast/README.md) — the blast out of the back of the bazooka, Panzerschreck and Panzerfaust: a jet of smoke and the dust it lifts (heavier fired prone), damage by distance and angle behind the tube (deadly within 2-3 m), a wall close behind throwing it back at the firer, and grit, shake and ringing for a man caught in it
- [supply-bags](supply-bags/README.md) — thrown medic and ammo bags (Battlefield 2 style): the medic's and the engineer's right button, a finite pool shared by everyone it serves, 45 s on the ground, two carried, restocked at the map's depots, points for the thrower, bots that throw them
- [sw-shotgun](sw-shotgun/README.md) — Secret Weapons' shotgun in slot 7 of the British, US Army and US Marine engineers: xpack2's model, sounds, numbers and AI row, real first-person arms and poses for the three soldiers, its pellet's damage rows in vanilla's tables (`graft_shotgun.py`)
- [viewmodel-fov](viewmodel-fov/README.md) — the first-person arms widen with the FIELD OF VIEW setting up to 32 degrees vertical, the measured point where sleeves' cut ends start to show, and go back to the rig's own FOV when aiming so the sights sit the same at every setting
- [ocean-fft](ocean-fft/README.md) — the simulated sea on WebGPU (`?ocean=fft`): web-ocean's FFT wave spectrum cut to three scales, its sun glitter that holds from the cockpit to 300 m up, whitecaps where crests fold; ~0.5 ms a frame
- [terrain-craters](terrain-craters/README.md) — blasts dig capped craters into the 2 m lattice (collision included) away from buildings and props, with dirt (sand or earth by level, tinted from the ground) and the owner's scorch multiplied on top, grass cleared and stones thrown; `?craters=0`
- [terrain-mesh-detail](terrain-mesh-detail/README.md) — the ground smoothed and given fractal detail by ground type (fields, beach, dunes, rock, forest floor, rubble) only where the grass and scatter masks are painted, faded to zero at every edge; collider and drawn mesh one 2 m lattice; 2/4/8 m LOD per patch; `?terraindetail=0`
