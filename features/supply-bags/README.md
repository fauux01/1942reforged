# Supply bags

Status: built and checked in the pane on Berlin (2026-12-14). Not checked: a RESUPPLY or HEAL ASSIST point paid in play (the hooks are unit-tested), the restock at a map depot in play, third person, LAN rooms (bags are off there).

Asked for on 2026-12-14: throwable medic and ammo kits as Battlefield 2 had them, with rules that keep them from being overpowered (a timer, a finite supply that many users drain faster), a carry limit, restocking at the map's own boxes, bots that drop them, and points for the soldier whose bag helped someone. The medic keeps his medkit in hand and throws the new medic bag; the ammo bag is the engineer's. This is not retail BF1942 behaviour.

The models are the owner's `medic_bag.glb` and `ammo_bag.glb` (Blender), copied to `tools/bf1942-models/weapon-models/` and served as `viewer-4x/models/MedicBag.glb` and `AmmoBag.glb`. They are original models made for this game, credited to 1942 Reforged on the Credits page (`ui/credits-modern.js`).

## How it plays

- **Throw:** with the MedPack in hand the right button throws a medic bag; with the wrench, an ammo bag. The left button heals and repairs as before. The HUD shows `MEDIC BAGS n [RMB THROW]` (or `AMMO BAGS`) while the pack is up.
- **Flight:** 9 m/s along the view, lifted a little, under the game's gravity. It stops on the first surface below it (the level's collider, then the terrain) and slides off walls.
- **On the ground** it is a supply depot of the thrower's side only, 2.5 m reach, on the depots' 0.5 s cycle:
  - Medic bag: 6 HP a second to each wounded man (a medical locker gives 4; a soldier has 30), from a pool of 60 HP, two full heals.
  - Ammo bag: the maps' ammo box rows, from a pool of 12 gives (one man taking anything in one cycle is one give, about a magazine).
  - Every man in reach draws on the same pool, so a crowd empties it faster. A man who needs nothing takes nothing.
  - It goes when the pool is empty or after 45 s.
- **Carrying:** two of each kind, all back at each spawn or kit change. At most two of one man's bags lie at once (a third throw takes the oldest), and 1.5 s between throws.
- **Restock:** one bag back every 15 s standing at a map depot: an ammo box for ammo bags, a medical locker (any depot that heals) for medic bags. A thrown bag restocks nothing.
- **Points** (`match-bonus.js`): a medic bag's heals count as the thrower's own toward HEAL ASSIST (one point for a full heal he gave at least a quarter of). An ammo bag pays RESUPPLY, 1 point, once for each other man of his side it rearms. The thrower can use his own bag and earns nothing from it.
- **Bots:** every half second a medic or engineer bot with a bag checks for a man of his side within 10 m who needs it (a medic: below 60 % health; an engineer: a bot with half his spare magazines or fewer), and lobs a bag to land a metre short of him, at most once every 20 s and not while one of his bags already lies within 10 m. Bots looking for ammo walk to bags as to any depot (`soldier-brain.js` `nearestDepot`).

All the numbers are in `SUPPLY_BAGS` (`supply-bags.js`) and `BOT_BAGS` (`supply-bags-page.js`). `?bags=0` turns the bags off.

## The pieces

- `supply-bags.js`: the rules, no three.js. `SupplyBag` extends `SupplyDepot` with the pool, the life and the points hooks; `BagCarry` keeps the counts and the restock. `tests/test_supply_bags.py` runs them under node.
- `supply-bags-page.js`: the models, the throw, the flight, the HUD count, the spawn and restock checks, the bots.
- `world-fields.js`: each supply target carries its player id, for the points. `hand-weapon.js`: the player's `refillAmmo` says whether he took anything, as the bots' did.
- `page-input.js` `footAltPress`: the right button asks `throwSupplyBag` before any zoom or stab.
- `map.html`: wiring, the world-tick call, a clear on round restart, and `?shots` hooks `__supplyBags()` and `__throwBag(aim)`.

## Checked (Berlin, `&mute=1`)

- Medic: the class carries two medic bags; a thrown bag lands on the floor (and on a stair step thrown at the stairs); thrown at his feet with 20 of 30 HP it healed him to full in under 2 s, the pool dropping by exactly the 10 HP; standing on it at full health cost nothing.
- Engineer: two ammo bags; with the K98 at 3 spare clips a bag at his feet gave the fourth back and its pool went from 12 to 11.
- With 16 bots: 4 engineers and 3 medics on the bots' side carried bags, and bots threw 8 bags in about a minute. Most expired unused because the man had moved on.

## Open

- The class screen's item list does not mention the bags.
- Bots read only bots' pouches when deciding to throw ammo, never the human's.
- A bag never bounces and is not affected by water.
- A lying bag does not ride a vehicle it landed on. Every 0.25 s it looks for support within 15 cm below (the terrain, or anything the collider holds, vehicle hulls included). With none, it falls again from where it lay (2026-12-15: an ammo bag left floating over a Berlin street after the vehicle it was thrown onto drove off). Checked on Berlin: a bag on a Hanomag's roof at 40.34 m dropped to the street at 38.40 m once the Hanomag was moved away.
- A kit picked up off a corpse fills the bags again.
