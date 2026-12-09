"""viewer-4x `level-statics.js` `liftLods`: only the player's camera picks a
LOD rung. The water's mirror camera renders first; its far pick was what the
main pass met at the part (three reaches it before the LOD beside it), so a
near flag pole was drawn as nothing but its shadow (Iwo Jima)."""

import json
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"

SCRIPT = r"""
const THREE = await import('VIEWER/vendor/three.module.js');
const { liftLods } = await import('VIEWER/level-statics.js');
const part = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
const rung = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
rung.userData = { lod: { level: 1, distance: 50 } };
part.add(rung);
const root = new THREE.Group(); root.add(part); root.updateMatrixWorld(true);
const cam = (y) => { const c = new THREE.PerspectiveCamera(); c.position.set(0, y, 5); c.updateMatrixWorld(true); return c; };
const main = cam(0), mirror = cam(-500);
const [lod] = liftLods(root, null, null, () => main);
lod.updateMatrixWorld(true);
lod.update(main);
lod.update(mirror);
const kept = part.visible && !rung.visible;
console.log(JSON.stringify({ kept }));
"""


@unittest.skipIf(shutil.which("node") is None, "no node")
class MainCameraPicksTheRung(unittest.TestCase):
    def test_a_mirror_camera_does_not_pick(self) -> None:
        script = SCRIPT.replace("VIEWER/", VIEWER.as_uri() + "/")
        proc = subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True, timeout=120)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        got = json.loads(proc.stdout.strip().splitlines()[-1])
        self.assertTrue(got["kept"])


if __name__ == "__main__":
    unittest.main()
