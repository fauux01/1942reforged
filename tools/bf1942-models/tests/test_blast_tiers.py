"""Graded blasts (viewer-4x/blast-tiers.js, features/blast-effects).
`blast_tiers_harness.mjs` runs the classifier in node over vanilla's
projectiles, as the models carry them."""

from __future__ import annotations

import re
import json
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
HARNESS = HERE / "blast_tiers_harness.mjs"
VIEWER = HERE.parent / "viewer-4x"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class BlastTierTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60)
        if run.returncode != 0:
            raise AssertionError(run.stderr)
        cls.r = json.loads(run.stdout)

    def tier(self, template, radius, material2):
        return self.r["tiers"][f"{template}|{radius}|{material2}".replace("None", "null")]

    def test_a_grenade_is_a_grenade_though_its_splash_is_an_artillery_shells(self) -> None:
        # Both 15 m: the radius alone cannot tell them apart.
        self.assertEqual(self.tier("GrenadeAxisProjectile", 15, 205), "grenade")
        self.assertEqual(self.tier("PriestProjectile", 15, 201), "artillery")
        self.assertEqual(self.tier("LandmineProjectile", 4, 232), "grenade")

    def test_guns_by_what_carries_them(self) -> None:
        self.assertEqual(self.tier("TigerProjectile", 10, 207), "tankShell")
        self.assertEqual(self.tier("Pak40Projectile", 10, 134), "tankShell")
        self.assertEqual(self.tier("FletcherProjectile", 10, 208), "shipShell")
        self.assertEqual(self.tier("YamatoFatProjectile", 20, 209), "shipShell")
        self.assertEqual(self.tier("BazookaProjectile", 4, 200), "rocket")

    def test_a_warships_anti_aircraft_round_is_flak_not_a_shell(self) -> None:
        self.assertEqual(self.tier("YamatoProjectile", 15, 199), "flak")
        self.assertEqual(self.tier("AA_POW_Projectile", 15, 199), "flak")

    def test_bombs_small_and_heavy(self) -> None:
        self.assertEqual(self.tier("DiveBomberBomb", 20, 202), "bomb")
        self.assertEqual(self.tier("HeavyBomberBomb", 30, 204), "heavyBomb")

    def test_smoke_is_no_blast(self) -> None:
        self.assertIsNone(self.tier("SmokeGrenadeProjectile", 1, 199))

    def test_no_template_falls_back_on_the_radius(self) -> None:
        self.assertEqual(self.tier(None, 10, None), "tankShell")
        self.assertEqual(self.tier(None, 30, None), "heavyBomb")

    def test_hulls_by_kind_or_name(self) -> None:
        v = self.r["vehicles"]
        self.assertEqual(v["air"], "vehiclePlane")
        self.assertEqual(v["tank"], "vehicleTank")
        self.assertEqual(v["tigerByName"], "vehicleTank")
        self.assertEqual(v["jeep"], "vehicleLight")
        self.assertEqual(v["lct"], "vehicleShip")
        # A stationary MG dies with nothing (retail has no death effect on
        # it); the AA guns with a small gas burst, and neither burns.
        self.assertIsNone(v["mg42"])
        self.assertIsNone(v["browningByName"])
        self.assertEqual(v["flak"], "gunMount")
        self.assertEqual(v["aaByName"], "gunMount")
        self.assertNotIn("gunMount", self.r["burns"])
        # Nor does it hurt the men round it: map.html's hullDeathBlast skips
        # a hull whose tier is none, and vehicle-wrecks.js says what it was.
        html = (VIEWER / "map.html").read_text()
        self.assertRegex(html, r"get hullDeathBlast\(\) \{ return \(v, at, by, how = null\) =>\s*how && !how\.plane && vehicleTier\(how\.kind, how\.name \?\? ''\) === null \? \[\]")
        self.assertIn("vehicle.lastHitPlayer ?? null, burnHow);", (VIEWER / "vehicle-wrecks.js").read_text())

    def test_each_tier_up_draws_bigger(self) -> None:
        for key in ("fire", "column"):
            sizes = self.r[key]
            self.assertEqual(sizes, sorted(sizes), key)

    def test_retail_keeps_its_fireball_and_drops_its_glow_and_clouds(self) -> None:
        skip = dict(self.r["skip"])
        self.assertTrue(skip["Em_ExplGranade_flash"])
        self.assertTrue(skip["Em_ExplAni_Smoke"])
        self.assertTrue(skip["Em_ExplBombBig_Cloud"])
        self.assertFalse(skip["Em_Explani01"])
        self.assertFalse(skip["Em_ExplBombBig_Fire"])
        self.assertFalse(skip["Em_ExplBombBig_ShockW"])

    def test_the_page_wires_it_and_the_atlas_ships(self) -> None:
        html = (VIEWER / "map.html").read_text()
        self.assertIn("createBlastFx(", html)
        self.assertIn("'blast fx'", html)          # the bench's A/B switch
        self.assertIn("blastFx?.prewarm", html)    # compiled at the warm-up
        self.assertTrue((VIEWER / "ui" / "assets" / "fx" / "blast-atlas.webp").is_file())

    def test_the_flipbook_sheet_ships_and_the_fire_draws_it(self) -> None:
        from PIL import Image
        sheet = VIEWER / self.r["flip"]
        self.assertTrue(sheet.is_file())
        with Image.open(sheet) as im:
            self.assertEqual(im.size, (3072, 3072))   # 8 x 8 cells of 384 px (Explosion02HD, 2026-12-17)
        fx = (VIEWER / "blast-fx.js").read_text()
        self.assertIn("MODE_FLIP", fx)
        self.assertIn("createBlastVolume(", fx)

    def test_the_volume_is_capped_by_what_it_covers(self) -> None:
        # A screen-filling volume nearly doubled the frame's GPU time: only
        # mid-sized ones, few of them, and never one bigger than the total.
        v = self.r["volume"]
        self.assertLessEqual(v["max"], 3)
        self.assertLess(v["minCover"], v["maxCover"])
        self.assertLessEqual(v["maxCover"], v["totalCover"])
        self.assertLessEqual(v["totalCover"], 0.35)


    def test_every_drawn_fire_is_a_flame_volume(self) -> None:
        # The owner did not want the sprite tongues (a still picture scaled
        # up and down): every fire as far as fires are drawn is a volume, and
        # the tongues come only with ?blastflame=0.
        f = self.r["flames"]
        self.assertTrue(f["on"])
        self.assertGreaterEqual(f["max"], 12)
        self.assertLessEqual(f["max"], 24)
        fx = (VIEWER / "blast-fx.js").read_text()
        # As far as stepSources draws a fire at all (`near(..., 450)`).
        self.assertIn("if (!near(s.x, s.y, s.z, 450)) continue;", fx)
        self.assertGreaterEqual(f["range"], 450)
        self.assertIn("createBlastFlames", fx)
        self.assertIn("s.carryF += BLAST_FX.flames.on ? 0 :", fx)
        self.assertTrue((VIEWER / "blast-flame.js").is_file())

    def test_fire_hurts_at_half_the_wires_rate(self) -> None:
        # The owner, 2026-12-04: "make flames hurt bots and players? Half of
        # what barbed wires take". Wire bills OBSTACLE_DAMAGE a second.
        wire = float(re.search(r"OBSTACLE_DAMAGE = ([\d.]+)", (VIEWER / "obstacle.js").read_text()).group(1))
        html = (VIEWER / "map.html").read_text()
        m = re.search(r"const FIRE_DAMAGE = \{ hp: ([\d.]+), every: ([\d.]+) \}", html)
        self.assertIsNotNone(m)
        self.assertAlmostEqual(float(m.group(1)) / float(m.group(2)), wire / 2)
        self.assertIn("  fireContacts(step);", html)
        self.assertIn("burningAt,", (VIEWER / "blast-fx.js").read_text())

    def test_flames_rise_straight_up(self) -> None:
        # Leaning 0.18 x the wind a metre, a Berlin breeze laid the flames
        # over by 40 degrees (the owner, 2026-12-04: "why does the flames go
        # sideways"); the smoke still drifts on the wind.
        flame = (VIEWER / "blast-flame.js").read_text()
        self.assertNotIn("uWind.xz * 0.18", flame)
        self.assertNotIn("wind?.x ?? 0) * 0.18", flame)

    def test_a_hulls_ground_fires_are_beside_it(self) -> None:
        # Spread from the middle, some burned under a half-track's belly and
        # licked out between its wheels.
        tiers = (VIEWER / "blast-tiers.js").read_text()
        for name in ("vehicleLight", "vehicleTank"):
            block = tiers.split(f"  {name}: {{", 1)[1].split("\n  },", 1)[0]
            self.assertRegex(block, r"ground: \{[^}]*out: 0\.[89]")
        self.assertIn("rand(f.out ?? 0.3, 1)", (VIEWER / "blast-fx.js").read_text())

    def test_the_warm_up_compiles_what_play_draws(self) -> None:
        # Pools compiled without the ground-fog defines compiled a program
        # play never used; the volumes compiled again at their first fire.
        html = (VIEWER / "map.html").read_text()
        self.assertRegex(html, r"tagLateFog\(obj\);\s*compile\(obj\)")
        # WebGPU has no sync compile (r169): the level's warm-up builds them there, hidden ones included.
        self.assertIn("const compile = (obj) => { if (GPU) level.warmSubtree(obj, camera, scene); else renderer.compile(obj, camera, scene); };", html)


    def test_every_wreck_fire_has_flames_and_smoke(self) -> None:
        # A burn spec without them put NaN into the fire's light, and every
        # lit surface went black; blast-fx.js burn() now refuses one.
        self.assertTrue(self.r["burns"])
        for tier, b in self.r["burns"].items():
            self.assertGreater(b["flames"], 0, tier)
            self.assertGreaterEqual(b["smoke"], 0, tier)
            self.assertGreater(b["life"], 0, tier)


    def test_the_blasts_take_the_games_fog(self) -> None:
        # The owner: far away they must take both the ground fog and the
        # distance fog. Each blast shader runs three's fog chunk (post-fx.js
        # rebuilt it with the height and ground fog), none a fog of its own.
        for name in ("blast-fx.js", "blast-volume.js", "blast-flame.js"):
            src = (VIEWER / name).read_text()
            self.assertIn("BLAST_FOG_FRAGMENT", src, name)
            self.assertIn("fog: true", src, name)
            self.assertNotIn("smoothstep( uFog.x", src, name)
        fog = (VIEWER / "blast-fog.js").read_text()
        self.assertIn("#include <fog_fragment>", fog)
        self.assertIn("GROUND_FOG_FX", fog)


    def test_the_volumes_stop_at_the_world(self) -> None:
        # The owner: the flames read as "an overlay" on the tank. Each ray of
        # a flame or fireball stops at the world's depth (post-fx.js
        # lateDepth), so the hull hides what is behind and inside it.
        for name in ("blast-flame.js", "blast-volume.js"):
            src = (VIEWER / name).read_text()
            self.assertIn("sceneRayLimit( rd )", src, name)
            self.assertIn("blastDepthUniforms()", src, name)
        self.assertIn("fx.lateDepth = ", (VIEWER / "post-fx.js").read_text())
        html = (VIEWER / "map.html").read_text()
        self.assertIn("blastFx.setDepth(postFx?.lateDepth?.()", html)


class FlipbookExrTests(unittest.TestCase):
    """make_blast_flipbook.py reads the owner's EXRs, whose channel list is
    declared 18 bytes short; stock readers (Blender among them) refuse them."""

    def test_reads_an_exr_with_a_short_channel_list(self) -> None:
        try:
            import numpy as np
        except ImportError:
            self.skipTest("numpy is not installed")
        sys.path.insert(0, str(HERE.parent))
        from make_blast_flipbook import read_exr

        w = h = 2
        def attr(name, typ, data, size=None):
            return name.encode() + b"\0" + typ.encode() + b"\0" + struct.pack("<i", len(data) if size is None else size) + data
        chans = b"".join(c.encode() + b"\0" + struct.pack("<i", 1) + b"\0\0\0\0" + struct.pack("<ii", 1, 1) for c in "ABGR") + b"\0"
        header = b"\x76\x2f\x31\x01" + struct.pack("<i", 2)
        header += attr("channels", "chlist", chans, size=len(chans) - 18)
        header += attr("compression", "compression", b"\0")
        header += attr("dataWindow", "box2i", struct.pack("<4i", 0, 0, w - 1, h - 1))
        header += b"\0"
        rows = []
        for y in range(h):
            # A, B, G, R planes, w halves each.
            planes = np.array([[1, 1], [0.1, 0.2], [0.3, 0.4], [y + 0.5, y + 0.5]], np.float16)
            rows.append(struct.pack("<ii", y, planes.nbytes) + planes.tobytes())
        table_at = len(header)
        offsets, at = [], table_at + 8 * h
        for r in rows:
            offsets.append(at); at += len(r)
        data = header + struct.pack(f"<{h}Q", *offsets) + b"".join(rows)
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "t.exr"
            p.write_bytes(data)
            a = read_exr(p)
        self.assertEqual(a.shape, (2, 2, 4))
        self.assertAlmostEqual(float(a[1, 0, 0]), 1.5, places=2)   # R of row 1
        self.assertAlmostEqual(float(a[0, 1, 2]), 0.2, places=2)   # B
        self.assertAlmostEqual(float(a[0, 0, 3]), 1.0, places=2)   # A


if __name__ == "__main__":
    unittest.main()
