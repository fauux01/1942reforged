#!/usr/bin/env python3
"""Retail's in-game help pop-ups: the `TOOLTIP_*` texts and which hull shows which.

    python3 extract_tooltips.py --mod bf1942
    python3 extract_tooltips.py --mod xpack2 --out viewer-4x/maps/mods/xpack2/_shared/hud

Retail BF1942 has no loading-screen tips. Its help is the tooltip pop-ups,
toggled by `c_PIToolTip` (T) and the GENERAL options' TOOLTIP row: one per kit,
per vehicle, and for the interface, the respawn screen, a flag, a control
point, a depot and low tickets (features/loading-tips-audit, section 1).

Writes `tooltips.json` into the mod's HUD directory:

* `texts`: `{KEY: {heading, text}}`, English, from the mod chain's
  `lexiconAll.dat` (nearest mod wins, `load_chain_lexicon`). A text's `/`
  line breaks become newlines. The picture labels (`_1`..`_5`) and the
  on/off strings are left out.
* `vehicles`: `{template: KEY}`, from each `PlayerControlObject`'s
  `setToolTipType TT<name>`, read from the chain's `Objects.rfa` and its
  level archives (Raid on Agheila's own M4A1 and Munitionspanzer). The enum
  name is matched to its key by spelling, case and underscores aside
  (`TTHeavyTank` -> `TOOLTIP_HEAVY_TANK`); the two that spell differently are
  `ENUM_ALIASES`. How the client maps the enum to the key was not read.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from bf42.modmenu import MenuSources  # noqa: E402
from bf42.rfa import RfaArchive  # noqa: E402
from extract_models import DEFAULT_GAME_DIR, mod_chain  # noqa: E402
from extract_spawn_layout import load_chain_lexicon  # noqa: E402

VIEWER_MAPS = HERE / "viewer-4x" / "maps"

#: The on/off strings and the toggle's own labels: not help texts.
SKIP = {"TOOLTIP_TOGGLE_ON_OFF", "TOOLTIP_CLOSE", "TOOLTIP_ON", "TOOLTIP_OFF",
        "TOOLTIP_TURN_ON", "TOOLTIP_TURN_OFF"}

#: Retail's text where it is wrong about retail's own game, corrected to what
#: the data says: `{key: [(old, new), ...]}`. The APC and the two mobile spawns
#: say they rearm vehicles within 10 m; their vehicle depot's radius is 20 m
#: (`Hanomag`, `M3A1`, `Munitionspanzer`, `M4A1` `.con`, the exported
#: `extras.supply.radius`; features/loading-tips-audit, section 5). An `old`
#: that is no longer in the text fails the extraction.
CORRECTIONS = {
    "TOOLTIP_APC": [("within a 10 meter radius", "within a 20 meter radius")],
    "TOOLTIP_MUNITIONSPANZER": [("within a 10 meter radius", "within a 20 meter radius")],
    "TOOLTIP_M4A1": [("within a 10 meter radius", "within a 20 meter radius")],
}

#: `setToolTipType` names whose lexicon key is not their own spelling.
ENUM_ALIASES = {"ATGUN": "TOOLTIP_ANTI_TANK_GUN", "STATIONARYMG": "TOOLTIP_STATMAG"}

_CREATE = re.compile(r"^\s*ObjectTemplate\.create\s+(\S+)\s+(\S+)", re.I)
_TYPE = re.compile(r"^\s*ObjectTemplate\.setToolTipType\s+(\S+)", re.I)


def out_dir_for(mod: str) -> Path:
    mod = mod.lower()
    return VIEWER_MAPS / "_shared" / "hud" if mod == "bf1942" \
        else VIEWER_MAPS / "mods" / mod / "_shared" / "hud"


def texts_of(lexicon: dict[str, str]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for key, value in lexicon.items():
        if not key.startswith("TOOLTIP_") or key.endswith("_HEADING") or key in SKIP:
            continue
        if re.search(r"_\d+$", key):
            continue
        text = "\n".join(line.strip() for line in value.split("/") if line.strip())
        for old, new in CORRECTIONS.get(key, ()):
            if old not in text:
                raise SystemExit(f"{key}: the correction's text {old!r} is not in it any more")
            text = text.replace(old, new)
        out[key] = {"heading": lexicon.get(f"{key}_HEADING", "").strip() or None,
                    "text": text}
    return out


def key_for(enum: str, keys: set[str]) -> str | None:
    name = re.sub(r"^TT", "", enum, flags=re.I)
    norm = re.sub(r"[^A-Z0-9]", "", name.upper())
    if norm in ENUM_ALIASES:
        return ENUM_ALIASES[norm] if ENUM_ALIASES[norm] in keys else None
    for key in keys:
        if re.sub(r"[^A-Z0-9]", "", key[len("TOOLTIP_"):].upper()) == norm:
            return key
    return None


def archives_of(mod_dir: Path) -> list[Path]:
    root = mod_dir / "Archives"
    if not root.is_dir():
        return []
    found = [p for p in root.glob("*.rfa") if p.name.lower() == "objects.rfa"]
    found += sorted(p for p in root.rglob("*.rfa") if "levels" in str(p).lower())
    return found


def vehicle_types(chain: list[Path]) -> dict[str, str]:
    """`{template: enum}`, nearest mod first wins."""
    out: dict[str, str] = {}
    for mod_dir in chain:
        for path in archives_of(mod_dir):
            try:
                archive = RfaArchive(path)
            except Exception:
                continue
            names = archive.entries if hasattr(archive, "entries") else archive.names()
            for entry in names:
                name = entry if isinstance(entry, str) else getattr(entry, "name", None) or entry[0]
                if not name.lower().endswith(".con"):
                    continue
                current = None
                for line in archive.read(name).decode("latin1").replace("\r", "").split("\n"):
                    m = _CREATE.match(line)
                    if m:
                        current = m.group(2) if m.group(1).lower() == "playercontrolobject" else None
                        continue
                    m = _TYPE.match(line)
                    if m and current and current not in out:
                        out[current] = m.group(1)
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    ap.add_argument("--game-dir", type=Path, default=DEFAULT_GAME_DIR)
    ap.add_argument("--mod", default="bf1942")
    ap.add_argument("--out", type=Path, default=None)
    args = ap.parse_args()
    chain = mod_chain(args.game_dir.expanduser(), args.mod)
    sources = MenuSources(chain)
    texts = texts_of(load_chain_lexicon(sources.lexicon_paths))
    keys = set(texts)
    vehicles, unmatched = {}, set()
    for template, enum in sorted(vehicle_types(chain).items()):
        key = key_for(enum, keys)
        if key:
            vehicles[template] = key
        else:
            unmatched.add(enum)
    out = (args.out or out_dir_for(args.mod)) / "tooltips.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    lexicon = load_chain_lexicon(sources.lexicon_paths)
    labels = {key: lexicon[key].strip() for key in sorted(SKIP) if lexicon.get(key)}
    out.write_text(json.dumps({
        "source": "lexiconAll.dat TOOLTIP_* and PlayerControlObject setToolTipType",
        "texts": texts, "vehicles": vehicles, "labels": labels,
        "unmatched": sorted(unmatched),
    }, indent=1, ensure_ascii=False) + "\n")
    print(f"{args.mod}: {len(texts)} texts, {len(vehicles)} vehicles"
          f"{', unmatched ' + ', '.join(sorted(unmatched)) if unmatched else ''} -> {out}")


if __name__ == "__main__":
    main()
