# Lighting and depth from the art we already have

**Status:** built 2026-12-01 in the 4x tree; the relief and the lens dirt
reviewed and largely rebuilt 2026-12-03 (the review below), checked on
Berlin in the page. Not published, not committed. Local mod, not retail: BF1942's
material format has no normal, bump or height map anywhere, and its specular
term is the only part of this that the engine itself drew.

The owner, 2026-12-01: "any suggestions on how to improve the lighting system
and graphics based on the assets we already have? ... the detail texture there
is rubble, which would look amazing if it got some depth to it". Berlin was
the test map, and the ranking below is the one the suggestions were given in.

## Review, 2026-12-03

The relief (sections 2 and 3) and the lens dirt (section 5) were built by
DeepSeek while Claude was unavailable, and the owner was unhappy with both:
the lens dirt was "super buggy, never actually saw the effect in action on
localhost". What the code
review and the page found, and what changed. Every number is Berlin in the
preview pane, same page load for any on/off pair (two loads differ by about
3/255 a pixel on their own from smoke and haze).

**The relief (section 2) drew next to nothing, and what it drew was wrong.**
- It scaled only the detail texel's offset from mid-grey by the facet's
  light: a dark texel on a sunward face got *darker*, a mid-grey one got no
  light at all. On a sunlit street, on against off: 0.97/255 mean change,
  2 % of pixels moving by more than 4. Side by side the two screenshots
  are not tellable apart.
- Rebuilt as a gain on the whole ground colour: the facet's light (the
  sky's share plus the sun's share times its cosine) over what the flat
  ground already has baked in, so flat grain is exactly 1 and the stones'
  sides move. The sun's share comes from the level's `lighting` block
  (Berlin 0.59). At the new default 1.5 the stones read with a lit top and
  a shaded side. Measured on frames rendered on demand with the camera
  pinned (two renders of the same state differ by 0.02 %), at 2048x1536:
  the sunlit street changes by 3.9 % of its brightness on average, and its
  mean moves under 0.2 %.
- **Lit in the shade.** It lit the grain by the sun under a building's
  shadow (its own "Open" item). A facet in shadow now takes the sky alone,
  from two sources: the level's baked `terrain/shade.png` (255 open, under
  100 shadow, 2 m a cell, 17 KB), and, with the lighting chain on, one tap
  of the chain's own sun map plus its traced terrain shadow. The second
  matters most: on Berlin's street the building's shadow is the chain's,
  and `shade.png` reads 255 under it. With the crevice term off, the
  facets change the shaded part by 0.65 % of its brightness and the sunlit
  part by 2.7 %; with only `shade.png` it had been 1.7 % against 2.6 %.
- **The wrong sun with the lighting chain on.** It used the level's
  `sunDirection`; with ENHANCED GRAPHICS on (the default) the frame's
  shadows come from gfx-lab's own sun, the one the owner lined up with the
  baked ground shadows. It now reads that one (`VOLUME.sun`, live), and the
  level's only when the chain is off.
- **Program cache collision.** The sun went into the shader text as a
  literal, and the material had no `customProgramCacheKey`, so three keyed it
  by the closure's source, the same for every level: a second level in one
  page could reuse the first one's program (its sun, its relief on or off).
  `level-shading.js` had already solved this for statics (the comment at
  `bindDynamicShading`'s cache key says so). The sun is a uniform now and the
  key carries the variant (`|bf-terrain-detail|<bias>|relief|shade`).
- **The crevice term darkened the ground near the eye.** Its mean was 0.89
  and it faded out between 72 and 180 m, so the ground within 70 m was about
  7 % darker than past 180 m, a dark disc that followed the camera, and
  darker than retail's combine everywhere. `make_detail_normals.py` now
  stores it over its own mean (times 1/1.25 for headroom), the shader
  multiplies by 1.25, the mean is 1, and its mips average it to 1 far out.
  It still fades with the facets past 70 m, but only so the branch can stop
  at 140 m without a line; the brightness no longer depends on distance.
- **A seam every 8 m.** Every filter in `make_detail_normals.py` padded by
  replicating the edge (and the high-pass blurred an 8-bit PIL copy, which
  also clamps and rounds), but the art tiles 32 times a patch: the map's left
  edge sits against its right one on the ground, and both sides of that join
  had different slopes. All filters wrap now (the broad blur by FFT); a test
  pins that rolling the input only rolls the output.
- **The SURFACE DETAIL row was overwritten.** `createLevelShading` wrote 0.9
  and 0.6 back into the shared strengths, over what the stored row had set.
  The URL knobs are read once at module scope now. At Off the branch and the
  fetch are skipped (`reliefStrength + bfCavity > 0`), as is the specular
  block (`bfSpecStrength > 0`); before, Off still paid for both.
- **Cost.** The fetch now uses explicit gradients (`textureGrad`), so it can
  sit in a branch skipped past `relieffar` (140 m). GPU time (the page's
  timer query) on the street view with the ground filling about 75 % of a
  2048x1536 frame, four alternations of 2.5 s, medians: DeepSeek's build
  showed no difference (on 9.8 to 11.2 ms, off 10.1 to 11.0). The rebuild
  without the shadow tap likewise (on 9.8 / 10.6 / 11.2 / 9.8, off 10.3 /
  10.6 / 11.0 / 10.1). With the shadow tap: on 8.4 / 8.7 / 8.6 / 8.4, off
  8.3 / 8.0 / 8.1 / 8.0, about 0.4 ms. SURFACE DETAIL Off skips all of it.
- 1024 px was tried for the map: 2.5 MB a level as PNG against 0.56 MB, and
  lossy encodings (JPEG 4:4:4, WebP) put errors of a third of the slope
  signal into 8x8 blocks. 512 lossless stays; Berlin's stones are 5 to 15
  texels across at 512.

Screenshots in `shots/` (the camera pinned in the page, crops of the
800x600 pane): `relief-1-*` DeepSeek's build on and off, `relief-2-*` the
rebuild at strength 1 on and off (same street, one sunlit half, one in a
building's shadow), `relief-3-closeup-*` the near ground off, at 1 and at 2
(before the sun-map tap), `relief-4-final-*` the finished build at the
default 1.5 against off.
The owner should judge the look in play (`?reliefstrength=` 1 to 2) before
it is rolled out to other levels.

**The lens dirt (section 5)** is rewritten; see section 5.

**Also checked:** the specular term (section 1) is sound and matches ledger
DL-1 (`lightingSpecular` is `D3DRS_SPECULARENABLE` in retail); its cache key
already carried `|spec`. `level-flare.js` no longer casts toward the sun (only
the comment remains). `rs.py`, `scene_layers.py`, the specular and
surface-detail tests pass. `out/deploy-4x/site/level-shading.js` (and now
`map.html`) are stale copies: an edit that replaces a file breaks its hard
link into `site/`. Harmless: `npm run build` (`deploy_list.py --site`)
deletes `site/` and links it afresh.

**Publishing: the normal map and the shader go together.** The new
`berlin/terrain/detail-normal.png` stores the crevice term over its own mean
and the new shader multiplies it by 1.25. DeepSeek's PNG with the new shader
draws the near ground about 11 % brighter; the new PNG with DeepSeek's
shader, darker. Publish the map (`publish-mesh-delta.py maps`) and the page
together. Whether DeepSeek published Berlin's patched `scene.json`
(`materialSpecular`, `terrainDetail.normal`) or the old PNG to the live
assets was not checked here: check the live files before publishing.

## 1. The specular term (`lightingSpecular`)

**What it was.** 1,353 vanilla `.rs` blocks declare `lightingSpecular true`,
1,020 of those a non-zero `materialSpecular`, and 1,485 a
`materialSpecularPower` (12.5 on nearly all). [rs.py] never parsed any of the
three, so no vehicle, aircraft, window or metal fitting ever showed the
engine's highlight: the paint read as lit texture rather than metal. The
comment in `level-shading.js` had said so since the fixed-function combine was
written.

**What changed.**
- [rs.py]: `Shader.lighting_specular`, `.specular`, `.specular_power`, three
  patterns, and the parse. The existing `_BOOL` deliberately does not catch
  `lightingSpecular` (`\blighting` needs whitespace), and a test pins that.
- [scene_layers.py]: the `materials` layer grows `materialSpecular`
  (`name -> [r, g, b, power]`), built from the level's own `.rs` pools the way
  `materialDiffuse` is. It is a scene.json key, so a level takes it with
  `patch_scene.py --layer materials` **without a glb re-bake**.
- [level-shading.js]: `bindDynamicShading` gives every such material a Blinn
  highlight from the same sun the fixed-function combine uses, added after the
  texture and reflection stages (D3D adds a material's specular after the
  blend, which is why a highlight is not tinted by the texture), scaled by the
  ground's shade and gated by the sun's own shadow where the lighting chain
  measured it. Colour and power are uniforms, not literals: every specular
  material shares one program, and a literal would have given them all the
  first material's highlight.

**Checked.** Berlin's `scene.json` now carries 1,087 materials. In the page,
`?shots=1` answers `__specular()` and reported 226 materials bound on the
first level, 11 distinct names in view. The .rs data is what it says: the
Panzer IV's hull declares `lightingSpecular false` (nothing), its tow hook
`materialSpecular 0.25` at power 0.5, the Sherman's hull 0.435 at 12.5. No
shader errors in the console.

**Knobs.** OPTIONS > VIDEO > **SURFACE DETAIL** (Off / Low / High) is the
switch for all three of these, live (`video-settings.js` `detail`,
`level-shading.js` `setSurfaceDetail`). Under it: `?specular=0` off;
`?specularstrength=` seeds it; `window.__specularStrength(v)` moves it live
under `?shots=1`. A URL knob for any of the three wins over the row, so a
link reproduces exactly what it says.

## 2. Terrain relief, from the detail art

*(The shader math, the fade distances and the defaults below are DeepSeek's
2026-12-01 build. Superseded by the 2026-12-03 review at the top; kept as
the record of what was tried.)*

**What it was.** The engine's terrain combine is `tile + detail - 0.5` in
8-bit display space (TERR-15): the detail art is added as flat brightness, so
Berlin's rubble had no facet anywhere that could catch the sun.

**What changed.**
- [make_detail_normals.py] (new): derives `terrain/detail-normal.png` from the
  image the level actually draws (`terrainDetail.image`, so a tree the 4x
  install has been through is fine), writes it, and points
  `scene.json: terrainDetail.normal` at it. 512 px, 392 KiB on Berlin, 2.2
  strength: a 3x3 blur to read JPEG noise as noise rather than relief, a Sobel
  gradient, and the normal encoded as RGB. ~20 levels would be ~8 MB.
- [level-shading.js] `bindTerrainDetail`: the detail term is lit.
  `slope = dot(microNormal, sun) / dot(surfaceNormal, sun)`, 1 where a facet
  matches the ground, so the grain's mean brightness is unchanged and only its
  facets move; it fades out over 72 to 180 m, where facets are smaller than a
  pixel. The tangent frame is Schuler's cotangent frame off `dFdx`/`dFdy` of
  the world position and the detail UV, so a patch whose tiling is turned or
  flipped still lights correctly; the surface normal comes from the same
  derivatives, so a slope is not biased.

**Checked.** Berlin, the same camera, a frozen virtual clock, only the effect
toggled: mean 0.19/255 over the frame, 1.45 % of pixels differing by more than
2, and side by side the stones read as lit rubble with a sun side and a shadow
side instead of a flat pattern. No shader errors.

**Corrected the same day, on the owner's first look.** The first build read as
"tiny meteor hits" with the rubble going downwards, and he was right on both
counts:

1. **The gradient stencils were broken.** Each one mixed a column of the x
   axis with a column of the v axis, so a vertical stone edge threw a slope in
   v as well: every stone leaned diagonally. Both are proper Sobels now, and
   a test pins that a vertical edge moves only red and a horizontal one only
   green.
2. **The photograph's own shading was read as elevation.** A detail texture
   is a picture of *lit* rubble; treating its broad light and shade as height
   turns each stone into a dome seen from the wrong side, which double-shades
   against the level's sun. The height is high-passed now (the source minus a
   blur of about 1.2 % of its side), so only the art's fine structure — stone
   edges — becomes slope, and flat tops and flat gaps stay flat.
3. The texture's v axis is the other way round from the stored image's rows
   (the loaders flip on load), so the v gradient's sign is flipped once; and
   the strength defaults are lower (0.8 at generation, 0.9 at run time) with
   the facet gain clamped to 0.6..1.5 instead of 0.35..1.8.

The tests moved with the filter: a soft ramp is now *expected* to produce a
flat normal (it is broad shading), and an edge is what must throw a slope.

**Knobs.** SURFACE DETAIL above (High: relief 1.5, cavity 0.6; Low: 0.8 and
0.35; since 2026-12-03); under it `?relief=0` off, `?reliefstrength=`
(default 1.5), `?relieffar=` (default 140 m), `?cavity=` (default 0.6), and
`window.__reliefStrength(v)` / `window.__cavityStrength(v)` live under
`?shots=1`.

## 3. Crevice shading in the grain (2026-12-01, second pass)

Relief without occlusion looks like painted volume: the stones had a light
side and a dark side but no dark *joints*. The same texture now carries an
ambient-occlusion term in its **alpha channel**, so the ground pays one fetch
for both, and the terrain shader multiplies the ground by it.

The occlusion is multi-scale on the high-passed height: a texel is dark where
its surroundings stand higher than it does, at three radii at once — the joint
between two stones (2 texels), the hollows of the rubble bank (6) and the dip a
patch of stones sits in (16), weighted 0.55/0.30/0.15, floored at 0.55 of the
ground's colour. On Berlin 37 % of the texels are under 0.9 and 15 % under
0.7, and `?cavity=` (default 0.6) scales the lot; `__cavityStrength(v)` moves
it live under `?shots=1`.

Checked on the same street: the joints between the stones read dark and the
pile stops looking like a smooth mound with a pattern on it.

## 4. The sun's flare: tried, then dropped

A corona and a broad veiling wash were built into `level-flare.js` and an
occlusion test with them (one cast from the eye toward the sun through the
collider a round uses). The owner's verdict, 2026-12-01: "the lens flare is
not a good idea, because originally I had to align the sun that cast shadows
to align with the baked shadows in the terrain texture, and that never aligned
with the skybox sun, so maybe just drop lens flare".

He is right, and the reason is structural rather than a matter of taste: the
page draws a sun into the sky box, and the light that casts the shadows (and
that the terrain's shadows were baked against) is a different body. A flare is
pinned to the sky box's sun, so it sits where nothing else in the frame
agrees. Both are gone; `level-flare.js` carries the reason in the comment
where the occlusion value is, so the next person does not rebuild it.

Retail's own ghost chain is untouched: a level that ships the five sprites
still draws them, on the sky box's sun, exactly as before.

## 5. Dirt on the lens after a close blast (rewritten twice, 2026-12-03)

**What it was.** The owner asked for the Battlefield 3 effect, "out of focus
dirt on screen when there's a nearby explosion". The 2026-12-01 build was
never seen in play, and the page showed why:
- its art was dark brown blobs and a beige veil, Berlin's own haze colours:
  held at 0.67 layer opacity on a street, nothing on screen changed;
- its mask cleared the middle 45 % of the frame, and `background-size: cover`
  cropped a square image's top and bottom off a wide stage, where the rest
  of it was;
- reach 18 m plus the splash with a squared falloff: a grenade at 15 m gave
  about 0.15 opacity, so you had to stand close enough to die to see it;
- it never cleared, so it could ride into the next life;
- three 1024 px blurred PNG data URLs (3.6 MB of base64) built on the main
  thread at page start, and three style writes a frame forever, idle or not.

**First rewrite (2026-12-03, morning), dropped.** Three fixed sheets: mud
trails with lighter rims and glints, dust "bokeh" discs with bright rims,
and a brown haze. It showed, but the owner, after seeing it in play: too
sharp for dirt sitting on the lens, the same pattern every time, highlights
and glowing rims they did not want. "Just brown smudges", generally pretty
dark, very blurred, each going at its own speed and delay and running down
the glass at its own speed.

**What it is now** ([lens-grime.js], second rewrite, the same day):
- **Only brown smudges.** No dust discs, no haze, no rims, no glints.
- **Blurred right through.** Each blob is a few ellipses drawn solid (so
  their union is one flat blot), plus a thinner film round it, then blurred
  as a whole: a flat middle with a soft edge and no outline. A small core
  under a big blur was tried first and read as a glowing light.
- **Dark brown**, red well over green (about rgb 58..80, 40..52, 27..35). A
  lighter, yellower brown read as a warm glow on Berlin's dark cobbles.
  Dark, they stand out on sky and walls and darken the ground slightly.
- **A fresh layout every blast** (`Math.random`, not a seed): 6 to 28
  smudges by strength, mostly low and on the blast's side, a quarter
  anywhere, none on the crosshair (13 % of the height round it). Twelve blob
  shapes drawn at load, each smudge turned, flipped and stretched at random.
- **Each smudge on its own clock.** It holds 0.3 to 2.7 s (longer for a
  closer blast), then fades over 0.8 to 3.8 s. A quarter stay put; the rest
  start to run down after 0.2 to 1.8 s, easing up to 0.8 to 7.8 % of the
  frame's height a second, and stretch a little as they run.
- Reach as before: the splash radius times 1.3 plus 2 m, strength
  `(1 - d/reach)^0.75` times the blast's size. A burst more than 4 m above
  the ground (flak) throws nothing now.
- A camera jump of over 25 m in one frame (a respawn, a seat change) wipes it.
- Cost: idle, `display: none` and `tick` returns at once. While it shows,
  one transform and one opacity write per smudge a frame, both compositor
  only, at most 48 smudges, written only when changed. The shapes are twelve
  160 px canvases drawn in an idle callback; each smudge is a pooled 160 px
  canvas that copies one when it lands.

`map.html`: `guns.onImpact` passes the ground height; `tick` gets the camera;
`window.__lensGrime` is under `?shots=1` only now; and `__lensBlast(metres,
radius, side)` sets a blast off that far in front of the camera through the
page's own impact path, marked as a replayed round so it draws and sounds
everything (lens, shake, smoke, light) and takes no hit points; it can still
break a breakable building near it (`destructibles.blast` runs first).
Bot rounds and grenades go through the same `guns` instance
(`bot-rounds.js` `page.guns.fireShot`), so their blasts reach the lens the
way the hook's does. Not checked: a LAN room's remote players' blasts.

**Checked** (Berlin, on foot at the spawn camera, `__lensBlast` with the
lens's clock stepped by hand, since the hidden browser pane ticks about once
a second). A grenade 4 m ahead and 1.5 m right:
- 0.3 s: 23 smudges, opacities 0.52 to 0.85
  (`shots/lens-3-smudges-4m-0.3s.jpg`);
- 1.5 s: 23, the weakest down to 0.25;
- 2.5 s: 19, from 0.84 down to 0.06; the moving ones have run 0.7 to 8.2 %
  of the frame's height, six have not moved (`shots/lens-4-smudges-4m-2.5s.jpg`,
  with the blast's own smoke filling the street);
- 4 s: 10, all under 0.37;
- 6 s: none, the layer `display: none`, and no style writes in the next 2 s.

By distance at 0.2 s: 3 m 24 smudges, 6 m 20, 10 m 15, 15 m and 20 m none.

**Knobs.** `?lensgrime=0` off; `?lensgrimeopacity=` caps a smudge (default 0.85);
`?lensgrimereach=` scales the reach (default 1); `__lensGrime.state()` and
`__lensBlast()` under `?shots=1`.

## What was not done, and why

- **Baked terrain cavity AO** (ranked 3). `terrain/shade.png` is not a
  cosmetic texture: it is the value DL-10 hands every static as its ground
  shade (`bindTerrainShade`), so darkening it in creases would also darken the
  objects standing there. It needs its own texture and its own term, which is
  a separate round.
- **The sky box's sun versus the shadow sun.** They are not the same body: the
  shadows were baked against one sun and the sky draws another (section 4).
  Anything pinned to the picture of the sun — a flare, a corona, a lens
  ghost — inherits that disagreement. Aligning them is an engine question
  (which of the two `sunDirection` in a level's data the bake used), not an
  effect.
- **Cloud shadows** and **wet-ground sheen** (ranked 6 and 7): not started.

## Open

- (Fixed 2026-12-03: the relief no longer lights facets in shadow, baked or
  cast by the lighting chain; one hard tap of the sun map, so the facets'
  shade edge is a little harder than the drawn shadow's soft one.)
- The lens dirt is checked through `__lensBlast`, not yet through a grenade
  thrown in play; the owner's own play is the real check of how often it
  fires and whether it annoys.
- Specular strength has no OPTIONS > VIDEO row yet; it is a URL parameter and
  a page hook. WATER REFLECTIONS and MOTION BLUR are the pattern to copy.
- Berlin is the only level patched and the only one with a normal map:
  `make_detail_normals.py --all` and `patch_scene.py --layer materials --all`
  are what a round would run once the look is accepted.
