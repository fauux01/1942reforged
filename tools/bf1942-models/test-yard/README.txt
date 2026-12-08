FPS TESTYARD
============
A static, meter-scale FPS, shooting, tank and aircraft test scene for Blender
and Three.js. No vehicles, weapons, player controllers or water are modeled.

OPEN / IMPORT
  fps_testyard.blend          Editable source, organized by test zone.
  fps_testyard.glb            Runtime render asset; UV texture embedded.
  fps_testyard_collision.glb  Static triangle collision; never render this asset.
  blender_color_grid.png     Blender's built-in generated Color Grid, 1024 x 1024.
  testyard_overview.png       Perspective overview.
  testyard_plan.png           Top-down layout.
  measurements.json          Machine-readable test dimensions.
  shooting_targets.json      26 target IDs, distances, sizes and firing positions.
  combined_grounds_plan.png  Complete 1.3 x 2.5km site plan.
  shooting_range_preview.png Shooting stations and nearby targets.
  tank_ground_preview.png    Open maneuvering pad and optional obstacle tests.
  airfield_preview.png       Runway, taxiways, apron and open field.
  threejs-load-example.js     Minimal loading helper for an existing Three.js game.
  build_fps_testyard.py       Rebuild script; writes beside itself.

The Blender file packs the texture. It requires no linked images or add-ons.
Open it normally, then use Material Preview to see the standard UV checker.
The saved view shows the whole site. Named cameras in collection 99 provide
the original FPS overview, full plan, range, tank ground and airfield views.
Editable source objects are separate; runtime environment meshes are merged by
zone to reduce draw calls. Each shooting target remains individually addressable.
Cameras and lighting stay in Blender, not in the GLBs.
Add lighting in your game, for example hemisphere + directional lights.

DIMENSIONS / COORDINATES
  Complete site: 1300 x 2500 meters; flat ground top is 0.
  Original FPS course: 64 x 56 meters, with a new 12m south access opening.
  Blender ground bounds: X -300..1000m, Y -200..2300m.
  Blender: +Z up; forward from spawn is +Y.
  glTF / Three.js: +Y up; forward from spawn is -Z. Import at scale 1.
  PLAYER_SPAWN: feet at (0, 0.05, 24) in Three.js coordinates.
  PLAYER_EYE_REFERENCE: (0, 1.70, 24); a reference, not a controller.
  Ground lines: 2m spacing. One complete UV texture repeats every 4m.
  UVs use dominant-face projection; curved/rough surfaces intentionally expose
  projection distortion. This is a blockout UV diagnostic, not an art unwrap.

TEST ZONES
  01 CURBS + STAIRS
     Independent 0.05 / 0.10 / 0.15 / 0.20 / 0.30 / 0.40m curb bars.
     Stair rises 0.10 / 0.20 / 0.30m, all with 0.40m treads and 1.20m tops.
     Use for step offset, grounded state, head bob and stair descent.
  02 SLOPE LIMITS
     10 / 20 / 30 / 45 / 55 degree ramps, each 3.20m horizontal run.
     Check uphill/downhill motion, slope limits and edge transitions.
  03 UNEVEN GROUND
     Continuous triangulated 14 x 14m terrain patch with flush boundaries.
     Check ground snapping, seams, small ridges and downhill jitter.
  04 COVER + CORNERS
     0.60 / 1.00 / 1.50 / 2.00m cover, L corner, offset passage,
     0.10m and 0.50m thick walls, and a 1.50m diameter round pillar.
  05 CRAWL + CLEARANCE
     Tunnel underside heights: 0.65 / 0.95 / 1.25 / 1.65m.
     Separate doorframe clear widths: 0.65 / 0.80 / 1.00 / 1.20m.
     Check capsule resizing, blocked stand-up, corner snagging and squeezing.
  06 TWO STORIES + ROOF
     Ground, first-floor top 3.20m, accessible roof top 6.40m.
     Two external flights, each 16 x 0.20m rises with 0.30m treads.
     Open doorways, window openings, interior partitions, pillars and roof cover.
     Roof parapets are 0.90m tall. External stairs intentionally have open edges
     for fall and lateral departure tests; they are not safety-code architecture.
  07 JUMP GAPS
     0.50 / 1.00 / 1.50 / 2.00m edge-to-edge horizontal gaps.
     Launch/landing tops 0.80m, access ramps and ground beneath for recovery.
  08 BALANCE + FALLS
     Beams 0.20 / 0.40 / 0.60m wide, 8m long, tops at 1.20m.
     Shared start/end decks; ramp access; walk-off and precision landing tests.
  09 EMPTY POOL
     Genuine recess: no ground slab spans the opening.
     Interior 11.40 x 11.40m; floor top -2.00m; exit stairs and 0.12m coping.
     POOL_WATER_SURFACE_OPTIONAL marks the suggested water center:
     Blender (22, 16, -0.15); Three.js (22, -0.15, -16).
     Add your own water plane and swim/underwater trigger. No water is included.

EXPANDED GROUNDS
  SHOOTING RANGE
     Parallel 28m-wide lanes at 10, 25, 50, 100, 200, 300, 400, 500, 750,
     1000, 1250, 1500 and 2000m. Near targets do not block distant targets.
     Every lane has a 0.8 x 2.0m infantry board and a 6.0 x 3.2m large plate,
     concentric bullseyes, its own aligned firing marks, a label and backstop.
     The shared firing line is Blender Y=100m (Three.js Z=-100m).
     Ranges are HORIZONTAL distances from the individual firing mark to the
     board front. They are not slant ranges from a single central spawn.
     Bullseye paint sits 2-10mm ahead of the board to avoid z-fighting.
     Wide flat access road and firing apron accommodate tanks and soldiers.
     Backstops are game geometry; no projectile penetration model is included.

  TANK PROVING GROUND
     240 x 500m pad, including a large unobstructed turning/acceleration area.
     Painted 35m turning-radius circles and a measured 200m straight lane.
     Optional 20m-wide drive-over ridges at 10, 20 and 30 degrees, with
     24m up/down runs and 8m plateaus. Side routes stay open for bypassing.
     0.2 / 0.4 / 0.6m transverse steps and a 200 x 70m uneven suspension patch.
     These are diagnostic obstacles; climbability depends on your vehicle.

  AIRFIELD
     Open 500 x 2200m plot with a flat 1800 x 60m runway, 24m taxiways,
     a 170 x 300m apron and six large aircraft parking marks.
     Runway markings are decorative and introduce no collision bumps.
     No hangars, fences or other physical obstacles occupy the airfield plot.
     Ground is finite; flight limits, sky and out-of-bounds behavior are yours.
     Runway labels 36 / 18 follow the scene's +Y / -Y layout convention.

  SPAWNS AND TARGETS IN THREE.JS
     RANGE_SPAWN:            (60, 0.05, -80)
     TANK_RANGE_SPAWN:       (66, 0.05, -80)
     TANK_SPAWN:             (-160, 0.05, -65)
     AIRCRAFT_RUNWAY_SPAWN:  (710, 0.05, -180)
     These are ground references; add capsule or vehicle ride height.
     All point toward Three.js -Z. Individual FIRE_* and AIRCRAFT_PARK_*
     markers are also exported. All dimensional metadata survives as extras.
     Target roots expose userData.shootable, target_id, target_kind, range_m
     and firing_point_gltf. Multi-material targets may import as Groups.
     Raycast recursively, then walk upward from the hit mesh to target_id.
     The loader helper returns shootingTargets and spawnPoints.
     Target boards are also part of the static collision asset; if you later
     move/remove targets, update that collision data as well.
     Use camera.far >= 5000 and call camera.updateProjectionMatrix(); otherwise
     a typical FPS camera may clip the distant range. Check your fog distance.

COLLISION IN THREE.JS
  GLB alone does not provide physics. Load the separate collision GLB and build
  a static triangle collider / octree from its world-space mesh. Do not use one
  convex hull: that would seal the pool, rooms, doors and tunnels.
  Do not include decorative labels or floor stripes in collision; the separate
  collision asset already excludes them. Its render visibility is your choice;
  the loading helper does not add it to the visible scene.

  For Three.js Octree + Capsule, load with threejs-load-example.js, then use
  worldOctree.capsuleIntersect(playerCollider) in your existing physics loop.
  Collision response, gravity, step climbing, crouch and slope policy belong to
  your controller. Use substeps or swept collision if high speeds tunnel through
  thin geometry. Use the same package version for Three.js and its addons.
  Ground tiles meet without gaps; individual solid obstacles may intersect.
  These intersections are suitable for static triangle collision, not CSG unions.

VALIDATION
  Source collider objects checked for closed/manifold geometry, UVs and applied
  unit scale. Vertical rays verify pool depth, terrain height and spawn ground.
  Additional checks include all 26 target line-of-sight distances, target
  metadata, connected ground, open runway and tank ridge geometry, recorded
  in validation.txt.
  Overview and plan are rendered from the actual scene.
  Your particular player/controller has not been supplied or play-tested.

REBUILD
  Run in a separate process; the script starts a NEW scene and overwrites outputs:
    blender --background --python build_fps_testyard.py
  Authored and rendered with Blender 5.2.2 LTS.
