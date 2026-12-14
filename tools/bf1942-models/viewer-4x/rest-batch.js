// Local mod (features/bot-performance-plan, round 10): what has come to rest
// on the ground drawn in a few calls, however much of it there is.
//
// A heavy Berlin fight left about 80 calls a frame of corpses drawn on their
// parts (every body within 15 m: face, eyes, mouth, jacket, trousers, hands,
// helmet, packs, weapon, each a call), most of the 66 calls of merged
// soldiers (the far corpses, bot-merge.js, one call each) and 79 of severed
// parts (gore.js: each part two to four skinned meshes, each the whole body's
// geometry with the other bones shrunk away). None of it moves once it lies.
//
// So a body or a part at rest is baked: each of its meshes is skinned once
// here, on the CPU, into world space, exactly as the shader placed it
// (`matrixWorld * bindMatrixInverse * sum(w * bone * boneInverse) *
// bindMatrix`), its collapsed triangles (a cut bone's, a part's shrunk body)
// dropped, and its vertices appended to a buffer per material in its cell of
// the map (`cell` m square). Its meshes go to `layer`, off the camera's and
// the sun's.
//
// Two tiers, as a living man is drawn (bot-merge.js): a body is baked on its
// own materials at full resolution (`near`), in small cells (`nearCell` m), and
// as its one-call merged mesh on its kit's atlas (`far`), in large ones
// (`cell` m). A small cell within `nearRange` m of the camera draws its bodies
// at full resolution, one call a material, and blanks them in the atlas
// buffer; everywhere else the atlas buffers draw, one call an atlas a large
// cell, so a field of bodies of the same kits is a handful of calls. What has
// no atlas (a severed part, a kit on the ground) is drawn on its own
// materials in its large cell, near or far.
//
// Appending copies only the new body; taking one away blanks its triangles,
// and a buffer is packed again once half of it is blank. A body that moves
// again (a blast wakes it, a cut takes another limb) is taken out by its owner
// (`remove`) and draws on its parts as before.
//
// The sun's shadow: a cell's bodies that cast are kept again as positions
// alone, one depth-only mesh a cell on the shadow-only layer, which casts while
// the cell is within `shadowRange` m of the camera.
//
// `?restbatch=0` turns it off.

import * as THREE from './vendor/three.module.js';
import { attributeKey, materialKey, mergedMaterial } from './static-batch.js';

export const REST_BATCH = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('restbatch') !== '0',
  /** The layer a baked body's meshes are put on (off the camera's and the sun's). */
  layer: 21,
  /** A large cell's side (m): the atlas buffers and the shadow. */
  cell: 32,
  /** A small cell's side (m): the full-resolution buffers. */
  nearCell: 8,
  /** A small cell this near the camera (m, to its nearest edge) draws its
   *  bodies at full resolution; farther, on their atlases (bot-merge.js's 15 m). */
  nearRange: 15,
  /** A large cell this near the camera (m, to its nearest edge) casts
   *  (bot-visuals.js `CORPSE_SHADOW_RANGE`). */
  shadowRange: 20,
  /** A triangle whose corners all lie this near each other (m) is dropped. */
  collapsed: 2e-3,
};

const SKIP_ATTRS = new Set(['skinIndex', 'skinWeight']);
const _m = new THREE.Matrix4(), _pre = new THREE.Matrix4();
const _n3 = new THREE.Matrix3();

/** Can `o` be baked: a plain solid mesh on one material, no morphs, nothing
 *  that fades or blends. */
export function bakeable(o) {
  if (!o.isMesh || o.isInstancedMesh || o.isBatchedMesh) return false;
  const m = o.material, g = o.geometry;
  if (!m || Array.isArray(m) || !m.visible || m.transparent) return false;
  if (m.userData?.textureFade || m.userData?.additive || o.userData?.effect) return false;
  if (!g?.attributes?.position || g.morphAttributes?.position) return false;
  if (o.isSkinnedMesh && (!o.skeleton || !g.attributes.skinIndex || !g.attributes.skinWeight)) return false;
  return true;
}

/** An attribute's values as plain floats, one item after another. */
function floats(a) {
  if (!a.isInterleavedBufferAttribute && !a.normalized && a.array instanceof Float32Array) return a.array;
  const out = new Float32Array(a.count * a.itemSize);
  for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.getComponent(i, c);
  return out;
}

/** `o`'s vertices in world space: positions, normals (if any) and its other
 *  attributes as they are, its triangles with the collapsed ones dropped and
 *  its vertices compacted to the ones used. Null if nothing is left. */
function bake(o) {
  const it = bakeSteps(o);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/** `bake` in slices: yields every `BAKE_SLICE` vertices of its transform (rest-batch's `begin`). */
const BAKE_SLICE = 2048;
function* bakeSteps(o) {
  const g = o.geometry;
  const P = floats(g.attributes.position), N = g.attributes.normal ? floats(g.attributes.normal) : null;
  const count = g.attributes.position.count;
  const pos = new Float32Array(count * 3);
  const nrm = N ? new Float32Array(count * 3) : null;
  if (o.isSkinnedMesh) {
    const sk = o.skeleton;
    // Per bone, the whole chain: matrixWorld * bindMatrixInverse * bone * boneInverse * bindMatrix.
    _pre.multiplyMatrices(o.matrixWorld, o.bindMatrixInverse);
    const mats = new Float32Array(sk.bones.length * 16);
    for (let b = 0; b < sk.bones.length; b++) {
      _m.multiplyMatrices(sk.bones[b].matrixWorld, sk.boneInverses[b]).premultiply(_pre).multiply(o.bindMatrix);
      mats.set(_m.elements, b * 16);
    }
    const SI = floats(g.attributes.skinIndex), SW = floats(g.attributes.skinWeight);
    const we = o.matrixWorld.elements;
    for (let i = 0; i < count; i++) {
      if (i && i % BAKE_SLICE === 0) yield;
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      let px = 0, py = 0, pz = 0, nx = 0, ny = 0, nz = 0, ws = 0;
      const ax = N ? N[i * 3] : 0, ay = N ? N[i * 3 + 1] : 0, az = N ? N[i * 3 + 2] : 0;
      for (let k = 0; k < 4; k++) {
        const w = SW[i * 4 + k];
        if (!w) continue;
        const m = SI[i * 4 + k] * 16;
        if (m >= mats.length) continue;
        px += w * (mats[m] * x + mats[m + 4] * y + mats[m + 8] * z + mats[m + 12]);
        py += w * (mats[m + 1] * x + mats[m + 5] * y + mats[m + 9] * z + mats[m + 13]);
        pz += w * (mats[m + 2] * x + mats[m + 6] * y + mats[m + 10] * z + mats[m + 14]);
        if (N) {
          nx += w * (mats[m] * ax + mats[m + 4] * ay + mats[m + 8] * az);
          ny += w * (mats[m + 1] * ax + mats[m + 5] * ay + mats[m + 9] * az);
          nz += w * (mats[m + 2] * ax + mats[m + 6] * ay + mats[m + 10] * az);
        }
        ws += w;
      }
      if (!ws) {
        px = we[0] * x + we[4] * y + we[8] * z + we[12];
        py = we[1] * x + we[5] * y + we[9] * z + we[13];
        pz = we[2] * x + we[6] * y + we[10] * z + we[14];
        nx = we[0] * ax + we[4] * ay + we[8] * az; ny = we[1] * ax + we[5] * ay + we[9] * az; nz = we[2] * ax + we[6] * ay + we[10] * az;
      }
      pos[i * 3] = px; pos[i * 3 + 1] = py; pos[i * 3 + 2] = pz;
      if (nrm) {
        const l = Math.hypot(nx, ny, nz) || 1;
        nrm[i * 3] = nx / l; nrm[i * 3 + 1] = ny / l; nrm[i * 3 + 2] = nz / l;
      }
    }
  } else {
    const e = o.matrixWorld.elements;
    const n = new THREE.Matrix3().getNormalMatrix(o.matrixWorld).elements; // its own: another bake may run between slices
    for (let i = 0; i < count; i++) {
      if (i && i % BAKE_SLICE === 0) yield;
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      pos[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
      pos[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      pos[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (nrm) {
        const ax = N[i * 3], ay = N[i * 3 + 1], az = N[i * 3 + 2];
        const nx = n[0] * ax + n[3] * ay + n[6] * az, ny = n[1] * ax + n[4] * ay + n[7] * az, nz = n[2] * ax + n[5] * ay + n[8] * az;
        const l = Math.hypot(nx, ny, nz) || 1;
        nrm[i * 3] = nx / l; nrm[i * 3 + 1] = ny / l; nrm[i * 3 + 2] = nz / l;
      }
    }
  }
  // The triangles, a mirrored placement's turned back, the collapsed dropped.
  const flip = o.matrixWorld.determinant() < 0;
  const src = g.index ? g.index.array : null;
  const tris = src ? g.index.count : count;
  const keep = new Uint32Array(tris);
  let kept = 0;
  const lim2 = REST_BATCH.collapsed * REST_BATCH.collapsed;
  const d2 = (a, b) => {
    const x = pos[a * 3] - pos[b * 3], y = pos[a * 3 + 1] - pos[b * 3 + 1], z = pos[a * 3 + 2] - pos[b * 3 + 2];
    return x * x + y * y + z * z;
  };
  for (let t = 0; t + 2 < tris; t += 3) {
    const a = src ? src[t] : t, b = src ? src[t + 1] : t + 1, c = src ? src[t + 2] : t + 2;
    if (d2(a, b) < lim2 && d2(b, c) < lim2 && d2(a, c) < lim2) continue;
    if (!Number.isFinite(pos[a * 3] + pos[b * 3] + pos[c * 3])) continue;
    keep[kept++] = a;
    keep[kept++] = flip ? c : b;
    keep[kept++] = flip ? b : c;
  }
  if (!kept) return null;
  const remap = new Int32Array(count).fill(-1);
  let used = 0;
  for (let i = 0; i < kept; i++) if (remap[keep[i]] < 0) remap[keep[i]] = used++;
  const names = Object.keys(g.attributes).filter(k => !SKIP_ATTRS.has(k)).sort();
  const attrs = {};
  for (const k of names) {
    const sz = g.attributes[k].itemSize;
    const from = k === 'position' ? pos : k === 'normal' && nrm ? nrm : floats(g.attributes[k]);
    const out = new Float32Array(used * sz);
    for (let i = 0; i < count; i++) {
      const r = remap[i];
      if (r < 0) continue;
      for (let c = 0; c < sz; c++) out[r * sz + c] = from[i * sz + c];
    }
    // Plain floats: a normalized integer attribute was read as its value.
    attrs[k] = { data: out, size: sz };
  }
  const index = new Uint32Array(kept);
  for (let i = 0; i < kept; i++) index[i] = remap[keep[i]];
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  const ap = attrs.position.data;
  for (let i = 0; i < ap.length; i += 3) {
    if (ap[i] < x0) x0 = ap[i]; if (ap[i] > x1) x1 = ap[i];
    if (ap[i + 1] < y0) y0 = ap[i + 1]; if (ap[i + 1] > y1) y1 = ap[i + 1];
    if (ap[i + 2] < z0) z0 = ap[i + 2]; if (ap[i + 2] > z1) z1 = ap[i + 2];
  }
  return { attrs, index, verts: used, box: new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)) };
}

/** A growing buffer of baked pieces on one material (or positions alone). */
function createBucket(holder, material, names, sizes, { depthOnly = false, layer = 0, name }) {
  let vCap = 0, iCap = 0, vUsed = 0, iUsed = 0, holes = 0;
  let arrays = {}, index = null;
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.name = name;
  mesh.matrixAutoUpdate = false;
  mesh.raycast = () => {};
  mesh.castShadow = false;
  if (depthOnly) { mesh.layers.set(layer); mesh.userData.shadowMerge = true; }
  else mesh.userData.noCast = true;
  mesh.userData.restBatch = true;
  holder.add(mesh);
  const entries = new Map();   // owner -> [{ data, vStart, vCount, iStart, iCount, hidden }]
  const box = new THREE.Box3();
  const sphere = new THREE.Sphere();

  function grow(vNeed, iNeed) {
    if (vNeed <= vCap && iNeed <= iCap) return;
    vCap = Math.max(vNeed, vCap * 2, 1024);
    iCap = Math.max(iNeed, iCap * 2, 3072);
    const next = {};
    const fresh = new THREE.BufferGeometry();
    for (const k of names) {
      const arr = new Float32Array(vCap * sizes[k]);
      if (arrays[k]) arr.set(arrays[k].subarray(0, vUsed * sizes[k]));
      next[k] = arr;
      const attr = new THREE.BufferAttribute(arr, sizes[k]);
      attr.setUsage(THREE.DynamicDrawUsage);
      fresh.setAttribute(k, attr);
    }
    const idx = new Uint32Array(iCap);
    if (index) idx.set(index.subarray(0, iUsed));
    const ia = new THREE.BufferAttribute(idx, 1);
    ia.setUsage(THREE.DynamicDrawUsage);
    fresh.setIndex(ia);
    fresh.setDrawRange(0, iUsed);
    fresh.boundingSphere = sphere;
    arrays = next;
    index = idx;
    mesh.geometry.dispose();
    mesh.geometry = fresh;
  }

  /** A piece's triangles written (or blanked) where they lie. */
  function indices(p, on) {
    if (on) { const src = p.data.index; for (let i = 0; i < src.length; i++) index[p.iStart + i] = src[i] + p.vStart; }
    else index.fill(0, p.iStart, p.iStart + p.iCount);
    const ia = mesh.geometry.index;
    ia.addUpdateRange(p.iStart, p.iCount);
    ia.needsUpdate = true;
  }

  function write(p) {
    const g = mesh.geometry;
    const d = p.data;
    p.vStart = vUsed;
    p.iStart = iUsed;
    p.vCount = d.verts;
    p.iCount = d.index.length;
    for (const k of names) {
      arrays[k].set(d.attrs[k].data, vUsed * sizes[k]);
      const a = g.attributes[k];
      a.addUpdateRange(vUsed * sizes[k], d.verts * sizes[k]);
      a.needsUpdate = true;
    }
    vUsed += d.verts;
    iUsed += p.iCount;
    indices(p, !p.hidden);
    g.setDrawRange(0, iUsed);
    box.union(d.box);
    box.getBoundingSphere(sphere);
  }

  function repack() {
    const all = [...entries.values()].flat();
    vUsed = 0; iUsed = 0; holes = 0; vCap = 0; iCap = 0; arrays = {}; index = null;
    box.makeEmpty();
    let vn = 0, inn = 0;
    for (const p of all) { vn += p.data.verts; inn += p.data.index.length; }
    grow(Math.max(vn, 1), Math.max(inn, 3));
    for (const p of all) write(p);
  }

  return {
    mesh,
    get size() { return entries.size; },
    get verts() { return vUsed; },
    add(owner, datas, hidden = false) {
      let vn = vUsed, inn = iUsed;
      for (const d of datas) { vn += d.verts; inn += d.index.length; }
      grow(vn, inn);
      const list = [];
      for (const d of datas) { const p = { data: d, hidden }; write(p); list.push(p); }
      entries.set(owner, list);
    },
    /** `owner` drawn or not (its triangles blanked), kept in place. */
    show(owner, on) {
      for (const p of entries.get(owner) ?? []) {
        if (p.hidden === !on) continue;
        p.hidden = !on;
        indices(p, on);
      }
    },
    remove(owner) {
      const list = entries.get(owner);
      if (!list) return;
      entries.delete(owner);
      for (const p of list) { if (!p.hidden) indices(p, false); holes += p.iCount; }
      if (entries.size && holes > iUsed / 2) repack();
    },
    dispose() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      if (!depthOnly) material.dispose();
    },
  };
}

/**
 * `page`: `parent()` (the group the batches hang in), `camera()`,
 * `shadowLayer` (gfx-lab.js `SHADOW_ONLY_LAYER`).
 */
export function createRestBatch(page) {
  let holder = null;
  // Drawn by the batch (true), or every baked owner back on its own parts
  // with the batch hidden (the benchmark's A/B, `drawn`).
  let drawing = true;
  // Small cells: { key, x0, z0, size, near: Map(key -> bucket), owners: Set, isNear }
  // Large cells: { key, x0, z0, size, far: Map(key -> bucket), all: Map, shadow: bucket|null }
  const small = new Map(), large = new Map();
  const owners = new Map();    // owner -> { small, large, keys: [[cell, tier, key]], shadow, hasFar, meshes }
  const depthMaterial = new THREE.MeshBasicMaterial({ colorWrite: false });
  depthMaterial.side = THREE.DoubleSide;
  depthMaterial.shadowSide = THREE.DoubleSide;
  const stats = { bakes: 0, removes: 0, bakeMs: 0, bakeMax: 0, slices: 0, cancelled: 0, skipped: 0, swaps: 0, why: {} };

  function ensureHolder() {
    const parent = page.parent?.();
    if (!parent) return null;
    if (!holder || holder.parent !== parent) {
      holder?.removeFromParent();
      holder = new THREE.Group();
      holder.name = 'rest-batch';
      holder.matrixAutoUpdate = false;
      parent.add(holder);
    }
    return holder;
  }

  function cellIn(grid, size, x, z, make) {
    const i = Math.floor(x / size), j = Math.floor(z / size);
    const key = `${i},${j}`;
    let c = grid.get(key);
    if (!c) { c = { key, x0: i * size, z0: j * size, size, ...make() }; grid.set(key, c); }
    return c;
  }
  /** Squared distance (m, horizontal) from the camera to a cell's nearest edge. */
  function d2Of(c, cx, cz) {
    const dx = Math.max(c.x0 - cx, 0, cx - (c.x0 + c.size)), dz = Math.max(c.z0 - cz, 0, cz - (c.z0 + c.size));
    return dx * dx + dz * dz;
  }
  function nearNow(c) {
    const cam = page.camera?.();
    return !!cam && d2Of(c, cam.position.x, cam.position.z) < REST_BATCH.nearRange ** 2;
  }

  /** Bake `meshes` into a map key -> { mat, names, datas }. */
  function* bakeAll(meshes, shadowData, baked) {
    const byKey = new Map();
    for (const { mesh: o, casts } of meshes) {
      if (!bakeable(o)) { stats.skipped++; continue; }
      let d = null;
      try { d = yield* bakeSteps(o); } catch (error) { console.warn('rest-batch bake', error); }
      if (!d) continue;
      const names = Object.keys(d.attrs).sort();
      const key = `${materialKey(o.material)}#${attributeKey(o.geometry)}#${names.join(',')}#${o.renderOrder}`;
      let e = byKey.get(key);
      if (!e) byKey.set(key, e = { mat: o.material, names, datas: [], renderOrder: o.renderOrder });
      e.datas.push(d);
      if (casts && shadowData) shadowData.push({ attrs: { position: d.attrs.position }, index: d.index, verts: d.verts, box: d.box });
      baked?.push(o);
    }
    return byKey;
  }

  function addTo(cell, tier, owner, byKey, keys, hidden, visible) {
    const map = cell[tier];
    for (const [key, e] of byKey) {
      let b = map.get(key);
      if (!b) {
        const sizes = {};
        for (const k of e.names) sizes[k] = e.datas[0].attrs[k].size;
        b = createBucket(holder, mergedMaterial(e.mat), e.names, sizes, { name: 'rest-batch' });
        b.mesh.renderOrder = e.renderOrder;
        b.mesh.visible = visible;
        map.set(key, b);
      }
      b.add(owner, e.datas, hidden);
      keys.push([cell, tier, key]);
    }
  }

  function dropBucket(cell, tier, key) {
    const b = cell[tier].get(key);
    if (!b || b.size) return;
    b.dispose();
    cell[tier].delete(key);
  }

  /** `begin`'s work: the bakes, a slice at a time, then the owner put in his cells in one go. */
  function* bakeJob(owner, parts, far, at) {
    const shadowData = [];
    const baked = [];
    const nearKeys = yield* bakeAll(parts, shadowData, baked);
    if (!baked.length) return false;
    const farKeys = far ? yield* bakeAll([{ mesh: far, casts: false }], null, null) : null;
    yield; // the buffers written in a slice of their own
    if (owners.has(owner) || !ensureHolder()) return false;
    const lc = cellIn(large, REST_BATCH.cell, at.x, at.z, () => ({ far: new Map(), all: new Map(), shadow: null }));
    const keys = [];
    const hasFar = !!farKeys?.size;
    let sc = null;
    if (hasFar) {
      sc = cellIn(small, REST_BATCH.nearCell, at.x, at.z, () => ({ near: new Map(), owners: new Set(), isNear: null }));
      if (sc.isNear === null) sc.isNear = nearNow(sc);
      addTo(sc, 'near', owner, nearKeys, keys, false, sc.isNear);
      addTo(lc, 'far', owner, farKeys, keys, sc.isNear, true);
      sc.owners.add(owner);
    } else addTo(lc, 'all', owner, nearKeys, keys, false, true);
    if (shadowData.length) {
      if (!lc.shadow) {
        lc.shadow = createBucket(holder, depthMaterial, ['position'], { position: 3 },
          { depthOnly: true, layer: page.shadowLayer ?? 27, name: 'rest-batch-shadow' });
      }
      lc.shadow.add(owner, shadowData);
    }
    const record = { small: sc, large: lc, keys, shadow: shadowData.length > 0, hasFar, meshes: [] };
    for (const o of baked) {
      record.meshes.push({ mesh: o, mask: o.layers.mask });
      if (drawing) o.layers.set(REST_BATCH.layer);
    }
    owners.set(owner, record);
    return true;
  }

  return {
    /**
     * Bake `owner`: `parts` (its meshes, each `{ mesh, casts }`), drawn near
     * and, without `far`, far as well; `far`, a mesh to draw it by from afar
     * (its bot-merge.js mesh), or null. `at` (a Vector3) places it in its
     * cells. Its parts go to `REST_BATCH.layer`; `far` is the caller's.
     * False if nothing could be baked.
     */
    add(owner, parts, far, at) {
      const job = this.begin(owner, parts, far, at);
      return job ? job.step() : false;
    },
    /**
     * `add` in slices, for a frame's budget: `step(ms)` bakes on for about
     * `ms` and gives 'more', or true once the owner is in the batch (false if
     * nothing could be baked). Nothing changes until that last step, so
     * `cancel()` (or dropping the job) leaves everything as it was. The owner
     * must lie still meanwhile: his meshes are read as each slice reaches them.
     */
    begin(owner, parts, far, at) {
      if (!REST_BATCH.on || owners.has(owner) || !ensureHolder()) return null;
      const run = bakeJob(owner, parts, far, at.clone());
      let done = null;
      return {
        step(budget = Infinity) {
          if (done !== null) return done;
          const t0 = performance.now(), end = t0 + budget;
          let r;
          do r = run.next(); while (!r.done && performance.now() < end);
          const ms = performance.now() - t0;
          stats.bakeMs += ms;
          stats.bakeMax = Math.max(stats.bakeMax, ms);
          stats.slices++;
          if (!r.done) return 'more';
          done = !!r.value;
          if (done) stats.bakes++;
          return done;
        },
        cancel() { if (done === null) { run.return(); done = false; stats.cancelled++; } },
      };
    },
    has: owner => owners.has(owner),
    /** Local mod (features/benchmark-63-bots): how many of `owner`'s meshes
     *  were baked (the rest still draw on their own). */
    bakedCount: owner => owners.get(owner)?.meshes.length ?? 0,
    /** Whether what is baked is drawn through the batch (`drawn`). */
    get drawing() { return drawing; },
    /** Local mod (round 12, bench.js A/B): draw what is baked through the
     *  batch (true), or every baked owner on its own parts again with the
     *  batch hidden (false). Nothing is baked or taken out. */
    drawn(on) {
      on = !!on;
      if (on === drawing) return;
      drawing = on;
      if (holder) holder.visible = on;
      for (const r of owners.values()) {
        for (const m of r.meshes) {
          if (on) { m.mask = m.mesh.layers.mask; m.mesh.layers.set(REST_BATCH.layer); }
          else if (m.mesh.layers.mask === 1 << REST_BATCH.layer) m.mesh.layers.mask = m.mask;
        }
      }
    },
    /** Take `owner` out: its meshes back on their own layers. `why` is counted. */
    remove(owner, why = 'gone') {
      const r = owners.get(owner);
      if (!r) return false;
      owners.delete(owner);
      stats.why[why] = (stats.why[why] ?? 0) + 1;
      for (const { mesh, mask } of r.meshes) if (mesh.layers.mask === 1 << REST_BATCH.layer) mesh.layers.mask = mask;
      for (const [cell, tier, key] of r.keys) {
        cell[tier].get(key)?.remove(owner);
        dropBucket(cell, tier, key);
      }
      if (r.shadow && r.large.shadow) {
        r.large.shadow.remove(owner);
        if (!r.large.shadow.size) { r.large.shadow.dispose(); r.large.shadow = null; }
      }
      if (r.small) {
        r.small.owners.delete(owner);
        if (!r.small.owners.size) small.delete(r.small.key);
      }
      if (!r.large.far.size && !r.large.all.size && !r.large.shadow) large.delete(r.large.key);
      stats.removes++;
      return true;
    },
    /** Once a frame: each small cell's tier, each large cell's shadow, by
     *  their distance from the camera. */
    tick() {
      const cam = page.camera?.();
      if (!cam) return;
      const cx = cam.position.x, cz = cam.position.z;
      const n2 = REST_BATCH.nearRange ** 2, s2 = REST_BATCH.shadowRange ** 2;
      for (const c of small.values()) {
        const near = d2Of(c, cx, cz) < n2;
        if (near === c.isNear) continue;
        c.isNear = near;
        for (const b of c.near.values()) b.mesh.visible = near;
        // Its bodies blanked in (or written back to) their atlas buffers.
        for (const owner of c.owners) {
          const r = owners.get(owner);
          if (!r?.hasFar) continue;
          for (const [cell, tier, key] of r.keys) if (tier === 'far') cell.far.get(key)?.show(owner, !near);
          stats.swaps++;
        }
      }
      for (const c of large.values()) if (c.shadow) c.shadow.mesh.castShadow = d2Of(c, cx, cz) < s2;
    },
    stats() {
      let buckets = 0, drawnNear = 0, drawnFar = 0, verts = 0;
      let drawnAll = 0;
      for (const c of small.values()) {
        buckets += c.near.size;
        drawnNear += c.isNear ? c.near.size : 0;
        for (const b of c.near.values()) verts += b.verts;
      }
      for (const c of large.values()) {
        buckets += c.far.size + c.all.size;
        drawnFar += c.far.size;
        drawnAll += c.all.size;
        for (const m of [c.far, c.all]) for (const b of m.values()) verts += b.verts;
      }
      return { ...stats, why: { ...stats.why }, owners: owners.size, smallCells: small.size, largeCells: large.size, buckets, drawnNear, drawnFar, drawnAll, verts,
        bakeMs: +stats.bakeMs.toFixed(1), bakeMax: +stats.bakeMax.toFixed(1),
        bakeMean: stats.bakes ? +(stats.bakeMs / stats.bakes).toFixed(2) : 0 };
    },
  };
}
