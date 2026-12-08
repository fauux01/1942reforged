"""Model the rubble and paint its texture atlas, in Blender
(features/grass-density-map, "Rubble").

    /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/bf1942-models/grass/make_rubble_blender.py
    python3 tools/bf1942-models/grass/make_grass_maps.py --rubble     # rubble.jpg from rubble_raw.png

The owner, 2026-12-05: "make like 10 or something objects for rubble we can
use around destroyed buildings like in stalingrad, kharkiv and Berlin, rubble
need textures, make it random so it's not the same object multiple times
right beside eachother, rubble as in concrete, bricks, etc."

Writes:

- `viewer-4x/maps/_shared/grass/rubble.json`: `PIECES` small pieces of a
  bombed building, ankle high at most so a soldier walks over them and lies
  prone among them (no collider), each low poly and cut, as the stones are, with flat facets (no
  normals: the page lights each triangle from its screen-space normal). Per
  vertex: `position` (m, y up, the piece resting on y = 0), `uv` (m, on the
  face's own plane, so a brick course runs level on a wall's face), `mat` (its
  tile in the atlas, `MATS`) and `variant` (which piece). One instanced draw
  holds all of them; a cell keeps only the piece its pattern picks (no two
  side by side alike).
- `rubble_raw.png` beside this script: the atlas, `MATS` tiles of `TILE` px
  side by side in two rows, each tiling on its own (`make_grass_maps.py`
  writes the page's `rubble.jpg`). The page wraps a face's metres into its
  tile (`TILE_M` metres a tile).
- `rubble-pieces.png` beside this script: the ten pieces in a row, rendered,
  for the owner to look at.
"""

import json
import math
import random
from pathlib import Path

import bmesh
import mathutils
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "viewer-4x" / "maps" / "_shared" / "grass"
OUT.mkdir(parents=True, exist_ok=True)

TILE = 256
TILE_M = 1.0
#: The atlas's tiles, in order (4 across, 2 down). `brickwork` is a mortared
#: wall (a joint on every 0.25 m by 1/12 m cell's low edges); `brick` one
#: brick's body, no mortar, for a loose brick or a crumb of one.
MATS = ["brickwork", "brick", "concrete", "plaster", "wood", "rusty iron", "dust", "roof tile"]
M = {name: i for i, name in enumerate(MATS)}

BRICK = (0.24, 0.115, 0.075)   # a brick (m) on its broad face: long, deep, high
CELL = (0.25, 1.0 / 12.0)      # the brickwork tile's brick and course, with a joint

#: The owner, 2026-12-05: "the rubble should be smaller items, not too large
#: chunks, these should be small enough for it to be natural to walk over and
#: lay down around without the camera clipping through them"; then "many of
#: the bricks are wrongly directed texture ... some of them had flipped
#: normals". Every piece is ankle high or less (`MAX_HIGH` m) and about half a
#: metre across at most (`MAX_WIDE` m), before the page's own size jitter (at
#: most 1.1 times). Each part (a brick, a lump, a shard) is made in its own
#: frame and textured from its own faces there, so a brick's courses run along
#: the brick however it then lies; its faces are wound outward
#: (`recalc_face_normals`), as the page draws front faces only.
MAX_HIGH = 0.15
MAX_WIDE = 0.65


def rot(rx=0.0, ry=0.0, rz=0.0):
    return (Matrix.Rotation(rz, 3, "Z") @ Matrix.Rotation(ry, 3, "Y") @ Matrix.Rotation(rx, 3, "X"))


def box_into(bm, size):
    """A box centred on the origin into `bm`."""
    sx, sy, sz = (s / 2 for s in size)
    vs = [bm.verts.new(Vector((x, y, z))) for x in (-sx, sx) for y in (-sy, sy) for z in (-sz, sz)]
    for f in [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]:
        bm.faces.new([vs[i] for i in f])


def break_off(bm, rng, cuts, keep=0.6, tilt=1.0, small=False):
    """Cut by `cuts` random planes, each through a point a little in from the
    outside, the far part thrown away and the hole capped. `small`: chips
    off a corner only."""
    for _ in range(cuts):
        pts = [v.co.copy() for v in bm.verts]
        lo = Vector([min(p[i] for p in pts) for i in range(3)])
        hi = Vector([max(p[i] for p in pts) for i in range(3)])
        if small:
            n = Vector((rng.choice((-1, 1)), rng.choice((-1, 1)), rng.choice((-1, 1)) * tilt)).normalized()
            n += Vector((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3)))
            n.normalize()
        else:
            n = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.3, 1) * tilt)).normalized()
        centre = (lo + hi) / 2
        reach = max((p - centre).dot(n) for p in pts)
        co = centre + n * reach * rng.uniform(keep, min(0.95, keep + 0.25))
        geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
        res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=n, clear_outer=True)
        cut_edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        if cut_edges:
            bmesh.ops.holes_fill(bm, edges=cut_edges, sides=0)


def jitter(bm, rng, amount):
    for v in bm.verts:
        v.co += Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))) * amount


def set_uv(sub, mat, origin=(0.0, 0.0, 0.0), off=(0.0, 0.0), scale=1.0):
    """Each face's uv (m) on its own plane, in the part's own frame: u along x
    (a brick's length) where the face allows, v up the part (z) on a side,
    across it (y) on top. `origin` the corner a brickwork joint starts at."""
    uv = sub.loops.layers.uv.verify()
    sub.normal_update()
    for f in sub.faces:
        f.material_index = mat
        n = f.normal
        a = (abs(n.x), abs(n.y), abs(n.z))
        for loop in f.loops:
            c = loop.vert.co - Vector(origin)
            if a[2] >= max(a[0], a[1]):
                u, v = c.x, c.y
            elif a[1] >= a[0]:
                u, v = c.x, c.z
            else:
                u, v = c.y, c.z
            loop[uv].uv = (u * scale + off[0], v * scale + off[1])


def merge(bm, sub, m, at):
    """`sub` turned by `m`, its lowest point set at `at`, into `bm`; freed."""
    bmesh.ops.recalc_face_normals(sub, faces=sub.faces)
    for v in sub.verts:
        v.co = m @ v.co
    z0 = min(v.co.z for v in sub.verts)
    for v in sub.verts:
        v.co += Vector(at) - Vector((0, 0, z0))
    me = bpy.data.meshes.new("part")
    sub.to_mesh(me)
    sub.free()
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)


def part(bm, rng, size, mat, at, m=None, cuts=0, keep=0.6, tilt=1.0, chips=0, wobble=0.0,
         brickwork=False, shape=None):
    """One part: a box of `size` (or `shape(sub)`), broken by `cuts`, chipped
    by `chips`, textured in its own frame, then turned by `m` and set down at
    `at`."""
    sub = bmesh.new()
    if shape:
        shape(sub)
    else:
        box_into(sub, size)
    # The uv before the cuts, so a broken face keeps the brick's courses.
    origin = (-size[0] / 2, -size[1] / 2, -size[2] / 2) if size else (0, 0, 0)
    off = (0.0, 0.0) if brickwork else (rng.uniform(0, 1), rng.uniform(0, 1))
    break_off(sub, rng, cuts, keep, tilt)
    break_off(sub, rng, chips, 0.8, 1.0, small=True)
    if wobble:
        jitter(sub, rng, wobble)
    set_uv(sub, mat, origin, off)
    merge(bm, sub, m if m is not None else Matrix.Identity(3), at)


def lying(rng, spin=None, lean=0.06):
    return rot(rng.uniform(-lean, lean), rng.uniform(-lean, lean), rng.uniform(0, math.pi) if spin is None else spin)


def piece_brick_chunk(bm, rng):
    """A corner of brickwork broken out of a wall: two courses, mortar and all,
    on its side."""
    part(bm, rng, (CELL[0] * 2, BRICK[1] * 2 + 0.01, CELL[1] * 2), M["brickwork"], (0, 0, 0),
         lying(rng, 0.2), cuts=3, keep=0.35, tilt=0.4, chips=2, brickwork=True)


def piece_loose_bricks(bm, rng):
    """Three bricks and a half, flat on the ground, one leaning on another,
    their corners knocked off."""
    spots = [(-0.14, -0.05, 0.0, 0.3), (0.12, -0.08, 0.0, 1.9), (0.0, 0.13, 0.0, 0.9), (0.02, -0.02, 0.045, 0.6)]
    for k, (x, y, z, a) in enumerate(spots):
        size = BRICK if k != 1 else (BRICK[0] / 2, BRICK[1], BRICK[2])
        m = rot(0.3 if k == 3 else rng.uniform(-0.04, 0.04), rng.uniform(-0.04, 0.04), a)
        part(bm, rng, size, M["brick"], (x, y, z), m, cuts=1 if k == 1 else 0, keep=0.7, chips=rng.randint(1, 3))


def piece_concrete_shard(bm, rng):
    """A flat shard of a concrete floor, a rebar stub lying out of its break."""
    part(bm, rng, (0.45, 0.32, 0.06), M["concrete"], (0, 0, 0), lying(rng, 0.0, 0.03),
         cuts=5, keep=0.3, tilt=0.1, chips=2, wobble=0.004)
    part(bm, rng, (0.22, 0.012, 0.012), M["rusty iron"], (0.25, 0.02, 0.025), rot(0, 0.1, rng.uniform(-0.4, 0.4)))


def piece_concrete_bits(bm, rng):
    """Lumps of concrete, fist to shoe size, one with its rebar."""
    for k in range(3):
        e = rng.uniform(0.08, 0.15)
        part(bm, rng, (e, e * 0.9, e * 0.75), M["concrete"], (rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), 0.0),
             lying(rng, lean=0.4), cuts=3, keep=0.25, chips=1, wobble=0.004)
    part(bm, rng, (0.16, 0.01, 0.01), M["rusty iron"], (0.12, 0.1, 0.03), rot(0, 0.3, 0.8))


def piece_brick_bits(bm, rng):
    """Half bricks and crumbs of brick."""
    for k in range(2):
        part(bm, rng, (BRICK[0] / 2, BRICK[1], BRICK[2]), M["brick"],
             (rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15), 0.0), lying(rng), cuts=1, keep=0.75, chips=2)
    for k in range(4):
        e = rng.uniform(0.05, 0.08)
        part(bm, rng, (e, e, e * 0.8), M["brick"], (rng.uniform(-0.22, 0.22), rng.uniform(-0.22, 0.22), 0.0),
             lying(rng, lean=0.5), cuts=2, keep=0.3)


def piece_plaster(bm, rng):
    """Shards of a ceiling's plaster, flat on the ground, broken edges."""
    for k in range(3):
        part(bm, rng, (rng.uniform(0.2, 0.3), rng.uniform(0.15, 0.22), 0.02), M["plaster"],
             (rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15), 0.012 * k), lying(rng, lean=0.08),
             cuts=3, keep=0.4, tilt=0.05)


#: The owner's board texture (`planks.jpg`, seamless, 2026-12-05: "Use this
#: texture on all the planks you make"): boards run across it, about 13.6 to
#: the tile. `WOOD` is filled from it by `wood_boards()` before the pieces are
#: made: the metres the tile spans (a board 12 cm wide) and each board's v
#: span, so a plank is laid on one board and no seam runs down it.
WOOD = {"metres": 1.63, "boards": [(0.1, 0.17)]}
PLANK_SRC = HERE / "planks.jpg"


def wood_tile(n):
    """The board texture at `n` px, rows from the top, 0..1 rgb."""
    img = bpy.data.images.load(str(PLANK_SRC))
    img.scale(n, n)
    a = np.array(img.pixels[:], np.float32).reshape(n, n, 4)[::-1, :, :3]
    bpy.data.images.remove(img)
    return a


def wood_boards(n=TILE):
    """Find the dark seams between the boards and set `WOOD`."""
    a = wood_tile(n)
    rows = a.mean(axis=(1, 2))
    dark = rows < 0.55 * np.median(rows)
    seams, i = [], 0
    while i < n:
        if dark[i]:
            j = i
            while j + 1 < n and dark[j + 1]:
                j += 1
            seams.append(((i + j) / 2, i, j))
            i = j + 1
        else:
            i += 1
    boards = []
    for (c0, _, e0), (c1, s1, _) in zip(seams, seams[1:]):
        top, bottom = e0 + 1.5, s1 - 1.5       # image rows, the seams left out
        if bottom - top > 6:
            boards.append((1 - bottom / n, 1 - top / n))     # v (1 at the tile's top)
    pitch = np.mean(np.diff([c for c, _, _ in seams])) / n
    WOOD["metres"] = 0.12 / pitch
    WOOD["boards"] = boards
    print(f"  wood: {len(seams)} seams, a board every {pitch * n:.1f} px, tile {WOOD['metres']:.2f} m")


def board(bm, rng, length, at, m, ends=(1, 0), thick=0.022, slivers=3):
    """A plank on one board of the texture: `ends` (start, end) 1 broken in
    splinters of uneven length, 0 sawn square; textured in its own frame
    (grain along its length), then turned by `m` and set down at `at`."""
    v0, v1 = rng.choice(WOOD["boards"])
    scale = 1.0 / WOOD["metres"]
    width = (v1 - v0) * WOOD["metres"]
    sub = bmesh.new()
    zone = [rng.uniform(0.05, 0.12) if e else 0.0 for e in ends]
    body0, body1 = -length / 2 + zone[0], length / 2 - zone[1]

    def box_at(x0, x1, y0, y1, z0, z1):
        tmp = bmesh.new()
        box_into(tmp, (x1 - x0, y1 - y0, z1 - z0))
        for v in tmp.verts:
            v.co += Vector(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
        me = bpy.data.meshes.new("b")
        tmp.to_mesh(me)
        tmp.free()
        sub.from_mesh(me)
        bpy.data.meshes.remove(me)

    box_at(body0, body1, -width / 2, width / 2, -thick / 2, thick / 2)
    for side, e in enumerate(ends):
        if not e:
            continue
        cuts = sorted(rng.uniform(-width / 2, width / 2) for _ in range(slivers - 1))
        edges = [-width / 2] + cuts + [width / 2]
        for y0, y1 in zip(edges, edges[1:]):
            if y1 - y0 < 0.012:
                continue
            reach = zone[side] * rng.uniform(0.2, 1.0)
            t = thick * rng.uniform(0.55, 1.0)
            if side:
                box_at(body1 - 0.002, body1 + reach, y0, y1, -thick / 2, -thick / 2 + t)
            else:
                box_at(body0 - reach, body0 + 0.002, y0, y1, -thick / 2, -thick / 2 + t)
    set_uv(sub, M["wood"], (-length / 2, -width / 2, -thick / 2), (rng.uniform(0, 1), v0), scale)
    merge(bm, sub, m, at)
    return width


def piece_plank(bm, rng):
    """A floorboard broken off in splinters, a splinter beside it."""
    board(bm, rng, 0.58, (0, 0, 0), lying(rng, 0.0, 0.03), ends=(1, 1))
    board(bm, rng, 0.2, (0.05, 0.12, 0.0), rot(0, 0, 0.25), ends=(1, 0), thick=0.012, slivers=2)


def piece_planks_crossed(bm, rng):
    """Two broken boards, one lying across the other."""
    board(bm, rng, 0.56, (0, 0, 0), lying(rng, 0.0, 0.02), ends=(1, 0))
    board(bm, rng, 0.5, (0.02, 0.0, 0.0), rot(0.0, 0.05, 1.2), ends=(1, 1))
    gravel(bm, rng, 5, 0.45, ("concrete", "brick"))


def piece_board_bricks(bm, rng):
    """A broken board, a brick and crumbs fallen on it."""
    board(bm, rng, 0.55, (0, 0, 0), lying(rng, 0.0, 0.02), ends=(0, 1))
    part(bm, rng, BRICK, M["brick"], (0.05, 0.0, 0.02), rot(0.0, 0.0, 0.4), chips=2)
    gravel(bm, rng, 7, 0.45, ("brick", "concrete", "plaster"))


def piece_board_snapped(bm, rng):
    """One board snapped in two, the halves at an angle, splinters at the
    snap; grit."""
    board(bm, rng, 0.32, (-0.15, 0.0, 0.0), rot(0, 0, 0.1), ends=(0, 1))
    board(bm, rng, 0.28, (0.14, 0.05, 0.0), rot(0.0, 0.08, -0.35), ends=(1, 0))
    gravel(bm, rng, 6, 0.4, ("concrete",))


def piece_rebar(bm, rng):
    """A bent rebar on the ground, crumbs of the concrete it held."""
    part(bm, rng, (0.42, 0.014, 0.014), M["rusty iron"], (0.0, 0.0, 0.0), rot(0, 0, 0.1))
    part(bm, rng, (0.2, 0.014, 0.014), M["rusty iron"], (0.25, 0.08, 0.0), rot(0, 0, 0.9))
    for k in range(2):
        e = rng.uniform(0.06, 0.1)
        part(bm, rng, (e, e, e * 0.7), M["concrete"], (rng.uniform(-0.2, 0.1), rng.uniform(-0.12, 0.12), 0.0),
             lying(rng, lean=0.4), cuts=2, keep=0.3)


def piece_roof_tiles(bm, rng):
    """Roof tiles, slid off in a fan, broken."""
    for k in range(4):
        part(bm, rng, (0.26, 0.16, 0.014), M["roof tile"],
             (rng.uniform(-0.15, 0.15), rng.uniform(-0.12, 0.12), 0.012 * k), lying(rng, lean=0.07),
             cuts=1 + (k % 2), keep=0.45, tilt=0.05)


def piece_heap(bm, rng):
    """Roof-tile shards slid into a little drift of grit and brick crumbs.
    (A spill of dust was here: from a standing eye it read as a flat grey
    disc.)"""
    for k in range(3):
        part(bm, rng, (rng.uniform(0.1, 0.16), rng.uniform(0.08, 0.12), 0.014), M["roof tile"],
             (rng.uniform(-0.12, 0.12), rng.uniform(-0.1, 0.1), 0.0), lying(rng, lean=0.25),
             cuts=2, keep=0.4, tilt=0.05)
    gravel(bm, rng, 12, 0.42, ("brick", "concrete", "roof tile", "concrete"))


def pebble(e, h, rng):
    """A small stone, as it lies: a five-sided foot on the ground, a smaller
    tilted top; no bottom (it is never seen)."""
    def make(sub):
        k0 = rng.uniform(0, 2 * math.pi)
        ring = []
        for i in range(5):
            a = k0 + i * 2 * math.pi / 5 + rng.uniform(-0.3, 0.3)
            r = e * rng.uniform(0.75, 1.15)
            ring.append(sub.verts.new(Vector((math.cos(a) * r, math.sin(a) * r * 0.8, 0.0))))
        lean = Vector((rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), 0)) * e
        top = [sub.verts.new(v.co * rng.uniform(0.45, 0.65) + lean + Vector((0, 0, h * rng.uniform(0.8, 1.1))))
               for v in ring]
        for i in range(5):
            j = (i + 1) % 5
            sub.faces.new([ring[i], ring[j], top[j], top[i]])
        sub.faces.new(top)
    return make


def gravel(bm, rng, count, spread, mats=("concrete", "brick"), size=(0.02, 0.045), centre=(0, 0)):
    """`count` small stones and crumbs strewn over a `spread` m patch."""
    for _ in range(count):
        e = rng.uniform(*size)
        x = centre[0] + rng.gauss(0, spread / 2.5)
        y = centre[1] + rng.gauss(0, spread / 2.5)
        part(bm, rng, (e * 2, e * 2, e), M[rng.choice(mats)], (x, y, 0.0), rot(0, 0, rng.uniform(0, 6.3)),
             shape=pebble(e, e * rng.uniform(0.6, 1.1), rng))


def piece_gravel(bm, rng):
    """A patch of grit: concrete and stone chips, a few brick crumbs."""
    gravel(bm, rng, 16, 0.38, ("concrete", "concrete", "plaster", "brick"))


def piece_brick_gravel(bm, rng):
    """Brick crumbs and chips, mostly red, a half brick among them."""
    part(bm, rng, (BRICK[0] / 2, BRICK[1], BRICK[2]), M["brick"], (0.05, 0.02, 0.0), lying(rng),
         cuts=1, keep=0.7, chips=2)
    gravel(bm, rng, 12, 0.38, ("brick", "brick", "concrete"))


def piece_cement_block(bm, rng):
    """A hollow cement block broken across its cores, on its side: two shells
    and a web, the break ragged; chips round it."""
    L, W, H = 0.30, 0.19, 0.13
    t = 0.03
    m = lying(rng, lean=0.03)
    for y in (-(W - t) / 2, (W - t) / 2):
        part(bm, rng, (L, t, H), M["concrete"], tuple(m @ Vector((0, y, 0))), m, cuts=2, keep=0.55, tilt=0.3,
             chips=1)
    part(bm, rng, (t, W - 2 * t + 0.004, H), M["concrete"], tuple(m @ Vector((-0.06, 0, 0))), m, chips=1)
    gravel(bm, rng, 6, 0.4, ("concrete",))


def piece_cement_chunks(bm, rng):
    """Two sharp chunks of a broken cement block, grit about them."""
    for k in range(2):
        e = rng.uniform(0.11, 0.16)
        part(bm, rng, (e, e * 0.8, e * 0.7), M["concrete"], ((-0.1 if k else 0.1), rng.uniform(-0.08, 0.08), 0.0),
             lying(rng, lean=0.2), cuts=4, keep=0.3, tilt=0.6, chips=2)
    gravel(bm, rng, 10, 0.5, ("concrete", "concrete", "brick"))


def piece_mixed(bm, rng):
    """What a shell leaves: a half brick, a concrete lump, a plaster shard,
    grit."""
    part(bm, rng, (BRICK[0] / 2, BRICK[1], BRICK[2]), M["brick"], (-0.12, 0.05, 0.0), lying(rng),
         cuts=1, keep=0.7, chips=1)
    part(bm, rng, (0.1, 0.09, 0.07), M["concrete"], (0.1, -0.06, 0.0), lying(rng, lean=0.4), cuts=3, keep=0.3)
    part(bm, rng, (0.18, 0.12, 0.016), M["plaster"], (0.02, 0.12, 0.0), lying(rng, lean=0.06), cuts=2, keep=0.4,
         tilt=0.05)
    gravel(bm, rng, 8, 0.5)


def piece_bricks_gravel(bm, rng):
    """Two whole bricks, one on the other askew, grit round them."""
    part(bm, rng, BRICK, M["brick"], (0.0, 0.0, 0.0), lying(rng, 0.4), chips=2)
    part(bm, rng, BRICK, M["brick"], (0.03, 0.04, BRICK[2] - 0.01), rot(0.05, -0.04, 1.3), chips=1)
    gravel(bm, rng, 8, 0.45, ("brick", "concrete"))


PIECES = [piece_brick_chunk, piece_loose_bricks, piece_concrete_shard, piece_concrete_bits, piece_brick_bits,
          piece_plaster, piece_plank, piece_rebar, piece_roof_tiles, piece_heap,
          piece_gravel, piece_brick_gravel, piece_cement_block, piece_cement_chunks, piece_mixed,
          piece_bricks_gravel, piece_planks_crossed, piece_board_bricks, piece_board_snapped]


def build(fn, seed):
    rng = random.Random(seed)
    bm = bmesh.new()
    fn(bm, rng)
    bm.normal_update()
    # Rest it on the ground: its lowest point at z = 0, centred on x, y.
    pts = [v.co for v in bm.verts]
    cx = (min(p.x for p in pts) + max(p.x for p in pts)) / 2
    cy = (min(p.y for p in pts) + max(p.y for p in pts)) / 2
    z0 = min(p.z for p in pts)
    for v in bm.verts:
        v.co -= Vector((cx, cy, z0))
    # Within the limits: squashed if too high, shrunk if too wide.
    high = max(v.co.z for v in bm.verts)
    wide = max(max(abs(v.co.x), abs(v.co.y)) for v in bm.verts) * 2
    if high > MAX_HIGH:
        for v in bm.verts:
            v.co.z *= MAX_HIGH / high
    if wide > MAX_WIDE:
        for v in bm.verts:
            v.co.xy *= MAX_WIDE / wide
    bm.normal_update()
    return bm, rng


def outward(tris):
    """Signed volume of the triangles: positive when wound outward (the page
    draws front faces only)."""
    return sum(a.dot(b.cross(c)) for a, b, c in tris) / 6.0


def write_pieces():
    """Each face's corners once (a face is flat and textured on its own
    plane, so its triangles share them): fewer vertices a piece."""
    position, uv, mat, variant, index = [], [], [], [], []
    stats = []
    objects = []
    for k, fn in enumerate(PIECES):
        bm, rng = build(fn, 1942 + 31 * k)
        uvl = bm.loops.layers.uv.active
        start, tris = len(variant), []
        bm.verts.index_update()
        bm.verts.ensure_lookup_table()
        for f in list(bm.faces):
            base = len(variant)
            slot = {}
            for loop in f.loops:
                slot[loop.vert.index] = len(variant)
                co = loop.vert.co
                position.extend(round(c, 4) for c in (co.x, co.z, -co.y))    # y up for the page
                uv.extend(round(c, 4) for c in loop[uvl].uv)
                mat.append(f.material_index)
                variant.append(k)
            # The face's own triangles (ear clipping, safe on a concave cap).
            for tri in mathutils.geometry.tessellate_polygon([[l.vert.co for l in f.loops]]):
                ids = [f.loops[i].vert.index for i in tri]
                a, b, c = (bm.verts[i].co for i in ids)
                if (b - a).cross(c - a).dot(f.normal) < 0:
                    ids = [ids[0], ids[2], ids[1]]
                    a, b, c = (bm.verts[i].co for i in ids)
                index.extend(slot[i] for i in ids)
                tris.append((a.copy(), b.copy(), c.copy()))
        assert outward(tris) > 0, fn.__name__
        stats.append((fn.__name__[6:], len(variant) - start, len(tris)))
        me = bpy.data.meshes.new(fn.__name__)
        bm.to_mesh(me)
        ob = bpy.data.objects.new(fn.__name__, me)
        bpy.context.scene.collection.objects.link(ob)
        objects.append(ob)
        bm.free()
    (OUT / "rubble.json").write_text(json.dumps({
        "pieces": len(PIECES), "mats": MATS, "tile": TILE, "tileMetres": TILE_M,
        "position": position, "uv": uv, "mat": mat, "variant": variant, "index": index,
    }, separators=(",", ":")))
    for name, nv, nt in stats:
        print(f"  {name:16s} {nv:4d} vertices {nt:4d} triangles")
    print(f"rubble.json: {len(variant)} vertices, {len(index) // 3} triangles")
    return objects


# --- The atlas -----------------------------------------------------------------

def tiling_noise(rng, size, cells):
    grid = rng.random((cells, cells))
    x = np.arange(size) * cells / size
    i0 = np.floor(x).astype(int)
    f = x - i0
    f = f * f * (3 - 2 * f)
    i1 = (i0 + 1) % cells
    i0 %= cells
    a = grid[np.ix_(i0, i0)] * (1 - f)[None, :] + grid[np.ix_(i0, i1)] * f[None, :]
    b = grid[np.ix_(i1, i0)] * (1 - f)[None, :] + grid[np.ix_(i1, i1)] * f[None, :]
    return a * (1 - f)[:, None] + b * f[:, None]


def fbm(rng, n, octaves=((4, 0.5), (8, 0.25), (16, 0.15), (32, 0.1))):
    t = sum(tiling_noise(rng, n, c) * w for c, w in octaves)
    return (t - t.min()) / np.ptp(t)


def bricks(rng, n, colour, spread, mortar=(0.55, 0.53, 0.48), soot=0.0):
    """Courses of bricks in stretcher bond, a tile `TILE_M` m on a side (row 0
    the tile's top, v up the wall)."""
    px_m = n / TILE_M
    bl, bh = CELL
    rows = max(1, round(TILE_M / bh))
    cols = max(1, round(TILE_M / bl))
    bh_px, bl_px = n / rows, n / cols
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    row = np.floor(y / bh_px).astype(int)
    xs = x + (row % 2) * bl_px / 2
    col = np.floor(xs / bl_px).astype(int) % cols
    fy = (y % bh_px) / bh_px
    fx = (xs % bl_px) / bl_px
    joint = 0.01 * px_m
    in_brick = (fy * bh_px > joint) & (fx * bl_px > joint)
    tone = rng.random((rows, cols))[row % rows, col]
    base = fbm(rng, n)
    grit = rng.random((n, n))
    rgb = np.array(colour)[None, None, :] * (1 + spread * (tone[..., None] - 0.5)) \
        * (0.88 + 0.22 * base[..., None]) * (0.95 + 0.1 * grit[..., None])
    mort = np.array(mortar)[None, None, :] * (0.85 + 0.25 * base[..., None])
    out = np.where(in_brick[..., None], rgb, mort)
    if soot:
        out *= 1 - soot * np.clip((fbm(rng, n) - 0.45) / 0.3, 0, 1)[..., None]
    return out


def brick_body(rng, n, colour):
    """One brick's fired body, no mortar: mottled, a few pits, darker toward
    a burnt face."""
    base = fbm(rng, n)
    grit = rng.random((n, n))
    pits = tiling_noise(rng, n, 48)
    tone = fbm(rng, n, ((2, 0.6), (5, 0.4)))
    rgb = np.array(colour)[None, None, :] * (0.8 + 0.3 * tone[..., None]) * (0.9 + 0.18 * base[..., None])
    rgb *= (0.94 + 0.12 * grit[..., None])
    rgb *= 1 - 0.35 * np.clip((0.18 - pits) / 0.18, 0, 1)[..., None]
    # Mortar crumbs still stuck to it here and there.
    stuck = 0.7 * np.clip((tiling_noise(rng, n, 20) - 0.88) / 0.06, 0, 1)[..., None]
    return rgb * (1 - stuck) + np.array([0.42, 0.4, 0.36]) * stuck


def concrete(rng, n):
    base = fbm(rng, n)
    grit = rng.random((n, n))
    pits = tiling_noise(rng, n, 40)
    g = 0.4 + 0.12 * (base - 0.5) + 0.05 * (grit - 0.5)
    g -= 0.14 * np.clip((0.22 - pits) / 0.22, 0, 1)
    g += 0.08 * (grit > 0.97)                                   # aggregate
    stain = np.clip((fbm(rng, n) - 0.55) / 0.3, 0, 1)
    rgb = np.stack([g, g * 0.99, g * 0.95], -1)
    soot = np.clip((fbm(rng, n) - 0.6) / 0.25, 0, 1)
    return rgb * (1 - 0.3 * stain[..., None]) * (1 - 0.45 * soot[..., None])


def plaster(rng, n):
    base = fbm(rng, n)
    grit = rng.random((n, n))
    rgb = np.array([0.62, 0.59, 0.52])[None, None, :] * (0.9 + 0.15 * base[..., None]) \
        * (0.97 + 0.06 * grit[..., None])
    # Flaked off in places, the brick behind showing; a faded paint band.
    flake = np.clip((tiling_noise(rng, n, 6) * 0.6 + tiling_noise(rng, n, 18) * 0.4 - 0.62) / 0.06, 0, 1)
    under = bricks(rng, n, (0.45, 0.22, 0.15), 0.3, mortar=(0.45, 0.43, 0.39))
    rgb = rgb * (1 - flake[..., None]) + under * flake[..., None]
    paint = (np.arange(n) < n * 0.35)[:, None, None] * np.array([0.92, 0.95, 1.05])[None, None, :]
    rgb = np.where(paint > 0, rgb * paint, rgb)
    return rgb


def charred(rng, n):
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    grain = np.sin((y * 24 + tiling_noise(rng, n, 6) * 0.8) * 2 * math.pi) * 0.5 + 0.5
    base = fbm(rng, n)
    burn = np.clip((fbm(rng, n) - 0.35) / 0.4, 0, 1)
    wood = np.array([0.36, 0.25, 0.16])[None, None, :] * (0.75 + 0.35 * grain[..., None])
    char = np.array([0.07, 0.065, 0.06])[None, None, :] * (0.8 + 0.5 * base[..., None])
    # Alligator cracks in the char.
    cracks = (tiling_noise(rng, n, 30) > 0.8) | (tiling_noise(rng, n, 14) < 0.12)
    char = np.where(cracks[..., None], char * 0.5, char)
    return wood * (1 - burn[..., None]) + char * burn[..., None]


def rust(rng, n):
    base = fbm(rng, n)
    grit = rng.random((n, n))
    c1 = np.array([0.42, 0.2, 0.09])
    c2 = np.array([0.24, 0.13, 0.08])
    t = np.clip(base + 0.2 * (grit - 0.5), 0, 1)[..., None]
    return c1 * t + c2 * (1 - t)


def dust(rng, n):
    base = fbm(rng, n)
    grit = rng.random((n, n))
    crumbs = tiling_noise(rng, n, 64)
    g = np.array([0.27, 0.25, 0.22])[None, None, :] * (0.8 + 0.35 * base[..., None])
    g = g * (0.9 + 0.2 * grit[..., None])
    brickbits = (crumbs > 0.8)[..., None] * np.array([0.42, 0.22, 0.16])
    grey = (crumbs < 0.12)[..., None] * np.array([0.45, 0.45, 0.43])
    g = np.where(brickbits.any(-1, keepdims=True), brickbits, g)
    g = np.where(grey.any(-1, keepdims=True), grey * (0.85 + 0.3 * grit[..., None]), g)
    return g


def roof(rng, n):
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    rows = 5
    ridge = np.cos((x * 6) * 2 * math.pi) * 0.5 + 0.5
    lap = ((y * rows) % 1.0)
    base = fbm(rng, n)
    c = np.array([0.5, 0.24, 0.14])[None, None, :] * (0.75 + 0.3 * ridge[..., None]) * (0.85 + 0.3 * base[..., None])
    c *= np.where(lap[..., None] > 0.9, 0.6, 1.0)
    moss = np.clip((tiling_noise(rng, n, 9) - 0.7) / 0.15, 0, 1)[..., None]
    return c * (1 - 0.5 * moss) + np.array([0.25, 0.27, 0.15]) * 0.5 * moss


def weather(rng, n, rgb, dust=0.35, dirt=0.3, render=0.0):
    """Years on a wall and a fall into the street (the owner: "they are too
    clean, like the bricks need an extra layer of dust, dirt and the hard
    stuff people take over bricks to get a smoother wall"): a film of grey
    dust, settled thicker in patches; dark grime in blotches and specks;
    `render`, patches of old lime render and mortar still stuck on, rough
    edged, a little dirty themselves."""
    film = fbm(rng, n)
    fine = rng.random((n, n))
    dust_c = np.array([0.46, 0.44, 0.40])[None, None, :] * (0.9 + 0.2 * fine[..., None])
    cover = dust * (0.45 + 0.75 * np.clip((film - 0.25) / 0.6, 0, 1))[..., None]
    out = rgb * (1 - cover) + dust_c * cover
    if render:
        patch = fbm(rng, n, ((3, 0.5), (6, 0.3), (24, 0.2)))
        edge = fbm(rng, n, ((32, 0.6), (64, 0.4)))
        stuck = np.clip((patch + 0.25 * edge - (1.0 - render)) / 0.05, 0, 1)[..., None]
        lime = np.array([0.5, 0.48, 0.44])[None, None, :] * (0.8 + 0.25 * fbm(rng, n)[..., None])
        lime *= 1 - 0.25 * (rng.random((n, n)) < 0.08)[..., None]     # pits
        out = out * (1 - stuck) + lime * stuck
    grime = np.clip((fbm(rng, n) - 0.55) / 0.35, 0, 1)[..., None]
    specks = (rng.random((n, n)) < 0.03)[..., None]
    out = out * (1 - dirt * grime) * np.where(specks, 0.7, 1.0)
    return out


def write_atlas():
    rng = np.random.default_rng(1945)
    n = TILE
    tiles = {
        "brickwork": bricks(rng, n, (0.4, 0.19, 0.13), 0.35, mortar=(0.42, 0.4, 0.36), soot=0.4),
        "brick": brick_body(rng, n, (0.42, 0.2, 0.13)),
        "concrete": concrete(rng, n),
        "plaster": plaster(rng, n),
        "wood": wood_tile(n) * 0.85,
        "rusty iron": rust(rng, n),
        "dust": dust(rng, n),
        "roof tile": roof(rng, n),
    }
    # How much each wears: dust, grime, old render on it.
    wear = {"brickwork": (0.3, 0.3, 0.3), "brick": (0.35, 0.3, 0.2), "concrete": (0.3, 0.3, 0.0),
            "plaster": (0.25, 0.3, 0.0), "wood": (0.12, 0.12, 0.0), "rusty iron": (0.2, 0.2, 0.0),
            "dust": (0.0, 0.2, 0.0), "roof tile": (0.35, 0.35, 0.12)}
    tiles = {k: weather(rng, n, v, *wear[k]) for k, v in tiles.items()}
    atlas = np.zeros((2 * n, 4 * n, 3), np.float32)
    for i, name in enumerate(MATS):
        r, c = divmod(i, 4)
        atlas[r * n:(r + 1) * n, c * n:(c + 1) * n] = np.clip(tiles[name], 0, 1)
    img = bpy.data.images.new("rubble", 4 * n, 2 * n, alpha=False)
    rgba = np.concatenate([atlas, np.ones((2 * n, 4 * n, 1), np.float32)], -1)
    img.pixels.foreach_set(rgba[::-1].ravel())
    img.filepath_raw = str(HERE / "rubble_raw.png")
    img.file_format = "PNG"
    img.save()
    print("rubble_raw.png written")
    return img


# --- A picture of them ---------------------------------------------------------

def render_sheet(objects, atlas, path=None):
    scene = bpy.context.scene
    mat = bpy.data.materials.new("rubble")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = atlas
    tex.interpolation = "Closest"
    # Atlas uv = (tile column + fract(u), tile row + fract(v)) / (4, 2), from
    # the attributes put on each mesh below.
    attr_uv = nt.nodes.new("ShaderNodeAttribute"); attr_uv.attribute_name = "muv"
    attr_t = nt.nodes.new("ShaderNodeAttribute"); attr_t.attribute_name = "tile"
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(attr_uv.outputs["Vector"], sep.inputs[0])
    sept = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(attr_t.outputs["Vector"], sept.inputs[0])
    def math_node(op, a, b):
        m = nt.nodes.new("ShaderNodeMath"); m.operation = op
        nt.links.new(a, m.inputs[0]) if not isinstance(a, float) else m.inputs[0].__setattr__("default_value", a)
        nt.links.new(b, m.inputs[1]) if not isinstance(b, float) else m.inputs[1].__setattr__("default_value", b)
        return m.outputs[0]
    fu = math_node("FRACT", sep.outputs[0], 0.0)
    fv = math_node("FRACT", sep.outputs[1], 0.0)
    u = math_node("DIVIDE", math_node("ADD", sept.outputs[0], fu), 4.0)
    v = math_node("DIVIDE", math_node("ADD", sept.outputs[1], fv), 2.0)
    comb = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(u, comb.inputs[0]); nt.links.new(v, comb.inputs[1])
    nt.links.new(comb.outputs[0], tex.inputs["Vector"])
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.95
    x = 0.0
    for ob in objects:
        me = ob.data
        muv = me.attributes.new("muv", "FLOAT_VECTOR", "CORNER")
        tile = me.attributes.new("tile", "FLOAT_VECTOR", "CORNER")
        layer = me.uv_layers.active
        for poly in me.polygons:
            r, c = divmod(poly.material_index, 4)
            for li in poly.loop_indices:
                uu, vv = layer.data[li].uv
                muv.data[li].vector = (uu / TILE_M, vv / TILE_M, 0)
                tile.data[li].vector = (c, 1 - r, 0)
        me.materials.append(mat)
        w = ob.dimensions.x
        ob.location = (x + w / 2, 0, 0)
        x += w + 0.35
    # Ground, light, camera.
    bpy.ops.mesh.primitive_plane_add(size=40, location=(x / 2, 0, 0))
    ground = bpy.context.active_object
    gm = bpy.data.materials.new("ground"); gm.use_nodes = True
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.2, 0.19, 0.17, 1)
    ground.data.materials.append(gm)
    sun = bpy.data.lights.new("sun", "SUN"); sun.energy = 4.0
    so = bpy.data.objects.new("sun", sun); scene.collection.objects.link(so)
    so.rotation_euler = (math.radians(50), math.radians(10), math.radians(35))
    world = bpy.data.worlds.new("w"); world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.6, 0.7, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.8
    scene.world = world
    cam = bpy.data.cameras.new("cam"); cam.type = "ORTHO"; cam.ortho_scale = x * 0.92
    co = bpy.data.objects.new("cam", cam); scene.collection.objects.link(co)
    co.location = (x / 2 - 0.2, -9.0, 5.2)
    co.rotation_euler = (math.radians(60), 0, 0)
    scene.camera = co
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in
        bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
    scene.render.resolution_x = 2000
    scene.render.resolution_y = 420
    scene.render.filepath = str(path or HERE / "rubble-pieces.png")
    bpy.ops.render.render(write_still=True)
    print("rubble-pieces.png written")


bpy.ops.wm.read_factory_settings(use_empty=True)
wood_boards()
objs = write_pieces()
img = write_atlas()
# `-- planks <png>`: a close look at the plank pieces only.
import sys as _sys
_args = _sys.argv[_sys.argv.index("--") + 1:] if "--" in _sys.argv else []
if _args[:1] == ["planks"]:
    keep = [o for o in objs if "plank" in o.name or "board" in o.name]
    for o in objs:
        if o not in keep:
            bpy.data.objects.remove(o)
    render_sheet(keep, img, _args[1])
else:
    render_sheet(objs, img)
