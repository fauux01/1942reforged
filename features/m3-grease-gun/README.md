# The M3 Grease Gun (asset only)

**Status:** asset built 2026-12-08. It is a textured, rigged glb in the
StG 44's conventions, and it loads in three r169 with no errors. It is not
yet in the game: no kit carries it and no graft script exists. Local mod,
not retail: BF1942 has no M3.

The owner, 2026-12-08, asked for three things:

- texture the M3 Grease Gun model and make it game-ready like the StG 44 ADS
  glb;
- keep the stock and dust-cover rigs, animated;
- make the magazine its own part, so the reload can pull it out.

The owner also said to skip any dust-cover motion the real gun did not have.
The real M3's cover is a hinged lid opened by hand, and it doubles as the
safety. It does not flap while walking, running or firing, so it gets only
open and close clips.

## Files (outside this repository)

The owner's source and the build sit together in the owner's model folder
(`~/Claude/source`), not in the repository. Its licence and origin are not
recorded, so it stays out of `weapon-models/` until the owner confirms them
(see Open).

| File | What it is |
|---|---|
| `Grease gun.blend` | the owner's model, untouched |
| `build_m3_grease_gun.py` | rebuilds everything below from it: `Blender -b "Grease gun.blend" --python-exit-code 1 --python build_m3_grease_gun.py` (about 5 min; `M3_TEX=256` for a quick look) |
| `m3-grease-gun-ads.blend` | the game-ready source: the StG 44 node layout, the four clips as NLA tracks, textures packed. The original armature and skinned mesh are kept in an excluded collection |
| `m3-grease-gun-ads.glb` | the export |
| `m3-grease-gun-textures/` | `M3_BaseColor.png`, `M3_Normal.png`, `M3_OcclusionRoughnessMetallic.png`, 2048 px |

## How it matches the StG 44 (`stg44-ads-2.glb`) and the M1 Carbine

- **Frame:** metres, barrel down -z, up +y, +x the gun's right. This is the
  StG 44's weapon frame, which the first-person arms and third-person poses
  are built around.
  - Length 757 mm with the stock out, the real gun's (scale 0.04155 m a unit).
  - The trigger blade is at (0, 0, 0.07), where the StG 44 rig's right index
    finger rests (features/m1-carbine, "The hands").
  - The bore is at y 0.075 and the muzzle at z -0.375.
- **Handedness:** the model needs no mirror. The port is on the gun's right,
  as on the real M3. The cover hinges at the top of the receiver. Open, it
  stands up over the receiver; closed, it folds over onto the port.
- **Nodes** (`Sg44` > `Sg44Lod` > `Sg44Complex` > parts), with the StG 44's
  names so a graft can treat it like the carbine:

| Node | Part | Pivot |
|---|---|---|
| `Sg44Complex` | receiver, barrel, grip, guard, sights | gun origin |
| `sg44Magasin` | the 30-round box, its own node | top of the box (the socket) |
| `sg44trigger` | the trigger blade | top of the blade |
| `sg44Stock` | the telescoping wire stock | the armature's stock bone head |
| `sg44DustCover` | the ejection-port cover | its hinge (the cover bone head), turning about the gun's length |
| `sg44Bolt` | the bolt | the bolt bone head; it has no clip |

- **Effects:** `e_MuzzSG44` (with `em_1P_MuzzSG44`, `em_MuzzSG44` and
  `em_MuzzSG44_glow`) and `e_Shell792mm` (`Em_Shell792mm`) are copied from
  the StG 44 file unchanged and moved:
  - the flash bundle to the muzzle;
  - the shell bundle so its emitter starts at the port on the right,
    (0.0165, 0.0998, -0.109).

  `Sg44 muzzle 1` stays at the origin, as in the StG 44.
- **`REF_*` empties** at the root (`graft_m1carbine.py` `owner_parts` reads
  their translations):
  - `Magazine_socket` and `Magazine_removed` (11 cm below);
  - `Muzzle_exit`, `Shell_ejection` and `Trigger_pivot`;
  - new ones: `DustCover_hinge`, `Stock_extended` and `Stock_retracted`.
- **Material:** one, `M3_Material0`, two-sided (see "See-through port"), with base colour, normal
  and occlusion-roughness-metal maps (WebP in the glb, as the StG 44's).
  three builds the normal map's tangents at load, as for the carbine; the
  validator warns about that (6 warnings, no errors).
  - The look is baked from a procedural material: dark parkerized steel with
    grain and blotches, darkened in cavities by ambient occlusion, worn to
    bright steel on the edges (a bevel-normal edge mask broken up by noise),
    and a bare oily steel bolt.
  - The model's own UVs were default cube and cylinder maps laid over each
    other, so every part is unwrapped again (Smart UV Project, packed
    together).

## Low poly, with detailed sights

The owner, 2026-12-08, asked for two things:

- bring the gun down to the game's low-poly style, near but not equal to the
  StG 44's count;
- keep the sights exactly symmetric and a little more detailed than the
  rest of the gun, because the camera sits right behind them when aiming.

The source has 18,685 triangles; the glb has 2,221 (2,156 in the gun, 65 in the StG 44 effect meshes). The StG 44 has 1,412.

- **Sights:** the rear peep (local z -2.8) and the front blade (z 4.0), and
  everything above the receiver's top within 0.8 units of them. They keep
  the source's full detail: 179 vertices, 243 triangles, not reduced.
- **Sight symmetry:** the sights are made exactly symmetric about the aim
  plane (x = 0).
  - The source was up to 0.6 mm off.
  - Mirrored pairs are averaged.
  - The 15 front-blade vertices with no mirror partner are moved onto the
    plane, or onto the mirror of the nearest vertex across it.
  - The build asserts that no asymmetry is left.
- **Reduction:** the rest is reduced with symmetric decimation (about x):
  flat areas are dissolved first, then each part collapses to a budget.

| Part | Source | Glb |
|---|---|---|
| body (sights and rear cap included) | 11,032 | 1,498 |
| stock | 6,076 | 380 |
| bolt | 1,096 | 120 |
| dust cover | 332 | 90 |
| magazine | 64 | 52 |
| trigger | 20 | 16 |

The peep's hole is the source's own, about eight-sided.

**Rear cap (2026-12-08, quality pass).** Asked for: a check of a ring that
looked like a hole on the receiver's rear cap in first person, and a second
look over the whole model. It was a reduction artefact. The source's cap is
a 34-sided disc with a rounded rim and two domed rivets, each rivet a
separate 512-face sphere half sunk into the disc. Reduced with the body, the
disc came out a lumpy nine-sided plate. The rivets came out as faceted lumps
that the bake shaded like holes. Now:

- each rivet is rebuilt as a clean dome (10 sides, 3 rings, 50 triangles);
- the cap and its rim (local z behind -3.0, within 0.8 of the tube's axis)
  stay as modelled and the body's reduction leaves them alone. Reducing the
  cap on its own also collapsed its edge to nine sides, so it is not
  reduced at all;
- the cap is 390 triangles with the domes. The body is 1,498 in all, about
  what it was (1,506), because the rest of the body's budget is spent
  elsewhere.

The new geometry alone did not fix it in the game. The bake's worn-edge
highlight and bevelled normals both reach about 1.2 mm in from every edge.
On a dome 5.6 mm across, that gave a bright rim round a dark middle, which
still read as a hole. The domes now carry a face attribute `rivet` that keeps
them out of the edge wear and the bevelled normal bake. Their inner edges are
also cleared of the 30-degree sharp marking, so they shade smooth.

**See-through port (2026-12-08).** Asked for: a fix for gaps at the front of
the gun where the sky showed through, beside the rear sight in ADS and along
the side at the hip. The receiver is a single skin with the ejection port
cut in it, and there is a slit between the bolt and the port's edge.
Single-sided, a look through the slit or the port hit the inside of the far
wall, which is not drawn, so the sky showed. The gun's material is now
two-sided (`doubleSided` in the glb; `use_backface_culling = False` in the
build), so the inside walls are drawn and the port shows dark metal. The open
dust cover, a single curved plate, now shows its inner face from behind too.
The graft copies the flag into all three game files.

The rest of the model was compared with the source from the sides, front,
rear and two three-quarter views: no other holes or broken outlines. The
barrel collar at the muzzle end is still a little uneven at the outline, but
only the front shows it.

## Clips

The rest pose is stock out and cover open, the way the gun is fired.

| Clip | Node | Motion | Length |
|---|---|---|---|
| `stock_retract` | `sg44Stock` | 178 mm forward (757 to 579 mm, the real gun's) | 0.6 s |
| `stock_extend` | `sg44Stock` | back out | 0.6 s |
| `dustcover_close` | `sg44DustCover` | 148 degrees about its hinge, onto the port | 0.35 s |
| `dustcover_open` | `sg44DustCover` | back open | 0.35 s |

The build turns the cover about its hinge in half-degree steps and picks the
angle where it lies flushest on the receiver without cutting in. The mean gap
is 3 mm, and it never sinks more than 0.3 mm into the receiver.

There are no fire or reload clips. The StG 44 glb has none: in the game the
fire and reload motion belongs to the soldier's first-person rig
(`BritishSoldier__Sg44.fp.glb`). Its only weapon tracks are on `sg44Magasin`
and `sg44trigger`. A graft moves them onto the owner's parts, as
`graft_m1carbine.py` `retarget_tracks` does. With the magazine its own node
under that name, the StG 44's reload will pull it out and put it back.

## How it was checked

- Khronos glTF Validator 2.0.0-dev.3.10: 0 errors, 6 warnings (tangents
  generated at load).
- The game's vendored three r169 `GLTFLoader`, in node with images stubbed:
  - it parses with no errors or warnings;
  - every node above is present;
  - all four clips bind every track to a node and play in an
    `AnimationMixer`.
- Renders of the export:
  - the side, which shows the cover open over the port and the port's
    holes;
  - a section through the cover, open and closed;
  - the stock retracted.

Nobody has checked it in the game yet.

## In the game (2026-12-08)

Asked for: the M3 as a choice for the US medic on Bocage, Market Garden,
Battle of the Bulge, Iwo Jima, Gothic Line, Eagle's Nest, Mimoyecques and
Peenemuende; and the M1 Garand as the US engineer's standard rifle in place
of the No. 4.

### The M3 (`tools/bf1942-models/graft_m3greasegun.py`)

- Source: `weapon-models/m3greasegun.glb` (this build's glb, copied).
- Donor: the Thompson, for hands, clips and sound. It fires the same .45 ACP
  round, its box magazine comes out downwards, and its first-person rig is
  already paired to the US soldier and his allies. The MP40's rig is a German
  rig with a side-on hold, so it was not used.
- `OFFSET` (0, 0.041, -0.1136) puts the M3's trigger under the Thompson
  rig's right index finger (measured on the idle clip). The left hand then
  lands on the magazine well.
- Files written:
  - `models/M3GreaseGun.glb` (third person);
  - `models/viewmodels/BritishSoldier__M3GreaseGun.fp.glb`, paired like the
    Thompson rig plus the US Marine;
  - `models/poses/<Soldier>__M3GreaseGun.pose.glb` for every soldier with a
    Thompson pose;
  - the Thompson's `weaponGrip` in every `gaits.json`;
  - the Thompson's entry in `sounds/weapons.json`.
- How the clips move the parts: the Thompson's magazine tracks drive the M3's
  box. The Thompson's cocking knob loses its mesh. The stock, cover, bolt and
  trigger stand still.
- Numbers (`STATS`): 7.5 rounds a second (450 a minute), 30-round box, five
  magazines, 4.8 s reload, a little softer than the Thompson. Ballistics row
  `m3 ?grease|greasegun`: 280 m/s, .45 ACP.
- The ADS tuner lists it (`ads.js` `IRON_SIGHT_GUNS`). It has no tune row
  yet.
- The stock and dust-cover clips in the glb are not played: nothing in the
  page plays a weapon file's own clips.

### Placement and hands (2026-12-08, second pass)

Asked for: gun and hands placed right in both views, the stock to the
shoulder, the left hand as the M3 is held (on the magazine housing), the
reload's magazine grab, casings to the right and away from the eye, and the
owner's ADS tune.

- ADS: `ads.js` `M3GreaseGun: { notch: 0.009, eye: 0.36, flash: [0.01, -0.01, 0.01] }`
  (the owner's tuner values). The ADS finds the sights in the gun body, so
  moving the body does not change it.
- First person (`OFFSET_FP`): 2.5 cm lower and 3 cm further out than the
  trigger match. Before, the receiver's flat back end sat at eye height and
  filled the hip view.
- Third person (`OFFSET_POSE`): 12 cm back and 3.5 cm down. Standing, the
  stock's butt rests on the front of the right shoulder, measured 9.5 cm ahead
  of the shoulder joint and 5 cm under it. Before, it hung 22 cm off at the
  collar. Crouched and prone use the same offset, and their clips hold the
  gun lower, so the offset stops short of the full 15 cm a perfect standing
  fit wanted: going further pushes the butt into the chest there.
- The hands use `ppsh-hold.js`, which now lists `M3GreaseGun`, through nodes
  on the body:
  - Left (`LEFT_HOLD`): the palm on the magazine housing's left side, with the
    fingers round its front.
  - Right (`gripShift`, which follows the gun's move): the Thompson's clip
    held the palm 3 cm behind the M3's grip, so it moves forward onto the
    grip.
  - Right index finger (`index`): curled back onto the trigger.
- First-person reload: `reloadReach` can now be a list of spans, blended
  where they overlap. A span with `hold: true` sends the hand back to the
  hold node.
  - From 0.1 to 3.0 s the left hand works the M3's magazine. Before, it went
    to the Thompson's magazine place, 19 cm further back.
  - Where the Thompson's clip pulls its cocking knob, the left hand goes back
    to the housing instead. The M3 fires from an open bolt and has no knob.
    Reaching its ejection port took the palm into the receiver. The hand
    lands about 8 cm short of the housing there, because the clip's shoulder
    is up in its cocking pose.
- Casings (`EJECT_ROLL`, `EJECT_YAW`): the shell bundle is turned about its
  emitter's spawn point at the port, -135 degrees about the length, then 30
  degrees about the vertical. Each casing now leaves at about 0.9 m/s to the
  right, 0.9 up and 0.3 forward.
- Measured with the hold pass run in node: `tests/test_m3_hold.py`.

### Hands (2026-12-08, third pass)

Asked for: the left hand upright, nearly holding the magazine, and the right
hand higher on the pistol grip with all its fingers closed on it.

- The Thompson's clips hold the left hand flat, knuckles level. The M3 now
  takes the MP40's left hand instead, which stands upright on its magazine
  well: the hand's turn and each finger's local turn, measured in the gun's
  frame (`M3_HANDS` in the graft, one set for first person, one for the
  third-person poses).
- `ppsh-hold.js` reads two new fields on a hold node: `hand` (the palm's
  turn in the gun's frame, blended in after the arm's IK) and `fingers`
  (finger bone name to local turn). The right-hand node takes `fingers` too.
- Measured: the left palm on the housing's left side with its knuckles
  pointing up (y about 0.99) in first person and every stance; the fingertips
  reach round to the housing's right face.
- Right hand (`RIGHT_FIX`): 2 cm higher. The middle, ring and little fingers
  take the MP40's grip, closed 0.15 rad more (0.3 pushed them through the
  grip). The trigger finger is unchanged.
- Wrist bends are 13 to 55 degrees, near the MP40's own 20 to 45.

### The medic switch (`kit-swaps.js` `variants`, `kit-variants.js`)

- `US_Medic` and `USMarine_Medic` get the variant `m3`. The switch shows
  "Thompson" and "M3 Grease Gun", and 40% of bots take it.
- A variant can carry `levels`, a list of level folder names. The
  `levelVariants(row, level)` function keeps a row's variants to the current
  level. The spawn kit, the bots' kit and the class screen's switch all go
  through it (`page.currentDir`).
- Without `levels` a variant shows on every level, as before (the MG 42 and
  the M1 Carbine).
- `?m3=0` turns it off. Test: `tests/test_kit_variant_levels.py`.

### The engineer's Garand (`kit-swaps.js` `kits`, `graft_us_garand.py`)

- `US_Engineer` (vanilla, Secret Weapons) and `It_US_Engineer` (Road to
  Rome) swap `No4` for `M1Garand` on every map, as the Marine engineer
  already carries it.
- The M1 Carbine switch on those kits now reads "M1 Garand" against "M1
  Carbine".
- The bar icon is the Marine kits' `icon_m1_garand.tga`.
- The game ships no US Army Garand rig or pose:
  - `graft_us_garand.py` pairs the Marine's rig to the US soldier, with his
    sleeves and skin;
  - it extracts `poses/USSoldier__M1Garand.pose.glb` with `extract_pose.py`.
- `?garand=0` keeps the No. 4.
- Road to Rome's `It_US_Engineer` keeps its `No4Bayonet` melee item; only
  the rifle changes.

### The M1 Carbine

It was never Pacific-only. It is the switch on every US engineer kit:
vanilla, Secret Weapons, Road to Rome's Italian front and the Marines.

## Open

- Source and licence (confirmed by the owner, 2026-12-08): "M3 Grease gun"
  by FPReloads on Sketchfab
  (sketchfab.com/3d-models/m3-grease-gun-58ff75f71cc04ecda241915e042917ff),
  CC Attribution (CC BY 4.0). Credited in the site's Credits
  (`ui/credits-modern.js`). The source glb's `extras.license` still says
  "unknown"; the served files carry no licence field.

**Published 2026-12-08** (Worker version e7632ee8), with its Credits row (FPReloads, CC BY 4.0). `models/M3GreaseGun.glb` was read back from 1942reforged.com and matches byte for byte.
