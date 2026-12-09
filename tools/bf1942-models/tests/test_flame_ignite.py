"""The M2 lights before it pours (viewer-4x/flame-ignite.js, gun-cycle.js;
features/m2-flamethrower): no gel round for `FLAME_IGNITE.delay` s after the
trigger goes down, a tap shorter than that fires nothing, and every other gun
fires on its first tick as before."""

from __future__ import annotations

import json
import math
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parent.parent / "viewer-4x"

SCRIPT = r"""
const { advanceGroups } = await import(process.argv[1] + '/gun-cycle.js');
const { FLAME_IGNITE } = await import(process.argv[1] + '/flame-ignite.js');
const { FLAME_HULL } = await import(process.argv[1] + '/burning.js');
const { vehicleTier } = await import(process.argv[1] + '/blast-tiers.js');
const share = (kind, name) => FLAME_HULL[vehicleTier(kind, name)] ?? 0;
function run(gel, ticks, { left = Infinity, hook = true } = {}) {
  const events = [], shots = [];
  let tick = 0, rounds = left;
  const group = { emitters: [], firing: true, cooldown: 0, recoil: null, node: { userData: {} },
                  stats: { roundOfFire: 10, projectile: gel ? { flameGel: {} } : {} } };
  const guns = { groups: [group], roundsLeft: () => rounds,
                 fireShot: () => { shots.push(tick); rounds -= 1; } };
  if (hook) guns.onIgnite = (g, what) => events.push([what, tick]);
  for (tick = 0; tick < 40; tick++) {
    group.firing = tick < ticks;
    advanceGroups(guns, 1 / 30);
  }
  return { events, shots };
}
console.log(JSON.stringify({
  delay: FLAME_IGNITE.delay,
  held: run(true, 30), tap: run(true, 5), plain: run(false, 30),
  noHook: run(true, 30, { hook: false }),
  hull: { jeep: share('ground', 'Willys'), corsair: share('air', 'Corsair'), parked: share(null, 'Corsair'),
          sherman: share('tank', 'Sherman'), mg: share('gun', 'Stationary_mg42'), ship: share('ship', 'Yamato'),
          flak: share('gun', 'Flak38') }, dry: run(true, 30, { left: 3 }),
}));
"""


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class FlameIgniteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        got = subprocess.run(["node", "--input-type=module", "-e", SCRIPT, str(VIEWER)],
                             capture_output=True, text=True, check=True)
        cls.r = json.loads(got.stdout)

    def test_a_held_pull_lights_then_pours_then_stops(self) -> None:
        # The tick the trigger goes down counts as the first of the delay.
        held, lit = self.r["held"], math.ceil(self.r["delay"] * 30) - 1
        self.assertEqual(["ignite", "lit", "stop"], [e[0] for e in held["events"]])
        self.assertEqual(lit, held["shots"][0], "the first round waits out the delay")
        self.assertEqual(lit, held["events"][1][1])
        self.assertEqual(30, held["events"][2][1], "stops on the tick the trigger is up")

    def test_a_tap_fizzles_with_no_round(self) -> None:
        self.assertEqual([], self.r["tap"]["shots"])
        self.assertEqual(["ignite", "fizzle"], [e[0] for e in self.r["tap"]["events"]])

    def test_other_guns_and_pages_without_the_hook_fire_at_once(self) -> None:
        self.assertEqual(0, self.r["plain"]["shots"][0])
        self.assertEqual([], self.r["plain"]["events"])
        self.assertEqual(0, self.r["noHook"]["shots"][0])

    def test_an_empty_tank_stops_the_stream_once(self) -> None:
        dry = self.r["dry"]
        self.assertEqual(3, len(dry["shots"]))
        self.assertEqual(["ignite", "lit", "stop"], [e[0] for e in dry["events"]])

    def test_gel_wrecks_soft_hulls_and_not_armour(self) -> None:
        # Local mod (burning.js FLAME_HULL): half the 80-round tank wrecks a
        # jeep or a plane; tanks, ships and bare machine guns take nothing.
        hull = self.r["hull"]
        for name in ("jeep", "corsair", "parked"):
            self.assertAlmostEqual(1 / 40, hull[name], msg=name)
        self.assertAlmostEqual(1 / 80, hull["flak"])
        for name in ("sherman", "mg", "ship"):
            self.assertEqual(0, hull[name], name)


if __name__ == "__main__":
    unittest.main()
