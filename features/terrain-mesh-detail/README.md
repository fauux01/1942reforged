# Terrain mesh detail (phase 1)

The owner, 2026-12-14, asked for mesh detail on the terrain, second attempt:
- Leave the heightmap image alone; smooth the ground at runtime.
- Add natural fractal detail by ground type: rolling fields, beach ripples, rocky mountains, forest floor, bomb rubble in towns, and dunes on desert maps such as El Alamein.
- Put detail only where the grass and object masks are painted. Roads, rivers, bases, airfields and bridge approaches keep their ground exactly, and the detail fades to zero at every mask edge.
- Use LOD for distant ground.
- Keep the collider consistent with what is drawn.
- Plan a later phase of per-type lighting detail, in the spirit of a 2D normal-map generator lighting a pixel sprite.

Later the same day the owner added that the collision map should match the LOD models, so nobody walks above or below the ground. The answer to that is under "The collider".

Status: built and checked locally (not committed, not deployed). The code is in `viewer-4x/terrain-detail.js`. It is on by default; `?terraindetail=0` turns it off. It is also off for a replay (`?replay`) and the sidecar (`?sidecar`), whose positions were recorded on the retail ground.

It is on by default, so the next site deploy ships it, whoever runs it.

## The first attempt, and why it broke

The earlier attempt this repo still holds is `viewer-4x/terrain-hd.js` (2026-11-14), the finer-heightmap one: a finer heightmap that is both drawn and stood on. No shader-side terrain displacement exists (`positionNode`, `displace` and `fbm` do not appear in either terrain shader).
- On Battle of Britain the owner upscaled the heightmap in Photoshop.
- Its bicubic resize overshoots the steep 4 m cuts the designers made, so the bank rose 1.9 to 3.5 m over the level's own ground round every bridge end. A vehicle met a lip, then a drop, and could not use the bridge.
- `~/Claude/BF1942_heightmaps/make_smooth_heightmap.py` fixed that with a Catmull-Rom cubic clamped to each cell's corner range. The owner still chose the level's own heightmap, and `?terrainhd=1` stays off.

This attempt keeps that clamp and adds a hard rule on top: off the painted masks, the ground is the level's own ground, exactly.

## How it works

All of this is built once, at load, in JS, so both renderers get it with no shader changes.

1. **The lattice** (`detailHeightfield`, called in `level-terrain.js` `buildCollider` before anything stands on the ground).
   - The heightmap's lattice is resampled at half its spacing (2 m on a 4 m level):
     `fine = base + w * (smooth - base + detail)`.
   - **base** is the engine's own triangle surface, with the parity split `Heightfield.engineSurface` uses. At factor 2, a lattice split by the same parity is that surface exactly, so where `w = 0` nothing moves, to the bit.
   - **smooth** is the clamped Catmull-Rom from `make_smooth_heightmap.py`. It never adds a bump or a dip that the samples do not have.
   - **detail** is hash value noise (deterministic, so every multiplayer peer builds the same collider), one recipe per ground type (`DETAIL`):

     | Type | From | Recipe | Size |
     |---|---|---|---|
     | fields | grass, frozen ground | fbm, 14 m | +-0.22 m |
     | beach | sand, outside desert levels | wind swells, 7 m, plus fbm | +-0.14 m |
     | desert sand | sand on desert levels (`DESERT`) | sparse features, not a noise field: hummocks (4-8 m across, 0.3-0.65 m, in loose clusters, stretched downwind), old shell craters (3.5-7 m, 0.45-0.75 m deep, low lip, about one per 45 m cell in three), wind swells of 22-30 m only in patches and under 10 cm | plain by the East outpost: median 6 cm, p90 36 cm, largest 1 m |
     | rock | rock | ridged fbm, 9 m | +-0.35 m |
     | forest floor | mud, dirt, gravel | fbm, 6 m | +-0.18 m |
     | rubble | the level's `rubble.png` | fbm, 5 m, plus lumps | about +-0.3 m |
     | none | roads, water, outside the map | 0 | 0 |

     The type comes from the material map's **labels** (`scene.json` `terrain.materials.labels`), not its ids, which differ per level. It is blurred over about 28 m so the types blend.
   - **w** is the painted weight:
     - A sample counts as painted when the grass map's red, any scatter channel, or the rubble map passes 12/255.
     - A sample is unpainted when it lies under water, or within 2 m of a placed object's footprint (its box, turned as placed, seen from above: every bridge, building, bunker and tree, each instance of an instanced mesh included, and every vehicle spawn spot, which retail placed for its own ground).
     - Every road, water and out-of-map cell of the material map (by label) is unpainted too, with all its corners. A road stays exact even where a mask was painted over it.
     - A chamfer distance measures how far each sample is from the nearest unpainted sample. `w` stays 0 for the first sample and then eases to 1 over 8 m (`FADE_M`), so there is no step at any edge.
     - The world's edge counts as unpainted, which keeps the wrap seam.

2. **The drawn patches** (`rebuildDetailTiles`, in `level-load.js` after the collider).
   - Each `Tx..x..` patch is remade at 2 m: the **old drawn** heights, interpolated by the same parity rule, plus the lattice's delta.
   - So unpainted ground draws exactly as before, even where the bake and the raw heightmap disagree (the reef ridges the water work found on Wake).
   - The world's last 2 m strip takes the wrapped lattice, which `level-edge.js` `stitch` would produce anyway.
   - The normals:
     - Where nothing moved, they are the old normals.
     - Where the ground moved, they are the lattice's slopes, so patch edges do not seam.

3. **Light for the new slopes** (a vertex colour).
   - The ground's colour is a lightmap baked for the old slope. Geometry alone does not shade.
   - The first look at El Alamein showed the dunes only in silhouette: the stones sat on them, but the sand looked as flat as before.
   - So each vertex carries a gain: the new slope's light over the old slope's.
     - Light is `sky + sun * cos`, with the same sun vector and sun share as the relief in `level-shading.js`.
     - The light change is overstated 1.5 times (`SHADE`) and clamped to 0.75 to 1.2, so bumps of tens of centimetres register against the baked lightmap.
   - It is a `color` attribute with `vertexColors` set on the terrain materials. WebGL and WebGPU both multiply it into the albedo, so neither shader changed.
   - A patch that shares a material but was not remade gets a white colour attribute.

4. **LOD** (`updateTerrainLod`, called each frame from `map.html`).
   - Each patch has one vertex buffer and one index holding three levels:
     - 2 m within 320 m;
     - 4 m to 900 m (on unpainted ground, the original tile triangle for triangle);
     - 8 m beyond.
   - Switches have 10 % hysteresis.
   - The coarse levels reuse the fine vertices, so they touch the collider at every vertex they keep.
   - Each level has a skirt, deep enough for the patch's worst edge gap, against cracks between neighbours at different levels.
   - The level is picked by `geometry.drawRange`, not by swapping geometry. A swap would rebuild the WebGPU render object (vendor patch #7) and fight `applyVisibility`'s distance cull of terrain patches.
   - Edge copies (`level-edge.js`) get their own draw range over the same buffers (`lodView`) and pick their level from their own distance.
   - `?terrainlod0=` and `?terrainlod1=` move the two switch distances.

## The collider

**Choice:** the same displacement applied to the collider. The collider is the 2 m lattice itself, so soldiers, vehicles, bots, grass, the shadows and the nav maps all stand on what the nearest LOD draws.

The collider does not follow the LOD:
- It cannot. Bots, other players, the netcode and the AI worker stand on it, and none of them has your camera.
- The near level, where you can see whether a boot or a wheel touches the ground, equals the collider exactly.
- Further out, the coarse levels leave out the in-between vertices, so a man 400 m away stands up to a few tens of centimetres off the drawn ground.

| Check (El Alamein) | Result |
|---|---|
| Drawn 2 m vertices vs collider lattice | 1,065,024 vertices, max difference 0 |
| Same on Wake | 1,065,024, max 0 |
| Road, water and out-of-map cells moved (all 9 fine points of each 4 m cell) | 0 of 8,278 |
| Placed objects' and spawn spots' footprints moved | 0 of 8,176 |
| Dry ground pushed under the water line | 0 (a trough is floored at the water line + 0.3 m) |
| Unpainted samples moved | 0 |
| 4 m level vs collider (shown past 320 m) | median 0.03 m, p99 0.39 m, max 1.5 m |
| 8 m level vs collider (shown past 900 m) | median 0.15 m, p99 1.0 m, max 4.4 m |

Per map, with `check.js` (paste it into the console): El Alamein, Bocage (0 of 7,788 road cells, 0 of 2,129 footprints) and Market Garden (0 of 162,264 road and water cells, 0 of 2,662 footprints) all move no road, no footprint, and no drawn vertex off the collider.

Market Garden's `stonebridge_big`: the ground within 40 m of its centre is unchanged. Bocage's six stone bridges: the ground within 10 m of each bridge's centre is unchanged (0.00 m). Detail of 0.1 to 0.7 m begins 20 to 40 m out, in the fields beside them. Roads are unpainted, so the approaches are the level's own ground. Bridge driving was checked this way, in numbers; no vehicle was driven across one.

## Frame times

All runs used the 63-bot benchmark scenario (`?bench`, `bench-scenario.js`) in the Browser pane on this Mac, WebGPU, El Alamein, pose `1024,45,-1024,0.8,-0.08`, seed 1. Frames are capped at 60 by vsync, so the JS time and the triangle count are the measures to compare.

| Run | fps | frame median / p90 ms | JS median ms | triangles |
|---|---|---|---|---|
| 0 bots, detail off | 60.9 | 16.7 / 17.4 | 6.6 | 1.45 M |
| 0 bots, detail on | 59.1 | 16.7 / 17.5 | 6.7 | 1.57 M |
| 63 bots, detail off | 56.6 | 16.7 / 24.4 | 13.6 | 1.51 M |
| 63 bots, detail on | 55.6 | 16.7 / 24.9 | 12.8 | 1.66 M |

The 63-bot pair are two different fights; the difference is within the noise the A/B notes in `bench.js` describe. Bocage in the default renderer, 0 bots, detail on: 62.8 fps, 4.8 ms JS.

- **Without LOD**, the remade terrain would be 2.16 M triangles on its own, about 4 times the level's 0.52 M. With LOD it draws 0.72 to 0.80 M from these poses.
- **Load:** El Alamein takes 355 ms for the lattice and 267 ms for the patches, Bocage 287 + 378 ms, Wake 168 + 262 ms.
- **Memory:** JS heap 381 MB with detail off and 447 to 510 MB with it on, at the same El Alamein pose (the heap reading moves between runs). Call it roughly 70 to 100 MB: the 1025 x 1025 lattice, its delta and its weight (about 12 MB), and the 64 patches' 2 m vertex and index buffers. The index is built 16-bit, but on WebGPU it is a 32-bit array once the level is up; something after the rebuild widens it, not traced.

## Per map

- **El Alamein**: 91 % painted, mostly sand. Median change 8 cm, 95th percentile 25 cm; the largest, 1.3 m, is the smoothing rounding a steep 4 m facet, not a bump.
- **Bocage**: 85 % painted, fields with forest floor along the hedgerows; max 1.8 m. The grass follows the ground, since it reads the collider's lattice.
- **Wake**: 2 % painted (the masks cover little of the island), so it barely changes. The masks were not widened.

## Phase 2: lighting detail by ground type (plan, not built)

The owner's example lights a flat sprite with a generated normal map. The ground already has the first half of this:
- `level-shading.js`'s relief reads `terrainDetail.normal`, a normal map generated from each level's own detail texture (`make_detail_normals.py`).
- It lights the grain by the sun, per pixel, relative to the facet.

What phase 2 adds:
1. **The ground-type weights as a texture.** `TERRAIN_DETAIL.state.classes` is the blurred per-cell weights (`CLASS_NAMES` order, 512 x 512 on a 2048 m level), and `state.weight` is the fade. Pack the six types into two RGBA8 textures plus the fade. The shader then knows, per pixel, how much of each type the ground is and whether it is painted.
2. **A bump per type** under the mesh's 2 m reach:
   - true ripples on beaches (20 to 40 cm wavelength);
   - wind ripples across the dunes;
   - grit and pebbles on forest floor;
   - cracked faces on rock;
   - brick-sized lumps in rubble.

   Each can be generated the way the owner's tool does it: a height field (procedural, or from the level's own detail art) turned into a tangent-space normal map. Blend the types by the weights and the fade, so a road or an unpainted base stays exactly as it is lit now.
3. **The same light model** as the relief and the vertex gain: sky plus the sun times the cosine, as a gain over the baked ground. Reuse the relief's cotangent frame (it needs no tangents) and its fade-out distance.
4. **Both renderers.** The relief exists in GLSL (`level-shading.js`) and TSL (`level-shading-tsl.js`), so the per-type sample goes into both, behind the same switch.

## Switches

- `?terraindetail=0`: off; the level's own ground as before. Off by itself under `?replay` and `?sidecar`.
- `?terrainlod0=320&terrainlod1=900`: the LOD switch distances in metres.
- `window.__terrainDetail`: `TERRAIN_DETAIL` (state, distances) and `terrainLodTriangles()`, for the checks above.
- `check.js` (this folder): the road, footprint and collider checks, pasted into the console.

## Files

- `viewer-4x/terrain-detail.js`: everything above.
- `viewer-4x/level-terrain.js`: `buildCollider` takes the detailed lattice.
- `viewer-4x/level-load.js`:
  - loads the masks beside the heightmap;
  - remakes the patches;
  - keeps `engineDiagonals` off remade patches (their index already has the engine's split);
  - hands the lattice's `dim` to the edge stitch.
- `viewer-4x/level-edge.js`: `setup({ dim })`; the stitch skips skirt vertices; copies use `lodView` and `pickLod`.
- `viewer-4x/map.html`: `updateTerrainLod(camera)` each frame; the `__terrainDetail` hook.

## Not done or not checked

- **What geometry can and cannot show.** The 2 m lattice cannot carry a feature narrower than about 5 m, and El Alamein's sand texture already has painted ripples and shading that drown out 20-40 cm of relief. Before and after from soldier eye height at the East outpost (`el-alamein-before.jpg`, `el-alamein-after.jpg`, pose `benchcam=1330,47.1,-1400,2.6,-0.2`) differ only slightly. The relief is felt when walking and driving; the fine "small stuff" look is phase 2's per-type normal map, not more height.

- The first version used metre-scale amplitudes (dunes to about 3 m, fields 0.7 m, rock 1.1 m). In play it read as a new map rather than detail on the old one, so every recipe was cut to tens of centimetres and shorter wavelengths: the aim is only to break up the 4 m facets, never to reshape a level. The frame times and the road, footprint and collider checks above were taken with the larger amplitudes; the masks, fades and collider path did not change, only the recipes' sizes.

- The brief says the first attempt's ground near the bridges dropped too fast. The only earlier attempt found in the repo is `terrain-hd.js`, whose documented failure is a bulge (2 to 3.5 m up round the bridge ends) rather than a drop. If there was another attempt, nothing of it remains in the viewer: no shader displacement, no other module.
- `./scripts/verify.sh --skip-e2e` does not finish in this checkout. A class setup in `test_effects` calls `extract_map`, which `sys.exit`s because the local install has no `bf1942/Kasserine_Pass` archive, and that ends the unittest process. Up to that point it showed the brief's five known failures plus a sixth: `test_terrain_heightmap ... test_the_layer_is_registered`, which asserts on `scene_layers.py`'s layer list (not touched here). The 404 selected modules after it were then run one by one: the terrain, edge, grass, ground, collision and feature-index tests pass, and the failures there are environmental or in other areas (sidecar, menus, audio, the `viewer/maps` tree the sim harness wants, a missing `three` package for the server harness).

- No vehicle was driven across a bridge; that check is numerical only (above).
- The class blur is about 28 m wide, so a narrow strip of one type between two others is muted.
- Above water, the detail can lower painted ground near the shore by up to its amplitude; the water line itself is unpainted.
- Holes in a patch (a missing tile cell) stop it from being remade. That patch keeps its old geometry, with no detail and no LOD.
