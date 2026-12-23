// Local mod (viewer-4x, 60 fps): fewer draw calls for the level's vehicles
// (features/bot-fight-performance, "Draw calls on the owner's screen" and
// "Parked hulls merged").
//
// A placed hull is dozens of meshes, each a draw call: a Sherman 75, the
// Shokaku 111. On Wake, looking across the island, 637 of a frame's 1,611
// calls were vehicles. Two passes, before each render:
//
// - **Parked hulls merged.** A hull whose root and every part have not moved
//   for `stillFrames` frames is drawn as one mesh per material
//   (static-batch.js `mergeMeshes`, world space), its parts moved to
//   `mergeLayer`. The first frame anything about it changes -- the root moves,
//   a part turns (a turret, a wheel, a propeller), a part is shown or hidden
//   (the damage states, the wreck) or given another material -- the merge is
//   dropped and the parts draw themselves again. Skinned, see-through and
//   effect meshes are never merged. An environment-mapped part is: its
//   reflection is taken through `normalMatrix` and `modelViewMatrix`
//   (envmap.js), which hold for world-space vertices under an identity model.
// - **Parts too small to see.** A part of a hull that is not merged, whose
//   bounding sphere spans fewer than `px` CSS pixels on screen, is moved to
//   `layer`, and back once it spans `px * back`. Checked in slices, one
//   `every`-th of the parts a frame.
//
// Neither touches `visible`, which the damage states, the wreck swap and the
// seats own; the collider never read these meshes, and the replay's
// raycaster takes every layer. `?vehicledetail=0` turns both off.
//
// (Round 9 of features/bot-performance-plan merged driven hulls too, their
// vertices rewritten each frame for their turning parts; the owner's A/B runs
// measured no saving in three runs, and it was taken out in round 15.)

import * as THREE from './vendor/three.module.js';
import { attributeKey, materialKey, mergeMeshes } from './static-batch.js';
import { wearPagePaint } from './level-skin.js';
import { loadFirst, poseBases } from './pose-bases.js';

export const VEHICLE_DETAIL = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('vehicledetail') !== '0',
  /** The layer a culled part is put on (off the camera's). It was 27, which
   *  is also gfx-lab.js `SHADOW_ONLY_LAYER`, the one the sun's shadow pass
   *  turns on: every part culled as too small to see was drawn into the
   *  shadow map each time (206 of a 568-draw shadow pass on Anzio, round 7
   *  of features/bot-performance-plan). Its shadow is as small as it is. */
  layer: 23,
  /** The layer a merged hull's parts are put on (off the camera's). */
  mergeLayer: 26,
  /** A part narrower than this on screen (CSS pixels, its bounding sphere's
   *  diameter) is not drawn. 3 against 1.5 took another 40-100 calls off a
   *  view across Wake and changed at most 4 pixels of 3.7 million. */
  px: 3,
  /** And is drawn again once it is this many times that. */
  back: 1.3,
  /** Frames to check every part once. */
  every: 4,
  /** Frames between rescans for hulls spawned since. */
  rescan: 120,
  /** Frames a hull must stand still, every part of it, before it is merged. */
  stillFrames: 60,
  /** The most hulls merged in one frame. */
  mergesPerFrame: 2,
  /** Draw a hull's far rung past its LodObject's distance (`?farlod=0` off). */
  far: typeof location === 'undefined' || new URLSearchParams(location.search).get('farlod') !== '0',
  /** The layer a hull's near parts go on while its far rung stands in. */
  farLayer: 25,
  /** Back to the near rung inside this share of the distance (no flicker). */
  farBack: 0.92,
  /** The template's distance times this: the page sees 4x retail's view
   *  distance, and at the engine's own 135 m the swap showed (the owner:
   *  "you can see it too obviously"). The trees' far cards use the same 2.5. */
  farScale: 2.5,
  /** A hull longer than this (m, its far rung's bounding radius x 2) keeps
   *  its near rung: a carrier or a destroyer is big enough to read in detail
   *  at any range the page draws, and its far rung read as a toy. */
  farMaxSize: 40,
  /** Merge parked hulls at all (`?hullmerge=0` keeps only the small-part cull). */
  merge: typeof location === 'undefined' || new URLSearchParams(location.search).get('hullmerge') !== '0',
  /** Merge what is rigid of a hull that moves (`?hullrigid=0` off): see `rigid`. */
  rigid: typeof location === 'undefined' || new URLSearchParams(location.search).get('hullrigid') !== '0',
  /** Within this many metres, and the fewest parts it is worth it for. */
  rigidRange: 500,
  rigidParts: 12,
  /** One shadow for all of a moving hull's wheels (`?wheelshadow=0` off): see `rigid`. */
  wheelShadow: typeof location === 'undefined' || new URLSearchParams(location.search).get('wheelshadow') !== '0',
};

const _c = new THREE.Vector3();

/** A cheap fingerprint of a world matrix: changes whenever it moves or turns. */
const _size = new THREE.Vector2();
function matrixSum(m) {
  const e = m.elements;
  return e[0] + 3 * e[1] + 5 * e[2] + 7 * e[4] + 11 * e[5] + 13 * e[6]
    + 17 * e[8] + 19 * e[9] + 23 * e[10] + e[12] + 2 * e[13] + 4 * e[14];
}

/** A fingerprint of a node's own position, turn and scale: what the
 *  physics, a turret or a propeller writes when it moves a part. */
function trsSum(o) {
  const p = o.position, q = o.quaternion, k = o.scale;
  return p.x + 2 * p.y + 3 * p.z + 5 * q.x + 7 * q.y + 11 * q.z + 13 * q.w + 17 * k.x + 19 * k.y + 23 * k.z;
}
const FROZEN = function frozenHull() {};

/** Drawn as far as its own and its ancestors' flags go. */
function shown(o) {
  for (let n = o; n; n = n.parent) {
    if (!n.visible) return false;
    if (n.isScene) return true;
  }
  return false;
}

function mergeable(o) {
  if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.isBatchedMesh) return false;
  const m = o.material, g = o.geometry;
  return !!m && !Array.isArray(m) && m.visible && !m.transparent
    && !m.userData?.textureFade && !m.userData?.additive && !o.userData?.effect
    && !!g?.attributes?.position && !g.morphAttributes?.position;
}

export function createVehicleDetail(page) {
  // page: camera(), renderer(), root() (the level's root, or null), shadowLayer (what only the sun's pass draws)
  let parts = [];
  let hulls = [];
  let holder = null;
  let builtFor = null;
  let frame = 0;
  let cursor = 0;
  const stats = { parts: 0, culled: 0, hulls: 0, merged: 0, mergedMeshes: 0, merges: 0, unmerges: 0, rigid: 0, rigids: 0, far: 0, why: {} };
  const hiddenBit = 1 << VEHICLE_DETAIL.layer;
  const mergeBit = 1 << VEHICLE_DETAIL.mergeLayer;
  const farBit = 1 << VEHICLE_DETAIL.farLayer;

  // ---- The far rung (`<Name>.simple.glb`, `extract_models.py --configuration
  // simple`): the alternative a vehicle's `DistCompareSelector2` LodObject
  // draws past its `addLodDistance`, one mesh where the near rung is dozens
  // (the Sherman's 75 draws become 1 past 135 m). The distance is the
  // template's own, from the far glb's LodObject node (`lodDistances`).
  const farModels = new Map();   // template -> Promise<{ scene, distance } | null>
  let catalogue = null;
  function templateOf(node) {
    return String(node?.userData?.control ?? node?.name ?? '').replace(/_\d+$/, '');
  }
  function farModel(template) {
    const key = template.toLowerCase();
    if (farModels.has(key)) return farModels.get(key);
    const job = (async () => {
      const bases = poseBases(page.modelsBase?.() ?? 'models');
      const level = String(page.levelName?.() ?? '').toLowerCase();
      for (const base of bases) {
        catalogue ??= new Map();
        if (!catalogue.has(base)) {
          catalogue.set(base, fetch(`${base}/models.json`).then(r => (r.ok ? r.json() : []))
            .then(list => new Map((Array.isArray(list) ? list : []).map(e => [String(e?.name ?? '').toLowerCase(), e])))
            .catch(() => new Map()));
        }
        const entry = (await catalogue.get(base)).get(key);
        if (!entry) continue;
        const found = (entry.variants || []).filter(v => v?.glb && v.configuration === 'simple');
        const pick = found.find(v => String(v.level ?? '').toLowerCase() === level) ?? found.find(v => !v.level) ?? found[0];
        if (!pick) return null;
        const gltf = await loadFirst(page.loader(), [`${base}/${pick.glb}`]);
        if (!gltf?.scene) return null;
        await wearPagePaint(gltf.scene);
        let distance = 0;
        gltf.scene.traverse(o => {
          const d = o.userData?.lodDistances?.[0];
          if (!distance && o.userData?.templateKind === 'LodObject' && d > 0) distance = d;
        });
        // The rung's size: drawn meshes only (collision hulls are dropped).
        const box = new THREE.Box3();
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse(o => {
          if (o.isMesh && !o.userData?.collision && !/_collision/i.test(o.name) && !o.userData?.effect) box.expandByObject(o);
        });
        const size = box.isEmpty() ? 0 : Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
        if (size > VEHICLE_DETAIL.farMaxSize) return null;
        return distance > 0 ? { scene: gltf.scene, distance: distance * VEHICLE_DETAIL.farScale } : null;
      }
      return null;
    })().catch(() => null);
    farModels.set(key, job);
    return job;
  }

  /** Whether the far rung is only one of the hull's own near parts. Retail's `LcvpSimple` is `Lcvp_Hull_m1` and
   *  `DaihatsuSimple` `Daihatsu_m1`, the bare hull: past the swap the ramp was gone and the bow stood open, the floor
   *  and the far wall seen through it (Midway, 2026-12-18). Such a hull keeps its near parts at every distance. */
  function farIsOwnPart(farScene, root) {
    // A multi-material geometry is split into meshes under the node that names it (`Dai-hatsu_m1` and its `_1`..`_6`).
    const geometryOf = o => (!o.isMesh || o.userData?.collision || /_collision/i.test(o.name) || o.userData?.effect) ? null
      : String(o.userData?.geometry ?? o.parent?.userData?.geometry ?? '').toLowerCase() || null;
    const near = new Set();
    root.traverse(o => { const g = geometryOf(o); if (g) near.add(g); });
    let own = false;
    farScene.traverse(o => { const g = geometryOf(o); if (g && near.has(g)) own = true; });
    return own;
  }

  /** The far rung in, the near parts out (on `farLayer`): or back. */
  function setFar(h, on) {
    if (on === !!h.far) return;
    if (on) {
      if (h.merges) unmerge(h);
      unrigid(h);
      for (const p of h.parts) restore(p);
      h.farHidden = [];
      h.root.traverse(o => {
        if (!o.isMesh || o.layers.mask !== 1 || o.userData?.effect) return;
        for (let n = o; n && n !== h.root; n = n.parent) {
          if (n === h.farGroup || n.name?.startsWith('damage:') || n.name?.startsWith('wreck:')) return;
        }
        o.layers.mask = farBit;
        h.farHidden.push(o);
      });
      h.farGroup.visible = true;
      h.far = true;
      stats.far++;
    } else {
      for (const o of h.farHidden ?? []) if (o.layers.mask === farBit) o.layers.mask = 1;
      h.farHidden = null;
      if (h.farGroup) h.farGroup.visible = false;
      h.far = false;
      stats.far--;
    }
  }

  /** Is the hull a candidate for its far rung at all: whole, not a wreck,
   *  not falling, not the local player's. */
  function farEligible(h) {
    const root = h.root;
    if (root.userData?.fallingWreck || page.isLocalHull?.(root)) return false;
    for (const c of root.children) if (c.name?.startsWith('wreck:')) return false;
    return true;
  }

  let baseFov = 0;
  function farPass() {
    const cam = page.camera();
    baseFov = Math.max(baseFov, cam.fov || 0);
    // A zoomed view (a scope, binoculars) sees farther before it swaps.
    const zoom = baseFov > 0 ? Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) / Math.tan(THREE.MathUtils.degToRad(baseFov) / 2) / (cam.zoom || 1) : 1;
    const cx = cam.matrixWorld.elements[12], cy = cam.matrixWorld.elements[13], cz = cam.matrixWorld.elements[14];
    for (const h of hulls) {
      if (h.farModel === undefined) {
        h.farModel = null;
        farModel(templateOf(h.root)).then(m => {
          if (!m || !h.root.parent || farIsOwnPart(m.scene, h.root)) return;
          const group = m.scene.clone(true);
          group.name = 'far-rung';
          // The far glb carries the hull's collision hulls (both rungs', every
          // wheel's) and its effect bodies like any export: drawn, they were
          // 26 draws where the far rung is one. Only what the rung draws stays.
          const drop = [];
          group.traverse(o => {
            if (o.isMesh && (o.userData?.collision || /_collision/i.test(o.name) || o.userData?.effect)) drop.push(o);
          });
          for (const o of drop) o.removeFromParent();
          // A picture, not the hull's structure: the far glb carries the template's nodes, floats and seats with
          // their physics, and every walk of the hull (`floatNodesOf`, the seat survey) counted them a second time.
          // An LCVP's eight floats rode her 0.6 m over her own law's draft once the far rung had loaded
          // (features/bot-boats-and-beaching, 2026-12-14).
          group.traverse(o => { delete o.userData.templateKind; delete o.userData.physics; delete o.userData.control; });
          group.traverse(o => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(x => x.clone()) : o.material.clone(); });
          page.bindDynamicShading?.(group);
          group.visible = false;
          h.root.add(group);
          group.updateMatrixWorld(true);
          h.farGroup = group;
          h.farModel = m;
        });
        continue;
      }
      if (!h.farModel || !h.farGroup) continue;
      const e = h.root.matrixWorld.elements;
      const d = Math.hypot(e[12] - cx, e[13] - cy, e[14] - cz) * zoom;
      const limit = h.farModel.distance * (h.far ? VEHICLE_DETAIL.farBack : 1);
      setFar(h, d > limit && farEligible(h));
    }
  }

  function restore(p) {
    if (p.hidden && p.mesh.layers.mask === hiddenBit) p.mesh.layers.mask = p.mask;
    if (p.hidden) stats.culled--;
    p.hidden = false;
  }

  function unmerge(h) {
    if (!h.merges) return;
    for (const g of h.merges) {
      for (const mem of g.members) {
        if (mem.mesh.layers.mask === mergeBit && mem.mask !== undefined) mem.mesh.layers.mask = mem.mask;
      }
      g.mesh.removeFromParent();
      g.mesh.geometry.dispose();
      g.mesh.material.dispose();
    }
    h.merges = null;
    h.members = null;
    h.still = 0;
    if (h.froze) {
      // Back in the scene's matrix walk, brought up to date at once.
      delete h.root.updateMatrixWorld;
      h.froze = false;
      h.root.updateMatrixWorld(true);
    }
    h.nodes = null;
    stats.merged--;
    stats.unmerges++;
  }

  function merge(h) {
    unrigid(h);
    // Its culled parts back first: the merge draws every part, at no cost a part.
    for (const p of h.parts) restore(p);
    h.root.updateMatrixWorld(true);
    const groups = new Map();
    const members = [];
    let waiting = 0;   // parts that could merge but are hidden or on another layer now
    h.root.traverse(o => {
      if (!mergeable(o)) return;
      if (o.layers.mask !== 1 || !shown(o)) { waiting++; return; }
      const key = `${materialKey(o.material)}#${attributeKey(o.geometry)}#${o.renderOrder}`;
      let list = groups.get(key);
      if (!list) groups.set(key, list = []);
      list.push(o);
    });
    const merges = [];
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      let g = null;
      try { g = mergeMeshes(list, VEHICLE_DETAIL.mergeLayer, 'hull-merge'); } catch (error) { console.warn('hull merge', error); }
      if (!g) continue;
      // Casting as its parts did: three's default (off) cast nothing until the sun's next caster scan (about a
      // second), so a parked plane's shadow blinked out each time its cockpit graft re-merged it.
      g.mesh.castShadow = list.some(o => o.castShadow);
      g.mesh.receiveShadow = list.some(o => o.receiveShadow);
      holder.add(g.mesh);
      merges.push(g);
      for (const mem of g.members) members.push({ mesh: mem.mesh, mat: mem.mat, sum: matrixSum(mem.mesh.matrixWorld) });
    }
    // Nothing to gain: never again, unless parts that could merge were only
    // hidden or elsewhere for now. A pad's hull waiting to spawn, or a level's
    // hulls before the round shows them, used to be given up on for good and
    // drew part by part all round, in the shadow too (25 to 115 draws a hull;
    // round 7 of features/bot-performance-plan). Those try again in a while.
    if (!merges.length) { h.still = waiting > 1 ? -VEHICLE_DETAIL.stillFrames * 4 : -1e9; return; }
    h.merges = merges;
    h.members = members;
    // Local mod (60 fps): a merged hull stands still, so its nodes leave the
    // scene's per-render matrix walk (three recomposed every part of every
    // hull ever driven, every frame). Whether it moves is read off the
    // nodes' own position, turn and scale instead (`stale`).
    h.nodes = [];
    h.root.traverse(o => h.nodes.push(o));
    h.trs = 0;
    h.kids = 0;
    for (const o of h.nodes) { h.trs += trsSum(o); h.kids += o.children.length; }
    if (!Object.hasOwn(h.root, 'updateMatrixWorld')) {
      h.root.updateMatrixWorld = FROZEN;
      h.froze = true;
    }
    stats.merged++;
    stats.merges++;
  }

  // ---- A moving hull's rigid parts (features/perf-2026-12-22). A driven Sherman 30 m off was 150 draws, the frame's
  // largest single thing. What turns on her is a dozen nodes (turret, gun, wheels); every other part keeps its place
  // under one of those or the root. Those of one such node and one material are one mesh, in that node's own space and
  // drawn at its matrix: nothing is rewritten as she drives. A part that turns after all (its own position, turn and
  // scale are compared each frame) names a new node of its kind, for every hull of the template, and she is merged again.
  const turning = new Map();   // template -> Set of node names seen to move
  const inverse = new THREE.Matrix4();
  function rigidHolder() {
    if (!holder.rigid) {
      holder.rigid = new THREE.Group();
      holder.rigid.name = 'hull-rigid';   // not `hull-merges`: its shadows move (sun-shadow-tsl.js `splitCasters`)
      holder.rigid.matrixAutoUpdate = false;
      holder.parent.add(holder.rigid);
    }
    return holder.rigid;
  }

  function dropMesh(g) {
    g.mesh.removeFromParent();
    g.mesh.geometry.dispose();
    g.mesh.material.dispose();
  }

  /** A moving hull's wheels as one shadow in the hull's own space. Each was a draw of its own in the sun's pass, 80 a
   *  tank (three pictures a wheel): a round thing turning about its axle throws the same shadow however it stands. */
  function wheelShadow(h) {
    const list = [];
    h.root.traverse(o => {
      if (!mergeable(o) || !o.castShadow || o.layers.mask !== 1 || !shown(o)) return;
      for (let n = o; n !== h.root; n = n.parent) {
        if (n.userData?.templateKind === 'Spring' && n.userData.physics?.strength > 0) { list.push(o); return; }
      }
    });
    if (list.length < 2 || !(h.root.matrixWorld.determinant() > 0)) return null;
    const g = mergeMeshes(list, page.shadowLayer ?? 27, 'hull-wheels', true);
    if (!g) return null;
    g.mesh.geometry.applyMatrix4(inverse.copy(h.root.matrixWorld).invert());
    g.mesh.updateMatrixWorld = function () { this.matrixWorld.copy(h.root.matrixWorld); };
    g.mesh.updateMatrixWorld();
    rigidHolder().add(g.mesh);
    for (const o of list) { o.userData.shadowMerged = true; o.castShadow = false; }
    return g;
  }

  function unrigid(h) {
    if (!h.rigid) return;
    for (const g of h.rigid) {
      for (const mem of g.members) if (mem.mesh.layers.mask === mergeBit) mem.mesh.layers.mask = mem.mask;
      dropMesh(g);
    }
    if (h.wheels) {
      for (const mem of h.wheels.members) { mem.mesh.userData.shadowMerged = false; mem.mesh.castShadow = true; }
      dropMesh(h.wheels);
    }
    h.rigid = null;
    h.wheels = null;
    h.rigidNodes = null;
    stats.rigid--;
  }

  function rigid(h) {
    for (const p of h.parts) restore(p);
    h.root.updateMatrixWorld(true);
    const template = templateOf(h.root);
    let turns = turning.get(template);
    if (!turns) turning.set(template, turns = new Set());
    const groups = new Map();
    h.root.traverse(o => {
      // A belt's picture runs with its own track.
      if (!mergeable(o) || o.layers.mask !== 1 || o.material.bfQuiet === false || !shown(o)) return;
      let on = o;
      while (on !== h.root && !turns.has(on.name)) on = on.parent;
      const key = `${on.id}#${o.castShadow}#${materialKey(o.material)}#${attributeKey(o.geometry)}#${o.renderOrder}`;
      const list = groups.get(key);
      if (list) list.push(o); else groups.set(key, [o]);
      o.__rigidOn = on;
    });
    const made = [], nodes = new Map();
    for (const list of groups.values()) {
      const on = list[0].__rigidOn;
      if (list.length < 2 || !(on.matrixWorld.determinant() > 0)) continue;
      const g = mergeMeshes(list, VEHICLE_DETAIL.mergeLayer, 'hull-merge');
      if (!g) continue;
      g.mesh.geometry.applyMatrix4(inverse.copy(on.matrixWorld).invert());
      // `mergeMeshes` asks the members' bounds where they stood as it was made: a hull that had driven out of sight of
      // that spot was left out of the picture, only its tracks and turret drawn. Its own bounds go with it.
      delete g.mesh.bfAnyIn;
      g.mesh.castShadow = list[0].castShadow;
      g.mesh.receiveShadow = list[0].receiveShadow;
      g.mesh.updateMatrixWorld = function () { this.matrixWorld.copy(on.matrixWorld); };
      g.mesh.updateMatrixWorld();
      rigidHolder().add(g.mesh);
      made.push(g);
      for (const o of list) for (let n = o; n !== on; n = n.parent) nodes.set(n, trsSum(n));
    }
    if (!made.length) { h.rigidWait = 600; return; }
    h.rigid = made;
    h.rigidNodes = nodes;
    stats.rigid++;
    stats.rigids++;
  }

  /** Whether the hull's rigid meshes still stand for their parts; the names of what has turned are kept. */
  function rigidHolds(h) {
    for (const g of h.rigid) {
      for (const mem of g.members) {
        const o = mem.mesh;
        if (o.material !== mem.mat || o.layers.mask !== mergeBit || !shownOnce(o)) {
          h.rigidBreaks = (h.rigidBreaks ?? 0) + 1;
          h.rigidWait = 30 * Math.min(60, 2 ** h.rigidBreaks);
          return false;
        }
      }
    }
    // A wheel shot off or hidden takes its shadow with it.
    if (h.wheels && !h.wheels.members.every(mem => shownOnce(mem.mesh))) { h.rigidWait = 30; return false; }
    let holds = true;
    for (const [n, trs] of h.rigidNodes) {
      if (trsSum(n) === trs) continue;
      turning.get(templateOf(h.root)).add(n.name);
      h.rigidWait = 20;
      holds = false;
    }
    return holds;
  }

  function rigidPass() {
    const at = page.camera().matrixWorld.elements;
    let budget = 1;
    for (const h of hulls) {
      if (h.rigid) {
        if (h.far || h.merges || ((frame + h.root.id) & 1 && !rigidHolds(h))) unrigid(h);
        // Asked again: a hull just spawned is not flagged as a caster yet (sun-shadow-tsl.js).
        else if (!h.wheels && VEHICLE_DETAIL.wheelShadow && (frame + h.root.id) % 60 === 0) h.wheels = wheelShadow(h);
        continue;
      }
      if (h.rigidWait > 0) { h.rigidWait--; continue; }
      if (budget === 0 || h.far || h.merges || h.parts.length < VEHICLE_DETAIL.rigidParts || page.isLocalHull?.(h.root)) continue;
      const e = h.root.matrixWorld.elements;
      if (Math.hypot(e[12] - at[12], e[13] - at[13], e[14] - at[14]) > VEHICLE_DETAIL.rigidRange || !shownOnce(h.root)) continue;
      budget--;
      rigid(h);
    }
  }

  /** Drawn, as `shown`, each node's answer kept for the pass: a hull's parts
   *  share their ancestors, and asking each part all the way up was most of
   *  `stale` (with the tree walk below, 1.2 % of a 64-bot Anzio frame). */
  let shownPass = 0;
  function shownOnce(o) {
    if (o.__vdShownPass === shownPass) return o.__vdShown;
    const v = !o.visible ? false : o.isScene ? true : o.parent ? shownOnce(o.parent) : false;
    o.__vdShownPass = shownPass;
    o.__vdShown = v;
    return v;
  }

  /** What about a merged hull has changed since it was merged, or null. */
  function stale(h) {
    for (const mem of h.members) {
      const o = mem.mesh;
      if (o.material !== mem.mat) return 'material';
      if (o.layers.mask !== mergeBit) return 'layer';
      if (!shownOnce(o)) return 'hidden';
      if (!h.froze && matrixSum(o.matrixWorld) !== mem.sum) return 'turned';
    }
    if (h.nodes) {
      // The live tree, so a node hung on it since (a damage tier's fire, a
      // seat's body) breaks the merge too: frozen, it would never be placed.
      // Read off the nodes kept at the merge: one hung on any of them, or
      // taken off, changes its parent's count of children.
      let trs = 0, kids = 0;
      for (const o of h.nodes) { trs += trsSum(o); kids += o.children.length; }
      if (kids !== h.kids) return 'grown';
      if (trs !== h.trs) return 'turned';
    }
    return null;
  }

  function scan(root) {
    const seen = new Set(parts.map(p => p.mesh));
    for (const p of parts) if (!p.mesh.parent) restore(p);
    let next = parts.filter(p => p.mesh.parent);
    const known = new Set(hulls.map(h => h.root));
    for (const h of hulls) if (!h.root.parent) { unmerge(h); unrigid(h); }
    hulls = hulls.filter(h => h.root.parent);
    const addHull = node => {
      if (known.has(node)) return;
      known.add(node);
      hulls.push({ root: node, sum: matrixSum(node.matrixWorld), still: 0, merges: null, members: null, parts: [] });
    };
    for (const top of root.children) {
      // The spawners' hulls, and a hull taken off its pad (moved to the
      // level's root once somebody drove it: `spawner` / `heldSpawner`).
      const ud = top.userData ?? {};
      if (ud.kind !== 'spawners' && !ud.spawner && !ud.heldSpawner) continue;
      top.traverse(o => {
        const u = o.userData;
        if (u && u.armor !== undefined && u.physics !== undefined && o !== top.parent) {
          // The outermost node that carries the hull's own data.
          let outer = true;
          for (let n = o.parent; n && n !== top.parent; n = n.parent) {
            if (n.userData?.armor !== undefined && n.userData?.physics !== undefined) { outer = false; break; }
          }
          if (outer) addHull(o);
        }
        if (!o.isMesh || seen.has(o) || o.isInstancedMesh) return;
        const g = o.geometry;
        if (!g?.attributes?.position) return;
        if (!g.boundingSphere) g.computeBoundingSphere();
        if (!(g.boundingSphere?.radius > 0)) return;
        next.push({ mesh: o, sphere: g.boundingSphere, hidden: false, mask: 0, hull: null });
      });
    }
    // The bots' seated bodies (bot-visuals.js `syncSeated` marks them): a
    // landing craft's six men are a hundred-odd draws, at any range.
    const bodies = root.parent?.children.find(c => c.name === 'bot-renderers');
    for (const body of bodies?.children ?? []) {
      if (!body.userData?.seatBody) continue;
      body.traverse(o => {
        if (!o.isMesh || seen.has(o)) return;
        const g = o.geometry;
        if (!g?.attributes?.position) return;
        if (!g.boundingSphere) g.computeBoundingSphere();
        if (!(g.boundingSphere?.radius > 0)) return;
        next.push({ mesh: o, sphere: g.boundingSphere, hidden: false, mask: 0, hull: null });
      });
    }
    parts = next;
    // Each part's hull, for the cull to leave a merged hull's parts alone.
    const byRoot = new Map(hulls.map(h => [h.root, h]));
    for (const h of hulls) h.parts = [];
    for (const p of parts) {
      p.hull = null;
      for (let n = p.mesh; n; n = n.parent) {
        const h = byRoot.get(n);
        if (h) { p.hull = h; h.parts.push(p); break; }
      }
    }
    stats.parts = parts.length;
    stats.hulls = hulls.length;
  }

  function reset() {
    for (const h of hulls) { setFar(h, false); h.farGroup?.removeFromParent(); }
    for (const h of hulls) { unmerge(h); unrigid(h); }
    for (const p of parts) restore(p);
    hulls = [];
    parts = [];
    holder?.rigid?.removeFromParent();
    holder?.removeFromParent();
    holder = null;
    stats.culled = 0;
    stats.merged = 0;
  }

  function mergePass(root) {
    if (!holder || holder.parent !== root.parent) {
      holder?.rigid?.removeFromParent();
      holder?.removeFromParent();
      holder = new THREE.Group();
      holder.name = 'hull-merges';
      holder.matrixAutoUpdate = false;
      (root.parent ?? root).add(holder);
    }
    let meshes = 0;
    let budget = VEHICLE_DETAIL.mergesPerFrame;
    shownPass++;
    for (const h of hulls) {
      const sum = matrixSum(h.root.matrixWorld);
      const moved = sum !== h.sum;
      h.sum = sum;
      // A hull drawn by its far rung is one draw already.
      if (h.far) { h.still = 0; continue; }
      if (h.merges) {
        // Its parts are gone over every other frame: a change shows a frame later.
        const why = moved ? 'moved' : (frame + h.root.id) & 1 ? null : stale(h);
        if (why) {
          unmerge(h);
          stats.why[why] = (stats.why[why] ?? 0) + 1;
          h.breaks = (h.breaks ?? 0) + 1;
          // A hull that keeps breaking (a manned gun turning, a ship's AA)
          // waits longer each time: a merge copies all its geometry.
          if (why !== 'moved') h.still = -VEHICLE_DETAIL.stillFrames * Math.min(30, 2 ** h.breaks);
        } else meshes += h.merges.length;
        continue;
      }
      h.still = moved ? 0 : h.still + 1;
      // A level's hulls all come to rest together: a few a frame, so the
      // geometry copies never stack into one long frame.
      if (h.still >= VEHICLE_DETAIL.stillFrames && budget > 0) { budget--; merge(h); }
    }
    stats.mergedMeshes = meshes;
    if (VEHICLE_DETAIL.rigid) rigidPass();
    else if (stats.rigid) for (const h of hulls) unrigid(h);
  }

  return {
    /** Before the frame's render. */
    tick() {
      if (!VEHICLE_DETAIL.on) {
        // Turned off at run time (the test hooks): every part back.
        if (stats.culled || stats.merged) reset();
        return;
      }
      const root = page.root();
      if (root !== builtFor) {
        reset();
        builtFor = root;
        frame = 0;
      }
      if (!root) return;
      if (frame++ % VEHICLE_DETAIL.rescan === 0) scan(root);
      if (VEHICLE_DETAIL.far) farPass();
      else if (stats.far) for (const h of hulls) setFar(h, false);
      if (VEHICLE_DETAIL.merge) mergePass(root);
      else if (stats.merged) for (const h of hulls) unmerge(h);
      if (!parts.length) return;
      const cam = page.camera();
      // Local mod (features/performance-60fps): the size three keeps (CSS px),
      // not `clientHeight`, which made the browser lay the page out again
      // every frame.
      const height = page.renderer().getSize?.(_size).y || page.renderer().domElement.clientHeight || 720;
      // Diameter on screen in CSS px of a sphere of radius r at distance d:
      // 2 r / d * (height / 2) / tan(fov / 2).
      const k = height / Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * (cam.zoom || 1);
      const cx = cam.matrixWorld.elements[12], cy = cam.matrixWorld.elements[13], cz = cam.matrixWorld.elements[14];
      const n = Math.ceil(parts.length / VEHICLE_DETAIL.every);
      for (let i = 0; i < n; i++) {
        if (cursor >= parts.length) cursor = 0;
        const p = parts[cursor++];
        if (p.hull?.merges || p.hull?.far) continue;
        const m = p.mesh;
        if (p.hull?.rigid && m.layers.mask === mergeBit) continue;
        const e = m.matrixWorld.elements;
        _c.copy(p.sphere.center).applyMatrix4(m.matrixWorld);
        const scale = Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2],
                                         e[4] * e[4] + e[5] * e[5] + e[6] * e[6],
                                         e[8] * e[8] + e[9] * e[9] + e[10] * e[10]));
        const r = p.sphere.radius * scale;
        const d = Math.max(Math.hypot(_c.x - cx, _c.y - cy, _c.z - cz), 0.01);
        const size = r / d * k;
        if (!p.hidden) {
          if (size < VEHICLE_DETAIL.px && m.layers.mask === 1) {
            p.mask = m.layers.mask;
            m.layers.mask = hiddenBit;
            p.hidden = true;
            stats.culled++;
          }
        } else if (size > VEHICLE_DETAIL.px * VEHICLE_DETAIL.back || m.layers.mask !== hiddenBit) {
          // Grown on screen, or somebody else moved it since (a seat's own
          // layer pass): theirs wins.
          restore(p);
        }
      }
    },
    stats: () => ({ ...stats, why: { ...stats.why }, churn: hulls.filter(h => h.breaks > 1).map(h => `${h.root.name}:${h.breaks}`) }),
    /** Debug: each hull's state (name, merged, far, still frames, breaks). */
    hullStates: () => hulls.map(h => ({ name: h.root.name, merged: !!h.merges, far: !!h.far, still: h.still ?? 0, breaks: h.breaks ?? 0, parts: h.parts?.length ?? 0 })),
  };
}
