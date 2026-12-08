"""The terrain detail normal map (`make_detail_normals.py`).

The owner, 2026-12-01, on Berlin's rubble detail texture: "would look amazing
if it got some depth to it". The map is derived from the level's own detail
art, so the things worth pinning are the direction of a slope, that flat art
stays flat, and that a level's `terrainDetail.normal` key is written without
touching any other key of its `scene.json`.
"""

from __future__ import annotations

import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import make_detail_normals  # noqa: E402

try:
    from PIL import Image
except ImportError:  # pragma: no cover
    Image = None


@unittest.skipUnless(Image is not None, "Pillow is not installed")
class DetailNormalTests(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def _map(self, image, size=64, strength=2.2):
        from io import BytesIO
        path = self.dir / "detail.png"
        image.save(path)
        data = make_detail_normals.normal_map(path, size, strength)
        self.assertIsNotNone(data)
        return Image.open(BytesIO(data)).convert("RGB")

    def test_flat_art_is_a_flat_normal(self):
        grey = Image.new("RGB", (128, 128), (128, 128, 128))
        out = self._map(grey)
        px = out.getpixel((32, 32))
        # x and z slopes are zero, so R and G sit on 128 and B is the normal.
        self.assertLessEqual(abs(px[0] - 128), 2, px)
        self.assertLessEqual(abs(px[1] - 128), 2, px)
        self.assertGreater(px[2], 250, px)

    @staticmethod
    def _step(size=128):
        """Dark on the left, bright on the right: one edge, and flat away
        from it. A ramp would be removed by the high-pass (it is broad
        shading, not structure); an edge is what the filter is there for."""
        image = Image.new("RGB", (size, size))
        for x in range(size):
            v = 60 if x < size // 2 else 200
            for y in range(size):
                image.putpixel((x, y), (v, v, v))
        return image

    def test_an_edge_throws_a_slope_the_right_way(self):
        # The bright side is the raised side, so the normal at the edge tips
        # toward the darker (lower) side: red below 128.
        out = self._map(self._step(), size=128)
        px = out.getpixel((64, 64))
        self.assertLess(px[0], 120, px)
        self.assertLessEqual(abs(px[1] - 128), 4, px)

    def test_the_broad_shading_is_not_read_as_relief(self):
        # A soft ramp is the photograph's own lighting. Read as elevation it
        # turned every stone into a crater with a lit rim (the owner's first
        # look at Berlin). Only the high-passed structure may reach the map.
        ramp = Image.new("RGB", (128, 128))
        for x in range(128):
            for y in range(128):
                ramp.putpixel((x, y), (x * 2, x * 2, x * 2))
        px = self._map(ramp, size=128).getpixel((64, 64))
        self.assertLessEqual(abs(px[0] - 128), 3, px)
        self.assertLessEqual(abs(px[1] - 128), 3, px)

    def test_strength_scales_the_tilt(self):
        step = self._step()
        soft = self._map(step, size=128, strength=0.5).getpixel((64, 64))
        hard = self._map(step, size=128, strength=2.0).getpixel((64, 64))
        self.assertLess(hard[0], soft[0], (soft, hard))

    def test_the_size_option_sets_the_side(self):
        grey = Image.new("RGB", (300, 300), (90, 90, 90))
        self.assertEqual(self._map(grey, size=48).size, (48, 48))

    def _rubble(self, size=96, seed=7):
        """Random blobs: a stand-in for a detail photo, with structure that
        crosses the image's edges."""
        import numpy as np
        rng = np.random.default_rng(seed)
        yy, xx = np.mgrid[0:size, 0:size]
        lum = np.full((size, size), 0.5)
        for _ in range(40):
            cx, cy, r = rng.uniform(0, size), rng.uniform(0, size), rng.uniform(2, 8)
            # Distance on the torus, so a blob near one edge is on the other too.
            dx = np.minimum(np.abs(xx - cx), size - np.abs(xx - cx))
            dy = np.minimum(np.abs(yy - cy), size - np.abs(yy - cy))
            lum += 0.3 * np.exp(-(dx * dx + dy * dy) / (r * r)) * rng.choice([-1, 1])
        grey = (np.clip(lum, 0, 1) * 255).astype(np.uint8)
        return Image.fromarray(grey, "L").convert("RGB")

    def _rgba(self, image, size, strength=0.8):
        import numpy as np
        from io import BytesIO
        path = self.dir / "detail.png"
        image.save(path)
        data = make_detail_normals.normal_map(path, size, strength)
        return np.asarray(Image.open(BytesIO(data))).astype(int)

    def test_the_map_tiles_without_a_seam(self):
        # The art tiles 32 times a patch, so the map must be the same map
        # whichever texel is called the corner: rolling the input rolls the
        # output, nothing else. The first version padded by replicating the
        # edge and drew a flat line every 8 m of ground.
        import numpy as np
        art = self._rubble()
        out = self._rgba(art, 96)
        rolled = Image.fromarray(np.roll(np.asarray(art), (37, 51), axis=(0, 1)))
        out_rolled = self._rgba(rolled, 96)
        diff = np.abs(np.roll(out, (37, 51), axis=(0, 1)) - out_rolled)
        self.assertLessEqual(int(diff.max()), 1)

    def test_the_crevice_term_keeps_the_ground_s_brightness(self):
        # Alpha is the occlusion over its own mean, over AO_HEADROOM: the
        # shader's `a * AO_HEADROOM` averages 1, so the ground is no darker
        # near the eye than far from it (the first version's mean was 0.89).
        out = self._rgba(self._rubble(), 96)
        mean = out[..., 3].mean() / 255.0 * make_detail_normals.AO_HEADROOM
        self.assertAlmostEqual(mean, 1.0, delta=0.02)
        self.assertLess(out[..., 3].min(), out[..., 3].mean() - 10)

    def test_a_level_takes_the_key_and_keeps_every_other_byte(self):
        level = self.dir / "testlevel"
        (level / "terrain").mkdir(parents=True)
        Image.new("RGB", (64, 64), (100, 100, 100)).save(level / "terrain" / "detail.png")
        scene = {"level": "Testlevel", "terrainDetail": {"image": "terrain/detail.png",
                                                         "repeats": 32.0},
                 "fogColor": [0.1, 0.2, 0.3]}
        # One line, the way the 4x tree stores its scene.json.
        (level / "scene.json").write_text(json.dumps(scene, separators=(",", ":")))
        result = make_detail_normals.patch_level(level, size=32, strength=2.0, dry_run=False)
        self.assertTrue(result["changed"])
        self.assertTrue(result["scene"])
        raw = (level / "scene.json").read_text()
        self.assertNotIn("\n", raw)
        after = json.loads(raw)
        self.assertEqual(after["terrainDetail"]["normal"], "terrain/detail-normal.png")
        self.assertEqual(after["fogColor"], scene["fogColor"])
        self.assertTrue((level / "terrain" / "detail-normal.png").is_file())

    def test_a_second_run_changes_nothing(self):
        level = self.dir / "testlevel"
        (level / "terrain").mkdir(parents=True)
        Image.new("RGB", (64, 64), (100, 100, 100)).save(level / "terrain" / "detail.png")
        (level / "scene.json").write_text(json.dumps(
            {"level": "Testlevel", "terrainDetail": {"image": "terrain/detail.png"}}))
        make_detail_normals.patch_level(level, size=32, strength=2.0, dry_run=False)
        before = (level / "scene.json").read_text()
        again = make_detail_normals.patch_level(level, size=32, strength=2.0, dry_run=False)
        self.assertFalse(again["changed"])
        self.assertFalse(again["scene"])
        self.assertEqual(before, (level / "scene.json").read_text())


if __name__ == "__main__":
    unittest.main()
