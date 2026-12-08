# Match bonus points

The owner, 2026-11-22: "Assist points? if a kill gives you 2 points, what about 1 point for an assist kill?" and "Add achievements for extra points? 200-500-1000 m kill distance, Dogfight ace etc, Drive far in one match, Run a long time, Spotting assist points? ... Kill amount multiplier for one life? ... these are not saved for next rounds, so it's for each match. There should be a text at the top middle saying what you got points for and how many points you got."

The set below was proposed and taken as it stood ("Yes, build it").

## The rules

Retail pays a kill, a death, a capture and the flag events, and nothing else. These are on top.
- Each bonus is small next to a kill, so the flags still win rounds.
- A bonus goes on the player's own score only, never his side's TeamScore, so a TDM score limit stays retail's.
- Bots earn bonuses by the same rules.
- Nothing carries over to the next round, and nothing is paid once the round has ended.
- A team kill pays none of them.

| Bonus | When | Points |
|---|---|---|
| Assist | At least 25 % of a man's health dealt within the 10 s before his death, by someone on the killer's side who did not kill him | 1 |
| Spot assist | A man you marked with the binoculars dies while marked (15 s), and someone else killed him | 1 |
| Long shot | A kill from 200 / 500 / 1000 m (not from a plane) | 1 / 2 / 3 |
| Kill streak | The 5th, 10th and 15th kill in one life | 2 / 3 / 5 |
| Double / triple kill | A kill within 3 s of the last: the second, the third and on | 1 / 2 |
| Headshot | A kill by a round through the head | 1 |
| Revenge | Kill the man who last killed you | 1 |
| Saviour | Kill a man who hurt one of your side within the last 3 s | 1 |
| Dogfight ace | 5 planes shot down from a plane, once a match | 3 |
| Tank buster | A crewed armoured hull destroyed by a man on foot | 2 |
| Heal assist | A man of your side healed back to full, by the medic who finishes it, if he gave at least a quarter of the bar himself since it was last full | 1 |
| Repair assist | A hull repaired back to full, on the same terms | 1 |
| Driver assist | A man riding in your vehicle gets a kill | 1 |
| Bail-out kill | A kill from under a parachute | 2 |
| Bomb run | 3 men to one bomb drop (the kills within 1.5 s) | 2 |
| Road warrior | 5 km at the wheel of a ground vehicle or a boat, once a match | 1 |
| Marathon | 3 km on foot, once a match | 1 |
| Last flag | The capture that leaves your side every flag it can hold | 2 |

A hull's crew die one by one, so a hull counts once in 10 s for the ace and the tank buster. "Armoured" is spotting's armour name list (`spotting.js` `ARMOUR`). Distances are measured from where both men were the frame before.

**Heal and repair, 2026-11-22.** The owner asked whether healing a comrade or repairing someone's vehicle should be an assist ("Yes, add them"), then: "to not make too much points from repair and heal: only give them one point for a full heal or a full repair?". So the medic's and engineer's point is one per man or hull brought back to full, nothing per kill afterwards, and nothing for topping off a man a point short (a quarter of the bar is the least). It replaced the first version's point per whole bar healed across any number of men ("FIELD MEDIC", "FIELD ENGINEER").

## The line at the top middle

`points-banner.js` draws one line per award: "KILL +1", "LONG SHOT 540 m +3", "ASSIST +1".
- Each line stays 2.6 s and then fades.
- At most 5 show at once.
- A loss (a team kill) is drawn in red.
- Only your own points are shown.

The round's own awards are named as well: KILL, TEAM KILL, FLAG CAPTURED, FLAG TAKEN, FLAG RETURNED, OBJECTIVE. A kill pays 2 in every mode and level (`round-state.js` `KILL_POINTS`, the owner, 2026-11-22: "a kill should always be 2 points, an assist is fine being 1"); the level's score table said 1 in vanilla.

`?bonus=0` turns the bonuses off, and `?pointstext=0` the line.

## The code

| File | What |
|---|---|
| `viewer-4x/match-bonus.js` | The rules (`MATCH_BONUS` holds every number). `tick` reads every player's seat and place once a frame. |
| `viewer-4x/points-banner.js` | The line |
| `viewer-4x/round-state.js` | `bonus()` pays a player, and `onScore` tells the page what any award was for. Tally rows carry `bonus`. |
| `viewer-4x/spotting.js` | A mark keeps its spotter (`spotterOf`). |
| `viewer-4x/bot-referee.js` | `onDamageDealt` for every wound with an attacker, and `onHeal` with the healer |
| `viewer-4x/hand-fire.js`, `hand-weapon.js` | The medic pack names its healer, and the repair pack reports what it restored (`onRepair`). |
| `viewer-4x/map.html` | The wiring (`tickMatchBonus`). The human's own wounds are read off his hit points and `comms.lastAttack`, since a bot's round on him passes no referee. |

**Test hooks under `?shots`:**
- `__matchBonus()`: awards, points, your bonus total and the lines showing.
- `__matchBonusApi`, `__matchBonusConfig`, `__pointsBanner`.

**Not covered:** a LAN room. There the server keeps the score and the page runs no round, so nothing is paid.

## Checked

- `tests/test_match_bonus.py` (`match_bonus_harness.mjs`): every rule above, the hulls counting once, a teleport adding no distance, a team kill paying nothing, and the round paying the player and not his side.
- On El Alamein with 8 bots:
  - Three quick kills gave KILL, LONG SHOT, DOUBLE KILL and TRIPLE KILL lines.
  - A third of a man's health and then a friendly bot's kill gave ASSIST +1.
  - A round through the head gave HEADSHOT +1.
  - The fifth kill gave 5 KILL STREAK +2.
  - All of it was seen on the screen.

## Published

Version 16e282f5 on 1942reforged.com (2026-11-22, the owner: "Yes, publish"). 10 files uploaded (`match-bonus.js`, `points-banner.js`, `round-state.js`, `spotting.js`, `bot-referee.js`, `hand-fire.js`, `hand-weapon.js`, `map.html`, with `local-player.js` and `reflector-sight.js` from `features/play-fixes-2026-11-22` section 11), all read back from the live site byte for byte.

**Checked (heal assist):** a friendly bot wounded to 18 of 30 and healed back to full by the human's medic pack gave one HEAL ASSIST +1, seen on the screen.

## Published (2)

Version 80806f8c on 1942reforged.com (2026-11-22, the owner: "Yes, publish"): a kill paying 2 and the heal and repair assists, with `features/play-fixes-2026-11-22` sections 12 to 17. 11 files uploaded, all read back from the live site byte for byte.
