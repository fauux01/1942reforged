"""The deploy list for the main edition (`deploy_list.py`, features/deploy-list).

A made-up tools folder with a main tree and an old one: the list traces the
pages' code (and not prose in a comment, nor a `/*` inside a `//` comment
that once swallowed an import), ships the data trees whole but for the
textures no glb names, folds identical files into aliases, leaves out the
pre-compressed twins, and traces the room server into the main tree, naming
what it still borrows from the old one.
"""

from __future__ import annotations

import gzip
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import deploy_list  # noqa: E402


def glb(images: list[str]) -> bytes:
    doc = json.dumps({"asset": {"version": "2.0"}, "images": [{"uri": u} for u in images]}).encode()
    doc += b" " * (-len(doc) % 4)
    body = len(doc).to_bytes(4, "little") + b"JSON" + doc
    return b"glTF" + (2).to_bytes(4, "little") + (12 + len(body)).to_bytes(4, "little") + body


class DeployListTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.tools = Path(self.tmp.name)
        files = {
            "main/welcome.html": '<link rel="stylesheet" href="ui/theme.css"><img src="ui/assets/logo.webp">',
            "main/play/index.html": '<script type="module" src="./menu.js"></script>',
            "main/play/menu.js": "// reads its Controls/*.con files\nimport { a } from '../game.js';\n",
            "main/map.html": ('<script type="importmap">{ "imports": { "three": "./vendor/three.module.js" } }</script>'
                              '<script type="module">import "./game.js";</script>'),
            "main/game.js": ("import * as THREE from 'three';\n"
                             "// an old import('./gone.js') in prose\n"
                             "export { b } from './helper.js';\n"
                             "const url = new URL('./ui/assets/font.woff2', import.meta.url);\n"),
            "main/helper.js": "export const b = 1;\n",
            "main/vendor/three.module.js": "export const x = 1;\n",
            "main/model-browser.js": "export const unused = 1;\n",
            "main/index.html": '<script type="module" src="./model-browser.js"></script>',
            "main/ui/theme.css": "body { background: url('./assets/bg.jpg'); }",
            "main/ui/assets/logo.webp": "L",
            "main/ui/assets/bg.jpg": "B",
            "main/ui/assets/font.woff2": "F",
            "main/maps/berlin/scene.json": "{}",
            "main/maps/_shared/music/lose.mp3": "SAME-BYTES",
            "main/maps/mods/xpack1/_shared/music/lose.mp3": "SAME-BYTES",
            "main/textures/aa/used.webp": "U",
            "main/textures/bb/orphan.webp": "O",
            "main/maps/berlin/scene.glb.gz": "zz",
            "server/server.mjs": "import { w } from '../viewer/world.js';\nimport { o } from '../viewer/only-old.js';\n",
            "viewer/world.js": "export const w = 'old';\n",
            "viewer/only-old.js": "import { w } from './world.js';\nexport const o = 1;\n",
            "main/world.js": "export const w = 'new';\n",
        }
        for rel, text in files.items():
            path = self.tools / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
        (self.tools / "main/maps/berlin/scene.glb").write_bytes(glb(["../../textures/aa/used.webp"]))
        self.manifest = deploy_list.build(self.tools, "main")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_the_pages_code_is_traced_through_every_kind_of_reference(self) -> None:
        site = set(self.manifest["site"])
        for rel in ("welcome.html", "play/index.html", "map.html", "play/menu.js", "game.js",
                    "helper.js", "vendor/three.module.js", "ui/theme.css"):
            self.assertIn(rel, site)

    def test_a_slash_star_inside_a_line_comment_does_not_hide_an_import(self) -> None:
        self.assertIn("game.js", self.manifest["site"])

    def test_code_and_pages_no_player_reaches_are_left_out(self) -> None:
        self.assertNotIn("model-browser.js", self.manifest["site"])
        self.assertIn("model-browser.js", self.manifest["excluded"]["code no entry page reaches"])
        self.assertIn("index.html", self.manifest["excluded"]["a page no player opens (the model browser, the kits page)"])

    def test_only_textures_a_glb_names_ship(self) -> None:
        assets = set(self.manifest["assets"])
        self.assertIn("textures/aa/used.webp", assets)
        self.assertNotIn("textures/bb/orphan.webp", assets)

    def test_identical_files_become_aliases_of_the_shared_copy(self) -> None:
        self.assertEqual(self.manifest["aliases"],
                         {"maps/mods/xpack1/_shared/music/lose.mp3": "maps/_shared/music/lose.mp3"})
        self.assertNotIn("maps/mods/xpack1/_shared/music/lose.mp3", self.manifest["canonical"])

    def test_the_precompressed_twins_are_left_out(self) -> None:
        self.assertNotIn("maps/berlin/scene.glb.gz", self.manifest["assets"])

    def test_the_room_server_runs_the_main_tree_and_names_what_it_borrows(self) -> None:
        server = self.manifest["server"]
        self.assertIn("main/world.js", server["fromMainTree"])
        self.assertEqual(server["fromOldTree"], ["viewer/only-old.js"])

    def test_the_stage_links_every_shipped_path(self) -> None:
        out = self.tools / "stage"
        n = deploy_list.stage(self.manifest, self.tools, out)
        self.assertEqual(n, len(self.manifest["site"]) + len(self.manifest["assets"]))
        alias = out / "maps/mods/xpack1/_shared/music/lose.mp3"
        self.assertEqual(alias.read_text(), "SAME-BYTES")
        self.assertEqual(alias.resolve(), (self.tools / "main/maps/_shared/music/lose.mp3").resolve())

    def test_the_site_ships_a_glb_as_its_fresh_gzip_twin(self) -> None:
        out = self.tools / "site"
        done = deploy_list.write_site(self.manifest, self.tools, out, self.tools / "aliases.json")
        self.assertEqual(done["gzipped"], 1)
        self.assertFalse((out / "maps/berlin/scene.glb").exists())
        # The fixture's stale "zz" twin is rebuilt from the glb before it ships.
        self.assertEqual(gzip.decompress((out / "maps/berlin/scene.glb.gz").read_bytes()),
                         (self.tools / "main/maps/berlin/scene.glb").read_bytes())


if __name__ == "__main__":
    unittest.main()
