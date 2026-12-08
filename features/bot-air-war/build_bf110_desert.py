"""Build viewer-4x/models/BF110.desert.glb: El Alamein's Bf 110 in the owner's desert paint."""
import io, json, struct, sys
from pathlib import Path
from PIL import Image
sys.path.insert(0, '/Users/espen/Claude/ww2-game/bfstats/tools/bf1942-models')
from bf42 import glbopt
import optimise_mesh

MODELS = Path('/Users/espen/Claude/ww2-game/bfstats/tools/bf1942-models/viewer-4x/models')
SRC = MODELS / 'BF110.El_Alamein.glb'
OUT = MODELS / 'BF110.desert.glb'
# The owner's sheets (2026-11-17, the second paint: `~/Claude/new-camo`).
# `python3 build_bf110_desert.py [main.jpg main2.jpg]` takes others.
MAIN = Path(sys.argv[1] if len(sys.argv) > 2 else '/Users/espen/Claude/new-camo/bf110_main_rh_desert-4x-low_res-scale-4_00x.jpg')
MAIN2 = Path(sys.argv[2] if len(sys.argv) > 2 else '/Users/espen/Claude/new-camo/bf110_main2_rh_desert-4x-low_res-scale-4_00x.jpg')
NEW = Path('/Users/espen/Claude/bf-110-new.glb')
SIZE = 2048

def png(im):
    buf = io.BytesIO(); im.save(buf, 'PNG'); return buf.getvalue()

main = Image.open(MAIN).convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)
main2 = Image.open(MAIN2).convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)
# The alpha the owner's own desert main2 carries (the glb's 512 px copy).
nd, nb = glbopt.read_glb(NEW.read_bytes())
im4 = nd['images'][4]; bv = nd['bufferViews'][im4['bufferView']]; o = bv.get('byteOffset', 0)
alpha = Image.open(io.BytesIO(nb[o:o + bv['byteLength']])).convert('RGBA').getchannel('A').resize((SIZE, SIZE), Image.BICUBIC)
main2.putalpha(alpha)

doc, blob = glbopt.read_glb(SRC.read_bytes())
assert doc['materials'][3]['name'] == 'rh_Bf110_hull_m1_Material0'
assert doc['materials'][5]['name'] == 'rh_Bf110_hull_m1_Material2'
store = glbopt.TextureStore(MODELS.parent)
def stored(im, name):
    rgba, key = glbopt._rgba_key(im)
    path, written = store.put(rgba, key)
    if not written: store.check(key, rgba)
    print(name, path, 'written' if written else 'already there', path.stat().st_size)
    return {'uri': f"../textures/{store.relative(key)}", 'mimeType': 'image/webp', 'name': name}
WEBP = 'EXT_texture_webp'
# The hull's main sheet (image 0, only Material0 reads it): replaced.
doc['images'][0] = stored(main, 'texture/Africa/bf110_main_rh.dds')
# The second sheet: a new image for the hull (Material2); the propeller keeps
# the old one, as the owner's file has it.
doc['images'].append(stored(main2, 'texture/Africa/bf110_main2_rh.dds'))
doc['textures'].append({'sampler': doc['textures'][2].get('sampler', 0), 'extensions': {WEBP: {'source': len(doc['images']) - 1}}})
doc['materials'][5]['pbrMetallicRoughness']['baseColorTexture'] = {'index': len(doc['textures']) - 1}
OUT.write_bytes(glbopt.write_glb(doc, blob))
res = optimise_mesh.process(str(OUT), str(MODELS.parent), textures=False)
print({k: v for k, v in res.items() if k != 'written'})
