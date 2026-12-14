# Water that hulls push (WebGPU)

**Status:** first pass, behind `?renderer=webgpu`. `?watersim=0` turns it off. WebGL is unchanged.

## What it is

A moving boat throws real waves: a bow wave, a trough along her sides, and
a V of waves astern that spread out, cross other boats' waves and die away.
A boat that stops leaves rings running out. Foam is laid where the hull
churns the water and stays where it was laid, fading over about seven
seconds, so a boat draws a white trail behind her.

## How

- `viewer-4x/water-sim-tsl.js`: a 512 x 512 height field at 0.5 m a cell
  (256 m square) that follows the camera, snapped to whole cells. Each step
  is one compute pass on the GPU: a damped wave equation (`c` 3.4 m/s,
  60 steps a second, fixed), stilled near the grid's edge so nothing rings
  back off it. Two rgba16float storage textures, ping-ponged: r height,
  g the height a step ago, b foam. When the grid moves, the step reads its
  source that many cells over, so the water stays put in the world.
- Hulls: up to 16, the nearest first. Each is an ellipse of the hull's length
  and beam. Under way it presses the surface down (1.6 % of the beam per m/s,
  at most 1 m) and banks water up at the bow. At rest it only stills the
  water inside it, so a parked carrier doesn't sit in a trench. Foam comes from the waterline,
  the stern, and water rising or falling faster than 1.8 m/s.
- `boat-wakes.js` lists every hull afloat from `hullBodies.floatHosts`, driven
  or not, measures it (bow, stern, beam, off its box) and hands the list to
  the sim (`hulls()`). The vehicle registry would not do here: a ship gets its
  instance only once someone boards her, so the parked carrier was missing.
  Speed comes from the instance when there is one. Hidden spare boats at the
  davits are skipped. The flat foam strips stop for hulls inside the sim's
  grid, and a strip already laid fades where it lies. Hulls beyond the grid
  still get strips.
- `water-look-tsl.js` samples the sim inside the grid (fading at its edge):
  a small vertex lift, slopes from neighbouring cells added to the normal,
  the height added to the crest, and the foam broken up by the ripple
  textures. The steep crests of the hulls' waves break white in lines.
- Look: light through the wave crests. A crest's thin top, seen against
  the sun, glows the water's green-blue (WebGPU path only).

## Tuning live

With `?shots=1`, `__waterSim().config` is the live `WATER_SIM` object:
`hullFoam`, `churnFoam` and `churnMin` are read every step. The rest
(`c`, `damp`, `size`, `cell`) are baked in when the sim is built.

Tuned on Wake with a Daihatsu at full throttle: `churnFoam` 3 filled the
whole V with a white sheet; 0.4 with `churnMin` 0.03 leaves a churned
track behind the stern and broken arms either side.

## Limits

- Nothing on the CPU knows these waves. Swimmers and the underwater check
  (`waveLiftAt`) ride only the long waves. The sim's waves stay well under a
  metre, so the gap is small.
- Ships are not tilted or lifted by the sim.
- A hull's footprint is its box, so a carrier's flight deck makes it about
  16 m wider than its waterline. At rest that only stills a band of water
  beside it, which shows only when a wake runs into it.
- When the camera jumps past the grid (deploy, teleport), the sea starts flat.
- On WebGL `boat-wakes.js` behaves as before. Checked on Wake: 1 trail, strips drawn.
- Beyond the 256 m grid, wakes are the old flat strips.

## Perf

Bench (`bench_63.mjs --map wake --warm 20 --secs 15`, WebGPU, 1920x1080, pane
closed, run in the order on, off, off, on, 2026-12-13):

| Sim | fps | frame ms | p99 ms | 1% low |
|-----|-----|----------|--------|--------|
| on  | 72.72 | 13.7 | 31.2 | 30.69 |
| off | 73.99 | 13.4 | 30.3 | 28.52 |
| off | 74.23 | 13.4 | 30.0 | 32.16 |
| on  | 72.61 | 13.8 | 31.2 | 31.35 |

About 1.5 fps, 0.3-0.4 ms a frame: one 262k-cell compute pass a step, plus
five extra texture reads per sea pixel. No change in hitches.
