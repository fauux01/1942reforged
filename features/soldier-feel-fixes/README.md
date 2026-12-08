# Soldier feel fixes (local mod)

Things the owner felt on foot, each a departure from retail kept as small as
it can be.

## The view no longer turns over at the top and bottom

"When you look directly up and down completely to the max, the camera/mouse
flips." Retail's on-foot view clamp is 95 deg each way (`AIM_PITCH_LIMIT_DEG`
38 through the camera's 2.5, `PITCH_LIMIT_DEG`, ledger VIEW-14), a little
past straight up and down, and past the pole the view turns over. The page
now applies `VIEW_PITCH_LIMIT_DEG`, 89 (`viewer/soldier.js`); retail's 95 is
kept as the constant the view-law test reads. The aim register it maps to
(89 / 2.5 = 35.6 of 38) still sends a round some 80 deg up.
`tests/test_soldier.py` checks both.

## Prone, looking down, the ground no longer shows the sea beneath

"When you lay prone, and look down, sometimes you can see through the world
and see water plane underneath." Prone, the eye is 0.3 m over the ground
(`POSE_CAMERA_POS` -0.7 under the 1.0 m origin) and the soldier's near plane
0.2 m out: looking straight down, the plane's footprint (some 0.3 m across)
sat 0.1 m over the ground, so a bump or a slope under the head came through it.
The first-person camera (`viewer/soldier-view.js` `eyeOverGround`) now reads
the terrain (and a deck under him) at the eye and 0.35 m round it and keeps
the eye at least 0.3 m over the highest. On flat ground nothing moves; a sea
under him is no floor (a swimmer's eye is at the surface); terrain more than
0.25 m over the eye is a cellar's or a tunnel's ceiling and is left alone.
Only the camera moves, not the soldier. Not seen in the browser yet (the
check could not get the test soldier prone); reasoned from the numbers above.

## Fine steps on floors grip as they do on the ground

"Walking on objects that is not the terrain, like floors, buildings etc,
I feel it's still a bit clunky to do fine adjustments." Measured with 150 ms
taps of a movement key, the page's own clock:

| | starts moving after | goes |
|---|---|---|
| terrain | 74 ms | 0.20..0.57 m |
| a flat static floor, before | 144 ms | 0.03..0.05 m (one 0.22) |
| a flat static floor, after | 62 ms | 0.20..0.57 m, the same steps |

The engine's friction law (`viewer/walking-body.js` `#contactLaw`,
PHY-2, PHY-34) hands the grip budget a contact normal only once he moves past
the collision handler's 0.32 m/s (`BFSoldier::handleCollision` runs from
`|v|^2 >= 0.1`). On the terrain the push-out contact supplies the pull onto
his command anyway; on a static floor nothing did, so his legs found no grip
until he had drifted past 0.32 m/s some other way. The earlier local mod for
the other half (standing still on a floor, he crept: `SETTLE_COMMAND_SQ`) has
its pair now: asking to move (a command past 0.05 m/s) on such a floor
(normal over 0.7, or grounded), the floor's normal counts from the first
tick. Standing still on it after: 0 m crept in 2 s. The movement, physics,
jump, ladder, seat, parachute and bot suites pass unchanged.

## The weapon in hand trails the view

"When moving fast there should be some delay in the gun and hand model...
easing and latency from the mouse movements and the gun moving to catch it,
can be subtle". The view and the aim turn with the mouse exactly as before:
rounds leave from the barrel's true place and go where the crosshair is, so
nothing about hitting changes. Only the drawing of the arms and the weapon
trails: the near pass (`viewer/hand-weapon.js`) is drawn by a camera turned by
the weapon's own offset from the view (`viewer/viewmodel-sway.js`, `SWAY`).
The rig itself is not moved, so a shot's origin and the muzzle flash's attach
read the barrel where it is; the flash is drawn by the same pass and trails
with the gun. Limiting how fast the view itself may turn (true turn inertia)
would change the game (slower flicks, a feel of input lag) and is not done.
`?sway=0` turns it off.

The first cut eased a copy of the view after it (first order: its speed
jumped the moment the turn did) and held it to 5 deg with a hard stop, against
which a fast turn pinned it: "a bit too mechanical and clunky... if you move
fast back and forth it kinda stops and starts instantly". Now:

- the weapon wants to sit behind the view by its turn rate (`lead`, 0.03 s
  of it), no further than twice the soft limit (a flick's rate would ask for
  tens of degrees);
- a critically damped spring (`hz` 2.5) carries it there: it has a place and
  a speed of its own, so it starts, stops and turns about without a step;
- what is drawn goes through a soft limit (`maxDeg` 3, a tanh), and rolls by
  0.6 of its yaw.

Measured, six frames each way three times then still: a moderate turn
(about 140 deg/s) trails 0.7 deg, changing at most 0.16 deg a frame; a
violent flick (about 900 deg/s) 1.1 deg, at most 0.3 deg a frame (the first
cut: 5 deg, and 1.15 deg in one frame); through every reversal it passes
smoothly, and it settles over about half a second.

## Stopping stops the run's bob

"When you run and stop, the running to idle animation transition last too
long, the gun bobs like it's still moving too long after you stop." The arms'
blend into a clip lasts 1 / its `morphFactor` (retail's), and idle's is 0.7: a
1.4 s blend, through all of which the run clip went on playing at a falling
weight. Out of a moving clip (`run`, `walk`, `crouchWalk`, `crawl`) into a
standing one it is now held to 0.3 s (`viewer/arms-rig.js` `STOP_FADE`); walk
to run and back keep their own. Measured after 1.5 s of running: the run's
weight 0.53 at 85 ms, 0.25 at 170 ms, gone by 250 ms (was about 1.4 s).
`window.__armsWeights()` (with `?shots`) gives the arms' clips by weight.

## Walk to run in first person (2026-11-15)

The owner: the first-person blend between running and walking "is too slow to
switch from one another ... a more natural way to be faster".

Walk, run and crouch walk all carry `morphFactor` 0.5 in the arms' clips, the
same across all 52 first-person rigs, and the blend lasts `1 / morphFactor`,
so 2 s for every switch between them.

`arms-rig.js` `MOVE_FADE` now holds a switch between two moving clips to at
most 0.25 s, beside `STOP_FADE` (0.3 s), which already did the same for
stopping.

Starting from standing still (idle into walk) keeps its own 2 s blend, which
the owner did not ask about.

## The sights knocked out of line (2026-11-30)

The owner: "when there's explosions, or if you're running or if you're
moving your mouse fast around, the gun has latency in movements, but I also
want latency in rotation. With that I mean that the two points that align
when you aim, should be misaligned more when these things happen".

The trailing offset (`viewmodel-sway.js`) turns the drawn gun about the eye,
which swings every point of it along its own line of sight: the rear sight
and the post stayed in line however far it trailed. A second spring
(`MISALIGN`) now tips the drawn gun about a pivot 0.3 m ahead of the eye,
about at the rear sight, so the rear notch stays nearly put and the post
drifts off it. It follows the trailing offset (a fast turn, and a blast's
shake, which turns the camera) at 0.8 of it and the eye's own movement (the
run's bob, a strafe: 0.35 degrees per m/s), more slowly (3.2 Hz) than the
offset, through a soft limit of 2 degrees, so the post comes back in line
after it. Scaled by the aim (`sway.aim`, the weapon's `adsShare`), so the hip
is as it was; the aim and the rounds are untouched (it is the near pass's
camera alone, as before). `?misalign=0` turns it off.

Checked in Berlin with the StG 44 aimed: a fast flick tips it to 1.3
degrees, the ring off the rear block's middle, back in line about 0.6 s after
the turn stops; a 6 m/s strafe tips it 1.2 degrees; still, the sights are in
line as before.

**Published 2026-11-30** (Worker version 702d090f, with the ammo belt, the medic pack fix, the repainted gear textures, the sights misalignment and the aircraft smoke and contrails): 33 changed files read back from 1942reforged.com byte for byte (the bread bag after the edge cache let go of the old copy).
