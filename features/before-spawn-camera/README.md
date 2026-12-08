# The before-spawn camera

Status: built 2026-11-13 (viewer-4x). Every exported level of the three
vanilla packs (35) carries both teams' spots, and the page starts there.

The owner: "can you try to find the original spawn cameras of each map? Like
when you first load into a map there's a specific static placement of a camera
before you spawn in for the first time. These are iconic."

## What retail does

Ledger CAM-5. Each level's `Init.con` writes
`game.setBeforeSpawnCameraPosition <team> <x/y/z>`, a position per team and no
angle. A player who joins is given a camera object at his team's position with
a zero rotation, and the death camera with no one to follow is set to the
identity matrix and moved to the same spot. So the view is that exact spot,
level, looking along the level's +Z. The end of a round puts a human there too
(ROUND-10).

Most levels give both teams one spot. Battle of Britain, Invasion of the
Philippines and all nine Secret Weapons levels give each side its own.

## What was built

- **The export.** `bf42/level.py` used to keep only the last spot written
  (team 2's) as `camera`. `LevelInfo.cameras` now keeps each team's, and the
  environment layer (`scene_layers.py`) writes it as `scene.json` `cameras`,
  `{"1": [x, y, z], "2": [x, y, z]}` with z flipped like every other position.
  `camera` is unchanged.
- **The trees.** `patch_scene.py --layer environment --all` on
  `viewer-4x/maps` (vanilla), `viewer-4x/maps/mods/xpack1` and
  `viewer-4x/maps/mods/xpack2`: only `cameras` changed. Berlin's file is
  compact JSON, which the patcher refuses, so its key was added by hand with
  the same separators.
- **The page.** `free-camera.js` `placeCamera` puts the camera at the
  player's side's spot (`page.beforeSpawnTeam`, the deploy screen's team),
  yaw pi and pitch 0: the level's +Z is the page's -Z. Before, it stood team
  2's spot 55 m higher, pitched down. `placeCamera` is also where the page puts
  the free camera after a death with no body to follow and on leaving a seat
  from free fly, as retail's death camera does. `followBeforeSpawnTeam` moves
  it when the side changes on the deploy screen before the first spawn, unless
  the camera was flown or turned since it was placed.

## How it was checked

- The positions read straight from every level's `Init.con` in the three
  packs' archives; the `_003` patch archives give the same.
- On 5274: El Alamein opens on its oasis among the palms at
  (1264.9, 21.65, -645.56) facing -Z. Battle of Britain opens on the Allied
  spot and the AXIS tab moves the camera to (408.3, 140.9, -55.6) and back.
  Omaha Beach opens on the sand facing the bluffs.
- Every one of the 70 spots is above its level's ground or water by the
  exported heightmap: 0.8 m (Tobruk) to 74 m (Eagle's Nest).
- `tests/test_level.py` `test_before_spawn_camera_per_team`; the key order
  tests in `test_scene_layers.py` and `test_terrain_heightmap.py`.

## Open

- The trees are patched locally only; nothing is published.
- The page's round restart leaves the camera where it was rather than at this
  spot (ROUND-10's note).
- The client's own placement was not read; the server's is.
