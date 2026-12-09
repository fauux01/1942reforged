"""The PPSh-41's third-person hands, through `ppsh-hold.js` (features/ppsh41).

The Russian's pose holds the PPSh as the M1 Carbine is held: the StG 44's
clips with their own hands, the gun moved in the grip so its trigger lands
where the carbine's does, and both hands as tuned in the hand tuner
(`graft_ppsh41.py` `HOLD_SHIFT_3P`, `LEFT_TURN_3P`, `RIGHT_GRIP_3P`). The pose is loaded
with three in node, each stance's clip posed, the pass run, and the hands
read in the gun's frame against the gun's own parts. It skips where the tree
is not built.
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"
POSE = VIEWER / "models" / "poses" / "RussianSoldier__PPSh41.pose.glb"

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
const buf = readFileSync(process.argv[2]);
const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '/x/', res, rej));
const scene = gltf.scene;
const get = n => scene.getObjectByName(n.replace(/ /g, '_')) || scene.getObjectByName(n);
const mixer = new THREE.AnimationMixer(scene);
mixer.clipAction(gltf.animations.find(a => a.name === process.argv[3])).play();
mixer.setTime(0);
if (process.argv[4] === 'turned') {
  // The hand tuner's left sliders on a `holdShift` hand: a turn and a finger.
  let L = null; scene.traverse(o => { if (o.userData?.ppshHold === 'leftHand') L = o; });
  L.userData.handTurn = [0, 30, 0];
  L.userData.fingers = { 'Bip01 L Finger11': [0, 0, 0.5, 0.866] };
}
scene.updateMatrixWorld(true);
for (let k = 0; k < 3; k++) holdPpsh(scene, { dt: 1 });
scene.updateMatrixWorld(true);
const inv = get('PPSh41Complex').matrixWorld.clone().invert();
const at = n => new THREE.Vector3().setFromMatrixPosition(get(n).matrixWorld).applyMatrix4(inv).toArray();
const out = {};
for (const s of ['L', 'R']) {
  out[s] = { elbow: at(`Bip01 ${s} Forearm`), wrist: at(`Bip01 ${s} Hand`), knuckle: at(`Bip01 ${s} Finger2`),
             roots: [1, 2, 3, 4].map(f => at(`Bip01 ${s} Finger${f}`)),
             ends: [1, 2, 3, 4].map(f => at(`Bip01 ${s} Finger${f}2`)), thumb: at(`Bip01 ${s} Finger02`) };
}
console.log(JSON.stringify(out));
"""


def sub(a, b):
    return [x - y for x, y in zip(a, b)]


def angle(u, v) -> float:
    dot = sum(x * y for x, y in zip(u, v))
    return math.degrees(math.acos(dot / math.hypot(*u) / math.hypot(*v)))


class PpshPoseHoldTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if shutil.which("node") is None or not POSE.exists():
            raise unittest.SkipTest("node or the PPSh's built pose is missing")
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            for name in ("ppsh-hold.js", "seat-ik.js"):
                shutil.copyfile(VIEWER / name, work / name)
            os.symlink(VIEWER / "vendor", work / "vendor")
            (work / "package.json").write_text('{"type":"module"}\n')
            (work / "run.mjs").write_text(SCRIPT)
            cls.stances = {}
            for stance in ("stand", "crouch", "lie"):
                proc = subprocess.run(["node", str(work / "run.mjs"), str(POSE), stance],
                                      capture_output=True, text=True, timeout=120)
                if proc.returncode:
                    raise AssertionError(proc.stderr)
                cls.stances[stance] = json.loads(proc.stdout)
            proc = subprocess.run(["node", str(work / "run.mjs"), str(POSE), "stand", "turned"],
                                  capture_output=True, text=True, timeout=120)
            if proc.returncode:
                raise AssertionError(proc.stderr)
            cls.turned = json.loads(proc.stdout)
        cls.got = cls.stances["stand"]

    def palm(self, side):
        arm = self.got[side]
        return [(a + b) / 2 for a, b in zip(arm["wrist"], arm["knuckle"])]

    def wrist_bend(self, side) -> float:
        arm = self.got[side]
        return angle(sub(arm["wrist"], arm["elbow"]), sub(arm["knuckle"], arm["wrist"]))

    def test_the_left_hand_holds_the_drums_front(self) -> None:
        # As tuned in the hand tuner: the palm on the drum's front (the drum
        # hangs from z -0.12 to 0.03 under the receiver), the fingers up the
        # gun's right side, the thumb on its left.
        for stance, got in self.stances.items():
            arm = got["L"]
            palm = [(a + b) / 2 for a, b in zip(arm["wrist"], arm["knuckle"])]
            self.assertTrue(-0.13 < palm[2] < -0.07, (stance, palm))
            self.assertTrue(-0.04 < palm[1] < 0.01, (stance, palm))
            for end in arm["ends"]:
                self.assertTrue(0.015 < end[0] < 0.08, (stance, arm["ends"]))
            self.assertGreater(max(e[1] for e in arm["ends"]), 0.04, (stance, arm["ends"]))
            self.assertLess(arm["thumb"][0], -0.01, (stance, arm["thumb"]))

    def test_a_held_left_hand_takes_a_turn_and_finger_turns(self) -> None:
        # `handTurn` and `fingers` on a `holdShift` node (the hand tuner's
        # left sliders): the hand turns about its palm, the finger bends.
        still, turned = self.got["L"], self.turned["L"]
        direction = lambda arm: sub(arm["knuckle"], arm["wrist"])
        self.assertGreater(angle(direction(still), direction(turned)), 10)
        palm = lambda arm: [(a + b) / 2 for a, b in zip(arm["wrist"], arm["knuckle"])]
        self.assertLess(math.dist(palm(still), palm(turned)), 0.02)
        self.assertGreater(math.dist(still["ends"][0], turned["ends"][0]), 0.005)

    def test_the_right_hand_is_on_the_stocks_wrist(self) -> None:
        palm = self.palm("R")
        self.assertTrue(0.19 < palm[2] < 0.26, palm)  # the wrist, z 0.19 to 0.24
        self.assertGreater(palm[0], 0.015, palm)  # on its right side

    def test_the_right_index_finger_is_on_the_trigger(self) -> None:
        # Its last joint on the blade (x -0.008 to 0.008, y -0.026 to 0.016,
        # z 0.112 to 0.139), in every stance.
        for stance, got in self.stances.items():
            end = got["R"]["ends"][0]
            self.assertLess(abs(end[0]), 0.008, (stance, end))
            self.assertTrue(-0.026 < end[1] < 0.016, (stance, end))
            self.assertTrue(0.112 < end[2] < 0.139, (stance, end))

    def test_neither_wrist_is_bent_past_the_carbines(self) -> None:
        # The carbine's, on the same clips: 28-41 right, 29-44 left.
        for stance, got in self.stances.items():
            self.got = got
            for side in ("L", "R"):
                self.assertLess(self.wrist_bend(side), 46, (stance, side, self.wrist_bend(side)))
        self.got = self.stances["stand"]


if __name__ == "__main__":
    unittest.main()
