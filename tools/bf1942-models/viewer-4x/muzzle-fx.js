// The first-person muzzle flash, its smoke and the ground dust it lifts, and the
// viewmodel's kick (features/muzzle-fx).
//
// Retail plays one baked flash mesh and a glow sprite per round, the same
// picture for 0.07 s; the owner found it dull. By day a real muzzle is a small
// orange fireball inside a cloud of grey smoke, and the smoke is what the eye
// keeps: so each shot here throws a few fractal-noise smoke puffs (grey, normal
// blended, world-anchored in the main scene) that thin out and linger, lit
// orange by the next flash, plus a short fireball of one to three noisy blobs
// in the near pass at the barrel tip. A muzzle low over the ground (kneeling,
// prone) also blasts a spray of dust up off it.
//
// Plain textured quads, no shader of their own. The kick is a damped spring on
// the whole viewmodel (`kick`, read by arms-rig.js), on top of the fire clip.
// The aim recoil (recoil.js) is the engine's and untouched.
import * as THREE from './vendor/three.module.js';
import {
  MUZZLE_FX, CLOUD_VARIANTS, BLOB_MAX, presetFor, rollShot, kickState, kickImpulse, kickStep,
} from './muzzle-roll.js';
import { muzzleEmitterOf, muzzlePointOf } from './viewmodel-muzzle.js';

/** The viewmodel's kick: arms-rig.js multiplies this into the rig's matrix. */
export const kick = { on: false, matrix: new THREE.Matrix4() };

let textures = null;
function seeded(seed) {
  let s = seed * 2654435761 >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** A fractal cloud: five octaves of smooth value noise under a round falloff,
 *  white with the shape in alpha (the material's colour tints it). */
function cloudTexture(seed) {
  const n = 96, rand = seeded(seed + 7);
  const lat = Array.from({ length: 5 }, (_, o) => {
    const m = 4 << o, g = new Float32Array((m + 1) * (m + 1));
    for (let i = 0; i < g.length; i++) g[i] = rand();
    return { m, g };
  });
  const at = ({ m, g }, u, v) => {
    const x = u * m, y = v * m, xi = Math.min(m - 1, x | 0), yi = Math.min(m - 1, y | 0);
    const fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), w = m + 1;
    const a = g[yi * w + xi], b = g[yi * w + xi + 1], c = g[(yi + 1) * w + xi], d = g[(yi + 1) * w + xi + 1];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), img = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / (n - 1), v = y / (n - 1);
    let f = 0, amp = 0.5, tot = 0;
    for (let o = 0; o < 5; o++) { f += at(lat[o], u, v) * amp; tot += amp; amp *= 0.55; }
    f /= tot;
    const r = Math.hypot(u - 0.5, v - 0.5) * 2, fall = Math.max(0, 1 - r * r);
    let a = fall * (0.25 + 1.1 * f);
    a = Math.min(1, Math.max(0, (a - 0.18) * 1.7)) * Math.min(1, fall * 3);
    const i = (y * n + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
    img.data[i + 3] = a * 255 | 0;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The lit-gas burst, baked like an After Effects comp: a round gradient, turbulent
 *  displace, a levels crunch, then a radial zoom blur for the streaks. One seed, one
 *  unique shape. White with the shape in alpha. */
function burstTexture(seed) {
  const n = 192, rand = seeded(seed + 31);
  const lat = Array.from({ length: 6 }, (_, o) => {
    const m = 3 << o, g = new Float32Array((m + 1) * (m + 1));
    for (let i = 0; i < g.length; i++) g[i] = rand();
    return { m, g };
  });
  const noise = (u, v) => {
    let f = 0, amp = 0.5, tot = 0;
    for (const { m, g } of lat) {
      const x = Math.min(0.999, Math.max(0, u)) * m, y = Math.min(0.999, Math.max(0, v)) * m;
      const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), w = m + 1;
      const a = g[yi * w + xi], b = g[yi * w + xi + 1], c = g[(yi + 1) * w + xi], d = g[(yi + 1) * w + xi + 1];
      f += (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy) * amp; tot += amp; amp *= 0.55;
    }
    return f / tot;
  };
  const field = new Float32Array(n * n), warp = 0.45;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / (n - 1), v = y / (n - 1);
    const du = (noise(u, v) - 0.5) * warp * 2, dv = (noise(v + 0.37, u + 0.11) - 0.5) * warp * 2;
    const r = Math.hypot(u + du - 0.5, v + dv - 0.5) * 2;
    const g = Math.max(0, 1 - r) ** 1.7;
    const det = noise(u * 2.3 + 0.5, v * 2.3 + 0.2);
    field[y * n + x] = Math.min(1, Math.max(0, (g * (0.55 + 0.9 * det) - 0.04) * 2.0));
  }
  const out = new Uint8ClampedArray(n * n * 4), taps = 24, zoom = 0.32 + rand() * 0.12;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let sum = 0;
    for (let k = 0; k < taps; k++) {
      const sc = 1 - zoom * (k / (taps - 1));
      const sx = Math.round((x - n / 2) * sc + n / 2), sy = Math.round((y - n / 2) * sc + n / 2);
      sum += field[Math.min(n - 1, Math.max(0, sy)) * n + Math.min(n - 1, Math.max(0, sx))];
    }
    const r = Math.hypot(x / (n - 1) - 0.5, y / (n - 1) - 0.5) * 2;
    const a = Math.min(1, (sum / taps) * 0.8 + field[y * n + x] * 0.45) * Math.min(1, Math.max(0, (1 - r) * 5));
    const i = (y * n + x) * 4;
    out[i] = out[i + 1] = out[i + 2] = 255; out[i + 3] = a * 255;
  }
  const c = document.createElement('canvas'); c.width = c.height = n;
  c.getContext('2d').putImageData(new ImageData(out, n, n), 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The white-hot heart: a soft round glow. */
function coreTexture() {
  const n = 64, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,240,200,0.7)');
  gr.addColorStop(1, 'rgba(255,170,70,0)');
  g.fillStyle = gr; g.fillRect(0, 0, n, n);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function bake() {
  textures ??= {
    clouds: Array.from({ length: CLOUD_VARIANTS }, (_, i) => cloudTexture(i)),
    bursts: Array.from({ length: CLOUD_VARIANTS }, (_, i) => burstTexture(i)),
    core: coreTexture(),
  };
  return textures;
}

const QUAD = new THREE.PlaneGeometry(1, 1);
/** A camera-facing quad. Meshes, not Sprites: WebGPU's sprite node material
 *  failed to build here. */
const quad = (map, additive, fog) => {
  const m = new THREE.MeshBasicMaterial({
    map, transparent: true, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: false, depthTest: true, fog, toneMapped: false, side: THREE.DoubleSide,
  });
  const s = new THREE.Mesh(QUAD, m);
  s.renderOrder = additive ? 31 : 30;
  s.visible = false;
  s.frustumCulled = false;
  return s;
};

const _bd = new THREE.Vector3();
const _bq = new THREE.Quaternion(), _bp = new THREE.Vector3(), _bo = new THREE.Vector3(), _bs = new THREE.Vector3();
/** A quad that faces whichever camera draws it, placed at its parent's world
 *  position plus `u.dx, u.dy` in the screen plane: done at draw time, so the
 *  near pass's own camera and the rig's final pose decide, not last frame's. */
const flashQuad = (map, additive) => {
  const s = quad(map, additive, false);
  s.matrixAutoUpdate = false;
  s.userData.u = { dx: 0, dy: 0, w: 0, h: 0, rot: 0, along: 0, perp: 0, aligned: false, tongue: false, emitter: null };
  s.onBeforeRender = (r, sc, cam) => {
    const u = s.userData.u;
    let dx = u.dx, dy = u.dy, rot = u.rot, w = u.w, h = u.h || u.w;
    if (u.aligned && u.emitter) {
      // The barrel's direction on this camera's screen, from the emitter's pose
      // at draw time (not last frame's): the flame lies along it.
      _bd.set(0, 0, -1).transformDirection(u.emitter.matrixWorld).transformDirection(cam.matrixWorldInverse);
      const ang = Math.atan2(_bd.y, _bd.x), fore = Math.max(0.3, Math.hypot(_bd.x, _bd.y));
      const al = u.along * fore, c = Math.cos(ang), sn = Math.sin(ang);
      dx = c * al - sn * u.perp; dy = sn * al + c * u.perp;
      rot += ang; if (u.tongue) w *= fore;
    }
    _bq.setFromRotationMatrix(cam.matrixWorld);
    _bo.set(dx, dy, 0).applyQuaternion(_bq);
    _bp.setFromMatrixPosition(s.parent.matrixWorld).add(_bo);
    _bq.multiply(_qz.setFromAxisAngle(_zAxis, rot));
    s.matrixWorld.compose(_bp, _bq, _bs.set(w, h, 1));
  };
  return s;
};

const _p = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const _wq = new THREE.Quaternion(), _cq = new THREE.Quaternion(), _base = new THREE.Quaternion(), _qz = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _flame = new THREE.Color(), _flameHot = new THREE.Color();
const _hot = new THREE.Color(), _cool = new THREE.Color(), _tint = new THREE.Color();

const _m = new THREE.Matrix4(), _s = new THREE.Matrix4();
/** The flash's frame: the bundle's own (tuned) frame, at the muzzle's origin. */
function placeFlash(rig, hw) {
  rig.holder.updateMatrix();
  _m.copy(rig.holder.matrix).multiply(_s.makeTranslation(hw.muzzle1pOrigin.x, hw.muzzle1pOrigin.y, hw.muzzle1pOrigin.z));
  if (rig.comp !== 1) _m.multiply(_s.makeScale(rig.comp, rig.comp, rig.comp));
  rig.root.matrix.copy(_m);
  rig.root.matrixWorldNeedsUpdate = true;
}

/** The rig of fireball quads for `hw`, built on its first shot; null with no 1P muzzle. */
function rigFor(hw) {
  if (hw.muzzleFx !== undefined) return hw.muzzleFx;
  hw.muzzleFx = null;
  const emitter = muzzleEmitterOf(hw);
  if (!emitter?.parent || !muzzlePointOf(hw, _p)) return null;
  const t = bake();
  const root = new THREE.Group();
  root.name = 'muzzle_fx';
  const blobs = Array.from({ length: BLOB_MAX }, () => flashQuad(t.bursts[0], false));
  const core = flashQuad(t.core, true);
  const flames = [flashQuad(t.clouds[1], false), flashQuad(t.clouds[2], true)];
  root.add(...blobs, core, ...flames);
  for (const q of [...blobs, core, ...flames]) q.userData.u.emitter = emitter;
  root.traverse(o => { o.layers.mask = emitter.layers.mask; });
  // Under the weapon node, not the muzzle bundle: the bundle is hidden between
  // shots (round-launch.js) and would hide this with it. `place` follows it.
  const holder = emitter.parent;
  holder.parent.add(root);
  root.matrixAutoUpdate = false;
  const rig = { root, holder, emitter, blobs, core, flames, age: 1, shot: {}, preset: null, comp: 1 };
  hw.muzzleFx = rig;
  placeFlash(rig, hw);
  // A quad's size is in world units: undo whatever scale the rig carries.
  root.updateWorldMatrix(true, false);
  rig.comp = 1 / Math.max(1e-6, root.matrixWorld.getMaxScaleOnAxis());
  // Spectator rigs have no local firing group.
  if (hw.group) hw.group.procMuzzle = true;
  return rig;
}

// ---- smoke and dust: a pool of world-anchored puffs in the main scene ----
const PUFFS = 40;
const SMOKE = new THREE.Color(0.66, 0.66, 0.68), DUST = new THREE.Color(0.86, 0.75, 0.57), GLOW = new THREE.Color(1, 0.62, 0.26);
let puffRoot = null, puffs = null, mainCamera = null, groundAt = null;
let dustCooldown = 0;
let flashGlow = 0;      // 0..1: how bright the flash is this frame

function makePuffs() {
  const t = bake();
  puffRoot = new THREE.Group(); puffRoot.name = 'muzzle_puffs';
  // Drawn after the occlusion pass (map.html drawLateFx), like the battle smoke: in the
  // main pass the AO darkened the corners behind the smoke straight through it.
  puffRoot.userData.lateFx = true;
  puffs = Array.from({ length: PUFFS }, (_, i) => {
    const mesh = quad(t.clouds[i % CLOUD_VARIANTS], false, true);
    puffRoot.add(mesh);
    return { mesh, v: new THREE.Vector3(), age: 9, life: 1, s0: 0.1, s1: 1, a0: 0.3, rot: 0, spin: 0, dust: false, up: 0 };
  });
  return puffRoot;
}

function spawn(pos, vel, o) {
  // Lifetimes differ. Reuse dead slots before replacing live puffs. At
  // capacity keep the dust plume and recycle the smoke nearest its end.
  let p = null;
  for (const slot of puffs) {
    if (slot.age >= slot.life) { p = slot; break; }
    if (!slot.dust && (!p || slot.life - slot.age < p.life - p.age)) p = slot;
  }
  if (!p) return;
  p.mesh.position.copy(pos); p.v.copy(vel);
  p.age = 0; p.life = o.life; p.s0 = o.s0; p.s1 = o.s1; p.a0 = o.alpha; p.dust = o.dust;
  p.rot = Math.random() * 6.28; p.spin = (Math.random() - 0.5) * 1.2; p.up = o.up;
  p.mesh.material.map = textures.clouds[(Math.random() * CLOUD_VARIANTS) | 0];
}

const _pos = new THREE.Vector3(), _vel = new THREE.Vector3(), _side = new THREE.Vector3(), _fwd = new THREE.Vector3();
const _opt = { life: 1, s0: 0.1, s1: 1, alpha: 0.3, dust: false, up: 0 };

function stepPuffs(dt) {
  if (!puffs) return;
  mainCamera.getWorldQuaternion(_cq);
  const drag = Math.exp(-2.6 * dt);
  for (const p of puffs) {
    const m = p.mesh;
    if (p.age >= p.life) { if (m.visible) m.visible = false; continue; }
    p.age += dt;
    const k = p.age / p.life;
    if (k >= 1) { m.visible = false; continue; }
    p.v.multiplyScalar(drag);
    p.v.y += (p.dust ? -0.6 : p.up) * dt;
    m.position.addScaledVector(p.v, dt);
    p.rot += p.spin * dt;
    const s = p.s0 + (p.s1 - p.s0) * (1 - Math.exp(-p.age * (p.dust ? 3 : 2.2)));
    m.scale.set(s, s, 1);
    m.quaternion.copy(_cq).multiply(_qz.setFromAxisAngle(_zAxis, p.rot));
    const fade = Math.min(1, p.age / 0.08) * (1 - k) * (1 - k * 0.3);
    // Never a wall in front of the eye: thin out inside 2.5 m of the camera.
    const near = Math.min(1, Math.max(0, (m.position.distanceTo(mainCamera.position) - 0.9) / 1.6));
    m.material.opacity = p.a0 * fade * near;
    // The flash lights the cloud it is in: grey goes orange while it burns, most
    // for the young puffs near the muzzle, so a built-up cloud glows brighter.
    const glow = flashGlow * Math.max(0, 1 - p.age / 0.6) * (p.dust ? 0.25 : 0.5);
    m.material.color.copy(p.dust ? DUST : SMOKE).lerp(GLOW, glow);
    m.visible = true;
  }
}

const state = kickState();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _qk = new THREE.Quaternion(), _pv = new THREE.Vector3(0, -0.22, -0.45);
const _mk = new THREE.Matrix4(), _mp = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1);
const shot = {};
let lightScale = 1;
let heat = 0;

export const muzzleFx = {
  get textures() { return textures; },
  /** The arms' own flash light's multiplier this shot (hand-weapon.js). */
  get light() { return lightScale; },
  /** Barrel heat 0..1: sustained fire raises it, rest cools it. */
  get heat() { return heat; },
  /** Time scale of the flash, smoke and kick (1; a test hook slows it to photograph them). */
  slow: 1,

  /** Hang the smoke pool in the world `scene`; `camera` billboards it, `ground(x, z, y)` finds the surface below the effect. */
  attach(scene, camera, ground) {
    if (!MUZZLE_FX.on || puffRoot) return;
    mainCamera = camera; groundAt = ground;
    scene.add(makePuffs());
  },

  /**
   * A round left `hw` (hand-fire.js `onShot`, first person): roll this shot,
   * light the flash, kick the view. Returns the shot's roll (for the page's
   * smoke and sparks), or null when the effect is off or the gun has none.
   */
  shot(hw, kind, name, ads = false) {
    if (!MUZZLE_FX.on) return null;
    const preset = presetFor(kind, name);
    const rig = preset && hw?.rig ? rigFor(hw) : null;
    if (!rig) return null;
    rollShot(preset, Math.random, shot);
    rig.preset = preset;
    rig.shot = { ...shot, blobCloud: shot.blobCloud.slice(), blobRot: shot.blobRot.slice(), blobSize: shot.blobSize.slice(), blobReach: shot.blobReach.slice(), blobSide: shot.blobSide.slice(), blobAspect: shot.blobAspect.slice() };
    rig.age = 0;
    for (let i = 0; i < BLOB_MAX; i++) rig.blobs[i].material.map = textures.bursts[shot.blobCloud[i]];
    lightScale = shot.light;
    heat = Math.min(1, heat + preset.heat * 0.2);
    kickImpulse(state, shot, preset.kick, ads ? preset.kick.ads : 1);
    rig.kickParams = preset.kick;
    return rig.shot;
  },

  /**
   * The smoke this round leaves, and the dust its blast lifts off the ground
   * when the muzzle is low. `at`, `dir`: the muzzle in the world, [x, y, z] each.
   */
  puffs(at, dir, roll, preset) {
    if (!puffs || !roll?.life) return;
    _fwd.set(dir[0], dir[1], dir[2]).normalize();
    for (let i = 0; i < roll.smokeN; i++) {
      _pos.set(at[0], at[1], at[2]).addScaledVector(_fwd, Math.random() * 0.2);
      _vel.copy(_fwd).multiplyScalar(roll.smokeSpeed * (0.4 + Math.random() * 0.9));
      _vel.x += (Math.random() - 0.5) * 0.9; _vel.y += (Math.random() - 0.3) * 0.7; _vel.z += (Math.random() - 0.5) * 0.9;
      _opt.life = roll.smokeLife * (0.7 + Math.random() * 0.6);
      _opt.s0 = 0.1 + Math.random() * 0.06; _opt.s1 = roll.smokeSize * (0.7 + Math.random() * 0.6);
      _opt.alpha = roll.smokeAlpha; _opt.dust = false; _opt.up = 0.25 + Math.random() * 0.3;
      spawn(_pos, _vel, _opt);
    }
    // Use the eye as the minimum floor probe height. While prone the
    // projected muzzle can dip through a raised street or building floor.
    if (dustCooldown > 0) return;
    const fromY = Math.max(at[1], mainCamera.position.y);
    const g = groundAt?.(at[0], at[2], fromY);
    if (g == null || !Number.isFinite(g)) return;
    const near = Math.min(1, Math.max(0, 1 - (at[1] - g) / preset.dustReach));
    if (near <= 0) return;
    // Forward along the ground, not along the barrel: the blast hits it ahead.
    _d.set(dir[0], 0, dir[2]);
    if (_d.lengthSq() < 0.04) _d.set(0, 0, -1).applyQuaternion(_cq.identity());
    _d.normalize(); _side.set(-_d.z, 0, _d.x);
    // Fill rate: prone with an MG the puffs sit beside the lens and cover the frame, so
    // dust comes at most every 0.18 s, two puffs a time, and smaller.
    dustCooldown = 0.18;
    const n = Math.min(2, Math.round(roll.dustN * near) + (near > 0.15 ? 1 : 0));
    for (let i = 0; i < n; i++) {
      // Keep one puff ahead of the near fade and low in the view, with
      // the other free to scatter. Stagger their fade across bursts.
      const fwd = i ? 0.1 + Math.random() * 0.9 : 0.65 + Math.random() * 0.4;
      const side = (Math.random() - 0.5) * (i ? 1.1 : 0.6);
      _pos.set(at[0], 0, at[2]).addScaledVector(_d, fwd).addScaledVector(_side, side);
      const gy = groundAt(_pos.x, _pos.z, fromY);
      _pos.y = (Number.isFinite(gy) ? gy : g) + 0.3;
      _vel.copy(_d).multiplyScalar(1 + Math.random() * 3).addScaledVector(_side, side * 1.2);
      _vel.y = 0.5 + Math.random() * (i ? 1.1 : 0.5);
      _opt.life = (i ? 0.9 : 1.35) + Math.random() * 0.55;
      _opt.s0 = 0.25; _opt.s1 = 0.8 + Math.random() * 0.8;
      _opt.alpha = 0.45 + Math.random() * 0.2; _opt.dust = true; _opt.up = 0;
      spawn(_pos, _vel, _opt);
    }
  },

  /**
   * Every frame after the arms are posed: step the smoke, the fireball (`camera`:
   * the near pass's, for its screen direction) and the kick spring.
   */
  frame(hw, dt, camera) {
    if (!camera) return;
    dt *= this.slow;
    heat = Math.max(0, heat - dt * 0.2);
    const rig = hw?.muzzleFx;
    const k = rig?.kickParams;
    if (k) kickStep(state, dt, k);
    let moving = false;
    if (k) for (let i = 0; i < 6; i++) if (Math.abs(state.x[i]) > 1e-5 || Math.abs(state.v[i]) > 1e-4) moving = true;
    kick.on = moving;
    if (moving) {
      // About the grip, not the eye: the gun swings, the view stays.
      _euler.set(state.x[3], state.x[4], state.x[5]);
      _qk.setFromEuler(_euler);
      _mk.compose(_pv, _qk, _one);
      _mp.makeTranslation(-_pv.x, -_pv.y, -_pv.z);
      _mk.multiply(_mp);
      kick.matrix.makeTranslation(state.x[0], state.x[1], state.x[2]).multiply(_mk);
    }
    flashGlow = 0;
    const s = rig?.shot;
    const live = rig && s.life && rig.age < s.life && rig.age <= 0.2;
    if (live) {
      const u = rig.age / s.life;
      flashGlow = Math.min(1, s.bright * Math.min(1, rig.age / (s.life * 0.2 + 1e-4)) * Math.pow(1 - u, 0.8));
    }
    dustCooldown = Math.max(0, dustCooldown - dt);
    if (puffs) stepPuffs(dt);
    if (!rig) return;
    if (!live) {
      if (rig.root.visible !== false) rig.root.visible = false;
      return;
    }
    placeFlash(rig, hw);
    rig.root.visible = true;
    const u = rig.age / s.life;                 // 0 .. 1 across the flash
    const a = flashGlow;
    _hot.setRGB(...rig.preset.hot); _cool.setRGB(...rig.preset.cool);
    _tint.copy(_hot).lerp(_cool, s.mix);
    const grow = 0.8 + 0.5 * Math.min(1, u * 2);
    const put = (spr, size, rot, op, color, along, perp, h = 0, tongue = false, aligned = true) => {
      const w = spr.userData.u;
      w.w = size; w.h = h; w.rot = rot; w.along = along; w.perp = perp; w.aligned = aligned; w.tongue = tongue;
      spr.visible = op > 0.01;
      spr.material.opacity = Math.min(1, op);
      spr.material.color.copy(color);
    };
    for (let i = 0; i < rig.blobs.length; i++) {
      const on = i < s.blobs, asp = s.blobAspect[i];
      const sz = on ? s.blobSize[i] * grow : 0;
      // Blobs stretch along or across the barrel, drift outward as they burn.
      put(rig.blobs[i], sz * Math.sqrt(asp), s.blobRot[i] * 0.35 + u * 0.3, on ? a * 0.9 : 0, _tint,
        s.blobReach[i] * grow, s.blobSide[i] * grow, sz / Math.sqrt(asp));
    }
    put(rig.core, s.core * (1.3 - 0.4 * u), 0, a, _hot, 0, 0, 0, false, false);
    // The flame itself: a short red-orange tongue with a yellow heart, gone
    // before the smoke is, on most rounds. Along the barrel.
    const fa = 0; // one burst per shot; the separate flame tongue quads read as extra blobs
    const fl = s.flameLen * (0.7 + 0.5 * Math.min(1, u * 3));
    _flame.setRGB(1, 0.28 + 0.2 * s.flameMix, 0.04);
    _flameHot.setRGB(1, 0.78 + 0.15 * s.flameMix, 0.25);
    put(rig.flames[0], fl, s.flameAngle, fa, _flame, fl * 0.5, 0, fl * 0.45, true);
    put(rig.flames[1], fl * 0.6, s.flameAngle, fa * 0.9, _flameHot, fl * 0.3, 0, fl * 0.24, true);
    rig.age += dt;
  },

  /** Take the effect off `hw` (the weapon's rig goes down). */
  detach(hw) {
    const rig = hw?.muzzleFx;
    if (rig) rig.root.removeFromParent();
    if (hw) { hw.muzzleFx = undefined; if (hw.group) hw.group.procMuzzle = false; }
  },
};
