# 1942 Reforged

An unofficial, heavily modified remake of Battlefield 1942 (2002) that runs in
the browser, built with three.js: the original maps, vehicles and soldiers, with
bots that run, drive, fly and take flags.

- **Play in the browser:** https://1942reforged.com
- **Windows app:** [1942Reforged.exe](https://github.com/fauux01/1942reforged/releases/latest/download/1942Reforged.exe),
  a single file that needs no install and plays the same game in its own window
  (see [features/reforged-desktop-app](features/reforged-desktop-app/README.md)).
  It is not code signed, so Windows SmartScreen warns on first run: choose
  More info, then Run anyway.

A free, non-commercial fan project. Not made by, affiliated with or endorsed by
Electronic Arts or DICE.

## Built on bfstats.io

This project started from [bfstats.io](https://github.com/sila-skandia/bfstats)
by skandia: the player and server tracker for BF1942, and the in-browser engine
and viewer that came with it. Many thanks for that work and for releasing it
under the MIT license.

Since then the game has been reworked well beyond the starting point: the 4x
texture edition, every map of the original game and both expansions playable
with bots, new menus and HUD, LAN play, reworked ballistics, weapons, vehicles,
lighting, effects, sound and performance, and many bug fixes, each recorded in
[features/](features/README.md).

## What is where

| Path | What it is |
|---|---|
| `tools/bf1942-models/viewer-4x` | The game as 1942reforged.com serves it |
| `tools/bf1942-models/deploy` | Publishing the site to Cloudflare (`npm run build`, then `npm run deploy`) |
| `tools/reforged-desktop` | The Windows and Mac apps (Electron) |
| `tools/bf1942-models` | The asset extraction pipeline, tools and tests |
| `features/` | One folder per piece of work: the design, what was built and what is open |
| `api/`, `ui/` | The bfstats.io stats site this project grew from |

## Running locally

The game needs its extracted assets (`viewer-4x/maps`, `models`, `textures`),
which are not in this repository. With them in place:

```bash
cd tools/bf1942-models && python3 serve_viewer.py 5290 viewer-4x
```

then open http://localhost:5290/play/index.html.

The level extraction leaves out the menu and weapon-change sounds; write them
with:

```bash
cd tools/bf1942-models && python3 extract_menu_sounds.py --out viewer-4x/maps/_shared/sounds
```

A few weapons are brought in from other games or made by hand (the Soviet
shovel, TT-33 and PPSh-41, the M91, the mines, the smoke grenade, the M1
Carbine, M3 and M2). They are not in the retail archives. A tree without
their models keeps the retail weapon in their place.

## License

The code is [MIT](LICENSE), as the bfstats.io code it started from.

The license covers the code in this repository only. Battlefield 1942 game
assets (models, textures, maps, sounds, and anything the extraction pipeline
produces from the game archives) are the property of Electronic Arts and DICE
and are not covered; you need your own copy of the game to extract them. A
rights holder who wants something changed or taken down can
[open an issue](https://github.com/fauux01/1942reforged/issues/new).
