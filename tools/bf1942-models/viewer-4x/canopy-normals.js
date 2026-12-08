// Local mod: the parachute canopy's lighting (owner, 2026-12-06: "something is
// weird with the parachute normals ... the shadows seem parts to be wrong
// compared the light source").
//
// `parachute.canopy.glb` draws its cloth as two shells, an outer and an inner,
// each face once per side with the opposite winding (single-sided material).
// The two shells share the same vertices, so each vertex has one normal for
// both sides, and the exported normals point out on about a third of them and
// in on the rest. The page lights the canopy from its normals
// (`bf-dynamic-lit`), so the outside came out in light and dark patches that
// did not follow the sun.
//
// Here, once per geometry: the faces that come in such pairs are split, the
// inner one gets its own copies of its vertices, and every shell vertex is
// given the dome's normal: from a point on the axis at the rim's height, out
// for the outer shell and in for the inner one. Faces without a twin (the
// lines, the harness) are left as they are.

import * as THREE from './vendor/three.module.js';

/** Fix every canopy geometry under `root`. Safe to call more than once. */
export function fixCanopyNormals(root) {
  root?.traverse?.(obj => {
    if (obj.isMesh && obj.geometry) fixGeometry(obj.geometry);
  });
  return root;
}

function fixGeometry(geometry) {
  if (geometry.userData.canopyNormals) return;
  geometry.userData.canopyNormals = true;
  const index = geometry.index;
  const pos = geometry.attributes.position;
  const nrm = geometry.attributes.normal;
  if (!index || !pos || !nrm) return;
  const idx = Array.from(index.array);
  const tris = idx.length / 3;

  // Faces in pairs: the same three vertices, wound the other way.
  const seen = new Map();
  const paired = [];
  for (let t = 0; t < tris; t++) {
    const key = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]].sort((a, b) => a - b).join(',');
    const other = seen.get(key);
    if (other == null) seen.set(key, t);
    else paired.push(other, t);
  }
  if (!paired.length) return;

  // The dome's axis and rim: the shell's mean x/z, its lowest y.
  const shell = new Set();
  for (const t of paired) for (let k = 0; k < 3; k++) shell.add(idx[t * 3 + k]);
  let cx = 0, cz = 0, minY = Infinity;
  for (const v of shell) {
    cx += pos.getX(v); cz += pos.getZ(v);
    minY = Math.min(minY, pos.getY(v));
  }
  cx /= shell.size; cz /= shell.size;
  const centre = new THREE.Vector3(cx, minY, cz);

  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), mid = new THREE.Vector3();
  const facesOut = t => {
    a.fromBufferAttribute(pos, idx[t * 3]);
    b.fromBufferAttribute(pos, idx[t * 3 + 1]);
    c.fromBufferAttribute(pos, idx[t * 3 + 2]);
    e1.subVectors(b, a); e2.subVectors(c, a); e1.cross(e2);
    mid.copy(a).add(b).add(c).multiplyScalar(1 / 3).sub(centre);
    return e1.dot(mid) > 0;
  };
  const inner = paired.filter(t => !facesOut(t));
  if (!inner.length) return;

  // New vertices for the inner shell: copies of every attribute.
  const copyOf = new Map();
  const count = pos.count;
  for (const t of inner) {
    for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k];
      if (!copyOf.has(v)) copyOf.set(v, count + copyOf.size);
      idx[t * 3 + k] = copyOf.get(v);
    }
  }
  const extra = copyOf.size;
  for (const name of Object.keys(geometry.attributes)) {
    const attr = geometry.attributes[name];
    const size = attr.itemSize;
    const src = attr.array;
    const out = new src.constructor((count + extra) * size);
    out.set(src.subarray(0, count * size));
    for (const [v, nv] of copyOf) {
      for (let k = 0; k < size; k++) out[nv * size + k] = src[v * size + k];
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(out, size, attr.normalized));
  }

  // The dome's normals: out on the outer shell, in on the inner.
  const normal = geometry.attributes.normal;
  const position = geometry.attributes.position;
  const n = new THREE.Vector3();
  const innerVerts = new Set(copyOf.values());
  for (const v of shell) {
    n.fromBufferAttribute(position, v).sub(centre).normalize();
    normal.setXYZ(v, n.x, n.y, n.z);
  }
  for (const v of innerVerts) {
    n.fromBufferAttribute(position, v).sub(centre).normalize().negate();
    normal.setXYZ(v, n.x, n.y, n.z);
  }
  geometry.setIndex(idx);
  geometry.computeBoundingSphere();
}
