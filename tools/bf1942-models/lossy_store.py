#!/usr/bin/env python3
"""Shrink a mesh root's texture store: lossless WebPs become lossy, copies merge
(features/texture-cache, "The texture store").

    python3 lossy_store.py viewer-4x --dry-run
    python3 lossy_store.py viewer-4x --backup ~/Claude/BF1942-4x-install-backup/lossy-store

The 4x install saved every texture whose original had a texel below alpha 255
as a lossless WebP. At 4x that is ~5 MB a 2048 px vehicle texture; lossy WebP
with a lossless alpha plane is about a quarter of that, alpha exact, colour
within ~2/255. And the store held pixel-identical copies under two names (a
level's scene and the first-person skins each named their own), so a level
downloaded both.

Store files are never changed: a re-encoded texture is written under the name
of its new pixels (the store's own rule, `bf42/glbopt._rgba_key`), a copy is
pointed at its group's file, and every glb naming either is rewritten as a new
inode (never in place: a glb or twin may be hard-linked into another tree),
after a backup. Undo = put the backed-up glbs back. Old store files stay, and
`deploy_list.py` ships only textures a glb names.
"""
from __future__ import annotations

import argparse
import io
import os
import shutil
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

from bf42 import glbbr, glbgz, glbopt

Image.MAX_IMAGE_PIXELS = None
#: A re-encode is kept only when at least this much smaller.
KEEP_RATIO = 0.8
#: Smaller files are left alone: little to gain, and small sprites show artefacts first.
MIN_BYTES = 64 * 1024
#: Largest mean RGB drift (0-255) a re-encode may have over the visible texels.
MAX_DRIFT = 3.0


def is_lossless(path: Path) -> bool:
    with open(path, "rb") as f:
        head = f.read(16)
    return head[12:16] == b"VP8L"


def lossy(image: Image.Image) -> bytes:
    out = io.BytesIO()
    # exact: keep the colour bled under transparent texels (glbopt.encode_webp).
    image.save(out, "WEBP", quality=92, alpha_quality=100, method=4, exact=True)
    return out.getvalue()


def examine(path_str: str) -> tuple[str, str, bytes | None, str | None]:
    """(path, pixel key, lossy bytes or None, new pixel key or None)."""
    path = Path(path_str)
    with Image.open(path) as im:
        image, key = glbopt._rgba_key(im)
        image.load()
    if path.suffix != ".webp" or not is_lossless(path) or path.stat().st_size < MIN_BYTES:
        return path_str, key, None, None
    data = lossy(image)
    if len(data) > KEEP_RATIO * path.stat().st_size:
        return path_str, key, None, None
    with Image.open(io.BytesIO(data)) as back:
        new_image, new_key = glbopt._rgba_key(back)
        new_image.load()
    a = np.asarray(image if image.mode == new_image.mode else image.convert(new_image.mode)).astype(np.int16)
    b = np.asarray(new_image).astype(np.int16)
    if a.shape[-1] == 4:
        if not np.array_equal(a[..., 3], b[..., 3]):
            raise ValueError(f"{path}: alpha moved")
        visible = a[..., 3] > 0
        drift = np.abs(a[..., :3] - b[..., :3])[visible].mean() if visible.any() else 0.0
    else:
        drift = np.abs(a - b).mean()
    if drift > MAX_DRIFT:
        return path_str, key, None, None
    return path_str, key, data, new_key


def glbs_of(root: Path) -> list[Path]:
    return sorted(p for top in ("maps", "models") for p in (root / top).rglob("*.glb"))


def uses(glb: Path) -> list[Path]:
    doc, _ = glbopt.read_glb(glb.read_bytes())
    return [(glb.parent / i["uri"]).resolve() for i in doc.get("images", []) if "uri" in i]


def replace_file(path: Path, data: bytes) -> None:
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def plan(root: Path, jobs: int) -> tuple[dict[Path, Path], dict[Path, bytes], dict]:
    """(old store file -> the file glbs should name instead, new files to write, stats)."""
    root = root.resolve()
    store = glbopt.TextureStore(root)
    named = sorted({u for g in glbs_of(root) for u in uses(g) if u.is_file() and store.root in u.parents})
    with ProcessPoolExecutor(jobs) as ex:
        results = list(ex.map(examine, map(str, named), chunksize=4))
    groups: dict[str, list[tuple[Path, bytes | None, str | None]]] = {}
    for p, key, data, new_key in results:
        groups.setdefault(key, []).append((Path(p), data, new_key))
    target: dict[Path, Path] = {}
    write: dict[Path, bytes] = {}
    for members in groups.values():
        members.sort(key=lambda m: str(m[0]))
        first, data, new_key = members[0]
        keep = store.path(new_key) if data is not None else first
        if data is not None:
            write[keep] = data
        for p, *_ in members:
            if p != keep:
                target[p] = keep
    size = lambda p: p.stat().st_size
    stats = {
        "named": len(named),
        "namedBytes": sum(size(p) for p in named),
        "reencoded": len(write),
        "merged": sum(len(m) - 1 for m in groups.values()),
        "afterBytes": sum(size(p) for p in named if p not in target)
                      + sum(len(d) for d in write.values()),
    }
    return target, write, stats


MIME = {".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png"}


def retag_webp(doc: dict) -> None:
    """A texture whose image is no longer WebP loads through plain `source`;
    EXT_texture_webp is dropped from the lists once no texture uses it."""
    images = doc.get("images", [])
    for texture in doc.get("textures", []):
        ext = texture.get("extensions", {})
        src = ext.get("EXT_texture_webp", {}).get("source")
        if src is not None and images[src].get("mimeType") != "image/webp":
            del ext["EXT_texture_webp"]
            if not ext:
                texture.pop("extensions")
            texture["source"] = src
    if not any("EXT_texture_webp" in t.get("extensions", {}) for t in doc.get("textures", [])):
        for key in ("extensionsUsed", "extensionsRequired"):
            if key in doc:
                doc[key] = [e for e in doc[key] if e != "EXT_texture_webp"]
                if not doc[key]:
                    del doc[key]


def rewrite(root: Path, target: dict[Path, Path], backup: Path) -> int:
    root = root.resolve()
    changed = 0
    for glb in glbs_of(root):
        data = glb.read_bytes()
        doc, blob = glbopt.read_glb(data)
        dirty = False
        for image in doc.get("images", []):
            new = target.get((glb.parent / image.get("uri", "")).resolve()) if "uri" in image else None
            if new is not None:
                image["uri"] = os.path.relpath(new, glb.parent.resolve()).replace(os.sep, "/")
                image["mimeType"] = MIME[new.suffix]
                dirty = True
        if not dirty:
            continue
        retag_webp(doc)
        rel = glb.relative_to(root)
        (backup / rel).parent.mkdir(parents=True, exist_ok=True)
        if not (backup / rel).exists():
            shutil.copy2(glb, backup / rel)
        out = glbopt.write_glb(doc, blob)
        replace_file(glb, out)
        broken = [u for u in uses(glb) if not u.is_file()]
        if broken:
            raise ValueError(f"{glb}: {broken[0]} does not exist")
        # The twins may be hard-linked elsewhere: drop them, then make fresh ones.
        had_br = Path(f"{glb}.br").exists()
        for twin in (Path(f"{glb}.gz"), Path(f"{glb}.br")):
            twin.unlink(missing_ok=True)
        glbgz.ensure(glb, out)
        glbbr.ensure(glb, out, create=had_br)
        changed += 1
    return changed


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("root", type=Path, help="the mesh root (holds maps/, models/, textures/)")
    ap.add_argument("--backup", type=Path, help="where the original glbs go (required unless --dry-run)")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("-j", "--jobs", type=int, default=os.cpu_count())
    args = ap.parse_args(argv)
    target, write, stats = plan(args.root, args.jobs)
    print(f"store files named by glbs: {stats['named']:,} ({stats['namedBytes'] / 1e6:,.0f} MB)")
    print(f"  re-encoded lossy: {stats['reencoded']:,}; merged copies: {stats['merged']:,}")
    print(f"  after: {stats['afterBytes'] / 1e6:,.0f} MB")
    if args.dry_run:
        return 0
    if args.backup is None:
        ap.error("--backup is required")
    for path, data in write.items():
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            replace_file(path, data)
    print(f"  glbs rewritten: {rewrite(args.root, target, args.backup.expanduser()):,}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
