# Patch 1.6 content (2026-11-23)

The owner read that official patch 1.6 added "the Johnson LMG and France" and
asked whether the remake had them. It turned out the Mac's install was
retail **1.5** (`Mods/bf1942/init.con`: `setCustomGameVersion 1.5`), so the
4x game had none of 1.6's content. The owner then asked for all of it: "I
want everything from IL-2 to the new vehicles, maps etc. Bug fixes you can
ignore for now".

## What 1.6 added

The patch's own readme (December 17, 2003; reproduced on PCGamingWiki's file
page for 1.6.19) and the archives agree. There is no France: the new army is
**Canada**. The fandom wiki's "France" is a mix-up; the only French soldiers
are Road to Rome's (Cassino, Santo Croce), unchanged.

| Content | Where in the patch |
|---|---|
| **Liberation of Caen**, a new map: Germans vs Canadians (and a British skin), Conquest only, no bot AI files (like Aberdeen) | `Mods/bf1942/Archives/Bf1942/Levels/Liberation_of_Caen.rfa` (35.7 MB, 465 entries) |
| **The Canadians**: soldier, five kits, voices, flags and HUD art | `Objects.rfa` `Objects/Soldiers/CanadianSoldier`, `Objects/Items/CanadianKit/*`; `sound_001.rfa` `sound/*/Canadian/*`; `menu.rfa` `menu/texture/{conp,flag,flag_ticket,icon_flag,baseflag_conp}_can.dds`, `soldier/icon_can_*`, `kits/icon_assault_canadian_selected.dds` |
| **Johnson M1941 LMG** (the Canadian assault kit's weapon) | `Objects.rfa` `Objects/HandWeapons/JohnsonLMG`; `StandardMesh_001.rfa` `Johnson_*`; `texture_001.rfa` `Johnson_M1.dds`; `animations.rfa` `JohnsonLMG.ske`; `w_johnson_fire*.wav` |
| **Sexton** self-propelled gun, **Lynx** scout car (Canadian, on Caen) | `Objects/Vehicles/Land/{Sexton,Lynx}`, their meshes, textures and track skins |
| **KettenKrad** (German, on Caen; also placed by Raid on Agheila) | `Objects/Vehicles/Land/KettenKrad` |
| **Il-2** replacing one Yak-9 on Kursk and Kharkov | `Objects/Vehicles/Air/Ilyushin`; `Kursk_003.rfa` (3 spawns), `Kharkov_003.rfa` (4) |
| A carrier anti-aircraft gun | `Objects/Vehicles/Sea/Carrier_AA_Base`, `AA_Carrier_*` meshes |
| **Battle of Britain Objective Mode** | `Battle_of_Britain.rfa` `ObjectiveMode/*`, `GameTypes/ObjectiveMode.con`, `Objects/ObjectiveFactory` |
| **Invasion of the Philippines** revised | the Japanese destroyer's ObjectSpawn moved and turned 155.2 -> -39.9 degrees; team 1 ticket bleed 10 -> 8 a minute; its own loading screen |
| **Raid on Agheila** (Secret Weapons) | `XPack2/.../Raid_on_Agheila.rfa`, byte-identical to the copy the Mac already had |

Not in 1.6.19: Kasserine Pass and Truk (in `build_mods_manifest.py`'s
`RETAIL_LEVELS`, a later install's).

## The installer

`battlefield_1942_patch_v1.6.19.exe` (280,829,212 bytes, sha256
`694fd15a...c735b9d9`) is an InstallShield **Package For The Web** stub. REA
reads it as a plain PE and has no reader for what follows, so
`tools/bf1942-models/unpack_installshield.py` decodes it with the standard
library:

- **Overlay:** after the last PE section, a 4-byte length, a 5,530-byte
  obfuscated PFTW settings block (skipped), then a plain Microsoft Cabinet.
- **Cabinet:** one MSZIP folder (`CK` + raw deflate per block, window carried
  between blocks) holding `Disk1/`: `data1.hdr`, `data1.cab` (1.9 MB),
  `data2.cab` (277 MB) and InstallShield's own setup files.
- **InstallShield 6 set** (`ISc(`): the file table in `data1.hdr`
  (0x57-byte descriptors, 220 files, 24 directories), each file in its volume
  as 2-byte-length raw-deflate chunks. None is obfuscated.

```bash
python3 tools/bf1942-models/unpack_installshield.py <exe> --list
python3 tools/bf1942-models/unpack_installshield.py <exe> --install "<game>" --backup <dir>
```

`--install` writes only game data (`Mods/bf1942/...`, and `XPack1/...`,
`XPack2/...` under `Mods/`), backs up each file it replaces, and skips files
already identical. Checked: `--extract` reproduced the first hand extraction
byte for byte, and `--install` over a clone of the 1.5 tree gave a tree
identical to the one patched by hand. `tests/test_unpack_installshield.py`
covers MSZIP's window carry-over, the IS6 chunks and size check, and the path
mapping.

## The Mac's install

`/Users/espen/Claude/ww2-game/Game Files` (what
`~/.wine/drive_c/EA Games/Battlefield 1942` links to) is now 1.6.
`Game Files 1.5 backup` beside it is an APFS clone of the 1.5 tree taken
first; swapping the two folders undoes the upgrade.

Against 1.5 the patch replaced 43 files (every base archive it ships, all
base `_003`s, XPack1's `menu_001.rfa` and `Mod.dll`), added
`Liberation_of_Caen.rfa`, and left 39 identical. Every 1.6 base archive holds
every entry its 1.5 copy did (one replaced texture, `menu/texture/scoreboard.dds`).

## Into the 4x game (2026-11-23)

### The bake, in a sandbox

`viewer-4x` holds the owner's 4x pictures under their original store names,
and is hard-linked into `out/deploy-4x/site`, so nothing was extracted into it
directly. The build root was `/Users/espen/Claude/BF1942-1.6-build` (outside
the repo): the working tree's `tools/bf1942-models` code, with `viewer` an
APFS clone of `viewer-4x` and the pack model folder cloned too.

- `mod_pipeline.py run --mod bf1942 --levels Liberation_of_Caen
  Battle_of_Britain Invasion_of_the_Philippines Kursk Kharkov --no-gates
  --no-behaviour-new`, with the four existing level folders moved aside so
  they re-bake (Kursk and Kharkov place the Il-2 through their spawners, the
  Philippines' destroyer moved, Battle of Britain gained a mode: all glb
  changes, not layers).
- **The texture store has to be the canonical 1x one.** The optimiser checks
  that a store file holds the pixels its name says; the 4x store fails that
  for every picture (766 at the first run). The sandbox store was a clone of
  `viewer/textures`, plus viewer-4x-only keys for the glbs that need them;
  wherever a step then rewrote one of those at 1x, the 4x copy was dropped
  from the sandbox store and the step re-run (a loop did it; four rounds).
- Not run: `hud` (vanilla's pack is built by the HUD extractors directly, and
  the 4x pack is the owner's), `thumbs` and the browser gates (no Playwright
  on this Mac, as in the expansion-pack round). `v_levels` and `v_static`
  passed; `v_harness` failed on node harnesses that failed before this work.
- `models/pip/*-ads.glb` (hand-made scope pictures) and the M91 files are not
  extraction output and never pass the optimiser's check; they were set aside
  in the sandbox and are untouched in viewer-4x.

### The install

An allow-list, every replaced file backed up to
`/Users/espen/Claude/BF1942-1.6-build/install-backup`, every write a rename
(so the deploy staging's hard links keep the old bytes):

- **New:** 1,260 files (Caen's level folder, the 1.6 models, poses, rigs,
  sounds, voices, and new store keys only, so no 4x picture was replaced).
- **The four re-baked levels:** 20 files replaced; 392 pictures kept their 4x
  copy because the new 1x picture equals the original the 4x install backed up.
- **Tables merged add-only** (a key or list item is added, an existing one
  kept; only the five levels' own `levels` entries are replaced): `maps.json`,
  `models.json`, `kits.json`, `loadouts.json`, `vehicle-ai.json`,
  `vehicle-sounds.json`, `collision-meshes.json`, `part-mobility.json`,
  `damage.json`, the effects reports, the voice tables, the pose and gait
  indexes, `viewmodels/skins.json`, `bot-names.json`.
- `maps/_shared/effects.glb` replaced: the new one adds the five 1.6 bundles
  (KettenKrad fire and damage, Lynx damage, Sexton muzzle, Il-2 scrap) and
  points at the store, where all 72 of its older pictures are already 4x.
- **HUD:** the 1.6 sprites (Canadian control point, base, minimap, ticket and
  team flags, soldier icons, the Canadian assault kit icon, the Johnson, Lynx,
  Sexton, KettenKrad, Il-2 and Pak40 icons, Battle of Britain's objective
  sprites) and their `hud.json`, `soldier-icons.json` (`canadiansoldier`,
  nation `can`), `minimap-icons.json` and `minimap-level-icons.json` entries;
  `flagMeshNation` gained `can`. Caen's in-game menu row and its thumbnail
  (`hud/menu/menu-levels.json`, `thumbnails/liberation_of_caen.png`).
- **Secret Weapons:** Raid on Agheila's spawners name a `KettenKrad` the 1.5
  install never had. `mod_pipeline.py reextract --mod XPack2 KettenKrad` built
  it into `viewer/models/mods/xpack2` (which viewer-4x links to), and the
  pack's vehicle AI, sound, part-mobility and collision tables gained it.

### Code

- `ui/map-copy.js`: nation `can` (Canada), the `liberation_of_caen` row, and
  Caen in `ART`, with Bocage's pictures copied in as `art/` and `preview/`
  placeholders until the owner's own.
- `optic-overlay.js`: a Canadian scout's No.4 scope takes the British reticle.
- `ui/assets/flags/can.webp`: the owner's weathered Canadian Red Ensign
  (1921-1957 pattern, the flag Canadian units used in 1944), 2000x1310 taken
  to the other flags' 960x629.
- `gfx-lab.js`: the owner's `suntune` row for `liberation_of_caen` (low warm
  sun at 56/25.5, brown fog ending at 540 m, light rain from 60 degrees).
- Strafing needs nothing new: the strafes are one shared bundle
  (`gaits/strafe.gait.glb`, `soldier-actions.js` `STRAFE_BUNDLE`) on the
  biped's legs, and `CanadianSoldier` has the same 55 skeleton nodes as
  `BritishSoldier`.

### 4x pictures

The owner upscaled the export (`/Users/espen/Claude/BF1942-1.6-textures`,
158 pictures) with Gigapixel. Each original was matched to the viewer-4x files
holding the same picture (same size or a smaller copy the bake made, in any of
eight rotations and flips, mean difference under 4/255), and
`features/bf1942-4x-textures/tools/install_packs4x.py` installed them by its
rules: 121 files, backups in
`/Users/espen/Claude/BF1942-4x-install-backup/patch-1.6`, `hud-4x.js` `SIZES`
+25 (518). Caen's ground tiles are 1024 px in the archive and 512 in the bake,
so they went in at 2048. Left out on purpose: the menu screens (voting, server
info, legend, PunkBuster, Road to Rome's menu art); Caen's Pak40 and wreck
textures were already 4x from Road to Rome.

### Checked

Liberation of Caen loaded muted with 16 bots: Bocage's placeholder art on the
loading screen, "You fight for Canada" with the new flag, the Canadian class
list (Assault: Johnson LMG), and a deploy at the Canadian base with the Johnson
in first person, the M3 half-track and a Lynx at the spawn. The only 404s were
`assets.json` (optional, every level) and `Stationary_Browning.cockpit.glb`
(absent in every tree).

### Caen's own art and the publish (2026-11-23)

- The owner's screenshot (Pegasus Bridge in the rain, taken with the
  `suntune` row above) replaced the Bocage placeholders:
  `ui/assets/art/liberation_of_caen.jpg` (2400x1504) and
  `ui/assets/preview/liberation_of_caen.jpg` (1280x802), centre-cropped from
  2000x1248 to their aspect.
- **Checked before publishing:** every JSON the install merged parses; the
  registries hold no duplicate rows and name no missing file (`maps.json` 21
  rows, `models.json` 112, `kits.json` 40 with nation `Canadian`); the edited
  modules pass `node --check`; no file of this work changed after its last
  edit by another session; `tests/test_deploy_list.py`,
  `test_features_catalogue.py` and `test_unpack_installshield.py` pass.
- **Published** with `deploy/`'s `npm run build` (14,901 files, 7,471
  aliases, 255 from the mesh cache, under the free plan's 20,000) and
  `npm run deploy`: 787 files uploaded (14,114 already there), version
  `a37a3107`. The upload is the whole `viewer-4x` tree as it stood, so
  anything else unpublished in it went too.
- **Live check** (`?cb=` cache-buster): Caen's `scene.json` and `scene.glb`,
  the Johnson, Lynx, Sexton, KettenKrad, Il-2 and Canadian soldier models, the
  Johnson's first-person rig, Secret Weapons' KettenKrad, the flag, the art and
  the Canadian HUD flag all 200; the live `gfx-lab.js` carries Caen's row and
  the live `maps.json` its level. Not played online.

### The owner's Johnson sights (2026-11-23)

The owner reworked the Johnson's sights in Blender (`~/Claude/johnsonLMG.glb`):
a two-aperture rear leaf (`back-sight-1`, 298 points, and its stem
`back-sight-2`, 108) and an eared front post (`front-sight`, 18), with the old
sights cut from the body (`JohnsonLMGComplex` 1,316 points, was 1,381) and a
reshaped magazine (`JohnsonLMGMag` 145, was 128). "use this model, but use the
4x textures".

- Grafted with `graft_ads_glb.py` as the BAR's sights were
  (`features/ads-model-edits`): `--mesh` JohnsonLMGComplex, Mag, Reload,
  Trigger, and the three new pieces `--merge`d into `JohnsonLMGComplex`, so no
  file needed a new node. The base's materials are kept: every file still
  draws `texture/Johnson_M1` from the store at 2048x1024 (the owner's 4x).
- **The four files that hold the gun:** `models/JohnsonLMG.glb`,
  `models/viewmodels/CanadianSoldier__JohnsonLMG.fp.glb`, and the poses
  `CanadianSoldier__JohnsonLMG` and `GermanSoldier__JohnsonLMG` (a German
  picking up the kit). Each `.glb.gz` was written again (`bf42/glbgz`).
  Originals in `/Users/espen/Claude/BF1942-1.6-build/install-backup/johnson-ads`.
- **Checked** (Caen, Canadian Assault, muted, `&adstune=1`): the tuner names
  `JohnsonLMG (CanadianSoldier__JohnsonLMG)`, nothing tuned yet; the new front
  sight draws at the muzzle. The ADS numbers are the owner's to set.
- **The owner's tuning** (`&adstune=1`), in `ads.js`: `JohnsonLMG: { notch:
  -0.0115, rearX: 0, up: 0.0065, right: -0.0025, eye: 0.31 }`.
- **Published** (version `33a55d0d`, 5 files uploaded). The live `ads.js`
  carries the row and the four Johnson files match the tree byte for byte;
  the first probe a minute after the deploy still got the old copies (one
  from the edge cache), the next ten seconds later the new ones.

## Bots on Caen (2026-11-23)

The owner: "what would it take for you to actually add bots to the maps
marked 'no bots'?", then "let's try Caen first, just to see how much effort
it takes".

### Why the menu said NO BOTS

Five levels ship no single-player scripts (no `SinglePlayer*.con`, no
`AI.con`, no `Pathfinding/`): Aberdeen, Coral Sea, Invasion of the
Philippines, Liberation of Caen, and Secret Weapons' Raid on Agheila. Retail
left them out of Instant Battle; the menu lists them and starts them in
Conquest with `botCount=0` (owner, 2026-10-16, `play/skirmish.js`
`buildLevels`). Nothing else stopped bots: `nav-grid.js` paints the bots' map
from the terrain and collision for a level with no search maps, and
`bot-decision.js` sends a bot to the nearest enemy flag when there is no
strategic data.

### The change

`play/menu-screen.js` `BOTS_WITHOUT_SP` (`liberation_of_caen`) and
`isBotless(level)`, used by `skirmish.js` (the launch URL's `botCount`),
`sp-menu.js` (row tag, the bot slider, the status note) and the in-game menu's
row tag. Caen now launches Conquest with the chosen bot count; the other four
keep NO BOTS. Checked in the menu: Caen's row has no tag and, selected, the
slider is live at 64 with no "no singleplayer scripts" note.

### What the bots did (Caen, Conquest, 24 bots, muted, `?shots`)

Bots stay down until the player deploys (`botsHeld`, as on every level); then
all 24 were up within 30 s. Canada starts with its base only, Germany with the
five other flags.

| Minutes after deploy | Kills | Deaths | Captures | Flags held (Ger/Can) |
|---|---|---|---|---|
| 3 | 0 | 1 | 0 | 100 / 0 |
| 6 | 3 | 6 | 1 | 80 / 20 |

- **Infantry works on the painted map:** no path failures or stalls; the
  Canadians walked to South River and took it, and fought on the way.
- **Vehicles are taken but not driven anywhere:** 16-18 of 24 bots sat in
  vehicles within a minute (Lynx, M3 half-track, Sexton, Sherman, Panzer IV,
  KettenKrad, a stationary MG42), and the five Canadian crews were still 6-26 m
  from their base after six minutes. Without `AI.con`'s vehicle groups and
  strategies no one orders them out; `referee.strategy` (`StrategicCommand`)
  only exists when the level has strategic areas.
- **Germans defend in place,** each near a flag it holds.

### The effort, as measured

- **Done (an hour):** bots on, infantry playing Conquest.
- **Next, to make it a proper fight:** author Caen's AI data the way DICE did
  for its single-player levels: strategic areas around each flag and base,
  each side's strategies (attack, defend), and vehicle groups so crews drive
  out. These are con text, generated from the control points and spawns the
  bake already has, then tuned; no map editor. A day or so for a land map,
  then the same template for Aberdeen.

### Caen's own AI data (2026-11-23)

The owner: "Yes, write it". Written in the engine's own commands, after
Bocage's (a land map of the same shape), in
`tools/bf1942-models/level-ai/liberation_of_caen/`: `AI.con`,
`AI/StrategicAreas.con`, `AI/conditions.con`, `AI/prerequisites.con`,
`AI/Strategies.con`.

- **The hook:** `bf42/ai_level.py` `load_level_ai` reads
  `level-ai/<level lower>/` when the level's archive has no `AI.con`
  (`AUTHORED_AI_DIR`, `authored_ai_files`). The `ai` layer, a full bake and
  `extract_search_maps.py` all go through it, so a re-bake keeps the data.
  No `AIPathFinding.con`: the level has no search maps to load, and the page
  paints the infantry map (`nav-grid.js`) and the vehicles' with the Tank
  defaults (`hull-navs.js`).
- **Areas** (con x/z = the viewer's x / -z): `CanadianBase` (Base, side 2,
  not takeable by 1), `SouthRiver` (River), `PegasusBridge` (Bridge),
  `Church` (Town, West), `Park` (Town, East), `GermanHQ` (HQ); every one but
  the base also `ControlPoint`. Linked base to river and bridge, river to
  bridge and park (the Canadian rafts at 1205/1126 are a second crossing),
  bridge to church and park, both town flags to the headquarters.
- **Canada:** `riverCrossing` (no river flag) -> `bridgeAssault` (the river,
  not the bridge) -> `townAssault` (the bridge) -> `finalPush` (four flags),
  and `breakOut` (no flag at all).
- **Germany:** `holdTheBridge` (the bridge held: defend it and the river,
  push at a lost river), `retakeRiver`, `retakeBridge`, `holdTheTown` (one
  town flag or none).
- **Into the tree:** `patch_scene.py --layer ai --mod bf1942 --out
  viewer-4x/maps liberation_of_caen` (Caen's `scene.json` first copied off
  its deploy hard link; the old one is in the install backup as
  `caen-scene.before-ai.json`).
- **Test:** `tests/test_authored_level_ai.py`: Caen's areas and side lists
  load, every prerequisite, condition, flag, neighbour and side strategy in
  every authored folder resolves, and a level with nothing stays without AI.

**The same match again** (Caen, Conquest, 24 bots, muted, `?shots`):

| Seconds after deploy | Canadian vehicles' distance from their base (m) | Kills | Deaths | Flags (Ger/Can) |
|---|---|---|---|---|
| 40 | 9-31 | 0 | 0 | 100 / 0 |
| 80 | up to 167 | 0 | 0 | 100 / 0 |
| 160 | 211-375 | 0 | 2 | 100 / 0 |
| 220 | 451-496 (at the river) | 2 | 4 | 80 / 0 (South River neutral) |
| 340 | the river, a new wave leaving | 4 | 8 | 80 / 20 (taken, 4 capturers) |

All twelve Canadians and seven Germans had an order within 40 s, against
none before; the armour drove the 500 m to South River and took it with the
infantry. Two seats stayed at the base (the Sexton and a gun, as artillery
should). The fighting is light (4 kills in six minutes): the next look is
whether the bridge falls and the Germans counter.

### Area geometry corrected (2026-11-23)

`aiStrategicArea.create` takes a corner and then the area's centre, not two
corners; Caen's first version gave two corners, so every area's centre sat on
its far corner, 15-20 m off. Corrected with the other no-script levels
(features/bots-on-every-map, which has the A/B).

### Bot names (2026-11-23)

The owner: "the new bots of Caen ... do not have fake german and canadian
names like other maps". A level's names come from the scripts its
`SinglePlayer/Skirmish.con` runs (`extract_bot_names.py`); Caen ships none, so
its bots were `Player2`, `Player3`... and the game has no Canadian list
(patch 1.6 only added the surnames Johnson and Sexton to `AmericanNames.con`).

- `level-ai/_common/CanadianNames.con`: 40 first names and 30 surnames for
  team 2, English and French-Canadian, combined at random as the game's lists
  are; `level-ai/liberation_of_caen/SinglePlayer/Skirmish.con` runs it and the
  game's `GermanNames.con`.
- `extract_bot_names.py` reads a `level-ai/` script only for a key no archive
  holds (`authored_scripts`): `_common/X.con` stands for
  `bf1942/game/common/X.con`, `<level>/...` for `bf1942/levels/<level>/...`.
- Re-extracted into a scratch file: the only differences from the 4x game's
  `maps/_shared/bot-names.json` were Caen's row and the new script, so the
  whole file was installed (old copy in the install backup,
  `bot-names.before-caen.json`). Checked in game: Canada's bots were "Archie
  Campbell", "Jacques Ouellette", "Marcel Tremblay"..., Germany's "Helmut
  Müller", "Rüdiger Fuchs"... Not published.

### Open

- Not played past the river: the bridge, the town and the German counters
  are unobserved.
- Published 2026-11-23 (version `bc56791c`, with the per-weapon rounds and
  the landing page's video): the live menu offers bots on Caen, and the live
  `scene.json` carries its AI.
- Kasserine Pass and Truk are not in 1.6.19.
