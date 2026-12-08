// Drives `viewer-4x/pack-budget.js` and the kit's `stepPacks`
// (`viewer-4x/kit-ammo.js`) outside a browser and prints one JSON blob.
//
// The magazines are the packs' own glb extras (`models/viewmodels/
// BritishSoldier__MedPack.fp.glb`, `__RepairPack`): `magType 1`, MedPack 1800
// at `reloadtime 1.5`, RepairPack 3000 at 1.1, both `roundOfFire 10`.
// `tests/test_pack_budget.py` copies the modules in beside this file.

import { PACK_UPDATE, packCanUse, packClock, packSpend, packStep, packWords } from './pack-budget.js';
import { KitAmmo } from './kit-ammo.js';

const MEDPACK = { size: 1800, magazines: 1, type: 1, reloadTime: 1.5, autoReload: false };
const REPAIR = { size: 3000, magazines: 1, type: 1, reloadTime: 1.1, autoReload: false };
const THOMPSON = { size: 30, magazines: 5, type: 0, reloadTime: 4.8 };
const out = {};

out.words = { medpack: packWords(MEDPACK), repair: packWords(REPAIR), thompson: packWords(THOMPSON) };

// One second held from empty: 30 updates of int(1.5) = 1.
{
  const w = packWords(MEDPACK), c = packClock();
  let r = 0;
  for (let i = 0; i < 60; i++) r = packStep(w, c, r, 1 / 60, true);
  out.heldSecondFromEmpty = r;
}
// Capped at the magazine.
{
  const w = packWords(MEDPACK), c = packClock();
  out.capped = packStep(w, c, 1795, 1, true);
}
// Ten seconds put away, then raised: int(30 x 1.5 x 10) = 450 on the raise.
{
  const w = packWords(MEDPACK), c = packClock();
  let r = 100;
  for (let i = 0; i < 600; i++) r = packStep(w, c, r, 1 / 60, false);
  out.awayTenSeconds = r;
  r = packStep(w, c, r, 0, true);
  out.raisedAfterTen = r;
  // The wrench's: int(30 x 1.1 x 10) = 330.
  const wr = packWords(REPAIR), cr = packClock();
  let q = 0;
  for (let i = 0; i < 600; i++) q = packStep(wr, cr, q, 1 / 60, false);
  out.wrenchRaisedAfterTen = packStep(wr, cr, q, 0, true);
}
// The floor and the spend.
out.canUse = [0, 1, 2].map(r => packCanUse(packWords(MEDPACK), r));
out.spend = [0, 1, 5, 25].map(r => packSpend(r, 10));
out.notAPackCanUse = packCanUse(null, 0);

// The kit: the held pack grows by the update, the holstered one is owed.
{
  const kit = new KitAmmo();
  const med = kit.entry('MedPack', MEDPACK);
  const gun = kit.entry('Thompson', THOMPSON);
  med.rounds = 0;
  gun.rounds = 3;
  // Two seconds with the Thompson in hand: the pack is owed 90.
  for (let i = 0; i < 120; i++) kit.stepPacks(1 / 60, gun);
  out.kitWhileHolstered = med.rounds;
  // Raised: paid on the first held step, then one an update.
  kit.stepPacks(PACK_UPDATE, med);
  out.kitAfterRaise = med.rounds;
  out.kitGunUntouched = gun.rounds;
}
// A full minute of continuous healing at the page's 10 rounds a second, each
// round a heal: how long a full MedPack lasts before it hits the floor.
{
  const w = packWords(MEDPACK), c = packClock();
  let r = 1800, t = 0, cool = 0, firstEmpty = null, heals = 0;
  const dt = 1 / 60;
  while (t < 60) {
    r = packStep(w, c, r, dt, true);
    cool -= dt;
    if (cool <= 0) {
      cool += 0.1;
      if (packCanUse(w, r)) { heals++; r = packSpend(r, 10); }
      else r = packSpend(r, 10);
    }
    if (firstEmpty === null && r <= 1) firstEmpty = +t.toFixed(2);
    t += dt;
  }
  out.continuous = { firstEmpty, heals };
}

console.log(JSON.stringify(out));
