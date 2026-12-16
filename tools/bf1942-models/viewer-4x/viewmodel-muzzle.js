// One first-person flash origin for the ADS marker and world-space muzzle FX.
import * as THREE from './vendor/three.module.js';

const _offset = new THREE.Vector3();
const _point = new THREE.Vector3();

/** Cache the authored emitter, never a currently playing flash particle. */
export function muzzleEmitterOf(hw) {
  if (!hw?.rig) return null;
  if (hw.muzzle1p === undefined) {
    hw.muzzle1p = null;
    hw.rig.traverse(node => {
      if (!hw.muzzle1p && /^em_(?:1P|FirstPerson)_Muzz/i.test(node.name)) hw.muzzle1p = node;
    });
  }
  return hw.muzzle1p;
}

/** The flash's initial particle position, in world space. The baked effect
 * offset is in the emitter's firing direction, not an extra spark setting.
 * Use the collected rest transform: fallback flash playback moves/scales
 * the emitter node, so reading its current position would add drift twice. */
export function muzzlePointOf(hw, out) {
  const emitter = muzzleEmitterOf(hw);
  if (!emitter?.parent) return null;
  if (!hw.muzzle1pOrigin) {
    const rest = hw.group?.emitters?.find(e => e.node === emitter);
    hw.muzzle1pOrigin = (rest?.basePos ?? emitter.position).clone().add(
      _offset.set(0, 0, -(emitter.userData.effect?.offsetInDof ?? 0))
        .applyQuaternion(rest?.baseQuat ?? emitter.quaternion));
  }
  // applyMuzzleTune changes the bundle after the rig's pose is updated.
  // localToWorld refreshes the ancestors before reading that new position.
  return emitter.parent.localToWorld(out.copy(hw.muzzle1pOrigin));
}

/** Reproject the near-pass flash into the world's perspective at 0.9 m
 * forward depth. Projection matrices include FOV, aspect and camera sway;
 * the two points must have identical screen x/y. False behind the eye:
 * never silently snap a known emitter to an unrelated fixed position. */
export function projectMuzzlePoint(hw, viewCamera, worldCamera, out) {
  if (!muzzlePointOf(hw, _point)) return false;
  _point.applyMatrix4(viewCamera.matrixWorldInverse);
  if (_point.z >= -1e-5) return false;
  _point.applyMatrix4(viewCamera.projectionMatrix);
  _point.z = 0;
  _point.applyMatrix4(worldCamera.projectionMatrixInverse);
  _point.multiplyScalar(0.9 / -_point.z);
  out.copy(_point).applyMatrix4(worldCamera.matrixWorld);
  return true;
}
