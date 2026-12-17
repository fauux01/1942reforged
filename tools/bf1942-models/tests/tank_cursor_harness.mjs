import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { installModuleHooks } from '../sim/env.mjs';

installModuleHooks(fileURLToPath(new URL('../viewer-4x', import.meta.url)));
const { createLocalLook } = await import('../viewer-4x/local-look.js');
const { TurretAxis } = await import('../viewer-4x/turret-rig.js');

for (const ticks of [1, 2, 5]) {
  const axis = new TurretAxis('yaw', null, { free: true, input: 'c_PIMouseLookX', maxSpeed: 20 }, []);
  axis.traverseCap = 14;
  axis.angle = 170;
  const page = { optPilot: { checked: true }, occupancy: { turret: { axes: [axis] } } };
  const look = createLocalLook(page);
  look.pumpLook(1);
  look.mouseInput.accumulate(300, 0);
  const destination = 170 + 300 * look.mouseInput.scaleFor() * 0.09;
  function frame() {
    const rate = look.pumpLook(ticks);
    axis.setInput(rate.x);
    for (let i = 0; i < ticks; i++) {
      axis.step(1 / 30);
      assert.ok(Math.abs(axis.speed) <= axis.traverseCap);
    }
  }
  frame();
  assert.ok(axis.speed > 0 && axis.speed < 14);
  for (let i = 0; i < 150; i++) frame();
  assert.ok(Math.abs(axis.targetError(destination)) < 0.001);
  assert.equal(axis.speed, 0);
  look.mouseInput.accumulate(-200, 0);
  frame();
  assert.ok(axis.speed < 0);
  page.occupancy = null;
  assert.equal(look.pumpLook(1), null);
  assert.equal(look.tankCursor(), null);
}
console.log('Tank mouse travel, wrap, limits, settling and exit passed');
