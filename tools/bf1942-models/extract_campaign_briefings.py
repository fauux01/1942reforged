#!/usr/bin/env python3
"""The single-player campaign's briefing for each exported level: its map
picture and each side's story and objectives, for the new front end's
View briefing (features/modern-front-end).

    python3 extract_campaign_briefings.py            # every exported level
    python3 extract_campaign_briefings.py --levels berlin wake

Each level ships them beside its multiplayer briefing:

- `levels/<Level>/Menu/Init.con` names, per side, a lexicon key for the
  campaign's story (`game.setAlliedCampaign`, `game.setAxisCampaign`), its
  objectives (`...Objectives`) and its hints (`...Hints`, which no retail
  level's lexicon fills). `bf42/level.py` reads only the multiplayer lines of
  the same file; these are the single-player screen's.
- `levels/<Level>/Menu/Briefing.dds` is the campaign screen's map, a 512x512
  texture of which only the top-left part is drawn (the rest is transparent
  filler: Berlin's picture is 360x360). It is cropped to its visible part and
  scaled to `SIZE` px, as Berlin's was by hand (2026-11-15).
  The expansion packs ship other levels' pictures as filler: Anzio's and
  Telemark's are Market Garden's, Baytown's and Peenemunde's Iwo Jima's
  (titled so on the picture). A picture the same as another level's goes to
  the base game's level alone, and the packs' copies, which differ from it in
  their compression but match each other, go to none. Santo Croce's is the
  packs' one picture of their own.

A level's archives are read in patch order (`Berlin.rfa`, `Berlin_000.rfa`,
`berlin_003.rfa`), a later one's copy of a file winning. The keys resolve
through the pack's lexicon chain (`xpack1` over `bf1942`), a key the lexicon
does not answer is dropped. So is a key that names another level: Invasion
of the Philippines points at Wake's (`BRIEFING_ALLIED_CAMPAIGN_WAKE`), Raid
on Agheila at Market Garden's, which would tell their players another
battle's story.

Writes `viewer-4x/ui/assets/briefing/<dir>.jpg` and
`viewer-4x/ui/campaign-briefings.js` (generated; the menu imports it).
Only the three vanilla packs' exported levels (each tree's `maps.json`).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path

from PIL import Image

from bf42.rfa import RfaArchive
from extract_menu_layout import decode_dds
from extract_spawn_layout import load_chain_lexicon

HERE = Path(__file__).resolve().parent
VIEWER = HERE / "viewer-4x"
MODS = Path.home() / ".wine/drive_c/EA Games/Battlefield 1942/Mods"
# Tree (maps.json) -> the pack's mod folder and its lexicon chain, nearest first.
PACKS = {
    "maps": ("bf1942", ["bf1942"]),
    "maps/mods/xpack1": ("xpack1", ["xpack1", "bf1942"]),
    "maps/mods/xpack2": ("xpack2", ["xpack2", "bf1942"]),
}
SIZE = 720
SIDES = {"allied": "Allied", "axis": "Axis"}
PARTS = ("campaign", "objectives", "hints")


def level_archives(levels_dir: Path, name: str) -> list[Path]:
    """`name`'s archive and its patches, oldest first."""
    want = name.lower()
    found = []
    for path in levels_dir.glob("*.rfa"):
        stem = path.stem.lower()
        m = re.fullmatch(re.escape(want) + r"(?:_(\d+))?", stem)
        if m:
            found.append((int(m.group(1)) if m.group(1) else -1, path))
    return [p for _, p in sorted(found)]


def read_menu_files(archives: list[Path], name: str) -> dict[str, bytes]:
    """The level's `Menu/` files by lower-case file name, the latest patch's."""
    prefix = f"bf1942/levels/{name.lower()}/menu/"
    out: dict[str, bytes] = {}
    for path in archives:
        rfa = RfaArchive(path)
        for entry in rfa.entries:
            if entry.lower().startswith(prefix):
                out[entry.lower()[len(prefix):]] = rfa.read(entry)
    return out


def tidy(text: str) -> str:
    """The lexicon's text with its trailing blanks and double spaces gone,
    its paragraphs kept."""
    paras = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n", text.replace("\r", ""))]
    return "\n\n".join(p for p in paras if p)


def flat(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())


def borrowed(key: str, name: str, levels: list[str]) -> bool:
    """Whether a lexicon key names another of `levels` and not `name`
    (`..._WAKE` on Invasion of the Philippines). A key in a spelling of its
    own (`..._BATTLE_FOR_BULGE`, `..._ELALAMEIN`) is the level's."""
    k = flat(key)
    if k.endswith(flat(name)):
        return False
    return any(k.endswith(flat(other)) for other in levels if flat(other) != flat(name))


def campaign_text(init_con: str, lexicon: dict[str, str], name: str,
                  levels: list[str]) -> dict[str, dict[str, str]]:
    out: dict[str, dict[str, str]] = {}
    for line in init_con.splitlines():
        m = re.match(r"\s*game\.set(Allied|Axis)(Campaign|Objectives|Hints)\s+(.+?)\s*$", line, re.I)
        if not m:
            continue
        side = m.group(1).lower()
        part = m.group(2).lower()
        arg = m.group(3).strip()
        if len(arg) >= 2 and arg[0] == '"' and arg[-1] == '"':
            text = arg[1:-1]
        elif arg in lexicon and lexicon[arg] != arg and not borrowed(arg, name, levels):
            text = lexicon[arg]
        else:
            continue
        text = tidy(text)
        if text:
            out.setdefault(side, {})[part] = text
    return out


def briefing_map(dds: bytes) -> Image.Image | None:
    w, h, rgba = decode_dds(dds)
    im = Image.frombytes("RGBA", (w, h), bytes(rgba))
    box = im.getchannel("A").point(lambda a: 255 if a > 0 else 0).getbbox()
    if not box:
        return None
    im = im.crop(box).convert("RGB")
    scale = SIZE / max(im.size)
    return im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--levels", nargs="*", help="level directories (default: every exported level)")
    args = ap.parse_args()
    only = {d.lower() for d in args.levels} if args.levels else None

    out_js = VIEWER / "ui/campaign-briefings.js"
    out_img = VIEWER / "ui/assets/briefing"
    out_img.mkdir(parents=True, exist_ok=True)
    table: dict[str, dict] = {}
    if out_js.exists() and only:
        m = re.search(r"export const CAMPAIGN_BRIEFINGS = (\{.*\});", out_js.read_text(), re.S)
        if m:
            table = json.loads(m.group(1))

    levels = [r["name"] for tree in PACKS for r in json.loads((VIEWER / tree / "maps.json").read_text())]
    pictures: dict[str, Image.Image] = {}
    trees: dict[str, str] = {}
    for tree, (mod, chain) in PACKS.items():
        rows = json.loads((VIEWER / tree / "maps.json").read_text())
        lexicon = load_chain_lexicon([MODS / m / "lexiconAll.dat" for m in chain])
        levels_dir = MODS / mod / "Archives/bf1942/levels"
        for row in rows:
            name = row["name"]
            d = name.lower()
            if only and d not in only:
                continue
            files = read_menu_files(level_archives(levels_dir, name), name)
            entry: dict = {}
            init = files.get("init.con")
            if init:
                entry.update(campaign_text(init.decode("latin-1"), lexicon, name, levels))
            dds = files.get("briefing.dds")
            im = briefing_map(dds) if dds else None
            if im:
                pictures[d] = im
                trees[d] = tree
            table[d] = entry

    # A picture the same as another level's: the base game's level keeps it.
    owners: dict[str, list[str]] = {}
    for d, im in pictures.items():
        owners.setdefault(hashlib.sha1(im.tobytes()).hexdigest(), []).append(d)
    for group in owners.values():
        keep = [d for d in group if trees[d] == "maps"] if len(group) > 1 else group
        for d in group:
            path = out_img / f"{d}.jpg"
            if d in keep:
                pictures[d].save(path, "JPEG", quality=88, optimize=True)
                table[d]["map"] = f"{d}.jpg"
            else:
                path.unlink(missing_ok=True)
                table[d].pop("map", None)
                print(f"  {d}: the same picture as {', '.join(o for o in group if o != d)}, left out")
    for d, entry in table.items():
        if only and d not in only:
            continue
        parts = {s: sorted(entry.get(s, {})) for s in SIDES}
        print(f"  {d:30s} map {'yes' if entry.get('map') else '-':4s} allied {parts['allied']} axis {parts['axis']}")

    body = json.dumps(dict(sorted(table.items())), indent=1, ensure_ascii=False)
    out_js.write_text(
        "// Generated by tools/bf1942-models/extract_campaign_briefings.py: each\n"
        "// level's single-player campaign briefing, as the game ships it (the\n"
        "// level's Menu/Init.con through the lexicon, and Menu/Briefing.dds as\n"
        "// `assets/briefing/<map>`). Per side (`allied`, `axis`): `campaign` (the\n"
        "// story), `objectives`, and `hints` where a level has them. Do not edit.\n\n"
        f"export const CAMPAIGN_BRIEFINGS = {body};\n")
    print(f"{out_js}: {len(table)} levels, {sum(1 for e in table.values() if e.get('map'))} maps")


if __name__ == "__main__":
    main()
