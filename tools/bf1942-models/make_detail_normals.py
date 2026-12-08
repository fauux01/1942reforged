#!/usr/bin/env python3
"""Derive a normal map from a level's terrain detail art.

    python3 make_detail_normals.py --tree viewer-4x/maps Berlin
    python3 make_detail_normals.py --tree viewer-4x/maps --all
    python3 make_detail_normals.py --tree viewer-4x/maps --all --strength 2.6 --size 1024

The engine's terrain draw has two stages (ledger TERR-15): the patch's tile,
then `tile + detail - 0.5` in 8-bit display space. The detail art is a
grayscale grain — Berlin's is rubble, El Alamein's dry sand — and the combine
treats every texel of it as the same flat surface, so the grain is a brightness
pattern and nothing catches the sun. This writes `terrain/detail-normal.png`
beside it and points `scene.json: terrainDetail.normal` at it; the viewer
(`level-shading.js` `bindTerrainDetail`) then lights the grain with the level's
own sun, which is what gives the rubble its depth.

The normal map is derived, not shipped: retail has no normal, bump or height
map anywhere in its material format, so this is a local mod like the water
reflections.

**Which image.** The tree's own `terrainDetail.image` — `terrain/detail.png`
after a bake, `terrain/detail.jpg` in a tree the 4x install has been through.
Deriving from whatever the level draws means the normals follow the art the
ground is actually painted with, and re-running after a texture pass is safe.

**The numbers.** `--strength` is the tilt a unit of luminance gradient buys:
1.0 makes a full black-to-white edge (gradient 1.0 a texel) lean about 45
degrees, and the two are scaled together so a bigger map is not a stronger
one. The default 0.8 was tuned on Berlin's rubble. `--size` is the normal
map's side: the detail repeats 32 times a patch (one repeat is 8 m of ground
on a 256 m patch), so 512 px is 1.6 cm a texel. Berlin's stones are 4 to 12 cm
across, 5 to 15 texels, which is enough to give each a lit and a shaded side;
the fine grain under that is JPEG noise, not relief, and is blurred out first.
1024 px was tried (2026-12-03): 2.5 MB a level as a PNG against 0.56 MB, and
a lossy encoding to bring it down (JPEG 4:4:4, WebP) put errors of a third of
the slope signal into 8x8 blocks, so 512 lossless stays.

Every filter here WRAPS at the image's edge, as the texture does on the
ground: an edge-replicated filter drew a seam line every 8 m.

Every other key and byte of `scene.json` is kept, and a file whose image did
not change is not rewritten (`--dry-run` says what would be).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import scene_layers  # noqa: E402

DEFAULT_TREE = HERE / "viewer-4x" / "maps"
NAME = "detail-normal.png"
# A height difference of this much (in 0..1 luminance) counts as a full
# crevice. 0.09 is a stone's edge against its neighbour on Berlin's rubble;
# smaller and every JPEG wobble is a crevice, larger and only cliffs are.
AO_UNIT = 0.09
# How dark a crevice may get. 0.55 is a strong, readable joint that does not
# turn the ground into a smear.
AO_FLOOR = 0.55
# The stored crevice term is the occlusion over its own mean, divided by this
# (so a texel up to 1.25x the mean fits in a byte). The shader multiplies by
# the same number: change both together.
AO_HEADROOM = 1.25


def box_blur(a: "np.ndarray", radius: int) -> "np.ndarray":
    """A separable box blur, WRAPPED at the edges. Cheap, and a box is the
    right filter here: a Gaussian's tail would spread one stone's edge over its
    neighbours and blur the crevice the AO is looking for.

    Wrapped, not edge-replicated (fixed 2026-12-03): the detail art tiles 32
    times a patch, so its left edge sits against its right one on the ground.
    Replicated edges gave every filter here a different answer on each side
    of that join, and the normal map drew a flat seam line every 8 m."""
    if radius < 1:
        return a
    k = 2 * radius + 1
    out = a
    for axis in (0, 1):
        pad = [(0, 0), (0, 0)]
        pad[axis] = (radius, radius)
        p = np.pad(out, pad, mode="wrap")
        c = np.cumsum(p, axis=axis)
        zero_shape = list(c.shape)
        zero_shape[axis] = 1
        c = np.concatenate([np.zeros(zero_shape, dtype=c.dtype), c], axis=axis)
        hi = [slice(None), slice(None)]
        lo = [slice(None), slice(None)]
        hi[axis] = slice(k, None)
        lo[axis] = slice(0, -k)
        out = (c[tuple(hi)] - c[tuple(lo)]) / k
    return out


def gaussian_wrap(a: "np.ndarray", sigma: float) -> "np.ndarray":
    """A Gaussian blur on a tiling image, by FFT (so it wraps by
    construction, like the texture does on the ground)."""
    h, w = a.shape
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.fftfreq(w)[None, :]
    kernel = np.exp(-2.0 * (np.pi * sigma) ** 2 * (fx * fx + fy * fy))
    return np.real(np.fft.ifft2(np.fft.fft2(a) * kernel)).astype(np.float32)


def normal_map(source: Path, size: int, strength: float) -> bytes | None:
    """The detail art at `source` as an encoded tangent-space normal map."""
    try:
        image = Image.open(source)
    except (OSError, ValueError) as exc:
        print(f"warning: {source}: {exc}", file=sys.stderr)
        return None
    if image.mode not in ("L", "RGB", "RGBA"):
        image = image.convert("RGB")
    # One channel, area-averaged down to the working size: the grain is far
    # finer than this, and a box filter is the one that cannot ring (LANCZOS
    # overshoots, and an overshoot in a height signal is a normal that points
    # the wrong way).
    grey = image.convert("L")
    if grey.width != size or grey.height != size:
        grey = grey.resize((size, size), Image.BOX)
    lum = np.asarray(grey, dtype=np.float32) / 255.0
    # A light pre-blur: the 4x art carries JPEG noise, and a derivative reads
    # noise as relief. 3x3 Gaussian, separable, edges replicated.
    for _ in range(2):
        padded = np.pad(lum, 1, mode="wrap")
        lum = (padded[:-2, 1:-1] + 2 * padded[1:-1, 1:-1] + padded[2:, 1:-1]) / 4.0
        padded = np.pad(lum, 1, mode="wrap")
        lum = (padded[1:-1, :-2] + 2 * padded[1:-1, 1:-1] + padded[1:-1, 2:]) / 4.0
    # HIGH-PASS, and this is the fix for the first version (2026-12-01): a
    # detail texture is a PHOTOGRAPH OF LIT RUBBLE, not a height field. Its
    # broad shading — a stone's bright top, the dark gap beside it — is the
    # light that fell on it in the original shot, and read as elevation it
    # turned every stone into a dome seen from the wrong side: the ground
    # looked like small craters with lit rims (the owner, on the first build).
    # Only the art's fine structure is relief here, so the broad shading is
    # subtracted and the derivative runs on what is left: stone edges throw a
    # slope, flat tops and flat gaps do not.
    # (In float and wrapped since 2026-12-03: the first version blurred an
    # 8-bit copy with PIL, which clamps at the image's edge — a seam — and
    # rounds the broad term to 1/255, a step pattern in the high-pass.)
    broad = gaussian_wrap(lum, max(1.0, size * 0.012))
    lum = lum - broad
    # Sobel, as a height field over u (right) and v (down the stored image).
    #
    # These two stencils were WRONG in the first version (2026-12-01): each
    # mixed a column of one axis with a column of the other, so a vertical
    # stone edge produced a slope in the v axis too. Every stone came out
    # leaning diagonally, which with the doubled shading read as small
    # craters with lit rims (the owner, Berlin). A gradient has to read one
    # axis at a time:
    #   u: [ -1 0 +1 ; -2 0 +2 ; -1 0 +1 ] / 8
    #   v: [ -1 -2 -1 ;  0 0  0 ; +1 +2 +1 ] / 8
    padded = np.pad(lum, 1, mode="wrap")
    gx = ((padded[:-2, 2:] + 2 * padded[1:-1, 2:] + padded[2:, 2:])
          - (padded[:-2, :-2] + 2 * padded[1:-1, :-2] + padded[2:, :-2])) / 8.0
    gz = ((padded[2:, :-2] + 2 * padded[2:, 1:-1] + padded[2:, 2:])
          - (padded[:-2, :-2] + 2 * padded[:-2, 1:-1] + padded[:-2, 2:])) / 8.0
    # The texel's own pitch, so `strength` means the same thing at any size.
    # `--strength` 0.8 makes a full black-to-white edge lean about 45 degrees.
    scale = strength * size / 1024.0 * 12.0
    # `-gx`, `+gz`: the height's normal is `(-dh/du, -dh/dv, 1)`, and the
    # stored image's rows run the other way from the texture's `v` (every
    # loader here flips on load, `flipY`), so the v axis changes sign once.
    nx, nz = -gx * scale, gz * scale
    inv = 1.0 / np.sqrt(nx * nx + nz * nz + 1.0)
    # AO in the alpha channel: a texel is in a crevice where its surroundings
    # stand higher than it does, at three scales at once — the joints between
    # stones (a couple of texels), the shadowed hollows of the rubble bank
    # (six) and the dip a whole patch of stones sits in (about eighteen).
    # Packed into the normal map's own alpha so the ground pays one fetch, not
    # two. It is what makes the joints read dark instead of the whole surface
    # shading evenly: relief without occlusion looks like painted volume.
    ao = np.ones_like(lum)
    for radius, weight in ((2, 0.55), (6, 0.30), (16, 0.15)):
        higher = np.clip(box_blur(lum, radius) - lum, 0.0, None)
        ao -= weight * np.clip(higher / AO_UNIT, 0.0, 1.0)
    ao = np.clip(ao, AO_FLOOR, 1.0)
    # Stored RELATIVE to its own mean (2026-12-03), so the ground keeps its
    # brightness: the first version stored the raw term (mean 0.89 on Berlin)
    # and faded it out with distance, which drew the near ground about 7 %
    # darker than the far — a dark disc that followed the camera — and darker
    # than retail's combine everywhere. Relative, a joint is still dark and a
    # stone's top a touch brighter, the average is 1, and the texture's own
    # mip chain averages it to 1 far out, with no fade needed. Stored over
    # AO_HEADROOM so the brighter-than-mean texels fit in a byte; the shader
    # multiplies it back (`level-shading.js` `bindTerrainDetail`).
    ao = np.clip(ao / max(float(ao.mean()), 1e-3) / AO_HEADROOM, 0.0, 1.0)
    rgba = np.stack(((nx * inv) * 0.5 + 0.5, (nz * inv) * 0.5 + 0.5,
                     inv * 0.5 + 0.5, ao), axis=-1)
    data = np.clip(rgba * 255.0 + 0.5, 0, 255).astype(np.uint8)
    from io import BytesIO
    out = BytesIO()
    Image.fromarray(data, "RGBA").save(out, format="PNG", optimize=True)
    return out.getvalue()


def patch_level(level_dir: Path, *, size: int, strength: float,
                dry_run: bool) -> dict:
    """Write the level's normal map and point its `terrainDetail` key at it."""
    scene = level_dir / "scene.json"
    original = scene.read_text()
    report = json.loads(original)
    detail = report.get("terrainDetail")
    if not isinstance(detail, dict) or not detail.get("image"):
        return {"level": level_dir.name, "skipped": "no terrainDetail.image"}
    source = level_dir / detail["image"]
    if not source.is_file():
        return {"level": level_dir.name, "skipped": f"missing {detail['image']}"}
    data = normal_map(source, size, strength)
    if data is None:
        return {"level": level_dir.name, "skipped": f"unreadable {detail['image']}"}
    target = level_dir / "terrain" / NAME
    changed = not target.is_file() or target.read_bytes() != data
    old = detail.get("normal")
    detail["normal"] = "terrain/" + NAME
    text = scene_layers.dump_like(report, original)
    scene_changed = text != original
    if not dry_run:
        if changed:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        if scene_changed:
            tmp = scene.with_suffix(".json.tmp")
            tmp.write_text(text)
            tmp.replace(scene)
    return {"level": level_dir.name, "image": source.name,
            "normal": f"{len(data) / 1024:.0f} KiB",
            "changed": changed, "scene": scene_changed,
            "was": old, "dry-run": dry_run}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("levels", nargs="*", help="level directory names")
    ap.add_argument("--tree", type=Path, default=DEFAULT_TREE,
                    help=f"the maps tree (default {DEFAULT_TREE})")
    ap.add_argument("--all", action="store_true",
                    help="every level in the tree that has a scene.json")
    ap.add_argument("--size", type=int, default=512,
                    help="normal map side, px (default 512)")
    ap.add_argument("--strength", type=float, default=0.8,
                    help="tilt a unit luminance gradient buys (default 0.8)")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)
    tree = args.tree.expanduser()
    if not tree.is_dir():
        sys.exit(f"no maps tree at {tree}")
    levels = [tree / name for name in args.levels]
    if args.all or not args.levels:
        levels = sorted(p.parent for p in tree.glob("*/scene.json"))
    if not levels:
        sys.exit(f"no levels under {tree}")
    wrote = 0
    for level_dir in levels:
        if not (level_dir / "scene.json").is_file():
            print(f"{level_dir.name}: no scene.json", file=sys.stderr)
            continue
        result = patch_level(level_dir, size=args.size, strength=args.strength,
                             dry_run=args.dry_run)
        if "skipped" in result:
            print(f"{result['level']}: skipped ({result['skipped']})", file=sys.stderr)
            continue
        wrote += 1
        state = "wrote" if result["changed"] else "kept"
        scene = "scene.json updated" if result["scene"] else "scene.json unchanged"
        print(f"{result['level']}: {state} {result['normal']} from "
              f"{result['image']}, {scene}")
    print(f"{wrote} level(s){' (dry run)' if args.dry_run else ''} [{NAME}]")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
