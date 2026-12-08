# watches: tools/bf1942-models/unpack_installshield.py
"""unpack_installshield.py: the patch installer's MSZIP cabinet and IS6 chunk format."""
from __future__ import annotations

import random
import struct
import sys
import unittest
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import unpack_installshield as ui  # noqa: E402


def mszip_cabinet(files: dict[str, bytes], block: int = 32768) -> bytes:
    """One MSZIP folder, each CFDATA block deflated with the previous output as
    its dictionary (the window carry-over the reader must honour)."""
    stream = b"".join(files.values())
    blocks, done = [], b""
    for i in range(0, len(stream), block):
        chunk = stream[i:i + block]
        z = zlib.compressobj(9, zlib.DEFLATED, -15, zdict=done[-32768:]) if done else \
            zlib.compressobj(9, zlib.DEFLATED, -15)
        blocks.append((b"CK" + z.compress(chunk) + z.flush(), len(chunk)))
        done += chunk
    entries, start = b"", 0
    for name, data in files.items():
        entries += struct.pack("<IIHHHH", len(data), start, 0, 0, 0, 0) + name.encode() + b"\0"
        start += len(data)
    header_len, folder_len = 36, 8
    coff_files = header_len + folder_len
    data_off = coff_files + len(entries)
    data = b"".join(struct.pack("<IHH", 0, len(c), u) + c for c, u in blocks)
    total = data_off + len(data)
    head = struct.pack("<4sIIIIIBBHHHHH", b"MSCF", 0, total, 0, coff_files, 0, 3, 1, 1,
                       len(files), 0, 0, 0)
    folder = struct.pack("<IHH", data_off, len(blocks), 1)
    return head + folder + entries + data


class MszipTests(unittest.TestCase):
    def test_round_trip_across_blocks(self) -> None:
        rnd = random.Random(1942)
        words = [bytes(rnd.choice(b"abcdefgh") for _ in range(6)) for _ in range(50)]
        a = b" ".join(rnd.choice(words) for _ in range(20000))
        b = bytes(rnd.getrandbits(8) for _ in range(5000))
        cab = mszip_cabinet({"Disk1\\data1.hdr": a, "Disk1\\data1.cab": b})
        out = ui.read_mscf(cab)
        self.assertEqual(out["Disk1/data1.hdr"], a)
        self.assertEqual(out["Disk1/data1.cab"], b)


class InstallShieldChunkTests(unittest.TestCase):
    def test_chunks_and_size_check(self) -> None:
        payload = b"ObjectTemplate.create Kit Canadian_Assault\r\n" * 400
        stored = b""
        for i in range(0, len(payload), 1000):
            z = zlib.compressobj(9, zlib.DEFLATED, -15)
            c = z.compress(payload[i:i + 1000]) + z.flush()
            stored += struct.pack("<H", len(c)) + c
        cab = ui.ISCabinet.__new__(ui.ISCabinet)
        cab.volumes = {1: b"\0" * 64 + stored}
        cab._vol_meta = {1: {"first_off": 0, "last_index": 0, "last_csize": 0}}
        f = {"path": "x", "flags": ui.FILE_COMPRESSED, "size": len(payload),
             "csize": len(stored), "offset": 64, "volume": 1}
        self.assertEqual(cab.read(f), payload)
        f["size"] += 1
        with self.assertRaises(ValueError):
            cab.read(f)


class TargetTests(unittest.TestCase):
    def test_game_paths(self) -> None:
        self.assertEqual(ui.game_target("Mods/bf1942/Archives/Objects.rfa"),
                         "Mods/bf1942/Archives/Objects.rfa")
        self.assertEqual(ui.game_target("XPack2/Archives/Bf1942/Game.rfa"),
                         "Mods/XPack2/Archives/Bf1942/Game.rfa")
        self.assertIsNone(ui.game_target("BF1942.exe"))
        self.assertIsNone(ui.game_target("Movies/EA.bik"))


if __name__ == "__main__":
    unittest.main()
