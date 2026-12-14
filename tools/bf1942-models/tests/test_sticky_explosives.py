"""Local mod (features/sticky-explosives): `viewer-4x/contact-response.js`'s
`stickTo` holds a round that is not `isSticky` on the owners it accepts (the
ExpPack on a vehicle) and lets it fall off anything else."""
import json
import subprocess
import unittest
from pathlib import Path

MODULE = Path(__file__).resolve().parents[1] / "viewer-4x" / "contact-response.js"

SCRIPT = """
import { FuseRoundBody } from %s;
// A wall at x = 3 owned by object 7, and flat ground at y = 0.
const probe = (ox, oy, oz, dx, dy, dz, max) => {
  let best = null;
  if (dx > 0) { const t = (3 - ox) / dx; if (t >= 0 && t <= max)
    best = { t, x: 3 - 1e-4, y: oy + dy * t, z: oz + dz * t, nx: -1, ny: 0, nz: 0, material: 12, owner: 7 }; }
  if (dy < 0) { const t = -oy / dy; if (t >= 0 && t <= max && (!best || t < best.t))
    best = { t, x: ox + dx * t, y: 0, z: oz + dz * t, nx: 0, ny: 1, nz: 0, material: 3, owner: -1 }; }
  return best;
};
const out = {};
for (const [name, stickTo] of [['vehicle', o => o === 7], ['building', () => false]]) {
  const body = new FuseRoundBody({ material: 70, materials: null, stickTo });
  const p = { x: 0, y: 1.6, z: 0 }, v = { x: 12, y: 0, z: 0 };
  for (let i = 0; i < 90 && !body.resting; i++) body.step(1 / 30, p, v, probe);
  out[name] = { stuck: body.stuck?.owner ?? null, y: p.y };
}
process.stdout.write(JSON.stringify(out));
"""


class StickyExplosivesTests(unittest.TestCase):
    def test_stick_to_holds_only_the_owners_it_accepts(self) -> None:
        proc = subprocess.run(["node", "--input-type=module", "-e", SCRIPT % json.dumps(MODULE.as_uri())],
                              capture_output=True, text=True, timeout=60)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        out = json.loads(proc.stdout)
        self.assertEqual(out["vehicle"]["stuck"], 7)
        self.assertGreater(out["vehicle"]["y"], 1.0)
        self.assertIsNone(out["building"]["stuck"])
        self.assertLess(out["building"]["y"], 0.5)


if __name__ == "__main__":
    unittest.main()
