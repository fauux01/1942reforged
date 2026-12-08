#!/usr/bin/env python3
"""Serve the owner's own JPGs where they beat the store's WebP
(features/texture-cache, "The owner's JPGs").

    python3 jpg_store.py viewer-4x ~/Claude/BF1942-textures ... --dry-run
    python3 jpg_store.py viewer-4x ~/Claude/BF1942-textures ... --backup DIR

The 4x install decoded each upscaled (and ImageOptim'd) JPG and saved it again
as WebP q92: re-compressing a JPG at high quality made 728 of 815 bigger. For
every opaque store texture a glb names, this finds the owner's JPG for the same
game texture (each source folder's `manifest.csv`, by the glb image's name),
and uses its exact bytes when it decodes to the same picture (same size, mean
difference under MAX_DIFF) and is smaller. The JPG goes into the store under
its pixels' name (`<key>.jpg`), and the glbs are repointed by
`lossy_store.rewrite` (new inodes, fresh twins, backups).
"""
from __future__ import annotations

import argparse
import csv
import os
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

import lossy_store
from bf42 import glbopt

Image.MAX_IMAGE_PIXELS = None
#: Mean per-channel difference (0-255) allowed between the WebP and the JPG.
MAX_DIFF = 2.5


def sources(dirs: list[Path]) -> dict[str, list[Path]]:
    """Game texture name (lower case) -> the owner's JPGs for it."""
    out: dict[str, list[Path]] = {}
    for d in dirs:
        with open(d / "manifest.csv", newline="") as f:
            for row in csv.DictReader(f):
                path = d / row["folder"] / row["file"]
                if path.suffix.lower() in (".jpg", ".jpeg") and path.is_file():
                    out.setdefault(row["original name"].lower().replace("\\", "/"), []).append(path)
    return out


def pick(job: tuple[str, list[str]]) -> tuple[str, str | None, str | None]:
    """(store file, the JPG to serve instead or None, its pixel key)."""
    served, candidates = job
    with Image.open(served) as im:
        if im.mode not in ("RGB",) and not (im.mode == "RGBA" and im.getchannel("A").getextrema()[0] == 255):
            return served, None, None
        a = np.asarray(im.convert("RGB")).astype(np.int16)
    best = None
    for c in candidates:
        if os.path.getsize(c) >= os.path.getsize(served) or (best and os.path.getsize(c) >= os.path.getsize(best)):
            continue
        with Image.open(c) as jm:
            if jm.size != (a.shape[1], a.shape[0]):
                continue
            b = np.asarray(jm.convert("RGB")).astype(np.int16)
        if np.abs(a - b).mean() < MAX_DIFF:
            best = c
    if best is None:
        return served, None, None
    with Image.open(best) as jm:
        _, key = glbopt._rgba_key(jm)
    return served, best, key


def plan(root: Path, dirs: list[Path], jobs: int) -> tuple[dict[Path, Path], dict[Path, Path], dict]:
    """(old store file -> new store file, new store file -> the JPG to copy, stats)."""
    root = root.resolve()
    store = glbopt.TextureStore(root)
    by_name = sources(dirs)
    wanted: dict[Path, set[Path]] = {}
    for glb in lossy_store.glbs_of(root):
        doc, _ = glbopt.read_glb(glb.read_bytes())
        for image in doc.get("images", []):
            path = (glb.parent / image.get("uri", "")).resolve()
            name = (image.get("name") or "").lower().replace("\\", "/")
            if path.suffix == ".webp" and store.root in path.parents and name in by_name:
                wanted.setdefault(path, set()).update(by_name[name])
    jobs_in = [(str(p), sorted(map(str, c))) for p, c in sorted(wanted.items())]
    with ProcessPoolExecutor(jobs) as ex:
        picked = list(ex.map(pick, jobs_in, chunksize=4))
    target: dict[Path, Path] = {}
    copy: dict[Path, Path] = {}
    for served, jpg, key in picked:
        if jpg:
            new = store.root / key[:2] / f"{key}.jpg"
            target[Path(served)] = new
            copy[new] = Path(jpg)
    before = sum(p.stat().st_size for p in target)
    after = sum(p.stat().st_size for p in set(copy.values()))
    return target, copy, {"candidates": len(wanted), "switched": len(target), "before": before, "after": after}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("root", type=Path, help="the mesh root (holds maps/, models/, textures/)")
    ap.add_argument("sources", type=Path, nargs="+", help="folders holding a manifest.csv and the owner's JPGs")
    ap.add_argument("--backup", type=Path, help="where the original glbs go (required unless --dry-run)")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("-j", "--jobs", type=int, default=os.cpu_count())
    args = ap.parse_args(argv)
    target, copy, stats = plan(args.root, [s.expanduser() for s in args.sources], args.jobs)
    print(f"opaque store textures with a JPG of the same name: {stats['candidates']:,}")
    print(f"  switched to the owner's JPG: {stats['switched']:,} "
          f"({stats['before'] / 1e6:,.1f} MB of WebP -> {stats['after'] / 1e6:,.1f} MB of JPG)")
    if args.dry_run:
        return 0
    if args.backup is None:
        ap.error("--backup is required")
    for new, jpg in copy.items():
        if not new.exists():
            new.parent.mkdir(parents=True, exist_ok=True)
            lossy_store.replace_file(new, jpg.read_bytes())
    print(f"  glbs rewritten: {lossy_store.rewrite(args.root, target, args.backup.expanduser()):,}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
