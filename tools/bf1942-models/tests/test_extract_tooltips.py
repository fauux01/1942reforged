"""`extract_tooltips.py`: retail's help pop-ups, and the corrections to them.

Three of retail's texts say the APC and the two mobile spawns rearm vehicles
within 10 m; their vehicle depot's radius is 20 m (features/loading-tips-audit,
section 5). `CORRECTIONS` rewrites that phrase, and stops the extraction if
the phrase is not in the text any more.
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import extract_tooltips as et  # noqa: E402

APC = ("Also, any soldier seated in the passenger compartment will automatically be healed./"
       "It will also replenish the ammo of any vehicle within a 10 meter radius of the APC.")


class CorrectionTests(unittest.TestCase):
    def test_the_depot_radius_is_corrected_to_twenty_metres(self) -> None:
        texts = et.texts_of({"TOOLTIP_APC": APC, "TOOLTIP_APC_HEADING": "APC"})
        self.assertIn("within a 20 meter radius", texts["TOOLTIP_APC"]["text"])
        self.assertNotIn("10 meter", texts["TOOLTIP_APC"]["text"])
        self.assertEqual("APC", texts["TOOLTIP_APC"]["heading"])

    def test_a_text_without_the_phrase_stops_the_extraction(self) -> None:
        with self.assertRaises(SystemExit):
            et.texts_of({"TOOLTIP_M4A1": "A new wording with no radius."})

    def test_other_texts_pass_unchanged(self) -> None:
        texts = et.texts_of({"TOOLTIP_JEEP": "Fast./Light."})
        self.assertEqual("Fast.\nLight.", texts["TOOLTIP_JEEP"]["text"])

    def test_each_correction_names_the_three_vehicles(self) -> None:
        self.assertEqual({"TOOLTIP_APC", "TOOLTIP_MUNITIONSPANZER", "TOOLTIP_M4A1"},
                         set(et.CORRECTIONS))


if __name__ == "__main__":
    unittest.main()
