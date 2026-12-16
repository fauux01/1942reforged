"""Grass on a painted density map (viewer-4x/grass.js, features/grass-density-map):
every level in `LEVELS` has its map at one pixel a metre, the shared tuft and
card atlas are whole, and the GRASS row is a setting the page keeps."""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

from PIL import Image

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"
GRASS_JS = VIEWER / "grass.js"
SHARED = VIEWER / "maps" / "_shared" / "grass"


def level_dir(name: str) -> Path:
    """A `LEVELS` key's folder: vanilla `maps/<name>`, an expansion's
    `maps/mods/xpackN/<name>` (the page keys those by the bare name)."""
    vanilla = VIEWER / "maps" / name
    if vanilla.exists():
        return vanilla
    for mod in sorted((VIEWER / "maps" / "mods").glob("xpack*")):
        if (mod / name).exists():
            return mod / name
    raise FileNotFoundError(name)


def levels() -> dict[str, dict]:
    text = GRASS_JS.read_text()
    block = re.search(r"export const LEVELS = \{(.*?)\n\};", text, re.S).group(1)
    out = {}
    for name, body in re.findall(r"^  (\w+): \{(.*?)\n?\s*\},?$", block, re.M | re.S):
        out[name] = {
            "density": re.search(r"density: '([^']+)'", body).group(1),
            "live": re.search(r"\blive: (true|false)", body).group(1) == "true",
            "scatter": (m.group(1) if (m := re.search(r"scatter: '([^']+)'", body)) else None),
            "scatterLive": bool(re.search(r"scatterLive: true", body)),
            "rubbleMap": (m.group(1) if (m := re.search(r"rubbleMap: '([^']+)'", body)) else None),
        }
    return out


class GrassTests(unittest.TestCase):
    def test_bocage_grows_grass(self) -> None:
        self.assertIn("bocage", levels())

    def test_only_the_levels_the_owner_published_are_live(self) -> None:
        # The owner, 2026-12-03: the grass is not published without asking;
        # then, the same day, "publish all new things to the website" (Bocage).
        # Add a level here only when the owner has said so.
        # Iwo Jima, 2026-12-04: "beatutiful work dude, publish it".
        # Every level, 2026-12-05: "upload the grass changes, this is amazing work".
        live = {name for name, spec in levels().items() if spec["live"]}
        self.assertEqual(live, set(levels()))

    def test_each_grass_map_is_a_metre_a_pixel_rgb(self) -> None:
        # Red how much, green how tall (128 as made), blue how dry: the shader
        # reads the three channels one at a time (grass.js gCell).
        for name, spec in levels().items():
            scene = json.loads((level_dir(name) / "scene.json").read_text())
            img = Image.open(level_dir(name) / spec["density"])
            world = int(round(scene["worldSize"]))
            self.assertEqual(img.size, (world, world), name)
            self.assertEqual(img.mode, "RGB", name)
            lo, hi = img.getchannel("R").getextrema()
            self.assertEqual(lo, 0, name)
            # A published map has full grass somewhere; a starter map on a
            # desert, winter or bombed-out level may be thin all over.
            self.assertGreater(hi, 200 if name in ("bocage", "iwo_jima") else 40, name)
        text = GRASS_JS.read_text()
        self.assertIn("vec3 painted = textureLod( uDensity, uv, 0.0 ).rgb;", text)
        self.assertIn("float density = min( painted.r * uAmount, 1.0 );", text)
        self.assertIn("mix( 1.0, 2.5, painted.g * 2.0 - 1.0 )", text)
        self.assertIn("clamp( painted.b + uLook.z, 0.0, 1.0 ) * 0.9", text)

    def test_the_tuft_is_whole(self) -> None:
        clump = json.loads((SHARED / "clump.json").read_text())
        n = len(clump["position"]) // 3
        self.assertEqual(len(clump["position"]), 3 * n)
        for key in ("t", "blade", "tone"):
            self.assertEqual(len(clump[key]), n, key)
        self.assertEqual(len(clump["index"]) % 3, 0)
        self.assertLess(max(clump["index"]), n)
        self.assertLessEqual(n, 96)   # a tuft is drawn ~10,000 times a frame

    def test_the_card_atlas_has_alpha_and_bled_colour(self) -> None:
        img = Image.open(SHARED / "cards.png").convert("RGBA")
        self.assertEqual(img.size, (1024, 512))
        alpha = img.getchannel("A")
        self.assertEqual(alpha.getextrema()[0], 0)
        # The clear pixels carry the blades' colour, not black (no dark rims).
        r, g, b, a = img.getpixel((2, 2))
        self.assertEqual(a, 0)
        self.assertGreater(r + g + b, 300)

    def test_the_hand_over_dissolves_and_does_not_shrink(self) -> None:
        # The owner, 2026-12-03: tufts and cards scaled across the band, so
        # walking a field the grass grew. Across the band each kind keeps its
        # size; the fragment shaders split the pixels (complementary tests).
        text = GRASS_JS.read_text()
        self.assertIn("fadeOut = uDither.x > 0.5 ? 1.0 :", text)
        self.assertIn("float fadeIn = uDither.y > 0.5 ||", text)
        self.assertIn("if ( uDither.x > 0.5 && n >= 1.0 - smoothstep( uFade.z, uFade.w, vDist ) ) return true;", text)
        self.assertIn("if ( uDither.y > 0.5 && n < 1.0 - smoothstep( uFade.x, uFade.y, vDist ) ) return true;", text)
        # Tufts, cards, rocks and rubble (the flowers draw with the tufts'
        # fragment).
        self.assertEqual(text.count("if ( gDissolved() ) discard;"), 4)
        self.assertIn("const FLOWER_FRAGMENT = NEAR_FRAGMENT;", text)

    def test_flowers_and_rocks_wait_for_the_owner(self) -> None:
        # The owner, 2026-12-04: "do flowers and rocks", then "Yes, publish"
        # (Bocage). The gate is apart from the grass's own; add a level here
        # only when the owner has said so.
        # Every level, with the grass, 2026-12-05.
        live = {name for name, spec in levels().items() if spec["scatterLive"]}
        self.assertEqual(live, set(levels()))
        text = GRASS_JS.read_text()
        self.assertIn("(look.scatterLive || !PUBLIC_HOST || GRASS.forced !== null)", text)

    def test_each_scatter_map_is_a_metre_a_pixel_rgb(self) -> None:
        for name, spec in levels().items():
            if not spec["scatter"]:
                continue
            scene = json.loads((level_dir(name) / "scene.json").read_text())
            img = Image.open(level_dir(name) / spec["scatter"])
            world = int(round(scene["worldSize"]))
            self.assertEqual(img.size, (world, world), name)
            self.assertEqual(img.mode, "RGB", name)
            # Red rocks (rubble along the walls on a bombed town), blue
            # flowers (a few on a 1945 battlefield like Iwo Jima, none in
            # the desert or the snow); green kept for shrubs.
            # A level with rubble pieces keeps its stones few ("more debris,
            # less rocks in Berlin").
            self.assertGreater(img.getchannel("R").getextrema()[1], 40 if spec.get("rubbleMap") else 100, name)
            if name in ("bocage", "iwo_jima"):
                self.assertGreater(img.getchannel("B").getextrema()[1], 0, name)

    def test_starter_maps_keep_out_of_water_roads_and_bases(self) -> None:
        # The owner, 2026-12-05: "roads and bases should be empty ... never
        # put anything in water"; on Berlin "rubble along buildings, not in
        # the middle of the road" (grass/paint_levels.py).
        import sys
        import numpy as np
        sys.path.insert(0, str(VIEWER.parent / "grass"))
        import make_grass_maps as mg
        import paint_levels as pl
        for name in ("berlin", "aberdeen", "telemark"):
            d = level_dir(name)
            scene = json.loads((d / "scene.json").read_text())
            size = int(round(scene["worldSize"]))
            hgt, _ = mg.heights_1m(d, scene, size)
            wet = hgt < float(scene.get("waterLevel") or 0.0)
            g = np.asarray(Image.open(d / "terrain" / "grass.png"))[..., 0]
            sc = np.asarray(Image.open(d / "terrain" / "scatter.png"))
            self.assertEqual(int(((g > 0) | (sc[..., 0] > 0) | (sc[..., 2] > 0))[wet].sum()), 0, name)
            for cp in scene.get("controlPoints") or []:
                x, _, z = cp["position"]
                c, r = int(round(x)), int(round(z + size))
                if 0 <= r < size and 0 <= c < size:
                    self.assertEqual(int(g[r, c]), 0, (name, cp["name"]))
                    self.assertEqual(int(sc[r, c, 0]), 0, (name, cp["name"]))
        # Berlin: rubble hugs the walls; out in a street, none.
        d = level_dir("berlin")
        sc = np.asarray(Image.open(d / "terrain" / "rubble.png"))
        self.assertGreater(int(sc.max()), 150)
        self.assertEqual(pl.RUBBLE_ROAD_M, 2.5)

    def test_rubble_pieces_are_ten_and_never_side_by_side(self) -> None:
        # The owner, 2026-12-05: "make like 10 or something objects for rubble
        # ... rubble need textures, make it random so it's not the same object
        # multiple times right beside eachother" (make_rubble_blender.py).
        import numpy as np
        model = json.loads((SHARED / "rubble.json").read_text())
        n = len(model["variant"])
        self.assertEqual(model["pieces"], 19)
        self.assertEqual(sorted(set(model["variant"])), list(range(19)))
        self.assertEqual(len(model["position"]), 3 * n)
        self.assertEqual(len(model["uv"]), 2 * n)
        self.assertEqual(len(model["mat"]), n)
        self.assertLess(max(model["index"]), n)
        self.assertLessEqual(n, 4500)   # one nineteenth runs a cell: keep it lean
        # "small enough for it to be natural to walk over and lay down around
        # without the camera clipping through them": ankle high, half a metre.
        pos = np.array(model["position"]).reshape(-1, 3)
        var = np.array(model["variant"])
        for v in range(19):
            p = pos[var == v]
            self.assertLessEqual(p[:, 1].max(), 0.151, v)
            self.assertGreaterEqual(p[:, 1].min(), -1e-3, v)
            self.assertLessEqual(max(np.ptp(p[:, 0]), np.ptp(p[:, 2])), 0.66, v)
        self.assertIn("float s = mix( 0.75, 1.0, big ) * mix( 0.9, 1.1, gRand( seed ) );", GRASS_JS.read_text())
        # "some of them had flipped normals": every piece wound outward (the
        # page draws front faces only), and never mirrored on the page.
        tri = np.array(model["index"]).reshape(-1, 3)
        a, b, c = pos[tri[:, 0]], pos[tri[:, 1]], pos[tri[:, 2]]
        vol = np.einsum("ij,ij->i", a, np.cross(b, c)) / 6.0
        for v in range(19):
            self.assertGreater(vol[var[tri[:, 0]] == v].sum(), 0.0, v)
        self.assertNotIn("p.z = -p.z", GRASS_JS.read_text())
        self.assertTrue({"brick", "concrete", "wood"} <= set(model["mats"]))
        text = GRASS_JS.read_text()
        atlas = Image.open(SHARED / "rubble.jpg")
        self.assertEqual(atlas.size, (4 * model["tile"], 2 * model["tile"]))
        # The pick by cell, as RUBBLE_VERTEX makes it: no neighbour alike.
        text = GRASS_JS.read_text()
        self.assertIn("int r0 = ( int( uVariant ) - 3 * cx - b.y - int( uSalt ) + 1000000 * np ) % np;", text)
        x, z = np.mgrid[-40:40, -40:40]
        pick = (3 * x + z) % 19
        for dx, dz in ((1, 0), (0, 1), (1, 1), (1, -1)):
            self.assertFalse((pick == np.roll(np.roll(pick, dx, 0), dz, 1))[2:-2, 2:-2].any(), (dx, dz))
        # Every level that names a rubble map has one, a metre a pixel, none
        # of it in water.
        import sys
        sys.path.insert(0, str(VIEWER.parent / "grass"))
        import make_grass_maps as mg
        named = [k for k, spec in levels().items() if spec.get("rubbleMap")]
        self.assertTrue({"berlin", "stalingrad", "kharkov"} <= set(named))
        for name in named:
            d = level_dir(name)
            scene = json.loads((d / "scene.json").read_text())
            size = int(round(scene["worldSize"]))
            img = np.asarray(Image.open(d / levels()[name]["rubbleMap"]))
            self.assertEqual(img.shape[:2], (size, size), name)
            self.assertGreater(int(img.max()), 100, name)
        d = level_dir("berlin")
        scene = json.loads((d / "scene.json").read_text())
        hgt, _ = mg.heights_1m(d, scene, 2048)
        img = np.asarray(Image.open(d / "terrain" / "rubble.png"))
        self.assertEqual(int((img > 0)[hgt < float(scene["waterLevel"])].sum()), 0)

    def test_the_flower_and_rocks_are_whole(self) -> None:
        flower = json.loads((SHARED / "flower.json").read_text())
        n = len(flower["position"]) // 3
        self.assertEqual(len(flower["part"]), n)
        self.assertLess(max(flower["index"]), n)
        self.assertLessEqual(n, 16)   # a flower grid is ~6,700 cells
        rocks = json.loads((SHARED / "rocks.json").read_text())
        n = len(rocks["position"]) // 3
        self.assertEqual(len(rocks["variant"]), n)
        self.assertEqual(set(rocks["variant"]), {0, 1, 2})
        self.assertEqual(len(rocks["index"]) % 3, 0)
        self.assertLess(max(rocks["index"]), n)
        self.assertLessEqual(n, 3 * 42)
        stone = Image.open(SHARED / "stone.jpg")
        self.assertEqual(stone.size, (256, 256))
        # A rock's vertices of a stone the cell did not pick leave first.
        self.assertIn("if ( want >= 0.0 && float( gHash( seed ^ 0x9e3779b9u ) % 3u ) != want ) return false;",
                      GRASS_JS.read_text())

    def test_a_colour_level_grows_none_on_steep_slopes(self) -> None:
        # The owner, 2026-12-04: no grass on hills too steep ("usually rocks
        # and cliffs irl"). make_grass_maps.py COLOUR_LEVELS: none past the
        # profile's slope; rocks there instead.
        import sys
        sys.path.insert(0, str(VIEWER.parent / "grass"))
        import make_grass_maps as m
        for name, prof in m.COLOUR_LEVELS.items():
            spec = levels().get(name)
            if not spec:
                continue
            level_dir = VIEWER / "maps" / name
            scene = json.loads((level_dir / "scene.json").read_text())
            size = int(round(scene["worldSize"]))
            hgt, slope = m.heights_1m(level_dir, scene, size)
            import numpy as np
            red = np.asarray(Image.open(level_dir / spec["density"]))[..., 0]
            # On land: the sea floor's slopes grow nothing either way.
            steep = (slope > prof["slope"][1] + 1.0) & (hgt > float(scene.get("waterLevel") or 0.0) + 0.3)
            self.assertGreater(int(steep.sum()), 1000, name)
            self.assertEqual(int(red[steep].max()), 0, name)
            # More rocks on the steep ground than in the grass (leaving out the
            # made ground the profile keeps bare: roads, the beaches' drop).
            rocks = np.asarray(Image.open(level_dir / spec["scatter"]))[..., 0]
            mats = scene["terrain"]["materials"]
            ids = np.flipud(np.asarray(Image.open(level_dir / mats["image"]))[..., 0])
            labels = {int(k): v.strip().lower() for k, v in mats["labels"].items()}
            bare_ids = [k for k, v in labels.items() if any(n in v and s == 0 for n, s in prof.get("ground", {}).items())]
            cell = size // ids.shape[0]
            kept = ~np.kron(np.isin(ids, bare_ids), np.ones((cell, cell), bool))
            self.assertGreater(float(rocks[steep & kept].mean()), float(rocks[~steep & (red > 0)].mean()), name)

    def test_a_colour_level_keeps_its_roads_strip_and_guns_clear(self) -> None:
        # The owner, 2026-12-04: grass grew on Iwo Jima's roads, airstrip and
        # bases. The material map's made ground (a profile `ground` share of
        # 0: "dry dirt" there) holds no grass, rocks or flowers, and every
        # spawn and flag stands in a clearing.
        import sys
        import numpy as np
        sys.path.insert(0, str(VIEWER.parent / "grass"))
        import make_grass_maps as m
        for name, prof in m.COLOUR_LEVELS.items():
            spec = levels().get(name)
            if not spec:
                continue
            level_dir = VIEWER / "maps" / name
            scene = json.loads((level_dir / "scene.json").read_text())
            mats = scene["terrain"]["materials"]
            ids = np.flipud(np.asarray(Image.open(level_dir / mats["image"]))[..., 0])
            labels = {int(k): v.strip().lower() for k, v in mats["labels"].items()}
            bare_ids = [k for k, v in labels.items() if any(n in v and s == 0 for n, s in prof["ground"].items())]
            self.assertTrue(bare_ids, name)
            cell = int(round(scene["worldSize"])) // ids.shape[0]
            bare = np.kron(np.isin(ids, bare_ids), np.ones((cell, cell), bool))
            grass = np.asarray(Image.open(level_dir / spec["density"]))
            scatter = np.asarray(Image.open(level_dir / spec["scatter"]))
            self.assertGreater(int(bare.sum()), 10000, name)
            self.assertEqual(int(grass[..., 0][bare].max()), 0, name)
            self.assertEqual(int(scatter[..., 0][bare].max()), 0, name)
            self.assertEqual(int(scatter[..., 2][bare].max()), 0, name)
            for e in scene["objectSpawns"]:
                x, _, z = e["position"]
                r, c = int(round(z + scene["worldSize"])), int(round(x))
                self.assertLessEqual(int(grass[r - 2:r + 3, c - 2:c + 3, 0].max()), 2, (name, e["vehicle"]))
                self.assertEqual(int(scatter[r - 2:r + 3, c - 2:c + 3, 0].max()), 0, (name, e["vehicle"]))

    def test_height_varies_round_the_average_and_width_is_its_own(self) -> None:
        # The owner, 2026-12-04: height is the average, with a variation
        # round it, and a width so tall grass is not stretched. The defaults
        # are the shapes as made (tufts 0.8..1.2, cards 0.85..1.15).
        text = GRASS_JS.read_text()
        self.assertIn("variation: 0.2, width: 1.0,", text)
        self.assertIn("float hs = max( 0.15, 1.0 + uShape.x * ( 2.0 * gRand( seed ) - 1.0 ) ) * uHeight;", text)
        self.assertIn("float hs = max( 0.15, 1.0 + 0.75 * uShape.x * ( 2.0 * gRand( seed ) - 1.0 ) ) * uHeight;", text)
        self.assertIn("p *= vec3( s * wide * uShape.y, s * hs * tall, s * wide * uShape.y );", text)
        self.assertIn("float w = 1.0 * s * wide * uShape.y", text)
        tuner = (VIEWER / "grass-tuner.js").read_text()
        self.assertIn("['variation', 'Height variation'", tuner)
        self.assertIn("['width', 'Width'", tuner)

    def test_the_tuner_stays_off_the_public_site(self) -> None:
        # grass-tuner.js (`?grasstune`) keeps its overrides in localStorage;
        # 1942reforged.com never reads them, so the live look is LEVELS alone.
        text = GRASS_JS.read_text()
        self.assertIn("if (PUBLIC_HOST || typeof localStorage === 'undefined') return {};", text)
        self.assertIn("const tune = PUBLIC_HOST ? null : TUNE.all[dir];", text)
        self.assertIn("if (listed && !listed.live && PUBLIC_HOST && GRASS.forced === null) return null;", text)
        self.assertIn("has('grasstune') && !/(^|\\.)1942reforged\\.com$/i.test(location.hostname)", (VIEWER / "map.html").read_text())
        self.assertTrue((VIEWER / "grass-tuner.js").exists())

    def test_el_alamein_has_no_flower_cells(self) -> None:
        # The viewer skips this grid. Restore it if a newer mask adds flowers.
        with Image.open(level_dir("el_alamein") / "terrain" / "scatter.png") as image:
            self.assertEqual(image.getchannel("B").getextrema(), (0, 0))

    def test_the_setting_is_kept(self) -> None:
        settings = (VIEWER / "video-settings.js").read_text()
        self.assertRegex(settings, r"\n  grass: 1,")
        self.assertIn("grass: clampInt(v.grass, 0, 2, DEFAULT_VIDEO.grass)", settings)
        self.assertIn("setGrassQuality", (VIEWER / "video-apply.js").read_text())
        self.assertIn("label: 'Grass'", (VIEWER / "ui" / "options-modern.js").read_text())


if __name__ == "__main__":
    unittest.main()
