"""Export the pictures the expansion packs (Road to Rome, Secret Weapons) bring
that the base game does not have, for the owner to upscale 4x.

    python3 export_packs.py <viewer-4x> <viewer> <out folder>   (DRY=1: plan only)

What counts as new:
- A texture-store file (`textures/xx/<hash>.webp`) that a pack's models,
  first-person rigs, kit parts, effects or level scenes use, and no vanilla
  file in viewer-4x does. One vanilla uses already has its 4x copy at that path.
- A pack's own HUD, loading, spotting and tree pictures, unless they have
  the same pixels as one of vanilla's originals (`viewer/maps/_shared`, which
  holds the original size).
- Each pack level's terrain, sky, water and minimap pictures. Terrain data
  (heightmap, materials, shade, shadowbits) is left out, as it was for
  vanilla, and so are the lightmaps (the owner, 2026-11-12: soft baked
  shadows that 4x mostly smooths, 1,609 of the 3,380 files; `LIGHTMAPS=1`
  puts them back).

Same pixels are written once, with every path that uses them in
`sources.json` (what an install writes back to) and every user in
`manifest.csv`. Opaque colour pictures larger than 64x64 are JPG (quality
95, no chroma subsampling), the rest lossless PNG, as `export_rest.py`.
"""
import collections, glob, hashlib, json, os, re, shutil, struct, sys
from concurrent.futures import ProcessPoolExecutor
from PIL import Image

V, V0, OUT = sys.argv[1:4]
DRY = os.environ.get('DRY') == '1'
LIGHTMAPS = os.environ.get('LIGHTMAPS') == '1'
PACKS = {'xpack1': 'road-to-rome', 'xpack2': 'secret-weapons'}
TERRAIN_DATA = re.compile(r'height|material|shade|shadowbits|normal|depth', re.I)


def glb_json(p):
    with open(p, 'rb') as f:
        head = f.read(20)
        n = struct.unpack('<I', head[12:16])[0]
        return json.loads(f.read(n))


def store_refs(glb):
    """The store files a glb's images point at (by `textures/xx/name`)."""
    out = []
    for im in glb_json(glb).get('images', []):
        uri = im.get('uri', '')
        m = re.search(r'textures/([0-9a-f]{2}/[0-9a-f]+\.\w+)$', uri)
        if m:
            out.append((m.group(1), im.get('name') or os.path.basename(uri)))
    return out


def px_hash(path):
    with Image.open(path) as im:
        im = im.convert('RGBA')
        return hashlib.sha1(im.tobytes() + repr(im.size).encode()).hexdigest()


# ---- What vanilla already uses ------------------------------------------------
vanilla_glbs = [p for p in glob.glob(os.path.join(V, 'models', '**', '*.glb'), recursive=True)
                if '/mods/' not in p]
vanilla_glbs += [p for p in glob.glob(os.path.join(V, 'maps', '**', '*.glb'), recursive=True)
                 if '/mods/' not in p]
vanilla_store = set()
for p in vanilla_glbs:
    try:
        vanilla_store.update(k for k, _ in store_refs(p))
    except Exception as exc:   # a broken glb is reported, not fatal
        print('unreadable', p, exc)
print('vanilla glbs', len(vanilla_glbs), 'store files they use', len(vanilla_store))

vanilla_shared = os.path.join(V0, 'maps', '_shared')
vanilla_px = set()
for sub in ('hud', 'load', 'spotting', 'trees'):
    for f in glob.glob(os.path.join(vanilla_shared, sub, '**', '*.*'), recursive=True):
        if f.endswith(('.png', '.webp', '.jpg')) and '/fonts/' not in f:
            vanilla_px.add(px_hash(f))
print('vanilla shared pictures', len(vanilla_px))

# ---- Collect the packs' references --------------------------------------------
items = []   # {folder, name, src, path (what an install replaces), user, kind}


def add(folder, name, src, path, user, kind='colour'):
    items.append({'folder': folder, 'name': name, 'src': src, 'path': path, 'user': user, 'kind': kind})


for pack, label in PACKS.items():
    M = os.path.join(V, 'models', 'mods', pack)
    MP = os.path.join(V, 'maps', 'mods', pack)
    kits = json.load(open(os.path.join(M, 'kits.json')))['kits']
    soldiers = {s.lower() for k in kits for s in k.get('soldiers', [])}
    weapons = {(i if isinstance(i, str) else i.get('template', '')).lower() for k in kits for i in k.get('items', [])}

    def take_store(glb, folder, user):
        for key, name in store_refs(glb):
            if key in vanilla_store:
                continue
            f = folder
            if f.endswith('/buildings-props-and-vehicles') and re.match(r'Tx\d+x\d+$', name):
                f = f.rsplit('/', 1)[0] + '/terrain'   # the terrain's colour tiles
            add(f, name, os.path.join(V, 'textures', key), 'textures/' + key, user)

    for p in sorted(glob.glob(os.path.join(M, '*.glb'))):
        fn = os.path.basename(p)
        parts = fn[:-4].split('.')
        base = parts[0].lower()
        if '.kit' in fn.lower() or base in soldiers:
            folder = f'{label}/units/soldiers-and-kit'
        elif base in weapons and len(parts) == 1:
            folder = f'{label}/units/weapons-and-equipment'
        else:
            folder = f'{label}/units/vehicles'
        user = parts[0] + ''.join(f' [{x}]' for x in parts[1:] if x not in ('kit',))
        take_store(p, folder, f'{label}: {user}')
    for p in sorted(glob.glob(os.path.join(M, 'viewmodels', '**', '*.glb'), recursive=True)):
        stem = os.path.basename(p).split('.')[0]
        take_store(p, f'{label}/units/first-person', f'{label}: {stem.replace("__", " / ")} (first person)')
    for p in sorted(glob.glob(os.path.join(MP, '_shared', '*.glb'))):
        take_store(p, f'{label}/effects', f'{label}: {os.path.basename(p)}')

    levels = sorted(d for d in os.listdir(MP) if os.path.isfile(os.path.join(MP, d, 'scene.glb')))
    for lvl in levels:
        L = os.path.join(MP, lvl)
        take_store(os.path.join(L, 'scene.glb'), f'{label}/levels/{lvl}/buildings-props-and-vehicles',
                   f'{label}: {lvl}')
        for sub in ('terrain', 'sky', 'water', 'minimap') + (('lightmaps',) if LIGHTMAPS else ()):
            for f in sorted(glob.glob(os.path.join(L, sub, '*.png'))):
                if sub == 'terrain' and TERRAIN_DATA.search(os.path.basename(f)):
                    continue
                add(f'{label}/levels/{lvl}/{sub}', os.path.basename(f), f,
                    os.path.relpath(f, V), f'{label}: {lvl} {sub}')

    S = os.path.join(MP, '_shared')
    for sub, dest in (('hud', 'hud'), ('load', 'hud/loading-and-briefing'),
                      ('spotting', 'hud/scopes-and-binoculars'), ('trees', 'levels/_shared/trees')):
        for f in sorted(glob.glob(os.path.join(S, sub, '**', '*.*'), recursive=True)):
            if not f.endswith(('.png', '.webp', '.jpg')) or '/fonts/' in f:
                continue
            rel = os.path.relpath(f, os.path.join(S, sub))
            folder = f'{label}/{dest}'
            if sub == 'hud' and os.path.dirname(rel):
                folder += '/' + os.path.dirname(rel).replace('/', '-')
            add(folder, os.path.basename(f), f, os.path.relpath(f, V), f'{label}: {sub}/{rel}', 'hud')

print('references', len(items))


# ---- Decode, drop vanilla's, dedupe, choose the format, write --------------------
def analyse(src):
    with Image.open(src) as im:
        im.load()
        rgba = im.convert('RGBA')
        h = hashlib.sha1(rgba.tobytes() + repr(im.size).encode()).hexdigest()
        r, g, b, a = rgba.split()
        return src, h, im.size, a.getextrema()[0], r.tobytes() == g.tobytes() == b.tobytes()


srcs = sorted({it['src'] for it in items if os.path.exists(it['src'])})
missing = sorted({it['src'] for it in items if not os.path.exists(it['src'])})
with ProcessPoolExecutor(max_workers=8, mp_context=__import__("multiprocessing").get_context("fork")) as ex:
    info = {s: rest for s, *rest in ex.map(analyse, srcs, chunksize=16)}

entries = collections.OrderedDict()
dropped = collections.Counter()
for it in items:
    if it['src'] not in info:
        continue
    h, size, a_min, grey = info[it['src']]
    if it['kind'] == 'hud' and h in vanilla_px:
        dropped['same as vanilla HUD'] += 1
        continue
    e = entries.get(h)
    if e:
        for k, v in (('users', it['user']), ('names', it['name']), ('paths', it['path'])):
            if v not in e[k]:
                e[k].append(v)
        continue
    entries[h] = {'folder': it['folder'], 'name': it['name'], 'names': [it['name']], 'src': it['src'],
                  'paths': [it['path']], 'users': [it['user']], 'kind': it['kind'],
                  'size': size, 'a_min': a_min, 'grey': grey}

# Used by both packs: one copy, under both-packs/. A level picture used on
# more than one level goes to that pack's (or both packs') levels/_shared.
for e in entries.values():
    packs = {u.split(':')[0] for u in e['users']}
    rest = e['folder'].split('/', 1)[1]
    m = re.match(r'levels/([^/]+)/(.+)$', rest)
    if m and m.group(1) != '_shared':
        lv = {re.match(r'[^:]+: (\S+)', u).group(1) for u in e['users'] if re.match(r'[^:]+: \S+', u)}
        if len(lv) > 1:
            rest = f'levels/_shared/{m.group(2)}'
    e['folder'] = ('both-packs' if len(packs) > 1 else e['folder'].split('/', 1)[0]) + '/' + rest


def fmt(e):
    w, hgt = e['size']
    if e['a_min'] < 255 or w * hgt <= 64 * 64:
        return 'png'
    return 'jpg'


seen = collections.Counter()
plan = []
for e in entries.values():
    base = re.sub(r'\.(dds|tga|png|bmp|jpg|webp)$', '', os.path.basename(e['name']), flags=re.I)
    base = re.sub(r'[^A-Za-z0-9._-]', '_', base) or 'image'
    k = (e['folder'], base.lower())
    seen[k] += 1
    if seen[k] > 1:
        base += f'_{seen[k]}'
    e['file'] = f'{base}.{fmt(e)}'
    plan.append(e)

print('missing sources', len(missing), missing[:5])
print('dropped', dict(dropped))
print('files', len(plan), collections.Counter(e['file'].rsplit('.', 1)[1] for e in plan))
print('by folder', collections.Counter('/'.join(e['folder'].split('/')[:3]) for e in plan).most_common(40))
if DRY:
    sys.exit()


def write(e):
    dst = os.path.join(OUT, e['folder'], e['file'])
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with Image.open(e['src']) as im:
        im.load()
        if dst.endswith('.jpg'):
            im.convert('L' if e['grey'] else 'RGB').save(dst, 'JPEG', quality=95, subsampling=0, optimize=True)
        else:
            if im.mode not in ('RGBA', 'RGB', 'L', 'LA', 'P'):
                im = im.convert('RGBA')
            if e['a_min'] == 255 and im.mode in ('RGBA', 'LA'):
                im = im.convert('L' if e['grey'] else 'RGB')
            im.save(dst, 'PNG', optimize=True)
    return os.path.getsize(dst)


if os.path.exists(OUT):
    shutil.rmtree(OUT)
os.makedirs(OUT)
with ProcessPoolExecutor(max_workers=8, mp_context=__import__("multiprocessing").get_context("fork")) as ex:
    sizes = list(ex.map(write, plan, chunksize=8))
with open(os.path.join(OUT, 'manifest.csv'), 'w') as f:
    f.write('folder,file,original name,width,height,transparency,used by\n')
    for e in plan:
        w, hgt = e['size']
        f.write(f'{e["folder"]},{e["file"]},"{"; ".join(e["names"])}",{w},{hgt},'
                f'{"yes" if e["a_min"] < 255 else "no"},"{"; ".join(e["users"])}"\n')
json.dump({f'{e["folder"]}/{e["file"]}': {'paths': e['paths'], 'size': list(e['size'])} for e in plan},
          open(os.path.join(OUT, 'sources.json'), 'w'), indent=1)
print('bytes', sum(sizes))
