// Local mod (viewer-4x): one picture, one GPU texture, whichever glb names it.
//
// The bake stores every texture once (`textures/<hash>.webp`) and each glb
// points at it by URI, but GLTFLoader decodes a picture per glb: every soldier
// grip (`GermanSoldier_holding_MP40`, `..._K98`, ...) and every level's copy of
// a vehicle brought its own ImageBitmap of the same file, three.js gave each
// its own GPU texture, and the first frame each was drawn uploaded it again.
// On Berlin with the 4x art that was the German body's 2048 px picture twelve
// times over -- 250 to 385 ms a time, every time a bot came back with another
// weapon: the "constant lag spikes" (2026-11-10).
//
// So the loaders here share a picture's three.js `Source` by its absolute URL.
// Each glb still gets a Texture of its own (its sampler, colour space and
// flip are set on that), and three.js keeps one GPU texture per source and
// settings (`WebGLTextures`' source cache), so a picture goes up once.

import * as THREE from './vendor/three.module.js';
import { tuneWeapons } from './weapon-tuning.js';
import { graftOnLoad } from './weapon-graft.js';

const sources = new Map();   // absolute URL -> Promise<THREE.Source>

function absolute(uri, path) {
  try {
    return new URL(THREE.LoaderUtils.resolveURL(uri, path || ''), document.baseURI).href;
  } catch (_) {
    return null;
  }
}

/** Local mod (features/split-large-assets): a baked glb keeps one copy of a
 *  buffer view many accessors repeat (`bf42/glbdedupe.py`: Gavutu's 64 terrain
 *  tiles share one index list and one UV grid), and GLTFLoader gives those
 *  accessors arrays over the same memory. Page code writes some geometry in
 *  place (the terrain's index turn in `heightfield.js`, flag cloth UVs in
 *  `capture.js`), so each attribute gets its own copy here, as before the
 *  dedupe. One accessor used twice stays one attribute, as GLTFLoader made it. */
export function unshareBuffers(root) {
  const owner = new Map();   // ArrayBuffer -> Map(byteOffset -> attribute)
  let copied = 0;
  const visit = attr => {
    if (!attr || attr.isInterleavedBufferAttribute || !attr.array?.buffer) return;
    const { buffer, byteOffset } = attr.array;
    let at = owner.get(buffer);
    if (!at) owner.set(buffer, at = new Map());
    const first = at.get(byteOffset);
    if (!first) { at.set(byteOffset, attr); return; }
    if (first === attr) return;
    attr.array = attr.array.slice();
    copied++;
  };
  root?.traverse?.(o => {
    const g = o.geometry;
    if (!g?.isBufferGeometry) return;
    visit(g.index);
    for (const k in g.attributes) visit(g.attributes[k]);
    for (const k in g.morphAttributes) for (const m of g.morphAttributes[k]) visit(m);
  });
  return copied;
}

/** Make `loader` (a GLTFLoader) share decoded pictures with every other loader
 *  this was called on. Returns the loader. */
export function shareTextures(loader) {
  if (!loader || loader.__sharedTextures) return loader;
  loader.__sharedTextures = true;
  // Local mod: every page loader goes through here, so the owner's weapon
  // tuning rides on it too (`weapon-tuning.js`).
  tuneWeapons(loader);
  // ...and the owner's own weapon models over the game's (`weapon-graft.js`).
  graftOnLoad(loader);
  loader.register(parser => {
    const own = parser.loadImageSource.bind(parser);
    parser.loadImageSource = (sourceIndex, imageLoader) => {
      const def = parser.json.images?.[sourceIndex];
      const uri = def?.uri;
      // Pictures packed in the glb, and data URIs, are the glb's own.
      if (typeof uri !== 'string' || uri.startsWith('data:') || uri.startsWith('blob:')) return own(sourceIndex, imageLoader);
      const key = absolute(uri, parser.options.path);
      if (!key) return own(sourceIndex, imageLoader);
      let shared = sources.get(key);
      if (!shared) {
        // The first glb to name it decodes it; that Texture is its own.
        const first = own(sourceIndex, imageLoader);
        shared = first.then(t => t.source);
        sources.set(key, shared);
        shared.catch(() => sources.delete(key));
        return first;
      }
      return shared.then(source => {
        const t = new THREE.Texture();
        t.source = source;
        Object.assign(t.userData, def.extras ?? {});
        t.userData.mimeType = def.mimeType || (/\.webp($|\?)/i.test(uri) ? 'image/webp' : /\.jpe?g($|\?)/i.test(uri) ? 'image/jpeg' : 'image/png');
        // Marked for upload without bumping the shared source's version: that
        // would send the picture up again for every glb that names it.
        t.version++;
        return t;
      });
    };
    return { name: 'local_shared_textures' };
  });
  loader.register(() => ({ name: 'bf_unshare_buffers', afterRoot: result => { for (const scene of result.scenes ?? []) unshareBuffers(scene); } }));
  return loader;
}

/** How many pictures are shared (for the `?shots` hooks). */
export const sharedTextureCount = () => sources.size;
