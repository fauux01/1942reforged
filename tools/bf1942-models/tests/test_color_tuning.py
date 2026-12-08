"""Local film correction: saved map looks, safe input and independent lenses.
# watches: tools/bf1942-models/viewer-4x/color-grade.js tools/bf1942-models/viewer-4x/post-fx.js tools/bf1942-models/viewer-4x/color-tuner.js
"""
import json
from pathlib import Path
import shutil
import subprocess
import unittest

MODULE = Path(__file__).resolve().parents[1] / 'viewer-4x' / 'color-grade.js'


class ColorTuningTests(unittest.TestCase):
    def run_js(self, body):
        if not shutil.which('node'):
            self.skipTest('node is required')
        script = f"""
import assert from 'node:assert/strict';
import {{ COLOR_DEFAULTS, COLOR_PRESETS, cleanColorSettings, createColorGrade }} from {json.dumps(MODULE.as_uri())};
const rows = new Map();
const storage = {{ getItem: k => rows.get(k) ?? null, setItem: (k,v) => rows.set(k,v), removeItem: k => rows.delete(k) }};
{body}
"""
        result = subprocess.run(['node', '--input-type=module', '-e', script], capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_existing_maps_are_unchanged_until_edited(self):
        self.run_js("""
const grade = createColorGrade({storage});
grade.setLevel('Wake');
assert.deepEqual(grade.settings, COLOR_DEFAULTS);
assert.equal(rows.size, 0);
grade.settings.contrast = 1.5;
grade.setLevel('Berlin');
assert.deepEqual(grade.settings, COLOR_DEFAULTS);
assert.equal(COLOR_DEFAULTS.contrast, 1);
""")

    def test_saved_look_survives_reload_and_isolated_by_map_and_mod(self):
        self.run_js("""
const grade = createColorGrade({storage});
grade.setLevel('Wake', 'bf1942');
grade.preset('pacific');
grade.update({fpAmount: 0, strength: 0.55});
const reloaded = createColorGrade({storage});
reloaded.setLevel('WAKE', 'BF1942');
assert.equal(reloaded.settings.preset, 'pacific');
assert.equal(reloaded.settings.fpAmount, 0);
assert.equal(reloaded.settings.strength, 0.55);
reloaded.bypass = true;
reloaded.setLevel('Berlin');
assert.deepEqual(reloaded.settings, COLOR_DEFAULTS);
assert.equal(reloaded.bypass, false);
reloaded.setLevel('Wake', 'xpack1');
assert.deepEqual(reloaded.settings, COLOR_DEFAULTS);
""")

    def test_presets_preserve_lens_and_reset_only_current_map(self):
        self.run_js("""
const grade = createColorGrade({storage});
grade.setLevel('Wake');
grade.update({fpAmount: 0.61, fpRadius: 0.7, fpSoftness: 0.12, vignette: 0});
grade.preset('negative');
assert.equal(grade.settings.fpAmount, 0.61);
assert.equal(grade.settings.fpRadius, 0.7);
assert.equal(grade.settings.fpSoftness, 0.12);
assert.equal(grade.settings.vignette, 0);
grade.setLevel('Berlin'); grade.preset('bleach');
grade.setLevel('Wake'); assert.equal(grade.reset(), true);
assert.deepEqual(grade.settings, COLOR_DEFAULTS);
grade.setLevel('Berlin'); assert.equal(grade.settings.preset, 'bleach');
assert.equal(rows.size, 1);
""")

    def test_untrusted_rows_cannot_poison_uniforms(self):
        self.run_js("""
const row = cleanColorSettings({strength: 5, contrast: NaN, exposure: Infinity, saturation: '1.4',
  fpAmount: -100, fpSoftness: 0, shadowColor: 'bad', highlightColor: '#fFaAbB', preset: '__proto__', extra: 42});
assert.equal(row.strength, 1);
assert.equal(row.contrast, 1);
assert.equal(row.exposure, 0);
assert.equal(row.saturation, 1);
assert.equal(row.fpAmount, 0);
assert.equal(row.fpSoftness, 0.05);
assert.equal(row.shadowColor, COLOR_DEFAULTS.shadowColor);
assert.equal(row.highlightColor, '#fFaAbB');
assert.equal(row.preset, 'original');
assert.equal(Object.hasOwn(row, 'extra'), false);
for (const raw of [null, [], 'x', 12]) assert.deepEqual(cleanColorSettings(raw), COLOR_DEFAULTS);
const grade = createColorGrade({storage});
grade.setLevel('Wake'); grade.preset('pacific');
rows.set([...rows.keys()][0], '{broken');
grade.setLevel('Wake'); assert.deepEqual(grade.settings, COLOR_DEFAULTS);
""")

    def test_disabled_storage_keeps_live_changes_and_comparison_does_not_save(self):
        self.run_js("""
const blocked = { getItem() {throw Error('blocked')}, setItem() {throw Error('blocked')}, removeItem() {throw Error('blocked')} };
const grade = createColorGrade({storage: blocked});
grade.setLevel('Wake');
assert.equal(grade.preset('pacific'), false);
assert.equal(grade.settings.contrast, COLOR_PRESETS.pacific.values.contrast);
assert.equal(grade.reset(), false);
const saved = createColorGrade({storage}); saved.setLevel('Wake'); saved.preset('pacific');
const before = [...rows.values()][0]; saved.bypass = true;
assert.equal([...rows.values()][0], before);
""")

    def test_all_film_recipes_are_valid(self):
        self.run_js("""
for (const [name, preset] of Object.entries(COLOR_PRESETS)) {
  const grade = createColorGrade({storage}); grade.setLevel('Wake'); grade.preset(name);
  for (const [key, value] of Object.entries(preset.values)) assert.equal(grade.settings[key], value, name + ':' + key);
  assert.equal(grade.settings.preset, name);
}
""")


if __name__ == '__main__':
    unittest.main()
