// Local mod: bombers over Berlin (features/bomber-flyover).
//
// The game's intro has a shot from a Berlin street up at a box of B-17s
// crossing the sky between the facades, low, for the picture. The owner asked
// for it on the map: formations of bombers coming over now and then, each a
// few planes in a loose staggered box at its own height, every plane a little
// off its slot and moving on its own (a slow bob, a wing dipping, a drift),
// with their engines' drone, flak bursting around them, and under it all the
// distant rumble of a city being shelled. Background only, like the
// aircraft that crossed the sky in the old Medal of Honor games: nothing
// collides with them or can hit them, they are on no map and in no count.
//
// Vanilla has no Soviet bomber (its one Soviet aircraft is the Yak-9, a
// fighter), and the intro's are B-17s, which bombed Berlin by day: the B-17's
// own model (`models/B17.glb`, the template's paint, not a desert level's)
// and its own engine loops (`veaB17run`, `b17hiprop`); the flak is the game's
// `flaksmall`, the rumble its far explosions, all from the shared sounds.
//
// Cost: the model is merged once, by material, into 17 geometries, each drawn
// as one InstancedMesh for every bomber in the sky (17 draws however many),
// and each plane is a matrix a frame. Sound: one engine loop a plane (and the
// propellers' on two), placed a block at a time (audio-krate.js).

import * as THREE from './vendor/three.module.js';
import { mergeGeometries } from './vendor/utils/BufferGeometryUtils.js';
import { KRATE, stepParam } from './audio-krate.js';
import { configureDs3dPanner } from './ds3d-pan.js';

/** The camera's far plane, for the bombers' haze (their materials share it). */
const BOMBER_FAR = { value: 1e9 };

export const FLYOVER = {
  model: 'B17',
  /** Levels it runs on by default; `?bombers=1` runs it anywhere, `=0` nowhere. */
  levels: /berlin/i,
  /** The first wave this long after the human is in the world (s), then a
   *  wave every so often (s). A wave is several formations in the sky at once
   *  (play test 2: "more formations at the same time, just at different
   *  heights"), each set off this long after the one before (s). */
  first: [15, 25], every: [35, 60], formations: [3, 5], gap: [0, 2.5],
  /** Planes a formation, its height over the ground under its pass (m),
   *  how far apart two formations' heights are at least, speed (m/s). */
  planes: [4, 6], altitude: [80, 240], apart: 25, speed: [45, 55],
  /** The pass: the wave's line within this of the camera across it (m), its
   *  formations up to `across` either side of that line (m), from `reach` off
   *  and on as far beyond (m). The heading, a compass bearing (north is -Z on
   *  these maps): from the north, down Berlin's long north-south street where
   *  the sky is easiest to see (play test 2), give or take (deg). */
  pass: 60, across: 90, reach: 1700, from: 0, spread: 6,
  /** The B-17's span (m), the slots' unit. */
  wingspan: 32,
  /** How much of the level's haze is on them: Berlin's runs 0..400 m, and at
   *  full strength a bomber 250 m up was a pale ghost; the intro's are dark
   *  shapes against the sky. */
  haze: 0.45,
  /** ...rising to all of it from this fraction of the camera's far plane to
   *  this one, so they fade in out of the haze, not at the clip. */
  hazeIn: [0.55, 0.96],
  /** Each plane's own movement: bob (m), roll (deg), pitch (deg), yaw (deg),
   *  sideways drift (m), and their rates (Hz). */
  wobble: {
    bob: [0.5, 1.5], bobHz: [0.07, 0.2], roll: [2, 5], rollHz: [0.04, 0.12],
    pitch: [0.5, 1.2], pitchHz: [0.05, 0.15], yaw: [0.4, 1], yawHz: [0.03, 0.08],
    drift: [1.5, 4], driftHz: [0.02, 0.06],
  },
  /** Planes drawn at most; engine loops on this many planes a formation. */
  maxPlanes: 40, engines: 3,
  sound: {
    run: '../_shared/sounds/veaB17run.mp3', prop: '../_shared/sounds/b17hiprop.mp3',
    /** Levels at 1 m; the panner's law; the voices fade over the path's ends (s). */
    gain: 0.55, propGain: 0.3, ref: 70, rolloff: 1, fade: 8,
  },
  flak: {
    /** The game's own flak shell burst (`e_FlakBig`, the AA guns' round: its
     *  flash and fireball sprites), played without its sound, which is
     *  played here instead, late by the distance: its script's own
     *  `shellimpact2` at half pitch, and `flaksmall` for the crack far off. */
    effect: 'e_FlakBig',
    sound: '../_shared/sounds/shellimpact2.mp3', far: '../_shared/sounds/flaksmall.mp3',
    /** Play test 3 ("explode around them as it would IRL"): a battery fires
     *  together, so bursts come in salvos of `salvo` within `stagger` s, a
     *  salvo every `every` s while a formation is within `within` m. The
     *  gunners lead the target: a burst is `ahead` m along its course (mostly
     *  in front), `beside` m across it, `height` m off its height (fuzes
     *  set a little short more often than long). */
    salvo: [3, 4], stagger: [0, 0.7], every: [1.4, 3.2], within: 1100,
    ahead: [-40, 160], beside: [-130, 130], height: [-40, 20],
    gain: 0.75, farGain: 0.5,
  },
  rumble: {
    files: ['explfar', 'expldst', 'explnrmfar1', 'explnrmdst1', 'explrevdist2', 'explrevdist3',
            'explrev1', 'explrev3', 'explrev5', 'explrev7'].map(f => `../_shared/sounds/${f}.mp3`),
    /** One every so often (s), now and then a salvo of 2..5; level, low-pass
     *  (Hz) and pitch: far off, through the city. Play test 6 ("did you add
     *  distant bombs exploding around the map... as a bombed city
     *  ambience?"): it was there, at 0.16..0.45 under 240..850 Hz, and went
     *  unheard under the guns; now louder, brighter and constant (play test
     *  7: "make the bombing sounds constant, there would also be artillery
     *  shelling all day"): one every 0.7..2.2 s, their tails overlapping into
     *  a rumble that never stops, the hits standing out of it. */
    every: [0.7, 2.2], salvo: 0.4, gain: [0.3, 0.7], cutoff: [350, 1400], rate: [0.72, 0.95],
    /** A share of them from the front's side (a bearing, the right of the
     *  stereo field, +1), the rest from anywhere. */
    front: 0.5,
  },
  /** The rest of a city at war, all far off and all the game's own. */
  city: {
    /** Artillery: a barrage of 3..7 shells over 2..5 s, every 10..25 s. */
    barrage: { every: [10, 25], shells: [3, 7], over: [2, 5], gain: [0.35, 0.75], cutoff: [400, 1600] },
    /** A shell's whine coming in, then its burst: every 40..90 s. */
    incoming: {
      every: [40, 90], whine: '../_shared/sounds/Shellwhine.mp3', whineGain: 0.28,
      after: [1.2, 2.2], gain: [0.6, 0.95], cutoff: [900, 2400],
    },
    /** Fighting in other streets: a distant gun's burst every 3..8 s. */
    guns: {
      files: [...Array.from({ length: 20 }, (_, i) => `mgdist${i + 1}`), 'rifle-distance1',
              'BFMGdist', 'AVMGdist', 'CAMGdist', 'SFMGdist1', 'SFMGdist2', 'Handgranade_dist']
        .map(f => `../_shared/sounds/${f}.mp3`),
      every: [3, 8], gain: [0.15, 0.4], cutoff: [1500, 4500], rate: [0.92, 1.05],
    },
    /** After a wave has passed: its bombs, a string of 8..16 hits rolling
     *  along the far horizon over 4..9 s, 20..35 s after it set off. */
    carpet: { after: [20, 35], bombs: [8, 16], over: [4, 9], gain: [0.45, 0.9], cutoff: [300, 1100] },
  },
};

/** Slots in the box: x across (spans, + right), y up (m), z back (spans). */
const SLOTS = [
  [0, 0, 0], [-1.7, 5, 1.3], [1.6, -6, 1.5], [0.15, 10, 2.9], [-3.2, -3, 2.7], [3.0, 7, 3.1],
];

/** Parts a flying bomber does not show. */
const HIDDEN = /collision|wheel|gear|propellerstatic|muzzle|tracer|projectile|^e_|^em_|camera|entry|bombrack/i;

const rand = (a, b) => a + Math.random() * (b - a);
const pick = ([a, b]) => rand(a, b);
const DEG = Math.PI / 180;

function hiddenPart(obj, root) {
  for (let o = obj; o && o !== root; o = o.parent) {
    const d = o.userData || {};
    if (d.collision || d.effect || d.projectileMesh || d.projectileTrail || HIDDEN.test(o.name || '')) return true;
  }
  return false;
}

/** The model as one geometry per material, in the model's own space. */
function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const byMat = new Map();
  root.traverse(o => {
    if (!o.isMesh || !o.geometry || hiddenPart(o, root)) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const groups = Array.isArray(o.material) && g.groups.length ? g.groups : [{ start: 0, count: g.attributes.position.count, materialIndex: 0 }];
    for (const grp of groups) {
      const m = mats[grp.materialIndex ?? 0];
      if (!m) continue;
      let part = g;
      if (groups.length > 1) {
        part = new THREE.BufferGeometry();
        for (const [name, attr] of Object.entries(g.attributes)) {
          const n = attr.itemSize;
          part.setAttribute(name, new THREE.BufferAttribute(attr.array.slice(grp.start * n, (grp.start + grp.count) * n), n));
        }
      }
      part.clearGroups();
      if (!byMat.has(m)) byMat.set(m, []);
      byMat.get(m).push(part);
    }
  });
  const out = [];
  for (const [m, list] of byMat) {
    const geo = mergeGeometries(list, false);
    if (!geo) continue;
    const mat = m.clone();
    // Its own maps only: what the merge dropped (a second uv) is not read.
    mat.lightMap = null; mat.aoMap = null;
    // Part of the level's haze only, whatever the page's fog chunk does.
    // Local mod (the owner, 2026-11-23: "they come into view from a very
    // sharp edge"): toward the camera's far plane (the level's view distance,
    // where its fog is complete) the haze on them rises to the whole of it,
    // so a formation comes out of the haze wall as the terrain does instead
    // of being cut in at the clip.
    mat.onBeforeCompile = shader => {
      shader.uniforms.bfFar = BOMBER_FAR;
      shader.fragmentShader = `uniform float bfFar;\n${shader.fragmentShader}`.replace('#include <fog_fragment>',
        `vec3 bfPreFog = gl_FragColor.rgb;\n#include <fog_fragment>\nfloat bfHaze = ${FLYOVER.haze.toFixed(3)};\n`
        + `#ifdef USE_FOG\nbfHaze = mix( bfHaze, 1.0, smoothstep( bfFar * ${FLYOVER.hazeIn[0].toFixed(3)}, bfFar * ${FLYOVER.hazeIn[1].toFixed(3)}, vFogDepth ) );\n#endif\n`
        + `gl_FragColor.rgb = mix( bfPreFog, gl_FragColor.rgb, bfHaze );`);
    };
    mat.customProgramCacheKey = () => `bomber-haze-${FLYOVER.haze}-${FLYOVER.hazeIn.join('-')}`;
    out.push({ geo, mat });
  }
  return out;
}

/**
 * The page's bombers. `page`: `scene`, `camera`, `loader`, `modelsBase`,
 * `bust()`, `levelName()`, `groundAt(x, z)`, `active()` (the human in the
 * world), `listener()`, `buffer(rel)` (a decoded shared sound),
 * `master()`, `smoke()` (battle-smoke.js), `warm(mesh)` (its shader built), `effect(name, at)` (the page's
 * effect player, silent), read live.
 */
export function createBomberFlyover(page) {
  const param = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('bombers') : null;
  let meshes = null, loading = null, level = null, on = false;
  let clock = 0, nextWave = null, flakIn = 1, rumbleIn = 4;
  let barrageIn = 12, incomingIn = 20, gunsIn = 3;
  const carpets = [];          // a wave's bombs still to fall: seconds to go
  // The front's side of the stereo field, one per level (+1 right, -1 left).
  let frontSide = Math.random() < 0.5 ? -1 : 1;
  const formations = [];
  const pending = [];          // formations of a wave still to come: { at, alt }
  const queued = [];           // flak bursts of a salvo still to come: { at, in }
  const buffers = new Map();
  const stats = { waves: 0, formations: 0, flak: 0, rumbles: 0, barrages: 0, incoming: 0, carpets: 0 };
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);

  function load() {
    if (loading) return loading;
    loading = page.loader.loadAsync(`${page.modelsBase}/${FLYOVER.model}.glb${page.bust?.() ?? ''}`).then(gltf => {
      const parts = mergeByMaterial(gltf.scene);
      meshes = parts.map(({ geo, mat }) => {
        const im = new THREE.InstancedMesh(geo, mat, FLYOVER.maxPlanes);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.count = 0;
        im.frustumCulled = false;
        im.name = 'bomber-flyover';
        return im;
      });
      // Built here, before the first wave: each part's shader was a 30 ms frame as the formation came into view.
      for (const im of meshes) page.warm?.(im);
      return meshes;
    }).catch(err => { console.warn('bomber flyover: no model', err); return null; });
    return loading;
  }

  function buffer(rel) {
    if (!buffers.has(rel)) buffers.set(rel, Promise.resolve(page.buffer?.(rel)).catch(() => null));
    return buffers.get(rel);
  }

  function listenerIn() {
    const L = page.listener?.();
    return L ? { ctx: L.context, input: L.getInput() } : null;
  }

  /** A looping voice that follows a point: source -> low-pass -> gain -> panner. */
  async function voice(rel, level0) {
    const io = listenerIn();
    const buf = await buffer(rel);
    if (!io || !buf || io.ctx.state === 'closed') return null;
    const { ctx, input } = io;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const base = rand(0.95, 1.05);
    src.playbackRate.value = base;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2000;
    const gain = ctx.createGain(); gain.gain.value = 0;
    // The page's one way to pan a placed voice (ds3d-pan.js): an amplitude
    // pan of a mono feed, never a head.
    const pan = configureDs3dPanner(ctx.createPanner());
    pan.distanceModel = 'inverse';
    pan.refDistance = FLYOVER.sound.ref; pan.rolloffFactor = FLYOVER.sound.rolloff; pan.maxDistance = 20000;
    src.connect(lp); lp.connect(gain); gain.connect(pan); pan.connect(input);
    src.start(0, Math.random() * buf.duration);
    return { ctx, src, lp, gain, pan, base, level: level0, rate: base, cut: 2000, g: 0 };
  }

  function stopVoice(v) {
    if (!v) return;
    try {
      const t = v.ctx.currentTime;
      v.gain.gain.cancelScheduledValues(t);
      v.gain.gain.setTargetAtTime(0, t, 0.3);
      v.src.stop(t + 1.5);
      v.src.onended = () => { for (const n of [v.src, v.lp, v.gain, v.pan]) { try { n.disconnect(); } catch {} } };
    } catch { /* already gone */ }
  }

  /** Place a voice at `p` moving at `vel`, faded by `fade` 0..1. */
  function placeVoice(v, p, vel, fade) {
    if (!v) return;
    const cam = page.camera.position;
    const now = v.ctx.currentTime;
    stepParam(v.pan.positionX, p.x, now, KRATE.move * 10);
    stepParam(v.pan.positionY, p.y, now, KRATE.move * 10);
    stepParam(v.pan.positionZ, p.z, now, KRATE.move * 10);
    const dx = cam.x - p.x, dy = cam.y - p.y, dz = cam.z - p.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    // Doppler: the drone high coming in, sinking as it passes.
    const closing = (vel.x * dx + vel.y * dy + vel.z * dz) / d;
    const rate = v.base * Math.min(1.18, Math.max(0.85, 343 / (343 - closing)));
    if (Math.abs(rate - v.rate) > 0.002) { v.src.playbackRate.setTargetAtTime(rate, now, 0.15); v.rate = rate; }
    // The air takes the highs off with distance.
    const cut = Math.max(450, 16000 * Math.exp(-d / 650));
    if (Math.abs(cut - v.cut) / v.cut > 0.04) { v.lp.frequency.setTargetAtTime(cut, now, 0.2); v.cut = cut; }
    const g = v.level * (page.master?.() ?? 1) * fade;
    if (Math.abs(g - v.g) > 0.005) { v.gain.gain.setTargetAtTime(g, now, 0.25); v.g = g; }
  }

  /** A one-shot through the listener, `at` [x,y,z] or null (not placed, `pan` -1..1). */
  async function oneShot(rel, { at = null, pan = 0, level: lv = 1, cutoff = 20000, rate = 1, delay = 0 } = {}) {
    const io = listenerIn();
    const buf = await buffer(rel);
    if (!io || !buf || io.ctx.state !== 'running') return;
    const { ctx, input } = io;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.playbackRate.value = rate;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff;
    const gain = ctx.createGain(); gain.gain.value = lv * (page.master?.() ?? 1);
    let out;
    if (at) {
      out = configureDs3dPanner(ctx.createPanner());
      out.distanceModel = 'inverse';
      out.refDistance = 60; out.rolloffFactor = 1; out.maxDistance = 20000;
      out.positionX.value = at[0]; out.positionY.value = at[1]; out.positionZ.value = at[2];
    } else {
      out = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
      if (out.pan) out.pan.value = pan;
    }
    src.connect(lp); lp.connect(gain); gain.connect(out); out.connect(input);
    src.onended = () => { for (const n of [src, lp, gain, out]) { try { n.disconnect(); } catch {} } };
    src.start(ctx.currentTime + delay);
  }

  /** A wave's course: a heading and a line near the camera. */
  function course() {
    const cam = page.camera.position;
    const heading = (FLYOVER.from + 180 + rand(-FLYOVER.spread, FLYOVER.spread)) * DEG;
    // Travel along `dir`: a bearing clockwise from north, north -Z, east +X.
    const dir = new THREE.Vector3(Math.sin(heading), 0, -Math.cos(heading));
    const right = new THREE.Vector3(-dir.z, 0, dir.x);
    const center = new THREE.Vector3(cam.x, 0, cam.z).addScaledVector(right, rand(-FLYOVER.pass, FLYOVER.pass));
    return { dir, right, center };
  }

  /** A formation: its path, its planes, their voices. `c` its wave's course,
   *  `across` its own offset from the course's line (m). */
  function launch(alt, c = course(), across = 0) {
    if (!meshes) return null;
    const { dir, right } = c;
    const passAt = c.center.clone().addScaledVector(right, across);
    const ground = page.groundAt?.(passAt.x, passAt.z);
    const floor = Number.isFinite(ground) ? ground : page.camera.position.y - 1.7;
    const y = floor + alt;
    const start = passAt.clone().addScaledVector(dir, -FLYOVER.reach);
    start.y = y;
    const speed = pick(FLYOVER.speed);
    const n = Math.round(pick(FLYOVER.planes));
    const W = FLYOVER.wingspan;
    const w = FLYOVER.wobble;
    const planes = [];
    for (let i = 0; i < Math.min(n, SLOTS.length); i++) {
      const [sx, sy, sz] = SLOTS[i];
      planes.push({
        x: (sx + rand(-0.25, 0.25)) * W, y: sy + rand(-3, 3), z: (sz + rand(-0.25, 0.25)) * W,
        bob: pick(w.bob), bobHz: pick(w.bobHz), roll: pick(w.roll) * DEG, rollHz: pick(w.rollHz),
        pitch: pick(w.pitch) * DEG, pitchHz: pick(w.pitchHz), yaw: pick(w.yaw) * DEG, yawHz: pick(w.yawHz),
        drift: pick(w.drift), driftHz: pick(w.driftHz),
        ph: Array.from({ length: 6 }, () => Math.random() * Math.PI * 2),
        pos: new THREE.Vector3(), voices: [],
      });
    }
    const f = {
      dir, right, start, speed, age: 0, life: (2 * FLYOVER.reach) / speed,
      yaw: Math.atan2(-dir.x, -dir.z), planes,
      vel: dir.clone().multiplyScalar(speed),
    };
    // An engine loop on the first few planes (a wave of five formations
    // would otherwise be some sixty loops), and the propellers' on the lead.
    planes.forEach((p, i) => {
      if (i < FLYOVER.engines) voice(FLYOVER.sound.run, FLYOVER.sound.gain).then(v => { if (v) { if (f.done) stopVoice(v); else p.voices.push(v); } });
      if (i === 0) voice(FLYOVER.sound.prop, FLYOVER.sound.propGain).then(v => { if (v) { if (f.done) stopVoice(v); else p.voices.push(v); } });
    });
    formations.push(f);
    stats.formations += 1;
    return f;
  }

  function startWave() {
    stats.waves += 1;
    carpets.push(pick(FLYOVER.city.carpet.after));
    const count = Math.round(pick(FLYOVER.formations));
    const alts = [];
    for (let i = 0; i < count; i++) {
      let a = pick(FLYOVER.altitude);
      for (let k = 0; k < 8 && alts.some(b => Math.abs(b - a) < FLYOVER.apart); k++) a = pick(FLYOVER.altitude);
      alts.push(a);
    }
    // One course for the wave; each formation off its line by its own share,
    // so they spread across the sky rather than stack in one column.
    const c = course();
    let at = clock;
    alts.forEach((alt, i) => {
      const across = count === 1 ? 0
        : -FLYOVER.across + (2 * FLYOVER.across * i) / (count - 1) + rand(-25, 25);
      if (i > 0) at += pick(FLYOVER.gap);
      pending.push({ at, alt, c, across });
    });
  }

  function poseFormations(dt) {
    BOMBER_FAR.value = page.camera?.far ?? 1e9;
    let k = 0;
    for (let fi = formations.length - 1; fi >= 0; fi--) {
      const f = formations[fi];
      f.age += dt;
      if (f.age >= f.life) {
        f.done = true;
        for (const p of f.planes) p.voices.forEach(stopVoice);
        formations.splice(fi, 1);
        continue;
      }
      const s = f.age * f.speed;
      const fade = Math.min(1, f.age / FLYOVER.sound.fade, (f.life - f.age) / FLYOVER.sound.fade);
      const t = f.age;
      for (const p of f.planes) {
        const TAU = Math.PI * 2;
        const bob = p.bob * (Math.sin(TAU * p.bobHz * t + p.ph[0]) + 0.35 * Math.sin(TAU * p.bobHz * 2.3 * t + p.ph[1]));
        const drift = p.drift * Math.sin(TAU * p.driftHz * t + p.ph[2]);
        p.pos.copy(f.start)
          .addScaledVector(f.dir, s - p.z)
          .addScaledVector(f.right, p.x + drift);
        p.pos.y += p.y + bob;
        // A wing dips a little into its own drift, and the nose follows the bob.
        const driftRate = p.drift * TAU * p.driftHz * Math.cos(TAU * p.driftHz * t + p.ph[2]);
        const roll = p.roll * Math.sin(TAU * p.rollHz * t + p.ph[3]) - driftRate * 0.04;
        const pitch = p.pitch * Math.sin(TAU * p.pitchHz * t + p.ph[4]);
        const yaw = f.yaw + p.yaw * Math.sin(TAU * p.yawHz * t + p.ph[5]);
        _e.set(pitch, yaw, roll, 'YXZ');
        _q.setFromEuler(_e);
        _m.compose(p.pos, _q, _s);
        if (k < FLYOVER.maxPlanes) for (const im of meshes) im.setMatrixAt(k, _m);
        k++;
        for (const v of p.voices) placeVoice(v, p.pos, f.vel, fade);
      }
    }
    const count = Math.min(k, FLYOVER.maxPlanes);
    for (const im of meshes) {
      im.count = count;
      im.instanceMatrix.needsUpdate = true;
    }
  }

  function flakTick(dt) {
    const cam = page.camera.position;
    const F = FLYOVER.flak;
    const near = formations.filter(f => f.planes.some(p => Math.hypot(p.pos.x - cam.x, p.pos.z - cam.z) < F.within));
    // Bursts already fired, waiting their stagger.
    for (let i = queued.length - 1; i >= 0; i--) {
      queued[i].in -= dt;
      if (queued[i].in <= 0) { burst(queued[i].at); queued.splice(i, 1); }
    }
    if (!near.length) return;
    flakIn -= dt;
    if (flakIn > 0) return;
    flakIn = pick(F.every);
    // One battery's salvo at one formation, aimed at its lead's course.
    const f = near[(Math.random() * near.length) | 0];
    const lead = f.planes[0].pos;
    const n = Math.round(pick(F.salvo));
    for (let i = 0; i < n; i++) {
      const ahead = pick(F.ahead), beside = pick(F.beside), up = pick(F.height);
      const at = [
        lead.x + f.dir.x * ahead + f.right.x * beside,
        lead.y + up,
        lead.z + f.dir.z * ahead + f.right.z * beside,
      ];
      queued.push({ at, in: pick(F.stagger) });
    }
  }

  /** One shell bursting at `at`: the game's flash and fireball, a black
   *  cloud that hangs, and its bang late by the distance. */
  function burst(at) {
    const F = FLYOVER.flak;
    page.effect?.(F.effect, at);
    page.smoke?.()?.flak?.(at);
    const cam = page.camera.position;
    const d = Math.hypot(at[0] - cam.x, at[1] - cam.y, at[2] - cam.z);
    const delay = d / 343;
    const cutoff = Math.max(500, 15000 * Math.exp(-d / 450));
    // The script's own sound (shellimpact2, pitch 0.5), and the far crack.
    oneShot(F.sound, { at, level: F.gain, rate: rand(0.45, 0.55), delay, cutoff });
    if (d > 180) oneShot(F.far, { at, level: F.farGain, rate: rand(0.85, 1.05), delay, cutoff });
    stats.flak += 1;
  }

  /** Which side a far sound comes from: the front's half the time. */
  function farPan() {
    if (Math.random() < FLYOVER.rumble.front) return rand(0.35, 1) * frontSide;
    return rand(-0.9, 0.9);
  }

  function boom(spec, files, pan, delay) {
    oneShot(files[(Math.random() * files.length) | 0], {
      pan: Math.max(-1, Math.min(1, pan)), level: pick(spec.gain),
      cutoff: pick(spec.cutoff), rate: pick(spec.rate ?? FLYOVER.rumble.rate), delay,
    });
    stats.rumbles += 1;
  }

  function rumbleTick(dt) {
    const R = FLYOVER.rumble, C = FLYOVER.city;
    // The single far blasts and their salvos.
    rumbleIn -= dt;
    if (rumbleIn <= 0) {
      rumbleIn = pick(R.every);
      const shots = Math.random() < R.salvo ? 2 + ((Math.random() * 4) | 0) : 1;
      const pan = farPan();
      let delay = 0;
      for (let i = 0; i < shots; i++) {
        boom(R, R.files, pan + rand(-0.15, 0.15), delay);
        delay += rand(0.25, 1.2);
      }
    }
    // An artillery barrage.
    barrageIn -= dt;
    if (barrageIn <= 0) {
      barrageIn = pick(C.barrage.every);
      const n = Math.round(pick(C.barrage.shells)), over = pick(C.barrage.over), pan = farPan();
      for (let i = 0; i < n; i++) boom(C.barrage, R.files, pan + rand(-0.25, 0.25), Math.random() * over);
      stats.barrages += 1;
    }
    // A shell coming in, then its burst (nearer, brighter).
    incomingIn -= dt;
    if (incomingIn <= 0) {
      const I = C.incoming;
      incomingIn = pick(I.every);
      const pan = rand(-0.7, 0.7);
      oneShot(I.whine, { pan, level: I.whineGain, cutoff: 6000, rate: rand(0.92, 1.05) });
      boom(I, R.files.slice(0, 4), pan, pick(I.after));
      stats.incoming += 1;
    }
    // Guns in other streets.
    gunsIn -= dt;
    if (gunsIn <= 0) {
      const G = C.guns;
      gunsIn = pick(G.every);
      boom(G, G.files, farPan(), 0);
    }
    // Each wave's bombs, rolling along the horizon after it has gone over.
    for (let i = carpets.length - 1; i >= 0; i--) {
      carpets[i] -= dt;
      if (carpets[i] > 0) continue;
      carpets.splice(i, 1);
      const B = C.carpet;
      const n = Math.round(pick(B.bombs)), over = pick(B.over);
      const from = rand(-0.9, 0.9), to = Math.max(-1, Math.min(1, from + rand(-0.9, 0.9)));
      for (let k = 0; k < n; k++) {
        const t = k / Math.max(1, n - 1);
        boom(B, R.files, from + (to - from) * t + rand(-0.08, 0.08), t * over + rand(0, 0.25));
      }
      stats.carpets += 1;
    }
  }

  function clear() {
    for (const f of formations) { f.done = true; for (const p of f.planes) p.voices.forEach(stopVoice); }
    formations.length = 0;
    pending.length = 0;
    queued.length = 0;
    carpets.length = 0;
    frontSide = Math.random() < 0.5 ? -1 : 1;
    if (meshes) for (const im of meshes) { im.count = 0; im.removeFromParent(); }
  }

  return {
    tick(dt) {
      if (!page.scene || !page.camera || !(dt > 0)) return;
      const name = page.levelName?.() ?? '';
      if (name !== level) {
        level = name;
        clear();
        on = param === '1' || (param !== '0' && FLYOVER.levels.test(name));
        clock = 0; nextWave = null;
      }
      if (!on || !page.active?.()) return;
      if (!meshes) { load(); return; }
      for (const im of meshes) if (im.parent !== page.scene) page.scene.add(im);
      dt = Math.min(dt, 0.1);
      clock += dt;
      nextWave ??= clock + pick(FLYOVER.first);
      if (clock >= nextWave) { startWave(); nextWave = clock + pick(FLYOVER.every); }
      for (let i = pending.length - 1; i >= 0; i--) {
        if (clock >= pending[i].at) { const w = pending[i]; launch(w.alt, w.c, w.across); pending.splice(i, 1); }
      }
      poseFormations(dt);
      flakTick(dt);
      rumbleTick(dt);
    },
    /** A wave now (a check, `?shots`). */
    launchNow(alt = null) {
      if (!meshes) return false;
      if (alt == null) startWave(); else launch(alt);
      return true;
    },
    get stats() {
      return {
        ...stats, on, loaded: !!meshes, draws: meshes?.length ?? 0,
        flying: formations.map(f => ({ planes: f.planes.length, voices: f.planes.reduce((n, p) => n + p.voices.length, 0),
          rates: f.planes.flatMap(p => p.voices.map(v => +v.rate.toFixed(3))).slice(0, 3), age: +f.age.toFixed(1), life: +f.life.toFixed(1), y: +f.start.y.toFixed(0), lead: f.planes[0]?.pos.toArray().map(v => +v.toFixed(0)) })),
        nextWaveIn: nextWave == null ? null : +(nextWave - clock).toFixed(1),
      };
    },
  };
}
