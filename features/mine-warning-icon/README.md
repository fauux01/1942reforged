# Mine warning icon

**Status:** built 2026-11-21 in the viewer (`viewer-4x/mine-warning.js`),
not published. The page's own rule; what sets the HUD variable in retail was
not read.

## Why

The owner found `icon_mine.png` in the game files: "wasn't there originally
a feature where this icon would appear when close to an enemy mine? ...
should be on the anti personel mine of the scout class too?"

Retail's HUD has the slot. `hud-layout.json` carries `ShowMineIcon`, which
draws `icon_mine` beside the heal and repair icons: at (720, 302) in the
800 x 600 space, or at (640, 302) when `ShowHealIcon` is up too. The page
never set the variable, so the icon never showed.

The AT landmine's projectile (`Objects/HandWeapons/Landmine`) declares
`addToProjectileList 1` and `projectileType 1`; in vanilla, Road to Rome and
Secret Weapons only `LandmineProjectile` does. bf42plus calls that list
"projectiles which need a mine warning icon" (round-replay-capture section
13). The string `ShowMineIcon` sits at 0xc6b198 in the client and is
registered in a function at 0x96a3d0, reached from what looks like a vtable
at file offset 0x7fc138. The code that sets it per frame was not read.

## The rule

The owner chose it from three: **the icon is up while the player, on foot or
in a vehicle, is within 10 m of a live mine laid by their own side**,
themselves included. An AT mine goes off under any vehicle and the scouts'
bounding mine (`bounding-mine.js`) under any soldier, a teammate's as readily
as an enemy's, so the icon is what keeps a player off their own side's
mines. Enemy mines stay hidden.

A mine is a live round whose weapon is named `landmine`, or one carrying the
bounding mine's `proximity`. Its side is its firer's (`vehicles.playerTeam`).
`?minewarning=0` turns it off.

## Where

- `viewer-4x/mine-warning.js`: `MINE_WARNING` (radius, names) and
  `createMineWarning`, ticked once a frame from `map.html` after the entry
  prompt. It writes `hudBridge.vars.ShowMineIcon`, the path `ShowHealIcon`
  already takes, so the retail layout and the modern HUD draw the icon
  without changes.
- `?shots` hooks: `__mineWarning()` (`{ near, mines }`) and
  `__mineWarningTick(mines)`, which counts stand-ins
  `{ weapon, firer, at: [x, y, z], bounding }` beside the live rounds.

## How it was checked

El Alamein, `?shots`, with stand-in mines:

| Case | Icon |
|---|---|
| Own landmine 4 m away | on |
| Own landmine 40 m away | off |
| Own bounding mine 6 m away | on |
| Enemy bot's landmine 3 m away | off |
| Teammate bot's landmine | on |

Not checked: the icon drawn on screen (the next frame's tick clears a
stand-in's value before a screenshot), and the icon group showing while
seated in a vehicle. It uses the same variable path as `ShowHealIcon`.

## Open

- What retail actually keys the icon on (own side, enemy, or any mine), and
  its radius. Reading the setter behind 0x96a3d0, or a lab capture walking
  near a mine, would settle it.
- Mines over the network: a LAN room's other players' mines are counted only
  where their rounds reach the page.
