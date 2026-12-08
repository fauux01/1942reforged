#!/usr/bin/env python3
"""Graft the owner's Blender edit of a weapon (an "ADS GLB") into one of our
extracted glbs: a third-person model or a first-person rig.

    python3 graft_ads_glb.py BASE.glb ADS.glb OUT.glb \
        --mesh M91Complex --drop W_M91_lens_m1 --anchor \
        --weapon M91Iron --zoom-from viewer-4x/models/viewmodels/BritishSoldier__No4.fp.glb

- `--mesh NODE`: that node's mesh primitives are replaced by the ADS file's
  (positions, normals, UVs, indices), the base's materials kept. The two
  must have the same number of primitives.
- `--drop NODE`: the node is taken out of its parent (the scope's glass of a
  rifle whose scope the edit removed).
- `--anchor`: the ADS file's `ADS_Anchor` empty is added under the base's node
  of the same name as the anchor's parent there (the weapon's root), where
  `ads.js` reads it as the eye's place and the sight line's direction.
- `--merge NODE=INTO`: in the ADS file, NODE's geometry is folded into INTO's
  primitive of the same material, in INTO's own space, before INTO is
  grafted: a new piece the edit added beside a body (the BAR's reworked
  sights) rides in the body's mesh, so the base needs no new node (and a
  mirrored first-person rig no mirrored transform for it).
- `--weapon NAME`: a rig's `extras.weapon` becomes NAME.
- `--zoom-from RIG`: the zoom words (a rig's `weaponStats.zoom`, a bare
  model's `weapon.zoom`, and `view.zoomFov` / `view.soldierZoomPosition`) are
  copied from another rig: an iron-sighted gun's, for a scoped rifle made
  iron-sighted.

Made for the Soviet engineer's unscoped M91 (features/m91-sniper, 2026-11-16).
Standard library only.
"""

from __future__ import annotations

import argparse
import json
import struct
from pathlib import Path

GLB_MAGIC = 0x46546C67
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942
COMPONENT_SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
TYPE_COUNT = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def read_glb(path: Path) -> tuple[dict, bytearray]:
    data = path.read_bytes()
    magic, _version, _length = struct.unpack_from("<III", data, 0)
    if magic != GLB_MAGIC:
        raise SystemExit(f"{path}: not a glb")
    off, doc, binary = 12, None, bytearray()
    while off < len(data):
        length, kind = struct.unpack_from("<II", data, off)
        body = data[off + 8:off + 8 + length]
        if kind == CHUNK_JSON:
            doc = json.loads(body)
        elif kind == CHUNK_BIN:
            binary = bytearray(body)
        off += 8 + length
    return doc, binary


def write_glb(path: Path, doc: dict, binary: bytearray) -> None:
    while len(binary) % 4:
        binary.append(0)
    doc["buffers"][0]["byteLength"] = len(binary)
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    total = 12 + 8 + len(text) + 8 + len(binary)
    out = struct.pack("<III", GLB_MAGIC, 2, total)
    out += struct.pack("<II", len(text), CHUNK_JSON) + text
    out += struct.pack("<II", len(binary), CHUNK_BIN) + bytes(binary)
    path.write_bytes(out)


def accessor_bytes(doc: dict, binary: bytes, index: int) -> bytes:
    """An accessor's elements, tightly packed."""
    acc = doc["accessors"][index]
    view = doc["bufferViews"][acc["bufferView"]]
    size = COMPONENT_SIZE[acc["componentType"]] * TYPE_COUNT[acc["type"]]
    start = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = view.get("byteStride") or size
    if stride == size:
        return bytes(binary[start:start + size * acc["count"]])
    return b"".join(binary[start + i * stride:start + i * stride + size] for i in range(acc["count"]))


def append_accessor(doc: dict, binary: bytearray, src: dict, payload: bytes, target: int | None) -> int:
    """Copy an accessor (its description `src`, its packed `payload`) into
    `doc`, at the end of `binary`. Returns the new accessor's index."""
    while len(binary) % 4:
        binary.append(0)
    view = {"buffer": 0, "byteOffset": len(binary), "byteLength": len(payload)}
    if target is not None:
        view["target"] = target
    binary.extend(payload)
    doc["bufferViews"].append(view)
    acc = {k: v for k, v in src.items() if k in ("componentType", "count", "type", "min", "max", "normalized")}
    acc["bufferView"] = len(doc["bufferViews"]) - 1
    doc["accessors"].append(acc)
    return len(doc["accessors"]) - 1


def node_index(doc: dict, name: str) -> int:
    for i, node in enumerate(doc["nodes"]):
        if node.get("name") == name:
            return i
    raise SystemExit(f"no node {name!r}")


def parent_of(doc: dict, index: int) -> int | None:
    for i, node in enumerate(doc["nodes"]):
        if index in (node.get("children") or []):
            return i
    return None


def graft_mesh(base: dict, base_bin: bytearray, ads: dict, ads_bin: bytes, name: str) -> None:
    bn, an = base["nodes"][node_index(base, name)], ads["nodes"][node_index(ads, name)]
    b_prims = base["meshes"][bn["mesh"]]["primitives"]
    a_prims = ads["meshes"][an["mesh"]]["primitives"]
    if len(b_prims) != len(a_prims):
        raise SystemExit(f"{name}: {len(a_prims)} primitives in the ADS file, {len(b_prims)} in the base")
    for bp, ap in zip(b_prims, a_prims):
        attrs = {}
        for key, index in ap["attributes"].items():
            if key not in ("POSITION", "NORMAL", "TEXCOORD_0"):
                continue
            attrs[key] = append_accessor(base, base_bin, ads["accessors"][index],
                                         accessor_bytes(ads, ads_bin, index), 34962)
        bp["attributes"] = attrs
        if "indices" in ap:
            bp["indices"] = append_accessor(base, base_bin, ads["accessors"][ap["indices"]],
                                            accessor_bytes(ads, ads_bin, ap["indices"]), 34963)
        else:
            bp.pop("indices", None)


def _trs_matrix(node: dict) -> list[float]:
    """A node's local matrix, column-major (glTF's order)."""
    if "matrix" in node:
        return list(node["matrix"])
    tx, ty, tz = node.get("translation", [0, 0, 0])
    qx, qy, qz, qw = node.get("rotation", [0, 0, 0, 1])
    sx, sy, sz = node.get("scale", [1, 1, 1])
    r = [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy + qz * qw), 2 * (qx * qz - qy * qw),
         2 * (qx * qy - qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz + qx * qw),
         2 * (qx * qz + qy * qw), 2 * (qy * qz - qx * qw), 1 - 2 * (qx * qx + qy * qy)]
    return [r[0] * sx, r[1] * sx, r[2] * sx, 0, r[3] * sy, r[4] * sy, r[5] * sy, 0,
            r[6] * sz, r[7] * sz, r[8] * sz, 0, tx, ty, tz, 1]


def _mul(a: list[float], b: list[float]) -> list[float]:
    return [sum(a[k * 4 + r] * b[c * 4 + k] for k in range(4)) for c in range(4) for r in range(4)]


def _inverse_affine(m: list[float]) -> list[float]:
    a, b, c = m[0], m[4], m[8]
    d, e, f = m[1], m[5], m[9]
    g, h, i = m[2], m[6], m[10]
    det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
    inv = [(e * i - f * h) / det, -(d * i - f * g) / det, (d * h - e * g) / det,
           -(b * i - c * h) / det, (a * i - c * g) / det, -(a * h - b * g) / det,
           (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det]
    t = [m[12], m[13], m[14]]
    out = [inv[0], inv[1], inv[2], 0, inv[3], inv[4], inv[5], 0, inv[6], inv[7], inv[8], 0]
    out += [-(inv[0] * t[0] + inv[3] * t[1] + inv[6] * t[2]),
            -(inv[1] * t[0] + inv[4] * t[1] + inv[7] * t[2]),
            -(inv[2] * t[0] + inv[5] * t[1] + inv[8] * t[2]), 1]
    return out


def _world(doc: dict, index: int) -> list[float]:
    m = _trs_matrix(doc["nodes"][index])
    parent = parent_of(doc, index)
    while parent is not None:
        m = _mul(_trs_matrix(doc["nodes"][parent]), m)
        parent = parent_of(doc, parent)
    return m


def _floats(doc: dict, binary: bytes, index: int, n: int) -> list[tuple]:
    raw = accessor_bytes(doc, binary, index)
    return [struct.unpack_from(f"<{n}f", raw, k * 4 * n) for k in range(doc["accessors"][index]["count"])]


def _ints(doc: dict, binary: bytes, index: int) -> list[int]:
    acc = doc["accessors"][index]
    fmt = {5121: "B", 5123: "H", 5125: "I"}[acc["componentType"]]
    raw = accessor_bytes(doc, binary, index)
    return list(struct.unpack(f"<{acc['count']}{fmt}", raw))


def merge_into(ads: dict, ads_bin: bytearray, name: str, into: str) -> int:
    """Fold node `name`'s primitives into node `into`'s primitive of the same
    material, in `into`'s space. Returns the points added."""
    src_i, dst_i = node_index(ads, name), node_index(ads, into)
    m = _mul(_inverse_affine(_world(ads, dst_i)), _world(ads, src_i))
    point = lambda p: tuple(m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r] for r in range(3))
    def turn(n):
        v = [m[r] * n[0] + m[4 + r] * n[1] + m[8 + r] * n[2] for r in range(3)]
        length = sum(x * x for x in v) ** 0.5 or 1.0
        return tuple(x / length for x in v)
    added = 0
    dst_prims = ads["meshes"][ads["nodes"][dst_i]["mesh"]]["primitives"]
    for sp in ads["meshes"][ads["nodes"][src_i]["mesh"]]["primitives"]:
        dp = next((p for p in dst_prims if p.get("material") == sp.get("material")), None)
        if dp is None:
            raise SystemExit(f"{into} has no primitive with {name}'s material {sp.get('material')}")
        keys = ("POSITION", "NORMAL", "TEXCOORD_0")
        if any((k in sp["attributes"]) != (k in dp["attributes"]) for k in keys):
            raise SystemExit(f"{name} and {into} carry different attributes")
        base_count = ads["accessors"][dp["attributes"]["POSITION"]]["count"]
        cols = {}
        for k, n in (("POSITION", 3), ("NORMAL", 3), ("TEXCOORD_0", 2)):
            if k not in dp["attributes"]:
                continue
            own = _floats(ads, ads_bin, dp["attributes"][k], n)
            more = _floats(ads, ads_bin, sp["attributes"][k], n)
            if k == "POSITION":
                more = [point(p) for p in more]
            elif k == "NORMAL":
                more = [turn(p) for p in more]
            cols[k] = own + more
        src_count = len(cols["POSITION"]) - base_count
        idx = (_ints(ads, ads_bin, dp["indices"]) if "indices" in dp else list(range(base_count)))
        idx += [base_count + i for i in (_ints(ads, ads_bin, sp["indices"]) if "indices" in sp else range(src_count))]
        for k, values in cols.items():
            n = len(values[0])
            payload = b"".join(struct.pack(f"<{n}f", *v) for v in values)
            desc = {"componentType": 5126, "count": len(values), "type": "VEC3" if n == 3 else "VEC2"}
            if k == "POSITION":
                desc["min"] = [min(v[c] for v in values) for c in range(3)]
                desc["max"] = [max(v[c] for v in values) for c in range(3)]
            dp["attributes"][k] = append_accessor(ads, ads_bin, desc, payload, 34962)
        wide = max(idx) > 65535
        payload = struct.pack(f"<{len(idx)}{'I' if wide else 'H'}", *idx)
        dp["indices"] = append_accessor(ads, ads_bin, {"componentType": 5125 if wide else 5123,
                                                        "count": len(idx), "type": "SCALAR"}, payload, 34963)
        added += src_count
    return added


def drop_node(doc: dict, name: str) -> None:
    index = node_index(doc, name)
    parent = parent_of(doc, index)
    if parent is not None:
        doc["nodes"][parent]["children"] = [c for c in doc["nodes"][parent]["children"] if c != index]


def graft_anchor(base: dict, ads: dict) -> None:
    a_index = node_index(ads, "ADS_Anchor")
    a_parent = parent_of(ads, a_index)
    if a_parent is None:
        raise SystemExit("ADS_Anchor has no parent in the ADS file")
    host = node_index(base, ads["nodes"][a_parent]["name"])
    anchor = {k: v for k, v in ads["nodes"][a_index].items() if k in ("name", "translation", "rotation", "scale")}
    for i, node in enumerate(base["nodes"]):
        if node.get("name") == "ADS_Anchor":
            base["nodes"][i] = anchor
            return
    base["nodes"].append(anchor)
    base["nodes"][host].setdefault("children", []).append(len(base["nodes"]) - 1)


def extras_of(doc: dict) -> dict:
    return doc.get("extras") or doc["scenes"][0].setdefault("extras", {})


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("base", type=Path)
    ap.add_argument("ads", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("--mesh", action="append", default=[])
    ap.add_argument("--drop", action="append", default=[])
    ap.add_argument("--anchor", action="store_true")
    ap.add_argument("--merge", action="append", default=[], metavar="NODE=INTO")
    ap.add_argument("--weapon")
    ap.add_argument("--zoom-from", type=Path)
    args = ap.parse_args()

    base, base_bin = read_glb(args.base)
    ads, ads_bin = read_glb(args.ads)
    for pair in args.merge:
        name, _, into = pair.partition("=")
        merge_into(ads, ads_bin, name, into)
    for name in args.mesh:
        graft_mesh(base, base_bin, ads, ads_bin, name)
    for name in args.drop:
        drop_node(base, name)
    if args.anchor:
        graft_anchor(base, ads)
    extras = extras_of(base)
    # A rig names its weapon in `weapon` and keeps its words in
    # `weaponStats`; a bare model keeps its words in `weapon`.
    bare = isinstance(extras.get("weapon"), dict)
    if args.weapon and not bare:
        extras["weapon"] = args.weapon
    if args.zoom_from:
        donor, _ = read_glb(args.zoom_from)
        dx = extras_of(donor)
        stats = extras["weapon"] if bare else extras.setdefault("weaponStats", {})
        stats["zoom"] = dict(dx.get("weaponStats", {}).get("zoom") or {})
        view = extras.setdefault("view", {})
        for key in ("zoomFov", "soldierZoomPosition", "soldierZoomFov"):
            if key in (dx.get("view") or {}):
                view[key] = dx["view"][key]
    write_glb(args.out, base, base_bin)
    print(f"{args.out}: {len(args.mesh)} mesh(es) grafted, {len(args.merge)} merged, {len(args.drop)} dropped"
          f"{', anchor added' if args.anchor else ''}")


if __name__ == "__main__":
    main()
