# Graphics presets

Players on fast gaming PCs reported struggling to hold 30 fps. Testing that
meant adding URL flags and reloading for minutes each time. This feature puts
the switches in Options > Video, where they take effect without a reload.

## What a preset sets

`viewer-4x/video-settings.js`:

- `RETAIL` holds the original game's Low, Medium and High rows (its Video*.con files).
- `PRESETS` adds our extras on top of those rows:
  - Low turns every extra off.
  - Medium turns Enhanced on, with water reflections off, surface detail Low, grass Low and dynamic light on.
  - High turns Enhanced on, with water reflections Low, surface detail High, grass High and dynamic light on.
  - **Classic** (`PERFORMANCE.classic = 4`) is retail High with every extra off:
    - no shadows or post effects;
    - no motion blur or water reflections;
    - no surface detail;
    - no grass, flowers, rocks or rubble;
    - no muzzle or explosion light.
- Any other mix reads Custom.
  - A mix stored before this change can also read Custom, because the presets now carry more rows.
- Two new rows:
  - `dynamicLight` (Video > Dynamic light) is the `FLASH.on` switch in `combat-light.js`.
  - `framePacing` (Video > Frame pacing) calls `setPaced` in `frame-pacing.js`. A `?pace=` flag in the URL wins over it.
- Fixed in passing: Surface detail (`detail`) was never saved before.

## Live switching

`video-apply.js` sets everything when a setting changes:

- `GFX.enabled` (`gfx-lab.js`) controls the sun's shadow map and the terrain and interior shading.
- `postFx.active` controls the post chain.
- `FLASH.on`.
- The pacer.

Enhanced graphics switches live only when the page started with it on. A page
that started without it has none of that pipeline built, so turning Enhanced on
there takes effect on the next level. When `?fx`, `?gfx` or `?suntune=1` is in
the URL, the URL decides instead.

## Finding the cause

Options > Video > Performance > **Performance panel** opens the in-game
diagnostics panel without `?diag`:

- live FPS;
- the frame split into game logic (CPU) and drawing (GPU);
- a Run benchmark button.

Earlier measurement (features/benchmark-63-bots) found that the limit is
main-thread JavaScript with 63 bots, not post effects (about 6 ms). The
presets help a machine that is limited by drawing. If Classic does not move
the number, the panel will show the CPU side as the cost.

The frame pacer holds a steady 30 fps once 60 does not fit. Turning Frame
pacing off shows the raw rate. A raw rate well above 30 means the pacer, not
the computer, set the 30.

## Tests

`tools/bf1942-models/tests/test_graphics_presets.py` checks three things:

- Classic is retail High with every extra off.
- The other presets keep the retail rows and read back as themselves.
- The new rows survive a save.
