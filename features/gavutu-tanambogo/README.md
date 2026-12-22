# Gavutu-Tanambogo, the first hand-made level

**Status:** first test level built 2026-12-18 in the 4x tree and checked in
the local page on WebGPU (muted): both bases deploy, walking, swimming, the sea
and the shore. Not published, not in the public map list.

**Open it:** `map.html?map=Gavutu&mod=bf1942&team=2&mode=Conquest&botCount=0&noaudio=1&mute=1`
(`team=1` deploys on Tanambogo).

**As today, not 1942.** The terrain follows today's data: the causeway is
broken and under water, the shores are today's. The 1942 version (a dry
causeway, the seaplane ramp) is a later edit of the heightmap.

The task: Gavutu, Tanambogo (once joined by the causeway) and little Ghaome to the
north-east, Solomon Islands, at 1:1, with their reefs; no other islands. Data
first: placeholder ground, the sea, no objects, one base per side, a simple
mode to try the islands on foot. Trees, buildings, masks and maybe caves come
later, so every file below is in one aligned frame.

## The frame every file shares

- The world square is **2048 m**, the engine's x 0..2048 east and z 0..2048
  north (three.js z is the negative). Lattice: 512 x 512 samples, **4 m**, as on
  every vanilla level. 64 terrain patches of 256 m (`Tx00x00`..`Tx07x07`).
- On the Earth: north-west corner 9.106007 S 160.178635 E, south-east corner
  9.124404 S 160.197267 E (`tools/bf1942-models/gavutu/georef.json`). North
  is up and east is right in every template.
- **Sea level is 40.0 m** in engine heights (`heightUnits` 153.6, yScale 0.6),
  so the sea floor can go 30 m down and the land 45 m up.
- A template pixel (col c, row r) of the 512 px heightmap is the lattice point
  4c m east of the west edge and 4r m south of the north edge. The colour map
  is **8192 px, 0.25 m a pixel**, the same square: heightmap pixel (c, r) sits
  on colour pixels 16c..16c+15, 16r..16r+15. A future tree or cave mask at
  any of these sizes, north up, lines up the same way.

## The data

| What | Source | Resolution | Licence |
|---|---|---|---|
| Land (registration) | Copernicus GLO-30 DSM, tile S10 E160, public AWS bucket `copernicus-dem-30m`, no account | 1 arc-second, about 30 m; stated absolute vertical accuracy under 4 m (90 %) | Copernicus DEM licence: free use, attribution "© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA" |
| Land (heights) | FABDEM V1-2 bare earth, tile S10E160, data.bris.ac.uk, no account | 1 arc-second, about 30 m | CC BY-NC-SA 4.0: attribution, non-commercial, share-alike |
| Bathymetry | GEBCO 2024 | 15 arc-seconds, about 460 m: the whole island group is one or two cells | public domain; **useless here** |
| Bathymetry, cross-check | AWS terrain tiles (`elevation-tiles-prod`, SRTM + GEBCO mix) | reads 0 to -2 m round the islands: no reef data | public |
| Reefs | classified from a satellite crop's colours (the owner's crop, Google imagery) | 1.215 m a pixel | used to align and classify only; none of its pixels are written |
| Ground picture | the 17 April 1942 reconnaissance photo, colourised (owner's reference) | about 0.72 m a pixel | US wartime photo; the colourisation's author is not known, see "Open" |

**The reefs are not measured.** No free public dataset resolves them. The
depths are read off the crop's colours: the pale reef flat at -1.0 m (wadeable),
turquoise down to -10 m, open water falling to -30 m by 250 m off the reef. The
shapes are right, the depths are a guess: sculpt them by hand in the 16-bit
heightmap. The one free source that would do better is the Allen Coral Atlas
(reef flat, crest and lagoon zones at about 5 m), which needs a free account.

**Heights: lowered to today's ground, the data's own shape kept.**
Copernicus measures the treetops. FABDEM V1-2 (University of Bristol,
CC BY-NC-SA 4.0, no account, a 22 MB zip) is the same 30 m grid with forests
and buildings removed:

| | Copernicus (treetops) | FABDEM (ground) | 1942 Marine map | Used |
|---|---|---|---|---|
| Gavutu | 46.4 m | 34.6 m | Hill 148 ft = 45.1 m | **34.6 m** |
| Tanambogo | 16.5 m | 11.1 m | Hill 121 ft = 36.9 m | **15.0 m** |
| Ghaome | 4.9 m | 1.4 m | - | the data as it is |

The shape is the treetop surface's, each island scaled to the peak in the
last column (`PEAKS`, `SHAPE_FROM_TREETOPS` in `make_templates.py`). FABDEM
sets the heights but not the shape: its forest removal moved Tanambogo's
summit from the south-west, where the post-battle photo shows the hill (taken
from the east along the north shore), to an 11 m rise on the north shore over
the RAAF quarters. Tanambogo's 15 m is its treetops' 17 m less a thin canopy
on a coral hill (30 m cells also under-read a narrow hill). The lowest 35 % of
each rise is pressed flat into a shore shelf (`HILL_FOOT`), and land slopes are
capped at 37 degrees.

What was tried and undone on 2026-12-18, by the owner's call each time:
- the 1942 maps' heights (45 m and 37 m): too high against modern photos;
- Tanambogo's hill moved 22 m south;
- the bare-earth shape (the arm over the quarters, no hill where the photo
  has one);
- a hand-made dome (`HILL_DOMES`, now empty): the owner preferred the data's
  own shape, only lowered.

The RAAF row now stands 3 m up in its middle and 8 m at its west end, on the
hill's lower slope. The 1942 heights stay in the table for a later 1942 version.

**The photo was off, not the hill.** The RAAF quarters first stood 2-25 m up
Tanambogo's hill. Moving the hill 22 m south was tried and undone
(`HILL_SHIFT_M` and `FLATS` in `make_templates.py`, now empty): it pushed
the houses and roads away from the flats. The owner traced the island's 1942
shore on the recon photo. Located in the photo by correlation (scale 0.52,
0.94) and put through the warp, it had nearly the terrain's area (66,000
against 62,000 m2) but sat 27 m south of it: the first fixes had pinned the
reef's dark edge as the north shore. Thirteen new fixes in `recon_colormap.py`
move the photo 27 m north over the island and keep the east tail. The traced
shore now overlaps the terrain's coast by 82 % (69 % before), and the RAAF
row is near the water again. The south-west shore still differs
by 20-30 m.

**The painted maps (2026-12-18).** The owner painted three 8192 px maps
over `guide_heightmap.png`: the colour map, a tree mask and a grass mask
(`gavutu/colormap.png`, `trees_mask.png`, `grass_mask.png`, white where it
grows). The bake uses the colour map as painted, the sea floor included: the
water shader colours the sea over it. Re-run `python3 bake_gavutu.py` and
`optimise_mesh.py` after any repaint.

- **Trees** (`plant()` in `bake_gavutu.py`): darts thrown at one per 38 m2
  of white, at least 6.5 m apart, on dry ground, the same every bake. Retail
  templates placed as the level's own objects, so they draw, swap to cards
  and collide like Guadalcanal's: seven palms from Guadalcanal everywhere;
  more than 5 m inside a white patch, about half are Philippines jungle
  trees (`Jungle_tree10/11/11b/15/15c`). Ghaome has palms only
  (`PALMS_ONLY`; it does in the period photos). 794 trees.
- **Bushes**: Guadalcanal's jungle plants, one per 400 m2 of the grass mask,
  12 m apart, kept off the trunks. 240.
- **Boulders**: Guadalcanal's `Stones_Pacif_L_m1` pile at 0.3-0.5 its size
  (3-4.5 m across, 1.2-2 m tall), one per 1,500 m2 of the grass mask, each
  with one or two smaller piles beside it, all inside the grass (none on the
  beaches or roads). 72 clusters, 168 piles.
- **Grass** (`grass.js` LEVELS `gavutu` and `gavutu_night`): Guadalcanal's
  settings at its height (1.5; half that for a day, then back on request on
  2026-12-19), so the same near tufts and far cards. `terrain/grass.png` is
  Guadalcanal's tropical recipe (`grass/paint_levels.py`) over the grass
  mask: patchy amount, height and dryness varied by the same noise. The
  scatter's small stones and its few flowers are in the grass only.
- **Sky, fog, sun, lens flare**: Coral Sea's (`SKY_DONOR`), and its tuned
  look in `gfx-lab.js` `sunByLevel` is shared as `gavutu`.

**Close-up grain:** the bake copies Guadalcanal's retail detail map
(`terrain/detail.jpg`, 32 repeats a patch) and tiles it over the colour map,
as retail levels do.

**`guide_heightmap.png`** (8192 px, north up): the heightmap in grey,
stretched to read (sea floor black, 0 m mid grey, the top white), the
shoreline in red, to compare the painted texture against.

**Guides for lining up the photo by hand** (written by `make_templates.py`,
8192 px, 0.25 m a pixel, north up, the colour map's frame, so they sit on it
1:1):
`gavutu/guide_relief.png` (shaded terrain, reefs, red coastline, contours
every 5 m, a 100 m grid) and `gavutu/guide_lines.png` (the same lines on
transparency, to lay over the photo). Warp the photo in Photoshop until it
fits the lines, save it as `colormap.png`, and re-bake. Re-running
`recon_colormap.py` would overwrite it.

## Scale: measured

- **Google Earth's ruler sets it** (orthorectified imagery): 1078.23 m from
  Tanambogo's north-west tip to Gavutu's south tip. Located in the crop through
  the islands' centroids (the same imagery), those points are 887.6 crop pixels
  apart: **1.2148 m a crop pixel** (`CROP_M_PER_PX` in `make_templates.py`).
  The first cut took the scale from the DEM's centroids (1.275, 30 m cells
  over a 600 m baseline) and was 5 % too big.
- Checked three ways. The same land detection run on the Google Earth view
  (1.50 m a pixel) against the level:

  | | Google Earth | In game |
  |---|---|---|
  | Gavutu | 583 x 316 m | 588 x 314 m |
  | Tanambogo | 370 x 447 m | 381 x 448 m |

  The 1942 photo's printed scale bar (500 yards over 641 px, 0.713 m a pixel
  along its width), which the fit never used, now agrees within 0.5 % (0.710).
  Along the photo's height the fit is about 0.79 m a pixel: the oblique camera
  foreshortened it north-south.
- Checked again on 2026-12-20 against the GLO-30 heights: Gavutu 574 x 308 m in game, 533-594 x 301-313 m in the
  data (by the height its edge is read at); Tanambogo 460 x 261 m against 428-476 x 287-306 m; the islands' centres
  702 m apart against 712 m. A second map view gives 1099 m tip to tip, 2 % over the ruler. The islands are not
  oversized, and nothing was resized.
- Peaks 45.1 m (Gavutu) and 36.9 m (Tanambogo) above the sea; Ghaome about
  160 m long, 2 m high.

## The shore and the causeway

- **Beaches, not cliffs.** The coastline is a signed distance from the crop's
  land mask. On land the sand rises from 0.15 m at the waterline to 1.5 m over
  15 m (`BEACH_M`), and the hills start from there over 25 m (`HILL_RAMP_M`),
  smoothed. Off the shore the seabed falls no faster than 1 in 8
  (`SEABED_RUN`), and nowhere under the water is steeper than 31 degrees
  (`MAX_SEA_SLOPE`). The first cut put land 1 m up and the reef 10 m down
  one 4 m step apart: walls a swimmer could not climb, and the water's shore
  shading broke on them. Now the waterline's slope is 5.7 degrees median,
  29 at most; the hills' flanks are 14 (Gavutu) and 19 (Tanambogo) degrees
  median, 34-37 at the 95th percentile.
- **The causeway is under water, as today.** The satellite shows Tanambogo's
  tail, then a broken line of rubble under the surface to Gavutu's north
  point. The rubble reads dark, as deep water would, so colour gives no depth:
  the build lays an 84 m sunken causeway, its 12 m crown 1.0 m under the sea
  (`CAUSEWAY_TODAY`, an estimate). For 1942 set it to about +1.2 and re-run
  `make_templates.py` (or paint it into the heightmap).

## The reefs under the water

The water shader turns water under about 0.8 m clear, so the sea does not
flicker against the sand at the waterline. At -0.4 m the reef flats drew as dry
sand. Two level-only changes, the shared shader untouched: the flats are now
-1.0 m, and the bake tints the ground under the sea towards a sea colour by
depth (`SEA_TINT`, `SEA_TINT_DEPTH` 2 m in `bake_gavutu.py`: 2 m of water hide
63 % of the floor's colour), as retail levels paint their sea floors.
`colormap.png` stays the dry picture to paint on; the tint is added at bake
time, so a repainted map gets it too.

## How it is built

1. `tools/bf1942-models/gavutu/make_templates.py --crop <satellite crop>`
   (once): DEM + crop -> `heightmap16.png`, `colormap_classes.png`,
   `georef.json`. Land from the DSM, bicubic, smoothed, on the beach profile above; the
   crop's land mask sets the coastline, with label text filled; the sunken
   causeway as above. The crop's
   corners (the Florida Islands) are cut: nothing past 450 m from the three
   islands' land.
2. `tools/bf1942-models/gavutu/recon_colormap.py --photo <recon photo>`:
   the 1942 photo -> `colormap.png`. An affine fit from four island tips (rms
   2.9 m), then a thin-plate spline (rubber sheet, at most 23.5 m) that pulls
   the photo's causeway and Tanambogo's north shore onto the terrain's, pinned
   where it already matched, for the camera's angle and lens. Checked by drawing
   the terrain's coastline over the warped photo: within about 10-20 m round all
   three islands (Gavutu's coasts and the wharf within about 10 m after the
   spline). The photo is used within 420 m of land, fading over 80 m into
   the class colours. Its typed labels ("LEVER'S WHARF", "A/A") stay on the
   ground: a guide for placing things, not a finished texture.
3. `tools/bf1942-models/bake_gavutu.py`: the level, in the exporter's own
   shapes (like `bake_test_yard.py`, whose `Copier` it uses):
   - 64 Tx tiles through `bf42.terrain.tile_mesh`, each with its own 256 px
     cut of `colormap.png`; the water plane over the whole world
     (`water_mesh`); `terrain/heightmap.png` (`heightmap_png`, checked to
     round-trip); `water/depth.png` (`depth_map`). The border is all under the
     sea, so the page treats it as an island level and runs open sea past the
     edge (`markIsland`).
   - From Guadalcanal's bake (US against Japan in the Solomons): the sky, the
     water pictures, the two base flags and their cloths, the kits
     (`kitsLike: guadalcanal`), the AI settings.
   - Two uncapturable bases: **US on Gavutu's north-east shore** (the seaplane
     ramp, where the Marines landed on 7 August 1942) and **Japan on
     Tanambogo's south flank**, four spawns each in a 6 m ring. The bake finds
     the flattest dry spot near each and checks every spawn is over 1 m above the
     sea.
   - Conquest, 200 tickets a side, no bleed: a sandbox to walk in.
   - The row in `maps/maps-test.json`, read only when a URL names it.
4. `optimise_mesh.py --mesh-root viewer-4x viewer-4x/maps/gavutu/scene.glb`
   for the `.gz` and `.br`.

## Repainting the ground, reshaping the islands

- **Ground:** paint over `tools/bf1942-models/gavutu/colormap.png` in Photoshop
  (8192 x 8192, 8-bit RGB, north up, 0.25 m a pixel). That is the 4x tree's
  ground density: retail levels are about 1 m a pixel (Wake: 512 px patches of
  512 m), and the tree's 4x textures are 2048 px a 512 m patch. The bake takes
  any square that is a multiple of 8 and cuts 64 patches from it (1024 px each
  at 8192). `recon_colormap.py --scale 4` draws it from the photo itself at
  that size (`--scale 1` for 2048 px); the photo holds about 0.7 m a pixel,
  so close up it stays soft until painted. The sea tint is added at bake
  time, in bands. Save, then run
  `python3 bake_gavutu.py` and the `optimise_mesh.py` line above from
  `tools/bf1942-models`. Reload the page with a new `&v=`. The bake cuts the
  map into the 64 patches itself (each patch's picture is stored south edge
  first, which the bake does; paint north up). Re-running `recon_colormap.py`
  overwrites `colormap.png`: save painted work under another name first.
- **Heights:** edit `heightmap16.png` (512 x 512, 16-bit grey, north up;
  grey = metres / 153.6 x 65535; sea level 40 m = 17067; 1 m = 427 grey
  levels). Re-bake as above. The bake refuses a heightmap whose border is
  not under the sea.
- Do not re-run `make_templates.py` after editing: it rewrites
  `heightmap16.png` from the data.

## Checked (WebGPU, muted, `?shots=1`)

- Loads with no script error; 404s only for files a hand-made level does not
  have (`pathfinding/`, `assets.json`).
- Deployed as the US on Gavutu (11.5 m above the sea) and as Japan on
  Tanambogo (13.9 m, the Japanese kit), each through the deploy screen; walked 12 m in 4 s on
  the ground; dropped into the harbour 12 m deep: `swimming` on, floating at the
  surface, swam 11 m in 5 s.
- 2026-12-18, after the beach rework: dropped 80 m off Gavutu's east
  shore, swam in, stood up in the shallows and walked up the sand at full
  speed (11.8 m in 4 s, the same as inland).
- The shore from the water, the reef through the shallows, Gavutu from
  Tanambogo's hilltop across the causeway, the minimap north up with Ghaome to
  the north-east.

## Open

- The reefs' depths are guessed (above).
- Licensing: the satellite crop's pixels are not in any output, but
  `colormap.png` is the colourised 1942 photo. Check who made the colourisation
  before the folder goes to the public repository or the site.
- Close up the ground is soft (1 m a pixel, a blurry 1942 photo); there is no
  detail texture or grass yet.
- No bots tried (`botCount=0`): the level ships no search maps, so bots paint
  their own, as on the test yard. (Since 2026-12-19 the day level has bots: see "Bots" below.)

## Structures (first pass, 2026-12-18)

Placed from `tools/bf1942-models/gavutu/structures.py`. Every position comes off
the July 1942 intelligence map (NH 97748), laid over the colour map in the same
frame, with the map's own key numbers in the comments. The bake copies retail
statics with the Copier. It clears trees, bushes and rocks out of each footprint.
A spot the 1942 map puts in today's sea moves onto the nearest dry land and is
printed. Piers keep their donor's deck height over the sea. Guns are
`objectSpawns` rows, each with a retail gun node copied under `spawners`, which
a pad needs before it draws (`pad-nodes.js` `bakedPadNode`). There are 48
statics and 10 guns:
- AA guns: Flak 38 for Japan, the Allied AA gun for the US. One on Tanambogo,
  NW of centre. Four on Gavutu: three round the wharf (20, 26, 29) and one at
  the NW end of the southern ridge.
- Five MG42 posts: three on Tanambogo's north-west tip and two on Gaomi.

### What the sources say

- The islets were Lever Brothers' headquarters before the war. From 1939 they
  were a RAAF seaplane advanced operating base on Tanambogo, Gaomi and Gavutu
  (Catalinas of 11 and 20 Squadrons). The 3rd Kure SNLF took them in May 1942
  and ran them as a base for flying boats and floatplane fighters
  ([RAAF Tanambogo](https://en.wikipedia.org/wiki/RAAF_Tanambogo),
  [battlefieldtravels](https://battlefieldtravels.com/gavutu-tanambogo/)).
- The USMC official history says Gavutu had machine shops, jetties and a radio
  station. Each islet is a "low, precipitous central hill of coral", with
  Gavutu's Hill 148 the higher. Marines aimed for a seaplane ramp that shelling
  had left rubble, and climbed over a concrete pier four feet out of the
  water. Defenders fought from caves and dugouts; a fuel dump burned on
  Tanambogo. Gaomi held riflemen and machine gunners
  ([HyperWar, USMC Vol. I, Part VI ch. 3](https://www.ibiblio.org/hyperwar/USMC/I/USMC-I-VI-3.html)).
- Other details:
  - a substantial concrete wharf at Gavutu's north-east corner, with seaplane
    slips east of it;
  - water tanks and fuel tanks;
  - a seaplane mooring area north-west of the wharf
  ([McFadyen](https://www.michaelmcfadyenscuba.info/viewpage.php?page_id=384)).
- The causeway is a stone causeway about 200 m long, partly demolished by
  August 1942. The sources disagree on its length (500 yd, 200 m, 300 m).
- The owner's reference photos show:
  - the causeway as a low deck on piles, not a solid embankment;
  - an open-sided hut on stilts over the water;
  - corrugated-iron-roofed timber sheds;
  - rows of mooring posts, and drum dumps;
  - coconut palms over all of Gaomi.
- Later photos show Quonset huts: US, 1943 and after, not 1942.
- The German battle map adds:
  - a power station (Elektrizitätswerk) at Tanambogo's causeway end;
  - an equipment store (Gerätelager) below Hill 121;
  - workers' quarters (Arbeiter-Unterkünfte) on Gavutu's west shore;
  - a water reservoir (Wasserreservoir) on the top of Hill 148;
  - a flying-boat jetty east of the wharf.
- The Japanese mooring chart shows twelve flying-boat mooring buoys round the
  three islands.
- In short, 1942 buildings were timber framed with iron roofs. Concrete was the
  wharf and pier, the seaplane ramps, the reservoir and some foundations. The
  defences were dug into the coral hills.

### Stand-ins used

| On the map | Retail stand-in |
| --- | --- |
| RAAF quarters, houses (1-3, 11, 24, 32-36) | Philippines `pacificfarm2_m1` |
| Small buildings (9, 12, 14, 30, 31, 44, 45) | Philippines `Hut2_M1` |
| Huts by the causeway, west-shore huts | Philippines `Hut_M1` |
| Hilltop building / reservoir (40) | Philippines `pacificfarm1_m1`, `pacificfarm2_m1` |
| Wireless dugout | Guadalcanal `bunker1_M1` |
| Dugouts, gun pits | Philippines `sandbagu_m1`, `sandbagl_m1` |
| Wood jetties (10, 13, 41) | Philippines `Bridge_Small_M1` |
| Wharf, jetty and breakwater (21-25, 27-29) | Philippines `dockrepair_supply` |
| Engine shops (25) | Guadalcanal `landrep1_supply` |
| Store | Guadalcanal `Supplyde_m1` |
| Well | Midway `well_eu_M1` |

### Objects made for the level (2026-12-18)

`tools/bf1942-models/gavutu/make_objects.py` builds them in code. The bake
builds them again on every run, so the script is the source. Run it on its own
to write `gavutu/objects/<name>.glb`, which opens in Blender
(File > Import > glTF).

How they are built:
- Low poly: 76 to about 1,900 triangles each, in line with retail statics.
- Untextured: one flat colour per material (wood, plank, paint, iron, rust,
  steel, concrete, stone, rope). The colours are kept dark, because a flat
  albedo with no lightmap reads far brighter than retail's texture times
  lightmap.
- Every face has a box-projected UV, one repeat per 2 m, ready for tiling
  textures.
- Each object has a retail-shaped collision child. The defense materials are
  read off similar retail objects: 80 deck, 81 timber, 86 concrete, 87 steel,
  94 stone.
- Axes: +z is the long axis, or the way the object points out to sea. y = 0 is
  the ground for land objects; footings and stumps run below it to meet a
  slope. y = 0 is the sea for water objects.

| Object | What it is |
| --- | --- |
| `gav_house_long` / `_medium` / `_small` | Raised timber house on stumps, iron gable roof, veranda; louvre band open so it can be seen and shot into; door gaps with steps |
| `gav_workshop` | Corrugated iron shed on a slab, 10 m door |
| `gav_power_station` | Smaller shed with generator sets, a 13 m stack and a day tank |
| `gav_fuel_tank` | 10 m steel tank, cone roof, ladder, ring footing |
| `gav_drum_dump` | Two layers of drums with strays on their sides; boxes for collision |
| `gav_reservoir` | 15 x 10 m concrete tank, roof slab, hatch, vents, ladder |
| `gav_seaplane_ramp` | 9 m concrete slipway from +1 m into 3.2 m of water, kerbs, runners, winch, bollards |
| `gav_wharf` | Concrete L wharf: 40 m approach and 40 m head, deck 1.2 m on piers, bollards, fenders, derrick crane |
| `gav_jetty`, `gav_jetty_broken` | 20 m timber deck on pile pairs at +1 m; the broken one sags into the sea |
| `gav_stilt_hut` | Open hut on stilts at the end of a 12 m walkway (reference photo) |
| `gav_boathouse` | Iron boathouse over the water, side walkways |
| `gav_mooring_buoy`, `gav_mooring_posts` | Flying-boat buoy; a line of eight leaning posts |
| `gav_landing_craft` | Wrecked Daihatsu-type barge, about 14.5 m, listing, ramp down (Marine Corps photo 3-1) |
| `gav_iron_debris` | Bent iron sheets, timbers, drums |
| `gav_wireless_hut` | Small house with a 20 m guyed aerial mast |
| `gav_breakwater` | 40 m rubble mound, rock hulls to the shelf, walkable crest at +1 m |

How the bake places them (`structures.py`):
- `base` puts the origin on the median ground under the footprint.
- `shore` walks from a land point along the bearing to today's waterline.
- `sea` puts the object at sea level.
- `RUNS` lays the causeway and the 22-23 jetty in 20 m sections, end to end.
  One causeway section is broken.

All of these replace the retail stand-ins except the wireless dugout, the
sandbags and the well. The causeway's middle section sags into the sea:
- the causeway holds a soldier at 1.0 m on its deck, and 0.5 m on the broken
  section;
- the wharf holds a soldier at 1.2 m.

Not made yet, by the owner's choice: cave and dugout entrances, Type 96 AA,
Type 92 MG nests, and wrecked flying boats.

### Objects to make for this map

1. Seaplane ramps (slipways): concrete, sloping into the sea, two or three on
   Gavutu east of the wharf and one on Tanambogo.
2. The Lever Brothers wharf: concrete, L-shaped, with bollards and a crane, and
   the pier standing about 1.2 m clear of the water.
3. The causeway: a low timber or stone deck on piles, about 200-300 m in
   modular 10-20 m sections, with one section broken.
4. Fuel tanks: two or three round steel tanks behind the wharf ("TANKS" on the
   map), plus drum dumps of stacked fuel drums.
5. Plantation and RAAF buildings: raised timber houses with corrugated iron
   roofs and verandas. Make a long one (quarters), a medium one (office and
   store) and a small one (shed). Then the retail Philippine farmhouses can go.
6. An open hut on stilts over the water (the reference photo), and a boathouse.
7. Workshops and the power station: a corrugated iron shed with a large door.
8. The Hill 148 water reservoir: a concrete tank, about 15 x 10 m.
9. Coral caves and dugouts: an entrance set into the hillside, with an
   interior, for Tanambogo and Gavutu.
10. Japanese AA: a Type 96 25 mm twin or triple mount in a sandbagged ring.
    Flak 38 stands in for now.
11. Japanese machine-gun nests: a Type 92 HMG in a coral and log pit.
12. Flying-boat moorings: buoys and the lines of mooring posts. Optionally,
    wrecked H6K Mavis and A6M2-N Rufe floatplanes, and burnt hulks at the moorings.
13. Beach debris: the wrecked Japanese landing craft (Marine Corps photo 3-1),
    corrugated sheets and drums.
14. Wireless station: a hut with an aerial mast.
15. Breakwater: rubble and coral blocks.

## Second pass: placement, terraforming, docks, gameplay, caves (2026-12-18)

Everything below is made by `bake_gavutu.py` from `gavutu/structures.py` and
`gavutu/make_objects.py`; `heightmap16.png` and `colormap.png` (the owner's
paint) are read, never written. Rebake: `python3 make_objects.py` (in
`gavutu/`), `python3 bake_gavutu.py`, then `optimise_mesh.py --mesh-root
viewer-4x viewer-4x/maps/gavutu/scene.glb`.

### Terraforming in the bake

Each object carries ground pads in its own frame (`Mesh.pad`: a rectangle, a
height at each end, `set` / `cut` / `fill`, a blend in metres). The bake
stamps them into the heights before anything reads them, in three passes:
sea-level work first (quay, causeway, jetties, ramps), then buildings on the
median of the ground as it now stands, then retail stand-ins and the wreck on
the finished ground. Then the heights are requantised, and the ground, the
collider's `heightmap.png`, trees and spawns all read the stamped result.
Houses sit on a flat pad 1 m past their footprint; ramps cut their slot into
the beach; the wharf and quay fill behind and dredge in front.

### Docks as a kit

`QUAYS` is a polyline with the sea on its left. The bake lays 4 m
`gav_quay` modules along each leg (every third with a bollard), the last one
scaled to fit, and puts a `gav_quay_corner` pier at each outside corner.
`CAUSEWAY` is the sand-spit crest, measured from height profiles. It is a stone bank
with one bridge (see "The main dock, second pass").

### Objects revised

- Houses have windows and solid gable roofs.
- Walls have thickness, and veranda rails run post to post.
- The oil tanks and the reservoir carry real ladders (`extras.isLadder`,
  `ladder-climb.js`). Checked in game: a soldier facing the tank grabs on,
  climbs to the roof and steps off onto it.
- The wireless mast's stays end at anchors set in the ground.
- The beached Japanese landing craft is the retail `Daihatsu.simple` model,
  listing at the waterline.

### Gameplay: the landing (Iwo Jima's pattern)

- **Flags.** By day the Gavutu slipway, Lever Wharf and the Causeway are neutral (since 2026-12-20: the resistance
  came from the hills and the ground around the dock, not from the dock itself). Hill 148 Caves, Tanambogo Hill and
  the RAAF base are Japanese. At night the US holds the slipway, the wharf and Hill 148, and the Causeway is neutral.
  Gaomi has no flag, since no fighting happened there.
- **The US side** spawns on two Fletcher destroyers, Guadalcanal's. Each one
  carries its own LCVPs (the viewer splits them off its hull). Since the fourth
  pass no landing craft spawn loose at sea.
- **Tickets** are Iwo Jima's.
- **Guns and vehicles** are each held by their nearest held flag, so by day the dock's go with Hill 148, not with the
  neutral flags beside them.
- **Flags and cloths** come from Iwo Jima's poles, with one copier per flag, so
  each cloth hangs on its own pole's bones.

Historically the Gavutu landing went in around midday on 7 August 1942. The
first boat attack on Tanambogo came at dusk and failed, the defenders
counterattacked at night, and Tanambogo fell on the 8th, after tanks came
across. A dusk or night variant (the Tanambogo assault) would be its own
level variant. Not built.

### Craters and burnt palms

`BOMB_RUNS` (sticks of bombs along a line) and `SHELL_HITS` (split between the
islands) become scene.json `craters`. `craters.js` takes a level's `craters`
(through map.html's new `preset` option) and lays them once the ground stands,
as a blast lays one: dug into the detailed ground, with decal and scorch, and
grass cleared. A crater beside a placed object gets the decal only, under the
crater code's own keep mask.

Retail has no burnt palm. So palms within 32 m of a crater are mostly made
from the retail palm, with the frond primitive dropped and the bark darkened:
- bare and upright;
- snapped (cut short and leaning);
- thrown down.
A few palms elsewhere are burnt too.

### Grass bumps

`terrain-detail.js` `LEVEL_GAIN.gavutu = 3` triples the runtime 2 m detail on
the grass mask. (Taken off on 2026-12-19, at the owner's request: the level is baked at 2 m with its own
ground, and `terrain-detail.js` adds nothing to a level baked at 2 m or finer. See "Hills".)

### Caves (proof of concept): cut and cover

The heightfield cannot overhang, and its 4 m lattice is too coarse to carve a
tunnel. So no engine change was made. Instead (`CAVES`, `make_objects.cave`):
1. **The cut.** The template's pads cut the hill out one lattice cell clear of
   the cave, and cut an approach trench to the mouth.
2. **The shell.** `gav_cave` is placed in the cut:
   - a coconut-log face round the mouth;
   - a log-revetted trench with duckboards over the dip the cut leaves;
   - limestone outcrops (convex-hull rocks) either side of and over the face,
     and boulders down the trench banks, so the mouth sits in a broken cliff;
   - an uneven rock tube, lofted from jittered sections: it winds a little,
     ramps 3 m down over 12 m, and flares into a lumpy domed chamber about
     13 x 15 x 9.5 m (tall enough for the 8.5 m flag pole), with two props and
     stores. Two rock tones in patches. Log frames shore only the first 4 m:
     the Japanese positions on Gavutu and Tanambogo were natural limestone
     caves and fissures enlarged by hand, not mined tunnels.
3. **The lid.** `cave_lid` lays the hill's own surface, as it was before the
   cut, over the cut:
   - 0.2 m under the ground;
   - coloured by the colour map;
   - with collision, so the hill is still walked on above the hall.
4. **Grass and trees.** Grass (and so the detail bumps) and trees are cleared
   from the lid.

The Hill 148 flag and its four spawns stand in the hall. Checked in game:
- a spawn in the hall stands on its floor, not on the hilltop;
- a soldier walks out up the ramp, and back in through the mouth.

Limits:
- Bots do not path inside. (Since 2026-12-19 they do: see "Bots" below.)
- The lid has no grass and no detail texture, so it shows as a smoother patch.
- The log face, the timbers and the rock are flat colour.
- The lid's front edge shows a few slivers against the face.

More caves are a row in `CAVES` and a flank with 5 m or more of cover over the
hall.

## The water: tropical, not river (2026-12-18)

The sea looked muddy: the moving sea (`water-look.js`) picks its palette by
level name, and "Gavutu" matched none, so it got the brown `river` look.
`gavutu` is now in `TROPICAL`, so both levels get the reef palette: teal
shallows over the sand, blue deep water.

## Night variant: the Tanambogo dusk assault (2026-12-18)

`python3 bake_gavutu.py --night` writes `maps/gavutu_night` (level
`Gavutu_Night`); the day level is not touched. History (sources below): the
Marines held Gavutu by the afternoon of 7 August. Company B, 1st Battalion 2nd
Marines, reached Gavutu at 1800 and went at Tanambogo by boat at dusk, after
destroyer fire; a shell set a fuel dump on the beach alight, which lit the
landing up "like day". The landing failed. The Japanese counterattacked through
the night, and Tanambogo fell on the 8th, once tanks came across the causeway.

What the bake changes with `--night`:
- **Flags.** Slipway, wharf and Hill 148 Caves are US (team 2) from the start
  and can be lost; the causeway, Tanambogo Hill and the RAAF base stay
  Japanese. The guns take the nearest held flag of either side.
- **Sky, fog and light.** Secret Weapons' Telemark: its sky mesh and cube,
  fog colour and distances, lighting and sun direction. The lens flare is off.
  The water's colours are darkened to 0.3.
- **The look in `gfx-lab.js`.** `sunByLevel.gavutu_night` is Telemark's
  moonlight, with embers drifting (the burning fuel dump). The photographed
  `qwantani_night` sky was tried and dropped: its export is as bright as a
  day sky.
- **The briefing** and the loading title ("GAVUTU-TANAMBOGO: NIGHT").

Mod-level texture paths are one folder deeper (`maps/mods/xpack2/<level>`);
the bake now rewrites every `../…/textures/` image path to this level's depth.

Not done:
- No light from the fuel fire itself (no point light at the dump).
- The landing craft are the destroyers' own, as by day, not lined up on Tanambogo.
- Star shells and flares.

Sources:
- [NPS: Marines in WWII, the landings on Tulagi, Gavutu and Tanambogo](https://www.nps.gov/parkhistory/online_books/npswapa/extcontent/usmc/pcn-190-003117-00/sec2b.htm)
- [HyperWar: the Solomons campaign, chapter 16](https://ibiblio.org/hyperwar/USN/USN-CN-Solomons/USN-CN-Solomons-16.html)
- [Wikipedia: Battle of Tulagi and Gavutu-Tanambogo](https://en.wikipedia.org/wiki/Battle_of_Tulagi_and_Gavutu-Tanambogo)

## Third pass: real holes, a cave system, flush decks (2026-12-18)

What was reported: the hill cave ruined the ground and sat a fake lid on it; the causeway
was a raised slab; the dock T-junction overlapped; quay modules left gaps; stilt house
doors were blocked by boards and posts. The cave system was the main ask: big, several
entrances, without collapsing the ground over it.

### Holes in the terrain (viewer, any level)

scene.json may carry `terrainHoles`: a raster `{x0, zn0, res, w, h, roof, rows}` with
run-length rows `[j, i0, i1, v]`. v=2 is a hole (no ground at all), v=1 is a roof (ground
only for a query from above `h - roof`, so a soldier in a tunnel under it is not lifted
onto the hill). `terrain-holes.js` decodes it; `level-terrain.js` hands it to
`Heightfield.setHoles` (CPU: `height`/`engineSurface` take the asker's y and return NaN
or `hole` in a void) and to a 1024² texture that the terrain material
(`createTerrainDetailNode`) and its shadow pass discard on. `surfaceHeight` returns
-Infinity over a hole, so nobody is taken to be swimming there. The soldier's ground,
steepness, spawn settle, air gap and camera floor pass their own y. A level without the
field is unchanged (every y defaults to Infinity).

### The Hill 148 cave system (`gavutu/caves.py`)

`CAVE_SYSTEMS` in `structures.py` is a graph: halls (domed chambers, the summit hall 16 x
14 x 7.5 m holds the `gav_hill148` flag and its spawns), bends, and four mouths (NE, E,
SE, W) joined by 2.7 m wide, 3 m high tunnels. The bake builds a signed distance field on
a 0.6 m grid (smooth union of tunnels and halls, value noise that fades out near the
floors, floors held flat), meshes it with surface nets, and writes the hole/roof raster
from where that field meets the ground.

**Portals (2026-12-18, after "that's not how a tunnel opening looks").** Real Japanese
tunnels were dug into the hill until the ceiling had enough rock over it to stand, and
their mouths are a cut approach ending in a face with the bore in it. So each mouth is
now: `dig_portals` walks in from where the mouth meets the slope until there are 6 m
of hill over the floor (2.65 m tunnel, 3 m of rock), and puts the portal there (9-21 m
in). The bores are narrow, as hand-dug ones were: 2.2 m at the shoulder, 2.65 m clear
(the noise may hollow them out but close them in by no more than 0.2 m; the bake asserts
2.2 m of headroom everywhere, along each tunnel's line and 0.4 m either side, against a
1.80 m soldier), the trench floor 1.8 m wide; the halls stay roomy.

The tunnels wind (`caves.route`): a bend every 9-14 m, up to 4 m either side of the
straight line, corners rounded by Chaikin cutting, and the floor rising and dipping up
to 0.6 m between bends. A portal's last 8 m stay straight and level to meet its arch. The
bake asserts no bend breaks the ground (a hole where no portal is).

The ground in front of each portal is levelled to its floor (filled where the slope falls
away, as the spoil terrace), 12 m out and widening from the trench's mouth, fading over
8 m to the sides and 3 m into the hill, so a man runs straight in. The trench is a hole
in the terrain (`portal_cut`, in `terrainHoles`, so no ground drawn and no ground
collision), and `portal_piece` fills it (replaced on 2026-12-20 by one sculpted rock, see "Limestone" below; what
follows is the first version) with one mesh: the trench floor, jagged walls from
it to the ground at the hole's edge, the face at its head with an arch at the bore's own
size (the face's outline is the trench's, vertex for vertex, so nothing opens between
them), the bore's first 2.4 m lined, and a rim that laps 0.9 m over the ground (sunk
0.3 m into it) and back over the face's top. The tunnel mesh is trimmed 1.2 m short of
the face, inside the lining, so the two overlap instead of leaving a light gap. Round
each portal stand modelled limestone outcrops (`cliff`: a subdivided icosphere made
blocky, bent by a few waves of noise, stepped into beds with each bed undercut, flat
shaded, its foot in the ground): a crag over the face, a line along each rim and a pair
flanking the apron. The piece, the tunnels, halls and outcrops are in the Pacific
boulders' own texture (`stn_Eur_pac_S`) over the box-projected UVs every gav_ mesh
carries. Two of the level's stone piles (`Stones_Pacif_L_m1`) sit either side of each
apron as spoil. Grass, the grass map's small stones and flowers are all cleared from the
trench and apron (the small stones had stood floating over the trench floor). The first
attempts (a rock hood standing out of the slope, convex-hull boulders round a slot in
the ground) are gone: the hood was collidable and closed the mouths.

Nothing over a tunnel is cut: the hill stands whole above
the halls. Grass is cleared over thin cover, and no preset crater lands within 8 m of the
system.

### Flush decks and joints

The quay round the wharf headland is one mesh along its polyline (`quay_line`): mitred
bends, coping level with the deck, bollards every 12 m, no modules to leave gaps. The
causeway is two mitred concrete strips (`causeway_line`) laid flush at sea + 1.3 m either
side of the bridge, with sloped stone edges and rubble, no kerbs. Grass bumps are zeroed
along both, so wheels and boots meet the deck, not tufts through it. The jetty abuts the
quay's coping square-on.

### Stilt houses

Door openings now split the louvre sill, skip the louvre and veranda posts within reach,
and carry jambs instead: every door is open from the steps.

### Not done

- Bots do not path in the caves; the flag inside is theirs to hold only by spawning there. (Since 2026-12-19 they do: see "Bots" below.)
- Vehicles query the ground without a y, so a roof is solid to them; a jeep driven into
  a tunnel will not behave. Nothing stops one yet, and since the fourth pass there are
  jeeps on the map.
- Runtime craters dug on a roof are not cut through it.
- The level glb grew to 24 MB (3.6 MB brotli), from 19 MB: the cave mesh carries its
  vertices per triangle.

## Fourth pass: dressing, vehicles, more guns (2026-12-19)

All placed by `dress()` and the guns loop in `bake_gavutu.py`, from rows in
`gavutu/structures.py` (`DRESSING`, `FENCES`, `VEHICLES`, `GUNS`) and the
per-house `INTERIORS` table. Every piece is a retail template copied out of a
donor level's `scene.glb` with its whole subtree, so the supply depots work.
Bake count: 280 interior pieces, 52 wall hangings, 30 ground props, 36 nest
sandbags, 44 fence pieces, 47 cave hall props, 20 portal props.

- **Supply.** Guadalcanal's `Ammobox` (ammo and vehicle resupply) and
  `mediclocker` (heal) beside every outdoor flag, in the barracks and the
  workshop, and in the cave halls.
- **Interiors.** Barracks (long houses): a row of `Pacifbed_M1` sleeping mats,
  table, chairs, lockers. Offices and stores in the medium houses, a table and
  crates in the small ones and the wireless hut, crate stacks and a cable drum
  in the workshop.
- **Posters.** Retail has no Philippines-map poster. The nearest is
  `Papaint_M1`, the Pacific farm's wall hanging (a screen painting hung over a
  map). It hangs on the end wall of the houses, two copies back to back so one
  faces in whichever way the wall is drawn.
- **Sandbags** from Bulge (`sandbag_2m_m1`, `sandbagi_m1`): three round every
  MG (front, two angled cheeks) and short lines at the flags.
- **Fences.** Bocage's `wdfence1_fen1_m1` panel, squashed to 0.55 of its
  height and stretched to each section, with posts, along four plantation
  lines on Gavutu and Tanambogo.
- **Cave halls.** Crates, ammo, medic lockers, tables and mats round each
  hall's edge, none within 24 degrees of a tunnel entry. The tunnels are left
  bare. Two or three props stand beside each portal apron, off the path.
- **Vehicles**, Japanese only, Guadalcanal's spawners and timing: two Ho-Ha
  half-tracks (APCSpawner) and four BlackMedal scout cars (ScoutCarSpawner), at
  the RAAF base, Tanambogo, the wharf and the slipway. No tanks or planes. The
  copied pads were CTF-only in their donors, so the bake sets every pad to
  Conquest.
- **Guns.** Nine more MG42 posts on both islands. Gaomi's two are gone.
- **Grass** is back to Guadalcanal's height (1.5).

Not checked by eye: every interior's facing, and the fences. The pane ran
too slowly for a full walk.

### Testing these: serve with `serve_viewer.py`

A level change that also moves viewer scripts (here `terrain-holes.js`,
`heightfield.js`, `level-shading-tsl.js`) needs a server that tells the browser to
revalidate. `python3 -m http.server` sends no Cache-Control, so a browser that had the
page open before runs its cached old modules behind a fresh `&v=`: the new glb draws
(the trench's rims), the old terrain code draws the ground straight over the hole. Use
`python3 serve_viewer.py <port> viewer-4x --no-remote` (no-cache on every file).

## Fifth pass: fixes from the playtest, ruins, seaplane base (2026-12-19)

Fixes from the owner's playtest screenshots. Where this section and the fourth
pass disagree, this one is current.

- **Guns, the retail way.** A retail gun node's rotation is
  `quat_y(-row yaw)`, so the barrel points along the row's compass bearing.
  The bake had `quat_y(180 - B)`, which turned every gun backwards. The MG42's
  origin is 1.42 m above its tripod feet, so MGs and AA guns are now lifted by
  the pad's lowest point. Each MG has a `sandbag_2m_m1` under its barrel and
  two cheeks folded back 60 degrees. Each AA gun sits in the middle of a
  Philippines `sandbagu_m1` ring, turned with the gun. The separate gun pits
  in `STATICS` are gone.
- The AA spawners are in Guadalcanal's vehicle rows, so the bake moved them
  "off anything built", which meant off their own rings. Only real vehicles
  (rows after `GUNS`) are moved now.
- **put() ignored the donor's yaw.** It multiplied in the donor node's own
  rotation, which for most retail props is only where the donor level turned
  them. A pure y rotation is now dropped. Real model fixes (Pacifbed,
  Papaint) are kept.
- **Medical lockers** have no modelled back. They stand only indoors, back to a
  wall (the long, medium and small houses) or back to the rock in the cave
  halls. None stand outdoors.
- **Crates** come as stacks: two side by side with one on top, laid on the
  ground's slope. Every ground prop except sandbags is moved off the roads
  and beaches (`grass_mask.png` >= 160).
- **Fences**: Gazala's `eu_fence_m1` (thin, destructible), cut to each
  section, rolled to the slope. No section within a building's clearance.
- **Houses.** Stairs are plank treads on two diagonal stringers
  (`make_objects.stair`), and the pier house has one too. The stumps stop under
  the floor boards.
- **Terrain.** The causeway's spit is capped to a 14 m bank (`narrow_spit`).
  The water off the quays is dredged to 3 m (`deepen_basin`). The causeway
  starts in the power station's yard (832, 653), so a car drives off it onto
  Tanambogo's road.
- **Breakwater** (27-29 on the 1942 map): a curved rubble mole in 20 m
  sections, running south from the bollard east of the jetty (`BREAKWATER`).
  **Pile lines**: twelve more in `PILES`, each moved to the nearest shallows
  (0.6-4 m) where all eight posts stand in the sea.
- **Reef under the water.** `scene.json water.clarity` (4.5 m) switches
  `water-look-tsl.js` to `1 - e^(-depth / clarity)` opacity, which keeps the
  colour map's reef visible down to several metres. Levels without the key
  keep the stock curve.
- **Ruins.** `house(..., ruin=)` builds burnt and shelled variants. A burnt
  house has no roof, walls left as charred stubs 0.4-2 m high, and its
  sheets and rafters fallen in. A shelled house has its +z end blown out, the
  roof stopping short of the hole, and timber thrown across the ground. Both
  are made by a cap function in `Mesh.tris`: a part wholly above the cap is
  dropped, a part across it is cut down to it. 12 of the 22 houses are ruins.
  Ruins get no interiors.
- **Seaplane base.** The two flying-boat slips now sit side by side in the
  quay's basin, in a gap in its west wall (`QUAYS` is two lines). They used to
  stand on a grass bank 40 m south of the quay. El Alamein's spare aero
  engine (`planeeng_M1`) stands at the slips, by the RAAF ramp, and in the
  engine shops.
- **Poles**: Bocage's `telepole_M1` every 30 m along four lines (`POLES`):
  from the power station to the RAAF quarters, over the causeway, and on to
  the wharf and the store. Retail has no wires.

Second look the same day:
- The MG42's mount is sunk 0.5 m so its gun sits just over the 0.9 m wall. On its feet, the gun stood too high.
- The spit cut shelves off to a sand flat 0.8 m under the sea and no deeper. It fades in at its ends and
  edges: the first cut left 20 m walls at its edge, seen through the clear water as curtains.
- Ground props keep 6 m off the causeway's line, and sandbag lines sink to the lowest ground over 2 m.
- A shelled house's long parts (the header, the veranda's top plate) are cut short where the blown end begins
  (`Mesh.cut_z`). They are no longer sheared into a slope. A part held up over the break with nothing under it
  is dropped.
- `mililocker_m1` and `milichair_m1` face -z, like the medical locker, and turn 180 (`FRONT_NZ`).
- Two AA guns were moved off the quay's back deck. The engine shops moved off the crossroads onto the grass
  strip west of it (1018, 927, bearing 165). Its iron debris went to (1046, 903).

### The coconut plantation

Gavutu and Tanambogo were Lever's coconut plantations, planted in rows. The owner dotted each
palm on a black copy of the map from the wartime photos. `gavutu/plantation.py` holds the 246
points (the image x 1.024, doubles under 5 m merged).
- `bake_gavutu` plants one of the tall Guadalcanal palms at each point (`GROVE`), and clears wild
  trees and bushes within 4.5 m of it and rocks within 3 m.
- Each palm still standing gets a bunch of a dozen nuts, green and ripening (`gav_coconuts`, no
  collision). The bunch hangs 1.8 m under the top of the trunk mesh, which runs on up inside the
  crown (`TRUNK_TOP`, measured from the glb).
- Zero to two `gav_coconuts_fallen` lie within 3.5 m of each palm.
- The bomb-damage pass burns or snaps palms near craters, the grove's included. In the first bake,
  114 of 244 kept their nuts; 216 fallen husks.

### Field guns, and three clipping fixes (2026-12-19)

- **Two field guns.** These are the AT25 we set at El Alamein's British base, the one that takes a
  scout's marker and fires high arcs (`features/base-artillery-batteries`). They replace two of the
  five AA posts: Tanambogo's (600, 560) and the north-west end of Gavutu's south ridge (1000, 1210).
  Each is laid toward the nearer US destroyer and stands in the open, as at El Alamein.
  - No vanilla level places an AT25, so the bake copies the pad node from the models tree's
    `AT25.glb`, the port from Road to Rome. It fixes the texture paths for the deeper folder and
    stamps the `AntiTankGunSpawner`.
  - The Wespe and Priest were tried and dropped (owner).
- **The bridge.** A pile line stood across the causeway bridge. A pile line now needs all eight
  of its posts more than 9 m from the causeway and 14 m from a quay.
- **The cable drum** in the workshop stuck out through the side wall. It moved in 1.1 m.
- **AA post 26** sat inside the shelled house at (1060, 938). It moved to (1062, 903), on open ground
  between the wharf and the oil tanks.

### Textures (2026-12-19)

Our objects wear the owner's seamless photos (`gavutu/surfaces.py`). The photos live outside the
repository, in the owner's `seamless-textures` folder; `GAVUTU_TEXTURES` points
elsewhere. Without them the objects keep their flat colours.
- **Which photo where** (`SPEC`): beams, posts and stilts in the dark raw wood (owner's pick);
  decks in `planks1`; house walls in one of the three painted boards, picked by the object's name;
  roofs and iron walls in the two corrugated sheets; `rust`, `steel` (grunge recoloured),
  `concrete` (two kinds), the breakwater in the Pacific boulder texture, `char` (burnt planks),
  `ash`, rope. The stilt hut's roof is now thatch.
- **Added 2026-12-20:** `concrete3-dirty` on the wharf, quay, slips, foundations and causeway (`seawall`), `bridge1`
  on the jetties, the boathouse and the stilt hut's walkway (`deck`), and `Barrels` once round each oil drum
  (`Mesh.drum`). The photos are read from the owner's `Tanambogo-Gavutu/seamless-textures`.
- **Breaking the repeat.** Each stored texture is 2 x 2 photo tiles times a grunge layer (shifted
  and turned) and soft wrapping blotches, so it is still seamless and its four tiles differ. There
  are two such layers per photo, each in two tints, for four looks. Every part (a board, a post, a
  roof slab) draws a look and a random UV offset; the pieces of one wall share theirs, so walls run
  on unbroken around their windows. Wood grain turns to run along each part's longest side.
- **Brightness.** A photo's tint matches the old flat colour's brightness x 0.7, and corrugated
  iron x 0.7 again. The silver roofs blew out in full sun without it.
- **Size.** 32 textures, about 10.6 MB, lossless WebP in the shared store (`viewer-4x/textures`),
  as the store requires. Not published.

### Playtest fixes after texturing (2026-12-19)

- **The pier at the wharf** starts on the quay's sea face (x 1130), flush with its 1.2 m deck. Every
  timber deck now cuts the sea floor under it from 0.2 m at the shore end to 2 m at the far end
  (`jetty` pad). `deepen_basin` also sinks any bank within about 20 m of a quay face, dry or not:
  the sand there showed above the sea.
- **The small houses' front header** (and the wireless hut's) ran 0.3 m up through the roof. It
  now spans from the door jambs' tops (2.1 m) to the eave, `wall_h - 2.1`; the big houses are
  unchanged.
- **The aero engine** at the small house by the wharf stood at its stairs; it moved to (1067, 964).
- **No grass through floors.** The grass map is cleared over every placed structure's footprint
  and 0.5 m round it, from its model's bounds, turned and scaled as placed.
- **The Tanambogo bunker** (`bunker1_M1`, `DUG_OUT`): the hill is cut back to its foot and 1 m
  round it, so its openings stand clear. Since 2026-12-20 that cut comes after the cave mouths are dug: their
  level aprons had buried it about a metre deep again. It also moved from (590, 582) to (578, 584), off the west
  mouth's rock and the stores beside it.

- **The owner's repainted maps** (2026-12-19): `gavutu/colormap.png` is now the owner's 2000 px repaint,
  resampled to 2048 (it matched the old one's framing exactly). The minimap is the owner's own picture,
  `gavutu/minimap.png`, copied as is whenever it exists, in place of the slope-shaded colour map.

Not done: the "Gavutu Slipway" flag still stands at the old slip beach
(1108, 1012). The night variant's US-held flags are unchanged, waiting on the
owner's call.

### Poles, the vehicle sheds, and the dark wedge from the air (2026-12-19)

- **Telegraph poles** are no longer laid blind along their lines. `dress` slides each pole up to
  9 m along its line until it is clear of every placed item's footprint (1 m margin; a store's
  door gets an 8 m apron) and at least 10 m from any other pole. The two lines that met at the
  causeway's Gavutu end now share one pole (`RUNS`/`POLES` start the branch at its last pole).
  This fixed the pole through a building, the doubled poles and the crate in a pole. 26 poles,
  the closest pair 10.1 m apart.
- **Vehicle spawns in the equipment stores.** Each `gav_workshop` (the RAAF store at 690, 598 and
  the engine shops at 1018, 927) holds the team's carrier (Ho-Ha / M3A1) and a jeep side by side,
  nosed out of its 6 m door (`structures.in_shed`, base `"shed"`). These spawns stand on the slab,
  0.25 m up, and are not moved by `free_spot`. The store's interior keeps x -3..3 clear for them.
  The causeway jeep and the slipway-road jeep stay in the open.
- **Dark wedge over the sea from altitude** (on every level, not only this one): the sun's shadow
  map (`sun-shadow-tsl.js sunLit`) counted ground past its far plane along the sun as shadowed,
  because every depth compare there fails. From 400 m up, the ground under the map's square lay
  past that plane, so a wedge of sea and seabed went dark. It now counts as lit, as `sunMapAt`
  already did. Found by switching passes off one at a time: `?gpushadow=0` was the only switch
  that removed it.

## Bots (2026-12-19, the day level)

The owner asked for 63 bots on the day level, a causeway they can cross reliably without swimming, and a way into
the caves. Japan, which holds both islands, should mainly defend: positioned round the beaches, hills and
buildings for the Marines' landings.

Measured with the headless runner (`node sim/run.mjs --map gavutu --viewer viewer-4x --doctrine commander`). The
first run had 63 a side for 4 minutes: no capture, no kill, 237,735 failed routes. Every Japanese soldier on Gavutu
was failing to route to Tanambogo, and every US boat had nowhere to land.

- **The causeway's bridge** (`gav_causeway_bridge`): the channel under it was cut from the fill to 1.6 m under the
  sea, so at either end the deck stood 0.4-2 m off a sloping bank. The bots' map (`nav-map.js`
  `rasteriseTriangle`) paints an object in that band as a wall, and the deck's end faces shut both ends: the bridge
  was an island of free cells, flood-filled `CELL_UNREACHABLE`. The bake now sets the fill back flush under the
  deck's first and last 3 m (`stamp ... "set"`, 1.2 m over the sea). The two islands are now one walkable piece
  on the map. In a 5-minute run, 17 bots crossed the bridge.
- **The AI** (`tools/bf1942-models/level-ai/gavutu/`, read by `bf42/ai_level.py` and put into the day's
  `scene.json` by the bake): Invasion of the Philippines' with the sides swapped.
  - Japan (1): `holdTheIsland` (no attacks, six defences, beaches first, then hills), `counterAttack` and
    `lastStand`.
  - The US (2): `beachhead`, `inland` and `finalAssault`, the last on Hill 148's caves (its `Base`).
  - A landing zone at every flag: a 300 m square on the flag, its beach edge the landward one (the sea sides
    measured from the bots' map). The cave flag's zone is Gavutu's east shore, where three of its four portals open.
  - The destroyers' waters (`USFleetEast`, `USFleetNorth`) are the US's and cannot be taken.
  - The night level keeps its donor's AI for now.
- **Japan defends on land** (`doctrine-commander.js` `_holdFront`, generic): a side with no enemy flag it can take
  sent one team in three to push toward the nearest enemy spawn. Here that is a destroyer, and the push point lay
  in the sea. When that point is not on land, nobody pushes, and the teams spread over every flag the side holds,
  holding at the flags' window posts (`nav-floors.js`).
  It reaches other levels too. One 5-minute run each, 32 a side, seed 1, before and after:
  - Iwo Jima: unchanged, because its push point is on land.
  - Wake: changed. Failed routes 84k before, 58k after. The US took one flag in the run before and none after.
- **The caves** (`viewer-4x/nav-caves.js`, new; `tests/test_nav_caves.py`): the bots' map has one height per cell,
  the hill's, so the summit hall (the flag) was out of every route. A man spawned there had no route out; a man
  sent there stood on the hilltop 16 m over the flag, out of its 3D capture radius.
  - The bake writes the caves' own graph into `scene.json` `caves` (`cave_routes`): each tunnel's floor line,
    each hall's floor and radius, each portal's face, and the open ground past its trench.
  - `soldier-brain.js` `legsTo` asks `caveLeg` before every move:
    - a goal in a hall: the map's route to the best portal's apron, then the tunnel by his own steering;
    - a man in a cave: the tunnel out by the portal nearest his goal.
  - A way he cannot follow is given up after `POST.stall` s (`CAVE.failed` counts them).
  - In 5 minutes at 32 a side: 85 entries and 96 exits, 2 given up.
- **No landing at Hill 148.** A landing zone on Gavutu's east shore, under the caves, was tried and taken out.
  The landing craft's water map (`LandingCraft3`, 1.4 m deep) is shut for about 200 m off that shore by the reef, so
  every boat sent there failed its route. The Marines also came ashore at the seaplane slipway, not here. The cave
  flag's order points send hulls to the north-east portal's apron and boats to the slipway's water. Only men on foot
  are sent to the hall itself. Its landing craft land on the Slipway's beach (the area carries that zone too). The
  US LCVP drivers, given the cave flag with no landing zone, had been steering for the hall every tick: 50k of the
  66k failed routes left, and the craft sat at the fleet.

Measured on seed 2, 32 a side, 10 minutes, after the fixes:
- 10,166 failed routes (the first run: 237,729 in 4 minutes at 63 a side), 246 killed, 9 captures (US 5).
- The US takes Tanambogo Hill at about 100 s, then Lever Wharf, the RAAF Base and the Causeway; Japan takes some back.
- Bots cross the bridge both ways (22 south, 12 north in one run).
- Japanese spawned in the summit hall walk out. On seed 3, 4 men who began their life outside walked into the
  summit hall by the tunnels in 5 minutes.

Open:
- US soldiers left on a destroyer once its boats have gone swim to the nearest flag. They get there; it looks odd.
- The night level keeps its donor's AI and has had no bot pass.
- No US soldier reached the summit hall in these runs: the US's `finalAssault` on the caves comes last, and in
  10 minutes the match had not got that far.

## Hills: a 2 m ground, cliffs, rain, trails; the dock as the drone sees it; Tanambogo's caves (2026-12-19)

New reference photos from the owner show Hill 148 steeper than the heightmap had it, with rock faces, buildings on
its crown, and the dock's remains from a drone. The heightmap came from 30 m elevation data, which cannot hold a
cliff. The owner's `heightmap16.png` (512², 4 m) stays the source, still edited by hand. Everything below is added
at the bake, the same every bake, in `gavutu/terrain_shape.py` (`refine`), before anything is placed:

1. **2 m lattice.** The 4 m map is upsampled cubically to 1024² at 2 m. `DIM = 1024`, `SPACING = 2.0`. The viewer
   reads spacing from the level, so nothing else changed. The ground is now 2.1M triangles, and the level's glb is
   67 MB (9 MB brotli).
2. **Steeper hills** (`HILLS`). Hill 148's crown is raised from 34.6 m to 45 m (148 ft), Tanambogo's from 15 m
   to 19 m. The profile's slope at the foot equals the owner's, so no shelf forms where the shaping starts; at the
   crown it is 2-3 times steeper. Nothing under `keep` (5 m and 2.5 m over the sea) moves, so the shore, roads,
   quays and causeway are the owner's ground.
3. **Rain** (`erode`): particle hydraulic erosion (droplets run downhill, pick up soil where they speed up and drop
   it where they slow), compiled with numba, 220k droplets, about 5 s. The capacity is a tenth of the usual value:
   the usual setting took metres off every slope evenly (sheet wash), and this one cuts branching gullies and
   leaves fans at the foot. The cut is held 4.5 m (±2 m of noise) into the hill. Over the tunnels it is held to
   the owner's ground, which the caves were laid under.
4. **Cliffs** (`cut_cliffs`), after the rain, as fresh limestone stands while the soil between is washed. In
   each sector listed under a hill's `cliffs` (bearing, half width, strength), two or three faces are formed: a band
   of the hill's height is squeezed into a tenth of its run, giving a 50-70° face with a gentler foot and brow. The
   band's height wanders with noise and the face is broken along its length. The cave mouths are dug into the
   faces (until 2026-12-20 the faces were kept 20 m off them). Hill 148 faces: west-north-west (strongest), north,
   south-south-west, and a little to the east-south-east. Tanambogo faces: west over the shore, north-north-west,
   south-south-east.
5. **Scree** (`roughen`): ridged noise on the slopes, more where the ground is steeper.
6. **Trails** (`TRAILS`, `route`, `trail`): two paths up Hill 148. One starts from the painted track on its west
   flank, the other from the east shore road. Both end at the crown. Each is the least-cost path, where cost grows
   past a 0.30 grade and on rock, so it zigzags. Each is then cut in 2.6 m wide, flat across, with its grade held
   both ways. They measure 130-180 m long, about 0.37 grade at the 95th percentile, and a 30 m rise.
7. **Paint** (`bake_gavutu.paint_hills`): bare rock from 30° (fully rock by 42°), a weathered limestone grey over
   ochre, banded with its beds and streaked. The trails are painted as trodden earth. Neither grows grass, trees or
   bushes. The owner's minimap is used as painted.

`terrain-detail.js`'s runtime bumps on the grass mask are off for a level baked at 2 m or finer (this one).

**The crown.** The water reservoir has moved from the west shoulder to the crown at (1086, 1292). A look-out hut
stands beside it. The 1942 photos show buildings along the crest.

**The square house by the slips** (`make_objects.hip_house`, `gav_house_square`), from the photos "No jungle here in
42" and "Cemetery on Gavutu": as wide as it is long (14 m, plus a 2.5 m veranda all round), raised on stumps, under
one low pyramid roof of iron with a finial. Its place and the dock round it: "The main dock, second pass" below.

**Tanambogo's caves** (the "ENEMY CAVES" of the 1942 annotated aerial; `CAVE_SYSTEMS[1]`). A hall under the hill
top and a store to its north-east, with three mouths, each in a steep face: west over the shore, north-west, and
east-south-east toward the village. The flag stays on the hill top. The bake reports 1.1 m of rock over Hill 148's
tunnels at least, and 2.3 m over Tanambogo's. The viewer draws one hole raster, so `bake_gavutu.merge_holes` joins the systems' rasters,
which share one 0.5 m grid (`caves.py` snaps them). `terrain-holes.js` `SIZE` is now 2048 (4 MB), because the
union is 1214 x 1672 texels. Each system's box holds only its own portals. Given every portal, each box had
spanned both islands, and the bake took 2:45 instead of 27 s.

### Limestone (2026-12-20)

**Cliffs in 3D** (`gavutu/cliffs.py`). The ground is one height per point, so a face in it is a smeared ramp. Each
face is dressed in modelled rock: four walls, two ledges and three boulders (`gav_cliff_1..4`, `gav_ledge_1..2`,
`gav_boulder_1..3`). Each is a signed distance field (beds 0.9-1.9 m thick, cut into blocks along joints) meshed by the
caves' surface nets, with a coarser collision mesh. `place` finds every slope over 38°, walks to its foot and brow,
scales a piece to the rise and drops 0-3 boulders below it. It keeps off the trails, the trenches, what is built and
the tunnels' roofs. The viewer batches the repeats: about 180 walls and 240 boulders.

The seamless-texture folder has no stone, so `cliff` is mixed from the retail stone textures already in the store
(Stones_Africa and Stones_Euro, toned to limestone), and `cliff_top` (the mossy ledges) adds Stones_Russia's lichen.

**The entrances.** `portal_piece` is now one rock, sculpted the same way, with the trench and the arch cut out of it.
The old face gave every small quad its own texture offset, which drew lines fanning out from the arch. `dig_portals`
looks up to 24 m in and 30° round for the steepest spot, so trenches are 1.5-8.5 m (they had reached 30 m). The bake
stops if one passes 12 m. `cliffs.place` frames each mouth first, with a wall on either side and a ledge over it.
`paint_portals` fans trodden earth out of each trench into the grass, its edge broken by noise, and paints the steep
banks as rock.

**No view out under the world** (`caves.leaks`, run on every bake by `cave_leaks`). It casts 6,000 rays from each of
several hundred eye points along the tunnels, in the halls and in front of the portals. The bake stops if any ray
meets no rock facing it and runs on under the ground. It found the cause of the sky showing through the cave walls:
`surface_nets` turned each triangle by a noisy normal, so on tight folds a few faced into the rock and were not drawn.
They are now wound by the grid edge's own sign.

**Trails.** Rock piles keep their whole reach off a trail, the east trail goes round the reservoir (`TRAIL_ROUND`),
and the bake stops if a finished trail has a step over 0.8 m in a metre.

**Lockers.** The medical and military lockers have no back. In the houses they stand 2 cm off a blank
stretch of wall, never across a window (tested). In a cave
hall `dress` measures the rock behind (`caves.first_hit`) and puts each one where it is flattest, its whole back in
the rock. A second locker is left out where no flat rock is left; the bake stops if a hall has no medical one.

**Dock ladders** (`Mesh.sea_ladder`). 17 working ladders from 1.4 m under the sea to the deck: 5 on the quay, midway
between fenders, 4 on the wharf and 8 on the two long moles. A mole's first ladder stands 26 m out: on the beach wall, one
at 20 m had the sea bed 0.7 m down, where a soldier stands beside it and never catches it.

Tests: `tests/test_terrain_shape.py` covers where cliffs may stand, that `leaks` sees a missing or turned triangle, the lockers' walls, the wharf's ladders,
a riser's shape, that the rain never cuts below its floor or into the
sea bed, that a trail reaches the top of a steep cone and winds at a walkable grade, and `merge_holes`.

### The main dock, second pass (2026-12-20)

Laid over the colour map from the April 1942 aerial, a second 1942 aerial, the drone photo and the mission maps.

- **Layout** (`gavutu/structures.py`). The wharf is an L on the headland's corner (`gav_wharf`), with the seawall
  (`QUAYS`) running back from it to the basin head. `MOLES` are straight concrete moles: the long one out of the basin,
  its short end piece, and the wall off the beach that runs into the curved stone breakwater (`BREAKWATERS`). Three
  square foundations stand in the shallows beside it. The rubble spit and the old breakwater are gone. `FILLS` raises
  the ground behind the wharf and at the basin head.
- **The square house** stands at (1084.6, 971), behind the two slips. In the April 1942 photo the centre of the big
  square roof is near (1078, 991), about 20 m away; it was moved toward the slips on purpose.
- **Its build.** The walls run up into the roof. The roof is solid iron with a fascia, on rafters, hip beams, ceiling
  joists and a king post. The veranda and the steps have railings.
- **Flicker.** Window trim, corner boards and sills shared a plane with the wall on several houses. `Flicker` in
  `tests/test_terrain_shape.py` checks that no two materials share a plane on any building.
- **The causeway** has stone sides (`causeway_stones`) and a road of coral and dirt, stonier toward the edges
  (`paint_causeway`, in memory only). The concrete deck along it is gone. `gav_causeway_bridge` has concrete
  abutments and piers with a plank deck, after the photo taken on it. Whether the planks are original or an American
  repair is not known.
- **Closed rock.** Every cliff, ledge and boulder is now a closed body with a rocky back and a bottom, and its
  collision mesh is 0.12 m outside what is drawn. `Solid` checks both meshes. This costs triangles: 767,132 for the
  cliffs, up from 492,124.
- **Walked in the game:** every cave mouth, both trails, the causeway with its bridge, the wharf, the moles and the
  house in one door and out the other. Every dock ladder was climbed out of the water.

### The horizon (2026-12-20)

The real land round the map now stands on the horizon: the Florida Islands, Tulagi, Savo, Guadalcanal and Malaita.
Before, there was only open sea.

- **Data.** Copernicus GLO-30, the source in "The data" above, four tiles (8-10 S, 159-161 E). The tiles are not in the
  repository; `gavutu/backdrop.npz` is the mesh made from them, and `gavutu/backdrop.py` says how to rebuild it.
- **Mesh.** Rings round the map's middle out to 110 km, each 4.5 % further out than the last, half a degree a step:
  42,968 triangles in one draw. Far land sinks with the Earth's curve. Land the map's square cuts through runs down to
  a shore at the edge.
- **In the viewer** (`level-sky.js` `setupBackdrop`). The far plane is 2.3 km out, so the land is drawn like the sky
  box: shrunk round the eye, after the sky and under everything else, with no depth. It is placed as each camera
  draws, because one frame of a plane's travel would swing it by degrees. The level's fog colour is mixed in by
  distance. It has no collision and nothing can reach it.

Open:
- The far land is green forest and beach by height only, with no texture. The land nearest the map (1.3 km) is the
  plainest.
- The shore nearest the map is angular seen from 400 m up. No aircraft spawns on this map.
- At night the far hills show as a faint moonlit line from the hilltops; from the water the mist hides them.
- Whether the sea's reflection shows the far land was not checked.
- The night level is baked from the same code. Its bots have had no pass.
- No bot route was measured over the new ground. Hill 148's trails are for players first.

## Sixth pass: flags, the command post, US-only tanks, landing zones (2026-12-20)

Two playtest lists from the owner, and their follow-ups.

**Flags** (`structures.py` `FLAGS`, `bake_gavutu.py` `ROOF_FLAGS`, `FLAG_AT_SPOT`):
- Three flags stand on roofs, each captured from the ground round its building:
  - Lever Wharf on the long warehouse by the seawall.
  - Hill 148 on the look-out hut on the summit.
  - The Causeway on the power station.

  A roof flag's spawns ring the building, outside its walls.
- Gavutu Village sits in front of the workers' quarters. The Slipway flag is gone.
- Tanambogo Hill is pinned to the crown's south shoulder (601, 623): the crown is over the cave.
- Each cave has its own flag in a hall, 55-70 m from the hill-top flag.
  - **Capture radius per flag** (`controlPoints[].radius`, measured in 3D):
    - A hall's flag: radius up to 8 m, and 2 m short of the nearest open ground. It cannot be taken from the hill.
    - A flag in the open: up to 25 m, and 2 m short of the nearest cave floor. It cannot be taken from a tunnel.
- **Tanambogo Beach** (neutral), on the north-west landing beach.
- **Cloths.** The bake now names each copied cloth after its own flag (`extras.point`). Before, it kept the donor's name, so the page never found a flag's US cloth, and a US-held flag flew the atlas's Union Jack.

**Vehicles** (`deployables.js` pads):
- Every land vehicle is filed under a neutral flag by the flag's `objectSpawnerId`, so nothing drives at the start. A side that takes the flag gets its own template.
- The pads:
  - The wharf store's APC and scout car.
  - The Causeway's scout car, south of the power station, facing 160.
  - The village's scout car.
  - Tanambogo Beach's two Shermans. They are the US side's only: their pad has no Japanese template, so a Japanese capture spawns nothing. The Marines landed two M3 Stuarts there on 8 August, and retail's Sherman stands in for them.
- The RAAF store's pair is gone.
- Guns match no flag's id, so they follow none and stay their side's all round, as before.

**Kits** (`kit-swaps.js`): on both Gavutu levels the US engineer can take the shotgun and the US assault the M2 flamethrower, as on Guadalcanal.

**Props:**
- **The square house is a command post** (`INTERIORS`): two conference tables with eight chairs, two desks, lockers on three walls, a medical cabinet, crates and an ammo box. All lockers stand 6.47 m from the middle, against the walls.
- **A round sandbag position** under Tanambogo's crown: eleven 2 m walls on a 3.6 m ring, open toward the hill flag. Each wall stands on its own middle and is tilted with the slope (`DRESSING` rows marked "slope").
- The warehouse spool moved 1 m off the wall.
- Each fence line's short last panel is dropped. The RAAF fence is open where two tracks cross it.
- The causeway's rocks are kept off its road at the bends.
- Both AT guns moved off the edge and out of the rocks.
- A ladder was added in the boathouse.

**Fixes to existing pieces:**
- **Stairs.** Long-house stair feet on Tanambogo stood 0.4 m off ground that neighbouring pads had blended down. Every house pad is now stamped again ("fill") after the base pass. The worst foot is now 0.04 m off the ground.
- **Sea ladders.** These start 0.8 m under the sea (`sea_ladder`). A swimmer only takes hold while the ladder's middle is above his origin, which floats 0.2 m down. From 1.4 m down, a 1 m deck's ladder had its middle level with it, so the grab was a coin toss.
  - All 20 sea ladders now take a swimmer who swims in from within 2 m.
  - The boathouse ladder has a fender behind it.
- **The horizon** (supersedes "no depth" above): the backdrop draws twice, colour without depth and then depth without colour. It now hides the sea where it is nearer than the far plane. The depth is compressed toward the far plane: a single pass flickered there, and the two passes keep it steady.

**Landing zones** (`level-ai/gavutu/AI/StrategicAreas.con`, written by `level-ai/gavutu/gen_areas.py` from the bake's flag positions; supersedes the 300 m squares under "Bots"):
- One area for each of the nine flags, named for it, plus the two destroyers' waters.
- Six landing zones on the beaches the owner marked on the wartime maps:
  - On Gavutu:
    - the basin's head, between the moles where the slips are;
    - the dock-side beach south of the long mole;
    - the north-east beach under the fuel tanks.
  - On Tanambogo's north shore:
    - the north-west beach (the beach flag);
    - west of the boathouse;
    - the cove east of the jetty.
- Each box runs from about 20 m inland of the waterline out to sea. A crew bails only while its grounded craft is inside a zone. With the beach edge at the waterline, a craft that ran up the sand left the zone and its crew stayed aboard.
- **Checked** (16 bots, the pane in view): one LCVP beached on Tanambogo's west beach at 99 s and another at the basin's head at 141 s. Every crew got out.

Open:
- The night level still uses its donor's AI.
- The landing zones were watched for one wave, not a whole round. The tank beach, the dock beach and the two east Tanambogo zones have not had a craft yet.
- The Shermans' bots (driving inland from the beach) were not watched.

## Seventh pass: the whole mole, the night lamps, a land-only night (2026-12-21)

**The long mole is one piece.** The drone photo shows a breach near the end of the basin's long mole. That is today's ruin: the photo is recent, and the mole has likely broken up further since the war. `MOLES` now lays the mole whole, as it would have stood in August 1942.

**Night: no ships.** `--night` places neither Fletcher. The Marines already hold Gavutu that evening, so the US side starts from its four flags there (16 land spawn points), and every vehicle is a land one. The briefing now says the attack goes in from Gavutu.

### Night lamps

Four lamp models (`make_objects.lamps()`), kept to very basic geometry. Each carries an `extras.lampLight` node at its bulb, and the night bake hangs them:

| model | stands for | placed | light |
|---|---|---|---|
| `gav_lamp_pendant` | flex cord, small white enamel cone shade, bare pear bulb | each intact house, hung from the roof over it: 2 in a long house, 2 in the command post, 1 in each other house and the wireless hut | 9 m, 68 deg |
| `gav_lamp_reflector` | the 1930s dish ("RLM") works reflector: green enamel outside, white inside, on a conduit drop | 3 in each engine shop, 2 in the power station, 1 in the boathouse | 14 m, 62 deg |
| `gav_lamp_pole` | pipe bracket and brace with a shallow radial-wave shade | every second power pole, 5.6 m up, its arm out over the line the poles follow | 16 m, 60 deg |
| `gav_lamp_cave` | bare bulb in a wire guard on a short rod, as the Japanese strung their tunnels off a generator | one in each hall and one every 14 m along the tunnels, hung from the rock overhead | 9 m, 86 deg, plus a 1.2 m glow above the bulb; flickers |

- **Count:** 74 lamps: 32 in buildings, 13 on poles, 29 in the caves. Ruins get none.
- **Colour:** about 2200 K amber (`WARM`); the cave bulbs are a little deeper.
- **Metal:** the shades' undersides use a plain white enamel colour; the brackets and guards use the steel and iron photo materials.
- **The cave glow:** it is unshadowed, so the bake skips any cave lamp with less than 1.6 m of rock between it and the hill's surface above.

**The light** (`viewer-4x/lamp-light-tsl.js`, WebGPU only; `?lamps=0` turns it off):
- **Lighting:** up to 10 lamps at once, within 240 m, each a spotlight pointing straight down, added in the fog node beside the gunfire flashes (`fog-tsl.js`), so every fogged material takes it (`?lampSlots=N` to try other counts).
  - **Who gets a slot:** the nearest lamps whose light reaches into the view. A cave lamp only counts within its range plus 15 m, since it's underground and nothing outside sees it.
  - **No switching on:** lamps near the cut (the first lamp left out, or the reach) are dimmed over the last quarter of that distance, so a lamp coming in starts dark. Each lamp's weight also eases over 0.4 s, so turning the view fades too. With 6 slots and no fade the lamps lit only within about 60 m and visibly came on as you walked up.
  - The fog node multiplies a colour the night has already lit. The lamp's term is therefore divided by the night's shaded light (`sun-shadow-tsl.js` `shadedLightNode`), so a lamp lights a surface by that surface's own colour: amber on a blue night, not a brightened moonlit blue.
  - The added light is capped at what a 60 % pale surface would give back (`LAMPS.albedo`). Without the cap, grass tips the moon already lit burnt white.
- **Shadows, static only:** a 10 x 10 atlas of 256-texel tiles, one per lamp, storing each caster's distance from the lamp over its range.
  - A lamp's tile is drawn once, from the level's statics and the terrain, the first time it comes within 240 m. Drawing starts 15 s after the level appears, so anything loaded late is in the tile. Tiles are drawn one per frame, at most 17 ms each on this machine. A lamp lights nothing until its tile is drawn.
  - **The atlas is cleared on the first frame**, before any material reads it. Left untouched until the first tile, the GPU texture was made again when that tile drew into it, while every material kept the destroyed one. WebGPU then dropped each batch of draws that read it ("Destroyed texture ... used in a submit", 2414 times in 2415 frames). That was the level blanking for a frame with only the sky left.
  - The lamp camera keeps the palms' near/far swap (`userData.treeSwap = false`, as the water's camera does).
  - Men and vehicles cast no lamp shadow.
  - The near plane sits at 0.45 m, past each lamp's own shade.
  - **Why static:** the first version redrew the moving casters every frame and redrew every tile whenever a frozen caster changed. With bots that took a slower machine from 50-60 FPS to about 9, with lag spikes.
- **The fog:** the volume-fog march (`volume-fog-tsl.js`) adds the 2 nearest lamps' light, shadowed, to the haze and the ground fog at every step. This gives a cone of amber light under each lamp, with shadows cut through it.
- **Bulbs:** a `gav_lamp_glow` material is swapped for an unlit one with values over 1, so the bloom catches it.

**Checked:**
- A table and chairs in the command post are lit through its door.
- A pole lamp's cone shows in the haze, with the pole and a palm's shadow through it.
- A cave tunnel is lit all round, with the next lamp's pool further along.
- **Cost** (this machine, 63 bots, a fixed camera over the pole line, drawn at 3.5x pixel ratio to load the GPU):

  | setup | FPS |
  |---|---|
  | `?lamps=0` | 44.4 |
  | 6 lamps lit (lit out to 64 m) | 40.1 |
  | 10 lamps lit (lit out to 167 m, now) | 38.4 |

  Earlier, with 16 bots and shadows of what moves drawn every second frame, 12 lamps cost 49 FPS against 57.5 off, and a slower machine dropped from 50-60 FPS to 9.
- **No blank frames:** with 63 bots and 2.5x pixel ratio, a tour of all 74 lamps (every tile drawn during it) logged no frame whose world pass drew under 30 % of the usual triangles and no WebGPU error. Before the atlas fix the same tour logged 2414 errors. The day map logs none.
- `test_terrain_shape.NightLamps` checks the models, their light nodes, the table of lamps per building, and that each building lamp meets the roof or truss over its spot.

Open:
- WebGL draws no lamps (it is being phased out).
- A destroyed static keeps its lamp shadow.
- Alpha-cut casters (palm fronds) cast their whole card into lamp shadows.
- A lamp coming within reach costs one frame of up to 17 ms for its tile.
- The fog's two cones go to the two brightest lamps; when that pair changes, a cone moves at once.
- Lamps light the fog only where the volume-fog pass runs.
- No lamp can be shot out.

## Eighth pass: an even night, fires in the craters, the stores driven out of (2026-12-21)

From a night playtest with 63 bots.

- **Ticket bleed.** Japan bled 30 tickets a minute from the first second, whatever it took.
  - Cause: the flags copy Iwo Jima's rows. A held flag weighs 25 and a neutral one 0 for good, and the Marines' four held flags (100) passed the engine's 99 (`round-state.js` `BLEED_WEIGHT`). Japan's rate was the assault's 30 a minute, four times that on a 64-slot server.
  - Night only: every flag weighs 20 (`NIGHT_AREA_VALUE`) and both sides bleed 10 a minute (`NIGHT_BLEED`). Four of eight bleed nobody; whoever holds five bleeds the other side.
  - The day keeps its assault rule (Japan's five flags bleed the Marines until they take one). Its neutral flags still weigh 0, so the Marines must hold four Japanese flags to make Japan bleed. Open.
- **Four flags an island at night.** `tan_beach` is gone from the night (`structures.NIGHT_FLAGS`). Gavutu: village, wharf, Hill 148, its caves. Tanambogo: causeway, hill, caves, RAAF base. The day keeps the beach, where the Shermans land.
- **Night vehicles** (`structures.NIGHT_VEHICLES`): no Shermans, since there is no landing. The RAAF store's Ho-Ha and Black Medal are back for the night only, Japan's at the start, as the wharf store's pair is the Marines'. (The day removed them on 2026-12-20, and still does.) Vehicles respawn on their spawner's timers (Guadalcanal's).
- **Out of the stores.**
  - The bounce: the wheels stood on the ground 15 cm under the slab's top while the hull hit the slab. The slab now draws only, and the pad raises the ground to 1 cm under its top, so the ground is the floor. Checked: a jeep driven in the wharf store holds its height to the centimetre, pitch -0.5 deg.
  - The door: the bots' car map widens every wall by 4 m and the tank map by 3 (`nav-map.js` `brushOffsets`), so the 6 m door was shut to them. It is 10 m now.
  - The front half: the crate stacks and an aero-engine beside the parked pair, widened the same way, shut the store across its middle. All the dressing is at the far wall now; the car map then shows an open lane from the pair out of the door.
  - The causeway was shut to bots' vehicles from end to end: its edging rocks, 3.9 m out from the centreline, were colliders, and the car map (Car4) widens every collider by 4 m, which closed the 7 m road. A route from the wharf to the RAAF store came back empty. The rocks only dress the fill's slopes into the sea, so they no longer collide (`causeway_stones`). That still left the 5 m bridge: the bots' vehicles plan on Tank0, which widens water by its 3 m brush too, and water either side covered the deck. Gavutu's Tank0 brush is 2 m now (`TANK_BRUSH`, both maps); a route from the wharf store to the RAAF store comes back in 17 legs.
  - Checked with 63 bots on the night (2026-12-21): within two minutes every store vehicle had a driver and left its store, and a Japanese scout car crossed the causeway and the bridge from the RAAF store to the Gavutu side.
  - The bots still backed in: a bot whose goal lies behind it backs up to turn (the engine's driver, `bot-vehicle.js` `actionStatusDecision`), and in a 12 m store that only takes it deeper. So the pair now stand 3 m out of the door, on the store's apron, nosed out (`structures.in_shed` lz 13). A player drives in and out freely.
- **Fires.** Five bomb craters burn all round, both maps (`FIRES`, scene.json `fires`, map.html `tickLevelFires`).
  - Each is the tank wreck's own fire (`blast-fx.js` `burn`, the `vehicleTank` tier's flames and smoke, not the retail e_PanzFire). It is lit again if something clears the fires.
  - A man standing in one takes the game's fire damage (`fireContacts`, 2.5 HP a second), as in any wreck's fire.
  - The bake picks the bomb craters at least 35 m from any flag and as far apart as it can: three on Gavutu, two on Tanambogo.
- **The scope under the fog** (WebGPU). The scope was handed only WebGL's post chain, and WebGPU's had no `fogInto`, so it saw through the haze, the lamps' light in it, and the night fog on the far islands.
  - `gpu-post.js` `fx.fogInto` runs a volume-fog march of the scope's own and lays it back into the scope's target over its depth. The late effects (smoke) are then drawn after it, as the main view draws them.
  - It showed black (playtest, 2026-12-21): its scratch target had `depthBuffer: false`, which in this three build takes no quad draw. It has a depth buffer now.
  - And twice the fog: the scope drew the world with the ground fog its materials take, then the march laid it again. The scope's draw now holds it off (`fx.holdWorldFog`), as the main view's does.
  - Scoped, 63 bots: 30 FPS with the fog and 30.7 without (`?pipfog=0`), against 42 unscoped. The drop is the scope's own second draw of the world (1280 square).
- **Smoke under the lamps.** The battle smoke, the blast sprites and the blast volumes have their own light and never reached the lamps. Each now adds `lamp-light-tsl.js` `lampSmokeAt` once a puff: per vertex, or at the cloud's centre.
  - Unshadowed: a texture read in a vertex varying does not build in three r169.
  - Effect particles (a burning tank's retail smoke) already took the lamps through the scene's fog node.
  - **In front of the cone.** The cones are the fog pass's, laid before the smoke and to the wall behind it, so a cloud behind a cone covered the light in front of it too: a dark hole in the cone (playtest, 2026-12-21). The first fix guessed that light once a puff, from six points along the line to the eye. Those points slid in and out of the narrow cones as the eye moved, so smoke flicked between dark blue and bright cream at random distances (second playtest, same day). Now the fog pass marches the lamps' share alone into a buffer of its own (`volume-fog-tsl.js`, the same steps, air and light as the cones, only while a lamp is lit), keeping per pixel the light and its luminance-weighted mean distance. Each smoke fragment reads its pixel (`lampFrontPix`) and adds the part in front of it, split softly around that mean (2-8 m wide). At the puff's cover `a` the frame keeps the light in front of the puff and `1 - a` of the light behind. The scope's march keeps a buffer of its own. Checked walking in toward lamp 9 on the causeway, a fire 20 m behind it, in 4 m steps: the cone's light spreads over the smoke smoothly as the eye comes in, with no jumps.
- **Bots keep out of the sea at night.** The infantry search map wades 0.4 m instead of 1.5 (`NIGHT_WADE`). Nobody lands from the sea at night. The day keeps 1.5 m for its landing craft.

- **A carrier for the day.** USS Enterprise covered the landings, so the day has her: Midway's `enterprise` (`CARRIER` in `gavutu/structures.py`), in deep water east of Gavutu at (1800, row 1150), her bow toward Tanambogo, with her soldier spawns, her two LCVPs and her AA batteries. The bake's Enterprise carries one deck aircraft of each kind she spawns, an SBD and a Corsair. `DECK_ONLY` in `bake_gavutu.py` drops the Corsair and copies the SBD again where the Corsair stood, so her deck holds two Dauntlesses and nothing else. A ship row may now name its own donor level, and its pad comes from that level alone.
- **No AA at night.** The night has no aircraft, so its three AA posts are machine guns, each in a sandbag nest like the other MG posts (`bake_gavutu --night` swaps the `AAGunSpawner` rows for `MachinegunSpawner`).

- **Bot names.** The retail name lists are per level, and Gavutu is in none of them, so its bots took the page's stand-ins: German names for the Japanese. `OWN_LEVELS` in `bot-names.js` gives both maps the game's Japanese and American lists.
- **Seaplane wrecks.** The Yokohama Air Group's flying boats and float fighters were destroyed at their moorings by the carriers' strikes of 7 August. Both maps now have the owner's two wreck models (`gavutu/wrecks`, `WRECKS` in `gavutu/structures.py`), an H6K4 Mavis and an A6M2-N Rufe. They sit in the seaplane basin between the seawall and the first mole, where the slips come down, 4-6 m deep: the Mavis in the basin's mouth with its wings along it, the Rufe nosed in at the foot of the slips. The landing boats land south of that mole (GavBasinBeach in the bay between the moles, GavDockBeach beyond the second), so none of their ways runs into the basin, and the wrecks carry no collider. A first placement in the lagoon on the west shore was the wrong side of the island: the seaplane base was the dock side.

Open:
- The day's 0-weight neutral flags (above).
- Smoke under a lamp is not shadowed.
- Two lamps' light on one pixel's ray, far apart, split at their mean distance: a puff between them takes half of each.
- A bot that drives a vehicle into a store can still back itself in deeper.
