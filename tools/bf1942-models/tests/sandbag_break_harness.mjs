// Pins the breakable sandbag walls (viewer-4x/sandbag-break.js) on a made-up
// level: one `sandbag_2m_m1` wall (the owner's own per-bag file for its bags,
// a box for its baked hull) in a real collision index, a stationary gun beside
// it, flat ground at y 0. Run by tests/test_sandbag_break.py.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const viewer = path.join(here, '..', 'viewer-4x');
const THREE = await import(pathToFileURL(path.join(viewer, 'vendor', 'three.module.js')).href);
const { createSandbagBreak, makeSandbagKit, SANDBAG } = await import(pathToFileURL(path.join(viewer, 'sandbag-break.js')).href);
const { buildCollisionIndex } = await import(pathToFileURL(path.join(viewer, 'static-index.js')).href);

/** A glb's mesh nodes as three.js meshes (positions and indices only). */
function readGlb(file) {
  const b = fs.readFileSync(file);
  const n = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + n).toString());
  const bin = b.subarray(20 + n + 8);
  const read = (i) => {
    const a = j.accessors[i], bv = j.bufferViews[a.bufferView];
    const off = bin.byteOffset + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const per = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type];
    const T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[a.componentType];
    return new T(bin.buffer.slice(off, off + a.count * per * T.BYTES_PER_ELEMENT));
  };
  const scene = new THREE.Group();
  const nodes = j.nodes.map(nd => {
    let o;
    if (nd.mesh != null) {
      const p = j.meshes[nd.mesh].primitives[0];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(read(p.attributes.POSITION), 3));
      if (p.indices != null) g.setIndex(new THREE.BufferAttribute(read(p.indices), 1));
      o = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
    } else o = new THREE.Object3D();
    o.name = nd.name ?? '';
    if (nd.translation) o.position.fromArray(nd.translation);
    if (nd.rotation) o.quaternion.fromArray(nd.rotation);
    if (nd.scale) o.scale.fromArray(nd.scale);
    return o;
  });
  j.nodes.forEach((nd, i) => { for (const c of nd.children ?? []) nodes[i].add(nodes[c]); });
  for (const i of j.scenes[0].nodes) scene.add(nodes[i]);
  return scene;
}

const out = {};
// The kits of all five, from the owner's files.
out.kits = {};
for (const t of SANDBAG.templates) {
  const kit = makeSandbagKit(readGlb(path.join(viewer, 'models', `${t}.break.glb`)));
  const floating = kit.bags.filter(b => b.box.min.y > 0.12 && !b.below.length).length;
  out.kits[t] = { bags: kit.bags.length, chunks: kit.chunks.length, floating, height: +kit.box.max.y.toFixed(2) };
}

const scene = new THREE.Scene();
const level = new THREE.Group();
scene.add(level);
const wall = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.9, 0.36).translate(0, 0.45, 0), new THREE.MeshBasicMaterial());
wall.name = 'sandbag_2m_m1';
wall.userData = { geometry: 'sandbag_2m_m1', templateKind: 'SimpleObject' };
wall.position.set(100, 0, 50);
const col = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.9, 0.36).translate(0, 0.45, 0), new THREE.MeshBasicMaterial());
col.name = 'sandbag_2m_m1 collision 0';
col.userData = { collision: true };
// Wound as the level's baked hulls are (the reverse of three's).
const flip = g => { const ix = g.index.array; for (let k = 0; k < ix.length; k += 3) [ix[k + 1], ix[k + 2]] = [ix[k + 2], ix[k + 1]]; return g; };
flip(col.geometry);
wall.add(col);
const lod = new THREE.LOD();
lod.part = wall;
// A stationary gun behind it.
const gun = new THREE.Object3D();
gun.position.set(100, 0, 49.2);
level.add(wall, lod, gun);
scene.updateMatrixWorld(true);
const statics = buildCollisionIndex(level, { ownerRoots: [wall, gun] });
const collider = { statics };
const wrecked = [];
const dust = [];

// The camera, far off until the near-range checks at the end.
const camera = new THREE.Object3D();
camera.position.set(100, 2, 1000);
scene.add(camera);
const sb = createSandbagBreak({
  scene, camera, bust: () => '',
  loader: { loadAsync: async (url) => ({ scene: readGlb(path.join(viewer, url.split('?')[0])) }) },
  root: () => level, collider: () => collider, groundAt: () => 0,
  guns: () => [{ owner: 1, name: 'Stationary_mg42' }],
  wreck: owner => wrecked.push(owner),
  dust: (at, scale) => dust.push(scale),
});
sb.tick(1 / 60);
await new Promise(r => setTimeout(r, 20));
const w = sb.walls()[0];
// A round's query (one-sided, `CG_PROJECTILES` 8), through the wall, -z to +z.
const ray = (x, y) => statics.cast(x, y, 48, 0, 0, 1, 4, -1, {}, -1, false, false, -Infinity, 2, -1, 8, 0);
out.found = sb.walls().length;
out.kitLoaded = !!w?.kit;

// Small arms: nothing, not even made.
for (let i = 0; i < 50; i++) sb.round([100, 0.6, 49.82], [0, 0, 1], 'rifle', 0);
out.rifleUntouched = w.hp === null;

const JEEP = 2500, TANK = 25000;
// A slow jeep against a whole wall, on its baked hull's top corner, far from
// every bag's centre: stopped, nothing made.
out.slowLip = sb.breakThrough(0, [0, 0, 2], [101.15, 0.9, 49.82], JEEP);
out.lipUntouched = w.hp === null;
// A jeep: stopped, bags out by its speed, and no more for 0.4 s.
out.jeepSlow = sb.breakThrough(0, [0, 0, 3], [100.3, 0.5, 49.82], JEEP);
out.jeepFast = sb.breakThrough(0, [0, 0, 8], [100.3, 0.5, 49.82], JEEP);
out.jeepTook = w.kit.bags.length - w.alive;
out.jeepAgain = sb.breakThrough(0, [0, 0, 8], [100.3, 0.5, 49.82], JEEP);
out.jeepTookAgain = w.kit.bags.length - w.alive;
out.turned = { wallOut: !wall.parent, lodOut: !lod.parent, mesh: !!w.mesh, aiSolid: statics.aiSolid.has(0) };
out.bakedBeforeTick = !statics.ownerDisabled(0);
sb.tick(1 / 60);
out.afterTick = { bakedOff: statics.ownerDisabled(0), chunks: w.chunkOwners?.length ?? 0 };
// What stands still stops a ray; the wall's far end is untouched.
const standing = ray(99.3, 0.3);
out.standingHit = standing ? { owner: standing.owner, chunk: [...w.chunkOwners].includes(standing.owner), z: +standing.z.toFixed(2) } : null;
sb.reset();
// Flat out (18 m/s), on a fresh wall: more bags, and still stopped.
out.jeepFull = sb.breakThrough(0, [0, 0, 18], [100.3, 0.5, 49.82], JEEP);
out.jeepFullTook = w.kit.bags.length - w.alive;
sb.reset();

// Support: a bottom bag knocked by a heavy MG's stream, the bags it alone held come down too.
const kit = w.kit;
const bottom = kit.bags.findIndex(b => b.box.min.y < 0.12 && b.above.some(j => kit.bags[j].below.length === 1));
const lone = kit.bags.map((b, j) => j).filter(j => kit.bags[j].below.length === 1 && kit.bags[j].below[0] === bottom);
const at = new THREE.Vector3().copy(kit.bags[bottom].center).applyMatrix4(wall.matrixWorld);
let rounds = 0;
while (!w.dead?.[bottom] && rounds < 40) { sb.round([at.x, at.y, at.z], [0, 0, 1], 'heavy', 0); rounds++; }
out.heavyRounds = rounds;
out.loneFell = lone.length > 0 && lone.every(j => w.dead[j]);
out.handMgScuffs = SANDBAG.round.mg < SANDBAG.round.heavy;
sb.reset();
out.resetBack = { wall: wall.parent === level, lod: lod.parent === level, baked: !statics.ownerDisabled(0),
                  chunksOff: [...(w.chunkOwners ?? [])].every(id => statics.ownerDisabled(id)), hp: w.hp === null };

// A grenade at the wall's foot: a few bags, not the wall; a bomb: all of it,
// most bursting, and the gun behind it wrecked.
sb.blast([100.4, 0.1, 49.75], 10, 'grenade');
out.grenade = kit.bags.length - w.alive;
out.gunAfterGrenade = wrecked.length;
sb.reset();
sb.blast([100, 0.3, 49.6], 25, 'bomb');
out.bomb = { gone: kit.bags.length - w.alive, of: kit.bags.length, dust: dust.length > 0 };
out.gunWrecked = wrecked.includes(1);
out.aiGone = !statics.aiSolid.has(0);
sb.tick(1 / 60);
out.bombThrough = ray(100, 0.4) == null;
sb.reset();

// A tank ploughs on.
out.tank = sb.breakThrough(0, [0, 0, 3], [100, 0.4, 49.82], TANK);
out.tankTook = kit.bags.length - w.alive;
// The same tick's leftover contact where its bags went: skipped.
out.tankLeftover = sb.breakThrough(0, [0, 0, 3], [100, 0.4, 49.82], TANK);
sb.reset();

// An AP shot: through, its line's bags down; a HE one is not let through.
const hit = { owner: 0, x: 100, y: 0.45, z: 49.82, t: 2 };
out.heNotPassed = sb.passRound(hit, { type: 'he' }, new THREE.Vector3(0, 0, 1)) === false && w.hp === null;
out.apPassed = sb.passRound(hit, { type: 'ap' }, new THREE.Vector3(0, 0, 1));
out.apTook = kit.bags.length - w.alive;

// The same, end to end through the round's own sweep (projectile-flight.js):
// a 75 mm shot fired at the whole wall from 10 m, a target box 3 m behind it.
sb.reset();
sb.tick(1 / 60);
const { sweep } = await import(pathToFileURL(path.join(viewer, 'projectile-flight.js')).href);
const { WorldCollider } = await import(pathToFileURL(path.join(viewer, 'world-collider.js')).href);
const target = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.5).translate(0, 1, 0), new THREE.MeshBasicMaterial());
flip(target.geometry);
target.userData = { collision: true };
target.position.set(100, 0, 53);
level.add(target);
target.updateMatrixWorld(true);
const targetOwner = statics.addOwner(target);
const world = new WorldCollider({ statics });
const shotAt = (law) => {
  const g = { collider: world, casts: 0, passRound: (h, l, d) => sb.passRound(h, l, d) };
  const v = new THREE.Vector3(0, 0, 400);
  const hit = sweep(g, { node: new THREE.Object3D() }, new THREE.Vector3(100, 0.45, 50 + 400 / 60 - 10 + 400 / 60),
                    v, 400 / 60 * 2, 0, law);
  return hit ? { owner: hit.owner, z: +hit.z.toFixed(2), casts: g.casts } : null;
};
out.directCast = (() => { const h = world.cast(100, 0.45, 40, 0, 0, 1, 20, -1); return h && { owner: h.owner, z: +h.z.toFixed(2), kind: h.kind }; })();
out.sweepHe = shotAt({ type: 'he' });
out.sweepAp = shotAt({ type: 'ap' });
out.targetOwner = targetOwner;
out.sweepApTook = kit.bags.length - w.alive;

// The fallen bags lie on the ground.
for (let i = 0; i < 60 * 4; i++) sb.tick(1 / 60);
const lows = [];
scene.traverse(o => { if (/ bag$/.test(o.name)) lows.push(new THREE.Box3().setFromObject(o).min.y); });
out.bagsLying = lows.length;
out.bagLowMin = +Math.min(...lows).toFixed(3);
out.bagLowMax = +Math.max(...lows).toFixed(3);

// Near range: the owner's model inside `near` (instanced), the baked wall
// beyond `near + nearGap`, the same in between as it was.
sb.reset();
const nearMesh = () => { let m = null; scene.traverse(o => { if (o.isInstancedMesh) m = o; }); return m; };
const look = () => { const m = nearMesh(); return { baked: wall.parent === level, lod: lod.parent === level, instances: m?.visible ? m.count : 0 }; };
const at_ = (z) => { camera.position.set(100, 2, z); camera.updateMatrixWorld(true); sb.tick(SANDBAG.nearEvery); };
at_(1000); out.nearFar = look();
at_(50 - 10); out.nearClose = look();
at_(50 - 0.18 - SANDBAG.near - 2); out.nearInGap = look();
at_(50 - 0.18 - SANDBAG.near - SANDBAG.nearGap - 1); out.nearLeft = look();
at_(50 - 0.18 - SANDBAG.near + 2); out.nearBack = look();
// A bag falls while near: out of the instances, its own mesh in their place.
sb.blast([100.4, 0.1, 49.75], 10, 'grenade');
out.nearHit = { ...look(), own: !!w.mesh };
sb.reset();
sb.tick(1 / 60);
out.nearReset = { ...look(), own: !!w.mesh };
out.nearStat = sb.stats().near;
console.log(JSON.stringify(out));
