# Bodies sink in water, and the loading bar's number

The owner, 2026-11-18:
- "the green loading progress usually don't align with the number %."
- "when falling to your death on water, or dying in water, looks like you're dying on ground. Should sink ... probably easier to just sink slowly?"

## The loading bar (viewer-4x `progress.js`, `load-tracker.js`)

The modern loading screen drew its bar and its number from two different places:
- The bar glides on the compositor to where the current build phase is headed (`load-tracker.js` `glide`), so it keeps moving while the page's own work blocks the main thread.
- The number was the tracker's own figure for the time so far.

When a phase ran longer than the last load of that level did, the bar reached the phase's end and held there while the number climbed slowly underneath it. The owner's El Alamein load showed 49 % under a bar at about 87 %.

**Fixes:**
- **The number is read off the bar.** `setPct` shows the further of the tracker's figure and the bar's drawn position (its computed `scaleX`), held below 100 until the load is done. While the main thread is blocked the number still cannot change; it catches up to the bar on the next update.
- **A load in a hidden tab is not remembered.** A background tab's timers and frames are throttled, so its phase times are whatever the browser allowed. A hidden test load saved El Alamein's terrain phase as 35 s and Battle of Britain's warm-up as 18 s. The next load glided by those times and held the bar far from the number. `load-tracker.js` now skips `finish()`'s write when the page was hidden at any point of the load. The two bad entries were removed from the in-app browser's `bf42-load-manifest`.

## Bodies in water (viewer-4x `ragdoll.js`, `bot-visuals.js`, `world-collider.js`)

**Cause.** `WorldCollider.cast` stops at the water plane for a ray that starts above it. The ragdoll's joints cast down for their floor, so a body in the sea lay on the surface as if on land. The non-ragdoll corpses' `groundBelow` used `surfaceHeight`, which includes the sea, so it kept them on the surface too.

**Fixes:**
- **`WorldCollider.castSolid`:** `cast` without the sea, with the same arguments and the same shared hit record. Ragdolls and `groundBelow` use it, so the floor a body finds under water is the seabed.
- **Ragdoll water** (`RAGDOLL.water = { sink: 0.35, drag: 5, maxSeconds: 45 }`): a joint under `waterLevel` keeps `exp(-drag*h)` of its speed per substep and falls at the gravity that leaves it at most `sink` m/s. A fall into the water is stopped within a fraction of a second, and the body then sinks slowly. A body with any joint under water may simulate up to 45 s; it sleeps once it lies still on the bottom.
- **Non-ragdoll corpses** (a swimmer's `swimDie` clip, a far bot, a thrown body): `fallCorpse` uses `sinkSpeed()`, the same law, below the surface.

**Measured** (El Alamein, a swimmer killed over 11 m of water, bed at 4.97 m):
- The pelvis sank at 0.36 m/s, from 15.6 m to 5.8 m in 27 s.
- At 30 s it was asleep on the bottom, lying flat: joints between 4.81 and 5.61 m.

The non-ragdoll path was not exercised in a page.

## The frame rate in Brave against the in-app browser

Not a code change. In the in-app browser the game draws with "ANGLE Metal Renderer: Apple M1 Max" at `devicePixelRatio` 2, with no stored OPTIONS > VIDEO settings (the defaults). Each browser keeps its own settings and load timings in its own local storage. The things that differ by browser are listed in the reply to the owner, with a console line that prints the same figures in Brave for comparison.
