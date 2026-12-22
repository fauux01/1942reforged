// Local mod (viewer-4x, 60 fps): the level's statics merged into fewer draws.
//
// A placed building is dozens of meshes, each a draw call of about 13 us on
// this page's WebGL (features/bot-fight-performance, "Toward 60 fps"): Berlin
// drew 1,157 of them a frame, 6.4 ms. Every one has a material of its own
// (`bindDynamicShading` builds one a mesh), but most of those are the same
// material: same picture, same lightmap, same shade, same program. Meshes that
// agree in all of that are drawn here as ONE mesh: their triangles copied
// into one geometry in world space, one draw call for the lot.
//
// (`THREE.BatchedMesh` was tried first and was slower: Chrome's WebGL on Metal
// runs a multi-draw as the separate draws it stands for, so it saved nothing
// on the GPU side and cost its own per-instance culling in JS.)
//
// The meshes themselves stay where they are and keep doing everything they
// did: the distance cull, the small-mesh cull, the LOD rungs and the damage
// states still set their `visible`, the collider and the casts still read
// them. Only their own draw is switched off: they are moved to a layer the
// camera does not draw (`STATIC_BATCH.layer`; the replay's raycaster takes
// every layer). Whether a member is drawn (it and all its ancestors visible)
// is asked in the frame its LOD changes rung or tree-foliage.js fades its tree
// (`touchStatic`), and by turns over four frames for whatever else changes it
// (asking all of Gavutu's 13,287 every frame was 1.2 ms, features/
// perf-2026-12-22); when it changes, the index list is rebuilt. Whole
// groups the camera cannot see are dropped by three's own frustum test on the
// merged bounds.
//
// Left out: anything that moves (only frozen subtrees, level-statics.js
// `freezeStatics`, and nothing under the spawners), see-through materials
// (sorted per object), fading ones, environment-mapped ones, the terrain and
// its edge copies, and any mesh whose geometry has attributes its group's
// others lack. A material several meshes share (a trench's, x12 on Anzio) is
// merged like any other: they share its shade too, so one draw of it is what
// each of theirs was. `?staticbatch=0` turns it off.
//
// The sun's shadow pass draws depth only, so there every opaque static caster
// in a cell is one mesh whatever its material (`shadowMerge`): positions only,
// on the shadow-only layer, while the members and the colour merges stop
// casting by themselves (`userData.shadowMerged`, which `gfx-lab.js` `casts`
// reads). On Anzio that was about 250 of a shadow frame's 770 draws.
// `?shadowmerge=0` turns that half off.

import * as THREE from './vendor/three.module.js';

export const STATIC_BATCH = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('staticbatch') !== '0',
  /** The fewest meshes worth a merge. */
  min: 2,
  /** Frames a level root must stand before it is merged (its passes done). */
  settle: 90,
  /** The most vertices one merged mesh may hold. */
  maxVertices: 1 << 20,
  /** The layer a merged member is put on (off the camera's): three's own
   *  walk then skips its frustum test and geometry check too, where a member
   *  with its material switched off still paid both. */
  layer: 28,
  /** Every member is asked once in this many frames, and each frame on a level with fewer than `wholeUnder`. */
  slices: 4,
  wholeUnder: 500,
  /** Side of the square cells a merge is kept within (m). 384 against 96
   *  took another 33 of a 64-bot Anzio frame's draws: a house's pieces are
   *  each their own picture, so only its copies across the town share one. */
  cell: (() => {
    // `?sbcell=96` for the owner's A/B against round 4's 384 (features/bot-performance-plan).
    const v = typeof location === 'undefined' ? NaN : Number(new URLSearchParams(location.search).get('sbcell'));
    // 2048 (2026-12-21, features/bot-fight-performance): Gavutu's island straddled the 384 m and 1024 m cells'
    // edges, so each of its materials drew once a cell. 864 -> 607 draws in one view, 3 % more triangles sent.
    return Number.isFinite(v) && v >= 16 ? v : 2048;
  })(),
  /** One depth-only mesh per cell for the shadow pass. */
  shadow: typeof location === 'undefined' || new URLSearchParams(location.search).get('shadowmerge') !== '0',
};

/** A mesh whose material or visibility was just changed: its merge follows in the next frame's `sync`. */
export const touchStatic = mesh => { if (STATIC_BATCH.on) touched.add(mesh); };
const touched = new Set();

const SKIP_KINDS = new Set(['spawners', 'terrain', 'water', 'sky', 'controlPoints', 'flagCloth', 'flagClothAlt']);
const _v = new THREE.Vector3();
const _n = new THREE.Matrix3();
const _s = new THREE.Vector3();

function frozenEligible(mesh, root) {
  let frozen = false;
  for (let n = mesh; n; n = n.parent) {
    if (SKIP_KINDS.has(n.userData?.kind)) return false;
    if (/spawner|^terrainEdge/i.test(n.name || '')) return false;
    // A hull the interpolation steps (`local-look.js` `skipRendererWalk`)
    // carries a method of its own too, and it moves.
    if (n.updateMatrixWorld?.__walkSkip) return false;
    if (Object.hasOwn(n, 'updateMatrixWorld')) frozen = true;
    if (n === root) break;
  }
  return frozen;
}

function shade(m) {
  const v = m.bfShade?.value;
  return v ? `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)},${v.w.toFixed(3)}` : '';
}

// A texture by the picture it samples and how, not by its object: a baked
// level hands out one Texture a glTF texture entry, so the same picture on
// two buildings (Gavutu's `gav_steel_0` .. `_3`) was two keys and never merged.
const textureKey = t => t ? [t.source?.uuid ?? t.uuid, t.wrapS, t.wrapT, t.repeat.x, t.repeat.y, t.offset.x, t.offset.y,
  t.rotation, t.center.x, t.center.y, t.flipY, t.colorSpace, t.magFilter, t.minFilter, t.anisotropy, t.channel].join(',') : '-';

/** A tree inside its fade band wears a clone of its material for the opacity
 *  (tree-foliage.js `bandClone`, `bfBandOf`): merged by the material it comes back to. */
const own = m => m?.bfBandOf ?? m;

export function materialKey(m) {
  return [
    // The exporter numbers a material's copies (`gav_rust_0`, `gav_rust_2`): the same material.
    m.type, m.name?.replace(/_\d+$/, ''), textureKey(m.map), textureKey(m.lightMap), m.lightMapIntensity ?? '',
    m.color?.getHexString?.() ?? '', m.side, m.alphaTest, m.depthWrite, m.depthTest, m.blending,
    m.vertexColors, m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits,
    m.customProgramCacheKey?.() ?? '', shade(m), JSON.stringify(m.userData?.materialDiffuse ?? null),
  ].join('|');
}

export function attributeKey(g) {
  return Object.keys(g.attributes).sort().map(k => {
    const a = g.attributes[k];
    return `${k}:${a.itemSize}:${a.normalized ? 1 : 0}`;
  }).join(',');
}

export function mergedMaterial(rep) {
  const mat = rep.clone();
  mat.visible = true;
  mat.userData = rep.userData;
  if (rep.bfShade) mat.bfShade = rep.bfShade;
  // The same shader as the members': their vertices are already where the
  // members' model matrices put them, and this mesh's is the identity.
  if (typeof rep.onBeforeCompile === 'function') mat.onBeforeCompile = rep.onBeforeCompile;
  if (typeof rep.customProgramCacheKey === 'function') mat.customProgramCacheKey = rep.customProgramCacheKey;
  return mat;
}

/** Merge `list` (meshes agreeing in material key and attributes) into one
 *  world-space mesh; the members go to `layer`. Null past `maxVertices`.
 *  `depthOnly`: positions alone, a plain material, the members left where
 *  they are (the shadow pass's merge). */
export function mergeMeshes(list, layer = STATIC_BATCH.layer, name = 'static-merge', depthOnly = false) {
  const names = depthOnly ? ['position'] : Object.keys(list[0].geometry.attributes);
  let verts = 0, idx = 0;
  for (const o of list) {
    const g = o.geometry;
    verts += g.attributes.position.count;
    idx += g.index ? g.index.count : g.attributes.position.count;
  }
  if (verts > STATIC_BATCH.maxVertices) return null;
  const out = {};
  for (const k of names) {
    const a = list[0].geometry.attributes[k];
    out[k] = { size: a.itemSize, normalized: a.normalized, data: new Float32Array(verts * a.itemSize) };
  }
  const full = new Uint32Array(idx);
  const members = [];
  let vo = 0, io = 0;
  for (const o of list) {
    const g = o.geometry;
    const P = g.attributes.position;
    const m = o.matrixWorld;
    _n.getNormalMatrix(m);
    for (const k of names) {
      const a = g.attributes[k], dst = out[k].data, sz = a.itemSize;
      for (let i = 0; i < a.count; i++) {
        if (k === 'position') {
          _v.fromBufferAttribute(a, i).applyMatrix4(m);
          dst[(vo + i) * 3] = _v.x; dst[(vo + i) * 3 + 1] = _v.y; dst[(vo + i) * 3 + 2] = _v.z;
        } else if (k === 'normal') {
          _v.fromBufferAttribute(a, i).applyMatrix3(_n).normalize();
          dst[(vo + i) * 3] = _v.x; dst[(vo + i) * 3 + 1] = _v.y; dst[(vo + i) * 3 + 2] = _v.z;
        } else if (k === 'treeCenter') {
          // A leaf sprite (tree-foliage.js) is built about its centre, in the mesh's space.
          _v.fromBufferAttribute(a, i).applyMatrix4(m);
          dst[(vo + i) * 3] = _v.x; dst[(vo + i) * 3 + 1] = _v.y; dst[(vo + i) * 3 + 2] = _v.z;
        } else if (k === 'treeOffset') {
          // ... and its half-size scaled by the node's (`modelScale`, 1 on a merge).
          dst[(vo + i) * 2] = a.getX(i) * _s.setFromMatrixColumn(m, 0).length();
          dst[(vo + i) * 2 + 1] = a.getY(i) * _s.setFromMatrixColumn(m, 1).length();
        } else {
          for (let c = 0; c < sz; c++) dst[(vo + i) * sz + c] = a.getComponent(i, c);
        }
      }
    }
    const start = io;
    if (g.index) for (let k = 0; k < g.index.count; k++) full[io++] = g.index.getX(k) + vo;
    else for (let k = 0; k < P.count; k++) full[io++] = vo + k;
    // A mirrored placement turns its triangles inside out; the members'
    // own draw flipped the face order for it, the merged one must too.
    if (m.determinant() < 0) {
      for (let k = start; k + 2 < io; k += 3) { const t = full[k + 1]; full[k + 1] = full[k + 2]; full[k + 2] = t; }
    }
    if (!g.boundingSphere) g.computeBoundingSphere();
    members.push({ mesh: o, mat: own(o.material), start, count: io - start, vis: true, ball: g.boundingSphere.clone().applyMatrix4(m) });
    vo += P.count;
  }
  const geometry = new THREE.BufferGeometry();
  for (const k of names) geometry.setAttribute(k, new THREE.BufferAttribute(out[k].data, out[k].size, out[k].normalized));
  const live = new Uint32Array(idx);
  live.set(full);
  const index = new THREE.BufferAttribute(live, 1);
  index.setUsage(THREE.DynamicDrawUsage);
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  if (depthOnly) {
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
    mat.shadowSide = THREE.DoubleSide;
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.name = name;
    mesh.layers.set(layer);
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = true;
    mesh.userData.shadowMerge = true;
    return { mesh, members, full, index, dirty: false, depthOnly: true };
  }
  const mesh = new THREE.Mesh(geometry, mergedMaterial(own(list[0].material)));
  mesh.name = name;
  mesh.renderOrder = list[0].renderOrder;
  mesh.layers.mask = list[0].layers.mask;
  mesh.matrixAutoUpdate = false;
  mesh.userData.staticMerge = true;
  // The trees' depth copies cast nothing (tree-foliage.js `addDepthChild`), merged or not: the sun's pass has no cut-out
  // for them, so each leaf's card fell on the ground as a solid black square.
  if (own(list[0].material)?.userData?.treeDepth) mesh.userData.noCast = true;
  for (const mem of members) { mem.mask = mem.mesh.layers.mask; mem.mesh.layers.set(layer); }
  // A merge reaches over the level (`cell`), so its own bounds are in nearly every view: drawn when one of its drawn
  // members is (three.webgpu.js patch #31). The one that answered last is asked first. Leaf sprites grow past their
  // points in the shader, so a merge of them keeps the plain test.
  if (!names.includes('treeOffset')) {
    let last = 0;
    mesh.bfAnyIn = frustum => {
      if (members[last].vis && frustum.intersectsSphere(members[last].ball)) return true;
      for (let i = 0; i < members.length; i++) if (members[i].vis && frustum.intersectsSphere(members[i].ball)) { last = i; return true; }
      return false;
    };
  }
  return { mesh, members, full, index, dirty: false };
}


export function createStaticBatch(page) {
  // page: scene(), camera(), renderer(), root() (the level's root, or null),
  // and for the shadow merge casts(mesh) (null: no sun shadow) and shadowLayer.
  const merges = [];             // { mesh, members: [{ mesh, mat, start, count, vis }], index, dirty, depthOnly? }
  let holder = null;
  let builtFor = null;
  let seenRoot = null, seenFrames = 0;
  let lods = [];                 // { lod, shows, members }
  let stamp = 0, turn = 0;
  let slices = [];               // the members, by the frame that asks them (`STATIC_BATCH.slices`)
  const memsOf = new Map();      // mesh -> its members (a colour merge's and a shadow merge's)
  const changed = new Set();     // merges to rebuild this frame
  const eye = new THREE.Vector3(Infinity, 0, 0);
  const stats = { merges: 0, meshes: 0, shadowMerges: 0, shadowMeshes: 0, skipped: 0, drawnMembers: 0, rebuilds: 0 };

  function dispose() {
    for (const g of merges) {
      for (const m of g.members) unhide(m);
      if (!g.depthOnly) g.mesh.castShadow = false;
      g.mesh.removeFromParent();
      g.mesh.geometry.dispose();
      g.mesh.material.dispose();
    }
    merges.length = 0;
    holder?.removeFromParent();
    holder = null;
    builtFor = null;
    lods = [];
    slices = [];
    memsOf.clear();
    stats.merges = stats.meshes = stats.shadowMerges = stats.shadowMeshes = stats.skipped = 0;
  }

  /** Split `list` into runs under `maxVertices` and merge each. */
  function mergeAll(list, layer, name, depthOnly) {
    const out = [];
    let run = [], verts = 0;
    const flush = () => {
      if (run.length >= STATIC_BATCH.min) {
        let merged = null;
        try { merged = mergeMeshes(run, layer, name, depthOnly); } catch (error) { console.warn(name, error); }
        if (merged) out.push(merged);
      }
      run = []; verts = 0;
    };
    for (const o of list) {
      const n = o.geometry.attributes.position.count;
      if (verts + n > STATIC_BATCH.maxVertices) flush();
      run.push(o); verts += n;
    }
    flush();
    return out;
  }

  function build(root) {
    dispose();
    builtFor = root;
    const scene = page.scene();
    const casts = STATIC_BATCH.shadow ? page.casts?.() : null;
    const groups = new Map();
    const shadowCells = new Map();
    root.updateMatrixWorld(true);
    root.traverse(o => {
      if (o.isLOD) lods.push({ lod: o, shows: -1, members: [] });
      if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.isBatchedMesh || o.isPoints || o.isLine) return;
      const m = own(o.material);
      const g = o.geometry;
      if (!m || (o.userData?.effect && !o.userData.treeDepth) || !g?.attributes?.position || g.morphAttributes?.position
          || !frozenEligible(o, root)) { stats.skipped++; return; }
      // Cells keep a merged mesh's bounds tight: one spread over the whole
      // level passes the frustum test whichever way the camera looks.
      const e = o.matrixWorld.elements;
      const cell = `${Math.floor(e[12] / STATIC_BATCH.cell)},${Math.floor(e[14] / STATIC_BATCH.cell)}`;
      // Depth alone: anything solid that casts, an alpha-cut card excepted
      // (its holes are in its picture).
      if (casts && [m].flat().every(x => x && x.visible && !(x.alphaTest > 0)) && casts(o)) {
        let list = shadowCells.get(cell);
        if (!list) shadowCells.set(cell, list = []);
        list.push(o);
      }
      // A tree's leaves and branch cards (tree-foliage.js) are see-through but
      // merge: their solid half writes depth in its own copy (TREE_DEPTH), so
      // only the soft fringe of two trees' leaves can blend out of order.
      const treeSoft = !!(m.userData?.treeSprite || m.userData?.treeCardSoft);
      const ok = !Array.isArray(m) && m.visible && (!m.transparent || treeSoft)
        && !m.userData?.textureFade && !m.userData?.additive
        && !/\|envmap/.test(m.customProgramCacheKey?.() ?? '');
      if (!ok) { stats.skipped++; return; }
      const key = `${materialKey(m)}#${attributeKey(g)}#${o.renderOrder}#${o.layers.mask}#${cell}`;
      let list = groups.get(key);
      if (!list) groups.set(key, list = []);
      list.push(o);
    });
    holder = new THREE.Group();
    holder.name = 'static-merges';
    holder.matrixAutoUpdate = false;
    scene.add(holder);
    for (const list of groups.values()) {
      if (list.length < STATIC_BATCH.min) continue;
      for (const merged of mergeAll(list, STATIC_BATCH.layer, 'static-merge', false)) {
        // Before every other see-through thing, as the far tree cards (tree-foliage.js `buildBatches`): smoke
        // in front then blends over the leaves, and smoke behind is cut by their depth copy.
        if (merged.mesh.material.transparent) merged.mesh.renderOrder = -0.5;
        holder.add(merged.mesh);
        merges.push(merged);
        stats.merges++;
        stats.meshes += merged.members.length;
      }
    }
    if (casts) {
      for (const list of shadowCells.values()) {
        for (const merged of mergeAll(list, page.shadowLayer ?? 27, 'shadow-merge', true)) {
          holder.add(merged.mesh);
          merges.push(merged);
          for (const mem of merged.members) {
            mem.mesh.userData.shadowMerged = true;
            mem.mesh.castShadow = false;
          }
          stats.shadowMerges++;
          stats.shadowMeshes += merged.members.length;
        }
      }
      // A colour merge whose members all cast through a shadow merge casts
      // nothing itself; one with a member left out keeps casting.
      for (const g of merges) {
        if (g.depthOnly) continue;
        const all = g.members.every(mem => mem.mesh.userData.shadowMerged);
        g.mesh.userData.shadowMerged = all;
        g.mesh.castShadow = !all && !!casts(g.mesh);
      }
    }
    follow(root);
    try { page.renderer().compileAsync(holder, page.camera(), scene).catch(() => {}); } catch (_) { /* best effort */ }
  }

  /** Who asks after which member: a rung's members by their LOD, all of them by turns. */
  function follow(root) {
    const lodOf = new Map();
    for (const l of lods) { lodOf.set(l.lod, l); if (l.lod.part) lodOf.set(l.lod.part, l); }
    let total = 0;
    for (const g of merges) total += g.members.length;
    const n = total > STATIC_BATCH.wholeUnder ? STATIC_BATCH.slices : 1;
    slices = Array.from({ length: n }, () => []);
    const turns = new Map();
    for (const g of merges) for (const mem of g.members) {
      mem.g = g;
      const mine = memsOf.get(mem.mesh);
      if (mine) mine.push(mem); else memsOf.set(mem.mesh, [mem]);
      // One thing's parts take one turn: what goes and what comes in its place change in the same frame.
      let unit = mem.mesh;
      for (let o = mem.mesh; o && o !== root; o = o.parent) {
        lodOf.get(o)?.members.push(mem);
        if (o.parent && o.parent.children.length > 16) unit = o;
      }
      if (!turns.has(unit)) turns.set(unit, turns.size % n);
      slices[turns.get(unit)].push(mem);
    }
    stats.drawnMembers = total;
    eye.set(Infinity, 0, 0); // all of them at the first sync
  }

  /** What an LOD shows now, as bits: its part (level-statics.js) and its rungs. */
  function rungs(lod) {
    let bits = lod.part?.visible ? 1 : 0;
    for (let i = 0; i < lod.levels.length; i++) if (lod.levels[i].object.visible) bits |= 2 << i;
    return bits;
  }

  /** A member's part of its merge, by whether it is drawn now. */
  function check(mem) {
    let v;
    if (mem.mesh.material !== mem.mat) {
      // Given another material (a damage state, a quality pass, a tree's
      // fade band): drawn by itself while it has it.
      if (!mem.out) { mem.out = true; unhide(mem); }
      v = false;
    } else {
      if (mem.out) {
        // Its own material back: in the merge again.
        mem.out = false;
        if (!mem.g.depthOnly) { mem.mask = mem.mesh.layers.mask; mem.mesh.layers.set(STATIC_BATCH.layer); }
        else { mem.mesh.userData.shadowMerged = true; mem.mesh.castShadow = false; }
      }
      v = drawn(mem.mesh);
    }
    if (v === mem.vis) return;
    mem.vis = v;
    stats.drawnMembers += v ? 1 : -1;
    changed.add(mem.g);
  }

  function unhide(mem) {
    if (mem.mask !== undefined) { mem.mesh.layers.mask = mem.mask; mem.mask = undefined; }
    // Casting by itself again; `gfx-lab.js` flags it on its next pass.
    if (mem.mesh.userData.shadowMerged) { mem.mesh.userData.shadowMerged = false; mem.mesh.castShadow = true; }
  }

  /** Drawn, as far as the mesh's own flags and its ancestors' go? */
  function drawn(o) {
    if (o.__sbStamp === stamp) return o.__sbVis;
    let v;
    if (!o.visible) v = false;
    else if (!o.parent) v = !!o.isScene;
    else v = drawn(o.parent);
    o.__sbStamp = stamp;
    o.__sbVis = v;
    return v;
  }

  function rebuild(g) {
    const arr = g.index.array;
    let n = 0;
    for (const mem of g.members) {
      if (!mem.vis) continue;
      arr.set(g.full.subarray(mem.start, mem.start + mem.count), n);
      n += mem.count;
    }
    g.mesh.geometry.setDrawRange(0, n);
    g.mesh.visible = n > 0;
    g.index.clearUpdateRanges?.();
    g.index.addUpdateRange?.(0, n);
    g.index.needsUpdate = true;
    stats.rebuilds++;
  }

  return {
    /** Before the frame's render: merge once the level has settled, then
     *  follow each member's visibility (after the LOD rungs' own pick). */
    sync(levelReady = false) {
      if (!STATIC_BATCH.on) return;
      const root = page.root();
      if (root !== seenRoot) { seenRoot = root; seenFrames = 0; if (builtFor && builtFor !== root) dispose(); }
      if (!root) return;
      if (builtFor !== root) {
        if (!levelReady && ++seenFrames < STATIC_BATCH.settle) return;
        build(root);
      }
      const cam = page.camera();
      stamp++;
      const p = _v.setFromMatrixPosition(cam.matrixWorld);
      const jumped = p.distanceToSquared(eye) > 25;
      eye.copy(p);
      for (const l of lods) {
        if (l.lod.autoUpdate !== false) l.lod.update(cam);
        // Local mod (features/drawing-thread): its rungs only where `lod.update` (level-statics.js) picked again.
        const pick = l.lod.__pick;
        if (pick && globalThis.__bfFlat.lods !== false) { if (pick.turn === l.turn) continue; l.turn = pick.turn; }
        const now = rungs(l.lod);
        if (now !== l.shows) { l.shows = now; for (const mem of l.members) check(mem); }
      }
      for (const mesh of touched) for (const mem of memsOf.get(mesh) ?? []) check(mem);
      touched.clear();
      if (levelReady || jumped) for (const slice of slices) for (const mem of slice) check(mem);
      else if (slices.length) for (const mem of slices[turn++ % slices.length]) check(mem);
      for (const g of changed) rebuild(g);
      changed.clear();
    },
    dispose,
    /** Members whose merge is behind what the scene says (the tests' and ?shots' check). */
    behind() { stamp++; const out = []; for (const g of merges) for (const mem of g.members) if ((mem.mesh.material === mem.mat && drawn(mem.mesh)) !== mem.vis) out.push(mem.mesh); return out; },
    stats: () => ({ ...stats }),
  };
}
