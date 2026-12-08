# Ragdoll deaths (local mod)

Retail BF1942 plays a canned death animation. On the play page a bot that
dies near the camera falls as a ragdoll instead (`viewer/ragdoll.js`, wired
in `viewer/bot-visuals.js` `killBot`).

| part | what |
|---|---|
| body | 15 Verlet joints on the 3ds Max biped (Bip01): pelvis, chest, head, both shoulders, elbows, hands, hips, knees, feet. Sticks hold the bones' lengths, braces hold the torso's shape, and minimum-distance sticks keep knees and elbows from folding through the body |
| start | joints take the pose at the moment of death, the body's velocity, and a push from the last hit (`armor.lastHit`, `hitPush`) |
| world | each joint casts down for the floor (streets, floors, roofs) and sweeps its step against walls through the level's collider, with friction |
| skeleton | each limb bone turns from its pose at the blow by its segment's rotation since; the pelvis and spine turn by the torso frame's rotation; the pelvis and the spine root are placed off the pelvis joint; hands, feet and fingers ride along |
| budget | at most `RAGDOLL.max` (12) simulate at once, only within `RAGDOLL.range` (80 m) of the camera. A body goes to sleep once no joint has moved `stillMove` over `sleep` s, or after `maxSeconds` (6 s), and then costs nothing |
| fallback | seated deaths, far deaths, deaths past the budget, and clip families that are not falls (anything outside `RAGDOLL_FAMILIES`) play the retail death clip as before |

`?ragdoll=0` turns the feature off. `window.__ragdolls()` (test hooks) returns
how many were made and skipped, plus the joints of the recent bodies.

Measured (Berlin, 48 bots, with range raised to 2000 m to force many): every
body settles and sleeps in 1.5..4 s; the head bone lies within 0.15 m of its
joint and the knees within 0.01 m; no skinned vertex is farther than 1.2 m
from the pelvis joint (a body lying flat).

## Play test 1: stretched bodies

Every ragdoll stretched: the hips fell, the chest and head stayed standing
where the man died. The half-body rig hangs the spine from its own
`Spine_Root` under `Bip01`, not under the pelvis, so placing the pelvis alone
moved the legs only. Any driven bone no other driven bone carries is now
placed off the pelvis joint (its offset at the blow, turned with the hips),
and each driven bone's matrix is set whole under its parent's (the rest
frame turned), not a quaternion read out of it. The bones are handed back to
position, quaternion and scale when the corpse goes.

The first cut slept a body only when every joint's step speed fell under
0.3 m/s, which the joints on the ground (jittering a step under the sticks)
never did: every body ran to `maxSeconds`, creeping. A body now sleeps once
no joint has moved `stillMove` (6 cm) over a `sleep` (0.5 s) window.

## Play test 2: the prone stood up

A man shot lying stood up before he fell. The ragdoll stopped the mixer's
actions, and three's `AnimationMixer` puts every bone an action drove back to
its original state when the action stops (`_deactivateAction` ->
`restoreOriginalState`): the standing pose. The mixer is now simply no
longer stepped; the corpse's disposal still stops it.

Ragdolls can lose parts (`cut`, `CUTS`): see `features/gore`.

`window.__ragdolls()` also gives each body's `reach`, the farthest skinned
vertex from its pelvis joint: over about 1.3 m the skin is stretched.

Ragdolls are local to the page and are not sent over the network or written
into replays.

## Play test 3: bodies folded through themselves (2026-11-13)

The owner: "when you shoot yourself you completely collapse on yourself, so
it's kinda ignoring bone rotation restrictions and max bends". The sticks
held only lengths: a man who dropped where he stood (SUICIDE, measured on El
Alamein) folded both thighs up through his chest (hip flexion 154 and 177
degrees) and bent a knee backwards. `ragdoll.js` now keeps joint limits
(`LIMITS`, `limitJoints`) each solver iteration after the sticks: knees and
elbows are hinges that bend one way to 150 degrees (hinge axis from the bend
at the blow, carried with the upper segment's swing in the torso's frame);
a hip is an elliptical cone around the torso's down (125 front, 25 back, 50
out, 25 in); a shoulder a 115 degree cone around forward, outward and a
little down. Which way the body faces comes from the toes (or, on a rig
without toes, the knees). A pose held at the blow widens its limit, so
nothing snaps. The torso and head stay braced rigid, so the spine and neck
need no limit. `RAGDOLL.jointLimits = false` turns it off for a comparison.

Measured after: the same death buckles the knees forward and drops the
pelvis nearly straight down (0.2..0.3 m of drift before it lies), hips under
50 degrees, knees bent the right way, elbows under 150.
