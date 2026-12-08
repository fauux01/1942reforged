#!/usr/bin/env python3
"""Unpack the expansion packs' FreeArc installers into the game's Mods folder.

    python3 unpack_freearc.py <setup folder>/Game\\ Files/data.bin --list
    python3 unpack_freearc.py <...>/data.bin --out "<game>/Mods"   # writes XPack1/... or XPack2/...

The Road to Rome and Secret Weapons of WWII downloads are an Inno Setup
`.exe` plus a FreeArc archive, `data.bin`, that holds the mod folder
(`XPack1/` or `XPack2/`: Archives, Movies, Music, init.con, lexiconAll.dat).
macOS has no tool that reads FreeArc, so this decodes the subset those two
archives use, with nothing but the standard library and numpy:

* `storing` -- the directories.
* `dict:<n>kb:75%+lzma:...` -- the text files. FreeArc's DICT stage passed
  both packs' text through (a 4-byte `DF\\xfa\\xff` header, then the bytes).
* `exe+delta+lzma:<n>mb:...` -- everything else, one solid block. Undone as
  raw LZMA1 (lc 3, lp 0, pb 2), then FreeArc's delta filter (record tables:
  columns reordered immutable-first and byte-wise diffed with carries;
  `Compression/Delta/Delta.cpp`), then 7-Zip's x86 BCJ over the whole stream
  (FreeArc's `exe`, `Compression/LZMA2/C_BCJ.cpp`, run here through
  liblzma's own x86 filter).

Every file is checked against the CRC-32 the archive's directory records; a
mismatch exits 1 and nothing is written for that file. An existing file is
never overwritten (the installed `Mod.dll` is the 1.6 patch's, newer than the
installer's). Notes: features/expansion-pack-installers/README.md.
"""
from __future__ import annotations

import argparse
import lzma
import struct
import sys
import zlib
from pathlib import Path

import numpy as np

SIG = b"ArC\x01"
DIR_BLOCK, FOOTER_BLOCK = 3, 4


def varint(b: bytes, p: int) -> tuple[int, int]:
    """FreeArc's variable-length integer: the count of low 1-bits says how
    many more bytes follow, the rest of the bits (little-endian) are the value."""
    x, n = b[p], 1
    while x & 1 and n < 9:
        x >>= 1
        n += 1
    return int.from_bytes(b[p:p + n], "little") >> n, p + n


def descriptor(d: bytes, p: int) -> dict:
    """A block descriptor; the block's packed bytes end where it starts."""
    if d[p:p + 4] != SIG:
        raise ValueError(f"no descriptor at {p:#x}")
    q = p + 4
    kind, q = varint(d, q)
    e = d.index(b"\0", q)
    comp = d[q:e].decode()
    q = e + 1
    orig, q = varint(d, q)
    packed, q = varint(d, q)
    return {"type": kind, "comp": comp, "orig": orig, "packed": packed, "start": p - packed}


def lzma_dict_size(comp: str) -> int:
    """The `lzma:<n>mb|kb:...` stage's dictionary size."""
    spec = comp.split("lzma:", 1)[1].split(":", 1)[0]
    n = int(spec[:-2])
    return n << (20 if spec.endswith("mb") else 10)


def unlzma(raw: bytes, comp: str, limit: int = -1) -> bytes:
    dec = lzma.LZMADecompressor(lzma.FORMAT_RAW, filters=[{
        "id": lzma.FILTER_LZMA1, "dict_size": max(lzma_dict_size(comp), 1 << 16),
        "lc": 3, "lp": 0, "pb": 2}])
    return dec.decompress(raw, limit)


def directory(d: bytes) -> tuple[list[dict], list[dict], int]:
    """The archive's blocks and files, from the footer's directory block."""
    tail = d.rindex(SIG)
    footer = descriptor(d, tail)
    if footer["type"] != FOOTER_BLOCK:
        raise ValueError("no footer block at the end of the archive")
    dir_at = d.rindex(SIG, 0, tail)
    dd = descriptor(d, dir_at)
    if dd["type"] != DIR_BLOCK:
        raise ValueError("the block before the footer is not a directory")
    b = unlzma(d[dd["start"]:dir_at], dd["comp"], dd["orig"])
    p = 0

    def V() -> int:
        nonlocal p
        v, p = varint(b, p)
        return v

    def S() -> str:
        nonlocal p
        e = b.index(b"\0", p)
        s = b[p:e].decode("latin-1")
        p = e + 1
        return s

    nb = V()
    counts = [V() for _ in range(nb)]
    comps = [S() for _ in range(nb)]
    back = [V() for _ in range(nb)]       # distance back from the directory's data
    packed = [V() for _ in range(nb)]
    dirs = [S() for _ in range(V())]
    n = sum(counts)
    names = [S() for _ in range(n)]
    dirn = [V() for _ in range(n)]
    sizes = [V() for _ in range(n)]
    p += 4 * n                            # modification times
    isdir = list(b[p:p + n])
    p += n
    crcs = [struct.unpack_from("<I", b, p + 4 * i)[0] for i in range(n)]
    blocks = [{"comp": c, "start": dd["start"] - k, "packed": z, "files": m}
              for c, k, z, m in zip(comps, back, packed, counts)]
    files, k = [], 0
    for bi, m in enumerate(counts):
        for _ in range(m):
            folder = dirs[dirn[k]]
            files.append({"block": bi, "path": f"{folder}/{names[k]}" if folder else names[k],
                          "size": sizes[k], "dir": bool(isdir[k]), "crc": crcs[k]})
            k += 1
    return blocks, files, dd["start"]


def undiff_runs(m: np.ndarray, immutable: list[int]) -> None:
    """Undo Delta.cpp's `diff_table` in place: each run of adjacent diffed
    columns is one little-endian integer, summed down the rows modulo its width."""
    rows, n = m.shape
    k = 0
    while k < n:
        if immutable[k]:
            k += 1
            continue
        e = k
        while e < n and not immutable[e]:
            e += 1
        w = e - k
        if w <= 8:
            col = np.zeros((rows, 8), np.uint8)
            col[:, :w] = m[:, k:e]
            v = np.cumsum(col.view("<u8").ravel(), dtype=np.uint64)
            m[:, k:e] = v.view(np.uint8).reshape(rows, 8)[:, :w]
        else:
            acc, mod = 0, 1 << (8 * w)
            for i in range(rows):
                acc = (acc + int.from_bytes(m[i, k:e].tobytes(), "little")) % mod
                m[i, k:e] = np.frombuffer(acc.to_bytes(w, "little"), np.uint8)
        k = e


def undelta(buf: bytes) -> bytes:
    """Undo FreeArc's delta filter (`delta_decompress`)."""
    out = bytearray()
    p = 0
    while p < len(buf):
        size, tsize = struct.unpack_from("<ii", buf, p)
        p += 8
        n = tsize // 4
        skips = struct.unpack_from(f"<{n}I", buf, p)
        types = struct.unpack_from(f"<{n}I", buf, p + tsize)
        rows_ = struct.unpack_from(f"<{n}I", buf, p + 2 * tsize)
        p += 3 * tsize
        data = bytearray(buf[p:p + size])
        p += size
        q = 0
        for skip, typ, rows in zip(skips, types, rows_):
            q += skip
            immutable = []
            while typ > 1:
                immutable.append(typ & 1)
                typ >>= 1
            width = len(immutable)
            t = np.frombuffer(bytes(data[q:q + width * rows]), np.uint8)
            fixed = sum(immutable)
            if 0 < fixed < width:   # unreorder: immutable columns were moved first
                m = np.empty((rows, width), np.uint8)
                m[:, [i for i in range(width) if immutable[i]]] = t[:fixed * rows].reshape(rows, fixed)
                m[:, [i for i in range(width) if not immutable[i]]] = t[fixed * rows:].reshape(rows, width - fixed)
            else:
                m = t.reshape(rows, width).copy()
            undiff_runs(m, immutable)
            data[q:q + width * rows] = m.tobytes()
            q += width * rows
        out += data
    return bytes(out)


def unbcj(buf: bytes) -> bytes:
    """7-Zip's x86 BCJ decode over the whole stream. liblzma only runs a BCJ
    filter in front of an LZMA filter, so the data goes through a fast LZMA2
    round trip with the x86 filter on the decoding side."""
    lz = [{"id": lzma.FILTER_LZMA2, "preset": 0}]
    enc = lzma.LZMACompressor(lzma.FORMAT_RAW, filters=lz)
    z = enc.compress(buf) + enc.flush()
    return lzma.LZMADecompressor(lzma.FORMAT_RAW, filters=[{"id": lzma.FILTER_X86}] + lz).decompress(z)


def unpack_block(d: bytes, block: dict) -> bytes:
    comp = block["comp"]
    if not block["packed"]:
        return b""
    raw = d[block["start"]:block["start"] + block["packed"]]
    stages = comp.split("+")
    if stages[-1].startswith("lzma"):
        raw = unlzma(raw, comp)
        stages.pop()
    for stage in reversed(stages):
        name = stage.split(":", 1)[0]
        if name == "dict":
            if raw[:2] != b"DF":
                raise ValueError("a DICT stage that did more than pass its text through")
            raw = raw[4:]
        elif name == "delta":
            raw = undelta(raw)
        elif name == "exe":
            raw = unbcj(raw)
        elif name != "storing":
            raise ValueError(f"unsupported FreeArc method {stage!r}")
    return raw


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("archive", type=Path, help="the installer's data.bin")
    ap.add_argument("--out", type=Path, help="the game's Mods folder")
    ap.add_argument("--list", action="store_true", help="print the files and exit")
    args = ap.parse_args(argv)
    d = args.archive.read_bytes()
    blocks, files, _ = directory(d)
    if args.list or not args.out:
        for b in blocks:
            print(f"# block {b['comp']} {b['packed']} bytes, {b['files']} entries")
        for f in files:
            print(f"{'dir ' if f['dir'] else ''}{f['size']:>10} {f['path']}")
        return 0
    bad = written = kept = 0
    for bi, block in enumerate(blocks):
        data = unpack_block(d, block)
        pos = 0
        for f in (f for f in files if f["block"] == bi):
            body = data[pos:pos + f["size"]]
            pos += f["size"]
            dst = args.out / f["path"]
            if f["dir"]:
                dst.mkdir(parents=True, exist_ok=True)
                continue
            if zlib.crc32(body) & 0xFFFFFFFF != f["crc"]:
                print(f"CRC mismatch: {f['path']}", file=sys.stderr)
                bad += 1
                continue
            if dst.exists():
                kept += 1
                continue
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(body)
            written += 1
    print(f"{written} written, {kept} already there, {bad} bad")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
