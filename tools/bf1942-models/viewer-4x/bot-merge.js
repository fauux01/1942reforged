// Local mod (viewer-4x, 60 fps): a far bot drawn in one call.
//
// A soldier is nine or so meshes: three for the face (skin, eyes, mouth), two
// for the body, two hands, and his helmet, packs and weapon. Each is a draw
// call, and on this page's WebGL a draw call is about 13 us of the frame
// (features/bot-fight-performance, "Toward 60 fps"): 17 bots in view were 149
// calls, a third of the frame's draw. Past `MERGE_RANGE` the man is drawn as
// one skinned mesh instead:
//
//   - its geometry is every visible part's, in bind space, on one skeleton
//     made of the man's own bones (the four skins' bones, by name), so the
//     animation, the aim bend, a flinch and a severed limb's shrunk bone all
//     move it as they move the parts; a rigid part (a helmet, the weapon) is
//     skinned whole to the bone it hangs from;
//   - its pictures are one small atlas of the parts' textures at the game's
//     own resolution (a quarter of the 4x art), which a man past 15 m is not
//     drawn large enough to tell from the full art. The parts' UVs repeat a
//     little past [0, 1], so the shader wraps them into their tile itself,
//     with the gradients of the unwrapped UV for the mip level.
//
// The parts stay in the rig: gore, corpses, hit capsules and the reload code
// read and change them, and the merged mesh never stands in for them there. A
// part that is hidden or swaps its material since the merge (a knocked-off
// helmet, a weapon swap, a fade) puts the man back on his parts until his
// merge is built again. `?botmerge=0` turns it off.

import * as THREE from './vendor/three.module.js';

export const BOT_MERGE = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('botmerge') !== '0',
  /** Past this many metres (horizontal, over the zoom) a man is drawn merged: where a texel of his quarter-size art is
   *  still a pixel or less (170 texels a metre; 1080 lines see 1,050 pixels a metre at one metre). It was 15 whatever
   *  the screen: at 1080p five men between 6 and 15 m were 200 draws of the fight's 900. */
  range: 15,
  /** The layer a part is put on while its man is drawn merged (off the camera's). */
  layer: 29,
  /** Atlas side, texels; a part's tile is its art at a quarter of its size. */
  atlas: 1024,
  shrink: 4,
  pad: 4,
  /** (mesh) => Promise: compile a new merged material and upload its atlas off the frame (map.html, level-warmup.js
   *  `warmSubtree`). Until it resolves the man keeps his own parts: drawn first, a new kit's merge cost 35-80 ms in one
   *  frame (WebGPU's node material and pipeline, WebGL's atlas and its mipmaps). */
  prepare: null,
};

if (typeof window !== 'undefined') {
  const bySize = () => { BOT_MERGE.range = Math.min(15, Math.max(7, 6.5 * innerHeight * (devicePixelRatio || 1) / 1080)); };
  bySize();
  addEventListener('resize', bySize);
}

const _m = new THREE.Matrix4();
const _identity = new THREE.Matrix4();

/** The merged man's skeleton, its bones padded to a multiple of 32 with spares no vertex reads. WebGPU sizes a skinned
 *  shader's bone array by the count and keys its build by it (three r169 `RenderObject.getCacheKey`): each kit's own
 *  count built a new shader in the frame it first drew, 25-30 ms; padded, every merged man shares a few. */
function paddedSkeleton(bones, inverses) {
  const b = bones.slice(), inv = inverses.slice();
  while (b.length % 32) { b.push(bones[0]); inv.push(_identity); }
  return new THREE.Skeleton(b, inv);
}
const _n = new THREE.Matrix3();
const _v = new THREE.Vector3();

/** Is `obj` drawn, as far as its own flags and its ancestors' go, under `top`? */
function shown(obj, top) {
  for (let a = obj; a; a = a.parent) {
    if (!a.visible) return false;
    if (a === top) return true;
  }
  return true;
}

/** Whether `m` has the scale of `ref` (within 10 % on each axis): a bone at
 *  the man's own size, not one a wound has shrunk. */
const _sa = new THREE.Vector3(), _sb = new THREE.Vector3();
function wholeScale(m, ref) {
  _sa.setFromMatrixScale(m);
  _sb.setFromMatrixScale(ref);
  for (const k of ['x', 'y', 'z']) {
    const r = _sa[k] / (_sb[k] || 1);
    if (!(r > 0.9 && r < 1.1)) return false;
  }
  return true;
}

/** The nearest bone above `obj` (the bone a rigid part hangs from). */
function boneAbove(obj, top) {
  for (let a = obj.parent; a && a !== top.parent; a = a.parent) if (a.isBone) return a;
  return null;
}

function near(a, b) {
  for (let i = 0; i < 16; i++) if (Math.abs(a.elements[i] - b.elements[i]) > 1e-4) return false;
  return true;
}

function texOf(mat) {
  const t = mat?.map;
  return t?.isTexture && t.image ? t : null;
}

/** Has the picture arrived? An image still loading draws nothing into the
 *  atlas, and the man then wore a blank, shiny-grey coat at range for good
 *  (the Marines on Iwo Jima, right again within the merge range). */
function pictureReady(t) {
  const img = t.image;
  return (img.width ?? img.videoWidth ?? 0) > 0 && img.complete !== false;
}

export function createBotMerge() {
  const atlases = new Map();     // texture-set key -> { texture, rects: Map(texture -> [u, v, su, sv]) }
  const materials = new Map();   // atlas + program key -> material
  const merges = new Map();      // vis -> merge record
  const shapes = new Map();      // parts key -> { geometry, material, inverses, recipe }
  let lastWhy = '';
  let stats = { built: 0, failed: 0, drawn: 0, calls: 0, far: 0, why: '' };

  function atlasFor(textures) {
    const key = textures.map(t => t.uuid).sort().join('|');
    let a = atlases.get(key);
    if (a) return a;
    // A dropped item or a holstered weapon changes the shape but often
    // needs no new pixels. Keep the UV rectangles of the dressed kit.
    for (const atlas of atlases.values()) {
      if (textures.every(t => atlas.rects.has(t))) {
        stats.subsets = (stats.subsets ?? 0) + 1;
        return atlas;
      }
    }
    const S = BOT_MERGE.atlas, P = BOT_MERGE.pad;
    // Shelf packing, largest first, each tile its art over `shrink`.
    const tiles = textures.map(t => {
      const w = Math.max(16, Math.round((t.image.width || 64) / BOT_MERGE.shrink));
      const h = Math.max(16, Math.round((t.image.height || 64) / BOT_MERGE.shrink));
      return { t, w, h };
    }).sort((p, q) => q.h - p.h || q.w - p.w);
    let scale = 1;
    for (let tries = 0; tries < 6; tries++) {
      let x = 0, y = 0, row = 0, ok = true;
      for (const tile of tiles) {
        const w = Math.max(8, Math.round(tile.w * scale)) + 2 * P, h = Math.max(8, Math.round(tile.h * scale)) + 2 * P;
        if (x + w > S) { x = 0; y += row; row = 0; }
        if (y + h > S || w > S) { ok = false; break; }
        tile.x = x + P; tile.y = y + P; tile.dw = w - 2 * P; tile.dh = h - 2 * P;
        x += w; row = Math.max(row, h);
      }
      if (ok) break;
      scale *= 0.75;
    }
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(S, S) : Object.assign(document.createElement('canvas'), { width: S, height: S });
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    const rects = new Map();
    for (const tile of tiles) {
      // A tile that did not fit, or whose picture will not paint (an image
      // reset or closed since `pictureReady`), would be cached as a blank,
      // shiny-grey coat for the rest of the match: no atlas, retried later.
      if (tile.dw === undefined) { lastWhy = 'atlas full'; return null; }
      const img = tile.t.image;
      try {
        // The tile, and its edges smeared into the padding so a filtered
        // lookup at the border reads the tile's own colour.
        g.drawImage(img, tile.x - BOT_MERGE.pad, tile.y - BOT_MERGE.pad, tile.dw + 2 * BOT_MERGE.pad, tile.dh + 2 * BOT_MERGE.pad);
        g.drawImage(img, tile.x, tile.y, tile.dw, tile.dh);
        // No read-back to check the paint: `build` checked `pictureReady` in this same call, and a closed or broken
        // picture throws here. A 1x1 `getImageData` made the canvas finish its paint and copy it back, 40-55 ms in
        // one frame for every new kit's atlas: most of the 63-bot fight's lag spikes (features/webgpu-renderer).
      } catch (error) { lastWhy = 'atlas paint failed'; return null; }
      rects.set(tile.t, [(tile.x + 0.5) / S, (tile.y + 0.5) / S, (tile.dw - 1) / S, (tile.dh - 1) / S]);
    }
    // transferToImageBitmap hands off the backing store. createImageBitmap
    // with alpha conversion forced a synchronous 10–40 ms canvas readback
    // in Brave. These tiles are opaque (transparent/cut parts stay separate).
    const image = canvas.transferToImageBitmap?.() ?? canvas;
    const texture = new THREE.CanvasTexture(image);
    texture.flipY = false;                      // the glTF convention the parts' UVs are in
    texture.colorSpace = textures[0].colorSpace;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = textures[0].anisotropy || 1;
    texture.needsUpdate = true;
    a = { texture, rects };
    atlases.set(key, a);
    return a;
  }

  function materialFor(atlas, source) {
    const key = `${atlas.texture.uuid}|${source.customProgramCacheKey?.() ?? source.type}`;
    let m = materials.get(key);
    if (m) return m;
    // WebGPU (level-shading-tsl.js `createDynamicLitNode`): the part's own light, rebuilt to read the atlas.
    if (source.bfAtlasCopy) {
      m = source.bfAtlasCopy(atlas.texture);
      m.side = source.side;
      if (source.bfShade) m.bfShade = source.bfShade;
      materials.set(key, m);
      return m;
    }
    m = new THREE.MeshBasicMaterial({ map: atlas.texture, color: 0xffffff, side: source.side });
    m.name = 'bot-merged';
    // The parts' own lighting (level-shading.js `bindDynamicShading`), then
    // the atlas lookup in place of the plain one.
    const theirs = source.onBeforeCompile;
    const theirKey = source.customProgramCacheKey?.() ?? '';
    if (source.bfShade) m.bfShade = source.bfShade;
    m.customProgramCacheKey = () => `${theirKey}|bot-merged-atlas`;
    m.onBeforeCompile = (shader, renderer) => {
      if (typeof theirs === 'function') theirs.call(source, shader, renderer);
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'attribute vec4 bfAtlas;\nvarying vec4 vBfAtlas;\nvoid main() {\n  vBfAtlas = bfAtlas;');
      // The varying is declared first: level-shading.js's `bfEnvMask()` sits
      // above `main` and reads the map's alpha at the plain UV, which on an
      // atlas is another man's tile, usually opaque. The reflection then ran
      // at full strength: the white, shiny far Marines that ADS (near parts)
      // turned back to normal.
      shader.fragmentShader = ('varying vec4 vBfAtlas;\n' + shader.fragmentShader)
        .replace('texture2D( map, vMapUv ).a', 'texture2D( map, vBfAtlas.xy + fract( vMapUv ) * vBfAtlas.zw ).a')
        .replace('#include <map_fragment>', `#ifdef USE_MAP
          vec2 bfAuv = vBfAtlas.xy + fract( vMapUv ) * vBfAtlas.zw;
          vec4 sampledDiffuseColor = textureGrad( map, bfAuv, dFdx( vMapUv ) * vBfAtlas.zw, dFdy( vMapUv ) * vBfAtlas.zw );
          diffuseColor *= sampledDiffuseColor;
        #endif`);
    };
    materials.set(key, m);
    return m;
  }

  /** The man's merged mesh, built from his rig as it stands, or null when
   *  his parts cannot be merged (mixed blending, a part with no picture). */
  function build(vis, warmOnly = false) {
    const scene = vis.rig.scene;
    const parts = [];
    let loading = false;
    scene.traverse(o => {
      if (!o.isMesh || o.userData?.botMerged) return;
      if (!shown(o, scene)) return;
      const mat = Array.isArray(o.material) ? null : o.material;
      // A part the merge cannot draw (see-through, cut out, no picture) keeps
      // its own draw call; the rest of him is merged.
      if (!mat || mat.transparent || mat.alphaTest > 0 || !texOf(mat) || !o.geometry?.attributes?.position || !o.geometry.attributes.uv) {
        lastWhy = `left out ${o.name}`;
        return;
      }
      if (!pictureReady(texOf(mat))) { lastWhy = `picture loading ${o.name}`; loading = true; return; }
      parts.push({ mesh: o, material: mat, map: mat.map });
    });
    if (loading) return null;
    if (parts.length < 2) { lastWhy = 'parts ' + parts.length; return null; }
    // Local mod (60 fps): a man the same parts make (a respawn, the next
    // man in the same kit) takes the geometry built for the first, and only
    // his own bones are bound to it. Each build copied every vertex and could
    // paint an atlas: 9.5 % of a fight's frame time went here, about 30 ms a
    // build, a hitch at every respawn (features/bot-fight-performance).
    const key = parts.map(p => `${p.mesh.geometry.uuid}:${texOf(p.material).uuid}:${p.mesh.isSkinnedMesh ? 's' : 'r'}`).join('|');
    const cached = shapes.get(key);
    if (cached && warmOnly) return null;
    if (cached) {
      const bones = [];
      for (const [k, j] of cached.recipe) {
        const p = parts[k];
        const bone = j >= 0 ? p.mesh.skeleton?.bones?.[j] : boneAbove(p.mesh, scene);
        if (!bone) { shapes.delete(key); return build(vis); }
        bones.push(bone);
      }
      const mesh = new THREE.SkinnedMesh(cached.geometry, cached.material);
      mesh.name = 'bot-merged';
      mesh.userData.botMerged = true;
      mesh.userData.sharedGeometry = true;
      mesh.frustumCulled = false;
      mesh.bind(paddedSkeleton(bones, cached.inverses), new THREE.Matrix4());
      stats.reused = (stats.reused ?? 0) + 1;
      return { mesh, parts, scene, rig: vis.rig };
    }
    // The full walk, not bot-visuals.js's `lodMatrices` override: for a man already drawn merged that updates his bones
    // alone (and a hidden rig nothing), so a rebuild while merged (a swimmer's weapon put away) baked his packs and
    // pouches where they last were, and the shape, cached for his kit, hung every such man's gear in the air.
    (scene.__baseUpdateMatrixWorld ?? scene.updateMatrixWorld).call(scene, true);
    scene.__staleMatrices = false;

    // The skeleton: every bone of every skin, by name, the man's own objects.
    const bones = [];
    const index = new Map();
    const inverses = [];
    // A bone is shared only where the inverse agrees: two skins bound in the
    // same pose share it, a rigid part (bound in the pose of the moment) gets
    // an entry of its own on the same bone object.
    // How each bone was found (part index, its skeleton's bone index or -1
    // for a rigid part's bone above it), for the next man of the same parts.
    const recipe = [];
    let partAt = 0;
    const addBone = (bone, inverse, boneIndex = -1) => {
      const list = index.get(bone) ?? [];
      for (const i of list) if (inverses[i].equals(inverse) || near(inverses[i], inverse)) return i;
      const i = bones.length;
      bones.push(bone);
      inverses.push(inverse.clone());
      recipe.push([partAt, boneIndex]);
      list.push(i);
      index.set(bone, list);
      return i;
    };
    const textures = [...new Set(parts.map(p => texOf(p.material)))];
    const atlas = atlasFor(textures);
    if (!atlas) return null;

    let vertices = 0, indices = 0;
    for (const p of parts) {
      vertices += p.mesh.geometry.attributes.position.count;
      indices += p.mesh.geometry.index ? p.mesh.geometry.index.count : p.mesh.geometry.attributes.position.count;
    }
    const pos = new Float32Array(vertices * 3), nor = new Float32Array(vertices * 3), uv = new Float32Array(vertices * 2);
    const si = new Uint16Array(vertices * 4), sw = new Float32Array(vertices * 4), at = new Float32Array(vertices * 4);
    const idx = new Uint32Array(indices);
    let vo = 0, io = 0;
    for (const [pk, p] of parts.entries()) {
      partAt = pk;
      const g = p.mesh.geometry;
      const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
      const rect = atlas.rects.get(texOf(p.material));
      if (!rect) return null;
      let toBind, map4;
      if (p.mesh.isSkinnedMesh) {
        const sk = p.mesh.skeleton;
        map4 = sk.bones.map((b, k) => addBone(b, sk.boneInverses[k], k));
        toBind = p.mesh.bindMatrix;
      } else {
        // A rigid part, skinned whole to its bone: its vertices in the pose
        // the bone's inverse undoes.
        const bone = boneAbove(p.mesh, scene);
        if (!bone) return null;
        // Not off a bone a wound has shrunk or squashed (gore.js, ragdoll.js:
        // a severed head's bone is at a thousandth): its inverse would be a
        // thousand times the man, and the shape is shared with every man in
        // the same kit, whose helmet then filled the sky (the owner,
        // 2026-11-20). Such a man stays on his parts.
        if (!wholeScale(bone.matrixWorld, scene.matrixWorld)) { lastWhy = `cut bone ${bone.name}`; return null; }
        const inv = new THREE.Matrix4().copy(bone.matrixWorld).invert();
        const b = addBone(bone, inv);
        map4 = [b];
        toBind = p.mesh.matrixWorld;
      }
      _n.getNormalMatrix(toBind);
      const SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
      for (let i = 0; i < P.count; i++) {
        _v.fromBufferAttribute(P, i).applyMatrix4(toBind);
        pos[(vo + i) * 3] = _v.x; pos[(vo + i) * 3 + 1] = _v.y; pos[(vo + i) * 3 + 2] = _v.z;
        if (N) { _v.fromBufferAttribute(N, i).applyMatrix3(_n).normalize(); nor[(vo + i) * 3] = _v.x; nor[(vo + i) * 3 + 1] = _v.y; nor[(vo + i) * 3 + 2] = _v.z; }
        uv[(vo + i) * 2] = U.getX(i); uv[(vo + i) * 2 + 1] = U.getY(i);
        for (let c = 0; c < 4; c++) {
          if (SI) { si[(vo + i) * 4 + c] = map4[SI.getComponent(i, c)] ?? 0; sw[(vo + i) * 4 + c] = SW.getComponent(i, c); }
          else { si[(vo + i) * 4 + c] = map4[0]; sw[(vo + i) * 4 + c] = c === 0 ? 1 : 0; }
          at[(vo + i) * 4 + c] = rect[c];
        }
      }
      if (g.index) for (let k = 0; k < g.index.count; k++) idx[io + k] = g.index.getX(k) + vo;
      else for (let k = 0; k < P.count; k++) idx[io + k] = k + vo;
      io += g.index ? g.index.count : P.count;
      vo += P.count;
    }
    if (bones.length > 1024) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    geometry.setAttribute('bfAtlas', new THREE.BufferAttribute(at, 4));
    geometry.setIndex(new THREE.BufferAttribute(idx, 1));
    const material = materialFor(atlas, parts[0].material);
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.name = 'bot-merged';
    mesh.userData.botMerged = true;
    mesh.userData.sharedGeometry = true;
    mesh.frustumCulled = false;
    mesh.bind(paddedSkeleton(bones, inverses), new THREE.Matrix4());
    shapes.set(key, { geometry, material, inverses: inverses.map(m => m.clone()), recipe });
    return { mesh, parts, scene, rig: vis.rig };
  }

  function dropMerge(vis, rec) {
    showParts(rec, true);
    rec.mesh.removeFromParent();
    // The geometry is the shape cache's (`shapes`), shared by every man of
    // the same parts: only his skeleton is his own.
    if (!rec.mesh.userData.sharedGeometry) rec.mesh.geometry.dispose();
    rec.mesh.skeleton.dispose();
    merges.delete(vis);
  }

  function showParts(rec, on) {
    if (rec.partsShown === on) return;
    rec.partsShown = on;
    for (const p of rec.parts) {
      const o = p.mesh;
      if (on) { if (o.__mergeMask !== undefined) { o.layers.mask = o.__mergeMask; o.__mergeMask = undefined; } }
      else if (o.__mergeMask === undefined) { o.__mergeMask = o.userData.__shadowMask ?? o.layers.mask; o.layers.set(BOT_MERGE.layer); }
    }
  }

  /** Is the merge still the man as he stands: every part shown, on its material? */
  function intact(rec) {
    if (rec.rig !== rec.vis.rig) return false;
    for (const p of rec.parts) {
      // A level skin hands his material another picture after the merge.
      if (p.mesh.material !== p.material || p.material.map !== p.map || !shown(p.mesh, rec.scene)) return false;
    }
    return true;
  }

  function prepare(mesh) {
    const mat = mesh.material;
    if (mat.__bfPrep === undefined) {
      mat.__bfPrep = BOT_MERGE.prepare
        ? Promise.resolve().then(() => BOT_MERGE.prepare(mesh)).catch(() => {})
            .finally(() => { mat.__bfPrep = 'ready'; })
        : 'ready';
    }
    return mat.__bfPrep;
  }

  return {
    // Only populate shared caches. Live meshes, layers and visibility
    // remain owned by sync(), even if loading finishes mid-frame.
    async warm(visuals) {
      if (!BOT_MERGE.on) return;
      for (const [id, vis] of [...visuals]) {
        if (visuals.get(id) !== vis || !vis.rig?.scene || merges.has(vis)) continue;
        let mesh;
        try {
          mesh = build(vis, true)?.mesh;
          if (!mesh) continue;
          await prepare(mesh);
          stats.warmed = (stats.warmed ?? 0) + 1;
        } catch (error) { console.warn('bot merge warmup', error); }
        finally { mesh?.skeleton.dispose(); }
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    },
    /** Per bot, after his visibility is decided: merged past the range,
     *  his parts within it. `holder` is the group the merged mesh hangs in. */
    sync(vis, holder, heavy = false) {
      let rec = merges.get(vis);
      const scene = vis.rig?.scene;
      const far = BOT_MERGE.on && !!holder && scene?.visible && (vis._camD2 ?? 0) > BOT_MERGE.range * BOT_MERGE.range;
      if (rec) rec.seen = true;
      stats.calls++;
      if (far) stats.far++;
      if (!far) {
        if (rec) { showParts(rec, true); rec.mesh.visible = false; }
        return false;
      }
      if (rec && !intact(rec)) { dropMerge(vis, rec); rec = null; }
      if (!rec) {
        if (vis._mergeRetryAt && performance.now() < vis._mergeRetryAt) return false;
        // A new kit can take most of a frame to assemble. Leave the
        // original parts on screen for one busy frame at most.
        if (heavy && !vis._mergeDeferred) {
          vis._mergeDeferred = true;
          return false;
        }
        vis._mergeDeferred = false;
        let built = null;
        const t0 = performance.now();
        try { built = build(vis); } catch (error) { console.warn('bot merge', error); }
        const took = performance.now() - t0;
        stats.buildMs = (stats.buildMs ?? 0) + took;
        stats.buildMax = Math.max(stats.buildMax ?? 0, took);
        if (!built) { stats.failed++; stats.why = lastWhy; vis._mergeRetryAt = performance.now() + 3000; return false; }
        stats.built++;
        rec = { ...built, vis, partsShown: true, seen: true };
        holder.add(rec.mesh);
        merges.set(vis, rec);
      }
      if (prepare(rec.mesh) !== 'ready') { showParts(rec, true); rec.mesh.visible = false; return false; }
      rec.mesh.visible = true;
      showParts(rec, false);
      stats.drawn++;
      return true;
    },
    /** Local mod (bot-crowd.js): his merge as `sync` left it, and a man held between two poses kept as he is. */
    recOf: vis => merges.get(vis) ?? null,
    keep(vis) { const rec = merges.get(vis); if (rec) rec.seen = true; },
    /** Local mod (features/bot-performance-plan): whether his merged mesh
     *  casts a sun shadow (`bot-visuals.js` `BOT_SHADOW_RANGE`). Set every
     *  frame: the lighting pass flags a new mesh to cast a second after it
     *  appears. */
    setCasts(vis, on) {
      const rec = merges.get(vis);
      if (rec) rec.mesh.castShadow = !!on;
    },
    /** Before a frame's bots: clear the marks; after: drop the merges of men
     *  no longer drawn by this module (gone, dead, seated). */
    begin() { stats.drawn = 0; for (const rec of merges.values()) rec.seen = false; },
    end() {
      for (const [vis, rec] of merges) {
        if (rec.seen) continue;
        showParts(rec, true);
        rec.mesh.visible = false;
        if (rec.rig !== vis.rig || !vis.group?.parent) dropMerge(vis, rec);
      }
    },
    /** Local mod (features/bot-performance-plan, round 10): the man's one-call
     *  mesh as it stands, built (or taken from the shape cache) and hung
     *  nowhere, for rest-batch.js to bake a body at rest from; null if he
     *  cannot be merged (a wound's shrunk bone). Its skeleton is the caller's
     *  to dispose; its geometry and material are the cache's. */
    meshFor(vis) {
      if (!vis?.rig?.scene) return null;
      try { return build(vis)?.mesh ?? null; } catch (error) { console.warn('bot merge (rest)', error); return null; }
    },
    stats: () => ({ ...stats, live: merges.size, atlases: atlases.size }),
  };
}
