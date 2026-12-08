// Local mod (features/bot-ai-worker): the level's collider, copied to the
// bots' AI worker once a level, and the part of it that moves, every tick.
//
// The AI asks the collider rays (`cast`), sphere sweeps (`sweepSphere`),
// heights (`surfaceHeight`, `heightfield.height`) and the water's level, and
// reads the static index's owners and obstacles (`sim/ai-reads.mjs`). All of
// it is the level's baked triangles and heightfield, typed arrays that copy
// as they are, except two things that change while a round plays:
//
//   - the moved owners (`WorldCollider.moved`): a hull that has left the pose
//     it was baked in, asked again in its own baked frame. Their matrices go
//     every tick (`packColliderTick`), with the index's per-owner switches
//     (`_disabled`, `_body`, `_subActive`).
//   - the scene nodes that own triangles (`ownerNodes`, `obstacleNodes`, a
//     sub-part's `node`): Object3Ds, which cannot cross. They go as stubs
//     `{ name, owner }`; nothing the AI asks of the copy reads more of them.
//
// `packCollider` on the page, `unpackCollider` in the worker, which builds a
// real `WorldCollider` over a real `CollisionIndex` and `Heightfield`, so the
// queries are the very code the page runs.

import { WorldCollider } from './world-collider.js';
import { CollisionIndex } from './static-index.js';
import { Heightfield } from './heightfield.js';
import { decodeCellMap, StrategicMap } from './strategic-map.js';
import { BakedSearchMap } from './nav-baked.js';
import { wireBoxesOf } from './nav-open.js';

/** The search maps' classes, restored on the copy by name. */
const CLASSES = { BakedSearchMap, StrategicMap };

/** A scene node as the copy keeps it. */
const stub = (node, owner = -1) => (node ? { name: String(node.name ?? ''), owner } : null);

/** Fields of the index that are scratch or rebuilt, not copied. */
const INDEX_SKIP = new Set(['stats', 'movedPass', '_stamp', '_query']);

function packIndex(idx) {
  if (!idx) return null;
  const out = {};
  for (const key of Object.keys(idx)) {
    if (INDEX_SKIP.has(key)) continue;
    const v = idx[key];
    if (typeof v === 'function') continue;
    if (key === 'ownerNodes') out.ownerNodes = v.map((n, i) => stub(n, i));
    // A wire object's stand-in carries its meshes' boxes (nav-open.js `wireBoxesOf`).
    else if (key === 'obstacleNodes') out.obstacleNodes = v.map(n => ({ ...stub(n), wireBoxes: wireBoxesOf(n) }));
    else if (key === 'subParts') {
      out.subParts = v.map(p => ({ owner: p.owner, node: stub(p.node, p.owner),
                                   ownerBaked: p.ownerBaked ? Array.from(p.ownerBaked) : null,
                                   baked: p.baked ? Array.from(p.baked) : null }));
    } else out[key] = v;
  }
  return out;
}

function unpackIndex(p) {
  if (!p) return null;
  const bounds = { minX: p.minX, minZ: p.minZ, cols: p.cols, rows: p.rows, cellSize: p.cellSize };
  const idx = new CollisionIndex(p.tris, p.materials, p.owners, p.ownerNodes, bounds, p.drivable ?? null);
  for (const key of Object.keys(p)) {
    if (key === 'tris' || key === 'materials' || key === 'owners' || key === 'ownerNodes' || key === 'drivable') continue;
    idx[key] = p[key];
  }
  idx._stamp = new Int32Array(idx.count);
  idx._query = 0;
  // A node is a stand-in here (`{ name, owner }`, ai-mirror.js `node`): its
  // owner is carried on it, not found by walking up a scene graph.
  idx.ownerOf = (node) => {
    if (!node) return -1;
    if (Number.isInteger(node.owner)) return node.owner;
    const i = idx.ownerNodes.indexOf(node);
    return i;
  };
  return idx;
}

function packHeightfield(hf) {
  if (!hf) return null;
  return { dim: hf.dim, spacing: hf.spacing, heights: hf.heights, coverage: hf.coverage,
           materials: hf.materials, materialDim: hf.materialDim, materialSpacing: hf.materialSpacing,
           extra: Object.fromEntries(Object.keys(hf).filter(k => !['dim', 'spacing', 'heights', 'coverage', 'materials',
             'materialDim', 'materialSpacing'].includes(k) && typeof hf[k] !== 'function').map(k => [k, hf[k]])) };
}

function unpackHeightfield(p) {
  if (!p) return null;
  const hf = new Heightfield(p.dim, p.spacing, p.heights, { coverage: p.coverage });
  if (p.materials) hf.setMaterials(p.materials, p.materialDim, p.materialSpacing);
  Object.assign(hf, p.extra ?? {});
  return hf;
}

/** The search maps, with each decoded cell map (strategic-map.js
 *  `decodeCellMap`, closures over its words) as its file's bytes. */
function packCellMaps(v, seen = new Map()) {
  if (!v || typeof v !== 'object' || ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return v;
  if (seen.has(v)) return seen.get(v);
  if (typeof v.pixel === 'function' && v.raw) {
    const o = { __cellMap: v.raw.slice() };
    seen.set(v, o);
    return o;
  }
  const proto = Object.getPrototypeOf(v);
  const cls = Array.isArray(v) || proto === Object.prototype || proto === null ? null : v.constructor?.name;
  if (cls && !CLASSES[cls]) throw new Error(`ai-transfer: search maps hold a ${cls}, which the copy cannot rebuild`);
  const o = Array.isArray(v) ? [] : {};
  seen.set(v, o);
  for (const k of Object.keys(v)) if (typeof v[k] !== 'function') o[k] = packCellMaps(v[k], seen);
  return cls ? { __class: cls, fields: o } : o;
}

function unpackCellMaps(v, seen = new Map()) {
  if (!v || typeof v !== 'object' || ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return v;
  if (seen.has(v)) return seen.get(v);
  if (v.__cellMap) { const m = decodeCellMap(v.__cellMap); seen.set(v, m); return m; }
  if (v.__class) {
    const o = Object.create(CLASSES[v.__class].prototype);
    seen.set(v, o);
    for (const k of Object.keys(v.fields)) o[k] = unpackCellMaps(v.fields[k], seen);
    return o;
  }
  const o = Array.isArray(v) ? [] : {};
  seen.set(v, o);
  for (const k of Object.keys(v)) o[k] = unpackCellMaps(v[k], seen);
  return o;
}

/**
 * The level's collider for the worker: its static half, once a level.
 * Structured-clonable (typed arrays, plain objects, stubs).
 */
export function packCollider(collider) {
  if (!collider) return null;
  return {
    heightfield: packHeightfield(collider.heightfield),
    waterLevel: collider.waterLevel,
    statics: packIndex(collider.statics),
    drivableMask: collider.drivableMask ?? null,
    materialFrictionById: collider.materialFrictionById ?? null,
    materialResistanceById: collider.materialResistanceById ?? null,
    // The level's baked search maps (level-terrain.js), the nav maps' source.
    searchMaps: packCellMaps(collider.searchMaps ?? null),
    tick: packColliderTick(collider),
  };
}

/** A real `WorldCollider` from `packCollider`'s copy. */
export function unpackCollider(p) {
  if (!p) return null;
  const c = new WorldCollider({
    heightfield: unpackHeightfield(p.heightfield),
    waterLevel: p.waterLevel,
    statics: unpackIndex(p.statics),
    drivableMask: p.drivableMask ?? null,
  });
  c.materialFrictionById = p.materialFrictionById ?? null;
  c.materialResistanceById = p.materialResistanceById ?? null;
  c.searchMaps = unpackCellMaps(p.searchMaps ?? null);
  if (p.tick) applyColliderTick(c, p.tick);
  return c;
}

/**
 * What moves: each moved owner's frames and bounds, and the index's
 * per-owner and per-sub-part switches. A tick's worth, every tick.
 */
export function packColliderTick(collider) {
  const moved = [];
  for (const [key, m] of collider.moved) {
    moved.push([key, Array.from(m.fwd), Array.from(m.inv), m.x, m.y, m.z, m.radius, m.sub ?? -1, m.owner ?? null]);
  }
  const s = collider.statics;
  const disabled = s?._disabled ? s._disabled.slice() : null;
  // Local mod (sandbag-break.js): a damaged sandbag wall's chunks are owners
  // added on the page, whose triangles the worker never gets (above), so to
  // the bots the baked wall stands until most of it is down.
  // shortcut: the bots see a half-knocked wall as whole; send the chunks' triangles if they shoot into gaps.
  if (disabled && s.aiSolid) for (const id of s.aiSolid) disabled[id] = 0;
  return {
    waterLevel: collider.waterLevel,
    moved,
    disabled,
    body: s?._body ? s._body.slice() : null,
    subActive: s?._subActive ? s._subActive.slice() : null,
    owners: s?.ownerNodes?.length ?? 0,
  };
}

/** Lay a tick's `packColliderTick` on the worker's copy. */
export function applyColliderTick(c, t) {
  if (!c || !t) return;
  c.waterLevel = t.waterLevel;
  const s = c.statics;
  // Owners added on the page since (`addOwner`: a spawned hull's own
  // triangles arrive with the next full copy; until then a stub keeps the
  // switches' lengths in step).
  if (s && t.owners > s.ownerNodes.length) {
    for (let i = s.ownerNodes.length; i < t.owners; i++) s.ownerNodes.push({ name: '', owner: i });
  }
  if (s) {
    if (t.disabled) s._disabled = t.disabled;
    if (t.body) s._body = t.body;
    if (t.subActive) s._subActive = t.subActive;
  }
  const seen = new Set();
  for (const [key, fwd, inv, x, y, z, radius, sub, owner] of t.moved) {
    seen.add(key);
    let m = c.moved.get(key);
    if (!m) {
      m = { fwd: new Float64Array(16), inv: new Float64Array(16), x: 0, y: 0, z: 0, radius: 0, sub: -1 };
      if (owner != null) m.owner = owner;
      c.moved.set(key, m);
    }
    m.fwd.set(fwd); m.inv.set(inv);
    m.x = x; m.y = y; m.z = z; m.radius = radius; m.sub = sub;
  }
  for (const key of [...c.moved.keys()]) if (!seen.has(key)) c.moved.delete(key);
  // The index's own moved pass (`WorldCollider.setMovedOwner` installs it on
  // the page the first time a hull moves).
  if (s && c.moved.size && !s.movedPass) {
    s.movedPass = (ox, oy, oz, dx, dy, dz, best, skipOwner, out, groups = 0, ownHits = 0) =>
      c.castMoved(ox, oy, oz, dx, dy, dz, best, skipOwner, out, groups, ownHits);
  }
}
