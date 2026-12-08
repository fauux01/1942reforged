"""`viewer-4x/soldier-actions.js` `holdTorsoGaps`: a one-shot keeps the torso's pose.

Retail's `3PFireBrenLMG.baf` and `3PLieFireBrenLMG.baf` leave out `Bip01
Spine`. The engine keeps the torso's pose for a bone a clip does not write;
the page's mixer dropped it to the bind pose, so a Bren, and the carried
MG 42 that borrows its clips, fired with a standing man's spine: aside
standing, tipped up prone (the owner, 2026-11-27). This loads the real Bren
grip bundle under node and checks that the fire clips now carry the stance's
spine, and that other grips' clips are untouched.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"
BREN = VIEWER / "models" / "poses" / "gaits" / "BrenLMG.gait.glb"
THOMPSON = VIEWER / "models" / "poses" / "gaits" / "Thompson.gait.glb"

SCRIPT = """
const [actions, threeUrl, envUrl, viewer, bren, thompson] = process.argv.slice(1);
const { installModuleHooks } = await import(envUrl);
installModuleHooks(viewer);
const THREE = await import(threeUrl);
const { GLTFLoader } = await import(new URL('loaders/GLTFLoader.js', threeUrl).href);
const { readFileSync } = await import('node:fs');
const { bundleClips } = await import(actions);
const load = file => new Promise((res, rej) => {
  const b = readFileSync(file);
  new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '', g => {
    g.userData = g.parser?.json?.extras ?? g.userData; res(g);
  }, rej);
});
const report = gltf => {
  const before = Object.fromEntries(gltf.animations.map(c => [c.name, c.tracks.length]));
  const clips = bundleClips(gltf);
  const by = Object.fromEntries(clips.map(c => [c.name, c]));
  const spine = c => c?.tracks.find(t => t.name === 'Bip01_Spine.quaternion' || /Spine\\.quaternion$/.test(t.name) && !/Spine\\d/.test(t.name));
  const at0 = t => t ? Array.from(t.values.slice(0, 4)).map(v => +v.toFixed(4)) : null;
  return {
    added: Object.fromEntries(clips.map(c => [c.name, c.tracks.length - before[c.name]]).filter(([, n]) => n)),
    lieFireSpine: at0(spine(by.Ub_LieFire)), lieSpine: at0(spine(by['lie.upper'])),
    fireSpine: at0(spine(by.Ub_Fire)), standSpine: at0(spine(by['stand.upper'])),
    again: (() => { const n = by.Ub_Fire?.tracks.length; bundleClips(gltf); return by.Ub_Fire?.tracks.length - n; })(),
  };
};
console.log(JSON.stringify({ bren: report(await load(bren)), thompson: report(await load(thompson)) }));
"""


class TorsoGapTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        if not BREN.exists():
            raise unittest.SkipTest("no Bren grip bundle in this tree")
        out = subprocess.run(
            ["node", "--input-type=module", "-e", SCRIPT, (VIEWER / "soldier-actions.js").as_uri(),
             (VIEWER / "vendor" / "three.module.js").as_uri(),
             (VIEWER.parent / "sim" / "env.mjs").as_uri(), str(VIEWER), str(BREN), str(THOMPSON)],
            capture_output=True, text=True, timeout=120, check=False)
        if out.returncode != 0:
            raise AssertionError(out.stderr[-2000:])
        cls.out = json.loads(out.stdout.strip().splitlines()[-1])

    def test_the_bren_fire_clips_get_the_stances_spine(self) -> None:
        b = self.out["bren"]
        self.assertEqual(b["lieSpine"], b["lieFireSpine"])
        self.assertEqual(b["standSpine"], b["fireSpine"])
        self.assertGreaterEqual(b["added"].get("Ub_LieFire", 0), 1)
        self.assertGreaterEqual(b["added"].get("Ub_Fire", 0), 1)

    def test_it_runs_once_per_clip(self) -> None:
        self.assertEqual(0, self.out["bren"]["again"])

    def test_a_grip_whose_clips_are_whole_is_untouched(self) -> None:
        self.assertEqual({}, self.out["thompson"]["added"])


if __name__ == "__main__":
    unittest.main()
