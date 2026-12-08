# Lighting test: live sun shadows, ambient occlusion, blast shadows (viewer-4x)

Status: the map page's standard lighting since 2026-11-13 (round 25), off with
`?gfx=0`, in `tools/bf1942-models/viewer-4x` only.
Nothing here is retail (INVENTION, the whole feature).

The owner, 2026-11-12: "try a little visual test on one of the maps, say el
alamein: Add ambient occlusion and global lighting with shadows, and maybe even
add some tiny bit of bloom/glow on bright surfaces and explosions ... there is
already bright light sources of explosions right? that should manipulate the
landscape and objects naturally, maybe even with shadows". And of the statics'
baked lightmap atlases: "try to ignore them for this test".

Link: `http://localhost:5274/map.html?mod=bf1942&map=el_alamein` (the tuner:
add `&suntune=1`).
Without `mod=bf1942` the page reopens the last mod it played.

## What it does

`gfx-lab.js` holds the switches and the sun's shadow. `level-shading.js`,
`post-fx.js`, `combat-light.js` and `map.html` carry small hooks.

1. **The bake is off.**
   - `bindLightmaps` binds no lightmap, and `bindTerrainShade` puts no baked
     ground shade on objects.
   - Every static then takes the engine's live combine,
     `2 x clamp(ambient + sun x N.L)` (`bindDynamicShading`, ledger DL-*),
     as the vehicles already did.
   - The terrain tiles stay as baked: Battlecraft paints the level's shadows
     into the tile art itself, and there is nothing to switch off there.
2. **The sun casts a real shadow.**
   - three's own directional shadow map: 4096 texels over a square 120 m
     either side of the camera, pushed ahead of the view. It is snapped to its
     texels so it does not crawl, and it fades out toward its edge.
   - Everything solid casts: terrain, statics, trees, hulls and soldiers.
     Effects, smoke, flashes, the sky and water do not.
   - The light has intensity 0. Its map is only read, never lit by.
   - The map is read in the fog chunk every fogged material shares
     (`installGfx`, the way `combat-light.js` adds its flashes):
     - In the engine combine, the shadow multiplies the sun term
       (`bfNdL *= gfxSunLit(...)`), so a shadow leaves exactly the level's
       ambient.
     - Any other surface (the pre-lit terrain, a tree card) is darkened by
       the combine's ratio without the sun to with it, at that face's N.L,
       in display space.
   - The shadow lookups run only in the world's own pass (the scene's
     `onBeforeRender`), so the first-person arms, drawn with their own
     camera, read none.
   - three clones a material's library uniforms when it compiles. Every
     number is therefore a plain object or a typed array, shared by
     reference. The map itself is handed to each world material through a
     wrapped `onBeforeCompile` (`bindMaterial`), and a `gfxBound` flag keeps
     a material that is not yet bound unshadowed rather than black.
3. **Ambient occlusion** (`post-fx.js` `afterWorld`, called after the world's
   draw and before the arms clear the depth):
   - A depth texture on the scene target.
   - A half-resolution pass: 12 spiral taps within 1.4 m, with normals
     rebuilt from the depth, faded out by 220 m.
   - Two depth-aware blur passes.
   - The frame multiplied by the result.
4. **The blasts' shadows**, in the same pass:
   - `combat-light.js` adds each flash as `colour x (1 + light)`.
   - For the two strongest live slots (power 3 or more), each pixel marches
     16 steps toward the light (raised 1 m) through the depth buffer.
   - Where something is in the way, that light's share is divided back out,
     exactly.
5. **Bloom:** the level's bloom times 1.35, at 0.92 of its threshold
   (`GFX.bloomGain`, `GFX.bloomThreshold`).

## A trap

The first apply was a multiply blend straight onto the scene target, and the
world drew black on the owner's Mac. After the world's draw, three r169
resolves the multisampled target and calls `invalidateFramebuffer` on its
colour buffer (`updateMultisampleRenderTarget`). A tiled GPU really discards
it, so the blend multiplied against nothing. The fix: the frame times the
factor goes into a scratch target, which is copied back with no blend.

## Switches

| Parameter | Effect |
|---|---|
| `gfx=0` | the whole lighting off (the authored light, as before round 25); `gfx=1` turns it on on a page that does not set `BF_GFX_DEFAULT` |
| `gfxao=0` | no ambient occlusion |
| `gfxblast=0` | no blast shadows |
| `gfxshadow=0` | the sun's shadow map is not read |
| `gfxapply=0` | no screen passes (no occlusion, no blast shadows) |
| `gfxquality=low` / `medium` / `high` / `ultra` | the sun shadow's quality (the tuner's Shadow quality buttons; otherwise this browser's last pick, else medium) |
| `gfxmap=2048` | forces the shadow map's size at every quality |
| `gfxownshadow=0` | no shadow of your own body in first person (the tuner's checkbox) |
| `gfxeyes=0` | no eye adaptation (the tuner's checkbox) |
| `gfxvol=0` | no volumetric fog or sun rays (the tuner's checkbox) |
| `gfxvolres=auto` / `half` / `full` | the fog's own resolution (the tuner's Resolution buttons; otherwise this browser's last pick, else auto) |
| `gfxradius=80` | half the shadow square's width (m) |
| `gfxdebug=1` | the occlusion and blast factor alone, as the frame |
| `gfxshade=0.55` | the ambient's share out of the sun (the tuner's Shade slider) |
| `gfxterrain=0` | no traced terrain shadow (the terrain then casts nothing) |
| `gfxdebug=2` / `3` / `4` | the occlusion alone x6 / the view depth in bands / the rebuilt normals |
| `gfxread=1` (+ `perf=1`) | float occlusion targets, read with `__postFx.gfxColumn('ao', x, step)` |
| `suntune=1` | the sun tuner (and the lighting with it) |

## Checked on 5274, El Alamein (no bots)

All with the pane throttled to 1 to 25 fps, so no frame-rate claim is made.

- **Sun shadows:** the porch roof by the spawn shadows the sand under it.
  Tanks and the half-track cast on the sand, and the sandbag wall casts too.
  The factory's arch darkens inside.
- **Lightmaps:** off (the hangars lit live).
- **Before and after:** the same view without `gfx` shows flat sandbags and
  the sand evenly lit.
- **Blast light:** one `big` flash just beyond the sandbag wall, its life
  stretched to 60 s for the screenshot.
  - With blast shadows, the ground on my side of the wall stays dark while
    the tanks and the far sand glow.
  - With `gfxblast=0`, that ground takes the orange light through the wall.
- **Off:** with `gfx=0` (or on a page that does not set `BF_GFX_DEFAULT`) the page is unchanged. `installGfx` and
  `createGfxLab` do nothing, and the post chain has no depth texture and no
  extra passes.

## Open

- **No real global illumination:** there is no bounced light. The level's
  ambient term stands in for it.
- **Double shadows on terrain:** the tiles keep their painted shadows.
  Under a static whose real shadow falls where the bake already painted one,
  the ground is darkened twice.
- **Shadow range:** 120 m around the camera. Past it, terrain and objects
  are unshadowed except for the bake in the tiles.
- **Tree shadows:** foliage cards cast from their raw geometry, not as
  billboards, so a tree's shadow can look thin from some angles.
- **Cost:** not measured. It is a 4096 depth render per frame, plus three
  half-resolution passes and two full-resolution copies.

## Round 2 (2026-11-13): streaks, lit interiors, the sun tuner

The owner, after a first play: "there are a big visual glitch where you see
streaks of different level of shades on both objects and terrain, also some
buildings are very bright inside like the sun is directly hitting it, like
there is no roof ... Also make a debugging tool where I can in game choose the
sun direction so I can match it up to the fake sun in the skybox".

- **The streaks were shadow acne:** surfaces shadowing themselves.
  - One texel of the 4096 map is 6 cm. A face turned from the sun by angle
    t changes depth across that texel by 6 cm x tan t, which is more than
    the fixed 12 cm bias at a low sun once the soft taps reach 1.6 texels.
  - `gfxSunLit` now pushes the point off its face by 1.2 texels, more as it
    turns from the sun. Its bias is 5 cm plus a slope term of one texel x
    tan t x (1 + softness), with tan t capped at 10.
  - The mottled bands on El Alamein's hillsides are the terrain texture's
    own. They show the same with `gfx` off.
- **Interiors in full sun, two causes:**
  - **Roofs did not cast.** three draws only back faces into a shadow map
    by default (`shadowSide` from `side`). A roof that is one plane has no
    back face toward the sun, so it cast nothing. Every caster now draws
    both faces (`shadowSide = DoubleSide`).
  - **Most statics had no shadow at all.** `static-batch.js` draws the
    level's statics as merged meshes whose material shares its members'
    `userData` (`mergedMaterial`). The "already bound" flag lived there, so
    binding a member marked the merged material done, and the merged
    material, the one actually drawn, never got the maps. Binding is now
    kept in a WeakSet, and a material whose `onBeforeCompile` is already the
    wrapper (copied by a later merge) counts as bound.
  - Binding also ran every 60 frames. It now runs once a second of wall
    time and at once when a level arrives, so a slow frame rate cannot leave
    the world unbound for a minute.
- **The sky's occlusion (new):** an interior lit only by the open-sky
  ambient still read as day.
  - A second depth map, 1024 over the same square, looks straight down. It
    is redrawn every 4 frames, and its matrix is taken only on those frames
    so the lookups match.
  - `gfxSkyOpen` says whether anything stands more than 0.6 m above a
    point (a roof, a hull, a tree), with 9 taps 0.7 m apart. The ambient
    there falls to `GFX.sky.indoor` (0.5) of its open value. In the engine
    combine it scales the floor term; on every other surface it enters the
    same display-space ratio as the shadow.
  - Checked in El Alamein's hangar (`?shots`, `__gfxLab.probe(x, y, z)`
    reads both maps at a point). The sun map and the sky map both found the
    roof 11.3 m above the floor, and nothing above the sand outside.
  - On screen the hangar is dark inside, with the sun's shaft through the
    open side on the floor.
- **The sun tuner (`?suntune=1`):**
  - A panel with azimuth and elevation sliders. Alt+arrows step 1 degree,
    Shift+Alt+arrows 5.
  - A ring 2 km out along the light, drawn over everything, to lay on the
    skybox's sun.
  - "Copy" puts `level: { az, el },` on the clipboard and in the console,
    for `GFX.sunByLevel`. "Level's sun" puts the default back.
  - Each level's setting is kept in this browser (`localStorage`
    `gfxSun.v1`) while the tuner is on.
  - The engine combine reads the sun from the shared uniform in this mode,
    so statics, hulls and shadows all turn together. The terrain tiles keep
    the light painted into them.
- **El Alamein's sun:** the ring lay on the skybox's sun at azimuth 240,
  elevation 31.5.
  - The level's `sunDirection` (-0.75, 0.46, -0.46) as written reads
    azimuth 238.5, elevation 27.6.
  - The engine combine negates X and Z (DL-*, the DirectionalLight `show()`
    aims), which lit the level from the opposite side of the sky.
  - The test now takes the vector as written by default, and El Alamein's
    tuned row (240, 31.5) is in `GFX.sunByLevel`.
  - Whether retail's own light really stands opposite its sky is a question
    for the engine ledger. It is not settled here.

### Still open

- **Indoor brightness:** the indoor share (0.5) is a guess at what reads
  well. A real interior would take light bounced off its sunlit floor.
- **The sky map lags:** it is redrawn every 4 frames, so a hull driving
  under a roof is shaded up to 4 frames late.
- **Not checked:** other levels' sun against their skies.

## Round 3 (2026-11-13): the second shadow, and the streaks again

The owner: "the horisontal streaks are still there, but now there's also a
double shadow that is flickering and have way less resolution? it doesn't seem
to follow the sun direction either ... The high resolution shadow is way better
and works perfectly."

- **The second shadow was the sky map.**
  - It looks straight down, and it held everything: planes, hulls,
    soldiers, the terrain.
  - So a plane 30 m up darkened the ground straight beneath it, blurred
    (1024 texels, 9 wide taps) and a few frames late (redrawn every 4
    frames). That is the "double shadow" that ignored the sun.
  - The terrain in it shaded every rise of the sand against its
    neighbouring taps, in bands. That is the likeliest source of the
    streaks left in round 2: the screen passes' factor (`gfxdebug=1`) was
    flat white over open sand.
  - Now only level statics are drawn into it (`standsStill`: a frozen
    subtree or a `static-merge` mesh, not the terrain, water or spawners,
    nothing skinned), on layer 6, which only the sky camera draws.
  - Only what stands between 0.6 m and 15 m above a point counts
    (`gfxSkyTap`, `GFX.sky.reach`).
- **Checked on 5274, El Alamein:**
  - The B-17 22 m over the airfield casts no vertical shadow.
  - The flat runway sand at eye level shows no bands. The bands on the
    slopes beside the lake are the same with `gfx` off: the terrain's own
    shading.
  - The hangar's sky map still finds its roof 11.3 m over the floor, and the
    interior stays dark. The sky layer holds 1,299 meshes, 343 of them
    merged batches.
- **Still open:**
  - A roof more than 15 m up does not darken what is under it.
  - The streaks in the owner's 64-bot screenshots were not reproduced with 0
    bots, so their cause is inferred, not shown.

## Round 4 (2026-11-13): the second shadow, found; the streaks, measured

The owner: "Did you change anything? the exact problem is still there ...
still double low-res laggy shadow on everything, streaks still very visible. Is
this some ambient occlusion bug or shadow bug or light bug?" And: "the
shadow/light glitch changes how it looks based on my screen size and ratio".

- **The second shadow** was still the sky map, fed by hulls.
  - Boarded or driven, a hull leaves the spawners for a group under the
    scene. Its own node carries a frozen `updateMatrixWorld`, so
    `standsStill` took any hull mesh seen after it had left the spawners.
  - In a 64-bot round at 2x pixel ratio the round-3 rule held 30 meshes of
    bot-driven Kubelwagens. The owner's B-17, flown, was the same.
  - `standsStill` now refuses anything under a node with `physics`,
    `armor`, `hud` or `seats` data. Statics carry none of those.
  - Measured the same way: 1,283 meshes on the sky layer, 0 of them hulls.
- **The streaks** were reproduced at `dpr=2` with 64 bots, as horizontal
  bands across open sand near the Allied hangars.
  - Turned off live, one by one: the screen passes (occlusion and blasts),
    then the sun's shadow lookups (which also turn off every gfx term on
    the terrain). The bands stayed.
  - The same view and pixel ratio without `gfx` shows the same bands. They
    are the 4x sand texture's ripples seen at a grazing angle, which is why
    they change with the window's size. They are not the lighting.
  - The owner's own screenshots were not compared without `gfx`, so whether
    every streak he saw is this one is not settled.
- **Live switches** on the tuner panel (`?suntune=1`, EFFECTS): sun shadows,
  indoor darkening, ambient occlusion, blast shadows, and the screen passes.
  Each turns on and off while playing, so a fault on screen can be named.
  The blast count is now read every frame (`post-fx.js` `afterWorld`).

## Round 5 (2026-11-13): both faults found and fixed

The owner, with the round-4 switches: "Double shadow is Indoor darkening.
Flickering of horisontal streaks: Ambient occlusion. ... You might wanna
reconsider indoor darkening, in a perfect lighting system the shadows and
direct sun would make it dark naturally?"

- **The streaks were the ambient occlusion pass,** and their cause was found
  by reading the pass's target back as floats (`gfxread=1`).
  - The pass runs at half resolution and rebuilt each point's position from
    its raw screen coordinate. But it read the depth nearest at full
    resolution, up to half a texel away.
  - On any surface whose depth changes across the screen, the rebuilt
    points left the surface, and the surface occluded itself. Which texel
    "nearest" picked alternated row by row and moved with the view, and
    with the window's size.
  - A flat wall 34 m away read 0.83 to 0.95 where it is 1.
  - Every depth lookup now goes to the centre of the texel it reads
    (`gfxSnap`, `gfxPosAt`). The same wall reads 1. What is left is in
    creases, under hulls and along edges (`gfxdebug=2`).
  - The pass also now does nothing where its 1.4 m reach spans fewer than 6
    pixels (full strength from 14), and fades out from 36 m to 60 m
    (`GFX.ao.far` 60, was 220).
  - Round 4's finding that the streaks were the sand texture was wrong.
    That view's bands were the texture, but the owner's flickering streaks
    were this.
- **The sky map is gone,** as the owner asked: no top-down map and no second
  light; `standsStill` and the sky layer are removed too.
  - Its job goes to one value, `GFX.shade` (0.55): the share of the level's
    ambient that reaches every surface, in the engine combine and in the
    pre-lit terrain's ratio alike.
  - An interior is now dark from the roof's real sun shadow and the shade,
    and nothing else. In El Alamein's hangar it reads dark with the level's
    sun.
  - The tuner's "Indoor darkening" switch is now a Shade slider (0.05 to 1),
    live.
- **Checked on 5274 at `dpr=2`:**
  - The occlusion column readback.
  - The occlusion alone (`gfxdebug=2`): clean faces, dark creases.
  - The factory and tanks in the normal view: no bands.
  - The hangar interior.
- **Not re-checked with 64 bots after the fix:** that run happened before
  it.

## Round 6 (2026-11-13): the shade only out of the sun

The owner: "why does the Shade (ambient) slider change surfaces that doesn't
have shadows ... the outside sand changes too, shouldn't just the shadow parts
change? cuz it looks a bit dark at the standard settings, outside in direct
sun".

- **The cause:** the engine combine is `ambient + sun x N.L`. The slider
  scaled the ambient everywhere, so a sunlit surface lost part of its light
  too.
- **Now** the ambient is scaled only where the sun does not reach. In the
  sun it stays whole, and sunlit sand is as bright as before the slider
  existed.
  - **Statics and hulls** (the engine combine): by the shadow lookup times
    an easing over the terminator (`smoothstep(0, 0.15, N.L)`). So a face
    turned from the sun takes the shade too.
  - **The pre-lit terrain and the rest** (the generic path): only in a cast
    shadow. A slope turned from the sun keeps the shading painted into its
    tiles, rather than taking it twice.
- **Checked on 5274:** the factory view at shade 0.05 against 0.55. The
  sunlit sand stays the same, and the factory wall in shadow goes to black.
  A pixel readback by `drawImage` of the WebGL canvas gave stale values and
  is not evidence; the screenshots are.

## Round 7 (2026-11-13): the light's colour and strength

The owner: "In some maps it's sunset, moonlight etc, differnt lighting
situiations, I think we need some color and strength to the sun right? maybe
some more".

- **The look.** Over the level's own light (`lighting.diffuse` for the sun,
  `ambient + globalAmbient` for the ambient), `GFX.look` holds a tint and a
  strength for each. White and 1 are the level as authored.
  - `applyLook` writes the tuned light into `gfxSunT` and `gfxFloorT`, shared
    uniforms read live.
  - The engine combine takes them through `BF_SUN_T` / `BF_FLOOR_T`. A
    cockpit's fitted `rule` keeps its own terms.
  - The pre-lit terrain's ratio compares the tuned light (`gnow`) against
    the level's own (`gfull`), since that is what its tiles were painted
    under.
- **The tuner's LIGHT section:**
  - A colour and a strength (0 to 2) for the sun, and the same for the
    ambient.
  - Presets: Noon (elevation 62), Sunset (7, orange sun, warm-violet
    ambient), and Moon (38, a weak blue sun, a dim blue ambient). Each sets
    the light, the elevation and the shade. The azimuth stays on the sky's
    sun.
  - A preset changes only the light. The skybox and the fog stay the
    level's, so Moon on a day map is a dim blue day, not night. The presets
    are starting points for levels that are already sunset or night.
  - "Level's light" puts back the direction, the look and the shade.
  - The whole row (az, el, sunTint, sunPower, ambTint, ambPower, shade) is
    kept per level and copied by Copy. `GFX.sunByLevel` takes it as it is.
- **Checked on 5274, El Alamein:**
  - Sunset gives warm orange light and long low shadows.
  - Moon gives dim blue light with the shadows still cast.
  - The saved row read back from `localStorage` matched the preset.
  - "Level's light" restored El Alamein's tuned sun (az 240, el 31.5) and
    the authored look.

## Round 8 (2026-11-13): the terrain's own shadow, traced

The owner, at sunset and sometimes at the level's light: "there seem to be
some issues with lower angles of the shadow". The screenshots showed
saw-toothed and blocky shadows across the dunes. He also asked for "a slider
for live shadow render distance", and whether Copy names the level and carries
every setting.

- **Two causes:**
  - The terrain cast into the sun's map from its rendered mesh: big flat
    triangles whose silhouettes, at a 7-degree sun, are saw-teeth.
  - The generic path skipped the shadow on any triangle turned from the sun,
    to keep its painted shading. That tilt flips from triangle to triangle of
    the terrain's grid, so the shadow came and went in blocks: a rectangle
    on El Alamein's east slopes, near the west edge.
- **The terrain's shadow is now traced** (`createTerrainShadow`).
  - The heightfield (`heightfield.js`; El Alamein is 512 x 4 m, 2048 m)
    goes up as a float texture.
  - One GPU pass of 1024 x 1024 marches from each point toward the sun
    across the bilinear ground: up to 220 steps of half a sample, growing by
    3 percent, stopping above the highest ground.
  - It writes the height below which that point is in a hill's shadow.
    Every surface compares its own height with it (`gfxTerrainLit`, a 0.8 m
    soft edge), so a roof or a plane over a shaded valley stays lit.
  - It covers the whole map, not the sun map's square, and is traced again
    only when the sun moves (at most every 120 ms).
  - The terrain and its repeats past the edge (`terrainEdge i,j`, which carry
    no `kind`) no longer cast into the sun's map. That map keeps statics,
    hulls, soldiers and trees.
  - The generic path takes the shadow everywhere, whatever the facet's tilt.
  - Checked against the readback (`gfxread=1`): at sunset, El Alamein's east
    slope below the 111 m ridge reads 20 to 35 m under the shadow line. On
    screen the slope lies evenly in the ridge's shadow. Flying low over the
    dunes, the long shadows are smooth.
- **Shadow distance:** a live slider (40 to 400 m, the sun map's half-width;
  its 4096 texels spread wider as it grows). It is kept in the level's row
  as `shadowRadius`. "Level's light" puts it and the shade back to their
  defaults.
- **Copy:** it writes `level_name: { az, el, sunTint, sunPower, ambTint,
  ambPower, shade, shadowRadius },`. The level's name comes from the level.
  Every slider and colour in the panel is in it, but the EFFECTS switches
  are not (they are for finding faults, not part of a level's light).

## Round 9 (2026-11-13): the terrain shaded smooth, and the water lit

- **Smooth terrain shading.** The owner: "the terrain, is this shaded smooth or
  hard corners? ... At the suns lower degrees the terrain looks like it's shaded
  flat/sharp? should be smooth."
  - It was flat. The generic path's normal came from the screen derivatives
    of the position, so every triangle got one N.L, which showed as diamonds
    at a low sun.
  - The terrain trace now also writes the ground's smooth normal (central
    differences over the bilinear field, g/b) and the ground's height (a).
    The map is now `r` the shadow line, `g/b` the normal's x/z, `a` the
    ground's height.
  - A point within about 1 m of the ground takes that normal
    (`gfxGroundNormal`, eased between 0.6 m and 1.8 m). Anything standing
    above the ground keeps its own.
  - Checked: a low flight over El Alamein's dunes at sunset shows rounded
    shading and soft shadows, with no facets.
- **The water.** The owner: "check the water shader if it can recieve
  shadows/light too".
  - It could not. `water-look.js` is a shader of its own with its own fog,
    so the fog chunk's lookups never reached it, and its glint used the
    level's sun.
  - `gfxWater` now puts the shared lookups (`GFX_FUNCS`, the same text the
    fog chunk takes) in front of it. Applied by `level-sky.js`.
  - The glint follows the tuned sun's direction and its colour and strength,
    and is gone in a shadow.
  - The water's body takes the terrain's shade ratio (the tuned light
    against the level's, the shade where the sun and hills do not reach).
  - The sky's reflection and the foam are unchanged.
  - Checked at El Alamein's oasis (about x 1204, z -804): at noon a bright
    turquoise lake, at sunset dark in a hill's shadow.
- **The fonts** (the owner's question, answered from the files). Each `.dif`
  header names its face (ledger FONT-2), as in `port/data/extracted/font`:
  - `standard6.dif` is "standard 07_55", the small sharp pixel font.
  - `trebuchet ms8/11/14/18.dif` are "Trebuchet MS" at 8, 11, 14 and 18 px.
  - `bf1942.font` (the HUD) is a bitmap with no face name: 128x128, 11 px.
  - The menus use them like this: the briefing and the loading screen use
    Trebuchet MS 14, 11 and 8 for headings and messages; the scoreboard's
    team titles use Trebuchet MS 18; labels and buttons use standard 07_55.
    So the owner's "middle font" is Trebuchet MS at a smaller size, not
    Calibri.

## Round 10 (2026-11-13): the shadow's quality

The owner, with a shot of a flag pole's shadow drawn as a staircase: "can I
have maybe not a slider, but some setting to change the quality of the live
shadow? have you tried higher resolutions/quality?"

- **Why it stepped.** Each lookup tap compared one texel of the map, yes or
  no, so an edge followed the map's own pixels. At 4096 over 240 m a texel is
  5.9 cm, and a low sun stretches it along the ground.
- **The smooth tap** (`gfxCmpSmooth`). The map is three's packed RGBA depth
  (r169), which the hardware cannot filter. So a smooth tap compares the four
  texels around the point and blends them by where the point falls between
  them. The edge is then a ramp, not a step, at any map size.
- **Shadow quality.** Four buttons in the tuner (EFFECTS), also
  `?gfxquality=`, and kept per browser (`localStorage` `gfxShadowQuality.v1`).
  They are not in Copy's level row, because they depend on the machine, not
  the level.

  | Quality | Map | Taps | At 120 m distance |
  |---|---|---|---|
  | Low | 2048 | 9, hard | 11.7 cm per texel |
  | Medium (default) | 4096 | 9, smooth | 5.9 cm |
  | High | 8192 | 9, smooth | 2.9 cm |
  | Ultra | 8192 | 16 (Poisson), smooth, spread 2.0 texels | 2.9 cm |

  - A new size drops the map, and three draws a new one in the next frame.
    The size stops at the GPU's `maxTextureSize`.
  - The Shadow distance slider is the other lever: a shorter distance puts
    the same texels over less ground. The panel shows the cm per texel.
  - Every tap pattern keeps a tap near the centre. A first Low with four
    taps about an empty middle drew a pole thinner than their spread as two
    thin lines.
- **Checked** on 5274, El Alamein, the South Open Base flag pole's shadow at
  az 240, el 31.5.
  - Low is a solid, grainy line.
  - Medium is smooth.
  - High and Ultra are thin and sharp; Ultra's edge is a little softer.
  - All 71 programs link.
- **Cost**, measured in the Claude pane, which is noisy:
  - The smooth filter costs about the same GPU time as the old hard taps
    (38 ms for both, in the same view).
  - The 8192 map adds about 10 ms. Ultra's extra taps add little on top of
    High.
  - Not measured in the owner's own browser.
- **Not offered:** a 16384 map. This GPU allows it, but the map and its depth
  buffer would take about 2 GB. `?gfxmap=16384` forces it for an experiment.

## Round 11 (2026-11-13): your own shadow in first person

The owner: "is it possible to add player shadow without adding the soldier
model in first person view? third person view has player shadow. idk if it even
makes sense?"

- **Why it makes sense.** In first person you saw everyone's shadow but your
  own, so you looked like you were floating. Many later shooters draw a body
  that only casts in first person, for this reason.
- **How.** The third-person body is already posed and animated every frame in
  first person (`foot-body.js` `syncFootBody`); it was only hidden. Now, with
  `?gfx=1`, its meshes go on `SHADOW_ONLY_LAYER` (27), which the eye never
  draws, and the body stays "visible" so the shadow pass takes it.
  - A trap: three r169's shadow pass tests an object's layers against the
    **viewing** camera's, not the shadow camera's (`WebGLShadowMap`
    `renderObject`). So `createGfxLab` wraps `renderer.shadowMap.render` to let
    the viewing camera see layer 27 for that pass only.
  - The layer is put on every frame while it lasts, so a weapon or kit swapped
    in first person never shows its new meshes to the eye. Each mesh gets its
    own layers back on going third person, dying, boarding, or with the box off.
  - The shadow is the third-person body's: it holds the 3P weapon pose, not the
    first-person arms'.
- **The tuner:** "Own shadow in first person" under EFFECTS, and
  `?gfxownshadow=0`.
- **Checked** on 5274, El Alamein, the sun put at 14 degrees behind the
  camera. The shadow map at the sand where the helmet's shadow should land
  has an occluder 7.2 m up the sun ray with the box on (the helmet, 1.72 m
  high), and nothing with it off. On screen, a head-and-shoulders shadow
  falls ahead of the view.
- **Fonts** went to the TTF in the same session (`features/ttf-menu-faces`).

## Round 12 (2026-11-13): soldiers lit from the wrong side

The owner, with four shots: "Soldier models seem to have inverted shadows? the
shadowside is without shadow, the sunside is with shadow."

- **Cause.** The dynamic combine (`level-shading.js`, `bf-dynamic-lit`) took
  its normal from the raw vertex attribute: `vBfNormal = mat3( modelMatrix ) *
  normal`. On a skinned mesh that is the bind pose, before any bone turns it.
  Measured on a British soldier in a jeep, the raw normal and the posed normal
  pointed opposite ways across the horizontal (a mean dot of -0.71 over the
  sampled vertices; -1 is fully reversed).
  - That gave both halves of the report. The sun term lit the side turned
    away from the sun. The shadow lookup's normal offset pushed into his own
    body on the sun side, so that side read as in shadow.
  - Rigid models (the jeep, the statics) were right all along: they carry no
    bones, so the raw normal is the posed one.
  - It was there before the lighting test too, with the level's own sun
    direction: every soldier's sun term was turned round.
- **Fix.** The vertex patch now takes three's own posed `objectNormal` where
  the basic shader computes it (`USE_SKINNING` or `USE_ENVMAP`: skinned and
  morphed), then the instance's and the batch's own turn (`instanceMatrix`,
  `batchingMatrix`), which the raw attribute also left out.
- **Not touched:** `envmap.js`'s reflection normal (`normalMatrix * normal`).
  It reflects rigid models only.
- **Checked** on 5274, El Alamein, the local soldier in the chase view (C),
  the camera 3 m in front of him. With the sun from the image's right, his
  right-hand side (face, sleeve, trouser leg) is lit, the far side dark, and
  his shadow falls away to the left.

## Round 13 (2026-11-13): eye adaptation

The owner: "when you step into a dark place, the eyes of the player will
gradually adjust the brightness ... It's also important this is dynamic, don't
hard code it to certain parts of the map ... is it when we look at a dark spot
we adjust the eyes, or is it when we walk into a dark spot? a combination?"

- **What it reads.** The world's own frame, after the occlusion and before the
  first-person arms and the HUD (`post-fx.js` METER): a 32x32 grid of log
  luminances, centre-weighted. The middle counts most (where he looks), the
  rest still counts (where he is). Nothing is tied to a place or an object.
- **Look and place, one rule.** In a hangar most of the frame is the interior,
  so the eye opens. A glance out of the door is blown out, then settles if he
  keeps looking. Back outside, the eye closes.
- **How far.** The exposure asked for is (key / frame average) to the power
  `strength` (0.75), held between 0.85 and 2.6. The key is the level's own
  light (`lightLevel`, the light to the 2.2, since the combine lights in
  display space and the frame is linear), so a night level is not lit to day.
  - El Alamein by day: the open view meters 0.30 against a key of 0.29, so
    exposure 1.0 and the daylight look is unchanged.
  - The moonlight preset: the open view meters 0.049 against a key of 0.016,
    so the floor of 0.85; the night stays night.
  - The El Alamein hangar meters 0.012 to 0.033 inside (10 to 25 times
    darker than outside), so the ceiling, 2.6.
- **How fast.** Eased in log exposure (ADAPT): into the dark with a 0.9 s time
  constant, back into the light with 0.3 s, as eyes do (dark adaptation is the
  slow one). Measured walking into the hangar: 0.8 to 2.1 in 0.8 s, 2.5 by
  2.1 s. Back out: 2.6 to 0.9 in 0.8 s.
- **Not annoying.**
  - A camera jump over 25 m in a frame (a spawn, the death cam, a seat across
    the map), or switching it on, sets the eye at once, with no fade.
  - The floor of 0.85: a bright view darkens a little, never much.
- **What it multiplies.** The world only, in the copy back onto the frame
  (GFX_COPY). The first-person arms and the HUD are drawn after it and keep
  their own light; the bloom then sees what the eye sees, so a doorway from a
  dark room glows.
- **All on the GPU.** The grid is averaged into one pixel, ping-ponged frame
  to frame; nothing waits on a readback. The tuner reads it back a few times
  a second (`readRenderTargetPixelsAsync`) for its readout.
- **The tuner:** "Eye adaptation" with the exposure now and its target, "Eye
  strength", and "Eye speed" (a multiplier on both times).
- **A slip, put right:** testing the Moon preset saved it as El Alamein's
  tuner row in the Claude pane's storage. That row was removed, so the pane is
  back on the level's built-in light.
- **Open:** not tried on other levels in the round, or in a battle with
  explosions (a flash meters bright and closes the eye a little).

## Round 14 (2026-11-13): the eye metered off the viewport

The owner, of round 13: "it's a good start ... a bit messy now, and feels a
bit unnatural. Can we make it so the brigthness is adjusted based on the
actual viewport brightness? Like if it's more dark/shadow in the frame than
light it brigthens the eye sensitivity? and it should take a bit longer".
This round replaces round 13's metering and speeds; the rest stands.

- **Why it felt off.** Round 13 already read the frame, but centre-weighted
  and as a plain (log) mean. A doorway or a dark wall crossing the middle of
  the view swung it, and so did a patch of sky or a black corner. It also
  moved in under a second each way.
- **Metering (ADAPT).** The whole view alike: 32x32 cells, ranked by
  brightness into a 48-bin histogram (log luminance -9..3), and the reading is
  the mean of the cells ranked between 30 % and 80 % (`low`, `high`). So the
  reading is what most of the view is: mostly shadow opens the eye, mostly
  sunlight closes it, and the brightest and darkest parts of the view do not
  move it.
- **Slower:** time constants 1.5 s into the dark and 0.65 s into the light
  (about 3.5 s and 1.5 s to 90 %); the tuner's "Eye speed" scales both.
- **A dead zone** (`hold`, 0.15 in log exposure, about a fifth of a stop):
  only the gap past it moves the eye, so it settles and stays put.
- **Key 1.0.** Twenty daylight views at eye height across El Alamein (five
  open spots, four headings) read a median of 0.309 (most 0.22 to 0.51)
  against the level's light of 0.293.
- **Checked** on 5274, El Alamein:
  - Walking into the hangar over 1.5 s: 1.63 on arrival, 2.0 at 2 s, 2.2 at
    5 s, at rest 2.23 (the 2.6 ceiling less the dead zone).
  - Walking back out: 1.24 after 0.5 s, 1.0 at 2.5 s.
  - A hillside in full shade filling the view opens the eye to its ceiling.
- **Cost,** in the Claude pane: GPU 8.9 ms with it off, 9.1 to 9.4 ms on
  (noise-level, at most about 0.3 ms); CPU unchanged. It is all on the GPU:
  two tiny passes a frame (a 32x32 grid, then one pixel) and no readback
  except the tuner's readout.

## Round 15 (2026-11-13): smoke, tracers, muzzle flashes and their light at night

The owner, at moonlight: "the new explosion smoke we added a while ago isn't
affected by the light changes. Also the tracers are very weak at moon light
... I want tracers to be dramatic at night"; then, watching the tests: "the
muzzle flare also look a bit dark no?", and "add light source to the muzzle
flash ... that affects the player, gun, surrounding. don't need shadow".

- **The lingering smoke** (`battle-smoke.js`) and the burning plumes
  (`smoke-plumes.js`) take their tone off the fog's colour, which the tuner
  leaves as the level's, so a moonlit cloud stayed day-tan. Both now take
  `LIGHT_RATIO` (gfx-lab.js): the tuned light against the level's, per
  channel, of an open surface (the ambient and half the sun), to the 2.2.
  At the Moon preset that is (0.036, 0.055, 0.169), the same dim blue the
  ground gets; 1 without the test.
- **The vehicle guns' tracers** (the game's own streak mesh, `TLight_m1` and
  its like, made additive in gun-groups.js) were plain fogged materials: the
  lighting test shaded them like a wall, and at range they faded toward the
  fog's colour. Now:
  - marked `BF_FOG_ONE` 1, as the effects' additive sprites are: no lighting,
    and they fade to black at range (this part with or without the test);
  - drawn 2.8 past white (`GFX.tracerGlow`), as the ricochets' sparks are
    (3.0), so the bloom takes them;
  - dimmed less when widened to stay visible at range: opacity is the
    coverage to the 0.5 (`GFX.tracerFade`; 1 is retail's), so a far stream
    reads as a faint line, not specks (a streak widened 40x keeps 16 %, not
    2.4 %);
  - at least 3.5 px wide on screen (`GFX.tracerPixels`; retail's 2.5).
- **Muzzle flashes and every other added sprite.** Only a sprite blended
  src ONE carried a mark; a flash blended src-alpha onto ONE was shaded like
  a wall. Every effect sprite blended onto ONE now carries `BF_GFX_EMIT`
  (effects.js), and the lighting test leaves it whole.
- **The flash's light** (`combat-light.js`, which already lit the
  surroundings from every gun, cannon and blast, eight slots, no shadows)
  multiplied the lit colour by 1 + light: right by day, nothing on a surface
  the moonlight had cut to a few per cent. The shading now records how far it
  dimmed each pixel from its daylight look (`gfxLightNow`: the generic path's
  ratio, and the dynamic combine's against its own daylight combine), and the
  flash is divided by it: light added to the surface, as it would add by day.
  Unchanged without the test, and much the same by day.
- **The player's own flash on his arms and weapon.** The first-person pass is
  a scene of its own, which the fogged term never reaches. A point light hung
  at the muzzle in the camera's frame (`arms-rig.js` `vmFlash`, 3.5 m, no
  shadow) follows the strongest flash within 3 m of the eye (`OWN_FLASH`,
  set by the combat light's tick, read in hand-weapon.js).
- **Checked** on 5274, El Alamein at the Moon preset:
  - the Spitfire's guns from above the wing: each burst lights the wing and
    the sand around the guns orange, then it falls dark between rounds;
    streaks fly off bright;
  - on foot with the BAR: a large bright muzzle flash, and the gun and sleeve
    catch it, a dark silhouette between rounds;
  - the plane-gun streak material reads additive, `BF_FOG_ONE` 1, 2.8 white;
    at 184 m a widened streak holds 0.53 opacity (retail's rule: 0.28);
  - all programs link.
- **Not checked:** a battle's own blast smoke by eye at night (the flak hook
  feeds the same shader; its colour uniform follows `LIGHT_RATIO`), and
  daylight by eye after this round.

## Round 16 (2026-11-13): the eye biased to the light, stronger flashes

- **The eye's band** (`GFX.eyes.low` / `high`) moved from 30..80 % of the
  ranked view to 45..95 %, toward the bright end. The owner: "the eyes should
  be more sensitive to lighter areas than darker areas, if it's 50/50 now,
  make it like 75/25", then "or 66/33". The reading is half dark where the
  dark share of the view is the band's middle, so the eye goes by the dark
  once about 70 % of the view is dark, where 55 % did before. A half-shaded
  view's band was 40 % shade (and a log mean, so the shade pulled hard); it
  is now 10 %.
  - The key moved with it to 1.2: twenty daylight views (five open spots,
    four headings) now read a median of 0.374 against the level's light
    0.309.
  - Checked: the open desert at 0.95; the hangar, facing either way, still
    opens to the 2.6 ceiling (the interior is nearly all the view).
- **Muzzle flashes stronger** (the owner: "can you make the muzzle flash
  stronger?"): the combat light's rifle flash 2.8 over 10 m (was 1.6 over
  7 m), an MG's 3.0 over 11 m (was 1.8 over 8 m); the light on the player's
  own arms and weapon doubled (`OWN_FLASH.power * 1.6`). Not looked at by eye
  after the change.
- **A bomb's release** no longer flashes, and a bomb let go too low now hurts
  its own plane: `features/plane-bombs-and-torpedoes/BUILD.md` section 9.

## Round 17 (2026-11-13): the tracers that "despawn mid air"

The owner: "it seems like they dissapear when I shoot with the spitfire for
long enough ... there's like a point where the tracers dissapear all at once
in a long burst, then sometimes comes back for a moment", and "maybe it's
when there's 64 bots?". And: "These should travel far and be very bright at
night. Like they need to be thicker".

- **What it was: the guns run dry.** The Spitfire's `SpitfireGuns` carry one
  magazine of 900 rounds and no spare (`magSize 900`, `numOfMag 1`, the
  game's own data), fired at 20 a second: 45 s of trigger. Empty, no new
  streak leaves the guns, and the ones in flight are gone within their 5 s,
  so the stream ends at once. A few rounds back is the airfield's resupply.
  That is retail's rule, kept; whether the page should give planes more
  rounds is the owner's call.
- **Ruled out, measured** on 5274, El Alamein, a Spitfire's long bursts, with
  scene add/remove instrumented:
  - no streak ends early: every one lives its round's 5 s `timeToLive` and
    flies 2,097 m into an empty sky, with no bots and with 64;
  - no cap on streaks in flight: 100 at once with no bots (all rounds
    counted), 34 drawn ones with 64 (one round in three is a tracer,
    `tracer.interval 3`, both times);
  - every streak in flight is drawable (visible, on layer 0, in the scene,
    opacity well above 0) on every 100 ms sample through a 10 s burst;
  - the guns fire a steady 20 rounds a second for 30 s with 64 bots: no
    overheat, no stall; frame rate does not change the cadence;
  - in flight, a streak's opacity follows its distance from the camera
    (1.0 at 28 m, 0.6 at 100 m, 0.36 at 280 m): the range dimming reads the
    right camera.
- **Further, thicker, brighter** (the test only):
  - no fade into the fog (`GFX.tracerFog` false, gun-groups.js): the fog
    began at 300 m and halved a streak by 1 km;
  - at least 5 px wide on screen (`GFX.tracerPixels`, was 3.5);
  - 4.0 past white (`GFX.tracerGlow`, was 2.8);
  - a tail 2.5x the engine's (`GFX.tracerLength`, round-launch.js; a
    Spitfire's 8 m streak is 20 m): the round is the streak's head, so the
    hit test is untouched.
  - Checked: from 220 m off the line of fire at moonlight, every capture
    through a burst shows a line of four or five bright streaks running far
    across the dark ground. All programs link.

## Round 18 (2026-11-13): tracers flew tail first

The owner, on a side view of a Spitfire's burst: "it seems like the tracer
texture is flipped the wrong direction no? The lightest yellow part should be
forwards, and the red thinner streak should be at the back".

- **Cause** (with or without the lighting test). The baked streak
  (`TLight_m1`) has its bright head at its origin and its 1 m tail at +Z
  (the exporter's Z mirror). `spawnTracer` (round-launch.js) aims +Z behind
  the round, but `advanceTracers` (projectile-flight.js) re-aimed every
  streak ahead each frame on the two paths that turn a round in flight: the
  local ballistics (`tracer.law`, which a plane's guns fly) and the falling
  round (`tracer.gravity`). Right for the centred, symmetric stand-in
  cylinder; tail first for the baked streak.
- **Fix:** `streakAim` aims the baked streak behind (-1) and the cylinder
  ahead (+1) on both paths.
- **Checked** on 5274, El Alamein, a parked Spitfire's burst: the model runs
  from z 0 to +1; every flying streak's +Z now has a dot of -1 with its
  velocity (it was +1); side-on at moonlight the bright yellow head leads and
  the thin red tail trails.

## Round 19 (2026-11-13): volumetric fog and rays toward the sun

The owner: "in Godot ... something called volumetric fog, which means you can
create god rays ... would look really nice in sunsets and such. Give me some
adjustments in that lighting debugging menu", then "the height of the fog
too, like starting and end point, then strength/density, then how much light
is absorbed in the fog or whatever? maybe some more".

- **The march** (post-fx.js `GFX_VOL`, after the world's draw, before the
  arms): each pixel of a small buffer walks its view ray from the eye to the
  surface (or the range, past the sky), and at every step reads the sun's
  shadow map (buildings, hulls, trees) and the traced terrain shadow
  (hills). Lit air scatters the sun toward the eye by a Henyey-Greenstein
  phase (`glow`); all of it scatters some of the sky's light (`sky`). The fog
  fills a band of air above the ground under each step (the terrain map's
  height), from `bottom` to `top` with a soft `fade`, broken into drifting
  `patchiness`. Out: the light it adds and its optical depth; the frame is
  dimmed by that (`absorption`) and lit by this. A depth-aware blur
  (`VOL_BLUR`) smooths the steps' jitter without a shaft bleeding onto a
  wall in front of it.
- **Rays toward the sun** (in the same pass): the open sky near the sun,
  walked toward it from each pixel and weighted by nearness, so silhouettes
  cut dark streaks into a bright fan. Added because the march's shafts are
  small against a long view: measured, a hangar's sunset shadow took 24 %
  (68 against 89) off a 120 m line of sight that stayed in it for its first
  21 m, about what that geometry predicts (18 %). Side-on and through gaps
  the march reads; looking into a low sun the rays do.
- **The tuner's VOLUMETRIC FOG section:** on/off; Density; Fog bottom and
  top (m above ground) and Fade above top; Sun shafts; Glow toward the sun;
  Sky light in the fog; Absorption; Range; Patchiness and Patch size; Rays
  toward the sun, Ray length, Ray falloff; Fog tint; Quality (16, 32 or 64
  steps a ray). All of it is the level's row (`vol`, kept and in Copy), and
  the Noon, Sunset and Moon presets each carry their own fog. The panel now
  scrolls.
- **Its own resolution:** the frame's halved until it holds about 300k
  pixels, so its cost holds whatever the screen.
- **Debug:** `GFX.vol.debug = true` (console) draws the fog's own light
  alone, x4.
- **Checked** on 5274, El Alamein (no bots):
  - every program links;
  - the march reads the shadows: in the fog-only view, a line of sight in
    the hangar's shadow reads 68 with shadows on and 89 with them off; two in
    open sun read the same either way;
  - at the Sunset preset (sun az 240, el 8), from 30 m behind a palm clump
    looking into the sun: shafts break through the fronds and fan down
    across the trunks, at 1280x720 and at 2000x1300;
  - cost, GPU: at 1280x720, off 7.5-8.2 ms, 32 steps +2.2, 64 steps +7.5
    (16 steps saves little: the rays are a fixed share); at 2000x1300
    (4000x2600 drawn) with the pixel budget, within noise (13.6 on, 14.3
    to 14.6 off).
- **Open:**
  - the defaults are a first guess: on by default, a light haze at noon;
  - the test sun (el 8) was not where El Alamein's sky paints its disc, so
    the rays' fan sat on orange sky rather than on the sun's own glow; with
    the sun lined up on the sky's (the tuner's job) they should read more;
  - not looked at on a night level, or in an interior with light through a
    window (the owner's reference picture).

## Round 20 (2026-11-13): the fog's edges at the frame's resolution

The owner, with a shot of a Spitfire against a sunset: "is there a way to
increase the resolution of the fog? it looks very pixelated where the fog is
behind object, shouldn't the resolution match the resolution of the
viewport?", then "can you blur it or something if it's too heavy?"

- **Cause.** The fog is marched in a small buffer (an eighth of a 4000x2600
  retina frame under `auto`) and was read back with a plain bilinear
  stretch, which mixed a near silhouette's fog with the far sky's: a
  stepped halo round the plane. The fog itself was already blurred.
- **Fix: a joint bilateral upsample** (`GFX_APPLY` `volAt`): each pixel of the
  frame takes the four fog texels round it, weighted by where it falls
  between them and by how near each texel's depth is to its own; with none
  near (a thin pole), the closest. Edges come out at the frame's own
  resolution while the march stays small.
- **A resolution setting** (`GFX.volResolution`, the tuner's Resolution
  buttons, kept per browser like the shadow quality, `?gfxvolres=`): `auto`
  (about 300k pixels), `half`, `full`.
- **Checked** on 5274, El Alamein at 2000x1300 (4000x2600 drawn), the
  owner's own fog settings, a parked Spitfire against the sunset: at the
  canvas's own resolution the wing and the propeller blades cut cleanly
  against the fog, with no blocks. All programs link.
- **Cost** at 4000x2600, 32 steps, against 10.8 ms off: `auto` +3 ms,
  `half` +20 ms, `full` +70 ms.

## Round 21 (2026-11-13): H hides the tuner; every level checked

- **H** (the page's cinematic view, map.html `setCinematic`) now hides the sun
  tuner (`#gfx-sun-tuner`) with the rest of the HUD, and its marker ring in
  the sky (gfx-lab.js tuner `tick`). The key no longer waits on a focused
  slider, checkbox or colour well, which the tuner leaves focused after use;
  only a text field still takes an H as a letter. Checked: H hides both, H
  again brings them back, and H from a focused tuner slider toggles too.
- **Every level of the three packs** (the owner: "make the suntuner work for
  all maps, all expansion packs"). Nothing in the lab is El Alamein's but its
  one stored sun (`GFX.sunByLevel`); every other level starts from its own
  light and keeps its tuning under its own name. Loaded one after another in
  an iframe on 5274 with `gfx=1&suntune=1`: all 35 (20 vanilla, 6 Road to
  Rome, 9 Secret Weapons) start the lab and its tuner, read their own sun
  (from Peenemunde's 5 degrees to Mimoyecques' 56), have the shadow map and
  the terrain trace ready, link every program, and raise no error.


## Round 22 (2026-11-13): the cockpit drawn late, the water splash twice

- **The cockpit came in 0.5-1 s after getting in** (the owner: "is there a
  way to have that in the cache ... or it being rendered in when you are
  close to a vehicle?"). The interior was fetched, grafted, painted and its
  programs compiled on entry. map.html `prewarmCockpits` now does that work
  (`loadCockpitSwaps` with `prepareCockpit`, grafted hidden) for any vehicle
  within 40 m of the camera, one vehicle per half second, once per vehicle.
  Getting in then finds it ready. Measured on El Alamein: a cold entry (a
  Bf 109 never neared) took 439 ms to `__cockpitReady`; a Spitfire stood
  beside for 3 s took 4 ms.
- **Two splashes 0.5-1 s apart in water.** One round makes one hit and one
  `e_RichoWater`; the second splash was its base mesh, `Fx_richoWaterBase`,
  whose `alphaOverTime 0/1|50/0.2|100/1` fades it and brings it back at full
  over its 2 s life while it grows to 4x. Retail cuts it at its alpha test
  (IMP-4); within 100 m that cut is lifted here (DL-12), so the return
  showed as a second, bigger splash. effects.js `PARTICLE_TUNES` now gives
  it `0/1|45/0.75|100/0`: one splash that fades as it grows.
- **Its shading.** The splash mesh is additive, and the dynamic combine
  (level-shading.js) lit it by its normals, dark on one side. Additive
  effect meshes now compile with `BF_GFX_EMIT` (program key `|emit`) and
  take flat light, as the additive sprites already did.
- **Faster** (the owner: "the water splash is super slow, probably have to
  be sped up 3x or 2x"). effects.js `BUNDLE_PACE` fast-forwards a whole
  bundle: its emitters' clocks and every particle it spawns (motion,
  gravity, growth, fade) run at that many times real time, so it keeps its
  shape. `e_RichoWater` first played at 2.5x as a whole (its particles gone
  0.7 s after it starts, 2 s before), measured with the new test hook
  `__playEffect('e_RichoWater', [x, 16, z])`.
- **The ripples apart from the splash, and their pace** (the owner: "the
  ripples and the water splash appear in different places ... the splash
  should be slightly faster, and the ripples be slower, maybe half the
  speed"). The ring (`Em_RichoWaterImpact`, `watermesh_ring_m1`) is placed
  1 m under its hit (`relativePositionInUp -1`) and carries
  `moveToWaterSurface 1`, which the page never read: it drew at y 15 under
  water at 16, and through the water it showed a metre nearer than the
  column. effects.js now lifts every particle of an emitter with
  `moveToWaterSurface` to the level's water plane at spawn (`EffectPlayer`
  takes `waterLevel`, map.html hands it the collider's). `BUNDLE_PACE` now
  takes a pace per emitter: `e_RichoWater`'s column and spray at 3x
  (0.67 s), its ring at 1.25x (0.64 s, twice as long as before). Checked
  frozen mid-play (new hook `__effectsTimeScale(0)`): the ring is centred
  at the column's foot, both at (1212, 16, -804); no effect faults.
- **The spray dropped** (the owner: "there is a third splash I see that
  goes downwards? can't that be disabled?"). `Em_RichoWaterSprite`'s
  sprites leave the surface at 2 m/s, fall at once under sprite gravity and
  sink 4 m under the water as they fade (measured frozen: y 16 to 12.3),
  seen through the clear water as a splash going down. effects.js
  `DROPPED_EMITTERS` leaves that emitter out of the library; only
  `e_RichoWater` carries it. A splash now spawns two particles, the column
  and the ring; no effect faults.

## Round 23 (2026-11-13): the owner's light for every vanilla level

The owner tuned all 20 vanilla levels with the tuner and handed over its Copy
rows ("these are the settings for the base maps"). They are `GFX.sunByLevel`
now, verbatim: the sun's azimuth and elevation, the LIGHT tints and strengths,
the shade, the shadow radius and the fog for each. A row saved by the tuner in
a browser still wins there, and Reset returns to these.

A level change used to keep the last level's shade, shadow radius and fog
wherever the new level's row was silent (`setLook` sets only what a row
names), so a Secret Weapons level loaded after Bocage would have kept Bocage's
fog. Each level now starts from the lab's defaults before its row is applied.

Checked on 5274 in a browser with nothing saved: Berlin opens with sun 0.81,
ambient 1.35, shade 0.55; Bocage with the sun at 159.8 / 27.8, ambient 1.58,
shade 0.76 and its own fog (density 0.001, patch 39, ray decay 0.947).

## Round 24 (2026-11-13): one FOG section, and a ground fog that lies like a blanket

The owner: "I want real fog control ... the distant main fog, its density and
range I guess, maybe even tint? and also the secondary volumetric fog that was
supposed to have a start and end height so I can have like pretty low hanging
morning fog, that looks like a soft blanket on the map", with a photo of mist
pooled in a field at sunrise, then "make it to one fog controller section ...
I still want the volumetric god rays", and a 3D noise density
("NoiseTexture3D") for the fog.

Why the old fog could not do it: its band was measured from the ground under
each point (`ter.a`), so it hugged every hill at the same thickness instead of
filling the low ground, and the march ended at its 160 m range, so it never
reached the distance.

- **Distance fog** (`GFX.fog`: `start`, `end`, `amount`, `tint`). The level's
  own linear fog, its range and tint set in `level-sky.js` `applyFog` (so the
  water's fog follows), the level's own range kept in `FOG_HOOK.base` and
  shown; null start and end are the level's ("Level's range" puts them back).
  `amount` is the most it covers: `heightFogC.x` in the fog chunk
  (`post-fx.js` `installHeightFog`), applied only where the uniform is set (y
  1), since the sky's and water's shaders share the chunk without it. The
  water's own fog does not take `amount`. The tuner moves the existing Fog
  object rather than making a new one.
- **Ground fog** (`GFX.ground`: `density`, `bottom`, `top`, `soft`, `billows`,
  `billowSize`, `light`, `far`, `tint`), in the fog pass (`post-fx.js`
  GFX_VOL). A layer between two heights over the whole map, measured from the
  level's base (`VOLUME.base`: its lowest ground or its water, whichever is
  higher; Bocage 10 m, Kursk 72 m), thinning to nothing over `soft` m above
  the top and below the bottom. Its depth along each view ray is the
  profile's integral (`gfF`), out to the surface or, past the sky, to `far`:
  no march, so it reaches the horizon for nothing. The billows are a drifting
  3D noise averaged over the stretch of the ray inside the layer (8 samples,
  denser near the eye), so near billows are seen and far ones blend into a
  blanket. It is lit as a white surface under the level's own light (the
  combine's x2), brighter and warmer toward the sun, and the light shafts'
  march adds the sun's shafts through it within their range. 0 density by
  default: no level's look changes until it is set.
- **Light shafts**: the old volumetric fog and god rays, as they were.
- **The tuner**: one FOG section (Distance fog; Ground fog; Light shafts), a
  Mist preset beside Noon, Sunset and Moon (sun 6 degrees, warm light, ground
  fog 0.05 to 6 m with a 7 m soft edge), and every value in the level's
  saved row and in Copy (`fog`, `ground`). A level change and Reset start
  every fog value from the lab's defaults.

Checked on 5274: Bocage with Mist from the windmill hill, the low fields
under a white layer to the horizon with the hedges and trees standing out;
from its start camera, mist along the river with the bridge standing out of
it; inside the layer a milky whiteout with a tree fading out at a few dozen
metres. Kursk with Mist at dusk: pink-lit mist in the hollows behind dark
pines, the frame about 7.7 ms on the GPU. The distance-fog values move the
scene's fog (start 50, end 400, a blue tint, then back to the level's
200-1400). 93 programs link; the console has only the usual failed resource
loads. Kursk opened after Bocage with no ground fog (the reset).

## Round 25 (2026-11-13): the lighting is the map page's standard

The owner: "make the new lighting system standard now, which means we don't
need the extra url tag, only when we wanna change the settings we already set
we need that url ... remember to disable all the shadowmaps that were baked
into objects. I think with the terrain we have no option than to keep the
baked shadows as it's baked into the ground texture files, that's ok."

- **On by default on the map page.** `map.html` sets `window.BF_GFX_DEFAULT`
  in a plain script before any module runs (the post chain reads `GFX.on`
  when it is built), and `GFX.on` is true there unless `?gfx=0` (or `off`).
  `?suntune=1` still adds the tuner and is the only switch needed to change
  the light. Replays play in the map page and get it too.
- **Other pages keep the authored light.** The model browser (`index.html`)
  and `kits.html` import modules that read `GFX.on` but never install the
  lab's shader chunks, whose uniforms the lit combine would then reference
  undeclared; they set no flag, so `GFX.on` stays false there (checked:
  false on `index.html`). `?gfx=1` still forces it on any page.
- **The objects' baked shadows are off** under the lab, as since round 1: the
  statics' lightmap atlases are never bound (`level-shading.js`
  `bindLightmaps`, the only path that sets a `lightMap`) and neither is the
  ground's baked shade under objects (`bindTerrainShade`); every object takes
  the live combine with the sun's real shadow. Checked on Battle of the
  Bulge: 0 of 11,432 meshes carry a lightmap. The terrain keeps the shading
  baked into its own textures, as the owner said.
- **Cost**, Battle of the Bulge at its start camera, no URL switch: 117 to
  119 fps, the GPU 4.2 to 7.9 ms a frame, every program linked.

## Round 26 (2026-11-13): ten rows again, with their fog

The owner handed over ten rows tuned with the round 24 fog controls:
El Alamein, Berlin, Gazala, Battle of Britain, Stalingrad, Market Garden,
Omaha Beach, Kharkov, Guadalcanal and Telemark. Each row now carries its
distance fog (`fog`) and its ground fog (`ground`) beside the light. They
replace the round 23 rows in `GFX.sunByLevel`. Telemark had no row before.
`setLook` already applies a row's `fog` and `ground`.

## Round 27 (2026-11-13): the ground fog to the horizon, and calm far billows

The owner, with three shots, two from a Spitfire over El Alamein: "the
morning fog glitches out on far distances, against the skybox I assume? Can
you also do what you did to the god rays to get the flickering hard edges
smoother on the morning fog".

- **The band at the horizon.** The ground fog cut every ray at its reach
  (1500 m), counted from the eye. From 140 m up, a ray just under the horizon
  crosses 1500 m of air before it comes down to the layer, so it took no fog.
  The sheet stopped in a hard line short of the horizon with bare skybox
  under it. The debug view (`GFX.vol.debug`) showed the cut-off.
  - **Fix:** the reach is now counted from where the ray enters the layer,
    soft edges included (`post-fx.js` `GFX_VOL`). A pixel with no surface
    runs on to the horizon. That means the sky, which draws no depth, and
    land over its last 15 % to the far plane, which fades into open air so
    the two meet without a seam.
  - Standing in the fog, the ray enters at the eye, so the reach is what it
    was and the tuned rows look as they did.
- **A thin dark line at the horizon.** Once the sheet reached the horizon,
  the skybox's own darker horizon strip showed between it and the haze.
  - **Fix:** seen from above the layer, an open ray that is level, or up to
    about a degree above level, takes the fog of a ray just under the
    horizon, fading out. The sheet now melts into the haze.
- **The billows.** The noise goes down to 5 m wavelengths on most rows
  (`billowSize` 5). It was read at 8 points a pixel out to 1.5 km, so far off
  each pixel spanned many billows and the pattern aliased into hard-edged
  specks that crawled as the view moved.
  - **Fix:** each of the noise's three octaves fades to its average once its
    billows are narrower than 2 to 6 texels of the fog's buffer at that
    distance (`gfBillow`, `groundPix`). The billows' contrast fades with the
    largest octave.
  - Near billows are as they were; far ones thin into a smooth blanket that
    the blur and the depth-aware upsample already keep soft. This is the
    same treatment the light shafts get.
- **Checked** on 5274, El Alamein with the owner's row, at 1280x800:
  - **From 140 m:** the debug view shows the sheet running unbroken to the
    horizon, and the composed frame has no band or line there.
  - **At 26 m, inside the layer:** the fog reads as before.
  - **At 63 m, on a ridge above the layer:** the sheet lies in the low
    ground at the horizon.
- **Not checked:** the flicker over time was judged from the cause and the
  fix, not measured frame to frame.
- **Note:** seen from the air, the fog now covers more than it did. It
  reaches the horizon where it used to stop 1.5 km out, so a dense row reads
  as a sea of mist from a plane.

## Round 28 (2026-11-13): the ground fog's reach is 390 m everywhere

The owner: the far fog still glitched after round 27, but "taking it down to
390 m Reach helped a lot", and asked for 390 m on every map. Done:
- every `GFX.sunByLevel` row with a ground fog, which is the ten from
  round 26;
- the lab's default (`GFX.ground.far`, 1500 before);
- the misty-morning preset.

El Alamein's row is the owner's new one. It differed from the old one only
in the reach. A row the tuner has saved in a browser still wins over the
table there; the tuner's Reset brings back the table's.

## Round 29 (2026-11-13): Battleaxe

The owner's new Battleaxe row: distance fog to 670 m and a ground fog of
0.011 from -20 to 26 m, soft 19, reach 390. It replaces the round 23 row.

## Round 30 (2026-11-16): the effects under the ground fog

The owner, with a scoped shot of bullet holes standing out clean in the mist:
"smoke and bullet hole textures, probably more are not affected by the ground
fog effect we made ... or is it the global distance fog?"

- **Cause.** Not the distance fog: the effects' materials keep `fog` on and
  take it. The ground fog and the volumetric light are a post pass
  (`post-fx.js` `afterWorld`, `GFX_APPLY`), laid on in one composite with the
  occlusion. The late effects (`map.html` `hideLateFx` / `drawLateFx`: bullet
  holes and the other mesh decals, battle smoke, plumes, rocket trails) are
  drawn after that pass so the occlusion does not darken the smoke (Round
  15), so they missed the fog too.
- **Fix.** `afterWorld(camera, { split: true })` when there are late effects:
  the fog's march still runs off the solid world's depth first, but the
  composite lays only the occlusion. The new `fx.afterLate(camera)`, called
  after `drawLateFx`, lays the fog and the eye over the world and the effects
  alike. Without late effects the single combined pass is unchanged.
- **How it reads.** A bullet hole sits on its wall's depth, so it takes the
  wall's fog exactly. Smoke writes no depth, so it takes the fog of whatever
  lies behind it: smoke in front of a far wall is fogged as far as that wall
  is, a little more than it should be. The eye now meters the frame with the
  effects in it.
- **First try broke the frame** (the owner: "you removed everything ... the
  first person weapon and the fog, both fogs"). `blit` leaves the renderer on
  the last target it drew, and the split pass looked up the frame's target
  after the fog's march had drawn into its own. The frame, the late effects,
  the eye pass and the first-person weapon all went into the fog's buffer, and
  the screen kept the bare world. Now `afterWorld` takes the target before any
  pass and hands it to `finishFrame`; with no occlusion it puts the target
  back itself.
- Checked: Stalingrad with the fog back on the spawn view (muted). The weapon
  and the effects in the mist are the owner's to judge.

## Photo skies: El Alamein's, and in the SKY list (2026-11-17)

The owner, with six faces of Poly Haven's `kloofendal_48d_partly_cloudy_puresky`
(CC0, `~/Claude/kloofendal_48d_partly_cloudy_puresky_16k`, 2048 px): "can you
add this to el alamein, but also put it as a general choice in the suntuner?"

- **The catalog** is `viewer-4x/custom-skies.js`: `CUSTOM_SKIES` (label, folder,
  where the photo's sun is) and `LEVEL_SKIES` (a level's own photo sky:
  `el_alamein`). The faces are in `maps/_shared/skies/<dir>/{px,nx,py,ny,pz,nz}.jpg`.
- **Face order, by matching edges.** The files' names are not the cube's:
  Kloofendal's faces join front, `02_left`, back, `04_right` going right
  (edge differences under 1 of 255 on those pairs). Three flips a cube's x,
  so with the front at world -z: `nx` (+x) = `02_left`, `px` (-x) =
  `04_right`, `pz` = back, `nz` = front, and up and down turned 180 degrees
  (as Berlin's top). The first try followed the names and showed a hard seam
  at the corners.
- **Its sun** is at azimuth 240, elevation 69.5 (the brightest 0.01 % of its
  pixels, in the tuner's angles). El Alamein's light already came from 239,
  so the sky is not turned; its tuned row's elevation goes from 27.5 (the old
  sky's sun) to 69.5, so the light comes from the sun in the picture.
- **El Alamein** draws it as its background cube, the way Berlin draws its
  own (`level-sky.js` `cubeOf` / `loadSky`, `level-load.js`). Loading a cube
  no longer frees the water's textures and the reflection cube with the sky
  (`disposeSkyOnly`); the old path disposed them for Berlin and every level
  with no sky mesh, and three uploaded them again.
- **The tuner's SKY list** has a "Photo skies" group (`custom:<id>`), drawn by
  `level-sky.js` `useCustomSky`: the level's sky mesh and cloud layer hide
  under it, and "Level's own sky" puts them (or the level's own cube) back.
  "Use this sky's light" puts the light on the photo's sun alone
  (`borrowLight({ customSun })`); the colours and fog stay the level's. On a
  level whose own sky is a photo one, the level's original sky is in its
  pack's group, marked "(original)".
- Checked on 5274: El Alamein loads the photo cube, the corners at azimuth 45
  are seamless, the tuner's ring sits in the photo's sun glare. The original
  El Alamein sky, the photo sky and "Level's own" switch back and forth. On
  Stalingrad the photo sky hides the sky mesh, the light goes to 240 / 69 and
  comes back to 236 / 28 with "Level's own sky".
- A sun row saved in this browser for El Alamein (`gfxSun.v1`) still wins
  over the new 69.5 until "Level's sun" is pressed.

## The ground fog: the distance fog swallows it, and the effects take their own (2026-11-21)

The owner, on El Alamein: the ground fog drew a dark stripe where it blended
into the distance fog, and it cut up the smoke and other effects (screenshots
with it off and on: a plume under the plane gone with it on).

- **The stripe.** The screen-space ground fog (`post-fx.js` `GFX_VOL`) knew
  nothing of the level's distance fog, so where that fog had already taken
  the view the ground fog laid its own sheet over it, of another shade, and
  the two met in a seam. Now the ground fog gives way to the distance fog:
  along each ray's stretch inside the layer, the share the distance fog has
  not covered (`1 - smoothstep(near, far, depth) x amount`, the fog chunk's
  own law) is averaged with the billows and multiplies the fog's depth. On
  El Alamein from 45 m over the flats the old sheet stood out with a hard top
  edge against the far ridges; the new one fades into the haze. From 300 m it
  adds nothing at the horizon (the frame equal to one with the ground fog
  off); the line left there is the distance fog against the sky, as without
  the ground fog.
- **The effects.** They write no depth, so laid over them from the world's
  depth the fog was the fog of the ground behind them: a plume 80 m off took
  400 m of fog and vanished. Now the occlusion and the fog go on the world
  before the late effects (`fx.afterWorld` with `split`; only the eye after
  them), and each effect takes the ground fog between the eye and itself in
  the fog chunk (`GROUND_FOG_FX`, `installHeightFog`): the same layer and
  integral, no billows, swallowed by the distance fog the same way, switched
  on only around the late effects' draw (`fx.lateFog`, map.html
  `drawLateFx`). A material that adds light (additive, or a custom blend onto
  One) is only dimmed (`GF_ADDITIVE`), a premultiplied one keeps its alpha
  (`GF_PREMULT`, map.html `tagLateFog`); the rest blend toward the fog's
  colour. A building-smoke column 60 m ahead in the mist read about the same
  with the ground fog on as off.

Not checked: on the owner's screen in flight, and the battle smoke and
plumes that join the late roots later (they ride the same fog chunk when
their materials are fogged).

Published as version f6f56b4d (2026-11-21, the owner: "publish it"): post-fx.js and map.html read back from the live site byte for byte.

### Sunflowers, pure sky (2026-11-23, not published)

The owner: "make this a new skybox option in the &suntune=1 and call it
sunflowers_puresky". Poly Haven's `sunflowers_puresky` (CC0), six 2048 px
faces from `~/Downloads/skybox/sunflowers_puresky_16k` (the same export as
Kloofendal's: `01_up` .. `06_down`), installed in
`maps/_shared/skies/sunflowers_puresky/` by Kloofendal's recipe, which was
checked against Kloofendal's installed faces first (pixel-identical): `02_left`
nx, `04_right` px, `03_back` pz, `05_front` nz, up and down turned 180. The
`custom-skies.js` entry puts it in the tuner's SKY list as "Sunflowers, pure
sky", with its sun at az 233.6, el 42.5: the densest saturated patch on the
faces, where the game draws the sun.

That measure gives Kloofendal az 221, el 48 (the sun on its up face's edge),
not the recorded 240 / 69.5; the recorded one is left as it is.

### Twelve more photo skies, and turning a sky (2026-11-23, not published)

The owner: "add these too as a custom skybox option. ... the skyboxes must be
able to be rotated. There shouldn't be any duplicates ... name them
differently, they are graded differently."

Thirteen Poly Haven `*_puresky_16k.zip` exports (CC0), six 2048 px faces each,
installed by Kloofendal's recipe into `maps/_shared/skies/<id>/` (about 1 MB a
sky, 15 MB in all): `kloofendal_43d_clear`, `farm_field`,
`industrial_sunset_02`, `evening_road_01`, `kloppenheim_03`, `kloppenheim_07`,
`mud_road`, `rocky_ridge`, `table_mountain_1`, `table_mountain_2`,
`wasteland_clouds`, and `kloofendal_48d_partly_cloudy_b` ("Kloofendal, partly
cloudy (regraded)"): this zip's Kloofendal differs from the installed one by
33-93 of 255 a pixel on every face, so it is a second entry. The Sunflowers zip
is byte-identical to the faces installed earlier the same day, so it is not
added twice. Each `sun` is measured as Sunflowers' was.

**Turning a sky.** The SKY section has a **Rotate** slider (-180..180 degrees):
`level-sky.js` `setSkyYaw` sets three's `scene.backgroundRotation.y` on any
cube background (a photo sky or a level's own cube); a new pick or a new level
starts at 0. For a cube texture three's background shader samples
`Ry(yaw) * (-x, y, z)`, so the photo's sun moves by `+yaw` in the tuner's
azimuth (`custom-skies.js` `turnedSun`), and "Use this sky's light" lends the
turned sun. Reflections that render the scene turn with it.

Checked on El Alamein (`?suntune=1`): the list holds 14 photo skies and each
of the 12 new ones loads; Industrial Sunset at 0 and at 180 degrees shows blue
sky and then the warm sunset side in the same view.

### Sky fade into the fog colour (2026-11-23, not published)

The owner, with Coral Sea's photo sky (its own reflected sea and horizon line
showing over the fogged ocean) and the El Alamein sky he gradient-mapped by
hand in Photoshop: "a straight gradient map from the levels fog color ...
match the fog color parameter, then a start and end height values ... I want
the far distance to blend into the fog so it becomes less obvious it's a
skybox ... as a default for all maps find a good balance."

`sky-fade.js`: the sky mixes toward the level's fog colour by the view's height
above the horizon: all fog colour below `skyStart` degrees, the sky untouched
above `skyEnd`, a smoothstep between, at most `skyAmount`. The colour is the
one `level-sky.js` `applyFog` draws the distance fog in (the level's, or the
tuner's own colour and tint), so the map's fogged far edge and the sky meet in
one colour. Three skies take it from one pair of shared typed arrays (three
keeps those by reference when it clones uniforms): a cube background (photo
skies, Berlin's) through three's `backgroundCube` shader, patched once at load
(`installSkyFade`); a level's sky dome and its cloud layer (`fadeSkyMaterial`).
It is on for every player, with or without the tuner.

**Default for every level: fog colour up to 0 degrees, clear from 10, strength
1.** Below the horizon the sky is all fog colour (a photo sky's own sea and
horizon go), and the photo's band of small far clouds just above it melts into
the haze. The tuner's FOG section has the three sliders under "Sky fade into
the fog colour" and a **Default fade** button; the values go in the level's row
(`fog.skyStart`, `fog.skyEnd`, `fog.skyAmount`).

Checked: Coral Sea with the Sunflowers sky, from the Hornet's deck at the
horizon, off and on (the far cloud band and the photo's horizon line fade into
the fog); Kursk's sky dome and clouds at an extreme (30 to 60 degrees) turn to
its fog colour, so that path works too. No shader errors.

### Copy carries everything (2026-11-24, not published)

The owner: "does the copy paste include the custom skybox I chose?", then
"every parameter and selection MUST be copied over when clicking copy!".
Before this, Copy left out the SKY section, the EFFECTS switches, the eye's
sliders and the two quality choices. The row now also has:

- `sky: { id, yaw, useLight, level }`: the photo sky up (a `custom-skies.js`
  id, or the level's own), its turn, "Use this sky's light", and another
  level's sky when one is borrowed (its scene key). A level whose row names a
  photo sky loads with it as its own sky, turned, its sky mesh and clouds
  hidden (`level-sky.js` `cubeOf` through `gfx-lab.js` `levelSkyRow`); the
  SKY list's "Level's own" goes back to it. A borrowed level's sky is copied
  but not yet put up by a row.
- `fx: { shadow, terrain, ownShadow, ao, blast, apply, vol, eyes, eyeStrength,
  eyeSpeed, quality, volResolution }`: every EFFECTS switch and the eye's two
  sliders, put back when a level loads with them (`applyFx`; a level without
  them takes the defaults, so the last level's do not stay). `quality` and
  `volResolution` are copied for the record but stay each player's own GPU
  choice (kept per browser): a row does not set them.

Each of these now also saves the tuner's stored row as it changes. Checked on
Coral Sea: Farm field picked, turned 45, its light on, AO off, Copy gave
`sky: {id: "farm_field", yaw: 45, useLight: true, level: null}` and the `fx`
block with `ao: false`; reloaded, the level came up with Farm field turned 45
as its own sky and AO off, and Copy gave the same.

## The eye in a vehicle (2026-11-24, published as 81ba8884)

The owner: "inside all vehicles: common issue is that the eye adaption in
&suntune=1 get sat to max brightness so you don't see anything outside
because the insides are often dark ... maybe the game ignores the cockpit
geometry so it still can adapt to dark spots if we drive for example a tank
into a hangar".

The eye's meter (`post-fx.js` METER/ADAPT) read the whole frame, and in a
first-person seat most of the frame is the dark interior, so the eye opened
until the vision slit, the canopy or the periscope burned white. Now, seated
in a vehicle's first-person view (`map.html` sets `postFx.eyeNear` to 3 m;
0 on foot, in a chase view or dead), the meter reads the world's depth too and
leaves out every read nearer than 3 m: the cockpit, the hull's inside, the
gun's breech, the slit's frame. A hangar's walls, a building beside the road,
a tree line all lie past it, so driving into a hangar still opens the eye.
Each grid cell carries the share of its four reads that are far and their
luminance; ADAPT weighs the histogram by that share. A view with less than
8 % past the cut (`EYE_FAR_MIN`: nose against a wall) reads whole, as before.
On foot nothing changes: a dark room's walls are near, and they should open
the eye.

Checked on a WebGL context with both shaders as built (both programs
runnable): a frame three quarters dark interior at 2 m, a quarter bright
desert at 50 m. Without the cut the reading was 0.054 and the eye opened to
3.3x; with it, the reading was the desert's 4.0 and the eye closed. In the
game, from a Sherman's driver seat, the slit shows the desert and the towers
exposed (it had burned white).

### Seven more photo skies (2026-12-05, published)

The owner: "integrate and publish these new skyboxes where we can select from
the suntuner like the other skyboxes". Eight Poly Haven `*_puresky_16k.zip`
exports, installed by Kloofendal's recipe into `maps/_shared/skies/<id>/`
(about 8 MB): `aristea_wreck`, `kloofendal_overcast`, `overcast_soil`,
`qwantani_night`, `scythian_tombs`, `snow_field`, and `farm_field_b` ("Farm
field (regraded)"; it differs from the installed Farm field by 30-50 of 255 a
pixel). The batch's Kloppenheim 07 is pixel-identical to the installed one and
is not added twice. The tuner's SKY list now holds 21 photo skies.

These exports are bright: much of each clips to white, and the night sky is
mostly glare. Each `sun` is the centre of the densest bright patch above the
horizon (faces blurred 12 px, the top 0.002 % of upper-hemisphere pixels); the
same measure gives the recorded suns of Wasteland clouds, Farm field and
Sunflowers within 1 degree. Where the clipping is wide the angle is rough.

Checked: all 42 faces load at 2048 px from localhost:5274, and the live copies
and the localhost copies of the faces and `custom-skies.js` match the files
byte for byte (Version 864df762).
