# A LAN game: two machines in one match

Status: built 2026-11-15 for the 4x tree, not committed. The owner: "let's
try to set up a local LAN game ... one test map, no bots ... I send a link to
another machine on this network and we can actually play against each other
like a normal multiplayer match".

Nothing new on the wire: this is the room server and the page's `?room=` join
from `features/netcode-play-multiplayer` (P2 to P4), run on this machine and
reached over the network.

## Running it

```bash
python3 tools/bf1942-models/lan_game.py          # port 5280, Berlin, room LAN
```

(or the `bf1942-lan` entry in `~/Claude/.claude/launch.json`). It starts:

- the room server, `server/server.mjs --viewer viewer-4x --default-level berlin`,
  on port 8797, through `server/three-hook.mjs` (resolves the bare `three` to
  the viewer's vendored copy, so no `node_modules` is needed);
- the viewer's static server, `serve_viewer.py 5280 viewer-4x --netcode 8797`,
  on every interface, passing `/netcode` (the rooms list and the WebSocket) to
  the room server, so the page and its room share one origin as the play site
  will behind HAProxy.

It prints a link for this machine and one for the other, for example
`http://192.168.10.144:5280/map.html?map=Berlin&mod=bf1942&room=LAN&name=Guest`.
Everyone with the same `room=` is in the same match; the room puts each player
on a side (first Axis, second Allied). `name=` is the name the others see.

## What had to change

| Change | Why |
|---|---|
| `serve_viewer.py --netcode PORT` | The page opens its room at its own origin (`ws://<host>/netcode`); the static server had no route for it |
| `server/three-hook.mjs` | The room server imports the viewer's sim modules, which import `three`; only the tests' temporary overlays supplied it |
| Room port 8797, not the server's default 8787 | A Claude desktop helper listens on 127.0.0.1:8787, and the pass-through reached it instead (its answer: "Proxy path is not recognized") |
| `server/room-registry.mjs`: the level matched whatever its case | The 4x menu writes `?map=Berlin`; the room server's levels are keyed by folder (`berlin`), so every join closed with `4000 bad_room` |
| `spawning.js` `preferredDeployTeam`: the room's side first (`page.roomTeam`) | A fresh join's spawn screen picked a side by tallying the level's flags, over the side the room gave: on Berlin both players came up German |

The room server imports `../viewer`, not `viewer-4x`. The wire
(`netcode.js`, `netcode-client.js`, `net-room.js`) is identical in both trees;
the other modules it imports differ only by the 4x tree's small local
additions (an aircraft flag for depot repair, the end screen's starting
tickets, static batching).

## The first real match (2026-11-15)

The two Macs met on Berlin: they saw each other move. The owner's list, and
what each was:

| What the owner saw | Cause | Fix |
|---|---|---|
| "moving is super laggy", the frame rate smooth | The 4x page walks at 3 m/s and runs at 6.5 (`stamina.js`), the room's body at retail's 2 and 6: the room corrected him back every step. The vault, the page's alone, put him where the room's body could not go | `--human-speed walk,run` on the room server (`server.mjs`, `room.mjs`: a human's body takes the page's speeds), on in `lan_game.py`; the vault off in a room (`local-player.js` `IN_ROOM`) |
| "we can't kill each other" | A hand round's hit on another player was never built (the netcode README's open item: "a rifle still hurts no other player in a room"): the round tested only bots | `hand-fire.js` tests the other players as drawn (`netcode-render.js` `roundTargets`, their rigs' hit capsules), prices the hit as a bot's and reports it (`net-room.js` `reportPlayerHit`); the room takes it off his armour with friendly fire (`room-hits.mjs`, `hit.slot`), and the death decree names the shooter |
| "we don't see classes ... holding machine guns but it doesn't show" | The room took each player's kit at his spawn and passed it on to nobody, so a remote held the placeholder pistol; and the page's kit is a class name (`medic`), the kit files' a template (`Rus_Medic`) | The kit on the `spawn` row and HELLO's slots (`room-control.mjs`, `room.mjs`), into the page's roster (`netcode-client.js`), resolved by the level's loadout for his side (`net-room.js` `kitTemplate`) |
| "looking up looks crazy" | The remote's whole body was pitched by his look (a room's pitch is the view's, not the body's) | A room's remote stands on his yaw; 0.7 of his look bends the spine (`netcode-render.js`) |
| "pressing tab on his computer shows that he's alone" | The `join` row named no side, so the first player's page filed the second on side 0 | The `join` row carries the side (`room-registry.mjs`), the roster takes it |
| "I captured one of his flags and it doesn't register on his computer" | Not reproduced: the page's own capture stands down in a room, so a capture is the room's row to both. Likely the same side-0 roster | To check in the next match |

Checked in two test pages on a second copy (ports 5290 / 8798, room TEST):
each page had the other on the right side with his kit; the German assault
was drawn holding the StG 44; a 200-point hit sent through the new path
killed the other (`killed`, "Alpha killed Bravo", his page dead, the room's
row `alive: false`); the remote offered 8 hit capsules to a round. Movement,
the page against the room's corrections, sampled over a walk and a run
(throttled background pages, so noisy): with the room at retail's speeds the
walk's corrections were up to 1.55 m (median 0.39 m) and the run's median
0.49 m; with `--human-speed`, up to 0.64 m (median 0.39 m) and 0.28 m, no
hard corrections. Not checked: a real round fired at a real player (the
aiming between two pages), the feel on the two Macs.

## The second match (2026-11-15)

Walking was smooth; the owner's next list:

| What the owner saw | Cause | Fix |
|---|---|---|
| "mouse movements are still super weird, overshoots, lags at random places", walking smooth | A room's reconciler pulled the page's facing NOW a quarter of the way to the room's acknowledged facing, a few ticks old; a turning mouse is always ahead of it, so every correction dragged the turn back | A room's facing is measured against the page's own facing at the acknowledged tick (`createReconciler({ facing: 'acked', yawShare: 0.3 })`, `net-room.js`; `?facing=share` keeps the old law). Not provable in the throttled test pages, where the room keeps up with the page: there the old law corrected almost nothing (median 0°) and the new one median 0.36° a check, of which 30 % is applied |
| "when I look up, the other screen register that as leaning to one of the sides" | `bone.parent.getWorldQuaternion(q.invert())` inverted before the read, so the spine bend's axes were turned the wrong way into the bone's frame | `getWorldQuaternion(q).invert()` (`netcode-render.js`). Measured: a 40.5 degree look up moved the remote's head 26 cm back of his pelvis and 2 cm sideways |
| "we can't kill each other" (after the first fix) | The 4x page flies its rounds (ballistics), and a flown round meets soldiers through `guns.bodyCast`, which tests only the page's own world; the first fix was on the hitscan path, which the 4x page never takes | `roundBodyCast` (`vehicle-hits.js`) meets the room's other players by their drawn capsules too (`remoteSlot`), the impact record carries it (`round-impact.js`), and `reportImpact` sends it to the room as a player hit (`net-room.js`); the crosshair's hit mark and the soft-hit sound with it. Measured: a line through the remote's chest met slot 2's spine (material 41), through his head his head (40), 3 m wide nobody |
| "switching weapons don't register on the other screen" | The room knew no hand weapon | `held` action and row (`room-control.mjs` `onHeld`, HELLO's slots), the roster's `held`, the remote drawn holding it. Measured: Alpha's switch to the Walther drew him on Bravo's page as `GermanSoldier_holding_WalterP38` |
| "when firing we can't see each other shoot" | The room relayed no hand round (only the reload) | `handShot` action, `handRound` row (`onHandShot`, at most one every 40 ms): the other pages play the report, his figure's fire and the flash and round on his line (`roomHandRound`). A knife's swing is left out (its stab is its own row). Measured: six StG 44 rounds fired, sent, relayed and drawn on the other page, none skipped |

## The third match (2026-11-15)

"We can capture each other bases, kill each other." The owner's next list:

| What the owner saw | Cause | Fix |
|---|---|---|
| "When I switch slots in my inventory, the guest see me dissapear and reappear" | A change of weapon dropped the remote's figure and built another, nothing drawn while it loaded | `netcode-render.js` `reequip`: the new grip's rig is loaded behind the old one, which keeps moving until it is swapped in |
| "animations are basic, instant states of lying down and standing up, walking or still" | The page's `switchFamily` blends only into and out of the water; every other change of family was a cut | `blendFamily`: a gait change over 0.18 s, crouching over 0.25 s, lying down or getting up over 0.45 s; the water and a blast's flight keep their own law |
| "no strafing animation" | The figures carry forward gaits only, so a strafing man walked forwards while sliding | `legTurn`: his legs turn toward his travel, up to 70 degrees, his chest back onto his aim (`twistTorso` adds `legDeg`); backing up (more than 112 degrees off his facing) the gait plays in reverse |
| "vehicles is all buggy, there's duplicates copies of the same vehicle when viewing from the guest computer ... ends up on two different places" | The page's own copy of a hull another player drove stood beside the replica: the join's pose sync and the pads' visibility pass put it back up every frame, which `remoteHeld` (the stand-down) prevented on a sidecar page only | `remoteHeld` in rooms too (`net-room.js`): the page's copy stands down while another player drives it, and back up where the room left it. Measured: Bravo's page drew the driven Hanomag once (the replica), its own copy hidden |
| "the muzzle flash stays where it was emitted until I fire again" (the guest's screen) | Not reproduced: in two test pages every flash of a remote's rounds went out (nothing of the gun's copy lit after a second, the effect runs over) | Open: the guest runs Safari at 20 fps; a screenshot of it would say which piece stays |

Still open: the replica of a driven hull has no collision on the other
pages (the page's own copy, which has, stands down), so a man walks through a
hull another player drives.

## Checked (2026-11-15)

Two pages in the in-app browser, both through `http://192.168.10.144:5280`:
the room list showed room LAN on berlin with 2 players; Host was given Axis
and spawned German with the StG 44, Guest was given Allied and spawned Soviet
with the DP; each page drew the other player's soldier (`__remotes`, visible,
the right side). A WebSocket through the pass-through opened from the shell
too. Pause (P) is already off in a room (`gamePause` `allowed`).

Not checked: a second machine (the firewall: the first time another machine
connects, macOS may ask whether Python may accept incoming connections, and
only the owner can allow it), shooting each other (the P3 damage authority is
the netcode feature's own, untested here), vehicles, a round's end.

## Hearing the other player, and a server that survives a drop (2026-11-17)

The owner: "I can't hear the other one shoot ... I wanna hear all their
noises, vocal commands, foot steps, switching slots in your inventory".

| What | Cause | Fix |
|---|---|---|
| The whole LAN game exits now and then | A player whose connection dropped (a closed tab, a reload, the network) still had writes in flight; the socket's EPIPE was an unhandled `error` event and took the room server, and every other player in it, down. Seen twice in testing, when a test client left mid-stream | `server/websocket.mjs` `SocketPeer`: an `error` handler closes the peer, and `send`/`close` skip a destroyed socket. Checked: a client leaving mid-stream now leaves the room up |
| A remote's first round after a switch silent | `WorldFire.play` drops a weapon's round until its samples are decoded; a remote's gun was decoded on its first round | The remote's held weapon is decoded when it is first seen and whenever it changes (`net-room.js` `remoteSounds`) |
| No footsteps from the other player | Only bots and the player had a gait clock | `remoteSounds` runs the bots' own (`page-audio.js` `botFootstepTick`) off his drawn, interpolated place, each frame |
| No sound when he changes weapon | The `selectItem` patch played for the player's own changes only | `page-audio.js` `playWorldSelectItem`: the same patch, at him, within 30 m |

His rounds' reports were already relayed and played (`roomHandRound`):
checked with a scripted second player (node, the page's own
`netcode-client.js`) firing 59 StG 44 rounds into room `LANT`; the Host page's
`WorldFire` took them all but the first of each weapon. Radio calls already
play their voice: team radio to his own side, shouts within range, as in
retail (`comms.js` `receive`). `__net()` now counts `remoteSwitches` and
`remoteSteps`, and `__remotePlayer(slot)` gives a remote's state (`?shots`).

Checked on 5280 (`room=LANT`, Host in the in-app browser, the scripted player
switching between the StG 44 and the Colt every 2 s and walking): 10 switches
heard, footsteps played, the Colt's report decoded before its first round.
Not checked: the sound on the two Macs (the test page is muted), a real
second player's footsteps at a run.

Notes for the next match:
- This machine's LAN address is now 192.168.10.194 (it was .144): the link is
  `http://192.168.10.194:5280/map.html?map=Berlin&mod=bf1942&room=LAN&name=Guest`.
- A room code needs 3 to 24 letters, digits, `_` or `-`; a shorter one is
  refused (`bad_room`), and the page says "can't reach the room server".
- The in-app browser cannot open the room's WebSocket at `localhost`; use the
  LAN address there.

## A hull another player drives blocks (2026-11-17)

The owner: "can't walk through enemy vehicles". The page's own copy of a hull
another player drives is off the field (`remoteHeld`, the pads' visibility
pass), collision and all, and the replica drawn in its place had none.

- `hull-bodies.js` `followRemoteHull`: the copy's triangles are answered where
  the replica is, each frame (`setMovedOwner`, the room's interpolated pose
  times the frame the triangles were indexed in), while the copy itself stays
  hidden. `releaseRemoteHull` puts them back on the copy's own node as he
  leaves; `placeAtServerPose` then stands the copy where the server has it.
- `net-room.js` drives it for every hull in `remoteHeld` (rooms only, not a
  sidecar's server entities). `__net()` counts `remoteHullFrames`.
- Checked on 5280 (room `LANV`): a scripted driver (node) took Berlin's
  Panzer IV and drove it 25 m. On the Host page, rays across it from both
  sides met the Panzer's own triangles (owner 335) 2.8 m apart where the
  replica stood, and nothing where the copy had stood. Not checked: a man
  walking into it (a room puts a teleported man back, so the test could not
  stand Host beside it), and rounds against it (they meet the same
  triangles now; the room still bills the damage).

## The room runs the pages' own game; getting out of a hull (2026-11-17)

The owner, after a match: stuck inside a hull for seconds after getting out,
jumping about inside buildings, an invisible wall where a tank had stood,
enemy hulls you could half walk into, hulls sunk into the road, and a remote's
last muzzle flash hanging in the air. And: "why is there separate code for
LAN? isn't it the exact same models and everything as in singleplayer?"

It is the same models and the same game code on the pages. What a room adds
is a server that owns the truth (the netcode feature): it runs its own copy
of the world, each page predicts its own man and is corrected to the server's,
and the other players are drawn from its snapshots. Everywhere the server's
copy of the game differs from the page's, a correction shows.

| What | Cause | Fix |
|---|---|---|
| The room ran a different game from the pages | The server's modules import the sim (`world.js`, the soldier, the hulls' physics, the collider, seats: about 40 modules) from `../viewer`, the old tree. `--viewer viewer-4x` only chose the data a room loads. So the room simulated the old tree's game against the 4x pages, whose movement, collision and hulls have moved on | `server/three-hook.mjs`: `SIM_TREE=<tree>` answers every import that resolves into `viewer/` with the same file of that tree (where it has one), and `three` with its copy. `lan_game.py` sets it to the served tree; `--old-sim` keeps the old. Checked: `viewer/world.js` resolves to `viewer-4x/world.js`, and a room on it loads all 20 levels and runs |
| Stuck inside a hull after getting out | The room's exit worked out the hatch's point and returned the hull's origin (`level-instance.mjs` `exitPoseOf`), so the room stood him in the middle of the hull while his page stood him at the hatch; his page's collision for the hull held him until the corrections dragged him out | The exit point is returned, and a nested seat's is in its own node's frame, as the page's (`vehicle-entry.js` `exitPoseManned`). Measured with a scripted player getting out of Berlin's Panzer IV: 0.02 m from the hull's centre before, about 2 m (the hatch) after |

Not changed, and why:
- **Hulls sunk into the road:** not reproduced. Berlin's parked hulls stand at
  the same height in a room as in singleplayer (T-34 39.30, Panzer IV 39.18),
  and a Panzer driven by a scripted player stayed at 39.181 on both the old
  and the 4x sim. The room running the 4x hull physics now may be what it
  was; if it is still there, which hull, and whether it had been driven,
  would say.
- **The remote's muzzle flash staying:** not reproduced, again: after a
  scripted player's StG 44 and K98 sniper rounds, nothing of his gun stayed lit
  on the other page, every effect run ended and no light stayed on. The test
  page is a hidden browser pane at a few frames a second; a screenshot from
  the machine that sees it would say which object it is.
- **Jumping about inside buildings, half walking into enemy hulls, the wall
  at a tank's spawn:** expected to be the server's old collision and movement
  against the page's; the room now runs the page's. Not checked by walking.

## Turrets, cannon rounds, the spawn's ghost, stairs (2026-11-17)

The owner's next match: shaking when standing still on stairs, the invisible
hull still at a tank's spawn, a remote's turret never turning, his cannon
rounds never seen. And: "why not just copy what the OG game did with
LAN/multiplayer?" The original game's netcode is inside BF1942.exe, not
source; the sidecar mode (`features/udp-sidecar`) talks to a real BF1942
server, and the room is the browser's own server. These fixes send what the
original sends for a hull (its turning parts, its rounds).

| What | Cause | Fix |
|---|---|---|
| Shaking standing still on stairs | Every acknowledgement closed a quarter of any position error, however small; on stairs the page and the room settled centimetres apart and each nudge put him on another step's height | `netcode-reconcile.js` `deadband`: a horizontal error under it is left alone. Rooms use 0.15 m (`?deadband=` moves it, 0 is the old law) |
| The hull's ghost at its spawn | While another player drove a hull this page's copy was off the field (its triangles switched off in the index). Shown again, the pads' visibility pass switched them back on: in the index proper, where they were BAKED, the spawn, on top of the moved record that answers for the hull where it stands | `hull-bodies.js`: not while the owner has a moved record (`collider.moved`). Measured on Host with a scripted driver: rays through the empty spawn met the hull at 1715.1 before, nothing there after, and the hull where it stands (1726.1) |
| A remote's turret never turns | The room's own drive model aims nothing, and a room's snapshot carries no hull joints | `hullJoints` action and row (`room-control.mjs`, ten a second at most, only from a player in that hull): the page in a hull sends each part whose own rotation left the pose it had when he got in (meshes and wheel-like names left out, turret and guns first), relative to the hull; the client keeps the newest per hull (`netcode-client.js`) and the replica draws it (`applyJoints`, the sidecar's law). Measured: a scripted gunner's 90 degree traverse drew the Panzer IV's tower 90 degrees off its hull on Host's page; Host's own turned T-34-85 tower reached a listener as `T34-85Tower` and `T34-85GunBase` |
| A remote's cannon rounds never seen | Only hand rounds were relayed | `hullShot` action, `hullRound` row: the page's hull gun groups (`map.html` `chainOnShot`, `net-room.js` `tellHullShot`) send the gun's node name and its muzzle line; the other pages fire that gun group on the replica (`guns.collect` on it once, drawn and never billed) and play its report (`roomHullRound`). Measured: three of a scripted gunner's rounds drawn on Host; Host's own T-34-85 round reached a listener as a `hullRound` from `T34-85GunBarrel` |

Also on the server: a released hull is parked at its node pose with its
wheels' state, as the page parks it, and the parked bodies' ground knows the
decks (`level-instance.mjs`, `level-data.mjs`). The server's parked hull still
settles about 0.3 m under the page's on Berlin's road (38.89 against 39.17):
open. The page's own copy of a parked hull settles at its own height, so
this shows only where a hull is drawn at the server's pose.

Not checked: a bazooka round on another screen (a hand round, relayed as
`handRound` like any other); turrets and rounds on the two Macs; the
stairs by walking.

Frame rate: the owner's screenshots run at about 2000 px wide on a retina
screen with the GPU at 33 ms a frame, and the pacer then holds 40 (a third of
120 Hz). The test pages here run in an 800 px pane. VIDEO's RENDER SCALE
(50/75/100/125/150 % of the screen's pixel ratio) is the knob.
