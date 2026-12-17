// Local mod: a living pilot's head in the cockpit (the owner, 2026-11-13:
// "dynamic camera inside cockpits, turning should move your head, shooting
// should vibrate the camera slightly, high G turns do the blur and darkened
// corners like when aiming down the sight of guns").
//
// Retail's cockpit eye is the seat's Camera node, fixed to the hull. Here, on
// the drawn view alone (applied before the draw and undone after it, like
// `blast-shake.js`, so it never reaches the aim):
//
// - the head leads the turn: it looks a little into the yaw and the pitch the
//   plane is turning through, eased, so a hard bank and pull reads from the
//   seat;
// - the guns shake it: each round the seat's own guns fire adds a jolt that
//   dies in about a tenth of a second;
// - the load: the pilot's G (the force he feels along the plane's up axis, in
//   g) past `gOnset` greys and blurs the edges of the screen (`post-fx.js`
//   `gTunnel`: a wide, grainy, wandering rim, not a ring), closing in to
//   `gFull`; a push under `gNegative` does the same, less. It closes in over
//   `gIn` and clears over `gOut`, twice as long, as a body takes it;
// - the roll lags: the head is a weight on a neck, so a roll on the ailerons
//   carries it round late, by more the harder the roll (`rollLag`, made
//   progressive by `rollProgressive` and softly capped at `maxRollLagDeg`),
//   and when the roll stops it swings back past level a little and settles
//   (a damped spring, `neckHz`, `neckDamping`);
// - the load presses him: past 1 g the head sinks toward the chest and tips
//   down a touch, under 1 g it floats up (`gSink*`);
// - a skid sways him: the sideways force a yaw on the rudder makes pushes the
//   head across the cockpit and tilts it (`sway*`), through the same spring;
// - a hard pull buffets: past `gOnset` a low shudder grows with the load
//   (`buffet*`).
// The owner, 2026-11-14: "if I rotate the plane (using my ailerons), the
// head kinda delays a bit ... if you turn hard you'll have stronger delay".
//
// The same day: "when you turn a bit with a bit of help with the rudder too,
// the camera shakes too much for no reason ... it's only in cockpit view".
// The loads were read from the velocity's change between DRAWN frames, but the
// flight steps at 30 Hz: three frames in four saw no change and the fourth all
// of it, so the felt g and the skid's sideways force ran a 30 Hz sawtooth
// (0.36..0.60 g in a gentle rudder turn at 50 m/s) and the skid's tilt, put on
// straight from it, flicked the view 0.6 degrees thirty times a second. They
// are read once a tick now (when the velocity changes, over the time since the
// last change), held between ticks and eased every frame. The skid's sway is
// half what it was. And only the cockpit view moves the head: the nose cam (C,
// no cockpit drawn) keeps the guns' shake alone ("It can shake when you shoot
// tho, that's very cool").

import * as THREE from './vendor/three.module.js';
import { gameNow } from './game-clock.js';

export const COCKPIT_MOTION = {
  on: true,
  /** The head's lead, seconds of the turn rate, and its cap (degrees). */
  leadYaw: 0.14, leadPitch: 0.08, maxLeadDeg: 9,
  /** How quickly the head follows, 1/s. */
  headRate: 4,
  /** A round's jolt, degrees, and how fast it dies, 1/s. */
  fireJoltDeg: 0.18, fireCeilingDeg: 0.7, fireDecay: 14,
  /** The pilot's load, g: greying starts, and is whole. */
  gOnset: 4.5, gFull: 8, gNegative: -2.5,
  /** Seconds for the grey to close in, and to clear: clearing takes twice
   *  as long (the owner, 2026-11-14; it was 0.6 and 1.2). */
  gIn: 1.6, gOut: 3.2,
  /** The roll lag: seconds of the roll rate the head trails by, growing by
   *  `rollProgressive` per rad/s of roll, softly capped (degrees). */
  rollLag: 0.1, rollProgressive: 0.3, maxRollLagDeg: 15,
  /** The neck's spring: its frequency (Hz) and damping ratio (under 1
   *  swings past and settles). */
  neckHz: 1.4, neckDamping: 0.5,
  /** The load on the head: metres it sinks and degrees it tips down per g
   *  over 1, and their caps. */
  gSinkPerG: 0.012, gSinkMax: 0.07, gTipPerG: 0.45, gTipMaxDeg: 3.5,
  /** A skid: metres and degrees of sway per g of sideways force, capped. */
  swayPerG: 0.03, swayMax: 0.06, swayRollPerG: 3, swayRollMaxDeg: 4,
  /** The buffet past `gOnset`: degrees at `gFull`, and its frequency (Hz). */
  buffetDeg: 0.25, buffetHz: 13,
};

export function createCockpitMotion(page) {
  const lead = new THREE.Vector2();      // yaw, pitch, radians
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const q = new THREE.Quaternion();
  const qi = new THREE.Quaternion();
  const _w = new THREE.Vector3();
  const _f = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  const lastVel = new THREE.Vector3();
  let haveVel = false;
  // The loads as the last physics tick left them (held between ticks), and
  // when the velocity last changed.
  let gHeld = 1, latHeld = 0, changedAt = 0;
  let jolt = 0, phase = 0, shots = 0;
  let gLoad = 0, gSmooth = 1;
  // The neck's springs: roll (radians), sideways shift (m), sink (m), each
  // with its rate.
  const neck = { roll: 0, rollV: 0, side: 0, sideV: 0, sink: 0, sinkV: 0 };
  let latSmooth = 0;
  let last = gameNow() / 1000;
  const _pos = new THREE.Vector3();
  const _off = new THREE.Vector3();

  function reset() {
    lead.set(0, 0); jolt = 0; haveVel = false; gLoad = 0; gSmooth = 1; gHeld = 1; latHeld = 0;
    neck.roll = neck.rollV = neck.side = neck.sideV = neck.sink = neck.sinkV = 0;
    latSmooth = 0;
  }

  /** One damped spring toward `want`, stepped finely enough to stay stable. */
  function spring(key, want, dt, c) {
    const w = 2 * Math.PI * c.neckHz;
    const k = w * w, d = 2 * c.neckDamping * w;
    const vKey = key + 'V';
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      neck[vKey] += (k * (want - neck[key]) - d * neck[vKey]) * h;
      neck[key] += neck[vKey] * h;
    }
  }

  /** The seat's guns' fired rounds, summed: its `{ driven, manned }` lists
   *  (`vehicle-instance.js` `groupsOf`). */
  function roundsFired() {
    const groups = page.occupancy?.groups;
    let n = 0;
    for (const list of [groups?.driven, groups?.manned]) {
      if (!Array.isArray(list)) continue;
      for (const g of list) n += g?.shots ?? 0;
    }
    return n;
  }

  return {
    /** The pilot's grey-out, 0..1, for the post chain. */
    get load() { return gLoad; },
    /** For the tests: the head's lead (radians), the felt g and the jolt. */
    get state() {
      return { yaw: lead.x, pitch: lead.y, g: gSmooth, jolt,
        roll: neck.roll, side: neck.side, sink: neck.sink, lateralG: latSmooth };
    },
    /** Turn the drawn `camera`; returns the undo, or null when not in a cockpit. */
    view(camera) {
      const now = gameNow() / 1000;
      const dt = Math.min(0.1, Math.max(0, now - last));
      last = now;
      const plane = page.aircraft;
      const view = page.seatView;
      const inside = COCKPIT_MOTION.on && plane && view?.inside && !page.dead;
      if (!inside) { reset(); shots = plane ? roundsFired() : 0; return null; }
      const s = plane.state;
      const c = COCKPIT_MOTION;

      // The plane's own axes.
      plane.node?.getWorldQuaternion?.(q) ?? q.copy(s.orientation);
      _fwd.set(0, 0, -1).applyQuaternion(q);
      _up.set(0, 1, 0).applyQuaternion(q);
      _right.set(1, 0, 0).applyQuaternion(q);

      // The head leads the turn: the spin about the plane's up is the yaw it
      // turns through, about its right the pitch.
      _w.copy(s.angularVelocity ?? _w.set(0, 0, 0));
      const yawRate = _w.dot(_up), pitchRate = _w.dot(_right);
      const cap = THREE.MathUtils.degToRad(c.maxLeadDeg);
      const wantYaw = THREE.MathUtils.clamp(yawRate * c.leadYaw, -cap, cap);
      const wantPitch = THREE.MathUtils.clamp(pitchRate * c.leadPitch, -cap * 0.6, cap * 0.6);
      const k = 1 - Math.exp(-c.headRate * dt);
      lead.x += (wantYaw - lead.x) * k;
      lead.y += (wantPitch - lead.y) * k;

      // The guns.
      const fired = roundsFired();
      if (fired > shots) jolt = Math.min(THREE.MathUtils.degToRad(c.fireCeilingDeg),
        jolt + THREE.MathUtils.degToRad(c.fireJoltDeg) * (fired - shots));
      shots = fired;
      jolt *= Math.exp(-c.fireDecay * dt);
      phase += dt;

      // The load: the specific force along his up, in g. Read once a physics
      // tick: the velocity changes only on a tick, so the change is divided
      // by the time since the last one, not by this frame's.
      if (!haveVel) {
        lastVel.copy(s.velocity);
        changedAt = now;
        haveVel = true;
      } else if (lastVel.distanceToSquared(s.velocity) > 1e-12) {
        const span = THREE.MathUtils.clamp(now - changedAt, 1 / 240, 0.1);
        _f.subVectors(s.velocity, lastVel).divideScalar(span);
        _f.y += 9.81;
        // Held to what a body can take: a teleport, a respawn or a crash is
        // one tick's jump in velocity, and read as a force it was tens of g.
        gHeld = s.grounded ? 1 : THREE.MathUtils.clamp(_f.dot(_up) / 9.81, -4, 12);
        latHeld = s.grounded ? 0 : THREE.MathUtils.clamp(_f.dot(_right) / 9.81, -3, 3);
        lastVel.copy(s.velocity);
        changedAt = now;
      } else if (now - changedAt > 0.25) {
        // Standing still, or the flight paused: no force but the floor's.
        gHeld = 1; latHeld = 0;
      }
      if (dt > 0) {
        // A body feels the mean.
        gSmooth += (gHeld - gSmooth) * (1 - Math.exp(-6 * dt));
        latSmooth += (latHeld - latSmooth) * (1 - Math.exp(-6 * dt));
      }
      const over = gSmooth >= c.gOnset ? (gSmooth - c.gOnset) / (c.gFull - c.gOnset)
        : gSmooth <= c.gNegative ? 0.6 * (c.gNegative - gSmooth) / 3 : 0;
      const want = Math.max(0, Math.min(1, over));
      const rate = want > gLoad ? 1 / c.gIn : 1 / c.gOut;
      gLoad += Math.sign(want - gLoad) * Math.min(Math.abs(want - gLoad), rate * dt);

      // The roll lag. The plane turning about its nose at `rollRate` turns
      // the seat's camera with it; the head trails by a share of that, given
      // back about the camera's own +Z (its nose is -Z). Harder rolls trail
      // by more than in proportion, up to a soft cap.
      const rollRate = _w.dot(_fwd);
      const rollCap = THREE.MathUtils.degToRad(c.maxRollLagDeg);
      const trail = rollRate * c.rollLag * (1 + c.rollProgressive * Math.abs(rollRate));
      spring('roll', rollCap * Math.tanh(trail / rollCap), dt, c);
      // A skid's sideways force pushes the head the other way across the
      // cockpit, and tilts it with the push.
      const swayG = THREE.MathUtils.clamp(latSmooth, -2, 2);
      spring('side', THREE.MathUtils.clamp(-swayG * c.swayPerG, -c.swayMax, c.swayMax), dt, c);
      // The load presses the head down (or lets it float under 1 g).
      const extraG = THREE.MathUtils.clamp(gSmooth - 1, -3, 9);
      spring('sink', THREE.MathUtils.clamp(extraG * c.gSinkPerG, -c.gSinkMax * 0.5, c.gSinkMax), dt, c);
      const tip = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(extraG * c.gTipPerG, -c.gTipMaxDeg * 0.5, c.gTipMaxDeg));
      const swayRoll = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(swayG * c.swayRollPerG, -c.swayRollMaxDeg, c.swayRollMaxDeg));
      // The buffet of a hard pull.
      const pull = THREE.MathUtils.clamp((gSmooth - c.gOnset) / (c.gFull - c.gOnset), 0, 1);
      const buffet = THREE.MathUtils.degToRad(c.buffetDeg) * pull;
      const bt = phase * c.buffetHz * 2 * Math.PI;

      const t = phase;
      // The nose cam (C): no cockpit drawn, no head in it; the guns alone.
      if (view.mode !== 'cockpit') {
        euler.set(jolt * (0.7 * Math.sin(t * 71) + 0.3 * Math.sin(t * 113 + 1.1)),
          jolt * 0.6 * Math.sin(t * 89 + 0.4), jolt * 0.4 * Math.sin(t * 97 + 2.0));
        if (Math.abs(euler.x) + Math.abs(euler.y) + Math.abs(euler.z) < 1e-5) return null;
        q.setFromEuler(euler);
        _pos.copy(camera.position);
        camera.quaternion.multiply(q);
        camera.updateMatrixWorld();
        return () => {
          camera.quaternion.multiply(qi.copy(q).invert());
          camera.position.copy(_pos);
          camera.updateMatrixWorld();
        };
      }
      euler.set(
        lead.y - tip + jolt * (0.7 * Math.sin(t * 71) + 0.3 * Math.sin(t * 113 + 1.1))
          + buffet * (0.6 * Math.sin(bt) + 0.4 * Math.sin(bt * 1.73 + 0.8)),
        lead.x + jolt * 0.6 * Math.sin(t * 89 + 0.4) + buffet * 0.5 * Math.sin(bt * 1.31 + 2.2),
        neck.roll + swayRoll * 0.5 + jolt * 0.4 * Math.sin(t * 97 + 2.0)
          + buffet * 0.4 * Math.sin(bt * 0.87 + 1.5));
      // The head's shift, in the camera's own frame: across, and down.
      _off.set(neck.side, -neck.sink, 0);
      const moved = _off.lengthSq() > 1e-8;
      if (Math.abs(euler.x) + Math.abs(euler.y) + Math.abs(euler.z) < 1e-5 && !moved) return null;
      q.setFromEuler(euler);
      _pos.copy(camera.position);
      if (moved) camera.position.add(_off.applyQuaternion(camera.quaternion));
      camera.quaternion.multiply(q);
      camera.updateMatrixWorld();
      return () => {
        camera.quaternion.multiply(qi.copy(q).invert());
        camera.position.copy(_pos);
        camera.updateMatrixWorld();
      };
    },
  };
}
