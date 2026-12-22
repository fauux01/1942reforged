// Local mod: blood and dismemberment on the play page (features/gore).
//
// Retail BF1942 plays a small `e_Blood01` puff on a soldier hit and nothing
// else. This is the page's own, after the owner's ask ("like Rising Storm
// 2"):
//
//   - every wound a bot takes sprays blood where the round met him, out of
//     the exit side, with a mist; the spray that reaches a wall or the ground
//     behind him leaves a splat there;
//   - a body bleeds a pool where it comes to rest;
//   - a killing round far heavier than a man (`roundSever` times his full hit
//     points) takes off the limb it hit, or the head (it bursts); one heavier
//     again in the torso takes everything;
//   - a blast that kills takes the limbs nearest it, more the harder it hit,
//     every limb and the head at `blastAll`;
//   - a lost limb flies as its own body (a clone of the man's figure with
//     everything but that limb shrunk away) and lies where it lands; the
//     stump spurts for a moment; flesh chunks scatter.
//
// Dismemberment needs the body's ragdoll (ragdoll.js `cut`): a man who dies
// past the ragdoll budget or range plays his death clip whole, with blood.
// Nothing here is simulated in the headless match or sent over the wire.
//
// `?gore=0` turns all of it off, `?gore=blood` keeps the blood only.

import * as THREE from './vendor/three.module.js';
import { CUT_ENDS, JOINT_BONES } from './ragdoll.js';
import { weaponKind } from './tracers.js';

export /** The fastest a severed part leaves (m/s): a thrown body's (ragdoll.js `maxThrow`). */
const PIECE_THROW = 45;

const GORE = {
  /** No blood farther than this from the camera (m). */
  range: 250,
  /** Droplets for a light wound and for a heavy one. */
  drops: [10, 46],
  dropSize: 0.05,
  mistSize: 0.55,
  /** Pools, the page's at once. */
  maxDrops: 4096, maxMist: 512, maxChunks: 512, maxDecals: 256, maxPieces: 40,
  /** How long what lies on the ground lies (s): the owner, a minute at least. */
  // Local mod (round 10): 40 (was 60) for a severed part: the owner, "we can
  // reduce the time a body/parts are rendered". The pools stay: one draw.
  decalSeconds: 120, pieceSeconds: 40, chunkSeconds: 60,
  /** A killing round's whole damage over the man's full hit points: from
   *  this a limb or head it hit goes, and from `roundGib` a torso hit takes
   *  everything. Measured on Berlin (a soldier's 30 HP): rifles 10..20 a
   *  hit (0.33..0.67) and 50 in the head (1.67), the sniper rifles the same,
   *  the SMGs 3..15, a tank's MG 12: none of them takes anything off (the
   *  owner: "larger calibers"). A tank's or an AA gun's round is past both. */
  roundSever: 1.75,
  roundGib: 3.0,
  /** A killing round in the head from this share of his full hit points
   *  bursts it or caves it in (`crushShare` of the time): a rifle's or a
   *  sniper rifle's headshot (50 of 30, the owner's "one rifle shot to the
   *  head"); an SMG's or a pistol's (5..15 in the head) does not. */
  headPop: 1.4,
  crushShare: 0.4,
  /** A killing rifle or machine-gun round in an arm or a leg takes it off
   *  this often (the owner: 25..50 %); in the torso never; a pistol's or an
   *  SMG's never. A hull's or an emplacement's gun (`heavy`) always: the limb
   *  it hit, a limb for a torso hit, the head for a head hit. */
  limbChance: 0.5,
  /** Hand weapons that sever as a hull's or an emplacement's gun does
   *  (`heavy`): the carried MG 42 is the stationary MG 42's own gun on a
   *  bipod (features/mg42-lmg), and the owner (2026-11-27) wanted it to take
   *  limbs off as that one does. */
  heavyHand: /^mg42lmg$/i,
  /** A killing blast, by how near its centre he was (1 at the centre, 0 at
   *  its radius): one limb (the nearest), two and the head at even odds,
   *  everything. A blast's killing share is no measure: a grenade mostly
   *  finishes a man with 1.5..20 of its damage. */
  blastOne: 0.35,
  blastSome: 0.6,
  blastAll: 0.8,
  /** The fastest a severed part leaves, m/s, by the weapon that killed him,
   *  where it is not the body's 45: the bounding mines burst at a man's
   *  waist and take him apart where he stands (the owner, 2026-11-17: "they
   *  should explode their body parts and maybe max 1m up in the air", not
   *  20 m). 4.5 m/s straight up rises about a metre. */
  pieceThrow: { SMine: 4.5, BoundingMine: 4.5 },
  /** A stump spurts this long (s). */
  stumpSeconds: 2.4,
};

/** What the page did (a debug hook, `window.__gore`). */
export const GORE_STATS = { wounds: [], bleeds: 0, cuts: 0, pops: 0, pieces: 0, pools: 0 };

const MODE = typeof location === 'undefined' ? 'on' : (new URLSearchParams(location.search).get('gore') ?? 'on');
const GORE_ON = MODE !== '0' && MODE !== 'off';
const SEVER_ON = GORE_ON && MODE !== 'blood';

const LIMBS = [
  { upper: 'lupperarm', lower: 'lforearm', joint: 'le' },
  { upper: 'rupperarm', lower: 'rforearm', joint: 're' },
  { upper: 'lthigh', lower: 'lcalf', joint: 'lk' },
  { upper: 'rthigh', lower: 'rcalf', joint: 'rk' },
];

/** The part a capsule's bone is on: `head`, a `CUTS` limb key or `torso`. */
export function partOf(bone) {
  if (!bone) return 'torso';
  const k = String(bone).toLowerCase().replace(/^bip01[_ ]*/, '').replace(/[^a-z0-9]/g, '');
  if (/head|neck/.test(k)) return 'head';
  const side = k[0] === 'l' || k[0] === 'r' ? k[0] : null;
  if (!side) return 'torso';
  if (/upperarm|clavicle/.test(k)) return `${side}upperarm`;
  if (/forearm|hand|finger/.test(k)) return `${side}forearm`;
  if (/thigh/.test(k)) return `${side}thigh`;
  if (/calf|foot|toe/.test(k)) return `${side}calf`;
  return 'torso';
}

/** Which law a killing round answers to (`severFor` `cls`): `heavy` for a
 *  hull's or an emplacement's gun (`opts.heavy`) and the hand weapons that
 *  are one (`GORE.heavyHand`), else `rifle` for a rifle or a machine gun,
 *  `pistol`, or null (an SMG's: never a limb). */
export function woundClass(opts = {}) {
  if (opts.heavy || GORE.heavyHand.test(String(opts.weapon ?? ''))) return 'heavy';
  const kind = weaponKind(opts.weapon);
  return kind === 'mg' || kind === 'rifle' ? 'rifle' : kind === 'pistol' ? 'pistol' : null;
}

/**
 * What a killing wound takes off, as `CUTS` keys (ragdoll.js), from the
 * wound's `ratio` (whole damage over full hit points), whether it was a
 * blast and how `close` to its centre (1 at it, 0 at its radius), the part
 * a round hit, and for a blast the limbs' distances to it (`near`, the
 * `LIMBS` order). `rand` a [0, 1) source.
 */
export function severFor({ ratio, splash, close = 0, part = 'torso', near = null, cls = null, rand = Math.random }) {
  const pick = limb => ((splash ? close >= GORE.blastAll : ratio >= GORE.roundGib) || rand() < 0.5 ? limb.upper : limb.lower);
  if (splash) {
    if (close >= GORE.blastAll) return [...LIMBS.map(pick), 'head'];
    const order = LIMBS.map((l, i) => [l, near?.[i] ?? rand()]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
    if (close >= GORE.blastSome) return [pick(order[0]), pick(order[1]), ...(rand() < 0.5 ? ['head'] : [])];
    if (close >= GORE.blastOne) return [pick(order[0])];
    return [];
  }
  const heavy = cls === 'heavy';
  // A pistol's round never takes anything off (the owner).
  if (cls === 'pistol') return [];
  if (part === 'torso') {
    if (ratio >= GORE.roundGib) return [...LIMBS.map(pick), 'head'];
    if (!heavy) return [];
    // A heavy gun's burst through the body: a limb, sometimes two.
    const order = LIMBS.map(l => [l, rand()]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
    return rand() < 0.5 ? [pick(order[0]), pick(order[1])] : [pick(order[0])];
  }
  if (part === 'head') return ratio >= GORE.headPop || heavy ? ['head'] : [];
  if (ratio >= GORE.roundSever || heavy) return [part];
  return cls === 'rifle' && rand() < GORE.limbChance ? [part] : [];
}

function splatTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const blob = (x, y, r, a) => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(128, 10, 8, ${a})`);
    grad.addColorStop(0.7, `rgba(96, 5, 4, ${a * 0.92})`);
    grad.addColorStop(1, 'rgba(60, 0, 0, 0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  };
  // A seeded scatter, so every splat is the same picture turned and scaled.
  let s = 7;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  blob(64, 64, 34, 0.95);
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2, d = 18 + rnd() * 38;
    blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 3 + rnd() * 10 * (1 - d / 70), 0.9);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.8)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

/**
 * The page's gore. `page`: `scene`, `camera`, `world` (its `collider`,
 * `player(id).soldier`), read live.
 */
export function createGore(page) {
  const root = new THREE.Group();
  root.name = 'gore';
  let built = false;
  const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
  const _s = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);

  // --- particles: droplets and mist ----------------------------------------
  function particlePool(max, size, opacity) {
    const pos = new Float32Array(max * 3), col = new Float32Array(max * 4);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    const mat = new THREE.PointsMaterial({
      size, sizeAttenuation: true, vertexColors: true, transparent: true, depthWrite: false,
      map: dotTexture(), opacity,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.name = 'gore-particles';
    return { points, pos, col, vel: new Float32Array(max * 3), life: new Float32Array(max),
             ttl: new Float32Array(max), floor: new Float32Array(max), n: 0, max };
  }
  let drops = null, mist = null;

  function addParticle(pool, x, y, z, vx, vy, vz, ttl, floor, r, g, b, a) {
    if (pool.n >= pool.max) return -1;
    const i = pool.n++;
    pool.pos.set([x, y, z], i * 3);
    pool.vel.set([vx, vy, vz], i * 3);
    pool.col.set([r, g, b, a], i * 4);
    pool.life[i] = 0; pool.ttl[i] = ttl; pool.floor[i] = floor;
    return i;
  }
  function removeParticle(pool, i) {
    const last = --pool.n;
    if (i !== last) {
      pool.pos.copyWithin(i * 3, last * 3, last * 3 + 3);
      pool.vel.copyWithin(i * 3, last * 3, last * 3 + 3);
      pool.col.copyWithin(i * 4, last * 4, last * 4 + 4);
      pool.life[i] = pool.life[last]; pool.ttl[i] = pool.ttl[last]; pool.floor[i] = pool.floor[last];
    }
  }

  // --- decals: splats and pools ---------------------------------------------
  let decals = null;
  const decalList = [];   // { i, at, normal, spin, size, grow, age, ttl }
  let decalNext = 0;

  // --- chunks ---------------------------------------------------------------
  let chunks = null;
  const chunkList = [];   // { i, p, v, axis, angle, spin, size, floor, age, still }
  let chunkNext = 0;

  function build() {
    if (built) return;
    built = true;
    drops = particlePool(GORE.maxDrops, GORE.dropSize, 1);
    mist = particlePool(GORE.maxMist, GORE.mistSize, 0.55);
    root.add(drops.points, mist.points);
    const plane = new THREE.PlaneGeometry(1, 1);
    // Lambert: no specular at all. The first cut's wet standard material
    // (roughness 0.25) caught the sky at a low angle and lay in the street
    // as white patches (the owner's play test).
    const dmat = new THREE.MeshLambertMaterial({
      map: splatTexture(), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    decals = new THREE.InstancedMesh(plane, dmat, GORE.maxDecals);
    decals.name = 'gore-decals';
    decals.frustumCulled = false;
    decals.count = 0;
    decals.renderOrder = 1;
    // Flesh: dark and wet, each chunk its own shade (instance colour) from
    // near-black clot to raw pink, lumpy rather than cut.
    const cmat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65, metalness: 0 });
    const lump = new THREE.IcosahedronGeometry(1, 1);
    const lp = lump.attributes.position;
    for (let i = 0; i < lp.count; i++) {
      const f = 0.75 + ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1 * 0.5;
      lp.setXYZ(i, lp.getX(i) * f, lp.getY(i) * f * 0.8, lp.getZ(i) * f);
    }
    lump.computeVertexNormals();
    chunks = new THREE.InstancedMesh(lump, cmat, GORE.maxChunks);
    const shade = new THREE.Color();
    for (let i = 0; i < GORE.maxChunks; i++) {
      const t = Math.random();
      shade.setRGB(0.10 + t * 0.32, 0.012 + t * 0.05, 0.012 + t * 0.045, THREE.SRGBColorSpace);
      chunks.setColorAt(i, shade);
    }
    chunks.name = 'gore-chunks';
    chunks.frustumCulled = false;
    chunks.count = 0;
    root.add(decals, chunks);
  }

  function attach() {
    const scene = page.scene;
    if (!scene) return false;
    build();
    if (root.parent !== scene) scene.add(root);
    return true;
  }

  const collider = () => page.world?.collider ?? null;
  function cast(x, y, z, dx, dy, dz, len) {
    const c = collider();
    return c?.cast ? c.cast(x, y, z, dx, dy, dz, len, -1) : null;
  }
  /** Whether a splat may stay on what `h` met: the ground, or a static
   *  object (no vehicle, which drives off from under it, nor the water). */
  function staticSurface(h) {
    if (!h) return false;
    if (h.kind === 'terrain') return true;
    if (h.kind !== 'object') return false;
    const c = collider();
    if (c?.moved?.has?.(h.owner)) return false;
    let n = c?.statics?.ownerNodes?.[h.owner] ?? null;
    if (n?.name === 'water') return false;
    for (; n; n = n.parent) if (n.userData?.templateKind === 'PlayerControlObject') return false;
    return true;
  }
  /** A splat on the static ground under (x, y, z), if there is one. */
  function floorSplat(x, y, z, size, grow = 0) {
    const h = cast(x, y + 0.5, z, 0, -1, 0, 6);
    if (staticSurface(h)) splat([x, y + 0.5 - h.t, z], [h.nx ?? 0, h.ny ?? 1, h.nz ?? 0], size, grow);
  }
  /** The fixed ground under (x, y, z): the terrain or a static object, never
   *  a vehicle. Local mod (the owner, 2026-11-14: "body parts are scattered
   *  often in the air ... should find nearest ground"): it looked 6 m down and
   *  took whatever it met, a hull's roof included, and with nothing in 6 m
   *  made a floor up 1.2 m under the spawn; a man killed in a seat, or a
   *  hull that then blew up or drove off, left what came out of him hanging
   *  in the air. Now past any hull, as far as the ground is, the terrain's
   *  own height the last word. */
  function groundUnder(x, y, z) {
    let oy = y + 0.5;
    for (let k = 0; k < 6; k++) {
      const h = cast(x, oy, z, 0, -1, 0, 400);
      if (!h) break;
      const gy = oy - h.t;
      if (h.kind === 'terrain' || h.kind === 'water' || staticSurface(h)) return gy;
      oy = gy - 0.05;
    }
    const field = collider()?.heightfield;
    const t = field?.height?.(x, z);
    return Number.isFinite(t) ? Math.min(t, y) : y - 1.2;
  }
  function near(x, y, z) {
    const cam = page.camera?.position;
    if (!cam) return true;
    return (cam.x - x) ** 2 + (cam.y - y) ** 2 + (cam.z - z) ** 2 < GORE.range * GORE.range;
  }

  /** A splat on the surface at `at` facing `normal`, `size` m across;
   *  `grow` m/s it spreads to `size` from a third of it (a pool). */
  function splat(at, normal, size, grow = 0) {
    if (!attach()) return;
    const i = decalNext;
    decalNext = (decalNext + 1) % GORE.maxDecals;
    const old = decalList.findIndex(d => d.i === i);
    if (old >= 0) decalList.splice(old, 1);
    decals.count = Math.max(decals.count, i + 1);
    decalList.push({ i, at: new THREE.Vector3(...at), normal: new THREE.Vector3(...normal).normalize(),
                     spin: Math.random() * Math.PI * 2, size, now: grow > 0 ? size / 3 : size, grow,
                     age: 0, ttl: GORE.decalSeconds });
    writeDecal(decalList[decalList.length - 1]);
  }
  function writeDecal(d) {
    const fade = Math.min(1, (d.ttl - d.age) / 3);
    const s = Math.max(1e-4, d.now * fade);
    _q.setFromUnitVectors(_z, d.normal);
    _m.makeRotationZ(d.spin);
    _m.premultiply(new THREE.Matrix4().makeRotationFromQuaternion(_q));
    _m.scale(_s.set(s, s, 1));
    _m.setPosition(_v.copy(d.at).addScaledVector(d.normal, 0.012));
    decals.setMatrixAt(d.i, _m);
    decals.instanceMatrix.needsUpdate = true;
  }

  /** Flesh chunks out of `at`, `n` of them, thrown about `dir`. */
  function gibs(at, dir, n, speed = 4) {
    if (!attach()) return;
    const floor = groundUnder(at.x, at.y, at.z);
    for (let k = 0; k < n; k++) {
      const i = chunkNext;
      chunkNext = (chunkNext + 1) % GORE.maxChunks;
      const old = chunkList.findIndex(c => c.i === i);
      if (old >= 0) chunkList.splice(old, 1);
      chunks.count = Math.max(chunks.count, i + 1);
      const v = new THREE.Vector3(dir.x + (Math.random() - 0.5) * 1.6, dir.y + 0.6 + Math.random() * 0.9,
                                  dir.z + (Math.random() - 0.5) * 1.6).normalize().multiplyScalar(speed * (0.4 + Math.random()));
      chunkList.push({ i, p: at.clone(), v, axis: new THREE.Vector3().randomDirection(), angle: 0,
                       spin: (Math.random() - 0.5) * 20, size: 0.012 + Math.random() ** 2 * 0.04,
                       floor, age: 0, still: false });
    }
  }

  /** Blood out of a wound at `at`, mostly along `dir` (the round's way, the
   *  blast's push), `k` 0.2 (a graze) .. 3 (a man torn open). */
  function bleed(at, dir, k = 1, { exit = true, mistPuffs = null } = {}) {
    if (!GORE_ON || !attach()) return;
    GORE_STATS.bleeds++;
    const floor = groundUnder(at.x, at.y, at.z);
    const kk = Math.min(3, Math.max(0.2, k));
    const n = Math.round(GORE.drops[0] + (GORE.drops[1] - GORE.drops[0]) * Math.min(1, kk / 2));
    for (let j = 0; j < n; j++) {
      // Most out of the exit side; a few back out of the entry.
      const back = j % 5 === 0 ? -0.6 : 1;
      const sp = (1.5 + Math.random() * 3.5) * (0.7 + kk * 0.3);
      const vx = dir.x * back + (Math.random() - 0.5) * 0.9, vy = dir.y * back + Math.random() * 0.7, vz = dir.z * back + (Math.random() - 0.5) * 0.9;
      const l = Math.hypot(vx, vy, vz) || 1;
      const shade = 0.28 + Math.random() * 0.14;
      addParticle(drops, at.x, at.y, at.z, vx / l * sp, vy / l * sp, vz / l * sp, 1.6, floor,
                  shade, 0.015, 0.015, 1);
    }
    const puffs = mistPuffs ?? (kk > 1.5 ? 4 : 2);
    for (let j = 0; j < puffs; j++) {
      addParticle(mist, at.x + (Math.random() - 0.5) * 0.15, at.y + (Math.random() - 0.5) * 0.15, at.z + (Math.random() - 0.5) * 0.15,
                  dir.x * 0.9 + (Math.random() - 0.5) * 0.4, 0.15 + Math.random() * 0.2, dir.z * 0.9 + (Math.random() - 0.5) * 0.4,
                  0.45 + Math.random() * 0.35, -1e9, 0.42, 0.04, 0.04, 0.5);
    }
    // The spray that reaches a wall, a floor or the ground behind him.
    if (exit && Math.random() < 0.75) {
      const l = Math.hypot(dir.x, dir.y - 0.25, dir.z) || 1;
      const ex = dir.x / l, ey = (dir.y - 0.25) / l, ez = dir.z / l;
      const h = cast(at.x + ex * 0.3, at.y + ey * 0.3, at.z + ez * 0.3, ex, ey, ez, 2.8);
      if (staticSurface(h)) {
        splat([at.x + ex * (0.3 + h.t), at.y + ey * (0.3 + h.t), at.z + ez * (0.3 + h.t)],
              [h.nx ?? 0, h.ny ?? 1, h.nz ?? 0], 0.35 + Math.random() * 0.35 * kk);
      }
    }
  }

  // --- severed limbs ----------------------------------------------------------
  const pieces = [];      // { clone, objs, chain, rel, other, lin0, a, b, d0, spin, rate, age, still, stump }
  const stumps = [];      // { bone, from, age, ttl }
  const pools = [];       // { doll, at, size, age, done }
  const pending = new Map();
  let capGeo = null, capMat = null, rawMat = null;
  /** Raw flesh over a cut: a flattened lump of `r` m (`raw`: the brighter,
   *  wetter red of an opened skull). */
  function cap(r, raw = false) {
    if (!capGeo) {
      // A torn end, not a ball: a squashed lump with its rim pulled about.
      capGeo = new THREE.IcosahedronGeometry(1, 1);
      const p = capGeo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const f = 0.7 + ((Math.sin(i * 78.233) * 12543.21) % 1 + 1) % 1 * 0.55;
        p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f);
      }
      capGeo.computeVertexNormals();
      capMat = new THREE.MeshStandardMaterial({ color: 0x3a0505, roughness: 0.55, metalness: 0 });
      rawMat = new THREE.MeshStandardMaterial({ color: 0x7a1010, roughness: 0.55, metalness: 0 });
    }
    const m = new THREE.Mesh(capGeo, raw ? rawMat : capMat);
    m.scale.set(r * 0.8, r * 0.45, r * 0.8);
    m.rotation.set(Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3);
    m.name = 'gore-stump';
    // Local mod (features/bot-performance-plan, round 8): no shadow of its
    // own (it lies inside the body's); a corpse's stumps were a shadow draw
    // each at any range, past the body's own shadow range.
    m.userData.noCast = true;
    return m;
  }
  const _shrink = new THREE.Matrix4().makeScale(1e-3, 1e-3, 1e-3);

  /**
   * A lost part as a body of its own: new skinned meshes on the figure's own
   * geometry and materials (only those that carry a bone of the part), each
   * on a skeleton of plain bones whose world matrices are written here: the
   * part's bones where the part is, every other bone shrunk to its root. No
   * copy of the figure's scene (a `SkeletonUtils.clone` of a dressed man
   * was 14 ms a part: a grenade into a squad stalled the page 0.4 s).
   */
  // The cap on a part's speed while one death is cut up (`GORE.pieceThrow`).
  let pieceCap = PIECE_THROW;
  function makePiece(scene, srcBone, a, b, velocity, { stump: withStump = true, radius = 0.06 } = {}) {
    // Local mod: a severed part never leaves faster than a thrown body.
    velocity = Number.isFinite(velocity.lengthSq()) ? velocity.clone().clampLength(0, pieceCap) : new THREE.Vector3();
    if (pieces.length >= GORE.maxPieces) dropPiece(pieces[0]);
    const chain = new Set();
    srcBone.traverse(o => chain.add(o));
    const inv0 = srcBone.matrixWorld.clone().invert();
    const lin0 = srcBone.matrixWorld.clone().setPosition(0, 0, 0);
    const group = new THREE.Group();
    group.name = 'gore-piece';
    group.matrixAutoUpdate = false;
    group.matrixWorldAutoUpdate = false;
    const shown = o => { for (let x = o; x && x !== scene.parent; x = x.parent) if (!x.visible) return false; return true; };
    const under = o => { for (let x = o.parent; x && x !== scene; x = x.parent) if (chain.has(x)) return true; return false; };
    const bones = [], rigid = [], skeletons = [];
    const boneOf = new Map();
    scene.traverse(o => {
      if (!o.isMesh || !shown(o)) return;
      if (o.isSkinnedMesh) {
        const sk = o.skeleton;
        if (!sk || !sk.bones.some(bn => chain.has(bn))) return;
        const own = sk.bones.map(sb => {
          let pb = boneOf.get(sb);
          if (!pb) {
            pb = new THREE.Bone();
            pb.matrixAutoUpdate = false;
            pb.matrixWorldAutoUpdate = false;
            boneOf.set(sb, pb);
            bones.push({ bone: pb, rel: chain.has(sb) ? inv0.clone().multiply(sb.matrixWorld) : null });
          }
          return pb;
        });
        const skel = new THREE.Skeleton(own, sk.boneInverses);
        skeletons.push(skel);
        const m = new THREE.SkinnedMesh(o.geometry, o.material);
        m.bindMode = o.bindMode;
        m.bind(skel, o.bindMatrix);
        m.matrixAutoUpdate = false;
        m.matrixWorldAutoUpdate = false;
        m.matrixWorld.copy(o.matrixWorld);
        m.frustumCulled = false;
        group.add(m);
      } else if (under(o)) {
        const m = new THREE.Mesh(o.geometry, o.material);
        m.matrixAutoUpdate = false;
        m.matrixWorldAutoUpdate = false;
        m.frustumCulled = false;
        rigid.push({ mesh: m, rel: inv0.clone().multiply(o.matrixWorld) });
        group.add(m);
      }
    });
    if (!group.children.length) return null;
    let stump = null;
    if (withStump) {
      stump = cap(0.055);
      stump.matrixAutoUpdate = false;
      stump.matrixWorldAutoUpdate = false;
      group.add(stump);
    }
    root.add(group);
    const pa = { p: a.clone(), prev: a.clone().addScaledVector(velocity, -1 / 60), r: radius };
    // The far end a little slower or faster: the part tumbles end over end.
    const vb = velocity.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(2.5));
    const pb = { p: b.clone(), prev: b.clone().addScaledVector(vb, -1 / 60), r: radius * 0.8 };
    const piece = { group, bones, rigid, skeletons, lin0, stump, a: pa, b: pb, len: a.distanceTo(b) || 0.3,
                    d0: new THREE.Vector3().subVectors(b, a).normalize(),
                    spin: 0, rate: (Math.random() - 0.5) * 18, age: 0, still: 0, asleep: false };
    pieces.push(piece);
    GORE_STATS.pieces++;
    posePiece(piece);
    // Local mod: a limb is never metres long; whatever made it so, it goes.
    let spread = 0;
    for (const { bone } of bones) {
      const e = bone.matrixWorld.elements;
      spread = Math.max(spread, Math.hypot(e[12] - a.x, e[13] - a.y, e[14] - a.z));
    }
    if (!Number.isFinite(spread) || spread > 3) {
      console.warn('[gore] a stretched limb was removed', srcBone.name, spread);
      dropPiece(piece);
      return null;
    }
    return piece;
  }
  function dropPiece(piece) {
    if (piece.batched) { page.restBatch?.remove(piece, 'piece gone'); piece.batched = false; }
    const i = pieces.indexOf(piece);
    if (i >= 0) pieces.splice(i, 1);
    piece.group.parent?.remove(piece.group);
    for (const sk of piece.skeletons) sk.dispose();
  }
  const _g = new THREE.Matrix4(), _r = new THREE.Matrix4(), _t = new THREE.Quaternion(), _sp = new THREE.Quaternion();
  function posePiece(piece) {
    const d = _v.subVectors(piece.b.p, piece.a.p).normalize();
    _t.setFromUnitVectors(piece.d0, d);
    _sp.setFromAxisAngle(d, piece.spin);
    _r.makeRotationFromQuaternion(_sp.multiply(_t));
    _g.multiplyMatrices(_r, piece.lin0).setPosition(piece.a.p);
    piece.stump?.matrixWorld.makeRotationFromQuaternion(_sp).scale(_s.set(0.045, 0.025, 0.045)).setPosition(piece.a.p);
    for (const { bone, rel } of piece.bones) bone.matrixWorld.multiplyMatrices(_g, rel ?? _shrink);
    for (const { mesh, rel } of piece.rigid) mesh.matrixWorld.multiplyMatrices(_g, rel);
  }
  function collideJoint(q) {
    const d = _w.subVectors(q.p, q.prev);
    const len = d.length();
    if (len > 1e-5) {
      const h = cast(q.prev.x, q.prev.y, q.prev.z, d.x / len, d.y / len, d.z / len, len + q.r);
      if (h && h.t < len + q.r) {
        const t = Math.max(0, h.t - q.r);
        const nx = h.nx ?? 0, ny = h.ny ?? 1, nz = h.nz ?? 0;
        q.p.set(q.prev.x + d.x / len * t + nx * 0.01, q.prev.y + d.y / len * t + ny * 0.01, q.prev.z + d.z / len * t + nz * 0.01);
        const vn = d.x * nx + d.y * ny + d.z * nz;
        q.prev.set(q.p.x - (d.x - vn * nx) * 0.4, q.p.y - (d.y - vn * ny) * 0.4, q.p.z - (d.z - vn * nz) * 0.4);
        return true;
      }
    }
    const down = cast(q.p.x, q.p.y + 0.4, q.p.z, 0, -1, 0, 0.4 + q.r);
    if (down) {
      const floor = q.p.y + 0.4 - down.t;
      if (q.p.y - q.r < floor) {
        q.p.y = floor + q.r;
        q.prev.x = q.p.x - (q.p.x - q.prev.x) * 0.4;
        q.prev.z = q.p.z - (q.p.z - q.prev.z) * 0.4;
        if (q.prev.y < q.p.y) q.prev.y = q.p.y;
        return true;
      }
    }
    return false;
  }
  /**
   * Local mod (big battles, 2026-11-17): a severed part out of the camera's view
   * is not drawn, and past `PIECE_SHADOW_RANGE` it casts no shadow. Its meshes
   * are the body's skinned ones with frustum culling off (a part's bones are
   * written by hand), so each was drawn twice a frame wherever it lay: on
   * Berlin with 64 bots, about 120 of a frame's draw calls.
   */
  const PIECE_SHADOW_RANGE = 30;
  /** Pieces baked into the rest batch this frame, at most (`stepPiece`). */
  let bakeBudget = 1;
  const _pf = new THREE.Frustum(), _pm = new THREE.Matrix4(), _ps = new THREE.Sphere(new THREE.Vector3(), 1.5);
  function cullPieces() {
    const cam = page.camera;
    if (!pieces.length || !cam?.projectionMatrix) return;
    _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _pf.setFromProjectionMatrix(_pm);
    for (const piece of pieces) {
      _ps.center.copy(piece.a.p).add(piece.b.p).multiplyScalar(0.5);
      piece.group.visible = _pf.intersectsSphere(_ps);
      const near = _ps.center.distanceTo(cam.position) < PIECE_SHADOW_RANGE;
      if (piece.casts === near) continue;
      piece.casts = near;
      // Remembered as switched off, and only a cast (bot-visuals.js
      // `castShadows`: the lighting pass flags new meshes a second late).
      piece.group.traverse(o => {
        if (!o.isMesh) return;
        if (near) { if (o.userData.__castWas) o.castShadow = true; return; }
        o.userData.__castWas = o.castShadow || !!o.userData.__castWas;
        o.castShadow = false;
      });
    }
  }

  function stepPiece(piece, dt) {
    piece.age += dt;
    if (piece.age > GORE.pieceSeconds) { dropPiece(piece); return; }
    if (piece.asleep) {
      // Local mod (features/bot-performance-plan, round 10): asleep a second,
      // it is drawn with what else lies in its cell (rest-batch.js), one bake
      // a frame for the page's parts.
      piece.sleptFor = (piece.sleptFor ?? 0) + dt;
      if (!piece.batched && piece.sleptFor > 1 && bakeBudget > 0 && page.restBatch) {
        bakeBudget--;
        piece.batched = page.restBatch.add(piece, piece.group.children.filter(o => o.isMesh).map(mesh => ({ mesh, casts: false })), null, piece.a.p);
        if (!piece.batched) piece.sleptFor = -4;
      }
      // Local mod: what it lies on can go (a hull drives off, blows up or
      // fades): twice a second it asks, and falls again when nothing holds it.
      piece.checkIn = (piece.checkIn ?? 0.5) - dt;
      if (piece.checkIn > 0) return;
      piece.checkIn = 0.5;
      if (supported(piece.a) || supported(piece.b)) return;
      if (piece.batched) { page.restBatch?.remove(piece, 'piece fell'); piece.batched = false; }
      piece.sleptFor = 0;
      piece.asleep = false;
      piece.still = 0;
      piece.restAge = piece.age;
    }
    const h = Math.min(dt, 1 / 30);
    let ground = false;
    const a0 = piece.a.p.clone(), b0 = piece.b.p.clone();
    for (const q of [piece.a, piece.b]) {
      const x = q.p.x, y = q.p.y, z = q.p.z;
      q.p.x += (x - q.prev.x) * 0.995;
      q.p.y += (y - q.prev.y) * 0.995 - 9.81 * h * h;
      q.p.z += (z - q.prev.z) * 0.995;
      q.prev.set(x, y, z);
    }
    for (let it = 0; it < 3; it++) {
      const d = _w.subVectors(piece.b.p, piece.a.p);
      const l = d.length() || 1e-6;
      const k = (l - piece.len) / l * 0.5;
      piece.a.p.addScaledVector(d, k);
      piece.b.p.addScaledVector(d, -k);
    }
    ground = collideJoint(piece.a) | collideJoint(piece.b);
    piece.rate *= ground ? 0.8 : 0.995;
    piece.spin += piece.rate * h;
    posePiece(piece);
    const moved = Math.max(piece.a.p.distanceTo(a0), piece.b.p.distanceTo(b0)) / h;
    piece.still = moved < 0.25 ? piece.still + h : 0;
    // Local mod: never asleep in mid-air (it was after 8 s, wherever it was).
    if (piece.still > 0.5 || (piece.age - (piece.restAge ?? 0) > 8 && ground)) piece.asleep = true;
  }
  /** Something under joint `q` within a hand's breadth of its surface. */
  function supported(q) {
    return !!cast(q.p.x, q.p.y + 0.05, q.p.z, 0, -1, 0, q.r + 0.3);
  }

  /**
   * A corpse playing its death clip (no ragdoll) as the body `sever` cuts:
   * a part goes by its bone's own scale (the clips key no scale, so it holds),
   * the joints are its bones' places.
   */
  function clipBody(scene) {
    const bones = new Map();
    scene.traverse(o => {
      if (!(o.isBone || /bip01/i.test(o.name))) return;
      const k = o.name.toLowerCase().replace(/^bip01[_ ]*/, '').replace(/[^a-z0-9]/g, '');
      if (k && !bones.has(k)) bones.set(k, o);
    });
    const cut = new Set();
    return {
      cut(name) { const b = bones.get(name); if (!b || cut.has(name)) return null; b.scale.setScalar(1e-3); cut.add(name); return b; },
      isCut: name => cut.has(name),
      squash(name, x, y, z) { const b = bones.get(name); if (!b) return null; b.scale.set(x, y, z); return b; },
      joint(j) { const b = bones.get(JOINT_BONES[j]); return b ? b.getWorldPosition(new THREE.Vector3()) : null; },
    };
  }

  /**
   * What the head wears (a helmet, a cap: the rigid parts hung under the
   * head bone) knocked off and thrown along `push`, spinning, as a body of
   * its own; the worn copy hidden.
   */
  function knockHeadgear(scene, head, push) {
    if (!head) return false;
    let thrown = false;
    for (const worn of [...head.children]) {
      if (!worn.visible || worn.name === 'gore-stump') continue;
      let meshes = 0;
      worn.traverse(o => { if (o.isMesh && !o.isSkinnedMesh) meshes++; });
      if (!meshes) continue;
      worn.updateMatrixWorld(true);
      const a = worn.getWorldPosition(new THREE.Vector3());
      const b = a.clone().add(new THREE.Vector3(0, 0.18, 0));
      const v = push.clone().multiplyScalar(3 + Math.random() * 3);
      v.y += 2.5 + Math.random() * 2;
      if (makePiece(scene, worn, a, b, v, { stump: false, radius: 0.1 })) { worn.visible = false; thrown = true; }
    }
    if (thrown) GORE_STATS.helmets = (GORE_STATS.helmets ?? 0) + 1;
    return thrown;
  }

  /** The head caved in, not gone: squashed along its own axes, torn flesh
   *  showing, a burst of blood and a few pieces. */
  function crush(body, scene, push) {
    let head = null;
    scene.traverse(o => {
      if (head || !(o.isBone || /bip01/i.test(o.name))) return;
      if (o.name.toLowerCase().replace(/^bip01[_ ]*/, '').replace(/[^a-z0-9]/g, '') === 'head') head = o;
    });
    if (!head || body.isCut('head')) return false;
    const at = body.joint('head')?.clone() ?? head.getWorldPosition(new THREE.Vector3());
    knockHeadgear(scene, head, push);
    body.squash('head', 0.7 + Math.random() * 0.1, 0.32 + Math.random() * 0.12, 1.2 + Math.random() * 0.15);
    GORE_STATS.crushes = (GORE_STATS.crushes ?? 0) + 1;
    bleed(at, push.clone().normalize(), 3, { exit: true, mistPuffs: 6 });
    gibs(at, push.clone().normalize(), 10, 4);
    // What came out of it, on the ground beside the head.
    for (let k = 0; k < 2; k++) floorSplat(at.x + push.x * (0.3 + k * 0.4) + (Math.random() - 0.5) * 0.3, at.y,
                                           at.z + push.z * (0.3 + k * 0.4) + (Math.random() - 0.5) * 0.3, 0.35 + Math.random() * 0.25);
    // Raw flesh where the skull opened: two lumps on the head bone, out of
    // the side the round left by.
    head.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(head.matrixWorld).invert();
    for (let k = 0; k < 4; k++) {
      const lump = cap(0.075 + Math.random() * 0.03, k < 3);
      const w = at.clone().addScaledVector(push, 0.05 + Math.random() * 0.04).add(new THREE.Vector3((Math.random() - 0.5) * 0.09, 0.04 + Math.random() * 0.07, (Math.random() - 0.5) * 0.09));
      lump.position.copy(w.applyMatrix4(inv));
      lump.scale.multiplyScalar(1 / Math.max(1e-3, head.getWorldScale(new THREE.Vector3()).x));
      head.add(lump);
    }
    stumps.push({ doll: body, bone: head, age: 0, ttl: GORE.stumpSeconds * 0.6 });
    return true;
  }

  /** The part below `name` off `doll` (a ragdoll or a `clipBody`) of the
   *  figure `scene`. */
  function sever(doll, scene, name, push) {
    const [aj, bj] = CUT_ENDS[name] ?? [];
    let srcBone = null;
    scene.traverse(o => {
      if (srcBone || !(o.isBone || /bip01/i.test(o.name))) return;
      const k = o.name.toLowerCase().replace(/^bip01[_ ]*/, '').replace(/[^a-z0-9]/g, '');
      if (k === name) srcBone = o;
    });
    if (!srcBone || doll.isCut(name)) return false;
    const at = srcBone.getWorldPosition(new THREE.Vector3());
    const far = doll.joint(bj)?.clone() ?? at.clone().add(new THREE.Vector3(0, -0.4, 0));
    const centre = doll.joint('pelvis') ?? at;
    const out = new THREE.Vector3().subVectors(at, centre);
    out.y = Math.max(out.y, 0.2);
    out.normalize();
    if (name === 'head') {
      // The head bursts: a spray, a cloud and the pieces of it; what it
      // wore flies.
      GORE_STATS.pops++;
      knockHeadgear(scene, srcBone, push);
      const head = doll.joint('head')?.clone() ?? at;
      bleed(head, out.clone().add(push).normalize(), 3, { exit: true, mistPuffs: 7 });
      gibs(head, out.clone().add(push).normalize(), 16, 5);
      for (let k = 0; k < 3; k++) {
        const r = 0.4 + Math.random() * 1.2, ang = Math.random() * Math.PI * 2;
        const x = head.x + Math.cos(ang) * r + push.x * 0.5, z = head.z + Math.sin(ang) * r + push.z * 0.5;
        floorSplat(x, head.y, z, 0.3 + Math.random() * 0.4);
      }
    } else {
      const v = push.clone().multiplyScalar(6 + Math.random() * 5).addScaledVector(out, 2.5);
      v.y += 2 + Math.random() * 3;
      makePiece(scene, srcBone, at, far, v);
      bleed(at, out, 2.2, { exit: false });
      gibs(at, out, 5, 3);
    }
    doll.cut(name);
    GORE_STATS.cuts++;
    // The stump on the body: raw flesh on the bone above the cut, where the
    // cut bone starts (it shrinks to that point).
    if (srcBone.parent) {
      const st = cap(name === 'head' ? 0.07 : name.endsWith('thigh') ? 0.08 : 0.06);
      st.position.copy(srcBone.position);
      srcBone.parent.add(st);
      st.updateMatrixWorld(true);
    }
    stumps.push({ doll, bone: srcBone, from: aj, age: 0, ttl: GORE.stumpSeconds * (0.7 + Math.random() * 0.6) });
    return true;
  }

  return {
    /**
     * A bot's wound (bot-referee.js `onWound`): `lost` hit points, `at` the
     * attacker's place (a blast's centre for a splash), `opts` the referee's
     * (`hit`, `splash`, `raw`, `weapon`), `armor` his.
     */
    wound(playerId, lost, at, opts = {}, armor = null) {
      if (!GORE_ON) return null;
      const who = page.world?.player?.(playerId);
      const s = who?.soldier;
      if (!s) return null;
      // Local mod: a man in a vehicle bleeds and breaks as the engine draws
      // him, not at all: shot in his seat he slumps there, and the hull that
      // blows up takes its crew with it (the owner: a landing craft full of
      // men threw limbs and blood over the water, and it cost the frame).
      // His on-foot soldier is parked where he climbed in, so a spray here
      // also landed on the wrong spot.
      if (opts.inHull || opts.hit?.seated || who.occupancy || who.vehicle) {
        pending.delete(playerId);
        return null;
      }
      const maxHp = armor?.maxHitPoints > 0 ? armor.maxHitPoints : 100;
      const raw = Number.isFinite(opts.raw) ? opts.raw : lost;
      const ratio = raw / maxHp;
      const chestH = s.stance === 'prone' ? 0.25 : s.stance === 'crouch' ? 0.75 : 1.15;
      const chest = new THREE.Vector3(s.x, s.y + chestH, s.z);
      let point = chest, dir = null;
      if (opts.splash && at) {
        dir = new THREE.Vector3().subVectors(chest, new THREE.Vector3(at[0] ?? at.x, at[1] ?? at.y, at[2] ?? at.z));
      } else if (opts.hit?.travel) {
        dir = new THREE.Vector3(...opts.hit.travel);
        if (opts.hit.point) point = new THREE.Vector3(...opts.hit.point);
      }
      if (!dir || dir.lengthSq() < 1e-8) dir = new THREE.Vector3(Math.random() - 0.5, 0.3, Math.random() - 0.5);
      dir.normalize();
      GORE_STATS.wounds.push({ weapon: opts.weapon ?? null, raw: Math.round(raw * 10) / 10, lost: Math.round(lost * 10) / 10,
                               dist: Number.isFinite(opts.dist) ? Math.round(opts.dist * 10) / 10 : null, radius: opts.radius ?? null,
                               ratio: Math.round(ratio * 100) / 100, splash: !!opts.splash, bone: opts.hit?.bone ?? null,
                               killed: !!armor?.destroyed });
      if (GORE_STATS.wounds.length > 64) GORE_STATS.wounds.shift();
      if (near(point.x, point.y, point.z)) bleed(point, dir, opts.splash ? ratio * 1.5 : ratio);
      if (armor?.destroyed) {
        // How near the blast's centre, from the splash's own distance and
        // radius, else the attacker's place (the blast's centre) and 6 m.
        let close = 0;
        if (opts.splash) {
          const r = opts.radius > 0 ? opts.radius : 6;
          const dist = Number.isFinite(opts.dist) ? opts.dist
            : at ? Math.hypot(s.x - (at[0] ?? at.x), s.y + 0.9 - (at[1] ?? at.y), s.z - (at[2] ?? at.z)) : r;
          close = Math.max(0, 1 - dist / r);
        }
        // Which law the round answers to (`severFor` `cls`).
        const cls = woundClass(opts);
        pending.set(playerId, { ratio, close, cls, splash: !!opts.splash, part: partOf(opts.hit?.bone),
                                blast: opts.splash && at ? new THREE.Vector3(at[0] ?? at.x, at[1] ?? at.y, at[2] ?? at.z) : null,
                                dir, t: performance.now(), pieceThrow: GORE.pieceThrow[opts.weapon] ?? null });
      }
      return { dir, part: partOf(opts.hit?.bone), ratio, splash: !!opts.splash };
    },

    /**
     * A bot's body goes down (bot-visuals.js `killBot`): his ragdoll `doll`
     * (null for a death clip), his figure `scene` and the corpse's `group`.
     * The wound that killed him decides what he loses; every body bleeds a
     * pool where it rests.
     */
    death(playerId, { doll = null, scene = null, group = null } = {}) {
      const d = pending.get(playerId);
      pending.delete(playerId);
      if (!GORE_ON || !group) return;
      const p = group.position;
      if (!near(p.x, p.y, p.z)) return;
      let severed = 0;
      if (SEVER_ON && d && scene && performance.now() - d.t < 1000) {
        // A ragdoll, else the clip corpse itself (a death past the ragdoll
        // budget or range: a sniper's man at 200 m still loses his head).
        const body = doll ?? clipBody(scene);
        // From the corpse's group down: a man who was seated was hidden, and
        // his group's matrix still stood wherever he was last drawn. Limbs cut
        // from that drew as strings hundreds of metres long (the owner's
        // landing boats).
        group.updateWorldMatrix(true, true);
        scene.updateMatrixWorld(true);
        let nearBlast = null;
        if (d.blast) nearBlast = LIMBS.map(l => body.joint(l.joint)?.distanceTo(d.blast) ?? 9);
        const push = d.dir.clone();
        pieceCap = d.pieceThrow ?? PIECE_THROW;
        for (const name of severFor({ ratio: d.ratio, close: d.close, splash: d.splash, part: d.part, near: nearBlast, cls: d.cls })) {
          // A round's headshot caves the head in some of the time instead.
          if (name === 'head' && !d.splash && d.part === 'head' && Math.random() < GORE.crushShare) {
            if (crush(body, scene, push)) severed++;
            continue;
          }
          if (sever(body, scene, name, push)) severed++;
        }
        pieceCap = PIECE_THROW;
      }
      pools.push({ doll, group, size: 0.8 + Math.min(0.9, severed * 0.25) + Math.random() * 0.4, age: 0, done: false });
    },

    /** One frame. */
    tick(dt) {
      if (!built || dt <= 0) return;
      // Droplets fall and land; a few landing leave a spot.
      for (let i = drops.n - 1; i >= 0; i--) {
        drops.life[i] += dt;
        const o = i * 3;
        drops.vel[o + 1] -= 9.81 * dt;
        drops.pos[o] += drops.vel[o] * dt;
        drops.pos[o + 1] += drops.vel[o + 1] * dt;
        drops.pos[o + 2] += drops.vel[o + 2] * dt;
        if (drops.pos[o + 1] <= drops.floor[i]) {
          if (Math.random() < 0.06) floorSplat(drops.pos[o], drops.pos[o + 1] + 0.1, drops.pos[o + 2], 0.08 + Math.random() * 0.14);
          removeParticle(drops, i);
          continue;
        }
        if (drops.life[i] > drops.ttl[i]) removeParticle(drops, i);
      }
      for (let i = mist.n - 1; i >= 0; i--) {
        mist.life[i] += dt;
        const o = i * 3, t = mist.life[i] / mist.ttl[i];
        mist.pos[o] += mist.vel[o] * dt;
        mist.pos[o + 1] += mist.vel[o + 1] * dt;
        mist.pos[o + 2] += mist.vel[o + 2] * dt;
        mist.vel[o] *= 0.94; mist.vel[o + 2] *= 0.94;
        mist.col[i * 4 + 3] = 0.5 * (1 - t);
        if (t >= 1) removeParticle(mist, i);
      }
      for (const pool of [drops, mist]) {
        pool.points.geometry.setDrawRange(0, pool.n);
        pool.points.geometry.attributes.position.needsUpdate = true;
        pool.points.geometry.attributes.color.needsUpdate = true;
      }
      // Stumps spurt, in beats.
      for (let i = stumps.length - 1; i >= 0; i--) {
        const st = stumps[i];
        st.age += dt;
        if (st.age > st.ttl) { stumps.splice(i, 1); continue; }
        const beat = Math.max(0, Math.sin(st.age * 9)) * (1 - st.age / st.ttl);
        const n = Math.round(beat * 3);
        if (!n) continue;
        const at = st.bone.getWorldPosition(_v);
        const from = st.doll.joint('pelvis');
        const dir = _w.subVectors(at, from ?? at).normalize();
        const floor = groundUnder(at.x, at.y, at.z);
        for (let k = 0; k < n; k++) {
          const sp = 1 + Math.random() * 2.2 * beat;
          addParticle(drops, at.x, at.y, at.z, (dir.x + (Math.random() - 0.5) * 0.4) * sp, (dir.y + 0.5) * sp,
                      (dir.z + (Math.random() - 0.5) * 0.4) * sp, 1.5, floor, 0.32, 0.01, 0.01, 1);
        }
      }
      // Chunks fly, land and lie.
      for (let i = chunkList.length - 1; i >= 0; i--) {
        const c = chunkList[i];
        c.age += dt;
        if (!c.still) {
          c.v.y -= 9.81 * dt;
          c.p.addScaledVector(c.v, dt);
          c.angle += c.spin * dt;
          if (c.p.y - c.size <= c.floor) {
            // Local mod: the floor where it came down, not where it was
            // thrown from (a chunk off a jeep's side falls past its roof).
            const here = groundUnder(c.p.x, c.p.y + c.size, c.p.z);
            if (here < c.floor - 0.05) { c.floor = here; continue; }
            c.p.y = c.floor + c.size * 0.6;
            if (Math.abs(c.v.y) < 1.2) c.still = true;
            c.v.set(c.v.x * 0.4, -c.v.y * 0.25, c.v.z * 0.4);
            c.spin *= 0.5;
          }
        }
        const fade = Math.min(1, (GORE.chunkSeconds - c.age) / 2);
        if (fade <= 0) { _m.makeScale(0, 0, 0); chunks.setMatrixAt(c.i, _m); chunkList.splice(i, 1); chunks.instanceMatrix.needsUpdate = true; continue; }
        _q.setFromAxisAngle(c.axis, c.angle);
        _m.compose(c.p, _q, _s.set(c.size * fade, c.size * 0.7 * fade, c.size * fade));
        chunks.setMatrixAt(c.i, _m);
        chunks.instanceMatrix.needsUpdate = true;
      }
      // Pools under the bodies once they lie still.
      for (let i = pools.length - 1; i >= 0; i--) {
        const pl = pools[i];
        pl.age += dt;
        if (pl.done) { pools.splice(i, 1); continue; }
        const resting = pl.doll ? pl.doll.asleep : pl.age > 1.5;
        if (!resting) { if (pl.age > 10) pools.splice(i, 1); continue; }
        const at = pl.doll ? pl.doll.joint('pelvis') ?? pl.group.position : pl.group.position;
        floorSplat(at.x, at.y + 0.3, at.z, pl.size, pl.size / 9);
        GORE_STATS.pools++;
        pl.done = true;
      }
      // Decals age, pools spread.
      for (let i = decalList.length - 1; i >= 0; i--) {
        const d = decalList[i];
        d.age += dt;
        if (d.age >= d.ttl) {
          _m.makeScale(0, 0, 0);
          decals.setMatrixAt(d.i, _m);
          decals.instanceMatrix.needsUpdate = true;
          decalList.splice(i, 1);
          continue;
        }
        if (d.grow > 0 && d.now < d.size) {
          d.now = Math.min(d.size, d.now + d.grow * dt);
          writeDecal(d);
        } else if (d.ttl - d.age < 3) writeDecal(d);
      }
      bakeBudget = 1;
      for (let i = pieces.length - 1; i >= 0; i--) stepPiece(pieces[i], dt);
      cullPieces();
    },

    /** Compiled at load (map.html `warmLateFx`): the first wound of a match built these in play, 30 ms each. */
    prewarm() { return GORE_ON && attach() ? [drops.points, mist.points, decals, chunks, cap(1)] : []; },
    /** Debug: counts and the last wounds. */
    stats() {
      return { ...GORE_STATS, wounds: GORE_STATS.wounds.slice(-24), drops: drops?.n ?? 0, mist: mist?.n ?? 0,
               decals: decalList.length, chunks: chunkList.length, pieces: pieces.length, stumps: stumps.length };
    },
    /** Debug: `n` flesh chunks out of `at` [x, y, z] about `dir`. */
    gibsAt(at, dir = [0, 1, 0], n = 12, speed = 4) {
      gibs(new THREE.Vector3(...at), new THREE.Vector3(...dir).normalize(), n, speed);
    },
    /** Debug: each chunk's height over the fixed ground under it, and whether it lies still. */
    chunkHeights() {
      return chunkList.map(c => ({ still: c.still, over: +(c.p.y - groundUnder(c.p.x, c.p.y + c.size, c.p.z)).toFixed(2) }));
    },
    /** Debug: blood at `at` [x, y, z] along `dir`. */
    bleedAt(at, dir = [0, 0, 1], k = 1) { bleed(new THREE.Vector3(...at), new THREE.Vector3(...dir).normalize(), k); },
  };
}
