// Retail terrain tiles store positions in world coordinates. A shared brush
// function gives coincident edge vertices identical displacements.
import { BufferAttribute } from './vendor/three.module.js';

export function terrainEditor(roots) {
  const tiles = [];
  for (const root of roots) root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry = mesh.geometry.clone();
    const position = geometry.attributes.position;
    const original = Float32Array.from({length: position.count}, (_, i) => position.getY(i));
    tiles.push({geometry, position, original, index: geometry.index});
  });
  function apply(strokes, stride) {
    for (const {geometry, position, original, index} of tiles) {
      for (let i = 0; i < position.count; i++) position.setY(i, original[i]);
      for (const {x,z,r,h} of strokes) {
        geometry.computeBoundingBox();
        const {min,max} = geometry.boundingBox;
        if (x+r < min.x || x-r > max.x || z+r < min.z || z-r > max.z) continue;
        for (let i = 0; i < position.count; i++) {
          const d = Math.hypot(position.getX(i)-x, position.getZ(i)-z) / r;
          if (d < 1) position.setY(i, position.getY(i) + h * (1-d*d)**2);
        }
      }
      position.needsUpdate = true;
      const n = Math.sqrt(position.count);
      if (stride === 1 || !Number.isInteger(n) || (n-1)%stride) geometry.setIndex(index);
      else {
        const indices = [];
        for (let j=0; j<n-1; j+=stride) for (let i=0; i<n-1; i+=stride) {
          const a=j*n+i, b=a+stride, c=a+n*stride, d=c+stride;
          indices.push(a,b,d,a,d,c);
        }
        geometry.setIndex(new BufferAttribute(new Uint32Array(indices),1));
      }
      geometry.computeVertexNormals();
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
    }
  }
  return {apply};
}
