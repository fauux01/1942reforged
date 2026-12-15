// Local mod: small-arms rounds that fly as real ones (features/ballistics).
//
// The owner: "experiment with bullet velocity, bullet drop, with tracers, and
// a debug tool so I can see all the bullet trajectories with a time out...
// I also want bullet travel times based on their speed, and I want bullet
// energy to slowly go slower and fall faster as irl."
//
// Retail flies a soldier's round at its `velocity` in a straight line
// (`gravityModifier 0`, no drag), and the page's bots did not fly theirs at
// all (the referee's instant ray). Here every rifle, SMG, machine gun and
// pistol round:
//
//   - leaves at its gun's real muzzle velocity (`MUZZLE`, by weapon name;
//     the round's own `velocity` where the weapon is not in the table);
//   - is slowed by air, `dv/dt = -k |v| v`, so it keeps `exp(-k x)` of its
//     speed after `x` metres (`DRAG`: a full-power rifle round keeps about
//     85 % at 300 m, a pistol round about 85 % at 100 m);
//   - falls at Earth's 9.81 m/s^2 (not the engine's 14.73: that is the
//     world's for vehicles and shells, and stays theirs), so the slower it
//     gets the more it drops;
//   - takes the time that flight takes to get anywhere, and meets whatever is
//     in its way, a man or a wall, only when it gets there.
//
// Shells, rockets, bombs and grenades keep the flight they had. `?ballistics=0`
// puts the straight retail rounds and the bots' instant rays back.
//
// The trajectories (`createTrajectoryLines`): every round's path drawn as a
// line, fading out over `time` seconds, with a cross where it stopped (red on
// a man, yellow on the world, grey where it ran out of life). On with
// `?trajectories=1` (or `=<seconds>`), or the game console's
// `Debug.trajectories 1` and `Debug.trajectoryTime <seconds>`.

import * as THREE from './vendor/three.module.js';

export const BALLISTICS = {
  // In the browser only: the headless match and the tests keep retail's rounds.
  on: typeof location !== 'undefined' && new URLSearchParams(location.search).get('ballistics') !== '0',
  /** Earth's gravity for a small-arms round (m/s^2, downward). */
  gravity: 9.81,
  /** Longest step one integration takes (s). */
  substep: 1 / 240,
};

/**
 * Each hand weapon's round, by the weapon's name (the first pattern that
 * matches wins): `[pattern, muzzle velocity m/s, drag k 1/m]`.
 *
 * The owner, 2026-11-23: "adjust muzzle velocity for all weapons, don't touch
 * vehicle weapons ... adjust drop rates ... based on the muzzle velocity and
 * barrel length and caliber ... these must be fixed values for each weapon".
 * So both numbers are fixed here and a shot only reads them:
 *  - the velocity is the gun's own, from its barrel (a Kar98k's 600 mm, an
 *    MP18's 200 mm), for the ammunition it fired in the war;
 *  - k is the round's, `rho * Cd * A / (2 m)` worked out once from the bullet
 *    (sea-level air 1.225 kg/m^3; Cd 0.30 a pointed rifle bullet, 0.33 the
 *    short Kurz, Carcano and Tokarev, 0.35 a round-nose pistol bullet, 0.47 a
 *    buckshot ball). A round keeps `exp(-k x)` of its speed after `x` metres
 *    and falls at 9.81 m/s^2 all the way, so the slower and lighter round
 *    drops more: the .30-06 keeps 76 % of its speed at 300 m, a 9 mm 60 %.
 * features/ballistics, "Per-weapon rounds".
 */
export const MUZZLE = [
  // Rifles
  [/k98|kar98|mauser/i, 760, 0.00076],          // Kar98k, 600 mm; 7.92x57 sS 12.8 g
  [/no4|enfield|lee/i, 744, 0.00080],           // No.4, 640 mm; .303 Mk VII 11.3 g
  [/^m91|mosin|svt/i, 865, 0.00094],            // Mosin M91, 800 mm; 7.62x54R light ball 9.6 g
  [/garand|springfield|m1903/i, 853, 0.00091],  // M1 Garand, 610 mm; .30-06 M2 ball 9.7 g
  [/m1 ?carbine/i, 607, 0.00138],               // M1 Carbine, 458 mm; .30 Carbine M1 ball 7.1 g, round nose (the owner's, features/m1-carbine)
  [/^type ?5$/i, 730, 0.00077],                 // Type 5 (a Garand copy); 7.7x58 Arisaka 11.8 g
  [/g43|gewehr43/i, 746, 0.00076],              // Gewehr 43, 550 mm; 7.92x57 sS
  [/gewehr42|fg ?42/i, 740, 0.00076],           // FG 42 (Secret Weapons' Gewehr42), 500 mm; 7.92x57 sS
  [/type ?38|arisaka|type ?99rifle/i, 765, 0.00077],
  // Assault rifle, machine guns
  [/sg44|stg44|mp44/i, 685, 0.00132],           // StG 44, 419 mm; 7.92x33 Kurz 8.1 g
  [/johnson/i, 866, 0.00091],                   // Johnson M1941 LMG, 559 mm; .30-06 M2 ball, 2,840 ft/s (owner)
  [/bar1918|^bar/i, 860, 0.00091],              // BAR M1918A2, 610 mm; .30-06 M2 ball
  [/bren/i, 743, 0.00080],                      // Bren, 635 mm; .303 Mk VII
  [/dp($|28)|^dp/i, 840, 0.00094],              // DP-28, 605 mm; 7.62x54R light ball
  [/type ?99|japmg/i, 715, 0.00077],            // Type 99 LMG, 550 mm; 7.7x58 Arisaka
  [/breda/i, 620, 0.00067],                     // Breda 30, 520 mm; 6.5x52 Carcano 10.5 g
  // Mounted machine guns: kept as they were (vehicle weapons are not changed).
  [/mg42|mg34/i, 755, 0.0006],
  [/browning|m1919/i, 853, 0.0006],
  // Submachine guns
  [/mp40|mp ?38/i, 400, 0.00171],               // MP40, 251 mm; 9x19 8.0 g
  [/mp18/i, 380, 0.00171],                      // MP18, 200 mm; 9x19
  [/ppsh/i, 488, 0.00178],                      // PPSh-41, 269 mm; 7.62x25 Tokarev 5.5 g (the owner's, features/ppsh41)
  [/sten/i, 365, 0.00171],                      // Sten, 196 mm; 9x19
  [/thompson/i, 285, 0.00149],                  // Thompson, 267 mm; .45 ACP 14.9 g
  [/m3 ?grease|greasegun/i, 280, 0.00149],      // M3 Grease Gun, 203 mm; .45 ACP (features/m3-grease-gun)
  // Pistols
  [/colt|m1911/i, 253, 0.00149],                // M1911, 127 mm; .45 ACP
  [/walther|p38|luger/i, 365, 0.00171],         // P38, 125 mm; 9x19
  [/tt ?33|tokarev/i, 420, 0.00178],            // TT-33, 116 mm; 7.62x25 5.5 g
  [/nambu/i, 290, 0.00169],                     // Type 14 Nambu; 8 mm Nambu 6.6 g
  // Shotgun
  // A 28 g Foster slug, 18.5 mm, from a 20 in barrel: 475 m/s, k from its
  // 1560 to 977 ft/s over 100 yd (features/sw-shotgun, "Shells").
  [/shotgun ?slug|foster/i, 475, 0.0055],
  // A trench gun's 00 buckshot ball, 3.5 g: 400 m/s, k from its 1325 to
  // about 900 ft/s over 50 yd (a round ball's drag near the speed of sound,
  // well over its subsonic Cd 0.47).
  [/shotgun|trench/i, 400, 0.0085],
];

/**
 * Drag constants k (1/m) for a weapon `MUZZLE` does not name (another mod's):
 * by its kind.
 */
export const DRAG = {
  byName: [
    [/50cal|m2hb/i, 0.0005],
  ],
  rifle: 0.0008, mg: 0.0008, smg: 0.0017, pistol: 0.0018,
};

/** Weapon names whose rounds are not flown here (melee, charges...). */
// A rifle with its bayonet fitted (Road to Rome's `K98Bayonet`, `No4Bayonet`)
// fires its rifle's round, so only a bare `Bayonet` is melee here. The MPL-50
// shovel (`NVAShovel`) jabs with the knives' `KnifeProjectile`, and Secret
// Weapons' `GermanElite_RocketPack` is the worn jetpack: neither is a round.
const NOT_A_GUN = /knife|^bayonet$|shovel|rocketpack|jetpack|grenade|medpack|medikit|wrench|repair|bazooka|panzers?c?hreck|panzerfaust|piat|mortar|binoc|tnt|mine|satchel|detonator|explosive|exppack|flame|molotov|smoke|kit$/i;
const MG = /^(mg\d|dp($|28)|bar|bren|browning|m1919|type ?9[69]|lewis|fg42|japmg)/i;
const PISTOL = /colt|walther|p38|luger|tt33|nambu|webley|pistol|revolver|m1911/i;
const SMG = /mp40|mp18|sten|thompson|greasegun|ppsh|mp ?38|sg44|stg44/i;

function kindOf(name) {
  if (MG.test(name)) return 'mg';
  if (PISTOL.test(name)) return 'pistol';
  if (SMG.test(name)) return 'smg';
  return 'rifle';
}

/**
 * The flight of `weapon`'s round: `{ speed, k }`, or null when it is not a
 * small-arms round (or the mod is off). `authored` is the round's own speed,
 * used when the weapon is not in `MUZZLE`.
 */
export function ballisticLaw(weapon, authored = 0) {
  if (!BALLISTICS.on) return null;
  const name = String(weapon ?? '');
  if (!name || NOT_A_GUN.test(name)) return null;
  const row = MUZZLE.find(([re]) => re.test(name));
  const speed = row?.[1] ?? (authored > 0 ? authored : 0);
  if (!(speed > 0)) return null;
  const k = row?.[2] ?? DRAG.byName.find(([re]) => re.test(name))?.[1] ?? DRAG[kindOf(name)] ?? DRAG.rifle;
  return { speed, k };
}

/**
 * Local mod: an aircraft's machine guns and cannon fire at their real muzzle
 * velocity and their rounds live `lifetime` seconds (features/ballistics,
 * "Aircraft guns"). The owner: "realistic round speed I guess, they should
 * live 5 seconds". Retail flies every vanilla fighter's round at 400 m/s for
 * 1.5 s, which ends a burst about 600 m out, inside the distance a fighter
 * now sees its target at. `?aircraftguns=0` puts retail's back.
 *
 * Any gun on an aircraft hull (`group.aircraft`, set by the seat that
 * collects it) whose round is a flat-flying slug: it leaves the gun at some
 * speed of its own, ignores gravity in the data, and bursts on nothing (a
 * `radius`). Bomb racks (`velocity 0`), torpedoes and rockets keep theirs.
 */
export const AIRCRAFT_GUNS = {
  on: typeof location === 'undefined'
    || new URLSearchParams(location.search).get('aircraftguns') !== '0',
  /** How long every aircraft gun round lives (s). */
  lifetime: 5,
  /** Muzzle velocity when the gun is not named below (m/s). */
  speed: 850,
  /** Drag constant k (1/m), as `DRAG`: keeps about 60 % of its speed at 1 km. */
  k: 0.0005,
  /** The range cap a plane's gun groups are collected with: past what 5 s flies. */
  maxRange: 5000,
};

/** Real muzzle velocities (m/s) of the guns aircraft carry, by the FireArms'
 *  name; a mixed battery takes its main gun's. */
const AIRCRAFT_MUZZLE = [
  [/corsair|mustang|p51|b17|b-17|hellcat|wildcat|sbd/i, 870],  // .50 M2 AN Browning
  [/spitfire|hurricane/i, 745],                                 // .303 Browning
  [/bf109|me109|fw190|stuka|ju87/i, 755],                       // 7.92 MG 17
  [/mg42|mg81|mg15/i, 790],                                     // a rear gunner's 7.92
  [/zero|a6m|aichi|val|kate|b5n/i, 745],                        // 7.7 Type 97
  [/yak|il2|il-2|lagg/i, 790],                                  // 20 mm ShVAK
];

/** Is `group`'s round an aircraft gun's slug? */
function aircraftSlug(group) {
  const stats = group?.stats;
  if (!AIRCRAFT_GUNS.on || !group?.aircraft || !(stats?.velocity > 0)) return false;
  const spec = stats.projectile;
  if (!spec || typeof spec !== 'object') return true;
  if (spec.depots?.length || spec.spawners?.length) return false;
  if (spec.damage?.radius > 0) return false;
  return !(spec.gravity > 0);
}

/**
 * The flight of an aircraft gun's round, `{ speed, k, ttl }`, or null when
 * `group` is not one (or the mod is off).
 */
export function aircraftRoundLaw(group) {
  if (!aircraftSlug(group)) return null;
  const name = String(group.weapon ?? group.node?.userData?.name ?? group.node?.name ?? '');
  const speed = AIRCRAFT_MUZZLE.find(([re]) => re.test(name))?.[1] ?? AIRCRAFT_GUNS.speed;
  return { speed, k: AIRCRAFT_GUNS.k, ttl: AIRCRAFT_GUNS.lifetime };
}

/**
 * Local mod (the owner, 2026-11-24; features/tank-sight): a tank's main gun
 * and the infantry's rocket launchers fire at their real muzzle velocity and
 * fly under Earth's gravity and their own drag. The owner: "realistic
 * velocity shells ... Increase the bazooka speed too then right with
 * realistic ballistics". Retail flies the Sherman's shell at 100 m/s and both
 * launchers' rockets at 50 m/s under 0.2 g. On by default; `?tankguns=0` turns it off.
 *
 * Each row, by the FireArms' name: `{ re, ammo: { <kind>: { speed m/s, k
 * 1/m, pen mm, type } } }`, the first ammo the one a gun loads. `pen` is the
 * armour it goes through square on (0 degrees) at its muzzle speed, `type`
 * how (`armour.js`): `ap` a solid shot, its penetration falling with its
 * speed (de Marre, v^1.43); `heat` a shaped charge, the same at any speed;
 * `he` a blast, through thin plate only. The armour itself is `armour.js`.
 *
 *  - Sherman, 75 mm M3: AP M61 at 619 m/s (2,030 ft/s), 6.8 kg, k fitted to
 *    its firing table (89 % of its speed kept at 1 km), about 90 mm; HE M48
 *    (supercharge) at 463 m/s, 6.3 kg, k 1.5e-4. The sight's range marks are
 *    drawn for each (ui/assets/sights/sherman-m70f.svg and -he.svg).
 *  - Panzer IV, 7.5 cm KwK 40 L/43 (the long-barrelled F2/G of El Alamein):
 *    PzGr 39 at 740 m/s, about 110 mm.
 *  - Tiger, 8.8 cm KwK 36: PzGr 39 at 773 m/s, about 140 mm.
 *  - T-34, 76 mm F-34: BR-350A at 662 m/s, about 80 mm.
 *  - T-34-85, 85 mm ZiS-S-53: BR-365 at 792 m/s, about 120 mm.
 *  - Chi-Ha, 57 mm Type 97: AP at 349 m/s, about 25 mm (a support gun).
 *  - M10, 3 in M7: M62 APC at 792 m/s, about 120 mm.
 *  - Pak 40, 7.5 cm: PzGr 39 at 790 m/s, about 120 mm.
 *  HE for every gun (the owner, 2026-11-24: the Sherman's two sights for
 *  all of them): Panzer IV Sprgr 34 485 m/s, Tiger Sprgr 18 820, T-34
 *  OF-350 680, T-34-85 O-365 793, Chi-Ha 349, M10 M42A1 853, Pak 40 550;
 *  through 12-25 mm of plate by calibre.
 *  - Bazooka (M1A1/M9): the M6A3 rocket leaves the tube burnt out at 83 m/s
 *    (270 ft/s), 1.59 kg, 60 mm; Cd 0.3 gives k = rho Cd A / 2m = 3.3e-4. Its
 *    shaped charge goes through about 100 mm.
 *  - Panzerschreck (RPzB 54): RPzB.Gr. 4322 at 110 m/s, 3.25 kg, 88 mm,
 *    k 3.4e-4, about 160 mm.
 *  - Panzerfaust 60 (local mod, features/panzerfaust): a 3 kg hollow charge
 *    149 mm across, thrown at 45 m/s (TM-E 30-451); Cd 0.3 gives k 1.07e-3,
 *    three times the bazooka's for its blunt head. About 200 mm.
 *
 * The artillery (the owner, 2026-12-07: "the artillery vehicles should also
 * have realistic shell physics. Incl. the stationary canons we see in road
 * to roam"). `sight: false`: no tank sight (`tank-sight.js`); they are laid
 * on the artillery bars (`map-spotter.js`, `artillery-lay.js`). No `ai`:
 * bots keep retail's range for them.
 * `ttl: 120` (the owner, 2026-12-07: "when it can fire straight upward ...
 * be sure the shell doesn't time out before it hits the ground"): a 200 m/s
 * shell laid at 65 degrees is 37 s in the air, a vertical one 40 s; two
 * minutes covers any of them. The Pak 40 and AT25 rows carry it and
 * `minSpeed` too, since turret-rig.js `HIGH_ANGLE` raises them to 65 degrees
 * for the artillery view (their own sight fires at full charge). `minSpeed: 60` (INVENTION, the owner 2026-12-07: "high
 * trajectory to hit behind mountains"): at charge 1 a high arc lands past
 * 2.5 km, off any of these maps, so the crew cuts the charge, smoothly down
 * to 80 m/s, to drop the shell steeply onto a point behind a ridge.
 *  - Priest, 105 mm M2A1: HE M1, 14.97 kg, at charge 1, 650 ft/s (198 m/s;
 *    charge 7 is 1,550 ft/s). Howitzers pick the charge for the range; at
 *    full charge a 2 km map is near-flat fire, at charge 1 the shell still
 *    arcs, out to about 3.3 km at the Priest's 40 degrees.
 *    k = rho Cd A / 2m with Cd 0.3: 1.06e-4.
 *  - Wespe, 10.5 cm leFH 18/2: Sprgr, 14.81 kg, charge 1 at 200 m/s
 *    (charge 6 is 470), k 1.07e-4.
 *  - Defgun (vanilla's casemate gun; INFERRED, the game names no piece):
 *    a 15 cm coastal gun's HE at a reduced charge, 250 m/s, k 0.8e-4.
 *  - AT25 (Road to Rome's Free French 25 mm Hotchkiss SA 34): AP at 918
 *    m/s, 0.32 kg, k 2.8e-4, about 50 mm at the muzzle.
 */
const ap = (speed, k, pen) => ({ speed, k, pen, type: 'ap' });
export const TANK_GUNS = {
  // Published 2026-11-24 (the owner: "tank shells and everything can be
  // published to the live site too"): on unless `?tankguns=0`.
  on: typeof location !== 'undefined' && new URLSearchParams(location.search).get('tankguns') !== '0',
  rounds: [
    { re: /^shermangunbarrel(?![a-z])/i, key: 'sherman', ai: /^shermanmaingun$/i, ammo: { ap: ap(619, 1.2e-4, 90), he: { speed: 463, k: 1.5e-4, pen: 20, type: 'he' } } },
    { re: /^panzerivgunbarrel(?![a-z])/i, key: 'panzeriv', ai: /^panzerivmaingun$/i, ammo: { ap: ap(740, 1.1e-4, 110), he: { speed: 485, k: 1.5e-4, pen: 20, type: 'he' } } },
    { re: /^tigergunbarrel(?![a-z])/i, key: 'tiger', ai: /^tigermaingun$/i, ammo: { ap: ap(773, 0.9e-4, 140), he: { speed: 820, k: 1.2e-4, pen: 25, type: 'he' } } },
    { re: /^t34gunbarrel(?![a-z])/i, key: 't34', ai: /^t34maingun$/i, ammo: { ap: ap(662, 1.3e-4, 80), he: { speed: 680, k: 1.5e-4, pen: 20, type: 'he' } } },
    { re: /^t34-85gunbarrel(?![a-z])/i, key: 't34-85', ai: /^t34-85maingun$/i, ammo: { ap: ap(792, 1.0e-4, 120), he: { speed: 793, k: 1.3e-4, pen: 22, type: 'he' } } },
    { re: /^chi-ha_gunbarrel(?![a-z])/i, key: 'chi-ha', ai: /^chi-ha_maingun$/i, ammo: { ap: ap(349, 2.0e-4, 25), he: { speed: 349, k: 2.2e-4, pen: 12, type: 'he' } } },
    { re: /^m10cannon(?![a-z])/i, key: 'm10', ai: /^m10maingun$/i, ammo: { ap: ap(792, 1.0e-4, 120), he: { speed: 853, k: 1.3e-4, pen: 20, type: 'he' } } },
    { re: /^pak40gun(?![a-z])/i, key: 'pak40', ttl: 120, minSpeed: 60, ai: /^pak40maingun$/i, ammo: { ap: ap(790, 1.0e-4, 120), he: { speed: 550, k: 1.5e-4, pen: 20, type: 'he' } } },
    { re: /^bazooka(?![a-z])/i, ammo: { heat: { speed: 83, k: 3.3e-4, pen: 100, type: 'heat' } } },
    { re: /^panzers?c?hreck(?![a-z])/i, ammo: { heat: { speed: 110, k: 3.4e-4, pen: 160, type: 'heat' } } },
    { re: /^panzerfaust(?![a-z])/i, ammo: { heat: { speed: 45, k: 1.07e-3, pen: 200, type: 'heat' } } },
    { re: /^priestcannon(?![a-z])/i, key: 'priest', sight: false, ttl: 120, minSpeed: 60, ammo: { he: { speed: 198, k: 1.06e-4, pen: 25, type: 'he' } } },
    { re: /^wespecannon(?![a-z])/i, key: 'wespe', sight: false, ttl: 120, minSpeed: 60, ammo: { he: { speed: 200, k: 1.07e-4, pen: 25, type: 'he' } } },
    { re: /^defgungunbarrel(?![a-z])/i, key: 'defgun', sight: false, ttl: 120, minSpeed: 60, ammo: { he: { speed: 250, k: 0.8e-4, pen: 30, type: 'he' } } },
    { re: /^at25gun(?![a-z])/i, key: 'at25', sight: false, ttl: 120, minSpeed: 60, ammo: { ap: ap(918, 2.8e-4, 50) } },
  ],
  /** How long a shell or rocket lives (s): past 4 km for the shell. */
  lifetime: 10,
  /** Local mod (the owner, 2026-11-27: "update the tank script for them to
   *  shoot longer now that we have realistic tank ballistics"): a bot's
   *  `maxRange` for a gun this law flies (its AI weapon, `ai`), in place of
   *  retail's 250 m. Retail sized 250 for a shell that flew straight and
   *  vanished; a 600-800 m/s round with drop and drag carries well past it,
   *  and the bots already lead and lift for it (`bot-pilot.js`
   *  `groupBallistics`). A bot still engages only what he sees, so the
   *  level's AI `viewDistance` is the cap on most maps (Stalingrad 90 m,
   *  El Alamein 300 m). */
  botRange: 600,
};

/** A bot's `maxRange` for the AI weapon `aiName` when it is a gun the tank
 *  law flies (`TANK_GUNS.botRange`), else null: retail's own stands. */
export function tankAiRange(aiName) {
  if (!TANK_GUNS.on || !aiName) return null;
  const name = String(aiName);
  return TANK_GUNS.rounds.some(r => r.ai?.test(name)) ? TANK_GUNS.botRange : null;
}

/** `group`'s row in `TANK_GUNS.rounds`, or null. */
export function tankGunRow(group) {
  if (!TANK_GUNS.on || !group || group.aircraft) return null;
  const name = String(group.weapon ?? group.node?.userData?.name ?? group.node?.name ?? '');
  return TANK_GUNS.rounds.find(r => r.re.test(name)) ?? null;
}

/** The ammunition `group` has loaded: its `ammo` (set by the gunner's X,
 *  `tank-sight.js`) where the gun carries it, else its first. */
export function loadedAmmo(group, row = tankGunRow(group)) {
  if (!row) return null;
  const kinds = Object.keys(row.ammo);
  return kinds.includes(group?.ammo) ? group.ammo : kinds[0];
}

/**
 * The flight of a tank gun's shell or a launcher's rocket, `{ speed, k, ttl,
 * gravity, pen, type, ammo }` (gravity m/s^2, downward), or null when
 * `group` is not one of `TANK_GUNS.rounds` (or the mod is off).
 */
export function tankRoundLaw(group) {
  const row = tankGunRow(group);
  if (!row) return null;
  const ammo = loadedAmmo(group, row);
  const a = row.ammo[ammo];
  // A howitzer's reduced charge (`minSpeed`): `group.chargeSpeed`, set by
  // the lay (map-spotter.js) for a high arc over a hill.
  const speed = row.minSpeed && group.chargeSpeed > 0
    ? Math.min(a.speed, Math.max(row.minSpeed, group.chargeSpeed)) : a.speed;
  return { speed, full: a.speed, minSpeed: row.minSpeed ?? a.speed, k: a.k, pen: a.pen, type: a.type, ammo, muzzle: speed,
    ttl: row.ttl ?? TANK_GUNS.lifetime, gravity: BALLISTICS.gravity };
}

/** The elevation (radians) a round leaving at `speed` under drag `k` needs to
 *  come back to its own height `range` metres out (the bazooka's range
 *  steps, `launcher-sight.js`). Bisection on the flight itself. */
export function elevationFor(speed, k, range, gravity = BALLISTICS.gravity) {
  const heightAt = th => {
    let x = 0, y = 0, vx = speed * Math.cos(th), vy = speed * Math.sin(th), t = 0;
    const h = 1 / 480;
    while (x < range && t < 30) {
      const s = Math.hypot(vx, vy);
      vx -= k * s * vx * h; vy -= (k * s * vy + gravity) * h;
      x += vx * h; y += vy * h; t += h;
      if (vx <= 0) return -Infinity;
    }
    return y;
  };
  let lo = 0, hi = 45 * Math.PI / 180;
  if (heightAt(lo) >= 0) return 0;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (heightAt(mid) < 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Where a round fired level at `speed` under drag `k` has fallen (m below
 *  the bore line) at `range` metres, and the time it took: the sight's marks. */
export function dropAt(speed, k, range, gravity = BALLISTICS.gravity) {
  const p = { x: 0, y: 0, z: 0 };
  const v = { x: speed, y: 0 };
  const h = 1 / 480;
  let t = 0;
  while (p.x < range && t < 30) {
    const s = Math.hypot(v.x, v.y);
    v.x -= k * s * v.x * h;
    v.y -= (k * s * v.y + gravity) * h;
    p.x += v.x * h; p.y += v.y * h; t += h;
  }
  return { drop: -p.y, time: t };
}

/**
 * Advance a round `dt` seconds: drag and gravity on `velocity`, the move on
 * `position` (both THREE.Vector3, changed in place). Semi-implicit, in steps
 * of at most `BALLISTICS.substep`. Returns the distance flown.
 */
export function stepBallistic(position, velocity, k, dt, gravity = BALLISTICS.gravity) {
  let left = dt, flown = 0;
  while (left > 1e-9) {
    const h = Math.min(left, BALLISTICS.substep);
    const s = velocity.length();
    const drag = k * s;
    velocity.x -= drag * velocity.x * h;
    velocity.y -= (drag * velocity.y + gravity) * h;
    velocity.z -= drag * velocity.z * h;
    position.addScaledVector(velocity, h);
    flown += velocity.length() * h;
    left -= h;
  }
  return flown;
}

/**
 * The trajectory lines. `page`: `scene`. `start(color)` a round's line,
 * `point(line, x, y, z)` as it flies, `end(line, kind)` where it stopped
 * ('body', 'world' or 'expired'); `tick()` a frame.
 */
export function createTrajectoryLines(page, { time = 8 } = {}) {
  const MAX_SEGMENTS = 60000;
  const lines = [];        // { color, points: [x,y,z,t,...], end: null | { kind, x, y, z }, ended: t }
  let on = false;
  let mesh = null;
  const positions = new Float32Array(MAX_SEGMENTS * 2 * 3);
  const colors = new Float32Array(MAX_SEGMENTS * 2 * 4);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage));
  const now = () => performance.now() / 1000;
  const END_COLOR = { body: [1, 0.15, 0.15], world: [1, 0.85, 0.2], expired: [0.6, 0.6, 0.6] };

  function build() {
    if (mesh) return;
    mesh = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, depthTest: true, fog: false, toneMapped: false,
    }));
    mesh.name = 'trajectories';
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
  }

  const api = {
    get on() { return on; },
    get time() { return time; },
    set(v) {
      on = !!v;
      if (!on) lines.length = 0;
      return on;
    },
    setTime(s) { if (Number.isFinite(s) && s > 0) time = s; return time; },
    /** A new round's line, or null while the tool is off. */
    start(color = [0.3, 0.9, 1]) {
      if (!on) return null;
      const line = { color, points: [], end: null, ended: 0 };
      lines.push(line);
      if (lines.length > 4000) lines.shift();
      return line;
    },
    point(line, x, y, z) {
      if (!line || line.end) return;
      line.points.push(x, y, z, now());
    },
    end(line, kind = 'world', at = null) {
      if (!line || line.end) return;
      if (at) line.points.push(at.x, at.y, at.z, now());
      const n = line.points.length;
      line.end = n >= 4 ? { kind, x: line.points[n - 4], y: line.points[n - 3], z: line.points[n - 2] } : { kind, x: 0, y: 0, z: 0 };
      line.ended = now();
    },
    tick() {
      if (!on && !mesh?.parent) return;
      if (!on) { mesh.parent?.remove(mesh); return; }
      build();
      if (page.scene && mesh.parent !== page.scene) page.scene.add(mesh);
      const t = now();
      let v = 0;
      const put = (x, y, z, r, g, b, a) => {
        positions[v * 3] = x; positions[v * 3 + 1] = y; positions[v * 3 + 2] = z;
        colors[v * 4] = r; colors[v * 4 + 1] = g; colors[v * 4 + 2] = b; colors[v * 4 + 3] = a;
        v++;
      };
      for (let i = lines.length - 1; i >= 0 && v < MAX_SEGMENTS * 2 - 12; i--) {
        const line = lines[i];
        const p = line.points;
        const [r, g, b] = line.color;
        // Each piece fades on its own clock, from when the round passed it.
        for (let j = 4; j < p.length && v < MAX_SEGMENTS * 2 - 12; j += 4) {
          const age = t - p[j + 3];
          if (age > time) continue;
          const a = Math.max(0, 1 - age / time);
          put(p[j - 4], p[j - 3], p[j - 2], r, g, b, a);
          put(p[j], p[j + 1], p[j + 2], r, g, b, a);
        }
        if (line.end) {
          const age = t - line.ended;
          if (age <= time) {
            const a = Math.max(0, 1 - age / time);
            const [er, eg, eb] = END_COLOR[line.end.kind] ?? END_COLOR.world;
            const s = 0.25, { x, y, z } = line.end;
            put(x - s, y, z, er, eg, eb, a); put(x + s, y, z, er, eg, eb, a);
            put(x, y - s, z, er, eg, eb, a); put(x, y + s, z, er, eg, eb, a);
            put(x, y, z - s, er, eg, eb, a); put(x, y, z + s, er, eg, eb, a);
          }
          // A line wholly faded is forgotten.
          if (age > time && (p.length < 4 || t - p[p.length - 1] > time)) lines.splice(i, 1);
        }
      }
      geometry.setDrawRange(0, v);
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
    },
    get count() { return lines.length; },
  };
  return api;
}
