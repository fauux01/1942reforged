// Local mod (features/gavutu-tanambogo, "Caves"): holes in the terrain where a
// cave meets the open air, and the roof over the rest of it. The bake writes
// scene.json `terrainHoles` (bake_gavutu.py `cave_system`): a raster over a
// box, run-length rows of 2 (a hole: no ground, not drawn) and 1 (a roof: the
// ground only for whoever is on top of it). The collider asks the same raster
// (heightfield.js `setHoles`) that the terrain's shader discards by
// (level-shading-tsl.js), so what is drawn and what is stood on agree texel
// for texel.
import * as THREE from './vendor/three.module.js';

const SIZE = 2048;          // both islands' caves in one raster at 0.5 m (bake_gavutu.py `merge_holes`)

/** The drawn half: the holes (not the roofs) in a SIZE^2 texture over `box` (x0, -z0, span x, span -z). */
export const TERRAIN_HOLE = (() => {
  const data = new Uint8Array(SIZE * SIZE);
  const tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return { SIZE, data, tex, box: { value: new THREE.Vector4(-1e6, -1e6, 1, 1) } };
})();

/** scene.json `terrainHoles` as heightfield.js `setHoles` takes it; null for none. */
export function decodeHoles(spec) {
  if (!spec?.rows?.length || !(spec.w > 0 && spec.h > 0 && spec.w <= SIZE && spec.h <= SIZE)) return null;
  const data = new Uint8Array(spec.w * spec.h);
  for (const [j, i0, i1, v] of spec.rows) data.fill(v, j * spec.w + i0, j * spec.w + i1);
  return { x0: spec.x0, zn0: spec.zn0, res: spec.res, w: spec.w, h: spec.h, roof: spec.roof ?? 1.5, data };
}

/** Into the drawn texture (the holes only), or cleared for a level without any. */
export function applyHoles(holes) {
  const T = TERRAIN_HOLE;
  T.data.fill(0);
  if (holes) {
    for (let j = 0; j < holes.h; j++) {
      for (let i = 0; i < holes.w; i++) if (holes.data[j * holes.w + i] === 2) T.data[j * SIZE + i] = 255;
    }
    T.box.value.set(holes.x0, holes.zn0, holes.res * SIZE, holes.res * SIZE);
  } else {
    T.box.value.set(-1e6, -1e6, 1, 1);
  }
  T.tex.needsUpdate = true;
}
