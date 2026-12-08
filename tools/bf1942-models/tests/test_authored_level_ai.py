# watches: tools/bf1942-models/bf42/ai_level.py tools/bf1942-models/level-ai
"""bf42/ai_level.py: a level whose archive ships no AI.con takes the repo's own
`level-ai/<level>/` files (Liberation of Caen, features/patch-1-6-content)."""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from bf42.ai_level import AUTHORED_AI_DIR, load_level_ai  # noqa: E402


class _NoAi:
    """A level archive with no AI files at all."""

    def __init__(self, level_name: str):
        self.level_name = level_name

    def find(self, rel: str):
        return None

    def read(self, name: str) -> bytes:
        raise KeyError(name)


class AuthoredLevelAiTests(unittest.TestCase):
    def test_caen_reads_the_repo_files(self) -> None:
        ai = load_level_ai(_NoAi("Liberation_of_Caen")).to_json()
        names = [a["name"] for a in ai["strategicAreas"]]
        self.assertEqual(names, ["CanadianBase", "SouthRiver", "PegasusBridge",
                                 "Church", "Park", "GermanHQ"])
        self.assertEqual(ai["sideStrategies"]["2"][0], "riverCrossing")
        self.assertIn("holdTheBridge", ai["sideStrategies"]["1"])

    def test_every_reference_resolves(self) -> None:
        for folder in AUTHORED_AI_DIR.iterdir():
            if not (folder / "AI.con").is_file():
                continue
            ai = load_level_ai(_NoAi(folder.name)).to_json()
            conditions = {c["name"] for c in ai["conditions"]}
            prereqs = {p["name"]: p for p in ai["prerequisites"]}
            strategies = {s["name"]: s for s in ai["strategies"]}
            areas = {a["name"] for a in ai["strategicAreas"]}
            flags = {f for a in ai["strategicAreas"] for f in a["flags"]}
            for s in strategies.values():
                self.assertIn(s["prerequisite"], prereqs, (folder.name, s["name"]))
                for m in s["modifiers"]:
                    self.assertIn(m["flag"], flags, (folder.name, s["name"], m["flag"]))
            for p in prereqs.values():
                for c in p["conditions"]:
                    self.assertIn(c["name"], conditions, (folder.name, p["name"]))
            for side in ai["sideStrategies"].values():
                for name in side:
                    self.assertIn(name, strategies, (folder.name, name))
            for a in ai["strategicAreas"]:
                for n in a["neighbours"]:
                    self.assertIn(n, areas, (folder.name, a["name"], n))

    def test_a_level_with_nothing_stays_without_ai(self) -> None:
        self.assertIsNone(load_level_ai(_NoAi("No_Such_Level")))


if __name__ == "__main__":
    unittest.main()
