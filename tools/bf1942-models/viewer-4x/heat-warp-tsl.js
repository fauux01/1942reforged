// Local mod (features/blast-effects, 2026-12-17): heat shimmer over fires and
// the bend of light at a blast's shock front, WebGPU only. The owner asked
// whether WebGPU could bend light over flames and round shock waves.
//
// No extra scene is drawn. Each frame the page hands over the fires burning
// and the shock fronts racing out; the nearest `slots` of each are projected
// to the screen here, and one screen quad reads the world through offsets it
// works out from them: a fine rising shimmer in a column over each fire, a
// lens-like push and pull in a thin ring at each front. Where the world is
// nearer the eye than the fire or the front (a wall in front of a burning
// wreck) nothing bends. The result goes into `blurRT` and is copied back into
// the world's target, as the motion blur does (gpu-post.js). It runs before the
// late effects are drawn (map.html `drawLateFx`), so the flames and the smoke
// themselves never bend, only what is seen through the hot air.
//
// `?warp=0` turns it off; `HEAT_WARP` is live (`__heatWarp` with `?shots=1`).
import * as THREE from './vendor/three.module.js';

export const HEAT_WARP = {
  on: new URLSearchParams(globalThis.location?.search ?? '').get('warp') !== '0',
  /** Fires and fronts drawn at once, the nearest first. */
  slots: 6,
  /** Nothing farther than this bends (m). */
  range: 160,
  /** Heat: the shimmer's push (uv, about 2 px at 1080 lines), its ripples (across the screen's height), and its column.
   *  Fixed on screen, not grown with the fire: scaled with the column, a near fire's air rolled in metre-long waves
   *  and smeared its own flames (the owner, 2026-12-18). */
  heat: 0.0022, ripples: 110, heatWidth: 1.6, heatHeight: 5,
  /** The shock front: a thin shell, bent only at its rim. Its push (uv, about 6 px at 1080 lines), its width (fraction
   *  of its radius) and the least width on screen (uv). A band 12 % of the radius wide read as a lens rolling out; the
   *  owner's photos of real blasts show a hairline arc well outside the smoke (2026-12-18). */
  shock: 0.006, shockWidth: 0.02, shockMinWidth: 0.0025,
  /** Nothing bends where the world is nearer than the fire or front (off: for testing). */
  occlude: true,
};

/** `opts`: { target, blurRT, copyQuad } from gpu-post.js. Returns { run(camera, fires, shocks) }. */
export function createHeatWarp(renderer, { target, blurRT, copyQuad }) {
  const vec3d = x => THREE.vec3(x, x, x);
  const { Fn, vec2, vec4, float, uniform, texture, uv, sin, cos, exp, abs, length, normalize, smoothstep, max, min, step, QuadMesh, NodeMaterial } = THREE;
  const N = HEAT_WARP.slots;
  // Each slot: a = (u, v of its base or centre, half width, height) in uv; b = (view depth, strength, ring width, 0).
  const heatA = Array.from({ length: N }, () => uniform(new THREE.Vector4()));
  const heatB = Array.from({ length: N }, () => uniform(new THREE.Vector4()));
  const shockA = Array.from({ length: N }, () => uniform(new THREE.Vector4()));
  const shockB = Array.from({ length: N }, () => uniform(new THREE.Vector4()));
  const cam = uniform(new THREE.Vector4());      // near, far, time
  const dbg = uniform(0).onRenderUpdate((_, s) => { s.value = HEAT_WARP.debugDepth ? 1 : 0; });
  const heatK = uniform(0).onRenderUpdate((_, s) => { s.value = HEAT_WARP.heat; });
  const rippleK = uniform(0).onRenderUpdate((_, s) => { s.value = HEAT_WARP.ripples; });
  const aspect = uniform(1);
  const mat = new NodeMaterial();
  mat.fragmentNode = Fn(() => {
    const p = uv();
    const d = texture(target.depthTexture, p).r;
    // The world's distance here (the same form as gpu-post.js's viewZ, positive).
    // Where nothing wrote depth (the sky: its box draws with depth writes off) the target holds its clear,
    // read here as 0 (measured: a gate on it hid the shimmer against the sky); either end is the far plane.
    const z0 = cam.x.mul(cam.y).div(cam.y.sub(cam.x).mul(d).sub(cam.y)).negate();
    const z = THREE.select(d.lessThanEqual(1e-6).or(d.greaterThanEqual(0.999999)), cam.y, z0);
    const t = cam.z;
    // Screen coordinates in ripples, square pixels: the shimmer's grain is the same near and far.
    const sx = p.x.mul(aspect).mul(rippleK), sy = p.y.mul(rippleK);
    // Rising cells, broken up across (no straight bands), a second finer set over them.
    const w = sin(sy.add(t.mul(7)).add(sin(sx.mul(0.6).add(t.mul(1.3))).mul(1.8)))
      .add(sin(sy.mul(1.9).add(sx.mul(0.8)).add(t.mul(11))).mul(0.45));
    const w2 = cos(sy.mul(1.4).sub(sx.mul(0.9)).add(t.mul(9)));
    const ripple = vec2(w, w2.mul(0.35));
    let off = vec2(0);
    for (let i = 0; i < N; i++) {
      const a = heatA[i], b = heatB[i];
      // Column coordinates: x across (-1..1), y up from the base (0..1). Rows run top-down.
      const lx = p.x.sub(a.x).div(max(a.z, 1e-5));
      const ly = a.y.sub(p.y).div(max(a.w, 1e-5));
      // A column small on screen (far off) shimmers less: its air is as fine, its push no bigger than it.
      const mask = float(1).sub(smoothstep(0.55, 1, abs(lx))).mul(smoothstep(0, 0.12, ly)).mul(float(1).sub(smoothstep(0.55, 1, ly)))
        .mul(step(b.x.sub(1.5), z)).mul(b.y).mul(min(float(1), a.w.mul(4)));
      off = off.add(ripple.mul(mask));
    }
    off = off.mul(heatK);
    for (let i = 0; i < N; i++) {
      const a = shockA[i], b = shockB[i];
      // In units of the front's radius on screen (x and y each by their own).
      const q = p.sub(a.xy).div(vec2(max(a.z, 1e-5), max(a.w, 1e-5)));
      const r = length(q);
      const f = r.sub(1).div(max(b.z, 1e-4));
      // The derivative of a narrow bump: a lens that pushes out ahead of the front and pulls in behind it.
      const ring = f.negate().mul(exp(f.mul(f).negate()));
      // Outward on screen (the front's x and y radii differ by the aspect), its length 1 in uv per uv of height.
      const dir = normalize(q.add(1e-5)).mul(vec2(a.z, a.w)).div(max(a.w, 1e-5));
      off = off.add(dir.mul(ring).mul(b.y).mul(step(b.x, z)));
    }
    return THREE.select(dbg.greaterThan(0.5), vec4(vec3d(z.div(60)), 1), vec4(texture(target.texture, p.add(off)).rgb, 1));
  })();
  const quad = new QuadMesh(mat);
  const v = new THREE.Vector3();
  const order = (list, camPos) => list
    .map(s => ({ s, d: Math.hypot(s.x - camPos.x, s.y - camPos.y, s.z - camPos.z) }))
    .filter(o => o.d < HEAT_WARP.range && o.s.k > 0.02)
    .sort((a, b) => a.d - b.d).slice(0, N);
  /** uv of a world point and its distance in front (negative: behind the eye). */
  const project = (camera, x, y, z) => {
    v.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    const depth = -v.z;
    v.applyMatrix4(camera.projectionMatrix);
    return [v.x * 0.5 + 0.5, 0.5 - v.y * 0.5, depth];
  };

  return {
    /** `fires`: [{ x, y, z, size, k }] (size m, k 0..1); `shocks`: [{ x, y, z, radius, k }]. True when it drew. */
    run(camera, fires, shocks) {
      if (!HEAT_WARP.on || !camera?.isPerspectiveCamera) return false;
      const P = camera.projectionMatrix.elements, at = camera.position;
      const fs = order(fires, at), ss = order(shocks, at);
      let used = 0;
      for (let i = 0; i < N; i++) {
        const o = fs[i];
        let k = 0;
        if (o) {
          const [u, w, depth] = project(camera, o.s.x, o.s.y, o.s.z);
          if (depth > 0.5) {
            // Half its width and its height on screen, in uv.
            const half = o.s.size * HEAT_WARP.heatWidth * P[0] * 0.5 / depth, tall = o.s.size * HEAT_WARP.heatHeight * P[5] * 0.5 / depth;
            heatA[i].value.set(u, w, half, tall);
            k = o.s.k * Math.min(1, 1.3 - o.d / HEAT_WARP.range);
            heatB[i].value.set(HEAT_WARP.occlude ? depth : -1e6, k, 0, 0);
          }
        }
        if (!k) heatB[i].value.set(0, 0, 0, 0);
        else used++;
        const q = ss[i];
        let ks = 0;
        if (q) {
          const [u, w, depth] = project(camera, q.s.x, q.s.y, q.s.z);
          if (depth > 0.5) {
            const rx = q.s.radius * P[0] * 0.5 / depth, ry = q.s.radius * P[5] * 0.5 / depth;
            shockA[i].value.set(u, w, rx, ry);
            // The push in uv, at most HEAT_WARP.shock, less for a front far off or nearly gone.
            ks = HEAT_WARP.shock * q.s.k * Math.min(1, ry * 4);
            // Its width in radii, never thinner on screen than `shockMinWidth`.
            const width = Math.max(HEAT_WARP.shockWidth, HEAT_WARP.shockMinWidth / Math.max(ry, 1e-5));
            shockB[i].value.set(HEAT_WARP.occlude ? Math.max(0.5, depth - q.s.radius) : -1e6, ks, width, 0);
          }
        }
        if (!ks) shockB[i].value.set(0, 0, 0, 0);
        else used++;
      }
      if (!used) return false;
      cam.value.set(camera.near, camera.far, (performance.now() / 1000) % 1000, 0);
      aspect.value = target.width / Math.max(1, target.height);
      if (blurRT.width !== target.width || blurRT.height !== target.height) blurRT.setSize(target.width, target.height);
      const autoClear = renderer.autoClear;
      try {
        renderer.setRenderTarget(blurRT);
        quad.render(renderer);
        renderer.autoClear = false;
        renderer.setRenderTarget(target);
        copyQuad.render(renderer);
      } finally {
        renderer.autoClear = autoClear;
        renderer.setRenderTarget(target);
      }
      return true;
    },
  };
}
