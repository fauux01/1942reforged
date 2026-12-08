"""Model the grass and render its card atlas in Blender (features/grass-density-map).

    /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/bf1942-models/grass/make_grass_blender.py

Writes, under `viewer-4x/maps/_shared/grass/`:

- `clump.json`: the near grass, one tuft of `BLADES` blades, each a tapered,
  bent strip of two segments and a tip (5 vertices, 3 triangles). Per vertex:
  its position (m, y up, the tuft's root at the origin), `t` (0 at the root,
  1 at the tip: the shader's sway and root shade), `blade` (the blade's index,
  so the shader can leave some out per tuft) and `tone` (0 green .. 1 dry).
- `cards_raw.png` (beside this script): the far grass, four views of grass strips 1 m wide and
  0.5 m tall in a 2 x 2 atlas (512 x 256 a cell), rendered side on from tufts
  built the same way, flat (no lighting: the page lights it), with a clear
  background. `make_grass_maps.py` bleeds the colour into the clear pixels and
  writes the `cards.png` the page loads. (The raw render is kept here, beside
  this script.)

The colour in both is a TONE, not the grass's final colour: near white for a
green blade, yellowish for a dry one. The page multiplies it by the ground's
own colour under the tuft, so the grass takes the level's paint.
"""

import json
import math
import random
from pathlib import Path

import bpy

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "viewer-4x" / "maps" / "_shared" / "grass"
OUT.mkdir(parents=True, exist_ok=True)

#: Blades in the near tuft. The page drops a hashed share of them per tuft,
#: so tufts differ.
BLADES = 14
GREEN = (0.82, 0.92, 0.70)
DRY = (1.00, 0.93, 0.62)


def blade(rng, root, height, width, dry):
    """One blade: 5 vertices (two pairs and a tip) in y-up metres."""
    yaw = rng.uniform(0, 2 * math.pi)
    lean_dir = rng.uniform(0, 2 * math.pi)
    lean = rng.uniform(0.12, 0.40) * height
    side = (math.cos(yaw), math.sin(yaw))
    lx, lz = math.cos(lean_dir), math.sin(lean_dir)
    verts, ts = [], []
    for t, w in ((0.0, 1.0), (0.5, 0.72), (1.0, 0.0)):
        # A bend that grows with the square of the height.
        cx = root[0] + lx * lean * t * t
        cz = root[1] + lz * lean * t * t
        y = height * (t - 0.12 * t * t * (lean / max(height, 1e-3)))
        half = width * 0.5 * w
        if w == 0.0:
            verts.append((cx, y, cz))
            ts.append(t)
        else:
            verts.append((cx - side[0] * half, y, cz - side[1] * half))
            verts.append((cx + side[0] * half, y, cz + side[1] * half))
            ts += [t, t]
    tris = [(0, 1, 2), (2, 1, 3), (2, 3, 4)]
    tone = 1.0 if dry else rng.uniform(0.0, 0.35)
    return verts, ts, tris, tone


def tuft(rng, blades, radius, h_lo, h_hi, dry_share, width=(0.018, 0.03)):
    out = []
    for i in range(blades):
        a = rng.uniform(0, 2 * math.pi)
        r = radius * math.sqrt(rng.random())
        h = rng.uniform(h_lo, h_hi)
        w = rng.uniform(*width)
        out.append(blade(rng, (math.cos(a) * r, math.sin(a) * r), h, w, rng.random() < dry_share))
    return out


def write_clump():
    rng = random.Random(1942)
    blades = tuft(rng, BLADES, 0.19, 0.28, 0.52, 0.15, width=(0.03, 0.05))
    pos, t, idx, bl, tone = [], [], [], [], []
    for i, (verts, ts, tris, tn) in enumerate(blades):
        base = len(pos) // 3
        for v, tv in zip(verts, ts):
            pos += [round(c, 4) for c in v]
            t.append(round(tv, 3))
            bl.append(i)
            tone.append(round(tn, 3))
        for a, b, c in tris:
            idx += [base + a, base + b, base + c]
    doc = {"generator": "make_grass_blender.py", "blades": BLADES,
           "position": pos, "t": t, "blade": bl, "tone": tone, "index": idx}
    (OUT / "clump.json").write_text(json.dumps(doc, separators=(",", ":")))
    print("wrote", OUT / "clump.json", len(pos) // 3, "vertices", len(idx) // 3, "triangles")


def mesh_from_blades(name, blades, offset, shade=1.0, rng=None):
    """A Blender mesh (z up) of the blades, with the tone as a colour, each
    blade `shade` times a little of its own brightness."""
    verts, faces, cols = [], [], []
    for b_verts, _ts, tris, tn in blades:
        base = len(verts)
        lum = shade * (rng.uniform(0.82, 1.0) if rng else 1.0)
        for x, y, z in b_verts:
            verts.append((x + offset[0], z + offset[1], y))   # y up -> z up
        for tri in tris:
            faces.append(tuple(base + k for k in tri))
            cols.append((tn, lum))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    attr = me.color_attributes.new("tone", "FLOAT_COLOR", "CORNER")
    for poly, (tn, lum) in zip(me.polygons, cols):
        c = [(GREEN[k] + (DRY[k] - GREEN[k]) * tn) * lum for k in range(3)] + [1.0]
        for li in poly.loop_indices:
            attr.data[li].color = c
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def render_cards():
    scene = bpy.context.scene
    for ob in list(scene.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    scene.render.engine = "BLENDER_WORKBENCH"
    shading = scene.display.shading
    shading.light = "FLAT"
    shading.color_type = "VERTEX"
    scene.display_settings.display_device = "sRGB"
    scene.view_settings.view_transform = "Standard"
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = 1024, 512
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    try:
        scene.display.render_aa = "32"
    except Exception:
        pass
    # Four cells of 1 m x 0.5 m, side by side in a 2 m x 1 m frame.
    cells = [(-0.5, 0.0), (0.5, 0.0), (-0.5, -0.5), (0.5, -0.5)]   # (x centre, z bottom)
    looks = [  # tufts per metre, height range, dry share
        (26, 0.26, 0.46, 0.10),
        (22, 0.32, 0.50, 0.20),
        (30, 0.20, 0.40, 0.05),
        (18, 0.30, 0.48, 0.45),
    ]
    rng = random.Random(7)
    for (cx, zb), (n, lo, hi, dry) in zip(cells, looks):
        for k in range(n):
            # A mound, not a block: tufts crowd the middle (a triangular
            # spread) and stand shorter towards the ends, so a card's outline
            # is never a rectangle when cards stand side by side.
            off = (rng.random() + rng.random() - 1.0) * 0.40
            x = cx + off
            y = rng.uniform(-0.12, 0.12)
            taper = 1.0 - 0.55 * (abs(off) / 0.40) ** 2
            blades = tuft(rng, rng.randint(5, 9), 0.06, lo * taper, hi * taper, dry)
            # The tufts behind (camera at -y) a little darker: the strip's
            # own depth, which the flat render would otherwise lose.
            mesh_from_blades(f"cell{cx}{zb}_{k}", blades, (x, y), 1.0 - 0.9 * (y + 0.12), rng)
            # the tuft sits on the cell's bottom edge
            bpy.data.objects[f"cell{cx}{zb}_{k}"].location.z = zb + 0.0
    cam_data = bpy.data.cameras.new("cards")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 2.0
    cam = bpy.data.objects.new("cards", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (0.0, -5.0, 0.0)
    cam.rotation_euler = (math.pi / 2, 0.0, 0.0)
    scene.camera = cam
    scene.render.filepath = str(HERE / "cards_raw.png")
    bpy.ops.render.render(write_still=True)
    print("wrote", HERE / "cards_raw.png")


write_clump()
render_cards()
