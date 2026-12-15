"""The first-person arms widen with the world's FOV up to a cap
(`viewmodel-fov.js`, features/viewmodel-fov)."""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"

SCRIPT = """
import { viewmodelHipFov, VM_FOV } from './viewmodel-fov.js';
const base = 0.47 * 180 / Math.PI;
console.log(JSON.stringify({ cap: VM_FOV.maxV,
  at: [50, 57.3, 65, 75, 105].map(w => +viewmodelHipFov(base, w).toFixed(2)),
  wideRig: viewmodelHipFov(57.3, 105) }));
"""


class ViewmodelFovTests(unittest.TestCase):
    def test_the_arms_follow_the_world_up_to_the_cap(self) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            shutil.copyfile(VIEWER / "viewmodel-fov.js", work / "viewmodel-fov.js")
            (work / "soldier.js").write_text("export const FOV_DEG = 57.30;\n")
            (work / "package.json").write_text('{"type":"module"}\n')
            (work / "run.mjs").write_text(SCRIPT)
            proc = subprocess.run(["node", str(work / "run.mjs")], capture_output=True, text=True, timeout=60)
        self.assertEqual(0, proc.returncode, proc.stderr)
        got = json.loads(proc.stdout)
        self.assertEqual(32, got["cap"])
        self.assertEqual([23.5, 26.93, 30.55, 32, 32], got["at"])
        # A rig already wider than the cap (the bare 3P fallback) keeps its own.
        self.assertEqual(57.3, got["wideRig"])


if __name__ == "__main__":
    unittest.main()
