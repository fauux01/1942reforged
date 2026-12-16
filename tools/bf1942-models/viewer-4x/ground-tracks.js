// Wheel impressions on the drawn surface. One atlas, one draw, bounded
// history shared by player vehicles, bots and remote vehicles.
import * as THREE from './vendor/three.module.js';
import { footstepMaterial } from './collision-materials.js';

const LIFE = 90, LIMIT = 16384, RANGE = 180;
const clamp = x => Math.max(0, Math.min(1, x));

// Across the atlas: rubber, belt, then their flatter hard-surface versions.
// Darken the compressed edges and tread recesses. Transparent gaps let the map's grain and shadows show through.
function treadMap() {
  const w = 128, h = 512;
  const pixels = new Uint8Array(4 * w * h * 4);
  const ramp = (x, width) => clamp(x / width + 0.5);
  const band = (x, half, feather) => ramp(half - Math.abs(x), feather);
  const period = x => x - Math.floor(x + 0.5);
  for (let tile = 0; tile < 4; tile++) {
    const belt = tile % 2, hard = tile >= 2;
    for (let j = 0; j < h; j++) {
      const v = j / h * 8;
      for (let i = 0; i < w; i++) {
        const x = (i + 0.5) / w * 2 - 1, u = Math.abs(x);
        const noise = Math.sin(i * 78.233 + j * 37.719) * 43758.5453;
        const grit = noise - Math.floor(noise);
        const edge = u + 0.025 * Math.sin(v * Math.PI * 4 + x * 7) + (grit - 0.5) * 0.045;
        const bed = ramp(0.73 - edge, 0.08);
        const phase = belt ? v + 0.09 * band(x, 0.44, 0.06) : v - u * 0.72 + (x < 0 ? 0.46 : 0);
        const t = period(phase);
        const cleat = belt
          ? band(t, 0.32, 0.07) * (1 - 0.65 * band(u - 0.51, 0.055, 0.03)) + 0.36 * band(t, 0.07, 0.04)
          : band(t, 0.29, 0.09) * (1 - band(u - 0.38, 0.043, 0.04)) * ramp(u - 0.04, 0.035);
        // Rubber prints break up between lugs. Leave the terrain grain
        // visible even where front and rear tires follow the same rut.
        let shade = belt ? bed * (0.16 + 0.46 * cleat)
          : bed * (0.012 + 0.24 * cleat) * (0.45 + 0.55 * grit);
        if (!hard) {
          shade += (belt ? 0.28 : 0.055) * band(edge - 0.7, 0.05, 0.08);
          shade += bed * (belt ? 0.22 : 0.105) * band(t + 0.24, 0.055, 0.07);
        }
        const at = 4 * (j * 4 * w + tile * w + i);
        // Black RGB with normal alpha blending can only darken the ground.
        pixels[at + 3] = 255 * clamp(shade * (0.55 + 0.65 * grit) * (hard ? 0.74 : 1));
      }
    }
  }
  const tex = new THREE.DataTexture(pixels, 4 * w, h);
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// Seamless, world-anchored opacity. Broad compacted patches and small
// breaks in the print line up across wheels, turns and repeated passes.
function hardnessMap() {
  const n = 256, field = new Float32Array(n * n);
  let seed = 714;
  for (let cell = 64, weight = 0.55; cell >= 2; cell /= 2, weight *= 0.72) {
    const side = n / cell;
    const grid = Float32Array.from({ length: side * side }, () => {
      seed = Math.imul(seed, 1664525) + 1013904223 | 0;
      return seed / 2147483648;
    });
    const at = (x, y) => grid[(y % side) * side + x % side];
    const smooth = t => t * t * (3 - 2 * t);
    for (let y = 0; y < n; y++) {
      const j = Math.floor(y / cell), v = smooth(y / cell - j);
      for (let x = 0; x < n; x++) {
        const i = Math.floor(x / cell), u = smooth(x / cell - i);
        const a = at(i, j) * (1-u) + at(i+1, j) * u;
        const b = at(i, j+1) * (1-u) + at(i+1, j+1) * u;
        field[y*n+x] += weight * (a * (1-v) + b * v);
      }
    }
  }
  const pixels = new Uint8Array(n * n * 4);
  // WebGPU reads red and WebGL reads green for an alpha map.
  for (let i = 0; i < field.length; i++) {
    pixels[i*4] = pixels[i*4+1] = pixels[i*4+2] = 255 * clamp(0.78 + field[i] * 0.9);
    pixels[i*4+3] = 255;
  }
  const tex = new THREE.DataTexture(pixels, n, n);
  tex.channel = 1;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// The belt mesh can hold both runs (half-tracks). Split it in the hull
// frame and use each run's footprint instead of stamping every road wheel.
function contacts(root) {
  const list = [];
  const inv = root.matrixWorld.clone().invert();
  const point = new THREE.Vector3();
  function add(node, centre, radius, width, belt) {
    list.push({ node, centre, radius, width, belt, live: false, along: 0 });
  }
  root.traverse(o => {
    if (o.userData.templateKind === 'AnimatedBundle' && o.userData.skin &&
        o.children.filter(c => c.userData.templateKind === 'Spring').length >= 2) {
      const halves = [new THREE.Box3(), new THREE.Box3()];
      for (const m of [o, ...o.children]) {
        if (m !== o && (m.userData.templateKind || m.userData.collision)) continue;
        const pos = m.geometry?.attributes.position;
        if (!pos) continue;
        m.updateWorldMatrix(true, false);
        const matrix = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
        for (let i = 0; i < pos.count; i++) {
          point.fromBufferAttribute(pos, i).applyMatrix4(matrix);
          halves[point.x < 0 ? 0 : 1].expandByPoint(point);
        }
      }
      for (const box of halves) {
        if (box.isEmpty()) continue;
        const c = box.getCenter(new THREE.Vector3());
        c.y = box.min.y;
        add(root, c, 0, THREE.MathUtils.clamp(box.max.x - box.min.x, 0.32, 0.88), true);
      }
      return;
    }
    if (o.userData.templateKind !== 'Spring' || !(o.userData.physics?.strength > 0)
        || o.parent.userData.skin || !o.geometry?.attributes.position) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const box = o.geometry.boundingBox, size = box.getSize(point);
    const radius = Math.max(size.y, size.z) / 2;
    if (radius > 0.05 && radius < 1.5) {
      add(o, box.getCenter(new THREE.Vector3()), radius, THREE.MathUtils.clamp(size.x, 0.12, 0.45), false);
    }
  });
  return list;
}

export function createGroundTracks(scene) {
  const geo = new THREE.BufferGeometry();
  const vertex = (name, size, Type = Float32Array) => {
    const attr = new THREE.BufferAttribute(new Type(LIMIT * 4 * size), size, Type === Uint8Array);
    geo.setAttribute(name, attr);
    return attr;
  };
  const pos = vertex('position', 3), uv = vertex('uv', 2), color = vertex('color', 4, Uint8Array);
  color.array.fill(255);
  const groundUV = vertex('uv1', 2);
  const indices = new THREE.BufferAttribute(new Uint16Array(LIMIT * 6), 1);
  geo.setIndex(indices);
  const mat = new THREE.MeshBasicMaterial({ map: treadMap(), alphaMap: hardnessMap(), vertexColors: true, transparent: true,
    side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  mat.forceSinglePass = true;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'Ground tracks';
  mesh.visible = mesh.frustumCulled = false;
  scene.add(mesh);
  const born = new Float32Array(LIMIT);
  const sample = {}, p = new THREE.Vector3();
  let oldest = 0;
  let hulls = new WeakMap(), level, time = 0, nextFade = 0, written = 0, count = 0;

  function show(slot, alpha) {
    const k = slot * 4, i = count++ * 6;
    const dst = indices.array;
    dst[i] = k; dst[i+1] = k+1; dst[i+2] = k+2;
    dst[i+3] = k+2; dst[i+4] = k+1; dst[i+5] = k+3;
    for (let j = k; j < k + 4; j++) color.array[j * 4 + 3] = alpha;
  }

  function stamp(w, world) {
    w.node.updateWorldMatrix(true, false);
    p.copy(w.centre).applyMatrix4(w.node.matrixWorld);
    const x = p.x, z = p.z;
    const d = w.live ? Math.hypot(x - w.x, z - w.z) : 0;
    if (w.live && d < 0.45) return;
    const hf = world.heightfield;
    const terrain = hf.engineSurface(x, z, sample).y;
    const deck = world.deckHeight(x, z, p.y + 0.25);
    const raised = deck > terrain;
    const y = raised ? deck : terrain;
    const clearance = p.y - w.radius - y;
    if (!Number.isFinite(y) || y <= (world.waterLevel ?? -Infinity) || clearance > (w.belt ? 0.34 : 0.13)
        || clearance < -0.48 || (!raised && sample.ny < 0.65)) {
      w.live = false;
      return;
    }
    const id = raised ? world.deck.material : hf.material(x, z);
    const surface = footstepMaterial(id);
    const hard = raised || surface === 'concrete' || surface === 'metal' || surface === 'wood' || surface === 'ice';
    const tile = (hard ? 2 : 0) + (w.belt ? 1 : 0);
    if (d > 0 && d < 6 && Math.abs(y - w.y) < d * 0.85 + 0.06 && raised === w.raised) {
      const half = w.width * 0.66;
      const rx = (z - w.z) * half / d, rz = (w.x - x) * half / d;
      const parts = Math.ceil(d / 0.85);
      const join = w.rx * rx + w.rz * rz > 0;
      for (let j = 0; j <= parts; j++) {
        if (j === 0 && join) continue;
        const a = j / parts, cx = w.x + (x - w.x) * a, cz = w.z + (z - w.z) * a;
        const lift = 0.014;
        const left = raised ? world.deckHeight(cx - rx, cz - rz, p.y + 0.25) : hf.engineSurface(cx - rx, cz - rz, sample).y;
        const right = raised ? world.deckHeight(cx + rx, cz + rz, p.y + 0.25) : hf.engineSurface(cx + rx, cz + rz, sample).y;
        const cy = w.y + (y - w.y) * a;
        if (Math.abs(left - cy) > half + 0.12 || Math.abs(right - cy) > half + 0.12) { w.live = false; return; }
        if (j > 0) {
          const slot = written++ % LIMIT, k = slot * 4;
          born[slot] = time;
          pos.setXYZ(k, w.cx - w.rx, w.left, w.cz - w.rz);
          pos.setXYZ(k+1, w.cx + w.rx, w.right, w.cz + w.rz);
          pos.setXYZ(k+2, cx - rx, left + lift, cz - rz);
          pos.setXYZ(k+3, cx + rx, right + lift, cz + rz);
          for (let i = k; i < k + 4; i++) {
            const px = pos.getX(i), pz = pos.getZ(i);
            groundUV.setXY(i, (px + 0.37 * pz) / 12, (pz - 0.37 * px) / 12);
          }
          const u = tile / 4, v = w.along;
          const end = v + d / parts / (w.belt ? 1.92 : 1.15);
          uv.setXY(k, u, v); uv.setXY(k+1, u+0.25, v);
          uv.setXY(k+2, u, end); uv.setXY(k+3, u+0.25, end);
          w.along = end % 1;
          if (count < LIMIT) show(slot, 255);
          else nextFade = 0;
        }
        w.cx = cx; w.cz = cz; w.rx = rx; w.rz = rz; w.left = left + lift; w.right = right + lift;
      }
    } else w.rx = w.rz = 0;
    w.live = true; w.x = x; w.z = z; w.y = y; w.raised = raised;
  }

  function tick(dt, world, visuals, camera) {
    if (world !== level) {
      level = world;
      hulls = new WeakMap();
      oldest = time = written = nextFade = count = 0;
      mesh.visible = false;
    }
    if (!world?.heightfield || !visuals || !(dt > 0)) return;
    time += dt;
    const start = written, oldCount = count;
    for (const visual of visuals.values()) {
      const root = visual?.node;
      if (!root) continue;
      let wheels = hulls.get(root);
      if (wheels?.length === 0) continue;
      if (visual.wrecked || root.userData.padAbsent || !root.visible ||
          root.getWorldPosition(p).distanceToSquared(camera.position) > RANGE * RANGE) {
        if (wheels) for (const w of wheels) w.live = false;
        continue;
      }
      if (!wheels) { wheels = contacts(root); hulls.set(root, wheels); }
      for (const w of wheels) stamp(w, world);
    }
    // Only stream new vertices. Refresh the visible index list and fade
    // four times a second, leaving the older geometry in its ring slots.
    const refresh = time >= nextFade || written - oldest > LIMIT;
    if (refresh) {
      nextFade = time + 0.25;
      count = 0;
      // Keep headroom for the next quarter second so a busy ring doesn't
      // need reindexing on every write. Fade out before reusing a slot.
      oldest = Math.max(0, written - LIMIT + 512);
      for (let i = written - 1; i >= oldest; i--) {
        const slot = i % LIMIT, age = time - born[slot];
        if (age >= LIFE) break;
        const k = slot * 12;
        const dx = pos.array[k] - camera.position.x, dz = pos.array[k+2] - camera.position.z;
        const dist2 = dx * dx + dz * dz;
        if (dist2 < RANGE * RANGE) show(slot, 255 * Math.min(1, (LIMIT - 512 - (written - i)) / 1024, (LIFE - age) / 25, (1 - dist2 / (RANGE * RANGE)) * 3));
      }
    }
    mesh.visible = count > 0;
    if (!refresh && start === written) return;
    geo.setDrawRange(0, count * 6);
    if (start !== written) {
      for (const attr of [pos, uv, groundUV, color]) {
        if (attr === color && refresh) continue;
        const stride = 4 * attr.itemSize;
        const offset = start % LIMIT;
        const size = written - start;
        attr.addUpdateRange(offset * stride, Math.min(size, LIMIT - offset) * stride);
        if (offset + size > LIMIT) attr.addUpdateRange(0, Math.min(LIMIT, offset + size - LIMIT) * stride);
        attr.needsUpdate = true;
      }
    }
    const from = refresh ? 0 : oldCount;
    if (refresh) indices.clearUpdateRanges();
    if (count > from) indices.addUpdateRange(from * 6, (count - from) * 6);
    indices.needsUpdate = true;
    if (refresh) {
      color.clearUpdateRanges();
      color.needsUpdate = true;
    }
  }
  return { tick, stats: () => ({ written, visible: count, time }) };
}
