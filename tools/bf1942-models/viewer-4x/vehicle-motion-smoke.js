// Local mod: dust behind rolling wheels and tracks, exhaust from a running
// ground vehicle, and a black cough when an engine starts (the owner,
// 2026-11-13: "add a bit of smoke behind tires, brown smoke, very
// transparent, should simulate dust etc, also add some exhaustion smoke,
// which is blacker, from exhaustion pipes of ground vehicles. Maybe even add
// black smoke on aircrafts on startup").
//
// Where the dust comes from is the game's own: every hull's physics parts
// carry its wheel-dust bundles (`e_wdustPanz` / `e_wdustPanzL` on a tank's
// track wheels, `e_wdustWheelF` / `FL` on a car's, `e_wdustPlane` on a
// plane's gear, `e_wdirtWheel`), and the level bake keeps them as
// `EffectBundle` nodes. Their emitters are not in the effects library, so
// the page's own smoke (`battle-smoke.js` `trail`) stands in, at those nodes,
// while the hull rolls over dry ground. Retail's `addWorkOnMaterial` list
// (terrain materials 1 to 15) is not read: here any ground above the sea
// raises it.
//
// No vanilla hull names an exhaust pipe, so a ground vehicle's is placed at
// the back of its own box, low, a little to one side. An aircraft gets only
// the cough at its propellers (or its nose) when its engine starts.

import * as THREE from './vendor/three.module.js';
import { SMOKE } from './battle-smoke.js';

export const MOTION_SMOKE = {
  on: true,
  /** Dust starts at this ground speed, m/s. */
  minSpeed: 1.5,
  /** A dust point higher than this over the ground makes none (m). */
  maxHeight: 1.6,
  /** Nothing farther than this from the camera is looked at (m). */
  range: 180,
};

/** Local mod (features/plane-wingtip-vapour): spray off the sea under a low,
 *  fast aircraft (`SMOKE.seaSpray`). None above `maxHeight` m over the water,
 *  all of it at `fullHeight`; none under `minSpeed` m/s, all at `fullSpeed`.
 *  `?seaspray=0` takes it away. */
export const SEA_SPRAY = {
  on: typeof location === 'undefined' || new URLSearchParams(location.search).get('seaspray') !== '0',
  maxHeight: 14, fullHeight: 3, minSpeed: 25, fullSpeed: 70,
};
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const DUST_NODE = /^e_wd(ust|irt)/i;
const PROP_NODE = /propeller/i;

export function createMotionSmoke(page) {
  // node -> { last: Vector3, dust: Object3D[], props: Object3D[], pipe: Vector3|null, kind, running }
  const hulls = new WeakMap();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _v = new THREE.Vector3();
  const _back = new THREE.Vector3();

  function survey(node) {
    const dust = [], props = [];
    node.traverse(o => {
      // One per wheel: a track wheel carries both sides' bundles.
      if (o.userData?.templateKind === 'EffectBundle' && DUST_NODE.test(o.name)) {
        if (!dust.some(d => d.parent === o.parent)) dust.push(o);
      }
      else if (PROP_NODE.test(o.name) && !/static/i.test(o.name)) props.push(o);
    });
    // The pipe: the back of the hull's box in its own frame (forward is -Z,
    // `wheeled-vehicle.js` `vf = -vBody.z`), 40 % up, a quarter to the right.
    let pipe = null;
    node.updateWorldMatrix(true, true);
    const inv = node.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    node.traverse(o => {
      if (!o.isMesh || !o.geometry || o.userData?.templateKind === 'EffectBundle') return;
      o.geometry.boundingBox ?? o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      box.union(b);
    });
    let span = 0, tail = 0;
    if (!box.isEmpty()) {
      const size = box.getSize(new THREE.Vector3());
      pipe = new THREE.Vector3(box.min.x + size.x * 0.72, box.min.y + size.y * 0.4, box.max.z);
      span = size.x; tail = box.max.z;
    }
    return { last: null, dust, props, pipe, span, tail, running: false };
  }

  function kindOf(node) {
    const inst = page.vehicles?.instanceOf?.(node);
    return inst?.rootKind ?? page.vehicles?.lastFlightOf?.(node)?.kind ?? null;
  }

  function engineRuns(node) {
    const inst = page.vehicles?.instanceOf?.(node);
    if (!inst?.driver) return false;
    return inst.drive?.engineRunning ?? true;
  }

  function tick(dt) {
    const smoke = page.smoke?.();
    const visuals = page.damageVisuals;
    if (!MOTION_SMOKE.on || !smoke || !visuals || !(dt > 0)) return;
    const cam = page.camera?.position;
    const collider = page.world?.collider;
    const sea = collider?.waterLevel ?? -Infinity;
    const range2 = MOTION_SMOKE.range ** 2;
    for (const visual of visuals.values()) {
      const node = visual?.node;
      if (!node || visual.wrecked || !node.visible || node.userData?.padAbsent) continue;
      node.getWorldPosition(_p);
      if (cam && _p.distanceToSquared(cam) > range2) { const h = hulls.get(node); if (h) h.last = null; continue; }
      let h = hulls.get(node);
      if (!h) { h = survey(node); hulls.set(node, h); }
      // Local mod: a hull just come into range (or surveyed for the first
      // time) takes its engine's state as it finds it. A plane already flying
      // in had no state, read as "just started", and coughed its engine-start
      // smoke in mid-air (the owner, 2026-11-29: "when you get close to a
      // flying aircraft in the sky, there's a puff of smoke behind them").
      if (!h.last) { h.last = _p.clone(); h.running = engineRuns(node); continue; }
      _v.subVectors(_p, h.last).divideScalar(dt);
      h.last.copy(_p);
      // A teleport or a respawn is not motion.
      if (_v.lengthSq() > 120 * 120) continue;
      const kind = kindOf(node);
      const running = engineRuns(node);
      const ground = Math.hypot(_v.x, _v.z);
      node.getWorldQuaternion(_q);

      // The engine catching: a black cough at the propellers, else the pipe.
      // A plane's engine catches on the ground: one moving at flying speed (a
      // new crew in a coasting plane) does not cough.
      if (running && !h.running && !(kind === 'air' && _v.length() > 25)) {
        const at = [];
        if (kind === 'air') {
          for (const prop of h.props.slice(0, 4)) at.push(prop.getWorldPosition(new THREE.Vector3()));
          if (!at.length) at.push(_p.clone().add(new THREE.Vector3(0, 0.5, -2).applyQuaternion(_q)));
        } else if ((kind === 'ground' || kind === 'tank') && h.pipe) {
          at.push(h.pipe.clone().applyMatrix4(node.matrixWorld));
        }
        _back.set(0, 0, 1).applyQuaternion(_q);
        for (const a of at) smoke.startup(a.toArray(), _back.toArray());
      }
      h.running = running;

      // Exhaust, on the land drives.
      if (running && (kind === 'ground' || kind === 'tank') && h.pipe) {
        const at = h.pipe.clone().applyMatrix4(node.matrixWorld);
        _back.set(0, 0.15, 1).applyQuaternion(_q).multiplyScalar(0.8);
        const throttle = Math.min(1, ground / 10);
        const [idle, full] = SMOKE.exhaust.rate;
        smoke.trail(at.toArray(), SMOKE.exhaust, idle + (full - idle) * throttle, dt, _back.toArray());
      }

      // Spray whipped off the sea by a plane flying low over it: across its span, under its tail, carried a little
      // after it and lifted, so it streams out behind as a white mist.
      if (kind === 'air' && SEA_SPRAY.on && Number.isFinite(sea)) {
        const speed = _v.length();
        const k = smoothstep(SEA_SPRAY.maxHeight, SEA_SPRAY.fullHeight, _p.y - sea)
          * smoothstep(SEA_SPRAY.minSpeed, SEA_SPRAY.fullSpeed, speed);
        const bed = collider?.heightfield?.height?.(_p.x, _p.z);
        if (k > 0.01 && !(bed > sea - 0.5)) {
          const spec = SMOKE.seaSpray;
          const vel = [_v.x * 0.3, 1.1 + 0.8 * k, _v.z * 0.3];
          const half = Math.max(1, h.span * 0.35);
          // Scattered across the span and a few metres along, so it streams as a sheet, not as a row of puffs.
          for (let i = 0; i < 4; i++) {
            _back.set((Math.random() * 2 - 1) * half, 0, h.tail + Math.random() * 4).applyQuaternion(_q).add(_p);
            smoke.trail([_back.x, sea + 0.2, _back.z], spec, spec.rate * k / 4, dt, vel, 0.6 + 0.7 * k, 0.35 + 0.65 * k);
          }
        }
      }

      // Dust off the wheels.
      if (ground < MOTION_SMOKE.minSpeed || !h.dust.length || kind === 'ship') continue;
      const spec = SMOKE.wheel;
      const k = Math.min(1, ground / spec.fullSpeed);
      for (const point of h.dust) {
        point.getWorldPosition(_back);
        const floor = collider?.surfaceHeight?.(_back.x, _back.z);
        if (floor == null || !(floor > sea)) continue;
        if (_back.y - floor > MOTION_SMOKE.maxHeight) continue;
        // Kicked up behind, slower than the hull, settling.
        const vel = [_v.x * 0.25, 0.3, _v.z * 0.25];
        smoke.trail([_back.x, floor + 0.2, _back.z], spec, spec.rate * k, dt, vel, 0.6 + 0.6 * k, 0.5 + 0.5 * k);
      }
    }
  }

  return { tick };
}
