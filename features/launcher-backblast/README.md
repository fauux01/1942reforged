# Launcher backblast

Status: built 2026-12-14, checked in the pane on Kursk. Not committed.

Retail draws a puff behind a bazooka (`e_rocketFumeBack`) and nothing else, so a
man standing behind the tube was never touched. The ask was for a realistic
backblast: smoke and air blowing out of the back, dust off the ground (more when
firing prone), damage by how close and at what angle a man stands, and grit in
the eyes of a man too close, like a grenade nearby. All of it is an INVENTION
(no ledger row); `?backblast=0` leaves it out.

## The numbers (`backblast.js` `BACKBLAST`)

| Weapon | Killed inside | Hurt to | Cone |
|---|---|---|---|
| Panzerfaust | 3 m | 10 m | 30 deg, fading out by 54 |
| Panzerschreck | 2 m | 10 m | 30 deg, fading out by 54 |
| Bazooka | 2 m | 8 m | 30 deg, fading out by 54 |

The sources disagree. Secondary sources (wikis, a museum write-up) agree that
the Panzerfaust's jet was lethal to about 3 m behind the tube, and that 10 m
clear was the rule. 10 m was also the official instruction behind the
Panzerschreck, whose motor burns out inside the tube. No primary figure was
found for the M1/M9 bazooka, so it is the same principle on a smaller motor.
The British "PIAT" in these kits is the Bazooka template, so it blows back too,
although a real PIAT (a spring spigot) had no backblast.

Inside the kill distance a man takes 1.5 times his hit points. Past it he takes
0.9 of them, falling with a power of 1.5 to nothing at the reach, times his
share of the cone and his cover. Cover is HP-10's exposure, as for any blast:
a wall between him and the tube protects him. Friendly fire is priced as a
splash. Measured on the human (30 hit points):

- 12 m behind: nothing.
- 7 m, 21 deg off: 7.5 lost.
- 3.5 m behind: 24 lost.
- 2.5 m behind: dead.
- 4 m, 46 deg off: 7.6 lost.
- 4 m, 70 deg off: nothing.
- A bazooka, 3.4 m behind: 18 lost.

A wall within 1.5 m behind the tube's rear throws the blast back over the
firer, up to 0.6 of his hit points. Firing a real Panzerfaust with a wall 0.8 m
behind the eye took 30 to 4. That is more than the 15 the wall share gives: the
push (`throwSoldier`) seems to put him into the wall as well. Watch whether
that is too much.

## The pieces

- **`backblast.js`**: the numbers, the pure share functions (a self-check runs
  with `node backblast.js`) and the drawing. `battle-smoke.js` gained `jet` (a
  fast grey jet dragged to a stop in a few metres) and `kick` (tan dust off the
  ground 2.2 m behind the rear). The dust is full with the tube's rear under
  0.6 m (prone) and thin past 2.2 m (standing).
- **`vehicle-hits.js` `backblastDamage`**: the targets, the cone, cover,
  friendly fire, the push and the kill credit, after `hullDeathBlast`'s
  pattern. It also does the wall cast for the firer.
- **`map.html` `launcherBackblast`**: called from `guns.onFired` for every pull
  of a hand weapon, the human's and the bots'. The tube's rear is the aim ray's
  eye moved back along the tube (`back`: 0.55 to 0.9 m) and 0.1 m down. A man
  on foot in the cone gets the lens grime (`lens-grime.js`), the shake
  (`blast-shake.js`) and the suppression blur, scaled by how deep in it he is.
  So does the firer when a wall throws the blast back at him. A replayed round
  draws but bills nothing.

## Open

- Bots do not yet avoid standing behind a friendly launcher, or check behind
  them before firing.
- Not checked: a bot's own shot hurting another bot, and WebGPU (`jet` and
  `kick` reuse the puff mesh that `battle-smoke-tsl.js` draws, so it should
  hold).
- In a network match the damage runs on this page like any other local splash.
  It is not checked against the server.
