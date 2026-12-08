import { readFileSync, readdirSync } from 'node:fs';
const V = '/Users/espen/Claude/ww2-game/bfstats/tools/bf1942-models/viewer-4x/';
const a = await import(V + 'vendor/three.module.js');
const b = await import('/Users/espen/Claude/ww2-game/port/node_modules/three/build/three.module.js');
const corpus = T => [...Object.values(T.ShaderChunk), ...Object.values(T.ShaderLib).flatMap(l => [l.vertexShader, l.fragmentShader])].filter(s => typeof s === 'string').join('\n');
const A = corpus(a), B = corpus(b);
const chunkNames = T => new Set(Object.keys(T.ShaderChunk));
const ca = chunkNames(a), cb = chunkNames(b);
console.log('r169 rev', a.REVISION, 'chunks', ca.size, '| r186 rev', b.REVISION, 'chunks', cb.size);
console.log('chunks gone in r186:', [...ca].filter(k => !cb.has(k)).join(', ') || 'none');
console.log('chunks new in r186:', [...cb].filter(k => !ca.has(k)).join(', ') || 'none');
// chunks whose text changed
const changed = [...ca].filter(k => cb.has(k) && a.ShaderChunk[k] !== b.ShaderChunk[k]);
console.log('chunks whose text changed:', changed.length, changed.join(', '));
const files = readdirSync(V).filter(f => /\.(js|html)$/.test(f));
const lit = /(?:\.replace(?:All)?|\.includes|\.indexOf|\.split|patch\w*|swap|inject\w*)\(\s*(?:\w+\s*,\s*)?(['"`])((?:\\.|(?!\1).)*?)\1/gs;
let used = 0; const broken = []; const usedChunks = new Set();
for (const f of files) {
  const s = readFileSync(V + f, 'utf8');
  if (!/onBeforeCompile|ShaderChunk|ShaderLib/.test(s)) continue;
  for (const m of s.matchAll(lit)) {
    let t = m[2]; if (t.includes('${')) continue;
    t = t.replace(/\\n/g, '\n').replace(/\\'/g, "'").replace(/\\\\/g, '\\');
    if (t.length < 6) continue;
    const inc = t.match(/#include <(\w+)>/); if (inc) usedChunks.add(inc[1]);
    if (!A.includes(t)) continue;          // an anchor on the page's own GLSL, not three's
    used++;
    if (!B.includes(t)) broken.push(`${f}: ${JSON.stringify(t.slice(0, 90))}`);
  }
  for (const m of s.matchAll(/ShaderChunk\.(\w+)|ShaderChunk\[\s*'(\w+)'\]/g)) usedChunks.add(m[1] ?? m[2]);
}
console.log('anchors on three text found in r169:', used, '| missing in r186:', broken.length);
for (const x of broken) console.log('  ', x);
console.log('chunks the page names:', [...usedChunks].sort().join(', '));
console.log('of those, changed in r186:', [...usedChunks].filter(k => changed.includes(k)).join(', '));
console.log('of those, gone in r186:', [...usedChunks].filter(k => ca.has(k) && !cb.has(k)).join(', ') || 'none');
