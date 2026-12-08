# Vehicle horn

Status: built and published 2026-11-21 (version d15ab708), viewer code only (`viewer-4x/vehicle-horn.js`,
`page-audio.js` `playWorldHorn`, wired in `map.html`).

The owner asked for the jeeps' horn, remembered on Space or the left mouse
button, and asked whether the game ships one.

## What retail has

Two horns, both FireArms with no projectile on the driver's seat:

- `WillyHorn`, only in Battle of Britain's own Willys
  (`bf1942/levels/Battle_of_Britain/Objects/Willy/Weapons.con`, added under
  `WillyComplex` in its `Objects.con`), sample `willy_horn.wav` in the level's
  `Sound/` folders.
- `BlackMedalHorn`, the BlackMedal staff car's
  (`Objects/Vehicles/Land/BlackMedal/Weapons.con`, under its steering dummy).

Neither sets an input, so each is on the default trigger, `c_PIFire`: the
left mouse button on the Land map (Space is not bound there). `fireOnce 1`
and `roundOfFire 1`: one honk a press, at most one a second. Their `.ssc`
patches play one sample, `minDistance 30`, the volume ramped down from 10 to
50 m (`WillyHorn.ssc`'s copy also carries a commented-out Willy engine stack,
ledger SSC-3). The vanilla Willys and Kubelwagen carry none. The exporter
keeps no FireArms that fires nothing, so neither horn reached a glb, though
both samples were already extracted (`maps/_shared/sounds/willy_horn.mp3`,
`BlackMedal_Horn.mp3`) and Battle of Britain's `scene.json` lists the
Willy's patch.

## What the page does

`vehicle-horn.js`: the local player in a car's driver seat (the hull's root
seat) pressing the trigger honks, once a press, at most once a second, the
sample played at the hull (`playWorldHorn`, heard to about 50 m as the patch
says). The Willys takes `willy_horn`, BlackMedal its own, and the Kubelwagen
and Schwimmwagen, which retail gives no horn, BlackMedal's. Bots do not honk,
and in a LAN room the others do not hear it yet. `?horn=0` turns it off;
`?shots` adds `__vehicleHorn` and `__vehicleHornTick(fire)`.

## Checked

El Alamein (`mute=1`): in the Willys a press honked `willy_horn` once, holding
did not repeat it, a press inside the second was refused and one after it
honked; the Kubelwagen's driver honked `BlackMedal_Horn` and its passenger
seat did not. The left button sets the seat's trigger in any seat
(`page-input.js`), guns or none. Not heard: the tests ran muted.

Published as version d15ab708 (2026-11-21, the owner: "Publish now"): the 10 changed files and both horn samples read back from the live site byte for byte.
