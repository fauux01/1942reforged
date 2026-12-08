You are picking up a frame-rate optimisation task on my browser game, 1942 Reforged: an unofficial, heavily modified Battlefield 1942 remake in three.js. The previous session ran out of tokens. Read this, then `features/bot-performance-plan/README.md` (rounds 1-5, everything measured so far), before changing anything.

## Where things are
- Repo: `/Users/espen/Claude/ww2-game/bfstats`. The game is `tools/bf1942-models/viewer-4x` (the main edition, git-untracked). `viewer/` is the older upstream tree; leave it alone.
- Local dev server: http://localhost:5274 (preview "bf1942-4x"). LAN: port 5280, room server 8797.
- Live site: https://1942reforged.com (Cloudflare Workers static assets). To publish:
  1. Run `python3 deploy_list.py --site out/deploy-4x/site` from `tools/bf1942-models`.
  2. Run `npm run build`, then `npm run deploy`, from `tools/bf1942-models/deploy`.
  3. Always ask me before publishing.
- After code changes, run `./scripts/verify.sh --skip-e2e` from `bfstats`. Three failures are known and expected: test_audit_sides, the Custom Game dialog version test, CrossHairColorTests. Two Johnson LMG tests in test_animstates sometimes fail too.

## House rules
- Never commit or push to git.
- No emojis.
- Feature notes go in `features/<name>/README.md`, with a line in `features/README.md`.
- Test muted (`mute=1`) and briefly. Close your test tabs, but never the last tab: closing it stops the 5274 server.
- It must run well on Windows and Linux too, not just my Mac.
- Bot rules stay generic, never per-map patches.

## The goal
Anzio with 64 bots at a steady 60 fps on my M1 Max (Brave, 60 Hz screen, about 3256x2224 at dpr 2). The frame pacer only holds 60 or 30. It drops to 30 when CPU p75 goes over about 16.7 ms, so every heavy frame must stay under that.

## What I see right now (live site, round 5 published)
On Anzio with 64 bots, the diagnostics panel (`?diag=1`) reads:
- fps 29.7 average, paced 30;
- CPU 17.9 ms, GPU 19 ms.

It felt worse than before rounds 4 and 5, and it was like that on foot too, not just in a jeep. The previous session could not reproduce a regression in its hidden test pane: round 4's merge cells and round 5's changes measured neutral or better there. But that pane is throttled and noisy, and it does not show what my screen does. Treat "is it worse?" as an open question, and settle it on my machine with A/B links, not in the pane.

## Done so far (details in the README)
1. Bot sensing on alternate ticks, hull box caching, sun shadow redrawn every 2nd frame.
2. Hulls skip the renderer's second matrix walk; late passes skip it too.
3. Merged far bots update only their bones.
4. Static scenery:
   - one depth-only shadow mesh per cell (`?shadowmerge=0` turns it off);
   - shared materials merged;
   - merge cells 96 m to 384 m (`STATIC_BATCH.cell` in `static-batch.js`, no URL switch yet).
5. Small per-frame costs and garbage:
   - audio volumes;
   - a warm-trickle walk spike;
   - corpse checks;
   - vehicle merge checks;
   - seat bodies;
   - closures and allocations in the collider sweep and bot routing/sensing.

   The headless seeded match trace was byte-identical before and after.
6. Started, not yet published or verified by eye: `map.html` `drawCockpitGlass` now renders only the visible glass meshes from a small `glassScene` instead of the whole scene again (`?glasswhole=1` restores the old pass). It runs without errors in a jeep. Check it visually: canopy and windscreen glass drawn over the fog, nothing missing, no double draw.

## The plan
1. **Settle the regression on my machine.**
   - Add a URL switch for the merge cell size (for example `?sbcell=96`).
   - Give me links on the live site: normal, `&sbcell=96`, `&shadowmerge=0`, `&staticbatch=0`.
   - I will read fps/CPU/GPU off `?diag=1` at the same spot and stance.
   - If one of them is clearly better, revert or retune that change.
   - Also consider the GPU: 19 ms at that resolution may be the real limit now. The pacer paces on frame arrival gaps, not the GPU timer (`?gpupace=1` restores the timer). The bigger 384 m cells and whole-cell shadow meshes draw more triangles than the old per-mesh culling did. Check triangles and GPU time at my resolution with `?perf=1`.
2. **Find what CPU frames over 16.7 ms are made of on my machine.** Measured in the pane:
   - Renderer: about 6 ms, half of it `setProgram` per-draw uniform uploads, plus the `projectObject` walk over about 4,000 nodes.
   - Bots' tick: about 17 % of frame time. That is `bot-referee` -> `bot.js` `tick`: sensing, decision, soldier brain.
   - `updateBotVisuals`: about 9 %. That is animation mixers and seated bodies.
   - Many hot AI functions get deoptimised and recompiled repeatedly (`node --trace-opt --trace-deopt`). Stabilising object shapes may help.
   - The garbage collector runs about every 20 frames, at about 1.2 MB a frame.
3. **Then the bigger structural option, if still needed:** run the simulation and AI in a Worker (phase 2 of the plan in the README).

## How to measure
- `?perf=1` puts per-phase CPU timings in `window.__perfFrames`. `?diag=1` shows the panel, and Copy report gives JSON.
- `?shots=1` exposes the test hooks: `__renderOnce(w,h,dt)`, `__deploy`, `__teleport`, `__enterSeat`, `__staticBatchCtl`, `__vehicleDetail`, `__colliderRef`.
- The hidden pane throttles frames. Step them with `__renderOnce`, and keep each JS call under 45 s.
- The JS Self-Profiling API (`new Profiler`) works on localhost.
- Test URL: `http://localhost:5274/map.html?map=Anzio&mod=xpack1&team=2&mode=CoOp&botCount=64&mute=1&shots=1&perf=1`
  - Wait about 25 s.
  - Send an Enter keydown/keyup to pass the briefing.
  - Then run `__deploy.setTeam(2); __deploy.setKit('assault'); __deploy.selectAny(); __deploy.spawn()`.
- Headless: `node sim/run.mjs --viewer viewer-4x --map anzio --maps viewer-4x/maps/mods/xpack1 --models viewer-4x/models/mods/xpack1 --bots 64 --time 60 --seed 3 --doctrine commander --out <dir> --quiet`, run from `tools/bf1942-models`.
  - Compare `trace.jsonl` byte for byte to prove an AI refactor changes nothing.
  - Use `runtime.wallMs` in `summary.json` for speed.

End every finished reply with the LAN links:
- Host: http://192.168.10.144:5280/map.html?map=Berlin&mod=bf1942&room=LAN&name=Host
- Guest: http://192.168.10.144:5280/map.html?map=Berlin&mod=bf1942&room=LAN&name=Guest
