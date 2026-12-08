# Tank sight and real shell flight (2026-11-24, published as 81ba8884)

The owner, 2026-11-24: "let's try the revised tank gameplay ... test on the
Sherman tank on el Alamein, realistic velocity shells, tank sight with correct
magnification, maybe get some of the same sniper scope code? ... Increase the
bazooka speed too then right with realistic ballistics". All of it is behind
`?tankguns=1`; without the flag the game is as it was.

## Shells and rockets (`ballistics.js` `TANK_GUNS`, `tankRoundLaw`)

| Weapon | Retail | Now | Drag k (1/m) | Where it comes from |
|---|---|---|---|---|
| Sherman 75 mm (`ShermanGunBarrel`) | 100 m/s, 14.73 m/s^2 | 619 m/s, 9.81 | 1.2e-4 | AP M61, 2,030 ft/s; k fitted to keep 89 % of its speed at 1 km |
| Bazooka | 50 m/s, 0.2 x 14.73 | 83 m/s, 9.81 | 3.3e-4 | M6A3 rocket, burnt out in the tube, 1.59 kg, 60 mm, Cd 0.3 |
| Panzerschreck | 50 m/s, 0.2 x 14.73 | 110 m/s, 9.81 | 3.4e-4 | RPzB.Gr. 4322, 3.25 kg, 88 mm |

Every one lives 10 s. `round-launch.js` `spawnProjectile` launches the shell
at the law's speed with Earth's gravity, no display speed scaling and no
rocket motor; `projectile-flight.js` applies its own drag (`shot.dragK`) in
place of the engine's; `bot-pilot.js` `groupBallistics` leads with the same
speed and gravity, so bots aim for it.

Drop, fired level: the Sherman's shell falls 2.1 m by 400 m, 8.8 m by 800 m,
61 m by 2 km. The bazooka's rocket falls 1.8 m by 50 m and 7.3 m by 100 m (a
real bazooka's leaf sight has 100/200/300 yd marks for this), the
Panzerschreck's 1.0 m and 4.2 m.

Checked in the page (El Alamein, the Allied base's Sherman, gun at +4.9
degrees): the shell's height against the model's, metres, at ground range:

| Range | 183 | 594 | 931 | 1308 | 1464 |
|---|---|---|---|---|---|
| Model | 15.3 | 46.0 | 67.4 | 87.0 | 93.7 |
| Shell | 15.5 | 47.0 | 69.1 | 89.4 | 96.4 |

The steady 0.1 degree high is the engine's own launch lift
(`ROOT_SPEED_LIFT`, 2/30 of a tick's gravity, FA-23), left as it is: the
sight is in effect zeroed 0.1 degrees high.

## The sight (`tank-sight.js`)

Z in a seat whose gun flies by the law (the Sherman's driver) puts the eye to
the gunner's telescope; Z again takes it away.

- **The view is the gun's.** The camera sits on the bore just past the gun's
  own parts (measured off the barrel's geometry; the bore's origin is the
  trunnion, inside the turret), turned with the turret and the hull. The free
  look still steers the turret; the sight shows where the barrel has got to.
- **Magnification.** The M70F: 12 degrees across the drawn circle (about 3x).
  The circle is 92 % of the screen's height, which makes the camera's field
  13.0 degrees. The mouse turns at the zoom (`mouse-input.js` `lookScale`).
- **The reticle** is `ui/assets/sights/sherman-m70f.svg`: the owner's drawing
  (`/Users/espen/Claude/sherman-sight.svg`, kept as drawn) with its range
  rows moved to the AP M61's drop, as the owner asked ("adjust the markings
  rather than the game"). The top cross is the bore line, so the camera looks
  3.8 degrees below it and the cross lands on what the gun points at. Rows,
  in the SVG's 1080-unit frame: 400 m 271.1, 800 m (8) 296.0, 1200 m 322.6,
  1600 m (16) 351.0, 2000 m 381.4, 2400 m (24) 413.9, 2800 m 448.7, 3200 m
  (32) 486.0, 4200 m (42) 591.5. Each tick and number keeps its x; the 42s
  moved out beside their ticks.
- **The cross at the centre (2026-12-07).** The owner: "most shots you'll do
  is straight at the cross at the top right? I'd rather want that in the
  middle instead of feeling like I'm aiming super far down". `make_tank_sight.py`
  now draws the bore cross at the glass's centre (`CROSS` 540) and every row
  under it 292.3 units lower, for all 16 reticles (8 guns, AP and HE), and
  `TANK_SIGHT.svg.crossY` is 540, so `crossDeg` is 0 and the camera looks down
  the bore. Rows that no longer fit on the glass are left out: the Sherman's
  AP keeps 8 to 42, its HE 8 to 24, the Chi-Ha (349 m/s) 8 and 16.
- **Three layers**, as the sniper scope's: the reticle, the tube (black
  outside the circle, its edge darkened) and the eye shadow, a soft round
  hole that slides off the glass as the bore turns (a fast slew blacks the
  sight out), and jumps on a shot. The reticle and the tube are one rigid
  optic and stay on the bore, so the aim is never false.
- The HUD crosshair is hidden while sighted.

## AP and HE, and every vanilla tank gun (2026-11-24)

The owner: "a high explosive shell might take out a tank at one hit right?
depending on the angled armour and which side it hits the enemy tank?"

`ballistics.js` `TANK_GUNS.rounds` now carries each gun's ammunition with its
speed, drag and penetration (mm square on, at the muzzle):

| Gun | Round | m/s | mm | Kind |
|---|---|---|---|---|
| Sherman 75 mm M3 | AP M61 / HE M48 | 619 / 463 | 90 / 20 | ap / he |
| Panzer IV KwK 40 L/43 | PzGr 39 | 740 | 110 | ap |
| Tiger KwK 36 | PzGr 39 | 773 | 140 | ap |
| T-34 F-34 | BR-350A | 662 | 80 | ap |
| T-34-85 ZiS-S-53 | BR-365 | 792 | 120 | ap |
| Chi-Ha 57 mm Type 97 | AP | 349 | 25 | ap |
| M10 3 in M7 | M62 | 792 | 120 | ap |
| Pak 40 | PzGr 39 | 790 | 120 | ap |
| Bazooka | M6A3 | 83 | 100 | heat |
| Panzerschreck | 4322 | 110 | 160 | heat |

**X** in the Sherman switches AP and HE (a word comes up on the screen) and
the sight swaps to that round's reticle,
`ui/assets/sights/sherman-m70f-he.svg`, drawn the same way for HE's flight
(`tools/bf1942-models/make_tank_sight.py` writes both from the owner's drawing; the rows are
`247.7 + atan(drop / range)` in degrees x 77.08 units). The HE rows land
almost on the owner's original marks (290 against 296, 336/344, 439/441,
561/559, 921/940): the drawing was an HE scale to begin with. Bots load AP.

## Armour (`armour.js`)

A round with a law that strikes a hull in `ARMOUR.tanks` (Sherman, Panzer IV,
Tiger, T-34, T-34-85, Chi-Ha, M10; since 2026-12-04 also the Hanomag, M3A1,
Ho-Ha, Wespe and Priest, below) is priced by the armour, not by retail's
table (`round-impact.js`; the round's law rides on the shot to its impact).

1. **Plate.** Hull or turret: the hit at or above the turret's foot (the
   lowest drawn part of the gun's `...Tower` node, in the hull's frame). The
   face: for the hull, the collider's face (its heading); for the turret, the
   side the round comes from in the turret's frame (a parked tank's turret
   collision does not always turn with it). A level round only meets upright
   plates; the roof takes a plunging one, the belly a rising one.
2. **Thickness in the way.** The plate's real slope from the table (the
   collision mesh is upright boxes), the obliquity between the round's path
   and that plate's normal, and the plate over its cosine.
3. **The round.** AP: penetration x (speed at the hit / muzzle)^1.43; past 70
   degrees it glances. HEAT: the same at any speed; past 80 degrees it is a
   dud. HE: 20 mm, so only thin plate.
4. **Price,** a share of the hull's hit points: through 0.55 + 0.45 x spare
   armour (up to as much again) + -0.1..0.3 (AP; HEAT a little less, HE a
   little more), so a penetration usually knocks the tank out and otherwise
   leaves it burning; stopped 2-5 % (AP), 3-6 % (HEAT), 4-8 % (HE); glanced
   0.5-1.5 %.
5. **Blast.** AP bursts in 1.5 m, HEAT 2 m; HE keeps its own (10 m on the
   Sherman's, for the infantry round it). The struck hull is not billed by
   the blast as well.

Figures (mm / degrees from upright), hull then turret, front, side, rear, top:

| Tank | Hull | Turret |
|---|---|---|
| Sherman | 51/56, 38, 38, 19 | 76/30, 51/5, 51, 25 |
| Panzer IV | 50/12, 30, 20/10, 12 | 50/10, 30/25, 30/15, 10 |
| Tiger | 100/9, 80, 80/9, 25 | 110, 80, 80, 25 |
| T-34 | 45/60, 40/40, 40/47, 20 | 52/30 round, 16 |
| T-34-85 | 45/60, 45/40, 45/47, 20 | 90, 75/20, 52/10, 20 |
| Chi-Ha | 25/9, 25, 20, 10 | 25/11 round, 10 |
| M10 | 38/55, 19/38, 19, 10 | 57/45, 25/20, 25, open |
| Hanomag | 14.5/30, 8/35, 8/30, open (belly 5) | none |
| M3A1 | 12.7, 6.35, 6.35, open (belly 6) | none |
| Ho-Ha | 8, 6, 6, open (belly 4) | none |
| Wespe | 20, 15, 15, open (belly 5) | shield 10/20, 10, 10, open |
| Priest | 51/56, 12.7, 12.7, open (belly 13) | shield 12.7 round, open |

The light armour (2026-12-04). The owner, of a Hanomag on Berlin: "WAY more
health than tanks! I'm slamming like 4 rockets from the bazooka into this
thing". Out of the table, a rocket on a half-track was priced by retail's:
10 x the 226/46 modifier 5 = 50 on a square side, less by the angle term,
plus a little splash, so 2 to 4 rockets; one through a Panzer IV's 30 mm side
took 90 % or more. The half-tracks and the open-topped guns are in the table
now, their figures the common published ones, so a rocket goes through them
as through a tank. Measured in the page with the bazooka (Soviet anti-tank
kit, Berlin), square on from 7 m: the Hanomag 100 to 0.05 HP, burning, with
one rocket; the Panzer IV from behind 100 to 0.13. `tests/test_armour_table.py`.
A hull still out of the table (the expansions', `Not done`) keeps retail's.

Checked on El Alamein's parked tanks, rays from each side at hull and turret
height (`armourHit` on the real collider hits):

| Target | Sherman AP (600 m/s) | Panzer IV AP (720 m/s) |
|---|---|---|
| Panzer IV, front | through (51 mm in the way) | through |
| Sherman, hull front | stopped (91 mm: the 56 degree glacis) | through |
| Sherman, turret front | stopped (88 mm) | through |
| Tiger, front | stopped (101-127 mm) | turret stopped, hull through at square |
| Tiger, side and rear | through (80 mm) | through |
| M10, front 30 degrees off | turret stopped (93 mm), hull through | through |

Through the game's own path: the Sherman's AP into the M10's turret side at
11 m went through 26.6 mm and knocked it out in one (103 HP; retail 9.9). HE
into a Sherman's hull side at 49 degrees was stopped by 58 mm and took 7.6 HP
(retail 42.5); the hull lost exactly that, the blast billing it nothing more.

## Launcher sights (`launcher-sight.js`, 2026-11-24)

The owner: "how would you aim the bazooka and Panzerschreck ... because you
have to aim so high with these". A rocket leaves along the view
(`hand-aim.js`), so the screen's middle is where it goes at no range and each
range mark stands below it by the angle the rocket falls by that range
(`dropAt`, the flight's own law):

| Range | Bazooka (83 m/s) | Panzerschreck (110 m/s) |
|---|---|---|
| 50 m | 1.8 m, 2.07 deg | 1.0 m, 1.19 deg |
| 100 m | 7.3 m, 4.17 deg | 4.2 m, 2.38 deg |
| 150 m | 16.6 m, 6.32 deg | 9.5 m, 3.61 deg |
| 200 m | 29.8 m, 8.48 deg | 17.0 m, 4.87 deg |

Put the mark for the distance on the target: the tube is then laid that much
high, as the real front sights did it. Drawn in angle (SVG over the canvas,
under the HUD), so they hold at any field of view.

- **Aimed** (right button): the weapon's own iron sight on the screen's
  centre, as the rifles' ADS does it (`ads.js` `LAUNCHER_ADS`: the two sight
  points named in the grip's frame, read off the first-person models, since
  neither launcher's sight is a mesh of its own), and over it only the range
  marks: a short bar either side of the line, the range beside it. The zoom
  is 1.2x (retail's 2x was no part of an open sight). The HUD crosshair goes.
  - Bazooka: front post on the tube's top at z -0.20 (tip 0.151 up), rear
    sight on the top at z 0.50.
  - Panzerschreck: on the tube's left, the rear sight an open frame at
    z -0.231, the front sight at the muzzle (z -0.613) a small frame whose
    bar between its two windows (x -0.047, y 0.068) is the mark.
  - First version (replaced the same day): a drawn sheet-steel frame in a
    peep ring for the bazooka and a post in a shield window for the
    Panzerschreck, at 2x. The owner: "I can see the iron sight to the right,
    and the scope sight in the middle, did these bazookas really have scopes
    lke this?" They did not: both had open iron sights, no glass, no
    magnification, so the model's own sight is now the one aimed through.
- **From the hip:** a small ladder of the same marks under the crosshair.

The engine's launch lift (`ROOT_SPEED_LIFT`, 0.98 m/s up on a round that takes
the soldier's or the hull's speed) is not added to a round under the law: it
sent a rocket 0.7 degrees high and the tank shell the 0.1 degrees measured
above. The sights are drawn for a round that leaves level.

## The new bazooka (`weapon-graft.js`, 2026-11-24)

The owner: "can you add this allied bazooka instead? replacing the old one,
this one has a proper sight with 3 set ranges, I'll adjust the ADS for
this". The owner's Blender model, built on the game's `Bazooka.glb`, is
`viewer-4x/models/weapons/m1-bazooka.glb` (kept as delivered). It replaces
the old one everywhere it is drawn (first-person rigs, held weapons, poses,
a dropped kit) through a GLTFLoader plugin every page loader carries
(`shared-textures.js` -> `graftOnLoad`): a loaded scene with `BazookaComplex`
takes the owner's geometry for it and `BazookaTrigger`, and gets the owner's
`sight` (front frame) and `sight-eye` (rear peep) under its `Bazooka` node.
The game's material stays: its texture is the 2048 px upscale of the same
atlas (the owner's embedded 512 px picture differs from it by 2/255 on
average, compression). `?newbazooka=0` keeps the old one. Checked by loading
`USMarineSoldier__Bazooka.fp.glb`, `Bazooka.glb` and
`USSoldier__Bazooka.pose.glb` through the page's loader: each carries the
1093-vertex body and both sight parts on the 2048 px texture.

Its sight, measured in the bazooka's frame: the peep's hole (3.2 mm radius)
at x -0.0578, y 0.1456, z 0.11; the front frame at z -0.491 with bars at
y 0.104, 0.056 and 0.001. From the peep, parallel to the bore, the bars stand
3.96, 8.48 and 13.53 degrees low: for the 83 m/s rocket, **95, 201 and 315
m**. A 100/200/300 m sight, as the real M1's was (in yards).

So, aimed (`ads.js` `LAUNCHER_ADS`): the eye 12 mm behind the peep, the line
from the peep parallel to the bore, and the weapon drawn in the world's own
perspective (`hand-weapon.js`, `trueSight`: the near pass's field of view
and near plane go to the world's as the aim comes up, as the PiP scope's
do), so the bars stand at the angles they are built at. The drawn range
marks are off for it (`launcher-sight.js`); the hip ladder stays. The owner
is to set the aim with the tuner (`?adstune=1`); not looked at in the game
here (the test pane was hidden).

## Range steps, and no help from the hip (2026-11-24)

The owner, with three sight lines set with the tuner: "3 steps to adjust the
distance you're aiming ... first is 15m ... 100m ... 200m ... arrow keys up
and down maybe when in aim mode?" And of the hip ladder: "this makes the
bazooka super easy to aim, can you remove it? also remove the yellow
crosshair like we do in the sniper."

- **Steps** (`ads.js` `LAUNCHER_ADS.steps`): the bazooka's three rows, the
  owner's, each a whole ADS tune row (`tuneOf` takes the step's), so the
  bar for that range sits on the screen's centre. Up and down arrow while
  aimed (`launcher-sight.js`), a word on the screen ("100 M"); it starts at
  15 m and keeps its step between aims.
- **The rocket follows the step** (`hand-aim.js` `HAND_AIM_LIFT`): the round
  leaves along the view, so with the 100 m bar on a tank it would land 7 m
  short. On a step the launch is laid above the view by the elevation that
  brings the rocket back to its own height at that range (`ballistics.js`
  `elevationFor`, bisection on the flight): 0.62 deg at 15 m, 4.20 at 100 m,
  8.67 at 200 m. Checked on the aim ray: lifted 4.196 deg, its heading kept.
- **From the hip:** no ladder, and no cross (`kit-swaps.js` `LAUNCHER_WORDS`:
  `crossHair CHTNone`, the snipers' word), on both launchers.

## Turret traverse (`turret-rig.js` `TURRET_TRAVERSE`, 2026-11-24)

The owner: "we gotta have max rotation speed on tank turrets, I have a high
sensitivity mouse, so the sherman can turn the turret very fast now". Retail's
servo commands `input x maxSpeed` with only the wire's +-16 for a ceiling: a
fast hand turned the Sherman's tower (`maxSpeed 35`) 412 degrees in a second.
Under the flag each tank's turret is held to its real powered traverse
(deg/s): Sherman 24 (15 s a turn, hydraulic), Panzer IV 14, Tiger 8, T-34 30,
T-34-85 21, Chi-Ha 12, M10 6 (hand-cranked); the gun's elevation to 6 deg/s.
Only the turret (`...Tower`) and the main gun's mount (`...GunBase`,
`...CannonBase`); the commander's MG and every other gun keep retail's law.
Checked on the servo itself at the wire's full input: 24, 8 and 6 degrees in
one second for the Sherman, Tiger and M10; 6 for the Sherman's elevation.

## Published (2026-11-24, version 81ba8884)

The owner: "Publish everything man ... that means tank shells and everything
can be published to the live site too". `TANK_GUNS.on` is now on unless
`?tankguns=0` (the flag every part above keys off: the shells and rockets,
the armour, the sights, the turret traverse, the bazooka's sight and steps).
With it:

- **Every tank's turret** (`TURRET_TRAVERSE`): the rest of the turreted
  armour added (Sherman Calliope 24, M3 Grant 18, M11/39 14, Greyhound 15,
  Wirbelwind 30 and 20 up, Wespe 4), and the ease the owner asked about
  ("Do turret turning back then have acceleration in their movements?"):
  each capped axis winds up to its speed in 0.3 s and runs down in 0.3 s.
  Checked on the live Sherman rig at full input: 8, 16, 24 deg/s at 0.1,
  0.2, 0.3 s, then 16, 8 as it stops; elevation 2, 4, 6.
- **Every tank gun gets AP and HE and the sight** (the owner: "just add the
  two gun sights for the sherman shells for all of them for now, I'll make
  custom later"): HE rows for the Panzer IV, Tiger, T-34, T-34-85, Chi-Ha,
  M10 and Pak 40, and `make_tank_sight.py` writes each gun its own pair from
  the owner's Sherman drawing, the rows moved to that gun's shells
  (`ui/assets/sights/<gun>-ap.svg`, `-he.svg`; a row past the circle, the
  Chi-Ha's long ranges, is left out). `tank-sight.js` picks the gun's own.
  Checked in a Panzer IV: Z, then X, `panzeriv-ap.svg` and `panzeriv-he.svg`
  loaded and drawn.
- **The Panzerschreck as retail** (the owner: "German bazooka isn't ready
  either, so don't do ADS, just do the original zoom"): its retail zoom and
  cross, nothing drawn (`launcher-sight.js` `kinds`, `kit-swaps.js`
  `LAUNCHER`). Its rocket keeps the real flight and armour. Its sight points
  are kept in `ads.js` for later.

Checked in the page before publishing: every shader program runnable, the
eye's METER and ADAPT compiled and linked; the bazooka aimed on its 100 m
step (the lift 4.196 deg); the Sherman's vision slit exposed (the desert
and the towers, where it had burned white). Live: the changed files' hashes
match the built ones.

## Turret caps on every tank of a kind (2026-11-24, published as b97a3e66)

The owner: "strange, tiger tank is way faster to turn than the Panzer IV,
M11/39 ... the turret". Two misses in `turret-rig.js` `traverseCap`:

- **Only the first tank of each kind on a level was capped.** GLTFLoader
  suffixes a repeated name, so a level's second Tiger's turret is
  `TigerTower_1`, its third `TigerTower_2`, and the test was `/tower$/`. Every
  later one turned at retail's `input x maxSpeed`, a Tiger to about 320 deg/s
  with a fast hand, against the first Panzer IV's capped 14. Now the suffix
  is allowed. Checked on El Alamein's three Shermans: `ShermanTower`,
  `_1` and `_2` all 24 (`_1` and `_2` had none).
- **Four turrets named their seat, not their tank.** The nearest `control`
  above the M11/39's, M3 Grant's, Wirbelwind's and Wespe's turrets is the
  gunner's (`M11-39TowerPCO`, `M3GrantTowerPCO`, `FlakPanzerPCO1`,
  `Wespe_Gunner_PCO1`), not in the table, so none was capped. The tank is
  now read off the turret node's own name first (`M11-39Tower`,
  `Chi-ha_Tower`), then any `control` up the tree the table knows.

## Key hints (2026-11-25, published as 8daa3415)

The owner: "there should be some ui telling you that you can change the
range on the allied bazooka with the arrow keys ... each time you equip the
bazooka for a couple of seconds", "also the tank gun sight and switching
shell types". For 4 s (`hintSeconds`), above the weapon bar, key caps drawn
in CSS:

- the bazooka coming to hand (`launcher-sight.js`): `RMB` AIM | up, down
  RANGE 15 / 100 / 200 M;
- a seat with a sighted gun taken (`tank-sight.js`): `Z` GUN SIGHT | `X`
  AP / HE (the gun's own ammunition; X left out where it carries one).

Each time again on the next equip or seat. Seen in the page on El Alamein
for both.

## Bots engage at 600 m with the eight realistic guns (2026-11-27)

The owner: "update the tank script for them to shoot longer now that we have
realistic tank ballistics".

- **What it was.** Retail's AI data gives every tank main gun `maxRange 250`.
  A bot's fire plan engages within 90% of that, so about 225 m.
- **The change.** `ballistics.js` gives each of the eight guns the law flies
  (Sherman, Panzer IV, Tiger, T-34, T-34/85, Chi-Ha, M10, PaK 40) its AI
  weapon's name (`ai`), and `tankAiRange` returns `TANK_GUNS.botRange`, 600 m,
  for those.
  - `bot-fire.js` `weaponAiOf` reads it, so the fire plan, the target choice
    and the seat choice all see the same range. `bot-mount.js` now reads a
    seat candidate's raw weapons through `weaponAiOf` too.
  - The bots already lead and lift for the real flight
    (`bot-pilot.js` `groupBallistics`).
  - Everything else (coaxial MGs, the Katyusha, the Sturmtiger, AA guns)
    keeps retail's range.
  - `?tankguns=0` turns it off with the rest of the law. In node, where there
    is no `location`, it is off.
- **The real cap is sight.** A bot engages only what he sees, out to the
  level's AI `viewDistance`: Stalingrad 90 m, Berlin 55, Kursk 200,
  El Alamein 300. So on the city maps nothing changes. On El Alamein a tank
  now engages out to 300 m instead of 225. A longer sight for tank crews
  would be a separate choice.
- **Checked** in node: the eight guns read 600, the others 250. Not watched in
  a live match.
- **Published** the same day (version `01c50029`).

## Not done

- The other tanks' reticles are the Sherman drawing with moved rows; the
  owner is to draw their own. The Tiger's and the 792 m/s guns' rows sit
  close together under the cross.
- The Panzerschreck's own sight and steps.
- The expansions' armour (Grant, M11/39, StuG, Semovente, Greyhound and the
  rest) is not in the table: hits on them stay retail.
- A round's ammunition switch is instant; no reload is forced.
- No fight between bot tanks was watched with the law on; the headless runner
  keeps retail (the flag is the page's).
- The bazooka and Panzerschreck were not fired in the page (the name
  patterns were checked against their FireArms names).
- Not published.
