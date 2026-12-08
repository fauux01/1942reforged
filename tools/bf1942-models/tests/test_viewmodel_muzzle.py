"""First-person muzzle position and light must remain consistent with the flash.
# watches: tools/bf1942-models/viewer-4x/level-shading.js tools/bf1942-models/viewer-4x/effects.js tools/bf1942-models/viewer-4x/gun-groups.js tools/bf1942-models/viewer-4x/gfx-lab.js tools/bf1942-models/viewer-4x/ads.js tools/bf1942-models/viewer-4x/viewmodel-muzzle.js tools/bf1942-models/viewer-4x/viewmodel-sway.js tools/bf1942-models/viewer-4x/hand-weapon.js tools/bf1942-models/viewer-4x/map.html
"""
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
VIEWER = ROOT / 'viewer-4x'


class ViewmodelMuzzleTests(unittest.TestCase):
    def test_shared_origin_projection_and_tuner(self):
        if not shutil.which('node'):
            self.skipTest('node is required')
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            copied = set()
            def copy_module(name):
                if name in copied:
                    return
                copied.add(name)
                source = VIEWER / name
                text = source.read_text()
                (work / name).parent.mkdir(parents=True, exist_ok=True)
                (work / name).write_text(text)
                for dep in re.findall(r"from ['\"]\./([^'\"]+)['\"]", text):
                    copy_module(dep)
            for name in ['ads.js', 'viewmodel-muzzle.js', 'viewmodel-sway.js', 'effects.js', 'gunfire.js', 'gfx-lab.js', 'level-shading.js']:
                copy_module(name)
            vendor = work / 'node_modules' / 'three'
            vendor.mkdir(parents=True)
            shutil.copyfile(VIEWER / 'vendor' / 'three.module.js', vendor / 'three.js')
            (vendor / 'package.json').write_text('{"type":"module","exports":"./three.js"}')
            (work / 'package.json').write_text('{"type":"module"}')
            shutil.copyfile(Path(__file__).with_name('viewmodel_muzzle_harness.mjs'), work / 'harness.mjs')
            result = subprocess.run(['node', str(work / 'harness.mjs')], capture_output=True, text=True, timeout=30)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            print(result.stdout.strip())

if __name__ == '__main__':
    unittest.main()
