"""`viewer-4x/weapon-tuning.js`: the stationary guns' ready rack.

The Pak 40, AT25 and Defgun fire at a crew's rate from a magazine of 10 with a
30 s restock in place of retail's 500-round belt; other weapons are left alone,
and `?weapontune=0` (the `on` switch) keeps retail's numbers.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"


class WeaponTuningTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        script = """
          const t = await import(process.argv[1]);
          const json = () => ({ nodes: [
            { name: 'Pak40Gun', extras: { fireArms: { roundOfFire: 0.35, magSize: 500, numOfMag: 1, reloadTime: 0.35 } } },
            { name: 'SomeMG', extras: { fireArms: { roundOfFire: 10, magSize: 100, numOfMag: 3, reloadTime: 4 } } },
          ] });
          const tuned = t.tuneWeaponJson(json());
          t.WEAPON_TUNING.on = false;
          const retail = t.tuneWeaponJson(json());
          console.log(JSON.stringify({ tuned: tuned.nodes.map(n => n.extras.fireArms),
                                       retail: retail.nodes.map(n => n.extras.fireArms) }));
        """
        out = subprocess.run(["node", "--input-type=module", "-e", script,
                              (VIEWER / "weapon-tuning.js").as_uri()],
                             capture_output=True, text=True, timeout=60, check=False)
        if out.returncode != 0:
            raise AssertionError(out.stderr)
        cls.out = json.loads(out.stdout)

    def test_the_gun_gets_a_ready_rack(self) -> None:
        pak = self.out["tuned"][0]
        self.assertEqual(10, pak["magSize"])
        self.assertEqual(30, pak["reloadTime"])
        self.assertAlmostEqual(5.0, 1 / pak["roundOfFire"])
        self.assertGreater(pak["numOfMag"], 100)

    def test_other_weapons_and_retail_are_left_alone(self) -> None:
        self.assertEqual(100, self.out["tuned"][1]["magSize"])
        self.assertEqual(500, self.out["retail"][0]["magSize"])


if __name__ == "__main__":
    unittest.main()
