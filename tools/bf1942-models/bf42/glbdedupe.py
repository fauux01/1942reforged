"""One copy of each repeated buffer view in a glb (features/split-large-assets).

A level bake writes a buffer view per accessor, so 64 terrain tiles that share
one index list and one UV grid carry 64 copies of each: on Gavutu 24.6 MB of
its 77 MB. Here accessors whose views hold the same bytes (and the same stride
and target) point at one view, and the binary chunk keeps one copy. The data
every accessor reads is unchanged byte for byte (`glbopt._check_same`).

GLTFLoader then hands those accessors typed arrays over the same memory, and
some page code writes geometry in place (the terrain's index turn, flag cloth
UVs), so the page gives each attribute its own copy after a load
(`shared-textures.js`, `unshareBuffers`). The saving is the file's, not memory's.
"""
from __future__ import annotations

import hashlib
from bf42 import glbopt


def dedupe_views(data: bytes, glb_path: str = "glb") -> tuple[bytes, int]:
    """(glb bytes, bytes saved). Returns `data` itself when nothing repeats."""
    doc, blob = glbopt.read_glb(data)
    views = doc.get("bufferViews") or []
    if len(views) < 2 or len(doc.get("buffers") or []) != 1:
        return data, 0
    # Views an image uses stay as they are (optimise_mesh moves them out first).
    image_views = {i["bufferView"] for i in doc.get("images", []) if "bufferView" in i}
    keep: dict[tuple, int] = {}
    remap: list[int] = []
    for i, view in enumerate(views):
        start = view.get("byteOffset", 0)
        chunk = blob[start:start + view["byteLength"]]
        key = (hashlib.sha256(chunk).digest(), view["byteLength"], view.get("byteStride"), view.get("target"))
        if i in image_views or view.get("buffer", 0) != 0:
            key = ("own", i)
        remap.append(keep.setdefault(key, i))
    if len(keep) == len(views):
        return data, 0

    # The binary chunk again, one copy per kept view, 4-byte aligned as written.
    order = sorted(set(remap))
    new_index = {old: n for n, old in enumerate(order)}
    out = bytearray()
    new_views = []
    for old in order:
        view = dict(views[old])
        start = view.get("byteOffset", 0)
        out += b"\0" * (-len(out) % 4)
        view["byteOffset"] = len(out)
        out += blob[start:start + view["byteLength"]]
        new_views.append(view)
    doc["bufferViews"] = new_views
    for accessor in doc.get("accessors", []):
        if "bufferView" in accessor:
            accessor["bufferView"] = new_index[remap[accessor["bufferView"]]]
        sparse = accessor.get("sparse")
        if sparse:
            for part in (sparse["indices"], sparse["values"]):
                part["bufferView"] = new_index[remap[part["bufferView"]]]
    for image in doc.get("images", []):
        if "bufferView" in image:
            image["bufferView"] = new_index[remap[image["bufferView"]]]
    doc["buffers"][0]["byteLength"] = len(out) + (-len(out) % 4)
    result = glbopt.write_glb(doc, bytes(out))
    _check_same(data, result, glb_path)
    return result, len(data) - len(result)


def _check_same(before: bytes, after: bytes, glb_path) -> None:
    """Every accessor reads the same bytes; nothing but views and buffers moved."""
    old_doc, old_blob = glbopt.read_glb(before)
    new_doc, new_blob = glbopt.read_glb(after)

    def view_bytes(doc, blob, index):
        view = doc["bufferViews"][index]
        start = view.get("byteOffset", 0)
        return blob[start:start + view["byteLength"]]

    def refs(doc):
        for a in doc.get("accessors", []):
            yield a.get("bufferView")
            for part in ("indices", "values"):
                if a.get("sparse"):
                    yield a["sparse"][part]["bufferView"]
        for image in doc.get("images", []):
            yield image.get("bufferView")

    for va, vb in zip(refs(old_doc), refs(new_doc), strict=True):
        if (va is None) != (vb is None):
            raise AssertionError(f"{glb_path}: a buffer view reference moved")
        if va is None:
            continue
        a, b = old_doc["bufferViews"][va], new_doc["bufferViews"][vb]
        if {k: v for k, v in a.items() if k != "byteOffset"} != {k: v for k, v in b.items() if k != "byteOffset"}:
            raise AssertionError(f"{glb_path}: a buffer view changed")
        if view_bytes(old_doc, old_blob, va) != view_bytes(new_doc, new_blob, vb):
            raise AssertionError(f"{glb_path}: accessor bytes changed")
    strip = lambda doc: {k: v for k, v in doc.items() if k not in ("bufferViews", "buffers")} | {
        "accessors": [{k: v for k, v in a.items() if k != "bufferView" and k != "sparse"} for a in doc.get("accessors", [])],
        "images": [{k: v for k, v in i.items() if k != "bufferView"} for i in doc.get("images", [])]}
    if strip(old_doc) != strip(new_doc):
        raise AssertionError(f"{glb_path}: something besides the buffer views changed")
