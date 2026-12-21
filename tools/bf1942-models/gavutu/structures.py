"""Gavutu-Tanambogo's structures and guns, first pass (2026-12-18).

Read off the owner's overlay of the July 1942 intelligence map (NH 97748,
"G-2 NECAL, revised 14-8-42") on the heightmap
(`~/Claude/Tanambogo-Gavutu/guide_heightmap-reference.jpg`, the colour map's
frame). Positions are colour-map metres: x east from the west edge, row south
from the north edge. `bearing` is the compass bearing (degrees, clockwise from
north) of the template's long axis, its local z. The number in each comment is
the map's own key.

Retail stand-ins only: what each one stands for, and what should be made for
it, is in features/gavutu-tanambogo/README.md ("Structures").

`STATICS` rows: (template, donor level, x, row, bearing, how) with `how`
"ground" (lowest point on the lowest ground under it) or "water" (a pier: its
deck at the donor's height over the sea).
`GUNS` rows: (spawner kind, templates by team, x, row, bearing, base index).
"""

import math

PHIL = "invasion_of_the_philippines"
GUAD = "guadalcanal"
ALAM = "el_alamein"     # its spare aero engine (planeeng_M1), from the Axis hangar
MIDWAY = "midway"
GAV = "gavutu"          # this level's own objects, gavutu/make_objects.py
WRECK = "models/Daihatsu.simple"   # a retail vehicle model glb, placed as a static (`how` "wreck")

# `how`: "ground" (a retail object's lowest point on the lowest ground under
# it), "base" (an own object's origin on the median ground under it), "shore"
# (walk from the given land point along the bearing to today's waterline; the
# origin goes there at sea level), "sea" (origin at sea level where given),
# "water" (a retail pier: the donor's deck height over the sea).
STATICS = [
    # Tanambogo: the RAAF base on the north shore
    ("gav_house_long", GAV, 645, 502, 160, "base"),         # 1-3: RAAF quarters, four in a row
    ("gav_house_long_burnt", GAV, 662, 511, 160, "base"),
    ("gav_house_long", GAV, 680, 520, 160, "base"),
    ("gav_house_long_shelled", GAV, 697, 529, 160, "base"),
    ("gav_seaplane_ramp", GAV, 718, 500, 15, "shore"),      # the RAAF slipway
    ("gav_boathouse", GAV, 752, 505, 5, "shore"),
    ("gav_jetty", GAV, 772, 500, 5, "shore"),               # 10: the jetty north
    ("gav_house_medium_burnt", GAV, 738, 540, 75, "base"),        # 11 and the two small ones below it
    ("gav_house_small", GAV, 738, 565, 75, "base"),
    ("gav_house_small_burnt", GAV, 738, 574, 75, "base"),
    ("gav_workshop", GAV, 690, 598, 30, "base"),            # 14: equipment store (German map: Geraetelager)
    ("gav_house_small", GAV, 655, 638, 20, "base"),         # 9
    ("gav_house_small_shelled", GAV, 673, 647, 20, "base"),         # 12
    ("gav_house_medium", GAV, 722, 645, 80, "base"),
    ("bunker1_M1", GUAD, 578, 584, 0, "ground"),            # Japanese wireless in a dugout, in front of the cave mouths
    ("gav_wireless_hut", GAV, 566, 604, 90, "base"),
    ("sandbagu_m1", PHIL, 648, 590, 200, "ground"),         # 6-8: dugouts
    ("sandbagu_m1", PHIL, 645, 612, 250, "ground"),
    ("sandbagu_m1", PHIL, 667, 626, 180, "ground"),
    ("gav_jetty", GAV, 790, 608, 90, "shore"),              # 13: the wood jetty, east
    ("gav_power_station", GAV, 817, 655, 120, "base"),      # 15, 16: power station at the causeway (German map)
    ("gav_house_small", GAV, 846, 662, 120, "base"),
    # Gavutu, the wharf end
    ("gav_wharf", GAV, 1145.8, 896.3, 332.2, "sea"),        # 21: the concrete wharf, one broad slab along the headland's sea face
    ("gav_fuel_tank", GAV, 1100, 881, 225, "base"),         # TANKS, on the wharf headland
    ("gav_fuel_tank", GAV, 1117, 877, 135, "base"),
    ("gav_workshop", GAV, 1103, 903, 242.2, "base"),        # the long roof beside the seawall on the 1942 photo
    ("gav_drum_dump", GAV, 1062, 908, 20, "base"),
    ("gav_drum_dump", GAV, 1000, 972, 70, "base"),
    ("gav_drum_dump", GAV, 1112, 995, 160, "base"),
    # the flying-boat slips, side by side at the basin's head, and the big square house on the apron behind them
    ("gav_seaplane_ramp", GAV, 1105, 936.5, 62.2, "sea"),
    ("gav_seaplane_ramp", GAV, 1114.7, 955.6, 62.2, "sea"),
    ("gav_house_square", GAV, 1084.6, 971, 152.2, "base"),  # pyramid roof (1942 photos); its front to the basin
    ("gav_house_medium_shelled", GAV, 1060, 938, 60, "base"),       # 24
    ("gav_workshop", GAV, 1018, 927, 165, "base"),          # 25: the engine shops, on the grass beside the crossroads
    ("gav_house_medium", GAV, 985, 987, 0, "base"),         # the store
    ("gav_house_small_burnt", GAV, 992, 965, 0, "base"),          # 45
    ("gav_house_small", GAV, 1065, 993, 30, "base"),
    ("gav_house_small", GAV, 1106, 990, 242, "base"),       # 30, 31, F.S.: the small white house left of the square one
    ("gav_iron_debris", GAV, 1046, 903, 0, "base"),
    ("gav_iron_debris", GAV, 1060, 962, 90, "base"),
    ("DaihatsuSimple", WRECK, 1014, 903, 290, "wreck"),    # Marine Corps photo 3-1: retail Daihatsu, beached
    # Gavutu, the east shore road and the hill
    ("gav_house_small", GAV, 1150, 1068, 0, "base"),
    ("gav_house_medium", GAV, 1152, 1097, 90, "base"),      # 32-36: houses along the east shore
    ("gav_house_medium_burnt", GAV, 1152, 1145, 90, "base"),
    ("gav_house_medium", GAV, 1150, 1183, 90, "base"),
    ("gav_house_medium_shelled", GAV, 1150, 1240, 90, "base"),
    ("gav_house_small_burnt", GAV, 977, 1097, 45, "base"),        # 44
    ("well_eu_M1", MIDWAY, 1005, 1097, 0, "ground"),        # the well
    ("gav_reservoir", GAV, 1086, 1292, 160, "base"),        # 40: water reservoir on Hill 148's crown (German map, 1942 photos)
    ("gav_house_small", GAV, 1062, 1294, 70, "base"),       # the look-out hut beside it on the summit
    ("gav_house_long", GAV, 942, 1118, 0, "base"),          # 41: workers' quarters, west shore
    ("gav_house_long_shelled", GAV, 942, 1146, 0, "base"),
    ("gav_stilt_hut", GAV, 925, 1178, 270, "shore"),
    # (each AA gun's sandbag ring is laid with it: bake_gavutu `dress`)
    # The flying-boat anchorage (the Japanese mooring chart): buoys and post lines
    *[("gav_mooring_buoy", GAV, x, row, 0, "sea") for x, row in (
        (470, 470), (500, 380), (610, 360), (730, 400), (880, 400), (980, 470),
        (1000, 600), (1180, 520), (1260, 700), (1290, 860))],
    ("gav_mooring_posts", GAV, 950, 715, 148, "sea"),
    ("gav_mooring_posts", GAV, 1150, 845, 60, "sea"),
]
# More lines of old piles standing in the shallows (2026-12-19): moorings, fish
# traps and the stumps of piers gone. (x, row, bearing); a line is laid only
# where all its posts stand in the sea.
PILES = [(735, 478, 100), (800, 585, 20), (880, 612, 135), (958, 860, 150), (905, 1150, 0), (912, 1105, 170),
         (1188, 1045, 175), (1185, 1135, 10), (590, 455, 290), (560, 520, 200), (1160, 870, 95), (1010, 850, 230)]
# The dock, traced off the 17 April 1942 photo laid on the colour map, with a second 1942 aerial, NH 97748 and the
# owner's drone photo to say what each line is (2026-12-20): the wharf slab on the headland's sea face, a seawall from
# its inner corner down the basin's north side, the slips on the beach at the basin's head, a long straight mole on its
# south side, then, across a second bay, a short wall off the beach into a curving rubble breakwater.
# Straight concrete moles, 4 m wide (`mole_line`), from the beach out. The drone shows a breach near the first one's
# end (today's ruin); it is laid whole, as in 1942 (2026-12-21).
MOLES = [[(1115, 975.6), (1184, 940.5)], [(1151, 1012.8), (1216, 992.6)]]
# Rubble (`gav_breakwater`): the breakwater past its wall, curving north; the rubble off the mole's end.
BREAKWATERS = [[(1214, 993.2), (1226, 975), (1224, 955), (1231, 930), (1240, 898)], [(1184, 940.5), (1198, 933.4)]]
# Ground filled up to the sea's edge as the photos have it: (x, row, bearing, x0, x1, z0, z1, m over the sea), a
# rectangle in a placed object's frame. Behind the wharf slab (before the basin is dredged, which cuts it back to the
# seawall); the basin's head (after), a sandy apron the slips run down from.
FILLS = [(1145.8, 896.3, 332.2, 6.5, 30.0, 4.0, 44.0, 1.1), (1109.4, 945.6, 62.2, -34.0, 20.0, -30.0, -5.0, 1.0),
         (1151, 1012.8, 72.7, -3.0, 3.0, -4.0, 4.0, 1.1)]         # the sand up onto the breakwater's wall

# The causeway (19), Tanambogo end (from the power station's yard, so a car
# drives off it onto the island's road) to Gavutu end, along the crest of
# today's sand spit, which is what is left of it: 20 m sections of
# `gav_causeway` (coral fill stamped into the ground, its sides built up in stone,
# bake_gavutu `causeway_stones`), and over the deepest water the bridge
# (`gav_causeway_bridge`: concrete piers, loose planks) at CAUSEWAY_BRIDGE, colour-map metres.
CAUSEWAY = [(832, 653), (866, 652), (907, 707), (935, 751), (957, 798), (985, 843), (1004, 884)]
CAUSEWAY_BRIDGE = (971, 821)
# Timber decks laid in 20 m sections (no abutment): the jetty (22, 23) out
# from the quay's east face.
RUNS = []                                 # (the timber jetty off the east face: the wharf slab is there now)
# The seawall down the basin's north side, from the wharf slab's inner corner to the basin's head and round to the
# slips: a polyline with the sea on its left, laid in 4 m `gav_quay` modules.
QUAYS = [[(1139.6, 899.5), (1097, 922), (1101.6, 930.7)]]
# Three square foundations of houses long gone, in the shallows on the breakwater's outer side (the drone photo).
FOUNDATIONS = [(1188, 1010.5, 17), (1204, 1005.5, 17), (1221, 1000, 17)]

# Flags as on 7-8 August 1942 (features/gavutu-tanambogo/README.md,
# "Gameplay"): Japan holds the two hills and the RAAF base and can lose each; the US
# holds none and comes from the sea. The wharf, the village and the causeway start
# neutral (2026-12-20): the fire on the landing came from the hills, not from the dock.
# Gavutu's three run in a chain, wharf -> village -> summit, about 200 m apart: the
# second dock flag (the slipway, 90 m from the wharf) moved inland, and Hill 148's
# flag came up out of its cave hall onto the summit, so the climb has a point. Gaomi, the islet north of Tanambogo, has none: no
# fighting of note there.
# (name, display, x, row, team, only takeable by)
FLAGS = [
    ("gav_village", "Gavutu Village", 965, 1130, 0, None),    # in front of the workers' quarters on the west shore
    ("gav_wharf", "Lever Wharf", 1103, 903, 0, None),        # on the ridge of the long warehouse by the seawall (bake_gavutu ROOF_FLAGS)
    ("gav_hill148", "Hill 148", 1062, 1294, 1, None),         # on the ridge of the look-out hut on the summit
    ("gav_caves", "Hill 148 Caves", 1022, 1240, 1, None),     # in the west hall of CAVE_SYSTEMS[0], 70 m from the summit
    ("tan_causeway", "Causeway", 817, 655, 0, None),          # on the power station's roof
    ("tan_hill", "Tanambogo Hill", 601, 623, 1, None),        # the crown's south shoulder: the crown is over the cave (bake_gavutu FLAG_AT_SPOT)
    ("tan_caves", "Tanambogo Caves", 633, 572, 1, None),      # in the store hall of CAVE_SYSTEMS[1]
    ("tan_raaf", "RAAF Base", 702, 560, 1, None),
    ("tan_beach", "Tanambogo Beach", 615, 482, 0, None),     # the north shore's landing beach: whoever takes it first
]
# The US ships, copied with their soldier spawns from Guadalcanal: USS
# Buchanan and USS Monssen shelled Tanambogo on 7-8 August (Gleaves class;
# retail's Fletcher stands in). (template, x, row, bearing)
SHIPS = [("fletcher", 1480, 640, 200), ("fletcher2", 800, 210, 100)]
# The day's carrier (2026-12-21): USS Enterprise covered the landings from the south. Midway's, in deep water east of
# Gavutu, her bow to Tanambogo; on her deck two SBD Dauntlesses and nothing else (bake_gavutu `DECK_ONLY`).
# (template, x, row, bearing, donor level)
CARRIER = ("enterprise", 1800, 1150, 340, "midway")
# No landing craft spawn loose at sea: each Fletcher carries its own boats.
# The Yokohama Air Group's seaplanes, wrecked at their moorings by the carriers' strikes of 7 August (the owner's models,
# gavutu/wrecks, each glb's origin on its waterline). In the seaplane basin, between the seawall and the first mole,
# 4-6 m deep: the Mavis in its mouth, wings along the basin, the Rufe nosed in at the foot of the slips. The boats land
# south of that mole (GavBasinBeach, GavDockBeach), so none of their ways runs through the basin (2026-12-21). Both maps.
# (glb, x, row, bearing: 0 points the model's +z south, its +x east)
WRECKS = [("H6K4-Mavis", 1178, 920, 153), ("A6M2-N-Rufe", 1145, 940, 63)]

AA = {"1": "flak38", "2": "AA_allies"}
# The night has no aircraft, so its AA posts are machine guns (bake_gavutu --night).
MG = {"1": "Stationary_mg42", "2": "Stationary_browning"}
# The stationary field gun the owner set on El Alamein's British base
# (Road to Rome's AT25, ported into the vanilla tree; it takes a scout's
# artillery marker and lays a high arc, features/base-artillery-batteries).
# Two stand in for AA posts, each laid toward the nearer US destroyer (2026-12-19).
ART = {"1": "AT25", "2": "AT25"}
GUNS = [
    ("AntiTankGunSpawner", ART, 592, 540, 30, 1),   # Tanambogo, where an AA post was: toward the destroyer to the north
    ("AAGunSpawner", AA, 1040, 919, 20, 0),      # 20: "one AA near wharf, confirmed by photo"
    ("AAGunSpawner", AA, 1062, 903, 20, 0),      # 26: "one AA post equidistant between oil tanks, wharf, jetty"
    ("AAGunSpawner", AA, 1135, 1000, 90, 0),      # 29: "one AA immediately south of wharf, shore and jetty"
    ("AntiTankGunSpawner", ART, 1010, 1232, 40, 0),  # the N.W. end of Gavutu's south ridge, where an AA post was, 20 m back from its edge
    ("MachinegunSpawner", MG, 570, 457, 330, 1),         # Tanambogo's north-west tip: three posts
    ("MachinegunSpawner", MG, 586, 456, 0, 1),
    ("MachinegunSpawner", MG, 603, 465, 20, 1),
    # More posts (2026-12-19), each in a sandbag wall (bake_gavutu `mg_nest`), toward the US approaches
    ("MachinegunSpawner", MG, 690, 488, 0, 1),           # Tanambogo's north shore, over the RAAF slipway
    ("MachinegunSpawner", MG, 782, 560, 80, 1),          # Tanambogo's east flank
    ("MachinegunSpawner", MG, 838, 636, 40, 1),          # the causeway, Tanambogo end
    ("MachinegunSpawner", MG, 998, 892, 330, 0),         # the causeway, Gavutu end
    ("MachinegunSpawner", MG, 1082, 902, 10, 0),         # the wharf headland
    ("MachinegunSpawner", MG, 1112, 1062, 70, 0),        # above the slipway beach
    ("MachinegunSpawner", MG, 1160, 1078, 90, 0),        # Gavutu's east shore, between the houses
    ("MachinegunSpawner", MG, 1160, 1165, 90, 0),
    ("MachinegunSpawner", MG, 1158, 1212, 100, 0),
]
# The Japanese garrison's transport (2026-12-19): the Ho-Ha half-track and
# the Black Medal (Kurogane) scout car only, as Guadalcanal spawns them. No
# tanks, no aircraft. Rows as GUNS'; a spot is moved off anything built.
def in_shed(x, row, bearing, lx, lz):
    """A point of a placed shed's own frame (lx across, lz toward its door) as (x, row) on the colour map."""
    yaw = math.radians(180.0 - bearing)
    c, s = math.cos(yaw), math.sin(yaw)
    return x + lx * c + lz * s, row - (lx * s - lz * c)


# The carrier and the jeep parked side by side at each equipment store's door (`gav_workshop`, door 10 m wide), nosed out
# (owner, 2026-12-19); "shed" spawns stand where they are and are not moved off the building. Parked inside until
# 2026-12-21: a bot whose goal lay behind backed up to turn, as the engine's driver does, and only went deeper in, so the
# pair stand 3 m out of the door, on the store's apron.
# Land vehicles only at the neutral bases (2026-12-20): each spawns for whoever takes its flag, none at the start. The
# RAAF store's pair stood by a Japanese flag and are gone.
_SHEDS = [(1018, 927, 165)]                          # the engine shops (STATICS 25), Lever Wharf's
VEHICLES = [
    *[row for x, r, b in _SHEDS for row in (
        ("APCSpawner", {"1": "Ho-Ha", "2": "M3A1"}, *in_shed(x, r, b, -1.6, 13.0), b, "shed"),
        ("ScoutCarSpawner", {"1": "BlackMedal", "2": "Willy"}, *in_shed(x, r, b, 1.8, 13.0), b, "shed"))],
    ("ScoutCarSpawner", {"1": "BlackMedal", "2": "Willy"}, 814, 672, 160, 0),   # the Causeway's: south of the power station
    ("ScoutCarSpawner", {"1": "BlackMedal", "2": "Willy"}, 985, 1145, 180, 0),  # the village's
    # Tanambogo Beach's two tanks, the US side's only (a pad with no template for a side spawns nothing for it,
    # deployables.js templateFor). The Marines landed two M3 Stuarts here on 8 August; retail's Sherman stands in.
    ("lighttankSpawner", {"2": "sherman"}, 600, 474, 180, 0),
    ("lighttankSpawner", {"2": "sherman"}, 628, 476, 180, 0),
]
# The night (2026-12-21): no landing, so no beach flag (four flags an island) and no Shermans; the RAAF store's carrier
# and scout car are back for it, so Japan has a half-track and a car at the start as the Marines have at the wharf.
NIGHT_FLAGS = [f for f in FLAGS if f[0] != "tan_beach"]
NIGHT_VEHICLES = [
    *[row for x, r, b in [(690, 598, 30)] for row in (
        ("APCSpawner", {"1": "Ho-Ha", "2": "M3A1"}, *in_shed(x, r, b, -1.6, 13.0), b, "shed"),
        ("ScoutCarSpawner", {"1": "BlackMedal", "2": "Willy"}, *in_shed(x, r, b, 1.8, 13.0), b, "shed"))],
    *[v for v in VEHICLES if v[0] != "lighttankSpawner"],
]
# Wooden fences (Gazala's thin rail fence, `eu_fence_m1`), colour-map polylines; a stretch through a building is left out
# Power and telephone poles (bocage's telepole_M1, 8 m), one every 30 m beside
# these colour-map lines: from the power station (15, 16) to the RAAF
# quarters, along the causeway, and on to the wharf and the store (2026-12-19).
POLES = [[(817, 655), (790, 640), (745, 605), (705, 565), (672, 522)],
         [(832, 653), (866, 652), (907, 707), (935, 751), (957, 798), (985, 843), (1004, 884)],
         [(1004, 884), (1040, 915), (1072, 930)],
         [(1040, 915), (1005, 955), (988, 990)]]
FENCES = [
    [(632, 486), (715, 528)],              # round the RAAF quarters' seaward side
    [(625, 540), (658.9, 557.2)],          # behind them, open where the two tracks cross it
    [(671.4, 563.5), (679.4, 567.6)],
    [(691.0, 573.5), (700, 578)],
    [(960, 1085), (1020, 1088)],           # the well's yard
    [(1135, 1060), (1138, 1110)],          # the east shore road
]
# Retail dressing on the ground (template, donor, x, row, bearing): the
# flags' ammo boxes (Guadalcanal's, a working SupplyDepot), crate stacks
# ("crates": two side by side and one on top) and sandbag lines. The medical
# lockers stand only indoors, backs to a wall (bake_gavutu INTERIORS): the
# model has no back. Anything on a road or a beach is moved off it.
DRESSING = [
    # Tanambogo Hill: a round sandbag position just under the crown (616, 588), 2 m walls every 30 deg on 3.6 m,
    # open to the south-west, toward the flag (2026-12-20)
    *[("sandbag_2m_m1", "battle_of_the_bulge", 616 + 3.6 * math.sin(math.radians(a)), 588 - 3.6 * math.cos(math.radians(a)), a, "slope")
      for a in range(0, 360, 30) if a != 210],
    ("Ammobox", GUAD, 632, 600, 30),
    ("sandbag_2m_m1", "battle_of_the_bulge", 640, 580, 300), ("sandbag_2m_m1", "battle_of_the_bulge", 612, 604, 210),
    # RAAF base
    ("Ammobox", GUAD, 708, 552, 160),
    ("crates", GUAD, 714, 565, 160), ("cabledrm_m1", GUAD, 726, 552, 80),
    # the causeway, Tanambogo end
    ("Ammobox", GUAD, 856, 644, 200),
    ("sandbagi_m1", "battle_of_the_bulge", 852, 664, 120),
    # Lever Wharf
    ("Ammobox", GUAD, 1052, 916, 20),
    ("crates", GUAD, 1086, 890, 40), ("crates", GUAD, 1124, 893, 45),
    ("cabledrm_m1", GUAD, 1128, 890, 120), ("cabledrm_m1", GUAD, 1046, 945, 70),
    ("sandbagi_m1", "battle_of_the_bulge", 1074, 890, 130),
    # the slipway
    ("Ammobox", GUAD, 1102, 1006, 70),
    ("sandbagi_m1", "battle_of_the_bulge", 1122, 1035, 160), ("sandbag_2m_m1", "battle_of_the_bulge", 1098, 1020, 80),
    ("crates", GUAD, 1118, 1000, 80),
    # spare engines for the flying boats, by the slips (2026-12-19)
    ("planeeng_M1", ALAM, 722, 512, 40), ("planeeng_M1", ALAM, 1074, 925, 170), ("planeeng_M1", ALAM, 1067, 964, 120),
    # the east shore
    ("sandbagi_m1", "battle_of_the_bulge", 1166, 1120, 0), ("sandbagi_m1", "battle_of_the_bulge", 1164, 1190, 5),
]

# The craters of the bombing and shelling before the landing (7 August 1942:
# carrier aircraft, then the destroyers' and San Juan's guns), laid in game by
# craters.js as an earlier blast lays one. Sticks of bombs along a run, in
# colour-map metres (x, row): (start, end, bombs). Plus scattered shell hits.
BOMB_RUNS = [
    ((1000, 1200), (1120, 1330), 7),     # across Hill 148
    ((1030, 1000), (1110, 1180), 6),     # Gavutu's north slope
    ((1040, 960), (1150, 1010), 5),      # behind the wharf
    ((580, 540), (700, 640), 7),         # across Tanambogo Hill
    ((690, 520), (760, 600), 5),         # Tanambogo's east flank
    ((830, 620), (880, 680), 4),         # the causeway's Tanambogo end
]
SHELL_HITS = 26

# Japanese cave systems under the hills (caves.py): natural limestone caves
# enlarged by hand, as the defenders' on Gavutu and Tanambogo were. Nodes are
# (x, row in colour-map metres, floor over the sea or None for a mouth set into
# its slope, kind, then for a hall its size x, z and height); tunnels join two.
# Hill 148 (summit 34.6 m at 1072, 1288): the flag's hall under the summit,
# stores to the west and south, four mouths: north-east toward the landing
# beaches, east over the slips, south-east and west.
CAVE_SYSTEMS = [{
    "name": "Hill 148", "flag": "gav_caves", "hall": "west",
    "nodes": {
        "summit": (1065, 1290, 16.0, "hall", 16.0, 14.0, 7.5),
        "west": (1022, 1240, 12.0, "hall", 12.0, 10.0, 5.0),
        "south": (1062, 1335, 9.0, "hall", 11.0, 10.0, 5.0),
        "bend": (1042, 1262, 14.0, "point"),
        "mouth_ne": (1108, 1228, None, "mouth"),
        "mouth_e": (1160, 1300, None, "mouth"),
        "mouth_se": (1110, 1352, None, "mouth"),
        "mouth_w": (983, 1230, None, "mouth"),
    },
    "tunnels": [("summit", "bend"), ("bend", "west"), ("summit", "mouth_ne"), ("summit", "mouth_e"),
                ("summit", "south"), ("south", "mouth_se"), ("west", "mouth_w")],
}, {
    # Tanambogo Hill (summit 18.6 m at 616, 588 once shaped): the "ENEMY CAVES" of the 1942 annotated aerial. A hall
    # under the crown and a store to its north-east, three mouths, each in a steep face so its trench is short:
    # west over the shore, north-west, and east-south-east toward the village and the causeway. Its flag stays on the hill top.
    "name": "Tanambogo", "flag": "tan_caves", "hall": "store",
    "nodes": {
        "hall": (616, 590, 5.5, "hall", 12.0, 10.0, 5.0),
        "store": (633, 572, 5.0, "hall", 9.0, 8.0, 4.5),
        "mouth_w": (592, 590, None, "mouth"),
        "mouth_n": (606, 556, None, "mouth"),
        "mouth_e": (643, 606, None, "mouth"),
    },
    "tunnels": [("hall", "mouth_w"), ("hall", "store"), ("store", "mouth_n"), ("hall", "mouth_e")],
}]
