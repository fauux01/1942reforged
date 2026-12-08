# Destructible buildings (local mod, prototype, parked)

**Parked 2026-11-06.** The owner: "I honestly think we should revert back, not
to mess with the original buildings as of yet. might come back to it in the
future". Off by default: the buildings load as they always did, nothing is
cut, no hole is registered with the collider, and every hook below returns at
once. `?destruct=1` turns the prototype back on, as it stood when parked. The
code stays wired so it can be picked up again; what it would take to finish is
under "Not done" and "Why parked".

The owner: "In the PS2 game Black and the PS3 game Battlefield Bad Company 2
both had destructible buildings to some extent... is there a way to
automatically generate some kind of system that break apart these simple 3D
models into smaller bits when you shoot them, bomb them etc? where shooting
them with small arms hardly dents them, maybe corners can be shot out with
rifle and MG42? and a bazooka shell can make a hole, same with grenades and
tank shell etc... the chunks hidden geometry that will be generated must have
the same uv map right?... just try on one building model for now, to see if
it's even possible."

It is. One building model, generated at load from its own meshes, no
authoring: Berlin's `rusruin07_m1`, the tall ruined shell with the window
grid and the corner tower (10.2 x 13.4 x 8.7 m, 9 meshes, 725 triangles),
**every one of its 20 placed copies** (`DESTRUCT.targets` names templates).
The first cut broke a single copy (`rusruin07_m1_2`, by the spawn street) and
the owner, shooting another (by E4/E5, `rusruin07_m1_12`), saw nothing
happen. The copies are cut one a frame once the level is up: 20 in 212 ms
(10.6 ms each), the frame holding 120 fps. Code: `viewer/destructible.js`,
wired in `viewer/map.html` (`destructibles`), the holes in
`viewer/static-index.js` (`holes`), the dust in `viewer/battle-smoke.js`
(`dust`).

Copies stand close (two of them 7 m apart), so their boxes overlap: a blast
breaks every copy within its reach, a round tries each copy round its hit
for a standing cell, and a collision owner two copies claim is asked of the
one whose box holds the contact.

## How

- **Cut.** The building's render meshes are cut on a grid of 0.75 m cells
  (14 x 18 x 12, 483 of them holding wall): every triangle clipped at every
  grid plane it crosses (Sutherland-Hodgman, axis by axis), its position,
  normal, texture `uv` and lightmap `uv1` interpolated at each cut. So yes,
  every piece carries the very uv map the building had, and its baked light:
  drawn whole it is the building as it was. 725 triangles become 6,705; the
  cut takes 21 ms at load.
- **Break.** A cell's death is a texel in a 128 x 24 texture; the vertex
  shader, chained after the level's own shading on a copy of each material,
  throws a dead cell's vertices off screen. Nothing is re-meshed at run time.
- **Caps.** Where a dead cell meets a standing one, the broken face is capped:
  the original 725 triangles sliced by that face's plane (the segments where
  they cross it, as a 3D printer's slicer does), and the face's square filled
  where it lies inside that cross-section (2D parity on a 6 x 6 sample grid),
  in the building's main stone, darkened. A hole shows the wall's thickness,
  not a paper edge. No watertight mesh is needed; a slice is cached per plane.
- **Damage.**

  | what | effect |
  |---|---|
  | a round | `DESTRUCT.round` by the gun's kind (pistol 0.25, SMG 0.4, rifle 1.3, MG 1.0, a hull's or emplacement's gun 3.0) against a cell's 10 hit points, times its exposure: 0.12 for a cell with four or more standing neighbours (a wall's face), 1.0 with three (an edge), 1.7 with two or fewer (a corner) |
  | a blast | every cell within its hole, `0.27 x splash radius + 0.7` m (1.0..4.5: a bazooka's 3 m splash a 1.5 m hole, 6 m a 2.3 m one, 10 m 3.4 m), each cell's distance jittered for a ragged edge; the ring out to 1.35 of it wounded |

  Measured: 30 rifle rounds into a wall's face leave the cell at 5.3 of 10;
  6 into an exposed edge take it. A corner shot away exposes the cells
  behind it, so an MG keeps chewing it back.
- **Fall.** After a break, a flood from the bottom layer through standing
  cells: what it does not reach comes down as rubble and dust, with a
  debris sound.
- **Holes.** The level's collider lets a ray and a moving body through a
  contact whose wall has gone (`static-index.js` `holes`, by the building's
  collision owner, asked in `cast` and in `sweepSphere`): rounds, grenades,
  rubble and men go through. The collision mesh is coarser than the drawn
  one and stands off it by up to half a metre, so a contact is in a hole when
  every wall cell within 0.9 m of it is gone and none within 0.6 m stands:
  a hole a man's body does not fit is still a wall at its edges. Measured: a
  ray that stopped on the wall at 13.5 m goes on to the far wall at 17.2 m
  after a 6 m blast there; walking at the wall, the soldier stops at
  x 1802.0 against its face at 1802.4; with a hole blown only 3.5..7.5 m up
  (57 cells) he still stops there; with the ground floor holed too he walks
  through (to x 1816; this shell's collision has no back wall).
- **Rubble and dust.** Each broken cell throws 1..3 stone blocks (by how much
  wall it held), one instanced draw of up to 360, falling, bouncing off the
  level, resting a minute and sinking away; dust clouds (light, tan) and the
  game's own `expldbr1..8` debris sounds.

Every impact goes through it: the human's rounds and explosives
(`guns.onImpact`; a round with no standing cell within 1.2 m of its hit along
its way, or 0.8 m round it, is counted `missed`, since the hit is on the
coarser collision mesh), and the bots' hitscan rounds (`onRound`).

Measured on Berlin: a 6 m blast low on the ground floor and a 3 m one higher
up took 83 cells, three more fell unsupported, 99 rubble pieces; the frame
held 120 fps (81 at the moment of the second blast).

## Not done (it is a prototype)

- A hull (a tank, a car) still meets the building's old collision: its
  probes collect their triangles in a box (`collectInBox`), which does not ask
  about holes.
- One template. Any static template could be cut the same way at load
  (`DESTRUCT.targets`), but the cut copies its materials, so the level's
  per-frame shading list may not reach the copy.
- The rubble is boxes in the building's stone, not pieces of its own
  surface; the caps are one flat tinted stone.
- Nothing goes over the wire or into the headless match.

`?destruct=1` turns it on (parked, off by default). With `?shots`, `window.__destruct` has
`stats` (cells, standing, caps, owners, rounds, missed, killed, fallen,
pieces), `round(point, dir, kind)`, `blast(point, splashRadius)` and `first`
(the building's record).

## Why parked

It works, but it is a long way from finished, and every remaining piece is
per-template tuning rather than one general fix:

- the caps are one flat stone, the rubble boxes, so a broken wall reads as a
  prototype up close;
- each template's collision mesh stands off its drawn one differently, so the
  hole test needs its distances (0.9 m, 0.6 m) checked per building;
- vehicles, the network and the headless match know nothing of it;
- dust over a fresh hole hides it, and the grid size and hit points want a
  play test per kind of building.

No remodelling was ever needed: the cut is made from the level's own meshes at
load. Picking it up again means the list above, then more templates.
