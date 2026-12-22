"""Runs the drawing thread's two Node suites (features/drawing-thread):
`test_drawing_lists.mjs`, the page's kept lists against three's own walk of the
scene, and `test_drawing_thread.mjs`, the stream between the page and the
worker that owns the graphics card.
"""

from __future__ import annotations

import shutil
import subprocess
import unittest
from pathlib import Path

HERE = Path(__file__).parent


class DrawingThreadNodeTests(unittest.TestCase):
    def run_suite(self, name: str) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        proc = subprocess.run(
            ["node", str(HERE / name)], capture_output=True, text=True, timeout=120)
        self.assertEqual(0, proc.returncode,
                         f"{name} failed:\n{proc.stdout}\n{proc.stderr}")

    def test_the_kept_lists_find_what_the_walk_finds(self) -> None:
        self.run_suite("test_drawing_lists.mjs")

    def test_the_stream_reaches_the_card_unchanged(self) -> None:
        self.run_suite("test_drawing_thread.mjs")


if __name__ == "__main__":
    unittest.main()
