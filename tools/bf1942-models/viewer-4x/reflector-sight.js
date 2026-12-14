// Local mod (2026-11-20, 2026-11-21): reflector gunsights, collimated, for
// the Spitfire and the Bf 109.
//
// Retail paints each sight onto a small pane of its cockpit: the Spitfire
// borrows the Yak-9's (`texture/Yak9_crosshair_I` on `1P_spitfire_m1_Material4`),
// the Bf 109 has its own (`texture/bf109_crosshair_H` on `1p_bf109_m1_Material2`,
// a yellow ring on a clear picture). The owner made each its own: the
// Spitfire's pane trim (`spitfire_sight_glass.png`, its middle clear) and
// GM2 reticle (`spitfire_sight_reticle.png`), and the Bf 109's Revi ring and
// cross (`bf109_sight_reticle.png`) on clear glass; each reticle's centre is
// its picture's centre.
//
// A reflector sight throws its reticle onto the glass through a collimating
// lens, so the reticle stands at infinity along the sight's axis: move the
// head and it holds still against the sky and slides across the glass, and it
// is seen only through the glass. Here it is drawn ON the pane, by a shader
// that, for each point of the glass, takes the eye's line of sight through
// that point and looks the reticle up by its angle off the sight's axis
// (fixed in the aeroplane's frame). The cockpit's head motion
// (cockpit-motion.js) therefore never moves the reticle against the world.
//
// - It dims as the eye leaves the axis (`eyeFull` .. `eyeGone` m, the lens's
//   exit pupil) and as the head turns off it (`lookFull` .. `lookGone`
//   degrees, the lead and roll lag of a hard turn), and fades at the pane's
//   border (`edge`).
// - It is light, not a surface: added onto the frame, unlit and unfogged
//   (the same colour at night), never casting, a little past white (`gain`)
//   so the bloom glows it.
// - The axis. `axis: 'eye'` runs it from the seat's eye (the hull's Camera
//   node) through the pane's middle: the Spitfire's, as first fitted. `axis:
//   'bore'` runs it along the aeroplane's nose, the guns' line, through the
//   pane's middle. `axis: 'guns'` runs it from the pane's middle to where the
//   guns' rounds are `harmonise` metres out (the Bf 109's: its guns point
//   below the nose). `headOnAxis` then moves the pilot's head onto that line
//   (straight down and forward or back, onto the nearest point of it), as a
//   pilot sits so the ring is centred in the glass.
// - Size: the ring's radius is `ringOfGlass` of the pane's half height as the
//   eye sees it.
//
// The tuner (`?sighttune=1`): in a fitted cockpit, Shift + arrows move the
// head up, down, left and right, Shift + , / . back and forward, - / = tilt
// the view down and up (degrees, about the eye's sideways axis), Alt + arrows
// aim the sight, [ / ] its size, ; / ' its brightness, H puts the head on the
// sight's line or leaves it where the retail seat puts it, Backspace resets
// the plane, O copies the plane's row. Saved in this browser per plane, on
// top of the defaults below; the row goes into `TUNED`. A red dot marks where
// the guns' rounds go (each muzzle's round flown as the page flies it, drag
// and gravity included, `range` metres out: G steps 200, 400, 600 m) and a faint ring the screen's
// middle, to line the reticle up on either.
//
// `?reflectorsight=0` turns them off.

import * as THREE from './vendor/three.module.js';
import { GPU } from './gpu-renderer.js';
import { createReflectorNode } from './reflector-sight-tsl.js';
import { barrelLaunch, ROOT_SPEED_LIFT } from './round-launch.js';
import { aircraftRoundLaw, AIRCRAFT_GUNS, stepBallistic } from './ballistics.js';

export const REFLECTOR_SIGHT = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('reflectorsight') !== '0',
  /** The ring's radius against the pane's half height, from the eye
   *  (0.62 first; the owner found it too big in the glass, 2026-11-20). */
  ringOfGlass: 0.38,
  /** Brightness: a little past white, so the bloom glows it (2.4 first; the
   *  owner found it too bright). */
  gain: 1.25,
  /** The eye off the sight's axis (m): bright within, gone past. */
  eyeFull: 0.012, eyeGone: 0.08,
  /** The view turned off the sight's axis (degrees): full within, gone past. */
  lookFull: 1.5, lookGone: 11,
  /** The share of the pane, from each side, the reticle fades over. */
  edge: 0.09,
};

/** The planes fitted, each by its hull's name and its pane's picture. */
export const REFLECTOR_SIGHTS = [
  {
    key: 'spitfire', hulls: /spitfire/i, glassMap: /yak9_crosshair/i,
    glass: 'maps/_shared/hud/optics/spitfire_sight_glass.png',
    reticle: 'maps/_shared/hud/optics/spitfire_sight_reticle.png',
    /** The ring's radius in the picture, a share of its width (158 of 940 px). */
    ringRadiusShare: 0.168,
    axis: 'eye', headOnAxis: false,
  },
  {
    key: 'bf109', hulls: /bf109/i, glassMap: /bf109_crosshair/i,
    glass: null,             // clear glass, faintly tinted (`clearGlass`)
    reticle: 'maps/_shared/hud/optics/bf109_sight_reticle.png',
    /** 158 of 512 px. */
    ringRadiusShare: 0.309,
    /** Lined up with the guns: retail's wing guns point 3.55 degrees below
     *  the nose and 1 degree in (crossing 140 m out), so a sight along the
     *  nose aimed 4 degrees over where the rounds went (the owner's tracers,
     *  2026-11-21). The axis runs from the pane to the rounds' middle at
     *  `harmonise` metres, as a real Revi is harmonised with its guns. */
    axis: 'guns', harmonise: 300, headOnAxis: true,
    /** The guns turned onto the sight's line (`harmoniseGuns`): their rounds
     *  cross it `harmonise` metres out. The owner, 2026-11-21: "is it possible
     *  to actually aim the guns higher up without ruining the plane?" */
    turnGuns: true,
  },
  // Local mod (2026-11-22): the owner's sights for four more fighters, each
  // on its own cockpit's retail pane (found by the pane's picture), lined up
  // with its guns as the 109's is. The ring is each picture's outer one.
  {
    key: 'yak9', hulls: /yak9/i, glassMap: /yak9_crosshair/i,
    glass: null,
    reticle: 'maps/_shared/hud/optics/yak9_sight_reticle.png',
    /** 84 of 256 px. */
    ringRadiusShare: 0.328,
    axis: 'guns', harmonise: 300, headOnAxis: true, turnGuns: true,
  },
  {
    key: 'mustang', hulls: /mustang/i, glassMap: /must_sikte/i,
    glass: null,
    reticle: 'maps/_shared/hud/optics/p51_sight_reticle.png',
    /** 66 of 256 px. */
    ringRadiusShare: 0.258,
    axis: 'guns', harmonise: 300, headOnAxis: true, turnGuns: true,
  },
  {
    key: 'corsair', hulls: /corsair/i, glassMap: /sbd-6_crosshair/i,
    glass: null,
    reticle: 'maps/_shared/hud/optics/f4u_sight_reticle.png',
    /** 76 of 256 px. */
    ringRadiusShare: 0.297,
    axis: 'guns', harmonise: 300, headOnAxis: true, turnGuns: true,
  },
  {
    key: 'zero', hulls: /zero/i, glassMap: /ju87_1p_crosshair/i,
    glass: null,
    reticle: 'maps/_shared/hud/optics/zero_sight_reticle.png',
    /** 82 of 256 px. */
    ringRadiusShare: 0.32,
    axis: 'guns', harmonise: 300, headOnAxis: true, turnGuns: true,
  },
];

/** The tuner's numbers, per plane: head (m, the aeroplane's frame), the
 *  view's tilt up (degrees), aim (degrees off the axis), size and brightness
 *  (times the default). */
const TUNE_DEFAULT = { headRight: 0, headUp: 0, headForward: 0, viewUp: 0, aimUp: 0, aimRight: 0, size: 1, bright: 1 };
/** Rows the owner has settled with the tuner (O copies one). */
const TUNED = {
  // The owner's, 2026-11-21: the 109's seat 1 cm up and 9 cm back on its
  // sight line, the view tilted up 4 degrees, the sight 3.55 degrees above
  // the retail guns' line (so along the nose; the guns follow it,
  // `turnGuns`), size 1.37; the Spitfire's head 2 cm up, the view and the
  // sight 0.4 degrees down, the ring half size.
  bf109: { headOnAxis: true, headUp: 0.01, headForward: -0.09, headRight: 0, viewUp: 4, aimUp: 3.55, aimRight: 0, size: 1.37, bright: 1 },
  spitfire: { headOnAxis: false, headUp: 0.02, headForward: 0, headRight: 0, viewUp: -0.4, aimUp: -0.4, aimRight: 0, size: 0.5, bright: 1 },
  // 2026-11-22, first fits: the head on the guns' line (it moved 2 to 22 mm),
  // and each ring brought to about 1.1 degrees in radius. Their panes stand
  // 0.52 to 0.89 m from the eye (2.2 to 4.2 degrees half tall), so the same
  // share of the glass made rings from 0.7 to 1.6 degrees.
  yak9: { headOnAxis: true, headUp: 0, headForward: 0, headRight: 0, viewUp: 0, aimUp: 0, aimRight: 0, size: 2.5, bright: 1 },
  mustang: { headOnAxis: true, headUp: 0, headForward: 0, headRight: 0, viewUp: 0, aimUp: 0, aimRight: 0, size: 1.01, bright: 1 },
  corsair: { headOnAxis: true, headUp: 0, headForward: 0, headRight: 0, viewUp: 0, aimUp: 0, aimRight: 0, size: 1.58, bright: 1 },
  zero: { headOnAxis: true, headUp: 0, headForward: 0, headRight: 0, viewUp: 0, aimUp: 0, aimRight: 0, size: 2.5, bright: 1 },
};
const TUNE_KEY = 'bf42-sight-tune';
function readTune() {
  try { return JSON.parse(localStorage.getItem(TUNE_KEY) || '{}') || {}; } catch { return {}; }
}
function writeTune(all) {
  try { localStorage.setItem(TUNE_KEY, JSON.stringify(all)); } catch { /* private window */ }
}
function tuneFor(sight) {
  return { ...TUNE_DEFAULT, headOnAxis: sight.headOnAxis, ...(TUNED[sight.key] ?? {}), ...(readTune()[sight.key] ?? {}) };
}

const VERT = /* glsl */`
varying vec3 vWorld;
varying vec2 vUv;
void main() {
  vUv = uv;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  // As three places the pane itself, so the two agree on its depth.
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */`
uniform sampler2D uMap;
uniform vec3 uAxis, uRight, uUp, uCenter;
uniform vec3 uLook;
uniform vec2 uUvMin, uUvSize;
uniform float uTanHalf, uGain, uEyeFull, uEyeGone, uEdge, uLookFull, uLookGone;
varying vec3 vWorld;
varying vec2 vUv;
void main() {
  // The eye's line of sight through this point of the glass.
  vec3 v = normalize(vWorld - cameraPosition);
  float f = dot(v, uAxis);
  if (f <= 0.0) discard;
  // Its angle off the axis, as tangents: where the reticle at infinity lies.
  vec2 t = vec2(dot(v, uRight), dot(v, uUp)) / f;
  vec2 st = 0.5 + t / (2.0 * uTanHalf);
  if (st.x < 0.0 || st.y < 0.0 || st.x > 1.0 || st.y > 1.0) discard;
  vec4 c = texture2D(uMap, st);
  // The eye off the axis: the lens's exit pupil.
  vec3 d = cameraPosition - uCenter;
  float off = length(d - uAxis * dot(d, uAxis));
  float eye = 1.0 - smoothstep(uEyeFull, uEyeGone, off);
  // The head turned off the axis: the lead into a turn, the roll lag.
  float look = degrees(acos(clamp(dot(uLook, uAxis), -1.0, 1.0)));
  eye *= 1.0 - smoothstep(uLookFull, uLookGone, look);
  // At the pane's border: its own UV, 0..1 across it.
  vec2 g = (vUv - uUvMin) / uUvSize;
  float border = min(min(g.x, 1.0 - g.x), min(g.y, 1.0 - g.y));
  float edge = smoothstep(0.0, uEdge, border);
  float k = c.a * eye * edge * uGain;
  if (k <= 0.0) discard;
  gl_FragColor = vec4(c.rgb * k, 1.0);
}`;

/** The sight a hull or a cockpit carries, by any node's name under `root`. */
function sightIn(root) {
  let found = null;
  root.traverse(o => { if (!found) found = REFLECTOR_SIGHTS.find(s => s.hulls.test(o.name ?? '')) ?? null; });
  return found;
}

// The panes' pictures, one texture each for the page, loaded once.
const glassTextures = new Map();
function clearGlass() {
  // A Revi's plate: clear, a breath of grey-blue so the glass reads as glass.
  const c = document.createElement('canvas');
  c.width = c.height = 4;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(190, 204, 212, 0.05)';
  x.fillRect(0, 0, 4, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return Promise.resolve(tex);
}
function glassTex(sight, loader) {
  let p = glassTextures.get(sight.key);
  if (!p) {
    p = sight.glass
      ? (loader ?? new THREE.TextureLoader()).loadAsync(sight.glass)
        .then(tex => { tex.colorSpace = THREE.SRGBColorSpace; return tex; })
        .catch(() => { glassTextures.delete(sight.key); return null; })
      : clearGlass();
    glassTextures.set(sight.key, p);
  }
  return p;
}

/**
 * The fitted plane's own glass on its pane before the interior is ever
 * drawn: `root` is the cockpit glb's scene, detached (map.html
 * `prepareCockpit`, ahead of the graft and the compile), so retail's painted
 * sight never flashes (the owner, 2026-11-20). Any other interior is left
 * as it is.
 */
export async function fitSightGlass(root, loader = null) {
  if (!REFLECTOR_SIGHT.on || !root) return false;
  const sight = sightIn(root);
  if (!sight) return false;
  const panes = [];
  root.traverse(o => {
    if (o.isMesh && !o.userData.reflectorSight && sight.glassMap.test(o.material?.map?.name ?? '')) panes.push(o);
  });
  if (!panes.length) return false;
  const tex = await glassTex(sight, loader);
  if (!tex) return false;
  for (const glass of panes) glassWith(glass, tex);
  return true;
}

/** The pane's material cloned with `tex` in place of the painted sight
 *  (cloned: another plane's, should it share one, keeps its own). */
function glassWith(glass, tex) {
  const old = glass.material;
  const mat = old.clone();
  tex.flipY = old.map?.flipY ?? false;
  tex.wrapS = old.map?.wrapS ?? THREE.RepeatWrapping;
  tex.wrapT = old.map?.wrapT ?? THREE.RepeatWrapping;
  tex.needsUpdate = true;
  mat.map = tex;
  glass.material = mat;
  glass.userData.reflectorSight = true;
}

const FORWARD = new THREE.Vector3(0, 0, -1);
/** The plane's speed the guns are harmonised at (m/s): a fight's, roughly. */
const HARMONISE_SPEED = 120;
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);

/**
 * `page`: `occupancy()` (the local player's: `{ root, seatId }`, or null),
 * `view()` (the seat's VehicleCamera, which takes `headOffset`),
 * `camera` (the page's, for the tuner's shot dot),
 * `loader` (a THREE.TextureLoader, optional).
 */
export function createReflectorSight(page) {
  const loader = page.loader ?? new THREE.TextureLoader();
  const reticles = new Map();
  let fit = null;              // the fitted pane, its sight and its frame
  let lookFor = 0;             // frames until the next look for a pane not yet grafted
  const stats = { fitted: 0, lastHull: null, why: null };

  function reticleTex(sight) {
    let tex = reticles.get(sight.key);
    if (!tex) {
      tex = loader.load(sight.reticle);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      reticles.set(sight.key, tex);
    }
    return tex;
  }

  /** The pane, and the seat's eye, on the hull `root`; null until both are there. */
  function find(root, sight) {
    let glass = null, eye = null;
    root.traverse(o => {
      if (!glass && o.isMesh && o.name !== 'reflector-sight'
          && (o.userData.reflectorSight || sight.glassMap.test(o.material?.map?.name ?? ''))) glass = o;
      if (!eye && o.userData?.templateKind === 'Camera') eye = o;
    });
    return glass && eye ? { glass, eye } : null;
  }

  function build(root, sight) {
    const found = find(root, sight);
    if (!found) { stats.why = 'no pane or eye yet'; return null; }
    const { glass, eye } = found;
    // The glass is normally on already (`fitSightGlass`, before the graft);
    // an interior prepared some other way gets it here.
    if (!glass.userData.reflectorSight) glassTex(sight, loader).then(tex => { if (tex) glassWith(glass, tex); });
    const g = glass.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    // In the hull's frame: the pane's middle, top and bottom, and the eye.
    root.updateWorldMatrix(true, false);
    glass.updateWorldMatrix(true, false);
    eye.updateWorldMatrix(true, false);
    const toHull = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(glass.matrixWorld);
    const box = g.boundingBox;
    const c = box.getCenter(new THREE.Vector3());
    const center = c.clone().applyMatrix4(toHull);
    const top = new THREE.Vector3(c.x, box.max.y, box.max.z).applyMatrix4(toHull);
    const bottom = new THREE.Vector3(c.x, box.min.y, box.min.z).applyMatrix4(toHull);
    const eye0 = root.worldToLocal(eye.getWorldPosition(new THREE.Vector3()));
    // The guns' rounds at the harmonisation range, in the hull's frame (the
    // plane's own speed left out: the sight is harmonised on the ground).
    // From the guns as retail points them, however a last fit turned them.
    restoreGuns();
    const gunAt = sight.axis === 'guns' && gunPoint(root, sight.harmonise ?? 300, new THREE.Vector3(), { platform: false });
    const gunHull = gunAt ? root.worldToLocal(gunAt.clone()) : null;
    // The pane's UV extent, for the border fade.
    const uv = g.getAttribute('uv');
    const uvMin = new THREE.Vector2(Infinity, Infinity), uvMax = new THREE.Vector2(-Infinity, -Infinity);
    if (uv) for (let i = 0; i < uv.count; i++) {
      uvMin.x = Math.min(uvMin.x, uv.getX(i)); uvMin.y = Math.min(uvMin.y, uv.getY(i));
      uvMax.x = Math.max(uvMax.x, uv.getX(i)); uvMax.y = Math.max(uvMax.y, uv.getY(i));
    }
    const uniforms = {
      uMap: { value: reticleTex(sight) },
      uAxis: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() }, uCenter: { value: new THREE.Vector3() },
      uTanHalf: { value: 0.05 },
      uGain: { value: REFLECTOR_SIGHT.gain },
      uEyeFull: { value: REFLECTOR_SIGHT.eyeFull }, uEyeGone: { value: REFLECTOR_SIGHT.eyeGone },
      uEdge: { value: REFLECTOR_SIGHT.edge },
      uLook: { value: new THREE.Vector3(0, 0, -1) },
      uLookFull: { value: REFLECTOR_SIGHT.lookFull }, uLookGone: { value: REFLECTOR_SIGHT.lookGone },
      uUvMin: { value: uv ? uvMin : new THREE.Vector2(0, 0) },
      uUvSize: { value: uv ? uvMax.clone().sub(uvMin).max(new THREE.Vector2(1e-6, 1e-6)) : new THREE.Vector2(1, 1) },
    };
    const material = GPU ? createReflectorNode(uniforms) : new THREE.ShaderMaterial({
      uniforms, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, fog: false,
      // On the pane's own surface, which writes depth: a hair toward the eye,
      // or half of it lost the depth test to the glass under it.
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(g, material);
    mesh.name = 'reflector-sight';
    mesh.renderOrder = (glass.renderOrder ?? 0) + 1;
    mesh.layers.mask = glass.layers.mask;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.userData.noCast = true;
    mesh.frustumCulled = glass.frustumCulled;
    mesh.raycast = () => {};
    const f = {
      root, glass, sight, mesh, uniforms,
      hull: { center, top, bottom, eye0, gun: gunHull },
      // This frame's, in the hull's frame (`solve`).
      axis: new THREE.Vector3(), up: new THREE.Vector3(), right: new THREE.Vector3(),
      head: new THREE.Vector3(), halfTan: 0, viewUp: 0,
    };
    const m3 = new THREE.Matrix3();
    // The axis and its frame in world space as the hull stands at the draw.
    mesh.onBeforeRender = (renderer, scene, camera) => {
      camera.getWorldDirection(uniforms.uLook.value);
      // The tuned tilt is where the pilot sits, not a head turned off the
      // sight: taken back out of the look before the dimming reads it.
      if (f.viewUp) {
        _side.set(1, 0, 0).applyQuaternion(camera.getWorldQuaternion(_cq));
        uniforms.uLook.value.applyAxisAngle(_side, -f.viewUp).normalize();
      }
      const mw = root.matrixWorld;
      m3.setFromMatrix4(mw);
      uniforms.uAxis.value.copy(f.axis).applyMatrix3(m3).normalize();
      uniforms.uUp.value.copy(f.up).applyMatrix3(m3).normalize();
      uniforms.uRight.value.copy(f.right).applyMatrix3(m3).normalize();
      uniforms.uCenter.value.copy(f.hull.center).applyMatrix4(mw);
    };
    glass.add(mesh);
    stats.fitted++;
    stats.why = null;
    return f;
  }

  /** The axis, the head and the size for the plane's tune, in the hull's frame. */
  function solve(f) {
    const t = tuneFor(f.sight);
    const { center, top, bottom, eye0, gun } = f.hull;
    if (f.sight.axis === 'guns' && gun) f.axis.copy(gun).sub(center).normalize();
    else if (f.sight.axis === 'bore' || f.sight.axis === 'guns') f.axis.copy(FORWARD);
    else f.axis.copy(center).sub(eye0).normalize();
    // Aimed: up about the wings' line, right about the vertical.
    f.axis.applyAxisAngle(RIGHT, THREE.MathUtils.degToRad(t.aimUp))
      .applyAxisAngle(UP, -THREE.MathUtils.degToRad(t.aimRight)).normalize();
    f.up.copy(UP).addScaledVector(f.axis, -f.axis.dot(UP)).normalize();
    f.right.crossVectors(f.axis, f.up).normalize();
    // The head: onto the nearest point of the axis, then the tune's offset.
    f.head.set(0, 0, 0);
    if (t.headOnAxis) {
      const along = _v.copy(eye0).sub(center).dot(f.axis);
      f.head.copy(center).addScaledVector(f.axis, along).sub(eye0);
    }
    f.head.x += t.headRight;
    f.head.y += t.headUp;
    f.head.z -= t.headForward;
    f.viewUp = THREE.MathUtils.degToRad(t.viewUp);
    const eye = _w.copy(eye0).add(f.head);
    f.halfTan = 0.5 * _a.copy(top).sub(eye).angleTo(_b.copy(bottom).sub(eye));
    const ringTan = REFLECTOR_SIGHT.ringOfGlass * t.size * Math.tan(f.halfTan);
    f.uniforms.uTanHalf.value = Math.max(1e-4, ringTan / (2 * f.sight.ringRadiusShare));
    f.uniforms.uGain.value = REFLECTOR_SIGHT.gain * t.bright;
    return t;
  }

  const tuner = createTuner(() => fit, () => { if (fit) solve(fit); });

  /** Where the seat's guns' rounds are `range` metres out, world space (into
   *  `out`), or null for a seat with no gun on the trigger. Each muzzle's
   *  round is flown as the page flies it (`round-launch.js`
   *  `muzzleVelocity`, `ballistics.js`): from its barrel (`barrelLaunch`),
   *  along the barrel's own turn, at the gun's muzzle velocity with the
   *  plane's speed on top (`platform`), under drag and gravity, until it is
   *  `range` metres ahead of the plane along the nose; the point is the
   *  middle of where they are then. Only the guns on the trigger
   *  (`c_PIFire`), not the bombs. */
  const _pos = new THREE.Vector3(), _vel = new THREE.Vector3(), _sum = new THREE.Vector3();
  const _q = new THREE.Quaternion(), _fwd = new THREE.Vector3(), _start = new THREE.Vector3();
  function gunPoint(root, range, out, { platform: withPlatform = true } = {}) {
    const groups = page.occupancy?.()?.groups;
    const guns = [...(groups?.driven ?? []), ...(groups?.manned ?? [])]
      .filter(g => (g.stats?.input || g.node?.userData?.fireArms?.input || 'c_PIFire') === 'c_PIFire');
    root.getWorldQuaternion(_q);
    _fwd.copy(FORWARD).applyQuaternion(_q);
    out.set(0, 0, 0);
    let n = 0;
    for (const g of guns) {
      const law = aircraftRoundLaw(g) ?? { speed: 800, k: AIRCRAFT_GUNS.k };
      const platform = withPlatform && g.addRootSpeed !== false ? g.platformVelocity?.() : null;
      for (const muzzle of g.muzzles ?? [g.node]) {
        if (!muzzle) continue;
        barrelLaunch(muzzle, g.stats?.projectilePosition, _pos, _q);
        _vel.set(0, 0, -1).applyQuaternion(_q).multiplyScalar(law.speed);
        if (platform) { _vel.add(platform); _vel.y += ROOT_SPEED_LIFT; }
        _start.copy(_pos);
        // Flown in 10 ms steps until it is `range` ahead, or 5 s have gone.
        for (let t = 0; t < 5 && _sum.copy(_pos).sub(_start).dot(_fwd) < range; t += 0.01) {
          stepBallistic(_pos, _vel, law.k, 0.01);
        }
        out.add(_pos);
        n++;
      }
    }
    return n ? out.multiplyScalar(1 / n) : null;
  }

  /** The seat's trigger guns (`c_PIFire`) and their muzzles. */
  function triggerMuzzles() {
    const groups = page.occupancy?.()?.groups;
    const out = [];
    for (const g of [...(groups?.driven ?? []), ...(groups?.manned ?? [])]) {
      if ((g.stats?.input || g.node?.userData?.fireArms?.input || 'c_PIFire') !== 'c_PIFire') continue;
      for (const m of g.muzzles ?? [g.node]) if (m) out.push({ g, m });
    }
    return out;
  }

  /** Every trigger muzzle back to the turn retail gave it. */
  function restoreGuns() {
    for (const { m } of triggerMuzzles()) {
      if (!m.userData.retailQuat) continue;
      m.quaternion.copy(m.userData.retailQuat);
      m.updateMatrix();
      m.updateMatrixWorld(true);
    }
  }

  /**
   * The guns harmonised with the sight, as real ones were on the range: each
   * trigger muzzle turned (from its retail turn, kept on
   * `userData.retailQuat`) so its round crosses the sight's line `harmonise`
   * metres out, the round flown with the plane at `HARMONISE_SPEED` (drag,
   * gravity, the plane's speed on top) and the aim corrected by the miss
   * twice. Everything that
   * fires from the muzzle follows (`round-launch.js` `barrelLaunch`), the
   * tuner's red dot too. Only planes whose sight says `turnGuns`.
   */
  const _hq = new THREE.Quaternion(), _hqi = new THREE.Quaternion(), _mq = new THREE.Quaternion();
  const _pq = new THREE.Quaternion(), _dq = new THREE.Quaternion(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
  const _t = new THREE.Vector3(), _lp = new THREE.Vector3(), _aim = new THREE.Vector3(), _hit = new THREE.Vector3();
  const _rv = new THREE.Vector3(), _rs = new THREE.Vector3(), _rf = new THREE.Vector3();
  /** One muzzle's round flown `range` metres along the nose, the plane at
   *  `HARMONISE_SPEED` along it; where it is then, world space, into `out`. */
  function flyRound(g, m, root, range, out) {
    const law = aircraftRoundLaw(g) ?? { speed: 800, k: AIRCRAFT_GUNS.k };
    barrelLaunch(m, g.stats?.projectilePosition, out, _mq);
    root.getWorldQuaternion(_pq);
    _rf.copy(FORWARD).applyQuaternion(_pq);
    _rv.set(0, 0, -1).applyQuaternion(_mq).multiplyScalar(law.speed).addScaledVector(_rf, HARMONISE_SPEED);
    _rv.y += ROOT_SPEED_LIFT;
    _rs.copy(out);
    for (let t = 0; t < 5 && _d.copy(out).sub(_rs).dot(_rf) < range; t += 0.005) stepBallistic(out, _rv, law.k, 0.005);
    return out;
  }
  function harmoniseGuns(f) {
    const R = f.sight.harmonise ?? 300;
    const root = f.root;
    root.updateWorldMatrix(true, false);
    root.getWorldQuaternion(_hq);
    _hqi.copy(_hq).invert();
    // The sight's point at R, world space.
    _t.copy(f.hull.center).addScaledVector(f.axis, R);
    root.localToWorld(_t);
    for (const { g, m } of triggerMuzzles()) {
      if (!m.userData.retailQuat) m.userData.retailQuat = m.quaternion.clone();
      m.quaternion.copy(m.userData.retailQuat);
      m.updateMatrix();
      m.updateMatrixWorld(true);
      // Aimed at the sight's point, then twice more at it moved by the miss
      // (the drop, the plane's speed on the round).
      _aim.copy(_t);
      for (let pass = 0; pass < 3; pass++) {
        if (pass) {
          flyRound(g, m, root, R, _hit);
          _aim.add(_d.copy(_t).sub(_hit));
        }
        m.quaternion.copy(m.userData.retailQuat);
        m.updateMatrix();
        m.updateMatrixWorld(true);
        barrelLaunch(m, g.stats?.projectilePosition, _lp, _mq);
        _c.set(0, 0, -1).applyQuaternion(_mq);
        _d.copy(_aim).sub(_lp).normalize();
        _dq.setFromUnitVectors(_c, _d);
        m.parent.getWorldQuaternion(_pq).invert();
        m.quaternion.copy(_pq.multiply(_dq.multiply(_mq)));
        m.updateMatrix();
        m.updateMatrixWorld(true);
      }
    }
    stats.harmonised = R;
  }

  /** The nose cam's tilt that puts the rounds' point `harmonise` metres out
   *  at the middle of the screen, where its crosshair is (vehicle-hud.js),
   *  in radians, + up; 0 off the nose cam. */
  const _ep = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const _np = new THREE.Vector3(), _nq = new THREE.Quaternion();
  function nosePitch(f, view) {
    if (view.mode !== 'nose' || !view.nose) return 0;
    const keep = view.nosePitch;
    view.nosePitch = 0;
    view.eyePose(_ep);
    view.nosePitch = keep;
    _ep.position.add(_np.copy(view.nose).applyQuaternion(_ep.quaternion));
    if (!gunPoint(f.root, f.sight.harmonise ?? 300, _t)) return 0;
    _d.copy(_t).sub(_ep.position).applyQuaternion(_nq.copy(_ep.quaternion).invert());
    return Math.atan2(_d.y, Math.hypot(_d.x, _d.z));
  }

  /** The rounds' point on the screen ({ x, y } in CSS pixels, or null). */
  const _shot = new THREE.Vector3();
  function shotOnScreen(root) {
    const camera = page.camera;
    if (!camera || !gunPoint(root, tuner.range(), _shot)) return null;
    camera.updateMatrixWorld();
    _shot.project(camera);
    if (_shot.z > 1 || _shot.z < -1) return null;
    const canvas = page.canvas?.() ?? document.querySelector('canvas');
    const r = canvas?.getBoundingClientRect?.();
    if (!r) return null;
    return { x: r.left + (_shot.x * 0.5 + 0.5) * r.width, y: r.top + (-_shot.y * 0.5 + 0.5) * r.height };
  }

  return {
    /** Once a frame, before the draw. */
    tick() {
      const view = page.view?.() ?? null;
      const root = REFLECTOR_SIGHT.on ? page.occupancy?.()?.root ?? null : null;
      const sight = root ? REFLECTOR_SIGHTS.find(s => s.hulls.test(root.name ?? '')) ?? null : null;
      if (!sight) {
        if (view?.headOffset) view.headOffset = null;
        if (view?.headPitch) view.headPitch = 0;
        if (view?.nosePitch) view.nosePitch = 0;
        tuner?.show(null);
        return;
      }
      if (!(fit?.root === root && fit.glass.parent && fit.mesh.parent)) {
        if (lookFor-- > 0) return;
        // The interior arrives with the cockpit's graft, a fetch after the
        // seat is taken: looked for every few frames until it is there.
        lookFor = 4;
        fit = build(root, sight);
        if (!fit) return;
        stats.lastHull = root.name;
      }
      solve(fit);
      // The guns onto the sight's line, again whenever the line moves.
      if (sight.turnGuns && (!fit.harmonisedAxis || fit.harmonisedAxis.distanceToSquared(fit.axis) > 1e-10)) {
        harmoniseGuns(fit);
        fit.harmonisedAxis = (fit.harmonisedAxis ?? new THREE.Vector3()).copy(fit.axis);
      }
      // The head goes where the sight wants it in this plane's seat view, and
      // the nose cam's middle where the rounds go.
      if (view && view.vehicle?.node === root) {
        view.headOffset = (view.headOffset ?? new THREE.Vector3()).copy(fit.head);
        view.headPitch = fit.viewUp;
        view.nosePitch = sight.turnGuns ? nosePitch(fit, view) : 0;
      }
      tuner?.show(fit, tuner.wantsShot() ? shotOnScreen(root) : null);
    },
    stats: () => ({ ...stats,
      key: fit?.sight.key ?? null,
      halfTanDeg: fit ? +THREE.MathUtils.radToDeg(fit.halfTan).toFixed(2) : null,
      head: fit ? fit.head.toArray().map(v => +v.toFixed(3)) : null,
      eye: fit ? fit.hull.eye0.toArray().map(v => +v.toFixed(3)) : null,
      center: fit ? fit.hull.center.toArray().map(v => +v.toFixed(3)) : null,
      axis: fit ? fit.axis.toArray().map(v => +v.toFixed(3)) : null,
      tune: fit ? tuneFor(fit.sight) : null }),
  };
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const _side = new THREE.Vector3(), _cq = new THREE.Quaternion();

/** The tuner (`?sighttune=1`): a panel and its keys, while in a fitted cockpit. */
function createTuner(current, changed) {
  let on = false;
  try { on = new URLSearchParams(location.search).get('sighttune') === '1'; } catch { /* no location */ }
  if (!on || typeof document === 'undefined') return null;
  const fields = [
    ['headUp', 'Head up (m)', -0.4, 0.4, 0.005], ['headForward', 'Head forward (m)', -0.4, 0.4, 0.005],
    ['headRight', 'Head right (m)', -0.3, 0.3, 0.005], ['viewUp', 'View tilt up (deg)', -15, 15, 0.1],
    ['aimUp', 'Sight aim up (deg)', -8, 8, 0.05], ['aimRight', 'Sight aim right (deg)', -8, 8, 0.05],
    ['size', 'Sight size (x)', 0.3, 2.5, 0.01], ['bright', 'Brightness (x)', 0.2, 2.5, 0.01],
  ];
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;right:12px;top:120px;z-index:60;width:270px;padding:10px 12px;'
    + 'background:rgba(13,20,20,.9);border:1px solid #39433a;border-radius:4px;color:#f1f2e9;'
    + 'font:12px "Trebuchet MS",sans-serif;pointer-events:auto';
  box.innerHTML = '<b style="color:#d4df97">Gunsight</b> <span data-k="key"></span>'
    + '<div style="margin:4px 0 8px;color:#a8b0a5;line-height:1.5">Shift + arrows head up, down, left, right &nbsp; '
    + 'Shift + , / . head back, forward &nbsp; - / = view tilt down, up &nbsp; Alt + arrows aim the sight &nbsp; [ / ] size &nbsp; ; / \' brightness &nbsp; '
    + 'H head on the sight line &nbsp; Backspace reset &nbsp; O copy row &nbsp; Ctrl fine. Saved in this browser.<br>'
    + '<span style="color:#ff6a6a">Red dot</span>: where the rounds go, <span data-k="range"></span> m out (G steps it). '
    + 'Ring: the screen\'s middle.</div>'
    + '<label style="display:block;margin:6px 0"><input data-f="headOnAxis" type="checkbox"> Head on the sight line</label>'
    + fields.map(([k, label, min, max, step]) => `<label style="display:block;margin:6px 0">${label} `
      + `<output data-o="${k}" style="float:right"></output><input data-f="${k}" type="range" min="${min}" max="${max}" step="${step}" style="width:100%"></label>`).join('')
    + '<button data-a="copy" style="margin-top:6px">Copy row</button> <button data-a="reset">Reset plane</button>'
    + '<pre data-k="out" style="white-space:pre-wrap;color:#a8b0a5;margin:6px 0 0"></pre>';
  box.hidden = true;
  document.body.append(box);
  // Where the rounds go (red), and the screen's middle (a faint ring).
  const dot = document.createElement('div');
  dot.style.cssText = 'position:fixed;width:8px;height:8px;margin:-4px 0 0 -4px;border-radius:50%;'
    + 'background:#ff2a2a;box-shadow:0 0 0 1.5px rgba(255,255,255,.85),0 0 0 2.5px rgba(0,0,0,.6);z-index:61;pointer-events:none';
  dot.hidden = true;
  const middle = document.createElement('div');
  middle.style.cssText = 'position:fixed;left:50%;top:50%;width:10px;height:10px;margin:-6px 0 0 -6px;'
    + 'border-radius:50%;border:1px solid rgba(255,255,255,.55);z-index:61;pointer-events:none';
  middle.hidden = true;
  document.body.append(dot, middle);
  const RANGES = [200, 400, 600];
  let rangeAt = 1;
  box.addEventListener('mousedown', e => e.stopPropagation());
  box.addEventListener('keydown', e => e.stopPropagation());
  let shownKey = null;
  const fill = f => {
    const t = tuneFor(f.sight);
    box.querySelector('[data-k="key"]').textContent = f.sight.key;
    box.querySelector('[data-f="headOnAxis"]').checked = !!t.headOnAxis;
    for (const [k] of fields) {
      box.querySelector(`[data-f="${k}"]`).value = t[k];
      box.querySelector(`[data-o="${k}"]`).textContent = Number(t[k]).toFixed(3);
    }
  };
  const save = (k, v) => {
    const f = current();
    if (!f) return;
    const all = readTune();
    all[f.sight.key] = { ...(all[f.sight.key] ?? {}), [k]: typeof v === 'number' ? +v.toFixed(4) : v };
    writeTune(all);
    changed();
    fill(f);
  };
  const copy = () => {
    const f = current();
    if (!f) return;
    const t = tuneFor(f.sight);
    const row = `  ${f.sight.key}: { headOnAxis: ${t.headOnAxis}, ${fields.map(([k]) => `${k}: ${+Number(t[k]).toFixed(4)}`).join(', ')} },`;
    box.querySelector('[data-k="out"]').textContent = row;
    navigator.clipboard?.writeText(row).catch(() => {});
  };
  const reset = () => {
    const f = current();
    if (!f) return;
    const all = readTune();
    delete all[f.sight.key];
    writeTune(all);
    changed();
    fill(f);
  };
  for (const [k] of fields) {
    box.querySelector(`[data-f="${k}"]`).addEventListener('input', e => save(k, Number(e.target.value)));
  }
  box.querySelector('[data-f="headOnAxis"]').addEventListener('change', e => save('headOnAxis', e.target.checked));
  box.querySelector('[data-a="copy"]').addEventListener('click', copy);
  box.querySelector('[data-a="reset"]').addEventListener('click', reset);
  // The keys, taken before the game sees them (capture), only in a fitted
  // cockpit; plain arrows still fly.
  window.addEventListener('keydown', e => {
    const f = current();
    if (!f || box.hidden) return;
    const t = tuneFor(f.sight);
    const fine = e.ctrlKey ? 0.2 : 1;
    const arrow = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] }[e.code];
    let used = true;
    if (arrow && e.shiftKey) {
      if (arrow[1]) save('headUp', t.headUp + arrow[1] * 0.005 * fine);
      else save('headRight', t.headRight + arrow[0] * 0.005 * fine);
    } else if (arrow && e.altKey) {
      if (arrow[1]) save('aimUp', t.aimUp + arrow[1] * 0.1 * fine);
      else save('aimRight', t.aimRight + arrow[0] * 0.1 * fine);
    } else if (e.shiftKey && (e.code === 'Comma' || e.code === 'Period')) {
      save('headForward', t.headForward + (e.code === 'Period' ? 1 : -1) * 0.005 * fine);
    } else if (e.code === 'Minus' || e.code === 'Equal') {
      save('viewUp', t.viewUp + (e.code === 'Equal' ? 1 : -1) * 0.25 * fine);
    } else if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
      save('size', Math.max(0.3, t.size * (e.code === 'BracketRight' ? 1 + 0.03 * fine : 1 / (1 + 0.03 * fine))));
    } else if (e.code === 'Semicolon' || e.code === 'Quote') {
      save('bright', Math.max(0.2, t.bright * (e.code === 'Quote' ? 1 + 0.05 * fine : 1 / (1 + 0.05 * fine))));
    } else if (e.code === 'KeyH' && !e.repeat) {
      save('headOnAxis', !t.headOnAxis);
    } else if (e.code === 'Backspace' && !e.repeat) {
      reset();
    } else if (e.code === 'KeyO' && !e.repeat) {
      copy();
    } else if (e.code === 'KeyG' && !e.repeat) {
      rangeAt = (rangeAt + 1) % RANGES.length;
      box.querySelector('[data-k="range"]').textContent = RANGES[rangeAt];
    } else {
      used = false;
    }
    if (used) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, { capture: true });
  box.querySelector('[data-k="range"]').textContent = RANGES[rangeAt];
  return {
    show(f, shot = null) {
      box.hidden = !f;
      middle.hidden = !f;
      dot.hidden = !f || !shot;
      if (shot) { dot.style.left = `${shot.x.toFixed(1)}px`; dot.style.top = `${shot.y.toFixed(1)}px`; }
      const key = f?.sight.key ?? null;
      if (f && key !== shownKey) fill(f);
      shownKey = key;
    },
    wantsShot: () => true,
    range: () => RANGES[rangeAt],
  };
}
