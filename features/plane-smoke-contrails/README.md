# Aircraft engine smoke and contrails

**Status:** built and published 2026-11-30 in the 4x tree, checked in Kursk (a Bf 109
flown at 160-380 m, damaged to its smoking tier). Local mod, not retail.

The owner, 2026-11-30: "Remake black smoke in planes, add exhaust too that is
long and streaky, like white or grey when in high altitude planes have these
contrails. But in this game we can have that for like 100m and higher high
above sea, make it gradual. I want the black smoke of a damaged airplane,
from each engine to last 10 seconds, so make it cpu friendly."

## The engines

Retail puts a damaged aircraft's engine smoke at each engine: a pair of
emitters, `em_<plane>Damage` and `em_PlaneDamage`, at the engine's offset in
the hull's armour effects (one pair on a Bf 109's nose, one per engine on a
B-17's wings, more of them at each lower tier). Those offsets are the
engines here (`vehicle-wrecks.js` `ENGINE_SMOKE`, `engineSpots`: offsets
within 1.2 m are one engine), over every tier, read from the hull's damage
record on its first tick.

## Black smoke (`smoke-ribbon.js` `PLANE_SMOKE`)

At a damage tier, an aircraft's engine puffs are not played. Each smoking
engine draws one black trail (`setEngineSmoke`) instead: the streaked ribbon
the rockets and the SW jets use (`createSmokeRibbons`), one draw an engine,
a point every 3 m, each point hanging 10 s and spreading to 8.5 m as it
ages. Retail's pair put out 30-50 one-second sprites a second an engine. A
tier that adds an engine (the B-17) keeps the trails already burning. A
tier with none, the death tier or a repaired hull ends them, and what was
laid stays out its 10 s. The fire effects (`e_*Fire`) play as before.
`?planesmoke=0` puts retail's puffs back.

## Contrails (`smoke-ribbon.js` `CONTRAIL`)

While a pilot sits in an aircraft and it is more than 100 m above the sea
(the level's water height, 0 where it has none), each engine lays a long
white-grey trail from 1.5 m behind it (`stepContrails`), each point living
14 s. Each point's opacity is its own height's share (the ribbon's new
per-point `weight`): nothing at 100 m, all of it at 260 m, eased between, so
a climbing plane draws its contrail in gradually and a diving one fades out.
It ends below 92 m, when the engine stops or the hull is wrecked. An engine
that smokes lays its black trail and no contrail (the two drew on one line,
and the white hid the black). `?contrails=0` takes them away.

## Cost

A trail is one mesh and one draw; its points are moved on the CPU each
frame (`tick`). A fighter at 100 m/s lays 33 smoke points a second (330 in a
trail at most) and 25 contrail points. The sets hold at most 24 smoke and 32
contrail trails.

## Checked

- Kursk, Bf 109 at 280-380 m: the contrail behind it in the chase view, and
  from the side a thin line kilometres long. Damaged to 35 of 100 (the 40
  tier): the contrail ends, a black trail from the nose, dense near the
  plane and spreading behind.

## Not looked at

- The B-17's four engines and the Ju 88's two (the same code, per engine).
- A level whose sea is high (the height is over the water level).

**Published 2026-11-30** (Worker version 702d090f, with the ammo belt, the medic pack fix, the repainted gear textures, the sights misalignment and the aircraft smoke and contrails): 33 changed files read back from 1942reforged.com byte for byte (the bread bag after the edge cache let go of the old copy).

**Later the same day** (the owner: "make the contrails appear sooner, at
lower altitudes but make the trail take longer to reach their full
strength"): they start 50 m over the sea (was 100), are full at 400 m (was
260) and end below 45 m (`CONTRAIL.from`, `full`, `stop`).

**Published 2026-11-30** (Worker version 1a832756): the lower start and slower build, `smoke-ribbon.js` read back byte for byte.

## Softer edges (2026-11-30)

The owner: "is it possible to reduce or remove the black smoke sharp streaks?
it kinda ruins the illusion ... Also with the bazooka tbh ... Same with the
contrails". A trail is a strip turned to face the camera; where the eye looks
along the trail (from behind the plane, down a rocket's path) it goes
edge-on, and a wide one passing close fills the view as a flat plane with hard
edges. Every ribbon (`smoke-ribbon.js`, so the rockets', the shells', the
jets', the engine smoke and the contrails) now fades each point by how edge-on
it is (`EDGE`: the sine of the angle between the trail and the line to the
eye, faded over 0.12-0.45) and by how close the eye is in the strip's widths
there (`NEAR`, 0.8-3.5). `?ribbonedge=0` puts the hard strips back. Checked
in Kursk from the chase camera straight behind a smoking Bf 109: a soft dark
plume, no flat planes.

**Published 2026-11-30** (Worker version 10cb4697): the softer edges, `smoke-ribbon.js` read back byte for byte.
