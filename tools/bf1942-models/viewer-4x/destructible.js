// Local mod: a building that breaks (features/destructible-buildings).
//
// The owner: "In the PS2 game Black and... Bad Company 2 both had destructible
// buildings to some extent... is there a way to automatically generate some
// kind of system that break apart these simple 3D models into smaller bits
// when you shoot them, bomb them etc? where shooting them with small arms
// hardly dents them, maybe corners can be shot out with rifle and MG42? and a
// bazooka shell can make a hole, same with grenades and tank shell etc...
// just try on one building model for now".
//
// How:
//   - CUT. The building's own render meshes are cut on a grid of `cell` m
//     cubes: every triangle clipped at every grid plane it crosses (Sutherland-
//     Hodgman, axis by axis), its position, normal, texture uv and lightmap
//     uv1 interpolated at each cut, so every piece keeps exactly the paint and
//     the baked light it had. Each piece knows its cell (`aCell`). Drawn whole
//     it is the building as it was.
//   - BREAK. A cell's death is a texel in a small texture; the vertex shader
//     (chained after the level's own shading) throws a dead cell's vertices
//     off screen. Nothing is re-meshed at run time.
//   - CAPS. Where a dead cell meets a standing one, the broken face is capped:
//     the original building sliced by that face's plane (the segments where its
//     triangles cross it, as a slicer does), and the face's square filled
//     where it lies inside that cross-section (parity, on a sample grid), in
//     the building's stone, so a hole shows the wall's thickness.
//   - DAMAGE. Bullets hardly mark a wall's face (a cell with four or more
//     standing neighbours takes an eighth) but eat its edges and corners
//     (three or fewer): a rifle or an MG chews out a corner. A blast takes
//     every cell within its hole's radius (by its splash radius) and wounds
//     the ring round it.
//   - FALL. After a break, what no longer reaches the ground through standing
//     cells comes down: those cells go, as falling rubble and dust.
//   - HOLES. The level's collider (`static-index.js` `holes`) lets a ray
//     through where the building's cells are gone, so a round or a grenade
//     flies through a hole. A man still walks against the old collision.
//   - DEBRIS. Each broken cell throws stone chunks (boxes in the building's
//     stone, one instanced draw, falling, bouncing off the level, resting a
//     minute) and dust.

import * as THREE from './vendor/three.module.js';
import { configureDs3dPanner } from './ds3d-pan.js';

export const DESTRUCT = {
  /** The grid's cell (m). */
  cell: 0.75,
  /** A cell's hit points, and what a round takes by its gun's kind. */
  hp: 10,
  round: { pistol: 0.25, smg: 0.4, rifle: 1.3, mg: 1.0, heavy: 3.0 },
  /** A round's damage by how exposed the cell is: standing neighbours. */
  exposure: n => (n >= 4 ? 0.12 : n === 3 ? 1.0 : 1.7),
  /** A blast's hole (m) by its splash radius (3 m, a bazooka's: 1.5 m; 6 m:
   *  2.3 m; 10 m: 3.4 m; at most 4.5), taken outright out to `kill` of it, and
   *  the ring out to `ring` of it wounded. */
  hole: r => Math.min(4.5, Math.max(1.0, 0.27 * r + 0.7)), kill: 1.0, wound: 25, ring: 1.35,
  /** The cap's sample grid per cell face. */
  capSamples: 6,
  /** Rubble: pieces at most, a broken cell's, a fallen cell's, their life (s). */
  maxPieces: 360, perCell: [1, 3], perFallen: 1, pieceLife: 60,
  /** The levels and the templates made breakable, every placed copy of each
   *  (the prototype: one ruin's, `rusruin07_m1`, placed 20 times on Berlin;
   *  the first cut broke one copy only, and the owner was shooting another). */
  targets: { berlin: ['rusruin07_m1'] },
  /** Copies cut a frame, after the level is up (21 ms each). */
  perFrame: 1,
};

const EPS = 1e-6;

/* ---------------- cutting ---------------- */

/** A vertex record: position (3), normal (3), uv (2), uv1 (2). */
function lerpV(a, b, t) {
  const o = new Float64Array(10);
  for (let i = 0; i < 10; i++) o[i] = a[i] + (b[i] - a[i]) * t;
  return o;
}

/** `poly` split by the plane `axis = c`: [below, above]. */
function splitPoly(poly, axis, c) {
  const below = [], above = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = a[axis] - c, db = b[axis] - c;
    if (da <= 0) below.push(a);
    if (da >= 0) above.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const v = lerpV(a, b, da / (da - db));
      below.push(v); above.push(v);
    }
  }
  return [below, above];
}

/** The polygon cut along `axis` at every grid plane inside it. */
function cutAxis(polys, axis, origin, cell) {
  const out = [];
  for (const poly of polys) {
    let lo = Infinity, hi = -Infinity;
    for (const v of poly) { lo = Math.min(lo, v[axis]); hi = Math.max(hi, v[axis]); }
    const k0 = Math.floor((lo - origin) / cell + EPS) + 1, k1 = Math.ceil((hi - origin) / cell - EPS) - 1;
    let cur = poly;
    for (let k = k0; k <= k1; k++) {
      const [a, b] = splitPoly(cur, axis, origin + k * cell);
      if (a.length >= 3) out.push(a);
      cur = b;
      if (cur.length < 3) break;
    }
    if (cur.length >= 3) out.push(cur);
  }
  return out;
}

/* ---------------- one building ---------------- */

function makeBuilding(group, page) {
  const C = DESTRUCT.cell;
  group.updateMatrixWorld(true);
  const toLocal = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const sources = [];
  group.traverse(o => {
    if (!o.isMesh || !o.visible || /collision/i.test(o.name) || o.userData?.collision) return;
    if (!o.geometry?.attributes?.position) return;
    sources.push(o);
  });
  if (!sources.length) return null;

  // Every triangle in the group's frame, with its attributes.
  const tris = [];   // { verts: [rec, rec, rec], mesh }
  const box = new THREE.Box3();
  const m = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3(), n = new THREE.Vector3();
  for (const mesh of sources) {
    m.multiplyMatrices(toLocal, mesh.matrixWorld);
    nm.getNormalMatrix(m);
    const g = mesh.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, U1 = g.attributes.uv1;
    const idx = g.index ? g.index.array : null;
    const count = idx ? idx.length : P.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const rec = [];
      for (let k = 0; k < 3; k++) {
        const j = idx ? idx[i + k] : i + k;
        v.fromBufferAttribute(P, j).applyMatrix4(m);
        if (N) n.fromBufferAttribute(N, j).applyMatrix3(nm).normalize(); else n.set(0, 1, 0);
        const r = new Float64Array(10);
        r[0] = v.x; r[1] = v.y; r[2] = v.z; r[3] = n.x; r[4] = n.y; r[5] = n.z;
        if (U) { r[6] = U.getX(j); r[7] = U.getY(j); }
        if (U1) { r[8] = U1.getX(j); r[9] = U1.getY(j); }
        rec.push(r);
        box.expandByPoint(v);
      }
      tris.push({ verts: rec, mesh });
    }
  }
  box.min.subScalar(0.01); box.max.addScalar(0.01);
  const o = box.min.clone();
  const nx = Math.max(1, Math.ceil((box.max.x - o.x) / C));
  const ny = Math.max(1, Math.ceil((box.max.y - o.y) / C));
  const nz = Math.max(1, Math.ceil((box.max.z - o.z) / C));
  const cells = nx * ny * nz;
  const cellOf = (x, y, z) => {
    const ix = Math.floor((x - o.x) / C), iy = Math.floor((y - o.y) / C), iz = Math.floor((z - o.z) / C);
    if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) return -1;
    return ix + nx * (iy + ny * iz);
  };
  const hasGeo = new Uint8Array(cells);
  const geoArea = new Float32Array(cells);

  // Cut every triangle, per source mesh.
  const perMesh = new Map();
  for (const t of tris) {
    let polys = [t.verts];
    polys = cutAxis(polys, 0, o.x, C);
    polys = cutAxis(polys, 1, o.y, C);
    polys = cutAxis(polys, 2, o.z, C);
    let list = perMesh.get(t.mesh);
    if (!list) { list = []; perMesh.set(t.mesh, list); }
    for (const poly of polys) {
      let cx = 0, cy = 0, cz = 0;
      for (const q of poly) { cx += q[0]; cy += q[1]; cz += q[2]; }
      cx /= poly.length; cy /= poly.length; cz /= poly.length;
      const ci = cellOf(cx, cy, cz);
      if (ci < 0) continue;
      for (let k = 1; k + 1 < poly.length; k++) {
        const a = poly[0], b = poly[k], c = poly[k + 1];
        const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const area = 0.5 * Math.hypot(ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]);
        if (area < 1e-7) continue;
        list.push(a, b, c, ci);
        hasGeo[ci] = 1;
        geoArea[ci] += area;
      }
    }
  }

  // The alive texture, and the shader that reads it.
  const texW = 128, texH = Math.ceil(cells / texW);
  const aliveData = new Uint8Array(texW * texH).fill(255);
  const aliveTex = new THREE.DataTexture(aliveData, texW, texH, THREE.RedFormat, THREE.UnsignedByteType);
  aliveTex.needsUpdate = true;
  const injected = mat => {
    const prev = mat.onBeforeCompile;
    const prevKey = mat.customProgramCacheKey?.bind(mat);
    const nm2 = mat.clone();
    nm2.onBeforeCompile = function (shader, renderer) {
      prev?.call(this, shader, renderer);
      shader.uniforms.uAlive = { value: aliveTex };
      shader.uniforms.uAliveSize = { value: new THREE.Vector2(texW, texH) };
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'attribute float aCell;\nuniform sampler2D uAlive;\nuniform vec2 uAliveSize;\nvoid main() {')
        .replace('#include <project_vertex>', `#include <project_vertex>
  {
    vec2 auv = ( vec2( mod( aCell, uAliveSize.x ), floor( aCell / uAliveSize.x ) ) + 0.5 ) / uAliveSize;
    if ( texture2D( uAlive, auv ).r < 0.5 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
  }`);
    };
    nm2.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|destruct`;
    return nm2;
  };

  const meshes = [];
  for (const [src, list] of perMesh) {
    const nv = (list.length / 4) * 3;
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), uv1 = new Float32Array(nv * 2), cell = new Float32Array(nv);
    let w = 0;
    for (let i = 0; i < list.length; i += 4) {
      for (let k = 0; k < 3; k++) {
        const r = list[i + k];
        pos.set([r[0], r[1], r[2]], w * 3);
        const l = Math.hypot(r[3], r[4], r[5]) || 1;
        nor.set([r[3] / l, r[4] / l, r[5] / l], w * 3);
        uv.set([r[6], r[7]], w * 2);
        uv1.set([r[8], r[9]], w * 2);
        cell[w] = list[i + 3];
        w++;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (src.geometry.attributes.uv1) g.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
    g.setAttribute('aCell', new THREE.BufferAttribute(cell, 1));
    g.computeBoundingSphere();
    const mats = [src.material].flat().map(injected);
    const mesh = new THREE.Mesh(g, mats.length === 1 ? mats[0] : mats);
    mesh.name = `${src.name}#destructible`;
    mesh.renderOrder = src.renderOrder;
    mesh.layers.mask = src.layers.mask;
    group.add(mesh);
    // The level's statics are frozen (no per-frame matrix walk): its world
    // matrix is set here, once, or it would sit at the origin.
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrixWorld(true);
    src.visible = false;
    meshes.push(mesh);
  }

  // The cap material: the building's most used stone.
  let main = sources[0];
  for (const s of sources) if ((perMesh.get(s)?.length ?? 0) > (perMesh.get(main)?.length ?? 0)) main = s;
  const mainMap = [main.material].flat()[0]?.map ?? null;
  const capMat = new THREE.MeshBasicMaterial({ map: mainMap, color: new THREE.Color(0.4, 0.38, 0.36), side: THREE.DoubleSide });
  const capMesh = new THREE.Mesh(new THREE.BufferGeometry(), capMat);
  capMesh.name = 'destructible caps';
  capMesh.frustumCulled = false;
  group.add(capMesh);
  capMesh.matrixAutoUpdate = false;
  capMesh.updateMatrixWorld(true);

  // The original triangles, for slicing (positions only).
  const flat = new Float32Array(tris.length * 9);
  tris.forEach((t, i) => { for (let k = 0; k < 3; k++) { flat[i * 9 + k * 3] = t.verts[k][0]; flat[i * 9 + k * 3 + 1] = t.verts[k][1]; flat[i * 9 + k * 3 + 2] = t.verts[k][2]; } });

  return {
    group, meshes, capMesh, aliveTex, aliveData, hasGeo, geoArea, nx, ny, nz, cells, origin: o, box, toLocal,
    hp: new Float32Array(cells).fill(DESTRUCT.hp), alive: new Uint8Array(cells).fill(1),
    flat, slices: new Map(), caps: new Map(), owners: new Set(), cellOf,
    tris: tris.length, pieces: meshes.reduce((s, mm) => s + mm.geometry.attributes.position.count / 3, 0),
  };
}

/* ---------------- caps ---------------- */

/** The building sliced by the plane `axis = c`: its 2D segments (u, v the
 *  other two axes, in order). */
function slice(b, axis, c) {
  const key = `${axis}:${c.toFixed(4)}`;
  let segs = b.slices.get(key);
  if (segs) return segs;
  segs = [];
  const ua = (axis + 1) % 3, va = (axis + 2) % 3;
  const f = b.flat;
  for (let i = 0; i < f.length; i += 9) {
    const d = [f[i + axis] - c, f[i + 3 + axis] - c, f[i + 6 + axis] - c];
    const pts = [];
    for (let k = 0; k < 3; k++) {
      const k2 = (k + 1) % 3;
      if ((d[k] < 0 && d[k2] > 0) || (d[k] > 0 && d[k2] < 0)) {
        const t = d[k] / (d[k] - d[k2]);
        const a = i + k * 3, bb = i + k2 * 3;
        pts.push(f[a + ua] + (f[bb + ua] - f[a + ua]) * t, f[a + va] + (f[bb + va] - f[a + va]) * t);
      }
    }
    if (pts.length === 4) segs.push(pts);
  }
  b.slices.set(key, segs);
  return segs;
}

function insideSlice(segs, u, v) {
  let n = 0;
  for (const s of segs) {
    const [u1, v1, u2, v2] = s;
    if ((v1 > v) !== (v2 > v)) {
      const x = u1 + (v - v1) * (u2 - u1) / (v2 - v1);
      if (x > u) n++;
    }
  }
  return (n & 1) === 1;
}

/** The cap on alive cell `ci`'s face toward its dead neighbour (`axis`, `dir`). */
function capQuads(b, ci, axis, dir) {
  const C = DESTRUCT.cell, N = DESTRUCT.capSamples;
  const ix = ci % b.nx, iy = Math.floor(ci / b.nx) % b.ny, iz = Math.floor(ci / (b.nx * b.ny));
  const lo = [b.origin.x + ix * C, b.origin.y + iy * C, b.origin.z + iz * C];
  const c = lo[axis] + (dir > 0 ? C : 0);
  const segs = slice(b, axis, c);
  if (!segs.length) return null;
  const ua = (axis + 1) % 3, va = (axis + 2) % 3;
  const quads = [];
  const s = C / N;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const u = lo[ua] + (i + 0.5) * s, v = lo[va] + (j + 0.5) * s;
      if (!insideSlice(segs, u, v)) continue;
      quads.push(lo[ua] + i * s, lo[va] + j * s);
    }
  }
  return quads.length ? { axis, c, s, quads } : null;
}

function rebuildCaps(b) {
  let count = 0;
  for (const cap of b.caps.values()) count += cap.quads.length / 2;
  const pos = new Float32Array(count * 18), uv = new Float32Array(count * 12);
  let w = 0, t = 0;
  const p = [0, 0, 0];
  for (const cap of b.caps.values()) {
    const ua = (cap.axis + 1) % 3, va = (cap.axis + 2) % 3;
    for (let q = 0; q < cap.quads.length; q += 2) {
      const u0 = cap.quads[q], v0 = cap.quads[q + 1], u1 = u0 + cap.s, v1 = v0 + cap.s;
      for (const [uu, vv] of [[u0, v0], [u1, v0], [u1, v1], [u0, v0], [u1, v1], [u0, v1]]) {
        p[cap.axis] = cap.c; p[ua] = uu; p[va] = vv;
        pos[w++] = p[0]; pos[w++] = p[1]; pos[w++] = p[2];
        uv[t++] = uu * 0.5; uv[t++] = vv * 0.5;
      }
    }
  }
  const g = b.capMesh.geometry;
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeBoundingSphere();
}

/* ---------------- the system ---------------- */

/**
 * The page's breakable buildings. `page`: `scene`, `levelName()`,
 * `root()` (the level's root), `collider()`, `groundAt(x, z)`, `smoke()`,
 * `sparks()`, `listener()`, `buffer(rel)`, `master()`, read live.
 */
export function createDestructibles(page) {
  const param = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('destruct') : null;
  let level = null, buildings = [], tryIn = 0, tries = 0, queue = null;
  const stats = { cut: 0, killed: 0, fallen: 0, rounds: 0, missed: 0, calls: 0, blasts: 0, buildMs: 0 };
  const _v = new THREE.Vector3(), _w = new THREE.Vector3();

  // Rubble: boxes in stone, one instanced draw.
  const MAXP = DESTRUCT.maxPieces;
  let rubble = null;
  const pieces = [];
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3();
  function ensureRubble(map) {
    if (rubble) return;
    rubble = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ map, color: new THREE.Color(0.42, 0.38, 0.33) }), MAXP);
    rubble.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    rubble.count = 0;
    rubble.frustumCulled = false;
    rubble.name = 'destructible rubble';
    page.scene.add(rubble);
  }

  function addPiece(at, vel, size) {
    if (pieces.length >= MAXP) pieces.shift();
    pieces.push({
      x: at.x, y: at.y, z: at.z, vx: vel.x, vy: vel.y, vz: vel.z,
      rx: Math.random() * 6, ry: Math.random() * 6, rz: Math.random() * 6,
      wx: (Math.random() - 0.5) * 12, wy: (Math.random() - 0.5) * 12, wz: (Math.random() - 0.5) * 12,
      sx: size * (0.6 + Math.random() * 0.8), sy: size * (0.4 + Math.random() * 0.6), sz: size * (0.6 + Math.random() * 0.8),
      age: 0, rest: false,
    });
  }

  /* sound: a one-shot at a place, through the listener */
  function sound(rel, at, level0 = 1, rate = 1) {
    const L = page.listener?.();
    if (!L || L.context.state !== 'running') return;
    Promise.resolve(page.buffer?.(rel)).then(buf => {
      if (!buf) return;
      const ctx = L.context;
      const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
      const g = ctx.createGain(); g.gain.value = level0 * (page.master?.() ?? 1);
      const p = configureDs3dPanner(ctx.createPanner()); p.distanceModel = 'inverse'; p.refDistance = 8; p.maxDistance = 5000;
      p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z;
      src.connect(g); g.connect(p); p.connect(L.getInput());
      src.onended = () => { for (const nn of [src, g, p]) { try { nn.disconnect(); } catch {} } };
      src.start();
    }).catch(() => {});
  }
  const DEBRIS = [1, 2, 3, 4, 5, 6, 7, 8].map(i => `../_shared/sounds/expldbr${i}.mp3`);

  /** World point of cell `ci`'s centre. */
  function centre(b, ci, out = _v) {
    const C = DESTRUCT.cell;
    const ix = ci % b.nx, iy = Math.floor(ci / b.nx) % b.ny, iz = Math.floor(ci / (b.nx * b.ny));
    out.set(b.origin.x + (ix + 0.5) * C, b.origin.y + (iy + 0.5) * C, b.origin.z + (iz + 0.5) * C);
    return out.applyMatrix4(b.group.matrixWorld);
  }

  const NB = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  function neighbour(b, ci, d) {
    const ix = ci % b.nx, iy = Math.floor(ci / b.nx) % b.ny, iz = Math.floor(ci / (b.nx * b.ny));
    const x = ix + d[0], y = iy + d[1], z = iz + d[2];
    if (x < 0 || y < 0 || z < 0 || x >= b.nx || y >= b.ny || z >= b.nz) return -1;
    return x + b.nx * (y + b.ny * z);
  }
  const standing = (b, ci) => ci >= 0 && b.alive[ci] && b.hasGeo[ci];
  function exposure(b, ci) {
    let n = 0;
    for (const d of NB) if (standing(b, neighbour(b, ci, d))) n++;
    return n;
  }

  /** Cell `ci` gone: its texel, its caps, its rubble. */
  function kill(b, ci, push = null, fallen = false) {
    if (!b.alive[ci]) return;
    b.alive[ci] = 0;
    b.aliveData[ci] = 0;
    b.dirty = true;
    stats.killed += 1;
    if (fallen) stats.fallen += 1;
    // Its own caps go; its standing neighbours' faces toward it get theirs.
    for (let a = 0; a < 3; a++) for (const dir of [1, -1]) b.caps.delete(`${ci}:${a}:${dir}`);
    NB.forEach((d, k) => {
      const nb = neighbour(b, ci, d);
      if (!standing(b, nb)) return;
      const axis = k >> 1, dir = -d[axis];    // the neighbour's face toward ci
      const cap = capQuads(b, nb, axis, dir);
      if (cap) b.caps.set(`${nb}:${axis}:${dir}`, cap);
    });
    // Rubble: a share by how much wall the cell held.
    if (b.hasGeo[ci]) {
      ensureRubble(b.capMesh.material.map);
      const c = centre(b, ci).clone();
      const area = b.geoArea[ci];
      const k = fallen ? DESTRUCT.perFallen : Math.min(DESTRUCT.perCell[1], Math.max(DESTRUCT.perCell[0], Math.round(area * 1.2)));
      for (let i = 0; i < k; i++) {
        const v = new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 1.5, (Math.random() - 0.5) * 2);
        if (push) v.addScaledVector(push, 2 + Math.random() * 4);
        addPiece(c, v, 0.12 + Math.random() * 0.22 + (fallen ? 0.15 : 0));
      }
    }
  }

  /** What no longer reaches the ground falls. */
  function settle(b) {
    const seen = new Uint8Array(b.cells);
    const stack = [];
    for (let iz = 0; iz < b.nz; iz++) for (let ix = 0; ix < b.nx; ix++) {
      const ci = ix + b.nx * (0 + b.ny * iz);
      if (standing(b, ci)) { seen[ci] = 1; stack.push(ci); }
    }
    while (stack.length) {
      const ci = stack.pop();
      for (const d of NB) {
        const nb = neighbour(b, ci, d);
        if (nb < 0 || seen[nb] || !standing(b, nb)) continue;
        seen[nb] = 1; stack.push(nb);
      }
    }
    let fell = 0;
    const at = new THREE.Vector3();
    for (let ci = 0; ci < b.cells; ci++) {
      if (!standing(b, ci) || seen[ci]) continue;
      kill(b, ci, null, true);
      at.add(centre(b, ci));
      fell++;
    }
    if (fell) {
      at.multiplyScalar(1 / fell);
      page.smoke?.()?.dust?.(at, Math.min(2.5, 0.6 + fell / 40));
      sound(DEBRIS[(Math.random() * DEBRIS.length) | 0], at, Math.min(1.2, 0.5 + fell / 60), 0.85);
    }
    return fell;
  }

  function commit(b) {
    if (!b.dirty) return;
    b.dirty = false;
    b.aliveTex.needsUpdate = true;
    rebuildCaps(b);
  }

  const ownerClaims = new Map();
  function inBox(b, x, y, z, pad) {
    _w.set(x, y, z).applyMatrix4(b.toLocal);
    return _w.x > b.box.min.x - pad && _w.x < b.box.max.x + pad && _w.y > b.box.min.y - pad
      && _w.y < b.box.max.y + pad && _w.z > b.box.min.z - pad && _w.z < b.box.max.z + pad;
  }

  /** The building a world point is in or by (`pad` m), and its local point. */
  function buildingAt(x, y, z, pad = 0.5) {
    return buildingsAt(x, y, z, pad)[0] ?? null;
  }

  /** Every building a world point is in or by: copies stand close. */
  function buildingsAt(x, y, z, pad = 0.5) {
    const out = [];
    for (const b of buildings) {
      _v.set(x, y, z).applyMatrix4(b.toLocal);
      if (_v.x > b.box.min.x - pad && _v.x < b.box.max.x + pad && _v.y > b.box.min.y - pad
          && _v.y < b.box.max.y + pad && _v.z > b.box.min.z - pad && _v.z < b.box.max.z + pad) {
        out.push({ b, local: _v.clone() });
      }
    }
    return out;
  }

  /**
   * Whether a world point on the building's collision is in a hole. The
   * collision mesh is coarser than the drawn one and stands off it by up to
   * half a metre, so the drawn wall is looked for round the point: a hole
   * where every wall cell within 0.9 m is gone and none within 0.6 m stands.
   */
  function holeAt(b, x, y, z) {
    _v.set(x, y, z).applyMatrix4(b.toLocal);
    const C = DESTRUCT.cell;
    const ix = Math.floor((_v.x - b.origin.x) / C), iy = Math.floor((_v.y - b.origin.y) / C), iz = Math.floor((_v.z - b.origin.z) / C);
    let dead = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cy = iy + dy, cz = iz + dz;
      if (cx < 0 || cy < 0 || cz < 0 || cx >= b.nx || cy >= b.ny || cz >= b.nz) continue;
      const ci = cx + b.nx * (cy + b.ny * cz);
      if (!b.hasGeo[ci]) continue;
      const d = Math.hypot((cx + 0.5) * C + b.origin.x - _v.x, (cy + 0.5) * C + b.origin.y - _v.y, (cz + 0.5) * C + b.origin.z - _v.z);
      if (b.alive[ci]) { if (d < 0.6) return false; }
      else if (d < 0.9) dead++;
    }
    return dead > 0;
  }

  function registerHoles(b) {
    const col = page.collider?.();
    const statics = col?.statics;
    if (!statics) return;
    // The building's collision owners: what rays at it from round about hit.
    const c = b.box.getCenter(new THREE.Vector3()).applyMatrix4(b.group.matrixWorld);
    for (let a = 0; a < 16; a++) {
      const ang = a / 16 * Math.PI * 2;
      for (const h of [0.2, 0.5, 0.8]) {
        const y = b.box.min.y + (b.box.max.y - b.box.min.y) * h;
        const from = new THREE.Vector3(c.x + Math.cos(ang) * 30, 0, c.z + Math.sin(ang) * 30);
        const yw = new THREE.Vector3(0, y, 0).applyMatrix4(b.group.matrixWorld).y;
        const dir = new THREE.Vector3(c.x - from.x, 0, c.z - from.z).normalize();
        const hit = col.cast(from.x, yw, from.z, dir.x, 0, dir.z, 40, -1);
        if (hit && hit.kind === 'object' && hit.owner >= 0 && buildingAt(hit.x, hit.y, hit.z, 0.6)?.b === b) b.owners.add(hit.owner);
      }
    }
    // Copies standing close share a box's edge, and a ray at one can meet
    // its neighbour's collision: an owner may be claimed by more than one,
    // and a contact is asked of the one whose box holds it.
    statics.holes ??= new Map();
    for (const ow of b.owners) {
      let claim = ownerClaims.get(ow);
      if (!claim) {
        claim = [];
        ownerClaims.set(ow, claim);
        statics.holes.set(ow, (x, y, z) => {
          for (const bb of claim) if (inBox(bb, x, y, z, 0.6)) return holeAt(bb, x, y, z);
          return false;
        });
      }
      claim.push(b);
    }
  }

  /** Every placed copy of the level's breakable templates, to be cut. */
  function findTargets() {
    const name = (page.levelName?.() ?? '').toLowerCase();
    // Parked (the owner, 2026-11-06: "revert back, not to mess with the
    // original buildings as of yet"): nothing is cut unless `?destruct=1`.
    const want = param === '1' ? (DESTRUCT.targets[name] ?? []) : [];
    if (!want.length) return [];
    const root = page.root?.();
    if (!root) return null;
    const found = [];
    root.traverse(o => {
      if (o.isMesh || /collision/i.test(o.name)) return;
      const tmpl = o.userData?.name ?? o.name.replace(/_\d+$/, '');
      if (!want.includes(tmpl)) return;
      // The placed object, not a part of it: its parent is not the same template.
      if ((o.parent?.userData?.name ?? '') === tmpl) return;
      found.push(o);
    });
    return found;
  }

  function cutOne(g) {
    const t0 = performance.now();
    const b = makeBuilding(g, page);
    if (!b) return;
    buildings.push(b);
    registerHoles(b);
    stats.cut += 1;
    stats.buildMs += Math.round(performance.now() - t0);
  }

  /** A round at `point` along `dir`, from a gun of `kind`. */
  function round(point, dir, kind, normal = null) {
    stats.calls += 1;
    const all = buildingsAt(point[0], point[1], point[2], 0.6);
    if (!all.length) return false;
    for (const { b } of all) if (roundOn(b, point, dir, kind, normal)) return true;
    stats.missed += 1;
    return false;
  }

  function roundOn(b, point, dir, kind, normal) {
    // The cell the round went into: a step into the wall from the hit. The
    // hit is on the collision mesh, which is coarser than the drawn one and
    // stands off it by up to a metre here and there, so the steps go on to
    // 1.2 m, and failing that the nearest standing cell within 0.8 m.
    let ci = -1;
    for (const step of [0.08, 0.25, 0.45, 0.7, 0.95, 1.2]) {
      const px = point[0] + (dir ? dir[0] : -(normal?.[0] ?? 0)) * step;
      const py = point[1] + (dir ? dir[1] : -(normal?.[1] ?? 0)) * step;
      const pz = point[2] + (dir ? dir[2] : -(normal?.[2] ?? 0)) * step;
      _v.set(px, py, pz).applyMatrix4(b.toLocal);
      const c = b.cellOf(_v.x, _v.y, _v.z);
      if (c >= 0 && standing(b, c)) { ci = c; break; }
    }
    if (ci < 0) {
      const C = DESTRUCT.cell;
      _v.set(point[0], point[1], point[2]).applyMatrix4(b.toLocal);
      const ix = Math.floor((_v.x - b.origin.x) / C), iy = Math.floor((_v.y - b.origin.y) / C), iz = Math.floor((_v.z - b.origin.z) / C);
      let best = Infinity;
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = ix + dx, y = iy + dy, z = iz + dz;
        if (x < 0 || y < 0 || z < 0 || x >= b.nx || y >= b.ny || z >= b.nz) continue;
        const c = x + b.nx * (y + b.ny * z);
        if (!standing(b, c)) continue;
        const d = Math.hypot((x + 0.5) * C + b.origin.x - _v.x, (y + 0.5) * C + b.origin.y - _v.y, (z + 0.5) * C + b.origin.z - _v.z);
        if (d < best && d < 0.8 + C * 0.5) { best = d; ci = c; }
      }
    }
    if (ci < 0) return false;
    stats.rounds += 1;
    const dmg = (DESTRUCT.round[kind] ?? DESTRUCT.round.rifle) * DESTRUCT.exposure(exposure(b, ci));
    b.hp[ci] -= dmg;
    if (b.hp[ci] <= 0) {
      const push = dir ? new THREE.Vector3(dir[0], dir[1], dir[2]) : null;
      kill(b, ci, push);
      const at = centre(b, ci).clone();
      page.smoke?.()?.dust?.(at, 0.35);
      if (Math.random() < 0.6) sound(DEBRIS[(Math.random() * DEBRIS.length) | 0], at, 0.35, 1.2);
      settle(b);
      commit(b);
    }
    return true;
  }

  /** A blast of splash `radius` at `point`. */
  function blast(point, radius) {
    const all = buildingsAt(point[0], point[1], point[2], DESTRUCT.hole(radius) * DESTRUCT.ring + 0.5);
    if (!all.length) return false;
    stats.blasts += 1;
    let any = false;
    for (const { b, local } of all) if (blastOn(b, local, point, radius)) any = true;
    return any;
  }

  function blastOn(b, local, point, radius) {
    const R = DESTRUCT.hole(radius), C = DESTRUCT.cell;
    const cw = new THREE.Vector3(point[0], point[1], point[2]);
    const r = Math.ceil(R * DESTRUCT.ring / C) + 1;
    const ic = [Math.floor((local.x - b.origin.x) / C), Math.floor((local.y - b.origin.y) / C), Math.floor((local.z - b.origin.z) / C)];
    let took = 0;
    for (let dz = -r; dz <= r; dz++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = ic[0] + dx, y = ic[1] + dy, z = ic[2] + dz;
      if (x < 0 || y < 0 || z < 0 || x >= b.nx || y >= b.ny || z >= b.nz) continue;
      const ci = x + b.nx * (y + b.ny * z);
      if (!standing(b, ci)) continue;
      // A ragged edge: each cell's distance a little off.
      const d = Math.hypot((x + 0.5) * C + b.origin.x - local.x, (y + 0.5) * C + b.origin.y - local.y,
                           (z + 0.5) * C + b.origin.z - local.z) * (0.85 + Math.random() * 0.3);
      if (d > R * DESTRUCT.ring) continue;
      if (d < R * DESTRUCT.kill) {
        const push = centre(b, ci).clone().sub(cw).normalize();
        kill(b, ci, push);
        took++;
      } else {
        b.hp[ci] -= DESTRUCT.wound * (1 - (d - R) / (R * (DESTRUCT.ring - 1)));
        if (b.hp[ci] <= 0) { kill(b, ci, centre(b, ci).clone().sub(cw).normalize()); took++; }
      }
    }
    if (took) {
      page.smoke?.()?.dust?.(cw, Math.min(2.2, 0.8 + took / 25));
      sound(DEBRIS[(Math.random() * DEBRIS.length) | 0], cw, Math.min(1.2, 0.6 + took / 30), 0.9 + Math.random() * 0.2);
    }
    settle(b);
    commit(b);
    return took > 0;
  }

  function tickRubble(dt) {
    if (!rubble) return;
    const col = page.collider?.();
    let n = 0;
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i];
      p.age += dt;
      if (p.age > DESTRUCT.pieceLife) { pieces.splice(i, 1); continue; }
      if (!p.rest) {
        p.vy -= 9.81 * dt;
        const nx = p.x + p.vx * dt, ny = p.y + p.vy * dt, nz = p.z + p.vz * dt;
        const dx = nx - p.x, dy = ny - p.y, dz = nz - p.z;
        const len = Math.hypot(dx, dy, dz);
        const hit = len > 1e-4 && col?.cast ? col.cast(p.x, p.y, p.z, dx / len, dy / len, dz / len, len + 0.05, -1) : null;
        if (hit) {
          p.x = hit.x + (hit.nx ?? 0) * 0.05; p.y = hit.y + Math.max(0.03, (hit.ny ?? 1) * 0.05); p.z = hit.z + (hit.nz ?? 0) * 0.05;
          // Bounce, mostly dead.
          const vn = p.vx * (hit.nx ?? 0) + p.vy * (hit.ny ?? 1) + p.vz * (hit.nz ?? 0);
          p.vx = (p.vx - 1.4 * vn * (hit.nx ?? 0)) * 0.45;
          p.vy = (p.vy - 1.4 * vn * (hit.ny ?? 1)) * 0.35;
          p.vz = (p.vz - 1.4 * vn * (hit.nz ?? 0)) * 0.45;
          p.wx *= 0.5; p.wy *= 0.5; p.wz *= 0.5;
          if (Math.hypot(p.vx, p.vy, p.vz) < 0.6) p.rest = true;
        } else {
          p.x = nx; p.y = ny; p.z = nz;
        }
        p.rx += p.wx * dt; p.ry += p.wy * dt; p.rz += p.wz * dt;
      }
      // Sink away at the end of its life.
      const sink = p.age > DESTRUCT.pieceLife - 3 ? (p.age - (DESTRUCT.pieceLife - 3)) * 0.1 : 0;
      _e.set(p.rx, p.ry, p.rz);
      _q.setFromEuler(_e);
      _m.compose(_s.set(p.x, p.y - sink, p.z), _q, new THREE.Vector3(p.sx, p.sy, p.sz));
      rubble.setMatrixAt(n++, _m);
    }
    rubble.count = n;
    rubble.instanceMatrix.needsUpdate = true;
  }

  return {
    tick(dt) {
      if (param !== '1') return; // parked: off unless `?destruct=1`
      const name = page.levelName?.() ?? '';
      if (name !== level) {
        level = name;
        buildings = [];
        pieces.length = 0;
        tryIn = 0; tries = 0; queue = null;
        ownerClaims.clear();
      }
      // Find the copies once the level is up (try for a minute), then cut them
      // a few a frame.
      if (queue === null && tries < 60) {
        tryIn -= dt;
        if (tryIn <= 0) {
          tryIn = 1; tries++;
          const found = findTargets();
          if (found && found.length) queue = found;
          else if (found && tries > 5) queue = [];
        }
      }
      if (queue?.length) for (let k = 0; k < DESTRUCT.perFrame && queue.length; k++) cutOne(queue.shift());
      tickRubble(Math.min(dt, 0.05));
    },
    /** A round's impact (`kind` pistol | smg | rifle | mg | heavy). */
    round,
    /** A blast's. */
    blast,
    get stats() {
      return {
        ...stats, pieces: pieces.length,
        buildings: buildings.map(b => ({
          name: b.group.name, grid: [b.nx, b.ny, b.nz], cells: b.cells, withWall: b.hasGeo.reduce((s, x) => s + x, 0),
          alive: b.alive.reduce((s, x, i) => s + (x && b.hasGeo[i] ? 1 : 0), 0), tris: b.tris, pieces: b.pieces,
          caps: b.caps.size, owners: [...b.owners],
        })),
      };
    },
    /** For a check: the first building, its cells. */
    get first() { return buildings[0] ?? null; },
  };
}
