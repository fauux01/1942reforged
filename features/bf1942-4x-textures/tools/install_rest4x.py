"""Install the owner's 4x art for everything outside Berlin into viewer-4x.

Every file replaced is backed up first (BAK/<path in viewer-4x>), so the whole
install can be undone with restore_rest4x.py.
"""
import collections, json, multiprocessing, os, re, shutil, struct, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None

PLAN, USER, V, BAK, OUTLOG = sys.argv[1:6]
DRY = os.environ.get('DRY') == '1'
V = os.path.realpath(V)

SKIP_FOLDERS = ('hud/menus', 'hud/map-thumbnails')      # the play/ menus draw these at their own pixel size
DATA = re.compile(r'^(heightmap|materials|shade|shadowbits)\.', re.I)   # read as numbers, not pictures
HALF = ('/hud/optics/',)
CAP = 2048                                                # in-world textures: no side over 2048 (GPU memory)                                  # 1820x1024 overlays: 2x is plenty for a 4K screen

hud4x = open(os.path.join(V, 'hud-4x.js')).read()
SIZES = json.loads(re.search(r'const SIZES = (\{.*?\});', hud4x).group(1))

plan = json.load(open(PLAN))
jobs, skipped = [], collections.Counter()
for e in plan:
    if e['folder'].startswith(SKIP_FOLDERS): skipped['menus/thumbnails (play menus)'] += 1; continue
    if e['folder'].endswith('terrain/maps') and DATA.match(e['file']): skipped['terrain data maps'] += 1; continue
    up = os.path.join(USER, e['folder'], e['file'])
    if not os.path.exists(up): skipped['no file'] += 1; continue
    with Image.open(up) as im: usz = im.size
    w, h = e['size']
    if usz != (4 * w, 4 * h): skipped['not upscaled yet'] += 1; continue
    if not e['folder'].startswith(('hud/',)) and max(w, h) >= CAP: skipped['already 2048 or larger'] += 1; continue
    targets = []
    for t in e['all']:
        if t.startswith('blob:'): skipped['target inside a glb'] += 1; continue
        t = os.path.realpath(t if os.path.isabs(t) else os.path.join(os.path.dirname(V), t))
        if not t.startswith(V + '/'): continue
        rel = '/' + os.path.relpath(t, V)
        if rel in SIZES: skipped['already 4x (Berlin HUD)'] += 1; continue
        with Image.open(t) as cur:
            if cur.size != (w, h): skipped['already 4x'] += 1; continue
        ref = os.path.join(os.path.dirname(V), 'viewer', rel.lstrip('/'))
        if os.path.exists(ref):
            with Image.open(ref) as r0:
                if r0.size != (w, h): skipped['already 4x (larger than the original game)'] += 1; continue
        targets.append(t)
    if not targets: continue
    hud = any('/maps/_shared/hud/' in t or '/maps/_shared/spotting/' in t for t in targets)
    jobs.append({'up': up, 'targets': sorted(set(targets)), 'size': [w, h], 'alpha': e['a_min'] < 255,
                 'half': any(x in t for t in targets for x in HALF), 'hud': hud, 'file': f"{e['folder']}/{e['file']}"})

# The level bakes' own copies of the placed vehicles' textures (capped by the bake), by name.
by_name = collections.defaultdict(list)
for e in plan:
    if e['folder'].startswith('units/'):
        for n in e['names']: by_name[n.lower()].append(e)
done = {t for j in jobs for t in j['targets']}
spawner = 0
for lvl in sorted(os.listdir(os.path.join(V, 'maps'))):
    sp = os.path.join(V, 'maps', lvl, 'scene.glb')
    if lvl == 'berlin' or not os.path.isfile(sp): continue
    b = open(sp, 'rb').read(); L = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + L])
    nodes, meshes, mats, texs, imgs = j['nodes'], j['meshes'], j.get('materials', []), j.get('textures', []), j.get('images', [])
    def tex_img(t):
        t = texs[t]; return t.get('source', t.get('extensions', {}).get('EXT_texture_webp', {}).get('source'))
    used = set()
    def mat_imgs(mi):
        out = set()
        def walk(o):
            if isinstance(o, dict):
                if isinstance(o.get('index'), int) and len(o) <= 3: out.add(tex_img(o['index']))
                for v in o.values(): walk(v)
            elif isinstance(o, list):
                for v in o: walk(v)
        walk({k: v for k, v in mats[mi].items() if k != 'name'}); return out
    def visit(i):
        n = nodes[i]
        if 'mesh' in n:
            for p in meshes[n['mesh']]['primitives']:
                if 'material' in p: used.update(mat_imgs(p['material']))
        for c in n.get('children', []): visit(c)
    for r in j['scenes'][0]['nodes']:
        if nodes[r].get('extras', {}).get('kind') == 'spawners': visit(r)
    for im in sorted(x for x in used if x is not None):
        if 'uri' not in imgs[im]: continue
        cands = by_name.get((imgs[im].get('name') or '').lower(), [])
        if len(cands) != 1: continue
        e = cands[0]
        target = os.path.realpath(os.path.join(V, 'maps', lvl, imgs[im]['uri']))
        if target in done: continue
        up = os.path.join(USER, e['folder'], e['file'])
        if not os.path.exists(up): continue
        with Image.open(up) as u, Image.open(target) as cur:
            if u.size != (4 * e['size'][0], 4 * e['size'][1]): continue
            if cur.size[0] > e['size'][0]: continue          # already as large as the original or larger
        done.add(target); spawner += 1
        jobs.append({'up': up, 'targets': [target], 'size': list(cur.size), 'alpha': e['a_min'] < 255,
                     'half': False, 'hud': False, 'file': f"{e['folder']}/{e['file']} (placed copy, {lvl})", 'orig_size': e['size']})

print('images', len(jobs), 'files', sum(len(j['targets']) for j in jobs), 'placed-vehicle copies', spawner)
print('skipped', dict(skipped))
if DRY: sys.exit()


def colour_fix(up_rgba, orig_rgba):
    """The upscaler fills see-through pixels with noise. A sprite whose shape is
    all in its transparency (one colour throughout) keeps its own colour,
    enlarged; any other keeps the upscaled colour where it shows and the
    original's underneath where it does not."""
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
    w0, h0 = job.get('orig_size', job['size'])
    flat = False
    for t in job['targets']:
        rel = os.path.relpath(t, V)
        bak = os.path.join(BAK, rel)
        if not os.path.exists(bak):
            os.makedirs(os.path.dirname(bak), exist_ok=True)
            shutil.copy2(t, bak)
        img = src
        if job['alpha']:
            with Image.open(bak) as o:
                o = o.convert('RGBA')
                if o.size != (w0, h0): o = o.resize((w0, h0), Image.LANCZOS)
                img, flat = colour_fix(src, o)
        if job['half']:
            img = img.resize((2 * w0, 2 * h0), Image.LANCZOS)
        elif not job['hud'] and '/maps/_shared/load/' not in t and max(img.size) > CAP:
            k = CAP / max(img.size)
            img = img.resize((max(1, round(img.size[0] * k)), max(1, round(img.size[1] * k))), Image.LANCZOS)
        tmp = t + '.tmp4x'
        if t.endswith('.webp'):
            if job['alpha']: img.save(tmp, 'WEBP', lossless=True, exact=True, quality=60, method=4)
            else: img.save(tmp, 'WEBP', quality=92, method=4)
        elif t.endswith('.png'):
            img.save(tmp, 'PNG', compress_level=6)
        elif t.endswith(('.jpg', '.jpeg')):
            img.convert('RGB').save(tmp, 'JPEG', quality=95, subsampling=0)
        else:
            raise ValueError(t)
        os.replace(tmp, t)
        out.append((rel, list(img.size), os.path.getsize(t), flat, job['hud'], [w0, h0]))
    return out


if __name__ == '__main__':
    written = []
    ctx = multiprocessing.get_context('fork')
    with ProcessPoolExecutor(max_workers=6, mp_context=ctx) as ex:
        for res in ex.map(install, jobs, chunksize=2):
            written.extend(res)
    json.dump(written, open(OUTLOG, 'w'))
    print('written', len(written), 'files,', round(sum(r[2] for r in written) / 1e6), 'MB;',
          'one-colour sprites given their own colour:', sum(1 for r in written if r[3]))
