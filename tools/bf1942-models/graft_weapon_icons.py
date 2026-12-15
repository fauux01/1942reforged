#!/usr/bin/env python3
"""Put the owner's weapon icons into a viewer tree's HUD packs.

    python3 graft_weapon_icons.py                    # the 4x tree, viewer-4x
    python3 graft_weapon_icons.py --tree ./viewer

The stand-in weapons the page puts in the kits (`viewer-4x/kit-swaps.js`:
the Tokarev TT-33, the MPL-50 shovel, the M91/30 with and without its
scope, the S-mine and the smoke grenade) have no icon in any BF1942 menu
archive, so the weapon bar showed the weapon each replaced (the Colt, the
knife, the No4) or a placeholder (the landmine, the grenade). The owner
supplied a render for each on 2026-11-21, 256 x 256 like the 4x tree's own
icons (features/weapon-icons). The carried MG 42's two came on 2026-11-27
(features/mg42-lmg).

1. Copies each render from `weapon-icons/` into `maps/_shared/hud/`, named
   by its content (`icon_tt33.<hash>.png`) so a replaced render is a new
   file to the browser. The plain name holds the latest render too, and
   older names stay, so a page with a stale list never asks for a file
   that is gone.
2. Lists it in vanilla's `hud.json` and in each expansion pack's
   (`maps/mods/<mod>/_shared/hud/hud.json`): a mod's sprite list is whole,
   but a file its `pack.json` does not claim is fetched from vanilla's
   folder (`hud-pack.js`), so the PNG is copied once.

Re-run it after the HUD extractors rewrite a `hud.json`. It is idempotent.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent
ART = HERE / "weapon-icons"

# Sprite name -> the `ref` a kit names it by (`kit-swaps.js` `ICONS`).
ICONS = {
    "icon_tt33": "Weapon/Icon_tt33.tga",
    "icon_nvashovel": "Weapon/Icon_nvashovel.tga",
    "icon_m91": "Weapon/Icon_m91.tga",
    "icon_m91_scope": "Weapon/Icon_m91_scope.tga",
    "icon_smine": "Weapon/Icon_smine.tga",
    "icon_smokegrenade": "Weapon/Icon_smokegrenade.tga",
    # The carried MG 42 (features/mg42-lmg), the owner's two, 2026-11-27: the
    # gun for the weapon bar, and the gunner's kit (the gun, a bag, spare
    # drums) for the class screen's MG 42 assault.
    "icon_mg42lmg": "Weapon/Icon_mg42lmg.tga",
    "icon_assault_mg42": "Kits/Icon_assault_mg42.tga",
    # The owner's renders of 2026-12-15: the weapon bar's PPSh-41, M1 Carbine,
    # M3 Grease Gun, M2 flamethrower and Panzerfaust, the ammo bag's HUD
    # picture (supply-bags-page.js), and the class screen's four new kits.
    "icon_ppsh41": "Weapon/Icon_ppsh41.tga",
    "icon_m1carbine": "Weapon/Icon_m1carbine.tga",
    "icon_m3greasegun": "Weapon/Icon_m3greasegun.tga",
    "icon_m2flamethrower": "Weapon/Icon_m2flamethrower.tga",
    "icon_panzerfaust": "Weapon/Icon_panzerfaust.tga",
    "icon_ammobag": "Weapon/Icon_ammobag.tga",
    "icon_medic_ppsh41": "Kits/Icon_medic_ppsh41.tga",
    "icon_engineer_m1carbine": "Kits/Icon_engineer_m1carbine.tga",
    "icon_medic_m3greasegun": "Kits/Icon_medic_m3greasegun.tga",
    "icon_assault_m2flamethrower": "Kits/Icon_assault_m2flamethrower.tga",
}

MODS = ("xpack1", "xpack2")


def load(path: Path):
    return json.loads(path.read_text())


def save(path: Path, data) -> None:
    """Write `data` back in the file's own indent, so a diff shows only the
    rows that changed."""
    text = path.read_text() if path.exists() else ""
    second = text.split("\n", 2)[1] if "\n" in text else ""
    indent = (len(second) - len(second.lstrip(" "))) or None
    ascii_only = text.isascii() or "\\u" in text
    path.write_text(json.dumps(data, indent=indent, ensure_ascii=ascii_only)
                    + ("\n" if text.endswith("\n") else ""))


def published_name(name: str) -> str:
    """`icon_tt33.<8 hex of its bytes>.png`: the site keeps a picture under
    `maps/` in the cache and checks it a load later (deploy_list.py
    `SITE_HEADERS`), so a render replaced under the same name would show a
    reload late. A new name is fetched at once."""
    digest = hashlib.sha256((ART / f"{name}.png").read_bytes()).hexdigest()[:8]
    return f"{name}.{digest}.png"


def entry(name: str) -> dict:
    return {
        "file": published_name(name),
        # The menu's own size, as the 4x tree lists its weapon icons.
        "size": [64, 64],
        "source": f"local: weapon-icons/{name}.png (the owner's render)",
        "ref": ICONS[name],
    }


def graft(tree: Path) -> list[Path]:
    shared = tree / "maps/_shared/hud"
    for name in ICONS:
        # The hashed name `hud.json` points at, and the plain one beside it
        # holding the same render. Earlier names are kept: a page opened
        # before a publish, or a list one load stale, still asks for them,
        # and a removed one drew a broken picture in the slot (the owner,
        # 2026-11-21: "aahhhh what...."). Each is about 40 KB.
        for dest in (shared / published_name(name), shared / f"{name}.png"):
            shutil.copyfile(ART / f"{name}.png", dest)
            dest.chmod(0o644)
    written = []
    for manifest in [shared / "hud.json"] + [tree / f"maps/mods/{m}/_shared/hud/hud.json" for m in MODS]:
        if not manifest.is_file():
            continue
        hud = load(manifest)
        for name in ICONS:
            hud["sprites"][name] = entry(name)
        save(manifest, hud)
        written.append(manifest)
    return written


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--tree", type=Path, default=HERE / "viewer-4x")
    args = ap.parse_args()
    for path in graft(args.tree.resolve()):
        print(f"{len(ICONS)} icons listed in {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
