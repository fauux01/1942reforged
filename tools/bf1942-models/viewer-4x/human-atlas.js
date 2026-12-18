// Where real players go on a level: the human atlas (`tools/bf1942-models/human_atlas.py`,
// features/human-play-atlas). Built from shared round recordings, it holds per side the seconds
// on-foot players spent in each 4 m cell (`walk`), when they fired from it (`fight`) and their
// deaths (`death`), in the page's frame. The bots never copy a track from it: the commander
// reads how much humans used the ground a lane runs over and leans its choice that way.

/** The atlas's cells summed into blocks this many cells wide (16 m): two rounds never put men
 *  in the same 4 m cell by chance, and a street is wider than one. */
const BLOCK = 4;

const cache = new WeakMap();

/** The level's atlas (`extras.humanAtlas`), or null. Loaded beside the level by the page and
 *  the headless runner; `?humanatlas=0` (the runner's `HUMAN_ATLAS=0`) leaves it out. */
export async function loadHumanAtlas(dir, { base = 'human-atlas', suffix = '' } = {}) {
  try {
    const index = await (await fetch(`${base}/index.json${suffix}`)).json();
    if (!index?.levels?.includes(dir)) return null;
    const r = await fetch(`${base}/${dir}.json${suffix}`);
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

/** `use(x, z)`: 0..1, how much the side's players used the 16 m block over (x, z) in `layer`
 *  (`walk`, `fight`, `death`), against the side's busiest blocks (the 95th percentile is 1).
 *  Null when the atlas has no such side. */
export function humanUseOf(atlas, side, layer = 'walk') {
  const cells = atlas?.sides?.[String(side)]?.[layer];
  if (!cells?.length) return null;
  let bySide = cache.get(atlas);
  if (!bySide) cache.set(atlas, bySide = new Map());
  const k = `${side}:${layer}`;
  if (bySide.has(k)) return bySide.get(k);
  const cell = atlas.cell || 4;
  const blocks = new Map();
  const key = (i, j) => `${Math.floor(i / BLOCK)},${Math.floor(j / BLOCK)}`;
  for (const [i, j, v] of cells) blocks.set(key(i, j), (blocks.get(key(i, j)) ?? 0) + v);
  const sorted = [...blocks.values()].sort((a, b) => a - b);
  const top = sorted[Math.floor(sorted.length * 0.95)] || 1;
  const use = (x, z) => Math.min(1, (blocks.get(key(Math.floor(x / cell), Math.floor(z / cell))) ?? 0) / top);
  bySide.set(k, use);
  return use;
}

/** The centre [x, z] of the 4 m cell within `r` m of (x, z) that the side's players fired from
 *  most, and `ok(x, z)` allows; null when they never fired from near there. */
export function humanFightSpot(atlas, side, x, z, r, ok = () => true) {
  const cells = atlas?.sides?.[String(side)]?.fight;
  if (!cells?.length) return null;
  let bySide = cache.get(atlas);
  if (!bySide) cache.set(atlas, bySide = new Map());
  const k = `${side}:fightCells`;
  let map = bySide.get(k);
  if (!map) bySide.set(k, map = new Map(cells.map(([i, j, v]) => [`${i},${j}`, v])));
  const cell = atlas.cell || 4, n = Math.ceil(r / cell);
  const ci = Math.floor(x / cell), cj = Math.floor(z / cell);
  let best = null, bestV = 0;
  for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) {
    const v = map.get(`${i},${j}`) ?? 0;
    if (v <= bestV) continue;
    const px = (i + 0.5) * cell, pz = (j + 0.5) * cell;
    if (Math.hypot(px - x, pz - z) > r || !ok(px, pz)) continue;
    best = [px, pz]; bestV = v;
  }
  return best;
}
