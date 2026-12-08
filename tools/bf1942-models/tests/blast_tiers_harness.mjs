// Pins the blast classifier (viewer-4x/blast-tiers.js `classifyBlast`,
// `vehicleTier`) against vanilla's projectiles: template, splash material and
// radius as the models carry them. Run by tests/test_blast_tiers.py.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const m = await import(pathToFileURL(path.join(here, '..', 'viewer-4x', 'blast-tiers.js')).href);
// [template, splash radius, material2]
const rounds = [
  ['GrenadeAxisProjectile', 15, 205], ['GrenadeAlliesProjectile', 15, 205], ['LandmineProjectile', 4, 232],
  ['SMineProjectile', 10, 205], ['BazookaProjectile', 4, 200], ['TigerProjectile', 10, 207],
  ['ShermanProjectile', 10, 206], ['Pak40Projectile', 10, 134], ['M10Projectile', 15, 207],
  ['PriestProjectile', 15, 201], ['KatyushaRocket', 15, 201], ['ExpPackProjectile', 12, 204],
  ['FletcherProjectile', 10, 208], ['YamatoFatProjectile', 20, 209], ['Defgun_Projectile', 12, 208],
  ['YamatoProjectile', 15, 199], ['AA_POW_Projectile', 15, 199], ['Flak38_Projectile', 20, 199],
  ['DiveBomberBomb', 20, 202], ['FighterBomb', 20, 202], ['HeavyBomberBomb', 30, 204],
  ['Torpedo', 30, null], ['DepthCharge', 100, 248], ['SmokeGrenadeProjectile', 1, 199],
  // No template (the `?shots` blast): the radius alone.
  [null, 10, null], [null, 4, null], [null, 30, null],
];
const tiers = Object.fromEntries(rounds.map(([t, r, m2]) => [`${t}|${r}|${m2}`,
  m.classifyBlast({ projectile: t, splashRadius: r, splashMaterial2: m2 })]));
const vehicles = {
  air: m.vehicleTier('air', 'BF109'), ship: m.vehicleTier('ship', 'Fletcher'),
  tank: m.vehicleTier('tank', 'Tiger'), tigerByName: m.vehicleTier(null, 'Tiger'),
  jeep: m.vehicleTier('ground', 'Willy'), lct: m.vehicleTier(null, 'lct_mk5'),
  mg42: m.vehicleTier('gun', 'Stationary_mg42'), browningByName: m.vehicleTier(null, 'Stationary_browning'),
  flak: m.vehicleTier('gun', 'flak38'), aaByName: m.vehicleTier(null, 'AA_allies'),
};
// Bigger tiers draw bigger: the fireball and the column's top grow in step.
const order = ['grenade', 'tankShell', 'artillery', 'shipShell', 'bomb', 'heavyBomb'];
const fire = order.map(k => m.TIERS[k].fire.size);
const column = order.map(k => m.TIERS[k].column.size[1]);
const skip = ['Em_ExplGranade_flash', 'Em_ExplAni_Smoke', 'Em_ExplBombBig_Cloud', 'Em_Explani01', 'Em_ExplBombBig_Fire', 'Em_ExplBombBig_ShockW']
  .map(n => [n, m.RETAIL_SKIP.test(n)]);
const volume = m.BLAST_FX.volume, flip = m.BLAST_FX.flip, flames = m.BLAST_FX.flames;
// Every fire a wreck can start: a spec with no flames or smoke blacked out the frame.
const burns = { ...Object.fromEntries(Object.entries(m.TIERS).filter(([, t]) => t.burn).map(([k, t]) => [k, t.burn])), plane: m.PLANE_WRECK_BURN };
console.log(JSON.stringify({ tiers, vehicles, fire, column, skip, tierNames: Object.keys(m.TIERS), volume, flip, flames, burns }));
