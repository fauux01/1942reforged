# Texture cache (viewer-4x, 1942reforged.com)

The owner, 2026-12-07: each map is ~300 MB to load, every map, though the maps
reuse most assets.

## What was measured

- One cold El Alamein load on 1942reforged.com: 421 MB, ~4.5 min; 314 MB of it
  is 411 `/textures/` files (the 4x upscales).
- El Alamein then Tobruk in one browser: 1 of Tobruk's 286 textures came from
  cache, though the two scenes share 81 MB of them. Reloading the same level
  re-downloaded nearly all of it. The files are `immutable, max-age=1y`; at
  300-400 MB a level the browser's HTTP cache simply evicts them.
- The 21 vanilla scenes need 888 MB of distinct textures; one at a time they
  sum to 2.8 GB.

## What changed

- `viewer-4x/texture-cache-sw.js`: a service worker that answers same-origin
  `GET /textures/*` from Cache Storage (`textures-v1`) and stores each whole
  200 it fetches. Nothing else goes through it.
- Registered from the head of `map.html` and `play/index.html` (the menu runs
  first, so the level page is already controlled).
- `deploy_list.py` lists it in `ENTRIES`: it is registered by URL string,
  which the tracer cannot follow.

## Measured (localhost:5274, headless Chrome, fresh profile)

| Load | Textures fetched from the server |
|---|---|
| El Alamein, first | 411 |
| Tobruk, next | 77 (of 452) |
| El Alamein, again | 0 |

## Notes

- The 4x install rewrote store files in place under their original hash
  names. If that happens again, bump `CACHE` in the worker; activation deletes
  the old cache.
- Not persisted with `navigator.storage.persist()` (Firefox would prompt), so
  the browser may still drop the cache under disk pressure.
- The app's built-in browser pane refuses service workers; test in Chrome.

## Live, 2026-12-07 (1942reforged.com, version 219d1a5a, headless Chrome, fresh profiles)

| Load | No service worker | With service worker |
|---|---|---|
| El Alamein, cold | 159 s | 142 s |
| Tobruk, next | 40 s | 39 s |
| El Alamein, again | 11 s | 11 s |

In desktop Chrome with a roomy cache the HTTP cache already kept the
textures (Tobruk fetched 103 MB, the repeat 0), so the worker made no
measurable difference there. The eviction measured above was the app's
built-in browser pane. The worker only pays off where the browser's own
cache is small or evicts (low disk, heavy browsing between sessions).

## The texture store (2026-12-07)

The owner: whether each map still downloaded about 300 MB of images. What El
Alamein loaded, 411 files, 314 MB:

| | Files | MB |
|---|---|---|
| lossless WebP, alpha used | 124 | 174 |
| JPG terrain tiles (El Alamein's own, 4096 px, kept on purpose) | 64 | 108 |
| lossy WebP | 174 | 22 |
| lossless WebP, no alpha | 49 | 10 |

- The 4x install (`features/bf1942-4x-textures/tools/install_rest4x.py`)
  re-encodes the owner's upscaled JPG/PNG: any texture whose original had a
  texel below alpha 255 became lossless WebP. Vehicle textures carry a shine
  mask in alpha, so nearly all of them did: ~5 MB a 2048 px texture, 10.8 MB
  for 4096 px `mg42_r`. ImageOptim's output is not what is served.
- 12 textures loaded twice (~50 MB): the level's scene and
  `viewmodels/skins/<level>.skin.glb` named pixel-identical copies under
  different store names. Store-wide: 31 pairs, 75 MB.

`tools/bf1942-models/lossy_store.py` (tests: `tests/test_lossy_store.py`)
re-encodes every lossless store WebP of 64 KB or more as lossy WebP q92 with a
lossless alpha plane (`alpha_quality=100`, `exact`), kept only when at least
20% smaller, alpha identical and mean visible RGB drift under 3/255. It merges
pixel-identical copies and repoints the glbs. New files take new names (the
name is the pixels), so the year-long `immutable` caching is never wrong. Old
store files stay; glbs are written as new inodes with fresh `.gz`/`.br` twins.

Run on viewer-4x: 3,517 named store files 1,875 MB -> 1,257 MB (576
re-encoded, 31 merged), 934 glbs rewritten in 20 min. Originals in
`/Users/espen/Claude/BF1942-4x-install-backup/lossy-store` (copy them back to
undo). El Alamein's textures: 314 MB -> 177 MB (108 of it the terrain).
`shots/*-compare.png` (before | after, model browser and the El Alamein spawn
screen): mean screen difference 0.02-0.12/255 on the vehicles; the level shot
differs only where water and palms move.

Run it again after any future 4x install (`lossy_store.py viewer-4x --dry-run`
first).

Live 2026-12-07 (version f0626bda, headless Chrome, fresh profile, no
service worker): El Alamein cold 159 s / 419 MB before -> 66 s / 245 MB;
Tobruk right after it 28 s / 78 MB (cold on its own: 48 s / 165 MB). No
texture or scene request failed; the two optional `Stationary_*.cockpit.glb`
probes 404 as they always have (no such files exist on either site).

## The owner's JPGs (2026-12-07)

The 4x install decoded each upscaled, ImageOptim'd JPG and saved it as WebP
q92, so the served copy was larger than the owner's file in 728 of 815
matched textures (98 MB of JPG served as 127 MB). PNG sources are the other
way round (591 MB of PNG served as 256 MB of WebP) and stay WebP.

`tools/bf1942-models/jpg_store.py` (tests: `tests/test_jpg_store.py`) finds,
for every opaque store WebP a glb names, the owner's JPG for the same game
texture (`manifest.csv` of `~/Claude/BF1942-textures` and both
`BF1942-expansion-textures` folders, by the glb image's name) and serves its
exact bytes when it decodes to the same picture (same size, mean difference
under 2.5/255) and is smaller. The JPG enters the store as `<pixel key>.jpg`;
`lossy_store.rewrite` repoints the glbs, sets `image/jpeg` and moves those
textures off `EXT_texture_webp` (dropped from the lists once unused).
`BF1942-1.6-textures` is left out (loading screens, another manifest layout).

Run on viewer-4x: 1,254 textures, 358 MB of WebP -> 231 MB of JPG, 738 glbs
rewritten; originals in `/Users/espen/Claude/BF1942-4x-install-backup/jpg-store`.
Base Sherman and Panzer IV are unchanged (their sources are PNG).
`shots/market_garden-jpg-compare.png`: the same frame but for the moving
flak and planes.
