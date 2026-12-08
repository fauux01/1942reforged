"""Give the 4x textures' half-see-through texels their original colour back.

The installs (`install_rest4x.py`, `install_packs4x.py`) put the original
colour back only under texels the upscale left fully transparent. Gigapixel
also fills the soft, half-transparent edge of a sprite with near-white noise,
and the leaf sprites, authored dark for the engine's MODULATE2X and drawn
unlit (`tree-foliage.js` `patchSpriteMaterial`), doubled that to a pale glow:
the owner's "trees seem to be very bright at night scenes" (2026-11-12).

Here every 4x texture with an original to compare against, and with alpha
under 255 anywhere, keeps its own alpha; its colour is the original's enlarged
(Lanczos) where the 4x alpha is below `LO` (fully clear included), its own
where it is `HI` or more, and a smoothstep between.

The original's colour is enlarged as RGB, apart from its alpha (2026-12-04).
Pillow's RGBA resize premultiplies, and where alpha is a few of 255 the colour
it gave back was noise (255/0/0, 0/85/0, 127/127/0). A sprite drawn src ONE
adds its colour whatever its alpha: the Hanomag's damage smoke
(`e_muzs1_I`) drew in red, green and yellow specks. A file changed before is
rebuilt from its backup (the 4x as installed), so a run can be repeated.

    python3 fix_semi_alpha4x.py <viewer-4x> <viewer> <install backup> <out backup>   (DRY=1: count only)

Originals: the install backup (`textures/`, `maps/`, `packs/textures/`,
`packs/maps/`), then the canonical viewer at the same path. Each file changed
is copied to `<out backup>/<path in viewer-4x>` first; copying them back undoes
it.
"""
import os
import shutil
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

LO, HI = 160.0, 250.0


def originals(v4x, viewer, backup):
    """(4x path, original path) for every texture with an original."""
    pairs = {}
    for root, base in ((os.path.join(backup, 'packs'), ''), (backup, '')):
        for sub in ('textures', 'maps'):
            top = os.path.join(root, sub)
            if not os.path.isdir(top):
                continue
            for d, _, files in os.walk(top):
                for f in files:
                    if not f.endswith(('.webp', '.png')):
                        continue
                    src = os.path.join(d, f)
                    rel = os.path.relpath(src, root)
                    tgt = os.path.join(v4x, rel)
                    if os.path.exists(tgt) and tgt not in pairs:
                        pairs[tgt] = src
    # The first install (Berlin) kept no backup; the canonical viewer holds
    # those originals at the same store path.
    store = os.path.join(v4x, 'textures')
    for d, _, files in os.walk(store):
        for f in files:
            tgt = os.path.join(d, f)
            if tgt in pairs or not f.endswith('.webp'):
                continue
            src = os.path.join(viewer, os.path.relpath(tgt, v4x))
            if os.path.exists(src):
                pairs[tgt] = src
    return sorted(pairs.items())


def fix(job):
    tgt, src, out_backup, v4x, dry = job
    try:
        rel = os.path.relpath(tgt, v4x)
        keep = os.path.join(out_backup, rel)
        # The 4x as installed: an earlier run's backup if there is one.
        base = keep if os.path.exists(keep) else tgt
        with Image.open(base) as im:
            if 'A' not in im.getbands() and im.mode not in ('P', 'LA'):
                return None
            up = np.asarray(im.convert('RGBA')).astype(np.float32)
        with Image.open(tgt) as im:
            cur = np.asarray(im.convert('RGBA')).astype(np.float32)
        a = up[..., 3]
        semi = a < 255
        if not semi.any() or cur.shape != up.shape:
            return None
        with Image.open(src) as om:
            orig = om.convert('RGBA')
        H, W = a.shape
        big = np.asarray(orig.convert('RGB').resize((W, H), Image.LANCZOS)).astype(np.float32)
        t = np.clip((a - LO) / (HI - LO), 0.0, 1.0)
        w = (t * t * (3.0 - 2.0 * t))[..., None]
        before = up[..., :3][semi].mean(axis=0)
        rgb = big[..., :3] * (1.0 - w) + up[..., :3] * w
        changed = float(np.abs(rgb - cur[..., :3])[semi].mean())
        if np.abs(rgb.round() - cur[..., :3]).max() < 1.0:
            return None
        if dry:
            return (tgt, int(semi.sum()), changed, before.tolist())
        if not os.path.exists(keep):
            os.makedirs(os.path.dirname(keep), exist_ok=True)
            shutil.copy2(tgt, keep)
        out = np.concatenate([rgb, up[..., 3:4]], axis=-1).round().clip(0, 255).astype(np.uint8)
        img = Image.fromarray(out, 'RGBA')
        tmp = tgt + '.tmp'
        if tgt.endswith('.webp'):
            img.save(tmp, 'WEBP', lossless=True, exact=True, quality=50, method=3)
        else:
            img.save(tmp, 'PNG')
        os.replace(tmp, tgt)
        return (tgt, int(semi.sum()), changed, before.tolist())
    except Exception as e:  # noqa: BLE001 — a bad file is reported, not fatal
        return (tgt, -1, 0.0, str(e))


def main():
    v4x, viewer, backup, out_backup = sys.argv[1:5]
    dry = os.environ.get('DRY') == '1'
    pairs = originals(v4x, viewer, backup)
    jobs = [(t, s, out_backup, v4x, dry) for t, s in pairs]
    done, bad = [], []
    with ProcessPoolExecutor() as ex:
        for r in ex.map(fix, jobs, chunksize=8):
            if r is None:
                continue
            (bad if r[1] < 0 else done).append(r)
    print(f'{len(pairs)} paired, {len(done)} {"would change" if dry else "changed"}, {len(bad)} failed')
    for r in sorted(done, key=lambda r: -r[2])[:12]:
        print(f'  {os.path.relpath(r[0], v4x)}  semi texels {r[1]}  mean change {r[2]:.1f}')
    for r in bad[:5]:
        print('  FAILED', r[0], r[3])


if __name__ == '__main__':
    main()
