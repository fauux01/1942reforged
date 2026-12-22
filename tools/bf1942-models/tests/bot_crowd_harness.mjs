// Drives `viewer-4x/bot-crowd.js` outside a browser for `tests/test_bot_crowd.py`: a posed two-bone man through the
// crowd's buffers, read back as its shader reads them, against three's own skinning. The page's import map gives the
// WebGPU build of three; here a loader hook does.
import { registerHooks } from 'node:module';
registerHooks({ resolve: (name, ctx, next) => next(name.replace('three.module.js', 'three.webgpu.js'), ctx) });
globalThis.self ??= globalThis;
globalThis.GPUShaderStage ??= { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 };
const viewer = new URL('../viewer-4x/', import.meta.url);
const THREE = await import(new URL('vendor/three.module.js', viewer));
const { createBotCrowd, BOT_CROWD } = await import(new URL('bot-crowd.js', viewer));

const sent = new Map(); // the attribute's name by size -> its last sent copy, as the card holds it
BOT_CROWD.renderer = { backend: { get: attr => ({ buffer: attr }), device: { queue: { writeBuffer(attr, byte, array, start, count) {
  if (byte !== start * 4) throw new Error('offset');
  const card = sent.get(attr) ?? sent.set(attr, new Float32Array(array.length)).get(attr);
  card.set(array.subarray(start, start + count), start);
} } } } };

const geometry = new THREE.BufferGeometry();
geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.2, 0, 0.1, 1, 0.3, -0.2, 1.7, 0.1], 3));
geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 1, 0, 0, 0, 0, 1], 3));
geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0], 4));
geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0], 4));
geometry.setIndex([0, 1, 2]);
const material = new THREE.MeshBasicNodeMaterial();
function man(x, yaw) {
  const group = new THREE.Group(), hip = new THREE.Bone(), chest = new THREE.Bone();
  hip.position.y = 0.9; chest.position.y = 0.4;
  group.add(hip); hip.add(chest);
  group.updateMatrixWorld(true);
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.bind(new THREE.Skeleton([hip, chest]), new THREE.Matrix4());
  group.position.set(x, 40, -900); group.rotation.y = yaw;
  const pose = a => { hip.rotation.x = a; chest.rotation.z = -a; group.updateMatrixWorld(true); };
  pose(0.3);
  return { vis: { group }, rec: { mesh }, pose };
}

const crowd = createBotCrowd(), holder = new THREE.Group();
const a = man(1500, 0.7), b = man(-20, 2);
const early = crowd.ready(a.rec);           // asked: not drawn before its shader is built
await new Promise(r => setTimeout(r, 0));
const ready = crowd.ready(a.rec);

/** The shader's sum for vertex `i` of the man at instance `k`. */
function drawn(k, i) {
  const mesh = holder.children[0], g = mesh.geometry, [poses, men] = [...sent.values()].sort((p, q) => q.length - p.length);
  const slot = g.attributes.crowdSlot.getX(k), at = slot * 16, next = men[at + 12], blend = men[at + 13];
  const half = poses.length / 256 / 2;
  const v = [0, 1, 2].map(c => geometry.attributes.position.getComponent(i, c)).concat(1);
  const posed = [0, 1, 2].map(r => { let s = 0; for (let w = 0; w < 4; w++) for (let c = 0; c < 4; c++) {
    const o = geometry.attributes.skinIndex.getComponent(i, w) * 12 + r * 4 + c;
    s += geometry.attributes.skinWeight.getComponent(i, w) * v[c] * (poses[(slot * 2 + 1 - next) * half + o] * (1 - blend) + poses[(slot * 2 + next) * half + o] * blend); }
    return s; }).concat(1);
  return new THREE.Vector3(...[0, 1, 2].map(r => [0, 1, 2, 3].reduce((s, c) => s + men[at + r * 4 + c] * posed[c], 0)));
}
const skinned = (m, i) => { m.rec.mesh.skeleton.update(); return m.rec.mesh.applyBoneTransform(i, new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, i)); };
const off = (k, m) => Math.max(...[0, 1, 2].map(i => drawn(k, i).distanceTo(skinned(m, i))));

crowd.begin();
for (const m of [a, b]) crowd.pose(m.vis, m.rec);
crowd.draw(a.vis, 0.4, true); crowd.draw(b.vis, 0, false);
crowd.end(holder);
// Fresh, both of his poses are the one he stands in: whatever the blend, he is drawn there.
const first = [off(0, a), off(1, b)], together = { meshes: holder.children.length, men: holder.children[0].geometry.instanceCount };
const before = [0, 1, 2].map(i => skinned(a, i).clone());
// A new pose: at 0 the old one still, at 1 the new.
a.pose(0.8);
crowd.begin(); crowd.pose(a.vis, a.rec); crowd.draw(a.vis, 0, true); crowd.end(holder);
const atOld = Math.max(...before.map((p, i) => drawn(0, i).distanceTo(p)));
crowd.begin(); crowd.draw(a.vis, 1, true); crowd.end(holder);
const atNew = off(0, a);
crowd.begin(); crowd.end(holder);
const hidden = !holder.children[0].visible;
// Back after frames undrawn (the player looked away): nothing to blend from, so he stands in his new pose at once.
for (let i = 0; i < 5; i++) { crowd.begin(); crowd.end(holder); }
a.pose(-0.6);
crowd.begin(); crowd.pose(a.vis, a.rec); crowd.draw(a.vis, 0, true); crowd.end(holder);
const back = off(0, a);
console.log(JSON.stringify({ early, ready, first, together, atOld, atNew, moved: Math.max(...before.map((p, i) => p.distanceTo(skinned(a, i)))), hidden, back }));
