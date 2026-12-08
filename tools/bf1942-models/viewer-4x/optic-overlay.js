// Local mod: the sniper scope's and the binoculars' blackout, fitted to the
// viewport (features/modern-movement).
//
// Retail stretches `sniper.tga` and `binocular.tga` from a square over a 4:3
// screen, and the page stretched them over whatever the window was. The owner
// made wide versions of both: the original art at its correct shape, with the
// edges filled out to 16:9 and nothing cropped (`maps/_shared/hud/optics`, a black
// picture whose alpha is the blackout). Laid over the screen whole, the sight is
// too small on a wide window, so this crops them by the viewport's shape:
//
//   - at 4:3 the whole height shows and the sides are cropped (retail's look);
//   - towards 16:9 the picture grows by `grow`, which crops the top and bottom,
//     and some of the sides too, so the sight stays big on the screen.

const SIZE = { w: 1820, h: 1024 };
export const OPTICS = {
  // `cx`, `cy` are the middle of the clear window in the picture, measured.
  sniper: { file: 'sniper_wide', grow: 0.3, cx: 889, cy: 511.5 },
  binocular: { file: 'binocular_wide', grow: 0.2, cx: 911.5, cy: 507.5 },
};
const A43 = 4 / 3, A169 = 16 / 9;

// Local mod: a sniper's reticle by the country he fights for, the owner's art on
// a sheet the size of the scope's, its aim point at the middle (910, 512). They
// take the place of retail's sight, which is no picture at all: four one-pixel
// fills in the HUD layout (`hideOldSight`). Like the real thing: the ZF39's needle
// post and side bars, the PU's blunt post and heavy bars, the No.32's fine crosswire
// over a tapered post. The Soviet sniper's rifle is called `No4Sniper` because the
// game reuses the British one; he fights for the USSR, so his sight is the PU.
export const RETICLES = { german: 'reticle_german', british: 'reticle_british', soviet: 'reticle_soviet' };
const RETICLE_MIDDLE = { x: 910, y: 512 };

/** Local mod (scope-feel.js): while its own layers draw the sniper scope, the
 *  HUD draws none of it. */
export const SCOPE_LAYER = { on: false };

/** The reticle for a soldier template (`GermanSoldier`, `RussianSoldier`...). */
export function reticleFor(soldier) {
  const s = String(soldier ?? '');
  if (/russian|soviet/i.test(s)) return 'soviet';
  if (/british|canadian|us(marine)?soldier|^us/i.test(s)) return 'british';
  return 'german';
}

/** Where the picture goes in a `vw` x `vh` view: never short of an edge. */
export function opticRect(vw, vh, { grow, cx, cy }) {
  const a = vw / vh;
  const toWide = Math.max(0, (a - A43) / (A169 - A43));
  const zoom = 1 + grow * toWide;
  const s = Math.max(zoom * vh / SIZE.h, vw / (2 * Math.min(cx, SIZE.w - cx)), vh / (2 * Math.min(cy, SIZE.h - cy)));
  return { x: vw / 2 - cx * s, y: vh / 2 - cy * s, w: SIZE.w * s, h: SIZE.h * s };
}

const images = new Map();
function art(key) {
  let img = images.get(key);
  if (!img) {
    img = new Image();
    img.src = `maps/_shared/hud/optics/${OPTICS[key].file}.png`;
    images.set(key, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}
if (typeof Image !== 'undefined') for (const key of Object.keys(OPTICS)) art(key);

const reticleImages = new Map();
function reticleArt(key) {
  let img = reticleImages.get(key);
  if (!img) {
    img = new Image();
    img.src = `maps/_shared/hud/optics/${RETICLES[key]}.png`;
    reticleImages.set(key, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}
if (typeof Image !== 'undefined') for (const key of Object.keys(RETICLES)) reticleArt(key);

/** Under the blackout, at the scope's own scale, its aim point on the screen's
 *  middle; false if the art has not arrived. */
function drawReticle(ctx, key) {
  const img = reticleArt(key);
  if (!img) return false;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const vw = ctx.canvas.width, vh = ctx.canvas.height;
  const s = opticRect(vw, vh, OPTICS.sniper).w / SIZE.w;
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, vw / 2 - RETICLE_MIDDLE.x * s, vh / 2 - RETICLE_MIDDLE.y * s, SIZE.w * s, SIZE.h * s);
  ctx.restore();
  return true;
}

/** Retail's sniper sight: fills that show only under `CrossHair/SniperSight`. */
export function isOldSniperSight(el) {
  return el.kind === 'fill' && !!el.when?.some(c => c.var === 'CrossHair/SniperSight' && c.op === 'eq' && c.value === true);
}

/** Draw optic `key` over the whole of `ctx`'s canvas; false if not loaded yet. */
export function drawOpticArt(ctx, key) {
  const spec = OPTICS[key], img = spec && art(key);
  if (!img) return false;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const r = opticRect(ctx.canvas.width, ctx.canvas.height, spec);
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, r.x, r.y, r.w, r.h);
  ctx.restore();
  return true;
}

/** `Hud.drawOptic`: an element of the crosshair group this module draws; true
 *  when it did. `name` is the picture the element shows. `bare` (the page's
 *  cinematic mode, H): no binocular range ring; a scope keeps its reticle. */
export function drawHudOptic(ctx, el, name, sprite, soldier = null, { bare = false } = {}) {
  // By the element, never the picture's name alone: the weapon bar's slot
  // `icon_binoculars` is a variable picture as well, and drew the whole overlay.
  if (el.var !== 'CrossHair/ScopeIcon' && el.var !== 'CrossHair/SightIcon') return false;
  const n = String(name ?? '').toLowerCase();
  // The binoculars' second part: 128 x 128 in a stretched 800 x 600, kept round.
  if (el.texture === 'scout_ring_128x128' || n.includes('scout_ring')) {
    if (bare) return true;
    const img = sprite?.('scout_ring_128x128');
    if (!img) return false;
    const [x, y, w, h] = el.rect, t = ctx.getTransform();
    const drawnW = t.a > 0 ? (h * t.d) / t.a : w;
    ctx.drawImage(img, x + (w - drawnW) / 2, y, drawnW, h);
    return true;
  }
  if (n.includes('binocular')) return drawOpticArt(ctx, 'binocular');
  if (n.includes('sniper')) {
    if (SCOPE_LAYER.on) return true;
    // The reticle is the scope's own glass, not a HUD crosshair: it stays in
    // the cinematic view too (the owner, 2026-11-15: "the sniper scope is
    // gone"); `bare` takes only the HUD's own marks.
    drawReticle(ctx, reticleFor(soldier));
    return drawOpticArt(ctx, 'sniper');
  }
  return false;
}
