# Drawing on its own thread

Question: does moving three.js's drawing into a worker take a late 63-bot fight on Gavutu to 60 fps?

## Pass mark (written before the first run)

Page thread, minutes 3-5 of a fight, drawing switched off, the scene's changes packed and posted to a busy worker:

- median over 16.7 ms: stop, the idea cannot reach 60 alone;
- median under, p90 over: go on, but the promise is "better", not a steady 60;
- p90 under 16.7 ms: go on with confidence.

## Stage 1: the ceiling (2026-12-22)

Gavutu day, 63 bots (46 on foot), after three minutes, 1728x1000 at 2x, uncapped, ten rounds inside one fight. Milliseconds between frames on the page thread:

| | median | p90 | p99 |
|---|---|---|---|
| drawn as today | 22.6 | 30.8 | 39.3 |
| nothing drawn | 12.6 | 19.1 | 29.2 |
| nothing drawn, changes posted to a worker busy 10 ms a frame | 15.6 | 20.2 | 28.9 |

- The middle verdict: go on, but better, not a steady 60.
- Finding the changes costs 2.1 ms a frame by walking all 4,570 shown objects; only about 330 of them moved. Posting them (69 KB) is under 0.1 ms.
- New geometry appears in about 4 % of frames, so the drawing thread must take new models mid-fight.

## Stage 2: a real drawing thread (2026-12-22)

`prototype/` keeps a flat copy of the scene in a worker and draws it there with three's WebGPU renderer, on its own canvas and its own WebGPU device. The page stops drawing and posts each frame's changes. Nothing in `viewer-4x` was changed; the bench injects it.

Gavutu day, 63 bots, minutes 3-5, 1728x1000 at 2x, nine rounds inside one fight. "Padded": the worker is held busy to 10 ms a picture, about what today's drawing costs, because its own picture is far simpler than the game's.

No frame cap (46 men on foot), milliseconds between frames on the page thread:

| | mean | median | p90 | p99 | frames over 17.5 ms |
|---|---|---|---|---|---|
| drawn as today | 20.9 (48 fps) | 20.4 | 26.2 | 30.9 | 80 % |
| drawing thread | 14.3 (70 fps) | 14.3 | 19.3 | 24.4 | 18 % |
| drawing thread, padded | 14.1 (71 fps) | 13.9 | 18.9 | 27.6 | 17 % |

Capped at about 60 in a headless browser (another match, 37 men on foot; its last three rounds were light), 18 s in all:

| | frames | median | p90 | over 17.5 ms |
|---|---|---|---|---|
| drawn as today | 931 (52 fps) | 19.3 | 22.9 | 71 % |
| drawing thread, padded | 1,075 (60 fps) | 16.0 | 21.8 | 45 % |

The average reaches the cap, but the pace is uneven. This is not a real 60 Hz screen, where a late frame waits a whole refresh; that has to be seen on one.

The heaviest rounds of the uncapped fight, medians: today 24.9, 24.1 and 25.8 ms, the thread padded 15.3, 17.1 and 18.4. Two of the three still miss 16.7.

- By the pass mark: the median passes, p90 does not. Without a cap about one frame in six is still late, so the heaviest moments will still dip.
- The hand-over costs the page 1.4 ms a frame (p90 1.9) for about 290 KB, and the worker 0.2-0.3 ms to lay on.
- A picture is handed to the graphics card about 15 ms after its frame's changes are posted, padded. Today the drawing takes about 11 ms after the same point, so the added delay is roughly 5 ms here, and up to a frame when the threads fall out of step. Not felt by hand yet.
- No errors in the worker in about 3,000 pictures a run; 150-240 frames a run brought new objects.

### Checked against today's picture

Three views side by side: land, trees, buildings, ships and soldiers stand in the same places. The far soldiers are drawn by the game's own `bot-crowd.js` shader, loaded in the worker with its import path rewritten, so the game's shader modules can run there. Looked at, not measured.

### What the prototype leaves out

- The game's materials (about 4,000, nearly all with a shader of their own): it draws plain pictures, grey where the page had already let a texture go.
- Grass, rocks, dust, wakes, shock waves, the sky, the late effects, the post chain, the scope, the first-person weapon's own pass, the lighting from the sun's shadow (its depth pass is drawn, not used).
- So the worker's own 2 ms a picture means nothing, and the graphics card has far less to do than in the game. The padding covers the processor's side only. A flat 10 ms also has no spikes, and today's drawing averages 10.5-12 ms in these runs, so the real thread would be a little worse.
- The messages for changing materials and effects, which will add to the page's 14 ms.
- Texture memory twice while both renderers are alive.

## The graphics card today

The full picture as the game draws it, every pass timed on the card (`prototype/gpu-time.js`), late in a fight, 39 men on foot, 1,503 frames: **busy 10.0 ms a frame, p90 11.5, p99 14.4**. So the card has room for 60 on this Mac (M1 Max) at this size, and is not the next limit.

- "Busy" is the time at least one pass was running. The passes overlap, so their sum (94 ms) means nothing; `features/bot-fight-performance` found the same. Busy can take in some waiting, so it leans high.
- One depth-only pass a frame gave no valid time and is left out.
- A slower card, or a larger screen, was not tried.

## Verdict

It works: about a third off a late frame (21 to 14 ms), more than any other change measured here, and the card can keep up. It is worth building, as "a third faster", not as a steady 60. Players have reported 29-35 fps in heavy fights where this bench shows about 48, so the same third would be nearer 45-50 for them (an estimate). The heaviest frames that remain are the page's own game work, so the simulation is the next thing to cut after it.

### What the real build needs

1. The materials built in the worker. 28 `*-tsl.js` modules never touch the page's document. Their three import has to be rewritten, as for `bot-crowd.js`, and eight read `location` (their URL switches), which is another address in a worker. What else they import was not checked. `level-shading.js`, which builds most of the materials, does touch it.
2. A message for every value the page changes on a material or an effect while playing. About 89 modules write such values (a text search, so an upper bound). This is the bulk of the work and of the risk.
3. The passes in `draw3d` in order: shadow, reflection, world, post, late effects, scope, cockpit, weapon.
4. Culling helpers that now lean on the renderer's walk (`static-batch.js`, `vehicle-detail.js`, `_bfState`).
5. Name tags and HUD markers drawn for the same frame as the picture, or they swim.
6. The current drawing kept as the fallback, for WebGL and for a browser without WebGPU in workers.

Build it one pass at a time behind a switch, the opaque world with its true materials and the shadow first. Measure on a real screen at that point, in a heavy fight.

## Running it again

From `tools/bf1942-models`, with a local server up:

```bash
bash ../../features/drawing-thread/prototype/build.sh late.js /tmp/dt-late.js
```

```bash
node bench_63.mjs --url http://localhost:5292 --map Gavutu --runs 1 --play --size 1728x1000 --dpr 2 --params "botSkill=1" --warm 5 --secs 175 --eval /tmp/dt-late.js
```

`look.js` makes the side-by-side picture (base64 in its result); `ceiling.js` (stage 1) and `gpu-time.js` need no build. `prototype/page.js` reads `BOT_CROWD.renderer`, so it needs the crowd soldiers.

## The real build (2026-12-22)

Built whole, behind `?drawthread=1`, off by default. "What the real build needs" above is out of date: a census of a live match found 336 built shaders and 26 passes a frame, so the finished commands cross to the worker, not the scene. No material is built twice and no message is needed for a value the page changes.

### How it works

- **The card at a distance** (`drawing-thread.js`, `drawing-thread-worker.js`). three gets a stand-in `GPUDevice`, queue and canvas context on the page. Each call is written, in order, into one stream of numbers. The worker runs the stream on the real card and owns the canvas. All drawing code runs as it was: materials, shadow, sea, post, late effects, scope, weapon. By itself this saves 1-1.5 ms a frame.
- **Kept lists** (`vendor/three.webgpu.js` patches #35 and #36). three walked the whole scene each pass: 11,000 nodes for some 200 draws. A child of the scene now keeps what is shown under it, with its bounds in one array, written only when something changes: `visible`, a layer, a child, a matrix, a geometry.
- **Smaller savings under the same switch.** Shared bind groups are looked at once a render (patch #35); a level's 330 LOD picks hold until the eye nears a threshold (`level-statics.js`, `static-batch.js`; 313 picks a frame became about 8); the look for new shadow casters is spread over frames (`sun-shadow-tsl.js`); fog tagging reads the kept lists (`map.html`).
- The first plan for this layer, draws recorded once and culled in the worker, was dropped: with the lists the culling costs the page 0.4 ms.

### Switches

| | |
|---|---|
| `?drawthread=1` | all of it |
| `?flat=0`, `?stores=0` | without the kept lists, or without #36 alone. **On without `drawthread` since 2026-12-23**, replays aside ([sixty-fps-rearchitecture](../sixty-fps-rearchitecture/README.md)): 2-3 ms a frame in most fights. Why the thread with the same lists showed no gain on a real screen is not known: single matches are too uneven to tell, or the thread eats it |
| `&flatcheck=1` | every pass compared with three's own walk; `__bfFlat.bad` counts differences, `__bfFlat.first` is the first |
| `DRAW_THREAD.ahead` | pictures handed over before the page waits (3) |

### When it cannot run

- No WebGPU, no `OffscreenCanvas`, a replay (its creator view copies the canvas in the task that drew it), a worker that fails to load or gives no answer in 10 s: today's drawing, no reload.
- Later: a crash, an exception in the worker, a lost card, or 20 s without a picture loads the page again with `drawthread=0`. That ends the match; the canvas cannot be taken back from a worker.

### Checked

- `tests/test_drawing_lists.mjs`: 6,710 passes over scenes that change at random (hidden, moved, re-parented, layers, geometry, LODs, instances), each compared with three's own walk. Seven faults put back on purpose are each caught, and an unbroken copy passes. It found two real faults: the draw order under nested groups the camera has no layer of, and an LOD under another LOD.
- `tests/test_drawing_thread.mjs`: the stream, a picture split in two, an exception in the worker.
- In the game on the final code with `&flatcheck=1`, day and night: 34 deaths and respawns with all five kits, 13 looks through sights (the sniper's scope among them), 10 rides, 34 resizes: 0 differences, no card errors. A change of level inside the page: 0 differences.
- Growth: buffers and bind groups made and let go, counted with the thread and without, grew about alike and stayed flat after a change of level (one 3-minute run each; the player did not die in it).
- With the switch off, against the game from before this work: the same warnings and the same card errors on a change of level, message for message. Two late night fights each: before 52.0 and 55.8 fps, switched off 52.6 and 53.6, so no slowdown seen.
- The tool tests: 573 files, run one process each because `verify.sh` stops at `test_effects` (a missing archive). 37 fail; 36 fail the same way on the code from before, and `test_regression_corpus` wants a commit this clone does not have.
- The picture, thread against today, at fixed views: no further apart than two runs of today's drawing.
- A spoiled command, a silent worker (21 s), a worker that fails to load or never answers: each ends in today's drawing. After a real forced crash the page came back on the same map with all bots.

### Found on the way

- r169 fails a whole pass if an occlusion query is ended that was never begun (the sea's, when its shader is still being made). Fixed under the switch only; today's drawing has the same code.
- r169 makes a disposed texture again under the same generation number, so the other materials that share it keep the destroyed one and the frame is not submitted. Today's drawing has this too. Reduced under the switch, not gone: a change of level inside the page gave 69 card errors today; with the thread 6, 16 and 46 in three runs. They pass, and the level draws right.

### On a real screen (2026-12-22, after the first deploy): no gain worth having

The numbers under "Speed" below are from a headless browser. In a visible Chrome window on the 120 Hz screen, with normal display timing (1728x998 at 2x, render scale 75 %), late on Gavutu by day with 63 bots:

| | fps, one fight each | page work, median |
|---|---|---|
| today | 44, 49, 46 | 18-20 ms |
| `drawthread=1` | 45 | 19.7 ms |

A player reported 40 fps with and without it. **A headless number is no verdict: measure in a window.**

Where a frame goes, today, from a trace and a CPU profile of the same runs:

- The page's thread is 99 % busy and runs frames back to back. Garbage collection, layout and paint are under 1 ms a frame together. No hot function had been thrown out of the fast compiler.
- The graphics card depends on the scene. Normal display timing, one run each, a few seconds a setting (`bench.js` phases):

  | | everything on (start, end) | half resolution | effects, shadows, bots and bot AI off, half resolution |
  |---|---|---|---|
  | no bots | 90, 90 fps | 114 | 113 |
  | 63 bots, late | 49, 55 fps | 53 | 65 |

  With nothing going on, the pixels decide whether a frame makes the 8.3 ms refresh. (Uncapped, half the resolution gave 114 against 98-109.) In a fight they change nothing that shows over the drift, and the last column is the page's own work. "Device Utilization" reads 97 % in the empty map and 65 % in the fight; it is not a cost. A weaker card or a larger screen was not measured.
- Late in the fight a frame's work is 17-19 ms, just over two refreshes of a 120 Hz screen, so p90 is a third refresh (25 ms). On a 60 Hz screen the next step after 16.7 is 33 ms; not measured.
- The same map with no bots: 7.2 ms of page work. With 63 bots about 19. Neither has one culprit: the ten heaviest functions are 36 % of the time, the top hundred 71 %.
- Inside three's own render calls: 7 of the 19 ms (timed in the page the same evening: 6.7 of 17.5). The other 12 are the game: simulation 4.6, preparing the picture 3.3, presenting 1.5, bots' looks 1.0, the rest 1.7. About 3.6 of those 12 run in three's file (matrices, mostly), called by the game. This build moved only the calls to the card.

What would do it, inside one late fight in the same window (`prototype/ceiling.js`), milliseconds between frames:

| | mean | median | p90 | p99 |
|---|---|---|---|---|
| today | 18.5 | 18.5 | 21.5 | 25.2 |
| nothing drawn on the page, the scene's changes posted to a busy worker | 12.2 | 11.5 | 15.9 | 18.4 |

That is an upper bound: no picture was drawn in that test, so the card's share is not in it, nor a slower processor. The trial at the end of this file put the card's share back, and most of the gain went.

### Speed

Gavutu, 63 bots, uncapped, 1728x1000 at 2x in a headless browser, 22 s after two minutes of play. Separate fights, today and the thread in turn:

| | fps, each fight | mean fps | page work | of it drawing | draws |
|---|---|---|---|---|---|
| day, today | 55.8, 54.0, 52.4, 56.9 | 54.7 | 16.8 ms | 9.7 ms | 450 |
| day, `drawthread=1` | 53.0, 61.9, 54.5, 69.0 | 59.6 | 15.4 ms | 7.8 ms | 546 |
| night, today | 50.7, 56.3, 56.0, 53.3 | 54.1 | 16.8 ms | 10.5 ms | 568 |
| night, `drawthread=1` | 64.4, 61.2, 66.0, 67.4 | 64.8 | 13.2 ms | 7.4 ms | 560 |

- Night is clear: the thread's worst fight beat today's best. By day the two overlap, and a fight's own load moves the number as much as the thread does.
- The kept lists switched off and on inside one fight, thread running: 1.3 ms a frame (standard error 0.4).
- The slowest frames did not improve for certain: p99 24.6-38.5 ms with the thread, 26.5-34.7 today.
- Delay: no added delay was seen, but nor is it settled. From the start of a frame until the card was done, 35 ms with the thread and 45 ms today, one fight each and stamped differently: today's on the busy page, which can read late, the thread's in the worker.
- 2 or 3 pictures ahead made no difference; 1 halved the rate.
- Not measured: a real display, where a late frame waits for the next refresh. Not played by a person.

It is not the prototype's 70 fps: that took ALL drawing off the page, while here culling, sorting and binding stay on it. The rest of the page's time is the simulation, bots included, and is the next limit.

## The whole engine in the worker: a trial before building it (2026-12-22)

Question: with three.js itself in the worker, do more pictures reach a real screen in a late 63-bot fight?

Pass mark, written before the first run. A visible window, normal display timing, pictures counted as the card finishes them in the worker, not as page frames:

- Go: the gaps between finished pictures have median and p90 under 16.7 ms, and a picture is at most about one 60 Hz frame later than today.
- Better, not 60: at least 25 % more finished pictures, p90 over 16.7 ms.
- Stop: anything less.

### The trial

`prototype/trial.js` with `prototype/trial-worker.patch`, in a copy of `viewer-4x`, `drawthread=1`. The worker keeps up to four whole pictures of the running game and draws them again, so the card gets the game's real passes. Before each it is held busy for as long as three's render calls took on the page in the same fight. The page draws nothing; it updates the matrices, finds what moved and posts it. Pictures in flight are capped at 3, as in the build.

Gavutu day, 63 bots, after 100 s, nine rounds of each in turn inside one fight, about 20 s each. Pictures finished by the card a second, and milliseconds between them:

| | run 1 (39 on foot) | gap median, p90 | run 2 (44 on foot) | gap median, p90 |
|---|---|---|---|---|
| three on the page | 61.6 | 16.1, 20.6 | 51.4 | 18.8, 23.7 |
| three in the worker | 65.8 | 14.7, 22.5 | 55.6 | 17.6, 24.5 |
| the same, nothing sent to the card | 77.5 | 12.8, 15.9 | 64.7 | 15.2, 19.0 |

Delay from the page's frame to the picture finished, median: 29 and 34 ms on the page, 33 and 40 in the worker.

The hand-over above is a plain walk (3.6-4.1 ms a frame, matrices included), dearer than the best prototype's. So two more runs had an arm with a hand-over as cheap as that one's: 1.4 ms and 290 KB after the matrices, 2.6-2.8 ms in all (`__arms` in `trial.js`):

| | run 3 (46 on foot) | gap median, p90 | run 4 (36 on foot) | gap median, p90 |
|---|---|---|---|---|
| three on the page | 51.4 | 18.5, 23.8 | 48.8 | 20.0, 26.1 |
| three in the worker | 55.0 | 18.2, 25.8 | 51.7 | 18.7, 25.9 |
| the same, cheap hand-over | 63.9 | 14.9, 23.7 | 55.6 | 17.5, 24.1 |

Pictures a 60 Hz screen could have shown (one a refresh, worked out from the same times): 56, 49, 50, 48 on the page; 53, 52, 46, 49 in the worker; 51, 51 with the cheap hand-over. No clear gain.

**Verdict: stop.** 6-8 % more pictures, 24 and 14 % with the cheap hand-over, against the 25 % asked for; p90 stays at 22-26 ms, and a picture is 3-9 ms later. All against the `drawthread=1` build, which on a real screen is about as fast as the normal page. An earlier run (49.6 against 48.1) had errors in the replay and is left out. The normal page without `drawthread` gave 55.1 in a match of its own (42 on foot).

Why so little:

- three's calls are the smaller part: 4-7 ms a frame, and the game's own work stays.
- Handing over costs the page 3-4 ms back.
- Sending the pictures to the card slows the page even from another thread: with nothing sent, runs 1 and 2 gained another 9-12 pictures a second. Which part of the sending does it was not looked into.

What the trial flatters: changes of materials and effects are not sent, and the scene's copy costs the worker nothing. What it is hard on: the walk is a plain one, and three's time in the worker includes writing the stream.

What a real port would have had to carry: 90 live uniforms in 22 files that read the page's state, 70 render-target switches in 13 files, 126 `needsUpdate` in 58 files, and about 4,000 materials.
