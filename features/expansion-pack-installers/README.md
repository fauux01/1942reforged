# Expansion packs from their installers (2026-11-12)

The owner downloaded The Road to Rome and Secret Weapons of WWII as Windows
setups (`Battlefield_1942_The_Road_to_Rome_Win_Setup_EN`,
`Battlefield_1942_Secret_Weapons_of_WWII_Win_Setup_EN`) and asked for both
"decompiled and integrated": the new maps, vehicles, weapons, classes and
countries.

The pipeline already knew both packs (`mod_pipeline.MODS` `xpack1`, `xpack2`;
[swrtr-asset-audit](../swrtr-asset-audit/README.md),
[sw-rtr-behaviour](../sw-rtr-behaviour/README.md)). Their trees had been built
on the Linux box and published to mesh.bfstats.io. The Mac's install held only
each pack's `Mod.dll`, with no archives, so nothing could be extracted here,
and the 4x game's `models/mods.json` listed vanilla alone.

## Unpacking the installers

Each download is an Inno Setup `.exe` plus `Game Files/data.bin`, a FreeArc
archive holding the mod folder. Nothing on the Mac reads FreeArc. The tool for
it is `tools/bf1942-models/unpack_freearc.py`, which uses only the standard
library and numpy. It runs with `--list`, or with `--out "<game>/Mods"`.

- **Layout:** one stored header block, then the solid data blocks, then a
  directory block and a footer block. Each block has a descriptor with a
  signature, type, method string, sizes and CRC, and its packed bytes end
  where the descriptor begins. Integers are FreeArc's variable-length kind:
  the count of low 1-bits gives the number of extra bytes.
- **Methods used by both packs:**
  - `storing`: directories.
  - `dict:<n>kb:75%+lzma`: the text files. The DICT stage passed the text
    through, after a 4-byte `DF` header.
  - `exe+delta+lzma:<n>mb`: everything else, one solid block. It is undone in
    three stages:
    1. Raw LZMA1 (lc 3, lp 0, pb 2).
    2. FreeArc's delta filter (`Compression/Delta/Delta.cpp`). The filter
       stores tables of fixed-width records with the unchanging columns moved
       first and the rest diffed byte by byte with carries. Each run of
       adjacent diffed columns is undone as a cumulative sum of little-endian
       integers.
    3. 7-Zip's x86 BCJ over the whole stream (FreeArc's `exe`,
       `Compression/LZMA2/C_BCJ.cpp`). liblzma has the same filter but runs it
       only in front of an LZMA filter, so the data takes a fast LZMA2 round
       trip.
- **Checked:** every file of both packs matches the CRC-32 in the directory
  (RtR 45 entries, SW 44). Re-running the tool into a scratch folder
  reproduced the installed RtR files byte for byte. The installed `Mod.dll`s
  are the 1.6 patch's and were kept; the tool never overwrites a file.
- **Contents:**
  - RtR (`Mods/XPack1`, 334 MB): Anzio, Baytown, Cassino, Husky, Salerno and
    Santo Croce.
  - SW (`Mods/XPack2`, 529 MB): Eagles Nest, Essen, Gothic Line, Hellendoorn,
    Kbely Airfield, Mimoyecques, Peenemunde, Raid on Agheila and Telemark.
  - Both also hold Movies, Music, `lexiconAll.dat` and their archives.
- **Tests:** `tests/test_unpack_freearc.py` covers the variable-length
  integers, the dictionary sizes, and a delta round trip against a port of
  FreeArc's encoder. The round trip includes a diffed run wider than 8 bytes.

## Extracting on the Mac

The recipe is the existing one:
`mod_pipeline.py run --mod xpack1|xpack2 --all-own-levels`, writing into
`viewer/{models,maps}/mods/<id>`. Two things on this Mac stopped it:

- **`bf42/glbbr.py` found no brotli.** python.org's macOS Python never
  searches `/opt/homebrew/lib`, and the fallback names were Linux's
  `.so.1`. `_open` now also tries the Homebrew and `/usr/local` dylibs.
  Before the fix, every level bake's optimise pass failed (6 of 6 on RtR).
- **The `thumbs` step needs Playwright in `ui/node_modules`, which this Mac
  never installed.** Thumbnails are the models page's browse cards; the game
  draws none. The step was skipped (`--only-steps manifest_final`). The
  browser gates (`render`, `behaviour`) did not run for the same reason, so
  levels read `unverified`, and they were checked by hand in the 4x game
  instead.

The trees came out at 107 models, 6 maps and 123 poses (RtR) and 127, 9 and
105 (SW). SW's static gate holds no blocker or major. RtR's holds one finding, Anzio's `Seagulls_01..03`. Their geometry
is in no archive of the retail game, so the real game draws no seagulls there
either (accepted as `report-template-not-in-install`).

## Into the 4x game (viewer-4x)

- `viewer-4x/models/mods` and `viewer-4x/maps/mods` are symlinks to the
  canonical `viewer/` mod trees, so a re-extract reaches both games.
- New texture-store blobs are copied into `viewer-4x/textures` with
  `rsync --ignore-existing`, which never replaces a 4x picture. RtR added 653
  (167 MB). A pack texture byte-identical to a vanilla one has the same hash,
  so it already draws the owner's 4x version. SW added 841 more (207 MB).
- Each pack's row is copied from `viewer/models/mods.json` into
  `viewer-4x/models/mods.json`, which puts it in the mod picker.
- The pack HUDs live under `maps/mods/<id>/_shared/hud`, which `hud-4x.js`
  does not resize, so they draw at their own pixel size.

## Checked in the 4x game

Each map was loaded muted with 32 bots and waited on for 22 s. The checks:
the level drew, all 32 bots were up, and the kits and vehicles came from the
pack.

| Map | Armies (kits seen) | Vehicles placed (sample) |
|---|---|---|
| Anzio | US vs Italy | - |
| Baytown | Britain vs Italy | - |
| Cassino | Free French vs Germany | - |
| Husky | Britain vs Italy | - |
| Salerno | US vs Germany (Italian engineer kits) | M11-39, StuG, M3 Grant, M3 GMC, Wespe, Priest, Mustang, BF109 |
| Santo Croce | Free French vs Germany | M11-39, StuG, BF110, Mosquito, Spitfire, M3 Grant, M3 GMC |

| Map (SW) | Armies (kits seen) | Vehicles placed (sample) |
|---|---|---|
| Eagles Nest | US vs German Elite | T95, Sherman T34 (Calliope), Sturmtiger, HD XA42 |
| Essen | British Commandos vs German Elite (jetpack) | C47, AW52, Wasserfall, Flakpanzer, LVT4 |
| Gothic Line | US vs Germany | T95, Sherman T34, Sturmtiger, Defgun |
| Hellendoorn | Commandos vs German Elite (jetpack) | Natter, Goblin, Schwimmwagen, LVT4 |
| Kbely Airfield | Commandos vs German Elite (jetpack) | Ho 229, HD XA42 |
| Mimoyecques | US vs Germany | Wasserfall, Ho 229, Goblin, AW52, C47 |
| Peenemunde | US vs Germany | Natter, Ho 229, Wasserfall, Tiger, Goblin |
| Raid on Agheila | Commandos vs German Elite (jetpack) | Greyhound, M4A1, Flettner, Krupp, RocketPlatform, MunitionsPanzer |
| Telemark | Commandos vs Germany | C47, Schwimmwagen, LVT4, Raft |

Every level asks for its `assets.json` (the prefetch list
`capture_level_assets.mjs` writes in a headless browser) and gets a 404. That
file is optional, and the 4x tree's vanilla levels have none either.

Anzio's briefing ("Conquest - Assault map", US vs Italy) and spawn screen
(412 tickets a side, five classes, the level's own map) drew. The pane was
hidden, so frames were stepped through `__mainLoop` and `__renderOnce`.

## Aiming down the sights on the packs' guns

The tuner (`?adstune=1`, `viewer-4x/ads.js`) works on any gun in hand by
name, and both packs load vanilla's guns under vanilla's own names (`Mp40`,
`K98`, `WalterP38`, `Sg44`, ...). So the owner's rows for those apply on the
packs' maps unchanged.

Each pack's export reports were read to find its own iron-sight guns (a
`zoom` with a `fov` and no `scope`):

| Pack | Guns |
|---|---|
| RtR | Breda, Stengun |
| SW | Stengun, BrenLMG, Gewehr42, Shotgun, K98RifleGrenade |

They are listed in `PACK_IRON_SIGHT_GUNS`. The tuner's "not tuned yet" line
puts the guns of the pack being played (`?mod=`, else the mod picker's
choice) ahead of vanilla's.

Two kinds of gun are left out:
- `Gewehr43_zf4` keeps retail's scope.
- `K98Bayonet` and `No4Bayonet` have no sight: their right button stabs
  ([sw-rtr-behaviour](../sw-rtr-behaviour/README.md)).

Checked on Telemark: a Commando aiming the BrenLMG got the panel, with the SW
list in it.

The owner tuned all six on 2026-11-12, and their rows are built into
`ADS.tune`: Breda, Stengun, BrenLMG, Gewehr42, Shotgun and K98RifleGrenade.
Gewehr42's row is zeros (it sat right as found), kept so the checklist counts
it as done. A browser's own tuner edits still sit over these rows until `0`
resets a gun.

## One menu, and the 4x changes carried over (2026-11-14)

The owner: "I want all maps to be available in one menu, so the expansion
packs can just be enabled without showing it". The packs' levels are now rows
of vanilla's Instant Battle list and the packs leave the CUSTOM GAME picker
(`mods.js` `MERGED_PACKS`). The 4x-only data that had been written into
vanilla's tree alone was carried into the packs or given a vanilla fallback:
the strafe legs, the Bren on Road to Rome's British assault, the confirm box
plates, the page's added sounds and the Bren's sound entry. The detail is in
[wishlist-2026-11-13](../wishlist-2026-11-13/README.md), fourth batch.

Rule for later: the packs' `models/mods/<id>` trees are symlinks to the plain
`viewer/` trees, while `maps/mods/<id>` is the 4x tree's own. A local mod that
writes into vanilla's `models/` or `maps/_shared/` must either give the page a
fallback to vanilla's file or write the same change into each pack's
`maps/mods/<id>/_shared/`.
