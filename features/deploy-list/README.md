# The deploy list for the main edition

The owner, 2026-11-18, planning a temporary 1942reforged domain on Cloudflare: build the list; 4x is the main edition and includes LAN and future multiplayer.

`tools/bf1942-models/deploy_list.py` writes `out/deploy-4x/manifest.json` (git-ignored): what of `viewer-4x` goes online, and why everything else stays home.

```bash
python3 tools/bf1942-models/deploy_list.py
```

## What is in the tree

`viewer-4x` is 24,471 files with its links followed. One link brings in files from the old tree: `models/mods` points at `viewer/models/mods`, the Road to Rome and Secret Weapons models, which the 4x levels load. There are 5,871 files behind it. The LAN game has no files of its own: `lan_game.py` serves this same tree on port 5280. The old tree (`viewer/`, 17,547 files) is a separate edition and none of it is on the list.

## The list (2026-11-18)

| | paths | bytes |
| --- | ---: | ---: |
| Shipped | 21,020 | 5.12 GB |
| ... of them unique (`canonical`) | 13,914 | 4.45 GB |
| ... byte-identical copies (`aliases`) | 7,106 | 0.67 GB |
| Code and its small assets (`site`) | 664 | |
| Data trees (`assets`: `maps/`, `models/`, `textures/`) | 20,356 | |

Left out:

| Files | Why |
| ---: | --- |
| 3,324 | pre-compressed `.gz`/`.br` twins. The host compresses; the 1,879 glb twins take 1.19 GB to 0.40 GB if the uploader sends them as `Content-Encoding: gzip` (`gzip` in the manifest maps each file to its twin) |
| 98 | shared textures no shipped glb points at |
| 23 | code no entry page reaches: the model browser's and kits page's modules (`model-*.js`, `kit-*.js`, `index.css`, `kits.css`, `OrbitControls.js`, ...) |
| 2 | the model browser and kits pages (`index.html`, `kits.html`) |
| 4 | the retail wordmark `ui/assets/logo.png` (kept locally to switch back), `tex_uris.txt`, `.DS_Store`, a font licence text |

**Where the copies come from:**
- **The expansions' model trees (3,970):** each ships the original game's sounds, model data and models again.
- **The expansions' map trees (1,167) and the shared map folder (987):** music and effects repeated per pack.
- **The per-level water textures:** one 5.7 MB normal map twelve times, for example.

An alias's canonical copy is picked shared folder first, then the vanilla tree before an expansion's, then the shorter path.

## How it decides

- **Code is traced, not listed.** The trace starts at the three pages a player opens: `welcome.html`, `play/index.html` and `map.html` (the LAN game and a room are `map.html?room=`). It follows every reference:
  - in code: `import`, `export ... from`, `import('...')` and `new URL('...', import.meta.url)`;
  - in pages: `<script>`, `<link>` and `<img>`, plus the import map (`three` is `vendor/three.module.js`);
  - in CSS: `url()` and `@import`.
  
  There is no computed `import()` anywhere in the tree, so the trace is complete. A static import counts only at the start of a line, and nothing is stripped first. The first cut stripped comments, read the `/*` of `Controls/*.con` inside a `//` comment in `play/controls-screen.js` as the start of a block, and lost `controls-preview.js` and three modules under it. What is left can only over-count: a path a comment names ships.
- **The folders the code builds names into ship whole:** `fonts/`, `icons/` and `ui/assets/` (`asset(`art/${dir}.jpg`)`).
- **The data trees ship whole,** since levels and models are named from data. Every level folder is a row of its tree's `maps.json` (20 vanilla, 6 Road to Rome, 9 Secret Weapons), so none is unexported. The one exception is `textures/`, the shared store `optimise_mesh.py` fills: a texture ships only if a shipped glb's image URIs name it.
- **The 4x tree uses no `glbs/` store** (no `sha` in its `models.json`, `viewmodels/index.json` or `poses/index.json`). The `glbs/` blobs in `~/.cache/bfstats-mesh-remote` are the old tree's.

## The room server

The manifest's `server` section is the room server as `server/three-hook.mjs` resolves it with `SIM_TREE=viewer-4x`. It is 24 of its own modules and 110 game modules from `viewer-4x`, and **none from the old tree**. The hook answers a `../viewer/` import from the main tree where the main tree has the file, so a module only the old tree had would have run from there; `fromOldTree` names any such module. The server is not static hosting: online it needs a process that holds WebSockets (a VPS, or a port to Durable Objects), and it reads the same `maps/` and `models/` files the list ships.

## Checked

- **A staged copy:** `deploy_list.py --stage DIR` linked the 21,020 shipped paths, each alias to its canonical file. It was served with `serve_viewer.py 5276 DIR --no-remote`, so nothing could come from mesh.bfstats.io.
- **What loaded:** the welcome page and the menu; Berlin CoOp and Road to Rome's Anzio CoOp, each to the briefing, then spawned in.
- **Two misses (404),** both probes that fall back by design, not gaps in the list:
  - `models/Stationary_mg42.cockpit.glb`: no tree has it, and the page tries for a cockpit interior.
  - `models/mods/xpack1/poses/gaits/strafe.gait.glb`: `foot-body.js` asks the mod's tree first, then vanilla's.
- **Online,** the model viewer's top bar on `map.html` (hidden in play) links to `index.html` and `kits.html`, which are not shipped.
- **Tests:** `tests/test_deploy_list.py` covers the trace (the `/*` case among them), the textures, the aliases, the twins, the server's borrowings and the stage.

## Publishing to 1942reforged.com (2026-11-18)

The owner bought 1942reforged.com on Cloudflare Registrar and chose to host the whole site on Cloudflare. Multiplayer is off on it: disable multiplayer for now, since hosting it from a home Mac would be a security risk. A room server on the owner's own Mac, reachable from the internet, was the alternative, and was turned down.

- **`tools/bf1942-models/deploy/`** holds:
  - the Worker (`worker.js`) and its config (`wrangler.jsonc`, the Worker `reforged-1942`);
  - `package.json`, which pins wrangler 4.156.2 (a release two weeks old at the time);
  - `aliases.json`, written by the builder.
- **To publish again:** `npm run build` writes the upload folder (`deploy_list.py --site out/deploy-4x/site`), and `npm run deploy` publishes. wrangler sends only files whose contents changed.
- **Static assets.** The upload folder is Workers static assets: the canonical files, hard-linked from the tree, 14,157 on the first deploy, against the free plan's 20,000. Cloudflare serves them without running the Worker.
- **The Worker runs only for paths that are not a file:**
  - `/` redirects to `/welcome.html`, since the tree's `index.html` is the model browser and is not shipped;
  - an alias is answered with its canonical file (`env.ASSETS.fetch`);
  - `/netcode` answers 503, "Multiplayer is off on this site for now";
  - `www.` redirects to the bare domain.
- **The domains.** `1942reforged.com` and `www.1942reforged.com` are custom domains on the Worker (`routes`, `custom_domain: true`). Cloudflare makes their DNS records and certificates.
- **The upload folder carries what only the volume had.** `serve_viewer.py` fetches a file the tree lacks from mesh.bfstats.io and keeps it in `~/.cache/bfstats-mesh-remote`; the public site has nowhere to fall back to. So the builder adds the cached files under `maps/`, `models/` and `textures/` that the tree lacks (284 on 2026-11-18). The cache's `glbs/` store blobs are the old tree's and are left out. Among the 284 was `maps/_shared/hud/menu/custom-game-layout.json`, which the menu loads on start.
- **`site-config.js`** (viewer-4x) is `{ multiplayer: true }` in the tree, so the LAN game is unchanged. `deploy_list.py --site` writes `{ multiplayer: false }` into the upload folder. With it:
  - `<html>` gets `mp-off`, and `ui/theme.css` hides every `[data-tab="multiplay"]` and `[data-more="multiplay"]`;
  - `play/front-end.js` never opens the MULTIPLAYER tab (`?tab=multiplay` lands on singleplayer) and does not preload it;
  - `map.html` sends a `?room=` or `?sidecar=` link back to `play/index.html` before the match is built.
- **Checked before publishing.** A copy of exactly the shipped paths (`--stage`, aliases as links, the public `site-config.js`) was served with `--no-remote`. The menu loaded its 70 battlefield rows with no 404, and the MULTIPLAYER buttons were hidden (8 in the page, none shown). The `wrangler deploy --dry-run` passed: 50 KB gzipped for the Worker and its alias table.
- **Also fixed:** `play/front-end.js` set the tab title back to `BF1942.exe` on every tab switch; it is "1942 Reforged" now.

### The first deploy (2026-11-18)

- **Upload:** `wrangler deploy` sent the 14,157 files in 1,216 s, then attached `1942reforged.com` and `www.1942reforged.com` as custom domains (version `0c95510e`).
- **One change straight after.** `html_handling` went from `auto-trailing-slash` to `none` (version `726e6501`, no files re-sent). Cloudflare had redirected `/play/index.html` to `/play/`, and the game's addresses should be served as written.
- **Checked from the command line,** with the address pinned (`curl --resolve`):
  - `/` 302 to `/welcome.html`;
  - `/welcome.html`, `/play/index.html` and `/site-config.js` 200, the last the public one (`multiplayer: false`);
  - the alias `maps/_shared/hud/menu/fonts/standard6.json` 200 from its canonical copy;
  - `/netcode/rooms` 503;
  - `/index.html` 404 (not shipped);
  - `/maps/berlin/scene.glb` 200 as `model/gltf-binary`.
- **Compressed in transit (2026-12-07, version 89619bcf).** `write_site` ships each glb only as its gzip twin (`bf42/glbgz.ensure` rebuilds a stale or missing one first), so the glb path is no static asset and `deploy/worker.js` answers it with the twin as `Content-Encoding: gzip` (`encodeBody: "manual"`), aliases included. El Alamein's scene: 20.7 MB -> 7.7 MB on the wire, bytes identical after decoding; a client without gzip gets the plain file from Cloudflare. Live, fresh Chrome profile: the HTTP bytes outside `/textures/` fell from 105 to 66 MB on El Alamein and from 42 to 30 MB on Tobruk (Tobruk 39 s -> 32 s). Every glb request now runs the Worker: ~33-42 a level, against the free plan's 100,000 a day. `wrangler dev` cannot serve the full 15k-file folder locally (spawn EBADF); test the Worker on a small copy.
- **`www.` is not always redirected.** A path that is a file is served on `www.` as is, because the Worker runs only for paths that are not files; only a non-file path (`/`) is redirected to the bare domain. Both work.
- **The in-browser check waited on DNS.** The local router (192.168.10.1) had cached "no address" for the bare domain from before it had one, while 1.1.1.1 answered at once.

### The first match online (2026-11-19)

The owner's first battle on 1942reforged.com (Berlin, 64 bots): weapons appeared in hand and bots in the scene 5 to 10 seconds into the match; the scene should be fully loaded during the loading screen. The LAN guest had seen the same weapon delay, since a guest also loads every file over the network; from a local disk all of it arrives before the briefing.

- **What loaded late.** Measured on the live site: 304 requests and 32.7 MB came after the briefing. They were the first-person weapons (`models/viewmodels/*.fp.glb`; one 3 MB rig took 12.8 s), the soldiers' poses and gaits, the kit gear (`*.kit.glb`), sounds and their textures.
- **Fix 1: the briefing waits for the bots.** Each bot already started loading its weapons' data and its body at creation (`map.html` `onBotCreated`). Those loads are now kept (`botLoads`, `botsLoaded()`), together with the body's kit (`bot-visuals.js` `wear` keeps `vis.dressed`). `level-load.js` holds the loading picture on them at the soldiers step, capped at 60 s (`MATCH_READY_CAP_MS`).
- **Fix 2: the kit's weapons load during loading.** The same hold starts `preloadKitWeapons(team)` for the side the player joins, instead of waiting for the deploy screen.
- **Fix 3: the kit's weapons load in parallel.** `arms-rig.js` `preloadRigs` fetched a kit's rigs one after another. It now starts every fetch at once, then compiles and uploads one at a time as before.
- **Fix 4: holds added late now count.** The texture queue can drain and call `end()` before the soldiers step, and the briefing gate took a copy of the holds at that moment. `progress.js` now waits for holds added while the gate is open (`allHolds`).
- **Measured locally** (Berlin, 64 bots), sampled within 150 ms of the briefing: 64 of 64 bot bodies built and the assault kit's 4 rigs loaded. Before fix 4, 15 of 64.
- **A bug in the multiplayer switch.** The `site-config.js` guard on `map.html` had landed in the first, classic inline script, where `SITE` is not defined. It threw there (`ReferenceError`) and stopped that script's send-a-bare-visit-to-the-menu redirect. It now sits in the module, after the module's own `params`.

**Not found yet:** the owner saw a Russian assault soldier who showed a metallic texture on parts of the body. The checks so far:
- Every Russian soldier material had its texture, none failed to load, and all are unlit (`MeshBasicMaterial`).
- Only the DP machine gun carries the engine's envmap flag.
- The far bots' merged texture sheets had no blank tiles.

Seen after everything had loaded, nothing was wrong. The owner saw it in the first seconds of a match whose bots were still loading.

**A risk for ad blockers:** 9 shared textures sit under `textures/ad/` (the store files by the hash's first two letters), and filter lists commonly block `/ad/` paths. They are used by Gazala, Battle of Britain, Midway, Raid on Agheila, Invasion of the Philippines, Bocage, Market Garden, Omaha Beach, Hellendoorn, Eagle's Nest, Anzio and Mimoyecques, and by the Priest's per-level paint. Not changed yet.

## The WebGPU build of three (2026-12-14)

The first deploy with WebGPU on by default went out without
`vendor/three.webgpu.js`: map.html names it only inside the import map it
writes from a script, which the trace cannot follow, so every page 404'd on
it and stayed black. It is now an entry in `ENTRIES`, like the service
worker. Redeployed within minutes (version 74880879); Wake loads live on
WebGPU with the new ocean.
