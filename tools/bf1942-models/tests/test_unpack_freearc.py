# watches: tools/bf1942-models/unpack_freearc.py
"""unpack_freearc.py: the pieces of FreeArc's format the expansion installers use."""
from __future__ import annotations

import random
import struct
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import unpack_freearc as uf  # noqa: E402


def diff_table(rows: list[bytearray], diffed: list[bool]) -> None:
    """Delta.cpp's `diff_table`, the encoder side, for the round trip."""
    n = len(diffed)
    for r in range(len(rows) - 1, 0, -1):
        carry = 0
        for i in range(n):
            if diffed[i]:
                cur, prev = rows[r][i], rows[r - 1][i]
                newcarry = int(cur < prev + carry)
                rows[r][i] = (cur - prev - carry) & 0xFF
                carry = newcarry
            else:
                carry = 0


def delta_block(data: bytes, skip: int, width: int, immutable: list[int], nrows: int) -> bytes:
    """One delta block holding one table, as `delta_compress` writes it."""
    rows = [bytearray(data[skip + r * width: skip + (r + 1) * width]) for r in range(nrows)]
    diff_table(rows, [not x for x in immutable])
    flat = b"".join(bytes(r[i] for i in range(width) if immutable[i]) for r in rows)
    flat += b"".join(bytes(r[i] for i in range(width) if not immutable[i]) for r in rows)
    body = data[:skip] + flat + data[skip + width * nrows:]
    typ = (1 << width) + sum(bit << i for i, bit in enumerate(immutable))
    return struct.pack("<ii", len(body), 4) + struct.pack("<I", skip) + struct.pack("<I", typ) \
        + struct.pack("<I", nrows) + body


class VarintTests(unittest.TestCase):
    def test_the_descriptor_sizes_read_off_the_road_to_rome_archive(self):
        # Its directory descriptor: 0x99 0x15 -> 1382 bytes, 0xf9 0x0d -> 894.
        self.assertEqual(uf.varint(b"\x99\x15", 0), (1382, 2))
        self.assertEqual(uf.varint(b"\xf9\x0d", 0), (894, 2))
        self.assertEqual(uf.varint(b"\x10", 0), (8, 1))

    def test_the_method_string_names_the_dictionary(self):
        self.assertEqual(uf.lzma_dict_size("exe+delta+lzma:63mb:normal:bt4:128"), 63 << 20)
        self.assertEqual(uf.lzma_dict_size("dict:371kb:75%+lzma:371kb:normal"), 371 << 10)


class DeltaTests(unittest.TestCase):
    def test_a_table_with_mixed_columns_round_trips(self):
        rnd = random.Random(7)
        # a table of 4-byte little-endian counters with a constant tag byte
        # pair in the middle of each 6-byte row, between untouched bytes
        rows = b"".join(struct.pack("<I", 1000 + 37 * i + rnd.randrange(3)) + b"\x07\x09"
                        for i in range(50))
        data = b"head" + rows + b"tail"
        packed = delta_block(data, 4, 6, [0, 0, 0, 0, 1, 1], 50)
        self.assertNotEqual(packed[20:], data)
        self.assertEqual(uf.undelta(packed), data)

    def test_a_run_wider_than_eight_bytes_carries_across_all_of_it(self):
        rows = b"".join((10 ** 20 + i * (2 ** 70 - 3)).to_bytes(10, "little") for i in range(9))
        packed = delta_block(rows, 0, 10, [0] * 10, 9)
        self.assertEqual(uf.undelta(packed), rows)


if __name__ == "__main__":
    unittest.main()
