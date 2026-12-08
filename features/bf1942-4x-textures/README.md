# 4x textures for every map (viewer-4x)

The owner upscales the game's textures 4x (Topaz Gigapixel) and wants them in
the `viewer-4x` copy of the game (port 5274). Berlin went first (2026-11-08,
see `bf1942-in-the-browser`, `hud-4x.js`); this round (2026-11-10) did
everything else.

## The round trip

1. `tools/export_rest.py` writes every texture the viewer draws outside the
   three Berlin zips into `BF1942-textures-except-Berlin.zip`: units,
   effects, HUD, and the 19 other maps. A picture identical to one in the
   Berlin zips is left out.
   - The game's files are DDS (DXT1, DXT3, DXT5) and TGA. The viewer stores
     them as WebP. The export writes JPG for opaque colour pictures and PNG
     for anything with transparency, data images, and anything 64x64 or
     smaller.
2. The owner upscales them in place. Gigapixel's output is named
   `<name>-4x-low_res-scale-4_00x.<ext>`. Each one replaced its original
   under the original name (3,659 files). Not all of Gazala and Midway was
   upscaled yet (228 files); those stay as they were.
3. `tools/install_rest4x.py` writes them into `viewer-4x` at every path that
   stored the picture. That covers the content-addressed texture store, the
   map folders, the level bakes' own copies of placed vehicles' textures
   (matched by name), and the HUD. The result was 3,387 files.
   `tools/restore_rest4x.py` puts the backups back. The backups are in
   `/Users/espen/Claude/BF1942-4x-install-backup`, outside the repository.

## Rules the install keeps

- **At most 2048 px a side for anything drawn in the world.** At 4x with no
  cap, Battle of Britain would hold about 5.8 GB of textures. With the cap it
  measured 678 textures and loads in 29 s, with no lost context.
  - Opaque store textures are saved as lossy WebP at quality 92 (the source
    is already JPG). Transparent ones are saved as lossless WebP, so the
    store grew from 587 MB to 941 MB.
- **Left alone:**
  - Terrain data: `heightmap`, `materials`, `shade` and `shadowbits`.
  - The `play/` menus' textures and map thumbnails, which draw at their own
    pixel size and don't load `hud-4x.js`.
  - Anything already 4x for Berlin. Gigapixel's copies of those come out
    16x.
- **The HUD:** every new HUD picture's original size went into the `SIZES`
  table in `hud-4x.js`, raising it from 247 to 345 entries, so each picture
  draws at its old size.
  - The optics overlays (1820x1024) went in at 2x. They are drawn to the
    screen's size, so they need no entry.
- **Transparent sprites:** Gigapixel fills see-through pixels with noise and
  can wash out thin coloured lines. Every install keeps the original colour
  under fully transparent pixels.
  - A sprite drawn in one colour throughout takes the original colour,
    enlarged, everywhere.
  - Afterwards, 35 sprites whose visible colour drifted (for example the
    Stuka and SBD bomb sights, which lost their orange) were rebuilt: the
    original colour enlarged, with Gigapixel's transparency kept.
  - Sprites of 16 px or smaller (soft glows and sparks) are a smooth
    enlargement of the original.
- **Measured:** opaque textures drift by 2.3/255 on average after the install.
  Gigapixel saved 768 PNGs as 256-colour palette images; the visible change is
  about 3/255.

## Checked

Battle of Britain and Wake were loaded in a muted test tab with bots. The
HUD showed at the right size (the US, British and Japanese soldier icons,
weapon icons, ticket flags, and the briefing screen's flags). The ground,
buildings, trees and sky drew without seams. The WebGL context stayed up, and
a frame rendered in 4 ms once textures had loaded.

## The expansion packs (2026-11-12)

After Road to Rome and Secret Weapons went into viewer-4x
([expansion-pack-installers](../expansion-pack-installers/README.md)), the
owner asked for their new pictures the same way.
`tools/export_packs.py <viewer-4x> <viewer> <out>` (`DRY=1` plans only)
wrote `/Users/espen/Claude/BF1942-expansion-textures` and its `.zip`:
1,771 pictures, 207 MB (1,410 JPG, 361 PNG).

**What counts as new:**
- **Store textures:** files in the content-addressed store that a pack's
  models, first-person rigs, kit parts, effects or level scenes use, and that
  no vanilla glb in viewer-4x uses. Those vanilla does use already have their
  4x copy at the same path.
- **HUD, loading, spotting and tree pictures:** a pack's own copies, unless
  they have the same pixels as vanilla's originals in `viewer/maps/_shared`
  (222 were).
- **Each pack level's own pictures:** terrain colour tiles, sky, water and
  minimap. Terrain data is left out, as before.
- **Lightmaps are left out too** (the owner, after the first export). They
  are drawn: each lightmapped static loads its own `lightmaps/*.png`, and
  vanilla's 4x copies are installed. But they are soft baked shadows that 4x
  mostly smooths, they were 1,609 of the first 3,380 files, and each costs 16
  times the memory at 4x. `LIGHTMAPS=1` puts them back. The heightmaps of
  the vanilla export were never installed: collision and the terrain's shape
  read the original.

**Folders:**
- `road-to-rome/`, `secret-weapons/`, and `both-packs/` for pictures both
  use.
- Under each: `units/` (vehicles, weapons, soldiers and kit, first person),
  `levels/<level>/` with a `levels/_shared/` for pictures several levels use,
  `hud/` and `effects/`.

**Files beside the pictures:**
- `manifest.csv`: original name, original size, transparency and users.
- `sources.json`: every viewer-4x path each picture stands for.

**For the install, when the 4x copies come back:**
- `viewer-4x/{models,maps}/mods` are symlinks into the canonical `viewer/`
  trees, which publish to production. Make them real copies first, so the
  4x pictures land only in viewer-4x.
- Store paths (`textures/...`) are viewer-4x's own and safe to write.
- The pack HUDs live under `/maps/mods/<pack>/_shared/hud/`. `hud-4x.js`
  sizes only `/maps/_shared/...` paths, so each pack HUD picture needs its
  original size (in `manifest.csv`) added to `SIZES`, or it will draw at 4x.
- The 2048 px cap holds as before. Some pictures are already 1024 px or
  more on a side (the largest is 1600).

### Installed (2026-11-12)

The owner's 4x copies came back beside the originals under Gigapixel's names:
1,771 pictures, every one exactly 4x, 337 PNGs as palette images, with
transparency kept. `tools/install_packs4x.py <export> <viewer-4x> <backup>
<log>` (`DRY=1` plans only) installed them by `install_rest4x.py`'s rules.

- **Own map folders first:** `viewer-4x/maps/mods` was a link into
  `viewer/` and is now viewer-4x's own folder, APFS clones of the two packs
  (`cp -Rc`, no extra disk until a file changes). A re-extract into
  `viewer/` no longer reaches viewer-4x's pack maps: re-clone them, then
  re-run the install, which skips what is already 4x. `models/mods` stays a
  link, because pack models hold no pictures of their own (only store paths).
- **Written:** 1,801 files from 1,752 pictures. 1,715 are at 4x; 86 are at
  2x, held to 2048 px a side. The 19 menu pictures were skipped (the play
  menus draw them at their own size).
- **Backups:** `/Users/espen/Claude/BF1942-4x-install-backup/packs`, 376 MB.
  `restore_rest4x.py <that folder> viewer-4x` undoes the install.
  `viewer/` still holds every original, so production is untouched.
- **HUD:** `hud-4x.js` `SIZES` grew from 345 to 456 entries: every pack HUD,
  loading and spotting picture, at its original size. Each size is read off
  the backups, so a re-run still finds them. Checked: the Natter icon is a
  512 px file drawn at 128, the jetpack bar 256 drawn at 64, and Italy's
  flag 64 drawn at 16.
- **In game:** Raid on Agheila drew the new ground, sandbags and HUD at
  their usual size, with 16 bots, and no texture failed to load.
- **Already a gap before this:** Raid on Agheila's spawners name a
  `KettenKrad` that the bake lists as unresolved. It is 404 on production
  too, so it is not new.

## Half-transparent texels (2026-11-12)

The owner: "the trees seem to be very bright at night scenes".

- **Not the lighting.** Leaf sprites are drawn unlit at twice their texture's
  colour, as retail draws them (`tree-foliage.js` `patchSpriteMaterial`,
  `features/tree-foliage-billboards`). Their textures are authored very dark
  for that.
- **The cause.** The installs put the original colour back only under fully
  transparent texels. Gigapixel had filled the soft, half-transparent edges
  with near-white. Doubled, those edges made each crown a pale glow, plainest
  against a night sky.
- **The fix: `tools/fix_semi_alpha4x.py`.** Every 4x texture that has an
  original to compare against and partial alpha keeps its own alpha, with
  colour:
  - the original's, enlarged (Lanczos), where its 4x alpha is under 160;
  - its own at 250 and over;
  - a smoothstep between.
- **Where the originals come from:** the install backups, then the canonical
  viewer for Berlin's.
- **Backups:** every changed file was copied first to
  `/Users/espen/Claude/BF1942-4x-install-backup/semi-alpha/`.
- **Scope:** 5,490 paired and 528 changed. They are leaf, branch and effect
  sprites, and some HUD icons with the same edge noise.
- **Measured:** the half-transparent texels' luminance, brightest tenth:

  | Leaf texture | Before | After | Original |
  |---|---|---|---|
  | `76dc2277` | 246 | 56 | 45 |
  | `f6c06663` | 246 | 50 | 42 |

- **Checked:** Kbely Airfield at night (5274) draws dark green crowns. A
  browser may keep the old files until a hard reload.

### Colour enlarged apart from alpha (2026-12-04)

The owner: a half-track hit by rockets "have some weird smoke effect bug".
Its damage smoke (`e_HanomagDamage`, the `e_muzs1_I` sprite, drawn
src ONE / dest InvSrcAlpha) was full of red, green and yellow specks.

- **The cause.** The three tools enlarged the original as RGBA with Pillow,
  which premultiplies. Where the enlarged alpha is a few of 255, the colour
  it gives back is quantised noise (255/0/0, 0/85/0, 127/127/0); where it is
  0, black. A sprite blended src-alpha hides both. One blended src ONE adds
  its colour whatever its alpha, so the noise showed as specks, and the
  black darkened the mostly-clear sprites whose original colour under the
  clear part is near-white.
- **The fix.** `fix_semi_alpha4x.py`, `install_rest4x.py` and
  `install_packs4x.py` enlarge the original's colour as RGB and its alpha
  apart. `fix_semi_alpha4x.py` now also gives fully clear texels the
  original's colour, and rebuilds a file it changed before from its backup
  (the 4x as installed), so a run can be repeated: a second run changes
  nothing.
- **Run:** 5,490 paired, 656 changed (the 528 of 2026-11-12 among them),
  backups under `/Users/espen/Claude/BF1942-4x-install-backup/semi-alpha/`
  as before. `e_muzs1_I` at 4x: no saturated texel left under alpha 16 (280
  before), the brightest 97 against the original's 93.
- **Checked:** Berlin, the Hanomag at 40 HP: grey damage smoke, no specks;
  at 7 HP its fire.

## The level previews (2026-11-13)

The owner: "in the map menu: only Berlin has the 4x texture on the preview
image of the map, didn't I make all of them 4x?" They were made and never
installed: `~/Claude/BF1942-textures/hud/map-thumbnails/*.png` (the 19 other
vanilla levels, 512 px) and the packs'
`~/Claude/BF1942-expansion-textures/{road-to-rome,secret-weapons}/hud/menu-thumbnails/*-4x-low_res-scale-4_00x.png`
(6 and 9). Each was checked to be the same picture as the 128 px preview it
replaces (mean difference about 5 of 255 on the opaque pixels, downscaled),
copied over it under the game's name in `viewer-4x/maps/_shared/hud/menu/thumbnails/`
and `maps/mods/{xpack1,xpack2}/_shared/hud/menu/thumbnails/`, and added to
`hud-4x.js` `SIZES` at 128x128 as Berlin's is. The 128 px originals are in
the session scratchpad's `thumbnails-backup/`. The Instant Battle page scales
a preview into its box and needs no entry; the in-game Escape menu reads it.
