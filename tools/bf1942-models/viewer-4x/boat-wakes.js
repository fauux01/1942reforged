// Local mod: a white wake behind every boat under way (the owner,
// 2026-11-22: "white water streaks behind boats and landing crafts when they
// are moving ... keep it easy on the CPU"). Retail draws none: its effects
// library has a raft's (`e_WaterBackRaft`) and the sinkings, nothing for a
// hull's passage.
//
// One flat strip per moving hull, lying on the sea behind its stern: a ring
// of the stern's last positions (one every `spacing` metres, at most
// `points`), two vertices each. The CPU writes a point when the stern has
// moved `spacing` and moves the strip's head every frame (two vertices); the
// strip's spread, its fade and its foam are the shader's, off each point's
// birth time. One draw a moving hull, no texture: the foam is a hash noise in
// world space, so it stays put on the water as the hull draws away.

import * as THREE from './vendor/three.module.js';
import { GPU, gpuStub } from './gpu-renderer.js';

export const BOAT_WAKES = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('wakes') !== '0',
  /** A hull slower than this lays no new wake (m/s); what is laid fades. */
  minSpeed: 1.5,
  /** Metres between two points of the trail. */
  spacing: 2.5,
  /** Points a trail keeps (its length is about `points x spacing`). */
  points: 40,
  /** Seconds a point lives. */
  life: 9,
  /** Metres a second the wake spreads to each side as it ages. */
  spread: 0.9,
  /** Its half width at the stern, as a share of the hull's beam. */
  startWidth: 0.45,
  /** Brightest foam (0..1). */
  strength: 0.85,
  /** Hulls farther than this from the camera keep no wake (m). */
  range: 600,
  /** Metres over the sea's level the strip lies. */
  lift: 0.06,
};

const VERT = /* glsl */`
  attribute float birth;
  attribute float side;
  attribute vec2 perp;
  attribute float halfStart;
  uniform float uTime;
  uniform float uSpread;
  uniform float uLevel;
  varying float vAge;
  varying float vSide;
  varying vec2 vWorld;
  #include <fog_pars_vertex>
  void main() {
    float age = max( uTime - birth, 0.0 );
    float halfW = halfStart + age * uSpread;
    vec3 p = vec3( position.x + perp.x * side * halfW, uLevel, position.z + perp.y * side * halfW );
    vAge = age;
    vSide = side;
    vWorld = p.xz;
    vec4 mvPosition = modelViewMatrix * vec4( p, 1.0 );
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const FRAG = /* glsl */`
  uniform float uLife;
  uniform float uStrength;
  varying float vAge;
  varying float vSide;
  varying vec2 vWorld;
  #include <fog_pars_fragment>
  float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
  float noise( vec2 p ) {
    vec2 i = floor( p ), f = fract( p );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( hash( i ), hash( i + vec2( 1.0, 0.0 ) ), f.x ),
                mix( hash( i + vec2( 0.0, 1.0 ) ), hash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
  }
  void main() {
    float t = clamp( vAge / uLife, 0.0, 1.0 );
    // Fresh foam is white and fades over its life; the young churn behind
    // the stern brightest.
    float fade = pow( 1.0 - t, 1.6 ) * ( 0.75 + 0.25 * ( 1.0 - smoothstep( 0.0, 0.15, t ) ) );
    // Across: the two arms of the wake brighter than its middle, soft edges.
    float a = abs( vSide );
    float across = smoothstep( 1.0, 0.7, a ) * mix( 0.35, 1.0, smoothstep( 0.15, 0.8, a ) );
    // Foam that breaks up as it ages, fixed to the water.
    float n = noise( vWorld * 1.3 ) * 0.55 + noise( vWorld * 4.2 ) * 0.45;
    float foam = smoothstep( 0.22 + 0.45 * t, 0.8, n + 0.3 * ( 1.0 - t ) );
    float alpha = uStrength * fade * across * foam;
    if ( alpha < 0.004 ) discard;
    gl_FragColor = vec4( vec3( 0.93, 0.96, 0.98 ), alpha );
    #include <fog_fragment>
  }`;

/** `page`: `scene`, `camera`, `world` (getters), `vehicles` (the registry),
 *  `damageVisuals` (owner -> { node, wrecked }). */
export function createBoatWakes(page) {
  if (GPU) return gpuStub('boat-wakes');
  const trails = new Map();          // hull node -> trail
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _fwd = new THREE.Vector3();
  let time = 0;

  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uSpread: { value: BOAT_WAKES.spread }, uLevel: { value: 0 },
      uLife: { value: BOAT_WAKES.life }, uStrength: { value: BOAT_WAKES.strength },
    }]),
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    fog: true,
    side: THREE.DoubleSide,
  });
  material.userData.boatWake = true;

  /** The hull's beam and its stern's distance behind its origin, off its own
   *  box (forward is -Z in the hull's frame). */
  function measure(node) {
    node.updateWorldMatrix(true, true);
    const inv = node.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    const b = new THREE.Box3();
    node.traverse(o => {
      // The drawn hull only: not its collision, its hidden LOD rungs, nor
      // its effect points (an LCVP's `Em_WaterBackSmallFoam` stands 11 m
      // behind it, which put the wake's start 5 m off the stern).
      if (!o.isMesh || !o.geometry || !o.visible || o.userData?.collision || o.userData?.effect
          || /_collision|^em_|^e_/i.test(o.name)) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      b.copy(o.geometry.boundingBox).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      box.union(b);
    });
    if (box.isEmpty()) return { beam: 3, stern: 4 };
    return { beam: Math.max(1.5, box.max.x - box.min.x), stern: Math.max(1, box.max.z) };
  }

  function makeTrail(node) {
    const n = BOAT_WAKES.points + 1;          // the ring, plus the live head
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 2 * 3);
    const birth = new Float32Array(n * 2);
    const side = new Float32Array(n * 2);
    const perp = new Float32Array(n * 2 * 2);
    const halfStart = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { side[i * 2] = -1; side[i * 2 + 1] = 1; }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('birth', new THREE.BufferAttribute(birth, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('side', new THREE.BufferAttribute(side, 1));
    g.setAttribute('perp', new THREE.BufferAttribute(perp, 2).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('halfStart', new THREE.BufferAttribute(halfStart, 1).setUsage(THREE.DynamicDrawUsage));
    const index = new Uint16Array((n - 1) * 6);
    g.setIndex(new THREE.BufferAttribute(index, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    // Bounds big enough never to cull it: the trail is under 200 m long and
    // the camera's own range test does the rest.
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const mesh = new THREE.Mesh(g, material);
    mesh.name = 'boat-wake';
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 0;
    page.scene?.add(mesh);
    const m = measure(node);
    // `pts`: the ring's points, oldest first: { x, z, px, pz, t, w }.
    return { node, mesh, g, pts: [], beam: m.beam, stern: m.stern, last: null, seen: 0 };
  }

  function dropTrail(t) {
    t.mesh.removeFromParent();
    t.g.dispose();
    trails.delete(t.node);
  }

  /** Lay the ring and the head into the geometry. */
  function write(t, head) {
    const list = head ? [...t.pts, head] : t.pts;
    const g = t.g;
    const pos = g.attributes.position.array, birth = g.attributes.birth.array;
    const perp = g.attributes.perp.array, half = g.attributes.halfStart.array;
    const index = g.index.array;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      for (let s = 0; s < 2; s++) {
        const v = i * 2 + s;
        pos[v * 3] = p.x; pos[v * 3 + 1] = 0; pos[v * 3 + 2] = p.z;
        birth[v] = p.t; perp[v * 2] = p.px; perp[v * 2 + 1] = p.pz; half[v] = p.w;
      }
    }
    let k = 0;
    for (let i = 0; i + 1 < list.length; i++) {
      const a = i * 2, b = (i + 1) * 2;
      index[k++] = a; index[k++] = a + 1; index[k++] = b;
      index[k++] = a + 1; index[k++] = b + 1; index[k++] = b;
    }
    g.setDrawRange(0, k);
    for (const name of ['position', 'birth', 'perp', 'halfStart']) g.attributes[name].needsUpdate = true;
    g.index.needsUpdate = true;
  }

  function tick(dt) {
    const visuals = page.damageVisuals;
    const sea = page.world?.collider?.waterLevel;
    if (!BOAT_WAKES.on || !visuals || !Number.isFinite(sea) || !(dt > 0)) {
      for (const t of [...trails.values()]) dropTrail(t);
      return;
    }
    time += dt;
    material.uniforms.uTime.value = time;
    material.uniforms.uLevel.value = sea + BOAT_WAKES.lift;
    const cam = page.camera?.position;
    const range2 = BOAT_WAKES.range ** 2;
    const stamp = (tick.stamp = (tick.stamp ?? 0) + 1);
    for (const visual of visuals.values()) {
      const node = visual?.node;
      // Not `padAbsent`: a ship's held landing craft carries it and is
      // driven all the same. A hull that is not fielded is hidden.
      if (!node || visual.wrecked || !node.visible) continue;
      const inst = page.vehicles?.instanceOf?.(node);
      const drive = inst?.drive;
      if (inst?.rootKind !== 'ship' || !drive?.state?.velocity) continue;
      node.getWorldPosition(_p);
      if (cam && _p.distanceToSquared(cam) > range2) continue;
      let t = trails.get(node);
      const v = drive.state.velocity;
      const speed = Math.hypot(v.x, v.z);
      if (!t) {
        if (speed < BOAT_WAKES.minSpeed) continue;
        t = makeTrail(node);
        trails.set(node, t);
      }
      t.seen = stamp;
      node.getWorldQuaternion(_q);
      _fwd.set(0, 0, -1).applyQuaternion(_q);
      const fl = Math.hypot(_fwd.x, _fwd.z) || 1;
      const fx = _fwd.x / fl, fz = _fwd.z / fl;
      // The stern, on the water: behind the origin along the heading.
      const sx = _p.x - fx * t.stern, sz = _p.z - fz * t.stern;
      const w = t.beam * BOAT_WAKES.startWidth;
      const moving = speed >= BOAT_WAKES.minSpeed && Math.abs(_p.y - sea) < 6;
      // Points older than their life are gone.
      while (t.pts.length && time - t.pts[0].t > BOAT_WAKES.life) t.pts.shift();
      const lastPt = t.pts[t.pts.length - 1];
      if (moving && (!lastPt || Math.hypot(sx - lastPt.x, sz - lastPt.z) >= BOAT_WAKES.spacing)) {
        t.pts.push({ x: sx, z: sz, px: -fz, pz: fx, t: time, w });
        if (t.pts.length > BOAT_WAKES.points) t.pts.shift();
      }
      if (!t.pts.length) { dropTrail(t); continue; }
      // The head follows the stern between points, while she is under way.
      const head = moving ? { x: sx, z: sz, px: -fz, pz: fx, t: time, w } : null;
      write(t, head);
    }
    // A hull gone, wrecked, out of range or stopped long enough: its trail
    // fades out where it lies, then goes.
    for (const t of [...trails.values()]) {
      if (t.seen === stamp) continue;
      while (t.pts.length && time - t.pts[0].t > BOAT_WAKES.life) t.pts.shift();
      if (!t.pts.length) dropTrail(t);
      else write(t, null);
    }
  }

  return {
    tick,
    stats: () => ({ trails: trails.size, points: [...trails.values()].reduce((a, t) => a + t.pts.length, 0) }),
    dispose() { for (const t of [...trails.values()]) dropTrail(t); material.dispose(); },
  };
}
