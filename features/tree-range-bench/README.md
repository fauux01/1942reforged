# Tree range bench

Local mod. How far out a placed tree is drawn as a real 3D tree before it
fades into its flat card. The engine swaps at each template's
`billboardDistance` (50 m for 96 of the 97 vanilla tree templates), scaled by
GRAPHICS QUALITY (VID-1). This viewer already drew them 2.5x further out
(`TREE_RANGE` in `viewer-4x/tree-foliage.js`). The swap is a fade over a
band, which on High ran from 94 m to 125 m at 2.5x.

## What changed

`TREE_RANGE` is now 6: real trees to 225 m, the fade from 225 m to 375 m. On
most levels that band sits in or past the fog, so the cards are rarely seen.
`?treerange=<n>` overrides it for a bench or a comparison. The quality
setting's scale still multiplies it.

## Method

The bench scenario in the Browser pane on an M-series Mac, `grass=2`,
`seed=1`, `benchwarm` 10-12 s, `benchsecs` 12 s. Bocage has only 102 tree
meshes (its hedges are not trees) and at most about 10 in the changed band
from any view, so it cannot show the cost. The test level is Kursk, the
densest vanilla level (1,331 placed trees; Battle of the Bulge has 1,039).
The pose came from a search over the level for the view with the most trees
between 94 m and 250 m: `benchcam=635.6,81.5,-808.4,3.142,0`, the edge of a
forest. "3D trees" is the count drawing geometry at the end of the run.

## Results

| Range | dpr | Bots | Renderer | fps | 1 % low | median ms | p90 ms | JS ms | tris | draws | 3D trees |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 2.5 | 3 | 0 | WebGL | 38.49 | 28.9 | 25.0 | 32.3 | 5.8 | 2.23 M | 156 | 114 |
| 4 | 3 | 0 | WebGL | 37.44 | 29.1 | 25.1 | 33.2 | 6.6 | 2.36 M | 262 | 325 |
| 6 | 3 | 0 | WebGL | 38.54 | 28.7 | 25.0 | 32.9 | 5.5 | 2.65 M | 161 | 586 |
| 2.5 | 3 | 63 | WebGL | 38.56 | 14.6 | 25.0 | 32.0 | 9.9 | 2.23 M | 171 | 114 |
| 6 | 3 | 63 | WebGL | 38.51 | 27.9 | 25.0 | 32.1 | 9.7 | 2.65 M | 168 | 586 |
| 6 | 3 | 0 | WebGPU | 38.59 | 28.8 | 25.0 | 32.0 | 6.1 | 2.65 M | 160 | 586 |
| 2.5 | 4 | 0 | WebGL | 26.65 | 23.2 | 38.6 | 41.7 | 5.8 | 2.23 M | 157 | 114 |
| 6 | 4 | 0 | WebGL | 26.48 | 23.0 | 40.1 | 41.8 | 5.5 | 2.65 M | 162 | 586 |

At dpr 3 every run sits on the display's 25 ms step, so the dpr 4 pair, with
the GPU clearly the limit, is the deciding one: 0.17 fps.

## Reading

- The trees themselves are cheap: five times as many drawn in 3D costs
  +0.42 M triangles and no measurable frame time.
- What costs draws is the fade band. A tree inside it keeps its own card
  (only fully faded cards are batched into one draw a kind), so at 4x, with
  the band at 150-250 m across the forest, draws rose by 100 and fps fell
  by about 1. At 6x the band is mostly past the fog, and draws are back to
  the 2.5x count.
- JS time does not move.

## Open

- One machine. A weaker GPU pays the 0.42 M triangles more than this Mac.
- Bocage's own bench pose earlier gave a 2.5x baseline that drifted from
  39.0 to 36.6 fps between runs with no change. Runs there were not used.
- The next site deploy ships this to every live level.
