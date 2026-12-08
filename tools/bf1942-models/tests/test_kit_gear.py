"""The modular kit gear (viewer-4x/kit-gear-data.js, kit-extras.js,
features/german-field-gear): the table is whole (every listed item exists,
every mount exists, every model is on disk) and the German kits wear what it
says. `kit_gear_harness.mjs` reads it in node."""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parent / "kit_gear_harness.mjs"


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class KitGearTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        run = subprocess.run(["node", str(HARNESS)], capture_output=True, text=True, timeout=60)
        if run.returncode != 0:
            raise AssertionError(run.stderr)
        cls.g = json.loads(run.stdout)

    def test_the_table_is_whole(self) -> None:
        self.assertEqual(self.g["missing"], [])

    def test_the_assault_wears_the_belt_and_his_own(self) -> None:
        for item in ("gasMaskCanister", "bayonetFrog", "breadBag", "canteen", "holsteredP38",
                     "stickGrenade1", "entrenchingTool", "messTin"):
            self.assertIn(item, self.g["assault"])

    def test_the_gunner_has_his_drums_and_barrel_and_no_grenades(self) -> None:
        self.assertIn("mg42DrumCarrier", self.g["mg42"])
        self.assertIn("mg42SpareBarrel", self.g["mg42"])
        # The owner's ammunition belt, skinned to his bones (kit-skin.js).
        self.assertIn("mg42AmmoBelt", self.g["mg42"])
        self.assertNotIn("mg42AmmoBelt", self.g["assault"])
        self.assertNotIn("stickGrenade1", self.g["mg42"])
        # His mess tin stays, under the canister on his back.
        self.assertIn("messTin", self.g["mg42"])

    def test_the_gunner_s_drum_carrier_clears_the_bread_bag(self) -> None:
        # The carrier on his right hip (13.8 cm of it behind its origin), the
        # bread bag at his right rear: the carrier's back edge stays in front
        # of the bag's mount.
        g = self.g["placed"]["German_Assault__mg42"]
        self.assertGreater(g["mg42DrumCarrier"][0] - 0.138, g["breadBag"][0] - 0.03)

    def test_the_medic_wears_his_pack_and_the_hip_pack(self) -> None:
        self.assertIn("eliteMedicPack", self.g["medic"])
        self.assertIn("germanHipPack", self.g["medic"])

    def test_the_desert_kits_wear_the_tan_canister(self) -> None:
        self.assertEqual(self.g["desertCanister"], "German_gasmask_canister_desert.kit.glb")

    def test_a_nation_with_no_loadout_wears_nothing_extra(self) -> None:
        self.assertEqual(self.g["nobody"], [])

    def test_the_other_nations_wear_the_shared_belt(self) -> None:
        o = self.g["others"]
        for item in ("bayonetFrog", "holsteredColt", "grenadeAllies1", "grenadeAllies2"):
            self.assertIn(item, o["GB_Assault"])
        # A British medic has no hip pack of his own: he gets one for the holster.
        self.assertIn("britishHipPack", o["GB_Medic"])
        # No grenades in an engineer's kit.
        self.assertNotIn("grenadeAllies1", o["US_Engineer"])
        self.assertIn("holsteredColt", o["US_Engineer"])
        # The Soviets: the TT-33, and the shovel for a knife, so no frog.
        self.assertIn("holsteredTT33", o["Rus_Assault"])
        self.assertNotIn("bayonetFrog", o["Rus_Assault"])
        self.assertIn("holsteredP38", o["Jap_Assault"])
        self.assertIn("stickGrenade1", o["Jap_Assault"])

    def test_german_engineers_and_scouts_carry_no_grenades(self) -> None:
        self.assertNotIn("stickGrenade1", self.g["others"]["German_Engineer"])
        self.assertNotIn("stickGrenade1", self.g["others"]["German_Scout"])

    def test_the_medic_wears_the_elite_medic_pack(self) -> None:
        self.assertIn("eliteMedicPack", self.g["others"]["German_Medic"])

    def test_a_kit_with_its_own_hip_pack_gets_no_second(self) -> None:
        # The desert medic wears German_Medic_hippack.
        self.assertNotIn("germanHipPack", self.g["others"]["German_Medic_Desert"])

    def test_scouts_carry_their_mines_and_medics_their_smoke(self) -> None:
        m = self.g["more"]
        self.assertIn("sMine1", m["German_Scout"])
        self.assertIn("boundingMine1", m["GB_Scout"])
        self.assertIn("smokeGrenade", m["German_Medic"])
        self.assertIn("smokeGrenade", m["US_Medic"])

    def test_engineers_carry_the_wrench_and_a_mine_on_a_pack(self) -> None:
        m = self.g["more"]
        for kit in ("German_Engineer", "GB_Engineer", "US_Engineer"):
            self.assertIn("wrench", m[kit])
        self.assertIn("packMine", m["German_Engineer"])
        # The US engineer wears no pack, so no mine strapped to one.
        self.assertNotIn("packMine", m["US_Engineer"])

    def test_the_japanese_belt_front_is_moved_out(self) -> None:
        self.assertEqual([round(v, 3) for v in self.g["japGrenade"]], [0.21, 0.0, 0.105])


    def test_each_nation_wears_its_own_gear(self) -> None:
        e = self.g["every"]
        # One of each nation's own items on every class (2026-12-03).
        own = {"British": "brWaterBottle", "Canadian": "brWaterBottle", "US": "usCanteen",
               "US Marines": "usFirstAid", "Soviet": "sovFlask", "Japanese": "jpWaterBottle"}
        seen = set()
        for kit, ids in e.items():
            nation = self.g["nationOf"][kit]
            if nation in own:
                self.assertIn(own[nation], ids, kit)
                seen.add(nation)
        self.assertEqual(seen, set(own))
        self.assertIn("piatCarrier", e["GB_AT"])
        self.assertIn("usBarBelt", e["Us_Assault"])
        self.assertIn("usBarBelt", e["UsMarine_Assault"])
        self.assertIn("sovDrumPouches", e["Rus_Medic"])
        self.assertIn("jpLmgBag", e["Jap_Assault"])

    def test_every_engineer_carries_a_mine(self) -> None:
        # On his pack, or on the haversack where the kit has none (the US
        # engineer, 2026-12-03).
        for kit, ids in self.g["every"].items():
            if self.g["classOf"][kit] == "Engineer":
                self.assertTrue({"packMine", "haversackMine"} & set(ids), kit)
        self.assertIn("haversackMine", self.g["every"]["US_Engineer"])
        self.assertNotIn("haversackMine", self.g["every"]["USMarine_Engineer"])

    def test_the_holstered_pistols_sit_butt_forward_and_fit(self) -> None:
        # The game's holster is cut for the butt forward; the pistols are
        # drawn at 0.8 to fit inside it (2026-12-03).
        h = self.g["holsters"]
        self.assertEqual(set(h), {"holsteredP38", "holsteredColt", "holsteredTT33"})
        for id, v in h.items():
            self.assertEqual(v["rotation"], [90, -90, 0], id)
            self.assertEqual(v["scale"], 0.8, id)

    def test_a_pack_only_where_the_kit_has_no_back_part(self) -> None:
        e = self.g["every"]
        # The Soviet assault and medic carry nothing on their backs: the
        # veshmeshok; the anti-tank's game pack keeps his back.
        self.assertIn("sovVeshmeshok", e["Rus_Assault"])
        self.assertNotIn("sovVeshmeshok", e["Rus_AT"])
        self.assertIn("usHaversack", e["US_Engineer"])
        self.assertNotIn("usHaversack", e["Us_Assault"])
        self.assertNotIn("jpFieldPack", e["Jap_Engineer"])

    def test_gun_gear_only_with_its_gun(self) -> None:
        e, m = self.g["every"], self.g["mods"]
        self.assertIn("brBrenWallet", e["GB_Assault"])
        # The Canadian assault has the Johnson, Road to Rome's British a BAR.
        self.assertNotIn("brBrenWallet", e["Canadian_Assault"])
        self.assertNotIn("brBrenWallet", m["xpack1:British:Assault"])
        # Secret Weapons' commandos have the Bren and the British set.
        self.assertIn("brBrenWallet", m["xpack2:British Commandos:Assault"])

    def test_the_soviets_wear_the_spade_and_no_frog(self) -> None:
        for kit, ids in self.g["every"].items():
            if kit.startswith("Rus_"):
                self.assertIn("sovSpade", ids, kit)
                self.assertNotIn("bayonetFrog", ids, kit)

    def test_the_belt_hangs_on_its_own_frame(self) -> None:
        """Secret Weapons' Bren, knife, Gewehr 43 and shotgun poses put the
        HipPack bone on his right hip: the belt's items hang on a frame at
        the bone's usual place instead, the vanilla poses' own."""
        b = self.g["beltItems"]
        self.assertTrue(b["grenadeAllies1"])
        self.assertTrue(b["brWaterBottle"])
        self.assertFalse(b["holsteredColt"])       # in the game's holster
        self.assertFalse(b["brBrenBarrelBag"])     # on his back, not the belt
        f = self.g["beltFrame"]
        self.assertTrue(f["sibling"])
        self.assertTrue(f["once"])
        # The bone's place in the vanilla poses (GermanSoldier__Mp40).
        want = {"position": [-0.032821331, 0.030252634, 0.161227956],
                "quaternion": [0.656397605, 0.748540929, -0.061911107, 0.070680443]}
        # The models tree is not in git: read the pose itself where it is.
        pose = Path(__file__).resolve().parent.parent / "viewer-4x" / "models" / "poses" / "GermanSoldier__Mp40.pose.glb"
        if pose.exists():
            data = pose.read_bytes()
            length = int.from_bytes(data[12:16], "little")
            node = next(n for n in json.loads(data[20:20 + length])["nodes"] if n.get("name") == "HipPack")
            want = {"position": node["translation"], "quaternion": node["rotation"]}
        for key in ("position", "quaternion"):
            for got, expected in zip(f[key], want[key]):
                self.assertAlmostEqual(got, expected, places=6)


if __name__ == "__main__":
    unittest.main()
