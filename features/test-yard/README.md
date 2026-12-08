# The owner's test yard (`TestYard`)

**Status:** built 2026-11-30 in the 4x tree, checked in the local page
(muted, `?shots=1`); published to 1942reforged.com on 2026-11-30 (Worker
version 6a3e69e9), see "Published". Not in the public map list: open it by
URL, `https://1942reforged.com/map.html?map=TestYard&mod=bf1942&botCount=4`.

**Open it:** `http://localhost:5274/map.html?map=TestYard&mod=bf1942&botCount=4`
(`botCount` is the number of bots, split between the sides; leave it out
for none. `mod=bf1942` keeps a remembered expansion pack from taking the
link: the yard's row is in vanilla's tree only).

The owner, 2026-11-29: a test yard made in Blender (`test-base/`): "Get it
loading as a level ... its collision for soldiers and vehicles; spawn points
for both teams, with the player spawning; a couple of bots on each side; and
if possible a tank and a plane or two placed as vehicles."

## What it is

The owner's site, 1.3 x 2.5 km, flat ground top at 0 (their `README.txt`):
an FPS course (curbs, stairs, slopes to 55 degrees, uneven ground, cover,
crawl tunnels and door frames, a two-storey building with a roof, jump gaps,
balance beams, an empty pool 2 m deep), a shooting range with 26 targets from
10 m to 2 km, a tank proving ground (ridges of 10, 20 and 30 degrees, steps, a
rough patch) and an airfield (an 1800 m runway, taxiways, an apron).

The sources are copied into `tools/bf1942-models/test-yard/` (the render glb,
the collision glb, the JSON, the owner's README and validation, the build
script and the three.js example). The level is baked from them by
`tools/bf1942-models/bake_test_yard.py`; re-run it after the owner changes
the yard, then `optimise_mesh.py --mesh-root viewer-4x
viewer-4x/maps/testyard/scene.glb` (the `.gz` and `.br`).

## How it is built: `bake_test_yard.py`

BF1942's levels come out of the game's archives through the exporter. This
one is in no archive, so the bake writes the level's files directly in the
exporter's own shapes, and takes what the yard does not have from Kursk's
bake (Germans against Soviets):

| File | What |
|---|---|
| `maps/testyard/scene.glb` | `testyard_m1`: the owner's 40 meshes and their UV grid texture (in the shared store). `testyard_hardsurface`: the owner's collision mesh (8,156 triangles, every face defence material 15, "Paved road": concrete footsteps, a road's grip). From Kursk: the sky, the flag bases and their cloths, a T-34, a Panzer IV, a Yak-9 and a Bf 109 with their clips |
| `maps/testyard/scene.json` | Kursk's report with this level's world, view, flags, spawns, vehicle pads, tickets and bot areas, and `kitsLike: "kursk"` |
| `maps/testyard/terrain/heightmap.png` | the ground lattice (below) |
| `maps/testyard/minimap/minimap.png` | the yard from above, shaded by height, 8 m a pixel |
| `maps/testyard/sky/` | Kursk's sky pictures and envmap |
| `maps/maps-test.json` | the level's row, read only when a URL names it |

- **Where it sits.** The engine's world is x 0..4096, z -4096..0, heights 0
  and up. The yard is moved by `OFFSET` (400, 10, -300): its ground top is at
  y 10, x 100..1400, z -2600..-100 (the combat area). `worldSize` 4096.
- **Collision.** The owner's separate collision mesh is the level's static
  collision, never drawn. Its placed object is named `testyard_hardsurface`,
  which `collision-meshes.js`'s drivable-deck rule takes (`hardsurface`), so
  a tank rides its ridges and steps as it rides a bridge, and a wall in it is
  still a wall (the gate is per triangle).
- **The ground lattice.** The page needs a heightfield under everything:
  hulls settle on it (`body-ground.js`) and drawn wheels find the ground by
  it (`wheel-snap.js`). At each 4 m lattice point it is the lowest face of
  the collision mesh that looks up (the ground slab's top, the pool's floor,
  a tunnel's floor) less 2 cm, then the lowest of its eight neighbours (the
  lattice is drawn between points): 9.98 on the ground, 7.98 in the pool.
  It is not drawn. Past the yard's edge it stays at the floor. The first
  bake put it under every surface, below the slab's bottom (9.3); a parked
  tank then floated at its bake height with its springs at full stretch,
  its road wheels hanging out of its tracks (the owner, 2026-11-30). Fixed
  the same day: the Panzer IV settles to 10.78 and its wheels sit in the
  belt (screenshot from its side). Published the same day (Worker version
  687c9c39), the heightmap read back byte for byte.
- **Flags and spawns** (owner's frame; the spawn screen's names):
  - *Soviet base* (team 2, not capturable) south of the course; its first
    spawn point is the owner's `PLAYER_SPAWN` (0, 0.05, 24), facing into the
    course; three more beside it.
  - *German base* (team 1, not capturable) on the range's firing apron; its
    first spawn point is the owner's `RANGE_SPAWN` (60, 0.05, -80).
  - *Test course* (neutral, capturable, 15 m) west of the course, two spawn
    points for whoever holds it.
  - *Soviet airfield* and *German airfield* (not capturable) on the apron,
    two spawn points each, beside the planes.
  Every spawn point is checked clear for 2 m above it at bake time.
- **Vehicles:** the T-34 by the Soviet base, the Panzer IV by the German
  base, the Yak-9 and the Bf 109 on the runway's south end (x 695 and 725 of
  the owner's frame, z -180, facing up the runway), each on its side's flag;
  30 s respawn. Kursk's own vehicle nodes, moved, each lifted over the yard
  as high as it stood over Kursk's ground; the physics settles them.
- **Kits:** Kursk's, through `kitsLike` (`kit-loadout.js` `levelLoadouts`:
  a level that `extract_loadouts.py` never saw takes a shipped level's kit
  table; the extracted file is not touched). So the Soviet medic has the
  PPSh-41 here too (features/ppsh41).
- **Bots:** Kursk's AI settings and strategies, five strategic areas made
  from the flags (`ai.strategicAreas`; the course next to all the others),
  `worldMapSize` 4096. The level ships no baked search maps, so the bots
  paint their own from the collider (`nav-map.js`): 4096 x 4096 at 1 m in
  about 3.2 s, the tanks' map 1.6 s more.
- **View:** fog 600..3000 m and a 3000 m draw distance, for the range's far
  targets (the owner's README asks for a 5000 m far plane; not checked how far
  the page draws past its fog).
- **Kept out of the lists.** `map.html` adds the row from `maps-test.json`
  only when `?map=` names a level `maps.json` does not have. The main menu,
  the map picker, replays and the deploy list never read it.

## Checked (muted, `?shots=1`)

- The level loads with no script error; the only 404 is `pathfinding/`,
  expected (the bots paint their own map).
- The player spawns as a Soviet at `PLAYER_SPAWN` (world 400, 10, -276),
  standing on the yard's floor (the lattice 0.7 m under it).
- Teleported: the pool's floor at -2.0 m, the open ground and the course's
  ground at 0.
- `botCount=4`: two a side with Kursk's kits; in 40 s a Soviet bot took the
  T-34 and drove it on the yard's floor, the others moved on orders; the
  Germans came from their airfield towards the course.
- `botCount=24`: two Soviet medic bots with the PPSh-41, 15 rounds a second,
  71-round drums.
- All four vehicles stand on the yard at load.

## Not done / open

- Not tried in a car or a plane by hand (the hidden browser pane runs the
  page at about one frame a second); a bot drove the T-34 on the flat.
- The terrain past the yard's edge is not drawn: beyond the owner's ground
  is the sky's horizon. The combat area is the yard's own bounds.
- The owner's shooting targets are drawn and collide, but the page does not
  read their `target_id`s (no hit read-out on the range).
- Kursk's lighting and sky; the owner asked for a hemisphere and a
  directional light, which is what the page's level lighting is.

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
