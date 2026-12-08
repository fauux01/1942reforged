"""Install the owner's 4x art for the expansion packs into viewer-4x.

    python3 install_packs4x.py <export folder> <viewer-4x> <backup folder> <log.json>   (DRY=1: plan only)

The export is `export_packs.py`'s: `manifest.csv` (original size,
transparency), `sources.json` (the viewer-4x paths each picture stands for)
and, beside each picture, Gigapixel's `<name>-4x-low_res-scale-4_00x.<ext>`.

The same rules as `install_rest4x.py`:
- Every file replaced is backed up first (`<backup>/<path in viewer-4x>`);
  `restore_rest4x.py <backup> <viewer-4x>` undoes the install.
- Nothing outside viewer-4x is written. `maps/mods` must be viewer-4x's own
  folders, not the links into `viewer/` the packs were first installed with.
- In-world pictures no larger than 2048 px a side. HUD and loading pictures
  keep the whole 4x, and their original size goes into `hud-4x.js` `SIZES`
  so the HUD draws them at it.
- The menus' pictures (`hud/menu*`) are left alone: the play menus draw them
  at their own pixel size and do not load `hud-4x.js`.
- Transparent pictures keep the original colour under their see-through
  pixels, and a one-colour sprite keeps its own colour, enlarged.
- A target no longer at the original size (already installed) is skipped,
  so a second run changes nothing.
"""
import csv, json, multiprocessing, os, re, shutil, sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None

EXP, V, BAK, OUTLOG = sys.argv[1:5]
DRY = os.environ.get('DRY') == '1'
V = os.path.realpath(V)
CAP = 2048
SUFFIX = '-4x-low_res-scale-4_00x'
HUD_DIRS = ('/_shared/hud/', '/_shared/load/', '/_shared/spotting/')

sources = json.load(open(os.path.join(EXP, 'sources.json')))
rows = list(csv.DictReader(open(os.path.join(EXP, 'manifest.csv'))))
jobs, skipped = [], Counter()
for r in rows:
    key = f"{r['folder']}/{r['file']}"
    if '/hud/menu' in '/' + r['folder']:
        skipped['menu pictures (drawn at their own size)'] += 1
        continue
    stem = os.path.join(EXP, r['folder'], r['file'].rsplit('.', 1)[0]) + SUFFIX
    ups = [stem + e for e in ('.png', '.jpg', '.jpeg', '.webp') if os.path.exists(stem + e)]
    if len(ups) != 1:
        skipped['no 4x file'] += 1
        continue
    w, h = int(r['width']), int(r['height'])
    with Image.open(ups[0]) as im:
        if im.size != (4 * w, 4 * h):
            skipped['not 4x'] += 1
            continue
    targets = []
    for rel in sources[key]['paths']:
        t = os.path.join(V, rel)
        if not os.path.realpath(t).startswith(V + '/'):
            skipped['target outside viewer-4x (a link into viewer/)'] += 1
            continue
        if not os.path.exists(t):
            skipped['target missing'] += 1
            continue
        with Image.open(t) as cur:
            if cur.size != (w, h):
                skipped['already installed'] += 1
                continue
        targets.append(t)
    if targets:
        jobs.append({'up': ups[0], 'targets': targets, 'size': [w, h], 'alpha': r['transparency'] == 'yes',
                     'hud': any(d in t for t in targets for d in HUD_DIRS), 'file': key})

print('pictures', len(jobs), 'files', sum(len(j['targets']) for j in jobs),
      'hud', sum(1 for j in jobs if j['hud']))
print('skipped', dict(skipped))


def colour_fix(up_rgba, orig_rgba):
    """`install_rest4x.py`'s: the upscaler fills see-through pixels with noise."""
    W, H = up_rgba.size
    # Colour and alpha enlarged apart: Pillow's RGBA resize premultiplies, and
    # where alpha is a few of 255 the colour it gives back is noise (255/0/0,
    # 0/85/0), which a sprite drawn src ONE adds whole (2026-12-04, the
    # half-track's damage smoke in coloured specks).
    big = np.dstack([np.asarray(orig_rgba.convert('RGB').resize((W, H), Image.LANCZOS)),
                     np.asarray(orig_rgba.getchannel('A').resize((W, H), Image.LANCZOS))])
    u = np.asarray(up_rgba).copy()
    o = np.asarray(orig_rgba)
    vis = o[..., 3] > 8
    flat = vis.sum() > 0 and all(o[..., c][vis].std() < 6 for c in range(3))
    if flat:
        u[..., :3] = big[..., :3]
    else:
        hidden = u[..., 3] == 0
        u[..., :3][hidden] = big[..., :3][hidden]
    return Image.fromarray(u, 'RGBA'), flat


def install(job):
    out = []
    with Image.open(job['up']) as im:
        im.load()
        src = im.convert('RGBA') if job['alpha'] else im.convert('RGB')
    w0, h0 = job['size']
    for t in job['targets']:
        rel = os.path.relpath(t, V)
        bak = os.path.join(BAK, rel)
        if not os.path.exists(bak):
            os.makedirs(os.path.dirname(bak), exist_ok=True)
            shutil.copy2(t, bak)
        img, flat = src, False
        if job['alpha']:
            with Image.open(bak) as o:
                img, flat = colour_fix(src, o.convert('RGBA'))
        hud = any(d in t for d in HUD_DIRS)
        if not hud and max(img.size) > CAP:
            k = CAP / max(img.size)
            img = img.resize((max(1, round(img.size[0] * k)), max(1, round(img.size[1] * k))), Image.LANCZOS)
        tmp = t + '.tmp4x'
        if t.endswith('.webp'):
            if job['alpha']:
                img.save(tmp, 'WEBP', lossless=True, exact=True, quality=60, method=4)
            else:
                img.save(tmp, 'WEBP', quality=92, method=4)
        elif t.endswith('.png'):
            img.save(tmp, 'PNG', compress_level=6)
        elif t.endswith(('.jpg', '.jpeg')):
            img.convert('RGB').save(tmp, 'JPEG', quality=95, subsampling=0)
        else:
            raise ValueError(t)
        os.replace(tmp, t)
        out.append((rel, list(img.size), os.path.getsize(t), bool(flat), hud, [w0, h0]))
    return out


if __name__ == '__main__':
    if DRY:
        sys.exit()
    written = []
    with ProcessPoolExecutor(max_workers=8, mp_context=multiprocessing.get_context('fork')) as ex:
        for res in ex.map(install, jobs, chunksize=2):
            written.extend(res)
    json.dump(written, open(OUTLOG, 'w'))
    # The HUD's own pictures draw at their original size (hud-4x.js). Read
    # off the backups, which hold every original this install replaced, so a
    # second run (which writes nothing) still finds them all.
    path = os.path.join(V, 'hud-4x.js')
    js = open(path).read()
    m = re.search(r'const SIZES = (\{.*?\});', js)
    sizes = json.loads(m.group(1))
    added = 0
    for root, _, files in os.walk(BAK):
        for f in files:
            rel = os.path.relpath(os.path.join(root, f), BAK)
            k = '/' + rel
            if not any(d in k for d in HUD_DIRS) or k in sizes:
                continue
            with Image.open(os.path.join(root, f)) as o:
                sizes[k] = list(o.size)
            added += 1
    js = js[:m.start(1)] + json.dumps(sizes, separators=(',', ':')) + js[m.end(1):]
    open(path, 'w').write(js)
    print('written', len(written), 'files,', round(sum(r[2] for r in written) / 1e6), 'MB;',
          'one-colour sprites given their own colour:', sum(1 for r in written if r[3]),
          '; hud-4x.js SIZES +', added, '->', len(sizes))
