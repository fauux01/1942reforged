# 63 bots at 60 fps on WebGPU, the highest settings

**Status:** built and measured 2026-12-22 in `viewer-4x`. Both rounds (1-8
and 9-13 below) went to the site the same day.

Players reported low frame rates in full matches, down to 20 fps after a few
minutes at 1080p. This pass measured whole matches (the player spawned and in
the fight, 63 bots, Graphics High, Effects High, 4x textures, View distance
400 %) and took the cost out where the frame spent it.

Measured on an Apple M1 Max with 32 GB, 1920x1080, vsync off, 30 s of the
fight from 8 s after the spawn, one run each, before and after in turn. Two
fights are never the same, so the draws stand beside the rate:

| Map | fps | draws | JavaScript ms | 1 % low fps | frames over 40 ms | graphics process |
|---|---|---|---|---|---|---|
| Berlin | 37.4 -> 47.6 | 804 / 794 | 24.4 -> 18.7 | 12.2 -> 19.7 | 46 -> 9 | 6.7 -> 4.7 GB |
| Wake | 43.5 -> 57.6 | 482 / 402 | 21.3 -> 16.3 | 14.5 -> 31.5 | 11 -> 1 | 6.7 -> 4.0 GB |
| El Alamein | 41.6 -> 56.1 | 521 / 456 | 20.7 -> 15.9 | 8.3 -> 19.2 | 25 -> 10 | 9.5 -> 6.6 GB |
| Gavutu | 38.1 -> 52.7 | 492 / 443 | 23.2 -> 17.8 | 8.0 -> 22.5 | 21 -> 7 | 6.8 -> 5.0 GB |

**60 is not reached on any of them.** One map's rate moves by some 5 fps from
run to run: Berlin before came out at 43.3, 39.6 and 37.4, Gavutu at 46.2 and
38.1.

Four minutes of El Alamein, frames per second over 15 s:

| | start | 1 min | 2 min | 3 min | 3 min 45 s | mean | frames over 40 ms |
|---|---|---|---|---|---|---|---|
| before | 43 | 48 | 44 | 36 | 37 (34 at worst) | 41.6 | 93 |
| after | 58 | 57 | 55 | 47 | 47 (47 at worst) | 51.1 | 30 |

The after run is without item 13. The fall over a match is the fight growing:
the bots' walking and driving, their rounds, their thinking and the drawing
each cost a little more. No single part runs away.

**Correction.** The first round was published with higher numbers here (Berlin
51.6 -> 69.6, El Alamein 46.8 -> 64.5, and a soak from 67 fps). They were
wrong. The benchmark read a bot's position by the wrong names and put the
player at no position at all, so most of each run drew an odd or empty view.
It was the test's fault and not the game's. `bench-scenario.js` reads them
right now, and every result carries `badFrames`, the frames whose camera was
nowhere: a run with any is void.

## What was slow, and what was done

1. **Every draw was worked out from nothing** (`vendor/three.webgpu.js`, patch
   #24). three r169 looks up each object's program, buffers and bind groups by
   string and map on every draw, about 13 us a draw. The renderer keeps them on
   the object now and only compares. `?fastdraw=0` is the old path.
2. **The textures lay raw in the graphics memory** (patch #25,
   `bc7-compress.js`). El Alamein held 10.4 GB of RGBA8, and page and graphics
   process together some 22 GB. A compute pass now packs the opaque
   colour pictures to BC7 as they are uploaded, a quarter of the size: 4.1 GB
   there. Over 160 of the game's pictures the error has a median of 51.6 dB and
   a worst tenth of 40.8 dB (over 40 is not seen). Small see-through pictures
   came out at 25-36 dB and stay raw. `?bc7=0` turns it off. A card without
   `texture-compression-bc` keeps raw textures.
3. **The pictures stayed in the page as well.** The level's decoded bitmaps are
   closed once they are on the card (`__bfRelease`, set by `level-statics.js`
   and `level-shading.js`). Whatever reads a level picture's pixels has to read
   them before its first draw.
4. **Shaders were built in the fight.** Each was 30-40 ms of JavaScript and
   then up to 180 ms in the graphics process.
   - The lights' key changed whenever a muzzle flash was switched, so a
     rifle's effects were built again every burst (patch #26).
   - Parts with a cut-out (belts, bags, helmets) each built their own; they
     share one now (`level-shading-tsl.js`, `sun-shadow-tsl.js` `cutShadow`).
   - What a match meets for the first time has its pipeline compiled aside and
     is drawn when it is ready, a few frames later, and one frame builds 8 ms
     of new shaders at most past the first (patch #27). The passes that are
     kept (the static shadow map, the lamps' tiles) wait for theirs.
   - A pipeline stays when its last user goes (patch #28).
   - Blood, trails, rocket smoke and each tree kind's far card are built behind
     the loading screen (`prewarm`, map.html `warmLateFx`).
5. **The scene was walked whole for every pass.** Merged hulls and men leave
   thousands of parts on a layer no camera has. Subtrees with nothing to draw
   are left out (patch #29). `?walkprune=0` walks them all. A child list
   changed by hand has to call `bfTouch`; `add` and `remove` do. A wide
   node (a level's root) keeps the list of its children that draw.
6. **Men near by drew part by part.** A man is merged from 6.5 m at 1080
   lines (further on a denser screen, 15 m at most, over the zoom), where a
   texel of the merged art is still under a pixel. It was 15 m for all
   (`bot-merge.js` `BOT_MERGE.range`).
7. **A driven hull was up to 150 draws.** What is rigid of it is merged by the
   node it hangs from (turret, gun, hull), and nothing is rewritten as it
   drives (`vehicle-detail.js` `rigid`). A frozen frame on El Alamein drawn
   both ways did not differ in one pixel. The player's own hull is left
   alone. `?hullrigid=0` turns it off.
8. **Smaller:** the name tags' aim ray runs at 20 Hz (`nametag-layer.js`); the
   sea's mirror leaves out what is under three of its pixels; the hulls'
   contact test sorts a hull's faces once a pair, with the same results
   (`body-contact.js`); a merged hull's parts are gone over every other frame;
   the minimap takes the stage's size from an observer, since reading it each
   frame laid the page out again (`map-surfaces.js`).

## The second round: aiming, and the scenery

Raising a sniper scope froze the picture for up to 194 ms the first time and
45-72 ms every time after. The blurs at the sight's edges were measured and are
not the cause: both together cost 0.5 ms or less, at 1080p and at 3456x2000,
and stay. Iron sights cost no more aimed than from the hip.

9. **The scope rebuilt its picture on every raise** (`pip-scope.js`). Its
   target went 1024 -> 768 -> 1024 lines and was thrown away each time, and
   five fog shaders with it. It only grows now. The shaders are built behind
   the loading screen (`prewarm`), and what the scope will draw is met in 24
   slices of the horizon after the rifle is first in the hands (`sweep`), its
   3640x2048 pictures decoded off the main thread.
10. **The scope's second view drew the level over** (`static-batch.js`
    `bfAnyIn`, patch #31). A merge of scenery reaches over the whole level, so
    it was in every view; it asks its members' own bounds now. Merges drawn
    through the lens: 113 -> 60 on Berlin, 85 -> 30 on Gavutu. What is under
    a five-hundredth of the lens is left out.
11. **The same shader was built again for materials that differ only in the
    pipeline's state** (patch #30), and pictures were never sent to the card
    ahead of time: `renderer.initTexture` was an empty stand-in on WebGPU
    (`gpu-renderer.js`). It is for what is about to be drawn: sending a whole
    level's took 0.8-1.7 GB more, so `level-warmup.js` and `warm-trickle.js`
    leave the world alone. `?inittex=0` turns it off.
12. **The flyover bombers built eight shaders at first sight**
    (`bomber-flyover.js`), and the fences that fade theirs. Both are warmed.
13. **Every piece of merged scenery was asked every frame whether it is drawn**
    (`static-batch.js` `sync`): 13,287 on Gavutu, 1.2 ms, to find nothing
    changed. A piece is asked when its LOD changes rung or its tree fades
    (`touchStatic`), the rest by turns over four frames: 0.3-0.7 ms. Checked in
    play against the scene itself, no piece was behind by more than three
    frames.

Four raises of the scope on Berlin, before and after: the worst frame 45-194 ms
-> 21-30 ms, and no shader built. Held up, the scope's own view still costs some
2 ms a frame at 1080p.

## Would a simulation thread pay?

Measured, not built. A frame of a full match, in milliseconds:

| | Wake | Gavutu | El Alamein, 4th minute |
|---|---|---|---|
| drawing | 8.9 | 10.6 | 9.8 |
| the world's whole step | 2.2 | 2.2 | 2.1 |
| the same, in a frame with a world tick | 3.6 | 3.9 | 3.3 |
| of the step, the soldiers walking | 0.46 | 0.74 | not split |
| the same, in a frame with a world tick | 0.9 | 1.2 | not split |
| of the step, the hulls (driving, contacts) | 1.4 | 1.1 | not split |

The bots' thinking is in a worker already, and handing it the world costs the
page 0.4-0.9 ms a frame. The soldiers' walking could join it with little new to
send, and would give back 0.5-0.7 ms at most (1.2 in a frame with a tick). The rest of the step moves scene
nodes, the player's own soldier and hull, rounds and damage, which the page
reads in hundreds of places. All of it moved, with nothing paid for the copy,
is 2 ms of a 20 ms frame, about 5 fps, and the player's own movement would wait
for a round trip. An older note's 5-7 ms counted the bots' bodies, which write
scene nodes and have to stay.

## Would recording the scenery pay?

Measured, not built. WebGPU can record draws once and replay them (three's
`BundleGroup`). The bar set beforehand was 2 ms a frame. The most it could save
is what the scenery costs, so the scenery (the level's statics, their merges and
the terrain) was hidden and shown in turns in the same views, three views and
three turns each, medians of the drawing's JavaScript:

| | Berlin | Gavutu |
|---|---|---|
| all shown | 8.5 ms | 8.6 ms |
| no scenery | 8.2 | 7.4 |
| no scenery or grass | 7.8 | 7.6 |

So 0.3 ms on Berlin and 1.3 on Gavutu, with a replay that cost nothing, and a
real one costs something: it draws what is out of view, and is recorded again
at every change of rung. It was tried once before, with no gain
(`features/bot-fight-performance`, "Tried and dropped"). Do not try it again
while the scenery is merged as it is.

The same for the rest, another run and other views, so only the columns
compare within themselves:

| hidden | Berlin, of 6.1 ms | Gavutu, of 9.5 ms |
|---|---|---|
| soldiers | 0.4 | 1.4 |
| vehicles | none measurable | 0.5 |
| effects | 0.3 | 0.5 |
| everything | 2.8 | 5.7 |

Differences under some 0.5 ms are within the spread. **With everything hidden
the drawing still costs 3.4-3.8 ms.** A profile of that on Berlin has no large
part in it: the sun's shadow 0.9, the world's pass 0.9 (0.3 of it matrices), the
scenery's bookkeeping 0.4, bloom, blur and the grade 0.4, the weapon in the
hands 0.3, occlusion 0.3, name tags 0.2, the HUD 0.2. No single change to the
drawing gives 4 ms.

## The freezes

Ten 45 s runs each way (Berlin, Wake, El Alamein, Gavutu; 1920x1080, highest settings, 63 bots, the player stood
somewhere new every four seconds, which is harder than a match), the version before against this one:

| A 45 s run, mean of ten | Before | After |
|---|---|---|
| Time spent building shaders in play | 690 ms | 62 ms |
| Frames over 60 ms | 8.9 | 3.5 |
| Frames over 47 ms | 13.4 | 7.3 |
| 1 % low | 18.8 fps | 23.0 fps |
| Average | 52.3 fps | 54.5 fps |

Frames over 34 ms did not change measurably: they follow the fight (Wake 24 to 76 in runs of the same build). Until the
player stands in the level: Berlin 15.5 s before, 15.2 after; Gavutu 31.7 and 30.4 (two runs each). Memory, eight pairs:
the graphics process some 50 MB more on average (of 4-6 GB; single pairs from 151 less to 275 more), the page some 85 MB
more. Six of the ten runs after were made before the vanishing hull below was mended; the four since read the same way.

What it was:

- **A shader build costs 17-33 ms and cannot be split.** Three.js built one for every small difference between
  materials. Its key now holds only what a shader reads (patch #33), a cut-out's threshold is a value rather than code,
  and a build is about a third cheaper (#32). A note on each fading tree leaked another tree's nodes into the key (`bfBandOf`).
- **The preparation at load was thrown away.** r169 leaves one argument out where a compile sets an object up, so no
  draw ever found what had been prepared for it (#34). Mended, `level.warmSubtree` does what it says.
- **What a level can show later is prepared by kind, not by name**: `warmLooks` (level-shading.js) builds every look a
  vehicle, a cockpit, a belt or a resting body can wear, `warmTreeBands` the fading trees, `boatWakes.prewarm` a wake. A
  new weapon or vehicle that uses the usual materials needs nothing. A new kind of look belongs in `warmLooks`.
- **A shelling sent the whole 2048 px grass map again**, 40-110 ms (`grass.js` `flushGrassEdits`). Only the crater's own
  square is sent now, checked against the canvas to the last bit.

Checked: of the 691-908 kinds of thing drawn in both versions on each map, all but 4-6 have the same shader text as before.
Those are the stand-ins, the threshold, unlit materials built with or without lamp code they do not use, a cartridge
thrown from the player's own gun and one full-screen pass (both have the same shaders in the version before, on another
gun and another map). Pictures from the same spot (wire, tracks, palms, a crater's edge, six cockpits) show no
difference. Not compared in pictures: bodies at rest, a tree in its fade band, a boat's wake.

### A driven tank lost its hull

The first round of this work merged a moving vehicle's rigid parts (`vehicle-detail.js` `rigid`) and later had every
merge ask its members' bounds before it is drawn (#31). Those bounds stay where the merge was made. A tank that drove
until that spot was out of view was drawn as tracks and a turret. The moving merge now goes by its own bounds
(`tests/test_vehicle_detail.py`). The version deployed before this one has the fault.

The benchmark (`bench_63.mjs`) left its browser profile behind when it was stopped, 273 of them, until the disk was
full. It clears up after itself now, stopped or not.

## How to measure

`tools/bf1942-models/bench_63.mjs --play --map wake --secs 240 --video '<json>'`
plays a match: the player spawns, moves and is kept alive, and `t+` lines give
the frame rate every 15 s. `--inject` and `--eval` run a script in the page
before and after. Only runs of the same length compare: a fight grows.

The frame gaps are read off the clock (`bench.js`). The browser's stamps with
vsync off keep a beat of their own, and two frames of 20 ms read as 36 and 4;
the 1 % lows of earlier rounds carry that.

## Open

- **60 is not held.** JavaScript on the main thread is what is left: 16-19 ms a
  frame in a full fight, 8-11 of it drawing: some 4 ms handing draws over, 1.3-1.7
  walking the scene, 1.1-1.3 the sun's shadow, 1.0 the sea's mirror.
- Freezes: see "The freezes" below. What is left of them, by the last trace: many things seen for the first time in one
  frame just after a spawn or a jump (their records on the renderer's side, not their shaders), a new outfit's merged
  man (`v:mergeShadow`), a burst of rigid bodies (`w:bodyWorld`), and a garbage collection.
- Not measured: another machine, a screen with vsync on, or a match longer than
  four minutes.

What the picture gives up: men are merged from 6.5 m instead of 15, the sea's
mirror leaves out what is under three of its pixels, a kind of thing met for the
first time may show a few frames late, and a piece of scenery that is destroyed
or swapped may show its old state for up to three frames.
