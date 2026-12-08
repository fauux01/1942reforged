# The Market Garden airlift

Status: built in viewer-4x on 2026-12-06, changed the same day after the
owner's test (section 5), and published to 1942reforged.com the same day
(section 6). Nothing is committed to git.

The owner, after the game's intro shot of the sky over the Arnhem bridge full
of parachutes: "Can we make a system where there's multiple planes contantly
flying over parts of hte map and when you spawn you are selected to one of
these planes ... you can't choose when you press 9, the parachute
automatically deploys ... if you don't press e to jump in time it will throw
you out automatically when getting close to the border of the map ... they
can't drop over enemy territory ... Enemy planes and flak can still shoot
these down ... the planes should go from south to north. There should always
be around at least 10 c-47 over the map, you get assigned a random plane when
you choose air spawn, so you don't see the spawn point moving across the map".
Then, while it was being built:
- "you actually sit inside hte c-47 before pressing E".
- "maybe you don't even get the choice when you press E? maybe the game
  decides at set points where the players get thrown out of the plane? ...
  bots to be kicked out with a 1 sec delay from each other to get that nice
  realistic line of parachutes behhind the c-47".
- The Berlin bombers "look realistic, but they are indestrutable".

This is a local mod. Retail Market Garden has no C-47 (vanilla has none at all;
it is XPack2's) and no airlift.

## 1. What it does

- **The stream.** C-47s in vics of three fly straight lines from south to
  north. North is -Z on the page: the ported engine code (`sonar.js`) and the
  map agree, and the British held the bridge's north end. A vic launches
  every 5.5 to 7.5 s, on a lane in the middle 40% of the combat area's width
  (x about 830 to 1490 on Market Garden; it was 520 to 1780, see section 5),
  115 to 150 m over the
  highest ground along it, at 55 m/s. Between 9 and 18 planes are over the
  combat area at any moment. On a level's first tick the stream is
  fast-forwarded a minute (silent, no effects), so the sky is full from the
  start.
- **The jump light.** A plane's light is green while the ground under it is
  nearer a control point the Axis does not hold than one it does. It must
  also be inside the combat area, at least 170 m short of the north edge.
  Neutral points count as friendly. This follows the live owners: capture
  the church and the drop zone moves.
- **The stick.** Each plane has 12 to 15 places. The players and bots who
  boarded take some; the rest are empty (extras are off, section 5), and an
  empty place is skipped at once when the stick goes. At a go
  point picked inside the plane's first green run, the stick leaves by the
  door, one man every 0.9 to 1.15 s. The go point is placed so the whole
  stick fits before the run ends. On a red light the stick waits. Within
  110 m of the north edge, whoever is left is thrown out 0.4 s apart.
- **The player.**
  - Picking the "Paradrop" flag on the deploy screen puts him in the cabin
    of a random plane that is over the map, or about to be, and has not
    reached its go point. His place in the stick is random. The ring stays
    where the level puts it.
  - He stands in a line in the cabin, looking about, until his turn.
  - A line in the HUD says the light, and his place in the stick or how
    many men are ahead of him.
  - E jumps early, only while the light is green. On red it does nothing.
  - The chute opens by itself 0.6 s into the free fall, about 1.1 s out of
    the door, like a static line. Key 9 does nothing for him until then.
- **Bots.**
  - 60% of the Allied bots who respawn (and any bot that draws the
    paratrooper points) board the same way.
  - Their thinking stops while they are in the cabin, and they do not shoot
    from it.
  - They sit on two benches along the cabin walls, facing each other, in the
    C-47's own passenger pose (section 5).
  - They jump with the stick, their chutes open on the same static line,
    and they fight from where they land.
- **Extras (off since 2026-12-06, `?extras=1` brings them back).** Men who
  are not players: a canopy (the soldier's own
  `parachute.canopy.glb`, baked in its idle pose) and a dark figure under it,
  drawn as two instanced meshes for all of them. Each falls the second out of
  the door, opens over 1.2 s, comes down at 9.5 m/s drifting on a little
  wind, lands on the first surface under him (roof or terrain), and folds
  away within 3 s. About 130 to 190 are in the air at a time.
- **Damage.** Each plane has the C-47's 250 hit points (`C47.report.json`).
  - **Rounds.** A round's segment is tested against three boxes per plane
    (fuselage, wings and engines, tail), after a sphere test. A hit stops the
    round and is handed to the page as a metal (material 60) object hit. The
    page's own priced damage comes off, or 6 when the round has none. A
    round that starts inside a plane, a rider's own shot from the cabin,
    passes out through that plane.
  - **Flak fuses.** The flak38's shell carries `explodeNearEnemyDistance 10`
    (`maps/_shared/damage.json`). Its proximity fuse sees the planes as
    25-tonne hulls and bursts by them, and the burst is a blast (next
    item). This was read from the code, not fired in the game.
  - **Blasts.** Any blast hurts a plane within 1.5 times its radius plus
    6 m, by up to 90.
  - **The Axis guns' own fire.** Market Garden has no Axis aircraft, and
    the bots' AI does not aim at these planes. So the stream fires its own
    flak: around any plane over Axis-held ground, a salvo of 2 to 4 bursts
    every 1.6 to 3.2 s, scattered about 55 m around it. Each burst hurts a
    plane within about 22 m, by up to 75. This is the game's `e_FlakBig`
    burst with a flak smoke cloud.
  - **A plane shot down** catches fire and dives with a wing down, trailing
    black smoke. Its stick goes out of the door 0.4 s apart while it is more
    than 60 m up. Anyone still aboard when it hits the ground dies with it.

## 2. Where it is

All files are in `tools/bf1942-models/viewer-4x`.

- `airlift.js`: everything above. It is a module of its own with the
  `AIRLIFT` table of numbers at the top.
- `world.js` `#tick`: `this.airlift?.tick(this, dt)` runs before the players,
  so the stream moves on the world's tick and its men are held on the same
  tick.
- `world-soldier-tick.js`:
  - a rider (`player.ride`) is put in his cabin place each tick, by
    `hold`, and keeps his look;
  - a man out of the door (`player.autoChute`) pulls at 0.6 s of the fall,
    and his own 9 is ignored before that. The flag clears once he is on
    the ground with his chute closed, so a later bail-out from a plane is
    his own again;
  - the bots' own 1.2 s rule skips such a man.
- `world-fields.js` `combatTick`: a rider is outside the combat area's
  count, because his plane comes onto the map from outside it.
- `world-players.js` `spawnPlayer`:
  - a new life first releases any place the last one held;
  - then a paratrooper point, or an Allied bot drawn for the share, boards
    a plane;
  - with no plane to board, he falls back to the open-canopy spawn
    (`features/paratrooper-spawn`).
- `bot-referee.js`:
  - a bot in a cabin does not think and gets an idle input;
  - the dead-end-spawn retry and the spawn's seat entry leave a rider alone.
    The retry had re-boarded the bots six times over, because a man in the
    air stands on no walkable cell.
- `page-input.js` `useKey`: E goes to the airlift first, as
  `page.airliftJump`.
- `map.html`:
  - wraps `guns.bodyCast` and `guns.nearObjects`, so rounds and fuses see
    the planes;
  - calls `airlift.onImpact` from `guns.onImpact`;
  - builds the airlift beside the bombers;
  - hands the world the airlift before its step, and calls `airlift.frame`
    after `localLook.present`, at the same alpha the men in the planes are
    drawn at;
  - draws the jump-light line (`#airlift-light`);
  - with `?shots`, `window.__airlift` gives `stats`, `planes` and
    `hurt(id, hp)`.
- `?airlift=0` turns it off on Market Garden; `?airlift=1` turns it on
  anywhere with a combat area, a LAN room included.

The model is `models/mods/xpack2/C47.glb` (XPack2's own tree, under the
vanilla models base). It is merged by material, its gear, guns and collision
parts hidden as the Berlin bombers are, and drawn two-sided so the cabin has
walls from inside. One InstancedMesh per material serves every plane. Engine
sound is the B-17's run loop, on the lead plane of each vic.

## 3. Checked

- **Headless**, `airlift.js` in node with a mock level (Market Garden's
  control points and combat area, flat ground at 40), four minutes after the
  first:
  - 141 planes launched;
  - 1718 men out of the door;
  - 4 planes shot down by the Axis guns' fire (about 3%; 8 to 17% before
    the flak was toned down);
  - 12 to 18 planes over the map at every one-second sample.
- **In the game**, `map.html?map=market_garden&mute=1&shots`, Allies:
  - The C-47 model loads (`models/mods/xpack2/C47.glb`, 200).
  - A minute in: 11 to 15 planes over the map, 130 to 190 extras in the
    air.
  - Deploying on "Paradrop" put the soldier in a plane's cabin, 10th in its
    stick, with "RED LIGHT - hold - place 10 in the stick" over the German
    side. Inside, the fuselage's walls show.
  - Over the Allied side the light went green ("GREEN LIGHT - GO - you are
    next"). The stick put him out, the chute opened by itself, and he came
    down at 9.6 m/s with 30 of 30 HP.
  - From the ground in the drop zone, looking south: C-47s in a line, each
    with its stick of parachutes trailing behind and below it, as in the
    intro. 100 to 120 fps.
  - A ray cast up from 40 m under a plane through the page's own
    `guns.bodyCast` struck its belly at 38.5 m (material 60, an object).
    Feeding that point to `onImpact` by hand with 20 damage took 20 HP off.
  - Real rounds: on foot with the StG44, six trigger pulls at a plane put
    60 m in front of him landed 7 hits and took 20 HP off (132 to 112).
  - A shot from inside the cabin: four trigger pulls, 0 hits, the plane's
    hit points unchanged (after the fix above; before it, the round would
    have met the fuselage box at distance 0).
  - E in the cabin: placed 9th in the stick, on green, E put him out at
    once with 12 men still aboard. His chute was falling at the next read
    and open by 1.6 s.
  - With `botCount=16`: after the Allied bots were killed, 7 of 8 boarded
    on respawn. 25 s later 5 were out under open chutes with 30 HP. That run
    used a share of 0.4. The share is now 0.25 and that was not run again.
  - `__renderer.info.programs`: 156 programs, none failed. No GLSL was
    written; the materials are cloned from the model's.
  - No console errors other than the three every load of the page already
    shows (a refused connection to the room server and a 404), which were
    there before this change.
- Not checked in the game:
  - a flak38 fired at a plane. The human was seated in one, but the test
    hook listed no gun group for it, so it could not be fired;
  - a plane shot down with the human aboard;
  - the forced eject at the north edge;
  - the sound (every test was muted).

## 4. Not done, and open


- **The bots' AI does not see the planes.** An Axis bot on a flak38 does not
  aim at them, so the Axis's fire is the stream's own (section 1). A human on
  the flak38s, or in a fighter, does shoot them down.
- **The cabin** is the outside model drawn two-sided. There is no cabin
  interior, no door opening in the mesh, and no jump light in the cabin
  itself, only the HUD line. The C-47's own `C47PassangerCamera`
  seats are not used: the riders stand in a line along the cabin.
- **The planes are not hulls.** Nothing collides with them: a fighter flies
  through one, and a soldier can't stand on one. The hit boxes are level,
  along the line; a falling plane's roll and pitch are not in them.
- **No score.** Downing a plane credits nobody, and a man who dies in one is
  a death with no killer. Extras cannot be shot.
- **LAN / room server**: page-only, so it is off in a room (`?room=`)
  unless `?airlift=1` is given. Each page would fly its own random stream,
  and the room's authority knows nothing of the planes. In a LAN game the
  air spawn stays the server's.
- **Extras on water** stand on the river's bed level for their 3 s, because
  the surface test is terrain and statics, not water.
- **Height and speed** are play numbers, not read from anything. On
  Market Garden the highest ground along most lanes puts the planes about
  180 to 230 m over the drop zone.
- The ledger has no row for this; nothing in it is retail.

## 5. Changes of 2026-12-06

The owner, testing on Market Garden: "there's tons of fake parachutes in the
sky, we don't need that, disable it, don't delete it for now. I only want real
players and bots jump out of planes. There are plane paths that are too far to
the west and east of the map, make it a bit more centred to the middle of the
map. The bots seems to spawn in these standing and not sitting in the planes,
they need to sit in the c-47 planes." Then: "make the airlift spawn more
desirable for bots instead of most of them spawning in the main US base. I
wanna see more bots jump off planes".

All in `viewer-4x/airlift.js` unless named.

- **Extras off.** `AIRLIFT.extras: false`. The code stays; `?extras=1` turns
  them back on (`?extras=0` off). Off, no extra is spawned or loaded, the
  sticks' empty places are dropped at once when the stick is going, so the real
  men leave 0.9 to 1.15 s apart, and the HUD's "N ahead of you" counts real
  men only.
- **Lanes centred.** `AIRLIFT.laneShare: 0.4`: a lane is picked in the middle
  40% of the combat area's width, inside the old `lanes` range. On Market
  Garden that is x about 830 to 1490.
- **Bots seated.** A rider keeps the place he boarded into (`seat`), on one of
  two benches (`AIRLIFT.benches`: 0.92 m off the middle, rows 0.78 m apart
  from the door forward, odd places on the right bench). The bot's body is
  held at his bench place. `airlift.seatOf(id)` makes an anchor for his seat,
  with the retail `C47PassangerSeat` data (`Ub_PassengerInHanomag`, full
  body), and the frame keeps it on the bench at the plane's drawn pose.
  `bot-visuals.js` `seatOfBot` asks it first, so the bot is drawn by the same
  seated-body path as a jeep's passenger (no arm IK), turned 90 degrees to
  face across the cabin. The anchor goes when he jumps, is released, or the
  plane goes.
- **More bots by air.** `AIRLIFT.botShare` 0.25 to 0.6.
- **Facing the door on boarding.** Then: "start with the camera pointing
  toward the opening instead of into the wall". `board` turns a man to look
  from his bench place at the door (`AIRLIFT.door`, left aft), where it used
  to turn him 90 degrees, into the right-hand wall.

- **The human sits too, weapon away.** Then: "the player seems to be way
  taller than the bots sitting? also can we hide the gun when sitting inside
  the c-47? ... the player should also sit at the same height, no weapons
  drawn". `hold` keeps the human's body `AIRLIFT.seatedDrop` (0.55 m) under his
  bench place, which puts his eye level with the seated bots', and holsters
  his weapon (`soldierKit.holster`, the vehicle seats' own; the arms hide with
  it). `hand-fire.js` `footFire` fires nothing while holstered. At the door
  (`jumpOut`) or on a release he draws it again. The page hands the airlift
  `holster`, `holstered` and `drawWeapon` (`map.html`).
- **The canopy's lighting** (every canopy: the human's, the bots', the
  airlift's). Then: "something is weird with the parachute normals ... the
  shadows seem parts to be wrong compared the light source".
  `parachute.canopy.glb` draws the cloth as an outer and an inner shell (each
  face twice, wound opposite ways), and the two share their 48 vertices, so
  one normal served both sides; the exported normals pointed out on about a
  third of them. The page lights the canopy from its normals
  (`bf-dynamic-lit`, no shadow map: it neither receives shadows), so the
  outside came out in patches. New `canopy-normals.js`, called where
  `foot-body.js` loads the canopy: the inner shell gets its own copies of its
  vertices (142 to 262), and both shells the dome's normals from a point on
  the axis at the rim, out and in. On the asset, the share of shell faces
  whose normals agree with their winding went from 59% to 100%. The asset on
  disk is unchanged.

Checked on `map.html?map=market_garden&mute=1&shots=1&botCount=16`, Allies:

- 24 planes on the first read, lanes x 827 to 1486; no extras spawned or in
  the air.
- After killing the 8 Allied bots, 7 boarded on respawn (0.6 share).
- Inside a plane (a still render with the game paused): two bots sitting on
  the benches facing each other. Before the anchor height was set they were
  sunk into the floor with only their hands showing.
- The human boarded into the same plane as third in the stick: the HUD read
  "place 3 in the stick". On green the two bots and the human left within
  about 2 s, all under open chutes; the stick's 12 empty places took no time.
- Seat anchors in the scene matched the seated riders afterwards (no leak).
  No GLSL written; `renderer.info.programs` none failed. No new console
  errors.
- After a reload, deploying on "Paradrop" put the human in a cabin looking
  aft down the cabin toward the door end, and his look stayed there.
- The human in a cabin with two bots put on the bench opposite: no weapon
  or arms drawn, his eye level with the bots' eyes. Out of the door at the
  green light; the crosshair and weapon back under the chute.
- A bot's open canopy, rendered from above, the side and below: smooth
  shading, lit on top, the inside evenly shaded, no patches.
  `renderer.info.programs`: none failed.
- Not checked: a seated bot in a plane shot down; how the benches read from
  the human's own first-person view at normal play.

## 6. Published

2026-12-06, on the owner's "Yes, publish": version
3a809d20-09ce-422f-bddf-77eaf4093979. Before the deploy every code file of the
site (592) was compared with the live one; the 13 that differed were all this
feature's (`airlift.js`, `bot-referee.js`, `bot-visuals.js`,
`canopy-normals.js`, `foot-body.js`, `hand-fire.js`, `hand-weapon.js`,
`map.html`, `page-input.js`, `world-fields.js`, `world-players.js`,
`world-soldier-tick.js`, `world.js`), so nothing else went with it. The
deploy uploaded those 13, and all 13 read back from the live site byte for
byte. `C47.glb` and `parachute.canopy.glb` answer 200 there. The live
Market Garden page: the stream on, 24 planes on lanes x 775 to 1489, no
extras in the air, no failed programs.
