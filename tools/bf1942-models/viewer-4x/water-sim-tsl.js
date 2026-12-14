// Water that hulls push (WebGPU only; features/water-sim). A height field of
// `size` x `size` cells, `cell` metres each, that follows the camera, stepped
// on the GPU by a compute shader: a damped wave equation, so a hull pressed
// into it throws a bow wave, a trough along its sides and a V of waves astern
// that spread and fade, and a hull that stops leaves its rings running out.
// Each hull is an ellipse of its length and beam that pushes the surface down
// towards its draft (more the faster she goes) and raises a bank at the bow.
// The churn (how fast the surface moves, and the hull's sides and stern
// under way) lays foam, which stays on the water where it was laid and fades
// over `foamLife` seconds, so a boat draws a white trail as it goes.
//
// Texel: r height (m), g the height a step ago, b foam (0..1). Two textures,
// ping-ponged: each step reads one and writes the other. When the camera has
// moved whole cells the step reads its source that many cells over, so the
// water stays put in the world while the grid travels.
//
// water-look-tsl.js samples `texture` for the sea's height, slope and foam
// inside the grid (fading out at its edge). Nothing on the CPU knows these
// waves: they stay under half a metre, and swimmers ride the long waves only.
import * as THREE from './vendor/three.module.js';
import { GPU } from './gpu-renderer.js';

const PARAMS = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);

export const WATER_SIM = {
  on: GPU && PARAMS.get('watersim') !== '0' && typeof THREE.compute === 'function',
  /** Cells across the grid. */
  size: 512,
  /** Metres a cell. */
  cell: 0.5,
  /** Speed of the waves in the grid (m/s). A hull faster than this leaves a V
   *  whose arms open at asin(c / speed) each side: about 20 degrees at 10 m/s. */
  c: 3.4,
  /** Steps a second (the step is fixed, so the waves keep their speed at any frame rate). */
  rate: 60,
  /** Height kept each step (the rest is lost): rings die out over ~10 s. */
  damp: 0.9965,
  /** Seconds foam takes to fade to a third. */
  foamLife: 7,
  /** Hulls the step takes at once (the nearest first). */
  maxHulls: 16,
  /** Depth a hull presses the water down at a standstill and per m/s of speed, as a share of its beam. At rest a
   *  hull only stills the water inside it (a parked carrier sits in a trench otherwise, its box wider than its waterline). */
  draft: 0, draftPerSpeed: 0.016,
  /** Foam laid along the hull's waterline per m/s, and by fast-moving water. */
  hullFoam: 0.008,
  /** Foam laid a step by water rising or falling faster than `churnMin` metres a step (1.8 m/s). */
  churnFoam: 0.4, churnMin: 0.03,
};

/**
 * The simulation. `step(dt, camX, camZ, hulls)` once a frame before the sea is
 * drawn; `hulls` a list of `{ x, z, fx, fz, speed, length, beam }` (world metres, `fx, fz` the heading).
 * `textureNode` for the sea's material: the newest state; `origin` (vec2 uniform) the world x, z of texel (0, 0)'s corner.
 */
let active = null;
/** The page's simulation, once made (water-look-tsl.js reads it when it builds the sea). */
export const activeWaterSim = () => active;

export function createWaterSim(renderer) {
  const {
    Fn, float, int, ivec2, vec2, vec4, uniform, uniformArray, texture, textureLoad, textureStore, instanceIndex,
    Loop, clamp, mix, max, min, abs, smoothstep, select, If,
  } = THREE;
  const N = WATER_SIM.size, CELL = WATER_SIM.cell;
  const make = () => {
    const t = new THREE.StorageTexture(N, N);
    t.type = THREE.HalfFloatType;
    t.format = THREE.RGBAFormat;
    t.colorSpace = THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  };
  const tex = [make(), make()];

  const uShift = uniform(new THREE.Vector2());          // whole cells the grid moved this step (x, z)
  const uOrigin = uniform(new THREE.Vector2());         // world x, z of texel (0, 0)'s corner
  const uCount = uniform(0);
  // Read each step, so the settings can be changed live (`__waterSim().config`).
  const uHullFoam = uniform(0).onFrameUpdate(() => WATER_SIM.hullFoam * dt * 10);
  const uChurn = uniform(0).onFrameUpdate(() => WATER_SIM.churnFoam);
  const uChurnMin = uniform(0).onFrameUpdate(() => WATER_SIM.churnMin);
  const MAX = WATER_SIM.maxHulls;
  const hullA = Array.from({ length: MAX }, () => new THREE.Vector4());   // x, z, half length, half beam
  const hullB = Array.from({ length: MAX }, () => new THREE.Vector4());   // fx, fz, speed, draft
  const uHullA = uniformArray(hullA), uHullB = uniformArray(hullB);
  const dt = 1 / WATER_SIM.rate;
  const courant = (WATER_SIM.c * dt / CELL) ** 2;       // must stay under 0.5 for the step to hold
  const foamKeep = Math.exp(-dt * Math.log(3) / WATER_SIM.foamLife);

  const stepFrom = (src, dst) => Fn(() => {
    const i = int(instanceIndex);
    const x = i.remainder(N), y = i.div(N);
    const sx = x.add(int(uShift.x)), sy = y.add(int(uShift.y));
    // A cell the grid has just moved onto, or off its edge, reads flat water.
    const at = (dx, dy) => {
      const cx = sx.add(dx), cy = sy.add(dy);
      const inside = cx.greaterThanEqual(0).and(cx.lessThan(N)).and(cy.greaterThanEqual(0)).and(cy.lessThan(N));
      const v = textureLoad(src, ivec2(clamp(cx, 0, N - 1), clamp(cy, 0, N - 1)));
      return select(inside, v, vec4(0));
    };
    const c = at(0, 0).toVar();
    const lap = at(-1, 0).r.add(at(1, 0).r).add(at(0, -1).r).add(at(0, 1).r).sub(c.r.mul(4)).toVar();
    // The wave equation, damped, and stilled towards the grid's edge so nothing rings back off it.
    const edgeCells = min(min(x, y), min(int(N - 1).sub(x), int(N - 1).sub(y)));
    const edge = smoothstep(0, 24, float(edgeCells));
    const h = c.r.mul(2).sub(c.g).add(lap.mul(courant)).mul(WATER_SIM.damp).mul(mix(0.9, 1, edge)).toVar();
    const foam = c.b.mul(foamKeep).toVar();
    // The hulls.
    const wx = uOrigin.x.add(float(x).add(0.5).mul(CELL)), wz = uOrigin.y.add(float(y).add(0.5).mul(CELL));
    Loop(uCount, ({ i: k }) => {
      const a = uHullA.element(k), b = uHullB.element(k);
      const dx = wx.sub(a.x), dz = wz.sub(a.y);
      const along = dx.mul(b.x).add(dz.mul(b.y)).div(a.z);      // -1 stern .. 1 bow
      const across = dx.mul(b.y).sub(dz.mul(b.x)).div(a.w);     // -1 .. 1 beam to beam
      const r2 = along.mul(along).add(across.mul(across));
      const inside = float(1).sub(smoothstep(0.55, 1.0, r2)).toVar();
      // Pressed down to its draft, deepest amidships, and a bank of water piled ahead of the bow under way.
      const bow = smoothstep(0.35, 1.0, along).mul(float(1).sub(smoothstep(0.0, 1.0, abs(across)))).mul(b.z).mul(0.035);
      const target = b.w.negate().mul(float(1).sub(r2.mul(0.6))).add(bow);
      h.assign(mix(h, target, inside.mul(0.22)));
      // White water along the waterline and off the stern while she moves.
      const rim = smoothstep(0.75, 1.0, r2).mul(float(1).sub(smoothstep(1.0, 1.3, r2)));
      const aft = float(1).sub(smoothstep(-1.15, -0.75, along)).mul(smoothstep(-1.6, -1.0, along)).mul(float(1).sub(smoothstep(0.5, 1.1, abs(across))));
      foam.addAssign(rim.add(aft.mul(1.5)).mul(b.z).mul(uHullFoam));
    });
    // Churned water: the surface moving fast.
    // Only fast water: the hulls' own bow and stern waves, not the swell they leave.
    foam.addAssign(max(abs(h.sub(c.r)).sub(uChurnMin), 0).mul(uChurn));
    textureStore(dst, ivec2(x, y), vec4(h, c.r, clamp(foam, 0, 1), 1));
  })().compute(N * N, [64]);
  const steps = [stepFrom(tex[0], tex[1]), stepFrom(tex[1], tex[0])];
  let cur = 0;          // the texture holding the newest state
  let acc = 0;
  let originCell = null;  // texel (0, 0)'s cell in world cells (x, z)

  const textureNode = texture(tex[0]).onRenderUpdate(() => tex[cur]);
  /** The newest state at grid uv `uvNode` (0..1), a sample node of its own (a node's `.uv()` clone would drop the swap). */
  const sample = (uvNode, level = null) => {
    const n = texture(tex[0], uvNode).onRenderUpdate(() => tex[cur]);
    return level === null ? n : n.level(level);
  };

  function step(frameDt, camX, camZ, hulls) {
    if (!WATER_SIM.on) return;
    acc = Math.min(acc + frameDt, 3 * dt);
    if (acc < dt) return;
    // Hulls: the nearest `MAX`, inside the grid.
    const half = N * CELL / 2;
    const near = hulls
      .filter(h => Math.abs(h.x - camX) < half + h.length && Math.abs(h.z - camZ) < half + h.length)
      .sort((a, b) => Math.hypot(a.x - camX, a.z - camZ) - Math.hypot(b.x - camX, b.z - camZ))
      .slice(0, MAX);
    near.forEach((h, k) => {
      hullA[k].set(h.x, h.z, h.length / 2, h.beam / 2);
      hullB[k].set(h.fx, h.fz, h.speed, Math.min(1, h.beam * (WATER_SIM.draft + WATER_SIM.draftPerSpeed * Math.min(h.speed, 15))));
    });
    uCount.value = near.length;
    while (acc >= dt) {
      acc -= dt;
      const cx = Math.floor(camX / CELL) - N / 2, cz = Math.floor(camZ / CELL) - N / 2;
      // A jump past the grid (deploy, teleport, spectating): every cell reads off the old grid, so the sea starts flat.
      if (!originCell || Math.abs(cx - originCell[0]) >= N || Math.abs(cz - originCell[1]) >= N) uShift.value.set(N, N);
      else uShift.value.set(cx - originCell[0], cz - originCell[1]);
      originCell = [cx, cz];
      uOrigin.value.set(cx * CELL, cz * CELL);
      renderer.compute(steps[cur]);
      cur ^= 1;
    }
  }

  return active = {
    step,
    textureNode,
    sample,
    /** Metres a cell. */
    cell: CELL,
    origin: uOrigin,
    /** World metres across the grid. */
    span: N * CELL,
    stats: () => ({ hulls: uCount.value, origin: uOrigin.value.toArray(), courant }),
    dispose() { for (const t of tex) t.dispose(); for (const s of steps) s.dispose?.(); },
  };
}
