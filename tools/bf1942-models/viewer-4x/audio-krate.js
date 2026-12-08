// Local mod: the panners placed a block at a time, not a sample at a time
// (features/battle-audio, play test 4).
//
// "In the thick of it, it cuts out and back all the time." Measured on the
// play page in a crowd of 12..22 bots with the output on the real device at
// zero gain: the audio thread missed 37 blocks a minute (about 200 ms of
// sound), 20 with this mod's own audio environment off altogether. The cost
// was the panners. three.js moves the listener every frame with a one-frame
// `linearRampToValueAtTime` on its position and orientation, and every
// `PositionalAudio` the same way, as `engine-audio.js` moved its gunshot and
// engine panners. A parameter under a ramp is sample-accurate, so Chrome's
// panner works out its distance, azimuth and gains for every one of 48,000
// samples a second instead of once per 128-sample block, and a listener under
// a ramp puts every panner on the page in that mode. Forty to seventy voices
// at once in a fight (measured) was more than the audio thread had.
//
// Here the listener and three's positional sounds write their place with
// `setValueAtTime` once a frame, and only when it has moved (2 cm) or turned
// (about 0.1 deg): a step per frame, which keeps the panners on the block
// path. The gain change per step is a fraction of a dB at 60 frames a
// second. `?audiokrate=0` puts the ramps back (an A/B).

export const KRATE = {
  /** Metres a place must move, and the change of a unit vector's
   *  component a facing must make, to be written. */
  move: 0.02, turn: 0.002,
};

export const KRATE_ON = typeof location === 'undefined'
  || new URLSearchParams(location.search).get('audiokrate') !== '0';

/**
 * Local mod (play test 5): the page's audio context, made with room in its
 * output buffer. "It did take 5-10 minutes for the audio to first start
 * cutting, then it starting cutting a lot after the first time." The context
 * three.js makes asks for `interactive` latency, which Chrome gives as the
 * smallest buffer the device takes: 5.3 ms (256 frames at 48 kHz) on the
 * owner's Mac. The audio thread then has to finish every block within
 * 5.3 ms of the last, and a game drawing at 120 fps on the same cores (the
 * machine warming over a long session, a garbage collection, a burst of
 * shots) only has to hold it up once for a block to go missing. A 20 ms hint
 * gives 21.3 ms (measured), four times the slack, for 16 ms more between a
 * shot and its sound, under a frame at 60 fps. `?audiolatency=<s>` sets it
 * (`interactive` is retail's three.js default, for an A/B).
 *
 * 2026-11-23, the owner: the harsh digital bursts ("glitchy farts, super
 * loud") still came back now and then, after the match had grown more sound
 * (distant fire, the bombers, the 1.6 content). A missed block replays or
 * garbles the last one at full level. The hint is 40 ms now (about 43 ms,
 * 2048 frames at 48 kHz: twice the slack again, 21 ms more latency).
 */
export const AUDIO_LATENCY = (() => {
  const raw = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('audiolatency');
  if (raw === 'interactive' || raw === 'balanced' || raw === 'playback') return raw;
  const n = Number(raw);
  return raw !== null && Number.isFinite(n) && n > 0 ? n : 0.04;
})();

/** three.js's audio context made with `AUDIO_LATENCY` (once, before anything
 *  asks three for one: it makes its own with the default on first use). */
export function installAudioContext(THREE) {
  if (THREE.AudioContext.__latencySet || typeof window === 'undefined') return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  try {
    THREE.AudioContext.setContext(new Ctx({ latencyHint: AUDIO_LATENCY }));
    THREE.AudioContext.__latencySet = true;
  } catch { /* three makes its own */ }
}

/** Write `value` to `param` now, if it moved past `eps` since the last write. */
export function stepParam(param, value, now, eps) {
  if (!Number.isFinite(value)) return;
  const last = param.__krateLast;
  if (last !== undefined && Math.abs(last - value) < eps) return;
  if (last === undefined) param.cancelScheduledValues?.(0);
  param.setValueAtTime(value, now);
  param.__krateLast = value;
}

/** Patch three's listener and positional audio (once). */
export function installKRatePanning(THREE) {
  if (!KRATE_ON || THREE.AudioListener.prototype.__krate) return;
  const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scale = new THREE.Vector3();
  const dir = new THREE.Vector3();

  THREE.AudioListener.prototype.updateMatrixWorld = function (force) {
    THREE.Object3D.prototype.updateMatrixWorld.call(this, force);
    const listener = this.context.listener;
    this.timeDelta = this._clock.getDelta();
    this.matrixWorld.decompose(pos, quat, scale);
    dir.set(0, 0, -1).applyQuaternion(quat);
    if (listener.positionX) {
      const now = this.context.currentTime;
      stepParam(listener.positionX, pos.x, now, KRATE.move);
      stepParam(listener.positionY, pos.y, now, KRATE.move);
      stepParam(listener.positionZ, pos.z, now, KRATE.move);
      stepParam(listener.forwardX, dir.x, now, KRATE.turn);
      stepParam(listener.forwardY, dir.y, now, KRATE.turn);
      stepParam(listener.forwardZ, dir.z, now, KRATE.turn);
      stepParam(listener.upX, this.up.x, now, KRATE.turn);
      stepParam(listener.upY, this.up.y, now, KRATE.turn);
      stepParam(listener.upZ, this.up.z, now, KRATE.turn);
    } else {
      listener.setPosition(pos.x, pos.y, pos.z);
      listener.setOrientation(dir.x, dir.y, dir.z, this.up.x, this.up.y, this.up.z);
    }
  };
  THREE.AudioListener.prototype.__krate = true;

  THREE.PositionalAudio.prototype.updateMatrixWorld = function (force) {
    THREE.Object3D.prototype.updateMatrixWorld.call(this, force);
    if (this.hasPlaybackControl === true && this.isPlaying === false) return;
    this.matrixWorld.decompose(pos, quat, scale);
    dir.set(0, 0, 1).applyQuaternion(quat);
    const p = this.panner;
    if (p.positionX) {
      const now = this.context.currentTime;
      stepParam(p.positionX, pos.x, now, KRATE.move);
      stepParam(p.positionY, pos.y, now, KRATE.move);
      stepParam(p.positionZ, pos.z, now, KRATE.move);
      stepParam(p.orientationX, dir.x, now, KRATE.turn);
      stepParam(p.orientationY, dir.y, now, KRATE.turn);
      stepParam(p.orientationZ, dir.z, now, KRATE.turn);
    } else {
      p.setPosition(pos.x, pos.y, pos.z);
      p.setOrientation(dir.x, dir.y, dir.z);
    }
  };
}
