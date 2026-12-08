// Local mod (features/breakable-fences): the wooden post-and-rail fence
// (`eu_fence_m1`, on 12 vanilla and 8 expansion levels) breaks when a hull
// drives through it, a blast goes off by it, or heavy fire hits it.
//
// The owner, 2026-12-07: "make it destructible to heavy fire, explosions and
// vehicle running through it. So some physics are activated once something big
// enough hits it. 6 wooden planks and some collision stuff, the collision gets
// disabled and despawned when this fence is ruined."
//
// A standing fence is the level's own baked one, untouched: its LOD rungs, the
// static batch and the frozen matrices. The owner's file
// (`models/eu_fence_m1.break.glb`) is the same 104 triangles cut into two
// rails and four posts, so nothing changes until it breaks. Then the baked
// fence leaves the scene (the batcher stops drawing a member with no scene
// above it, its shadow too), its collision owner is switched off (rounds, men,
// hulls and the bots' copy, `ai-transfer.js` `packColliderTick`), and the six
// pieces fly as small rigid boxes against the ground, rest, and sink away.
//
// Hulls: `body-statics.js` asks `breakThrough` at every hull and wheel contact
// with a static, beside the barbed wire's veto; a fence hit at `FENCE_BREAK.
// driveSpeed` or faster breaks and the contact is skipped, so the hull rolls
// on through. Slower, it is a fence. Blasts and rounds come from `map.html`'s
// impact paths, beside `destructibles`.
//
// Props (`FENCE_BREAK.kinds`: barrels, crates, tables, chairs, signs, and for
// a hull of 10,000 or more, telegraph poles and carts) are thrown whole the
// same way: the baked prop leaves, a copy of its drawn meshes is shoved from
// the point the hull met it. Only props placed on their own: a crate inside a
// building's or a supply depot's Interior bundle stays where it is.
//
// Off in a room or on a server (`?room`, `?sidecar`): the break is local and a
// server would still have the fence. `?fencebreak=0` turns it off.

import * as THREE from './vendor/three.module.js';

export const FENCE_BREAK = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('fencebreak') !== '0',
  /** What breaks or is shoved, by template (the baked root's `extras.geometry`,
   *  lower case; `kindOf`). `pieces`: the owner's cut file, thrown as its
   *  pieces; without one the object itself is thrown whole. `minMass`: the
   *  least hull mass that does it (retail units: a Willys or Kubelwagen 2,500,
   *  a Lynx 3,600, a half-track 15,000, a tank 25,000); a lighter hull is
   *  stopped. `speed`: the least contact speed (m/s). `blast`: a blast throws
   *  it; `rounds`: rounds wear it down. */
  kinds: {},
  /** A fence's hit points against rounds, and what each kind takes off. A
   *  hull's or emplacement's gun (`heavy`) breaks it at once; an MG in about
   *  a dozen hits; a rifle's dozen too; a pistol hardly. */
  hp: 12,
  round: { heavy: 12, mg: 1, rifle: 1, smg: 0.4, pistol: 0.25 },
  /** A blast breaks a fence within `blastScale * splashRadius + blastBase` m
   *  of its box (a hand grenade's 10 m splash: 4 m; a bazooka's 3: 1.6 m). */
  blastScale: 0.35,
  blastBase: 0.5,
  /** The most pieces lying about; the oldest go first. */
  maxPieces: 160,
  /** Seconds a piece lies at rest before it sinks, and how long it sinks. */
  rest: 40,
  sink: 3,
  gravity: -9.81,
  restitution: 0.15,
  friction: 0.6,
};

// The owner, 2026-12-07, with shots of barrels, a crate and a telegraph pole:
// "Pole can be only toppled by a tank and heavy vehicles, jeeps can't topple
// them, barrels can be toppled by all vehicles, same with crates. Probably
// some other objects we should make movable by vehicles". Left standing on
// purpose: the ammo and medic boxes (working supply depots), sandbags, stone
// walls and bridges (cover and structure), bushes.
const LIGHT = { minMass: 0, speed: 1, blast: true };
const HEAVY = { minMass: 10000, speed: 1, blast: false };
// A telegraph pole is planted: it is not thrown, it goes over at its foot like
// a felled tree (the owner: "they should tip over more than just fly away like
// some lightweight object, these are well grounded to the ground").
const PLANTED = { ...HEAVY, topple: true };
FENCE_BREAK.kinds = {
  eu_fence_m1: { pieces: 'eu_fence_m1.break.glb', minMass: 0, speed: 2, blast: true, rounds: true },
  // Barrels, drums, crates and boxes.
  stebarrel1_m1: LIGHT, stebarrel2_m1: LIGHT, eubarrel_m1: LIGHT, cabledrm_m1: LIGHT,
  stecrate1_m1: LIGHT, stecrate2_m1: LIGHT, military_boxw3_m1: LIGHT, repport_box1_m1: LIGHT,
  // Tables and chairs.
  civiltable_m1: LIGHT, militable_m1: LIGHT, patable_m1: LIGHT, eutable_m1: LIGHT,
  euchair_m1: LIGHT, euchair02_m1: LIGHT, euchair03: LIGHT, pachair_m1: LIGHT, milichair_m1: LIGHT,
  // Telegraph poles and the farm carts: a tank's or a half-track's job.
  telepole_m1: PLANTED, eu_cart_m1: HEAVY, eu_cart_2wheel_m1: HEAVY,
};
/** Road signs (`sign_04b_m1` and the like) on their posts. */
const SIGN = /^sign_\d+[a-z]?_m1$/;
export function kindOf(template) {
  const t = String(template ?? '').toLowerCase();
  return FENCE_BREAK.kinds[t] ?? (SIGN.test(t) ? LIGHT : null);
}

const STEP = 1 / 60;
const UP = new THREE.Vector3(0, 1, 0);

export function createFenceBreak(page) {
  const online = typeof location !== 'undefined'
    && /[?&](room|sidecar)=/.test(location.search);
  const on = FENCE_BREAK.on && !online;
  /** The level's fences: { node, parent, owner, inv, center, radius, box, hp, broken, template }. */
  let fences = [];
  let byOwner = new Map();
  let seenRoot = null;
  let scanned = false;
  const kits = new Map();      // template -> Promise<kit|null>
  const ready = new Map();     // template -> kit
  const pieces = [];
  const queue = [];            // breaks waiting on their kit
  let acc = 0;
  const stats = { fences: 0, props: 0, broken: 0, pieces: 0, byDrive: 0, byBlast: 0, byRound: 0 };

  const _p = new THREE.Vector3(), _q = new THREE.Vector3(), _r = new THREE.Vector3();
  const _m = new THREE.Matrix4(), _m3 = new THREE.Matrix3(), _rot = new THREE.Matrix3();

  function loadKit(template) {
    if (kits.has(template)) return kits.get(template);
    const file = kindOf(template).pieces;
    const p = page.loader.loadAsync(`models/${file}${page.bust?.() ?? ''}`)
      .then(gltf => { const kit = makeKit(gltf.scene); ready.set(template, kit); return kit; })
      .catch(err => { console.warn(`fence-break: ${file}:`, err?.message ?? err); return null; });
    kits.set(template, p);
    return p;
  }

  /** The pieces of the owner's file, each centred on its own box, and the
   *  collision box the fence is hit-tested against. */
  function makeKit(root) {
    root.updateMatrixWorld(true);
    const kit = { parts: [], box: new THREE.Box3() };
    let strip = null;
    root.traverse(o => {
      if (!o.isMesh) return;
      if (/collision/i.test(o.name)) {
        o.geometry.computeBoundingBox();
        kit.box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
        return;
      }
      const geom = o.geometry.clone().applyMatrix4(o.matrixWorld);
      // The root's own mesh is a sliver of the top rail's underside left when
      // the rails were separated: it goes with the top rail.
      if (o.parent === root && o.children.some(c => /collision/i.test(c.name))) { strip = geom; return; }
      geom.computeBoundingBox();
      const c = geom.boundingBox.getCenter(new THREE.Vector3());
      geom.translate(-c.x, -c.y, -c.z);
      geom.computeBoundingBox();
      const half = geom.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      kit.parts.push({ geom, center: c, half, material: o.material });
    });
    if (strip && kit.parts.length) {
      const top = kit.parts.reduce((a, b) => (b.center.y > a.center.y ? b : a));
      strip.translate(-top.center.x, -top.center.y, -top.center.z);
      top.extra = strip;
    }
    if (kit.box.isEmpty()) for (const part of kit.parts) {
      kit.box.union(new THREE.Box3(part.center.clone().sub(part.half), part.center.clone().add(part.half)));
    }
    return kit;
  }

  /** A prop thrown whole: its drawn meshes (not its LOD rungs or collision)
   *  in its own frame, made once per template from the first placement. */
  const wholeKits = new Map();
  function wholeKit(f) {
    if (wholeKits.has(f.template)) return wholeKits.get(f.template);
    const node = f.node;
    const inv = f.inv;
    const proto = new THREE.Group();
    const box = new THREE.Box3();
    const skipped = o => {
      for (let a = o; a && a !== node.parent; a = a.parent) {
        if (a.isLOD || a.userData?.lod || a.userData?.collision) return true;
      }
      return false;
    };
    node.traverse(o => {
      if (!o.isMesh || skipped(o)) return;
      const m = new THREE.Mesh(o.geometry, o.material);
      m.matrix.multiplyMatrices(inv, o.matrixWorld);
      m.matrix.decompose(m.position, m.quaternion, m.scale);
      m.castShadow = true;
      m.receiveShadow = true;
      proto.add(m);
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      box.union(o.geometry.boundingBox.clone().applyMatrix4(m.matrix));
    });
    const kit = box.isEmpty() ? null : {
      proto, box,
      center: box.getCenter(new THREE.Vector3()),
      half: box.getSize(new THREE.Vector3()).multiplyScalar(0.5),
    };
    wholeKits.set(f.template, kit);
    return kit;
  }

  /** The level's fences and props, once its collider can name their owners. */
  function scan() {
    const root = page.root();
    const statics = page.collider()?.statics;
    if (!root || !statics) return;
    scanned = true;
    fences = [];
    byOwner = new Map();
    for (const node of root.children) {
      const template = node.userData?.geometry;
      const kind = kindOf(template);
      if (!kind || node.userData?.templateKind !== 'SimpleObject') continue;
      const owner = statics.ownerOf(node);
      if (owner < 0) continue;
      node.updateMatrixWorld(true);
      const f = { node, kind, lods: [], parent: node.parent, owner, template, hp: FENCE_BREAK.hp, broken: false,
                  inv: node.matrixWorld.clone().invert(), center: node.getWorldPosition(new THREE.Vector3()),
                  radius: 9, box: null };
      if (!kind.pieces) {
        const kit = wholeKit(f);
        if (!kit) continue;
        f.box = kit.box;
        f.radius = kit.box.getBoundingSphere(new THREE.Sphere()).radius * Math.max(...node.getWorldScale(_p).toArray())
          + kit.box.getCenter(_q).length();
      }
      fences.push(f);
      byOwner.set(owner, f);
    }
    stats.fences = fences.filter(f => f.kind.pieces).length;
    stats.props = fences.length - stats.fences;
    const templates = new Set(fences.filter(f => f.kind.pieces).map(f => f.template));
    for (const t of templates) {
      loadKit(t).then(kit => {
        if (!kit) return;
        for (const f of fences) if (f.template === t) f.box = kit.box;
      });
    }
  }

  /** How far `point` (world) lies outside fence `f`'s box, in metres (0 inside). */
  function outside(f, point) {
    if (!f.box) return Infinity;
    _p.set(point[0] ?? point.x, point[1] ?? point.y, point[2] ?? point.z).applyMatrix4(f.inv);
    return f.box.distanceToPoint(_p);
  }

  function near(point, reach, fn) {
    const x = point[0] ?? point.x, y = point[1] ?? point.y, z = point[2] ?? point.z;
    for (const f of fences) {
      if (f.broken) continue;
      const dx = f.center.x - x, dy = f.center.y - y, dz = f.center.z - z;
      const r = f.radius + reach;
      if (dx * dx + dy * dy + dz * dz > r * r) continue;
      fn(f);
    }
  }

  /** Fence `f` comes down: out of the scene and the collider, its pieces thrown by `push(piece)`. */
  function breakFence(f, push) {
    if (f.broken) return;
    f.broken = true;
    stats.broken++;
    page.collider()?.statics?.disableOwner?.(f.owner);
    // Its LOD rungs hang off a `THREE.LOD` beside it (`level-statics.js`
    // `lod.part`), drawn past 15 m: they go with it.
    f.lods = f.parent ? f.parent.children.filter(c => c.part === f.node) : [];
    f.node.removeFromParent();
    for (const lod of f.lods) lod.removeFromParent();
    if (!f.kind.pieces) { spawnWhole(f, wholeKit(f), push); return; }
    const kit = ready.get(f.template);
    if (kit) spawn(f, kit, push);
    else loadKit(f.template).then(k => { if (k && f.broken) spawn(f, k, push); });
  }

  function spawn(f, kit, push) {
    const world = f.node.matrixWorld;
    // The level's own shading of the fence (its sun, fog and shade), so a
    // piece looks like the fence it came off; the file's plain one otherwise.
    const shaded = f.node.isMesh && !Array.isArray(f.node.material) ? f.node.material : null;
    for (const part of kit.parts) {
      while (pieces.length >= FENCE_BREAK.maxPieces) drop(pieces[0]);
      const material = shaded ?? part.material;
      const mesh = new THREE.Mesh(part.geom, material);
      if (part.extra) mesh.add(new THREE.Mesh(part.extra, material));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `${f.template} piece`;
      _m.makeTranslation(part.center.x, part.center.y, part.center.z).premultiply(world);
      const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scale = new THREE.Vector3();
      _m.decompose(pos, quat, scale);
      mesh.position.copy(pos);
      mesh.quaternion.copy(quat);
      mesh.scale.copy(scale);
      const h = part.half.clone().multiply(scale);
      const piece = {
        mesh, half: h, v: new THREE.Vector3(), w: new THREE.Vector3(),
        invI: new THREE.Vector3(3 / (h.y * h.y + h.z * h.z), 3 / (h.x * h.x + h.z * h.z), 3 / (h.x * h.x + h.y * h.y)),
        still: 0, rested: 0,
      };
      // A post stands in the ground: lift whatever is under it out first.
      const low = lowestCorner(piece);
      const g = ground(low.x, low.z);
      if (g != null && low.y < g) mesh.position.y += g - low.y + 0.01;
      push(piece);
      page.scene.add(mesh);
      pieces.push(piece);
    }
    stats.pieces = pieces.length;
  }

  /** The prop itself, thrown: a holder at its box's centre, the drawn meshes
   *  under it where they stood. */
  function spawnWhole(f, kit, push) {
    while (pieces.length >= FENCE_BREAK.maxPieces) drop(pieces[0]);
    const holder = new THREE.Group();
    holder.name = `${f.template} piece`;
    const body = kit.proto.clone();
    body.position.copy(kit.center).negate();
    holder.add(body);
    _m.makeTranslation(kit.center.x, kit.center.y, kit.center.z).premultiply(f.node.matrixWorld);
    _m.decompose(holder.position, holder.quaternion, holder.scale);
    const h = kit.half.clone().multiply(holder.scale);
    // A pole or post stands in the ground: the box that falls is the part
    // above it, the buried foot swings up with it.
    const piece = { mesh: holder, half: h };
    const low = lowestCorner(piece);
    const g = ground(low.x, low.z);
    const buried = g != null ? g - low.y : 0;
    if (buried > 0.02 && buried < h.y * 1.6) {
      holder.position.y += buried / 2;
      body.position.y -= buried / 2 / holder.scale.y;
      h.y -= buried / 2;
    }
    Object.assign(piece, {
      v: new THREE.Vector3(), w: new THREE.Vector3(),
      invI: new THREE.Vector3(3 / (h.y * h.y + h.z * h.z), 3 / (h.x * h.x + h.z * h.z), 3 / (h.x * h.x + h.y * h.y)),
      still: 0, rested: 0,
    });
    push(piece);
    page.scene.add(holder);
    pieces.push(piece);
    stats.pieces = pieces.length;
  }

  /** A planted piece goes over about its foot, toward the hull's way: a
   *  hinge on the ground, gravity doing the rest (a rod about its end,
   *  `3g/2L sin a`), the push only starting the lean. It stops where its top
   *  meets the ground, with a small bounce. */
  function startTopple(piece, v, speed) {
    const m = piece.mesh;
    const dir = new THREE.Vector3(v.x, 0, v.z);
    if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
    dir.normalize();
    const g = ground(m.position.x, m.position.z) ?? m.position.y - piece.half.y;
    const pivot = new THREE.Vector3(m.position.x, g, m.position.z);
    const top = new THREE.Vector3(0, piece.half.y, 0).applyQuaternion(m.quaternion).add(m.position);
    piece.topple = {
      pivot, axis: new THREE.Vector3().crossVectors(UP, dir).normalize(),
      offset: m.position.clone().sub(pivot), q0: m.quaternion.clone(),
      L: Math.max(1, top.distanceTo(pivot)), a: 0,
      w: Math.min(0.9, Math.max(0.25, speed * 0.08)),
    };
  }

  const _qa = new THREE.Quaternion();
  function stepTopple(piece, dt) {
    const t = piece.topple, m = piece.mesh;
    t.w += 1.5 * -FENCE_BREAK.gravity / t.L * Math.sin(t.a) * dt;
    t.a += t.w * dt;
    _qa.setFromAxisAngle(t.axis, t.a);
    m.quaternion.copy(t.q0).premultiply(_qa);
    m.position.copy(t.offset).applyQuaternion(_qa).add(t.pivot);
    // Its top against the ground there.
    _q.set(0, piece.half.y, 0).applyQuaternion(m.quaternion).add(m.position);
    const g = ground(_q.x, _q.z);
    const lying = t.a > Math.PI * 0.75 || (g != null && _q.y - Math.max(piece.half.x, piece.half.z) <= g);
    if (!lying || t.w <= 0) return;
    if (t.w > 0.8) { t.w *= -0.18; return; }
    piece.rested = 1e-6;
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

  const CORNERS = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) CORNERS.push([sx, sy, sz]);
  function lowestCorner(piece) {
    let best = null;
    for (const [sx, sy, sz] of CORNERS) {
      _q.set(sx * piece.half.x, sy * piece.half.y, sz * piece.half.z)
        .applyQuaternion(piece.mesh.quaternion).add(piece.mesh.position);
      if (!best || _q.y < best.y) best = _q.clone();
    }
    return best;
  }

  function rand(a, b) { return a + Math.random() * (b - a); }
  function spin(piece, k) {
    piece.w.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(k);
  }

  /** World inverse inertia times `t` (unit mass, box). */
  function invInertia(piece, t, out) {
    _rot.setFromMatrix4(_m.makeRotationFromQuaternion(piece.mesh.quaternion));
    out.copy(t).applyMatrix3(_m3.copy(_rot).transpose());
    out.multiply(piece.invI);
    return out.applyMatrix3(_rot);
  }

  const _rn = new THREE.Vector3(), _vel = new THREE.Vector3(), _t = new THREE.Vector3(), _tmp = new THREE.Vector3();
  function stepPiece(piece, dt) {
    const m = piece.mesh;
    if (piece.rested > 0) {
      piece.rested += dt;
      if (piece.rested > FENCE_BREAK.rest) {
        m.position.y -= dt * 0.4;
        if (piece.rested > FENCE_BREAK.rest + FENCE_BREAK.sink) drop(piece);
      }
      return;
    }
    if (piece.topple) { stepTopple(piece, dt); return; }
    piece.v.y += FENCE_BREAK.gravity * dt;
    m.position.addScaledVector(piece.v, dt);
    const wl = piece.w.length();
    if (wl > 1e-6) {
      _q.copy(piece.w).divideScalar(wl);
      m.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(_q, wl * dt)).normalize();
    }
    // The ground under each corner: an impulse at each one below it.
    let deepest = 0, touching = false;
    for (const [sx, sy, sz] of CORNERS) {
      _r.set(sx * piece.half.x, sy * piece.half.y, sz * piece.half.z).applyQuaternion(m.quaternion);
      const px = m.position.x + _r.x, py = m.position.y + _r.y, pz = m.position.z + _r.z;
      const g = ground(px, pz);
      if (g == null || py >= g) continue;
      touching = true;
      deepest = Math.max(deepest, g - py);
      _vel.copy(piece.w).cross(_r).add(piece.v);
      const vn = _vel.dot(UP);
      if (vn >= 0) continue;
      _rn.copy(_r).cross(UP);
      const k = 1 + invInertia(piece, _rn, _tmp).cross(_r).dot(UP);
      const j = -(1 + FENCE_BREAK.restitution) * vn / k;
      piece.v.addScaledVector(UP, j);
      piece.w.add(invInertia(piece, _rn, _tmp).multiplyScalar(j));
      // Friction against the slide at that corner, up to mu times the push.
      _vel.copy(piece.w).cross(_r).add(piece.v);
      _t.copy(_vel).addScaledVector(UP, -_vel.dot(UP));
      const vt = _t.length();
      if (vt > 1e-4) {
        _t.divideScalar(vt);
        _rn.copy(_r).cross(_t);
        const kt = 1 + invInertia(piece, _rn, _tmp).cross(_r).dot(_t);
        const jt = Math.min(vt / kt, FENCE_BREAK.friction * j);
        piece.v.addScaledVector(_t, -jt);
        piece.w.add(invInertia(piece, _rn, _tmp).multiplyScalar(-jt));
      }
    }
    if (deepest > 0) m.position.y += deepest * 0.8;
    if (touching) { piece.v.multiplyScalar(0.995); piece.w.multiplyScalar(0.98); }
    if (touching && piece.v.lengthSq() < 0.04 && piece.w.lengthSq() < 0.09) {
      piece.still += dt;
      if (piece.still > 0.5) { piece.rested = 1e-6; piece.v.set(0, 0, 0); piece.w.set(0, 0, 0); }
    } else piece.still = 0;
    // shortcut: pieces meet the ground only, not walls or decks; add the collider's cast if one lands inside a building.
    if (m.position.y < -1000) drop(piece);
  }

  const api = {
    stats: () => ({ ...stats, pieces: pieces.length, kitsReady: ready.size }),
    fences: () => fences,

    /** `body-statics.js`, through `WorldCollider.breakThrough`: a hull's
     *  contact with static `owner` at `vRel` (m/s) and `at`. True when it went
     *  through (the contact is skipped). */
    breakThrough(owner, vRel, at, mass = Infinity) {
      if (!on) return false;
      const f = byOwner.get(owner);
      if (!f) return false;
      // Broken this tick: the probe's candidates were gathered before the
      // owner went off (`castAmong` does not ask), so its other vertices still
      // meet the fence.
      if (f.broken) return true;
      if (!((mass ?? Infinity) >= f.kind.minMass)) return false;
      const speed = Math.hypot(vRel[0], vRel[1], vRel[2]);
      if (speed < f.kind.speed) return false;
      stats.byDrive++;
      const v = new THREE.Vector3(vRel[0], vRel[1], vRel[2]);
      const hit = new THREE.Vector3(at[0], at[1], at[2]);
      if (f.kind.topple) {
        breakFence(f, piece => startTopple(piece, v, speed));
        return true;
      }
      if (!f.kind.pieces) {
        // Shoved at the point the hull met it: a pole struck low goes over,
        // a barrel tumbles off ahead of the hull.
        breakFence(f, piece => {
          const push = v.clone().multiplyScalar(1.2);
          if (push.length() > 14) push.setLength(14);
          push.addScaledVector(UP, rand(1, 2.5));
          piece.v.add(push);
          _r.subVectors(hit, piece.mesh.position);
          piece.w.add(invInertia(piece, _rn.copy(_r).cross(push), _tmp));
          if (piece.w.length() > 10) piece.w.setLength(10);
        });
        return true;
      }
      breakFence(f, piece => {
        const d = piece.mesh.position.distanceTo(hit);
        const k = Math.max(0.15, 1 - d / 8);
        piece.v.copy(v).multiplyScalar(0.7 * k).addScaledVector(UP, rand(1, 3) * k);
        spin(piece, rand(1, 4) * k + 0.6);
      });
      return true;
    },

    /** A blast at `at` of splash `radius`. */
    blast(at, radius) {
      if (!on || !(radius > 0) || !fences.length) return;
      const reach = FENCE_BREAK.blastScale * radius + FENCE_BREAK.blastBase;
      const c = new THREE.Vector3(at[0] ?? at.x, at[1] ?? at.y, at[2] ?? at.z);
      near(at, reach, f => {
        if (!f.kind.blast || outside(f, at) > reach) return;
        stats.byBlast++;
        breakFence(f, piece => {
          const d = piece.mesh.position.distanceTo(c);
          const k = Math.max(0.2, 1 - d / (reach + 8));
          piece.v.subVectors(piece.mesh.position, c).setY(0).normalize()
            .addScaledVector(UP, 0.8).normalize().multiplyScalar(rand(6, 12) * k);
          spin(piece, rand(3, 9) * k);
        });
      });
    },

    /** A round struck `point` along `dir`, fired by a weapon of `kind`
     *  (`destructibles.round`'s kinds). */
    round(point, dir, kind) {
      if (!on || !fences.length || !point) return;
      const dmg = FENCE_BREAK.round[kind] ?? FENCE_BREAK.round.smg;
      near(point, 0.5, f => {
        if (!f.kind.rounds || outside(f, point) > 0.3) return;
        f.hp -= dmg;
        if (f.hp > 0) return;
        stats.byRound++;
        const p = new THREE.Vector3(point[0], point[1], point[2]);
        const d0 = dir ? new THREE.Vector3(dir[0], dir[1], dir[2]).normalize() : new THREE.Vector3();
        breakFence(f, piece => {
          const k = Math.max(0.1, 1 - piece.mesh.position.distanceTo(p) / 6);
          piece.v.copy(d0).multiplyScalar(5 * k).addScaledVector(UP, rand(0.5, 2) * k);
          spin(piece, rand(1, 5) * k + 0.5);
        });
      });
    },

    /** A new round: every fence stands again, the pieces gone. */
    reset() {
      for (const piece of [...pieces]) drop(piece);
      for (const f of fences) {
        if (!f.broken) { f.hp = FENCE_BREAK.hp; continue; }
        f.broken = false;
        f.hp = FENCE_BREAK.hp;
        if (!f.node.parent && f.parent) f.parent.add(f.node);
        for (const lod of f.lods) if (!lod.parent && f.parent) f.parent.add(lod);
        page.collider()?.statics?.enableOwner?.(f.owner);
      }
    },

    tick(dt) {
      if (!on) return;
      const root = page.root();
      if (root !== seenRoot) {
        seenRoot = root;
        scanned = false;
        fences = [];
        byOwner = new Map();
        for (const piece of [...pieces]) drop(piece);
      }
      if (!scanned) scan();
      // The hulls' contacts ask the collider (`staticProbe().breakThrough`);
      // map.html hands it this module's and sandbag-break.js's as one.
      const collider = page.collider();
      if (collider && !collider.breakThrough) collider.breakThrough = api.breakThrough;
      if (!pieces.length) { acc = 0; return; }
      acc = Math.min(acc + Math.min(dt, 0.1), 0.1);
      while (acc >= STEP) {
        acc -= STEP;
        for (let i = pieces.length - 1; i >= 0; i--) if (pieces[i]) stepPiece(pieces[i], STEP);
      }
    },
  };
  return api;
}
