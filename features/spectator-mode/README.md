# Spectator mode (single player)

**Status:** built 2026-11-30 in the 4x tree, checked on Kursk with 16 bots
(on foot, the Stuka's pilot and rear gunner, the Bf 109's pilot). Published 2026-11-30 (see the end). Local mod, not retail: BF1942's own spectating is a dead player's
free camera.

The owner, 2026-11-30: "add spectator mode beside free cam for singleplayer,
where I can follow any bot in 3rd person and first person view, to see them
ADS, aim, run around, yk, same with bots flying, driving, sailing etc. Should
be able to cycle through all the bots in a match, maybe also select from the
leaderboard."

## How to use it

- **Start:** the deploy screen's **Spectate**, beside **Free camera** (shown
  while you have no body to return to), or click a bot's row on the hold-TAB
  board while in the free camera.
- **While following:** Left / Right (or [ / ]) the bot before or after
  (living bots, by team and name); **C** (or V) first / third person; **F**
  back to the free camera; the mouse swings the third-person camera round,
  the wheel takes it in and out. Deploying ends it.
- A panel at the top names the bot, its team and what it holds or rides.
- A followed bot that dies is watched for 3 s, then the next one alive.

## How it works (`viewer-4x/spectator.js`)

The free camera's place in the frame (`local-player.js` `frameCameras`):
while the human has no body and a bot is followed, `SPECTATOR.frame` places
the camera on that bot instead of flying it. The bots are the referee's
(`referee.bots`), their bodies the bot visuals' (`botBodies.botVisuals`), set
up in `map.html` (`initSpectator`).

- **Third person:** an orbit round the bot's head (on foot) or its hull
  (whose size sets the distance), behind its heading eased (4/s), swung by
  the free camera's own look; kept 0.5 m over the ground.
- **First person:** at the bot's eyes (the head bone, 20 cm forward and 9 cm
  up: the bone sits at the neck), looking along its yaw and pitch, the near
  plane at 4 cm so its own arms and weapon draw; its helmet (the `head` kit
  part) hidden while there. In a hull, the driver's or pilot's seat (the seat
  named as the hull, `Stuka`) looks along the hull, with its pitch and roll
  (a cockpit view); a gunner's seat (`StukaRearGunControl`) where he aims.
- The hold-TAB board's bot rows carry their id (`data-key`) and take the
  pointer only with no body to play (`html.spectating`, `html.no-body`);
  a click sends `sb-pick`.
- `?spectate=0` takes it away; `window.__spectate` (`?shots=1`) starts,
  stops, cycles, switches the view and reports.

## Not done / open

- The third-person camera does not stop at walls (it can go through a barn
  wall behind the bot).
- Bots do not raise the sights as the player does (they hold their aim
  pose), so the first-person arms are at the hip; the arms play idle, a fire
  clip at each shot and the reload, not the run or the stance clips.
- A bot's muzzle flash is not drawn in first person (the rig's emitters stay
  hidden; its rounds and their tracers are the world's as ever).
- Tanks, cars and boats were not watched in this check (no bot took one in
  the rounds run); they use the same seat rule.

## The lens (2026-11-30)

The owner: "can you get the fov to be the same as the Player? the guns seems
very stretched ... world and first person hands and weapons you are holding
might be different fov". They are: the player sees the world through his
field of view (`soldier.js` `VIEW`, the VIDEO setting, 57.3 degrees by
default) and his arms and weapon through the weapon's own first-person lens
(`set1pFov`, about 27 degrees), in a pass of their own. The spectator had
drawn the bot's third-person body from its eyes at 70 degrees.

Now the world is drawn at the player's field of view, in both views, and in
first person on foot the bot's arms and weapon are the page's own arms rig
(`viewer-4x/bot-viewmodel.js`, as the round replay's `replay-viewmodel.js`):
`<Soldier>__<Weapon>.fp.glb` for the weapon in its hands, in its side's
sleeves, playing idle, a fire clip at each of its shots and the reload while
it reloads, drawn over the frame through the weapon's lens
(`renderSpectatorViewmodel`, after the player's own pass in `map.html`). Its
third-person body is kept out of the world's pass meanwhile (its meshes on
layer 20, which the world's camera does not draw), and comes back in third
person or in a seat. Until a rig has loaded, the body shows as before.
Checked on Kursk: the scout's scoped M91, the engineers' M91, the bazooka,
the MP40, as the player's own; a pilot and a seated man keep their seat view.

**Published 2026-11-30** (Worker version b88c2246): 16 changed files read back from 1942reforged.com byte for byte.
