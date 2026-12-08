// Local mod (INVENTION): a finer heightmap than the level's own, drawn and
// stood on. The owner, 2026-11-14, of Battle of Britain: "I scaled it to
// 2048 x 2048px cuz i'm curious if this will increase the polygon count on
// the terrain, to make it smoother".
//
// A level whose `scene.json` carries `heightmapHd` (`{ image, dim, spacing,
// heightUnits }`, the same packing as `heightmap`: high byte in red, low in
// green) has it put in place of `heightmap` before the level's heightmap is
// fetched (`useHdHeightmap`). So the collider's lattice is the fine one
// (`heightfieldFromSamples`, any dim), the edge stitch runs at its spacing, and
// the terrain shadow and the ground fog read it. Then `rebuildTerrainTiles`
// remakes every drawn terrain patch from that same lattice: a patch's grid at
// the fine spacing (a 256 m patch of 65 x 65 vertices at 4 m becomes 257 x 257
// at 1 m), its heights the lattice's to the bit, its normals the lattice's
// slopes, and every other vertex attribute (the Tx tile's UVs, anything a bind
// added) interpolated across the old grid, so the textures, lightmaps and
// shading land where they did. What is drawn is what is stood on.
//
// Off unless asked for (`?terrainhd=1`): on Battle of Britain the owner's
// Photoshop upscale bulged 2 to 3.5 m over the level's own surface round every
// bridge end (its bicubic overshoots the designers' steep 4 m cuts), and the
// owner chose the level's own heightmap (2026-11-14). Its file is now made by
// `~/Claude/BF1942_heightmaps/make_smooth_heightmap.py` from Heightmap.raw: a
// clamped Catmull-Rom (no overshoot), the level's own surface kept round every
// placed object and blended out from there; the bridge ends draw as they did.
//
// The cost is the triangles: 16 times the level's, 6.8 M on Battle of
// Britain's 52 patches (and the terrain's edge copies draw the same geometry).

import * as THREE from './vendor/three.module.js';

export const TERRAIN_HD = {
  on: typeof location !== 'undefined' && new URLSearchParams(location.search).get('terrainhd') === '1',
  /** What the last level did: patches rebuilt, triangles before and after. */
  state: { active: false, tiles: 0, trisBefore: 0, trisAfter: 0, ms: 0 },
};

/** Put `extras.heightmapHd` in place of `extras.heightmap` (the level's own
 *  kept as `heightmapSd`). True when the fine one is in use. */
export function useHdHeightmap(extras) {
  TERRAIN_HD.state = { active: false, tiles: 0, trisBefore: 0, trisAfter: 0, ms: 0 };
  const hd = extras?.heightmapHd;
  if (!TERRAIN_HD.on || !hd?.image || !(hd.dim > 0) || !(hd.spacing > 0)) return false;
  if (extras.heightmap !== hd) {
    Object.defineProperty(extras, 'heightmapSd',
      { value: extras.heightmap, configurable: true, writable: true, enumerable: false });
    extras.heightmap = hd;
  }
  TERRAIN_HD.state.active = true;
  return true;
}

/** The lattice's height at sample (ix, iz), wrapping as the engine does. */
function sampleAt(hf, ix, iz) {
  const dim = hf.dim;
  ix %= dim; if (ix < 0) ix += dim;
  iz %= dim; if (iz < 0) iz += dim;
  const h = hf.heights[iz * (dim + 1) + ix];
  return Number.isFinite(h) ? h : 0;
}

/**
 * Remake each terrain patch under `root` (`userData.kind === 'terrain'`) at
 * the spacing of `hf` (the collider's lattice), when that is finer than the
 * patch's own. A patch is a regular grid in world space (the bake writes its
 * vertices at their absolute positions, row by row along +x, rows toward -z);
 * one that is not is left as it is.
 */
export function rebuildTerrainTiles(root, hf) {
  if (!TERRAIN_HD.state.active || !hf?.heights || !(hf.spacing > 0)) return TERRAIN_HD.state;
  const t0 = performance.now();
  const s = hf.spacing;
  const st = TERRAIN_HD.state;
  root.updateMatrixWorld(true);
  const meshes = [];
  root.traverse(node => {
    if (node.userData?.kind !== 'terrain') return;
    node.traverse(obj => { if (obj.isMesh && obj.geometry?.attributes?.position) meshes.push(obj); });
  });
  for (const mesh of meshes) {
    const out = rebuildPatch(mesh, hf, s);
    if (!out) continue;
    st.trisBefore += out.before;
    st.trisAfter += out.after;
    st.tiles++;
  }
  st.ms = Math.round(performance.now() - t0);
  return st;
}

function rebuildPatch(mesh, hf, s) {
  const old = mesh.geometry;
  // World-space patches only (every bake so far): a moved patch is skipped.
  const e = mesh.matrixWorld.elements;
  if (Math.abs(e[0] - 1) + Math.abs(e[5] - 1) + Math.abs(e[10] - 1) + Math.abs(e[12]) + Math.abs(e[13]) + Math.abs(e[14]) > 1e-6) return null;
  const pos = old.attributes.position;
  const count = pos.count;
  const n0 = Math.round(Math.sqrt(count));
  if (n0 < 2 || n0 * n0 !== count) return null;
  const x0 = pos.getX(0), z0 = pos.getZ(0);
  const step0 = pos.getX(1) - x0;
  // Rows run along +x, and the next row is one step toward -z.
  if (!(step0 > 0) || Math.abs(pos.getZ(n0) - (z0 - step0)) > 1e-3) return null;
  const k = Math.round(step0 / s);
  if (k <= 1 || Math.abs(k * s - step0) > 1e-4) return null;
  const n = (n0 - 1) * k + 1;
  const verts = n * n;

  const position = new Float32Array(verts * 3);
  const normal = new Float32Array(verts * 3);
  const ix0 = Math.round(x0 / s), iz0 = Math.round(-z0 / s);
  for (let j = 0; j < n; j++) {
    const iz = iz0 + j;
    for (let i = 0; i < n; i++) {
      const ix = ix0 + i;
      const v = j * n + i;
      position[v * 3] = x0 + i * s;
      position[v * 3 + 1] = sampleAt(hf, ix, iz);
      position[v * 3 + 2] = z0 - j * s;
      // The slope from the lattice's neighbours, so a normal on a patch's
      // edge sees the next patch and no seam shows. +iz is toward -z.
      const dx = (sampleAt(hf, ix + 1, iz) - sampleAt(hf, ix - 1, iz)) / (2 * s);
      const dzi = (sampleAt(hf, ix, iz + 1) - sampleAt(hf, ix, iz - 1)) / (2 * s);
      // h along world z is -dzi.
      let nx = -dx, ny = 1, nz = dzi;
      const len = Math.hypot(nx, ny, nz);
      normal[v * 3] = nx / len; normal[v * 3 + 1] = ny / len; normal[v * 3 + 2] = nz / len;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  // Every other attribute, bilinear across the old grid.
  for (const [name, attr] of Object.entries(old.attributes)) {
    if (name === 'position' || name === 'normal') continue;
    if (attr.isInterleavedBufferAttribute || attr.count !== count) continue;
    const size = attr.itemSize;
    const data = new Float32Array(verts * size);
    for (let j = 0; j < n; j++) {
      const fj = j / k, j0 = Math.min(n0 - 2, Math.floor(fj)), tj = fj - j0;
      for (let i = 0; i < n; i++) {
        const fi = i / k, i0 = Math.min(n0 - 2, Math.floor(fi)), ti = fi - i0;
        const a = j0 * n0 + i0, b = a + 1, c = a + n0, d = c + 1;
        for (let q = 0; q < size; q++) {
          const va = attr.getComponent(a, q), vb = attr.getComponent(b, q);
          const vc = attr.getComponent(c, q), vd = attr.getComponent(d, q);
          data[(j * n + i) * size + q] = (va * (1 - ti) + vb * ti) * (1 - tj) + (vc * (1 - ti) + vd * ti) * tj;
        }
      }
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(data, size, false));
  }
  // The bake's winding: (a, a+1, a+1+n), (a, a+1+n, a+n).
  const index = new Uint32Array((n - 1) * (n - 1) * 6);
  let w = 0;
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      index[w++] = a; index[w++] = a + 1; index[w++] = a + 1 + n;
      index[w++] = a; index[w++] = a + 1 + n; index[w++] = a + n;
    }
  }
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.userData = { ...old.userData, terrainHd: true };
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const before = old.index ? old.index.count / 3 : count / 3;
  mesh.geometry = geometry;
  old.dispose();
  return { before, after: index.length / 3 };
}
