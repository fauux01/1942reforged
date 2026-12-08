# Bots in the air war, and the Bf 110 on El Alamein (local mod)

The owner, 2026-11-17: "in el alemain, the ally bots rarely use the
aircrafts, this should change, and is it possible to make the aircraft bot
behaviour a bit more complex? right now they usually just take off and goes
high and goes in circles, there's rarely dropping bombs, never strafe ground
targets, etc. Bombers usually take off with just one pilot, no machine
gunners, and the bombers usually don't bother much with bomb targets. Also
can you add the bf-110 from the rome expansion pack to replace one of the
bf-109 planes on el alamein?"

Everything here is INVENTION over the engine's own bots (the flight law, the
attack loop `BBPFire3d`, the mount scoring `BBChange` stay the engine's).

## What was wrong (El Alamein, 32 bots, measured)

Before: after four minutes the Axis had three Bf 109s up and the Allies
nothing; no Stuka, no B-17. The flying bots were in `MoveTo` (their air order,
the area's centre at ground + 75 m) and only now and then in `Fire`.

- **No Allied pilots.** A bot on foot weighs a vehicle within 50 m
  (`BFEnvironment::getHardware`, `CHANGE.searchRadius`). The Allied base hands
  out spawn group 4, whose six spawns are 77..138 m from the Spitfires and
  the B-17 (the airfield's own group 10 is no flag's); the Axis base's
  nearest spawn is 50 m from a Bf 109, the others 61..88 m from the rest.
- **Few attacks.** A bot senses through a frustum along where it looks
  (`bot-sense.js`), a pilot along his nose: flying level over the front, what
  is under him is rarely in it.
- **No gunners.** An aircraft's gunner seat weighs half a land seat
  (`seatFactor`), and the pilot takes off the moment he is in.

## What changed

- **Reach** (`bot-vehicle.js` `CHANGE.airSearchRadius`, `bot-mount.js`): an
  aircraft's seats are weighed out to 160 m on foot, the distance falloff
  scaled to the 50 m one (`scoreDist`), the walk and the Use as before.
- **The radio** (`air-tasking.js` `radioPilot`, from `bot-perception.js`
  `sensePass`): every 2 s a pilot with nothing in sight is told of up to two
  enemies his side spotted in the last 8 s within 900 m (`SideKnowledge.t0`).
  Each goes into his memory as a sighting not now in view, the record the
  engine keeps for an enemy that went out of sight, so the Fire behaviour
  scores it and the engine's attack loop flies it: approach, aim, guns or
  bombs by the weapon its scoring picks, the break. Fighters take aircraft
  first, then hulls, then men; a plane with bombs takes hulls first.
- **Crews** (`air-tasking.js`, `doctrine-commander.js` `_crewAircraft`): the
  commander crews its aircraft as `_crewTanks` crews its tanks. Each empty
  aircraft of the side gets a pilot, and each free seat of a plane a bot
  pilots on the ground a gunner: the nearest free man within 160 m, with a
  board order. No more than 40 % of the side's men are in or walking to
  aircraft at once. A gunner seat's weight on foot is x3 while its pilot
  waits; the pilot holds the plane still while anyone walks to one of its
  seats, for at most 45 s after he got in (`waitsForCrew`, `bot-pilot.js`
  `execPlaneMoveTo`); and a gunner does not climb out while his plane has a
  pilot (`bot-mount.js`; the Stuka's gunner got out as it rolled).
- **The bomb run** (`air-tasking.js` `levelBombStep`, `bot-pilot.js`
  `levelBombRun`): the engine's attack loop starts its aim inside 0.9 of the
  bomb's 200 m range and fires on a predicted miss of about 6 m, but a bomb
  let go at 100 m and 60 m/s lands about 220 m ahead: the Bf 110 ran in,
  saw its target at 140 m, never had a miss under 31 m, overflew and came
  round, for minutes, without a bomb. A bomb against a ground target is now
  a level run at 70 m over it: where a bomb let go now lands (the plane's
  velocity, gravity 14.73) against where the target will be by then (its
  velocity times the fall), let go when the landing reaches it along the
  track (within half of what the plane covers between two of the bot's
  updates: under the AI budget a bot runs a few times a second) and 8 m
  across, then on 350 m and round for the next run. The guns' attacks
  (strafing, dogfights) are the engine's loop unchanged.
- **The Bf 110** (`level-swaps.js`, `tools/bf1942-models/port_vehicle.py`): the
  Axis airfield's fourth pad (the Bf 109 at 324, -1314, beside the Stuka) has
  `templates[1] = BF110`; the pad loader stands the model on it
  (`level-statics.js` `loadPadVariants`). `?bf110=0` keeps the Bf 109.
  The model and its tables came from the Road to Rome tree:

      python3 port_vehicle.py BF110 --from-mod xpack1 \
          --effect e_BF110Fire=e_Bf109Fire \
          --effect e_ScrapMetal_BF110=e_ScrapMetal_Plane \
          --effect em_BF110Damage=em_Bf109Damage --material 128=213

  30 model files (the El Alamein paint among them), its rows in
  `collision-meshes.json`, `part-mobility.json`, `damage.json`,
  `vehicle-ai.json`, `vehicle-sounds.json`, `effects.sounds.json`, and seven
  twin-engine samples. Its damage fire and wreck effects are the vanilla
  Bf 109's and the generic plane's (vanilla's `effects.glb` has no Bf 110
  ones); its forward guns' material 128 (Road to Rome's number, an Allied
  light tank in its own table) is the Bf 109 guns' 213. A re-export of the
  vanilla tree rewrites those files: run the command again after.

## Checked (El Alamein, 32 bots, muted, the commander doctrine)

- Before: after 4 min three Bf 109s up for the Axis, nothing for the Allies.
- After (the last run, 5 min): the Bf 110 up within a minute with pilot and
  rear gunner, the Stuka with its gunner, both Bf 109s, two Spitfires by
  2.5 min, the B-17 with all three seats filled by 5 min (both gunners
  firing); 14 targets radioed, 4 bomb releases, a kill by the Bf 110's
  bombs. The commanders' air crew orders: 4 (Axis) and 7 (Allies) in the
  first 40 s of an earlier run. The gunners stayed aboard in the air.
- `tests/test_air_tasking.py` (`air_tasking_harness.mjs`): the release point
  of a level run (within the tolerance of the worked fall), a run updated
  every 0.3 s still letting go within a step, a target driving away led to
  within 3 m, an unlined pass going round without a bomb, the radio's
  fighter and bomber orders, and the crew wait's three limits.
- Verify: the usual stop at Kasserine_Pass; the bot AI, route and doctrine
  tests pass.

Not measured: how often the bombs hit over a long match (the ground war
on El Alamein takes minutes to meet: 3 deaths in the first 3 min of the last
run), the Spitfires' and Bf 109s' strafing kills against the before.

## Not done

- The Allied bots' walk down from their base's plateau: some stall at its
  edge (about 1650, -830) for a while before finding the way down.
- No new manoeuvres: the dive, the run-in and the break are the engine's
  attack loop; what changed is what the pilots know of and who flies.

## LAN (2026-11-17)

The owner: "I want the lan version to also be this version". The LAN page
(port 5280) already served the same `viewer-4x` tree as the main build
(5274); what differed was the room server's own world, which loads the level
itself and never ran `level-swaps.js`, so a LAN game had the Bf 109 on that
pad. `server/level-load.mjs` `loadRealLevel` now applies the same swaps
(`viewer-4x/level-swaps.js`, imported by name) to every layer before it
gathers the pads' templates, so the room loads the Bf 110's tree and stands
it for the Axis. A guest's `?bf110=0` does not reach the room (the room
always swaps).

Checked: an El Alamein room built with the server's own code
(`RoomServerCore`, a scripted join) has the pad's Bf 110 live for team 1 and
the Bf 109 entry not; a live LAN room's page lists the Bf 110 there and the
baked Bf 109 absent. Conquest, CTF and TDM carry the pad; the SinglePlayer
layer has no such pad.

## The SinglePlayer layer (2026-11-17)

The owner's screenshot from the main page: no Bf 110 on the Axis airfield,
a Stuka and two Bf 109s. That is El Alamein's SinglePlayer layer (Co-op,
the menu's bot games), which stands three Axis planes and has no fourth pad,
so the swap found nothing there. A swap now names its places in order
(`level-swaps.js` `at`, a list): the fourth pad where the layer has it
(Conquest, CTF, TDM), else the Bf 109 beside the Stuka (297, -1301). Checked
on 5274 with `?mode=SinglePlayer`, muted: the Bf 110 stands at 297, -1300
and the Bf 109 there is hidden; the server's loader swaps the same pad in
that layer.

## The desert Bf 110 (2026-11-17)

The owner repainted the Bf 110 in desert camouflage (`~/Claude/bf-110-new.glb`,
a Blender export, and the two sheets 4x upscaled beside it) and asked for it
on El Alamein without replacing the Bf 110's own camouflage elsewhere.

- The Blender file was not used whole: its export dropped what the page
  reads off the model (the materials' `envmap` and `additive` extras, three
  meshes), so only its two sheets were taken. Its hull UVs match the
  original's exactly, so the sheets sit on the original model as painted.
- `viewer-4x/models/BF110.desert.glb` is El Alamein's Bf 110
  (`BF110.El_Alamein.glb`, with the Africa wheel) with the hull's main sheet
  replaced and its second sheet a new image on the hull alone; the
  propeller keeps the original sheet, as the owner's file has it. Both
  sheets are the upscaled files at 2048 px (the original's size), the
  second with the alpha of the owner's own export, in the shared texture
  store (`textures/11/111fb66f...webp`, `textures/f3/f359c851...webp`).
  Rebuilt by `build_bf110_desert.py` (here).
- `level-swaps.js`: the El Alamein swap names the model it is painted with
  (`models: { BF110: 'BF110.desert.glb' }`, `swapModelFile`), and
  `vehicle-wrecks.js` `modelUrls` asks for that file first on that level.
  Every other level loads `BF110.glb` as before; `?bf110=0` turns both off.

Checked on 5274 (SinglePlayer, muted): the page loaded `BF110.desert.glb`
and both sheets, and the plane stands in the desert paint
(`bf110-desert.png`). The far LOD (`BF110.simple.glb`, its own sheet in the
old camouflage) is not drawn: `vehicle-detail.js` finds a far model through
the `models.json` catalogue, which has no Bf 110 row, so the full model
(desert) is drawn at every range.

The owner's second paint (2026-11-17, "did some more tweaking"): brown
patches over sand, a grey underside, from `~/Claude/new-camo` (the same two
sheets, 4096 and 2048 px). `build_bf110_desert.py` now reads them by default
(or two paths given on its command line) and was run again: the hull's
sheets are `textures/e5/e514389b...webp` and `textures/e1/e1b64da3...webp`.
Checked on 5274 (SinglePlayer, muted): the page loaded both, the plane wears
the new paint (`bf110-desert.png`, replaced).
