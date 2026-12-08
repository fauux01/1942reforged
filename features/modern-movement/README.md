# Modern movement: sprint and stamina, vaulting, aiming down the sights, taking a bot's seat

Local copy (branch `local-mods`), owner's request of 2026-11-08:

> Can we try to get a smart jump over obstacles mechanic? there's ledges and
> sandbags I feel we should be able to jump over, or jolt. ... I want
> sprinting/running to be holding down shift, while normal W press is what is
> now holding down shift: slow walk ... where you don't have infinite sprint,
> so we add that little indicator how much stamina you have left. I also want
> to get aiming down the sight like BF2 ... I also want pressing E 3 or more
> times fast you can take a vehicle position of a friendly bot.

All four apply to the local player only. The bots keep retail's movement. Each
one can be switched off with a URL flag, which puts retail's behaviour back.

## Walk on W, run on Shift, stamina (`stamina.js`)

Retail runs on W (6 m/s) and walks with Shift held (`c_PIWalk`, a third of the
run, standing only). Here the two swap.

- **Keys:** W alone walks; W with Shift held runs. Strafing and backing up
  follow the same split.
- **Speeds:** both are 1.5x retail's: walk 3 m/s (retail 2), run 9 m/s
  (retail 6). The owner, 2026-11-08: "increase the walking speed by 1.5x,
  and sprinting speed by 1.5x".
  - `STAMINA.speedScale`, 1.5. `?movespeed=` sets it.
  - `local-player.js` sets it on his body each frame. `walking-body.js`
    scales the standing pose's forward and strafe tables, and the cap on
    their sum, by it. Crouched, prone and the bots keep retail's.
- **Stamina:**
  - Running drains it at 16 a second, so six seconds from full.
  - Walking or crouched refills it at 8 a second; standing still, at 14.
  - Run it empty and the run is locked until it is back above 25, about
    three seconds.
  - These are the earlier port's numbers (`ww2-game/port/web/js/main.js`).
- **Who can run:** standing only. Not crouched, prone, swimming or on a ladder.
  On a phone, the pad runs at full deflection.
- **The bar:** the game's own art, `reloadtimebar_empty_32x64` filled with
  `staminabar_full_64x32`. This is the pair the engine's vehicle panel binds to
  its stamina branch (`Recover/ShowRecover == 7`).
  - It sits in the soldier slot, on the rect of the rocket pack's fuel bar,
    as `Recover/ShowRecover == 8`. `hud.js` `load` adds that leaf to the
    layout (`addStaminaBar`).
  - It is shown only while the stamina is below full.
- **Off:** `?sprint=0`.

**Checked live** on Berlin (port 5273):

| Check | Result |
|---|---|
| Speed, W alone | 2.04 m/s; 3.04 m/s after the 1.5x |
| Speed, W with Shift | 6.1 m/s; 9.17 m/s after the 1.5x |
| Stamina | ran empty at 6.0 s; he dropped to a walk while the bar refilled |
| The bar | drawn between the health bar and the soldier figure |

## The vault (`vault.js`)

Retail's jump is the 6 m/s hop (PHY-1) and nothing else. Here, when the local
player presses jump facing low cover, it is a vault instead.

**What counts as cover:**
- A steep face of an object (not terrain) within 1.2 m.
- Its top between 0.42 and 1.55 m above his feet.
- Clear above that top line, so not a wall.
- Head room over the top.

**Two outcomes:**
- **Over:** the top ends within 1 m and the ground behind falls away, up to
  3 m below the top. He goes over and lands 0.55 m past the far face, with a
  little forward speed.
- **Onto:** the top is flat (normal y at least 0.85) for 0.85 m, so it is a
  ledge, crate or terrace. He climbs onto it.
- **Neither:** a narrow or rounded top he can't go over, for example sandbags
  against a wall. Then the press is the plain hop.

**The path:**
- The move is scripted like the ladder (`ladder-climb.js`). The body is
  carried along waypoints: up to the near edge, across the top, down the far
  side. Each leg is eased.
- The path clears the cover's highest point by 0.14 m. A sandbag's rounded top
  stands higher at its edge than where it was first measured.
- The ordinary step takes the body back on the tick the vault ends.
- `body.lastCollisionHeight` follows him on every tick, so a vault down the far
  side is no fall.

**Plumbing:**
- `input.vault` asks for it. `local-player.js` sets it; `world-input.js`
  `shapeInput` carries it; `soldier.js` reads it at the jump's press edge.
- `vaultStart` sets `state.why` when it finds no vault, for checks.
- **Off:** `?vault=0`.

**Checked live** on Berlin: seven spots found by a scan of the collider around
the spawn. He went over cover 0.5–1.3 m high, once down a 2.9 m drop on the
far side, and onto ledges 0.56, 0.84 and 1.06 m high. Every time he ended on
his feet with no damage (30/30 HP).

**Not done:** the room server does not vault. In a networked room the server
would pull a vaulting client back (`netcode-reconcile.js`).

## Aiming down the sights (`ads.js`)

Retail's right button already zooms every rifle, SMG and pistol: the world
and arms fields of view narrow, and the rig eases to its authored zoom
position. That position does not put the sights on the centre: the gun leans
in and keeps the hip's angle and cant. Here, while a weapon with no scope is
zoomed, the rig is turned and moved:

- **Upright:** the gun's own up, the grip node's +y, is the screen's up, so
  there is no cant. Every vanilla first-person gun is modelled with the
  barrel down -z and up +y in its grip's frame.
- **Sight line:** the line from the front post's tip to the rear sight runs
  straight down the view.
- **Centred:** the post's tip sits on the screen's centre.

**Finding the sights**, from the gun's meshes in the grip's frame. Flash and
shell emitters, trigger and magazine are left out.

The sight line is a post on the centreline plus the line from it back over
everything behind it, ahead of the stock. The rear sight is where that line
rests.

- **Candidate posts:** the highest centreline point (within ±3 mm, else
  ±12 mm) of each 1 cm slice of the gun's front 60 %.
- **Rear sight:** for each candidate, the tangent back over the centreline
  (±12 mm, so the rear sight's shoulders count). It skips 3 cm behind the
  post, which is where the post's own guard ears are, and must land at least
  a quarter of the gun's length back.
- **Ahead of the post:** nothing on the centreline in front of the post may
  stand above its line. Otherwise the candidate is behind the real post.
- **Choice:** the candidate whose line is flattest. A real sight line runs
  near level with the bore.
- **Pistols** (under 0.4 m) look the whole length for the rear sight; rifles
  and SMGs stop at 72 %, before the stock.
- **Level:** the post's tip sits level with the rear sight's top
  (`ADS.notch` 0). The owner: "get the two sights line up vertically
  perfectly".
  - 2.5 mm under, the first cut, hid the post.
  - 2.5 mm over, the second, left the post standing above the rear sight.
- **Per-gun corrections:** `ADS.tune`, by arms rig or weapon name, can nudge
  the post on screen (`up`, `right`), tip the line (`pitch`), pull the gun
  closer (`back`) or set the notch. It is empty.

**What it found** (grip frame, y up, m):

| Gun | Post | Rear sight | Line |
|---|---|---|---|
| DP | 0.066, 0.39 m back from the muzzle, inside its ears | 0.084, behind the drum | 1.66° |
| MP18 | 0.078, at the muzzle | 0.087 | 1.55° |
| No.4 | 0.070, between ears at 0.077 | aperture top 0.071 | 0.02° |
| K98 | 0.075 | 0.077 | 0.18° |
| StG 44 | 0.123 | 0.124 | 0.19° |
| MP40 | 0.063 (hooded) | 0.056 | -1.01° |
| P38 | 0.042 | 0.040 | -0.66° |
| Colt | 0.026 | 0.029 | 0.93° |

Notes on the table:
- **MP18:** the model has no front post, only the rear sight (the owner).
  Its line runs from the muzzle's top, so the barrel's end sits level in the
  rear sight.
- **The two Soviet guns' "weird angle"** (the owner's screenshots): the
  earlier search looked only at the front 14 % of the gun.
  - It took the DP's flash-hider rim, 0.25 m ahead of its real post, and ran
    7° up over the post's ears.
  - It took a lower edge at the MP18's muzzle and ran 6° up the barrel
    jacket.
- **No.4:** run through its peep ring's middle, the ring's top rose over the
  post and hid it at this detail, so it is level like the rest.

**Launchers:** the Bazooka and Panzerschreck keep retail's zoom (`ADS.skip`).
Their sights stand off the side of the tube, so lining up the tube put it
across the eye.

**Applying it:**
- Measured once per rig.
- The turn is redone each frame with the rig unturned, so it follows the
  arms' animation.
- Eased in and out at the zoom position's 25 % a frame.
- The rig's matrices are refreshed after the turn, so a flash, casing or
  spark spawned before the next render comes from where the gun is drawn.

**While aiming:**
- The crosshair is hidden (`vehicle-hud.js`).
- The rounds' spread is 0.55 of the stored cone (`hand-weapon.js`
  `spreadDeg`). This is a deliberate change: retail's zoom has no effect on
  deviation.

Scoped rifles and binoculars keep retail's zoom. The zoom stays a press
toggle. **Off:** `?ads=0`.

**Muzzle sparks (`map.html` `handMuzzle`):** the human's own gun's sparks and
barrel smoke came from a fixed point before the eye, 0.13 m right and 0.12 m
down. That is a stand-in for the hip, so while aiming they flew from the low
right, off a gun drawn on the centre (the owner's DP screenshot). Now:
- The point is where the near pass draws the gun's first-person flash
  (`em_1P_Muzz*`).
- Its direction from the eye is scaled by the two cameras' field-of-view
  tangents, 0.9 m out.
- Checked: aiming, it is 0.12° off the centre; at the hip it is low and
  right, where the drawn muzzle is.

**Checked live, gun by gun on Berlin**, aimed against the sky (1280x800).
The last round (the flattest-line search, level sights) was checked on the 4x
copy only: the owner, 2026-11-08, "from now on focus only on the 4X
version". There the DP's post stands between its ears over the flat drum,
the MP18 looks straight down the gun, and the No.4's and MP40's posts sit
level on their rear sights. `viewer/ads.js` still has the second cut.
Earlier rounds:

| Side | Gun | Result |
|---|---|---|
| German | StG 44 | front hood on the centre |
| German | MP40 | post in the rear sight on the centre |
| German | K98 | post in the rear notch |
| German | P38 | post just over the slide |
| Russian | MP18 | post over the receiver |
| Russian | DP | ringed front sight on the centre, drum below |
| Russian | No.4 | post between its ears on the centre |
| Russian | Colt | post just over the slide |

The MP18, which the first version had swung sideways by its side magazine,
stands upright.

**The first two tries, and why they were wrong:**
- **Fixed rear band:** taking the rear point from a fixed band of the gun
  left the top of the receiver 6 cm above the line, filling the screen.
- **Rig frame:** measuring in the rig's frame with the smallest turn kept the
  hip's cant. A rear point off the centreline, such as the MP18's side
  magazine, swung the gun sideways.

## E three times takes a friendly bot's seat

A seat a bot holds is never offered to E (`vehicle-entry.js` `nearestEntry`),
so E at a full vehicle does nothing. Here, three E presses within 0.9 s, with
no free door in reach, call `map.html` `takeBotSeat`:

1. It finds the nearest door whose seat a bot of the player's side holds
   (`nearestEntry(takeFrom)`).
2. It asks that bot to yield (`yieldSeatToPlayer`, the seat keys' takeover in
   `features/seat-takeover-and-respawn-fixes`). The bot moves to another free
   seat of the hull, or steps out.
3. It seats the player.

An enemy's or a human's seat is never taken.

**Checked live:** two bots crewed a Panzer IV. One E beside it did nothing.
Three quick presses put the player in the driver's seat, and the bot there,
with no free seat to move to, stepped out.

## Files

| File | What |
|---|---|
| `stamina.js` | new |
| `vault.js` | new |
| `ads.js` | new |
| `local-player.js` | input |
| `world-input.js` | input |
| `soldier.js` | the vault's hook |
| `hud.js`, `soldier-hud.js` | the stamina bar |
| `hand-fire.js`, `hand-weapon.js`, `vehicle-hud.js` | aiming |
| `walking-body.js` | the 1.5x speeds |
| `map.html` `handMuzzle` | the muzzle sparks |
| `page-input.js`, `vehicle-entry.js`, `map.html` | the seat |

All of them are copied to `viewer-4x`, and its `map.html` is rebuilt with the
`hud-4x.js` tag.

## The 4x copy's effect sprites (green squares on a burning half-track)

The owner's screenshot showed green-tinted squares over a damaged Hanomag on
the 4x copy. Cause: 15 effect textures from the units folder the owner
upscaled. These are fire, smoke, dust, shock and the muzzle flashes
(`E_fire4`, `E_smoke5`, `E_muz1_I`, `MuzzAssult_o`, ...).

- Most are pure white with the shape held in their alpha. The upscaler kept
  the alpha but filled the colour of the transparent pixels with greenish
  noise: white 255,255,255 became a mean of about 164,182,165.
- The effects that draw those pixels' colour (additive, and filtered edges)
  showed it.

Fixed in `viewer-4x/textures/` only:
- Each one keeps the owner's 4x alpha, with the original's colour enlarged
  (bicubic) under it.
- The shell casings, which are solid, keep the owner's version.
- The replaced files are backed up in the session scratchpad
  (`fx4x_backup/`).
- Checked: a Hanomag damaged to 40 % smokes grey on 5274.

## Aiming, fourth round (4x copy only, 2026-11-08)

The owner: "the MP40 is still slightly too low, can't quite see the front
sight yet completely. Same with the K98 rifle. The disc machine gun of the
soviets is close, but ... horizontally slightly off centre. hand guns are
perfect. I also do think either the guns have to come closer to the camera
... the sights are so small".

All changes are in `viewer-4x/ads.js` and `viewer-4x/arms-rig.js`.

**Choosing the post.** The post is now the front-most candidate whose line
to the rear sight is within `ADS.maxSlope` (3°) of level. The flattest line
of all is the fallback. Two rules keep a wrong point from passing:
- Nothing on the centreline within `earGap` (3 cm) of the candidate may
  stand higher, so a post is the top of its own sight. The DP's sight base,
  1.3 cm ahead of its post, passed at 2.82° before.
- Nothing ahead of it on its line may stand above it.

The flattest-only search had taken a point halfway down the MP40, with the
real post standing over its line.

**Hooded front sights.** On the K98, StG 44 and MP40 the hood ring is the
highest point at the front, and the post inside stands lower. Each post's
height is set in `ADS.tune` (`post`, grip-frame y), read off the mesh:

| Gun | Hood top | Post tip | Post blade |
|---|---|---|---|
| K98 | 0.0751 | 0.0653 | 2.8 mm |
| StG 44 | 0.1278 | 0.1228 | 1.4 mm |
| MP40 | — | 0.046 | — |

These three also run the line 2 mm over their rear sight
(`notch: -0.002`). Without that, the post sat level with a rear sight 1 mm
higher and hid behind it.

**Across.** The line runs through the post blade's own middle: the mean x of
the points within 3 mm of its tip. It used to run through the bore's middle
(`cx`), which on the DP is 3 mm off the post. A first cut averaged the guard
ears in too and landed 5 mm off.

**Closer.** The rear sight now sits `ADS.eye` = 0.32 m from the eye in the
near pass. That pass draws through 16–24° (27° times `soldierZoomFov`), so
0.32 m looks like a hand's breadth through a 70° view. Before, the rear sight
sat 0.6–1.2 m out. `tune.eye` and `tune.back` adjust it per gun.

**No fidgets down the sights** (`arms-rig.js`). The idle fidget's 4–7 s
dwell ran while aiming, and a fidget swung the gun up to 3° off the line.
Measured on the DP after the fix: the post held within 0.1° of the centre
over 8 s.

**Checked on 5274** (1280x800, aimed against the sky):

| Gun | Result |
|---|---|
| MP40 | hood ring and post fully over the rear sight, post on the centre |
| K98 | hood ring fully visible, post inside it on the centre |
| StG 44 | the same |
| DP | ears and post centred both ways, framed by the rear sight's uprights |
| MP18, No.4, Colt, P38 | not re-checked this round |

## Aiming, fifth round (4x copy only, 2026-11-08)

The owner's verdict on round four: the DP, the rifles and the Colt are
right; four guns are not.

| Gun | The owner | Cause | Fix |
|---|---|---|---|
| StG 44 | off centre across, a little high | The post's height was set by hand, but its centre across still came from the hood ring, 2.9 mm off the post blade. The 2 mm lift over the rear sight, added while the post was still mislocated, raised it. | `tune.post` is applied inside the sight search, so both height and centre come from the blade under the ring (mean x and z of the points within 1.5 mm of that height). Lift removed: the post's tip is level with the rear sight's shoulders (0.1242), around a notch centred at 0. |
| MP40 | too high | the same 2 mm lift | Removed. The post's tip is level with the top of the rear V-notch. |
| MP18 | off centre | Its rear sight is not centred on the muzzle top the line starts from: 4 mm apart. | `tune.centreRear` (below). |
| P38 | off centre, a gap on the right inside the rear notch | Its post is 1.8 mm left of the notch's middle. | `tune.centreRear` (below). |

**`tune.centreRear`:** the line runs across through the rear sight's middle,
halfway between the outermost points of its top (`sights.rearMiddle`),
instead of along the post's own line. The post then sits in the middle of
the notch.

Measured on 5274 after the fixes (degrees off the centre):

| Gun | Post | Rear notch middle | Rear top |
|---|---|---|---|
| StG 44 | 0.012 across, 0.001 up | 0.013, 0.003 | 0.013, 0.003 |
| MP40 | 0.002, 0.001 | 0.003, 0.002 | 0.003, 0.002 |

In the crops, the MP18's and P38's rear sight blocks sit centred across with
the post or muzzle in the middle.

The DP, K98, No.4 and Colt are untouched (the K98 keeps its 2 mm lift).

## Aiming, sixth round: first guesses and the tuner (4x copy only, 2026-11-08)

The owner's verdict on round five:
- The MP40 is centred across, but its sights don't line up up and down: "the
  camera is too high".
- The P38 and the MP18 overshot to the other side across.
- "If you can't make the final adjustment now, maybe make a debugging tool so
  I can do micro adjustments".

**First guesses**, read off the owner's 2000 px screenshots at each gun's
near-pass field of view and the 0.32 m rear sight:

| Gun | The owner's screenshot | Change |
|---|---|---|
| MP40 | rear top 25 px under the post at 24° | `notch: 0.0027`, the rear sight seen 2.7 mm higher |
| MP18 | 15 px at 16° | `rearX: -0.0011` |
| P38 | 10 px at 13.5° | `rearX: -0.0006` |

- `rearX` (new) moves the line's point at the rear sight across. + is the
  rear sight seen further left.
- Where the rear sight's middle (`rearMiddle`) is not where it looks, this
  takes up the difference.

**The tuner (`?adstune=1`)**, in `ads.js`, after `applyAds`:

While a gun is aimed down its sights, it shows:
- a red dot on the screen's exact centre;
- a panel with the gun's name, rig and current numbers.

The keys are taken in the window's capture phase and swallowed, so the game
never sees them:

| Key | Does |
|---|---|
| Arrows | the rear sight up / down / left / right against the post (`notch` / `rearX`, 0.25 mm a step) |
| Shift + arrows | the whole gun (`up` / `right`, 0.5 mm) |
| + / - | the gun closer / farther (`eye`, 1 cm; not nearer than 0.12 m) |
| Alt | a fifth of the step |
| 0 | the gun back to the built-in row |
| P | copies the gun's row, as `ADS.tune` writes it, to the clipboard and the console |

- Every change is kept in this browser's `localStorage` (`adsTune.v1`). It
  applies over the built-in `ADS.tune` on every page load, with the flag or
  without, until 0 resets that gun.
- The owner sends the row back, and it goes into `ADS.tune`.

**Checked on 5274:**
- The panel showed the MP40's row.
- Up twice, Shift+Right, Alt+Left and + set notch 3.20 mm, right 0.50 mm,
  rearX 0.05 mm and eye 0.31 m.
- The row was saved, and 0 put back the built-in row and cleared the save.
- A key sent through the page body, as a real keypress is, never reached the
  game's held keys.

## Aiming, the owner's numbers (4x copy, 2026-11-08)

The owner tuned four guns with `?adstune=1` and sent the rows back ("here are
the good values"). They are now the built-in `ADS.tune` in
`viewer-4x/ads.js`:

```
K98:       { post: 0.0653, notch: 0.00005 }
Sg44:      { post: 0.1228, centreRear: true, notch: 0.0005 }
WalterP38: { centreRear: true, notch: 0, rearX: -0.00105, right: 0 }
Mp18:      { centreRear: true, notch: 0.00975, rearX: -0.0016, up: -0.01, right: -0.001 }
```

- The MP40 keeps round six's first guess (`post: 0.046, notch: 0.0027`); the
  owner sent no row for it.
- The DP, No.4 and Colt are untuned: the owner called them right.
- The owner's browser still holds the same rows in `localStorage`; they match
  the built-in ones.

## Focus on the front sight (4x copy, 2026-11-08)

The owner, with two "Focus in Aiming" posters: "can you try to get the front
sight in focus, and the rear sight (the closest to the eye) blurry? and
instead of the thing we are aiming at gets blurry, why not blur the edges
again like when we are under suppressive fire?"

**`viewer-4x/ads-focus.js`.** Aimed down the sights, the near pass is split
by distance from the eye at `hw.adsFocus.split`: 60 % of the way from the
rear sight to the post (`ads.js` sets it each frame).
- **Beyond the split** (the front post, the barrel): drawn into the post
  chain's scene target as before, sharp.
- **Nearer** (the rear sight, the receiver, the hands): drawn alone into a
  target over a clear background. It gets a separable 9-tap Gaussian at half
  size, sigma `FOCUS.blur` (0.45 %) of the screen's height times the aim
  share, and is laid over the sharp part with premultiplied alpha. The
  blurred rear sight's edges go soft and see-through.
- **The split** is two global clip planes square to the view, one keeping
  each side.
- With no post chain (`?fx=0`) the pass draws as before.

**The world's edges:**
- `post-fx.js` composite has `adsEdge`: the suppression blur's spiral taps
  from a wider clear middle (0.16 to 0.6 of the half-diagonal), without the
  suppression's darkening.
- Its strength is the aim share times `FOCUS.edge` (0.55), set on the post
  chain from `map.html` before `end()`.

`?adsfocus=0` takes both away.

**Checked on 5274**, aiming the K98: the front hood and post crisp on the
centre, the rear sight's top edge, the receiver and the hands soft, and the
world's edges soft. Not measured for frame cost.

**The owner's pistol rows, also in `ADS.tune`:**

```
WalterP38: { centreRear: true, notch: 0, rearX: -0.00155, up: 0, right: -0.0015, eye: 0.8 }
Colt:      { eye: 0.94 }
```

Both put the pistol further out, as at arm's length.

## Round eight (4x copy, 2026-11-08)

All changes are in `viewer-4x`.

**The owner's rows, now built in (`ADS.tune`):**

```
Mp40:      { post: 0.046, notch: 0.0077, up: -0.0075, eye: 0.37 }
K98:       { post: 0.0653, notch: 0.00055, up: -0.0005, eye: 0.39 }
Sg44:      { post: 0.1228, centreRear: true, notch: 0.0005, eye: 0.38 }
WalterP38: { centreRear: true, notch: 0, rearX: -0.00155, up: 0, right: -0.0015, eye: 0.8 }
Colt:      { eye: 0.94 }
Mp18:      { centreRear: true, notch: 0.0095, rearX: -0.0016, up: -0.01, right: -0.001, eye: 0.61 }
DP:        { notch: 0.00025, eye: 0.49 }
No4:       { notch: 0, eye: 0.24 }
```

**Sprint against the sights** (`local-player.js` `runWanted`). The owner:
"You can't sprint when aiming down the sight, idk what is more logical". The
last one asked wins, as in the modern games:
- Shift pressed while aimed takes the gun off the sights (`hw.zoomed`
  false) and runs.
- Aimed while running, the run stops until Shift is pressed again.
- A sniper's scope counts as aimed.

Checked: aimed walking at 3.1 m/s; Shift went off the sights and ran; aiming
mid-run dropped to the walk with the sights up; Shift again ran.

**The rear sight's blur** (`ads-focus.js`). The owner found it "too
pixelated". It now runs at full resolution, not half:
- a 13-tap Gaussian instead of 9;
- sigma `FOCUS.blur` of the height divided over 2.5 steps;
- a 4-sample antialiased near layer.

**Bolt rifles come off the sights for the bolt** (`hand-fire.js`
`finishHandShot`). The owner: "when reloading for a new bullet, take the
player out of aiming mode, as the original animation looks quite bad up
close".
- A K98 or No.4 fired down its iron sights (`ADS.boltRifle`) un-zooms
  through the retail sniper's own window (`hw.rezoom`) for the fire cycle,
  then re-zooms.
- `roundOfFire` 0.37 gives 2.7 s.
- Checked: off the sights from the shot, back at 3.2 s.

**The scope holds after the shot.** The owner: "I kinda wanna see slightly
longer when I snipe if I hit the target".
- The scoped rifles' `unZoomBetweenFire` window now starts `ADS.scopeHold`
  (0.5 s) after the shot.
- `isZoomed` reads `rezoomFrom` and `rezoomHold`.
- Checked on the K98Sniper: scoped at 0.45 s, off at 0.7 s, back at 3.7 s.

**Sniper tracers** (`tracers.js` `tracerEvery`): any weapon named
`*sniper*` returns 1, so every round is a tracer, from anyone. Rifles were
already 1, and a shot fired toward the sky drew its streak. The owner likely
never saw it because the scope dropped the instant he fired; the hold now
shows it.

**Sprint speed and stamina** (`stamina.js`). The owner: "the sprint speed is
too fast ... most realistic running speed for a soldier carrying gear. and
maybe increase the spriting stamina to last longer".
- The walk and the run have their own scales: `walkScale` 1.5 (3 m/s) and
  `runScale` 6.5/6 (6.5 m/s, a soldier at a sprint with his kit on; 9 m/s
  before). `local-player.js` sets the body's `speedScale` from the input's
  `walk` each frame.
- `?movespeed=` and `?runspeed=` override them.
- Stamina drains at 8 a second: 12.5 s from full (6 s before).
- Checked: walk 3.18 m/s, run 6.52 m/s.

## Weapon pool, smoother rear-sight blur, no aiming through a reload (viewer-4x)

The owner: with the 4x textures a weapon's first equip, and the gun at the first
spawn, took about a second; the rear sight's blur looked pixelated; no aiming
while reloading.

- Weapon pool (`arms-rig.js` `preloadRigs`, `checkoutRig`; started by
  `spawning.js` `openDeploy` through `hand-weapon.js` `preloadKitWeapons`): the
  4x textures do cost it (the DP's skin alone is a 6 MB, 4096x2048 webp, with
  2048-square hands and sleeves, each fetched, decoded and uploaded with
  mipmaps while the gun stayed hidden), and every swap threw all of it away.
  Every weapon of every kit of the deploy tab's side is now fetched, painted,
  compiled and uploaded once, one at a time, on the deploy screen. An equip
  takes a copy with its own nodes, skeleton and materials over the pool's
  geometry and textures, which `disposeRig` leaves up (`userData.rigPool`). A
  warm copy per rig is kept undrawn so its materials hold the shader programs
  across swaps. The pool is cleared on a level change. Measured on Berlin
  (`mute=1`, 8 bots): spawn to gun in hand 19 ms; weapon switches 6..22 ms.
- Blur (`ads-focus.js`): the fixed 13 taps were stretched over a 2..4 px step
  at full screen, so a hard edge showed through the gaps as steps. It now reads
  every texel out to three sigma (linear-filtered pairs, up to `maxPairs`).
- Reload (`hand-fire.js` `isZoomed`, `page-input.js`): `startReload` already
  dropped the latch; a right-click during the reload set it again. Now the view
  is not zoomed while `hw.reload > 0` and the press is ignored.

### Frame rate after the pool, and small fixes

The owner lost half his frames after the first pool. Measuring in the pane was
too noisy to name one cause (the same match gave 32 and 18 fps). What the pool
held was measured: every rig's own copies came to 958 MB of textures for 344 MB
of images, for both sides (his link starts on team 1). Now the pool holds the
kit on the deploy screen only and gives the rest back (`evictRigs`), rigs share
a texture per image (`shareTextures`), and the blur runs at half size with a
tent upscale (about an eighth of the reads). `?rigpool=0` and `?adsfocus=0` take
each away to compare. Deploy screen, Berlin, 64 bots: 1139 textures before, 891 after.

Also (all local mods): the deploy screen's ACTIVE counters count the tab's side
by class and repaint once a second (`deploy-screen.js` `classCount`); SUICIDE
kills the man (a pistol's report, the death flow, `DEATH_CAM.above`); R no longer
respawns a man with no magazine or resets a hull (`?dev=1` keeps the hull's), and
Shift+R is a reload; the bots wait at their spawns through the player's first
deploy screen and set off 1..6 s after he joins (`botsHeld`, `BOT_START_STAGGER`).

### Empty-gun click, bot weapons, StG44 sights (viewer-4x, 2026-11-09)

All local mods.

- **Last round and the scope.** A bolt rifle's last round of a magazine no longer
  goes back to the scope after its hold (`hand-fire.js` `footFire`).
- **Empty-gun click.** `sound.rfa` has no dry-fire sound. `tnkfireempty` is a
  0.64 s clang the cannons play when they fire. The click is `rl5walt.wav`
  (0.103 s), the shortest metal click in the Walther's reload set, now
  `maps/_shared/sounds/rl5walt.mp3`. Alternatives if it sounds wrong: `rl4walt`,
  `rl3thomp`, `rl1bar`. It plays once per press, in both trigger paths: semi-auto
  and automatics are separate branches of `footTrigger`, and the first version
  only had the semi-auto one. `loadHandWeapon` decodes it ahead of the first pull.
  Counted in a muted match by forcing the context's `state`: three taps gave
  three clicks (StG44, P38), a 1.5 s hold gave one, and running dry with the
  trigger held gave none.
- **Bot snipers** (`soldier-brain.js` `ROLES.sniper`): the scoped rifle turns at
  `scopeCounts` and fires only after `scopeTime` (1.1 s) on a target, restarted
  by moving or changing target. Inside 18 m they use the pistol.
- **Knives.** The anti-tank sidearm rule took the first non-rocket weapon, which
  is the knife on the Soviet kit. `gunIndex` excludes blades, and a blade is only
  drawn within `MELEE_REACH` (4 m). 35 s of Berlin at 64 bots: no knife in hand
  with a target past 4 m.
- **Going for ammo.** `dryGuns` read `w.ammo`, which is always -1 on a bot, so no
  bot ever went to a crate. It reads `w.rounds` now, and an AT man out of rockets
  counts as dry. Not seen happening in the 35 s sample.
- **Tank cannons** (`bot-plans.js` `tankPrecision`, `bot-aim.js` `shortHalt`):
  the firing tolerance is 0.45 of what it was, and a tactical tank with a loaded
  cannon and a visible target stops for it. Stopped in 78% of those samples.
  Hit rate was not measured.
- **Sights** (`ads.js`): `spreadDeg` is the stored spread times the ADS share, so
  aimed fire is tighter than the hip (0.55 by default). Aimed recoil is scaled by
  `ADS.recoil` (0.55), and the StG44 has its own `ADS_GUNS` row (spread 0.35,
  recoil 0.3). Hip fire is unchanged.

### Aimed gun kick, and stance steadiness (viewer-4x, 2026-11-09)

All local mods, in `ads.js` unless named.

- **What made the StG 44 look wild.** Its fire state's camera shake is five times
  the MP40's (0.25 degrees pitch and yaw against 0.05, 5 cm in and out against
  1 cm), and through the narrow aimed view that is very visible. The fire clip
  also pumps the grip about 12 cm along the view.
- **Late correction.** `applyAds` ran before the arms' `mixer.update`, so the
  sight correction was a frame late and could not cancel the clip. It now runs
  after it (`hand-fire.js` `footFire`), for every aimed gun.
- **Per-gun shares** (`ADS_GUNS`, 1 is the old look): StG 44 `shake` 0.2, `kick`
  0.35; MP40 `shake` 0.65, `kick` 0.7. Hip fire is unchanged. Measured over a
  1.8 s aimed burst, StG 44: fore-and-aft range 125 mm before, about 31 mm now;
  sideways 14 to 4.5 mm; gun rotation about 2.5 degrees to under 1; view shake
  0.6 to 0.12 degrees, 5 to 1 cm. MP40: about 57-71 mm to 36-51 mm (noisy).
- **Stance** (`STANCE_STEADY`: crouch 0.8, prone 0.6): multiplies recoil and spread,
  hip or aimed, every gun, on top of the weapon's own `deviation.mod`, which only
  touches the moving part of the spread and which pistols do not have. The hip
  crosshair uses it too (`vehicle-hud.js`). StG 44, 8 rounds climb 3.6 degrees
  standing, 2.5 crouched, 1.3 prone. Spread after 0.7 s of fire: 1.6, 1.1, 0.7.

### Standing hip fire is the loosest (viewer-4x, 2026-11-09)

Local mod (`ads.js` `HIP_STAND`, `spreadOf`, `recoilShare`; the rounds and the hip
crosshair both read `spreadOf`). Retail already widens the spread on the move: the
StG 44 goes from 0.75 to 3.0 degrees through `setSpeedDev`, so a plain multiplier
would leave standing still far better than moving. A soldier firing from the hip,
standing, keeps `still` (0.4) of the gun's moving-spread cap even when still, the
total is scaled by `spread` (1.2), and recoil is `recoil` (1.25) still, rising to
`recoilMoving` (1.5) as the moving spread fills. Aimed, scoped, crouched and prone
fire are unchanged, as are launchers and grenades, which declare no moving spread.

Run through the real `DeviationModel` with each gun's data (half-angle in degrees,
still / moving): StG 44 first shot 1.98 / 3.6 (was 0.75 / 3.0), after 8 rounds
3.44 / 5.06 (was 1.97 / 4.22); MP40 first shot 0.94 / 1.63 (was 0.4 / 1.36); K98
first shot 1.02 / 2.1 (was 0.25 / 1.75). Not timed in a running match: the test
pane's animation had stalled because the app window was out of view.

### Spawn screen: CHANGE, and the menu's sounds (viewer-4x, 2026-11-09)

Local mods.

- **Changing side or class while alive.** The tabs and rows no longer touch the
  soldier behind the screen (`spawning.js` `chooseTeam`; a real server keeps the
  old immediate kill). While the picks differ from the life in progress, SUICIDE
  reads CHANGE (`spawning.deployChange`, `deploy-screen.js` `deployText`). Pressing
  it is the suicide: the soldier shoots himself as what he was (`putBackLife`), and
  the next open of the screen starts on the new side and class (`afterDeath`).
  RESUME or any other way out drops the picks. `local-player.js` reads friendly
  fire off the world's side, since the tab can show the other one meanwhile.
- **Sounds.** `menu/MenuSound.ssc` names the patches: `MouseOver` and `Ok` are
  `menuback.wav`, `SelectKit` is `menuapply.wav`, now
  `maps/_shared/sounds/menuback.mp3` and `menuapply.mp3`. Hovering a class row,
  a tab or a footer button plays `MouseOver`, clicking a class `SelectKit`, a tab
  or footer button `Ok` (`page-audio.js` `playMenuSound`). `menu/InGame` names
  `Kit/OnKitMouseOver` and `Kit/OnSpawnButtonMouseOver`; which patch retail's
  code hands each one, and the sounds of a click, are read from the patch names,
  not from the client.


### Scope and binocular art fitted to the viewport (viewer-4x, 2026-11-09)

Local mod (`optic-overlay.js`). Retail stretches `sniper.tga` and `binocular.tga`
from a square over 4:3; the page stretched them over any window. The owner made
wide versions, the original art at its correct shape with the edges filled to 16:9
and nothing cropped. They are `maps/_shared/hud/optics/*_wide.png`, 1820 x 1024,
black with the blackout in the alpha (255 - luminance of his white-windowed files).

`opticRect` centres the clear window (measured: scope 889, 511.5; binoculars 911.5,
507.5) and scales to the viewport's height. At 4:3 the whole height shows and the
sides are cropped. Towards 16:9 it grows by `grow` (scope 0.3, binoculars 0.2),
cropping top and bottom and some of the sides, so the sight stays big; it never
leaves an edge uncovered. `Hud.drawOptic` draws them in the crosshair group, and an
artillery seat's binocular view uses the same art. `scout_ring_128x128` is drawn
with its width taken from its height, so it stays round.

The player's minimap mark had been repainted green and white in code
(`tintPlayerRing`, gone): it is the plain `minimap_icon_ring_32x32`, turned with
him, with the side's arrow on top.

A bot killed by his hull blowing up was drawn where the seat had left his body,
in the air: he goes down at the referee's exit point, on the ground under it
(`bot-visuals.js` `killBot`), and one slumped in a seat goes when the hull does.
Tested on three stationary guns, not a tank: 0 to 0.02 m off the ground.

### Sniper reticles by country (viewer-4x, 2026-11-09)

Local mod (`optic-overlay.js`). Retail's sniper sight is no texture: four 1 px
`fill` leaves under `CrossHair/SniperSight` in the HUD layout. They are hidden
(`isOldSniperSight`, `Hud.hideElement`) and the owner's art goes in their place, by
the soldier's template (`reticleFor`): German (`reticle_german`, the ZF39's needle
post and side bars), British (`reticle_british`, the No.32's fine crosswire over a
tapered post), Soviet (`reticle_soviet`, the PU's blunt post and heavy bars). Which
of his three files is which country was read off their shapes.

Each is 1820 x 1024 with the aim point at (910, 512), black with the art in the
alpha. It is drawn under the scope's blackout at the scope's own scale, centred on
the screen, so it is never stretched. The Soviet scout's rifle is `No4Sniper` only
because the game reuses the British one; he gets the Soviet sight (the owner's
call, 2026-11-09). `drawHudOptic` goes by the HUD element (`CrossHair/ScopeIcon`,
`CrossHair/SightIcon`): by the picture's name alone, the weapon bar's
`icon_binoculars` drew the whole overlay.

### Head bob, blast shake, a new sky over Berlin (viewer-4x, 2026-11-09)

All local mods.

**The head** (`view-motion.js`, added to the upper body's shake in `stepViewShake`,
so on the drawn view only; `?bob=0` turns the bob off). One sway to a stride, the
step rate rising with speed, the size set by speed (W walks at 3 m/s: dip 3.3 cm;
a sprint at 6.6 m/s: dip 6.3 cm, sway 3.6 cm, roll 0.76 degrees). Crouched 0.7,
prone 0.25, aimed or scoped 0.15. A blast close by jolts it (up to 2.2 degrees pitch,
2.8 roll, a 0.42 s time constant, by the amount that deafens; 0.4 through a scope).

**Bazookas** (`map.html` `ROCKET_TUBE`). One fired within 18 m suppresses, deafens
and shakes like a blast (0.9 scale), the human's own at 0.55. The game spells the
German tube `Panzershreck`, which three name checks missed (`tracers.js`,
`ballistics.js`, and this one's first draft): it had been counted as a gun.

**The sky.** The owner's six JPGs are a cube in `maps/berlin/sky/sky_*.jpg`, named in
`scene.json`'s `skybox`, which now wins over the level's sky mesh (`level-load.js`,
`level-sky.js`). The side order is by matching edges (85, 86, 87, 88 joining right
to left); `sky_py` is his top turned 180 degrees. Three flips a cube's x, so the
face at world +x is `nx`. 85 holds the sun at 26 degrees up and goes at world -z
where the level's sun is (26.7 degrees), so `nz` = 85, `nx` = 86, `pz` = 87, `px` =
88. Berlin only; the reflections still use the old `envmap` faces.

### Shift and the sights (viewer-4x, 2026-11-09)

`local-player.js` `runWanted` now takes the gun off the sights only for a real
run: Shift held and moving. The owner: Shift alone took it down, so the sight
tuner's Shift + arrows could not be used. Standing still with Shift held stays
aimed; pressing a movement key with Shift held takes it down and runs.

### Sight numbers for every gun, and the Type 99's focus (viewer-4x, 2026-11-09)

The owner's tuner numbers for the BAR, Thompson, M1 Garand, Type 99, Type 5, P38,
MP18 and No.4 are in `ads.js` `ADS.tune`. The finder takes the Type 99's muzzle
(z -0.626 in the grip frame) for its front post; the real post is at z -0.39, so
the focus split landed past it and only the muzzle was sharp. The row's
`focus: 0.43` moves that one gun's split. Other guns keep 0.6.

### Land vehicles' chase camera (viewer-4x, 2026-11-09)

`vehicle-camera.js`: land vehicles with no turret ride the fallback framing, whose
numbers were an aeroplane's (17 m back, aimed 22 m ahead), so the mouse swung the
view around empty ground ahead of a jeep. A land vehicle now orbits its own hull
at a distance from its size (`orbitRadius`, 7.5 to 17 m).

## Stuck in windows (2026-11-10)

The owner: "sometimes when you try to jump out of windows, you get stuck". The
screenshots show him lying in a window opening under its head.

- The vault's climb onto a top asked for 1.15 m of room over it, less than a
  crouching man (1.30 m, `BODY_HEIGHT`), and left him standing. A window sill
  under its lintel passed. Once there, `#applyStance` will not stand or crouch
  a man up into a ceiling, and the frame kept him from crawling out.
- `vault.js` now asks for standing room (`VAULT.standRoom`, 1.85 m) on any top
  it climbs onto, and for 1.0 m of clear height (`VAULT.passRoom`) over every
  point of the path it carries him along: the near edge, the middle and the far
  edge. Over a 400 m square of Berlin, 553 of the 561 vaults are still there.
  The ones lost each passed under a lintel or an eave with 0.04 to 0.8 m to
  spare.
- `unstickTick` (vault.js, called from `soldier.js` for the local player):
  pushing to move for 1 s, having gone less than 0.3 m, with no room even to
  crouch where he is, he is put on the nearest floor he can stand on within
  2 m, preferring the way he faces.
  - On 22 such spots found on Berlin (0.7 to 1.2 m of room), every one ends
    with him able to stand: either he walked out or the rescue moved him.

## Longer sprint (2026-11-13)

The owner: "double the sprint duration, so it last longer". `stamina.js`
`STAMINA.drain` 8 -> 4 a second: a full bar now runs 25 s (12.5 s before).
Refill rates and the unlock threshold are unchanged.

## No aiming with the dynamite; the No4's row (2026-11-13)

- **The dynamite.** The owner: "sometimes when right clicking when you are
  holding a dynamite, the game will try to aim down the sight". The cause:
  ten items carry `zoom: {toggle: true}` and nothing else. They are the
  explosives pack, the plunger, the K98 and No4 bayonets, and Secret
  Weapons' Elite and Commando knives. That entry is the template's
  `altFireOnce`, and their right button already uses it. A right-click
  latched them "zoomed", and the sights code pulled the pack to the eye and
  blurred it.
  - **Fix:** a zoom now counts only when it has a field of view to go to
    (`hand-fire.js` `isZoomed`, `ads.js` `adsWanted`). Every real zoom has
    one: the 53 iron-sight guns, the 7 scoped rifles and the binoculars.
- **No4.** The owner's row from the tuner is now the built-in one:
  `{ notch: 0.00045, rearX: 0.0001, up: 0, right: 0, eye: 0.18 }`.

## The tuner lines up the muzzle too (2026-11-13)

The owner: expand `&adstune=1` "where we can align the muzzle flare and
muzzle sparks", with "a debugging button in this mode where you shoot
forever with infinite ammo" and "more camera views from the side and top
down".

The panel is up whenever a gun is in hand, aimed or not. Three new keys:

- **T, what the arrows move:** `sights` (the rows above), `flash` or
  `sparks`.
  - `flash` offsets the gun's muzzle bundle (`e_Muzz*`, a child of the
    weapon node). That moves the flash, its glow and the 1P emitter the
    sparks start from.
  - Since 2026-11-16, `sparks` is linked to `flash`: either mode moves the
    same origin. The old separate spark offsets are ignored.
  - Arrows move left, right, up and down; `+` and `-` move forward and back.
    The step is 5 mm, or 1 mm with Alt.
  - The shared offset is saved as `flash: [right, up, back]` (metres in
    the gun's own frame), beside its sight numbers, and
    is copied with P and L as before. 0 resets the whole row.
  - A red dot in both muzzle modes marks the shared flash/spark origin,
    including the flash effect's own forward offset. It stays on between shots.
- **G, fire for ever:** the trigger is held, the magazine refilled every
  frame, no reload and no overheat. A semi-automatic is clicked again every
  frame.
- **V, the view:** `player`, `side` (from his right) or `top` (from above),
  at least 1.1 m from the middle of the gun and flash origin at 35 degrees,
  backing up to keep both in frame, on a plain backdrop with no sight blur.

Code:
- `ads.js`: `applyMuzzleTune`, `muzzleTuneOf`, `tunerAutoFire`,
  `tunerViewCamera`.
- `hand-fire.js`: calls them each frame and holds the trigger.
- `hand-weapon.js`: the views.
- `viewmodel-muzzle.js`: shared particle origin and projection into the world.
- `map.html` `handMuzzle`: uses the near-pass camera and shared origin.

Checked on El Alamein with the Bren:
- G held the trigger with the magazine at 30, about 7.5 rounds a second
  (its 4-tick cycle).
- T to `flash`, Up twice and `+` saved `flash: [0, 0.01, -0.005]`.
- V `side` drew the Bren from the right, with its flash and casing playing
  and the red dot about 4 cm past the muzzle.
- 0 put the row back.

## No4 and Battleaxe (2026-11-13)

The owner's rows: the No4's sights are in `ads.js` (above), and Battleaxe's
light and fog are in `gfx-lab.js` `GFX.sunByLevel`, with a ground fog of
0.011, -20..26 m, soft 19, reach 390.


### Shared first-person muzzle origin (2026-11-16)

The DP exposed three presentation bugs: sparks used the inverse FOV ratio,
ignored the flash particle's 0.6 m forward offset, and could fall back to a
fixed position when a separate spark offset pushed the emitter behind the
eye. That made the spark controls appear ineffective. The marker used the
same incorrect raw emitter point. Third-person already used the body's
actual muzzle and is unchanged.

`viewmodel-muzzle.js` reads the emitter's authored rest transform and effect
offset once, refreshes the parent matrices after tuning, and supplies both
the marker and spark projection. Projection uses the near and world camera
matrices, including current zoom and the sampled sway pose. The camera setup
in `hand-weapon.js` is shared by drawing and muzzle queries; sampling sway
does not advance its spring. An emitter behind the eye suppresses those
world effects instead of snapping them to a fixed point. Projectile physics
and tracer trajectories are unchanged.

The owner's DP row is now built in as
`{notch:0.00025, eye:0.49, flash:[0,-0.005,0.56]}`. Existing sight and flash
settings survive; legacy `sparks` offsets are excluded from active rows and
copy output. Both T modes edit `flash`. No new storage key or sight reset.

Regression: `test_viewmodel_muzzle.py` / `viewmodel_muzzle_harness.mjs` runs
the real flash particle player, tuner key handlers and projection math.
It checks the DP particle/marker origin, repeated tuning without accumulated
offsets, fallback flash drift, preservation of saved sights, both linked
modes, 12 camera/FOV/aspect combinations and non-advancing sway sampling.

Live check: Berlin, Soviet assault DP, `adstune=1&botCount=0&dev=1&mute=1`.
Confirmed the accepted row, marker in both modes, a spark-mode nudge moving
the shared flash offset (then reversed), hip/ADS continuous fire, and the
side/top framing. No browser console errors. All test tabs were muted and
closed afterward. 33 focused muzzle/gunfire/color tests passed. The required
`./scripts/verify.sh --skip-e2e` encountered unrelated asset/mod assertions
and stopped on the missing `bf1942/Kasserine_Pass` archive; the full checkout
verification is not green.


### Muzzle tuning update and sun-shadow fix (2026-11-16)

Merged the owner's 13 supplied rows field by field: Sg44, WalterP38, Mp40,
DP, Colt, Mp18, Bar1918, Thompson, M1Garand, Gewehr42, Gewehr43_zf4,
BrenLMG and Type99. All unlisted tuning fields and weapon rows remain.
This includes DP flash Z 0.62, the revised Garand sight numbers, Gewehr42
eye 0.29 and the new Gewehr43_zf4 flash row. Browser overrides continue to
win; no saved ADS rows are cleared.

The sun-dependent grain/dimming was a missing material shader flag. The
exported first-person flash mesh is unlit, but the global fog shader still
applied the sun-shadow term unless `BF_GFX_EMIT` was defined. Additive
sprites already had that exemption; mesh particles and collected fallback
emitters did not. `effects.js` and `gun-groups.js` now mark those additive
materials when preparing them. Distance fog, alpha tests, blending, sizes,
lifetimes and ordinary particle/weapon shading are retained.

The `test_viewmodel_muzzle.py` harness reproduces the missing flag before
the fix, then checks the real EffectPlayer material, pooled reuse and
GunFire fallback collection against the actual sun-shadow shader gate.
It also verifies that ordinary particles remain eligible for shadows.


`level-shading.js` uses that same material define instead of redeclaring it
inside GLSL, avoiding a conflicting macro on lit additive particles such
as shockwaves and third-person flash meshes. The regression also runs that
material preparation path and checks the resulting shader source.

Verification: 27 focused muzzle/gunfire tests passed. In muted El Alamein,
the Bren row showed the supplied values; continuous fire at sun azimuths
239 and 59 degrees rendered a smooth bright flash with zero browser shader
errors. Restored azimuth 239 and stopped/closed the test game. The required
full verification still stopped on unrelated asset/mod assertions and the
missing `bf1942/Kasserine_Pass` archive.
