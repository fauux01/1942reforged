"""What splits a WebGPU shader's key (viewer-4x/vendor/three.webgpu.js patch #33).

A field no build reads costs a freeze in play when it splits the key: the same
shader is built again. One a build does read must split it, or a mesh is drawn
with another's shader.
"""

import json
import subprocess
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
# watches: tools/bf1942-models/viewer-4x/vendor/three.webgpu.js


class ShaderKeyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        out = subprocess.run(["node", str(HERE / "shader_key_harness.mjs")], capture_output=True, text=True, check=True, timeout=60)
        cls.seen = json.loads(out.stdout)

    def test_fields_no_build_reads_share_a_shader(self):
        self.assertEqual(self.seen["split"], [])

    def test_fields_a_build_reads_keep_their_own(self):
        self.assertEqual(self.seen["merged"], [])
        self.assertEqual(self.seen["cases"], 17)


if __name__ == "__main__":
    unittest.main()
