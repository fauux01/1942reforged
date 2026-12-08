// Local mod: how the head moves (features/modern-movement).
//
// Added to the upper body's own camera shake for the frame (hand-fire.js
// `stepViewShake`), so it is on the drawn view only and a round still leaves
// along the true aim (CS-11). `?bob=0` takes the walking bob away.
//
//   - Footsteps: one full sway to a stride (two steps), the head dipping on
//     each step, faster and much bigger at a sprint. Almost nothing down the
//     sights, a little crouched, next to nothing crawling.
//   - A blast close by: a hard jolt that dies away, by how close it was (the
//     same amount that deafens him, map.html `deafenNear`).

const AXES = ['pitch', 'yaw', 'roll', 'x', 'y', 'z'];

export const VIEW_MOTION = {
  bob: typeof location === 'undefined' || new URLSearchParams(location.search).get('bob') !== '0',
  /** m/s of the full sprint figure; steps a second at rest and per m/s. */
  sprintSpeed: 7, steps: 1.4, stepsPerSpeed: 0.25,
  /** Below this he is standing still (m/s). */
  still: 0.3,
  /** At a walk / added at a full sprint: dip (m), sway (m), roll, pitch (deg). */
  dip: [0.012, 0.055], sway: [0.008, 0.03], roll: [0.15, 0.65], pitch: [0.05, 0.25],
  /** How fast the bob comes and goes (per s). */
  ease: 9,
  /** By stance, and left of it down the sights or a scope. */
  stance: { stand: 1, crouch: 0.7, prone: 0.25 }, aimed: 0.15,
  /** A blast at full strength. Degrees and metres; time constant (s). */
  blast: { pitch: 2.2, yaw: 1.5, roll: 2.8, x: 0.05, y: 0.08, z: 0.05, fall: 0.42 },
  /** Through a scope the same jolt is many times bigger on the screen. */
  blastScoped: 0.4,
  /** Local mod (OPTIONS > ACCESSIBILITY > Camera shake): the jolt's share. */
  blastShare: 1,
};
/** `?bob=0` on the address: no walking bob whatever the setting says. */
export const BOB_ALLOWED = VIEW_MOTION.bob;

function createViewMotion() {
  let phase = 0, amount = 0, blast = 0, clock = 0;
  const state = { amount: 0, blast: 0, speed: 0, last: {} };

  return {
    /** A blast or a big gun close by, `size` 0..1. */
    blast(size) {
      if (size > blast) blast = Math.min(1, size);
    },
    /** This frame's move on `shake`, a `CameraShake` output. */
    step(hw, soldier, dt) {
      const out = hw.viewShake;
      if (!out || !(dt > 0)) return;
      const V = VIEW_MOTION;
      clock += dt;
      // Footsteps.
      const speed = soldier?.grounded ? (soldier.speed ?? 0) : 0;
      const want = V.bob && speed > V.still ? 1 : 0;
      amount += (want - amount) * Math.min(1, dt * V.ease);
      if (amount > 0.001) {
        phase += dt * (V.steps + speed * V.stepsPerSpeed) * Math.PI;
        const s = Math.min(1, speed / V.sprintSpeed);
        const zoom = hw.zoomed ? 1 : (hw.adsShare ?? 0);
        const size = amount * (V.stance[soldier?.stance] ?? 1) * (1 + (V.aimed - 1) * zoom);
        const at = ([a, b]) => (a + b * s) * size;
        out.y -= at(V.dip) * (1 - Math.cos(2 * phase)) / 2;
        out.x += at(V.sway) * Math.sin(phase);
        out.roll += at(V.roll) * Math.sin(phase);
        out.pitch += at(V.pitch) * Math.cos(2 * phase);
      }
      // The jolt: three unrelated sines to each axis's share, so it is rough.
      if (blast > 0.002) {
        const B = V.blast;
        const k = blast * (hw.zoomed ? V.blastScoped : 1) * V.blastShare;
        const n = (f, g) => Math.sin(clock * f) * 0.6 + Math.sin(clock * g + 1.7) * 0.4;
        out.pitch += B.pitch * k * n(47, 31);
        out.yaw += B.yaw * k * n(53, 29);
        out.roll += B.roll * k * n(41, 37);
        out.x += B.x * k * n(59, 23);
        out.y += B.y * k * n(43, 67);
        out.z += B.z * k * n(37, 71);
        blast *= Math.exp(-dt / B.fall);
      } else blast = 0;
      state.amount = amount; state.blast = blast; state.speed = speed;
      for (const a of AXES) state.last[a] = out[a];
    },
    get state() { return { ...state, last: { ...state.last } }; },
  };
}

/** One head per page. */
export const viewMotion = createViewMotion();
