// Local mod: sparks, ricochets, shrapnel and dust (features/combat-light).
//
// A round meeting a hull, a gun, a girder or a stone wall throws sparks off
// it, the most and the brightest off armour and metal (the owner: "especially
// tanks and metal objects"), some off stone, a few off the ground, none off
// water. It glances off as a glowing streak by the angle it struck at, never
// square on and most often skimming (tracers.js `ricochetChance`, the owner:
// "the sloper the angle the higher the chance"). The human's rounds and the
// hulls' are the guns' impacts (`guns.onImpact`, the round's own `dir`); the
// bots' hitscan rounds are cast against the world here, once a round, near
// the camera only.
//
// A blast throws shrapnel: hot fragments as thin streaks in every direction,
// stopped by the first wall or floor in their way (each is cast against the
// world), sparking and kicking up dust where they land, with a burst of
// sparks and a ring of dust at the blast. A hull blowing up throws far more,
// far farther (`hull`). Cosmetic: no fragment hurts anybody.

import * as THREE from './vendor/three.module.js';
import { ricochetChance, WATER_SKIP } from './tracers.js';
import { GPU } from './gpu-renderer.js';
import { createDustQuads } from './impact-sparks-tsl.js';

export const SPARKS = {
  /** Per surface family (collision-materials.js `materialFamily`): the
   *  chance of sparks, how many, and how fast they leave. */
  armour: { chance: 1, count: [14, 26], speed: 7 },
  metal: { chance: 1, count: [10, 20], speed: 6 },
  stone: { chance: 0.45, count: [5, 11], speed: 4.5 },
  ground: { chance: 0.15, count: [3, 7], speed: 3.5 },
  wood: { chance: 0.1, count: [3, 6], speed: 3 },
  water: { chance: 0, count: [0, 0], speed: 0 },
  /** Nothing farther than this from the camera (m). */
  range: 220,
  max: 4000,
  dustMax: 900,
};

/** The shrapnel of a blast, and of a hull blowing up. */
export const SHRAPNEL = {
  blast: { fragments: 46, reach: 30, speed: 230, sparks: 40, dust: 14, dustSize: 2.2 },
  hull: { fragments: 130, reach: 95, speed: 260, sparks: 110, dust: 34, dustSize: 3.4 },
};

function dot() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

/** A spark's streak: bright at the head (u = 1), gone at the tail, soft at
 *  its edges. */
function streakTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 8;
  const g = c.getContext('2d');
  const img = g.createImageData(64, 8);
  for (let x = 0; x < 64; x++) {
    const u = x / 63;
    const along = Math.pow(u, 1.8);
    for (let y = 0; y < 8; y++) {
      const v = (y - 3.5) / 3.5;
      const a = along * Math.exp(-v * v * 3);
      const i = (y * 64 + x) * 4;
      img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

/** How a spark is drawn: a streak along its flight, as long as the way it
 *  flew in `blur` s (the eye's motion blur: a round dot read wrong, the
 *  owner's play test), between `min` and `max` m, at least `pixels` wide. */
export const SPARK_STREAK = { blur: 0.045, min: 0.04, max: 2.6, width: 0.012, pixels: 1.1 };

function pool(max, material) {
  const pos = new Float32Array(max * 3), col = new Float32Array(max * 4), size = new Float32Array(max).fill(1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  // Each point its own size (a fragment's dust a hand across, a blast's a
  // room): `size` times its `aSize`.
  material.onBeforeCompile = shader => {
    shader.vertexShader = `attribute float aSize;\n${shader.vertexShader}`
      .replace('gl_PointSize = size;', 'gl_PointSize = size * aSize;');
  };
  material.customProgramCacheKey = () => 'bf-point-size';
  geo.setDrawRange(0, 0);
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  return { points, pos, col, size, vel: new Float32Array(max * 3), life: new Float32Array(max), ttl: new Float32Array(max),
           base: new Float32Array(max * 4), n: 0, max };
}
function kill(p, i) {
  const last = --p.n;
  if (i === last) return;
  p.pos.copyWithin(i * 3, last * 3, last * 3 + 3);
  p.vel.copyWithin(i * 3, last * 3, last * 3 + 3);
  p.col.copyWithin(i * 4, last * 4, last * 4 + 4);
  p.base.copyWithin(i * 4, last * 4, last * 4 + 4);
  p.life[i] = p.life[last]; p.ttl[i] = p.ttl[last]; p.size[i] = p.size[last];
}

/**
 * The page's sparks. `page`: `scene`, `camera`, `world` (its `collider`),
 * `tracers`, `flash(kind, at, scale)` (combat-light.js), read live.
 */
/** Local mod: the sparks off a soldier's kit (`gear`). */
export const GEAR_SPARK = { chance: 0.12, scale: 0.35 };

export function createImpactSparks(page) {
  let sparks = null, dust = null, streaks = null, dustQuads = null;
  const _m4 = new THREE.Matrix4(), _sx = new THREE.Vector3(), _sy = new THREE.Vector3(), _sz = new THREE.Vector3();
  const _mid = new THREE.Vector3(), _toCam = new THREE.Vector3(), _sc = new THREE.Color();
  const _r = new THREE.Vector3(), _n = new THREE.Vector3(), _d = new THREE.Vector3(), _v = new THREE.Vector3();

  function attach() {
    if (!page.scene) return false;
    if (!sparks) {
      const tex = dot();
      sparks = pool(SPARKS.max, new THREE.PointsMaterial({
        size: 0.06, sizeAttenuation: true, vertexColors: true, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, map: tex, fog: false,
      }));
      sparks.points.name = 'impact-sparks';
      // Drawn as streaks (`SPARK_STREAK`), not the points.
      sparks.points.visible = false;
      streaks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
        map: streakTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        fog: false, side: THREE.DoubleSide,
        // shortcut: 1000 streaks on WebGPU, where r169 picks a uniform buffer for an instanced mesh whose count is under
        // 1000 when it builds (0 here) and binds the whole matrix array, over the 64 KB limit at 4000 (a GPU error that
        // drops the draw). Sparks past 1000 draw no streak there; upgrade when three sizes that buffer by capacity.
      }), GPU ? Math.min(1000, SPARKS.max) : SPARKS.max);
      streaks.name = 'spark-streaks';
      streaks.frustumCulled = false;
      streaks.count = 0;
      streaks.setColorAt(0, new THREE.Color(1, 1, 1));
      dust = pool(SPARKS.dustMax, new THREE.PointsMaterial({
        size: 1, sizeAttenuation: true, vertexColors: true, transparent: true, depthWrite: false, map: tex,
      }));
      dust.points.name = 'impact-dust';
      if (GPU) { dust.points.visible = false; dustQuads = createDustQuads(dust, tex); }
    }
    for (const p of [sparks, dust]) if (p.points.parent !== page.scene) page.scene.add(p.points);
    if (streaks.parent !== page.scene) page.scene.add(streaks);
    if (dustQuads && dustQuads.parent !== page.scene) page.scene.add(dustQuads);
    return true;
  }
  function near(p, range = SPARKS.range) {
    const c = page.camera?.position;
    return !c || (c.x - p.x) ** 2 + (c.y - p.y) ** 2 + (c.z - p.z) ** 2 < range * range;
  }
  const vec = (a, fallback) => (a ? (a.isVector3 ? a : _v.set(a[0] ?? a.x, a[1] ?? a.y, a[2] ?? a.z)) : fallback);

  /** `k` sparks out of `p` about `dir`, `speed` m/s, living `life` s. */
  function spray(p, dir, k, speed, life, spread = 1.1, scale = 1) {
    for (let i = 0; i < k && sparks.n < sparks.max; i++) {
      const j = sparks.n++;
      const sp = speed * (0.4 + Math.random() * 0.9);
      const vx = dir.x + (Math.random() - 0.5) * spread, vy = dir.y + (Math.random() - 0.5) * spread + 0.3;
      const vz = dir.z + (Math.random() - 0.5) * spread;
      const l = Math.hypot(vx, vy, vz) || 1;
      sparks.pos.set([p.x, p.y, p.z], j * 3);
      sparks.vel.set([vx / l * sp, vy / l * sp, vz / l * sp], j * 3);
      sparks.life[j] = 0;
      sparks.ttl[j] = life * (0.4 + Math.random() * 0.8);
      sparks.col.set([3.0, 1.5, 0.42, 1], j * 4);
      // Its streak's length and width (`SPARK_STREAK`): a muzzle's are small.
      sparks.size[j] = scale;
    }
  }
  /** `k` dust puffs out of `p`, drifting out `speed` m/s and up. */
  function puff(p, k, speed = 1.5, size = 1.4, life = 2.2, outward = null) {
    for (let i = 0; i < k && dust.n < dust.max; i++) {
      const j = dust.n++;
      const a = Math.random() * Math.PI * 2;
      // Out along the ground, or off a face (`outward`) in a cone.
      const ox = outward ? outward.x + (Math.random() - 0.5) * 0.9 : Math.cos(a);
      const oy = outward ? outward.y + (Math.random() - 0.5) * 0.9 : 0;
      const oz = outward ? outward.z + (Math.random() - 0.5) * 0.9 : Math.sin(a);
      const sp = speed * (0.3 + Math.random() * 0.9);
      dust.pos.set([p.x + (Math.random() - 0.5) * 0.4, p.y + Math.random() * 0.3, p.z + (Math.random() - 0.5) * 0.4], j * 3);
      dust.vel.set([ox * sp + (Math.random() - 0.5) * 0.5, oy * sp + 0.4 + Math.random() * 0.8, oz * sp + (Math.random() - 0.5) * 0.5], j * 3);
      dust.life[j] = 0;
      dust.ttl[j] = life * (0.6 + Math.random() * 0.8);
      // Grey-brown, darker than the haze it rises into.
      const shade = 0.12 + Math.random() * 0.08;
      dust.base.set([shade, shade * 0.9, shade * 0.78, size], j * 4);
      dust.col.set([shade, shade * 0.9, shade * 0.78, 0], j * 4);
      dust.size[j] = size * (0.7 + Math.random() * 0.6);
    }
  }

  /**
   * A round struck `point` on a face of `normal`, travelling `dir`, on a
   * surface of `family`. `ricochet` false when a tracer glances it already
   * (tracers.js), `scale` the burst's share (a fragment's is small).
   */
  function hit(point, normal, dir, family = 'stone', { ricochet = true, scale = 1 } = {}) {
    const spec = SPARKS[family] ?? SPARKS.stone;
    const p = point.isVector3 ? point.clone() : new THREE.Vector3(point[0], point[1], point[2]);
    if (!near(p) || !attach()) return;
    _n.copy(vec(normal, _n.set(0, 1, 0))).normalize();
    _d.copy(vec(dir, _d.copy(_n).negate())).normalize();
    const cos = _d.dot(_n);
    // The round's way reflected off the face: where the sparks and a
    // ricochet go.
    _r.copy(_d).addScaledVector(_n, -2 * cos).normalize();
    const at = p.addScaledVector(_n, 0.03);
    if (Math.random() < Math.min(1, spec.chance * (scale < 1 ? 1.5 : 1))) {
      const k = Math.round((spec.count[0] + Math.random() * (spec.count[1] - spec.count[0])) * scale);
      _v.copy(_r).multiplyScalar(0.6).addScaledVector(_n, 0.5);
      spray(at, _v, k, spec.speed, family === 'armour' || family === 'metal' ? 0.55 : 0.4);
      // A hull's or a girder's shower lights what is near it.
      if ((family === 'armour' || family === 'metal') && scale >= 1) page.flash?.('rifle', at, 0.45);
    }
    // A little dust off stone and the ground: a fragment's a hand across.
    if (family === 'ground' || family === 'stone') puff(at, scale < 1 ? 1 : 2, 0.5, scale < 1 ? 0.22 : 0.45, 1.2, null);
    if (ricochet && page.tracers?.streak && Math.random() < ricochetChance(cos, family)) {
      // Off water (tracers.js WATER_SKIP): scattered wider, and low.
      const water = family === 'water';
      const sc = water ? WATER_SKIP.scatter : 0.3;
      _r.x += (Math.random() - 0.5) * sc; _r.y += Math.random() * (water ? WATER_SKIP.lift : 0.15); _r.z += (Math.random() - 0.5) * sc;
      _r.normalize();
      page.tracers.streak([at.x, at.y, at.z], [_r.x, _r.y, _r.z], 10 + Math.random() * 45,
        200 + Math.random() * 140, 2.5 + Math.random() * 1.5, { bounces: true, depth: 1 });
    }
  }

  /**
   * Shrapnel, sparks and dust out of a blast at `center` (`spec`: SHRAPNEL's)
   * on the face of `normal` (a shell on a tank's side, a grenade on the
   * street, a charge on a wall), of `family`. Fragments leave the struck
   * side only (one aimed into the face is turned back off it), and the dust
   * and the sparks come off the face: a ring on the ground, a cone off a
   * wall, little but sparks off armour. With no face (a shell bursting at
   * the end of its life) the ground just under it is the face, else none:
   * an air burst throws its fragments every way and raises no dust.
   */
  function burst(center, spec, scale = 1, normal = null, family = null) {
    const c = center.isVector3 ? center.clone() : new THREE.Vector3(center[0] ?? center.x, center[1] ?? center.y, center[2] ?? center.z);
    if (!near(c, SPARKS.range * 1.5) || !attach()) return;
    let n = normal ? new THREE.Vector3(normal[0] ?? normal.x, normal[1] ?? normal.y, normal[2] ?? normal.z) : null;
    if (n && n.lengthSq() > 1e-6) n.normalize(); else n = null;
    let ground = null;
    if (!n) {
      const col = page.world?.collider;
      const h = col?.cast ? col.cast(c.x, c.y + 0.2, c.z, 0, -1, 0, 2.5, -1) : null;
      if (h) { n = new THREE.Vector3(0, 1, 0); ground = c.y + 0.2 - h.t; c.y = ground + 0.05; }
    }
    const onGround = !!n && n.y > 0.6;
    const armour = family === 'armour' || family === 'metal';
    const frags = Math.round(spec.fragments * scale);
    for (let i = 0; i < frags; i++) {
      const d = new THREE.Vector3().randomDirection();
      if (n) {
        // Off the struck face: into it is turned back out of it.
        const k = d.dot(n);
        if (k < 0) d.addScaledVector(n, -2 * k);
        d.addScaledVector(n, 0.2);
        // On the ground, low and wide rather than straight up.
        if (onGround) d.y *= 0.55;
      }
      d.normalize();
      const reach = spec.reach * scale * (0.25 + Math.random() * 0.75);
      const o = n ? c.clone().addScaledVector(n, 0.15) : c;
      page.tracers?.streak([o.x, o.y, o.z], [d.x, d.y, d.z], reach,
        spec.speed * (0.55 + Math.random() * 0.7), 0.5 + Math.random() * 0.9, {
          width: 0.022,
          // Where a fragment strikes: a spark or two and a little dust.
          onArrive: (at, h) => { if (h) hit(at, h.normal, d, h.family, { ricochet: false, scale: 0.35 }); },
        });
    }
    const out = n ?? _v.set(0, 1, 0);
    const from = n ? c.clone().addScaledVector(n, 0.2) : c;
    spray(from, out.clone().multiplyScalar(0.7), Math.round(spec.sparks * scale * (armour ? 1.4 : 1)), 14, 1.1, 2.0);
    if (!n) return;                     // an air burst: no dust
    const dustN = Math.round(spec.dust * scale * (armour ? 0.3 : 1));
    if (onGround) puff(from, dustN, 3.5 * scale, spec.dustSize * scale, 3.2);
    else puff(from, dustN, 2.5 * scale, spec.dustSize * scale, 2.6, n);
  }

  return {
    hit,
    /** Local mod: the pools built now, for the warm-up to compile (map.html
     *  `warmLateFx`): built on the first impact, they compiled mid-fight. */
    prewarm() { return attach() ? [streaks, sparks.points, dust.points, ...(dustQuads ? [dustQuads] : [])] : []; },
    /**
     * A streak of sparks out of a gun's muzzle at `at` [x, y, z] along `dir`
     * (burnt powder and bits of the bore: the owner, "just sometimes"). The
     * caller rolls the chance.
     */
    muzzle(at, dir) {
      const p = new THREE.Vector3(at[0], at[1], at[2]);
      if (!near(p) || !attach()) return;
      _v.set(dir[0], dir[1], dir[2]).normalize();
      // A fan out of the muzzle, as the owner's reference footage has it: a
      // dozen or so short streaks in a narrow cone, gone within a metre or
      // two (the first cut's flew 30 m/s for half a second and drew 2 m
      // streaks: too big, too far, play test 8). Blasts keep theirs.
      spray(p, _v, 10 + Math.floor(Math.random() * 12), 14, 0.2, 0.5, 0.45);
    },
    /**
     * Local mod: a round into a soldier now and then strikes his kit (a
     * buckle, a magazine, the helmet's rim) and throws a few small sparks
     * (the owner: "just make it a bit smaller"). `GEAR_SPARK.chance` of the
     * hits, at `GEAR_SPARK.scale` of a metal strike, no ricochet, no light.
     */
    gear(point, dir) {
      if (!point || Math.random() >= GEAR_SPARK.chance) return;
      const n = dir ? [-dir[0], -dir[1], -dir[2]] : null;
      hit(point, n, dir, 'metal', { ricochet: false, scale: GEAR_SPARK.scale });
    },
    /** A grenade's, a shell's, a charge's blast of `radius` m at `center`,
     *  on the face of `normal` (null: none) of `family`. */
    blast(center, radius = 6, normal = null, family = null) {
      burst(center, SHRAPNEL.blast, Math.min(1.6, Math.max(0.6, radius / 8)), normal, family);
    },
    /** A hull blowing up at `center`: off the ground under it. */
    hull(center) { burst(center, SHRAPNEL.hull, 1, null, null); page.flash?.('big', center, 1.4); },
    /**
     * A hitscan round from `origin` along `dir` that stopped at `dist` on a
     * body, or flew on (null): the world says what it met first, and that
     * sparks. `familyOf(material)` the surface's family; `ricochet` false
     * when a tracer glances it already.
     */
    round(origin, dir, dist, familyOf, { ricochet = true } = {}) {
      const c = page.world?.collider;
      if (!c?.cast || !origin || !dir) return;
      const o = new THREE.Vector3(origin[0], origin[1], origin[2]);
      if (!near(o)) return;
      const far = Number.isFinite(dist) && dist > 0 ? dist : 600;
      const h = c.cast(o.x, o.y, o.z, dir[0], dir[1], dir[2], far + 0.05, -1);
      if (!h || h.t >= far) return;   // it met the body first
      const family = h.kind === 'terrain' ? 'ground' : (familyOf?.(h.material) ?? 'stone');
      hit([o.x + dir[0] * h.t, o.y + dir[1] * h.t, o.z + dir[2] * h.t], [h.nx ?? 0, h.ny ?? 1, h.nz ?? 0], dir, family,
          { ricochet });
    },
    tick(dt) {
      if (!sparks || dt <= 0) return;
      for (let i = sparks.n - 1; i >= 0; i--) {
        sparks.life[i] += dt;
        const t = sparks.life[i] / sparks.ttl[i];
        if (t >= 1) { kill(sparks, i); continue; }
        const o = i * 3, v = sparks.vel, p = sparks.pos;
        v[o + 1] -= 9.81 * dt;
        v[o] *= 0.985; v[o + 2] *= 0.985;
        p[o] += v[o] * dt; p[o + 1] += v[o + 1] * dt; p[o + 2] += v[o + 2] * dt;
        // White-hot to orange, then out.
        // Gold to deep orange (the owner's reference footage), not white.
        sparks.col[i * 4] = 3.0 - 0.6 * t; sparks.col[i * 4 + 1] = 1.5 - 0.95 * t; sparks.col[i * 4 + 2] = 0.42 - 0.38 * t;
        sparks.col[i * 4 + 3] = 1 - t * t;
      }
      // Each spark a streak from where it was `blur` s ago to where it is,
      // turned to face the eye about its own line.
      const cam = page.camera;
      if (cam && streaks) {
        const pix = cam.isPerspectiveCamera
          ? 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) / Math.max(1, innerHeight) : 0.002;
        let k = 0;
        for (let i = 0; i < sparks.n; i++) {
          const o = i * 3, v = sparks.vel, p = sparks.pos;
          const speed = Math.hypot(v[o], v[o + 1], v[o + 2]);
          if (speed < 1e-4) continue;
          if (k >= streaks.instanceMatrix.count) break;
          const sc = sparks.size[i] || 1;
          const len = Math.min(SPARK_STREAK.max * sc, Math.max(SPARK_STREAK.min, speed * SPARK_STREAK.blur * sc));
          _sx.set(v[o] / speed, v[o + 1] / speed, v[o + 2] / speed);
          _mid.set(p[o], p[o + 1], p[o + 2]).addScaledVector(_sx, -len / 2);
          _toCam.subVectors(cam.position, _mid);
          const camDist = _toCam.length();
          _sy.crossVectors(_sx, _toCam);
          if (_sy.lengthSq() < 1e-10) continue;
          _sy.normalize();
          _sz.crossVectors(_sx, _sy);
          const w = Math.max(SPARK_STREAK.width * sc, camDist * pix * SPARK_STREAK.pixels * Math.min(1, 0.4 + sc));
          _m4.makeBasis(_sx.multiplyScalar(len), _sy.multiplyScalar(w), _sz).setPosition(_mid);
          streaks.setMatrixAt(k, _m4);
          const a = sparks.col[i * 4 + 3];
          _sc.setRGB(sparks.col[i * 4] * a, sparks.col[i * 4 + 1] * a, sparks.col[i * 4 + 2] * a);
          streaks.setColorAt(k, _sc);
          k++;
        }
        streaks.count = k;
        // Local mod: only the live streaks' slots go to the GPU, not the whole
        // `SPARKS.max` buffer (256 KB of matrices) every frame (the owner,
        // 2026-11-29: machine-gun fire into walls "will make lag spikes").
        streaks.instanceMatrix.clearUpdateRanges();
        streaks.instanceMatrix.addUpdateRange(0, Math.max(1, k) * 16);
        streaks.instanceMatrix.needsUpdate = true;
        if (streaks.instanceColor) {
          streaks.instanceColor.clearUpdateRanges();
          streaks.instanceColor.addUpdateRange(0, Math.max(1, k) * 3);
          streaks.instanceColor.needsUpdate = true;
        }
      }
      for (let i = dust.n - 1; i >= 0; i--) {
        dust.life[i] += dt;
        const t = dust.life[i] / dust.ttl[i];
        if (t >= 1) { kill(dust, i); continue; }
        const o = i * 3, v = dust.vel, p = dust.pos;
        v[o] *= 0.96; v[o + 2] *= 0.96; v[o + 1] *= 0.97;
        p[o] += v[o] * dt; p[o + 1] += v[o + 1] * dt; p[o + 2] += v[o + 2] * dt;
        // In fast, thinning out slowly.
        const a = Math.min(1, t * 6) * (1 - t) * 0.55;
        dust.col[i * 4 + 3] = a;
      }
      for (const pl of [sparks, dust]) {
        pl.points.geometry.attributes.aSize.needsUpdate = true;
        pl.points.geometry.setDrawRange(0, pl.n);
        pl.points.geometry.attributes.position.needsUpdate = true;
        pl.points.geometry.attributes.color.needsUpdate = true;
      }
      dustQuads?.sync(dust.n);
    },
    get count() { return sparks?.n ?? 0; },
    get dust() { return dust?.n ?? 0; },
  };
}
