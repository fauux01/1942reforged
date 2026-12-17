// Exercise the WebGPU visibility policy against extracted maps without a renderer.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { installModuleHooks } from '../sim/env.mjs';

const viewer = fileURLToPath(new URL('../viewer-4x/', import.meta.url));
installModuleHooks(viewer);
globalThis.location = { search: '' };
Object.defineProperty(globalThis, 'navigator', { value: { gpu: {} } });
const { createLevelSky } = await import('../viewer-4x/level-sky.js');
const { levelFogRow } = await import('../viewer-4x/gfx-lab.js');
let percent = 100;
const page = {
  camera: { updateProjectionMatrix() {} }, scene: {}, vmScene: {},
  optEntire: { checked: false }, optGameFog: { checked: true },
  viewDistancePercent: () => percent, DEFAULT_DRAW: 700,
};
const sky = createLevelSky(page);
const maps = viewer + 'maps/';
const files = readdirSync(maps, { recursive: true }).filter(f => f.endsWith('/scene.json'));
assert.ok(files.includes('el_alamein/scene.json'));
for (const file of files) {
  const level = page.extras = JSON.parse(readFileSync(maps + file, 'utf8'));
  const preset = levelFogRow(level.level);
  const base = Math.max(level.drawDistance || page.DEFAULT_DRAW, preset?.end ?? 0);
  sky.viewOverride = null;
  for (percent of [75, 100, 150, 300, 800]) {
    sky.applyFar();
    sky.applyFog();
    assert.equal(sky.drawDistance(), base * percent / 100, file);
    assert.ok(page.camera.far > page.scene.fog.far, file);
    assert.ok(sky.drawDistance() >= page.scene.fog.far, file);
    assert.ok(page.scene.fog.near < page.scene.fog.far, file);
    if (percent >= 100) {
      const stretch = percent / 100;
      assert.equal(page.scene.fog.near, preset?.start ?? level.fogStart * stretch, file);
      assert.equal(page.scene.fog.far, preset?.end ?? level.fogEnd * stretch, file);
    }
  }
  page.optEntire.checked = true;
  sky.applyFar();
  assert.equal(page.camera.far, Math.max(4000, (level.worldSize || 2048) * 1.5), file);
  page.optEntire.checked = false;
  sky.viewOverride = 210;
  sky.applyFar();
  sky.applyFog();
  assert.equal(sky.drawDistance(), 210, file);
  assert.ok(page.scene.fog.far <= 210, file);
}
console.log('Visibility checks passed on', files.length, 'maps');
