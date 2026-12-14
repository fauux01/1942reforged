# Grass range bench

2026-12-14. Can the 3D grass (`near` tufts) and the 2D cards (`far`) in
`viewer-4x/grass.js` reach further without costing frame rate? The rule: the
game must never slide toward 15 fps on big maps, so change the default only
if a step costs under about 1-2 fps.

## Method

The bench scenario (`?bench=1&grass=2&seed=1`, `benchwarm` 12 s,
`benchsecs` 12-15 s) in the Browser pane on an M-series Mac. Ranges were set
through the tuner's localStorage key `bf1942.grassTune.v1`, so no code
changed between runs; the key is cleared afterwards. Bocage uses its own
bench pose, which stands in a thick grass field. El Alamein uses
`benchcam=353,41.8,-1253.5,0.72,0`, eye height at the German base, where
the desert grass is sparse.

At the page's normal resolution (dpr 2) every run held the 60 Hz display
cap, so frame rate could not show the cost. The deciding runs used `&dpr=3`
(3393x3441 px) to make the GPU the limit.

## Results

### GPU-bound: Bocage, 63 bots, dpr 3 (the deciding table)

| Ranges (near / far m) | fps | frame p90 ms | JS ms | triangles |
|---|---|---|---|---|
| 16 / 65 (old default) | 39.4, 39.1 | 25.9, 26.9 | 11.2, 11.7 | 1.45 M |
| 24 / 65 | 38.5 | 32.5 | 9.7 | 1.93 M |
| 32 / 65 | 37.3 | 33.3 | 11.8 | 2.59 M |
| 16 / 90 | 38.6 | 32.5 | 12.1 | 1.49 M |
| 16 / 120 | 39.2 | 32.4 | 10.4 | 1.57 M |
| **24 / 120 (new default)** | **38.4** | 32.8 | 10.7 | 2.04 M |

Run-to-run noise on the repeated row is about 0.3 fps.

### At the 60 Hz cap (dpr 2)

| Map | Bots | Ranges | fps | frame median ms | JS ms | triangles |
|---|---|---|---|---|---|---|
| Bocage | 0 | 16 / 65 | 63.6 | 16.7 | 4.9 | 1.44 M |
| Bocage | 0 | 24 / 65 | 68.0 | 16.6 | 4.6 | 1.92 M |
| Bocage | 0 | 32 / 65 | 62.7 | 16.7 | 5.0 | 2.58 M |
| Bocage | 0 | 16 / 90 | 69.5 | 16.6 | 4.7 | 1.49 M |
| Bocage | 0 | 16 / 120 | 69.3 | 16.6 | 4.8 | 1.56 M |
| Bocage | 63 | 16 / 65 | 69.7 | 16.6 | 7.7 | 1.45 M |
| Bocage | 63 | 24 / 65 | 65.2 | 16.6 | 8.8 | 1.92 M |
| Bocage | 63 | 32 / 65 | 61.9 | 16.6 | 9.1 | 2.59 M |
| Bocage | 63 | 16 / 90 | 67.2 | 16.6 | 8.4 | 1.49 M |
| Bocage | 63 | 16 / 120 | 66.6 | 16.6 | 8.0 | 1.56 M |
| El Alamein | 0 | 16 / 65 | 63.2 | 16.7 | 8.0 | 1.62 M |
| El Alamein | 0 | 24 / 65 | 62.8 | 16.7 | 7.9 | 2.10 M |
| El Alamein | 0 | 32 / 65 | 58.4 | 16.7 | 8.5 | 2.76 M |
| El Alamein | 0 | 16 / 90 | 63.0 | 16.7 | 8.0 | 1.67 M |
| El Alamein | 0 | 16 / 120 | 63.3 | 16.7 | 7.9 | 1.74 M |
| El Alamein | 63 | 16 / 65 | 61.8 | 16.7 | 13.2 | 1.62 M |
| El Alamein | 63 | 24 / 65 | 60.8 | 16.7 | 13.3 | 2.10 M |
| El Alamein | 63 | 32 / 65 | 58.2 | 16.7 | 12.8 | 2.76 M |
| El Alamein | 63 | 16 / 90 | 62.7 | 16.7 | 12.2 | 1.67 M |
| El Alamein | 63 | 16 / 120 | 60.1 | 16.7 | 13.2 | 1.81 M |

The bench's mean fps runs above 60 when the frame times sit right at the
cap. Read the frame medians and the triangles here, not the fps.

WebGPU reported no GPU time (`gpuMs` null), so it was not used for the
comparison.

### GPU-bound rerun, Bocage, 63 bots, `?dpr=3`

At dpr 2 every run sits on the 60 Hz cap, so the comparison was rerun at
dpr 3, which makes this Mac GPU-bound. Ranges `near / far` in metres.

| Config | Renderer | fps | 1 % low | p90 ms |
|---|---|---|---|---|
| 16 / 65 (old), 4 runs | WebGL | 39.0-39.4 | 12.0-19.2 | 25.9-31.7 |
| 24 / 65 | WebGL | 38.52 | | 32.5 |
| 32 / 65 | WebGL | 37.25 | | 33.3 |
| 16 / 90 | WebGL | 38.64 | | 32.5 |
| 16 / 120 | WebGL | 39.19 | | 32.4 |
| 24 / 120, 3 runs | WebGL | 37.96-38.42 | 12.8-16.8 | 32.8-33.1 |
| 16 / 65 (old) | WebGPU | 39.38 | 14.8 | 26.7 |
| 24 / 120 | WebGPU | 38.28 | 14.3 | 32.5 |

### Market Garden, 63 bots, `?dpr=3`

`benchcam=1158.5,41.96,-928,3.142,0`, grass in the foreground, the bridge
ahead. This pose is CPU-bound (JS about 20 ms), on the 30 fps step.

| Config | fps | 1 % low | hitches > 40 ms | tris |
|---|---|---|---|---|
| 16 / 65 (old) | 30.8 | 9.5 | 31 | 2.90 M |
| 24 / 120 | 30.9 | 9.9 | 24 | 3.40 M |

## Reading

- The cards (`far`) are almost free: 65 to 120 m is within noise. The grid
  grows (24,025 to 81,225 cells), but cells outside the view or the density
  map collapse in the vertex shader, and the cards past 65 m are under fog.
- The tufts (`near`) cost what their triangles cost: 16 to 24 m is +0.5 M
  triangles and about 0.7 fps GPU-bound; 32 m is +1.1 M and about 2 fps.
- JS time does not move with either. The grass is two draws, and its
  cost is all on the GPU.

- GPU-bound, 24 / 120 costs about 1.2 fps of 39 (3 %) in both renderers.
  The 1 % low stays inside the old setting's own run-to-run spread (it is
  set by hitches, not grass). The p90 frame moves from about 27 ms toward
  the 33 ms vsync step, so more frames land on the slower step.
- Where the CPU is the limit (Market Garden, 63 bots) it costs nothing.

## Decision

High (`QUALITY[2]`) now grows tufts to 24 m (band 7.5) and cards to 120 m
(band 33), the bands scaled as the tuner scales them, which is exactly the
configuration measured: about 1.2 fps of 39 (3 %) GPU-bound, inside the
1-2 fps rule. Low is
unchanged. Near 32 m is not taken: about 2 fps here, and the triangle
count, not this Mac, is what a weaker GPU pays.

## Open

- Measured on one machine. A gaming PC that is already GPU-bound at 30 fps
  with 63 bots would pay about the same 2 %, about 0.6 fps. Worth one bench
  there before the public site gets it.
- The next site deploy ships these ranges to every live level.
