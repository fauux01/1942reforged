// Local mod: a rocket's smoke as one continuous trail (features/ballistics).
//
// The owner, of the bazooka's trail: "it's using very few sprites probably to
// save processing power back in 2002... can we make it more realistic now
// right? like have it more streaky, instead of separate balls of smoke?"
// Retail's `e_rocketFume` puts out 100 round puffs a second (`Em_rocketFume_
// Smoke`, the `e_muzs1_I` sprite), each braked to a stop behind the rocket, so
// a 50 m/s Bazooka round leaves a string of beads. Here that emitter is left
// out (the motor's flame, `Em_rocketFume_Fire`, stays) and the rocket draws a
// ribbon through the points it passed instead:
//
//   - a strip turned to face the camera along the whole path, one draw per
//     trail, its texture streaked along the flight (procedural, no sprite);
//   - thin and dense at the motor, widening and thinning as it ages, each
//     point on its own clock, so the oldest part of the trail spreads and
//     fades first;
//   - drifting a little up and with the wind's slow wander, so it does not
//     hang as a rod;
//   - left behind when the round lands, until the last of it has faded.
//
// `?smokeribbon=0` puts retail's puffs back.

import * as THREE from 'three';

export const RIBBON = {
  on: typeof document !== 'undefined' && typeof location !== 'undefined'
    && new URLSearchParams(location.search).get('smokeribbon') !== '0',
  /** Seconds a point of the trail lives (and a random share more). */
  life: 5.5, lifeJitter: 0.35,
  /** Width (m) at the motor, and what it spreads to, and how fast. */
  width0: 0.22, width1: 2.8, spread: 1.6,
  /** Opacity where it leaves the motor. */
  alpha: 0.62,
  /** Metres between the trail's points. */
  spacing: 0.45,
  /** How far it rises (m/s) and wanders (m) as it ages. */
  rise: 0.22, wander: 0.55,
  /** The smoke's own colour, before the level's light. */
  color: [0.34, 0.33, 0.31],   // linear: a warm mid grey on screen
  /** Most points one trail holds, and most trails at once. */
  maxPoints: 700, maxTrails: 24,
};

let sharedTexture = null;
/** A smoke texture streaked along U (the flight), soft across V. */
function streakTexture() {
  if (sharedTexture) return sharedTexture;
  const W = 512, H = 128;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  // A few long strands, each a soft line across V that wanders a little
  // along U, summed with low-frequency body and a fine grain.
  const strands = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 7; i++) {
    strands.push({ v: 0.25 + rnd() * 0.5, w: 0.1 + rnd() * 0.14, a: 0.18 + rnd() * 0.22,
                   f1: 1 + Math.floor(rnd() * 3), p1: rnd() * 6.28, f2: 4 + Math.floor(rnd() * 6), p2: rnd() * 6.28,
                   amp: 0.05 + rnd() * 0.09 });
  }
  // Billows: soft blobs scattered along the trail, so it reads as rolling
  // smoke and never as straight lines.
  const billows = [];
  for (let i = 0; i < 26; i++) billows.push({ u: rnd(), v: 0.3 + rnd() * 0.4, r: 0.04 + rnd() * 0.07, a: 0.25 + rnd() * 0.35 });
  for (let x = 0; x < W; x++) {
    const u = x / W;
    for (let y = 0; y < H; y++) {
      const v = y / (H - 1);
      // Soft edges across the ribbon.
      const edge = Math.pow(Math.sin(Math.PI * v), 1.4);
      let s = 0.45;
      for (const b of billows) {
        // Wrapped along U so the texture tiles.
        let du = Math.abs(u - b.u); du = Math.min(du, 1 - du);
        const dd = (du * du * 4 + (v - b.v) * (v - b.v)) / (b.r * b.r);
        s += b.a * Math.exp(-dd);
      }
      for (const st of strands) {
        const centre = st.v + st.amp * Math.sin(2 * Math.PI * st.f1 * u + st.p1)
          + st.amp * 0.5 * Math.sin(2 * Math.PI * st.f2 * u + st.p2);
        const d = (v - centre) / st.w;
        s += st.a * Math.exp(-d * d);
      }
      // Body: slow lumps along the flight, so it is smoke and not a cable.
      s *= 0.8 + 0.2 * Math.sin(2 * Math.PI * 2 * u + 1.3) * Math.sin(2 * Math.PI * 7 * u + v * 5);
      const grain = 0.88 + 0.12 * rnd();
      const a = Math.max(0, Math.min(1, s * edge * grain * 0.75));
      const i = (y * W + x) * 4;
      const shade = 0.82 + 0.18 * Math.min(1, s);
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(255 * shade);
      img.data[i + 3] = Math.round(a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  sharedTexture = new THREE.CanvasTexture(c);
  sharedTexture.wrapS = THREE.RepeatWrapping;
  sharedTexture.wrapT = THREE.ClampToEdgeWrapping;
  sharedTexture.colorSpace = THREE.SRGBColorSpace;
  sharedTexture.anisotropy = 4;
  return sharedTexture;
}

/** The page's rocket trails. `page`: `scene`, `camera`, read live. */
export function createSmokeRibbons(page) {
  const trails = [];
  const _side = new THREE.Vector3(), _tan = new THREE.Vector3(), _toCam = new THREE.Vector3();
  let clock = 0;

  function makeTrail() {
    const N = RIBBON.maxPoints;
    const geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const color = new THREE.BufferAttribute(new Float32Array(N * 2 * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const uv = new THREE.BufferAttribute(new Float32Array(N * 2 * 2), 2).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', position);
    geometry.setAttribute('color', color);
    geometry.setAttribute('uv', uv);
    const index = [];
    for (let i = 0; i < N - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      index.push(a, b, c, b, d, c);
    }
    geometry.setIndex(index);
    const material = new THREE.MeshBasicMaterial({
      map: streakTexture(), vertexColors: true, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, fog: true,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'rocket smoke';
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return { mesh, points: [], live: false, last: null, along: 0, seed: Math.random() * 100 };
  }

  function addPoint(trail, p) {
    if (trail.points.length >= RIBBON.maxPoints) trail.points.shift();
    const life = RIBBON.life * (1 + (Math.random() * 2 - 1) * RIBBON.lifeJitter);
    trail.points.push({ x: p.x, y: p.y, z: p.z, born: clock, life, along: trail.along,
                        wx: Math.random() * 6.28, wz: Math.random() * 6.28 });
  }

  return {
    /** A trail starting at `at` (a THREE.Vector3), or null when off. */
    start(at) {
      if (!RIBBON.on || !page.scene) return null;
      if (trails.length >= RIBBON.maxTrails) {
        const old = trails.shift();
        old.mesh.parent?.remove(old.mesh);
      }
      const trail = makeTrail();
      trail.live = true;
      trail.last = at.clone();
      addPoint(trail, at);
      page.scene.add(trail.mesh);
      trails.push(trail);
      return trail;
    },
    /** The rocket is at `at` now: points every `spacing` metres since the last. */
    push(trail, at) {
      if (!trail?.live) return;
      const d = trail.last.distanceTo(at);
      if (d < RIBBON.spacing) return;
      const steps = Math.min(40, Math.floor(d / RIBBON.spacing));
      for (let i = 1; i <= steps; i++) {
        _tan.copy(trail.last).lerp(at, i / steps);
        trail.along += d / steps;
        addPoint(trail, _tan);
      }
      trail.last.copy(at);
    },
    /** The rocket is gone: the trail stays until it has faded. */
    end(trail, at = null) {
      if (!trail?.live) return;
      if (at) this.push(trail, at);
      trail.live = false;
    },
    clear() {
      for (const t of trails) t.mesh.parent?.remove(t.mesh);
      trails.length = 0;
    },
    tick(dt) {
      clock += dt;
      const cam = page.camera;
      if (!cam) return;
      for (let k = trails.length - 1; k >= 0; k--) {
        const trail = trails[k];
        // Points out of life go from the old end.
        while (trail.points.length && clock - trail.points[0].born > trail.points[0].life) trail.points.shift();
        if (!trail.live && trail.points.length < 2) {
          trail.mesh.parent?.remove(trail.mesh);
          trail.mesh.geometry.dispose();
          trail.mesh.material.dispose();
          trails.splice(k, 1);
          continue;
        }
        const pts = trail.points;
        const n = pts.length;
        const pos = trail.mesh.geometry.attributes.position.array;
        const col = trail.mesh.geometry.attributes.color.array;
        const uv = trail.mesh.geometry.attributes.uv.array;
        const [r, g, b] = RIBBON.color;
        for (let i = 0; i < n; i++) {
          const p = pts[i];
          const age = clock - p.born;
          const life = age / p.life;
          // Where the point has drifted to: up, and a slow wander.
          const wander = RIBBON.wander * Math.min(1, age / 3);
          const x = p.x + Math.sin(p.wx + age * 0.6 + trail.seed) * wander;
          const y = p.y + RIBBON.rise * age;
          const z = p.z + Math.sin(p.wz + age * 0.5 + trail.seed) * wander;
          // Its heading along the trail, for the strip's side.
          const a = pts[Math.max(0, i - 1)], c = pts[Math.min(n - 1, i + 1)];
          _tan.set(c.x - a.x, c.y - a.y, c.z - a.z);
          if (_tan.lengthSq() < 1e-8) _tan.set(0, 0, 1);
          _toCam.set(cam.position.x - x, cam.position.y - y, cam.position.z - z);
          _side.crossVectors(_tan, _toCam);
          const sl = _side.length();
          if (sl < 1e-6) _side.set(0, 1, 0); else _side.divideScalar(sl);
          const w = RIBBON.width0 + (RIBBON.width1 - RIBBON.width0) * (1 - Math.exp(-age / RIBBON.spread));
          // Thinner as it spreads and in the last of its life; faded in at
          // the motor end so the trail does not start as a hard edge.
          let alpha = RIBBON.alpha * Math.pow(Math.max(0, 1 - life), 1.5)
            * (RIBBON.width0 / w) ** 0.35;
          if (i === n - 1 && trail.live) alpha = 0;
          else if (i >= n - 4 && trail.live) alpha *= (n - 1 - i) / 4;
          if (i === 0) alpha = 0;
          const h = w / 2;
          const o = i * 6;
          pos[o] = x + _side.x * h; pos[o + 1] = y + _side.y * h; pos[o + 2] = z + _side.z * h;
          pos[o + 3] = x - _side.x * h; pos[o + 4] = y - _side.y * h; pos[o + 5] = z - _side.z * h;
          const ci = i * 8;
          // A touch darker where it is thick and new.
          const shade = 0.85 + 0.15 * Math.min(1, life * 2);
          col[ci] = r * shade; col[ci + 1] = g * shade; col[ci + 2] = b * shade; col[ci + 3] = alpha;
          col[ci + 4] = r * shade; col[ci + 5] = g * shade; col[ci + 6] = b * shade; col[ci + 7] = alpha;
          // Along the flight the streaks stay where they were laid down,
          // stretched a little as the trail spreads.
          const u = p.along / 9 - age * 0.04;
          const ui = i * 4;
          uv[ui] = u; uv[ui + 1] = 0; uv[ui + 2] = u; uv[ui + 3] = 1;
        }
        const geo = trail.mesh.geometry;
        geo.setDrawRange(0, Math.max(0, (n - 1) * 6));
        geo.attributes.position.needsUpdate = true;
        geo.attributes.color.needsUpdate = true;
        geo.attributes.uv.needsUpdate = true;
      }
    },
    get count() { return trails.length; },
  };
}
