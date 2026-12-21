# Files over Cloudflare's 25 MiB limit

1942reforged.com is Workers static assets, and Cloudflare refuses one file
over 25 MiB. Gavutu-Tanambogo's level bakes were 77 and 73 MB (its 2 m ground
from the cliffs work, `features/gavutu-tanambogo`, has four times the vertices
of any other level, plus the caves and the causeway), so the site build
stopped. Every other level was under 25 MB (Essen, the largest, 24.6).

Two parts, done 2026-12-22.

## 1. One copy of each repeated buffer view (lossless)

A bake writes a buffer view per accessor, so Gavutu's 64 terrain tiles carried
64 copies of one index list (11.8 MB) and one UV grid (8.0 MB), and more.
`bf42/glbdedupe.py` points accessors whose views hold the same bytes (same
stride and target) at one view and keeps one copy. Every accessor reads the
same bytes after as before (`_check_same` checks each one before the file is
written).

| level | before | after | gzip (what the site ships) |
|---|---|---|---|
| Gavutu | 76.5 MB | 51.8 MB | 31.3 -> 20.3 MB |
| Gavutu night | 73.4 MB | 50.0 MB | 29.9 -> 19.6 MB |
| Wake (measured, not rewritten) | 19.1 MB | 12.2 MB | |

GLTFLoader gives accessors on one view arrays over the same memory, and page
code writes some geometry in place: `heightfield.js` turns a terrain tile's
index to match the lattice, `capture.js` repaints flag cloth UVs. So every
loader made through `shareTextures` (every page loader) copies shared arrays
apart after a load (`shared-textures.js` `unshareBuffers`, a GLTFLoader
`afterRoot` hook). The file is smaller; memory is as before. On Gavutu after
the change no glb attribute shares memory with another, and the bench frame
and the picture are the same.

It runs only when asked: `optimise_mesh.py ... --dedupe`. The older `viewer/`
page (mesh.bfstats.io) has no `unshareBuffers`, so a deduped glb must not go
to that tree. Run it on viewer-4x trees, after a bake, with the usual
optimise pass:

    python3 optimise_mesh.py viewer-4x/maps/gavutu/scene.glb --mesh-root viewer-4x --dedupe

Not yet run on the other levels: all 4x levels would shrink by about a third
(Wake 19.1 -> 12.2 MB), a re-optimise and a deploy.

## 2. A file still over the limit goes up in parts

`deploy_list.py --site` used to refuse any file over 25 MiB, measuring the raw
glb, though a glb ships as its gzip twin (`deploy/worker.js` answers the glb
path with it). It now measures what ships, and a shipped file over 24 MiB is
written as `<shipped>.part0`, `.part1`, ... (each at most 24 MiB) and listed
in `deploy/split.json`: `{ "<path>": { parts, bytes, type, encoding } }`.

The Worker answers a path in `split.json` by fetching the parts from the
static assets in order and streaming them as one response
(`FixedLengthStream`, so the Content-Length is right and the loading bar
moves), with the glb's `Content-Encoding: gzip` where the parts are its gzip
twin. No page, loader or the desktop app changes: they ask for the same URL.

`--part-mib N` splits at a smaller size, to test the join: at 8 MiB, 30 files
split (glbs and three textures), and every joined response decoded to the
original file's sha256 (`tests/worker_split_harness.mjs`, which runs
`worker.js` under Node against the upload folder). `wrangler dev` would not
start in the agent's shell (`spawn EBADF`), so the join is tested in Node, not
in workerd, and not yet live.

Tests: `tools/bf1942-models/tests/test_split_large_assets.py`.

## Left

- The join on the live site: checked only in Node. After the next deploy that
  carries a split file, compare `curl` of the path with the local file.
- A Range request to a split file gets the whole file (no 206).
