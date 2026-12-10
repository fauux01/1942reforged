// The first-person muzzle flash's numbers (features/muzzle-fx): what a gun
// kind's flash, smoke, sparks, light and kick look like, and the dice a shot
// rolls on them. No DOM, no three: `tests/muzzle_fx_harness.mjs` drives it.
//
// A range is [lo, hi]; a shot draws uniformly inside it. Everything a preset
// says is a knob: the page's tuner or a `PRESETS` edit moves it, nothing else
// is hard-coded in muzzle-fx.js.

/** `?muzzlefx=0` keeps the retail flash; anything else is the procedural one. */
export const MUZZLE_FX = {
  // shortcut: the quads crash the WebGPU node builder, so WebGPU keeps the retail flash until that is fixed.
  on: typeof location === 'undefined' || (() => {
    const q = new URLSearchParams(location.search);
    return q.get('muzzlefx') !== '0' && q.get('renderer') !== 'webgpu';
  })(),
};

/** Every flash size below times this: one knob for the whole system. */
export const FLASH_SCALE = 0.75;

/** Fractal cloud textures the view bakes; a puff or a fireball picks one. */
export const CLOUD_VARIANTS = 6;

/** Fireball blobs a flash is made of, at most. */
export const BLOB_MAX = 5;

const BASE = {
  // The flash: a small orange fireball, a frame or two. Metres at the muzzle.
  life: [0.03, 0.055],
  fire: [0.13, 0.24],     // one blob's size
  blobs: [1, 1],
  core: [0.05, 0.1],      // the white-hot heart, additive
  flameChance: 0.8,       // a real flame tongue (a camera misses it some frames)
  flameLen: [0.16, 0.32], // its length along the barrel, metres
  reach: [0.05, 0.22],    // how far the blobs lie ahead of the muzzle
  bright: [0.8, 1.25],
  hot: [1.0, 0.9, 0.62],
  cool: [1.0, 0.5, 0.16],
  // Smoke: the daytime picture, grey puffs that leave the muzzle, thin out and
  // linger, lit orange by the next flash. Sizes are the final width in metres.
  smokeN: [1, 2],
  smokeSize: [0.3, 0.6],
  smokeSpeed: [4, 9],     // m/s forward at birth, gone within a few tenths of a second
  smokeAlpha: [0.15, 0.27],
  smokeLife: [1, 2],
  // Ground dust: a muzzle low over the ground (kneeling, prone) blasts it up.
  dustReach: 1.1,         // metres of muzzle height over which the blast lifts dust
  dustN: [2, 6],
  sparkChance: 0.15,
  // The page's point light (the arms' own flash): power times a draw.
  light: [0.7, 1.3],
  // Visual kick of the viewmodel: a damped spring per shot (metres, radians).
  kick: {
    back: [0.012, 0.02], up: [0.002, 0.007], x: 0.004,
    pitch: [0.012, 0.03], yaw: 0.012, roll: 0.02,
    stiffness: 170, damping: 15,
    ads: 0.35,            // the share left when aiming down the sights
  },
  heat: 1,                // barrel heat a shot adds (0..1 maxes the wisp)
};

const merge = (a, b) => {
  const out = { ...a };
  for (const k of Object.keys(b ?? {})) {
    out[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? merge(a[k] ?? {}, b[k]) : b[k];
  }
  return out;
};

/** A gun kind's preset (`tracers.js` `weaponKind`). */
export const PRESETS = {
  pistol: merge(BASE, {
    life: [0.025, 0.04], fire: [0.09, 0.16], core: [0.04, 0.07], blobs: [1, 1], smokeN: [1, 1], smokeSize: [0.2, 0.4],
    smokeSpeed: [1.5, 4], sparkChance: 0.05, light: [0.5, 0.9], dustN: [1, 3], dustReach: 1.1,
    kick: { back: [0.02, 0.032], up: [0.004, 0.01], pitch: [0.03, 0.055], roll: 0.03, stiffness: 150, damping: 13 },
    heat: 0.4,
  }),
  rifle: merge(BASE, {
    fire: [0.17, 0.3], smokeN: [1, 3], smokeSize: [0.35, 0.7], sparkChance: 0.12, light: [0.9, 1.4], dustN: [3, 7],
    kick: { back: [0.022, 0.034], up: [0.004, 0.01], pitch: [0.03, 0.05], yaw: 0.015, stiffness: 140, damping: 13 },
    heat: 0.6,
  }),
  smg: merge(BASE, {
    life: [0.025, 0.04], fire: [0.11, 0.2], smokeN: [1, 1], smokeSize: [0.25, 0.5], sparkChance: 0.15, light: [0.6, 1.1],
    dustN: [1, 4],
    kick: { back: [0.008, 0.015], up: [0.002, 0.005], pitch: [0.01, 0.022], yaw: 0.014, roll: 0.025, stiffness: 210, damping: 16 },
    heat: 0.35,
  }),
  mg: merge(BASE, {
    fire: [0.18, 0.32], core: [0.07, 0.12], smokeN: [1, 3], smokeSize: [0.35, 0.7], sparkChance: 0.3, light: [0.9, 1.5],
    dustN: [3, 8],
    kick: { back: [0.014, 0.024], up: [0.003, 0.008], pitch: [0.016, 0.034], yaw: 0.02, roll: 0.025, stiffness: 190, damping: 15 },
    heat: 0.3,
  }),
};

/** Per weapon name: what a kind's preset gets changed to. First match wins. */
export const OVERRIDES = [
  // A bolt-action's flash is one big bark; a sniper's a bigger one.
  [/k98|no4|enfield|mosin|springfield|arisaka|type ?38|sniper/i, { fire: [0.24, 0.38], smokeSize: [0.45, 0.8], heat: 0.8 }],
  // The Thompson and the grease gun: a small, ragged flash.
  [/thompson|m3|grease|sten|ppsh|mp ?40|mp ?18/i, { fire: [0.1, 0.19], smokeSize: [0.2, 0.4] }],
];

/** The preset for the weapon `name` of `kind` (null kind: no flash). */
export function presetFor(kind, name = '') {
  const base = PRESETS[kind];
  if (!base) return null;
  for (const [re, over] of OVERRIDES) if (re.test(name)) return merge(base, over);
  return base;
}

const draw = (r, rand) => r[0] + (r[1] - r[0]) * rand();
const sym = (m, rand) => (rand() * 2 - 1) * m;

/**
 * One shot's roll. `rand` is () => [0, 1). Fresh numbers every call, so no
 * two shots are the same picture: how many fireball blobs, which clouds, how
 * they sit and turn, how big the smoke and how fast it leaves, the light, the
 * kick. `out` is reused (no allocation per round).
 */
export function rollShot(p, rand, out = {}) {
  out.blobCloud ??= new Uint8Array(BLOB_MAX);
  out.blobRot ??= new Float32Array(BLOB_MAX);
  out.blobSize ??= new Float32Array(BLOB_MAX);
  out.blobReach ??= new Float32Array(BLOB_MAX);
  out.blobSide ??= new Float32Array(BLOB_MAX);
  out.blobAspect ??= new Float32Array(BLOB_MAX);
  out.life = draw(p.life, rand);
  out.bright = draw(p.bright, rand);
  out.blobs = Math.min(BLOB_MAX, Math.round(draw(p.blobs, rand)));
  for (let i = 0; i < BLOB_MAX; i++) {
    out.blobCloud[i] = Math.floor(rand() * CLOUD_VARIANTS) % CLOUD_VARIANTS;
    out.blobRot[i] = rand() * Math.PI * 2;
    out.blobSize[i] = draw(p.fire, rand) * FLASH_SCALE * (i === 0 ? 1 : 0.45 + rand() * 0.6);
    out.blobReach[i] = i === 0 ? 0 : draw(p.reach, rand) * FLASH_SCALE * (0.4 + rand() * 1.4);
    out.blobSide[i] = sym(i === 0 ? 0.03 : 0.16, rand) * FLASH_SCALE;
    out.blobAspect[i] = 0.55 + rand() * 1.1;   // stretched this way or that: no round puffball
  }
  out.core = draw(p.core, rand) * FLASH_SCALE;
  out.flame = rand() < p.flameChance;
  out.flameLen = draw(p.flameLen, rand) * (0.75 + 0.25 * FLASH_SCALE);
  out.flameAngle = sym(0.25, rand);
  out.flameMix = rand();
  out.mix = rand();                 // 0 hot .. 1 cool: the fireball's tint
  out.light = draw(p.light, rand);
  out.smokeN = Math.round(draw(p.smokeN, rand));
  out.smokeSize = draw(p.smokeSize, rand);
  out.smokeSpeed = draw(p.smokeSpeed, rand);
  out.smokeAlpha = draw(p.smokeAlpha, rand);
  out.smokeLife = draw(p.smokeLife, rand);
  out.dustN = Math.round(draw(p.dustN, rand));
  out.sparks = rand() < p.sparkChance;
  const k = p.kick;
  out.kickBack = draw(k.back, rand);
  out.kickUp = draw(k.up, rand);
  out.kickX = sym(k.x, rand);
  out.kickPitch = draw(k.pitch, rand);
  out.kickYaw = sym(k.yaw, rand);
  out.kickRoll = sym(k.roll, rand);
  return out;
}

/** The kick channels, in order: x, y, z (m) then pitch, yaw, roll (rad). */
export const KICK_CHANNELS = 6;

/** Most a channel strays: metres, then radians (pitch about a degree). */
const KICK_LIMIT = [0.02, 0.02, 0.035, 0.02, 0.025, 0.035];

/** A fresh kick state: position and velocity per channel. */
export function kickState() {
  return { x: new Float32Array(KICK_CHANNELS), v: new Float32Array(KICK_CHANNELS) };
}

/** A shot's impulse into `s`, scaled by `share` (the ADS share). The velocity
 *  that carries a spring to `amount` is about `amount * sqrt(stiffness)`. */
export function kickImpulse(s, shot, k, share = 1) {
  const w = Math.sqrt(k.stiffness) * 1.1 * share;
  s.v[0] += shot.kickX * w;
  s.v[1] += shot.kickUp * w;
  s.v[2] += shot.kickBack * w;
  s.v[3] += shot.kickPitch * w * 0.45;
  s.v[4] += shot.kickYaw * w;
  s.v[5] += shot.kickRoll * w;
}

/** One frame of the damped spring (semi-implicit, sub-stepped for stability). */
export function kickStep(s, dt, k) {
  const steps = Math.max(1, Math.ceil(dt / 0.004));
  const h = Math.min(dt, 0.1) / steps;
  for (let n = 0; n < steps; n++) {
    for (let i = 0; i < KICK_CHANNELS; i++) {
      s.v[i] += (-k.stiffness * s.x[i] - k.damping * s.v[i]) * h;
      s.x[i] += s.v[i] * h;
      // The gun never strays far from the aim the engine's own recoil keeps.
      if (s.x[i] > KICK_LIMIT[i]) { s.x[i] = KICK_LIMIT[i]; if (s.v[i] > 0) s.v[i] = 0; }
      else if (s.x[i] < -KICK_LIMIT[i]) { s.x[i] = -KICK_LIMIT[i]; if (s.v[i] < 0) s.v[i] = 0; }
    }
  }
}
