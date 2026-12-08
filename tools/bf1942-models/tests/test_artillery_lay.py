"""`viewer-4x/artillery-lay.js`: the lay that puts a shell on a marked point.

Without drag the low arc is the textbook one; with drag the lay's own flight
comes back to the target's height at the target's range; past the shell's
reach there is no lay. And the artillery rows in `ballistics.js` keep out of
the tank sight.
"""

from __future__ import annotations

import json
import math
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"


class ArtilleryLayTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        script = """
          const lay = await import(process.argv[1]);
          const vac = { speed: 100, gravity: 9.81, lift: 0, k: 0 };
          const priest = { speed: 198, gravity: 9.81, lift: 0.875 * 9.81 / 30, k: 1.06e-4 };
          const a = lay.layFor(vac, [0, 0, 0], [500, 0, 0]);
          const b = lay.layFor(priest, [10, 60, 10], [-1000, 40, 300]);
          console.log(JSON.stringify({
            vacElev: a.elev, vacBearing: a.bearing,
            dragElev: b.elev, dragBearing: b.bearing, dragRange: b.range,
            dragHeight: lay.heightAt(priest, b.elev, b.range),
            dir: lay.layDirection(b),
            far: lay.layFor(priest, [0, 0, 0], [0, 0, -9000]),
            // The high arc at charge 1 lands past 2.5 km: none at 600 m.
            highNear: lay.layFor(priest, [0, 0, 0], [0, 0, -600], 65 * Math.PI / 180, { high: true }),
            // A reduced charge drops a 60 degree shell on 600 m, 20 m down.
            charge: lay.chargeFor(priest, [0, 0, 0], [0, -20, -600], Math.PI / 3, 80),
            chargeHeight: (() => { const v = lay.chargeFor(priest, [0, 0, 0], [0, -20, -600], Math.PI / 3, 80);
              return lay.heightAt({ ...priest, speed: v }, Math.PI / 3, 600); })(),
            // A ridge 20 m tall halfway: the low arc meets it, the lob clears it.
            lowClears: lay.clearsGround(priest, [0, 0, 0], lay.layFor(priest, [0, 0, 0], [0, 0, -600]),
              (x, z) => (Math.abs(z + 300) < 20 ? 20 : -1)),
            lobClears: lay.clearsGround({ ...priest, speed: lay.chargeFor(priest, [0, 0, 0], [0, 0, -600], Math.PI / 3, 80) },
              [0, 0, 0], { bearing: 0, elev: Math.PI / 3, range: 600 }, (x, z) => (Math.abs(z + 300) < 20 ? 20 : -1)),
          }));
        """
        out = subprocess.run(["node", "--input-type=module", "-e", script,
                              (VIEWER / "artillery-lay.js").as_uri()],
                             capture_output=True, text=True, timeout=60, check=False)
        if out.returncode != 0:
            raise AssertionError(out.stderr)
        cls.out = json.loads(out.stdout)

    def test_without_drag_it_is_the_low_arc(self) -> None:
        want = 0.5 * math.asin(500 * 9.81 / 100 ** 2)
        self.assertAlmostEqual(want, self.out["vacElev"], places=3)
        self.assertAlmostEqual(math.pi / 2, self.out["vacBearing"], places=6)

    def test_with_drag_the_shell_comes_down_on_the_target(self) -> None:
        self.assertAlmostEqual(-20.0, self.out["dragHeight"], delta=0.05)
        self.assertAlmostEqual(math.hypot(1010, 290), self.out["dragRange"], places=6)
        x, y, z = self.out["dir"]
        self.assertAlmostEqual(1.0, math.sqrt(x * x + y * y + z * z), places=9)
        self.assertAlmostEqual(self.out["dragBearing"], math.atan2(x, -z), places=9)

    def test_past_its_reach_there_is_no_lay(self) -> None:
        self.assertIsNone(self.out["far"])

    def test_a_high_arc_over_a_ridge_takes_a_reduced_charge(self) -> None:
        self.assertIsNone(self.out["highNear"])
        self.assertTrue(80 < self.out["charge"] < 198)
        self.assertAlmostEqual(-20.0, self.out["chargeHeight"], delta=0.05)
        self.assertFalse(self.out["lowClears"])
        self.assertTrue(self.out["lobClears"])

    def test_artillery_rows_keep_out_of_the_tank_sight(self) -> None:
        text = (VIEWER / "ballistics.js").read_text()
        for name in ("priestcannon", "wespecannon", "defgungunbarrel", "at25gun"):
            row = next(line for line in text.splitlines() if f"/^{name}(" in line)
            self.assertIn("sight: false", row, name)
        self.assertIn("tankGunRow(g)?.sight !== false", (VIEWER / "tank-sight.js").read_text())


if __name__ == "__main__":
    unittest.main()
