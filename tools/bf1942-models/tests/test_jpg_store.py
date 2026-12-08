"""jpg_store.py: an opaque store WebP is replaced by the owner's smaller JPG of the same picture."""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import jpg_store  # noqa: E402
from bf42 import glbopt  # noqa: E402


class JpgStoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self.root = base / "mesh"
        self.src = base / "upscaled"
        (self.src / "units").mkdir(parents=True)
        y, x = np.mgrid[0:256, 0:256]
        picture = np.stack([x, y, (x + y) // 2], -1).astype(np.uint8)
        # The owner's JPG, and the store's WebP made from its decoded pixels (as the install did).
        self.jpg = self.src / "units/tank_a.jpg"
        Image.fromarray(picture).save(self.jpg, "JPEG", quality=80)
        decoded = Image.open(self.jpg).convert("RGB")
        # A JPG of a different picture under another texture's name must never be used.
        Image.fromarray(255 - picture).save(self.src / "units/other.jpg", "JPEG", quality=50)
        (self.src / "manifest.csv").write_text(
            "folder,file,original name,width,height,transparency,used by\n"
            "units,tank_a.jpg,texture/tank_a.dds,64,64,no,x\n"
            "units,other.jpg,texture/other.dds,64,64,no,x\n")
        for name, image in (("aa/tank.webp", decoded), ("bb/other.webp", decoded)):
            path = self.root / "textures" / name
            path.parent.mkdir(parents=True, exist_ok=True)
            image.save(path, "WEBP", quality=100, method=6)
        self.webp = self.root / "textures/aa/tank.webp"
        self.assertGreater(self.webp.stat().st_size, self.jpg.stat().st_size)
        doc = {"asset": {"version": "2.0"},
               "extensionsUsed": ["EXT_texture_webp"], "extensionsRequired": ["EXT_texture_webp"],
               "images": [{"uri": "../../textures/aa/tank.webp", "mimeType": "image/webp", "name": "texture/tank_a.dds"},
                          {"uri": "../../textures/bb/other.webp", "mimeType": "image/webp", "name": "texture/other.dds"}],
               "textures": [{"extensions": {"EXT_texture_webp": {"source": 0}}},
                            {"extensions": {"EXT_texture_webp": {"source": 1}}}]}
        self.glb = self.root / "maps/x/scene.glb"
        self.glb.parent.mkdir(parents=True)
        self.glb.write_bytes(glbopt.write_glb(doc, b""))

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_the_matching_jpg_is_served_as_is_and_the_glb_no_longer_calls_it_webp(self) -> None:
        jpg_store.main([str(self.root), str(self.src), "--backup", str(Path(self.tmp.name) / "bak"), "-j", "1"])
        doc, _ = glbopt.read_glb(self.glb.read_bytes())
        tank, other = doc["images"]
        self.assertTrue(tank["uri"].endswith(".jpg"))
        self.assertEqual(tank["mimeType"], "image/jpeg")
        self.assertEqual((self.glb.parent / tank["uri"]).read_bytes(), self.jpg.read_bytes())
        self.assertEqual(doc["textures"][0], {"source": 0})
        # The other picture did not match its JPG: still WebP, so the extension stays.
        self.assertTrue(other["uri"].endswith("other.webp"))
        self.assertEqual(doc["textures"][1], {"extensions": {"EXT_texture_webp": {"source": 1}}})
        self.assertEqual(doc["extensionsRequired"], ["EXT_texture_webp"])
        self.assertTrue(self.webp.exists())


if __name__ == "__main__":
    unittest.main()
