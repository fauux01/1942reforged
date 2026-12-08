# Breakable sandbags

The owner, 2026-12-07: "make the sand bags destructable! ... these are static
UNTIL they get driven into, a jeep can damage these too, these are heavy, when
crashed into they don't fly like crazy. A tank shell will go straight through
these, a grenade can topple parts maybe? bazooka can topple parts of the walls
too? Too much heavy machine gun fire from higher calibre weapons can knock some
down too? ... If parts of the wall gets knocked over, the parts that are still
up should still have collision". Then: bags hit hard enough break open in a
puff of sand ("can't feel like a balloon tho"), and "the heavy stationary guns
mounted on these also gotta despawn/ get wrecked if the wall is destroyed".
"Always think optimisation too."

Code: `viewer-4x/sandbag-break.js`. Tests: `tests/test_sandbag_break.py`
(`sandbag_break_harness.mjs`, a real collision index and the owner's files).
`?sandbags=0` turns it off; off in a room or on a server like the fence.

## Assets

The owner's five per-bag files (one mesh per bag, `<template>_r<row>_b<bag>`,
in the baked wall's frame) are `viewer-4x/models/<template>.break.glb`
(+ `.gz`). The 2.5 MB JPEG each carried (the same image in all five) is one
shared 1024 px WebP, `textures/dd/dd5a645e8c9947faeb09973543acd0e1.webp`
(266 KB), referenced by uri. A level loads only the templates it places.

| template | bags | chunks | placed |
|---|---|---|---|
| sandbagi_m1 | 137 | 72 | 457 |
| sandbagl_m1 | 126 | 62 | 328 |
| sandbagu_m1 | 149 | 83 | 231 |
| sandbag_2m_m1 | 22 | 12 | 124 |
| sandbag_2m_xp2_m1 | 22 | 12 | 6 |

Busiest level: Tobruk and El Alamein, about 110 walls each.

## How it works

- An intact wall far off is the baked one, untouched: 278 triangles, a
  40-triangle hull. No gravity, nothing loaded per wall.
- Near range (the owner, 2026-12-07: "it's a bit distracting that it switches
  models at collision super close"):
  - Within 50 m of the camera (to the wall's box) every whole wall is drawn
    as the owner's model, one `InstancedMesh` per template (35 m at first;
    the owner moved it out to 50: "feels fine with the fps"). Beyond 55 m it is
    the baked wall again; in between it stays as it was, so a wall does not
    flicker on the line. The near set is asked 4 times a second.
  - `?sandbagnear=<m>` sets the range (0: the baked wall until a bag falls).
  - The hull stays the baked one until a bag falls.
  - Measured worst cases on the exported levels:
    - within 30 m: Iwo Jima, 9 walls, about 91k triangles (Gazala, El
      Alamein and Tobruk 60 to 70k);
    - within 50 m: Iwo Jima, 14 walls, about 144k triangles;
    - shadows draw them again;
    - 5 draws plus 5 shadow draws at most.
- A wall's per-bag hit points are made the first time it is hit.
- When the first bag falls the wall turns over. The baked wall and its LOD
  rungs leave the scene, and the owner's wall (about 10k triangles) is drawn
  instead, its index rebuilt without the fallen bags. At the next tick the
  baked hull goes off and the wall's chunk boxes go in. A chunk is a 0.8 m
  column × 0.45 m band, 12 triangles. Every wall that turned in that frame goes
  through one `CollisionIndex.addOwners` re-pack. A chunk leaves the collider
  with its last bag. The owners are kept for the level and switched back on if
  the wall falls again next round.
- A turned wall is redrawn once a tick, however many contacts took bags:
  the live bags' index ranges are packed to the front of the wall's own index
  and drawn with `setDrawRange`, with no new buffer.
- The chunk boxes are wound the engine's way, the reverse of three's, as the
  baked hulls are. A round meets a face only from the side of
  `(v2 - v0) x (v1 - v0)` (`static-index.js` `#intersect`, COL-23); a plain
  `BoxGeometry` would be met from inside, 0.36 m behind its face.
- Support is decided only when a bag falls: a bag whose every bag below it is
  gone comes down too (precomputed per template; none of the five has a
  floating bag).
- Fallen bags drop and turn slowly, land on the ground without bouncing, lie
  for 40 s and sink. A bag hit for 2.2 times its hit points bursts instead: a
  dust puff (`battleSmoke.dust`) and it is gone.

## Rules (`SANDBAG` in the module)

- Rifle, SMG and pistol rounds: nothing. A hand MG: 0.12 a round. A mounted MG
  or a hull's gun with no splash (`heavy`): 1 a round, so about 10 rounds on
  one bag; bags within 0.45 m take 30% of that.
- Blasts by `classifyBlast` tier:
  - a grenade takes about 4 bags of a 2 m wall;
  - a bazooka a few more;
  - a tank's HE about the same as a bazooka;
  - artillery a 3 m stretch;
  - a bomb the whole wall.
- AP tank shots (`law.type === 'ap'`, tank guns on by default) go straight
  through. `projectile-flight.js` `sweep` asks `guns.passRound`; the bags
  within 0.32 m of the line come down (those within 0.16 m burst), and the
  shot is cast again from just past the hit, up to 6 hops.
- Hulls (`body-statics.js` through `breakThrough`):
  - Mass 10,000 or more at 1 m/s or faster ploughs through, taking the bags
    within 0.75 m of each contact.
  - Lighter, at 4 m/s or faster, takes a bag per 3 m/s, up to 6 (a Willys
    flat out), within 0.35 m + 0.03 m per m/s (up to 0.9 m), at most once per
    0.4 s per wall, and the bags those held follow. It is stopped all the
    same.
  - On a damaged wall, a contact with no live bag within 0.55 m is skipped:
    the contact was gathered before its bags came down. On a whole wall it is
    never skipped, because the baked hull is coarser than the bags.
  - A hull under its speed against a whole wall is answered before anything
    is made or scanned (a hull leaning on a wall asks every substep).
- Guns: a stationary gun (by name; on the exported levels 324 of 753 stand
  within reach of a wall: `Stationary_mg42`, `Stationary_Browning`,
  `AA_Allies`, `flak38`) within 1.6 m of a wall's box is wrecked
  when 60% of the bags within 1.6 m of it are gone.
- Bots: the worker never gets the chunks' triangles (`ai-transfer.js` sends
  owners added after load as stubs), so `aiSolid` keeps the baked wall solid
  in their copy until half its bags are gone.

## Known limits

- The owner's model has no baked lightmap, so at the near-range line it can
  read a little brighter in shade than the baked wall it replaces. The next
  step, if that shows, is the terrain-shade term other spawned objects get.
- A turned wall draws about 10k triangles until the next round.
- Fallen bags meet the ground only, not other bags.
- Bots see a half-knocked wall as whole.
- A chunk stays its full size until its last bag goes.
