# Color correction and first-person vignette

Local overhaul, viewer-4x, 2026-11-16. Open `play/index.html?colortune=1`, or
append `&colortune=1` to a map URL. It can coexist with `&suntune=1` (sun on
the left, color on the right). The flags follow Instant Battle launches and
return-to-menu links. Reload a previously open map to load the new modules.

The COLOR / FILM panel offers the original map plus nine original film-inspired
recipes: Pacific print, Soft cinema, Vintage chrome, Soft negative 400, Pastel
daylight, Golden consumer 200, Bleach bypass, Faded 1940s and Silver newsreel.
The photographic negative/consumer recipes draw on the direction of the owner's
[VSCO reference](https://www.vsco.co/features/photo-filters/preset-packs);
these are original approximations, not VSCO presets or Adobe/Fuji LUT data.

- Live strength, exposure in stops, contrast, saturation, vibrance, warmth,
  green/magenta balance, black lift, and shadow/highlight split tones.
- Overall vignette multiplier (0 disables the map's original cosmetic vignette).
- First-person darkness (0 disables it), clear radius and feather. These only
  affect living first-person soldier/inside-seat views, using the existing
  transition. Suppression, scope and pilot G-force effects remain gameplay-owned.
- Before/after temporarily restores the map's original grade and lens settings;
  it never overwrites the saved row. Preset changes preserve lens adjustments.
- Changes save in this browser per mod/map (`bfColor.v1:<mod>:<map>`), and apply
  even without the tuner URL. Reset map removes only that map's override. Copy
  settings exports a readable JSON row; if clipboard access is denied it shows
  selectable text. Blocked storage leaves live controls working for the session.
- `Alt+C` releases mouse capture for tuning while keeping the first-person view.
  Click the game to resume. `H` hides the panel with the cinematic HUD. Minimize reduces it to its header.
  `fx=0` explicitly disables the entire post chain, including color correction.

Ownership: `color-grade.js` owns recipes, validation, per-map state and GLSL;
`color-tuner.js` owns controls; `post-fx.js` applies them in its existing final
composite after the world/weapon grade and before lens/gameplay overlays. No
new dependency, LUT texture or full-screen pass. The HTML HUD is not graded.
The original first-person defaults (including the `fpvignette` URL default)
seed maps with no saved override. Existing shared GRADES are never mutated.

Verification: six Node-backed Python tests cover identity defaults, per-map/mod
persistence, invalid rows, storage failures, preset/lens isolation and reset.
Live browser checks cover launching from the menu, the rendered color panel,
preset changes, persistence across reload, Alt+C during gameplay, and first-person
vignette at 0 and 1. No browser errors. All 29 focused tests pass (color tuning,
map entry, pointer routing and antialiasing); all four changed JavaScript
modules pass node --check. The repository's required verify.sh was
also attempted: its selection includes 449 test files from 856
changed files (most pre-existing). Existing asset/installation assertions failed and it stopped at
`no level archive for bf1942/Kasserine_Pass`, before a suite summary. This is not
a clean full-suite pass. Testing URLs use `mute=1` to leave other audio alone.
