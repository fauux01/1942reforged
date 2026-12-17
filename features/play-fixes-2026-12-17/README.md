# Play fixes, 2026-12-17

Four reports from play, all in `tools/bf1942-models/viewer-4x`. Checked in the
in-app browser on WebGPU, muted (`&noaudio=1&mute=1&shots=1`).

## 1. Hardcore (`?hardcore=1`)

| Report | Change | Checked |
|---|---|---|
| No score board on Tab | `page-input.js`: the two `!page.hardcore` gates on `c_PIShowScoreBoard` (keyboard and pad) are gone. | El Alamein: Tab shows the board. |
| No pause card | `map.html`: `.ui-paused` is hidden by the H/cinematic levels only when not hardcore (hardcore forces cinematic level 2). | P shows the card, alive and dead. |
| A view of where you died behind the class selection | `map.html` `draw()`: dead in hardcore, `bf-blackout` now hides the 3D canvas (`.bf-view`), the flare, scout, name tag and HUD canvases over a black `#stage`, rather than covering the page with a `body::after` overlay that had to lift for the spawn screen. It stays on while the spawn screen is up. | Death on foot and in a Sherman (`__damageVehicle`): black, card, then the class screen on black. |
| A death message first | A centred "You died / Enter: Class selection" card (`.bf-death-card`, the pause card's style) shows while dead and the spawn screen is not up, and not while paused. The spawn screen now opens by itself after 4 s (`local-player.js` `deathDelay`, was 0.55 s); Enter opens it at once (`page-input.js`). | Enter opened the screen ~1 s after death. |
| C cycles third person | Seats: `seat-camera.js` adopts `externalViews: false` into the server settings in hardcore, so no seat has a chase, front or fly-by view, and an aircraft gets no nose cam either (`noseCamOffset` is skipped for a plane in hardcore: C to the nose cam took the cockpit away). A tank's nose view, the gunner's sight inside the hull, stays. On foot: `soldier-view.js` `SOLDIER_3P_VIEWS` is off in hardcore (no foot chase view, none under the canopy). | Sherman and Corsair: C, F9, F10, F12 stay `cockpit`; on foot the cycle is `[inside]`. |

## 2. The sniper scope's eye shadow

The black gradient trailed a turn by about 1.5x the turn's speed and blacked
the scope out on any but a slow pan. `scope-feel.js` `SCOPE_FEEL.shadow`:
rate 3.2 -> 6, gain 5 -> 1.8, max 1.6 -> 0.6. Measured on the PiP scope (the
WebGPU default) as the gap between the shadow and the tube, in lens radii (the
hole is 1.3), over a steady 1.5 s turn:

| turn | before | after |
|---|---|---|
| 300 px/s | 0.32 | 0.06 |
| 900 px/s | 2.51 | 0.77 |

`pip-scope.js`'s own `OPTIC.shadow` spring adds 0.03 of that, so it stays.

## 3. Pause freezes the world

- **Look**: paused, the mouse's counts piled up in the look stage and the
  on-foot view drew them (`footLookPending`'s prediction), then landed on
  resume. `local-look.js` `lookDelta` drops the mouse while paused unless the
  free camera has it, and `map.html` `frameBody` resets the stage every paused
  frame (touch and pad feed it too). Checked: 10 look deltas while paused moved
  neither the aim nor the drawn camera, nor anything after P.
- **Ragdolls**: `ragdoll.js` `step(0)` still ran its Verlet pass, which carries
  the last step's velocity whatever `dt`. Now dt 0 is no step. Checked: a bot's
  ragdoll held its joints and age through 1.2 s paused and fell on after P.
- **Wall-clock effects**: rain and snow (`weather.js`), the blast, cockpit, MG
  and tank sight camera shakes, the smoke screens' lifetimes and the flag
  hoist's retry timer timed themselves off `performance.now()`. They read
  `game-clock.js` `gameNow()` now, which stands still while paused
  (`game-pause.js` sets it).
- **Not changed**: the fog's drift (`fog-tsl.js` `timerGlobal`, a few cm a
  second), the HUD's own pulses, and the bots' worker copy of the smoke screens.

## 4. Shoreline flicker from the air

Cause: the shore foam is opaque right at the waterline, where the sea's plane
meets the sand. Which of the two wins the depth test there flips from frame to
frame, and white foam on sand shows every flip. A seat's 0.1 m near plane
(`local-player.js` `SEAT_NEAR`) makes it about 5x worse than the 0.5 m the
2026-11-10 pass (features/water-look) measured under.

Fix, `water-look-tsl.js`: the shore foam fades in over the first 0.6 m of
depth, and the far water's 0.36 alpha floor at depth 0 is gone, so the line
where the depth test flips is clear water either way.

Measured with the counter the water-look notes describe (a pixel whose change
is not what its neighbours in time predict, summed RGB over 24), from a fixed
pose 260 m over Wake's beach, 640x400, moving 5 cm a frame, jumps a frame:

| | near 0.1 | near 0.5 |
|---|---|---|
| before | 242 | 147 |
| after | 87 | 83 |
| foam off (either) | 82-84 | |

The surf lines just off the beach still show.
