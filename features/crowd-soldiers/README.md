# Crowd soldiers

Question: can the far soldiers of a 63-bot match be drawn and posed as a GPU crowd, look the same, and stay hittable?

Yes, and it takes a late frame from about 20.3 to 19.2 ms (2026-12-22, Gavutu). That is about 3 fps, not the 60 fps it was hoped to help reach. Item 2 of [sixty-fps-rearchitecture](../sixty-fps-rearchitecture/README.md). WebGPU only; `?crowd=0` turns it off.

## How it works

- `viewer-4x/bot-crowd.js`: every far man has a place in one shared buffer that holds his last two poses. The shader blends between them. Men of one merged shape (the same kit, `bot-merge.js`) are one instanced draw.
- `viewer-4x/bot-visuals.js` (`holdPose`, `poseEvery`): a man's animation runs only when a new pose is due. His position still moves every frame.

| where he is (distance over the zoom) | posed |
|---|---|
| within the merge range (7-15 m by screen) | every frame, drawn as before |
| to 40 m | 15 times a second |
| past 40 m | 10 times a second |
| out of sight | 4 times a second |

- Men seated in vehicles past 40 m are posed 10 times a second too. They are still drawn part by part.
- Not in the crowd: a man casting a shadow from behind the camera, a replayed man, a parachutist, the dead.
- He keeps his real rig, so the hit capsules, the muzzle, the aim bend and the flinch work as before. `capsulesOf` brings a held man's bones up to date when a shot asks.
- three r169 never sends a storage buffer again after it is made, so the crowd writes to the card itself (`BOT_CROWD.renderer`, set in map.html).

## Measured

On and off in turn inside one fight, 14 rounds, about minutes 3.5 to 5.5, 1728x1000 at 2x. Mean a frame, with the standard error:

| | saves |
|---|---|
| nothing switched (control) | 0.00 ±0.32 ms |
| crowd | 1.08 ±0.22 ms (20.3 to 19.2) |

An earlier run, before the seated men were added, gave 0.95 ±0.29 ms (21.2 to 20.2; control 0.63 ±0.51, so that one is weaker).

The estimate before building was up to 6.1 ±1.5 ms, from hiding the soldiers and skipping `updateBots` whole. It was too high: skipping it whole also stopped the seated men, the corpses and the near men, which the crowd must still do.

After the change, bot visuals are about 1.1 ms of a late frame. What is left is drawing the scene (about 11 ms) and the simulation (about 5 ms), so the next real step is the drawing thread, not more work on the soldiers.

## Checked

- Look: the same men a few frames apart with the crowd on and off, day and night; and frame by frame over the change from crowd to near drawing (running, standing, kneeling). No visible difference beyond the stride moving on.
- Hits: capsules of a held man against the same man posed whole the next frame: median 6 cm and 95th percentile 29 cm, where his ordinary movement between two frames is 7 cm and 19 cm. That compares two sets of capsules. The drawn body is a blend, so it runs up to one pose interval (1/15 to 1/10 s) behind them.
- Seen with and without the crowd (one run each, 1.0 % and 0.8 % of samples), cause not found: a man's capsules more than 3 m from his position, for one frame, or drifting to 16-19 m over about five seconds.
- Scope: at 6x the men in view are posed about 13 times a second, not 10. Counted, not looked at.
- `tests/test_bot_crowd.py`: the crowd's sums against three's own skinning.
- All tool tests: the same 71 failures with and without the change. `test_effects` stops early in both, because the Kasserine Pass archive is not installed.
- `scripts/verify.sh --skip-e2e` does not finish on this machine: it runs the tests in one process, and `test_effects` ends it. The tool tests were run in parts instead.
- Not checked by eye: men seated past 40 m, who have no blend and so step at 10 Hz; the scope picture.
- Not checked: other maps, Windows, a real player's eye over a long match.
