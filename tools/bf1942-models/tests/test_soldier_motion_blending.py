"""`viewer-4x/soldier-actions.js` `raise`: a live soldier draws the item he
changes to (ledger ANIM-15, `BFSoldier::enableItem` enters
`Ub_{Stand,Crouch,Lie}RaiseWeapon<W>`), the torso cuts into the draw of the
pose the body is in, a stance change keeps it, and it hands back to the pose.
And two local mods: `soldier-locomotion.js` `gaitRate`, a moving gait at his
own speed, and `foot-plant.js`, each foot carried to the ground under it.
See features/soldier-motion-blending.

`soldier-actions.js` imports no three.js and no DOM, so node runs it straight
from the tree.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

VIEWER = Path(__file__).resolve().parents[1] / "viewer-4x"

HARNESS = r"""
import { SoldierActions, FAMILY_HALVES, VANILLA_STATES } from '%(viewer)s/soldier-actions.js';
import { gaitRate } from '%(viewer)s/soldier-locomotion.js';
import * as THREE from '%(viewer)s/vendor/three.module.js';
import { FootPlant } from '%(viewer)s/foot-plant.js';
const bound = new Set(Object.values(FAMILY_HALVES).flatMap(f => [f.lower, f.upper]));
const states = {};
for (const name of Object.keys(VANILLA_STATES)) { bound.add(name); states[name] = VANILLA_STATES[name]; }
const rig = { has: n => bound.has(n), info: n => states[n] ?? null,
              duration: n => states[n]?.speed ? 1 / Math.abs(states[n].speed) : 1 };
const out = {};
const run = (a, s, input, log) => { for (let i = 0; i < Math.round(s * 60); i++)
  for (const e of a.update(input, 1 / 60)) log.push([e.half, e.name, e.morph]); };
// Standing: the draw, cut in, then back to the aim.
{ const a = new SoldierActions(rig), log = [];
  run(a, 0.1, { stance: 'stand', family: 'stand' }, log);
  out.took = a.raise(); out.name = a.upper.name;
  run(a, 1.0, { stance: 'stand', family: 'stand' }, log);
  out.stand = log.filter(e => e[0] === 'upper'); }
// Crouched: the crouched draw; standing up meanwhile keeps it.
{ const a = new SoldierActions(rig), log = [];
  run(a, 0.1, { stance: 'crouch', family: 'crouch' }, log);
  a.raise(); out.crouch = a.upper.name;
  a.stanceChanged('crouch', 'stand', { family: 'stand' });
  out.keeps = a.upper.name; }
// A swimmer has no item to draw.
{ const a = new SoldierActions(rig); a.swim = 'Lb_Swim'; out.swim = a.raise(); }
// The gait's rate at his speed (soldier-locomotion.js `gaitRate`).
out.rate = [gaitRate('run', 6), gaitRate('run', 3), gaitRate('run', 12), gaitRate('run', 4, true),
            gaitRate('walk', 1.5), gaitRate('stand', 2)];
// Feet planted: a leg chain like the pose glbs' (each sole 5 cm up in the clip)
// on flat ground, across a slope and over a 20 cm step.
out.plant = {};
for (const [name, height] of [['flat', () => 0], ['slope', x => 0.6 * x], ['step', x => (x > 0 ? 0.2 : 0)]]) {
  const scene = new THREE.Group();
  const mk = (n, parent, x, y, z) => { const b = new THREE.Bone(); b.name = n; b.position.set(x, y, z); parent.add(b); return b; };
  const pelvis = mk('Bip01_Pelvis', scene, 0, 1.0, 0);
  for (const [s, x] of [['L', 0.1], ['R', -0.1]]) {
    const th = mk(`Bip01_${s}_Thigh`, pelvis, x, 0, 0);
    mk(`Bip01_${s}_Foot`, mk(`Bip01_${s}_Calf`, th, 0, -0.48, 0.04), 0, -0.47, -0.04);
  }
  // A downward cast over `height`, as `groundCaster` answers.
  const ground = (x, fromY, z, down) => {
    const y = height(x, z);
    if (y > fromY || y < fromY - down) return null;
    const e = 0.01, n = new THREE.Vector3(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
    return { y, nx: n.x, ny: n.y, nz: n.z };
  };
  const plant = new FootPlant();
  for (let i = 0; i < 60; i++) { plant.undo(); plant.apply(scene, ground, height(0, 0), 1 / 30); }
  const foot = s => scene.getObjectByName(`Bip01_${s}_Foot`).getWorldPosition(new THREE.Vector3());
  const above = ['L', 'R'].map(s => { const p = foot(s); return +(p.y - height(p.x, p.z)).toFixed(3); });
  plant.undo();
  out.plant[name] = { above, undone: ['L', 'R'].map(s => +foot(s).y.toFixed(3)) };
}
console.log(JSON.stringify(out));
"""


class WeaponDrawTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if shutil.which("node") is None:
            raise unittest.SkipTest("node is not installed")
        proc = subprocess.run(["node", "--input-type=module", "-e", HARNESS % {"viewer": VIEWER}],
                              capture_output=True, text=True, timeout=60)
        if proc.returncode != 0:
            raise AssertionError(proc.stderr)
        cls.out = json.loads(proc.stdout)

    def test_the_torso_cuts_into_the_standing_draw_and_returns_to_the_aim(self) -> None:
        self.assertTrue(self.out["took"])
        names = [e[1] for e in self.out["stand"]]
        self.assertEqual(["stand.upper", "Ub_StandRaiseWeapon", "stand.upper"], names)
        self.assertGreaterEqual(self.out["stand"][1][2], 1000)   # a cut

    def test_crouched_he_draws_the_crouched_clip_and_keeps_it_standing_up(self) -> None:
        self.assertEqual("Ub_CrouchRaiseWeapon", self.out["crouch"])
        self.assertEqual("Ub_CrouchRaiseWeapon", self.out["keeps"])

    def test_a_swimmer_draws_nothing(self) -> None:
        self.assertFalse(self.out["swim"])

    def test_a_moving_gait_plays_at_his_speed_within_its_clamp(self) -> None:
        # Run at 6 m/s is the clip's own rate, half that clamps at 0.6, the
        # backward run is made for 4, the walk for 2, and standing has none.
        self.assertEqual([1, 0.6, 1.4, 1, 0.75, None], self.out["rate"])

    def test_each_foot_stands_on_its_own_ground_and_undo_gives_the_clip_back(self) -> None:
        for name, row in self.out["plant"].items():
            with self.subTest(name):
                self.assertEqual([0.05, 0.05], row["above"])
                self.assertEqual([0.05, 0.05], row["undone"])


class ItemPoseTests(unittest.TestCase):
    """`graft_item_poses.py`: every soldier holding a donor has the item too,
    or his third-person body keeps the last weapon when it is raised."""

    def test_every_added_item_has_a_pose_where_its_donor_does(self):
        import sys
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        from graft_item_poses import STAND_INS
        poses = Path(__file__).resolve().parents[1] / "viewer-4x" / "models" / "poses"
        if not poses.is_dir():
            self.skipTest("no extracted poses in this checkout")
        for item, donor in STAND_INS.items():
            for path in poses.glob(f"*__{donor}.pose.glb"):
                soldier = path.name.split("__")[0]
                self.assertTrue((poses / f"{soldier}__{item}.pose.glb").exists(), f"{soldier}__{item}")


if __name__ == "__main__":
    unittest.main()
