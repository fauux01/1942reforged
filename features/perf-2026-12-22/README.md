# 63 bots at 60 fps on WebGPU, the highest settings

**Status:** built and measured 2026-12-22 in `viewer-4x`. Not published.

Players reported low frame rates in full matches, down to 20 fps after a few
minutes at 1080p. This pass measured whole matches (the player spawned and in
the fight, 63 bots, Graphics High, Effects High, 4x textures, View distance
400 %) and took the cost out where the frame spent it.

Measured on an Apple M1 Max with 32 GB, 1920x1080, vsync off, 45 s of the
fight from 10 s after the spawn, one run each, old and new in turn. Two fights
are never the same, so the draws stand beside the rate:

| Map | fps | draws | JavaScript ms | 1 % low fps | frames over 40 ms | graphics process |
|---|---|---|---|---|---|---|
| Berlin | 51.6 -> 69.6 | 508 / 528 | 15.9 -> 11.8 | 12.2 -> 21.0 | 36 -> 18 | 7.0 -> 4.8 GB |
| Wake | 38.6 -> 54.4 | 869 / 634 | 23.4 -> 16.9 | 13.9 -> 20.6 | 47 -> 10 | 6.5 -> 3.8 GB |
| El Alamein | 46.8 -> 64.5 | 612 / 523 | 18.1 -> 13.5 | 11.2 -> 23.7 | 30 -> 11 | 13 -> 7.4 GB |
| Gavutu | 46.8 -> 51.7 | 541 / 529 | 19.4 -> 18.0 | 15.0 -> 22.4 | 16 -> 12 | 7.0 -> 4.9 GB |

These are averages with vsync off. The heaviest seconds still run at 40-50 fps,
so 60 is not held throughout: on Wake and Gavutu it is not the average either.

The reported fall over a match was measured on El Alamein, four minutes each,
frames per second over 15 s:

| | start | 1 min | 2 min | 3 min | 3 min 45 s | frames over 40 ms |
|---|---|---|---|---|---|---|
| before | 51 | 52 | 42 | 40 | 40 (35 at worst) | 110 |
| after | 67 | 54 | 49 | 47 | 51 (46 at worst) | 43 |

It fell to 35-40 there, not to 20. The fall is the fight growing: the world's
step goes from 1.1 to 3.0 ms and the whole simulation from 3.6 to 6.8 ms. The
same growth is still there after this work, from a lower start. The graphics
process stood at 13 GB before and 7.5 GB after; neither climbed in the last
three minutes by more than some 0.3 GB.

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

## How to measure

`tools/bf1942-models/bench_63.mjs --play --map wake --secs 240 --video '<json>'`
plays a match: the player spawns, moves and is kept alive, and `t+` lines give
the frame rate every 15 s. `--inject` and `--eval` run a script in the page
before and after. Only runs of the same length compare: a fight grows.

The frame gaps are read off the clock (`bench.js`). The browser's stamps with
vsync off keep a beat of their own, and two frames of 20 ms read as 36 and 4;
the 1 % lows of earlier rounds carry that.

## Open

- **60 is not held.** JavaScript on the main thread is what is left: 13-20 ms a
  frame in a full fight, some 9 of it drawing and 5 the simulation. The next
  large step is moving the world's simulation off the main thread, as the bots'
  thinking already is.
- The world's step grows over a match (above). What grows was not traced.
- Each kind of merged man still builds one shader (34 ms) the first time he is
  seen.
- Not measured: another machine, a screen with vsync on, or a match longer than
  four minutes.

What the picture gives up: men are merged from 6.5 m instead of 15, the sea's
mirror leaves out what is under three of its pixels, and a kind of thing met for
the first time may show a few frames late.
