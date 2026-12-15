# Ballistics and rocket smoke (local mod)

The owner: a request to experiment with muzzle velocity, bullet drop and tracers, with a debug view that draws every trajectory for a while; travel time from the round's speed, and rounds that lose energy and drop faster over distance, as in reality. And of the Bazooka's trail: "make it
more realistic now right? like have it more streaky, instead of separate balls
of smoke?"

## Small-arms rounds fly for real (`viewer/ballistics.js`)

Retail flies a soldier's round at its `velocity` in a straight line
(`gravityModifier 0`, no drag); the page's bots did not fly theirs at all (the
referee's instant ray). Now every rifle, SMG, machine gun and pistol round, the
human's and the bots':

- leaves at its gun's real muzzle velocity (`MUZZLE`, by weapon name; the
  round's own `velocity` for a weapon not in the table);
- is slowed by air, `dv/dt = -k |v| v` (`DRAG`: 0.0006/m for a full-power
  rifle or MG round, 0.0012 for the StG 44's short round, 0.0016 for a 9 mm
  from an SMG, 0.0018 for a pistol);
- falls at Earth's 9.81 m/s^2 (the engine's 14.73 stays the world's, for
  vehicles and shells), so the slower it gets the more it drops;
- arrives after the time its flight takes, and meets a man or a wall only when
  it gets there.

| gun | 100 m | 300 m | 500 m |
|---|---|---|---|
| K98 (760 m/s) | 0.15 s, 711 m/s, 0.11 m drop | 0.43 s, 634 m/s, 0.88 m | 0.78 s, 560 m/s, 2.7 m |
| StG 44 (685) | 0.17 s, 602 m/s, 0.13 m | 0.53 s, 476 m/s, 1.25 m | 1.02 s, 373 m/s, 4.2 m |
| MP40 (400) | 0.28 s, 338 m/s, 0.38 m | 0.97 s, 247 m/s, 4.0 m | 1.93 s, 179 m/s, 14 m |
| Colt (253) | 0.45 s, 210 m/s, 0.94 m | 1.58 s, 147 m/s, 10 m | 3.2 s, 105 m/s, 39 m |

How: the round every hand weapon and vehicle MG already flies through
`gunfire.js` (hidden, for its world impact) gets the law at launch
(`round-launch.js` `spawnTracer`, `law`) and is stepped by it
(`projectile-flight.js` `advanceTracers`); its body test was already in flight
(`guns.bodyCast`, `vehicle-hits.js`). A bot's bullet now goes the same way as
his rockets (`bot-rounds.js` `entry.bullet`, `launch`): fired through
`guns.fireShot` down his deviated aim, priced and billed where it lands. The
crack past the human and the suppression it puts on him still start at the
muzzle (`map.html` `launchRound`). Damage keeps retail's fall-off with the
distance flown. A knife, a stab, a shotgun's pellets and every charge stay as
they were.

`?ballistics=0` puts the straight retail rounds and the bots' instant rays
back. Off in the headless match and the tests.

## Tracers ride the rounds

A tracer (every 3rd MG round, 2nd SMG round, every rifle round, as before:
`tracers.js` `pick`) is now drawn on the round itself (`follow`): its head where
the round is, its tail down its heading, at the round's real speed, gone where
it stopped. Vehicle guns keep their own baked streaks.

## The trajectory tool

Every small-arms round's path as a line, each piece fading over `time`
seconds from when the round passed it, with a cross where it stopped: red on a
man, yellow on the world, grey where its life ran out. The human's rounds are
green, the Germans' red, the Russians' blue.

- `?trajectories=1`, or `?trajectories=<seconds>` (default 8);
- the game console (`~`): `Debug.trajectories 1` / `0`, `Debug.trajectoryTime 15`;
- `window.__trajectories` with `?shots`.

## Rocket smoke as one trail (`viewer/smoke-ribbon.js`)

Retail's `e_rocketFume` puts out 100 round puffs a second (`Em_rocketFume_
Smoke`, the `e_muzs1_I` sprite), each braked to a stop behind the rocket: a
string of beads. That emitter is now skipped (`effects.js` `play({ skip })`;
the motor's flame, `Em_rocketFume_Fire`, stays) and the rocket draws a ribbon
through the points it passed: one camera-facing strip per trail, a procedural
texture streaked along the flight with soft billows, thin and dense at the
motor and spreading to 2.8 m and fading over about 5.5 s, each point on its own
clock, drifting up and wandering a little. It stays when the round lands until
it has faded. `RIBBON` holds every number; `?smokeribbon=0` puts the puffs
back.

## Headshots in the kill feed

The owner: a new headshot icon in the kill feed, drawn from the supplied game assets, transparent and in keeping with the HUD's style. A kill whose
round went through the head (`soldier-death.js` `isHeadHit` on the killing
hit's bone; a bot's `opts.hit`, the human's `soldierArmor.lastHit`; never a
splash) prints its line with `icons/hud/icon_headshot.png` between the weapon
and the victim: `Killer [MP 40] (skull) Victim` (`chat-log.js` `deathLines`
gives the line an `icon` and where it goes, `comms.js` `paintChat` draws it a
line high, smoothed). The icon is drawn in the style of the HUD's own glyphs
(the radio icons, the debriefing's death skull): a bone skull with a heavy
black outline, a red crosshair on the forehead and a gold impact, on
transparency. 256 px, drawn by `headshot_icon.py` in this folder
(`python3 headshot_icon.py <out dir>`).

## Aircraft guns at real speed, 5 s (2026-11-11)

The owner, on never landing a hit on a far plane: rounds should fly at a realistic speed and live about 5 seconds. Retail flies every vanilla fighter's
round at 400 m/s for 1.5 s, so a burst ended about 600 m out, closer than
the view distance now lets a pilot see his target.

`ballistics.js` `AIRCRAFT_GUNS` / `aircraftRoundLaw`: a gun on an aircraft
hull (`vehicle-instance.js` collects a plane's seat guns with `aircraft: true`
and a 5000 m range cap) whose round is a flat slug (some speed of its own, no
gravity in the data, no blast `radius`) leaves at its real muzzle velocity
with the plane's own speed added: the .50 M2 (Corsair, Mustang, B-17, SBD)
870 m/s, the .303 (Spitfire) 745, the MG 17 (Bf 109, Stuka) 755, a rear
gunner's 7.92 790, the Type 97 (Zero, Val) 745, the ShVAK (Yak-9) 790, 850 for
a gun not named. It flies under drag (`k` 0.0005, about 60 % of its speed at
1 km, as a .50 ball round) and Earth's gravity, and lives 5 s for tracer and
plain round alike: about 2.3 km, 120 m of drop at the end. Bomb racks
(`velocity 0`), torpedoes and rockets keep their own flight. The torpedo
Val's drawn rounds (`kind shell`) take the same speed and life on the
projectile path. Bot pilots lead with the same speed and gravity
(`bot-pilot.js` `groupBallistics`). `?aircraftguns=0` puts retail's back.

Measured on Wake from a Corsair: rounds leave at 858 m/s, are at 460 m/s at
2 s and 270 m/s at 5 s, where they expire.

## Per-weapon rounds (2026-11-23)

The owner: set a muzzle velocity for every infantry weapon (vehicle weapons left for later), with drop derived from muzzle velocity, barrel length and calibre; keep it simple, as fixed values per weapon.

`viewer-4x/ballistics.js` `MUZZLE` is now one row a hand weapon, `[pattern,
muzzle velocity, k]`, both fixed; a shot only reads them, and the flight is
the same integration as before (drag `dv/dt = -k |v| v`, 9.81 m/s^2).

- **Velocity:** the gun's own, from its barrel, for its wartime round: Kar98k
  760, No.4 744, M1 Garand 853, Mosin M91 865, Gewehr 43 746, FG 42
  (Secret Weapons' `Gewehr42`) 740, Type 5 730, StG 44 685, Johnson 866
  (the owner's figure, 2,840 ft/s), BAR
  860, Bren 743, DP-28 840, Type 99 LMG 715 (was 730), Breda 30 620, MP40
  400, MP18 380, Sten 365, Thompson 285, M1911 253, P38 365, TT-33 420,
  Nambu 290, the trench gun's buckshot 400.
- **Drop:** `k = rho * Cd * A / (2 m)` for each cartridge's bullet, worked out
  once: 7.92x57 sS 0.00076, .303 0.00080, .30-06 0.00091, 7.62x54R 0.00094,
  7.7 Arisaka 0.00077, 6.5 Carcano 0.00067, 7.92 Kurz 0.00132, 9x19 0.00171,
  .45 ACP 0.00149, 7.62x25 0.00178, 8 mm Nambu 0.00169, 00 buck 0.00454
  (Cd 0.30 pointed rifle bullet, 0.33 Kurz/Carcano/Tokarev, 0.35 round-nose
  pistol bullet, 0.47 a ball). Buck is now 0.0085, from its published
  velocities (a ball near the speed of sound drags more than its subsonic
  0.47), and a 28 g slug is 0.0055 at 475 m/s (`features/sw-shotgun`,
  "Shells"). Before, k was by kind (rifle 0.0006, SMG
  0.0016, pistol 0.0018) with the Kurz and the .45 named.
- **The owner's check** (2026-11-23): M91/30 865, TT-33 420, Breda 620-630,
  shotgun 335-404 m/s agree with the table; the Johnson was 853 and is 866.
- **What it gives at 100 m** (drop below the line, time of flight): Garand
  7.3 cm / 0.12 s; Kar98k 9.3 cm / 0.14 s; StG 44 11.7 cm / 0.16 s;
  MP40 35 cm / 0.27 s; Thompson 68 cm / 0.38 s; M1911 85 cm / 0.43 s.
- **Newly flown:** the Johnson, the Mosin `M91` / `M91Iron` (the old
  `mosin` pattern missed the name), TT-33, Type 5, Breda and the shotgun flew
  the game's own round speed before. Road to Rome's `K98Bayonet` and
  `No4Bayonet` (rifles with the bayonet fitted, which fire) were skipped as
  melee; only a bare `Bayonet` is now.
- **Not changed:** the mounted MG42 and Browning rows, the aircraft guns,
  shells, rockets, grenades. A weapon the table does not name (another
  mod's) keeps the round's own speed with the kind's k (`DRAG`, now rifle and
  MG 0.0008, SMG 0.0017, pistol 0.0018).
- **Checked:** every hand weapon with a first-person rig in the three trees
  through `ballisticLaw` in node, and the 4x page serving the table (26 rows).
  Not tested by firing in game; `tests/test_loaded_rounds.py` reads the old
  `viewer/` tree's copy.
- **Published** 2026-11-23 to 1942reforged.com (version `bc56791c`); the live
  `ballistics.js` matches the tree.
- **Audit of every infantry weapon** (2026-11-23, the owner: a check for any infantry weapons still missing): every kit's weapons in vanilla,
  Road to Rome and Secret Weapons (`kits.json`, `loadouts.json`) and the
  added M91, M91Iron, TT33, NVAShovel and mines run through `ballisticLaw`.
  All 34 guns (every spelling) have their own row. Two non-guns fell to the
  fallback and were flown as bullets: the MPL-50 shovel (`NVAShovel`, a
  `KnifeProjectile` jab at 50 m/s) and Secret Weapons' worn jetpack
  (`GermanElite_RocketPack`); both are now in `NOT_A_GUN` with the knives.
  Bazooka, Panzerschreck, rifle grenade, grenades, knives, mines and charges
  keep their own flight, as before. Published 2026-11-23 (version `94c64ece`).

## A tree without the brought-in models (2026-12-09)

A tester's tree, extracted from the retail game alone, 404'd on `models/NVAShovel.glb`: the swapped-in weapons (`kit-swaps.js`) come from other games and the owner's own models, not the retail archives. `kit-swaps.js` `missingModels` now asks the server for each swap's `models/<name>.glb` (HEAD) before the loadouts are built (`kit-loadout.js`). A swap, added item or second kit whose model answers 404 is left out, so the kit keeps its retail weapon. Anything other than a 404 counts as present. In our tree and on the live site all thirteen are present.
