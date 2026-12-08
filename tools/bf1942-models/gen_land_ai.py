#!/usr/bin/env python3
"""Write a land map's AI data (`level-ai/<level>/`) for a level that ships none.

Local mod (features/bots-on-every-map): the owner, 2026-11-23, "Add bots for
all maps in the single player mode". The files are the engine's own commands,
the same shape as Liberation of Caen's (written by hand after Bocage's):
one strategic area a control point, at the flag, each side's strategies by
how many flags it holds.

Each side has its "near" outposts, the centre, and the other side's "near"
outposts (its "far" ones). The strategies, for both sides alike:

  expand   (1 outpost or none)     its near outposts, then the centre
  centre   (2 or 3)                the centre and the far outposts, holding the near
  push     (4 or more)             the far outposts and the enemy's base
  base     (5 or more)             the enemy's base
  home     (its base lost, when bases can be taken)  back to its base

Usage: gen_land_ai.py <level>   (a config below; writes level-ai/<level>/)
"""
from __future__ import annotations

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent

# Flag positions in the engine's x/z (the viewer's x, -z), from the level's
# baked scene.json `controlPoints`.
CONFIGS = {
    "aberdeen": {
        "title": "Aberdeen",
        "world": 1024,
        "sides": {1: "Germany", 2: "Britain"},
        "basesTakeable": True,
        "areas": [
            # name, x, z, side, kind (base1/base2/near1/near2/centre), neighbours
            ("AxisBase", 79, 125, 1, "base1", ["South_Desert", "West_Outpost"]),
            ("AlliesBase", 897, 914, 2, "base2", ["North_Desert", "East_Village"]),
            ("South_Desert", 652, 225, 0, "near1", ["AxisBase", "East_Village", "City"]),
            ("West_Outpost", 384, 433, 0, "near1", ["AxisBase", "City", "North_Desert"]),
            ("North_Desert", 400, 769, 0, "near2", ["AlliesBase", "West_Outpost", "City"]),
            ("East_Village", 647, 558, 0, "near2", ["AlliesBase", "South_Desert", "City"]),
            ("City", 527, 472, 0, "centre", ["South_Desert", "West_Outpost", "North_Desert", "East_Village"]),
        ],
        "names": ["germannames", "britishnames"],
    },
    "raid_on_agheila": {
        "title": "Raid on Agheila (Secret Weapons)",
        "world": 2048,
        "sides": {1: "Germany", 2: "Allies"},
        "basesTakeable": False,
        "areas": [
            ("Axis_Base", 820, 615, 1, "base1", ["West_Tunnel", "Central_Depot"]),
            ("Allies_Base", 1090, 607, 2, "base2", ["East_Tunnel", "Central_Depot"]),
            ("West_Tunnel", 734, 1132, 0, "near1", ["Axis_Base", "Central_Depot", "Airfield_West"]),
            ("Airfield_West", 916, 1494, 0, "near1", ["West_Tunnel", "Central_Depot", "Airfield_East"]),
            ("East_Tunnel", 1273, 1170, 0, "near2", ["Allies_Base", "Central_Depot", "Airfield_East"]),
            ("Airfield_East", 1117, 1486, 0, "near2", ["East_Tunnel", "Central_Depot", "Airfield_West"]),
            ("Central_Depot", 1013, 1120, 0, "centre", ["Axis_Base", "Allies_Base", "West_Tunnel", "East_Tunnel", "Airfield_West", "Airfield_East"]),
        ],
        "names": ["germannames", "americannames"],
    },
}

TYPES = {
    "base1": ["Base", "Home1"],
    "base2": ["Base", "Home2"],
    "near1": ["Outpost", "Near1", "ControlPoint"],
    "near2": ["Outpost", "Near2", "ControlPoint"],
    "centre": ["Centre", "ControlPoint"],
}


def areas_con(cfg) -> str:
    out = [
        "rem *** Create strategic areas ***",
        f"rem *** {cfg['title']} ships no AI. Written for 1942 Reforged (gen_land_ai.py,",
        "rem *** features/bots-on-every-map): one area a control point, at the flag.",
        "",
    ]
    for name, x, z, side, kind, _ in cfg["areas"]:
        half, radius = (15, 40) if kind.startswith("base") else (20, 100)
        out.append(f"aiStrategicArea.create {name} {x - half}/{z - half} {x}/{z} {radius}")
        # The engine reads a corner, then the area's position (its centre):
        # the box is the corner mirrored through it (strategic-layer.js
        # `areaGeometry`).
    out.append("")
    for name, x, z, side, kind, nbs in cfg["areas"]:
        out.append(f"aiStrategicArea.setActive {name}")
        for nb in nbs:
            out.append(f"AIStrategicArea.addNeighbour {nb}")
        for t in TYPES[kind]:
            out.append(f"aiStrategicArea.addObjectTypeFlag {t}")
        for unit in ("Tank", "Car", "Infantery"):
            out.append(f"AIStrategicArea.setOrderPosition {unit} {x}/{z}")
        out.append(f"aiStrategicArea.setSide {side}")
        if kind.startswith("base"):
            out.append("aiStrategicArea.vehicleSearchRadius 70.0")
            if not cfg["basesTakeable"]:
                other = 2 if side == 1 else 1
                out.append(f"aiStrategicArea.setTakeable {other} 0")
        else:
            out.append("aiStrategicArea.vehicleSearchRadius 60.0")
        out.append("")
    return "\n".join(out)


def conditions_con(cfg) -> str:
    lines = [
        "rem *** Create Conditions ***",
        f"rem *** {cfg['title']} (gen_land_ai.py, features/bots-on-every-map) ***",
        "",
        "aiStrategy.createConstantCondition maxOneCPCond Crisp EqualSmaller Friendly ControlPoint 1",
        "aiStrategy.setConditionStrength Required",
        "aiStrategy.createConstantCondition twoCPCond Crisp EqualGreater Friendly ControlPoint 2",
        "aiStrategy.setConditionStrength Required",
        "aiStrategy.createConstantCondition maxThreeCPCond Crisp EqualSmaller Friendly ControlPoint 3",
        "aiStrategy.setConditionStrength Required",
        "aiStrategy.createConstantCondition fourCPCond Crisp EqualGreater Friendly ControlPoint 4",
        "aiStrategy.setConditionStrength Required",
        "aiStrategy.createConstantCondition fiveCPCond Crisp EqualGreater Friendly ControlPoint 5",
        "aiStrategy.setConditionStrength Required",
    ]
    if cfg["basesTakeable"]:
        for side in (1, 2):
            lines += [
                f"aiStrategy.createConstantCondition home{side}LostCond Crisp Equal Friendly Home{side} 0",
                "aiStrategy.setConditionStrength Required",
            ]
    return "\n".join(lines) + "\n"


def prerequisites_con(cfg) -> str:
    lines = [
        "rem *** Create Prerequisites ***",
        f"rem *** {cfg['title']} (gen_land_ai.py, features/bots-on-every-map) ***",
        "",
        "aiStrategy.createPrerequisite expandPrereq",
        "aiStrategy.addCondition maxOneCPCond    10.0",
        "",
        "aiStrategy.createPrerequisite centrePrereq",
        "aiStrategy.addCondition twoCPCond       10.0",
        "aiStrategy.addCondition maxThreeCPCond  10.0",
        "",
        "aiStrategy.createPrerequisite pushPrereq",
        "aiStrategy.addCondition fourCPCond      10.0",
        "",
        "aiStrategy.createPrerequisite basePrereq",
        "aiStrategy.addCondition fiveCPCond      12.0",
    ]
    if cfg["basesTakeable"]:
        for side in (1, 2):
            lines += ["", f"aiStrategy.createPrerequisite home{side}Prereq",
                      f"aiStrategy.addCondition home{side}LostCond   20.0"]
    return "\n".join(lines) + "\n"


def strategies_con(cfg) -> str:
    out = [
        "rem *** Create Strategies ***",
        f"rem *** {cfg['title']} (gen_land_ai.py, features/bots-on-every-map) ***",
        "rem *** Object types: Base, Home1, Home2, Outpost, Near1, Near2, Centre, ControlPoint.",
        "",
    ]
    for side in (1, 2):
        near, far, home, enemy = f"Near{side}", f"Near{3 - side}", f"Home{side}", f"Home{3 - side}"
        out += [f"rem ============================ {cfg['sides'][side]} ==================================", ""]
        out += [
            f"rem * Few flags: its own outposts, then the centre *",
            f"aiStrategy.createStrategy expand{side}",
            "aiStrategy.Aggression 1.0", "aiStrategy.NumberOfAttacks 2", "aiStrategy.NumberOfDefences 0",
            "aiStrategy.TimeLimit 240", "aiStrategy.setPrerequisite expandPrereq",
            f"aiStrategy.setStrategicObjectsModifier {near}   10.0 Hostile",
            f"aiStrategy.setStrategicObjectsModifier {near}   10.0 Neutral",
            "aiStrategy.setStrategicObjectsModifier Centre   5.0 Hostile",
            "aiStrategy.setStrategicObjectsModifier Centre   5.0 Neutral",
            f"aiStrategy.setStrategicObjectsModifier {far}    1.0",
            f"aiStrategy.setStrategicObjectsModifier {enemy}  0.2",
            f"aiStrategy.setStrategicObjectsModifier {home}   0.3 Owned",
            "",
            f"rem * Two or three: the centre and the far outposts, holding its own *",
            f"aiStrategy.createStrategy centre{side}",
            "aiStrategy.Aggression 1.0", "aiStrategy.NumberOfAttacks 2", "aiStrategy.NumberOfDefences 1",
            "aiStrategy.TimeLimit 280", "aiStrategy.setPrerequisite centrePrereq",
            "aiStrategy.setStrategicObjectsModifier Centre  10.0 Hostile",
            "aiStrategy.setStrategicObjectsModifier Centre  10.0 Neutral",
            f"aiStrategy.setStrategicObjectsModifier {far}    6.0 Hostile",
            f"aiStrategy.setStrategicObjectsModifier {far}    6.0 Neutral",
            f"aiStrategy.setStrategicObjectsModifier {near}   3.0 Owned",
            f"aiStrategy.setStrategicObjectsModifier {near}   8.0 Hostile",
            f"aiStrategy.setStrategicObjectsModifier {enemy}  0.3",
            "",
            f"rem * Four or more: the far outposts and the enemy's base *",
            f"aiStrategy.createStrategy push{side}",
            "aiStrategy.Aggression 1.0", "aiStrategy.NumberOfAttacks 2", "aiStrategy.NumberOfDefences 1",
            "aiStrategy.TimeLimit 280", "aiStrategy.setPrerequisite pushPrereq",
            f"aiStrategy.setStrategicObjectsModifier {far}   10.0 Hostile",
            f"aiStrategy.setStrategicObjectsModifier {far}   10.0 Neutral",
            f"aiStrategy.setStrategicObjectsModifier {near}   8.0 Hostile",
            "aiStrategy.setStrategicObjectsModifier Centre   4.0 Owned",
            f"aiStrategy.setStrategicObjectsModifier {enemy}  3.0 Hostile",
            "",
        ]
        if cfg["basesTakeable"]:
            out += [
                f"rem * Five: the enemy's base *",
                f"aiStrategy.createStrategy base{side}",
                "aiStrategy.Aggression 1.0", "aiStrategy.NumberOfAttacks 1", "aiStrategy.NumberOfDefences 1",
                "aiStrategy.TimeLimit 240", "aiStrategy.setPrerequisite basePrereq",
                f"aiStrategy.setStrategicObjectsModifier {enemy} 10.0 Hostile",
                f"aiStrategy.setStrategicObjectsModifier {enemy} 10.0 Neutral",
                "aiStrategy.setStrategicObjectsModifier ControlPoint 2.0 Hostile",
                "",
                f"rem * Its own base lost: back to it *",
                f"aiStrategy.createStrategy home{side}",
                "aiStrategy.Aggression 1.0", "aiStrategy.NumberOfAttacks 1", "aiStrategy.NumberOfDefences 0",
                f"aiStrategy.setPrerequisite home{side}Prereq",
                f"aiStrategy.setStrategicObjectsModifier {home}  10.0 Hostile",
                f"aiStrategy.setStrategicObjectsModifier {home}  10.0 Neutral",
                f"aiStrategy.setStrategicObjectsModifier {near}   2.0 Hostile",
                "",
            ]
    return "\n".join(out)


def ai_con(cfg) -> str:
    strategies = ["expand", "centre", "push"] + (["base", "home"] if cfg["basesTakeable"] else [])
    out = [
        "rem ************** LEVEL SPECIFIC AI SETTINGS ***************************",
        f"rem *** {cfg['title']} ships no AI. Written for 1942 Reforged in the",
        "rem *** engine's own commands (gen_land_ai.py, features/bots-on-every-map).",
        "",
        f"aiSettings.setWorldMapSize {cfg['world']} {cfg['world']}",
        "",
        "ai.init 2",
        "ai.saiMapXDimension 64",
        "ai.saiMapYDimension 64",
        "ai.createSAI",
        "ai.saiEnable 1",
        "",
        "rem *** No AIPathFinding.con: the level ships no search maps, and the bots",
        "rem *** route on the map the page paints from the terrain (nav-grid.js).",
        "",
        "run AI/StrategicAreas.con",
        "run AI/conditions.con",
        "run AI/prerequisites.con",
        "run AI/Strategies.con",
        "",
    ]
    for side in (1, 2):
        out.append(f"rem *** {side} {cfg['sides'][side]} ***")
        out += [f"ai.addSAIStrategy {side} {s}{side}" for s in strategies]
        out.append("")
    return "\n".join(out)


def skirmish_con(cfg) -> str:
    return "\n".join([
        f"rem *** {cfg['title']} ships no single-player scripts; this one only names",
        "rem *** the bots (written for 1942 Reforged).",
        "",
        "console.useRelativePaths 0",
        "",
        *[f"run bf1942/game/common/{n}" for n in cfg["names"]],
        "",
        "console.useRelativePaths 1",
        "",
    ])


def main() -> int:
    level = sys.argv[1].lower()
    cfg = CONFIGS[level]
    root = HERE / "level-ai" / level
    (root / "AI").mkdir(parents=True, exist_ok=True)
    (root / "SinglePlayer").mkdir(parents=True, exist_ok=True)
    (root / "AI.con").write_text(ai_con(cfg))
    (root / "AI" / "StrategicAreas.con").write_text(areas_con(cfg))
    (root / "AI" / "conditions.con").write_text(conditions_con(cfg))
    (root / "AI" / "prerequisites.con").write_text(prerequisites_con(cfg))
    (root / "AI" / "Strategies.con").write_text(strategies_con(cfg))
    (root / "SinglePlayer" / "Skirmish.con").write_text(skirmish_con(cfg))
    print("wrote", root)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
