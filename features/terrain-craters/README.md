# Terrain craters

Local mod (`viewer-4x`). A blast on open ground digs a crater into the terrain,
leaves dirt and a scorch on it, clears grass and throws stones around it.
`?craters=0` turns it off.

## What was built

- `crater-carve.js` (pure): the dig. Size by blast tier (`CRATER_TIERS`):
  grenade and rocket leave a decal only; tank shell 3 m / 0.55 m, artillery
  4 m / 1.0 m, ship shell 5 m / 1.3 m, bomb 6 m / 1.7 m, heavy bomb
  8.5 m / 2.4 m. A bowl with a raised lip and a wobbly rim. Nothing goes below
  `MAX_DEPTH` (2.5 m) under the original ground, so repeated blasts on one spot
  stop digging. `keepMask` keeps a 1 m band around every placed object
  (buildings, trees, rocks, spawners) untouched, so nothing floats, and fades
  to full depth over `FADE` (12 m) past it. The mask scales the bowl's depth,
  so a crater shallows toward a building instead of meeting the mask in a wall:
  six heavy bombs 3-9 m off a hangar at El Alamein dig at most 0.76 m (2.4 m in
  the open), steepest wall 28 degrees; with the old 3 m fade a B-17's craters
  there were too steep to climb out of. The test holds it under 35 degrees. Water's edge is kept too.
- `craters.js`: edits the 2 m lattice in place. It is the collider's heightfield
  and the grass height texture, so collision follows at once. Only the drawn
  vertices that moved are re-uploaded (3-9 ms a blast). Layers, bottom up:
  1. the map's tiles;
  2. the map's detail grain (the wind-swept dunes on El Alamein), faded out
     under the crater's dirt: `TERRAIN_SCAR` in level-shading-tsl.js, a
     1024-square mask painted per crater and read by the terrain shader;
  3. the scorch: `crater-burn.jpg`, the owner's black-and-white picture whole,
     about six crater radii across (its dark core is the crater), at 70%
     strength (baked into the file), multiplied;
  4. the dirt: `crater-dirt-sand.jpg` on desert levels (`DESERT` in
     terrain-detail.js), `crater-dirt-earth.jpg` elsewhere, out to 1.35 crater
     radii, tinted from the ground colour under it (`groundColourAt`, grass.js)
     toward the dirt's own hue, and lifting the scorch's dark core in the bowl.
  Both decal layers multiply the ground as drawn, so its lightmap, sun and
  shadows stay, and the dug slopes are lit by the terrain itself. The decal is a
  grid on the lattice (1 m cells, 2 m for the big ones) split as the ground's
  triangles, so it lies flush (a free grid dipped under the lip between its
  points: pale shards). It is drawn a little toward the camera along each
  vertex's view ray (`positionNode`), not lifted straight up: a lift stood out
  over every crest seen edge-on and drew a dark line along it. Depth bias does
  nothing on this WebGPU path.
- Fog: both layers draw with fog off and instead fade to their blend's no-op
  by the ground's own fog factor (`fogAt` in fog-tsl.js: distance, height and
  ground fog), corrected for a multiply on an already fogged pixel
  (`c / (2 - c)`, a fog about twice as bright as the ground). Fog's own mix on
  a multiply would tint the ground with the fog colour. The volumetric fog is a
  post pass over the whole frame, so it covers the craters already.
- The brown earth dirt (non-desert maps) is used at half its saturation, and
  the crater's lifted core goes toward a grey dust: at full saturation over
  Wake's bright ground it read orange, like embers. The sand keeps its colour.
- Fires a blast lights on the ground (blast-fx.js) are lit before the dig;
  `blastFx.settle` sets them back down on the dug ground (map.html, after
  `craters.blast` returns 'dug'). Rotation and size per crater are in its texture
  coordinates. 160 craters per match in one draw each; the oldest slot is reused.
- grass.js `clearGrassAt`: paints the density, scatter and rubble maps out
  over the scorch's reach (2.4 crater radii: a tuft keeps the unburnt colour and
  showed as pale shards on the scorch), and paints rocks back in, densest near the
  crater.

- Dirt colour (2026-12-22): the picture is drawn by its brightness alone; the
  colour comes from the tint. Each channel used to be divided by its own mean,
  and the earth picture's blue is 2% of full, so JPEG noise in it was raised 14
  times: purple craters with blue stars on every non-desert map. The tint never
  raises blue over green nor drops red under it, and the grey dust in the lifted
  core goes half way only (all the way turned a green ground olive again).
- A crater whose slot is reused (past 160) gives its scar back (`clearScar`):
  the ground's grain stayed faded there with no dirt on it, a bare blur.
- Neither decal layer draws over a cave's mouth (`inTerrainHole`, the texel test
  the terrain discards by).

## Checked

- `tools/bf1942-models/tests/crater_carve_harness.mjs`: depth cap, repeats,
  lip, footprints.
- El Alamein in the browser on WebGPU, muted: dig, collision, kept footprints,
  look from above.

## Open

- Gavutu's terrain is baked at 2 m, so terrain-detail.js makes no lattice for it
  and nothing is dug there: craters are dirt and scorch only.
- Bots' AI worker keeps its own lattice and does not see craters.
- Net rooms and the sidecar do not dig (decals and grass only).
- Frame time during a long barrage not measured.
- A crater seen from far, where the terrain draws at 4 m or 8 m, can hide under
  the coarse triangles (the bowl is not drawn there either).
