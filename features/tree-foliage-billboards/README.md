# Tree foliage: camera-facing sprites and far billboards

Owner's report (2026-09-23): "the trees in some maps are not rendering nicely.
Bocage is a good example: on certain angles they are just sticks without
foliage, depending on the angle the bush renders. But in the real game they
are always visible."

## Root cause

Two things, both in how a Refractor `TreeMesh` is drawn, neither a material
flag. The bakes were right and needed no re-extract.

1. **Leaf sprites are camera-facing in the engine and flat in the bake.** A
   `.tm` leaf sprite is a point plus a per-corner `(ox, oy)` half-size; the
   engine expands it toward the camera each frame. `bf42/treemesh.py` bakes
   it as `position + (ox, oy, 0)`, a quad in the mesh's XY plane, because
   glTF has nothing else to hold it. Every card in a tree lies in the same
   plane, so from the -z side the canopy is full and from +x every card is
   edge-on: the trunk with slivers. Runtime materials were already right
   (`DoubleSide`, `alphaTest 0.4`, mips on), which is why it was
   angle-dependent and not simply missing.
2. **Past `billboardDistance` the engine draws a pre-rendered card, not the
   geometry.** Every vanilla tree's `Geometries.con` says
   `GeometryTemplate.billboard 1` / `.billboardDistance 50` (`PALMSHORT_M1`
   150). Beyond that the whole tree is one quad textured from
   `treeMesh/Billboards/<mesh>.dds`: eight views 45 degrees apart in a
   1024x128 strip (512x64 for bushes). Those soft dense canopies are what
   the retail screenshot shows at range. The viewer drew the geometry out to
   the fog, where the leaf texture's mip-averaged alpha falls under the 0.4
   cutoff and the trees thin to sticks.

## Fix (viewer side, plus one new shared asset)

- `viewer/tree-foliage.js`: recovers each sprite quad's centre and half-size
  from the baked corners (they share one centre; offsets are symmetric) into
  `treeCenter` / `treeOffset` attributes and re-expands the card in view
  space in the sprite material's vertex program. Loads `_shared/trees.json`,
  gives each placed tree an impostor quad (height on a side, standing on the
  trunk base, turned about Y toward the camera, strip frame picked from the
  viewing azimuth) and swaps geometry for card at the template's distance
  from `scene.onBeforeRender`. Only a tree's part meshes are toggled; the
  page's static cull keeps the node.
- `extract_tree_billboards.py --mod <mod> --out <maps>/_shared`: writes
  `trees.json` (distance, `.tm` bounding boxes, strip size per geometry
  template) and `trees/<mesh>.png`. Run for bf1942, XPack1, XPack2, EoD.
- `map.html`: one import and one `bindTreeFoliage` call after
  `collectTerrain`.

## Strip frame order and card size

Frame `f` = camera at azimuth `45 f` (phase 0). The first fit (IoU of each
frame's alpha against sprites projected from the `.tm`) tied phases 180 and
225 at 0.533 and shipped 180; scoring the card against the tree's own
rendered geometry in the viewer instead (eight bearings, 45 m, background
subtracted, both trees) is unambiguous:

| phase | birch IoU | asp IoU |
|---|---|---|
| 0 | 0.80 | 0.68 |
| 7 | 0.80 | 0.67 |
| 4 (was shipped) | 0.56 | 0.55 |
| mirrored, best | 0.71 | 0.61 |

The card is the bounding box height tall and the box's XZ diagonal wide, not
square: drawn square it came out 1.41x wider than the geometry at every
bearing while matching its height to 2%, and a frame's alpha spans ~96% of
its height but only 55..73% of its width. With the diagonal the width ratio
is 0.96 (birch) and centroids align to within a few pixels.

## Transition

The engine cuts at `billboardDistance`; drawn here that popped, because the
card is denser than the sprite canopy. The viewer fades instead: over
`FADE_SPAN` (40% of the distance, 40..60 m for a 50 m tree) the geometry
stays opaque while the card blends in over it, from clear to solid, and the
geometry is dropped underneath the solid card at the far edge. Each placed
tree has its own card material for the opacity; the card's alpha test scales
with opacity so its outline holds while it fades. An ordered-dither
cross-fade was tried first and rejected: the 4x4 stipple reads as a screen
door at mid-band without temporal AA.

Measuring any of this in the viewer: capture every frame of a comparison
synchronously (no `await` between renders, or the page's own loop renders in
between), render several settle frames after moving the camera (the static
cull catches up over frames), and exclude pixels that differ between two
idle renders before comparing.

## Not done / open

- Twelve vanilla templates ship no strip (ferns, four jungle trees, four
  Pacific palms) and draw as geometry at every range, as before.
- Whether engine sprites are screen-aligned or Y-axis-aligned was not
  settled from the binary; screen-aligned (Ahrkylien's importer) is used.
- The card is the pre-render's own shading and still a little denser than
  the sprite canopy, so a faint halo grows in across the band on a bright
  sky; the geometry-to-card IoU tops out around 0.8.

## Engine render state (2026-10-10, client decompile)

The 2026-09-23 fix drew the geometry lit and alpha-tested at 0.4, and the
card as an unlit 0.5 cutout. Compared with a retail recording on EoD's
Than Hoa Wetlands that read as hard, stippled, near-black foliage (crown luma
about 0.68 of retail's) and black far silhouettes. The retail state, from
`TreeRenderer::renderAll` 0x0064db10, `TreeMesh::draw` 0x0067daa0,
`shaders/Tree/Sprite.vso` and `Billboard.pso`:

| part | lighting | alpha | depth write |
|---|---|---|---|
| trunk | fixed-function lit | blend off, test off (blend only mid-fade) | on |
| branch cards | fixed-function lit, cull none | GREATER ref 0 + SRCALPHA/INVSRCALPHA | off |
| leaf sprites | **none**: `2 * texture * template colour (1,1,1)` | GREATER ref 0 + blend | off |
| far billboard | none: `strip * tint`, two adjacent frames blended by azimuth | GREATER ref 0 + blend | off |

- The alpha ref is **0**, not 0.4: edges are alpha-blended, which is the soft
  look. Leaf RGB is 2x the (very dark) texture, constant: no N.L.
- Fog is the scene's linear per-vertex range fog on every part.
- Cross-fade band is `[D/2, D)` (25..50 m for a 50 m tree): geometry alpha
  `cos(pi/2 t)`, card alpha `sin(pi/2 t)`; past `D` the geometry is off.

Viewer (`tree-foliage.js`): leaf sprite material is unlit 2x, blended, alpha
ref 0.004, no depth write; branch cards blended without depth write; trunks
opaque; the card blends two strip frames and fades over `[D/2, D)` while the
geometry fades out on cloned materials for the trees inside the band.

Open: the engine draws **one** angle set of cards and sprites per view
(`index = angleCount * azimuthFraction`, 0x0067d0d0); the viewer still draws
the union of the card sets. The per-tree tint (terrain colour word at
HeightMap+0x2c, +/-1.5% jitter) is taken as 1.0; retail far trees measured
~25% brighter than ours at 75 m, which may be that tint or fog.

## Near canopies thin and grey-blue (2026-12-03)

The owner: distant trees looked full and volumetric, but close up the leaves turned thin and very transparent.

- **Cause:** the leaf sprites are blended with the texture's own soft alpha
  (the retail state above). Each mip of a leaf texture averages the leaves
  with the clear gaps round them. So from a few metres out, where mip 2..4 is
  read, the canopy's alpha sank, and the sky showed through it grey-blue. The
  far card is its own dense picture and did not thin, so the near tree looked
  thinner than the far one.
- **Fix** (`patchSpriteMaterial`): the alpha is raised by `LEAF_MIP_BOOST`
  (0.6) for each mip level read. At mip 0 (up close) nothing changes. The
  depth copy (`depthClone`) shares the program, so the depth under the canopy
  follows.
- **Checked:**
  - On Bocage's roadside birch, live in the page, the canopy went from
    grey-blue and see-through to dense and green. At 35 m (geometry) and
    60 m (card) the tree now matches.
  - The same from the code after a reload: 111 programs, none failed.
  - Kursk's pines are full at every range: 105 programs, none failed.

## Crisp leaves up close (2026-12-05)

The owner, under a Bocage tree: close-up trees and their leaves still looked wrong

### The cause

A leaf texture's alpha is a soft gradient round each leaf. Up close it is
magnified into a blur, and the leaves are drawn blended, as in retail. Each
leaf became a half-clear blob with the sky and the church showing through it.
Three things made it worse:

- The depth copy only covers alpha of 0.5 or more, so the screen fog took the
  half-clear rims for sky, which drew grey halos.
- The near-black texels round each leaf drew dark rims.
- The yellow highlights floated in the haze.

### The fix (`tree-foliage.js` `LEAF_SHARP`)

Near the eye, the leaf's alpha is sharpened to an edge one pixel wide at 0.5,
using alpha divided by its own screen-space change (`fwidth`). Each leaf is
solid, with a clean anti-aliased outline however close the eye is. The depth
copy cuts at the same 0.5, so the fog now sees exactly the leaf. Between mip
levels 1.5 and 3, where a leaf is a few pixels, it hands back to the soft alpha
and its `LEAF_MIP_BOOST`, so the canopy reads as before at range. It costs one
`fwidth` per leaf pixel.

### Checks

Checked under and beside an aspen at Bocage's church: 0 failed programs, about
117 to 120 FPS. `?leafsharp=0` draws the soft leaves as before, for
comparison.

Published 2026-12-05 ("Publish it"), deploy 943deff1: `tree-foliage.js` was the
only file that differed from live, and it matches by sha256. Not committed.

## WebGPU: the swap ran in every pass (2026-12-14)

Owner's report: palms flickering at medium range on the WebGPU renderer.
`WebGPURenderer` calls `scene.onBeforeRender` for every `render()`, so the
swap hook ran three or four times a frame:
- the sun shadow (`sun-shadow-tsl.js`), an orthographic camera ~450 m up,
  every other frame;
- the water reflection (`water-reflection.js`), a mirrored eye under the sea;
- the late effects (`drawLateFx`), with the world hidden, which un-batched
  every far card;
- and the eye's own pass.

Each one re-ran the near/far swap against its own camera, so the trees
flipped between geometry and card between passes, and the far-card batches
were rebuilt twice a frame. Standing still on Wake, they uploaded 675 times
in 30 frames, and none were batched when a frame ended.

Now only the eye's pass swaps. The hook returns for an orthographic camera,
for a camera marked `userData.treeSwap = false` (the reflection's), and
when the level root is hidden. After the fix: 0 uploads in 30 frames
standing still, and 300 far palms drawn in their batches. WebGL never ran
the hook for its shadow pass, which is why only the new engine flickered.


## Leaves solid where their depth is written (2026-12-19)

Reported on Gavutu: a jungle bush (`Jungle_tree15c`, made only of `sprite_0` cards from Invasion of
the Philippines) drew close up as a grey-white mass that hid what was behind it, and the jungle
trees' crowns did the same. The bug was in the shared sprite path, not the level, and Philippines
showed it too. The depth-only copy (`TREE_DEPTH`) writes depth wherever a leaf's alpha is at least
0.5, but the leaf itself was drawn blended at that same alpha. So a leaf at 0.6 hid the trunk behind
it and blended 60% over the cleared sky instead. That sprite's texture is mostly mid alpha, so it
showed worst. On WebGPU, `createSpriteNode` now draws a leaf fully solid wherever its alpha reaches
`TREE_DEPTH.alpha` (`leaf.solid`). Leaf and depth now always agree. Below the cut the leaf stays
soft, and the mip boost and sharpening are unchanged. Checked on WebGPU: Philippines at 3 m and 9 m,
Gavutu's bush, and a Bocage birch at about 15 m. The WebGL path is untouched.

## Black squares for shadows (2026-12-22)

Reported: leafy trees' shadows had turned into big black blobs. The depth copies (`TREE_DEPTH`) are marked `effect`, so none casts. Merging the trees (`static-batch.js`, the same day) made new meshes without that mark, and the sun's pass has no cut-out for their material, so every leaf's card fell as a solid square. A merge of depth copies now carries `noCast`.

Compared with `?staticbatch=0` (no merging) on Bocage, Gavutu and Gavutu_night: the same shadows. `test_static_batch.py` holds it, and fails without the fix. The cut-out for branch cards and other alpha-tested casters (`cutShadow`) is as it was.

Leaf sprites cast no live shadow, before or after: trunks and branches do, and the soft patch under a crown is baked into the level. Leaf-shaped live shadows would need a cut-out of their own in the sun's pass; not built.
