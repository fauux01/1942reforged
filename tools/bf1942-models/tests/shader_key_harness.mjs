// The shader key's rule (vendor/three.webgpu.js patches #30, #33), on the vendored method itself: what no WebGPU build
// reads must not split the key, and what one does read must.
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../viewer-4x/vendor/three.webgpu.js', import.meta.url), 'utf8');
const method = name => {
  const at = src.indexOf(`\n\t${name}() {\n`, src.indexOf('\nclass RenderObject {'));
  return src.slice(at + 1, src.indexOf('\n\t}\n', at) + 3);
};
const make = new Function('BF_BUILD', 'getKeys', 'hashString', 'AdditiveBlending', 'CustomBlending', 'OneFactor', 'NormalBlending',
  `return class {\n${method('getGeometryCacheKey')}\n${method('getMaterialCacheKey')}\n};`);
const RenderObject = make({ on: true, key: true }, Object.keys, s => s, 2, 5, 201, 1);

const base = () => ({ type: 'MeshBasicNodeMaterial', side: 0, transparent: false, blending: 1, alphaTest: 0, depthWrite: true, depthNode: null,
  fog: true, vertexColors: false, map: { isTexture: true, mapping: 300 }, toneMapped: true, forceSinglePass: false });
const attr = itemSize => ({ itemSize });
const geometry = (extra = {}, index = { count: 3 }) => ({ index, attributes: { position: attr(3), normal: attr(3), uv: attr(2), ...extra } });
const key = (material = {}, { geo = geometry(), object = {}, renderer = {}, program = 'p' } = {}) => Object.assign(new RenderObject(), {
  geometry: geo, material: { ...base(), ...material, customProgramCacheKey: () => program }, object: { geometry: geo, ...object },
  clippingContext: { cacheKey: 'c' }, renderer: { logarithmicDepthBuffer: false, getMRT: () => null, ...renderer },
}).getMaterialCacheKey();

const plain = key(), same = {}, apart = {};
same.side = key({ side: 2 });
same.toneMapped = key({ toneMapped: false });
same.defines = key({ defines: { GF_ADDITIVE: '' } });
same.notes = key({ bfShade: { value: 1 }, bfQuiet: true });
same.index = key({}, { geo: geometry({}, null) });
same.depthWrite = key({ depthWrite: false });
same.threshold = key({ alphaTest: 0.3 }) === key({ alphaTest: 0.7 }) ? plain : 'split';
apart.program = key({}, { program: 'q' });
apart.map = key({ map: null });
apart.cut = key({ alphaTest: 0.5 });
apart.transparent = key({ transparent: true });
apart.adds = key({ blending: 2 });
apart.fog = key({ fog: false });
apart.atlas = key({}, { geo: geometry({ bfAtlas: attr(4) }) });
apart.bones = key({}, { object: { skeleton: { bones: { length: 32 } } } });
apart.instanced = key({}, { object: { isInstancedMesh: true, count: 1, uuid: 'u' } });
apart.ownDepth = key({ depthWrite: true }, { renderer: { logarithmicDepthBuffer: true } });
console.log(JSON.stringify({
  split: Object.keys(same).filter(k => same[k] !== plain),
  merged: Object.keys(apart).filter(k => apart[k] === plain),
  cases: Object.keys(same).length + Object.keys(apart).length,
}));
