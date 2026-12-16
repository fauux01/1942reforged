// Local mod (features/breakable-sandbags): the sandbag walls (`sandbagi_m1`,
// `sandbagl_m1`, `sandbagu_m1`, `sandbag_2m_m1`, `sandbag_2m_xp2_m1`; 1,146
// placed across vanilla and both expansions) lose bags to fire, blasts and
// hulls, and what still stands still stops men, rounds and hulls.
//
// The owner, 2026-12-07: "these are static UNTIL they get driven into, a jeep
// can damage these too, these are heavy, when crashed into they don't fly like
// crazy. A tank shell will go straight through these, a grenade can topple
// parts maybe? bazooka can topple parts of the walls too? Too much heavy
// machine gun fire from higher calibre weapons can knock some down too? ...
// If parts of the wall gets knocked over, the parts that are still up should
// still have collision". Then: bags hit hard enough "break open" in a puff of
// sand ("can't feel like a balloon tho"), and "the heavy stationary guns
// mounted on these also gotta despawn/ get wrecked if the wall is destroyed".
//
// An intact wall far off is the level's baked one, untouched (278 triangles,
// its own 40-triangle hull). Within `near` m of the camera every whole wall is
// drawn as the owner's model instead (one instanced mesh per template), so
// nothing changes to the eye when a bag falls close by; its hull stays the
// baked one. Damage is kept per bag, made the first time a wall is
// hit, against the owner's per-bag files (`models/<template>.break.glb`, one
// mesh per bag, in the baked wall's frame). Nothing moves or is asked of
// gravity until a bag comes down. Then the wall turns over:
//   - drawn: the baked wall and its LOD rungs leave the scene, and the owner's
//     wall stands in its place, its index rebuilt without the bags that fell;
//   - solid: the baked hull is switched off and the wall's chunk boxes go in
//     (columns `chunk.size` wide, bands `chunk.band` tall, each a box over its
//     bags), all the walls that turned this frame in one `addOwners` re-pack.
//     A chunk leaves the collider when its last bag does. Kept for the level:
//     a wall that falls again next round switches the same owners back on.
// A bag whose every bag under it is gone comes down too, asked once, when one
// falls. A fallen bag drops, tumbles a little and lies where it lands
// (against the ground only), then sinks away.

import * as THREE from './vendor/three.module.js';

export const SANDBAG = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('sandbags') !== '0',
  templates: ['sandbagi_m1', 'sandbagl_m1', 'sandbagu_m1', 'sandbag_2m_m1', 'sandbag_2m_xp2_m1'],
  /** A bag's hit points. */
  hp: 10,
  /** What one round takes off the bag it strikes, by `destructibles.round`'s
   *  kind: sand stops rifle, SMG and pistol rounds outright; a hand MG barely
   *  scuffs it; a mounted MG or a hull's gun (`heavy`) takes a bag down in
   *  about ten rounds. Bags within `roundSpread` m share `roundShare` of it. */
  round: { heavy: 1, mg: 0.12 },
  roundSpread: 0.45,
  roundShare: 0.3,
  /** Blasts by `classifyBlast` tier: within `reach` m of a bag's centre it
   *  takes `power` falling off to nothing at `reach`. A hand grenade against
   *  the face takes out a handful; a bazooka a few more; artillery a stretch. */
  blast: {
    grenade: { reach: 1.2, power: 18 },
    rocket: { reach: 1.4, power: 28 },
    tankShell: { reach: 1.6, power: 34 },
    flak: { reach: 0.9, power: 14 },
    artillery: { reach: 3, power: 45 },
    shipShell: { reach: 3.5, power: 50 },
    bomb: { reach: 4.5, power: 60 },
    heavyBomb: { reach: 7, power: 80 },
  },
  /** A bag that takes this many times its hit points bursts: a puff of sand
   *  and it is gone, rather than coming down whole. */
  burst: 2.2,
  /** An armour-piercing shot (`passRound`) goes through: every bag within
   *  `radius` m of its line comes down, those within `burstRadius` burst. */
  ap: { radius: 0.32, burstRadius: 0.16, depth: 1.6 },
  /** Hulls (`breakThrough`): one of `heavyMass` or more ploughs through at
   *  `heavySpeed` m/s, taking the bags within `heavyReach` m of the contact.
   *  A lighter one at `lightSpeed` or faster knocks out a bag for every
   *  `lightPerBag` m/s (at most `lightMax`, a Willys flat out at about 18 m/s
   *  takes 6) within `lightReach` + `lightReachPer` x speed (at most
   *  `lightReachMax`), and is stopped all the same. The owner, 2026-12-07:
   *  "right now only maybe one sand bag falls off the wall when going full
   *  force with a jeep". */
  hull: { heavyMass: 10000, heavySpeed: 1, heavyReach: 0.75, lightSpeed: 4, lightPerBag: 3, lightMax: 6,
          lightReach: 0.35, lightReachPer: 0.03, lightReachMax: 0.9, lightEvery: 0.4 },
  chunk: { size: 0.8, band: 0.45 },
  /** The most fallen bags lying about; the oldest go first. */
  maxBags: 240,
  rest: 40,
  sink: 3,
  gravity: -9.81,
  /** A stationary gun within `gunReach` m of a wall is wrecked once
   *  `gunCleared` of the bags within that reach of it are gone. */
  gunReach: 1.6,
  gunCleared: 0.6,
  gun: /^stationary|(^|_)mg|browning|vickers|maxim|breda|bofors|flak|(^|_)aa_?gun|(^|_)aa_|pak\d|defgun/i,
  /** Near range (m, from the camera to the wall's box): inside `near` every
   *  wall is drawn as the owner's model (one instanced mesh per template),
   *  beyond `near + nearGap` as the baked wall, so the model does not change
   *  under a player's nose when the first bag falls. `?sandbagnear=` sets it
   *  (0: the baked wall until a bag falls). Checked `nearEvery` s. */
  near: (() => {
    if (typeof location === 'undefined') return 50;
    const q = new URLSearchParams(location.search);
    const v = Number(q.get('sandbagnear'));
    return q.has('sandbagnear') && Number.isFinite(v) && v >= 0 && v <= 300 ? v : 50;
  })(),
  nearGap: 5,
  nearEvery: 0.25,
  /** The bots keep the baked wall (`ai-transfer.js` `aiSolid`) until this
   *  share of its bags is gone. */
  aiCleared: 0.5,
};

const UP = new THREE.Vector3(0, 1, 0);
const STEP = 1 / 60;
const CORNERS = [];
for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) CORNERS.push([sx, sy, sz]);

/**
 * The owner's per-bag wall as the module uses it: one merged geometry (every
 * bag's triangles, in the wall's frame), each bag's index range, box, its own
 * centred geometry for when it falls, the bags under it, and its chunk.
 */
export function makeSandbagKit(root, { size = SANDBAG.chunk.size, band = SANDBAG.chunk.band } = {}) {
  root.updateMatrixWorld(true);
  const parts = [];
  let material = null;
  root.traverse(o => {
    if (!o.isMesh || /collision/i.test(o.name)) return;
    let g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (!g.index) {
      const n = g.attributes.position.count;
      g.setIndex(Array.from({ length: n }, (_, i) => i));
    }
    parts.push(g);
    material ??= o.material;
  });
  let verts = 0, tris = 0;
  for (const g of parts) { verts += g.attributes.position.count; tris += g.index.count; }
  const pos = new Float32Array(verts * 3), nor = new Float32Array(verts * 3), uv = new Float32Array(verts * 2);
  const index = verts > 65535 ? new Uint32Array(tris) : new Uint16Array(tris);
  const bags = [];
  let v0 = 0, i0 = 0;
  for (const g of parts) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, v0 * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, v0 * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, v0 * 2);
    const ix = g.index.array;
    for (let k = 0; k < ix.length; k++) index[i0 + k] = ix[k] + v0;
    g.computeBoundingBox();
    const box = g.boundingBox.clone();
    const center = box.getCenter(new THREE.Vector3());
    const geom = g.clone();
    geom.translate(-center.x, -center.y, -center.z);
    bags.push({ start: i0, count: ix.length, box, center,
                half: box.getSize(new THREE.Vector3()).multiplyScalar(0.5), geom, below: [], above: [], chunk: -1 });
    v0 += n; i0 += ix.length;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setIndex(new THREE.BufferAttribute(index, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  // What rests on what: a bag's bottom on another's top, their footprints
  // overlapping (a little in from the edge, the boxes being loose).
  const inset = 0.03, gap = 0.1;
  for (let j = 0; j < bags.length; j++) {
    const b = bags[j].box;
    if (b.min.y < 0.12) continue;   // the bottom row stands on the ground
    for (let i = 0; i < bags.length; i++) {
      if (i === j) continue;
      const a = bags[i].box;
      if (Math.abs(a.max.y - b.min.y) > gap) continue;
      if (bags[i].center.y >= bags[j].center.y) continue;
      if (a.max.x - inset <= b.min.x + inset || b.max.x - inset <= a.min.x + inset) continue;
      if (a.max.z - inset <= b.min.z + inset || b.max.z - inset <= a.min.z + inset) continue;
      bags[j].below.push(i);
      bags[i].above.push(j);
    }
  }
  // Chunks: columns by the bags' centres, bands by height.
  const keys = new Map();
  const chunks = [];
  bags.forEach((bag, i) => {
    const c = bag.center;
    const key = `${Math.floor(c.x / size)},${Math.floor(c.z / size)},${Math.floor(c.y / band)}`;
    let id = keys.get(key);
    if (id == null) { id = chunks.length; keys.set(key, id); chunks.push({ box: new THREE.Box3(), bags: [] }); }
    chunks[id].box.union(bag.box);
    chunks[id].bags.push(i);
    bag.chunk = id;
  });
  return { bags, chunks, merged, material, box: merged.boundingBox.clone() };
}

export function createSandbagBreak(page) {
  const online = typeof location !== 'undefined' && /[?&](room|sidecar)=/.test(location.search);
  const on = SANDBAG.on && !online;
  let walls = [];
  let byOwner = new Map();   // baked or chunk owner -> wall
  let seenRoot = null, scanned = false;
  const kits = new Map();    // template -> Promise<kit|null>
  const ready = new Map();   // template -> kit
  let shaded = new Map();    // template -> the level's bound material
  let instanced = new Map(); // template -> InstancedMesh of its near, whole walls
  let nearClock = Infinity;  // since the near set was last asked; Infinity: ask now
  const pieces = [];
  const turning = new Set(); // walls whose chunks go in at the next tick
  const dirty = new Set();   // walls to redraw at the next tick
  let acc = 0, clock = 0;
  const stats = { walls: 0, damaged: 0, fallen: 0, burst: 0, wrecked: 0, chunks: 0, passed: 0 };
  const _p = new THREE.Vector3(), _q = new THREE.Vector3(), _d = new THREE.Vector3(), _m = new THREE.Matrix4();

  function loadKit(template) {
    if (kits.has(template)) return kits.get(template);
    const p = page.loader.loadAsync(`models/${template}.break.glb${page.bust?.() ?? ''}`)
      .then(gltf => { const kit = makeSandbagKit(gltf.scene); ready.set(template, kit); return kit; })
      .catch(err => { console.warn(`sandbag-break: ${template}:`, err?.message ?? err); return null; });
    kits.set(template, p);
    return p;
  }

  /** The level's shading on the owner's material, once a level. */
  function materialOf(w) {
    if (shaded.has(w.template)) return shaded.get(w.template);
    const proto = new THREE.Mesh(w.kit.merged, w.kit.material);
    page.shade?.(proto);
    shaded.set(w.template, proto.material);
    return proto.material;
  }

  function scan() {
    const root = page.root();
    const statics = page.collider()?.statics;
    if (!root || !statics) return;
    scanned = true;
    walls = [];
    byOwner = new Map();
    shaded = new Map();
    dropInstanced();
    statics.aiSolid ??= new Set();
    for (const node of root.children) {
      const template = String(node.userData?.geometry ?? '').toLowerCase();
      if (!SANDBAG.templates.includes(template)) continue;
      const owner = statics.ownerOf(node);
      if (owner < 0) continue;
      node.updateMatrixWorld(true);
      let defense = 0;
      node.traverse(o => { if (o.isMesh && (o.userData?.collision || o.geometry?.userData?.collision)) defense = o.geometry.userData?.defenseMaterial ?? defense; });
      const w = { node, parent: node.parent, owner, template, kit: null, world: node.matrixWorld.clone(),
                  inv: node.matrixWorld.clone().invert(), center: new THREE.Vector3(), radius: 9,
                  hp: null, dead: null, alive: 0, chunkLive: null, chunkOwners: null, defense,
                  active: false, mesh: null, lods: [], lastHull: -1, guns: null,
                  near: false, bakedHidden: false };
      walls.push(w);
      byOwner.set(owner, w);
    }
    stats.walls = walls.length;
    for (const t of new Set(walls.map(w => w.template))) {
      loadKit(t).then(kit => {
        if (!kit) return;
        for (const w of walls) if (w.template === t) {
          w.kit = kit;
          const s = kit.box.getBoundingSphere(new THREE.Sphere());
          w.center.copy(s.center).applyMatrix4(w.world);
          w.radius = s.radius;
        }
      });
    }
  }

  /** The bags' state, made the first time the wall is touched. */
  function bagsOf(w) {
    if (!w.kit) return false;
    if (w.hp) return true;
    const n = w.kit.bags.length;
    w.hp = new Float32Array(n).fill(SANDBAG.hp);
    w.dead = new Uint8Array(n);
    w.alive = n;
    w.chunkLive = Int32Array.from(w.kit.chunks, c => c.bags.length);
    stats.damaged++;
    return true;
  }

  function near(x, y, z, reach, fn) {
    for (const w of walls) {
      if (!w.kit) continue;
      const r = w.radius + reach;
      if (w.center.distanceToSquared(_d.set(x, y, z)) > r * r) continue;
      fn(w);
    }
  }

  function local(w, x, y, z, out = _p) { return out.set(x, y, z).applyMatrix4(w.inv); }

  /** One event's toll on a wall: bags come down (`push(bag, i)` their
   *  velocity) or burst, those over them follow, then the wall is redrawn. */
  function knock(w, i, push, burst, event) {
    if (w.dead[i]) return;
    w.dead[i] = 1;
    w.hp[i] = 0;
    w.alive--;
    const bag = w.kit.bags[i];
    if (--w.chunkLive[bag.chunk] === 0 && w.chunkOwners) page.collider()?.statics?.disableOwner?.(w.chunkOwners[bag.chunk]);
    if (burst) {
      stats.burst++;
      event.burst.push(_q.copy(bag.center).applyMatrix4(w.world).clone());
    } else {
      stats.fallen++;
      event.fall.push([i, push]);
    }
    for (const j of bag.above) {
      if (w.dead[j]) continue;
      if (w.kit.bags[j].below.every(k => w.dead[k])) knock(w, j, null, false, event);
    }
  }

  function begin() { return { burst: [], fall: [] }; }

  function finish(w, event) {
    if (!event.burst.length && !event.fall.length) return;
    if (!w.active) turnOver(w);
    dirty.add(w);
    for (const [i, push] of event.fall) spawnBag(w, i, push);
    if (event.burst.length) {
      const at = event.burst.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(event.burst.length);
      page.dust?.(at, Math.min(1, 0.35 + 0.06 * event.burst.length));
    }
    const statics = page.collider()?.statics;
    if (w.alive <= w.kit.bags.length * (1 - SANDBAG.aiCleared)) statics?.aiSolid?.delete(w.owner);
    wreckGuns(w);
  }

  /** The baked wall leaves, the owner's takes its place; its chunks go into
   *  the collider at the next tick (`flush`), the baked hull with them. */
  function turnOver(w) {
    w.active = true;
    hideBaked(w);
    const geom = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) geom.setAttribute(k, w.kit.merged.attributes[k]);
    geom.setIndex(new THREE.BufferAttribute(w.kit.merged.index.array.slice(), 1));
    geom.boundingBox = w.kit.merged.boundingBox;
    geom.boundingSphere = w.kit.merged.boundingSphere;
    const mesh = new THREE.Mesh(geom, materialOf(w));
    mesh.name = `${w.template} sandbags`;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(w.world);
    mesh.matrixWorld.copy(w.world);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    w.mesh = mesh;
    page.scene.add(mesh);
    page.collider()?.statics?.aiSolid?.add(w.owner);
    turning.add(w);
    // Out of its template's instances at once: not drawn twice this frame.
    if (w.near) updateNear();
  }

  /** The baked wall and its LOD rungs (a `THREE.LOD` beside it,
   *  `level-statics.js` `lod.part`) out of the scene, or back. */
  function hideBaked(w) {
    if (w.bakedHidden) return;
    w.bakedHidden = true;
    w.lods = w.parent ? w.parent.children.filter(c => c.part === w.node) : [];
    w.node.removeFromParent();
    for (const lod of w.lods) lod.removeFromParent();
  }
  function showBaked(w) {
    if (!w.bakedHidden) return;
    w.bakedHidden = false;
    if (!w.node.parent && w.parent) w.parent.add(w.node);
    for (const lod of w.lods) if (!lod.parent && w.parent) w.parent.add(lod);
  }

  function dropInstanced() {
    for (const mesh of instanced.values()) mesh.removeFromParent();
    instanced = new Map();
  }

  /** Which whole walls are near the camera: those drawn as the owner's
   *  model, one instanced mesh per template; the rest as baked. */
  const _cam = new THREE.Vector3();
  function nearMesh(w) {
    const template = w.template;
    let mesh = instanced.get(template);
    if (!mesh) {
      const cap = walls.filter(wall => wall.template === template).length;
      mesh = new THREE.InstancedMesh(w.kit.merged, materialOf(w), cap);
      mesh.name = `${template} near sandbags`;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.visible = false;
      instanced.set(template, mesh);
      page.scene.add(mesh);
    }
    return mesh;
  }

  function updateNear() {
    nearClock = 0;
    const cam = page.camera;
    const near = SANDBAG.near > 0 && cam ? SANDBAG.near : 0;
    if (cam) cam.getWorldPosition(_cam);
    const lists = new Map();
    for (const w of walls) {
      if (!w.kit || w.active) continue;
      let isNear = false;
      if (near) {
        const d = w.kit.box.distanceToPoint(local(w, _cam.x, _cam.y, _cam.z));
        isNear = d < (w.near ? near + SANDBAG.nearGap : near);
      }
      w.near = isNear;
      if (!isNear) { showBaked(w); continue; }
      hideBaked(w);
      if (!lists.has(w.template)) lists.set(w.template, []);
      lists.get(w.template).push(w);
    }
    for (const [template, mesh] of instanced) {
      if (!lists.has(template)) { mesh.count = 0; mesh.visible = false; }
    }
    for (const [template, list] of lists) {
      const mesh = nearMesh(list[0]);
      list.forEach((w, i) => mesh.setMatrixAt(i, w.world));
      mesh.count = list.length;
      mesh.visible = true;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }

  /** The wall drawn without its fallen bags: the live ranges packed to the
   *  front of its own index, drawn to there. Once a tick, however many
   *  contacts took bags. */
  function rebuild(w) {
    const src = w.kit.merged.index.array;
    const index = w.mesh.geometry.index;
    const out = index.array;
    let at = 0;
    w.kit.bags.forEach((b, i) => {
      if (w.dead[i]) return;
      out.set(src.subarray(b.start, b.start + b.count), at);
      at += b.count;
    });
    w.mesh.geometry.setDrawRange(0, at);
    index.needsUpdate = true;
  }

  /** Every wall that turned since the last tick: one re-pack for all their
   *  chunks, the baked hulls off. */
  function flush() {
    if (!turning.size) return;
    const statics = page.collider()?.statics;
    if (!statics) { turning.clear(); return; }
    const fresh = [], nodes = [];
    for (const w of turning) {
      if (w.chunkOwners) {
        w.chunkOwners.forEach((id, c) => { if (w.chunkLive[c] > 0) statics.enableOwner(id); });
      } else {
        fresh.push(w);
        for (const chunk of w.kit.chunks) nodes.push(chunkNode(w, chunk));
      }
    }
    if (nodes.length && statics.addOwners) {
      const ids = statics.addOwners(nodes);
      let k = 0;
      for (const w of fresh) {
        w.chunkOwners = Int32Array.from(w.kit.chunks, () => ids[k++]);
        w.chunkOwners.forEach((id, c) => {
          if (id < 0) return;
          byOwner.set(id, w);
          if (!(w.chunkLive[c] > 0)) statics.disableOwner(id);
        });
        stats.chunks += w.chunkOwners.length;
      }
    }
    for (const w of turning) if (w.active) statics.disableOwner(w.owner);
    turning.clear();
  }

  // Wound the engine's way (a round meets a face from the side of
  // `(v2 - v0) x (v1 - v0)`, `static-index.js` `#intersect`), the reverse of
  // three's, as the baked hulls are.
  const BOX = (() => {
    const g = new THREE.BoxGeometry(1, 1, 1);
    const ix = g.index.array;
    for (let k = 0; k < ix.length; k += 3) { const t = ix[k + 1]; ix[k + 1] = ix[k + 2]; ix[k + 2] = t; }
    return g;
  })();
  function chunkNode(w, chunk) {
    const node = new THREE.Object3D();
    node.name = `${w.template} chunk`;
    node.matrixAutoUpdate = false;
    const c = chunk.box.getCenter(new THREE.Vector3()), s = chunk.box.getSize(new THREE.Vector3());
    node.matrix.copy(w.world).multiply(_m.makeTranslation(c.x, c.y, c.z)).multiply(new THREE.Matrix4().makeScale(s.x, s.y, s.z));
    const geom = BOX.clone();
    geom.userData = { collision: true, defenseMaterial: w.defense };
    const mesh = new THREE.Mesh(geom);
    mesh.userData.collision = true;
    node.add(mesh);
    return node;
  }

  function spawnBag(w, i, push) {
    while (pieces.length >= SANDBAG.maxBags) drop(pieces[0]);
    const bag = w.kit.bags[i];
    const mesh = new THREE.Mesh(bag.geom, materialOf(w));
    mesh.name = `${w.template} bag`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    _m.makeTranslation(bag.center.x, bag.center.y, bag.center.z).premultiply(w.world);
    _m.decompose(mesh.position, mesh.quaternion, mesh.scale);
    const piece = { mesh, half: bag.half.clone().multiply(mesh.scale), v: new THREE.Vector3(), w: new THREE.Vector3(),
                    rested: 0, life: 0 };
    if (push) piece.v.copy(push);
    // Heavy: a slow turn about a level axis, no more.
    piece.w.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize().multiplyScalar(0.6 + Math.random() * 1.4);
    page.scene.add(mesh);
    pieces.push(piece);
  }

  function drop(piece) {
    const i = pieces.indexOf(piece);
    if (i >= 0) pieces.splice(i, 1);
    piece.mesh.removeFromParent();
  }

  function ground(x, z) {
    const g = page.groundAt(x, z);
    return Number.isFinite(g) ? g : null;
  }

  const _r = new THREE.Vector3(), _qa = new THREE.Quaternion();
  function stepBag(piece, dt) {
    const m = piece.mesh;
    if (piece.rested > 0) {
      piece.rested += dt;
      if (piece.rested > SANDBAG.rest) {
        m.position.y -= dt * 0.3;
        if (piece.rested > SANDBAG.rest + SANDBAG.sink) drop(piece);
      }
      return;
    }
    piece.life += dt;
    piece.v.y += SANDBAG.gravity * dt;
    m.position.addScaledVector(piece.v, dt);
    const wl = piece.w.length();
    if (wl > 1e-6) m.quaternion.premultiply(_qa.setFromAxisAngle(_r.copy(piece.w).divideScalar(wl), wl * dt));
    // Its lowest corner on the ground: it lands and stays (a bag of sand
    // does not bounce).
    let low = Infinity, lx = m.position.x, lz = m.position.z;
    for (const [sx, sy, sz] of CORNERS) {
      _r.set(sx * piece.half.x, sy * piece.half.y, sz * piece.half.z).applyQuaternion(m.quaternion).add(m.position);
      if (_r.y < low) { low = _r.y; lx = _r.x; lz = _r.z; }
    }
    const g = ground(lx, lz) ?? ground(m.position.x, m.position.z);
    if (g != null && low <= g) {
      m.position.y += g - low;
      piece.rested = 1e-6;
    }
    // shortcut: bags meet the ground only, not the bags or walls below them; ask the collider if one lands inside another.
    if (m.position.y < -1000 || piece.life > 8) piece.rested = Math.max(piece.rested, 1e-6);
  }

  /** The guns beside wall `w` (stationary guns whose origin is within
   *  `gunReach` of its box), found once. */
  function gunsOf(w) {
    if (w.guns) return w.guns;
    w.guns = [];
    const statics = page.collider()?.statics;
    for (const g of page.guns?.() ?? []) {
      if (!SANDBAG.gun.test(String(g.name ?? ''))) continue;
      const node = g.node ?? statics?.ownerNodes?.[g.owner];
      if (!node) continue;
      node.getWorldPosition(_q);
      local(w, _q.x, _q.y, _q.z, _q);
      if (w.kit.box.distanceToPoint(_q) > SANDBAG.gunReach) continue;
      w.guns.push({ owner: g.owner, at: _q.clone(), wrecked: false });
    }
    return w.guns;
  }

  function wreckGuns(w) {
    for (const gun of gunsOf(w)) {
      if (gun.wrecked) continue;
      let n = 0, gone = 0;
      w.kit.bags.forEach((b, i) => {
        if (Math.hypot(b.center.x - gun.at.x, b.center.z - gun.at.z) > SANDBAG.gunReach) return;
        n++;
        if (w.dead[i]) gone++;
      });
      if (n && gone / n >= SANDBAG.gunCleared) {
        gun.wrecked = true;
        stats.wrecked++;
        page.wreck?.(gun.owner);
      }
    }
  }

  /** Bags of `w` within `reach` m (its frame) of `p`, nearest first. */
  function bagsNear(w, p, reach) {
    const out = [];
    w.kit.bags.forEach((b, i) => {
      if (w.dead[i]) return;
      const d = b.center.distanceTo(p);
      if (d <= reach) out.push([i, d]);
    });
    return out.sort((a, b) => a[1] - b[1]);
  }

  const api = {
    stats: () => ({ ...stats, pieces: pieces.length, kitsReady: ready.size, near: walls.filter(w => w.near).length }),
    walls: () => walls,

    // Instancing is keyed by mesh identity. Warm the same object that
    // updateNear will fill, without replacing distant walls during loading.
    async warm() {
      if (!on || !(SANDBAG.near > 0)) return;
      api.tick(0);
      const root = seenRoot;
      for (const template of new Set(walls.map(w => w.template))) {
        await loadKit(template);
        if (root !== page.root()) return;
        const w = walls.find(w => w.template === template && w.kit);
        if (w) await page.warm?.(nearMesh(w));
      }
    },

    /** A blast at `at` of splash `radius`, graded `tier` (`classifyBlast`). */
    blast(at, radius, tier = null) {
      if (!on || !walls.length || !(radius > 0)) return;
      const spec = SANDBAG.blast[tier] ?? { reach: Math.min(7, 0.25 * radius + 0.6), power: 30 };
      const x = at[0] ?? at.x, y = at[1] ?? at.y, z = at[2] ?? at.z;
      const c = new THREE.Vector3(x, y, z);
      near(x, y, z, spec.reach, w => {
        if (!bagsOf(w)) return;
        const p = local(w, x, y, z).clone();
        const hit = bagsNear(w, p, spec.reach);
        if (!hit.length) return;
        const event = begin();
        for (const [i, d] of hit) {
          if (w.dead[i]) continue;
          const dmg = spec.power * (1 - d / spec.reach);
          w.hp[i] -= dmg;
          if (w.hp[i] > 0) continue;
          const k = 1 - d / spec.reach;
          const world = _q.copy(w.kit.bags[i].center).applyMatrix4(w.world);
          const push = world.clone().sub(c).setY(0);
          if (push.lengthSq() < 1e-6) push.set(Math.random() - 0.5, 0, Math.random() - 0.5);
          push.setLength(1 + 2.5 * k).addScaledVector(UP, 0.4 + 1.4 * k);
          knock(w, i, push, dmg >= SANDBAG.hp * SANDBAG.burst, event);
        }
        finish(w, event);
      });
    },

    /** A round struck `point` along `dir`, fired by a weapon of `kind`; `owner`
     *  the static it struck, when known. */
    round(point, dir, kind, owner = -1) {
      if (!on || !walls.length || !point) return;
      const dmg = SANDBAG.round[kind] ?? 0;
      if (!(dmg > 0)) return;
      const [x, y, z] = point;
      const hitWall = w => {
        if (!bagsOf(w)) return;
        const p = local(w, x, y, z).clone();
        const hit = bagsNear(w, p, SANDBAG.roundSpread + 0.3);
        if (!hit.length || hit[0][1] > 0.5) return;
        const event = begin();
        hit.forEach(([i, d], n) => {
          if (n > 0 && d > SANDBAG.roundSpread) return;
          w.hp[i] -= n === 0 ? dmg : dmg * SANDBAG.roundShare;
          if (w.hp[i] > 0) return;
          const push = dir ? new THREE.Vector3(dir[0], 0, dir[2]).setLength(0.8).addScaledVector(UP, 0.2) : null;
          knock(w, i, push, false, event);
        });
        finish(w, event);
      };
      const w = byOwner.get(owner);
      if (w) hitWall(w);
      else near(x, y, z, 0.6, hitWall);
    },

    /** `projectile-flight.js` `sweep`: a shot of armour law `law` met static
     *  `hit.owner` going `dir`. True when it goes on through (an AP shot into
     *  a sandbag wall, whose bags on its line come down). */
    passRound(hit, law, dir) {
      if (!on || law?.type !== 'ap') return false;
      const w = byOwner.get(hit.owner);
      if (!w || !bagsOf(w)) return false;
      stats.passed++;
      const p = local(w, hit.x, hit.y, hit.z).clone();
      const end = local(w, hit.x + dir.x * SANDBAG.ap.depth, hit.y + dir.y * SANDBAG.ap.depth,
                        hit.z + dir.z * SANDBAG.ap.depth, new THREE.Vector3());
      const line = new THREE.Line3(p, end);
      const event = begin();
      const push = new THREE.Vector3(dir.x, 0, dir.z).setLength(1.5).addScaledVector(UP, 0.4);
      w.kit.bags.forEach((b, i) => {
        if (w.dead[i]) return;
        const d = line.closestPointToPoint(b.center, true, _q).distanceTo(b.center);
        if (d > SANDBAG.ap.radius) return;
        knock(w, i, push, d <= SANDBAG.ap.burstRadius, event);
      });
      finish(w, event);
      return true;
    },

    /** `body-statics.js`, through `WorldCollider.breakThrough`: a hull's
     *  contact with static `owner`. True when it goes on (the contact is
     *  skipped): a heavy hull ploughing through, or a contact where nothing
     *  stands any more. */
    breakThrough(owner, vRel, at, mass = Infinity) {
      if (!on) return false;
      const w = byOwner.get(owner);
      if (!w) return false;
      const speed = Math.hypot(vRel[0], vRel[1], vRel[2]);
      const H = SANDBAG.hull;
      const heavy = (mass ?? Infinity) >= H.heavyMass;
      // A hull leaning on a whole wall (every substep): nothing to ask.
      if (!w.active && speed < (heavy ? H.heavySpeed : H.lightSpeed)) return false;
      if (!bagsOf(w)) return false;
      const p = local(w, at[0], at[1], at[2]).clone();
      // A gap where bags have come down (a contact gathered before they went
      // this tick); a whole wall's coarse baked hull has none.
      if (!bagsNear(w, p, 0.55).length) return w.active;
      const v = new THREE.Vector3(vRel[0], 0, vRel[2]);
      if (heavy) {
        if (speed < H.heavySpeed) return false;
        const event = begin();
        const push = v.clone().setLength(Math.min(3, 0.5 * speed)).addScaledVector(UP, 0.3);
        for (const [i] of bagsNear(w, p, H.heavyReach)) knock(w, i, push, false, event);
        finish(w, event);
        return true;
      }
      if (speed < H.lightSpeed || clock - w.lastHull < H.lightEvery) return false;
      w.lastHull = clock;
      const event = begin();
      const push = v.clone().setLength(Math.min(2.5, 0.4 * speed)).addScaledVector(UP, 0.3);
      const count = Math.min(H.lightMax, Math.max(1, Math.floor(speed / H.lightPerBag)));
      const reach = Math.min(H.lightReachMax, H.lightReach + H.lightReachPer * speed);
      for (const [i] of bagsNear(w, p, reach).slice(0, count)) knock(w, i, push, false, event);
      finish(w, event);
      return false;
    },

    /** A new round: every wall whole again, the fallen bags gone. */
    reset() {
      for (const piece of [...pieces]) drop(piece);
      const statics = page.collider()?.statics;
      for (const w of walls) {
        w.hp = null; w.dead = null; w.alive = 0; w.lastHull = -1;
        if (w.guns) for (const g of w.guns) g.wrecked = false;
        if (!w.active) continue;
        w.active = false;
        w.near = false;
        w.mesh?.removeFromParent();
        w.mesh = null;
        showBaked(w);
        statics?.enableOwner?.(w.owner);
        statics?.aiSolid?.delete(w.owner);
        if (w.chunkOwners) for (const id of w.chunkOwners) statics?.disableOwner?.(id);
      }
      turning.clear();
      dirty.clear();
      nearClock = Infinity;
    },

    tick(dt) {
      if (!on) return;
      clock += dt;
      const root = page.root();
      if (root !== seenRoot) {
        seenRoot = root;
        scanned = false;
        walls = [];
        byOwner = new Map();
        turning.clear();
        dirty.clear();
        dropInstanced();
        nearClock = Infinity;
        for (const piece of [...pieces]) drop(piece);
      }
      if (!scanned) scan();
      nearClock += dt;
      if (nearClock >= SANDBAG.nearEvery) updateNear();
      for (const w of dirty) if (w.mesh) rebuild(w);
      dirty.clear();
      flush();
      if (!pieces.length) { acc = 0; return; }
      acc = Math.min(acc + Math.min(dt, 0.1), 0.1);
      while (acc >= STEP) {
        acc -= STEP;
        for (let i = pieces.length - 1; i >= 0; i--) if (pieces[i]) stepBag(pieces[i], STEP);
      }
    },
  };
  return api;
}
