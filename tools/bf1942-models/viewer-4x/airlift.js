// Local mod: the Market Garden airlift (features/market-garden-airlift).
//
// The owner, after the game's intro shot of the sky over the Arnhem bridge
// full of parachutes: "Can we make a system where there's multiple planes
// constantly flying over parts of the map and when you spawn you are selected
// to one of these planes ... they can't drop over enemy territory ... Enemy
// planes and flak can still shoot these down ... the planes should go from
// south to north. There should always be around at least 10 c-47 over the
// map". And then: "maybe you don't even get the choice when you press E?
// maybe the game decides at set points where the players get thrown out of
// the plane? ... bots to be kicked out with a 1 sec delay from each other to
// get that nice realistic line of parachutes behind the c-47".
//
// What it is:
// - A stream of C-47s (XPack2's `C47` model) in vics of three, each plane on
//   a straight line from south to north (north is -Z on these maps), at
//   115..150 m over the highest ground on its line, at 55 m/s. A vic every
//   5.5..7.5 s keeps about ten over the combat area.
// - Each plane carries a stick: the players and bots aboard and, filling the
//   rest of its 12..15 places, extras (drawn men, no players: two instanced
//   draws for all of them).
// - Its jump light is green while the ground under it is nearer a control
//   point the Axis does not hold than one it does, and inside the combat area
//   short of its north edge. At a go point picked within its first green run
//   (so the whole stick fits) the stick leaves by the door, one man a second.
//   Red, the stick waits; at the north edge whoever is left is thrown out.
//   E jumps early, while the light is green. The chute opens by itself a
//   second or so out (a static line); 9 does nothing for these men.
// - Picking the air spawn (the level's "Paradrop" flag, its ring where the
//   level puts it) puts the player in the cabin of a plane over the map or
//   coming onto it, at a random place in its stick. A share of the Allied
//   bots board the same way.
// - The planes have the C-47's 250 hit points. Rounds strike them (three
//   boxes a plane, `roundCast`), flak fused near them bursts on them
//   (`nearObjects`) and its blast hurts them (`blast`), and the Axis guns
//   along the river put up bursts of their own around any plane over ground
//   the Axis holds. A plane shot down burns and dives; its stick goes out of
//   the door as fast as it can, and whoever is still aboard when it hits the
//   ground dies with it.
//
// Cost: the C-47 merged by material and drawn as one InstancedMesh a
// material for every plane; the extras one canopy and one body draw. The
// planes are a few boxes against each round's segment, after a sphere test.

import * as THREE from './vendor/three.module.js';
import { mergeGeometries } from './vendor/utils/BufferGeometryUtils.js';
import { configureDs3dPanner } from './ds3d-pan.js';
import { flagSide } from './spawn-flags.js';

export const AIRLIFT = {
  /** Levels it runs on; `?airlift=1` anywhere, `=0` nowhere. */
  levels: /^market[_ ]?garden$/i,
  model: 'C47',
  /** m/s along -Z (south to north). */
  speed: 55,
  /** Over the highest ground on its line (m). */
  height: [115, 150],
  /** The lanes' x range, inside the combat area (m). */
  lanes: [520, 1780],
  /** A vic every so often (s); its planes' places: x right, y up, z back (m). */
  every: [5.5, 7.5],
  vic: [[0, 0, 0], [-28, -5, 26], [28, 4, 30]],
  /** Where a plane starts south of the area and ends north of it (m). */
  leadIn: 450, leadOut: 450,
  /** The C-47's armour (`C47.report.json`). */
  hitpoints: 250,
  /** Men a plane, the seconds between two, and the hurry of a burning plane. */
  stick: [12, 15], spacing: [0.9, 1.15], hurry: 0.4,
  /** Red within this of the north edge; thrown out within `eject` of it (m). */
  redMargin: 170, eject: 110,
  /** Seconds out of the door before the chute opens (a static line). */
  chuteAfter: 1.0,
  /** Share of Allied bots that board a plane when they spawn (owner,
   *  2026-12-06: "I wanna see more bots jump off planes"). */
  botShare: 0.6,
  /** Extras: drawn men who are not players, filling the sticks' empty
   *  places. Off (owner, 2026-12-06: "I only want real players and bots jump
   *  out of planes"); `?extras=1` brings them back. Off, an empty place in a
   *  stick is skipped at once, so the real men leave a second apart. */
  extras: false,
  /** Extras in the air at most. */
  maxExtras: 360,
  /** The lanes kept to this share of the combat area's width, about its
   *  middle (owner, 2026-12-06: "plane paths that are too far to the west and
   *  east ... more centred"). */
  laneShare: 0.4,
  /** The cabin, in the model's own space (nose -Z): the door on the left
   *  aft, the line of men standing along the right side facing it. */
  door: [-1.55, -0.45, 4.6],
  cabin: { x: 0.3, y: -1.05, z0: 4.4, dz: -0.62 },
  /** The men sitting (bots drawn in the C-47's own passenger pose,
   *  `C47PassangerSeat`: `Ub_PassengerInHanomag`, full body, turned 90 degrees
   *  to face across the cabin), on two benches along the walls from the door
   *  forward. `x` the bench's distance off the middle; `y` the seat's anchor,
   *  in the model's space (the pose hangs the pelvis 0.7 m under it, onto the
   *  bench); `z0` the first row, `dz` row to row. */
  benches: { x: 0.92, y: 0.12, z0: 3.7, dz: -0.78, yaw: 90 },
  /** The human rides sitting too: his body held this much under his bench
   *  place, which puts his eye at a seated man's (owner, 2026-12-06: "the
   *  player seems to be way taller than the bots sitting"). */
  seatedDrop: 0.55,
  /** The Axis guns' own fire: around a plane over ground the Axis holds, a
   *  salvo every so often, bursts scattered `aim` m about it; a burst hurts a
   *  plane within `radius` m by up to `damage`. */
  flak: { every: [1.6, 3.2], salvo: [2, 4], aim: 55, radius: 22, damage: 75, effect: 'e_FlakBig' },
  /** A round's blast on a plane: up to this, over its radius and a bit. */
  blastDamage: 90,
  /** A direct hit with no priced damage. */
  hitDamage: 6,
  sound: { run: '../_shared/sounds/veaB17run.mp3', gain: 0.55, ref: 60 },
};

const DEG = Math.PI / 180;
const G = 14.73;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = ([a, b]) => rand(a, b);
const HIDDEN = /collision|wheel|gear|propellerstatic|muzzle|tracer|projectile|^e_|^em_|camera|entry|browning/i;

/** The three boxes a round can strike, in the model's space. */
const BOXES = [
  { min: [-1.35, -1.3, -8.3], max: [1.35, 1.9, 12.4] },     // fuselage
  { min: [-16.6, -1.5, -2.6], max: [16.6, 0.3, 2.3] },       // wings, engines
  { min: [-5.2, -0.2, 9.8], max: [5.2, 4.3, 14.4] },         // tail
];
const REACH = 21;

function hiddenPart(obj, root) {
  for (let o = obj; o && o !== root; o = o.parent) {
    const d = o.userData || {};
    if (d.collision || d.effect || d.projectileMesh || d.projectileTrail || HIDDEN.test(o.name || '')) return true;
  }
  return false;
}

/** The model as one geometry per material (bomber-flyover.js's merge), its
 *  materials two-sided so the cabin has walls from inside. */
function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const byMat = new Map();
  root.traverse(o => {
    if (!o.isMesh || !o.geometry || hiddenPart(o, root)) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const groups = Array.isArray(o.material) && g.groups.length ? g.groups : [{ start: 0, count: g.attributes.position.count, materialIndex: 0 }];
    for (const grp of groups) {
      const m = mats[grp.materialIndex ?? 0];
      if (!m) continue;
      let part = g;
      if (groups.length > 1) {
        part = new THREE.BufferGeometry();
        for (const [name, attr] of Object.entries(g.attributes)) {
          const n = attr.itemSize;
          part.setAttribute(name, new THREE.BufferAttribute(attr.array.slice(grp.start * n, (grp.start + grp.count) * n), n));
        }
      }
      part.clearGroups();
      if (!byMat.has(m)) byMat.set(m, []);
      byMat.get(m).push(part);
    }
  });
  const out = [];
  for (const [m, list] of byMat) {
    const geo = mergeGeometries(list, false);
    if (!geo) continue;
    const mat = m.clone();
    mat.lightMap = null; mat.aoMap = null;
    mat.side = THREE.DoubleSide;
    out.push({ geo, mat });
  }
  return out;
}

/** Ray (origin o, unit dir d) against a box, within [0, max]: t or null. */
function rayBox(ox, oy, oz, dx, dy, dz, max, b) {
  let t0 = 0, t1 = max;
  const o = [ox, oy, oz], d = [dx, dy, dz];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < b.min[i] || o[i] > b.max[i]) return null;
      continue;
    }
    let a = (b.min[i] - o[i]) / d[i], c = (b.max[i] - o[i]) / d[i];
    if (a > c) { const s = a; a = c; c = s; }
    if (a > t0) t0 = a;
    if (c < t1) t1 = c;
    if (t0 > t1) return null;
  }
  return t0;
}

/**
 * The airlift. `page`, read live: `scene`, `camera`, `loader`, `modelsBase`
 * (the vanilla tree's), `bust()`, `levelName()`, `groundAt(x, z)`,
 * `canopyAsset()` (foot-body.js's), `surfaceAt(x, y, z)` (the first surface under a point), `effect(name, at, silent)`, `smoke()`
 * (battle-smoke.js), `listener()`, `buffer(rel)`, `master()`,
 * `localPlayer()` (the human's id), `hud` (an element to write the jump
 * light into, optional).
 */
export function createAirlift(page) {
  const query = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
  // Off in a LAN room (`?room=`): the stream is the page's own and random,
  // so no two players would see the same planes (`features/lan-multiplayer`).
  const param = query?.get('airlift') ?? (query?.has('room') ? '0' : null);
  const extrasOn = query?.has('extras') ? query.get('extras') !== '0' : AIRLIFT.extras;
  let on = false, level = null;
  let meshes = null, loading = null;
  let extraMeshes = null, extrasLoading = null;
  let world = null;
  let time = 0, nextVic = 0, idSeq = 0;
  const planes = [];
  const extras = [];
  const pendingHits = [];
  const stats = { vics: 0, planes: 0, jumped: 0, extras: 0, downed: 0, hits: 0, blasts: 0, flak: 0, boarded: 0 };
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3();

  // --- assets ---------------------------------------------------------------

  function modelUrl() {
    const base = page.modelsBase || 'models';
    return `${base}/mods/xpack2/${AIRLIFT.model}.glb${page.bust?.() ?? ''}`;
  }

  function load() {
    if (loading) return loading;
    loading = page.loader.loadAsync(modelUrl()).then(gltf => {
      meshes = mergeByMaterial(gltf.scene).map(({ geo, mat }) => {
        const im = new THREE.InstancedMesh(geo, mat, 64);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.count = 0;
        im.frustumCulled = false;
        im.name = 'airlift-c47';
        return im;
      });
      return meshes;
    }).catch(err => { console.warn('airlift: no C-47 model', err); meshes = []; return null; });
    return loading;
  }

  /** The canopy in its idle pose, baked out of its skin into one geometry,
   *  and a man under it: two instanced draws for every extra. */
  function loadExtras() {
    if (extrasLoading) return extrasLoading;
    extrasLoading = Promise.resolve(page.canopyAsset?.()).then(asset => {
      const group = new THREE.Group();
      let canopy = null;
      if (asset?.scene) {
        const scene = asset.scene;
        const mixer = new THREE.AnimationMixer(scene);
        const clip = (asset.animations ?? []).find(c => c.name === 'idle') ?? asset.animations?.[0];
        if (clip) { mixer.clipAction(clip).play(); mixer.update(0.5); }
        scene.updateMatrixWorld(true);
        const parts = [];
        let material = null;
        scene.traverse(o => {
          if (!o.isSkinnedMesh) return;
          o.skeleton.update();
          const src = o.geometry;
          const n = src.attributes.position.count;
          const pos = new Float32Array(n * 3);
          const v = new THREE.Vector3();
          for (let i = 0; i < n; i++) {
            v.fromBufferAttribute(src.attributes.position, i);
            o.applyBoneTransform(i, v);
            v.applyMatrix4(o.matrixWorld);
            pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
          }
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
          if (src.attributes.uv) g.setAttribute('uv', src.attributes.uv.clone());
          if (src.index) g.setIndex(src.index.clone());
          const ng = g.index ? g.toNonIndexed() : g;
          ng.computeVertexNormals();
          parts.push(ng);
          material ??= (Array.isArray(o.material) ? o.material[0] : o.material);
        });
        mixer.stopAllAction();
        if (parts.length) {
          const geo = mergeGeometries(parts, false);
          const mat = material ? material.clone() : new THREE.MeshLambertMaterial({ color: 0x8a8a70 });
          mat.side = THREE.DoubleSide;
          mat.skinning = false;
          canopy = new THREE.InstancedMesh(geo, mat, AIRLIFT.maxExtras);
        }
      }
      if (!canopy) {
        const geo = new THREE.SphereGeometry(4.2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2.4);
        geo.translate(0, 7.5, 0);
        canopy = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0x9a9680, side: THREE.DoubleSide }), AIRLIFT.maxExtras);
      }
      // The man: a dark capsule, a pack on his back; at the distances he is
      // seen from, a figure under the canopy.
      const bodyGeo = new THREE.CapsuleGeometry(0.28, 1.15, 3, 6);
      bodyGeo.translate(0, 0.85, 0);
      const body = new THREE.InstancedMesh(bodyGeo, new THREE.MeshLambertMaterial({ color: 0x3b3a2c }), AIRLIFT.maxExtras);
      for (const im of [canopy, body]) {
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.count = 0;
        im.frustumCulled = false;
        im.name = 'airlift-extras';
        group.add(im);
      }
      extraMeshes = { group, canopy, body };
      return extraMeshes;
    }).catch(err => { console.warn('airlift: no canopy', err); return null; });
    return extrasLoading;
  }

  // --- sound ------------------------------------------------------------------

  const buffers = new Map();
  function buffer(rel) {
    if (!buffers.has(rel)) buffers.set(rel, Promise.resolve(page.buffer?.(rel)).catch(() => null));
    return buffers.get(rel);
  }
  async function voice() {
    const L = page.listener?.();
    const buf = await buffer(AIRLIFT.sound.run);
    if (!L || !buf || L.context.state === 'closed') return null;
    const ctx = L.context;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    src.playbackRate.value = rand(1.05, 1.18);
    const gain = ctx.createGain(); gain.gain.value = 0;
    const pan = configureDs3dPanner(ctx.createPanner());
    pan.distanceModel = 'inverse';
    pan.refDistance = AIRLIFT.sound.ref; pan.rolloffFactor = 1; pan.maxDistance = 20000;
    src.connect(gain); gain.connect(pan); pan.connect(L.getInput());
    src.start(0, Math.random() * buf.duration);
    return { ctx, src, gain, pan };
  }
  function stopVoice(v) {
    if (!v) return;
    try {
      const t = v.ctx.currentTime;
      v.gain.gain.setTargetAtTime(0, t, 0.3);
      v.src.stop(t + 1.5);
      v.src.onended = () => { for (const n of [v.src, v.gain, v.pan]) { try { n.disconnect(); } catch {} } };
    } catch { /* gone */ }
  }

  /** Effects and smoke, none while the stream is being warmed up. */
  let warming = false;
  const fxEffect = (...args) => (warming ? null : page.effect?.(...args));
  const fxSmoke = () => (warming ? null : page.smoke?.());

  // --- the ground under a plane -----------------------------------------------

  function area() {
    const b = world?.combatArea?.bounds;
    return b && Number.isFinite(b.minX) ? b : null;
  }

  /** The Axis does not hold the ground here: the nearest control point is
   *  not theirs. */
  function friendlyGround(x, z) {
    const flags = world?.flags ?? [];
    let best = null, bd = Infinity;
    for (const f of flags) {
      const p = f.position;
      if (!p || f.vehicle || f.spawns?.length && f.spawns.every(s => s.paratrooper)) continue;
      const d = (p[0] - x) ** 2 + (p[2] - z) ** 2;
      if (d < bd) { bd = d; best = f; }
    }
    return !best || flagSide(best) !== 1;
  }

  /** Green: friendly ground, inside the area, short of its north edge. */
  function greenAt(x, z) {
    const b = area();
    if (!b) return false;
    if (x < b.minX || x > b.maxX || z > b.maxZ || z < b.minZ + AIRLIFT.redMargin) return false;
    return friendlyGround(x, z);
  }

  function nearNorthEdge(z) {
    const b = area();
    return !!b && z < b.minZ + AIRLIFT.eject;
  }

  // --- the stream ----------------------------------------------------------------

  function launchVic() {
    const b = area();
    if (!b) return;
    let lo = Math.max(b.minX + 60, AIRLIFT.lanes[0]), hi = Math.min(b.maxX - 60, AIRLIFT.lanes[1]);
    // About the combat area's middle, a share of its width.
    const mid = (b.minX + b.maxX) / 2, half = (b.maxX - b.minX) * AIRLIFT.laneShare / 2;
    lo = Math.max(lo, mid - half); hi = Math.min(hi, mid + half);
    if (hi < lo) lo = hi = mid;
    const lane = rand(lo, hi);
    // The highest ground along the lane, sampled.
    let top = -Infinity;
    for (let z = b.maxZ; z >= b.minZ; z -= 64) {
      for (const dx of [-30, 0, 30]) {
        const g = page.groundAt?.(lane + dx, z);
        if (Number.isFinite(g) && g > top) top = g;
      }
    }
    if (!Number.isFinite(top)) top = 40;
    const y = top + pick(AIRLIFT.height);
    stats.vics += 1;
    AIRLIFT.vic.forEach(([sx, sy, sz], i) => {
      const plane = {
        id: ++idSeq,
        x: lane + sx + rand(-4, 4),
        y: y + sy + rand(-3, 3),
        z: b.maxZ + AIRLIFT.leadIn + sz + rand(-6, 6),
        vx: 0, vy: 0, vz: -AIRLIFT.speed,
        pitch: 0, roll: 0, yaw: rand(-1.2, 1.2) * DEG,
        prev: null,
        hp: AIRLIFT.hitpoints, dead: false, burning: 0, crashed: false,
        ph: [Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28],
        stick: [], goZ: null, started: false, nextJump: 0, green: false,
        voice: null, flakIn: rand(0.5, 2),
      };
      const n = Math.round(pick(AIRLIFT.stick));
      for (let k = 0; k < n; k++) plane.stick.push({ kind: 'extra' });
      plane.goZ = goPoint(plane, n);
      plane.prev = { x: plane.x, y: plane.y, z: plane.z, pitch: 0, roll: 0, yaw: plane.yaw };
      plane.lead = i === 0;
      planes.push(plane);
      stats.planes += 1;
    });
  }

  /** Where along its line the stick starts: within the first green run, so
   *  the whole stick is out before it ends. */
  function goPoint(plane, men) {
    const b = area();
    let start = null, end = null;
    for (let z = b.maxZ; z >= b.minZ; z -= 20) {
      const g = greenAt(plane.x, z);
      if (g && start === null) start = z;
      if (!g && start !== null) { end = z + 20; break; }
    }
    if (start === null) return b.minZ + AIRLIFT.redMargin;
    if (end === null) end = b.minZ + AIRLIFT.redMargin;
    const need = men * 1.05 * AIRLIFT.speed;
    const room = start - end - need;
    return room > 0 ? start - Math.random() * room : start;
  }

  // --- riders ----------------------------------------------------------------------

  /** The cabin place of the `k`th man still aboard, in the model's space. */
  function cabinPlace(k) {
    const c = AIRLIFT.cabin;
    return [c.x + (k % 2 ? -0.55 : 0), c.y, c.z0 + Math.floor(k / 2) * c.dz * 1.6 + (k % 2) * 0.3];
  }

  /** A rider's bench place, in the model's space: his seat from boarding,
   *  odd ones on the right bench, even ones on the door's (left). Feet on the
   *  floor's line; the seated body hangs off the seat's own anchor. */
  function benchPlace(seat, out = [0, 0, 0]) {
    const b = AIRLIFT.benches, side = seat % 2 ? 1 : -1;
    out[0] = side * b.x; out[1] = AIRLIFT.cabin.y; out[2] = b.z0 + Math.floor(seat / 2) * b.dz;
    return out;
  }

  /** The retail C-47 passenger seat's data (`C47PassangerSeat`), which
   *  `seat-body.js` reads off the anchor. */
  const SEAT_DATA = {
    flags: ['c_SeatShowFullBodySoldier'],
    poseAnimation: { upperBody: 'Ub_PassengerInHanomag', lowerBody: 'Lb_PassengerInHanomag' },
  };

  /** A rider's seat for the bots' seated bodies (`bot-visuals.js`): an anchor
   *  the frame keeps on his bench, made the first time it is asked for. */
  function seatOf(id) {
    if (!on || !world) return null;
    const plane = planeOf(world.players?.get(id));
    if (!plane) return null;
    const entry = plane.stick[riderIndex(plane, id)];
    if (!entry || entry.seat == null || !page.scene) return null;
    if (!entry.seatInfo) {
      const anchor = new THREE.Object3D();
      anchor.name = 'airlift-seat';
      anchor.userData.seat = SEAT_DATA;
      page.scene.add(anchor);
      entry.seatInfo = { seat: { seatObjects: [anchor] }, anchor, rootId: null };
      placeSeat(plane, entry, 1);
    }
    return entry.seatInfo;
  }

  const _bench = [0, 0, 0], _seatQ = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
  /** The anchor on its bench, the plane drawn at `alpha`. */
  function placeSeat(plane, entry, alpha) {
    const anchor = entry.seatInfo?.anchor;
    if (!anchor) return;
    const q = plane.prev ?? plane;
    _p.set(q.x + (plane.x - q.x) * alpha, q.y + (plane.y - q.y) * alpha, q.z + (plane.z - q.z) * alpha);
    _e.set(q.pitch + (plane.pitch - q.pitch) * alpha, q.yaw + (plane.yaw - q.yaw) * alpha, q.roll + (plane.roll - q.roll) * alpha, 'YXZ');
    _q.setFromEuler(_e);
    benchPlace(entry.seat, _bench);
    _bench[1] = AIRLIFT.benches.y;
    anchor.position.set(_bench[0], _bench[1], _bench[2]).applyQuaternion(_q).add(_p);
    const side = entry.seat % 2 ? 1 : -1;
    _seatQ.setFromAxisAngle(_up, side * AIRLIFT.benches.yaw * DEG);
    anchor.quaternion.copy(_q).multiply(_seatQ);
    anchor.updateMatrixWorld(true);
  }

  function dropSeat(entry) {
    const anchor = entry?.seatInfo?.anchor;
    if (anchor) anchor.parent?.remove(anchor);
    if (entry) entry.seatInfo = null;
  }

  function planeQuat(p, out) {
    _e.set(p.pitch, p.yaw, p.roll, 'YXZ');
    return out.setFromEuler(_e);
  }

  /** A point of the model's space, in the world. */
  function toWorld(p, local, out) {
    planeQuat(p, _q);
    out.set(local[0], local[1], local[2]).applyQuaternion(_q);
    out.x += p.x; out.y += p.y; out.z += p.z;
    return out;
  }

  function riderIndex(plane, playerId) {
    return plane.stick.findIndex(s => s.kind === 'player' && s.id === playerId);
  }

  /** Planes a man can still board: flying, before their go point, with an
   *  extra's place to give him. Those over the map or about to be first. */
  function boardable() {
    const b = area();
    if (!b) return [];
    const ok = planes.filter(p => !p.dead && !p.started && p.z > p.goZ + 6 * AIRLIFT.speed
      && p.stick.some(s => s.kind === 'extra'));
    const over = ok.filter(p => p.z <= b.maxZ + 150);
    return over.length ? over : ok;
  }

  function board(player) {
    if (!on || !world || !meshes?.length) return false;
    const options = boardable();
    if (!options.length) return false;
    const plane = options[(Math.random() * options.length) | 0];
    const extraAt = [];
    plane.stick.forEach((s, k) => { if (s.kind === 'extra') extraAt.push(k); });
    const k = extraAt[(Math.random() * extraAt.length) | 0];
    plane.stick[k] = { kind: 'player', id: player.id, seat: k };
    player.ride = { plane: plane.id };
    player.autoChute = false;
    const soldier = player.soldier;
    const at = toWorld(plane, benchPlace(k), _v);
    // Facing the door, not the wall (owner, 2026-12-06: "start with the
    // camera pointing toward the opening").
    const door = toWorld(plane, AIRLIFT.door, new THREE.Vector3());
    const yaw = Math.atan2(door.x - at.x, door.z - at.z);
    soldier.bailOut(at.x, at.y, at.z, yaw, 0, 0, 0);
    stats.boarded += 1;
    return true;
  }

  function planeOf(player) {
    const id = player?.ride?.plane;
    return id == null ? null : planes.find(p => p.id === id) ?? null;
  }

  /** Keep a rider in his place (world-soldier-tick.js), each tick. */
  function hold(player) {
    const plane = planeOf(player);
    if (!plane) { player.ride = null; return false; }
    const k = riderIndex(plane, player.id);
    if (k < 0) { player.ride = null; return false; }
    const soldier = player.soldier;
    const seat = plane.stick[k].seat;
    const at = toWorld(plane, seat == null ? cabinPlace(k) : benchPlace(seat), _v);
    // The human: sitting, and his weapon put away until he is out of the door
    // ("no weapons drawn"). The bots are drawn seated by their anchors.
    if (player.id === page.localPlayer?.()) {
      if (seat != null) at.y -= AIRLIFT.seatedDrop;
      if (!page.holstered?.()) page.holster?.();
    }
    const yaw = soldier.yaw;
    soldier.body.place(at.x, at.y, at.z, yaw);
    soldier.body.body.setVelocity(plane.vx, plane.vy, plane.vz);
    soldier.body.grounded = true;
    return true;
  }

  function jumpOut(plane, entry, push = 2.5) {
    const door = toWorld(plane, AIRLIFT.door, new THREE.Vector3());
    planeQuat(plane, _q);
    const left = new THREE.Vector3(-1, 0, 0).applyQuaternion(_q);
    const vx = plane.vx + left.x * push, vy = plane.vy - 0.5, vz = plane.vz + left.z * push;
    stats.jumped += 1;
    if (entry.kind === 'player') {
      dropSeat(entry);
      const player = world?.players?.get(entry.id);
      if (!player?.soldier || player.ride?.plane !== plane.id) return;
      player.ride = null;
      player.autoChute = true;
      if (player.id === page.localPlayer?.()) page.drawWeapon?.();
      player.soldier.bailOut(door.x, door.y, door.z, player.soldier.yaw, vx, vy, vz);
      return;
    }
    if (!extrasOn || extras.length >= AIRLIFT.maxExtras) return;
    extras.push({
      x: door.x, y: door.y, z: door.z, vx, vy, vz, t: 0, open: 0, landed: -1,
      ground: page.groundAt?.(door.x, door.z) ?? 0, groundAge: 0,
      yaw: Math.random() * 6.28, sway: Math.random() * 6.28,
      wind: [rand(-0.6, 0.6), rand(-0.6, 0.6)],
    });
    stats.extras += 1;
  }

  /** The human jumps now, if he rides a plane whose light is green (E). */
  function jumpEarly(playerId) {
    const player = world?.players?.get(playerId);
    const plane = planeOf(player);
    if (!plane) return false;
    if (!plane.green && !plane.dead) return true;   // held: the key is his, the door is not
    const k = riderIndex(plane, playerId);
    if (k < 0) return false;
    const [entry] = plane.stick.splice(k, 1);
    jumpOut(plane, entry);
    return true;
  }

  function release(player) {
    const plane = planeOf(player);
    if (plane) {
      const k = riderIndex(plane, player.id);
      if (k >= 0) { dropSeat(plane.stick[k]); plane.stick[k] = { kind: 'extra' }; }
    }
    if (player) {
      if (player.ride && player.id === page.localPlayer?.()) page.drawWeapon?.();
      player.ride = null; player.autoChute = false;
    }
  }

  // --- damage ------------------------------------------------------------------------

  function hurt(plane, hp) {
    if (plane.dead || !(hp > 0)) return;
    plane.hp -= hp;
    if (plane.hp <= 0) down(plane);
  }

  function down(plane) {
    plane.dead = true;
    plane.burning = 0;
    stats.downed += 1;
    // Out of the door as fast as they can.
    plane.nextJump = time + 0.3;
    plane.started = true;
    fxEffect('e_ExplGas', [plane.x + 6, plane.y, plane.z], false);
  }

  function crash(plane) {
    plane.crashed = true;
    fxEffect('e_ExplGas', [plane.x, plane.y, plane.z], false);
    fxEffect('e_ExplGas', [plane.x + 8, plane.y + 1, plane.z + 4], false);
    fxSmoke()?.hull?.([plane.x, plane.y, plane.z], 0.25);
    // Whoever is still aboard dies with her.
    for (const s of plane.stick) {
      if (s.kind !== 'player') continue;
      const player = world?.players?.get(s.id);
      if (!player || player.ride?.plane !== plane.id) continue;
      player.ride = null;
      const armor = player.armor ?? world?.armorOf?.(s.id);
      armor?.applyDamage?.(10000);
    }
    plane.stick.length = 0;
  }

  /** The plane a round's segment strikes first, within `max`: a hit the
   *  round stops on, priced in `onImpact`. */
  function roundCast(ox, oy, oz, dx, dy, dz, max) {
    if (!on || !planes.length) return null;
    let best = null, bt = max;
    for (const p of planes) {
      if (p.crashed) continue;
      const cx = p.x - ox, cy = p.y - oy, cz = p.z - oz;
      const along = cx * dx + cy * dy + cz * dz;
      if (along < -REACH || along > bt + REACH) continue;
      if (cx * cx + cy * cy + cz * cz - along * along > REACH * REACH) continue;
      // Into the plane's space (its yaw and attitude are a few degrees: the
      // boxes are taken level, along its line). A round that starts inside
      // her (a rider's own shot from the cabin) goes out through her skin.
      const lx = ox - p.x, ly = oy - p.y, lz = oz - p.z;
      if (BOXES.some(b => lx >= b.min[0] && lx <= b.max[0] && ly >= b.min[1] && ly <= b.max[1] && lz >= b.min[2] && lz <= b.max[2])) continue;
      for (const box of BOXES) {
        const t = rayBox(ox - p.x, oy - p.y, oz - p.z, dx, dy, dz, bt, box);
        if (t !== null && t < bt) { bt = t; best = p; }
      }
    }
    if (!best) return null;
    const x = ox + dx * bt, y = oy + dy * bt, z = oz + dz * bt;
    pendingHits.push({ plane: best, x, y, z, at: time });
    if (pendingHits.length > 64) pendingHits.shift();
    return { t: bt, x, y, z, nx: -dx, ny: -dy, nz: -dz, material: 60, kind: 'object', owner: -1, triangle: -1 };
  }

  /** Every round that stops (`guns.onImpact`): a direct hit on a plane, and
   *  any blast near one. */
  function onImpact(record) {
    if (!on || !record) return;
    const p = record.point;
    if (p && record.kind === 'object') {
      for (let i = pendingHits.length - 1; i >= 0; i--) {
        const h = pendingHits[i];
        if (Math.abs(h.x - p[0]) < 0.05 && Math.abs(h.y - p[1]) < 0.05 && Math.abs(h.z - p[2]) < 0.05) {
          pendingHits.splice(i, 1);
          const dmg = Number.isFinite(record.damage) && record.damage > 0 ? record.damage : AIRLIFT.hitDamage;
          hurt(h.plane, dmg);
          stats.hits += 1;
          break;
        }
      }
    }
    if (record.splashRadius > 0) blast(record.splashPoint ?? p, record.splashRadius);
  }

  function blast(at, radius, damage = AIRLIFT.blastDamage) {
    if (!at) return;
    const x = at[0] ?? at.x, y = at[1] ?? at.y, z = at[2] ?? at.z;
    const reach = radius * 1.5 + 6;
    for (const p of planes) {
      if (p.crashed) continue;
      const d = Math.hypot(p.x - x, p.y - y, p.z - z) - 5;
      if (d > reach) continue;
      hurt(p, damage * Math.min(1, 1 - Math.max(0, d) / reach));
      stats.blasts += 1;
    }
  }

  /** The flying planes, for a proximity fuse (`guns.nearObjects`). */
  function nearObjects(x, y, z, r, out) {
    if (!on) return out;
    for (const p of planes) {
      if (p.dead) continue;
      if (Math.abs(p.x - x) > r + 16 || Math.abs(p.y - y) > r + 16 || Math.abs(p.z - z) > r + 16) continue;
      out.push({ x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, mass: 25000, owner: null, airlift: p.id });
    }
    return out;
  }

  // --- the Axis guns' own fire ---------------------------------------------------------

  const queued = [];
  function flakTick(dt) {
    const F = AIRLIFT.flak;
    for (let i = queued.length - 1; i >= 0; i--) {
      queued[i].in -= dt;
      if (queued[i].in > 0) continue;
      const at = queued[i].at;
      queued.splice(i, 1);
      fxEffect(F.effect, at, true);
      fxSmoke()?.flak?.(at);
      blast(at, F.radius / 1.5 - 4, F.damage);
      stats.flak += 1;
    }
    for (const p of planes) {
      if (p.dead) continue;
      const b = area();
      if (!b || p.z > b.maxZ + 200 || friendlyGround(p.x, p.z)) continue;
      p.flakIn -= dt;
      if (p.flakIn > 0) continue;
      p.flakIn = pick(F.every);
      const n = Math.round(pick(F.salvo));
      for (let i = 0; i < n; i++) {
        // Led along her course, a little behind more often than ahead.
        const lead = rand(-60, 90);
        queued.push({
          at: [p.x + rand(-F.aim, F.aim), p.y + rand(-F.aim * 0.6, F.aim * 0.5), p.z + p.vz * 0.4 - lead * 0.3 + rand(-F.aim, F.aim)],
          in: rand(0, 0.8),
        });
      }
    }
  }

  // --- the world's tick ---------------------------------------------------------------

  function tick(w, dt) {
    world = w;
    const name = page.levelName?.() ?? '';
    if (name !== level) { level = name; clear(); on = param === '1' || (param !== '0' && AIRLIFT.levels.test(name)); }
    if (!on || !area()) return;
    if (!meshes) { load(); return; }
    if (!meshes.length) return;
    if (!extraMeshes && extrasOn) loadExtras();
    // The first tick on a level: the stream as it would stand a minute in,
    // so the sky is full from the start.
    if (time === 0) {
      warming = true;
      try { for (let k = 0; k < 300; k++) step(0.2); } finally { warming = false; }
    }
    step(dt);
  }

  function step(dt) {
    const b = area();
    time += dt;
    if (time >= nextVic) {
      launchVic();
      nextVic = time + pick(AIRLIFT.every);
    }
    for (let i = planes.length - 1; i >= 0; i--) {
      const p = planes[i];
      p.prev.x = p.x; p.prev.y = p.y; p.prev.z = p.z;
      p.prev.pitch = p.pitch; p.prev.roll = p.roll; p.prev.yaw = p.yaw;
      if (!p.dead) {
        // A gentle bob and roll about her line.
        const bob = 0.25 * Math.sin(time * 0.5 + p.ph[0]);
        p.vy = bob;
        p.roll = 1.5 * DEG * Math.sin(time * 0.31 + p.ph[1]);
        p.pitch = 0.6 * DEG * Math.sin(time * 0.43 + p.ph[2]);
      } else {
        // Burning, a wing down, the nose dropping, falling faster.
        p.burning += dt;
        p.vy -= G * 0.55 * dt;
        p.vz *= Math.exp(-0.05 * dt);
        p.roll = Math.min(55 * DEG, p.roll + 18 * DEG * dt);
        p.pitch = Math.max(-40 * DEG, p.pitch - 9 * DEG * dt);
        p.vx += Math.sin(p.roll) * 6 * dt;
        fxSmoke()?.hull?.([p.x + rand(-2, 2), p.y, p.z + 3], 0.2);
      }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.dead && !p.crashed) {
        const g = page.groundAt?.(p.x, p.z);
        if (Number.isFinite(g) && p.y <= g + 1.5) crash(p);
      }
      // The jump light and the stick.
      p.green = !p.dead && greenAt(p.x, p.z);
      if (!p.dead && !p.started && p.z <= p.goZ && p.green) { p.started = true; p.nextJump = time; }
      if (p.stick.length && !p.crashed) {
        const forced = nearNorthEdge(p.z);
        const highEnough = !p.dead || p.y - (page.groundAt?.(p.x, p.z) ?? 0) > 60;
        const go = p.dead ? highEnough : (p.started && p.green) || forced;
        // Extras off: the empty places ahead of the next real man are no
        // one, gone at once.
        if (!extrasOn && go) while (p.stick.length && p.stick[0].kind === 'extra') p.stick.shift();
        if (go && time >= p.nextJump && p.stick.length) {
          const entry = p.stick.shift();
          jumpOut(p, entry, p.dead ? 4 : 2.5);
          p.nextJump = time + (p.dead || forced ? AIRLIFT.hurry : pick(AIRLIFT.spacing));
        }
      }
      // Gone past the north edge, or down and burnt out.
      // A crashed one is gone in her own explosion's fire.
      if ((!p.dead && p.z < b.minZ - AIRLIFT.leadOut) || p.crashed || p.y < -200) {
        for (const s of p.stick) if (s.kind === 'player') release(world.players.get(s.id));
        for (const s of p.stick) dropSeat(s);
        p.done = true;
        stopVoice(p.voice);
        planes.splice(i, 1);
      }
    }
    flakTick(dt);
    stepExtras(dt);
  }

  function stepExtras(dt) {
    for (let i = extras.length - 1; i >= 0; i--) {
      const e = extras[i];
      e.t += dt;
      if (e.landed >= 0) {
        e.landed += dt;
        if (e.landed > 3) extras.splice(i, 1);
        continue;
      }
      if (e.t >= AIRLIFT.chuteAfter) e.open = Math.min(1, e.open + dt / 1.2);
      if (e.open > 0) {
        // Under the canopy: down to about 9.5 m/s, the way he was going
        // bled off into the wind's drift.
        const k = 1 - Math.exp(-dt * (0.5 + 2.0 * e.open));
        e.vy += (-9.5 - e.vy) * k;
        e.vx += (e.wind[0] - e.vx) * k * 0.8;
        e.vz += (e.wind[1] - e.vz) * k * 0.8;
      } else {
        e.vy -= G * dt;
        const k = Math.exp(-0.9 * dt);
        e.vx *= k; e.vz *= k;
      }
      e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt;
      e.groundAge += dt;
      if (e.groundAge > 0.5) {
        e.groundAge = 0;
        // Near the ground, the first surface under him (a roof, a bridge),
        // else the terrain.
        const g = e.y - e.ground < 40 ? page.surfaceAt?.(e.x, e.y + 1, e.z) ?? page.groundAt?.(e.x, e.z)
          : page.groundAt?.(e.x, e.z);
        if (Number.isFinite(g)) e.ground = g;
      }
      if (e.y <= e.ground) { e.y = e.ground; e.landed = 0; }
    }
  }

  // --- drawing (each frame, at the world's alpha) -------------------------------

  function frame(dt, alpha = 1) {
    if (!page.scene) return;
    if (!on || !meshes?.length) { hide(); return; }
    for (const im of meshes) if (im.parent !== page.scene) page.scene.add(im);
    let k = 0;
    const cam = page.camera?.position;
    for (const p of planes) {
      if (k >= 64) break;
      const q = p.prev;
      _p.set(q.x + (p.x - q.x) * alpha, q.y + (p.y - q.y) * alpha, q.z + (p.z - q.z) * alpha);
      _e.set(q.pitch + (p.pitch - q.pitch) * alpha, q.yaw + (p.yaw - q.yaw) * alpha, q.roll + (p.roll - q.roll) * alpha, 'YXZ');
      _q.setFromEuler(_e);
      _m.compose(_p, _q, _s);
      for (const im of meshes) im.setMatrixAt(k, _m);
      k++;
      for (const s of p.stick) if (s.seatInfo) placeSeat(p, s, alpha);
      if (p.lead && !p.voiceAsked && !p.crashed) {
        p.voiceAsked = true;
        voice().then(v => { if (v) { if (p.done) stopVoice(v); else p.voice = v; } });
      }
      if (p.voice && cam) {
        const v = p.voice, now = v.ctx.currentTime;
        v.pan.positionX.setTargetAtTime(_p.x, now, 0.05);
        v.pan.positionY.setTargetAtTime(_p.y, now, 0.05);
        v.pan.positionZ.setTargetAtTime(_p.z, now, 0.05);
        const g = AIRLIFT.sound.gain * (page.master?.() ?? 1) * (p.crashed ? 0 : 1);
        v.gain.gain.setTargetAtTime(g, now, 0.3);
      }
    }
    for (const im of meshes) { im.count = k; im.instanceMatrix.needsUpdate = true; }
    drawExtras(alpha);
    jumpLight();
  }

  function drawExtras() {
    if (!extraMeshes) return;
    if (extraMeshes.group.parent !== page.scene) page.scene.add(extraMeshes.group);
    let n = 0;
    for (const e of extras) {
      if (n >= AIRLIFT.maxExtras) break;
      // The man: upright under a canopy, tumbling a little before it.
      const tumble = e.open > 0 ? 0 : Math.min(1, e.t) * 1.2;
      _e.set(tumble * 0.6 + Math.sin(e.sway + e.t * 1.3) * 0.08 * e.open, e.yaw, Math.sin(e.sway + e.t * 0.9) * 0.1 * e.open, 'YXZ');
      _q.setFromEuler(_e);
      _p.set(e.x, e.y, e.z);
      // Down, he crouches and is gone into the cover around him.
      const down = e.landed >= 0 ? Math.min(1, e.landed / 3) : 0;
      _s.set(1, Math.max(0.001, 1 - 0.45 * Math.min(1, e.landed * 3) - 0.55 * down), 1);
      _m.compose(_p, _q, _s);
      extraMeshes.body.setMatrixAt(n, _m);
      // The canopy over him: opening out from a streamer, and collapsing
      // onto the ground once he is down.
      const open = e.open;
      // Down, it folds away over a second and a half: no cloth left lying.
      const fold = e.landed >= 0 ? Math.max(0, 1 - e.landed / 1.5) : 1;
      const w = open > 0 ? (0.15 + 0.85 * Math.min(1, open * 1.3)) * fold : 0;
      const h = open > 0 ? (0.4 + 0.6 * open) * fold * fold : 0;
      _s.set(Math.max(0.001, w), Math.max(0.001, h), Math.max(0.001, w));
      _p.set(e.x, e.y + 1.3, e.z);
      _m.compose(_p, _q, _s);
      extraMeshes.canopy.setMatrixAt(n, _m);
      _s.set(1, 1, 1);
      n++;
    }
    for (const im of [extraMeshes.canopy, extraMeshes.body]) { im.count = n; im.instanceMatrix.needsUpdate = true; }
  }

  /** The cabin's jump light for the human, in the page's HUD line. */
  let lightText = '';
  function jumpLight() {
    const el = page.hud?.();
    if (!el) return;
    const id = page.localPlayer?.();
    const player = id != null ? world?.players?.get(id) : null;
    const plane = planeOf(player);
    let text = '';
    let cls = '';
    if (plane) {
      const at = riderIndex(plane, id);
      // Extras off, only the real men ahead count.
      const k = extrasOn || at < 0 ? at : plane.stick.slice(0, at).filter(s => s.kind === 'player').length;
      if (plane.dead) { text = 'WE ARE HIT - GET OUT'; cls = 'red'; }
      else if (plane.green) {
        text = plane.started ? `GREEN LIGHT - GO - ${k <= 0 ? 'you are next' : `${k} ahead of you`} - E jumps now` : 'GREEN LIGHT - stand in the door - E jumps now';
        cls = 'green';
      } else {
        text = `RED LIGHT - hold - ${k < 0 ? '' : `place ${k + 1} in the stick`}`;
        cls = 'red';
      }
    }
    if (text !== lightText) {
      lightText = text;
      el.textContent = text;
      el.dataset.light = cls;
      el.style.display = text ? 'block' : 'none';
    }
  }

  function hide() {
    if (meshes) for (const im of meshes) im.count = 0;
    if (extraMeshes) { extraMeshes.canopy.count = 0; extraMeshes.body.count = 0; }
  }

  function clear() {
    for (const p of planes) { p.done = true; stopVoice(p.voice); for (const s of p.stick) dropSeat(s); }
    if (world) for (const p of planes) for (const s of p.stick) if (s.kind === 'player') release(world.players.get(s.id));
    planes.length = 0;
    extras.length = 0;
    queued.length = 0;
    pendingHits.length = 0;
    time = 0; nextVic = 0;
    hide();
  }

  return {
    tick, frame, board, hold, release, jumpEarly, seatOf, roundCast, onImpact, blast, nearObjects,
    get active() { return on && !!meshes?.length; },
    /** A bot's spawn: does this one board a plane (a share of the Allies)? */
    takesBot(player) { return on && !!meshes?.length && player?.team === 2 && Math.random() < AIRLIFT.botShare && boardable().length > 0; },
    riding(id) { return !!planeOf(world?.players?.get(id)); },
    /** For checks (`?shots`). */
    get stats() {
      const b = area();
      return {
        ...stats, launched: stats.planes, on, loaded: !!meshes?.length, time: +time.toFixed(1), extrasAir: extras.length,
        overMap: b ? planes.filter(p => !p.dead && p.z <= b.maxZ && p.z >= b.minZ).length : 0,
        planes: planes.map(p => ({ id: p.id, x: Math.round(p.x), y: Math.round(p.y), z: Math.round(p.z), hp: Math.round(p.hp),
          dead: p.dead, green: p.green, started: p.started, goZ: Math.round(p.goZ), aboard: p.stick.length,
          players: p.stick.filter(s => s.kind === 'player').map(s => s.id) })),
      };
    },
    planes,
    hurt(id, hp) { const p = planes.find(q => q.id === id); if (p) hurt(p, hp); return !!p; },
  };
}
