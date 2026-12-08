// Local mod: tracer rounds for hand weapons (features/combat-light).
//
// Retail BF1942 draws a tracer only where a gun's `fireArms.tracer` asks for
// one (vehicle and emplaced guns, `projectile-flight.js`); a soldier's rifle,
// SMG or machine gun fires unseen, and the page's bots fire hitscan rounds
// nothing draws. The owner asked to see them fly: every `TRACERS.mg`th round
// of a machine gun, every `smg`th of an SMG or assault rifle, every round of
// a bolt or semi-automatic rifle. A streak from the muzzle to where the round
// stopped (a body, the ground, a wall, else its range), flown at
// `speedScale` of its muzzle speed so the eye can follow it, glowing past 1
// so the bloom (post-fx.js) takes it. Cosmetic only: the round's own flight
// and damage are what they were.
//
// One instanced draw for every streak on the page.

import * as THREE from './vendor/three.module.js';
import { materialFamily } from './collision-materials.js';
import { streakColour } from './tracer-tint.js';

export const TRACERS = {
  /** Every nth round is a tracer, by kind of weapon (0: none). */
  mg: 3, smg: 2, rifle: 1, pistol: 0,
  /** The carried MG 42: the stationary gun's interval. */
  mg42: 2,
  /** Drawn speed as a share of the muzzle speed, and its floor (m/s). */
  speedScale: 0.55, minSpeed: 260, defaultSpeed: 750,
  /** The streak: length (m), core width (m), and its floor in pixels. */
  length: 6, width: 0.045, minPixels: 1.6,
  /** Farthest a streak flies (m), and how many fly at once. */
  range: 600, max: 1024,
  /** Where a streak starts ahead of the eye (m): the muzzle, roughly. */
  muzzleAhead: 1.1,
};

const NONE = /knife|bayonet|grenade|medpack|medikit|wrench|bazooka|panzers?c?hreck|piat|mortar|binoc|tnt|mine|satchel|detonator|explosive|flame|molotov|smoke|kit$/i;
const MG = /^(mg\d|mg$|dp($|28)|bar|bren|browning|m1919|m1917|type ?9[69]|lewis|fg42|breda|madsen|vickers|maxim|chauchat|zb26|m60|m249)/i;
const RIFLE = /k98|kar|no4|enfield|mosin|garand|gewehr|g43|svt|springfield|arisaka|carbine|m1a1|sniper|ptrs|lee|mas36|mannlicher|m1903|type ?38|type ?99rifle/i;
const PISTOL = /colt|walther|p38|luger|tt33|nambu|webley|pistol|revolver|m1911/i;

/** Whether `name` is a gun at all (not a pack, a knife, a charge...). */
export function isFirearm(name) { const n = String(name ?? ''); return !!n && !NONE.test(n); }

/** The kind of gun `name` is: 'mg', 'rifle', 'pistol', 'smg', or null (not a gun). */
export function weaponKind(name) {
  const n = String(name ?? '');
  if (!n || NONE.test(n)) return null;
  if (MG.test(n)) return 'mg';
  if (RIFLE.test(n)) return 'rifle';
  if (PISTOL.test(n)) return 'pistol';
  return 'smg';
}

/** Every how many rounds `name` fires a tracer (0: never). */
export function tracerEvery(name) {
  const n = String(name ?? '');
  if (!n || NONE.test(n)) return 0;
  // Local mod: every sniper round a tracer (the owner: "always add a tracer to
  // the sniper class, think it's cool to see the bullet traveling far").
  if (/sniper/i.test(n)) return 1;
  // Local mod: the carried MG 42 lights every second round, as the
  // stationary one's `fireArms.tracer.interval 2` does (the owner,
  // 2026-11-29: "Make sure the new handheld mg-42 have tracers like the
  // stationary mg42").
  if (/^mg42lmg$/i.test(n)) return TRACERS.mg42;
  if (MG.test(n)) return TRACERS.mg;
  if (RIFLE.test(n)) return TRACERS.rifle;
  if (PISTOL.test(n)) return TRACERS.pistol;
  return TRACERS.smg;
}

/**
 * The chance a round glances off a surface it struck: none head-on, the most
 * at a shallow angle (the owner: "the sloper the angle the higher the
 * chance"). `cos` is |dir . normal| (1 square on, 0 skimming); `family` the
 * surface's (collision-materials.js `materialFamily`, 'ground' for terrain).
 */
export const RICOCHET = { armour: 0.9, metal: 0.85, ground: 0.75, stone: 0.6, wood: 0.2, water: 0.45, square: 0.75 };
/** Local mod: a round skips off water only when it skims it (the owner,
 *  2026-11-29: "Make all tracers bounce on water on certain degrees, make
 *  them shoot off at slightly random directions"): under `maxDeg` from the
 *  surface, likeliest the flatter it comes in, none at `maxDeg` or steeper (a
 *  rifle round's skip angle is a few degrees; past ten it goes in). It leaves
 *  scattered `scatter` across its way and low over the water (`lift`). */
export const WATER_SKIP = { maxDeg: 10, chance: 0.9, scatter: 0.6, lift: 0.05 };
export function ricochetChance(cos, family) {
  if (family === 'water') {
    // `cos` against the surface's normal is the sine of the grazing angle.
    const lim = Math.sin(WATER_SKIP.maxDeg * Math.PI / 180);
    const s = Math.abs(cos);
    return s >= lim ? 0 : WATER_SKIP.chance * Math.pow(1 - s / lim, 0.8);
  }
  const f = RICOCHET[family] ?? RICOCHET.stone;
  const k = Math.max(0, Math.min(1, (RICOCHET.square - Math.abs(cos)) / (RICOCHET.square - 0.1)));
  return f * Math.pow(k, 1.4);
}
/** The family of what a collider hit `h` met. */
export function familyOfHit(h) {
  if (!h) return null;
  return h.kind === 'terrain' ? 'ground' : materialFamily(h.material);
}

let current = null;
/** The page's tracers, for modules that fire without a page bag. */
export function setTracers(t) { current = t; }
/** A round left `shooter`'s `weapon` (see `createTracers` `shot`). */
export function tracerShot(...args) { return current?.shot(...args) ?? false; }

function streakTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 16;
  const g = c.getContext('2d');
  const img = g.createImageData(128, 16);
  for (let x = 0; x < 128; x++) {
    const u = x / 127;
    // Faint tail, bright head, a rounded tip.
    const along = u < 0.92 ? Math.pow(u / 0.92, 1.6) : 1 - (u - 0.92) / 0.08 * 0.6;
    for (let y = 0; y < 16; y++) {
      const v = (y - 7.5) / 7.5;
      const across = Math.exp(-v * v * 4.5);
      const a = Math.max(0, Math.min(1, along * across));
      const core = Math.exp(-v * v * 18) * along;
      const i = (y * 128 + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = Math.round(150 + 105 * core);
      img.data[i + 2] = Math.round(60 + 170 * core);
      img.data[i + 3] = Math.round(a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The page's tracers. `page`: `scene`, `camera`, `world` (its `collider`),
 * read live. `shot(shooter, weapon, origin, dir, dist, speed)` on every round
 * (it counts them and draws the ones that are tracers), `tick(dt)` a frame.
 */
export function createTracers(page) {
  const counts = new Map();
  const live = [];   // { o: Vector3, d: Vector3, end, s, speed }
  let mesh = null;
  const _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
  const _head = new THREE.Vector3(), _tail = new THREE.Vector3(), _mid = new THREE.Vector3(), _toCam = new THREE.Vector3();

  function build() {
    if (mesh) return;
    const mat = new THREE.MeshBasicMaterial({
      map: streakTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      // Past 1: the half-float chain's bloom takes it (post-fx.js).
      // Local mod (tracer-tint.js): orange-red, as the game's own streak now is.
      color: new THREE.Color(...streakColour()), fog: false, side: THREE.DoubleSide,
    });
    mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, TRACERS.max);
    mesh.name = 'tracers';
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.renderOrder = 2;
  }
  function attach() {
    if (!page.scene) return false;
    build();
    if (mesh.parent !== page.scene) page.scene.add(mesh);
    return true;
  }
  /** What the world puts in the way along `d` from `o`, within `far`:
   *  `{ t, normal, family }`, or null. */
  function reach(o, d, far = TRACERS.range) {
    const c = page.world?.collider;
    const h = c?.cast ? c.cast(o.x, o.y, o.z, d.x, d.y, d.z, far, -1) : null;
    return h ? { t: h.t, normal: new THREE.Vector3(h.nx ?? 0, h.ny ?? 1, h.nz ?? 0), family: familyOfHit(h) } : null;
  }
  /** A streak glancing off where `t` struck, if the angle and the surface
   *  let it, slower and a little scattered; it may glance again. */
  function bounce(t, point) {
    const n = t.hit?.normal;
    if (!n || (t.depth ?? 0) >= 2) return;
    const cos = t.d.dot(n);
    if (Math.random() >= ricochetChance(cos, t.hit.family)) return;
    const r = t.d.clone().addScaledVector(n, -2 * cos);
    if (t.hit.family === 'water') {
      // Off water: scattered across its way, and low (WATER_SKIP).
      r.x += (Math.random() - 0.5) * WATER_SKIP.scatter; r.y += Math.random() * WATER_SKIP.lift;
      r.z += (Math.random() - 0.5) * WATER_SKIP.scatter;
    } else {
      r.x += (Math.random() - 0.5) * 0.25; r.y += Math.random() * 0.12; r.z += (Math.random() - 0.5) * 0.25;
    }
    r.normalize();
    add(point.clone().addScaledVector(n, 0.03), r, 8 + Math.random() * 45, t.speed * (0.45 + Math.random() * 0.2),
        t.length * 0.8, { depth: (t.depth ?? 0) + 1, bounces: true, width: t.width });
  }
  /** One streak from `o` along unit `d`, `len` m at most (the world may stop
   *  it sooner). `onArrive(point, hit)` when its head gets there. */
  function add(o, d, len, speed, length, { start = 0, onArrive = null, bounces = false, depth = 0, width = null, hit = undefined } = {}) {
    if (!attach()) return null;
    if (live.length >= TRACERS.max) live.shift();
    const h = hit === undefined ? reach(o, d, len) : hit;
    const end = h && h.t < len ? h.t : len;
    const t = { o, d, end, s: Math.min(start, end), start: Math.min(start, end), speed, length,
                hit: h && h.t <= end + 1e-3 ? h : null, onArrive, bounces, depth, width, arrived: false };
    live.push(t);
    return t;
  }

  return {
    /** Local mod: the streak mesh built now, for the warm-up to compile. */
    prewarm() { return attach() ? [mesh] : []; },
    /**
     * A round left `shooter`'s `weapon` from `origin` [x, y, z] (the eye) along
     * `dir`; `dist` where it stopped when the caller knows (a body), else the
     * world is asked; `speed` its muzzle speed (m/s). True when it was a tracer.
     */
    shot(shooter, weapon, origin, dir, dist = null, speed = null, { bounce: canBounce = true } = {}) {
      const every = tracerEvery(weapon);
      if (!every || !origin || !dir) return false;
      const key = `${shooter}|${weapon}`;
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      if (n % every !== 0) return false;
      const o = new THREE.Vector3(origin[0], origin[1], origin[2]);
      const d = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
      const world = reach(o, d);
      // A body stops it short of the world: no glance off a man.
      const body = Number.isFinite(dist) && dist > 0 && (!world || dist < world.t - 0.05);
      const v = Math.max(TRACERS.minSpeed, (speed > 0 ? speed : TRACERS.defaultSpeed) * TRACERS.speedScale);
      return !!add(o, d, body ? dist : (world?.t ?? TRACERS.range), v, TRACERS.length,
        { start: TRACERS.muzzleAhead, bounces: canBounce && !body, hit: body ? null : world });
    },
    /** A streak with no shot behind it (a ricochet off `o` along `dir`,
     *  `len` m at `speed` m/s, `length` m long). */
    streak(o, dir, len, speed = 300, length = 3, opts = {}) {
      const d = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
      return !!add(new THREE.Vector3(o[0], o[1], o[2]), d, len, speed, length, opts);
    },
    /**
     * Local mod (ballistics.js): whether the next round of `shooter`'s
     * `weapon` is a tracer, by the same count `shot` keeps.
     */
    pick(shooter, weapon) {
      const every = tracerEvery(weapon);
      if (!every) return false;
      const key = `${shooter}|${weapon}`;
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return n % every === 0;
    },
    /**
     * A streak riding a round that is really flying (ballistics.js): `move`
     * it to the round's head and heading each frame, `end` it where the round
     * stopped. Returns the handle, or null.
     */
    follow() {
      if (!attach()) return null;
      if (live.length >= TRACERS.max) live.shift();
      const t = { follow: true, head: new THREE.Vector3(), d: new THREE.Vector3(0, 0, 1), flown: 0,
                  speed: 0, length: TRACERS.length, done: false, started: false };
      t.move = (x, y, z, vx, vy, vz, flown) => {
        t.head.set(x, y, z);
        t.speed = Math.hypot(vx, vy, vz);
        if (t.speed > 0) t.d.set(vx / t.speed, vy / t.speed, vz / t.speed);
        t.flown = flown;
        t.started = true;
      };
      t.end = () => { t.done = true; };
      live.push(t);
      return t;
    },
    /** A round that struck a surface at `point` [x,y,z] going `dir` may glance
     *  off it (the angle and the surface say), a short streak. */
    glance(point, dir, normal, family, speed) {
      if (!point || !dir || !normal) return false;
      const t = { d: new THREE.Vector3(dir[0], dir[1], dir[2]).normalize(),
                  hit: { normal: new THREE.Vector3(normal[0], normal[1], normal[2]), family }, speed: speed * 0.6,
                  length: TRACERS.length, depth: 0, width: null };
      bounce(t, new THREE.Vector3(point[0], point[1], point[2]));
      return true;
    },
    /** Forget a shooter's count (a new life, a new magazine). */
    reset(shooter) { for (const k of [...counts.keys()]) if (k.startsWith(`${shooter}|`)) counts.delete(k); },
    tick(dt) {
      if (!mesh) return;
      const cam = page.camera;
      const pix = cam?.isPerspectiveCamera
        ? 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) / Math.max(1, (page.viewHeight?.() ?? innerHeight))
        : 0.002;
      let n = 0;
      for (let i = live.length - 1; i >= 0; i--) {
        const t = live[i];
        if (t.follow) {
          // Riding a real round: its head is the round, its tail a stride
          // back down its heading (a frame's travel or `length`, whichever is
          // longer: the streak the eye sees of a round that fast).
          if (t.done) { live.splice(i, 1); continue; }
          if (!t.started) continue;
          const back = Math.min(Math.max(t.length, t.speed * 0.016), Math.max(0, t.flown - TRACERS.muzzleAhead));
          if (back <= 0.05) continue;
          _head.copy(t.head);
          _tail.copy(t.head).addScaledVector(t.d, -back);
          _mid.addVectors(_head, _tail).multiplyScalar(0.5);
          _x.copy(t.d);
          _toCam.subVectors(cam.position, _mid);
          const camDist = _toCam.length();
          _y.crossVectors(_x, _toCam).normalize();
          if (_y.lengthSq() < 1e-6) continue;
          _z.crossVectors(_x, _y);
          const w = Math.max(TRACERS.width, camDist * pix * TRACERS.minPixels);
          _m.makeBasis(_x.multiplyScalar(back), _y.multiplyScalar(w), _z).setPosition(_mid);
          mesh.setMatrixAt(n++, _m);
          continue;
        }
        t.s += t.speed * dt;
        // The head stops where the round did; the tail catches it up.
        const head = Math.min(t.s, t.end);
        if (!t.arrived && t.s >= t.end) {
          t.arrived = true;
          const at = t.o.clone().addScaledVector(t.d, t.end);
          if (t.bounces && t.hit) bounce(t, at);
          t.onArrive?.(at, t.hit);
        }
        const tail = Math.max(Math.min(t.start, t.end), t.s - t.length);
        if (tail >= t.end) { live.splice(i, 1); continue; }
        _head.copy(t.o).addScaledVector(t.d, head);
        _tail.copy(t.o).addScaledVector(t.d, tail);
        const len = head - tail;
        if (len <= 1e-3) continue;
        _mid.addVectors(_head, _tail).multiplyScalar(0.5);
        _x.copy(t.d);
        _toCam.subVectors(cam.position, _mid);
        const camDist = _toCam.length();
        _y.crossVectors(_x, _toCam).normalize();
        if (_y.lengthSq() < 1e-6) continue;
        _z.crossVectors(_x, _y);
        const w = Math.max(t.width ?? TRACERS.width, camDist * pix * TRACERS.minPixels * (t.width ? 0.7 : 1));
        _m.makeBasis(_x.multiplyScalar(len), _y.multiplyScalar(w), _z).setPosition(_mid);
        mesh.setMatrixAt(n++, _m);
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    },
    get count() { return live.length; },
  };
}
