"""Export every texture of the game outside what the Berlin zips already hold.

Opaque colour pictures are written as JPG (quality 95, no chroma subsampling);
anything with transparency, and the data images the game reads as numbers
(heightmap, materials, shadowbits, normal and depth maps), stay lossless PNG.
"""
import collections, glob, hashlib, io, json, os, re, shutil, struct, sys, zipfile
from concurrent.futures import ProcessPoolExecutor
from PIL import Image

V = sys.argv[1]            # viewer-4x
OUT = sys.argv[2]          # output folder (emptied first)
BERLIN_ZIPS = sys.argv[3:6]
OLD = sys.argv[6]          # the Berlin export scratch (sources and 4x install records)
M = os.path.join(V, 'models')
SH = os.path.join(V, 'maps/_shared')
DRY = os.environ.get('DRY') == '1'

def glb_json(p):
    b = open(p, 'rb').read()
    L = struct.unpack('<I', b[12:16])[0]
    return json.loads(b[20:20 + L]), b, 20 + L

def px_hash(img):
    im = img.convert('RGBA')
    return hashlib.sha1(im.tobytes() + repr(im.size).encode()).hexdigest()

# ---- What Berlin already has -------------------------------------------------
skip_hash, skip_path = set(), set()
for z in BERLIN_ZIPS:
    with zipfile.ZipFile(z) as zf:
        for n in zf.namelist():
            if n.lower().endswith('.png'):
                with Image.open(io.BytesIO(zf.read(n))) as im: skip_hash.add(px_hash(im))
for f in ('Berlin-units-textures.sources.json', 'Berlin-level-textures.sources.json'):
    for srcs in json.load(open(os.path.join(OLD, f))).values():
        for s in srcs:
            if '/textures/' in '/' + s: skip_path.add(os.path.basename(s))
def store_key(p):
    # A file in the content-addressed store by its hash name; anything else by its full path.
    return os.path.basename(p) if '/textures/' in p else os.path.realpath(p)
for t in json.load(open(os.path.join(OLD, 'installed-4x.json'))): skip_path.add(store_key(t[0]))
for t in json.load(open(os.path.join(OLD, 'installed-4x-spawners.json'))): skip_path.add(store_key(t[0]))
for v in json.load(open(os.path.join(OLD, 'installed-4x-copies.json'))).values():
    for t in v: skip_path.add(store_key(t if isinstance(t, str) else t[0]))
print('berlin pictures', len(skip_hash), 'berlin store files', len(skip_path))

# ---- Collect: (folder, game name, source, user label) ------------------------
items = []   # dicts: folder, name, src (path) or blob, user, kind
def add(folder, name, src, user, kind='colour'):
    items.append({'folder': folder, 'name': name, 'src': src, 'user': user, 'kind': kind})

def glb_images(path, folder_for, user):
    j, b, _ = glb_json(path)
    for i, im in enumerate(j.get('images', [])):
        name = im.get('name') or os.path.basename(im.get('uri', f'image{i}'))
        if 'uri' in im:
            src = os.path.normpath(os.path.join(os.path.dirname(path), im['uri']))
        else:   # embedded in the glb's binary chunk
            bv = j['bufferViews'][im['bufferView']]
            L = struct.unpack('<I', b[12:16])[0]
            off = 20 + L + 8 + bv.get('byteOffset', 0)
            src = ('blob', path, i, b[off:off + bv['byteLength']])
        f = folder_for(name)
        if f: add(f, name, src, user)

SLEEVE_HAND = re.compile(r'sleeve|hand', re.I)
kits = json.load(open(os.path.join(M, 'kits.json')))['kits']
soldiers = {s.lower() for k in kits for s in k['soldiers']}
weapons = {i['template'].lower() for k in kits for i in k['items']}
worn = {os.path.basename(w['glb']).lower() for k in kits for w in k['worn']}
pickups = {os.path.basename(k['pickup']['glb']).lower() for k in kits if k['pickup'].get('glb')}

for p in sorted(glob.glob(os.path.join(M, '*.glb'))):
    fn = os.path.basename(p); stem = fn[:-4]; base = stem.split('.')[0].lower()
    parts = stem.split('.')
    if fn.lower() in worn or fn.lower() in pickups or '.kit' in fn.lower() or base in soldiers:
        folder = 'units/soldiers-and-kit'
    elif base in weapons and len(parts) == 1:
        folder = 'units/weapons-and-equipment'
    else:
        folder = 'units/vehicles'
    label = parts[0]
    extra = [x for x in parts[1:]]
    if 'cockpit' in extra: label += ' (first-person interior)'
    if 'wreck' in extra: label += ' (wreck)'
    lv = [x for x in extra if x not in ('cockpit', 'wreck', 'kit')]
    if lv: label += f' [{lv[0]}]'
    glb_images(p, lambda n, f=folder: f, label)

for p in sorted(glob.glob(os.path.join(M, 'viewmodels/**/*.glb'), recursive=True)):
    stem = os.path.basename(p).split('.')[0]
    label = stem.replace('__', ' / ') + (' arms' if '/soldiers/' in p else ' (first person)')
    if '/skins/' in p: label = f'{stem} paint (first person)'
    glb_images(p, lambda n: 'units/first-person-arms' if SLEEVE_HAND.search(n) else
               'units/vehicles' if re.search(r'(^|/)1p_|inter', n, re.I) else 'units/weapons-and-equipment', label)

for p in sorted(glob.glob(os.path.join(SH, '*.glb'))):
    glb_images(p, lambda n: 'effects', os.path.basename(p)[:-4])

# Levels: everything but Berlin (its own zip) and the placed vehicles.
def tex_img(texs, t):
    t = texs[t]
    return t.get('source', t.get('extensions', {}).get('EXT_texture_webp', {}).get('source'))
LEVEL_FOLDER = {'static': 'buildings-and-props', 'terrain': 'terrain', 'sky': 'sky',
                'controlPoints': 'flags', 'flagCloth': 'flags', 'flagClothAlt': 'flags', 'water': 'water'}
levels = sorted(d for d in os.listdir(os.path.join(V, 'maps')) if os.path.isfile(os.path.join(V, 'maps', d, 'scene.glb')) and d != 'berlin')
for lvl in levels:
    L = os.path.join(V, 'maps', lvl)
    j, _, _ = glb_json(os.path.join(L, 'scene.glb'))
    nodes, meshes, mats, texs, imgs = j['nodes'], j['meshes'], j.get('materials', []), j.get('textures', []), j.get('images', [])
    def mat_imgs(mi):
        out = set()
        def walk(o):
            if isinstance(o, dict):
                if isinstance(o.get('index'), int) and len(o) <= 3: out.add(tex_img(texs, o['index']))
                for v in o.values(): walk(v)
            elif isinstance(o, list):
                for v in o: walk(v)
        walk({k: v for k, v in mats[mi].items() if k != 'name'})
        return out
    use = collections.defaultdict(set); users = collections.defaultdict(set)
    def visit(i, cat, tmpl=None):
        n = nodes[i]
        tmpl = tmpl or re.sub(r'_\d+$', '', n.get('name', '')) or None
        if 'mesh' in n:
            for pr in meshes[n['mesh']]['primitives']:
                if 'material' in pr:
                    for im in mat_imgs(pr['material']):
                        use[im].add(cat)
                        if tmpl: users[im].add(tmpl)
        for c in n.get('children', []): visit(c, cat, tmpl)
    for r in j['scenes'][0]['nodes']:
        visit(r, nodes[r].get('extras', {}).get('kind') or 'static')
    for im, cats in sorted(use.items()):
        if 'spawners' in cats or im is None: continue
        cat = next((c for c in ('static', 'terrain', 'sky', 'controlPoints', 'flagCloth', 'flagClothAlt', 'water') if c in cats), None)
        if cat is None: continue
        if 'uri' not in imgs[im]: continue
        src = os.path.normpath(os.path.join(L, imgs[im]['uri']))
        name = imgs[im].get('name') or f'image{im}'
        for u in sorted(users[im]) or ['']:
            add(f'levels/{lvl}/{LEVEL_FOLDER[cat]}', name, src, f'{lvl}: {u}' if u else lvl)
    for sub, dest, kind in (('terrain', 'terrain/maps', None), ('sky', 'sky/cubemap', 'colour'),
                            ('water', 'water', None), ('lightmaps', 'lightmaps', 'colour'), ('minimap', 'minimap', 'colour')):
        for f in sorted(glob.glob(os.path.join(L, sub, '*.png'))):
            k = kind or ('data' if re.search(r'height|material|shadowbits|normal|depth', f) else 'colour')
            add(f'levels/{lvl}/{dest}', os.path.basename(f), f, f'{lvl} {sub}', k)
for f in sorted(glob.glob(os.path.join(SH, 'trees/*.png'))):
    add('levels/_shared/trees', os.path.basename(f), f, 'trees')

# HUD and menus (no fonts).
for f in sorted(glob.glob(os.path.join(SH, 'hud/**/*.*'), recursive=True)):
    if not f.endswith(('.png', '.webp')) or '/fonts/' in f: continue
    rel = os.path.relpath(f, os.path.join(SH, 'hud'))
    sub = os.path.dirname(rel)
    folder = {'radio': 'hud/radio-callsigns', 'debriefing/textures': 'hud/scoreboard', 'scoreboard': 'hud/scoreboard',
              'optics': 'hud/scopes-and-binoculars', 'menu/thumbnails': 'hud/map-thumbnails',
              'menu/textures': 'hud/menus', 'menu': 'hud/menus', '': 'hud/in-game'}.get(sub, 'hud/' + sub.replace('/', '-'))
    if sub == '' and re.match(r'(binocular|sniper|scout_ring)', os.path.basename(f)): folder = 'hud/scopes-and-binoculars'
    add(folder, os.path.basename(f), f, 'hud/' + rel)
for f in sorted(glob.glob(os.path.join(SH, 'spotting/*.png'))):
    add('hud/scopes-and-binoculars', os.path.basename(f), f, 'spotting')
for f in sorted(glob.glob(os.path.join(SH, 'load/*.*'))):
    if f.endswith(('.png', '.webp')): add('hud/loading-and-briefing', os.path.basename(f), f, 'load/' + os.path.basename(f))

print('references', len(items), collections.Counter(i['folder'].split('/')[0] for i in items))

# ---- Decode, drop Berlin's, dedupe, choose the format, write ----------------
DATA_NAME = re.compile(r'(^|[_-])(n|nrm|normal|bump|height|heightmap|depth|mask)([_.-]|$)', re.I)
def open_src(src):
    if isinstance(src, tuple): return Image.open(io.BytesIO(src[3]))
    return Image.open(src)

def analyse(job):
    idx, src, kind = job
    with open_src(src) as im:
        im.load()
        h = px_hash(im)
        rgba = im.convert('RGBA')
        a_min = rgba.getextrema()[3][0]
        r, g, b = rgba.split()[:3]
        grey = r.tobytes() == g.tobytes() == b.tobytes()
        return idx, h, im.size, a_min, grey, im.mode

srcs = {}
for n, it in enumerate(items):
    key = it['src'] if isinstance(it['src'], str) else ('blob', it['src'][1], it['src'][2])
    if isinstance(it['src'], str) and store_key(os.path.abspath(it['src'])) in skip_path: continue
    srcs.setdefault(key, (n, it['src'], it['kind']))
info = {}
with ProcessPoolExecutor(max_workers=6, mp_context=__import__("multiprocessing").get_context("fork")) as ex:
    for idx, h, size, a_min, grey, mode in ex.map(analyse, list(srcs.values()), chunksize=8):
        info[idx] = (h, size, a_min, grey, mode)
key_of = lambda it: it['src'] if isinstance(it['src'], str) else ('blob', it['src'][1], it['src'][2])

entries = collections.OrderedDict()   # pixel hash -> entry
dropped = collections.Counter()
for it in items:
    if isinstance(it['src'], str) and store_key(os.path.abspath(it['src'])) in skip_path:
        dropped[it['folder'].split('/')[0]] += 1; continue
    n0 = srcs[key_of(it)][0]
    h, size, a_min, grey, mode = info[n0]
    if h in skip_hash or (isinstance(it['src'], str) and store_key(os.path.abspath(it['src'])) in skip_path):
        dropped[it['folder'].split('/')[0]] += 1; continue
    e = entries.get(h)
    if e:
        if it['user'] not in e['users']: e['users'].append(it['user'])
        if it['name'] not in e['names']: e['names'].append(it['name'])
        sp = it['src'] if isinstance(it['src'], str) else 'blob:' + it['src'][1]
        if sp not in e['all']: e['all'].append(sp)
        if it['kind'] == 'data': e['kind'] = 'data'
        continue
    entries[h] = {'folder': it['folder'], 'name': it['name'], 'names': [it['name']], 'src': it['src'],
                  'users': [it['user']], 'kind': it['kind'], 'size': size, 'a_min': a_min, 'grey': grey,
                  'all': [it['src'] if isinstance(it['src'], str) else 'blob:' + it['src'][1]]}

# A texture used on several levels goes to levels/_shared.
for e in entries.values():
    if e['folder'].startswith('levels/') and not e['folder'].startswith('levels/_shared'):
        lv = {u.split(':')[0].split(' ')[0] for u in e['users']}
        sub = e['folder'].split('/', 2)[2]
        if len(lv) > 1 and sub.split('/')[0] in ('buildings-and-props', 'flags'): e['folder'] = 'levels/_shared/' + sub

def fmt(e):
    w, hgt = e['size']
    if e['kind'] == 'data' or DATA_NAME.search(re.sub(r'\.\w+$', '', os.path.basename(e['name']))): return 'png'
    if e['a_min'] < 255: return 'png'
    if w * hgt <= 64 * 64: return 'png'      # icons and tiny pixel art: JPG blurs them
    return 'jpg'

seen = collections.Counter(); plan = []
for e in entries.values():
    base = re.sub(r'\.(dds|tga|png|bmp|jpg|webp)$', '', os.path.basename(e['name']), flags=re.I)
    base = re.sub(r'[^A-Za-z0-9._-]', '_', base) or 'image'
    ext = fmt(e)
    k = (e['folder'], base.lower())
    seen[k] += 1
    if seen[k] > 1: base += f'_{seen[k]}'
    e['file'] = f'{base}.{ext}'
    plan.append(e)

print('dropped as Berlin:', dict(dropped))
print('files:', len(plan), collections.Counter(e['file'].rsplit('.', 1)[1] for e in plan))
print('by folder:', collections.Counter('/'.join(e['folder'].split('/')[:2]) for e in plan).most_common(40))
if DRY:
    json.dump([{k: v for k, v in e.items() if k != "src"} for e in plan], open(OUT + ".plan.json", "w"), indent=0); sys.exit()

def write(e):
    dst = os.path.join(OUT, e['folder'], e['file'])
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open_src(e['src']) as im:
        im.load()
        if dst.endswith('.jpg'):
            im = im.convert('L' if e['grey'] else 'RGB')
            im.save(dst, 'JPEG', quality=95, subsampling=0, optimize=True)
        else:
            if im.mode not in ('RGBA', 'RGB', 'L', 'LA', 'P', 'I;16', 'I'): im = im.convert('RGBA')
            if e['a_min'] == 255 and im.mode == 'RGBA': im = im.convert('L' if e['grey'] else 'RGB')
            im.save(dst, 'PNG', optimize=True)
    return os.path.getsize(dst)

if os.path.exists(OUT): shutil.rmtree(OUT)
os.makedirs(OUT)
with ProcessPoolExecutor(max_workers=6, mp_context=__import__("multiprocessing").get_context("fork")) as ex:
    sizes = list(ex.map(write, plan, chunksize=8))
with open(os.path.join(OUT, 'manifest.csv'), 'w') as f:
    f.write('folder,file,original name,width,height,transparency,used by\n')
    for e, sz in zip(plan, sizes):
        w, hgt = e['size']
        f.write(f'{e["folder"]},{e["file"]},{"; ".join(e["names"])},{w},{hgt},{"yes" if e["a_min"] < 255 else "no"},"{"; ".join(e["users"])}"\n')
print('bytes', sum(sizes))
