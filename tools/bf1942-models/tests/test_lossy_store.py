"""lossy_store.py: lossless store WebPs become one lossy file, alpha exact, glbs repointed."""
from __future__ import annotations

import gzip
import io
import os
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import lossy_store  # noqa: E402
from bf42 import glbopt  # noqa: E402


class LossyStoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / "mesh"
        rng = np.random.default_rng(1)
        # Smooth colour (lossy-friendly) and a shine mask in alpha, as a vehicle texture has.
        y, x = np.mgrid[0:512, 0:512]
        rgb = np.stack([x // 2, y // 2, (x + y) // 4], -1) + rng.integers(0, 3, (512, 512, 3))
        alpha = (128 + 100 * np.sin(x / 40)).astype(np.uint8)[..., None]
        self.pixels = np.concatenate([rgb.clip(0, 255).astype(np.uint8), alpha], -1)
        image = Image.fromarray(self.pixels, "RGBA")
        # The same pixels stored twice under two names, as the scene and the skins did.
        self.copies = []
        for name in ("aa/aa1.webp", "bb/bb2.webp"):
            path = self.root / "textures" / name
            path.parent.mkdir(parents=True, exist_ok=True)
            image.save(path, "WEBP", lossless=True, exact=True)
            self.copies.append(path)
        self.glbs = []
        for rel, uri in (("maps/x/scene.glb", "../../textures/aa/aa1.webp"),
                         ("models/viewmodels/skins/x.skin.glb", "../../../textures/bb/bb2.webp")):
            path = self.root / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(glbopt.write_glb({"asset": {"version": "2.0"}, "images": [{"uri": uri}]}, b""))
            self.glbs.append(path)
        self.original = self.glbs[0].read_bytes()
        os.link(self.glbs[0], Path(self.tmp.name) / "other-tree.glb")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_both_copies_become_one_lossy_file_with_exact_alpha(self) -> None:
        backup = Path(self.tmp.name) / "backup"
        lossy_store.main([str(self.root), "--backup", str(backup), "-j", "1"])
        targets = {lossy_store.uses(g)[0] for g in self.glbs}
        self.assertEqual(len(targets), 1)
        new = targets.pop()
        self.assertNotIn(new, self.copies)
        self.assertFalse(lossy_store.is_lossless(new))
        self.assertLess(new.stat().st_size, 0.8 * self.copies[0].stat().st_size)
        back = np.asarray(Image.open(new).convert("RGBA"))
        self.assertTrue(np.array_equal(back[..., 3], self.pixels[..., 3]))
        self.assertLess(np.abs(back[..., :3].astype(int) - self.pixels[..., :3]).mean(), 3)
        # Store files untouched, the original glb backed up, the hard-linked copy unchanged.
        self.assertTrue(all(p.exists() for p in self.copies))
        self.assertEqual((backup / "maps/x/scene.glb").read_bytes(), self.original)
        self.assertEqual((Path(self.tmp.name) / "other-tree.glb").read_bytes(), self.original)
        # The served twin inflates to the new glb.
        self.assertEqual(gzip.decompress(Path(f"{self.glbs[0]}.gz").read_bytes()), self.glbs[0].read_bytes())

    def test_dry_run_changes_nothing(self) -> None:
        lossy_store.main([str(self.root), "--dry-run", "-j", "1"])
        self.assertEqual(self.glbs[0].read_bytes(), self.original)
        self.assertEqual(len(list((self.root / "textures").rglob("*.webp"))), 2)


if __name__ == "__main__":
    unittest.main()
