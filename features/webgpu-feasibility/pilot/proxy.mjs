// Scratch proxy: serves the live viewer-4x from :5274, with vendor/three swapped for r186.
// node proxy.mjs <port> <mode: core|full|none>
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
const port = Number(process.argv[2] ?? 5291);
const mode = process.argv[3] ?? 'core';
const T = '/Users/espen/Claude/ww2-game/port/node_modules/three';
const V = '/Users/espen/Claude/ww2-game/bfstats/tools/bf1942-models/viewer-4x';
// Scratch-only fixes so the r186 run gets past each break (the live files are untouched).
const SHIMS = {
  '/audio-krate.js': [['this.timeDelta = this._clock.getDelta();', 'if (this._timer) { this._timer.update(); this.timeDelta = this._timer.getDelta(); } else this.timeDelta = this._clock.getDelta();']],
  '/sky-fade.js': [["const hook = 'texColor.rgb *= backgroundIntensity;';", "const hook = 'texColor.rgb *= backgroundIntensity;'; lib.fragmentShader = lib.fragmentShader.replace('uniform float backgroundBlurriness;', 'uniform float flipEnvMap;\\nuniform float backgroundBlurriness;');"]],
};
const PILOT = new URL('./pilot/', import.meta.url).pathname;
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.json': 'application/json' };
const rewrite = (s, depth) => s.replace(/from 'three'/g, `from '${depth}three.module.js'`)
  .replace(/from 'three\/webgpu'/g, `from '${depth}three.webgpu.js'`).replace(/from 'three\/tsl'/g, `from '${depth}three.tsl.js'`);
function override(path) {
  if (mode !== 'none') {
    if (path === '/vendor/three.module.js') return readFileSync(join(T, 'build/three.module.js'), 'utf8');
    if (path === '/vendor/three.core.js') return readFileSync(join(T, 'build/three.core.js'), 'utf8');
  }
  if (mode === 'full') {
    const m = path.match(/^\/vendor\/(loaders|utils|controls)\/(\w+\.js)$/);
    if (m) return rewrite(readFileSync(join(T, 'examples/jsm', m[1], m[2]), 'utf8'), '../');
  }
  if (mode === 'full' && SHIMS[path]) {
    let t = readFileSync(V + path, 'utf8');
    for (const [a, b] of SHIMS[path]) { if (!t.includes(a)) console.log('shim anchor missing', path); t = t.replace(a, b); }
    return t;
  }
  let m = path.match(/^\/three186\/(.+)$/);
  if (m) { const p = join(T, m[1]); if (existsSync(p)) return rewrite(readFileSync(p, 'utf8'), m[1].startsWith('build/') ? './' : '/three186/build/'); }
  m = path.match(/^\/pilot\/(.+)$/);
  if (m && existsSync(join(PILOT, m[1]))) return readFileSync(join(PILOT, m[1]), 'utf8');
  return null;
}
http.createServer((req, res) => {
  const path = decodeURIComponent(req.url.split('?')[0]);
  const body = override(path);
  if (body != null) { res.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/plain', 'cache-control': 'no-store' }); res.end(body); return; }
  const up = http.request({ host: '127.0.0.1', port: 5274, path: req.url, method: req.method, headers: { ...req.headers, host: 'localhost:5274' } }, r => {
    res.writeHead(r.statusCode, r.headers); r.pipe(res);
  });
  up.on('error', e => { res.writeHead(502); res.end(String(e)); });
  req.pipe(up);
}).listen(port, () => console.log(`proxy ${mode} on ${port}`));
