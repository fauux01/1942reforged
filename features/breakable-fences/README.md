# Breakable fences

Status: built in viewer-4x on 2026-12-07 and checked on Market Garden at
localhost:5274, muted. Nothing is committed or deployed.

The owner, with `eu_fence_m1-restructable.glb` (the fence cut into groups in
Blender): "make it destructible to heavy fire, explosions and vehicle running
through it. So some physics are activated once something big enough hits it.
6 wooden planks and some collision stuff, the collision gets disabled and
despawned when this fence is ruined. Replace this with all the instances of
this fence in the game".

## Where the fence stands

`eu_fence_m1` is the wooden post-and-rail fence (a SimpleObject, texture
`eu_woodfence_s`, LOD rungs at 15/35/70/300 m). 685 placements across 20 levels:

| Tree | Level (count) |
|---|---|
| vanilla | Gazala 160, Battle of Britain 51, Liberation of Caen 41, Market Garden 30, Kharkov 28, Omaha Beach 23, Battleaxe 15, Kursk 15, Midway 15, Battle of the Bulge 14, El Alamein 14, Bocage 3 |
| xpack1 | Husky 3 |
| xpack2 | Kbely Airfield 68, Telemark 63, Peenemunde 61, Gothic Line 40, Mimoyecques 35, Eagles Nest 4, Hellendoorn 2 |

## What was built

- **No re-bake.** The owner's file holds the same 104 triangles as the baked
  fence (two rails, four posts, plus a 2-triangle sliver of the top rail's
  underside left on the root node), and the fence has no lightmap. So the
  standing fence stays the level's own baked one: its LOD rungs, the static
  batch and the frozen matrices are untouched. Every placement in every tree is
  found at load by its `extras.geometry`, so the 20 levels need nothing done to
  them. The owner's file is shipped as `models/eu_fence_m1.break.glb` and is
  only fetched on a level that has the fence.
- **The break.** The baked fence and its `THREE.LOD` wrapper
  (`level-statics.js` `lod.part`) leave the scene. The static batch stops
  drawing a member with no scene above it, and its shadow merge goes with it.
  The collision owner is switched off (`disableOwner`), so rounds, men and
  hulls go through. The bots' worker gets the switch every tick
  (`ai-transfer.js` `packColliderTick`). The owner's pieces are spawned where
  the fence stood, in the fence's own level material, so they look like the
  fence they came off. The root's sliver rides with the top rail.
- **The pieces.** Each piece is a small rigid box (unit mass, box inertia)
  under gravity. Each of its eight corners that goes under the ground takes an
  impulse with restitution and friction. A piece rests once still for half a
  second, lies 40 s, and then sinks away over 3 s. At most 120 pieces lie
  about; the oldest go first.
- **What breaks it** (`FENCE_BREAK` in `fence-break.js`):

  | cause | rule |
  |---|---|
  | a hull (any vehicle) | contact speed 2 m/s or more: it breaks and the hull goes on through without a bounce. Slower, it is a fence. Hooked in `body-statics.js` beside the barbed wire's veto, through `WorldCollider.staticProbe().breakThrough`, so wheels and hull parts, player's and bots' hulls alike |
  | a blast | within `0.35 x splash + 0.5` m of the fence's box: a hand grenade (10) 4 m, a bazooka (3) 1.6 m |
  | rounds | 12 hit points. A hull's or emplacement's gun takes 12 (at once), an MG or rifle round 1, an SMG 0.4, a pistol 0.25. A round counts when its hit is within 0.3 m of the box |

- **A new round** stands every fence again and clears the pieces
  (`restartRound`).

## Props shoved by hulls (2026-12-07)

The owner, with shots of barrels, a wooden crate and a telegraph pole: "can
you make objects like this be effected by physics too? Pole can be only
toppled by a tank and heavy vehicles, jeeps can't topple them, barrels can be
toppled by all vehicles, same with crates. Probably some other objects we
should make movable by vehicles".

The same module, `FENCE_BREAK.kinds`. A prop without a cut file is thrown
whole: the baked prop, its LOD wrapper and its collision go, and a copy of its
drawn meshes (its LOD 0, not its rungs or collision) is shoved from the point
the hull met it, with the hull's speed. A pole struck low goes over; a barrel
tumbles off ahead. `body-statics.js` now passes the hull's `mass` (the
template's own physics mass, retail units) to `breakThrough`.

| Templates | Who moves them | Blast |
|---|---|---|
| barrels `stebarrel1_m1` `stebarrel2_m1` `Eubarrel_M1`, cable drum `cabledrm_m1`, crates and boxes `stecrate1_M1` `stecrate2_M1` `Military_boxW3_M1` `repport_box1_m1`, tables and chairs (`civiltable`, `militable`, `Patable`, `eutable`, `euchair`, `euchair02`, `euchair03`, `Pachair`, `milichair`), road signs `sign_NN_m1` | any hull at 1 m/s or more | thrown |
| telegraph pole `telepole_M1`, carts `eu_cart_M1` `eu_cart_2wheel_M1` | a hull of mass 10,000 or more (half-tracks 15,000, tanks and SPGs 25,000); a Willys or Kubelwagen (2,500) or a Lynx (3,600) is stopped | no |

Left standing on purpose: the ammo and medic boxes (`Ammobox_m1`,
`medboxxpack_m1`, working supply depots), sandbags, stone walls and bridges,
bushes. Only props placed on their own: the crates and tables inside a
building's or a supply or repair station's `Interior` bundle (about 140 of
them) stay. A pole buried in the ground falls as the part above it, and its
foot swings up with it.

Telegraph poles are planted, not thrown (the owner, after the first try: "the
poles are feeling too lightweight, they fly and spin from the middle really
weird, they should tip over more than just fly away"). A pole hinges on the
ground at its foot and goes over toward the hull's way: the hull only starts
the lean (0.25 to 0.9 rad/s by its speed), gravity does the rest as for a rod
about its end, and it stops where its top meets the ground, with a small
bounce. An 8 m pole takes about two seconds to go down.

Not done: a thrown prop does not hit hulls or men, so a tank drives on through
a barrel it has just knocked; no sound; rounds do not move props.

## Checked

- `tests/test_fence_break.py` (node harness on a made-up level): a Willys
  shoves a barrel but not a pole; a tank topples the pole, which lies down
  drawn without its collision child; a blast throws the barrel, not the pole.
  A slow hull
  is stopped, a fast one goes through, and the same tick's other contacts are
  skipped. LOD, collision and pieces on break; pieces resting on the ground;
  reset; rounds by kind; blast reach.
- Market Garden at localhost:5274, muted, headless Chrome:
  - 30 fences found, the kit loaded.
  - A grenade-sized blast: fence and LOD gone (also from 40 m, where the LOD
    rung draws), six pieces thrown, resting in the grass.
  - A Willys driven at the fence at full throttle: through at 9.2 m/s, still
    10.7 and 12.9 m/s after. Before the leftover-contact fix it lost 40 % of its
    speed. It then stopped on a farmhouse, which is not a fence.
  - Twelve MG hits break a fence on the 12th; one tank round at once; a round
    2 m over the box does nothing.
  - No page errors.

## Not done, and open

- **Local only.** Off in a room or on a server (`?room`, `?sidecar`): a
  server would still have the fence, and a hull would rubber-band against it.
  Syncing breaks over the wire is the next step for multiplayer.
- **The pieces meet only the ground.** Not walls, decks or bridges: one that
  lands on a bridge falls through to the terrain under it. They do not hit men
  or hulls either.
- **No sound.** A wood-crack sound would sell it; none is wired yet.
- **The whole fence breaks at once**, from any hit. Breaking only the rails or
  posts near the hit is a later refinement.
- **Other fences are not breakable yet.** `FENCE_BREAK.templates` and
  `.pieces` take more templates once each has a cut file like this one.
- Not tested in a Sherman or by a bot's hull in a live match. They take the
  same contact path as the Willys.
- `?fencebreak=0` turns it off. With `?shots`, `window.__fenceBreak` has
  `stats()`, `fences()`, `blast(at, radius)`, `round(at, dir, kind)` and `reset()`.
