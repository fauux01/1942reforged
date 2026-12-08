# Fences through the ground fog

Status: built in viewer-4x on 2026-12-05 and checked on Market Garden at
localhost:5274. Nothing is committed or deployed.

The owner, with a screenshot from the balcony by the Arnhem bridge on Market
Garden: "look at this weird graphical bug, it's quite old I think ... It's the
ground fog that goes through the fence". The lower part of the iron railing
was washed out by the mist band on the horizon, as if the fence stood a
hundred metres away.

## Why

- The ground fog (`GFX_VOL`, post-fx.js) is a screen pass. It reads the
  world's depth buffer and fogs each pixel by the distance it finds there.
- The level lists some blended materials as writing no depth
  (`scene.json` `depthWriteOff`, ledger DL-8). That covers the city fences
  (`citymesh1fence`, `citymesh3fence`), the church fence, barbed wire and
  climbing nets. Within 100 m the page blends them (`bindAlphaLod`,
  DL-12) and they still write no depth.
- So under a fence the depth buffer holds whatever is behind it, and every
  bar took the fog of the ground behind it.

The late effects (smoke, plumes, bullet holes) had the same problem and were
fixed on 2026-11-21: they are drawn after the screen fog and take the ground
fog in their own shaders, to their own distance (post-fx.js
`GROUND_FOG_FX`). The cockpit glass is drawn late for the same reason.

## What the page does now

- `level-shading.js` `bindLateWorld(root)`, run after the other bindings in
  `level-load.js`, lists the level's meshes where every material is blended,
  writes no depth, is named in `depthWriteOff`, and is neither additive nor
  a texture fade. It skips anything under a spawner (a vehicle drives off)
  and anything that casts a shadow. None of the ones found casts one, so the
  shadow map loses nothing.
- `map.html` `hideLateWorld` takes them out of the world's pass, only the
  ones the pass would have drawn (each ancestor visible). A frame that throws
  before the draw has them shown again at the start of the next.
  `drawLateWorld` draws them after the fog is laid on the world, against its
  depth, with the late ground fog on. It lists them in a scene of their own
  without moving them, the way `drawCockpitGlass` does.
- Their being present now asks for the split fog pass (`afterWorld`
  `split`) by itself. Until now it ran only while some late effect was on
  screen.
- `level-load.js` exposes the list as `level.lateWorldMeshes()`, a function
  because `Object.assign` would have frozen a getter's value.

Cost: one extra `render` call over the listed meshes when any is in view.
Market Garden lists 22 (3 + 6 city fence meshes, 11 barbed wire, the church
gate), and the walk over them is a few hundred property reads a frame.

## Checked

Market Garden, `map.html?map=market_garden&mute=1&shots`, on the balcony
floor at (1163, 42, -1213) looking out through the arches at the bridge:
- The railing in the arches is `citymesh1fence_m1_Material0`. Hiding those
  three meshes removed exactly that railing, so it is the late pass that
  draws it.
- Its bars stay dark and solid across the mist band.
- `__renderer.info.programs` had 139 programs and none failed. No shader
  source was changed. The fog chunk's ground-fog branch is uniform-driven,
  so no new program variant.
- No new console errors.

## Not done, and open

- Only with the lighting chain on (`postFx.active` and the gfx lab, the
  ground fog's own condition). Without it there is no screen fog to get
  wrong.
- A late-drawn fence takes the ground fog's in-shader form: no billows, and
  swallowed by the distance fog, as the late effects are. Up close the
  difference from the screen fog is small.
- The occlusion (AO) no longer darkens these meshes. It is laid on the world
  before they draw.
- Smoke behind a fence still draws over it, because the fence writes no
  depth. That was already the case before this change.
- The owner's exact corner view was not found again. The arch view shows the
  same railing.
- Blended no-depth meshes that are not statics (vehicle parts in
  `depthWriteOff`, such as the Kubelwagen's and the B-17's) are not moved.
  They would show the same fault seen through their glass.
