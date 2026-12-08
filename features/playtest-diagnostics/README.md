# Diagnostics for far-away playtests

The first playtest from outside (2026-11-19), on 1942reforged.com: "Aiming doesn't work and it rarely does, game on Anzio is 20 FPS, it is laggy and inconsistent performance, Tested on Microsoft Edge". The machine was Windows, a Ryzen 7 5700X, 16 GB and an RTX 3080. Nobody here has that machine, so the page now says what it sees (viewer-4x `diagnostics.js`).

- **The software-renderer warning** (always on, not under `?shots`). A browser drawing WebGL without the graphics card (acceleration switched off, or a GPU the browser blocklisted) reports a CPU rasteriser as its renderer. The game then crawls on any card. When the renderer (`WEBGL_debug_renderer_info`) matches `SOFTWARE_GPU` (SwiftShader, Microsoft Basic Render Driver, llvmpipe, softpipe), a banner says so and how to turn "Use graphics acceleration when available" back on. It was checked against six renderer strings: the three software ones match, and an RTX 3080 on Direct3D11, an M1 Max on Metal and a Radeon do not.
- **`?diag=1`:** a panel at the bottom left, refreshed twice a second, with a Copy report button (JSON). It shows:
  - the browser and the GPU it reports, and whether that GPU is software;
  - the canvas size, the device pixel ratio, the screen's refresh and whether the page is full screen;
  - the frame rate over the last 10 s, average and the worst 5 %;
  - the CPU and GPU milliseconds per frame (`frame-pacing.js` `drawnFps`) and the rate the pacing holds;
  - the mouse: locked or not, raw or accelerated (`page-input.js` `mouseReport`);
  - the right button: presses seen, presses that reached the aim, and the last reason one was refused (`pageInput.aimStats`: console, chat, command wheel, mouse not captured, not on foot, weapon bar up, weapon hidden);
  - the stored video settings.

Not explained yet: why aiming "rarely" works on that machine and why Anzio runs at 20 fps there. The report is what will say.

## What the report found: the pacer held 30 fps on a bad GPU timer (2026-11-19)

The owner's four runs on 1942reforged.com (Brave on an M1 Max, Anzio, 2752 x 1736, no bots), with `?diag=1`:

| link | fps | GPU timer | paced to |
|---|---:|---:|---:|
| normal | 33.6 | 29.8 ms | 30 |
| `&gputimer=0` | 59.7 | off | 60 |
| `&pace=0` | 60.0 | 22.4 ms | none |
| `&fx=0` | 60.0 | 4.5 ms | 60 |

The GPU timer (`EXT_disjoint_timer_query_webgl2` around the frame) read 22 ms for frames the screen showed sixty a second, so it over-reports on this machine. The frame pacer took `max(cpu p75, gpu p75)` as a frame's cost and so chose 30 fps. The post-effect chain inflates the timer most (4.5 ms with `fx=0`) without limiting the real frame rate. Render scale and window size never changed anything, because the pacer, not the pixels, was the limit.

A first local look agreed:
- a frame's wall time with a 1-pixel `readPixels` to sync was 14 ms at 3376 x 2136 and 15.9 ms at 1688 x 1068;
- per-render timer queries summed to 88 ms a frame, with 4 ms on a 1 x 1 target.

**Fix (`frame-pacing.js`):**
- The GPU timer no longer sets the beat. It still shows in the readout and the report, and `?gpupace=1` puts it back for comparison.
- What lowers the beat besides the CPU's cost is real lateness: the gaps between frames drawn at the current beat. If their 75th percentile is later than the beat by more than half a refresh (`LATE_SHARE`), that gap counts as the frame's cost. The window is cleared whenever the beat changes, so a try at a faster beat is judged on its own frames.

**Simulated** (node, 40 s of 60 Hz callbacks):
- 6 ms CPU with the timer saying 30 ms: 60 fps (was 30).
- 25 ms CPU: 30 fps.
- 6 ms CPU but a GPU that truly takes 25 ms a frame, the browser's frames delayed accordingly: 30 fps, with the usual short tries at 60.

Published the same day. The playtester's 20 fps on Edge with an RTX 3080 is below the pacer's 30 floor, so something else costs there too; their report with the new pacing will say.

## The touch controls on a desktop (2026-11-19)

`map.html` showed the touch controls (FIRE, JUMP, the sticks) if the page loaded in a window 720 px wide or narrower, or on any device with touch points. The owner opened a link in the app's 350 px browser pane and widened it after; the controls stayed over mouse play until a reload. Now they follow the main pointer: `(pointer: coarse)`, or touch points with no fine pointer anywhere. `?touch=1` forces them on and `?touch=0` off.

## The aim that stuck without the pointer lock (2026-11-19)

A playtester on Windows: "aiming is wonky. If I switched, then fired and press right-click, I could get it to work but it always stuck in right-click mode until I switched back." The owner, who plays full screen with the pointer locked, could not reproduce it. Both of the owner's `?diag=1` reports also read `mouse: locked false`.

**Cause.** Aiming down the sights is hold-to-aim: the right button's press sets `aimHeld` and its release clears it (`page-input.js` `buttonChange`). The release was only heard on the canvas. With the lock held every mouse event targets the canvas, but without it (the browser refused it, Esc dropped it, or the click that asks for it has not landed yet) the cursor is free. A release over the HUD, the minimap or the page around the canvas went to that element, and nothing cleared `aimHeld` until a weapon switch reset it.

**Fixes:**
- **The in-play press captures the pointer to the canvas** when the lock is not held (`setPointerCapture`), so its release comes back to the canvas.
- **A document-wide safety net:** any `pointerup` on the page that the canvas did not get clears a held aim or trigger whose button is no longer down (respecting OPTIONS > ACCESSIBILITY's aim toggle).

**Checked** (Berlin, `?shots&diag=1`, three rounds): the right press raised the aim (`aimHeld` true), it held through a move with the button still down, and a release dispatched on `document.body` lowered it. The panel read "right clicks 3, reached aim 3".
