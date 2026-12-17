# 1942 Reforged handoff · 17 December 2026

Start in `tools/bf1942-models/viewer-4x`. This is the edition served by [1942reforged.com](https://1942reforged.com). The sibling `viewer` is a separate edition. The owner wants WebGPU only for testing. WebGPU is selected automatically on supported browsers. Check that the actual backend is WebGPU before trusting a capture.

## Where we left off

[Public main at handoff](https://github.com/fauux01/1942reforged/commit/e0198b491217dc173d56ab2ed10f38c82104e788) and the live site both include the shoreline work. All three deployed files matched the tested files on both domains. Cloudflare version `afa032fa-d27d-4a50-a993-fe75cf26b1f8`. No pending game release from this session. Check current history before using this snapshot as a baseline.

| Commit | What to look for |
| --- | --- |
| `e0198b49` | Shoreline waves. `level-load.js` fills a distance field when terrain is available. `water-look.js` builds it, packs foam cells into ripple alpha and estimates swimmer height. `water-look-tsl.js` moves the mesh and shades the foam. Keep CPU and vertex wave phase and height aligned. |
| `0addbb23` | `aircraft.js` turns an airborne wreck's nose toward velocity while preserving bank. `world-vehicle-tick.js` removes lift. `vehicle-wrecks.js` handles impact, fire, sinking and sliding. |
| `ac600648` | `gpu-post.js` contains non-finite HDR input before bloom and blur spread it. The idle composite selects the live image so stale blur cannot black out the frame. |
| `86751ba6` | `level-sky.js` preserves per-map tuned fog distances when extending visibility. Keep the player's view-distance control and map weather intact. |

Earlier landmarks on public main include `5f661ccc` for Hardcore, team balance, tanks and crashes, `a3683f34` for bot movement, sight lines and targeting, and `e97083f6` for spawn warmup and flight performance. Conquest intentionally keeps weighted flags. A low flag count alone does not imply ticket bleed.

## What still needs real-world confirmation

- **Wake visibility.** Local and live screenshots looked very different. The shoreline release did not edit weather or video settings. The owner paused this investigation and asked to preserve the slider. `video-settings.js` stores `bf42-mesh-video` per browser origin. Host, port and browser profile matter. The actual two saved values were never confirmed. If revisiting, match camera, browser, view distance, render scale and map before changing code. On a clean Wake run, 100% gave fog 75–450 m and camera far 525 m. At 300% these were 225–1,350 m and 1,575 m. Other maps can have absolute overrides in `gfx-lab.js`.
- **Battleaxe black octagons.** On Mac, injecting a 4×4 invalid HDR patch reproduced the shape and persistence. The final reduced blur target went from 502 invalid pixels to zero with the patch. The original Windows source of bad pixels remains unknown. If it recurs, collect GPU, driver, browser and whether suppression or a scope preceded it. Check active blur and the first clear frames afterward.
- **Surf.** The 25 m reach is distance from land. Camera distance separately controls fine bubbles, broad moving crests and distant averaging. Check Wake at beach level, at a grazing angle and in motion from aircraft. Captures reached 515 m above water at 300% view distance. Those isolated shots used zero bots and do not establish performance in a full round.

## Reproduce and verify

From the repository root, serve the local edition on loopback. Reuse the same origin for comparable settings.

```sh
python3 -m http.server 5321 --bind 127.0.0.1 --directory tools/bf1942-models/viewer-4x
```

[Wake with 63 bots](http://127.0.0.1:5321/map.html?map=wake&team=2&mode=Conquest&botCount=63). For diagnostics only, append `&shots=1`. Read `__renderer.backend.isWebGPUBackend`, `__videoApply.settings.viewDistance`, `__scene.fog.near`, `__scene.fog.far` and `__camera.far` after loading.

Run the relevant checks in a second terminal from the repo root. See `CLAUDE.md` for repository verification and `scripts/verify.sh`.

```sh
node tools/bf1942-models/tests/aircraft_crash_harness.mjs
python3 -B -m unittest discover -s tools/bf1942-models/tests -p 'test_vehicle_wrecks.py'
node tools/bf1942-models/bench_63.mjs --url http://127.0.0.1:5321 --map wake --runs 1 --warm 60 --secs 30
```

For performance work, also fly El Alamein and play Battleaxe with 63 bots. Capture the first 10 seconds separately from warm play. Record browser, GPU, resolution, DPR, render scale, view distance, median and p99 frame time and 1% low FPS. The goal is steady 60 FPS (16.7 ms). A fixed camera can miss cockpit, ADS and rapid-turn stalls.

## Publishing without losing other work

Read the publishing section of `CLAUDE.md`. The local checkout was on `local-mods`. The public remote is `fauux` (`fauux01/1942reforged`). `origin` is upstream. The ordinary index can show unrelated changes and deletions. Leave it intact. The documented GitHub script snapshots the whole tree. For scoped releases here we used a fresh temporary Git index seeded from the current public main, staged only reviewed paths, checked the staged diff, then used a normal fast-forward push to public main. Never reuse a session's old index as a new release base.

When the owner requests publication, check the full deployment scope. The site build includes other work in the viewer and extracted assets that Git omits. Staging can share hard links with source files. Rebuild after file replacements or additions, inspect the upload list, verify the remote commit and compare decoded live files on both hostnames with the tested copies. A successful upload alone does not prove the edge has switched.
