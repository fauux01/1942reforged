# Rounds fly through material-90 faces

Status: built 2026-12-04 in `viewer-4x/static-index.js` (`ROUND_FACES.passHoles`,
`ROUND_HOLE_MATERIAL`). Published to 1942reforged.com on 2026-12-05 at the
owner's word (Worker version 1867c912, one file uploaded, the live file checked
with shasum). Not committed. No level re-bake is needed.

## The report

The owner (2026-12-04): rounds fired through a window throw sparks in mid-air,
as if a hit box covered the whole window. Seen mostly on the one-storey Pacific
houses, on the deck of the American warship on Iwo Jima, and on assorted
buildings whose hit box is bigger than their modelled walls. Their questions:
are there two meshes, a collision mesh and a rendered mesh? Why is the
collision mesh so often wrong? Did the GLB conversion break it?

## Answer in short

Yes, there are two meshes. Every `.sm` carries its render LODs and, apart from
them, one or two collision layers (`col0`, `col1`). The GLB conversion copies
the right layer faithfully. The bug was in the page's ray test: **it stopped
rounds on faces that retail lets them fly through.**

Retail marks a window pane, a ship's deck-edge wall and similar faces with
collision material **90**. Soldiers and vehicles meet those faces; projectiles
skip them. The page met them with everything, rounds included, so a round
sparked on an empty window pane.

## What retail does (ledger, nothing new read from the binary)

- A round is a point body. Each tick it sweeps `pos - v*dt -> pos` against the
  terrain and against each candidate's **col1** faces. A mesh with one layer
  answers with col0 (COL-19). It keeps a hit only on `isSolidMaterial`
  (`0x08257010`, `material != 0x5a`) (collision-response.md section 10, COL-24).
- `ResponsePhysics::checkObjectVsObject` `0x08259690` drops a hit on a
  material-90 face only when the moving side is a `CID_ProjectileTemplate`. A
  hull, a soldier and a horse meet it like any other face (COL-23).
- Faces are one-sided by their stored normal (COL-23). The page already had
  this for rounds (`ROUND_FACES.oneSided`, 2026-11-14).
- "col0 projectile / col1 vehicle / col2 soldier" is a community myth (COL-7,
  refuted). No `.sm` has a third layer. A round never reads col0 from a mesh
  that has col1.
- `materialManagerDefine.con` gives material 90 nothing special (damage 1, its
  own groups). The pass-through is hard-coded in the engine, not authored in
  data.

## What the exporter writes (`bf42/assemble.py`)

`_collision_mesh_indices` takes the **last non-empty layer**, which is col1 on
a two-layer mesh and col0 on a one-layer mesh. That is exactly the layer a
round tests. It drops only degenerate faces (zero normal, which the engine
cannot hit either). It writes one glTF primitive per face material, with
`extras.defenseMaterial`, so material 90 survives. Checked in the shipped
bakes:

| scene.glb | collision mesh | primitives (material: triangles) |
|---|---|---|
| wake | pacificfarm1_m1 collision 1 | 82: 144, **90: 25**, 113: 179, 114: 28, 117: 4 |
| wake | pacificfarm2_m1 collision 1 | 82: 90, **90: 16**, 113: 106, 114: 14, 117: 2 |
| iwo_jima | PrinceOW_Hul1_M1 collision 1 | 56: 41, 59: 1095, 66: 16, **90: 94** |
| iwo_jima | Enterprise_hull_M1 collision 1 | 56: 10, 59: 1039, 66: 29, **90: 106** |

The face counts match the retail `.sm` col1 layers exactly.

There is no bounding-box fallback and no render-mesh fallback for a static.
`buildCollisionIndex` indexes only nodes tagged `extras.collision`. A static
with no collision layer gets nothing. The only cross-LOD case is
`collision_makeup` for a LodObject whose drawn alternative is not the first;
the engine also tests the first, so that is parity (COL-17, COL-18).

The one known export gap is col0 for a large body (COL-22). A hull whose root
radius is at least 4 m meets a static's col0, and the bake keeps only col1. It
does not touch rounds, which always test col1.

## What the page did

`CollisionIndex.cast` (`static-index.js`) stored each triangle's material in
`materials[]` but never acted on it. Every round path goes through it with
`groups = CG_PROJECTILES`:

- `projectile-flight.js`: player and bot rounds, grenades, shells and rockets.
  Bot rounds are launched through the referee's `launchRound` into the same
  flight.
- `mg-feel.js` and `replay-flights.js`.
- `WorldCollider.castMoved`, for hulls driven off their bake, such as ships
  under way. It forwards `groups` into the same `cast`.

`dynamicCast` (`replay-gunfire.js` `castHulls`) is the replay player's own
hull test. It is not the live game and is untouched.

## The two cases end to end

**Pacific farmhouse (`pacificfarm1_m1`, `pacificfarm2_m1`; Wake, Guadalcanal).**

| | pacificfarm1 | pacificfarm2 |
|---|---|---|
| col0 | 20 vertices, 25 faces: a coarse box (materials 100, 113) | 10 vertices, 14 faces |
| col1 | 306 vertices, 380 faces | 179 vertices, 228 faces |
| material 90 in col1 | 25 faces, 14.1 m² | 16 faces, 9.6 m² |

The material-90 faces of pacificfarm1 are vertical pairs of about 0.6 m² at
y 1.9 to 2.4 m: one on the outer wall plane (x 7.84) and one on the inner
plane (x 7.67), at every window. The render mesh there is
`pacificfarm1_m1_Material4`, texture `black_o` with `textureFade true`: the
see-through window. A round crossing the window met the outer pane and
sparked.

**Iwo Jima's American warships** (`battleshipSpawner` team 2 `princeow`,
`carrierSpawner` team 2 `enterprise`).

- **Prince of Wales** (`PrinceOW_Hul1_M1`): col1 has 94 material-90 faces,
  1,045 m². Of them, 52 faces (590 m²) are vertical panels standing on the
  main deck (y 14.0) from y 13.9 to 16.3, at |x| about 15 m, along z -109 to
  71. That is a 2.3 m wall along both deck edges. It keeps soldiers and
  vehicles on board, and rounds pass it.
- **Enterprise** (`Enterprise_hull_M1`): 106 faces, 869 m², almost all
  vertical. They are the flight deck's edge screens at y 18 to 23 and
  catwalk screens.
- The decks themselves are at parity. The largest horizontal col1 area sits
  at the render deck's height (Prince of Wales 14.0 m, Enterprise 18.6 m in
  both). The mid-air sparks over the decks were the material-90 walls.

## How common material 90 is

These are the meshes whose tested collision layer carries material 90:

| tree | meshes with collision | with material 90 | faces |
|---|---|---|---|
| vanilla | 650 | 104 | 3,383 |
| Road to Rome (XPack1) | 100 | 21 | 438 |
| Secret Weapons (XPack2) | 233 | 55 | 1,204 |

The biggest are the ship hulls (Yamato 195, Gato 155, Enterprise 106, Type VII
103, Prince of Wales 94, Shokaku 84, Hatsuzuki 61, Fletcher 40),
`euwindmill_m1` 102, `storagebuild_m1` 73, `citymesh1fence_m1` 44, the
`Stones_*_L` rocks 38, `rh_Russian_Barn_main_m1` 36, `hangar1_M1` 34, every
fighter fuselage (about 32), Road to Rome's Italian houses and Cassino blocks,
and Secret Weapons' Kbely hangar, Krupp factory, Essen buildings and railings.
Collision-response.md section 9 counts 3,392 vanilla faces.

## The fix

`CollisionIndex.cast` skips a triangle of material `ROUND_HOLE_MATERIAL` (90)
when the query is a round's (`groups & CG_PROJECTILES`). This covers the
firer's own catcher parts too, because retail has no owner exception.
`sweepSphere` and every `groups = 0` caller are unchanged, so soldiers, hulls,
bot sense rays and the camera still meet the faces.
`ROUND_FACES.passHoles = false` restores the old rule.

`viewer-4x/static-index.js` is hard-linked to
`out/deploy-4x/site/static-index.js`, so the deploy staging copy carries the
change too.

## How it was checked

- `tests/test_round_holes.py` with `tests/round_holes_harness.mjs` drives
  `WorldCollider.cast` in `viewer-4x`. A round passes a material-90 slab and
  still stops on a material-82 slab. A `groups = 0` probe meets the pane. The
  switch restores the old rule. A moved owner (a ship under way) keeps the
  rule.
- `scripts/select_model_tests.py --files` on the three changed files picked
  202 test files. Result: see "Test run" below.
- In the page, http://localhost:5274/map.html?map=wake&mute=1 (with `shots=1`
  for the test hooks): for every vertical material-90 face on Wake's
  farmhouses, a ray from 0.4 m on either side through its centre.
  - Rounds (`CG_PROJECTILES`): 836 of 944 crossings fly through. The other 108
    stop on material 82, the wooden frame and shutter planks behind or in
    front of the pane, which the render mesh draws. None stop on material 90.
  - Probes (`groups = 0`): all 944 stop, 872 of them on the pane.

### Test run

The run (2026-12-04, from `tools/bf1942-models/tests`, as `verify.sh` runs it)
covered 202 files and 2,655 tests. Result: 13 failures, 6 errors and 82
skipped. `test_round_holes`, `test_own_catcher` and `test_collision` pass. That
is more than the 9 failures and 1 error already known, and none of the extra
ones reach `viewer-4x/static-index.js`:

- `test_sim_vehicles` (4 failures) loads `viewer/`, not `viewer-4x`.
- `test_room_host`, `test_room_lobby` and `test_room_vote` (setUpClass errors)
  look for `viewer-4x/vendor/three.module.js` under `tests/`.
- `test_viewmodel_muzzle` fails on `fog_fragment`'s `BF_GFX_EMIT` guard, a
  shader chunk.
- `test_level_art`, `test_bot_names`, `test_terrain_heightmap`,
  `test_viewmodel_level_skin`, `test_regression_corpus`,
  `test_load_settle_terrain`, `test_ticket_blink` and `test_zoom_wire` fail
  on cover art, the install, layer registration, a worker, git commits and
  page wiring.

## Open

- **The ledger.** COL-23's "Where" cell still says the page's static probe is
  two-sided. Rounds have been one-sided since 2026-11-14
  (`ROUND_FACES.oneSided`), and from this change they also pass material 90.
  The ledger and its index carry other sessions' uncommitted edits, so this
  cell is left for whoever lands those. The edit is one sentence in COL-23's
  third cell, then `annotate.py` regenerates the index.
- **Buildings whose hit box is bigger than their walls.** Apart from material
  90, col1 itself is padded beyond the render walls on many statics. For
  example, 12 of pacificfarm1's 179 material-113 faces (141 m²) lie more than
  15 cm from any LOD0 triangle. Retail rounds meet that same col1, so this is
  parity, not a conversion error. The one-sided rule (COL-23) already lets a
  round leave from inside the padding. Report any case that still looks wrong
  by mesh name, so it can be measured against its `.sm`.
- **Bot sight through windows.** Bot sense rays use `groups = 0` and so stop
  on panes. Retail's bot vision was not read for material 90, so it is left
  alone.
- **The Iwo Jima decks in play.** Only the index-level rule and Wake's
  farmhouses were checked in the page. Firing along the Prince of Wales's
  deck edge in http://localhost:5274/map.html?map=iwo_jima&mute=1 is the
  owner's check.
