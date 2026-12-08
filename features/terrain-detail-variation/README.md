# Terrain detail grain without the grid

The owner, 2026-12-05: "the way detailed texture on any map is laid out, it's
very old fashioned with small repeating patterns in a grid. is there a way to
break up this repeating pattern that looks a bit ugly?"

## The cause

Every level lays one detail map (`terrain/detail.*`) over its ground as a
grain, 32 times across each 64-sample patch (TERR-3). That makes one tile
every two heightmap samples: 8 m on a 4 m level. The same tile repeats in a
straight grid, which reads as rows of the same blotches. Levels with blotchy
grain show it most:

| Level | Blur std |
|---|---|
| Eagle's Nest | 4.8 |
| Telemark | 4.6 |
| Philippines | 4.4 |
| Hellendoorn | 4.3 |
| Omaha | 4.0 |

Blur std is the spread of a heavily blurred copy of the detail map.

## The fix (`viewer-4x/level-shading.js` `DETAIL_BREAK`)

This is Inigo Quilez's "texture repetition", technique 3. A smooth value noise
over the world (no texture) picks, area by area, one of eight offsets into the
detail map, and the shader blends to the next offset across a soft band. The
noise turns about once per detail tile (`detailBreakScale = 1 / (2 *
spacing)`). Both reads use the same derivatives, so there are no seams or mip
jumps. The relief map (`tDetailN`) takes the same two offsets and the same
blend. There are offsets only and no rotation, so its normals stay right.

- **Cost:** two extra texture reads per terrain pixel (four instead of two) and
  a few arithmetic operations. Eagle's Nest held 119 FPS, with 0 failed
  programs.
- **Art:** the art and its size are unchanged; only the grid goes.

## Tests

`detail_compare.py` renders 192 m of flat ground from above with the shader's
exact math on a level's real detail map: the plain grid on the left, the new
tiling on the right. Usage: `python3 detail_compare.py <detail image> <out.png>
<noise cell in m>`. Outputs: `compare-omaha_beach.png`,
`compare-eagles_nest.png`, `compare-bocage.png`, all at one tile (8 m).

A first try with a 30 m noise cell still left long runs of the grid. At 14 m,
traces remained. At one tile, none.

## Switches

- `?detailtile=0`: the plain grid, for comparison.
- `?detailtilescale=<tiles>`: the noise cell, in tiles (default 1).

## Status

Published 2026-12-05 ("publish both"), deploy 4f1322f4: the five changed
files match the live site by sha256. Not committed.
