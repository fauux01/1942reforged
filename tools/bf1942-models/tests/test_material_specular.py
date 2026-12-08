"""`lightingSpecular` and its two words, from `.rs` to the level's layer.

The engine's optional specular term: 1,353 vanilla blocks declare the switch,
1,020 a non-zero colour and 1,485 a power. `bf42/rs.py` never read any of them
until 2026-12-01, so no material ever drew a highlight; these pin the parse,
the collision with the plain `lighting` flag, and what the `materials` layer
publishes.
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

import scene_layers  # noqa: E402
from bf42 import rs  # noqa: E402

SPEC = """subshader "1P_Katyusha_M1_Material1" "StandardMesh/Default"
{
  lighting true;  lightingSpecular true;
  materialDiffuse 1 1 1;
  materialSpecular 0.572549 0.572549 0.572549;  materialSpecularPower 12.5;
  transparent true;  envmap true;  depthWrite false;
  texture "texture/katy_window_I";
}"""


class SpecularParseTests(unittest.TestCase):
    def test_the_three_words_are_read(self):
        shader = rs.parse(SPEC)["1p_katyusha_m1_material1"]
        self.assertTrue(shader.lighting_specular)
        self.assertEqual(shader.specular, (0.572549, 0.572549, 0.572549))
        self.assertEqual(shader.specular_power, 12.5)

    def test_the_switch_does_not_clear_the_plain_lighting_flag(self):
        # `_BOOL`'s `\blighting` needs whitespace after the word, and
        # `lightingSpecular` has none, so the two never collide.
        shader = rs.parse(SPEC)["1p_katyusha_m1_material1"]
        self.assertTrue(shader.lighting)

    def test_lighting_specular_is_off_unless_declared(self):
        plain = rs.parse('subshader "x_Material0" "StandardMesh/Default" '
                         '{ lighting true; texture "texture/a"; }')["x_material0"]
        self.assertFalse(plain.lighting_specular)
        self.assertIsNone(plain.specular)
        self.assertIsNone(plain.specular_power)

    def test_a_colour_with_no_power_takes_twelves(self):
        shader = rs.parse('subshader "y_Material0" "StandardMesh/Default" '
                          '{ lightingSpecular true; materialSpecular 0.4 0.4 0.4; }')["y_material0"]
        self.assertEqual(scene_layers.material_specular(shader), [0.4, 0.4, 0.4, 12.5])

    def test_a_black_or_unlit_material_is_left_out(self):
        black = rs.parse('subshader "z_Material0" "StandardMesh/Default" '
                         '{ lightingSpecular true; materialSpecular 0 0 0; }')["z_material0"]
        self.assertIsNone(scene_layers.material_specular(black))
        unlit = rs.parse('subshader "w_Material0" "StandardMesh/Default" '
                         '{ lighting false; lightingSpecular true; '
                         'materialSpecular 0.5 0.5 0.5; }')["w_material0"]
        self.assertIsNone(scene_layers.material_specular(unlit))

    def test_the_layer_owns_the_key(self):
        keys = scene_layers.LAYERS["materials"][0]
        self.assertIn("materialSpecular", keys)
        self.assertIn("materialSpecular", scene_layers.REPORT_ORDER)


if __name__ == "__main__":
    unittest.main()
