"""Writes level-ai/gavutu/AI/StrategicAreas.con. Colour-map metres in (x east, row south); the file is engine x/z, z = 2048 - row."""
W = 2048
Z = lambda r: W - r
# Landing zones, their beach edge ~20 m past the waterline: a crew bails only while its grounded craft is inside
# (BBChangeLandingCraft), and a craft runs up the sand past the waterline. (name, x0, row0, x1, row1, side the beach is on in colour-map words)
LZ = [
    ("GavBasinBeach", 1105, 962, 1175, 1000, "west"),     # the basin's head, the flying-boat slips, between the moles
    ("GavDockBeach", 1150, 1022, 1250, 1078, "west"),     # the dock-side beach south of the long mole
    ("GavTankBeach", 1078, 780, 1128, 872, "south"),      # the north-east beach under the fuel tanks
    ("TanWestBeach", 580, 380, 640, 490, "south"),        # Tanambogo's north-west beach, the beach flag
    ("TanRampBeach", 660, 410, 740, 505, "south"),        # west of the boathouse, by the RAAF slipway
    ("TanJettyBeach", 778, 440, 800, 520, "south"),       # the cove east of the jetty
]
SIDE = {"west": "LZXMin", "east": "LZXMax", "south": "LZZMin", "north": "LZZMax"}   # engine zMin is the south edge
# Areas: (name, flag x, row, side, types, zones, vehicle order (x, row) or None for the flag)
AREAS = [
    ("gav_village", 964, 1132, 0, ["Inland"], ["GavDockBeach"], None),
    ("gav_wharf", 1103, 903, 0, ["Beach"], ["GavTankBeach", "GavBasinBeach", "GavDockBeach"], (1090, 935)),   # its flag is on a roof
    ("gav_hill148", 1062, 1294, 1, ["Inland", "Base"], ["GavDockBeach", "GavBasinBeach"], None),
    ("gav_caves", 1022, 1240, 1, ["Inland", "Base"], ["GavDockBeach", "GavBasinBeach"], (1110, 1226)),  # under the hill: hulls to the NE portal
    ("tan_causeway", 820, 657, 0, ["Beach"], ["TanJettyBeach"], (814, 672)),                # its flag on the power station's roof
    ("tan_hill", 601, 623, 1, ["Inland"], ["TanWestBeach"], None),
    ("tan_caves", 633, 572, 1, ["Inland", "Base"], ["TanWestBeach"], (601, 623)),           # under the hill: hulls to the hill flag
    ("tan_raaf", 700, 562, 1, ["Beach"], ["TanRampBeach", "TanJettyBeach"], None),
    ("tan_beach", 610, 498, 0, ["Beach"], ["TanWestBeach", "TanRampBeach"], None),
]
NEIGH = {"gav_village": ["gav_wharf", "gav_hill148", "gav_caves"], "gav_wharf": ["gav_village", "gav_hill148", "gav_caves", "tan_causeway"],
         "gav_hill148": ["gav_caves", "gav_village", "gav_wharf"], "gav_caves": ["gav_hill148", "gav_village", "gav_wharf"],
         "tan_causeway": ["gav_wharf", "tan_raaf", "tan_hill"], "tan_hill": ["tan_caves", "tan_raaf", "tan_beach", "tan_causeway"],
         "tan_caves": ["tan_hill", "tan_raaf", "tan_beach"], "tan_raaf": ["tan_beach", "tan_hill", "tan_caves", "tan_causeway"],
         "tan_beach": ["tan_raaf", "tan_hill", "tan_caves"]}
FLEETS = [("USFleetEast", 1480, 640), ("USFleetNorth", 800, 210)]   # the two Fletchers (structures.py SHIPS)
lz = {n: (x0, r0, x1, r1, s) for n, x0, r0, x1, r1, s in LZ}

def sea_point(n):
    """The middle of a zone's sea edge, 10 m in: where a craft is sent before its run at the beach."""
    x0, r0, x1, r1, s = lz[n]
    return {"west": (x1 - 10, (r0 + r1) / 2), "east": (x0 + 10, (r0 + r1) / 2),
            "south": ((x0 + x1) / 2, r0 + 10), "north": ((x0 + x1) / 2, r1 - 10)}[s]

f = lambda v: f"{v:g}"
P = lambda x, r: f"{f(x)}/{f(Z(r))}"
out = ["rem *** Create strategic areas ***",
       "rem *** Gavutu-Tanambogo (1942 Reforged): one area a flag, at the flag, named for it; the two US destroyers' sea.",
       "rem *** Written by gen_areas.py beside this folder from the bake's flag positions (features/gavutu-tanambogo/README.md, \"Bots\").",
       "rem *** Landing zones on the beaches the landing craft made for on 7-8 August 1942, as the owner marked them on the",
       "rem *** wartime maps: Gavutu's basin and dock-side beaches and the beach under the fuel tanks, Tanambogo's north",
       "rem *** shore either side of the boathouse and the jetty. Each box runs from just ashore (its beach edge) out to sea,",
       "rem *** so a craft is sent to its sea edge and then runs straight in (doctrine-landing.js). Engine x/z.", ""]
for n, x, r, *_ in AREAS:
    out.append(f"aiStrategicArea.create {n} {P(x - 7.5, r + 7.5)} {P(x + 7.5, r - 7.5)} 30")
for n, x, r in FLEETS:
    out.append(f"aiStrategicArea.create {n} {P(x - 30, r + 30)} {P(x + 30, r - 30)} 10")
out.append("")
for n, x0, r0, x1, r1, s in LZ:
    out.append(f"AILandingZone.createLandingZone {n} {P(x0, r1)} {P(x1, r0)} {SIDE[s]}")
for n, x, r, side, types, zones, veh in AREAS:
    vx, vr = veh or (x, r)
    bx, br = sea_point(zones[0])
    out += ["", f"aiStrategicArea.setActive {n}"]
    out += [f"AIStrategicArea.addNeighbour {m}" for m in NEIGH[n] + [fl[0] for fl in FLEETS]]
    out += ["AIStrategicArea.addLandingZoneUnit LandingCraft"] + [f"AIStrategicArea.attachLandingZone {z}" for z in zones]
    out += [f"aiStrategicArea.addObjectTypeFlag {t}" for t in types + ["ControlPoint"]]
    out += [f"AIStrategicArea.setOrderPosition {k} {P(vx, vr)}" for k in ("Tank", "Car")]
    out += [f"AIStrategicArea.setOrderPosition Infantery {P(x, r)}"]
    out += [f"AIStrategicArea.setOrderPosition {k} {P(bx, br)}" for k in ("Boat", "LandingCraft")]
    if side:
        out.append(f"aiStrategicArea.setSide {side}")
    out.append("aiStrategicArea.vehicleSearchRadius 70.0")
for n, x, r in FLEETS:
    out += ["", f"aiStrategicArea.setActive {n}"] + [f"AIStrategicArea.addNeighbour {a[0]}" for a in AREAS]
    out += ["aiStrategicArea.addObjectTypeFlag Sea"] + [f"AIStrategicArea.setOrderPosition {k} {P(x, r)}" for k in ("Tank", "Car", "Infantery", "Boat", "LandingCraft")]
    out += ["aiStrategicArea.setSide 2", "aiStrategicArea.setTakeable 1 0"]
for n, *_ in LZ:                                          # every zone is some area's
    assert any(n in a[5] for a in AREAS), n
open(__import__("pathlib").Path(__file__).parent / "AI" / "StrategicAreas.con", "w").write("\n".join(out) + "\n")
