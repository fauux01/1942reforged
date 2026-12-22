// Local mod (features/terrain-craters): a blast on open ground leaves a
// crater. Not in the retail game.
//
//   ground  the detailed lattice (terrain-detail.js) is dug (crater-carve.js):
//           it IS the collider's heightfield, so soldiers, hulls and rounds
//           stand on the crater at once; the drawn patches' vertices under it
//           move by the same amount, skirts too, with new normals and light
//           gain. Capped depth, and nothing dug round a placed object's
//           footprint (buildings, trees, rocks, spawn points).
//   decal   two layers draped on the dug ground, one ring of `MAX` craters,
//           two draws, both multiplying the ground as drawn (so its light,
//           shadow and lightmap stay): the owner's seamless dirt
//           (crater-dirt-sand.jpg on a desert level, crater-dirt-earth.jpg
//           elsewhere) faded by a ragged vertex alpha and tinted from the
//           ground's own colour toward earth, and the scorch on top
//           (crater-burn.jpg, the owner's multiply picture as it is).
//           Each crater turned and sized at random, so neighbours differ.
//           (An alphaMap draws nothing on this WebGPU path, hence vertex alpha.)
//   grass   cleared over the decal (grass.js `clearGrassAt`): grass, flowers,
//           rubble and shrubs; the scatter map's rocks painted in around it
//           as thrown stones (no new draws: the grass system's own rock grid).
//
// Only where terrain-detail is on (off in replays and the sidecar) and never
// in a net room (peers would have to agree on every crater): elsewhere the
// decal and the grass alone. `?craters=0` turns it all off.
//
// shortcut: the bots' worker keeps its own copy of the lattice, and the hill
// shadow and volume fog their own textures; a crater is too small for any of
// them to matter. Post region patches to the worker if bots misjudge craters.

import * as THREE from './vendor/three.module.js';
import { TERRAIN_DETAIL, DESERT, latticeShade } from './terrain-detail.js';
import { clearGrassAt, flushGrassEdits, groundColourAt } from './grass.js';
import { CRATER_TIERS, carve, keepMask, paintScar, clearScar } from './crater-carve.js';
import { TERRAIN_SCAR, inTerrainHole } from './level-shading-tsl.js';
import { fogAt } from './fog-tsl.js';

const PARAMS = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
export const CRATERS = { on: PARAMS.get('craters') !== '0' };

const MAX = 160, G = 33, VERTS = G * G;
/** The scorch picture's half-width over the crater's radius (its dark core is
 *  about a third of it: the crater), and the dirt's reach (crater radii). */
const SPAN = 3, DIRT_R = 1.35;
/** How much the dirt lifts the scorch's dark core inside the bowl. */
const LIGHTEN = 0.8;
/** Off the ground (m), and how often painted grass maps upload (s). */
const FLUSH = 1.5, DIRT_TILE = 14, DIRT_K = 3.5, NORM = 0.25;
/** The drawn ground's height at (x, z): the lattice's triangles with the patches'
 *  own split (terrain-detail.js rebuildPatch, finest LOD). */
function groundHeight(hf, x, z) {
  const s = hf.spacing, d = hf.dim, n = d + 1, H = hf.heights;
  const u = x / s, v = -z / s, ci = Math.floor(u), cj = Math.floor(v), fu = u - ci, fv = v - cj;
  const at = (a, b) => H[Math.min(d, Math.max(0, b)) * n + Math.min(d, Math.max(0, a))];
  const h00 = at(ci, cj), h10 = at(ci + 1, cj), h01 = at(ci, cj + 1), h11 = at(ci + 1, cj + 1);
  if (((ci + cj) & 1) === 0) return fu >= fv ? h00 + fu * (h10 - h00) + fv * (h11 - h10) : h00 + fv * (h01 - h00) + fu * (h11 - h01);
  return fu + fv <= 1 ? h00 + fu * (h10 - h00) + fv * (h01 - h00) : h11 + (1 - fu) * (h01 - h11) + (1 - fv) * (h10 - h11);
}

/**
 * `opts`: `scene`, `texLoader`, `collider()` (the level's WorldCollider),
 * `waterLevel()`, `levelDir()` (sand or earth dirt), `inRoom` (a net room or the sidecar: no digging).
 */
export function createCraters({ scene, texLoader, collider, waterLevel, levelDir, preset = null, inRoom = false }) {
  const geo = new THREE.BufferGeometry();
  const attr = (name, size) => {
    const a = new THREE.BufferAttribute(new Float32Array(MAX * VERTS * size), size);
    a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(name, a);
    return a;
  };
  const pos = attr('position', 3), uvDirt = attr('uv', 2), uvBurn = attr('uv1', 2);
  // Normalised bytes: a float colour reads as zero on this WebGPU path (as ground-tracks.js).
  const bytes = () => new THREE.BufferAttribute(new Uint8Array(MAX * VERTS * 4).fill(255), 4, true).setUsage(THREE.DynamicDrawUsage);
  // The dirt's colour: slope light x ground tint, its alpha the ragged edge.
  const dirtCol = bytes();
  geo.setAttribute('color', dirtCol);
  // Written per crater as it is laid: each cell split as the ground's under it.
  const CELLS = (G - 1) * (G - 1) * 6;
  const index = new THREE.BufferAttribute(new Uint32Array(MAX * CELLS), 1).setUsage(THREE.DynamicDrawUsage);
  geo.setIndex(index);
  geo.setDrawRange(0, 0);

  // Sand on a desert level, earth elsewhere. Each picture's mean colour
  // (linear), so a crater's tint is the ground's over it.
  const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const dirtOf = {};
  for (const kind of ['sand', 'earth']) {
    const tex = dirtOf[kind] = texLoader.load(`ui/assets/fx/crater-dirt-${kind}.jpg`, () => {
      // Its mean is kept (the tint's hue) and the copy drawn is its brightness
      // alone, at a mean of NORM. Each channel over its own mean drew purple with
      // blue stars: the earth's blue is 2% of full, so its noise was raised 14 times.
      try {
        const img = tex.image, w = img.width, h = img.height;
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const px = ctx.getImageData(0, 0, w, h), d = px.data, m = [0, 0, 0], n = w * h;
        const toLin = new Float32Array(256).map((_, v) => lin(v));
        for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) m[c] += toLin[d[i + c]] / n;
        const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b, gain = NORM / Math.max(1e-4, luma(...m));
        for (let i = 0; i < d.length; i += 4) {
          const l = Math.min(1, gain * luma(toLin[d[i]], toLin[d[i + 1]], toLin[d[i + 2]]));
          d[i] = d[i + 1] = d[i + 2] = Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055));
        }
        ctx.putImageData(px, 0, 0);
        tex.image = cv;
        tex.needsUpdate = true;
        tex.userData.mean = m;
        if (dirtMat.map === tex) useDirt(tex);
      } catch { /* no mean: untinted */ }
    });
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
  }
  let dirtMean = null, sat = 1;
  function useDirt(tex) {
    dirtMat.map = tex;
    // The earth's brown at half its saturation (full, over a bright ground, read
    // orange); the sand as it is.
    sat = tex === dirtOf.sand ? 1 : 0.5;
    dirtMean = tex.userData.mean ?? null;
    const g = dirtMean ? DIRT_K / NORM : DIRT_K;
    dirtMat.color.setRGB(g, g, g);
    dirtMat.needsUpdate = true;
  }
  const burnTex = texLoader.load('ui/assets/fx/crater-burn.jpg');
  burnTex.channel = 1;
  burnTex.wrapS = burnTex.wrapT = THREE.ClampToEdgeWrapping;
  // The decal lies on the ground's own triangles, drawn a little toward the
  // camera along its own view ray: on screen exactly over the ground (a lift
  // straight up stood out over every crest seen edge-on and darkened what was
  // behind it, a dark line along the ridge), in depth just in front of it. More
  // with distance, as depth precision thins. (Depth bias does nothing on this
  // WebGPU path.)
  const { positionGeometry, cameraPosition, normalize, distance, clamp } = THREE;
  const toward = (near) => positionGeometry.add(normalize(cameraPosition.sub(positionGeometry))
    .mul(clamp(distance(cameraPosition, positionGeometry).mul(0.004), near, 1.5)));
  const common = { transparent: true, depthWrite: false, side: THREE.DoubleSide };
  // The ground under them is fogged already (scene.fogNode: distance, height and
  // ground fog). Both layers fade to their blend's no-op by the same factor, so
  // the fog covers a crater as it covers the ground; fog's own mix on a multiply
  // would tint the ground with the fog colour instead. (Volumetric fog is a post
  // pass over the frame: it covers them already.)
  const { vec3, vec4, float, mix, materialColor, positionWorld, positionView } = THREE;
  // A multiply on the fogged pixel scales the fog in it too: the right factor is
  // the clear share of the ground's colour in that pixel, (1 - F) g / (that), not
  // 1 - F. Taken for a fog about twice as bright as the ground: c / (2 - c).
  const c0 = float(1).sub(fogAt(positionWorld, positionView.z.negate()).F);
  const clear = c0.div(float(2).sub(c0));
  // The dirt is unlit (the ground is pre-lit too): a tint stands in for the sun.
  // The dirt multiplies the ground as drawn (its light, shadow and lightmap stay):
  // out = dst * (src + 1 - a), src = a * tex / mean * slope * tint, so a = 0 leaves
  // the ground alone. Bytes stop at 1: the vertex colour is stored over DIRT_K,
  // the material colour carries DIRT_K / mean once the picture is in.
  const dirtMat = new THREE.MeshBasicNodeMaterial({ ...common, map: dirtOf.sand, color: new THREE.Color(DIRT_K, DIRT_K, DIRT_K), vertexColors: true, fog: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  dirtMat.positionNode = toward(0.03);
  // out = dst * (src + 1 - a): src and a both to 0 is the ground untouched.
  // Neither layer over a cave's mouth: the ground is not drawn there either, and they hung in the opening.
  const onGround = out => THREE.Fn(() => { THREE.If(inTerrainHole(), () => { THREE.Discard(); }); return out; })();
  dirtMat.colorNode = onGround(vec4(materialColor.rgb.mul(clear), clear));
  // The scorch picture as it is, multiplied (r169 on WebGPU drew nothing for a
  // second custom blend; the built-in multiply works).
  const burnMat = new THREE.MeshBasicNodeMaterial({ ...common, map: burnTex, fog: false,
    blending: THREE.MultiplyBlending, premultipliedAlpha: true });
  burnMat.positionNode = toward(0.04);
  burnMat.colorNode = onGround(vec4(mix(vec3(1), materialColor.rgb, clear), 1));
  for (const m of [dirtMat, burnMat]) m.forceSinglePass = true;
  const meshes = [new THREE.Mesh(geo, dirtMat), new THREE.Mesh(geo, burnMat)];
  meshes.forEach((m, i) => {
    m.name = i ? 'Crater scorch' : 'Crater dirt';
    m.frustumCulled = false;
    m.visible = false;
    m.renderOrder = 1 + i;
    m.receiveShadow = m.castShadow = false;
    scene.add(m);
  });

  const list = []; // { x, z, r, rot, slot }
  let written = 0, field = null, digTried = false, presetDone = false, hfSeen = null, flushIn = 0, grassDirty = false;
  const sample = {};
  const stats = { blasts: 0, dug: 0, kept: 0, decals: 0, skipped: 0 };

  function reset() {
    list.length = 0;
    written = 0;
    field = null;
    digTried = false;
    presetDone = false;
    geo.setDrawRange(0, 0);
    for (const m of meshes) m.visible = false;
  }

  /** The detailed lattice to dig, once a level (null where none). */
  function digField(hf) {
    const st = TERRAIN_DETAIL.state;
    if (inRoom || !st?.active || !st.meshes?.length || st.heights !== hf.heights) return null;
    if (field?.st === st) return field;
    const t0 = performance.now();
    const sea = waterLevel?.() ?? -Infinity;
    const orig = Float32Array.from(st.heights);
    const allow = keepMask(st.dim, st.spacing, st.footprints, k => !(orig[k] > sea + 0.4));
    // Each rebuilt patch: where its top grid starts on the lattice, its skirt vertices by lattice point.
    const patches = st.meshes.map(mesh => {
      const g = mesh.geometry, top = g.userData.skirtStart, n = Math.round(Math.sqrt(top));
      const P = g.attributes.position.array;
      const ix0 = Math.round(P[0] / st.spacing), iz0 = Math.round(-P[2] / st.spacing);
      const skirt = new Map();
      for (let v = top; v < g.attributes.position.count; v++) {
        const k = Math.round(-P[v * 3 + 2] / st.spacing) * (st.dim + 1) + Math.round(P[v * 3] / st.spacing);
        skirt.set(k, [...(skirt.get(k) ?? []), v]);
      }
      return { mesh, g, n, top, ix0, iz0, skirt };
    });
    field = { st, orig, allow, patches, heights: st.heights, delta: st.delta, dim: st.dim, spacing: st.spacing };
    console.log(`[craters] ${st.level}: ${patches.length} patches, keep mask in ${Math.round(performance.now() - t0)} ms`);
    return field;
  }

  /** Move the drawn patches by what `carve` changed, and relight round it. */
  function redraw(f, dug) {
    const N = f.dim + 1, shade = [0, 0, 0, 1];
    const drop = dug.dhs;
    for (const p of f.patches) {
      const { g, n, ix0, iz0 } = p;
      if (dug.i1 + 1 < ix0 || dug.i0 - 1 > ix0 + n - 1 || dug.j1 + 1 < iz0 || dug.j0 - 1 > iz0 + n - 1) continue;
      const P = g.attributes.position, Nm = g.attributes.normal, C = g.attributes.color;
      let moved = false;
      for (let q = 0; q < dug.ks.length; q++) {
        const k = dug.ks[q], gi = k % N, gj = (k - gi) / N, i = gi - ix0, j = gj - iz0;
        if (i < 0 || j < 0 || i >= n || j >= n) continue;
        P.array[(j * n + i) * 3 + 1] += drop[q];
        for (const v of p.skirt.get(k) ?? []) P.array[v * 3 + 1] += drop[q];
        moved = true;
      }
      if (!moved) continue;
      // Normals and the light gain one point out from what moved.
      const a0 = Math.max(0, dug.i0 - 1 - ix0), a1 = Math.min(n - 1, dug.i1 + 1 - ix0);
      const b0 = Math.max(0, dug.j0 - 1 - iz0), b1 = Math.min(n - 1, dug.j1 + 1 - iz0);
      for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) {
        const v = j * n + i;
        latticeShade(f.st, ix0 + i, iz0 + j, shade);
        Nm?.setXYZ(v, shade[0], shade[1], shade[2]);
        C?.setXYZ(v, shade[3], shade[3], shade[3]);
      }
      for (const a of [P, Nm, C]) {
        if (!a) continue;
        a.addUpdateRange(b0 * n * 3, (b1 - b0 + 1) * n * 3);
        a.addUpdateRange(p.top * 3, (a.count - p.top) * 3);
        a.needsUpdate = true;
      }
      g.computeBoundingBox();
      g.computeBoundingSphere();
    }
  }

  /** Lay crater `c` on the ground as it is now: a grid on the lattice itself
   *  (1 m cells, 2 m for the big ones), each cell split as the ground's, so it
   *  lies flush on the drawn triangles and nowhere dips under them (between
   *  points of a free grid the lip's facets hid it: pale shards). It needs no
   *  shape of its own: both layers multiply ground already lit from the dug
   *  slopes. Turn and size live in its texture coordinates. */
  function drape(c, hf) {
    const base = c.slot * VERTS, rc = c.r * c.size, R = rc * SPAN, cs = Math.cos(c.rot), sn = Math.sin(c.rot);
    const s = hf.spacing, n = G - 1, sub = R * 0.95 * 2 <= n * s / 2 ? 2 : 1, h = s / sub;
    const gi0 = Math.round(c.x / h) - n / 2, gj0 = Math.round(-c.z / h) - n / 2;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const x = (gi0 + i) * h, z = -(gj0 + j) * h, k = base + j * G + i;
      pos.setXYZ(k, x, groundHeight(hf, x, z), z);
      // ~14 m a tile (the picture's 1000 x 668), world-anchored: neighbours join seamlessly.
      uvDirt.setXY(k, x / DIRT_TILE, z / (DIRT_TILE * 0.668));
      // The whole scorch picture, turned and sized (its white border multiplies to nothing).
      const dx = x - c.x, dz = z - c.z, a = dx * cs + dz * sn, b = dz * cs - dx * sn;
      uvBurn.setXY(k, 0.5 + a / (2 * R), 0.5 + b / (2 * R));
      // The dirt: a ragged soft edge of its own per crater.
      const d = Math.hypot(a, b) / rc, ang = Math.atan2(b, a);
      const edge = DIRT_R * (1 + 0.1 * Math.sin(5 * ang + c.rot * 3) + 0.06 * Math.sin(9 * ang + c.rot * 7));
      const t = Math.min(1, Math.max(0, (edge - d) / 0.55)), al = 0.95 * t * t * (3 - 2 * t);
      // Inside the bowl it lifts the scorch's dark core back toward the dirt.
      const w = Math.min(1, Math.max(0, (1 - d) / 0.75)), lift = 1 + LIGHTEN * w * w * (3 - 2 * w);
      // ...toward a grey dust as it lifts: brightening the brown as it is turned it orange.
      // Half way only: all the way gave a green ground its green back.
      const [tr, tg, tb] = c.tint, q = al * lift / DIRT_K, gy = (tr + tg + tb) / 3, u = 0.7 * (1 - sat) * w;
      dirtCol.setXYZW(k, Math.min(1, q * (tr + (gy - tr) * u)), Math.min(1, q * (tg + (gy - tg) * u)), Math.min(1, q * (tb + (gy - tb) * u)), al);
    }
    const I = index.array, ib = c.slot * CELLS;
    let o = ib;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const v00 = base + j * G + i, v10 = v00 + 1, v01 = v00 + G, v11 = v01 + 1;
      // The ground's split of the lattice cell this sub-cell lies in.
      if (((Math.floor((gi0 + i) / sub) + Math.floor((gj0 + j) / sub)) & 1) === 0) { I.set([v00, v01, v11, v00, v10, v11], o); }
      else { I.set([v11, v01, v10, v00, v10, v01], o); }
      o += 6;
    }
    index.addUpdateRange(ib, CELLS);
    index.needsUpdate = true;
    for (const a of [pos, uvDirt, uvBurn, dirtCol]) {
      a.addUpdateRange(base * a.itemSize, VERTS * a.itemSize);
      a.needsUpdate = true;
    }
  }

  /** The terrain's own grain fades out under the dirt (TERRAIN_SCAR). */
  let scarDirty = false;
  const scarOf = c => ({ x: c.x, z: c.z, r: c.r * c.size * DIRT_R * 1.05 });
  const scarPx = () => TERRAIN_SCAR.SIZE / TERRAIN_SCAR.world.value;

  /** What turns the ground under `c` into earth: the dirt picture's hue at the
   *  ground's own brightness, a little darker (turned soil), over the ground's
   *  colour. Sand stays near 1; grass loses its green. */
  function tintFromGround(c, hf) {
    groundColourAt(c.x, c.z).then(col => {
      if (!col || !dirtMean || !list.includes(c) || hfSeen !== hf) return;
      const lum = v => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
      const L = lum(dirtMean), target = dirtMean.map(v => L + (v - L) * sat);
      const k = 0.85 * lum(col) / Math.max(1e-3, L);
      // Kept near 1: lifting a green ground's thin red and blue further shows magenta, or orange.
      c.tint = col.map((v, i) => Math.min(1.2, Math.max(0.7, k * target[i] / Math.max(1e-3, v))));
      // Blue never raised over green, nor red under it: a patch of pink or grey ground
      // under one tint for the whole crater came out lilac.
      c.tint[2] = Math.min(c.tint[2], c.tint[1]);
      c.tint[0] = Math.max(c.tint[0], c.tint[1]);
      drape(c, hf);
    });
  }

  /** A blast at `at` ([x, y, z] or {x, y, z}) graded `tier` (blast-tiers.js). */
  function blast(at, tier) {
    const spec = CRATERS.on ? CRATER_TIERS[tier] : null;
    const hf = collider?.()?.heightfield;
    if (!spec || !hf?.engineSurface) return null;
    if (hf !== hfSeen) { reset(); hfSeen = hf; }
    stats.blasts++;
    const x = at[0] ?? at.x, y = at[1] ?? at.y, z = at[2] ?? at.z;
    const ground = hf.engineSurface(x, z, sample).y;
    // In the air (flak, a roof), or in the water: nothing.
    if (!Number.isFinite(ground) || y - ground > 0.6 + spec.radius * 0.4 || ground <= (waterLevel?.() ?? -Infinity) + 0.3) {
      stats.skipped++;
      return null;
    }
    const f = spec.depth > 0 ? digField(hf) : null;
    const W = f ? f.dim * f.spacing : 0;
    let dug = null;
    if (f && x > spec.radius * 2 && x < W - spec.radius * 2 && -z > spec.radius * 2 && -z < W - spec.radius * 2) {
      dug = carve(f, x, z, spec.radius, spec.depth);
      if (dug) { redraw(f, dug); stats.dug++; } else stats.kept++;
    }
    const r = spec.radius;
    // Grass gone as far as the scorch shows (a tuft keeps the unburnt ground's
    // colour, and drew as pale shards on it); thrown stones out to the same, in the bowl too.
    clearGrassAt(x, z, r * 2.4, !!dug, r * 2.4);
    grassDirty = true;
    // A decal already there as big: re-lay it rather than stacking another.
    const same = list.find(c => c.r >= r * 0.8 && Math.hypot(c.x - x, c.z - z) < r * 0.35);
    if (!same) {
      const slot = written++ % MAX;
      const old = list.findIndex(c => c.slot === slot);
      if (old >= 0) {
        // Its dirt goes, so the ground's own grain comes back (a bare blur stayed).
        const [gone] = list.splice(old, 1);
        clearScar(TERRAIN_SCAR.data, TERRAIN_SCAR.SIZE, scarPx(), scarOf(gone), list.map(scarOf));
      }
      // Turned and sized at random, the scorch's share too: no two alike.
      const c = { x, z, r, rot: Math.random() * 6.283, size: 0.85 + 0.4 * Math.random(), slot, tint: [1, 1, 1] };
      list.push(c);
      drape(c, hf);
      paintScar(TERRAIN_SCAR.data, TERRAIN_SCAR.SIZE, scarPx(), scarOf(c));
      scarDirty = true;
      tintFromGround(c, hf);
      geo.setDrawRange(0, Math.min(written, MAX) * CELLS);
      for (const m of meshes) m.visible = true;
      stats.decals++;
    }
    if (dug) {
      // Every decal over the moved ground, laid again on it.
      const s = f.spacing, x0 = dug.i0 * s, x1 = dug.i1 * s, z0 = -dug.j1 * s, z1 = -dug.j0 * s;
      for (const c of list) {
        const R = c.r * c.size * SPAN * 1.42;
        if (c.x + R > x0 && c.x - R < x1 && c.z + R > z0 && c.z - R < z1) drape(c, hf);
      }
    }
    return dug ? 'dug' : 'decal';
  }

  function tick(dt) {
    // The keep mask and the height snapshot (~50 ms) once the level stands,
    // not on its first blast mid-fight.
    const hf = CRATERS.on ? collider?.()?.heightfield : null;
    if (hf && hf !== hfSeen) {
      reset();
      hfSeen = hf;
      useDirt(DESERT.has(levelDir?.()) ? dirtOf.sand : dirtOf.earth);
      TERRAIN_SCAR.world.value = hf.dim * hf.spacing;
      TERRAIN_SCAR.data.fill(0);
      scarDirty = true;
    }
    if (scarDirty) { scarDirty = false; TERRAIN_SCAR.tex.needsUpdate = true; }
    if (hf && !field && !digTried) { digTried = true; digField(hf); }
    // The level's own craters (scene.json `craters`, [{x, z, tier}] in world
    // metres): an earlier bombing, laid once the ground stands, as a blast lays one.
    if (hf && !presetDone) {
      presetDone = true;
      for (const c of preset?.() ?? []) blast([c.x, NaN, c.z], c.tier);   // NaN: on the ground, whatever its height
    }
    if (!grassDirty) return;
    flushIn -= dt;
    if (flushIn > 0) return;
    flushIn = FLUSH;
    grassDirty = false;
    flushGrassEdits();
  }

  return { blast, tick, reset, stats: () => ({ ...stats, live: list.length }) };
}
