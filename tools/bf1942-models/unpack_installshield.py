#!/usr/bin/env python3
"""Unpack the official BF1942 patch installer (1.6.19) and lay it over a game folder.

    python3 unpack_installshield.py battlefield_1942_patch_v1.6.19.exe --list
    python3 unpack_installshield.py <exe> --extract <empty dir>
    python3 unpack_installshield.py <exe> --install "<game>" --backup <dir>

The patch is an InstallShield "Package For The Web" (PFTW) self-extractor. Three
layers, none of which macOS reads, decoded here with the standard library:

* The PE stub's overlay (from the end of its last section) is a 4-byte length,
  that many bytes of obfuscated PFTW settings (skipped), then a plain Microsoft
  Cabinet (`MSCF`) running to the end of the file.
* The cabinet is one MSZIP folder: each CFDATA block is `CK` and a raw deflate
  stream whose window carries over from the block before. It holds
  `Disk1/`: `data1.hdr`, `data1.cab`, `data2.cab` and InstallShield's setup.
* `data1.hdr` + `data<N>.cab` are an InstallShield 6 cabinet set (`ISc(`): a
  file table in the header (0x57-byte descriptors), each file stored in its
  volume as chunks of a 2-byte length and raw deflate. A file split across
  volumes continues at the next volume's first-file offset. Obfuscated files
  (flag 2) are undone with InstallShield's rotate-xor; the 1.6.19 patch has none.

Every file's size is checked against the header. Nothing in the payload is run.
`--install` copies only game data: `Mods/bf1942/...` and `XPack1/...`,
`XPack2/...` (installed under `Mods/`). Each file it replaces is first copied
into `--backup` at the same relative path. Notes: features/patch-1-6-content/README.md.
"""
from __future__ import annotations

import argparse
import shutil
import struct
import sys
import zlib
from pathlib import Path

# --- PE overlay and the PFTW header -------------------------------------------------

def overlay_offset(exe: bytes) -> int:
    """End of the PE image's last section: where the appended data starts."""
    pe = struct.unpack_from("<I", exe, 0x3C)[0]
    if exe[pe:pe + 4] != b"PE\0\0":
        raise ValueError("not a PE file")
    nsec = struct.unpack_from("<H", exe, pe + 6)[0]
    opt = struct.unpack_from("<H", exe, pe + 20)[0]
    sec = pe + 24 + opt
    end = 0
    for i in range(nsec):
        size, ptr = struct.unpack_from("<II", exe, sec + 40 * i + 16)
        end = max(end, ptr + size)
    return end


def cabinet_offset(exe: bytes) -> int:
    """The `MSCF` cabinet after the PFTW header's length-prefixed block."""
    at = overlay_offset(exe)
    skip = struct.unpack_from("<I", exe, at)[0]
    cab = at + 4 + skip
    if exe[cab:cab + 4] != b"MSCF":
        raise ValueError(f"no MSCF cabinet at {cab:#x} (PFTW header {skip} bytes at {at:#x})")
    return cab

# --- Microsoft Cabinet, MSZIP ---------------------------------------------------------

def read_mscf(buf: bytes) -> dict[str, bytes]:
    """{path: bytes} of an MSZIP (or stored) cabinet; paths use `/`."""
    (sig, _, cb_cab, _, coff_files, _, _, _, nfolders, nfiles, flags) = struct.unpack_from(
        "<4sIIIIIBBHHH", buf, 0)
    if sig != b"MSCF":
        raise ValueError("not a cabinet")
    p = 36
    hdr_reserve = folder_reserve = data_reserve = 0
    if flags & 4:
        hdr_reserve, folder_reserve, data_reserve = struct.unpack_from("<HBB", buf, p)
        p += 4 + hdr_reserve
    if flags & 3:
        raise ValueError("multi-cabinet sets are not supported")
    streams = []
    for _ in range(nfolders):
        off, ndata, kind = struct.unpack_from("<IHH", buf, p)
        p += 8 + folder_reserve
        streams.append(_folder_stream(buf, off, ndata, kind & 0xF, data_reserve))
    out: dict[str, bytes] = {}
    q = coff_files
    for _ in range(nfiles):
        size, start, folder = struct.unpack_from("<IIH", buf, q)
        end = buf.index(b"\0", q + 16)
        name = buf[q + 16:end].decode("latin-1").replace("\\", "/").lstrip("/")
        q = end + 1
        out[name] = streams[folder][start:start + size]
        if len(out[name]) != size:
            raise ValueError(f"{name}: {len(out[name])} of {size} bytes")
    return out


def _folder_stream(buf: bytes, off: int, ndata: int, kind: int, reserve: int) -> bytes:
    out = bytearray()
    for _ in range(ndata):
        _, cb, ucb = struct.unpack_from("<IHH", buf, off)
        data = buf[off + 8 + reserve:off + 8 + reserve + cb]
        off += 8 + reserve + cb
        if kind == 0:
            out += data
            continue
        if kind != 1 or data[:2] != b"CK":
            raise ValueError(f"unsupported cabinet compression {kind}")
        z = zlib.decompressobj(-15, zdict=bytes(out[-32768:]))
        block = z.decompress(data[2:]) + z.flush()
        if len(block) != ucb:
            raise ValueError(f"MSZIP block {len(block)} != {ucb}")
        out += block
    return bytes(out)

# --- InstallShield 6 cabinets ---------------------------------------------------------

def _u16(b, o): return struct.unpack_from("<H", b, o)[0]
def _u32(b, o): return struct.unpack_from("<I", b, o)[0]
def _u64(b, o): return struct.unpack_from("<Q", b, o)[0]
def _cstr(b, o): return b[o:b.index(b"\0", o)].decode("latin-1")

FILE_SPLIT, FILE_OBFUSCATED, FILE_COMPRESSED, FILE_INVALID = 1, 2, 4, 8


class ISCabinet:
    """An InstallShield 6 set: `hdr` is data1.hdr, `volumes[n]` is data<n>.cab."""

    def __init__(self, hdr: bytes, volumes: dict[int, bytes]):
        if hdr[:4] != b"ISc(":
            raise ValueError("not an InstallShield cabinet header")
        self.hdr, self.volumes = hdr, volumes
        cdo = _u32(hdr, 0x0C)
        p = cdo + 0x0C
        fto = _u32(hdr, p)
        ndir = _u32(hdr, p + 16)
        nfile = _u32(hdr, p + 28)
        fto2 = _u32(hdr, p + 32)
        base = cdo + fto
        dirs = [_cstr(hdr, base + _u32(hdr, base + 4 * i)) for i in range(ndir)]
        self.files = []
        for i in range(nfile):
            q = base + fto2 + i * 0x57
            flags = _u16(hdr, q)
            name_off = _u32(hdr, q + 58)
            if flags & FILE_INVALID or not name_off:
                continue
            d = _u16(hdr, q + 62)
            name = _cstr(hdr, base + name_off)
            folder = dirs[d] if d < ndir else ""
            self.files.append({
                "index": i, "flags": flags, "size": _u64(hdr, q + 2),
                "csize": _u64(hdr, q + 10), "offset": _u64(hdr, q + 18),
                "volume": _u16(hdr, q + 85),
                "path": (folder.replace("\\", "/") + "/" if folder else "") + name,
            })
        self._vol_meta = {n: self._volume_header(v) for n, v in volumes.items()}

    @staticmethod
    def _volume_header(v: bytes) -> dict:
        h = struct.unpack_from("<16I", v, 20)
        return {"first_off": h[4], "last_index": h[3], "last_csize": h[14]}

    def stored(self, f: dict) -> bytes:
        need = f["csize"] if f["flags"] & FILE_COMPRESSED else f["size"]
        n, off, out = f["volume"], f["offset"], bytearray()
        while True:
            v = self.volumes[n]
            out += v[off:off + need - len(out)]
            if len(out) >= need:
                return bytes(out)
            n += 1
            if n not in self.volumes:
                raise ValueError(f"{f['path']}: continues into missing volume {n}")
            off = self._vol_meta[n]["first_off"]

    def read(self, f: dict) -> bytes:
        b = self.stored(f)
        if f["flags"] & FILE_OBFUSCATED:
            o = bytearray(len(b))
            for i, c in enumerate(b):
                x = c ^ 0xD5
                o[i] = ((((x >> 2) | (x << 6)) & 0xFF) - i % 0x47) & 0xFF
            b = bytes(o)
        if f["flags"] & FILE_COMPRESSED:
            out, p = bytearray(), 0
            while p < len(b):
                n = _u16(b, p)
                z = zlib.decompressobj(-15)
                out += z.decompress(b[p + 2:p + 2 + n] + b"\0")
                p += 2 + n
            b = bytes(out)
        if len(b) != f["size"]:
            raise ValueError(f"{f['path']}: {len(b)} bytes, header says {f['size']}")
        return b

# --- the patch as a whole -------------------------------------------------------------

def open_patch(exe_path: Path) -> ISCabinet:
    exe = exe_path.read_bytes()
    disk = read_mscf(exe[cabinet_offset(exe):])
    disk = {k.split("/", 1)[1] if k.lower().startswith("disk1/") else k: v for k, v in disk.items()}
    lower = {k.lower(): k for k in disk}
    vols = {}
    n = 1
    while f"data{n}.cab" in lower:
        vols[n] = disk[lower[f"data{n}.cab"]]
        n += 1
    return ISCabinet(disk[lower["data1.hdr"]], vols)


def game_target(path: str) -> str | None:
    """Where an install-relative path goes in the game folder, or None to skip it."""
    head = path.split("/", 1)[0].lower()
    if head == "mods":
        return path
    if head in ("xpack1", "xpack2"):
        return "Mods/" + path
    return None


def resolve_ci(root: Path, rel: str) -> Path:
    """`root/rel`, reusing whatever case the folders and file already have."""
    cur = root
    for part in rel.split("/"):
        match = None
        if cur.is_dir():
            match = next((c for c in cur.iterdir() if c.name.lower() == part.lower()), None)
        cur = match if match is not None else cur / part
    return cur


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("exe", type=Path)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--list", action="store_true")
    g.add_argument("--extract", type=Path, help="empty folder: every file at its stored path")
    g.add_argument("--install", type=Path, help="the game folder (holding Mods/)")
    ap.add_argument("--backup", type=Path, help="with --install: where replaced files are copied first")
    args = ap.parse_args(argv)

    cab = open_patch(args.exe)
    seen: dict[str, dict] = {}
    for f in cab.files:   # each language component repeats some files; first wins
        seen.setdefault(f["path"].lower(), f)
    files = list(seen.values())
    if args.list:
        for f in files:
            print(f"{f['size']:>11}  {f['path']}")
        return 0
    if args.extract:
        if args.extract.exists() and any(args.extract.iterdir()):
            print(f"{args.extract} is not empty", file=sys.stderr)
            return 1
        for f in files:
            dst = args.extract / f["path"]
            if ".." in Path(f["path"]).parts:
                continue
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(cab.read(f))
        print(f"{len(files)} files")
        return 0
    if not args.backup:
        print("--install needs --backup", file=sys.stderr)
        return 1
    written = backed = 0
    for f in files:
        rel = game_target(f["path"])
        if rel is None or ".." in Path(rel).parts:
            continue
        dst = resolve_ci(args.install, rel)
        data = cab.read(f)
        if dst.exists():
            if dst.read_bytes() == data:
                continue
            bak = args.backup / dst.relative_to(args.install)
            if not bak.exists():
                bak.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(dst, bak)
                backed += 1
        dst.parent.mkdir(parents=True, exist_ok=True)
        tmp = dst.with_name(dst.name + ".tmp-patch")
        tmp.write_bytes(data)
        tmp.replace(dst)
        written += 1
        print(rel)
    print(f"{written} written, {backed} backed up", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
