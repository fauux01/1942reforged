#!/usr/bin/env python3
"""Extract the menu and item-change sounds into a tree's `_shared/sounds`.

The page plays `menuapply`, `menuback` and `menuchange` on its screens and the
item change's foley (`SoFa1`, `SoFa3`, `SoMeWa1`, `SoMeWa3`; `menu/MenuSound.ssc`
`selectItem`, features/hand-weapon-sound-edges). No level references them, so
`extract_maps_all.py` never writes them: they were transcoded by hand once,
and a tree built from a fresh extraction 404'd on all seven. They are the
vanilla `sound.rfa`'s 44 kHz samples.

    python3 extract_menu_sounds.py --out viewer-4x/maps/_shared/sounds
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from extract_ctf_voices import sound_pool  # noqa: E402
from extract_map import ffmpeg_available, transcode_to_mp3  # noqa: E402
from extract_models import DEFAULT_GAME_DIR  # noqa: E402

STEMS = ("menuapply", "menuback", "menuchange", "menucancel", "SoFa1", "SoFa3", "SoMeWa1", "SoMeWa3")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--game-dir", type=Path, default=DEFAULT_GAME_DIR)
    parser.add_argument("--mod", default="bf1942")
    parser.add_argument("--out", type=Path, required=True, help="the tree's `_shared/sounds` directory")
    args = parser.parse_args(argv)
    if not ffmpeg_available():
        sys.exit("ffmpeg is needed to transcode the samples")
    pool = sound_pool(args.game_dir.expanduser(), args.mod)
    args.out.mkdir(parents=True, exist_ok=True)
    missing = []
    for stem in STEMS:
        data = pool.try_read(f"sound/44kHz/{stem}.wav")
        if data is None:
            missing.append(stem)
            continue
        transcode_to_mp3(data, args.out / f"{stem}.mp3")
    print(f"wrote {len(STEMS) - len(missing)} to {args.out}" + (f"; not found: {', '.join(missing)}" if missing else ""))
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
