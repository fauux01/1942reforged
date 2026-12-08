# Trebuchet MS from the TTF instead of the bitmap faces (viewer-4x)

Status: built in `tools/bf1942-models/viewer-4x` only, on by default; `?ttf=0`
draws the old bitmaps. Not retail (INVENTION): the game draws these faces as
bitmaps.

The owner, 2026-11-13: "add the actual font file instead of this sprite stuff?
Keep the smallest font tho, I like the pixelated sharp look, but the larger
fonts are too ugly." And of `BF1942.font`: "not quite Trebuchet MS, but I want
to just use Trebuchet MS for that level too". And again, of the briefing's
white labels, whose M stands straight where Trebuchet's splays: "Not a big
deal ... So use Trebuchet MS".

## What it does

- **The faces.** The `.dif` faces whose header names "Trebuchet MS" (ledger
  FONT-2) draw from `viewer-4x/fonts/trebuchet-ms-bold.ttf` (the owner's file).
  These are `trebuchet_ms8`, `ms11`, `ms14` and `ms18`, and their `_latin`
  copies. `standard6` and any other face keep their bitmaps.
- **Bold, measured.** Sized by cap height, the Bold TTF matches the bitmaps'
  widths to within a pixel at 11, 14 and 18. Regular comes out 5% narrower.
  At 8 the bitmap is 4% wider than the TTF; that face was hand-tuned (the
  straight M).
- **The same layout.** Each letter is drawn centred in the bitmap letter's own
  cell (left + width + right), on the bitmap's baseline, at the size whose
  capital H is as tall as the bitmap's. So every string keeps the width,
  centring, wrapping and box fit it had. Only the glyphs change.
- **The console face.** `Font/BF1942.font` (the console and the 3D name tags)
  draws Trebuchet MS Bold at the size of its own H (7 px rows, about 9.7 px),
  on the atlas's baseline, with the TTF's own widths: the atlas's one-pixel
  space ran words together. Each line keeps its top and pitch.
- **Sharp.** Every screen's canvas already runs at device pixels (`dpr` in its
  transform), so the TTF draws crisp where the scaled bitmaps went blocky.

## Where

- `bitmap-text.js`: the loader (`trebuchetReady`, a `FontFace`), `ttfPixels`,
  and `drawTtfText`. Its own `drawBitmapText` (briefing, deploy, scoreboard,
  round end) calls it first.
- `hud.js`: its `drawBitmapText` calls it first; the HUD waits for the TTF
  before its first paint.
- `play/menu-screen.js`: the front end's `drawBitmapText` (Instant Battle,
  multiplay, create game, mod picker, bot settings) calls it first.
- `console-view.js`: `BitmapFont.useTtf`, after `loadConsoleFont`; the name
  tags (`nametag-layer.js`) pass their colour to `drawFontLine`.
- `briefing-screen.js` waits for the TTF before it paints (it paints on change
  only).

## Checked on 5274, El Alamein

- The briefing at 2x: the title, VS, the mode line (its tracking kept), the
  settings labels and READY are Trebuchet; the M in "CAM" is the TTF's.
  The objectives text stays `standard6`.
- The deploy screen: the side tabs, the side's name and the kit counts are
  Trebuchet; the kit labels stay `standard6`.
- The HUD: the ticket counts and the round counter are Trebuchet; the
  magazine count stays `standard6`.
- The scoreboard: the side titles and scores are Trebuchet; the rows stay
  `standard6`.
- The console: Trebuchet, sharp, on its pitch.
- The front end's Instant Battle screen draws.

## Open

- The name tags were not looked at with bots in the round.
- The TTF is a Microsoft font. It sits in the local viewer only; do not publish
  it with the site's assets.
