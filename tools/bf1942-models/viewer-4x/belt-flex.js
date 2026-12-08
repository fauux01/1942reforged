// Local mod: tank belts that ride their road wheels (the owner, 2026-11-29:
// "the tank track wheels go through the tank tracks").
//
// Retail skins each belt to its road wheels: `AnimatedBundle::
// updateAnimations` gives bone k the translation of the child the k-th
// `useAsBone` names, its rotation discarded (ledger TANK-19), and the belt's
// `.skn` ties each vertex of its bottom run to one bone. The exporter ships
// the belt rigid, so a road wheel its spring lifted (`tracked-vehicle.js`
// `#applyWheels`, `wheel-snap.js`) rose through it. Its `.skn` describes a
// denser bottom run than the exported mesh (on the Sherman 422 vertices against
// 289, of which 120 meet one), so the weights are built here instead, from
// the belt's own shape: every vertex of the bottom run follows the road wheels
// either side of it, by how far along it lies, at full strength up to the
// wheels' axles and none from `topShare` of a wheel's radius over them; past
// the end wheels it fades out over `endFade` m toward the sprocket and the
// idler, which no spring moves. Only the picture, and only the vertical, as
// the bones' translation is what the springs change.
//
// The road wheels are the belt bundle's `Spring` children (each one a
// `useAsBone` in the data). A wheel's rest is its authored position, kept on
// the node (`userData.wheelRest`) by whichever of this and `wheel-snap.js`
// sees it first. `?beltflex=0` keeps the belts rigid.
//
// The seat (2026-11-30, the owner: "the wheels are spinning, but they go
// through the tracks"): a wheel's authored rest is its spring at full
// length, unloaded. On the Panzer IV that puts the road wheels' bottoms 19
// cm under the belt's bottom run and 9 cm under the ground on Berlin, while
// the belt itself sits on the ground; under the hull's weight the game's
// springs would be pressed up into it, but a parked hull is drawn as the
// level placed it. So each belt measures, once, how far its road wheels must
// rise to rest on the inside of its bottom run (`seat`, the median over its
// wheels, never below 0), draws every wheel at least that high, and bends
// only for the lift beyond it. A belt whose wheels already sit in it has a
// seat of 0 and is drawn as before. `?beltseat=0` turns the seat off.

import * as THREE from './vendor/three.module.js';

export const BELT_FLEX = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('beltflex') !== '0',
  /** Farthest from the camera a belt is bent (m). */
  range: 150,
  /** How often new hulls are looked for (s). */
  rebuild: 3,
  /** A vertex follows fully at or below the wheels' axles, and not at all
   *  this share of a wheel's radius above them. */
  topShare: 0.6,
  /** Past the end road wheels, the pull fades out over this (m). */
  endFade: 0.6,
  /** Raise the road wheels onto the inside of the belt's bottom run. */
  seat: typeof location === 'undefined' || new URLSearchParams(location.search).get('beltseat') !== '0',
  /** How far along the belt (m) its vertices count as under a wheel. */
  seatReach: 0.12,
  /** The thickest a belt's bottom run is taken to be (m). */
  seatThick: 0.08,
};

/**
 * How far (in the belt bundle's frame, m) the road wheels must rise from
 * their rest to rest on the inside of the belt's bottom run: for each wheel,
 * the inside of the run under it (the highest belt vertex within `thick` of
 * the run's lowest, among those under its axle within `reach` along the
 * belt), less the wheel's own bottom; the median of those, never below 0. `beltYZ` is
 * the belt's vertices as `[y, z]` pairs, `wheels` `{ y, z, r }` (axle height,
 * place along the belt, radius). A wheel whose size is far from the others'
 * (a dummy carrying an emitter) is left out.
 */
export function beltSeat(beltYZ, wheels, reach = BELT_FLEX.seatReach, thick = BELT_FLEX.seatThick) {
  if (!wheels.length || !beltYZ.length) return 0;
  const radii = wheels.map(w => w.r).sort((a, b) => a - b);
  const typical = radii[radii.length >> 1];
  const seats = [];
  for (const w of wheels) {
    if (!(w.r > typical * 0.6 && w.r < typical * 1.6)) continue;
    // The run under the wheel: its lowest point, and its inside the highest
    // point within `thick` of that, so the guide horns that stand up between
    // the wheels (the T-34's, 12 cm over the run) are not taken for it.
    const under = [];
    for (let i = 0; i < beltYZ.length; i += 2) {
      const y = beltYZ[i], z = beltYZ[i + 1];
      if (Math.abs(z - w.z) < reach && y < w.y) under.push(y);
    }
    if (!under.length) continue;
    const low = Math.min(...under);
    const inner = Math.max(...under.filter(y => y <= low + thick));
    seats.push(inner - (w.y - w.r));
  }
  if (!seats.length) return 0;
  seats.sort((a, b) => a - b);
  return Math.max(0, seats[seats.length >> 1]);
}

/** The authored position of a wheel node, kept on it the first time it is seen. */
export function wheelRest(node) {
  if (!node.userData.wheelRest) node.userData.wheelRest = node.position.clone();
  return node.userData.wheelRest;
}

const _box = new THREE.Box3(), _c = new THREE.Vector3(), _w = new THREE.Vector3();

/** Each belt vertex's two wheels and their pulls (`idxA/idxB`, `wA/wB`). */
export function beltWeights(positions, wheels, { topShare = BELT_FLEX.topShare, endFade = BELT_FLEX.endFade } = {}) {
  const n = positions.length / 3;
  const idxA = new Uint8Array(n), idxB = new Uint8Array(n);
  const wA = new Float32Array(n), wB = new Float32Array(n);
  const order = wheels.map((w, i) => ({ i, z: w.z, y: w.y, r: w.r })).sort((a, b) => a.z - b.z);
  if (!order.length) return { idxA, idxB, wA, wB };
  const axle = order.reduce((s, w) => s + w.y, 0) / order.length;
  const radius = order.reduce((s, w) => s + w.r, 0) / order.length;
  const top = axle + radius * topShare;
  const first = order[0], last = order[order.length - 1];
  for (let v = 0; v < n; v++) {
    const y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    const f = y <= axle ? 1 : y >= top ? 0 : (top - y) / (top - axle);
    if (f <= 0) continue;
    if (z <= first.z) {
      idxA[v] = idxB[v] = first.i;
      wA[v] = f * Math.max(0, 1 - (first.z - z) / endFade);
    } else if (z >= last.z) {
      idxA[v] = idxB[v] = last.i;
      wA[v] = f * Math.max(0, 1 - (z - last.z) / endFade);
    } else {
      let k = 0;
      while (k < order.length - 2 && order[k + 1].z < z) k++;
      const a = order[k], b = order[k + 1];
      const t = b.z > a.z ? (z - a.z) / (b.z - a.z) : 0;
      idxA[v] = a.i; idxB[v] = b.i;
      wA[v] = f * (1 - t); wB[v] = f * t;
    }
  }
  return { idxA, idxB, wA, wB };
}

/** `page`: `scene()`, `camera()`. */
export function createBeltFlex(page) {
  let belts = [];
  let since = Infinity;
  const seen = new WeakSet();

  function gather() {
    belts = belts.filter(b => b.bundle.parent);
    page.scene()?.traverse(o => {
      if (seen.has(o) || o.userData?.templateKind !== 'AnimatedBundle' || !o.userData?.skin) return;
      const wheels = o.children.filter(c => c.userData?.templateKind === 'Spring');
      if (wheels.length < 2) return;
      seen.add(o);
      // The wheels in the bundle's frame: the centre of each one's drawn mesh.
      const info = wheels.map(node => {
        const rest = wheelRest(node);
        let geo = null;
        node.traverse(m => { if (!geo && m.isMesh && !m.userData?.collision && m.geometry?.attributes?.position) geo = m; });
        let cy = rest.y, r = 0.3;
        if (geo) {
          if (!geo.geometry.boundingBox) geo.geometry.computeBoundingBox();
          _box.copy(geo.geometry.boundingBox);
          _box.getCenter(_c);
          _box.getSize(_w);
          // The mesh may hang under the spring node: its centre in the spring's frame.
          if (geo !== node) _c.applyMatrix4(geo.matrix);
          cy = rest.y + _c.y;
          r = Math.max(_w.y, _w.z) / 2;
        }
        return { node, rest, y: cy, z: rest.z, r };
      });
      // The belt's own meshes: the bundle's, or its primitives' (one child
      // each), never a wheel's or a collision mesh.
      const meshes = [];
      const add = mesh => {
        if (!mesh.isMesh || mesh.userData?.collision || !mesh.geometry?.attributes?.position) return;
        const own = mesh.geometry.clone();
        mesh.geometry = own;
        const pos = own.attributes.position;
        pos.setUsage(THREE.DynamicDrawUsage);
        const local = mesh === o ? null : mesh.matrix.clone();
        // Weights in the bundle's frame.
        const inBundle = new Float32Array(pos.array.length);
        for (let v = 0; v < pos.count; v++) {
          _c.fromBufferAttribute(pos, v);
          if (local) _c.applyMatrix4(local);
          inBundle[v * 3] = _c.x; inBundle[v * 3 + 1] = _c.y; inBundle[v * 3 + 2] = _c.z;
        }
        meshes.push({ mesh, rest: Float32Array.from(pos.array), scaleY: local ? new THREE.Vector3().setFromMatrixScale(local).y || 1 : 1,
          ...beltWeights(inBundle, info) });
      };
      if (o.isMesh) add(o);
      for (const child of o.children) if (!wheels.includes(child)) add(child);
      if (!meshes.length) return;
      // The seat, from the belt's vertices in the bundle's frame.
      const yz = [];
      for (const m of meshes) {
        const local = m.mesh === o ? null : m.mesh.matrix;
        for (let v = 0; v < m.rest.length; v += 3) {
          _c.set(m.rest[v], m.rest[v + 1], m.rest[v + 2]);
          if (local) _c.applyMatrix4(local);
          yz.push(_c.y, _c.z);
        }
      }
      const seat = BELT_FLEX.seat ? beltSeat(yz, info) : 0;
      belts.push({ bundle: o, wheels: info, meshes, seat, applied: false });
    });
  }

  const _p = new THREE.Vector3();
  function tick(dt) {
    if (!BELT_FLEX.on) return;
    since += dt;
    if (since >= BELT_FLEX.rebuild) { since = 0; gather(); }
    const cam = page.camera()?.position;
    if (!cam) return;
    for (const belt of belts) {
      const b = belt.bundle;
      if (!b.parent) continue;
      b.getWorldPosition(_p);
      if (_p.distanceToSquared(cam) > BELT_FLEX.range * BELT_FLEX.range) continue;
      // Each wheel at least on its seat; the belt bends for the lift past it.
      const seat = belt.seat ?? 0;
      if (seat > 0) {
        for (const w of belt.wheels) {
          if (w.node.position.y < w.rest.y + seat) {
            w.node.position.y = w.rest.y + seat;
            w.node.updateMatrix();
          }
        }
      }
      const d = belt.wheels.map(w => w.node.position.y - w.rest.y - seat);
      const moved = d.some(x => Math.abs(x) > 1e-4);
      if (!moved && !belt.applied) continue;
      for (const m of belt.meshes) {
        const arr = m.mesh.geometry.attributes.position.array;
        for (let v = 0, n = m.wA.length; v < n; v++) {
          const lift = (m.wA[v] ? m.wA[v] * d[m.idxA[v]] : 0) + (m.wB[v] ? m.wB[v] * d[m.idxB[v]] : 0);
          arr[v * 3 + 1] = m.rest[v * 3 + 1] + lift / m.scaleY;
        }
        m.mesh.geometry.attributes.position.needsUpdate = true;
      }
      belt.applied = moved;
    }
  }

  return { tick, get count() { return belts.length; }, belts: () => belts };
}
