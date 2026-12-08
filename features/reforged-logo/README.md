# The 1942 Reforged mark

The owner, 2026-11-18, with their own logo ("1942" in stone over "REFORGED"): "can you try to replace this with all the battlefield 1942 logos? You think it's a good idea to label it something else, but be open about it being a heavily modified Battlefield 1942 web clone?"

## What changed (viewer-4x)

- **The file.** `ui/assets/logo-reforged.webp`, 361 x 320, 44 KB. It is the owner's PNG (930 x 831, already transparent) cropped to its alpha bounds and resized with Lanczos to 320 px tall, which stays sharp at the largest size a screen draws it. The retail wordmark `ui/assets/logo.png` is kept beside it, unreferenced, so going back is one line in `ui/map-copy.js`.
- **The one constant.** `ui/map-copy.js` `LOGO_URL` points at it, and the new `LOGO_ALT` ("1942 Reforged") is every logo's alt text. That covers every modern screen:
  - the singleplayer menu (`play/sp-menu.js`);
  - multiplayer, lobby, options, replay and credits;
  - the loading screen (`progress.js`), the briefing and the end screen;
  - the phone menu and the phone bar.
  
  `welcome.html` names the file directly and was changed to match.
- **Sizing.** The mark is near square where the wordmark was wide, so the boxes were adjusted:
  - `.ui-logo` sits left in its box (`object-position: left center`), not centred.
  - The menu's box is 106 px tall (was 96), and the loading, briefing and end screens' boxes are 100 (were 80). All stay above the menu's divider at 136 px.
  - The welcome page's box is 96 px tall, and 64 px on narrow screens.
- **Saying what it is.** The footer notice (`ui/fan-notice.js` `FAN_NOTICE_TEXT`) now opens with "1942 Reforged is an unofficial, heavily modified browser remake of Battlefield 1942: free and non-profit." It is followed by the trademark lines it already had. The phone footer reads "Unofficial, free remake of Battlefield 1942. Not affiliated with EA or DICE."

## Not changed

- The classic UI (`?classicui=1`) draws the retail game's own menu and loading art (`menu_loading.png` and the rest), the original look by design.

## The name (the owner's yes, 2026-11-18)

- The tab titles of `map.html` and `play/index.html` are "1942 Reforged" (were `BF1942.exe`).
- On `welcome.html`:
  - The title is "1942 Reforged: Battlefield 1942, remade for your browser".
  - The headline is "1942 Reforged, in your browser."
  - The lead opens "An unofficial, heavily modified remake of Battlefield 1942, the 2002 classic, ...".
  - The meta description says the same.
- The code comments that cite the retail client as `BF1942.exe` are references to the original binary and stay.

## Checked

- The menu at 1600 x 900: the mark is at the top left, and the two-line notice fits above the stage's foot.
- The phone menu held sideways (844 x 390).
- The welcome page at 1440 x 900.
