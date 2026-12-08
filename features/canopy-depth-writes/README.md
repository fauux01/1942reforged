# Canopy frames that looked see-through (DL-8 on the world)

The owner, 2026-11-18, with a Bf 110 and a Bf 109 on El Alamein: "there is
some shading error here, probably because it's part alpha mask, as you can
see the window bars which are supposed to be metal look almost transparent
as well... should be an issue on all airplanes."

## What was wrong

- **The texture is right.** The Bf 109's canopy (`bf109_Fus_m1_Material1`,
  `alphaMode BLEND`, texture `bf109_02_H.dds`) has its frame bars at alpha
  about 255 and its glass at about 70 to 90.
- **The drawing was wrong.** three's glTF loader turns depth writes off for
  every `alphaMode BLEND` material. `level-shading.js` gave them back
  (ledger DL-8: the original writes depth for a blended surface unless its
  `.rs` says `depthWrite false`) only inside the cockpit (`shadeCockpit`).
  On the world, a plane's canopy drew without depth.
- **Why that washed the bars out:** the post-processing fog (and the ground
  fog and light shafts) read the depth buffer, so behind the canopy they saw
  the hills far away. Every canopy pixel, the metal bars included, got the
  haze of that distance, which is what made them look see-through from
  range. The double-sided canopy's far side also blended over the near side
  in index order.

## The fix

- **The rule on the world** (`viewer-4x/level-shading.js`
  `bindDynamicShading`, the pass every world root goes through: the level,
  its placed and spawned vehicles, the cockpit): a blended surface writes
  depth unless the level's `depthWriteOff` names it.
  - Additive surfaces, fading seals (`textureFade`) and the alpha-tested
    cards (`bindAlphaLod`, DL-12) keep their own rules.
  - A scene without the list keeps the loader's choice, as the cockpit path
    does.
- **El Alamein's swapped-in Bf 110** (from Road to Rome) brings its own `.rs`
  exception along (`level-swaps.js` `depthWriteOff`):
  `rh_bf110_prop_blur_m1_material4`, which every Road to Rome level with the
  Bf 110 lists. Without it its prop blur disc would now write depth.
  `applyLevelSwaps` merges it into the level's list.

## Checked

Muted, on 5274, El Alamein, the camera pinned (`?cam=`) on a parked Bf 109
from 14 m at standing height, its field of view narrowed to frame the canopy:
- With the canopy's depth writes off, as before: the bars were pale and hazy
  like the ground behind. That is the owner's picture.
- With the fix on: solid dark metal bars, tinted glass.

Every plane canopy on the level now writes depth: the Bf 109, Spitfire, Ju 87,
B-17, and the Bf 110's `rh_Bf110_hull_m1_Material3`. The prop blurs the levels
list stay off: `bf109_blurprp`, the Spitfire's, and the Bf 110's through the
swap.

`tests/world_depth_write_harness.mjs` + `tests/test_world_depth_write.py` (4
tests):
- a canopy writes depth and a listed blur does not;
- additive, alpha-tested and fading materials are untouched;
- with no list, the loader's choice stands;
- the swap carries the Bf 110's exception.

## Open

- The base `viewer/` tree has the same cockpit-only rule. It was left alone:
  the game runs `viewer-4x`.
