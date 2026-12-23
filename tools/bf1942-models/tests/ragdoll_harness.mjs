// Men dropped as ragdolls (viewer-4x/ragdoll.js) on flat ground, a slope, over an edge and against a wall: where they
// come to rest, and the collision queries it took. `node ragdoll_harness.mjs [viewer dir]`, run by test_ragdoll.py.
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '..', 'viewer-4x'));
const three = pathToFileURL(path.join(dir, 'vendor', 'three.module.js')).href;
registerHooks({ resolve: (s, c, next) => (s === 'three' ? { url: three, shortCircuit: true } : next(s, c)) });
const THREE = await import('three');
const { createRagdoll } = await import(pathToFileURL(path.join(dir, 'ragdoll.js')).href);

// [bone, parent, x, y, z in the world]
const MAN = [
  ['Bip01_Pelvis', null, 0, 1, 0], ['Bip01_Spine', 0, 0, 1.1, 0], ['Bip01_Spine1', 1, 0, 1.2, 0], ['Bip01_Spine2', 2, 0, 1.35, 0],
  ['Bip01_Spine3', 3, 0, 1.45, 0], ['Bip01_Neck', 4, 0, 1.55, 0], ['Bip01_Head', 5, 0, 1.65, 0],
  ['Bip01_L_Clavicle', 5, -0.08, 1.5, 0], ['Bip01_L_UpperArm', 7, -0.2, 1.48, 0], ['Bip01_L_Forearm', 8, -0.24, 1.2, 0.02], ['Bip01_L_Hand', 9, -0.26, 0.95, 0.06],
  ['Bip01_R_Clavicle', 5, 0.08, 1.5, 0], ['Bip01_R_UpperArm', 11, 0.2, 1.48, 0], ['Bip01_R_Forearm', 12, 0.24, 1.2, 0.02], ['Bip01_R_Hand', 13, 0.26, 0.95, 0.06],
  ['Bip01_L_Thigh', 0, -0.1, 0.95, 0], ['Bip01_L_Calf', 15, -0.1, 0.5, 0.03], ['Bip01_L_Foot', 16, -0.1, 0.1, 0],
  ['Bip01_R_Thigh', 0, 0.1, 0.95, 0], ['Bip01_R_Calf', 18, 0.1, 0.5, 0.03], ['Bip01_R_Foot', 19, 0.1, 0.1, 0],
];
function man(x, y, z) {
  const root = new THREE.Group(), nodes = [];
  for (const [name, up, a, b, c] of MAN) {
    const n = new THREE.Bone(), over = up === null ? [0, 0, 0] : MAN[up].slice(2);
    n.name = name; n.position.set(a - over[0], b - over[1], c - over[2]);
    (up === null ? root : nodes[up]).add(n); nodes.push(n);
  }
  root.position.set(x, y, z);
  root.updateMatrixWorld(true);
  return root;
}
// Planes: { n, at, inside(x, y, z) }, solid from the side the normal points to.
const plane = (n, at, inside = () => true) => ({ n: new THREE.Vector3(...n).normalize(), at: new THREE.Vector3(...at), inside });
const GROUNDS = {
  flat: [plane([0, 1, 0], [0, 0, 0])],
  slope: [plane([0.4, 1, 0], [0, 0, 0])],
  wall: [plane([0, 1, 0], [0, 0, 0]), plane([-1, 0, 0], [0.7, 0, 0])],
  edge: [plane([0, 1, 0], [0, 0, 0], x => x < 0.4), plane([0, 1, 0], [0, -2, 0])],
};
function run(planes, push, hz) {
  let casts = 0;
  const cast = (ox, oy, oz, dx, dy, dz, max) => {
    casts++;
    let best = null;
    for (const p of planes) {
      const down = dx * p.n.x + dy * p.n.y + dz * p.n.z;
      if (down >= 0) continue;
      const t = ((p.at.x - ox) * p.n.x + (p.at.y - oy) * p.n.y + (p.at.z - oz) * p.n.z) / down;
      if (t < 0 || t > (best?.t ?? max) || !p.inside(ox + dx * t, oy + dy * t, oz + dz * t)) continue;
      best = { t, nx: p.n.x, ny: p.n.y, nz: p.n.z };
    }
    return best;
  };
  const doll = createRagdoll(man(0, 0, 0), { velocity: push, hit: { travel: [1, 0, 0], height: 1.2 }, feetY: 0, collider: { cast } });
  let deepest = 0, last = doll.joints(), jump = 0;
  while (!doll.asleep && doll.age < 10) {
    doll.step(1 / hz);
    const now = doll.joints();
    for (const [j, q] of Object.entries(now)) {
      if (planes !== GROUNDS.edge) for (const p of planes) deepest = Math.min(deepest, (q[0] - p.at.x) * p.n.x + (q[1] - p.at.y) * p.n.y + (q[2] - p.at.z) * p.n.z);
      if (doll.age > 2.5) jump = Math.max(jump, Math.hypot(q[0] - last[j][0], q[1] - last[j][1], q[2] - last[j][2]));
    }
    last = now;
  }
  const j = doll.joints();
  return { slept: +doll.age.toFixed(2), casts: Math.round(casts / (doll.age * hz)), pelvis: j.pelvis, head: j.head, deepest: +deepest.toFixed(2), jump: +jump.toFixed(2) };
}
const out = {};
for (const [name, planes] of Object.entries(GROUNDS)) for (const hz of [60, 30]) out[`${name}${hz}`] = run(planes, [1.5, 0, 0.3], hz);
console.log(JSON.stringify(out));
