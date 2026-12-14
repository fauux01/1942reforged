# First-person rifle tracers

Local mod, 2026-12-14. Not in the retail game, which draws no tracer for a
soldier's rifle at all (`combat-light`).

## The question

The player could not see where a rifle shot went from first person, so a miss
taught nothing. He wants every bolt-action and semi-automatic rifle round
drawn as a tracer he can read, to learn how far to lead a man running across
his view. Machine guns keep their every-Nth-round tracers.

## What was wrong

Every rifle round already had a tracer (`tracers.js` `TRACERS.rifle = 1`).
The player could not see it for a geometric reason. His rounds leave the eye
straight down the view axis (`fireInCameraDof`, XHIT-12). A streak on that
path is seen exactly end-on, and a flat quad seen end-on draws nothing, not
even a dot. Thickening or brightening it alone would have changed nothing.

One rifle was misclassed: the Japanese `Type5` fell through to "SMG" and lit
every second round. It is now a rifle.

## What was built

All in `viewer-4x/tracers.js`, plus one call in `map.html`
`guns.onBulletRound` and one option in `hand-fire.js` (the `?ballistics=0`
path).

- **His own streak, first person only.** `follow(muzzle)` takes the
  viewmodel muzzle reprojected into the world (`placeHandMuzzle`, the same
  point the flash and sparks use). The streak starts at the gun and closes
  onto the round's true path by `TRACERS.converge` (25 m). For the first
  frames it reads as a line from the gun out to the round.
- **Never end-on.** When the streak spans less than `ownComet` (4) widths
  across the view, `across()` lays it across the view at the round's head,
  that long, pointing the way the round moves on screen (down as it drops).
  Past the convergence it is a short bright comet that tracks the round, so
  its drop and where it went past the target are visible.
- **Thicker, longer, brighter.** At least `ownPixels` (6) CSS px wide,
  `ownLength` (30 m) long, and `ownGain` (2.5x) bright through a
  per-instance colour, so the bloom takes it. Everyone else's streaks are
  unchanged (1.6 px, 6 m, 1x).

Cost: no new object per shot. The muzzle offset is three numbers on the
streak record the page already made, and the brightness is written into a
preallocated `instanceColor` buffer each tick.

The third-person view and the bots' tracers are unchanged.

## The streak in flight (2026-12-14)

Reported: the streak looked stuck where it hit for 0.1-0.3 s, then vanished
at once. Three causes, measured frame by frame in the pane:

- **The world steps rounds at 30 Hz, the screen draws at 60.** The streak
  moved every other frame and stood still in between. Between steps its
  head now runs on at the round's speed, at most one step (`tracers.js`
  `follow`, `since`). This applies to every followed streak, the bots'
  included.
- **A fixed-size blob at the target.** A round flying straight away barely
  moves on screen, and the streak was held at 6 px whatever its distance.
  Past `ownNear` (25 m) it now narrows as 1/distance down to `minPixels`
  and dims from `ownGain` toward 1x, so it shrinks away into the distance.
- **A pop on the hit.** The head stayed at the last step, short of the
  surface, until the streak was dropped. `end(at)` now puts the head on the
  hit point, and the streak fades over `ownFade` (70 ms) there.

A 140 m shot on El Alamein after the change: the streak moved every frame
(38, 50, 65, 74, 88, 112, 121, 134, 144 m), its brightness falling from
2.5x to 1.3x, then 0.95, 0.62, 0.27 over the fade, gone at 240 ms.

## How it was checked

In the Browser pane, El Alamein, Engineer (Kar98k), with `?shots` and the
test hook `window.__roundTimeScale(k)` (new, `?shots` only), which slows the
rounds' clock so a screenshot catches the streak in flight.

- WebGL: the streak runs from the gun's side toward the cross. At range the
  drawn quad measured 4 x 16 px on a 1024x768 canvas, against 0 px before.
- WebGPU (`&renderer=webgpu`): the same quad. A temporary 30 px width showed
  it drawn with the per-instance brightness. No console errors.
- Against bright desert sand (El Alamein, WebGPU) a 4 px streak did not
  show in a screenshot; 12 px did. The shipped width was raised to 6 px and
  the gain to 2.5x. It reads against the hangar and the tank and is faint
  on open sand.

## Open

- **Additive blending washes out on bright ground.** The streak adds light,
  so on sunlit sand there is little headroom left. If it is still too faint
  there in play, the next step is a non-additive core (a normal-blended
  thin line under the additive glow), not more width.

Screenshots are in the session notes folder (`shots-tracers-crosshair`).

## Open

- The streak is honest about direction but very fast: about 8 frames to
  100 m. Holding a faint mark where a miss passed the target is a possible
  next step, not built.
