# Grass on a painted density map (Bocage first)

**Status:** built 2026-12-03 in the 4x tree and checked on Bocage in the
local page (muted). **Published to 1942reforged.com the same day** at the
owner's word ("publish all new things to the website"), with
`LEVELS.bocage.live: true`. **Flowers and rocks** added 2026-12-04 (see
"Flowers and rocks"), **published the same day** at the owner's word ("Yes,
publish"; `scatterLive: true`, version 7634f26a).
Not committed. Local mod, not retail: BF1942
draws no grass. Only Bocage grows it for now; the owner: "in the future
we'll populate the rest too".

The owner, 2026-12-03: "Let's use Bocage map. I want to test out grass on this
map ... I was thinking we draw a grayscale map overlayed like the old
shadowmap that was in the OG game, high enough resolution where you can draw
white where you want there to be grass ... randomise the texture or 3D grass
... Something about draw calls. Someone also had a gradient map to transition
from 3D grass to 2D plane grass. We can randomise the size, rotation and color
variations? ... Remember to always plan for optimisation. Does grass need to
draw shadows etc, animated grass? you probably gotta do some compromises."

## The short version

- **The grass is one colour picture the owner paints:**
  `viewer-4x/maps/bocage/terrain/grass.png`, 2048 x 2048, one pixel a metre.
  Each colour channel is one setting, read on its own:
  - **red** is how much grass (black none, white full);
  - **green** is how tall (mid-grey 128 as made, black a third, white 2.5 times);
  - **blue** is how dry (black the level's green, white straw).

  It lies pixel for pixel on the level's minimap
  (`maps/bocage/minimap/minimap.png`, the in-game map), so paint it on a layer
  over that picture.
- **Two draw calls a frame, and no work on the CPU besides two uniforms.** The
  grass is two instanced draws of a fixed grid of cells that follows the eye:
  modelled tufts near you, flat cards farther out. Every decision per tuft
  (grow or not, where in its cell, which way it turns, its size, its shade) is
  made on the GPU from a hash of the cell's place in the world, so the grass
  stays put as you move.
- **The cost, 63 bots on Bocage (the owner's Mac, M1 Max): nothing the frame
  shows.** High measured 10.1 ms a frame against 10.2 ms with no grass
  (medians of three interleaved runs), JavaScript 9.4 against 9.5 ms. In the
  same fight, switched off and on in turns, drawing it cost about 0.2 ms, inside
  the noise (the A/B's "saving", off minus on, was -0.2 ms; with nothing
  switched it reads -0.7 to +0.2). It costs the GPU about 1.1 ms (15.2 against 14.1 ms) and
  two draw calls; the frame waits on the main thread, not the GPU. With the
  dissolve and the distant cards (three draw calls, 2026-12-03, late), High
  and off are again the same frame: 10.7 ms each, 89.9 against 89.7 fps
  ("What it costs").
- **Made in Blender:** one modelled tuft (12-14 blades) for the near grass,
  and four strips of the same blades rendered into a card atlas for the far
  grass (`tools/bf1942-models/grass/make_grass_blender.py`).
- **No shadow cast; it does take shadow.** Through the page's fog chunk the
  grass takes the Enhanced graphics sun shadow and the hills' traced shadow,
  as the ground does (`gfx-lab.js`), at no extra pass. It sways in a slow wind.

## How it is built

| File | What |
|---|---|
| `viewer-4x/grass.js` | The grass: `LEVELS` (which levels, their look), `QUALITY` (Low and High grids), `bindGrass` (a level's grass, at load), `updateGrass` (a frame), `setGrassQuality` (the setting) |
| `viewer-4x/maps/bocage/terrain/grass.png` | Bocage's grass map, red / green / blue (the starter one, for the owner to paint over) |
| `viewer-4x/maps/_shared/grass/clump.json` | The near tuft: 70 vertices, 42 triangles |
| `viewer-4x/maps/_shared/grass/cards.png` | The far cards: 2 x 2 strips of 1 m x 0.5 m, 1024 x 512 |
| `tools/bf1942-models/grass/make_grass_blender.py` | Blender: models the tuft, renders `cards_raw.png` |
| `tools/bf1942-models/grass/make_grass_maps.py` | `cards.png` (colour bled into the clear pixels) and a level's starter density map, plus `<level>-grass-guide.png` |
| `tools/bf1942-models/tests/test_grass.py` | The maps, the tuft, the atlas and the setting are whole; no level is `live` |

Wired in at:

- `level-load.js`: `bindGrass` after the collider, the HD terrain rebuild and
  the terrain's edge copies (it stands on the collider's lattice). A level not
  in `LEVELS` takes the last level's grass away.
- `map.html`: `updateGrass(camera)` in the frame, before the scope's view, the
  water's reflection and the world's pass; `grass` in the benchmark's A/B
  toggles.
- `water-reflection.js`: `REFLECTION_HIDDEN`, objects its pass leaves out.
  The grass is there: too small to read in the river, and a second set of
  draws.
- `draw-count.js`: the `grass` kind in `drawsBy`.
- `video-settings.js`, `video-apply.js`, `ui/options-modern.js`: OPTIONS >
  VIDEO > GRASS, Off / Low / High (default High), live.
- `bench-scenario.js`: a Bocage pose (below).

### The density map

- **Format:** 8-bit RGB PNG, `worldSize` pixels a side (2048 on Bocage: 1 m
  a pixel). The three channels are separate settings (2026-12-03, the owner:
  "is there a way to have all grass info on one texture map?"). The shader
  reads one pixel and takes each channel on its own. Between pixels each
  channel blends smoothly on its own, so a soft gradient in one channel is a
  gradual change in that setting and nothing else.

  | Channel | Setting | 0 (black) | 128 | 255 (white) |
  |---|---|---|---|---|
  | Red | how much grass: the share of cells that grow a tuft | none | half | full |
  | Green | how tall (and a little wider) | 0.35 x | 1 x, as made | 2.5 x (about 1 to 1.3 m) |
  | Blue | how dry: the colour moves to straw, same brightness | the level's green | half way | straw |

  Sparse grass is also a little smaller (down to 55 % at the thinnest), as
  before. A plain grey map is equal parts of all three: the brighter, the
  thicker, taller and drier.
  - Checked on Bocage with test patches painted in the page: full green made a
    wall of tall grass, full blue a straw field, and a 50 m gradient in each
    gave a gradual change. The map file was left as it was.
- **Orientation:** the minimap's. Row 0 is the map's top edge (the page's
  z = -2048), column 0 is x = 0. That is upside down against the level's own
  `heightmap.png`, `materials.png` and `shade.png` (row 0 at z = 0). The page
  takes it as painted (three's `flipY`), so paint it the way the in-game map
  looks.
- **The starter map's green and blue** (`make_grass_maps.py`
  `paint_height_dry`, 2026-12-03; the owner: "Probably natural on this map to
  have taller grass between field types right? or along roads or at the edge
  of the map where there's rolling hills"). Each one is a sum of soft masks, so
  every change is gradual. Weights are in `HEIGHT` and `DRY`:
  - **taller** along every field edge, where one kind of ground meets another
    (the hedgerow lines; about 7 m wide, up to 1.8 x). Also on road verges (5 m
    off a dirt road), round the 102 trees, in a 6 m uncut skirt round buildings,
    and on the open ground outside the patchwork of fields (the rolling hills at
    the map's edges, up to 1.7 x). A slow noise runs over all of it.
  - **drier** on the level's own "dry grass" ground, the road verges, and in
    patches on the open hills. A little slow noise elsewhere.
  - On grass: green median 0.54 (just over normal height), 90 % under 0.76;
    blue mean 0.14.
  - Looked at in the game: tall verges on both sides of a road, longer grass
    round a tree, and a knee-to-waist-high meadow on the eastern hills.
    Tuned after the first look: tall grass widens less (0.15 of its height
    gain, not 0.3), and the straw on dry ground and verges was eased.
- **The starter map's red** is the material map's grass,
  juicy grass full and dry grass 85 %, roads, mud (the ploughed fields), wet
  dirt (the river beds) and rock none, blurred 2.5 m; a slow three-octave
  noise over it (down to about 60 % in places); nothing under the water line
  (+0.3 m) or within 0.75 m of a building's walls (765 outlines read off
  `scene.glb`: barns, houses, the church, the mill and windmill, the
  hospitals, barracks and the repair and supply sheds), so no grass comes
  through a floor. Checked against the minimap: the roads, the river, the
  sea, the ploughed fields and the village are bare.
- **To paint:** open `tools/bf1942-models/grass/bocage-grass-guide.png` (the
  minimap with the starter map over it in green) or the minimap itself,
  and paint on a layer at 2048 x 2048. Save that layer alone as an 8-bit
  RGB PNG over `maps/bocage/terrain/grass.png`. A reload shows it.
  - **One setting at a time:** in Photoshop or GIMP, pick one channel in the
    Channels panel and paint on it in grey, as on a grey map. Red for where
    and how much, green for height, blue for dryness.
  - **Or in colour:** red (255, 128, 0) is full grass as made; (255, 255, 0)
    full and tall; (128, 255, 0) sparse and tall; (255, 128, 255) full and
    dry; black none.
  - Keep green near 128 where you don't mean to change the height. Green 0
    is not "no grass"; it is short grass.

### The grids

Each kind is one `InstancedBufferGeometry` with no per-instance data: the
instance's index is its cell in a square grid of `side` x `side` cells,
`cell` m apart, centred on the eye's cell. The vertex shader:

1. turns the index into a world cell, and hashes that (so a tuft belongs to
   its place in the world, not to the grid);
2. leaves out a cell off the level, past the range, where the density map's
   value is under the cell's hash, under the water line (+0.15 m), or out of
   the view (its root projected, with a tuft's reach to spare);
3. stands the tuft on the ground as the engine has it (`heightfield.js`
   `engineSurface`: each 4 m cell two triangles, the diagonal by parity),
   reading the collider's own lattice as a float texture;
4. turns, sizes and tints it from the hash, and sways it.

A cell left out is collapsed to one point outside the view, so its triangles
never reach the rasteriser. Its vertices still run, which is why the tuft is
small (70 vertices).

| Setting | Near tufts | Far cards | Distant cards | Cells | Vertices a frame |
|---|---|---|---|---|---|
| Low | none | 1.0 m, to 40 m (fading from 28 m) | none | 6,724 | 26,896 |
| High | 0.34 m, to 16 m (handing over from 11 m) | 0.85 m, 11 to 65 m (handing over 11-16 m and 47-65 m) | 1.4 m, 1.3 x the size, 47 to 150 m, thinning to 35 % by 150 m, fading out from 120 m | 9,409 + 24,025 + 47,089 | 943,086 |

**The distant cards** (High, added 2026-12-03; the owner: "i also kinda wish
the 2D grass extended further out, but maybe less in amount as we go further
away"). A third grid, so one more draw call: the same cards, farther apart and
larger, fewer the farther out (`QUALITY[2].distant.thin`). Bocage's fog runs
50-350 m, so the cards stay visible until they end at 150 m. Most of the grid's
47,089 cells are behind the eye or past the range and collapse in the vertex
shader before any triangle is drawn. Without them the field ends about 65 m
out in a visible line; with them its texture runs up the slope to the crest.

**No pop, and nothing grows as you walk.** Two kinds of edge, done two ways:

- **The hand-over from tufts to cards (11-16 m on High) is a dissolve at full
  size**, a pixel at a time. Each pixel in the band is a tuft's or a card's,
  never both and never neither. The tufts' share is 1 at 11 m and 0 at 16 m,
  from the pixel's own distance to the eye. A tuft keeps a pixel where the
  screen's noise (interleaved gradient noise) is under that share, and a card
  keeps it where the noise is over it. Walking toward a field, the 3D blades
  come up through the cards already at their full height.
  - The first version shrank the tufts away across the band, and the cards
    too from the other side. The owner, 2026-12-03: "it looks like it's
    growing super fast when I'm walking in one direction", and "the 2D grass
    scales down when you walk too".
  - Measured over the same patch of ground with the switch made hard, cards
    and tufts average the same colour: (98, 102, 36) against (99, 104, 32)
    out of 255. So the band hides no step in brightness.
- **The hand-over from cards to distant cards (47-65 m) dissolves the same
  way.** The noise test is complementary for any two grids that share a band
  (`gDissolved`).
- **The last grid's edge (High's 120-150 m, Low's 28-40 m) thins out by
  shrinking**, and so does the distant cards' thinning with distance. A card
  grows while its hash is under the density times the fade, and shrinks to
  nothing as that product falls toward its hash. Out there, under the fog,
  it is a few pixels, and a dissolve would only be noise.

Sparse spots (low red) and short spots (low green) keep their tufts smaller,
a fixed property of that spot, not something that changes as you walk. Distances are from the eye in 3D, so an eye
high over the ground sees the grass thin out under it. Past 52 m above the ground
(a plane, a tower), none of the grids is drawn at all.

### The look

- **Colour from the ground.** At load, the terrain patches are drawn from above
  into a 1024 x 1024 texture with their own colour maps and nothing else (no
  fog, no light, no detail texture: the level's baked shading is in the colour
  map), 2 m a texel (`bakeGround`, 8-15 ms). A tuft takes that colour under
  it (80 %, times 1.15) mixed with a fixed green (20 %), times its blade's
  tone (green or dry, from Blender) and a root shade (45 % at the root to
  100 % at the tip). Each tuft is a little lighter or darker, greener or
  yellower (its hash).
- **Light and shadow from the fog chunk.** The grass's material has the
  page's fog and is bound to the Enhanced graphics lookups
  (`bindGfxMaterial`), so it darkens in the sun's realtime shadow and the
  hills' traced shadow as the ground does, and fogs as the ground does
  (height fog, ground fog, the guns' flash light: the same uniform objects the
  built-in materials share).
- **No shadow cast** (`userData.noCast`): thousands of thin blades in the sun's
  map would cost more than the rest of the level's casters.
- **Wind:** two sine waves and a slow gust over the world, the tip moving with
  the square of its height on the blade. A few instructions a vertex.
- **Cards:** one quad a tuft, facing the eye about its upright, leaning back
  from a high eye so it is never seen edge on. Alpha-tested at 0.5, read no
  coarser than mip 3 with the cut eased down the mips, so far cards neither
  thin to nothing nor fill to solid rectangles. The strips are mounds (dense
  and tall in the middle, thinning to the ends) so cards side by side never
  show a square outline. A card stops 3 % under its atlas cell's top: past
  that a blurred mip reads the dense foot of the cell above.

### Switches

- `?grass=0` off, `?grass=1` Low, `?grass=2` High, over the setting.
- `?scatter=0`: the grass without its flowers and rocks.
- `?grasstune`: the tuner panel (see "The tuner").
- OPTIONS > VIDEO > GRASS: Off / Low / High, live, kept with the other video
  settings (`bf42-mesh-video`).
- On 1942reforged.com a level with `live: false` grows no grass unless
  `?grass=` asks. A deploy made for other work ships `grass.js` and the maps
  (the deploy list traces the import and ships `maps/` whole), so this keeps
  the grass off the public site until the owner says.

## What it costs

`node tools/bf1942-models/bench_63.mjs --map bocage --runs 1 --params grass=<q>`,
interleaved (High, off; off, High; High, off), then one Low run and one
`--ab` run. 63 bots, 1920 x 1080, headless Chrome on the Metal GPU, the
owner's M1 Max, 60 s warm, 30 s measured, `seed=1`.

**The pose.** Bocage had none, and its fallback (the level's before-spawn
camera) is 22.5 m over the churchyard, where the near tufts are out of reach
and the cards nearly so: it would have measured almost no grass.
`POSES.bocage` is that camera at eye height, 1.8 m over the ground, looking the
same way, past the church over the river and the bridge (`bench-scenario.js`).

| | fps | frame ms (median) | frame ms p99 | JS ms a frame | GPU ms | draws | triangles |
|---|---|---|---|---|---|---|---|
| Off, 3 runs | 93.1 (90.4..94.3) | 10.2 (10.0..10.5) | 17.9..26.2 | 9.5 (9.3..9.9) | 14.1 (13.4..14.8) | 243..352 | 438 k |
| High, 3 runs | 94.2 (85.8..98.8) | 10.1 (9.7..11.1) | 17.8..28.3 | 9.4 (9.0..10.4) | 15.2 (14.8..15.7) | 232..349 | 878 k |
| Low, 1 run | 93.7 | 10.2 | 26.3 | 9.5 | 14.6 | 354 | 458 k |

- **The frame does not move.** The runs differ by more between themselves (a
  fight is not the same twice) than High does from off.
- **In one fight** (`--ab`, the `grass` toggle, five off/on pairs of 1.4 s):
  the frame with grass off minus with it on was -0.2 ms (spread -0.3..0), so
  drawing it costs about 0.2 ms; "nothing switched" reads -0.7..+0.2. Draw calls with the
  grass drawn 181.5, without 178.4 (`drawsBy` shows `grass 2` on High, 1 on
  Low).
- **The GPU:** about +1.1 ms on High, +0.5 ms on Low. On this machine the GPU
  has room (the frame waits on the CPU); a weaker GPU is where High would
  show, and Low or Off is the answer there.
- **The triangle count is counted, not drawn:** `renderer.info` counts every
  instance's triangles, 42 x 9,409 + 2 x 24,025 = 443 k on High, whether or
  not the cell grows. Most are collapsed to a point in the vertex shader and
  never rasterised.
- **The CPU's share** is `updateGrass`: the eye's ground height (one bilinear
  read) and two uniforms a grid. The ground colour bake runs once a level,
  8-15 ms during the load.

## Checked

- `renderer.info.programs`: no program failed (105 programs), Bocage with
  `?shots`, the grass drawing.
- Looked at on Bocage at eye height (muted, no bots): an open field, the
  churchyard looking over the river and the stone bridge, from the level's
  own before-spawn camera 22 m up. The church wall stops the grass, the
  roads are bare, the transition from tufts to cards and the cards' far edge
  show no line or pop. Two faults found that way and fixed: whole cards
  passing the alpha test at deep mips (solid pale rectangles), and a strip
  along the top of some cards (the atlas cell above bleeding in).
- `tests/test_grass.py` (7 tests, one of them that the hand-over dissolves).
- After the dissolve and the distant cards: 103 programs, none failed, and
  3 grass draws on High.

Not looked at: running through it, a tank driving through it, prone in it,
other times of day; Low on screen; a machine other than the owner's.

### Again, after the dissolve and the distant cards (2026-12-03, late)

Same pose and settings, one run each.

| | fps | frame ms (median) | frame ms p99 | JS ms a frame | draws | triangles |
|---|---|---|---|---|---|---|
| High (three grids) | 89.9 | 10.7 | 26.7 | 10.0 | 343 | 979 k |
| Off | 89.7 | 10.7 | 27.3 | 10.0 | 300 | 434 k |

- **In one fight** (`--ab`): grass off minus on was -0.4 ms (spread -0.6..+0.8),
  with "nothing switched" at 0 (-0.4..+1.5). That is inside the noise.
- **The dissolve on its own** (an A/B run before the distant cards) read
  -0.8 ms (-1.4..+0.1). The pane's GPU timer, at the same pose with no bots and
  sampled in turns, put the dissolve level with the old shrink: 10.5 and
  11.5 ms against 11.3 and 11.7 ms, with grass off at 9.3 and 10.5 ms. So the
  discard in the near tufts' shader adds no measurable GPU time.

## Flowers and rocks (2026-12-04)

The owner: "what can be in the third channel to spice things up? small rocks?
shrubs?", then "do flowers and rocks, can you make some low impact flowers and
rocks? I have blender".

- **A second map beside the grass's,** `maps/<level>/terrain/scatter.png`, the
  same size and way up: **red rocks, green kept for shrubs (none yet), blue
  flowers**, each read on its own. A value times `ROCK_SHARE` (0.35) is the
  chance a 2 m rock cell holds a stone, times `FLOWER_SHARE` (0.5) the chance a
  0.6 m flower cell holds a flower.
- **The starter one** (`make_grass_maps.py` `paint_scatter`, from the same soft
  masks as the grass's height and dryness): rocks along the field edges
  (cleared off the fields onto the hedgerow lines), the road verges, loose
  patches on the wild hills and a few anywhere (`ROCKS`); flowers in meadow
  patches where the grass is thick, the verges and a thin spread on the wild
  ground (`FLOWERS`). None on a road (and a metre off it), under water or in a
  building's footprint; flowers only where grass grows.
- **Made in Blender** (`grass/make_scatter_blender.py`): three low stones
  (icospheres of 42 vertices pushed about by a clouds texture, squashed, flat
  underneath, `rocks.json`), one flower (a thin stem and a five-lobed head of
  14 vertices in all, `flower.json`) and the stone texture (256 x 256, grey
  with pits, grains and lichen; `stone_raw.png` beside the script, made into
  `_shared/grass/stone.jpg`, 8.5 KB, by `make_grass_maps.py`).
- **Drawn like the grass:** one instanced grid each, the cell's world hash
  deciding everything, no CPU work but the grid's base and the clock.
  - **Flowers (High):** 0.6 m cells out to 24 m, dissolving out over the
    last 6 m. Four kinds by 16 m patch (daisy, buttercup, poppy, cornflower;
    daisies and buttercups most often), most of a patch one kind. The head
    faces up, turned part of the way to the eye so it is never edge on, and is
    larger than life (5-8 cm): a real one is a pixel or two from eye height.
    The stem is as tall as the grass map's green says, so a tall verge does not
    bury them. Flat colours under the page's light and shadow, like the tufts.
  - **Specks:** past the flower grid, the grass cards carry dots of the
    patch's colour (a grid fixed to the card, so they do not crawl), fading in
    over the flowers' last 6 m and out by 62 m. On Low, with no flower grid,
    the specks start at the eye.
  - **Rocks (High to 45 m, Low to 30 m):** 2 m cells; the three stones are
    one mesh, and a vertex of a stone the cell did not pick leaves before any
    texture is read. 0.3-0.9 m across (larger where the map says more), now
    and then a low boulder; random turn and tilt; sunk to the lowest ground
    under it and a little more, so the downhill side does not float. Faceted
    (the normal from the screen derivatives), the stone texture laid on from
    the facet's main axis, lit by the level's sun (the lighting chain's when
    it is on), a quarter toward the ground's colour. They dissolve out at
    their range. **No collider** and no shadow cast (placed in the shader: a
    stock depth pass would put every stone at the origin), so they stay
    below the knee.
- **Switches:** `?scatter=0` the grass without them. The public site shows
  them only once `LEVELS.<level>.scatterLive` is true (or `?grass=` is set):
  a deploy for other work ships `grass.js` and Bocage is `live`.

### What they cost

- **Two more draw calls on High (flowers, rocks), one on Low (rocks).** The
  CPU's share is the same as the grass's: each grid's base and the clock.
- **The GPU, in place:** on the flower-thick hillside at (1647, -1590), High,
  the two grids drawn and hidden in turns (median of five readings each, three
  pairs): 10.2, 9.9 and 8.0 ms drawn against 10.5, 9.9 and 9.1 ms hidden. Too
  little to measure next to the run-to-run spread. The grids are 6,724 flower
  cells (14 vertices) and 2,209 rock cells (126 vertices, two thirds of them
  leaving at the stone pick before any texture read).
- **The 63-bot run** (`bench_63.mjs --map bocage --runs 1`, `grass=2` against
  `grass=2&scatter=0`) read 86.7 against 96.9 fps, but its two fights differed
  (345 against 288 draws a frame, where the flowers and rocks add two), so it
  says nothing about them either way. The in-place reading above is the one
  to trust.
- **Bytes:** `scatter.png` 2.3 MB,
  `stone.jpg` 8.5 KB, `rocks.json` 5 KB, `flower.json` 0.4 KB.
- **Checked:** High and Low on Bocage, muted, no failed programs
  (`renderer.info.programs`); `test_grass` (10 tests) passes; the selected
  tool tests fail only where they did before (`test_level_art`,
  `test_video_settings`, `test_viewmodel_level_skin`, `test_zoom_wire`).

## Iwo Jima, and grass on slopes (2026-12-04)

The owner: "test the vegetation maps on Iwo Jima ... we should probably not
paint grass on too steep hills right?" Right: past about 35 degrees soil does
not hold (scree and bare rock), and in the engine a far card's flat bottom
floats on the downhill side. Local only (`live: false`, `scatterLive: false`).

- **Why Bocage's way does not work there.** Iwo Jima's material map is 93 %
  "wet sand", so it says nothing about where grass grows. Its maps are painted
  instead from the ground's own colour (the 16 `TxCCxRR` colour tiles, 8 px a
  metre over the island, assembled at 1 px a metre; each tile is upside down
  against the minimap, checked by laying the bunkers' outlines on it), its
  height above the sea and its slope: `make_grass_maps.py` `COLOUR_LEVELS`,
  `make_from_colour`.
  - Amount: 0.35 on any land, up to 1.0 where green's share of the colour is
    highest (the north plateau, the airfield). Share, not brightness: the
    tiles have the lighting baked in, and the darkest ground is the shaded
    terrace faces.
  - None on the beach: it comes in from 2.5 to 9 m above the water.
  - **Slope:** full up to 24 degrees, none past 34. None in a bunker's
    outline (bunkers, pillboxes and the factory are added to the building
    list for this level only, so Bocage's map does not change).
  - Height: shorter (0.42) and shorter again on a slope; drier (0.42 plus
    noise).
  - **Rocks where the grass gives out:** most on 24 to 46 degrees, thinner on
    the cliffs past 46 (a stone sunk to its lowest ground sample is nearly
    buried there), a few on the bare ash and round the bunkers. Almost no
    flowers (a battlefield in 1945).
  - Look in `LEVELS`: olive `colour`, `ground` 0.55, `height` 0.9.
- **Checked in game** (muted, two views): Suribachi's flank from the neck
  and a terrace face on the north side. The steep faces are bare with stones,
  grass starts at their foot, the beaches are bare. No failed programs (116).
  `test_grass` checks that no steep pixel has grass and that steep ground has
  more rocks.

**Roads, the airstrip, the bases (2026-12-04, the owner: "you might have
forgotten to remove the masks from roads, bases, flight strips").** The
material map's 93 % "wet sand" turned out to be the sea floor; on the island
it marks the made ground after all: "dry dirt" is every road, the airstrip
and the base yards, "rock" the slopes, "gravel" the plateau, "dry sand" the
beaches, "dry grass" a few patches. The profile's `ground` now reads it: dry
dirt and dry sand grow nothing (no grass, rocks or flowers, 1.5 m round
it), rock a third of the grass and more stones, dry grass a quarter more.
And every vehicle and gun spawn and every flag stands in a clearing (`clear`:
no grass within 3 m, full again by 7 m, no rocks or flowers within 7 m), so
the guns, nests and parked planes are not in tall grass. Light lines in the
colour were tried for the narrowest trails and left out: too noisy. Checked
in game: the planes stand on the bare strip, the road beside it is clear.

Rebuild: `python3 tools/bf1942-models/grass/make_grass_maps.py --level iwo_jima`
(writes the level's `grass.png`, `scatter.png` and
`grass/iwo_jima-grass-guide.png`; it no longer rewrites the shared `cards.png` and
`stone.jpg` unless the level is Bocage or `--cards`).

**Published (2026-12-04)** at the owner's word ("beatutiful work dude,
publish it") with their tuned look: `colour [0.147, 0.165, 0.004]`, `ground`
0.55, `gain` 1, `height` 1.25, `variation` 0.8, `width` 1.5, `amount` 2, `dry`
1; `live` and `scatterLive` true, `test_grass` expects {bocage, iwo_jima}.
Deploy version ed52e654. Six files differed from the live site before it (all
this work: `grass.js`, `grass-tuner.js`, `map.html`'s tuner hook, Iwo Jima's
two maps, and `_headers`, which is never served); eight grass files checked
live with shasum, all the same. On 1942reforged.com Iwo Jima binds all five
grids with the owner's look, no failed programs, and the tuner does not open.

## The tuner (`?grasstune`, 2026-12-04)

The owner asked for "a grass tuner url where I can adjust some parameters",
per map, with painting left to Photoshop. `map.html?map=<level>&grasstune`
opens `grass-tuner.js`, a panel over the game:

- **Grass on this map:** off on a level that has grass; on a level without a
  painted map, on grows grass everywhere above the water on a plain map (to
  try a look before painting one).
- **Setting:** Off / Low / High.
- **Type:** a preset look: green meadow (Bocage), lush and tall, dry scrub,
  volcanic ash (Iwo Jima), desert tufts, steppe, winter dead grass. Each slider
  is free after it.
- **Sliders:** amount (scales the map's red), height, dryness (added to the
  map's blue), the ground's colour against the grass's own, brightness, the
  grass colour; rocks, rock brightness and flowers where the level has a
  scatter map.
- **How far (m):** tufts, cards, distant cards, rocks, flowers.
- **Copy settings:** the level's `LEVELS` line as it stands, to paste back,
  which makes it everyone's. **Reset this map** drops the overrides.

Every change is live (uniforms, or the grids rebuilt for a range) and kept in
this browser's localStorage (`bf1942.grassTune.v1`) per level. The public
site never reads it (`lookOf`), so a tuned look reaches players only once its
line is in `grass.js`. `LEVELS` takes the new keys too: `amount`, `dry`,
`rocks`, `flowers`, `rockGain`, `ranges`.

Checked: Iwo Jima (sliders live, ranges rebuilt, copy text, reset) and Kursk
(no map: switched on, steppe type); no failed programs.

**Height variation and width (2026-12-04, the owner's ask after tuning Iwo
Jima).** Height is now the average: `variation` is how far a tuft strays
from it either way (0.2 as made: tufts 0.8 to 1.2 times, cards three quarters
of that, so Bocage is unchanged), `width` scales the blades' width so tall
grass grows wider rather than stretched. Both are sliders and `LEVELS` keys.
Iwo Jima takes the owner's copied line plus `variation: 0.45, width: 1.5`.

## Painting references (2026-12-05)

The owner asked for every map's ground "exported to files we can use as
references when painting", to plan grass, debris, rocks and (on Berlin)
rubble for every level. `tools/bf1942-models/grass/make_paint_refs.py`
writes them for all 36 levels (21 vanilla, 6 Road to Rome, 9 Secret Weapons)
to `tools/bf1942-models/out/paint-refs/<level>/` (`xpack1/`, `xpack2/` for
the expansions; 249 MB, git-ignored; rerun it to make them again, about ten
minutes for all, or name levels to make a few).

Every image is one pixel a metre and lies pixel for pixel on the level's
`grass.png` and `scatter.png` (row 0 the top edge, z = -worldSize; column 0
x = 0). In Photoshop, File > Scripts > Load Files into Stack, tick the ones
wanted, and paint the density map on a new layer above them:

| File | What |
|---|---|
| `colour.jpg` | the ground as the level paints it (its colour tiles; the minimap where no tile lies) |
| `ground-types.png` | the material map, one flat colour a type; `legend.txt` names them with their share of the land |
| `slope-bands.png` | green under 24 degrees, yellow 24 to 34 (grass thins), red over 34 (rock, none), black water |
| `slope.png`, `height.png`, `water.png` | slope grey to 60 degrees, height 16-bit over the level's range, white under water |
| `objects.png` | transparent: buildings red, other objects orange, trees green, spawns yellow, flag radius cyan, play area white outline |
| `minimap.png` | the in-game map where it lies (by its `worldToImage`; Berlin's covers only the play area) |
| `grass.png`, `scatter.png` | the painted maps where the level has them (Bocage, Iwo Jima), else `grass-blank.png` to start from |
| `level.json` | the numbers: size, tile cover, height range, steep share, ground types, counts |

**Which way up the tiles go.** Each colour tile is upside down against the
world (settled on Iwo Jima with the bunkers). The exporter scores both ways
by how well the colour's fine detail follows the terrain's (banks, ridges,
craters) and keeps the better; every level kept the flip. Where the scores
are both near zero (flat or built-over levels: Battle of Britain, Battleaxe,
Stalingrad, Telemark, Market Garden) it was checked by eye: roads, rivers
and streets lie under their objects. The minimap was tried first and was too
coarse to tell.

**Where the tiles stop.** Most levels are tiled edge to edge. On the others
the tiles cover the play area and the rest is the minimap, or black where
neither reaches: Berlin 6 %, Midway 6 %, Tobruk 19 %, the island and beach
levels 25 % (Iwo Jima, Wake, Omaha, Coral Sea, Guadalcanal). Grass is only
worth painting inside the play area anyway.

## Every level painted (starter maps, 2026-12-05)

The owner: "start painting maps, start from the first and go downwards ...
roads and bases should be empty, but maps like Berlin think rubble along
buildings, not in the middle of the road. never put anything in water. I can
do detailing afterwards". `tools/bf1942-models/grass/paint_levels.py` paints
a starter `grass.png` and `scatter.png` for each of the other 34 levels (all
but Bocage and Iwo Jima, which are published and keep theirs), into the
level's `terrain/` folder and into its painting references, so the work
files stack with the other layers in Photoshop.

Each level has a climate (`CLIMATE_OF`), which sets how much grass, where it
gives out on slopes, how tall and dry, flowers or none, and the tuner preset
its `LEVELS` line starts from:

| Climate | Levels |
|---|---|
| desert (sparse dry tufts, stones on every ridge) | Aberdeen, Battleaxe, El Alamein, Gazala, Tobruk, Raid on Agheila |
| tropical (lush) | Coral Sea, Guadalcanal, Philippines, Midway, Wake |
| winter (only on warm ground: heather and dead grass, not snow) | Bulge, Eagle's Nest, Hellendoorn, Telemark |
| urban (little grass, rubble along every wall) | Berlin, Stalingrad |
| dry Mediterranean / steppe | Husky, Salerno, Cassino, Gothic Line, Anzio, Santo Croce, Kursk |
| green | the rest: Battle of Britain, Kharkov, Caen, Market Garden, Omaha, Baytown, Essen, Kbely, Mimoyecques, Peenemunde |

What every map keeps clear:

- **Roads:** the material map's road types, plus roads and tracks found in
  the colour tiles where the material map has none (thin, long, lighter and
  less green than the ground round them: Kursk's tracks, Stalingrad's
  streets), padded 2 m. Beaches (wet sand) too.
- **Water:** nothing under the water line + 0.3 m or on the water type,
  padded 1 m: no grass, rocks or flowers. Checked on every level (0 pixels).
- **Bases:** every flag 10 m clear (16 m back to full), a main base's flag
  22 m (32 m), every vehicle and gun spawn 7 m (11 m); buildings 1 m.

**Rubble** is the scatter map's red along the walls: a 4 m band, patchy,
strongest on Berlin and Stalingrad, then Caen, Essen, Cassino and Market
Garden, a little on every map. On a road it stays within 2.5 m of a wall,
so the street's middle is clear. In the game it draws as the stones for
now; a rubble model (bricks, beams) for the urban maps is the next step.

**Live?** None. Every new `LEVELS` line says `live: false` and
`scatterLive: false`, so they grow in the local tree (and in the tuner,
`map.html?map=<level>&grasstune`) and never on 1942reforged.com until the
owner says so. The expansions' levels are keyed by their bare name (the
page loads them from `maps/mods/xpackN`); the grass's shared files are read
from the vanilla `maps/_shared/grass` for them.

Known gaps for the owner's touch-up: thin desert tracks the colour does not
show (Tobruk), snow roads on winter levels (bare anyway, as grass grows only
on warm ground), and paths through a town on levels whose streets are dark.

## More detail, and rubble pieces (2026-12-05, later)

The owner: "make more details, continue the work", then "make like 10 or
something objects for rubble we can use around destroyed buildings like in
stalingrad, kharkiv and Berlin, rubble need textures, make it random so it's
not the same object multiple times right beside eachother, rubble as in
concrete, bricks, etc."

**Detail on every starter map** (`paint_levels.py`, all 34 repainted; still 0
pixels of anything in water on every level):

- **Verges:** the 2 to 8 m strip beside a road: taller grass, flowers, a few
  stones pushed off the road (in the desert more grass there: what runs off a
  track grows).
- **Trees:** taller grass and a few stones under each placed tree (7 m).
- **Banks:** grass thins to nothing at the water's edge and grows greener and
  taller up to 6 m above it (not in the desert or snow).
- **Field edges:** where two ground types meet: stones, flowers.
- **Trampled:** shorter grass for 15 m past every flag and spawn clearing.
- **Shrubs (plan):** scatter GREEN now holds where shrubs would go (field
  edges, verges, under trees, banks, weeds up the walls in a ruin). The game
  does not draw it yet; it is there to paint over and to plan a shrub grid.
- Desert tracks: tried, not found reliably from the colour (ridge shadows
  read as tracks); left for the owner.

**Rubble pieces.** `grass/make_rubble_blender.py` (Blender, `-b -P`) models
ten pieces, low poly with flat facets (476 triangles in all). Reworked the
same day at the owner's word ("the rubble should be smaller items, not too
large chunks ... small enough for it to be natural to walk over and lay down
around without the camera clipping through them"): every piece is ankle high
at most (`MAX_HIGH` 0.15 m) and about half a metre across (`MAX_WIDE`
0.65 m), the page's size jitter at most 1.1 times on top. The ten: two or
three mortared bricks, loose bricks flat on the ground, a flat concrete shard
with a rebar stub, fist-sized concrete lumps, half bricks and brick crumbs,
plaster shards, a charred floorboard, a bent rebar with two crumbs, roof-tile
shards, a low spill of brick dust with a brick in it. (The first set, a
standing wall stub, a 1.9 m beam, a 1.3 m slab and a lintel, was too big.) Each face is textured from an atlas
it paints (`rubble.jpg`, 1024 x 512: brick, old sooty brick, concrete,
plaster flaking to brick, charred wood, rusty iron, brick dust, roof tile),
laid on the face's own plane so a brick course runs level. `rubble-pieces.png`
beside the script is the ten in a row, rendered.

In the game (`grass.js`, the rubble grid): a 0.9 m grid out to 32 m (Low
1.0 m, 22 m), the chance a cell holds a piece from the level's `rubble.png`
(the band along the walls, written for Berlin, Stalingrad, Kharkov, Caen,
Essen, Cassino and Market Garden). **Never the same piece side by side:** a
cell's piece is (3 x + z) mod 10 by its grid position, so no neighbour, edge
or corner, holds the same one, and each cell turns, tilts and sizes
its piece by its own hash. Each piece is its own draw over only the cells
that pick it, so the vertex work is a tenth of one draw holding all ten (about
850,000 vertices a frame at High). Each vertex sits on the ground under it;
the piece takes the ground's light like the stones. No collider, as the
stones. `LEVELS` key `rubbleMap`, tuner slider and range "Rubble" (the
look's `rubble` scales the share).

Checked on Berlin: the three files load, 5,920 rubble cells, no failed
programs; small brick bits, tiles and lumps along the walls and over the
yard, ankle high from a standing eye. Note: the big angled shards and mounds
in Berlin's yards are the level's own rubble objects, not these. 16 grass tests pass (one new: ten pieces, the atlas, the pick never
alike side by side, every named rubble map, none in water).

## What the owner can decide

1. **The painted map.** The starter one is a guess from the material map.
   Paint over it: red for where and how much, green for height, blue for dry
   (see "To paint").
2. **The look.** Height (now about 0.3 to 0.6 m), how green against how much of the
   ground's own colour, how dense up close, how far the cards go. Each is one
   number in `LEVELS` or `QUALITY`.
3. **Default on or off.** It is on (High) in the local tree.
4. **Gameplay.** Grass this tall hides a prone soldier's body from a human
   player but not from the bots, who see through it. Shorter grass, or none
   where the fighting is, keeps that fair.
5. **Flowers and rocks:** how many (`ROCKS`, `FLOWERS` in
   `make_grass_maps.py`, or paint `scatter.png`), the kinds' colours and
   size (`fPetal`, `head` in `grass.js`), and when to publish them
   (done for Bocage, 2026-12-04). Tall grass hides most stones in a field; the edges
   and the hills show them. The stones look like cover but are not: no collider,
   so bullets and bodies pass through them, and the bots do not know they
   are there.
6. **Publishing.** Done for Bocage, 2026-12-03. A new level needs its own
   `grass.png`, its line in `LEVELS` with `live: true`, and its name in
   `test_grass.py`'s live set.

## Ideas not done

- Bending away from soldiers and vehicles walking through it (a few positions
  as uniforms; cheap, but the near tufts' look first).
- Shrubs in the scatter map's green (a third scatter grid, Blender-made).
- Grass pressed down round a stone (the rocks hide in tall grass).
- A Medium step between Low and High.
- Grass on other levels: a level needs only its line in `LEVELS` and its map
  (`make_grass_maps.py --level <name>` writes a starter one; a level whose
  material map is one ground all over needs a `COLOUR_LEVELS` profile, as
  Iwo Jima has).
- A slope limit on Bocage's starter map too (its hills are gentle; not
  needed yet).

## Rubble fixes: lighting, brick faces, normals, more debris (2026-12-05, later)

The owner: "some weird shadow/lighting bug with the rock in Berlin, and many
of the bricks are wrongly directed texture based on the brick. Should be more
debris, less rocks in Berlin tho. Please use more time on the debris
objects, also some of them had flipped normals".

- **The speckled stone.** Berlin's ruins, rubble mounds and city blocks are
  placed meshes over the heightfield. A stone or piece on the heightfield
  under or inside one is shadowed by that mesh at nearly its own depth, and
  speckles. `paint_levels.py` now keeps everything (grass, stones, flowers,
  shrubs, rubble) off where any placed object meets the ground: each
  triangle of its meshes whose lowest corner is within 1 m of the ground,
  drawn from above, grown 0.4 m (`ground_footprint`, `OBJECT_PAD_M`). A
  mesh's box was tried first and also covered the streets and yards of a
  block; the triangles do not. Roofs and bridge decks are not on the ground
  and do not count. All 34 starter levels repainted.
- **Flipped normals.** Two causes: the box builder's faces were wound both
  ways, and the page mirrored half the pieces (`p.z = -p.z`), which turns
  every face inside out with front faces only drawn. Each part's faces are
  now wound outward in Blender (`recalc_face_normals`), the export asserts it
  per piece, and the mirror is gone (the turn, tilt and size jitter still
  keep neighbours apart). A test checks both.
- **Brick faces.** The texture was laid from the piece's world axes after it
  was turned, and loose bricks used the mortared wall tile, so a joint ran
  across a single brick. Each part (a brick, a lump, a shard) is now made in
  its own frame and its faces textured there before it is turned, so a
  brick's grain runs along the brick however it lies. Two brick tiles:
  `brickwork` (mortared courses, for the broken wall corner, its joints
  lined up with the corner's edges) and `brick` (one brick's body, no mortar,
  a few pits and crumbs of mortar, for loose bricks, half bricks and crumbs).
- **More work on the pieces:** corners chipped off the bricks, half bricks,
  concrete lumps cut on more planes with rebar stubs, a floor shard with its
  rebar out of the break, plaster shards with broken edges, roof tiles in a
  slid fan, a splintered floorboard with a splinter, a bent rebar with
  crumbs, a dust spill with a half brick and crumbs in it, a two-course
  corner of brickwork. Straighter wood grain. 644 triangles in all, still
  ankle high and half a metre across at most. `rubble-pieces.png` redone.
- **More debris, fewer stones on bombed levels** (Berlin, Stalingrad,
  Kharkov, Caen, Essen, Cassino): the debris band along walls is wider (6 m,
  softened 3 m), placed ruins and rubble mounds count as walls for it, and a
  thin spread (half strength, patchy) reaches 10 to 22 m from any wall, never
  out in a road. The stones there are a third of what they were and none
  are added along the walls. Berlin's town: debris on 24 % of the ground,
  stones under 0.01 on average. Much of Berlin's town floor is the city blocks' own pavement
  mesh, which stays empty: anything on the heightfield there would be
  buried.

Checked on Berlin: no failed programs; loose bricks and tiles lie flat and
lit on the street, no speckle at the old spot.

## Denser rubble, gravel and cement blocks, weathered (2026-12-05, later)

The owner, with a shot of a Berlin street: "I think we can have way more
density, and I think you need to make more rubble items, take inspiration
from the detailed ground texture on Berlin, tons of small stones, that's ok,
just not big stones. WE need more rubble, small stones/gravel and bricks,
broken cement blocks etc"; then "make the texture files on the
rubble/debris feel more weathered, they are too clean, like the bricks need
an extra layer of dust, dirt and the hard stuff people take over bricks to
get a smoother wall".

- **Sixteen pieces** (was ten). New: a patch of grit (16 small stones and
  chips), brick crumbs round a half brick, a hollow cement block broken
  across its cores (two shells and a web, chips round it), two sharp cement
  chunks in grit, a mixed spill (half brick, concrete lump, plaster shard,
  grit), two bricks one on the other in grit. The old ones got grit too
  where it fits, and the dust spill, which read as a flat grey disc, is now
  roof-tile shards in a drift of grit. Small stones are a five-sided foot
  and a tilted top, 2 to 4.5 cm, no bottom.
- **Leaner vertices:** each face's corners are stored once (a face is flat
  and textured on its own plane), so a box is 24 vertices, not 36. 3,336
  vertices, 1,784 triangles in all.
- **Weathered textures:** every atlas tile gets a film of grey dust settled
  thicker in patches, dark grime in blotches and specks; the bricks, the
  brickwork and the roof tiles keep patches of old lime render and mortar
  stuck on, rough edged. In the game each piece also takes more of the
  ground's colour and is a little darker.
- **Density:** the grid is finer (0.7 m cells at High, 0.9 at Low) and a
  cell holds a piece at 0.95 times the map (was 0.7). Range 26 m at High
  (was 32: grit is not seen further) and 18 at Low. The pick is now
  (3 x + z) mod 16, still never the same piece side by side.
- **Paint:** the patchy spread reaches 12 to 26 m from any wall at 0.8
  strength. Roads take a thinner layer (0.45) out to 4 to 8 m from a wall,
  so a narrow street is strewn and a wide one keeps a clear middle. Ruins
  and rubble mounds are masked by their real shape from above, not their
  box (a Berlin mound's box is about 300 m2 and covered the street round
  it), and a placed mesh lying flush with the ground (within 0.12 m, a
  pavement) no longer masks it. Berlin's town: debris on 34 % of the ground.

## Drawn ground matches the walked ground; planks (2026-12-05, later)

The owner: "in berlin, probably more maps, the colision map and terrain mesh
is different sometimes ... meaning the rubble is floating sometimes, same
with bots and players, look at my shadow, it's floating, can this be fixed?
also add more broken up planks on these city maps ... Use this texture on
all the planks you make" (a seamless board texture).

- **Why the ground floated.** The engine splits each 4 m terrain cell into
  two triangles along a diagonal chosen by the cell's parity (TERR-16,
  `Heightfield.engineSurface`); the soldier, the bots and the rubble all
  stand on that. The exported terrain tiles split every cell the same way,
  so on half the cells the drawn slope and the walked one differed by up to
  half the cell's twist: most of a metre on a rubble slope. Every level had
  it, not only Berlin.
- **The fix** (`heightfield.js` `engineDiagonals`, called from
  `level-load.js` after the collider and the optional HD rebuild): each
  drawn cell's two triangles are re-split as the engine splits them, the
  vertices untouched, the winding kept; the edge copies share the geometry.
  Checked in Berlin: every one of 4,096 odd cells now on the engine's
  diagonal. Against the page's height lookup, half of 4,000 sampled points
  match exactly and 90 % are within 1.5 cm (that lookup blends the four
  corners where the walking soldier uses the triangle; the river's water
  surface makes the far tail). Kharkov loads and draws without errors.
  `?terrainhd=1` (opt-in) goes through the same pass but was not tried.
- **Planks.** The owner's texture (`grass/planks.jpg`) replaces the charred
  wood tile. Its seams are found at build time (`wood_boards`: 13 seams, a
  board every 20.2 px), the tile scaled so a board is 12 cm, and every
  plank laid on one board, so no seam runs down a plank and the grain runs
  along it. Plank ends break in uneven splinters (`board()`). Three new
  pieces: two broken boards one across the other, a broken board with a
  brick and crumbs on it, a board snapped in two with splinters at the
  snap; the old floorboard and splinter remade the same way. Nineteen
  pieces, 4,434 vertices; a plank is in about one cell in five.
  `grass/rubble-planks.png` is a close look at the four.

## Ground blur (2026-12-05, later)

The owner asked whether a low, blurred colour map from the terrain textures
could colour the grass, with a parameter for how much it blends. That is how
the grass already works: once a level `bakeGround` draws every terrain
tile's colour map from above into a 1024 px texture (2 m a texel on a 2 km
level, mipmapped), each tuft takes the colour under it, and the tuner's
"Ground colour" (look `ground`, 0 to 1) is the blend. What it lacked was the
blur: tuner "Ground blur" (look `blur`, 0 to 4, default 0 so nothing
published changes) reads a softer mip of the same bake, each step twice the
metres (1: 4 m, 2: 8 m on a 2 km level). It costs nothing measurable: the
same one texture read per tuft, at a coarser level. It also softens the
ground colour the stones, flowers and rubble take.

## Grass coloured from each level's ground (2026-12-05, later)

The owner: "go through the maps using the grasstuner and try to get the
grass more closely resembling the ground texture so the grass looks less out
of place, more inegrated".

`grass/tune_grass_looks.py` (run it again with `--write` after repainting a
level or changing the reference) does it from measurements rather than by
eye, one level at a time:

- It models the grass's colour as the shader makes it (the ground blend,
  brightness and dryness) over the ground colour under the grass, from the
  level's colour tiles, weighted by the painted grass amount.
- Bocage, the level the owner tuned and published, is the reference: its
  grass comes out 1.87 times as bright as its ground.
- Every other level's grass colour is set to its own ground's hue (a little
  greener on green and tropical levels, a touch on urban and dry ones, none
  on desert ones), scaled so its grass is 1.87 times as bright as its ground
  too. Ground blend 0.8 and brightness 1.15 as Bocage, blur 1.
- On bright sand the colour is scaled down as a whole, keeping its hue
  (Aberdeen, El Alamein, Tobruk, Midway reach 0.8 of the brightness).
- Left alone: Bocage and Iwo Jima (the owner's own tuning) and the snow
  levels (Battle of the Bulge, Eagle's Nest, Hellendoorn, Telemark), whose
  dead grass grows on bare patches while the ground measured is mostly snow.

What it found: the grass was two to three times too bright for its ground
on Santo Croce, Anzio, Cassino, Berlin, Kursk and Salerno, and greener than
the ground on the Pacific levels. 30 levels written. A first try matched
Bocage channel by channel; its ground is so dark and short of blue that it
turned other levels' grass blue, so the hue now comes from each level's own
ground and only the brightness from Bocage.

Checked in the game: Santo Croce (bright yellow-green grass before, olive
taking the ground's colour after) and El Alamein (tufts the sand's colour).
The rest are the measurement's; the tuner adjusts any of them.

## Published on every level (2026-12-05)

The owner: "upload the grass changes, this is amazing work". Every level in
`LEVELS` now has `live: true` and `scatterLive: true`. `test_grass` expects all
of them. The flower check stays on Bocage and Iwo Jima, because the desert and
snow maps have no flowers by design. Deploy a916ad20 uploaded 81 files: the grass, scatter and
rubble maps, the rubble model, `grass.js`, `grass-tuner.js`, `heightfield.js`
(the engine's terrain diagonals) and `level-load.js`. All 81 match live by
sha256. Nothing else differed from the live site.
