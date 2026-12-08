# The owner's play-test fixes, 2026-11-20

Status: **built and published** with the flag hoist (`features/flag-hoist`).
Five reports from one play session; each fixed generically, never per map.

## 1. Fall damage down steep slopes ("you instantly die going down steep hills on wake")

**Cause.** A landing is billed on HP-14's `F`, the height of the soldier's last
contact over where he lands (`walking-body.js`, `fall-damage.js`). Running down
a slope steeper than his feet can follow, he leaves the ground at the top and
comes down far below in a string of short hops, never more than a metre or two
above the terrain under him, but billed the slope's whole drop at the speed the
run built. Reproduced on Wake (a 22 m slope from `[1341, -908]`, the soldier
pushed downhill at 6.5 m/s): landed 7.1 m down at 15.7 m/s, 30 of 30 hit points.

**Fix** (`walking-body.js`): while in the air the body keeps the most it has
been above the terrain under it (`airGap`), and a landing's `fallHeight` and
`apexHeight` (a bot's bill, `thrownLanding`) are never more than that. It only
ever lowers a bill: a slope's hop costs its own height, a cliff, a roof or a
blast's throw their whole drop as before. Off the heightfield nothing is capped.

**Checked**: the same run billed 1.1 m, no damage; a 12 m fall from a ledge
billed 11.9 m at 22 m/s and killed, as before.

## 2. Shadows flickering on driven vehicles and the parachute

**Cause.** The sun's shadow map is drawn every second frame (gfx-lab.js
`GFX.shadowEvery`, features/bot-performance-plan round 7), so on the frames
between, a moving caster's shadow is a frame behind it. On foot that is a few
centimetres; the player's own hull at 20 m/s is 30 cm a frame, the caster
nearest the eye, and his canopy falls with him: the shadow jumped back and
forth every other frame.

**Fix** (`gfx-lab.js` `GFX.ownMotionSpeed`, map.html `ownMotion`): the map is
drawn every frame while the player rides something of his own (a hull, his
canopy) and the camera moves faster than 1.5 m/s. On foot the cadence and its
saving stay. `?gfxownmotion=0` keeps the cadence everywhere.

## 3. A seat change re-arms a slow gun ("switching to driver seat and then back to gunner instantly reloads the gun" on the Wespe)

**Cause.** A gun's wait between rounds (`roundOfFire`, the engine's
`timeToFireFinished`, GUN-13) lives on the gun group, and a seat builds its
groups fresh on every entry with `cooldown: 0` (`gun-groups.js`). The magazine,
reload and heat were already kept per gun node (`world.fireStateFor`); the wait
was not. Leaving a seat and taking it again made any slow gun ready at once:
the Wespe, every tank's cannon, the artillery, the rocket racks.

**Fix** (`gun-groups.js` `GUN_COOLDOWNS`, `gunfire.js` `release`): a released
group leaves what it still owes on its gun node (with the time), and the next
group built for that gun takes back what is left.

**Checked** on Wake's Sherman (main gun `roundOfFire 0.35`, 2.86 s): fired, the
wait 2.76 s; to the passenger seat and back: the rebuilt cannon owed 2.45 s and
refused to fire until it had run out.

## 4. The sniper rifle and its scope late in the hand ("5-10 seconds" on Gazala)

**Cause.** The deploy screen fetched only the selected kit's weapons
(`arms-rig.js` `preloadRigs`), so a kit chosen a moment before the spawn met
its 1-3 MB rig still on the wire online. The scope's own parts (the ADS model,
the eye's ring, the reticles: `pip-scope.js`) were asked for on the first look
down the scope.

**Fix**: the side's other kits' weapons are fetched too, behind the chosen kit's
and one at a time so they never slow it (`preloadRigs` `later`,
`hand-weapon.js` `preloadKitWeapons`), and every scoped rifle among them has
its ADS model, ring and reticles fetched at the same moment (`pip-scope.js`
`prime`). On Wake the page fetched both sides' sixteen kit rigs, the No4 and
K98 ADS models, the ring and the three reticles before any was asked for.

Cost: on a first visit the rest of the side's kits download in the background
(a few tens of MB online, cached after).

## 5. Capturing from a vehicle ("right now you must step out to capture a flag")

**Cause.** The capture law always counted a seated player where his seat is
(bot-referee.js `captureTick`, bot-sense.js `playerPosition`), so a hull on a
point was taking it. But the HUD looked for him through his soldier record,
which stays where he climbed in (`capture.js` `capturePosition`, the modern
HUD's `capture`): no "Capturing" bar and no capture flag in a hull, so it looked
as if nothing happened.

**Fix**: `capturePosition` answers the seat's position when he is seated, and
the modern HUD's bar reads it too.

**Checked** on Wake: a Sherman entered at the airfield and put on the US-held
North Village, its soldier record 385 m away: the point ran down, and the HUD
showed "NEUTRALIZING Village" and the capture flag, as on foot.

## 6. A jeep left while moving drove through buildings ("it just clipped the building")

**Cause.** Leaving a ground hull hands it from its drive model to the body
world as a parked body that keeps its speed (`world-bodies.js`
`releaseDriven`). The body world met the static world (buildings, barrels,
walls) for a driven hull only: a parked body was kept off it on purpose,
because levels place vehicles inside hangars whose coarse mesh overlaps the
hull, and a push-out it can never satisfy would never let it sleep. So a jeep
left at speed rolled on through whatever stood in front of it.

**Fix** (`body-world.js`): a hull left while moving faster than 0.5 m/s is
marked `coasting` and meets the static world, through the same
`collideWithStatics` the driven hull uses, until it sleeps, rolls slower than
0.3 m/s clear of any wall, or 30 s pass. A hull the level placed is never
marked, so the hangar case is unchanged. It cannot start inside a building:
it was driven, so it met them up to the moment it was left.

**Checked** on Battle of the Bulge, the Willys thrown at 14 m/s at a house
about 6 m ahead and left after one tick: it stopped against the wall
(12 static contacts). With the static world taken away after the exit (the old
behaviour) the same throw ended 6.5 m inside the house.

## 7. Spawn points without a flag were hard to click

The dots for spawn groups no control point carries were an 8 px button, so the
click had to land on the dot itself, and the chosen one differed from the rest
only by a thin outline.

**Fix** (`ui/theme.css`): the dot is drawn inside a 30 px round button (the
whole circle takes the click); hovered, it rings; chosen, the dot grows to
12 px in the accent colour inside a pulsing ring (still with
`prefers-reduced-motion`). Checked on Wake: the button measures 30 px before the
stage's scale, the chosen state shows the accent dot and the pulse.

## 8. A plane pushing its nose down after leaving Brave and coming back

The owner (Magic Mouse and keyboard, windowed Brave on a Mac): after tabbing
out or leaving Brave for a moment, a plane entered afterwards pushed its nose
down with a constant force; only a steady pull on the mouse held it level.
An earlier fix (2026-11-19) already let go of every key when the window lost
the focus. The cause was not reproduced here (the test browser never hides a
tab), so this closes every way found for an input to outlive a focus change,
and adds a readout that names the source if it comes back:

- **Keys**: macOS sends no keyup for a key let go while Cmd is down, so a key
  pressed with Cmd (a browser shortcut) is no longer held, and Cmd's own
  release lets go of every key. A key held as the Escape menu or the console
  opened is now let go on its release (the keyup was swallowed there and the
  key stayed held, an Up arrow being full nose-down on the Air map).
- **Focus regained**: the let-go runs on focus and on the tab coming back as
  well as on leaving, and it also drops the mouse stage's pending travel and
  held axis, the world's stick, and the hull's remembered excess input
  (`map.html` `resetFlightInput`).
- **Pointer jumps**: the first motion of a fresh pointer lock, and any single
  event over 400 px, are not taken as the hand's (`page-input.js`).
- **Readout**: `?stick=1` adds under the FPS line the pitch, roll and rudder
  handed to the world, the held keys, the mouse axis and its pending travel,
  and whether the page has the focus and the lock.

Checked on Battle of Britain in a Spitfire: an Up arrow held reads pitch 1;
held as the Escape menu opens and released under it, it reads 0 after;
Cmd+Up is not held; Cmd's release and a focus event both empty the held set;
the readout draws. No console errors.

## 9. Reloads fetched every file again

Cloudflare answered every file with `max-age=0, must-revalidate`, so each
reload asked about every texture, model and level file again. The site build
now writes a `_headers` file (`deploy_list.py` `SITE_HEADERS`): the texture
store (named by content hash) is kept for a year; maps and models load from
the cache at once and are checked in the background, so a publish reaches a
player one reload later (Cmd/Ctrl+Shift+R takes it at once); the code and
pages are still checked on every load.

## 10. The loading percentage behind the bar, and why a cached reload is still slow

**The percentage** (the owner: 30 % under a bar half way, El Alamein's
"Reading terrain and pathfinding"). The bar glides on the compositor to where
the phase is headed, so it keeps moving while the page's own work holds the
main thread; the number was written from script and could only change when
the thread came free. It is now a column of 0 % .. 100 % moved by a transform
transition given the same target and the same duration as the bar, in whole
steps (`progress.js` `setPct`, `moveDigits`): both run on the compositor and
stay together through a stall. Checked on El Alamein: every update gave the
number and the bar the same target and duration (0 of 16 apart). The visible
motion was not watched: the test pane was hidden, which stops its animations.

**The time.** The cache works (175 MB/s on the owner's screen is the disk, not
the network), but the download was never most of the load. Timed on
El Alamein (`performance.measure` entries `load:*`, kept in `level-load.js`):
the terrain step's files arrive in under 50 ms, and the step's 33 s (in the
hidden test pane, where GPU work is slow; the owner's Mac will be faster) is
one main-thread block, a profile of which is 84 % `texSubImage2D` under
`level-warmup.js` `uploadTextures`, called when the loose-texture queue
drains. The level holds 450 textures, 432 of them ImageBitmaps (decoded off
the thread already) totalling about 1,400 megapixels; the terrain alone is
64 tiles of 4096 x 4096. Putting that on the GPU is the load, and a cache
cannot shorten it.

The owner chose the terrain small first; section 11 has it, and the cause
of the slow uploads.

## 11. Loading two to four times faster: sRGB uploads through the GPU

Measured cache warm, in the in-app browser on an M1 Max (the owner's chip),
page load to briefing, both changes off (`?srgbdraw=0&terrainstream=0`)
against both on:

| Level | Terrain tiles | Textures | Before | After |
|---|---|---|---|---|
| El Alamein (the owner's large-tile test bake) | 64 x 4096 | 1,400 Mpx | about 38 s | 9.5 s (13.0 s with only the first change) |
| Berlin | 4 x 2048 | 292 Mpx | 12.0 s | 4.8 s |
| Wake | 16 x 2048 | 406 Mpx | 13.5 s | 4.9 s |

On the 2048-tile levels most of the gain is the first change; the shrink
there took 75 ms (Berlin) and 304 ms (Wake), and the tiles sharpened near the
camera read back exact (Berlin 4 tiles, Wake 9, 0 bytes differing; strips at
most 2.5 and 2.9 ms).

**The cause** (section 10 found the block; this found why). Chrome on a Mac
(ANGLE's Metal backend) converts the pixels of a `texSubImage2D` into an
SRGB8_ALPHA8 texture on the CPU: a 4096 x 4096 image took 380 ms, the same
pixels into an RGBA8 texture 14-18 ms, decoded or not (an ImageBitmap and a
plain array alike). Every colour texture three loads is sRGB.

**1. sRGB through the GPU** (`vendor/three.module.js` `srgbViaDraw`, a marked
local change in three's `uploadTexture`). An image going into an sRGB
texture goes to a temporary RGBA8 texture, and one draw writes it into the
sRGB one, decoding to linear in the shader so the attachment's own encode
gives back the same bytes: 22-41 ms for the 4096 image, mips included. The GL
state the draw touches is saved and put back, three's texture bound again on
its unit; anything that fails falls back to the plain upload. A frame
rendered with and without it was identical pixel for pixel (mean difference
0). `?srgbdraw=0` turns it off. It speeds every texture upload on a Mac, in
play too (a cockpit, a weapon, a level's late textures).

**2. Terrain small first: built, then removed.** (`terrain-stream.js`, the owner's choice; taken out on the owner's play test, 2026-11-20: "there's crazy lag spikes when the enlarged terrain textures load in". The per-strip times measured here were CPU time; the spikes the owner saw were not caught by it. What follows is what it was.) The
ground's Tx tiles (El Alamein: 64 of 4096 x 4096, 1,070 of the level's 1,400
megapixels) are resized to 1024 off the main thread as soon as the glb is
parsed (1.7 s), so the load uploads a sixteenth of them. In play the tiles
within 260 m of the camera (height included) are sharpened: a full-size sRGB
texture is filled 256 rows a frame (a strip to an RGBA8 texture, one draw
into its rows, the same decode), its mips built with the last strip, and only
then swapped in, so the ground only gets sharper. Past 420 m a tile goes back
to small and its full texture is freed. No strip on a frame over 25 ms, and a
slow strip makes the next ones wait (`backoffPerMs`). Strips: median 1.7 ms,
95th percentile 3.9 ms, worst 4.4 ms right after the load; under 1 ms in
steady play. The streamed tiles were read back against their pictures: 224
rows either side of every strip boundary on 7 tiles, 0 bytes differing. A
tile streamed through three's own `copyTextureToTexture` took 26 ms a strip
(the CPU conversion again), which is why the strips draw. GPU memory for the
terrain drops from about 5.7 GB to a few hundred MB plus the sharp ones.
`?terrainstream=0` loads the tiles full size, as before.

Kept: `performance.measure` entries `load:*` for each part of the terrain
step (`level-load.js`). Without the streaming, Wake still reaches the
briefing in 4.9 s with its tiles at full size from the start; the times in
the table with both on are mostly the first change's.

Not checked: how it looks and plays on the owner's screen (the in-app pane was
hidden, so frames were driven by hand), Windows and Linux (the GPU path is
plain WebGL2 and falls back on any failure).

## 12. Enter in a vehicle (2026-11-21)

The owner: Enter (`c_GIInGameMenu`, the spawn interface) did nothing in any
vehicle, so a class or team change meant getting out first. The key's handler
(`page-input.js` `cameraOrSpawnTrigger`) opened the screen only when the
"pilot" box was off, a guard from the September refactor of the Caps Lock key
(`960939e1`, no reason given) when that box meant the free vehicle mode with
no soldier. Retail's spawn interface opens whatever the player is in.

Now it opens in a seat as long as there is a live soldier behind it (the free
vehicle mode keeps the guard). The screen already handled a live player:
RESUME gives the seat back as it was, and a change of side or class asks first
and takes him out of the seat before the death (`spawning.js` `suicide`).

Checked on El Alamein: spawned, in a Willys, Enter opened the screen with the
seat kept; RESUME put him back in the Willys with the mouse captured; a class
change asked, and YES took him out of the seat into the death and the screen.

## 13. A prompt when a seat is in reach (2026-11-21)

The owner asked for a small, subtle prompt in the middle of the screen when a
vehicle can be entered, and for the triple E that takes a friendly bot's seat.
Retail shows none.

`entry-prompt.js`, styled in `ui/theme.css` (`.entry-prompt`): a slim pill
56 px under the crosshair (on a 1024 x 768 pane 112 x 28 px), a key cap and a
few words, fading in and out:

- a free seat in reach (`vehicle-entry.js` `nearEntry`, the page's own 4 Hz
  sweep): `[E] Enter Willy`;
- otherwise a seat in reach a bot of the player's side holds (`map.html`
  `botSeatEntry`, the same test `takeBotSeat` makes): `[E] x3 Take over ...`.

The key is the profile's own `c_PIUse` (`controls.hintText`); the name is the
kill feed's lexicon's, else the template spaced (`BF109` -> `BF 109`). Only on
foot, alive and in play, with no deploy screen, scoreboard, map, menu,
console, chat line or briefing up. `?entryprompt=0` turns it off; `?shots`
adds `__entryPrompt` and `__entryPromptTick`.

Checked on El Alamein: hidden 85 m from any hull, `E Enter Willy` beside a
Willys. Not checked with a bot holding a seat.

## Published

Version 2c0eac95 on 1942reforged.com, with the flag hoist (2026-11-20, the
owner: "Fix these things and publish them to the site"). 12 files uploaded;
flag-hoist.js, walking-body.js, gun-groups.js, gfx-lab.js, capture.js,
pip-scope.js and map.html read back from the live site byte for byte (three
after the edge cache's 20 s).

Sections 6 and 7 followed in version 959261c4 (2026-11-20, the owner: "Publish now"), with the Spitfire reflector sight: 7 files uploaded, all read back from the live site byte for byte.

Sections 8 and 9 followed in version 1c54a674 (2026-11-20, the owner: "Publish now"): page-input.js and map.html read back byte for byte; the live headers are a year and immutable on textures/, five minutes plus stale-while-revalidate on maps/ and models/, and unchanged on the code; `_headers` itself is not served (404).

Sections 10 and 11 (the percentage, the GPU sRGB upload; not the terrain streaming, removed first) followed in version 74cd3b65 (2026-11-20, the owner: "you can publish the other work"): progress.js, vendor/three.module.js, level-load.js, ui/theme.css and map.html read back byte for byte.

Sections 12 and 13 (Enter in a vehicle, the seat prompt) followed in version d15ab708 (2026-11-21), with the Bf 109 sight and guns and the horn; read back byte for byte.
