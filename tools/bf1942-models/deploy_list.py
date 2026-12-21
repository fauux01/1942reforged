#!/usr/bin/env python3
"""The deploy list for the main edition: what of the 4x tree goes online.

    python3 deploy_list.py                          # viewer-4x -> out/deploy-4x/manifest.json
    python3 deploy_list.py --stage /tmp/stage       # and a tree of links to serve and test
    python3 deploy_list.py --viewer viewer-4x --out out/deploy-4x
    python3 deploy_list.py --site out/deploy-4x/site   # the upload folder (deploy/)

The 4x tree (`viewer-4x`) is the main edition: the game pages, the LAN game
(`lan_game.py` serves this same tree) and the multiplayer room server
(`server/`, which runs this tree's game code through `server/three-hook.mjs`
with `SIM_TREE`). Served as it stands it is about 21,100 files (the
expansions' models come in through `models/mods`, a link into the old tree),
a third of them byte-identical copies, plus the pre-compressed `.gz`/`.br`
twins and the pages only a developer opens. The owner, 2026-11-18: "build the
list, 4x is the main edition, that should include lan and future multiplayer
work". features/deploy-list.

What it writes (`manifest.json`):

  - `site`: the code a page runs, traced from the entry pages (`welcome.html`,
    `play/index.html`, `map.html`) through every `import`, `<script>`,
    `<link>`, `url()` and `new URL(..., import.meta.url)`, with the small
    asset folders the code builds names into at run time (`fonts/`,
    `icons/`, `ui/assets/`). Code no entry reaches is left out and listed.
  - `assets`: the data trees (`maps/`, `models/`, `textures/`), whole, but
    for the shared textures no shipped glb points at.
  - `aliases`: every shipped path whose bytes another shipped path already
    has, mapped to that one (`canonical`). A host that counts files (Cloudflare
    Workers or Pages static assets) can store the canonical files only and
    answer an alias from its canonical; one that does not (R2) can store both.
  - `server`: the room server's own modules and the game modules it runs,
    traced from `server/server.mjs` as the hook resolves them. A module the
    4x tree lacks resolves into the old tree (`viewer/`): those are listed as
    `fromOldTree`, the files the main edition still borrows.
  - `excluded`: every left-out path by reason.

`--site DIR` writes the upload folder `deploy/wrangler.jsonc` publishes: the
canonical files only, hard-linked (no second copy on disk), `site-config.js`
written for the public site (no room server, so no multiplayer), and
`deploy/aliases.json`, which the Worker (`deploy/worker.js`) answers an alias
from. A shipped file over Cloudflare's 25 MiB per-asset limit goes up in parts
(`.part0`, `.part1`, ...) that `deploy/worker.js` joins again (deploy/split.json;
features/split-large-assets).

`--stage DIR` writes a tree of symbolic links, one per shipped path (an alias
links to its canonical file), which `serve_viewer.py PORT DIR --no-remote`
serves: a level that loads there with nothing missing is a level the list
carries whole.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from collections import defaultdict
from pathlib import Path

from bf42 import glbgz

HERE = Path(__file__).resolve().parent

#: The pages a player opens: the welcome page, the menu and the level page
#: (the LAN game and a room are `map.html?room=`).
ENTRIES = ("welcome.html", "play/index.html", "map.html",
           # registered by URL string, which the tracer cannot follow
           "texture-cache-sw.js",
           # the WebGPU build of three, named only in the import map map.html
           # writes from a script (WebGPU is the default since 2026-12-14)
           "vendor/three.webgpu.js")
#: Trees the game builds names into from data (a level's directory, a model's
#: template): shipped whole, never traced.
DATA_TREES = ("maps", "models", "textures")
#: Small folders whose files the code names at run time (`asset(`art/${dir}.jpg`)`,
#: a font face, an icon): shipped whole.
CODE_ASSET_DIRS = ("fonts", "icons", "ui/assets", "human-atlas")  # human-atlas: fetched at run time (features/human-play-atlas)
#: Left out by name, with why.
DROP = {
    "ui/assets/logo.png": "the retail wordmark, replaced by logo-reforged.webp (kept locally to switch back)",
    "tex_uris.txt": "a working list from optimise_mesh, not loaded by any page",
}
PRECOMPRESSED = (".gz", ".br")
#: Cloudflare Workers static assets: the most bytes one file may have, and
#: the most files a deploy may carry on the free plan.
MAX_ASSET_BYTES = 25 * 1024 * 1024
MAX_ASSET_FILES = 20_000
#: The most bytes one part of a split file holds, under the limit with room.
PART_BYTES = 24 * 1024 * 1024
#: What the Worker sends a joined file as, by extension.
SPLIT_TYPES = {".glb": "model/gltf-binary", ".json": "application/json", ".bin": "application/octet-stream",
               ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".mp3": "audio/mpeg",
               ".ogg": "audio/ogg", ".wav": "audio/wav", ".js": "text/javascript"}
#: The public site's `site-config.js` (the tree's own offers multiplayer).
PUBLIC_SITE_CONFIG = """// Written by deploy_list.py --site for the public site: no room server.
export const SITE = Object.freeze({ multiplayer: false });
"""
CODE_EXT = (".html", ".js", ".mjs", ".css")

# Specifiers in code. A static `import`/`export ... from` counts only at the
# start of a line, so prose in a comment is not one; nothing is stripped, since
# a comment stripper that misreads a `/*` inside a `//` comment (as the first
# cut did, `Controls/*.con` in play/controls-screen.js) swallows real imports.
# What is left can only over-count (a path a comment names), the safe side.
JS_SPEC = [
    re.compile(r"""^[ \t]*import\s+(?:[\w*{}\s,$]+?\s+from\s+)?['"]([^'"\n]+)['"]""", re.M),
    re.compile(r"""^[ \t]*export\s+(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s+from\s+['"]([^'"\n]+)['"]""", re.M),
    re.compile(r"""\bimport\(\s*['"]([^'"\n]+)['"]\s*\)"""),
    re.compile(r"""new\s+URL\(\s*['"]([^'"\n]+)['"]\s*,\s*import\.meta\.url"""),
]
HTML_SPEC = [
    re.compile(r"""<script\b[^>]*\bsrc=["']([^"']+)["']""", re.I),
    re.compile(r"""<link\b[^>]*\bhref=["']([^"']+)["']""", re.I),
    re.compile(r"""<img\b[^>]*\bsrc=["']([^"']+)["']""", re.I),
]
CSS_SPEC = [
    re.compile(r"""url\(\s*['"]?([^'")]+)['"]?\s*\)"""),
    re.compile(r"""@import\s+['"]([^'"]+)['"]"""),
]
SCRIPT_BLOCK = re.compile(r"<script\b([^>]*)>(.*?)</script>", re.I | re.S)
STYLE_BLOCK = re.compile(r"<style\b[^>]*>(.*?)</style>", re.I | re.S)
IMPORTMAP = re.compile(r"""<script\b[^>]*type=["']importmap["'][^>]*>(.*?)</script>""", re.I | re.S)
BLOCK_COMMENT = re.compile(r"/\*.*?\*/", re.S)
HTML_COMMENT = re.compile(r"<!--.*?-->", re.S)


def local_spec(spec: str) -> bool:
    """A path this tree serves: not a URL elsewhere, data:, a fragment or a template."""
    return not (re.match(r"^[a-z][a-z0-9+.-]*:", spec, re.I) or spec.startswith(("#", "//"))
                or "${" in spec or spec.startswith("{"))


class Tree:
    """The files under one viewer tree, symbolic links followed, by posix path."""

    def __init__(self, root: Path) -> None:
        self.root = root
        self.files: dict[str, Path] = {}
        for base, dirs, names in os.walk(root, followlinks=True):
            dirs[:] = [d for d in dirs if d not in ("node_modules", ".git", "__pycache__")]
            for name in names:
                path = Path(base) / name
                self.files[path.relative_to(root).as_posix()] = path

    def resolve(self, from_rel: str, spec: str, importmap: dict[str, str]) -> str | None:
        """`spec` as written in `from_rel`, as a path in this tree (None: not ours)."""
        spec = spec.split("?")[0].split("#")[0]
        if spec in importmap:
            spec = importmap[spec]
            from_rel = "index.html"
        if not spec or spec in (".", "./") or not local_spec(spec):
            return None
        if not spec.startswith((".", "/")) and "/" not in spec and not spec.endswith(CODE_EXT):
            return None   # a bare package name the page does not map
        base = "" if spec.startswith("/") else os.path.dirname(from_rel)
        rel = os.path.normpath(os.path.join(base, spec.lstrip("/"))).replace(os.sep, "/")
        return None if rel.startswith("..") else rel


def references(tree: Tree, rel: str, importmap: dict[str, str]) -> set[str]:
    """What one code file loads, as tree paths."""
    path = tree.files.get(rel)
    if path is None:
        return set()
    text = path.read_text(encoding="utf-8", errors="replace")
    specs: list[str] = []
    if rel.endswith(".html"):
        page = HTML_COMMENT.sub("", text)
        for match in IMPORTMAP.finditer(page):
            try:
                importmap.update(json.loads(match.group(1)).get("imports", {}))
            except json.JSONDecodeError:
                pass
        for rx in HTML_SPEC:
            specs += rx.findall(page)
        for attrs, body in SCRIPT_BLOCK.findall(page):
            if "importmap" in attrs:
                continue
            code = body
            for rx in JS_SPEC:
                specs += rx.findall(code)
        for body in STYLE_BLOCK.findall(page):
            for rx in CSS_SPEC:
                specs += rx.findall(BLOCK_COMMENT.sub("", body))
    elif rel.endswith(".css"):
        code = BLOCK_COMMENT.sub("", text)
        for rx in CSS_SPEC:
            specs += rx.findall(code)
    else:
        code = text
        for rx in JS_SPEC:
            specs += rx.findall(code)
    out = set()
    for spec in specs:
        target = tree.resolve(rel, spec, importmap)
        if target is not None:
            out.add(target)
    return out


def trace(tree: Tree, entries: tuple[str, ...]) -> tuple[set[str], set[str]]:
    """Every tree path the entry pages reach: (found, named but missing)."""
    importmap: dict[str, str] = {}
    seen: set[str] = set()
    missing: set[str] = set()
    todo = [e for e in entries if e in tree.files]
    # The pages first, so their import map is known before a module asks for `three`.
    while todo:
        rel = todo.pop()
        if rel in seen:
            continue
        if rel not in tree.files:
            missing.add(rel)
            continue
        seen.add(rel)
        if rel.endswith(CODE_EXT):
            for target in sorted(references(tree, rel, importmap)):
                if target not in seen:
                    todo.append(target)
    return seen, missing


def glb_images(path: Path) -> list[str]:
    """The image URIs a glb's JSON chunk names."""
    try:
        with open(path, "rb") as fh:
            head = fh.read(12)
            if len(head) < 12 or head[:4] != b"glTF":
                return []
            length = int.from_bytes(fh.read(4), "little")
            if fh.read(4) != b"JSON":
                return []
            doc = json.loads(fh.read(length))
    except (OSError, ValueError):
        return []
    return [img["uri"] for img in doc.get("images", []) if isinstance(img, dict) and isinstance(img.get("uri"), str)]


def digest(path: Path) -> str:
    h = hashlib.blake2b(digest_size=16)
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def canonical_order(rel: str) -> tuple:
    """Which copy of identical files to keep: a shared folder first, then the
    vanilla tree before an expansion's, then the shorter, then by name."""
    return ("_shared" not in rel, "/mods/" in rel, len(rel), rel)


def server_modules(tools: Path, tree_name: str) -> dict:
    """The room server's modules as `three-hook.mjs` resolves them with
    `SIM_TREE=<tree_name>`: its own, the main tree's, and the old tree's where
    the main tree has no such file."""
    tools = tools.resolve()
    old = tools / "viewer"
    new = tools / tree_name
    start = tools / "server" / "server.mjs"
    seen: set[Path] = set()
    todo = [start]
    own, main, borrowed, missing = set(), set(), set(), set()
    while todo:
        path = todo.pop()
        if path in seen:
            continue
        seen.add(path)
        if not path.is_file():
            missing.add(path.relative_to(tools).as_posix() if path.is_relative_to(tools) else str(path))
            continue
        rel = path.relative_to(tools).as_posix()
        (own if rel.startswith("server/") else main if rel.startswith(f"{tree_name}/") else borrowed).add(rel)
        code = path.read_text(encoding="utf-8", errors="replace")
        for rx in JS_SPEC:
            for spec in rx.findall(code):
                if spec == "three":
                    target = new / "vendor" / "three.module.js"
                elif spec.startswith("."):
                    target = (path.parent / spec.split("?")[0]).resolve()
                else:
                    continue   # node: built-ins
                if target.is_relative_to(old):
                    moved = new / target.relative_to(old)
                    if moved.is_file():
                        target = moved
                todo.append(target)
    return {
        "entry": "server/server.mjs",
        "run": f"SIM_TREE={tree_name} node --import ./server/three-hook.mjs server/server.mjs",
        "own": sorted(own),
        "fromMainTree": sorted(main),
        "fromOldTree": sorted(borrowed),
        "missing": sorted(missing),
    }


#: Where `serve_viewer.py` keeps what it fetched from mesh.bfstats.io for a
#: path the tree lacks: files the game loads today that only the volume has.
REMOTE_CACHE = Path.home() / ".cache" / "bfstats-mesh-remote"


def add_remote_cache(tree: Tree, cache: Path | None) -> list[str]:
    """The cached volume files under the data trees that the tree lacks, added
    to it (the old tree's `glbs/` store is not the 4x edition's). The public
    site has no volume to fall back to, so what the game has fetched ships."""
    if cache is None or not cache.is_dir():
        return []
    added = []
    for base, _dirs, names in os.walk(cache):
        for name in names:
            path = Path(base) / name
            rel = path.relative_to(cache).as_posix()
            if rel.split("/")[0] not in DATA_TREES or name.startswith(".") or rel in tree.files:
                continue
            tree.files[rel] = path
            added.append(rel)
    return sorted(added)


def build(tools: Path, tree_name: str, remote_cache: Path | None = None) -> dict:
    tree = Tree(tools / tree_name)
    from_cache = add_remote_cache(tree, remote_cache)
    excluded: dict[str, list[str]] = defaultdict(list)

    def drop(rel: str, reason: str) -> None:
        excluded[reason].append(rel)

    reached, named_missing = trace(tree, ENTRIES)
    site: set[str] = set()
    assets: set[str] = set()
    for rel in tree.files:
        top = rel.split("/")[0]
        if rel.endswith(PRECOMPRESSED):
            drop(rel, "a pre-compressed twin (the host compresses; the uploader may send it as Content-Encoding)")
        elif rel in DROP:
            drop(rel, DROP[rel])
        elif top in DATA_TREES:
            assets.add(rel)
        elif any(rel == d or rel.startswith(d + "/") for d in CODE_ASSET_DIRS):
            site.add(rel)
        elif rel in reached:
            site.add(rel)
        elif rel.endswith(".html"):
            drop(rel, "a page no player opens (the model browser, the kits page)")
        elif rel.endswith(CODE_EXT):
            drop(rel, "code no entry page reaches")
        else:
            drop(rel, "a file no entry page names")
    # Code the pages reach inside the data trees (a JSON the code names) is
    # already shipped with its tree.

    # The shared textures: only those a shipped glb points at.
    wanted: set[str] = set()
    for rel in assets:
        if rel.endswith(".glb"):
            for uri in glb_images(tree.files[rel]):
                target = tree.resolve(rel, uri, {})
                if target is not None:
                    wanted.add(target)
    for rel in sorted(assets):
        if rel.startswith("textures/") and rel not in wanted:
            assets.discard(rel)
            drop(rel, "a shared texture no shipped glb points at")
    missing_textures = sorted(t for t in wanted if t.startswith("textures/") and t not in tree.files)

    shipped = sorted(site | assets)
    by_size: dict[int, list[str]] = defaultdict(list)
    sizes = {rel: tree.files[rel].stat().st_size for rel in shipped}
    for rel in shipped:
        by_size[sizes[rel]].append(rel)
    hashes: dict[str, str] = {}
    groups: dict[tuple[int, str], list[str]] = defaultdict(list)
    for size, rels in by_size.items():
        if len(rels) < 2:
            continue
        for rel in rels:
            hashes[rel] = digest(tree.files[rel])
            groups[(size, hashes[rel])].append(rel)
    aliases: dict[str, str] = {}
    for rels in groups.values():
        if len(rels) < 2:
            continue
        keep, *rest = sorted(rels, key=canonical_order)
        for rel in rest:
            aliases[rel] = keep

    canonical = [rel for rel in shipped if rel not in aliases]
    gz_twins = {rel: f"{rel}.gz" for rel in canonical if f"{rel}.gz" in tree.files}
    server = server_modules(tools, tree_name)

    def total(rels) -> int:
        return sum(sizes[r] for r in rels)

    summary = {
        "treeFiles": len(tree.files),
        "shippedPaths": len(shipped),
        "canonicalFiles": len(canonical),
        "aliases": len(aliases),
        "shippedBytes": total(shipped),
        "canonicalBytes": total(canonical),
        "siteFiles": len(site),
        "assetFiles": len(assets),
        "excluded": {reason: len(rels) for reason, rels in sorted(excluded.items())},
        "namedButMissing": sorted(named_missing),
        "texturesNamedButMissing": missing_textures,
        "serverFromOldTree": len(server["fromOldTree"]),
        "fromRemoteCache": len(from_cache),
    }
    return {
        "viewer": tree_name,
        "entries": list(ENTRIES),
        "summary": summary,
        "site": sorted(site),
        "assets": sorted(assets),
        "canonical": canonical,
        "aliases": dict(sorted(aliases.items())),
        "gzip": gz_twins,
        "server": server,
        "fromRemoteCache": from_cache,
        "sources": {rel: str(tree.files[rel]) for rel in from_cache if rel in set(site) | set(assets)},
        "excluded": {reason: sorted(rels) for reason, rels in sorted(excluded.items())},
    }


# Local mod (2026-11-20, the owner: "is there any way to keep cache on the
# game? it takes so long to reload"). Cloudflare answered every file with
# `max-age=0, must-revalidate`, so each reload asked again for every texture,
# model and level file. Cloudflare reads this file from the upload folder
# (Workers static assets, `_headers`); it is not itself served.
#
# - textures/: the shared store, named by the content's hash (optimise_mesh.py),
#   so a name never changes its bytes: kept for a year, never asked about.
# - maps/, models/: answered from the cache at once and checked in the
#   background (`stale-while-revalidate`): a publish reaches a player one
#   reload later. A hard reload (Cmd/Ctrl+Shift+R) takes the new one at once.
# - Everything else (the code and the pages) is checked on every load, as
#   before, so a fix is never a reload late.
# - Except the JSON under maps/ and models/: checked on every load like the
#   code. The code and these lists change together (a kit's icon path in
#   kit-swaps.js, the sprite in hud.json), and a cached list one publish old
#   left the new weapon icons blank on the live site (the owner, 2026-11-21:
#   "icons are empty on the live site"). They are small and answer 304 when
#   unchanged. `!` drops the folder rule's header first; two matching rules
#   would otherwise join their values.
SITE_HEADERS = """/textures/*
  Cache-Control: public, max-age=31536000, immutable

/maps/*
  Cache-Control: public, max-age=300, stale-while-revalidate=2592000

/models/*
  Cache-Control: public, max-age=300, stale-while-revalidate=2592000

/maps/*.json
  ! Cache-Control
  Cache-Control: public, max-age=0, must-revalidate

/models/*.json
  ! Cache-Control
  Cache-Control: public, max-age=0, must-revalidate
"""


def split_file(source: Path, out: Path, rel: str, part_bytes: int = PART_BYTES) -> list[str]:
    """`source` written under `out` as `<rel>.part0`, `<rel>.part1`, ... each at
    most `part_bytes`; the parts' paths, in order. Joined, they are `source`."""
    parts = []
    with open(source, "rb") as handle:
        while chunk := handle.read(part_bytes):
            name = f"{rel}.part{len(parts)}"
            target = out / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(chunk)
            parts.append(name)
    return parts


def write_site(manifest: dict, tools: Path, out: Path, aliases_path: Path,
               split_path: Path | None = None, part_bytes: int = PART_BYTES) -> dict:
    """The upload folder: every canonical file hard-linked under `out`, the
    public `site-config.js`, and the alias table beside the Worker. A file
    whose shipped bytes (a glb's gzip twin, else the file) pass `part_bytes`
    goes up in parts, listed in `split_path` for the Worker to join."""
    root = tools / manifest["viewer"]
    canonical = manifest["canonical"]
    if out.exists():
        import shutil
        shutil.rmtree(out)
    out.mkdir(parents=True)
    gz = 0
    split = {}
    files = 0
    for rel in canonical:
        source = Path(manifest.get("sources", {}).get(rel) or (root / rel)).resolve()
        target = out / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        if rel == "site-config.js":
            target.write_text(PUBLIC_SITE_CONFIG)
            continue
        if rel.endswith(".glb"):
            # Workers static assets send a glb with no Content-Encoding; ship only
            # its gzip twin, which deploy/worker.js answers the glb's path with.
            glbgz.ensure(source)
            source, target = glbgz.gz_path(source), out / f"{rel}.gz"
            gz += 1
        if source.stat().st_size > part_bytes:
            shipped = target.relative_to(out).as_posix()
            parts = split_file(source, out, shipped, part_bytes)
            split[rel] = {"parts": parts, "bytes": source.stat().st_size,
                          "type": SPLIT_TYPES.get(Path(rel).suffix.lower(), "application/octet-stream"),
                          "encoding": "gzip" if shipped.endswith(".glb.gz") else None}
            files += len(parts)
            continue
        files += 1
        try:
            os.link(source, target)
        except OSError:
            import shutil
            shutil.copy2(source, target)
    if files > MAX_ASSET_FILES:
        raise SystemExit(f"{files:,} files is over the {MAX_ASSET_FILES:,}-file deploy limit")
    (out / "_headers").write_text(SITE_HEADERS)
    aliases_path.write_text(json.dumps(manifest["aliases"], separators=(",", ":")) + "\n")
    if split_path is not None:
        split_path.write_text(json.dumps(split, indent=1, sort_keys=True) + "\n")
    return {"files": files, "aliases": len(manifest["aliases"]), "gzipped": gz, "split": split}


def stage(manifest: dict, tools: Path, out: Path) -> int:
    """A tree of links, one per shipped path, an alias linking to its canonical file."""
    root = tools / manifest["viewer"]
    out.mkdir(parents=True, exist_ok=True)
    count = 0
    for rel in manifest["site"] + manifest["assets"]:
        real = manifest["aliases"].get(rel, rel)
        source = Path(manifest.get("sources", {}).get(real) or (root / real))
        target = out / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.is_symlink() or target.exists():
            target.unlink()
        target.symlink_to(source.resolve())
        count += 1
    return count


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--viewer", default="viewer-4x", help="the tree, under tools/bf1942-models")
    ap.add_argument("--out", default="out/deploy-4x", help="where manifest.json goes (under tools/bf1942-models)")
    ap.add_argument("--no-remote-cache", action="store_true",
                    help="leave out the files only mesh.bfstats.io has (serve_viewer.py's cache)")
    ap.add_argument("--stage", default=None, help="also write a tree of links here, to serve and test")
    ap.add_argument("--part-mib", type=float, default=PART_BYTES / 2**20,
                    help="split a shipped file past this many MiB (default 24; smaller only to test the join)")
    ap.add_argument("--site", default=None,
                    help="also write the upload folder here (under tools/bf1942-models), and deploy/aliases.json")
    args = ap.parse_args(argv)
    manifest = build(HERE, args.viewer, None if args.no_remote_cache else REMOTE_CACHE)
    out = (HERE / args.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1) + "\n")
    s = manifest["summary"]
    gb = lambda n: f"{n / 1e9:.2f} GB"
    print(f"{args.viewer}: {s['treeFiles']:,} files in the tree")
    print(f"  shipped: {s['shippedPaths']:,} paths ({gb(s['shippedBytes'])}), "
          f"{s['siteFiles']:,} site + {s['assetFiles']:,} assets")
    print(f"  unique:  {s['canonicalFiles']:,} files ({gb(s['canonicalBytes'])}), {s['aliases']:,} aliases")
    for reason, n in s["excluded"].items():
        print(f"  left out {n:>6,}  {reason}")
    if s["namedButMissing"]:
        print(f"  named by the code but not in the tree: {', '.join(s['namedButMissing'])}")
    if s["texturesNamedButMissing"]:
        print(f"  textures a glb names that the tree lacks: {len(s['texturesNamedButMissing'])}")
    if s["fromRemoteCache"]:
        print(f"  from mesh.bfstats.io's cache (the tree lacks them): {s['fromRemoteCache']:,}")
    print(f"  room server: {len(manifest['server']['own'])} own modules, "
          f"{len(manifest['server']['fromMainTree'])} from {args.viewer}, "
          f"{s['serverFromOldTree']} still from viewer/")
    print(f"  -> {out / 'manifest.json'}")
    if args.stage:
        n = stage(manifest, HERE, Path(args.stage))
        print(f"  staged {n:,} links under {args.stage}")
    if args.site:
        done = write_site(manifest, HERE, HERE / args.site, HERE / "deploy" / "aliases.json",
                          HERE / "deploy" / "split.json", int(args.part_mib * 2**20))
        print(f"  upload folder: {done['files']:,} files under {args.site}, "
              f"{done['aliases']:,} aliases in deploy/aliases.json, {done['gzipped']:,} glbs as .gz")
        for rel, info in done["split"].items():
            print(f"  split: {rel} ({info['bytes'] / 2**20:.1f} MiB shipped) in {len(info['parts'])} parts")
    return 0


if __name__ == "__main__":
    sys.exit(main())
