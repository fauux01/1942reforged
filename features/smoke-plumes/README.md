# Smoke plumes (local mod)

Buildings burning over the city, their black smoke standing high over the
rooftops: the owner asked for "larger plumes of smoke from larger fires in
various buildings in the map, buildings you can't enter... pretty high...
vary in strength/diameter... processing friendly... Black smoke." Code:
`viewer/smoke-plumes.js`, wired in `viewer/map.html` (`smokePlumes`).

## Where

Once a level, a grid (12 m) over the control points' box and 320 m round it
is cast down at with the level's collider; a roof is a solid static's top at
least 8 m over the terrain under it, its face within 45 deg of up (a ray that
stops on a building from above stops on a shell, not on a room: most of
Berlin's enterable houses carry no roof in their collision,
features/battle-audio). 10..13 of them, at least 55 m apart, chosen at random.
The statics stream in after the level's name and its control points, so an
empty search is tried again every second for a minute (the first cut took the
first empty search as a level with no roofs).

Play test 2 ("more locations"): Berlin has only 44..49 colliding roofs in the
whole search, whatever its margin (200 m or 320 m), and 10..13 of them 55..75 m
apart; the first cut (6..8 at 110 m) burned five. So beyond the roofs, the
**skyline**: 6..9 more columns in a ring 260..400 m from the control points'
centre, at least 60 m apart, their foot 14 m over the terrain among the houses
out of bounds, flames left out (nobody sees them): what a burning city mostly
looks like from its streets is smoke over the rooftops. Measured: 11 roofs and
9 skyline columns, 889 puffs, 91 flames, still two draws.

On every level the post chain grades `urban` (Berlin, Stalingrad, Kharkov...);
`?plumes=0` turns it off, `?plumes=1` runs it anywhere.

## A plume

By its strength s, 0.2..1 (most middling, a few great):

| | |
|---|---|
| height | 90..260 m (and 0.85..1.1 of that) |
| radius | 3..8 m at the roof, 16..46 m at the top |
| rise | 4.5..9 m/s |
| puffs | 26..60, opacity 0.45..0.75 |
| flames | 4..12 at the roof, 2..6.5 m, flickering |

Each puff loops up its column on its own phase: in at the roof, a long body,
thinning out over the top 45 %; wider as it climbs, a little off the axis and
turning; black at the fire (0.05..0.22 of the haze's tone, halved), greyer as
it thins; leaned by the level's wind (ambient-particles.js), the more the
higher it has climbed, with a slow billow. The level's haze is on them at 55 %
(as the bombers' 45 %), so a column a few hundred metres off stays a dark
shape. The flames are additive, past 1 so the bloom takes them.

## Cost

Nothing per frame on the CPU but a handful of uniforms: every puff and flame
is an instance whose place is worked out in the vertex shader from the time.
All the plumes are one draw (889 puffs on Berlin) and their flames another
(91). The roofs are found once a level (a few thousand downward casts).

`window.__plumes()` (with `?shots`) lists the roofs and skyline columns,
their strengths and the counts.
