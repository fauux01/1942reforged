"""The M3 Grease Gun's hands, through `ppsh-hold.js` (features/m3-grease-gun).

The M3 is held with the Thompson's clips. `graft_m3greasegun.py` puts hand
nodes on its body: the left palm on the magazine housing, the right on the
grip with the index finger curled onto the trigger, and, in first person, a
list of reload reaches (`reloadReach`). Over the magazine change the hand works
the M3's magazine, not the Thompson's 19 cm behind it. Then `hold: true`
brings it back to the housing. The rig and a pose are loaded with three in
node, the clips are posed, the pass is run, and the hands are read in the
gun's frame. It skips where the tree is not built.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"
FP = VIEWER / "models" / "viewmodels" / "BritishSoldier__M3GreaseGun.fp.glb"
POSE = VIEWER / "models" / "poses" / "USSoldier__M3GreaseGun.pose.glb"

SCRIPT = r"""
import { readFileSync } from 'node:fs';
globalThis.self = globalThis;
globalThis.Image = class { set src(v) { this.height = 1; setTimeout(() => this.onload && this.onload()); } };
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
const THREE = await import('./vendor/three.module.js');
const { GLTFLoader } = await import('./vendor/loaders/GLTFLoader.js');
THREE.ImageBitmapLoader.prototype.load = function (u, onLoad) { const t = { width: 1, height: 1, close() {} }; setTimeout(() => onLoad(t)); return t; };
THREE.TextureLoader.prototype.load = function (u, onLoad) { const t = new THREE.Texture(); setTimeout(() => onLoad && onLoad(t)); return t; };
const { holdPpsh } = await import('./ppsh-hold.js');
console.warn = () => {};
async function probe(file, clipName, t, letGo) {
  const buf = readFileSync(file);
  const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '/x/', res, rej));
  const scene = gltf.scene;
  const get = n => scene.getObjectByName(n.replace(/ /g, '_')) || scene.getObjectByName(n);
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(gltf.animations.find(a => a.name === clipName)).play();
  mixer.setTime(t);
  scene.updateMatrixWorld(true);
  for (let k = 0; k < 3; k++) holdPpsh(scene, { dt: 1, letGo, reloadAt: letGo ? t : null });
  scene.updateMatrixWorld(true);
  const body = get('M3GreaseGunComplex');
  const inv = body.matrixWorld.clone().invert();
  const at = o => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  const palm = s => at(get(`Bip01 ${s} Hand`)).add(at(get(`Bip01 ${s} Finger2`))).multiplyScalar(0.5).applyMatrix4(inv).toArray();
  const knuckles = at(get('Bip01 L Finger1')).sub(at(get('Bip01 L Finger4'))).transformDirection(inv).toArray();
  return { L: palm('L'), R: palm('R'), knuckles, idx: at(get('Bip01 R Finger12')).applyMatrix4(inv).toArray(),
           mag: at(get('M3GreaseGunMagasin')).applyMatrix4(inv).toArray() };
}
const [fp, pose] = process.argv.slice(2);
console.log(JSON.stringify({
  idle: await probe(fp, 'idle', 0, false),
  reload: await probe(fp, 'reload', 2.5, true),
  stand: await probe(pose, 'stand', 0, false),
}));
"""


class M3HoldTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if shutil.which("node") is None or not FP.exists() or not POSE.exists():
            raise unittest.SkipTest("node or the M3's built files are missing")
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            for name in ("ppsh-hold.js", "seat-ik.js"):
                shutil.copyfile(VIEWER / name, work / name)
            os.symlink(VIEWER / "vendor", work / "vendor")
            (work / "package.json").write_text('{"type":"module"}\n')
            (work / "run.mjs").write_text(SCRIPT)
            proc = subprocess.run(["node", str(work / "run.mjs"), str(FP), str(POSE)],
                                  capture_output=True, text=True, timeout=120)
        if proc.returncode:
            raise AssertionError(proc.stderr)
        cls.got = json.loads(proc.stdout)

    def near(self, got, want, tol):
        self.assertLess(max(abs(a - b) for a, b in zip(got, want)), tol, (got, want))

    def test_the_left_hand_stands_upright_on_the_magazine_housing(self) -> None:
        for view in ("idle", "stand"):
            self.near(self.got[view]["L"], [-0.031, -0.01, -0.13], 0.01)
            # The knuckles one above the other, as the MP40's on its magazine.
            self.assertGreater(self.got[view]["knuckles"][1], 0.95, self.got[view]["knuckles"])

    def test_the_right_hand_is_on_the_grip_and_the_finger_on_the_trigger(self) -> None:
        for view in ("idle", "stand"):
            r, idx = self.got[view]["R"], self.got[view]["idx"]
            self.assertTrue(0.10 < r[2] < 0.15, r)  # the grip, z 0.089 to 0.144
            self.assertGreater(r[1], -0.035, r)  # high on it, not at its foot
            self.assertTrue(0.045 < idx[2] < 0.085, idx)  # the trigger, z 0.057 to 0.083

    def test_the_reload_works_the_m3s_magazine(self) -> None:
        got = self.got["reload"]
        # On the magazine (z -0.152 to -0.113, hanging below the socket), not
        # 19 cm behind it on the Thompson's.
        self.assertLess(abs(got["L"][2] - got["mag"][2]), 0.04, got)


if __name__ == "__main__":
    unittest.main()
