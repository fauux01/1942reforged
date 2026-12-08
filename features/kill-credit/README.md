# Kill credit for deaths nobody dealt (2026-11-23, not published)

The owner: a plane shot until burning and out of control should credit the kill instead of the bot simply dying; likewise for an enemy who falls from a ladder or ledge after being damaged; credit within 10 to 20 seconds.

Local mod, not retail. The engine scores a hull that burns down, crashes or
sinks with nobody behind the lethal damage as `is no more` for each crewman
(`vehicle-damage.js` `killedBy`, ledger AI-76), and a fall the same.

## What it does

`vehicle-damage.js` `KILL_CREDIT = { on: true, seconds: 15 }`.

- **A hull** (`DamageableVehicle`): every hit with a player behind it stamps
  `lastHitPlayer`, the time since (`sinceHit`, advanced by `update`) and the
  weapon. A death with no attacker (the burn tier's bleed, water, rolled over,
  a crash's damage with none named) within 15 s of that hit sets `killedBy`
  and `killedWith` to it, so the crew's deaths are his kills with that
  weapon's stamp (`bot-referee.js` `vehicleTick` reads them).
- **A bot on foot** (`bot-referee.js` `damageLanded`): the last hit another
  player gave him (`lastHitOn`, per referee); a death with no attacker (a
  fall, the wire) within 15 s is that player's kill, with that hit's weapon,
  and counts as an enemy kill for the doctrines rather than 'world'.

`KILL_CREDIT.on = false` (from the console) is the engine's `is no more`.

## Checked

- In game (Caen, `?aiworker=0`): a bot wounded by the player with the K98 and
  then killed by a fall 2 s later printed `Player [K 98] Donald Graham`; an
  unwounded bot's fall still printed `Bernard Cote is no more`.
- Node, `DamageableVehicle`: shot into the fire tier, burned down 4.5 s later:
  credited with the weapon; a crash 3 s after a hit: credited; 20 s after:
  not.

## Not done

- The human player's own death (a bot shoots him, he falls) goes through the
  page's soldier Armor, not the referee: not credited to the bot.
- In a multiplayer room the server scores; untouched.
