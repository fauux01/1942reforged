// The game's bitmap faces as a text renderer, shared by every screen that
// draws the menu's own type: the deploy screen (spawn-layout leaves) and the
// mission-briefing screen. Lifted from `deploy-screen.js`, which had the only
// copy; the glyph math is `bf42/font.py`'s reading of the `.dif` (pen advances
// by left + width + right, each glyph drawn `ascent` above the baseline).
//
// A font is `{ meta, img, tinted: Map }` — the atlas JSON's glyph table plus
// its white-alpha PNG. The atlas is white with the glyph as alpha, so a
// colour is a `source-in` tint made once per (font, colour).

// --- Trebuchet MS Bold from the TTF ------------------------------------------
//
// The game's larger faces (`trebuchet_ms8/11/14/18`) are Trebuchet MS Bold
// rasterised to bitmaps at 800x600; drawn scaled to a modern screen they turn
// blocky. The owner, 2026-11-13: "add the actual font file instead of this
// sprite stuff? Keep the smallest font tho". So those faces draw from the TTF
// (`fonts/trebuchet-ms-bold.ttf`), at the size whose capital H is as tall as
// the bitmap's, each letter centred in the bitmap letter's own cell: every
// string keeps the width, centring and wrapping it had. `standard6` (the small
// pixel face) and any face that is not Trebuchet MS stay bitmaps. `?ttf=0`
// draws the bitmaps, to compare. The console's `Font/BF1942.font` takes the
// same TTF in `console-view.js`.

export const TTF_FAMILY = 'BF1942 Trebuchet MS Bold';
const TTF_URL = new URL('./fonts/trebuchet-ms-bold.ttf', import.meta.url).href;
const TTF_OFF = typeof location !== 'undefined'
  && new URLSearchParams(location.search).get('ttf') === '0';
const ttf = { state: 'idle', capRatio: 0.72, promise: null };

/** Load the TTF once; resolves true when it can draw, false when it cannot
 *  (no DOM, `?ttf=0`, a failed load: the bitmaps then stay). */
export function trebuchetReady() {
  if (ttf.promise) return ttf.promise;
  if (TTF_OFF || typeof FontFace === 'undefined' || typeof document === 'undefined') {
    ttf.state = 'off';
    return (ttf.promise = Promise.resolve(false));
  }
  ttf.state = 'loading';
  const face = new FontFace(TTF_FAMILY, `url("${TTF_URL}")`);
  ttf.promise = face.load().then(loaded => {
    document.fonts.add(loaded);
    const c = document.createElement('canvas').getContext('2d');
    c.font = `100px "${TTF_FAMILY}"`;
    const h = c.measureText('H').actualBoundingBoxAscent;
    if (h > 0) ttf.capRatio = h / 100;
    ttf.state = 'ready';
    return true;
  }, error => {
    console.warn('Trebuchet MS TTF unavailable; the bitmap faces stay', error);
    ttf.state = 'off';
    return false;
  });
  return ttf.promise;
}
trebuchetReady();

/** The TTF's pixel size for a capital H `cap` px tall, or 0 while it is not
 *  ready (the caller draws its bitmap). */
export function ttfPixels(cap) {
  return ttf.state === 'ready' && cap > 0 ? cap / ttf.capRatio : 0;
}

/** A `.dif` face's TTF size (cached on the face), 0 for a face that keeps its
 *  bitmap. Not cached while the TTF loads, so the face switches when it can. */
function difTtf(font) {
  if (font.ttf !== undefined) return font.ttf;
  if (ttf.state === 'loading' || ttf.state === 'idle') return 0;
  const cap = font.meta?.face === 'Trebuchet MS' ? font.meta.glyphs?.[72]?.[3] : 0;
  font.ttf = cap ? { px: ttfPixels(cap), adv: new Map() } : 0;
  return font.ttf;
}

const cssRgb = rgb => `rgb(${rgb.slice(0, 3).map(v => Math.round(v * 255)).join(',')})`;

/** `text` in a `.dif` face from the TTF, on the baseline `baselineY`, when the
 *  face is Trebuchet MS and the TTF is in; false otherwise (draw the bitmap).
 *  The pen walks the bitmap's advances (left + width + right, times `scale`,
 *  plus `tracking`), so the line is exactly as wide as the bitmap's. */
export function drawTtfText(ctx, font, text, x, baselineY, {
  rgb = [1, 1, 1], scale = 1, tracking = 0, outline = null,
} = {}) {
  const t = font && difTtf(font);
  if (!t) return false;
  ctx.save();
  ctx.font = `${t.px * scale}px "${TTF_FAMILY}"`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const paint = (fill, ox, oy) => {
    ctx.fillStyle = fill;
    let pen = x + ox;
    for (const ch of text) {
      const g = font.meta.glyphs[ch.charCodeAt(0)];
      if (!g) continue;
      const cell = (g[0] + g[1] + g[2]) * scale;
      if (ch !== ' ' && g[1] > 0) {
        let a = t.adv.get(ch);
        if (a === undefined) { a = ctx.measureText(ch).width / scale; t.adv.set(ch, a); }
        ctx.fillText(ch, pen + (cell - a * scale) / 2, baselineY + oy);
      }
      pen += cell + tracking;
    }
  };
  if (outline) {
    const edge = cssRgb(outline);
    paint(edge, 1, 0); paint(edge, -1, 0); paint(edge, 0, 1); paint(edge, 0, -1);
  }
  paint(cssRgb(rgb), 0, 0);
  ctx.restore();
  return true;
}

/** The glyph atlas in one colour, made once per (font, colour). */
export function tintedAtlas(font, rgb) {
  const key = rgb.join(',');
  let c = font.tinted.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = font.img.width;
  c.height = font.img.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(font.img, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = `rgb(${rgb.map(v => Math.round(v * 255)).join(',')})`;
  ctx.fillRect(0, 0, c.width, c.height);
  font.tinted.set(key, c);
  return c;
}

/** advance width of `text` at `scale`, with `tracking` virtual px added
 *  between glyphs. */
export function measureBitmapText(font, text, scale = 1, tracking = 0) {
  let w = 0;
  let n = 0;
  for (const ch of text) {
    const g = font.meta.glyphs[ch.charCodeAt(0)];
    if (g) { w += g[0] + g[1] + g[2]; n += 1; }
  }
  return w * scale + Math.max(0, n - 1) * tracking;
}

/** Text in a bitmap font at virtual (x, y), the line's top at y: each glyph
 *  drawn at `left` past the pen and `ascent` above the baseline, the pen
 *  advancing by left + width + right. `scale` sizes the glyphs (the menu
 *  scales faces; the briefing screen's title runs the 18 px face larger),
 *  `tracking` adds virtual px between glyphs, `align` centers/right-aligns
 *  the measured line on x, and `outline` paints a 1 px four-way copy in that
 *  colour under the fill — the game's read-over-anything text edge. */
export function drawBitmapText(ctx, font, text, x, y, {
  rgb = [1, 1, 1], scale = 1, tracking = 0, align = 'left', outline = null,
} = {}) {
  if (!font) return;
  if (align !== 'left') {
    const w = measureBitmapText(font, text, scale, tracking);
    if (align === 'center') x -= w / 2;
    else if (align === 'right') x -= w;
  }
  if (drawTtfText(ctx, font, text, x, y + font.meta.baseline * scale, { rgb, scale, tracking, outline })) return;
  const paint = (atlas, ox, oy) => {
    let pen = x + ox;
    for (const ch of text) {
      const g = font.meta.glyphs[ch.charCodeAt(0)];
      if (!g) continue;
      const [left, width, right, ascent, x0, y0, x1, y1] = g;
      // The space glyph's rectangle is an opaque corner texel; it only
      // advances the pen.
      if (ch !== ' ' && width > 0 && y1 > y0) {
        ctx.drawImage(atlas, x0, y0, x1 - x0, y1 - y0,
                      pen + left * scale, y + (font.meta.baseline - ascent) * scale,
                      (x1 - x0) * scale, (y1 - y0) * scale);
      }
      pen += (left + width + right) * scale + tracking;
    }
  };
  if (outline) {
    paint(tintedAtlas(font, outline), 1, 0);
    paint(tintedAtlas(font, outline), -1, 0);
    paint(tintedAtlas(font, outline), 0, 1);
    paint(tintedAtlas(font, outline), 0, -1);
  }
  paint(tintedAtlas(font, rgb), 0, 0);
}

// --- labels on button plates ---------------------------------------------------
//
// Local mod. The owner, 2026-11-13: "Check that all UI buttons in the game
// have aligned center text both vertically and horizontally, feel some are
// uneven." A button's label is a separate text leaf whose rect the layout
// files place by hand, and they disagree with the plate under them: every
// `knapp*` plate is 107x25 of art at (3,1) in its 128x128 sheet, but the spawn
// screen's SUICIDE/CLOSE/DONE rects start at the button's own x (3 left of the
// art), the scoreboard's are 114 wide, the menu's DISCONNECT sits at 674 where
// END CURRENT GAME sits at 676. On top of that a centred string is centred by
// its advance, which counts the last glyph's 1-unit right bearing (half a unit
// left), and every label's top is 9 under the plate's, so its 7 rows of caps
// sit one unit above the art's middle (8 rows above them, 10 below). A centred
// label on a plate is now centred on the plate's drawn art by its ink: the
// glyphs' cap height and their inked columns, in whole virtual units.

const artBoxes = new WeakMap();

/** The opaque part of a plate image as drawn (`img.width` x `img.height`
 *  units): `[x0, y0, x1, y1]`, or null while it cannot be read (not loaded,
 *  no DOM). Read off a copy drawn at that size, not at the natural one: the
 *  4x pack's pictures report their 1x size as `width` and `hud-4x.js` maps a
 *  natural-size draw onto it. */
export function plateArt(img) {
  if (!img || typeof document === 'undefined') return null;
  if (artBoxes.has(img)) return artBoxes.get(img);
  const w = Math.round(img.width || 0);
  const h = Math.round(img.height || 0);
  if (!w || !h || img.complete === false || img.naturalWidth === 0) return null;
  let box = null;
  try {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (d[(y * w + x) * 4 + 3] <= 128) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (x1 >= 0) box = [x0, y0, x1 + 1, y1 + 1];
  } catch {
    box = null;
  }
  artBoxes.set(img, box);
  return box;
}

/** Where `text`'s ink sits relative to the pen's start and the line's top:
 *  `{ x0, x1, top, bottom }`. Across, the first inked glyph's left edge to
 *  the last one's right edge (the TTF centres each letter in its cell, so
 *  there the cells' span); down, the tallest drawn glyph's ascent to the
 *  baseline. Null for a string with nothing to ink. */
export function inkSpan(font, text) {
  const glyphs = font?.meta?.glyphs;
  if (!glyphs) return null;
  const whole = !!difTtf(font);
  let pen = 0;
  let x0 = null;
  let x1 = 0;
  let ascent = 0;
  for (const ch of String(text)) {
    const g = glyphs[ch.charCodeAt(0)];
    if (!g) continue;
    const [left, width, right, asc] = g;
    if (ch !== ' ' && width > 0) {
      if (x0 === null) x0 = whole ? pen : pen + left;
      x1 = whole ? pen + left + width + right : pen + left + width;
      ascent = Math.max(ascent, asc);
    }
    pen += left + width + right;
  }
  if (x0 === null) return null;
  const base = font.meta.baseline;
  return { x0, x1, top: base - ascent, bottom: base };
}

/** The line top-left `[x, y]` that centres `text`'s ink on the box
 *  `[x0, y0, x1, y1]`, in whole units; null when it has no ink. */
export function centreInk(font, text, box) {
  const ink = inkSpan(font, text);
  if (!ink || !box) return null;
  return [Math.round((box[0] + box[2]) / 2 - (ink.x0 + ink.x1) / 2),
          Math.round((box[1] + box[3]) / 2 - (ink.top + ink.bottom) / 2)];
}

const layoutPlates = new WeakMap();

/** Every button leaf with a plate in a layout, whatever its shape: `pages`
 *  (the menus), `groups` (the spawn screen) or a flat `elements` list (the
 *  scoreboard). Cached per layout object. */
export function platesOf(layout) {
  if (!layout || typeof layout !== 'object') return [];
  let plates = layoutPlates.get(layout);
  if (plates) return plates;
  const lists = [
    ...Object.values(layout.pages || {}).map(p => p?.elements),
    ...Object.values(layout.groups || {}).map(g => g?.elements),
    layout.elements,
  ];
  plates = lists.flatMap(list => (Array.isArray(list) ? list : []))
    .filter(el => el && el.kind === 'button' && el.texture && Array.isArray(el.rect));
  layoutPlates.set(layout, plates);
  return plates;
}

const labelPlates = new WeakMap();

/** A centred text leaf that is a button's label: the line top-left that
 *  centres its ink on the plate's art, or null (not centred, no plate under
 *  it, art not loaded yet) and the caller keeps the layout's own placement.
 *  The plate is the button whose pointer rect holds the label rect's middle
 *  across and its first rows down, and is at least as wide as the string;
 *  `image(name)` is the caller's texture lookup. The at-rest texture's art is
 *  used, so the label does not move under the mouse-over glow. */
export function seatLabel(el, text, font, plates, image) {
  if (!el || el.align !== 'center' || !font || !text || !plates?.length) return null;
  let plate = labelPlates.get(el);
  if (plate === undefined) {
    const [x, y, w] = el.rect;
    const cx = x + w / 2;
    const cy = y + 4;
    plate = plates.find(b => {
      const [bx, by, bw, bh] = b.rect;
      return cx >= bx && cx <= bx + bw && cy >= by && cy <= by + bh;
    }) || null;
    labelPlates.set(el, plate);
  }
  if (!plate || measureBitmapText(font, text) > plate.rect[2]) return null;
  const art = plateArt(image(plate.texture));
  if (!art) return null;
  const [bx, by] = plate.rect;
  return centreInk(font, text, [bx + art[0], by + art[1], bx + art[2], by + art[3]]);
}
