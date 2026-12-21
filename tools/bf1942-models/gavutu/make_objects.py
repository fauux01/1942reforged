"""Gavutu-Tanambogo's own objects, low poly (2026-12-18).

Each is built from boxes, cylinders, flat polygons and rock hulls. Every face
has a box-projected UV (one repeat per `UV_M` metres). A material in
`surfaces.SPEC` wears the owner's seamless photos with a second layer baked
in, a variant and a UV offset per part (surfaces.py, 2026-12-19); the rest
keep one flat colour. A retail-shaped collision child
is copied from the same faces: `extras.collision`, primitives grouped by
defense material. Axes are glTF's: y up. An object's long axis, or the way it
points out to sea, is +z. Origins:
- y = 0 is the ground for land objects; stumps and footings go below it to
  meet a slope;
- y = 0 is the sea for water objects, whose origin is at the shore end.

`build_all()` returns {name: (gltf json, bin bytes)}. Run this file to write
`objects/<name>.glb` (they open in Blender: File > Import > glTF).
What each object stands for, and the sources, are in
features/gavutu-tanambogo/README.md ("Objects made for the level").
"""
from __future__ import annotations

import json
import math
import struct
from pathlib import Path

import zlib

import numpy as np
from scipy.spatial import ConvexHull

import surfaces

OUT = Path(__file__).resolve().parent / "objects"
UV_M = 2.0
# Darker than the real paint: retail statics are texture x lightmap, and a
# flat albedo with neither reads far too bright under the level's sun.
COLOURS = {
    "wood": (0.20, 0.14, 0.09), "plank": (0.27, 0.21, 0.14), "paint": (0.40, 0.38, 0.32),
    "iron": (0.27, 0.27, 0.25), "rust": (0.24, 0.13, 0.08), "steel": (0.15, 0.16, 0.16),
    "concrete": (0.36, 0.35, 0.31), "seawall": (0.33, 0.32, 0.28), "deck": (0.22, 0.17, 0.12), "drum": (0.20, 0.14, 0.11), "stone": (0.22, 0.21, 0.18), "rock": (0.11, 0.10, 0.09), "rock_l": (0.16, 0.15, 0.12), "lime": (0.25, 0.22, 0.17), "cliff": (0.25, 0.235, 0.195), "cliff_top": (0.16, 0.16, 0.08), "cave_floor": (0.19, 0.16, 0.12), "rope": (0.12, 0.10, 0.07),
    "enamel": (0.62, 0.61, 0.56), "enamel_green": (0.10, 0.17, 0.12), "lamp_glow": (1.0, 0.9, 0.7), "char": (0.045, 0.04, 0.035), "ash": (0.13, 0.12, 0.11), "thatch": (0.30, 0.24, 0.15),
    "nut_green": (0.16, 0.20, 0.06), "nut_ripe": (0.30, 0.22, 0.07), "nut_dry": (0.17, 0.11, 0.06),
}
# Defense materials as the retail collision meshes carry them: the Philippines
# bridge deck 80, its huts 81, barrels 87, Guadalcanal's radar bunker 86, the
# Pacific rocks 94. shortcut: read off similar retail objects, not from the
# material table; check against materials.con when damage matters.
DEFENSE = {"wood": 81, "plank": 80, "paint": 81, "iron": 87, "rust": 87, "steel": 87,
           "concrete": 86, "seawall": 86, "deck": 80, "drum": 87, "stone": 94, "rock": 94, "rock_l": 94, "lime": 94, "cliff": 94, "cliff_top": 94, "cave_floor": 94, "rope": 81, "enamel": 87, "enamel_green": 87, "lamp_glow": 87, "thatch": 81, "char": 81, "ash": 81, "nut_green": 81, "nut_ripe": 81, "nut_dry": 81}


def R(yaw=0.0, pitch=0.0, roll=0.0) -> np.ndarray:
    """Rotation, degrees: yaw about y, then pitch about x (+ tips +z down), then roll about z."""
    y, p, r = (math.radians(a) for a in (yaw, pitch, roll))
    ry = np.array([[math.cos(y), 0, math.sin(y)], [0, 1, 0], [-math.sin(y), 0, math.cos(y)]])
    rx = np.array([[1, 0, 0], [0, math.cos(p), -math.sin(p)], [0, math.sin(p), math.cos(p)]])
    rz = np.array([[math.cos(r), -math.sin(r), 0], [math.sin(r), math.cos(r), 0], [0, 0, 1]])
    return ry @ rx @ rz


def _uv(p: np.ndarray, n: np.ndarray) -> np.ndarray:
    """Box projection: drop the normal's largest axis."""
    a = int(np.argmax(np.abs(n)))
    u, v = [(1, 2), (0, 2), (0, 1)][a]
    return np.array([p[u], p[v]]) / UV_M


class Mesh:
    def __init__(self, name: str):
        self.name = name
        self.parts: dict[str, list] = {}      # material -> [positions, normals, uvs, indices]
        self.coll: dict[int, list] = {}       # defense material -> [positions, indices]
        # Ground stamps the bake applies under the object (bake_gavutu.py
        # `terraform`), in its own frame: (x0, x1, z0, z1, y at z0, y at z1,
        # mode, blend m). "set" moves the ground to y, "cut" only lowers it,
        # "fill" only raises it; each fades to nothing over `blend` m outside.
        self.pads: list[tuple] = []
        # Climbable ladders: (centre, height, width, yaw deg). The node is
        # stamped `extras.isLadder` (ladder-climb.js); its -z faces the wall.
        self.ladders: list[tuple] = []
        # Electric lamps (lamps()): (bulb centre, spec) as a node stamped `extras.lampLight` (lamp-light-tsl.js); each shines down.
        self.lights: list[tuple] = []
        # A ruin (house(..., ruin=)): `cap(x, z)` is the height the building
        # stands to there. A part wholly above it is gone, one across it is cut
        # down to it; `swap` recolours materials (timber burnt to char).
        self.cap = None
        self.cut_z = None       # a shelled ruin: where its blown end begins; a long part across it is cut short there
        self.swap: dict[str, str] = {}
        # Textured parts: each draws a variant and a UV offset (`look`); the pieces of one wall share one.
        self.rng = np.random.default_rng(zlib.crc32(name.encode()))
        self.look = None

    def sea_ladder(self, x, deck, z, yaw, sea=0.0):
        """A steel ladder up a dock's face at (x, z), its climber on the side `yaw` degrees turns +z to: rungs from
        0.8 m under the sea to the deck, its stiles bent over the edge for a hand. `sea` is the water's height in the mesh's frame.
        A swimmer takes hold only while the ladder's middle is above his origin (ladder-climb.js climbStart), which
        floats 0.2 m under the sea: from 1.4 m down a 1 m deck's ladder had its middle level with it, a coin toss."""
        rot, foot, deck = R(yaw), sea - 0.8, sea + deck
        at = lambda a, y, b: np.array([x, 0.0, z]) + rot @ np.array([a, y, b])      # noqa: E731
        for a in (-0.4, 0.4):
            self.beam("rust", at(a, foot, 0.12), at(a, deck + 0.75, 0.12), 0.07, collide=False)
            self.beam("rust", at(a, deck + 0.75, 0.15), at(a, deck + 0.75, -0.5), 0.07, collide=False)
            self.beam("rust", at(a, deck + 0.75, -0.47), at(a, deck, -0.47), 0.07, collide=False)
        for y in np.arange(foot + 0.15, deck + 0.01, 0.3):
            self.beam("rust", at(-0.4, y, 0.12), at(0.4, y, 0.12), 0.05, collide=False)
        self.ladders.append((tuple(at(0.0, (foot + deck) / 2, 0.12)), deck - foot, 0.8, yaw))

    def pad(self, x0, x1, z0, z1, y0, y1=None, mode="set", blend=6.0):
        self.pads.append((x0, x1, z0, z1, y0, y0 if y1 is None else y1, mode, blend))

    def prism(self, mat, section, z0, z1, rot=None, origin=(0, 0, 0), **kw):
        """A convex polygon in the x-y plane (counter-clockwise), extruded from z0 to z1."""
        rot = np.eye(3) if rot is None else rot
        o = np.asarray(origin, float)
        n = len(section)
        pts = [o + rot @ np.array([x, y, z]) for z in (z0, z1) for x, y in section]
        tris = [(0, k + 1, k) for k in range(1, n - 1)] + [(n, n + k, n + k + 1) for k in range(1, n - 1)]
        for k in range(n):
            j = (k + 1) % n
            tris += [(k, j, n + j), (k, n + j, n + k)]
        self.tris(mat, pts, tris, **kw)

    def wall(self, mat, axis, at, a, b, y0, h, t, openings=(), trim="wood"):
        """A wall of thickness t from a to b along `axis` ("x" or "z"), its
        foot at y0, `at` the other coordinate; `openings` (centre, width,
        bottom, top) above the foot are left open, with a sill and head trim
        that stand 2 cm into the opening: flush with the wall's own cut faces, the two flickered."""
        def piece(m, u0, u1, v0, v1, d=t, off=0.0):
            c, L = (u0 + u1) / 2, u1 - u0
            if L <= 0.01 or v1 - v0 <= 0.01:
                return
            if axis == "z":
                self.box(m, (at + off, y0 + (v0 + v1) / 2, c), (d, v1 - v0, L))
            else:
                self.box(m, (c, y0 + (v0 + v1) / 2, at + off), (L, v1 - v0, d))
        cuts = sorted(openings)
        self.look = self._look()
        u = a
        for c, w, lo, hi in cuts:
            piece(mat, u, c - w / 2, 0, h)
            piece(mat, c - w / 2, c + w / 2, 0, lo)
            piece(mat, c - w / 2, c + w / 2, hi, h)
            if lo > 0.05:
                piece(trim, c - w / 2 - 0.1, c + w / 2 + 0.1, lo - 0.06, lo + 0.02, d=t + 0.12)
            piece(trim, c - w / 2 - 0.1, c + w / 2 + 0.1, hi - 0.02, hi + 0.1, d=t + 0.08)
            u = c + w / 2
        piece(mat, u, b, 0, h)
        self.look = None

    def _look(self):
        return int(self.rng.integers(surfaces.VARIANTS)), float(self.rng.random()), float(self.rng.random())

    def tris(self, mat, pts, tris, normals=None, collide=True, visible=True, uvs=None):
        pts = np.asarray(pts, float)
        if self.cap is not None:
            caps = np.array([self.cap(p[0], p[2]) for p in pts])
            if (pts[:, 1] > caps).all():
                return
            if pts[:, 1].min() > caps.min():             # held up over the break somewhere: no floating, sheared beams
                if self.cut_z is None or not pts[:, 2].min() < self.cut_z < pts[:, 2].max():
                    return
                pts = pts.copy()
                pts[:, 2] = np.minimum(pts[:, 2], self.cut_z)
                caps = np.array([self.cap(p[0], p[2]) for p in pts])
                if pts[:, 1].min() > caps.min():
                    return
            pts = pts.copy()
            pts[:, 1] = np.minimum(pts[:, 1], caps)
        mat = self.swap.get(mat, mat)
        if visible:
            textured = surfaces.available(mat)
            if textured:
                k, du, dv = self.look or self._look()
                opt = surfaces.option(mat, self.name)
                long = int(np.argmax(np.ptp(pts, axis=0)))
            P, N, UV, I = self.parts.setdefault(f"{mat}~{k}" if textured else mat, [[], [], [], []])
            for t in tris:
                a, b, c = pts[list(t)]
                fn = np.cross(b - a, c - a)
                fn = fn / (np.linalg.norm(fn) or 1.0)
                base = len(P)
                for k_, q in zip(t, (a, b, c)):
                    n = fn if normals is None else normals[k_]
                    P.append(q); N.append(n)
                    UV.append(uvs[k_] if uvs is not None else surfaces.uv(mat, opt, q, fn, (du, dv), long) if textured
                              else _uv(q, fn))
                I.append((base, base + 1, base + 2))
        if collide:
            P, I = self.coll.setdefault(DEFENSE[mat], [[], []])
            base = len(P)
            P.extend(pts)
            I.extend((base + t[0], base + t[1], base + t[2]) for t in tris)

    def box(self, mat, centre, size, rot=None, **kw):
        h = np.asarray(size, float) / 2
        rot = np.eye(3) if rot is None else rot
        c = np.asarray(centre, float)
        corners = [c + rot @ (h * np.array([sx, sy, sz])) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
        # index = 4*sx + 2*sy + sz with s in {0,1}; faces wound outward
        faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        self.tris(mat, corners, [t for f in faces for t in ((f[0], f[1], f[2]), (f[0], f[2], f[3]))], **kw)

    def beam(self, mat, a, b, w, h=None, **kw):
        """A box of section w x h from point a to point b."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        d = b - a
        L = float(np.linalg.norm(d))
        yaw = math.degrees(math.atan2(d[0], d[2]))
        pitch = -math.degrees(math.asin(d[1] / L))
        self.box(mat, (a + b) / 2, (w, h or w, L), R(yaw, pitch), **kw)

    def cyl(self, mat, base, r0, height, sides=8, r1=None, rot=None, caps=True, **kw):
        r1 = r0 if r1 is None else r1
        rot = np.eye(3) if rot is None else rot
        base = np.asarray(base, float)
        pts, nrm, tris = [], [], []
        slope = (r0 - r1) / height
        for k in range(sides):
            a = 2 * math.pi * k / sides
            radial = np.array([math.cos(a), 0, math.sin(a)])
            n = rot @ (radial + np.array([0, slope, 0]))
            n /= np.linalg.norm(n)
            pts += [base + rot @ (radial * r0), base + rot @ (radial * r1 + [0, height, 0])]
            nrm += [n, n]
        for k in range(sides):
            i, j = 2 * k, 2 * ((k + 1) % sides)
            tris += [(i, i + 1, j + 1), (i, j + 1, j)]
        if caps:
            pts += [base, base + rot @ np.array([0, height, 0])]
            nrm += [rot @ np.array([0, -1.0, 0]), rot @ np.array([0, 1.0, 0])]
            lo, hi = len(pts) - 2, len(pts) - 1
            for k in range(sides):
                i, j = 2 * k, 2 * ((k + 1) % sides)
                tris.append((lo, i, j))
                if r1 > 0:
                    tris.append((hi, j + 1, i + 1))
        self.tris(mat, pts, tris, normals=np.array(nrm), **kw)

    def drum(self, base, rot=None, r=0.3, height=0.88, sides=12, **kw):
        """An oil drum: the owner's barrel photo once round its side, its two hoops where the photo has them, rusty ends."""
        rot = np.eye(3) if rot is None else rot
        base, (k, du, _) = np.asarray(base, float), self._look()
        a = np.linspace(0, 2 * math.pi, sides + 1)
        out = np.stack([np.cos(a), 0 * a, np.sin(a)], 1)
        pts = np.concatenate([base + (out * r) @ rot.T, base + (out * r + [0, height, 0]) @ rot.T])
        uvs = [(du + 0.5 * i / sides, v) for v in (0.48, 0.02) for i in range(sides + 1)]     # a stored texture is 2 x 2 photos
        self.look = (k, du, 0.0)
        self.tris("drum", pts, [t for i in range(sides) for t in ((i, i + sides + 1, i + sides + 2), (i, i + sides + 2, i + 1))],
                  normals=np.concatenate([out @ rot.T] * 2), uvs=uvs, **kw)
        self.look = None
        up = rot @ np.array([0, 1.0, 0])
        for ring, n, order in ((pts[:sides], -up, 1), (pts[sides + 1:-1], up, -1)):
            self.tris("rust", ring, [(0, i, i + 1)[::order] for i in range(1, sides - 1)], normals=[n] * sides, **kw)

    def poly(self, mat, pts, both=True, **kw):
        n = len(pts)
        tris = [(0, k, k + 1) for k in range(1, n - 1)]
        if both:
            tris += [(0, k + 1, k) for k in range(1, n - 1)]
        self.tris(mat, pts, tris, **kw)

    def rock(self, mat, centre, size, rng, n=13, **kw):
        """A rough block: the hull of `n` points spread round an egg `size` across, each in or out a little. (Loose
        random points gave spikes and shards.)"""
        k = np.arange(n) + 0.5
        up, turn = 1 - 2 * k / n, 2.39996 * k + rng.uniform(0, 6.3)
        ball = np.stack([np.cos(turn) * np.sqrt(1 - up * up), up, np.sin(turn) * np.sqrt(1 - up * up)], -1) @ R(*rng.uniform(0, 360, 3)).T
        ball = (ball + rng.normal(size=(n, 3)) * 0.16) * rng.uniform(0.9, 1.2, (n, 1))
        pts = ball * np.asarray(size, float) * 0.62 + np.asarray(centre, float)
        hull = ConvexHull(pts)
        mid = pts.mean(axis=0)
        tris = []
        for s in hull.simplices:
            a, b, c = pts[s]
            if np.dot(np.cross(b - a, c - a), a - mid) < 0:
                s = s[[0, 2, 1]]
            tris.append(tuple(int(v) for v in s))
        self.tris(mat, pts, tris, **kw)

    def gable(self, mat, x0, x1, z0, z1, eave, pitch_deg=24.0, overhang=0.5, thick=0.12, end_mat=None, end_t=0.15,
              open_z1=False):
        """A gable roof over x0..x1 (the wall lines) and z0..z1, ridge along z.
        Its underside meets the wall tops at `eave`; it runs on `overhang`
        past every wall. Two solid slabs that close at the ridge, and the two
        gable ends as solid triangles `end_t` thick inside z0..z1."""
        tan = math.tan(math.radians(pitch_deg))
        cx, hw = (x0 + x1) / 2, (x1 - x0) / 2
        dv = thick / math.cos(math.radians(pitch_deg))
        under = lambda x: eave + (hw - abs(x - cx)) * tan
        for xe in (x0 - overhang, x1 + overhang):
            lo, hi = sorted((xe, cx))
            sec = [(lo, under(lo)), (hi, under(hi)), (hi, under(hi) + dv), (lo, under(lo) + dv)]
            self.prism(mat, sec, z0 - overhang, z1 + (0.0 if open_z1 else overhang))
        tri = [(x0, eave), (x1, eave), (cx, eave + hw * tan)]
        self.prism(end_mat or mat, tri, z0, z0 + end_t)
        if not open_z1:
            self.prism(end_mat or mat, tri, z1 - end_t, z1)
        return eave + hw * tan + dv

    # ---- glTF ----
    def gltf(self) -> tuple[dict, bytes]:
        blob = bytearray()
        doc = {"asset": {"version": "2.0", "generator": "gavutu/make_objects.py"}, "scene": 0,
               "scenes": [{"nodes": [0]}], "nodes": [], "meshes": [], "materials": [],
               "accessors": [], "bufferViews": [], "buffers": []}

        def acc(arr, comp, typ, target, minmax=False):
            arr = np.ascontiguousarray(arr)
            while len(blob) % 4:
                blob.append(0)
            doc["bufferViews"].append({"buffer": 0, "byteOffset": len(blob), "byteLength": arr.nbytes, "target": target})
            blob.extend(arr.tobytes())
            a = {"bufferView": len(doc["bufferViews"]) - 1, "componentType": comp,
                 "count": int(arr.shape[0] if typ != "SCALAR" else arr.size), "type": typ}
            if minmax:
                a["min"] = arr.min(axis=0).tolist()
                a["max"] = arr.max(axis=0).tolist()
            doc["accessors"].append(a)
            return len(doc["accessors"]) - 1

        prims = []
        for key, (P, N, UV, I) in sorted(self.parts.items()):
            mat, _, k = key.partition("~")
            if k:                                            # one of the owner's photos, from the shared store
                uri, tint = surfaces.texture(mat, surfaces.option(mat, self.name), int(k))
                if uri not in [im["uri"] for im in doc.setdefault("images", [])]:
                    doc["images"].append({"uri": uri, "mimeType": "image/webp"})
                    doc.setdefault("samplers", [{"wrapS": 10497, "wrapT": 10497}])
                    doc.setdefault("textures", []).append({"sampler": 0, "source": len(doc["images"]) - 1})
                tex = [im["uri"] for im in doc["images"]].index(uri)
                doc["materials"].append({"name": f"gav_{mat}_{k}", "pbrMetallicRoughness": {
                    "baseColorFactor": tint, "baseColorTexture": {"index": tex},
                    "metallicFactor": 0.0, "roughnessFactor": 0.85}})
            else:
                doc["materials"].append({"name": f"gav_{mat}", "pbrMetallicRoughness": {
                    "baseColorFactor": [*COLOURS[mat], 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.85}})
            prims.append({"attributes": {"POSITION": acc(np.array(P, np.float32), 5126, "VEC3", 34962, True),
                                         "NORMAL": acc(np.array(N, np.float32), 5126, "VEC3", 34962),
                                         "TEXCOORD_0": acc(np.array(UV, np.float32), 5126, "VEC2", 34962)},
                          "indices": acc(np.array(I, np.uint32).ravel(), 5125, "SCALAR", 34963),
                          "material": len(doc["materials"]) - 1, "mode": 4})
        doc["meshes"].append({"name": self.name, "primitives": prims})
        cprims = []
        for dm, (P, I) in sorted(self.coll.items()):
            doc["materials"].append({"name": f"defense material {dm}", "pbrMetallicRoughness": {
                "baseColorFactor": [0.8, 0.5, 0.2, 0.5], "metallicFactor": 0.0, "roughnessFactor": 0.85},
                "doubleSided": True, "alphaMode": "BLEND"})
            cprims.append({"attributes": {"POSITION": acc(np.array(P, np.float32), 5126, "VEC3", 34962, True)},
                           "indices": acc(np.array(I, np.uint32).ravel(), 5125, "SCALAR", 34963),
                           "material": len(doc["materials"]) - 1, "mode": 4,
                           "extras": {"collision": True, "defenseMaterial": dm, "collisionFlags": [0]}})
        doc["nodes"].append({"name": self.name, "mesh": 0, "translation": [0.0, 0.0, 0.0],
                             "extras": {"templateKind": "SimpleObject", "geometry": self.name}})
        kids = []
        if cprims:
            doc["meshes"].append({"name": f"{self.name} collision 1", "primitives": cprims})
            doc["nodes"].append({"name": f"{self.name} collision 1", "mesh": 1, "extras": {
                "collision": True, "collisionLayer": 1, "collisionRole": "detailed",
                "sourceTemplate": self.name, "sourceGeometry": self.name}})
            kids.append(len(doc["nodes"]) - 1)
        for k, (c, h, w, yaw) in enumerate(self.ladders):
            a = math.radians(yaw)
            doc["nodes"].append({"name": f"{self.name} ladder {k + 1}", "translation": [float(v) for v in c],
                                 "rotation": [0.0, math.sin(a / 2), 0.0, math.cos(a / 2)],
                                 "extras": {"isLadder": {"axis": [0, 1, 0], "length": h, "bottom": [0, -h / 2, 0],
                                                         "top": [0, h / 2, 0], "width": w, "face": [0, 0, -1],
                                                         "geometry": f"{self.name}_ladder"}}})
            kids.append(len(doc["nodes"]) - 1)
        for k, (c, spec) in enumerate(self.lights):
            doc["nodes"].append({"name": f"{self.name} lamp {k + 1}", "translation": [float(v) for v in c], "extras": {"lampLight": spec}})
            kids.append(len(doc["nodes"]) - 1)
        if kids:
            doc["nodes"][0]["children"] = kids
        while len(blob) % 4:
            blob.append(0)
        doc["buffers"].append({"byteLength": len(blob)})
        return doc, bytes(blob)

    def triangles(self) -> int:
        return sum(len(p[3]) for p in self.parts.values())


# ---------------------------------------------------------------- the objects

def drum_dump(name="gav_drum_dump", rows=5, cols=4, seed=7):
    m = Mesh(name)
    rng = np.random.default_rng(seed)
    for layer, (nr, nc) in enumerate(((rows, cols), (rows - 1, cols - 1))):
        for i in range(nr):
            for j in range(nc):
                if layer and rng.random() < 0.25:
                    continue
                x, z = (i - (nr - 1) / 2) * 0.64, (j - (nc - 1) / 2) * 0.64
                m.drum((x, layer * 0.9, z), collide=False)
    for k in range(3):                                                      # strays on their sides
        a = rng.uniform(0, 360)
        x, z = rng.uniform(1.8, 3.0) * math.cos(math.radians(a)), rng.uniform(1.8, 3.0) * math.sin(math.radians(a))
        m.drum((x, 0.3, z), rot=R(yaw=rng.uniform(0, 180), roll=90))
    m.box("rust", (0, 0.45, 0), (rows * 0.64, 0.9, cols * 0.64), visible=False)
    m.box("rust", (0, 1.35, 0), ((rows - 1) * 0.64, 0.9, (cols - 1) * 0.64), visible=False)
    m.pad(-3.5, 3.5, -3.5, 3.5, 0.0, blend=4.0)
    return m


def nut(m, mat, centre, r, rng, tilt=0.0):
    """A coconut in its husk: a 14-point hull, a third longer than it is wide, no collision."""
    k = np.arange(14) + 0.5
    phi, th = np.arccos(1 - 2 * k / 14), math.pi * (1 + 5 ** 0.5) * k
    pts = np.c_[np.cos(th) * np.sin(phi), np.cos(phi) * 1.3, np.sin(th) * np.sin(phi)] * r
    pts = pts @ R(rng.uniform(0, 360), tilt + rng.uniform(-20, 20), rng.uniform(-20, 20)).T + np.asarray(centre, float)
    hull, mid = ConvexHull(pts), pts.mean(axis=0)
    tris = [tuple(int(v) for v in (s_ if np.dot(np.cross(pts[s_[1]] - pts[s_[0]], pts[s_[2]] - pts[s_[0]]), pts[s_[0]] - mid) > 0
                                   else s_[[0, 2, 1]])) for s_ in hull.simplices]
    m.tris(mat, pts, tris, collide=False)


def coconuts(seed=31):
    """The bunch under a palm's crown, its origin the top of the trunk: a dozen
    nuts hanging round it, green and ripening."""
    m, rng = Mesh("gav_coconuts"), np.random.default_rng(seed)
    for k in range(12):
        a = k * 2 * math.pi / 12 + rng.uniform(-0.2, 0.2)
        rad, y = (0.26, -0.25) if k % 2 else (0.36, -0.5)
        nut(m, "nut_ripe" if k % 4 == 1 else "nut_green", (math.cos(a) * rad, y + rng.uniform(-0.08, 0.08), math.sin(a) * rad),
            0.13, rng, tilt=25)
    return m


def fallen_coconuts(seed=37):
    """Two or three husks lying in the grass, dry and green."""
    m, rng = Mesh("gav_coconuts_fallen"), np.random.default_rng(seed)
    for k, (x, z) in enumerate(((0.0, 0.0), (0.45, 0.25), (-0.2, 0.55))):
        nut(m, "nut_dry" if k != 1 else "nut_ripe", (x, 0.11, z), 0.13, rng, tilt=90)
    return m


def mooring_buoy():
    m = Mesh("gav_mooring_buoy")
    m.cyl("rust", (0, -0.7, 0), 0.9, 1.3, sides=10)
    m.cyl("steel", (0, 0.6, 0), 0.25, 0.35, sides=6)
    m.box("steel", (0, 1.0, 0), (0.5, 0.08, 0.08), collide=False)
    return m


def mooring_posts(n=8, gap=5.0, seed=11):
    m = Mesh("gav_mooring_posts")
    rng = np.random.default_rng(seed)
    for k in range(n):
        m.cyl("wood", (rng.uniform(-0.3, 0.3), -4.0, k * gap), 0.14, 4.0 + rng.uniform(1.2, 2.4), sides=6,
              rot=R(pitch=rng.uniform(-4, 4), roll=rng.uniform(-4, 4)))
    return m


def breakwater(L=20.0, width=7.0, seed=27):
    m = Mesh("gav_breakwater")
    rng = np.random.default_rng(seed)
    for z in np.arange(0.0, L, 1.6):
        for x in np.linspace(-width / 2, width / 2, 4):
            crest = 1.0 - (abs(x) / (width / 2)) ** 2 * 1.6
            s = rng.uniform(1.1, 2.0)
            m.rock("cliff", (x + rng.uniform(-0.4, 0.4), crest - s * 0.35, z + rng.uniform(-0.4, 0.4)),
                   (s, s * 0.7, s), rng, collide=False)
    for z in np.arange(0.8, L, 2.4):                                        # the toe, down to the shelf
        for x in (-width / 2 - 0.8, 0.0, width / 2 + 0.8):
            s = rng.uniform(1.8, 2.6)
            m.rock("cliff", (x + rng.uniform(-0.5, 0.5), -2.3, z), (s, s * 0.8, s), rng, collide=False)
    m.box("stone", (0, -1.5, L / 2), (width, 5.0, L), visible=False)       # a walkable crest at +1.0
    return m


def stair(m, x, z, dx, dz, top, width=1.2, rise=0.25, going=0.3, foot=0.0):
    """Open timber steps down from a landing edge at (x, top, z) along the
    unit direction (dx, dz) to the ground at `foot`: two diagonal stringers
    thin plank treads between them, and a handrail either side of a high one. Returns the run (m)."""
    n = max(1, int(round((top - foot) / rise)))
    rise = (top - foot) / n
    run = going * n
    sx, sz = -dz, dx                                                    # across the flight
    for k in range(1, n):                                               # the landing is the top step, the ground the last
        cx, cz = x + dx * going * (k - 0.5), z + dz * going * (k - 0.5)
        size = (going + 0.04 if dx else width, 0.05, width if dx else going + 0.04)
        m.box("plank", (cx, top - k * rise - 0.025, cz), size)
    for side in (-1, 1):
        ox, oz = sx * side * (width / 2 + 0.04), sz * side * (width / 2 + 0.04)
        m.beam("wood", (x + ox, top - 0.12, z + oz), (x + ox + dx * run, foot - 0.1, z + oz + dz * run), 0.07, 0.26,
               collide=False)
        if top - foot >= 0.8:                                           # a handrail and its newel post
            end = (x + ox + dx * run, z + oz + dz * run)
            m.box("wood", (end[0], foot + 0.4, end[1]), (0.1, 1.2, 0.1), collide=False)
            m.beam("wood", (x + ox - dx * 0.1, top + 0.95, z + oz - dz * 0.1), (end[0], foot + 0.95, end[1]), 0.07, 0.09, collide=False)
    return run


def house(name, L, W, veranda=2.5, stumps=1.0, wall_h=2.8, doors=(0.0,), win=2.6, ruin=None, seed=1):
    """Raised timber house, iron gable roof, veranda on +x. The front wall is
    a sill and a header with the louvre band between them open, so it can be
    seen into and shot through; doors are gaps in the sill. The back and end
    walls have open windows (sill 0.9 m, head 2.0 m) every `win` m or so.
    ruin="burnt": the roof gone, walls charred stubs 0.4-2 m high, the roof's
    iron sheets and rafters fallen in. ruin="shelled": the +z end blown out,
    walls there down to a metre, the roof sagging into the hole, its timber
    thrown out on the ground."""
    m = Mesh(name)
    f = stumps                                    # floor level
    x0, x1 = -W / 2, W / 2
    xv = x1 + veranda                             # veranda edge
    rng = np.random.default_rng(seed)
    p1, p2, p3 = rng.uniform(0, 6.3, 3)
    jag = lambda x, z: 0.5 + 0.3 * math.sin(1.7 * z + p1) + 0.2 * math.sin(2.9 * x + 3.1 * z + p2)   # noqa: E731
    if ruin == "burnt":
        m.cap = lambda x, z: f + 0.4 + 1.7 * jag(x, z) if x < xv - 0.3 else f + 0.2 + 2.0 * jag(x, z)   # noqa: E731
        m.swap = {"paint": "char", "wood": "char", "plank": "ash"}
    elif ruin == "shelled":
        edge = L / 2 - 0.42 * L
        m.cap = lambda x, z: (f + 0.5 + 0.9 * jag(x, z) if z > edge + 1.2 * math.sin(1.3 * x + p3) else 99.0)   # noqa: E731
        m.cut_z = edge - 1.3
    for x in np.linspace(x0 + 0.2, xv - 0.2, max(2, round((W + veranda) / 3) + 1)):
        for z in np.linspace(-L / 2 + 0.2, L / 2 - 0.2, max(2, round(L / 3) + 1)):
            m.box("wood", (x, (f - 0.2 - 1.5) / 2, z), (0.25, f - 0.2 + 1.5, 0.25))   # stumps end under the boards
    m.box("wood", (x0 + 0.2, f - 0.3, 0), (0.2, 0.25, L - 0.06))                    # bearers
    m.box("wood", (xv - 0.2, f - 0.3, 0), (0.2, 0.25, L - 0.06))
    m.box("plank", (x0 + (W + veranda) / 2, f - 0.1, 0), (W + veranda, 0.2, L))
    t = 0.15
    n = max(1, round((L - 2) / win))
    back = [(z, 1.1, 0.9, 2.0) for z in np.linspace(-L / 2 + L / (2 * n), L / 2 - L / (2 * n), n)]
    m.wall("paint", "z", x0 + t / 2, -L / 2, L / 2, f, wall_h, t, back)
    ends = [(0.0, 1.1, 0.9, 2.0)] if W >= 5 else []
    for z in (-L / 2 + t / 2, L / 2 - t / 2):
        m.wall("paint", "x", z, x0, x1, f, wall_h, t, ends)
        for x in (x0 + t / 2, x1 - t / 2):                                       # corner boards, over the two walls' ends
            m.box("wood", (x, f + wall_h / 2, z), (t + 0.06, wall_h - 0.02, t + 0.06), collide=False)
    # front: header, sill with door gaps, louvre posts
    head = wall_h - 2.1                           # from the jambs' tops to the eave: the small houses' 2.5 m walls end under their roof
    m.box("paint", (x1 - t / 2, f + wall_h - head / 2, 0), (t, head, L))
    cuts = sorted([-L / 2] + [d for z in doors for d in (z - 0.6, z + 0.6)] + [L / 2])
    for a, b in zip(cuts[::2], cuts[1::2]):
        m.box("paint", (x1 - t / 2, f + 0.5, (a + b) / 2), (t, 1.0, b - a))
    for a, b in zip(cuts[::2], cuts[1::2]):                                  # louvre sill, door to door
        a, b = max(a, -L / 2 + 0.03), min(b, L / 2 - 0.03)
        m.box("wood", (x1 - t / 2, f + 1.03, (a + b) / 2), (t + 0.1, 0.06, b - a), collide=False)
    in_door = lambda z, gap: any(abs(z - d) < gap for d in doors)            # noqa: E731
    for z in np.linspace(-L / 2 + 0.1, L / 2 - 0.1, max(2, round(L / 3) + 1)):
        if not in_door(z, 0.7):
            m.box("wood", (x1 - t / 2, f + 1.55, z), (0.12, 1.1, 0.12), collide=False)
    for d in doors:                                                          # door jambs
        for z in (d - 0.6, d + 0.6):
            m.box("wood", (x1 - t / 2, f + 1.04, z), (t + 0.1, 2.1, 0.1))
    if veranda:
        posts = sorted(set([round(z, 2) for z in np.linspace(-L / 2 + 0.1, L / 2 - 0.1, max(2, round(L / 3) + 1))
                            if not any(abs(z - d) < 1.0 for d in doors)]          # none in a stair's way
                           + [round(d, 2) for z in doors for d in (z - 0.7, z + 0.7)]))
        for z in posts:
            m.box("wood", (xv - 0.1, f + wall_h / 2, z), (0.15, wall_h, 0.15))
        m.box("wood", (xv - 0.1, f + wall_h - 0.12, 0), (0.18, 0.24, L))           # top plate under the eave
        rails = sorted([-L / 2 + 0.1] + [d for z in doors for d in (z - 0.7, z + 0.7)] + [L / 2 - 0.1])
        for a, b in zip(rails[::2], rails[1::2]):
            for y, hgt in ((0.95, 0.09), (0.5, 0.07)):                           # top and mid rails, post to post
                m.box("wood", (xv - 0.1, f + y, (a + b) / 2), (0.07, hgt, b - a))
        for z in (-L / 2 + 0.1, L / 2 - 0.1):                                     # end rails, post to wall
            m.box("wood", (x1 + veranda / 2, f + 0.95, z), (veranda, 0.09, 0.07))
    steps = int(round(f / 0.25))
    for z in doors:
        stair(m, xv, z, 1.0, 0.0, f)
    if ruin == "shelled":                         # the roof torn off short of the hole
        m.cap = None
        m.gable("iron", x0 - 0.1, xv, -L / 2, edge - 1.4, f + wall_h, end_mat="paint", open_z1=True)
    else:
        m.gable("iron", x0 - 0.1, xv, -L / 2, L / 2, f + wall_h, end_mat="paint")
    m.cap, m.swap, m.cut_z = None, {}, None
    if ruin == "burnt":                           # the roof fallen in: sheets and rafters on the boards
        for k in range(max(2, round(L / 4))):
            z = rng.uniform(-L / 2 + 1, L / 2 - 1)
            m.box("rust", (rng.uniform(x0 + 1, x1 - 1), f + 0.25, z), (2.4, 0.03, 0.9),
                  rot=R(rng.uniform(0, 180), rng.uniform(-12, 12), rng.uniform(-14, 14)), collide=False)
            a = (rng.uniform(x0 + 0.3, x1), f + rng.uniform(0.0, 1.2), z + rng.uniform(-1, 1))
            m.beam("char", a, (a[0] + rng.uniform(-2.5, 2.5), f, a[2] + rng.uniform(-2, 2)), 0.12, 0.16, collide=False)
    elif ruin == "shelled":                       # its end thrown out across the ground
        for k in range(round(W * 1.5)):
            x, z = rng.uniform(x0 - 1, xv + 1), L / 2 + rng.uniform(0.3, 4.0)
            m.box("plank" if k % 3 else "paint", (x, 0.08, z), (rng.uniform(1.0, 2.8), 0.06, rng.uniform(0.15, 0.4)),
                  rot=R(rng.uniform(0, 180), rng.uniform(-8, 8), rng.uniform(-8, 8)), collide=False)
        for k in range(3):
            m.box("iron", (rng.uniform(x0, xv), 0.3, L / 2 + rng.uniform(1, 3.5)), (2.4, 0.03, 0.9),
                  rot=R(rng.uniform(0, 180), rng.uniform(-25, 25), rng.uniform(-20, 20)), collide=False)
    m.pad(x0 - 1.0, xv + 0.3 * steps + 1.0, -L / 2 - 1.0, L / 2 + (4.0 if ruin == "shelled" else 1.0), 0.0)
    return m


def hip_house(name="gav_house_square", S=14.0, veranda=2.5, stumps=1.0, wall_h=3.0, pitch=21.0):
    """The big square house by the slips (the 1942 photos "No jungle here" and "Cemetery on Gavutu"): as wide as
    it is long, raised on stumps, a veranda all round, and one pyramid roof of iron over house and veranda, a
    finial at its point. Doors front and back (+x, -x) with steps down, windows in every wall."""
    m = Mesh(name)
    f, h0 = stumps, S / 2
    e = h0 + veranda                                    # the veranda's edge
    for x in np.linspace(-e + 0.2, e - 0.2, round(2 * e / 3) + 1):
        for z in np.linspace(-e + 0.2, e - 0.2, round(2 * e / 3) + 1):
            m.box("wood", (x, (f - 0.2 - 1.5) / 2, z), (0.25, f - 0.2 + 1.5, 0.25))
    for x in (-e + 0.2, e - 0.2):
        m.box("wood", (x, f - 0.3, 0), (0.2, 0.25, 2 * e - 0.06))
    m.box("plank", (0, f - 0.1, 0), (2 * e, 0.2, 2 * e))
    t, tan = 0.15, math.tan(math.radians(pitch))
    under = lambda d: f + wall_h + (e - d) * tan        # noqa: E731  (the roof's underside, d metres off the middle)
    high = under(h0) - f + 0.06                         # the walls run up into it
    wins = [(c, 1.2, 0.9, 2.1) for c in (-3.6, 3.6)]
    doors = [(0.0, 1.3, 0.0, 2.3)]
    m.wall("paint", "z", h0 - t / 2, -h0, h0, f, high, t, wins + doors)           # front (+x)
    m.wall("paint", "z", -h0 + t / 2, -h0, h0, f, high, t, wins + doors)          # back
    for z in (-h0 + t / 2, h0 - t / 2):
        m.wall("paint", "x", z, -h0, h0, f, high, t, [(c, 1.2, 0.9, 2.1) for c in (-3.6, 0.0, 3.6)])
        for x in (-h0 + t / 2, h0 - t / 2):                                       # corner boards
            m.box("wood", (x, f + high / 2, z), (t + 0.06, high - 0.06, t + 0.06), collide=False)
    g, line = 0.75, e - 0.1                             # half the gap for the steps; the posts' line
    along = [float(v) for v in np.linspace(-line, line, round(2 * e / 3) + 1)]
    posts = {(x, z) for x in (-line, line) for z in [v for v in along if abs(v) > 1.0] + [-g, g]} | {(x, z) for x in along for z in (-line, line)}
    for x, z in sorted(posts):
        m.box("wood", (x, f + wall_h / 2, z), (0.15, wall_h, 0.15))
    for x in (-line, line):                             # plates and rails, post to post
        m.box("wood", (x, f + wall_h - 0.12, 0), (0.18, 0.24, 2 * line - 0.18))
        m.box("wood", (0, f + wall_h - 0.12, x), (2 * line + 0.18, 0.24, 0.18))
        for y, hgt in ((0.95, 0.09), (0.5, 0.07)):
            m.box("wood", (0, f + y, x), (2 * line, hgt, 0.07))
            for a, b in ((-line, -g), (g, line)):       # front and back, a gap for the steps
                m.box("wood", (x, f + y, (a + b) / 2), (0.07, hgt, b - a))
    for sgn in (1, -1):
        stair(m, sgn * e, 0.0, sgn * 1.0, 0.0, f)
    # the roof: four solid faces to one point, each in lapped courses of sheet iron, half a metre past the veranda
    r, thick = e + 0.5, 0.14
    ring = [r, *(r * k / 4 for k in (3, 2, 1)), 0.05]
    for a in (0.0, 90.0, 180.0, 270.0):
        q = R(a)
        for d0, d1 in zip(ring, ring[1:]):
            pts = [q @ np.array([sx * d, under(d) + up, d]) for d, lap in ((d0, 0.04), (d1, 0.0)) for up in (0.0, thick + lap) for sx in (-1, 1)]
            # 0, 1 low and 2, 3 high on the outer edge; 4, 5 low and 6, 7 high on the inner
            m.tris("iron", pts, [(2, 3, 7), (2, 7, 6), (0, 4, 5), (0, 5, 1), (0, 1, 3), (0, 3, 2)])
        for x in np.arange(-r + 1.0, r - 0.5, 1.5):     # rafters under it, out to the eave
            d1 = max(abs(x), 0.3)
            m.beam("wood", q @ np.array([x, under(r - 0.05) - 0.07, r - 0.05]), q @ np.array([x, under(d1) - 0.07, d1]), 0.08, 0.14, collide=False)
        m.beam("wood", q @ np.array([r - 0.05, under(r - 0.05) - 0.09, r - 0.05]), q @ np.array([0.0, under(0.0) - 0.09, 0.0]), 0.12, 0.18,
               collide=False)                           # the hip's beam below, its iron cap above
        m.beam("rust", q @ np.array([r, under(r) + thick + 0.04, r]), q @ np.array([0.0, under(0.0) + thick + 0.04, 0.0]), 0.34, 0.05, collide=False)
        m.box("wood", q @ np.array([0.0, under(r) + 0.02, r + 0.02]), (2 * r + (0.0 if a % 180 else 0.08), 0.26, 0.04), R(a), collide=False)     # fascia
    for z in np.linspace(-h0 + 1.0, h0 - 1.0, 8):       # ceiling joists, wall to wall, and the king post they carry
        m.box("wood", (0, f + wall_h + 0.1, z), (2 * h0 - t, 0.2, 0.1), collide=False)
    m.box("wood", (0, f + wall_h + 0.28, 0), (0.2, 0.16, 2 * h0 - t), collide=False)
    m.box("wood", (0, (f + wall_h + under(0.0)) / 2 + 0.15, 0), (0.18, under(0.0) - f - wall_h - 0.3, 0.18), collide=False)
    m.box("steel", (0, under(0.0) + 0.5, 0), (0.12, 0.8, 0.12), collide=False)    # finial
    m.pad(-e - 1.5, e + 1.5 + 0.3 * round(f / 0.25), -e - 1.5, e + 1.5, 0.0)
    return m


def workshop(name="gav_workshop", L=20.0, W=12.0, wall_h=4.5, door=10.0):
    """Corrugated iron shed on a slab, a wide door in the +z end, a band of
    high windows down both sides. The door is 10 m (2026-12-21): the bots' car
    map widens every wall by 4 m and the tank map by 3 (nav-map.js
    brushOffsets), so a 6 m door was shut to them and no bot drove out."""
    m = Mesh(name)
    # The slab draws only: the ground is padded up to 1 cm under its top and is the floor, so a vehicle's wheels and
    # its hull meet the same surface (on the slab's own top the wheels sank 15 cm to the ground and the hull bounced).
    m.box("concrete", (0, -0.4, 0), (W + 0.6, 1.1, L + 0.6), collide=False)
    t = 0.12
    n = round(L / 4)
    side = [(z, 2.0, 2.2, 3.3) for z in np.linspace(-L / 2 + L / (2 * n), L / 2 - L / (2 * n), n)]
    for x in (-W / 2, W / 2):
        m.wall("iron", "z", x, -L / 2, L / 2, 0.15, wall_h, t, side, trim="steel")
    m.wall("iron", "x", -L / 2, -W / 2, W / 2, 0.15, wall_h, t, [(0.0, 1.6, 2.2, 3.3)], trim="steel")
    m.wall("iron", "x", L / 2, -W / 2, W / 2, 0.15, wall_h, t, [(0.0, door, 0.0, 4.0)], trim="steel")
    for z in np.linspace(-L / 2, L / 2, round(L / 4) + 1):
        for x in (-W / 2, W / 2):
            m.box("steel", (x, 0.13 + wall_h / 2, z), (0.2, wall_h, 0.2), collide=False)
    m.box("wood", (-W / 2 + 0.6, 0.6, -L / 4), (0.9, 0.9, L / 3))        # benches
    m.box("wood", (W / 2 - 0.6, 0.6, -L / 6), (0.9, 0.9, L / 4))
    for k in range(3):                                                     # roof trusses
        z = -L / 2 + L * (k + 1) / 4
        m.beam("steel", (-W / 2, 0.15 + wall_h, z), (W / 2, 0.15 + wall_h, z), 0.15, 0.2, collide=False)
    m.gable("iron", -W / 2, W / 2, -L / 2, L / 2, 0.15 + wall_h, pitch_deg=15, end_mat="iron", end_t=t)
    m.pad(-W / 2 - 1.5, W / 2 + 1.5, -L / 2 - 1.5, L / 2 + 3.0, 0.14)
    return m


def power_station():
    m = workshop("gav_power_station", L=12.0, W=9.0, wall_h=4.0, door=3.0)
    m.cyl("rust", (2.5, 0.15, -3.5), 0.45, 13.0, sides=8, caps=False)       # stack through the roof
    m.box("steel", (-1.5, 1.0, -2.0), (2.2, 1.7, 4.5))                       # generator sets
    m.box("steel", (-1.5, 1.0, 3.0), (2.2, 1.7, 3.5))
    m.cyl("rust", (6.5, 1.2, -3.0), 1.2, 1.0, sides=8, rot=R(roll=90))   # day tank on its side
    m.box("concrete", (6.5, 0.0, -2.5), (2.8, 0.6, 1.4))
    m.pad(4.5, 8.5, -5.0, 0.0, 0.0)
    return m


def fuel_tank():
    m = Mesh("gav_fuel_tank")
    m.cyl("concrete", (0, -1.0, 0), 5.5, 1.3, sides=16)
    m.cyl("iron", (0, 0.3, 0), 5.0, 7.0, sides=16)
    m.cyl("iron", (0, 7.3, 0), 5.0, 1.2, r1=0.6, sides=16)
    for x in (-0.3, 0.3):                                                  # the ladder, climbable
        m.box("steel", (x, 4.0, 5.25), (0.06, 7.6, 0.06), collide=False)
    for y in np.arange(0.6, 7.6, 0.3):
        m.box("steel", (0, y, 5.25), (0.6, 0.04, 0.04), collide=False)
    m.ladders.append(((0.0, 3.95, 5.25), 7.3, 0.6, 0.0))
    for a in np.linspace(0, 2 * math.pi, 13)[:-1]:                         # roof handrail round the ladder head
        if math.cos(a) < 0.3:
            continue
        p = np.array([4.6 * math.sin(a), 0.0, 4.6 * math.cos(a)])
        m.box("steel", p + [0, 7.85, 0], (0.05, 0.9, 0.05), collide=False)
    m.cyl("steel", (0, 0.6, 5.0), 0.2, 3.0, sides=6, rot=R(pitch=90))      # outlet pipe
    m.pad(-6.5, 6.5, -6.5, 8.0, 0.0)
    return m


def reservoir():
    m = Mesh("gav_reservoir")
    L, W, H, t = 15.0, 10.0, 3.0, 0.4
    for x in (-W / 2 + t / 2, W / 2 - t / 2):
        m.box("concrete", (x, H / 2 - 0.75, 0), (t, H + 1.5, L))
    for z in (-L / 2 + t / 2, L / 2 - t / 2):
        m.box("concrete", (0, H / 2 - 0.75, z), (W, H + 1.5, t))
    m.box("concrete", (0, H - 0.75 + 0.15, 0), (W + 0.3, 0.3, L + 0.3))
    m.box("concrete", (2.0, H - 0.4, 4.0), (1.2, 0.4, 1.2))                # hatch
    for z in (-4.0, 0.0):
        m.cyl("steel", (-3.0, H - 0.6, z), 0.15, 0.9, sides=6)              # vents
    for z in (-0.25, 0.25):                                                 # ladder up the +x side
        m.box("steel", (W / 2 + 0.25, 1.6, z + 2.0), (0.05, 3.2, 0.05), collide=False)
    for y in np.arange(0.3, 3.1, 0.3):
        m.box("steel", (W / 2 + 0.25, y, 2.0), (0.04, 0.04, 0.5), collide=False)
    m.ladders.append(((W / 2 + 0.25, 1.6, 2.0), 3.2, 0.5, 90.0))
    m.pad(-W / 2 - 2, W / 2 + 3, -L / 2 - 2, L / 2 + 2, 0.0)
    return m


def seaplane_ramp():
    m = Mesh("gav_seaplane_ramp")
    m.swap = {"concrete": "seawall"}
    top, bottom, run, width = 1.0, -3.2, 30.0, 9.0
    L = math.hypot(run, top - bottom)
    pitch = math.degrees(math.atan2(top - bottom, run))
    m.box("concrete", (0, (top + bottom) / 2 - 0.25, run / 2), (width, 0.5, L), R(pitch=pitch))
    for x in (-width / 2 - 0.2, width / 2 + 0.2):
        m.box("concrete", (x, (top + bottom) / 2 - 0.1, run / 2), (0.4, 0.8, L), R(pitch=pitch))
    m.box("concrete", (0, top - 1.5, -5.0), (width + 2, 3.0, 10.0))         # apron, into the bank
    for x in (-3.0, 3.0):                                                   # timber runners
        m.box("wood", (x, (top + bottom) / 2 + 0.05, run / 2), (0.3, 0.12, L - 1), R(pitch=pitch), collide=False)
    m.box("steel", (0, top + 0.5, -7.0), (1.6, 1.0, 1.0))                   # winch
    m.cyl("steel", (-width / 2 - 1.0, top, -1.0), 0.25, 0.6, sides=8)       # bollards
    m.cyl("steel", (width / 2 + 1.0, top, -1.0), 0.25, 0.6, sides=8)
    m.pad(-width / 2 - 1.5, width / 2 + 1.5, -10.5, 0.0, top - 0.08, blend=6.0)
    m.pad(-width / 2 - 0.8, width / 2 + 0.8, 0.0, run, top - 0.7, bottom - 0.7, mode="cut", blend=3.0)
    return m


def lever_wharf(L=54.0, W=14.0, seed=21):
    """The concrete wharf as it lies today (the owner's drone photo, 2026-12-19) and was built: one broad slab along
    the headland's sea face, local z 0..L from the basin's seawall, x -W/2..W/2 (its inner edge, +W/2, a wall the ground is filled to; the sea off -W/2), deck
    1.2 m over the sea on concrete piers; its outer end broken off, a piece fallen and tilted into the water past a
    gap, and the corner beyond crumbled. A derrick on the slab's sea edge."""
    m = Mesh("gav_wharf")
    m.swap = {"concrete": "seawall"}
    rng = np.random.default_rng(seed)
    deck, th = 1.2, 0.6
    m.box("concrete", (0, deck - th / 2, L / 2), (W, th, L))
    for x in (-W / 2 + 0.2, W / 2 - 0.2):                                   # edge beams
        m.box("concrete", (x, deck - 0.95, L / 2), (0.4, 0.8, L))
    m.box("concrete", (0, deck - 0.95, L - 0.2), (W, 0.8, 0.4))
    for x in np.arange(-W / 2 + 1.5, W / 2, 5.0):                           # piers
        for z in np.arange(2.0, L, 6.0):
            m.box("concrete", (x, (deck - th - 6.0) / 2, z), (0.7, 6.0 + deck - th, 0.7))
    for z in np.arange(4.0, L, 9.0):                                        # bollards and fenders on the sea edge
        m.cyl("steel", (-W / 2 + 0.6, deck, z), 0.22, 0.5, sides=8)
        m.box("wood", (-W / 2 - 0.15, deck - 1.4, z + 2.0), (0.3, 3.0, 0.3), collide=False)
    m.box("concrete", (W / 2 - 0.2, -2.2, L / 2), (0.4, 5.6, L))              # the wall the headland is filled against
    for z in (10.0, 28.0, 46.0):                                            # up out of the sea, between fender and bollard
        m.sea_ladder(-W / 2, deck, z, -90.0)
    m.sea_ladder(W / 2, deck, 51.0, 90.0)                                   # and on the inner side, past the fill
    # the broken end: a gap of open water, then the fallen piece, tipped toward the sea and half under it
    m.box("concrete", (1.0, deck - 1.0, L + 6.5), (W - 4.0, th, 9.0), rot=R(4.0, 5.0, -7.0))
    m.box("concrete", (-W / 2 + 3.0, deck - 1.9, L + 13.0), (5.0, th, 4.0), rot=R(-10.0, -9.0, 6.0))
    for k in range(14):                                                     # rubble off the broken edges
        z = L + rng.uniform(-0.5, 15.0)
        m.rock("concrete", (rng.uniform(-W / 2, W / 2), rng.uniform(-1.2, 0.1), z),
               (rng.uniform(0.6, 1.4), rng.uniform(0.3, 0.6), rng.uniform(0.6, 1.4)), rng, n=8, collide=False)
    # derrick on the sea edge, two thirds out
    dx, dz = -W / 2 + 2.0, L * 0.62
    m.box("concrete", (dx, deck + 0.4, dz), (2.5, 0.8, 2.5))
    m.beam("steel", (dx, deck + 0.8, dz), (dx, deck + 11.0, dz), 0.35)
    m.beam("steel", (dx, deck + 1.2, dz), (dx - 4.5, deck + 9.0, dz + 0.5), 0.25)
    m.beam("rope", (dx, deck + 11.0, dz), (dx - 4.5, deck + 9.0, dz + 0.5), 0.04, collide=False)
    m.beam("rope", (dx - 4.5, deck + 9.0, dz + 0.5), (dx - 4.5, deck + 4.0, dz + 0.5), 0.04, collide=False)
    for ox, oz in ((-1.1, -1.1), (-1.1, 1.1), (1.1, 0)):
        m.beam("rope", (dx, deck + 11.0, dz), (dx + ox, deck + 0.8, dz + oz), 0.03, collide=False)
    m.pad(-W / 2 + 0.5, W / 2 - 3.0, 0.5, L + 16.0, -3.0, mode="cut", blend=3.0)
    return m


def foundation(S=4.6, wall=0.35, hgt=0.8):
    """A square concrete foundation, its house long gone: a slab and a low ring wall, standing in the shallows
    by the breakwater (the drone photo's three)."""
    m = Mesh("gav_foundation")
    m.swap = {"concrete": "seawall"}
    m.box("concrete", (0, -0.9, 0), (S - 0.1, 2.3, S - 0.1))
    for k in (-1, 1):
        m.box("concrete", (k * (S / 2 - wall / 2), hgt / 2, 0), (wall, hgt, S))
        m.box("concrete", (0, hgt / 2, k * (S / 2 - wall / 2)), (S - 2 * wall, hgt, wall))
    m.pad(-S / 2, S / 2, -S / 2, S / 2, -1.2, mode="fill", blend=5.0)
    return m


def quay(name="gav_quay", L=4.0, bollard=False, deck=1.2):
    """One module of the quay: a concrete wall face along local x (0..L), the
    sea on +z, its deck slab reaching 10 m back. Laid end to end along a
    polyline (structures.py QUAYS); a short last module is scaled in x."""
    m = Mesh(name)
    m.box("concrete", (L / 2, (deck - 5.0) / 2 - 0.1, -0.45), (L, deck + 4.8, 0.9))     # the wall, -5 to the deck
    m.box("concrete", (L / 2, deck + 0.08, -0.35), (L, 0.16, 0.9))                       # coping
    m.box("concrete", (L / 2, deck - 0.15, -5.4), (L, 0.3, 9.2))                         # deck slab
    m.box("concrete", (L / 2, deck - 0.9, -9.9), (L, 1.5, 0.2))                          # its back skirt
    if bollard:
        m.cyl("steel", (L / 2, deck + 0.16, -0.6), 0.22, 0.5, sides=8)
        m.box("wood", (L / 2, deck - 1.4, 0.15), (0.3, 3.0, 0.3), collide=False)         # fender
    m.pad(0.0, L, -10.0, -2.5, deck - 0.1, blend=6.0)                                     # fill behind, under the slab
    m.pad(0.0, L, 0.5, 4.0, -2.5, mode="cut", blend=2.5)                                  # the berth in front
    return m


def quay_corner(deck=1.2):
    """The outside corner of two quay runs: a square pier over the wedge."""
    m = Mesh("gav_quay_corner")
    m.box("concrete", (0, (deck - 5.0) / 2 - 0.1, 0), (1.8, deck + 4.8, 1.8))
    m.box("concrete", (0, deck + 0.08, 0), (2.0, 0.16, 2.0))
    m.cyl("steel", (0, deck + 0.16, 0), 0.26, 0.55, sides=8)
    return m


def causeway(name="gav_causeway", L=20.0, deck=1.3):
    """The ground stamp of one 20 m section of the Gavutu-Tanambogo causeway along +z, coral fill 8 m wide on top:
    the bake dresses its sides in stone (`causeway_stones`). Its one small marker stone is never placed."""
    m = Mesh(name)
    m.box("stone", (0, 0, L / 2), (0.2, 0.2, 0.2), collide=False)
    m.pad(-4.0, 4.0, 0.0, L, deck - 0.03, blend=3.5)
    return m


def causeway_bridge(L=20.0, width=5.0, deck=1.3, seed=23):
    """The causeway's bridge, after the close photograph taken on it: concrete abutments and piers, timber stringers,
    and wide loose planks across them, posts and a slack cable either side. The planks are drawn only: a body or a
    wheel meets one flat deck."""
    m = Mesh("gav_causeway_bridge")
    m.swap = {"concrete": "seawall"}
    rng = np.random.default_rng(seed)
    for z in (1.3, L - 1.3):
        m.box("concrete", (0, (deck - 0.45 - 5.0) / 2, z), (width + 1.0, deck - 0.45 + 5.0, 2.6))
    for z in (7.2, 12.8):
        m.box("concrete", (0, (deck - 0.75 - 5.0) / 2, z), (width - 0.6, deck - 0.75 + 5.0, 0.9))
        m.box("concrete", (0, deck - 0.6, z), (width + 0.3, 0.3, 1.3))              # its cap
    for x in (-1.9, -0.65, 0.65, 1.9):
        m.box("wood", (x, deck - 0.26, L / 2), (0.28, 0.38, L))
    z = 0.15
    while z < L - 0.1:                                                               # no two planks lie alike
        w = rng.uniform(0.24, 0.36)
        m.box("deck", (rng.uniform(-0.12, 0.12), deck - 0.04 + rng.uniform(-0.012, 0.012), z), (width + rng.uniform(-0.3, 0.35), 0.07, w),
              R(rng.uniform(-1.6, 1.6)), collide=False)
        z += w + rng.uniform(0.015, 0.05)
    m.box("deck", (0, deck - 0.1, L / 2), (width, 0.2, L), visible=False)
    for side in (-1, 1):
        zs = [0.6, 7.2, 12.8, L - 0.6]
        for z in zs:
            m.box("wood", (side * (width / 2 + 0.32), deck + 0.1, z), (0.16, 2.0, 0.16))
        for a, b in zip(zs, zs[1:]):
            x, mid = side * (width / 2 + 0.32), (a + b) / 2
            m.beam("rope", (x, deck + 0.95, a), (x, deck + 0.72, mid), 0.05, collide=False)
            m.beam("rope", (x, deck + 0.72, mid), (x, deck + 0.95, b), 0.05, collide=False)
    return m


def jetty(name="gav_jetty", L=20.0, width=3.5, deck=1.0, broken=False, abutment=True, seed=3):
    """A timber deck on pile pairs, L long along +z: the timber jetties, and a
    span of one (no abutment). `broken` drops its middle into the sea."""
    m = Mesh(name)
    rng = np.random.default_rng(seed)
    spans = [(0.0, L)] if not broken else [(0.0, 7.0), (13.0, L)]
    for a, b in spans:
        sag = broken and (a == 0.0)
        end = b if sag else a
        for x in (-width / 2 + 0.3, width / 2 - 0.3):
            if broken:
                hi, lo = (deck - 0.3, deck - 1.6)
                p0, p1 = ((x, hi, a), (x, lo, b)) if sag else ((x, lo, a), (x, hi, b))
                m.beam("wood", p0, p1, 0.25, 0.3)
            else:
                m.box("wood", (x, deck - 0.27, (a + b) / 2), (0.25, 0.3, b - a))
        if broken:
            y0, y1 = (deck - 0.06, deck - 1.4) if sag else (deck - 1.4, deck - 0.06)
            m.beam("deck", (0, y0, a), (0, y1, b), width, 0.12)
        else:
            m.box("deck", (0, deck - 0.06, (a + b) / 2), (width, 0.12, b - a))
        for z in np.arange(a + 1.0, b, 4.0):
            if broken and end - 1.5 < z < end + 1.5:
                continue
            for x in (-width / 2 + 0.25, width / 2 - 0.25):
                m.cyl("wood", (x, -5.0, z), 0.16, 5.0 + deck - 0.42, sides=6)
                m.beam("wood", (x, deck - 0.45, z), (-x, deck - 0.45, z), 0.15, 0.2, collide=False)   # cap
    if not broken:
        for x in (-width / 2 + 0.05, width / 2 - 0.05):                     # a rail along each side
            for z in np.arange(0.0, L + 0.1, 4.0):
                m.box("wood", (x, deck + 0.5, z), (0.1, 1.0, 0.1), collide=False)
            m.box("wood", (x, deck + 0.95, L / 2), (0.08, 0.08, L))
    if broken:
        for z, lean in ((9.0, 18.0), (11.0, -24.0)):                     # piles left standing, askew
            for x in (-width / 2 + 0.25, width / 2 - 0.25):
                m.cyl("wood", (x, -5.0, z), 0.16, 5.6, sides=6, rot=R(pitch=lean + rng.uniform(-5, 5)))
    if abutment:                                                         # timber crib on the beach end
        m.sea_ladder(0.0, deck, L, 0.0)
        m.box("wood", (0, (deck - 0.12 - 1.5) / 2, -1.5), (width + 0.4, deck - 0.12 + 1.5, 3.0))
        m.pad(-width / 2 - 1, width / 2 + 1, -5.0, -0.5, deck - 0.2, blend=4.0)
    # water under it from the shore end out to 2 m deep: no sand bank glowing up through the shallows (owner, 2026-12-19)
    m.pad(-width / 2 - 0.5, width / 2 + 0.5, 0.5, L, deck - 1.4, deck - 3.2, mode="cut", blend=2.0)
    return m


def stilt_hut():
    m = Mesh("gav_stilt_hut")
    m.box("deck", (0, 1.4, 6.0), (1.4, 0.12, 12.0))                          # walkway from the shore
    for z in np.arange(1.0, 12.0, 3.0):
        for x in (-0.6, 0.6):
            m.cyl("wood", (x, -4.0, z), 0.12, 5.35, sides=6)
    for x in (-0.66, 0.66):                                                   # handrail
        m.box("wood", (x, 2.35, 6.0), (0.06, 0.06, 12.0), collide=False)
        for z in np.arange(0.0, 12.1, 3.0):
            m.box("wood", (x, 1.9, z), (0.07, 0.9, 0.07), collide=False)
    stair(m, 0.0, 0.0, 0.0, -1.0, 1.46, foot=0.3)                          # steps down to the beach
    c, s, floor = 14.5, 5.0, 1.8
    m.box("plank", (0, floor - 0.08, c), (s, 0.16, s))
    for x in (-s / 2 + 0.2, 0, s / 2 - 0.2):
        for z in (c - s / 2 + 0.2, c, c + s / 2 - 0.2):
            m.cyl("wood", (x, -4.0, z), 0.14, 4.0 + floor - 0.16, sides=6)
    for x in (-s / 2 + 0.1, s / 2 - 0.1):
        for z in (c - s / 2 + 0.1, c + s / 2 - 0.1):
            m.box("wood", (x, floor + 1.25, z), (0.14, 2.5, 0.14))
    for x in (-s / 2 + 0.1, s / 2 - 0.1):
        m.box("wood", (x, floor + 0.9, c), (0.06, 0.08, s))
        m.box("wood", (x, floor + 2.45, c), (0.12, 0.12, s))                  # wall plates
    m.box("wood", (0, floor + 0.9, c + s / 2 - 0.1), (s, 0.08, 0.06))
    for z in (c - s / 2 + 0.1, c + s / 2 - 0.1):
        m.box("wood", (0, floor + 2.45, z), (s, 0.12, 0.12))
    e, r, apex = floor + 2.5, s / 2 + 0.6, floor + 4.6                        # pyramid roof, a solid
    pts = [(-r, e, c - r), (r, e, c - r), (r, e, c + r), (-r, e, c + r), (0, apex, c)]
    m.tris("thatch", pts, [(0, 4, 1), (1, 4, 2), (2, 4, 3), (3, 4, 0), (0, 1, 2), (0, 2, 3)])
    m.pad(-1.5, 1.5, -2.5, 0.5, 0.3, blend=4.0)
    m.pad(-1.5, 1.5, 0.5, 18.0, 0.6, mode="cut", blend=3.0)
    return m


def boathouse():
    m = Mesh("gav_boathouse")
    m.swap = {"plank": "deck"}
    L, W, floor, H = 14.0, 8.0, 1.0, 4.0
    for x in (-W / 2 + 0.6, W / 2 - 0.6):                                     # side walkways
        m.box("plank", (x, floor - 0.06, L / 2), (1.2, 0.12, L))
        for z in np.arange(0.5, L, 3.5):
            m.cyl("wood", (x, -4.5, z), 0.15, 4.5 + floor - 0.12, sides=6)
    m.box("plank", (0, floor - 0.06, 0.6), (W, 0.12, 1.2))
    t = 0.12
    for x in (-W / 2, W / 2):
        m.wall("iron", "z", x, 0.0, L, floor, H, t, [(L / 2, 3.0, 1.2, 2.3)], trim="steel")
    m.wall("iron", "x", 0.0, -W / 2, W / 2, floor, H, t, [(0.0, 2.6, 0.0, 2.2)], trim="steel")
    m.box("iron", (0, floor + H - 0.5, L), (W, 1.0, t))                       # seaward lintel
    m.gable("iron", -W / 2, W / 2, 0.0, L, floor + H, pitch_deg=20, end_mat="iron", end_t=t)
    m.box("wood", (0, 0.0, -1.5), (W, 2.0, 3.0))                              # crib on the shore end
    m.sea_ladder(-W / 2 + 1.2, floor, 9.0, 90.0)                              # out of the boat slip onto the west walkway
    m.box("wood", (-W / 2 + 1.1, (floor - 1.8) / 2, 9.0), (0.2, floor + 1.8, 1.4))   # its fender: a swimmer stops at it, not under the boards
    m.pad(-W / 2 - 1, W / 2 + 1, -4.0, 0.0, 0.9, blend=4.0)
    m.pad(-W / 2 + 1.2, W / 2 - 1.2, 1.0, L + 4.0, -1.2, mode="cut", blend=2.0)
    return m


def iron_debris(seed=5):
    m = Mesh("gav_iron_debris")
    rng = np.random.default_rng(seed)
    for k in range(7):
        x, z = rng.uniform(-5, 5), rng.uniform(-5, 5)
        yaw = rng.uniform(0, 360)
        bend = rng.uniform(10, 50)
        m.box("iron", (x, 0.06, z), (0.9, 0.06, 1.2), R(yaw, roll=rng.uniform(-6, 6)), collide=False)
        off = R(yaw) @ np.array([0, 0.3 * math.sin(math.radians(bend)), 1.1])
        m.box("rust", (x + off[0], 0.06 + off[1], z + off[2]), (0.9, 0.06, 1.2), R(yaw, pitch=-bend), collide=False)
    for k in range(4):
        m.beam("wood", (rng.uniform(-5, 5), 0.1, rng.uniform(-5, 5)), (rng.uniform(-5, 5), 0.1, rng.uniform(-5, 5)),
               0.15, 0.1, collide=False)
    for k in range(3):
        m.drum((rng.uniform(-4, 4), 0.3, rng.uniform(-4, 4)),
              rot=R(yaw=rng.uniform(0, 180), roll=90), collide=False)
    m.pad(-6, 6, -6, 6, 0.0, blend=4.0)
    return m


def wireless_hut():
    m = house("gav_wireless_hut", L=5.0, W=4.0, veranda=0.0, stumps=0.6, wall_h=2.5, doors=(0.0,))
    mast = np.array([6.0, 0.0, 0.0])
    m.box("concrete", mast + [0, -0.3, 0], (1.0, 0.8, 1.0))
    m.cyl("steel", mast, 0.18, 20.0, sides=6, r1=0.08)
    m.box("steel", mast + [0, 19.2, 0], (0.06, 0.06, 2.4), collide=False)
    for a in (0, 120, 240):                                                 # stays, to anchors set in the ground
        g = mast + 8.0 * np.array([math.cos(math.radians(a)), 0, math.sin(math.radians(a))])
        m.beam("rope", mast + [0, 17.0, 0], g + [0, 0.35, 0], 0.03, collide=False)
        m.box("concrete", g + [0, -0.6, 0], (0.6, 1.9, 0.6), collide=False)
    m.box("wood", (1.0, 3.3, 0.0), (0.1, 0.9, 0.1), collide=False)          # lead-in post on the roof
    m.beam("rope", mast + [0, 18.5, 0], (1.0, 3.7, 0.0), 0.03, collide=False)
    m.pad(-3.0, 15.0, -8.5, 8.5, 0.0, blend=6.0)
    return m


def shade(m, outer, y, r_low, r_high, h, sides=12, at=(0.0, 0.0, 0.0)):
    """An enamelled lampshade open below: `outer` on its outside, white enamel inside, its rim at y."""
    for mat, flip, rr in ((outer, False, 1.0), ("enamel", True, 0.97)):
        pts, nrm, tris = [], [], []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            c, s_ = math.cos(a), math.sin(a)
            n = np.array([c * h, r_low - r_high, s_ * h])
            n = n / np.linalg.norm(n) * (-1 if flip else 1)
            pts += [np.add(at, (c * r_low * rr, y, s_ * r_low * rr)), np.add(at, (c * r_high * rr, y + h, s_ * r_high * rr))]
            nrm += [n, n]
        for k in range(sides):
            i, j = 2 * k, 2 * ((k + 1) % sides)
            tris += [(i, j + 1, i + 1), (i, j, j + 1)] if flip else [(i, i + 1, j + 1), (i, j + 1, j)]
        m.tris(mat, pts, tris, normals=np.array(nrm), collide=False)
    m.cyl(outer, np.add(at, (0, y + h, 0)), r_high, 0.02, sides=sides, collide=False)       # its crown, closed


def bulb(m, y, r=0.035, at=(0.0, 0.0, 0.0)):
    """A pear bulb hanging from its holder at y, lit (lamp_glow: the viewer draws it bright)."""
    m.cyl("steel", np.add(at, (0, y - 0.05, 0)), 0.022, 0.05, sides=6, collide=False)           # the brass holder, dark with age
    m.cyl("lamp_glow", np.add(at, (0, y - 0.05 - 2 * r, 0)), r * 0.6, r, sides=8, r1=r, collide=False)
    m.cyl("lamp_glow", np.add(at, (0, y - 0.05 - r, 0)), r, r, sides=8, r1=0.012, collide=False)


WARM = [1.0, 0.58, 0.22]      # a carbon or early tungsten filament, about 2200 K: amber, not white


def lamps() -> list[Mesh]:
    """The four electric lamps the night bake hangs (2026-12-21). Gavutu had a power house (Lever's and Burns Philp's
    works, the Residency's lines) and the Japanese ran theirs off generators; the fittings are the period's plainest:
    - a house pendant: a flex cord, a small white enamel cone shade, a bare pear bulb (the Residency's, the stores');
    - a warehouse reflector: the dish ("RLM") reflector every 1930s works and hangar hung, green enamel outside,
      white inside, on a conduit drop;
    - a pole lamp: a pipe bracket with a brace out from a power pole, a shallow radial-wave enamel shade;
    - a cave lamp: a bulb in a wire guard on a short rod, as the Japanese strung their tunnels off a generator.
    Each origin is where it hangs from (a ceiling, a pole's face), the lamp below or out along +z."""
    out = []
    m = Mesh("gav_lamp_pendant")
    m.box("rope", (0, -0.25, 0), (0.012, 0.5, 0.012), collide=False)
    m.cyl("steel", (0, -0.03, 0), 0.04, 0.03, sides=8, collide=False)             # the ceiling rose
    shade(m, "enamel", -0.62, 0.16, 0.035, 0.12)
    bulb(m, -0.5)
    m.lights.append(((0.0, -0.6, 0.0), {"range": 9.0, "cone": 68.0, "color": WARM, "power": 5.5}))
    out.append(m)
    m = Mesh("gav_lamp_reflector")
    m.cyl("steel", (0, -0.7, 0), 0.016, 0.7, sides=6, collide=False)              # the conduit drop
    shade(m, "enamel_green", -0.88, 0.30, 0.06, 0.16)
    bulb(m, -0.74, r=0.045)
    m.lights.append(((0.0, -0.86, 0.0), {"range": 14.0, "cone": 62.0, "color": WARM, "power": 7.0}))
    out.append(m)
    m = Mesh("gav_lamp_pole")
    m.box("steel", (0, 0, 0.06), (0.10, 0.12, 0.12), collide=False)              # the strap round the pole
    m.beam("steel", (0, 0, 0.1), (0, 0, 1.0), 0.04, collide=False)               # the arm
    m.beam("steel", (0, -0.45, 0.1), (0, 0, 0.6), 0.03, collide=False)          # its brace
    m.beam("steel", (0, 0, 1.0), (0, -0.12, 1.0), 0.03, collide=False)
    shade(m, "enamel_green", -0.26, 0.26, 0.05, 0.10, at=(0.0, 0.0, 1.0))           # the radial-wave shade, shallow
    bulb(m, -0.16, r=0.04, at=(0.0, 0.0, 1.0))
    m.lights.append(((0.0, -0.24, 1.0), {"range": 16.0, "cone": 60.0, "color": WARM, "power": 3.5}))
    out.append(m)
    m = Mesh("gav_lamp_cave")
    m.cyl("steel", (0, -0.15, 0), 0.012, 0.15, sides=6, collide=False)
    m.cyl("steel", (0, -0.2, 0), 0.03, 0.05, sides=8, collide=False)
    bulb(m, -0.2, r=0.035)
    for k in range(4):                                                              # the wire guard
        a = math.pi / 2 * k + math.pi / 4
        m.beam("iron", (0.055 * math.cos(a), -0.2, 0.055 * math.sin(a)), (0.05 * math.cos(a), -0.36, 0.05 * math.sin(a)), 0.006,
               collide=False)
    m.cyl("iron", (0, -0.30, 0), 0.056, 0.008, sides=8, caps=False, collide=False)
    m.cyl("iron", (0, -0.365, 0), 0.05, 0.008, sides=8, collide=False)
    m.lights.append(((0.0, -0.29, 0.0), {"range": 9.0, "cone": 86.0, "up": 1.2, "color": [1.0, 0.52, 0.18], "power": 5.0, "flicker": 0.12}))
    out.append(m)
    return out


def _cliffs() -> list[Mesh]:
    import cliffs                                        # it builds on Mesh: imported once that is there
    return cliffs.build()


def build_meshes() -> list[Mesh]:
    return [
        hip_house(), foundation(), house("gav_house_long", L=20.0, W=7.0, veranda=2.5, doors=(-5.0, 5.0)),
        house("gav_house_medium", L=12.0, W=7.0, veranda=2.0, doors=(0.0,)),
        house("gav_house_small", L=6.0, W=4.5, veranda=0.0, stumps=0.6, wall_h=2.5, doors=(0.0,)),
        # Ruins (2026-12-19): what the 7 August bombing and the fight left
        house("gav_house_long_burnt", L=20.0, W=7.0, veranda=2.5, doors=(-5.0, 5.0), ruin="burnt", seed=2),
        house("gav_house_long_shelled", L=20.0, W=7.0, veranda=2.5, doors=(-5.0, 5.0), ruin="shelled", seed=3),
        house("gav_house_medium_burnt", L=12.0, W=7.0, veranda=2.0, doors=(0.0,), ruin="burnt", seed=4),
        house("gav_house_medium_shelled", L=12.0, W=7.0, veranda=2.0, doors=(0.0,), ruin="shelled", seed=5),
        house("gav_house_small_burnt", L=6.0, W=4.5, veranda=0.0, stumps=0.6, wall_h=2.5, doors=(0.0,), ruin="burnt", seed=6),
        house("gav_house_small_shelled", L=6.0, W=4.5, veranda=0.0, stumps=0.6, wall_h=2.5, doors=(0.0,),
              ruin="shelled", seed=7),
        workshop(), power_station(), fuel_tank(), drum_dump(), reservoir(), seaplane_ramp(),
        lever_wharf(), jetty(), jetty("gav_jetty_broken", broken=True, abutment=False),
        causeway_bridge(), causeway(),
        jetty("gav_jetty_span", deck=1.2, abutment=False),
        quay(), quay("gav_quay_bollard", bollard=True), quay_corner(),
        coconuts(), fallen_coconuts(),
        *lamps(), stilt_hut(), boathouse(), mooring_buoy(), mooring_posts(), iron_debris(), wireless_hut(), breakwater(), *_cliffs(),
    ]


def build_all() -> dict[str, tuple[dict, bytes]]:
    return {m.name: m.gltf() for m in build_meshes()}


def write_glb(path: Path, doc: dict, blob: bytes) -> None:
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    path.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(blob))
                     + struct.pack("<II", len(js), 0x4E4F534A) + js
                     + struct.pack("<II", len(blob), 0x004E4942) + blob)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for m in build_meshes():
        doc, blob = m.gltf()
        coll = sum(len(c[1]) for c in m.coll.values())
        assert all(len(p[0]) == len(p[3]) * 3 for p in m.parts.values())
        write_glb(OUT / f"{m.name}.glb", doc, blob)
        print(f"{m.name:22s} {m.triangles():5d} tris, {coll:5d} collision")
