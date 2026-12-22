// Local mod (features/crowd-soldiers): the far men drawn as a crowd (WebGPU only).
//
// bot-merge.js makes a man one mesh, but each was still a skinned draw of his own, posed 30 times a second. Here his
// pose is written now and then (`BOT_CROWD.near` / `.far` seconds) into one buffer all the men share, the shader blends
// from his last pose to his newest, and the men of one shape (the same kit) are one instanced draw. His rig stays the
// truth for the hit capsules and the muzzle (bot-visuals.js); only how often it is posed and how it is drawn change.
// `?crowd=0` is the merged men as they were.

import * as THREE from './vendor/three.module.js';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
export const BOT_CROWD = {
  on: query?.get('crowd') !== '0' && typeof THREE.storage === 'function',
  /** Seconds between two poses: in sight within `nearRange` metres (over the zoom), in sight past it, out of sight. */
  near: 1 / 15, far: 1 / 10, unseen: 1 / 4,
  nearRange: 40,
  /** The page's WebGPU renderer (map.html): three r169 never sends a storage buffer again once made, so this does. */
  renderer: null,
};

const SLOTS = 256;       // the most bots a match takes (map.html BOT_COUNT)
const BONES = 128;       // a merged man's bones (bot-merge.js), about 80
const POSE = BONES * 12; // floats: three rows of four a bone
const MAN = 16;          // floats: his place (three rows), then [newest pose 0|1, blend, casts, -]

let shared = null;       // the shader's nodes, one set for every crowd: one program however many shapes

function nodes(poses, men) {
  const { Fn, storage, attribute, uint, vec3, vec4, float, mix, dot, normalize, normalLocal, uniform, renderGroup } = THREE;
  const P = storage(poses, 'vec4', poses.count).toReadOnly(), M = storage(men, 'vec4', men.count).toReadOnly();
  // Whether this render is the sun's map: a man past his shadow's range is folded to a point there.
  const shadow = uniform(0).setGroup(renderGroup).onRenderUpdate(({ camera }, self) => { self.value = camera?.bfCastersOnly ? 1 : 0; });
  return Fn(() => {
    const slot = uint(attribute('crowdSlot', 'float')).toVar();
    const man = slot.mul(4).toVar();
    const state = M.element(man.add(3)).toVar();
    const next = slot.mul(2).add(uint(state.x)).mul(BONES * 3).toVar();
    const last = slot.mul(2).add(uint(float(1).sub(state.x))).mul(BONES * 3).toVar();
    const bone = attribute('skinIndex', 'uvec4'), weight = attribute('skinWeight', 'vec4');
    const row = r => {
      let sum = vec4(0);
      for (const c of ['x', 'y', 'z', 'w']) {
        const at = uint(bone[c]).mul(3).add(r);
        sum = sum.add(mix(P.element(last.add(at)), P.element(next.add(at)), state.y).mul(weight[c]));
      }
      return sum.toVar();
    };
    const r0 = row(0), r1 = row(1), r2 = row(2);
    const m0 = M.element(man).toVar(), m1 = M.element(man.add(1)).toVar(), m2 = M.element(man.add(2)).toVar();
    const p = vec4(attribute('position', 'vec3'), 1), n = attribute('normal', 'vec3');
    const posed = vec4(dot(r0, p), dot(r1, p), dot(r2, p), 1).toVar();
    const turned = vec3(dot(r0.xyz, n), dot(r1.xyz, n), dot(r2.xyz, n)).toVar();
    normalLocal.assign(normalize(vec3(dot(m0.xyz, turned), dot(m1.xyz, turned), dot(m2.xyz, turned))));
    const placed = vec3(dot(m0, posed), dot(m1, posed), dot(m2, posed));
    return mix(placed, vec3(m0.w, m1.w, m2.w), shadow.mul(float(1).sub(state.z)));
  })();
}

const _back = new THREE.Matrix4(), _m = new THREE.Matrix4();
function putRows(out, at, e) {
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) out[at + r * 4 + c] = e[r + c * 4];
}

export function createBotCrowd() {
  const shapes = new Map();  // merged geometry -> { mesh, ids, n, bones, ready } (bot-merge.js shares one a kit)
  const slots = new Map();   // vis -> { slot, next, shape, seen }
  const free = [];
  let poses, men, frame = 0, top = 0;
  const stats = { posed: 0, drawn: 0, draws: 0 };

  /** `count` floats of `attr` from `start`, sent now; before the buffer is made the whole array goes with it. */
  function send(attr, start, count) {
    const backend = BOT_CROWD.renderer?.backend;
    const buffer = backend?.device && backend.get(attr).buffer;
    if (buffer) backend.device.queue.writeBuffer(buffer, start * 4, attr.array, start, count);
  }

  function shapeOf(rec) {
    const g = rec.mesh.geometry;
    let s = shapes.get(g);
    if (s) return s;
    if (!shared) {
      const p = new THREE.StorageBufferAttribute(new Float32Array(SLOTS * 2 * POSE), 4), m = new THREE.StorageBufferAttribute(new Float32Array(SLOTS * MAN), 4);
      shared = { poses: p, men: m, position: nodes(p, m) };
    }
    ({ poses, men } = shared);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = g.index;
    for (const [name, a] of Object.entries(g.attributes)) geometry.setAttribute(name, a);
    const ids = new THREE.InstancedBufferAttribute(new Float32Array(SLOTS), 1);
    geometry.setAttribute('crowdSlot', ids);
    geometry.instanceCount = 0;
    const material = rec.mesh.material.clone();
    material.positionNode = shared.position;
    material.bfQuiet = false;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'bot-crowd';
    mesh.userData.botMerged = true;
    mesh.frustumCulled = false;
    mesh.visible = false;
    let bones = 0;
    for (const i of g.attributes.skinIndex.array) if (i >= bones) bones = i + 1;
    s = { mesh, ids, n: 0, bones, ready: false };
    shapes.set(g, s);
    // As a merged man's (bot-merge.js `prepare`): drawn once its shader is built, off the frame.
    return s;
  }

  return {
    /** Whether this man's shape can be drawn here now; the first ask builds it (`prepare`, as bot-merge.js's). */
    ready(rec, prepare) {
      if (!BOT_CROWD.on || !BOT_CROWD.renderer) return false;
      const s = shapeOf(rec);
      if (s.bones > BONES) return false;
      if (!s.asked) {
        s.asked = true;
        Promise.resolve().then(() => prepare?.(s.mesh)).catch(() => {}).finally(() => { s.ready = true; });
      }
      return s.ready;
    },
    /** His bones as they stand (world matrices up to date), his newest pose. */
    pose(vis, rec) {
      let man = slots.get(vis);
      const shape = shapeOf(rec);
      if (!man) {
        const slot = free.pop() ?? (top < SLOTS ? top++ : -1);
        if (slot < 0) return false;
        slots.set(vis, man = { slot, next: 0, shape: null, seen: -9 });
      }
      // Not drawn last frame, or in another shape (its bones in another order): nothing to blend from.
      const fresh = man.seen < frame - 1 || man.shape !== shape;
      man.shape = shape;
      man.next ^= 1;
      _back.copy(vis.group.matrixWorld).invert();
      const { bones, boneInverses } = rec.mesh.skeleton, out = poses.array, at = (man.slot * 2 + man.next) * POSE, n = shape.bones * 12;
      for (let i = 0; i < shape.bones; i++) {
        _m.multiplyMatrices(_back, bones[i].matrixWorld).multiply(boneInverses[i]);
        putRows(out, at + i * 12, _m.elements);
      }
      send(poses, at, n);
      if (fresh) {
        const other = (man.slot * 2 + (man.next ^ 1)) * POSE;
        out.copyWithin(other, at, at + n);
        send(poses, other, n);
      }
      stats.posed++;
      return true;
    },
    begin() { frame++; stats.drawn = 0; stats.draws = 0; for (const s of shapes.values()) s.n = 0; },
    /** Him this frame, where his group stands: `blend` 0..1 from the pose before to the newest. */
    draw(vis, blend, casts) {
      const man = slots.get(vis);
      if (!man) return;
      man.seen = frame;
      const at = man.slot * MAN, out = men.array;
      putRows(out, at, vis.group.matrixWorld.elements);
      out[at + 12] = man.next; out[at + 13] = blend; out[at + 14] = casts ? 1 : 0;
      const ids = man.shape.ids, i = man.shape.n++;
      if (ids.array[i] !== man.slot) { ids.array[i] = man.slot; ids.needsUpdate = true; }
      stats.drawn++;
    },
    end(holder) {
      if (stats.drawn) send(men, 0, top * MAN);
      for (const s of shapes.values()) {
        s.mesh.geometry.instanceCount = s.n;
        s.mesh.visible = s.n > 0;
        if (s.n && s.mesh.parent !== holder) holder.add(s.mesh);
        if (s.n) stats.draws++;
      }
      // A man gone (dead, seated, out of sight) ten seconds gives his place back.
      if (frame % 300 === 0) for (const [vis, man] of slots) if (man.seen < frame - 600) { slots.delete(vis); free.push(man.slot); }
    },
    stats: () => ({ ...stats, shapes: shapes.size, slots: slots.size }),
  };
}
