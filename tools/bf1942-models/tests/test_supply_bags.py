"""`viewer-4x/supply-bags.js`: the thrown medic and ammo bags' rules
(features/supply-bags). One shared pool every man draws on, nobody served who
needs nothing, the bag gone when empty or old, one RESUPPLY per man per bag
and none to the thrower, and the carry count with its map-depot restock.

`supply-bags.js`, `supply.js` and `armor.js` import no three.js and no DOM,
so node runs them straight from the tree.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"

HARNESS = r"""
import { SupplyBag, BagCarry, SUPPLY_BAGS, bagKindForWeapons } from '%(viewer)s/supply-bags.js';
import { SupplyField, SupplyDepot } from '%(viewer)s/supply.js';
import { Armor } from '%(viewer)s/armor.js';
const out = {};
const hurt = (id, hp) => { const a = new Armor(100); a.applyDamage(100 - hp); return { id, x: 0, y: 0, z: 0, team: 1, armor: a, results: [] }; };

// Medic bag: two hurt men share one 150 HP pool; a full man takes nothing.
{
  const heals = [];
  const bag = new SupplyBag('medic', { x: 0, y: 0, z: 0 }, { owner: 'm', team: 1, hooks: { onHeal: (o, t, h) => heals.push([o, t, h]) } });
  const field = new SupplyField([bag]);
  const men = [hurt('a', 10), hurt('b', 10), hurt('c', 100), { ...hurt('e', 10), team: 2 }];
  let t = 0;
  while (!bag.ended && t < 60) { field.update(0.5, { soldiers: () => men, hulls: () => [] }); bag.advance(0.5); t += 0.5; }
  out.medic = { t, pool: bag.pool, a: men[0].armor.hitPoints, b: men[1].armor.hitPoints, c: men[2].armor.hitPoints,
    enemy: men[3].armor.hitPoints, healed: heals.reduce((s, h) => s + h[2], 0), owners: [...new Set(heals.map(h => h[0]))] };
}
// Ammo bag: 12 gives, one RESUPPLY per man, none to the thrower.
{
  const paid = [];
  const bag = new SupplyBag('ammo', { x: 0, y: 0, z: 0 }, { owner: 'e', team: 1, hooks: { onResupply: (o, t) => paid.push(t) } });
  const field = new SupplyField([bag]);
  const man = id => ({ id, x: 0, y: 0, z: 0, team: 1, armor: new Armor(100), results: [], refillAmmo: () => true });
  const full = { ...man('full'), refillAmmo: () => false };
  const men = [man('e'), man('x'), man('y'), full];
  let cycles = 0;
  while (!bag.ended && cycles < 100) { field.update(0.5, { soldiers: () => men, hulls: () => [] }); cycles++; }
  out.ammo = { cycles, pool: bag.pool, paid, pruned: (field.update(0.5, { soldiers: () => [], hulls: () => [] }), field.depots.length) };
}
// Lifetime: an untouched bag goes at its life.
{
  const bag = new SupplyBag('ammo', { x: 0, y: 0, z: 0 }, { owner: 'e', team: 1 });
  let t = 0; while (!bag.advance(0.5)) t += 0.5;
  out.life = t + 0.5;
}
// Carry: two bags, the cooldown, a restock at an ammo box but not at a bag or a locker.
{
  const c = new BagCarry();
  c.spawned('e', 'ammo');
  const took = [c.take('e', 0), c.take('e', 0.5), c.take('e', 2), c.take('e', 10)];
  const box = new SupplyDepot({ x: 0, y: 0, z: 0 }, { radius: 3, team: 0, ammoTypes: [[1, -1, 15, 0]] });
  const locker = new SupplyDepot({ x: 0, y: 0, z: 0 }, { radius: 3, team: 0, health: [-1, 4, 0] });
  const lying = new SupplyBag('ammo', { x: 0, y: 0, z: 0 }, { owner: 'e', team: 1 });
  let atBag = 0, atLocker = 0, atBox = 0;
  for (let i = 0; i < 40; i++) { if (c.restockAt('e', [lying], { x: 0, y: 0, z: 0 }, 1, 1)) atBag++; }
  for (let i = 0; i < 40; i++) { if (c.restockAt('e', [locker], { x: 0, y: 0, z: 0 }, 1, 1)) atLocker++; }
  for (let i = 0; i < 40; i++) { if (c.restockAt('e', [box], { x: 0, y: 0, z: 0 }, 1, 1)) atBox++; }
  out.carry = { took, atBag, atLocker, atBox, n: c.count('e') };
  out.kinds = [bagKindForWeapons(['Mp40', 'MedPack']), bagKindForWeapons(['K98', 'RepairPack']), bagKindForWeapons(['Sg44'])];
}
out.config = SUPPLY_BAGS;
console.log(JSON.stringify(out));
"""


class SupplyBagRules(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        proc = subprocess.run(["node", "--input-type=module", "-e", HARNESS % {"viewer": VIEWER.as_posix()}],
                              capture_output=True, text=True, timeout=60)
        if proc.returncode != 0:
            raise AssertionError(proc.stderr)
        cls.out = json.loads(proc.stdout)

    def test_a_medic_bag_shares_its_pool_and_skips_the_full_and_the_enemy(self):
        m = self.out["medic"]
        self.assertLessEqual(m["pool"], 0)
        pool = self.out["config"]["medic"]["pool"]
        self.assertAlmostEqual(m["healed"], pool, places=3)
        self.assertEqual(m["c"], 100)
        self.assertEqual(m["enemy"], 10)
        self.assertAlmostEqual(m["a"] + m["b"], 20 + pool, places=3)
        self.assertEqual(m["owners"], ["m"])
        # Two men drain it at twice the rate.
        self.assertLessEqual(m["t"], pool / (2 * self.out["config"]["medic"]["rate"]) + 0.5)

    def test_an_ammo_bag_gives_its_pool_and_pays_each_other_man_once(self):
        a = self.out["ammo"]
        self.assertEqual(a["pool"], 0)
        self.assertEqual(sorted(a["paid"]), ["x", "y"])
        self.assertEqual(a["pruned"], 0)
        # Three men take each cycle the rows fire: 12 gives in four or five cycles.
        self.assertLessEqual(a["cycles"], 6)

    def test_a_bag_goes_at_its_life(self):
        self.assertAlmostEqual(self.out["life"], self.out["config"]["ammo"]["life"], places=3)

    def test_carry_cooldown_and_restock(self):
        c = self.out["carry"]
        self.assertEqual(c["took"], [True, False, True, False])
        self.assertEqual((c["atBag"], c["atLocker"]), (0, 0))
        self.assertEqual(c["atBox"], 2)
        self.assertEqual(c["n"], 2)
        self.assertEqual(self.out["kinds"], ["medic", "ammo", None])


if __name__ == "__main__":
    unittest.main()
